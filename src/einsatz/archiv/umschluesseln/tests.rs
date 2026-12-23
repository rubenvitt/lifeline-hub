//! Archive an die aktuellen Archiv-Schlüssel neu verschlüsseln (LLH-2638, ADR-0190).

use super::*;
use crate::einsatz::archiv::loeschersuchen::tests::{bloecke, klartext, schluessel_von};
use crate::einsatz::archiv::tests::{einsatz, frist, leitung, schluessel, schluessel_eintragen};
use crate::einsatz::retention::Datenkategorie as K;
use chrono::Utc;

/// Ein Einsatz, archiviert in mehreren Blöcken an einen klassischen Schlüssel (der Stand vor
/// LLH-2638); liefert Einsatz und den privaten Schlüssel.
async fn klassisches_archiv(pool: &SqlitePool) -> (i64, crate::age_schluessel::Identitaet) {
    let leit = leitung(pool).await;
    let alt = schluessel_eintragen(pool, crate::age_schluessel::neue_klassische_identitaet()).await;
    let id = einsatz(pool, leit).await;
    frist(pool, id, K::Personenauskunft, 60).await;
    frist(pool, id, K::Behandlung, 3650).await;
    assert!(super::super::archivieren(pool, id, Utc::now())
        .await
        .unwrap());
    (id, alt)
}

fn oeffnet(inhalt: &[u8], id: &crate::age_schluessel::Identitaet) -> bool {
    age::Decryptor::new(inhalt)
        .unwrap()
        .decrypt(std::iter::once(id as &dyn age::Identity))
        .is_ok()
}

async fn spuren(pool: &SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit WHERE aktion = 'archiv_umgeschluesselt'")
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Die Org trägt einen pq-Schlüssel ein: die klassisch verschlüsselten Blöcke gehen an ihn, der
/// Inhalt bleibt gleich, Nummer und Frist bleiben, der klassische öffnet sie nicht mehr.
#[tokio::test]
async fn klassische_bloecke_gehen_an_den_pq_schluessel() {
    let pool = crate::db::test_pool().await;
    let (id, alt) = klassisches_archiv(&pool).await;
    let vorher = bloecke(&pool, id).await;
    assert!(vorher.len() > 1, "gestaffelt");
    // Nur der klassische Schlüssel: nichts zu tun.
    assert!(kandidaten(&pool, None, None).await.unwrap().is_empty());

    let pq = schluessel(&pool).await;
    assert_eq!(kandidaten(&pool, None, None).await.unwrap(), vec![id]);
    assert_eq!(
        kandidaten(&pool, Some(1), Some(id)).await.unwrap(),
        vec![id]
    );
    assert!(kandidaten(&pool, Some(2), None).await.unwrap().is_empty());

    let u = umschluesseln(&pool, id, &schluessel_von(&alt))
        .await
        .unwrap()
        .expect("umgeschlüsselt");
    assert_eq!(u.bloecke, vorher.len());
    let nachher = bloecke(&pool, id).await;
    let pq_abdruck = crate::org::archiv_empfaenger::fingerabdruck(&pq.to_public());
    for (a, n) in vorher.iter().zip(&nachher) {
        assert_eq!((a.0, &a.1), (n.0, &n.1), "Nummer und Frist bleiben");
        assert_ne!(a.2, n.2, "neuer sha256");
        assert!(oeffnet(&n.3, &pq), "Block {}: pq öffnet", n.0);
        assert!(!oeffnet(&n.3, &alt), "Block {}: klassisch nicht mehr", n.0);
        assert_eq!(klartext(&a.3, &alt), klartext(&n.3, &pq), "Inhalt gleich");
        assert_eq!(n.4, serde_json::to_string(&[&pq_abdruck]).unwrap());
    }
    assert_eq!(spuren(&pool).await, 1);
    // Ein zweiter Lauf hat nichts mehr zu tun.
    assert!(kandidaten(&pool, None, None).await.unwrap().is_empty());
    assert_eq!(
        umschluesseln(&pool, id, &schluessel_von(&pq))
            .await
            .unwrap(),
        None
    );
    assert_eq!(spuren(&pool).await, 1);
}

/// Eine hier eingespielte Kopie folgt dem neuen `sha256`, damit ein späteres Löschersuchen sie
/// weiter findet.
#[tokio::test]
async fn eingespielte_kopie_folgt_dem_neuen_sha256() {
    let pool = crate::db::test_pool().await;
    let (id, alt) = klassisches_archiv(&pool).await;
    let alt_sha = bloecke(&pool, id).await[0].2.clone();
    let leit = leitung(&pool).await;
    let kopie = einsatz(&pool, leit).await;
    sqlx::query(
        "INSERT INTO einsatz_archiv_eingespielt (einsatz_id, sha256, eingespielt_at, \
            loeschen_at) VALUES (?, ?, datetime('now'), datetime('now', '30 days'))",
    )
    .bind(kopie)
    .bind(&alt_sha)
    .execute(&pool)
    .await
    .unwrap();
    schluessel(&pool).await;
    umschluesseln(&pool, id, &schluessel_von(&alt))
        .await
        .unwrap()
        .expect("umgeschlüsselt");
    let neu_sha = bloecke(&pool, id).await[0].2.clone();
    let sha: String =
        sqlx::query_scalar("SELECT sha256 FROM einsatz_archiv_eingespielt WHERE einsatz_id = ?")
            .bind(kopie)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(sha, neu_sha);
}

#[tokio::test]
async fn falscher_schluessel_aendert_nichts() {
    let pool = crate::db::test_pool().await;
    let (id, _) = klassisches_archiv(&pool).await;
    schluessel(&pool).await;
    let vorher = bloecke(&pool, id).await;
    let fremd = crate::age_schluessel::neue_identitaet();
    let e = umschluesseln(&pool, id, &schluessel_von(&fremd))
        .await
        .unwrap_err();
    assert!(
        matches!(e, AppError::Validation(ref m) if m.contains("passt nicht")),
        "{e:?}"
    );
    assert_eq!(bloecke(&pool, id).await, vorher);
    assert_eq!(spuren(&pool).await, 0);
}

#[tokio::test]
async fn ohne_gepruefte_schluessel_aendert_nichts() {
    let pool = crate::db::test_pool().await;
    let (id, alt) = klassisches_archiv(&pool).await;
    sqlx::query("UPDATE org_archiv_empfaenger SET geprueft_at = NULL")
        .execute(&pool)
        .await
        .unwrap();
    assert!(kandidaten(&pool, None, None).await.unwrap().is_empty());
    let e = umschluesseln(&pool, id, &schluessel_von(&alt))
        .await
        .unwrap_err();
    assert!(
        matches!(e, AppError::Validation(ref m) if m.contains("geprüften")),
        "{e:?}"
    );
}

/// Ein zweiter Lauf hat umgeschlüsselt, während dieser baute: die Ablage prüft in ihrer
/// Transaktion und ändert nichts.
#[tokio::test]
async fn parallel_umgeschluesselt_waehrend_des_baus_aendert_nichts() {
    let pool = crate::db::test_pool().await;
    let (id, alt) = klassisches_archiv(&pool).await;
    schluessel(&pool).await;
    let s = schluessel_von(&alt);
    let bau = neu_bauen(&pool, id, &s).await.unwrap().expect("gebaut");
    umschluesseln(&pool, id, &s)
        .await
        .unwrap()
        .expect("der zweite Lauf schlüsselt um");
    let nach_dem_zweiten = bloecke(&pool, id).await;
    assert_eq!(ablegen(&pool, bau).await.unwrap(), None);
    assert_eq!(bloecke(&pool, id).await, nach_dem_zweiten);
    assert_eq!(spuren(&pool).await, 1);
}
