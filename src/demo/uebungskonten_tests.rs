//! Repo-Tests der Übungskonten (LLH-2316, ADR-0164) über `importieren_mit_konten_tx` und
//! `entfernen_tx`, gefahren wie die Route: in `write_retry!`.

use chrono::NaiveDateTime;
use sqlx::SqlitePool;

use super::import::{importieren_mit_konten_tx, importieren_tx, ImportErgebnis};
use super::test_hilfen::{admin_anlegen, anzahl, kataloge_seeden, org_anlegen};
use super::uebungskonten::{benutzername, UebungskontoRolle, UebungskontoVorlage};
use super::{DemoBericht, DemoBerichtZeile, DemoLage, DemoStammdatenArt};
use crate::error::AppError;

const JETZT: &str = "2026-12-06 12:00:00";
fn jetzt() -> NaiveDateTime {
    crate::zeit::parse(JETZT).unwrap()
}

struct Org {
    org: i64,
    admin: i64,
}

async fn org_mit_admin(pool: &SqlitePool, org_id: i64) -> Org {
    org_anlegen(pool, org_id).await;
    kataloge_seeden(pool, org_id).await;
    let admin = admin_anlegen(pool, org_id).await;
    Org { org: org_id, admin }
}

fn vorlagen(kennung: &str) -> Vec<UebungskontoVorlage> {
    vec![
        UebungskontoVorlage {
            rolle: UebungskontoRolle::Fuehrung,
            passwort_hash: format!("hash-fuehrung-{kennung}"),
        },
        UebungskontoVorlage {
            rolle: UebungskontoRolle::Mitarbeit,
            passwort_hash: format!("hash-mitarbeit-{kennung}"),
        },
    ]
}

async fn importieren(
    pool: &SqlitePool,
    org: &Org,
    konten: &[UebungskontoVorlage],
) -> Result<ImportErgebnis, AppError> {
    crate::write_retry!(pool, |conn| {
        importieren_mit_konten_tx(
            conn,
            org.org,
            org.admin,
            DemoLage::Starkregen,
            jetzt(),
            konten,
        )
        .await
    })
}

fn konto_zeile(bericht: &DemoBericht) -> DemoBerichtZeile {
    *bericht
        .je_art
        .iter()
        .find(|z| z.art == DemoStammdatenArt::Konto)
        .expect("Berichtszeile konto")
}

/// `(benutzer, rolle, funktion)` der Mitglieder des Einsatzes, nach Benutzer.
async fn mitglieder(pool: &SqlitePool, einsatz_id: i64) -> Vec<(i64, String, Option<String>)> {
    sqlx::query_as(
        "SELECT benutzer_id, einsatz_rolle, fuehrungsfunktion FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? ORDER BY benutzer_id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn ohne_konten_bleiben_benutzer_und_mitglieder_gleich() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let benutzer_vorher = anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await;
    let neu = crate::write_retry!(&pool, |conn| {
        importieren_tx(conn, org.org, org.admin, DemoLage::Starkregen, jetzt()).await
    })
    .unwrap();
    assert!(neu.konten.is_empty());
    assert_eq!(
        anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await,
        benutzer_vorher
    );
    assert_eq!(
        mitglieder(&pool, neu.einsatz_id).await,
        vec![(org.admin, "einsatzleitung".to_string(), None)]
    );
    let z = konto_zeile(&neu.bericht);
    assert_eq!((z.angelegt, z.mitbenutzt), (0, 0));
}

#[tokio::test]
async fn mit_konten_entstehen_zwei_markierte_konten_mit_rollen() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let neu = importieren(&pool, &org, &vorlagen("a")).await.unwrap();

    assert_eq!(neu.konten.len(), 2);
    let fuehrung = &neu.konten[0];
    let mitarbeit = &neu.konten[1];
    assert_eq!(fuehrung.benutzername, "uebung-fuehrung-starkregen-1");
    assert_eq!(fuehrung.anzeigename, "Übung Führung (Starkregen)");
    assert_eq!(mitarbeit.benutzername, "uebung-mitarbeit-starkregen-1");
    assert_eq!(mitarbeit.anzeigename, "Übung Mitarbeit (Starkregen)");
    assert!(!fuehrung.wieder_genutzt && !mitarbeit.wieder_genutzt);

    assert_eq!(
        mitglieder(&pool, neu.einsatz_id).await,
        vec![
            (org.admin, "einsatzleitung".to_string(), None),
            (
                fuehrung.benutzer_id,
                "fuehrungspersonal".to_string(),
                Some("s2".to_string())
            ),
            (mitarbeit.benutzer_id, "mitarbeit".to_string(), None),
        ]
    );
    for (konto, hash) in [(fuehrung, "hash-fuehrung-a"), (mitarbeit, "hash-mitarbeit-a")] {
        let zeile: (i64, i64, String, String, String, i64) = sqlx::query_as(
            "SELECT aktiv, passwort_wechsel_pflicht, system_rolle, org_rolle, passwort_hash, org_id \
             FROM benutzer WHERE id = ?",
        )
        .bind(konto.benutzer_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            zeile,
            (1, 1, "keiner".into(), "keine".into(), hash.into(), 1),
            "{}",
            konto.benutzername
        );
        assert_eq!(
            anzahl(
                &pool,
                "SELECT COUNT(*) FROM demo_herkunft WHERE tabelle = 'konto' AND datensatz_id = ?",
                konto.benutzer_id
            )
            .await,
            1
        );
        assert_eq!(
            anzahl(
                &pool,
                "SELECT COUNT(*) FROM personal WHERE benutzer_id = ?",
                konto.benutzer_id
            )
            .await,
            0,
            "nie mit Personal verknüpft (D8)"
        );
    }
    let z = konto_zeile(&neu.bericht);
    assert_eq!((z.angelegt, z.mitbenutzt), (2, 0));
    let gespeichert: String = sqlx::query_scalar("SELECT bericht FROM demo_import WHERE id = ?")
        .bind(neu.import_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(
        !gespeichert.contains("hash-"),
        "kein Hash im Bericht: {gespeichert}"
    );
}

#[tokio::test]
async fn fremdes_konto_gleichen_namens_bricht_mit_konflikt() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'Echt', 'Uebung-Fuehrung-starkregen-1', 'x')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let benutzer_vorher = anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await;

    match importieren(&pool, &org, &vorlagen("a")).await {
        Err(AppError::Conflict(meldung)) => {
            assert!(
                meldung.contains("uebung-fuehrung-starkregen-1"),
                "{meldung}"
            )
        }
        anders => panic!("erwartet Conflict, bekam {anders:?}"),
    }
    assert_eq!(anzahl(&pool, "SELECT COUNT(*) FROM demo_import WHERE id > ?", 0).await, 0);
    assert_eq!(
        anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await,
        benutzer_vorher
    );
}

#[tokio::test]
async fn zweite_org_bekommt_eigene_konten() {
    let pool = crate::db::test_pool().await;
    let a = org_mit_admin(&pool, 1).await;
    let b = org_mit_admin(&pool, 2).await;
    importieren(&pool, &a, &vorlagen("a")).await.unwrap();
    let neu_b = importieren(&pool, &b, &vorlagen("b")).await.unwrap();
    assert_eq!(
        neu_b
            .konten
            .iter()
            .map(|k| k.benutzername.as_str())
            .collect::<Vec<_>>(),
        vec![
            benutzername(UebungskontoRolle::Fuehrung, DemoLage::Starkregen, 2).as_str(),
            benutzername(UebungskontoRolle::Mitarbeit, DemoLage::Starkregen, 2).as_str(),
        ]
    );
    let orgs: Vec<i64> = sqlx::query_scalar(
        "SELECT b.org_id FROM benutzer b JOIN demo_herkunft dh \
           ON dh.tabelle = 'konto' AND dh.datensatz_id = b.id ORDER BY b.id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(orgs, vec![1, 1, 2, 2]);
}

// ---------------------------------------------------------------------------------------------
// Entfernen und Wiederaufnahme (Task 4)
// ---------------------------------------------------------------------------------------------

async fn entfernen(pool: &SqlitePool, org: &Org) -> super::entfernen::EntfernenErgebnis {
    crate::write_retry!(pool, |conn| {
        super::entfernen::entfernen_mit_konten_tx(conn, org.org, DemoLage::Starkregen).await
    })
    .unwrap()
}

async fn aktiv(pool: &SqlitePool, benutzer_id: i64) -> i64 {
    anzahl(pool, "SELECT aktiv FROM benutzer WHERE id = ?", benutzer_id).await
}

async fn sitzungen(pool: &SqlitePool, benutzer_id: i64) -> i64 {
    anzahl(
        pool,
        "SELECT COUNT(*) FROM session WHERE benutzer_id = ?",
        benutzer_id,
    )
    .await
}

/// Meldet das Konto an und liefert die Kennung der Sitzung (nicht das Token).
async fn anmelden(pool: &SqlitePool, benutzer_id: i64) -> String {
    crate::auth::session::anlegen(
        pool,
        benutzer_id,
        None,
        crate::auth::provider::Anmeldeweg::Passwort,
    )
    .await
    .unwrap();
    sqlx::query_scalar("SELECT kennung FROM session WHERE benutzer_id = ?")
        .bind(benutzer_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn entfernen_deaktiviert_und_behaelt_die_marke() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let neu = importieren(&pool, &org, &vorlagen("a")).await.unwrap();
    let mitarbeit = neu.konten[1].benutzer_id;
    let sitzung = anmelden(&pool, mitarbeit).await;

    let weg = entfernen(&pool, &org).await;

    assert_eq!(weg.deaktiviert.len(), 2);
    let gemeldet: Vec<&String> = weg.deaktiviert.iter().flat_map(|k| &k.sitzungen).collect();
    assert_eq!(gemeldet, vec![&sitzung]);
    for konto in &neu.konten {
        assert_eq!(aktiv(&pool, konto.benutzer_id).await, 0, "{}", konto.benutzername);
        assert_eq!(sitzungen(&pool, konto.benutzer_id).await, 0);
        assert_eq!(
            anzahl(
                &pool,
                "SELECT COUNT(*) FROM demo_herkunft WHERE tabelle = 'konto' AND datensatz_id = ?",
                konto.benutzer_id
            )
            .await,
            1,
            "die Marke bleibt"
        );
    }
    let z = konto_zeile(&weg.bericht);
    assert_eq!((z.entfernt, z.behalten), (2, 0));
}

#[tokio::test]
async fn neuer_import_nimmt_deaktivierte_konten_wieder() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let erst = importieren(&pool, &org, &vorlagen("a")).await.unwrap();
    entfernen(&pool, &org).await;
    let benutzer_vorher = anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await;

    let wieder = importieren(&pool, &org, &vorlagen("b")).await.unwrap();

    assert_eq!(
        anzahl(&pool, "SELECT COUNT(*) FROM benutzer WHERE id > ?", 0).await,
        benutzer_vorher,
        "kein neues Konto"
    );
    for (alt, neu) in erst.konten.iter().zip(&wieder.konten) {
        assert_eq!(alt.benutzer_id, neu.benutzer_id);
        assert!(neu.wieder_genutzt);
        assert_eq!(aktiv(&pool, neu.benutzer_id).await, 1);
    }
    let hash: String = sqlx::query_scalar("SELECT passwort_hash FROM benutzer WHERE id = ?")
        .bind(wieder.konten[0].benutzer_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(hash, "hash-fuehrung-b");
    let z = konto_zeile(&wieder.bericht);
    assert_eq!((z.angelegt, z.mitbenutzt), (0, 2));
    assert_eq!(
        anzahl(
            &pool,
            "SELECT COUNT(*) FROM demo_herkunft WHERE tabelle = 'konto' AND import_id = ?",
            wieder.import_id
        )
        .await,
        2,
        "die Marken hängen am neuen Kopf"
    );
}

#[tokio::test]
async fn neuer_import_nimmt_auch_von_hand_reaktivierte_konten() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let erst = importieren(&pool, &org, &vorlagen("a")).await.unwrap();
    entfernen(&pool, &org).await;
    let fuehrung = erst.konten[0].benutzer_id;
    sqlx::query("UPDATE benutzer SET aktiv = 1 WHERE id = ?")
        .bind(fuehrung)
        .execute(&pool)
        .await
        .unwrap();
    let sitzung = anmelden(&pool, fuehrung).await;

    let wieder = importieren(&pool, &org, &vorlagen("b")).await.unwrap();

    assert_eq!(wieder.konten[0].benutzer_id, fuehrung);
    assert!(wieder.konten[0].wieder_genutzt);
    assert_eq!(wieder.konten[0].beendete_sitzungen, vec![sitzung]);
    assert_eq!(sitzungen(&pool, fuehrung).await, 0);
}

#[tokio::test]
async fn neu_importieren_in_einer_transaktion_laesst_konten_aktiv() {
    let pool = crate::db::test_pool().await;
    let org = org_mit_admin(&pool, 1).await;
    let erst = importieren(&pool, &org, &vorlagen("a")).await.unwrap();
    let sitzung = anmelden(&pool, erst.konten[1].benutzer_id).await;

    let (weg, wieder) = crate::write_retry!(&pool, |conn| {
        let weg =
            super::entfernen::entfernen_mit_konten_tx(conn, org.org, DemoLage::Starkregen).await?;
        let wieder = importieren_mit_konten_tx(
            conn,
            org.org,
            org.admin,
            DemoLage::Starkregen,
            jetzt(),
            &vorlagen("b"),
        )
        .await?;
        Ok::<_, AppError>((weg, wieder))
    })
    .unwrap();

    assert_eq!(weg.deaktiviert.len(), 2);
    assert!(weg.deaktiviert.iter().any(|k| k.sitzungen == vec![sitzung.clone()]));
    for konto in &wieder.konten {
        assert!(konto.wieder_genutzt);
        assert_eq!(aktiv(&pool, konto.benutzer_id).await, 1);
        assert_eq!(sitzungen(&pool, konto.benutzer_id).await, 0);
    }
    assert_eq!(
        mitglieder(&pool, wieder.einsatz_id).await.len(),
        3,
        "Admin und beide Übungskonten im neuen Einsatz"
    );
}
