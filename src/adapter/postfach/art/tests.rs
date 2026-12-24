//! Art „Postfach“: Einstellungen, Stand und Übernahme mit einem geskripteten Abholer.

use std::collections::HashMap;
use std::sync::Mutex as StdMutex;

use age::secrecy::SecretString;
use serde_json::json;
use sqlx::SqlitePool;

use super::*;
use crate::adapter::art::check_einstellungen;
use crate::adapter::postfach::imap::{Abgeholt, Abgewiesen, Abweisung};

const JETZT: &str = "2026-12-24 10:00:00";

/// Liefert eine feste Abholung und merkt sich den Auftrag.
struct Skript {
    abholung: Result<Abholung, PostfachFehler>,
    gesehen: StdMutex<Vec<(bool, Option<Cursor>, Vec<u32>)>>,
}

impl Abholer for Skript {
    fn abholen<'a>(
        &'a self,
        _ziel: &'a PostfachZiel<'a>,
        auftrag: Auftrag<'a>,
    ) -> BoxFuture<'a, Result<Abholung, PostfachFehler>> {
        self.gesehen.lock().unwrap().push((
            auftrag.probe,
            auftrag.cursor,
            auftrag.erledigt.to_vec(),
        ));
        let a = self.abholung.clone();
        Box::pin(async move { a })
    }
}

fn skript(abholung: Result<Abholung, PostfachFehler>) -> Arc<Skript> {
    Arc::new(Skript {
        abholung,
        gesehen: StdMutex::new(Vec::new()),
    })
}

fn einstellungen() -> Map<String, Value> {
    json!({
        "host": "imap.example.org",
        "benutzer": "alarm@wache.example",
        "absender": "alarm@leitstelle.example; @ils.example",
        "profil": "freitext",
    })
    .as_object()
    .unwrap()
    .clone()
}

fn depesche(uid: u32, einsatznummer: &str) -> Abgeholt {
    Abgeholt {
        uid,
        roh: format!(
            "From: alarm@leitstelle.example\r\nSubject: Alarm\r\nMessage-ID: <m{uid}@ils>\r\n\
             Content-Type: text/plain; charset=utf-8\r\n\r\n\
             Einsatznummer: {einsatznummer}\r\nStichwort: B 2\r\n\
             Sachverhalt: ÜBUNG – Starkregen Musterstadt\r\n"
        )
        .into_bytes(),
    }
}

async fn pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    sqlx::raw_sql(
        "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga'); \
         INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (7, 1, 'Admin', 'admin', 'h'); \
         INSERT INTO adapter (id, org_id, art, name, intervall_s) \
             VALUES ('p1', 1, 'postfach', 'Postfach Leitstelle', 30);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::freigabe_setzen(
        &mut conn,
        1,
        "p1",
        Some(("Leitstelle Musterkreis", "2026-12-01")),
        7,
        JETZT,
    )
    .await
    .unwrap();
    pool
}

async fn adapter(pool: &SqlitePool) -> Adapter {
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::load_in_org(&mut conn, 1, "p1")
        .await
        .unwrap()
        .unwrap()
}

/// Ein Lauf wie im Rahmen: abrufen, übernehmen, Stand zurück.
async fn lauf(pool: &SqlitePool, art: &PostfachArt, probe: bool) -> Result<i64, Fehlschlag> {
    let a = adapter(pool).await;
    let e = einstellungen();
    let mut geheimnisse = HashMap::new();
    geheimnisse.insert(
        "passwort".to_string(),
        SecretString::from("geheim".to_string()),
    );
    let kontext = AbrufKontext::new(&a.id, 1, &e, &geheimnisse, false, probe)
        .with_art_stand(a.art_stand.as_deref());
    let u = art.abrufen(&kontext).await?;
    if probe {
        return Ok(u.anzahl());
    }
    let mut conn = pool.acquire().await.unwrap();
    Ok(u.uebernehmen(&mut conn, &a).await.unwrap())
}

async fn stand(pool: &SqlitePool) -> Stand {
    Stand::lesen(adapter(pool).await.art_stand.as_deref())
}

#[test]
fn einstellungen_werden_geprueft() {
    let art = PostfachArt::new(skript(Ok(Abholung::default())));
    assert!(check_einstellungen(&art, &einstellungen(), false).is_ok());
    let mit = |name: &str, wert: Value| {
        let mut e = einstellungen();
        e.insert(name.into(), wert);
        check_einstellungen(&art, &e, false)
    };
    assert!(mit("profil", json!("mau"))
        .unwrap_err()
        .starts_with("Profil"));
    assert!(mit("absender", json!("kein absender")).is_err());
    assert!(mit("port", json!(70000)).is_err());
    assert!(mit("ablage", json!("INBOX"))
        .unwrap_err()
        .starts_with("Ablageordner"));
    assert!(mit("ordner", json!("a\"b")).is_err());
    assert!(mit("freitext_stichwort", json!("EST; Alarmstichwort")).is_ok());
    let viele = (0..21)
        .map(|i| format!("B{i}"))
        .collect::<Vec<_>>()
        .join(";");
    assert!(mit("freitext_stichwort", json!(viele)).is_err());
    assert!(mit("unbekannt", json!("x")).is_err());
    assert!(art.is_alarm());
}

#[test]
fn stand_ist_robust() {
    assert_eq!(Stand::lesen(None), Stand::default());
    assert_eq!(Stand::lesen(Some("kaputt")), Stand::default());
    let s = Stand {
        schluessel: "k".into(),
        cursor: Some(Cursor {
            uidvalidity: 1,
            uid: 9,
        }),
        erledigt: vec![8, 9],
        abgewiesen: Abgewiesene::default(),
    };
    assert_eq!(Stand::lesen(Some(&serde_json::to_string(&s).unwrap())), s);
}

#[tokio::test]
async fn erster_lauf_setzt_basis_dann_kommen_mails_als_vorschlag() {
    let pool = pool().await;
    let basis = skript(Ok(Abholung {
        cursor: Some(Cursor {
            uidvalidity: 42,
            uid: 10,
        }),
        basis: true,
        ..Abholung::default()
    }));
    assert_eq!(
        lauf(&pool, &PostfachArt::new(basis.clone()), false).await,
        Ok(0)
    );
    assert_eq!(basis.gesehen.lock().unwrap()[0], (false, None, vec![]));
    let s = stand(&pool).await;
    assert_eq!(s.cursor.unwrap().uid, 10);
    assert_eq!(
        s.schluessel,
        "imap.example.org:993|alarm@wache.example|INBOX"
    );

    let neu = skript(Ok(Abholung {
        cursor: Some(Cursor {
            uidvalidity: 42,
            uid: 13,
        }),
        mails: vec![depesche(11, "2026-1"), depesche(12, "2026-2")],
        abgewiesen: vec![Abgewiesen {
            uid: 13,
            absender: Some("werbung@spam.example".into()),
            grund: Abweisung::Absender,
        }],
        ..Abholung::default()
    }));
    assert_eq!(
        lauf(&pool, &PostfachArt::new(neu.clone()), false).await,
        Ok(2)
    );
    assert_eq!(
        neu.gesehen.lock().unwrap()[0].1,
        Some(Cursor {
            uidvalidity: 42,
            uid: 10
        })
    );
    let vorschlaege: Vec<(String, String, Option<String>)> =
        sqlx::query_as("SELECT quelle_art, profil, external_id FROM einsatzvorschlag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(vorschlaege.len(), 2);
    assert_eq!(
        vorschlaege[0],
        ("adapter".into(), "postfach".into(), Some("2026-1".into()))
    );
    let s = stand(&pool).await;
    assert_eq!(s.cursor.unwrap().uid, 13);
    assert_eq!(s.erledigt, vec![11, 12]);
    assert_eq!(s.abgewiesen.anzahl, 1);
    assert_eq!(
        s.abgewiesen.absender.as_deref(),
        Some("werbung@spam.example")
    );
    assert_eq!(s.abgewiesen.zuletzt_at.is_some(), true);

    // Der nächste Lauf bekommt die erledigten zum Markieren; dieselbe Mail noch einmal (etwa
    // nach einem gescheiterten Commit) legt keinen zweiten Vorschlag an.
    let wieder = skript(Ok(Abholung {
        cursor: Some(Cursor {
            uidvalidity: 42,
            uid: 13,
        }),
        mails: vec![depesche(11, "2026-1")],
        ..Abholung::default()
    }));
    lauf(&pool, &PostfachArt::new(wieder.clone()), false)
        .await
        .unwrap();
    assert_eq!(wieder.gesehen.lock().unwrap()[0].2, vec![11, 12]);
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatzvorschlag")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 2);
}

#[tokio::test]
async fn anderer_server_beginnt_neu() {
    let pool = pool().await;
    let alt = Stand {
        schluessel: "anderer:993|x|INBOX".into(),
        cursor: Some(Cursor {
            uidvalidity: 42,
            uid: 99,
        }),
        erledigt: vec![98],
        abgewiesen: Abgewiesene::default(),
    };
    sqlx::query("UPDATE adapter SET art_stand = ? WHERE id = 'p1'")
        .bind(serde_json::to_string(&alt).unwrap())
        .execute(&pool)
        .await
        .unwrap();
    let s = skript(Ok(Abholung::default()));
    lauf(&pool, &PostfachArt::new(s.clone()), false)
        .await
        .unwrap();
    assert_eq!(s.gesehen.lock().unwrap()[0], (false, None, vec![]));
}

#[tokio::test]
async fn unlesbare_mail_bleibt_ungelesen_und_zaehlt() {
    let pool = pool().await;
    let s = skript(Ok(Abholung {
        cursor: Some(Cursor {
            uidvalidity: 42,
            uid: 5,
        }),
        mails: vec![Abgeholt {
            uid: 5,
            roh: Vec::new(),
        }],
        ..Abholung::default()
    }));
    lauf(&pool, &PostfachArt::new(s), false).await.unwrap();
    let st = stand(&pool).await;
    assert!(st.erledigt.is_empty());
    assert_eq!(st.abgewiesen.anzahl, 1);
}

#[tokio::test]
async fn probelauf_meldet_zahl_und_schreibt_nichts() {
    let pool = pool().await;
    let s = skript(Ok(Abholung {
        im_ordner: Some(7),
        ..Abholung::default()
    }));
    assert_eq!(lauf(&pool, &PostfachArt::new(s.clone()), true).await, Ok(7));
    assert!(s.gesehen.lock().unwrap()[0].0);
    assert!(adapter(&pool).await.art_stand.is_none());
}

#[tokio::test]
async fn fehler_des_postfachs_werden_codes_des_rahmens() {
    let pool = pool().await;
    let s = skript(Err(PostfachFehler::Anmeldung));
    assert_eq!(
        lauf(&pool, &PostfachArt::new(s), false)
            .await
            .unwrap_err()
            .art,
        AdapterFehler::Abgelehnt
    );
}
