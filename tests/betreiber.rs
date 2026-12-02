//! Betreiberrolle (LLH-2222, ADR-0135): Die Routen, die für den ganzen Server wirken, verlangen
//! den Betreiber. Ohne `--betreiber` ist das an einer Ein-Org-Instanz jeder System-Admin, an einer
//! Mehr-Org-Instanz niemand; mit `--betreiber` nur die genannten Admins.

use axum::http::StatusCode;
use lifeline_hub::auth::betreiber::Betreiber;
use serde_json::Value;

use crate::common::{self, anfrage, login_cookie};

/// Alle 19 instanzweiten Routen (ADR-0116, Bestandsaufnahme 30.11.2026) mit einem Rumpf, der die
/// Prüfung erreicht. Die Rolle prüft ein Extractor vor Pfad und Rumpf.
const INSTANZWEIT: &[(&str, &str, Option<&str>)] = &[
    // Sicherung, Server
    ("GET", "/api/backup", None),
    ("GET", "/api/system/storage", None),
    // Anmeldewege
    (
        "PUT",
        "/api/auth/providers/passwort",
        Some(r#"{"aktiviert":true}"#),
    ),
    // Karten-Registry: Online-Quellen
    ("POST", "/api/map/online-sources", Some("{}")),
    ("GET", "/api/map/online-sources/catalog", None),
    ("PATCH", "/api/map/online-sources/999", Some("{}")),
    ("DELETE", "/api/map/online-sources/999", None),
    // Karten-Registry: Offline-Karten
    ("POST", "/api/map/offline-maps", Some("{}")),
    ("GET", "/api/map/offline-maps/catalog", None),
    ("GET", "/api/map/offline-maps/existing", None),
    ("POST", "/api/map/offline-maps/download", Some("{}")),
    ("POST", "/api/map/offline-maps/build", Some("{}")),
    ("GET", "/api/map/offline-maps/buildable-regions", None),
    ("GET", "/api/map/offline-maps/build-status", None),
    (
        "PUT",
        "/api/map/offline-maps/auto-update/settings",
        Some("{}"),
    ),
    ("POST", "/api/map/offline-maps/999/update-now", None),
    ("POST", "/api/map/offline-maps/999/activate", None),
    ("POST", "/api/map/offline-maps/999/cancel", None),
    ("DELETE", "/api/map/offline-maps/999", None),
];

/// Router mit `--betreiber <namen>` (leer = keine Angabe) und dem Start-Admin `admin` in Org 1.
async fn app_mit(namen: &[&str]) -> (axum::Router, sqlx::SqlitePool) {
    let betreiber = Betreiber::aus_namen(namen).unwrap();
    common::setup_mit_state(|s| s.betreiber = betreiber).await
}

/// Legt eine zweite Org mit einem Konto an, das dort System-Admin ist.
async fn zweite_org_mit_admin(pool: &sqlx::SqlitePool) {
    common::fremde_org_anlegen(pool, "Nachbar", "nachbar", "nachbarpw1", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE benutzername = 'nachbar'")
        .execute(pool)
        .await
        .unwrap();
}

async fn alle_abgelehnt(app: &axum::Router, cookie: &str, wer: &str) {
    for (methode, pfad, rumpf) in INSTANZWEIT {
        let (status, body) = anfrage(app, methode, pfad, cookie, *rumpf).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "{wer}: {methode} {pfad} → {body}"
        );
        assert!(
            body.to_string().contains("Betreiber"),
            "{wer}: {methode} {pfad} nennt den Grund: {body}"
        );
    }
}

/// `betreiber` aus `GET /api/auth/me`; das Feld fehlt, wenn das Konto nicht Betreiber ist.
async fn me_betreiber(app: &axum::Router, cookie: &str) -> bool {
    let (status, me) = anfrage(app, "GET", "/api/auth/me", cookie, None).await;
    assert_eq!(status, StatusCode::OK);
    match &me["betreiber"] {
        Value::Null => false,
        Value::Bool(true) => true,
        anders => panic!("betreiber ist true oder fehlt, nicht {anders}"),
    }
}

/// Akzeptanz LLH-2222: Mit zwei Orgs und ohne `--betreiber` ist niemand Betreiber, auch nicht der
/// Start-Admin.
#[tokio::test]
async fn mehrere_orgs_ohne_angabe_sperrt_jeden_admin() {
    let (app, pool) = app_mit(&[]).await;
    zweite_org_mit_admin(&pool).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let nachbar = login_cookie(&app, "nachbar", "nachbarpw1").await;

    alle_abgelehnt(&app, &admin, "Start-Admin").await;
    alle_abgelehnt(&app, &nachbar, "Admin der zweiten Org").await;
    assert!(!me_betreiber(&app, &admin).await);
}

/// Akzeptanz LLH-2222: Mit zwei Orgs erreicht der Admin einer Org die instanzweiten Routen nicht,
/// der genannte Betreiber schon.
#[tokio::test]
async fn mehrere_orgs_mit_angabe_nur_der_betreiber() {
    let (app, pool) = app_mit(&["Admin"]).await;
    zweite_org_mit_admin(&pool).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let nachbar = login_cookie(&app, "nachbar", "nachbarpw1").await;

    alle_abgelehnt(&app, &nachbar, "Admin der zweiten Org").await;
    assert!(!me_betreiber(&app, &nachbar).await);
    assert!(
        me_betreiber(&app, &admin).await,
        "Name ohne Rücksicht auf Groß/klein"
    );

    let (status, _) = anfrage(&app, "GET", "/api/system/storage", &admin, None).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = anfrage(&app, "GET", "/api/map/online-sources/catalog", &admin, None).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = anfrage(
        &app,
        "PUT",
        "/api/auth/providers/passwort",
        &admin,
        Some(r#"{"aktiviert":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = anfrage(&app, "DELETE", "/api/map/offline-maps/999", &admin, None).await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "die Rolle lässt durch, die Karte fehlt"
    );
    // ADR-0116 gilt auch für den Betreiber: ab zwei Orgs kein Klartext.
    let (status, body) = anfrage(&app, "GET", "/api/backup", &admin, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(
        body.to_string().contains("mehrere Organisationen"),
        "{body}"
    );
}

/// Akzeptanz LLH-2222: Eine Ein-Org-Instanz ohne Angabe verhält sich wie bisher.
#[tokio::test]
async fn eine_org_ohne_angabe_ist_der_admin_betreiber() {
    let (app, _pool) = app_mit(&[]).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    assert!(me_betreiber(&app, &admin).await);
    for (methode, pfad, rumpf) in INSTANZWEIT {
        // Nur die Rolle zählt hier; Routen mit Netzabruf laufen in ihren eigenen Tests.
        if pfad.ends_with("/catalog") && pfad.contains("offline")
            || pfad.contains("build")
            || pfad.contains("download")
            || pfad.contains("update-now")
        {
            continue;
        }
        let (status, body) = anfrage(&app, methode, pfad, &admin, *rumpf).await;
        assert!(
            status != StatusCode::FORBIDDEN && status != StatusCode::UNAUTHORIZED,
            "{methode} {pfad} → {status} {body}"
        );
    }
}

/// Ist `--betreiber` gesetzt, gilt es auch an einer Ein-Org-Instanz: ein nicht genannter Admin
/// ist kein Betreiber.
#[tokio::test]
async fn eine_org_mit_angabe_sperrt_den_nicht_genannten_admin() {
    let (app, _pool) = app_mit(&["technik"]).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    alle_abgelehnt(&app, &admin, "nicht genannter Admin").await;
    assert!(!me_betreiber(&app, &admin).await);
}

/// Führungskräfte bleiben wie bisher draußen (403 ohne Betreiber-Grund, wie `AdminUser`).
#[tokio::test]
async fn fuehrungskraft_bleibt_draussen() {
    let (app, _pool) = app_mit(&[]).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    common::benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    for (methode, pfad, rumpf) in INSTANZWEIT {
        let (status, _) = anfrage(&app, methode, pfad, &frieda, *rumpf).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{methode} {pfad}");
    }
    assert!(!me_betreiber(&app, &frieda).await);
}

/// Klartext der Karten-URLs nur für den Betreiber (LLH-2222, Nachzug zu LLH-2202/LLH-2224): der
/// Admin einer Org, der nicht Betreiber ist, sieht sie wie eine Führungskraft.
#[tokio::test]
async fn karten_urls_im_klartext_nur_fuer_den_betreiber() {
    let (app, pool) = app_mit(&["admin"]).await;
    zweite_org_mit_admin(&pool).await;
    sqlx::query(
        "INSERT INTO karte_online_quelle (name, url, typ, attribution, sortier, aktiv, proxy) \
         VALUES ('MapTiler', 'https://api.maptiler.com/maps/streets/style.json?key=GEHEIM', \
                 'vektor', '© X', 0, 1, 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_offline_karte (name, pfad, status, aktiv_basemap, quell_url) \
         VALUES ('Region', '/tmp/region.pmtiles', 'bereit', 0, \
                 'https://bucket.example/region.pmtiles?token=GEHEIM')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let nachbar = login_cookie(&app, "nachbar", "nachbarpw1").await;

    let (_, online) = anfrage(&app, "GET", "/api/map/online-sources", &admin, None).await;
    assert!(
        online[0]["url"].as_str().unwrap().contains("GEHEIM"),
        "Betreiber sieht den Key"
    );
    let (_, online) = anfrage(&app, "GET", "/api/map/online-sources", &nachbar, None).await;
    assert_eq!(
        online[0]["url"], "***",
        "Admin ohne Betreiberrolle sieht maskiert"
    );

    let (_, offline) = anfrage(&app, "GET", "/api/map/offline-maps", &admin, None).await;
    assert!(offline[0]["quell_url"].as_str().unwrap().contains("GEHEIM"));
    let (_, offline) = anfrage(&app, "GET", "/api/map/offline-maps", &nachbar, None).await;
    assert!(
        !offline[0]["quell_url"].to_string().contains("GEHEIM"),
        "Admin ohne Betreiberrolle sieht die Quell-URL ohne Token: {}",
        offline[0]
    );
}
