//! Ein Abgleich, der die Personenortung beendet, meldet die gelöschten Personen live (LLH-2162).
//! Eigene Test-Binärdatei wie `instanz_stammdaten_live.rs`: der Live-Verteiler des Melde-Tasks ist
//! prozessweit (`instanz::stammdaten::set_live`), andere Tests dürfen ihn nicht mitbenutzen.

mod common;
mod instanz_hilfen;

use instanz_hilfen::*;

#[tokio::test]
async fn beendete_personenortung_meldet_die_geloeschte_person_live() {
    // LLH-2162: Schaltet der Hub die Personenortung aus, verschwindet die Person am ELW auch auf
    // offenen Lagekarten, über dasselbe Ereignis wie an den Handwegen.
    let hub = instanz().await;
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let elw = instanz_aus(app, pool).await;
    lifeline_hub::instanz::stammdaten::set_live(live.clone());
    schluessel(&hub).await;
    koppeln(&hub, &elw).await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, ortung_im_einsatz, ortung_personen) \
         VALUES (1, 1, 1)",
    )
    .await;
    melden(&elw).await;
    let person = elw_helfer_mit_position(&elw).await;
    let e: i64 = eine(
        &elw.pool,
        &format!("SELECT einsatz_id FROM einsatz_personal WHERE id = {person}"),
    )
    .await;
    let mut rx = live.abonniere(e);

    exec(
        &hub.pool,
        "UPDATE org_einstellungen SET ortung_personen = 0 WHERE org_id = 1",
    )
    .await;
    melden(&elw).await;
    assert_eq!(personen_lat(&elw, person).await, None);
    let mut personal = Vec::new();
    while let Ok(m) = rx.try_recv() {
        if m.event == lifeline_hub::live::LiveEvent::Personal {
            personal.push(serde_json::from_str::<serde_json::Value>(&m.data).unwrap());
        }
    }
    assert_eq!(personal.len(), 1, "{personal:?}");
    assert_eq!(personal[0]["personal_id"], person);
}
