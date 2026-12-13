//! Eigene Zeichenbegriffe der Organisation (LLH-2579): Stammdaten-Routen `/api/symbol-terms`.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage_json, benutzer_anlegen, einsatz_anlegen, fremde_org_anlegen, login_cookie,
    rolle_setzen, setup, setup_mit_pool,
};

const SPEC: &str = r#"{"v":1,"spec":{"kind":"vehicle-land","organization":"hilfsorganisation"}}"#;

fn gw_san() -> Value {
    json!({
        "kuerzel": "GW-San",
        "name": "Gerätewagen Sanität",
        "suchwoerter": ["Sanität", " gerätewagen ", "SANITÄT", ""],
        "zeichen_spec": SPEC,
    })
}

#[tokio::test]
async fn admin_legt_an_alle_lesen_nur_admin_schreibt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    // Ohne Rolle und ohne Einsatz liest sie keine Stammdaten (StammdatenLeser).
    assert_eq!(
        anfrage_json(&app, "GET", "/api/symbol-terms", &erika, None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    // Als Mitglied eines Einsatzes liest sie, für die Schnellwahl der Lagekarte.
    let einsatz = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, einsatz, erika_id, "mitarbeit").await;

    let (status, angelegt) =
        anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&gw_san())).await;
    assert_eq!(status, StatusCode::CREATED, "{angelegt}");
    assert_eq!(angelegt["kuerzel"], "GW-San");
    // Suchwörter getrimmt, leere verworfen, doppelte ohne Groß/klein entfernt.
    assert_eq!(angelegt["suchwoerter"], json!(["Sanität", "gerätewagen"]));
    assert!(angelegt.get("beschreibung").is_none());

    let (status, liste) = anfrage_json(&app, "GET", "/api/symbol-terms", &erika, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(liste.as_array().unwrap().len(), 1);
    assert_eq!(liste[0]["name"], "Gerätewagen Sanität");

    let (status, _) =
        anfrage_json(&app, "POST", "/api/symbol-terms", &erika, Some(&gw_san())).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let id = angelegt["id"].as_i64().unwrap();
    let pfad = format!("/api/symbol-terms/{id}");
    assert_eq!(
        anfrage_json(&app, "DELETE", &pfad, &erika, None).await.0,
        StatusCode::FORBIDDEN
    );

    let mut neu = gw_san();
    neu["name"] = json!("Gerätewagen Sanitätsdienst");
    neu["beschreibung"] = json!("Zweiter Wagen");
    let (status, ersetzt) = anfrage_json(&app, "PUT", &pfad, &admin, Some(&neu)).await;
    assert_eq!(status, StatusCode::OK, "{ersetzt}");
    assert_eq!(ersetzt["name"], "Gerätewagen Sanitätsdienst");
    assert_eq!(ersetzt["beschreibung"], "Zweiter Wagen");

    assert_eq!(
        anfrage_json(&app, "DELETE", &pfad, &admin, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        anfrage_json(&app, "DELETE", &pfad, &admin, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        anfrage_json(&app, "PUT", &pfad, &admin, Some(&neu)).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn kuerzel_je_org_eindeutig_ohne_gross_klein() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&gw_san()))
            .await
            .0,
        StatusCode::CREATED
    );
    let mut zweit = gw_san();
    zweit["kuerzel"] = json!("gw-san");
    let (status, body) =
        anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&zweit)).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
}

#[tokio::test]
async fn ungueltige_eingaben_sind_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let mut faelle = Vec::new();
    let mut f = gw_san();
    f["kuerzel"] = json!("  ");
    faelle.push(f);
    let mut f = gw_san();
    f["kuerzel"] = json!("X".repeat(21));
    faelle.push(f);
    let mut f = gw_san();
    f["name"] = json!("N".repeat(101));
    faelle.push(f);
    let mut f = gw_san();
    f["suchwoerter"] = json!((0..11).map(|i| format!("w{i}")).collect::<Vec<_>>());
    faelle.push(f);
    let mut f = gw_san();
    f["suchwoerter"] = json!(["s".repeat(41)]);
    faelle.push(f);
    let mut f = gw_san();
    f["zeichen_spec"] = json!(r#"{"v":1,"spec":{"kind":"raumschiff"}}"#);
    faelle.push(f);
    let mut f = gw_san();
    f["beschreibung"] = json!("b".repeat(101));
    faelle.push(f);
    for fall in faelle {
        let (status, body) =
            anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&fall)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{fall} → {body}");
    }
}

#[tokio::test]
async fn hoechstens_200_begriffe_je_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let org_id: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername='admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    for i in 0..200 {
        sqlx::query(
            "INSERT INTO zeichen_begriff (org_id, kuerzel, name, zeichen_spec) VALUES (?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(format!("K{i}"))
        .bind(format!("Begriff {i}"))
        .bind(SPEC)
        .execute(&pool)
        .await
        .unwrap();
    }
    let (status, body) =
        anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&gw_san())).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
}

#[tokio::test]
async fn fremde_org_sieht_und_aendert_nichts() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, angelegt) =
        anfrage_json(&app, "POST", "/api/symbol-terms", &admin, Some(&gw_san())).await;
    let id = angelegt["id"].as_i64().unwrap();

    // Ein System-Admin der fremden Org: nur die Org trennt.
    let (_org, fremd_id) =
        fremde_org_anlegen(&pool, "Fremd-Org", "fremdadmin", "fremdpw12", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(fremd_id)
        .execute(&pool)
        .await
        .unwrap();
    let fremd = login_cookie(&app, "fremdadmin", "fremdpw12").await;
    let (status, liste) = anfrage_json(&app, "GET", "/api/symbol-terms", &fremd, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(liste, json!([]));
    let pfad = format!("/api/symbol-terms/{id}");
    assert_eq!(
        anfrage_json(&app, "PUT", &pfad, &fremd, Some(&gw_san()))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        anfrage_json(&app, "DELETE", &pfad, &fremd, None).await.0,
        StatusCode::NOT_FOUND
    );
    // Dasselbe Kürzel ist in der fremden Org frei.
    assert_eq!(
        anfrage_json(&app, "POST", "/api/symbol-terms", &fremd, Some(&gw_san()))
            .await
            .0,
        StatusCode::CREATED
    );
}
