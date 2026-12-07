use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, live_oeffnen, login_cookie,
    person_anlegen, rolle_setzen, setup, setup_mit_pool, sse_anfang_lesen, system_etb_inhalte,
};

// ---------- Domänen-Helfer ----------

async fn schaden_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, body: &Value) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/damages"),
        cookie,
        Some(body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "schaden_anlegen: {v:?}");
    v["id"].as_i64().unwrap()
}

/// Disponiert eine Ad-hoc-Einsatzkraft in den Einsatz und liefert deren einsatz_personal-id.
async fn personal_disponieren(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&json!({ "adhoc": { "name": name } })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "personal_disponieren: {v:?}");
    v["id"].as_i64().unwrap()
}

fn gueltig() -> Value {
    json!({ "typ": "sachschaden", "ausmass": "gering", "ort": "Hauptstr. 1" })
}

// ---------- Tests: CRUD + Registriernummer + Status ----------

#[tokio::test]
async fn anlegen_vergibt_s_nummer_und_status_offen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&json!({"typ":"umweltschaden","ausmass":"gross","ort":"Hauptstr. 17"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(v["registrier_nr"], 1);
    assert_eq!(v["status"], "offen");
    assert_eq!(v["typ"], "umweltschaden");
    assert_eq!(v["ausmass"], "gross");
}

#[tokio::test]
async fn registriernr_fortlaufend_je_einsatz() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let _ = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (_, v2) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&gueltig()),
    )
    .await;
    assert_eq!(v2["registrier_nr"], 2);
}

/// Fehlendes Pflichtfeld: das Feld ist für sich unbrauchbar → 400 (LFH-305).
#[tokio::test]
async fn anlegen_ohne_pflichtfelder_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for body in [
        json!({"ausmass":"gering","ort":"X"}),
        json!({"typ":"sachschaden","ort":"X"}),
        json!({"typ":"sachschaden","ausmass":"gering"}),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::BAD_REQUEST,
            "fehlt Pflichtfeld → 400: {body} / {v:?}"
        );
    }
}

/// Vorhandenes, aber leeres Pflichtfeld → 400. Diesen Zweig erreicht
/// `anlegen_ohne_pflichtfelder_ist_400` NICHT: dort fehlt das Feld ganz.
///
/// `"typ":""` landet bewusst im Unbekannt-Zweig (`SchadenTyp::parse` kennt den Leerstring
/// nicht) — nur `ort` trennt „fehlt" und „ist leer" per eigener Meldung, weil nur dort ein
/// beliebiger Freitext erlaubt ist.
#[tokio::test]
async fn anlegen_mit_leerem_pflichtfeld_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for body in [
        json!({"typ":"sachschaden","ausmass":"gering","ort":"   "}),
        json!({"typ":"","ausmass":"gering","ort":"X"}),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::BAD_REQUEST,
            "leeres Pflichtfeld → 400: {body} / {v:?}"
        );
    }
}

/// Unbekannter Enum-Wert beim Anlegen → 400 (Feld isoliert unbrauchbar).
#[tokio::test]
async fn anlegen_mit_unbekanntem_enum_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for body in [
        json!({"typ":"quatsch","ausmass":"gering","ort":"X"}),
        json!({"typ":"sachschaden","ausmass":"quatsch","ort":"X"}),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::BAD_REQUEST,
            "unbekannter Enum-Wert → 400: {body} / {v:?}"
        );
    }
}

/// Der eigentliche Beweis des Entwirrens (LFH-305): FEHLENDER und LEERER `ort` dürfen nicht
/// dieselbe Meldung tragen. Ein bloßer 422→400-Flip der alten, verschmolzenen Prüfung käme
/// mit EINER Meldung durch und würde von den Status-Asserts oben nicht bemerkt.
#[tokio::test]
async fn anlegen_meldung_trennt_fehlenden_und_leeren_ort() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let u = format!("/api/incidents/{e}/damages");

    let (s_fehlt, v_fehlt) = anfrage_json(
        &app,
        "POST",
        &u,
        &admin,
        Some(&json!({"typ":"sachschaden","ausmass":"gering"})),
    )
    .await;
    let (s_leer, v_leer) = anfrage_json(
        &app,
        "POST",
        &u,
        &admin,
        Some(&json!({"typ":"sachschaden","ausmass":"gering","ort":"   "})),
    )
    .await;

    assert_ne!(
        v_fehlt["error"], v_leer["error"],
        "fehlender vs. leerer Ort muss unterschiedliche Meldungen liefern: \
         {v_fehlt:?} / {v_leer:?}"
    );
    assert_eq!(v_fehlt["error"], "Ort ist Pflicht", "{v_fehlt:?}");
    assert_eq!(v_leer["error"], "Ort darf nicht leer sein", "{v_leer:?}");
    assert_eq!(s_fehlt, StatusCode::BAD_REQUEST);
    assert_eq!(s_leer, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn anlegen_mit_status_ungleich_offen_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mut body = gueltig();
    body["status"] = json!("abgeschlossen");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn uebergeben_setzt_status_und_adressat() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/hand-over"),
        &admin,
        Some(&json!({"uebergeben_an":"Stadtwerke"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["status"], "uebergeben");
    assert_eq!(v["uebergeben_an"], "Stadtwerke");
    assert!(v["uebergeben_at"].is_string());
}

/// `/uebergeben` ist ein DEDIZIERTER Aktions-Endpunkt, der Adressat ist dort unbedingt
/// Pflicht → das Feld scheitert isoliert → 400 (LFH-305). Gegenstück mit bewusst anderem
/// Code: `einsatz_tier.rs`/`status` (generischer Endpunkt, Grund nur bei Zielstatus
/// „abgeschlossen" Pflicht → Zusammenhang → 422).
#[tokio::test]
async fn uebergeben_ohne_adressat_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/hand-over"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");
    assert_eq!(v["error"], "Übergabe-Adressat ist Pflicht", "{v:?}");
}

/// Vorhandener, aber leerer Adressat → 400 mit EIGENER Meldung. Ohne diesen Zweig ginge der
/// Leerstring durch: `migrations/0033` prüft nur `uebergeben_an IS NOT NULL`, `''` erfüllt
/// das — die Route antwortete also 200 und nicht etwa 422.
#[tokio::test]
async fn uebergeben_mit_leerem_adressat_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let u = format!("/api/incidents/{e}/damages/{sid}/hand-over");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &u,
        &admin,
        Some(&json!({"uebergeben_an":"   "})),
    )
    .await;
    assert_eq!(
        v["error"], "Übergabe-Adressat darf nicht leer sein",
        "{v:?}"
    );
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");

    // Positiv-Zweig: gültiger Adressat wird getrimmt gespeichert.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &u,
        &admin,
        Some(&json!({"uebergeben_an":"  Stadtwerke  "})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    assert_eq!(v["uebergeben_an"], "Stadtwerke");
}

#[tokio::test]
async fn uebergeben_aus_abgeschlossen_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben"})),
    )
    .await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/hand-over"),
        &admin,
        Some(&json!({"uebergeben_an":"Bauhof"})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn abschliessen_aus_offen_und_aus_uebergeben_ok() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let s1 = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (a1, v1) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{s1}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben"})),
    )
    .await;
    assert_eq!(a1, StatusCode::OK);
    assert_eq!(v1["status"], "abgeschlossen");
    let s2 = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{s2}/hand-over"),
        &admin,
        Some(&json!({"uebergeben_an":"Bauhof"})),
    )
    .await;
    let (a2, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{s2}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben"})),
    )
    .await;
    assert_eq!(a2, StatusCode::OK);
}

/// `/abschliessen` ist ein DEDIZIERTER Aktions-Endpunkt, der Grund ist dort unbedingt
/// Pflicht → das Feld scheitert isoliert → 400 (LFH-305). Bewusstes Gegenstück:
/// `einsatz_tier.rs`/`status` bleibt 422, weil der Grund dort nur bei Zielstatus
/// „abgeschlossen" Pflicht ist. Wer die beiden Stellen „harmonisiert", bricht einen Test.
#[tokio::test]
async fn abschliessen_ohne_grund_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");
    assert_eq!(v["error"], "Abschlussgrund ist Pflicht", "{v:?}");
}

/// Vorhandener, aber leerer Abschlussgrund → 400, eigene Meldung.
#[tokio::test]
async fn abschliessen_mit_leerem_grund_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"   "})),
    )
    .await;
    assert_eq!(v["error"], "Abschlussgrund darf nicht leer sein", "{v:?}");
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");
}

/// Unbekannter Abschlussgrund → 400, eigene Meldung. Zusammen mit den beiden Tests darüber
/// sind damit alle drei entwirrten Zweige einzeln festgenagelt — die alte, verschmolzene
/// Meldung („Abschlussgrund ist Pflicht und muss gültig sein") deckte alle drei ab.
#[tokio::test]
async fn abschliessen_mit_unbekanntem_grund_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"quatsch"})),
    )
    .await;
    assert_eq!(v["error"], "Unbekannter Abschlussgrund", "{v:?}");
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");
}

#[tokio::test]
async fn abschliessen_aus_abgeschlossen_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben"})),
    )
    .await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben"})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn abschliessen_haengt_notiz_an_beschreibung_an() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mut body = gueltig();
    body["beschreibung"] = json!("Erstbefund");
    let sid = schaden_anlegen(&app, &admin, e, &body).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"behoben","notiz":"vor Ort erledigt"})),
    )
    .await;
    let (_, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    let beschr = v["beschreibung"].as_str().unwrap();
    assert!(beschr.contains("Erstbefund"));
    assert!(beschr.contains("vor Ort erledigt"));
}

// ---------- Tests: Geschädigt-Exklusivität + Soft-Delete + PATCH-Effektivzustand ----------

#[tokio::test]
async fn geschaedigt_beide_felder_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut body = gueltig();
    body["geschaedigt_person_id"] = json!(p);
    body["geschaedigt_kontakt"] = json!("Herr Meier");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn geschaedigt_fk_auf_storniert_person_bleibt_zulaessig() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut body = gueltig();
    body["geschaedigt_person_id"] = json!(p);
    let sid = schaden_anlegen(&app, &admin, e, &body).await;
    let (s_del, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert!(s_del == StatusCode::NO_CONTENT || s_del == StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["geschaedigt_person_id"], json!(p));
    assert!(
        v["geschaedigt_storniert_at"].is_string(),
        "Join zeigt storniert-Marke"
    );
}

#[tokio::test]
async fn patch_loescht_uebergeben_an_bei_status_uebergeben_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/hand-over"),
        &admin,
        Some(&json!({"uebergeben_an":"Stadtwerke"})),
    )
    .await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"uebergeben_an": null})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "darf 422 sein, NICHT 500"
    );
}

#[tokio::test]
async fn patch_geschaedigt_xor_effektivzustand_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut body = gueltig();
    body["geschaedigt_kontakt"] = json!("Herr Meier");
    let sid = schaden_anlegen(&app, &admin, e, &body).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"geschaedigt_person_id": p})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn soft_delete_blendet_aus_und_doppelt_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s1, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s1, StatusCode::NO_CONTENT);
    let (_, liste) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        liste.as_array().unwrap().len(),
        0,
        "storniert nicht in Default-Liste"
    );
    let (_, liste2) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages?inkl_storniert=true"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        liste2.as_array().unwrap().len(),
        1,
        "mit inkl_storniert sichtbar"
    );
    let (s2, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s2, StatusCode::CONFLICT, "doppeltes Stornieren → 409");
}

#[tokio::test]
async fn patch_auf_storniertem_schaden_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"ausmass":"gross"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn liste_filtert_nach_status_typ_ausmass() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({"typ":"umweltschaden","ausmass":"gross","ort":"A"}),
    )
    .await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({"typ":"sachschaden","ausmass":"gering","ort":"B"}),
    )
    .await;
    let (_, nur_umwelt) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages?typ=umweltschaden"),
        &admin,
        None,
    )
    .await;
    assert_eq!(nur_umwelt.as_array().unwrap().len(), 1);
    let (_, nur_gross) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages?ausmass=gross"),
        &admin,
        None,
    )
    .await;
    assert_eq!(nur_gross.as_array().unwrap().len(), 1);
}

// ---------- Tests: ETB-Leak ----------

#[tokio::test]
async fn anlegen_etb_nennt_weder_ort_noch_geschaedigt_oder_beschreibung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({
            "typ":"umweltschaden","ausmass":"gross","ort":"Hauptstr. 17",
            "beschreibung":"GEHEIM_BESCHREIBUNG","geschaedigt_kontakt":"Frau GEHEIM"
        }),
    )
    .await;
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert_eq!(inhalte.len(), 1);
    assert!(inhalte[0].contains("S-001"), "ETB nennt Registriernummer");
    // LFH-1144: Typ und Ausmaß in den Wörtern der Oberfläche, nicht als Schlüssel.
    assert!(inhalte[0].contains("Umweltschaden"), "ETB nennt Typ");
    assert!(inhalte[0].contains("groß"), "ETB nennt Ausmaß");
    // LFH-752: Der Ort ist Scrub der Schadenszeile und bleibt aus dem ETB (Spec `aufbewahrung`,
    // „Kein Scrub-Wert von Betroffenen und Dokumenten im ETB“).
    assert_eq!(inhalte[0], "Schaden S-001 angelegt: Umweltschaden (groß)");
    assert!(!inhalte[0].contains("Hauptstr"), "ETB-Leak: Schadensort");
    assert!(
        !inhalte[0].contains("GEHEIM"),
        "ETB-Leak: weder beschreibung noch geschaedigt_kontakt"
    );
}

#[tokio::test]
async fn lifecycle_etb_je_event_ein_eintrag_ohne_leak() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await; // FK-Geschädigter (R-001)
    let sid = schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({
            "typ":"verkehrshindernis","ausmass":"mittel","ort":"Wald hinter Müllers Hof",
            "geschaedigt_person_id": p
        }),
    )
    .await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/hand-over"),
        &admin,
        Some(&json!({"uebergeben_an":"Bauhof"})),
    )
    .await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages/{sid}/close"),
        &admin,
        Some(&json!({"abschluss_grund":"kein_handlungsbedarf","notiz":"GEHEIM_NOTIZ"})),
    )
    .await;
    anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;

    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    // NUR die Schaden-eigenen Einträge prüfen: Das Anlegen der Geschädigt-Person (E‑1)
    // schreibt selbst einen system-ETB-Eintrag mit IHRER R-Nr — das ist kein Leak des
    // Schadens. Auf S-001 filtern macht den Test robust.
    let schaden_eintraege: Vec<&String> = inhalte.iter().filter(|i| i.contains("S-001")).collect();
    assert_eq!(
        schaden_eintraege.len(),
        4,
        "Schaden-Lifecycle: Anlegen + uebergeben + abschliessen + storno: {schaden_eintraege:?}"
    );
    for i in &schaden_eintraege {
        assert!(
            !i.contains("GEHEIM_NOTIZ"),
            "Leak: Abschluss-Notiz im ETB: {i}"
        );
        assert!(
            !i.contains("R-001"),
            "Leak: Geschädigt-R-Nr im Schaden-ETB: {i}"
        );
    }
    // LFH-752: Die Übergabe nennt keinen Adressaten (Scrub `einsatz_schaden.uebergeben_an`).
    assert!(schaden_eintraege
        .iter()
        .any(|i| i.as_str() == "Schaden S-001 übergeben"));
    for i in &schaden_eintraege {
        assert!(!i.contains("Bauhof"), "Leak: Übergabe-Adressat im ETB: {i}");
        assert!(!i.contains("Müllers Hof"), "Leak: Schadensort im ETB: {i}");
    }
    // LFH-1144: der Abschlussgrund im Wort der Oberfläche, kein Schlüssel im ETB.
    assert!(schaden_eintraege
        .iter()
        .any(|i| i.as_str() == "Schaden S-001 angelegt: Verkehrshindernis (mittel)"));
    assert!(schaden_eintraege
        .iter()
        .any(|i| i.as_str() == "Schaden S-001 abgeschlossen (kein Handlungsbedarf)"));
    for i in &schaden_eintraege {
        assert!(!i.contains('_'), "Schlüssel im ETB: {i}");
    }
    assert!(schaden_eintraege
        .iter()
        .any(|i| i.contains("S-001 storniert")));
}

/// Führt eine Schadensroute bei offenem Live-Feed aus und liefert, was der Feed danach
/// zeigt. Der Feed ist vor der Anfrage offen, sonst bewiese ein fehlendes Ereignis nichts.
async fn live_bei(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    methode: &str,
    pfad: &str,
    body: Option<&Value>,
) -> String {
    let feed = live_oeffnen(app, cookie, einsatz).await;
    let (s, v) = anfrage_json(app, methode, pfad, cookie, body).await;
    assert!(s.is_success(), "{methode} {pfad}: {s} {v:?}");
    sse_anfang_lesen(feed.into_body(), 400).await
}

/// Id des System-ETB-Eintrags, dessen Inhalt `teil` enthält (genau einer).
async fn etb_id_mit(app: &axum::Router, cookie: &str, einsatz: i64, teil: &str) -> i64 {
    let (_, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    let treffer: Vec<i64> = json
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "system" && e["inhalt"].as_str().unwrap().contains(teil))
        .map(|e| e["id"].as_i64().unwrap())
        .collect();
    assert_eq!(
        treffer.len(),
        1,
        "genau ein ETB-Eintrag mit {teil:?}: {json}"
    );
    treffer[0]
}

/// LFH-760: Anlegen, Übergeben, Abschließen und Stornieren schreiben einen System-ETB-Eintrag
/// und melden ihn live (`etb` mit seiner Id) neben `schaden` — sonst sehen andere Sitzungen
/// das Tagebuch erst nach dem Neuladen. Gegenstück: `tests/schaden_anhang.rs`, Live (4.3).
#[tokio::test]
async fn lifecycle_meldet_etb_und_schaden_live() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{e}/damages");

    let schritte: [(&str, String, Option<Value>, &str); 4] = [
        ("POST", basis.clone(), Some(gueltig()), "S-001 angelegt"),
        (
            "POST",
            format!("{basis}/1/hand-over"),
            Some(json!({"uebergeben_an":"Bauhof"})),
            "S-001 übergeben",
        ),
        (
            "POST",
            format!("{basis}/1/close"),
            Some(json!({"abschluss_grund":"behoben"})),
            "S-001 abgeschlossen",
        ),
        ("DELETE", format!("{basis}/1"), None, "S-001 storniert"),
    ];
    for (methode, pfad, body, etb_text) in &schritte {
        let feed = live_bei(&app, &admin, e, methode, pfad, body.as_ref()).await;
        let etb_id = etb_id_mit(&app, &admin, e, etb_text).await;
        assert!(feed.contains("event: schaden"), "{etb_text}: {feed:?}");
        // LFH-931: nur Anhang-Ereignisse tragen das Kennzeichen `anhang`.
        assert!(!feed.contains(r#""anhang""#), "{etb_text}: {feed:?}");
        assert!(
            feed.contains("event: etb") && feed.contains(&format!(r#""etb_id":{etb_id}}}"#)),
            "{etb_text}: etb-Ereignis mit der Id des neuen Eintrags fehlt: {feed:?}"
        );
    }
}

// ---------- Tests: Marker-Projektion (LFH-931) ----------

/// Spec `listen-projektion`, „Marker ohne Freitext“ und „Stornierter Schaden“.
#[tokio::test]
async fn marker_ohne_freitext_und_ohne_stornierte() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let erster = schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({ "typ": "sachschaden", "ausmass": "gross", "ort": "Hauptstraße 3",
                 "beschreibung": "Dach abgedeckt", "lat": 52.1, "lon": 9.9 }),
    )
    .await;
    let zweiter = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let dritter = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{dritter}"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "stornieren: {s}");

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/marker"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zeilen = v.as_array().unwrap();
    let ids: Vec<i64> = zeilen.iter().map(|z| z["id"].as_i64().unwrap()).collect();
    assert_eq!(
        ids,
        [zweiter, erster],
        "neueste Nummer zuerst, ohne Stornierte"
    );
    let m = &zeilen[1];
    assert_eq!(m["registrier_nr"], 1);
    assert_eq!(m["typ"], "sachschaden");
    assert_eq!(m["ausmass"], "gross");
    assert_eq!(m["status"], "offen");
    assert_eq!(m["lat"], 52.1);
    assert_eq!(m["lon"], 9.9);
    let mut felder: Vec<&str> = m.as_object().unwrap().keys().map(String::as_str).collect();
    felder.sort_unstable();
    assert_eq!(
        felder,
        [
            "ausmass",
            "id",
            "lat",
            "lon",
            "registrier_nr",
            "status",
            "typ"
        ],
        "nur Markerfelder, kein Ort, keine Beschreibung, keine Geschädigten"
    );
    assert!(!v.to_string().contains("Hauptstraße") && !v.to_string().contains("Dach"));
}

/// Spec `listen-projektion`, „Ohne Modulrecht“: dieselbe Sperre wie die Schadenliste.
#[tokio::test]
async fn marker_hinter_dem_modulrecht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let gid = benutzer_anlegen(&app, &admin, "gustav", "fuehrungskraft").await;
    rolle_setzen(&app, &admin, e, gid, "fuehrungspersonal").await;
    let gustav = login_cookie(&app, "gustav", "gustavpw1").await;
    let marker = format!("/api/incidents/{e}/damages/marker");
    let (s, _) = anfrage(&app, "GET", &marker, &gustav, None).await;
    assert_eq!(s, StatusCode::OK, "Vorbedingung: sichtbar liest er");
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/schaeden"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override: {v}");
    let (s_liste, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &gustav,
        None,
    )
    .await;
    let (s_marker, _) = anfrage(&app, "GET", &marker, &gustav, None).await;
    assert_eq!(
        s_liste,
        StatusCode::FORBIDDEN,
        "Vorbedingung: Liste gesperrt"
    );
    assert_eq!(s_marker, StatusCode::FORBIDDEN);
}

// ---------- Tests: Rechte-Matrix + Org-Isolation + Read-only ----------

#[tokio::test]
async fn beobachter_kann_lesen_nicht_schreiben() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let beob_id = benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, beob_id, "beobachter").await;
    schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let (s_get, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &beob,
        None,
    )
    .await;
    assert_eq!(s_get, StatusCode::OK);
    let (s_post, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &beob,
        Some(&gueltig()),
    )
    .await;
    assert_eq!(s_post, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn fremder_einsatz_ohne_mitgliedschaft_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "fremder", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let fremd = login_cookie(&app, "fremder", "fremderpw1").await;
    let (s, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &fremd,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn geschaedigt_aus_fremdem_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e1 = einsatz_anlegen(&app, &admin).await;
    let e2 = einsatz_anlegen(&app, &admin).await;
    let p_fremd = person_anlegen(&app, &admin, e2, "{}").await;
    let mut body = gueltig();
    body["geschaedigt_person_id"] = json!(p_fremd);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e1}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Geschädigt aus fremdem Einsatz → 404"
    );
}

#[tokio::test]
async fn abgeschlossener_einsatz_ist_read_only() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        Some(&json!({})),
    )
    .await;
    let (s_get, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        s_get,
        StatusCode::OK,
        "Lesen bleibt erlaubt (Nachlauffrist)"
    );
    let (s_post, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&gueltig()),
    )
    .await;
    assert_eq!(
        s_post,
        StatusCode::CONFLICT,
        "Schreiben auf abgeschlossenem Einsatz → 409"
    );
    let (s_del, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s_del, StatusCode::CONFLICT);
}

/// PINNT die Org-Isolation von `darf_lesen` nach LFH-115 und LLH-2353 (ADR-0136):
/// - Org-weite Führungskraft und System-Admin dürfen FREMDE Orgs NICHT lesen (403).
/// - Schreiben bleibt für beide 403 (Schreib-Gate kennt keinen Cross-Org-Bypass).
///
/// Kippt einer der beiden Teile zurück auf 200, ist die Isolations-Lücke wieder offen —
/// dann Sicherheitslage bewerten, NICHT den Test stumpf anpassen.
/// bootstrap_admin ist nicht ein 2. Mal aufrufbar → zweite Org per rohem SQL.
#[tokio::test]
async fn fremde_org_lesen_fuehrungskraft_und_admin_403() {
    let (app, pool) = setup_mit_pool().await; // "Test-Orga" (org 1) + System-Admin "admin"
    let admin = login_cookie(&app, "admin", "startpw12").await;

    // Org-weite Führungskraft in Org 1 (via admin angelegt → landet in dessen Org).
    let _chef_id = benutzer_anlegen(&app, &admin, "chefin", "fuehrungskraft").await;
    let chef = login_cookie(&app, "chefin", "chefinpw1").await;

    // Fremde Org 2 mit Einsatz + Schaden.
    let org2: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Fremd-Orga') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let u2: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (?, 'F', 'fremduser', 'x') RETURNING id",
    )
    .bind(org2)
    .fetch_one(&pool)
    .await
    .unwrap();
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, status) VALUES (?, 'Fremd-Lage', 'aktiv') RETURNING id")
        .bind(org2).fetch_one(&pool).await.unwrap();
    sqlx::query(
        "INSERT INTO einsatz_schaden (einsatz_id, registrier_nr, typ, ausmass, ort, erfasst_von, geaendert_von) \
         VALUES (?, 1, 'sachschaden', 'gering', 'Fremdstr. 1', ?, ?)")
        .bind(e2).bind(u2).bind(u2).execute(&pool).await.unwrap();

    // LESEN als Org-Führungskraft (org 1) auf fremde Org 2 → 403 (geschlossene Lücke, LFH-115).
    let (s_get_fk, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e2}/damages"),
        &chef,
        None,
    )
    .await;
    assert_eq!(
        s_get_fk,
        StatusCode::FORBIDDEN,
        "Org-Führungskraft darf fremde Org NICHT lesen (LFH-115)"
    );

    // LESEN als System-Admin der Org 1 → 403 wie die Führungskraft (LLH-2353, ADR-0136).
    let (s_get_admin, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e2}/damages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        s_get_admin,
        StatusCode::FORBIDDEN,
        "System-Admin darf fremde Org NICHT lesen (LLH-2353)"
    );

    // SCHREIBEN als Admin: IMMER 403 — Schreib-Gate kennt keinen Bypass (admin ist nicht Mitglied von e2).
    let (s_post, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e2}/damages"),
        &admin,
        Some(&gueltig()),
    )
    .await;
    assert_eq!(s_post, StatusCode::FORBIDDEN, "fremde Org schreiben → 403");
}

// ---------- Tests: 4‑Wege-Geschädigter (Einsatzkraft / eigene Org / extern) ----------

#[tokio::test]
async fn anlegen_mit_geschaedigt_einsatzkraft_ist_201_mit_name() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let ep = personal_disponieren(&app, &admin, e, "Einsatzkraft Alpha").await;
    let mut body = gueltig();
    body["geschaedigt_personal_id"] = json!(ep);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CREATED,
        "Einsatzkraft als Geschädigter: {v:?}"
    );
    assert_eq!(v["geschaedigt_personal_id"], json!(ep));
    assert_eq!(v["geschaedigt_personal_name"], json!("Einsatzkraft Alpha"));
}

#[tokio::test]
async fn anlegen_mit_geschaedigt_einsatzkraft_aus_fremdem_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e1 = einsatz_anlegen(&app, &admin).await;
    let e2 = einsatz_anlegen(&app, &admin).await;
    let ep_fremd = personal_disponieren(&app, &admin, e2, "Fremde Kraft").await;
    let mut body = gueltig();
    body["geschaedigt_personal_id"] = json!(ep_fremd);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e1}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Einsatzkraft aus fremdem Einsatz → 404"
    );
}

#[tokio::test]
async fn anlegen_mit_geschaedigt_organisation_erzwingt_eigene_org() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    // Bewusst eine unsinnige/fremde Org-id senden — der Server muss sie ignorieren
    // und IMMER die eigene Org des Einsatzes setzen.
    let mut body = gueltig();
    body["geschaedigt_organisation_id"] = json!(99999);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "eigene Org als Geschädigter: {v:?}");
    let zurueck = v["geschaedigt_organisation_id"].as_i64().unwrap();
    assert_ne!(zurueck, 99999, "Client-Org-id darf NICHT übernommen werden");
    assert!(
        v["geschaedigt_organisation_name"].is_string(),
        "Org-Name aufgelöst"
    );
    // Die eigene Org ist die bootstrap-Org (id 1).
    assert_eq!(zurueck, 1, "abgeleitet aus einsatz.org_id");
}

#[tokio::test]
async fn anlegen_mit_zwei_geschaedigt_quellen_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let ep = personal_disponieren(&app, &admin, e, "Kraft").await;
    // person + personal
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut body = gueltig();
    body["geschaedigt_person_id"] = json!(p);
    body["geschaedigt_personal_id"] = json!(ep);
    let (s1, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body),
    )
    .await;
    assert_eq!(
        s1,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Person + Einsatzkraft → 422"
    );
    // personal + organisation
    let mut body2 = gueltig();
    body2["geschaedigt_personal_id"] = json!(ep);
    body2["geschaedigt_organisation_id"] = json!(1);
    let (s2, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&body2),
    )
    .await;
    assert_eq!(
        s2,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Einsatzkraft + Org → 422"
    );
}

#[tokio::test]
async fn patch_geschaedigt_personal_auf_kontakt_effektivzustand_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let ep = personal_disponieren(&app, &admin, e, "Kraft").await;
    // Schaden mit Freitext-Kontakt anlegen ...
    let mut body = gueltig();
    body["geschaedigt_kontakt"] = json!("Stadtwerke");
    let sid = schaden_anlegen(&app, &admin, e, &body).await;
    // ... dann per PATCH eine Einsatzkraft setzen OHNE den Kontakt zu löschen → 422 (nicht 500).
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"geschaedigt_personal_id": ep})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Effektivzustand 2 Quellen → 422, NICHT 500"
    );
}

#[tokio::test]
async fn patch_geschaedigt_organisation_erzwingt_eigene_org() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    // Bewusst eine unsinnige/fremde Org-id senden — der Server muss sie ignorieren
    // und IMMER die eigene Org des Einsatzes setzen.
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"geschaedigt_organisation_id": 99999})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "PATCH mit bogus Org-id: erwartet 200");
    let (s_get, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s_get, StatusCode::OK);
    let zurueck = v["geschaedigt_organisation_id"].as_i64().unwrap();
    assert_ne!(zurueck, 99999, "Client-Org-id darf NICHT übernommen werden");
    assert!(
        v["geschaedigt_organisation_name"].is_string(),
        "Org-Name aufgelöst"
    );
    // Die eigene Org ist die bootstrap-Org (id 1).
    assert_eq!(zurueck, 1, "abgeleitet aus einsatz.org_id");
}

// ---------- Tests: Verortung (lat/lon) ----------

#[tokio::test]
async fn anlegen_koordinaten_speichert_paar_samt_grenzwerten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let pfad = format!("/api/incidents/{e}/damages");

    for (lat, lon) in [(52.1, 8.5), (0.0, 0.0), (-90.0, -180.0), (90.0, 180.0)] {
        let mut body = gueltig();
        body["lat"] = json!(lat);
        body["lon"] = json!(lon);
        let (status, schaden) = anfrage_json(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(status, StatusCode::CREATED, "{body}: {schaden}");
        assert_eq!(schaden["lat"].as_f64(), Some(lat));
        assert_eq!(schaden["lon"].as_f64(), Some(lon));

        let id = schaden["id"].as_i64().unwrap();
        let (status, geladen) =
            anfrage_json(&app, "GET", &format!("{pfad}/{id}"), &admin, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(geladen["lat"].as_f64(), Some(lat), "muss persistiert sein");
        assert_eq!(geladen["lon"].as_f64(), Some(lon), "muss persistiert sein");
    }
}

#[tokio::test]
async fn anlegen_koordinaten_sind_optional_auch_bei_explizitem_null() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;

    for koordinaten in [json!({}), json!({"lat": null, "lon": null})] {
        let mut body = gueltig();
        body.as_object_mut()
            .unwrap()
            .extend(koordinaten.as_object().unwrap().clone());
        let (status, schaden) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{body}: {schaden}");
        assert!(schaden["lat"].is_null());
        assert!(schaden["lon"].is_null());
    }
}

#[tokio::test]
async fn anlegen_koordinaten_unvollstaendig_oder_ausserhalb_range_ist_422_ohne_write() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let etb_vorher: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();

    for koordinaten in [
        json!({"lat": 52.1}),
        json!({"lon": 8.5}),
        json!({"lat": 52.1, "lon": null}),
        json!({"lat": null, "lon": 8.5}),
        json!({"lat": -90.1, "lon": 8.5}),
        json!({"lat": 90.1, "lon": 8.5}),
        json!({"lat": 52.1, "lon": -180.1}),
        json!({"lat": 52.1, "lon": 180.1}),
    ] {
        let mut body = gueltig();
        body.as_object_mut()
            .unwrap()
            .extend(koordinaten.as_object().unwrap().clone());
        let (status, antwort) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{body}: {antwort}"
        );
        assert!(antwort["error"].is_string());
    }

    let schaeden: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_schaden WHERE einsatz_id = ?")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
    let etb_nachher: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        schaeden, 0,
        "abgelehnte Koordinaten dürfen keinen Schaden anlegen"
    );
    assert_eq!(etb_nachher, etb_vorher, "kein ETB-Eintrag ohne Schaden");
}

#[tokio::test]
async fn schaden_verorten_setzt_lat_lon() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": 51.0, "lon": 7.0})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["lat"].as_f64(), Some(51.0));
    assert_eq!(v["lon"].as_f64(), Some(7.0));
}

#[tokio::test]
async fn schaden_verorten_nur_lon_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lon": 7.0})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "darf 422 sein, NICHT 500"
    );
}

#[tokio::test]
async fn schaden_verorten_nur_lat_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": 51.0})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "darf 422 sein, NICHT 500"
    );
}

#[tokio::test]
async fn schaden_verorten_ausserhalb_range_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": 99.0, "lon": 7.0})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": 51.0, "lon": 200.0})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn schaden_verorten_loeschen_setzt_null() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": 51.0, "lon": 7.0})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/damages/{sid}"),
        &admin,
        Some(&json!({"lat": null, "lon": null})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(v["lat"].is_null());
    assert!(v["lon"].is_null());
}

// ---------- Tests: Statuscode-Konvention Filter + PATCH (LFH-305) ----------

/// Query-Filter mit unbekanntem Enum-Wert: das Feld ist für sich unbrauchbar → 400.
///
/// Kein DB-Durchfall-Kandidat: der Filterwert landet nur in einer WHERE-Klausel, es gibt
/// keinen CHECK dahinter. Fiele der Precheck weg, gäbe es hier ein 200 mit leerer Liste —
/// deshalb prüft der Test zusätzlich, dass ein gültiger Filter wirklich Treffer liefert.
#[tokio::test]
async fn filter_unbekannter_enum_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let basis = format!("/api/incidents/{e}/damages");

    for q in ["status=quatsch", "typ=quatsch", "ausmass=quatsch"] {
        let (s, v) = anfrage_json(&app, "GET", &format!("{basis}?{q}"), &admin, None).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "Filter «{q}»: {v:?}");
    }

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("{basis}?status=offen&typ=sachschaden&ausmass=gering"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Positiv-Zweig: {v:?}");
    assert_eq!(
        v.as_array().unwrap().len(),
        1,
        "gültiger Filter muss den angelegten Schaden finden: {v:?}"
    );
}

/// PATCH mit unbekanntem Enum-Wert: Feld isoliert unbrauchbar → 400.
///
/// Das ist eine der zwei Stellen des Tickets, an denen ein fehlender Precheck NICHT
/// auffliegt: schaden/repo.rs bindet typ/ausmass/abschluss_grund als rohen String
/// (COALESCE bzw. CASE), die CHECKs aus migrations/0033 greifen erst in der DB und kommen
/// über das LFH-245-Sicherheitsnetz als 422 zurück. Ein Test, der hier 422 erwartet, wäre
/// also auch ohne jeden Handler-Precheck grün — nur die 400-Erwartung beweist, dass der
/// Precheck vor der DB greift.
#[tokio::test]
async fn patch_unbekannter_enum_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let u = format!("/api/incidents/{e}/damages/{sid}");

    for body in [
        json!({"typ": "quatsch"}),
        json!({"ausmass": "quatsch"}),
        json!({"abschluss_grund": "quatsch"}),
    ] {
        let (s, v) = anfrage_json(&app, "PATCH", &u, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "Body {body}: {v:?}");
    }

    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &u,
        &admin,
        Some(&json!({"typ": "umweltschaden", "ausmass": "mittel"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Positiv-Zweig: {v:?}");
}

/// Vorhandenes, aber leeres Pflichtfeld scheitert am Feld selbst → 400. Der Guard trennt
/// „Feld fehlt" (Ort bleibt unverändert) von „Feld ist da, aber leer".
#[tokio::test]
async fn patch_leerer_ort_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let u = format!("/api/incidents/{e}/damages/{sid}");

    let (s, v) = anfrage_json(&app, "PATCH", &u, &admin, Some(&json!({"ort": "   "}))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v:?}");

    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &u,
        &admin,
        Some(&json!({"ort": "Nebenstr. 2"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Positiv-Zweig: {v:?}");
    assert_eq!(v["ort"], "Nebenstr. 2");

    // Feld ganz weglassen lässt den Ort unangetastet — der Gegenfall zum leeren String.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &u,
        &admin,
        Some(&json!({"ausmass": "gross"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    assert_eq!(v["ort"], "Nebenstr. 2");
}

// ---------- Tests: Gefahrenart und Schadensgrad (LLH-1115) ----------

#[tokio::test]
async fn gefahrenart_und_schadensgrad_werden_gespeichert_und_im_etb_in_worten_genannt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&json!({
            "typ": "infrastruktur", "ausmass": "gross", "ort": "Trafostation",
            "gefahrenart": "elektrizitaet", "schadensgrad": "zerstoert"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["gefahrenart"], "elektrizitaet");
    assert_eq!(v["schadensgrad"], "zerstoert");
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert_eq!(
        inhalte[0],
        "Schaden S-001 angelegt: Infrastruktur (groß), Gefahr: Elektrizität, Schadensgrad: total zerstört"
    );
    assert!(!inhalte[0].contains("elektrizitaet") && !inhalte[0].contains("zerstoert"));
}

#[tokio::test]
async fn ohne_gefahrenart_fehlen_die_felder_in_der_antwort() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(
            &json!({ "typ": "sachschaden", "ausmass": "gering", "ort": "A",
                      "gefahrenart": null, "schadensgrad": "" }),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let o = v.as_object().unwrap();
    assert!(
        !o.contains_key("gefahrenart") && !o.contains_key("schadensgrad"),
        "{v}"
    );
}

#[tokio::test]
async fn unbekannte_gefahrenart_oder_schadensgrad_ist_400_ohne_write() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (feld, wert) in [("gefahrenart", "lawine"), ("schadensgrad", "kaputt")] {
        let mut body = gueltig();
        body[feld] = json!(wert);
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{e}/damages"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{feld}: {v}");
    }
    let (_, liste) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 0);

    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    for (feld, wert) in [("gefahrenart", "lawine"), ("schadensgrad", "kaputt")] {
        let mut body = json!({});
        body[feld] = json!(wert);
        let (s, v) = anfrage_json(
            &app,
            "PATCH",
            &format!("/api/incidents/{e}/damages/{sid}"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "PATCH {feld}: {v}");
    }
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages?gefahrenart=lawine"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Filter: {v}");
}

#[tokio::test]
async fn patch_setzt_laesst_und_leert_gefahrenart_dreiwertig() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sid = schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let pfad = format!("/api/incidents/{e}/damages/{sid}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&json!({ "gefahrenart": "explosion", "schadensgrad": "teilzerstoert" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["gefahrenart"], "explosion");
    assert_eq!(v["schadensgrad"], "teilzerstoert");
    // Fehlt das Feld, bleibt der Wert.
    let (_, v) = anfrage_json(&app, "PATCH", &pfad, &admin, Some(&json!({ "ort": "B" }))).await;
    assert_eq!(v["gefahrenart"], "explosion");
    assert_eq!(v["schadensgrad"], "teilzerstoert");
    // `null` leert.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&json!({ "gefahrenart": null, "schadensgrad": null })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let o = v.as_object().unwrap();
    assert!(
        !o.contains_key("gefahrenart") && !o.contains_key("schadensgrad"),
        "{v}"
    );
}

#[tokio::test]
async fn liste_kennzahlen_und_marker_kennen_die_gefahrenart() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({ "typ": "sachschaden", "ausmass": "mittel", "ort": "A", "lat": 52.0, "lon": 9.0,
                 "gefahrenart": "explosion", "schadensgrad": "angeschlagen" }),
    )
    .await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({ "typ": "sachschaden", "ausmass": "mittel", "ort": "B", "gefahrenart": "brand" }),
    )
    .await;
    schaden_anlegen(&app, &admin, e, &gueltig()).await;

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages?gefahrenart=explosion,brand"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 2);
    let (_, k) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/metrics?gefahrenart=explosion"),
        &admin,
        None,
    )
    .await;
    assert_eq!(k["gesamt"], 1, "{k}");

    let (_, m) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{e}/damages/marker"),
        &admin,
        None,
    )
    .await;
    let erster = m
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["registrier_nr"] == 1)
        .unwrap();
    assert_eq!(erster["gefahrenart"], "explosion");
    assert_eq!(erster["schadensgrad"], "angeschlagen");
}

#[tokio::test]
async fn csv_export_nennt_gefahr_und_schadensgrad_in_worten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({ "typ": "infrastruktur", "ausmass": "gross", "ort": "=Formel",
                 "gefahrenart": "atomare_strahlung", "schadensgrad": "teilzerstoert" }),
    )
    .await;
    schaden_anlegen(&app, &admin, e, &gueltig()).await;
    let antwort = tower::ServiceExt::oneshot(
        app.clone(),
        axum::http::Request::builder()
            .uri(format!("/api/incidents/{e}/damages/export"))
            .header("cookie", &admin)
            .body(axum::body::Body::empty())
            .unwrap(),
    )
    .await
    .unwrap();
    assert_eq!(antwort.status(), StatusCode::OK);
    assert!(antwort.headers()["content-type"]
        .to_str()
        .unwrap()
        .starts_with("text/csv"));
    let bytes = axum::body::to_bytes(antwort.into_body(), usize::MAX)
        .await
        .unwrap();
    let csv = String::from_utf8(bytes.to_vec()).unwrap();
    let zeilen: Vec<&str> = csv.lines().collect();
    assert_eq!(
        zeilen[0],
        "registrier_nr;status;typ;ausmass;gefahr;schadensgrad;ort;lat;lon;beschreibung;erfasst_at"
    );
    assert!(
        zeilen[1].starts_with(
            "S-001;\"offen\";\"Infrastruktur\";\"groß\";\"Atomare Strahlung\";\"teilzerstört\";\"'=Formel\""
        ),
        "{}",
        zeilen[1]
    );
    assert!(zeilen[2].starts_with("S-002;\"offen\";\"Sachschaden\";\"gering\";\"\";\"\";"));
}

/// LLH-2435: `?time_notation=` schreibt die Erfassungszeit der CSV; ein unbekannter Wert ist 400.
#[tokio::test]
async fn csv_export_in_gewaehlter_schreibweise() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(&app, &admin, e, &gueltig()).await;
    async fn abruf(app: &axum::Router, cookie: &str, uri: String) -> (StatusCode, String) {
        let antwort = tower::ServiceExt::oneshot(
            app.clone(),
            axum::http::Request::builder()
                .uri(uri)
                .header("cookie", cookie)
                .body(axum::body::Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
        let status = antwort.status();
        let bytes = axum::body::to_bytes(antwort.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, String::from_utf8(bytes.to_vec()).unwrap())
    }
    let erfasst = |csv: &str| {
        let zeile = csv.lines().nth(1).unwrap();
        zeile
            .rsplit(';')
            .next()
            .unwrap()
            .trim_matches('"')
            .to_owned()
    };
    let pfad = format!("/api/incidents/{e}/damages/export");

    let (status, csv) = abruf(&app, &admin, format!("{pfad}?time_notation=datum_uhrzeit")).await;
    assert_eq!(status, StatusCode::OK);
    // „10.10.26 14:30“: Datum mit Punkten, Uhrzeit mit Doppelpunkt, kein ISO mehr.
    let zeit = erfasst(&csv);
    assert_eq!(zeit.chars().count(), 14, "{zeit}");
    assert_eq!(&zeit[2..3], ".", "{zeit}");
    assert_eq!(&zeit[11..12], ":", "{zeit}");

    let (status, csv) = abruf(&app, &admin, format!("{pfad}?time_notation=taktisch")).await;
    assert_eq!(status, StatusCode::OK);
    // „101430okt26“: Tag, Uhrzeit, Monat in Kleinbuchstaben, Jahr.
    let zeit = erfasst(&csv);
    assert_eq!(zeit.chars().count(), 11, "{zeit}");
    assert!(zeit[6..9].chars().all(|c| c.is_ascii_lowercase()), "{zeit}");

    let (status, _) = abruf(&app, &admin, format!("{pfad}?time_notation=iso")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn lage_snapshot_friert_gefahrenart_und_schadensgrad_ein() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    schaden_anlegen(
        &app,
        &admin,
        e,
        &json!({ "typ": "sachschaden", "ausmass": "gross", "ort": "A",
                 "gefahrenart": "elektrizitaet", "schadensgrad": "zerstoert" }),
    )
    .await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/situation-snapshots"),
        &admin,
        Some(&json!({ "bezeichnung": "Stand" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let schaden = &v["daten"]["schaeden"][0];
    assert_eq!(schaden["gefahrenart"], "elektrizitaet");
    assert_eq!(schaden["schadensgrad"], "zerstoert");
}

// ---------- Anlegen ohne Netz: client_id und Erfassungszeit (LLH-2495) ----------

async fn schaeden_im_einsatz(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_schaden WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

fn mit(extra: Value) -> Value {
    let mut body = gueltig();
    for (k, v) in extra.as_object().unwrap() {
        body[k] = v.clone();
    }
    body
}

/// Eine abgerissene Antwort: der Client sendet dieselbe `client_id` noch einmal und bekommt den
/// schon gespeicherten Schaden, keinen zweiten.
#[tokio::test]
async fn replay_liefert_denselben_schaden() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{e}/damages");
    let body = mit(json!({ "client_id": "c-1" }));
    let (s1, v1) = anfrage_json(&app, "POST", &uri, &admin, Some(&body)).await;
    let (s2, v2) = anfrage_json(&app, "POST", &uri, &admin, Some(&body)).await;
    assert_eq!(s1, StatusCode::CREATED, "{v1}");
    assert_eq!(s2, StatusCode::CREATED, "{v2}");
    assert_eq!(v1["id"], v2["id"]);
    assert_eq!(v1["registrier_nr"], v2["registrier_nr"]);
    assert_eq!(schaeden_im_einsatz(&pool, e).await, 1);
    let angelegt = system_etb_inhalte(&app, &admin, e)
        .await
        .into_iter()
        .filter(|t| t.contains("angelegt"))
        .count();
    assert_eq!(angelegt, 1, "genau ein ETB-Systemeintrag");
}

/// Ein vorgemerkter Schaden trägt den Zeitpunkt der Erfassung, nicht den des Nachreichens; der
/// ETB-Systemeintrag ebenso.
#[tokio::test]
async fn erfassungszeit_wird_erfasst_at() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&mit(
            json!({ "client_id": "c-zeit", "zeitpunkt_at": "2026-06-11 09:00:00" }),
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["erfasst_at"], "2026-06-11 09:00:00");
    let ereigniszeit: String = sqlx::query_scalar(
        "SELECT ereigniszeit FROM etb_eintrag WHERE einsatz_id = ? AND inhalt LIKE '%angelegt%'",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        ereigniszeit.starts_with("2026-06-11 09:00"),
        "ETB zur Erfassung: {ereigniszeit}"
    );
}

#[tokio::test]
async fn zeitpunkt_in_der_zukunft_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let spaeter = (chrono::Utc::now() + chrono::Duration::minutes(10))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &admin,
        Some(&mit(json!({ "zeitpunkt_at": spaeter }))),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

/// Ist der Einsatz zwischen Erfassen und Nachreichen abgeschlossen worden, beantwortet der Server
/// das Replay eines schon gespeicherten Schadens trotzdem; einen neuen nimmt er nicht an.
#[tokio::test]
async fn replay_nach_einsatzende() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{e}/damages");
    let (s, v1) = anfrage_json(
        &app,
        "POST",
        &uri,
        &admin,
        Some(&mit(json!({ "client_id": "c-1" }))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v1}");
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "abschliessen: {v}");

    let (s, v2) = anfrage_json(
        &app,
        "POST",
        &uri,
        &admin,
        Some(&mit(json!({ "client_id": "c-1" }))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Replay nach Einsatzende: {v2}");
    assert_eq!(v1["id"], v2["id"]);

    let (s, v3) = anfrage_json(
        &app,
        "POST",
        &uri,
        &admin,
        Some(&mit(json!({ "client_id": "c-2" }))),
    )
    .await;
    assert_ne!(
        s,
        StatusCode::CREATED,
        "neuer Schaden im abgeschlossenen Einsatz: {v3}"
    );
    assert_eq!(schaeden_im_einsatz(&pool, e).await, 1);
}
