use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einheit_bilden, einsatz_anlegen, login_cookie, objekt_ereignisse,
    rolle_setzen, setup, setup_mit_live, setup_mit_pool_und_live, system_etb_anzahl,
    system_etb_inhalte, EtbLive,
};

// ---------- Zusatz-Helfer ----------

/// Legt Stamm-Verbrauchsgut an (Admin, Mengen über 1) und liefert dessen id.
async fn material_anlegen(app: &axum::Router, admin: &str, bezeichnung: &str) -> i64 {
    stamm_anlegen(app, admin, bezeichnung, "verbrauchsgut").await
}

/// Legt Stamm-Material der Art `art` an (Admin) und liefert dessen id.
async fn stamm_anlegen(app: &axum::Router, admin: &str, bezeichnung: &str, art: &str) -> i64 {
    let (status, json) = anfrage(
        app,
        "POST",
        "/api/material",
        admin,
        Some(&format!(
            r#"{{"bezeichnung":"{bezeichnung}","kategorie":"Betreuung","art":"{art}"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{json}");
    assert_eq!(json["art"], art);
    json["id"].as_i64().unwrap()
}

// ---------- Tests ----------

#[tokio::test]
async fn disponieren_stamm_mit_menge_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;

    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat},"menge":50}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["bezeichnung"], "Wolldecke");
    assert_eq!(json["menge"], 50);
    assert_eq!(json["status"], "einsatzbereit");
    assert_eq!(json["ist_adhoc"], false);

    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        1,
        "Disponieren schreibt 1 System-ETB"
    );
}

#[tokio::test]
async fn dasselbe_material_mehrfach_disponierbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let body = format!(r#"{{"material_id":{mat},"menge":30}}"#);
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/material"),
            &admin,
            Some(&body)
        )
        .await
        .0,
        StatusCode::CREATED
    );
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/material"),
            &admin,
            Some(&body)
        )
        .await
        .0,
        StatusCode::CREATED,
        "kein Conflict"
    );
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn adhoc_ohne_stamm_mit_pflicht_bezeichnung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(
            r#"{"adhoc":{"bezeichnung":"Spende-Decken","traegerorganisation":"THW"},"menge":100}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["ist_adhoc"], true);
    assert!(json["material_id"].is_null());
    assert_eq!(json["menge"], 100);
}

#[tokio::test]
async fn menge_unter_eins_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat},"menge":0}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn beobachter_liest_nicht_disponiert_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, erika_id, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    assert_eq!(
        anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/material"),
            &erika,
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &erika,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn disponieren_auf_abgeschlossenem_einsatz_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/close"),
            &admin,
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn menge_und_status_aenderung_schreiben_je_einen_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat},"menge":50}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    // Menge UND Status in einem PATCH → +2 System-ETB.
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"menge":30,"status":"defekt"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["menge"], 30);
    assert_eq!(json["status"], "defekt");

    // Disponieren (1) + Menge (1) + Status (1) = 3.
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 3);
}

#[tokio::test]
async fn ungueltiger_status_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"status":"kaputtnochmal"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn reine_bemerkung_schreibt_keinen_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    let (_, gesetzt) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":"Lagerhalle 2"}"#),
    )
    .await;
    assert_eq!(gesetzt["bemerkung"], "Lagerhalle 2");
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        1,
        "nur die Disposition selbst"
    );
}

#[tokio::test]
async fn entfernen_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        2,
        "Disponieren + Aus dem Einsatz nehmen"
    );
}

/// Stamm-Material außer Dienst ist ein Zustand: 422 wie bei Person und Fahrzeug (`src/AGENTS.md`,
/// Statuscode-Konvention; bis LLH-1079 Teil II war es 400), ohne ETB-Eintrag.
#[tokio::test]
async fn stamm_material_ausser_dienst_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mid = material_anlegen(&app, &admin, "Wolldecke").await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/material/{mid}/out-of-service"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mid},"menge":1}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["error"],
        "Material ist außer Dienst und kann nicht disponiert werden"
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 0);
}

#[tokio::test]
async fn org_isolation_fremdes_material_nicht_disponierbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(r#"{"material_id":999999}"#),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn patch_und_delete_unbekannte_em_id_sind_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/999999"),
        &admin,
        Some(r#"{"menge":5}"#),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/999999/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn patch_menge_unter_eins_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"menge":0}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn material_einheit_zuordnen_freigeben_und_aufloesen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat},"menge":50}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let eid = einheit_bilden(&app, &admin, einsatz, "Trupp 1").await;

    // Zuordnen über die Material-Disposition (LLH-1253: die Einheiten-Route gibt es nicht mehr).
    let zuordnen = format!(r#"{{"einheit_id":{eid}}}"#);
    let (s, json) = material_patch(&app, &admin, einsatz, em, &zuordnen).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap()[0]["einheit_id"], eid);

    // Material-Mitglied erscheint in der Einheit.
    let (_, einheiten) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    let einheit = einheiten
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == eid)
        .unwrap();
    assert_eq!(einheit["material_mitglieder"].as_array().unwrap().len(), 1);

    // Explizit lösen: `einheit_id: null` lässt den Posten ohne Ort.
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"einheit_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let (_, liste_frei) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        None,
    )
    .await;
    assert!(
        liste_frei.as_array().unwrap()[0]["einheit_id"].is_null(),
        "Freigeben löst die Zuordnung"
    );
    // Wieder zuordnen, damit der anschließende Auflösen-Block weiterhin greift.
    let (s, json) = material_patch(&app, &admin, einsatz, em, &zuordnen).await;
    assert_eq!(s, StatusCode::OK, "{json}");

    // Auflösen gibt Material frei.
    assert_eq!(
        anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{einsatz}/units/{eid}"),
            &admin,
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    let (_, liste2) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        None,
    )
    .await;
    assert!(
        liste2.as_array().unwrap()[0]["einheit_id"].is_null(),
        "Auflösen gibt Material frei"
    );
}

/// LFH-66: Jede Material-Mutation publiziert ein `material`-Live-Event — auch eine
/// reine Bemerkungsänderung, die KEINEN ETB-Eintrag schreibt. Diskriminiert die
/// Fehlplatzierung des Events hinter den ETB-Schreibbedingungen (menge/status).
#[tokio::test]
async fn reine_bemerkung_publiziert_material_event() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    // Erst NACH dem Disponieren abonnieren → isoliert das Event des folgenden PATCH.
    let mut rx = live.abonniere(einsatz);
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":"Lagerhalle 2"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Reine Bemerkung schreibt keinen ETB → das einzige Live-Event muss `material` sein.
    let nachricht = rx
        .try_recv()
        .expect("ein Live-Event nach der Material-Mutation erwartet");
    assert_eq!(nachricht.event.as_str(), "material");
    let data: Value = serde_json::from_str(&nachricht.data).unwrap();
    assert_eq!(data["einsatz_id"], einsatz);
    assert_eq!(data["material_id"], em);
}

/// LFH-66: Auch das Zuordnen von Material an eine Einheit (Material-PATCH mit `einheit_id`)
/// publiziert ein `material`-Live-Event — nicht nur als Beifang des `einheit`-Events.
#[tokio::test]
async fn material_an_einheit_zuordnen_publiziert_material_event() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let eid = einheit_bilden(&app, &admin, einsatz, "Trupp 1").await;

    // Erst NACH dem Aufbau abonnieren → isoliert die Events der Zuordnung.
    let mut rx = live.abonniere(einsatz);
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{eid}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");

    // Unter den publizierten Events (einheit/etb/material) muss ein `material`-Event sein.
    let mut events = Vec::new();
    while let Ok(n) = rx.try_recv() {
        events.push(n.event);
    }
    assert!(
        events.iter().any(|e| e.as_str() == "material"),
        "erwartete ein material-Event, bekam: {events:?}"
    );
}

// F12-c (LFH-266-Nachzug): `bemerkung` ist nullable und muss per PATCH löschbar sein.
// Tri-State wie in d167778: absent = unverändert, `null`/`""` = leeren, Wert = setzen.
// Der Material-Fall prüft `menge` mit — die Query bindet nummeriert (?1..?8) und das neue
// bemerkung-Paar verschiebt alles danach; ein verrutschter Parameter fiele sonst nicht auf.
// Für `uhs_id` (das dabei von ?4/?5 auf ?5/?6 wandert) übernehmen das die Unit-Tests im
// Repo-Modul, crates/lifeline-fachmodule/src/material/disposition_repo.rs.
#[tokio::test]
async fn patch_null_leert_bemerkung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    let (_, gesetzt) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"menge":7,"bemerkung":"Lagerhalle 2"}"#),
    )
    .await;
    assert_eq!(gesetzt["bemerkung"], "Lagerhalle 2");
    assert_eq!(gesetzt["menge"], 7, "menge liegt vor der Bemerkung im Bind");

    let (_, geleert) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":null}"#),
    )
    .await;
    assert!(
        geleert["bemerkung"].is_null(),
        "explizites null muss die Bemerkung löschen"
    );
    assert_eq!(
        geleert["menge"], 7,
        "die Nachbarspalten dürfen dabei nicht mitgeschrieben werden"
    );
}

#[tokio::test]
async fn patch_leerstring_leert_bemerkung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":"Lagerhalle 2"}"#),
    )
    .await;
    let (_, geleert) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":"   "}"#),
    )
    .await;
    assert!(
        geleert["bemerkung"].is_null(),
        "whitespace-only zählt als Leerwunsch (trimme_tri), nicht als Wert"
    );
}

#[tokio::test]
async fn patch_ohne_bemerkung_laesst_sie_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mat = material_anlegen(&app, &admin, "Wolldecke").await;
    let (_, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    let em = json["id"].as_i64().unwrap();

    anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"bemerkung":"Lagerhalle 2"}"#),
    )
    .await;
    let (_, unberuehrt) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &admin,
        Some(r#"{"menge":3}"#),
    )
    .await;
    assert_eq!(
        unberuehrt["bemerkung"], "Lagerhalle 2",
        "absentes Feld lässt die Bemerkung unverändert"
    );
    assert_eq!(unberuehrt["menge"], 3);
}

// ---------- Fremd-Ereignisse (LLH-1182) ----------

const FREMD: &[(&str, &str)] = &[("einheit", "einheit_id"), ("uhs", "uhs_id")];

fn ereignis(tag: &str, id: i64) -> (String, i64) {
    (tag.to_string(), id)
}

async fn material_disponieren(app: &axum::Router, admin: &str, einsatz: i64, bez: &str) -> i64 {
    let mat = material_anlegen(app, admin, bez).await;
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        admin,
        Some(&format!(r#"{{"material_id":{mat}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    json["id"].as_i64().unwrap()
}

async fn create_uhs(app: &axum::Router, cookie: &str, einsatz: i64, bez: &str) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(&format!(
            r#"{{"typ":"behandlungsplatz","bezeichnung":"{bez}"}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    json["id"].as_i64().unwrap()
}

async fn in_einheit(app: &axum::Router, cookie: &str, einsatz: i64, em: i64) -> i64 {
    let einheit = einheit_bilden(app, cookie, einsatz, "1. Zug").await;
    let (s, json) = material_patch(
        app,
        cookie,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{einheit}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Material der Einheit zuordnen: {json}");
    einheit
}

/// Das Entfernen nimmt der Einheit ein Mitglied und dem UHS-Detail das dort verortete Material
/// (LFH-892). `material` erreicht Einheiten- und UHS-Leser ohne Materialrecht nicht; `einheit`
/// bzw. `uhs` tragen es, aber nur, wenn das Material dort stand.
#[tokio::test]
async fn entfernen_feuert_einheit_und_uhs_nur_bei_betroffenem_material() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frei = material_disponieren(&app, &admin, einsatz, "Wolldecke").await;
    let im_zug = material_disponieren(&app, &admin, einsatz, "Trage").await;
    let an_uhs = material_disponieren(&app, &admin, einsatz, "Verbandkasten").await;
    let einheit = in_einheit(&app, &admin, einsatz, im_zug).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{an_uhs}"),
        &admin,
        Some(&format!(r#"{{"uhs_id":{uhs}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "an der UHS verorten: {json}");

    let mut rx = live.abonniere(einsatz);
    let entfernen = |em: i64| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            anfrage(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/material/{em}/stand-down"),
                &admin,
                None,
            )
            .await
            .0
        }
    };

    assert_eq!(entfernen(frei).await, StatusCode::OK);
    assert_eq!(objekt_ereignisse(&mut rx, FREMD), vec![], "ohne Bezug");
    assert_eq!(entfernen(im_zug).await, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)],
        "Mitglied der Einheit"
    );
    assert_eq!(entfernen(an_uhs).await, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs)],
        "Material der UHS"
    );
}

/// Die Mitgliederliste der Einheit zeigt Bezeichnung, Menge und Status, das UHS-Detail die ganze
/// Materialzeile. Der PATCH meldet `einheit` bei geänderter Menge oder geändertem Status eines
/// Einheitsmaterials, `uhs` bei jeder Änderung an Material einer UHS, beim Umverorten für die alte
/// und die neue UHS — und nichts, wenn sich nichts ändert.
#[tokio::test]
async fn aendern_feuert_einheit_und_uhs_nur_wenn_deren_ansicht_sich_aendert() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frei = material_disponieren(&app, &admin, einsatz, "Wolldecke").await;
    let im_zug = material_disponieren(&app, &admin, einsatz, "Trage").await;
    let einheit = in_einheit(&app, &admin, einsatz, im_zug).await;
    let uhs_a = create_uhs(&app, &admin, einsatz, "UHS A").await;
    let uhs_b = create_uhs(&app, &admin, einsatz, "UHS B").await;

    let mut rx = live.abonniere(einsatz);
    let patch = |em: i64, body: String| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            anfrage(
                &app,
                "PATCH",
                &format!("/api/incidents/{einsatz}/material/{em}"),
                &admin,
                Some(&body),
            )
            .await
            .0
        }
    };

    assert_eq!(patch(frei, r#"{"menge":2}"#.into()).await, StatusCode::OK);
    assert_eq!(objekt_ereignisse(&mut rx, FREMD), vec![], "freies Material");
    assert_eq!(patch(im_zug, r#"{"menge":3}"#.into()).await, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)],
        "Menge eines Einheitsmaterials"
    );
    assert_eq!(
        patch(im_zug, r#"{"status":"defekt"}"#.into()).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)],
        "Status eines Einheitsmaterials"
    );
    assert_eq!(patch(im_zug, r#"{"menge":3}"#.into()).await, StatusCode::OK);
    assert_eq!(objekt_ereignisse(&mut rx, FREMD), vec![], "gleiche Menge");
    assert_eq!(
        patch(im_zug, r#"{"bemerkung":"Gurt fehlt"}"#.into()).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![],
        "die Einheit zeigt keine Bemerkung"
    );

    assert_eq!(
        patch(frei, format!(r#"{{"uhs_id":{uhs_a}}}"#)).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs_a)],
        "an der UHS verortet"
    );
    assert_eq!(
        patch(frei, r#"{"bemerkung":"Regal 2"}"#.into()).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs_a)],
        "Bemerkung an Material der UHS"
    );
    assert_eq!(
        patch(frei, r#"{"bemerkung":"Regal 2"}"#.into()).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![],
        "gleiche Bemerkung"
    );
    assert_eq!(
        patch(frei, format!(r#"{{"uhs_id":{uhs_b}}}"#)).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs_a), ereignis("uhs", uhs_b)],
        "umverortet: alte und neue UHS"
    );
    assert_eq!(
        patch(frei, r#"{"uhs_id":null}"#.into()).await,
        StatusCode::OK
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs_b)],
        "von der UHS gelöst"
    );
}

/// LLH-1224 D6/D9: ein Posten hat höchstens einen Ort. Wechselt er von der Einheit an eine UHS,
/// melden alte Einheit und neue UHS, der ETB nennt beide Orte, und die Einheit zählt ihn nicht
/// mehr; danach meldet ein Statuswechsel nur noch die UHS.
#[tokio::test]
async fn wechsel_von_der_einheit_an_die_uhs_loest_die_einheit() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = material_disponieren(&app, &admin, einsatz, "Trage").await;
    let einheit = in_einheit(&app, &admin, einsatz, em).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    let pfad = format!("/api/incidents/{einsatz}/material/{em}");

    let mut rx = live.abonniere(einsatz);
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&format!(r#"{{"uhs_id":{uhs}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        (json["uhs_id"].as_i64(), json["einheit_id"].as_i64()),
        (Some(uhs), None)
    );
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit), ereignis("uhs", uhs)],
        "Ortswechsel: alte Einheit und neue UHS"
    );
    let texte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Material «Trage» (×1): Einheit «1. Zug» → UHS «UHS 1»"),
        "{texte:?}"
    );

    let (s, _) = anfrage(&app, "PATCH", &pfad, &admin, Some(r#"{"status":"defekt"}"#)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs)],
        "Status: nur noch die UHS"
    );
}

// ── Aus dem Einsatz nehmen statt löschen (LLH-1079 Teil II) ───────────────────────────────

async fn aktion(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    was: &str,
) -> (StatusCode, serde_json::Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/{was}"),
        cookie,
        None,
    )
    .await
}

async fn bezeichnungen(app: &axum::Router, cookie: &str, einsatz: i64, query: &str) -> Vec<String> {
    let (s, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/material{query}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    json.as_array()
        .unwrap()
        .iter()
        .map(|m| m["bezeichnung"].as_str().unwrap().to_string())
        .collect()
}

/// Spec `kraefte-entlassung` für Material (Wortlaut „aus dem Einsatz genommen“, LLH-1093): die
/// Zeile bleibt, fehlt in der Liste, steht unter `?entlassene=1`; Schreibwege sind 409, auch die
/// Zuordnung zu einer Einheit; „Erneut disponieren“ holt sie zurück; ein Storno direkt nach dem
/// Disponieren ist 204.
#[tokio::test]
async fn material_aus_dem_einsatz_nehmen_stornieren_reaktivieren() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let decke = material_disponieren(&app, &admin, einsatz, "Wolldecke").await;
    let trage = material_disponieren(&app, &admin, einsatz, "Trage").await;

    let (s, json) = aktion(&app, &admin, einsatz, decke, "stand-down").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["material"]["beendet_als"], "entlassen");
    assert_eq!(bezeichnungen(&app, &admin, einsatz, "").await, ["Trage"]);
    assert_eq!(
        bezeichnungen(&app, &admin, einsatz, "?entlassene=1").await,
        ["Wolldecke"]
    );
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t == "Material «Wolldecke» (×1) aus dem Einsatz genommen"));
    assert_eq!(
        aktion(&app, &admin, einsatz, decke, "stand-down").await.0,
        StatusCode::CONFLICT
    );
    let einheit = einheit_bilden(&app, &admin, einsatz, "1. Zug").await;
    for body in [
        r#"{"menge":2}"#.to_string(),
        format!(r#"{{"einheit_id":{einheit}}}"#),
    ] {
        let (s, json) = material_patch(&app, &admin, einsatz, decke, &body).await;
        assert_eq!(s, StatusCode::CONFLICT, "{body}: {json}");
    }

    let (s, _) = aktion(&app, &admin, einsatz, decke, "reactivate").await;
    assert_eq!(s, StatusCode::OK);
    let mut aktiv = bezeichnungen(&app, &admin, einsatz, "").await;
    aktiv.sort();
    assert_eq!(aktiv, ["Trage", "Wolldecke"]);

    assert_eq!(
        aktion(&app, &admin, einsatz, trage, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        bezeichnungen(&app, &admin, einsatz, "").await,
        ["Wolldecke"]
    );
    assert!(bezeichnungen(&app, &admin, einsatz, "?entlassene=1")
        .await
        .is_empty());
    // Wer einmal herausgenommen war, lässt sich nicht stornieren.
    let (s, json) = aktion(&app, &admin, einsatz, decke, "annul").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
}

/// LLH-2325: Den Vorzustand hält die Zeile. Die Liste nennt `ruecknahme_bis`, „Rückgängig“ an
/// der Zeile gelingt ohne Body, und ein mitgeschickter Body ändert nichts am gemerkten Ort.
#[tokio::test]
async fn herausnahme_zuruecknehmen_aus_dem_gemerkten_vorzustand() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    let einheit = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{einheit}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let (s, json) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let beendet_at = json["material"]["beendet_at"].as_str().unwrap().to_string();
    let bis = lifeline_hub::zeit::plus_minuten(&beendet_at, 10).unwrap();
    assert_eq!(json["material"]["ruecknahme_bis"], bis.as_str());
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material?entlassene=1"),
        &admin,
        None,
    )
    .await;
    let zeile = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == em)
        .unwrap();
    assert_eq!(zeile["ruecknahme_bis"], bis.as_str());

    // Der Body nennt einen anderen Ort: es gilt der gemerkte.
    let fremd = serde_json::json!({ "entlassen_at": beendet_at, "uhs_id": 999 });
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        Some(&fremd.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["material"]["einheit_id"], einheit);
    assert_eq!(json["material"]["uhs_id"], Value::Null);
    assert!(json["material"].get("ruecknahme_bis").is_none());

    let (s, _) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "ohne Body: {json}");
    assert_eq!(json["material"]["einheit_id"], einheit);
}

/// Spec `kraefte-entlassung`, „Herausnahme von Material zurücknehmen“ (LLH-1923): die Antwort
/// des Herausnehmens trägt den Vorzustand; mit ihm kommt der Posten an seinen Ort zurück, mit
/// Menge, Status und Dispositionszeit von vorher, und das ETB nennt die Rücknahme.
#[tokio::test]
async fn herausnehmen_und_rueckgaengig_bringt_den_posten_an_seinen_ort() {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    let einheit = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{einheit},"status":"im_einsatz"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    // Zwei Minuten zurück: setzte die Rücknahme die Dispositionszeit neu, fiele es auf.
    sqlx::query(
        "UPDATE einsatz_material SET disponiert_at = datetime('now', '-2 minutes') WHERE id = ?",
    )
    .bind(em)
    .execute(&pool)
    .await
    .unwrap();
    let vorher = material_zeile(&app, &admin, einsatz, em).await;

    let (s, json) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let vorzustand = json["vorzustand"].clone();
    assert_eq!(vorzustand["einheit_id"], einheit, "{json}");
    assert_eq!(vorzustand["uhs_id"], Value::Null);

    let mut rx = live.abonniere(einsatz);
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        Some(&vorzustand.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["ausgelassen"], serde_json::json!([]));
    let nachher = material_zeile(&app, &admin, einsatz, em).await;
    for feld in [
        "einheit_id",
        "menge",
        "status",
        "disponiert_at",
        "beendet_als",
    ] {
        assert_eq!(nachher[feld], vorher[feld], "{feld}");
    }
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)],
        "der Ort bekommt ein Ereignis"
    );
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t
            == "Material «Wolldecke» (×20): Herausnahme zurückgenommen, Ort Einheit «Staffel A»"));
    // Ein zweites Mal ist der Riegel zu; mehr als ein Ort im Body ist eine Feld-Kombination.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        Some(&vorzustand.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    let mut zwei_orte = vorzustand.clone();
    zwei_orte["uhs_id"] = 1.into();
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        Some(&zwei_orte.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

/// Spec „Rücknahme von Material lässt einen veränderten Ort aus“ und „… nur direkt nach dem
/// Herausnehmen“: ein inzwischen entlassenes Fahrzeug bleibt aus, der Posten kommt ohne Ort; eine
/// andere Person bekommt 409.
#[tokio::test]
async fn rueckgaengig_ohne_entlassenes_fahrzeug_und_nur_fuer_die_person() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let ef = adhoc_fahrzeug(&app, &admin, einsatz, "Florian 1/83-1").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Tauchpumpe", 1).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einsatz_fahrzeug_id":{ef}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let (_, json) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    let vorzustand = json["vorzustand"].to_string();

    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let zurueck = |cookie: String| {
        let (app, vorzustand) = (app.clone(), vorzustand.clone());
        async move {
            anfrage(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
                &cookie,
                Some(&vorzustand),
            )
            .await
        }
    };
    assert_eq!(zurueck(frieda).await.0, StatusCode::CONFLICT);

    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles/{ef}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let (s, json) = zurueck(admin.clone()).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        json["ausgelassen"],
        serde_json::json!([{
            "bezeichnung": "Fahrzeug «Florian 1/83-1»",
            "grund": "inzwischen entlassen oder storniert"
        }])
    );
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(zeile["einsatz_fahrzeug_id"], Value::Null);
    assert!(zeile.get("beendet_als").is_none(), "{zeile}");
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t
            == "Material «Tauchpumpe» (×1): Herausnahme zurückgenommen, ohne Fahrzeug \
            «Florian 1/83-1» (inzwischen entlassen oder storniert)"));
}

// ── Material-Liste (LLH-1093 Teil I) ────────────────────────────────────────────────────

/// Disponiert Ad-hoc-Material mit Bezeichnung und Menge; liefert die `em_id`.
async fn adhoc_disponieren(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bezeichnung: &str,
    menge: i64,
) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        cookie,
        Some(&format!(
            r#"{{"adhoc":{{"bezeichnung":"{bezeichnung}"}},"menge":{menge}}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    json["id"].as_i64().unwrap()
}

async fn material_patch(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        cookie,
        Some(body),
    )
    .await
}

async fn material_zeile(app: &axum::Router, cookie: &str, einsatz: i64, em: i64) -> Value {
    let (s, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    json.as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == em)
        .cloned()
        .unwrap_or_else(|| panic!("Material {em} fehlt in der Liste"))
}

/// Spec `material-liste`, „Grenzen der Materialangaben“: Ad-hoc-Texte höchstens 200 Zeichen,
/// sonst 400 und nichts angelegt; 200 Zeichen gehen.
#[tokio::test]
async fn adhoc_texte_ueber_der_grenze_sind_400_und_legen_nichts_an() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let lang = "x".repeat(201);
    for feld in [
        "bezeichnung",
        "kategorie",
        "bestandsnummer",
        "traegerorganisation",
    ] {
        let adhoc = if feld == "bezeichnung" {
            format!(r#"{{"bezeichnung":"{lang}"}}"#)
        } else {
            format!(r#"{{"bezeichnung":"Decke","{feld}":"{lang}"}}"#)
        };
        let (s, json) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/material"),
            &admin,
            Some(&format!(r#"{{"adhoc":{adhoc}}}"#)),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{feld}: {json}");
        assert!(
            json["error"]
                .as_str()
                .unwrap()
                .contains("darf höchstens 200 Zeichen lang sein"),
            "{feld}: {json}"
        );
    }
    assert!(bezeichnungen(&app, &admin, einsatz, "").await.is_empty());
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, 0);
    let genau = "y".repeat(200);
    adhoc_disponieren(&app, &admin, einsatz, &genau, 1).await;
}

/// Bemerkung höchstens 2 000 Zeichen (Spec `material-liste`); darüber 400, nichts geschrieben.
#[tokio::test]
async fn bemerkung_ueber_der_grenze_ist_400_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Decke", 5).await;
    let lang = "b".repeat(2_001);
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"bemerkung":"{lang}","menge":7}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(zeile["menge"], 5);
    assert!(zeile["bemerkung"].is_null());
    let genau = "b".repeat(2_000);
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"bemerkung":"{genau}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
}

/// Spec `material-liste`, „Ad-hoc-Angaben korrigieren“ und „Korrektur steht im ETB“: ein
/// Eintrag nennt jede geänderte Angabe mit alt und neu; unverändert schreibt nichts.
#[tokio::test]
async fn adhoc_angaben_korrigieren_schreibt_einen_etb_eintrag() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Feldbeten", 12).await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bezeichnung":"  Feldbetten ","kategorie":"Betreuung"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["bezeichnung"], "Feldbetten");
    assert_eq!(json["kategorie"], "Betreuung");
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher + 1
    );
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t
            == "Material «Feldbetten»: Bezeichnung «Feldbeten» → «Feldbetten», Kategorie «—» → «Betreuung»"));

    // Bestandsnummer und Träger setzen, dann leeren.
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bestandsnummer":"B-7","traegerorganisation":"THW"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        (
            json["bestandsnummer"].as_str(),
            json["traegerorganisation"].as_str()
        ),
        (Some("B-7"), Some("THW"))
    );
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bestandsnummer":null,"traegerorganisation":"  "}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert!(json["bestandsnummer"].is_null() && json["traegerorganisation"].is_null());
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t == "Material «Feldbetten»: Bestandsnummer «B-7» → «—», Träger «THW» → «—»"));

    // Unverändert gesendet: kein Eintrag.
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bezeichnung":"Feldbetten","kategorie":"Betreuung","bestandsnummer":null}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
}

/// Stamm-Posten: 422 „im Stamm pflegen“, und nichts aus der Anfrage ist geschrieben, auch die
/// Menge nicht. Eine zu lange Bezeichnung ist auch hier 400 (vor dem Zusammenhang).
#[tokio::test]
async fn stamm_angaben_sind_422_und_schreiben_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = material_disponieren(&app, &admin, einsatz, "Wolldecke").await;
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;
    for body in [
        r#"{"kategorie":"Sonstiges","menge":9}"#,
        r#"{"bezeichnung":"Decke","status":"defekt"}"#,
        r#"{"bestandsnummer":null,"bemerkung":"x"}"#,
        r#"{"traegerorganisation":"THW"}"#,
    ] {
        let (s, json) = material_patch(&app, &admin, einsatz, em, body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {json}");
        assert!(
            json["error"].as_str().unwrap().contains("im Stamm pflegen"),
            "{json}"
        );
    }
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(zeile["menge"], 1);
    assert_eq!(zeile["status"], "einsatzbereit");
    assert_eq!(zeile["kategorie"], "Betreuung");
    assert!(zeile["bemerkung"].is_null());
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb);

    let lang = "x".repeat(201);
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"bezeichnung":"{lang}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
}

/// Leere oder `null`-Bezeichnung ist 400 (Pflichtfeld), zu lange Ad-hoc-Angaben auch; an einem
/// aus dem Einsatz genommenen Posten ist die Korrektur 409.
#[tokio::test]
async fn adhoc_angaben_grenzen_und_beendeter_posten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Feldbett", 2).await;
    let lang = "k".repeat(201);
    for body in [
        r#"{"bezeichnung":""}"#.to_string(),
        r#"{"bezeichnung":"   "}"#.to_string(),
        r#"{"bezeichnung":null}"#.to_string(),
        format!(r#"{{"kategorie":"{lang}"}}"#),
        format!(r#"{{"bestandsnummer":"{lang}"}}"#),
        format!(r#"{{"traegerorganisation":"{lang}"}}"#),
    ] {
        let (s, json) = material_patch(&app, &admin, einsatz, em, &body).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {json}");
    }
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["bezeichnung"],
        "Feldbett"
    );
    let (s, _) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"bezeichnung":"Liege"}"#).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
}

/// Die Einheit zeigt die Bezeichnung ihres Materials, das UHS-Detail die ganze Zeile: eine
/// korrigierte Bezeichnung meldet den Ort des Postens, eine Kategorie nur die UHS (LLH-1224:
/// ein Ort je Posten).
#[tokio::test]
async fn angaben_melden_einheit_und_uhs_wenn_deren_ansicht_sich_aendert() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let im_zug = adhoc_disponieren(&app, &admin, einsatz, "Feldbeten", 4).await;
    let an_uhs = adhoc_disponieren(&app, &admin, einsatz, "Liegen", 4).await;
    let einheit = in_einheit(&app, &admin, einsatz, im_zug).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        an_uhs,
        &format!(r#"{{"uhs_id":{uhs}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);

    let mut rx = live.abonniere(einsatz);
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        im_zug,
        r#"{"bezeichnung":"Feldbetten"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)],
        "Bezeichnung in der Einheit"
    );
    let (s, _) = material_patch(&app, &admin, einsatz, an_uhs, r#"{"bezeichnung":"Liege"}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs)],
        "Bezeichnung an der UHS"
    );
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        im_zug,
        r#"{"kategorie":"Betreuung"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![],
        "Kategorie: die Einheit zeigt sie nicht"
    );
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        an_uhs,
        r#"{"kategorie":"Betreuung"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("uhs", uhs)],
        "Kategorie: UHS"
    );
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        an_uhs,
        r#"{"kategorie":"Betreuung"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(objekt_ereignisse(&mut rx, FREMD), vec![], "unverändert");
}

/// Setzt den Status einer UHS über die Route (geplant → aktiv → aufgeloest).
async fn uhs_status(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64, status: &str) {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        cookie,
        Some(&format!(r#"{{"status":"{status}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{status}: {json}");
}

/// Spec `material-liste`, „UHS-Verortung prüft das Ziel“: fremd, unbekannt oder storniert 404,
/// aufgelöst 422, jeweils ohne zu schreiben; geplant und aktiv gehen; Lösen und ein unveränderter
/// Wert prüfen nichts.
#[tokio::test]
async fn uhs_verortung_prueft_das_ziel() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 2).await;
    let fremd = create_uhs(&app, &admin, anderer, "Fremd").await;
    let storniert = create_uhs(&app, &admin, einsatz, "Storno").await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/uhs/{storniert}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let geplant = create_uhs(&app, &admin, einsatz, "Geplant").await;
    let aufgeloest = create_uhs(&app, &admin, einsatz, "Aufgelöst").await;
    uhs_status(&app, &admin, einsatz, aufgeloest, "aufgeloest").await;

    for (uhs, erwartet) in [
        (fremd, StatusCode::NOT_FOUND),
        (storniert, StatusCode::NOT_FOUND),
        (999_999, StatusCode::NOT_FOUND),
        (aufgeloest, StatusCode::UNPROCESSABLE_ENTITY),
    ] {
        let (s, json) = material_patch(
            &app,
            &admin,
            einsatz,
            em,
            &format!(r#"{{"uhs_id":{uhs},"menge":5}}"#),
        )
        .await;
        assert_eq!(s, erwartet, "UHS {uhs}: {json}");
        let zeile = material_zeile(&app, &admin, einsatz, em).await;
        assert!(zeile["uhs_id"].is_null(), "UHS {uhs}");
        assert_eq!(zeile["menge"], 2, "UHS {uhs}: nichts geschrieben");
    }
    let (_, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{aufgeloest}}}"#),
    )
    .await;
    assert_eq!(json["error"], "UHS ist aufgelöst");

    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{geplant}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "geplant: {json}");
    uhs_status(&app, &admin, einsatz, geplant, "aktiv").await;
    let aktiv = geplant;
    // Liegt das Material an einer UHS, die danach aufgelöst wird, bleibt es änderbar.
    uhs_status(&app, &admin, einsatz, aktiv, "aufgeloest").await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{aktiv},"menge":3}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "unveränderter Wert: {json}");
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"uhs_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "Lösen: {json}");
    assert!(json["uhs_id"].is_null());

    // An einer aktiven UHS verorten geht.
    let zweite = create_uhs(&app, &admin, einsatz, "Zweite").await;
    uhs_status(&app, &admin, einsatz, zweite, "aktiv").await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{zweite}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "aktiv: {json}");
}

async fn aufteilen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/split"),
        cookie,
        Some(body),
    )
    .await
}

/// Spec `material-liste`, „Posten aufteilen“: 201 mit `[Ausgang, neu]`, beide Zeilen am selben
/// Ort, Summe gleich, genau ein ETB-Eintrag; der Ort wird gemeldet. Die Teilzeile kommt aus dem
/// Rest und startet ohne Ausgabe (LLH-1224 D14).
#[tokio::test]
async fn aufteilen_legt_zweite_zeile_an_und_schreibt_einen_etb_eintrag() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 50).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{uhs},"ausgegeben":10}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;

    let mut rx = live.abonniere(einsatz);
    let (s, json) = aufteilen(&app, &admin, einsatz, em, r#"{"menge":20}"#).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let zeilen = json.as_array().unwrap();
    assert_eq!(zeilen.len(), 2);
    assert_eq!(zeilen[0]["id"], em);
    assert_eq!(
        (zeilen[0]["menge"].as_i64(), zeilen[1]["menge"].as_i64()),
        (Some(30), Some(20))
    );
    assert_eq!(
        (
            zeilen[0]["ausgegeben"].as_i64(),
            zeilen[1]["ausgegeben"].as_i64()
        ),
        (Some(10), Some(0)),
        "die Ausgabe bleibt an der Ausgangszeile"
    );
    let neu = zeilen[1]["id"].as_i64().unwrap();
    for z in zeilen {
        assert!(z["einheit_id"].is_null());
        assert_eq!(z["uhs_id"], uhs);
        assert_eq!(z["art"], "verbrauchsgut");
        assert_eq!(z["bezeichnung"], "Wolldecke");
    }
    assert_eq!(zeilen[0]["disponiert_at"], zeilen[1]["disponiert_at"]);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb + 1);
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t == "Material «Wolldecke» aufgeteilt: 50 → 30 + 20"));
    assert_eq!(
        objekt_ereignisse(
            &mut rx,
            &[
                ("material", "material_id"),
                ("einheit", "einheit_id"),
                ("uhs", "uhs_id")
            ]
        ),
        vec![
            ereignis("material", em),
            ereignis("material", neu),
            ereignis("uhs", uhs)
        ]
    );
    assert_eq!(
        material_zeile(&app, &admin, einsatz, neu).await["menge"],
        20
    );
}

/// Spec `material-liste`, „Grenzen des Aufteilens“: unter 1 400, ab der Menge 422 (auch bei
/// Menge 1), aus dem Einsatz genommen 409, fremd 404; nie wird etwas geschrieben.
#[tokio::test]
async fn aufteilen_grenzen_400_422_409_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Decke", 5).await;
    let eins = adhoc_disponieren(&app, &admin, einsatz, "Pumpe", 1).await;
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;
    for (ziel, body, erwartet) in [
        (em, r#"{"menge":0}"#, StatusCode::BAD_REQUEST),
        (em, r#"{"menge":-3}"#, StatusCode::BAD_REQUEST),
        (em, r#"{}"#, StatusCode::BAD_REQUEST),
        (em, r#"{"menge":"zwei"}"#, StatusCode::BAD_REQUEST),
        (em, r#"{"menge":5}"#, StatusCode::UNPROCESSABLE_ENTITY),
        (em, r#"{"menge":9}"#, StatusCode::UNPROCESSABLE_ENTITY),
        (eins, r#"{"menge":1}"#, StatusCode::UNPROCESSABLE_ENTITY),
        (999_999, r#"{"menge":1}"#, StatusCode::NOT_FOUND),
    ] {
        let (s, json) = aufteilen(&app, &admin, einsatz, ziel, body).await;
        assert_eq!(s, erwartet, "{body}: {json}");
    }
    let (s, _) = aufteilen(&app, &admin, anderer, em, r#"{"menge":1}"#).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Zeile eines anderen Einsatzes");
    let (s, _) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = aufteilen(&app, &admin, einsatz, em, r#"{"menge":1}"#).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(bezeichnungen(&app, &admin, einsatz, "").await, ["Pumpe"]);
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb + 1,
        "nur das Herausnehmen schreibt"
    );
}

/// t1hvaqzu (LLH-1251), Spec `material-liste`, „Posten aufteilen“: 20 von 50 an einen anderen Ort
/// in EINEM Aufteilen. Die neue Zeile steht am Ziel, der Rest am alten Ort, genau EIN ETB-Eintrag
/// nennt Aufteilen und Ortswechsel; alter und neuer Ort werden gemeldet (`material-modell`,
/// „Ortswechsel live“).
#[tokio::test]
async fn aufteilen_mit_zielort_eine_zeile_am_ziel_ein_etb_eintrag() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 50).await;
    let zelt = create_uhs(&app, &admin, einsatz, "Zelt").await;
    let turnhalle = create_uhs(&app, &admin, einsatz, "Turnhalle").await;
    let (s, _) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{zelt}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;

    let mut rx = live.abonniere(einsatz);
    let (s, json) = aufteilen(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"menge":20,"uhs_id":{turnhalle}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let zeilen = json.as_array().unwrap();
    assert_eq!(
        (zeilen[0]["id"].as_i64(), zeilen[0]["menge"].as_i64()),
        (Some(em), Some(30))
    );
    assert_eq!(zeilen[0]["uhs_id"], zelt, "der Rest bleibt am alten Ort");
    assert_eq!(zeilen[1]["menge"], 20);
    assert_eq!(
        zeilen[1]["uhs_id"], turnhalle,
        "die neue Zeile steht am Ziel"
    );
    let neu = zeilen[1]["id"].as_i64().unwrap();
    assert_eq!(
        material_zeile(&app, &admin, einsatz, neu).await["uhs_id"],
        turnhalle
    );
    assert_eq!(bezeichnungen(&app, &admin, einsatz, "").await.len(), 2);
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb + 1,
        "genau ein Eintrag"
    );
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| {
            t
        == "Material «Wolldecke» aufgeteilt: 50 → 30 + 20, davon 20: UHS «Zelt» → UHS «Turnhalle»"
        }));
    assert_eq!(
        objekt_ereignisse(&mut rx, &[("material", "material_id"), ("uhs", "uhs_id")]),
        vec![
            ereignis("material", em),
            ereignis("material", neu),
            ereignis("uhs", zelt),
            ereignis("uhs", turnhalle)
        ]
    );
}

/// t1hvaqzu, Spec `material-liste`, „Grenzen des Aufteilens“: 400 vor 422 (zwei Orte), ein
/// aufgelöstes Ziel 422; nie wird etwas geschrieben, auch kein ETB-Eintrag.
#[tokio::test]
async fn aufteilen_mit_zielort_grenzen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 50).await;
    let uhs = create_uhs(&app, &admin, einsatz, "Turnhalle").await;
    let aufgeloest = create_uhs(&app, &admin, einsatz, "Zelt").await;
    uhs_status(&app, &admin, einsatz, aufgeloest, "aufgeloest").await;
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;
    for (body, erwartet) in [
        (
            format!(r#"{{"menge":0,"uhs_id":{uhs},"br_id":1}}"#),
            StatusCode::BAD_REQUEST,
        ),
        (
            format!(r#"{{"menge":20,"uhs_id":{uhs},"einheit_id":1}}"#),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            format!(r#"{{"menge":20,"uhs_id":{aufgeloest}}}"#),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            r#"{"menge":20,"uhs_id":999999}"#.to_string(),
            StatusCode::NOT_FOUND,
        ),
    ] {
        let (s, json) = aufteilen(&app, &admin, einsatz, em, &body).await;
        assert_eq!(s, erwartet, "{body}: {json}");
    }
    assert_eq!(material_zeile(&app, &admin, einsatz, em).await["menge"], 50);
    assert_eq!(bezeichnungen(&app, &admin, einsatz, "").await.len(), 1);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb);
}

/// Wer einen Teil nimmt, sah, wo der Posten steht: Mit `expected` gilt das Aufteilen nur, solange
/// er dort steht, sonst 409 `veraltet` ohne Schreiben. Ohne das Feld wird nicht verglichen.
#[tokio::test]
async fn aufteilen_vergleicht_den_gesehenen_ort() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Decke", 100).await;
    let gruppe = einheit_bilden(&app, &admin, einsatz, "Betreuungsgruppe").await;
    let zug = einheit_bilden(&app, &admin, einsatz, "San-Zug").await;
    let teil = |expected: Value| {
        serde_json::json!({"menge": 20, "einheit_id": zug, "expected": expected}).to_string()
    };
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{gruppe}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let etb = system_etb_anzahl(&app, &admin, einsatz).await;

    let ohne_ort = serde_json::json!({
        "einheit_id": null, "einsatz_fahrzeug_id": null, "uhs_id": null, "br_id": null
    });
    let (s, json) = aufteilen(&app, &admin, einsatz, em, &teil(ohne_ort)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(json["grund"], "veraltet");
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["menge"],
        100
    );
    assert_eq!(bezeichnungen(&app, &admin, einsatz, "").await.len(), 1);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb);

    // Eine fehlende Spalte heißt leer, wie am ganzen Posten.
    let gesehen = serde_json::json!({"einheit_id": gruppe});
    let (s, json) = aufteilen(&app, &admin, einsatz, em, &teil(gesehen)).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json[0]["menge"], 80);
    assert_eq!(json[1]["einheit_id"], zug);
}

/// Ohne Schreibrecht am Material kein Aufteilen (Modul `material` über `PFAD_KEY`).
#[tokio::test]
async fn aufteilen_braucht_schreibrecht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Decke", 5).await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, erika_id, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let (s, _) = aufteilen(&app, &erika, einsatz, em, r#"{"menge":1}"#).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(material_zeile(&app, &admin, einsatz, em).await["menge"], 5);
}

// ── Material-Modell A (LLH-1224) ──────────────────────────────────────────────────────────

/// Die System-ETB-Einträge, die nach den ersten `vorher` hinzugekommen sind, in der Folge ihres
/// Entstehens (die Liste kommt neueste zuerst).
async fn neue_etb(app: &axum::Router, cookie: &str, einsatz: i64, vorher: usize) -> Vec<String> {
    let alle = system_etb_inhalte(app, cookie, einsatz).await;
    let mut neu = alle[..alle.len() - vorher].to_vec();
    neu.reverse();
    neu
}

async fn disponieren_roh(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        cookie,
        Some(body),
    )
    .await
}

/// Spec `material-modell`, „Art einer Zeile“ (design.md D2/D5): der Stamm gibt die Art vor, ein
/// Ad-hoc-Posten nennt sie oder bekommt sie aus der Menge; ein Gerät steht je Stück im Einsatz.
/// Jede Ablehnung schreibt nichts.
#[tokio::test]
async fn disponieren_kopiert_die_art_und_prueft_die_menge() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let geraet = stamm_anlegen(&app, &admin, "Stromerzeuger", "geraet").await;
    let decke = material_anlegen(&app, &admin, "Wolldecke").await;

    let abgelehnt = [
        (
            format!(r#"{{"material_id":{geraet},"menge":2}}"#),
            StatusCode::UNPROCESSABLE_ENTITY,
            "Ein Gerät steht je Stück im Einsatz",
        ),
        (
            format!(r#"{{"material_id":{decke},"menge":5,"art":"verbrauchsgut"}}"#),
            StatusCode::UNPROCESSABLE_ENTITY,
            "Die Art kommt aus dem Stamm",
        ),
        (
            r#"{"adhoc":{"bezeichnung":"Pumpe"},"menge":3,"art":"geraet"}"#.to_string(),
            StatusCode::UNPROCESSABLE_ENTITY,
            "Ein Gerät steht je Stück im Einsatz",
        ),
        (
            r#"{"adhoc":{"bezeichnung":"Fass"},"art":"fass"}"#.to_string(),
            StatusCode::BAD_REQUEST,
            "Unbekannte Art",
        ),
    ];
    for (body, status, grund) in &abgelehnt {
        let (s, json) = disponieren_roh(&app, &admin, einsatz, body).await;
        assert_eq!(s, *status, "{body}: {json}");
        assert!(
            json["error"].as_str().unwrap_or_default().contains(grund),
            "{body}: {json}"
        );
    }
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        0,
        "nichts geschrieben"
    );

    let faelle = [
        (format!(r#"{{"material_id":{geraet}}}"#), "geraet"),
        (
            format!(r#"{{"material_id":{decke},"menge":50}}"#),
            "verbrauchsgut",
        ),
        (
            r#"{"adhoc":{"bezeichnung":"Feldbett"},"menge":200}"#.to_string(),
            "verbrauchsgut",
        ),
        (r#"{"adhoc":{"bezeichnung":"Trage"}}"#.to_string(), "geraet"),
        (
            r#"{"adhoc":{"bezeichnung":"Sandsack"},"art":"verbrauchsgut"}"#.to_string(),
            "verbrauchsgut",
        ),
    ];
    for (body, art) in &faelle {
        let (s, json) = disponieren_roh(&app, &admin, einsatz, body).await;
        assert_eq!(s, StatusCode::CREATED, "{body}: {json}");
        assert_eq!(json["art"], *art, "{body}");
        assert_eq!(json["ausgegeben"], 0, "{body}");
    }
}

/// Spec `material-modell`, „Ausgabe eines Verbrauchsguts“ (design.md D4/D11): absolute Ausgabe
/// mit ETB-Eintrag samt Rest, Rücknahme erlaubt, ohne Änderung kein Eintrag; die Regeln der
/// Ergebniszeile sind 422, falsche Werte 400, beides ohne zu schreiben.
#[tokio::test]
async fn ausgabe_schreibt_den_rest_ins_etb_und_prueft_die_zeile() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 50).await;

    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":20}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["ausgegeben"], 20);
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, _) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":30}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, vorher).await,
        ["Material «Wolldecke»: Ausgabe 20 → 30 (Rest 20 von 50)"]
    );

    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    for (body, status, grund) in [
        (
            r#"{"ausgegeben":60}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Ausgabe größer als die Menge",
        ),
        (
            r#"{"menge":20}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Menge kleiner als die Ausgabe",
        ),
        (
            r#"{"status":"verbraucht"}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Status «verbraucht» gibt es nur für Geräte",
        ),
        (
            r#"{"art":"geraet"}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Ein Gerät steht je Stück im Einsatz",
        ),
        (r#"{"ausgegeben":-1}"#, StatusCode::BAD_REQUEST, "Ausgabe"),
        (
            r#"{"art":"fass","ausgegeben":60}"#,
            StatusCode::BAD_REQUEST,
            "Unbekannte Art",
        ),
        (r#"{"art":null}"#, StatusCode::BAD_REQUEST, "Art"),
    ] {
        let (s, json) = material_patch(&app, &admin, einsatz, em, body).await;
        assert_eq!(s, status, "{body}: {json}");
        assert!(
            json["error"].as_str().unwrap_or_default().contains(grund),
            "{body}: {json}"
        );
    }
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(
        (
            zeile["menge"].as_i64(),
            zeile["ausgegeben"].as_i64(),
            zeile["art"].as_str()
        ),
        (Some(50), Some(30), Some("verbrauchsgut")),
        "nichts geschrieben"
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, vorher);

    // Rücknahme: eine kleinere Ausgabe geht; derselbe Wert schreibt nichts.
    let (s, _) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":25}"#).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":25}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, vorher).await,
        ["Material «Wolldecke»: Ausgabe 30 → 25 (Rest 25 von 50)"]
    );

    // Je Aspekt ein Eintrag, in der Reihenfolge Menge, Ausgabe, Status.
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"status":"defekt","ausgegeben":60,"menge":80}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let neu = neue_etb(&app, &admin, einsatz, vorher).await;
    assert_eq!(neu.len(), 3, "{neu:?}");
    assert!(neu[0].contains("80"), "Menge zuerst: {neu:?}");
    assert_eq!(
        neu[1],
        "Material «Wolldecke»: Ausgabe 25 → 60 (Rest 20 von 80)"
    );
    assert!(neu[2].contains("defekt"), "Status zuletzt: {neu:?}");
}

/// LLH-1257: der ETB-Eintrag eines Statuswechsels nennt je Status das Wort der Oberfläche, nie den
/// Wire-Wert („im Einsatz“, nicht `im_einsatz`).
#[tokio::test]
async fn statuswechsel_nennt_im_etb_je_status_das_label() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let folge = [
        ("im_einsatz", "einsatzbereit", "im Einsatz"),
        ("defekt", "im Einsatz", "defekt"),
        ("desinfektion_noetig", "defekt", "Desinfektion nötig"),
        ("verbraucht", "Desinfektion nötig", "verbraucht"),
        ("einsatzbereit", "verbraucht", "einsatzbereit"),
    ];
    for (wire, vorher_wort, nachher_wort) in folge {
        let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
        let (s, json) = material_patch(
            &app,
            &admin,
            einsatz,
            em,
            &format!(r#"{{"status":"{wire}"}}"#),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{json}");
        assert_eq!(
            neue_etb(&app, &admin, einsatz, vorher).await,
            [format!(
                "Material «Trage»: Status «{vorher_wort}» → «{nachher_wort}»"
            )]
        );
    }
}

/// design.md D10: die Art einer Zeile lässt sich korrigieren; der ETB nennt beide Arten.
#[tokio::test]
async fn art_wechsel_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Sandsack", 1).await;
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["art"],
        "geraet"
    );
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"art":"verbrauchsgut","menge":40}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let neu = neue_etb(&app, &admin, einsatz, vorher).await;
    assert_eq!(neu.len(), 2, "{neu:?}");
    assert_eq!(neu[1], "Material «Sandsack»: Art Gerät → Verbrauchsgut");
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(
        (zeile["art"].as_str(), zeile["menge"].as_i64()),
        (Some("verbrauchsgut"), Some(40))
    );

    // Zurück zum Gerät geht nur mit Menge 1 im selben PATCH („Art ändern …“ schickt beides).
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"art":"geraet"}"#).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) =
        material_patch(&app, &admin, einsatz, em, r#"{"art":"geraet","menge":1}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        (json["art"].as_str(), json["menge"].as_i64()),
        (Some("geraet"), Some(1))
    );
    let neu = neue_etb(&app, &admin, einsatz, vorher).await;
    assert_eq!(neu.len(), 2, "{neu:?}");
    assert_eq!(neu[1], "Material «Sandsack»: Art Verbrauchsgut → Gerät");
}

/// Die Einheit zeigt Art und Ausgabe ihres Materials (Ausfall „aufgebraucht“): beide melden sie.
#[tokio::test]
async fn ausgabe_meldet_die_einheit() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 10).await;
    let einheit = in_einheit(&app, &admin, einsatz, em).await;
    let mut rx = live.abonniere(einsatz);
    let (s, _) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":10}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        objekt_ereignisse(&mut rx, FREMD),
        vec![ereignis("einheit", einheit)]
    );
}

async fn br_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, bez: &str) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas"),
        cookie,
        Some(&format!(r#"{{"bezeichnung":"{bez}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    json["id"].as_i64().unwrap()
}

async fn br_status(app: &axum::Router, cookie: &str, einsatz: i64, br: i64, status: &str) {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{br}/status"),
        cookie,
        Some(&format!(r#"{{"status":"{status}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{status}: {json}");
}

async fn adhoc_fahrzeug(app: &axum::Router, cookie: &str, einsatz: i64, funkrufname: &str) -> i64 {
    let (s, json) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        cookie,
        Some(&format!(r#"{{"adhoc":{{"funkrufname":"{funkrufname}"}}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    json["id"].as_i64().unwrap()
}

const ORTE: &[(&str, &str)] = &[
    ("einheit", "einheit_id"),
    ("uhs", "uhs_id"),
    ("fahrzeug", "fahrzeug_id"),
    ("bereitstellungsraum", "br_id"),
];

/// Spec `material-modell`, „Ein Ort je Posten“ (design.md D6/D7/D9/D11): Ort beim Disponieren,
/// Wechsel über alle Ortsarten mit je einem ETB-Eintrag und Meldung an alten und neuen Ort; zwei
/// Orte sind 422 ohne zu schreiben; `null` an einem fremden Ort ändert nichts.
#[tokio::test]
async fn ein_ort_je_posten_ueber_alle_ortsarten() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = create_uhs(&app, &admin, einsatz, "Turnhalle").await;
    let br = br_anlegen(&app, &admin, einsatz, "BR Nord").await;
    let ef = adhoc_fahrzeug(&app, &admin, einsatz, "Florian 1/83-1").await;
    let einheit = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;

    let mut rx = live.abonniere(einsatz);
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &format!(r#"{{"adhoc":{{"bezeichnung":"Wolldecke"}},"menge":20,"uhs_id":{uhs}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();
    assert_eq!(json["uhs_id"], uhs);
    assert!(system_etb_inhalte(&app, &admin, einsatz)
        .await
        .iter()
        .any(|t| t == "Material «Wolldecke» (×20) disponiert, Ort UHS «Turnhalle»"));
    assert_eq!(objekt_ereignisse(&mut rx, ORTE), vec![ereignis("uhs", uhs)]);

    // Zwei Orte mit Wert: 422 vor der Transaktion, nichts geschrieben.
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"uhs_id":{uhs},"einheit_id":{einheit},"bemerkung":"x"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(json["error"], "Ein Posten hat höchstens einen Ort");
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &format!(
            r#"{{"adhoc":{{"bezeichnung":"Liege"}},"br_id":{br},"einsatz_fahrzeug_id":{ef}}}"#
        ),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, vorher);
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(
        (zeile["uhs_id"].as_i64(), zeile["bemerkung"].as_str()),
        (Some(uhs), None)
    );

    // `null` an einem Ort, an dem der Posten nicht ist: keine Wirkung.
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"einheit_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["uhs_id"], uhs);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, vorher);
    assert_eq!(objekt_ereignisse(&mut rx, ORTE), vec![]);

    let wege = [
        (
            format!(r#"{{"br_id":{br}}}"#),
            "UHS «Turnhalle» → Bereitstellungsraum «BR Nord»",
            vec![ereignis("uhs", uhs), ereignis("bereitstellungsraum", br)],
        ),
        (
            format!(r#"{{"einsatz_fahrzeug_id":{ef}}}"#),
            "Bereitstellungsraum «BR Nord» → Fahrzeug «Florian 1/83-1»",
            vec![
                ereignis("bereitstellungsraum", br),
                ereignis("fahrzeug", ef),
            ],
        ),
        (
            format!(r#"{{"einheit_id":{einheit}}}"#),
            "Fahrzeug «Florian 1/83-1» → Einheit «Staffel A»",
            vec![ereignis("fahrzeug", ef), ereignis("einheit", einheit)],
        ),
        (
            r#"{"einheit_id":null}"#.to_string(),
            "Einheit «Staffel A» → ohne Ort",
            vec![ereignis("einheit", einheit)],
        ),
    ];
    for (body, text, ereignisse) in wege {
        let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
        let (s, json) = material_patch(&app, &admin, einsatz, em, &body).await;
        assert_eq!(s, StatusCode::OK, "{body}: {json}");
        assert_eq!(
            neue_etb(&app, &admin, einsatz, vorher).await,
            [format!("Material «Wolldecke» (×20): {text}")],
            "{body}"
        );
        let mut gemeldet = objekt_ereignisse(&mut rx, ORTE);
        gemeldet.sort();
        let mut erwartet = ereignisse;
        erwartet.sort();
        assert_eq!(gemeldet, erwartet, "{body}");
        let gesetzt = ["einheit_id", "einsatz_fahrzeug_id", "uhs_id", "br_id"]
            .iter()
            .filter(|f| json.get(**f).is_some_and(|v| !v.is_null()))
            .count();
        assert!(gesetzt <= 1, "{body}: {json}");
    }
}

/// design.md D8/D13: an einem aufgelösten Bereitstellungsraum bleibt der Posten; der unveränderte
/// Wert und das Lösen gehen, ein neuer Posten dorthin ist 422. Stornieren verlangt „ohne Ort“.
#[tokio::test]
async fn aufgeloester_br_behaelt_den_posten_und_storno_verlangt_ohne_ort() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let br = br_anlegen(&app, &admin, einsatz, "BR Nord").await;
    br_status(&app, &admin, einsatz, br, "aktiv").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    let zweiter = adhoc_disponieren(&app, &admin, einsatz, "Liege", 5).await;
    let (s, json) =
        material_patch(&app, &admin, einsatz, em, &format!(r#"{{"br_id":{br}}}"#)).await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let (s, json) = aktion(&app, &admin, einsatz, em, "annul").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert!(
        json["error"]
            .as_str()
            .unwrap_or_default()
            .contains("Bereitstellungsraum"),
        "{json}"
    );

    br_status(&app, &admin, einsatz, br, "aufgeloest").await;
    assert_eq!(material_zeile(&app, &admin, einsatz, em).await["br_id"], br);
    let (s, json) =
        material_patch(&app, &admin, einsatz, em, &format!(r#"{{"br_id":{br}}}"#)).await;
    assert_eq!(s, StatusCode::OK, "unveränderter Wert: {json}");
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        zweiter,
        &format!(r#"{{"br_id":{br}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(json["error"], "Bereitstellungsraum ist aufgelöst");
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"br_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "Lösen: {json}");
    assert!(json.get("br_id").is_none_or(|v| v.is_null()));
    let (s, json) = aktion(&app, &admin, einsatz, em, "annul").await;
    assert_eq!(s, StatusCode::NO_CONTENT, "ohne Ort: {json}");
}

// ── Nachforderung → Material (LLH-1226 Teil I) ──────────────────────────────────────────

/// Setzt eine Nachforderung ab und schaltet sie bis `bis` weiter; liefert ihre id.
async fn nachforderung_bis(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    art: &str,
    bezeichnung: &str,
    anzahl: i64,
    bis: &str,
) -> i64 {
    let (s, n) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        cookie,
        Some(
            &serde_json::json!({
                "art": art, "bezeichnung": bezeichnung, "anzahl": anzahl,
                "adressat_kategorie": "leitstelle"
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{n}");
    let id = n["id"].as_i64().unwrap();
    for status in ["zugesagt", "unterwegs", "eingetroffen"] {
        let (s, n) = nachforderung_status(app, cookie, einsatz, id, status).await;
        assert_eq!(s, StatusCode::OK, "{n}");
        if status == bis {
            break;
        }
    }
    id
}

async fn nachforderung_status(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    id: i64,
    status: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests/{id}/status"),
        cookie,
        Some(&format!(r#"{{"status":"{status}"}}"#)),
    )
    .await
}

/// Die Nachforderung `id` aus der Liste des Einsatzes.
async fn load_nachforderung(app: &axum::Router, cookie: &str, einsatz: i64, id: i64) -> Value {
    let (s, liste) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    liste
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == id)
        .cloned()
        .unwrap_or_else(|| panic!("Nachforderung {id} fehlt"))
}

fn material_ids(n: &Value) -> Vec<i64> {
    n["material_ids"]
        .as_array()
        .unwrap_or_else(|| panic!("ohne material_ids: {n}"))
        .iter()
        .map(|v| v.as_i64().unwrap())
        .collect()
}

/// Anzahl aktiver und aus dem Einsatz genommener Posten: „nichts geschrieben“.
async fn posten_count(app: &axum::Router, cookie: &str, einsatz: i64) -> usize {
    let mut n = 0;
    for query in ["", "?entlassene=1"] {
        let (s, json) = anfrage(
            app,
            "GET",
            &format!("/api/incidents/{einsatz}/material{query}"),
            cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{json}");
        n += json.as_array().unwrap().len();
    }
    n
}

/// Ein ETB-Eintrag jeder Art (nicht nur System): die Nachforderung schreibt keinen eigenen.
async fn etb_count(app: &axum::Router, cookie: &str, einsatz: i64) -> usize {
    let (_, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    json.as_array().unwrap().len()
}

fn uebernahme(bezeichnung: &str, menge: i64, nachforderung: i64, rest: &str) -> String {
    format!(
        r#"{{"adhoc":{{"bezeichnung":"{bezeichnung}"}},"menge":{menge},"nachforderung_id":{nachforderung}{rest}}}"#
    )
}

/// Spec `nachforderung-material`, „Prüfung der Übernahme“ (design.md D2): 400 (Feldtyp) → 422
/// (`ergaenzen` ohne Bezug) → 403 (Nachforderungen nicht freigegeben, gleich ob es sie gibt) →
/// in der Transaktion 404 (fremd, unbekannt) → 422 (nicht eingetroffen). Keine Ablehnung schreibt
/// etwas.
#[tokio::test]
async fn uebernahme_prueft_bezug_freigabe_und_zustand() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let eingetroffen = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "3 Tauchpumpen",
        3,
        "eingetroffen",
    )
    .await;
    let unterwegs = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Sandsäcke",
        "Deich",
        500,
        "unterwegs",
    )
    .await;
    let fremd = nachforderung_bis(
        &app,
        &admin,
        anderer,
        "Tauchpumpe",
        "fremd",
        1,
        "eingetroffen",
    )
    .await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;

    let tauchpumpe = r#"{"adhoc":{"bezeichnung":"Tauchpumpe"}"#;
    for (body, erwartet, grund) in [
        (
            format!(r#"{tauchpumpe},"nachforderung_id":"vier"}}"#),
            StatusCode::BAD_REQUEST,
            None,
        ),
        (
            format!(r#"{tauchpumpe},"nachforderung_id":{eingetroffen},"ergaenzen":"ja"}}"#),
            StatusCode::BAD_REQUEST,
            None,
        ),
        (
            format!(r#"{tauchpumpe},"ergaenzen":true}}"#),
            StatusCode::UNPROCESSABLE_ENTITY,
            Some("Ergänzen nur mit Nachforderung"),
        ),
        (
            uebernahme("Tauchpumpe", 1, fremd, ""),
            StatusCode::NOT_FOUND,
            None,
        ),
        (
            uebernahme("Tauchpumpe", 1, 999_999, ""),
            StatusCode::NOT_FOUND,
            None,
        ),
        (
            uebernahme("Sandsäcke", 500, unterwegs, ""),
            StatusCode::UNPROCESSABLE_ENTITY,
            Some("Material wird erst nach dem Eintreffen übernommen"),
        ),
    ] {
        let (s, json) = disponieren_roh(&app, &admin, einsatz, &body).await;
        assert_eq!(s, erwartet, "{body}: {json}");
        if let Some(grund) = grund {
            assert_eq!(json["error"], grund, "{body}");
        }
    }

    // Material schreiben darf sie, Nachforderungen sieht sie nicht: 403 vor jedem Lesen.
    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/nachforderungen"),
        &admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for nid in [eingetroffen, fremd, 999_999] {
        let (s, json) = disponieren_roh(
            &app,
            &frieda,
            einsatz,
            &uebernahme("Tauchpumpe", 1, nid, ""),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{nid}: {json}");
    }
    let (s, json) = disponieren_roh(
        &app,
        &frieda,
        einsatz,
        r#"{"adhoc":{"bezeichnung":"Ohne Bezug"}}"#,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CREATED,
        "ohne Bezug braucht es die Freigabe nicht: {json}"
    );
    aktion(&app, &admin, einsatz, json["id"].as_i64().unwrap(), "annul").await;

    assert_eq!(posten_count(&app, &admin, einsatz).await, 0);
    assert_eq!(
        etb_count(&app, &admin, einsatz).await,
        etb_vorher + 2,
        "nur Disponieren und Storno des Postens ohne Bezug"
    );
    assert!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, eingetroffen).await).is_empty()
    );
}

/// Spec `nachforderung-material`, „Eingetroffenes Material übernehmen“ (design.md D2/D6): genau
/// ein Posten mit Bezug und Ort, genau ein ETB-Eintrag mit Herkunft, die Nachforderung bleibt
/// unverändert und trägt die Kennung. Gegenprobe: eine aufgelöste Einheit als Ort ist 409, und
/// es bleibt weder Posten noch ETB noch Bezug.
#[tokio::test]
async fn uebernahme_legt_einen_posten_mit_bezug_ort_und_etb_an() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let staffel = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "3 Tauchpumpen für Keller Hauptstraße",
        3,
        "eingetroffen",
    )
    .await;
    let vorher = load_nachforderung(&app, &admin, einsatz, nid).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let system_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme(
            "Tauchpumpe",
            1,
            nid,
            &format!(r#","art":"geraet","einheit_id":{staffel}"#),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();
    assert_eq!(json["nachforderung_id"], nid);
    assert_eq!(json["einheit_id"], staffel);
    assert_eq!(json["art"], "geraet");
    assert_eq!(json["ist_adhoc"], true);
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["nachforderung_id"],
        nid
    );

    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher + 1);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, system_vorher).await,
        [
            "Material «Tauchpumpe» (×1) disponiert, Ort Einheit «Staffel A», aus Nachforderung \
          «3 Tauchpumpen für Keller Hauptstraße»"
        ]
    );
    let nachher = load_nachforderung(&app, &admin, einsatz, nid).await;
    assert_eq!(material_ids(&nachher), vec![em]);
    let ohne_ids = |mut n: Value| {
        n.as_object_mut().unwrap().remove("material_ids");
        n
    };
    assert_eq!(
        ohne_ids(nachher),
        ohne_ids(vorher),
        "Nachforderung unverändert"
    );

    // Gegenprobe: aufgelöste Einheit (mit Spur, damit sie nicht gelöscht wird).
    let aufgeloest = einheit_bilden(&app, &admin, einsatz, "Trupp weg").await;
    let (s, spur) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &format!(r#"{{"adhoc":{{"bezeichnung":"Spur"}},"einheit_id":{aufgeloest}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{spur}");
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/units/{aufgeloest}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let posten_vorher = posten_count(&app, &admin, einsatz).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme(
            "Tauchpumpe",
            1,
            nid,
            &format!(r#","ergaenzen":true,"einheit_id":{aufgeloest}"#),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"], "Die Einheit ist aufgelöst",
        "der 409 kommt vom Ort, nicht von der zweiten Übernahme"
    );
    assert_eq!(posten_count(&app, &admin, einsatz).await, posten_vorher);
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em]
    );
}

/// Spec `nachforderung-material`, „Weitere Posten nur bewusst“ (design.md D3): ohne `ergaenzen`
/// ist die zweite Übernahme 409 und schreibt nichts, mit `ergaenzen` gibt es einen zweiten Posten;
/// ein stornierter Posten gibt die Nachforderung frei, ein aus dem Einsatz genommener zählt.
#[tokio::test]
async fn weitere_posten_nur_bewusst() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sand = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Sandsäcke",
        "2 000 Sandsäcke",
        2000,
        "eingetroffen",
    )
    .await;

    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Sandsäcke", 1200, sand, ""),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let erste = json["id"].as_i64().unwrap();

    // Doppelklick: dieselbe Übernahme noch einmal.
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Sandsäcke", 1200, sand, ""),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Aus dieser Nachforderung ist schon Material übernommen"
    );
    assert_eq!(posten_count(&app, &admin, einsatz).await, 1);
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Sandsäcke", 1200, sand, r#","ergaenzen":false"#),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "ergaenzen false wie fehlend: {json}"
    );

    // Zweite Fuhr bewusst ergänzt.
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Sandsäcke", 800, sand, r#","ergaenzen":true"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let zweite = json["id"].as_i64().unwrap();
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, sand).await),
        vec![erste, zweite]
    );

    // Fehlbuchung storniert: die Nachforderung ist wieder frei.
    let pumpe = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "Pumpe Keller",
        1,
        "eingetroffen",
    )
    .await;
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, pumpe, ""),
    )
    .await;
    let fehl = json["id"].as_i64().unwrap();
    assert_eq!(
        aktion(&app, &admin, einsatz, fehl, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, pumpe).await).is_empty());
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, pumpe, ""),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CREATED,
        "nach dem Storno ohne ergaenzen: {json}"
    );
    let richtig = json["id"].as_i64().unwrap();

    // Aus dem Einsatz genommen: war da, zählt weiter.
    let (s, _) = aktion(&app, &admin, einsatz, richtig, "stand-down").await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, pumpe).await),
        vec![richtig]
    );
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, pumpe, ""),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
}

/// Spec `nachforderung-material`, „ETB und Live bei der Übernahme“ (design.md D7): nach dem
/// Commit `material`, das Ereignis des Orts und `nachforderung`.
#[tokio::test]
async fn uebernahme_meldet_material_ort_und_nachforderung() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let staffel = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "3 Tauchpumpen",
        3,
        "eingetroffen",
    )
    .await;

    let mut rx = live.abonniere(einsatz);
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, nid, &format!(r#","einheit_id":{staffel}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();
    let mut events = Vec::new();
    while let Ok(n) = rx.try_recv() {
        let data: Value = serde_json::from_str(&n.data).unwrap_or(Value::Null);
        events.push((n.event.as_str().to_string(), data));
    }
    let tags: Vec<&str> = events.iter().map(|(t, _)| t.as_str()).collect();
    assert!(
        events
            .iter()
            .any(|(t, d)| t == "material" && d["material_id"] == em),
        "{tags:?}"
    );
    assert!(
        events
            .iter()
            .any(|(t, d)| t == "einheit" && d["einheit_id"] == staffel),
        "{tags:?}"
    );
    assert_eq!(
        tags.iter().filter(|t| **t == "nachforderung").count(),
        1,
        "{tags:?}"
    );

    // Ohne Bezug kein `nachforderung`.
    let mut rx = live.abonniere(einsatz);
    let (s, _) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        r#"{"adhoc":{"bezeichnung":"Decke"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let mut tags = Vec::new();
    while let Ok(n) = rx.try_recv() {
        tags.push(n.event.as_str().to_string());
    }
    assert!(!tags.iter().any(|t| t == "nachforderung"), "{tags:?}");
}

fn tags(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::LiveNachricht>,
) -> Vec<String> {
    let mut tags = Vec::new();
    while let Ok(n) = rx.try_recv() {
        tags.push(n.event.as_str().to_string());
    }
    tags
}

/// Spec `nachforderung-material`, „Bezug über den Lebenszyklus des Postens“ (design.md D7/D9):
/// Aufteilen gibt den Bezug an die neue Zeile weiter; Aufteilen, Stornieren und Reaktivieren eines
/// verknüpften Postens melden `nachforderung`, an einem Posten ohne Bezug nicht.
#[tokio::test]
async fn lebenszyklus_eines_verknuepften_postens() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Wolldecke",
        "50 Wolldecken",
        50,
        "eingetroffen",
    )
    .await;
    let (s, json) =
        disponieren_roh(&app, &admin, einsatz, &uebernahme("Wolldecke", 50, nid, "")).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();

    let mut rx = live.abonniere(einsatz);
    let (s, json) = aufteilen(&app, &admin, einsatz, em, r#"{"menge":20}"#).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let teil = json[1]["id"].as_i64().unwrap();
    assert_eq!(json[1]["nachforderung_id"], nid);
    assert_eq!(json[0]["nachforderung_id"], nid);
    assert!(tags(&mut rx).iter().any(|t| t == "nachforderung"));
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em, teil]
    );

    let mut rx = live.abonniere(einsatz);
    assert_eq!(
        aktion(&app, &admin, einsatz, teil, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    assert!(tags(&mut rx).iter().any(|t| t == "nachforderung"));
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em]
    );

    let mut rx = live.abonniere(einsatz);
    let (s, json) = aktion(&app, &admin, einsatz, teil, "reactivate").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        json["nachforderung_id"], nid,
        "der Bezug bleibt über den Storno"
    );
    assert!(tags(&mut rx).iter().any(|t| t == "nachforderung"));
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em, teil]
    );

    // Ohne Bezug: dieselben Wege, kein `nachforderung`.
    let ohne = adhoc_disponieren(&app, &admin, einsatz, "Feldbetten", 10).await;
    let mut rx = live.abonniere(einsatz);
    let (s, json) = aufteilen(&app, &admin, einsatz, ohne, r#"{"menge":4}"#).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let ohne_teil = json[1]["id"].as_i64().unwrap();
    assert!(json[1].get("nachforderung_id").is_none());
    aktion(&app, &admin, einsatz, ohne_teil, "annul").await;
    aktion(&app, &admin, einsatz, ohne_teil, "reactivate").await;
    let t = tags(&mut rx);
    assert!(!t.iter().any(|t| t == "nachforderung"), "{t:?}");
}

/// design.md D9: PATCH setzt den Bezug nicht, ein mitgeschicktes `nachforderung_id` bleibt ohne
/// Wirkung (nachträgliches Verknüpfen ist eine Folgeaufgabe).
#[tokio::test]
async fn patch_aendert_den_bezug_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let erste = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "Pumpe 1",
        1,
        "eingetroffen",
    )
    .await;
    let zweite = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "Pumpe 2",
        1,
        "eingetroffen",
    )
    .await;
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, erste, ""),
    )
    .await;
    let em = json["id"].as_i64().unwrap();
    let ohne = adhoc_disponieren(&app, &admin, einsatz, "Decke", 1).await;

    for (posten, bezug) in [(em, Some(erste)), (ohne, None)] {
        let (s, json) = material_patch(
            &app,
            &admin,
            einsatz,
            posten,
            &format!(r#"{{"nachforderung_id":{zweite},"bemerkung":"Keller"}}"#),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{json}");
        assert_eq!(json["bemerkung"], "Keller");
        assert_eq!(json["nachforderung_id"].as_i64(), bezug);
    }
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, zweite).await).is_empty());
}

/// Spec `nachforderung-material`, „Eingetroffenes Material übernehmen“ (design.md D1): der Bezug
/// geht auch mit Stamm-Material; die Art kommt aus dem Stamm.
#[tokio::test]
async fn stamm_material_aus_nachforderung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let stamm = stamm_anlegen(&app, &admin, "Stromerzeuger", "geraet").await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Stromerzeuger",
        "Strom für die Betreuungsstelle",
        1,
        "eingetroffen",
    )
    .await;
    let system_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &format!(r#"{{"material_id":{stamm},"nachforderung_id":{nid}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();
    assert_eq!(json["material_id"], stamm);
    assert_eq!(json["nachforderung_id"], nid);
    assert_eq!(json["art"], "geraet");
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em]
    );
    assert_eq!(
        neue_etb(&app, &admin, einsatz, system_vorher).await,
        [
            "Material «Stromerzeuger» (×1) disponiert, aus Nachforderung «Strom für die \
          Betreuungsstelle»"
        ]
    );
}

/// design.md D9 (Nachtrag Review): Reaktivieren eines stornierten, verknüpften Postens ist eine
/// Übernahme und verlangt eine eingetroffene Nachforderung. Wurde sie nach dem Storno auf
/// „Unterwegs“ zurückgenommen, ist es 422, und sie bleibt ohne zählenden Posten. Ist sie
/// eingetroffen, gelingt es auch neben einem schon vorhandenen Posten (bewusstes Rückgängig, kein
/// 409).
#[tokio::test]
async fn reaktivieren_verlangt_eine_eingetroffene_nachforderung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "Pumpe Keller",
        2,
        "eingetroffen",
    )
    .await;
    let (_, json) =
        disponieren_roh(&app, &admin, einsatz, &uebernahme("Tauchpumpe", 1, nid, "")).await;
    let erste = json["id"].as_i64().unwrap();
    assert_eq!(
        aktion(&app, &admin, einsatz, erste, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    let (s, json) = nachforderung_status(&app, &admin, einsatz, nid, "unterwegs").await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let (s, json) = aktion(&app, &admin, einsatz, erste, "reactivate").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["error"],
        "Material wird erst nach dem Eintreffen übernommen"
    );
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert_eq!(posten_count(&app, &admin, einsatz).await, 0);
    let n = load_nachforderung(&app, &admin, einsatz, nid).await;
    assert_eq!(n["status"], "unterwegs");
    assert!(material_ids(&n).is_empty());

    // Wieder eingetroffen, ein zweiter Posten übernommen: das Reaktivieren des ersten scheitert
    // nicht an 409.
    let (s, _) = nachforderung_status(&app, &admin, einsatz, nid, "eingetroffen").await;
    assert_eq!(s, StatusCode::OK);
    let (_, json) =
        disponieren_roh(&app, &admin, einsatz, &uebernahme("Tauchpumpe", 1, nid, "")).await;
    let zweite = json["id"].as_i64().unwrap();
    let (s, json) = aktion(&app, &admin, einsatz, erste, "reactivate").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![erste, zweite]
    );
}

/// Spec `material-modell`, „Ein Stamm-Gerät mit Bestandsnummer steht höchstens einmal aktiv im
/// Einsatz“ (LLH-1256): die zweite aktive Disposition desselben Stücks ist 409 mit Grund und
/// schreibt nichts; nach dem Herausnehmen geht es wieder. Das Wiederaufnehmen der alten Zeile
/// neben einer aktiven ist ebenso 409. Ein Gerät ohne Bestandsnummer und Verbrauchsgut bleiben
/// mehrfach disponierbar.
#[tokio::test]
async fn stamm_geraet_mit_bestandsnummer_nur_einmal_aktiv() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        "/api/material",
        &admin,
        Some(r#"{"bezeichnung":"Stromerzeuger 5 kVA","bestandsnummer":"SE-1","art":"geraet"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let stueck = json["id"].as_i64().unwrap();
    let pfad = format!("/api/incidents/{einsatz}/material");
    let body = format!(r#"{{"material_id":{stueck}}}"#);

    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let erste = json["id"].as_i64().unwrap();
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Das Gerät «Stromerzeuger 5 kVA» (SE-1) ist in diesem Einsatz schon disponiert; \
         erst aus dem Einsatz nehmen"
    );
    let (_, liste) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(liste.as_array().unwrap().len(), 1, "zweite Zeile angelegt");
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb_vorher);

    // Herausgenommen: das Stück lässt sich wieder disponieren.
    let (s, _) = aktion(&app, &admin, einsatz, erste, "stand-down").await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "nach dem Herausnehmen: {json}");

    // Die alte Zeile neben der neuen wieder aufnehmen: dasselbe Stück, also 409.
    let (s, json) = aktion(&app, &admin, einsatz, erste, "reactivate").await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert!(
        json["error"]
            .as_str()
            .unwrap()
            .contains("ist in diesem Einsatz schon disponiert"),
        "{json}"
    );

    // Ohne Bestandsnummer ist ein Gerät kein bestimmtes Stück: mehrfach erlaubt.
    let ohne = stamm_anlegen(&app, &admin, "Trage", "geraet").await;
    let body = format!(r#"{{"material_id":{ohne}}}"#);
    for _ in 0..2 {
        let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::CREATED, "Gerät ohne Bestandsnummer: {json}");
    }
}

/// LLH-2371: der Materialstamm macht ein Material, das im laufenden Einsatz zweimal oder mit Menge
/// über 1 steht, nicht nachträglich zum Gerät mit Bestandsnummer; 409 mit Grund, der Stamm bleibt.
#[tokio::test]
async fn stamm_macht_disponiertes_material_nicht_zum_doppelten_stueck() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let pfad = format!("/api/incidents/{einsatz}/material");

    let trage = stamm_anlegen(&app, &admin, "Trage", "geraet").await;
    let body = format!(r#"{{"material_id":{trage}}}"#);
    for _ in 0..2 {
        let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::CREATED, "{json}");
    }
    let stamm = format!("/api/material/{trage}");
    let (s, json) = anfrage(
        &app,
        "PATCH",
        &stamm,
        &admin,
        Some(r#"{"bestandsnummer":"T-1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Das Gerät «Trage» steht im Einsatz «Lage» zweimal; erst eine Zeile aus dem Einsatz nehmen"
    );
    let (_, json) = anfrage(&app, "GET", "/api/material", &admin, None).await;
    let t = json
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == trage)
        .unwrap();
    assert_eq!(t["bestandsnummer"], Value::Null, "Stamm unverändert");

    let decke = stamm_anlegen(&app, &admin, "Decke", "verbrauchsgut").await;
    let body = format!(r#"{{"material_id":{decke},"menge":5}}"#);
    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let stamm = format!("/api/material/{decke}");
    let rumpf = r#"{"art":"geraet","bestandsnummer":"D-1"}"#;
    let (s, json) = anfrage(&app, "PATCH", &stamm, &admin, Some(rumpf)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Das Gerät «Decke» steht im Einsatz «Lage» mit Menge 5; erst eine Zeile aus dem Einsatz \
         nehmen oder die Menge auf 1 setzen"
    );
}

/// LLH-1398: ein Stamm-Gerät mit Bestandsnummer wird über den Einsatz nicht zum Verbrauchsgut
/// (422, ohne ETB); so lässt es sich auch nicht aufteilen und steht nie zweimal aktiv im Einsatz.
#[tokio::test]
async fn stamm_geraet_mit_bestandsnummer_bleibt_geraet() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        "/api/material",
        &admin,
        Some(r#"{"bezeichnung":"Stromerzeuger 5 kVA","bestandsnummer":"SE-1","art":"geraet"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let stueck = json["id"].as_i64().unwrap();
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&format!(r#"{{"material_id":{stueck}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let em = json["id"].as_i64().unwrap();
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"art":"verbrauchsgut","menge":2}"#,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["error"],
        "Das Gerät «Stromerzeuger 5 kVA» (SE-1) ist ein bestimmtes Stück und bleibt Gerät"
    );
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(zeile["art"], "geraet");
    assert_eq!(zeile["menge"], 1);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, etb_vorher);

    let (s, json) = aufteilen(&app, &admin, einsatz, em, r#"{"menge":1}"#).await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Gerät je Stück: {json}"
    );
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 1);
}

// ── Vorhandenen Posten mit einer Nachforderung verknüpfen (LLH-1259) ─────────────────────

/// `POST …/material/{em}/resource-request` mit rohem Body.
async fn verknuepfen_roh(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/resource-request"),
        cookie,
        Some(body),
    )
    .await
}

async fn verknuepfen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    nid: i64,
) -> (StatusCode, Value) {
    verknuepfen_roh(
        app,
        cookie,
        einsatz,
        em,
        &format!(r#"{{"nachforderung_id":{nid}}}"#),
    )
    .await
}

/// LLH-1259 D3/D4: ein von Hand erfasster Posten bekommt den Bezug; genau ein ETB-Eintrag nennt
/// Posten und Nachforderung, die Nachforderung zählt ihn und lässt sich nicht mehr zurücknehmen.
/// Der Posten selbst bleibt, wie er war (Menge, Ort, Status).
#[tokio::test]
async fn verknuepfen_setzt_bezug_schreibt_einen_etb_eintrag_und_sperrt_die_ruecknahme() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Feldbetten", 20).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Feldbetten",
        "20 Feldbetten für die Notunterkunft",
        20,
        "eingetroffen",
    )
    .await;
    let vorher = material_zeile(&app, &admin, einsatz, em).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let system_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["id"], em);
    assert_eq!(json["nachforderung_id"], nid);
    let nachher = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(nachher["nachforderung_id"], nid);
    for feld in ["menge", "status", "art", "bezeichnung", "einheit_id"] {
        assert_eq!(nachher[feld], vorher[feld], "{feld} unverändert");
    }

    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher + 1);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, system_vorher).await,
        [
            "Material «Feldbetten» (×20) mit Nachforderung «20 Feldbetten für die Notunterkunft» \
          verknüpft"
        ]
    );
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em]
    );
    let (s, json) = nachforderung_status(&app, &admin, einsatz, nid, "unterwegs").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        json["error"],
        "Aus der Nachforderung ist Material übernommen"
    );
}

/// LLH-1259 D2, Feldprüfung: fehlende oder kaputte Kennung und ein `ergaenzen`, das kein
/// Wahrheitswert ist, sind 400, vor jedem Lesen; nichts wird geschrieben.
#[tokio::test]
async fn verknuepfen_ohne_gueltige_felder_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let nid = nachforderung_bis(&app, &admin, einsatz, "Trage", "Trage", 1, "eingetroffen").await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    for body in [
        "{}".to_string(),
        r#"{"nachforderung_id":null}"#.to_string(),
        r#"{"nachforderung_id":"vier"}"#.to_string(),
        format!(r#"{{"nachforderung_id":{nid},"ergaenzen":"ja"}}"#),
    ] {
        let (s, json) = verknuepfen_roh(&app, &admin, einsatz, em, &body).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {json}");
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await).is_empty());
}

/// LLH-1259 D2, Freigabe: wer Material schreiben darf, die Nachforderungen aber nicht sieht,
/// bekommt 403, gleich ob es die Nachforderung gibt (sonst verriete 404 gegen 200 ihre Existenz).
#[tokio::test]
async fn verknuepfen_ohne_freigabe_der_nachforderungen_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let nid = nachforderung_bis(&app, &admin, einsatz, "Trage", "Trage", 1, "eingetroffen").await;
    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/nachforderungen"),
        &admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    for n in [nid, 999_999] {
        let (s, json) = verknuepfen(&app, &frieda, einsatz, em, n).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{n}: {json}");
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await).is_empty());
}

/// LLH-1259 D2, Posten: ein unbekannter oder fremder Posten ist 404, ein stornierter oder aus dem
/// Einsatz genommener 409 (Lebenszyklus), ein Posten mit Bezug 409 (er wird nicht umgehängt).
#[tokio::test]
async fn verknuepfen_prueft_den_posten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Feldbetten",
        "Feldbetten",
        20,
        "eingetroffen",
    )
    .await;
    let andere_nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "Tauchpumpe",
        1,
        "eingetroffen",
    )
    .await;
    let fremd = adhoc_disponieren(&app, &admin, anderer, "Trage", 1).await;
    let storniert = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    assert_eq!(
        aktion(&app, &admin, einsatz, storniert, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    let entlassen = adhoc_disponieren(&app, &admin, einsatz, "Decke", 1).await;
    assert_eq!(
        aktion(&app, &admin, einsatz, entlassen, "stand-down")
            .await
            .0,
        StatusCode::OK
    );
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Tauchpumpe", 1, andere_nid, ""),
    )
    .await;
    let mit_bezug = json["id"].as_i64().unwrap();
    let etb_vorher = etb_count(&app, &admin, einsatz).await;

    for (em, erwartet, grund) in [
        (999_999, StatusCode::NOT_FOUND, None),
        (fremd, StatusCode::NOT_FOUND, None),
        (
            storniert,
            StatusCode::CONFLICT,
            Some("Das Material ist storniert; erst erneut disponieren"),
        ),
        (
            entlassen,
            StatusCode::CONFLICT,
            Some("Das Material ist aus dem Einsatz genommen; erst erneut disponieren"),
        ),
        (
            mit_bezug,
            StatusCode::CONFLICT,
            Some("«Tauchpumpe» ist schon aus einer Nachforderung übernommen"),
        ),
    ] {
        let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
        assert_eq!(s, erwartet, "{em}: {json}");
        if let Some(grund) = grund {
            assert_eq!(json["error"], grund, "{em}");
        }
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await).is_empty());
    assert_eq!(
        material_zeile(&app, &admin, einsatz, mit_bezug).await["nachforderung_id"],
        andere_nid
    );
}

/// LLH-1259 D2, Nachforderung — dieselben Prüfungen wie die Übernahme: fremd oder unbekannt 404,
/// nicht eingetroffen 422.
#[tokio::test]
async fn verknuepfen_prueft_die_nachforderung_wie_die_uebernahme() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Sandsäcke", 500).await;
    let unterwegs = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Sandsäcke",
        "Deich",
        500,
        "unterwegs",
    )
    .await;
    let fremd = nachforderung_bis(
        &app,
        &admin,
        anderer,
        "Sandsäcke",
        "fremd",
        500,
        "eingetroffen",
    )
    .await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    for (nid, erwartet, grund) in [
        (fremd, StatusCode::NOT_FOUND, None),
        (999_999, StatusCode::NOT_FOUND, None),
        (
            unterwegs,
            StatusCode::UNPROCESSABLE_ENTITY,
            Some("Material wird erst nach dem Eintreffen übernommen"),
        ),
    ] {
        let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
        assert_eq!(s, erwartet, "{nid}: {json}");
        if let Some(grund) = grund {
            assert_eq!(json["error"], grund, "{nid}");
        }
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert!(material_zeile(&app, &admin, einsatz, em).await["nachforderung_id"].is_null());
}

/// LLH-1259 D2, „Weitere Posten nur bewusst“: trägt die Nachforderung schon einen Posten, ist
/// das Verknüpfen ohne `ergaenzen` 409 und schreibt nichts; mit `ergaenzen` zählt sie beide.
#[tokio::test]
async fn verknuepfen_mit_vorhandenem_posten_braucht_ergaenzen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Sandsäcke",
        "2 000 Sandsäcke",
        2000,
        "eingetroffen",
    )
    .await;
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Sandsäcke", 1200, nid, ""),
    )
    .await;
    let erste = json["id"].as_i64().unwrap();
    let em = adhoc_disponieren(&app, &admin, einsatz, "Sandsäcke", 800).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;

    let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Aus dieser Nachforderung ist schon Material übernommen"
    );
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);

    let (s, json) = verknuepfen_roh(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"nachforderung_id":{nid},"ergaenzen":true}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher + 1);
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![erste, em]
    );
}

// ── Fehlzuordnung lösen (LLH-1403) ───────────────────────────────────────────────────────

/// `DELETE …/material/{em}/resource-request`.
async fn loesen(app: &axum::Router, cookie: &str, einsatz: i64, em: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/material/{em}/resource-request"),
        cookie,
        None,
    )
    .await
}

/// LLH-1403 D2/D6, Spec `nachforderung-material`, „Fehlzuordnung lösen“: der Bezug geht, der Posten
/// bleibt, wie er war; genau ein ETB-Eintrag nennt Posten und Nachforderung. Danach zählt die
/// Nachforderung ihn nicht mehr, und „Eingetroffen“ lässt sich zurücknehmen.
#[tokio::test]
async fn loesen_nimmt_den_bezug_schreibt_einen_etb_eintrag_und_gibt_die_ruecknahme_frei() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Tauchpumpe THW", 1).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{a}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Tauchpumpe",
        "3 Tauchpumpen für Keller Hauptstraße",
        3,
        "eingetroffen",
    )
    .await;
    let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let vorher = material_zeile(&app, &admin, einsatz, em).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    let system_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, json) = loesen(&app, &admin, einsatz, em).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["id"], em);
    assert!(json["nachforderung_id"].is_null(), "{json}");
    let nachher = material_zeile(&app, &admin, einsatz, em).await;
    assert!(nachher["nachforderung_id"].is_null());
    for feld in ["menge", "status", "art", "bezeichnung", "einheit_id"] {
        assert_eq!(nachher[feld], vorher[feld], "{feld} unverändert");
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher + 1);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, system_vorher).await,
        ["Material «Tauchpumpe THW» (×1) von Nachforderung «3 Tauchpumpen für Keller Hauptstraße» \
          gelöst"]
    );
    assert!(material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await).is_empty());
    let (s, json) = nachforderung_status(&app, &admin, einsatz, nid, "unterwegs").await;
    assert_eq!(s, StatusCode::OK, "{json}");
}

/// LLH-1403 D2, Freigabe: wer Material schreiben darf, die Nachforderungen aber nicht sieht,
/// bekommt 403, auch an einem Posten ohne Bezug (sonst verriete 422 gegen 200 den Bezug); nichts
/// wird geschrieben.
#[tokio::test]
async fn loesen_ohne_freigabe_der_nachforderungen_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(&app, &admin, einsatz, "Trage", "Trage", 1, "eingetroffen").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let ohne_bezug = adhoc_disponieren(&app, &admin, einsatz, "Decke", 1).await;
    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/nachforderungen"),
        &admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let etb_vorher = etb_count(&app, &admin, einsatz).await;
    for posten in [em, ohne_bezug, 999_999] {
        let (s, json) = loesen(&app, &frieda, einsatz, posten).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{posten}: {json}");
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["nachforderung_id"],
        nid
    );
}

/// LLH-1403 D2/D3, Posten: unbekannt oder fremd 404 (auch mit Bezug in seinem eigenen Einsatz),
/// storniert oder aus dem Einsatz genommen 409, ohne Bezug 422. Nichts wird geschrieben, ein
/// beendeter Posten behält seinen Bezug.
#[tokio::test]
async fn loesen_prueft_den_posten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(&app, &admin, einsatz, "Trage", "Trage", 5, "eingetroffen").await;
    let fremde_nid =
        nachforderung_bis(&app, &admin, anderer, "Trage", "fremd", 1, "eingetroffen").await;
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        anderer,
        &uebernahme("Trage", 1, fremde_nid, ""),
    )
    .await;
    let fremd = json["id"].as_i64().unwrap();
    let (_, json) = disponieren_roh(&app, &admin, einsatz, &uebernahme("Trage", 1, nid, "")).await;
    let storniert = json["id"].as_i64().unwrap();
    assert_eq!(
        aktion(&app, &admin, einsatz, storniert, "annul").await.0,
        StatusCode::NO_CONTENT
    );
    let (_, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        &uebernahme("Trage", 1, nid, r#","ergaenzen":true"#),
    )
    .await;
    let entlassen = json["id"].as_i64().unwrap();
    assert_eq!(
        aktion(&app, &admin, einsatz, entlassen, "stand-down")
            .await
            .0,
        StatusCode::OK
    );
    let ohne_bezug = adhoc_disponieren(&app, &admin, einsatz, "Decke", 1).await;
    let etb_vorher = etb_count(&app, &admin, einsatz).await;

    for (em, erwartet, grund) in [
        (999_999, StatusCode::NOT_FOUND, None),
        (fremd, StatusCode::NOT_FOUND, None),
        (
            storniert,
            StatusCode::CONFLICT,
            Some("Das Material ist storniert; erst erneut disponieren"),
        ),
        (
            entlassen,
            StatusCode::CONFLICT,
            Some("Das Material ist aus dem Einsatz genommen; erst erneut disponieren"),
        ),
        (
            ohne_bezug,
            StatusCode::UNPROCESSABLE_ENTITY,
            Some("Der Posten verweist auf keine Nachforderung"),
        ),
    ] {
        let (s, json) = loesen(&app, &admin, einsatz, em).await;
        assert_eq!(s, erwartet, "{em}: {json}");
        if let Some(grund) = grund {
            assert_eq!(json["error"], grund, "{em}");
        }
    }
    assert_eq!(etb_count(&app, &admin, einsatz).await, etb_vorher);
    let (_, entlassene) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/material?entlassene=1"),
        &admin,
        None,
    )
    .await;
    let zeile = entlassene
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == entlassen)
        .expect("herausgenommener Posten");
    assert_eq!(zeile["nachforderung_id"], nid);
}

/// LLH-1403 D5: Rückgängig ist das Verknüpfen mit `ergaenzen`; danach zählt die Nachforderung den
/// Posten wieder.
#[tokio::test]
async fn nach_dem_loesen_verknuepft_rueckgaengig_wieder() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Sandsäcke",
        "Deich",
        500,
        "eingetroffen",
    )
    .await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Sandsäcke", 500).await;
    assert_eq!(
        verknuepfen(&app, &admin, einsatz, em, nid).await.0,
        StatusCode::OK
    );
    assert_eq!(loesen(&app, &admin, einsatz, em).await.0, StatusCode::OK);
    let (s, json) = verknuepfen_roh(
        &app,
        &admin,
        einsatz,
        em,
        &format!(r#"{{"nachforderung_id":{nid},"ergaenzen":true}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(
        material_ids(&load_nachforderung(&app, &admin, einsatz, nid).await),
        vec![em]
    );
}

/// Spec `material-modell`, „Ein Schreibweg für den Ort“, Scenario „Frühere Einheiten-Route“
/// (LLH-1253): `PUT`/`DELETE …/units/{eid}/material/{em}` gibt es nicht mehr. Beide sind 404,
/// der Posten bleibt, wo er war, und kein ETB-Eintrag entsteht.
#[tokio::test]
async fn fruehere_einheiten_materialroute_ist_404_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let ohne_ort = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 3).await;
    let an_a = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let (s, json) = material_patch(
        &app,
        &admin,
        einsatz,
        an_a,
        &format!(r#"{{"einheit_id":{a}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    let anzahl = system_etb_anzahl(&app, &admin, einsatz).await;

    for (methode, em) in [("PUT", ohne_ort), ("DELETE", an_a)] {
        let (s, _) = anfrage(
            &app,
            methode,
            &format!("/api/incidents/{einsatz}/units/{a}/material/{em}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{methode}");
    }
    assert!(material_zeile(&app, &admin, einsatz, ohne_ort).await["einheit_id"].is_null());
    assert_eq!(
        material_zeile(&app, &admin, einsatz, an_a).await["einheit_id"],
        a
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, anzahl);
}

/// Spec `material-modell`, „Ein Schreibweg für den Ort“, Scenario „Einheiten-Recht ohne Freigabe
/// Material“ (LLH-1253): ist das Modul Material ausgeblendet, kommt eine Person mit Schreibrecht
/// im Einsatz auf keinem Weg an den Ort eines Postens, auch nicht über die Einheit.
#[tokio::test]
async fn ohne_freigabe_material_setzt_kein_weg_den_ort() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let a = einheit_bilden(&app, &admin, einsatz, "Staffel A").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 3).await;
    let frieda_id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, frieda_id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, json) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/material"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let (s, json) = material_patch(
        &app,
        &frieda,
        einsatz,
        em,
        &format!(r#"{{"einheit_id":{a}}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Material-Disposition: {json}");
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{a}/material/{em}"),
        &frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "frühere Einheiten-Route");
    assert!(material_zeile(&app, &admin, einsatz, em).await["einheit_id"].is_null());
}

/// LLH-1924 (Spec `material-am-ort`, „Lösen rückgängig machen“): das Rückgängig nach dem Lösen
/// schickt `?nur_wenn_frei=1`. Liegt der Posten inzwischen an einem anderen Ort, antwortet der
/// Server 409 und nennt ihn, statt ihn dort still wegzunehmen; am Zielort selbst und ohne Ort geht
/// es. Ohne den Parameter bleibt das bewusste Umsetzen.
#[tokio::test]
async fn ort_zuruecknehmen_nur_wenn_frei() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let turnhalle = create_uhs(&app, &admin, einsatz, "Turnhalle").await;
    let zelt = create_uhs(&app, &admin, einsatz, "Zelt Nord").await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let pfad = |q: &str| format!("/api/incidents/{einsatz}/material/{em}{q}");
    let an = |uhs: i64| format!(r#"{{"uhs_id":{uhs}}}"#);

    // Ohne Ort: das Rückgängig gelingt.
    let (s, j) = anfrage(
        &app,
        "PATCH",
        &pfad("?nur_wenn_frei=1"),
        &admin,
        Some(&an(turnhalle)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    // Schon am Ziel: idempotent.
    let (s, j) = anfrage(
        &app,
        "PATCH",
        &pfad("?nur_wenn_frei=1"),
        &admin,
        Some(&an(turnhalle)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");

    // Gelöst und inzwischen an der UHS Zelt Nord: das Rückgängig scheitert und nennt sie.
    let (s, j) = material_patch(&app, &admin, einsatz, em, r#"{"uhs_id":null}"#).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = material_patch(&app, &admin, einsatz, em, &an(zelt)).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, j) = anfrage(
        &app,
        "PATCH",
        &pfad("?nur_wenn_frei=1"),
        &admin,
        Some(&an(turnhalle)),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["error"], "«Trage» liegt inzwischen bei UHS «Zelt Nord»");
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["uhs_id"],
        zelt,
        "bleibt im Zelt"
    );
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        etb_vorher,
        "nichts geschrieben"
    );

    // Ohne den Parameter: bewusstes Umsetzen wie bisher.
    let (s, j) = anfrage(&app, "PATCH", &pfad(""), &admin, Some(&an(turnhalle))).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["uhs_id"], turnhalle);

    // Ein ungültiger Wert ist 400.
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &pfad("?nur_wenn_frei=vielleicht"),
        &admin,
        Some(&an(zelt)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

// ---------- Feld-CAS an der Disposition (LLH-1945) ----------

fn ort_leer() -> Value {
    serde_json::json!({"einheit_id": null, "einsatz_fahrzeug_id": null, "uhs_id": null, "br_id": null})
}

/// Der Status am Ort der Handlung: Mit `erwartet.status` gilt der Wechsel nur gegen den gesehenen.
#[tokio::test]
async fn status_mit_ueberholtem_altwert_ist_409_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    let gegen = |neu: &str, gesehen: &str| {
        serde_json::json!({"status": neu, "erwartet": {"status": gesehen}}).to_string()
    };
    let body = gegen("im_einsatz", "einsatzbereit");
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body).await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    let body = gegen("defekt", "einsatzbereit");
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j:?}");
    assert_eq!(j["grund"], "veraltet", "{j:?}");
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["status"],
        "im_einsatz"
    );
    // Ein Altwert ohne Änderung derselben Angabe ist ein Fehler des Aufrufers.
    let body = r#"{"bemerkung":"Tor 3","erwartet":{"status":"im_einsatz"}}"#;
    let (s, _) = material_patch(&app, &admin, einsatz, em, body).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn bemerkung_mit_ueberholtem_altwert_ist_409_und_schreibt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    material_patch(&app, &admin, einsatz, em, r#"{"bemerkung":"Tor 3"}"#).await;
    material_patch(&app, &admin, einsatz, em, r#"{"bemerkung":"Tor 5"}"#).await;
    let (s, j) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bemerkung":"Halle 2","erwartet":{"bemerkung":"Tor 3"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j:?}");
    assert_eq!(j["grund"], "veraltet", "{j:?}");
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["bemerkung"],
        "Tor 5"
    );
    // Eine Ad-hoc-Angabe ebenso; der richtige Altwert schreibt.
    let (s, j) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"kategorie":"Betreuung","erwartet":{"kategorie":"Sanität"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j:?}");
    let (s, j) = material_patch(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"bemerkung":null,"kategorie":"Betreuung","erwartet":{"bemerkung":"Tor 5","kategorie":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    assert_eq!(j["kategorie"], "Betreuung");
}

#[tokio::test]
async fn ort_vergleicht_alle_vier_spalten_gemeinsam() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    // Die Liste öffnet den Ort an der Einheit; inzwischen kommt der Posten an die UHS.
    let einheit = in_einheit(&app, &admin, einsatz, em).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    let mut alt = ort_leer();
    alt["einheit_id"] = einheit.into();
    let (s, _) = material_patch(&app, &admin, einsatz, em, &format!(r#"{{"uhs_id":{uhs}}}"#)).await;
    assert_eq!(s, StatusCode::OK);

    // Lösen von der Einheit mit dem Ort beim Öffnen: überholt, der Posten bleibt an der UHS.
    let body = serde_json::json!({"einheit_id": null, "erwartet": {"ort": alt}});
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body.to_string()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j:?}");
    assert_eq!(j["grund"], "veraltet", "{j:?}");
    let zeile = material_zeile(&app, &admin, einsatz, em).await;
    assert_eq!(zeile["uhs_id"], uhs, "{zeile:?}");

    // Mit dem aktuellen Ort geht der Wechsel an die Einheit.
    let mut alt = ort_leer();
    alt["uhs_id"] = uhs.into();
    let body = serde_json::json!({"einheit_id": einheit, "erwartet": {"ort": alt}});
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body.to_string()).await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    assert_eq!(j["einheit_id"], einheit);
    assert!(j["uhs_id"].is_null());
}

#[tokio::test]
async fn andere_angabe_des_postens_dazwischen_speichert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    let uhs = create_uhs(&app, &admin, einsatz, "UHS 1").await;
    // Ein anderer setzt die Bemerkung, dann geht der Ort mit dem Stand beim Öffnen (ohne Ort).
    material_patch(&app, &admin, einsatz, em, r#"{"bemerkung":"Tor 3"}"#).await;
    let body = serde_json::json!({"uhs_id": uhs, "erwartet": {"ort": ort_leer()}});
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body.to_string()).await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    assert_eq!(j["uhs_id"], uhs);
    assert_eq!(j["bemerkung"], "Tor 3");
}

#[tokio::test]
async fn ort_altwert_ohne_ortswechsel_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 20).await;
    let body = serde_json::json!({"bemerkung": "Tor 3", "erwartet": {"ort": ort_leer()}});
    let (s, j) = material_patch(&app, &admin, einsatz, em, &body.to_string()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j:?}");
    assert!(material_zeile(&app, &admin, einsatz, em).await["bemerkung"].is_null());
}

/// LLH-1976: Jeder System-Eintrag des Materialmoduls geht nach dem Commit als Ereignis `etb`
/// hinaus; `material` frischt das Einsatztagebuch nicht auf.
#[tokio::test]
async fn material_etb_eintraege_gehen_live_hinaus() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nid = nachforderung_bis(
        &app,
        &admin,
        einsatz,
        "Feldbetten",
        "20 Feldbetten",
        20,
        "eingetroffen",
    )
    .await;
    let mut etb = EtbLive::neu(&app, &admin, einsatz, &live).await;

    let em = adhoc_disponieren(&app, &admin, einsatz, "Feldbetten", 20).await;
    etb.pruefe(&app, &admin, einsatz, "disponieren").await;
    let (s, json) = material_patch(&app, &admin, einsatz, em, r#"{"menge":30}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "aendern").await;
    let (s, json) = aufteilen(&app, &admin, einsatz, em, r#"{"menge":10}"#).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    etb.pruefe(&app, &admin, einsatz, "aufteilen").await;
    let (s, json) = verknuepfen(&app, &admin, einsatz, em, nid).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "verknuepfen").await;
    let (s, json) = loesen(&app, &admin, einsatz, em).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "loesen").await;
    let (s, json) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "entlassen").await;
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down/undo"),
        &admin,
        Some(&json["vorzustand"].to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "zuruecknehmen").await;
    let (s, json) = aktion(&app, &admin, einsatz, em, "stand-down").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "erneut entlassen").await;
    let (s, json) = aktion(&app, &admin, einsatz, em, "reactivate").await;
    assert_eq!(s, StatusCode::OK, "{json}");
    etb.pruefe(&app, &admin, einsatz, "reaktivieren").await;
    let frisch = adhoc_disponieren(&app, &admin, einsatz, "Trage", 1).await;
    etb.pruefe(&app, &admin, einsatz, "zweites disponieren")
        .await;
    let (s, json) = aktion(&app, &admin, einsatz, frisch, "annul").await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{json}");
    etb.pruefe(&app, &admin, einsatz, "stornieren").await;
}

// ---------- Bewegungen (LLH-2535) ----------

async fn bewegung(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    em: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/movements"),
        cookie,
        Some(body),
    )
    .await
}

/// LLH-2535: Entnehmen rechnet relativ zum Stand beim Server und schreibt den ETB-Eintrag wie der
/// PATCH; Zurücklegen senkt die Ausgabe.
#[tokio::test]
async fn bewegung_rechnet_relativ_und_schreibt_den_rest_ins_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Rettungsdecke", 50).await;
    let (s, _) = material_patch(&app, &admin, einsatz, em, r#"{"ausgegeben":12}"#).await;
    assert_eq!(s, StatusCode::OK);

    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, json) = bewegung(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"kind":"issue","quantity":3,"client_id":"a-1"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json["movement"]["kind"], "issue");
    assert_eq!(json["movement"]["quantity"], 3);
    assert_eq!(json["movement"]["issued_before"], 12);
    assert_eq!(json["movement"]["issued_after"], 15);
    assert_eq!(json["movement"]["client_id"], "a-1");
    assert_eq!(json["material"]["ausgegeben"], 15);
    assert_eq!(
        neue_etb(&app, &admin, einsatz, vorher).await,
        ["Material «Rettungsdecke»: Ausgabe 12 → 15 (Rest 35 von 50)"]
    );

    let (s, json) = bewegung(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"kind":"return","quantity":5}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json["material"]["ausgegeben"], 10);
    assert!(json["movement"]["client_id"].is_null());
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["ausgegeben"],
        10
    );
}

/// LLH-2535, Akzeptanzkriterium: zwei Plätze, die beide „0 ausgegeben“ gesehen haben, buchen
/// gleichzeitig; beide Mengen zählen (der absolute PATCH ließ nur die zweite stehen).
#[tokio::test]
async fn zwei_gleichzeitige_entnahmen_addieren_sich() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Sandsack", 200).await;

    let (a, b) = tokio::join!(
        bewegung(
            &app,
            &admin,
            einsatz,
            em,
            r#"{"kind":"issue","quantity":20,"client_id":"platz-a"}"#
        ),
        bewegung(
            &app,
            &admin,
            einsatz,
            em,
            r#"{"kind":"issue","quantity":30,"client_id":"platz-b"}"#
        ),
    );
    assert_eq!(a.0, StatusCode::CREATED, "{}", a.1);
    assert_eq!(b.0, StatusCode::CREATED, "{}", b.1);
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["ausgegeben"],
        50
    );
    // Die Bewegungen bilden eine Kette: die zweite beginnt, wo die erste endet.
    let mut kette = [
        (
            a.1["movement"]["issued_before"].as_i64().unwrap(),
            a.1["movement"]["issued_after"].as_i64().unwrap(),
        ),
        (
            b.1["movement"]["issued_before"].as_i64().unwrap(),
            b.1["movement"]["issued_after"].as_i64().unwrap(),
        ),
    ];
    kette.sort();
    assert_eq!(kette[0].0, 0);
    assert_eq!(kette[0].1, kette[1].0);
    assert_eq!(kette[1].1, 50);
}

/// LLH-2535, Akzeptanzkriterium: dieselbe `client_id` bucht nicht doppelt; der Replay antwortet
/// mit der gespeicherten Bewegung, eine andere Bewegung unter dem Schlüssel ist 422.
#[tokio::test]
async fn wiederholte_client_id_bucht_nicht_doppelt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Rettungsdecke", 50).await;
    let andere = adhoc_disponieren(&app, &admin, einsatz, "Wolldecke", 50).await;
    let body = r#"{"kind":"issue","quantity":4,"client_id":"queue-7","recorded_at":"2020-01-01 10:00:00"}"#;

    let (s, erste) = bewegung(&app, &admin, einsatz, em, body).await;
    assert_eq!(s, StatusCode::CREATED, "{erste}");
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (s, zweite) = bewegung(&app, &admin, einsatz, em, body).await;
    assert_eq!(s, StatusCode::CREATED, "{zweite}");
    assert_eq!(zweite["movement"], erste["movement"]);
    assert_eq!(zweite["material"]["ausgegeben"], 4);
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["ausgegeben"],
        4
    );
    assert_eq!(
        system_etb_anzahl(&app, &admin, einsatz).await,
        vorher,
        "kein zweiter Eintrag"
    );
    assert_eq!(erste["movement"]["recorded_at"], "2020-01-01 10:00:00");

    for (posten, body) in [
        (andere, body),
        (em, r#"{"kind":"issue","quantity":5,"client_id":"queue-7"}"#),
        (
            em,
            r#"{"kind":"return","quantity":4,"client_id":"queue-7"}"#,
        ),
    ] {
        let (s, json) = bewegung(&app, &admin, einsatz, posten, body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {json}");
        assert!(
            json["error"].as_str().unwrap().contains("anderen Bewegung"),
            "{json}"
        );
    }
    assert_eq!(
        material_zeile(&app, &admin, einsatz, andere).await["ausgegeben"],
        0
    );
}

/// LLH-2535: mehr als übrig bzw. mehr zurück als ausgegeben ist 409 mit dem, was geht; ein Gerät
/// 422; falsche Felder 400; nichts davon schreibt.
#[tokio::test]
async fn bewegung_prueft_bestand_art_und_felder() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Rettungsdecke", 10).await;
    let (s, _) = bewegung(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"kind":"issue","quantity":8}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, json) = disponieren_roh(
        &app,
        &admin,
        einsatz,
        r#"{"adhoc":{"bezeichnung":"Trage"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    let geraet = json["id"].as_i64().unwrap();

    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let lang = "x".repeat(65);
    for (posten, body, status, grund) in [
        (
            em,
            r#"{"kind":"issue","quantity":3}"#.to_string(),
            StatusCode::CONFLICT,
            "Nur noch 2 von 10 übrig",
        ),
        (
            em,
            r#"{"kind":"return","quantity":9}"#.to_string(),
            StatusCode::CONFLICT,
            "Nur 8 ausgegeben",
        ),
        (
            geraet,
            r#"{"kind":"issue","quantity":1}"#.to_string(),
            StatusCode::UNPROCESSABLE_ENTITY,
            "nur für Verbrauchsgut",
        ),
        (
            em,
            r#"{"kind":"take","quantity":1}"#.to_string(),
            StatusCode::BAD_REQUEST,
            "Unbekannte Bewegung",
        ),
        (
            em,
            r#"{"kind":"issue","quantity":0}"#.to_string(),
            StatusCode::BAD_REQUEST,
            "mindestens 1",
        ),
        (
            em,
            format!(r#"{{"kind":"issue","quantity":1,"client_id":"{lang}"}}"#),
            StatusCode::BAD_REQUEST,
            "client_id zu lang",
        ),
        (
            em,
            r#"{"kind":"issue","quantity":1,"recorded_at":"2999-01-01 00:00:00"}"#.to_string(),
            StatusCode::BAD_REQUEST,
            "Zukunft",
        ),
        (
            999_999,
            r#"{"kind":"issue","quantity":1}"#.to_string(),
            StatusCode::NOT_FOUND,
            "",
        ),
    ] {
        let (s, json) = bewegung(&app, &admin, einsatz, posten, &body).await;
        assert_eq!(s, status, "{body}: {json}");
        assert!(
            json["error"].as_str().unwrap_or_default().contains(grund),
            "{body}: {json}"
        );
    }
    assert_eq!(
        material_zeile(&app, &admin, einsatz, em).await["ausgegeben"],
        8
    );
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, vorher);
}

/// LLH-2535: an einem herausgenommenen Posten bucht nichts mehr (409), der Replay einer schon
/// gebuchten Bewegung kommt trotzdem zurück.
#[tokio::test]
async fn bewegung_an_beendetem_posten_ist_409_der_replay_bleibt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let em = adhoc_disponieren(&app, &admin, einsatz, "Rettungsdecke", 10).await;
    let body = r#"{"kind":"issue","quantity":2,"client_id":"vor-dem-ende"}"#;
    let (s, _) = bewegung(&app, &admin, einsatz, em, body).await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material/{em}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let (s, json) = bewegung(
        &app,
        &admin,
        einsatz,
        em,
        r#"{"kind":"issue","quantity":1}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    let (s, json) = bewegung(&app, &admin, einsatz, em, body).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_eq!(json["movement"]["issued_after"], 2);
}
