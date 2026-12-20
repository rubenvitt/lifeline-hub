//! Nachholen der Zugangsspur (LLH-2629): jeder übernommene Eintrag endet nachgeholt oder als
//! gemeldeter Verlust, keiner still.

use super::*;
use crate::auth::admin_audit::AdminAktion;
use crate::auth::audit::Ereignis;

/// Kurzer Takt mit langer Frist: der Lauf versucht es oft und endet nur durch Erfolg oder Ende.
const SCHNELL: Takt = Takt {
    erster: Duration::from_millis(20),
    hoechster: Duration::from_millis(100),
    frist: Duration::from_secs(3600),
};

fn anmeldung(zeitpunkt: &str) -> Zeile {
    Zeile::Anmeldung(AnmeldeZeile {
        ereignis: Ereignis::LoginFehlgeschlagen,
        benutzername: Some("admin".to_string()),
        benutzer_id: None,
        peer_ip: Some("192.0.2.1".to_string()),
        provider: "passwort".to_string(),
        zeitpunkt: zeitpunkt.to_string(),
    })
}

fn admin(zeitpunkt: &str) -> Zeile {
    Zeile::Admin(AdminZeile {
        aktion: AdminAktion::BenutzerDeaktiviert,
        akteur_id: None,
        akteur_name: "gegenstelle".to_string(),
        ziel_benutzer_id: None,
        ziel: "jemand".to_string(),
        detail: None,
        peer_ip: None,
        org_id: 1,
        zeitpunkt: zeitpunkt.to_string(),
    })
}

/// Ein geschlossener Pool: jeder Versuch scheitert sofort.
async fn geschlossener_pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    pool.close().await;
    pool
}

async fn zeitpunkte(pool: &SqlitePool, sql: &'static str) -> Vec<String> {
    sqlx::query_scalar(sql).fetch_all(pool).await.unwrap()
}

/// Kern von LLH-2629: Hält ein fremder Schreiber die Datenbank länger als `busy_timeout`, scheitert
/// der erste Versuch beider Spuren; nach dem Lösen stehen beide Einträge mit ihrem Zeitpunkt da.
#[tokio::test]
async fn gesperrte_datenbank_beide_spuren_werden_nachgeholt() {
    let (_dir, pool) = crate::db::test_pool_datei().await;
    let nachholer = Nachholer::neu(SCHNELL, GRENZE);

    let mut sperre = pool.acquire().await.unwrap();
    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *sperre)
        .await
        .unwrap();

    let (a, b) = tokio::join!(
        nachholer.schreiben(&pool, anmeldung("2026-12-20 10:00:00")),
        nachholer.schreiben(&pool, admin("2026-12-20 10:00:01")),
    );
    let (a, b) = (a.expect("übernommen"), b.expect("übernommen"));
    assert_eq!(nachholer.wartend(), 2);

    sqlx::query("COMMIT").execute(&mut *sperre).await.unwrap();
    drop(sperre);

    assert_eq!(a.await.unwrap(), Ausgang::Nachgeholt);
    assert_eq!(b.await.unwrap(), Ausgang::Nachgeholt);
    assert_eq!(nachholer.wartend(), 0);
    assert_eq!(
        zeitpunkte(&pool, "SELECT zeitpunkt FROM auth_audit").await,
        vec!["2026-12-20 10:00:00".to_string()]
    );
    assert_eq!(
        zeitpunkte(&pool, "SELECT zeitpunkt FROM admin_audit").await,
        vec!["2026-12-20 10:00:01".to_string()]
    );
}

#[tokio::test]
async fn gelingt_der_erste_versuch_wartet_nichts() {
    let pool = crate::db::test_pool().await;
    let nachholer = Nachholer::neu(SCHNELL, GRENZE);
    assert!(nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .is_none());
    assert_eq!(nachholer.wartend(), 0);
    assert_eq!(
        zeitpunkte(&pool, "SELECT zeitpunkt FROM auth_audit").await,
        vec!["2026-12-20 10:00:00".to_string()]
    );
}

#[tokio::test]
async fn nach_der_frist_ist_der_eintrag_verloren() {
    let pool = geschlossener_pool().await;
    let nachholer = Nachholer::neu(
        Takt {
            frist: Duration::from_millis(100),
            ..SCHNELL
        },
        GRENZE,
    );
    let lauf = nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .expect("übernommen");
    assert_eq!(lauf.await.unwrap(), Ausgang::Verloren(Verlust::Frist));
    assert_eq!(nachholer.wartend(), 0);
}

#[tokio::test]
async fn ueber_der_grenze_wird_nichts_mehr_uebernommen() {
    let pool = geschlossener_pool().await;
    let nachholer = Nachholer::neu(SCHNELL, 1);
    let erster = nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .expect("übernommen");
    assert!(
        nachholer
            .schreiben(&pool, admin("2026-12-20 10:00:01"))
            .await
            .is_none(),
        "der zweite übersteigt die Grenze und ist verloren"
    );
    assert_eq!(nachholer.wartend(), 1);

    nachholer.zum_ende(Duration::from_secs(5)).await;
    assert_eq!(erster.await.unwrap(), Ausgang::Verloren(Verlust::Ende));
    assert_eq!(nachholer.wartend(), 0);
}

/// Beim Herunterfahren wartet niemand den langen Abstand ab: der letzte Versuch kommt sofort und
/// holt den Eintrag nach, wenn die Datenbank inzwischen wieder geht.
#[tokio::test]
async fn zum_ende_holt_sofort_nach() {
    let pool = crate::db::test_pool().await;
    let nachholer = Nachholer::neu(
        Takt {
            erster: Duration::from_secs(3600),
            hoechster: Duration::from_secs(3600),
            frist: Duration::from_secs(3600),
        },
        GRENZE,
    );
    // Ohne Tabelle scheitert der erste Versuch sofort; danach steht sie wieder.
    sqlx::query("ALTER TABLE auth_audit RENAME TO auth_audit_weg")
        .execute(&pool)
        .await
        .unwrap();
    let lauf = nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .expect("übernommen");
    sqlx::query("ALTER TABLE auth_audit_weg RENAME TO auth_audit")
        .execute(&pool)
        .await
        .unwrap();

    nachholer.zum_ende(Duration::from_secs(5)).await;
    assert_eq!(nachholer.wartend(), 0);
    assert_eq!(lauf.await.unwrap(), Ausgang::Nachgeholt);
    assert_eq!(
        zeitpunkte(&pool, "SELECT zeitpunkt FROM auth_audit").await,
        vec!["2026-12-20 10:00:00".to_string()]
    );
}

#[tokio::test]
async fn nach_dem_ende_wird_nichts_mehr_uebernommen() {
    let pool = geschlossener_pool().await;
    let nachholer = Nachholer::neu(SCHNELL, GRENZE);
    nachholer.zum_ende(Duration::from_millis(10)).await;
    assert!(nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .is_none());
    assert_eq!(nachholer.wartend(), 0);
}

/// Bricht die Laufzeit einen Lauf ab (Herunterfahren ohne `zum_ende`), zählt die Wache ihn
/// trotzdem ab und meldet ihn.
#[tokio::test]
async fn abgebrochener_lauf_wird_abgezaehlt() {
    let pool = geschlossener_pool().await;
    let nachholer = Nachholer::neu(SCHNELL, GRENZE);
    let lauf = nachholer
        .schreiben(&pool, anmeldung("2026-12-20 10:00:00"))
        .await
        .expect("übernommen");
    lauf.abort();
    assert!(lauf.await.unwrap_err().is_cancelled());
    assert_eq!(nachholer.wartend(), 0);
}
