use axum::http::StatusCode;
use serde_json::json;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einheit_bilden, einsatz_anlegen, einsatz_anlegen_mit, login_cookie,
    rolle_setzen, setup, setup_mit_pool_und_live, stammpersonal_disponieren, system_etb_anzahl,
    EtbLive,
};

#[tokio::test]
async fn bilden_schreibt_etb_und_liefert_nullstaerke() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(r#"{"name":"1. Zug"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["name"], "1. Zug");
    assert_eq!(json["ist"]["mannschaft"], 0);
    assert!(json["soll"].is_null());
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 1);
}

#[tokio::test]
async fn mitglied_zuordnen_wechseln_freigeben_mit_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "A").await;
    let b = einheit_bilden(&app, &admin, einsatz, "B").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await; // disponiert ins Personal

    assert_eq!(
        anfrage(
            &app,
            "PUT",
            &format!("/api/incidents/{einsatz}/units/{a}/personnel/{ep}"),
            &admin,
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    // In A sichtbar.
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let einheit_a = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == a)
        .unwrap();
    assert_eq!(
        einheit_a["personal_mitglieder"].as_array().unwrap().len(),
        1
    );

    // Wechsel zu B → A verliert sie.
    anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{b}/personnel/{ep}"),
        &admin,
        None,
    )
    .await;
    let (_, liste2) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let einheit_a2 = liste2
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == a)
        .unwrap();
    assert!(einheit_a2["personal_mitglieder"]
        .as_array()
        .unwrap()
        .is_empty());

    // Freigeben.
    assert_eq!(
        anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{einsatz}/units/{b}/personnel/{ep}"),
            &admin,
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn freier_pool_zeigt_einheit_id_null() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "A").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    // Vor Zuordnung: einheit_id null im Personal.
    let (_, personal) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/personnel"),
        &admin,
        None,
    )
    .await;
    assert!(personal
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == ep)
        .unwrap()["einheit_id"]
        .is_null());
    // Nach Zuordnung: einheit_id gesetzt.
    anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{a}/personnel/{ep}"),
        &admin,
        None,
    )
    .await;
    let (_, personal2) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/personnel"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        personal2
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["id"] == ep)
            .unwrap()["einheit_id"],
        a
    );
}

#[tokio::test]
async fn fuehrer_nur_mitglied_dieser_einheit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "A").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Chef").await;
    // Nicht-Mitglied als Führer bei gleichzeitigem Namens-Edit → 400 UND kein Teil-Update.
    let body_umbenennen = format!(r#"{{"name":"A-NEU","fuehrer_id":{ep}}}"#);
    assert_eq!(
        anfrage(
            &app,
            "PATCH",
            &format!("/api/incidents/{einsatz}/units/{a}"),
            &admin,
            Some(&body_umbenennen)
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    // Name darf NICHT geändert worden sein (Führer-Prüfung läuft vor jedem Write).
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        liste
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == a)
            .unwrap()["name"],
        "A"
    );
    // Nach Zuordnung erlaubt.
    anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{a}/personnel/{ep}"),
        &admin,
        None,
    )
    .await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{a}"),
        &admin,
        Some(&body_umbenennen),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["fuehrer_id"], ep);
    assert_eq!(json["name"], "A-NEU");
}

#[tokio::test]
async fn aufloesen_gibt_mitglieder_frei() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "A").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{a}/personnel/{ep}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{einsatz}/units/{a}"),
            &admin,
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    // Person wieder frei.
    let (_, personal) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/personnel"),
        &admin,
        None,
    )
    .await;
    assert!(personal
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == ep)
        .unwrap()["einheit_id"]
        .is_null());
}

#[tokio::test]
async fn beobachter_darf_nicht_bilden() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, erika, "beobachter").await;
    let erika_c = login_cookie(&app, "erika", "erikapw1").await;
    assert_eq!(
        anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/units"),
            &erika_c,
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/units"),
            &erika_c,
            Some(r#"{"name":"X"}"#)
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn fremder_nutzer_ohne_mitgliedschaft_kann_einheiten_nicht_lesen_oder_bilden() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    // Nutzer ohne Mitgliedschaft und ohne höhere Berechtigung anlegen.
    let _fremd = benutzer_anlegen(&app, &admin, "fremd", "keine").await;
    let fremd_c = login_cookie(&app, "fremd", "fremdpw1").await;
    // Kein Mitglied, keine höhere Berechtigung → Forbidden bzw. NotFound.
    let status_get = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &fremd_c,
        None,
    )
    .await
    .0;
    assert!(matches!(
        status_get,
        StatusCode::FORBIDDEN | StatusCode::NOT_FOUND
    ));
    let status_post = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &fremd_c,
        Some(r#"{"name":"X"}"#),
    )
    .await
    .0;
    assert!(matches!(
        status_post,
        StatusCode::FORBIDDEN | StatusCode::NOT_FOUND
    ));
}

#[tokio::test]
async fn bilden_auf_abgeschlossenem_einsatz_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/units"),
            &admin,
            Some(r#"{"name":"X"}"#)
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// LFH-225/F23: Satzbasierte Anreicherung der Kräfte-Liste
//
// `GET /einheiten` reichert Mitglieder, Stärke und Sprechgruppen nicht mehr je
// Einheit einzeln nach, sondern satzweise über den ganzen Einsatz. Die folgenden
// Tests pinnen die Antwort inhaltlich UND in der Reihenfolge fest — die
// Sortierung je Gruppe war vorher implizit durch die Einzelabfragen garantiert.
// ─────────────────────────────────────────────────────────────────────────────

/// Ad-hoc-Kraft mit Stärke-Position direkt in den Einsatz disponieren.
async fn kraft_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    name: &str,
    position: &str,
) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&format!(
            r#"{{"adhoc":{{"name":"{name}","staerke_position":"{position}"}}}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Kraft {name} anlegen");
    json["id"].as_i64().unwrap()
}

async fn fahrzeug_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    funkrufname: &str,
) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        cookie,
        Some(&format!(r#"{{"adhoc":{{"funkrufname":"{funkrufname}"}}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Fahrzeug {funkrufname} anlegen");
    json["id"].as_i64().unwrap()
}

async fn material_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bezeichnung: &str,
) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        cookie,
        Some(&format!(
            r#"{{"adhoc":{{"bezeichnung":"{bezeichnung}"}},"menge":3}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Material {bezeichnung} anlegen");
    json["id"].as_i64().unwrap()
}

/// Katalog-Sprechgruppe anlegen; liefert die id.
async fn sprechgruppe_anlegen(
    app: &axum::Router,
    cookie: &str,
    bezeichnung: &str,
    betriebsart: &str,
    sortier: i64,
) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        "/api/talk-groups",
        cookie,
        Some(&format!(
            r#"{{"bezeichnung":"{bezeichnung}","betriebsart":"{betriebsart}","sortier":{sortier}}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Sprechgruppe {bezeichnung} anlegen");
    json["id"].as_i64().unwrap()
}

/// Einheit mit optionalem Vater und Sprechgruppen bilden. Die Sprechgruppen werden
/// direkt beim Bilden gesetzt. (Seit LFH-306 wäre ein nachgelagertes PATCH ungefährlich —
/// es fasste `ueber_einheit_id` nicht mehr an —, der Aufbau bleibt trotzdem so, weil er
/// den Testaufbau in einem Request hält.)
async fn einheit_unter(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    name: &str,
    vater: Option<i64>,
    sprechgruppen: &[i64],
) -> i64 {
    let sg = sprechgruppen
        .iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let rumpf = match vater {
        Some(v) => {
            format!(r#"{{"name":"{name}","ueber_einheit_id":{v},"sprechgruppe_ids":[{sg}]}}"#)
        }
        None => format!(r#"{{"name":"{name}","sprechgruppe_ids":[{sg}]}}"#),
    };
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        cookie,
        Some(&rumpf),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Einheit {name} bilden");
    json["id"].as_i64().unwrap()
}

async fn personal_zuordnen(app: &axum::Router, cookie: &str, einsatz: i64, einheit: i64, ep: i64) {
    let (s, _) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{einheit}/personnel/{ep}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
}

async fn fahrzeug_zuordnen(app: &axum::Router, cookie: &str, einsatz: i64, einheit: i64, ef: i64) {
    let (s, _) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{einheit}/vehicles/{ef}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
}

/// Liefert den Listeneintrag zur Einheit-id.
fn eintrag(liste: &serde_json::Value, id: i64) -> &serde_json::Value {
    liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"].as_i64() == Some(id))
        .unwrap_or_else(|| panic!("Einheit {id} fehlt in der Liste"))
}

fn namen(werte: &serde_json::Value, feld: &str) -> Vec<String> {
    werte
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e[feld].as_str().unwrap().to_string())
        .collect()
}

fn staerke(e: &serde_json::Value, feld: &str) -> (i64, i64, i64) {
    (
        e[feld]["fuehrer"].as_i64().unwrap(),
        e[feld]["unterfuehrer"].as_i64().unwrap(),
        e[feld]["mannschaft"].as_i64().unwrap(),
    )
}

/// Mehrstufige Gliederung (3 Ebenen, 10 Einheiten, gemischt besetzt) über EINEN
/// Listenabruf: Mitglieder, eigene und kumulierte Stärke sowie Sprechgruppen müssen
/// je Einheit vollständig, korrekt zugeordnet und in stabiler Reihenfolge stehen.
#[tokio::test]
async fn liste_gliederung_mitglieder_staerke_und_sprechgruppen_je_einheit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    // ── Sprechgruppen: alle drei Sortierschlüssel diskriminierend belegt ─────
    // ORDER BY betriebsart, sortier, bezeichnung ⇒ DMO vor TMO; bei gleicher
    // Betriebsart entscheidet sortier, bei Gleichstand die Bezeichnung.
    let sg_tmo5 = sprechgruppe_anlegen(&app, &admin, "410_F_DRK", "TMO", 5).await;
    let sg_dmo9_b = sprechgruppe_anlegen(&app, &admin, "112_D_LEIT", "DMO", 9).await;
    let sg_tmo1 = sprechgruppe_anlegen(&app, &admin, "999_T_ZUG", "TMO", 1).await;
    let sg_dmo9_a = sprechgruppe_anlegen(&app, &admin, "111_D_ALPHA", "DMO", 9).await;

    // ── Gliederung: 3 Ebenen, zwei Züge, dazu Wurzeln ohne Kinder ───────────
    // Sprechgruppen werden bewusst in „falscher" Reihenfolge zugewiesen.
    let stab = einheit_unter(&app, &admin, einsatz, "Stab", None, &[]).await;
    let zug1 = einheit_unter(
        &app,
        &admin,
        einsatz,
        "1. Zug",
        None,
        &[sg_tmo5, sg_dmo9_b, sg_tmo1, sg_dmo9_a],
    )
    .await;
    let gruppe11 = einheit_unter(
        &app,
        &admin,
        einsatz,
        "1./1. Gruppe",
        Some(zug1),
        &[sg_tmo1],
    )
    .await;
    let gruppe12 = einheit_unter(&app, &admin, einsatz, "2./1. Gruppe", Some(zug1), &[]).await;
    let trupp111 = einheit_unter(&app, &admin, einsatz, "1. Trupp", Some(gruppe11), &[]).await;
    let trupp112 = einheit_unter(&app, &admin, einsatz, "2. Trupp", Some(gruppe11), &[]).await;
    let zug2 = einheit_unter(&app, &admin, einsatz, "2. Zug", None, &[]).await;
    let gruppe21 = einheit_unter(&app, &admin, einsatz, "1./2. Gruppe", Some(zug2), &[]).await;
    let reserve = einheit_unter(&app, &admin, einsatz, "Reserve", None, &[]).await;
    let verpflegung = einheit_unter(&app, &admin, einsatz, "Verpflegung", None, &[]).await;

    // ── Kräfte ──────────────────────────────────────────────────────────────
    let stab_f = kraft_anlegen(&app, &admin, einsatz, "Stab Führer", "fuehrer").await;
    personal_zuordnen(&app, &admin, einsatz, stab, stab_f).await;

    let zug1_f = kraft_anlegen(&app, &admin, einsatz, "Zugführer 1", "fuehrer").await;
    personal_zuordnen(&app, &admin, einsatz, zug1, zug1_f).await;

    // Reihenfolge der Zuordnung bewusst NICHT id-aufsteigend — die Antwort muss
    // trotzdem nach einsatz_personal.id sortiert sein.
    let g11_uf = kraft_anlegen(&app, &admin, einsatz, "Gruppenführer 1.1", "unterfuehrer").await;
    let g11_m1 = kraft_anlegen(&app, &admin, einsatz, "Mann 1.1a", "mannschaft").await;
    let g11_m2 = kraft_anlegen(&app, &admin, einsatz, "Mann 1.1b", "mannschaft").await;
    for ep in [g11_m2, g11_uf, g11_m1] {
        personal_zuordnen(&app, &admin, einsatz, gruppe11, ep).await;
    }

    let g12_uf = kraft_anlegen(&app, &admin, einsatz, "Gruppenführer 1.2", "unterfuehrer").await;
    let g12_m1 = kraft_anlegen(&app, &admin, einsatz, "Mann 1.2a", "mannschaft").await;
    for ep in [g12_uf, g12_m1] {
        personal_zuordnen(&app, &admin, einsatz, gruppe12, ep).await;
    }

    let t111_m1 = kraft_anlegen(&app, &admin, einsatz, "Trupp 1.1.1a", "mannschaft").await;
    let t111_m2 = kraft_anlegen(&app, &admin, einsatz, "Trupp 1.1.1b", "mannschaft").await;
    for ep in [t111_m1, t111_m2] {
        personal_zuordnen(&app, &admin, einsatz, trupp111, ep).await;
    }

    let g21_m1 = kraft_anlegen(&app, &admin, einsatz, "Mann 2.1a", "mannschaft").await;
    personal_zuordnen(&app, &admin, einsatz, gruppe21, g21_m1).await;

    // Kraft ohne Stärke-Position — Mitglied, zählt als Mannschaft (LLH-1234).
    let (s_ohne, ohne_json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        &admin,
        Some(r#"{"adhoc":{"name":"Ohne Position"}}"#),
    )
    .await;
    assert_eq!(s_ohne, StatusCode::CREATED);
    let ohne_pos = ohne_json["id"].as_i64().unwrap();
    personal_zuordnen(&app, &admin, einsatz, gruppe12, ohne_pos).await;

    // ── Fahrzeuge / Material ────────────────────────────────────────────────
    let fz_a = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    let fz_b = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 2").await;
    // wieder verdrehte Zuordnungsreihenfolge
    for ef in [fz_b, fz_a] {
        let (s, _) = anfrage(
            &app,
            "PUT",
            &format!("/api/incidents/{einsatz}/units/{gruppe11}/vehicles/{ef}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT);
    }
    let mat_a = material_anlegen(&app, &admin, einsatz, "Wolldecke").await;
    let mat_b = material_anlegen(&app, &admin, einsatz, "Absperrband").await;
    for em in [mat_b, mat_a] {
        let (s, json) = anfrage(
            &app,
            "PATCH",
            &format!("/api/incidents/{einsatz}/material/{em}"),
            &admin,
            Some(&format!(r#"{{"einheit_id":{verpflegung}}}"#)),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{json}");
    }

    // ── EIN Listenabruf, dann Feld für Feld prüfen ──────────────────────────
    let (status, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(liste.as_array().unwrap().len(), 10, "10 Einheiten");

    // Eigene Stärke je Einheit.
    assert_eq!(staerke(eintrag(&liste, stab), "ist"), (1, 0, 0));
    assert_eq!(staerke(eintrag(&liste, zug1), "ist"), (1, 0, 0));
    assert_eq!(staerke(eintrag(&liste, gruppe11), "ist"), (0, 1, 2));
    // „Ohne Position" ist Mitglied und zählt als Mannschaft (LLH-1234).
    assert_eq!(staerke(eintrag(&liste, gruppe12), "ist"), (0, 1, 2));
    assert_eq!(staerke(eintrag(&liste, trupp111), "ist"), (0, 0, 2));
    assert_eq!(staerke(eintrag(&liste, trupp112), "ist"), (0, 0, 0));
    assert_eq!(staerke(eintrag(&liste, zug2), "ist"), (0, 0, 0));
    assert_eq!(staerke(eintrag(&liste, gruppe21), "ist"), (0, 0, 1));
    assert_eq!(staerke(eintrag(&liste, reserve), "ist"), (0, 0, 0));
    assert_eq!(staerke(eintrag(&liste, verpflegung), "ist"), (0, 0, 0));

    // Kumulierte Stärke über die Unterstellung.
    assert_eq!(staerke(eintrag(&liste, stab), "ist_kumuliert"), (1, 0, 0));
    // 1. Zug: eigen 1/0/0 + G1.1 0/1/2 + T1.1.1 0/0/2 + T1.1.2 0/0/0 + G1.2 0/1/2
    assert_eq!(staerke(eintrag(&liste, zug1), "ist_kumuliert"), (1, 2, 6));
    assert_eq!(
        staerke(eintrag(&liste, gruppe11), "ist_kumuliert"),
        (0, 1, 4)
    );
    assert_eq!(
        staerke(eintrag(&liste, gruppe12), "ist_kumuliert"),
        (0, 1, 2)
    );
    assert_eq!(
        staerke(eintrag(&liste, trupp111), "ist_kumuliert"),
        (0, 0, 2)
    );
    assert_eq!(
        staerke(eintrag(&liste, trupp112), "ist_kumuliert"),
        (0, 0, 0)
    );
    assert_eq!(staerke(eintrag(&liste, zug2), "ist_kumuliert"), (0, 0, 1));
    assert_eq!(
        staerke(eintrag(&liste, gruppe21), "ist_kumuliert"),
        (0, 0, 1)
    );
    assert_eq!(
        staerke(eintrag(&liste, reserve), "ist_kumuliert"),
        (0, 0, 0)
    );

    // Personal-Mitglieder: Zuordnung + Reihenfolge (nach einsatz_personal.id).
    let g11 = eintrag(&liste, gruppe11);
    assert_eq!(
        namen(&g11["personal_mitglieder"], "name"),
        vec!["Gruppenführer 1.1", "Mann 1.1a", "Mann 1.1b"],
        "Personal je Einheit nach id sortiert, nicht nach Zuordnungsreihenfolge"
    );
    assert_eq!(
        g11["personal_mitglieder"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["ep_id"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        vec![g11_uf, g11_m1, g11_m2]
    );
    assert_eq!(
        namen(&eintrag(&liste, gruppe12)["personal_mitglieder"], "name"),
        vec!["Gruppenführer 1.2", "Mann 1.2a", "Ohne Position"]
    );
    assert_eq!(
        namen(&eintrag(&liste, trupp111)["personal_mitglieder"], "name"),
        vec!["Trupp 1.1.1a", "Trupp 1.1.1b"]
    );
    // Einheiten ohne Mitglieder: leere Listen, kein Fremdmitglied.
    for leer in [trupp112, zug2, reserve] {
        let e = eintrag(&liste, leer);
        assert!(
            e["personal_mitglieder"].as_array().unwrap().is_empty(),
            "Einheit {leer} darf kein Personal tragen"
        );
        assert!(e["fahrzeug_mitglieder"].as_array().unwrap().is_empty());
        assert!(e["material_mitglieder"].as_array().unwrap().is_empty());
        assert!(e["sprechgruppen"].as_array().unwrap().is_empty());
    }

    // Fahrzeuge / Material: Zuordnung + Reihenfolge (nach Dispozeilen-id).
    assert_eq!(
        namen(&g11["fahrzeug_mitglieder"], "funkrufname"),
        vec!["Florian 1", "Florian 2"],
        "Fahrzeuge nach id, nicht nach Zuordnungsreihenfolge"
    );
    assert_eq!(
        eintrag(&liste, verpflegung)["material_mitglieder"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["em_id"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        vec![mat_a, mat_b],
        "Material nach id"
    );
    assert_eq!(
        namen(
            &eintrag(&liste, verpflegung)["material_mitglieder"],
            "bezeichnung"
        ),
        vec!["Wolldecke", "Absperrband"]
    );

    // Sprechgruppen: ORDER BY betriebsart, sortier, bezeichnung.
    assert_eq!(
        namen(&eintrag(&liste, zug1)["sprechgruppen"], "bezeichnung"),
        vec!["111_D_ALPHA", "112_D_LEIT", "999_T_ZUG", "410_F_DRK"],
        "DMO vor TMO; dann sortier; bei Gleichstand die Bezeichnung"
    );
    assert_eq!(
        namen(&g11["sprechgruppen"], "bezeichnung"),
        vec!["999_T_ZUG"],
        "Sprechgruppen dürfen nicht zwischen Einheiten verrutschen"
    );
}

/// Ein Einsatz ohne Einheiten liefert eine leere Liste (kein Fehler) — der
/// Randfall der Satz-Aggregation über HTTP.
#[tokio::test]
async fn liste_ohne_einheiten_ist_leer() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(liste.as_array().unwrap().is_empty());
}

/// Zwei parallele Einsätze: pinnt, dass die Anreicherung aus LFH-225/F23 keine Kräfte,
/// Fahrzeuge oder Sprechgruppen eines fremden Einsatzes in die Liste zieht.
///
/// Wo die Isolation WIRKLICH herkommt (nachgemessen, nicht vermutet): nicht aus dem
/// Einsatz-Filter der Sammelabfragen, sondern aus der Schlüssel-Bindung beim Konsum.
/// `zu_anzeige_batch` liest die Maps ausschließlich per `remove(&row.id)`, und `row.id`
/// stammt aus einer bereits einsatz-gefilterten Abfrage; `einsatz_einheit.id` ist ein
/// global eindeutiger PK. Fremde Zeilen lägen also unter ihrem eigenen Schlüssel und
/// würden nie gelesen. Gegenprobe: weicht man den Einsatz-Filter in
/// `personal_mitglieder_map` auf, bleibt dieser Test grün — er ist gegen genau diese
/// Mutation blind.
///
/// Er hält trotzdem etwas fest, das kein anderer Test abdeckt: sobald die Anreicherung
/// künftig iteriert statt per Schlüssel entnommen wird (naheliegender Refactor, etwa um
/// die `remove`-Annahme „jede Einheit genau einmal" loszuwerden), wird der Einsatz-Filter
/// schlagartig sicherheitsrelevant — und dann schlägt dieser Test an.
#[tokio::test]
async fn liste_mischt_keine_kraefte_aus_einem_zweiten_einsatz() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let sg_a = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE_A", "TMO", 1).await;
    let sg_b = sprechgruppe_anlegen(&app, &admin, "200_T_LAGE_B", "TMO", 2).await;

    // Einsatz A: eine Einheit mit je einer Kraft, einem Fahrzeug und einer Sprechgruppe.
    let a = einsatz_anlegen(&app, &admin).await;
    let einheit_a = einheit_unter(&app, &admin, a, "Zug A", None, &[sg_a]).await;
    let kraft_a = kraft_anlegen(&app, &admin, a, "Anton", "fuehrer").await;
    personal_zuordnen(&app, &admin, a, einheit_a, kraft_a).await;
    let fz_a = fahrzeug_anlegen(&app, &admin, a, "Florian A").await;
    fahrzeug_zuordnen(&app, &admin, a, einheit_a, fz_a).await;

    // Einsatz B: eigene Einheit, eigene Kräfte — darf in A nirgends auftauchen.
    let b = einsatz_anlegen(&app, &admin).await;
    let einheit_b = einheit_unter(&app, &admin, b, "Zug B", None, &[sg_b]).await;
    for name in ["Berta", "Bruno", "Bernd"] {
        let k = kraft_anlegen(&app, &admin, b, name, "mannschaft").await;
        personal_zuordnen(&app, &admin, b, einheit_b, k).await;
    }
    let fz_b = fahrzeug_anlegen(&app, &admin, b, "Florian B").await;
    fahrzeug_zuordnen(&app, &admin, b, einheit_b, fz_b).await;

    let (status, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{a}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        liste.as_array().unwrap().len(),
        1,
        "Einsatz A hat genau eine Einheit"
    );

    let e = eintrag(&liste, einheit_a);
    assert_eq!(
        namen(&e["personal_mitglieder"], "name"),
        vec!["Anton"],
        "nur die Kraft aus Einsatz A"
    );
    assert_eq!(
        namen(&e["fahrzeug_mitglieder"], "funkrufname"),
        vec!["Florian A"],
        "nur das Fahrzeug aus Einsatz A"
    );
    assert_eq!(
        namen(&e["sprechgruppen"], "bezeichnung"),
        vec!["100_T_LAGE_A"],
        "nur die Sprechgruppe aus Einsatz A"
    );
    assert_eq!(
        staerke(e, "ist"),
        (1, 0, 0),
        "die drei Mannschafter aus Einsatz B dürfen die Stärke nicht aufblähen"
    );
    assert_eq!(
        staerke(e, "ist_kumuliert"),
        (1, 0, 0),
        "auch die kumulierte Stärke bleibt auf den eigenen Einsatz beschränkt"
    );
}

// ---------- LFH-306: Teil-PATCH mit Tri-State ----------

/// Bildet eine Einheit mit VOLL besetzten Nebenfeldern (Soll-Trio, Bemerkung, Funkrufname,
/// Verbindungen, Sortierung) und ordnet ihr eine Sprechgruppe zu.
async fn einheit_voll(app: &axum::Router, cookie: &str, einsatz: i64, sg: i64) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        cookie,
        Some(&format!(
            r#"{{"name":"1. Zug","soll_fuehrer":1,"soll_unterfuehrer":3,"soll_mannschaft":18,
                 "bemerkung":"Bem","funkrufname":"Florian HM 12/44",
                 "verbindungen":[{{"mittel":"mobil","wert":"0170/12345","hinweis":"Zugführer"}}],
                 "sortier":42,"sprechgruppe_ids":[{sg}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    json["id"].as_i64().unwrap()
}

/// **Der fachliche Kern des Commits.** Bildet exakt den `fuehrerSetzen`-Aufruf der
/// Einheiten-Seite nach: ein PATCH, der NUR `fuehrer_id` trägt. Unter dem alten Vollersatz
/// löschte dieser Request stillschweigend Kommunikationsmittel, Erreichbarkeit und die
/// Sprechgruppen-Zuordnung der Einheit und nullte das Soll-Trio. Seit LLH-1134 sind es die
/// Verbindungen.
#[tokio::test]
async fn patch_fuehrer_laesst_verbindungen_und_sprechgruppen_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Chef").await;
    personal_zuordnen(&app, &admin, einsatz, e, ep).await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{ep}}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["fuehrer_id"], ep);
    assert_eq!(json["name"], "1. Zug", "Pflichtfeld unberührt");
    assert_eq!(json["verbindungen"][0]["mittel"], "mobil");
    assert_eq!(json["verbindungen"][0]["wert"], "0170/12345");
    assert_eq!(json["verbindungen"][0]["hinweis"], "Zugführer");
    assert_eq!(json["bemerkung"], "Bem");
    assert_eq!(json["funkrufname"], "Florian HM 12/44");
    assert_eq!(json["sortier"], 42);
    assert_eq!(json["soll"]["fuehrer"], 1);
    assert_eq!(json["soll"]["unterfuehrer"], 3);
    assert_eq!(json["soll"]["mannschaft"], 18);
    assert_eq!(
        namen(&json["sprechgruppen"], "bezeichnung"),
        vec!["100_T_LAGE"],
        "Sprechgruppen-Zuordnung darf ein Patch ohne den Key nicht löschen"
    );
}

/// Die Änderungserkennung des Führers hängt jetzt an „Feld im Patch enthalten UND Wert
/// verschieden". Ein Patch ohne `fuehrer_id` darf keinen Führerwechsel auf `None` und
/// damit auch keinen ETB-Eintrag auslösen. Der ETB-Zähler ist die Assertion, die ein
/// reiner Spaltenvergleich nicht sichtbar machen würde.
#[tokio::test]
async fn patch_ohne_fuehrer_id_loest_keinen_fuehrerwechsel_aus() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Chef").await;
    personal_zuordnen(&app, &admin, einsatz, e, ep).await;
    // Führer setzen (erzeugt EINEN ETB-Eintrag).
    anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{ep}}}"#)),
    )
    .await;
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    // Patch ohne `fuehrer_id` → kein Wechsel, kein ETB-Eintrag, Führer bleibt.
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(r#"{"bemerkung":"neue Bemerkung"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["fuehrer_id"], ep, "Führer bleibt gesetzt");
    assert_eq!(json["bemerkung"], "neue Bemerkung");
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        vorher,
        "kein Führerwechsel → kein ETB-Eintrag"
    );
}

/// Grenzt gegen den vorigen ab: der Leer-Weg bleibt offen. `null` entfernt den Führer
/// UND schreibt dafür den ETB-Eintrag.
#[tokio::test]
async fn patch_fuehrer_id_null_entfernt_fuehrer() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Chef").await;
    personal_zuordnen(&app, &admin, einsatz, e, ep).await;
    anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{ep}}}"#)),
    )
    .await;
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(r#"{"fuehrer_id":null}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(json["fuehrer_id"].is_null());
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        vorher + 1,
        "Führer entfernt → genau ein ETB-Eintrag"
    );
}

/// `sprechgruppe_ids` war schon vor LFH-306 tri-state — der Test pinnt, dass der Umbau
/// die Semantik nicht verdreht hat: absent = unverändert, `[]` = leeren.
#[tokio::test]
async fn patch_ohne_sprechgruppe_ids_laesst_zuordnung_stehen_leeres_array_leert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;

    let (_, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(r#"{"name":"Umbenannt"}"#),
    )
    .await;
    assert_eq!(
        namen(&json["sprechgruppen"], "bezeichnung"),
        vec!["100_T_LAGE"]
    );

    let (_, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(r#"{"sprechgruppe_ids":[]}"#),
    )
    .await;
    assert!(json["sprechgruppen"].as_array().unwrap().is_empty());
}

/// LLH-1692: Eine nicht zuordenbare Sprechgruppe lehnt der PATCH ab, bevor er etwas schreibt.
/// Vorher stand die übrige Änderung schon gespeichert, ohne ETB-Eintrag und ohne Live-Ereignis,
/// und der Client bekam trotzdem 422.
#[tokio::test]
async fn patch_mit_unbekannter_sprechgruppe_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(r#"{"name":"Umbenannt","sortier":7,"sprechgruppe_ids":[987654]}"#),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let json = eintrag(&liste, e);
    assert_ne!(json["name"], "Umbenannt", "patche lief vor der Prüfung");
    assert_ne!(json["sortier"], 7);
    assert_eq!(
        namen(&json["sprechgruppen"], "bezeichnung"),
        vec!["100_T_LAGE"]
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb_vorher);
}

/// LLH-1692: Auch das Paar aus Katalog- und gleichnamiger Einsatz-Sprechgruppe (409, LLH-1645)
/// erkennt der PATCH vor dem ersten Schreiben: der Abschnitt bleibt, kein ETB-Eintrag. Die
/// Prüfung in der Schreibtransaktion bleibt für das Rennen (LLH-1650).
#[tokio::test]
async fn sprechgruppen_paar_scheitert_vor_dem_abschnittswechsel() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "412_F_DRK", "TMO", 10).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/talk-groups/{sg}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/talk-groups"),
        &admin,
        Some(r#"{"bezeichnung":"412_F_DRK","betriebsart":"TMO"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, abschnitt) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(r#"{"name":"Nord"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let aid = abschnitt["id"].as_i64().unwrap();
    let e = einheit_bilden(&app, &admin, einsatz, "1. Zug").await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        Some(&format!(
            r#"{{"abschnitt_id":{aid},"sprechgruppe_ids":[{sg}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json:?}");
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert!(
        eintrag(&liste, e)["abschnitt_id"].is_null(),
        "patche lief vor der Paarprüfung"
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb_vorher);
}

/// Effektivzustands-Prüfung des Soll-Trios: EIN Feld patchen ist zulässig, weil der
/// Bestand die anderen zwei trägt; das Trio halb zu leeren bleibt 400; alle drei `null`
/// leert es legitim.
#[tokio::test]
async fn patch_soll_trio_prueft_gegen_bestand() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let pfad = format!("/api/incidents/{einsatz}/units/{e}");

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"soll_mannschaft":20}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["soll"]["fuehrer"], 1);
    assert_eq!(json["soll"]["mannschaft"], 20);

    assert_eq!(
        anfrage(
            &app,
            "PATCH",
            &pfad,
            &admin,
            Some(r#"{"soll_fuehrer":null}"#)
        )
        .await
        .0,
        StatusCode::BAD_REQUEST,
        "Trio darf nicht halb geleert werden"
    );

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"soll_fuehrer":null,"soll_unterfuehrer":null,"soll_mannschaft":null}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(json["soll"].is_null());
}

/// Statuscode-Konvention (LFH-305): vorhandenes-aber-leeres Pflichtfeld → 400, absentes
/// geht durch. Der Kontrast ist die Aussage.
#[tokio::test]
async fn patch_leerer_name_ist_400_absenter_laesst_namen_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "100_T_LAGE", "TMO", 10).await;
    let e = einheit_voll(&app, &admin, einsatz, sg).await;
    let pfad = format!("/api/incidents/{einsatz}/units/{e}");

    assert_eq!(
        anfrage(&app, "PATCH", &pfad, &admin, Some(r#"{"name":"   "}"#))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let (status, json) = anfrage(&app, "PATCH", &pfad, &admin, Some(r#"{"sortier":9}"#)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["name"], "1. Zug");
    assert_eq!(json["sortier"], 9);
}

// ── LFH-609: Einheitenstatus (abgeleitet aus Fahrzeugen, Handstatus als Rückfall) ────

async fn status_id(app: &axum::Router, cookie: &str, label: &str) -> i64 {
    let (_, stati) = anfrage(app, "GET", "/api/vehicle-statuses", cookie, None).await;
    stati
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["label"] == label)
        .unwrap_or_else(|| panic!("Status {label} im Seed"))["id"]
        .as_i64()
        .unwrap()
}

async fn einheit_json(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    id: i64,
) -> serde_json::Value {
    let (_, liste) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        cookie,
        None,
    )
    .await;
    liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == id)
        .unwrap()
        .clone()
}

async fn hand_status(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    einheit: i64,
    body: &str,
) -> (StatusCode, serde_json::Value) {
    anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{einheit}/status"),
        cookie,
        Some(body),
    )
    .await
}

#[tokio::test]
async fn einheit_ohne_fahrzeug_fuehrt_handstatus_mit_etb_und_seit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Fachberater EVU").await;

    let neu = einheit_json(&app, &admin, einsatz, e).await;
    assert_eq!(neu["status"]["quelle"], "ohne");

    let s4 = status_id(&app, &admin, "4 – Am Einsatzort").await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s4}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["status"]["quelle"], "hand");
    assert_eq!(json["status"]["status"]["status_id"], s4);
    assert_eq!(json["status"]["kategorie"], "gebunden");
    assert!(json["status"]["seit"].is_string());
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher + 1
    );

    // Derselbe Status erneut: kein Wechsel, kein ETB.
    let (s, _) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s4}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher + 1
    );

    // null löscht.
    let (s, json) = hand_status(&app, &admin, einsatz, e, r#"{"status_id":null}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["status"]["quelle"], "ohne");
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher + 2
    );
}

#[tokio::test]
async fn handstatus_formfehler_400_und_zusammenhang_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;

    assert_eq!(
        hand_status(&app, &admin, einsatz, e, r#"{"status_id":999999}"#)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        hand_status(&app, &admin, einsatz, e, "{}").await.0,
        StatusCode::BAD_REQUEST
    );

    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    assert_eq!(
        hand_status(
            &app,
            &admin,
            einsatz,
            e,
            &format!(r#"{{"status_id":{s2}}}"#)
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY,
        "mit Fahrzeug führen die Fahrzeuge den Status"
    );
}

#[tokio::test]
async fn handstatus_ruht_unter_fahrzeugen_und_bleibt_loeschbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let (s, _) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s2}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);

    // Mit Fahrzeug führen die Fahrzeuge; der Handstatus ist nicht zu sehen.
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    assert_eq!(
        einheit_json(&app, &admin, einsatz, e).await["status"]["quelle"],
        "fahrzeuge"
    );

    // Gibt die Einheit das Fahrzeug ab, gilt der gespeicherte Handstatus wieder.
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let j = einheit_json(&app, &admin, einsatz, e).await;
    assert_eq!(j["status"]["quelle"], "hand");
    assert_eq!(j["status"]["status"]["status_id"], s2);

    // Löschen geht auch, solange Fahrzeuge da sind — sonst bliebe der alte Wert stehen.
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let (s, _) = hand_status(&app, &admin, einsatz, e, r#"{"status_id":null}"#).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(
        einheit_json(&app, &admin, einsatz, e).await["status"]["quelle"],
        "ohne"
    );
}

#[tokio::test]
async fn beobachter_darf_keinen_handstatus_setzen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "X").await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, erika, "beobachter").await;
    let erika_c = login_cookie(&app, "erika", "erikapw1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    assert_eq!(
        hand_status(
            &app,
            &erika_c,
            einsatz,
            e,
            &format!(r#"{{"status_id":{s2}}}"#)
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn einheitenstatus_folgt_den_fahrzeugen_gemeinsam_oder_gemischt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let a = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    let b = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 2").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, a).await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, b).await;

    // Beide tragen den Initialstatus → gemeinsam, mit „Seit“.
    let j = einheit_json(&app, &admin, einsatz, e).await;
    assert_eq!(j["status"]["quelle"], "fahrzeuge");
    assert!(j["status"]["seit"].is_string());
    assert!(j["fahrzeug_mitglieder"][0]["status"]["status_id"].is_i64());

    // Eines wechselt → gemischt, Verteilung 1/1, ohne „Seit“.
    let s6 = status_id(&app, &admin, "6 – Nicht einsatzbereit").await;
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/vehicles/{b}"),
        &admin,
        Some(&format!(r#"{{"status_id":{s6}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let j = einheit_json(&app, &admin, einsatz, e).await;
    assert_eq!(j["status"]["quelle"], "gemischt");
    assert!(!j["status"].as_object().unwrap().contains_key("seit"));
    let anzahlen: Vec<i64> = j["status"]["verteilung"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["anzahl"].as_i64().unwrap())
        .collect();
    assert_eq!(anzahlen, vec![1, 1]);
}

// ---------- LFH-614: Funkrufname als Stammfeld der Einheit ----------

/// Anlegen trimmt, PATCH ändert, `null` und Leerraum leeren. Der geleerte Wert fehlt im
/// JSON (`skip_serializing_if`, Norm LFH-265) — geprüft per `contains_key`, weil
/// `json["funkrufname"]` einen fehlenden Key nicht von `null` unterscheidet.
#[tokio::test]
async fn funkrufname_anlegen_aendern_und_leeren() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(r#"{"name":"1. Zug","funkrufname":"  Florian HM 12/44  "}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(
        json["funkrufname"], "Florian HM 12/44",
        "wird getrimmt gespeichert"
    );
    let e = json["id"].as_i64().unwrap();
    let pfad = format!("/api/incidents/{einsatz}/units/{e}");

    let (s, json) = anfrage(&app, "PATCH", &pfad, &admin, Some(r#"{"name":"Zug 1"}"#)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        json["funkrufname"], "Florian HM 12/44",
        "ein Patch ohne den Key lässt den Rufnamen stehen"
    );

    let (_, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"funkrufname":"Heros 3/1"}"#),
    )
    .await;
    assert_eq!(json["funkrufname"], "Heros 3/1");

    let (s, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"funkrufname":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(!json.as_object().unwrap().contains_key("funkrufname"));

    anfrage(&app, "PATCH", &pfad, &admin, Some(r#"{"funkrufname":"X"}"#)).await;
    let (_, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"funkrufname":"   "}"#),
    )
    .await;
    assert!(
        !json.as_object().unwrap().contains_key("funkrufname"),
        "Leerraum ist der Leerwunsch, kein Leerstring in der Spalte"
    );

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(r#"{"name":"2. Zug"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert!(!json.as_object().unwrap().contains_key("funkrufname"));
}

// ---------- LLH-1134: Telefon und weitere Verbindungen ----------

/// Gegenstück zu `tests/einsatzabschnitt.rs`: Verbindungen ersetzen beim Bilden und Ändern die
/// Liste, ein unbekanntes Mittel ist 400, und die Altfelder sind 400 statt still verworfen.
#[tokio::test]
async fn verbindungen_beim_bilden_und_aendern_altfelder_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}/units");

    for body in [
        r#"{"name":"1. Zug","kommunikationsmittel":"digitalfunk"}"#,
        r#"{"name":"1. Zug","erreichbarkeit":"0151"}"#,
        r#"{"name":"1. Zug","verbindungen":[{"mittel":"funk","wert":"0151"}]}"#,
    ] {
        let (s, json) = anfrage(&app, "POST", &basis, &admin, Some(body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {json}");
    }
    let (_, liste) = anfrage(&app, "GET", &basis, &admin, None).await;
    assert!(
        liste.as_array().unwrap().is_empty(),
        "abgelehnt bildet nichts"
    );

    let (s, json) = anfrage(
        &app,
        "POST",
        &basis,
        &admin,
        Some(r#"{"name":"1. Zug","verbindungen":[{"mittel":"mobil","wert":"0151 1"}]}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json["verbindungen"][0]["wert"], "0151 1");
    assert!(json.get("erreichbarkeit").is_none());
    let pfad = format!("{basis}/{}", json["id"]);

    let (s, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"verbindungen":[{"mittel":"fax","wert":"0511 9"},{"mittel":"mobil","wert":"0151 2"}]}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let werte: Vec<&str> = json["verbindungen"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["wert"].as_str().unwrap())
        .collect();
    assert_eq!(werte, ["0511 9", "0151 2"]);
    for body in [
        r#"{"erreichbarkeit":""}"#,
        r#"{"kommunikationsmittel":null}"#,
    ] {
        let (s, _) = anfrage(&app, "PATCH", &pfad, &admin, Some(body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}");
    }
}

// ── Auflösen und Stornieren (LLH-1079) ──────────────────────────────────────────────────────

async fn einheiten_namen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    query: &str,
) -> Vec<String> {
    let (s, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/units{query}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    json.as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap().to_string())
        .collect()
}

/// Spec „Aufgelöste Einheit bleibt im Nachweis“: eine Einheit mit Mitglied bleibt als aufgelöst
/// stehen, steht unter `?aufgeloeste=1`, und jeder Schreibweg an ihr ist 409. Eine leere Einheit
/// lässt sich stornieren (gelöscht), eine mit Spur nicht (422).
#[tokio::test]
async fn aufloesen_bleibt_im_nachweis_und_stornieren_nur_ohne_spur() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zug = einheit_bilden(&app, &admin, einsatz, "1. Zug").await;
    let leer = einheit_bilden(&app, &admin, einsatz, "Fehlanlage").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    let pfad = |e: i64, rest: &str| format!("/api/incidents/{einsatz}/units/{e}{rest}");
    let (s, _) = anfrage(
        &app,
        "PUT",
        &pfad(zug, &format!("/personnel/{ep}")),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    let (s, json) = anfrage(&app, "POST", &pfad(zug, "/annul"), &admin, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["error"],
        "Der Einheit gehört Personal an; die Einheit lässt sich nur auflösen"
    );

    let (s, _) = anfrage(&app, "DELETE", &pfad(zug, ""), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(
        einheiten_namen(&app, &admin, einsatz, "").await,
        ["Fehlanlage"]
    );
    assert_eq!(
        einheiten_namen(&app, &admin, einsatz, "?aufgeloeste=1").await,
        ["1. Zug"]
    );
    for (methode, rest, body) in [
        ("DELETE", "", None),
        ("POST", "/annul", None),
        ("PATCH", "", Some(r#"{"bemerkung":"x"}"#)),
        ("PATCH", "/position", Some(r#"{"lat":52.0,"lon":10.0}"#)),
        ("PUT", "/status", Some(r#"{"status_id":null}"#)),
        ("PUT", &format!("/personnel/{ep}"), None),
    ] {
        let (s, json) = anfrage(&app, methode, &pfad(zug, rest), &admin, body).await;
        assert_eq!(s, StatusCode::CONFLICT, "{methode} {rest}: {json}");
    }

    let (s, _) = anfrage(&app, "POST", &pfad(leer, "/annul"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert!(einheiten_namen(&app, &admin, einsatz, "").await.is_empty());
    assert_eq!(
        einheiten_namen(&app, &admin, einsatz, "?aufgeloeste=1").await,
        ["1. Zug"],
        "die stornierte Einheit ist gelöscht, nicht aufgelöst"
    );
    // Disponiert, gebildet ×2, zugeordnet, aufgelöst, storniert.
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 6);
}

/// LLH-1266 (Change `oq1yp0k5-aufgeloeste-einheit-lesend`): der Server liefert die letzte
/// Besetzung einer aufgelösten Einheit, und der ETB-Eintrag der Auflösung nennt sie
/// (`einheiten`), auch unter dem Filter „betrifft Einheit“. Ein Handeintrag trägt eine leere
/// Liste; die stornierte Fehlanlage verknüpft nichts.
#[tokio::test]
async fn aufgeloeste_einheit_liefert_letzte_besetzung_und_etb_verweis() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zug = einheit_bilden(&app, &admin, einsatz, "Florian 1").await;
    let leer = einheit_bilden(&app, &admin, einsatz, "Fehlanlage").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    let pfad = |e: i64, rest: &str| format!("/api/incidents/{einsatz}/units/{e}{rest}");
    let (s, _) = anfrage(
        &app,
        "PUT",
        &pfad(zug, &format!("/personnel/{ep}")),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage(&app, "DELETE", &pfad(zug, ""), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage(&app, "POST", &pfad(leer, "/annul"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        Some(r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Handeintrag"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let (_, aufgeloeste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units?aufgeloeste=1"),
        &admin,
        None,
    )
    .await;
    let besetzung = &aufgeloeste[0]["letzte_besetzung"];
    assert_eq!(besetzung["personal"][0]["ep_id"], ep, "{aufgeloeste}");
    assert_eq!(besetzung["personal"][0]["name"], "Anna");
    assert_eq!(besetzung["fahrzeuge"], serde_json::json!([]));
    assert_eq!(besetzung["material"], serde_json::json!([]));
    let (_, aktive) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert!(aktive
        .as_array()
        .unwrap()
        .iter()
        .all(|e| !e.as_object().unwrap().contains_key("letzte_besetzung")));

    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let eintrag = |inhalt: &str| {
        etb.as_array()
            .unwrap()
            .iter()
            .find(|e| e["inhalt"] == inhalt)
            .unwrap_or_else(|| panic!("{inhalt} fehlt: {etb}"))
            .clone()
    };
    assert_eq!(
        eintrag("Einheit «Florian 1» aufgelöst")["einheiten"],
        serde_json::json!([{ "id": zug, "name": "Florian 1" }])
    );
    assert_eq!(
        eintrag("Einheit «Fehlanlage» storniert (Fehlanlage)")["einheiten"],
        serde_json::json!([])
    );
    assert_eq!(eintrag("Handeintrag")["einheiten"], serde_json::json!([]));

    let (_, gefiltert) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb?einheit_id={zug}"),
        &admin,
        None,
    )
    .await;
    assert!(
        gefiltert
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["inhalt"] == "Einheit «Florian 1» aufgelöst"),
        "{gefiltert}"
    );
}

/// Spec `material-liste`, „Umhängen nennt die alte Einheit“ (LLH-1093, design.md D5), im
/// Wortlaut des Ortswechsels (LLH-1224 D11): der ETB-Eintrag nennt beide Einheiten, beide werden
/// live gemeldet; dieselbe Einheit noch einmal schreibt nichts; eine aufgelöste Zieleinheit ist
/// 409.
#[tokio::test]
async fn material_umhaengen_nennt_die_alte_einheit() {
    let (app, live) = common::setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = material_anlegen(&app, &admin, einsatz, "Wolldecke").await;
    let a = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Staffel B").await;
    let zuordnen = |eid: i64| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            anfrage(
                &app,
                "PATCH",
                &format!("/api/incidents/{einsatz}/material/{em}"),
                &admin,
                Some(&format!(r#"{{"einheit_id":{eid}}}"#)),
            )
            .await
        }
    };
    let (s, json) = zuordnen(a).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(texte
        .iter()
        .any(|t| t == "Material «Wolldecke» (×3): ohne Ort → Einheit «Staffel A»"));

    let mut rx = live.abonniere(einsatz);
    let (s, json) = zuordnen(b).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Material «Wolldecke» (×3): Einheit «Staffel A» → Einheit «Staffel B»"),
        "{texte:?}"
    );
    let mut gemeldet = common::objekt_ereignisse(&mut rx, &[("einheit", "einheit_id")]);
    gemeldet.sort();
    let mut erwartet = vec![("einheit".to_string(), a), ("einheit".to_string(), b)];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet, "alte und neue Einheit");
    let (_, einheiten) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let mitglieder = |eid: i64| {
        einheiten
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == eid)
            .unwrap()["material_mitglieder"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!((mitglieder(a), mitglieder(b)), (0, 1));

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, _) = zuordnen(b).await;
    assert_eq!(s, StatusCode::OK, "dieselbe Einheit");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
    assert_eq!(
        common::objekt_ereignisse(&mut rx, &[("einheit", "einheit_id")]),
        vec![],
        "dieselbe Einheit meldet nichts"
    );

    // Mit einem Mitglied bleibt die Einheit beim Auflösen als aufgelöst stehen (LLH-1079).
    let trage = material_anlegen(&app, &admin, einsatz, "Trage").await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{trage}"),
        &admin,
        Some(&format!(r#"{{"einheit_id":{a}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{a}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, json) = zuordnen(a).await;
    assert_eq!(s, StatusCode::CONFLICT, "aufgelöste Zieleinheit: {json}");
}

// ── Fahrzeuge bearbeiten (LLH-1073 Teil I) ───────────────────────────────────────────────

/// Spec `eingabegrenzen`, „Name einer Einheit ist begrenzt“: höchstens 200 Zeichen beim Bilden
/// und beim Ändern, sonst 400, bevor etwas geschrieben wird.
#[tokio::test]
async fn name_ueber_der_grenze_ist_400_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let lang = "Z".repeat(201);
    let pfad = format!("/api/incidents/{einsatz}/units");
    let (s, json) = anfrage(
        &app,
        "POST",
        &pfad,
        &admin,
        Some(&format!(r#"{{"name":"{lang}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    assert!(json["error"]
        .as_str()
        .unwrap()
        .contains("darf höchstens 200 Zeichen lang sein"));
    let (_, liste) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert!(liste.as_array().unwrap().is_empty());
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 0);

    let e = einheit_bilden(&app, &admin, einsatz, &"Z".repeat(200)).await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("{pfad}/{e}"),
        &admin,
        Some(&format!(r#"{{"name":"{lang}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    let (_, liste) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(eintrag(&liste, e)["name"], "Z".repeat(200));
}

/// Spec `eingabegrenzen`, „Freitexte einer Einheit sind begrenzt“ (LLH-1242): Bemerkung und
/// Funkrufname über der Grenze (Verbindungen: `verbindungen_beim_bilden_und_aendern_altfelder_400`) sind beim Bilden und beim Ändern 400, bevor etwas
/// geschrieben wird; genau an der Grenze wird gespeichert.
#[tokio::test]
async fn freitexte_ueber_der_grenze_sind_400_und_schreiben_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let pfad = format!("/api/incidents/{einsatz}/units");
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    for (feld, etikett, max) in [
        ("bemerkung", "Bemerkung", 2_000),
        ("funkrufname", "Funkrufname", 200),
    ] {
        let zu_lang = "Z".repeat(max + 1);
        let body = serde_json::json!({ "name": "Zug 2", feld: zu_lang }).to_string();
        let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "POST {feld}: {json}");
        assert!(
            json["error"]
                .as_str()
                .unwrap()
                .contains(&format!("{etikett} darf höchstens {max} Zeichen lang sein")),
            "POST {feld}: {json}"
        );
        let (_, liste) = anfrage(&app, "GET", &pfad, &admin, None).await;
        assert_eq!(
            liste.as_array().unwrap().len(),
            1,
            "POST {feld} hat gebildet"
        );
        assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb_vorher);

        let body = serde_json::json!({ feld: zu_lang }).to_string();
        let (s, json) = anfrage(&app, "PATCH", &format!("{pfad}/{e}"), &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "PATCH {feld}: {json}");
        let (_, liste) = anfrage(&app, "GET", &pfad, &admin, None).await;
        assert!(
            eintrag(&liste, e)[feld].is_null(),
            "PATCH {feld} hat geschrieben"
        );

        let genau = "Z".repeat(max);
        let body = serde_json::json!({ feld: genau }).to_string();
        let (s, json) = anfrage(&app, "PATCH", &format!("{pfad}/{e}"), &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::OK, "PATCH {feld} an der Grenze: {json}");
        assert_eq!(json[feld], genau);
        let body = serde_json::json!({ feld: null }).to_string();
        let (s, _) = anfrage(&app, "PATCH", &format!("{pfad}/{e}"), &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::OK);
    }

    // Die Grenze kommt vor dem 409 einer aufgelösten Einheit (`src/AGENTS.md`, „Eingabegrenzen“).
    // Mit Mitglied löst DELETE auf, statt die Einheit zu löschen.
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let (s, _) = anfrage(&app, "DELETE", &format!("{pfad}/{e}"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let kurz = serde_json::json!({ "bemerkung": "Z" }).to_string();
    let (s, _) = anfrage(&app, "PATCH", &format!("{pfad}/{e}"), &admin, Some(&kurz)).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let lang = serde_json::json!({ "bemerkung": "Z".repeat(2_001) }).to_string();
    let (s, json) = anfrage(&app, "PATCH", &format!("{pfad}/{e}"), &admin, Some(&lang)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "aufgelöst: {json}");
}

/// Spec `fahrzeug-bearbeitung`, „Einheit eines Fahrzeugs in der Liste ändern“ (design.md D2): ein
/// Wechsel A → B nennt im ETB die vorige Einheit und meldet beide Einheiten und das Fahrzeug;
/// dieselbe Einheit noch einmal schreibt und meldet nichts.
#[tokio::test]
async fn fahrzeug_umhaengen_nennt_die_alte_einheit() {
    let (app, live) = common::setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let a = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let zuordnen = |eid: i64| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            anfrage(
                &app,
                "PUT",
                &format!("/api/incidents/{einsatz}/units/{eid}/vehicles/{ef}"),
                &admin,
                None,
            )
            .await
        }
    };
    let (s, json) = zuordnen(a).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{json}");
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Einheit «Zug 1»: Fahrzeug «83-1» zugeordnet"),
        "{texte:?}"
    );

    let mut rx = live.abonniere(einsatz);
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = zuordnen(b).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{json}");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl + 1);
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Einheit «Zug 2»: Fahrzeug «83-1» zugeordnet, vorher «Zug 1»"),
        "{texte:?}"
    );
    let mut gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[("einheit", "einheit_id"), ("fahrzeug", "fahrzeug_id")],
    );
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), a),
        ("einheit".to_string(), b),
        ("fahrzeug".to_string(), ef),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet, "alte und neue Einheit, das Fahrzeug");
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let mitglieder = |eid: i64| {
        eintrag(&liste, eid)["fahrzeug_mitglieder"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!((mitglieder(a), mitglieder(b)), (0, 1));

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, _) = zuordnen(b).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "dieselbe Einheit");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
    assert_eq!(
        common::objekt_ereignisse(
            &mut rx,
            &[("einheit", "einheit_id"), ("fahrzeug", "fahrzeug_id")]
        ),
        vec![],
        "dieselbe Einheit meldet nichts"
    );
}

/// LLH-1238: Ein Fahrzeug, das von «Zug 1» nach «Zug 2» umgehängt wird, nimmt seine Besatzung
/// mit, die «Zug 1» oder keiner Einheit angehörte; der Führer von «Zug 1» bleibt dort, ebenso wer
/// einer dritten Einheit angehört. Ein ETB-Eintrag nennt Fahrzeug, vorige Einheit und Besatzung;
/// gemeldet werden beide Einheiten, das Fahrzeug und jede mitgekommene Person.
#[tokio::test]
async fn fahrzeug_umhaengen_nimmt_die_besatzung_mit() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let zug1 = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let zug2 = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let zug3 = einheit_bilden(&app, &admin, einsatz, "Zug 3").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, zug1, ef).await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna", "mannschaft").await;
    let berta = kraft_anlegen(&app, &admin, einsatz, "Berta", "mannschaft").await;
    let chef = kraft_anlegen(&app, &admin, einsatz, "Chef", "fuehrer").await;
    let dora = kraft_anlegen(&app, &admin, einsatz, "Dora", "mannschaft").await;
    let emil = kraft_anlegen(&app, &admin, einsatz, "Emil", "mannschaft").await;
    for ep in [anna, berta, chef] {
        personal_zuordnen(&app, &admin, einsatz, zug1, ep).await;
    }
    personal_zuordnen(&app, &admin, einsatz, zug3, dora).await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{zug1}"),
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{chef}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    for ep in [anna, berta, chef, dora, emil] {
        besatzung_zuordnen(&app, &admin, einsatz, ef, ep).await;
    }
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let mut rx = live.abonniere(einsatz);

    fahrzeug_zuordnen(&app, &admin, einsatz, zug2, ef).await;

    assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, Some(zug2));
    for ep in [anna, berta, emil] {
        assert_eq!(bezug_der_person(&pool, ep).await, (Some(zug2), Some(ef)));
    }
    assert_eq!(bezug_der_person(&pool, chef).await, (Some(zug1), Some(ef)));
    assert_eq!(bezug_der_person(&pool, dora).await, (Some(zug3), Some(ef)));
    let fuehrer: Option<i64> =
        sqlx::query_scalar("SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?")
            .bind(zug1)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(fuehrer, Some(chef), "«Zug 1» behält seinen Führer");

    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl + 1);
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    let erwartet = "Einheit «Zug 2»: Fahrzeug «83-1» zugeordnet, vorher «Zug 1»; \
                    Besatzung kommt mit: Anna, Berta, Emil";
    assert!(texte.iter().any(|t| t == erwartet), "{texte:?}");

    let mut gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[
            ("einheit", "einheit_id"),
            ("fahrzeug", "fahrzeug_id"),
            ("personal", "personal_id"),
        ],
    );
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), zug1),
        ("einheit".to_string(), zug2),
        ("fahrzeug".to_string(), ef),
        ("personal".to_string(), anna),
        ("personal".to_string(), berta),
        ("personal".to_string(), emil),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet);

    // Die Liste zeigt die Besatzung in «Zug 2»; in «Zug 1» bleibt nur der Führer.
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        namen(&eintrag(&liste, zug2)["personal_mitglieder"], "name"),
        ["Anna", "Berta", "Emil"]
    );
    assert_eq!(
        namen(&eintrag(&liste, zug1)["personal_mitglieder"], "name"),
        ["Chef"]
    );
}

/// Der ETB nennt den aufgelösten Funkrufnamen, nicht den Namen vom Disponieren (design.md D2):
/// ein im Stamm umbenanntes Fahrzeug steht im Eintrag mit seinem jetzigen Namen.
#[tokio::test]
async fn fahrzeug_zuordnen_nennt_den_aufgeloesten_funkrufnamen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        "/api/vehicles",
        &admin,
        Some(r#"{"funkrufname":"Florian 1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let fz = json["id"].as_i64().unwrap();
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &admin,
        Some(&format!(r#"{{"fahrzeug_id":{fz}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let ef = json["id"].as_i64().unwrap();
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/vehicles/{fz}"),
        &admin,
        Some(r#"{"funkrufname":"Florian 1/1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let zug = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, zug, ef).await;
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Einheit «Zug 1»: Fahrzeug «Florian 1/1» zugeordnet"),
        "{texte:?}"
    );
}

// ── Fahrzeug als eigene Einheit führen (LLH-1073 Teil II) ────────────────────────────────

/// `einheit_id` und `fahrzeug_id` einer Disposition, direkt aus der Tabelle.
async fn bezug_der_person(pool: &sqlx::SqlitePool, ep: i64) -> (Option<i64>, Option<i64>) {
    sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM einsatz_personal WHERE id = ?")
        .bind(ep)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn einheit_des_fahrzeugs(pool: &sqlx::SqlitePool, ef: i64) -> Option<i64> {
    sqlx::query_scalar("SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ?")
        .bind(ef)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn zahl(pool: &sqlx::SqlitePool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

async fn besatzung_zuordnen(app: &axum::Router, cookie: &str, einsatz: i64, ef: i64, ep: i64) {
    let (s, json) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/vehicles/{ef}/crew/{ep}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{json}");
}

/// Spec `fahrzeug-bearbeitung`, „Einheit bilden schreibt alles oder nichts“ (design.md D9):
/// scheitert der ETB-Eintrag, gibt es weder Einheit noch Sprechgruppen, Fahrzeug- oder
/// Besatzungszuordnung. Ohne den Trigger gelingt dieselbe Anfrage (Gegenprobe).
#[tokio::test]
async fn bilden_schreibt_nichts_wenn_der_etb_scheitert() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sg = sprechgruppe_anlegen(&app, &admin, "TMO 1", "TMO", 1).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 44/1").await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna", "mannschaft").await;
    besatzung_zuordnen(&app, &admin, einsatz, ef, anna).await;
    sqlx::query(
        "CREATE TRIGGER etb_klemmt BEFORE INSERT ON etb_eintrag \
         BEGIN SELECT RAISE(ABORT, 'Testfehler: ETB'); END",
    )
    .execute(&pool)
    .await
    .unwrap();
    let rumpf =
        format!(r#"{{"name":"Florian 44/1","sprechgruppe_ids":[{sg}],"fahrzeug_ids":[{ef}]}}"#);
    let pfad = format!("/api/incidents/{einsatz}/units");
    for body in [r#"{"name":"1. Zug"}"#.to_string(), rumpf.clone()] {
        let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::INTERNAL_SERVER_ERROR, "{body}: {json}");
        assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz_einheit").await, 0);
        assert_eq!(
            zahl(&pool, "SELECT COUNT(*) FROM einsatz_einheit_sprechgruppe").await,
            0
        );
        assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, None);
        assert_eq!(bezug_der_person(&pool, anna).await, (None, Some(ef)));
    }

    sqlx::query("DROP TRIGGER etb_klemmt")
        .execute(&pool)
        .await
        .unwrap();
    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&rumpf)).await;
    assert_eq!(s, StatusCode::CREATED, "Gegenprobe ohne Trigger: {json}");
    let neu = json["id"].as_i64().unwrap();
    assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, Some(neu));
    assert_eq!(bezug_der_person(&pool, anna).await, (Some(neu), Some(ef)));
    assert_eq!(namen(&json["sprechgruppen"], "bezeichnung"), ["TMO 1"]);
}

/// Spec `fahrzeug-bearbeitung`, „Fahrzeug als eigene Einheit führen“ und „Besatzung kommt in
/// die neue Einheit mit“ (design.md D9–D11): das Fahrzeug gehört danach der neuen Einheit, die
/// Besatzung ohne Einheit kommt mit, wer einer anderen Einheit angehört, bleibt dort. Drei
/// ETB-Einträge in der Transaktion, Ereignisse für Einheit, Fahrzeug und jede mitgekommene
/// Person, keine Zeitachse aus dem Status des Fahrzeugs.
#[tokio::test]
async fn fahrzeug_als_eigene_einheit_nimmt_die_freie_besatzung_mit() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian Nachbarstadt 44/1").await;
    let zug = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let berta = kraft_anlegen(&app, &admin, einsatz, "Berta", "mannschaft").await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna", "unterfuehrer").await;
    let carl = kraft_anlegen(&app, &admin, einsatz, "Carl", "mannschaft").await;
    let dora = kraft_anlegen(&app, &admin, einsatz, "Dora", "mannschaft").await;
    personal_zuordnen(&app, &admin, einsatz, zug, carl).await;
    for ep in [berta, anna, carl] {
        besatzung_zuordnen(&app, &admin, einsatz, ef, ep).await;
    }
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let mut rx = live.abonniere(einsatz);

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(&format!(
            r#"{{"name":"Florian Nachbarstadt 44/1","fahrzeug_ids":[{ef},{ef}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let neu = json["id"].as_i64().unwrap();
    assert_eq!(json["name"], "Florian Nachbarstadt 44/1");
    assert_eq!(
        namen(&json["fahrzeug_mitglieder"], "funkrufname"),
        ["Florian Nachbarstadt 44/1"]
    );
    assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, Some(neu));
    assert_eq!(bezug_der_person(&pool, anna).await, (Some(neu), Some(ef)));
    assert_eq!(bezug_der_person(&pool, berta).await, (Some(neu), Some(ef)));
    assert_eq!(bezug_der_person(&pool, carl).await, (Some(zug), Some(ef)));
    assert_eq!(bezug_der_person(&pool, dora).await, (None, None));

    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl + 3);
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    for erwartet in [
        "Einheit «Florian Nachbarstadt 44/1» gebildet",
        "Einheit «Florian Nachbarstadt 44/1»: Fahrzeug «Florian Nachbarstadt 44/1» zugeordnet",
        "Einheit «Florian Nachbarstadt 44/1»: 2 Kräfte zugeordnet: Berta, Anna",
    ] {
        assert!(texte.iter().any(|t| t == erwartet), "{erwartet}: {texte:?}");
    }

    let mut gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[
            ("einheit", "einheit_id"),
            ("fahrzeug", "fahrzeug_id"),
            ("personal", "personal_id"),
        ],
    );
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), neu),
        ("fahrzeug".to_string(), ef),
        ("personal".to_string(), anna),
        ("personal".to_string(), berta),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet);

    // D11: kein Ereignis aus dem aktuellen Status des Fahrzeugs.
    let (s, z) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units/{neu}/timeline"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{z}");
    assert_eq!(z["ereignisse"], serde_json::json!([]), "{z}");
}

/// Bei genau einer mitkommenden Kraft steht der Wortlaut des Einzelwegs im ETB (LLH-1100 D1).
#[tokio::test]
async fn eine_mitkommende_kraft_steht_im_einzelwortlaut() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "RTW 1").await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna", "mannschaft").await;
    besatzung_zuordnen(&app, &admin, einsatz, ef, anna).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(&format!(r#"{{"name":"RTW 1","fahrzeug_ids":[{ef}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Einheit «RTW 1»: «Anna» zugeordnet"),
        "{texte:?}"
    );
}

/// Spec `fahrzeug-bearbeitung`, „Fahrzeug inzwischen zugeordnet“ (design.md D9): ein schon
/// zugeordnetes, ein entlassenes und ein unbekanntes Fahrzeug stehen je mit Grund im 422; keine
/// Einheit entsteht, das freie Fahrzeug bleibt frei, kein ETB-Eintrag.
#[tokio::test]
async fn zugeordnetes_oder_beendetes_fahrzeug_ist_422_mit_grund_je_fahrzeug() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frei = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let vergeben = fahrzeug_anlegen(&app, &admin, einsatz, "83-2").await;
    let weg = fahrzeug_anlegen(&app, &admin, einsatz, "83-3").await;
    // Ein freies Fahrzeug eines anderen Einsatzes ist hier unbekannt, nicht zuordenbar.
    let nachbarlage = einsatz_anlegen_mit(&app, &admin, "Nachbarlage").await;
    let fremd = fahrzeug_anlegen(&app, &admin, nachbarlage, "83-9").await;
    let zug2 = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, zug2, vergeben).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles/{weg}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        Some(&format!(
            r#"{{"name":"83-1","fahrzeug_ids":[{frei},{vergeben},{weg},{fremd},999999]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["zeilen"],
        serde_json::json!([
            {"art": "fahrzeug", "id": vergeben, "grund": "gehört zu «Zug 2»"},
            {"art": "fahrzeug", "id": weg, "grund": "entlassen"},
            {"art": "fahrzeug", "id": fremd, "grund": "unbekannt"},
            {"art": "fahrzeug", "id": 999999, "grund": "unbekannt"},
        ])
    );
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz_einheit").await, 1);
    assert_eq!(einheit_des_fahrzeugs(&pool, frei).await, None);
    assert_eq!(einheit_des_fahrzeugs(&pool, vergeben).await, Some(zug2));
    assert_eq!(einheit_des_fahrzeugs(&pool, fremd).await, None);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
}

/// Spec `eingabegrenzen`, „Fahrzeug- und Besatzungslisten sind entdoppelt und begrenzt“ und „Zu
/// langer Name beim Führen als Einheit“: 51 Fahrzeuge (gezählt vor dem Entdoppeln) oder ein Name
/// aus 201 Zeichen sind 400, bevor etwas geschrieben wird.
#[tokio::test]
async fn fahrzeugliste_und_name_sind_beim_bilden_begrenzt() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let pfad = format!("/api/incidents/{einsatz}/units");
    let viele = vec![ef.to_string(); 51].join(",");
    let (s, json) = anfrage(
        &app,
        "POST",
        &pfad,
        &admin,
        Some(&format!(r#"{{"name":"83-1","fahrzeug_ids":[{viele}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    assert!(json["error"].as_str().unwrap().contains("50"), "{json}");
    let lang = "F".repeat(201);
    let (s, json) = anfrage(
        &app,
        "POST",
        &pfad,
        &admin,
        Some(&format!(r#"{{"name":"{lang}","fahrzeug_ids":[{ef}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz_einheit").await, 0);
    assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, None);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);

    // Genau 50 (mit Dubletten) ist erlaubt: entdoppelt bleibt ein Fahrzeug.
    let fuenfzig = vec![ef.to_string(); 50].join(",");
    let (s, json) = anfrage(
        &app,
        "POST",
        &pfad,
        &admin,
        Some(&format!(r#"{{"name":"83-1","fahrzeug_ids":[{fuenfzig}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json["fahrzeug_mitglieder"].as_array().unwrap().len(), 1);
}

/// design.md D9, Recht: nur das Modul Einheiten. Eine Rolle, der das Modul Fahrzeuge gesperrt
/// ist, führt ein Fahrzeug trotzdem als eigene Einheit (wie `PUT …/fahrzeug/{ef_id}`).
#[tokio::test]
async fn ohne_freigabe_fahrzeuge_darf_die_rolle_das_fahrzeug_als_einheit_fuehren() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/fahrzeuge"),
        &admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Fahrzeuge sind ihr gesperrt");

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &frieda,
        Some(&format!(r#"{{"name":"83-1","fahrzeug_ids":[{ef}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let neu = json["id"].as_i64().unwrap();
    assert_eq!(einheit_des_fahrzeugs(&pool, ef).await, Some(neu));
}

/// LLH-1262, Gegenstück zu `fahrzeug_umhaengen_nennt_die_alte_einheit`: eine Person, die von
/// «Zug 1» nach «Zug 2» wechselt, steht im ETB mit beiden Einheiten, und beide Einheiten samt der
/// Person werden gemeldet; dieselbe Einheit noch einmal schreibt und meldet nichts. Die
/// Personenansicht und die Personalliste schreiben über dieselbe Route (`useEinteilungSchreiben`,
/// LLH-1060 D3), der Test deckt beide Wege.
#[tokio::test]
async fn person_umhaengen_nennt_die_alte_einheit() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zug1 = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let zug2 = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna", "mannschaft").await;
    personal_zuordnen(&app, &admin, einsatz, zug1, anna).await;
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Einheit «Zug 1»: «Anna» zugeordnet"),
        "{texte:?}"
    );

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let mut rx = live.abonniere(einsatz);
    personal_zuordnen(&app, &admin, einsatz, zug2, anna).await;

    assert_eq!(bezug_der_person(&pool, anna).await, (Some(zug2), None));
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl + 1);
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Person «Anna»: Einheit «Zug 1» → «Zug 2»"),
        "{texte:?}"
    );
    let mut gemeldet = common::objekt_ereignisse(&mut rx, PERSON_ZIELE);
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), zug1),
        ("einheit".to_string(), zug2),
        ("personal".to_string(), anna),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet, "alte und neue Einheit, die Person");

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    personal_zuordnen(&app, &admin, einsatz, zug2, anna).await;
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        anzahl,
        "dieselbe Einheit schreibt nichts"
    );
    assert_eq!(
        common::objekt_ereignisse(&mut rx, PERSON_ZIELE),
        vec![],
        "dieselbe Einheit meldet nichts"
    );
}

/// LLH-1262: Wechselt der Einheitsführer von «Zug 1» nach «Zug 2», endet seine Führung von
/// «Zug 1», und der eine ETB-Eintrag sagt es; gemeldet werden beide Einheiten und die Person.
/// Derselbe Führer noch einmal in seine Einheit behält die Führung.
#[tokio::test]
async fn person_umhaengen_beendet_die_fuehrung() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zug1 = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let zug2 = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let chef = kraft_anlegen(&app, &admin, einsatz, "Chef", "fuehrer").await;
    personal_zuordnen(&app, &admin, einsatz, zug1, chef).await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{zug1}"),
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{chef}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let fuehrer_von = |eid: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<i64>>(
                "SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?",
            )
            .bind(eid)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    personal_zuordnen(&app, &admin, einsatz, zug1, chef).await;
    assert_eq!(
        fuehrer_von(zug1).await,
        Some(chef),
        "dieselbe Einheit behält den Führer"
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);

    let mut rx = live.abonniere(einsatz);
    personal_zuordnen(&app, &admin, einsatz, zug2, chef).await;

    assert_eq!(bezug_der_person(&pool, chef).await, (Some(zug2), None));
    assert_eq!(
        fuehrer_von(zug1).await,
        None,
        "die Führung von «Zug 1» endet"
    );
    assert_eq!(fuehrer_von(zug2).await, None, "in «Zug 2» führt er nicht");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl + 1);
    let texte = common::system_etb_inhalte(&app, &admin, einsatz).await;
    let erwartet = "Person «Chef»: Einheit «Zug 1» → «Zug 2», Einheitsführer von «Zug 1» endet";
    assert!(texte.iter().any(|t| t == erwartet), "{texte:?}");
    let mut gemeldet = common::objekt_ereignisse(&mut rx, PERSON_ZIELE);
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), zug1),
        ("einheit".to_string(), zug2),
        ("personal".to_string(), chef),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet, "alte und neue Einheit, die Person");
}

/// Die Ereignisse, die ein Einheitswechsel einer Person auslöst (LLH-1262).
const PERSON_ZIELE: &[(&str, &str)] = &[("einheit", "einheit_id"), ("personal", "personal_id")];

/// LLH-1722 (Spec `einheit-ansicht`, „Lösen in der Einheit zurücknehmen“): das Rückgängig nach
/// „Aus Einheit lösen“ schickt `?nur_wenn_frei=1`. Steht das Fahrzeug inzwischen in einer anderen
/// Einheit, antwortet der Server 409 und nennt sie, statt es ihr still wegzunehmen; ohne den
/// Parameter bleibt das Umhängen beim bewussten Zuordnen.
#[tokio::test]
async fn fahrzeug_zuruecknehmen_nur_wenn_frei() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, a, ef).await;
    let pfad = |e: i64, q: &str| format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}{q}");

    // Gelöst und frei: das Rückgängig gelingt.
    assert_eq!(
        anfrage(&app, "DELETE", &pfad(a, ""), &admin, None).await.0,
        StatusCode::NO_CONTENT
    );
    let (s, j) = anfrage(&app, "PUT", &pfad(a, "?nur_wenn_frei=1"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");

    // Gelöst, inzwischen in Zug 2: das Rückgängig scheitert und nennt die Einheit.
    assert_eq!(
        anfrage(&app, "DELETE", &pfad(a, ""), &admin, None).await.0,
        StatusCode::NO_CONTENT
    );
    fahrzeug_zuordnen(&app, &admin, einsatz, b, ef).await;
    let (s, j) = anfrage(&app, "PUT", &pfad(a, "?nur_wenn_frei=1"), &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["error"], "83-1 steht inzwischen in Einheit «Zug 2»");
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &admin,
        None,
    )
    .await;
    let fz = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["id"] == ef)
        .unwrap();
    assert_eq!(fz["einheit_id"], b, "bleibt in Zug 2");

    // Ohne den Parameter: bewusstes Umhängen wie bisher.
    let (s, _) = anfrage(&app, "PUT", &pfad(a, ""), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
}

/// Wer ein Fahrzeug einer anderen Einheit wegnimmt, hat vorher gelesen, welcher: Mit
/// `?expected_unit_id=` gilt das Umhängen nur, solange es dort steht, sonst 409 `veraltet` ohne
/// Schreiben.
#[tokio::test]
async fn fahrzeug_umhaengen_vergleicht_die_gesehene_einheit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let c = einheit_bilden(&app, &admin, einsatz, "Zug 3").await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, a, ef).await;
    let pfad = |e: i64, gesehen: &str| {
        format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}?expected_unit_id={gesehen}")
    };

    let (s, j) = anfrage(&app, "PUT", &pfad(b, &a.to_string()), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");

    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, j) = anfrage(&app, "PUT", &pfad(c, &a.to_string()), &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["grund"], "veraltet");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste[0]["einheit_id"], b, "bleibt in Zug 2");

    let (s, _) = anfrage(&app, "PUT", &pfad(c, "x"), &admin, None).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Wer ein freies Fahrzeug nimmt, sah es ohne Einheit: Mit `?expected_unassigned=1` ist jede
/// Zuordnung dazwischen 409 `veraltet`, auch eine in dieselbe Einheit. Sonst hielte die Oberfläche
/// die fremde Zuordnung für die eigene und böte an, sie zurückzunehmen.
#[tokio::test]
async fn fahrzeug_zuordnen_vergleicht_ohne_einheit_gesehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let pfad =
        |e: i64| format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}?expected_unassigned=1");

    let (s, j) = anfrage(&app, "PUT", &pfad(a), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    for ziel in [a, b] {
        let (s, j) = anfrage(&app, "PUT", &pfad(ziel), &admin, None).await;
        assert_eq!(s, StatusCode::CONFLICT, "{j}");
        assert_eq!(j["grund"], "veraltet");
    }
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
}

/// LLH-1722: Rückgängig nach „Aus Einheit lösen“ beim Einheitsführer stellt Mitgliedschaft und
/// Führung in einem Schritt her (`?nur_wenn_frei=1&als_fuehrer=1`); hat die Einheit inzwischen
/// einen anderen Führer, ist es 409 und nichts geschrieben.
#[tokio::test]
async fn personal_zuruecknehmen_als_fuehrer() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let b = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let anna = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    let paul = stammpersonal_disponieren(&app, &admin, einsatz, "Paul").await;
    personal_zuordnen(&app, &admin, einsatz, a, anna).await;
    personal_zuordnen(&app, &admin, einsatz, a, paul).await;
    let einheit_pfad = format!("/api/incidents/{einsatz}/units/{a}");
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &einheit_pfad,
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{anna}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let pfad = |ep: i64, q: &str| format!("/api/incidents/{einsatz}/units/{a}/personnel/{ep}{q}");
    let fuehrer = || async {
        let (_, l) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/units"),
            &admin,
            None,
        )
        .await;
        eintrag(&l, a)["fuehrer_id"].clone()
    };

    assert_eq!(
        anfrage(&app, "DELETE", &pfad(anna, ""), &admin, None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert!(fuehrer().await.is_null());
    let (s, j) = anfrage(
        &app,
        "PUT",
        &pfad(anna, "?nur_wenn_frei=1&als_fuehrer=1"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(fuehrer().await, anna);

    // Wieder gelöst, inzwischen führt Paul: 409, Anna bleibt draußen.
    assert_eq!(
        anfrage(&app, "DELETE", &pfad(anna, ""), &admin, None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &einheit_pfad,
        &admin,
        Some(&format!(r#"{{"fuehrer_id":{paul}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, j) = anfrage(
        &app,
        "PUT",
        &pfad(anna, "?nur_wenn_frei=1&als_fuehrer=1"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(
        j["error"],
        "Zug 1 hat inzwischen einen anderen Einheitsführer"
    );
    assert_eq!(fuehrer().await, paul);
    let einheit_von = |ep: i64| {
        let app = &app;
        let admin = &admin;
        async move {
            let (_, l) = anfrage(
                app,
                "GET",
                &format!("/api/incidents/{einsatz}/personnel"),
                admin,
                None,
            )
            .await;
            l.as_array()
                .unwrap()
                .iter()
                .find(|p| p["id"] == ep)
                .unwrap()["einheit_id"]
                .clone()
        }
    };
    assert!(
        einheit_von(anna).await.is_null(),
        "nichts bleibt geschrieben"
    );

    // Inzwischen ohne Führung wieder Mitglied: das Rückgängig setzt nur die Führung, mit
    // eigenem ETB-Eintrag.
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &einheit_pfad,
        &admin,
        Some(r#"{"fuehrer_id":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    personal_zuordnen(&app, &admin, einsatz, a, anna).await;
    let (s, j) = anfrage(
        &app,
        "PUT",
        &pfad(anna, "?nur_wenn_frei=1&als_fuehrer=1"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(fuehrer().await, anna);
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let gesetzt = etb
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["inhalt"] == "Einheit «Zug 1»: Einheitsführer «Anna» gesetzt")
        .count();
    assert_eq!(gesetzt, 2, "PATCH am Anfang und dieses Rückgängig: {etb}");
    assert_eq!(
        anfrage(&app, "DELETE", &pfad(anna, ""), &admin, None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );

    // Inzwischen in Zug 2: 409 mit der Einheit.
    personal_zuordnen(&app, &admin, einsatz, b, anna).await;
    let (s, j) = anfrage(&app, "PUT", &pfad(anna, "?nur_wenn_frei=1"), &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["error"], "Anna steht inzwischen in Einheit «Zug 2»");
}

/// LLH-1976: Jeder System-Eintrag der Einheiten geht nach dem Commit als Ereignis `etb` hinaus;
/// `einheit` frischt das Einsatztagebuch nicht auf.
#[tokio::test]
async fn einheit_etb_eintraege_gehen_live_hinaus() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "1. Zug").await;
    let ep = stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let s4 = status_id(&app, &admin, "4 – Am Einsatzort").await;
    let mut etb = EtbLive::neu(&app, &admin, einsatz, &live).await;

    let personal = format!("/api/incidents/{einsatz}/units/{e}/personnel/{ep}");
    let (s, _) = anfrage(&app, "PUT", &personal, &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    etb.pruefe(&app, &admin, einsatz, "Person zuordnen").await;
    let (s, _) = anfrage(&app, "DELETE", &personal, &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    etb.pruefe(&app, &admin, einsatz, "Person freigeben").await;

    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    etb.pruefe(&app, &admin, einsatz, "Fahrzeug zuordnen").await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{e}/vehicles/{ef}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    etb.pruefe(&app, &admin, einsatz, "Fahrzeug freigeben")
        .await;

    let (s, _) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s4}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    etb.pruefe(&app, &admin, einsatz, "Handstatus setzen").await;

    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    etb.pruefe(&app, &admin, einsatz, "auflösen").await;
}

// ── Handstatus zurücknehmen (LLH-1986) ──────────────────────────────────────────────────────

async fn handstatus_zuruecknehmen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    einheit: i64,
    beleg: &serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units/{einheit}/status/undo"),
        cookie,
        Some(&beleg.to_string()),
    )
    .await
}

/// Ereignisse der Einheit: (Art, gestrichen?).
async fn einheit_ereignisse(pool: &sqlx::SqlitePool, einheit: i64) -> Vec<(String, bool)> {
    sqlx::query_as::<_, (String, bool)>(
        "SELECT art, gestrichen_at IS NOT NULL FROM einsatz_kraft_zeitachse \
         WHERE einheit_id = ? ORDER BY id",
    )
    .bind(einheit)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Einheit ohne Fahrzeug auf S2 („seit“ fünf Minuten zurück), dann ein Wechsel auf S4 mit Marke
/// `eintreffen`. Liefert (app, pool, admin, einsatz, einheit, s2, s4, Antwort des Wechsels).
async fn handstatus_welt() -> (
    axum::Router,
    sqlx::SqlitePool,
    String,
    i64,
    i64,
    i64,
    i64,
    serde_json::Value,
) {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Fachberater EVU").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let s4 = status_id(&app, &admin, "4 – Am Einsatzort").await;
    sqlx::query("UPDATE fahrzeug_status SET zeitachse_marke = 'eintreffen' WHERE id = ?")
        .bind(s4)
        .execute(&pool)
        .await
        .unwrap();
    let (s, _) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s2}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    sqlx::query(
        "UPDATE einsatz_einheit SET status_seit = datetime('now', '-5 minutes') WHERE id = ?",
    )
    .bind(e)
    .execute(&pool)
    .await
    .unwrap();
    let (s, wechsel) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s4}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{wechsel}");
    (app, pool, admin, einsatz, e, s2, s4, wechsel)
}

#[tokio::test]
async fn handstatus_zuruecknehmen_stellt_status_und_seit_her_und_streicht_das_ereignis() {
    let (app, pool, admin, einsatz, e, s2, s4, wechsel) = handstatus_welt().await;
    let beleg = wechsel["status_ruecknahme"].clone();
    assert_eq!(beleg["vorher_status_id"], s2, "{wechsel}");
    assert_eq!(beleg["status_id"], s4);
    assert!(beleg["gesetzt_at"].is_string(), "{beleg}");
    assert_eq!(
        wechsel["status"]["quelle"], "hand",
        "die Anzeige steht flach in der Antwort"
    );
    let vorher_seit: String =
        sqlx::query_scalar("SELECT status_vorher_seit FROM einsatz_einheit WHERE id = ?")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        einheit_ereignisse(&pool, e).await,
        vec![("eintreffen".into(), false)]
    );

    let (s, json) = handstatus_zuruecknehmen(&app, &admin, einsatz, e, &beleg).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["status"]["status"]["status_id"], s2);
    assert_eq!(json["status"]["seit"], vorher_seit);
    assert_eq!(
        einheit_ereignisse(&pool, e).await,
        vec![("eintreffen".into(), true)]
    );
    let etb = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter().any(
            |t| t.starts_with("Einheit «Fachberater EVU»: Statuswechsel «")
                && t.ends_with("» zurückgenommen")
        ),
        "{etb:?}"
    );
    let (s, json) = handstatus_zuruecknehmen(&app, &admin, einsatz, e, &beleg).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(json["grund"], "veraltet", "{json}");
}

#[tokio::test]
async fn handstatus_loeschen_ist_zuruecknehmbar() {
    let (app, _pool, admin, einsatz, e, _s2, s4, _) = handstatus_welt().await;
    let (s, geloescht) = hand_status(&app, &admin, einsatz, e, r#"{"status_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "{geloescht}");
    let beleg = geloescht["status_ruecknahme"].clone();
    assert_eq!(beleg["vorher_status_id"], s4, "{geloescht}");
    assert!(beleg["status_id"].is_null(), "{beleg}");
    let (s, json) = handstatus_zuruecknehmen(&app, &admin, einsatz, e, &beleg).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["status"]["status"]["status_id"], s4);
}

#[tokio::test]
async fn handstatus_rueckname_nach_fahrzeugzuordnung_409() {
    let (app, pool, admin, einsatz, e, _s2, s4, wechsel) = handstatus_welt().await;
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let (s, json) =
        handstatus_zuruecknehmen(&app, &admin, einsatz, e, &wechsel["status_ruecknahme"]).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        einheit_hand_status(&pool, e).await,
        Some(s4),
        "nichts geändert"
    );
}

#[tokio::test]
async fn handstatus_rueckname_zu_kein_status_gelingt_trotz_fahrzeug() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let (s, wechsel) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s2}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let (s, json) =
        handstatus_zuruecknehmen(&app, &admin, einsatz, e, &wechsel["status_ruecknahme"]).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(einheit_hand_status(&pool, e).await, None);
}

/// Der gespeicherte Handstatus, auch wenn Fahrzeuge führen.
async fn einheit_hand_status(pool: &sqlx::SqlitePool, e: i64) -> Option<i64> {
    sqlx::query_scalar("SELECT status_id FROM einsatz_einheit WHERE id = ?")
        .bind(e)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn handstatus_andere_person_409() {
    let (app, _pool, admin, einsatz, e, _s2, _s4, wechsel) = handstatus_welt().await;
    let id = benutzer_anlegen(&app, &admin, "fritz", "keine").await;
    rolle_setzen(&app, &admin, einsatz, id, "fuehrungspersonal").await;
    let fritz = login_cookie(&app, "fritz", "fritzpw1").await;
    let (s, json) =
        handstatus_zuruecknehmen(&app, &fritz, einsatz, e, &wechsel["status_ruecknahme"]).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_ne!(json["grund"], "veraltet", "{json}");
}

#[tokio::test]
async fn handstatus_nach_elf_minuten_409() {
    let (app, pool, admin, einsatz, e, _s2, _s4, wechsel) = handstatus_welt().await;
    let alt: String = sqlx::query_scalar(
        "UPDATE einsatz_einheit SET status_gesetzt_at = datetime('now', '-11 minutes') \
         WHERE id = ? RETURNING status_gesetzt_at",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut beleg = wechsel["status_ruecknahme"].clone();
    beleg["gesetzt_at"] = alt.into();
    let (s, json) = handstatus_zuruecknehmen(&app, &admin, einsatz, e, &beleg).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_ne!(json["grund"], "veraltet", "{json}");
}

#[tokio::test]
async fn aufgeloeste_einheit_rueckname_409() {
    let (app, _pool, admin, einsatz, e, _s2, _s4, wechsel) = handstatus_welt().await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{e}"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s}");
    let (s, _) =
        handstatus_zuruecknehmen(&app, &admin, einsatz, e, &wechsel["status_ruecknahme"]).await;
    assert_eq!(s, StatusCode::CONFLICT);
}

/// Löschen unter führenden Fahrzeugen ist nicht zurückzunehmen (die Rücknahme hätte einen
/// Handstatus herzustellen): kein Beleg, also kein „Rückgängig“, das sicher scheitert.
#[tokio::test]
async fn handstatus_loeschen_unter_fahrzeugen_ohne_beleg() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let (s, _) = hand_status(
        &app,
        &admin,
        einsatz,
        e,
        &format!(r#"{{"status_id":{s2}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let ef = fahrzeug_anlegen(&app, &admin, einsatz, "Florian 1").await;
    fahrzeug_zuordnen(&app, &admin, einsatz, e, ef).await;
    let (s, json) = hand_status(&app, &admin, einsatz, e, r#"{"status_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert!(json.get("status_ruecknahme").is_none(), "{json}");
}

/// Feld-CAS am Handstatus, dieselbe Form wie am Fahrzeug: gesehen S2, inzwischen S4, gesetzt S6.
/// Der fremde Wechsel bleibt stehen, die Oberfläche fragt.
#[tokio::test]
async fn handstatus_mit_ueberholtem_altwert_ist_409_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let s4 = status_id(&app, &admin, "4 – Am Einsatzort").await;
    let s6 = status_id(&app, &admin, "6 – Nicht einsatzbereit").await;
    handstatus_ok(&app, &admin, einsatz, e, json!({ "status_id": s2 })).await;
    handstatus_ok(&app, &admin, einsatz, e, json!({ "status_id": s4 })).await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    // Auch gegen denselben Wunsch und beim Löschen: Wer etwas anderes sah, erfährt es.
    for (gewuenscht, gesehen) in [
        (json!(s6), json!(s2)),
        (json!(null), json!(s2)),
        (json!(s4), json!(s2)),
        (json!(s6), json!(null)),
    ] {
        let body = json!({ "status_id": gewuenscht, "erwartet": { "status_id": gesehen } });
        let (s, j) = hand_status(&app, &admin, einsatz, e, &body.to_string()).await;
        assert_eq!(s, StatusCode::CONFLICT, "{body}: {j}");
        assert_eq!(j["grund"], "veraltet", "{body}: {j}");
    }
    let j = einheit_json(&app, &admin, einsatz, e).await;
    assert_eq!(j["status"]["status"]["status_id"], s4);
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher,
        "ein abgelehnter Wechsel schreibt keinen ETB-Eintrag"
    );
}

/// Der gesehene Stand gilt noch, auch „kein Status“ (`null`); fehlt der Altwert, wird wie bisher
/// ohne Vergleich gesetzt (Helfer-App, Geräte, alte Seite).
#[tokio::test]
async fn handstatus_mit_passendem_oder_ohne_altwert_wird_gesetzt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let e = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let s2 = status_id(&app, &admin, "2 – Frei auf Wache").await;
    let s4 = status_id(&app, &admin, "4 – Am Einsatzort").await;
    for (body, danach) in [
        (
            json!({ "status_id": s2, "erwartet": { "status_id": null } }),
            json!(s2),
        ),
        (
            json!({ "status_id": s4, "erwartet": { "status_id": s2 } }),
            json!(s4),
        ),
        (json!({ "status_id": s2 }), json!(s2)),
        (json!({ "status_id": s4, "erwartet": {} }), json!(s4)),
    ] {
        let j = handstatus_ok(&app, &admin, einsatz, e, body).await;
        assert_eq!(j["status"]["status"]["status_id"], danach, "{j}");
    }
    let body = json!({ "status_id": null, "erwartet": { "status_id": s4 } });
    let j = handstatus_ok(&app, &admin, einsatz, e, body).await;
    assert_eq!(j["status"]["quelle"], "ohne", "{j}");
}

async fn handstatus_ok(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    einheit: i64,
    body: serde_json::Value,
) -> serde_json::Value {
    let (s, j) = hand_status(app, cookie, einsatz, einheit, &body.to_string()).await;
    assert_eq!(s, StatusCode::OK, "{body}: {j}");
    j
}
