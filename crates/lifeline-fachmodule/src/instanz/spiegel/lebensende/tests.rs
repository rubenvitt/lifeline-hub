use super::*;
use crate::einsatz::repo::{abschliessen, anlegen, NeuerEinsatzDaten};
use sqlx::SqlitePool;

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
    abschliessen(pool, e.id, leit).await.unwrap();
    (e.id, e.einsatznummer_intern.unwrap())
}

/// Kopplung 1 zum Gegenüber `gegen` in Richtung `richtung`, Org-Zuordnung 1.
async fn kopplung(pool: &SqlitePool, richtung: &str) -> KopplungZeile {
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
    crate::instanz::repo::load_kopplung(pool, 1).await.unwrap()
}

async fn unter_merker(pool: &SqlitePool, sql: &str, binds: &[&str]) {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
    for b in binds {
        q = q.bind(*b);
    }
    q.execute(&mut *tx).await.unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
}

/// Ein abgeschlossener Spiegel aus Kopplung 1 mit Kennung `kennung` und Stand `stand`.
async fn spiegel(pool: &SqlitePool, leit: i64, kennung: &str, stand: i64) -> i64 {
    let (id, _) = einsatz(pool, leit).await;
    crate::einsatz::spiegel_filter::als_spiegel_markieren(pool, id).await;
    unter_merker(
        pool,
        "UPDATE einsatz_spiegel SET kopplung_org_id = 1, fremde_kennung = ?, stand = ? \
         WHERE einsatz_id = ?",
        &[kennung, &stand.to_string(), &id.to_string()],
    )
    .await;
    unter_merker(
        pool,
        "UPDATE einsatz SET kennung = ? WHERE id = ?",
        &[kennung, &id.to_string()],
    )
    .await;
    id
}

fn verwahrt(kennung: &str, stand: i64, kategorien: Vec<KategorieFrist>) -> Lebensende {
    Lebensende {
        kennung: kennung.into(),
        art: LEBENSENDE_VERWAHRT.into(),
        stand,
        kategorien,
    }
}

fn frist(kategorie: &str) -> KategorieFrist {
    KategorieFrist {
        kategorie: kategorie.into(),
        frist_bis: Some("2027-01-01 00:00:00".into()),
        rechtsgrundlage: "RDG".into(),
        vorgemerkt_at: None,
        geschwaerzt_at: None,
        frist_gesetzt_at: Some("2026-11-01 00:00:00".into()),
    }
}

const JETZT: &str = "2026-11-11 12:00:00";

async fn annehmen(
    pool: &SqlitePool,
    k: &KopplungZeile,
    l: &Lebensende,
) -> Option<(LebensendeQuittung, Option<i64>)> {
    let mut tx = pool.begin().await.unwrap();
    let r = verwahrung_annehmen(&mut tx, k, l, JETZT).await.unwrap();
    tx.commit().await.unwrap();
    r
}

#[tokio::test]
async fn verwahrung_wartet_auf_spiegel_stand_und_anhaenge() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;

    assert!(
        annehmen(&pool, &k, &verwahrt("fremd/5", 3, vec![]))
            .await
            .is_none(),
        "fremdes Präfix"
    );
    let (q, _) = annehmen(&pool, &k, &verwahrt("gegen/9", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(
        (q.ergebnis.as_str(), q.grund.as_deref()),
        (VERWAHRUNG_WARTET, Some("Noch nicht gespiegelt"))
    );
    let (q, _) = annehmen(&pool, &k, &verwahrt("gegen/5", 4, vec![]))
        .await
        .unwrap();
    assert_eq!(q.grund.as_deref(), Some("Stand 3 von 4"));

    unter_merker(
        &pool,
        "INSERT INTO spiegel_anhang (einsatz_id, art, lokaler_schluessel, fremder_schluessel, \
         sha256, groesse) VALUES (?, 'anhang', '1', '1', 'ab', 3), (?, 'anhang', '2', '2', 'cd', 3)",
        &[&id.to_string(), &id.to_string()],
    )
    .await;
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/5", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(q.grund.as_deref(), Some("2 Anhänge fehlen"));
    assert_eq!(umgewandelt, None);
    let angefordert: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM spiegel_anhang WHERE einsatz_id = ? AND angefordert_at = ?",
    )
    .bind(id)
    .bind(JETZT)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(angefordert, 2, "fehlende Anhänge sind angefordert");
    let spiegel_ist: bool = sqlx::query_scalar("SELECT spiegel FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(spiegel_ist, "bleibt Spiegel, solange etwas fehlt");
}

#[tokio::test]
async fn verwahrung_macht_den_spiegel_zum_eigenen_einsatz() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let (eigen, eigene_nummer) = einsatz(&pool, leit).await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;
    // Der ELW hat dieselbe Nummer vergeben wie der Hub.
    unter_merker(
        &pool,
        "UPDATE einsatz SET einsatznummer_intern = ?, \
         nummer_jahr = (SELECT nummer_jahr FROM einsatz WHERE id = ?), \
         nummer_lfd = (SELECT nummer_lfd FROM einsatz WHERE id = ?) WHERE id = ?",
        &[
            &eigene_nummer,
            &eigen.to_string(),
            &eigen.to_string(),
            &id.to_string(),
        ],
    )
    .await;
    unter_merker(
        &pool,
        "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
         VALUES (?, 'etb_eintrag', '1', '1')",
        &[&id.to_string()],
    )
    .await;

    let l = verwahrt(
        "gegen/5",
        3,
        vec![frist("anhaenge"), frist("unbekannt"), frist("behandlung")],
    );
    let (q, umgewandelt) = annehmen(&pool, &k, &l).await.unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);
    assert_eq!(umgewandelt, Some(id));

    let (spiegel_ist, kennung, nummer): (bool, Option<String>, String) =
        sqlx::query_as("SELECT spiegel, kennung, einsatznummer_intern FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(!spiegel_ist);
    assert_eq!(kennung.as_deref(), Some("gegen/5"), "Kennung bleibt");
    assert_ne!(nummer, eigene_nummer, "belegte Nummer wird ersetzt");
    for (sql, soll) in [
        (
            "SELECT COUNT(*) FROM einsatz_spiegel WHERE einsatz_id = ?",
            0,
        ),
        (
            "SELECT COUNT(*) FROM spiegel_herkunft WHERE einsatz_id = ?",
            0,
        ),
        (
            "SELECT COUNT(*) FROM einsatz_aufbewahrung_kategorie WHERE einsatz_id = ?",
            2,
        ),
        // Der Setzzeitpunkt kommt mit: die Karenz beginnt am Hub nicht neu.
        (
            "SELECT COUNT(*) FROM einsatz_aufbewahrung_kategorie WHERE einsatz_id = ? \
             AND frist_gesetzt_at = '2026-11-01 00:00:00'",
            2,
        ),
    ] {
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, soll, "{sql}");
    }
    let etb: String = sqlx::query_scalar(
        "SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? AND typ = 'system' \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        etb,
        format!(
            "Zur Verwahrung übernommen von Gegenstelle (Einsatznummer {nummer}, dort {eigene_nummer})"
        )
    );
    // Ein eigener Einsatz ist wieder beschreibbar: das Schutz-Trigger greift nicht mehr.
    sqlx::query("UPDATE einsatz SET bezeichnung = 'Verwahrt' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();

    let (q, umgewandelt) = annehmen(&pool, &k, &l).await.unwrap();
    assert_eq!(
        (q.ergebnis.as_str(), umgewandelt),
        (VERWAHRUNG_ANGENOMMEN, None),
        "zweite Meldung nach verlorener Quittung"
    );
}

#[tokio::test]
async fn gemeldet_wird_nur_was_hier_geloescht_ist() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "wird_gemeldet").await;
    let (weg, _) = einsatz(&pool, leit).await;
    let (da, _) = einsatz(&pool, leit).await;
    let mut tx = pool.begin().await.unwrap();
    abraeumen::vormerken(&mut tx, weg, AbraeumArt::Verwahrt, Some("Hub"))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert!(abraeumen::ausfuehren(&pool, None, weg).await.unwrap());

    let stand = |k: String| EinsatzStand {
        kennung: k,
        stand: 1,
        bruch: Vec::new(),
        aussen: None,
    };
    let staende = vec![
        stand(format!("ich/{weg}")),
        stand(format!("ich/{weg}")),
        stand(format!("ich/{da}")),
        stand("ich/999".into()),
        stand(format!("andere/{weg}")),
        stand("ich/kaputt".into()),
    ];
    let mut conn = pool.acquire().await.unwrap();
    let ende = geloeschte(&mut conn, 1, "ich", &staende).await.unwrap();
    assert_eq!(
        ende.iter().map(|l| l.kennung.clone()).collect::<Vec<_>>(),
        vec![format!("ich/{weg}")],
        "nur im Löschprotokoll, einmal, mit eigenem Präfix"
    );
    assert_eq!(ende[0].art, LEBENSENDE_GELOESCHT);
}

fn stand(kennung: &str) -> EinsatzStand {
    EinsatzStand {
        kennung: kennung.into(),
        stand: 1,
        bruch: Vec::new(),
        aussen: None,
    }
}

/// LLH-1852 (Change `r11nl4cv-geloescht-fremdes-praefix`, D1): Ein genannter Stand braucht
/// denselben Beleg wie eine genannte Akte. Der Vermerk belegt auch fremde Präfixe; das
/// Löschprotokoll nur das eigene, nur für eine Org der Kopplung und nie für einen abgeräumten
/// Spiegel.
#[tokio::test]
async fn ein_stand_gilt_mit_demselben_beleg_wie_eine_akte_als_geloescht() {
    let pool = crate::db::test_pool().await;
    leitung(&pool).await;
    kopplung(&pool, "wird_gemeldet").await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
        .execute(&pool)
        .await
        .unwrap();
    for (id, org, art) in [
        (9001, 1, "verwahrt"),
        (9002, 2, "verwahrt"),
        (9003, 1, "spiegel"),
    ] {
        sqlx::query(
            "INSERT INTO aufbewahrung_loeschprotokoll (org_id, einsatz_id, art, geloescht_at) \
             VALUES (?, ?, ?, '2026-06-01 00:00:00')",
        )
        .bind(org)
        .bind(id)
        .bind(art)
        .execute(&pool)
        .await
        .unwrap();
    }
    {
        let mut conn = pool.acquire().await.unwrap();
        // Übernommen und hier endgültig gelöscht: die Kennung trägt das Präfix des ELW.
        crate::instanz::fuehrung::loeschvermerk::vermerken(&mut conn, "elw1/5-ab", 1)
            .await
            .unwrap();
        crate::instanz::fuehrung::loeschvermerk::vermerken(&mut conn, "elw1/7-cd", 1)
            .await
            .unwrap();
    }
    // Die Akte ist wieder da: der alte Vermerk belegt nichts mehr.
    akte(&pool, "elw1/7-cd", 1, "elw1").await;

    let staende: Vec<EinsatzStand> = [
        "elw1/5-ab",
        "elw1/5-ab",
        "ich/9001-aa",
        "ich/9002-bb",
        "ich/9003-cc",
        "elw1/7-cd",
        "ich/9999-zz",
        "elw1/6-unbekannt",
    ]
    .into_iter()
    .map(stand)
    .collect();
    let mut conn = pool.acquire().await.unwrap();
    let ende = geloeschte(&mut conn, 1, "ich", &staende).await.unwrap();
    assert_eq!(
        ende.iter().map(|l| l.kennung.as_str()).collect::<Vec<_>>(),
        vec!["elw1/5-ab", "ich/9001-aa"],
        "Vermerk und Löschprotokoll der Kopplung, nicht fremde Org, abgeräumter Spiegel, \
         wiedergekommene Akte oder Unbekanntes"
    );
    assert!(ende.iter().all(|l| l.art == LEBENSENDE_GELOESCHT));
}

#[tokio::test]
async fn geloescht_merkt_nur_spiegel_dieser_kopplung_vor() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    let id = spiegel(&pool, leit, "gegen/7", 2).await;
    let fremd = spiegel(&pool, leit, "gegen/8", 2).await;
    unter_merker(
        &pool,
        "UPDATE einsatz_spiegel SET kopplung_org_id = NULL WHERE einsatz_id = ?",
        &[&fremd.to_string()],
    )
    .await;
    let ende = |k: &str| Lebensende {
        kennung: k.into(),
        art: LEBENSENDE_GELOESCHT.into(),
        stand: 0,
        kategorien: vec![],
    };

    let mut tx = pool.begin().await.unwrap();
    let ids = geloescht_uebernehmen(
        &mut tx,
        &k,
        &[
            ende("gegen/7"),
            ende("gegen/8"),
            ende("gegen/9"),
            verwahrt("gegen/7", 2, vec![]),
        ],
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(ids, vec![id]);
    let art: String = sqlx::query_scalar("SELECT art FROM einsatz_abraeumen WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(art, "spiegel");
    // LLH-1699: Der Führer hat gelöscht; das Ende steht fest, bevor der Spiegel abgeräumt ist.
    let vermerkt: Vec<String> =
        sqlx::query_scalar("SELECT kennung FROM fuehrung_loeschvermerk ORDER BY kennung")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(vermerkt, vec!["gegen/7"]);
}

/// LLH-2182, INST-04: Nach dem Widerruf bleibt ein Spiegel lesbar (D14), aber der frühere Führer
/// kann ihn nicht mehr zum Abräumen vormerken lassen: weder über einen beendeten Spiegel noch über
/// eine widerrufene Zuordnung.
#[tokio::test]
async fn geloescht_raeumt_nach_dem_widerruf_nichts_ab() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    let ende = |k: &str| Lebensende {
        kennung: k.into(),
        art: LEBENSENDE_GELOESCHT.into(),
        stand: 0,
        kategorien: vec![],
    };
    let beendet = spiegel(&pool, leit, "gegen/7", 2).await;
    unter_merker(
        &pool,
        "UPDATE einsatz_spiegel SET beendet_at = '2026-11-22 00:00:00' WHERE einsatz_id = ?",
        &[&beendet.to_string()],
    )
    .await;
    assert!(
        spiegel_uebernehmen(&pool, &k, &[ende("gegen/7")])
            .await
            .is_empty(),
        "beendeter Spiegel"
    );

    spiegel(&pool, leit, "gegen/8", 2).await;
    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-22 00:00:00'")
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        spiegel_uebernehmen(&pool, &k, &[ende("gegen/8")])
            .await
            .is_empty(),
        "widerrufene Zuordnung"
    );
    let vorgemerkt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_abraeumen")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(vorgemerkt, 0);
}

/// LLH-2182, INST-04: Auch zur Verwahrung nimmt die erreichte Seite einen Spiegel einer
/// widerrufenen Zuordnung nicht mehr an; die Quittung sagt warum.
#[tokio::test]
async fn verwahrung_nach_dem_widerruf_wartet() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;
    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-22 00:00:00'")
        .execute(&pool)
        .await
        .unwrap();
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/5", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(
        (q.ergebnis.as_str(), q.grund.as_deref()),
        (VERWAHRUNG_WARTET, Some("Zuordnung widerrufen"))
    );
    assert_eq!(umgewandelt, None);
    let spiegel_ist: bool = sqlx::query_scalar("SELECT spiegel FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(spiegel_ist);
}

// ── Spiegel enden nur auf Meldung ihres Führers (LLH-1852, D2) ──────────────────────────────

/// Schalter direkt setzen: `save_schalter` legte Akten an und richtete die Spiegel aus.
async fn schalter(pool: &SqlitePool, an: bool) {
    crate::instanz::identitaet::load_or_create(pool)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_identitaet SET fuehrung_an = ?")
        .bind(an)
        .execute(pool)
        .await
        .unwrap();
}

/// Ein Spiegel aus Kopplung 1 samt Akte, die `fuehrer` als Führer nennt.
async fn spiegel_mit_akte(pool: &SqlitePool, leit: i64, kennung: &str, fuehrer: &str) -> i64 {
    let s = spiegel(pool, leit, kennung, 2).await;
    let a = akte(pool, kennung, 1, fuehrer).await;
    sqlx::query("UPDATE einsatz_fuehrung SET einsatz_id = ? WHERE id = ?")
        .bind(s)
        .bind(a)
        .execute(pool)
        .await
        .unwrap();
    s
}

async fn spiegel_uebernehmen(
    pool: &SqlitePool,
    k: &KopplungZeile,
    liste: &[Lebensende],
) -> Vec<i64> {
    let mut tx = pool.begin().await.unwrap();
    let ids = geloescht_uebernehmen(&mut tx, k, liste).await.unwrap();
    tx.commit().await.unwrap();
    ids
}

#[tokio::test]
async fn mit_schalter_entscheidet_die_akte_ueber_das_abraeumen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    // Übernommen: Kennung mit dem Präfix des ELW, die Akte nennt das Gegenüber als Führer.
    let uebernommen = spiegel_mit_akte(&pool, leit, "elw1/5-ab", "gegen").await;
    // Abgegeben: Präfix des Gegenübers, aber laut Akte führt eine andere Instanz.
    let abgegeben = spiegel_mit_akte(&pool, leit, "gegen/6-cd", "elw2").await;
    // Ohne Akte gilt das Präfix.
    let ohne_akte = spiegel(&pool, leit, "gegen/7-ef", 2).await;
    let fremd_ohne_akte = spiegel(&pool, leit, "elw1/8-gh", 2).await;
    schalter(&pool, true).await;

    let mut ids = spiegel_uebernehmen(
        &pool,
        &k,
        &[
            geloescht("elw1/5-ab"),
            geloescht("gegen/6-cd"),
            geloescht("gegen/7-ef"),
            geloescht("elw1/8-gh"),
        ],
    )
    .await;
    ids.sort();
    assert_eq!(ids, vec![uebernommen, ohne_akte]);
    assert_eq!(vermerke(&pool).await, vec!["elw1/5-ab", "gegen/7-ef"]);
    let vorgemerkt: Vec<i64> =
        sqlx::query_scalar("SELECT einsatz_id FROM einsatz_abraeumen ORDER BY einsatz_id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(!vorgemerkt.contains(&abgegeben) && !vorgemerkt.contains(&fremd_ohne_akte));
}

#[tokio::test]
async fn ohne_schalter_gilt_nur_das_praefix() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    spiegel_mit_akte(&pool, leit, "elw1/5-ab", "gegen").await;
    let eigen = spiegel_mit_akte(&pool, leit, "gegen/6-cd", "elw2").await;
    schalter(&pool, false).await;

    let ids = spiegel_uebernehmen(
        &pool,
        &k,
        &[geloescht("elw1/5-ab"), geloescht("gegen/6-cd")],
    )
    .await;
    assert_eq!(ids, vec![eigen], "die eingefrorene Akte zählt nicht");
}

// ── Akten ohne Spiegel (LLH-1699, Change `h7shm5au-loeschsignal-spiegellose-akten`) ──────────

/// Eine Akte ohne lokalen Einsatz in Org `org_id`, geführt von `fuehrer`.
async fn akte(pool: &SqlitePool, kennung: &str, org_id: i64, fuehrer: &str) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO einsatz_fuehrung (kennung, org_id, bezeichnung, status, epoche_zaehler, \
         epoche_instanz, fuehrer_kennung, fuehrer_name, art, stand, geaendert_at) \
         VALUES (?, ?, 'Akte', 'abgeschlossen', 1, ?, ?, 'Führer', 'angelegt', 1, \
         '2026-11-01 00:00:00') RETURNING id",
    )
    .bind(kennung)
    .bind(org_id)
    .bind(fuehrer)
    .bind(fuehrer)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn akten_kennungen(pool: &SqlitePool) -> Vec<String> {
    sqlx::query_scalar("SELECT kennung FROM einsatz_fuehrung ORDER BY kennung")
        .fetch_all(pool)
        .await
        .unwrap()
}

async fn vermerke(pool: &SqlitePool) -> Vec<String> {
    sqlx::query_scalar("SELECT kennung FROM fuehrung_loeschvermerk ORDER BY kennung")
        .fetch_all(pool)
        .await
        .unwrap()
}

fn geloescht(kennung: &str) -> Lebensende {
    Lebensende {
        kennung: kennung.into(),
        art: LEBENSENDE_GELOESCHT.into(),
        stand: 0,
        kategorien: vec![],
    }
}

async fn akten_uebernehmen(pool: &SqlitePool, k: &KopplungZeile, liste: &[Lebensende]) -> usize {
    let mut tx = pool.begin().await.unwrap();
    let n = geloeschte_akten_uebernehmen(&mut tx, k, liste)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    n
}

#[tokio::test]
async fn die_meldende_seite_loescht_jede_akte_ohne_spiegel_einer_zugeordneten_org() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    crate::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    crate::instanz::fuehrung::save_schalter(&pool, true)
        .await
        .unwrap();
    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
        .execute(&pool)
        .await
        .unwrap();
    akte(&pool, "gegen/1-aa", 1, "gegen").await;
    // Die erreichte Seite reicht auch Akten Dritter weiter: Führer ist eine andere ELW.
    akte(&pool, "elw2/2-bb", 1, "elw2").await;
    akte(&pool, "gegen/3-cc", 1, "gegen").await;
    // Org 2 ist dieser Kopplung nicht zugeordnet.
    akte(&pool, "gegen/4-dd", 2, "gegen").await;
    // Eine Akte mit lokalem Einsatz (Spiegel) endet nicht hier.
    let s = spiegel(&pool, leit, "gegen/5-ee", 2).await;
    let mit_einsatz = akte(&pool, "gegen/5-ee", 1, "gegen").await;
    sqlx::query("UPDATE einsatz_fuehrung SET einsatz_id = ? WHERE id = ?")
        .bind(s)
        .bind(mit_einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let verlauf: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_fuehrung_verlauf (fuehrung_id, epoche_zaehler, epoche_instanz, art, \
         nach_name, at) SELECT id, 1, 'gegen', 'angelegt', 'Führer', '2026-11-01 00:00:00' \
         FROM einsatz_fuehrung WHERE kennung = 'gegen/1-aa' RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    let n = akten_uebernehmen(
        &pool,
        &k,
        &[
            geloescht("gegen/1-aa"),
            geloescht("elw2/2-bb"),
            geloescht("gegen/4-dd"),
            geloescht("gegen/5-ee"),
            geloescht("unbekannt/9-zz"),
            // Eine andere Art löscht nichts.
            verwahrt("gegen/3-cc", 2, vec![]),
        ],
    )
    .await;

    assert_eq!(n, 2);
    assert_eq!(
        akten_kennungen(&pool).await,
        vec!["gegen/3-cc", "gegen/4-dd", "gegen/5-ee"]
    );
    assert_eq!(vermerke(&pool).await, vec!["elw2/2-bb", "gegen/1-aa"]);
    let rest: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_fuehrung_verlauf WHERE id = ?")
            .bind(verlauf)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(rest, 0, "der Verlauf geht mit der Akte");
}

#[tokio::test]
async fn die_erreichte_seite_loescht_nur_akten_die_der_absender_fuehrt() {
    let pool = crate::db::test_pool().await;
    leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    crate::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    crate::instanz::fuehrung::save_schalter(&pool, true)
        .await
        .unwrap();
    akte(&pool, "gegen/1-aa", 1, "gegen").await;
    // Die Akte einer anderen ELW: Der Absender führt sie nicht.
    akte(&pool, "elw2/2-bb", 1, "elw2").await;

    let n = akten_uebernehmen(
        &pool,
        &k,
        &[geloescht("gegen/1-aa"), geloescht("elw2/2-bb")],
    )
    .await;

    assert_eq!(n, 1);
    assert_eq!(akten_kennungen(&pool).await, vec!["elw2/2-bb"]);
    assert_eq!(vermerke(&pool).await, vec!["gegen/1-aa"]);
}

#[tokio::test]
async fn ohne_schalter_bleibt_jede_akte() {
    let pool = crate::db::test_pool().await;
    leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    akte(&pool, "gegen/1-aa", 1, "gegen").await;

    assert_eq!(
        akten_uebernehmen(&pool, &k, &[geloescht("gegen/1-aa")]).await,
        0
    );
    assert_eq!(akten_kennungen(&pool).await, vec!["gegen/1-aa"]);
    assert!(vermerke(&pool).await.is_empty());
}

#[tokio::test]
async fn eine_genannte_akte_gilt_nur_mit_beleg_als_geloescht() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "wird_gemeldet").await;
    // Bestand von vor dem Vermerk: eigenes Präfix, ID im Löschprotokoll (der Einsatz trug nie
    // eine Kennung, sein Abräumen vermerkt also nichts).
    let (alt, _) = einsatz(&pool, leit).await;
    {
        // Der Test-Pool hat eine Verbindung: vor jedem Aufruf mit `&pool` zurückgeben.
        let mut conn = pool.acquire().await.unwrap();
        // Vermerk mit fremdem Präfix: ein verwahrter Einsatz der ELW 1, hier endgültig gelöscht.
        crate::instanz::fuehrung::loeschvermerk::vermerken(&mut conn, "elw1/5-ab", 1)
            .await
            .unwrap();
        abraeumen::vormerken(&mut conn, alt, AbraeumArt::Verwahrt, None)
            .await
            .unwrap();
    }
    assert!(abraeumen::ausfuehren(&pool, None, alt).await.unwrap());
    assert_eq!(vermerke(&pool).await, vec!["elw1/5-ab"]);
    // Ein eigener Einsatz, der noch steht, und eine Kennung, die hier niemand kennt (Rückkehr aus
    // einer Sicherung): beides ohne Beleg.
    let (lebt, _) = einsatz(&pool, leit).await;
    sqlx::query("UPDATE einsatz SET kennung = ? WHERE id = ?")
        .bind(format!("ich/{lebt}-ff"))
        .bind(lebt)
        .execute(&pool)
        .await
        .unwrap();

    let genannt = vec![
        "elw1/5-ab".to_string(),
        format!("ich/{alt}-cd"),
        format!("ich/{lebt}-ff"),
        "ich/9999-zz".to_string(),
        "elw1/6-unbekannt".to_string(),
        "elw1/5-ab".to_string(),
    ];
    let mut conn = pool.acquire().await.unwrap();
    let ende = geloeschte_akten(&mut conn, 1, "ich", &genannt)
        .await
        .unwrap();
    assert_eq!(
        ende.iter().map(|l| l.kennung.clone()).collect::<Vec<_>>(),
        vec!["elw1/5-ab".to_string(), format!("ich/{alt}-cd")],
        "Vermerk und Löschprotokoll belegen, jede Kennung einmal"
    );
    assert!(ende.iter().all(|l| l.art == LEBENSENDE_GELOESCHT));

    // Kommt die Akte wieder, belegt weder der Vermerk noch das Löschprotokoll etwas.
    drop(conn);
    akte(&pool, "elw1/5-ab", 1, "elw1").await;
    akte(&pool, &format!("ich/{alt}-cd"), 1, "gegen").await;
    let mut conn = pool.acquire().await.unwrap();
    let ende = geloeschte_akten(
        &mut conn,
        1,
        "ich",
        &["elw1/5-ab".to_string(), format!("ich/{alt}-cd")],
    )
    .await
    .unwrap();
    assert!(ende.is_empty(), "{ende:?}");
}

/// Der Beleg aus dem Löschprotokoll (Löschungen von vor dem Vermerk) gilt nur für eine Org, die
/// der fragenden Kopplung zugeordnet ist, und nicht für einen abgeräumten Spiegel.
#[tokio::test]
async fn das_loeschprotokoll_belegt_nur_fuer_die_org_der_kopplung_und_keinen_spiegel() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "wird_gemeldet").await;
    // Org 2 hängt an einer anderen Kopplung, nicht an der fragenden.
    for sql in [
        "INSERT INTO organisation (id, name) VALUES (2, 'Andere')",
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand) VALUES (2, 'elw3', 'z', 'ELW 3', 'wird_gemeldet', 'aktiv')",
        "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) VALUES (2, 2, 2, 'elw3/1', 'Andere')",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    let protokoll = |id: i64, org: i64, art: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO aufbewahrung_loeschprotokoll (org_id, einsatz_id, art, geloescht_at) \
                 VALUES (?, ?, ?, '2026-06-01 00:00:00')",
            )
            .bind(org)
            .bind(id)
            .bind(art)
            .execute(&pool)
            .await
            .unwrap();
        }
    };
    let _ = leit;
    protokoll(9001, 1, "verwahrt").await;
    protokoll(9002, 2, "verwahrt").await;
    protokoll(9003, 1, "spiegel").await;

    let genannt: Vec<String> = ["ich/9001-aa", "ich/9002-bb", "ich/9003-cc"]
        .iter()
        .map(|k| (*k).to_string())
        .collect();
    let mut conn = pool.acquire().await.unwrap();
    let ende = geloeschte_akten(&mut conn, 1, "ich", &genannt)
        .await
        .unwrap();
    assert_eq!(
        ende.iter().map(|l| l.kennung.as_str()).collect::<Vec<_>>(),
        vec!["ich/9001-aa"],
        "nicht die fremde Org, nicht der nur hier abgeräumte Spiegel"
    );
    // Der Kopplung, an der Org 2 hängt, belegt dieselbe Zeile das Ende.
    let ende = geloeschte_akten(&mut conn, 2, "ich", &genannt)
        .await
        .unwrap();
    assert_eq!(
        ende.iter().map(|l| l.kennung.as_str()).collect::<Vec<_>>(),
        vec!["ich/9002-bb"]
    );
}

/// Hängt die Org an zwei Hubs, glaubt die meldende Seite einem Hub nur für Akten, die er selbst
/// führt: Die Akte eines Dritten erreicht sie womöglich über den anderen Hub weiter.
#[tokio::test]
async fn an_zwei_hubs_loescht_die_meldende_seite_nur_akten_die_der_hub_selbst_fuehrt() {
    let pool = crate::db::test_pool().await;
    leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    crate::instanz::fuehrung::save_schalter(&pool, true)
        .await
        .unwrap();
    crate::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, gegenueber_adresse) \
         VALUES (2, 'hub2', 'y', 'Hub 2', 'meldet_sich', 'aktiv', 'https://hub2.example.org')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) VALUES (2, 2, 1, 'hub2/1', 'Org')",
    )
    .execute(&pool)
    .await
    .unwrap();
    akte(&pool, "gegen/1-aa", 1, "gegen").await;
    akte(&pool, "elw2/2-bb", 1, "elw2").await;

    let n = akten_uebernehmen(
        &pool,
        &k,
        &[geloescht("gegen/1-aa"), geloescht("elw2/2-bb")],
    )
    .await;

    assert_eq!(n, 1);
    assert_eq!(akten_kennungen(&pool).await, vec!["elw2/2-bb"]);
}

async fn setze_bis(pool: &SqlitePool, id: i64, bis: &str) {
    sqlx::query("UPDATE einsatz SET nachbereitung_bis = ? WHERE id = ?")
        .bind(bis)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn faellig_ist_nur_ein_abgelaufener_eigener_einsatz_ohne_hindernis() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    kopplung(&pool, "meldet_sich").await;
    let orgs = {
        let mut conn = pool.acquire().await.unwrap();
        crate::instanz::repo::list_orgs_aktiv(&mut conn, 1)
            .await
            .unwrap()
    };
    let (faellig, _) = einsatz(&pool, leit).await;
    setze_bis(&pool, faellig, "2026-11-01 00:00:00").await;
    sqlx::query(
        "INSERT INTO einsatz_aufbewahrung_kategorie (einsatz_id, kategorie, frist_bis, \
         rechtsgrundlage, frist_gesetzt_at) \
         VALUES (?, 'anhaenge', '2027-01-01 00:00:00', 'RDG', '2026-11-01 00:00:00')",
    )
    .bind(faellig)
    .execute(&pool)
    .await
    .unwrap();
    let (laeuft, _) = einsatz(&pool, leit).await;
    setze_bis(&pool, laeuft, "2026-12-01 00:00:00").await;
    let (vorgemerkt, _) = einsatz(&pool, leit).await;
    setze_bis(&pool, vorgemerkt, "2026-11-01 00:00:00").await;
    sqlx::query("UPDATE einsatz SET geloescht_at = '2026-11-02 00:00:00' WHERE id = ?")
        .bind(vorgemerkt)
        .execute(&pool)
        .await
        .unwrap();
    let (ersuchen, _) = einsatz(&pool, leit).await;
    setze_bis(&pool, ersuchen, "2026-11-01 00:00:00").await;
    sqlx::query(
        "INSERT INTO schwaerzung_antrag (einsatz_id, ziel_art, aktenzeichen, beantragt_von, \
         beantragt_at, faellig_at) VALUES (?, 'einsatz', 'AZ 1', ?, ?, ?)",
    )
    .bind(ersuchen)
    .bind(leit)
    .bind(JETZT)
    .bind(JETZT)
    .execute(&pool)
    .await
    .unwrap();
    let spiegel_id = spiegel(&pool, leit, "gegen/3", 1).await;
    unter_merker(
        &pool,
        "UPDATE einsatz SET nachbereitung_bis = '2026-11-01 00:00:00' WHERE id = ?",
        &[&spiegel_id.to_string()],
    )
    .await;

    let mut tx = pool.begin().await.unwrap();
    let ende = faellige_verwahrungen(&mut tx, "ich", &orgs, JETZT)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(ende.len(), 1, "{ende:?}");
    assert!(
        ende[0].kennung.starts_with(&format!("ich/{faellig}-")),
        "Kennung gesetzt: {}",
        ende[0].kennung
    );
    assert_eq!(ende[0].art, LEBENSENDE_VERWAHRT);
    assert!(ende[0].stand > 0);
    assert_eq!(ende[0].kategorien, vec![frist("anhaenge")]);
    let kennung: Option<String> = sqlx::query_scalar("SELECT kennung FROM einsatz WHERE id = ?")
        .bind(faellig)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(kennung.as_deref(), Some(ende[0].kennung.as_str()));

    let mut tx = pool.begin().await.unwrap();
    abraeumen::vormerken(&mut tx, faellig, AbraeumArt::Verwahrt, Some("Hub"))
        .await
        .unwrap();
    let ende = faellige_verwahrungen(&mut tx, "ich", &orgs, JETZT)
        .await
        .unwrap();
    assert!(ende.is_empty(), "beim Abräumen nicht mehr fällig");
}

#[tokio::test]
async fn quittungen_merken_angenommen_vor_und_halten_den_grund_fest() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    let (a, _) = einsatz(&pool, leit).await;
    let (b, _) = einsatz(&pool, leit).await;
    let (c, _) = einsatz(&pool, leit).await;
    let (geaendert, _) = einsatz(&pool, leit).await;
    let (verlaengert, _) = einsatz(&pool, leit).await;
    for id in [a, b, c, geaendert, verlaengert] {
        sqlx::query("UPDATE einsatz SET kennung = 'ich/' || id WHERE id = ?")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
        setze_bis(&pool, id, "2026-11-01 00:00:00").await;
    }
    // Nach dem Senden verlängert: nicht mehr fällig.
    setze_bis(&pool, verlaengert, "2026-12-01 00:00:00").await;
    let gesendet = vec![
        verwahrt(&format!("ich/{a}"), stand_von(&pool, a).await, vec![]),
        verwahrt(&format!("ich/{b}"), stand_von(&pool, b).await, vec![]),
        // Nach dem Senden geändert: der gesendete Stand ist älter.
        verwahrt(
            &format!("ich/{geaendert}"),
            stand_von(&pool, geaendert).await - 1,
            vec![],
        ),
        verwahrt(
            &format!("ich/{verlaengert}"),
            stand_von(&pool, verlaengert).await,
            vec![],
        ),
    ];
    let quittung = |id: i64, ergebnis: &str, grund: Option<&str>| LebensendeQuittung {
        kennung: format!("ich/{id}"),
        ergebnis: ergebnis.into(),
        grund: grund.map(Into::into),
        epoche: None,
    };

    let mut tx = pool.begin().await.unwrap();
    let ids = quittungen_uebernehmen(
        &mut tx,
        &k,
        "ich",
        &gesendet,
        &[
            quittung(a, VERWAHRUNG_ANGENOMMEN, None),
            quittung(b, VERWAHRUNG_WARTET, Some("1 Anhang fehlt")),
            quittung(c, VERWAHRUNG_ANGENOMMEN, None),
            quittung(geaendert, VERWAHRUNG_ANGENOMMEN, None),
            quittung(verlaengert, VERWAHRUNG_ANGENOMMEN, None),
        ],
        JETZT,
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(ids, vec![a], "nur gesendete Einsätze");
    let (gegenstelle, grund): (String, Option<String>) =
        sqlx::query_as("SELECT gegenstelle, grund FROM einsatz_verwahrung WHERE einsatz_id = ?")
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (gegenstelle.as_str(), grund.as_deref()),
        ("Gegenstelle", Some("1 Anhang fehlt"))
    );
    for id in [geaendert, verlaengert] {
        let grund: Option<String> =
            sqlx::query_scalar("SELECT grund FROM einsatz_verwahrung WHERE einsatz_id = ?")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(grund.as_deref(), Some("Nach der Übergabe geändert"));
    }
    let merker: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_abraeumen")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(merker, 1);
}

/// LLH-1647: Kam die Akte der Gegenstelle vor der Quittung und hat diese Instanz die Verwahrung
/// abgelehnt (eigene Epoche darüber), räumt eine später eintreffende Quittung nicht mehr ab. Eine
/// Quittung mit neuerer Epoche (nächstes Angebot) räumt ab.
#[tokio::test]
async fn quittung_nach_abgelehnter_verwahrung_raeumt_nicht_ab() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "meldet_sich").await;
    let (id, _) = einsatz(&pool, leit).await;
    sqlx::query("UPDATE einsatz SET kennung = 'ich/' || id WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    setze_bis(&pool, id, "2026-11-01 00:00:00").await;
    // Akte nach der Ablehnung: Epoche (3, ich), Art `verworfen`, die Gegenstelle hatte (2, gegen).
    sqlx::query(
        "INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, bezeichnung, status, \
            epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, stand, \
            geaendert_at) \
         VALUES ('ich/' || ?1, ?1, 1, 'Lage', 'abgeschlossen', 3, 'ich', 'ich', 'Ich', \
            'verworfen', 1, ?2)",
    )
    .bind(id)
    .bind(JETZT)
    .execute(&pool)
    .await
    .unwrap();
    let gesendet = vec![verwahrt(
        &format!("ich/{id}"),
        stand_von(&pool, id).await,
        vec![],
    )];
    let quittung = |zaehler: i64| LebensendeQuittung {
        kennung: format!("ich/{id}"),
        ergebnis: VERWAHRUNG_ANGENOMMEN.into(),
        grund: None,
        epoche: Some(crate::instanz::fuehrung::Epoche::neu(zaehler, "gegen")),
    };

    let mut tx = pool.begin().await.unwrap();
    let ids = quittungen_uebernehmen(&mut tx, &k, "ich", &gesendet, &[quittung(2)], JETZT)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert!(ids.is_empty(), "veraltete Quittung räumt nicht ab");
    let grund: Option<String> =
        sqlx::query_scalar("SELECT grund FROM einsatz_verwahrung WHERE einsatz_id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(grund.as_deref(), Some("Verwahrung hier abgelehnt"));

    let mut tx = pool.begin().await.unwrap();
    let ids = quittungen_uebernehmen(&mut tx, &k, "ich", &gesendet, &[quittung(4)], JETZT)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(ids, vec![id], "neuere Epoche räumt ab");
}

async fn stand_von(pool: &SqlitePool, id: i64) -> i64 {
    let stand: Option<i64> =
        sqlx::query_scalar("SELECT MAX(stand) FROM einsatz_aenderung WHERE einsatz_id = ?")
            .bind(id)
            .fetch_one(pool)
            .await
            .unwrap();
    stand.unwrap_or(0)
}

#[tokio::test]
async fn zweite_meldung_mit_anderem_stand_wird_nicht_wieder_angenommen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    spiegel(&pool, leit, "gegen/7", 3).await;
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/7", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);
    assert!(umgewandelt.is_some());

    // Die Quittung ging verloren: derselbe Stand wird wieder angenommen.
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/7", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);
    assert_eq!(umgewandelt, None);

    // Drüben nach der Übergabe geändert: kein zweites „angenommen“.
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/7", 4, vec![]))
        .await
        .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_WARTET);
    assert_eq!(
        q.grund.as_deref(),
        Some("Nach der Übergabe geändert (Stand 3 von 4)")
    );
    assert_eq!(umgewandelt, None);
}

#[tokio::test]
async fn verwahrung_wartet_auf_offene_antraege_und_behaelt_abgelehnte() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;
    for client in ["c1", "c2"] {
        unter_merker(
            &pool,
            "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_lokal, \
             daten, benutzer_id, client_id, erfasst_at, geaendert_at) \
             VALUES (?, 'etb', 'POST', '/x', '{}', '{\"text\":\"Lage\"}', ?, ?, \
             datetime('now'), datetime('now'))",
            &[&id.to_string(), &leit.to_string(), client],
        )
        .await;
    }

    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/5", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(
        (q.ergebnis.as_str(), q.grund.as_deref(), umgewandelt),
        (VERWAHRUNG_WARTET, Some("2 Anträge offen"), None)
    );

    // Der Führer lehnt einen ab und übernimmt den anderen.
    unter_merker(
        &pool,
        "UPDATE spiegel_antrag SET zustand = CASE client_id WHEN 'c1' THEN 'abgelehnt' \
         ELSE 'uebernommen' END, grund = 'Einsatz abgeschlossen.' WHERE einsatz_id = ?",
        &[&id.to_string()],
    )
    .await;
    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/5", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);
    assert_eq!(umgewandelt, Some(id));
    let bleiben: Vec<(String, String)> = sqlx::query_as(
        "SELECT client_id, daten FROM spiegel_antrag WHERE einsatz_id = ? ORDER BY id",
    )
    .bind(id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        bleiben,
        vec![("c1".to_string(), "{\"text\":\"Lage\"}".to_string())],
        "der abgelehnte bleibt mit seinen Daten"
    );
}

/// LLH-1648: Nach der Verwahrung erreicht die erfassende Person ihre abgelehnten Anträge
/// einsatzübergreifend, bis die Frist vorbei ist; am Spiegel bleibt das Band zuständig.
#[tokio::test]
async fn abgelehnte_antraege_bleiben_nach_der_verwahrung_fuer_die_person_erreichbar() {
    use crate::instanz::spiegel::antrag::{
        abgelehnte_ohne_spiegel, verwerfen_ohne_spiegel, ABGELEHNT_TAGE,
    };
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let andere = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/6", 3).await;
    unter_merker(
        &pool,
        "UPDATE einsatz SET stichwort = 'RD 1' WHERE id = ?",
        &[&id.to_string()],
    )
    .await;
    for (client, alter) in [("c1", "-1 days"), ("c2", "-31 days")] {
        unter_merker(
            &pool,
            "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_lokal, \
             daten, benutzer_id, client_id, erfasst_at, geaendert_at, zustand, grund) \
             VALUES (?, 'etb', 'POST', '/x', '{}', '{\"inhalt\":\"Lage\"}', ?, ?, \
             datetime('now', ?), datetime('now', ?), 'abgelehnt', 'Einsatz abgeschlossen.')",
            &[&id.to_string(), &leit.to_string(), client, alter, alter],
        )
        .await;
    }

    // Am Spiegel liest das Band die Anträge; die Liste ohne Spiegel bleibt leer.
    assert!(abgelehnte_ohne_spiegel(&pool, leit)
        .await
        .unwrap()
        .is_empty());
    let am_spiegel: i64 =
        sqlx::query_scalar("SELECT id FROM spiegel_antrag WHERE client_id = 'c1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(matches!(
        verwerfen_ohne_spiegel(&pool, leit, am_spiegel).await,
        Err(AppError::NotFound)
    ));

    let (_, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/6", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(umgewandelt, Some(id));

    // Nach der Verwahrung: nur der eigene, nur der in der Frist, mit Nummer und Stichwort.
    let liste = abgelehnte_ohne_spiegel(&pool, leit).await.unwrap();
    assert_eq!(liste.len(), 1, "der abgelaufene fehlt");
    let a = &liste[0];
    let nummer: String =
        sqlx::query_scalar("SELECT einsatznummer_intern FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (
            a.id,
            a.einsatz_id,
            a.einsatznummer.as_deref(),
            a.stichwort.as_deref()
        ),
        (am_spiegel, id, Some(nummer.as_str()), Some("RD 1"))
    );
    assert_eq!(a.grund.as_deref(), Some("Einsatz abgeschlossen."));
    assert_eq!(a.daten["inhalt"], "Lage");
    let abgelehnt: String =
        sqlx::query_scalar("SELECT geaendert_at FROM spiegel_antrag WHERE id = ?")
            .bind(am_spiegel)
            .fetch_one(&pool)
            .await
            .unwrap();
    let erwartet = crate::zeit::formatiere_utc(
        crate::zeit::parse_utc(&abgelehnt).unwrap() + chrono::Duration::days(ABGELEHNT_TAGE),
    );
    assert_eq!(a.frist_bis, erwartet);
    assert!(abgelehnte_ohne_spiegel(&pool, andere)
        .await
        .unwrap()
        .is_empty());

    // Verwerfen: fremd 404, eigen weg.
    assert!(matches!(
        verwerfen_ohne_spiegel(&pool, andere, a.id).await,
        Err(AppError::NotFound)
    ));
    verwerfen_ohne_spiegel(&pool, leit, a.id).await.unwrap();
    assert!(abgelehnte_ohne_spiegel(&pool, leit)
        .await
        .unwrap()
        .is_empty());
}

/// LLH-2220: Zeitpunkte einer Kategorie kommen von der Gegenstelle. Einer außerhalb von
/// `zeit::JAHRE` oder nicht im kanonischen Format wird leer übernommen (keine Frist, nicht
/// vorgemerkt, nicht geschwärzt); der Einsatz kommt trotzdem an, und weder der Purge-Lauf noch
/// die Anzeige rechnen später mit dem Wert.
#[tokio::test]
async fn verwahrung_uebernimmt_zeitpunkte_der_gegenstelle_nur_im_jahresbereich() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;

    let rand = "+262142-12-31 00:00:00";
    let mut behandlung = frist("behandlung");
    behandlung.frist_bis = Some(rand.into());
    behandlung.vorgemerkt_at = Some(rand.into());
    behandlung.geschwaerzt_at = Some("1999-12-31 23:59:59".into());
    behandlung.frist_gesetzt_at = Some("2026-11-01T00:00:00".into());
    let mut anhaenge = frist("anhaenge");
    anhaenge.vorgemerkt_at = Some("2026-11-05 08:00:00".into());

    let (q, umgewandelt) = annehmen(
        &pool,
        &k,
        &verwahrt("gegen/5", 3, vec![behandlung, anhaenge]),
    )
    .await
    .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);
    assert_eq!(umgewandelt, Some(id));

    type Zeile = (
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    );
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT kategorie, frist_bis, vorgemerkt_at, geschwaerzt_at, frist_gesetzt_at \
         FROM einsatz_aufbewahrung_kategorie WHERE einsatz_id = ? ORDER BY kategorie",
    )
    .bind(id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            (
                "anhaenge".into(),
                Some("2027-01-01 00:00:00".into()),
                Some("2026-11-05 08:00:00".into()),
                None,
                Some("2026-11-01 00:00:00".into()),
            ),
            ("behandlung".into(), None, None, None, None),
        ],
        "gültige Zeitpunkte bleiben, die übrigen werden leer"
    );
}

/// LLH-2220, Review: Steht die Kategorie schon (Rückfall zum Spiegel, LLH-1647 E3), lässt ein
/// verworfener Zeitpunkt der Gegenstelle den gültigen lokalen Wert stehen, wie bei verteilten
/// Org-Einstellungen. Ein gültiger Wert oder ein geliefertes NULL ersetzt ihn weiter.
#[tokio::test]
async fn verworfener_zeitpunkt_laesst_den_lokalen_stehen() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/5", 3).await;
    unter_merker(
        &pool,
        "INSERT INTO einsatz_aufbewahrung_kategorie (einsatz_id, kategorie, frist_bis, \
         rechtsgrundlage, vorgemerkt_at, geschwaerzt_at, frist_gesetzt_at) \
         VALUES (?, 'behandlung', '2026-12-01 00:00:00', 'RG', '2026-12-01 00:00:00', \
         '2026-12-31 00:00:00', '2026-10-01 00:00:00')",
        &[&id.to_string()],
    )
    .await;

    let mut behandlung = frist("behandlung");
    behandlung.frist_bis = Some("+262142-12-31 00:00:00".into());
    behandlung.vorgemerkt_at = None;
    behandlung.geschwaerzt_at = Some("kaputt".into());
    let (q, _) = annehmen(&pool, &k, &verwahrt("gegen/5", 3, vec![behandlung]))
        .await
        .unwrap();
    assert_eq!(q.ergebnis, VERWAHRUNG_ANGENOMMEN);

    let zeile: (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT frist_bis, vorgemerkt_at, geschwaerzt_at, frist_gesetzt_at \
             FROM einsatz_aufbewahrung_kategorie WHERE einsatz_id = ?",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeile,
        (
            Some("2026-12-01 00:00:00".into()),
            None,
            Some("2026-12-31 00:00:00".into()),
            Some("2026-11-01 00:00:00".into()),
        ),
        "verworfen: lokal bleibt; geliefertes NULL und gültiger Wert ersetzen"
    );
}

/// Eine Zeile der Bruchstelle am Spiegel `id`, unter dem Merker; liefert ihre Kennung.
async fn bruch(
    pool: &SqlitePool,
    id: i64,
    art: &str,
    daten: serde_json::Value,
    folge_von: Option<i64>,
    erledigt: Option<&str>,
) -> i64 {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_bruchstelle (einsatz_id, art, schluessel, stand, daten, entfernt, \
         geklaert, gesichert_at, folge_von, erledigt, erledigt_at, erledigt_von_id) \
         VALUES (?1, ?2, abs(random()), 1, ?3, 1, 1, '2026-11-11 10:00:00', ?4, ?5, \
         CASE WHEN ?5 IS NULL THEN NULL ELSE '2026-11-11 11:00:00' END, \
         (SELECT MIN(id) FROM benutzer)) RETURNING id",
    )
    .bind(id)
    .bind(art)
    .bind(daten.to_string())
    .bind(folge_von)
    .bind(erledigt)
    .fetch_one(&mut *tx)
    .await
    .unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    b
}

/// LLH-2488 (Weg A, Ruben 18.12.2026): Bruchstelle am Hub-Spiegel, danach Verwahrung. Die
/// Verwahrung wartet nicht auf offene Erfassungen; sie bleiben am verwahrten Einsatz sichtbar
/// (`bruchstelle_offen` im Kopf statt des Spiegel-Bands), lassen sich lesen und verwerfen, aber
/// nicht mehr stellen. Der Systemeintrag der Verwahrung nennt ihre Zahl, und eine wartende Kette
/// löst sich mit [`bruchstelle::EINSATZ_VERWAHRT`].
#[tokio::test]
async fn bruchstelle_am_hub_nach_der_verwahrung() {
    use crate::instanz::spiegel::bruchstelle;
    use serde_json::json;
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let k = kopplung(&pool, "wird_gemeldet").await;
    let id = spiegel(&pool, leit, "gegen/7", 3).await;
    let etb = bruch(
        &pool,
        id,
        "etb_eintrag",
        json!({"typ": "meldung", "inhalt": "Deich hält", "ereigniszeit": "2026-11-11 09:00:00"}),
        None,
        None,
    )
    .await;
    let meldung = bruch(
        &pool,
        id,
        "meldung",
        json!({"inhalt": "Pegel steigt", "ereigniszeit": "2026-11-11 09:05:00"}),
        None,
        None,
    )
    .await;
    bruch(
        &pool,
        id,
        "etb_eintrag",
        json!({"typ": "meldung", "inhalt": "abgelegt"}),
        None,
        Some("verworfen"),
    )
    .await;
    // Eine nachgereichte Person, deren Sichtung die Kette noch stellen würde (LLH-1657, K1).
    let person = bruch(
        &pool,
        id,
        "einsatz_person",
        json!({"name": "Muster", "erfasst_at": "2026-11-11 09:10:00"}),
        None,
        Some("nachgereicht"),
    )
    .await;
    let sichtung = bruch(
        &pool,
        id,
        "person_sichtung",
        json!({"kategorie": "T2", "gesichtet_at": "2026-11-11 09:12:00"}),
        Some(person),
        None,
    )
    .await;

    let kopf = crate::einsatz::repo::laden(&pool, id).await.unwrap();
    let band = kopf.spiegel.anzeige().expect("am Spiegel steht das Band");
    assert_eq!(band.bruchstelle, 2, "Band zählt ETB-Eintrag und Meldung");
    let ids = |l: &[bruchstelle::BruchErfassung]| l.iter().map(|e| e.id).collect::<Vec<_>>();
    let vorher = bruchstelle::liste(&pool, id, |_| true).await.unwrap();
    assert_eq!(
        ids(&vorher),
        vec![etb, meldung, person],
        "Person wartet auf ihre Kette"
    );

    let (q, umgewandelt) = annehmen(&pool, &k, &verwahrt("gegen/7", 3, vec![]))
        .await
        .unwrap();
    assert_eq!(
        q.ergebnis, VERWAHRUNG_ANGENOMMEN,
        "die Bruchstelle hält nichts auf"
    );
    assert_eq!(umgewandelt, Some(id));

    // Kein Spiegel mehr: Statt des Spiegel-Bands nennt der Kopf die offenen Erfassungen.
    let kopf = crate::einsatz::repo::laden(&pool, id).await.unwrap();
    assert!(kopf.spiegel.anzeige().is_none(), "kein Spiegel-Band");
    assert_eq!(kopf.spiegel.bruchstelle_ohne_spiegel(), Some(2));
    let vermerk: String = sqlx::query_scalar(
        "SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? AND typ = 'system' \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        vermerk,
        "Zur Verwahrung übernommen von Gegenstelle, 2 Änderungen nicht übernommen"
    );
    let zeilen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_bruchstelle WHERE einsatz_id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(zeilen, 5, "die Verwahrung räumt die Bruchstelle nicht");
    // Die Liste (GET …/breaks) bleibt lesbar.
    let nachher = bruchstelle::liste(&pool, id, |_| true).await.unwrap();
    assert_eq!(ids(&nachher), vec![etb, meldung, person]);

    // Stellen: kein Abgleich und abgeschlossen, also kein Antrag (409).
    let mut tx = pool.begin().await.unwrap();
    let gestellt = bruchstelle::stellen_tx(&mut tx, id, etb, leit).await;
    drop(tx);
    assert!(
        matches!(&gestellt, Err(AppError::Conflict(g)) if g.contains("Abgleich")),
        "{gestellt:?}"
    );
    // Verwerfen geht weiter.
    bruchstelle::verwerfen(&pool, id, meldung, leit, |_| true)
        .await
        .unwrap();

    // Die Kette stellt nichts mehr: Die Sichtung löst sich mit Grund und steht als eigene Zeile da;
    // neu erfassen geht am verwahrten Einsatz nicht.
    let geaendert = bruchstelle::ketten_fortsetzen(&pool).await.unwrap();
    assert_eq!(geaendert, vec![id]);
    let nachher = bruchstelle::liste(&pool, id, |_| true).await.unwrap();
    assert_eq!(ids(&nachher), vec![etb, sichtung]);
    assert_eq!(
        nachher[1].grund.as_deref(),
        Some(bruchstelle::EINSATZ_VERWAHRT)
    );
    let kopf = crate::einsatz::repo::laden(&pool, id).await.unwrap();
    assert_eq!(
        kopf.spiegel.bruchstelle_ohne_spiegel(),
        Some(2),
        "ETB-Eintrag und Sichtung"
    );
    // Alles verworfen: nichts mehr im Kopf.
    for b in [etb, sichtung] {
        bruchstelle::verwerfen(&pool, id, b, leit, |_| true)
            .await
            .unwrap();
    }
    let kopf = crate::einsatz::repo::laden(&pool, id).await.unwrap();
    assert_eq!(kopf.spiegel.bruchstelle_ohne_spiegel(), None);
}
