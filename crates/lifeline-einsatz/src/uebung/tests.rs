use chrono::{Duration, TimeZone, Utc};
use sqlx::SqlitePool;

use super::repo;
use super::*;

fn t0() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap()
}

async fn einsatz(pool: &SqlitePool, art: &str) -> i64 {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, einsatzart) VALUES (1, 'ÜBUNG', ?) RETURNING id",
    )
    .bind(art)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn merkmal(pool: &SqlitePool, id: i64) -> Result<Uebungseinsatz, AppError> {
    let mut conn = pool.acquire().await.unwrap();
    check_uebungseinsatz(&mut conn, id).await
}

#[test]
fn uebungszeit_laeuft_steht_und_sinkt_nie() {
    assert_eq!(uebungszeit_ms(5_000, None, t0()), 5_000);
    assert_eq!(
        uebungszeit_ms(5_000, Some(t0()), t0() + Duration::milliseconds(1_250)),
        6_250
    );
    // Serveruhr rückwärts: nie unter den Stand.
    assert_eq!(
        uebungszeit_ms(5_000, Some(t0()), t0() - Duration::seconds(30)),
        5_000
    );
}

#[test]
fn laeuft_seit_traegt_millisekunden() {
    let t = t0() + Duration::milliseconds(123);
    let text = format_ms(t);
    assert_eq!(text, "2026-12-28 12:00:00.123");
    assert_eq!(parse_ms(&text), Some(t));
    // Auch ohne Bruchteil lesbar.
    assert_eq!(parse_ms("2026-12-28 12:00:00"), Some(t0()));
}

#[test]
fn kopfspalten_ohne_uebung_sind_none() {
    assert_eq!(UebungSpalten::default().anzeige(), None);
    let spalten = UebungSpalten {
        uebung_id: Some(4),
        uebung_zustand: Some("laeuft".into()),
        uebung_zeit_ms: Some(754_000),
        uebung_laeuft_seit: Some("2026-12-28 12:00:00.500".into()),
    };
    assert_eq!(
        spalten.anzeige(),
        Some(UebungAnzeige {
            id: 4,
            state: UebungZustand::Laeuft,
            exercise_time_ms: 754_000,
            running_since: Some("2026-12-28T12:00:00.500Z".into()),
        })
    );
}

#[tokio::test]
async fn pruefpunkt_lehnt_realeinsatz_abgeschlossen_schalter_aus_und_spiegel_ab() {
    let pool = crate::db::test_pool().await;
    let real = einsatz(&pool, "realeinsatz").await;
    assert!(matches!(
        merkmal(&pool, real).await,
        Err(AppError::UnprocessableEntity(_))
    ));
    assert!(matches!(
        merkmal(&pool, 9_999).await,
        Err(AppError::NotFound)
    ));

    let uebung = einsatz(&pool, "uebung").await;
    assert_eq!(merkmal(&pool, uebung).await.unwrap().einsatz_id(), uebung);

    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, trainingsmodus) VALUES (1, 0) \
         ON CONFLICT (org_id) DO UPDATE SET trainingsmodus = 0",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert!(matches!(
        merkmal(&pool, uebung).await,
        Err(AppError::ForbiddenMit(_))
    ));
    sqlx::query("UPDATE org_einstellungen SET trainingsmodus = 1")
        .execute(&pool)
        .await
        .unwrap();

    let zu = einsatz(&pool, "uebung").await;
    sqlx::query(
        "UPDATE einsatz SET status = 'abgeschlossen', abgeschlossen_at = datetime('now') \
         WHERE id = ?",
    )
    .bind(zu)
    .execute(&pool)
    .await
    .unwrap();
    assert!(matches!(
        merkmal(&pool, zu).await,
        Err(AppError::Conflict(_))
    ));

    let spiegel = einsatz(&pool, "uebung").await;
    sqlx::query("UPDATE einsatz SET spiegel = 1 WHERE id = ?")
        .bind(spiegel)
        .execute(&pool)
        .await
        .unwrap();
    assert!(matches!(
        merkmal(&pool, spiegel).await,
        Err(AppError::Conflict(_))
    ));
}

#[tokio::test]
async fn uebergaenge_und_uhr() {
    let pool = crate::db::test_pool().await;
    let id = einsatz(&pool, "uebung").await;
    let m = merkmal(&pool, id).await.unwrap();
    let mut conn = pool.acquire().await.unwrap();

    // Ohne offene Übung geht nichts außer Vorbereiten.
    assert!(matches!(
        repo::starten(&mut conn, &m, t0()).await,
        Err(AppError::UnprocessableEntity(_))
    ));
    let v = repo::vorbereiten(&mut conn, &m, None, None).await.unwrap();
    assert_eq!(v.state, UebungZustand::Vorbereitet);
    assert!(matches!(
        repo::vorbereiten(&mut conn, &m, None, None).await,
        Err(AppError::Conflict(_))
    ));
    // Vorbereitet: kein Anhalten, Fortsetzen, Springen.
    for e in [
        repo::anhalten(&mut conn, &m, t0()).await,
        repo::fortsetzen(&mut conn, &m, t0()).await,
        repo::springen(&mut conn, &m, 1_000, t0()).await,
    ] {
        assert!(matches!(e, Err(AppError::UnprocessableEntity(_))));
    }

    let l = repo::starten(&mut conn, &m, t0()).await.unwrap();
    assert_eq!(l.state, UebungZustand::Laeuft);
    assert_eq!(l.running_since.as_deref(), Some("2026-12-28T12:00:00.000Z"));
    assert!(matches!(
        repo::starten(&mut conn, &m, t0()).await,
        Err(AppError::UnprocessableEntity(_))
    ));

    // 90 s laufen, dann anhalten: Stand 90 000.
    let p = repo::anhalten(&mut conn, &m, t0() + Duration::seconds(90))
        .await
        .unwrap();
    assert_eq!(
        (p.state, p.exercise_time_ms),
        (UebungZustand::Pausiert, 90_000)
    );
    assert_eq!(p.running_since, None);

    // Angehalten springt vorwärts und bleibt stehen; rückwärts 422.
    let s = repo::springen(&mut conn, &m, 600_000, t0() + Duration::seconds(200))
        .await
        .unwrap();
    assert_eq!(
        (s.state, s.exercise_time_ms),
        (UebungZustand::Pausiert, 600_000)
    );
    assert!(matches!(
        repo::springen(&mut conn, &m, 599_999, t0() + Duration::seconds(201)).await,
        Err(AppError::UnprocessableEntity(_))
    ));

    // Fortsetzen ab Stand; Sprung im Lauf zählt ab dem Sprung.
    let f = repo::fortsetzen(&mut conn, &m, t0() + Duration::seconds(300))
        .await
        .unwrap();
    assert_eq!(f.exercise_time_ms, 600_000);
    let sprung_bei = t0() + Duration::seconds(310);
    // Jetzt steht die Uhr bei 610 000: 605 000 wäre rückwärts.
    assert!(matches!(
        repo::springen(&mut conn, &m, 605_000, sprung_bei).await,
        Err(AppError::UnprocessableEntity(_))
    ));
    let s2 = repo::springen(&mut conn, &m, 900_000, sprung_bei)
        .await
        .unwrap();
    assert_eq!(s2.state, UebungZustand::Laeuft);
    assert_eq!(
        s2.running_since.as_deref(),
        Some("2026-12-28T12:05:10.000Z")
    );
    let p2 = repo::anhalten(&mut conn, &m, sprung_bei + Duration::seconds(5))
        .await
        .unwrap();
    assert_eq!(p2.exercise_time_ms, 905_000);

    // Kopf liest dieselbe Übung.
    assert_eq!(
        repo::load_open(&mut conn, id).await.unwrap(),
        Some(p2.clone())
    );

    // Beenden (ohne Merkmal), danach ist keine offene da und eine neue darf kommen.
    assert!(repo::beenden(
        &mut conn,
        id,
        UebungEnde::Manuell,
        t0() + Duration::seconds(400)
    )
    .await
    .unwrap());
    assert!(!repo::beenden(&mut conn, id, UebungEnde::Manuell, t0())
        .await
        .unwrap());
    assert_eq!(repo::load_open(&mut conn, id).await.unwrap(), None);
    let (grund, stand): (String, i64) =
        sqlx::query_as("SELECT beendet_grund, uebungszeit_ms FROM uebung WHERE id = ?")
            .bind(p2.id)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!((grund.as_str(), stand), ("manuell", 905_000));
    repo::vorbereiten(&mut conn, &m, None, None).await.unwrap();
}

#[tokio::test]
async fn beenden_einer_laufenden_uebung_schreibt_den_stand_fest() {
    let pool = crate::db::test_pool().await;
    let id = einsatz(&pool, "uebung").await;
    let m = merkmal(&pool, id).await.unwrap();
    let mut conn = pool.acquire().await.unwrap();
    repo::vorbereiten(&mut conn, &m, None, None).await.unwrap();
    repo::starten(&mut conn, &m, t0()).await.unwrap();
    assert!(repo::beenden(
        &mut conn,
        id,
        UebungEnde::Einsatzart,
        t0() + Duration::milliseconds(42_500)
    )
    .await
    .unwrap());
    let (grund, stand, seit): (String, i64, Option<String>) = sqlx::query_as(
        "SELECT beendet_grund, uebungszeit_ms, laeuft_seit FROM uebung WHERE einsatz_id = ?",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await
    .unwrap();
    assert_eq!((grund.as_str(), stand, seit), ("einsatzart", 42_500, None));
}
