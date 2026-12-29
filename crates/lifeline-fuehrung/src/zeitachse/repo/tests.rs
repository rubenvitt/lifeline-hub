//! Repo-Tests der Kräfte-Zeitachse (LFH-552) — je Spec-Szenario der Schreibpfade.

use super::*;
use crate::error::AppError;
use sqlx::SqlitePool;

fn t(uhr: &str) -> String {
    format!("2026-09-30 {uhr}:00")
}

struct Welt {
    pool: SqlitePool,
    b: i64,
    e: i64,
    f1: i64,
    /// Drei Personen, Florian 1 zugeordnet.
    p: [i64; 3],
}

async fn welt() -> Welt {
    let pool = crate::db::test_pool().await;
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'Leitung', 'leit', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Hochwasser') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let f1 = einheit(&pool, e, "Florian 1").await;
    let mut p = [0; 3];
    for (i, name) in ["Anna", "Bert", "Cem"].iter().enumerate() {
        p[i] = person(&pool, e, name, Some(f1)).await;
    }
    Welt { pool, b, e, f1, p }
}

async fn einheit(pool: &SqlitePool, e: i64, name: &str) -> i64 {
    sqlx::query_scalar("INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id")
        .bind(e)
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn person(pool: &SqlitePool, e: i64, name: &str, einheit: Option<i64>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, einheit_id) VALUES (?, ?, ?) \
         RETURNING id",
    )
    .bind(e)
    .bind(name)
    .bind(einheit)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn schreibe(
    w: &Welt,
    kraft: Kraft,
    art: ZeitachseArt,
    uhr: &str,
    quelle: ZeitachseQuelle,
) -> Schreibergebnis {
    let mut conn = w.pool.acquire().await.unwrap();
    let z = t(uhr);
    schreibe_tx(
        &mut conn,
        w.e,
        w.b,
        kraft,
        Neu {
            art,
            zeitpunkt_at: &z,
            quelle,
            notiz: None,
        },
    )
    .await
    .unwrap()
    .0
}

/// `(art, zeitpunkt, quelle)` der nicht gestrichenen Ereignisse, nach Zeit.
async fn folge(w: &Welt, kraft: Kraft) -> Vec<(String, String, String)> {
    laden(&w.pool, w.e, kraft)
        .await
        .unwrap()
        .ereignisse
        .into_iter()
        .filter(|e| e.gestrichen_at.is_none())
        .map(|e| {
            (
                e.art.as_str().to_string(),
                e.zeitpunkt_at,
                e.quelle.as_str().to_string(),
            )
        })
        .collect()
}

fn ev(art: &str, uhr: &str, quelle: &str) -> (String, String, String) {
    (art.into(), t(uhr), quelle.into())
}

use ZeitachseArt::*;
use ZeitachseQuelle as Q;

// ── Schreiben ───────────────────────────────────────────────────────────────────────────────

/// Spec „Nachtrag reiht sich nach Zeit ein".
#[tokio::test]
async fn nachtrag_reiht_sich_nach_zeit_ein() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    schreibe(&w, p, Alarmierung, "06:10", Q::Status).await;
    let r = schreibe(&w, p, Eintreffen, "06:40", Q::Nachtrag).await;
    assert!(matches!(r, Schreibergebnis::Geschrieben(_)));
    assert_eq!(
        folge(&w, p).await,
        vec![
            ev("alarmierung", "06:10", "status"),
            ev("eintreffen", "06:40", "nachtrag")
        ]
    );
}

#[tokio::test]
async fn verstoss_wird_ausgelassen_und_schreibt_nichts() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    schreibe(&w, p, Eintreffen, "06:40", Q::Status).await;
    let r = schreibe(&w, p, Eintreffen, "06:50", Q::Nachtrag).await;
    assert!(matches!(
        r,
        Schreibergebnis::Ausgelassen(Verstoss::DoppeltesEintreffen { .. })
    ));
    assert_eq!(folge(&w, p).await.len(), 1);
}

#[tokio::test]
async fn fremde_kraft_ist_not_found() {
    let w = welt().await;
    let anderer: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Anderswo') RETURNING id",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let fremd = einheit(&w.pool, anderer, "Fremd").await;
    let mut conn = w.pool.acquire().await.unwrap();
    let z = t("06:40");
    let r = schreibe_tx(
        &mut conn,
        w.e,
        w.b,
        Kraft::Einheit(fremd),
        Neu {
            art: Eintreffen,
            zeitpunkt_at: &z,
            quelle: Q::Nachtrag,
            notiz: None,
        },
    )
    .await;
    assert!(matches!(r, Err(AppError::NotFound)));
}

// ── Fan-out ─────────────────────────────────────────────────────────────────────────────────

/// Spec „Einheit trifft ein".
#[tokio::test]
async fn fanout_einheit_trifft_ein() {
    let w = welt().await;
    let r = schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let Schreibergebnis::Geschrieben(ursprung) = r else {
        panic!("geschrieben erwartet")
    };
    for p in w.p {
        let z = laden(&w.pool, w.e, Kraft::Person(p)).await.unwrap();
        assert_eq!(z.ereignisse.len(), 1);
        let e = &z.ereignisse[0];
        assert_eq!(e.art, Eintreffen);
        assert_eq!(e.zeitpunkt_at, t("06:40"));
        assert_eq!(e.quelle, Q::Einheit);
        assert_eq!(e.ursprung_id, Some(ursprung));
        assert_eq!(e.ursprung_einheit_name.as_deref(), Some("Florian 1"));
    }
}

/// Spec „Person schon eingetroffen".
#[tokio::test]
async fn fanout_laesst_person_mit_eigenem_eintreffen_aus() {
    let w = welt().await;
    schreibe(&w, Kraft::Person(w.p[0]), Eintreffen, "06:30", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let z = t("06:40");
    let (_, beruehrt) = schreibe_tx(
        &mut conn,
        w.e,
        w.b,
        Kraft::Einheit(w.f1),
        Neu {
            art: Eintreffen,
            zeitpunkt_at: &z,
            quelle: Q::Status,
            notiz: None,
        },
    )
    .await
    .unwrap();
    drop(conn);
    assert_eq!(beruehrt.personen, vec![w.p[1], w.p[2]]);
    assert_eq!(
        folge(&w, Kraft::Person(w.p[0])).await,
        vec![ev("eintreffen", "06:30", "status")]
    );
    assert_eq!(
        folge(&w, Kraft::Person(w.p[1])).await,
        vec![ev("eintreffen", "06:40", "einheit")]
    );
}

/// Spec „Nachträglich zugeordnet".
#[tokio::test]
async fn fanout_vererbt_nicht_an_spaeter_zugeordnete() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let neu = person(&w.pool, w.e, "Dora", Some(w.f1)).await;
    assert!(folge(&w, Kraft::Person(neu)).await.is_empty());
}

// ── Streichung ──────────────────────────────────────────────────────────────────────────────

async fn streiche(w: &Welt, kraft: Kraft, id: i64, grund: &str) -> Result<Gestrichen, AppError> {
    let mut conn = w.pool.acquire().await.unwrap();
    streiche_tx(&mut conn, w.e, w.b, kraft, id, grund, false).await
}

/// Spec „Falsches Eintreffen streichen" und „Ereignis bleibt nach Streichung lesbar".
#[tokio::test]
async fn streichung_nimmt_die_fanout_kette_mit() {
    let w = welt().await;
    let Schreibergebnis::Geschrieben(id) =
        schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await
    else {
        panic!()
    };
    let g = streiche(&w, Kraft::Einheit(w.f1), id, "Zeit verwechselt")
        .await
        .unwrap();
    assert_eq!(g.art, Eintreffen);
    assert_eq!(g.beruehrt.personen.len(), 3);
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.ereignisse.len(), 1, "gestrichen bleibt lesbar");
    assert!(z.ereignisse[0].gestrichen_at.is_some());
    assert_eq!(z.ereignisse[0].gestrichen_von, Some(w.b));
    assert_eq!(
        z.ereignisse[0].streichgrund.as_deref(),
        Some("Zeit verwechselt")
    );
    assert!(z.perioden.is_empty());
    for p in w.p {
        assert!(folge(&w, Kraft::Person(p)).await.is_empty());
    }
}

/// Spec „Doppelt gestrichen".
#[tokio::test]
async fn doppelt_gestrichen_ist_422() {
    let w = welt().await;
    let Schreibergebnis::Geschrieben(id) =
        schreibe(&w, Kraft::Person(w.p[0]), Eintreffen, "06:40", Q::Nachtrag).await
    else {
        panic!()
    };
    streiche(&w, Kraft::Person(w.p[0]), id, "x").await.unwrap();
    let r = streiche(&w, Kraft::Person(w.p[0]), id, "x").await;
    assert!(matches!(r, Err(AppError::UnprocessableEntity(_))));
}

#[tokio::test]
async fn streichen_das_die_ordnung_bricht_ist_422() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    let Schreibergebnis::Geschrieben(id) = schreibe(&w, p, Eintreffen, "06:40", Q::Nachtrag).await
    else {
        panic!()
    };
    schreibe(&w, p, Entlassung, "14:40", Q::Nachtrag).await;
    let r = streiche(&w, p, id, "falsch").await;
    assert!(matches!(r, Err(AppError::UnprocessableEntity(_))));
    assert_eq!(folge(&w, p).await.len(), 2, "nichts gestrichen");
}

/// Eine betroffene Person, deren Folge ohne die Kopie bricht, sperrt die ganze Streichung.
#[tokio::test]
async fn streichen_prueft_jede_person_der_kette() {
    let w = welt().await;
    let Schreibergebnis::Geschrieben(id) =
        schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await
    else {
        panic!()
    };
    schreibe(&w, Kraft::Person(w.p[1]), Entlassung, "10:00", Q::Status).await;
    let r = streiche(&w, Kraft::Einheit(w.f1), id, "falsch").await;
    match r {
        Err(AppError::UnprocessableEntity(m)) => assert!(m.contains("Bert"), "{m}"),
        andere => panic!("422 erwartet, war {andere:?}"),
    }
    assert_eq!(folge(&w, Kraft::Einheit(w.f1)).await.len(), 1);
}

/// LLH-1459: die Kopie an einer inzwischen beendeten Person bleibt stehen, auch wenn ihre Folge
/// ohne sie bräche; die Personen im Einsatz verlieren ihre Kopie wie bisher.
#[tokio::test]
async fn streichung_laesst_die_kopie_an_der_beendeten_person_stehen() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:00", Q::Nachtrag).await;
    let Schreibergebnis::Geschrieben(id) =
        schreibe(&w, Kraft::Einheit(w.f1), Entlassung, "10:00", Q::Nachtrag).await
    else {
        panic!()
    };
    sqlx::query(
        "UPDATE einsatz_personal SET beendet_at = ?, beendet_als = 'entlassen', einheit_id = NULL \
         WHERE id = ?",
    )
    .bind(t("11:00"))
    .bind(w.p[0])
    .execute(&w.pool)
    .await
    .unwrap();
    let g = streiche(&w, Kraft::Einheit(w.f1), id, "noch vor Ort")
        .await
        .unwrap();
    assert_eq!(g.beruehrt.personen, vec![w.p[1], w.p[2]]);
    assert_eq!(
        folge(&w, Kraft::Person(w.p[0])).await,
        vec![
            ev("eintreffen", "06:00", "einheit"),
            ev("entlassung", "10:00", "einheit"),
        ]
    );
    let mut conn = w.pool.acquire().await.unwrap();
    assert!(
        !has_offene_periode_kraft_tx(&mut conn, Kraft::Person(w.p[0]))
            .await
            .unwrap()
    );
    assert!(
        has_offene_periode_kraft_tx(&mut conn, Kraft::Person(w.p[1]))
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn ereignis_einer_anderen_kraft_ist_not_found() {
    let w = welt().await;
    let Schreibergebnis::Geschrieben(id) =
        schreibe(&w, Kraft::Person(w.p[0]), Eintreffen, "06:40", Q::Nachtrag).await
    else {
        panic!()
    };
    let r = streiche(&w, Kraft::Person(w.p[1]), id, "x").await;
    assert!(matches!(r, Err(AppError::NotFound)));
}

#[tokio::test]
async fn ablosungsereignis_nur_ueber_ruecknahme() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    let id = laden(&w.pool, w.e, Kraft::Einheit(w.f1))
        .await
        .unwrap()
        .ereignisse
        .into_iter()
        .find(|e| e.art == Abloesung)
        .unwrap()
        .id;
    let r = streiche(&w, Kraft::Einheit(w.f1), id, "x").await;
    assert!(matches!(r, Err(AppError::UnprocessableEntity(_))));
}

// ── Periode nachtragen (LLH-1538) ───────────────────────────────────────────────────────────

fn neue_periode(a: Option<&str>, e: Option<&str>, ende: &str) -> perioden::NeuePeriode {
    perioden::NeuePeriode {
        alarmierung_at: a.map(t),
        eintreffen_at: e.map(t),
        entlassung_at: t(ende),
    }
}

/// D2/D3: Die Periode vor der laufenden passt an der Einheit und bei Anna und Bert; Cem trägt im
/// Zeitraum schon eine Periode und bekommt keine Kopie, auch keine halbe.
#[tokio::test]
async fn periode_nachtragen_mit_fan_out_ganz_oder_gar_nicht() {
    let w = welt().await;
    let f1 = Kraft::Einheit(w.f1);
    let cem = Kraft::Person(w.p[2]);
    schreibe(&w, cem, Eintreffen, "08:00", Q::Nachtrag).await;
    schreibe(&w, cem, Entlassung, "09:00", Q::Nachtrag).await;
    schreibe(&w, f1, Alarmierung, "22:00", Q::Status).await;

    let mut conn = w.pool.acquire().await.unwrap();
    let r = trage_periode_nach_tx(
        &mut conn,
        w.e,
        w.b,
        f1,
        &neue_periode(Some("06:10"), Some("06:40"), "14:00"),
        Some("Funkprotokoll"),
    )
    .await
    .unwrap();
    drop(conn);
    assert_eq!(r.ids.len(), 3);
    assert_eq!(r.beruehrt.personen, vec![w.p[0], w.p[1]]);
    assert_eq!(
        folge(&w, f1).await,
        vec![
            ev("alarmierung", "06:10", "nachtrag"),
            ev("eintreffen", "06:40", "nachtrag"),
            ev("entlassung", "14:00", "nachtrag"),
            ev("alarmierung", "22:00", "status"),
        ]
    );
    let z = laden(&w.pool, w.e, f1).await.unwrap();
    let notizen: Vec<Option<&str>> = z.ereignisse[..3]
        .iter()
        .map(|e| e.notiz.as_deref())
        .collect();
    assert_eq!(
        notizen,
        [Some("Funkprotokoll"), None, None],
        "Notiz am Beginn"
    );
    let anna = laden(&w.pool, w.e, Kraft::Person(w.p[0])).await.unwrap();
    let kopien: Vec<(ZeitachseArt, Option<i64>)> = anna
        .ereignisse
        .iter()
        .filter(|e| e.zeitpunkt_at <= t("14:00"))
        .map(|e| (e.art, e.ursprung_id))
        .collect();
    assert_eq!(
        kopien,
        vec![
            (Alarmierung, Some(r.ids[0])),
            (Eintreffen, Some(r.ids[1])),
            (Entlassung, Some(r.ids[2])),
        ]
    );
    assert_eq!(
        folge(&w, cem).await,
        vec![
            ev("eintreffen", "08:00", "nachtrag"),
            ev("entlassung", "09:00", "nachtrag"),
            ev("alarmierung", "22:00", "einheit"),
        ]
    );
}

/// D2: Ein Ergebnis, in dem die Ereignisse keine eigene Periode bilden, gibt 422 und schreibt
/// nichts, auch an keiner Person. Der Text nennt den Beginn im Zeitstil des Einsatzes (LLH-1541,
/// LLH-1578): 10:00 UTC ist in Tokio 19:00.
#[tokio::test]
async fn periode_nachtragen_ueberschneidung_schreibt_nichts() {
    let w = welt().await;
    zeitstil_setzen(
        &w,
        ("America/New_York", "taktisch"),
        ("Asia/Tokyo", "datum_uhrzeit"),
    )
    .await;
    let f1 = Kraft::Einheit(w.f1);
    schreibe(&w, f1, Eintreffen, "11:00", Q::Status).await;
    let vorher = folge(&w, Kraft::Person(w.p[0])).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = trage_periode_nach_tx(
        &mut conn,
        w.e,
        w.b,
        f1,
        &neue_periode(Some("10:00"), None, "12:00"),
        None,
    )
    .await;
    drop(conn);
    match r {
        Err(AppError::UnprocessableEntity(m)) => assert_eq!(
            m,
            "Die Periode ab 30.09.26 19:00 überschneidet eine bestehende Einsatzperiode"
        ),
        andere => panic!("422 erwartet, war {andere:?}"),
    }
    assert_eq!(
        folge(&w, f1).await,
        vec![ev("eintreffen", "11:00", "status")]
    );
    assert_eq!(folge(&w, Kraft::Person(w.p[0])).await, vorher);
}

/// D5: ein ETB-Eintrag mit allen Zeitpunkten, an einer entlassenen Person mit Vermerk.
#[test]
fn etb_text_der_nachgetragenen_periode() {
    let tz = crate::zeitdarstellung::Zeitstil::new(
        chrono_tz::Europe::Berlin,
        crate::zeitdarstellung::Zeitdarstellung::Taktisch,
    );
    let voll = neue_periode(Some("04:10"), Some("04:40"), "12:00");
    assert_eq!(
        etb_text_periode(Kraft::Einheit(1), "Florian 1", &voll, tz, false),
        "Zeitachse: Einheit «Florian 1» Einsatzperiode nachgetragen: alarmiert 300610sep26, eingetroffen 300640sep26, entlassen 301400sep26"
    );
    let kurz = neue_periode(None, Some("04:40"), "12:00");
    assert_eq!(
        etb_text_periode(Kraft::Person(1), "Anna", &kurz, tz, true),
        "Zeitachse: Person «Anna» Einsatzperiode nachgetragen: eingetroffen 300640sep26, entlassen 301400sep26 (berichtigt nach Entlassung)"
    );
}

// ── Berichtigung (LLH-1455) ─────────────────────────────────────────────────────────────────

async fn berichtige(
    w: &Welt,
    kraft: Kraft,
    id: i64,
    uhr: &str,
    grund: &str,
) -> Result<Berichtigt, AppError> {
    let mut conn = w.pool.acquire().await.unwrap();
    berichtige_tx(&mut conn, w.e, w.b, kraft, id, &t(uhr), grund).await
}

fn id_von(r: Schreibergebnis) -> i64 {
    match r {
        Schreibergebnis::Geschrieben(id) => id,
        Schreibergebnis::Ausgelassen(v) => panic!("ausgelassen: {v:?}"),
    }
}

/// Spec „Eintreffen als Anker berichtigen": Streichen allein bräche die Ordnung, Nachtragen allein
/// verdoppelte; die Berichtigung prüft nur das Ergebnis.
#[tokio::test]
async fn berichtigung_verschiebt_das_eintreffen_als_anker() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    let id = id_von(schreibe(&w, p, Eintreffen, "06:40", Q::Status).await);
    schreibe(&w, p, Entlassung, "14:00", Q::Nachtrag).await;
    assert!(
        streiche(&w, p, id, "x").await.is_err(),
        "Streichen allein bricht"
    );

    let b = berichtige(&w, p, id, "06:30", "Zeit verwechselt")
        .await
        .unwrap();
    assert_eq!(b.art, Eintreffen);
    assert_eq!(b.alt_at, t("06:40"));
    assert_ne!(b.id, id);
    assert_eq!(
        folge(&w, p).await,
        vec![
            ev("eintreffen", "06:30", "nachtrag"),
            ev("entlassung", "14:00", "nachtrag")
        ]
    );
    let z = laden(&w.pool, w.e, p).await.unwrap();
    let alt = z.ereignisse.iter().find(|e| e.id == id).unwrap();
    assert_eq!(alt.streichgrund.as_deref(), Some("Zeit verwechselt"));
    assert_eq!(z.perioden.len(), 1);
    assert_eq!(z.perioden[0].beginn_at, t("06:30"));
}

#[tokio::test]
async fn berichtigung_verschiebt_die_abschliessende_entlassung_und_behaelt_die_notiz() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    schreibe(&w, p, Eintreffen, "06:40", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let z = t("14:00");
    let (r, _) = schreibe_tx(
        &mut conn,
        w.e,
        w.b,
        p,
        Neu {
            art: Entlassung,
            zeitpunkt_at: &z,
            quelle: Q::Nachtrag,
            notiz: Some("per Funk"),
        },
    )
    .await
    .unwrap();
    drop(conn);
    let id = id_von(r);
    berichtige(&w, p, id, "13:30", "zu spät gemeldet")
        .await
        .unwrap();
    let z = laden(&w.pool, w.e, p).await.unwrap();
    assert_eq!(z.perioden[0].ende_at.as_deref(), Some(t("13:30").as_str()));
    let neu = z
        .ereignisse
        .iter()
        .find(|e| e.gestrichen_at.is_none() && e.art == Entlassung)
        .unwrap();
    assert_eq!(neu.notiz.as_deref(), Some("per Funk"));
}

/// Spec „Ergebnis verletzt die Regeln": 422, nichts gestrichen, nichts geschrieben.
#[tokio::test]
async fn berichtigung_mit_regelverstoss_ist_422_und_schreibt_nichts() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    let id = id_von(schreibe(&w, p, Alarmierung, "06:10", Q::Status).await);
    schreibe(&w, p, Eintreffen, "06:40", Q::Status).await;
    let r = berichtige(&w, p, id, "07:00", "x").await;
    assert!(matches!(r, Err(AppError::UnprocessableEntity(_))), "{r:?}");
    let z = laden(&w.pool, w.e, p).await.unwrap();
    assert_eq!(z.ereignisse.len(), 2);
    assert!(z.ereignisse.iter().all(|e| e.gestrichen_at.is_none()));
}

#[tokio::test]
async fn berichtigung_unveraendert_gestrichen_vollzug_und_fremd() {
    let w = welt().await;
    let p = Kraft::Person(w.p[0]);
    let id = id_von(schreibe(&w, p, Eintreffen, "06:40", Q::Nachtrag).await);
    assert!(matches!(
        berichtige(&w, p, id, "06:40", "x").await,
        Err(AppError::UnprocessableEntity(_))
    ));
    assert!(matches!(
        berichtige(&w, Kraft::Person(w.p[1]), id, "06:30", "x").await,
        Err(AppError::NotFound)
    ));
    streiche(&w, p, id, "x").await.unwrap();
    assert!(matches!(
        berichtige(&w, p, id, "06:30", "x").await,
        Err(AppError::UnprocessableEntity(_))
    ));

    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "07:00", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    let abl = laden(&w.pool, w.e, Kraft::Einheit(w.f1))
        .await
        .unwrap()
        .ereignisse
        .into_iter()
        .find(|e| e.art == Abloesung)
        .unwrap()
        .id;
    assert!(matches!(
        berichtige(&w, Kraft::Einheit(w.f1), abl, "14:30", "x").await,
        Err(AppError::UnprocessableEntity(_))
    ));
}

/// Spec „Kopien der Personen folgen": die Personen mit Kopie bekommen die berichtigte, eine
/// später zugeordnete keine.
#[tokio::test]
async fn berichtigung_an_der_einheit_folgt_den_kopien() {
    let w = welt().await;
    let id = id_von(schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await);
    let spaet = person(&w.pool, w.e, "Dora", Some(w.f1)).await;
    // Bert wechselt danach die Einheit: seine Zeit bleibt die der Einheit.
    let f2 = einheit(&w.pool, w.e, "Florian 2").await;
    sqlx::query("UPDATE einsatz_personal SET einheit_id = ? WHERE id = ?")
        .bind(f2)
        .bind(w.p[1])
        .execute(&w.pool)
        .await
        .unwrap();

    let b = berichtige(&w, Kraft::Einheit(w.f1), id, "06:30", "Zeit verwechselt")
        .await
        .unwrap();
    assert_eq!(b.beruehrt.personen, w.p.to_vec());
    for p in w.p {
        assert_eq!(
            folge(&w, Kraft::Person(p)).await,
            vec![ev("eintreffen", "06:30", "einheit")]
        );
    }
    assert!(folge(&w, Kraft::Person(spaet)).await.is_empty());
    let kopie = laden(&w.pool, w.e, Kraft::Person(w.p[0]))
        .await
        .unwrap()
        .ereignisse
        .into_iter()
        .find(|e| e.gestrichen_at.is_none())
        .unwrap();
    assert_eq!(kopie.ursprung_id, Some(b.id));
}

/// Spec „Person verlöre ihre Ordnung": alles oder nichts, mit Namen.
#[tokio::test]
async fn berichtigung_prueft_jede_person_der_kette() {
    let w = welt().await;
    let id = id_von(schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await);
    schreibe(&w, Kraft::Person(w.p[1]), Entlassung, "06:50", Q::Status).await;
    let r = berichtige(&w, Kraft::Einheit(w.f1), id, "07:00", "x").await;
    match r {
        Err(AppError::UnprocessableEntity(m)) => assert!(m.contains("Bert"), "{m}"),
        andere => panic!("422 erwartet, war {andere:?}"),
    }
    assert_eq!(
        folge(&w, Kraft::Einheit(w.f1)).await,
        vec![ev("eintreffen", "06:40", "status")]
    );
    assert_eq!(folge(&w, Kraft::Person(w.p[0])).await.len(), 1);
}

/// Die Kopie an einer inzwischen entlassenen Person der Kette bleibt stehen, wie bei der
/// Streichung (LLH-1459): ihre Periode bleibt geschlossen, die Personen im Einsatz folgen.
#[tokio::test]
async fn berichtigung_laesst_die_kopie_an_der_entlassenen_person_stehen() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Alarmierung, "06:10", Q::Status).await;
    let ein = id_von(schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await);
    schreibe(&w, Kraft::Person(w.p[2]), Entlassung, "10:00", Q::Status).await;
    sqlx::query(
        "UPDATE einsatz_personal SET beendet_at = '2026-09-30 10:00:00', beendet_als = 'entlassen' \
         WHERE id = ?",
    )
    .bind(w.p[2])
    .execute(&w.pool)
    .await
    .unwrap();
    // Bei Cem stünde das Eintreffen 10:30 nach seiner Entlassung und öffnete eine Periode.
    let b = berichtige(&w, Kraft::Einheit(w.f1), ein, "10:30", "x")
        .await
        .unwrap();
    assert_eq!(b.beruehrt.personen, vec![w.p[0], w.p[1]]);
    assert_eq!(
        folge(&w, Kraft::Person(w.p[2])).await,
        vec![
            ev("alarmierung", "06:10", "einheit"),
            ev("eintreffen", "06:40", "einheit"),
            ev("entlassung", "10:00", "status"),
        ]
    );
    assert_eq!(
        folge(&w, Kraft::Person(w.p[0])).await,
        vec![
            ev("alarmierung", "06:10", "einheit"),
            ev("eintreffen", "10:30", "einheit"),
        ]
    );
    let mut conn = w.pool.acquire().await.unwrap();
    assert!(
        !has_offene_periode_kraft_tx(&mut conn, Kraft::Person(w.p[2]))
            .await
            .unwrap()
    );
}

// ── Aus Statuswechseln ──────────────────────────────────────────────────────────────────────

async fn pstatus(pool: &SqlitePool, label: &str, marke: Option<&str>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO personal_status (org_id, label, kategorie, zeitachse_marke) \
         VALUES (1, ?, 'gebunden', ?) RETURNING id",
    )
    .bind(label)
    .bind(marke)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn fstatus(pool: &SqlitePool, label: &str, marke: Option<&str>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie, zeitachse_marke) \
         VALUES (1, ?, 'gebunden', ?) RETURNING id",
    )
    .bind(label)
    .bind(marke)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn fahrzeug(pool: &SqlitePool, e: i64, name: &str, einheit: Option<i64>) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname, einheit_id) \
         VALUES (?, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(name)
    .bind(einheit)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn setze_fz(pool: &SqlitePool, ef: i64, status: i64) {
    sqlx::query("UPDATE einsatz_fahrzeug SET status_id = ? WHERE id = ?")
        .bind(status)
        .bind(ef)
        .execute(pool)
        .await
        .unwrap();
}

/// Spec „Person wird alarmiert" und „Status ohne Marke".
#[tokio::test]
async fn personalstatus_mit_und_ohne_marke() {
    let w = welt().await;
    let alarmiert = pstatus(&w.pool, "alarmiert*", Some("alarmierung")).await;
    let pause = pstatus(&w.pool, "Pause*", None).await;
    let mut conn = w.pool.acquire().await.unwrap();
    assert!(
        aus_personalstatus_tx(&mut conn, w.e, w.b, w.p[0], alarmiert, &t("06:10"))
            .await
            .unwrap()
    );
    assert!(
        !aus_personalstatus_tx(&mut conn, w.e, w.b, w.p[0], pause, &t("08:00"))
            .await
            .unwrap()
    );
    drop(conn);
    assert_eq!(
        folge(&w, Kraft::Person(w.p[0])).await,
        vec![ev("alarmierung", "06:10", "status")]
    );
}

/// Spec „Unpassendes Ereignis bricht den Status nicht".
#[tokio::test]
async fn personalstatus_zurueck_auf_alarmiert_wird_ausgelassen() {
    let w = welt().await;
    let alarmiert = pstatus(&w.pool, "alarmiert*", Some("alarmierung")).await;
    let im_einsatz = pstatus(&w.pool, "im Einsatz*", Some("eintreffen")).await;
    let mut conn = w.pool.acquire().await.unwrap();
    for (s, uhr) in [
        (alarmiert, "06:10"),
        (im_einsatz, "06:40"),
        (alarmiert, "07:00"),
    ] {
        aus_personalstatus_tx(&mut conn, w.e, w.b, w.p[0], s, &t(uhr))
            .await
            .unwrap();
    }
    drop(conn);
    assert_eq!(folge(&w, Kraft::Person(w.p[0])).await.len(), 2);
}

/// Spec „Erstes Fahrzeug trifft ein".
#[tokio::test]
async fn erstes_fahrzeug_zaehlt() {
    let w = welt().await;
    let am_ort = fstatus(&w.pool, "am Einsatzort", Some("eintreffen")).await;
    let a = fahrzeug(&w.pool, w.e, "HLF", Some(w.f1)).await;
    let b = fahrzeug(&w.pool, w.e, "MTW", Some(w.f1)).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let erst = aus_fahrzeugstatus_tx(&mut conn, w.e, w.b, a, am_ort, &t("06:40"))
        .await
        .unwrap();
    assert!(erst.is_some());
    let zweit = aus_fahrzeugstatus_tx(&mut conn, w.e, w.b, b, am_ort, &t("06:55"))
        .await
        .unwrap();
    assert!(zweit.is_none());
    drop(conn);
    assert_eq!(
        folge(&w, Kraft::Einheit(w.f1)).await,
        vec![ev("eintreffen", "06:40", "status")]
    );
}

/// Spec „Entlassung erst mit dem letzten Fahrzeug".
#[tokio::test]
async fn entlassung_erst_mit_dem_letzten_fahrzeug() {
    let w = welt().await;
    let am_ort = fstatus(&w.pool, "am Einsatzort", Some("eintreffen")).await;
    let heim = fstatus(&w.pool, "auf Wache", Some("entlassung")).await;
    let a = fahrzeug(&w.pool, w.e, "HLF", Some(w.f1)).await;
    let b = fahrzeug(&w.pool, w.e, "MTW", Some(w.f1)).await;
    setze_fz(&w.pool, a, am_ort).await;
    setze_fz(&w.pool, b, am_ort).await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;

    setze_fz(&w.pool, a, heim).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = aus_fahrzeugstatus_tx(&mut conn, w.e, w.b, a, heim, &t("14:00"))
        .await
        .unwrap();
    assert!(r.is_none(), "erstes Fahrzeug entlässt nicht");
    drop(conn);
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.perioden[0].ende_at, None);

    setze_fz(&w.pool, b, heim).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = aus_fahrzeugstatus_tx(&mut conn, w.e, w.b, b, heim, &t("14:30"))
        .await
        .unwrap();
    assert!(r.is_some());
    drop(conn);
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.perioden[0].ende_at.as_deref(), Some(t("14:30").as_str()));
    assert_eq!(z.perioden[0].ende_art, Some(Entlassung));
}

#[tokio::test]
async fn fahrzeug_ohne_einheit_schreibt_nichts() {
    let w = welt().await;
    let am_ort = fstatus(&w.pool, "am Einsatzort", Some("eintreffen")).await;
    let solo = fahrzeug(&w.pool, w.e, "ELW", None).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = aus_fahrzeugstatus_tx(&mut conn, w.e, w.b, solo, am_ort, &t("06:40"))
        .await
        .unwrap();
    assert!(r.is_none());
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_kraft_zeitachse")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn handstatus_wirkt_an_der_einheit_mit_fanout() {
    let w = welt().await;
    let alarm = fstatus(&w.pool, "alarmiert", Some("alarmierung")).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = aus_einheit_handstatus_tx(&mut conn, w.e, w.b, w.f1, alarm, &t("06:10"))
        .await
        .unwrap();
    drop(conn);
    let (einheit, _, beruehrt) = r.unwrap();
    assert_eq!(einheit, w.f1);
    assert_eq!(beruehrt.personen.len(), 3);
    assert_eq!(
        folge(&w, Kraft::Person(w.p[2])).await,
        vec![ev("alarmierung", "06:10", "einheit")]
    );
}

// ── Ablösung ────────────────────────────────────────────────────────────────────────────────

/// Review LFH-552: die Fan-out-Kopie der Ablösung an einer Person trägt `quelle = einheit`; auch
/// sie lässt sich nur über die Rücknahme streichen, sonst öffnete sich die Periode der Person,
/// während die Einheit abgelöst bleibt.
#[tokio::test]
async fn ablosungskopie_an_der_person_nur_ueber_ruecknahme() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    let kopie = laden(&w.pool, w.e, Kraft::Person(w.p[0]))
        .await
        .unwrap()
        .ereignisse
        .into_iter()
        .find(|e| e.art == Abloesung)
        .unwrap();
    assert_eq!(kopie.quelle, Q::Einheit);
    let r = streiche(&w, Kraft::Person(w.p[0]), kopie.id, "x").await;
    assert!(matches!(r, Err(AppError::UnprocessableEntity(_))), "{r:?}");
}

/// Spec `kraefte-zeitachse` „Rücknahme bricht eine spätere Folge": wurde eine Person nach dem
/// Vollzug neu alarmiert, lässt die Rücknahme ihre Folge nicht zerbrechen — 422 mit Namen,
/// nichts gestrichen.
#[tokio::test]
async fn ruecknahme_die_eine_spaetere_folge_braeche_ist_422() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    schreibe(&w, Kraft::Person(w.p[0]), Alarmierung, "15:00", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    let r = abloesung_zurueckgenommen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40")).await;
    drop(conn);
    match r {
        Err(AppError::UnprocessableEntity(m)) => assert!(m.contains("Anna"), "{m}"),
        andere => panic!("422 erwartet, war {andere:?}"),
    }
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.perioden[0].ende_art, Some(Abloesung), "nichts gestrichen");
}

#[tokio::test]
async fn vollzug_und_ruecknahme() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let mut conn = w.pool.acquire().await.unwrap();
    assert_eq!(
        offenes_eintreffen_tx(&mut conn, w.f1).await.unwrap(),
        Some(t("06:40"))
    );
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    assert_eq!(offenes_eintreffen_tx(&mut conn, w.f1).await.unwrap(), None);
    drop(conn);
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.perioden[0].ende_art, Some(Abloesung));
    assert_eq!(
        folge(&w, Kraft::Person(w.p[0])).await[1],
        ev("abloesung", "14:40", "einheit")
    );

    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_zurueckgenommen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    let z = laden(&w.pool, w.e, Kraft::Einheit(w.f1)).await.unwrap();
    assert_eq!(z.perioden[0].ende_at, None, "Periode wieder offen");
    let gestrichen = z.ereignisse.iter().find(|e| e.art == Abloesung).unwrap();
    assert_eq!(
        gestrichen.streichgrund.as_deref(),
        Some(GRUND_ABLOESUNG_ZURUECK)
    );
    assert_eq!(folge(&w, Kraft::Person(w.p[0])).await.len(), 1);
}

#[tokio::test]
async fn vollzug_ohne_periode_schreibt_nichts() {
    let w = welt().await;
    let mut conn = w.pool.acquire().await.unwrap();
    abloesung_vollzogen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    abloesung_zurueckgenommen_tx(&mut conn, w.e, w.b, w.f1, &t("14:40"))
        .await
        .unwrap();
    drop(conn);
    assert!(folge(&w, Kraft::Einheit(w.f1)).await.is_empty());
}

// ── Lesen ───────────────────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn listen_je_kraft_nur_mit_ereignissen() {
    let w = welt().await;
    let f2 = einheit(&w.pool, w.e, "Florian 2").await;
    schreibe(&w, Kraft::Einheit(w.f1), Alarmierung, "06:10", Q::Status).await;
    let e = perioden_einheiten(&w.pool, w.e).await.unwrap();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].einheit_id, w.f1);
    assert!(e.iter().all(|x| x.einheit_id != f2));
    let p = perioden_personal(&w.pool, w.e).await.unwrap();
    assert_eq!(p.len(), 3, "Fan-out");
    assert_eq!(p[0].perioden[0].anker, Alarmierung);
}

#[test]
fn etb_texte_in_der_org_zone_und_voller_dtg() {
    let tz = crate::zeitdarstellung::Zeitstil::new(
        chrono_tz::Europe::Berlin,
        crate::zeitdarstellung::Zeitdarstellung::Taktisch,
    );
    // 04:40 UTC = 06:40 MESZ
    let s = etb_text_nachtrag(
        Kraft::Einheit(1),
        "Florian 1",
        Eintreffen,
        "2026-09-30 04:40:00",
        tz,
        false,
    );
    assert_eq!(
        s,
        "Zeitachse: Einheit «Florian 1» eingetroffen 300640sep26 (nachgetragen)"
    );
    let s = etb_text_streichung(
        Kraft::Person(1),
        "Anna",
        Alarmierung,
        "2026-09-30 04:10:00",
        "Zeit verwechselt",
        tz,
        false,
    );
    assert_eq!(
        s,
        "Zeitachse: Person «Anna» alarmiert 300610sep26 gestrichen — Grund: Zeit verwechselt"
    );
}

/// LLH-1263, design.md D4: an einer entlassenen Person nennt der Text, warum an einer beendeten
/// Kraft geschrieben wurde.
#[test]
fn etb_texte_vermerken_die_berichtigung_nach_entlassung() {
    let tz = crate::zeitdarstellung::Zeitstil::new(
        chrono_tz::Europe::Berlin,
        crate::zeitdarstellung::Zeitdarstellung::Taktisch,
    );
    let s = etb_text_nachtrag(
        Kraft::Person(1),
        "Anna",
        Eintreffen,
        "2026-09-30 04:30:00",
        tz,
        true,
    );
    assert_eq!(
        s,
        "Zeitachse: Person «Anna» eingetroffen 300630sep26 (nachgetragen, berichtigt nach Entlassung)"
    );
    let s = etb_text_streichung(
        Kraft::Person(1),
        "Anna",
        Eintreffen,
        "2026-09-30 04:40:00",
        "Zeit verwechselt",
        tz,
        true,
    );
    assert_eq!(
        s,
        "Zeitachse: Person «Anna» eingetroffen 300640sep26 gestrichen (berichtigt nach Entlassung) — Grund: Zeit verwechselt"
    );
}

/// LLH-1455, design.md D6: ein Eintrag mit altem und neuem Zeitpunkt.
#[test]
fn etb_text_der_berichtigung() {
    let tz = crate::zeitdarstellung::Zeitstil::new(
        chrono_tz::Europe::Berlin,
        crate::zeitdarstellung::Zeitdarstellung::Taktisch,
    );
    let s = etb_text_berichtigung(
        Kraft::Einheit(1),
        "Florian 1",
        Eintreffen,
        "2026-09-30 04:40:00",
        "2026-09-30 04:30:00",
        "Zeit verwechselt",
        tz,
        false,
    );
    assert_eq!(
        s,
        "Zeitachse: Einheit «Florian 1» eingetroffen berichtigt von 300640sep26 auf 300630sep26 — Grund: Zeit verwechselt"
    );
    let s = etb_text_berichtigung(
        Kraft::Person(1),
        "Anna",
        Entlassung,
        "2026-09-30 12:00:00",
        "2026-09-30 11:30:00",
        "zu spät gemeldet",
        tz,
        true,
    );
    assert_eq!(
        s,
        "Zeitachse: Person «Anna» entlassen berichtigt von 301400sep26 auf 301330sep26 (nach Entlassung) — Grund: zu spät gemeldet"
    );
}

// ── Append-only (Task 2.4) ──────────────────────────────────────────────────────────────────

/// Außer der Streichung schreibt das Repo kein UPDATE und kein DELETE. Die Streichung setzt
/// genau die Streich-Spalten und nur an einem noch nicht gestrichenen Ereignis.
#[test]
fn repo_ist_append_only() {
    let quelle = include_str!("../repo.rs");
    // Nur Code, keine Kommentare: die Doku nennt „UPDATE" und „DELETE" beim Namen.
    let sql_teil: String = quelle
        .split("#[cfg(test)]")
        .next()
        .unwrap()
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n");
    let sql_teil = sql_teil.as_str();
    assert!(
        !sql_teil.contains("DELETE"),
        "zeitachse::repo darf nichts löschen"
    );
    let updates: Vec<&str> = sql_teil
        .match_indices("UPDATE ")
        .map(|(i, _)| &sql_teil[i..])
        .collect();
    assert_eq!(updates.len(), 1, "genau ein UPDATE (die Streichung)");
    let update = &updates[0][..updates[0].find("\",").unwrap()];
    assert!(update
        .contains("SET gestrichen_at = datetime('now'), gestrichen_von = ?, streichgrund = ?"));
    assert!(update.contains("WHERE id = ? AND gestrichen_at IS NULL"));
    assert!(!update.contains(" art "), "{update}");
}

// ── Schema (Task 1.1) ───────────────────────────────────────────────────────────────────────

/// Genau eine Kraft je Zeile: beide oder keine scheitern am CHECK.
#[tokio::test]
async fn check_verlangt_genau_eine_kraft() {
    let w = welt().await;
    for (einheit, person) in [(Some(w.f1), Some(w.p[0])), (None, None)] {
        let r = sqlx::query(
            "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, einheit_id, personal_id, art, zeitpunkt_at, quelle, erfasst_von) \
             VALUES (?, ?, ?, 'eintreffen', '2026-09-30 06:40:00', 'nachtrag', ?)",
        )
        .bind(w.e)
        .bind(einheit)
        .bind(person)
        .bind(w.b)
        .execute(&w.pool)
        .await;
        assert!(r.is_err(), "einheit={einheit:?} person={person:?}");
    }
}

#[tokio::test]
async fn check_kennt_nur_bekannte_arten_und_marken() {
    let w = welt().await;
    let r = sqlx::query(
        "INSERT INTO einsatz_kraft_zeitachse \
            (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von) \
         VALUES (?, ?, 'pause', '2026-09-30 06:40:00', 'nachtrag', ?)",
    )
    .bind(w.e)
    .bind(w.f1)
    .bind(w.b)
    .execute(&w.pool)
    .await;
    assert!(r.is_err());
    let r = sqlx::query(
        "INSERT INTO personal_status (org_id, label, kategorie, zeitachse_marke) \
         VALUES (1, 'x', 'gebunden', 'abloesung')",
    )
    .execute(&w.pool)
    .await;
    assert!(r.is_err(), "abloesung ist keine Marke");
}

/// Wird die Einheit aufgelöst, bleibt ihre Zeile mit der Zeitachse stehen, und die Zeitachse
/// ihrer Personen behält den Ursprung (LLH-1079, Spec `kraefte-entlassung` „Aufgelöste Einheit
/// bleibt im Nachweis“). Die Entlassung der Einheit erreicht keine Person: die Mitglieder sind
/// vor dem Schreiben gelöst.
#[tokio::test]
async fn einheit_aufloesen_laesst_personen_zeitachse_stehen() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let ursprung = laden(&w.pool, w.e, Kraft::Einheit(w.f1))
        .await
        .unwrap()
        .ereignisse[0]
        .id;
    let mut conn = w.pool.acquire().await.unwrap();
    crate::einheit::repo::aufloesen_tx(
        &mut conn,
        w.e,
        w.f1,
        w.b,
        &t("15:00"),
        crate::einheit::repo::Aufloesung::Aufloesen,
    )
    .await
    .unwrap();
    drop(conn);
    assert_eq!(
        folge(&w, Kraft::Einheit(w.f1)).await,
        vec![
            ev("eintreffen", "06:40", "status"),
            ev("entlassung", "15:00", "disposition")
        ]
    );
    for p in w.p {
        let z = laden(&w.pool, w.e, Kraft::Person(p)).await.unwrap();
        assert_eq!(z.ereignisse.len(), 1, "keine Entlassung per Fan-out");
        assert_eq!(z.ereignisse[0].ursprung_id, Some(ursprung));
    }
}

/// D1: Eine Person oder Einheit mit Ereignissen lässt sich nicht mehr löschen (FK ohne
/// `ON DELETE`); das Löschen des ganzen Einsatzes (Aufbewahrung, Demo-Daten) läuft durch.
#[tokio::test]
async fn loeschen_mit_zeitachse_scheitert_am_fremdschluessel() {
    let w = welt().await;
    schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await;
    let person = sqlx::query("DELETE FROM einsatz_personal WHERE id = ?")
        .bind(w.p[0])
        .execute(&w.pool)
        .await;
    assert!(person.is_err(), "Person mit Zeitachse gelöscht");
    sqlx::query("UPDATE einsatz_personal SET einheit_id = NULL WHERE einheit_id = ?")
        .bind(w.f1)
        .execute(&w.pool)
        .await
        .unwrap();
    let geloescht = sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(w.f1)
        .execute(&w.pool)
        .await;
    assert!(geloescht.is_err(), "Einheit mit Zeitachse gelöscht");
    // Ohne Ereignis bleibt das Löschen möglich (Storno einer leeren Einheit, Fahrzeug, Material).
    let leer = einheit(&w.pool, w.e, "Leer").await;
    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(leer)
        .execute(&w.pool)
        .await
        .unwrap();

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(w.e)
        .execute(&w.pool)
        .await
        .expect("der Einsatz-Purge nimmt Kräfte und Zeitachse in einer Anweisung mit");
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_kraft_zeitachse")
        .fetch_one(&w.pool)
        .await
        .unwrap();
    assert_eq!(rest, 0);
}

/// Spec „Bestand ohne Marke": Migration 0130 trifft auf eine Organisation mit bestehendem
/// Katalog (auch mit „alarmiert"/„im Einsatz") und setzt keine Marke.
#[tokio::test]
async fn migration_laesst_bestand_ohne_marke() {
    use sqlx::migrate::Migrator;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(SqliteConnectOptions::new().filename(":memory:"))
        .await
        .unwrap();
    let alle = sqlx::migrate!("../../migrations");
    let vorher = Migrator {
        migrations: Cow::Owned(alle.iter().filter(|m| m.version < 130).cloned().collect()),
        ..Migrator::DEFAULT
    };
    vorher.run(&pool).await.unwrap();
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Bestand')")
        .execute(&pool)
        .await
        .unwrap();
    for (label, kat) in [("alarmiert", "gebunden"), ("im Einsatz", "gebunden")] {
        sqlx::query("INSERT INTO personal_status (org_id, label, kategorie) VALUES (1, ?, ?)")
            .bind(label)
            .bind(kat)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO fahrzeug_status (org_id, label, kategorie) VALUES (1, ?, ?)")
            .bind(label)
            .bind(kat)
            .execute(&pool)
            .await
            .unwrap();
    }
    alle.run(&pool).await.unwrap();
    for tabelle in ["personal_status", "fahrzeug_status"] {
        let mit_marke: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT COUNT(*) FROM {tabelle} WHERE zeitachse_marke IS NOT NULL"
        )))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(mit_marke, 0, "{tabelle}");
    }
}

/// Organisation und Einsatz mit verschiedenen Zonen und Darstellungen (LLH-1541).
async fn zeitstil_setzen(w: &Welt, org: (&str, &str), einsatz: (&str, &str)) {
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, zeitzone, zeitdarstellung) VALUES (1, ?, ?) \
         ON CONFLICT (org_id) DO UPDATE SET zeitzone = excluded.zeitzone, \
         zeitdarstellung = excluded.zeitdarstellung",
    )
    .bind(org.0)
    .bind(org.1)
    .execute(&w.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_einstellungen (einsatz_id, zeitzone, zeitdarstellung) \
         VALUES (?, ?, ?) ON CONFLICT (einsatz_id) DO UPDATE SET zeitzone = excluded.zeitzone, \
         zeitdarstellung = excluded.zeitdarstellung",
    )
    .bind(w.e)
    .bind(einsatz.0)
    .bind(einsatz.1)
    .execute(&w.pool)
    .await
    .unwrap();
}

fn text_422(r: Result<Berichtigt, AppError>) -> String {
    match r {
        Err(AppError::UnprocessableEntity(m)) => m,
        andere => panic!("422 erwartet, war {andere:?}"),
    }
}

/// LLH-1541: die 422 der Kraft selbst nennt den Zeitpunkt in Zone und Darstellung des Einsatzes
/// (Tokio, „Datum und Uhrzeit“), nicht der Organisation (New York, taktisch) und nicht im
/// UTC-Drahtformat. 07:00 UTC ist in Tokio 16:00.
#[tokio::test]
async fn verstoss_der_kraft_nennt_den_zeitpunkt_im_zeitstil_des_einsatzes() {
    let w = welt().await;
    zeitstil_setzen(
        &w,
        ("America/New_York", "taktisch"),
        ("Asia/Tokyo", "datum_uhrzeit"),
    )
    .await;
    let f1 = Kraft::Einheit(w.f1);
    let alarm = id_von(schreibe(&w, f1, Alarmierung, "06:10", Q::Status).await);
    schreibe(&w, f1, Eintreffen, "06:40", Q::Status).await;
    let m = text_422(berichtige(&w, f1, alarm, "07:00", "x").await);
    assert_eq!(
        m,
        "Eine Alarmierung (30.09.26 16:00) darf nicht nach dem Eintreffen derselben Periode liegen"
    );
}

/// LLH-1541: auch die 422 für eine Person der Kette nennt den Zeitpunkt im Zeitstil des
/// Einsatzes (Tokio, taktisch), nicht der Organisation (New York, „Datum und Uhrzeit“).
/// Berts Entlassung 06:50 UTC ist in Tokio 15:50.
#[tokio::test]
async fn verstoss_einer_person_nennt_den_zeitpunkt_im_zeitstil_des_einsatzes() {
    let w = welt().await;
    zeitstil_setzen(
        &w,
        ("America/New_York", "datum_uhrzeit"),
        ("Asia/Tokyo", "taktisch"),
    )
    .await;
    let id = id_von(schreibe(&w, Kraft::Einheit(w.f1), Eintreffen, "06:40", Q::Status).await);
    schreibe(&w, Kraft::Person(w.p[1]), Entlassung, "06:50", Q::Status).await;
    let m = text_422(berichtige(&w, Kraft::Einheit(w.f1), id, "07:00", "x").await);
    assert_eq!(
        m,
        "Die Zeitachse von «Bert» verlöre ihre Ordnung: Zum Ende (301550sep26) gibt es keine \
         offene Einsatzperiode"
    );
}
