use super::*;
use crate::einsatz::repo::{abschliessen, anlegen, NeuerEinsatzDaten};

async fn leitung(pool: &SqlitePool) -> i64 {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'leit', 'leit-' || abs(random()), 'h') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Ein abgeschlossener Einsatz mit Anhang und ETB-Eintrag.
async fn einsatz(pool: &SqlitePool, leit: i64) -> (i64, String) {
    let e = anlegen(
        pool,
        NeuerEinsatzDaten {
            bezeichnung: "Lage",
            stichwort: None,
            einsatzart: None,
            begonnen_at: None,
            ort: Default::default(),
            vorlage_id: None,
        },
        leit,
    )
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'foto.jpg', 'image/jpeg', 3, 'deadbeef', ?, ?)",
    )
    .bind(e.id)
    .bind(b"ABC".as_slice())
    .bind(leit)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
         VALUES (?, 99, 'lage', 'Lage ruhig', ?, datetime('now'))",
    )
    .bind(e.id)
    .bind(leit)
    .execute(pool)
    .await
    .unwrap();
    abschliessen(pool, e.id, leit).await.unwrap();
    (e.id, e.einsatznummer_intern.unwrap())
}

async fn zaehle(pool: &SqlitePool, sql: &str, id: i64) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn vormerken_pool(pool: &SqlitePool, id: i64, art: AbraeumArt, gegenstelle: Option<&str>) {
    let mut tx = pool.begin().await.unwrap();
    vormerken(&mut tx, id, art, gegenstelle).await.unwrap();
    tx.commit().await.unwrap();
}

#[tokio::test]
async fn ohne_merker_bleibt_alles() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, _) = einsatz(&pool, leit).await;

    assert!(!ausfuehren(&pool, None, id).await.unwrap());
    assert_eq!(
        zaehle(&pool, "SELECT COUNT(*) FROM einsatz WHERE id = ?", id).await,
        1
    );
}

#[tokio::test]
async fn verwahrter_einsatz_geht_samt_dateien_und_sperrt_id_und_nummer() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, nummer) = einsatz(&pool, leit).await;

    vormerken_pool(&pool, id, AbraeumArt::Verwahrt, Some("Hub Kreis")).await;
    assert!(ausfuehren(&pool, None, id).await.unwrap());

    for sql in [
        "SELECT COUNT(*) FROM einsatz WHERE id = ?",
        "SELECT COUNT(*) FROM anhang WHERE einsatz_id = ?",
        "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?",
        "SELECT COUNT(*) FROM einsatz_abraeumen WHERE einsatz_id = ?",
    ] {
        assert_eq!(zaehle(&pool, sql, id).await, 0, "{sql}");
    }
    let (art, gegenstelle, n, akteur, geschwaerzt): (
        String,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT art, gegenstelle, einsatznummer_intern, akteur_id, geschwaerzt_at \
         FROM aufbewahrung_loeschprotokoll WHERE einsatz_id = ?",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(art, "verwahrt");
    assert_eq!(gegenstelle.as_deref(), Some("Hub Kreis"));
    assert_eq!(n.as_deref(), Some(nummer.as_str()));
    assert_eq!(akteur, Some(leit), "abschließende Person");
    assert_eq!(geschwaerzt, None);

    // Ein neuer Einsatz bekommt weder ID noch Nummer des abgeräumten.
    let (neu, neue_nummer) = einsatz(&pool, leit).await;
    assert!(neu > id);
    assert_ne!(neue_nummer, nummer);

    assert!(
        !ausfuehren(&pool, None, id).await.unwrap(),
        "zweiter Lauf: nichts"
    );
}

/// LLH-1699: Auch das Abräumen hält das Ende der Kennung fest (verwahrter Einsatz wie Spiegel).
#[tokio::test]
async fn abraeumen_vermerkt_das_ende_der_kennung() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (mit, _) = einsatz(&pool, leit).await;
    let (ohne, _) = einsatz(&pool, leit).await;
    sqlx::query("UPDATE einsatz SET kennung = 'ich/5-ab12cd34' WHERE id = ?")
        .bind(mit)
        .execute(&pool)
        .await
        .unwrap();

    for id in [mit, ohne] {
        vormerken_pool(&pool, id, AbraeumArt::Verwahrt, Some("Hub Kreis")).await;
        assert!(ausfuehren(&pool, None, id).await.unwrap());
    }

    let vermerke: Vec<(String, i64)> =
        sqlx::query_as("SELECT kennung, org_id FROM fuehrung_loeschvermerk")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(vermerke, vec![("ich/5-ab12cd34".to_string(), 1)]);
}

/// Ein Spiegel, den diese Instanz nach der Nachbereitung abräumt, lebt beim Führer weiter: Das
/// Abräumen vermerkt kein Ende (meldet der Führer ihn gelöscht, vermerkt das
/// `spiegel::lebensende::geloescht_uebernehmen`).
#[tokio::test]
async fn ein_abgeraeumter_spiegel_bekommt_vom_abraeumen_keinen_vermerk() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, _) = einsatz(&pool, leit).await;
    sqlx::query("UPDATE einsatz SET kennung = 'hub/9-ab12cd34' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, id).await;

    vormerken_pool(&pool, id, AbraeumArt::Spiegel, Some("Hub Kreis")).await;
    assert!(ausfuehren(&pool, None, id).await.unwrap());

    assert_eq!(
        zaehle(&pool, "SELECT COUNT(*) FROM einsatz WHERE id = ?", id).await,
        0
    );
    let vermerke: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM fuehrung_loeschvermerk")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(vermerke, 0);
}

#[tokio::test]
async fn spiegel_geht_durch_den_schutz_und_traegt_keine_nummer() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, nummer) = einsatz(&pool, leit).await;
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, id).await;
    // Der Schutz greift: ohne Merker kein Löschen.
    assert!(sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .is_err());

    vormerken_pool(&pool, id, AbraeumArt::Spiegel, Some("ELW 1")).await;
    assert!(ausfuehren(&pool, None, id).await.unwrap());

    assert_eq!(
        zaehle(&pool, "SELECT COUNT(*) FROM einsatz WHERE id = ?", id).await,
        0
    );
    assert_eq!(
        zaehle(
            &pool,
            "SELECT COUNT(*) FROM einsatz_spiegel WHERE einsatz_id = ?",
            id
        )
        .await,
        0
    );
    let (art, n, lfd): (String, Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT art, einsatznummer_intern, nummer_lfd FROM aufbewahrung_loeschprotokoll \
         WHERE einsatz_id = ?",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(art, "spiegel");
    assert_eq!((n, lfd), (None, None), "die Nummer gehört dem Führer");

    // Die ID bleibt gesperrt, die Nummer nicht.
    let (neu, neue_nummer) = einsatz(&pool, leit).await;
    assert!(neu > id);
    assert_eq!(neue_nummer, nummer);
}

#[tokio::test]
async fn alle_vorgemerkten_holt_nach() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (a, _) = einsatz(&pool, leit).await;
    let (b, _) = einsatz(&pool, leit).await;
    vormerken_pool(&pool, a, AbraeumArt::Verwahrt, Some("Hub")).await;

    assert_eq!(alle_vorgemerkten(&pool, &LiveHub::new()).await, 1);
    assert_eq!(
        zaehle(&pool, "SELECT COUNT(*) FROM einsatz WHERE id = ?", b).await,
        1
    );
}

/// Kopplung 1 in Richtung `richtung` mit Org-Zuordnung 1.
async fn kopplung(pool: &SqlitePool, richtung: &str) {
    let adresse = if richtung == "meldet_sich" {
        "'https://hub.example.org'"
    } else {
        "NULL"
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, gegenueber_adresse) \
         VALUES (1, 'gegen', 'x', 'Gegenstelle', '{richtung}', 'aktiv', {adresse})"
    )))
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) VALUES (1, 1, 1, 'gegen/1', 'Org')",
    )
    .execute(pool)
    .await
    .unwrap();
}

/// Ein abgeschlossener Spiegel aus Kopplung 1 mit Nachbereitung bis `bis`.
async fn spiegel(pool: &SqlitePool, leit: i64, bis: Option<&str>) -> i64 {
    let (id, _) = einsatz(pool, leit).await;
    sqlx::query("UPDATE einsatz SET nachbereitung_bis = ? WHERE id = ?")
        .bind(bis)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    crate::einsatz::spiegel_filter::als_spiegel_markieren(pool, id).await;
    crate::einsatz::spiegel_filter::unter_merker(
        pool,
        "UPDATE einsatz_spiegel SET kopplung_org_id = 1 WHERE einsatz_id = ?",
        &[id],
    )
    .await;
    id
}

const JETZT: &str = "2026-11-11 12:00:00";

async fn gibt_es(pool: &SqlitePool, id: i64) -> bool {
    zaehle(pool, "SELECT COUNT(*) FROM einsatz WHERE id = ?", id).await == 1
}

#[tokio::test]
async fn phase_r_raeumt_spiegel_der_meldenden_seite_nach_der_nachbereitung_ab() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let abgelaufen = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let laeuft = spiegel(&pool, leit, Some("2026-12-01 00:00:00")).await;
    let ohne = spiegel(&pool, leit, None).await;
    let mit_antrag = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_lokal, daten, \
         benutzer_id, client_id, erfasst_at, geaendert_at) \
         VALUES (?, 'etb', 'POST', '/x', '{}', '{}', ?, 'c1', datetime('now'), datetime('now'))",
        &[mit_antrag, leit],
    )
    .await;
    // Nach einem Widerruf bleibt der Spiegel ohne Kopplung lesbar.
    let beendet = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "UPDATE einsatz_spiegel SET beendet_at = '2026-11-02 00:00:00' WHERE einsatz_id = ?",
        &[beendet],
    )
    .await;
    // Ein eigener Einsatz nach der Nachbereitung bleibt: er geht über die Verwahrung.
    let (eigen, _) = einsatz(&pool, leit).await;
    sqlx::query("UPDATE einsatz SET nachbereitung_bis = '2026-11-01 00:00:00' WHERE id = ?")
        .bind(eigen)
        .execute(&pool)
        .await
        .unwrap();

    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 1);
    assert!(!gibt_es(&pool, abgelaufen).await);
    for (id, was) in [
        (laeuft, "Nachbereitung läuft"),
        (ohne, "ohne Nachbereitung"),
        (mit_antrag, "Antrag steht aus"),
        (beendet, "Spiegel beendet"),
        (eigen, "eigener Einsatz"),
    ] {
        assert!(gibt_es(&pool, id).await, "{was}");
    }
    let (art, gegenstelle): (String, Option<String>) = sqlx::query_as(
        "SELECT art, gegenstelle FROM aufbewahrung_loeschprotokoll WHERE einsatz_id = ?",
    )
    .bind(abgelaufen)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (art.as_str(), gegenstelle.as_deref()),
        ("spiegel", Some("Gegenstelle"))
    );
    assert_eq!(
        phase_r(&pool, &LiveHub::new(), JETZT).await,
        0,
        "zweiter Lauf: nichts"
    );
}

#[tokio::test]
async fn phase_r_laesst_spiegel_am_hub_stehen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;

    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert!(gibt_es(&pool, id).await);
}

#[tokio::test]
async fn widerruf_zwischen_auswahl_und_vormerken_laesst_den_spiegel_stehen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let faellig = faellige_spiegel(&pool, JETZT).await.unwrap();
    assert_eq!(faellig, vec![(id, "Gegenstelle".to_string())]);

    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = datetime('now') WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    assert!(!spiegel_vormerken(&mut conn, id, JETZT).await.unwrap());
    drop(conn);
    assert_eq!(
        zaehle(
            &pool,
            "SELECT COUNT(*) FROM einsatz_abraeumen WHERE einsatz_id = ?",
            id
        )
        .await,
        0
    );
    assert_eq!(alle_vorgemerkten(&pool, &LiveHub::new()).await, 0);
    assert!(gibt_es(&pool, id).await);
}

// ---------- LLH-1713: Abräumen meldet live ----------

use crate::live::org::{OrgEmpfaenger, OrgLiveEvent};
use crate::live::{LiveEvent, LiveHub};

/// Was ein Abonnent des Einsatzes und einer des Org-Kanals bis jetzt bekommen haben.
fn empfangen(
    einsatz: &mut tokio::sync::broadcast::Receiver<crate::live::LiveNachricht>,
    org: &mut tokio::sync::broadcast::Receiver<crate::live::org::OrgNachricht>,
) -> (Vec<LiveEvent>, Vec<crate::live::org::OrgNachricht>) {
    let mut e = Vec::new();
    while let Ok(n) = einsatz.try_recv() {
        e.push(n.event);
    }
    let mut o = Vec::new();
    while let Ok(n) = org.try_recv() {
        o.push(n);
    }
    (e, o)
}

/// Ein abgeräumter Einsatz verschwindet aus offenen Listen und Einsatzseiten ohne Neuladen: die
/// Seite bekommt `einsatz` (Kopf holen, am 404 räumen), die Liste `einsatzliste` an die Leser,
/// die VOR dem `DELETE` Mitglied waren (danach sind die Mitgliedschaften fort).
#[tokio::test]
async fn abraeumen_meldet_einsatz_und_liste_an_die_leser_von_vorher() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, _) = einsatz(&pool, leit).await;
    vormerken_pool(&pool, id, AbraeumArt::Verwahrt, Some("Hub Kreis")).await;
    let live = LiveHub::new();
    let mut rx = live.abonniere(id);
    let mut org = live.abonniere_org();

    assert!(ausfuehren(&pool, Some(&live), id).await.unwrap());

    let (einsatz_ev, org_ev) = empfangen(&mut rx, &mut org);
    assert!(einsatz_ev.contains(&LiveEvent::Einsatz), "{einsatz_ev:?}");
    let liste: Vec<_> = org_ev
        .iter()
        .filter(|n| n.event == OrgLiveEvent::Einsatzliste)
        .collect();
    assert_eq!(liste.len(), 1, "{org_ev:?}");
    assert_eq!(liste[0].org_id, 1);
    match &liste[0].empfaenger {
        OrgEmpfaenger::Einsatzleser { benutzer_ids } => {
            assert!(benutzer_ids.contains(&leit), "{benutzer_ids:?}")
        }
        anders => panic!("falscher Empfänger: {anders:?}"),
    }
}

/// Ohne Merker wird nichts gelöscht und nichts gemeldet.
#[tokio::test]
async fn ohne_merker_meldet_nichts() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let (id, _) = einsatz(&pool, leit).await;
    let live = LiveHub::new();
    let mut rx = live.abonniere(id);
    let mut org = live.abonniere_org();

    assert!(!ausfuehren(&pool, Some(&live), id).await.unwrap());

    let (einsatz_ev, org_ev) = empfangen(&mut rx, &mut org);
    assert!(einsatz_ev.is_empty(), "{einsatz_ev:?}");
    assert!(org_ev.is_empty(), "{org_ev:?}");
}

/// Phase R des Purge-Laufs meldet mit dem Hub des Laufs (Akzeptanz LLH-1713).
#[tokio::test]
async fn phase_r_meldet_den_abgeraeumten_spiegel() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let live = LiveHub::new();
    let mut rx = live.abonniere(id);
    let mut org = live.abonniere_org();

    assert_eq!(phase_r(&pool, &live, JETZT).await, 1);

    let (einsatz_ev, org_ev) = empfangen(&mut rx, &mut org);
    assert!(einsatz_ev.contains(&LiveEvent::Einsatz), "{einsatz_ev:?}");
    assert!(
        org_ev.iter().any(|n| n.event == OrgLiveEvent::Einsatzliste),
        "{org_ev:?}"
    );
}

// ---------- LLH-2486: offene Bruchstelle hält den Spiegel ----------

/// Eine gesicherte Erfassung der Bruchstelle am Einsatz `e`; `folge_von` macht sie zur Folgezeile.
async fn bruch(pool: &SqlitePool, e: i64, daten: Option<&str>, folge_von: Option<i64>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO einsatz_bruchstelle (einsatz_id, art, schluessel, stand, daten, entfernt, \
         geklaert, gesichert_at, folge_von) \
         VALUES (?, 'etb_eintrag', 'k/' || abs(random()), 1, ?, 1, 1, '2026-11-11 10:00:00', ?) \
         RETURNING id",
    )
    .bind(e)
    .bind(daten)
    .bind(folge_von)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn erledigen(pool: &SqlitePool, id: i64, wie: &str) {
    sqlx::query(
        "UPDATE einsatz_bruchstelle SET erledigt = ?, erledigt_at = datetime('now') WHERE id = ?",
    )
    .bind(wie)
    .bind(id)
    .execute(pool)
    .await
    .unwrap();
}

/// Hinweise `bruchstelle_offen` am Einsatz, je Empfänger eine Zeile.
async fn hinweise(pool: &SqlitePool, e: i64) -> Vec<i64> {
    sqlx::query_scalar(
        "SELECT benutzer_id FROM benachrichtigung WHERE einsatz_id = ? \
         AND art = 'bruchstelle_offen' AND bezug_typ = 'einsatz' AND bezug_id = einsatz_id \
         ORDER BY id",
    )
    .bind(e)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Akzeptanz LLH-2486: Ein Spiegel mit offener Bruchstelle wird nach `nachbereitung_bis` nicht
/// vorgemerkt, die Einsatzleitung bekommt einmal den Hinweis. Nach dem Verwerfen der letzten
/// Erfassung räumt der nächste Lauf ab.
#[tokio::test]
async fn offene_bruchstelle_haelt_den_spiegel_bis_zum_verwerfen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let erste = bruch(&pool, id, Some("{}"), None).await;
    let zweite = bruch(&pool, id, Some("{}"), None).await;

    assert_eq!(faellige_spiegel(&pool, JETZT).await.unwrap(), vec![]);
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert!(gibt_es(&pool, id).await);
    let mut conn = pool.acquire().await.unwrap();
    assert!(
        !spiegel_vormerken(&mut conn, id, JETZT).await.unwrap(),
        "auch das Vormerken prüft die Bruchstelle"
    );
    drop(conn);
    assert_eq!(
        hinweise(&pool, id).await,
        vec![leit],
        "an die Einsatzleitung"
    );

    // Ein zweiter Lauf meldet nicht noch einmal (einmal je Einsatz).
    erledigen(&pool, erste, "verworfen").await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert!(gibt_es(&pool, id).await, "eine Erfassung ist noch offen");
    assert_eq!(
        hinweise(&pool, id).await,
        vec![leit],
        "kein zweiter Hinweis"
    );

    erledigen(&pool, zweite, "verworfen").await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 1);
    assert!(!gibt_es(&pool, id).await);
    assert_eq!(
        zaehle(
            &pool,
            "SELECT COUNT(*) FROM einsatz_bruchstelle_hinweis WHERE einsatz_id = ?",
            id
        )
        .await,
        0,
        "der Merker endet mit dem Einsatz"
    );
}

/// Nachgereicht zählt wie verworfen; solange der Antrag dazu aussteht, hält er den Spiegel wie
/// jeder Antrag.
#[tokio::test]
async fn nachgereichte_bruchstelle_raeumt_nach_der_antwort_ab() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let b = bruch(&pool, id, Some("{}"), None).await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);

    erledigen(&pool, b, "nachgereicht").await;
    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_lokal, daten, \
         benutzer_id, client_id, erfasst_at, geaendert_at) \
         VALUES (?, 'etb', 'POST', '/x', '{}', '{}', ?, 'c1', datetime('now'), datetime('now'))",
        &[id, leit],
    )
    .await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert!(gibt_es(&pool, id).await, "Antrag steht aus");

    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "UPDATE spiegel_antrag SET zustand = 'uebernommen' WHERE einsatz_id = ?",
        &[id],
    )
    .await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 1);
    assert!(!gibt_es(&pool, id).await);
}

/// Was das Band nicht zählt, hält auch nicht: Folgezeilen (sie gehen mit ihrem Ursprung),
/// geräumte Zeilen ohne Inhalt (Schwärzung, LLH-1649) und nicht entfernte Zeilen.
#[tokio::test]
async fn nur_was_das_band_zaehlt_haelt_den_spiegel() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let ursprung = bruch(&pool, id, Some("{}"), None).await;
    bruch(&pool, id, Some("{}"), Some(ursprung)).await;
    bruch(&pool, id, None, None).await;
    let geblieben = bruch(&pool, id, Some("{}"), None).await;
    sqlx::query("UPDATE einsatz_bruchstelle SET entfernt = 0 WHERE id = ?")
        .bind(geblieben)
        .execute(&pool)
        .await
        .unwrap();
    erledigen(&pool, ursprung, "verworfen").await;

    let zaehler = crate::einsatz::repo::laden(&pool, id)
        .await
        .unwrap()
        .spiegel
        .spiegel_bruchstelle;
    assert_eq!(zaehler, 0, "das Band zählt nichts");
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 1);
    assert!(!gibt_es(&pool, id).await);
    assert_eq!(hinweise(&pool, id).await, Vec::<i64>::new());
}

/// Der Hinweis kommt erst nach der Nachbereitung, und nicht an einem beendeten Spiegel: der
/// bleibt ohnehin stehen.
#[tokio::test]
async fn kein_hinweis_vor_dem_ende_der_nachbereitung_oder_am_beendeten_spiegel() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let laeuft = spiegel(&pool, leit, Some("2026-12-01 00:00:00")).await;
    bruch(&pool, laeuft, Some("{}"), None).await;
    let beendet = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    bruch(&pool, beendet, Some("{}"), None).await;
    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "UPDATE einsatz_spiegel SET beendet_at = '2026-11-02 00:00:00' WHERE einsatz_id = ?",
        &[beendet],
    )
    .await;

    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert_eq!(hinweise(&pool, laeuft).await, Vec::<i64>::new());
    assert_eq!(hinweise(&pool, beendet).await, Vec::<i64>::new());

    // Ist die Nachbereitung vorbei, kommt er.
    assert_eq!(
        phase_r(&pool, &LiveHub::new(), "2026-12-02 00:00:00").await,
        0
    );
    assert_eq!(hinweise(&pool, laeuft).await, vec![leit]);
}

// ---------- LLH-2611: eine laufende Kette der Bruchstelle hält den Spiegel ----------

/// Eine Erfassung der Bruchstelle der Tabelle `art` am Einsatz `e`.
async fn bruch_art(pool: &SqlitePool, e: i64, art: &str, folge_von: Option<i64>) -> i64 {
    let id = bruch(pool, e, Some("{}"), folge_von).await;
    sqlx::query("UPDATE einsatz_bruchstelle SET art = ? WHERE id = ?")
        .bind(art)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    id
}

/// Ein Antrag des Spiegels `e` im Zustand `zustand`, mit Kennung.
async fn antrag(pool: &SqlitePool, e: i64, leit: i64, client_id: &str, zustand: &str) -> i64 {
    crate::einsatz::spiegel_filter::unter_merker(
        pool,
        // `unter_merker` will SQL mit statischer Lebensdauer; im Test darf es auslaufen.
        format!(
            "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_lokal, \
             daten, benutzer_id, client_id, erfasst_at, geaendert_at, zustand) \
             VALUES (?, 'sichtung', 'POST', '/x', '{{}}', '{{}}', ?, '{client_id}', \
             datetime('now'), datetime('now'), '{zustand}')"
        )
        .leak(),
        &[e, leit],
    )
    .await;
    sqlx::query_scalar("SELECT id FROM spiegel_antrag WHERE client_id = ?")
        .bind(client_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Die Person `person` ist nachgereicht (vor `vorher` Stunden vor [`JETZT`]) und vom Führer
/// übernommen; `notiz` sagt, ob ihre Nachreich-Notiz schon gestellt ist.
async fn person_uebernommen(pool: &SqlitePool, person: i64, vorher: i64, notiz: bool) {
    let jetzt = chrono::NaiveDateTime::parse_from_str(JETZT, crate::zeit::FORMAT).unwrap();
    let erledigt_at = crate::zeit::formatiere(jetzt - chrono::Duration::hours(vorher));
    sqlx::query(
        "UPDATE einsatz_bruchstelle SET erledigt = 'nachgereicht', erledigt_at = ?, \
         nachgereicht_als = 'p/1', notiz_at = CASE WHEN ? THEN ? END WHERE id = ?",
    )
    .bind(&erledigt_at)
    .bind(notiz)
    .bind(&erledigt_at)
    .bind(person)
    .execute(pool)
    .await
    .unwrap();
}

async fn ist_faellig(pool: &SqlitePool, id: i64) -> bool {
    faellige_spiegel(pool, JETZT)
        .await
        .unwrap()
        .iter()
        .any(|(e, _)| *e == id)
}

/// Akzeptanz LLH-2611: Person nachgereicht und übernommen, ihre Einträge noch nicht gestellt →
/// nicht vorgemerkt, auch nicht ein Eintrag einer tieferen Folge. Gestellt hält der Antrag;
/// sind die Antworten da, räumt der nächste Lauf ab.
#[tokio::test]
async fn laufende_kette_haelt_den_spiegel_bis_ihre_antworten_da_sind() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let person = bruch_art(&pool, id, "einsatz_person", None).await;
    let sichtung = bruch_art(&pool, id, "person_sichtung", Some(person)).await;
    let verbleib = bruch_art(&pool, id, "person_verbleib", Some(sichtung)).await;
    person_uebernommen(&pool, person, 1, true).await;

    assert!(
        !ist_faellig(&pool, id).await,
        "Einträge warten auf ihre Person"
    );
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 0);
    assert!(gibt_es(&pool, id).await);
    let mut conn = pool.acquire().await.unwrap();
    assert!(
        !spiegel_vormerken(&mut conn, id, JETZT).await.unwrap(),
        "auch das Vormerken prüft die Kette"
    );
    drop(conn);
    assert_eq!(hinweise(&pool, id).await, Vec::<i64>::new(), "nichts offen");

    // Die Sichtung ist gestellt, der Verbleib (tiefer in der Kette) wartet noch.
    let a1 = antrag(&pool, id, leit, "c1", "ausstehend").await;
    sqlx::query(
        "UPDATE einsatz_bruchstelle SET erledigt = 'nachgereicht', antrag_id = ? WHERE id = ?",
    )
    .bind(a1)
    .bind(sichtung)
    .execute(&pool)
    .await
    .unwrap();
    assert!(!ist_faellig(&pool, id).await, "der Verbleib wartet noch");

    // Alles gestellt: Die Anträge halten, bis ihre Antworten da sind.
    let a2 = antrag(&pool, id, leit, "c2", "zugestellt").await;
    sqlx::query(
        "UPDATE einsatz_bruchstelle SET erledigt = 'nachgereicht', antrag_id = ? WHERE id = ?",
    )
    .bind(a2)
    .bind(verbleib)
    .execute(&pool)
    .await
    .unwrap();
    assert!(!ist_faellig(&pool, id).await, "Anträge stehen aus");

    crate::einsatz::spiegel_filter::unter_merker(
        &pool,
        "UPDATE spiegel_antrag SET zustand = 'uebernommen' WHERE einsatz_id = ?",
        &[id],
    )
    .await;
    assert_eq!(phase_r(&pool, &LiveHub::new(), JETZT).await, 1);
    assert!(!gibt_es(&pool, id).await);
}

/// Die Nachreich-Notiz der Person gehört zur Kette: Bis sie gestellt ist, bleibt der Spiegel.
#[tokio::test]
async fn fehlende_nachreich_notiz_haelt_den_spiegel() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let person = bruch_art(&pool, id, "einsatz_person", None).await;
    person_uebernommen(&pool, person, 1, false).await;
    assert!(!ist_faellig(&pool, id).await, "die Notiz fehlt noch");

    sqlx::query("UPDATE einsatz_bruchstelle SET notiz_at = ? WHERE id = ?")
        .bind(JETZT)
        .bind(person)
        .execute(&pool)
        .await
        .unwrap();
    assert!(ist_faellig(&pool, id).await);
}

/// Eine Kette hält höchstens `KETTE_HAELT_STUNDEN` nach dem Nachreichen: Kommt die Person nie
/// im Spiegel an, räumt Phase R danach ab. Folgezeilen eines verworfenen Ursprungs halten nicht.
#[tokio::test]
async fn haengende_oder_verworfene_kette_haelt_nicht() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let grenze = crate::einsatz::KETTE_HAELT_STUNDEN;

    let haengt = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let person = bruch_art(&pool, haengt, "einsatz_person", None).await;
    bruch_art(&pool, haengt, "person_sichtung", Some(person)).await;
    person_uebernommen(&pool, person, grenze - 1, false).await;
    assert!(!ist_faellig(&pool, haengt).await, "noch in der Frist");
    person_uebernommen(&pool, person, grenze, false).await;
    assert!(ist_faellig(&pool, haengt).await, "Frist um");

    let verworfen = spiegel(&pool, leit, Some("2026-11-01 00:00:00")).await;
    let person = bruch_art(&pool, verworfen, "einsatz_person", None).await;
    bruch_art(&pool, verworfen, "person_sichtung", Some(person)).await;
    erledigen(&pool, person, "verworfen").await;
    assert!(ist_faellig(&pool, verworfen).await);
}

/// Das Abräumen nennt dieselben Tabellen wie `ketten_fortsetzen`, und die Frist im SQL ist
/// `KETTE_HAELT_STUNDEN`.
#[test]
fn kette_laeuft_folgt_den_ketten_der_bruchstelle() {
    let liste = crate::instanz::spiegel::bruchstelle::ketten_tabellen()
        .iter()
        .map(|t| format!("'{t}'"))
        .collect::<Vec<_>>()
        .join(", ");
    assert_eq!(ketten_tabellen!(), liste);
    let frist = format!("'-{} hours'", crate::einsatz::KETTE_HAELT_STUNDEN);
    assert_eq!(kette_laeuft!().matches(frist.as_str()).count(), 2);
}
