//! Tests des gemeinsamen Wegs für Alarme aus Adaptern (LLH-1193, LLH-1195).

use serde_json::json;
use sqlx::SqlitePool;

use super::*;
use crate::alarmuebernahme::repo::{self, VorschlagZustand};
use crate::alarmuebernahme::{AlarmArt, Deutung};

const JETZT: &str = "2026-12-24 10:00:00";

async fn pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    sqlx::raw_sql(
        "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga'); \
         INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (7, 1, 'Admin', 'admin', 'h'); \
         INSERT INTO adapter (id, org_id, art, name, intervall_s) \
             VALUES ('d1', 1, 'divera', 'Divera Musterstadt', 60);",
    )
    .execute(&pool)
    .await
    .unwrap();
    pool
}

async fn freigeben(pool: &SqlitePool) {
    let mut conn = pool.acquire().await.unwrap();
    assert!(crate::adapter::repo::freigabe_setzen(
        &mut conn,
        1,
        "d1",
        Some(("Leitstelle Musterkreis", "2026-12-01")),
        7,
        JETZT,
    )
    .await
    .unwrap());
}

async fn adapter(pool: &SqlitePool) -> Adapter {
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::load_in_org(&mut conn, 1, "d1")
        .await
        .unwrap()
        .unwrap()
}

fn meldung(id: &str, fassung: i64, stichwort: &str) -> AdapterAlarm {
    let roh = json!({ "id": id, "ts_update": fassung, "title": stichwort });
    AdapterAlarm {
        inhalt: inhalt(Some(id.into()), Some(fassung.to_string()), &roh),
        alarm: Some(Alarm {
            external_id: Some(id.into()),
            sequence: Some(fassung),
            stichwort: Some(stichwort.into()),
            meldung: Some("ÜBUNG – Starkregen Musterstadt".into()),
            ..Alarm::default()
        }),
        nur_bei_offenem_vorschlag: false,
    }
}

/// Übernimmt wie der Adapterlauf; liefert die Zahl der abgelegten Meldungen.
async fn lauf(pool: &SqlitePool, meldungen: Vec<AdapterAlarm>) -> i64 {
    let a = adapter(pool).await;
    let u = AlarmUebernahme::new(Profil::Divera, meldungen);
    let mut conn = pool.acquire().await.unwrap();
    u.uebernehmen(&mut conn, &a).await.unwrap()
}

async fn zaehle(pool: &SqlitePool, tabelle: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM {tabelle}"
    )))
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn ohne_freigabe_wird_nur_abgelegt() {
    let pool = pool().await;
    assert_eq!(lauf(&pool, vec![meldung("4711", 100, "TH 1")]).await, 1);
    assert_eq!(zaehle(&pool, "einsatzvorschlag").await, 0);
    let deutung: String = sqlx::query_scalar("SELECT deutung FROM alarmmeldung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(deutung, Deutung::OhneFreigabe.as_str());
    // Derselbe Stand im nächsten Lauf: nichts Neues, auch kein Wiederholungszähler.
    assert_eq!(lauf(&pool, vec![meldung("4711", 100, "TH 1")]).await, 0);
    let erneut: i64 = sqlx::query_scalar("SELECT erneut_empfangen_anzahl FROM alarmmeldung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(erneut, 0);
}

#[tokio::test]
async fn mit_freigabe_wird_ein_vorschlag_der_art() {
    let pool = pool().await;
    freigeben(&pool).await;
    assert!(adapter(&pool).await.freigabe().is_some());
    assert_eq!(lauf(&pool, vec![meldung("4711", 100, "TH 1")]).await, 1);
    let liste = repo::offene(&pool, 1, JETZT).await.unwrap();
    assert_eq!(liste.len(), 1);
    let v = &liste[0];
    assert_eq!(v.state, VorschlagZustand::Offen);
    assert_eq!(v.source.kind, QuelleArt::Adapter);
    assert_eq!(v.source.access_id, "d1");
    assert_eq!(v.source.name, "Divera Musterstadt");
    assert_eq!(v.source.profile, Some(Profil::Divera));
    assert_eq!(v.stichwort.as_deref(), Some("TH 1"));
    let verlauf = repo::verlauf(&pool, v.id).await.unwrap();
    assert_eq!(verlauf.len(), 1);
}

#[tokio::test]
async fn neue_fassung_schreibt_fort_alte_nicht() {
    let pool = pool().await;
    freigeben(&pool).await;
    lauf(&pool, vec![meldung("4711", 100, "TH 1")]).await;
    assert_eq!(lauf(&pool, vec![meldung("4711", 160, "TH 2")]).await, 1);
    // Eine ältere Fassung (etwa nach dem Löschen der Rohdaten) übernimmt er nicht noch einmal.
    assert_eq!(lauf(&pool, vec![meldung("4711", 100, "TH 1")]).await, 0);
    let liste = repo::offene(&pool, 1, JETZT).await.unwrap();
    assert_eq!(liste.len(), 1);
    assert_eq!(liste[0].stichwort.as_deref(), Some("TH 2"));
    assert_eq!(zaehle(&pool, "alarmmeldung").await, 2);
}

#[tokio::test]
async fn ende_ohne_offenen_vorschlag_bleibt_liegen() {
    let pool = pool().await;
    freigeben(&pool).await;
    let mut ende = meldung("4711", 100, "TH 1");
    ende.nur_bei_offenem_vorschlag = true;
    assert_eq!(lauf(&pool, vec![ende.clone()]).await, 0);
    assert_eq!(zaehle(&pool, "alarmmeldung").await, 0);

    // Mit offenem Vorschlag beendet dieselbe Meldung ihn.
    lauf(&pool, vec![meldung("4711", 90, "TH 1")]).await;
    if let Some(a) = ende.alarm.as_mut() {
        a.art = AlarmArt::Abschluss;
    }
    assert_eq!(lauf(&pool, vec![ende]).await, 1);
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM einsatzvorschlag")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(zustand, "beendet");
}

#[tokio::test]
async fn entfernte_freigabe_gilt_im_naechsten_lauf() {
    let pool = pool().await;
    freigeben(&pool).await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::freigabe_setzen(&mut conn, 1, "d1", None, 7, JETZT)
        .await
        .unwrap();
    drop(conn);
    // Der Lauf hält noch den alten Stand des Adapters; die Freigabe liest er neu.
    let u = AlarmUebernahme::new(Profil::Divera, vec![meldung("4711", 100, "TH 1")]);
    let mut conn = pool.acquire().await.unwrap();
    u.uebernehmen(&mut conn, &a).await.unwrap();
    drop(conn);
    assert_eq!(zaehle(&pool, "einsatzvorschlag").await, 0);
}

#[test]
fn zu_grosse_rohdaten_stehen_nur_mit_ihrer_groesse() {
    let gross = json!({ "text": "x".repeat(ROHDATEN_MAX) });
    let i = inhalt(Some("1".into()), None, &gross);
    assert!(i.rohdaten.len() < 100);
    assert!(i.rohdaten.contains("zu_gross"));
    assert_eq!(i.inhalt_hash.len(), 64);
}
