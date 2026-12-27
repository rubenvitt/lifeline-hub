//! Tests der Lesefrist (LLH-2226): eine nur lesende Anweisung bricht nach der Frist ab und gibt
//! ihre Verbindung frei, alles Schreibende läuft durch.

use super::*;
use crate::db::connect_with_frist;
use futures::TryStreamExt;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Connection, SqlitePool};
use std::time::{Duration, Instant};

/// Kurze Frist, damit die Tests in Sekundenbruchteilen statt Sekunden laufen.
const FRIST: Duration = Duration::from_millis(200);

/// Schutz gegen einen hängenden Test, falls die Frist nicht greift: die teure Anweisung rechnete
/// sonst minutenlang.
const HAENGESCHUTZ: Duration = Duration::from_secs(60);

/// Zählt bis eine Milliarde: rechnet weit länger als jede Frist und liefert erst am Ende eine
/// Zeile.
const ENDLOS: &str = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c \
                      WHERE x < 1000000000) SELECT count(*) FROM c";

/// Rechnet deutlich länger als [`FRIST`], endet aber in wenigen Sekunden.
fn teuer(n: u64) -> String {
    format!(
        "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < {n}) \
         SELECT count(*) FROM c"
    )
}

/// Zeilen, die das Rechnen über die Frist hinaus treiben (gemessen: ~1 s im Debug-Build).
const VIELE: u64 = 3_000_000;

async fn pool(dir: &tempfile::TempDir) -> SqlitePool {
    let pfad = dir.path().join("frist.db");
    connect_with_frist(pfad.to_str().unwrap(), FRIST)
        .await
        .unwrap()
}

/// Ein Pool mit genau einer Verbindung: dann zeigt `acquire`, wann sie wieder frei ist.
async fn pool_mit_einer_verbindung(dir: &tempfile::TempDir) -> SqlitePool {
    let options = SqliteConnectOptions::new()
        .filename(dir.path().join("eins.db"))
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal);
    SqlitePoolOptions::new()
        .max_connections(1)
        .acquire_timeout(HAENGESCHUTZ)
        .after_connect(|conn, _| Box::pin(async move { setup(conn, FRIST).await }))
        .connect_with(options)
        .await
        .unwrap()
}

async fn mit_haengeschutz<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::time::timeout(HAENGESCHUTZ, f)
        .await
        .expect("Anweisung lief über den Hängeschutz: die Frist griff nicht")
}

#[test]
fn lese_frist_ist_fuenf_sekunden() {
    assert_eq!(LESE_FRIST, Duration::from_secs(5));
}

#[tokio::test]
async fn teure_leseanweisung_bricht_nach_der_frist_ab() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;

    let start = Instant::now();
    let fehler = mit_haengeschutz(sqlx::query_scalar::<_, i64>(ENDLOS).fetch_one(&pool))
        .await
        .expect_err("die Anweisung muss abbrechen");

    assert!(is_fristabbruch(&fehler), "{fehler:?}");
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
}

#[tokio::test]
async fn abgebrochene_anfrage_gibt_verbindung_nach_der_frist_frei() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool_mit_einer_verbindung(&dir).await;

    let start = Instant::now();
    let abgebrochen = tokio::time::timeout(
        Duration::from_millis(50),
        sqlx::query_scalar::<_, i64>(ENDLOS).fetch_one(&pool),
    )
    .await;
    assert!(abgebrochen.is_err(), "die Anfrage sollte abgebrochen sein");

    let mut conn = mit_haengeschutz(pool.acquire()).await.unwrap();
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
    let eins: i64 = sqlx::query_scalar("SELECT 1")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(eins, 1);
}

#[tokio::test]
async fn schreibanweisung_laeuft_ueber_die_frist() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    sqlx::query("CREATE TABLE t(x)")
        .execute(&pool)
        .await
        .unwrap();

    let start = Instant::now();
    let sql = format!(
        "INSERT INTO t SELECT x FROM (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
         SELECT x+1 FROM c WHERE x < {VIELE}) SELECT x FROM c)"
    );
    mit_haengeschutz(sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&pool))
        .await
        .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );

    let anzahl: i64 = sqlx::query_scalar("SELECT count(*) FROM t")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(anzahl, VIELE as i64);
}

#[tokio::test]
async fn lesen_in_schreibtransaktion_laeuft_ueber_die_frist() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    let mut conn = pool.acquire().await.unwrap();

    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .unwrap();
    let start = Instant::now();
    let anzahl: i64 = mit_haengeschutz(
        sqlx::query_scalar(sqlx::AssertSqlSafe(teuer(VIELE))).fetch_one(&mut *conn),
    )
    .await
    .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );
    sqlx::query("COMMIT").execute(&mut *conn).await.unwrap();
    assert_eq!(anzahl, VIELE as i64);
}

/// Höchstzahl der Verdopplungen in `vacuum_into_laeuft_ueber_die_frist`: Ab [`VIELE`] Zeilen
/// reichen 2^5 = 32-mal so viele für einen Rechner, der 32-mal so schnell kopiert wie einer, der
/// gerade an der Frist liegt (Cloud-Sitzung 17.12.2026: ~0,15 s für [`VIELE`] Zeilen).
const VERDOPPLUNGEN: u32 = 5;

/// `VACUUM INTO` schreibt in die angehängte Kopie und hält dabei eine Schreibtransaktion, also
/// darf es länger als die Frist laufen. Wie lange das Kopieren dauert, hängt am Rechner: auf einem
/// schnellen blieb es mit [`VIELE`] Zeilen unter der Frist, und der Test prüfte nichts
/// (LLH-2613). Darum verdoppelt er die Tabelle, bis eine Kopie die Frist reißt; keine Kopie darf
/// abbrechen. Gefüllt wird über eine eigene Verbindung ohne Frist, damit nur `VACUUM INTO` von
/// der Frist abhängt (eine Lesefrist ohne Ausnahme für Schreibtransaktionen bricht genau dort ab).
#[tokio::test]
async fn vacuum_into_laeuft_ueber_die_frist() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    let mut fuellen = SqliteConnection::connect_with(
        &SqliteConnectOptions::new().filename(dir.path().join("frist.db")),
    )
    .await
    .unwrap();
    sqlx::query("CREATE TABLE t(x)")
        .execute(&mut fuellen)
        .await
        .unwrap();
    let sql = format!(
        "INSERT INTO t SELECT x FROM (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
         SELECT x+1 FROM c WHERE x < {VIELE}) SELECT x FROM c)"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .execute(&mut fuellen)
        .await
        .unwrap();

    let ziel = dir.path().join("kopie.db");
    for runde in 0..=VERDOPPLUNGEN {
        if runde > 0 {
            sqlx::query("INSERT INTO t SELECT x FROM t")
                .execute(&mut fuellen)
                .await
                .unwrap();
            std::fs::remove_file(&ziel).unwrap();
        }
        let start = Instant::now();
        let sql = format!("VACUUM INTO '{}'", ziel.to_str().unwrap());
        mit_haengeschutz(sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&pool))
            .await
            .unwrap();
        let dauer = start.elapsed();
        assert!(ziel.exists());
        if dauer > FRIST {
            return;
        }
    }
    panic!(
        "zu schnell, um die Frist zu prüfen: auch {} Zeilen kopierte VACUUM INTO in unter {FRIST:?}",
        VIELE << VERDOPPLUNGEN
    );
}

#[tokio::test]
async fn marker_nimmt_leseanweisung_aus() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;

    let sql = format!("{OHNE_FRIST} {}", teuer(VIELE));
    let start = Instant::now();
    let anzahl: i64 =
        mit_haengeschutz(sqlx::query_scalar(sqlx::AssertSqlSafe(sql)).fetch_one(&pool))
            .await
            .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );
    assert_eq!(anzahl, VIELE as i64);
}

#[tokio::test]
async fn trigger_unterprogramm_ueberschreibt_die_ausnahme_nicht() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    sqlx::query("CREATE TABLE t(x)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("CREATE TABLE u(x)")
        .execute(&pool)
        .await
        .unwrap();
    let sql = format!(
        "CREATE TRIGGER t_fuellt_u AFTER INSERT ON t BEGIN \
         INSERT INTO u SELECT x FROM (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
         SELECT x+1 FROM c WHERE x < {VIELE}) SELECT x FROM c); END"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .execute(&pool)
        .await
        .unwrap();

    let start = Instant::now();
    mit_haengeschutz(sqlx::query("INSERT INTO t VALUES (1)").execute(&pool))
        .await
        .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );
    let anzahl: i64 = sqlx::query_scalar("SELECT count(*) FROM u")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(anzahl, VIELE as i64);
}

#[tokio::test]
async fn lesen_in_aufgeschobener_transaktion_bricht_ab_und_rollt_zurueck() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    sqlx::query("CREATE TABLE t(x)")
        .execute(&pool)
        .await
        .unwrap();

    {
        let mut tx = pool.begin().await.unwrap();
        let fehler = mit_haengeschutz(sqlx::query_scalar::<_, i64>(ENDLOS).fetch_one(&mut *tx))
            .await
            .expect_err("die Anweisung muss abbrechen");
        assert!(is_fristabbruch(&fehler), "{fehler:?}");
        // Der Aufrufer gibt mit dem Fehler auf; die Transaktion fällt und rollt zurück.
    }

    let anzahl: i64 = sqlx::query_scalar("SELECT count(*) FROM t")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(anzahl, 0);
}

#[tokio::test]
async fn pool_schliesst_nach_fallen_gelassenem_stream() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;

    {
        let mut zeilen = sqlx::query_scalar::<_, i64>(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c \
             WHERE x < 1000000000) SELECT x FROM c",
        )
        .fetch(&pool);
        assert_eq!(zeilen.try_next().await.unwrap(), Some(1));
        assert_eq!(zeilen.try_next().await.unwrap(), Some(2));
    }

    mit_haengeschutz(pool.close()).await;
}

#[tokio::test]
async fn anderer_datenbankfehler_ist_kein_fristabbruch() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;

    let fehler = sqlx::query("SELECT * FROM gibt_es_nicht")
        .execute(&pool)
        .await
        .unwrap_err();
    assert!(!is_fristabbruch(&fehler));
    assert!(!is_fristabbruch(&sqlx::Error::PoolTimedOut));
}

/// Review LLH-2226: FTS5 führt beim Suchen eigene, verschachtelte Anweisungen aus und meldet deren
/// Beginn und Ende. Sie dürfen die Frist der äußeren Leseanweisung nicht zurücksetzen.
#[tokio::test]
async fn verschachtelte_anweisungen_von_fts5_setzen_die_frist_nicht_zurueck() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    sqlx::query("CREATE VIRTUAL TABLE f USING fts5(t)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO f(t) VALUES ('alpha'), ('alpha beta')")
        .execute(&pool)
        .await
        .unwrap();

    let sql = "SELECT count(*) FROM f, (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
               SELECT x+1 FROM c WHERE x < 1000000000) SELECT x FROM c) WHERE f MATCH 'alpha'";
    let fehler = mit_haengeschutz(sqlx::query_scalar::<_, i64>(sql).fetch_one(&pool))
        .await
        .expect_err("die Anweisung muss abbrechen");
    assert!(is_fristabbruch(&fehler), "{fehler:?}");
}

/// Gegenrichtung: eine markierte Anweisung bleibt ausgenommen, auch wenn verschachtelte
/// Anweisungen beginnen.
#[tokio::test]
async fn verschachtelte_anweisungen_heben_den_marker_nicht_auf() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool(&dir).await;
    sqlx::query("CREATE VIRTUAL TABLE f USING fts5(t)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO f(t) VALUES ('alpha')")
        .execute(&pool)
        .await
        .unwrap();

    let sql = format!(
        "{OHNE_FRIST} SELECT count(*) FROM f, (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
         SELECT x+1 FROM c WHERE x < {VIELE}) SELECT x FROM c) WHERE f MATCH 'alpha'"
    );
    let start = Instant::now();
    let anzahl: i64 =
        mit_haengeschutz(sqlx::query_scalar(sqlx::AssertSqlSafe(sql)).fetch_one(&pool))
            .await
            .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );
    assert_eq!(anzahl, VIELE as i64);
}

/// Wie oft SQLite die Anweisung mit dem Text `sql` auf dieser Verbindung neu vorbereitet hat.
async fn neu_vorbereitet(conn: &mut sqlx::SqliteConnection, sql: &str) -> i32 {
    let mut handle = conn.lock_handle().await.unwrap();
    let db = handle.as_raw_handle().as_ptr();
    let mut stmt = std::ptr::null_mut();
    loop {
        // SAFETY: `db` ist das gesperrte Handle; `sqlite3_next_stmt` und `sqlite3_sql` lesen nur.
        stmt = unsafe { ffi::sqlite3_next_stmt(db, stmt) };
        assert!(!stmt.is_null(), "Anweisung nicht im Cache: {sql}");
        let text = unsafe { CStr::from_ptr(ffi::sqlite3_sql(stmt)) };
        if text.to_bytes() == sql.as_bytes() {
            // SAFETY: `stmt` ist eine lebende Anweisung dieser Verbindung.
            return unsafe { ffi::sqlite3_stmt_status(stmt, ffi::SQLITE_STMTSTATUS_REPREPARE, 0) };
        }
    }
}

/// Wo das Schema geändert wird, während die Leseanweisung im Cache liegt.
#[derive(Clone, Copy)]
enum Schemaaenderung {
    /// Eine Migration auf einer anderen Verbindung: der erste Versuch scheitert erst in
    /// `OP_Transaction` mit `SQLITE_SCHEMA`.
    AndereVerbindung,
    /// Die eigene Verbindung: die Anweisung ist schon vor ihrem ersten Schritt verfallen.
    EigeneVerbindung,
}

/// Legt eine Leseanweisung in den Cache, ändert das Schema und führt sie dann mit `n` Zeilen
/// aus. Prüft, dass SQLite sie dabei genau einmal neu vorbereitet hat.
async fn nach_schemaaenderung(
    wo: Schemaaenderung,
    praefix: &str,
    n: u64,
) -> Result<i64, sqlx::Error> {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool_mit_einer_verbindung(&dir).await;
    sqlx::query("CREATE TABLE t(x)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO t VALUES (1)")
        .execute(&pool)
        .await
        .unwrap();

    let sql = format!(
        "{praefix}SELECT count(*) FROM t, (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL \
         SELECT x+1 FROM c WHERE x < ?1) SELECT x FROM c)"
    );
    let mut conn = pool.acquire().await.unwrap();
    let wenige: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
        .bind(10_i64)
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(wenige, 10);
    assert_eq!(neu_vorbereitet(&mut conn, &sql).await, 0);

    match wo {
        Schemaaenderung::AndereVerbindung => {
            let pfad = dir.path().join("eins.db");
            let mut andere = sqlx::SqliteConnection::connect(pfad.to_str().unwrap())
                .await
                .unwrap();
            sqlx::query("CREATE TABLE neu(x)")
                .execute(&mut andere)
                .await
                .unwrap();
        }
        Schemaaenderung::EigeneVerbindung => {
            sqlx::query("CREATE TABLE neu(x)")
                .execute(&mut *conn)
                .await
                .unwrap();
        }
    }

    let ergebnis = mit_haengeschutz(
        sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql.clone()))
            .bind(n as i64)
            .fetch_one(&mut *conn),
    )
    .await;
    assert_eq!(
        neu_vorbereitet(&mut conn, &sql).await,
        1,
        "der Test stellt das Neuvorbereiten nicht nach"
    );
    ergebnis
}

/// LLH-2345: Ändert eine andere Verbindung das Schema, scheitert der erste Versuch der
/// zwischengespeicherten Anweisung mit `SQLITE_SCHEMA` (samt `TRACE_PROFILE`), und SQLite
/// wiederholt sie neu vorbereitet ohne zweites `TRACE_STMT` (tag-20220401a). Auch die Wiederholung
/// bricht nach der Frist ab.
#[tokio::test]
async fn neu_vorbereitete_anweisung_bricht_nach_der_frist_ab() {
    let fehler = nach_schemaaenderung(Schemaaenderung::AndereVerbindung, "", VIELE)
        .await
        .expect_err("die neu vorbereitete Anweisung muss abbrechen");
    assert!(is_fristabbruch(&fehler), "{fehler:?}");
}

/// Ändert die eigene Verbindung das Schema, bereitet SQLite vor dem ersten Schritt neu vor und
/// meldet den Beginn normal.
#[tokio::test]
async fn nach_eigener_schemaaenderung_bricht_die_anweisung_nach_der_frist_ab() {
    let fehler = nach_schemaaenderung(Schemaaenderung::EigeneVerbindung, "", VIELE)
        .await
        .expect_err("die neu vorbereitete Anweisung muss abbrechen");
    assert!(is_fristabbruch(&fehler), "{fehler:?}");
}

/// Gegenrichtung zu LLH-2345: die Wiederholung einer markierten Anweisung bleibt ausgenommen.
#[tokio::test]
async fn neu_vorbereitete_markierte_anweisung_bleibt_ausgenommen() {
    let start = Instant::now();
    let anzahl = nach_schemaaenderung(
        Schemaaenderung::AndereVerbindung,
        &format!("{OHNE_FRIST} "),
        VIELE,
    )
    .await
    .unwrap();
    assert!(
        start.elapsed() > FRIST,
        "zu schnell, um die Frist zu prüfen"
    );
    assert_eq!(anzahl, VIELE as i64);
}

/// Eine Anweisung, deren Vorbereiten selbst den Progress-Handler aufruft: SQLite 3.54 prüft beim
/// Benennen gleichnamiger Spalten einer Unterabfrage (`sqlite3ProgressCheck`), nicht erst im
/// VM-Lauf. 1500 Spalten bleiben unter `SQLITE_MAX_COLUMN` (2000).
fn grosses_vorbereiten() -> String {
    let spalten = vec!["1 AS a"; 1500].join(", ");
    format!("SELECT count(*) FROM (SELECT {spalten})")
}

/// Voraussetzung des Wächters unten: das Vorbereiten von [`grosses_vorbereiten`] ruft den
/// Progress-Handler mehrfach auf. Sonst prüfte der Wächter nichts.
#[tokio::test]
async fn grosses_vorbereiten_ruft_den_progress_handler() {
    let aufrufe = pruefungen_beim_vorbereiten(&grosses_vorbereiten()).await;
    assert!(aufrufe >= 2, "{aufrufe}");
}

/// LLH-2344: Keine Vorgeschichte lässt eine Uhr stehen. Sonst bräche ein späteres großes
/// Vorbereiten, das den Progress-Handler aufruft, nach der Wartezeit fälschlich mit 503 ab.
/// Abgedeckt: gescheitertes (auch großes) Vorbereiten, Laufzeitfehler, Fristabbruch, fallen gelassener Stream,
/// Neulauf nach Schemawechsel einer anderen Verbindung (`SQLITE_SCHEMA`).
#[tokio::test]
async fn keine_vorgeschichte_laesst_eine_uhr_stehen() {
    let dir = tempfile::tempdir().unwrap();
    let pool = pool_mit_einer_verbindung(&dir).await;
    let andere = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(dir.path().join("eins.db"))
                .journal_mode(SqliteJournalMode::Wal),
        )
        .await
        .unwrap();
    sqlx::query("CREATE TABLE t(x)")
        .execute(&pool)
        .await
        .unwrap();
    let zaehlen = "SELECT count(*) FROM t";
    let _: i64 = sqlx::query_scalar(zaehlen).fetch_one(&pool).await.unwrap();

    // Vorbereiten scheitert.
    sqlx::query("SELECT * FROM gibt_es_nicht")
        .execute(&pool)
        .await
        .unwrap_err();
    // Laufzeitfehler.
    sqlx::query("SELECT abs(-9223372036854775808)")
        .execute(&pool)
        .await
        .unwrap_err();
    // Fristabbruch.
    let fehler = mit_haengeschutz(sqlx::query_scalar::<_, i64>(ENDLOS).fetch_one(&pool))
        .await
        .unwrap_err();
    assert!(is_fristabbruch(&fehler), "{fehler:?}");
    // Fallen gelassener Stream.
    {
        let mut zeilen = sqlx::query_scalar::<_, i64>(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c \
             WHERE x < 1000000000) SELECT x FROM c",
        )
        .fetch(&pool);
        assert_eq!(zeilen.try_next().await.unwrap(), Some(1));
    }
    // Neulauf der zwischengespeicherten Anweisung nach einem Schemawechsel.
    sqlx::query("CREATE TABLE neu(y)")
        .execute(&andere)
        .await
        .unwrap();
    let _: i64 = sqlx::query_scalar(zaehlen).fetch_one(&pool).await.unwrap();
    // Zuletzt ein großes Vorbereiten, das scheitert, nachdem es den Progress-Handler aufgerufen hat:
    // danach kommt kein `STMT` mehr, das eine dabei gestartete Uhr überschriebe.
    let sql = grosses_vorbereiten().replacen("count(*)", "gibt_es_nicht", 1);
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .execute(&pool)
        .await
        .unwrap_err();

    tokio::time::sleep(FRIST * 2).await;

    let anzahl: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(grosses_vorbereiten()))
        .fetch_one(&pool)
        .await
        .expect("großes Vorbereiten nach der Wartezeit darf nicht abbrechen");
    assert_eq!(anzahl, 1);
}
