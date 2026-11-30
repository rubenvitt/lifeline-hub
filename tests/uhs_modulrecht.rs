//! UHS nach Modulrecht (LLH-2198, Security-Review EINS-03): Das UHS-Detail und die Platzwege
//! liefern Personenbezug nur mit Freigabe `personen`; Belegen und das Reservieren für eine Person
//! verlangen `personen`. Das Material am Ort bleibt ohne `material` sichtbar (LLH-1182).

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, login_cookie, person_anlegen,
    rolle_setzen, setup,
};

struct Lage {
    app: axum::Router,
    admin: String,
    frieda: String,
    e: i64,
    uhs: i64,
    platz: i64,
    person: i64,
}

/// Aktive UHS mit zwei Plätzen: Platz 1 belegt (mit Notiz), Platz 2 für eine zweite Person
/// reserviert. frieda ist Führungspersonal.
async fn lage() -> Lage {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/uhs"),
        &admin,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let uhs = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/uhs/{uhs}/status"),
        &admin,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let mut plaetze = Vec::new();
    for bez in ["Bett 1", "Bett 2"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/uhs/{uhs}/seats"),
            &admin,
            Some(&json!({"typ": "bett", "bezeichnung": bez})),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED);
        plaetze.push(v["id"].as_i64().unwrap());
    }
    let person = person_anlegen(&app, &admin, e, "{}").await;
    let zweite = person_anlegen(&app, &admin, e, "{}").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{person}/uhs-occupancy"),
        &admin,
        Some(
            &json!({"art": "eintritt", "uhs_id": uhs, "platz_id": plaetze[0], "notiz": "unruhig"}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!(
            "/api/incidents/{e}/uhs/{uhs}/seats/{}/availability",
            plaetze[1]
        ),
        &admin,
        Some(&json!({"verfuegbarkeit": "reserviert", "reserviert_fuer_person_id": zweite})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    Lage {
        app,
        admin,
        frieda,
        e,
        uhs,
        platz: plaetze[1],
        person,
    }
}

async fn modul_aus(l: &Lage, modul: &str) {
    let (s, _) = anfrage(
        &l.app,
        "PUT",
        &format!("/api/incidents/{}/module-overrides/{modul}", l.e),
        &l.admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
}

async fn detail(l: &Lage) -> Value {
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/uhs/{}", l.e, l.uhs),
        &l.frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

fn hat(v: &Value, feld: &str) -> bool {
    v.as_object().unwrap().contains_key(feld)
}

#[tokio::test]
async fn uhs_detail_mit_allen_rechten_unveraendert() {
    let l = lage().await;
    let d = detail(&l).await;
    assert!(hat(&d["belegungen"][0], "person_id"));
    assert_eq!(d["belegungen"][0]["notiz"], "unruhig");
    let reserviert = d["plaetze"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == l.platz)
        .unwrap()
        .clone();
    assert!(hat(&reserviert, "reserviert_fuer_person_id"));
    assert!(hat(&d, "material"));
    assert!(hat(&d, "kraefte"));
}

#[tokio::test]
async fn uhs_detail_ohne_personenrecht_ohne_person_id_und_notiz() {
    let l = lage().await;
    modul_aus(&l, "personen").await;
    let d = detail(&l).await;
    let b = &d["belegungen"][0];
    assert!(!hat(b, "person_id"), "{b}");
    assert!(!hat(b, "notiz"), "{b}");
    assert!(hat(b, "platz_id") && hat(b, "zeitpunkt_at"), "{b}");
    for p in d["plaetze"].as_array().unwrap() {
        assert!(!hat(p, "reserviert_fuer_person_id"), "{p}");
    }
    assert!(
        hat(&d, "material"),
        "Material hängt nicht am Personen-Recht"
    );
}

/// Entscheidung LLH-2198 (Variante a): Material am Ort liest jeder Leser der UHS, wie an
/// Einheit, Fahrzeug und Bereitstellungsraum (LLH-1182).
#[tokio::test]
async fn uhs_detail_ohne_materialrecht_behaelt_das_material_des_orts() {
    let l = lage().await;
    modul_aus(&l, "material").await;
    let d = detail(&l).await;
    assert!(d["material"].is_array(), "{d}");
    assert!(hat(&d["belegungen"][0], "person_id"));
}

#[tokio::test]
async fn belegung_ohne_personenrecht_ist_403() {
    let l = lage().await;
    modul_aus(&l, "personen").await;
    let (s, _) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/persons/{}/uhs-occupancy", l.e, l.person),
        &l.frieda,
        Some(&json!({"art": "austritt", "uhs_id": l.uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn belegung_zuruecknehmen_ohne_personenrecht_ist_403() {
    let l = lage().await;
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/uhs/{}", l.e, l.uhs),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let belegung = v["belegungen"][0]["id"].as_i64().unwrap();
    modul_aus(&l, "personen").await;
    let (s, _) = anfrage(
        &l.app,
        "POST",
        &format!(
            "/api/incidents/{}/persons/{}/uhs-occupancy/{belegung}/undo",
            l.e, l.person
        ),
        &l.frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn reservierung_mit_person_ohne_personenrecht_ist_403() {
    let l = lage().await;
    modul_aus(&l, "personen").await;
    let (s, _) = anfrage_json(
        &l.app,
        "POST",
        &format!(
            "/api/incidents/{}/uhs/{}/seats/{}/availability",
            l.e, l.uhs, l.platz
        ),
        &l.frieda,
        Some(&json!({"verfuegbarkeit": "reserviert", "reserviert_fuer_person_id": l.person})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn verfuegbarkeit_frei_ohne_personenrecht_geht_und_nennt_keine_person() {
    let l = lage().await;
    modul_aus(&l, "personen").await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!(
            "/api/incidents/{}/uhs/{}/seats/{}/availability",
            l.e, l.uhs, l.platz
        ),
        &l.frieda,
        Some(&json!({"verfuegbarkeit": "gesperrt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(!hat(&v, "reserviert_fuer_person_id"), "{v}");
}

#[tokio::test]
async fn platz_anlegen_ohne_personenrecht_nennt_keine_person() {
    let l = lage().await;
    modul_aus(&l, "personen").await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/uhs/{}/seats", l.e, l.uhs),
        &l.frieda,
        Some(&json!({"typ": "bett", "bezeichnung": "Bett 3"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(!hat(&v, "reserviert_fuer_person_id"), "{v}");
}
