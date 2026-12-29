//! Tests der Übernahme des FMS-Status aus Divera (LLH-2670).

use serde_json::json;
use sqlx::SqlitePool;

use super::*;
use crate::fahrzeug::disposition_repo::disponiere_stamm;

/// Org 1 mit Statuskatalog, Admin 7, Adapter `f1`, Stammfahrzeuge „FL MUS 1/83-1“ (10) und
/// „FL MUS 1/46-1“ (11), Einsatz mit 10 disponiert. Liefert (einsatz, ef von 10).
async fn aufbau() -> (SqlitePool, i64, i64) {
    let pool = crate::db::test_pool().await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
         INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (7, 1, 'Admin', 'admin', 'h'); \
         INSERT INTO adapter (id, org_id, art, name, intervall_s) \
             VALUES ('f1', 1, 'divera_fms', 'Divera FMS', 30); \
         INSERT INTO fahrzeug (id, org_id, funkrufname, fahrzeugtyp) \
             VALUES (10, 1, 'FL MUS 1/83-1', 'RTW'), (11, 1, 'FL MUS 1/46-1', 'LF 20');",
    )
    .execute(&pool)
    .await
    .unwrap();
    crate::demo::test_hilfen::kataloge_seeden(&pool, 1).await;
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'ÜBUNG – Starkregen Musterstadt') \
         RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let ef = disponiere_stamm(&pool, einsatz, 1, 10, 7).await.unwrap();
    // „Status seit“ in der Vergangenheit, damit Divera jünger ist.
    sqlx::query("UPDATE einsatz_fahrzeug SET status_seit = '2026-12-29 08:00:00' WHERE id = ?")
        .bind(ef)
        .execute(&pool)
        .await
        .unwrap();
    (pool, einsatz, ef)
}

async fn adapter(pool: &SqlitePool) -> Adapter {
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::load_in_org(&mut conn, 1, "f1")
        .await
        .unwrap()
        .unwrap()
}

/// 2026-12-29 09:00:00 UTC
const TS_NEU: i64 = 1_798_534_800;
/// 2026-12-29 07:00:00 UTC
const TS_ALT: i64 = 1_798_527_600;

fn fz(divera_id: i64, name: &str, fms: Option<i64>, ts: Option<i64>) -> DiveraFahrzeug {
    DiveraFahrzeug {
        divera_id,
        name: name.into(),
        typ: Some("RTW".into()),
        fms,
        fms_ts: ts,
    }
}

async fn speichern(pool: &SqlitePool, fahrzeuge: &[DiveraFahrzeug]) -> i64 {
    let mut conn = pool.acquire().await.unwrap();
    liste_speichern(&mut conn, "f1", fahrzeuge).await.unwrap()
}

async fn zuordnen(pool: &SqlitePool, eintraege: &[(i64, Option<i64>)]) -> Result<(), AppError> {
    let mut conn = pool.acquire().await.unwrap();
    let e: Vec<ZuordnungEintrag> = eintraege
        .iter()
        .map(|(d, v)| ZuordnungEintrag {
            divera_id: *d,
            vehicle_id: *v,
        })
        .collect();
    zuordnung_speichern(&mut conn, "f1", 1, &e).await
}

async fn status_label(pool: &SqlitePool, ef: i64) -> Option<String> {
    sqlx::query_scalar(
        "SELECT s.label FROM einsatz_fahrzeug ef LEFT JOIN fahrzeug_status s ON s.id = ef.status_id \
         WHERE ef.id = ?",
    )
    .bind(ef)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[test]
fn antwort_wird_gelesen_ohne_besatzung_und_notiz() {
    let rumpf = json!({
        "success": true,
        "data": [
            {"id": 75423, "name": " FL MUS 1/83-1 ", "shortname": "RTW", "fullname": "Rettungswagen",
             "fmsstatus": 3, "fmsstatus_id": 33, "fmsstatus_note": "Anfahrt", "fmsstatus_ts": TS_NEU,
             "crew": [{"id": 1}], "lat": 50.1, "lng": 8.6},
            {"id": 75424, "name": "FL MUS 1/46-1", "fmsstatus": 0, "fmsstatus_ts": 0},
            {"id": 75425, "name": "", "fmsstatus": 2, "fmsstatus_ts": TS_NEU},
            {"id": 75426, "name": "Sonder", "fmsstatus": 12, "fmsstatus_ts": TS_NEU},
            {"name": "ohne Kennung"}
        ]
    });
    let f = fahrzeuge_aus(rumpf.to_string().as_bytes()).unwrap();
    assert_eq!(
        f,
        vec![
            DiveraFahrzeug {
                divera_id: 75423,
                name: "FL MUS 1/83-1".into(),
                typ: Some("RTW".into()),
                fms: Some(3),
                fms_ts: Some(TS_NEU),
            },
            // ohne Zeitpunkt kein Status
            fz(75424, "FL MUS 1/46-1", None, None).ohne_typ(),
            // Status außerhalb 0–9 zählt nicht
            fz(75426, "Sonder", None, None).ohne_typ(),
        ]
    );
}

impl DiveraFahrzeug {
    fn ohne_typ(mut self) -> Self {
        self.typ = None;
        self
    }
}

#[test]
fn ungueltige_antwort() {
    for rumpf in [
        "kein json",
        r#"{"success": false, "message": "Unauthorized"}"#,
        r#"{"success": true, "data": "x"}"#,
    ] {
        assert_eq!(
            fahrzeuge_aus(rumpf.as_bytes()),
            Err(AntwortUngueltig),
            "{rumpf}"
        );
    }
    assert_eq!(
        fahrzeuge_aus(br#"{"success": true, "data": []}"#),
        Ok(vec![])
    );
}

#[test]
fn namensschluessel_ignoriert_leerraum_und_gross_klein() {
    assert_eq!(
        namensschluessel(" Fl Mus 1/83 -1"),
        namensschluessel("FL MUS 1/83-1")
    );
}

#[tokio::test]
async fn liste_merkt_fehlende_und_behaelt_zuordnung() {
    let (pool, _, _) = aufbau().await;
    assert_eq!(
        speichern(
            &pool,
            &[
                fz(1, "FL MUS 1/83-1", Some(2), Some(TS_ALT)),
                fz(2, "FL MUS 1/46-1", None, None)
            ]
        )
        .await,
        2
    );
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    // gleicher Stand: nichts geändert
    assert_eq!(
        speichern(
            &pool,
            &[
                fz(1, "FL MUS 1/83-1", Some(2), Some(TS_ALT)),
                fz(2, "FL MUS 1/46-1", None, None)
            ]
        )
        .await,
        0
    );
    // 1 fehlt in der Antwort
    speichern(&pool, &[fz(2, "FL MUS 1/46-1", None, None)]).await;
    let z = zuordnung_laden(&pool, "f1", 1).await.unwrap();
    let eins = z.divera_vehicles.iter().find(|d| d.divera_id == 1).unwrap();
    assert!(!eins.in_divera);
    assert_eq!(eins.vehicle_id, Some(10));
    // fehlende stehen hinten
    assert_eq!(z.divera_vehicles[0].divera_id, 2);
    assert_eq!(z.vehicles.len(), 2);
}

#[tokio::test]
async fn vorschlag_nach_funkrufname() {
    let (pool, _, _) = aufbau().await;
    speichern(
        &pool,
        &[
            fz(1, "fl mus 1/83-1", Some(2), Some(TS_ALT)),
            fz(2, "FL MUS 1/46-1", None, None),
            fz(3, "ELW", None, None),
        ],
    )
    .await;
    zuordnen(&pool, &[(2, Some(10))]).await.unwrap();
    let z = zuordnung_laden(&pool, "f1", 1).await.unwrap();
    let von = |id: i64| {
        z.divera_vehicles
            .iter()
            .find(|d| d.divera_id == id)
            .unwrap()
    };
    // 10 ist schon an 2 vergeben: kein Vorschlag
    assert_eq!(von(1).suggested_vehicle_id, None);
    assert_eq!(von(2).suggested_vehicle_id, None);
    assert_eq!(von(3).suggested_vehicle_id, None);
    zuordnen(&pool, &[(2, None)]).await.unwrap();
    let z = zuordnung_laden(&pool, "f1", 1).await.unwrap();
    let von = |id: i64| {
        z.divera_vehicles
            .iter()
            .find(|d| d.divera_id == id)
            .unwrap()
    };
    assert_eq!(von(1).suggested_vehicle_id, Some(10));
    assert_eq!(von(2).suggested_vehicle_id, Some(11));
    assert!(von(1).has_catalog_status);
    assert!(!von(3).has_catalog_status);
}

#[tokio::test]
async fn zuordnung_prueft_org_und_eindeutigkeit() {
    let (pool, _, _) = aufbau().await;
    speichern(&pool, &[fz(1, "A", None, None), fz(2, "B", None, None)]).await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (2, 'Andere'); \
         INSERT INTO fahrzeug (id, org_id, funkrufname) VALUES (20, 2, 'Fremd');",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert!(matches!(
        zuordnen(&pool, &[(1, Some(20))]).await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        zuordnen(&pool, &[(1, Some(10)), (2, Some(10))]).await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        zuordnen(&pool, &[(9, Some(10))]).await,
        Err(AppError::Validation(_))
    ));
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    // 10 hängt an 1: an 2 nur, wenn 1 im selben Speichern gelöst wird
    assert!(matches!(
        zuordnen(&pool, &[(2, Some(10))]).await,
        Err(AppError::Validation(_))
    ));
    zuordnen(&pool, &[(1, Some(11)), (2, Some(10))])
        .await
        .unwrap();
    let z = zuordnung_laden(&pool, "f1", 1).await.unwrap();
    let von = |id: i64| {
        z.divera_vehicles
            .iter()
            .find(|d| d.divera_id == id)
            .unwrap()
            .vehicle_id
    };
    assert_eq!((von(1), von(2)), (Some(11), Some(10)));
}

#[tokio::test]
async fn status_wird_mit_anbindungskonto_gesetzt() {
    let (pool, einsatz, ef) = aufbau().await;
    let live = LiveHub::new();
    // nach der Disposition steht der erste gebundene Status
    assert_eq!(
        status_label(&pool, ef).await.as_deref(),
        Some("3 – Auf Anfahrt")
    );
    speichern(&pool, &[fz(1, "FL MUS 1/83-1", Some(4), Some(TS_NEU))]).await;
    let a = adapter(&pool).await;
    // ohne Zuordnung nichts
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 1);
    assert_eq!(
        status_label(&pool, ef).await.as_deref(),
        Some("4 – Am Einsatzort")
    );
    let (konto, name, rolle): (i64, String, String) = sqlx::query_as(
        "SELECT b.id, b.anzeigename, b.system_rolle FROM adapter a JOIN benutzer b ON b.id = a.konto_id \
         WHERE a.id = 'f1'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((name.as_str(), rolle.as_str()), ("Divera FMS", "keiner"));
    let von: i64 =
        sqlx::query_scalar("SELECT status_gesetzt_von FROM einsatz_fahrzeug WHERE id = ?")
            .bind(ef)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(von, konto);
    let etb: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ? AND erfasser_id = ?",
    )
    .bind(einsatz)
    .bind(konto)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(etb, 1);
    // ein zweiter Lauf mit demselben Stand setzt nichts mehr
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    // das Konto steht in keiner Personenliste
    let sichtbar: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM benutzer b WHERE b.id = ? AND {}",
        crate::geraet::repo::OHNE_GERAETEKONTEN
    )))
    .bind(konto)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(sichtbar, 0);
}

#[tokio::test]
async fn handwechsel_juenger_als_divera_bleibt() {
    let (pool, _, ef) = aufbau().await;
    let live = LiveHub::new();
    sqlx::query("UPDATE einsatz_fahrzeug SET status_seit = '2026-12-29 09:30:00' WHERE id = ?")
        .bind(ef)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = status_label(&pool, ef).await;
    speichern(&pool, &[fz(1, "FL MUS 1/83-1", Some(4), Some(TS_NEU))]).await;
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    let a = adapter(&pool).await;
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    assert_eq!(status_label(&pool, ef).await, vorher);
    // kein Konto, solange nichts gesetzt wurde
    let konto: Option<i64> = sqlx::query_scalar("SELECT konto_id FROM adapter WHERE id = 'f1'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(konto, None);
}

#[tokio::test]
async fn ohne_gegenstueck_im_katalog_aendert_sich_nichts() {
    let (pool, _, ef) = aufbau().await;
    let live = LiveHub::new();
    sqlx::query("UPDATE fahrzeug_status SET aktiv = 0 WHERE org_id = 1 AND fms_anker = 4")
        .execute(&pool)
        .await
        .unwrap();
    let vorher = status_label(&pool, ef).await;
    speichern(&pool, &[fz(1, "FL MUS 1/83-1", Some(4), Some(TS_NEU))]).await;
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    let a = adapter(&pool).await;
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    assert_eq!(status_label(&pool, ef).await, vorher);
    let z = zuordnung_laden(&pool, "f1", 1).await.unwrap();
    assert!(!z.divera_vehicles[0].has_catalog_status);
}

#[tokio::test]
async fn entlassene_und_beendete_einsaetze_bleiben_unberuehrt() {
    let (pool, einsatz, ef) = aufbau().await;
    let live = LiveHub::new();
    speichern(&pool, &[fz(1, "FL MUS 1/83-1", Some(4), Some(TS_NEU))]).await;
    zuordnen(&pool, &[(1, Some(10))]).await.unwrap();
    let a = adapter(&pool).await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = status_label(&pool, ef).await;
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    sqlx::query("UPDATE einsatz SET status = 'aktiv' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE einsatz_fahrzeug SET beendet_at = '2026-12-29 08:30:00' WHERE id = ?")
        .bind(ef)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    assert_eq!(status_label(&pool, ef).await, vorher);
    // nicht mehr in Divera: auch nichts
    sqlx::query("UPDATE einsatz_fahrzeug SET beendet_at = NULL WHERE id = ?")
        .bind(ef)
        .execute(&pool)
        .await
        .unwrap();
    speichern(&pool, &[]).await;
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 0);
    // wieder in Divera: jetzt greift er
    speichern(&pool, &[fz(1, "FL MUS 1/83-1", Some(4), Some(TS_NEU))]).await;
    assert_eq!(status_uebernehmen(&pool, &live, &a).await.unwrap(), 1);
}
