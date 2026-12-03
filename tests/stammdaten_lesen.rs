//! Wer liest die Stammdaten der eigenen Org (LLH-2380)? Zwei Stufen:
//! - Personalliste (`PersonalLeser`): Admin/Führungskraft oder Einsatzleitung/Führungspersonal
//!   eines laufenden Einsatzes der eigenen Org.
//! - Fahrzeuge, Material, externe Stellen, Einheiten-Vorlagen (`StammdatenLeser`):
//!   Admin/Führungskraft oder Mitglied in irgendeinem Einsatz der eigenen Org.
//!
//! Ein freigeschaltetes Konto ohne jede Rolle liest nichts davon.

use axum::http::StatusCode;
use sqlx::SqlitePool;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, fremde_org_anlegen, login_cookie, rolle_setzen,
    setup_mit_pool, stammpersonal_anlegen,
};

const PERSONAL: &str = "/api/personnel";
const UEBRIGE: [&str; 7] = [
    "/api/vehicles",
    "/api/material",
    "/api/material-categories",
    "/api/external-agencies",
    "/api/external-agencies/channels",
    "/api/unit-templates",
    // Kanäle einer Stelle: die Stelle muss es nicht geben, die Prüfung kommt vor dem Handler.
    "/api/external-agencies/1/channels",
];

struct U {
    app: axum::Router,
    pool: SqlitePool,
    admin: String,
}

async fn umgebung() -> U {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    stammpersonal_anlegen(&app, &admin, "Albers, Jana").await;
    U { app, pool, admin }
}

/// Legt ein Konto an und meldet es an; liefert (id, Cookie).
async fn konto(u: &U, name: &str, org_rolle: &str) -> (i64, String) {
    let id = benutzer_anlegen(&u.app, &u.admin, name, org_rolle).await;
    let cookie = login_cookie(&u.app, name, &format!("{name}pw1")).await;
    (id, cookie)
}

async fn status(u: &U, cookie: &str, pfad: &str) -> StatusCode {
    anfrage(&u.app, "GET", pfad, cookie, None).await.0
}

/// Die Stammdaten-Routen außer der Personalliste; `/1/channels` darf 404 sein, wo gelesen wird.
async fn pruefe_uebrige(u: &U, cookie: &str, darf: bool, wer: &str) {
    for pfad in UEBRIGE {
        let s = status(u, cookie, pfad).await;
        if darf {
            assert!(
                s == StatusCode::OK
                    || (pfad.ends_with("/1/channels") && s == StatusCode::NOT_FOUND),
                "{wer} soll {pfad} lesen, bekam {s}"
            );
        } else {
            assert_eq!(s, StatusCode::FORBIDDEN, "{wer} darf {pfad} nicht lesen");
        }
    }
}

async fn abschliessen(pool: &SqlitePool, einsatz: i64) {
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen', abgeschlossen_at = datetime('now') WHERE id = ?")
        .bind(einsatz)
        .execute(pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn konto_ohne_rolle_liest_keine_stammdaten() {
    let u = umgebung().await;
    let (_, ohne) = konto(&u, "ohnerolle", "keine").await;

    assert_eq!(status(&u, &ohne, PERSONAL).await, StatusCode::FORBIDDEN);
    pruefe_uebrige(&u, &ohne, false, "Konto ohne Rolle").await;
    // Trägerorganisationen tragen keine Personen und bleiben offen.
    assert_eq!(
        status(&u, &ohne, "/api/personnel-suggestions").await,
        StatusCode::OK
    );
}

#[tokio::test]
async fn admin_und_fuehrungskraft_lesen_alles() {
    let u = umgebung().await;
    let (_, fk) = konto(&u, "fuehrung", "fuehrungskraft").await;

    for (wer, cookie) in [("Admin", &u.admin), ("Führungskraft", &fk)] {
        assert_eq!(status(&u, cookie, PERSONAL).await, StatusCode::OK, "{wer}");
        pruefe_uebrige(&u, cookie, true, wer).await;
    }
}

#[tokio::test]
async fn fuehrungspersonal_im_laufenden_einsatz_liest_personal() {
    let u = umgebung().await;
    let einsatz = einsatz_anlegen(&u.app, &u.admin).await;
    let (id, fp) = konto(&u, "fuepers", "keine").await;
    rolle_setzen(&u.app, &u.admin, einsatz, id, "fuehrungspersonal").await;

    let (s, liste) = anfrage(&u.app, "GET", PERSONAL, &fp, None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(liste.as_array().is_some_and(|l| !l.is_empty()), "{liste}");
    pruefe_uebrige(&u, &fp, true, "Führungspersonal").await;

    // Nach dem Abschluss disponiert niemand mehr: Personal zu, der Bestand bleibt lesbar.
    abschliessen(&u.pool, einsatz).await;
    assert_eq!(status(&u, &fp, PERSONAL).await, StatusCode::FORBIDDEN);
    pruefe_uebrige(&u, &fp, true, "Führungspersonal (abgeschlossen)").await;
}

#[tokio::test]
async fn einsatzleitung_im_laufenden_einsatz_liest_personal() {
    let u = umgebung().await;
    let einsatz = einsatz_anlegen(&u.app, &u.admin).await;
    let (id, el) = konto(&u, "leitung", "keine").await;
    rolle_setzen(&u.app, &u.admin, einsatz, id, "einsatzleitung").await;

    assert_eq!(status(&u, &el, PERSONAL).await, StatusCode::OK);
}

#[tokio::test]
async fn mitarbeit_und_beobachter_lesen_bestand_aber_kein_personal() {
    let u = umgebung().await;
    let einsatz = einsatz_anlegen(&u.app, &u.admin).await;
    for (name, rolle) in [("mitarbeit", "mitarbeit"), ("beobacht", "beobachter")] {
        let (id, cookie) = konto(&u, name, "keine").await;
        rolle_setzen(&u.app, &u.admin, einsatz, id, rolle).await;

        assert_eq!(
            status(&u, &cookie, PERSONAL).await,
            StatusCode::FORBIDDEN,
            "{rolle}"
        );
        pruefe_uebrige(&u, &cookie, true, rolle).await;
    }
}

#[tokio::test]
async fn mitgliedschaft_in_fremder_org_oeffnet_nichts() {
    let u = umgebung().await;
    // Ein Einsatz der eigenen Org; das Konto der Fremd-Org wird per SQL Mitglied darin.
    // Der Org-Abgleich muss es trotzdem abweisen.
    let einsatz = einsatz_anlegen(&u.app, &u.admin).await;
    let (_, fremd_id) = fremde_org_anlegen(&u.pool, "Fremd", "fremd", "fremdpw12", "keine").await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
         VALUES (?, ?, 'fuehrungspersonal')",
    )
    .bind(einsatz)
    .bind(fremd_id)
    .execute(&u.pool)
    .await
    .unwrap();
    let fremd = login_cookie(&u.app, "fremd", "fremdpw12").await;

    assert_eq!(status(&u, &fremd, PERSONAL).await, StatusCode::FORBIDDEN);
    pruefe_uebrige(&u, &fremd, false, "Fremd-Org").await;
}
