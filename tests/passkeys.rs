//! Passkeys sehen und entfernen, im Profil und in der Benutzerverwaltung (LLH-2174).
//!
//! Die Passkey-Zeilen entstehen per SQL mit Platzhalter-Blobs: Liste und Entfernen lesen
//! `passkey_json` nicht. Die Passkey-Pflicht steht in `tests/instanz_stammdaten.rs`.

use axum::http::StatusCode;
use serde_json::Value;

use crate::common::{anfrage, benutzer_anlegen, fremde_org_anlegen, login_cookie, setup_mit_pool};

async fn passkey(pool: &sqlx::SqlitePool, benutzer: i64, nr: u8, label: Option<&str>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key, label) \
         VALUES (?, ?, x'00', ?) RETURNING id",
    )
    .bind(benutzer)
    .bind(vec![nr, 7])
    .bind(label)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn anzahl(pool: &sqlx::SqlitePool, benutzer: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = ?")
        .bind(benutzer)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn sitzungen(pool: &sqlx::SqlitePool, benutzer: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM session WHERE benutzer_id = ?")
        .bind(benutzer)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn me_status(app: &axum::Router, cookie: &str) -> StatusCode {
    anfrage(app, "GET", "/api/auth/me", cookie, None).await.0
}

#[tokio::test]
async fn liste_zeigt_eigene_passkeys() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let anna = benutzer_anlegen(&app, &admin, "annaanna", "keine").await;
    let eigener = passkey(&pool, max, 1, Some("Büro-Laptop")).await;
    passkey(&pool, anna, 2, Some("fremd")).await;
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (s, v) = anfrage(&app, "GET", "/api/auth/passkeys", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v.as_array().unwrap();
    assert_eq!(liste.len(), 1, "{v}");
    assert_eq!(liste[0]["id"], eigener);
    assert_eq!(liste[0]["label"], "Büro-Laptop");
    assert!(liste[0]["created_at"].is_string());
    assert_eq!(liste[0]["last_used_at"], Value::Null);
    assert!(liste[0].get("public_key").is_none());
}

#[tokio::test]
async fn entfernen_nimmt_den_passkey() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let id = passkey(&pool, max, 1, None).await;
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/auth/passkeys/{id}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passkeys_removed"], 1);
    assert_eq!(v["sessions_ended"], 0);
    assert_eq!(anzahl(&pool, max).await, 0);
}

#[tokio::test]
async fn entfernen_fremder_id_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let anna = benutzer_anlegen(&app, &admin, "annaanna", "keine").await;
    let fremd = passkey(&pool, anna, 2, None).await;
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    for id in [fremd, 9999] {
        let (s, _) = anfrage(
            &app,
            "DELETE",
            &format!("/api/auth/passkeys/{id}"),
            &cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    }
    assert_eq!(anzahl(&pool, anna).await, 1);
    assert_eq!(anzahl(&pool, max).await, 0);
}

#[tokio::test]
async fn entfernen_mit_end_sessions_beendet_andere_sitzungen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let id = passkey(&pool, max, 1, None).await;
    let eigene = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let andere = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    assert_eq!(sitzungen(&pool, max).await, 2);
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/auth/passkeys/{id}?end_sessions=true"),
        &eigene,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["sessions_ended"], 1);
    assert_eq!(me_status(&app, &eigene).await, StatusCode::OK);
    assert_eq!(me_status(&app, &andere).await, StatusCode::UNAUTHORIZED);
    assert_eq!(sitzungen(&pool, max).await, 1);
}

#[tokio::test]
async fn entfernen_mit_end_sessions_ist_eine_transaktion() {
    // Scheitert das Beenden der Sitzungen, bleibt auch der Passkey (Spec: „in derselben
    // Transaktion“). Sonst wäre er weg, die Sitzungen liefen weiter, und ein Wiederholen gäbe 404.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let id = passkey(&pool, max, 1, None).await;
    let eigene = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let andere = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    sqlx::query(
        "CREATE TRIGGER sitzungsende_scheitert BEFORE DELETE ON session \
         BEGIN SELECT RAISE(ABORT, 'Sitzungsende im Test gesperrt'); END",
    )
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/auth/passkeys/{id}?end_sessions=true"),
        &eigene,
        None,
    )
    .await;
    assert_ne!(s, StatusCode::OK, "{v}");
    assert_eq!(anzahl(&pool, max).await, 1, "Passkey bleibt");
    assert_eq!(me_status(&app, &andere).await, StatusCode::OK);
    let spur: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM auth_audit WHERE ereignis = 'passkey_entfernt'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(spur, 0, "keine Spur ohne Wirkung");
}

#[tokio::test]
async fn entfernen_ohne_end_sessions_laesst_sitzungen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let id = passkey(&pool, max, 1, None).await;
    let eigene = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let andere = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/auth/passkeys/{id}"),
        &eigene,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["sessions_ended"], 0);
    assert_eq!(me_status(&app, &andere).await, StatusCode::OK);
}

#[tokio::test]
async fn entfernen_steht_im_zugangsprotokoll() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let id = passkey(&pool, max, 1, None).await;
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    anfrage(
        &app,
        "DELETE",
        &format!("/api/auth/passkeys/{id}"),
        &cookie,
        None,
    )
    .await;
    let zeilen: Vec<(Option<String>, Option<i64>, String)> = sqlx::query_as(
        "SELECT benutzername, benutzer_id, provider FROM auth_audit \
         WHERE ereignis = 'passkey_entfernt'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![(
            Some("maxmuster".to_string()),
            Some(max),
            "webauthn".to_string()
        )]
    );
}

#[tokio::test]
async fn admin_entfernt_alle_und_admin_spur() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    passkey(&pool, max, 1, Some("a")).await;
    let zweiter = passkey(&pool, max, 2, Some("b")).await;
    let maxs = login_cookie(&app, "maxmuster", "maxmusterpw1").await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/users/{max}/passkeys"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 2);

    // Einzeln, ohne Sitzungen zu beenden.
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys/{zweiter}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passkeys_removed"], 1);
    assert_eq!(v["sessions_ended"], 0);
    assert_eq!(me_status(&app, &maxs).await, StatusCode::OK);
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys/{zweiter}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // Alle, mit Sitzungen.
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys?end_sessions=true"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passkeys_removed"], 1);
    assert_eq!(v["sessions_ended"], 1);
    assert_eq!(anzahl(&pool, max).await, 0);
    assert_eq!(me_status(&app, &maxs).await, StatusCode::UNAUTHORIZED);
    let details: Vec<String> = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'passkeys_entfernt' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        details,
        vec![
            r#"{"passkeys_entfernt":1,"sitzungen_beendet":0}"#.to_string(),
            r#"{"passkeys_entfernt":1,"sitzungen_beendet":1}"#.to_string(),
        ]
    );

    // Ohne Passkeys: 200 mit 0, keine weitere Spur.
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passkeys_removed"], 0);
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit WHERE aktion = 'passkeys_entfernt'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(n, 2);
}

#[tokio::test]
async fn admin_alle_entfernen_ohne_passkeys_beendet_trotzdem_die_sitzungen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    let maxs = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys?end_sessions=true"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passkeys_removed"], 0);
    assert_eq!(v["sessions_ended"], 1);
    assert_eq!(me_status(&app, &maxs).await, StatusCode::UNAUTHORIZED);
    let details: Vec<String> = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'passkeys_entfernt' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(details, vec![r#"{"sitzungen_beendet":1}"#.to_string()]);
}

#[tokio::test]
async fn admin_routen_am_eigenen_konto_sind_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let ich: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let id = passkey(&pool, ich, 1, None).await;
    for (methode, uri) in [
        ("GET", format!("/api/users/{ich}/passkeys")),
        (
            "DELETE",
            format!("/api/users/{ich}/passkeys/{id}?end_sessions=true"),
        ),
        (
            "DELETE",
            format!("/api/users/{ich}/passkeys?end_sessions=true"),
        ),
    ] {
        let (s, v) = anfrage(&app, methode, &uri, &admin, None).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{methode} {uri}: {v}");
        assert_eq!(
            v["error"], "Die eigenen Passkeys werden im Profil verwaltet.",
            "{methode} {uri}"
        );
    }
    assert_eq!(anzahl(&pool, ich).await, 1);
    assert_eq!(me_status(&app, &admin).await, StatusCode::OK);
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit WHERE aktion = 'passkeys_entfernt'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn admin_fremde_org_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_org, fremd) =
        fremde_org_anlegen(&pool, "Fremde", "fremdling", "fremdpw12", "keine").await;
    let id = passkey(&pool, fremd, 1, None).await;
    for (methode, uri) in [
        ("GET", format!("/api/users/{fremd}/passkeys")),
        ("DELETE", format!("/api/users/{fremd}/passkeys/{id}")),
        ("DELETE", format!("/api/users/{fremd}/passkeys")),
    ] {
        let (s, _) = anfrage(&app, methode, &uri, &admin, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{methode} {uri}");
    }
    assert_eq!(anzahl(&pool, fremd).await, 1);
}

#[tokio::test]
async fn admin_routen_brauchen_den_admin() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    passkey(&pool, max, 1, None).await;
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/users/{max}/passkeys"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/users/{max}/passkeys"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(anzahl(&pool, max).await, 1);
}

#[tokio::test]
async fn benutzerliste_nennt_passkey_anzahl() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let max = benutzer_anlegen(&app, &admin, "maxmuster", "keine").await;
    passkey(&pool, max, 1, None).await;
    passkey(&pool, max, 2, None).await;
    let (s, v) = anfrage(&app, "GET", "/api/users", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zaehler = |name: &str| {
        v.as_array()
            .unwrap()
            .iter()
            .find(|b| b["benutzername"] == name)
            .unwrap()["passkey_anzahl"]
            .as_i64()
    };
    assert_eq!(zaehler("maxmuster"), Some(2));
    assert_eq!(zaehler("admin"), Some(0));
    let cookie = login_cookie(&app, "maxmuster", "maxmusterpw1").await;
    let (_, me) = anfrage(&app, "GET", "/api/auth/me", &cookie, None).await;
    assert_eq!(me["passkey_anzahl"], 2, "{me}");
}
