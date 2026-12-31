//! Integrationstests der Helferstunden (LLH-2115, Teil 1): Vorschau und CSV erst nach dem
//! Abschluss, eine Zeile je Periode, offene Perioden bis zum Abschluss, Kennung aus den
//! Stammdaten. Die Rechnung selbst prüft `crates/lifeline-einsatz/src/helferstunden/tests.rs`.

use axum::http::StatusCode;

use crate::common;
use common::*;

fn pfad(e: i64) -> String {
    format!("/api/incidents/{e}/personnel/volunteer-hours")
}

async fn csv(app: &axum::Router, cookie: &str, e: i64) -> (StatusCode, String, String) {
    let antwort = tower::ServiceExt::oneshot(
        app.clone(),
        axum::http::Request::builder()
            .uri(format!("{}/export", pfad(e)))
            .header("cookie", cookie)
            .body(axum::body::Body::empty())
            .unwrap(),
    )
    .await
    .unwrap();
    let status = antwort.status();
    let art = antwort
        .headers()
        .get("content-type")
        .map(|v| v.to_str().unwrap().to_string())
        .unwrap_or_default();
    let bytes = axum::body::to_bytes(antwort.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, art, String::from_utf8(bytes.to_vec()).unwrap())
}

async fn frueher_alarmiert(app: &axum::Router, admin: &str, e: i64, ep: i64) {
    let basis = format!("/api/incidents/{e}/personnel/{ep}/timeline");
    let (s, z) = anfrage(app, "GET", &basis, admin, None).await;
    assert_eq!(s, StatusCode::OK, "{z:?}");
    let id = z["ereignisse"][0]["id"].as_i64().unwrap();
    let zeit = (chrono::Utc::now() - chrono::Duration::hours(2))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let (s, z) = anfrage(
        app,
        "POST",
        &format!("{basis}/{id}/correct"),
        admin,
        Some(&format!(
            r#"{{"zeitpunkt_at":"{zeit}","grund":"Nachtrag"}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{z:?}");
}

#[tokio::test]
async fn helferstunden_erst_nach_dem_abschluss_mit_marke_und_kennung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    // Beide werden bei der Disposition „alarmiert“: die Periode beginnt und bleibt offen.
    let anna = stammpersonal_disponieren(&app, &admin, e, "Anna").await;
    let bert = stammpersonal_disponieren(&app, &admin, e, "Bert").await;
    let (pid_anna,): (i64,) =
        sqlx::query_as("SELECT personal_id FROM einsatz_personal WHERE id = ?")
            .bind(anna)
            .fetch_one(&pool)
            .await
            .unwrap();
    sqlx::query(
        "INSERT INTO stammdaten_kennung (org_id, herkunft, kennung, personal_id, angelegt_at) \
         SELECT org_id, 'datei', 'A-1', id, '2026-12-01 00:00:00' FROM personal WHERE id = ?",
    )
    .bind(pid_anna)
    .execute(&pool)
    .await
    .unwrap();

    // Die Disposition alarmiert jetzt; zwei Stunden früher, damit die offene Periode vor dem
    // Abschluss beginnt (eine Periode ab dem Abschluss entfällt).
    for ep in [anna, bert] {
        frueher_alarmiert(&app, &admin, e, ep).await;
    }

    let (s, v) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v:?}");
    let (s, _, _) = csv(&app, &admin, e).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");

    let (s, v) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    let personen = v["persons"].as_array().unwrap();
    assert_eq!(personen.len(), 2, "{v:?}");
    assert_eq!(v["without_timeline"], 0);
    assert_eq!(personen[0]["name"], "Anna");
    assert_eq!(personen[0]["personnel_id"], anna);
    assert_eq!(personen[0]["has_source_id"], true);
    assert_eq!(personen[1]["personnel_id"], bert);
    assert_eq!(personen[1]["has_source_id"], false);
    let periode = &personen[0]["periods"][0];
    assert_eq!(periode["until_closure"], true);
    assert_eq!(periode["end_at"], v["closed_at"]);
    assert!(periode["minutes"].as_i64().unwrap() >= 119, "{periode:?}");
    assert_eq!(
        v["minutes"].as_i64().unwrap(),
        personen
            .iter()
            .map(|p| p["minutes"].as_i64().unwrap())
            .sum::<i64>()
    );

    let (s, art, text) = csv(&app, &admin, e).await;
    assert_eq!(s, StatusCode::OK);
    assert!(art.starts_with("text/csv"), "{art}");
    let zeilen: Vec<&str> = text.lines().collect();
    assert_eq!(zeilen[0], "name;beginn;ende;dauer;stunden;vermerk");
    assert_eq!(zeilen.len(), 3, "{text}");
    assert!(zeilen[1].starts_with("\"Anna\";"), "{text}");
    assert!(zeilen[1].ends_with("\"bis Abschluss\""), "{text}");
    assert!(zeilen[2].contains("ohne Kennung"), "{text}");
}
