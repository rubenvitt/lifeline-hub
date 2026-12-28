#![cfg(feature = "dev-seeds")]

use axum::body::{to_bytes, Body};
use axum::http::{Request, StatusCode};
use lifeline_hub::app::build_router;
use lifeline_hub::db;
use lifeline_hub::dev::seed::dev_seed;
use lifeline_hub::live::LiveHub;
use tower::ServiceExt; // stellt `oneshot` bereit

mod common;

async fn setup() -> axum::Router {
    let pool = db::test_pool().await;
    dev_seed(&pool, "admin").await.unwrap();
    build_router(common::test_state(&pool, &LiveHub::new()))
}

#[tokio::test]
async fn dev_users_liefert_aktive_benutzer_mit_klartext_passwort() {
    let app = setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/dev/users")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    let arr = json.as_array().expect("Array erwartet");

    // 3 aktive Benutzer; 'inaktiv' ist ausgeschlossen.
    assert_eq!(arr.len(), 3);
    assert!(arr.iter().any(|b| b["benutzername"] == "admin"));
    assert!(!arr.iter().any(|b| b["benutzername"] == "inaktiv"));

    // Alle tragen das Klartext-Dev-Passwort 'dev' und ein Anzeige-Label.
    assert!(arr.iter().all(|b| b["passwort"] == "dev"));
    assert!(arr.iter().all(|b| b["rolle"].is_string()));

    // KEINE internen Felder nach außen.
    assert!(arr
        .iter()
        .all(|b| b.get("passwort_hash").is_none() && b.get("system_rolle").is_none()));
}

/// Tests von `dev::seed` (LLH-2692): Sie stehen hier statt als `#[cfg(test)]` unter
/// `src/dev/`. So baut Schritt 15 von `scripts/check-all.sh` nur Bibliothek, Binary und
/// dieses Testprogramm, nicht alle Unit-Tests der Bibliothek noch einmal mit `dev-seeds`.
/// Die Kennungen der öffentlichen Anbieterliste (`GET /api/auth/providers`).
async fn anbieter_ids(app: axum::Router) -> Vec<String> {
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/auth/providers")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    json.as_array()
        .expect("Array erwartet")
        .iter()
        .map(|p| p["id"].as_str().unwrap().to_string())
        .collect()
}

/// Mit Feature steht der Dev-Provider in der Liste. Das Feature lebt nur im Hub; Fach A liest
/// den Schalter, den der Bau des Routers setzt (LLH-2701).
#[tokio::test]
async fn dev_provider_steht_mit_feature_in_der_liste() {
    let ids = anbieter_ids(setup().await).await;
    assert!(ids.iter().any(|id| id == "dev"), "{ids:?}");
}

mod seed {
    use lifeline_hub::auth::bootstrap::bootstrap_admin;
    use lifeline_hub::auth::password;
    use lifeline_hub::db;
    use lifeline_hub::dev::seed::{dev_seed, SEED_BENUTZER, SEED_PASSWORT};

    #[test]
    fn seed_benutzer_enthaelt_erwartete_konten() {
        let namen: Vec<&str> = SEED_BENUTZER.iter().map(|b| b.benutzername).collect();
        assert!(namen.contains(&"admin"));
        assert!(namen.contains(&"leitung"));
        assert!(namen.contains(&"mitglied"));
        assert!(namen.contains(&"inaktiv"));
        // Einheitliches Dev-Passwort für alle.
        assert!(SEED_BENUTZER.iter().all(|b| b.passwort == "dev"));
        // 'inaktiv' ist nicht aktiv (Test der Login-Sperre).
        let inaktiv = SEED_BENUTZER
            .iter()
            .find(|b| b.benutzername == "inaktiv")
            .unwrap();
        assert!(!inaktiv.aktiv);
    }

    #[tokio::test]
    async fn dev_seed_nach_bootstrap_setzt_admin_passwort_zurueck() {
        let pool = db::test_pool().await;
        // Reihenfolge wie in `main`: `bootstrap_admin` zuerst (mit zufälligem Passwort), dann
        // `dev_seed`.
        bootstrap_admin(&pool, "Org", "admin", Some("zufalls-bootstrap-pw"))
            .await
            .unwrap();
        dev_seed(&pool, "admin").await.unwrap();

        // bootstrap_admin hat den FMS-Default-Katalog geseedet (10 Hauptstatus).
        let status: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM fahrzeug_status")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status, 10, "Katalog wird trotz dev-seeds geseedet");

        // dev_seed hat das Admin-Passwort auf das Dev-Passwort zurückgesetzt.
        let hash: String =
            sqlx::query_scalar("SELECT passwort_hash FROM benutzer WHERE benutzername = 'admin'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(
            password::verifizieren(SEED_PASSWORT, &hash),
            "Admin nutzt das Dev-Passwort"
        );
        assert!(
            !password::verifizieren("zufalls-bootstrap-pw", &hash),
            "altes Bootstrap-Passwort gilt nicht mehr"
        );

        // Genau die vier Dev-Benutzer — 'admin' wurde nicht dupliziert.
        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(anzahl, 4);
    }

    #[tokio::test]
    async fn einsatz_seeding_ist_idempotent() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();
        dev_seed(&pool, "admin").await.unwrap();

        let einsaetze: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(einsaetze, 3);

        // Zwei aktive und ein abgeschlossener Einsatz sind enthalten.
        let aktiv: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz WHERE status = 'aktiv'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(aktiv, 2);
        let abgeschlossen: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM einsatz WHERE status = 'abgeschlossen'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(abgeschlossen, 1);
    }

    #[tokio::test]
    async fn mitgliedschaft_seeding_ist_idempotent() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();
        let n1: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_mitgliedschaft")
            .fetch_one(&pool)
            .await
            .unwrap();
        dev_seed(&pool, "admin").await.unwrap();
        let n2: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_mitgliedschaft")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n1, n2, "zweiter Seed-Lauf darf keine Duplikate erzeugen");
        assert!(n1 > 0, "es müssen Mitgliedschaften angelegt werden");

        // 'leitung' ist Einsatzleitung in 'Übung Hochwasser'.
        let rolle: String = sqlx::query_scalar(
            "SELECT m.einsatz_rolle FROM einsatz_mitgliedschaft m \
             JOIN einsatz e ON e.id = m.einsatz_id \
             JOIN benutzer b ON b.id = m.benutzer_id \
             WHERE e.bezeichnung = 'Übung Hochwasser' AND b.benutzername = 'leitung'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rolle, "einsatzleitung");
    }

    #[tokio::test]
    async fn etb_seeding_ist_idempotent_und_lfd_nr_lueckenlos() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();
        let n1: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag")
            .fetch_one(&pool)
            .await
            .unwrap();
        dev_seed(&pool, "admin").await.unwrap();
        let n2: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            n1, n2,
            "zweiter Seed-Lauf darf keine ETB-Duplikate erzeugen"
        );
        assert!(n1 > 0, "es müssen ETB-Einträge angelegt werden");

        // lfd_nr lückenlos ab 1 pro Einsatz: COUNT == MAX(lfd_nr).
        let gruppen: Vec<(i64, i64, i64)> = sqlx::query_as(
            "SELECT einsatz_id, COUNT(*) AS anzahl, MAX(lfd_nr) AS maxnr \
             FROM etb_eintrag GROUP BY einsatz_id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        for (einsatz_id, anzahl, maxnr) in gruppen {
            assert_eq!(
                anzahl, maxnr,
                "lfd_nr in Einsatz {einsatz_id} nicht lückenlos"
            );
        }
    }

    /// LFH-736: Die Seed-Daten gehören zur Organisation des Bootstrap-Admins, nicht zur
    /// ältesten der Instanz (`ORDER BY id LIMIT 1`).
    #[tokio::test]
    async fn seed_nutzt_die_organisation_des_bootstrap_admins() {
        let pool = db::test_pool().await;
        let fremd: i64 =
            sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Fremd') RETURNING id")
                .fetch_one(&pool)
                .await
                .unwrap();
        bootstrap_admin(&pool, "Eigene", "chef", Some("startpw12"))
            .await
            .unwrap();
        let eigene: i64 =
            sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'chef'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_ne!(fremd, eigene);

        dev_seed(&pool, "chef").await.unwrap();

        let je_org: Vec<(i64, i64)> =
            sqlx::query_as("SELECT org_id, COUNT(*) FROM einsatz GROUP BY org_id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            je_org,
            vec![(eigene, 3)],
            "alle Einsätze in der Org des Admins"
        );
        let leitung_org: i64 =
            sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'leitung'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(leitung_org, eigene);
    }

    /// LFH-736: Die Einsätze entstehen über `einsatz::repo::anlegen` — mit Einsatznummer
    /// (LFH-617) und oberhalb jeder ID, die eine entfernte Demo-Historie sperrt (LFH-690).
    #[tokio::test]
    async fn seed_einsaetze_tragen_nummer_und_achten_die_demo_sperre() {
        let pool = db::test_pool().await;
        bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO demo_import (org_id, einsatz_id, bericht, entfernt_at) \
             SELECT org_id, 41, '{}', datetime('now') FROM benutzer WHERE benutzername = 'admin'",
        )
        .execute(&pool)
        .await
        .unwrap();

        dev_seed(&pool, "admin").await.unwrap();

        let (min_id, ohne_nummer): (i64, i64) = sqlx::query_as(
            "SELECT MIN(id), SUM(einsatznummer_intern IS NULL OR nummer_lfd IS NULL) FROM einsatz",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(min_id > 41, "gesperrte Demo-ID wiederverwendet: {min_id}");
        assert_eq!(
            ohne_nummer, 0,
            "jeder Seed-Einsatz trägt eine Einsatznummer"
        );
    }

    /// LFH-736: Der abgeschlossene Seed-Einsatz wird über den Betriebsweg abgeschlossen, mit
    /// Zeitpunkt und abschließender Person.
    #[tokio::test]
    async fn abgeschlossener_seed_einsatz_traegt_abschluss() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();

        let (status, at, von): (String, Option<String>, Option<String>) = sqlx::query_as(
            "SELECT e.status, e.abgeschlossen_at, b.benutzername FROM einsatz e \
             LEFT JOIN benutzer b ON b.id = e.abgeschlossen_von \
             WHERE e.bezeichnung = 'Sturmtief Abschluss'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(status, "abgeschlossen");
        assert!(at.is_some(), "abgeschlossen_at gesetzt");
        assert_eq!(von.as_deref(), Some("leitung"));
    }

    /// LFH-736: Die Seed-ETB-Einträge entstehen über `etb::repo::anlegen` und tragen den
    /// Funktions-Snapshot (LFH-615) ihres Verfassers.
    #[tokio::test]
    async fn seed_etb_traegt_funktions_snapshot() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();

        let funktionen: Vec<Option<String>> = sqlx::query_scalar(
            "SELECT t.erfasser_funktion FROM etb_eintrag t \
             JOIN einsatz e ON e.id = t.einsatz_id \
             JOIN benutzer b ON b.id = t.erfasser_id \
             WHERE e.bezeichnung = 'Übung Hochwasser' AND b.benutzername = 'leitung'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(!funktionen.is_empty());
        assert!(
            funktionen.iter().all(|f| f.as_deref() == Some("EL")),
            "Einsatzleitung schreibt als „EL“: {funktionen:?}"
        );
    }

    /// LFH-736 (Review): Ein Admin-Name ohne Konto — etwa ein geändertes
    /// `LIFELINE_ADMIN_USER` an einer schon geseedeten DB — legt keine neue Organisation an;
    /// der Seed bleibt bei der seines Erstellers.
    #[tokio::test]
    async fn unbekannter_admin_bleibt_bei_der_org_des_erstellers() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();
        dev_seed(&pool, "chef").await.unwrap();
        dev_seed(&pool, "chef").await.unwrap();

        let (orgs, einsaetze): (i64, i64) = sqlx::query_as(
            "SELECT (SELECT COUNT(*) FROM organisation), (SELECT COUNT(*) FROM einsatz)",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!((orgs, einsaetze), (1, 3));
    }

    /// LFH-736 (Review): Anlegen und Abschließen sind zwei Transaktionen. Bricht der Lauf
    /// dazwischen ab, schließt der nächste den Einsatz nach.
    #[tokio::test]
    async fn liegengebliebener_abschluss_wird_nachgeholt() {
        let pool = db::test_pool().await;
        dev_seed(&pool, "admin").await.unwrap();
        sqlx::query(
            "UPDATE einsatz SET status = 'aktiv', abgeschlossen_at = NULL, \
             abgeschlossen_von = NULL WHERE bezeichnung = 'Sturmtief Abschluss'",
        )
        .execute(&pool)
        .await
        .unwrap();

        dev_seed(&pool, "admin").await.unwrap();

        let status: String = sqlx::query_scalar(
            "SELECT status FROM einsatz WHERE bezeichnung = 'Sturmtief Abschluss'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(status, "abgeschlossen");
    }

    #[tokio::test]
    async fn org_und_benutzer_seeding_ist_idempotent() {
        let pool = db::test_pool().await;

        dev_seed(&pool, "admin").await.unwrap();
        dev_seed(&pool, "admin").await.unwrap();

        // Genau eine Organisation, egal wie oft geseedet wird.
        let orgs: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisation")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(orgs, 1);

        // Alle vier Seed-Benutzer, keine Duplikate.
        let benutzer: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(benutzer, 4);

        // 'admin' hat system_rolle 'admin', 'leitung' org_rolle 'fuehrungskraft'.
        let admin_rolle: String =
            sqlx::query_scalar("SELECT system_rolle FROM benutzer WHERE benutzername = 'admin'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(admin_rolle, "admin");
        let leitung_org: String =
            sqlx::query_scalar("SELECT org_rolle FROM benutzer WHERE benutzername = 'leitung'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(leitung_org, "fuehrungskraft");

        // 'inaktiv' ist aktiv=0 (Login-Sperre testbar).
        let inaktiv_aktiv: i64 =
            sqlx::query_scalar("SELECT aktiv FROM benutzer WHERE benutzername = 'inaktiv'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(inaktiv_aktiv, 0);

        // Geseedetes Passwort ist 'dev' (verifizierbar gegen den Hash).
        let hash: String =
            sqlx::query_scalar("SELECT passwort_hash FROM benutzer WHERE benutzername = 'admin'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(password::verifizieren("dev", &hash));
    }
}
