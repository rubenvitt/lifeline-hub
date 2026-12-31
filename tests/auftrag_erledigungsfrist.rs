//! Zweite Frist am Auftrag und Rücknahmen (LLH-2743): „Erledigen bis“ macht einen quittierten,
//! nicht vollzogenen Auftrag überfällig und alarmiert; Quittung, Vollzug und Abnahme lassen sich
//! mit Vermerk im ETB zurücknehmen, nur nicht am aufgehobenen Auftrag.
use axum::http::StatusCode;
use chrono::{Duration, Utc};
use lifeline_hub::erinnerung::scheduler::tick_einmal;
use lifeline_hub::zeit;
use serde_json::{json, Value};

use crate::common;
use common::{anfrage, einsatz_anlegen, login_cookie, setup_mit_pool_und_live, system_etb_inhalte};

fn in_minuten(m: i64) -> String {
    zeit::formatiere_utc(Utc::now() + Duration::minutes(m))
}

fn funktion(t: &str) -> Value {
    json!({ "empfaenger_typ": "funktion", "funktion_text": t })
}

async fn post(app: &axum::Router, c: &str, pfad: &str, body: Option<Value>) -> (StatusCode, Value) {
    let body = body.map(|b| b.to_string());
    anfrage(app, "POST", pfad, c, body.as_deref()).await
}

async fn erteilen(app: &axum::Router, c: &str, e: i64, body: Value) -> Value {
    let (s, j) = post(app, c, &format!("/api/incidents/{e}/tasks"), Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{j}");
    j
}

async fn detail(app: &axum::Router, c: &str, e: i64, aid: i64) -> Value {
    let (s, j) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/tasks/{aid}"),
        c,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    j
}

fn id(v: &Value) -> i64 {
    v["id"].as_i64().unwrap()
}

/// Status und Fälligkeit der jüngsten Auto-Frist zum Bezug.
async fn auto_frist(pool: &sqlx::SqlitePool, bezug: &str, aid: i64) -> Option<(String, String)> {
    sqlx::query_as(
        "SELECT status, faellig_at FROM erinnerung \
         WHERE quelle = 'auto_frist' AND bezug_typ = ? AND bezug_id = ? \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(bezug)
    .bind(aid)
    .fetch_optional(pool)
    .await
    .unwrap()
}

async fn vollziehen(app: &axum::Router, c: &str, e: i64, aid: i64) {
    let (s, j) = post(
        app,
        c,
        &format!("/api/incidents/{e}/tasks/{aid}/execution"),
        Some(json!({ "status": "vollzogen", "vollzugsmeldung": "Sandsäcke liegen" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn erledigungsfrist_vor_quittierfrist_ist_422() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, j) = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks"),
        Some(json!({
            "auftrag_text": "Deich sichern",
            "frist_at": in_minuten(30),
            "erledigungsfrist_at": in_minuten(20),
            "empfaenger": [funktion("Nord")]
        })),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");

    // Gleich spät ist erlaubt.
    let frist = in_minuten(30);
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({
            "auftrag_text": "Deich sichern",
            "frist_at": frist,
            "erledigungsfrist_at": frist,
            "empfaenger": [funktion("Nord")]
        }),
    )
    .await;
    assert_eq!(a["erledigungsfrist_at"], json!(frist));
    assert_eq!(a["fristen_aenderbar"], true);
}

/// AK 1: quittiert, nicht vollzogen, Erledigungsfrist abgelaufen → überfällig, Alarm.
#[tokio::test]
async fn quittierter_auftrag_wird_nach_der_erledigungsfrist_ueberfaellig_und_alarmiert() {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({
            "auftrag_text": "Sandsäcke zum Deich bringen",
            "frist_at": in_minuten(-30),
            "erledigungsfrist_at": in_minuten(-10),
            "empfaenger": [funktion("Nord")]
        }),
    )
    .await;
    let aid = id(&a);
    let zeile = id(&a["empfaenger"][0]);
    let (_, titel): (String, String) = sqlx::query_as(
        "SELECT status, titel FROM erinnerung WHERE bezug_typ = 'auftrag_erledigung' AND bezug_id = ?",
    )
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(titel, "Auftrag #1 Erledigungsfrist");

    let (s, _) = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks/{aid}/recipients/{zeile}/acknowledge"),
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let d = detail(&app, &admin, e, aid).await;
    assert_eq!(d["quittierfrist_ueberschritten"], false, "{d}");
    assert_eq!(d["erledigungsfrist_ueberschritten"], true, "{d}");
    assert_eq!(d["ist_ueberfaellig"], true, "{d}");
    assert_eq!(
        auto_frist(&pool, "auftrag", aid).await.unwrap().0,
        "erledigt",
        "Quittierfrist ist mit der Quittung zu"
    );

    tick_einmal(&pool, &live, Utc::now()).await;
    let alarme: Vec<(Option<String>,)> = sqlx::query_as(
        "SELECT erledigt_at FROM benachrichtigung \
         WHERE art = 'auftrag_ueberfaellig' AND bezug_typ = 'auftrag' AND bezug_id = ? \
           AND stufe = 'alarm'",
    )
    .bind(aid)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(!alarme.is_empty(), "Erledigungsfrist alarmiert");
    assert!(alarme.iter().all(|a| a.0.is_none()), "{alarme:?}");

    // Der Vollzug beendet Frist und Alarm.
    vollziehen(&app, &admin, e, aid).await;
    let d = detail(&app, &admin, e, aid).await;
    assert_eq!(d["ist_ueberfaellig"], false, "{d}");
    assert_eq!(
        auto_frist(&pool, "auftrag_erledigung", aid)
            .await
            .unwrap()
            .0,
        "erledigt"
    );
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM benachrichtigung WHERE art = 'auftrag_ueberfaellig' \
           AND bezug_id = ? AND stufe = 'alarm' AND erledigt_at IS NULL",
    )
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(offen, 0, "für alle erledigt");

    // Die Rücknahme des Vollzugs öffnet die Frist wieder, der Auftrag ist wieder überfällig.
    let (s, j) = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks/{aid}/execution/undo"),
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["vollzug_status"], "offen", "{j}");
    assert!(j["vollzugsmeldung"].is_null(), "{j}");
    assert_eq!(j["ist_ueberfaellig"], true, "{j}");
    assert_eq!(
        auto_frist(&pool, "auftrag_erledigung", aid)
            .await
            .unwrap()
            .0,
        "offen"
    );
    let vermerke = system_etb_inhalte(&app, &admin, e).await;
    assert!(
        vermerke
            .iter()
            .any(|v| v.starts_with("Vollzugsmeldung zu Auftrag #1 zurückgenommen (gemeldet ")),
        "{vermerke:?}"
    );
}

/// AK 2: Versehentliche Quittung zurückgenommen, das Tagebuch nennt beides.
#[tokio::test]
async fn quittung_zuruecknehmen_vermerkt_im_etb_und_oeffnet_die_quittierfrist() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let frist = in_minuten(30);
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({
            "auftrag_text": "Sandsäcke zum Deich bringen",
            "frist_at": frist,
            "empfaenger": [funktion("Nord")]
        }),
    )
    .await;
    let aid = id(&a);
    let zeile = id(&a["empfaenger"][0]);
    let undo = format!("/api/incidents/{e}/tasks/{aid}/recipients/{zeile}/undo");

    let (s, _) = post(&app, &admin, &undo, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "unquittiert");

    post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks/{aid}/recipients/{zeile}/acknowledge"),
        None,
    )
    .await;
    assert_eq!(
        auto_frist(&pool, "auftrag", aid).await.unwrap().0,
        "erledigt"
    );

    let (s, j) = post(&app, &admin, &undo, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(j["empfaenger"][0]["quittiert_at"].is_null(), "{j}");
    assert_eq!(j["quittiert_anzahl"], 0, "{j}");
    assert_eq!(j["berichtigbar"], true, "wieder unquittiert");
    assert_eq!(
        auto_frist(&pool, "auftrag", aid).await,
        Some(("offen".into(), frist)),
        "Quittierfrist mahnt wieder"
    );
    let vermerke = system_etb_inhalte(&app, &admin, e).await;
    let vermerk = vermerke
        .iter()
        .find(|v| v.starts_with("Quittung zu Auftrag #1 zurückgenommen: Nord, quittiert "))
        .unwrap_or_else(|| panic!("{vermerke:?}"));
    assert!(vermerk.ends_with('.'), "{vermerk}");
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/etb"),
        &admin,
        None,
    )
    .await;
    let eintrag = etb
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["inhalt"] == json!(vermerk))
        .unwrap();
    assert_eq!(
        eintrag["auftrag_id"],
        json!(aid),
        "verweist auf den Auftrag"
    );

    // Eine Zeile, die die Helfer-App beantwortet hat, behält ihre Quittung.
    post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks/{aid}/recipients/{zeile}/acknowledge"),
        None,
    )
    .await;
    sqlx::query("UPDATE auftrag_empfaenger SET angenommen_at = quittiert_at WHERE id = ?")
        .bind(zeile)
        .execute(&pool)
        .await
        .unwrap();
    let (s, j) = post(&app, &admin, &undo, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
}

#[tokio::test]
async fn abnahme_vor_vollzug_zuruecknehmen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({ "auftrag_text": "Deich sichern", "empfaenger": [funktion("Nord")] }),
    )
    .await;
    let aid = id(&a);
    let pfad = |rest: &str| format!("/api/incidents/{e}/tasks/{aid}/{rest}");

    let (s, _) = post(&app, &admin, &pfad("accept/undo"), None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "nicht abgenommen");
    let (s, _) = post(&app, &admin, &pfad("execution/undo"), None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "nicht vollzogen");

    // In Bearbeitung, dann vollzogen: die Rücknahme führt nach „In Bearbeitung“ zurück.
    post(
        &app,
        &admin,
        &pfad("execution"),
        Some(json!({ "status": "in_arbeit" })),
    )
    .await;
    vollziehen(&app, &admin, e, aid).await;
    let (s, _) = post(&app, &admin, &pfad("accept"), None).await;
    assert_eq!(s, StatusCode::OK);

    let (s, _) = post(&app, &admin, &pfad("execution/undo"), None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "erst die Abnahme");

    let (s, j) = post(&app, &admin, &pfad("accept/undo"), None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["bearbeitungsstatus"], "vollzogen", "{j}");
    assert!(j["abgenommen_at"].is_null(), "{j}");

    let (s, j) = post(&app, &admin, &pfad("execution/undo"), None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["bearbeitungsstatus"], "in_arbeit", "{j}");

    let vermerke = system_etb_inhalte(&app, &admin, e).await;
    assert!(
        vermerke
            .iter()
            .any(|v| v.starts_with("Abnahme von Auftrag #1 zurückgenommen (abgenommen ")),
        "{vermerke:?}"
    );
}

/// AK 3: Ein aufgehobener Auftrag nimmt keine Rücknahme an.
#[tokio::test]
async fn aufgehobener_auftrag_nimmt_keine_ruecknahme_an() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({ "auftrag_text": "Deich sichern", "empfaenger": [funktion("Nord")] }),
    )
    .await;
    let aid = id(&a);
    let zeile = id(&a["empfaenger"][0]);
    let pfad = |rest: &str| format!("/api/incidents/{e}/tasks/{aid}/{rest}");
    post(
        &app,
        &admin,
        &pfad(&format!("recipients/{zeile}/acknowledge")),
        None,
    )
    .await;
    vollziehen(&app, &admin, e, aid).await;
    let (s, _) = post(
        &app,
        &admin,
        &pfad("void"),
        Some(json!({ "grund": "Lage geändert" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let vorher = system_etb_inhalte(&app, &admin, e).await.len();
    for rest in [
        format!("recipients/{zeile}/undo"),
        "execution/undo".into(),
        "accept/undo".into(),
    ] {
        let (s, j) = post(&app, &admin, &pfad(&rest), None).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{rest}: {j}");
    }
    assert_eq!(system_etb_inhalte(&app, &admin, e).await.len(), vorher);
}

/// Nach der ersten Quittung bleiben bis zum Vollzug nur die Fristen änderbar (Ruben 30.12.).
#[tokio::test]
async fn fristen_bleiben_nach_der_quittung_bis_zum_vollzug_aenderbar() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let a = erteilen(
        &app,
        &admin,
        e,
        json!({
            "auftrag_text": "Deich sichern",
            "frist_at": in_minuten(30),
            "empfaenger": [funktion("Nord"), funktion("Süd")]
        }),
    )
    .await;
    let aid = id(&a);
    let zeile = id(&a["empfaenger"][0]);
    post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/tasks/{aid}/recipients/{zeile}/acknowledge"),
        None,
    )
    .await;
    let patch = |body: Value| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            anfrage(
                &app,
                "PATCH",
                &format!("/api/incidents/{e}/tasks/{aid}"),
                &admin,
                Some(&body.to_string()),
            )
            .await
        }
    };

    let (s, _) = patch(json!({ "auftrag_text": "anders" })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, _) =
        patch(json!({ "auftrag_text": "anders", "erledigungsfrist_at": in_minuten(90) })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "nur Fristen");
    let (s, _) = patch(json!({ "erledigungsfrist_at": in_minuten(10) })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "vor der Quittierfrist");

    let erledigen = in_minuten(90);
    let (s, j) = patch(json!({ "erledigungsfrist_at": erledigen })).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["erledigungsfrist_at"], json!(erledigen));
    assert_eq!(j["berichtigbar"], false, "{j}");
    assert_eq!(j["fristen_aenderbar"], true, "{j}");
    assert_eq!(
        auto_frist(&pool, "auftrag_erledigung", aid).await,
        Some(("offen".into(), erledigen))
    );
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/etb"),
        &admin,
        None,
    )
    .await;
    let geaendert: Vec<&str> = etb
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|x| x["inhalt"].as_str())
        .filter(|t| t.starts_with("Auftrag #1 geändert: Erledigungsfrist "))
        .collect();
    assert_eq!(geaendert.len(), 1, "{etb}");
    assert!(
        geaendert[0].ends_with("(vorher keine)."),
        "{}",
        geaendert[0]
    );

    vollziehen(&app, &admin, e, aid).await;
    let (s, _) = patch(json!({ "erledigungsfrist_at": in_minuten(120) })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "nach dem Vollzug");
    assert_eq!(
        detail(&app, &admin, e, aid).await["fristen_aenderbar"],
        false
    );
}
