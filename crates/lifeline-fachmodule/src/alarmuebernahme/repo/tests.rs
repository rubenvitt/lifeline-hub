//! Tests der Vorschlags-Ablage (Design-Doc D3–D9, D13).

use super::*;
use crate::alarmuebernahme::{Alarm, AlarmArt, Einsatzmittel, Einsatzort, Profil};

const JETZT: &str = "2026-12-24 10:00:00";
const SPAETER: &str = "2026-12-24 10:05:00";

fn quelle() -> Quelle<'static> {
    Quelle {
        art: QuelleArt::Einwurf,
        org_id: 1,
        zugang_id: "z1",
        name: "Leitstelle Musterkreis",
        profil: Profil::Normalform,
    }
}

fn alarm(external_id: Option<&str>, stichwort: &str) -> Alarm {
    Alarm {
        external_id: external_id.map(str::to_string),
        stichwort: Some(stichwort.to_string()),
        meldung: Some("ÜBUNG – Starkregen Musterstadt".into()),
        einsatznummer: Some("4711".into()),
        ort: Einsatzort {
            strasse: Some("Hauptstraße".into()),
            hausnummer: Some("1".into()),
            gemeinde: Some("Musterstadt".into()),
            ..Einsatzort::default()
        },
        einsatzmittel: Some(vec![Einsatzmittel {
            funkrufname: Some("Rotkreuz Musterstadt 83-1".into()),
            ..Einsatzmittel::default()
        }]),
        ..Alarm::default()
    }
}

async fn pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    pool
}

async fn uebernehmen(pool: &SqlitePool, a: &Alarm, jetzt: &str) -> Uebernahme {
    let mut conn = pool.acquire().await.unwrap();
    uebernehmen_tx(&mut conn, &quelle(), a, None, jetzt)
        .await
        .unwrap()
}

async fn lade(pool: &SqlitePool, id: i64, jetzt: &str) -> Einsatzvorschlag {
    let mut conn = pool.acquire().await.unwrap();
    laden(&mut conn, 1, id, jetzt).await.unwrap().unwrap()
}

async fn benutzer(pool: &SqlitePool, name: &str) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, ?, ?, 'h') RETURNING id",
    )
    .bind(name)
    .bind(name)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn einsatz(pool: &SqlitePool, von: i64) -> i64 {
    crate::einsatz::repo::anlegen(
        pool,
        crate::einsatz::repo::NeuerEinsatzDaten {
            bezeichnung: "Starkregen",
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
    .id
}

#[test]
fn ablaufpraedikat_nutzt_ablauf_stunden() {
    assert!(abgelaufen_sql!().contains(&format!("'-{ABLAUF_STUNDEN} hours'")));
}

#[tokio::test]
async fn neue_meldung_legt_vorschlag_an_und_steht_in_der_liste() {
    let pool = pool().await;
    let u = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT).await;
    assert_eq!(u.deutung, Deutung::Vorschlag);
    assert!(u.neu);
    let id = u.vorschlag_id.unwrap();
    let liste = offene(&pool, 1, JETZT).await.unwrap();
    assert_eq!(liste.len(), 1);
    let v = &liste[0];
    assert_eq!(v.id, id);
    assert_eq!(v.state, VorschlagZustand::Offen);
    assert_eq!(v.stichwort.as_deref(), Some("TH 1"));
    assert_eq!(v.ort_zeile.as_deref(), Some("Hauptstraße 1, Musterstadt"));
    assert_eq!(v.einsatzmittel.len(), 1);
    assert_eq!(v.message_count, 1);
    assert_eq!(v.source.name, "Leitstelle Musterkreis");
    // Eine andere Org sieht ihn nicht.
    assert!(offene(&pool, 2, JETZT).await.unwrap().is_empty());
}

#[tokio::test]
async fn nachtrag_ueberschreibt_nur_mitgebrachte_felder_und_listen_ganz() {
    let pool = pool().await;
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let nachtrag = Alarm {
        external_id: Some("E1".into()),
        art: AlarmArt::Nachtrag,
        stichwort: Some("TH 2".into()),
        einsatzmittel: Some(vec![]),
        ..Alarm::default()
    };
    let u = uebernehmen(&pool, &nachtrag, SPAETER).await;
    assert_eq!(u.deutung, Deutung::Vorschlag);
    assert!(!u.neu);
    assert_eq!(u.vorschlag_id, Some(id));
    let v = lade(&pool, id, SPAETER).await;
    assert_eq!(v.stichwort.as_deref(), Some("TH 2"));
    assert_eq!(v.meldung.as_deref(), Some("ÜBUNG – Starkregen Musterstadt"));
    assert_eq!(v.ort.gemeinde.as_deref(), Some("Musterstadt"));
    assert!(v.einsatzmittel.is_empty());
    assert_eq!(v.message_count, 2);
    assert_eq!(v.last_message_at, SPAETER);
}

#[tokio::test]
async fn kleinere_sequence_ist_veraltet_und_aendert_nichts() {
    let pool = pool().await;
    let erste = Alarm {
        sequence: Some(5),
        ..alarm(Some("E1"), "TH 1")
    };
    let id = uebernehmen(&pool, &erste, JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let alt = Alarm {
        sequence: Some(3),
        ..alarm(Some("E1"), "B 3")
    };
    let u = uebernehmen(&pool, &alt, SPAETER).await;
    assert_eq!(u.deutung, Deutung::Veraltet);
    assert!(!u.aendert_liste());
    assert_eq!(
        lade(&pool, id, SPAETER).await.stichwort.as_deref(),
        Some("TH 1")
    );
}

#[tokio::test]
async fn ende_beendet_und_danach_kommt_nichts_mehr_an() {
    let pool = pool().await;
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let ende = Alarm {
        external_id: Some("E1".into()),
        art: AlarmArt::Abbruch,
        ..Alarm::default()
    };
    let u = uebernehmen(&pool, &ende, SPAETER).await;
    assert_eq!(u.deutung, Deutung::Beendet);
    let v = lade(&pool, id, SPAETER).await;
    assert_eq!(v.state, VorschlagZustand::Beendet);
    assert_eq!(v.ended_by, Some(AlarmArt::Abbruch));
    assert_eq!(v.closed_at.as_deref(), Some(SPAETER));
    assert!(offene(&pool, 1, SPAETER).await.unwrap().is_empty());

    let danach = uebernehmen(&pool, &alarm(Some("E1"), "TH 2"), SPAETER).await;
    assert_eq!(danach.deutung, Deutung::NachEntscheidung);
    assert_eq!(danach.vorschlag_id, Some(id));
}

#[tokio::test]
async fn ende_ohne_vorschlag_legt_nichts_an() {
    let pool = pool().await;
    let ende = Alarm {
        external_id: Some("unbekannt".into()),
        art: AlarmArt::Abschluss,
        ..Alarm::default()
    };
    let u = uebernehmen(&pool, &ende, JETZT).await;
    assert_eq!(u.deutung, Deutung::OhneVorschlag);
    assert_eq!(u.vorschlag_id, None);
    assert!(offene(&pool, 1, JETZT).await.unwrap().is_empty());
}

#[tokio::test]
async fn gleiche_einsatznummer_ohne_kennung_zeigt_auf_den_aehnlichen() {
    let pool = pool().await;
    let erster = uebernehmen(&pool, &alarm(None, "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let zweiter = uebernehmen(&pool, &alarm(None, "TH 1"), SPAETER)
        .await
        .vorschlag_id
        .unwrap();
    assert_ne!(erster, zweiter);
    assert_eq!(lade(&pool, zweiter, SPAETER).await.similar_id, Some(erster));
    assert_eq!(lade(&pool, erster, SPAETER).await.similar_id, None);
}

#[tokio::test]
async fn abgelaufen_nach_zwoelf_stunden_und_ein_nachtrag_macht_ihn_frisch() {
    let pool = pool().await;
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let spaet = "2026-12-24 22:00:01";
    assert!(offene(&pool, 1, spaet).await.unwrap().is_empty());
    assert_eq!(
        lade(&pool, id, spaet).await.state,
        VorschlagZustand::Abgelaufen
    );
    {
        let mut conn = pool.acquire().await.unwrap();
        let fehler = offen_laden_tx(&mut conn, 1, id, spaet).await.unwrap_err();
        assert!(matches!(fehler, AppError::Conflict(_)), "{fehler:?}");
    }
    let nachtrag = Alarm {
        art: AlarmArt::Nachtrag,
        ..alarm(Some("E1"), "TH 2")
    };
    assert_eq!(
        uebernehmen(&pool, &nachtrag, spaet).await.deutung,
        Deutung::Vorschlag
    );
    assert_eq!(lade(&pool, id, spaet).await.state, VorschlagZustand::Offen);
}

#[tokio::test]
async fn fremde_org_bekommt_404_beim_entscheiden() {
    let pool = pool().await;
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    let fehler = offen_laden_tx(&mut conn, 2, id, JETZT).await.unwrap_err();
    assert!(matches!(fehler, AppError::NotFound), "{fehler:?}");
}

#[tokio::test]
async fn verwerfen_schliesst_und_ein_zweites_mal_ist_409() {
    let pool = pool().await;
    let von = benutzer(&pool, "fk").await;
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    let v = offen_laden_tx(&mut conn, 1, id, JETZT).await.unwrap();
    verwerfen_tx(&mut conn, &v, von, SPAETER).await.unwrap();
    let fehler = verwerfen_tx(&mut conn, &v, von, SPAETER).await.unwrap_err();
    assert!(matches!(fehler, AppError::Conflict(_)), "{fehler:?}");
    drop(conn);
    let v = lade(&pool, id, SPAETER).await;
    assert_eq!(v.state, VorschlagZustand::Verworfen);
    assert_eq!(v.decided_at.as_deref(), Some(SPAETER));
    assert_eq!(v.decided_by.as_deref(), Some("fk"));
}

#[tokio::test]
async fn annehmen_fuellt_den_einsatz_schreibt_etb_und_leert_rohdaten() {
    let pool = pool().await;
    let von = benutzer(&pool, "fk").await;
    let meldung_id: i64 = sqlx::query_scalar(
        "INSERT INTO alarmmeldung (org_id, zugang_id, external_id, inhalt_hash, rohdaten, \
         empfangen_at) VALUES (1, 'z1', 'E1', 'h', '{\"body\":\"geheim\"}', ?) RETURNING id",
    )
    .bind(JETZT)
    .fetch_one(&pool)
    .await
    .unwrap();
    let id = {
        let mut conn = pool.acquire().await.unwrap();
        let bezug = Meldungsbezug {
            id: meldung_id,
            frueher_id: None,
        };
        uebernehmen_tx(
            &mut conn,
            &quelle(),
            &alarm(Some("E1"), "TH 1"),
            Some(bezug),
            JETZT,
        )
        .await
        .unwrap()
        .vorschlag_id
        .unwrap()
    };
    let einsatz_id = einsatz(&pool, von).await;
    {
        let mut conn = pool.acquire().await.unwrap();
        let v = offen_laden_tx(&mut conn, 1, id, JETZT).await.unwrap();
        annehmen_tx(&mut conn, &v, einsatz_id, von, SPAETER)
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
    assert_eq!(nr.as_deref(), Some("4711"));
    assert_eq!(stelle.as_deref(), Some("Leitstelle Musterkreis"));
    assert_eq!(
        sachverhalt.as_deref(),
        Some("ÜBUNG – Starkregen Musterstadt")
    );
    let etb: Vec<String> =
        sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(
        etb.iter().any(|t| t
            == "Einsatz aus Alarmmeldung angelegt (Quelle: Leitstelle Musterkreis, Einsatznummer 4711)."),
        "{etb:?}"
    );
    assert!(
        !etb.iter().any(|t| t.contains("Starkregen Musterstadt")),
        "{etb:?}"
    );
    let roh: String = sqlx::query_scalar("SELECT rohdaten FROM alarmmeldung WHERE id = ?")
        .bind(meldung_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(roh, "{}");
    let v = lade(&pool, id, SPAETER).await;
    assert_eq!(v.state, VorschlagZustand::Angenommen);
    assert_eq!(v.incident_id, Some(einsatz_id));
}

#[tokio::test]
async fn verknuepfen_setzt_leitstellennummer_nur_wenn_leer() {
    let pool = pool().await;
    let von = benutzer(&pool, "fk").await;
    let einsatz_id = einsatz(&pool, von).await;
    sqlx::query("UPDATE einsatz SET leitstellen_nr = 'ALT' WHERE id = ?")
        .bind(einsatz_id)
        .execute(&pool)
        .await
        .unwrap();
    let id = uebernehmen(&pool, &alarm(Some("E1"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    {
        let mut conn = pool.acquire().await.unwrap();
        let v = offen_laden_tx(&mut conn, 1, id, JETZT).await.unwrap();
        // Ein Einsatz einer anderen Org ist unbekannt.
        let fehler = verknuepfen_tx(&mut conn, &v, 2, einsatz_id, von, JETZT)
            .await
            .unwrap_err();
        assert!(matches!(fehler, AppError::NotFound), "{fehler:?}");
        verknuepfen_tx(&mut conn, &v, 1, einsatz_id, von, JETZT)
            .await
            .unwrap();
    }
    let nr: Option<String> = sqlx::query_scalar("SELECT leitstellen_nr FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(nr.as_deref(), Some("ALT"));
    assert_eq!(
        lade(&pool, id, JETZT).await.state,
        VorschlagZustand::Verknuepft
    );
}

#[tokio::test]
async fn probealarm_ist_probe_ohne_rohdaten() {
    let pool = pool().await;
    let id = {
        let mut conn = pool.acquire().await.unwrap();
        probealarm_tx(&mut conn, &quelle(), JETZT).await.unwrap()
    };
    let v = lade(&pool, id, JETZT).await;
    assert!(v.is_test);
    assert_eq!(v.source.kind, QuelleArt::Probe);
    assert_eq!(v.stichwort.as_deref(), Some("Probealarm"));
    let meldungen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM alarmmeldung WHERE vorschlag_id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(meldungen, 0);
}

#[tokio::test]
async fn wiederholung_frueheren_inhalts_setzt_den_hinweis() {
    let pool = pool().await;
    let mut ids = Vec::new();
    for (hash, stichwort) in [("a", "TH 1"), ("b", "TH 2")] {
        let meldung_id: i64 = sqlx::query_scalar(
            "INSERT INTO alarmmeldung (org_id, zugang_id, external_id, inhalt_hash, rohdaten, \
             empfangen_at) VALUES (1, 'z1', 'E1', ?, '{}', ?) RETURNING id",
        )
        .bind(hash)
        .bind(JETZT)
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let bezug = Meldungsbezug {
            id: meldung_id,
            frueher_id: None,
        };
        uebernehmen_tx(
            &mut conn,
            &quelle(),
            &alarm(Some("E1"), stichwort),
            Some(bezug),
            JETZT,
        )
        .await
        .unwrap();
        ids.push(meldung_id);
    }
    let mut conn = pool.acquire().await.unwrap();
    // Die erste Meldung kommt noch einmal: der Vorschlag bekommt den Hinweis, einmal.
    let id = wiederholung_tx(&mut conn, ids[0], SPAETER).await.unwrap();
    assert!(id.is_some());
    assert_eq!(
        wiederholung_tx(&mut conn, ids[0], SPAETER).await.unwrap(),
        None
    );
    // Die letzte noch einmal ist keine Rückkehr.
    assert_eq!(
        wiederholung_tx(&mut conn, ids[1], SPAETER).await.unwrap(),
        None
    );
    drop(conn);
    assert!(lade(&pool, id.unwrap(), SPAETER).await.hint_earlier);
}

#[tokio::test]
async fn loeschlauf_nimmt_alte_offene_und_geschlossene() {
    let pool = pool().await;
    let alt = uebernehmen(&pool, &alarm(Some("ALT"), "TH 1"), "2026-12-10 10:00:00")
        .await
        .vorschlag_id
        .unwrap();
    let frisch = uebernehmen(&pool, &alarm(Some("NEU"), "TH 1"), JETZT)
        .await
        .vorschlag_id
        .unwrap();
    let geloescht = purge(&pool, JETZT).await.unwrap();
    assert_eq!(geloescht, 1);
    let mut conn = pool.acquire().await.unwrap();
    assert!(laden(&mut conn, 1, alt, JETZT).await.unwrap().is_none());
    assert!(laden(&mut conn, 1, frisch, JETZT).await.unwrap().is_some());
}

#[tokio::test]
async fn letzte_deutung_je_zugang() {
    let pool = pool().await;
    for (zugang, deutung) in [
        ("z1", "ohne_freigabe"),
        ("z1", "vorschlag"),
        ("z2", "ungedeutet"),
    ] {
        sqlx::query(
            "INSERT INTO alarmmeldung (org_id, zugang_id, inhalt_hash, rohdaten, empfangen_at, \
             deutung) VALUES (1, ?, 'h', '{}', ?, ?)",
        )
        .bind(zugang)
        .bind(JETZT)
        .bind(deutung)
        .execute(&pool)
        .await
        .unwrap();
    }
    let mut conn = pool.acquire().await.unwrap();
    let letzte = letzte_deutungen(&mut conn, 1).await.unwrap();
    assert_eq!(letzte["z1"].0, Some(Deutung::Vorschlag));
    assert_eq!(letzte["z2"].0, Some(Deutung::Ungedeutet));
    assert!(letzte_deutungen(&mut conn, 2).await.unwrap().is_empty());
}
