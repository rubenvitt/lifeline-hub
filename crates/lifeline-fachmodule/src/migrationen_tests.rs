//! Migrationstests, die Konstanten oder Abläufe der Fachmodule brauchen (LLH-2697). Die übrigen
//! Migrationstests stehen im Kern (`crates/lifeline-kern/src/db/tests.rs`); der Kern kennt die
//! Fachmodule nicht (ADR-0204), deshalb liegen diese hier. Die Hilfen zum Aufbau einer Alt-DB
//! kommen aus `db::migrationstest`.

use crate::db::migrate;
use crate::db::migrationstest::{
    altes_bild, bild_grundlage, konto_0438, migriere_bis, mitglied_0363, pool_bis, verbinden,
};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;

/// Seiten, die die Verbindung von `pool` seit dem letzten Aufruf aus der Datei lesen musste
/// (`SQLITE_DBSTATUS_CACHE_MISS`, setzt den Zähler zurück).
async fn gelesene_seiten(pool: &SqlitePool) -> i64 {
    let mut conn = pool.acquire().await.unwrap();
    let mut handle = conn.lock_handle().await.unwrap();
    let (mut aktuell, mut hoechst) = (0i32, 0i32);
    // SAFETY: `handle` hält die Verbindung gesperrt und den Zeiger gültig; die Funktion liest
    // nur Zähler der Verbindung und schreibt in die zwei lokalen Variablen.
    let rc = unsafe {
        libsqlite3_sys::sqlite3_db_status(
            handle.as_raw_handle().as_ptr(),
            libsqlite3_sys::SQLITE_DBSTATUS_CACHE_MISS,
            &mut aktuell,
            &mut hoechst,
            1,
        )
    };
    assert_eq!(rc, libsqlite3_sys::SQLITE_OK);
    i64::from(aktuell)
}

/// Die 32 Leserechte, die 0443 ergänzt: jedes ausblendbare Modul des Katalogs.
fn lesen_0443() -> Vec<String> {
    crate::einsatz::recht::Rechte::default()
        .mit_lesen_aller_module()
        .keys()
}

/// `rechte` als sortierte Schlüsselmenge.
fn menge_0443(json: &str) -> std::collections::BTreeSet<String> {
    serde_json::from_str::<Vec<String>>(json)
        .expect("JSON-Liste")
        .into_iter()
        .collect()
}

/// LLH-2436: Die Vorgabe „0 – Prio. Sprechwunsch“ wird ausgeschrieben, aber nur dort, wo der Name
/// noch die Vorgabe ist. Fünf Organisationen, die `0008` wie im Bestand befüllt hat:
/// 1 unverändert, 2 von der Organisation umbenannt, 3 trägt den neuen Namen schon an einer
/// anderen Zeile, 4 hat die Zeile vom Hub (Schutz-Trigger aus `0306`), 5 hat sie deaktiviert und
/// umgefärbt. Org 1 belegt zugleich, dass Bestand und [`crate::fahrzeug::STATUS_STARTLISTE`]
/// danach denselben Katalog tragen.
#[tokio::test]
async fn migration_schreibt_fms_status_null_aus_und_laesst_umbenannte_stehen() {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    const ALT: &str = "0 – Prio. Sprechwunsch";
    const NEU: &str = "0 – Priorisierter Sprechwunsch";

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
        .find(|m| m.description == "fahrzeug status null ausgeschrieben")
        .expect("Migration fahrzeug_status_null_ausgeschrieben")
        .version;
    let bis = |unter: i64| Migrator {
        migrations: Cow::Owned(
            alle.iter()
                .filter(|m| m.version < unter)
                .cloned()
                .collect::<Vec<_>>(),
        ),
        ..Migrator::DEFAULT
    };

    // Die Organisationen bestehen, bevor `0008` läuft: nur dann befüllt es ihren Katalog.
    bis(8).run(&pool).await.expect("Migrationen vor 0008");
    sqlx::query(
        "INSERT INTO organisation (id, name) VALUES \
             (1, 'Vorgabe'), (2, 'Umbenannt'), (3, 'Doppelt'), (4, 'Vom Hub'), (5, 'Deaktiviert')",
    )
    .execute(&pool)
    .await
    .unwrap();
    bis(nummer)
        .run(&pool)
        .await
        .expect("Migrationen vor der Umbenennung");
    // Marker-Migrationen schalten die Fremdschlüssel wieder ein; die Herkunftszeile unten steht
    // ohne Kopplung da.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&pool)
        .await
        .unwrap();

    let zeile = |org: i64, label: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT id FROM fahrzeug_status WHERE org_id = ? AND label = ?",
            )
            .bind(org)
            .bind(label)
            .fetch_optional(&pool)
            .await
            .unwrap()
        }
    };
    let stand = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT stand FROM stammdaten_aenderung \
                     WHERE art = 'fahrzeug_status' AND schluessel = CAST(? AS TEXT)",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };

    sqlx::query("UPDATE fahrzeug_status SET label = '0 – Notruf' WHERE org_id = 2 AND label = ?")
        .bind(ALT)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO fahrzeug_status (org_id, label, kategorie, sortier) \
             VALUES (3, ?, 'gebunden', 110)",
    )
    .bind(NEU)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE fahrzeug_status SET aktiv = 0, farbe = '#ff0000' WHERE org_id = 5 AND label = ?",
    )
    .bind(ALT)
    .execute(&pool)
    .await
    .unwrap();
    let vom_hub = zeile(4, ALT).await.expect("Org 4 hat die Vorgabe");
    sqlx::query(
        "INSERT INTO stammdaten_herkunft \
             (kopplung_org_id, org_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (1, 4, 'fahrzeug_status', '900', CAST(? AS TEXT))",
    )
    .bind(vom_hub)
    .execute(&pool)
    .await
    .unwrap();

    let vorgabe = zeile(1, ALT).await.expect("Org 1 hat die Vorgabe");
    let umbenannt = zeile(2, "0 – Notruf").await.expect("Org 2 ist umbenannt");
    let stand_vorgabe = stand(vorgabe).await;
    let stand_umbenannt = stand(umbenannt).await;

    migrate(&pool)
        .await
        .expect("läuft durch, auch mit einer Zeile vom Hub");

    let katalog: Vec<(String, String, Option<i64>, i64)> = sqlx::query_as(
        "SELECT label, kategorie, fms_anker, sortier FROM fahrzeug_status \
             WHERE org_id = 1 ORDER BY sortier",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let startliste: Vec<_> = crate::fahrzeug::STATUS_STARTLISTE
        .iter()
        .map(|(label, kategorie, anker, sortier)| {
            (
                label.to_string(),
                kategorie.to_string(),
                Some(*anker),
                *sortier,
            )
        })
        .collect();
    assert_eq!(
        katalog, startliste,
        "Bestand und neue Organisation tragen denselben Katalog"
    );
    assert_eq!(
        zeile(1, NEU).await,
        Some(vorgabe),
        "dieselbe Zeile, neuer Name"
    );
    assert!(
        stand(vorgabe).await > stand_vorgabe,
        "die Umbenennung steht im Verteilungslog, ein gekoppelter ELW bekommt sie"
    );

    assert_eq!(
        zeile(2, "0 – Notruf").await,
        Some(umbenannt),
        "ein umbenannter Status bleibt"
    );
    assert_eq!(zeile(2, NEU).await, None);
    assert_eq!(
        stand(umbenannt).await,
        stand_umbenannt,
        "und gilt nicht als geändert"
    );

    assert!(
        zeile(3, ALT).await.is_some() && zeile(3, NEU).await.is_some(),
        "der neue Name ist schon vergeben: die alte Zeile bleibt, statt am UNIQUE zu scheitern"
    );
    assert_eq!(
        zeile(4, ALT).await,
        Some(vom_hub),
        "eine Zeile vom Hub ändert nur der Hub"
    );

    let deaktiviert: (i64, Option<String>) =
        sqlx::query_as("SELECT aktiv, farbe FROM fahrzeug_status WHERE org_id = 5 AND label = ?")
            .bind(NEU)
            .fetch_one(&pool)
            .await
            .expect("auch eine deaktivierte Vorgabe wird umbenannt");
    assert_eq!(deaktiviert, (0, Some("#ff0000".to_string())));
}

/// Akzeptanz LFH-936: Liste und Download-Metadaten von 5 Bildern à 5 MB lesen nach dem Umbau
/// weniger als 1 % der Bildseiten. Dieselbe Messung vor dem Umbau ist die Gegenprobe: dort
/// liest die Liste die Überlaufketten aller Bilder, die Messung wird also rot, wenn die
/// Bytes wieder vor den Metadaten liegen. Gemessen auf einer Datei-DB mit frischer
/// Verbindung je Messung (leerer Seiten-Cache).
#[tokio::test]
async fn migration_0154_liste_und_meta_lesen_keine_bilddaten() {
    const BILDER: usize = 5;
    const GROESSE: usize = 5 * 1024 * 1024;
    let dir = tempfile::tempdir().unwrap();
    let datei = dir.path().join("bilder.db");
    let ort = || {
        SqliteConnectOptions::new()
            .filename(&datei)
            .create_if_missing(true)
    };
    let pool = pool_bis(ort(), 153).await;
    let (e, b) = bild_grundlage(&pool).await;
    let mut ids = Vec::new();
    for n in 0..BILDER {
        ids.push(altes_bild(&pool, e, b, &vec![n as u8 + 1; GROESSE], None).await);
    }
    let seite: i64 = sqlx::query_scalar("PRAGMA page_size")
        .fetch_one(&pool)
        .await
        .unwrap();
    let bildseiten = (BILDER * GROESSE) as i64 / seite;
    pool.close().await;

    let messen = |ids: Vec<i64>| async move {
        let pool = verbinden(ort()).await;
        // Schema laden, bevor gezählt wird.
        sqlx::query("SELECT 1 FROM karte_hintergrundbild LIMIT 0")
            .execute(&pool)
            .await
            .unwrap();
        gelesene_seiten(&pool).await;
        let liste = crate::karte_hintergrundbild::repo::liste(&pool, e, None)
            .await
            .unwrap();
        assert_eq!(liste.len(), BILDER);
        for id in ids {
            crate::karte_hintergrundbild::repo::meta_fuer_download(&pool, e, id)
                .await
                .unwrap();
        }
        let gelesen = gelesene_seiten(&pool).await;
        pool.close().await;
        gelesen
    };

    let vorher = messen(ids.clone()).await;
    assert!(
        vorher > bildseiten / 2,
        "Gegenprobe: im Alt-Schema liest die Liste die Bilddaten ({vorher} von {bildseiten} \
             Seiten) — sonst misst der Test nichts"
    );

    let pool = pool_bis(ort(), 154).await;
    pool.close().await;
    let nachher = messen(ids.clone()).await;
    assert!(
        nachher * 100 < bildseiten,
        "Liste und Metadaten lesen {nachher} Seiten, erlaubt < 1 % von {bildseiten}"
    );

    // Die Bytes selbst kommen unverändert, auch nach allen späteren Migrationen (der heutige
    // Ladeweg fragt seit LLH-1492 `spiegel_anhang`, das es bei 154 noch nicht gibt).
    let pool = pool_bis(ort(), i64::MAX).await;
    let (_, _, daten) = crate::karte_hintergrundbild::repo::laden_bytes(&pool, e, ids[2])
        .await
        .unwrap();
    assert_eq!(daten, vec![3u8; GROESSE]);
}

/// Die SQL-Bereinigung liefert für jeden Katalogcode dasselbe wie
/// `Funktionsangabe::as_freitext` (Entwurf LLH-2064 D1/D3).
#[tokio::test]
async fn migration_0363_bereinigt_wie_as_freitext() {
    use crate::fuehrung::{Fuehrungsfunktion, Funktionsangabe};
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 362).await;
    let (offen, _) = bild_grundlage(&pool).await;
    let geschwaerzt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung, geschwaerzt_at) \
             VALUES (1, 'Alt', '2026-11-01 00:00:00') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let lang = "x".repeat(195);
    let mut erwartet = Vec::new();
    let mut n = 0;
    for f in Fuehrungsfunktion::ALLE {
        let texte: Vec<Option<&str>> = if f.bezeichnung_pflicht() {
            vec![Some("THW"), None, Some(lang.as_str())]
        } else {
            vec![None]
        };
        for text in texte {
            for rolle in ["mitarbeit", "beobachter"] {
                for (e, ist_geschwaerzt) in [(offen, false), (geschwaerzt, true)] {
                    n += 1;
                    let b =
                        mitglied_0363(&pool, e, &format!("m{n}"), rolle, Some(f.as_str()), text)
                            .await;
                    let soll = Funktionsangabe {
                        funktion: Some(f),
                        text: text.map(str::to_string),
                    }
                    .as_freitext(ist_geschwaerzt);
                    erwartet.push((b, soll.text, f, ist_geschwaerzt));
                }
            }
        }
    }

    migriere_bis(&pool, 363).await;

    for (b, text, f, ist_geschwaerzt) in erwartet {
        let (stelle, code): (Option<String>, Option<String>) = sqlx::query_as(
            "SELECT fuehrungsstelle, fuehrungsfunktion FROM einsatz_mitgliedschaft \
                 WHERE benutzer_id = ?",
        )
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(code, None, "{f:?} geschwärzt={ist_geschwaerzt}");
        assert_eq!(stelle, text, "{f:?} geschwärzt={ist_geschwaerzt}");
    }
}

/// Der Spiegelschutz greift nach dem Neubau wie vorher: Schreiben auf eine Mitgliedschaft eines
/// Spiegels scheitert ohne den Merker der Übernahme, und am eigenen Einsatz schreibt der
/// Log-Trigger ins Änderungsprotokoll.
#[tokio::test]
async fn migration_0438_spiegelschutz_trigger_greift_nach_dem_umbau() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 438).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, rolle_id, \
                rolle_name, rechte) VALUES (?, ?, 'beobachter', 7, 'Lagedienst', '[]')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    let protokoll: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_aenderung WHERE art = 'einsatz_mitgliedschaft'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(protokoll, 1, "eigener Einsatz: Log-Trigger schreibt");

    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, e).await;
    let zweiter = konto_0438(&pool, "zweit").await;
    for (was, sql) in [
        (
            "INSERT",
            format!(
                "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
                 VALUES ({e}, {zweiter}, 'beobachter')"
            ),
        ),
        (
            "UPDATE",
            format!(
                "UPDATE einsatz_mitgliedschaft SET rechte = '[\"incident:edit\"]' \
                 WHERE einsatz_id = {e} AND benutzer_id = {b}"
            ),
        ),
        (
            "DELETE",
            format!("DELETE FROM einsatz_mitgliedschaft WHERE einsatz_id = {e}"),
        ),
    ] {
        let fehler = sqlx::query(sqlx::AssertSqlSafe(sql))
            .execute(&pool)
            .await
            .expect_err(was);
        assert!(
            fehler.to_string().contains("einsatz_ist_spiegel"),
            "{was}: {fehler}"
        );
    }
}

/// 0443 ergänzt Lesen in allen Modulen: in jeder eigenen Rolle (ohne ihren `katalog_stand` zu
/// heben), in jedem Abzug einer Mitgliedschaft, auch am Spiegel, und lässt mitgelieferte Rollen
/// (`rechte` NULL) stehen. Am Führer geht der geänderte Abzug ins Log, am Spiegel nicht; der
/// Merker der Übernahme ist danach wieder leer.
#[tokio::test]
async fn migration_0443_ergaenzt_lesen_in_rollen_und_abzuegen() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 442).await;
    let (e, b) = bild_grundlage(&pool).await;
    sqlx::query(
        "INSERT INTO einsatzrolle (org_id, name, rechte, katalog_stand) \
             VALUES (1, 'Lagedienst', '[\"module:etb:write\",\"module:etb:record\",\"incident:edit\"]', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, rolle_id, \
                rolle_name, rechte) VALUES (?, ?, 'beobachter', 1, 'Lagedienst', '[\"module:chat:record\"]')",
    )
    .bind(e)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    let mitgeliefert = konto_0438(&pool, "mit").await;
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, 'mitarbeit')",
    )
    .bind(e)
    .bind(mitgeliefert)
    .execute(&pool)
    .await
    .unwrap();
    // Ein Spiegel-Einsatz mit eigener Rolle am Abzug.
    let spiegel: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Spiegel') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, rolle_id, \
                rolle_name, rechte) VALUES (?, ?, 'beobachter', 9, 'Presse', '[]')",
    )
    .bind(spiegel)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, spiegel).await;
    sqlx::query("DELETE FROM einsatz_aenderung")
        .execute(&pool)
        .await
        .unwrap();

    migriere_bis(&pool, 443).await;

    let lesen = lesen_0443();
    assert_eq!(lesen.len(), 32);
    let (rolle, stand): (String, i64) =
        sqlx::query_as("SELECT rechte, katalog_stand FROM einsatzrolle")
            .fetch_one(&pool)
            .await
            .unwrap();
    let mut erwartet: std::collections::BTreeSet<String> = lesen.iter().cloned().collect();
    erwartet.extend(["module:etb:write", "module:etb:record", "incident:edit"].map(String::from));
    assert_eq!(menge_0443(&rolle), erwartet, "Rolle liest alle Module");
    assert_eq!(
        stand, 1,
        "katalog_stand bleibt: die Rolle zeigt „Neue Rechte“"
    );
    let mut sortiert: Vec<String> = serde_json::from_str(&rolle).unwrap();
    let vorher = sortiert.clone();
    sortiert.sort();
    assert_eq!(vorher, sortiert, "sortiert gespeichert");

    let abzuege: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, rechte FROM einsatz_mitgliedschaft ORDER BY einsatz_id, benutzer_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let mut chat: std::collections::BTreeSet<String> = lesen.iter().cloned().collect();
    chat.insert("module:chat:record".into());
    let alle: std::collections::BTreeSet<String> = lesen.iter().cloned().collect();
    assert_eq!(abzuege.len(), 3);
    assert_eq!(
        menge_0443(abzuege[0].1.as_deref().unwrap()),
        chat,
        "Abzug am Führer"
    );
    assert_eq!(abzuege[1].1, None, "mitgeliefert bleibt NULL");
    assert_eq!(abzuege[2].0, spiegel);
    assert_eq!(
        menge_0443(abzuege[2].1.as_deref().unwrap()),
        alle,
        "Abzug am Spiegel"
    );

    let geloggt: Vec<i64> = sqlx::query_scalar(
        "SELECT einsatz_id FROM einsatz_aenderung WHERE art = 'einsatz_mitgliedschaft'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    // Wie jede Übernahme am Spiegel loggt auch die Zeile des Spiegels (für einen späteren
    // Führungswechsel); geliefert wird nur, was die Instanz führt.
    assert_eq!(geloggt, vec![e, spiegel], "beide Abzüge gehen ins Log");
    let merker: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM spiegel_uebernahme")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(merker, 0, "Merker wieder leer");
}

/// LLH-1375: jede bestehende Organisation bekommt die Startliste der Einsatz-Vorlagen genau
/// wie `EINSATZ_VORLAGE_STARTLISTE` (Bezeichnung, Einsatzart, Sortierung, ausgeblendete
/// Module; „Sanitätsdienst“ im Stand vor LLH-1569); bestehende Stichworte bleiben ohne
/// Kopplung.
#[tokio::test]
async fn migration_0238_seedet_die_startliste() {
    use crate::einsatz_vorlage::EINSATZ_VORLAGE_STARTLISTE;
    use std::collections::BTreeSet;

    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 232).await;
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga'), (2, 'Zweite')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO einsatz_stichwort_vorschlag (org_id, text) VALUES (1, 'MANV15')")
        .execute(&pool)
        .await
        .unwrap();
    migriere_bis(&pool, 238).await;

    for org_id in [1_i64, 2] {
        let koepfe: Vec<(i64, String, Option<String>, i64)> = sqlx::query_as(
            "SELECT id, bezeichnung, einsatzart, sortier FROM einsatz_vorlage \
                 WHERE org_id = ? ORDER BY sortier",
        )
        .bind(org_id)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            koepfe.len(),
            EINSATZ_VORLAGE_STARTLISTE.len(),
            "Org {org_id}"
        );
        for ((id, bezeichnung, einsatzart, sortier), start) in
            koepfe.into_iter().zip(EINSATZ_VORLAGE_STARTLISTE)
        {
            assert_eq!(bezeichnung, start.bezeichnung);
            assert_eq!(einsatzart.as_deref(), Some(start.einsatzart.as_str()));
            assert_eq!(sortier, start.sortier);
            let aus: BTreeSet<String> = sqlx::query_scalar(
                "SELECT modul_key FROM einsatz_vorlage_modul_aus WHERE vorlage_id = ?",
            )
            .bind(id)
            .fetch_all(&pool)
            .await
            .unwrap()
            .into_iter()
            .collect();
            let mut erwartet: BTreeSet<String> = start
                .ausgeblendet()
                .into_iter()
                .map(str::to_string)
                .collect();
            // LLH-1569 nahm Funk und Wetter in „Sanitätsdienst“ auf; 0238 bleibt beim Stand
            // davor, bestehende Vorlagen ändert kein Update.
            if start.bezeichnung == "Sanitätsdienst" {
                erwartet.extend(["fernmeldewesen".to_string(), "wetter-pegel".to_string()]);
            }
            // Das Informationstelefon kam erst mit `infotelefon_modul` (i6k6mzed); dort erbt es
            // die Ausblendung des Stabs, den es seither nicht mehr gibt. 0238 blendete ihn in
            // jeder Startvorlage aus.
            erwartet.remove("infotelefon");
            erwartet.insert("stab".to_string());
            assert_eq!(aus, erwartet, "{}", start.bezeichnung);
        }
    }
    let gekoppelt: Option<i64> =
        sqlx::query_scalar("SELECT vorlage_id FROM einsatz_stichwort_vorschlag")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(gekoppelt, None, "keine mitgelieferte Kopplung");

    // Löschen einer Vorlage lässt den gekoppelten Vorschlag stehen (SET NULL) und nimmt die
    // Modulmenge mit (CASCADE).
    let manv: i64 = sqlx::query_scalar(
        "SELECT id FROM einsatz_vorlage WHERE org_id = 1 AND bezeichnung = 'MANV'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_stichwort_vorschlag SET vorlage_id = ?")
        .bind(manv)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM einsatz_vorlage WHERE id = ?")
        .bind(manv)
        .execute(&pool)
        .await
        .unwrap();
    let (n, kopplung): (i64, Option<i64>) =
        sqlx::query_as("SELECT COUNT(*), MAX(vorlage_id) FROM einsatz_stichwort_vorschlag")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((n, kopplung), (1, None));
    let rest: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_vorlage_modul_aus WHERE vorlage_id = ?")
            .bind(manv)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(rest, 0);
}

/// LLH-2055: Die Routen der Personen, Betreuung, Evakuierung und Verpflegung heißen englisch.
/// Ein am Spiegel beantragter, noch nicht übernommener Antrag trägt das Routenmuster in
/// `spiegel_antrag.pfad_vorlage`; die Migration schreibt es um, sonst lehnte der Führer ihn als
/// „Unbekannte Art des Antrags“ ab. Fremde Muster bleiben.
#[tokio::test]
async fn migration_0370_schreibt_beantragte_pfade_auf_die_englischen_routen_um() {
    use crate::instanz::spiegel::antrag::BEANTRAGBAR;

    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 369).await;
    let (einsatz, benutzer) = bild_grundlage(&pool).await;
    let alt = [
        "/api/einsaetze/{id}/personen",
        "/api/einsaetze/{id}/personen/{pid}/sichtung",
        "/api/einsaetze/{id}/personen/{pid}/verbleib",
        "/api/einsaetze/{id}/personen/{pid}/notizen",
        "/api/einsaetze/{id}/personen/{pid}/transport",
        "/api/einsaetze/{id}/personen/{pid}/anlass",
        "/api/einsaetze/{id}/personen/{pid}/massnahmen",
        "/api/einsaetze/{id}/personen/{pid}/verletzungen",
        "/api/einsaetze/{id}/evakuierung/bezirke/{bid}/staende",
        "/api/einsaetze/{id}/betreuung/stellen/{sid}/belegungen",
        "/api/einsaetze/{id}/betreuung/stellen/{sid}/registrierungen",
        "/api/einsaetze/{id}/betreuung/stellen/{sid}/abmeldungen",
        "/api/einsaetze/{id}/verpflegung/zeitfenster/{zid}/ausgaben",
        "/api/einsaetze/{id}/etb",
    ];
    for pfad in alt {
        sqlx::query(
            "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, daten, \
             benutzer_id, erfasst_at, geaendert_at) \
             VALUES (?, 'x', 'POST', ?, '{}', ?, '2026-11-23 10:00:00', '2026-11-23 10:00:00')",
        )
        .bind(einsatz)
        .bind(pfad)
        .bind(benutzer)
        .execute(&pool)
        .await
        .unwrap();
    }
    migriere_bis(&pool, 370).await;
    let neu: Vec<String> =
        sqlx::query_scalar("SELECT pfad_vorlage FROM spiegel_antrag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(neu.len(), alt.len());
    // Das Präfix zieht erst Migration 0375 auf `/api/incidents` um (LLH-2061); verglichen wird mit
    // dem Stand, den beide Migrationen zusammen hinterlassen.
    for (vorher, nachher) in alt.iter().zip(&neu) {
        let spaeter = nachher.replacen("/api/einsaetze/", "/api/incidents/", 1);
        assert!(
            BEANTRAGBAR.iter().any(|b| b.pfad == spaeter),
            "{vorher} → {nachher} ist kein beantragbarer Pfad"
        );
    }
    assert_eq!(neu[0], "/api/einsaetze/{id}/persons");
    assert_eq!(neu[13], "/api/einsaetze/{id}/etb", "fremde Muster bleiben");
}

/// Helfer-App (0377): Der Umbau von `geraet_kopplung` und `geraet_kopplung_ereignis` hält
/// Kopplungen, Codes, Ereignisse und Gerätesitzungen 1:1 samt Einheitsbindung; der Bestand mit
/// Position bekommt `manuell`, auch am Spiegel (dessen Schutz-Trigger sonst abbräche); die neuen
/// CHECKs und Teilindizes greifen.
#[tokio::test]
async fn migration_0377_baut_kopplung_um_und_setzt_positionsquelle() {
    let pool = pool_bis(SqliteConnectOptions::new().filename(":memory:"), 376).await;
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
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name, lat, lon) VALUES (?, 'Trupp', 51.0, 7.0) \
         RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let ohne_position: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Staffel') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let fahrzeug: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname, lat, lon) \
         VALUES (?, 'RTW 1', 51.0, 7.0) RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, lat, lon) \
         VALUES (?, 'Dora', 51.0, 7.0) RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    // Ein Spiegel-Einsatz mit Position: sein Schutz-Trigger sperrt jedes UPDATE ohne Merker.
    let spiegel: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Spiegel') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let spiegel_einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name, lat, lon) VALUES (?, 'Fremd', 50.0, 6.0) \
         RETURNING id",
    )
    .bind(spiegel)
    .fetch_one(&pool)
    .await
    .unwrap();
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, spiegel).await;

    let handy: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, einheit_id, bezeichnung, \
                erstellt_von, laeuft_ab_at, gekoppelt_at) \
             VALUES (?, ?, 'einheit', ?, 'Handy', ?, '2099-01-01 00:00:00', \
                '2026-11-06 08:00:00') RETURNING id",
    )
    .bind(e)
    .bind(konto("geraet-1").await)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplungscode (kopplung_id, code_hash, laeuft_ab_at) \
             VALUES (?, 'hash', '2099-01-01 00:00:00')",
    )
    .bind(handy)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis, von, peer_ip, zeitpunkt) \
             VALUES (?, 'eingeloest', NULL, '10.0.0.1', '2026-11-06 08:00:00')",
    )
    .bind(handy)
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
    type Kopplung = (i64, String, Option<i64>, String, Option<String>);
    let kopplungen = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Kopplung>(
                "SELECT id, ansicht, einheit_id, bezeichnung, gekoppelt_at FROM geraet_kopplung \
                 ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    type Ereignis = (i64, i64, String, Option<String>, String);
    let ereignisse = || {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, Ereignis>(
                "SELECT id, kopplung_id, ereignis, peer_ip, zeitpunkt FROM geraet_kopplung_ereignis \
                 ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap()
        }
    };
    let vorher = (kopplungen().await, ereignisse().await);

    migriere_bis(&pool, 377).await;

    assert_eq!(
        (kopplungen().await, ereignisse().await),
        vorher,
        "Bestand 1:1 samt Einheitsbindung"
    );
    for t in ["geraet_kopplungscode", "session"] {
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {t}")))
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 1, "{t} überlebt den Umbau");
    }
    let fk_verletzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk_verletzungen, 0, "foreign_key_check ist leer");
    for index in [
        "idx_geraet_kopplung_einsatz",
        "idx_geraet_kopplung_abschnitt",
        "idx_geraet_kopplung_einheit",
        "idx_geraet_kopplung_fahrzeug",
        "ux_helfer_ortung_einheit",
        "ux_helfer_ortung_fahrzeug",
        "idx_geraet_kopplung_ereignis",
        "idx_helfer_einladung_einsatz",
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

    // Positionsquelle: Bestand mit Position `manuell`, ohne Zeitpunkt; ohne Position bleibt leer.
    for (tabelle, id, erwartet) in [
        ("einsatz_einheit", einheit, Some("manuell")),
        ("einsatz_einheit", ohne_position, None),
        ("einsatz_einheit", spiegel_einheit, Some("manuell")),
        ("einsatz_fahrzeug", fahrzeug, Some("manuell")),
        ("einsatz_personal", person, Some("manuell")),
    ] {
        let (quelle, zeitpunkt): (Option<String>, Option<String>) =
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT position_quelle, position_aktualisiert_at FROM {tabelle} WHERE id = ?"
            )))
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(quelle.as_deref(), erwartet, "{tabelle} {id}");
        assert_eq!(zeitpunkt, None, "{tabelle} {id}: kein Zeitpunkt");
    }
    let merker: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM spiegel_uebernahme")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(merker, 0, "der Merker ist wieder weg");
    assert!(
        sqlx::query("UPDATE einsatz_einheit SET position_quelle = 'gps' WHERE id = ?")
            .bind(einheit)
            .execute(&pool)
            .await
            .is_err(),
        "die Quelle bleibt im CHECK"
    );

    // Org-Schalter: Vorgabe aus.
    sqlx::query("INSERT INTO org_einstellungen (org_id) VALUES (1)")
        .execute(&pool)
        .await
        .unwrap();
    let schalter: (i64, i64) = sqlx::query_as(
        "SELECT ortung_im_einsatz, ortung_personen FROM org_einstellungen WHERE org_id = 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(schalter, (0, 0));

    // Helfer-Kopplung: Zustand genau bei `helfer`, höchstens ein Ziel, ein Ortungsgerät je Ziel.
    let helfer = |name: &'static str,
                  ansicht: &'static str,
                  zustand: Option<&'static str>,
                  einheit_id: Option<i64>,
                  fahrzeug_id: Option<i64>,
                  ortungsgeraet: i64| {
        let pool = pool.clone();
        let konto = konto(name);
        async move {
            let g = konto.await;
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, helfer_zustand, \
                        einheit_id, fahrzeug_id, ortungsgeraet, anzeigename, bezeichnung, \
                        erstellt_von, laeuft_ab_at) \
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'Max', 'Helfer', ?, '2099-01-01 00:00:00') \
                     RETURNING id",
            )
            .bind(e)
            .bind(g)
            .bind(ansicht)
            .bind(zustand)
            .bind(einheit_id)
            .bind(fahrzeug_id)
            .bind(ortungsgeraet)
            .bind(b)
            .fetch_one(&pool)
            .await
        }
    };
    let erster = helfer("h-1", "helfer", Some("aktiv"), Some(einheit), None, 1)
        .await
        .expect("Helfer als Ortungsgerät der Einheit");
    assert!(
        helfer("h-2", "helfer", None, Some(einheit), None, 0)
            .await
            .is_err(),
        "helfer ohne Zustand"
    );
    assert!(
        helfer("h-3", "einheit", Some("aktiv"), Some(einheit), None, 0)
            .await
            .is_err(),
        "Zustand nur bei helfer"
    );
    assert!(
        helfer("h-4", "helfer", Some("wartet"), Some(einheit), None, 0)
            .await
            .is_err(),
        "Zustand im CHECK"
    );
    assert!(
        helfer(
            "h-5",
            "helfer",
            Some("aktiv"),
            Some(einheit),
            Some(fahrzeug),
            0
        )
        .await
        .is_err(),
        "Einheit und Fahrzeug zugleich"
    );
    assert!(
        helfer("h-6", "helfer", Some("aktiv"), Some(einheit), None, 1)
            .await
            .is_err(),
        "zweites Ortungsgerät derselben Einheit"
    );
    helfer("h-7", "helfer", Some("aktiv"), Some(einheit), None, 0)
        .await
        .expect("weitere Helfer ohne Ortungsgerät");
    helfer("h-8", "helfer", Some("aktiv"), None, Some(fahrzeug), 1)
        .await
        .expect("Ortungsgerät des Fahrzeugs");
    assert!(
        helfer("h-9", "helfer", Some("aktiv"), None, Some(fahrzeug), 1)
            .await
            .is_err(),
        "zweites Ortungsgerät desselben Fahrzeugs"
    );
    sqlx::query("UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id = ?")
        .bind(erster)
        .execute(&pool)
        .await
        .unwrap();
    helfer("h-10", "helfer", Some("aktiv"), Some(einheit), None, 1)
        .await
        .expect("nach dem Widerruf ist das Ziel frei");

    // Neue Ereignisse stehen im CHECK, Unbekanntes nicht.
    for (ereignis, ok) in [
        ("bestaetigt", true),
        ("abgelehnt", true),
        ("abgemeldet", true),
        ("gesperrt", false),
    ] {
        let r = sqlx::query(
            "INSERT INTO geraet_kopplung_ereignis (kopplung_id, ereignis) VALUES (?, ?)",
        )
        .bind(handy)
        .bind(ereignis)
        .execute(&pool)
        .await;
        assert_eq!(r.is_ok(), ok, "{ereignis}");
    }

    // Kaskaden wirken weiter.
    sqlx::query("DELETE FROM geraet_kopplung WHERE id = ?")
        .bind(handy)
        .execute(&pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM geraet_kopplungscode) + \
                (SELECT COUNT(*) FROM geraet_kopplung_ereignis) + (SELECT COUNT(*) FROM session)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(rest, 0, "Kaskade Kopplung → Code, Ereignis, Sitzung");
}
