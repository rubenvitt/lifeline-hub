use super::repo::{self, Ergebnis};
use super::zustand::{naechster_versuch, AusgangFehler, QuelleArt, VersandZustand};
use super::NeuerVersand;
use crate::error::AppError;
use crate::externe_stelle::{ExterneStelle, ExterneStelleArt, ExterneStelleKanal, KanalArt};
use chrono::{Duration, TimeZone, Utc};
use sqlx::SqlitePool;

fn t0() -> chrono::DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 11, 24, 10, 0, 0).unwrap()
}

#[test]
fn backoff_30s_60s_120s_dann_5min_deckel() {
    let jetzt = t0();
    let erwartet = [30, 60, 120, 240, 300, 300];
    for (i, s) in erwartet.iter().enumerate() {
        assert_eq!(
            naechster_versuch(jetzt, i as i64 + 1, jetzt),
            Some(jetzt + Duration::seconds(*s)),
            "Versuch {}",
            i + 1
        );
    }
}

#[test]
fn abfrage_erst_nach_30s_dann_jede_minute_und_nach_zwei_stunden_nicht_mehr() {
    use super::zustand::{erste_abfrage, naechste_abfrage};
    let t0 = t0();
    assert_eq!(erste_abfrage(t0), t0 + Duration::seconds(30));
    assert_eq!(
        naechste_abfrage(t0, t0 + Duration::seconds(31)),
        Some(t0 + Duration::seconds(91))
    );
    assert_eq!(
        naechste_abfrage(t0, t0 + Duration::minutes(120)),
        Some(t0 + Duration::minutes(121))
    );
    assert_eq!(naechste_abfrage(t0, t0 + Duration::minutes(121)), None);
}

#[test]
fn nach_30_minuten_keine_wiederholung() {
    let jetzt = t0();
    let erster = jetzt - Duration::minutes(30) - Duration::seconds(1);
    assert_eq!(naechster_versuch(erster, 3, jetzt), None);
    let knapp = jetzt - Duration::minutes(30);
    assert!(naechster_versuch(knapp, 3, jetzt).is_some());
}

struct Welt {
    pool: SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    benutzer_id: i64,
    stelle: ExterneStelle,
    kanal: ExterneStelleKanal,
}

async fn welt() -> Welt {
    let pool = crate::db::test_pool().await;
    let org_id: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Org') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let benutzer_id: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (?, 'Erika Muster', 'erika', 'x') RETURNING id",
    )
    .bind(org_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Hochwasser') RETURNING id",
    )
    .bind(org_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let stelle = crate::externe_stelle::repo::create(
        &pool,
        org_id,
        crate::externe_stelle::repo::NeueStelle {
            bezeichnung: "ILS Nord",
            art: ExterneStelleArt::Leitstelle,
            rufnummer: None,
            funkrufname: None,
            zustaendig: false,
            fachrichtungen: Default::default(),
            ort: None,
        },
    )
    .await
    .unwrap();
    let kanal = crate::externe_stelle::kanal::create(
        &pool,
        org_id,
        stelle.id,
        KanalArt::Email,
        "lage@ils.example",
        None,
    )
    .await
    .unwrap();
    Welt {
        pool,
        org_id,
        einsatz_id,
        benutzer_id,
        stelle,
        kanal,
    }
}

impl Welt {
    fn neu<'a>(&'a self, client_id: &'a str) -> NeuerVersand<'a> {
        NeuerVersand {
            org_id: self.org_id,
            einsatz_id: self.einsatz_id,
            client_id,
            quelle: QuelleArt::Lagebericht,
            quelle_id: 7,
            kanal: &self.kanal,
            stelle: &self.stelle,
            betreff: "Lagebericht Nr. 1",
            inhalt: "Text",
            erstellt_von_id: self.benutzer_id,
            darstellung: crate::zeitdarstellung::Zeitdarstellung::DatumUhrzeit,
        }
    }

    async fn anlegen(&self, client_id: &str) -> super::Versand {
        let mut conn = self.pool.acquire().await.unwrap();
        repo::create_tx(&mut conn, &self.neu(client_id))
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn doppelte_client_id_liefert_denselben_versand() {
    let w = welt().await;
    let a = w.anlegen("c1").await;
    let b = w.anlegen("c1").await;
    assert_eq!(a.id, b.id);
    assert_eq!(a.state, VersandZustand::Wartet);
    assert_eq!(a.created_by_name.as_deref(), Some("Erika Muster"));
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ausgang")
        .fetch_one(&w.pool)
        .await
        .unwrap();
    assert_eq!(n, 1);
    let c = w.anlegen("c2").await;
    assert_ne!(a.id, c.id);
    let liste = repo::list_fuer_quelle(&w.pool, w.einsatz_id, QuelleArt::Lagebericht, 7)
        .await
        .unwrap();
    assert_eq!(liste.len(), 2);
    assert_eq!(
        repo::list_fuer_einsatz(&w.pool, w.einsatz_id)
            .await
            .unwrap()
            .len(),
        2
    );
}

/// LLH-2435: die aufgelöste Schreibweise steht am Versand; ein Altbestand ohne Wert (NULL) und
/// ein unlesbarer Wert folgen dem Einsatz.
#[tokio::test]
async fn schreibweise_steht_am_versand() {
    use crate::zeitdarstellung::Zeitdarstellung;
    let w = welt().await;
    let v = w.anlegen("c1").await;
    let mut conn = w.pool.acquire().await.unwrap();
    let zeile = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(zeile.zeitdarstellung.as_deref(), Some("datum_uhrzeit"));
    assert_eq!(zeile.darstellung(), Some(Zeitdarstellung::DatumUhrzeit));
    for alt in [None, Some("einsatz")] {
        sqlx::query("UPDATE ausgang SET zeitdarstellung = ? WHERE id = ?")
            .bind(alt)
            .bind(&v.id)
            .execute(&mut *conn)
            .await
            .unwrap();
        let zeile = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
        assert_eq!(zeile.darstellung(), None, "{alt:?}");
    }
}

#[tokio::test]
async fn retry_nur_aus_fehlgeschlagen() {
    let w = welt().await;
    let v = w.anlegen("c1").await;
    let jetzt = t0();
    let mut conn = w.pool.acquire().await.unwrap();
    let fehler = repo::retry_tx(&mut conn, w.einsatz_id, &v.id, jetzt)
        .await
        .unwrap_err();
    assert!(
        matches!(fehler, AppError::UnprocessableEntity(_)),
        "{fehler:?}"
    );

    assert!(repo::save_ergebnis_tx(
        &mut conn,
        &v.id,
        None,
        Ergebnis::Fehlgeschlagen {
            fehler: AusgangFehler::Abgelehnt,
            status: Some(550),
            anlagen_offen: None,
        },
    )
    .await
    .unwrap());
    let zeile = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(zeile.zustand, VersandZustand::Fehlgeschlagen);
    assert_eq!(zeile.fehler_status, Some(550));

    let neu = repo::retry_tx(&mut conn, w.einsatz_id, &v.id, jetzt)
        .await
        .unwrap();
    assert_eq!(neu.state, VersandZustand::Wartet);
    assert_eq!(neu.attempts, 0);
    assert!(neu.error.is_none());
    let zeile = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(
        zeile.erster_versuch_at.as_deref(),
        Some("2026-11-24 10:00:00")
    );
    assert_eq!(
        zeile.naechster_versuch_at.as_deref(),
        Some("2026-11-24 10:00:00")
    );

    // Fremder Einsatz: 404.
    let fremd = repo::retry_tx(&mut conn, w.einsatz_id + 99, &v.id, jetzt)
        .await
        .unwrap_err();
    assert!(matches!(fremd, AppError::NotFound));
}

#[tokio::test]
async fn unterbrochener_versuch_wird_ungewiss() {
    let w = welt().await;
    let a = w.anlegen("c1").await;
    let b = w.anlegen("c2").await;
    assert!(repo::mark_begonnen(&w.pool, &a.id, t0()).await.unwrap());
    assert_eq!(repo::recover_unterbrochene(&w.pool).await.unwrap(), 1);
    let mut conn = w.pool.acquire().await.unwrap();
    let za = repo::load(&mut conn, w.einsatz_id, &a.id).await.unwrap();
    assert_eq!(za.zustand, VersandZustand::Fehlgeschlagen);
    assert_eq!(za.fehler_art, Some(AusgangFehler::Ungewiss));
    assert!(za.versuch_begonnen_at.is_none());
    let zb = repo::load(&mut conn, w.einsatz_id, &b.id).await.unwrap();
    assert_eq!(zb.zustand, VersandZustand::Wartet);
    drop(conn);
    assert_eq!(repo::recover_unterbrochene(&w.pool).await.unwrap(), 0);
}

#[tokio::test]
async fn faellige_ohne_begonnene_in_reihenfolge() {
    let w = welt().await;
    let a = w.anlegen("c1").await;
    let b = w.anlegen("c2").await;
    let c = w.anlegen("c3").await;
    sqlx::query("UPDATE ausgang SET naechster_versuch_at = '2026-11-24 09:00:00' WHERE id = ?")
        .bind(&b.id)
        .execute(&w.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE ausgang SET naechster_versuch_at = '2026-11-24 11:00:00' WHERE id = ?")
        .bind(&c.id)
        .execute(&w.pool)
        .await
        .unwrap();
    // `a` ist beim Anlegen sofort fällig (jetzt); wir setzen es fest.
    sqlx::query("UPDATE ausgang SET naechster_versuch_at = '2026-11-24 09:30:00' WHERE id = ?")
        .bind(&a.id)
        .execute(&w.pool)
        .await
        .unwrap();
    let fl = repo::load_faellige(&w.pool, t0(), 10).await.unwrap();
    assert_eq!(
        fl.iter().map(|z| z.id.as_str()).collect::<Vec<_>>(),
        [b.id.as_str(), a.id.as_str()]
    );
    assert!(repo::mark_begonnen(&w.pool, &b.id, t0()).await.unwrap());
    let fl = repo::load_faellige(&w.pool, t0(), 10).await.unwrap();
    assert_eq!(fl.len(), 1);
    assert_eq!(
        repo::load_faellige(&w.pool, t0(), 0).await.unwrap().len(),
        0
    );
}

#[tokio::test]
async fn ergebnisse_schreiben_zustand_und_leeren_den_merker() {
    let w = welt().await;
    let v = w.anlegen("c1").await;
    assert!(repo::mark_begonnen(&w.pool, &v.id, t0()).await.unwrap());
    let mut conn = w.pool.acquire().await.unwrap();
    let z = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(z.versuche, 1);
    assert_eq!(z.erster_versuch_at.as_deref(), Some("2026-11-24 10:00:00"));

    let spaeter = t0() + Duration::seconds(30);
    let marke = crate::zeit::formatiere_utc(t0());
    assert!(repo::save_ergebnis_tx(
        &mut conn,
        &v.id,
        Some(&marke),
        Ergebnis::Wiederholen {
            naechster: spaeter,
            fehler: AusgangFehler::Voruebergehend,
            status: Some(451),
        },
    )
    .await
    .unwrap());
    let z = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(z.zustand, VersandZustand::Wartet);
    assert!(z.versuch_begonnen_at.is_none());
    assert_eq!(
        z.naechster_versuch_at.as_deref(),
        Some("2026-11-24 10:00:30")
    );
    assert_eq!(z.fehler_art, Some(AusgangFehler::Voruebergehend));

    assert!(repo::save_ergebnis_tx(
        &mut conn,
        &v.id,
        None,
        Ergebnis::Uebergeben {
            at: spaeter,
            anbieter_ref: None,
            ohne_pdf: false
        }
    )
    .await
    .unwrap());
    let z = repo::load(&mut conn, w.einsatz_id, &v.id).await.unwrap();
    assert_eq!(z.zustand, VersandZustand::Uebergeben);
    assert_eq!(z.uebergeben_at.as_deref(), Some("2026-11-24 10:00:30"));
    assert!(z.fehler_art.is_none() && z.naechster_versuch_at.is_none());
}

#[tokio::test]
async fn beanspruchen_gelingt_nur_einmal_und_ergebnis_nur_mit_der_marke() {
    let w = welt().await;
    let v = w.anlegen("c1").await;
    let marke = crate::zeit::formatiere_utc(t0());
    let uebergeben = Ergebnis::Uebergeben {
        at: t0(),
        anbieter_ref: None,
        ohne_pdf: false,
    };
    assert!(repo::mark_begonnen(&w.pool, &v.id, t0()).await.unwrap());
    // Ein zweiter Durchgang mit derselben Zeile bekommt sie nicht.
    let spaeter = t0() + Duration::seconds(1);
    assert!(!repo::mark_begonnen(&w.pool, &v.id, spaeter).await.unwrap());
    let mut conn = w.pool.acquire().await.unwrap();
    assert_eq!(
        repo::load(&mut conn, w.einsatz_id, &v.id)
            .await
            .unwrap()
            .versuche,
        1
    );
    // Ohne Marke oder mit fremder Marke ändert sich nichts.
    assert!(
        !repo::save_ergebnis_tx(&mut conn, &v.id, None, uebergeben.clone())
            .await
            .unwrap()
    );
    assert!(!repo::save_ergebnis_tx(
        &mut conn,
        &v.id,
        Some("2026-11-24 09:00:00"),
        uebergeben.clone()
    )
    .await
    .unwrap());
    assert!(
        repo::save_ergebnis_tx(&mut conn, &v.id, Some(&marke), uebergeben.clone())
            .await
            .unwrap()
    );
    // Abgeschlossen: weder ein zweites Ergebnis noch ein neuer Anspruch.
    assert!(
        !repo::save_ergebnis_tx(&mut conn, &v.id, Some(&marke), uebergeben.clone())
            .await
            .unwrap()
    );
    assert!(
        !repo::save_ergebnis_tx(&mut conn, &v.id, None, uebergeben.clone())
            .await
            .unwrap()
    );
    drop(conn);
    assert!(!repo::mark_begonnen(&w.pool, &v.id, spaeter).await.unwrap());
}

#[tokio::test]
async fn check_listen_entsprechen_den_enums() {
    let pool = crate::db::test_pool().await;
    let sql: String = sqlx::query_scalar("SELECT sql FROM sqlite_master WHERE name = 'ausgang'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let sql = sql.split_whitespace().collect::<Vec<_>>().join(" ");
    let liste = |spalte: &str| -> Vec<String> {
        let start = sql.find(&format!("{spalte} IN (")).expect(spalte) + spalte.len() + 5;
        let rest = &sql[start..];
        let mut l: Vec<String> = rest[..rest.find(')').unwrap()]
            .split(',')
            .map(|w| w.trim().trim_matches('\'').to_string())
            .collect();
        l.sort();
        l
    };
    let ist = |alle: Vec<&str>| {
        let mut v: Vec<String> = alle.into_iter().map(String::from).collect();
        v.sort();
        v
    };
    assert_eq!(
        liste("quelle_art"),
        ist(QuelleArt::ALLE.iter().map(|a| a.as_str()).collect())
    );
    assert_eq!(
        liste("zustand"),
        ist(VersandZustand::ALLE.iter().map(|a| a.as_str()).collect())
    );
    assert_eq!(
        liste("fehler_art"),
        ist(AusgangFehler::ALLE.iter().map(|a| a.as_str()).collect())
    );
    assert_eq!(
        liste("kanal"),
        ist(KanalArt::ALLE.iter().map(|a| a.as_str()).collect())
    );
}

async fn zweite_org(pool: &SqlitePool) -> i64 {
    sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Zweite Org') RETURNING id")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn threema_schluessel_wird_gemerkt_und_nie_ueberschrieben() {
    let w = welt().await;
    let (a, b) = ("ab".repeat(32), "cd".repeat(32));
    for k in [&a, &b] {
        let mut conn = w.pool.acquire().await.unwrap();
        repo::save_threema_schluessel_tx(&mut conn, w.org_id, "ECHOECHO", k, t0())
            .await
            .unwrap();
    }
    assert_eq!(
        repo::load_threema_schluessel(&w.pool, w.org_id, "ECHOECHO")
            .await
            .unwrap(),
        Some(a)
    );
}

#[tokio::test]
async fn threema_schluessel_sind_je_org_getrennt() {
    let w = welt().await;
    let andere = zweite_org(&w.pool).await;
    let mut conn = w.pool.acquire().await.unwrap();
    repo::save_threema_schluessel_tx(&mut conn, w.org_id, "ECHOECHO", &"ab".repeat(32), t0())
        .await
        .unwrap();
    drop(conn);
    assert_eq!(
        repo::load_threema_schluessel(&w.pool, andere, "ECHOECHO")
            .await
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn letzte_uebergabe_nimmt_den_juengsten_abgeschlossenen_versuch() {
    let w = welt().await;
    let letzte = |org_id, kanal| {
        let pool = w.pool.clone();
        async move {
            let mut conn = pool.acquire().await.unwrap();
            repo::load_letzte_uebergabe(&mut conn, org_id, kanal)
                .await
                .unwrap()
        }
    };
    // Ein Versand ohne Versuch zählt nicht.
    let a = w.anlegen("a").await;
    assert!(letzte(w.org_id, KanalArt::Email).await.is_none());

    let abschliessen = |id: String, at: chrono::DateTime<Utc>, ergebnis: Ergebnis| {
        let pool = w.pool.clone();
        async move {
            assert!(repo::mark_begonnen(&pool, &id, at).await.unwrap());
            let mut conn = pool.acquire().await.unwrap();
            let marke = crate::zeit::formatiere_utc(at);
            assert!(
                repo::save_ergebnis_tx(&mut conn, &id, Some(&marke), ergebnis)
                    .await
                    .unwrap()
            );
        }
    };
    abschliessen(
        a.id.clone(),
        t0(),
        Ergebnis::Uebergeben {
            at: t0(),
            anbieter_ref: None,
            ohne_pdf: false,
        },
    )
    .await;
    let b = w.anlegen("b").await;
    let t1 = t0() + Duration::minutes(1);
    abschliessen(
        b.id.clone(),
        t1,
        Ergebnis::Fehlgeschlagen {
            fehler: AusgangFehler::Abgelehnt,
            status: Some(550),
            anlagen_offen: None,
        },
    )
    .await;
    // Ein Versuch, der gerade läuft, hat noch kein Ergebnis.
    let c = w.anlegen("c").await;
    assert!(
        repo::mark_begonnen(&w.pool, &c.id, t0() + Duration::minutes(2))
            .await
            .unwrap()
    );

    let u = letzte(w.org_id, KanalArt::Email).await.unwrap();
    assert_eq!(u.at, crate::zeit::formatiere_utc(t1));
    assert_eq!(u.zustand, VersandZustand::Fehlgeschlagen);
    assert_eq!(u.fehler, Some(AusgangFehler::Abgelehnt));
    assert!(letzte(w.org_id, KanalArt::Fax).await.is_none());
    let andere = zweite_org(&w.pool).await;
    assert!(letzte(andere, KanalArt::Email).await.is_none());

    // „Erneut senden“ setzt die Versuche zurück: B zählt erst nach dem nächsten Versuch wieder.
    let mut conn = w.pool.acquire().await.unwrap();
    repo::retry_tx(&mut conn, w.einsatz_id, &b.id, t0() + Duration::minutes(3))
        .await
        .unwrap();
    drop(conn);
    let u = letzte(w.org_id, KanalArt::Email).await.unwrap();
    assert_eq!(u.zustand, VersandZustand::Uebergeben);
    assert_eq!(u.at, crate::zeit::formatiere_utc(t0()));

    // Ein Versand, der nach einem Versuch an einer Vorprüfung endet (hier: überholt), ging
    // zuletzt nicht über die Anbindung und verdrängt die Übergabe nicht.
    let d = w.anlegen("d").await;
    let t4 = t0() + Duration::minutes(4);
    assert!(repo::mark_begonnen(&w.pool, &d.id, t4).await.unwrap());
    let mut conn = w.pool.acquire().await.unwrap();
    let marke = crate::zeit::formatiere_utc(t4);
    let wiederholen = Ergebnis::Wiederholen {
        naechster: t4 + Duration::seconds(30),
        fehler: AusgangFehler::Voruebergehend,
        status: None,
    };
    assert!(
        repo::save_ergebnis_tx(&mut conn, &d.id, Some(&marke), wiederholen)
            .await
            .unwrap()
    );
    assert_eq!(
        repo::load_letzte_uebergabe(&mut conn, w.org_id, KanalArt::Email)
            .await
            .unwrap()
            .unwrap()
            .zustand,
        VersandZustand::Wartet
    );
    let ueberholt = Ergebnis::Fehlgeschlagen {
        fehler: AusgangFehler::Ueberholt,
        status: None,
        anlagen_offen: None,
    };
    assert!(repo::save_ergebnis_tx(&mut conn, &d.id, None, ueberholt)
        .await
        .unwrap());
    drop(conn);
    assert_eq!(
        letzte(w.org_id, KanalArt::Email).await.unwrap().zustand,
        VersandZustand::Uebergeben
    );
}

/// Ein Threema-Versand an `ECHOECHO` im Zustand `zustand`, dessen Teil 0 die Nachrichten-ID
/// `event_id` trägt (LLH-2159).
async fn threema_versand(w: &Welt, client_id: &str, zustand: &str, event_id: &str) -> String {
    let v = w.anlegen(client_id).await;
    sqlx::query(
        "UPDATE ausgang SET kanal = 'threema', adresse = 'ECHOECHO', zustand = ? WHERE id = ?",
    )
    .bind(zustand)
    .bind(&v.id)
    .execute(&w.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO ausgang_teil (versand_id, teil, event_id, gesendet_at) \
         VALUES (?, 0, ?, '2026-12-10T10:00:00Z')",
    )
    .bind(&v.id)
    .bind(event_id)
    .execute(&w.pool)
    .await
    .unwrap();
    v.id
}

async fn bestaetige(
    w: &Welt,
    org_id: i64,
    absender: &str,
    id: &str,
    gelesen: bool,
    at: chrono::DateTime<Utc>,
) -> Vec<i64> {
    let mut conn = w.pool.acquire().await.unwrap();
    repo::save_bestaetigung_tx(&mut conn, org_id, absender, &[id.to_string()], gelesen, at)
        .await
        .unwrap()
}

async fn versand(w: &Welt, id: &str) -> super::Versand {
    repo::list_fuer_einsatz(&w.pool, w.einsatz_id)
        .await
        .unwrap()
        .into_iter()
        .find(|v| v.id == id)
        .unwrap()
}

const ID: &str = "0a1b2c3d4e5f6071";

#[tokio::test]
async fn bestaetigung_setzt_uebergeben_auf_zugestellt() {
    let w = welt().await;
    let id = threema_versand(&w, "c1", "uebergeben", ID).await;
    assert_eq!(
        bestaetige(&w, w.org_id, "ECHOECHO", ID, false, t0()).await,
        vec![w.einsatz_id]
    );
    let v = versand(&w, &id).await;
    assert_eq!(v.state, VersandZustand::Zugestellt);
    assert!(v.delivered_at.is_some());
    assert_eq!(v.read_at, None);
}

#[tokio::test]
async fn gelesen_setzt_gelesen_at_und_zugestellt() {
    let w = welt().await;
    let id = threema_versand(&w, "c1", "uebergeben", ID).await;
    bestaetige(&w, w.org_id, "ECHOECHO", ID, true, t0()).await;
    let v = versand(&w, &id).await;
    assert_eq!(v.state, VersandZustand::Zugestellt);
    assert!(v.read_at.is_some());
}

#[tokio::test]
async fn empfangen_nach_gelesen_aendert_nichts() {
    let w = welt().await;
    let id = threema_versand(&w, "c1", "uebergeben", ID).await;
    bestaetige(&w, w.org_id, "ECHOECHO", ID, true, t0()).await;
    let vorher = versand(&w, &id).await;
    let spaeter = t0() + Duration::minutes(5);
    assert_eq!(
        bestaetige(&w, w.org_id, "ECHOECHO", ID, false, spaeter)
            .await
            .len(),
        1
    );
    assert_eq!(
        bestaetige(&w, w.org_id, "ECHOECHO", ID, true, spaeter)
            .await
            .len(),
        1
    );
    let nachher = versand(&w, &id).await;
    assert_eq!(nachher.delivered_at, vorher.delivered_at);
    assert_eq!(nachher.read_at, vorher.read_at);
}

#[tokio::test]
async fn fremder_absender_und_fremde_org_treffen_nichts() {
    let w = welt().await;
    let id = threema_versand(&w, "c1", "uebergeben", ID).await;
    assert!(bestaetige(&w, w.org_id, "ANDERE01", ID, false, t0())
        .await
        .is_empty());
    let andere = zweite_org(&w.pool).await;
    assert!(bestaetige(&w, andere, "ECHOECHO", ID, false, t0())
        .await
        .is_empty());
    assert!(
        bestaetige(&w, w.org_id, "ECHOECHO", "ffffffffffffffff", false, t0())
            .await
            .is_empty()
    );
    assert_eq!(versand(&w, &id).await.state, VersandZustand::Uebergeben);
}

#[tokio::test]
async fn wartet_und_fehlgeschlagen_bleiben() {
    let w = welt().await;
    let a = threema_versand(&w, "c1", "wartet", ID).await;
    let b = threema_versand(&w, "c2", "fehlgeschlagen", "1111111111111111").await;
    assert_eq!(
        bestaetige(&w, w.org_id, "ECHOECHO", ID, true, t0())
            .await
            .len(),
        1
    );
    bestaetige(&w, w.org_id, "ECHOECHO", "1111111111111111", true, t0()).await;
    for (id, z) in [
        (a, VersandZustand::Wartet),
        (b, VersandZustand::Fehlgeschlagen),
    ] {
        let v = versand(&w, &id).await;
        assert_eq!(v.state, z);
        assert_eq!(v.read_at, None);
    }
}

#[tokio::test]
async fn grossgeschriebene_event_id_wird_gefunden() {
    let w = welt().await;
    let id = threema_versand(&w, "c1", "uebergeben", "0A1B2C3D4E5F6071").await;
    bestaetige(&w, w.org_id, "ECHOECHO", ID, false, t0()).await;
    assert_eq!(versand(&w, &id).await.state, VersandZustand::Zugestellt);
}
