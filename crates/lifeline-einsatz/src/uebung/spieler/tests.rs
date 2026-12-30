use chrono::{Duration, TimeZone, Utc};
use sqlx::SqlitePool;

use super::*;
use crate::uebung::{check_uebungseinsatz, repo, UebungEnde};

fn t0() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap()
}

/// Übungseinsatz mit einer UHS, einer Übung im Zustand vorbereitet und drei Rollen (UHS mit
/// Stelle, Einheit ohne Stelle, Leitstelle). Liefert (einsatz, uebung, uhs).
async fn lage(pool: &SqlitePool) -> (i64, i64, i64) {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, einsatzart) VALUES (1, 'ÜBUNG', 'uebung') \
         RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let anleger: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'Anleger', 'anleger', 'x') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
         VALUES (?, 'behandlungsplatz', 'UHS Festplatz', ?, ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(anleger)
    .bind(anleger)
    .fetch_one(pool)
    .await
    .unwrap();
    let uebung: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap();
    for (nr, rolle, art, uhs_id) in [
        (1, "UHS 1", "uhs", Some(uhs)),
        (2, "Streife 1", "einheit", None),
        (3, "Leitstelle", "leitstelle", None),
    ] {
        sqlx::query(
            "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art, uhs_id) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(uebung)
        .bind(nr)
        .bind(rolle)
        .bind(art)
        .bind(uhs_id)
        .execute(pool)
        .await
        .unwrap();
    }
    (einsatz, uebung, uhs)
}

async fn rolle_id(pool: &SqlitePool, uebung: i64, nr: i64) -> i64 {
    sqlx::query_scalar("SELECT id FROM uebung_rolle WHERE uebung_id = ? AND nr = ?")
        .bind(uebung)
        .bind(nr)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn konto_entsteht_einmal_und_ist_kein_personenkonto() {
    let pool = crate::db::test_pool().await;
    let (einsatz, uebung, _) = lage(&pool).await;
    let rolle = rolle_id(&pool, uebung, 3).await;
    let mut conn = pool.acquire().await.unwrap();
    let ue = check_uebungseinsatz(&mut conn, einsatz).await.unwrap();
    let konto = konto::konto_der_rolle(&mut conn, &ue, rolle).await.unwrap();
    assert_eq!(
        konto::konto_der_rolle(&mut conn, &ue, rolle).await.unwrap(),
        konto,
        "zweiter Aufruf: dasselbe Konto"
    );
    let (name, rolle_name): (String, String) =
        sqlx::query_as("SELECT anzeigename, system_rolle FROM benutzer WHERE id = ?")
            .bind(konto)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(name, "Leitstelle · gespielt");
    assert_eq!(rolle_name, "keiner");
    // Das Konto der Leitstelle fällt aus jeder Personenliste, schon bevor es eine Kopplung hat.
    let sichtbar: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM benutzer b WHERE b.id = ? AND {}",
        crate::geraet::repo::OHNE_GERAETEKONTEN
    )))
    .bind(konto)
    .fetch_one(&mut *conn)
    .await
    .unwrap();
    assert_eq!(sichtbar, 0);
    // Fremde Rolle: 404.
    assert!(matches!(
        konto::konto_der_rolle(&mut conn, &ue, rolle + 100).await,
        Err(AppError::NotFound)
    ));
}

#[tokio::test]
async fn kopplung_nur_mit_stelle_und_endet_mit_der_uebung() {
    let pool = crate::db::test_pool().await;
    let (einsatz, uebung, uhs) = lage(&pool).await;
    let mut rollen = Vec::new();
    for nr in [1, 2, 3] {
        rollen.push(rolle_id(&pool, uebung, nr).await);
    }
    let mut conn = pool.acquire().await.unwrap();
    let ue = check_uebungseinsatz(&mut conn, einsatz).await.unwrap();
    let k = konto::kopplung_der_rolle(&mut conn, &ue, rollen[0])
        .await
        .unwrap()
        .expect("UHS mit Stelle bekommt eine Kopplung");
    let (ansicht, an_uhs, ab): (String, Option<i64>, String) =
        sqlx::query_as("SELECT ansicht, uhs_id, laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
            .bind(k)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!((ansicht.as_str(), an_uhs), ("uhs-laptop", Some(uhs)));
    assert!(ab.starts_with("9999"), "läuft nicht ab: {ab}");
    assert_eq!(
        konto::kopplung_der_rolle(&mut conn, &ue, rollen[0])
            .await
            .unwrap(),
        Some(k)
    );
    // Einheit ohne Stelle: keine Kopplung.
    assert_eq!(
        konto::kopplung_der_rolle(&mut conn, &ue, rollen[1])
            .await
            .unwrap(),
        None
    );
    // Die Leitstelle (LLH-2721): nur interne Ansicht, ohne Stelle.
    let l = konto::kopplung_der_rolle(&mut conn, &ue, rollen[2])
        .await
        .unwrap()
        .expect("Leitstelle bekommt eine Kopplung");
    let (ansicht, an_uhs, an_einheit): (String, Option<i64>, Option<i64>) =
        sqlx::query_as("SELECT ansicht, uhs_id, einheit_id FROM geraet_kopplung WHERE id = ?")
            .bind(l)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(
        (ansicht.as_str(), an_uhs, an_einheit),
        ("leitstelle", None, None)
    );
    // Nicht in der Geräteliste, nicht einzeln ladbar.
    drop(conn);
    assert!(crate::geraet::repo::liste(&pool, einsatz)
        .await
        .unwrap()
        .is_empty());
    assert!(matches!(
        crate::geraet::repo::laden(&pool, einsatz, k).await,
        Err(AppError::NotFound)
    ));
    let mut conn = pool.acquire().await.unwrap();
    assert!(repo::beenden(&mut conn, einsatz, UebungEnde::Manuell, t0())
        .await
        .unwrap());
    let widerrufen: Option<String> =
        sqlx::query_scalar("SELECT widerrufen_at FROM geraet_kopplung WHERE id = ?")
            .bind(k)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert!(widerrufen.is_some());
}

#[tokio::test]
async fn umschalten_setzt_bei_jetzt_fort_und_schreibt_etb() {
    let pool = crate::db::test_pool().await;
    let (einsatz, uebung, _) = lage(&pool).await;
    let leitung: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'Übungsleitung', 'leitung', 'x') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    let ue = check_uebungseinsatz(&mut conn, einsatz).await.unwrap();
    repo::starten(&mut conn, &ue, t0()).await.unwrap();
    sqlx::query("UPDATE uebung_rolle SET lauf_ms = 20000 WHERE uebung_id = ? AND nr = 1")
        .bind(uebung)
        .execute(&mut *conn)
        .await
        .unwrap();

    let jetzt = t0() + Duration::milliseconds(95_500);
    let etb = gespielt_setzen(&mut conn, &ue, 1, false, jetzt, leitung)
        .await
        .unwrap()
        .expect("Wechsel schreibt ins ETB");
    assert_eq!(
        gespielt_setzen(&mut conn, &ue, 1, false, jetzt, leitung)
            .await
            .unwrap(),
        None,
        "schon besetzt: kein zweiter Eintrag"
    );
    let inhalt: String = sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE id = ?")
        .bind(etb)
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(inhalt, "Übung: UHS 1 wird ab jetzt besetzt.");

    // Zurück auf gespielt bei T+5:00,5: weiter ab dem Schritt danach, nichts nachholen.
    let spaeter = t0() + Duration::milliseconds(300_500);
    gespielt_setzen(&mut conn, &ue, 1, true, spaeter, leitung)
        .await
        .unwrap();
    let (gespielt, lauf_ms): (bool, Option<i64>) = sqlx::query_as(
        "SELECT gespielt = 1, lauf_ms FROM uebung_rolle WHERE uebung_id = ? AND nr = 1",
    )
    .bind(uebung)
    .fetch_one(&mut *conn)
    .await
    .unwrap();
    assert!(gespielt);
    assert_eq!(lauf_ms, Some(300_000));

    assert!(matches!(
        gespielt_setzen(&mut conn, &ue, 9, true, spaeter, leitung).await,
        Err(AppError::NotFound)
    ));
}

#[test]
fn parameter_kommen_aus_dem_drehbuch() {
    let d = serde_json::json!({
        "cast": [{"role": "UHS 1", "kind": "uhs", "model": {"plaetze": 10}}, {"role": "x"}]
    });
    assert_eq!(parameter(&d, "uhs 1")["plaetze"], 10);
    assert!(parameter(&d, "x").is_empty());
    assert!(parameter(&serde_json::Value::Null, "UHS 1").is_empty());
}

#[test]
fn marke_liest_die_rolle_des_verfassers() {
    assert_eq!(
        gespielt_von_sql!("m.erfasst_von_id"),
        "COALESCE((SELECT ur.rolle FROM uebung_rolle ur WHERE ur.konto_id = m.erfasst_von_id), \
         (SELECT 'Übungsregie' FROM uebung ue WHERE ue.regie_konto_id = m.erfasst_von_id))"
    );
}

#[test]
fn gespielt_von_gleicht_dem_makro() {
    assert_eq!(
        gespielt_von("e.status_gesetzt_von"),
        gespielt_von_sql!("e.status_gesetzt_von")
    );
}
