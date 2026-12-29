use chrono::TimeZone;
use sqlx::SqlitePool;

use super::*;

const JETZT: &str = "2026-12-29 18:00:00";

fn um(s: &str) -> DateTime<Utc> {
    zeit::parse_utc(s).unwrap()
}

async fn pool() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    sqlx::raw_sql(
        "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga'); \
         INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (7, 1, 'Admin', 'admin', 'h'); \
         INSERT INTO adapter (id, org_id, art, name, intervall_s, letzter_erfolg_at, \
                 naechster_abruf_at) \
             VALUES ('d1', 1, 'divera', 'Divera', 60, '2026-12-29 17:59:30', \
                 '2026-12-29 18:00:30');",
    )
    .execute(&pool)
    .await
    .unwrap();
    pool
}

async fn adapter(pool: &SqlitePool) -> Adapter {
    let mut conn = pool.acquire().await.unwrap();
    crate::adapter::repo::load_in_org(&mut conn, 1, "d1")
        .await
        .unwrap()
        .unwrap()
}

async fn naechster(pool: &SqlitePool) -> Option<String> {
    sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = 'd1'")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn erzeugen_liefert_den_schluessel_und_speichert_nur_den_hash() {
    let pool = pool().await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    let s = erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    assert!(einwurf::has_schluessel_form(&s));
    let gespeichert: String =
        sqlx::query_scalar("SELECT schluessel_hash FROM adapter_ausloeser WHERE adapter_id = 'd1'")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(gespeichert, einwurf::hash(&s));
    assert_ne!(gespeichert, s);
    assert_eq!(
        find_by_schluessel(&mut conn, &s).await.unwrap(),
        Gefunden::Gueltig {
            adapter_id: "d1".into(),
            org_id: 1
        }
    );
    let x = load(&mut conn, "d1").await.unwrap().unwrap();
    assert_eq!(x.angelegt_at, JETZT);
    assert_eq!(x.angelegt_von_name.as_deref(), Some("Admin"));
    assert_eq!(x.zuletzt_at, None);
}

#[tokio::test]
async fn neue_adresse_loest_die_alte_ab_und_entfernte_bleibt_bekannt() {
    let pool = pool().await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    let alt = erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    let neu = erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    assert_ne!(alt, neu);
    assert_eq!(
        find_by_schluessel(&mut conn, &alt).await.unwrap(),
        Gefunden::Abgeloest
    );
    assert!(matches!(
        find_by_schluessel(&mut conn, &neu).await.unwrap(),
        Gefunden::Gueltig { .. }
    ));
    assert!(entfernen(&mut conn, &a, JETZT).await.unwrap());
    assert!(!entfernen(&mut conn, &a, JETZT).await.unwrap(), "schon weg");
    assert_eq!(load(&mut conn, "d1").await.unwrap(), None);
    sqlx::query("DELETE FROM adapter WHERE id = 'd1'")
        .execute(&mut *conn)
        .await
        .unwrap();
    for s in [&alt, &neu] {
        assert_eq!(
            find_by_schluessel(&mut conn, s).await.unwrap(),
            Gefunden::Abgeloest,
            "auch nach dem Löschen des Adapters bekannt"
        );
    }
    assert_eq!(
        find_by_schluessel(&mut conn, &einwurf::neuer_schluessel())
            .await
            .unwrap(),
        Gefunden::Unbekannt
    );
    assert_eq!(
        find_by_schluessel(&mut conn, "kein-schluessel")
            .await
            .unwrap(),
        Gefunden::Unbekannt
    );
}

#[tokio::test]
async fn ausloesen_zieht_vor_aber_nicht_vor_dem_abstand() {
    let pool = pool().await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    // Letzter Erfolg 17:59:30, Abstand 10 s: frühestens 17:59:40, also jetzt.
    assert!(ausloesen(&mut conn, "d1", um(JETZT)).await.unwrap());
    drop(conn);
    assert_eq!(naechster(&pool).await.as_deref(), Some(JETZT));
    let x = load(&mut pool.acquire().await.unwrap(), "d1")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(x.zuletzt_at.as_deref(), Some(JETZT));

    // Gerade erst abgerufen: der vorgezogene kommt 10 s nach dem letzten.
    sqlx::query(
        "UPDATE adapter SET letzter_erfolg_at = '2026-12-29 18:00:05', \
         naechster_abruf_at = '2026-12-29 18:01:05' WHERE id = 'd1'",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    assert!(ausloesen(&mut conn, "d1", um("2026-12-29 18:00:06"))
        .await
        .unwrap());
    // Ein zweiter Aufruf im Abstand ändert nichts: es bleibt ein Abruf.
    assert!(!ausloesen(&mut conn, "d1", um("2026-12-29 18:00:07"))
        .await
        .unwrap());
    drop(conn);
    assert_eq!(
        naechster(&pool).await.as_deref(),
        Some("2026-12-29 18:00:15")
    );
}

#[tokio::test]
async fn gestoert_angehalten_oder_faellig_zieht_nichts_vor() {
    let pool = pool().await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    for (setzen, wie) in [
        (
            "fehler_seit = '2026-12-29 17:59:00', naechster_abruf_at = '2026-12-29 18:02:00'",
            "Wartezeit nach Fehler",
        ),
        (
            "zustand = 'angehalten', naechster_abruf_at = '2026-12-29 18:02:00'",
            "angehalten",
        ),
        ("naechster_abruf_at = NULL", "schon fällig"),
    ] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE adapter SET zustand = 'aktiv', fehler_seit = NULL, {setzen} WHERE id = 'd1'"
        )))
        .execute(&mut *conn)
        .await
        .unwrap();
        let vorher: Option<String> =
            sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = 'd1'")
                .fetch_one(&mut *conn)
                .await
                .unwrap();
        assert!(
            !ausloesen(&mut conn, "d1", um(JETZT)).await.unwrap(),
            "{wie}"
        );
        let nachher: Option<String> =
            sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = 'd1'")
                .fetch_one(&mut *conn)
                .await
                .unwrap();
        assert_eq!(nachher, vorher, "{wie}");
    }
}

async fn setze(conn: &mut sqlx::SqliteConnection, naechster: &str) {
    sqlx::query("UPDATE adapter SET naechster_abruf_at = ? WHERE id = 'd1'")
        .bind(naechster)
        .execute(&mut *conn)
        .await
        .unwrap();
}

#[tokio::test]
async fn nachholen_nur_nach_einem_aufruf_waehrend_des_abrufs() {
    let pool = pool().await;
    let a = adapter(&pool).await;
    let mut conn = pool.acquire().await.unwrap();
    erzeugen(&mut conn, &a, 7, JETZT).await.unwrap();
    // Kein Aufruf bisher: das Intervall bleibt.
    setze(&mut conn, "2026-12-29 18:01:02").await;
    assert!(!nachholen(
        &mut conn,
        "d1",
        "2026-12-29 18:00:00",
        "2026-12-29 18:00:02"
    )
    .await
    .unwrap());
    // Aufruf vor dem Abruf: der hat ihn schon bedient.
    ausloesen(
        &mut conn,
        "d1",
        Utc.with_ymd_and_hms(2026, 12, 29, 17, 59, 58).unwrap(),
    )
    .await
    .unwrap();
    setze(&mut conn, "2026-12-29 18:01:02").await;
    assert!(!nachholen(
        &mut conn,
        "d1",
        "2026-12-29 18:00:00",
        "2026-12-29 18:00:02"
    )
    .await
    .unwrap());
    // Aufruf während des Abrufs: 10 s nach dessen Ende noch einer.
    ausloesen(&mut conn, "d1", um("2026-12-29 18:00:01"))
        .await
        .unwrap();
    setze(&mut conn, "2026-12-29 18:01:02").await;
    assert!(nachholen(
        &mut conn,
        "d1",
        "2026-12-29 18:00:00",
        "2026-12-29 18:00:02"
    )
    .await
    .unwrap());
    drop(conn);
    assert_eq!(
        naechster(&pool).await.as_deref(),
        Some("2026-12-29 18:00:12")
    );
}

#[test]
fn frueheste_haelt_den_abstand() {
    let jetzt = um(JETZT);
    assert_eq!(frueheste(None, jetzt), jetzt);
    assert_eq!(frueheste(Some("2026-12-29 17:00:00"), jetzt), jetzt);
    assert_eq!(
        frueheste(Some("2026-12-29 17:59:55"), jetzt),
        um("2026-12-29 18:00:05")
    );
    assert_eq!(frueheste(Some("kaputt"), jetzt), jetzt);
}
