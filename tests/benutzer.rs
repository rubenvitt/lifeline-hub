use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{anfrage, benutzer_anlegen, fremde_org_anlegen, login_cookie, setup, setup_mit_pool};

#[tokio::test]
async fn liste_ohne_admin_session_ist_401() {
    let app = setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/users")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn nicht_admin_bekommt_403_auf_benutzerliste() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // Admin legt einen normalen Benutzer an.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(
                    r#"{"anzeigename":"Erika","benutzername":"erika","passwort":"erikapw1"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    // Dieser meldet sich an und versucht die Liste zu lesen → 403.
    common::zwang_aufheben("erika").await;
    let erika_cookie = login_cookie(&app, "erika", "erikapw1").await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/users")
                .header(header::COOKIE, erika_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn admin_legt_benutzer_an_und_listet() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie.clone())
                .body(Body::from(
                    r#"{"anzeigename":"Erika Muster","benutzername":"erika","passwort":"erikapw1"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/users")
                .header(header::COOKIE, admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    let liste = json.as_array().unwrap();
    assert_eq!(liste.len(), 2); // admin + erika
}

#[tokio::test]
async fn admin_benutzerliste_enthaelt_totp_aktiviert() {
    // MFA-Status in der Admin-Benutzerliste (LFH-43).
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, json) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    let liste = json.as_array().unwrap();
    assert_eq!(
        liste[0]["totp_aktiviert"], false,
        "frischer Admin ohne Enrollment: totp_aktiviert=false erwartet: {liste:?}"
    );
}

#[tokio::test]
async fn benutzeranzeige_traegt_org_id() {
    // LFH-753: der Client spiegelt Rechte, die an der Org hängen (Frist-PUT nur für den Admin
    // der Einsatz-Org) — dafür trägt jede `BenutzerAnzeige` die `org_id`: das eigene Profil, die
    // Liste und die Antworten von Anlegen und Ändern.
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();

    let (status, me) = anfrage(&app, "GET", "/api/auth/me", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["org_id"], org, "me: {me}");

    let (status, angelegt) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(r#"{"benutzername":"olga","anzeigename":"Olga","passwort":"olgapw123"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{angelegt}");
    assert_eq!(angelegt["org_id"], org, "anlegen: {angelegt}");

    let id = angelegt["id"].as_i64().unwrap();
    let (status, geaendert) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin_cookie,
        Some(r#"{"anzeigename":"Olga O."}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{geaendert}");
    assert_eq!(geaendert["org_id"], org, "patch: {geaendert}");

    let (status, liste) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    for b in liste.as_array().unwrap() {
        assert_eq!(b["org_id"], org, "liste: {b}");
    }
}

#[tokio::test]
async fn doppelter_benutzername_ist_409() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let neu = r#"{"anzeigename":"Admin Zwei","benutzername":"admin","passwort":"adminpw2"}"#;
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(neu))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn zu_kurzes_passwort_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(
                    r#"{"anzeigename":"Kurz","benutzername":"kurz","passwort":"123"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
}

/// LLH-1702, Spec `eingabegrenzen` („Anzeigename eines Kontos ist begrenzt“): ein Zeichen über
/// der Grenze ist 400 mit Feld und Grenze im Text, und es entsteht kein Konto.
#[tokio::test]
async fn anlegen_mit_zu_langem_anzeigenamen_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let max = lifeline_hub::auth::ANZEIGENAME_MAX;

    let body = serde_json::json!({
        "anzeigename": "a".repeat(max + 1),
        "benutzername": "lang",
        "passwort": "langespw1",
    });
    let (status, json) =
        common::anfrage_json(&app, "POST", "/api/users", &admin_cookie, Some(&body)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        json["error"],
        format!("Anzeigename darf höchstens {max} Zeichen lang sein")
    );

    let (_, liste) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    assert!(
        liste
            .as_array()
            .unwrap()
            .iter()
            .all(|b| b["benutzername"] != "lang"),
        "kein Konto bei abgelehntem Namen"
    );
}

/// Genau an der Grenze, in Zeichen gezählt: 200 „ä“ sind 400 Byte und werden angenommen.
#[tokio::test]
async fn anlegen_mit_anzeigename_genau_an_der_grenze_gelingt() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let name = "ä".repeat(lifeline_hub::auth::ANZEIGENAME_MAX);

    let body = serde_json::json!({
        "anzeigename": name,
        "benutzername": "grenze",
        "passwort": "grenzepw1",
    });
    let (status, json) =
        common::anfrage_json(&app, "POST", "/api/users", &admin_cookie, Some(&body)).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["anzeigename"], name);
}

/// Ein abgelehnter PATCH schreibt nichts: Name und Rollen bleiben.
#[tokio::test]
async fn patch_mit_zu_langem_anzeigenamen_ist_400_und_aendert_nichts() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;
    let (_, vorher) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    let vorher = vorher
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == erika_id)
        .cloned()
        .unwrap();

    let max = lifeline_hub::auth::ANZEIGENAME_MAX;
    let body = serde_json::json!({
        "anzeigename": "a".repeat(max + 1),
        "org_rolle": "fuehrungskraft",
    });
    let (status, json) = common::anfrage_json(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        json["error"],
        format!("Anzeigename darf höchstens {max} Zeichen lang sein")
    );

    let (_, nachher) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    let nachher = nachher
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == erika_id)
        .cloned()
        .unwrap();
    assert_eq!(nachher["anzeigename"], vorher["anzeigename"]);
    assert_eq!(nachher["org_rolle"], "keine");
}

#[tokio::test]
async fn letzter_admin_kann_nicht_deaktiviert_werden() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // admin hat id=1 (erster und einziger Benutzer nach Bootstrap).
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users/1/deactivate")
                .header(header::COOKIE, admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn deaktivierter_benutzer_kann_sich_nicht_mehr_anmelden() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // Zweiten Benutzer anlegen (bekommt id=2).
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie.clone())
                .body(Body::from(
                    r#"{"anzeigename":"Erika","benutzername":"erika","passwort":"erikapw1"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    // Deaktivieren.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users/2/deactivate")
                .header(header::COOKIE, admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Login schlägt nun fehl (aktiv = 0).
    let body = r#"{"benutzername":"erika","passwort":"erikapw1"}"#;
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn admin_legt_fuehrungskraft_an_und_org_rolle_erscheint() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(
                    r#"{"anzeigename":"Frieda Führung","benutzername":"frieda","passwort":"friedapw1","org_rolle":"fuehrungskraft"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(json["org_rolle"], "fuehrungskraft");
}

#[tokio::test]
async fn ungueltige_org_rolle_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(
                    r#"{"anzeigename":"X","benutzername":"x","passwort":"xpasswort1","org_rolle":"chef"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
}

// ===== Admin-TOTP-Reset: POST /api/users/{id}/totp/reset (LFH-43) =====

/// Aktiviert TOTP für den durch `cookie` authentifizierten Nutzer über den echten Enroll-Flow
/// (`/api/auth/totp/enroll/start` + `/finish`) — funktioniert für JEDEN angemeldeten Nutzer
/// (nicht nur Admins), da beide Endpunkte `CurrentUser`-gegated sind. Liefert die zehn
/// Klartext-Recovery-Codes.
async fn totp_aktivieren(app: &axum::Router, cookie: &str, passwort: &str) -> Vec<String> {
    let body = format!(r#"{{"passwort":"{passwort}"}}"#);
    let (status, json) = anfrage(
        app,
        "POST",
        "/api/auth/totp/enroll/start",
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let secret = json["secret_base32"].as_str().unwrap().to_string();

    let jetzt = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let code = lifeline_hub::auth::totp::generiere_code(&secret, jetzt)
        .expect("Code-Erzeugung aus dem gerade zurückgegebenen Secret darf nicht scheitern");

    let (status, json) = anfrage(
        app,
        "POST",
        "/api/auth/totp/enroll/finish",
        cookie,
        Some(&format!(r#"{{"code":"{code}"}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    json["recovery_codes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn admin_totp_reset_loescht_secret_aktiviert_recovery_codes_und_sessions() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    // Erika aktiviert TOTP für sich selbst und meldet sich an — eine laufende Session UND ein
    // aktiver zweiter Faktor sind die Ausgangslage vor dem Admin-Reset.
    let erika_cookie = login_cookie(&app, "erika", "erikapw1").await;
    let recovery_codes = totp_aktivieren(&app, &erika_cookie, "erikapw1").await;
    assert_eq!(recovery_codes.len(), 10);

    let (aktiviert_vor, secret_vor): (i64, Option<String>) =
        sqlx::query_as("SELECT totp_aktiviert, totp_secret FROM benutzer WHERE id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktiviert_vor, 1, "Vorbedingung: TOTP muss aktiv sein");
    assert!(
        secret_vor.is_some(),
        "Vorbedingung: Secret muss gesetzt sein"
    );

    // Zweitfaktor gesperrt und ein Schritt verbraucht (LFH-791): der Reset beginnt sauber.
    sqlx::query(
        "UPDATE benutzer SET totp_fehlversuche = 3, totp_gesperrt_bis = 4000000000 WHERE id = ?",
    )
    .bind(erika_id)
    .execute(&pool)
    .await
    .unwrap();

    let recovery_anzahl_vor: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM totp_recovery_code WHERE benutzer_id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(recovery_anzahl_vor, 10);

    let sessions_vor: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM session WHERE benutzer_id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(
        sessions_vor >= 1,
        "Vorbedingung: Erika muss mind. eine laufende Session haben"
    );

    // Admin-Reset.
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/totp/reset"),
        &admin_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["totp_aktiviert"], false);

    let (aktiviert_nach, secret_nach): (i64, Option<String>) =
        sqlx::query_as("SELECT totp_aktiviert, totp_secret FROM benutzer WHERE id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktiviert_nach, 0, "Reset muss totp_aktiviert auf 0 setzen");
    assert!(
        secret_nach.is_none(),
        "Reset muss totp_secret auf NULL setzen"
    );

    let (schritt_nach, fehlversuche_nach, gesperrt_bis_nach): (Option<i64>, i64, Option<i64>) =
        sqlx::query_as(
            "SELECT totp_letzter_schritt, totp_fehlversuche, totp_gesperrt_bis \
             FROM benutzer WHERE id = ?",
        )
        .bind(erika_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        (schritt_nach, fehlversuche_nach, gesperrt_bis_nach),
        (None, 0, None),
        "Reset räumt Replay-Merker und Sperre des zweiten Faktors (LFH-791)"
    );

    let recovery_anzahl_nach: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM totp_recovery_code WHERE benutzer_id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        recovery_anzahl_nach, 0,
        "Reset muss alle Recovery-Codes des Nutzers löschen (keine stale Codes)"
    );

    let sessions_nach: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM session WHERE benutzer_id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        sessions_nach, 0,
        "Reset muss die Sessions des Nutzers invalidieren"
    );
}

#[tokio::test]
async fn admin_totp_reset_ohne_session_ist_401_und_ohne_admin_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    // Ganz ohne Session.
    let (status_ohne_session, _) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/totp/reset"),
        "",
        None,
    )
    .await;
    assert_eq!(status_ohne_session, StatusCode::UNAUTHORIZED);

    // Mit einer Session, aber ohne Admin-Rolle (Erika versucht, sich selbst zurückzusetzen).
    let erika_cookie = login_cookie(&app, "erika", "erikapw1").await;
    let (status_nicht_admin, _) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/totp/reset"),
        &erika_cookie,
        None,
    )
    .await;
    assert_eq!(status_nicht_admin, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn admin_totp_reset_unbekannter_benutzer_ist_404() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/users/999999/totp/reset",
        &admin_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

// ===== Benutzer bearbeiten: PATCH /api/users/{id} (LFH-286) =====

#[tokio::test]
async fn admin_patch_system_rolle_macht_nutzer_zum_admin() {
    // AC: Ein (z. B. OIDC-provisionierter) least-privilege-Nutzer kann nachträglich Admin werden.
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"system_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["system_rolle"], "admin");
}

#[tokio::test]
async fn admin_patch_org_rolle_und_anzeigename() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"org_rolle":"fuehrungskraft","anzeigename":"Erika Neu"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["org_rolle"], "fuehrungskraft");
    assert_eq!(json["anzeigename"], "Erika Neu");
    // Nicht mitgeschickte Felder bleiben unverändert.
    assert_eq!(json["benutzername"], "erika");
    assert_eq!(json["system_rolle"], "keiner");
}

#[tokio::test]
async fn patch_nur_anzeigename_laesst_org_rolle_unveraendert() {
    // Diskriminiert die partielle PATCH-Semantik: ein naives „alle Felder überschreiben"
    // würde org_rolle auf den Default zurücksetzen. Erika startet als Führungskraft.
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "fuehrungskraft").await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"anzeigename":"Nur Name"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["anzeigename"], "Nur Name");
    assert_eq!(
        json["org_rolle"], "fuehrungskraft",
        "org_rolle darf ohne Mitschicken nicht zurückgesetzt werden"
    );
}

#[tokio::test]
async fn patch_reaktiviert_deaktivierten_benutzer() {
    // AC: Ein deaktivierter Benutzer kann wieder aktiviert werden und sich danach anmelden.
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/deactivate"),
        &admin_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"aktiv":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["aktiv"], true);

    // Login gelingt wieder.
    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/login",
        "",
        Some(r#"{"benutzername":"erika","passwort":"erikapw1"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn patch_letzter_admin_downgrade_ist_409() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // admin hat id=1 und ist der einzige aktive Admin.
    let (status, _) = anfrage(
        &app,
        "PATCH",
        "/api/users/1",
        &admin_cookie,
        Some(r#"{"system_rolle":"keiner"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Rolle bleibt unverändert admin.
    let (_, json) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    let admin = json
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == 1)
        .unwrap();
    assert_eq!(admin["system_rolle"], "admin");
}

#[tokio::test]
async fn patch_letzter_admin_deaktivieren_ist_409() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        "/api/users/1",
        &admin_cookie,
        Some(r#"{"aktiv":false}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn patch_admin_downgrade_erlaubt_wenn_zweiter_admin_existiert() {
    // Diskriminiert den Lockout-Guard: mit einem zweiten aktiven Admin ist der Downgrade erlaubt.
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // Zweiten Admin anlegen.
    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(&konto_zwei("admin")),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let zwei_id = json["id"].as_i64().unwrap();

    // Downgrade des zweiten Admins ist jetzt erlaubt (Admin id=1 bleibt).
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{zwei_id}"),
        &admin_cookie,
        Some(r#"{"system_rolle":"keiner"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["system_rolle"], "keiner");
}

#[tokio::test]
async fn patch_ungueltige_system_rolle_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"system_rolle":"chef"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_leerer_anzeigename_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"anzeigename":"   "}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_ohne_admin_ist_403_und_ohne_session_401() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;

    // Ohne Session.
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        "",
        Some(r#"{"anzeigename":"X"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Mit Session, aber ohne Admin-Rolle.
    let erika_cookie = login_cookie(&app, "erika", "erikapw1").await;
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &erika_cookie,
        Some(r#"{"anzeigename":"X"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn patch_unbekannter_benutzer_ist_404() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        "/api/users/999999",
        &admin_cookie,
        Some(r#"{"anzeigename":"X"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

// ===== Lokales Passwort in `BenutzerAnzeige` (LFH-828) =====

/// Die Admin-Endpunkte lesen `BenutzerAnzeige` per SQL statt über `anzeige()`. Geprüft werden
/// beide Wege dort: die Liste und eine Einzelabfrage (`totp/reset`). Konto mit Passwort und
/// SSO-only-Konto stehen nebeneinander, damit eine vertauschte Bind-Reihenfolge auffällt.
#[tokio::test]
async fn admin_endpunkte_liefern_passwort_gesetzt() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let sso_id = benutzer_anlegen(&app, &admin_cookie, "ssokonto", "keine").await;
    sqlx::query("UPDATE benutzer SET passwort_hash = ? WHERE id = ?")
        .bind(lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY)
        .bind(sso_id)
        .execute(&pool)
        .await
        .unwrap();

    let (status, liste) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    let eintrag = |name: &str| {
        liste
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["benutzername"] == name)
            .cloned()
            .unwrap()
    };
    assert_eq!(eintrag("admin")["passwort_gesetzt"], true, "{liste}");
    assert_eq!(eintrag("ssokonto")["passwort_gesetzt"], false, "{liste}");
    assert!(
        !liste
            .to_string()
            .contains(lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY),
        "Sentinel ausgeliefert: {liste}"
    );

    let (status, einzeln) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{sso_id}/totp/reset"),
        &admin_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{einzeln}");
    assert_eq!(einzeln["passwort_gesetzt"], false, "{einzeln}");
}

// ===== Organisation des Zielkontos (LFH-1123) =====

/// Die Liste zeigt nur Konten der eigenen Organisation; ein Konto einer fremden Org fehlt.
#[tokio::test]
async fn liste_zeigt_nur_konten_der_eigenen_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;
    let (_, fremd_id) = fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;

    let (status, json) = anfrage(&app, "GET", "/api/users", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    let ids: Vec<i64> = json
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["id"].as_i64().unwrap())
        .collect();
    assert!(ids.contains(&erika_id), "eigenes Konto fehlt: {ids:?}");
    assert!(!ids.contains(&fremd_id), "fremdes Konto sichtbar: {ids:?}");
}

/// Jede Route mit `{id}` behandelt ein Konto einer fremden Org wie ein unbekanntes (404): sie
/// ändert nichts, beendet keine Sitzung und schreibt keine Admin-Spur.
#[tokio::test]
async fn konto_einer_fremden_org_ist_in_jeder_route_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let (_, fremd_id) = fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    let fremd_cookie = login_cookie(&app, "fremd", "fremdpw12").await;

    for (methode, uri, body) in [
        (
            "PATCH",
            format!("/api/users/{fremd_id}"),
            Some(r#"{"anzeigename":"Übernommen","system_rolle":"admin","aktiv":false}"#),
        ),
        ("POST", format!("/api/users/{fremd_id}/deactivate"), None),
        ("POST", format!("/api/users/{fremd_id}/totp/reset"), None),
    ] {
        let (status, _) = anfrage(&app, methode, &uri, &admin_cookie, body).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{methode} {uri}");
    }

    let (anzeigename, system_rolle, aktiv): (String, String, bool) =
        sqlx::query_as("SELECT anzeigename, system_rolle, aktiv FROM benutzer WHERE id = ?")
            .bind(fremd_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (anzeigename.as_str(), system_rolle.as_str(), aktiv),
        ("fremd", "keiner", true)
    );
    let (status, _) = anfrage(&app, "GET", "/api/auth/me", &fremd_cookie, None).await;
    assert_eq!(status, StatusCode::OK, "Sitzung des fremden Kontos beendet");
    let spur: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(spur, 0);
}

/// Der Aussperr-Schutz zählt die aktiven Admins der Org des Zielkontos: ein Admin einer fremden
/// Org kann die eigene nicht verwalten und darf deshalb nicht mitzählen.
#[tokio::test]
async fn letzter_admin_zaehlt_nur_in_der_eigenen_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let (_, fremd_id) = fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(fremd_id)
        .execute(&pool)
        .await
        .unwrap();

    let (status, _) = anfrage(
        &app,
        "PATCH",
        "/api/users/1",
        &admin_cookie,
        Some(r#"{"system_rolle":"keiner"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = anfrage(&app, "POST", "/api/users/1/deactivate", &admin_cookie, None).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

// ---------- LLH-2223: System-Rolle an einer Instanz mit mehreren Orgs ----------

/// Rumpf für `POST /api/users`: Konto „zwei“ mit der System-Rolle `rolle`. Das Passwort entsteht
/// aus dem Namen wie in `common::benutzer_anlegen`.
fn konto_zwei(rolle: &str) -> String {
    let name = "zwei";
    serde_json::json!({
        "anzeigename": "Zwei",
        "benutzername": name,
        "passwort": format!("{name}-anfang-12"),
        "system_rolle": rolle,
    })
    .to_string()
}

/// Anzahl der Einträge in der Admin-Spur.
async fn spur_eintraege(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit")
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Trägt die Instanz eine zweite Org, legt die Verwaltung einer Org kein Konto als System-Admin
/// an: 403 mit Grund, kein Konto, kein Eintrag in der Admin-Spur.
#[tokio::test]
async fn anlegen_als_admin_ist_bei_zwei_orgs_403() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    let spur_vorher = spur_eintraege(&pool).await;

    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(&konto_zwei("admin")),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(
        json["error"]
            .as_str()
            .is_some_and(|m| m.contains("mehrere Organisationen")),
        "Grund fehlt: {json}"
    );
    let angelegt: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benutzer WHERE benutzername = 'zwei'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(angelegt, 0);
    assert_eq!(spur_eintraege(&pool).await, spur_vorher);

    // Ohne die Rolle legt dieselbe Verwaltung das Konto an.
    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(&konto_zwei("keiner")),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["system_rolle"], "keiner");
}

/// Bei zwei Orgs stellt der PATCH kein Konto von `keiner` auf `admin`; die Rolle bleibt.
#[tokio::test]
async fn patch_zum_admin_ist_bei_zwei_orgs_403() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin_cookie, "erika", "keine").await;
    fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    let spur_vorher = spur_eintraege(&pool).await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika_id}"),
        &admin_cookie,
        Some(r#"{"anzeigename":"Erika M.","system_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(
        json["error"]
            .as_str()
            .is_some_and(|m| m.contains("mehrere Organisationen")),
        "Grund fehlt: {json}"
    );
    let (anzeigename, rolle): (String, String) =
        sqlx::query_as("SELECT anzeigename, system_rolle FROM benutzer WHERE id = ?")
            .bind(erika_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((anzeigename.as_str(), rolle.as_str()), ("erika", "keiner"));
    assert_eq!(spur_eintraege(&pool).await, spur_vorher);
}

/// Nur die Erhöhung zählt: Ein bestehender Admin, dessen Rolle der Dialog unverändert mitschickt,
/// lässt sich bei zwei Orgs weiter bearbeiten, herabstufen und reaktivieren.
#[tokio::test]
async fn bestehender_admin_bleibt_bei_zwei_orgs_bearbeitbar() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    // Zweiter Admin, angelegt solange die Instanz eine Org trägt.
    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(&konto_zwei("admin")),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let zwei_id = json["id"].as_i64().unwrap();
    fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    let uri = format!("/api/users/{zwei_id}");

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &uri,
        &admin_cookie,
        Some(r#"{"anzeigename":"Zwei Neu","system_rolle":"admin","org_rolle":"keine"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(json["anzeigename"], "Zwei Neu");
    assert_eq!(json["system_rolle"], "admin");

    // Deaktivieren und wieder aktivieren: die Rolle bestand schon.
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &uri,
        &admin_cookie,
        Some(r#"{"aktiv":false}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &uri,
        &admin_cookie,
        Some(r#"{"aktiv":true,"system_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(json["aktiv"], true);

    // Herabstufen nimmt Macht weg und bleibt erlaubt.
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &uri,
        &admin_cookie,
        Some(r#"{"system_rolle":"keiner"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(json["system_rolle"], "keiner");

    // Zurück zum Admin ist danach eine neue Vergabe: 403.
    let (status, _) = anfrage(
        &app,
        "PATCH",
        &uri,
        &admin_cookie,
        Some(r#"{"system_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// ---------- LLH-2198: Deaktivieren der letzten aktiven Einsatzleitung ----------

/// erika (Führungskraft) legt einen Einsatz an und ist dessen einzige Einsatzleitung.
async fn erika_leitet(app: &axum::Router, admin: &str, bezeichnung: &str) -> (i64, i64, String) {
    let erika_id = benutzer_anlegen(app, admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(app, &erika, bezeichnung).await;
    (erika_id, e, erika)
}

async fn ist_aktiv(app: &axum::Router, admin: &str, id: i64) -> bool {
    let (s, j) = anfrage(app, "GET", "/api/users", admin, None).await;
    assert_eq!(s, StatusCode::OK);
    j.as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == id)
        .unwrap()["aktiv"]
        == true
}

#[tokio::test]
async fn deaktivieren_der_letzten_einsatzleitung_ist_409_mit_einsaetzen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika, e, _) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["grund"], "letzte_einsatzleitung");
    assert_eq!(j["incidents"][0]["id"], e);
    assert_eq!(j["incidents"][0]["name"], "Hochwasser");
    assert!(ist_aktiv(&app, &admin, erika).await);
}

#[tokio::test]
async fn deaktivieren_mit_bestaetigung_geht_durch() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika, _, _) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika}/deactivate"),
        &admin,
        Some(r#"{"confirmed":true}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(!ist_aktiv(&app, &admin, erika).await);
}

/// LLH-2247: Die Admin-Spur des bestätigten Deaktivierens nennt die Einsätze, die dabei ihre
/// letzte aktive Einsatzleitung verloren haben, im Stand dieses Moments.
#[tokio::test]
async fn deaktivieren_mit_bestaetigung_nennt_die_einsaetze_in_der_admin_spur() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika, e, _) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika}/deactivate"),
        &admin,
        Some(r#"{"confirmed":true}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let detail: Option<String> = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'benutzer_deaktiviert' AND ziel_benutzer_id = ?",
    )
    .bind(erika)
    .fetch_one(&pool)
    .await
    .unwrap();
    let angaben: serde_json::Value = serde_json::from_str(&detail.expect("Angaben")).unwrap();
    assert_eq!(
        angaben["einsaetze"],
        serde_json::json!([{ "id": e, "name": "Hochwasser" }])
    );
}

/// Ohne betroffenen Einsatz bleibt die Spur ohne Angaben wie bisher.
#[tokio::test]
async fn deaktivieren_ohne_einsatz_laesst_die_admin_spur_ohne_angaben() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "fuehrungskraft").await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let detail: Option<String> = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'benutzer_deaktiviert' AND ziel_benutzer_id = ?",
    )
    .bind(erika)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(detail, None);
}

/// LLH-2198/LLH-2247 (M5): Die Leitung eines Spiegels führt die andere Instanz; ihr Fehlen hier
/// sperrt das Deaktivieren nicht.
#[tokio::test]
async fn deaktivieren_der_leitung_eines_spiegels_braucht_keine_bestaetigung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika, e, _) = erika_leitet(&app, &admin, "Hochwasser").await;
    als_spiegel(&pool, e).await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(!ist_aktiv(&app, &admin, erika).await);
}

/// Markiert einen Einsatz von Hand als Spiegel, ohne zweite Instanz: unter dem Merker der
/// Übernahme, wie jede Übergabe (Muster `tests/instanz_spiegel.rs`).
async fn als_spiegel(pool: &sqlx::SqlitePool, einsatz: i64) {
    let mut tx = pool.begin().await.unwrap();
    for sql in [
        "INSERT INTO spiegel_uebernahme (id) VALUES (1)".to_string(),
        format!(
            "INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({einsatz}, 'x/{einsatz}')"
        ),
        "DELETE FROM spiegel_uebernahme".to_string(),
    ] {
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .execute(&mut *tx)
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();
}

#[tokio::test]
async fn deaktivieren_ohne_laufenden_einsatz_braucht_keine_bestaetigung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika_id, e, erika) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &erika,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn deaktivieren_neben_zweiter_aktiver_leitung_braucht_keine_bestaetigung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika_id, e, erika) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/members/1"),
        &erika,
        Some(r#"{"einsatz_rolle":"einsatzleitung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn patch_aktiv_false_an_letzter_einsatzleitung_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (erika, _, _) = erika_leitet(&app, &admin, "Hochwasser").await;
    let (s, j) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{erika}"),
        &admin,
        Some(r#"{"aktiv":false}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["grund"], "letzte_einsatzleitung");
    assert!(ist_aktiv(&app, &admin, erika).await);
}

/// LLH-2358 (ADR-0140): Ändert die Benutzerverwaltung die System-Rolle, fällt die Markierung „am
/// Server vergeben“, und der Hub entscheidet wieder über die Rolle. Andere Änderungen lassen sie.
#[tokio::test]
async fn rollenaenderung_in_der_verwaltung_hebt_die_vergabe_am_server_auf() {
    let (app, pool) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let (status, angelegt) = anfrage(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(r#"{"benutzername":"olga","anzeigename":"Olga","passwort":"olgapw123"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{angelegt}");
    let id = angelegt["id"].as_i64().unwrap();
    lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&pool, "olga")
        .await
        .unwrap();
    let markiert = || async {
        sqlx::query_scalar::<_, i64>("SELECT system_rolle_am_server FROM benutzer WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    assert_eq!(markiert().await, 1);

    let (status, v) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin_cookie,
        Some(r#"{"anzeigename":"Olga O.","system_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(markiert().await, 1, "Rolle unverändert: Markierung bleibt");

    let (status, v) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin_cookie,
        Some(r#"{"system_rolle":"keiner"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["system_rolle"], "keiner", "{v}");
    assert_eq!(markiert().await, 0);
}

// --- Schalter „Neue Oberfläche“ je Benutzer (Lebenslinie, Etappen 1 und 2) ---

/// Legt „erika“ an und hebt den Änderungszwang auf; liefert ihre Id.
async fn erika_anlegen(app: &axum::Router, admin: &str) -> i64 {
    let (status, angelegt) = anfrage(
        app,
        "POST",
        "/api/users",
        admin,
        Some(r#"{"benutzername":"erika","anzeigename":"Erika","passwort":"erikapw123"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{angelegt}");
    assert_eq!(angelegt["neue_oberflaeche"], false, "anlegen: {angelegt}");
    common::zwang_aufheben("erika").await;
    angelegt["id"].as_i64().unwrap()
}

#[tokio::test]
async fn neue_oberflaeche_ist_ohne_zutun_aus() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    erika_anlegen(&app, &admin).await;

    let (_, me) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(me["neue_oberflaeche"], false, "me: {me}");
    let (_, liste) = anfrage(&app, "GET", "/api/users", &admin, None).await;
    for b in liste.as_array().unwrap() {
        assert_eq!(b["neue_oberflaeche"], false, "liste: {b}");
    }
}

#[tokio::test]
async fn admin_setzt_neue_oberflaeche_und_die_person_sieht_sie() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;
    let pfad = format!("/api/users/{id}");

    let (status, geaendert) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{geaendert}");
    assert_eq!(geaendert["neue_oberflaeche"], true);
    assert_eq!(geaendert["anzeigename"], "Erika");

    let erika = login_cookie(&app, "erika", "erikapw123").await;
    let (_, me) = anfrage(&app, "GET", "/api/auth/me", &erika, None).await;
    assert_eq!(me["neue_oberflaeche"], true, "me: {me}");

    // Eine Änderung ohne das Feld lässt den Schalter stehen.
    let (_, umbenannt) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"anzeigename":"Erika E."}"#),
    )
    .await;
    assert_eq!(umbenannt["neue_oberflaeche"], true, "{umbenannt}");

    let (_, aus) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(r#"{"neue_oberflaeche":false}"#),
    )
    .await;
    assert_eq!(aus["neue_oberflaeche"], false, "{aus}");
}

#[tokio::test]
async fn neue_oberflaeche_setzt_nur_ein_admin() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;
    let erika = login_cookie(&app, "erika", "erikapw123").await;

    let (status, antwort) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &erika,
        Some(r#"{"neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{antwort}");
}

/// Der Wert bleibt auf dieser Instanz: die Stammdaten-Lieferung führt das Feld nicht, und das
/// Umschalten erzeugt keine neue Änderung im Log.
#[tokio::test]
async fn neue_oberflaeche_reist_nicht_in_den_stammdaten_mit() {
    use lifeline_hub::instanz::stammdaten::liefern::{nachlieferung, Budget, Empfaenger};
    use lifeline_hub::instanz::stammdaten::StammdatenArt;

    let (app, pool) = setup_mit_pool().await;
    lifeline_hub::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let stand = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT COALESCE(MAX(stand), 0) FROM stammdaten_aenderung WHERE art = 'konto'",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    let vorher = stand().await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin,
        Some(r#"{"neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(stand().await, vorher, "keine Änderung an die Gegenseite");

    let mut conn = pool.acquire().await.unwrap();
    let lieferung = nachlieferung(
        &mut conn,
        org,
        0,
        &mut Budget::neu(1 << 20),
        &StammdatenArt::ALLE.into_iter().collect(),
        &Empfaenger {
            kopplung_org_id: 0,
            age: None,
            datentraeger_bestaetigt: false,
        },
    )
    .await
    .unwrap();
    let json = serde_json::to_string(&lieferung.zeilen).unwrap();
    assert!(json.contains("erika"), "das Konto selbst reist mit: {json}");
    assert!(!json.contains("neue_oberflaeche"), "{json}");
}

/// Name und Rollen eines Kontos vom Hub führt der Hub; der Schalter gehört dieser Instanz.
#[tokio::test]
async fn neue_oberflaeche_geht_auch_beim_konto_vom_hub() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;
    konto_vom_hub(&pool, id).await;

    let (status, geaendert) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin,
        Some(r#"{"neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{geaendert}");
    assert_eq!(geaendert["neue_oberflaeche"], true);
}

/// Name und Schalter in einem PATCH: beide gehen über den gemeinsamen Schreibweg.
#[tokio::test]
async fn name_und_neue_oberflaeche_in_einem_patch_setzen_beides() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;

    let (status, geaendert) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin,
        Some(r#"{"anzeigename":"Erika E.","neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{geaendert}");
    assert_eq!(geaendert["anzeigename"], "Erika E.", "{geaendert}");
    assert_eq!(geaendert["neue_oberflaeche"], true, "{geaendert}");
}

/// Beim Konto vom Hub lehnt der Schreibschutz den ganzen PATCH ab, auch den Schalter darin.
#[tokio::test]
async fn name_und_neue_oberflaeche_am_konto_vom_hub_sind_409() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = erika_anlegen(&app, &admin).await;
    konto_vom_hub(&pool, id).await;

    let (status, antwort) = anfrage(
        &app,
        "PATCH",
        &format!("/api/users/{id}"),
        &admin,
        Some(r#"{"anzeigename":"Erika E.","neue_oberflaeche":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{antwort}");
    let an: bool = sqlx::query_scalar("SELECT neue_oberflaeche FROM benutzer WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(!an, "der Schalter bleibt aus");
}

/// Markiert ein Konto wie nach einer Übernahme vom Hub; die Kopplung selbst braucht der Test nicht.
async fn konto_vom_hub(pool: &sqlx::SqlitePool, id: i64) {
    let mut conn = pool.acquire().await.unwrap();
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO stammdaten_herkunft \
         (kopplung_org_id, org_id, art, fremder_schluessel, lokaler_schluessel) \
         SELECT 7, org_id, 'konto', '4', CAST(id AS TEXT) FROM benutzer WHERE id = ?",
    )
    .bind(id)
    .execute(&mut *conn)
    .await
    .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&mut *conn)
        .await
        .unwrap();
}
