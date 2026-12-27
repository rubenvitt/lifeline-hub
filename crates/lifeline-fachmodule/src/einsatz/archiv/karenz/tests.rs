//! Karenz nach dem Archivieren (LLH-2635): Löschersuchen, Wiederherstellen, Phase B und der
//! Hinweis „Einsatz archiviert“.

use super::*;
use crate::einsatz::archiv::loeschersuchen::tests::{
    antrag, archiv_in_karenz, bloecke, enthaelt, klartext, offen, Archiv,
};
use chrono::Duration;

async fn erika(pool: &SqlitePool, a: &Archiv) -> (Option<String>, Option<String>) {
    sqlx::query_as("SELECT name, melder_kontakt FROM einsatz_person WHERE id = ?")
        .bind(a.erika)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn letzter_etb(pool: &SqlitePool, id: i64) -> String {
    crate::einsatz::archiv::tests::letzter_etb(pool, id).await
}

#[tokio::test]
async fn person_im_klartext_und_in_neu_gebauten_bloecken_geschwaerzt() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    let vorher = bloecke(&pool, a.einsatz).await;
    assert_eq!(vorher.len(), 2);
    assert!(enthaelt(
        &klartext(&vorher[0].3, &a.identitaet),
        b"Mustermann"
    ));

    // Noch nicht fällig: nichts zu tun, auch nicht für den allgemeinen Lauf.
    let frisch = antrag(&pool, &a, 1).await;
    assert!(faellige_einsaetze(&pool, Utc::now())
        .await
        .unwrap()
        .is_empty());
    sqlx::query("DELETE FROM schwaerzung_antrag WHERE id = ?")
        .bind(frisch)
        .execute(&pool)
        .await
        .unwrap();

    let antrag = antrag(&pool, &a, 25).await;
    assert_eq!(
        faellige_einsaetze(&pool, Utc::now()).await.unwrap(),
        vec![a.einsatz]
    );
    // Der Befehl mit dem Archiv-Schlüssel ist in der Karenz nicht zuständig.
    assert!(
        crate::einsatz::archiv::loeschersuchen::faellige_einsaetze(&pool, Utc::now(), None)
            .await
            .unwrap()
            .is_empty()
    );
    let etb_ids = vollziehen(&pool, a.einsatz, Utc::now()).await.unwrap();
    assert_eq!(etb_ids.len(), 1);
    assert!(!offen(&pool, antrag).await);
    assert_eq!(erika(&pool, &a).await, (None, None), "Klartext geschwärzt");

    // Gleiche Nummern und Fristen, neuer Inhalt ohne Erika; Max bleibt.
    let nachher = bloecke(&pool, a.einsatz).await;
    assert_eq!(nachher.len(), 2);
    for (alt, neu) in vorher.iter().zip(&nachher) {
        assert_eq!((alt.0, &alt.1), (neu.0, &neu.1));
        assert_ne!(alt.2, neu.2, "neuer sha256");
        let klar = klartext(&neu.3, &a.identitaet);
        assert!(!enthaelt(&klar, b"Mustermann") && !enthaelt(&klar, b"0171 2345678"));
        assert!(enthaelt(&klar, b"Nachbar"));
    }
    // Block 2 trägt weiter keine Personenauskunft (Melderkontakt von Max).
    assert!(enthaelt(
        &klartext(&nachher[0].3, &a.identitaet),
        b"0160 1111111"
    ));
    assert!(!enthaelt(
        &klartext(&nachher[1].3, &a.identitaet),
        b"0160 1111111"
    ));

    let etb = letzter_etb(&pool, a.einsatz).await;
    assert!(
        etb.contains("R-001") && etb.contains("Die 2 Blöcke des Archivs sind ohne sie neu gebaut"),
        "{etb}"
    );
    // Ein zweiter Lauf tut nichts.
    assert!(vollziehen(&pool, a.einsatz, Utc::now())
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn ohne_gepruefte_schluessel_wird_das_archiv_verworfen() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    sqlx::query("DELETE FROM org_archiv_empfaenger")
        .execute(&pool)
        .await
        .unwrap();
    let antrag = antrag(&pool, &a, 25).await;
    assert_eq!(
        vollziehen(&pool, a.einsatz, Utc::now())
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(!offen(&pool, antrag).await);
    assert!(bloecke(&pool, a.einsatz).await.is_empty());
    assert_eq!(erika(&pool, &a).await, (None, None));
    let etb = letzter_etb(&pool, a.einsatz).await;
    assert!(etb.contains("Das Archiv (2 Blöcke) ist gelöscht"), "{etb}");
}

#[tokio::test]
async fn einsatz_antrag_in_der_karenz_schwaerzt_und_loescht_das_archiv() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    let gestellt = Utc::now() - Duration::hours(25);
    sqlx::query(
        "INSERT INTO schwaerzung_antrag (einsatz_id, ziel_art, ziel_id, aktenzeichen, \
            beantragt_von, beantragt_at, faellig_at) VALUES (?, 'einsatz', NULL, 'DS-1', ?, ?, ?)",
    )
    .bind(a.einsatz)
    .bind(a.leit)
    .bind(crate::zeit::formatiere_utc(gestellt))
    .bind(crate::zeit::formatiere_utc(gestellt + Duration::hours(24)))
    .execute(&pool)
    .await
    .unwrap();
    let live = crate::live::LiveHub::new();
    assert_eq!(
        crate::aufbewahrung::antrag::vollziehe_faellige(&pool, &live, Utc::now()).await,
        1
    );
    assert!(bloecke(&pool, a.einsatz).await.is_empty());
    let geschwaerzt: Option<String> =
        sqlx::query_scalar("SELECT geschwaerzt_at FROM einsatz WHERE id = ?")
            .bind(a.einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(geschwaerzt.is_some());
    let etb = letzter_etb(&pool, a.einsatz).await;
    assert!(
        etb.contains("das Archiv des Einsatzes (2 Blöcke) ist unwiderruflich gelöscht"),
        "{etb}"
    );
}

#[tokio::test]
async fn phase_b_wartet_auf_ein_offenes_loeschersuchen() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    sqlx::query("UPDATE einsatz SET geloescht_at = datetime('now', '-31 days') WHERE id = ?")
        .bind(a.einsatz)
        .execute(&pool)
        .await
        .unwrap();
    // Gestellt, noch nicht fällig: Phase B schwärzt nicht, sonst behielten die Blöcke Erika.
    let antrag = antrag(&pool, &a, 1).await;
    let jetzt = crate::zeit::jetzt();
    assert!(
        !crate::einsatz::repo::schwaerze_einsatz(&pool, a.einsatz, &jetzt)
            .await
            .unwrap()
    );
    assert!(crate::einsatz::repo::faellige_purge(&pool, 30)
        .await
        .unwrap()
        .is_empty());
    // Der Lauf nach 24 Stunden: erst das Löschersuchen in der Karenz, dann Phase B.
    let live = crate::live::LiveHub::new();
    let spaeter = Utc::now() + Duration::hours(25);
    crate::einsatz::purge_scheduler::tick_einmal(&pool, &live, spaeter).await;
    assert!(!offen(&pool, antrag).await);
    let geschwaerzt: Option<String> =
        sqlx::query_scalar("SELECT geschwaerzt_at FROM einsatz WHERE id = ?")
            .bind(a.einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(geschwaerzt.is_some());
    for b in bloecke(&pool, a.einsatz).await {
        assert!(!enthaelt(&klartext(&b.3, &a.identitaet), b"Mustermann"));
    }
}

#[tokio::test]
async fn wiederherstellen_verwirft_das_archiv_und_die_nachbereitung() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    crate::einsatz::repo::wiederherstellen(&pool, a.einsatz, a.leit, 1, None, Utc::now())
        .await
        .unwrap();
    assert!(bloecke(&pool, a.einsatz).await.is_empty());
    let (geloescht, nachbereitung): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT geloescht_at, nachbereitung_bis FROM einsatz WHERE id = ?")
            .bind(a.einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((geloescht, nachbereitung), (None, None));
    assert_eq!(erika(&pool, &a).await.0.as_deref(), Some("Mustermann"));
    let etb = letzter_etb(&pool, a.einsatz).await;
    assert!(
        etb.contains("Das Archiv (2 Blöcke) ist verworfen; die Nachbereitung entfällt"),
        "{etb}"
    );
    // Der nächste Lauf archiviert ihn nicht gleich wieder, ein neues Ende der Nachbereitung schon.
    let jetzt = crate::zeit::jetzt();
    assert!(crate::einsatz::archiv::faellige(&pool, &jetzt)
        .await
        .unwrap()
        .is_empty());
    sqlx::query("UPDATE einsatz SET nachbereitung_bis = datetime('now', '-1 minute') WHERE id = ?")
        .bind(a.einsatz)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        crate::einsatz::archiv::faellige(&pool, &jetzt)
            .await
            .unwrap(),
        vec![a.einsatz]
    );
}

#[tokio::test]
async fn hinweis_einsatz_archiviert_an_die_admins_bis_zum_download() {
    let pool = crate::db::test_pool().await;
    let a = archiv_in_karenz(&pool).await;
    let admin: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle) \
         VALUES (1, 'Ada Admin', 'ada-' || abs(random()), 'hash', 'admin') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let live = crate::live::LiveHub::new();
    crate::einsatz::archiv::archiviert_melden(&pool, &live, a.einsatz).await;
    let zeilen: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT benutzer_id, quittiert_at FROM benachrichtigung \
         WHERE art = 'einsatz_archiviert' AND einsatz_id = ?",
    )
    .bind(a.einsatz)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(zeilen, vec![(admin, None)], "nur die Admins, trotz Sperre");

    // Sichtbar: Titel und Sprung in die Archivakte.
    let recht = crate::benachrichtigung::aufloesung::Leserecht::laden(&pool, a.einsatz)
        .await
        .unwrap();
    let benutzer: crate::auth::Benutzer = sqlx::query_as(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
            aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ?",
    )
    .bind(admin)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(recht.darf_art(
        &benutzer,
        crate::benachrichtigung::BenachrichtigungArt::EinsatzArchiviert,
        None
    ));
    assert!(
        !recht.darf(&benutzer, None),
        "der Einsatz selbst ist gesperrt"
    );

    crate::einsatz::archiv::archiviert_erledigen(&pool, &live, a.einsatz).await;
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM benachrichtigung WHERE art = 'einsatz_archiviert' \
         AND quittiert_at IS NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(offen, 0);
}
