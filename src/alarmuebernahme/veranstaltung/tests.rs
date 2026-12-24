//! Tests des Abgleichs Veranstaltung → Einsatzvorschlag (Design-Doc D15).

use sqlx::SqlitePool;

use super::*;
use crate::alarmuebernahme::repo::{self, VorschlagZustand};
use crate::alarmuebernahme::{Alarm, Profil};
use crate::veranstaltung_extern::vertrag::Veranstaltung;

const JETZT: &str = "2026-12-24 10:00:00";
const SPAETER: &str = "2026-12-24 10:05:00";

async fn pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s) \
         VALUES ('a1', 1, 'veranstaltungen_abruf', 'Veranstaltungen', 300)",
    )
    .execute(&pool)
    .await
    .unwrap();
    pool
}

fn stadtfest(status: VeranstaltungsStatus) -> Veranstaltung {
    Veranstaltung {
        extern_id: "v1".into(),
        name: "Sanitätsdienst Stadtfest".into(),
        art: VeranstaltungsArt::Sanitaetsdienst,
        status,
        ort: "Marktplatz Musterstadt".into(),
        veranstalter: "Stadtmarketing Musterstadt".into(),
        bemerkung: "ÜBUNG – zwei Trupps".into(),
        beginn_at: "2026-12-28 09:00:00".into(),
        ende_at: "2026-12-28 18:00:00".into(),
    }
}

/// Übernimmt eine Lieferung wie der Adapterlauf und gleicht danach ab; liefert die Zahl der
/// Vorschlagsänderungen.
async fn lauf(pool: &SqlitePool, liste: &[Veranstaltung], jetzt: &str) -> i64 {
    let mut conn = pool.acquire().await.unwrap();
    crate::veranstaltung_extern::repo::uebernehmen(&mut conn, 1, "a1", liste, jetzt)
        .await
        .unwrap();
    abgleichen_tx(&mut conn, 1, "a1", "Veranstaltungen", jetzt)
        .await
        .unwrap()
}

async fn einziger(pool: &SqlitePool, jetzt: &str) -> repo::Einsatzvorschlag {
    let id: i64 = sqlx::query_scalar("SELECT id FROM einsatzvorschlag")
        .fetch_one(pool)
        .await
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    repo::laden(&mut conn, 1, id, jetzt).await.unwrap().unwrap()
}

async fn anzahl(pool: &SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM einsatzvorschlag")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn zugesagte_veranstaltung_wird_offener_vorschlag() {
    let pool = pool().await;
    assert_eq!(
        lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await,
        1
    );
    let liste = repo::offene(&pool, 1, JETZT).await.unwrap();
    assert_eq!(liste.len(), 1);
    let v = &liste[0];
    assert_eq!(v.state, VorschlagZustand::Offen);
    assert_eq!(v.source.kind, QuelleArt::Veranstaltung);
    assert_eq!(v.source.access_id, "a1");
    assert_eq!(v.source.name, "Veranstaltungen");
    assert_eq!(v.source.profile, None);
    assert_eq!(v.external_id.as_deref(), Some("v1"));
    assert_eq!(v.ort_zeile.as_deref(), Some("Marktplatz Musterstadt"));
    assert_eq!(v.meldung.as_deref(), Some("ÜBUNG – zwei Trupps"));
    assert!(!v.is_test);
    let e = v.veranstaltung.as_ref().unwrap();
    assert_eq!(e.name, "Sanitätsdienst Stadtfest");
    assert_eq!(e.art, VeranstaltungsArt::Sanitaetsdienst);
    assert_eq!(
        e.veranstalter.as_deref(),
        Some("Stadtmarketing Musterstadt")
    );
    assert_eq!(
        (e.beginn_at.as_str(), e.ende_at.as_str()),
        ("2026-12-28 09:00:00", "2026-12-28 18:00:00")
    );
    // Kein Hinweis: Veranstaltungen sind geplant.
    let hinweise: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(hinweise, 0);
}

#[tokio::test]
async fn unveraenderter_lauf_schreibt_nichts() {
    let pool = pool().await;
    let liste = [stadtfest(VeranstaltungsStatus::Zugesagt)];
    lauf(&pool, &liste, JETZT).await;
    let mut conn = pool.acquire().await.unwrap();
    let davor: i64 = sqlx::query_scalar("SELECT total_changes()")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(
        abgleichen_tx(&mut conn, 1, "a1", "Veranstaltungen", SPAETER)
            .await
            .unwrap(),
        0
    );
    let danach: i64 = sqlx::query_scalar("SELECT total_changes()")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(danach, davor, "kein Schreibvorgang");
}

#[tokio::test]
async fn angefragte_oder_vergangene_veranstaltung_wird_kein_vorschlag() {
    let pool = pool().await;
    let mut vorbei = stadtfest(VeranstaltungsStatus::Zugesagt);
    vorbei.extern_id = "alt".into();
    vorbei.beginn_at = "2026-12-20 09:00:00".into();
    vorbei.ende_at = "2026-12-20 18:00:00".into();
    let liste = [stadtfest(VeranstaltungsStatus::Angefragt), vorbei];
    assert_eq!(lauf(&pool, &liste, JETZT).await, 0);
    assert_eq!(anzahl(&pool).await, 0);
}

#[tokio::test]
async fn aenderung_schreibt_den_offenen_vorschlag_fort() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    let mut neu = stadtfest(VeranstaltungsStatus::Zugesagt);
    neu.ort = "Schlossplatz Musterstadt".into();
    neu.veranstalter = String::new();
    neu.ende_at = "2026-12-28 20:00:00".into();
    assert_eq!(lauf(&pool, &[neu], SPAETER).await, 1);
    let v = einziger(&pool, SPAETER).await;
    assert_eq!(anzahl(&pool).await, 1);
    assert_eq!(v.state, VorschlagZustand::Offen);
    assert_eq!(v.ort_zeile.as_deref(), Some("Schlossplatz Musterstadt"));
    let e = v.veranstaltung.unwrap();
    assert_eq!(e.veranstalter, None);
    assert_eq!(e.ende_at, "2026-12-28 20:00:00");
    assert_eq!(v.last_message_at, SPAETER);
}

#[tokio::test]
async fn absage_beendet_und_neue_zusage_oeffnet_wieder() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    assert_eq!(
        lauf(&pool, &[stadtfest(VeranstaltungsStatus::Abgesagt)], SPAETER).await,
        1
    );
    let v = einziger(&pool, SPAETER).await;
    assert_eq!(v.state, VorschlagZustand::Beendet);
    assert_eq!(v.ended_by, Some(crate::alarmuebernahme::AlarmArt::Abbruch));
    assert!(repo::offene(&pool, 1, SPAETER).await.unwrap().is_empty());
    // Ein zweiter Lauf mit der Absage schreibt nichts mehr.
    assert_eq!(
        lauf(
            &pool,
            &[stadtfest(VeranstaltungsStatus::Abgesagt)],
            "2026-12-24 10:10:00"
        )
        .await,
        0
    );
    // Wieder zugesagt: Es hatte kein Mensch entschieden, also ist er wieder offen.
    assert_eq!(
        lauf(
            &pool,
            &[stadtfest(VeranstaltungsStatus::Zugesagt)],
            "2026-12-24 10:15:00"
        )
        .await,
        1
    );
    let v = einziger(&pool, "2026-12-24 10:15:00").await;
    assert_eq!(v.state, VorschlagZustand::Offen);
    assert_eq!(v.ended_by, None);
    assert_eq!(v.closed_at, None);
}

#[tokio::test]
async fn entfernte_veranstaltung_beendet_den_vorschlag() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    // Fehlt in der Lieferung, Ende im Fenster: `entfernt`.
    assert_eq!(lauf(&pool, &[], SPAETER).await, 1);
    assert_eq!(
        einziger(&pool, SPAETER).await.state,
        VorschlagZustand::Beendet
    );
}

#[tokio::test]
async fn entscheidung_eines_menschen_bleibt() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    let von: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'EL', 'el', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    {
        let v = einziger(&pool, JETZT).await;
        let mut conn = pool.acquire().await.unwrap();
        repo::verwerfen_tx(&mut conn, &v, von, JETZT).await.unwrap();
    }
    let mut neu = stadtfest(VeranstaltungsStatus::Zugesagt);
    neu.ort = "Schlossplatz".into();
    assert_eq!(lauf(&pool, &[neu], SPAETER).await, 0);
    assert_eq!(
        lauf(&pool, &[stadtfest(VeranstaltungsStatus::Abgesagt)], SPAETER).await,
        0
    );
    assert_eq!(
        einziger(&pool, SPAETER).await.state,
        VorschlagZustand::Verworfen
    );
}

#[tokio::test]
async fn laeuft_mit_dem_ende_ab_nicht_nach_zwoelf_stunden() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    // Vier Tage ohne Änderung: noch offen.
    let spaeter = "2026-12-28 17:59:59";
    assert_eq!(
        einziger(&pool, spaeter).await.state,
        VorschlagZustand::Offen
    );
    assert_eq!(repo::offene(&pool, 1, spaeter).await.unwrap().len(), 1);
    // Nach dem Ende: abgelaufen, nicht mehr in der Liste.
    let vorbei = "2026-12-28 18:00:01";
    assert_eq!(
        einziger(&pool, vorbei).await.state,
        VorschlagZustand::Abgelaufen
    );
    assert!(repo::offene(&pool, 1, vorbei).await.unwrap().is_empty());
}

#[tokio::test]
async fn loeschlauf_haelt_ihn_bis_sieben_tage_nach_dem_ende() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    let von: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'EL', 'el', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    {
        let v = einziger(&pool, JETZT).await;
        let mut conn = pool.acquire().await.unwrap();
        repo::verwerfen_tx(&mut conn, &v, von, JETZT).await.unwrap();
    }
    // Verworfen am 24.12., Ende am 28.12.: sieben Tage nach dem Verwerfen bleibt er, damit der
    // nächste Abgleich ihn nicht neu anlegt.
    assert_eq!(repo::purge(&pool, "2027-01-01 10:00:01").await.unwrap(), 0);
    assert_eq!(
        lauf(
            &pool,
            &[stadtfest(VeranstaltungsStatus::Zugesagt)],
            "2027-01-01 10:00:01"
        )
        .await,
        0
    );
    assert_eq!(repo::purge(&pool, "2027-01-04 18:00:01").await.unwrap(), 1);
}

#[tokio::test]
async fn alarme_vor_veranstaltungen_diese_nach_beginn() {
    let pool = pool().await;
    let mut frueh = stadtfest(VeranstaltungsStatus::Zugesagt);
    frueh.extern_id = "v0".into();
    frueh.beginn_at = "2026-12-26 09:00:00".into();
    frueh.ende_at = "2026-12-26 18:00:00".into();
    lauf(
        &pool,
        &[stadtfest(VeranstaltungsStatus::Zugesagt), frueh],
        JETZT,
    )
    .await;
    {
        let mut conn = pool.acquire().await.unwrap();
        let quelle = repo::Quelle {
            art: QuelleArt::Einwurf,
            org_id: 1,
            zugang_id: "z1",
            name: "Leitstelle Musterkreis",
            profil: Profil::Normalform,
        };
        let alarm = Alarm {
            stichwort: Some("TH 1".into()),
            ..Alarm::default()
        };
        repo::uebernehmen_tx(&mut conn, &quelle, &alarm, None, SPAETER)
            .await
            .unwrap();
    }
    let liste = repo::offene(&pool, 1, SPAETER).await.unwrap();
    let reihe: Vec<Option<&str>> = liste.iter().map(|v| v.external_id.as_deref()).collect();
    assert_eq!(reihe, [None, Some("v0"), Some("v1")]);
    assert_eq!(liste[0].source.profile, Some(Profil::Normalform));
}

#[tokio::test]
async fn annahme_nimmt_den_veranstalter_als_meldende_stelle() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    let von: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'EL', 'el', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz_id = crate::einsatz::repo::anlegen(
        &pool,
        crate::einsatz::repo::NeuerEinsatzDaten {
            bezeichnung: "Sanitätsdienst Stadtfest",
            stichwort: None,
            einsatzart: None,
            begonnen_at: None,
            ort: Default::default(),
            vorlage_id: None,
        },
        von,
    )
    .await
    .unwrap()
    .id;
    {
        let mut conn = pool.acquire().await.unwrap();
        let id: i64 = sqlx::query_scalar("SELECT id FROM einsatzvorschlag")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        let v = repo::offen_laden_tx(&mut conn, 1, id, SPAETER)
            .await
            .unwrap();
        repo::annehmen_tx(&mut conn, &v, einsatz_id, von, SPAETER)
            .await
            .unwrap();
    }
    let (nr, stelle, sachverhalt): (Option<String>, Option<String>, Option<String>) =
        sqlx::query_as(
            "SELECT leitstellen_nr, meldende_stelle, sachverhalt FROM einsatz WHERE id = ?",
        )
        .bind(einsatz_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(nr, None);
    assert_eq!(stelle.as_deref(), Some("Stadtmarketing Musterstadt"));
    assert_eq!(sachverhalt.as_deref(), Some("ÜBUNG – zwei Trupps"));
    let etb: Vec<String> =
        sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(
        etb.iter()
            .any(|t| t == "Einsatz aus Veranstaltung angelegt (Quelle: Veranstaltungen)."),
        "{etb:?}"
    );
}

#[tokio::test]
async fn geloeschter_adapter_beendet_seine_offenen_vorschlaege() {
    let pool = pool().await;
    lauf(&pool, &[stadtfest(VeranstaltungsStatus::Zugesagt)], JETZT).await;
    let mut conn = pool.acquire().await.unwrap();
    assert_eq!(
        quelle_geloescht_tx(&mut conn, "a1", SPAETER).await.unwrap(),
        1
    );
    drop(conn);
    assert_eq!(
        einziger(&pool, SPAETER).await.state,
        VorschlagZustand::Beendet
    );
}
