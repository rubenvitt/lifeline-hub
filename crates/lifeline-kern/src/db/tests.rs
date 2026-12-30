//! Tests der Datenbankschicht: Migrationen, Pool und Pragmas.

use super::migrationstest::{
    altes_bild, bild_grundlage, konto_0438, migriere_bis, mitglied_0363, pool_bis, sha256_hex,
};
use super::*;
use sqlx::Row;

#[tokio::test]
async fn connect_enables_wal_and_foreign_keys() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let pool = connect(path.to_str().unwrap()).await.unwrap();

    let journal: String = sqlx::query("PRAGMA journal_mode;")
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
    assert_eq!(journal.to_lowercase(), "wal");

    let foreign_keys: i64 = sqlx::query("PRAGMA foreign_keys;")
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
    assert_eq!(foreign_keys, 1);
}

/// LFH-725: `secure_delete` ist ein Verbindungs-PRAGMA. Geprüft wird deshalb jede Verbindung,
/// die der Pool gleichzeitig hergibt, nicht nur die erste.
#[tokio::test]
async fn connect_setzt_secure_delete_auf_jeder_verbindung() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let pool = connect(path.to_str().unwrap()).await.unwrap();

    let mut verbindungen = Vec::new();
    for _ in 0..pool.options().get_max_connections() {
        verbindungen.push(pool.acquire().await.unwrap());
    }
    for conn in &mut verbindungen {
        let wert: i64 = sqlx::query_scalar("PRAGMA secure_delete;")
            .fetch_one(&mut **conn)
            .await
            .unwrap();
        assert_eq!(
            wert, 1,
            "secure_delete muss ON sein (1), nicht OFF (0) oder FAST (2)"
        );
    }
}

/// LFH-928: auch `journal_size_limit` ist ein Verbindungs-PRAGMA, deshalb jede Verbindung.
#[tokio::test]
async fn connect_begrenzt_den_wal_auf_jeder_verbindung() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let pool = connect(path.to_str().unwrap()).await.unwrap();

    let mut verbindungen = Vec::new();
    for _ in 0..pool.options().get_max_connections() {
        verbindungen.push(pool.acquire().await.unwrap());
    }
    for conn in &mut verbindungen {
        let wert: i64 = sqlx::query_scalar("PRAGMA journal_size_limit;")
            .fetch_one(&mut **conn)
            .await
            .unwrap();
        assert_eq!(wert, WAL_GRENZE_BYTES);
    }
}

/// Produktionsparität: der Datei-Pool der Tests überschreibt wie `connect`.
#[tokio::test]
async fn test_pool_datei_setzt_secure_delete() {
    let (_dir, pool) = test_pool_datei().await;
    let wert: i64 = sqlx::query_scalar("PRAGMA secure_delete;")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(wert, 1);
}

/// Die zwischen Testprozessen geteilte Vorlage (`vorlagen_datei`) ist dieselbe wie eine frische
/// Migration: gleiches Schema, gleiche Buchungen in `_sqlx_migrations`. Läuft der Test als
/// zweiter Prozess, liest `test_pool` die abgelegte Datei, und genau die wird hier verglichen.
#[tokio::test]
async fn test_pool_aus_der_vorlage_gleicht_einer_frischen_migration() {
    async fn stand(
        pool: &SqlitePool,
    ) -> (Vec<(String, String, Option<String>)>, Vec<(i64, Vec<u8>)>) {
        let schema = sqlx::query_as(
            "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' \
             ORDER BY type, name",
        )
        .fetch_all(pool)
        .await
        .unwrap();
        let buchungen =
            sqlx::query_as("SELECT version, checksum FROM _sqlx_migrations ORDER BY version")
                .fetch_all(pool)
                .await
                .unwrap();
        (schema, buchungen)
    }
    let frisch = leerer_test_pool().await;
    migrate(&frisch).await.unwrap();
    let vorlage = test_pool().await;
    assert!(
        vorlagen_datei().exists(),
        "test_pool legt seine Vorlage für die folgenden Testprozesse ab"
    );
    assert_eq!(stand(&vorlage).await, stand(&frisch).await);
}

#[tokio::test]
async fn connect_setzt_acquire_timeout() {
    // Regressionsschutz für `acquire_timeout`, über den PoolOptions-Getter statt durch
    // Erschöpfen
    // des Pools geprüft.
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let pool = connect(path.to_str().unwrap()).await.unwrap();

    assert_eq!(
        pool.options().get_acquire_timeout(),
        std::time::Duration::from_secs(10),
        "Produktions-Pool muss acquire_timeout explizit setzen (nicht den 30-s-Default)"
    );
}

/// LLH-2485: Scheitert das Einrichten jeder neuen Verbindung, meldete der Start nur
/// „pool timed out“. Der Fehler des Einrichtens selbst muss beim Aufrufer ankommen.
///
/// Mit der Frist des Servers, nicht der kurzen: in die Frist fällt auch das Öffnen der frischen
/// Datei, und das dauerte unter der Last der vollen Suite länger als 300 ms (LLH-2619). Dann lief
/// das Einrichten nie, und der Code meldete richtig „Öffnen hing“. Der Test dauert so lange wie
/// die Frist, weil sqlx das Einrichten bis dahin wiederholt.
#[tokio::test]
async fn erste_verbindung_nennt_den_fehler_des_einrichtens() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let fehler = oeffnen(path.to_str().unwrap(), POOL_FRIST, |_| {
        Box::pin(async { Err(sqlx::Error::Protocol("Lesefrist kaputt".into())) })
    })
    .await
    .expect_err("Einrichten scheitert immer");
    assert!(
        matches!(&fehler, sqlx::Error::Protocol(text) if text == "Lesefrist kaputt"),
        "erwartet den Fehler des Einrichtens, bekam: {fehler:?}"
    );
}

/// LLH-2485: Ein Einrichten, das nie fertig wird, nennt seine Phase statt „pool timed out“.
/// Frist des Servers wie oben: das Öffnen davor muss sicher hineinpassen (LLH-2619).
#[tokio::test]
async fn erste_verbindung_nennt_ein_haengendes_einrichten() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let fehler = oeffnen(path.to_str().unwrap(), POOL_FRIST, |_| {
        Box::pin(std::future::pending())
    })
    .await
    .expect_err("Einrichten hängt");
    assert_zeitueberschreitung(
        &fehler,
        POOL_FRIST,
        "das Einrichten der Verbindung (Lesefrist) hing",
    );
}

/// LLH-2485: Hängt schon das Öffnen der Datei (hier: eine fremde Verbindung hält die Datei
/// exklusiv, das Umstellen auf WAL wartet bis `busy_timeout`), nennt der Fehler diese Phase.
#[tokio::test]
async fn erste_verbindung_nennt_ein_haengendes_oeffnen() {
    use sqlx::{ConnectOptions, Executor};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let mut sperre = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Delete)
        .connect()
        .await
        .unwrap();
    sperre
        .execute("BEGIN EXCLUSIVE; CREATE TABLE gesperrt (x INTEGER);")
        .await
        .unwrap();

    let fehler = oeffnen(path.to_str().unwrap(), KURZE_POOL_FRIST, |_| {
        Box::pin(async { Ok(()) })
    })
    .await
    .expect_err("die Datei ist gesperrt");
    assert_zeitueberschreitung(
        &fehler,
        KURZE_POOL_FRIST,
        "das Öffnen der Datei (SQLite-Verbindung samt WAL und PRAGMAs) hing",
    );
    drop(sperre);
}

/// Kürzer als `busy_timeout` (5 s), damit die gesperrte Datei die Frist sicher reißt. Nur für
/// den Fall, in dem das Öffnen hängen SOLL: Unter Last braucht schon ein gewöhnliches Öffnen
/// länger (LLH-2619).
const KURZE_POOL_FRIST: std::time::Duration = std::time::Duration::from_millis(300);

fn assert_zeitueberschreitung(fehler: &sqlx::Error, frist: std::time::Duration, phase: &str) {
    match fehler {
        sqlx::Error::Io(io) => {
            assert_eq!(io.kind(), std::io::ErrorKind::TimedOut, "{io}");
            let text = io.to_string();
            let erwartet = format!(
                "erste Verbindung nicht binnen {} s bereit",
                frist.as_secs_f32()
            );
            assert!(text.contains(&erwartet), "{text}");
            assert!(text.ends_with(phase), "{text}");
        }
        sonst => panic!("erwartet Io(TimedOut) mit der Phase, bekam: {sonst:?}"),
    }
}

/// Jede Migrationsnummer genau einmal. Parallele Branches greifen gern zur selben Nummer; beim
/// Merge kollidiert das textuell nicht, erst beim Einspielen scheitert jeder DB-Test mit einer
/// Meldung ohne Dateinamen. Dieser Test nennt die Kollision — aber nur im eigenen Stand; gegen
/// den Ziel-Branch prüft `scripts/check-migrationen.sh` (LFH-658).
#[test]
fn migrationsnummern_sind_eindeutig() {
    let mut je_nummer: std::collections::BTreeMap<i64, Vec<String>> = Default::default();
    for m in sqlx::migrate!("../../migrations").iter() {
        je_nummer
            .entry(m.version)
            .or_default()
            .push(m.description.to_string());
    }
    let doppelt: Vec<String> = je_nummer
        .iter()
        .filter(|(_, namen)| namen.len() > 1)
        .map(|(nummer, namen)| format!("{nummer:04}: {}", namen.join(", ")))
        .collect();
    assert!(
        doppelt.is_empty(),
        "Migrationsnummer mehrfach vergeben — eine davon auf die nächste freie Nummer \
             umlegen: {doppelt:?}"
    );
}

/// sqlx 0.9 spielt eine kleinere Version, die nach einer größeren auftaucht, still nach. Darauf
/// ruht die Regel „anhängen, nicht einschieben“ aus `scripts/check-migrationen.sh`, die einzige
/// Stelle, die den Einschub bemerkt. Wird sqlx hier strenger, ist dieser Test rot und die Regel
/// neu zu bewerten.
#[tokio::test]
async fn sqlx_spielt_eingeschobene_kleinere_version_still_nach() {
    use sqlx::migrate::{Migration, MigrationType, Migrator};
    use sqlx::SqlSafeStr;
    use std::borrow::Cow;

    fn migration(version: i64, sql: &'static str) -> Migration {
        Migration::new(
            version,
            Cow::Borrowed("einschub"),
            MigrationType::Simple,
            sql.into_sql_str(),
            false,
        )
    }
    let v1 = migration(1, "CREATE TABLE eingeschoben (id INTEGER);");
    let v2 = migration(2, "CREATE TABLE zuerst (id INTEGER);");

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(SqliteConnectOptions::new().filename(":memory:"))
        .await
        .unwrap();

    let versionen = || async {
        sqlx::query_scalar::<_, i64>("SELECT version FROM _sqlx_migrations ORDER BY version")
            .fetch_all(&pool)
            .await
            .unwrap()
    };

    let nur_v2 = Migrator {
        migrations: Cow::Owned(vec![v2.clone()]),
        ..Migrator::DEFAULT
    };
    nur_v2.run(&pool).await.expect("v2 allein");
    assert_eq!(versionen().await, vec![2]);

    let beide = Migrator {
        migrations: Cow::Owned(vec![v1, v2]),
        ..Migrator::DEFAULT
    };
    beide
        .run(&pool)
        .await
        .expect("sqlx meldet den Einschub nicht als Fehler");

    assert_eq!(
        versionen().await,
        vec![1, 2],
        "v1 wurde nach v2 nachgespielt"
    );
    sqlx::query("SELECT id FROM eingeschoben")
        .fetch_all(&pool)
        .await
        .expect("die eingeschobene Migration ist angewendet");
}

/// Eine Datenbank mit allen Migrationen vor `0151` und den übergebenen Benutzernamen.
async fn benutzer_vor_0151(namen: &[&str]) -> SqlitePool {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(SqliteConnectOptions::new().filename(":memory:"))
        .await
        .unwrap();
    let vorher: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version < 151)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor 0151");
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    for name in namen {
        sqlx::query(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                 VALUES (1, 'X', ?, 'h')",
        )
        .bind(name)
        .execute(&pool)
        .await
        .unwrap();
    }
    pool
}

/// LFH-981: Zwei Namen, die sich nur in der Schreibweise unterscheiden, brechen `0151` mit
/// einer lesbaren Meldung ab, und keiner wird umbenannt.
#[tokio::test]
async fn migration_0151_bricht_bei_kollision_mit_klarer_meldung_ab() {
    let pool = benutzer_vor_0151(&["max", "Max", "moritz"]).await;

    let fehler = migrate(&pool).await.unwrap_err().to_string();
    assert!(
        fehler.contains("Benutzernamen kollidieren ohne Groß-/Kleinschreibung"),
        "Meldung muss die Kollision nennen, war: {fehler}"
    );

    let namen: Vec<String> =
        sqlx::query_scalar("SELECT benutzername FROM benutzer ORDER BY benutzername")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(namen, ["Max", "max", "moritz"], "nichts still umbenannt");
}

/// Ohne Kollision läuft `0151` durch, und danach ist `Max` neben `max` vergeben.
#[tokio::test]
async fn migration_0151_macht_namen_ohne_schreibweise_eindeutig() {
    let pool = benutzer_vor_0151(&["max", "Moritz"]).await;
    migrate(&pool)
        .await
        .expect("ohne Kollision läuft 0151 durch");

    let err = sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'X', 'MAX', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap_err();
    assert!(
        matches!(&err, sqlx::Error::Database(e) if e.is_unique_violation()),
        "MAX neben max muss die Eindeutigkeit verletzen, war: {err:?}"
    );
}

/// LLH-1111 (`0184`): Die Rollen-Vorgabe des Stabs wandert je Einsatz und je Organisation auf
/// die Lagebesprechung, die Ausblendung nicht; ohne Stab-Rolle entsteht keine Zeile.
#[tokio::test]
async fn migration_0184_uebernimmt_nur_die_stab_rolle() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    // Ohne `foreign_keys`: die Vorgaben brauchen hier keinen echten Einsatz.
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    let vorher: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version < 184)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor 0184");
    // Migrationen schalten Fremdschlüssel selbst wieder ein; die Vorgaben hier brauchen keinen
    // echten Einsatz und keine Organisation.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'stab', 1, 'fuehrungskraft'), (2, 'stab', 0, NULL), \
                    (3, 'stab', 0, 'admin'), (4, 'etb', 1, 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO org_modul_einstellung (org_id, modul_key, benoetigte_rolle) \
             VALUES (1, 'stab', 'fuehrungskraft'), (2, 'stab', NULL), (3, 'etb', 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();

    // Nur bis 0184: 0185 deutet die gespeicherte `1` danach zu „erbt“ (NULL) um.
    Migrator {
        migrations: Cow::Owned(
            sqlx::migrate!("../../migrations")
                .iter()
                .filter(|m| m.version <= 184)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("0184 läuft durch");

    let einsatz: Vec<(i64, i64, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, sichtbar, benoetigte_rolle FROM einsatz_modul_override \
             WHERE modul_key = 'lagebesprechung' ORDER BY einsatz_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, 1, Some("fuehrungskraft".to_string())),
            // Stab war ausgeblendet UND beschränkt: die Rolle wandert, sichtbar wird 1.
            (3, 1, Some("admin".to_string())),
        ]
    );
    let org: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT org_id, benoetigte_rolle FROM org_modul_einstellung \
             WHERE modul_key = 'lagebesprechung' ORDER BY org_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(org, [(1, Some("fuehrungskraft".to_string()))]);
}

/// LLH-1179 (`0185`): Eine gespeicherte `1` im Einsatz-Override wird zu „erbt“ (`NULL`), denn
/// bisher gab es keine Ebene darüber; eine `0` bleibt eine Ausblendung, die Rolle bleibt.
/// Org-Vorgaben tragen danach eine leere Sichtbarkeit (= sichtbar).
#[tokio::test]
async fn migration_0185_macht_die_sichtbarkeit_erblich() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    let vorher: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version < 185)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor 0185");
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override \
                (einsatz_id, modul_key, sichtbar, benoetigte_rolle, geaendert_at, geaendert_von) \
             VALUES (1, 'stab', 1, 'fuehrungskraft', '2026-10-01 10:00:00', 7), \
                    (1, 'meldungen', 0, NULL, NULL, NULL), \
                    (2, 'etb', 0, 'admin', NULL, NULL)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO org_modul_einstellung (org_id, modul_key, benoetigte_rolle) \
             VALUES (1, 'stab', 'fuehrungskraft')",
    )
    .execute(&pool)
    .await
    .unwrap();

    // Genau bis 0185: spätere Migrationen (0186 kopiert die Stab-Rolle auf das Fernmeldewesen)
    // träfen die Vorgaben ohne echten Einsatz bei eingeschalteten Fremdschlüsseln.
    let bis: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version <= 185)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(bis),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("0185 läuft durch");

    let einsatz: Vec<(
        i64,
        String,
        Option<i64>,
        Option<String>,
        Option<String>,
        Option<i64>,
    )> = sqlx::query_as(
        "SELECT einsatz_id, modul_key, sichtbar, benoetigte_rolle, geaendert_at, \
                        geaendert_von \
                 FROM einsatz_modul_override ORDER BY einsatz_id, modul_key",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, "meldungen".into(), Some(0), None, None, None),
            (
                1,
                "stab".into(),
                None,
                Some("fuehrungskraft".into()),
                Some("2026-10-01 10:00:00".into()),
                Some(7)
            ),
            (2, "etb".into(), Some(0), Some("admin".into()), None, None),
        ]
    );
    let org: Vec<(String, Option<i64>)> =
        sqlx::query_as("SELECT modul_key, sichtbar FROM org_modul_einstellung")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(org, [("stab".to_string(), None)]);

    // Eine neue Zeile ohne Sichtbarkeit erbt: kein DEFAULT 1 mehr. Die Migration schaltet die
    // Fremdschlüssel wieder ein; Einsatz 3 gibt es hier nicht.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, benoetigte_rolle) \
             VALUES (3, 'chat', 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let neu: Option<i64> =
        sqlx::query_scalar("SELECT sichtbar FROM einsatz_modul_override WHERE einsatz_id = 3")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(neu, None);
}

/// LLH-1180 (`0186`): Die Rollen-Vorgabe des Stabs wandert je Einsatz und je Organisation auf
/// das Fernmeldewesen, die Ausblendung nicht; ohne Stab-Rolle entsteht keine Zeile. Die neue
/// Zeile erbt die Sichtbarkeit (`NULL`, LLH-1179): eine `1` überstimmte eine spätere
/// Ausblendung durch die Organisation.
#[tokio::test]
async fn migration_0186_uebernimmt_nur_die_stab_rolle() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    let vorher: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version < 186)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor 0186");
    // Migrationen schalten Fremdschlüssel selbst wieder ein; die Vorgaben hier brauchen keinen
    // echten Einsatz und keine Organisation.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'stab', NULL, 'fuehrungskraft'), (2, 'stab', 0, NULL), \
                    (3, 'stab', 0, 'admin'), (4, 'etb', NULL, 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO org_modul_einstellung (org_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'stab', NULL, 'fuehrungskraft'), (2, 'stab', 0, NULL), \
                    (3, 'etb', NULL, 'admin'), (4, 'stab', 0, 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();

    // Genau bis 0186: `infotelefon_modul` schriebe die Vorgaben ohne echten Einsatz bei
    // wieder eingeschalteten Fremdschlüsseln neu.
    Migrator {
        migrations: Cow::Owned(
            sqlx::migrate!("../../migrations")
                .iter()
                .filter(|m| m.version <= 186)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("0186 läuft durch");

    let einsatz: Vec<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, sichtbar, benoetigte_rolle FROM einsatz_modul_override \
             WHERE modul_key = 'fernmeldewesen' ORDER BY einsatz_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, None, Some("fuehrungskraft".to_string())),
            // Stab war ausgeblendet UND beschränkt: die Rolle wandert, die Sichtbarkeit erbt.
            (3, None, Some("admin".to_string())),
        ]
    );
    let org: Vec<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT org_id, sichtbar, benoetigte_rolle FROM org_modul_einstellung \
             WHERE modul_key = 'fernmeldewesen' ORDER BY org_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        org,
        [
            (1, None, Some("fuehrungskraft".to_string())),
            (4, None, Some("admin".to_string())),
        ]
    );
}

/// LLH-1034: `evakuierung` übernimmt jede Vorgabe von `betreuung` vollständig (Rolle und
/// Sichtbarkeit), andere Module bleiben unberührt.
#[tokio::test]
async fn migration_0224_spiegelt_betreuung_auf_evakuierung() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    let vorher: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version < 224)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor 0224");
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'betreuung', NULL, 'fuehrungskraft'), (2, 'betreuung', 0, NULL), \
                    (3, 'betreuung', 1, 'admin'), (4, 'etb', 0, 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO org_modul_einstellung (org_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'betreuung', 0, NULL), (2, 'etb', NULL, 'admin'), \
                    (3, 'betreuung', NULL, 'einsatzfuehrung')",
    )
    .execute(&pool)
    .await
    .unwrap();

    migrate(&pool).await.expect("0224 läuft durch");

    let einsatz: Vec<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, sichtbar, benoetigte_rolle FROM einsatz_modul_override \
             WHERE modul_key = 'evakuierung' ORDER BY einsatz_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, None, Some("fuehrungskraft".to_string())),
            (2, Some(0), None),
            (3, Some(1), Some("admin".to_string())),
        ]
    );
    let org: Vec<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT org_id, sichtbar, benoetigte_rolle FROM org_modul_einstellung \
             WHERE modul_key = 'evakuierung' ORDER BY org_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        org,
        [
            (1, Some(0), None),
            (3, None, Some("einsatzfuehrung".to_string()))
        ]
    );
    // Die Quelle bleibt unverändert.
    let betreuung: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_modul_override WHERE modul_key = 'betreuung'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(betreuung, 3);
}

/// i6k6mzed (Migration `infotelefon_modul`, design.md D3/D4): `infotelefon` übernimmt jede
/// Vorgabe von `stab` vollständig (Rolle und Sichtbarkeit) am Einsatz, an der Organisation und
/// in den Einsatz-Vorlagen; danach gibt es in keiner der drei Tabellen eine Zeile `stab` mehr.
/// Andere Module bleiben unberührt. Die Nummer wandert beim Umlegen (LFH-1014), deshalb über
/// den Namen.
#[tokio::test]
async fn migration_0302_uebernimmt_stab_freigaben_fuer_infotelefon() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    let alle = sqlx::migrate!("../../migrations");
    let nummer = alle
        .iter()
        .find(|m| m.description == "infotelefon modul")
        .expect("Migration infotelefon_modul")
        .version;
    let vorher: Vec<_> = alle
        .iter()
        .filter(|m| m.version < nummer)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor infotelefon_modul");
    // Die Vorgaben hier brauchen keinen echten Einsatz, keine Organisation und keine Vorlage.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'stab', NULL, 'fuehrungskraft'), (2, 'stab', 0, NULL), \
                    (3, 'stab', 1, 'admin'), (4, 'etb', 0, 'admin')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO org_modul_einstellung (org_id, modul_key, sichtbar, benoetigte_rolle) \
             VALUES (1, 'stab', 0, NULL), (2, 'etb', NULL, 'admin'), \
                    (3, 'stab', NULL, 'einsatzfuehrung')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_vorlage_modul_aus (vorlage_id, modul_key) \
             VALUES (1, 'stab'), (1, 'tiere'), (2, 'tiere')",
    )
    .execute(&pool)
    .await
    .unwrap();

    migrate(&pool).await.expect("infotelefon_modul läuft durch");

    let einsatz: Vec<(i64, String, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, modul_key, sichtbar, benoetigte_rolle FROM einsatz_modul_override \
             ORDER BY einsatz_id, modul_key",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, "infotelefon".into(), None, Some("fuehrungskraft".into())),
            // Ausgeblendet bleibt ausgeblendet: wer den Stab nicht sah, sieht das
            // Informationstelefon nicht.
            (2, "infotelefon".into(), Some(0), None),
            (3, "infotelefon".into(), Some(1), Some("admin".into())),
            (4, "etb".into(), Some(0), Some("admin".into())),
        ]
    );
    let org: Vec<(i64, String, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT org_id, modul_key, sichtbar, benoetigte_rolle FROM org_modul_einstellung \
             ORDER BY org_id, modul_key",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        org,
        [
            (1, "infotelefon".into(), Some(0), None),
            (2, "etb".into(), None, Some("admin".into())),
            (
                3,
                "infotelefon".into(),
                None,
                Some("einsatzfuehrung".into())
            ),
        ]
    );
    let vorlagen: Vec<(i64, String)> = sqlx::query_as(
        "SELECT vorlage_id, modul_key FROM einsatz_vorlage_modul_aus \
             ORDER BY vorlage_id, modul_key",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        vorlagen,
        [
            (1, "infotelefon".into()),
            (1, "tiere".into()),
            // Eine Vorlage, die den Stab zeigte, zeigt auch das Informationstelefon.
            (2, "tiere".into()),
        ]
    );
}

/// LLH-1053 (Migration `zeitdarstellung`): Aus „Zeitformat“ wird „Zeitdarstellung“. 24h/12h hatte nie Wirkung,
/// deshalb fallen die Altwerte an Einsatz und Organisation auf NULL (= Vorgabe, taktisch).
#[tokio::test]
async fn migration_zeitdarstellung_setzt_altes_zeitformat_auf_vorgabe() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .unwrap();
    // Die Nummer wandert beim Umlegen (LFH-1014), deshalb über den Namen.
    let alle = sqlx::migrate!("../../migrations");
    let nummer = alle
        .iter()
        .find(|m| m.description == "zeitdarstellung")
        .expect("Migration zeitdarstellung")
        .version;
    let vorher: Vec<_> = alle
        .iter()
        .filter(|m| m.version < nummer)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor zeitdarstellung");
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_einstellungen (einsatz_id, zeitformat, zeitzone) \
             VALUES (1, '12h', 'Europe/Berlin'), (2, NULL, NULL)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO org_einstellungen (org_id, zeitformat) VALUES (1, '24h')")
        .execute(&pool)
        .await
        .unwrap();

    migrate(&pool).await.expect("zeitdarstellung läuft durch");

    let einsatz: Vec<(i64, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, zeitdarstellung, zeitzone FROM einsatz_einstellungen \
             ORDER BY einsatz_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einsatz,
        [
            (1, None, Some("Europe/Berlin".to_string())),
            (2, None, None)
        ],
        "Altwert weg, die übrigen Konventionen bleiben"
    );
    let org: Option<String> =
        sqlx::query_scalar("SELECT zeitdarstellung FROM org_einstellungen WHERE org_id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(org, None);
}

/// Das Abbild in [`test_pool`] muss dieselbe Datenbank liefern wie eine frische Migration.
/// Verglichen werden der vollständige Schema-Text (Tabellen, Indizes, Trigger, FTS-Schatten)
/// und die Migrationsbuchhaltung.
#[tokio::test]
async fn test_pool_gleicht_einer_frisch_migrierten_db() {
    async fn schema(pool: &SqlitePool) -> Vec<(String, String, Option<String>)> {
        sqlx::query_as(
            "SELECT type, name, sql FROM sqlite_master \
                 WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }
    async fn migrationen(pool: &SqlitePool) -> Vec<(i64, Vec<u8>)> {
        sqlx::query_as("SELECT version, checksum FROM _sqlx_migrations ORDER BY version")
            .fetch_all(pool)
            .await
            .unwrap()
    }

    let frisch = leerer_test_pool().await;
    migrate(&frisch).await.unwrap();
    let aus_vorlage = test_pool().await;

    assert_eq!(schema(&aus_vorlage).await, schema(&frisch).await);
    let m = migrationen(&aus_vorlage).await;
    assert_eq!(m, migrationen(&frisch).await);
    assert_eq!(m.len(), sqlx::migrate!("../../migrations").iter().count());
}

/// Jeder Aufruf ist eine eigene Datenbank; geteilt wird nur das Abbild. `foreign_keys` muss das
/// Einspielen überleben, sonst liefen alle FK-Prüfungen der Suite still ins Leere.
#[tokio::test]
async fn test_pool_ist_je_aufruf_isoliert_und_prueft_foreign_keys() {
    let a = test_pool().await;
    let b = test_pool().await;
    sqlx::query("INSERT INTO app_meta (key, value) VALUES ('nur_in_a', 'x')")
        .execute(&a)
        .await
        .unwrap();
    let in_b: i64 = sqlx::query_scalar("SELECT count(*) FROM app_meta WHERE key = 'nur_in_a'")
        .fetch_one(&b)
        .await
        .unwrap();
    assert_eq!(
        in_b, 0,
        "Schreiben in einen Test-Pool darf den nächsten nicht erreichen"
    );

    let fk: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
        .fetch_one(&b)
        .await
        .unwrap();
    assert_eq!(fk, 1);
}

#[tokio::test]
async fn migrations_create_app_meta() {
    let pool = test_pool().await;
    let value: String =
        sqlx::query_scalar("SELECT value FROM app_meta WHERE key = 'schema_initialized'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(value, "1");
}

#[tokio::test]
async fn test_pool_datei_ist_wal_und_haelt_mehrere_verbindungen() {
    // Prod-Parität: WAL an und mehr als eine Verbindung gleichzeitig — genau das kann
    // `test_pool()` nicht.
    let (_dir, pool) = test_pool_datei().await;

    let mut conn_a = pool.acquire().await.expect("erste Verbindung");
    let mut conn_b = pool
        .acquire()
        .await
        .expect("zweite Verbindung gleichzeitig");

    let journal: String = sqlx::query_scalar("PRAGMA journal_mode;")
        .fetch_one(&mut *conn_a)
        .await
        .unwrap();
    assert_eq!(journal.to_lowercase(), "wal");
    // Beide Verbindungen sind wirklich gleichzeitig nutzbar (kein max_connections(1)-Block):
    let eins: i64 = sqlx::query_scalar("SELECT 1")
        .fetch_one(&mut *conn_b)
        .await
        .unwrap();
    assert_eq!(eins, 1);
}

#[tokio::test]
async fn test_pool_datei_deckt_read_then_write_busy_auf() {
    // Selbstcheck: auf der Datei-/WAL-Konfiguration wird die read-then-write-Upgrade-Kollision
    // als
    // SQLITE_BUSY sichtbar.
    let (_dir, pool) = test_pool_datei().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Halter')")
        .execute(&pool)
        .await
        .unwrap();

    // Writer B hält den WAL-Write-Lock (BEGIN IMMEDIATE + realer Write).
    let mut tx_b = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    sqlx::query("UPDATE organisation SET name = 'B' WHERE id = 1")
        .execute(&mut *tx_b)
        .await
        .unwrap();

    // Reader→Writer A: deferred BEGIN, SELECT, dann Write → Upgrade unter gehaltenem Writer ⇒
    // sofortiges SQLITE_BUSY (der busy_timeout greift beim Lock-Upgrade nicht).
    let mut tx_a = pool.begin().await.unwrap();
    let _: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisation")
        .fetch_one(&mut *tx_a)
        .await
        .unwrap();
    let res = sqlx::query("UPDATE organisation SET name = 'A' WHERE id = 1")
        .execute(&mut *tx_a)
        .await;

    assert!(
        res.is_err(),
        "read-then-write-Upgrade unter gehaltenem Writer muss BUSY liefern, nicht still gelingen"
    );
}

#[tokio::test]
async fn auth_migration_creates_tables_and_constraints() {
    let pool = test_pool().await;

    // Organisation + Benutzer anlegen funktioniert.
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Max Muster', 'max', 'hash')",
    )
    .execute(&pool)
    .await
    .unwrap();

    // Default-Rolle ist 'keiner', aktiv ist 1.
    let (rolle, aktiv): (String, i64) =
        sqlx::query_as("SELECT system_rolle, aktiv FROM benutzer WHERE benutzername = 'max'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(rolle, "keiner");
    assert_eq!(aktiv, 1);

    // CHECK-Constraint lehnt ungültige Rolle ab.
    let bad_rolle = sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle) \
             VALUES (1, 'X', 'x', 'h', 'superadmin')",
    )
    .execute(&pool)
    .await;
    assert!(
        bad_rolle.is_err(),
        "ungültige system_rolle muss abgelehnt werden"
    );

    // UNIQUE-Constraint lehnt doppelten Benutzernamen ab.
    let dup = sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Zweiter Max', 'max', 'h')",
    )
    .execute(&pool)
    .await;
    assert!(dup.is_err(), "doppelter benutzername muss abgelehnt werden");
}

#[tokio::test]
async fn einsatz_migration_creates_tables_and_constraints() {
    let pool = test_pool().await;

    // org_rolle: Default ist 'keine'.
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let org_rolle: String =
        sqlx::query_scalar("SELECT org_rolle FROM benutzer WHERE benutzername = 'leit'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(org_rolle, "keine");

    // org_rolle-CHECK lehnt ungültigen Wert ab.
    let bad_org = sqlx::query("UPDATE benutzer SET org_rolle = 'chef' WHERE benutzername = 'leit'")
        .execute(&pool)
        .await;
    assert!(
        bad_org.is_err(),
        "ungültige org_rolle muss abgelehnt werden"
    );

    // Einsatz anlegen: status-Default ist 'aktiv'.
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Sturmlage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let status: String = sqlx::query_scalar("SELECT status FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(status, "aktiv");

    // status-CHECK lehnt ungültigen Wert ab.
    let bad_status = sqlx::query("UPDATE einsatz SET status = 'pausiert' WHERE id = ?")
        .bind(einsatz_id)
        .execute(&pool)
        .await;
    assert!(
        bad_status.is_err(),
        "ungültiger status muss abgelehnt werden"
    );

    // Mitgliedschaft anlegen + einsatz_rolle-CHECK.
    let benutzer_id: i64 =
        sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'leit'")
            .fetch_one(&pool)
            .await
            .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'einsatzleitung')",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .execute(&pool)
    .await
    .unwrap();

    let bad_rolle = sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'haeuptling')",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .execute(&pool)
    .await;
    assert!(
        bad_rolle.is_err(),
        "ungültige einsatz_rolle muss abgelehnt werden"
    );

    // PK (einsatz_id, benutzer_id) verhindert Doppel-Mitgliedschaft.
    let dup = sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'beobachter')",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .execute(&pool)
    .await;
    assert!(
        dup.is_err(),
        "doppelte Mitgliedschaft muss abgelehnt werden"
    );
}

#[tokio::test]
async fn einsatzdaten_migration_legt_spalten_und_unique_index_an() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    // einsatzart-Default ist 'realeinsatz'; angelegt_at hat den Migrations-Default '' (neue
    // Zeilen
    // bekommen den Wert erst in `repo::anlegen`).
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, begonnen_at) \
             VALUES (1, 'Lage', '2026-05-23 09:00:00') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let (art, angelegt): (String, String) =
        sqlx::query_as("SELECT einsatzart, angelegt_at FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(art, "realeinsatz");
    assert_eq!(
        angelegt, "",
        "neue Zeile: angelegt_at = '' bis repo::anlegen es setzt"
    );

    // einsatzart-CHECK lehnt ungültigen Wert ab.
    let bad = sqlx::query("UPDATE einsatz SET einsatzart = 'quatsch' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await;
    assert!(bad.is_err(), "ungültige einsatzart muss abgelehnt werden");

    // Mehrere NULL-Einsatznummern sind erlaubt (Bestand).
    sqlx::query("INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A'), (1, 'B')")
        .execute(&pool)
        .await
        .unwrap();

    // Erste manuelle Nummer ok, Dublette in derselben Org → Unique-Verstoß.
    sqlx::query("UPDATE einsatz SET einsatznummer_intern = '2026-001' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let dup = sqlx::query("INSERT INTO einsatz (org_id, bezeichnung, einsatznummer_intern) VALUES (1, 'C', '2026-001')")
            .execute(&pool)
            .await;
    assert!(
        dup.is_err(),
        "doppelte Einsatznummer je Org muss abgelehnt werden"
    );
}

#[tokio::test]
async fn etb_migration_legt_tabelle_und_fts_an() {
    let pool = test_pool().await;

    // Org + Benutzer + Einsatz als Voraussetzung anlegen.
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // Eintrag einfügen (ereigniszeit Pflicht, received_at Default).
    sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 1, 'meldung', 'Deich bei km 12 instabil', 1, '2026-05-23 10:00:00')",
    )
    .bind(einsatz_id)
    .execute(&pool)
    .await
    .unwrap();

    // received_at wurde per Default gesetzt.
    let received: String =
        sqlx::query_scalar("SELECT received_at FROM etb_eintrag WHERE lfd_nr = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(!received.is_empty());

    // typ-CHECK lehnt ungültigen Wert ab.
    let bad_typ = sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 2, 'geschwafel', 'x', 1, '2026-05-23 10:00:00')",
    )
    .bind(einsatz_id)
    .execute(&pool)
    .await;
    assert!(bad_typ.is_err(), "ungültiger typ muss abgelehnt werden");

    // UNIQUE(einsatz_id, lfd_nr) verhindert doppelte lfd_nr.
    let dup = sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 1, 'lage', 'y', 1, '2026-05-23 10:00:00')",
    )
    .bind(einsatz_id)
    .execute(&pool)
    .await;
    assert!(dup.is_err(), "doppelte lfd_nr muss abgelehnt werden");

    // FTS5-Trigger hat den Eintrag indiziert: Volltextsuche findet ihn.
    let treffer: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag_fts WHERE etb_eintrag_fts MATCH 'Deich'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(treffer, 1, "FTS5-Trigger muss den Eintrag indizieren");
}

#[tokio::test]
async fn etb_client_id_migration_partieller_unique() {
    // client_id trägt die Offline-Idempotenz. Der UNIQUE-Index ist partiell (`WHERE client_id
    // IS
    // NOT NULL`), damit die vielen NULL-Einträge nicht kollidieren.
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let e1: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'B') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    async fn ins(
        pool: &SqlitePool,
        einsatz_id: i64,
        lfd_nr: i64,
        client_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
                "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit, client_id) \
                 VALUES (?, ?, 'meldung', 'x', 1, '2026-05-23 10:00:00', ?)",
            )
            .bind(einsatz_id)
            .bind(lfd_nr)
            .bind(client_id)
            .execute(pool)
            .await
            .map(|_| ())
    }

    // (a) client_id ist speicherbar.
    ins(&pool, e1, 1, Some("u1")).await.unwrap();
    // (b) gleiche (einsatz_id, client_id) → UNIQUE-Verletzung (Idempotenz-Backstop).
    assert!(
        ins(&pool, e1, 2, Some("u1")).await.is_err(),
        "doppelte client_id im selben Einsatz muss abgelehnt werden"
    );
    // (c) NULL kollidiert nie (partieller Index nimmt NULL aus).
    ins(&pool, e1, 3, None).await.unwrap();
    ins(&pool, e1, 4, None).await.unwrap();
    // (d) dieselbe client_id in einem ANDEREN Einsatz ist erlaubt (per-Einsatz-eindeutig).
    ins(&pool, e2, 1, Some("u1")).await.unwrap();
}

#[tokio::test]
async fn betreuung_client_id_migration_partieller_unique() {
    // Stand- und Belegungsmeldungen tragen denselben Idempotenzschlüssel — je Meldereihe
    // eindeutig
    // pro Einsatz, NULL beliebig oft.
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut einsaetze = Vec::new();
    for name in ["A", "B"] {
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id",
        )
        .bind(name)
        .fetch_one(&pool)
        .await
        .unwrap();
        let etb: i64 = sqlx::query_scalar(
            "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
                 VALUES (?, 1, 'meldung', 'x', 1, '2026-09-24 10:00:00') RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        let bezirk: i64 = sqlx::query_scalar(
            "INSERT INTO evakuierungsbezirk \
                    (einsatz_id, bezeichnung, plan_personen, plan_erhebung, angelegt_von_id) \
                 VALUES (?, 'Uferstraße', 100, 'gezaehlt', 1) RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        let stelle: i64 = sqlx::query_scalar(
            "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
                 VALUES (?, 'Turnhalle', 'betreuungsstelle', 1) RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        einsaetze.push((e, etb, bezirk, stelle));
    }

    async fn stand(
        pool: &SqlitePool,
        (e, etb, bezirk, _): (i64, i64, i64, i64),
        client_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO evakuierung_stand (bezirk_id, einsatz_id, evakuiert, erhebung, \
                    zeitpunkt_at, erfasst_von_id, etb_eintrag_id, client_id) \
                 VALUES (?, ?, 5, 'gezaehlt', '2026-09-24 10:00:00', 1, ?, ?)",
        )
        .bind(bezirk)
        .bind(e)
        .bind(etb)
        .bind(client_id)
        .execute(pool)
        .await
        .map(|_| ())
    }
    async fn belegung(
        pool: &SqlitePool,
        (e, etb, _, stelle): (i64, i64, i64, i64),
        client_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO betreuungsstelle_belegung (stelle_id, einsatz_id, belegt, \
                    zeitpunkt_at, erfasst_von_id, etb_eintrag_id, client_id) \
                 VALUES (?, ?, 5, '2026-09-24 10:00:00', 1, ?, ?)",
        )
        .bind(stelle)
        .bind(e)
        .bind(etb)
        .bind(client_id)
        .execute(pool)
        .await
        .map(|_| ())
    }

    let (a, b) = (einsaetze[0], einsaetze[1]);
    stand(&pool, a, Some("s1")).await.unwrap();
    assert!(
        stand(&pool, a, Some("s1")).await.is_err(),
        "Stand-Dublette im Einsatz"
    );
    stand(&pool, a, None).await.unwrap();
    stand(&pool, a, None).await.unwrap();
    stand(&pool, b, Some("s1")).await.unwrap();

    belegung(&pool, a, Some("b1")).await.unwrap();
    assert!(
        belegung(&pool, a, Some("b1")).await.is_err(),
        "Belegungs-Dublette im Einsatz"
    );
    belegung(&pool, a, None).await.unwrap();
    belegung(&pool, a, None).await.unwrap();
    belegung(&pool, b, Some("b1")).await.unwrap();
    // Getrennte Reihen, getrennte Indizes: derselbe Schlüssel in der anderen Reihe kollidiert nicht.
    belegung(&pool, a, Some("s1")).await.unwrap();
}

#[tokio::test]
async fn verpflegung_ausgabe_client_id_migration_partieller_unique() {
    // LFH-688: Ausgaben tragen den Idempotenzschlüssel je Einsatz, nicht je Zeitfenster
    // (design.md D1) — NULL beliebig oft.
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut fenster = Vec::new();
    for name in ["A", "A", "B"] {
        let e: i64 = match fenster.last() {
            Some(&(e, _)) if name == "A" => e,
            _ => sqlx::query_scalar(
                "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id",
            )
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap(),
        };
        let zf: i64 = sqlx::query_scalar(
            "INSERT INTO verpflegung_zeitfenster (einsatz_id, bezeichnung, von_at, bis_at, \
                    bedarf_kraefte, bedarf_betreute, bedarf_weitere, angelegt_von_id) \
                 VALUES (?, 'Mittag', '2026-09-24 12:00:00', '2026-09-24 13:00:00', 10, 0, 0, 1) \
                 RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        fenster.push((e, zf));
    }

    async fn ausgabe(
        pool: &SqlitePool,
        (e, zf): (i64, i64),
        client_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO verpflegung_ausgabe (einsatz_id, zeitfenster_id, zeitpunkt_at, \
                    menge, erfasst_von_id, client_id) \
                 VALUES (?, ?, '2026-09-24 12:10:00', 5, 1, ?)",
        )
        .bind(e)
        .bind(zf)
        .bind(client_id)
        .execute(pool)
        .await
        .map(|_| ())
    }

    let (mittag_a, abend_a, mittag_b) = (fenster[0], fenster[1], fenster[2]);
    assert_eq!(mittag_a.0, abend_a.0, "zwei Zeitfenster im selben Einsatz");
    ausgabe(&pool, mittag_a, Some("v1")).await.unwrap();
    assert!(
        ausgabe(&pool, mittag_a, Some("v1")).await.is_err(),
        "Dublette im selben Zeitfenster"
    );
    assert!(
        ausgabe(&pool, abend_a, Some("v1")).await.is_err(),
        "Schlüssel gilt je Einsatz, auch über Zeitfenster hinweg"
    );
    ausgabe(&pool, mittag_a, None).await.unwrap();
    ausgabe(&pool, mittag_a, None).await.unwrap();
    ausgabe(&pool, mittag_b, Some("v1")).await.unwrap();
}

#[tokio::test]
async fn etb_fts_wird_bei_cascade_delete_bereinigt() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 1, 'meldung', 'Sandsack-Nachschub', 1, '2026-05-23 10:00:00')",
    )
    .bind(einsatz_id)
    .execute(&pool)
    .await
    .unwrap();

    // Einsatz löschen → CASCADE entfernt den Eintrag; AFTER DELETE-Trigger bereinigt FTS.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .execute(&pool)
        .await
        .unwrap();

    let treffer: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag_fts WHERE etb_eintrag_fts MATCH 'Sandsack'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        treffer, 0,
        "FTS-Index muss nach Cascade-Delete bereinigt sein"
    );
}

#[tokio::test]
async fn stichwort_vorschlag_migration_legt_tabelle_mit_unique_an() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    sqlx::query("INSERT INTO einsatz_stichwort_vorschlag (org_id, text) VALUES (1, 'H1')")
        .execute(&pool)
        .await
        .unwrap();

    // UNIQUE(org_id, text): Dublette je Org abgelehnt.
    let dup =
        sqlx::query("INSERT INTO einsatz_stichwort_vorschlag (org_id, text) VALUES (1, 'H1')")
            .execute(&pool)
            .await;
    assert!(
        dup.is_err(),
        "doppeltes Stichwort je Org muss abgelehnt werden"
    );

    // sortier-Default ist 0.
    let sortier: i64 =
        sqlx::query_scalar("SELECT sortier FROM einsatz_stichwort_vorschlag WHERE text = 'H1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(sortier, 0);
}

#[tokio::test]
async fn fahrzeug_migration_constraints() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    // dienststatus-Default ist 'in_dienst'.
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let (status, signal): (String, i64) =
        sqlx::query_as("SELECT dienststatus, sondersignal FROM fahrzeug WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(status, "in_dienst");
    assert_eq!(signal, 0);

    // dienststatus-CHECK lehnt ungültigen Wert ab.
    let bad = sqlx::query("UPDATE fahrzeug SET dienststatus = 'kaputt' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await;
    assert!(
        bad.is_err(),
        "ungültiger dienststatus muss abgelehnt werden"
    );

    // Partieller Unique-Index: doppelter Funkrufname unter aktiven verboten.
    let dup = sqlx::query("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1')")
        .execute(&pool)
        .await;
    assert!(
        dup.is_err(),
        "doppelter aktiver Funkrufname je Org muss abgelehnt werden"
    );

    // Außer Dienst gestellt → Name wieder frei.
    sqlx::query("UPDATE fahrzeug SET dienststatus = 'ausser_dienst' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let wieder = sqlx::query("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1')")
        .execute(&pool)
        .await;
    assert!(
        wieder.is_ok(),
        "Name eines außer Dienst gestellten Fahrzeugs muss frei sein"
    );
}

#[tokio::test]
async fn fahrzeug_status_migration_constraints_und_seed() {
    let pool = test_pool().await;
    // Org nach der Migration angelegt → der Migrations-Seed greift nicht (neue Orgs seedet
    // `bootstrap_admin`).
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    // kategorie-CHECK.
    let bad_kat = sqlx::query(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie) VALUES (1, 'X', 'quatsch')",
    )
    .execute(&pool)
    .await;
    assert!(
        bad_kat.is_err(),
        "ungültige kategorie muss abgelehnt werden"
    );

    // fms_anker-CHECK (0..=9).
    let bad_fms = sqlx::query(
            "INSERT INTO fahrzeug_status (org_id, label, kategorie, fms_anker) VALUES (1, 'Y', 'gebunden', 12)",
        )
        .execute(&pool)
        .await;
    assert!(
        bad_fms.is_err(),
        "fms_anker außerhalb 0..=9 muss abgelehnt werden"
    );

    // aktiv-Default ist 1, sortier-Default 0.
    sqlx::query(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie) VALUES (1, 'frei', 'verfuegbar')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let (aktiv, sortier): (i64, i64) =
        sqlx::query_as("SELECT aktiv, sortier FROM fahrzeug_status WHERE label = 'frei'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktiv, 1);
    assert_eq!(sortier, 0);

    // UNIQUE(org_id, label).
    let dup = sqlx::query(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie) VALUES (1, 'frei', 'gebunden')",
    )
    .execute(&pool)
    .await;
    assert!(dup.is_err(), "doppeltes label je Org muss abgelehnt werden");
}

#[tokio::test]
async fn einsatz_fahrzeug_migration_constraints() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let fz: i64 = sqlx::query_scalar(
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // Stamm-Disposition.
    sqlx::query(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, fahrzeug_id, snap_funkrufname) \
             VALUES (?, ?, 'Florian 1')",
    )
    .bind(einsatz)
    .bind(fz)
    .execute(&pool)
    .await
    .unwrap();

    // UNIQUE(einsatz_id, fahrzeug_id): dasselbe Stamm-Fahrzeug nicht doppelt.
    let dup = sqlx::query(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, fahrzeug_id, snap_funkrufname) \
             VALUES (?, ?, 'Florian 1')",
    )
    .bind(einsatz)
    .bind(fz)
    .execute(&pool)
    .await;
    assert!(
        dup.is_err(),
        "dasselbe Stamm-Fahrzeug doppelt im Einsatz muss abgelehnt werden"
    );

    // Mehrere Ad-hoc (fahrzeug_id NULL) erlaubt — NULL ist in SQLite-UNIQUE verschieden.
    sqlx::query(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'FW Extern 1')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'FW Extern 2')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let anzahl: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_fahrzeug WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(anzahl, 3, "1 Stamm + 2 Ad-hoc");

    // Einsatz löschen → CASCADE entfernt die Dispositionszeilen.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_fahrzeug")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "CASCADE muss Dispositionszeilen entfernen");
}

#[tokio::test]
async fn einsatzabschnitt_migration_legt_tabelle_und_cascade_an() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // Oberste Ebene + Unterabschnitt.
    let oben: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO einsatzabschnitt (einsatz_id, ueber_abschnitt_id, name) VALUES (?, ?, 'Nord-1')")
            .bind(einsatz).bind(oben).execute(&pool).await.unwrap();

    // sortier-Default 0, angelegt_at gesetzt.
    let (sortier, angelegt): (i64, String) =
        sqlx::query_as("SELECT sortier, angelegt_at FROM einsatzabschnitt WHERE name = 'Nord'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(sortier, 0);
    assert!(!angelegt.is_empty());

    // CASCADE: Einsatz löschen entfernt die Abschnitte.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatzabschnitt")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "CASCADE muss Abschnitte entfernen");
}

#[tokio::test]
async fn einheit_typ_migration_constraints_und_nullable_soll() {
    let pool = test_pool().await;
    // Org nach der Migration → der Migrations-Seed greift nicht.
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    // Soll vollständig.
    sqlx::query("INSERT INTO einheit_typ (org_id, label, soll_fuehrer, soll_unterfuehrer, soll_mannschaft) VALUES (1, 'Zug', 1, 3, 18)")
            .execute(&pool).await.unwrap();
    // Soll komplett NULL (z. B. Sonstige).
    sqlx::query("INSERT INTO einheit_typ (org_id, label) VALUES (1, 'Sonstige')")
        .execute(&pool)
        .await
        .unwrap();
    let (aktiv, sortier): (i64, i64) =
        sqlx::query_as("SELECT aktiv, sortier FROM einheit_typ WHERE label = 'Sonstige'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (aktiv, sortier),
        (1, 0),
        "aktiv-Default 1, sortier-Default 0"
    );

    // UNIQUE(org_id, label).
    let dup = sqlx::query("INSERT INTO einheit_typ (org_id, label) VALUES (1, 'Zug')")
        .execute(&pool)
        .await;
    assert!(dup.is_err(), "doppeltes label je Org muss abgelehnt werden");
}

#[tokio::test]
async fn einsatz_einheit_migration_referenzen_und_cascade() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let typ: i64 = sqlx::query_scalar(
        "INSERT INTO einheit_typ (org_id, label) VALUES (1, 'Zug') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();

    // Einheit mit beiden Referenzen + Selbstreferenz (Unter-Einheit).
    let zug: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, abschnitt_id, typ_id, name) VALUES (?, ?, ?, '1. Zug') RETURNING id",
        ).bind(einsatz).bind(abschnitt).bind(typ).fetch_one(&pool).await.unwrap();
    sqlx::query("INSERT INTO einsatz_einheit (einsatz_id, ueber_einheit_id, name) VALUES (?, ?, 'Gruppe Florian 1')")
            .bind(einsatz).bind(zug).execute(&pool).await.unwrap();

    let (sortier, angelegt): (i64, String) =
        sqlx::query_as("SELECT sortier, angelegt_at FROM einsatz_einheit WHERE name = '1. Zug'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(sortier, 0);
    assert!(!angelegt.is_empty());

    // CASCADE über Einsatz.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_einheit")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "CASCADE muss Einheiten entfernen");
}

#[tokio::test]
async fn einheit_mitgliedschaft_migration_fk_spalte_default_null() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // Neue Dispozeile: einheit_id ist standardmäßig NULL (freie Kraft).
    let ep: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Extern') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einheit_id: Option<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_personal WHERE id = ?")
            .bind(ep)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(einheit_id, None);

    // Zuordnen auf eine Einheit funktioniert.
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Trupp') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_personal SET einheit_id = ? WHERE id = ?")
        .bind(einheit)
        .bind(ep)
        .execute(&pool)
        .await
        .unwrap();

    // Auch an einsatz_fahrzeug existiert die Spalte.
    let ef: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'Florian 1') RETURNING id",
        ).bind(einsatz).fetch_one(&pool).await.unwrap();
    sqlx::query("UPDATE einsatz_fahrzeug SET einheit_id = ? WHERE id = ?")
        .bind(einheit)
        .bind(ef)
        .execute(&pool)
        .await
        .unwrap();
    let zuordnung: Option<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ?")
            .bind(ef)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(zuordnung, Some(einheit));
}

#[tokio::test]
async fn migration_0010_bis_0013_legen_personal_schema_an() {
    let pool = test_pool().await;
    // Tabellen existieren (leeres SELECT wirft nicht).
    for tabelle in [
        "personal",
        "qualifikation",
        "personal_qualifikation",
        "personal_status",
        "einsatz_personal",
    ] {
        let sql = format!("SELECT COUNT(*) FROM {tabelle}");
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(&*sql))
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 0, "{tabelle} startet leer (keine Org auf test_pool)");
    }
}

#[tokio::test]
async fn qualifikation_und_personal_status_schema_akzeptiert_einfuegungen() {
    let pool = test_pool().await;
    // Org nach den Migrationen → der Seed greift nicht; geprüft wird nur, dass ein manuell
    // geseedeter Eintrag einfügbar ist.
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO qualifikation (org_id, label, sortier) VALUES (1, 'Sanitäter', 10)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO personal_status (org_id, label, kategorie, sortier) VALUES (1, 'verfügbar', 'verfuegbar', 10)")
            .execute(&pool).await.unwrap();
    let q: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM qualifikation WHERE org_id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    let s: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM personal_status WHERE org_id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!((q, s), (1, 1));
}

#[tokio::test]
async fn personal_schema_constraints() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();

    // Partieller Unique-Index idx_personal_personalnummer: gleiche Personalnummer
    // je Org unter aktiven (in_dienst) Personen verboten.
    let p1: i64 = sqlx::query_scalar(
            "INSERT INTO personal (org_id, name, personalnummer) VALUES (1, 'Anna', 'P-100') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
    let dup = sqlx::query(
        "INSERT INTO personal (org_id, name, personalnummer) VALUES (1, 'Bert', 'P-100')",
    )
    .execute(&pool)
    .await;
    assert!(
        dup.is_err(),
        "doppelte aktive Personalnummer je Org muss abgelehnt werden"
    );

    // Außer Dienst gestellt → Nummer wieder frei.
    sqlx::query("UPDATE personal SET dienststatus = 'ausser_dienst' WHERE id = ?")
        .bind(p1)
        .execute(&pool)
        .await
        .unwrap();
    let wieder = sqlx::query(
        "INSERT INTO personal (org_id, name, personalnummer) VALUES (1, 'Cara', 'P-100')",
    )
    .execute(&pool)
    .await;
    assert!(
        wieder.is_ok(),
        "Nummer einer außer Dienst gestellten Person muss frei sein"
    );

    // Einsatz als Voraussetzung für einsatz_personal.
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let person: i64 =
        sqlx::query_scalar("INSERT INTO personal (org_id, name) VALUES (1, 'Dora') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();

    // Stamm-Person disponieren.
    sqlx::query(
        "INSERT INTO einsatz_personal (einsatz_id, personal_id, snap_name) VALUES (?, ?, 'Dora')",
    )
    .bind(einsatz)
    .bind(person)
    .execute(&pool)
    .await
    .unwrap();

    // UNIQUE(einsatz_id, personal_id): dieselbe Stamm-Person nicht doppelt.
    let dup = sqlx::query(
        "INSERT INTO einsatz_personal (einsatz_id, personal_id, snap_name) VALUES (?, ?, 'Dora')",
    )
    .bind(einsatz)
    .bind(person)
    .execute(&pool)
    .await;
    assert!(
        dup.is_err(),
        "dieselbe Stamm-Person doppelt im Einsatz muss abgelehnt werden"
    );

    // Mehrere Ad-hoc (personal_id NULL) erlaubt — NULL ist in SQLite-UNIQUE verschieden.
    sqlx::query("INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Extern 1')")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Extern 2')")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let anzahl: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_personal WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(anzahl, 3, "1 Stamm + 2 Ad-hoc");

    // Einsatz löschen → CASCADE entfernt die Dispositionszeilen.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_personal")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "CASCADE muss Dispositionszeilen entfernen");
}

#[tokio::test]
async fn einsatz_tier_migration_legt_tabelle_und_constraints_an() {
    let pool = test_pool().await;

    // Setup: Org, Benutzer, Einsatz, eine Person (als Halter-FK-Ziel).
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let person_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, 1, 1) RETURNING id",
    )
    .bind(einsatz_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    // Gültiges Tier (Status-Default 'aktiv', spezies gesetzt).
    let tier_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_tier (einsatz_id, registrier_nr, spezies, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'hund', 1, 1) RETURNING id",
        ).bind(einsatz_id).fetch_one(&pool).await.unwrap();
    let status: String = sqlx::query_scalar("SELECT status FROM einsatz_tier WHERE id = ?")
        .bind(tier_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(status, "aktiv", "Status-Default ist aktiv");

    // spezies-CHECK lehnt ungültigen Wert ab.
    let bad_spezies = sqlx::query(
            "INSERT INTO einsatz_tier (einsatz_id, registrier_nr, spezies, erfasst_von, geaendert_von) \
             VALUES (?, 2, 'dinosaurier', 1, 1)",
        ).bind(einsatz_id).execute(&pool).await;
    assert!(
        bad_spezies.is_err(),
        "ungültige spezies muss abgelehnt werden"
    );

    // status-CHECK lehnt ungültigen Wert ab.
    let bad_status = sqlx::query("UPDATE einsatz_tier SET status = 'gestohlen' WHERE id = ?")
        .bind(tier_id)
        .execute(&pool)
        .await;
    assert!(
        bad_status.is_err(),
        "ungültiger status muss abgelehnt werden"
    );

    // Halter-XOR-CHECK: beide gesetzt → Insert-Fehler.
    let bad_halter = sqlx::query(
            "INSERT INTO einsatz_tier \
                (einsatz_id, registrier_nr, spezies, halter_person_id, halter_kontakt, erfasst_von, geaendert_von) \
             VALUES (?, 3, 'katze', ?, 'Frau Müller', 1, 1)",
        ).bind(einsatz_id).bind(person_id).execute(&pool).await;
    assert!(
        bad_halter.is_err(),
        "halter_person_id UND halter_kontakt gleichzeitig muss abgelehnt werden"
    );

    // Abschluss-CHECK: status='abgeschlossen' ohne abschluss_grund → Fehler.
    let bad_abschluss =
        sqlx::query("UPDATE einsatz_tier SET status = 'abgeschlossen' WHERE id = ?")
            .bind(tier_id)
            .execute(&pool)
            .await;
    assert!(
        bad_abschluss.is_err(),
        "abgeschlossen ohne abschluss_grund muss abgelehnt werden"
    );

    // Mit abschluss_grund erlaubt.
    sqlx::query(
            "UPDATE einsatz_tier SET status = 'abgeschlossen', abschluss_grund = 'uebergabe_tierarzt' WHERE id = ?",
        ).bind(tier_id).execute(&pool).await.unwrap();

    // UNIQUE (einsatz_id, registrier_nr): doppelte Nummer je Einsatz → Fehler.
    let dup = sqlx::query(
            "INSERT INTO einsatz_tier (einsatz_id, registrier_nr, spezies, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'hund', 1, 1)",
        ).bind(einsatz_id).execute(&pool).await;
    assert!(
        dup.is_err(),
        "doppelte registrier_nr je Einsatz muss abgelehnt werden"
    );
}

// --- Schaden: Constraints ---

/// Legt Org, Benutzer, Einsatz per rohem SQL an und liefert (benutzer_id, einsatz_id).
async fn schaden_setup(pool: &sqlx::SqlitePool) -> (i64, i64) {
    sqlx::query("INSERT INTO organisation (name) VALUES ('O')")
        .execute(pool)
        .await
        .unwrap();
    let benutzer_id: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, \
                system_rolle, org_rolle) \
             VALUES (1, 'A', 'a', 'x', 'keiner', 'keine') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, status) \
             VALUES (1, 'L', 'aktiv') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    (benutzer_id, einsatz_id)
}

async fn schaden_insert_min(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
    extra_spalten: &str,
    extra_werte: &str,
) -> Result<sqlx::sqlite::SqliteQueryResult, sqlx::Error> {
    let sql = format!(
            "INSERT INTO einsatz_schaden \
                (einsatz_id, registrier_nr, typ, ausmass, ort, erfasst_von, geaendert_von{extra_spalten}) \
             VALUES ({einsatz_id}, 1, 'sachschaden', 'gering', 'Hauptstr. 1', {benutzer_id}, {benutzer_id}{extra_werte})"
        );
    sqlx::query(sqlx::AssertSqlSafe(&*sql)).execute(pool).await
}

#[tokio::test]
async fn schaden_minimal_insert_ok() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    schaden_insert_min(&pool, e, b, "", "")
        .await
        .expect("Minimal-Insert muss gehen");
}

#[tokio::test]
async fn schaden_geschaedigt_xor_check() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let p: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, status, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'betroffen', ?, ?) RETURNING id")
            .bind(e).bind(b).bind(b).fetch_one(&pool).await.unwrap();
    let res = schaden_insert_min(
        &pool,
        e,
        b,
        ", geschaedigt_person_id, geschaedigt_kontakt",
        &format!(", {p}, 'Herr Meier'"),
    )
    .await;
    assert!(
        res.is_err(),
        "FK UND Freitext gleichzeitig muss vom CHECK abgelehnt werden"
    );
}

#[tokio::test]
async fn schaden_status_uebergeben_braucht_adressat() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let res = schaden_insert_min(&pool, e, b, ", status", ", 'uebergeben'").await;
    assert!(
        res.is_err(),
        "status='uebergeben' ohne uebergeben_an muss CHECK verletzen"
    );
}

#[tokio::test]
async fn schaden_status_abgeschlossen_braucht_grund() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let res = schaden_insert_min(&pool, e, b, ", status", ", 'abgeschlossen'").await;
    assert!(
        res.is_err(),
        "status='abgeschlossen' ohne abschluss_grund muss CHECK verletzen"
    );
}

#[tokio::test]
async fn schaden_registrier_nr_unique_je_einsatz() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    schaden_insert_min(&pool, e, b, "", "").await.unwrap();
    let res = schaden_insert_min(&pool, e, b, "", "").await;
    assert!(
        res.is_err(),
        "UNIQUE(einsatz_id, registrier_nr) muss greifen"
    );
}

// --- Schaden: Geschädigt-Exklusivität (Migration 0033) ---

/// Legt eine Einsatzkraft (einsatz_personal, Ad-hoc) an und liefert deren id.
/// einsatz_id + snap_name sind NOT NULL; personal_id darf NULL sein (Ad-hoc extern).
async fn schaden_personal(pool: &sqlx::SqlitePool, einsatz_id: i64) -> i64 {
    sqlx::query_scalar(
            "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Einsatzkraft A') RETURNING id",
        )
        .bind(einsatz_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn schaden_geschaedigt_personal_einzeln_ok() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let ep = schaden_personal(&pool, e).await;
    schaden_insert_min(&pool, e, b, ", geschaedigt_personal_id", &format!(", {ep}"))
        .await
        .expect("einzelne Einsatzkraft als Geschädigter muss gehen");
}

#[tokio::test]
async fn schaden_geschaedigt_organisation_einzeln_ok() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    // organisation id 1 wird in schaden_setup angelegt.
    schaden_insert_min(&pool, e, b, ", geschaedigt_organisation_id", ", 1")
        .await
        .expect("einzelne eigene Organisation als Geschädigter muss gehen");
}

#[tokio::test]
async fn schaden_geschaedigt_person_und_personal_check() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let p: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, status, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'betroffen', ?, ?) RETURNING id")
            .bind(e).bind(b).bind(b).fetch_one(&pool).await.unwrap();
    let ep = schaden_personal(&pool, e).await;
    let res = schaden_insert_min(
        &pool,
        e,
        b,
        ", geschaedigt_person_id, geschaedigt_personal_id",
        &format!(", {p}, {ep}"),
    )
    .await;
    assert!(
        res.is_err(),
        "Person UND Einsatzkraft gleichzeitig muss vom CHECK abgelehnt werden"
    );
}

#[tokio::test]
async fn schaden_geschaedigt_personal_und_organisation_check() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let ep = schaden_personal(&pool, e).await;
    let res = schaden_insert_min(
        &pool,
        e,
        b,
        ", geschaedigt_personal_id, geschaedigt_organisation_id",
        &format!(", {ep}, 1"),
    )
    .await;
    assert!(
        res.is_err(),
        "Einsatzkraft UND Organisation gleichzeitig muss vom CHECK abgelehnt werden"
    );
}

#[tokio::test]
async fn schaden_geschaedigt_organisation_und_kontakt_check() {
    let pool = test_pool().await;
    let (b, e) = schaden_setup(&pool).await;
    let res = schaden_insert_min(
        &pool,
        e,
        b,
        ", geschaedigt_organisation_id, geschaedigt_kontakt",
        ", 1, 'Stadtwerke'",
    )
    .await;
    assert!(
        res.is_err(),
        "Organisation UND Freitext gleichzeitig muss vom CHECK abgelehnt werden"
    );
}

// --- Migration 0062: uhs-FK-Integrität nach Daten-Bereinigung ---
//
// Nach der vollen Migrationskette (inkl. des 0082-Rebuilds) ist `uhs` mit ihren eingehenden
// FKs nutzbar: uhs, uhs_platz und person_uhs_belegung lassen sich einfügen und lesen. Die
// CHECK-Ablehnung prüft `migration_0082_uhs_typ_check_ohne_bereitstellungsraum`.
#[tokio::test]
async fn migration_0062_uhs_fk_integritaet_nach_datenbereinigung() {
    let pool = test_pool().await;

    // Minimale Stammdaten anlegen (alle NOT-NULL-FKs).
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let benutzer_id: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leiter', 'leiter', 'hash') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Testlage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // uhs anlegen.
    let uhs_id: i64 = sqlx::query_scalar(
        "INSERT INTO uhs \
             (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'behandlungsplatz', 'BHP 1', ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .bind(benutzer_id)
    .fetch_one(&pool)
    .await
    .expect("uhs-Einfügen muss nach Migration funktionieren");

    // uhs_platz anlegen: FK uhs_platz.uhs_id → uhs(id) muss greifen.
    let platz_id: i64 = sqlx::query_scalar(
        "INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) \
             VALUES (?, 'bett', 'Bett 1') RETURNING id",
    )
    .bind(uhs_id)
    .fetch_one(&pool)
    .await
    .expect("uhs_platz-Einfügen mit FK auf uhs muss funktionieren");

    // einsatz_person anlegen (für person_uhs_belegung.person_id).
    let ep_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person \
             (einsatz_id, registrier_nr, status, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'betroffen', ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .bind(benutzer_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    // person_uhs_belegung anlegen: FK .uhs_id → uhs(id) NOT NULL muss greifen.
    sqlx::query(
        "INSERT INTO person_uhs_belegung \
             (einsatz_id, person_id, uhs_id, platz_id, art, erfasst_von) \
             VALUES (?, ?, ?, ?, 'eintritt', ?)",
    )
    .bind(einsatz_id)
    .bind(ep_id)
    .bind(uhs_id)
    .bind(platz_id)
    .bind(benutzer_id)
    .execute(&pool)
    .await
    .expect("person_uhs_belegung mit FK auf uhs muss funktionieren");

    // Alle drei Zeilen müssen existieren und FK-konsistent sein.
    let uhs_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uhs WHERE id = ?")
        .bind(uhs_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(uhs_count, 1, "uhs-Zeile muss nach Migration vorhanden sein");

    let platz_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uhs_platz WHERE uhs_id = ?")
        .bind(uhs_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(platz_count, 1, "uhs_platz-Zeile muss FK auf uhs tragen");

    let belegung_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM person_uhs_belegung WHERE uhs_id = ?")
            .bind(uhs_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        belegung_count, 1,
        "person_uhs_belegung-Zeile muss FK auf uhs tragen"
    );
}

// --- Migration 0082: uhs-typ-CHECK ohne 'bereitstellungsraum' ---
//
// Der no-tx-Rebuild lehnt 'bereitstellungsraum' auch auf DB-Ebene ab und erhält die
// eingehenden FKs, lat/lon und beide Indizes.
#[tokio::test]
async fn migration_0082_uhs_typ_check_ohne_bereitstellungsraum() {
    let pool = test_pool().await;

    // Minimale Stammdaten (alle NOT-NULL-FKs von uhs).
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let benutzer_id: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leiter', 'leiter', 'hash') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Testlage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();

    // 1) Alle vier gültigen Typen werden akzeptiert.
    for (i, typ) in [
        "patientenablage",
        "behandlungsplatz",
        "verletztensammelstelle",
        "sonstige",
    ]
    .iter()
    .enumerate()
    {
        sqlx::query(
            "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
                 VALUES (?, ?, ?, ?, ?)",
        )
        .bind(einsatz_id)
        .bind(typ)
        .bind(format!("UHS {i}"))
        .bind(benutzer_id)
        .bind(benutzer_id)
        .execute(&pool)
        .await
        .unwrap_or_else(|e| panic!("gültiger typ '{typ}' muss akzeptiert werden: {e}"));
    }

    // 2) Der CHECK lehnt 'bereitstellungsraum' auf DB-Ebene ab.
    let bad = sqlx::query(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'bereitstellungsraum', 'BR 1', ?, ?)",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .bind(benutzer_id)
    .execute(&pool)
    .await;
    assert!(
        bad.is_err(),
        "typ='bereitstellungsraum' muss der DB-CHECK jetzt ablehnen"
    );

    // 3) lat/lon (Zusatzspalten aus 0034) überleben den Rebuild inhaltlich.
    let uhs_id: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von, lat, lon) \
             VALUES (?, 'behandlungsplatz', 'BHP Geo', ?, ?, 52.5, 13.4) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .bind(benutzer_id)
    .fetch_one(&pool)
    .await
    .expect("lat/lon-Spalten müssen nach dem Rebuild existieren");
    let (lat, lon): (Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT lat, lon FROM uhs WHERE id = ?")
            .bind(uhs_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (lat, lon),
        (Some(52.5), Some(13.4)),
        "lat/lon müssen erhalten bleiben"
    );

    // 4) Eingehende FKs bleiben intakt: uhs_platz + person_uhs_belegung nutzbar.
    let platz_id: i64 = sqlx::query_scalar(
            "INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES (?, 'bett', 'Bett 1') RETURNING id",
        )
        .bind(uhs_id)
        .fetch_one(&pool)
        .await
        .expect("uhs_platz-FK auf das rebuildete uhs muss greifen");
    let ep_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, status, erfasst_von, geaendert_von) \
             VALUES (?, 1, 'betroffen', ?, ?) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .bind(benutzer_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    sqlx::query(
            "INSERT INTO person_uhs_belegung (einsatz_id, person_id, uhs_id, platz_id, art, erfasst_von) \
             VALUES (?, ?, ?, ?, 'eintritt', ?)",
        )
        .bind(einsatz_id)
        .bind(ep_id)
        .bind(uhs_id)
        .bind(platz_id)
        .bind(benutzer_id)
        .execute(&pool)
        .await
        .expect("person_uhs_belegung-FK auf das rebuildete uhs muss greifen");

    // 5) Beide Indizes wurden nach dem Table-Rebuild neu angelegt.
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'uhs' \
             AND name IN ('idx_uhs_einsatz', 'idx_uhs_abschnitt') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        vec![
            "idx_uhs_abschnitt".to_string(),
            "idx_uhs_einsatz".to_string()
        ],
        "beide uhs-Indizes müssen nach dem Rebuild existieren"
    );

    // 6) FK-Konsistenz gesamthaft: kein dangling FK nach dem Rebuild.
    let fk_verletzungen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        fk_verletzungen, 0,
        "PRAGMA foreign_key_check muss nach dem Rebuild leer sein"
    );
}

// --- Migration 0119: lage_zone-Rebuild für den Zonentyp 'evakuierungsbezirk' ---
//
// Geprüft an einer Zone, die VOR dem Rebuild existiert (auf der leeren Vorlage bliebe ein
// Kopierfehler unsichtbar): sie übersteht den Umbau samt gefahrengebiet_id und ansicht_id, die
// Indizes sind die alten plus der neue, kein FK hängt, und der neue Typ ist einfügbar.
#[tokio::test]
async fn migration_0119_lage_zone_rebuild_erhaelt_zeilen_und_indizes() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    let bis = |version: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version <= version)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    };
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    bis(118).run(&pool).await.expect("Migrationen bis 0118");

    let indizes = || async {
        sqlx::query_scalar::<_, String>(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'lage_zone' \
                 AND sql IS NOT NULL ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = indizes().await;

    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let g: i64 = sqlx::query_scalar(
        "INSERT INTO gefahrengebiet (einsatz_id, erstellt_von) VALUES (?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let a: i64 = sqlx::query_scalar(
        "INSERT INTO karten_ansicht (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let geo = r#"{"type":"Polygon","coordinates":[[[8,50],[8.1,50],[8.1,50.1],[8,50]]]}"#;
    let z: i64 = sqlx::query_scalar(
        "INSERT INTO lage_zone (einsatz_id, typ, geometrie_typ, geometrie, label, notiz, \
                erstellt_von, gefahrengebiet_id, ansicht_id) \
             VALUES (?, 'gefahrengebiet', 'Polygon', ?, 'Chlorwolke', 'Wind West', ?, ?, ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(geo)
    .bind(b)
    .bind(g)
    .bind(a)
    .fetch_one(&pool)
    .await
    .unwrap();
    let vor_dem_umbau: (
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        i64,
        Option<i64>,
        Option<i64>,
        String,
    ) = sqlx::query_as(
        "SELECT typ, geometrie_typ, geometrie, label, notiz, erstellt_von, \
                        gefahrengebiet_id, ansicht_id, erstellt_at FROM lage_zone WHERE id = ?",
    )
    .bind(z)
    .fetch_one(&pool)
    .await
    .unwrap();

    bis(119)
        .run(&pool)
        .await
        .expect("0119 läuft auf einer DB mit Bestand");

    let nach_dem_umbau: (
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        i64,
        Option<i64>,
        Option<i64>,
        String,
    ) = sqlx::query_as(
        "SELECT typ, geometrie_typ, geometrie, label, notiz, erstellt_von, \
                        gefahrengebiet_id, ansicht_id, erstellt_at FROM lage_zone WHERE id = ?",
    )
    .bind(z)
    .fetch_one(&pool)
    .await
    .expect("die Zone behält ihre id");
    assert_eq!(
        nach_dem_umbau, vor_dem_umbau,
        "Zeile übersteht den Rebuild unverändert"
    );

    let mut erwartet = vorher.clone();
    erwartet.push("idx_lage_zone_evakuierungsbezirk".to_string());
    erwartet.sort();
    assert_eq!(indizes().await, erwartet, "alte Indizes plus der neue");

    let fk: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 0, "kein hängender Fremdschlüssel nach dem Rebuild");

    sqlx::query(
        "INSERT INTO lage_zone (einsatz_id, typ, geometrie_typ, geometrie, erstellt_von) \
             VALUES (?, 'evakuierungsbezirk', 'Polygon', ?, ?)",
    )
    .bind(e)
    .bind(geo)
    .bind(b)
    .execute(&pool)
    .await
    .expect("der neue Typ steht im CHECK");
    let unbekannt = sqlx::query(
        "INSERT INTO lage_zone (einsatz_id, typ, geometrie_typ, geometrie, erstellt_von) \
             VALUES (?, 'quatsch', 'Polygon', ?, ?)",
    )
    .bind(e)
    .bind(geo)
    .bind(b)
    .execute(&pool)
    .await;
    assert!(unbekannt.is_err(), "der CHECK lehnt weiter Unbekanntes ab");
}

// Deckt den Sicherheitsnetz-Zweig von 0082 ab (UPDATE 'bereitstellungsraum' → 'sonstige' vor
// dem Copy). Auf der leeren Vorlage greift er nie; eine reale DB mit einer solchen Zeile bräche
// ohne ihn am neuen CHECK. Hier läuft die echte Migration (include_str!) gegen genau diese
// Alt-DB.
#[tokio::test]
async fn migration_0082_sicherheitsnetz_bereinigt_altzeile_vor_rebuild() {
    // Isolierter Pool ohne FK-Zwang: die FKs von 0082 zeigen auf hier fehlende Tabellen.
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .expect("In-Memory-Pool");

    // uhs im alten Stand (CHECK erlaubt noch 'bereitstellungsraum', + lat/lon), ohne
    // FK-Klauseln.
    sqlx::query(
            "CREATE TABLE uhs ( \
                id            INTEGER PRIMARY KEY AUTOINCREMENT, \
                einsatz_id    INTEGER NOT NULL, \
                abschnitt_id  INTEGER, \
                typ           TEXT    NOT NULL \
                              CHECK (typ IN ('patientenablage','behandlungsplatz', \
                                             'verletztensammelstelle','bereitstellungsraum','sonstige')), \
                bezeichnung   TEXT    NOT NULL, \
                standort      TEXT, \
                notiz         TEXT, \
                status        TEXT    NOT NULL DEFAULT 'geplant' \
                              CHECK (status IN ('geplant','aktiv','aufgeloest')), \
                erfasst_at    TEXT    NOT NULL DEFAULT '', \
                erfasst_von   INTEGER NOT NULL, \
                geaendert_at  TEXT    NOT NULL DEFAULT '', \
                geaendert_von INTEGER NOT NULL, \
                storniert_at  TEXT, \
                lat           REAL, \
                lon           REAL, \
                UNIQUE (einsatz_id, bezeichnung) \
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

    // Alt-Zeile mit dem inzwischen verbotenen Wert + Geo (muss den Rebuild überleben).
    sqlx::query(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von, lat, lon) \
             VALUES (1, 'bereitstellungsraum', 'BR alt', 1, 1, 48.1, 11.5)",
    )
    .execute(&pool)
    .await
    .unwrap();

    // Die echte Migration 0082 anwenden (Multi-Statement inkl. PRAGMA-Toggle und Rebuild).
    let migration =
        include_str!("../../../../migrations/0082_uhs_typ_check_ohne_bereitstellungsraum.sql");
    sqlx::raw_sql(migration)
        .execute(&pool)
        .await
        .expect("0082 muss auf einer DB mit Alt-Zeile durchlaufen (Sicherheitsnetz greift)");

    // Zeile erhalten, auf 'sonstige' migriert, Geo intakt.
    let (typ, lat, lon): (String, Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT typ, lat, lon FROM uhs WHERE bezeichnung = 'BR alt'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        typ, "sonstige",
        "Alt-Zeile muss auf 'sonstige' migriert sein"
    );
    assert_eq!(
        (lat, lon),
        (Some(48.1), Some(11.5)),
        "lat/lon der Alt-Zeile müssen den Rebuild überleben"
    );

    // Kein Rest mehr mit dem verbotenen Wert.
    let rest: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM uhs WHERE typ = 'bereitstellungsraum'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        rest, 0,
        "nach 0082 darf keine 'bereitstellungsraum'-Zeile verbleiben"
    );
}

#[tokio::test]
async fn migration_0083_legt_auth_provider_schema_an() {
    let pool = test_pool().await;

    // auth_provider-Tabelle existiert und ist leer (Override-Tabelle, kein Reconcile).
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_provider")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);

    // Neue benutzer-Spalten sind vorhanden (Query würde sonst fehlschlagen).
    let cols: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM pragma_table_info('benutzer') \
             WHERE name IN ('oidc_subject','oidc_issuer','totp_secret','totp_aktiviert')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(cols, 4, "vier neue benutzer-Spalten erwartet");

    // Kind-Tabellen existieren.
    for tabelle in ["webauthn_credential", "totp_recovery_code"] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name = ?",
        )
        .bind(tabelle)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "Tabelle {tabelle} fehlt");
    }
}

// --- Migration 0089: auftrag_empfaenger.* FK → ON DELETE SET NULL ---
//
// Für alle vier Dispositions-FKs: das Löschen der Ziel-Entität gelingt, die Empfänger-Zeile
// überlebt mit NULL in der FK-Spalte, `snap_anzeige` und `auftrag_id` bleiben.
#[tokio::test]
async fn migration_0089_auftrag_empfaenger_fk_set_null_bei_dispo_delete() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let bn: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leit', 'leit', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let auftrag: i64 = sqlx::query_scalar(
        "INSERT INTO auftrag (einsatz_id, auftrag_text, erteilt_at, erstellt_von_id) \
             VALUES (?, 'Erkunden', '2026-07-17 10:00:00', ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(bn)
    .fetch_one(&pool)
    .await
    .unwrap();

    // Je eine Dispositions-Entität + der referenzierende Empfänger.
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '1. Zug') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Dora') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    let fahrzeug: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'Florian 1') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();

    // (Spalte, Zieltabelle, Ziel-id, empfaenger_typ)
    let faelle = [
        ("abschnitt_id", "einsatzabschnitt", abschnitt, "abschnitt"),
        ("einheit_id", "einsatz_einheit", einheit, "einheit"),
        ("person_id", "einsatz_personal", person, "person"),
        ("fahrzeug_id", "einsatz_fahrzeug", fahrzeug, "fahrzeug"),
    ];
    for (spalte, _tabelle, ziel, typ) in faelle {
        let sql = format!(
            "INSERT INTO auftrag_empfaenger (auftrag_id, empfaenger_typ, {spalte}, snap_anzeige) \
                 VALUES (?, '{typ}', ?, 'Anzeige {typ}')"
        );
        sqlx::query(sqlx::AssertSqlSafe(&*sql))
            .bind(auftrag)
            .bind(ziel)
            .execute(&pool)
            .await
            .unwrap();
    }

    // Jede Ziel-Entität hart löschen → muss gelingen (kein FK-Block).
    for (spalte, tabelle, ziel, _typ) in faelle {
        let del = format!("DELETE FROM {tabelle} WHERE id = ?");
        sqlx::query(sqlx::AssertSqlSafe(&*del))
            .bind(ziel)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("Löschen aus {tabelle} darf nicht am FK scheitern: {e}"));

        // Empfänger-Zeile lebt weiter, FK-Spalte ist NULL, Auftrag-Bezug + snap_anzeige intakt.
        let check = format!(
            "SELECT {spalte} IS NULL AND auftrag_id = ? AND snap_anzeige <> '' \
                 FROM auftrag_empfaenger WHERE snap_anzeige = ?"
        );
        let ok: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(&*check))
            .bind(auftrag)
            .bind(format!("Anzeige {}", _typ_of(spalte)))
            .fetch_one(&pool)
            .await
            .unwrap_or_else(|e| panic!("Empfänger-Zeile für {spalte} muss überleben: {e}"));
        assert_eq!(
            ok, 1,
            "{spalte} muss nach Löschung NULL sein (SET NULL), Zeile bleibt"
        );
    }

    // Keine dangling FKs nach den Löschungen.
    let verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(verletzungen, 0, "kein dangling FK nach SET-NULL-Löschungen");
}

/// Mappt die FK-Spalte auf den empfaenger_typ.
fn _typ_of(spalte: &str) -> &'static str {
    match spalte {
        "abschnitt_id" => "abschnitt",
        "einheit_id" => "einheit",
        "person_id" => "person",
        "fahrzeug_id" => "fahrzeug",
        _ => unreachable!(),
    }
}

// Deckt den Copy-Branch des 0089-Rebuilds ab: auf der leeren Vorlage kopiert er 0 Zeilen, und
// ein falscher Spaltenname bliebe unbemerkt. Hier eine befüllte Alt-DB (0057-Form) mit der
// echten Migration (include_str!).
#[tokio::test]
async fn migration_0089_kopiert_bestandsdaten_vollstaendig() {
    // Isolierter Pool ohne FK-Zwang (die 0089-FKs zeigen auf hier fehlende Tabellen).
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .expect("In-Memory-Pool");

    // auftrag_empfaenger im 0057-Stand, ohne FK-Klauseln.
    sqlx::query(
        "CREATE TABLE auftrag_empfaenger ( \
                id INTEGER PRIMARY KEY, \
                auftrag_id INTEGER NOT NULL, \
                empfaenger_typ TEXT NOT NULL, \
                abschnitt_id INTEGER, einheit_id INTEGER, person_id INTEGER, fahrzeug_id INTEGER, \
                funktion_text TEXT, extern_kategorie TEXT, extern_bezeichnung TEXT, \
                snap_anzeige TEXT NOT NULL, quittiert_at TEXT, quittiert_von_id INTEGER \
            )",
    )
    .execute(&pool)
    .await
    .unwrap();
    // Vollständig belegte Bestandszeile inkl. der vier Dispositions-FKs; entscheidend ist, dass
    // der
    // Copy sie durchreicht (eine symmetrische Auslassung defaultete sie still auf NULL).
    sqlx::query(
            "INSERT INTO auftrag_empfaenger \
                (id, auftrag_id, empfaenger_typ, abschnitt_id, einheit_id, person_id, fahrzeug_id, \
                 funktion_text, extern_kategorie, extern_bezeichnung, snap_anzeige, quittiert_at, quittiert_von_id) \
             VALUES (7, 42, 'extern', 6, 7, 5, 8, 'Melder', 'leitstelle', 'ILS Musterstadt', 'ILS', '2026-07-17 09:00:00', 3)",
        )
        .execute(&pool)
        .await
        .unwrap();

    // Die echte Migration 0089 anwenden.
    let migration =
        include_str!("../../../../migrations/0089_auftrag_empfaenger_on_delete_set_null.sql");
    sqlx::raw_sql(migration)
        .execute(&pool)
        .await
        .expect("0089 muss auf einer DB mit Bestandsdaten durchlaufen");

    // Alle Spalten der Bestandszeile müssen den Rebuild verlustfrei überleben.
    #[allow(clippy::type_complexity)]
    let (aid, typ, kat, bez, snap, qat, qvon): (
        i64,
        String,
        Option<String>,
        Option<String>,
        String,
        Option<String>,
        Option<i64>,
    ) = sqlx::query_as(
        "SELECT auftrag_id, empfaenger_typ, extern_kategorie, extern_bezeichnung, \
                    snap_anzeige, quittiert_at, quittiert_von_id \
             FROM auftrag_empfaenger WHERE id = 7",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (
            aid,
            typ.as_str(),
            kat.as_deref(),
            bez.as_deref(),
            snap.as_str(),
            qat.as_deref(),
            qvon
        ),
        (
            42,
            "extern",
            Some("leitstelle"),
            Some("ILS Musterstadt"),
            "ILS",
            Some("2026-07-17 09:00:00"),
            Some(3)
        ),
        "die Nicht-Dispo-Spalten müssen den Rebuild verlustfrei überleben"
    );

    // Die vier Dispositions-FKs und funktion_text müssen ebenfalls durchgereicht werden.
    let (ab, ei, pe, fz, fu): (
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT abschnitt_id, einheit_id, person_id, fahrzeug_id, funktion_text \
                 FROM auftrag_empfaenger WHERE id = 7",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (ab, ei, pe, fz, fu.as_deref()),
        (Some(6), Some(7), Some(5), Some(8), Some("Melder")),
        "die vier Dispositions-FKs + funktion_text müssen den Copy überleben"
    );

    // Die neue Tabelle trägt jetzt ON DELETE SET NULL auf den vier Dispo-FKs + den Index.
    let ddl: String = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='auftrag_empfaenger'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        ddl.matches("ON DELETE SET NULL").count(),
        4,
        "vier Dispo-FKs müssen ON DELETE SET NULL tragen"
    );
    let idx: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_auftrag_empfaenger_auftrag'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(idx, 1, "Index muss nach dem Rebuild neu angelegt sein");
}

// --- Migration 0090: UNIQUE(einsatz_id, lfd_nr) auf meldung + auftrag ---
//
// Die Anzeige-Nummer ist das Referenzmittel im Sprechfunk; der Index schützt sie gegen einen
// Bug in einem internen Schreibpfad.
#[tokio::test]
async fn migration_0090_meldung_lfd_nr_unique_je_einsatz() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let bn: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e1: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'B') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let insert = |einsatz: i64, lfd: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                    "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                        ereigniszeit, eingang_at, erfasst_von_id) \
                     VALUES (?, ?, 'Nord 1', 'funk', 'x', '2026-07-17 09:00:00', '2026-07-17 09:00:00', ?)",
                )
                .bind(einsatz)
                .bind(lfd)
                .bind(bn)
                .execute(&pool)
                .await
        }
    };
    insert(e1, 1).await.unwrap();
    // Gleiche lfd_nr im selben Einsatz → UNIQUE-Verletzung.
    assert!(
        insert(e1, 1).await.is_err(),
        "doppelte lfd_nr je Einsatz muss abgelehnt werden"
    );
    // Gleiche lfd_nr in einem ANDEREN Einsatz ist erlaubt.
    insert(e2, 1)
        .await
        .expect("lfd_nr je Einsatz unabhängig — anderer Einsatz muss gehen");
}

#[tokio::test]
async fn migration_0090_auftrag_lfd_nr_unique_je_einsatz_mit_null_bestand() {
    let pool = test_pool().await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let bn: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let insert = |lfd: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                    "INSERT INTO auftrag (einsatz_id, lfd_nr, auftrag_text, erteilt_at, erstellt_von_id) \
                     VALUES (?, ?, 'x', '2026-07-17 10:00:00', ?)",
                )
                .bind(e)
                .bind(lfd)
                .bind(bn)
                .execute(&pool)
                .await
        }
    };
    insert(Some(1)).await.unwrap();
    assert!(
        insert(Some(1)).await.is_err(),
        "doppelte lfd_nr je Einsatz muss abgelehnt werden"
    );
    // Altbestand: mehrere NULL-lfd_nr bleiben erlaubt (SQLite: NULLs im UNIQUE verschieden).
    insert(None).await.expect("erste NULL-lfd_nr ok");
    insert(None)
        .await
        .expect("mehrere NULL-lfd_nr müssen erlaubt bleiben (Altbestand)");
}

// --- Migration 0149: Zeitpunkt des Fristsetzens (LFH-906) ---
//
// Befüllung auf einer Alt-DB: eine künftige Frist gilt als jetzt gesetzt, eine abgelaufene
// als vor ihrem Ablauf gesetzt; ein vorgemerkter Einsatz und einer ohne Frist bleiben NULL.
#[tokio::test]
async fn migration_0149_befuellt_retention_gesetzt_at() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    let bis = |version: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version <= version)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    };
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    bis(148).run(&pool).await.expect("Migrationen bis 0148");
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz = |frist: Option<&'static str>, vorgemerkt: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz (org_id, bezeichnung, retention_bis, geloescht_at) \
                     VALUES (1, 'Lage', ?, ?) RETURNING id",
            )
            .bind(frist)
            .bind(vorgemerkt)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let kuenftig = einsatz(Some("2999-01-01 00:00:00"), None).await;
    let abgelaufen = einsatz(Some("2020-01-01 00:00:00"), None).await;
    let vorgemerkt = einsatz(Some("2020-01-01 00:00:00"), Some("2020-01-02 00:00:00")).await;
    let ohne_frist = einsatz(None, None).await;

    bis(149).run(&pool).await.expect("Migration 0149");

    let gesetzt = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<String>>(
                "SELECT retention_gesetzt_at FROM einsatz WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let jetzt = gesetzt(kuenftig).await.expect("künftige Frist befüllt");
    assert!(
        jetzt.as_str() < "2999-01-01 00:00:00" && crate::zeit::parse_utc(&jetzt).is_some(),
        "künftige Frist gilt als jetzt gesetzt, im kanonischen Format: {jetzt}"
    );
    assert_eq!(
        gesetzt(abgelaufen).await.as_deref(),
        Some("2020-01-01 00:00:00"),
        "abgelaufene Frist gilt als vor ihrem Ablauf gesetzt"
    );
    assert_eq!(gesetzt(vorgemerkt).await, None);
    assert_eq!(gesetzt(ohne_frist).await, None);
}

// --- Migration 0158: Zeitpunkt des Setzens einer Kategorie-Frist (LFH-1049) ---
//
// Befüllung wie 0149: eine künftige Kategorie-Frist gilt als jetzt gesetzt, eine abgelaufene
// als vor ihrem Ablauf gesetzt; eine vorgemerkte, eine geschwärzte und eine aufgehobene
// bleiben NULL.
#[tokio::test]
async fn migration_0158_befuellt_kategorie_frist_gesetzt_at() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    let bis = |version: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version <= version)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    };
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    bis(157).run(&pool).await.expect("Migrationen bis 0157");
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, status) VALUES (1, 'Lage', 'abgeschlossen') \
             RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    for (k, frist, vorgemerkt, geschwaerzt) in [
        ("behandlung", Some("2999-01-01 00:00:00"), None, None),
        ("personenauskunft", Some("2020-01-01 00:00:00"), None, None),
        (
            "anhaenge",
            Some("2020-01-01 00:00:00"),
            Some("2020-01-02 00:00:00"),
            None,
        ),
        (
            "x_geschwaerzt",
            Some("2020-01-01 00:00:00"),
            None,
            Some("2020-03-01 00:00:00"),
        ),
        ("x_aufgehoben", None, None, None),
    ] {
        sqlx::query(
            "INSERT INTO einsatz_aufbewahrung_kategorie (einsatz_id, kategorie, frist_bis, \
                    rechtsgrundlage, vorgemerkt_at, geschwaerzt_at) VALUES (?, ?, ?, 'RG', ?, ?)",
        )
        .bind(einsatz)
        .bind(k)
        .bind(frist)
        .bind(vorgemerkt)
        .bind(geschwaerzt)
        .execute(&pool)
        .await
        .unwrap();
    }

    bis(158).run(&pool).await.expect("Migration 0158");

    let gesetzt = |k: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<String>>(
                "SELECT frist_gesetzt_at FROM einsatz_aufbewahrung_kategorie \
                     WHERE einsatz_id = ? AND kategorie = ?",
            )
            .bind(einsatz)
            .bind(k)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let jetzt = gesetzt("behandlung").await.expect("künftige Frist befüllt");
    assert!(
        jetzt.as_str() < "2999-01-01 00:00:00" && crate::zeit::parse_utc(&jetzt).is_some(),
        "künftige Frist gilt als jetzt gesetzt, im kanonischen Format: {jetzt}"
    );
    assert_eq!(
        gesetzt("personenauskunft").await.as_deref(),
        Some("2020-01-01 00:00:00"),
        "abgelaufene Frist gilt als vor ihrem Ablauf gesetzt"
    );
    assert_eq!(gesetzt("anhaenge").await, None);
    assert_eq!(gesetzt("x_geschwaerzt").await, None);
    assert_eq!(gesetzt("x_aufgehoben").await, None);
}

// --- Migration 0150: Giftzeilen des Erinnerungs-Planers (LFH-924) ---
//
// Alt-DB mit allem, was vor den Eingabegrenzen durchkam: unplausible Intervalle werden
// einmalig, Zeilen mit unplausiblem Jahr gelten als ausgelöst (auch erledigte); gesunde
// Zeilen bleiben, wie sie sind.
#[tokio::test]
async fn migration_0151_entschaerft_erinnerungs_giftzeilen() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    let bis = |version: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version <= version)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    };
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    bis(149).run(&pool).await.expect("Migrationen bis 0149");
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 1, 'L', 'l', 'h')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')")
        .execute(&pool)
        .await
        .unwrap();
    let erinnerung = |faellig: &'static str, intervall: Option<i64>, status: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO erinnerung (einsatz_id, titel, faellig_at, intervall_minuten, \
                                             status, erstellt_von_id) \
                     VALUES (1, 'X', ?, ?, ?, 1) RETURNING id",
            )
            .bind(faellig)
            .bind(intervall)
            .bind(status)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let gesund = erinnerung("2026-06-11 10:00:00", Some(30), "offen").await;
    let wochenrhythmus = erinnerung("2026-06-11 10:00:00", Some(10_080), "offen").await;
    let riesig = erinnerung("2026-06-11 10:00:00", Some(999_999_999_999), "offen").await;
    let null_intervall = erinnerung("2026-06-11 10:00:00", Some(0), "offen").await;
    let jahr_0226 = erinnerung("0226-05-01 10:00:00", Some(1), "offen").await;
    let jahr_negativ = erinnerung("-262000-05-01 10:00:00", Some(1), "offen").await;
    let jahr_fern = erinnerung("+10000-05-01 10:00:00", None, "offen").await;
    let jahr_0226_erledigt = erinnerung("0226-05-01 10:00:00", Some(1), "erledigt").await;

    bis(150).run(&pool).await.expect("Migration 0150");

    let zeile = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (Option<i64>, Option<String>)>(
                "SELECT intervall_minuten, zuletzt_ausgeloest_at FROM erinnerung WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(zeile(gesund).await, (Some(30), None));
    assert_eq!(zeile(wochenrhythmus).await, (Some(10_080), None));
    assert_eq!(zeile(riesig).await, (None, None), "einmalig, löst noch aus");
    assert_eq!(zeile(null_intervall).await, (None, None));
    for (id, faellig) in [
        (jahr_0226, "0226-05-01 10:00:00"),
        (jahr_negativ, "-262000-05-01 10:00:00"),
        (jahr_fern, "+10000-05-01 10:00:00"),
    ] {
        assert_eq!(
            zeile(id).await,
            (None, Some(faellig.to_string())),
            "{faellig}: gilt als ausgelöst"
        );
    }
    assert_eq!(
        zeile(jahr_0226_erledigt).await,
        (None, Some("0226-05-01 10:00:00".to_string())),
        "auch erledigte: nach einer Rücknahme liefe sie sonst minütlich"
    );
}

// --- Migration 0111: Lagedaten an einsatz_person ---
//
// Auf der leeren Vorlage liefe der Backfill über null Zeilen. Hier eine befüllte Alt-DB mit
// person_verbleib aus der echten 0025 und die echte 0111: zwei Ereignisse in derselben Sekunde
// entscheidet id DESC.
#[tokio::test]
async fn migration_0111_backfill_nimmt_juengstes_verbleib_ereignis() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::query(
        "CREATE TABLE einsatz_person ( \
                id INTEGER PRIMARY KEY, status TEXT NOT NULL, geaendert_at TEXT NOT NULL)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!(
        "../../../../migrations/0025_person_verbleib.sql"
    ))
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_person (id, status, geaendert_at) VALUES \
                (1, 'betroffen', '2026-09-22 08:00:00'), \
                (2, 'vermisst',  '2026-09-22 07:30:00'), \
                (3, 'betroffen', '2026-09-22 07:00:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    // Person 1: id 1 und 2 in derselben Sekunde (id 2 gewinnt); id 3 ist jünger angelegt, aber
    // zeitlich älter — der Zeitpunkt ordnet vor der id.
    sqlx::query(
        "INSERT INTO person_verbleib \
                (id, einsatz_id, person_id, art, ziel, status, zeitpunkt_at, erfasst_von) VALUES \
                (1, 1, 1, 'vor_ort',    NULL,       NULL,              '2026-09-22 10:00:00', 1), \
                (2, 1, 1, 'transport',  'KH Mitte', 'abtransportiert', '2026-09-22 10:00:00', 1), \
                (3, 1, 1, 'entlassung', 'Zuhause',  NULL,              '2026-09-22 09:00:00', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();

    sqlx::raw_sql(include_str!(
        "../../../../migrations/0111_person_lagedaten.sql"
    ))
    .execute(&pool)
    .await
    .expect("0111 muss auf einer befüllten DB durchlaufen");

    type Zeile = (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    );
    let lese = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Zeile>(
                "SELECT aktuelle_verbleib_art, aktuelles_verbleib_ziel, \
                            aktueller_verbleib_status, vermisst_seit \
                     FROM einsatz_person WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(
        lese(1).await,
        (
            Some("transport".into()),
            Some("KH Mitte".into()),
            Some("abtransportiert".into()),
            None
        ),
        "jüngstes Ereignis nach zeitpunkt_at DESC, id DESC"
    );
    assert_eq!(
        lese(2).await,
        (None, None, None, Some("2026-09-22 07:30:00".into())),
        "Vermisste bekommen vermisst_seit aus geaendert_at, ohne Ereignis bleibt der Cache leer"
    );
    assert_eq!(lese(3).await, (None, None, None, None));

    let ereignisse: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM person_verbleib")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(ereignisse, 3, "kein Verbleib-Ereignis geht verloren");
}

/// Schema-Schnappschuss einer Tabelle: Spalten, FKs, Indizes samt Spalten.
async fn schema_von(pool: &SqlitePool, tabelle: &str) -> Vec<String> {
    let mut aus = Vec::new();
    for (sql, praefix) in [
        (
            "SELECT cid || '|' || name || '|' || type || '|' || \"notnull\" || '|' || \
                        COALESCE(dflt_value, '∅') || '|' || pk \
                 FROM pragma_table_info(?) ORDER BY cid",
            "spalte",
        ),
        (
            "SELECT \"table\" || '|' || \"from\" || '|' || \"to\" || '|' || on_delete \
                 FROM pragma_foreign_key_list(?) ORDER BY id, seq",
            "fk",
        ),
        (
            "SELECT l.name || '|' || l.\"unique\" || '|' || l.origin || '|' || \
                        (SELECT group_concat(i.name, ',') FROM pragma_index_info(l.name) i) \
                 FROM pragma_index_list(?) l ORDER BY l.name",
            "index",
        ),
    ] {
        let zeilen: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(tabelle)
            .fetch_all(pool)
            .await
            .unwrap();
        aus.extend(zeilen.into_iter().map(|z| format!("{praefix}:{z}")));
    }
    aus
}

/// DDL ohne Tabellennamen, Leerraum zusammengefasst — für „nur der CHECK hat sich geändert“.
fn ddl_normalisiert(sql: &str) -> String {
    let ohne_kopf = sql
        .replacen("CREATE TABLE \"person_verbleib\"", "CREATE TABLE T", 1)
        .replacen("CREATE TABLE person_verbleib_neu", "CREATE TABLE T", 1)
        .replacen("CREATE TABLE person_verbleib", "CREATE TABLE T", 1);
    ohne_kopf.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Alt-DB im 0025-Stand mit FK-Zwang und minimalen Eltern-Tabellen, damit
/// `foreign_key_check` echte Aussagen trifft.
async fn alt_db_person_verbleib() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
        "CREATE TABLE einsatz (id INTEGER PRIMARY KEY); \
             CREATE TABLE einsatz_person (id INTEGER PRIMARY KEY); \
             CREATE TABLE benutzer (id INTEGER PRIMARY KEY); \
             INSERT INTO einsatz (id) VALUES (1); \
             INSERT INTO einsatz_person (id) VALUES (1), (2); \
             INSERT INTO benutzer (id) VALUES (1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!(
        "../../../../migrations/0025_person_verbleib.sql"
    ))
    .execute(&pool)
    .await
    .unwrap();
    pool
}

// --- Migration 0112: Leaf-Rebuild von person_verbleib mit 'notunterkunft' ---
//
// Eine befüllte 0025-DB, deren höchste Zeile gelöscht ist (Sequenz > MAX(id)), und die echte
// 0112: ein vergessener Spaltenname oder eine verlorene Sequenz fiele sonst nicht auf.
#[tokio::test]
async fn migration_0112_person_verbleib_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_person_verbleib().await;
    sqlx::query(
            "INSERT INTO person_verbleib \
                (einsatz_id, person_id, art, transportmittel, ziel, status, notiz, zeitpunkt_at, erfasst_von) VALUES \
                (1, 1, 'transport', 'RTW', 'KH Mitte', 'angemeldet', 'n1', '2026-09-22 10:00:00', 1), \
                (1, 2, 'vor_ort', NULL, NULL, NULL, NULL, '2026-09-22 10:01:00', 1), \
                (1, 2, 'entlassung', NULL, 'Zuhause', NULL, 'weg', '2026-09-22 10:02:00', 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM person_verbleib WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    let schema_vorher = schema_von(&pool, "person_verbleib").await;
    let ddl_vorher: String = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'person_verbleib'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    type Zeile = (
        i64,
        i64,
        i64,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
        i64,
    );
    let alle = "SELECT id, einsatz_id, person_id, art, transportmittel, ziel, status, notiz, \
                           zeitpunkt_at, erfasst_von FROM person_verbleib ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    let migration = include_str!("../../../../migrations/0112_person_verbleib_notunterkunft.sql");
    // Ältere Umbauten tragen den Marker; ein Blatt-Umbau ab LLH-1659 kommt ohne aus
    // (`migrations/AGENTS.md`, „Tabellenumbau“). Steht er da, dann am Dateianfang.
    if migration.contains("-- no-transaction") {
        assert!(
            migration.starts_with("-- no-transaction"),
            "sqlx erkennt die Direktive nur am Dateianfang"
        );
    }
    sqlx::raw_sql(migration)
        .execute(&pool)
        .await
        .expect("0112 muss auf einer befüllten DB durchlaufen");

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        zeilen_nachher, zeilen_vorher,
        "alle Zeilen verlustfrei kopiert"
    );
    assert_eq!(
        schema_von(&pool, "person_verbleib").await,
        schema_vorher,
        "Spalten, FKs und Indizes unverändert"
    );
    let ddl_nachher: String = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'person_verbleib'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        ddl_normalisiert(&ddl_nachher).replacen(",'notunterkunft'", "", 1),
        ddl_normalisiert(&ddl_vorher),
        "die DDL unterscheidet sich ausschließlich im art-CHECK"
    );
    let reste: Vec<i64> = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'person_verbleib_neu' \
             UNION ALL SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'person_verbleib_neu'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let reste: i64 = reste.into_iter().sum();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die Sequenz überlebt: die gelöschte id 3 wird nicht wiedervergeben.
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, ziel, erfasst_von) \
             VALUES (1, 1, 'notunterkunft', 'Turnhalle Ost', 1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .expect("der neue CHECK nimmt 'notunterkunft'");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query(
            "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von) \
                 VALUES (1, 1, 'teleportation', 1)",
        )
        .execute(&pool)
        .await
        .is_err(),
        "der CHECK lehnt unbekannte Arten weiter ab"
    );

    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
}

// Sind ALLE Zeilen gelöscht, kopiert der Rebuild nichts; ohne Übernahme der Sequenz begänne die
// Nummerierung wieder bei 1.
#[tokio::test]
async fn migration_0112_erhaelt_sequenz_auch_bei_leerer_tabelle() {
    let pool = alt_db_person_verbleib().await;
    sqlx::query(
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von) \
             VALUES (1, 1, 'vor_ort', 1), (1, 1, 'vor_ort', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_verbleib")
        .execute(&pool)
        .await
        .unwrap();

    sqlx::raw_sql(include_str!(
        "../../../../migrations/0112_person_verbleib_notunterkunft.sql"
    ))
    .execute(&pool)
    .await
    .unwrap();

    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von) \
             VALUES (1, 1, 'notunterkunft', 1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neue_id, 3, "gelöschte ids werden nicht wiedervergeben");
}

// --- Migration 0222: Leaf-Rebuild von person_verbleib mit Fahrer-Angabe (LLH-1332) ---
//
// Echte Migrationen bis 0221 (FK-Zwang aus, damit Verbleibe ohne vollständigen Einsatz
// stehen dürfen), befüllt samt Spalten aus 0121/0165/0217 und gelöschter höchster Zeile,
// dann die echte 0222.
async fn db_bis_0221() -> SqlitePool {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(false),
        )
        .await
        .expect("In-Memory-Pool");
    let bis: Vec<_> = sqlx::migrate!("../../migrations")
        .iter()
        .filter(|m| m.version <= 221)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(bis),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("0221 läuft durch");
    // Rebuild-Migrationen schalten die Fremdschlüssel am Ende wieder ein.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    pool
}

#[tokio::test]
async fn migration_0222_person_verbleib_rebuild_erhaelt_zeilen_sequenz_und_indizes() {
    let pool = db_bis_0221().await;
    sqlx::query(
            "INSERT INTO person_verbleib \
                (einsatz_id, person_id, art, transportmittel, ziel, status, notiz, zeitpunkt_at, \
                 erfasst_von, betreuungsstelle_id, bestaetigt_personal_id, bestaetigt_name, \
                 client_id, eingegangen_at) VALUES \
                (1, 1, 'transport', 'RTW', 'KH Mitte', 'abtransportiert', 'n1', '2026-10-19 10:00:00', 1, NULL, 4, 'Kim', 'c-1', '2026-10-19 10:00:05'), \
                (1, 2, 'notunterkunft', NULL, 'Turnhalle', NULL, NULL, '2026-10-19 10:01:00', 1, 3, NULL, NULL, NULL, NULL), \
                (1, 2, 'entlassung', NULL, NULL, NULL, NULL, '2026-10-19 10:02:00', 1, NULL, NULL, NULL, NULL, NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM person_verbleib WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "person_verbleib").await;
    let alle = "SELECT id, einsatz_id, person_id, art, transportmittel, ziel, status, notiz, \
                           zeitpunkt_at, erfasst_von, betreuungsstelle_id, bestaetigt_personal_id, \
                           bestaetigt_name, client_id, eingegangen_at \
                    FROM person_verbleib ORDER BY id";
    let zeilen_vorher: Vec<sqlx::sqlite::SqliteRow> =
        sqlx::query(alle).fetch_all(&pool).await.unwrap();
    let als_text = |zeilen: &[sqlx::sqlite::SqliteRow]| -> Vec<String> {
        zeilen
            .iter()
            .map(|z| {
                (0..15)
                    .map(|i| {
                        z.try_get::<Option<String>, _>(i)
                            .ok()
                            .flatten()
                            .or_else(|| {
                                z.try_get::<Option<i64>, _>(i)
                                    .ok()
                                    .flatten()
                                    .map(|n| n.to_string())
                            })
                            .unwrap_or_else(|| "∅".into())
                    })
                    .collect::<Vec<_>>()
                    .join("|")
            })
            .collect()
    };
    let vorher = als_text(&zeilen_vorher);

    let migration = include_str!("../../../../migrations/0222_person_verbleib_transport_durch.sql");
    assert!(
        migration.starts_with("-- no-transaction"),
        "sqlx erkennt die Direktive nur am Dateianfang"
    );
    sqlx::raw_sql(migration)
        .execute(&pool)
        .await
        .expect("0222 muss auf einer befüllten DB durchlaufen");

    let zeilen_nachher: Vec<sqlx::sqlite::SqliteRow> =
        sqlx::query(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        als_text(&zeilen_nachher),
        vorher,
        "alle Zeilen verlustfrei kopiert"
    );
    let schema_nachher = schema_von(&pool, "person_verbleib").await;
    let neu: Vec<&String> = schema_nachher
        .iter()
        .filter(|z| !schema_vorher.contains(z))
        .collect();
    assert_eq!(
        neu.len(),
        3,
        "genau zwei neue Spalten und ein neuer FK, sonst nichts: {neu:?}"
    );
    assert!(
        schema_vorher.iter().all(|z| schema_nachher.contains(z)),
        "keine Spalte, kein FK und kein Index geht verloren"
    );

    // Die Sequenz überlebt, und der neue CHECK nimmt die neuen Werte.
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_verbleib \
                (einsatz_id, person_id, art, transportmittel, status, transport_durch, \
                 einsatz_fahrzeug_id, erfasst_von) \
             VALUES (1, 1, 'transport', '1/83-1', 'uebergeben', 'eigen', 9, 1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .expect("der neue CHECK nimmt 'uebergeben' und 'eigen'");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    for falsch in [
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, transport_durch, erfasst_von) \
             VALUES (1, 1, 'transport', 'nachbar', 1)",
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, status, erfasst_von) \
             VALUES (1, 1, 'transport', 'angekommen', 1)",
    ] {
        assert!(
            sqlx::query(sqlx::AssertSqlSafe(falsch))
                .execute(&pool)
                .await
                .is_err(),
            "der CHECK lehnt ab: {falsch}"
        );
    }
    // Der eindeutige client_id-Index steht wieder.
    assert!(
        sqlx::query(
            "INSERT INTO person_verbleib (einsatz_id, person_id, art, client_id, erfasst_von) \
                 VALUES (1, 2, 'vor_ort', 'c-1', 1)",
        )
        .execute(&pool)
        .await
        .is_err(),
        "client_id bleibt je Einsatz eindeutig"
    );
    let cache: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM pragma_table_info('einsatz_person') \
             WHERE name IN ('aktueller_transport_durch', 'aktuelles_einsatz_fahrzeug_id') ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(
        cache,
        ["aktueller_transport_durch", "aktuelles_einsatz_fahrzeug_id"]
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'person_verbleib_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'person_verbleib_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

const MIGRATION_0141: &str =
    include_str!("../../../../migrations/0141_person_zugriff_audit_anhang.sql");

/// Alt-DB im 0132-Stand: die 0021-Alt-DB aus [`alt_db_person_zugriff_audit`], dazu die echte
/// 0132 — der Ausgangspunkt, auf den 0141 in Produktion trifft.
async fn alt_db_person_zugriff_audit_0132() -> SqlitePool {
    let pool = alt_db_person_zugriff_audit().await;
    sqlx::raw_sql(MIGRATION_0132).execute(&pool).await.unwrap();
    pool
}

// --- Migration 0155: karte_proxy_asset mit Herkunft, Verwaisung und AUTOINCREMENT (LFH-932) ---
//
// Alt-DB im 0077-Stand (FK-Zwang an), befüllt, dann die echte 0155.
#[tokio::test]
async fn migration_0155_karte_proxy_asset_rebuild_erhaelt_zeilen_und_vergibt_keine_id_neu() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
            "CREATE TABLE karte_online_quelle (id INTEGER PRIMARY KEY); \
             INSERT INTO karte_online_quelle (id) VALUES (1), (2); \
             CREATE TABLE karte_proxy_asset ( \
                 id           INTEGER PRIMARY KEY, \
                 quelle_id    INTEGER NOT NULL REFERENCES karte_online_quelle(id) ON DELETE CASCADE, \
                 upstream_url TEXT    NOT NULL, \
                 art          TEXT    NOT NULL CHECK (art IN ('static', 'template', 'tilejson', 'sprite', 'glyphs')), \
                 erstellt_at  TEXT    NOT NULL DEFAULT (datetime('now')), \
                 UNIQUE (quelle_id, upstream_url, art)); \
             INSERT INTO karte_proxy_asset (id, quelle_id, upstream_url, art, erstellt_at) VALUES \
                 (1, 1, 'https://h/tj', 'tilejson', '2026-07-01 10:00:00'), \
                 (2, 1, 'https://h/{z}', 'template', '2026-07-01 10:00:01'), \
                 (7, 2, 'https://h/s', 'sprite', '2026-07-01 10:00:02');",
        )
        .execute(&pool)
        .await
        .unwrap();

    let migration = include_str!("../../../../migrations/0155_karte_proxy_asset_herkunft.sql");
    assert!(
        migration.starts_with("-- no-transaction"),
        "sqlx erkennt die Direktive nur am Dateianfang"
    );
    sqlx::raw_sql(migration)
        .execute(&pool)
        .await
        .expect("0155 muss auf einer befüllten DB durchlaufen");

    type Zeile = (i64, i64, String, String, String, Option<i64>, Option<i64>);
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT id, quelle_id, upstream_url, art, erstellt_at, herkunft_id, verwaist_seit \
             FROM karte_proxy_asset ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            (
                1,
                1,
                "https://h/tj".into(),
                "tilejson".into(),
                "2026-07-01 10:00:00".into(),
                None,
                None
            ),
            (
                2,
                1,
                "https://h/{z}".into(),
                "template".into(),
                "2026-07-01 10:00:01".into(),
                None,
                None
            ),
            (
                7,
                2,
                "https://h/s".into(),
                "sprite".into(),
                "2026-07-01 10:00:02".into(),
                None,
                None
            ),
        ],
        "ids und Werte bleiben, damit ausgelieferte Proxy-URLs gültig bleiben"
    );
    let schema = schema_von(&pool, "karte_proxy_asset").await;
    for erwartet in [
        "fk:karte_proxy_asset|herkunft_id|id|SET NULL",
        "fk:karte_online_quelle|quelle_id|id|CASCADE",
        "index:idx_karte_proxy_asset_herkunft|0|c|herkunft_id",
        "index:sqlite_autoindex_karte_proxy_asset_1|1|u|quelle_id,upstream_url,art",
    ] {
        assert!(
            schema.contains(&erwartet.to_string()),
            "{erwartet} fehlt: {schema:?}"
        );
    }
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'karte_proxy_asset_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'karte_proxy_asset_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die höchste id wird nach dem Löschen nicht neu vergeben.
    sqlx::query("DELETE FROM karte_proxy_asset WHERE id = 7")
        .execute(&pool)
        .await
        .unwrap();
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art, herkunft_id) \
             VALUES (1, 'https://h/{z}?v=2', 'template', 1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neue_id, 8, "AUTOINCREMENT");

    // Herkunft löst sich beim Löschen des TileJSON-Slots, die Zeile bleibt.
    sqlx::query("DELETE FROM karte_proxy_asset WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let herkunft: Option<i64> =
        sqlx::query_scalar("SELECT herkunft_id FROM karte_proxy_asset WHERE id = 8")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(herkunft, None);
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
}

// --- Migration 0141: Leaf-Rebuild von person_zugriff_audit mit Art 'anhang' (LFH-757) ---
//
// Befüllt mit allen drei Bestandsarten, höchste Zeile gelöscht, dann die echte 0141.
#[tokio::test]
async fn migration_0141_person_zugriff_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_person_zugriff_audit_0132().await;
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art, zugriff_at) \
             VALUES (1, 1, 1, 'detail', '2026-10-02 10:00:00'), \
                    (1, NULL, 1, 'druck', '2026-10-02 10:01:00'), \
                    (1, NULL, 1, 'export', '2026-10-02 10:02:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    pruefe_audit_rebuild(&pool, MIGRATION_0141, &["anhang"]).await;
}

#[tokio::test]
async fn migration_0141_erhaelt_sequenz_auch_bei_leerer_tabelle() {
    let pool = alt_db_person_zugriff_audit_0132().await;
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, 1, 1, 'detail'), (1, NULL, 1, 'druck')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0141).execute(&pool).await.unwrap();
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, 1, 1, 'anhang') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neue_id, 3, "gelöschte ids werden nicht wiedervergeben");
}

const MIGRATION_0311: &str =
    include_str!("../../../../migrations/0311_person_zugriff_audit_registrierliste.sql");

// --- Migration 0311: Leaf-Rebuild von person_zugriff_audit mit Art 'registrierliste'
// (LLH-1616). Ausgangspunkt ist der 0141-Stand, befüllt mit allen vier Bestandsarten.
#[tokio::test]
async fn migration_0311_person_zugriff_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_person_zugriff_audit_0132().await;
    sqlx::raw_sql(MIGRATION_0141).execute(&pool).await.unwrap();
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art, zugriff_at) \
             VALUES (1, 1, 1, 'detail', '2026-11-09 10:00:00'), \
                    (1, NULL, 1, 'druck', '2026-11-09 10:01:00'), \
                    (1, NULL, 1, 'anhang', '2026-11-09 10:02:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    pruefe_audit_rebuild(&pool, MIGRATION_0311, &["registrierliste"]).await;
}

const MIGRATION_0384: &str =
    include_str!("../../../../migrations/0384_person_zugriff_audit_pass.sql");

// --- Migration 0384: Blatt-Umbau von person_zugriff_audit mit den Arten 'pass_export' und
// 'pass_druck' (LLH-1198). Ausgangspunkt ist der 0311-Stand mit allen fünf Bestandsarten.
#[tokio::test]
async fn migration_0384_person_zugriff_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_person_zugriff_audit_0132().await;
    sqlx::raw_sql(MIGRATION_0141).execute(&pool).await.unwrap();
    sqlx::raw_sql(MIGRATION_0311).execute(&pool).await.unwrap();
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art, zugriff_at) \
             VALUES (1, 1, 1, 'registrierliste', '2026-11-24 10:00:00'), \
                    (1, NULL, 1, 'export', '2026-11-24 10:01:00'), \
                    (1, NULL, 1, 'druck', '2026-11-24 10:02:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    pruefe_audit_rebuild(&pool, MIGRATION_0384, &["pass_export", "pass_druck"]).await;
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, NULL, 1, 'pass_druck')",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt auch 'pass_druck'");
    assert!(
        sqlx::query(
            "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
                 VALUES (1, NULL, 1, 'pass_irgendwas')",
        )
        .execute(&pool)
        .await
        .is_err(),
        "der CHECK lehnt eine erfundene PASS-Art ab"
    );
}

const MIGRATION_0143: &str =
    include_str!("../../../../migrations/0143_auth_audit_passwortwechsel.sql");

/// Alt-DB im 0091-Stand: Minimal-`benutzer` für den FK und die echte 0091.
async fn alt_db_auth_audit() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
        "CREATE TABLE benutzer (id INTEGER PRIMARY KEY); \
             INSERT INTO benutzer (id) VALUES (1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!("../../../../migrations/0091_auth_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    pool
}

// --- Migration 0143: Leaf-Rebuild von auth_audit mit den Passwort-Ereignissen (LFH-827) ---
//
// Befüllt mit allen drei Bestandsereignissen, höchste Zeile gelöscht (Sequenz > MAX(id)),
// dann die echte 0143: Zeilen samt ids, Schema, DDL bis auf den CHECK, Sequenz, CHECK-Grenze.
#[tokio::test]
async fn migration_0143_auth_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_auth_audit().await;
    sqlx::query(
            "INSERT INTO auth_audit (zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider) \
             VALUES ('2026-10-02 10:00:00', 'login_fehlgeschlagen', 'gibtsnicht', NULL, '10.0.0.9', 'passwort'), \
                    ('2026-10-02 10:01:00', 'login_ok', 'admin', 1, '10.0.0.1', 'oidc'), \
                    ('2026-10-02 10:02:00', 'logout', 'admin', 1, NULL, 'passwort')",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM auth_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    let schema_vorher = schema_von(&pool, "auth_audit").await;
    let ddl = || async {
        let sql: String = sqlx::query_scalar(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'auth_audit'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sql.replacen("CREATE TABLE \"auth_audit\"", "CREATE TABLE T", 1)
            .replacen("CREATE TABLE auth_audit_neu", "CREATE TABLE T", 1)
            .replacen("CREATE TABLE auth_audit", "CREATE TABLE T", 1)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let ddl_vorher = ddl().await;
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<String>,
        String,
    );
    let alle = "SELECT id, zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider \
                    FROM auth_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(
        MIGRATION_0143.starts_with("-- no-transaction"),
        "sqlx erkennt die Direktive nur am Dateianfang"
    );
    sqlx::raw_sql(MIGRATION_0143)
        .execute(&pool)
        .await
        .expect("der Rebuild muss auf einer befüllten DB durchlaufen");

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        zeilen_nachher, zeilen_vorher,
        "alle Zeilen samt ids verlustfrei kopiert"
    );
    assert_eq!(
        schema_von(&pool, "auth_audit").await,
        schema_vorher,
        "Spalten, FKs und Indizes unverändert"
    );
    assert_eq!(
        ddl().await.replacen(
            ", 'passwort_geaendert', 'passwort_wechsel_abgewiesen'",
            "",
            1
        ),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im ereignis-CHECK"
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'auth_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'auth_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die Sequenz überlebt: die gelöschte id 3 wird nicht wiedervergeben.
    for (erwartet, ereignis) in [
        (4, "passwort_geaendert"),
        (5, "passwort_wechsel_abgewiesen"),
    ] {
        let neue_id: i64 = sqlx::query_scalar(
            "INSERT INTO auth_audit (ereignis, benutzername, benutzer_id, provider) \
                 VALUES (?, 'admin', 1, 'passwort') RETURNING id",
        )
        .bind(ereignis)
        .fetch_one(&pool)
        .await
        .expect("der neue CHECK nimmt die Passwort-Ereignisse");
        assert_eq!(neue_id, erwartet, "AUTOINCREMENT-Sequenz bleibt erhalten");
    }
    assert!(
        sqlx::query("INSERT INTO auth_audit (ereignis, provider) VALUES ('foo', 'passwort')")
            .execute(&pool)
            .await
            .is_err(),
        "der CHECK lehnt unbekannte Ereignisse weiter ab"
    );
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
}

// Sind ALLE Zeilen gelöscht (etwa vom 90-Tage-Purge), kopiert der Rebuild nichts; ohne
// Übernahme der Sequenz begänne die Nummerierung wieder bei 1.
#[tokio::test]
async fn migration_0143_erhaelt_sequenz_auch_bei_leerer_tabelle() {
    let pool = alt_db_auth_audit().await;
    sqlx::query(
        "INSERT INTO auth_audit (ereignis, provider) \
             VALUES ('login_ok', 'passwort'), ('logout', 'passwort')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM auth_audit")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0143).execute(&pool).await.unwrap();
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO auth_audit (ereignis, provider) \
             VALUES ('passwort_geaendert', 'passwort') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neue_id, 3, "gelöschte ids werden nicht wiedervergeben");
}

// --- LFH-1092: Sitzungen beenden (0168 Kennung/Gerät, 0169/0170 Audit-CHECKs) ---

const MIGRATION_0168: &str = include_str!("../../../../migrations/0168_session_kennung_geraet.sql");
const MIGRATION_0169: &str =
    include_str!("../../../../migrations/0169_auth_audit_sitzung_beendet.sql");
const MIGRATION_0170: &str =
    include_str!("../../../../migrations/0170_admin_audit_sitzung_beendet.sql");

/// Leerer In-Memory-Pool mit FKs und einem Minimal-`benutzer`.
async fn minimal_pool_mit_benutzer() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
        "CREATE TABLE benutzer (id INTEGER PRIMARY KEY); \
             INSERT INTO benutzer (id) VALUES (1), (2);",
    )
    .execute(&pool)
    .await
    .unwrap();
    pool
}

/// DDL einer Tabelle ohne ihren Namen, Leerraum zusammengefasst.
async fn ddl_ohne_namen(pool: &SqlitePool, tabelle: &str) -> String {
    let sql: String =
        sqlx::query_scalar("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
            .bind(tabelle)
            .fetch_one(pool)
            .await
            .unwrap();
    sql.replacen(&format!("CREATE TABLE \"{tabelle}\""), "CREATE TABLE T", 1)
        .replacen(&format!("CREATE TABLE {tabelle}_neu"), "CREATE TABLE T", 1)
        .replacen(&format!("CREATE TABLE {tabelle}"), "CREATE TABLE T", 1)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[tokio::test]
async fn migration_0168_gibt_bestandssitzungen_kennung_und_zuletzt_gesehen() {
    let pool = minimal_pool_mit_benutzer().await;
    // Schema der Sitzung im Stand vor 0168 (0002 + 0087 + 0147), ohne den Kopplungs-FK.
    sqlx::raw_sql(
        "CREATE TABLE session ( \
                 token_hash  TEXT PRIMARY KEY, \
                 benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE, \
                 erstellt_at TEXT NOT NULL DEFAULT (datetime('now')), \
                 expires_at  TEXT NOT NULL, \
                 kopplung_id INTEGER); \
             INSERT INTO session (token_hash, benutzer_id, erstellt_at, expires_at) VALUES \
                 ('a', 1, '2026-10-01 08:00:00', '2026-10-08 08:00:00'), \
                 ('b', 1, '2026-10-02 09:00:00', '2026-10-09 09:00:00'), \
                 ('c', 2, '2026-10-03 10:00:00', '2026-10-10 10:00:00');",
    )
    .execute(&pool)
    .await
    .unwrap();

    sqlx::raw_sql(MIGRATION_0168).execute(&pool).await.unwrap();

    let zeilen: Vec<(
        String,
        Option<String>,
        Option<String>,
        String,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT token_hash, kennung, zuletzt_gesehen_at, erstellt_at, geraet \
                 FROM session ORDER BY token_hash",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let mut kennungen = std::collections::HashSet::new();
    for (_, kennung, zuletzt, erstellt, geraet) in &zeilen {
        let kennung = kennung
            .as_deref()
            .expect("jede Bestandssitzung hat eine Kennung");
        assert_eq!(kennung.len(), 32, "128 Bit als Hex");
        assert!(kennung
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
        assert!(
            kennungen.insert(kennung.to_string()),
            "Kennungen sind verschieden"
        );
        assert_eq!(zuletzt.as_deref(), Some(erstellt.as_str()));
        assert_eq!(geraet, &None, "das Gerät des Bestands ist unbekannt");
    }
    assert_eq!(zeilen.len(), 3);
    assert!(
            sqlx::query("UPDATE session SET kennung = (SELECT kennung FROM session WHERE token_hash = 'a') WHERE token_hash = 'b'")
                .execute(&pool)
                .await
                .is_err(),
            "die Kennung ist eindeutig"
        );
}

#[tokio::test]
async fn migration_0169_auth_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = minimal_pool_mit_benutzer().await;
    sqlx::raw_sql(include_str!("../../../../migrations/0091_auth_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0143).execute(&pool).await.unwrap();
    sqlx::query(
            "INSERT INTO auth_audit (zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider) \
             VALUES ('2026-10-02 10:00:00', 'login_ok', 'admin', 1, '10.0.0.1', 'oidc'), \
                    ('2026-10-02 10:01:00', 'passwort_geaendert', 'admin', 1, NULL, 'passwort'), \
                    ('2026-10-02 10:02:00', 'logout', 'admin', 1, NULL, 'passwort')",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM auth_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "auth_audit").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "auth_audit").await;
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<String>,
        String,
    );
    let alle = "SELECT id, zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider \
                    FROM auth_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(MIGRATION_0169.starts_with("-- no-transaction"));
    sqlx::raw_sql(MIGRATION_0169).execute(&pool).await.unwrap();

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(zeilen_nachher, zeilen_vorher);
    assert_eq!(schema_von(&pool, "auth_audit").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "auth_audit")
            .await
            .replacen(", 'sitzung_beendet'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im ereignis-CHECK"
    );
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO auth_audit (ereignis, benutzername, benutzer_id, provider) \
             VALUES ('sitzung_beendet', 'admin', 1, 'passwort') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .expect("der neue CHECK nimmt sitzung_beendet");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query("INSERT INTO auth_audit (ereignis, provider) VALUES ('foo', 'passwort')")
            .execute(&pool)
            .await
            .is_err()
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'auth_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'auth_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

const MIGRATION_0401: &str = include_str!("../../../../migrations/0401_totp_einrichtung.sql");

/// LLH-2175: Der Umbau von `auth_audit` für die Ereignisse der TOTP-Einrichtung erhält Zeilen samt
/// `org_id` (0191), Sequenz, Spalten, FKs und Indizes, und `benutzer` bekommt den Zeitstempel der
/// Einrichtung. Ein Blatt-Umbau, deshalb ohne `-- no-transaction` (`migrations/AGENTS.md`).
#[tokio::test]
async fn migration_0401_auth_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = minimal_pool_mit_benutzer().await;
    sqlx::raw_sql(include_str!("../../../../migrations/0091_auth_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0143).execute(&pool).await.unwrap();
    sqlx::raw_sql(MIGRATION_0169).execute(&pool).await.unwrap();
    // Der `auth_audit`-Teil von 0191 (der übrige setzt `admin_audit` voraus).
    sqlx::raw_sql(
        "ALTER TABLE auth_audit ADD COLUMN org_id INTEGER; \
         CREATE INDEX idx_auth_audit_org ON auth_audit (org_id, id);",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO auth_audit (zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider, org_id) \
         VALUES ('2026-11-02 10:00:00', 'login_ok', 'admin', 1, '10.0.0.1', 'passwort', 7), \
                ('2026-11-02 10:01:00', 'login_fehlgeschlagen', 'niemand', NULL, '10.0.0.2', 'passwort', NULL), \
                ('2026-11-02 10:02:00', 'logout', 'admin', 1, NULL, 'passwort', 7)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM auth_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "auth_audit").await;
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<String>,
        String,
        Option<i64>,
    );
    let alle =
        "SELECT id, zeitpunkt, ereignis, benutzername, benutzer_id, peer_ip, provider, org_id \
                FROM auth_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(
        !MIGRATION_0401.starts_with("-- no-transaction"),
        "Blatt-Umbau: läuft in der Transaktion von sqlx"
    );
    sqlx::raw_sql(MIGRATION_0401).execute(&pool).await.unwrap();

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        zeilen_nachher, zeilen_vorher,
        "Zeilen samt org_id verlustfrei"
    );
    assert_eq!(
        schema_von(&pool, "auth_audit").await,
        schema_vorher,
        "Spalten, FKs und Indizes unverändert"
    );
    for (erwartet, ereignis) in [
        (4, "zweitfaktor_aktiviert"),
        (5, "zweitfaktor_einrichtung_abgewiesen"),
    ] {
        let neue_id: i64 = sqlx::query_scalar(
            "INSERT INTO auth_audit (ereignis, benutzername, benutzer_id, provider) \
             VALUES (?, 'admin', 1, 'totp') RETURNING id",
        )
        .bind(ereignis)
        .fetch_one(&pool)
        .await
        .expect("der neue CHECK nimmt die Ereignisse der Einrichtung");
        assert_eq!(neue_id, erwartet, "AUTOINCREMENT-Sequenz bleibt erhalten");
    }
    assert!(
        sqlx::query("INSERT INTO auth_audit (ereignis, provider) VALUES ('foo', 'passwort')")
            .execute(&pool)
            .await
            .is_err(),
        "der CHECK lehnt unbekannte Ereignisse weiter ab"
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'auth_audit_neu') \
              + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'auth_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    let seit: Option<String> =
        sqlx::query_scalar("SELECT totp_einrichtung_seit FROM benutzer WHERE id = 1")
            .fetch_one(&pool)
            .await
            .expect("benutzer hat die Spalte totp_einrichtung_seit");
    assert_eq!(seit, None, "Bestand beginnt ohne offene Einrichtung");
}

#[tokio::test]
async fn migration_0170_admin_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = minimal_pool_mit_benutzer().await;
    sqlx::raw_sql(include_str!("../../../../migrations/0156_admin_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
            "INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip) \
             VALUES ('2026-10-02 10:00:00', 'benutzer_angelegt', 1, 'admin', 2, 'max', 'keiner', '10.0.0.1'), \
                    ('2026-10-02 10:01:00', 'anmeldeweg_deaktiviert', 1, 'admin', NULL, 'oidc', NULL, NULL), \
                    ('2026-10-02 10:02:00', 'benutzer_deaktiviert', 1, 'admin', 2, 'max', NULL, NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM admin_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "admin_audit").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "admin_audit").await;
    type Zeile = (
        i64,
        String,
        String,
        Option<i64>,
        Option<String>,
        Option<i64>,
        String,
        Option<String>,
        Option<String>,
    );
    let alle = "SELECT id, zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, \
                    detail, peer_ip FROM admin_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(MIGRATION_0170.starts_with("-- no-transaction"));
    sqlx::raw_sql(MIGRATION_0170).execute(&pool).await.unwrap();

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(zeilen_nachher, zeilen_vorher);
    assert_eq!(schema_von(&pool, "admin_audit").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "admin_audit")
            .await
            .replacen(", 'sitzung_beendet'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im aktion-CHECK"
    );
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO admin_audit (aktion, akteur_id, ziel_benutzer_id, ziel) \
             VALUES ('sitzung_beendet', 1, 2, 'max') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .expect("der neue CHECK nimmt sitzung_beendet");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query("INSERT INTO admin_audit (aktion, ziel) VALUES ('foo', 'x')")
            .execute(&pool)
            .await
            .is_err()
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'admin_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'admin_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

// --- LFH-1121: Einmalpasswort (0173 Änderungszwang, 0174 Admin-Spur-CHECK) ---

const MIGRATION_0173: &str =
    include_str!("../../../../migrations/0173_benutzer_passwort_wechsel_pflicht.sql");
const MIGRATION_0174: &str =
    include_str!("../../../../migrations/0174_admin_audit_einmalpasswort.sql");

#[tokio::test]
async fn migration_0173_bestandskonten_stehen_nicht_unter_aenderungszwang() {
    let pool = minimal_pool_mit_benutzer().await;

    sqlx::raw_sql(MIGRATION_0173).execute(&pool).await.unwrap();

    let pflichten: Vec<i64> =
        sqlx::query_scalar("SELECT passwort_wechsel_pflicht FROM benutzer ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        pflichten,
        vec![0, 0],
        "Bestandskonten melden sich unverändert an"
    );
    sqlx::query("UPDATE benutzer SET passwort_wechsel_pflicht = 1 WHERE id = 1")
        .execute(&pool)
        .await
        .expect("1 ist erlaubt");
    assert!(
        sqlx::query("UPDATE benutzer SET passwort_wechsel_pflicht = 2 WHERE id = 2")
            .execute(&pool)
            .await
            .is_err(),
        "der CHECK lässt nur 0 und 1 zu"
    );
}

#[tokio::test]
async fn migration_0174_admin_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = minimal_pool_mit_benutzer().await;
    sqlx::raw_sql(include_str!("../../../../migrations/0156_admin_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0170).execute(&pool).await.unwrap();
    sqlx::query(
            "INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip) \
             VALUES ('2026-10-09 10:00:00', 'benutzer_angelegt', 1, 'admin', 2, 'max', 'keiner', '10.0.0.1'), \
                    ('2026-10-09 10:01:00', 'sitzung_beendet', 1, 'admin', 2, 'max', 'Firefox', NULL), \
                    ('2026-10-09 10:02:00', 'benutzer_deaktiviert', 1, 'admin', 2, 'max', NULL, NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM admin_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "admin_audit").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "admin_audit").await;
    type Zeile = (
        i64,
        String,
        String,
        Option<i64>,
        Option<String>,
        Option<i64>,
        String,
        Option<String>,
        Option<String>,
    );
    let alle = "SELECT id, zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, \
                    detail, peer_ip FROM admin_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(MIGRATION_0174.starts_with("-- no-transaction"));
    sqlx::raw_sql(MIGRATION_0174).execute(&pool).await.unwrap();

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(zeilen_nachher, zeilen_vorher);
    assert_eq!(schema_von(&pool, "admin_audit").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "admin_audit")
            .await
            .replacen(", 'einmalpasswort_vergeben'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im aktion-CHECK"
    );
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO admin_audit (aktion, akteur_id, ziel_benutzer_id, ziel) \
             VALUES ('einmalpasswort_vergeben', 1, 2, 'max') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .expect("der neue CHECK nimmt einmalpasswort_vergeben");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query("INSERT INTO admin_audit (aktion, ziel) VALUES ('foo', 'x')")
            .execute(&pool)
            .await
            .is_err()
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'admin_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'admin_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

/// `migrations/0342_lagemonitor_zugang_entfernen.sql` (LLH-1638) entfernt den Lesezugang per
/// Schlüssel `llh_lm_`: beide Tabellen fallen samt Inhalt, ohne hängenden Fremdschlüssel;
/// Einsatz, Benutzer und die alten Einträge der Admin-Spur bleiben. Die Nummer liest der Test
/// aus der Migration selbst, damit ein Umnummerieren ihn nicht bricht.
#[tokio::test]
async fn lagemonitor_tabellen_fallen_samt_inhalt() {
    let entfernen = sqlx::migrate!("../../migrations")
        .iter()
        .find(|m| m.description == "lagemonitor zugang entfernen")
        .expect("Migration …_lagemonitor_zugang_entfernen.sql")
        .version;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        entfernen - 1,
    )
    .await;
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let benutzer: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let zugang: i64 = sqlx::query_scalar(
        "INSERT INTO lagemonitor_zugang (org_id, bezeichnung, schluessel_hash, angelegt_von) \
             VALUES (1, 'FüKW', 'hash', ?) RETURNING id",
    )
    .bind(benutzer)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO lagemonitor_freigabe (zugang_id, einsatz_id, freigegeben_von) \
             VALUES (?, ?, ?)",
    )
    .bind(zugang)
    .bind(einsatz)
    .bind(benutzer)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO admin_audit (aktion, akteur_id, akteur_name, ziel, org_id) \
             VALUES ('lesezugang_angelegt', ?, 'l', 'FüKW', 1)",
    )
    .bind(benutzer)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, entfernen).await;

    let tabellen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master \
             WHERE name IN ('lagemonitor_zugang', 'lagemonitor_freigabe', \
                            'idx_lagemonitor_zugang_org', 'idx_lagemonitor_freigabe_einsatz')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(tabellen, 0, "Tabellen und Indizes sind weg");
    let fk: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 0, "kein hängender Fremdschlüssel");
    let (einsaetze, spur): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM einsatz), \
                    (SELECT COUNT(*) FROM admin_audit WHERE aktion = 'lesezugang_angelegt')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((einsaetze, spur), (1, 1), "Einsatz und Admin-Spur bleiben");
}

const MIGRATION_0269: &str = include_str!("../../../../migrations/0269_admin_audit_lesezugang.sql");

/// 0269 (LLH-1484) baut den aktion-CHECK neu und nimmt dabei `org_id` und ihren Index aus 0191
/// mit: Zeilen, Org-Schnappschuss, Sequenz und Schema bleiben, nur der CHECK wächst.
#[tokio::test]
async fn migration_0269_admin_audit_rebuild_erhaelt_zeilen_org_sequenz_und_schema() {
    let pool = minimal_pool_mit_benutzer().await;
    sqlx::raw_sql(include_str!("../../../../migrations/0156_admin_audit.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0170).execute(&pool).await.unwrap();
    sqlx::raw_sql(MIGRATION_0174).execute(&pool).await.unwrap();
    // Der admin_audit-Teil von 0191 (die Migration selbst braucht auth_audit und organisation).
    sqlx::raw_sql(
        "ALTER TABLE admin_audit ADD COLUMN org_id INTEGER; \
             CREATE INDEX idx_admin_audit_org ON admin_audit (org_id, id);",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
            "INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip, org_id) \
             VALUES ('2026-10-09 10:00:00', 'benutzer_angelegt', 1, 'admin', 2, 'max', 'keiner', '10.0.0.1', 1), \
                    ('2026-10-09 10:01:00', 'einmalpasswort_vergeben', 1, 'admin', 2, 'max', NULL, NULL, NULL), \
                    ('2026-10-09 10:02:00', 'benutzer_deaktiviert', 1, 'admin', 2, 'max', NULL, NULL, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM admin_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();
    let schema_vorher = schema_von(&pool, "admin_audit").await;
    type Zeile = (i64, String, String, Option<String>, Option<i64>);
    let alle = "SELECT id, zeitpunkt, aktion, detail, org_id FROM admin_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    assert!(MIGRATION_0269.starts_with("-- no-transaction"));
    sqlx::raw_sql(MIGRATION_0269).execute(&pool).await.unwrap();

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(zeilen_nachher, zeilen_vorher);
    assert_eq!(schema_von(&pool, "admin_audit").await, schema_vorher);
    for aktion in ["lesezugang_angelegt", "lesezugang_widerrufen"] {
        sqlx::query("INSERT INTO admin_audit (aktion, akteur_id, ziel) VALUES (?, 1, 'FüKW')")
            .bind(aktion)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("der neue CHECK nimmt {aktion}: {e}"));
    }
    let hoechste: i64 = sqlx::query_scalar("SELECT MAX(id) FROM admin_audit")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(hoechste, 5, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query("INSERT INTO admin_audit (aktion, ziel) VALUES ('foo', 'x')")
            .execute(&pool)
            .await
            .is_err()
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'admin_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'admin_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

/// 0115 übernimmt nur Bestandsnummern im exakten Muster `JJJJ-NNN` in die Zahlenspalten. Gegen
/// die echte Migration auf einem Minimal-Schema: `2026-01` neben `2026-001` ergäbe sonst
/// dasselbe Zahlenpaar und spränge den Unique-Index mitten in der Migration.
#[tokio::test]
async fn migration_0115_uebernimmt_nur_exakte_bestandsnummern() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(SqliteConnectOptions::new().filename(":memory:"))
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
        "CREATE TABLE einsatz (id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, \
                                   einsatznummer_intern TEXT); \
             CREATE UNIQUE INDEX idx_einsatz_nummer ON einsatz(org_id, einsatznummer_intern); \
             CREATE TABLE org_einstellungen (org_id INTEGER PRIMARY KEY); \
             INSERT INTO einsatz (id, org_id, einsatznummer_intern) VALUES \
                 (1, 1, '2026-001'), (2, 1, '2026-01'), (3, 1, 'EN-4711'), (4, 1, NULL), \
                 (5, 1, '2025-007'), (6, 2, '2026-001'), (7, 1, '2026-0010');",
    )
    .execute(&pool)
    .await
    .unwrap();

    sqlx::raw_sql(include_str!(
        "../../../../migrations/0115_einsatznummer_system.sql"
    ))
    .execute(&pool)
    .await
    .expect("0115 muss auf Bestand mit Handwerten durchlaufen");

    let zeilen: Vec<(i64, Option<String>, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT id, einsatznummer_intern, nummer_jahr, nummer_lfd FROM einsatz ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            (1, Some("2026-001".into()), Some(2026), Some(1)),
            (2, Some("2026-01".into()), None, None),
            (3, Some("EN-4711".into()), None, None),
            (4, None, None, None),
            (5, Some("2025-007".into()), Some(2025), Some(7)),
            (6, Some("2026-001".into()), Some(2026), Some(1)),
            (7, Some("2026-0010".into()), None, None),
        ],
        "Text bleibt wörtlich; Zahlen nur beim exakten Muster"
    );

    // Neue Präfix-Spalte existiert und ist leer.
    sqlx::query("INSERT INTO org_einstellungen (org_id, einsatz_nummer_praefix) VALUES (1, 'WF-')")
        .execute(&pool)
        .await
        .expect("einsatz_nummer_praefix muss existieren");

    // Unique je (org, jahr, lfd): Dublette abgewiesen, mehrere NULL erlaubt.
    let dup = sqlx::query(
        "INSERT INTO einsatz (org_id, einsatznummer_intern, nummer_jahr, nummer_lfd) \
             VALUES (1, 'E-2026-0001', 2026, 1)",
    )
    .execute(&pool)
    .await;
    assert!(
        dup.is_err(),
        "doppelte (org, jahr, lfd) muss abgewiesen werden"
    );
    sqlx::query("INSERT INTO einsatz (org_id) VALUES (1), (1)")
        .execute(&pool)
        .await
        .expect("mehrere NULL-Zahlenpaare bleiben erlaubt (Altbestand)");
}

// --- Migration 0121: Verweis Verbleib → Betreuungsstelle ---
//
// Auf der voll migrierten Vorlage: beide Spalten zeigen mit SET NULL auf die Stelle, der
// partielle Index existiert, der FK-Check ist leer.
#[tokio::test]
async fn migration_0121_verbleib_verweist_auf_betreuungsstelle() {
    let pool = test_pool().await;
    for (tabelle, spalte) in [
        ("person_verbleib", "betreuungsstelle_id"),
        ("einsatz_person", "aktuelle_verbleib_betreuungsstelle_id"),
    ] {
        let fk: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT \"table\", \"to\", on_delete FROM pragma_foreign_key_list(?) \
                 WHERE \"from\" = ?",
        )
        .bind(tabelle)
        .bind(spalte)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            fk,
            vec![("betreuungsstelle".into(), "id".into(), "SET NULL".into())],
            "{tabelle}.{spalte} verweist mit SET NULL auf betreuungsstelle"
        );
    }
    let index: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_einsatz_person_verbleib_stelle'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(index, 1, "partieller Index für die Zählung je Stelle");
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0);
}

/// Alt-DB im 0021-Stand (`person_zugriff_audit`) mit FK-Zwang und minimalen Eltern-Tabellen.
async fn alt_db_person_zugriff_audit() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .expect("In-Memory-Pool");
    sqlx::raw_sql(
        "CREATE TABLE einsatz (id INTEGER PRIMARY KEY); \
             CREATE TABLE einsatz_person (id INTEGER PRIMARY KEY); \
             CREATE TABLE benutzer (id INTEGER PRIMARY KEY); \
             INSERT INTO einsatz (id) VALUES (1); \
             INSERT INTO einsatz_person (id) VALUES (1); \
             INSERT INTO benutzer (id) VALUES (1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!(
        "../../../../migrations/0021_person_zugriff_audit.sql"
    ))
    .execute(&pool)
    .await
    .unwrap();
    pool
}

/// Gemeinsamer Nachweis eines Leaf-Rebuilds von `person_zugriff_audit`, der nur den art-CHECK
/// um `neue_art` erweitert (0132 `druck`, 0141 `anhang`). Erwartet eine befüllte Alt-DB, deren
/// Zeile id 3 gelöscht ist (Sequenz > MAX(id)): Zeilen samt ids, Schema, DDL bis auf den
/// CHECK, keine Reste der Zwischentabelle, Sequenz, CHECK-Grenze, keine FK-Verletzung.
async fn pruefe_audit_rebuild(pool: &SqlitePool, migration: &'static str, neue_arten: &[&str]) {
    let neue_art = neue_arten[0];
    let schema_vorher = schema_von(pool, "person_zugriff_audit").await;
    let ddl = || async {
        let sql: String = sqlx::query_scalar(
            "SELECT sql FROM sqlite_master WHERE type = 'table' \
                 AND name = 'person_zugriff_audit'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        sql.replacen("CREATE TABLE \"person_zugriff_audit\"", "CREATE TABLE T", 1)
            .replacen("CREATE TABLE person_zugriff_audit_neu", "CREATE TABLE T", 1)
            .replacen("CREATE TABLE person_zugriff_audit", "CREATE TABLE T", 1)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let ddl_vorher = ddl().await;
    type Zeile = (i64, i64, Option<i64>, i64, String, String);
    let alle = "SELECT id, einsatz_id, person_id, benutzer_id, art, zugriff_at \
                    FROM person_zugriff_audit ORDER BY id";
    let zeilen_vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(pool).await.unwrap();

    // Ältere Umbauten tragen den Marker; ein Blatt-Umbau ab LLH-1659 kommt ohne aus
    // (`migrations/AGENTS.md`, „Tabellenumbau“). Steht er da, dann am Dateianfang.
    if migration.contains("-- no-transaction") {
        assert!(
            migration.starts_with("-- no-transaction"),
            "sqlx erkennt die Direktive nur am Dateianfang"
        );
    }
    sqlx::raw_sql(migration)
        .execute(pool)
        .await
        .expect("der Rebuild muss auf einer befüllten DB durchlaufen");

    let zeilen_nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(pool).await.unwrap();
    assert_eq!(
        zeilen_nachher, zeilen_vorher,
        "alle Zeilen samt ids verlustfrei kopiert"
    );
    assert_eq!(
        schema_von(pool, "person_zugriff_audit").await,
        schema_vorher,
        "Spalten, FKs und Indizes unverändert"
    );
    assert_eq!(
        neue_arten.iter().fold(ddl().await, |ddl, art| ddl.replacen(
            &format!(",'{art}'"),
            "",
            1
        )),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im art-CHECK"
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'person_zugriff_audit_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'person_zugriff_audit_neu')",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die Sequenz überlebt: die gelöschte id 3 wird nicht wiedervergeben.
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, NULL, 1, ?) RETURNING id",
    )
    .bind(neue_art)
    .fetch_one(pool)
    .await
    .expect("der neue CHECK nimmt die neue Art");
    assert_eq!(neue_id, 4, "AUTOINCREMENT-Sequenz bleibt erhalten");
    assert!(
        sqlx::query(
            "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
                 VALUES (1, NULL, 1, 'foo')",
        )
        .execute(pool)
        .await
        .is_err(),
        "der CHECK lehnt unbekannte Arten weiter ab"
    );
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
}

const MIGRATION_0132: &str =
    include_str!("../../../../migrations/0132_person_zugriff_audit_druck.sql");

// --- Migration 0132: Leaf-Rebuild von person_zugriff_audit mit Art 'druck' (LFH-727) ---
//
// Eine befüllte 0021-DB mit beiden Bestandsarten, deren höchste Zeile gelöscht ist
// (Sequenz > MAX(id)), und die echte 0132: ein vergessener Spaltenname, eine verlorene Zeile
// oder Sequenz fiele sonst nicht auf.
#[tokio::test]
async fn migration_0132_person_zugriff_audit_rebuild_erhaelt_zeilen_sequenz_und_schema() {
    let pool = alt_db_person_zugriff_audit().await;
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art, zugriff_at) \
             VALUES (1, 1, 1, 'detail', '2026-09-30 10:00:00'), \
                    (1, NULL, 1, 'export', '2026-09-30 10:01:00'), \
                    (1, 1, 1, 'detail', '2026-09-30 10:02:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit WHERE id = 3")
        .execute(&pool)
        .await
        .unwrap();

    pruefe_audit_rebuild(&pool, MIGRATION_0132, &["druck"]).await;
}

// Sind ALLE Zeilen gelöscht, kopiert der Rebuild nichts; ohne Übernahme der Sequenz begänne die
// Nummerierung wieder bei 1.
#[tokio::test]
async fn migration_0132_erhaelt_sequenz_auch_bei_leerer_tabelle() {
    let pool = alt_db_person_zugriff_audit().await;
    sqlx::query(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, 1, 1, 'detail'), (1, NULL, 1, 'export')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_zugriff_audit")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::raw_sql(MIGRATION_0132).execute(&pool).await.unwrap();
    let neue_id: i64 = sqlx::query_scalar(
        "INSERT INTO person_zugriff_audit (einsatz_id, person_id, benutzer_id, art) \
             VALUES (1, NULL, 1, 'druck') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neue_id, 3, "gelöschte ids werden nicht wiedervergeben");
}

// --- Migration 0154: Bytes der Karten-Hintergrundbilder auslagern (LFH-936) ---

/// Bestandsbilder überstehen den Umbau verlustfrei (Bytes und sha256 gleich, Metadaten samt
/// `ansicht_id`), die Tabelle trägt keine BLOB-Spalte mehr, Index und Fremdschlüssel stehen,
/// und das Löschen eines Bilds nimmt seine Bytes per CASCADE mit.
#[tokio::test]
async fn migration_0154_lagert_bytes_verlustfrei_aus() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 153).await;
    let (e, b) = bild_grundlage(&pool).await;
    let ansicht: i64 = sqlx::query_scalar(
        "INSERT INTO karten_ansicht (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let eins: Vec<u8> = (0..70_000u32).map(|i| (i % 251) as u8).collect();
    let zwei: Vec<u8> = (0..5_000u32).map(|i| (i % 13) as u8).collect();
    let bild_eins = altes_bild(&pool, e, b, &eins, Some(ansicht)).await;
    let bild_zwei = altes_bild(&pool, e, b, &zwei, None).await;
    type Meta = (i64, String, i64, String, i64, i64, i64, Option<i64>);
    let meta = || async {
        sqlx::query_as::<_, Meta>(
            "SELECT id, name, groesse, sha256, opazitaet, sichtbar, reihenfolge, ansicht_id \
                 FROM karte_hintergrundbild ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = meta().await;

    migriere_bis(&pool, 154).await;

    assert_eq!(meta().await, vorher, "Metadaten unverändert");
    let spalten: Vec<(String, String)> =
        sqlx::query_as("SELECT name, type FROM pragma_table_info('karte_hintergrundbild')")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(
        spalten
            .iter()
            .all(|(name, typ)| name != "daten" && typ != "BLOB"),
        "keine BLOB-Spalte mehr: {spalten:?}"
    );
    for (id, erwartet) in [(bild_eins, &eins), (bild_zwei, &zwei)] {
        let (daten, sha): (Vec<u8>, String) = sqlx::query_as(
            "SELECT d.daten, b.sha256 FROM karte_hintergrundbild_daten d \
                 JOIN karte_hintergrundbild b ON b.id = d.bild_id WHERE d.bild_id = ?",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(&daten, erwartet, "Bytes von Bild {id}");
        assert_eq!(sha256_hex(&daten), sha, "sha256 von Bild {id}");
    }
    let index: Option<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_karte_hintergrundbild_einsatz' AND tbl_name = 'karte_hintergrundbild'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert!(index.is_some(), "Index auf einsatz_id erhalten");
    // Das RENAME hat den Verweis der Bytes auf den endgültigen Namen umgeschrieben.
    let ziel: Vec<(String, String)> = sqlx::query_as(
        "SELECT \"table\", on_delete FROM pragma_foreign_key_list('karte_hintergrundbild_daten')",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        ziel,
        vec![("karte_hintergrundbild".to_string(), "CASCADE".to_string())]
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE instr(sql, 'karte_hintergrundbild_neu') > 0",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "kein Verweis auf die Zwischentabelle");
    let verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(verletzungen, 0);

    // ON DELETE SET NULL der Ansicht und CASCADE der Bytes gelten weiter.
    sqlx::query("DELETE FROM karten_ansicht WHERE id = ?")
        .bind(ansicht)
        .execute(&pool)
        .await
        .unwrap();
    let ansicht_id: Option<i64> =
        sqlx::query_scalar("SELECT ansicht_id FROM karte_hintergrundbild WHERE id = ?")
            .bind(bild_eins)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(ansicht_id, None);
    sqlx::query("DELETE FROM karte_hintergrundbild WHERE id = ?")
        .bind(bild_eins)
        .execute(&pool)
        .await
        .unwrap();
    let rest: Vec<i64> = sqlx::query_scalar("SELECT bild_id FROM karte_hintergrundbild_daten")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(rest, vec![bild_zwei], "CASCADE nimmt die Bytes mit");
}

// --- Migration 0159: Gerätekopplung für weitere Stellen (LFH-1040) ---

/// Der Rebuild von `geraet_kopplung` hält Codes, Ereignisse und Gerätesitzungen (alle drei
/// hängen per CASCADE an der Tabelle), nimmt die neuen Ansichten, bindet höchstens eine
/// Stelle und hält eine Kopplung über das Löschen ihres Abschnitts.
#[tokio::test]
async fn migration_0159_erhaelt_kinder_und_bindet_hoechstens_eine_stelle() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 158).await;
    let (e, b) = bild_grundlage(&pool).await;
    let g: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'UHS 1 · Tablet', 'geraet-1', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'sonstige', 'UHS 1', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let k: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, uhs_id, bezeichnung, \
                erstellt_von, laeuft_ab_at) \
             VALUES (?, ?, 'uhs-tablet', ?, 'Tablet', ?, '2099-01-01 00:00:00') RETURNING id",
    )
    .bind(e)
    .bind(g)
    .bind(uhs)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
             VALUES (?, 'hash', '2099-01-01 00:00:00')",
    )
    .bind(k)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von) \
             VALUES (?, 'angelegt', ?)",
    )
    .bind(k)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, expires_at, kopplung_id) \
             VALUES ('s1', ?, '2099-01-01 00:00:00', ?)",
    )
    .bind(g)
    .bind(k)
    .execute(&pool)
    .await
    .unwrap();
    let zaehle = |tabelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {tabelle}"
            )))
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };

    migriere_bis(&pool, 159).await;

    for t in [
        "geraet_kopplung",
        "geraet_kopplungscode",
        "geraet_kopplung_ereignis",
        "session",
    ] {
        assert_eq!(zaehle(t).await, 1, "{t} überlebt den Umbau");
    }
    let (ansicht, uhs_nachher): (String, Option<i64>) =
        sqlx::query_as("SELECT ansicht, uhs_id FROM geraet_kopplung WHERE id = ?")
            .bind(k)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((ansicht.as_str(), uhs_nachher), ("uhs-tablet", Some(uhs)));
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'geraet_kopplung_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die Kaskade wirkt weiter auf die umgebaute Tabelle.
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let neu = |benutzer: &'static str, ansicht: &'static str, uhs: Option<i64>, ab: Option<i64>| {
        let pool = pool.clone();
        async move {
            let g: i64 = sqlx::query_scalar(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                     VALUES (1, ?, ?, 'h') RETURNING id",
            )
            .bind(benutzer)
            .bind(benutzer)
            .fetch_one(&pool)
            .await
            .unwrap();
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, uhs_id, \
                        abschnitt_id, bezeichnung, erstellt_von, laeuft_ab_at) \
                     VALUES (?, ?, ?, ?, ?, 'Gerät', ?, '2099-01-01 00:00:00') RETURNING id",
            )
            .bind(e)
            .bind(g)
            .bind(ansicht)
            .bind(uhs)
            .bind(ab)
            .bind(b)
            .fetch_one(&pool)
            .await
        }
    };
    let am_abschnitt = neu("a", "einsatzabschnitt", None, Some(abschnitt))
        .await
        .expect("der neue CHECK nimmt 'einsatzabschnitt'");
    for a in ["betreuungsstelle", "bereitstellungsraum", "verpflegung"] {
        neu(a, a, None, None)
            .await
            .unwrap_or_else(|f| panic!("der CHECK nimmt {a}: {f}"));
    }
    assert!(
        neu("x", "teleport", None, None).await.is_err(),
        "unbekannte Ansicht abgelehnt"
    );
    assert!(
        neu("y", "einsatzabschnitt", Some(uhs), Some(abschnitt))
            .await
            .is_err(),
        "höchstens eine Stelle"
    );

    // Ein gelöschter Abschnitt hält die (vorher widerrufene) Kopplung: SET NULL.
    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(abschnitt)
        .execute(&pool)
        .await
        .expect("das Löschen des Abschnitts scheitert nicht am Verweis");
    let ab_nachher: Option<i64> =
        sqlx::query_scalar("SELECT abschnitt_id FROM geraet_kopplung WHERE id = ?")
            .bind(am_abschnitt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(ab_nachher, None);

    sqlx::query("DELETE FROM geraet_kopplung WHERE id = ?")
        .bind(k)
        .execute(&pool)
        .await
        .unwrap();
    for t in [
        "geraet_kopplungscode",
        "geraet_kopplung_ereignis",
        "session",
    ] {
        assert_eq!(
            zaehle(t).await,
            0,
            "{t} hängt weiter per CASCADE an der Kopplung"
        );
    }
}

// --- Migration 0176: freies_zeichen-Rebuild für die Zeichenbeschreibung (LFH-836, D2) ---
//
// Geprüft an einem Zeichen, das VOR dem Rebuild existiert (auf der leeren Vorlage bliebe ein
// Kopierfehler unsichtbar): es übersteht den Umbau mit allen Spalten, die Fremdschlüssel und
// der Index sind dieselben, CASCADE und SET NULL wirken weiter, und der CHECK verlangt genau
// eine Form — Zeichenbeschreibung oder Grundzeichen.
#[tokio::test]
async fn migration_0176_freies_zeichen_rebuild_erhaelt_bestand_und_verlangt_genau_eine_form() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    let bis = |version: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version <= version)
                .cloned()
                .collect(),
        ),
        ..Migrator::DEFAULT
    };
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    bis(175).run(&pool).await.expect("Migrationen bis 0175");

    let indizes = || async {
        sqlx::query_scalar::<_, String>(
            "SELECT name FROM sqlite_master WHERE type = 'index' \
                 AND tbl_name = 'freies_zeichen' AND sql IS NOT NULL ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let fremdschluessel = || async {
        sqlx::query_as::<_, (String, String, String, String)>(
            "SELECT \"table\", \"from\", \"to\", on_delete \
                 FROM pragma_foreign_key_list('freies_zeichen') ORDER BY \"from\"",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let indizes_vorher = indizes().await;
    let fks_vorher = fremdschluessel().await;
    assert_eq!(
        fks_vorher.len(),
        3,
        "einsatz, benutzer, karten_ansicht: {fks_vorher:?}"
    );

    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let a: i64 = sqlx::query_scalar(
        "INSERT INTO karten_ansicht (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let z: i64 = sqlx::query_scalar(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, grundzeichen, organisation, \
                fachaufgabe, symbol, einheit, funktion, farbe, label, erstellt_von, ansicht_id) \
             VALUES (?, 50.1, 8.6, 'einheit', 'feuerwehr', 'brandbekaempfung', 'kran', 'zug', \
                'zugtrupp', '#ff0000', 'A', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(a)
    .fetch_one(&pool)
    .await
    .unwrap();
    let zeile = |id: i64| {
        let pool = pool.clone();
        async move {
            let r = sqlx::query(
                "SELECT einsatz_id, lat, lon, grundzeichen, organisation, fachaufgabe, \
                        symbol, einheit, funktion, farbe, label, erstellt_von, erstellt_at, \
                        geaendert_at, ansicht_id FROM freies_zeichen WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .expect("das Zeichen behält seine id");
            (
                (
                    r.get::<i64, _>(0),
                    r.get::<f64, _>(1),
                    r.get::<f64, _>(2),
                    r.get::<Option<String>, _>(3),
                ),
                (
                    r.get::<Option<String>, _>(4),
                    r.get::<Option<String>, _>(5),
                    r.get::<Option<String>, _>(6),
                    r.get::<Option<String>, _>(7),
                    r.get::<Option<String>, _>(8),
                    r.get::<Option<String>, _>(9),
                    r.get::<Option<String>, _>(10),
                ),
                (
                    r.get::<Option<i64>, _>(11),
                    r.get::<String, _>(12),
                    r.get::<String, _>(13),
                    r.get::<Option<i64>, _>(14),
                ),
            )
        }
    };
    let vor_dem_umbau = zeile(z).await;

    bis(176)
        .run(&pool)
        .await
        .expect("0176 läuft auf einer DB mit Bestand");

    assert_eq!(
        zeile(z).await,
        vor_dem_umbau,
        "Zeile übersteht den Rebuild unverändert"
    );
    let spec: Option<String> =
        sqlx::query_scalar("SELECT zeichen_spec FROM freies_zeichen WHERE id = ?")
            .bind(z)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        spec, None,
        "kein Backfill: der Bestand behält seine Altform"
    );
    assert_eq!(indizes().await, indizes_vorher, "derselbe Index");
    assert_eq!(
        fremdschluessel().await,
        fks_vorher,
        "dieselben Fremdschlüssel"
    );
    let fk: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 0, "kein hängender Fremdschlüssel nach dem Rebuild");

    // Genau eine Form: Zeichenbeschreibung ohne Grundzeichen geht …
    let spec_json = r#"{"v":1,"freestanding":{"kind":"pictogram","pictogram":"x"}}"#;
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, zeichen_spec, erstellt_von) \
             VALUES (?, 50.2, 8.7, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(spec_json)
    .bind(b)
    .fetch_one(&pool)
    .await
    .expect("Zeichenbeschreibung allein ist eine Form");
    // … beide zugleich nicht …
    let beide = sqlx::query(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, grundzeichen, zeichen_spec, \
                erstellt_von) VALUES (?, 50.2, 8.7, 'einheit', ?, ?)",
    )
    .bind(e)
    .bind(spec_json)
    .bind(b)
    .execute(&pool)
    .await;
    assert!(beide.is_err(), "beide Formen zugleich verletzen den CHECK");
    // … und keine auch nicht.
    let keine = sqlx::query(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, erstellt_von) \
             VALUES (?, 50.2, 8.7, ?)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await;
    assert!(keine.is_err(), "keine Form verletzt den CHECK");
    let umschreiben = sqlx::query("UPDATE freies_zeichen SET zeichen_spec = ? WHERE id = ?")
        .bind(spec_json)
        .bind(z)
        .execute(&pool)
        .await;
    assert!(
        umschreiben.is_err(),
        "auch ein UPDATE darf nicht zwei Formen hinterlassen"
    );

    // SET NULL beim Löschen der Ansicht, CASCADE beim Löschen des Einsatzes.
    sqlx::query("DELETE FROM karten_ansicht WHERE id = ?")
        .bind(a)
        .execute(&pool)
        .await
        .unwrap();
    let ansicht: Option<i64> =
        sqlx::query_scalar("SELECT ansicht_id FROM freies_zeichen WHERE id = ?")
            .bind(z)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        ansicht, None,
        "ON DELETE SET NULL auf karten_ansicht wirkt weiter"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM freies_zeichen WHERE id IN (?, ?)")
        .bind(z)
        .bind(neu)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "ON DELETE CASCADE auf einsatz wirkt weiter");
}

// --- Migration 0182: Einheiten je ETB-Eintrag festhalten (LLH-1175) ---

/// Die Rückfüllung übernimmt für jeden Auftragseintrag die heutigen Einheiten-Empfänger,
/// also genau das, was der Filter bis 0181 zeigte; andere Empfängertypen und Einträge ohne
/// Auftrag bleiben draußen. Die Einsatz-Löschung räumt die Zeilen über `etb_eintrag` ab.
#[tokio::test]
async fn migration_0182_fuellt_einheiten_aus_den_heutigen_empfaengern() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 181).await;
    let (e, b) = bild_grundlage(&pool).await;
    let mut einheiten = Vec::new();
    for name in ["Logistiktrupp", "Sanitätszug", "Bergungsgruppe"] {
        einheiten.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let auftrag: i64 = sqlx::query_scalar(
        "INSERT INTO auftrag (einsatz_id, lfd_nr, auftrag_text, erteilt_at, erstellt_von_id) \
             VALUES (?, 1, 'Sandsäcke', '2026-10-12 10:00:00', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    for einheit in &einheiten[..2] {
        sqlx::query(
                "INSERT INTO auftrag_empfaenger (auftrag_id, empfaenger_typ, einheit_id, snap_anzeige) \
                 VALUES (?, 'einheit', ?, 'x')",
            )
            .bind(auftrag)
            .bind(einheit)
            .execute(&pool)
            .await
            .unwrap();
    }
    sqlx::query(
        "INSERT INTO auftrag_empfaenger (auftrag_id, empfaenger_typ, funktion_text, snap_anzeige) \
             VALUES (?, 'funktion', 'S4', 'S4')",
    )
    .bind(auftrag)
    .execute(&pool)
    .await
    .unwrap();
    let mut eintraege = Vec::new();
    for (lfd, auftrag_id) in [(1, Some(auftrag)), (2, Some(auftrag)), (3, None)] {
        eintraege.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, \
                        ereigniszeit, auftrag_id) \
                     VALUES (?, ?, 'anordnung', 'x', ?, '2026-10-12 10:00:00', ?) RETURNING id",
            )
            .bind(e)
            .bind(lfd)
            .bind(b)
            .bind(auftrag_id)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }

    migriere_bis(&pool, 182).await;

    let zeilen: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT eintrag_id, einheit_id FROM etb_eintrag_einheit ORDER BY eintrag_id, einheit_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let (l, s) = (einheiten[0], einheiten[1]);
    assert_eq!(
        zeilen,
        vec![
            (eintraege[0], l),
            (eintraege[0], s),
            (eintraege[1], l),
            (eintraege[1], s)
        ]
    );

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag_einheit")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "ON DELETE CASCADE über etb_eintrag");
}

// --- Migration 0193: Kräfte entlassen statt löschen (LLH-1079) ---

/// Der Neubau der Zeitachse übernimmt den Bestand Zeile für Zeile (samt Fan-out-Bezug und
/// Streichung), verweist auf Person und Einheit ohne `ON DELETE` und kennt die Quelle
/// `disposition`. Die Dispositionstabellen tragen den Lebenszustand, der Bestand bleibt aktiv.
#[tokio::test]
async fn migration_0193_baut_die_zeitachse_ohne_kaskade_und_uebernimmt_den_bestand() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 192).await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, einheit_id) \
             VALUES (?, 'Anna', ?) RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .fetch_one(&pool)
    .await
    .unwrap();
    let ursprung: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von, erfasst_at) \
             VALUES (?, ?, 'eintreffen', '2026-10-13 06:40:00', 'status', ?, \
                     '2026-10-13 06:40:01') RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, personal_id, art, zeitpunkt_at, quelle, ursprung_id, notiz, \
                 erfasst_von, erfasst_at, gestrichen_at, gestrichen_von, streichgrund) \
             VALUES (?, ?, 'eintreffen', '2026-10-13 06:40:00', 'einheit', ?, 'Notiz', ?, \
                     '2026-10-13 06:40:01', '2026-10-13 07:00:00', ?, 'verwechselt')",
    )
    .bind(e)
    .bind(person)
    .bind(ursprung)
    .bind(b)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    #[derive(Debug, PartialEq, sqlx::FromRow)]
    struct Zeile {
        id: i64,
        einsatz_id: i64,
        einheit_id: Option<i64>,
        personal_id: Option<i64>,
        art: String,
        zeitpunkt_at: String,
        quelle: String,
        ursprung_id: Option<i64>,
        notiz: Option<String>,
        erfasst_von: i64,
        erfasst_at: String,
        gestrichen_at: Option<String>,
        gestrichen_von: Option<i64>,
        streichgrund: Option<String>,
    }
    let lies = |pool: SqlitePool| async move {
        sqlx::query_as::<_, Zeile>(
            "SELECT id, einsatz_id, einheit_id, personal_id, art, zeitpunkt_at, quelle, \
                        ursprung_id, notiz, erfasst_von, erfasst_at, gestrichen_at, \
                        gestrichen_von, streichgrund \
                 FROM einsatz_kraft_zeitachse ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = lies(pool.clone()).await;

    migriere_bis(&pool, 193).await;

    assert_eq!(lies(pool.clone()).await, vorher, "Bestand Zeile für Zeile");
    let fks: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"from\", \"table\", on_delete \
             FROM pragma_foreign_key_list('einsatz_kraft_zeitachse') ORDER BY \"from\"",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let fk = |spalte: &str| {
        fks.iter()
            .find(|(f, _, _)| f == spalte)
            .map(|(_, t, d)| (t.as_str(), d.as_str()))
            .unwrap_or_else(|| panic!("FK {spalte} fehlt: {fks:?}"))
    };
    assert_eq!(fk("einheit_id"), ("einsatz_einheit", "NO ACTION"));
    assert_eq!(fk("personal_id"), ("einsatz_personal", "NO ACTION"));
    assert_eq!(fk("einsatz_id"), ("einsatz", "CASCADE"));
    assert_eq!(
        fk("ursprung_id"),
        ("einsatz_kraft_zeitachse", "SET NULL"),
        "Selbstbezug auf die neue Tabelle, nicht auf die alte"
    );
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_index_list('einsatz_kraft_zeitachse') \
             WHERE origin = 'c' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        [
            "idx_zeitachse_einheit",
            "idx_zeitachse_einsatz",
            "idx_zeitachse_personal",
            "idx_zeitachse_ursprung"
        ]
    );
    sqlx::query(
        "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, personal_id, art, zeitpunkt_at, quelle, erfasst_von) \
             VALUES (?, ?, 'entlassung', '2026-10-13 14:00:00', 'disposition', ?)",
    )
    .bind(e)
    .bind(person)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Quelle disposition");

    for tabelle in ["einsatz_personal", "einsatz_fahrzeug", "einsatz_material"] {
        let spalten: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT name FROM pragma_table_info('{tabelle}') WHERE name LIKE 'beendet_%' \
                 ORDER BY name"
        )))
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            spalten,
            ["beendet_als", "beendet_at", "beendet_von"],
            "{tabelle}"
        );
    }
    let aktiv: (Option<String>, Option<String>) =
        sqlx::query_as("SELECT beendet_at, beendet_als FROM einsatz_personal WHERE id = ?")
            .bind(person)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktiv, (None, None), "Bestand bleibt aktiv");
    let falsch = sqlx::query("UPDATE einsatz_personal SET beendet_als = 'geloescht'")
        .execute(&pool)
        .await;
    assert!(
        falsch.is_err(),
        "beendet_als kennt nur entlassen und storniert"
    );
    let aufgeloest: Option<String> =
        sqlx::query_scalar("SELECT aufgeloest_at FROM einsatz_einheit WHERE id = ?")
            .bind(einheit)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aufgeloest, None);
}

// --- Migration 0207: Eintreffen am Bereitstellungsraum (LLH-1075) ---

/// Zeitachse mit Einheit, Person, Fan-out und Streichung auf dem Stand vor 0207; liefert
/// (einsatz, benutzer, einheit, person).
async fn bild_zeitachse_vor_0207(pool: &SqlitePool) -> (i64, i64, i64, i64) {
    let (e, b) = bild_grundlage(pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'HLF 20') RETURNING id",
    )
    .bind(e)
    .fetch_one(pool)
    .await
    .unwrap();
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, einheit_id) \
             VALUES (?, 'Anna', ?) RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .fetch_one(pool)
    .await
    .unwrap();
    let ursprung: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von, erfasst_at) \
             VALUES (?, ?, 'eintreffen', '2026-10-15 14:00:00', 'status', ?, \
                     '2026-10-15 14:00:01') RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_kraft_zeitachse \
                (einsatz_id, personal_id, art, zeitpunkt_at, quelle, ursprung_id, notiz, \
                 erfasst_von, erfasst_at, gestrichen_at, gestrichen_von, streichgrund) \
             VALUES (?, ?, 'eintreffen', '2026-10-15 14:00:00', 'einheit', ?, 'Notiz', ?, \
                     '2026-10-15 14:00:01', '2026-10-15 14:10:00', ?, 'verwechselt'), \
                    (?, ?, 'entlassung', '2026-10-15 16:00:00', 'disposition', NULL, NULL, ?, \
                     '2026-10-15 16:00:01', NULL, NULL, NULL)",
    )
    .bind(e)
    .bind(person)
    .bind(ursprung)
    .bind(b)
    .bind(b)
    .bind(e)
    .bind(person)
    .bind(b)
    .execute(pool)
    .await
    .unwrap();
    (e, b, einheit, person)
}

#[derive(Debug, PartialEq, sqlx::FromRow)]
struct ZeitachseZeile {
    id: i64,
    einsatz_id: i64,
    einheit_id: Option<i64>,
    personal_id: Option<i64>,
    art: String,
    zeitpunkt_at: String,
    quelle: String,
    ursprung_id: Option<i64>,
    notiz: Option<String>,
    erfasst_von: i64,
    erfasst_at: String,
    gestrichen_at: Option<String>,
    gestrichen_von: Option<i64>,
    streichgrund: Option<String>,
}

async fn zeitachse_zeilen(pool: &SqlitePool) -> Vec<ZeitachseZeile> {
    sqlx::query_as::<_, ZeitachseZeile>(
        "SELECT id, einsatz_id, einheit_id, personal_id, art, zeitpunkt_at, quelle, \
                    ursprung_id, notiz, erfasst_von, erfasst_at, gestrichen_at, \
                    gestrichen_von, streichgrund \
             FROM einsatz_kraft_zeitachse ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Der Neubau übernimmt den Bestand Zeile für Zeile samt `id`, `ursprung_id` und Streichung;
/// Fremdschlüssel und Indizes bleiben wie nach 0193.
#[tokio::test]
async fn migration_0207_zeitachse_bestand_erhalten() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    bild_zeitachse_vor_0207(&pool).await;
    let vorher = zeitachse_zeilen(&pool).await;
    assert_eq!(vorher.len(), 3);

    migriere_bis(&pool, 207).await;

    assert_eq!(
        zeitachse_zeilen(&pool).await,
        vorher,
        "Bestand Zeile für Zeile"
    );
    let fks: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"from\", \"table\", on_delete \
             FROM pragma_foreign_key_list('einsatz_kraft_zeitachse') ORDER BY \"from\"",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let fk = |spalte: &str| {
        fks.iter()
            .find(|(f, _, _)| f == spalte)
            .map(|(_, t, d)| (t.as_str(), d.as_str()))
            .unwrap_or_else(|| panic!("FK {spalte} fehlt: {fks:?}"))
    };
    assert_eq!(fk("einheit_id"), ("einsatz_einheit", "NO ACTION"));
    assert_eq!(fk("personal_id"), ("einsatz_personal", "NO ACTION"));
    assert_eq!(fk("einsatz_id"), ("einsatz", "CASCADE"));
    assert_eq!(
        fk("ursprung_id"),
        ("einsatz_kraft_zeitachse", "SET NULL"),
        "Selbstbezug auf die neue Tabelle, nicht auf die alte"
    );
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_index_list('einsatz_kraft_zeitachse') \
             WHERE origin = 'c' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        [
            "idx_zeitachse_einheit",
            "idx_zeitachse_einsatz",
            "idx_zeitachse_personal",
            "idx_zeitachse_ursprung"
        ]
    );
    let alt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'einsatz_kraft_zeitachse_alt'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(alt, 0, "die alte Tabelle ist weg");
}

/// LLH-1107: `lat`/`lon` am Bereitstellungsraum. Eine Bestandszeile von vorher behält jeden
/// Wert, die Koordinate ist leer; beide Spalten existieren.
#[tokio::test]
async fn migration_0209_bereitstellungsraum_lage() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 208).await;
    let (e, b) = bild_grundlage(&pool).await;
    let a: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO bereitstellungsraum \
                (id, einsatz_id, abschnitt_id, bezeichnung, standort, notiz, status, \
                 erfasst_at, erfasst_von, geaendert_at, geaendert_von, storniert_at) \
             VALUES (7, ?, ?, 'BR Sportplatz', 'Sportplatz Nord', 'Zufahrt Süd', 'aktiv', \
                     '2026-10-01 08:00:00', ?, '2026-10-01 09:00:00', ?, NULL)",
    )
    .bind(e)
    .bind(a)
    .bind(b)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    type Zeile = (
        i64,
        i64,
        Option<i64>,
        String,
        Option<String>,
        Option<String>,
        String,
        String,
        i64,
        String,
        i64,
        Option<String>,
    );
    let lies = |pool: SqlitePool| async move {
        sqlx::query_as::<_, Zeile>(
            "SELECT id, einsatz_id, abschnitt_id, bezeichnung, standort, notiz, status, \
                        erfasst_at, erfasst_von, geaendert_at, geaendert_von, storniert_at \
                 FROM bereitstellungsraum ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = lies(pool.clone()).await;

    migriere_bis(&pool, 209).await;

    assert_eq!(lies(pool.clone()).await, vorher, "Bestand unverändert");
    let koordinate: (Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT lat, lon FROM bereitstellungsraum WHERE id = 7")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(koordinate, (None, None));
    let spalten: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, type FROM pragma_table_info('bereitstellungsraum') \
             WHERE name IN ('lat', 'lon') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        [
            ("lat".to_string(), "REAL".to_string()),
            ("lon".to_string(), "REAL".to_string())
        ]
    );
}

/// Die Quelle `bereitstellungsraum` ist erlaubt, eine unbekannte scheitert weiter am CHECK.
#[tokio::test]
async fn migration_0207_quelle_bereitstellungsraum() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 207).await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'HLF 20') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einfuegen = |quelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_kraft_zeitachse \
                        (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von) \
                     VALUES (?, ?, 'eintreffen', '2026-10-15 14:30:00', ?, ?)",
            )
            .bind(e)
            .bind(einheit)
            .bind(quelle)
            .bind(b)
            .execute(&pool)
            .await
        }
    };
    einfuegen("bereitstellungsraum")
        .await
        .expect("Quelle bereitstellungsraum");
    assert!(einfuegen("tor").await.is_err(), "unbekannte Quelle");
}

/// Eine Einheit oder Person mit Ereignissen lässt sich weiter nicht löschen (FK ohne
/// `ON DELETE`), das Löschen des Einsatzes nimmt alles mit.
#[tokio::test]
async fn migration_0207_kraft_mit_zeitachse_nicht_loeschbar() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    let (e, _b, einheit, person) = bild_zeitachse_vor_0207(&pool).await;
    migriere_bis(&pool, 207).await;

    sqlx::query("UPDATE einsatz_personal SET einheit_id = NULL WHERE id = ?")
        .bind(person)
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
            .bind(einheit)
            .execute(&pool)
            .await
            .is_err(),
        "Einheit mit Zeitachse"
    );
    assert!(
        sqlx::query("DELETE FROM einsatz_personal WHERE id = ?")
            .bind(person)
            .execute(&pool)
            .await
            .is_err(),
        "Person mit Zeitachse"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("der Einsatz nimmt Kräfte und Zeitachse mit");
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_kraft_zeitachse")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0);
}

/// `br_belegung.client_id` ist je Einsatz eindeutig, in einem anderen Einsatz frei und ohne
/// Schlüssel beliebig oft leer; die Einheit trägt die vier Spalten des Kennzeichens. Ein
/// späterer Neubau von `br_belegung` (LLH-1085) muss Spalte und Teilindex mitnehmen.
#[tokio::test]
async fn migration_0207_br_belegung_client_id() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 207).await;
    let (e, b) = bild_grundlage(&pool).await;
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage 2') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut raeume = Vec::new();
    for einsatz in [e, e2] {
        raeume.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, \
                        geaendert_von) VALUES (?, 'BR Sportplatz', ?, ?) RETURNING id",
            )
            .bind(einsatz)
            .bind(b)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let belegen = |einsatz: i64, br: i64, client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO br_belegung \
                        (einsatz_id, br_id, objekt_typ, objekt_id, art, erfasst_von, client_id) \
                     VALUES (?, ?, 'einheit', 1, 'eintritt', ?, ?)",
            )
            .bind(einsatz)
            .bind(br)
            .bind(b)
            .bind(client_id)
            .execute(&pool)
            .await
        }
    };
    belegen(e, raeume[0], Some("a1")).await.unwrap();
    assert!(
        belegen(e, raeume[0], Some("a1")).await.is_err(),
        "derselbe Schlüssel im selben Einsatz"
    );
    belegen(e2, raeume[1], Some("a1"))
        .await
        .expect("derselbe Schlüssel in einem anderen Einsatz");
    belegen(e, raeume[0], None).await.unwrap();
    belegen(e, raeume[0], None)
        .await
        .expect("ohne Schlüssel beliebig oft");

    let spalten: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_table_info('einsatz_einheit') \
             WHERE name LIKE 'uebernahme_%' OR name LIKE 'uebernommen_%' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        [
            "uebernahme_meldung_id",
            "uebernahme_offen_seit",
            "uebernommen_at",
            "uebernommen_von"
        ]
    );
}

// --- LLH-1085: Abruf aus dem Bereitstellungsraum (0208) ---

#[derive(Debug, PartialEq, sqlx::FromRow)]
struct BelegungZeile {
    id: i64,
    einsatz_id: i64,
    br_id: i64,
    objekt_typ: String,
    objekt_id: i64,
    art: String,
    notiz: Option<String>,
    zeitpunkt_at: String,
    erfasst_von: i64,
    client_id: Option<String>,
}

async fn belegung_zeilen(pool: &SqlitePool) -> Vec<BelegungZeile> {
    sqlx::query_as::<_, BelegungZeile>(
        "SELECT id, einsatz_id, br_id, objekt_typ, objekt_id, art, notiz, zeitpunkt_at, \
                    erfasst_von, client_id \
             FROM br_belegung ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Der Neubau von `br_belegung` (design.md D4) übernimmt den Bestand Zeile für Zeile samt
/// `id` und `client_id`, hängt die AUTOINCREMENT-Sequenz um (die gelöschte höchste Zeile
/// bleibt verbraucht), behält Unique-Teilindex und Indizes und lässt die neuen Arten nur mit
/// den passenden Bezügen zu.
#[tokio::test]
async fn migration_0208_br_belegung_neubau_erhaelt_zeilen_sequenz_und_schema() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 207).await;
    let (e, b) = bild_grundlage(&pool).await;
    let br: i64 = sqlx::query_scalar(
        "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, \
                geaendert_von) VALUES (?, 'BR Sportplatz', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    for (art, notiz, client_id) in [
        ("eintritt", None, Some("c-1")),
        ("wechsel", Some("Notiz"), None),
        ("austritt", None, None),
        ("eintritt", None, None),
    ] {
        sqlx::query(
            "INSERT INTO br_belegung (einsatz_id, br_id, objekt_typ, objekt_id, art, notiz, \
                    zeitpunkt_at, erfasst_von, client_id) \
                 VALUES (?, ?, 'einheit', 7, ?, ?, '2026-10-16 13:42:00', ?, ?)",
        )
        .bind(e)
        .bind(br)
        .bind(art)
        .bind(notiz)
        .bind(b)
        .bind(client_id)
        .execute(&pool)
        .await
        .unwrap();
    }
    sqlx::query("DELETE FROM br_belegung WHERE id = 4")
        .execute(&pool)
        .await
        .unwrap();
    let vorher = belegung_zeilen(&pool).await;
    assert_eq!(vorher.len(), 3);

    migriere_bis(&pool, 208).await;

    assert_eq!(
        belegung_zeilen(&pool).await,
        vorher,
        "Bestand Zeile für Zeile"
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name = 'br_belegung_neu') \
                  + (SELECT COUNT(*) FROM sqlite_sequence WHERE name = 'br_belegung_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    let seq: i64 = sqlx::query_scalar("SELECT seq FROM sqlite_sequence WHERE name = 'br_belegung'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(seq, 4, "Sequenz bleibt der alte Wert");

    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_index_list('br_belegung') WHERE origin = 'c' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        [
            "idx_br_belegung_auftrag",
            "idx_br_belegung_br",
            "idx_br_belegung_client_id",
            "idx_br_belegung_objekt",
            "idx_br_belegung_ziel_abschnitt"
        ]
    );
    let fks: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"from\", \"table\", on_delete \
             FROM pragma_foreign_key_list('br_belegung') ORDER BY \"from\"",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        fks,
        [
            ("auftrag_id".into(), "auftrag".into(), "SET NULL".into()),
            (
                "br_id".into(),
                "bereitstellungsraum".into(),
                "NO ACTION".into()
            ),
            ("einsatz_id".into(), "einsatz".into(), "CASCADE".into()),
            ("erfasst_von".into(), "benutzer".into(), "NO ACTION".into()),
            (
                "ziel_abschnitt_id".into(),
                "einsatzabschnitt".into(),
                "SET NULL".into()
            ),
        ],
        "mit_abruf_id ohne Fremdschlüssel"
    );

    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'EA Deich') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let auftrag: i64 = sqlx::query_scalar(
        "INSERT INTO auftrag (einsatz_id, auftrag_text, erteilt_at, erstellt_von_id) \
             VALUES (?, 'Sandsackverbau', '2026-10-16 14:30:00', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einfuegen = |art: &'static str,
                     ziel: Option<i64>,
                     anzeige: Option<&'static str>,
                     auftrag_id: Option<i64>,
                     mit: Option<i64>,
                     client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO br_belegung (einsatz_id, br_id, objekt_typ, objekt_id, art, \
                        erfasst_von, ziel_abschnitt_id, ziel_anzeige, auftrag_id, mit_abruf_id, \
                        client_id) \
                     VALUES (?, ?, 'einheit', 8, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            )
            .bind(e)
            .bind(br)
            .bind(art)
            .bind(b)
            .bind(ziel)
            .bind(anzeige)
            .bind(auftrag_id)
            .bind(mit)
            .bind(client_id)
            .fetch_one(&pool)
            .await
        }
    };
    let abruf = einfuegen(
        "abruf",
        Some(abschnitt),
        Some("EA Deich"),
        Some(auftrag),
        None,
        None,
    )
    .await
    .expect("Abruf mit Ziel und Auftrag");
    assert_eq!(abruf, 5, "nächster Insert über dem alten Höchstwert");
    einfuegen("abruf", None, None, None, Some(abruf), None)
        .await
        .expect("mitgenommene Untereinheit");
    einfuegen("abruf_aufgehoben", None, None, None, None, None)
        .await
        .expect("Rücknahme");
    assert!(
        einfuegen("eintritt", None, Some("EA Deich"), None, None, None)
            .await
            .is_err(),
        "Ziel nur am Abruf"
    );
    assert!(
        einfuegen("austritt", None, None, None, Some(abruf), None)
            .await
            .is_err(),
        "mit_abruf_id nur am Abruf"
    );
    assert!(
        einfuegen("abruf", None, Some("EA Deich"), None, Some(abruf), None)
            .await
            .is_err(),
        "mitgenommen ohne eigenes Ziel"
    );
    assert!(
        einfuegen("umzug", None, None, None, None, None)
            .await
            .is_err(),
        "unbekannte Art"
    );
    assert!(
        einfuegen("eintritt", None, None, None, None, Some("c-1"))
            .await
            .is_err(),
        "client_id bleibt je Einsatz eindeutig"
    );

    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(abschnitt)
        .execute(&pool)
        .await
        .unwrap();
    let (ziel, anzeige): (Option<i64>, Option<String>) =
        sqlx::query_as("SELECT ziel_abschnitt_id, ziel_anzeige FROM br_belegung WHERE id = ?")
            .bind(abruf)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((ziel, anzeige.as_deref()), (None, Some("EA Deich")));
}

// --- LLH-1817: Einsatzrolle Mitarbeit (0358) ---

/// Der Neubau von `einsatz_mitgliedschaft` übernimmt den Bestand samt Führungsstelle und
/// -funktion, nimmt `mitarbeit` in den Rollen-CHECK auf, lehnt Unbekanntes weiter ab und legt
/// Index sowie die sechs Spiegel-Trigger neu an.
#[tokio::test]
async fn migration_0358_mitgliedschaft_neubau_erhaelt_zeilen_trigger_und_schema() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 357).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                zugewiesen_at, fuehrungsstelle, fuehrungsfunktion) \
             VALUES (?, ?, 'fuehrungspersonal', '2026-10-16 13:42:00', 'EL-Stelle', 's2')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    type Zeile = (i64, i64, String, String, Option<String>, Option<String>);
    let lesen = || {
        sqlx::query_as::<_, Zeile>(
            "SELECT einsatz_id, benutzer_id, einsatz_rolle, zugewiesen_at, fuehrungsstelle, \
                    fuehrungsfunktion FROM einsatz_mitgliedschaft ORDER BY benutzer_id",
        )
        .fetch_all(&pool)
    };
    let vorher = lesen().await.unwrap();
    assert_eq!(vorher.len(), 1);

    migriere_bis(&pool, 358).await;

    assert_eq!(lesen().await.unwrap(), vorher, "Bestand unverändert");
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'einsatz_mitgliedschaft_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    let namen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE tbl_name = 'einsatz_mitgliedschaft' \
             AND (type = 'trigger' OR name = 'idx_mitgliedschaft_benutzer') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        namen,
        [
            "einsatz_mitgliedschaft_spiegellog_d",
            "einsatz_mitgliedschaft_spiegellog_i",
            "einsatz_mitgliedschaft_spiegellog_u",
            "einsatz_mitgliedschaft_spiegelschutz_d",
            "einsatz_mitgliedschaft_spiegelschutz_i",
            "einsatz_mitgliedschaft_spiegelschutz_u",
            "idx_mitgliedschaft_benutzer",
        ]
    );

    let weiterer: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'M', 'm', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'mitarbeit')",
    )
    .bind(e)
    .bind(weiterer)
    .execute(&pool)
    .await
    .expect("mitarbeit ist erlaubt");
    let protokoll: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_aenderung \
             WHERE einsatz_id = ? AND art = 'einsatz_mitgliedschaft' AND schluessel = ?",
    )
    .bind(e)
    .bind(format!("[{e},{weiterer}]"))
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(protokoll, 1, "der Trigger schreibt ins Änderungsprotokoll");
    let dritter: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'N', 'n', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'unsinn')",
    )
    .bind(e)
    .bind(dritter)
    .execute(&pool)
    .await
    .expect_err("unbekannte Rolle scheitert");
}

// --- LLH-2064: Führungsfunktion nur für die Führung (0363) ---

type Zeile0363 = (i64, i64, String, String, Option<String>, Option<String>);

async fn zeilen_0363(pool: &SqlitePool) -> Vec<Zeile0363> {
    sqlx::query_as(
        "SELECT einsatz_id, benutzer_id, einsatz_rolle, zugewiesen_at, fuehrungsstelle, \
                fuehrungsfunktion FROM einsatz_mitgliedschaft ORDER BY benutzer_id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Der Neubau behält Zeilen der Führung, Index und die sechs Spiegel-Trigger und schreibt
/// nichts ins Änderungsprotokoll (Entwurf LLH-2064 D3).
#[tokio::test]
async fn migration_0363_erhaelt_zeilen_trigger_und_schema() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 362).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                zugewiesen_at, fuehrungsstelle, fuehrungsfunktion) \
             VALUES (?, ?, 'einsatzleitung', '2026-10-16 13:42:00', 'THW', 'fachberater')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    mitglied_0363(&pool, e, "fp", "fuehrungspersonal", Some("s2"), None).await;
    mitglied_0363(&pool, e, "frei", "mitarbeit", None, Some("Funk ELW 2")).await;
    let vorher = zeilen_0363(&pool).await;
    sqlx::query("DELETE FROM einsatz_aenderung")
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, 363).await;

    assert_eq!(
        zeilen_0363(&pool).await,
        vorher,
        "Führung und Freitext unverändert"
    );
    let protokoll: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_aenderung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(protokoll, 0, "der Neubau meldet dem Spiegel nichts");
    let namen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE tbl_name = 'einsatz_mitgliedschaft' \
             AND (type = 'trigger' OR name = 'idx_mitgliedschaft_benutzer') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        namen,
        [
            "einsatz_mitgliedschaft_spiegellog_d",
            "einsatz_mitgliedschaft_spiegellog_i",
            "einsatz_mitgliedschaft_spiegellog_u",
            "einsatz_mitgliedschaft_spiegelschutz_d",
            "einsatz_mitgliedschaft_spiegelschutz_i",
            "einsatz_mitgliedschaft_spiegelschutz_u",
            "idx_mitgliedschaft_benutzer",
        ]
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'einsatz_mitgliedschaft_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

/// Der CHECK lässt eine Funktion nur in der Führung zu (Entwurf LLH-2064 D3).
#[tokio::test]
async fn migration_0363_check_lehnt_funktion_bei_mitarbeit_ab() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 363).await;
    let (e, b) = bild_grundlage(&pool).await;
    for rolle in ["mitarbeit", "beobachter"] {
        let fehler = sqlx::query(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                    fuehrungsfunktion) VALUES (?, ?, ?, 's4')",
        )
        .bind(e)
        .bind(b)
        .bind(rolle)
        .execute(&pool)
        .await
        .expect_err(rolle);
        assert!(
            fehler.to_string().contains("CHECK constraint failed"),
            "{rolle}: {fehler}"
        );
    }
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                fuehrungsfunktion) VALUES (?, ?, 'fuehrungspersonal', 's4')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Führungspersonal trägt S4");
}

// --- LLH-2282: Einsatzrollen und Rechte an der Mitgliedschaft (0438) ---

/// Bestehende Mitgliedschaften behalten nach dem Neubau Rolle, Funktion und Zeit und bleiben
/// mitgeliefert (`rolle_id`, `rolle_name`, `rechte` leer); Index und die sechs Spiegel-Trigger
/// stehen wieder, und der Neubau meldet dem Spiegel nichts.
#[tokio::test]
async fn migration_0438_bestehende_mitgliedschaften_bleiben_mitgeliefert() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 437).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                zugewiesen_at, fuehrungsstelle, fuehrungsfunktion) \
             VALUES (?, ?, 'einsatzleitung', '2026-12-01 07:00:00', 'THW', 'fachberater')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    mitglied_0363(&pool, e, "fp", "fuehrungspersonal", Some("s2"), None).await;
    mitglied_0363(&pool, e, "ma", "mitarbeit", None, Some("Funk ELW 2")).await;
    mitglied_0363(&pool, e, "bo", "beobachter", None, None).await;
    let vorher = zeilen_0363(&pool).await;
    sqlx::query("DELETE FROM einsatz_aenderung")
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, 438).await;

    assert_eq!(zeilen_0363(&pool).await, vorher, "Bestand unverändert");
    let abzug: Vec<(Option<i64>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT rolle_id, rolle_name, rechte FROM einsatz_mitgliedschaft ORDER BY benutzer_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(abzug, vec![(None, None, None); 4], "alle mitgeliefert");
    let protokoll: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_aenderung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(protokoll, 0, "der Neubau meldet dem Spiegel nichts");
    let namen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE tbl_name = 'einsatz_mitgliedschaft' \
             AND (type = 'trigger' OR name = 'idx_mitgliedschaft_benutzer') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        namen,
        [
            "einsatz_mitgliedschaft_spiegellog_d",
            "einsatz_mitgliedschaft_spiegellog_i",
            "einsatz_mitgliedschaft_spiegellog_u",
            "einsatz_mitgliedschaft_spiegelschutz_d",
            "einsatz_mitgliedschaft_spiegelschutz_i",
            "einsatz_mitgliedschaft_spiegelschutz_u",
            "idx_mitgliedschaft_benutzer",
        ]
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'einsatz_mitgliedschaft_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Die Rollen der Organisation: Name je Org eindeutig.
    let rolle = "INSERT INTO einsatzrolle (org_id, name, rechte, katalog_stand) \
                 VALUES (1, 'Lagedienst', '[]', 1)";
    sqlx::query(rolle).execute(&pool).await.unwrap();
    let doppelt = sqlx::query(rolle)
        .execute(&pool)
        .await
        .expect_err("Name doppelt");
    assert!(doppelt.to_string().contains("UNIQUE"), "{doppelt}");
}

/// Der Tabellen-CHECK „Funktion nur in der Führung“ (0363) entfällt: eine eigene Rolle mit
/// `incident:leadership` trägt eine Funktion auch unter der Grundstufe Führungspersonal. Der
/// CHECK auf `einsatz_rolle` bleibt.
#[tokio::test]
async fn migration_0438_funktion_bei_eigener_fuehrungsrolle_unter_grundstufe_erlaubt() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 438).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                fuehrungsfunktion, rolle_id, rolle_name, rechte) \
             VALUES (?, ?, 'beobachter', 's2', 7, 'Lagedienst', '[\"incident:leadership\"]')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Funktion unter der Grundstufe");
    let zweiter = konto_0438(&pool, "zweit").await;
    let fehler = sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'unsinn')",
    )
    .bind(e)
    .bind(zweiter)
    .execute(&pool)
    .await
    .expect_err("unbekannte Grundstufe");
    assert!(
        fehler.to_string().contains("CHECK constraint failed"),
        "{fehler}"
    );
}

// --- LLH-2526: Lesen je Modul (0443, 0444) ---

/// 0444: Die Fähigkeit `rollen_lesen` des Gegenübers ist für bestehende Kopplungen 0 und nimmt
/// nur 0 oder 1.
#[tokio::test]
async fn migration_0444_rollen_lesen_vorgabe_null() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 444).await;
    let spalte: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT name, dflt_value, \"notnull\" FROM pragma_table_info('instanz_kopplung') \
             WHERE name = 'gegenueber_rollen_lesen'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalte,
        vec![("gegenueber_rollen_lesen".into(), "0".into(), 1)]
    );
}

// --- LLH-1042: Einheiten-Vorlagen (0190) ---

/// Org, Einheitstyp, zwei Fahrzeuge, eine Person und ein Demo-Kopf mit zwei Marken auf dem
/// Stand vor 0190.
async fn bild_vor_0190(pool: &SqlitePool) {
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
             INSERT INTO einheit_typ (id, org_id, label) VALUES (1, 1, 'Zug'); \
             INSERT INTO fahrzeug (id, org_id, funkrufname) VALUES (1, 1, 'F 1'), (2, 1, 'F 2'); \
             INSERT INTO personal (id, org_id, name) VALUES (1, 1, 'Erika'); \
             INSERT INTO demo_import (id, org_id, einsatz_id, bericht) VALUES (5, 1, 9, '{}'); \
             INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
                 VALUES (5, 'fahrzeug', 2), (5, 'personal', 1);",
    )
    .execute(pool)
    .await
    .unwrap();
}

/// `demo_herkunft` wird für die vierte Art neu gebaut: Zeilen, Spalten, Schlüssel und die
/// Kaskade an `demo_import` bleiben, nur der CHECK kennt `einheit_vorlage` dazu.
#[tokio::test]
async fn migration_0190_baut_demo_herkunft_mit_vierter_art_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 189).await;
    bild_vor_0190(&pool).await;
    let alle = "SELECT import_id, tabelle, datensatz_id FROM demo_herkunft \
                    ORDER BY tabelle, datensatz_id";
    let vorher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "demo_herkunft").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "demo_herkunft").await;

    migriere_bis(&pool, 190).await;

    let nachher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Marke übersteht den Neubau");
    assert_eq!(schema_von(&pool, "demo_herkunft").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "demo_herkunft")
            .await
            .replacen(", 'einheit_vorlage'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im tabelle-CHECK"
    );
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
             VALUES (5, 'einheit_vorlage', 1)",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt einheit_vorlage");
    assert!(sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'foo', 1)"
    )
    .execute(&pool)
    .await
    .is_err());
    sqlx::query("DELETE FROM demo_import WHERE id = 5")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_herkunft")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Marken hängen weiter per Kaskade am Kopf");
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'demo_herkunft_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
}

/// Die drei Vorlagen-Tabellen: Name eindeutig nur unter aktiven Vorlagen, Soll alle drei
/// oder keiner, Position nur aus dem Bestand; die Kindtabellen kaskadieren an der Vorlage,
/// jeder andere Verweis hält fest (NO ACTION).
#[tokio::test]
async fn migration_0190_legt_vorlagen_mit_ihren_regeln_an() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 189).await;
    bild_vor_0190(&pool).await;
    migriere_bis(&pool, 190).await;

    let vorlage = |name: &'static str, ueber: Option<i64>| {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO einheit_vorlage (org_id, name, typ_id, ueber_vorlage_id) \
                 VALUES (1, ?, 1, ?) RETURNING id",
        )
        .bind(name)
        .bind(ueber)
    };
    let zug = vorlage("Zug", None).fetch_one(&pool).await.unwrap();
    let staffel = vorlage("Staffel", Some(zug))
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(
        vorlage("Zug", None).fetch_one(&pool).await.is_err(),
        "zwei aktive Vorlagen gleichen Namens"
    );
    sqlx::query("UPDATE einheit_vorlage SET aktiv = 0 WHERE id = ?")
        .bind(zug)
        .execute(&pool)
        .await
        .unwrap();
    let zweiter = vorlage("Zug", None)
        .fetch_one(&pool)
        .await
        .expect("eine deaktivierte Vorlage gibt ihren Namen frei");
    assert!(
        sqlx::query("UPDATE einheit_vorlage SET aktiv = 1 WHERE id = ?")
            .bind(zug)
            .execute(&pool)
            .await
            .is_err()
    );

    assert!(
        sqlx::query("UPDATE einheit_vorlage SET soll_fuehrer = 1 WHERE id = ?")
            .bind(staffel)
            .execute(&pool)
            .await
            .is_err(),
        "ein halbes Soll verletzt den CHECK"
    );
    sqlx::query(
        "UPDATE einheit_vorlage \
             SET soll_fuehrer = 0, soll_unterfuehrer = 1, soll_mannschaft = 5 WHERE id = ?",
    )
    .bind(staffel)
    .execute(&pool)
    .await
    .expect("ein volles Soll");

    sqlx::query(
        "INSERT INTO einheit_vorlage_fahrzeug (vorlage_id, fahrzeug_id) VALUES (?, 1), (?, 2)",
    )
    .bind(staffel)
    .bind(zweiter)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einheit_vorlage_personal \
                (vorlage_id, personal_id, fahrzeug_id, staerke_position) \
             VALUES (?, 1, 1, 'unterfuehrer')",
    )
    .bind(staffel)
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        sqlx::query(
            "INSERT INTO einheit_vorlage_personal (vorlage_id, personal_id, staerke_position) \
                 VALUES (?, 1, 'f')",
        )
        .bind(zweiter)
        .execute(&pool)
        .await
        .is_err(),
        "nur die Positionen des Bestands"
    );

    for (sql, was) in [
        (
            "DELETE FROM fahrzeug WHERE id = 1",
            "Fahrzeug einer Vorlage",
        ),
        (
            "DELETE FROM personal WHERE id = 1",
            "Person einer Stammbesetzung",
        ),
        (
            "DELETE FROM einheit_vorlage WHERE id = 1",
            "Vorlage mit Untereinheit",
        ),
    ] {
        let fehler = sqlx::query(sql).execute(&pool).await.expect_err(was);
        assert!(
            matches!(&fehler, sqlx::Error::Database(e) if e.is_foreign_key_violation()),
            "{was}: {fehler:?}"
        );
    }

    sqlx::query("DELETE FROM einheit_vorlage WHERE id = ?")
        .bind(staffel)
        .execute(&pool)
        .await
        .expect("die Untereinheit fällt samt Kindzeilen");
    let kinder: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM einheit_vorlage_fahrzeug WHERE vorlage_id = ?1) \
                  + (SELECT COUNT(*) FROM einheit_vorlage_personal WHERE vorlage_id = ?1)",
    )
    .bind(staffel)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(kinder, 0, "Kindzeilen kaskadieren an der Vorlage");
}

// --- Migration 0251: Material-Positionen der Einheiten-Vorlage (LLH-1261) ---

/// Positionen fallen mit ihrer Vorlage, halten aber Material und Fahrzeug fest (NO ACTION,
/// Demo-Löschweg); die Menge ist mindestens 1, dasselbe Material darf zweimal stehen.
#[tokio::test]
async fn migration_0251_legt_material_positionen_mit_ihren_regeln_an() {
    let pool = test_pool().await;
    let id = |sql: &'static str| sqlx::query_scalar::<_, i64>(sql);
    let org = id("INSERT INTO organisation (name) VALUES ('A') RETURNING id")
        .fetch_one(&pool)
        .await
        .unwrap();
    let typ = sqlx::query_scalar::<_, i64>(
        "INSERT INTO einheit_typ (org_id, label) VALUES (?, 'Staffel') RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let vorlage = sqlx::query_scalar::<_, i64>(
        "INSERT INTO einheit_vorlage (org_id, name, typ_id) VALUES (?, 'Staffel', ?) \
             RETURNING id",
    )
    .bind(org)
    .bind(typ)
    .fetch_one(&pool)
    .await
    .unwrap();
    let material = sqlx::query_scalar::<_, i64>(
        "INSERT INTO material (org_id, bezeichnung) VALUES (?, 'Rucksack') RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let fahrzeug = sqlx::query_scalar::<_, i64>(
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (?, 'RTW 1') RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let position = |menge: i64, fz: Option<i64>| {
        sqlx::query(
            "INSERT INTO einheit_vorlage_material (vorlage_id, material_id, menge, fahrzeug_id) \
                 VALUES (?, ?, ?, ?)",
        )
        .bind(vorlage)
        .bind(material)
        .bind(menge)
        .bind(fz)
    };
    position(1, Some(fahrzeug)).execute(&pool).await.unwrap();
    position(2, None)
        .execute(&pool)
        .await
        .expect("dasselbe Material ein zweites Mal");
    assert!(
        position(0, None).execute(&pool).await.is_err(),
        "Menge unter 1"
    );

    for sql in [
        "DELETE FROM material WHERE id = ?",
        "DELETE FROM fahrzeug WHERE id = ?",
    ] {
        let ziel = if sql.contains("material") {
            material
        } else {
            fahrzeug
        };
        let fehler = sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(ziel)
            .execute(&pool)
            .await
            .expect_err(sql);
        assert!(
            matches!(&fehler, sqlx::Error::Database(e) if e.is_foreign_key_violation()),
            "{sql}: {fehler:?}"
        );
    }

    sqlx::query("DELETE FROM einheit_vorlage WHERE id = ?")
        .bind(vorlage)
        .execute(&pool)
        .await
        .expect("die Vorlage fällt samt Positionen");
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einheit_vorlage_material")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0);
}

// --- Migration 0191: Zugangsprotokoll je Organisation (LLH-1151) ---

/// Der Bestand bekommt die Org wie beim Schreiben: Anmeldespur über das Konto, sonst über den
/// versuchten Namen (ohne Groß-/Kleinschreibung), sonst keine; Admin-Spur über die handelnde
/// Person, sonst über das Zielkonto.
#[tokio::test]
async fn migration_0191_ordnet_den_bestand_seiner_org_zu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 190).await;
    sqlx::raw_sql(
            "INSERT INTO organisation (id, name) VALUES (1, 'A'), (2, 'B'); \
             INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (10, 1, 'a', 'anna', 'h'), (20, 2, 'b', 'bert', 'h'); \
             INSERT INTO auth_audit (id, ereignis, benutzername, benutzer_id, provider) VALUES \
               (1, 'login_ok', 'anna', 10, 'passwort'), \
               (2, 'logout', NULL, 20, 'passwort'), \
               (3, 'login_fehlgeschlagen', 'BERT', NULL, 'passwort'), \
               (4, 'login_fehlgeschlagen', 'niemand', NULL, 'passwort'); \
             INSERT INTO admin_audit (id, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel) VALUES \
               (1, 'benutzer_angelegt', 10, 'anna', 10, 'anna'), \
               (2, 'anmeldeweg_aktiviert', 20, 'bert', NULL, 'oidc'), \
               (3, 'benutzer_deaktiviert', NULL, 'weg', 20, 'bert'), \
               (4, 'anmeldeweg_deaktiviert', NULL, 'weg', NULL, 'oidc');",
        )
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, 191).await;

    let auth: Vec<Option<i64>> = sqlx::query_scalar("SELECT org_id FROM auth_audit ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    let admin: Vec<Option<i64>> = sqlx::query_scalar("SELECT org_id FROM admin_audit ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(auth, [Some(1), Some(2), Some(2), None]);
    assert_eq!(admin, [Some(1), Some(2), Some(2), None]);
}

// --- Migration 0192: Altspalten der freien Zeichen entfernt (LLH-1160) ---
//
// Geprüft an Zeilen, die VOR dem Rebuild existieren: eine Altzeile bekommt ihre Altwerte als
// Hülle `{"v":1,"alt":{…}}` (nur gesetzte Felder), eine Zeile mit Beschreibung behält sie
// unverändert; ids, Bezeichnung, Ansicht und Zeitstempel bleiben, Fremdschlüssel und Index
// sind dieselben, und `zeichen_spec` ist danach Pflicht.
#[tokio::test]
async fn migration_0192_freies_zeichen_huellt_altzeilen_und_entfernt_altspalten() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 191).await;
    let (e, b) = bild_grundlage(&pool).await;
    let a: i64 = sqlx::query_scalar(
        "INSERT INTO karten_ansicht (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let indizes = || async {
        sqlx::query_scalar::<_, String>(
            "SELECT name FROM sqlite_master WHERE type = 'index' \
                 AND tbl_name = 'freies_zeichen' AND sql IS NOT NULL ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let fremdschluessel = || async {
        sqlx::query_as::<_, (String, String, String, String)>(
            "SELECT \"table\", \"from\", \"to\", on_delete \
                 FROM pragma_foreign_key_list('freies_zeichen') ORDER BY \"from\"",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let indizes_vorher = indizes().await;
    let fks_vorher = fremdschluessel().await;

    let voll: i64 = sqlx::query_scalar(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, grundzeichen, organisation, \
                fachaufgabe, symbol, einheit, funktion, farbe, label, erstellt_von, ansicht_id, \
                erstellt_at, geaendert_at) \
             VALUES (?, 50.1, 8.6, 'fahrzeug', 'feuerwehr', 'brandbekaempfung', 'drehleiter', \
                'zug', 'fuehrungskraft', '#ff0000', 'A', ?, ?, '2026-10-01 10:00:00', \
                '2026-10-02 11:00:00') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(a)
    .fetch_one(&pool)
    .await
    .unwrap();
    let knapp: i64 = sqlx::query_scalar(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, grundzeichen, erstellt_von) \
             VALUES (?, 50.2, 8.7, 'person', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let spec = r#"{"v":1,"freestanding":{"kind":"state","state":"developed-fire"}}"#;
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, zeichen_spec, label, erstellt_von) \
             VALUES (?, 50.3, 8.8, ?, 'B', ?) RETURNING id",
    )
    .bind(e)
    .bind(spec)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, 192).await;

    let zeile = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (f64, String, Option<String>, Option<i64>, String, String)>(
                "SELECT lat, zeichen_spec, label, ansicht_id, erstellt_at, geaendert_at \
                     FROM freies_zeichen WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .expect("das Zeichen behält seine id")
        }
    };
    let (lat, huelle, label, ansicht, erstellt, geaendert) = zeile(voll).await;
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&huelle).unwrap(),
        serde_json::json!({"v": 1, "alt": {
            "grundzeichen": "fahrzeug", "organisation": "feuerwehr",
            "fachaufgabe": "brandbekaempfung", "symbol": "drehleiter", "einheit": "zug",
            "funktion": "fuehrungskraft", "farbe": "#ff0000"
        }}),
        "alle Altwerte in der Hülle"
    );
    assert_eq!(
        (
            lat,
            label.as_deref(),
            ansicht,
            erstellt.as_str(),
            geaendert.as_str()
        ),
        (
            50.1,
            Some("A"),
            Some(a),
            "2026-10-01 10:00:00",
            "2026-10-02 11:00:00"
        ),
        "übrige Spalten unverändert"
    );
    assert_eq!(
        zeile(knapp).await.1,
        r#"{"v":1,"alt":{"grundzeichen":"person"}}"#,
        "nur gesetzte Altwerte, kein null"
    );
    assert_eq!(
        zeile(neu).await.1,
        spec,
        "Beschreibung bleibt Zeichen für Zeichen"
    );

    let spalten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info('freies_zeichen') ORDER BY cid")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        spalten,
        [
            "id",
            "einsatz_id",
            "lat",
            "lon",
            "zeichen_spec",
            "label",
            "erstellt_von",
            "erstellt_at",
            "geaendert_at",
            "ansicht_id"
        ],
        "Altspalten entfernt"
    );
    assert_eq!(indizes().await, indizes_vorher, "derselbe Index");
    assert_eq!(
        fremdschluessel().await,
        fks_vorher,
        "dieselben Fremdschlüssel"
    );
    let fk: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 0, "kein hängender Fremdschlüssel nach dem Rebuild");

    let ohne = sqlx::query(
        "INSERT INTO freies_zeichen (einsatz_id, lat, lon, erstellt_von) VALUES (?, 1, 1, ?)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await;
    assert!(ohne.is_err(), "zeichen_spec ist Pflicht");

    sqlx::query("DELETE FROM karten_ansicht WHERE id = ?")
        .bind(a)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        zeile(voll).await.3,
        None,
        "ON DELETE SET NULL auf karten_ansicht wirkt weiter"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM freies_zeichen")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "ON DELETE CASCADE auf einsatz wirkt weiter");
}

/// LLH-1224, design.md D6/D12: `material.art` aus Bestandsnummer und Mengen, Neubau von
/// `einsatz_material` mit Art, Ausgabe, vier Ort-Spalten und den CHECKs, Übernahme jeder Zeile
/// (verbrauchtes Verbrauchsgut ganz ausgegeben, Desinfektion → defekt, Einheit und UHS → UHS mit
/// Bemerkung).
#[tokio::test]
async fn migration_0197_material_modell_uebernimmt_art_ausgabe_und_einen_ort() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 195).await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Rettungsstaffel') \
             RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'patientenablage', 'Turnhalle', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let stamm = |bez: &'static str, nr: Option<&'static str>| {
        sqlx::query_scalar::<_, i64>(
            "INSERT INTO material (org_id, bezeichnung, bestandsnummer) VALUES (1, ?, ?) \
                 RETURNING id",
        )
        .bind(bez)
        .bind(nr)
    };
    let mit_nummer = stamm("Stromerzeuger", Some("INV-1"))
        .fetch_one(&pool)
        .await
        .unwrap();
    let decke = stamm("Wolldecke", None).fetch_one(&pool).await.unwrap();
    let funk = stamm("Funkgerät", None).fetch_one(&pool).await.unwrap();
    // (material_id, einheit, uhs, menge, status, bemerkung, beendet)
    type Alt = (
        Option<i64>,
        Option<i64>,
        Option<i64>,
        i64,
        &'static str,
        Option<&'static str>,
        bool,
    );
    let alt: [Alt; 10] = [
        // Stamm mit Bestandsnummer, auch mit Menge 4: der Stamm bleibt Gerät.
        (Some(mit_nummer), None, None, 1, "verbraucht", None, false),
        (
            Some(decke),
            Some(einheit),
            None,
            50,
            "verbraucht",
            None,
            false,
        ),
        (
            Some(decke),
            None,
            None,
            1,
            "desinfektion_noetig",
            Some("nass"),
            false,
        ),
        (Some(funk), None, Some(uhs), 1, "einsatzbereit", None, false),
        (
            None,
            Some(einheit),
            Some(uhs),
            200,
            "im_einsatz",
            None,
            false,
        ),
        (
            None,
            Some(einheit),
            Some(uhs),
            1,
            "defekt",
            Some("B"),
            false,
        ),
        (None, None, None, 3, "einsatzbereit", None, true),
        (None, Some(einheit), None, 1, "im_einsatz", None, false),
        (
            None,
            Some(einheit),
            Some(uhs),
            10,
            "desinfektion_noetig",
            Some("X"),
            false,
        ),
        (
            Some(mit_nummer),
            None,
            None,
            4,
            "einsatzbereit",
            None,
            false,
        ),
    ];
    let mut ids = Vec::new();
    for (mid, eh, u, menge, status, bem, beendet) in alt {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_material \
                    (einsatz_id, material_id, einheit_id, uhs_id, menge, status, \
                     snap_bezeichnung, bemerkung, disponiert_von, beendet_at, beendet_von, \
                     beendet_als, zuletzt_entlassen_at) \
                 VALUES (?, ?, ?, ?, ?, ?, 'Posten', ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(e)
        .bind(mid)
        .bind(eh)
        .bind(u)
        .bind(menge)
        .bind(status)
        .bind(bem)
        .bind(b)
        .bind(beendet.then_some("2026-10-13 10:00:00"))
        .bind(beendet.then_some(b))
        .bind(beendet.then_some("entlassen"))
        .bind(beendet.then_some("2026-10-13 10:00:00"))
        .fetch_one(&pool)
        .await
        .unwrap();
        ids.push(id);
    }
    let spalten_vorher: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info('einsatz_material') ORDER BY cid")
            .fetch_all(&pool)
            .await
            .unwrap();

    migriere_bis(&pool, 197).await;

    let art_stamm = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT art FROM material WHERE id = ?")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    assert_eq!(art_stamm(mit_nummer).await, "geraet", "Bestandsnummer");
    assert_eq!(
        art_stamm(decke).await,
        "verbrauchsgut",
        "einmal mit Menge 50"
    );
    assert_eq!(art_stamm(funk).await, "geraet", "Vorgabe");

    #[derive(Debug, PartialEq, sqlx::FromRow)]
    struct Neu {
        art: String,
        menge: i64,
        ausgegeben: i64,
        status: String,
        einheit_id: Option<i64>,
        uhs_id: Option<i64>,
        einsatz_fahrzeug_id: Option<i64>,
        br_id: Option<i64>,
        bemerkung: Option<String>,
        beendet_als: Option<String>,
        zuletzt_entlassen_at: Option<String>,
    }
    let neu = |art: &str,
               menge: i64,
               ausgegeben: i64,
               status: &str,
               einheit_id: Option<i64>,
               uhs_id: Option<i64>,
               bemerkung: Option<&str>| Neu {
        art: art.into(),
        menge,
        ausgegeben,
        status: status.into(),
        einheit_id,
        uhs_id,
        einsatz_fahrzeug_id: None,
        br_id: None,
        bemerkung: bemerkung.map(Into::into),
        beendet_als: None,
        zuletzt_entlassen_at: None,
    };
    let zeilen: Vec<Neu> = sqlx::query_as(
        "SELECT art, menge, ausgegeben, status, einheit_id, uhs_id, einsatz_fahrzeug_id, \
                    br_id, bemerkung, beendet_als, zuletzt_entlassen_at \
             FROM einsatz_material ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let einheit_text = "Umstellung Material-Modell: vorher zugleich Einheit «Rettungsstaffel»";
    let status_text = "Umstellung Material-Modell: Status vorher «Desinfektion nötig»";
    assert_eq!(
        zeilen,
        [
            neu("geraet", 1, 0, "verbraucht", None, None, None),
            neu(
                "verbrauchsgut",
                50,
                50,
                "einsatzbereit",
                Some(einheit),
                None,
                None
            ),
            neu(
                "verbrauchsgut",
                1,
                0,
                "defekt",
                None,
                None,
                Some(&format!("nass\n{status_text}"))
            ),
            neu("geraet", 1, 0, "einsatzbereit", None, Some(uhs), None),
            neu(
                "verbrauchsgut",
                200,
                0,
                "im_einsatz",
                None,
                Some(uhs),
                Some(einheit_text)
            ),
            neu(
                "geraet",
                1,
                0,
                "defekt",
                None,
                Some(uhs),
                Some(&format!("B\n{einheit_text}"))
            ),
            Neu {
                beendet_als: Some("entlassen".into()),
                zuletzt_entlassen_at: Some("2026-10-13 10:00:00".into()),
                ..neu("verbrauchsgut", 3, 0, "einsatzbereit", None, None, None)
            },
            neu("geraet", 1, 0, "im_einsatz", Some(einheit), None, None),
            neu(
                "verbrauchsgut",
                10,
                0,
                "defekt",
                None,
                Some(uhs),
                Some(&format!("X\n{status_text}\n{einheit_text}"))
            ),
            neu("verbrauchsgut", 4, 0, "einsatzbereit", None, None, None),
        ]
    );
    let ids_nachher: Vec<i64> = sqlx::query_scalar("SELECT id FROM einsatz_material ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(ids_nachher, ids, "jede Zeile behält ihre ID");

    let spalten_nachher: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info('einsatz_material') ORDER BY cid")
            .fetch_all(&pool)
            .await
            .unwrap();
    let mut erwartet = spalten_vorher.clone();
    erwartet.extend(["art", "ausgegeben", "einsatz_fahrzeug_id", "br_id"].map(String::from));
    assert_eq!(
        spalten_nachher, erwartet,
        "dieselben Spalten plus die vier neuen"
    );
    let fks: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"from\", \"table\", on_delete \
             FROM pragma_foreign_key_list('einsatz_material') ORDER BY \"from\"",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let fk = |spalte: &str| {
        fks.iter()
            .find(|(f, _, _)| f == spalte)
            .map(|(_, t, d)| (t.as_str(), d.as_str()))
            .unwrap_or_else(|| panic!("FK {spalte} fehlt: {fks:?}"))
    };
    assert_eq!(fk("einsatz_id"), ("einsatz", "CASCADE"));
    assert_eq!(fk("material_id"), ("material", "NO ACTION"));
    assert_eq!(fk("einheit_id"), ("einsatz_einheit", "NO ACTION"));
    assert_eq!(fk("einsatz_fahrzeug_id"), ("einsatz_fahrzeug", "NO ACTION"));
    assert_eq!(fk("uhs_id"), ("uhs", "NO ACTION"));
    assert_eq!(fk("br_id"), ("bereitstellungsraum", "NO ACTION"));
    assert_eq!(fk("disponiert_von"), ("benutzer", "NO ACTION"));
    assert_eq!(fk("beendet_von"), ("benutzer", "NO ACTION"));
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_index_list('einsatz_material') \
             WHERE origin = 'c' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        [
            "idx_einsatz_material_br",
            "idx_einsatz_material_einheit",
            "idx_einsatz_material_einsatz",
            "idx_einsatz_material_fahrzeug",
            "idx_einsatz_material_uhs"
        ]
    );

    // Jede CHECK mit einem verbotenen INSERT, daneben ein erlaubter.
    let einfuegen = |art: Option<&'static str>,
                     menge: i64,
                     ausgegeben: i64,
                     status: &'static str,
                     einheit_id: Option<i64>,
                     uhs_id: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_material \
                        (einsatz_id, snap_bezeichnung, art, menge, ausgegeben, status, \
                         einheit_id, uhs_id) \
                     VALUES (?, 'Probe', ?, ?, ?, ?, ?, ?)",
            )
            .bind(e)
            .bind(art)
            .bind(menge)
            .bind(ausgegeben)
            .bind(status)
            .bind(einheit_id)
            .bind(uhs_id)
            .execute(&pool)
            .await
        }
    };
    let g = Some("geraet");
    let v = Some("verbrauchsgut");
    einfuegen(v, 50, 20, "einsatzbereit", None, Some(uhs))
        .await
        .expect("Verbrauchsgut mit Ausgabe an einer UHS");
    einfuegen(g, 1, 0, "desinfektion_noetig", Some(einheit), None)
        .await
        .expect("Gerät zur Desinfektion an einer Einheit");
    for (fall, ergebnis) in [
        (
            "ohne Art",
            einfuegen(None, 1, 0, "einsatzbereit", None, None).await,
        ),
        (
            "unbekannte Art",
            einfuegen(Some("fass"), 1, 0, "einsatzbereit", None, None).await,
        ),
        (
            "Gerät mit Menge 2",
            einfuegen(g, 2, 0, "einsatzbereit", None, None).await,
        ),
        (
            "Gerät mit Ausgabe",
            einfuegen(g, 1, 1, "einsatzbereit", None, None).await,
        ),
        (
            "Ausgabe über der Menge",
            einfuegen(v, 5, 6, "einsatzbereit", None, None).await,
        ),
        (
            "negative Ausgabe",
            einfuegen(v, 5, -1, "einsatzbereit", None, None).await,
        ),
        (
            "Verbrauchsgut verbraucht",
            einfuegen(v, 5, 0, "verbraucht", None, None).await,
        ),
        (
            "Verbrauchsgut zur Desinfektion",
            einfuegen(v, 5, 0, "desinfektion_noetig", None, None).await,
        ),
        (
            "zwei Orte",
            einfuegen(v, 5, 0, "einsatzbereit", Some(einheit), Some(uhs)).await,
        ),
    ] {
        assert!(ergebnis.is_err(), "{fall} muss abgelehnt werden");
    }
    assert!(
        sqlx::query("UPDATE material SET art = 'fass' WHERE id = ?")
            .bind(decke)
            .execute(&pool)
            .await
            .is_err(),
        "Stamm-Art hat einen CHECK"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Material und Orte in einer Anweisung mit");
}

/// LLH-1226, design.md D4: `einsatz_material.nachforderung_id` per ADD COLUMN nach dem Neubau
/// aus 0197, `ON DELETE SET NULL` wie `verpflegung_ausgabe` (0120), Teilindex; der Bestand bleibt
/// ohne Bezug, und weder das Löschen einer Nachforderung noch das des Einsatzes bleibt am Bezug
/// hängen.
#[tokio::test]
async fn migration_0198_haengt_nachforderung_an_material() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 197).await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_material (einsatz_id, snap_bezeichnung, art, menge, disponiert_von) \
             VALUES (?, 'Wolldecke', 'verbrauchsgut', 50, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, 198).await;

    let bezug: Option<i64> =
        sqlx::query_scalar("SELECT nachforderung_id FROM einsatz_material WHERE id = ?")
            .bind(alt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bezug, None, "der Bestand bleibt ohne Bezug");
    let fk: Vec<(String, String)> = sqlx::query_as(
        "SELECT \"table\", on_delete FROM pragma_foreign_key_list('einsatz_material') \
             WHERE \"from\" = 'nachforderung_id'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        fk,
        vec![("nachforderung".to_string(), "SET NULL".to_string())]
    );
    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_einsatz_material_nachforderung'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    let index = index.expect("Teilindex angelegt");
    assert!(
        index.contains("WHERE nachforderung_id IS NOT NULL"),
        "{index}"
    );

    let nachforderung = |bez: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO nachforderung (einsatz_id, art, bezeichnung, adressat_kategorie, \
                         angefordert_at, erstellt_von_id) \
                     VALUES (?, 'Wolldecke', ?, 'leitstelle', '2026-10-15 08:00:00', ?) \
                     RETURNING id",
            )
            .bind(e)
            .bind(bez)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let n1 = nachforderung("50 Wolldecken").await;
    let n2 = nachforderung("Decken Halle").await;
    let posten = |n: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                    "INSERT INTO einsatz_material \
                        (einsatz_id, snap_bezeichnung, art, menge, disponiert_von, nachforderung_id) \
                     VALUES (?, 'Wolldecke', 'verbrauchsgut', 30, ?, ?) RETURNING id",
                )
                .bind(e)
                .bind(b)
                .bind(n)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    let p1 = posten(n1).await;
    posten(n2).await;
    sqlx::query("DELETE FROM nachforderung WHERE id = ?")
        .bind(n1)
        .execute(&pool)
        .await
        .expect("der Bezug hält das Löschen der Nachforderung nicht auf");
    let bezug: Option<i64> =
        sqlx::query_scalar("SELECT nachforderung_id FROM einsatz_material WHERE id = ?")
            .bind(p1)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bezug, None, "ON DELETE SET NULL");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Material und Nachforderung mit");
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_material")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0);
}

/// LLH-1082, design.md D1: `nachforderung.betreuungsstelle_id` per ADD COLUMN, `ON DELETE SET
/// NULL`, Teilindex; der Bestand bleibt ohne Bezug, und weder das Löschen einer Stelle noch das
/// des Einsatzes bleibt am Bezug hängen.
#[tokio::test]
async fn migration_0231_haengt_betreuungsstelle_an_nachforderung() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 226).await;
    let (e, b) = bild_grundlage(&pool).await;
    let nachforderung = |bez: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO nachforderung (einsatz_id, art, bezeichnung, adressat_kategorie, \
                         angefordert_at, erstellt_von_id) \
                     VALUES (?, 'Feldbetten', ?, 'leitstelle', '2026-10-20 08:00:00', ?) \
                     RETURNING id",
            )
            .bind(e)
            .bind(bez)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let alt = nachforderung("40 Feldbetten").await;

    migriere_bis(&pool, 231).await;

    let bezug: Option<i64> =
        sqlx::query_scalar("SELECT betreuungsstelle_id FROM nachforderung WHERE id = ?")
            .bind(alt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bezug, None, "der Bestand bleibt ohne Bezug");
    let fk: Vec<(String, String)> = sqlx::query_as(
        "SELECT \"table\", on_delete FROM pragma_foreign_key_list('nachforderung') \
             WHERE \"from\" = 'betreuungsstelle_id'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        fk,
        vec![("betreuungsstelle".to_string(), "SET NULL".to_string())]
    );
    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_nachforderung_betreuungsstelle'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    let index = index.expect("Teilindex angelegt");
    assert!(
        index.contains("WHERE betreuungsstelle_id IS NOT NULL"),
        "{index}"
    );

    let stelle: i64 = sqlx::query_scalar(
        "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, 'Turnhalle Ost', 'notunterkunft', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let neu = nachforderung("Decken").await;
    sqlx::query("UPDATE nachforderung SET betreuungsstelle_id = ? WHERE id = ?")
        .bind(stelle)
        .bind(neu)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM betreuungsstelle WHERE id = ?")
        .bind(stelle)
        .execute(&pool)
        .await
        .expect("der Bezug hält das Löschen der Stelle nicht auf");
    let bezug: Option<i64> =
        sqlx::query_scalar("SELECT betreuungsstelle_id FROM nachforderung WHERE id = ?")
            .bind(neu)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bezug, None, "ON DELETE SET NULL");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Nachforderungen und Stellen mit");
}

// ── LLH-1040: Verpflegungsstelle (0206) ─────────────────────────────────────────────────

/// Ein Zeitfenster mit einer Ausgabe auf einer Alt-DB vor 0206; liefert (zeitfenster, ausgabe).
async fn verpflegung_bestand(pool: &SqlitePool, e: i64, b: i64) -> (i64, i64) {
    let zf: i64 = sqlx::query_scalar(
        "INSERT INTO verpflegung_zeitfenster \
                (einsatz_id, bezeichnung, von_at, bis_at, bedarf_kraefte, bedarf_betreute, \
                 angelegt_von_id) \
             VALUES (?, 'Mittag', '2026-09-24 10:00:00', '2026-09-24 11:30:00', 180, 70, ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(pool)
    .await
    .unwrap();
    let aus: i64 = sqlx::query_scalar(
        "INSERT INTO verpflegung_ausgabe \
                (einsatz_id, zeitfenster_id, zeitpunkt_at, menge, ort, erfasst_von_id) \
             VALUES (?, ?, '2026-09-24 10:10:00', 120, 'Deich', ?) RETURNING id",
    )
    .bind(e)
    .bind(zf)
    .bind(b)
    .fetch_one(pool)
    .await
    .unwrap();
    (zf, aus)
}

/// Eine Stelle nach 0206 (`geplant`).
async fn verpflegungsstelle(pool: &SqlitePool, e: i64, b: i64, bez: &str) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO verpflegungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, ?, 'feldkueche', ?) RETURNING id",
    )
    .bind(e)
    .bind(bez)
    .bind(b)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// LLH-1040, design.md „Migration Plan“: Zeitfenster und Ausgaben vor der Migration bleiben
/// unverändert lesbar, die neuen Spalten sind `NULL`, es gibt keine Zuordnung.
#[tokio::test]
async fn migration_0206_verpflegungsstelle_bestand() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (zf, aus) = verpflegung_bestand(&pool, e, b).await;

    migriere_bis(&pool, 206).await;

    let (bez, kraefte, art): (String, i64, Option<String>) = sqlx::query_as(
        "SELECT bezeichnung, bedarf_kraefte, verpflegungsart FROM verpflegung_zeitfenster \
             WHERE id = ?",
    )
    .bind(zf)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((bez.as_str(), kraefte, art), ("Mittag", 180, None));
    let (menge, ort, stelle): (i64, Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT menge, ort, verpflegungsstelle_id FROM verpflegung_ausgabe WHERE id = ?",
    )
    .bind(aus)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((menge, ort.as_deref(), stelle), (120, Some("Deich"), None));
    let zuordnungen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM verpflegung_zeitfenster_stelle")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(zuordnungen, 0);
}

/// Unbekannte Art, unbekannter Status, `aufgeloest` ohne Zeitpunkt (und ein Zeitpunkt ohne
/// `aufgeloest`) sowie eine unbekannte Verpflegungsart scheitern am CHECK.
#[tokio::test]
async fn migration_0206_verpflegungsstelle_checks() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    let (e, b) = bild_grundlage(&pool).await;
    let einfuegen = |art: &'static str, status: &'static str, aufgeloest: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO verpflegungsstelle \
                        (einsatz_id, bezeichnung, art, status, aufgeloest_at, angelegt_von_id) \
                     VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(e)
            .bind(format!("{art}-{status}-{aufgeloest:?}"))
            .bind(art)
            .bind(status)
            .bind(aufgeloest)
            .bind(b)
            .execute(&pool)
            .await
        }
    };
    for (fall, ergebnis) in [
        ("Art", einfuegen("kantine", "geplant", None).await),
        ("Status", einfuegen("feldkueche", "geschlossen", None).await),
        (
            "aufgelöst ohne Zeitpunkt",
            einfuegen("feldkueche", "aufgeloest", None).await,
        ),
        (
            "Zeitpunkt ohne aufgelöst",
            einfuegen("feldkueche", "aktiv", Some("2026-09-24 12:00:00")).await,
        ),
    ] {
        assert!(ergebnis.is_err(), "{fall} muss abgelehnt werden");
    }
    for (art, status, aufgeloest) in [
        ("feldkueche", "geplant", None),
        ("ausgabestelle", "aktiv", None),
        ("zufuehrung", "aufgeloest", Some("2026-09-24 12:00:00")),
    ] {
        einfuegen(art, status, aufgeloest)
            .await
            .unwrap_or_else(|f| panic!("{art}/{status}: {f}"));
    }
    let (zf, _) = verpflegung_bestand(&pool, e, b).await;
    for (art, ok) in [
        ("warm", true),
        ("kalt", true),
        ("getraenke", true),
        ("heiss", false),
    ] {
        let r = sqlx::query("UPDATE verpflegung_zeitfenster SET verpflegungsart = ? WHERE id = ?")
            .bind(art)
            .bind(zf)
            .execute(&pool)
            .await;
        assert_eq!(r.is_ok(), ok, "{art}");
    }
}

/// Die Bezeichnung ist unter den nicht stornierten Stellen eines Einsatzes eindeutig; nach
/// dem Storno ist sie wieder frei, in einem anderen Einsatz ohnehin.
#[tokio::test]
async fn migration_0206_verpflegungsstelle_bezeichnung_eindeutig() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    let (e, b) = bild_grundlage(&pool).await;
    let erste = verpflegungsstelle(&pool, e, b, "Zuführung Deich").await;
    let zweite = sqlx::query(
        "INSERT INTO verpflegungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, 'Zuführung Deich', 'zufuehrung', ?)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await;
    assert!(zweite.is_err(), "zweite gleiche Bezeichnung scheitert");
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Andere Lage') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    verpflegungsstelle(&pool, e2, b, "Zuführung Deich").await;
    sqlx::query("UPDATE verpflegungsstelle SET storniert_at = datetime('now') WHERE id = ?")
        .bind(erste)
        .execute(&pool)
        .await
        .unwrap();
    verpflegungsstelle(&pool, e, b, "Zuführung Deich").await;
}

/// Ein Einsatz mit Stelle, Zuordnung und Ausgabe an der Stelle lässt sich löschen.
#[tokio::test]
async fn migration_0206_verpflegungsstelle_einsatz_loeschen() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 206).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (zf, aus) = verpflegung_bestand(&pool, e, b).await;
    let st = verpflegungsstelle(&pool, e, b, "Feldküche BR Sportplatz").await;
    sqlx::query(
        "INSERT INTO verpflegung_zeitfenster_stelle (einsatz_id, zeitfenster_id, stelle_id) \
             VALUES (?, ?, ?)",
    )
    .bind(e)
    .bind(zf)
    .bind(st)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE verpflegung_ausgabe SET verpflegungsstelle_id = ? WHERE id = ?")
        .bind(st)
        .bind(aus)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Stelle, Zuordnung und Ausgabe mit");
    for tabelle in [
        "verpflegungsstelle",
        "verpflegung_zeitfenster_stelle",
        "verpflegung_ausgabe",
    ] {
        let rest: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT COUNT(*) FROM {tabelle}"
        )))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rest, 0, "{tabelle}");
    }
}

// ── LLH-1055: Empfänger einer Verpflegungsausgabe (0210) ────────────────────────────────

/// Eine Einheit und ein Abschnitt im Einsatz `e`; liefert (einheit, abschnitt).
async fn empfaenger_bestand(pool: &SqlitePool, e: i64) -> (i64, i64) {
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '2. Gruppe') RETURNING id",
    )
    .bind(e)
    .fetch_one(pool)
    .await
    .unwrap();
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Deich') RETURNING id",
    )
    .bind(e)
    .fetch_one(pool)
    .await
    .unwrap();
    (einheit, abschnitt)
}

/// LLH-1055, design.md „Migration Plan“: Ausgaben vor der Migration bleiben unverändert
/// lesbar, die neuen Spalten sind `NULL`; beide Indizes sind da.
#[tokio::test]
async fn migration_0210_verpflegung_ausgabe_empfaenger_bestand() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 209).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (_, aus) = verpflegung_bestand(&pool, e, b).await;

    migriere_bis(&pool, 210).await;

    let (menge, ort, einheit, abschnitt): (i64, Option<String>, Option<i64>, Option<i64>) =
        sqlx::query_as(
            "SELECT menge, ort, einheit_id, abschnitt_id FROM verpflegung_ausgabe WHERE id = ?",
        )
        .bind(aus)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        (menge, ort.as_deref(), einheit, abschnitt),
        (120, Some("Deich"), None, None)
    );
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' \
             AND tbl_name = 'verpflegung_ausgabe' AND name LIKE 'idx_verpflegung_ausgabe_%' \
             ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    for name in [
        "idx_verpflegung_ausgabe_abschnitt",
        "idx_verpflegung_ausgabe_einheit",
    ] {
        assert!(indizes.iter().any(|i| i == name), "{name}: {indizes:?}");
    }
}

/// Ein gelöschter Abschnitt oder eine gelöschte Einheit leert nur den Verweis; die Ausgabe
/// bleibt mit ihrer Menge stehen (`ON DELETE SET NULL`).
#[tokio::test]
async fn migration_0210_verpflegung_ausgabe_empfaenger_set_null() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 210).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (_, aus) = verpflegung_bestand(&pool, e, b).await;
    let (einheit, abschnitt) = empfaenger_bestand(&pool, e).await;
    let (_, aus2) = verpflegung_bestand(&pool, e, b).await;
    sqlx::query("UPDATE verpflegung_ausgabe SET abschnitt_id = ? WHERE id = ?")
        .bind(abschnitt)
        .bind(aus)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE verpflegung_ausgabe SET einheit_id = ? WHERE id = ?")
        .bind(einheit)
        .bind(aus2)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(abschnitt)
        .execute(&pool)
        .await
        .expect("der Empfänger hält das Löschen des Abschnitts nicht auf");
    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(einheit)
        .execute(&pool)
        .await
        .expect("der Empfänger hält das Löschen der Einheit nicht auf");
    for id in [aus, aus2] {
        let (menge, einheit_id, abschnitt_id): (i64, Option<i64>, Option<i64>) = sqlx::query_as(
            "SELECT menge, einheit_id, abschnitt_id FROM verpflegung_ausgabe WHERE id = ?",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!((menge, einheit_id, abschnitt_id), (120, None, None), "{id}");
    }
}

/// Ein Einsatz mit je einer Ausgabe an eine Einheit und an einen Abschnitt lässt sich löschen.
#[tokio::test]
async fn migration_0210_verpflegung_ausgabe_empfaenger_einsatz_loeschen() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 210).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (_, aus) = verpflegung_bestand(&pool, e, b).await;
    let (_, aus2) = verpflegung_bestand(&pool, e, b).await;
    let (einheit, abschnitt) = empfaenger_bestand(&pool, e).await;
    sqlx::query("UPDATE verpflegung_ausgabe SET einheit_id = ? WHERE id = ?")
        .bind(einheit)
        .bind(aus)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE verpflegung_ausgabe SET abschnitt_id = ? WHERE id = ?")
        .bind(abschnitt)
        .bind(aus2)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Ausgaben, Einheit und Abschnitt mit");
    for tabelle in ["verpflegung_ausgabe", "einsatz_einheit", "einsatzabschnitt"] {
        let rest: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT COUNT(*) FROM {tabelle}"
        )))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rest, 0, "{tabelle}");
    }
}

// --- LLH-1295: Betreuungsstelle als Empfänger einer Verpflegungsausgabe (0260) ---

/// LLH-1295, design.md D1: der Bestand bleibt ohne Empfänger lesbar; die Spalte zeigt mit
/// `SET NULL` auf die Betreuungsstelle, der Teilindex ist da.
#[tokio::test]
async fn migration_0260_verpflegung_ausgabe_betreuungsstelle_bestand() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 259).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (_, aus) = verpflegung_bestand(&pool, e, b).await;

    migriere_bis(&pool, 260).await;

    let (menge, stelle): (i64, Option<i64>) =
        sqlx::query_as("SELECT menge, betreuungsstelle_id FROM verpflegung_ausgabe WHERE id = ?")
            .bind(aus)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((menge, stelle), (120, None));
    let fk: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"table\", \"to\", on_delete FROM pragma_foreign_key_list('verpflegung_ausgabe') \
             WHERE \"from\" = 'betreuungsstelle_id'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        fk,
        vec![("betreuungsstelle".into(), "id".into(), "SET NULL".into())]
    );
    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_verpflegung_ausgabe_betreuungsstelle'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    let index = index.expect("Teilindex angelegt");
    assert!(
        index.contains("WHERE betreuungsstelle_id IS NOT NULL"),
        "{index}"
    );
}

/// Ein Einsatz mit einer Ausgabe an eine Betreuungsstelle lässt sich löschen.
#[tokio::test]
async fn migration_0260_verpflegung_ausgabe_betreuungsstelle_einsatz_loeschen() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 260).await;
    let (e, b) = bild_grundlage(&pool).await;
    let (_, aus) = verpflegung_bestand(&pool, e, b).await;
    let stelle: i64 = sqlx::query_scalar(
        "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, 'Turnhalle Nord', 'notunterkunft', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE verpflegung_ausgabe SET betreuungsstelle_id = ? WHERE id = ?")
        .bind(stelle)
        .bind(aus)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Ausgabe und Stelle mit");
    for tabelle in ["verpflegung_ausgabe", "betreuungsstelle"] {
        let rest: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT COUNT(*) FROM {tabelle}"
        )))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rest, 0, "{tabelle}");
    }
}

// --- LLH-1058: Verpflegungsplan der Organisation (0211) ---

/// Eine Mahlzeit im Verpflegungsplan nach 0211 in Org 1.
async fn verpflegung_vorlage(
    pool: &SqlitePool,
    bezeichnung: &str,
    beginn: &str,
    ende: &str,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO verpflegung_vorlage (org_id, bezeichnung, beginn, ende) \
             VALUES (1, ?, ?, ?) RETURNING id",
    )
    .bind(bezeichnung)
    .bind(beginn)
    .bind(ende)
    .fetch_one(pool)
    .await
}

/// design.md „Migration Plan“: die Tabelle ist nach dem Einspielen leer und nimmt eine
/// Mahlzeit mit Vorgaben (aktiv, ohne Art) an; Nachtverpflegung über Mitternacht geht.
#[tokio::test]
async fn migration_0211_verpflegung_vorlage_leer_und_vorgaben() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    bild_grundlage(&pool).await;
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM verpflegung_vorlage")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
    let id = verpflegung_vorlage(&pool, "Frühstück", "06:30", "08:00")
        .await
        .unwrap();
    let (aktiv, art): (i64, Option<String>) =
        sqlx::query_as("SELECT aktiv, verpflegungsart FROM verpflegung_vorlage WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((aktiv, art), (1, None));
    verpflegung_vorlage(&pool, "Nachtverpflegung", "23:00", "01:00")
        .await
        .expect("Ende vor Beginn ist der Folgetag");
}

/// Die CHECKs lehnen „24:00“, „6:30“, „6.30“, gleiches Ende und eine unbekannte Art ab.
#[tokio::test]
async fn migration_0211_verpflegung_vorlage_checks() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    bild_grundlage(&pool).await;
    for (fall, beginn, ende) in [
        ("24:00", "24:00", "08:00"),
        ("6:30", "6:30", "08:00"),
        ("6.30", "06:30", "8.00"),
        ("Minute 60", "06:60", "08:00"),
        ("gleiches Ende", "12:00", "12:00"),
    ] {
        assert!(
            verpflegung_vorlage(&pool, fall, beginn, ende)
                .await
                .is_err(),
            "{fall} muss abgelehnt werden"
        );
    }
    let id = verpflegung_vorlage(&pool, "Mittag", "12:00", "13:30")
        .await
        .unwrap();
    for (art, ok) in [
        ("warm", true),
        ("kalt", true),
        ("getraenke", true),
        ("heiss", false),
    ] {
        let r = sqlx::query("UPDATE verpflegung_vorlage SET verpflegungsart = ? WHERE id = ?")
            .bind(art)
            .bind(id)
            .execute(&pool)
            .await;
        assert_eq!(r.is_ok(), ok, "{art}");
    }
    let r = sqlx::query("UPDATE verpflegung_vorlage SET aktiv = 2 WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await;
    assert!(r.is_err(), "aktiv nur 0 oder 1");
}

/// Der Name ist unter den aktiven Mahlzeiten einer Org eindeutig; ein deaktivierter Name ist
/// wieder frei.
#[tokio::test]
async fn migration_0211_verpflegung_vorlage_name_frei_nach_deaktivieren() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    bild_grundlage(&pool).await;
    let erste = verpflegung_vorlage(&pool, "Mittag", "12:00", "13:30")
        .await
        .unwrap();
    assert!(
        verpflegung_vorlage(&pool, "Mittag", "11:30", "13:00")
            .await
            .is_err(),
        "zweite aktive „Mittag“ scheitert am Index"
    );
    sqlx::query("UPDATE verpflegung_vorlage SET aktiv = 0 WHERE id = ?")
        .bind(erste)
        .execute(&pool)
        .await
        .unwrap();
    verpflegung_vorlage(&pool, "Mittag", "11:30", "13:00")
        .await
        .expect("deaktivierter Name ist wieder frei");
}

// --- LLH-1122: Schichtmodelle und Neubau der Ablösung (0212) ---

/// Eine Schicht im Bestand vor 0212, alle Spalten aus 0114.
#[derive(Debug, PartialEq, sqlx::FromRow)]
struct SchichtVor0212 {
    id: i64,
    einsatz_id: i64,
    einheit_id: i64,
    abschnitt_id: Option<i64>,
    beginn_at: String,
    rhythmus_minuten: i64,
    rhythmus_quelle: String,
    faellig_at: String,
    abloesende_einheit_id: Option<i64>,
    status: String,
    vollzogen_at: Option<String>,
    vollzogen_von_id: Option<i64>,
    vorgaenger_id: Option<i64>,
    etb_vollzug_id: Option<i64>,
    angelegt_von_id: i64,
    angelegt_at: String,
}

async fn schichten_vor_0212(pool: &SqlitePool) -> Vec<SchichtVor0212> {
    sqlx::query_as(
        "SELECT id, einsatz_id, einheit_id, abschnitt_id, beginn_at, rhythmus_minuten, \
                    rhythmus_quelle, faellig_at, abloesende_einheit_id, status, vollzogen_at, \
                    vollzogen_von_id, vorgaenger_id, etb_vollzug_id, angelegt_von_id, angelegt_at \
             FROM einsatz_abloesung ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Bestand vor 0212: zwei Einheiten, ein Abschnitt, eine abgelöste Schicht mit Folgeschicht
/// (Selbstverweis) und eine laufende im Abschnitt; die ids haben eine Lücke. Liefert
/// (einsatz, benutzer, einheit 1, einheit 2, abschnitt).
async fn bild_vor_0212(pool: &SqlitePool) -> (i64, i64, i64, i64, i64) {
    let (e, b) = bild_grundlage(pool).await;
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Deich Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(pool)
    .await
    .unwrap();
    let mut einheiten = Vec::new();
    for name in ["Florian 1", "Florian 2", "Florian 3"] {
        einheiten.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(pool)
            .await
            .unwrap(),
        );
    }
    let etb: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 1, 'meldung', 'Ablösung vollzogen', ?, '2026-10-16 11:50:00') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "INSERT INTO einsatz_abloesung (id, einsatz_id, einheit_id, abschnitt_id, beginn_at, \
                rhythmus_minuten, rhythmus_quelle, faellig_at, abloesende_einheit_id, status, \
                vollzogen_at, vollzogen_von_id, vorgaenger_id, etb_vollzug_id, angelegt_von_id, \
                angelegt_at) VALUES \
             (1, {e}, {e1}, {a}, '2026-10-16 06:00:00', 360, 'abschnitt', '2026-10-16 12:00:00', \
              {e2}, 'abgeloest', '2026-10-16 11:50:00', {b}, NULL, {etb}, {b}, '2026-10-16 06:00:01'), \
             (2, {e}, {e3}, NULL, '2026-10-16 07:00:00', 480, 'einheit', '2026-10-16 15:00:00', \
              NULL, 'laufend', NULL, NULL, NULL, NULL, {b}, '2026-10-16 07:00:01'), \
             (4, {e}, {e2}, {a}, '2026-10-16 11:50:00', 360, 'abschnitt', '2026-10-16 17:50:00', \
              NULL, 'laufend', NULL, NULL, 1, NULL, {b}, '2026-10-16 11:50:01');",
            e1 = einheiten[0],
            e2 = einheiten[1],
            e3 = einheiten[2],
            a = abschnitt,
        )))
        .execute(pool)
        .await
        .unwrap();
    (e, b, einheiten[0], einheiten[1], abschnitt)
}

/// Der Neubau übernimmt jede Zeile mit ihrer id, hält den Selbstverweis (das DROP der alten
/// Tabelle darf `vorgaenger_id` nicht leeren), legt die Indizes wortgleich neu an, zeigt mit
/// dem Selbstbezug auf die neue Tabelle und lässt keine Reste. Neue Spalten tragen ihre
/// Vorgaben, `foreign_key_check` ist leer.
#[tokio::test]
async fn migration_0212_baut_die_abloesung_neu_und_erhaelt_den_bestand() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    let (_e, _b, _e1, _e2, abschnitt) = bild_vor_0212(&pool).await;
    let vorher = schichten_vor_0212(&pool).await;
    assert_eq!(vorher.len(), 3);
    assert_eq!(
        vorher[2].vorgaenger_id,
        Some(1),
        "Bild trägt den Selbstverweis"
    );

    migriere_bis(&pool, 212).await;

    assert_eq!(
        schichten_vor_0212(&pool).await,
        vorher,
        "Bestand Zeile für Zeile, ids samt Lücke, Selbstverweis erhalten"
    );
    let neu: Vec<(
        String,
        i64,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<i64>,
    )> = sqlx::query_as(
        "SELECT art, abschnitt_uebergeben, beendet_at, beendet_von_id, beendet_grund, \
                        abgeloest_abschnitt_vorher_id \
                 FROM einsatz_abloesung ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(
        neu.iter()
            .all(|z| *z == ("einheit".into(), 0, None, None, None, None)),
        "neue Spalten mit ihren Vorgaben: {neu:?}"
    );

    let fks: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"from\", \"table\", on_delete \
             FROM pragma_foreign_key_list('einsatz_abloesung') ORDER BY \"from\"",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let fk = |spalte: &str| {
        fks.iter()
            .find(|(f, _, _)| f == spalte)
            .map(|(_, t, d)| (t.as_str(), d.as_str()))
            .unwrap_or_else(|| panic!("FK {spalte} fehlt: {fks:?}"))
    };
    assert_eq!(fk("einsatz_id"), ("einsatz", "CASCADE"));
    assert_eq!(fk("einheit_id"), ("einsatz_einheit", "CASCADE"));
    assert_eq!(fk("abschnitt_id"), ("einsatzabschnitt", "SET NULL"));
    assert_eq!(fk("abloesende_einheit_id"), ("einsatz_einheit", "SET NULL"));
    assert_eq!(
        fk("vorgaenger_id"),
        ("einsatz_abloesung", "SET NULL"),
        "Selbstbezug auf die neue Tabelle, nicht auf die alte"
    );
    assert_eq!(fk("etb_vollzug_id"), ("etb_eintrag", "NO ACTION"));
    assert_eq!(
        fk("abgeloest_abschnitt_vorher_id"),
        ("einsatzabschnitt", "SET NULL")
    );
    assert_eq!(fk("beendet_von_id"), ("benutzer", "NO ACTION"));

    let indizes: Vec<(String, i64)> = sqlx::query_as(
        "SELECT name, \"unique\" FROM pragma_index_list('einsatz_abloesung') \
             WHERE origin = 'c' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        [
            ("idx_abloesung_einsatz".to_string(), 0),
            ("idx_abloesung_laufend_je_einheit".to_string(), 1),
            ("idx_abloesung_vorgaenger".to_string(), 0),
        ]
    );
    let teilindizes: Vec<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
               AND name IN ('idx_abloesung_laufend_je_einheit', 'idx_abloesung_vorgaenger') \
             ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(teilindizes[0].contains("WHERE status = 'laufend'"));
    assert!(teilindizes[1].contains("WHERE vorgaenger_id IS NOT NULL"));

    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'einsatz_abloesung_alt%'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der alten Tabelle");
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");

    // Der Selbstbezug wirkt auf der neuen Tabelle: die abgelöste Schicht fällt, die
    // Folgeschicht verliert nur ihren Verweis.
    sqlx::query("DELETE FROM einsatz_abloesung WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let vorgaenger: Option<i64> =
        sqlx::query_scalar("SELECT vorgaenger_id FROM einsatz_abloesung WHERE id = 4")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(vorgaenger, None);
    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(abschnitt)
        .execute(&pool)
        .await
        .unwrap();
    let abschnitt_nachher: Option<i64> =
        sqlx::query_scalar("SELECT abschnitt_id FROM einsatz_abloesung WHERE id = 4")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(abschnitt_nachher, None, "Abschnitt fällt per SET NULL");
}

/// Die erweiterten CHECKs: Quelle `einsatz`, Status `beendet`, Art `besatzung`; Unbekanntes
/// scheitert. Die Teilindizes halten weiter höchstens eine laufende Schicht je Einheit.
#[tokio::test]
async fn migration_0212_abloesung_checks_und_teilindex() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    let (e, b, e1, _e2, _a) = bild_vor_0212(&pool).await;
    migriere_bis(&pool, 212).await;
    let einfuegen = |quelle: &'static str, status: &'static str, art: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, \
                        rhythmus_minuten, rhythmus_quelle, faellig_at, status, art, \
                        angelegt_von_id, beendet_at, beendet_grund) \
                     VALUES (?, ?, '2026-10-16 12:00:00', 720, ?, '2026-10-17 00:00:00', ?, ?, \
                             ?, CASE WHEN ? = 'beendet' THEN '2026-10-16 13:00:00' END, \
                             CASE WHEN ? = 'beendet' THEN 'entlassung' END)",
            )
            .bind(e)
            .bind(e1)
            .bind(quelle)
            .bind(status)
            .bind(art)
            .bind(b)
            .bind(status)
            .bind(status)
            .execute(&pool)
            .await
        }
    };
    einfuegen("einsatz", "laufend", "einheit")
        .await
        .expect("Quelle einsatz");
    assert!(
        einfuegen("einheit", "laufend", "einheit").await.is_err(),
        "zweite laufende Schicht der Einheit"
    );
    einfuegen("einsatz", "beendet", "besatzung")
        .await
        .expect("Status beendet, Art besatzung");
    assert!(einfuegen("org", "beendet", "einheit").await.is_err());
    assert!(einfuegen("einsatz", "offen", "einheit").await.is_err());
    assert!(einfuegen("einsatz", "beendet", "fahrzeug").await.is_err());
    let r =
        sqlx::query("UPDATE einsatz_abloesung SET abschnitt_uebergeben = 2 WHERE einheit_id = ?")
            .bind(e1)
            .execute(&pool)
            .await;
    assert!(r.is_err(), "abschnitt_uebergeben nur 0 oder 1");
}

/// Die Liste der Ablöser: je Schicht und Einheit eine Zeile, fällt mit Schicht und Einheit,
/// verliert nur den Vorher-Abschnitt mit dem Abschnitt.
#[tokio::test]
async fn migration_0212_abloeser_liste() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 212).await;
    let (e, _b) = bild_grundlage(&pool).await;
    let b: i64 = sqlx::query_scalar("SELECT id FROM benutzer LIMIT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    let a: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut einheiten = Vec::new();
    for name in ["A", "B", "C"] {
        einheiten.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
                rhythmus_quelle, faellig_at, angelegt_von_id) \
             VALUES (?, ?, '2026-10-16 06:00:00', 720, 'einsatz', '2026-10-16 18:00:00', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(einheiten[0])
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    for (einheit, vorher) in [(einheiten[1], Some(a)), (einheiten[2], None)] {
        sqlx::query(
            "INSERT INTO einsatz_abloesung_abloeser (abloesung_id, einheit_id, \
                    abschnitt_vorher_id) VALUES (?, ?, ?)",
        )
        .bind(schicht)
        .bind(einheit)
        .bind(vorher)
        .execute(&pool)
        .await
        .unwrap();
    }
    assert!(
        sqlx::query(
            "INSERT INTO einsatz_abloesung_abloeser (abloesung_id, einheit_id) VALUES (?, ?)"
        )
        .bind(schicht)
        .bind(einheiten[1])
        .execute(&pool)
        .await
        .is_err(),
        "dieselbe Einheit nur einmal je Schicht"
    );
    let zaehle = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (i64, i64)>(
                "SELECT COUNT(*), COUNT(abschnitt_vorher_id) FROM einsatz_abloesung_abloeser",
            )
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(zaehle().await, (2, 1));
    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(a)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        zaehle().await,
        (2, 0),
        "Vorher-Abschnitt fällt per SET NULL"
    );
    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(einheiten[2])
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle().await, (1, 0), "Zeile fällt mit der Einheit");
    sqlx::query("DELETE FROM einsatz_abloesung WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle().await, (0, 0), "Zeilen fallen mit der Schicht");
}

/// LLH-1132: 0215 legt die Marke `uebernommen_bei_vollzug` an (Vorgabe 0, nur 0/1) und
/// übernimmt jede Einzelplanung `abloesende_einheit_id` als genau eine Zeile in die Liste,
/// laufend wie abgelöst; Schichten ohne Verweis bekommen keine.
#[tokio::test]
async fn migration_0215_uebernimmt_die_einzelplanung_in_die_liste() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 212).await;
    let (e, _b) = bild_grundlage(&pool).await;
    let b: i64 = sqlx::query_scalar("SELECT id FROM benutzer LIMIT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    let mut einheiten = Vec::new();
    for name in ["A", "B", "C", "D"] {
        einheiten.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let mut schichten = Vec::new();
    for (einheit, abloeser, status) in [
        (einheiten[0], Some(einheiten[1]), "abgeloest"),
        (einheiten[2], Some(einheiten[3]), "laufend"),
        (einheiten[1], None, "laufend"),
    ] {
        schichten.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, \
                        rhythmus_minuten, rhythmus_quelle, faellig_at, abloesende_einheit_id, \
                        status, angelegt_von_id) \
                     VALUES (?, ?, '2026-10-16 06:00:00', 720, 'einheit', \
                        '2026-10-16 18:00:00', ?, ?, ?) RETURNING id",
            )
            .bind(e)
            .bind(einheit)
            .bind(abloeser)
            .bind(status)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }

    migriere_bis(&pool, 215).await;

    let liste: Vec<(i64, i64, Option<i64>)> = sqlx::query_as(
        "SELECT abloesung_id, einheit_id, abschnitt_vorher_id FROM einsatz_abloesung_abloeser \
             ORDER BY rowid",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        liste,
        vec![
            (schichten[0], einheiten[1], None),
            (schichten[1], einheiten[3], None)
        ]
    );
    let marken: Vec<i64> =
        sqlx::query_scalar("SELECT uebernommen_bei_vollzug FROM einsatz_abloesung ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(marken, vec![0, 0, 0], "Vorgabe 0 für den Bestand");
    assert!(
        sqlx::query("UPDATE einsatz_abloesung SET uebernommen_bei_vollzug = 2 WHERE id = ?")
            .bind(schichten[0])
            .execute(&pool)
            .await
            .is_err(),
        "nur 0 oder 1"
    );
}

/// LLH-1150: 0216 legt die Besatzung einer Schicht an (alte und neue beim
/// Besatzungswechsel). Rolle nur `alt`/`neu`, Marke nur 0/1, je Person einmal je Schicht;
/// die Zeilen fallen mit der Schicht, der Person und dem Einsatz, Vorher-Verweise per SET NULL.
#[tokio::test]
async fn migration_0216_besatzung_einer_schicht() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 216).await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
                rhythmus_quelle, faellig_at, angelegt_von_id, art, status) \
             VALUES (?, ?, '2026-10-16 06:00:00', 720, 'einheit', '2026-10-16 18:00:00', ?, \
                'besatzung', 'abgeloest') RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut personen = Vec::new();
    for name in ["Alt", "Neu"] {
        personen.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, ?) \
                     RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let zeile = |person: i64, rolle: &'static str, vorher: Option<i64>, fuehrer: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_abloesung_besatzung (abloesung_id, personal_id, rolle, \
                        einheit_vorher_id, war_fuehrer) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(schicht)
            .bind(person)
            .bind(rolle)
            .bind(vorher)
            .bind(fuehrer)
            .execute(&pool)
            .await
        }
    };
    zeile(personen[0], "alt", Some(einheit), 1).await.unwrap();
    zeile(personen[1], "neu", None, 0).await.unwrap();
    assert!(
        zeile(personen[0], "neu", None, 0).await.is_err(),
        "je Person einmal je Schicht"
    );
    let andere: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'X') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        zeile(andere, "weg", None, 0).await.is_err(),
        "Rolle alt/neu"
    );
    assert!(zeile(andere, "alt", None, 2).await.is_err(), "Marke 0/1");
    let zaehle = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (i64, i64)>(
                "SELECT COUNT(*), COUNT(einheit_vorher_id) FROM einsatz_abloesung_besatzung",
            )
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(zaehle().await, (2, 1));
    sqlx::query("DELETE FROM einsatz_personal WHERE id = ?")
        .bind(personen[1])
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle().await, (1, 1), "Zeile fällt mit der Person");
    sqlx::query("DELETE FROM einsatz_abloesung WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle().await, (0, 0), "Zeilen fallen mit der Schicht");
}

/// `demo_herkunft` bekommt die fünfte Art: Marken bleiben, nur der CHECK ist weiter.
#[tokio::test]
async fn migration_0212_baut_demo_herkunft_mit_schichtmodell_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 189).await;
    bild_vor_0190(&pool).await;
    migriere_bis(&pool, 211).await;
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
             VALUES (5, 'einheit_vorlage', 3)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT import_id, tabelle, datensatz_id FROM demo_herkunft \
                    ORDER BY tabelle, datensatz_id";
    let vorher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "demo_herkunft").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "demo_herkunft").await;

    migriere_bis(&pool, 212).await;

    let nachher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Marke übersteht den Neubau");
    assert_eq!(schema_von(&pool, "demo_herkunft").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "demo_herkunft")
            .await
            .replacen(", 'schichtmodell'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im tabelle-CHECK"
    );
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
             VALUES (5, 'schichtmodell', 1)",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt schichtmodell");
    assert!(sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'foo', 1)"
    )
    .execute(&pool)
    .await
    .is_err());
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'demo_herkunft_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM demo_import WHERE id = 5")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_herkunft")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Marken hängen weiter per Kaskade am Kopf");
}

/// Schichtmodell-Tabellen: höchstens eine Vorgabe und jeder Name einmal je Org, Typ und
/// Werte passen zusammen, Vorgaben 30/120 min; die Kopie am Einsatz fällt mit dem Einsatz
/// und hängt an keinem Modell.
#[tokio::test]
async fn migration_0212_schichtmodell_regeln() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 212).await;
    let (e, _b) = bild_grundlage(&pool).await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
        .execute(&pool)
        .await
        .unwrap();
    let modell = |org: i64,
                  name: &'static str,
                  typ: &'static str,
                  rhythmus: Option<i64>,
                  wechsel: Option<&'static str>,
                  mindest: Option<i64>,
                  vorgabe: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO schichtmodell (org_id, bezeichnung, typ, rhythmus_minuten, \
                        wechselzeiten, mindestdauer_minuten, ist_vorgabe) \
                     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
            )
            .bind(org)
            .bind(name)
            .bind(typ)
            .bind(rhythmus)
            .bind(wechsel)
            .bind(mindest)
            .bind(vorgabe)
            .fetch_one(&pool)
            .await
        }
    };
    let san = modell(1, "Sanitätsdienst", "rhythmus", Some(360), None, None, 1)
        .await
        .unwrap();
    let (vorwarnung, vorlauf): (i64, i64) = sqlx::query_as(
        "SELECT vorwarnung_minuten, planungsvorlauf_minuten FROM schichtmodell WHERE id = ?",
    )
    .bind(san)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((vorwarnung, vorlauf), (30, 120));
    modell(
        1,
        "Hochwasser",
        "wechselzeiten",
        None,
        Some(r#"["06:00","18:00"]"#),
        Some(240),
        0,
    )
    .await
    .expect("Wechselzeiten");
    assert!(
        modell(1, "Zweite", "rhythmus", Some(60), None, None, 1)
            .await
            .is_err(),
        "zweite Vorgabe der Org"
    );
    modell(2, "Fremd", "rhythmus", Some(60), None, None, 1)
        .await
        .expect("andere Org hat ihre eigene Vorgabe");
    assert!(
        modell(1, "Sanitätsdienst", "rhythmus", Some(60), None, None, 0)
            .await
            .is_err(),
        "Name je Org eindeutig"
    );
    for (typ, r, w, m) in [
        ("rhythmus", None, None, None),
        ("rhythmus", Some(60), Some(r#"["06:00"]"#), Some(0)),
        ("wechselzeiten", None, Some(r#"["06:00"]"#), None),
        ("wechselzeiten", Some(60), Some(r#"["06:00"]"#), Some(0)),
        ("wechselzeiten", None, Some("06:00"), Some(0)),
        ("wechselzeiten", None, Some("[]"), Some(0)),
        ("wechselzeiten", None, Some(r#"["06:00"]"#), Some(1441)),
        ("schicht", Some(60), None, None),
    ] {
        assert!(
            modell(1, "Kaputt", typ, r, w, m, 0).await.is_err(),
            "{typ} {r:?} {w:?} {m:?}"
        );
    }

    sqlx::query(
        "INSERT INTO einsatz_schichtmodell (einsatz_id, bezeichnung, typ, rhythmus_minuten, \
                vorwarnung_minuten, planungsvorlauf_minuten) \
             VALUES (?, 'Sanitätsdienst', 'rhythmus', 360, 30, 120)",
    )
    .bind(e)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM schichtmodell WHERE id = ?")
        .bind(san)
        .execute(&pool)
        .await
        .expect("ein kopiertes Modell lässt sich löschen");
    let kopie: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_schichtmodell")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(kopie, 1, "die Kopie bleibt");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let kopie: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_schichtmodell")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(kopie, 0, "die Kopie fällt mit dem Einsatz");
}

/// LLH-1131: `benachrichtigung` bekommt die Hinweise der Ablösung. Zeilen samt ids, Spalten,
/// Schlüssel und Indizes bleiben; die DDL unterscheidet sich nur in der `art`-Liste, die
/// neuen Arten gehen durch, eine unbekannte nicht, und die Kaskade am Einsatz hält.
#[tokio::test]
async fn migration_0214_baut_benachrichtigung_mit_den_hinweisen_der_abloesung_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 213).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO benachrichtigung (id, einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                bezug_id, ausloeser_id, erstellt_at, quittiert_at) VALUES \
             (3, {e}, {b}, 'abloesung_faellig', 'alarm', 'abloesung', 7, NULL, \
              '2026-10-17 08:00:00', NULL), \
             (9, {e}, {b}, 'auftrag_erteilt', 'hinweis', 'auftrag', 2, {b}, \
              '2026-10-17 08:05:00', '2026-10-17 08:06:00');"
    )))
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, art, stufe, bezug_typ, bezug_id, ausloeser_id, erstellt_at, \
                           quittiert_at FROM benachrichtigung ORDER BY id";
    type Zeile = (
        i64,
        String,
        String,
        String,
        i64,
        Option<i64>,
        String,
        Option<String>,
    );
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "benachrichtigung").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "benachrichtigung").await;
    assert!(
        sqlx::query(
            "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                    bezug_id, erstellt_at) \
                 VALUES (?, ?, 'abloesung_planung', 'hinweis', 'abloesung', 7, 'x')"
        )
        .bind(e)
        .bind(b)
        .execute(&pool)
        .await
        .is_err(),
        "vor 0214 kennt der CHECK die neue Art nicht"
    );

    migriere_bis(&pool, 214).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        nachher, vorher,
        "jede Zeile übersteht den Neubau mit ihrer id"
    );
    assert_eq!(schema_von(&pool, "benachrichtigung").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "benachrichtigung").await.replacen(
            " 'abloesung_planung', 'abloesung_abloeser',",
            "",
            1
        ),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im art-CHECK"
    );
    for art in ["abloesung_planung", "abloesung_abloeser"] {
        sqlx::query(
                "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                    bezug_id, erstellt_at) VALUES (?, ?, ?, 'hinweis', 'abloeser_eingetroffen', 7, 'x')",
            )
            .bind(e)
            .bind(b)
            .bind(art)
            .execute(&pool)
            .await
            .unwrap_or_else(|f| panic!("{art}: {f}"));
    }
    assert!(sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                bezug_id, erstellt_at) VALUES (?, ?, 'erfunden', 'hinweis', 'abloesung', 7, 'x')"
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .is_err());
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'benachrichtigung_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Zeilen fallen weiter mit dem Einsatz");
}

/// LLH-1051: beide Anlagen-Linker bekommen die Art `lageplan`. Zeilen samt ids, Spalten,
/// Schlüssel und Indizes bleiben; die DDL unterscheidet sich nur in der `art`-Liste, die neue
/// Art geht durch, eine unbekannte nicht, und die Kaskade an der Datei hält.
#[tokio::test]
async fn migration_0230_baut_die_anlagen_linker_mit_der_art_lageplan_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 229).await;
    let (e, b) = bild_grundlage(&pool).await;
    let anhang = |name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, \
                        hochgeladen_von) VALUES (?, ?, 'image/png', 3, 'x', X'010203', ?) \
                     RETURNING id",
            )
            .bind(e)
            .bind(name)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let lb: i64 = sqlx::query_scalar(
        "INSERT INTO lagebericht (einsatz_id, vorlage, titel, zeitstand, abschnitte, \
                ersteller_id) VALUES (?, 'lagebericht', 'LB', '2026-10-20 08:00:00', '[]', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let bf: i64 = sqlx::query_scalar(
        "INSERT INTO befehl (einsatz_id, vorlage, titel, zeitstand, abschnitte, \
                ersteller_id) VALUES (?, 'befehl_lad', 'B', '2026-10-20 08:00:00', '[]', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (a1, a2, a3) = (
        anhang("a.png").await,
        anhang("b.png").await,
        anhang("c.png").await,
    );
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO lagebericht_anlage (id, einsatz_id, lagebericht_id, anhang_id, art, \
                titel, stand_at, reihenfolge, abgelegt_von_id, abgelegt_at) VALUES \
             (4, {e}, {lb}, {a1}, 'fernmeldeskizze', 'Fernmeldeskizze', '2026-10-20 08:01:00', \
              1, {b}, '2026-10-20 08:02:00'); \
             INSERT INTO befehl_anlage (id, einsatz_id, befehl_id, anhang_id, art, titel, \
                stand_at, reihenfolge, abgelegt_von_id, abgelegt_at) VALUES \
             (7, {e}, {bf}, {a2}, 'fernmeldeskizze', 'Skizze', '2026-10-20 08:03:00', 1, {b}, \
              '2026-10-20 08:04:00');"
    )))
    .execute(&pool)
    .await
    .unwrap();
    type Zeile = (i64, i64, i64, i64, String, String, String, i64, i64, String);
    let mut vorher = Vec::new();
    for (tabelle, spalte) in [
        ("lagebericht_anlage", "lagebericht_id"),
        ("befehl_anlage", "befehl_id"),
    ] {
        let alle = format!(
            "SELECT id, einsatz_id, {spalte}, anhang_id, art, titel, stand_at, reihenfolge, \
                    abgelegt_von_id, abgelegt_at FROM {tabelle} ORDER BY id"
        );
        let zeilen: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(alle.clone()))
            .fetch_all(&pool)
            .await
            .unwrap();
        vorher.push((
            tabelle,
            alle,
            zeilen,
            schema_von(&pool, tabelle).await,
            ddl_ohne_namen(&pool, tabelle).await,
        ));
    }
    let lageplan_an = |tabelle: &'static str, spalte: &'static str, dokument: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO {tabelle} (einsatz_id, {spalte}, anhang_id, art, titel, \
                        stand_at, reihenfolge, abgelegt_von_id) \
                     VALUES (?, ?, ?, 'lageplan', 'Lageplan', '2026-10-20 09:00:00', 2, ?)"
            )))
            .bind(e)
            .bind(dokument)
            .bind(a3)
            .bind(b)
            .execute(&pool)
            .await
        }
    };
    assert!(
        lageplan_an("lagebericht_anlage", "lagebericht_id", lb)
            .await
            .is_err(),
        "vor 0230 kennt der CHECK den Lageplan nicht"
    );

    migriere_bis(&pool, 230).await;

    for (tabelle, alle, zeilen, schema, ddl) in &vorher {
        let nachher: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(alle.clone()))
            .fetch_all(&pool)
            .await
            .unwrap();
        assert_eq!(
            &nachher, zeilen,
            "{tabelle}: jede Zeile bleibt mit ihrer id"
        );
        assert_eq!(
            &schema_von(&pool, tabelle).await,
            schema,
            "{tabelle}: Schema"
        );
        assert_eq!(
            &ddl_ohne_namen(&pool, tabelle)
                .await
                .replacen(", 'lageplan'", "", 1),
            ddl,
            "{tabelle}: die DDL unterscheidet sich ausschließlich im art-CHECK"
        );
        let reste: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = ? || '_neu'")
                .bind(tabelle)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(reste, 0, "{tabelle}: keine Reste der Zwischentabelle");
    }
    lageplan_an("lagebericht_anlage", "lagebericht_id", lb)
        .await
        .expect("Lageplan am Lagebericht");
    sqlx::query(
        "INSERT INTO befehl_anlage (einsatz_id, befehl_id, anhang_id, art, titel, stand_at, \
                reihenfolge, abgelegt_von_id) \
             VALUES (?, ?, ?, 'erfunden', 'X', '2026-10-20 09:00:00', 2, ?)",
    )
    .bind(e)
    .bind(bf)
    .bind(anhang("d.png").await)
    .bind(b)
    .execute(&pool)
    .await
    .expect_err("eine unbekannte Art bleibt abgewiesen");
    sqlx::query("DELETE FROM anhang WHERE id = ?")
        .bind(a3)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM lagebericht_anlage WHERE anhang_id = ?")
            .bind(a3)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(rest, 0, "der Linker fällt weiter mit seiner Datei");
}

// ── LLH-1048: Verpflegungsgerät an einer Verpflegungsstelle (0213) ─────────────────────

/// Der Rebuild von `geraet_kopplung` (Muster 0159) hält Codes, Ereignisse und
/// Gerätesitzungen, lässt jede Bestandskopplung ohne Verpflegungsstelle (auch ein
/// Verpflegungsgerät bleibt einsatzweit), bindet höchstens eine Stelle über alle fünf Spalten
/// und lässt den Einsatz mit Kopplung und Stelle löschen.
#[tokio::test]
async fn migration_0213_erhaelt_kinder_und_bindet_verpflegungsstelle() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 211).await;
    let (e, b) = bild_grundlage(&pool).await;
    let konto = |name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                     VALUES (1, ?, ?, 'h') RETURNING id",
            )
            .bind(name)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'sonstige', 'UHS 1', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let tablet: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, uhs_id, bezeichnung, \
                erstellt_von, laeuft_ab_at, gekoppelt_at, letzter_zugriff_at) \
             VALUES (?, ?, 'uhs-tablet', ?, 'Tablet', ?, '2099-01-01 00:00:00', \
                '2026-10-16 08:00:00', '2026-10-16 09:00:00') RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-1").await)
    .bind(uhs)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let tresen: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                erstellt_von, laeuft_ab_at) \
             VALUES (?, ?, 'verpflegung', 'Tresen', ?, '2099-01-01 00:00:00') RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-2").await)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
             VALUES (?, 'hash', '2099-01-01 00:00:00')",
    )
    .bind(tablet)
    .execute(&pool)
    .await
    .unwrap();
    for k in [tablet, tresen] {
        sqlx::query(
            "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von) \
                 VALUES (?, 'angelegt', ?)",
        )
        .bind(k)
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    }
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, expires_at, kopplung_id) \
             SELECT 's' || id, benutzer_id, '2099-01-01 00:00:00', id FROM geraet_kopplung",
    )
    .execute(&pool)
    .await
    .unwrap();
    let zaehle = |tabelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {tabelle}"
            )))
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    type Zeile = (
        i64,
        String,
        Option<i64>,
        String,
        Option<String>,
        Option<String>,
    );
    let bestand = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Zeile>(
                "SELECT id, ansicht, uhs_id, laeuft_ab_at, gekoppelt_at, letzter_zugriff_at \
                     FROM geraet_kopplung ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let vorher = bestand().await;

    migriere_bis(&pool, 213).await;

    for (t, n) in [
        ("geraet_kopplung", 2),
        ("geraet_kopplungscode", 1),
        ("geraet_kopplung_ereignis", 2),
        ("session", 2),
    ] {
        assert_eq!(zaehle(t).await, n, "{t} überlebt den Umbau");
    }
    assert_eq!(bestand().await, vorher, "Bestand 1:1, ids unverändert");
    let gebunden: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung WHERE verpflegungsstelle_id IS NOT NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        gebunden, 0,
        "Bestandskopplungen bleiben ohne Verpflegungsstelle"
    );
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'geraet_kopplung_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    for index in [
        "idx_geraet_kopplung_einsatz",
        "idx_geraet_kopplung_abschnitt",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = ?",
        )
        .bind(index)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{index} steht wieder");
    }

    // Neue Bindung an eine Verpflegungsstelle, höchstens eine Stelle über alle Arten.
    let stelle = verpflegungsstelle(&pool, e, b, "Feldküche BR Sportplatz").await;
    let neu = |name: &'static str, uhs: Option<i64>, vs: Option<i64>| {
        let pool = pool.clone();
        let konto = konto(name);
        async move {
            let g = konto.await;
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, uhs_id, \
                        verpflegungsstelle_id, bezeichnung, erstellt_von, laeuft_ab_at) \
                     VALUES (?, ?, 'verpflegung', ?, ?, 'Tresen', ?, '2099-01-01 00:00:00') \
                     RETURNING id",
            )
            .bind(e)
            .bind(g)
            .bind(uhs)
            .bind(vs)
            .bind(b)
            .fetch_one(&pool)
            .await
        }
    };
    neu("geraet-3", None, Some(stelle))
        .await
        .expect("Bindung an eine Verpflegungsstelle");
    assert!(
        neu("geraet-4", Some(uhs), Some(stelle)).await.is_err(),
        "höchstens eine Stelle, auch mit der fünften Spalte"
    );
    assert!(
        neu("geraet-5", None, Some(stelle + 1000)).await.is_err(),
        "der Fremdschlüssel prüft die Stelle"
    );

    // Die Kaskade auf die Kinder wirkt weiter.
    sqlx::query("DELETE FROM geraet_kopplung WHERE id = ?")
        .bind(tablet)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle("geraet_kopplungscode").await, 0);
    assert_eq!(zaehle("session").await, 1);

    // Der Einsatz geht mit Stelle und gebundener Kopplung in einem Zug.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("Einsatz mit gebundenem Verpflegungsgerät löschbar");
    for t in ["geraet_kopplung", "verpflegungsstelle", "session"] {
        assert_eq!(zaehle(t).await, 0, "{t} geht mit dem Einsatz");
    }
}

// ── LLH-1579: Einheitengerät an einer Einheit (0286) ─────────────────────────────────

/// LLH-1647 (0325): Der Neubau von `einsatz_fuehrung` und `einsatz_fuehrung_verlauf` für die
/// Art `verwahrung` erhält Akten und Verlauf 1:1 (die Kaskade des Verlaufs greift nicht), die
/// Spalten aus 0321 und die Indizes; danach nehmen beide Tabellen `verwahrung` an und weisen
/// eine unbekannte Art weiter ab.
#[tokio::test]
async fn migration_0325_fuehrung_verwahrung() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 324).await;
    let (e, _) = bild_grundlage(&pool).await;
    let akte: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, bezeichnung, status, \
                epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, stand, \
                geaendert_at, uebernommen_stand, anfrage_von) \
             VALUES ('elw/1-ab', ?, 1, 'Lage', 'abgeschlossen', 2, 'elw', 'elw', 'ELW Nord', \
                'uebergabe', 7, '2026-11-11 10:00:00', 12, 'elw') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    for (art, nach) in [("angelegt", "Hub"), ("uebergabe", "ELW Nord")] {
        sqlx::query(
            "INSERT INTO einsatz_fuehrung_verlauf (fuehrung_id, epoche_zaehler, \
                    epoche_instanz, art, nach_name, at) \
                 VALUES (?, 1, 'hub', ?, ?, '2026-11-11 09:00:00')",
        )
        .bind(akte)
        .bind(art)
        .bind(nach)
        .execute(&pool)
        .await
        .unwrap();
    }
    type Akte = (
        i64,
        String,
        Option<i64>,
        i64,
        String,
        Option<i64>,
        Option<String>,
    );
    let akten = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Akte>(
                "SELECT id, kennung, einsatz_id, epoche_zaehler, art, uebernommen_stand, \
                        anfrage_von FROM einsatz_fuehrung ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let verlauf = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (i64, i64, String, String)>(
                "SELECT id, fuehrung_id, art, nach_name FROM einsatz_fuehrung_verlauf \
                     ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let (akten_vorher, verlauf_vorher) = (akten().await, verlauf().await);

    migriere_bis(&pool, 325).await;

    assert_eq!(akten().await, akten_vorher, "Akten 1:1, ids unverändert");
    assert_eq!(
        verlauf().await,
        verlauf_vorher,
        "Verlauf überlebt den Neubau"
    );
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    for index in [
        "idx_einsatz_fuehrung_org",
        "idx_einsatz_fuehrung_stand",
        "idx_einsatz_fuehrung_verlauf",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = ?",
        )
        .bind(index)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{index} steht wieder");
    }
    sqlx::query("UPDATE einsatz_fuehrung SET art = 'verwahrung' WHERE id = ?")
        .bind(akte)
        .execute(&pool)
        .await
        .expect("Akte nimmt verwahrung an");
    sqlx::query(
            "INSERT INTO einsatz_fuehrung_verlauf (fuehrung_id, epoche_zaehler, epoche_instanz, \
                art, nach_name, at) VALUES (?, 3, 'hub', 'verwahrung', 'Hub', '2026-11-11 11:00:00')",
        )
        .bind(akte)
        .execute(&pool)
        .await
        .expect("Verlauf nimmt verwahrung an");
    assert!(
        sqlx::query("UPDATE einsatz_fuehrung SET art = 'archiv' WHERE id = ?")
            .bind(akte)
            .execute(&pool)
            .await
            .is_err(),
        "unbekannte Art bleibt verboten"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM einsatz_fuehrung) + \
                    (SELECT COUNT(*) FROM einsatz_fuehrung_verlauf)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, 0, "Kaskade Einsatz → Akte → Verlauf greift wieder");
}

/// Der Rebuild von `geraet_kopplung` (Muster 0213) hält Codes, Ereignisse und
/// Gerätesitzungen 1:1, nimmt die Ansicht `einheit` an, bindet höchstens eine Stelle über alle
/// sechs Spalten, und eine gelöschte Einheit leert nur die Bindung der (widerrufenen) Zeile.
#[tokio::test]
async fn migration_0286_erhaelt_kinder_und_bindet_einheit() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 285).await;
    let (e, b) = bild_grundlage(&pool).await;
    let konto = |name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                     VALUES (1, ?, ?, 'h') RETURNING id",
            )
            .bind(name)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let tresen: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                erstellt_von, laeuft_ab_at, gekoppelt_at) \
             VALUES (?, ?, 'verpflegung', 'Tresen', ?, '2099-01-01 00:00:00', \
                '2026-11-06 08:00:00') RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-1").await)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
             VALUES (?, 'hash', '2099-01-01 00:00:00')",
    )
    .bind(tresen)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von) \
             VALUES (?, 'angelegt', ?)",
    )
    .bind(tresen)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, expires_at, kopplung_id) \
             SELECT 's' || id, benutzer_id, '2099-01-01 00:00:00', id FROM geraet_kopplung",
    )
    .execute(&pool)
    .await
    .unwrap();
    let zaehle = |tabelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {tabelle}"
            )))
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    type Zeile = (i64, String, String, Option<String>);
    let bestand = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Zeile>(
                "SELECT id, ansicht, bezeichnung, gekoppelt_at FROM geraet_kopplung \
                     ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let vorher = bestand().await;

    migriere_bis(&pool, 286).await;

    for t in [
        "geraet_kopplung",
        "geraet_kopplungscode",
        "geraet_kopplung_ereignis",
        "session",
    ] {
        assert_eq!(zaehle(t).await, 1, "{t} überlebt den Umbau");
    }
    assert_eq!(bestand().await, vorher, "Bestand 1:1, ids unverändert");
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    for index in [
        "idx_geraet_kopplung_einsatz",
        "idx_geraet_kopplung_abschnitt",
        "idx_geraet_kopplung_einheit",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = ?",
        )
        .bind(index)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{index} steht");
    }

    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Trupp') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let neu = |name: &'static str, ansicht: &'static str, ein: Option<i64>, vs: Option<i64>| {
        let pool = pool.clone();
        let konto = konto(name);
        async move {
            let g = konto.await;
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, einheit_id, \
                        verpflegungsstelle_id, bezeichnung, erstellt_von, laeuft_ab_at) \
                     VALUES (?, ?, ?, ?, ?, 'Handy', ?, '2099-01-01 00:00:00') RETURNING id",
            )
            .bind(e)
            .bind(g)
            .bind(ansicht)
            .bind(ein)
            .bind(vs)
            .bind(b)
            .fetch_one(&pool)
            .await
        }
    };
    let handy = neu("geraet-2", "einheit", Some(einheit), None)
        .await
        .expect("Bindung an eine Einheit");
    let stelle = verpflegungsstelle(&pool, e, b, "Feldküche").await;
    assert!(
        neu("geraet-3", "einheit", Some(einheit), Some(stelle))
            .await
            .is_err(),
        "höchstens eine Stelle, auch mit der sechsten Spalte"
    );
    assert!(
        neu("geraet-4", "einheit", Some(einheit + 1000), None)
            .await
            .is_err(),
        "der Fremdschlüssel prüft die Einheit"
    );
    assert!(
        neu("geraet-5", "handy", None, None).await.is_err(),
        "die Ansicht bleibt im CHECK"
    );

    // Eine spurlos gelöschte Einheit leert nur die Bindung; die Zeile bleibt stehen.
    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(einheit)
        .execute(&pool)
        .await
        .expect("Einheit mit gebundener Kopplung löschbar");
    let bindung: Option<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM geraet_kopplung WHERE id = ?")
            .bind(handy)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bindung, None);

    // Die Kaskade auf die Kinder wirkt weiter.
    sqlx::query("DELETE FROM geraet_kopplung WHERE id = ?")
        .bind(tresen)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(zaehle("geraet_kopplungscode").await, 0);
    assert_eq!(zaehle("geraet_kopplung_ereignis").await, 0);
    assert_eq!(zaehle("session").await, 0);
}

// --- LLH-1138: Erfassungszeit und Idempotenz der Personen-Einträge (0217) ---

/// `client_id` und `eingegangen_at` an Sichtung, Verbleib und Verlaufsnotiz: nullable, ohne
/// Vorgabewert (der INSERT setzt die Ankunft), und je Einsatz eindeutig, nur wenn gesetzt.
#[tokio::test]
async fn migration_0217_person_verlauf_client_id_und_ankunft() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 217).await;
    let (e, b) = bild_grundlage(&pool).await;
    let e2: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage 2') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut personen = Vec::new();
    for einsatz in [e, e2] {
        personen.push(
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, \
                        geaendert_von) VALUES (?, 1, ?, ?) RETURNING id",
            )
            .bind(einsatz)
            .bind(b)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap(),
        );
    }
    let einfuegen = [
        "INSERT INTO person_sichtung (einsatz_id, person_id, kategorie, gesichtet_von, \
                client_id) VALUES (?, ?, 'sk2', ?, ?)",
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von, client_id) \
             VALUES (?, ?, 'vor_ort', ?, ?)",
        "INSERT INTO person_verlaufsnotiz (einsatz_id, person_id, text, erfasst_von, \
                client_id) VALUES (?, ?, 'stabil', ?, ?)",
    ];
    for (tabelle, sql) in ["person_sichtung", "person_verbleib", "person_verlaufsnotiz"]
        .into_iter()
        .zip(einfuegen)
    {
        let schreibe = |einsatz: i64, person: i64, client_id: Option<&'static str>| {
            let pool = pool.clone();
            async move {
                sqlx::query(sql)
                    .bind(einsatz)
                    .bind(person)
                    .bind(b)
                    .bind(client_id)
                    .execute(&pool)
                    .await
            }
        };
        schreibe(e, personen[0], Some("k1")).await.unwrap();
        assert!(
            schreibe(e, personen[0], Some("k1")).await.is_err(),
            "{tabelle}: derselbe Schlüssel im selben Einsatz"
        );
        schreibe(e2, personen[1], Some("k1"))
            .await
            .unwrap_or_else(|f| panic!("{tabelle}: anderer Einsatz: {f}"));
        schreibe(e, personen[0], None).await.unwrap();
        schreibe(e, personen[0], None)
            .await
            .unwrap_or_else(|f| panic!("{tabelle}: ohne Schlüssel beliebig oft: {f}"));
        let ankunft: Vec<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT eingegangen_at FROM {tabelle}"
        )))
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(
            ankunft.iter().all(Option::is_none),
            "{tabelle}: ohne Vorgabewert bleibt die Ankunft leer, der INSERT setzt sie"
        );
    }
}

// --- LLH-1326: PAT-Nummer und Kontamination an der Person (0218) ---

/// `pat_nummer` und `kontamination` sind nullable (NULL = keine Angabe, nicht „nein“), die
/// PAT-Nummer ist nicht eindeutig, die Kontamination nur 0 oder 1.
#[tokio::test]
async fn migration_0218_pat_nummer_und_kontamination() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 218).await;
    let (e, b) = bild_grundlage(&pool).await;
    let person = |nr: i64, pat: Option<&'static str>, kont: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, \
                        geaendert_von, pat_nummer, kontamination) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(e)
            .bind(nr)
            .bind(b)
            .bind(b)
            .bind(pat)
            .bind(kont)
            .execute(&pool)
            .await
        }
    };
    person(1, None, None).await.expect("ohne Angabe");
    person(2, Some("A-4711"), Some(1)).await.unwrap();
    person(3, Some("A-4711"), Some(0))
        .await
        .expect("dieselbe PAT-Nummer zweimal (Tippfehler im Feld)");
    assert!(person(4, None, Some(2)).await.is_err(), "nur 0 oder 1");
}

// --- LLH-1325: Transport als Verlauf mit Cache an der Person (0219) ---

/// `person_transport` nimmt einen vollen Stand je Zeile (jedes Feld einzeln leer, drei leere
/// heben auf), nur Katalogwerte, und ist je Einsatz über `client_id` eindeutig. Der Cache an
/// `einsatz_person` trägt dieselben Kataloge.
#[tokio::test]
async fn migration_0219_person_transport() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 219).await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let stand = |prio: Option<&'static str>,
                 art: Option<&'static str>,
                 fach: Option<&'static str>,
                 client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO person_transport (einsatz_id, person_id, prioritaet, art, \
                        fachrichtung, zeitpunkt_at, erfasst_at, erfasst_von, client_id) \
                     VALUES (?, ?, ?, ?, ?, '2026-10-18 10:00:00', '2026-10-18 10:00:05', ?, ?)",
            )
            .bind(e)
            .bind(p)
            .bind(prio)
            .bind(art)
            .bind(fach)
            .bind(b)
            .bind(client_id)
            .execute(&pool)
            .await
        }
    };
    stand(
        Some("dringlich"),
        Some("liegend"),
        Some("unfallchirurgie"),
        Some("t1"),
    )
    .await
    .unwrap();
    stand(None, None, None, None)
        .await
        .expect("drei leere heben auf");
    stand(Some("sofort"), None, Some("psychiatrie"), None)
        .await
        .expect("jedes Feld einzeln leer");
    assert!(
        stand(Some("dringlich"), None, None, Some("t1"))
            .await
            .is_err(),
        "derselbe Schlüssel im selben Einsatz"
    );
    assert!(stand(Some("eilig"), None, None, None).await.is_err());
    assert!(stand(None, Some("fliegend"), None, None).await.is_err());
    assert!(stand(None, None, Some("zahn"), None).await.is_err());

    let cache = |prio: &'static str, art: &'static str, fach: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "UPDATE einsatz_person SET transport_prioritaet = ?, transport_art = ?, \
                        transport_fachrichtung = ?, transport_at = '2026-10-18 10:00:00' \
                     WHERE id = ?",
            )
            .bind(prio)
            .bind(art)
            .bind(fach)
            .bind(p)
            .execute(&pool)
            .await
        }
    };
    cache("normal", "mit_notarzt", "geburtshilfe")
        .await
        .unwrap();
    assert!(cache("eilig", "sitzend", "kinder").await.is_err());
    assert!(cache("normal", "fliegend", "kinder").await.is_err());
    assert!(cache("normal", "sitzend", "zahn").await.is_err());
}

// --- LLH-1324: Maßnahmen am Patienten (0220) ---

/// `person_massnahme`: nur Katalogwerte, Durchführung und Ankunft Pflicht, Aufheben als
/// Spalten an der Zeile (leer = gilt), `client_id` je Einsatz eindeutig.
#[tokio::test]
async fn migration_0220_person_massnahme() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 220).await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let massnahme = |art: &'static str, client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO person_massnahme (einsatz_id, person_id, art, zeitpunkt_at, \
                        erfasst_at, erfasst_von, client_id) \
                     VALUES (?, ?, ?, '2026-10-18 14:05:00', '2026-10-18 14:06:00', ?, ?) \
                     RETURNING id",
            )
            .bind(e)
            .bind(p)
            .bind(art)
            .bind(b)
            .bind(client_id)
            .fetch_one(&pool)
            .await
            .map(|r| sqlx::Row::get::<i64, _>(&r, 0))
        }
    };
    for art in [
        "blutstillung",
        "zugang",
        "infusion",
        "sauerstoff",
        "atemweg",
        "analgesie",
        "immobilisation",
        "waermeerhalt",
        "dekontamination",
    ] {
        massnahme(art, None)
            .await
            .unwrap_or_else(|f| panic!("{art}: {f}"));
    }
    assert!(
        massnahme("tourniquet", None).await.is_err(),
        "nur der Katalog"
    );
    let m = massnahme("infusion", Some("m1")).await.unwrap();
    assert!(
        massnahme("infusion", Some("m1")).await.is_err(),
        "derselbe Schlüssel im selben Einsatz"
    );
    let (at, von): (Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT aufgehoben_at, aufgehoben_von_id FROM person_massnahme WHERE id = ?",
    )
    .bind(m)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((at, von), (None, None), "eine neue Maßnahme gilt");
    sqlx::query(
        "UPDATE person_massnahme SET aufgehoben_at = '2026-10-18 14:10:00', \
                aufgehoben_von_id = ? WHERE id = ?",
    )
    .bind(b)
    .bind(m)
    .execute(&pool)
    .await
    .unwrap();
}

// --- LLH-1113: Verletzungen am Körperschema (0221) ---

/// `person_verletzung`: Ansicht, Region, Art und Schwere nur aus dem Katalog, Lage je 0..1 und
/// nur als Paar, Aufheben als Spalten an der Zeile, `client_id` je Einsatz eindeutig.
#[tokio::test]
async fn migration_0221_person_verletzung() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 221).await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    #[allow(clippy::type_complexity)]
    let verletzung = |ansicht: &'static str,
                      region: &'static str,
                      art: &'static str,
                      schwere: Option<&'static str>,
                      lage: (Option<f64>, Option<f64>),
                      client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO person_verletzung (einsatz_id, person_id, ansicht, region, art, \
                        schwere, x, y, notiz, zeitpunkt_at, erfasst_at, erfasst_von, client_id) \
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'offen', '2026-10-18 10:00:00', \
                        '2026-10-18 10:00:05', ?, ?)",
            )
            .bind(e)
            .bind(p)
            .bind(ansicht)
            .bind(region)
            .bind(art)
            .bind(schwere)
            .bind(lage.0)
            .bind(lage.1)
            .bind(b)
            .bind(client_id)
            .execute(&pool)
            .await
        }
    };
    let ohne = (None, None);
    for region in [
        "kopf",
        "gesicht",
        "hals",
        "thorax",
        "abdomen",
        "becken",
        "ruecken",
        "wirbelsaeule",
        "gesaess",
        "oberarm_l",
        "oberarm_r",
        "unterarm_l",
        "unterarm_r",
        "hand_l",
        "hand_r",
        "oberschenkel_l",
        "oberschenkel_r",
        "unterschenkel_l",
        "unterschenkel_r",
        "fuss_l",
        "fuss_r",
    ] {
        let ansicht = if ["ruecken", "wirbelsaeule", "gesaess"].contains(&region) {
            "hinten"
        } else {
            "vorn"
        };
        verletzung(ansicht, region, "schmerz", None, ohne, None)
            .await
            .unwrap_or_else(|f| panic!("{region}: {f}"));
    }
    for art in [
        "wunde_blutung",
        "fraktur_verdacht",
        "verbrennung",
        "prellung_schwellung",
        "amputation",
        "schmerz",
        "sonstige",
    ] {
        verletzung(
            "hinten",
            "kopf",
            art,
            Some("schwer"),
            (Some(0.0), Some(1.0)),
            None,
        )
        .await
        .unwrap_or_else(|f| panic!("{art}: {f}"));
    }
    verletzung(
        "vorn",
        "kopf",
        "schmerz",
        Some("leicht"),
        (Some(0.5), Some(0.2)),
        Some("v1"),
    )
    .await
    .unwrap();
    for (fall, ergebnis) in [
        (
            "Schlüssel doppelt",
            verletzung("vorn", "kopf", "schmerz", None, ohne, Some("v1")).await,
        ),
        (
            "Rücken vorn",
            verletzung("vorn", "ruecken", "schmerz", None, ohne, None).await,
        ),
        (
            "Thorax hinten",
            verletzung("hinten", "thorax", "schmerz", None, ohne, None).await,
        ),
        (
            "Ansicht",
            verletzung("seite", "kopf", "schmerz", None, ohne, None).await,
        ),
        (
            "Region",
            verletzung("vorn", "schulter_l", "schmerz", None, ohne, None).await,
        ),
        (
            "Art",
            verletzung("vorn", "kopf", "biss", None, ohne, None).await,
        ),
        (
            "Schwere",
            verletzung("vorn", "kopf", "schmerz", Some("kritisch"), ohne, None).await,
        ),
        (
            "x > 1",
            verletzung(
                "vorn",
                "kopf",
                "schmerz",
                None,
                (Some(1.1), Some(0.5)),
                None,
            )
            .await,
        ),
        (
            "y < 0",
            verletzung(
                "vorn",
                "kopf",
                "schmerz",
                None,
                (Some(0.1), Some(-0.1)),
                None,
            )
            .await,
        ),
        (
            "nur x",
            verletzung("vorn", "kopf", "schmerz", None, (Some(0.1), None), None).await,
        ),
    ] {
        assert!(ergebnis.is_err(), "{fall}");
    }
}

/// LLH-1123: `antreff_lat`/`antreff_lon` am Tier. Eine Bestandszeile von vorher behält jeden
/// Wert, die Koordinate ist leer; beide Spalten existieren als REAL.
#[tokio::test]
async fn migration_0227_tier_antreff_koordinate() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 226).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_tier \
                (id, einsatz_id, registrier_nr, status, spezies, rufname, antreff_ort, notiz, \
                 erfasst_at, erfasst_von, geaendert_at, geaendert_von) \
             VALUES (7, ?, 1, 'vermisst', 'grosstier', 'Fritz', 'Weide am Deich', 'x', \
                     '2026-10-01 08:00:00', ?, '2026-10-01 09:00:00', ?)",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    type Zeile = (
        i64,
        i64,
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
        String,
    );
    let lies = |pool: SqlitePool| async move {
        sqlx::query_as::<_, Zeile>(
            "SELECT id, einsatz_id, registrier_nr, status, spezies, rufname, antreff_ort, \
                        notiz, erfasst_at, geaendert_at \
                 FROM einsatz_tier ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = lies(pool.clone()).await;

    migriere_bis(&pool, 227).await;

    assert_eq!(lies(pool.clone()).await, vorher, "Bestand unverändert");
    let koordinate: (Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT antreff_lat, antreff_lon FROM einsatz_tier WHERE id = 7")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(koordinate, (None, None));
    let spalten: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, type FROM pragma_table_info('einsatz_tier') \
             WHERE name IN ('antreff_lat', 'antreff_lon') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        [
            ("antreff_lat".to_string(), "REAL".to_string()),
            ("antreff_lon".to_string(), "REAL".to_string())
        ]
    );
}

// --- LLH-1043: Kreisangaben an der Zone (0232) ---

/// `lage_zone` bekommt drei nullable Kreisspalten; Bestandszeilen bleiben unverändert und
/// lesen sich als freie Fläche (alle drei NULL).
#[tokio::test]
async fn migration_0232_lage_zone_kreis_haengt_drei_nullable_spalten_an() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 231).await;
    let (e, b) = bild_grundlage(&pool).await;
    let poly =
        r#"{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}"#;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO lage_zone (einsatz_id, typ, geometrie_typ, geometrie, erstellt_von) \
             VALUES (?, 'absperrbereich', 'Polygon', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(poly)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, 232).await;

    let spalten: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT name, type, \"notnull\" FROM pragma_table_info('lage_zone') \
             WHERE name LIKE 'kreis_%' ORDER BY cid",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        vec![
            ("kreis_mitte_lat".to_string(), "REAL".to_string(), 0),
            ("kreis_mitte_lon".to_string(), "REAL".to_string(), 0),
            ("kreis_radius_m".to_string(), "REAL".to_string(), 0),
        ]
    );
    let (lat, lon, r, geo): (Option<f64>, Option<f64>, Option<f64>, String) = sqlx::query_as(
        "SELECT kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, geometrie \
             FROM lage_zone WHERE id = ?",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((lat, lon, r), (None, None, None), "Bestand ist kein Kreis");
    assert_eq!(geo, poly, "Geometrie bleibt");
}

// --- LLH-1031: Lagemeldungen werden Spalten der Meldung (0233) ---

/// Je Meldung der Stand der Lage-Sicht nach 0233: (id, lagerelevant, lage_text, lat, lon,
/// übergeben_at, übergeben_von, gesehen_at, gesehen_von).
type LageStand = (
    i64,
    bool,
    Option<String>,
    Option<f64>,
    Option<f64>,
    Option<String>,
    Option<i64>,
    Option<String>,
    Option<i64>,
);

/// Vorher übergebene Lagemeldungen bleiben je Zeile unverändert (Text, Ort, Übergabe,
/// Kenntnisnahme); dazu kommen genau die nie übergebenen Meldungen der Art „Lagemeldung“, als
/// gesehen. Ein Flag ohne Lageobjekt fällt, `lage_meldung` ist weg (LLH-1027 D5).
#[tokio::test]
async fn migration_0233_haengt_lagemeldungen_an_die_meldung_und_loest_lage_meldung_auf() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 232).await;
    let (e, b) = bild_grundlage(&pool).await;
    let b2: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'S2', 's2', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let meldung = |nr: i64, art: &'static str, inhalt: &'static str, flag: bool| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                        meldungsart, lagerelevant, ereigniszeit, eingang_at, erfasst_von_id) \
                     VALUES (?, ?, 'Florian 1', 'funk', ?, ?, ?, '2026-06-12 09:00:00', \
                             '2026-06-12 09:01:00', ?) RETURNING id",
            )
            .bind(e)
            .bind(nr)
            .bind(inhalt)
            .bind(art)
            .bind(flag)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    // Übergeben mit gleichem Text, gesehen, verortet.
    let gesehen = meldung(1, "rueckmeldung", "Brücke gesperrt", true).await;
    // Übergeben mit eigenem Lage-Text, neu, ohne Ort.
    let eigen = meldung(2, "sonstige", "Pegel 3,20 m", true).await;
    // Art Lagemeldung, übergeben: bleibt, wie sie war (neu).
    let lm_uebergeben = meldung(3, "lagemeldung", "Lage ruhig", true).await;
    // Art Lagemeldung, nie übergeben: kommt dazu, als gesehen.
    let lm_nie = meldung(4, "lagemeldung", "Lage unverändert", false).await;
    // Andere Art, nie übergeben: bleibt draußen.
    let anders = meldung(5, "anfrage", "Wo ist ELW 2?", false).await;
    // Flag ohne Lageobjekt (nur per Handeingriff möglich): fällt.
    let verwaist = meldung(6, "sonstige", "verwaist", true).await;

    for (mid, text, lat, lon, von, at, g_at, g_von) in [
        (
            gesehen,
            "Brücke gesperrt",
            Some(51.4),
            Some(10.4),
            b2,
            "2026-06-12 09:05:00",
            Some("2026-06-12 09:07:00"),
            Some(b),
        ),
        (
            eigen,
            "Pegel steigt",
            None,
            None,
            b,
            "2026-06-12 09:06:00",
            None,
            None,
        ),
        (
            lm_uebergeben,
            "Lage ruhig",
            None,
            None,
            b2,
            "2026-06-12 09:08:00",
            None,
            None,
        ),
    ] {
        sqlx::query(
            "INSERT INTO lage_meldung (einsatz_id, meldung_id, text, lat, lon, \
                    erstellt_von_id, erstellt_at, gesehen_at, gesehen_von_id) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(e)
        .bind(mid)
        .bind(text)
        .bind(lat)
        .bind(lon)
        .bind(von)
        .bind(at)
        .bind(g_at)
        .bind(g_von)
        .execute(&pool)
        .await
        .unwrap();
    }

    migriere_bis(&pool, 233).await;

    let stand: Vec<LageStand> = sqlx::query_as(
        "SELECT id, lagerelevant, lage_text, lat, lon, lage_uebergeben_at, \
                    lage_uebergeben_von_id, lage_gesehen_at, lage_gesehen_von_id \
             FROM meldung ORDER BY lfd_nr",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let s = |t: &str| Some(t.to_string());
    assert_eq!(
        stand,
        vec![
            (
                gesehen,
                true,
                None,
                Some(51.4),
                Some(10.4),
                s("2026-06-12 09:05:00"),
                Some(b2),
                s("2026-06-12 09:07:00"),
                Some(b),
            ),
            (
                eigen,
                true,
                s("Pegel steigt"),
                None,
                None,
                s("2026-06-12 09:06:00"),
                Some(b),
                None,
                None,
            ),
            (
                lm_uebergeben,
                true,
                None,
                None,
                None,
                s("2026-06-12 09:08:00"),
                Some(b2),
                None,
                None,
            ),
            (
                lm_nie,
                true,
                None,
                None,
                None,
                s("2026-06-12 09:01:00"),
                Some(b),
                s("2026-06-12 09:01:00"),
                None,
            ),
            (anders, false, None, None, None, None, None, None, None),
            (verwaist, false, None, None, None, None, None, None, None),
        ],
        "gleicher Text heißt NULL (der Wortlaut gilt); nachgezogene Lagemeldung gilt als gesehen"
    );

    let tabelle: Option<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'lage_meldung'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert_eq!(tabelle, None, "kein Altbestand");
    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_meldung_lage'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert!(
        index.is_some_and(|sql| sql.contains("einsatz_id, lagerelevant")),
        "Index der Lage-Sicht"
    );
}

// --- LLH-1089: Ziel und Bedarfszeit an der Nachforderung (0235) ---

/// Neubau ohne `NOT NULL` an `bezeichnung` (design.md D7): der Bestand bleibt mit seiner id,
/// alle drei Kinder (ETB, Material, Verpflegungsausgabe) bleiben verbunden, die Kaskade des
/// DROP läuft nicht, und die Fremdschlüssel sind danach wieder an.
#[tokio::test]
async fn migration_0235_baut_nachforderung_um_und_erhaelt_bestand_und_kinder() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 232).await;
    let (e, b) = bild_grundlage(&pool).await;
    let stelle: i64 = sqlx::query_scalar(
        "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, 'Turnhalle Ost', 'notunterkunft', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let n: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, bezeichnung, anzahl, adressat_kategorie, \
                adressat_bezeichnung, begruendung, prioritaet, status, zugesagt_at, \
                angefordert_at, erstellt_von_id, erstellt_at, betreuungsstelle_id) \
             VALUES (?, 'RTW', 'Transport aus der UHS', 2, 'leitstelle', 'ILS Nord', 'Lage', \
                'sofort', 'zugesagt', '2026-10-21 08:05:00', '2026-10-21 08:00:00', ?, \
                '2026-10-21 08:00:01', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(stelle)
    .fetch_one(&pool)
    .await
    .unwrap();
    let etb: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit, \
                nachforderung_id) \
             VALUES (?, 1, 'meldung', 'Nachforderung: 2× RTW', ?, '2026-10-21 08:00:00', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(n)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE nachforderung SET etb_nachforderung_id = ? WHERE id = ?")
        .bind(etb)
        .bind(n)
        .execute(&pool)
        .await
        .unwrap();
    let posten: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_material (einsatz_id, snap_bezeichnung, art, nachforderung_id) \
             VALUES (?, 'Trage', 'geraet', ?) RETURNING id",
    )
    .bind(e)
    .bind(n)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (_zf, ausgabe) = verpflegung_bestand(&pool, e, b).await;
    sqlx::query("UPDATE verpflegung_ausgabe SET nachforderung_id = ? WHERE id = ?")
        .bind(n)
        .bind(ausgabe)
        .execute(&pool)
        .await
        .unwrap();
    type Zeile = (
        i64,
        String,
        Option<String>,
        Option<i64>,
        String,
        Option<String>,
        String,
        Option<String>,
        String,
        Option<i64>,
        String,
        Option<i64>,
    );
    // Zwölf Spalten, mehr trägt ein Tupel für `assert_eq!` nicht; die übrigen kopiert dieselbe
    // Spaltenliste des INSERT … SELECT.
    const BESTAND: &str = "SELECT id, art, bezeichnung, anzahl, adressat_kategorie, \
            adressat_bezeichnung, status, zugesagt_at, angefordert_at, \
            etb_nachforderung_id, erstellt_at, betreuungsstelle_id FROM nachforderung ORDER BY id";
    let vorher: Vec<Zeile> = sqlx::query_as(BESTAND).fetch_all(&pool).await.unwrap();

    migriere_bis(&pool, 235).await;

    let nachher: Vec<Zeile> = sqlx::query_as(BESTAND).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "Bestand 1:1 mit id");
    let neu: (Option<i64>, Option<i64>, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT ziel_br_id, ziel_abschnitt_id, ziel_text, benoetigt_bis FROM nachforderung \
             WHERE id = ?",
    )
    .bind(n)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(neu, (None, None, None, None), "der Bestand hat kein Ziel");
    for (tabelle, id) in [
        ("etb_eintrag", etb),
        ("einsatz_material", posten),
        ("verpflegung_ausgabe", ausgabe),
    ] {
        let bezug: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT nachforderung_id FROM {tabelle} WHERE id = ?"
        )))
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            bezug,
            Some(n),
            "{tabelle}: das DROP hat die Kaskade nicht ausgelöst"
        );
    }
    let verletzt: Vec<(String, i64, String, i64)> = sqlx::query_as("PRAGMA foreign_key_check")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty(), "{verletzt:?}");
    let fk: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 1, "Fremdschlüssel wieder an");
    let mut indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'nachforderung' \
             AND sql IS NOT NULL ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    indizes.sort();
    assert_eq!(
        indizes,
        [
            "idx_nachforderung_betreuungsstelle",
            "idx_nachforderung_einsatz",
            "idx_nachforderung_ziel_abschnitt",
            "idx_nachforderung_ziel_br",
        ]
    );
    let tabellen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'nachforderung_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(tabellen, 0);
}

/// Nach 0235: ohne Bezeichnung gültig, höchstens ein Ziel (CHECK), und das Löschen eines
/// Raums oder Abschnitts löst den Bezug, statt aufgehalten zu werden.
#[tokio::test]
async fn migration_0235_ziel_regeln() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 235).await;
    let (e, b) = bild_grundlage(&pool).await;
    let br: i64 = sqlx::query_scalar(
        "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'BR Nord', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'EA Deich') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let anlegen = |br: Option<i64>, abschnitt: Option<i64>, text: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO nachforderung (einsatz_id, art, adressat_kategorie, \
                        angefordert_at, erstellt_von_id, ziel_br_id, ziel_abschnitt_id, \
                        ziel_text, benoetigt_bis) \
                     VALUES (?, 'RTW', 'leitstelle', '2026-10-21 08:00:00', ?, ?, ?, ?, \
                        '2026-10-21 09:30:00') RETURNING id",
            )
            .bind(e)
            .bind(b)
            .bind(br)
            .bind(abschnitt)
            .bind(text)
            .fetch_one(&pool)
            .await
        }
    };
    let zum_br = anlegen(Some(br), None, None)
        .await
        .expect("ohne Bezeichnung, mit Ziel BR");
    let zum_abschnitt = anlegen(None, Some(abschnitt), None).await.unwrap();
    anlegen(None, None, Some("Lotsenpunkt Feuerwache"))
        .await
        .expect("Freitext-Ziel");
    anlegen(None, None, None).await.expect("ohne Ziel");
    let fehler = anlegen(Some(br), None, Some("Zufahrt Süd"))
        .await
        .expect_err("zwei Ziele");
    assert!(fehler.to_string().contains("CHECK"), "{fehler}");
    anlegen(Some(br), Some(abschnitt), None)
        .await
        .expect_err("Raum und Abschnitt");

    sqlx::query("DELETE FROM bereitstellungsraum WHERE id = ?")
        .bind(br)
        .execute(&pool)
        .await
        .expect("der Bezug hält das Löschen des Raums nicht auf");
    sqlx::query("DELETE FROM einsatzabschnitt WHERE id = ?")
        .bind(abschnitt)
        .execute(&pool)
        .await
        .expect("der Bezug hält das Auflösen des Abschnitts nicht auf");
    let ziele: Vec<(Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT ziel_br_id, ziel_abschnitt_id FROM nachforderung WHERE id IN (?, ?) \
             ORDER BY id",
    )
    .bind(zum_br)
    .bind(zum_abschnitt)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        ziele,
        vec![(None, None), (None, None)],
        "ON DELETE SET NULL"
    );
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt die Nachforderungen mit");
}

// --- LLH-1097: Zusage, Teilzusage und Zurückziehen an der Nachforderung (0237) ---

/// Nur ADD COLUMN (design.md D12): der Bestand bleibt mit leeren Zusage-Spalten, eine
/// Restposition verweist auf ihre zugesagte, `zurueckgezogen` braucht keinen CHECK, und das
/// Löschen des Einsatzes nimmt beide mit, ohne am Selbstbezug hängenzubleiben.
#[tokio::test]
async fn migration_0237_zusage_spalten_teilung_und_status() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 235).await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, anzahl, adressat_kategorie, \
                angefordert_at, erstellt_von_id) \
             VALUES (?, 'RTW', 2, 'leitstelle', '2026-10-22 08:00:00', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, 237).await;

    let leer: (
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT zusage_rufnamen, eintreffen_erwartet_at, anzahl_angefordert, \
                    teilung_aus_id, zurueckgezogen_at FROM nachforderung WHERE id = ?",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(leer, (None, None, None, None, None), "Bestand ohne Zusage");

    sqlx::query(
        "UPDATE nachforderung SET status = 'zugesagt', anzahl = 1, anzahl_angefordert = 2, \
                zusage_rufnamen = '[\"83-1\"]', eintreffen_erwartet_at = '2026-10-22 13:30:00' \
             WHERE id = ?",
    )
    .bind(alt)
    .execute(&pool)
    .await
    .unwrap();
    let rest: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, anzahl, adressat_kategorie, \
                angefordert_at, erstellt_von_id, teilung_aus_id) \
             VALUES (?, 'RTW', 1, 'leitstelle', '2026-10-22 08:00:00', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
            "UPDATE nachforderung SET status = 'zurueckgezogen', \
                zurueckgezogen_at = '2026-10-22 09:00:00', zurueckgezogen_grund = 'nicht mehr nötig' \
             WHERE id = ?",
        )
        .bind(rest)
        .execute(&pool)
        .await
        .expect("status ohne CHECK nimmt den neuen Wert");
    let verweis: Option<i64> =
        sqlx::query_scalar("SELECT teilung_aus_id FROM nachforderung WHERE id = ?")
            .bind(rest)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(verweis, Some(alt));
    sqlx::query(
        "INSERT INTO nachforderung (einsatz_id, art, adressat_kategorie, angefordert_at, \
                erstellt_von_id, teilung_aus_id) \
             VALUES (?, 'RTW', 'leitstelle', '2026-10-22 08:00:00', ?, 999999)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .expect_err("teilung_aus_id ist ein Fremdschlüssel");

    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_nachforderung_teilung'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert!(
        index.is_some_and(|i| i.contains("WHERE teilung_aus_id IS NOT NULL")),
        "Teilindex"
    );
    let verletzt: Vec<(String,)> = sqlx::query_as("PRAGMA foreign_key_check(nachforderung)")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty());

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt zugesagte und Rest mit");
    let uebrig: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM nachforderung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(uebrig, 0);
}

/// LLH-1114, design.md D2: `ort_lat`/`ort_lon` am Auftrag. Ein Auftrag von vorher behält jeden
/// Wert und bleibt unverortet; beide Spalten sind `REAL`, nullable, ohne CHECK (das Paar und die
/// Bindung an `ort` sichert die App). Die Nummer liegt über 0241 (PR #936, Sofortalarm).
#[tokio::test]
async fn migration_0242_auftrag_ziel_koordinate() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 241).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO auftrag (id, einsatz_id, auftrag_text, ort, erteilt_at, erstellt_von_id) \
             VALUES (5, ?, 'Sandsäcke', 'Deich Nord', '2026-10-22 10:00:00', ?)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, 242).await;

    let zeile: (String, Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT ort, ort_lat, ort_lon FROM auftrag WHERE id = 5")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(zeile, ("Deich Nord".to_string(), None, None));
    let spalten: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT name, type, \"notnull\" FROM pragma_table_info('auftrag') \
             WHERE name IN ('ort_lat', 'ort_lon') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        [
            ("ort_lat".to_string(), "REAL".to_string(), 0),
            ("ort_lon".to_string(), "REAL".to_string(), 0)
        ]
    );
}

/// LLH-1383 D7: die Einheit trägt ihre Nachforderung als Fremdschlüssel; der Bestand bleibt
/// ohne Verweis, das Löschen der Nachforderung leert ihn, und das Löschen des Einsatzes nimmt
/// beides mit.
#[tokio::test]
async fn migration_0239_einheit_verweist_auf_nachforderung() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 237).await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '83-1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, 239).await;

    let leer: Option<i64> =
        sqlx::query_scalar("SELECT nachforderung_id FROM einsatz_einheit WHERE id = ?")
            .bind(alt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(leer, None, "Bestand ohne Herkunft");

    let n: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, anzahl, adressat_kategorie, \
                angefordert_at, erstellt_von_id, status) \
             VALUES (?, 'RTW', 2, 'leitstelle', '2026-10-22 08:00:00', ?, 'eingetroffen') \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name, nachforderung_id) \
             VALUES (?, '83-2', ?) RETURNING id",
    )
    .bind(e)
    .bind(n)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_einheit (einsatz_id, name, nachforderung_id) VALUES (?, 'x', 999999)",
    )
    .bind(e)
    .execute(&pool)
    .await
    .expect_err("nachforderung_id ist ein Fremdschlüssel");

    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
               AND name = 'idx_einsatz_einheit_nachforderung'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert!(
        index.is_some_and(|i| i.contains("WHERE nachforderung_id IS NOT NULL")),
        "Teilindex"
    );
    let verletzt: Vec<(String,)> = sqlx::query_as("PRAGMA foreign_key_check(einsatz_einheit)")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty());

    sqlx::query("DELETE FROM nachforderung WHERE id = ?")
        .bind(n)
        .execute(&pool)
        .await
        .expect("der Verweis hält das Löschen nicht auf");
    let geleert: Option<i64> =
        sqlx::query_scalar("SELECT nachforderung_id FROM einsatz_einheit WHERE id = ?")
            .bind(neu)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(geleert, None, "ON DELETE SET NULL");

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt die Einheiten mit");
}

/// LLH-1121, design.md D7: `sammelstelle_lat`/`sammelstelle_lon` am Evakuierungsbezirk. Ein
/// Bezirk von vorher behält jeden Wert und bleibt unverortet; beide Spalten sind `REAL` und
/// nullable, ohne CHECK (das Paar sichert die App wie bei 0034/0118).
#[tokio::test]
async fn migration_0240_sammelstelle_koordinate() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 239).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO evakuierungsbezirk \
                (id, einsatz_id, bezeichnung, plan_personen, plan_erhebung, raeumung, \
                 sammelstelle, notiz, angelegt_von_id) \
             VALUES (3, ?, 'Uferstraße 12–40', 640, 'geschaetzt', 'laeuft', 'Kirchplatz', \
                     'Zufahrt Nord', ?)",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    type Zeile = (
        i64,
        String,
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
    );
    let lies = |pool: SqlitePool| async move {
        sqlx::query_as::<_, Zeile>(
            "SELECT id, bezeichnung, plan_personen, plan_erhebung, raeumung, sammelstelle, \
                        notiz FROM evakuierungsbezirk ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = lies(pool.clone()).await;

    migriere_bis(&pool, 240).await;

    assert_eq!(lies(pool.clone()).await, vorher, "Bestand unverändert");
    let koordinate: (Option<f64>, Option<f64>) = sqlx::query_as(
        "SELECT sammelstelle_lat, sammelstelle_lon FROM evakuierungsbezirk WHERE id = 3",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(koordinate, (None, None), "der Bestand ist nicht verortet");
    let spalten: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT name, type, \"notnull\" FROM pragma_table_info('evakuierungsbezirk') \
             WHERE name IN ('sammelstelle_lat', 'sammelstelle_lon') ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spalten,
        [
            ("sammelstelle_lat".to_string(), "REAL".to_string(), 0),
            ("sammelstelle_lon".to_string(), "REAL".to_string(), 0)
        ]
    );
    sqlx::query(
        "UPDATE evakuierungsbezirk SET sammelstelle_lat = 52.1, sammelstelle_lon = 9.35 \
             WHERE id = 3",
    )
    .execute(&pool)
    .await
    .expect("ein Paar lässt sich speichern");
}

/// LLH-1388 D2: Bestand ohne Herkunft der Wirkung (0/NULL), der Schalter nimmt nur 0 und 1, die
/// Belegung ist ein Fremdschlüssel, und das Löschen des Einsatzes nimmt alles mit.
#[tokio::test]
async fn migration_0246_einheit_haelt_die_wirkung_der_uebernahme() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 239).await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '83-1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, 246).await;

    let (angelegt, belegung): (i64, Option<i64>) = sqlx::query_as(
        "SELECT nachforderung_angelegt, nachforderung_belegung_id FROM einsatz_einheit \
             WHERE id = ?",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (angelegt, belegung),
        (0, None),
        "Bestand: verknüpft, ohne Buchung"
    );

    sqlx::query("UPDATE einsatz_einheit SET nachforderung_angelegt = 2 WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .expect_err("nur 0 oder 1");
    sqlx::query("UPDATE einsatz_einheit SET nachforderung_belegung_id = 999999 WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .expect_err("nachforderung_belegung_id ist ein Fremdschlüssel");

    let br: i64 = sqlx::query_scalar(
        "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'Nord', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let eintritt: i64 = sqlx::query_scalar(
        "INSERT INTO br_belegung (einsatz_id, br_id, objekt_typ, objekt_id, art, erfasst_von) \
             VALUES (?, ?, 'einheit', ?, 'eintritt', ?) RETURNING id",
    )
    .bind(e)
    .bind(br)
    .bind(alt)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE einsatz_einheit SET nachforderung_angelegt = 1, nachforderung_belegung_id = ? \
             WHERE id = ?",
    )
    .bind(eintritt)
    .bind(alt)
    .execute(&pool)
    .await
    .unwrap();
    let verletzt: Vec<(String,)> = sqlx::query_as("PRAGMA foreign_key_check(einsatz_einheit)")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty());

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("das Löschen des Einsatzes nimmt Einheit und Belegung mit");
}

/// LLH-1143 (design.md D2): `benachrichtigung` bekommt die Stufe `still`. Zeilen samt ids,
/// Spalten, Schlüssel und Indizes bleiben; die DDL unterscheidet sich nur in der
/// `stufe`-Liste, die neue Stufe geht durch, eine unbekannte nicht, und die Kaskade hält.
#[tokio::test]
async fn migration_0249_baut_benachrichtigung_mit_der_stufe_still_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 248).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO benachrichtigung (id, einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                bezug_id, ausloeser_id, erstellt_at, quittiert_at) VALUES \
             (4, {e}, {b}, 'sofortmeldung', 'alarm', 'meldung', 7, NULL, \
              '2026-10-22 08:00:00', NULL), \
             (11, {e}, {b}, 'meldung', 'hinweis', 'meldung', 8, {b}, \
              '2026-10-22 08:05:00', '2026-10-22 08:06:00');"
    )))
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, art, stufe, bezug_typ, bezug_id, ausloeser_id, erstellt_at, \
                           quittiert_at FROM benachrichtigung ORDER BY id";
    type Zeile = (
        i64,
        String,
        String,
        String,
        i64,
        Option<i64>,
        String,
        Option<String>,
    );
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "benachrichtigung").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "benachrichtigung").await;
    let still = "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, \
                         bezug_typ, bezug_id, erstellt_at, quittiert_at) \
                     VALUES (?, ?, 'lagebericht', 'still', 'lagebericht', 3, 'x', 'x')";
    assert!(
        sqlx::query(still)
            .bind(e)
            .bind(b)
            .execute(&pool)
            .await
            .is_err(),
        "vor 0249 kennt der CHECK die Stufe still nicht"
    );

    migriere_bis(&pool, 249).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        nachher, vorher,
        "jede Zeile übersteht den Neubau mit ihrer id"
    );
    assert_eq!(schema_von(&pool, "benachrichtigung").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "benachrichtigung").await.replacen(
            "'hinweis', 'still')",
            "'hinweis')",
            1
        ),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im stufe-CHECK"
    );
    sqlx::query(still)
        .bind(e)
        .bind(b)
        .execute(&pool)
        .await
        .expect("die Stufe still geht durch");
    assert!(sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                bezug_id, erstellt_at) VALUES (?, ?, 'meldung', 'laut', 'meldung', 7, 'x')"
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .is_err());
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'benachrichtigung_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Zeilen fallen weiter mit dem Einsatz");
}

/// LLH-1421 (design.md D2): `benachrichtigung_vorgabe` entsteht leer, nimmt je Einsatz, Art
/// und Funktion eine Zeile mit der Stufe Eingang oder still, nie einen Alarm, und fällt mit dem
/// Einsatz; das Löschen des Kontos lässt die Zeile ohne Bearbeiter stehen.
#[tokio::test]
async fn migration_0258_legt_die_vorgabe_je_funktion_an() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 258;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    migriere_bis(&pool, VERSION).await;

    let leer: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung_vorgabe")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(leer, 0);
    let setzen = "INSERT INTO benachrichtigung_vorgabe \
                          (einsatz_id, art, funktion, stufe, geaendert_von) VALUES (?, ?, ?, ?, ?)";
    for (funktion, stufe) in [("s2", "still"), ("ohne", "hinweis")] {
        sqlx::query(setzen)
            .bind(e)
            .bind("auftrag_erteilt")
            .bind(funktion)
            .bind(stufe)
            .bind(b)
            .execute(&pool)
            .await
            .expect("Eingang und still gehen durch");
    }
    sqlx::query(setzen)
        .bind(e)
        .bind("auftrag_erteilt")
        .bind("s4")
        .bind("alarm")
        .bind(b)
        .execute(&pool)
        .await
        .expect_err("ein Alarm ist keine Stufe der Vorgabe");
    sqlx::query(setzen)
        .bind(e)
        .bind("auftrag_erteilt")
        .bind("s2")
        .bind("hinweis")
        .bind(b)
        .execute(&pool)
        .await
        .expect_err("je Einsatz, Art und Funktion eine Zeile");
    let gesetzt_am: String = sqlx::query_scalar(
        "SELECT geaendert_at FROM benachrichtigung_vorgabe WHERE funktion = 's2'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(!gesetzt_am.is_empty(), "geaendert_at hat eine Vorgabe");

    sqlx::query("DELETE FROM benutzer WHERE id = ?")
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    let ohne_bearbeiter: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM benachrichtigung_vorgabe WHERE geaendert_von IS NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(ohne_bearbeiter, 2);
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung_vorgabe")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Vorgabe fällt mit dem Einsatz");
}

/// LLH-1308 (Change `u124pu63-vollzug-verbleib`, design.md D4/D5): der Bestand trägt den
/// Verbleib `ruhe`, der Raum steht nur beim Verbleib `bereitstellungsraum`, und die Buchungen
/// eines Vollzugs fallen mit der Schicht und mit dem Einsatz.
#[tokio::test]
async fn migration_0261_verbleib_und_buchungen() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 261;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
                rhythmus_quelle, faellig_at, angelegt_von_id, status) \
             VALUES (?, ?, '2026-10-31 06:00:00', 720, 'einheit', '2026-10-31 18:00:00', ?, \
                'abgeloest') RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, VERSION).await;

    let bestand: (String, Option<i64>) =
        sqlx::query_as("SELECT verbleib, verbleib_br_id FROM einsatz_abloesung WHERE id = ?")
            .bind(schicht)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        bestand,
        ("ruhe".to_string(), None),
        "der Bestand bleibt in Ruhe"
    );

    let raum: i64 = sqlx::query_scalar(
        "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, \
                geaendert_von, status) VALUES (?, 'Schule', ?, ?, 'aktiv') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let setzen = "UPDATE einsatz_abloesung SET verbleib = ?, verbleib_br_id = ? WHERE id = ?";
    sqlx::query(setzen)
        .bind("ruhe")
        .bind(raum)
        .bind(schicht)
        .execute(&pool)
        .await
        .expect_err("ein Raum nur beim Verbleib im Bereitstellungsraum");
    sqlx::query(setzen)
        .bind("unterwegs")
        .bind(None::<i64>)
        .bind(schicht)
        .execute(&pool)
        .await
        .expect_err("nur die drei Werte");
    sqlx::query(setzen)
        .bind("bereitstellungsraum")
        .bind(raum)
        .bind(schicht)
        .execute(&pool)
        .await
        .expect("Verbleib im Raum");

    let belegung: i64 = sqlx::query_scalar(
        "INSERT INTO br_belegung (einsatz_id, br_id, objekt_typ, objekt_id, art, erfasst_von) \
             VALUES (?, ?, 'einheit', ?, 'eintritt', ?) RETURNING id",
    )
    .bind(e)
    .bind(raum)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let buchung = "INSERT INTO einsatz_abloesung_br_buchung (abloesung_id, belegung_id) \
                       VALUES (?, ?)";
    sqlx::query(buchung)
        .bind(schicht)
        .bind(belegung)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(buchung)
        .bind(schicht)
        .bind(belegung)
        .execute(&pool)
        .await
        .expect_err("je Schicht und Buchung eine Zeile");
    sqlx::query("DELETE FROM einsatz_abloesung WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_abloesung_br_buchung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Buchungen fallen mit der Schicht");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("der Einsatz fällt samt Raum und Belegung");
}

/// LLH-1312 (Change `lki8td7v-schicht-herkunft-ohne-schicht`, design.md D1): der Bestand
/// trägt `hand`, nur eine Folgeschicht, die nicht übernommen wurde, wird `vollzug`; die
/// Spalte nimmt nur die drei Werte.
#[tokio::test]
async fn migration_0262_beginn_quelle() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 262;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let mut einheiten = Vec::new();
    for name in ["Florian 1", "Florian 2", "Florian 3"] {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
        )
        .bind(e)
        .bind(name)
        .fetch_one(&pool)
        .await
        .unwrap();
        einheiten.push(id);
    }
    let schicht =
        |einheit: i64, status: &'static str, vorgaenger: Option<i64>, uebernommen: bool| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, \
                        rhythmus_minuten, rhythmus_quelle, faellig_at, angelegt_von_id, status, \
                        vorgaenger_id, uebernommen_bei_vollzug) \
                     VALUES (?, ?, '2026-11-01 06:00:00', 360, 'einheit', \
                        '2026-11-01 12:00:00', ?, ?, ?, ?) RETURNING id",
                )
                .bind(e)
                .bind(einheit)
                .bind(b)
                .bind(status)
                .bind(vorgaenger)
                .bind(uebernommen)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
    let erste = schicht(einheiten[0], "abgeloest", None, false).await;
    let folge = schicht(einheiten[1], "laufend", Some(erste), false).await;
    let uebernommen = schicht(einheiten[2], "laufend", Some(erste), true).await;
    migriere_bis(&pool, VERSION).await;

    let quelle = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, String>(
                "SELECT beginn_quelle FROM einsatz_abloesung WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(quelle(erste).await, "hand", "ohne Vorgänger: von Hand");
    assert_eq!(quelle(folge).await, "vollzug", "die Folgeschicht");
    assert_eq!(
        quelle(uebernommen).await,
        "hand",
        "eine übernommene Schicht lief schon vorher"
    );
    sqlx::query("UPDATE einsatz_abloesung SET beginn_quelle = 'automatisch' WHERE id = ?")
        .bind(erste)
        .execute(&pool)
        .await
        .expect_err("nur die drei Werte");
    sqlx::query("UPDATE einsatz_abloesung SET beginn_quelle = 'eintreffen' WHERE id = ?")
        .bind(erste)
        .execute(&pool)
        .await
        .expect("eintreffen");
}

/// LLH-1319 (Change `zjwlwwv7-besatzungswechsel-planen`, design.md D5): Planung des
/// Besatzungswechsels je Person einmal je Schicht, Sicherung der Ablöser-Planung, Ziel-Spalten
/// an der Besatzung (Bestand NULL); alles fällt mit der Schicht, Ziele werden beim Löschen leer.
#[tokio::test]
async fn migration_0264_besatzung_planung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 264;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit = |name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let florian = einheit("Florian 1").await;
    let gruppe = einheit("Gruppe 1").await;
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Neu') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
                rhythmus_quelle, faellig_at, angelegt_von_id, art, status) \
             VALUES (?, ?, '2026-11-01 06:00:00', 720, 'einheit', '2026-11-01 18:00:00', ?, \
                'besatzung', 'abgeloest') RETURNING id",
    )
    .bind(e)
    .bind(florian)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_abloesung_besatzung (abloesung_id, personal_id, rolle) \
             VALUES (?, ?, 'neu')",
    )
    .bind(schicht)
    .bind(person)
    .execute(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, VERSION).await;

    let bestand: (Option<i64>, Option<i64>) = sqlx::query_as(
        "SELECT einheit_nachher_id, fahrzeug_nachher_id FROM einsatz_abloesung_besatzung",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, (None, None), "der Bestand hat kein Ziel");
    let gesichert: i64 =
        sqlx::query_scalar("SELECT planung_gesichert FROM einsatz_abloesung WHERE id = ?")
            .bind(schicht)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(gesichert, 0, "der Bestand hat keine Planung gesichert");
    sqlx::query("UPDATE einsatz_abloesung SET planung_gesichert = 2 WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .expect_err("nur 0 und 1");

    let plan = "INSERT INTO einsatz_abloesung_besatzung_plan \
                    (abloesung_id, personal_id, einheit_id) VALUES (?, ?, ?)";
    sqlx::query(plan)
        .bind(schicht)
        .bind(person)
        .bind(gruppe)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(plan)
        .bind(schicht)
        .bind(person)
        .bind(None::<i64>)
        .execute(&pool)
        .await
        .expect_err("je Schicht und Person eine Zeile");
    let vorher = "INSERT INTO einsatz_abloesung_planung_vorher (abloesung_id, einheit_id) \
                      VALUES (?, ?)";
    for ziel in [gruppe, florian] {
        sqlx::query(vorher)
            .bind(schicht)
            .bind(ziel)
            .execute(&pool)
            .await
            .unwrap();
    }
    sqlx::query(vorher)
        .bind(schicht)
        .bind(gruppe)
        .execute(&pool)
        .await
        .expect_err("je Schicht und Einheit eine Zeile");

    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(gruppe)
        .execute(&pool)
        .await
        .unwrap();
    let ziel: Option<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_abloesung_besatzung_plan")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(ziel, None, "die gelöschte Ziel-Einheit wird leer");
    let gesichert: Vec<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_abloesung_planung_vorher")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        gesichert,
        vec![florian],
        "die gelöschte Einheit fällt aus der Sicherung"
    );

    sqlx::query("DELETE FROM einsatz_abloesung WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    let rest: (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM einsatz_abloesung_besatzung_plan), \
                    (SELECT COUNT(*) FROM einsatz_abloesung_planung_vorher)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, (0, 0), "Planung und Sicherung fallen mit der Schicht");
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .expect("der Einsatz fällt samt allem");
}

/// LLH-1445 (Change `o659va5r-nachforderung-herkunft`, design.md D1): der Bestand gilt als
/// nicht am Raum verknüpft (0), der Schalter nimmt nur 0 und 1.
#[tokio::test]
async fn migration_0250_einheit_haelt_die_verknuepfung_am_raum() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 249).await;
    let (e, _) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '83-1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, 250).await;

    let am_raum: i64 =
        sqlx::query_scalar("SELECT nachforderung_am_raum FROM einsatz_einheit WHERE id = ?")
            .bind(alt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(am_raum, 0, "Bestand: nicht am Raum verknüpft");
    sqlx::query("UPDATE einsatz_einheit SET nachforderung_am_raum = 1 WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .expect("1 ist erlaubt");
    sqlx::query("UPDATE einsatz_einheit SET nachforderung_am_raum = 2 WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .expect_err("nur 0 oder 1");
}

/// LLH-1425 (Migration 0255): `benachrichtigung` bekommt die Arten `rueckmeldung_ueberfaellig` und
/// `vermisstenmeldung`, die Einheit den Merker der gemeldeten Überfälligkeit. Zeilen samt ids,
/// Spalten, Schlüssel und Indizes bleiben; die DDL unterscheidet sich nur in der `art`-Liste,
/// die neuen Arten gehen durch, eine unbekannte nicht, und die Kaskade hält.
#[tokio::test]
async fn migration_0255_baut_benachrichtigung_mit_den_neuen_arten_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 254).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO benachrichtigung (id, einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                bezug_id, ausloeser_id, erstellt_at, quittiert_at) VALUES \
             (4, {e}, {b}, 'sofortmeldung', 'alarm', 'meldung', 7, NULL, \
              '2026-10-26 08:00:00', NULL), \
             (11, {e}, {b}, 'meldung', 'still', 'meldung', 8, {b}, \
              '2026-10-26 08:05:00', '2026-10-26 08:05:00');"
    )))
    .execute(&pool)
    .await
    .unwrap();
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, art, stufe, bezug_typ, bezug_id, ausloeser_id, erstellt_at, \
                           quittiert_at FROM benachrichtigung ORDER BY id";
    type Zeile = (
        i64,
        String,
        String,
        String,
        i64,
        Option<i64>,
        String,
        Option<String>,
    );
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "benachrichtigung").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "benachrichtigung").await;
    let neue_art = "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, \
                            bezug_typ, bezug_id, erstellt_at) VALUES (?, ?, ?, ?, ?, 3, 'x')";
    for (art, stufe, bezug) in [
        ("rueckmeldung_ueberfaellig", "hinweis", "einheit"),
        ("vermisstenmeldung", "alarm", "person"),
    ] {
        assert!(
            sqlx::query(neue_art)
                .bind(e)
                .bind(b)
                .bind(art)
                .bind(stufe)
                .bind(bezug)
                .execute(&pool)
                .await
                .is_err(),
            "vor 0255 kennt der CHECK {art} nicht"
        );
    }

    migriere_bis(&pool, 255).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(
        nachher, vorher,
        "jede Zeile übersteht den Neubau mit ihrer id"
    );
    assert_eq!(schema_von(&pool, "benachrichtigung").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "benachrichtigung")
            .await
            .replacen("'rueckmeldung_ueberfaellig', ", "", 1)
            .replacen("'vermisstenmeldung', ", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im art-CHECK"
    );
    for (art, stufe, bezug) in [
        ("rueckmeldung_ueberfaellig", "hinweis", "einheit"),
        ("vermisstenmeldung", "alarm", "person"),
    ] {
        sqlx::query(neue_art)
            .bind(e)
            .bind(b)
            .bind(art)
            .bind(stufe)
            .bind(bezug)
            .execute(&pool)
            .await
            .unwrap_or_else(|err| panic!("{art} geht durch: {err}"));
    }
    assert!(sqlx::query(neue_art)
        .bind(e)
        .bind(b)
        .bind("unbekannt")
        .bind("hinweis")
        .bind("einheit")
        .execute(&pool)
        .await
        .is_err());
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'benachrichtigung_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");

    // Der Merker beginnt leer und nimmt eine Meldungskennung.
    let merker: Option<i64> = sqlx::query_scalar(
        "SELECT rueckmeldung_ueberfaellig_meldung_id FROM einsatz_einheit WHERE id = ?",
    )
    .bind(einheit)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(merker, None, "Bestand: nichts gemeldet");
    sqlx::query(
        "UPDATE einsatz_einheit SET rueckmeldung_ueberfaellig_meldung_id = 42 WHERE id = ?",
    )
    .bind(einheit)
    .execute(&pool)
    .await
    .unwrap();

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Zeilen fallen weiter mit dem Einsatz");
}

// --- LLH-1313: Schichtmodell an der Einsatz-Vorlage (0263) ---

/// LLH-1313 (Change `ktc297tx-schichtmodell-je-vorlage`, design.md D2/D3): der Bestand
/// bleibt ohne Modell; der Verweis hält das Modell fest (kein ON DELETE), damit das Entfernen
/// der Demo-Daten ein benutztes Modell stehen lässt, und der Teilindex ist da.
#[tokio::test]
async fn migration_0263_einsatz_vorlage_schichtmodell() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 263;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    bild_grundlage(&pool).await;
    let vorlage: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_vorlage (org_id, bezeichnung, einsatzart) \
             VALUES (1, 'Unwetter', 'realeinsatz') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, VERSION).await;

    let bestand: Option<i64> =
        sqlx::query_scalar("SELECT schichtmodell_id FROM einsatz_vorlage WHERE id = ?")
            .bind(vorlage)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bestand, None, "der Bestand gibt kein Modell vor");

    let fk: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT \"table\", \"to\", on_delete FROM pragma_foreign_key_list('einsatz_vorlage') \
             WHERE \"from\" = 'schichtmodell_id'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        fk,
        vec![("schichtmodell".into(), "id".into(), "NO ACTION".into())]
    );
    let index: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'index' \
             AND name = 'idx_einsatz_vorlage_schichtmodell'",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    let index = index.expect("Teilindex angelegt");
    assert!(
        index.contains("WHERE schichtmodell_id IS NOT NULL"),
        "{index}"
    );

    let modell: i64 = sqlx::query_scalar(
        "INSERT INTO schichtmodell (org_id, bezeichnung, typ, rhythmus_minuten) \
             VALUES (1, '12-h-Schicht', 'rhythmus', 720) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_vorlage SET schichtmodell_id = ? WHERE id = ?")
        .bind(modell)
        .bind(vorlage)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM schichtmodell WHERE id = ?")
        .bind(modell)
        .execute(&pool)
        .await
        .expect_err("ein verwiesenes Modell lässt sich nicht still löschen");
    sqlx::query("DELETE FROM einsatz_vorlage WHERE id = ?")
        .bind(vorlage)
        .execute(&pool)
        .await
        .expect("die Vorlage fällt ohne Rücksicht auf das Modell");
}

#[tokio::test]
async fn migration_0265_unterkunft_richtwerte() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 265;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (einsatz, benutzer) = bild_grundlage(&pool).await;
    migriere_bis(&pool, VERSION).await;

    for (tabelle, scope, id) in [
        ("org_unterkunft_richtwert", "org_id", 1),
        ("einsatz_unterkunft_richtwert", "einsatz_id", einsatz),
    ] {
        let mit_wert = format!(
            "INSERT INTO {tabelle} ({scope}, schluessel, wert, geaendert_at, geaendert_von) \
                 VALUES (?, 'flaeche_je_person_m2', 3.5, datetime('now'), ?)"
        );
        sqlx::query(sqlx::AssertSqlSafe(&*mit_wert))
            .bind(id)
            .bind(benutzer)
            .execute(&pool)
            .await
            .unwrap();
        let doppelt = format!(
            "INSERT INTO {tabelle} ({scope}, schluessel, wert, geaendert_at) \
                 VALUES (?, 'flaeche_je_person_m2', 5, datetime('now'))"
        );
        sqlx::query(sqlx::AssertSqlSafe(&*doppelt))
            .bind(id)
            .execute(&pool)
            .await
            .expect_err("je Ebene und Schlüssel höchstens eine Zeile");
    }

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_unterkunft_richtwert")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "Einsatz-Werte fallen mit dem Einsatz");
    let org: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM org_unterkunft_richtwert")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(org, 1, "Org-Werte bleiben");
}

/// LLH-1498: Fahrzeuge, die vor LLH-1288 einer Einheit zugeordnet wurden, stehen noch mit
/// `aktueller_br_id` im Raum. Die Migration bucht den Austritt („Einheit zugeordnet“) und
/// leert den Cache; Fahrzeuge ohne Einheit oder ohne Raum bleiben unberührt.
#[tokio::test]
async fn migration_0272_fahrzeug_mit_einheit_tritt_aus_dem_raum_aus() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 272;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let buchender: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'B', 'b', 'h') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let raum: i64 = sqlx::query_scalar(
        "INSERT INTO bereitstellungsraum (einsatz_id, bezeichnung, erfasst_von, \
                geaendert_von, status) VALUES (?, 'Sportplatz', ?, ?, 'aktiv') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let zug: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, '1. Zug') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let fahrzeug = |name: &'static str, einheit: Option<i64>, br: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_fahrzeug \
                        (einsatz_id, snap_funkrufname, einheit_id, aktueller_br_id) \
                     VALUES (?, ?, ?, ?) RETURNING id",
            )
            .bind(e)
            .bind(name)
            .bind(einheit)
            .bind(br)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let eintritt = |ef: i64, von: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO br_belegung \
                        (einsatz_id, br_id, objekt_typ, objekt_id, art, erfasst_von) \
                     VALUES (?, ?, 'fahrzeug', ?, 'eintritt', ?)",
            )
            .bind(e)
            .bind(raum)
            .bind(ef)
            .bind(von)
            .execute(&pool)
            .await
            .unwrap();
        }
    };
    // Verwaist, mit Eintritt eines anderen Benutzers.
    let verwaist = fahrzeug("Florian 1/83-1", Some(zug), Some(raum)).await;
    eintritt(verwaist, buchender).await;
    // Verwaist, ohne jedes Ereignis und ohne Disponenten (Bestand vor dem Verlauf).
    let ohne_verlauf = fahrzeug("Florian 1/83-2", Some(zug), Some(raum)).await;
    // Steht ohne Einheit im Raum: bleibt.
    let frei = fahrzeug("Florian 1/19-1", None, Some(raum)).await;
    eintritt(frei, b).await;
    // In einer Einheit, in keinem Raum: bleibt.
    let unterwegs = fahrzeug("Florian 1/46-1", Some(zug), None).await;

    migriere_bis(&pool, VERSION).await;

    let rest: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_fahrzeug \
             WHERE einheit_id IS NOT NULL AND aktueller_br_id IS NOT NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, 0, "kein Fahrzeug mehr mit Einheit und Raum");

    let ort = |ef: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<i64>>(
                "SELECT aktueller_br_id FROM einsatz_fahrzeug WHERE id = ?",
            )
            .bind(ef)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(
        ort(frei).await,
        Some(raum),
        "ohne Einheit bleibt es im Raum"
    );
    assert_eq!(ort(unterwegs).await, None);

    let verlauf: Vec<(i64, i64, String, Option<String>, i64)> = sqlx::query_as(
        "SELECT objekt_id, br_id, art, notiz, erfasst_von FROM br_belegung \
             WHERE objekt_typ = 'fahrzeug' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let austritt = |ef: i64, von: i64| {
        (
            ef,
            raum,
            "austritt".to_string(),
            Some("Einheit zugeordnet".to_string()),
            von,
        )
    };
    assert_eq!(
        verlauf,
        vec![
            (verwaist, raum, "eintritt".to_string(), None, buchender),
            (frei, raum, "eintritt".to_string(), None, b),
            // Wer zuletzt im Raum gebucht hat, sonst der erste Benutzer der Org.
            austritt(verwaist, buchender),
            austritt(ohne_verlauf, b),
        ],
        "der Verlauf zeigt je verwaistem Fahrzeug den Austritt"
    );
}

/// LLH-1553: Ketten der Startliste nur bei exakten Labels und leerem Einschluss; die neuen
/// `quali_soll`-Spalten nehmen nur gültiges JSON, `uhs.soll_anzahl` nur 1 bis 200.
#[tokio::test]
async fn migration_0276_qualifikation_einschluss_soll() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 276;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
        .execute(&pool)
        .await
        .unwrap();
    let q = |org: i64, label: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO qualifikation (org_id, label) VALUES (?, ?) RETURNING id",
            )
            .bind(org)
            .bind(label)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    // Org 1: Startliste.
    let san = q(1, "Sanitäter").await;
    let rs = q(1, "Rettungssanitäter").await;
    let ns = q(1, "Notfallsanitäter").await;
    let na = q(1, "Notarzt").await;
    let tf = q(1, "Truppführer").await;
    let gf = q(1, "Gruppenführer").await;
    let zf = q(1, "Zugführer").await;
    // Org 2: eigenes Label für RS, kein Truppführer.
    let san2 = q(2, "Sanitäter").await;
    let rs2 = q(2, "Rettungssanitäter/in").await;
    let ns2 = q(2, "Notfallsanitäter").await;
    let gf2 = q(2, "Gruppenführer").await;

    migriere_bis(&pool, VERSION).await;

    let ein = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<i64>>(
                "SELECT schliesst_ein_id FROM qualifikation WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(ein(ns).await, Some(rs));
    assert_eq!(ein(rs).await, Some(san));
    assert_eq!(ein(san).await, None);
    assert_eq!(ein(na).await, None, "Notarzt schließt nichts ein");
    assert_eq!(ein(zf).await, Some(gf));
    assert_eq!(ein(gf).await, Some(tf));
    assert_eq!(ein(tf).await, None);
    // Org 2: nie über die Organisation hinweg, eigenes Label bleibt ohne.
    assert_eq!(
        ein(rs2).await,
        None,
        "eigenes Label bekommt keinen Einschluss"
    );
    assert_eq!(ein(ns2).await, None, "Rettungssanitäter fehlt in Org 2");
    assert_eq!(ein(gf2).await, None, "Truppführer fehlt in Org 2");
    assert_eq!(ein(san2).await, None);

    // CHECKs der neuen Spalten.
    let typ: i64 = sqlx::query_scalar(
        "INSERT INTO einheit_typ (org_id, label, quali_soll) VALUES (1, 'RTW', ?) RETURNING id",
    )
    .bind(format!(r#"[{{"q":{rs},"n":1}}]"#))
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(typ > 0);
    sqlx::query("INSERT INTO einheit_typ (org_id, label, quali_soll) VALUES (1, 'X', 'kein json')")
        .execute(&pool)
        .await
        .expect_err("einheit_typ.quali_soll nur JSON");
    sqlx::query("INSERT INTO einheit_typ (org_id, label, quali_soll) VALUES (1, 'Y', '{}')")
        .execute(&pool)
        .await
        .expect_err("einheit_typ.quali_soll nur als Liste");
    sqlx::query(
        "INSERT INTO einheit_vorlage (org_id, name, typ_id, quali_soll) VALUES (1, 'V', ?, '[')",
    )
    .bind(typ)
    .execute(&pool)
    .await
    .expect_err("einheit_vorlage.quali_soll nur JSON");
    sqlx::query("INSERT INTO einsatz_einheit (einsatz_id, name, quali_soll) VALUES (?, 'E', '{x')")
        .bind(e)
        .execute(&pool)
        .await
        .expect_err("einsatz_einheit.quali_soll nur JSON");
    let uhs = |soll_anzahl: Option<i64>, quali_soll: Option<&'static str>, name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von, \
                        soll_anzahl, quali_soll) VALUES (?, 'sonstige', ?, ?, ?, ?, ?)",
            )
            .bind(e)
            .bind(name)
            .bind(b)
            .bind(b)
            .bind(soll_anzahl)
            .bind(quali_soll)
            .execute(&pool)
            .await
        }
    };
    uhs(Some(1), Some("[]"), "A").await.unwrap();
    uhs(Some(200), None, "B").await.unwrap();
    uhs(None, None, "C").await.unwrap();
    uhs(Some(0), None, "D").await.expect_err("soll_anzahl ab 1");
    uhs(Some(201), None, "E")
        .await
        .expect_err("soll_anzahl bis 200");
    uhs(None, Some("nein"), "F")
        .await
        .expect_err("uhs.quali_soll nur JSON");
}

#[tokio::test]
async fn migration_0277_einsatz_schichtplan() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 277;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    migriere_bis(&pool, VERSION).await;

    let id = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sql)
                .bind(e)
                .bind(b)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    let einheit = id(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'RTW 1') \
             RETURNING id + 0 * ?",
    )
    .await;
    let uhs = id(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?1, 'sonstige', 'Markt', ?2, ?2) RETURNING id",
    )
    .await;
    let personal: i64 =
        sqlx::query_scalar("INSERT INTO personal (org_id, name) VALUES (1, 'Anna') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let adhoc = id(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Ben') \
             RETURNING id + 0 * ?",
    )
    .await;
    let helfer = id(
        "INSERT INTO einsatz_plan_helfer (einsatz_id, name, angelegt_von) \
             VALUES (?, 'Cem', ?) RETURNING id",
    )
    .await;

    let block = |art: &'static str,
                 einheit_id: Option<i64>,
                 uhs_id: Option<i64>,
                 von: &'static str,
                 bis: &'static str,
                 soll: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_planschicht (einsatz_id, posten_art, einheit_id, uhs_id, \
                        von, bis, soll_anzahl) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
            )
            .bind(e)
            .bind(art)
            .bind(einheit_id)
            .bind(uhs_id)
            .bind(von)
            .bind(bis)
            .bind(soll)
            .fetch_one(&pool)
            .await
        }
    };
    let (a, z) = ("2026-11-06 10:00:00", "2026-11-06 12:00:00");
    let b_einheit = block("einheit", Some(einheit), None, a, z, Some(2))
        .await
        .unwrap();
    let b_uhs = block("uhs", None, Some(uhs), a, z, None).await.unwrap();
    let b_pause = block("pause", None, None, a, z, None).await.unwrap();
    // Genau die zur Art passende Spalte.
    block("einheit", None, None, a, z, None)
        .await
        .expect_err("Einheit ohne einheit_id");
    block("uhs", Some(einheit), Some(uhs), a, z, None)
        .await
        .expect_err("UHS mit einheit_id");
    block("pause", Some(einheit), None, a, z, None)
        .await
        .expect_err("Pause mit einheit_id");
    block("zelt", None, None, a, z, None)
        .await
        .expect_err("unbekannte Art");
    block("pause", None, None, a, z, Some(1))
        .await
        .expect_err("Pause ohne Soll");
    block("einheit", Some(einheit), None, z, a, None)
        .await
        .expect_err("bis nach von");
    block("einheit", Some(einheit), None, a, z, Some(0))
        .await
        .expect_err("soll_anzahl ab 1");
    block("einheit", Some(einheit), None, a, z, Some(201))
        .await
        .expect_err("soll_anzahl bis 200");
    sqlx::query("UPDATE einsatz_planschicht SET quali_soll = 'nein' WHERE id = ?")
        .bind(b_einheit)
        .execute(&pool)
        .await
        .expect_err("quali_soll nur JSON");
    sqlx::query("UPDATE einsatz_plan_helfer SET qualifikationen = '{}' WHERE id = ?")
        .bind(helfer)
        .execute(&pool)
        .await
        .expect_err("qualifikationen nur JSON-Liste");

    // Personen: genau eine Herkunft, je Block einmal.
    let person = |bid: i64, p: Option<i64>, ep: Option<i64>, h: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_planschicht_person (planschicht_id, personal_id, \
                        einsatz_personal_id, helfer_id) VALUES (?, ?, ?, ?)",
            )
            .bind(bid)
            .bind(p)
            .bind(ep)
            .bind(h)
            .execute(&pool)
            .await
        }
    };
    person(b_einheit, Some(personal), None, None).await.unwrap();
    person(b_einheit, None, Some(adhoc), None).await.unwrap();
    person(b_einheit, None, None, Some(helfer)).await.unwrap();
    person(b_pause, Some(personal), None, None).await.unwrap();
    person(b_einheit, Some(personal), None, None)
        .await
        .expect_err("je Block und Person einmal");
    person(b_uhs, None, None, None)
        .await
        .expect_err("ohne Herkunft");
    person(b_uhs, Some(personal), Some(adhoc), None)
        .await
        .expect_err("zwei Herkünfte");

    let zaehle = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sql)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    // CASCADE: Helfer weg → aus dem Block; Einheit weg → Block und seine Personen weg.
    sqlx::query("DELETE FROM einsatz_plan_helfer WHERE id = ?")
        .bind(helfer)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        zaehle("SELECT COUNT(*) FROM einsatz_planschicht_person WHERE helfer_id IS NOT NULL").await,
        0
    );
    sqlx::query("DELETE FROM einsatz_einheit WHERE id = ?")
        .bind(einheit)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        zaehle("SELECT COUNT(*) FROM einsatz_planschicht").await,
        2,
        "Block der Einheit gelöscht"
    );
    assert_eq!(
        zaehle("SELECT COUNT(*) FROM einsatz_planschicht_person").await,
        1,
        "nur die Pause trägt noch eine Person"
    );
    // Stamm-Personal: NO ACTION wie jeder Verweis auf die Stammdaten.
    sqlx::query("DELETE FROM personal WHERE id = ?")
        .bind(personal)
        .execute(&pool)
        .await
        .expect_err("Stamm-Person im Plan bleibt");

    // Grenzwerte: neue Spalten, NULL = Vorgabe.
    sqlx::query(
        "INSERT INTO einsatz_einstellungen (einsatz_id, schichtplan_max_dienst_min, \
                schichtplan_min_ruhe_min) VALUES (?, 600, 0)",
    )
    .bind(e)
    .execute(&pool)
    .await
    .unwrap();

    // Einsatz weg → Blöcke, Personen und Helfer weg.
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    for t in [
        "SELECT COUNT(*) FROM einsatz_planschicht",
        "SELECT COUNT(*) FROM einsatz_planschicht_person",
        "SELECT COUNT(*) FROM einsatz_plan_helfer",
    ] {
        assert_eq!(zaehle(t).await, 0, "{t}");
    }
}

/// LLH-1566: `person_anlass` nimmt nur Katalogwerte (leer hebt auf) und ist je Einsatz über
/// `client_id` eindeutig; der Cache an `einsatz_person` trägt denselben Katalog.
#[tokio::test]
async fn migration_0284_person_anlass() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 284;
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), VERSION).await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let stand = |anlass: Option<&'static str>, client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO person_anlass (einsatz_id, person_id, anlass, zeitpunkt_at, \
                        erfasst_at, erfasst_von, client_id) \
                     VALUES (?, ?, ?, '2026-11-06 20:00:00', '2026-11-06 20:00:05', ?, ?)",
            )
            .bind(e)
            .bind(p)
            .bind(anlass)
            .bind(b)
            .bind(client_id)
            .execute(&pool)
            .await
        }
    };
    for a in [
        "verletzung",
        "internistisch",
        "neurologisch",
        "intoxikation",
        "hitze_kaelte",
        "allergie",
        "psychisch",
        "sonstiges",
    ] {
        stand(Some(a), None).await.unwrap();
    }
    stand(None, Some("a1")).await.expect("leer hebt auf");
    stand(Some("sonstiges"), Some("a1"))
        .await
        .expect_err("derselbe Schlüssel im selben Einsatz");
    stand(Some("kopfweh"), None)
        .await
        .expect_err("nur Katalogwerte");

    let cache = |anlass: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query("UPDATE einsatz_person SET anlass = ?, anlass_at = ? WHERE id = ?")
                .bind(anlass)
                .bind("2026-11-06 20:00:00")
                .bind(p)
                .execute(&pool)
                .await
        }
    };
    cache("intoxikation").await.unwrap();
    cache("kopfweh").await.expect_err("Cache nur Katalogwerte");
}

/// LLH-1568: vier Angaben am Verbleib, Bestand bleibt ohne Angabe, die CHECKs nehmen nur die
/// Katalogwerte.
#[tokio::test]
async fn migration_0287_person_verbleib_angaben() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 287;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von) \
             VALUES (?, ?, 'entlassung', ?) RETURNING id",
    )
    .bind(e)
    .bind(p)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT leitstelle_einsatznummer, entlassen_an, gegen_rat, unterschrift \
                 FROM person_verbleib WHERE id = ?",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, (None, None, None, None), "Bestand ohne Angabe");

    let setze = |spalte: &'static str, wert: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO person_verbleib (einsatz_id, person_id, art, erfasst_von, {spalte}) \
                     VALUES (?, ?, 'entlassung', ?, ?)"
            )))
            .bind(e)
            .bind(p)
            .bind(b)
            .bind(wert)
            .execute(&pool)
            .await
        }
    };
    setze("leitstelle_einsatznummer", "2611-0815")
        .await
        .unwrap();
    for w in ["selbst", "begleitung", "sorgeberechtigte", "polizei"] {
        setze("entlassen_an", w).await.unwrap();
    }
    for w in ["behandlung", "transport"] {
        setze("gegen_rat", w).await.unwrap();
    }
    for w in ["liegt_vor", "verweigert"] {
        setze("unterschrift", w).await.unwrap();
    }
    setze("entlassen_an", "nachbar")
        .await
        .expect_err("entlassen_an nur Katalog");
    setze("gegen_rat", "alles")
        .await
        .expect_err("gegen_rat nur Katalog");
    setze("unterschrift", "ja")
        .await
        .expect_err("unterschrift nur Katalog");
}

/// LLH-1576: Bestand wird zur Lage „starkregen“; je Organisation und Lage höchstens ein
/// aktiver Kopf, zwei Lagen nebeneinander sind erlaubt, eine fremde Lage nimmt der CHECK nicht.
#[tokio::test]
async fn migration_0290_demo_import_szenario() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 290;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO demo_import (org_id, einsatz_id, bericht) VALUES (1, ?, '{}') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let lage: String = sqlx::query_scalar("SELECT szenario FROM demo_import WHERE id = ?")
        .bind(alt)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(lage, "starkregen", "Bestand ist die Starkregen-Lage");

    let kopf = |lage: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO demo_import (org_id, einsatz_id, bericht, szenario) \
                     VALUES (1, 999, '{}', ?)",
            )
            .bind(lage)
            .execute(&pool)
            .await
        }
    };
    kopf("stadtfest")
        .await
        .expect("zweite Lage neben der ersten");
    kopf("stadtfest")
        .await
        .expect_err("dieselbe Lage nur einmal aktiv");
    kopf("starkregen")
        .await
        .expect_err("Bestand bleibt der aktive Starkregen-Kopf");
    kopf("hochwasser").await.expect_err("nur bekannte Lagen");

    sqlx::query("UPDATE demo_import SET entfernt_at = datetime('now') WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .unwrap();
    kopf("starkregen")
        .await
        .expect("nach dem Entfernen wieder frei");
}

/// LLH-1573: Personenbezug und Einsatznummer an der Nachforderung; Bestand bleibt ohne, der
/// Purge der Person löst den Bezug.
#[tokio::test]
async fn migration_0291_nachforderung_person() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 291;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, adressat_kategorie, angefordert_at, \
                 erstellt_von_id) VALUES (?, 'RTW', 'leitstelle', '2026-11-07 18:00:00', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: (Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT person_id, leitstelle_einsatznummer FROM nachforderung WHERE id = ?",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, (None, None), "Bestand ohne Bezug");

    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, adressat_kategorie, angefordert_at, \
                 erstellt_von_id, person_id, leitstelle_einsatznummer) \
             VALUES (?, 'RTW', 'leitstelle', '2026-11-07 18:05:00', ?, ?, '2611-0815') \
             RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(p)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM einsatz_person WHERE id = ?")
        .bind(p)
        .execute(&pool)
        .await
        .unwrap();
    let nachher: (Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT person_id, leitstelle_einsatznummer FROM nachforderung WHERE id = ?",
    )
    .bind(neu)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        nachher,
        (None, Some("2611-0815".into())),
        "SET NULL löst nur den Bezug"
    );
}

#[tokio::test]
async fn migration_0294_abloesung_laut_plan() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 294;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Streife 2') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
                rhythmus_quelle, faellig_at, angelegt_von_id) \
             VALUES (?, ?, '2026-11-14 14:00:00', 120, 'einheit', '2026-11-14 16:00:00', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: (i64, Option<i64>) = sqlx::query_as(
        "SELECT faellig_laut_plan, plan_block_id FROM einsatz_abloesung WHERE id = ?",
    )
    .bind(schicht)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, (0, None), "Bestand folgt der Rangfolge");

    let block: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_planschicht (einsatz_id, posten_art, einheit_id, von, bis) \
             VALUES (?, 'einheit', ?, '2026-11-14 16:00:00', '2026-11-14 18:00:00') RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE einsatz_abloesung SET faellig_laut_plan = 1, plan_block_id = ? WHERE id = ?",
    )
    .bind(block)
    .bind(schicht)
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        sqlx::query("UPDATE einsatz_abloesung SET faellig_laut_plan = 2 WHERE id = ?")
            .bind(schicht)
            .execute(&pool)
            .await
            .is_err(),
        "CHECK lässt nur 0 und 1 zu"
    );
    sqlx::query("DELETE FROM einsatz_planschicht WHERE id = ?")
        .bind(block)
        .execute(&pool)
        .await
        .unwrap();
    let nachher: Option<i64> =
        sqlx::query_scalar("SELECT plan_block_id FROM einsatz_abloesung WHERE id = ?")
            .bind(schicht)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(nachher, None, "SET NULL löst nur den Anker");

    // Der übernommene Helfer verweist auf seine Kraft; ohne sie bleibt er stehen.
    let helfer: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_plan_helfer (einsatz_id, name) VALUES (?, 'Ben') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let kraft: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Ben') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_plan_helfer SET einsatz_personal_id = ? WHERE id = ?")
        .bind(kraft)
        .bind(helfer)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz_personal WHERE id = ?")
        .bind(kraft)
        .execute(&pool)
        .await
        .unwrap();
    let verweis: Option<i64> =
        sqlx::query_scalar("SELECT einsatz_personal_id FROM einsatz_plan_helfer WHERE id = ?")
            .bind(helfer)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(verweis, None, "SET NULL löst nur den Verweis");
}

#[tokio::test]
async fn migration_0299_plan_wechsel_uhs_pause() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 299;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
        .execute(&pool)
        .await
        .unwrap();
    // Org 1: Startliste mit „Pause“; Org 2: umbenannt klein, davor ein deaktivierter „PAUSE“,
    // den nur der Filter `aktiv = 1` auslässt.
    for (org, label, aktiv) in [
        (1, "im Einsatz", 1),
        (1, "Pause", 1),
        (2, "PAUSE", 0),
        (2, " pause ", 1),
    ] {
        sqlx::query(
            "INSERT INTO personal_status (org_id, label, kategorie, aktiv) \
                 VALUES (?, ?, 'gebunden', ?)",
        )
        .bind(org)
        .bind(label)
        .bind(aktiv)
        .execute(&pool)
        .await
        .unwrap();
    }

    migriere_bis(&pool, VERSION).await;

    let markiert: Vec<(i64, String)> =
        sqlx::query_as("SELECT org_id, label FROM personal_status WHERE pause = 1 ORDER BY org_id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        markiert,
        vec![(1, "Pause".to_string()), (2, " pause ".to_string())],
        "je Organisation der aktive Status „Pause“"
    );
    assert!(
        sqlx::query("UPDATE personal_status SET pause = 1 WHERE label = 'im Einsatz'")
            .execute(&pool)
            .await
            .is_err(),
        "höchstens ein aktiver Pausenstatus je Organisation"
    );

    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'sonstige', 'Markt', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let block: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_planschicht (einsatz_id, posten_art, uhs_id, von, bis) \
             VALUES (?, 'uhs', ?, '2026-11-14 18:00:00', '2026-11-14 22:00:00') RETURNING id",
    )
    .bind(e)
    .bind(uhs)
    .fetch_one(&pool)
    .await
    .unwrap();
    let wechsel = |art: &'static str, uhs: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO einsatz_plan_wechsel (einsatz_id, planschicht_id, art, uhs_id, \
                        zeitpunkt, vollzogen_at) \
                     VALUES (?, ?, ?, ?, '2026-11-14 18:00:00', '2026-11-14 18:02:00') \
                     RETURNING id",
            )
            .bind(e)
            .bind(block)
            .bind(art)
            .bind(uhs)
            .fetch_one(&pool)
            .await
        }
    };
    let w = wechsel("uhs", Some(uhs)).await.unwrap();
    assert!(
        wechsel("uhs", Some(uhs)).await.is_err(),
        "je Block und Art ein offener Wechsel"
    );
    assert!(
        wechsel("pause_beginn", Some(uhs)).await.is_err(),
        "die UHS nur am UHS-Wechsel"
    );
    sqlx::query(
        "UPDATE einsatz_plan_wechsel SET zurueckgenommen_at = '2026-11-14 18:05:00' WHERE id = ?",
    )
    .bind(w)
    .execute(&pool)
    .await
    .unwrap();
    let zweiter = wechsel("uhs", Some(uhs)).await.unwrap();

    let kraft: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name) VALUES (?, 'Ben') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_plan_wechsel_person (wechsel_id, einsatz_personal_id, rolle) \
             VALUES (?, ?, 'neu')",
    )
    .bind(zweiter)
    .bind(kraft)
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        sqlx::query(
            "INSERT INTO einsatz_plan_wechsel_person (wechsel_id, einsatz_personal_id, rolle) \
                 VALUES (?, ?, 'mitte')",
        )
        .bind(w)
        .bind(kraft)
        .execute(&pool)
        .await
        .is_err(),
        "rolle nur alt oder neu"
    );

    // Ein gelöschter Block lässt den Wechsel als Geschichte stehen.
    sqlx::query("DELETE FROM einsatz_planschicht WHERE id = ?")
        .bind(block)
        .execute(&pool)
        .await
        .unwrap();
    let ohne: Vec<Option<i64>> = sqlx::query_scalar(
        "SELECT planschicht_id FROM einsatz_plan_wechsel WHERE einsatz_id = ? ORDER BY id",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(ohne, vec![None, None], "SET NULL löst nur den Block");
    let personen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_plan_wechsel_person")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(personen, 1);
}

/// LLH-1572 (design.md D8): der Katalog nimmt die vier Maßnahmen des Sanitätsdienstes, der
/// Bestand bleibt mit seinen ids und seinem Aufheben stehen, `client_id` bleibt je Einsatz
/// eindeutig und Fremdwerte bleiben draußen.
#[tokio::test]
async fn migration_0295_person_massnahme_sanitaetsdienst() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 295;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO person_massnahme (einsatz_id, person_id, art, zeitpunkt_at, erfasst_at, \
                erfasst_von, aufgehoben_at, aufgehoben_von_id, client_id) \
             VALUES (?, ?, 'sauerstoff', '2026-11-08 08:00:00', '2026-11-08 08:00:05', ?, \
                '2026-11-08 08:10:00', ?, 'm1') RETURNING id",
    )
    .bind(e)
    .bind(p)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    // Die höchste Zeile ist vor der Migration gelöscht: ihre id darf nicht wiederkommen.
    let geloescht: i64 = sqlx::query_scalar(
        "INSERT INTO person_massnahme (einsatz_id, person_id, art, zeitpunkt_at, erfasst_at, \
                erfasst_von) \
             VALUES (?, ?, 'zugang', '2026-11-08 08:20:00', '2026-11-08 08:20:05', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(p)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM person_massnahme WHERE id = ?")
        .bind(geloescht)
        .execute(&pool)
        .await
        .unwrap();
    migriere_bis(&pool, VERSION).await;

    let bestand: (i64, String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT id, art, aufgehoben_at, client_id FROM person_massnahme WHERE person_id = ?",
    )
    .bind(p)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        bestand,
        (
            alt,
            "sauerstoff".into(),
            Some("2026-11-08 08:10:00".into()),
            Some("m1".into())
        ),
        "der Bestand bleibt 1:1"
    );
    let naechste: i64 = sqlx::query_scalar(
        "INSERT INTO person_massnahme (einsatz_id, person_id, art, zeitpunkt_at, erfasst_at, \
                erfasst_von) \
             VALUES (?, ?, 'lagerung', '2026-11-08 08:30:00', '2026-11-08 08:30:05', ?) \
             RETURNING id",
    )
    .bind(e)
    .bind(p)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        naechste > geloescht,
        "die Sequenz zieht mit: {naechste} > {geloescht}"
    );
    let massnahme = |art: &'static str, client_id: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO person_massnahme (einsatz_id, person_id, art, zeitpunkt_at, \
                        erfasst_at, erfasst_von, client_id) \
                     VALUES (?, ?, ?, '2026-11-08 09:00:00', '2026-11-08 09:00:05', ?, ?)",
            )
            .bind(e)
            .bind(p)
            .bind(art)
            .bind(b)
            .bind(client_id)
            .execute(&pool)
            .await
        }
    };
    for art in [
        "blutstillung",
        "dekontamination",
        "wundversorgung",
        "kuehlung",
        "lagerung",
        "betreuung_gespraech",
    ] {
        massnahme(art, None)
            .await
            .unwrap_or_else(|f| panic!("{art}: {f}"));
    }
    massnahme("tourniquet", None)
        .await
        .expect_err("nur der Katalog");
    massnahme("kuehlung", Some("m1"))
        .await
        .expect_err("derselbe Schlüssel im selben Einsatz");
}

/// LLH-1585: Planungen ohne Einsatz mit Posten, Blöcken, Personen und Helfern; die
/// Demo-Markierung kennt `planung`, ihr Bestand bleibt.
#[tokio::test]
async fn migration_0296_planung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 296;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let import: i64 = sqlx::query_scalar(
        "INSERT INTO demo_import (org_id, einsatz_id, bericht) VALUES (1, ?, '{}') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (?, 'fahrzeug', 5)",
    )
    .bind(import)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM demo_herkunft WHERE tabelle = 'fahrzeug' AND datensatz_id = 5",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, 1, "Bestand der Demo-Markierung bleibt");

    let sql = |q: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(q).execute(&pool).await }
    };
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let art: String = sqlx::query_scalar("SELECT einsatzart FROM planung WHERE id = ?")
        .bind(planung)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(art, "sanitaetsdienst", "Vorgabe der Einsatzart");
    sql("INSERT INTO planung (org_id, bezeichnung, von, bis) \
             VALUES (1, 'stadtfest', '2026-11-15 09:00:00', '2026-11-15 10:00:00')")
    .await
    .expect_err("Bezeichnung in der Org eindeutig, ohne Groß und klein");
    sql("INSERT INTO planung (org_id, bezeichnung, von, bis) \
             VALUES (1, 'Rückwärts', '2026-11-15 10:00:00', '2026-11-15 09:00:00')")
    .await
    .expect_err("bis nach von");
    sql(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, ort_lat) \
             VALUES (1, 'Halb', '2026-11-15 09:00:00', '2026-11-15 10:00:00', 52.1)",
    )
    .await
    .expect_err("Koordinate nur als Paar");
    sql("INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (1, 'planung', 1)")
        .await
        .expect("Demo-Markierung kennt planung");

    let posten = |q: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(q).bind(planung).execute(&pool).await }
    };
    posten("INSERT INTO planung_posten (planung_id, bezeichnung, art) VALUES (?, 'Streife', 'einheit')")
            .await
            .expect("freie Einheit");
    posten(
        "INSERT INTO planung_posten (planung_id, bezeichnung, art, uhs_typ) \
                VALUES (?, 'UHS Markt', 'uhs', 'patientenablage')",
    )
    .await
    .expect("UHS mit Typ");
    posten("INSERT INTO planung_posten (planung_id, bezeichnung, art) VALUES (?, 'UHS 2', 'uhs')")
        .await
        .expect_err("UHS ohne Typ");
    posten(
        "INSERT INTO planung_posten (planung_id, bezeichnung, art, uhs_typ) \
                VALUES (?, 'Streife 2', 'einheit', 'sonstige')",
    )
    .await
    .expect_err("Einheit ohne UHS-Typ");
    posten(
        "INSERT INTO planung_posten (planung_id, bezeichnung, art, schichtlaenge_min) \
                VALUES (?, 'Streife 3', 'einheit', 182)",
    )
    .await
    .expect_err("Schichtlänge auf vollen 5 Minuten");
    posten("INSERT INTO planung_posten (planung_id, bezeichnung, art) VALUES (?, 'Streife', 'einheit')")
            .await
            .expect_err("Bezeichnung in der Planung eindeutig");
    let streife: i64 = sqlx::query_scalar(
        "SELECT id FROM planung_posten WHERE planung_id = ? AND bezeichnung = 'Streife'",
    )
    .bind(planung)
    .fetch_one(&pool)
    .await
    .unwrap();

    let block: i64 = sqlx::query_scalar(
            "INSERT INTO planung_schicht (planung_id, posten_id, von, bis, soll_anzahl)              VALUES (?, ?, '2026-11-14 12:00:00', '2026-11-14 15:00:00', 2) RETURNING id",
        )
        .bind(planung)
        .bind(streife)
        .fetch_one(&pool)
        .await
        .unwrap();
    posten(
        "INSERT INTO planung_schicht (planung_id, von, bis, soll_anzahl) \
                VALUES (?, '2026-11-14 12:00:00', '2026-11-14 13:00:00', 1)",
    )
    .await
    .expect_err("die Pause hat kein Soll");
    let personal: i64 =
        sqlx::query_scalar("INSERT INTO personal (org_id, name) VALUES (1, 'Mia') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let helfer: i64 = sqlx::query_scalar(
        "INSERT INTO planung_helfer (planung_id, name) VALUES (?, 'Cem') RETURNING id",
    )
    .bind(planung)
    .fetch_one(&pool)
    .await
    .unwrap();
    let person = |p: Option<i64>, h: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                    "INSERT INTO planung_schicht_person (schicht_id, personal_id, helfer_id)                      VALUES (?, ?, ?)",
                )
                .bind(block)
                .bind(p)
                .bind(h)
                .execute(&pool)
                .await
        }
    };
    person(Some(personal), None).await.expect("Stamm");
    person(None, Some(helfer)).await.expect("Helfer");
    person(Some(personal), None)
        .await
        .expect_err("je Block und Person einmal");
    person(Some(personal), Some(helfer))
        .await
        .expect_err("genau eins von Stamm und Helfer");

    sqlx::query("DELETE FROM planung WHERE id = ?")
        .bind(planung)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM planung_posten) + (SELECT COUNT(*) FROM planung_schicht) \
                  + (SELECT COUNT(*) FROM planung_schicht_person) \
                  + (SELECT COUNT(*) FROM planung_helfer)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        rest, 0,
        "Posten, Blöcke, Personen und Helfer gehen mit der Planung"
    );
}

/// LLH-1556: Kennung und Herkunft am Helfer des Plans; Bestand ohne, je Einsatz ist das Paar
/// eindeutig (fehlende Herkunft = leer), ohne Kennung beliebig oft.
#[tokio::test]
async fn migration_0297_plan_helfer_kennung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 297;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_plan_helfer (einsatz_id, name, angelegt_von) \
             VALUES (?, 'Cem', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: (Option<String>, Option<String>) =
        sqlx::query_as("SELECT kennung, herkunft FROM einsatz_plan_helfer WHERE id = ?")
            .bind(alt)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bestand, (None, None), "Bestand ohne Kennung");

    let helfer = |kennung: Option<&'static str>, herkunft: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_plan_helfer (einsatz_id, name, kennung, herkunft) \
                     VALUES (?, 'Dana', ?, ?)",
            )
            .bind(e)
            .bind(kennung)
            .bind(herkunft)
            .execute(&pool)
            .await
        }
    };
    helfer(None, None).await.expect("ohne Kennung beliebig oft");
    helfer(None, Some("Helferplanung"))
        .await
        .expect("ohne Kennung beliebig oft");
    helfer(Some("4711"), Some("Helferplanung")).await.unwrap();
    helfer(Some("4711"), Some("Helferplanung"))
        .await
        .expect_err("Paar je Einsatz eindeutig");
    helfer(Some("4711"), Some("vorplanung"))
        .await
        .expect("andere Herkunft, gleiche Kennung");
    helfer(Some("4711"), None).await.unwrap();
    helfer(Some("4711"), Some(""))
        .await
        .expect_err("fehlende Herkunft zählt als leer");
}

/// LLH-1587: eine Planung im Bestand ist nicht übernommen; die Kennzahlen sind ein Objekt.
#[tokio::test]
async fn migration_0304_planung_uebernahme() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 304;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, b) = bild_grundlage(&pool).await;
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let bestand: (Option<String>, Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT uebernommen_at, uebernahme_einsatz, uebernahme_kennzahlen \
             FROM planung WHERE id = ?",
    )
    .bind(planung)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bestand, (None, None, None), "Bestand nicht übernommen");

    let setzen = |kennzahlen: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "UPDATE planung SET uebernommen_at = '2026-11-14 08:00:00', \
                        uebernommen_von = ?, uebernahme_einsatz = 999, \
                        uebernahme_einsatznummer = 'E-2026-0001', uebernahme_kennzahlen = ? \
                     WHERE id = ?",
            )
            .bind(b)
            .bind(kennzahlen)
            .bind(planung)
            .execute(&pool)
            .await
        }
    };
    setzen("[1, 2]").await.expect_err("Kennzahlen als Objekt");
    setzen("kein json").await.expect_err("Kennzahlen als JSON");
    setzen(r#"{"soll": 4, "ist": 3, "offen": 1, "konflikte": 2}"#)
        .await
        .expect("Einsatz ohne Fremdschlüssel, Kennzahlen als Objekt");
}

/// LLH-1583: Programmpunkte der Planung gehen mit der Planung, ohne Verweis auf einen Einsatz.
#[tokio::test]
async fn migration_0305_planung_programmpunkt() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 305;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, b) = bild_grundlage(&pool).await;
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    sqlx::query(
        "INSERT INTO planung_programmpunkt (planung_id, bezeichnung, zeitpunkt_at, angelegt_von) \
             VALUES (?, 'Feuerwerk', '2026-11-14 21:30:00', ?)",
    )
    .bind(planung)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Programmpunkt an der Planung");
    sqlx::query(
        "INSERT INTO planung_programmpunkt (planung_id, bezeichnung, zeitpunkt_at) \
             VALUES (9999, 'Einlass', '2026-11-14 17:00:00')",
    )
    .execute(&pool)
    .await
    .expect_err("nur an einer Planung");

    sqlx::query("DELETE FROM planung WHERE id = ?")
        .bind(planung)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM planung_programmpunkt")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "geht mit der Planung");
}

/// LLH-1610: Der Stand einer Planung beginnt für den Bestand bei 0 und ist nie negativ.
/// LLH-1630: `einsatz_planschicht_person` bekommt `id`; die alten rowids werden zu `id`, damit
/// Änderungslog und Spiegel-Herkunft weiter passen. Indizes und Spiegel-Trigger kommen wieder.
#[tokio::test]
async fn migration_0320_planschicht_person_id() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 320;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let block: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_planschicht (einsatz_id, posten_art, von, bis) \
             VALUES (?, 'pause', '2026-11-11 08:00:00', '2026-11-11 16:00:00') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let mut helfer = Vec::new();
    for name in ["Anna", "Ben", "Cem"] {
        let h: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_plan_helfer (einsatz_id, name, angelegt_von) \
                 VALUES (?, ?, ?) RETURNING id",
        )
        .bind(e)
        .bind(name)
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        helfer.push(h);
    }
    for h in &helfer {
        sqlx::query(
            "INSERT INTO einsatz_planschicht_person (planschicht_id, helfer_id) VALUES (?, ?)",
        )
        .bind(block)
        .bind(h)
        .execute(&pool)
        .await
        .unwrap();
    }
    // Eine Lücke in den rowids: die mittlere Zeile fällt weg.
    sqlx::query("DELETE FROM einsatz_planschicht_person WHERE helfer_id = ?")
        .bind(helfer[1])
        .execute(&pool)
        .await
        .unwrap();
    let vorher: Vec<(i64, i64)> =
        sqlx::query_as("SELECT rowid, helfer_id FROM einsatz_planschicht_person ORDER BY rowid")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(vorher.len(), 2);

    migriere_bis(&pool, VERSION).await;

    let nachher: Vec<(i64, i64)> =
        sqlx::query_as("SELECT id, helfer_id FROM einsatz_planschicht_person ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(nachher, vorher, "id = alte rowid, Lücke bleibt");
    let pk: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM pragma_table_info('einsatz_planschicht_person') WHERE pk > 0",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(pk, ["id"]);
    let mut objekte: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE tbl_name = 'einsatz_planschicht_person' \
             AND type IN ('index', 'trigger') AND name NOT LIKE 'sqlite_%'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    objekte.sort();
    assert_eq!(
        objekte,
        [
            "einsatz_planschicht_person_spiegellog_d",
            "einsatz_planschicht_person_spiegellog_i",
            "einsatz_planschicht_person_spiegellog_u",
            "einsatz_planschicht_person_spiegelschutz_d",
            "einsatz_planschicht_person_spiegelschutz_i",
            "einsatz_planschicht_person_spiegelschutz_u",
            "idx_planschicht_person_block",
            "idx_planschicht_person_einsatz",
            "idx_planschicht_person_helfer",
            "idx_planschicht_person_stamm",
            "uq_planschicht_person_einsatz",
            "uq_planschicht_person_helfer",
            "uq_planschicht_person_stamm",
        ]
    );
    // Doppelte Person im Block bleibt verboten, und das Log nennt die Zeile über ihre id.
    sqlx::query("INSERT INTO einsatz_planschicht_person (planschicht_id, helfer_id) VALUES (?, ?)")
        .bind(block)
        .bind(helfer[0])
        .execute(&pool)
        .await
        .expect_err("Person je Block einmal");
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_planschicht_person (planschicht_id, helfer_id) \
             VALUES (?, ?) RETURNING id",
    )
    .bind(block)
    .bind(helfer[1])
    .fetch_one(&pool)
    .await
    .unwrap();
    let im_log: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = ? \
             AND art = 'einsatz_planschicht_person' AND schluessel = ?)",
    )
    .bind(e)
    .bind(neu.to_string())
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(im_log, "Log-Trigger schreibt die id");
}

#[tokio::test]
async fn migration_0313_planung_stand() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 313;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, b) = bild_grundlage(&pool).await;
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let stand: i64 = sqlx::query_scalar("SELECT stand FROM planung WHERE id = ?")
        .bind(planung)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(stand, 0, "Bestand beginnt bei 0");
    sqlx::query("UPDATE planung SET stand = -1 WHERE id = ?")
        .bind(planung)
        .execute(&pool)
        .await
        .expect_err("Stand nie negativ");
}

/// LLH-1612 (design.md D3–D5): der Bestand bleibt unverändert — Stellen `gezaehlt`,
/// Meldungen `meldung`, Personen ohne Haushalt und Kostform; die CHECKs nehmen nur den Satz.
#[tokio::test]
async fn migration_0310_registrierstelle() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 310;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let s: i64 = sqlx::query_scalar(
        "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
             VALUES (?, 'Turnhalle Ost', 'notunterkunft', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let etb: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, 1, 'meldung', 'x', ?, '2026-11-09 10:00:00') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let m: i64 = sqlx::query_scalar(
        "INSERT INTO betreuungsstelle_belegung \
                (stelle_id, einsatz_id, belegt, zeitpunkt_at, erfasst_von_id, etb_eintrag_id) \
             VALUES (?, ?, 12, '2026-11-09 10:00:00', ?, ?) RETURNING id",
    )
    .bind(s)
    .bind(e)
    .bind(b)
    .bind(etb)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let person: (Option<i64>, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT haushalt_id, kostform, unvertraeglichkeiten FROM einsatz_person WHERE id = ?",
    )
    .bind(p)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        person,
        (None, None, None),
        "Person ohne Haushalt und Kostform"
    );
    let art: String = sqlx::query_scalar("SELECT belegungsart FROM betreuungsstelle WHERE id = ?")
        .bind(s)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(art, "gezaehlt");
    let quelle: String =
        sqlx::query_scalar("SELECT quelle FROM betreuungsstelle_belegung WHERE id = ?")
            .bind(m)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(quelle, "meldung");

    let kostform = |wert: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query("UPDATE einsatz_person SET kostform = ? WHERE id = ?")
                .bind(wert)
                .bind(p)
                .execute(&pool)
                .await
        }
    };
    kostform("halal_streng")
        .await
        .expect_err("unbekannte Kostform");
    kostform("saeugling_kleinkind")
        .await
        .expect("Kostform aus dem Satz");
    sqlx::query("UPDATE betreuungsstelle SET belegungsart = 'geschaetzt' WHERE id = ?")
        .bind(s)
        .execute(&pool)
        .await
        .expect_err("unbekannte Belegungsart");

    let h: i64 = sqlx::query_scalar(
        "INSERT INTO haushalt (einsatz_id, nummer, bezugsperson_id, angelegt_von_id) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(p)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO haushalt (einsatz_id, nummer, angelegt_von_id) VALUES (?, 1, ?)")
        .bind(e)
        .bind(b)
        .execute(&pool)
        .await
        .expect_err("Haushaltsnummer je Einsatz eindeutig");
    sqlx::query("UPDATE einsatz_person SET haushalt_id = ? WHERE id = ?")
        .bind(h)
        .bind(p)
        .execute(&pool)
        .await
        .expect("Person im Haushalt");
}

/// LLH-1580 (K1): der Bestand ist keine RTW-Anforderung, die Spalte nimmt nur 0 und 1.
#[tokio::test]
async fn migration_0298_person_rtw_angefordert() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 298;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let p: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    migriere_bis(&pool, VERSION).await;

    let bestand: i64 =
        sqlx::query_scalar("SELECT rtw_angefordert FROM einsatz_person WHERE id = ?")
            .bind(p)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(bestand, 0, "Bestand ist keine RTW-Anforderung");
    let setze = |wert: i64| {
        sqlx::query("UPDATE einsatz_person SET rtw_angefordert = ? WHERE id = ?")
            .bind(wert)
            .bind(p)
            .execute(&pool)
    };
    setze(1).await.expect("1 geht");
    setze(2).await.expect_err("nur 0 und 1");
}

/// i6k6mzed (Migration `stab_presse_entfernen`, design.md D4): Die Migration setzt offene
/// Löschersuchen für einen Medienkontakt auf den Vollzugsstand und löscht danach die Spalte
/// `etb_eintrag.pressemitteilung_id`, `medienkontakt`, `pressemitteilung`,
/// `einsatz_stab_checkliste` und `einsatz_stabsfunktion`, bei eingeschalteten
/// Fremdschlüsseln und mit Daten, die aufeinander zeigen (Aufgabe 1.1: das gebündelte SQLite
/// kann das). Danach schreibt das ETB weiter, `foreign_key_check` ist leer, und alte
/// Einträge bleiben als Text. Die Nummer wandert beim Umlegen (LFH-1014), deshalb über den
/// Namen.
#[tokio::test]
async fn migration_stab_presse_entfernen_loescht_tabellen_und_spalte() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true),
        )
        .await
        .unwrap();
    let alle = sqlx::migrate!("../../migrations");
    let nummer = alle
        .iter()
        .find(|m| m.description == "stab presse entfernen")
        .expect("Migration stab_presse_entfernen")
        .version;
    let vorher: Vec<_> = alle
        .iter()
        .filter(|m| m.version < nummer)
        .cloned()
        .collect();
    Migrator {
        migrations: Cow::Owned(vorher),
        ..Migrator::DEFAULT
    }
    .run(&pool)
    .await
    .expect("Migrationen vor stab_presse_entfernen");
    for sql in [
            "INSERT INTO organisation (id, name) VALUES (1, 'Orga')",
            "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 1, 'Leit', 'leit', 'h')",
            "INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')",
            "INSERT INTO etb_eintrag (id, einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (1, 1, 1, 'meldung', 'Pressemitteilung Nr. 1 freigegeben', 1, '2026-11-08 10:00:00')",
            "INSERT INTO pressemitteilung (id, einsatz_id, vorlage, titel, zeitstand, status, abschnitte, \
             ersteller_id, freigegeben_von_id, freigegeben_at, etb_eintrag_id) \
             VALUES (1, 1, 'freitext', 'PM 1', '2026-11-08 10:00:00', 'freigegeben', '[]', 1, 1, \
             '2026-11-08 10:00:00', 1)",
            // Fortschreibung: ein Verweis der Tabelle auf sich selbst.
            "INSERT INTO pressemitteilung (id, einsatz_id, vorlage, titel, zeitstand, abschnitte, \
             version, vorgaenger_id, ersteller_id) \
             VALUES (2, 1, 'freitext', 'PM 1', '2026-11-08 11:00:00', '[]', 2, 1, 1)",
            "UPDATE etb_eintrag SET pressemitteilung_id = 1 WHERE id = 1",
            "INSERT INTO medienkontakt (id, einsatz_id, art, medium, thema, eingang_at, status, antwort, \
             pressemitteilung_id, angelegt_von_id) \
             VALUES (3, 1, 'anfrage', 'Radio', 'Deich', '2026-11-08 09:00:00', 'beantwortet', 'siehe PM', 1, 1)",
            "INSERT INTO einsatz_stab_checkliste (einsatz_id, punkt, erledigt, erledigt_at, \
             erledigt_von_id, geaendert_von_id) \
             VALUES (1, 'leitstelle_gemeldet', 1, '2026-11-08 09:30:00', 1, 1)",
            "INSERT INTO einsatz_stabsfunktion (einsatz_id, sachgebiet, besetzung_art, bezeichnung, \
             gesetzt_von_id) VALUES (1, 's5', 'extern', 'Pressesprecherin', 1)",
            // Löschersuchen: offen für einen Medienkontakt (wird vollzogen), schon vollzogen,
            // zurückgenommen, und offen für eine Betroffene (bleibt offen).
            "INSERT INTO schwaerzung_antrag (id, einsatz_id, ziel_art, ziel_id, aktenzeichen, \
             beantragt_von, beantragt_at, faellig_at) \
             VALUES (1, 1, 'medienkontakt', 3, 'AZ-1', 1, '2026-11-08 12:00:00', '2026-11-09 12:00:00')",
            "INSERT INTO schwaerzung_antrag (id, einsatz_id, ziel_art, ziel_id, aktenzeichen, \
             beantragt_von, beantragt_at, faellig_at, vollzogen_at) \
             VALUES (2, 1, 'medienkontakt', 4, 'AZ-2', 1, '2026-11-01 12:00:00', '2026-11-02 12:00:00', \
             '2026-11-02 12:05:00')",
            "INSERT INTO schwaerzung_antrag (id, einsatz_id, ziel_art, ziel_id, aktenzeichen, \
             beantragt_von, beantragt_at, faellig_at, zurueckgenommen_at, zurueckgenommen_von) \
             VALUES (3, 1, 'medienkontakt', 5, 'AZ-3', 1, '2026-11-03 12:00:00', '2026-11-04 12:00:00', \
             '2026-11-03 13:00:00', 1)",
            "INSERT INTO schwaerzung_antrag (id, einsatz_id, ziel_art, ziel_id, aktenzeichen, \
             beantragt_von, beantragt_at, faellig_at) \
             VALUES (4, 1, 'betroffene', 9, 'AZ-4', 1, '2026-11-08 12:00:00', '2026-11-09 12:00:00')",
        ] {
            sqlx::query(sql)
                .execute(&pool)
                .await
                .unwrap_or_else(|e| panic!("{sql}: {e}"));
        }

    let start = std::time::Instant::now();
    migrate(&pool)
        .await
        .expect("stab_presse_entfernen läuft durch");
    eprintln!("Migration dauerte {:?}", start.elapsed());

    let tabellen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN \
             ('medienkontakt', 'pressemitteilung', 'einsatz_stab_checkliste', \
              'einsatz_stabsfunktion')",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(tabellen.is_empty(), "Tabellen übrig: {tabellen:?}");
    let spalten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info('etb_eintrag')")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(!spalten.iter().any(|s| s == "pressemitteilung_id"));
    sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (1, 2, 'meldung', 'Deich hält', 1, '2026-11-08 11:00:00')",
    )
    .execute(&pool)
    .await
    .expect("ETB schreibt nach dem Löschen");
    let verletzt: Vec<sqlx::sqlite::SqliteRow> = sqlx::query("PRAGMA foreign_key_check")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty(), "keine verwaisten Fremdschlüssel");
    let alt: String = sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        alt, "Pressemitteilung Nr. 1 freigegeben",
        "der alte Eintrag bleibt als Text"
    );

    let antraege: Vec<(i64, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT id, vollzogen_at, zurueckgenommen_at FROM schwaerzung_antrag ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let (_, vollzogen, zurueck) = &antraege[0];
    assert!(
        vollzogen.as_deref().and_then(crate::zeit::parse).is_some(),
        "das offene Ersuchen für den Medienkontakt gilt als vollzogen: {vollzogen:?}"
    );
    assert_eq!(zurueck, &None);
    assert_eq!(
        antraege[1..],
        [
            (2, Some("2026-11-02 12:05:00".into()), None),
            (3, None, Some("2026-11-03 13:00:00".into())),
            // Andere Ziele berührt die Migration nicht.
            (4, None, None),
        ]
    );
    let version: String = sqlx::query_scalar("SELECT sqlite_version()")
        .fetch_one(&pool)
        .await
        .unwrap();
    eprintln!("SQLite {version}");
}

/// LLH-1816 (Design-Doc D2): Die Migration koppelt die Start-Stichworte bestehender
/// Organisationen nur, wo nichts entschieden ist: exakter Starttext, noch ohne Vorlage, Vorlage
/// mit dem Startnamen in derselben Organisation, kein vom Hub verteilter Vorschlag.
#[tokio::test]
async fn migration_0357_koppelt_start_stichworte_behutsam() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 357;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    // Die Herkunftszeile braucht keine echte Instanzkopplung.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'A'), (2, 'B')")
        .execute(&pool)
        .await
        .unwrap();
    async fn vorlage(pool: &SqlitePool, org: i64, name: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_vorlage (org_id, bezeichnung) VALUES (?, ?) RETURNING id",
        )
        .bind(org)
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
    }
    async fn vorschlag(pool: &SqlitePool, org: i64, text: &str, vorlage: Option<i64>) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_stichwort_vorschlag (org_id, text, vorlage_id) \
             VALUES (?, ?, ?) RETURNING id",
        )
        .bind(org)
        .bind(text)
        .bind(vorlage)
        .fetch_one(pool)
        .await
        .unwrap()
    }
    let manv_a = vorlage(&pool, 1, "MANV").await;
    let klein_a = vorlage(&pool, 1, "Kleinlage").await;
    let manv_b = vorlage(&pool, 2, "MANV").await;
    let manv15 = vorschlag(&pool, 1, "MANV15", None).await;
    let b2 = vorschlag(&pool, 1, "B2", None).await;
    let b3_hand = vorschlag(&pool, 1, "B3", Some(manv_a)).await;
    let uebung = vorschlag(&pool, 1, "Übung", None).await;
    let h1 = vorschlag(&pool, 1, "H1", None).await;
    let b4_ohne_vorlage = vorschlag(&pool, 1, "B4", None).await;
    let manv7_hub = vorschlag(&pool, 1, "MANV7", None).await;
    sqlx::query(
        "INSERT INTO stammdaten_herkunft \
           (kopplung_org_id, org_id, art, fremder_schluessel, lokaler_schluessel) \
         VALUES (1, 1, 'stichwort_vorschlag', 'x', CAST(? AS TEXT))",
    )
    .bind(manv7_hub)
    .execute(&pool)
    .await
    .unwrap();
    let manv50_b = vorschlag(&pool, 2, "MANV50", None).await;

    migriere_bis(&pool, VERSION).await;

    let kopplung = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<i64>>(
                "SELECT vorlage_id FROM einsatz_stichwort_vorschlag WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(kopplung(manv15).await, Some(manv_a));
    assert_eq!(kopplung(b2).await, Some(klein_a));
    assert_eq!(kopplung(b3_hand).await, Some(manv_a), "Handkopplung bleibt");
    assert_eq!(kopplung(uebung).await, None, "Übung bleibt ohne Vorlage");
    assert_eq!(kopplung(h1).await, None, "kein Starttext");
    assert_eq!(kopplung(b4_ohne_vorlage).await, None, "Vorlage fehlt");
    assert_eq!(kopplung(manv7_hub).await, None, "Hub-Zeile bleibt");
    assert_eq!(
        kopplung(manv50_b).await,
        Some(manv_b),
        "nur eigene Organisation"
    );
}

/// LLH-2007 (Review-Befund 1): Die Migration, mit der eine Instanz aufrüstet, setzt die Grenze
/// des Mitarbeit-Nachtrags jeder bestehenden Kopplung auf den Stand des Aufrüstens. Was danach an
/// einer Mitgliedschaft geschieht, wählte jemand, der `mitarbeit` schon kannte.
#[tokio::test]
async fn migration_0366_setzt_die_grenze_bestehender_kopplungen_auf_das_aufruesten() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 365).await;
    sqlx::query(
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand) VALUES (1, 'gegen', 'x', 'Gegenstelle', \
         'wird_gemeldet', 'aktiv')",
    )
    .execute(&pool)
    .await
    .unwrap();
    // Einträge im Änderungslog entstehen über dessen Trigger (ADR-0018), nicht von Hand.
    for sql in [
        "INSERT INTO organisation (id, name) VALUES (1, 'Org')",
        "INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')",
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 1, 'Erika', 'erika', 'hash')",
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
         VALUES (1, 1, 'beobachter')",
        "UPDATE einsatz_mitgliedschaft SET einsatz_rolle = 'mitarbeit'",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    let hoechster: i64 = sqlx::query_scalar("SELECT MAX(stand) FROM einsatz_aenderung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(hoechster > 0, "die Trigger haben ins Log geschrieben");
    migriere_bis(&pool, 366).await;
    let grenze: Option<i64> =
        sqlx::query_scalar("SELECT mitarbeit_grenze_stand FROM instanz_kopplung WHERE id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(grenze, Some(hoechster));
}

/// LLH-2058 (API-Routen englisch, Paket 12): Offene Anträge eines Spiegels tragen die Vorlage
/// ihres Pfads. Nach dem Umbenennen fände der Führer `/meldungen` nicht mehr unter den
/// beantragbaren Erfassungen und lehnte den Antrag als unbekannte Art ab; die Migration zieht
/// die gespeicherte Vorlage auf `/reports` um und lässt alle anderen stehen.
#[tokio::test]
async fn migration_0371_zieht_die_pfadvorlage_offener_antraege_auf_reports_um() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 370).await;
    for sql in [
        "INSERT INTO organisation (id, name) VALUES (1, 'Org')",
        "INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')",
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 1, 'Erika', 'erika', 'hash')",
        "INSERT INTO spiegel_antrag (id, einsatz_id, art, methode, pfad_vorlage, daten, \
         benutzer_id, erfasst_at, geaendert_at) VALUES \
         (1, 1, 'meldung', 'POST', '/api/einsaetze/{id}/meldungen', '{}', 1, 'x', 'x'), \
         (2, 1, 'etb', 'POST', '/api/einsaetze/{id}/etb', '{}', 1, 'x', 'x'), \
         (3, 1, 'person', 'POST', '/api/einsaetze/{id}/persons', '{}', 1, 'x', 'x')",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    migriere_bis(&pool, 371).await;
    let vorlagen: Vec<String> =
        sqlx::query_scalar("SELECT pfad_vorlage FROM spiegel_antrag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        vorlagen,
        [
            "/api/einsaetze/{id}/reports",
            "/api/einsaetze/{id}/etb",
            "/api/einsaetze/{id}/persons",
        ]
    );
}

/// LLH-2056 (Paket 10 von LLH-1979): Ein offener Eintreffen-Antrag eines Spiegels trägt die
/// Vorlage seines Pfads. Nach dem Umbenennen fände der Führer `/bereitstellungsraeume/{bid}/
/// eintreffen` nicht mehr unter den beantragbaren Erfassungen und lehnte den Antrag als
/// unbekannte Art ab; die Migration zieht die Vorlage auf `/staging-areas/{bid}/arrival` um und
/// lässt alle anderen stehen.
#[tokio::test]
async fn migration_0372_zieht_die_pfadvorlage_des_eintreffens_auf_staging_areas_um() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 371).await;
    for sql in [
        "INSERT INTO organisation (id, name) VALUES (1, 'Org')",
        "INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')",
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 1, 'Erika', 'erika', 'hash')",
        "INSERT INTO spiegel_antrag (id, einsatz_id, art, methode, pfad_vorlage, daten, \
         benutzer_id, erfasst_at, geaendert_at) VALUES \
         (1, 1, 'eintreffen', 'POST', '/api/einsaetze/{id}/bereitstellungsraeume/{bid}/eintreffen', '{}', 1, 'x', 'x'), \
         (2, 1, 'etb', 'POST', '/api/einsaetze/{id}/etb', '{}', 1, 'x', 'x'), \
         (3, 1, 'meldung', 'POST', '/api/einsaetze/{id}/reports', '{}', 1, 'x', 'x')",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    migriere_bis(&pool, 372).await;
    let vorlagen: Vec<String> =
        sqlx::query_scalar("SELECT pfad_vorlage FROM spiegel_antrag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        vorlagen,
        [
            "/api/einsaetze/{id}/staging-areas/{bid}/arrival",
            "/api/einsaetze/{id}/etb",
            "/api/einsaetze/{id}/reports",
        ]
    );
}

/// LLH-2061 (Paket 15 von LLH-1979): Das Präfix `/api/einsaetze` heißt jetzt `/api/incidents`.
/// Ein offener Antrag eines Spiegels trägt die Vorlage seines Pfads; ohne Umschreiben fände der
/// Führer sie nicht mehr unter den beantragbaren Erfassungen. Die Migration tauscht nur das Präfix
/// und lässt fremde Vorlagen stehen, auch eine, die bloß mit denselben Buchstaben beginnt.
#[tokio::test]
async fn migration_0375_zieht_das_praefix_der_pfadvorlagen_auf_incidents_um() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 375;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    for sql in [
        "INSERT INTO organisation (id, name) VALUES (1, 'Org')",
        "INSERT INTO einsatz (id, org_id, bezeichnung) VALUES (1, 1, 'Lage')",
        "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 1, 'Erika', 'erika', 'hash')",
        "INSERT INTO spiegel_antrag (id, einsatz_id, art, methode, pfad_vorlage, daten, \
         benutzer_id, erfasst_at, geaendert_at) VALUES \
         (1, 1, 'eintreffen', 'POST', '/api/einsaetze/{id}/staging-areas/{bid}/arrival', '{}', 1, 'x', 'x'), \
         (2, 1, 'etb', 'POST', '/api/einsaetze/{id}/etb', '{}', 1, 'x', 'x'), \
         (3, 1, 'x', 'POST', '/api/einsaetze-alt/{id}', '{}', 1, 'x', 'x'), \
         (4, 1, 'x', 'POST', '/api/fremd/einsaetze/{id}', '{}', 1, 'x', 'x')",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    migriere_bis(&pool, VERSION).await;
    let vorlagen: Vec<String> =
        sqlx::query_scalar("SELECT pfad_vorlage FROM spiegel_antrag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(
        vorlagen,
        [
            "/api/incidents/{id}/staging-areas/{bid}/arrival",
            "/api/incidents/{id}/etb",
            "/api/einsaetze-alt/{id}",
            "/api/fremd/einsaetze/{id}",
        ]
    );
}

/// LLH-1633: Zuordnungstabelle Kennung + Herkunft für Fahrzeuge, Personal und Qualifikationen.
/// Genau ein Ziel, je Art/Org/Herkunft/Kennung höchstens ein Ziel, je Fahrzeug bzw. Person nur eine
/// Kennung je Herkunft (Qualifikationen dürfen Aliasse tragen), Löschen des Ziels kaskadiert.
#[tokio::test]
async fn migration_0374_stammdaten_kennung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 374;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Org')")
        .execute(&pool)
        .await
        .unwrap();
    migriere_bis(&pool, VERSION).await;

    async fn id(pool: &SqlitePool, sql: &'static str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
    }
    let fz1 = id(
        &pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1') RETURNING id",
    )
    .await;
    let fz2 = id(
        &pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 2') RETURNING id",
    )
    .await;
    let p1 = id(
        &pool,
        "INSERT INTO personal (org_id, name) VALUES (1, 'Anna') RETURNING id",
    )
    .await;
    let q1 = id(
        &pool,
        "INSERT INTO qualifikation (org_id, label) VALUES (1, 'Sanitäter') RETURNING id",
    )
    .await;

    let einfuegen = |kennung: &'static str,
                     herkunft: &'static str,
                     fz: Option<i64>,
                     p: Option<i64>,
                     q: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO stammdaten_kennung \
                 (org_id, herkunft, kennung, fahrzeug_id, personal_id, qualifikation_id, angelegt_at) \
                 VALUES (1, ?, ?, ?, ?, ?, '2026-11-24T00:00:00Z')",
            )
            .bind(herkunft)
            .bind(kennung)
            .bind(fz)
            .bind(p)
            .bind(q)
            .execute(&pool)
            .await
        }
    };

    einfuegen("1", "quelle", Some(fz1), Some(p1), None)
        .await
        .expect_err("zwei Ziele verletzen die CHECK-Bedingung");
    einfuegen("1", "quelle", None, None, None)
        .await
        .expect_err("kein Ziel verletzt die CHECK-Bedingung");

    einfuegen("4711", "quelle", Some(fz1), None, None)
        .await
        .unwrap();
    einfuegen("4711", "quelle", Some(fz2), None, None)
        .await
        .expect_err("Kennung je Org, Art und Herkunft nur einmal");
    einfuegen("4711", "quelle", None, Some(p1), None)
        .await
        .expect("gleiche Kennung für Personal ist eine andere Art");
    einfuegen("4711", "quelle", None, None, Some(q1))
        .await
        .expect("gleiche Kennung für Qualifikation ist eine andere Art");

    einfuegen("4712", "quelle", Some(fz1), None, None)
        .await
        .expect_err("je Fahrzeug und Herkunft nur eine Kennung");
    einfuegen("4712", "andere", Some(fz1), None, None)
        .await
        .expect("andere Herkunft am selben Fahrzeug");
    einfuegen("4712", "quelle", None, None, Some(q1))
        .await
        .expect("Qualifikation darf mehrere Kennungen derselben Herkunft tragen");

    let geloescht = sqlx::query("DELETE FROM fahrzeug WHERE id = ?")
        .bind(fz1)
        .execute(&pool)
        .await;
    assert!(
        geloescht.is_err(),
        "ein Fahrzeug mit Kennung hält fest (NO ACTION, Demo-Löschweg behält es)"
    );
}

/// LLH-2424: Die Schichtlänge eines Postens der Planung geht bis 7 Tage (10080 min) statt bis
/// 24 h. Bestehende Werte bleiben, ebenso die übrigen Regeln (mindestens 10 min, volle 5 min).
#[tokio::test]
async fn migration_0425_planung_posten_schichtlaenge_bis_7_tage() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 425;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Org')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO planung (id, org_id, bezeichnung, von, bis) \
             VALUES (1, 1, 'Stadtfest', '2026-11-15 09:00:00', '2026-11-15 18:00:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let posten = |bezeichnung: &'static str, laenge: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO planung_posten (planung_id, bezeichnung, art, schichtlaenge_min) \
                     VALUES (1, ?, 'einheit', ?)",
            )
            .bind(bezeichnung)
            .bind(laenge)
            .execute(&pool)
            .await
        }
    };
    posten("Streife", Some(480)).await.unwrap();
    posten("Wache", None).await.unwrap();
    // Ein Block am Posten: der Spaltentausch darf den Verweis nicht lösen.
    sqlx::query(
        "INSERT INTO planung_schicht (planung_id, posten_id, von, bis) \
             SELECT 1, id, '2026-11-15 09:00:00', '2026-11-15 13:00:00' \
             FROM planung_posten WHERE bezeichnung = 'Streife'",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        posten("Bereitschaft", Some(2880)).await.is_err(),
        "vor der Migration endet die Schichtlänge bei 24 h"
    );

    migriere_bis(&pool, VERSION).await;

    let bestand: Vec<(String, Option<i64>)> = sqlx::query_as(
        "SELECT bezeichnung, schichtlaenge_min FROM planung_posten ORDER BY bezeichnung",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        bestand,
        vec![
            ("Streife".to_string(), Some(480)),
            ("Wache".to_string(), None)
        ]
    );
    let am_posten: Option<String> = sqlx::query_scalar(
        "SELECT p.bezeichnung FROM planung_schicht s JOIN planung_posten p ON p.id = s.posten_id",
    )
    .fetch_optional(&pool)
    .await
    .unwrap();
    assert_eq!(am_posten.as_deref(), Some("Streife"));
    assert!(posten("Bereitschaft", Some(2880)).await.is_ok());
    assert!(posten("Woche", Some(10_080)).await.is_ok());
    assert!(
        posten("Zu lang", Some(10_085)).await.is_err(),
        "über 7 Tage"
    );
    assert!(
        posten("Krumm", Some(1443)).await.is_err(),
        "volle 5 Minuten"
    );
    assert!(posten("Kurz", Some(5)).await.is_err(), "mindestens 10 min");
    let verletzt: Vec<(String,)> = sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert!(verletzt.is_empty(), "{verletzt:?}");
}

/// LLH-1194: höchstens ein offener Schnappschuss je Adapter, nur ein offener trägt Inhalt, Löschen
/// des Adapters kaskadiert; `adapter.vorlegen_erzwingen` steht auf 0.
#[tokio::test]
async fn migration_0380_stammdaten_schnappschuss() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 380;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Org')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO adapter (id, org_id, art, name, intervall_s) VALUES ('a1', 1, 'stammdaten_abruf', 'Abruf', 3600)")
        .execute(&pool)
        .await
        .unwrap();
    migriere_bis(&pool, VERSION).await;

    let erzwingen: i64 =
        sqlx::query_scalar("SELECT vorlegen_erzwingen FROM adapter WHERE id = 'a1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(erzwingen, 0);

    let einfuegen = |id: &'static str, status: &'static str, inhalt: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO stammdaten_schnappschuss (id, org_id, adapter_id, status, fingerabdruck, inhalt, anzahl, abgerufen_at) \
                 VALUES (?, 1, 'a1', ?, 'f', ?, '{}', '2026-11-25T00:00:00Z')",
            )
            .bind(id)
            .bind(status)
            .bind(inhalt)
            .execute(&pool)
            .await
        }
    };
    assert!(einfuegen("s1", "offen", Some("{}")).await.is_ok());
    assert!(
        einfuegen("s2", "offen", Some("{}")).await.is_err(),
        "zweiter offener"
    );
    assert!(
        einfuegen("s3", "offen", None).await.is_err(),
        "offen ohne Inhalt"
    );
    assert!(
        einfuegen("s4", "uebernommen", Some("{}")).await.is_err(),
        "erledigt mit Inhalt"
    );
    assert!(einfuegen("s5", "ersetzt", None).await.is_ok());
    assert!(einfuegen("s6", "unbekannt", None).await.is_err());

    sqlx::query("DELETE FROM adapter WHERE id = 'a1'")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stammdaten_schnappschuss")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "Löschen des Adapters kaskadiert");
}

/// Modus einer Datei ohne Typbits (Unix).
#[cfg(unix)]
fn dateimodus(pfad: &std::path::Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(pfad).unwrap().permissions().mode() & 0o777
}

/// LLH-2189 (QUER-06): Eine neue Datenbank trägt Passwort-Hashes, TOTP-Secrets und
/// Gesundheitsdaten; Hauptdatei und WAL darf nur das Konto des Servers lesen, gleich welche
/// umask der Prozess hat.
#[cfg(unix)]
#[tokio::test]
async fn connect_legt_eine_neue_datenbank_nur_fuer_den_besitzer_an() {
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("neu.db");
    let pool = connect(pfad.to_str().unwrap()).await.unwrap();
    sqlx::query("CREATE TABLE t (x)")
        .execute(&pool)
        .await
        .unwrap();

    assert_eq!(dateimodus(&pfad), 0o600, "Hauptdatei");
    assert_eq!(dateimodus(&dir.path().join("neu.db-wal")), 0o600, "WAL");
}

/// LLH-2189: Die Rechte einer vorhandenen Datenbank bleiben, wie der Betreiber sie gesetzt hat;
/// offene Rechte meldet der Start (`owner_only::open_mode_warning`), er ändert sie nicht.
#[cfg(unix)]
#[tokio::test]
async fn connect_aendert_die_rechte_einer_vorhandenen_datenbank_nicht() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("alt.db");
    drop(connect(pfad.to_str().unwrap()).await.unwrap());
    std::fs::set_permissions(&pfad, std::fs::Permissions::from_mode(0o640)).unwrap();

    let pool = connect(pfad.to_str().unwrap()).await.unwrap();
    sqlx::query("SELECT 1").execute(&pool).await.unwrap();

    assert_eq!(dateimodus(&pfad), 0o640);
}

/// `demo_herkunft` wird für die Übungskonten neu gebaut (LLH-2316, ADR-0164): Zeilen, Spalten,
/// Schlüssel und die Kaskade an `demo_import` bleiben, nur der CHECK kennt `konto` dazu.
#[tokio::test]
async fn migration_0429_baut_demo_herkunft_mit_konto_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 428).await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
             INSERT INTO demo_import (id, org_id, einsatz_id, bericht) VALUES (5, 1, 9, '{}'); \
             INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
                 VALUES (5, 'fahrzeug', 2), (5, 'planung', 1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT import_id, tabelle, datensatz_id FROM demo_herkunft \
                    ORDER BY tabelle, datensatz_id";
    let vorher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "demo_herkunft").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "demo_herkunft").await;

    migriere_bis(&pool, 429).await;

    let nachher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Marke übersteht den Neubau");
    assert_eq!(schema_von(&pool, "demo_herkunft").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "demo_herkunft")
            .await
            .replacen(", 'konto'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im tabelle-CHECK"
    );
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'konto', 7)",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt konto");
    assert!(sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'foo', 1)"
    )
    .execute(&pool)
    .await
    .is_err());
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'demo_herkunft_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM demo_import WHERE id = 5")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_herkunft")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Kaskade an demo_import bleibt");
}

/// `demo_herkunft` wird für mitgebrachte Katalogeinträge neu gebaut (LLH-2533, ADR-0174): Zeilen,
/// Spalten, Schlüssel und die Kaskade an `demo_import` bleiben, nur der CHECK kennt
/// `qualifikation` und `fahrzeug_status` dazu.
#[tokio::test]
async fn migration_0447_baut_demo_herkunft_mit_katalog_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 446).await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
             INSERT INTO demo_import (id, org_id, einsatz_id, bericht) VALUES (5, 1, 9, '{}'); \
             INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
                 VALUES (5, 'fahrzeug', 2), (5, 'konto', 1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT import_id, tabelle, datensatz_id FROM demo_herkunft \
                    ORDER BY tabelle, datensatz_id";
    let vorher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "demo_herkunft").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "demo_herkunft").await;

    migriere_bis(&pool, 447).await;

    let nachher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Marke übersteht den Neubau");
    assert_eq!(schema_von(&pool, "demo_herkunft").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "demo_herkunft").await.replacen(
            ", 'qualifikation', 'fahrzeug_status'",
            "",
            1
        ),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im tabelle-CHECK"
    );
    for tabelle in ["qualifikation", "fahrzeug_status"] {
        sqlx::query(
            "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, ?, 7)",
        )
        .bind(tabelle)
        .execute(&pool)
        .await
        .unwrap_or_else(|e| panic!("der neue CHECK nimmt {tabelle}: {e}"));
    }
    assert!(sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'foo', 1)"
    )
    .execute(&pool)
    .await
    .is_err());
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'demo_herkunft_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM demo_import WHERE id = 5")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_herkunft")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Kaskade an demo_import bleibt");
}

/// LLH-2551: der Neubau von `org_externe_stelle` (Art `krankenhaus`, Fachrichtungen, Ort) behält
/// Zeilen, ids und Markierung, die Kanäle hängen danach wieder an der Stelle (Kaskade), und Index
/// und Verteilungs-Trigger stehen wieder.
#[tokio::test]
async fn migration_0451_baut_externe_stelle_mit_krankenhaus_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 449).await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
         INSERT INTO org_externe_stelle (id, org_id, bezeichnung, art, rufnummer, zustaendig) \
             VALUES (7, 1, 'ILS Nord', 'leitstelle', '112', 1), (8, 1, 'Polizei', 'polizei', NULL, 0); \
         INSERT INTO org_externe_stelle_kanal (org_id, externe_stelle_id, kanal, adresse) \
             VALUES (1, 7, 'email', 'lage@ils.example');",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, bezeichnung, art, rufnummer, aktiv, zustaendig FROM org_externe_stelle \
                ORDER BY id";
    type Zeile = (i64, String, String, Option<String>, i64, i64);
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    migriere_bis(&pool, 451).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Stelle übersteht den Neubau");
    let neu: (Option<String>, Option<String>) =
        sqlx::query_as("SELECT fachrichtungen, ort FROM org_externe_stelle WHERE id = 7")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(neu, (None, None));
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'org_externe_stelle_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    let verstoesse: Vec<(String,)> =
        sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(verstoesse.is_empty(), "{verstoesse:?}");
    for name in [
        "idx_org_externe_stelle_zustaendig",
        "org_externe_stelle_log_i",
        "org_externe_stelle_log_u",
        "org_externe_stelle_log_d",
        "org_externe_stelle_schutz_u",
        "org_externe_stelle_schutz_d",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE name = ? AND tbl_name = 'org_externe_stelle'",
        )
        .bind(name)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{name} fehlt nach dem Neubau");
    }
    // Die Markierung bleibt einmalig je Org.
    assert!(sqlx::query(
        "INSERT INTO org_externe_stelle (org_id, bezeichnung, art, zustaendig) \
         VALUES (1, 'ILS Süd', 'leitstelle', 1)"
    )
    .execute(&pool)
    .await
    .is_err());
    // Krankenhaus mit Fachrichtungen und Ort; der Log-Trigger meldet es zur Verteilung.
    sqlx::query(
        "INSERT INTO org_externe_stelle (id, org_id, bezeichnung, art, fachrichtungen, ort) \
         VALUES (9, 1, 'Klinikum', 'krankenhaus', '[\"kinder\"]', 'Musterstadt')",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt ein Krankenhaus");
    let geloggt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM stammdaten_aenderung \
         WHERE org_id = 1 AND art = 'externe_stelle' AND schluessel = '9'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(geloggt, 1);
    for sql in [
        "INSERT INTO org_externe_stelle (org_id, bezeichnung, art, ort) VALUES (1, 'A', 'behoerde', 'X')",
        "INSERT INTO org_externe_stelle (org_id, bezeichnung, art, fachrichtungen) \
         VALUES (1, 'B', 'sonstige', '[\"kinder\"]')",
        "INSERT INTO org_externe_stelle (org_id, bezeichnung, art, fachrichtungen) \
         VALUES (1, 'C', 'krankenhaus', 'kinder')",
        "INSERT INTO org_externe_stelle (org_id, bezeichnung, art) VALUES (1, 'D', 'feuerwehr')",
    ] {
        assert!(
            sqlx::query(sql).execute(&pool).await.is_err(),
            "der CHECK lehnt ab: {sql}"
        );
    }
    // Die Kanäle hängen wieder an der Stelle: die Kaskade greift.
    sqlx::query("DELETE FROM org_externe_stelle WHERE id = 7")
        .execute(&pool)
        .await
        .unwrap();
    let kanaele: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM org_externe_stelle_kanal")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(kanaele, 0, "ON DELETE CASCADE nach dem Neubau");
}

/// LLH-2552: die Marke „aus Sichtung“ kommt aus dem jüngsten Stand (Erfassungszeit, dann id) in
/// den Cache der Person; ohne Dringlichkeit im Cache bleibt sie leer.
#[tokio::test]
async fn migration_0452_holt_die_marke_aus_sichtung_in_den_cache() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 452;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let mut personen = Vec::new();
    for (nr, dringlichkeit) in [(1, Some(1)), (2, None)] {
        let p: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von, \
                 transport_pzc_dringlichkeit) VALUES (?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(e)
        .bind(nr)
        .bind(b)
        .bind(b)
        .bind(dringlichkeit)
        .fetch_one(&pool)
        .await
        .unwrap();
        personen.push(p);
    }
    // Person 1: der jüngere Stand (später erfasst, früher gespeichert) trägt die Marke.
    for (person, zeit, marke) in [
        (personen[0], "2026-12-09 10:05:00", Some(1)),
        (personen[0], "2026-12-09 10:00:00", Some(0)),
        (personen[1], "2026-12-09 10:00:00", Some(1)),
    ] {
        sqlx::query(
            "INSERT INTO person_transport (einsatz_id, person_id, pzc_dringlichkeit, \
                 pzc_dringlichkeit_aus_sk, zeitpunkt_at, erfasst_at, erfasst_von) \
             VALUES (?, ?, 1, ?, ?, ?, ?)",
        )
        .bind(e)
        .bind(person)
        .bind(marke)
        .bind(zeit)
        .bind(zeit)
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    }
    migriere_bis(&pool, VERSION).await;

    let marken: Vec<(Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT transport_pzc_dringlichkeit_aus_sk, transport_zielklinik FROM einsatz_person \
         ORDER BY registrier_nr",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(marken, [(Some(1), None), (None, None)]);
}

/// LLH-2582: Zeichnungen der Planung gehen mit der Planung; nur die vier reinen Zeichnungstypen.
#[tokio::test]
async fn migration_0461_planung_zeichnung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 461;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, b) = bild_grundlage(&pool).await;
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let linie = r#"{"type":"LineString","coordinates":[[10.0,51.0],[10.1,51.1]]}"#;
    sqlx::query(
        "INSERT INTO planung_zone (planung_id, typ, geometrie_typ, geometrie, erstellt_von) \
             VALUES (?, 'absperrgrenze', 'LineString', ?, ?)",
    )
    .bind(planung)
    .bind(linie)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Zone an der Planung");
    sqlx::query(
        "INSERT INTO planung_zone (planung_id, typ, geometrie_typ, geometrie) \
             VALUES (?, 'gefahrengebiet', 'LineString', ?)",
    )
    .bind(planung)
    .bind(linie)
    .execute(&pool)
    .await
    .expect_err("Gefahrengebiet nur im Einsatz");
    sqlx::query(
        "INSERT INTO planung_zeichen (planung_id, lat, lon, zeichen_spec, erstellt_von) \
             VALUES (?, 51.0, 10.0, '{}', ?)",
    )
    .bind(planung)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Zeichen an der Planung");
    sqlx::query(
        "INSERT INTO planung_zeichen (planung_id, lat, lon, zeichen_spec) \
             VALUES (9999, 51.0, 10.0, '{}')",
    )
    .execute(&pool)
    .await
    .expect_err("nur an einer Planung");

    sqlx::query("DELETE FROM planung WHERE id = ?")
        .bind(planung)
        .execute(&pool)
        .await
        .unwrap();
    let rest: (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM planung_zone), (SELECT COUNT(*) FROM planung_zeichen)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, (0, 0), "gehen mit der Planung");
}

/// LLH-2583: Skizzen gehen mit ihrem Ersteller, Zeichnungen mit der Skizze; nur die vier reinen
/// Zeichnungstypen, `geteilt` nur 0 oder 1.
#[tokio::test]
async fn migration_0465_skizze() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 465;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, b) = bild_grundlage(&pool).await;

    migriere_bis(&pool, VERSION).await;

    let skizze: i64 = sqlx::query_scalar(
        "INSERT INTO skizze (org_id, name, erstellt_von) VALUES (1, 'Stadtfest', ?) RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .expect("Skizze eines Kontos");
    let geteilt: i64 = sqlx::query_scalar("SELECT geteilt FROM skizze WHERE id = ?")
        .bind(skizze)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(geteilt, 0, "privat, bis jemand teilt");
    sqlx::query("UPDATE skizze SET geteilt = 2 WHERE id = ?")
        .bind(skizze)
        .execute(&pool)
        .await
        .expect_err("geteilt ist 0 oder 1");

    let linie = r#"{"type":"LineString","coordinates":[[10.0,51.0],[10.1,51.1]]}"#;
    sqlx::query(
        "INSERT INTO skizze_zone (skizze_id, typ, geometrie_typ, geometrie, erstellt_von) \
             VALUES (?, 'absperrgrenze', 'LineString', ?, ?)",
    )
    .bind(skizze)
    .bind(linie)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Zone an der Skizze");
    sqlx::query(
        "INSERT INTO skizze_zone (skizze_id, typ, geometrie_typ, geometrie) \
             VALUES (?, 'evakuierungsbezirk', 'Polygon', ?)",
    )
    .bind(skizze)
    .bind(linie)
    .execute(&pool)
    .await
    .expect_err("Bezirk nur im Einsatz");
    sqlx::query(
        "INSERT INTO skizze_zeichen (skizze_id, lat, lon, zeichen_spec, erstellt_von) \
             VALUES (?, 51.0, 10.0, '{}', ?)",
    )
    .bind(skizze)
    .bind(b)
    .execute(&pool)
    .await
    .expect("Zeichen an der Skizze");
    sqlx::query(
        "INSERT INTO skizze_zeichen (skizze_id, lat, lon, zeichen_spec) \
             VALUES (9999, 51.0, 10.0, '{}')",
    )
    .execute(&pool)
    .await
    .expect_err("nur an einer Skizze");

    sqlx::query("DELETE FROM benutzer WHERE id = ?")
        .bind(b)
        .execute(&pool)
        .await
        .expect("Konto lässt sich trotz Skizze löschen");
    let rest: (i64, i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM skizze), (SELECT COUNT(*) FROM skizze_zone), \
             (SELECT COUNT(*) FROM skizze_zeichen)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, (0, 0, 0), "gehen mit dem Ersteller");
}

/// LLH-2573: der Neubau von `helfer_alarm_empfaenger` behält jede Zeile samt Antwort und holt den
/// Namen aus dem Gerät; ein entferntes Gerät lässt seine Zeile mit `geraet_id` NULL stehen.
#[tokio::test]
async fn migration_0466_helfer_alarm_empfaenger_bleibt() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 466;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let geraet = |hash: &'static str, name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
                   geteilt, zustand, beantragt_at) \
                 VALUES (1, ?, ?, '', 0, 'freigeschaltet', 'jetzt') RETURNING id",
            )
            .bind(hash)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let kim = geraet("k", "Kim").await;
    let jo = geraet("j", "Jo").await;
    let alarm: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_alarm (einsatz_id, org_id, ausgeloest_von, ausgeloest_at) \
         VALUES (?, 1, ?, 'jetzt') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO helfer_alarm_empfaenger (alarm_id, geraet_id, erreichbar, antwort, minuten) \
         VALUES (?1, ?2, 1, 'coming_in', 10), (?1, ?3, 0, NULL, NULL)",
    )
    .bind(alarm)
    .bind(kim)
    .bind(jo)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let zeilen: Vec<(Option<i64>, String, i64, Option<String>, Option<i64>)> = sqlx::query_as(
        "SELECT geraet_id, geraet_name, erreichbar, antwort, minuten \
         FROM helfer_alarm_empfaenger ORDER BY geraet_name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            (Some(jo), "Jo".into(), 0, None, None),
            (
                Some(kim),
                "Kim".into(),
                1,
                Some("coming_in".into()),
                Some(10)
            ),
        ]
    );

    sqlx::query("DELETE FROM helfer_geraet WHERE id = ?")
        .bind(kim)
        .execute(&pool)
        .await
        .expect("Gerät lässt sich entfernen");
    let bleibt: (Option<i64>, String, Option<String>) = sqlx::query_as(
        "SELECT geraet_id, geraet_name, antwort FROM helfer_alarm_empfaenger \
         WHERE geraet_name = 'Kim'",
    )
    .fetch_one(&pool)
    .await
    .expect("Zeile bleibt");
    assert_eq!(bleibt, (None, "Kim".into(), Some("coming_in".into())));

    sqlx::query(
        "INSERT INTO helfer_alarm_empfaenger (alarm_id, geraet_id, geraet_name, erreichbar) \
         VALUES (?, ?, 'Jo', 1)",
    )
    .bind(alarm)
    .bind(jo)
    .execute(&pool)
    .await
    .expect_err("ein Gerät je Alarm einmal");

    sqlx::query("DELETE FROM helfer_alarm WHERE id = ?")
        .bind(alarm)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_alarm_empfaenger")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "gehen mit dem Alarm");
}

/// LLH-2579: der Neubau von `demo_herkunft` behält jede Marke, die DDL unterscheidet sich nur im
/// tabelle-CHECK, der jetzt `zeichen_begriff` nimmt.
#[tokio::test]
async fn migration_0463_baut_demo_herkunft_mit_zeichen_begriff_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 462).await;
    sqlx::raw_sql(
        "INSERT INTO organisation (id, name) VALUES (1, 'Orga'); \
             INSERT INTO demo_import (id, org_id, einsatz_id, bericht) VALUES (5, 1, 9, '{}'); \
             INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
                 VALUES (5, 'fahrzeug', 2), (5, 'qualifikation', 3), (5, 'fahrzeug_status', 4);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT import_id, tabelle, datensatz_id FROM demo_herkunft \
                    ORDER BY tabelle, datensatz_id";
    let vorher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let schema_vorher = schema_von(&pool, "demo_herkunft").await;
    let ddl_vorher = ddl_ohne_namen(&pool, "demo_herkunft").await;

    migriere_bis(&pool, 463).await;

    let nachher: Vec<(i64, String, i64)> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jede Marke übersteht den Neubau");
    assert_eq!(schema_von(&pool, "demo_herkunft").await, schema_vorher);
    assert_eq!(
        ddl_ohne_namen(&pool, "demo_herkunft")
            .await
            .replacen(", 'zeichen_begriff'", "", 1),
        ddl_vorher,
        "die DDL unterscheidet sich ausschließlich im tabelle-CHECK"
    );
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
         VALUES (5, 'zeichen_begriff', 7)",
    )
    .execute(&pool)
    .await
    .expect("der neue CHECK nimmt zeichen_begriff");
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'demo_herkunft_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    sqlx::query("DELETE FROM demo_import WHERE id = 5")
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_herkunft")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "die Kaskade an demo_import bleibt");
}

/// LLH-2156: Der Ausgang der Vermittlung kennt die Meldungsart `frei`; der Neubau behält Zeilen,
/// Sequenz und Indizes, unbekannte Arten bleiben abgewiesen.
#[tokio::test]
async fn migration_0467_helfer_vermittlung_frei() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 467;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand) VALUES (1, 'gegen', 'x', 'Gegenstelle', \
         'wird_gemeldet', 'aktiv')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let einfuegen = |art: &'static str| {
        sqlx::query(
            "INSERT INTO helfer_vermittlung_ausgang \
             (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
             VALUES (1, ?, 7, 'k', ?, '{}')",
        )
        .bind(e)
        .bind(art)
    };
    einfuegen("quittung").execute(&pool).await.unwrap();
    einfuegen("raus").execute(&pool).await.unwrap();
    einfuegen("frei")
        .execute(&pool)
        .await
        .expect_err("vorher unbekannt");
    // Die höchste Zeile ist gelöscht: die Sequenz darf ihre id nicht erneut vergeben.
    sqlx::query("DELETE FROM helfer_vermittlung_ausgang WHERE art = 'raus'")
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, VERSION).await;

    let alt: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, art FROM helfer_vermittlung_ausgang ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(alt, vec![(1, "quittung".to_owned())], "Zeilen bleiben");
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         VALUES (1, ?, 7, 'k', 'frei', '{}') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .expect("frei ist eine Meldungsart");
    assert_eq!(neu, 3, "die Sequenz zählt weiter");
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         VALUES (1, ?, 7, 'k', 'erledigt', '{}')",
    )
    .bind(e)
    .execute(&pool)
    .await
    .expect_err("unbekannte Arten bleiben abgewiesen");
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' \
         AND tbl_name = 'helfer_vermittlung_ausgang' AND name LIKE 'idx_%' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indizes,
        vec![
            "idx_helfer_vermittlung_ausgang_einsatz".to_owned(),
            "idx_helfer_vermittlung_ausgang_kopplung".to_owned()
        ]
    );
}

/// LLH-2604 (ADR-0183): Fassungen der Fernmeldepläne. Nummer je Einsatz eindeutig, mindestens
/// ein Plan, Ausschnitt nur `ab-<id>` und nur mit Bezeichnung.
#[tokio::test]
async fn migration_0470_fernmelde_fassung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 470;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;

    migriere_bis(&pool, VERSION).await;

    let einfuegen = |nummer: i64,
                     plaene: (i64, i64, i64),
                     ausschnitt: Option<&'static str>,
                     name: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO fernmelde_fassung (einsatz_id, nummer, gueltig_ab, plan_kommunikation, \
                 plan_funk, plan_skizze, ausschnitt, ausschnitt_name, luecken, stand_at, \
                 schema_version, daten, erstellt_von) \
                 VALUES (?, ?, '2026-12-14 13:45:00', ?, ?, ?, ?, ?, 0, '2026-12-14 13:45:00', 1, '{}', ?)",
            )
            .bind(e)
            .bind(nummer)
            .bind(plaene.0)
            .bind(plaene.1)
            .bind(plaene.2)
            .bind(ausschnitt)
            .bind(name)
            .bind(b)
            .execute(&pool)
            .await
        }
    };
    einfuegen(1, (1, 1, 0), None, None)
        .await
        .expect("Gesamtfassung");
    einfuegen(2, (0, 1, 0), Some("ab-12"), Some("EA 1"))
        .await
        .expect("Fassung eines Abschnitts");
    einfuegen(2, (1, 0, 0), None, None)
        .await
        .expect_err("Nummer je Einsatz eindeutig");
    einfuegen(3, (0, 0, 0), None, None)
        .await
        .expect_err("mindestens ein Plan");
    einfuegen(3, (1, 0, 0), Some("eh-3"), Some("x"))
        .await
        .expect_err("Ausschnitt nur ab-<id>");
    einfuegen(3, (1, 0, 0), Some("ab-3"), None)
        .await
        .expect_err("Ausschnitt nur mit Bezeichnung");
    let aenderungen: String =
        sqlx::query_scalar("SELECT aenderungen FROM fernmelde_fassung WHERE nummer = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aenderungen, "[]");
}

/// LLH-2509: Verlauf der Wetterwarnungen je Einsatz. Kennung je Einsatz eindeutig, Stufe nur aus
/// dem Katalog, die Zeilen gehen mit dem Einsatz.
#[tokio::test]
async fn migration_0476_einsatz_wetterwarnung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 476;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _) = bild_grundlage(&pool).await;

    migriere_bis(&pool, VERSION).await;

    let einfuegen = |kennung: &'static str, stufe: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO einsatz_wetterwarnung (einsatz_id, kennung, stufe, ereignis, \
                 ueberschrift, gesehen_at) VALUES (?, ?, ?, 'STURMBÖEN', \
                 'Amtliche WARNUNG vor STURMBÖEN', '2026-12-19 08:00:00')",
            )
            .bind(e)
            .bind(kennung)
            .bind(stufe)
            .execute(&pool)
            .await
        }
    };
    einfuegen("a", "maessig").await.expect("Warnung");
    einfuegen("a", "schwer")
        .await
        .expect_err("Kennung je Einsatz eindeutig");
    einfuegen("b", "rot")
        .await
        .expect_err("Stufe aus dem Katalog");
    einfuegen("", "gering")
        .await
        .expect_err("Kennung nicht leer");
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_wetterwarnung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "geht mit dem Einsatz");
}

/// LLH-1192 Teil 3: Der Neubau von `einsatzvorschlag` für Veranstaltungen behält jeden Vorschlag
/// und hängt Meldungen, Hinweise und ähnliche Vorschläge wieder an dieselbe Tabelle.
#[tokio::test]
async fn migration_0482_baut_einsatzvorschlag_fuer_veranstaltungen_neu() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 481).await;
    let (einsatz, benutzer) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatzvorschlag (id, org_id, quelle_art, zugang_id, quelle_name, profil, \
         external_id, stichwort, einsatz_id, letzte_meldung_at, angelegt_at) VALUES \
         (1, 1, 'einwurf', 'z1', 'Leitstelle', 'boswatch', 'E1', 'TH 1', NULL, \
          '2026-12-24 10:00:00', '2026-12-24 10:00:00'), \
         (2, 1, 'maschine', 'm1', 'ELS', 'normalform', NULL, 'B 2', ?, \
          '2026-12-24 10:00:00', '2026-12-24 10:00:00')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(
        "UPDATE einsatzvorschlag SET aehnlich_id = 1 WHERE id = 2; \
         INSERT INTO alarmmeldung (id, org_id, zugang_id, inhalt_hash, rohdaten, empfangen_at, \
             vorschlag_id, deutung) \
             VALUES (5, 1, 'z1', 'h', '{}', '2026-12-24 10:00:00', 1, 'vorschlag');",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO benachrichtigung (einsatzvorschlag_id, benutzer_id, art, stufe, bezug_typ, \
         bezug_id, erstellt_at) VALUES (1, ?, 'einsatzvorschlag', 'hinweis', \
         'einsatzvorschlag', 1, '2026-12-24 10:00:00')",
    )
    .bind(benutzer)
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, quelle_art, zugang_id, profil, external_id, stichwort, einsatz_id, \
                aehnlich_id FROM einsatzvorschlag ORDER BY id";
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
    );
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();

    migriere_bis(&pool, 482).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jeder Vorschlag übersteht den Neubau");
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'einsatzvorschlag_neu'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    let verstoesse: Vec<(String,)> =
        sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(verstoesse.is_empty(), "{verstoesse:?}");
    for name in [
        "idx_einsatzvorschlag_kennung",
        "idx_einsatzvorschlag_offen",
        "idx_einsatzvorschlag_geschlossen",
        "idx_einsatzvorschlag_einsatz",
        "idx_einsatzvorschlag_aehnlich",
        "idx_einsatzvorschlag_ende",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE name = ? AND tbl_name = 'einsatzvorschlag'",
        )
        .bind(name)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{name} fehlt nach dem Neubau");
    }

    // Eine Veranstaltung: ohne Profil, mit Name, Art, Zeitraum, Kennung und Fingerabdruck.
    let veranstaltung = "INSERT INTO einsatzvorschlag (org_id, quelle_art, zugang_id, \
        quelle_name, profil, external_id, bezeichnung, veranstaltung_art, beginn_geplant_at, \
        ende_geplant_at, quelle_fingerabdruck, letzte_meldung_at, angelegt_at) VALUES \
        (1, 'veranstaltung', 'a1', 'Veranstaltungen', ?, 'v1', 'Stadtfest', 'sanitaetsdienst', \
         '2026-12-28 09:00:00', '2026-12-28 18:00:00', 'fp', '2026-12-24 10:00:00', \
         '2026-12-24 10:00:00')";
    assert!(sqlx::query(veranstaltung)
        .bind(None::<String>)
        .execute(&pool)
        .await
        .is_ok());
    assert!(
        sqlx::query(veranstaltung)
            .bind("normalform")
            .execute(&pool)
            .await
            .is_err(),
        "eine Veranstaltung hat kein Profil"
    );
    assert!(
        sqlx::query("UPDATE einsatzvorschlag SET bezeichnung = 'Stadtfest' WHERE id = 1")
            .execute(&pool)
            .await
            .is_err(),
        "ein Alarm hat keine Felder einer Veranstaltung"
    );

    // Die Verweise greifen wieder: Hinweis fällt mit, Meldung und ähnlicher Vorschlag verlieren
    // nur den Bezug.
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatzvorschlag WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let hinweise: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(hinweise, 0);
    let meldung: Option<i64> =
        sqlx::query_scalar("SELECT vorschlag_id FROM alarmmeldung WHERE id = 5")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(meldung, None);
    let aehnlich: Option<i64> =
        sqlx::query_scalar("SELECT aehnlich_id FROM einsatzvorschlag WHERE id = 2")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aehnlich, None);
}

/// LLH-1193: 0485 öffnet `einsatzvorschlag` für Adapter, die Alarme abrufen (Quelle `adapter`,
/// Profile `divera` und `postfach`), gibt `adapter` die Freigabe des Aufgabenträgers und
/// `admin_audit` die zwei Aktionen dazu. Jeder Vorschlag und jede Audit-Zeile übersteht den
/// Neubau.
#[tokio::test]
async fn migration_0485_oeffnet_einsatzvorschlag_fuer_adapter() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 484).await;
    let (einsatz, benutzer) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatzvorschlag (id, org_id, quelle_art, zugang_id, quelle_name, profil, \
         external_id, stichwort, einsatz_id, letzte_meldung_at, angelegt_at) VALUES \
         (1, 1, 'einwurf', 'z1', 'Leitstelle', 'boswatch', 'E1', 'TH 1', NULL, \
          '2026-12-24 10:00:00', '2026-12-24 10:00:00'), \
         (2, 1, 'maschine', 'm1', 'ELS', 'normalform', NULL, 'B 2', ?, \
          '2026-12-24 10:00:00', '2026-12-24 10:00:00')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(
        "UPDATE einsatzvorschlag SET aehnlich_id = 1 WHERE id = 2; \
         INSERT INTO alarmmeldung (id, org_id, zugang_id, inhalt_hash, rohdaten, empfangen_at, \
             vorschlag_id, deutung) \
             VALUES (5, 1, 'z1', 'h', '{}', '2026-12-24 10:00:00', 1, 'vorschlag'); \
         INSERT INTO adapter (id, org_id, art, name, intervall_s) \
             VALUES ('d1', 1, 'divera', 'Divera', 60); \
         INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, ziel, org_id) \
             VALUES ('2026-12-24 10:00:00', 'adapter_angelegt', NULL, 'Divera', 1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let alle = "SELECT id, quelle_art, zugang_id, profil, external_id, stichwort, einsatz_id, \
                aehnlich_id FROM einsatzvorschlag ORDER BY id";
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<i64>,
    );
    let vorher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    let audit = "SELECT id, aktion, ziel FROM admin_audit ORDER BY id";
    let audit_vorher: Vec<(i64, String, String)> =
        sqlx::query_as(audit).fetch_all(&pool).await.unwrap();

    migriere_bis(&pool, 485).await;

    let nachher: Vec<Zeile> = sqlx::query_as(alle).fetch_all(&pool).await.unwrap();
    assert_eq!(nachher, vorher, "jeder Vorschlag übersteht den Neubau");
    let audit_nachher: Vec<(i64, String, String)> =
        sqlx::query_as(audit).fetch_all(&pool).await.unwrap();
    assert_eq!(
        audit_nachher, audit_vorher,
        "jede Audit-Zeile übersteht den Neubau"
    );
    let reste: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master \
         WHERE name IN ('einsatzvorschlag_neu', 'admin_audit_neu')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabellen");
    let verstoesse: Vec<(String,)> =
        sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert!(verstoesse.is_empty(), "{verstoesse:?}");
    for name in [
        "idx_einsatzvorschlag_kennung",
        "idx_einsatzvorschlag_offen",
        "idx_einsatzvorschlag_geschlossen",
        "idx_einsatzvorschlag_einsatz",
        "idx_einsatzvorschlag_aehnlich",
        "idx_einsatzvorschlag_ende",
    ] {
        let da: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE name = ? AND tbl_name = 'einsatzvorschlag'",
        )
        .bind(name)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(da, 1, "{name} fehlt nach dem Neubau");
    }

    // Ein Alarm eines Adapters: Quelle `adapter`, Profil = Code der Art.
    let alarm = "INSERT INTO einsatzvorschlag (org_id, quelle_art, zugang_id, quelle_name, \
        profil, external_id, stichwort, letzte_meldung_at, angelegt_at) VALUES \
        (1, 'adapter', 'd1', 'Divera', ?, ?, 'B 3', '2026-12-24 10:00:00', \
         '2026-12-24 10:00:00')";
    for (profil, kennung) in [("divera", "A1"), ("postfach", "A2")] {
        sqlx::query(alarm)
            .bind(profil)
            .bind(kennung)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("der neue CHECK nimmt {profil}: {e}"));
    }
    assert!(
        sqlx::query(alarm)
            .bind("pager")
            .bind("A3")
            .execute(&pool)
            .await
            .is_err(),
        "unbekanntes Profil"
    );

    // Die Freigabe am Adapter; wer sie vermerkt hat, darf gehen.
    sqlx::query(
        "UPDATE adapter SET freigabe_stelle = 'Leitstelle Musterkreis', \
         freigabe_am = '2026-12-20', freigabe_vermerkt_von = ?, \
         freigabe_vermerkt_at = '2026-12-24 10:00:00' WHERE id = 'd1'",
    )
    .bind(benutzer)
    .execute(&pool)
    .await
    .unwrap();
    for aktion in ["adapter_freigabe_vermerkt", "adapter_freigabe_entfernt"] {
        sqlx::query("INSERT INTO admin_audit (aktion, ziel) VALUES (?, 'Divera')")
            .bind(aktion)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("der neue CHECK nimmt {aktion}: {e}"));
    }
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatzvorschlag WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let meldung: Option<i64> =
        sqlx::query_scalar("SELECT vorschlag_id FROM alarmmeldung WHERE id = 5")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(meldung, None, "die Meldung verliert nur den Bezug");
    let fk: Vec<(String, String)> = sqlx::query_as(
        "SELECT \"table\", on_delete FROM pragma_foreign_key_list('adapter') \
         WHERE \"from\" = 'freigabe_vermerkt_von'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(fk, vec![("benutzer".to_string(), "SET NULL".to_string())]);
}

/// LLH-2715: Übung je Einsatz. Zustand aus dem Katalog, `laeuft_seit` genau bei `laeuft`,
/// höchstens eine nicht beendete Übung je Einsatz, nach dem Ende eine neue; die Zeilen gehen mit
/// dem Einsatz. Der Org-Schalter `trainingsmodus` steht nach der Migration auf an.
#[tokio::test]
async fn migration_0490_uebung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 490;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _) = bild_grundlage(&pool).await;
    sqlx::query("INSERT INTO org_einstellungen (org_id) VALUES (1)")
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, VERSION).await;

    let schalter: i64 =
        sqlx::query_scalar("SELECT trainingsmodus FROM org_einstellungen WHERE org_id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(schalter, 1, "Trainingsmodus ist von Haus aus an");

    let einfuegen = |sql: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(sql).bind(e).execute(&pool).await }
    };
    einfuegen("INSERT INTO uebung (einsatz_id, zustand) VALUES (?, 'gestoppt')")
        .await
        .expect_err("Zustand aus dem Katalog");
    einfuegen("INSERT INTO uebung (einsatz_id, zustand) VALUES (?, 'laeuft')")
        .await
        .expect_err("läuft nur mit laeuft_seit");
    einfuegen(
        "INSERT INTO uebung (einsatz_id, zustand, laeuft_seit) \
         VALUES (?, 'pausiert', '2026-12-28 12:00:00')",
    )
    .await
    .expect_err("laeuft_seit nur bei läuft");
    einfuegen("INSERT INTO uebung (einsatz_id, zustand) VALUES (?, 'beendet')")
        .await
        .expect_err("beendet nur mit Zeitpunkt und Grund");
    einfuegen("INSERT INTO uebung (einsatz_id) VALUES (?)")
        .await
        .expect("vorbereitete Übung");
    einfuegen("INSERT INTO uebung (einsatz_id) VALUES (?)")
        .await
        .expect_err("höchstens eine nicht beendete Übung je Einsatz");
    sqlx::query(
        "UPDATE uebung SET zustand = 'beendet', beendet_at = '2026-12-28 13:00:00', \
         beendet_grund = 'manuell' WHERE einsatz_id = ?",
    )
    .bind(e)
    .execute(&pool)
    .await
    .unwrap();
    einfuegen("INSERT INTO uebung (einsatz_id) VALUES (?)")
        .await
        .expect("nach dem Ende ein zweiter Durchgang");

    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uebung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rest, 0, "geht mit dem Einsatz");
}

// Migration 0491 (LLH-2716): Drehbücher der Org, Abschrift in der Übung, Rollen und Einlagen.
#[tokio::test]
async fn migration_0491_uebung_drehbuch() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 491;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query("INSERT INTO demo_import (id, org_id, einsatz_id, bericht) VALUES (5, 1, ?, '{}')")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'fahrzeug', 2)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, VERSION).await;

    let ausfuehren = |sql: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(sql).execute(&pool).await }
    };
    // Drehbücher: Titel je Org eindeutig, Groß/klein egal; Inhalt ist JSON.
    ausfuehren(
        "INSERT INTO uebung_drehbuch (org_id, bezeichnung, inhalt) VALUES (1, 'Starkregen', '{}')",
    )
    .await
    .expect("Drehbuch");
    ausfuehren(
        "INSERT INTO uebung_drehbuch (org_id, bezeichnung, inhalt) VALUES (1, 'STARKREGEN', '{}')",
    )
    .await
    .expect_err("Titel je Org eindeutig");
    ausfuehren(
        "INSERT INTO uebung_drehbuch (org_id, bezeichnung, inhalt) VALUES (1, 'Kaputt', '{')",
    )
    .await
    .expect_err("Inhalt ist JSON");
    let geloggt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM stammdaten_aenderung WHERE art = 'uebung_drehbuch'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        geloggt, 1,
        "der Log-Trigger meldet das Drehbuch zur Verteilung"
    );

    // Abschrift in der bestehenden Übung: von Haus aus keine.
    let abschrift: Option<String> = sqlx::query_scalar("SELECT drehbuch FROM uebung WHERE id = ?")
        .bind(u)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(abschrift, None, "bestehende Übungen bleiben ohne Drehbuch");
    sqlx::query("UPDATE uebung SET drehbuch = '{' WHERE id = ?")
        .bind(u)
        .execute(&pool)
        .await
        .expect_err("Abschrift ist JSON");

    // Rollen: Art aus dem Katalog, Stelle passend zur Art, je Stelle nur eine Rolle.
    let uhs: i64 = sqlx::query_scalar(
        "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
         VALUES (?, 'behandlungsplatz', 'UHS 1', ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let rolle = |nr: i64, name: &'static str, art: &'static str, uhs_id: Option<i64>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art, uhs_id) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(u)
            .bind(nr)
            .bind(name)
            .bind(art)
            .bind(uhs_id)
            .execute(&pool)
            .await
        }
    };
    rolle(1, "UHS 1", "uhs", Some(uhs))
        .await
        .expect("Rolle mit UHS");
    rolle(2, "Leitstelle", "leitstelle", None)
        .await
        .expect("Leitstelle ohne Stelle");
    rolle(3, "UHS 2", "uhs", Some(uhs))
        .await
        .expect_err("eine Stelle spielt nur eine Rolle");
    rolle(3, "Zug", "einheit", Some(uhs))
        .await
        .expect_err("UHS nur an einer UHS-Rolle");
    rolle(3, "Anderes", "stab", None)
        .await
        .expect_err("Art aus dem Katalog");
    rolle(3, "UHS 1", "uhs", None)
        .await
        .expect_err("Rollenname je Übung eindeutig");

    // Einlagen: genau ein Absender, Weg aus dem Katalog.
    let einlage =
        |nr: i64, weg: &'static str, rolle: Option<&'static str>, name: Option<&'static str>| {
            let pool = pool.clone();
            async move {
                sqlx::query(
                    "INSERT INTO uebung_einlage (uebung_id, nr, zeit_ms, weg, absender_rolle, \
                 absender_name, wortlaut) VALUES (?, ?, 0, ?, ?, ?, 'Text')",
                )
                .bind(u)
                .bind(nr)
                .bind(weg)
                .bind(rolle)
                .bind(name)
                .execute(&pool)
                .await
            }
        };
    einlage(1, "funk", Some("UHS 1"), None)
        .await
        .expect("Einlage von einer Rolle");
    einlage(2, "telefon", None, Some("Anrufer"))
        .await
        .expect("Einlage mit freiem Absender");
    einlage(3, "funk", Some("UHS 1"), Some("Anrufer"))
        .await
        .expect_err("genau ein Absender");
    einlage(3, "funk", None, None)
        .await
        .expect_err("ein Absender muss sein");
    einlage(3, "brieftaube", None, Some("X"))
        .await
        .expect_err("Weg aus dem Katalog");

    // Demo-Herkunft übersteht den Neubau und kennt die neue Tabelle.
    let marken: Vec<(String, i64)> =
        sqlx::query_as("SELECT tabelle, datensatz_id FROM demo_herkunft ORDER BY tabelle")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(marken, vec![("fahrzeug".to_owned(), 2)]);
    ausfuehren("INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (5, 'uebung_drehbuch', 1)")
        .await
        .expect("der neue CHECK nimmt uebung_drehbuch");

    // UHS weg: Rolle bleibt ohne Stelle. Übung weg: Rollen und Einlagen gehen mit.
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM uhs WHERE id = ?")
        .bind(uhs)
        .execute(&pool)
        .await
        .unwrap();
    let stelle: Option<i64> =
        sqlx::query_scalar("SELECT uhs_id FROM uebung_rolle WHERE uebung_id = ? AND nr = 1")
            .bind(u)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(stelle, None, "die Rolle verliert nur ihre Stelle");
    sqlx::query("DELETE FROM uebung WHERE id = ?")
        .bind(u)
        .execute(&pool)
        .await
        .unwrap();
    let rest: (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM uebung_rolle), (SELECT COUNT(*) FROM uebung_einlage)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, (0, 0), "Rollen und Einlagen gehen mit der Übung");
}

/// LLH-2735: @einsatzzeichen 8.0 kennt die technische Kopfmarke nicht mehr. Die Migration schreibt
/// sie in allen Tabellen mit Zeichenbeschreibung auf die Gliederung um (gleiche Zeichnung), lässt
/// eine vorhandene Gliederung stehen und alles ohne Kopfmarke unberührt.
#[tokio::test]
async fn migration_0492_zeichen_kopfmarke_zu_verband() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 492;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let planung: i64 = sqlx::query_scalar(
        "INSERT INTO planung (org_id, bezeichnung, von, bis, angelegt_von) \
             VALUES (1, 'Stadtfest', '2026-11-14 09:00:00', '2026-11-14 23:00:00', ?) \
             RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let skizze: i64 = sqlx::query_scalar(
        "INSERT INTO skizze (org_id, name, erstellt_von) VALUES (1, 'Stadtfest', ?) RETURNING id",
    )
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();

    let einfach = r#"{"v":1,"spec":{"kind":"unit","technicalHeadMark":"single-vertical-bar"}}"#;
    let doppelt = r#"{"v":1,"spec":{"kind":"unit","technicalHeadMark":"double-vertical-bar"}}"#;
    let mit_gliederung = r#"{"v":1,"spec":{"kind":"unit","technicalHeadMark":"double-vertical-bar","unitGrouping":"verband-iii"}}"#;
    let ohne = r#"{"v":1,"spec":{"kind":"unit","unitGrouping":"verband-i"}}"#;
    let alt = r#"{"v":1,"alt":{"grundzeichen":"einheit"}}"#;
    for (i, spec) in [einfach, doppelt, mit_gliederung, ohne, alt]
        .iter()
        .enumerate()
    {
        sqlx::query(
            "INSERT INTO freies_zeichen (einsatz_id, lat, lon, zeichen_spec, geaendert_at) \
             VALUES (?, 51.0, 10.0, ?, '2026-01-01 00:00:00')",
        )
        .bind(e)
        .bind(spec)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO planung_zeichen (planung_id, lat, lon, zeichen_spec) VALUES (?, 51.0, 10.0, ?)",
        )
        .bind(planung)
        .bind(spec)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO skizze_zeichen (skizze_id, lat, lon, zeichen_spec) VALUES (?, 51.0, 10.0, ?)",
        )
        .bind(skizze)
        .bind(spec)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO zeichen_begriff (org_id, kuerzel, name, zeichen_spec) VALUES (1, ?, 'B', ?)",
        )
        .bind(format!("K{i}"))
        .bind(spec)
        .execute(&pool)
        .await
        .unwrap();
    }

    migriere_bis(&pool, VERSION).await;

    let erwartet = [
        Some("verband-i".to_string()),
        Some("verband-ii".to_string()),
        Some("verband-iii".to_string()),
        Some("verband-i".to_string()),
        None,
    ];
    for tabelle in [
        "freies_zeichen",
        "planung_zeichen",
        "skizze_zeichen",
        "zeichen_begriff",
    ] {
        let sql = format!(
            "SELECT json_extract(zeichen_spec, '$.spec.unitGrouping'), \
                    json_type(zeichen_spec, '$.spec.technicalHeadMark') IS NOT NULL \
             FROM {tabelle} ORDER BY id"
        );
        let zeilen: Vec<(Option<String>, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(&*sql))
            .fetch_all(&pool)
            .await
            .unwrap();
        let gliederung: Vec<Option<String>> = zeilen.iter().map(|z| z.0.clone()).collect();
        assert_eq!(gliederung, erwartet, "{tabelle}: Kopfmarke wird Gliederung");
        assert!(
            zeilen.iter().all(|z| z.1 == 0),
            "{tabelle}: keine Kopfmarke mehr"
        );
    }
    let unberuehrt: Vec<(String, String)> = sqlx::query_as(
        "SELECT zeichen_spec, geaendert_at FROM freies_zeichen ORDER BY id LIMIT 2 OFFSET 3",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        unberuehrt,
        vec![
            (ohne.to_string(), "2026-01-01 00:00:00".to_string()),
            (alt.to_string(), "2026-01-01 00:00:00".to_string()),
        ],
        "ohne Kopfmarke bleibt die Zeile, wie sie ist"
    );
    let geaendert: String =
        sqlx::query_scalar("SELECT geaendert_at FROM freies_zeichen ORDER BY id LIMIT 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_ne!(
        geaendert, "2026-01-01 00:00:00",
        "umgeschriebene Zeile rückt vor"
    );
}

/// LLH-2723: Schalter „Sprachmodell formuliert“ je Übung, Vorgabe an.
#[tokio::test]
async fn migration_0505_uebung_sprachmodell() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 505;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _) = bild_grundlage(&pool).await;
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, VERSION).await;

    let an: i64 = sqlx::query_scalar("SELECT sprachmodell FROM uebung WHERE id = ?")
        .bind(u)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        an, 1,
        "bestehende Übungen formulieren mit Sprachmodell, wenn eingerichtet"
    );
    sqlx::query("UPDATE uebung SET sprachmodell = 2")
        .execute(&pool)
        .await
        .expect_err("Sprachmodell ist ein Schalter");
    sqlx::query("UPDATE uebung SET sprachmodell = 0")
        .execute(&pool)
        .await
        .expect("aus");
}

/// LLH-2717: Regie. Bestehende Einlagen werden offen, Übungen ohne Selbstlauf; erledigt trägt
/// Zeitpunkt und Übungszeit, nur eingespielt eine Meldung, und die Meldung zu löschen lässt die
/// Einlage stehen.
#[tokio::test]
async fn migration_0494_uebung_regie() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 494;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO uebung_einlage (uebung_id, nr, zeit_ms, weg, absender_name, wortlaut) \
         VALUES (?, 1, 0, 'funk', 'Polizei', 'Brücke gesperrt'), \
                (?, 2, 60000, 'digital', 'Polizei', 'Straße frei')",
    )
    .bind(u)
    .bind(u)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let (zustand, selbstlauf): (String, i64) = sqlx::query_as(
        "SELECT (SELECT zustand FROM uebung_einlage WHERE nr = 1), \
                (SELECT selbstlauf FROM uebung WHERE id = ?)",
    )
    .bind(u)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((zustand.as_str(), selbstlauf), ("offen", 0));

    let setze = |sql: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(sql).execute(&pool).await }
    };
    setze("UPDATE uebung_einlage SET zustand = 'eingespielt' WHERE nr = 1")
        .await
        .expect_err("erledigt braucht Zeitpunkt und Übungszeit");
    setze("UPDATE uebung_einlage SET erledigt_at = '2026-12-29 10:00:00.000' WHERE nr = 1")
        .await
        .expect_err("offen trägt keinen Zeitpunkt");
    setze("UPDATE uebung_einlage SET ausgabe = 'brieftaube' WHERE nr = 1")
        .await
        .expect_err("Ausgabe nur digital oder Sprechzettel");
    setze("UPDATE uebung SET selbstlauf = 2")
        .await
        .expect_err("Selbstlauf ist ein Schalter");
    setze(
        "UPDATE uebung_einlage SET zustand = 'uebersprungen', \
         erledigt_at = '2026-12-29 10:00:00.000', erledigt_uebungszeit_ms = 5000 WHERE nr = 1",
    )
    .await
    .expect("übersprungen");

    let m: i64 = sqlx::query_scalar(
        "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, meldungsart, \
                ereigniszeit, eingang_at, erfasst_von_id) \
         VALUES (?, 1, 'Polizei', 'sonstige', 'Straße frei', 'lagemeldung', \
                 '2026-12-29 10:00:00', '2026-12-29 10:00:00', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE uebung_einlage SET meldung_id = ? WHERE nr = 1")
        .bind(m)
        .execute(&pool)
        .await
        .expect_err("nur eine eingespielte Einlage trägt eine Meldung");
    sqlx::query(
        "UPDATE uebung_einlage SET zustand = 'eingespielt', erledigt_at = '2026-12-29 10:00:00.000', \
         erledigt_uebungszeit_ms = 60000, meldung_id = ? WHERE nr = 2",
    )
    .bind(m)
    .execute(&pool)
    .await
    .expect("eingespielt mit Meldung");
    sqlx::query("UPDATE uebung SET regie_konto_id = ? WHERE id = ?")
        .bind(b)
        .bind(u)
        .execute(&pool)
        .await
        .expect("Konto der Regie");
    sqlx::query("DELETE FROM meldung WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .unwrap();
    let (zustand, meldung): (String, Option<i64>) =
        sqlx::query_as("SELECT zustand, meldung_id FROM uebung_einlage WHERE nr = 2")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((zustand.as_str(), meldung), ("eingespielt", None));
}

/// LLH-2718: gespielte Stellen. Bestehende Rollen werden gespielt und haben noch keinen Lauf; das
/// Konto gehört höchstens einer Rolle, der Lauf ist JSON mit Grenze; die interne Kopplung verliert
/// ihre Rolle, wenn die Übung geht.
#[tokio::test]
async fn migration_0495_uebung_spieler() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 495;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
    for (nr, name) in [(1, "Leitstelle"), (2, "Regie")] {
        sqlx::query(
            "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art) VALUES (?, ?, ?, 'leitstelle')",
        )
        .bind(u)
        .bind(nr)
        .bind(name)
        .execute(&pool)
        .await
        .unwrap();
    }

    migriere_bis(&pool, VERSION).await;

    let alt: (i64, Option<i64>, Option<i64>, Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT gespielt, lauf_ms, zufall, lauf, konto_id FROM uebung_rolle WHERE nr = 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        alt,
        (1, None, None, None, None),
        "bestehende Rollen: gespielt, ohne Lauf"
    );

    let setzen = |sql: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query(sql).execute(&pool).await }
    };
    setzen("UPDATE uebung_rolle SET gespielt = 2 WHERE nr = 1")
        .await
        .expect_err("gespielt ist 0 oder 1");
    setzen("UPDATE uebung_rolle SET lauf_ms = -1 WHERE nr = 1")
        .await
        .expect_err("Übungszeit nicht negativ");
    setzen("UPDATE uebung_rolle SET lauf = '{' WHERE nr = 1")
        .await
        .expect_err("Lauf ist JSON");
    sqlx::query("UPDATE uebung_rolle SET lauf = ? WHERE nr = 1")
        .bind(format!("\"{}\"", "x".repeat(16_400)))
        .execute(&pool)
        .await
        .expect_err("Lauf höchstens 16 KiB");
    setzen("UPDATE uebung_rolle SET lauf = '{\"lage\":\"ruhig\"}', lauf_ms = 0 WHERE nr = 1")
        .await
        .expect("gültiger Lauf");

    sqlx::query("UPDATE uebung_rolle SET konto_id = ? WHERE nr = 1")
        .bind(b)
        .execute(&pool)
        .await
        .expect("Konto der Rolle");
    sqlx::query("UPDATE uebung_rolle SET konto_id = ? WHERE nr = 2")
        .bind(b)
        .execute(&pool)
        .await
        .expect_err("ein Konto gehört nur einer Rolle");

    let rolle: i64 = sqlx::query_scalar("SELECT id FROM uebung_rolle WHERE nr = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    let k: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, erstellt_von, \
         laeuft_ab_at, uebung_rolle_id) VALUES (?, ?, 'lagemonitor', 'Gespielte Stelle', ?, \
         '9999-12-31 23:59:59', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(b)
    .bind(rolle)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM uebung WHERE id = ?")
        .bind(u)
        .execute(&pool)
        .await
        .unwrap();
    let nach: Option<i64> =
        sqlx::query_scalar("SELECT uebung_rolle_id FROM geraet_kopplung WHERE id = ?")
            .bind(k)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(nach, None, "die Kopplung verliert ihre Rolle mit der Übung");
}

/// LLH-2719: Übernahme einer gespielten Stelle durch ein echtes Gerät. Bestehende Rollen gelten
/// als gespielt seit Beginn (`gespielt_seit` NULL); die Spalte nimmt einen Zeitpunkt.
#[tokio::test]
async fn migration_0496_uebung_spieler_uebernahme() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 496;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, _) = bild_grundlage(&pool).await;
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art) VALUES (?, 1, 'UHS 1', 'uhs')",
    )
    .bind(u)
    .execute(&pool)
    .await
    .unwrap();

    migriere_bis(&pool, VERSION).await;

    let alt: (i64, Option<String>) =
        sqlx::query_as("SELECT gespielt, gespielt_seit FROM uebung_rolle WHERE nr = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(alt, (1, None), "bestehende Rollen: gespielt seit Beginn");
    sqlx::query("UPDATE uebung_rolle SET gespielt_seit = datetime('now') WHERE nr = 1")
        .execute(&pool)
        .await
        .expect("Zeitpunkt des Zurückschaltens");
}

// ── LLH-2721: gespielte Leitstelle als interne Gerätekopplung (0498) ───────────────────

/// Der Rebuild von `geraet_kopplung` hält Bestand, Codes, Ereignisse und Gerätesitzungen 1:1,
/// lässt die Ansicht `leitstelle` zu und weist eine unbekannte ab. Die Rolle einer Kopplung
/// bleibt `ON DELETE SET NULL` (kein CHECK auf `uebung_rolle_id`, siehe Migration).
#[tokio::test]
async fn migration_0498_geraet_kopplung_leitstelle() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 498;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let konto = |name: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                     VALUES (1, ?, ?, 'h') RETURNING id",
            )
            .bind(name)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let u: i64 = sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING id")
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
    let rolle: i64 = sqlx::query_scalar(
        "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art) \
             VALUES (?, 1, 'Leitstelle', 'leitstelle') RETURNING id",
    )
    .bind(u)
    .fetch_one(&pool)
    .await
    .unwrap();
    let monitor: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                erstellt_von, laeuft_ab_at, gekoppelt_at, letzter_zugriff_at) \
             VALUES (?, ?, 'lagemonitor', 'Monitor', ?, '2099-01-01 00:00:00', \
                '2026-12-29 08:00:00', '2026-12-29 09:00:00') RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-1").await)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                erstellt_von, laeuft_ab_at, uebung_rolle_id) \
             VALUES (?, ?, 'einheit', 'Gespielt', ?, '9999-12-31 23:59:59', ?) RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-2").await)
    .bind(b)
    .bind(rolle)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
             VALUES (?, 'hash', '2099-01-01 00:00:00')",
    )
    .bind(monitor)
    .execute(&pool)
    .await
    .unwrap();
    for k in [monitor, einheit] {
        sqlx::query(
            "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von) \
                 VALUES (?, 'angelegt', ?)",
        )
        .bind(k)
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    }
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, expires_at, kopplung_id) \
             SELECT 's' || id, benutzer_id, '2099-01-01 00:00:00', id FROM geraet_kopplung",
    )
    .execute(&pool)
    .await
    .unwrap();
    let zaehle = |tabelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {tabelle}"
            )))
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    type Zeile = (
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<i64>,
    );
    let bestand = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Zeile>(
                "SELECT id, ansicht, laeuft_ab_at, gekoppelt_at, letzter_zugriff_at, \
                        uebung_rolle_id FROM geraet_kopplung ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let vorher = bestand().await;

    migriere_bis(&pool, VERSION).await;

    for (t, n) in [
        ("geraet_kopplung", 2),
        ("geraet_kopplungscode", 1),
        ("geraet_kopplung_ereignis", 2),
        ("session", 2),
    ] {
        assert_eq!(zaehle(t).await, n, "{t} überlebt den Umbau");
    }
    assert_eq!(bestand().await, vorher, "Bestand 1:1, ids unverändert");
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'geraet_kopplung_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0, "keine Reste der Zwischentabelle");
    let indizes: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND tbl_name = 'geraet_kopplung' \
             AND sql IS NOT NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(indizes, 12, "alle benannten Indizes zurück");

    let anlegen = |ansicht: &'static str, name: &'static str| {
        let pool = pool.clone();
        let konto = konto(name);
        async move {
            let k = konto.await;
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                        erstellt_von, laeuft_ab_at, uebung_rolle_id) \
                     VALUES (?, ?, ?, 'Leitstelle', ?, '9999-12-31 23:59:59', ?) RETURNING id",
            )
            .bind(e)
            .bind(k)
            .bind(ansicht)
            .bind(b)
            .bind(rolle)
            .fetch_one(&pool)
            .await
        }
    };
    let leitstelle = anlegen("leitstelle", "geraet-3")
        .await
        .expect("Ansicht leitstelle zulässig");
    anlegen("leitstand", "geraet-4")
        .await
        .expect_err("unbekannte Ansicht abgewiesen");

    sqlx::query("DELETE FROM uebung_rolle WHERE id = ?")
        .bind(rolle)
        .execute(&pool)
        .await
        .expect("Rolle löschbar trotz Leitstellen-Kopplung");
    let nach: Option<i64> =
        sqlx::query_scalar("SELECT uebung_rolle_id FROM geraet_kopplung WHERE id = ?")
            .bind(leitstelle)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(nach, None, "die Kopplung verliert ihre Rolle");
}

// ── LLH-2669: Webhook stößt den Abruf eines Adapters an (0502) ─────────────────────────

/// 0502 legt `adapter_ausloeser` (je Adapter eine Adresse, mit ihm gelöscht) und
/// `adapter_ausloeser_abgeloest` (bleibt nach dem Löschen des Adapters, geht mit der Org) an und
/// gibt `admin_audit` die zwei Aktionen. Jede Audit-Zeile übersteht den Neubau.
#[tokio::test]
async fn migration_0502_adapter_ausloeser() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 502;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (_, benutzer) = bild_grundlage(&pool).await;
    sqlx::raw_sql(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s) \
             VALUES ('d1', 1, 'divera', 'Divera', 60); \
         INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, ziel, org_id) \
             VALUES ('2026-12-29 10:00:00', 'adapter_freigabe_vermerkt', NULL, 'Divera', 1);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let audit = "SELECT id, aktion, ziel FROM admin_audit ORDER BY id";
    let audit_vorher: Vec<(i64, String, String)> =
        sqlx::query_as(audit).fetch_all(&pool).await.unwrap();

    migriere_bis(&pool, VERSION).await;

    let audit_nachher: Vec<(i64, String, String)> =
        sqlx::query_as(audit).fetch_all(&pool).await.unwrap();
    assert_eq!(
        audit_nachher, audit_vorher,
        "jede Audit-Zeile übersteht den Neubau"
    );
    for aktion in ["adapter_webhook_erzeugt", "adapter_webhook_entfernt"] {
        sqlx::query("INSERT INTO admin_audit (aktion, ziel) VALUES (?, 'Divera')")
            .bind(aktion)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("der neue CHECK nimmt {aktion}: {e}"));
    }
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO adapter_ausloeser (adapter_id, schluessel_hash, angelegt_at, angelegt_von) \
             VALUES ('d1', 'h1', '2026-12-29 10:00:00', ?)",
    )
    .bind(benutzer)
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        sqlx::query(
            "INSERT INTO adapter_ausloeser (adapter_id, schluessel_hash, angelegt_at) \
                 VALUES ('d1', 'h2', '2026-12-29 10:00:00')",
        )
        .execute(&pool)
        .await
        .is_err(),
        "höchstens eine Adresse je Adapter"
    );
    sqlx::query(
        "INSERT INTO adapter_ausloeser_abgeloest (schluessel_hash, org_id, adapter_id, \
             abgeloest_at) VALUES ('h0', 1, 'd1', '2026-12-29 09:00:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM adapter WHERE id = 'd1'")
        .execute(&pool)
        .await
        .unwrap();
    let zaehle = |tabelle: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {tabelle}"
            )))
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(zaehle("adapter_ausloeser").await, 0, "geht mit dem Adapter");
    assert_eq!(
        zaehle("adapter_ausloeser_abgeloest").await,
        1,
        "der abgelöste Hash bleibt bekannt"
    );
    let reste: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name = 'admin_audit_neu'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reste, 0);
    let fk: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check()")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 0);
}

// ── LLH-2724: Auswertung der Übung (0503) ────────────────────────────────────────────────

/// Zeitstempel der Meldung (erster Wert gewinnt, still in der Spiegel-Übernahme), Verlauf der
/// Übungsuhr (laufende Übungen ohne Verlauf = Näherung) und die Zuordnung der Regie.
#[tokio::test]
async fn migration_0503_uebung_auswertung() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 503;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let alt: i64 = sqlx::query_scalar(
        "INSERT INTO uebung (einsatz_id, zustand, gestartet_at, laeuft_seit) \
         VALUES (?, 'laeuft', '2026-12-29 10:00:00.000', '2026-12-29 10:00:00.000') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let meldung = |status: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                        ereigniszeit, eingang_at, erfasst_von_id, status, erstellt_at) \
                 VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM meldung), 'UHS 1', \
                         'funk', 'Lage', '2026-12-29 10:00:00', '2026-12-29 10:00:00', ?, ?, \
                         '2026-12-29 10:00:00') RETURNING id",
            )
            .bind(e)
            .bind(b)
            .bind(status)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let vorher = meldung("gesichtet").await;

    migriere_bis(&pool, VERSION).await;

    let zeiten = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (Option<String>, Option<String>)>(
                "SELECT gesichtet_at, bearbeitung_at FROM meldung WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert_eq!(zeiten(vorher).await, (None, None), "Bestand bleibt leer");
    let verlauf: Option<String> = sqlx::query_scalar("SELECT uhr_verlauf FROM uebung WHERE id = ?")
        .bind(alt)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(verlauf, None, "gestartete Übung ohne Verlauf: Näherung");
    sqlx::query(
        "UPDATE uebung SET zustand = 'beendet', laeuft_seit = NULL, beendet_at = datetime('now'), \
         beendet_grund = 'manuell'",
    )
    .execute(&pool)
    .await
    .unwrap();
    let neu: String =
        sqlx::query_scalar("INSERT INTO uebung (einsatz_id) VALUES (?) RETURNING uhr_verlauf")
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(neu, "[]", "neue Übung beginnt mit leerem Verlauf");
    sqlx::query("UPDATE uebung SET uhr_verlauf = '{}' WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .expect_err("Verlauf ist eine Liste");

    // Neu angelegt: neu bleibt leer, gleich gesichtet bekommt die Anlagezeit.
    let m = meldung("neu").await;
    assert_eq!(zeiten(m).await, (None, None));
    let gleich = meldung("gesichtet").await;
    assert_eq!(
        zeiten(gleich).await,
        (Some("2026-12-29 10:00:00".into()), None)
    );

    // Wechsel: gesichtet, dann Bearbeiter; zurück auf neu und wieder weiter ändert nichts.
    let setze = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(sql).bind(m).execute(&pool).await.unwrap();
        }
    };
    setze("UPDATE meldung SET status = 'gesichtet' WHERE id = ?").await;
    let (g1, bb) = zeiten(m).await;
    assert!(g1.is_some() && bb.is_none(), "gesichtet gestempelt");
    sqlx::query("UPDATE meldung SET gesichtet_at = '2026-12-29 10:05:00' WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .unwrap();
    setze("UPDATE meldung SET bearbeiter_id = (SELECT MIN(id) FROM benutzer) WHERE id = ?").await;
    let (g2, b2) = zeiten(m).await;
    assert_eq!(
        g2.as_deref(),
        Some("2026-12-29 10:05:00"),
        "erster Wert gewinnt"
    );
    assert!(b2.is_some(), "erster Bearbeiter stempelt die Bearbeitung");
    sqlx::query("UPDATE meldung SET bearbeitung_at = '2026-12-29 10:06:00' WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .unwrap();
    setze("UPDATE meldung SET status = 'neu', bearbeiter_id = NULL WHERE id = ?").await;
    setze("UPDATE meldung SET status = 'in_bearbeitung' WHERE id = ?").await;
    assert_eq!(
        zeiten(m).await,
        (
            Some("2026-12-29 10:05:00".into()),
            Some("2026-12-29 10:06:00".into())
        ),
        "Zurücksetzen und erneutes Bearbeiten überschreibt nichts"
    );

    // In der Spiegel-Übernahme schweigen die Trigger.
    let still = meldung("neu").await;
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE meldung SET status = 'in_bearbeitung' WHERE id = ?")
        .bind(still)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        zeiten(still).await,
        (None, None),
        "Spiegel-Übernahme setzt nichts"
    );

    // Zuordnung der Regie: nie beide Verweise, nur bekannte Arten, Handsetzung ist ein Objekt.
    let einlage: i64 = sqlx::query_scalar(
        "INSERT INTO uebung_einlage (uebung_id, nr, zeit_ms, weg, absender_name, wortlaut) \
         VALUES (?, 1, 0, 'funk', 'Polizei', 'Brücke gesperrt') RETURNING id",
    )
    .bind(alt)
    .fetch_one(&pool)
    .await
    .unwrap();
    let etb: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
         VALUES (?, 1, 'meldung', 'Brücke gesperrt', ?, '2026-12-29 10:00:00') RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let zuordnen = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query(sql)
                .bind(m)
                .bind(etb)
                .bind(einlage)
                .execute(&pool)
                .await
        }
    };
    zuordnen(
        "UPDATE uebung_einlage SET erfasst_meldung_id = ?, erfasst_etb_id = ?, \
         erfasst_zuordnung = 'regie' WHERE id = ?",
    )
    .await
    .expect_err("Meldung oder ETB-Eintrag, nicht beides");
    zuordnen(
        "UPDATE uebung_einlage SET erfasst_meldung_id = ?, erfasst_etb_id = NULL + ?, \
         erfasst_zuordnung = 'vielleicht' WHERE id = ?",
    )
    .await
    .expect_err("Zuordnung nur regie oder keine");
    zuordnen(
        "UPDATE uebung_einlage SET erfasst_meldung_id = ?, erfasst_etb_id = NULL + ?, \
         erfasst_zuordnung = 'regie', reaktion_regie = '{\"etb\":{\"met\":true}}' WHERE id = ?",
    )
    .await
    .expect("Zuordnung der Regie");
    sqlx::query("UPDATE uebung_einlage SET reaktion_regie = '[]' WHERE id = ?")
        .bind(einlage)
        .execute(&pool)
        .await
        .expect_err("Handsetzung ist ein Objekt");
    sqlx::query("DELETE FROM meldung WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .expect("Meldung löschbar trotz Zuordnung");
    let nach: (Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT erfasst_meldung_id, erfasst_zuordnung FROM uebung_einlage WHERE id = ?",
    )
    .bind(einlage)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        nach,
        (None, Some("regie".into())),
        "Verweis fällt, Zuordnung bleibt"
    );
}

// ── Nachzug LLH-2724: Statuszeiten der Meldung in Sekunden (0507) ─────────────────────────

/// Der Trigger schreibt das kanonische Format, schon geschriebene Millisekunden werden gekürzt.
#[tokio::test]
async fn migration_0507_meldung_status_zeit_sekunden() {
    // Die Nummer steht nur hier und im Dateinamen (Umlegen: `check-migrationen.sh`).
    const VERSION: i64 = 507;
    let pool = pool_bis(
        SqliteConnectOptions::new().filename(":memory:"),
        VERSION - 1,
    )
    .await;
    let (e, b) = bild_grundlage(&pool).await;
    let meldung = |status: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                        ereigniszeit, eingang_at, erfasst_von_id, status, erstellt_at) \
                 VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM meldung), 'UHS 1', \
                         'funk', 'Lage', '2026-12-29 10:00:00', '2026-12-29 10:00:00', ?, ?, \
                         '2026-12-29 10:00:00') RETURNING id",
            )
            .bind(e)
            .bind(b)
            .bind(status)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let alt = meldung("neu").await;
    sqlx::query("UPDATE meldung SET status = 'in_bearbeitung' WHERE id = ?")
        .bind(alt)
        .execute(&pool)
        .await
        .unwrap();
    let zeiten = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (Option<String>, Option<String>)>(
                "SELECT gesichtet_at, bearbeitung_at FROM meldung WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let (g, _) = zeiten(alt).await;
    assert_eq!(
        g.as_deref().map(str::len),
        Some(23),
        "vorher mit Millisekunden"
    );

    migriere_bis(&pool, VERSION).await;

    let kanonisch =
        |w: Option<String>| w.is_some_and(|s| crate::zeit::ist_gespeicherter_zeitpunkt(&s));
    let (g, bz) = zeiten(alt).await;
    assert!(kanonisch(g) && kanonisch(bz), "Bestand gekürzt");
    let m = meldung("neu").await;
    sqlx::query("UPDATE meldung SET status = 'gesichtet' WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE meldung SET status = 'in_bearbeitung' WHERE id = ?")
        .bind(m)
        .execute(&pool)
        .await
        .unwrap();
    let (g, bz) = zeiten(m).await;
    assert!(kanonisch(g) && kanonisch(bz), "Trigger schreibt Sekunden");
}
