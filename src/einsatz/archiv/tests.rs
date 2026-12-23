use super::bauen::{plane_bloecke, BlockPlan, OffeneKategorie};
use super::*;
use crate::einsatz::repo::{abschliessen, anlegen, NeuerEinsatzDaten};
use crate::einsatz::retention::Datenkategorie as K;
use std::io::Read;

fn k(kategorie: K, frist_bis: &str) -> OffeneKategorie {
    OffeneKategorie {
        kategorie,
        frist_bis: frist_bis.into(),
    }
}

fn plan(block: i64, gueltig_bis: Option<&str>, geschwaerzt: &[K]) -> BlockPlan {
    BlockPlan {
        block,
        gueltig_bis: gueltig_bis.map(str::to_string),
        geschwaerzt: geschwaerzt.to_vec(),
    }
}

const JETZT: &str = "2027-01-01 00:00:00";

#[test]
fn ohne_kategorien_ein_block_bis_zum_ende_der_aufbewahrung() {
    assert_eq!(plane_bloecke(&[], None, JETZT), vec![plan(1, None, &[])]);
    assert_eq!(
        plane_bloecke(&[], Some("2030-01-01 00:00:00"), JETZT),
        vec![plan(1, Some("2030-01-01 00:00:00"), &[])]
    );
}

#[test]
fn je_fristende_ein_block_mit_den_frueher_endenden_geschwaerzt() {
    let kategorien = [
        k(K::Behandlung, "2036-01-01 00:00:00"),
        k(K::Personenauskunft, "2027-03-01 00:00:00"),
    ];
    assert_eq!(
        plane_bloecke(&kategorien, None, JETZT),
        vec![
            plan(1, Some("2027-03-01 00:00:00"), &[]),
            plan(2, Some("2036-01-01 00:00:00"), &[K::Personenauskunft]),
            plan(3, None, &[K::Behandlung, K::Personenauskunft]),
        ]
    );
}

#[test]
fn abgelaufene_und_spaete_fristen() {
    // Personenauskunft ist schon abgelaufen (Karenz läuft): in jedem Block geschwärzt. Behandlung
    // endet nach der Aufbewahrung: sie geht mit dem Einsatz.
    let kategorien = [
        k(K::Personenauskunft, "2026-12-01 00:00:00"),
        k(K::Behandlung, "2040-01-01 00:00:00"),
    ];
    assert_eq!(
        plane_bloecke(&kategorien, Some("2030-01-01 00:00:00"), JETZT),
        vec![plan(1, Some("2030-01-01 00:00:00"), &[K::Personenauskunft])]
    );
    // Zwei Kategorien mit demselben Ende: ein Block.
    let gleich = [
        k(K::Personenauskunft, "2028-01-01 00:00:00"),
        k(K::Anhaenge, "2028-01-01 00:00:00"),
    ];
    assert_eq!(
        plane_bloecke(&gleich, None, JETZT),
        vec![
            plan(1, Some("2028-01-01 00:00:00"), &[]),
            plan(2, None, &[K::Personenauskunft, K::Anhaenge]),
        ]
    );
}

pub(super) async fn leitung(pool: &SqlitePool) -> i64 {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, totp_secret) \
         VALUES (1, 'Lea Leitung', 'leit-' || abs(random()), 'geheimer-hash', 'TOTP') \
         RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Trägt einen geprüften Archiv-Schlüssel ein und liefert den privaten.
pub(super) async fn schluessel(pool: &SqlitePool) -> crate::age_schluessel::Identitaet {
    schluessel_eintragen(pool, crate::age_schluessel::neue_identitaet()).await
}

/// Trägt den öffentlichen Teil von `id` als geprüften Archiv-Schlüssel ein (auch klassisch,
/// LLH-2638).
pub(super) async fn schluessel_eintragen(
    pool: &SqlitePool,
    id: crate::age_schluessel::Identitaet,
) -> crate::age_schluessel::Identitaet {
    let r = id.to_public();
    sqlx::query(
        "INSERT INTO org_archiv_empfaenger (org_id, empfaenger, bezeichnung, fingerabdruck, \
            geprueft_at) VALUES (1, ?, 'Tresor', ?, datetime('now'))",
    )
    .bind(r.to_string())
    .bind(crate::org::archiv_empfaenger::fingerabdruck(&r))
    .execute(pool)
    .await
    .unwrap();
    id
}

/// Ein abgeschlossener Einsatz mit einer Person (Name, Herkunft, Zustand) und einem Anhang. Die
/// Nachbereitung endete gestern, die Aufbewahrung ist unbegrenzt.
pub(super) async fn einsatz(pool: &SqlitePool, leit: i64) -> i64 {
    let e = anlegen(
        pool,
        NeuerEinsatzDaten {
            bezeichnung: "Hochwasser",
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
        "INSERT INTO einsatz_person (einsatz_id, registrier_nr, status, name, herkunft_adresse, \
            zustand, erfasst_von, geaendert_von) \
         VALUES (?, 1, 'erfasst', 'Mustermann', 'Hauptstraße 1', 'stabil', ?, ?)",
    )
    .bind(e.id)
    .bind(leit)
    .bind(leit)
    .execute(pool)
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
    abschliessen(pool, e.id, leit).await.unwrap();
    sqlx::query(
        "UPDATE einsatz SET retention_bis = NULL, \
            nachbereitung_bis = datetime('now', '-1 day') WHERE id = ?",
    )
    .bind(e.id)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query("DELETE FROM einsatz_aufbewahrung_kategorie WHERE einsatz_id = ?")
        .bind(e.id)
        .execute(pool)
        .await
        .unwrap();
    e.id
}

pub(super) async fn frist(pool: &SqlitePool, id: i64, kategorie: K, tage: i64) {
    sqlx::query(
        "INSERT INTO einsatz_aufbewahrung_kategorie (einsatz_id, kategorie, frist_bis, \
            rechtsgrundlage) VALUES (?, ?, datetime('now', ? || ' days'), 'Gesetz')",
    )
    .bind(id)
    .bind(kategorie.as_str())
    .bind(tage)
    .execute(pool)
    .await
    .unwrap();
}

/// Entschlüsselt einen Block und öffnet ihn als Datenbank.
pub(super) async fn oeffne_block(
    inhalt: &[u8],
    schluessel: &crate::age_schluessel::Identitaet,
) -> (tempfile::TempDir, SqlitePool) {
    let d = age::Decryptor::new(inhalt).unwrap();
    let mut r = d
        .decrypt(std::iter::once(schluessel as &dyn age::Identity))
        .unwrap();
    let mut klar = Vec::new();
    r.read_to_end(&mut klar).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("block.sqlite");
    std::fs::write(&pfad, klar).unwrap();
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(sqlx::sqlite::SqliteConnectOptions::new().filename(&pfad))
        .await
        .unwrap();
    (dir, pool)
}

pub(super) async fn bloecke(
    pool: &SqlitePool,
    id: i64,
) -> Vec<(i64, Option<String>, Vec<u8>, String)> {
    sqlx::query_as(
        "SELECT block, gueltig_bis, inhalt, sha256 FROM einsatz_archiv \
         WHERE einsatz_id = ? ORDER BY block",
    )
    .bind(id)
    .fetch_all(pool)
    .await
    .unwrap()
}

pub(super) type Person = (Option<String>, Option<String>, Option<String>);

pub(super) async fn person(pool: &SqlitePool) -> Person {
    sqlx::query_as("SELECT name, herkunft_adresse, zustand FROM einsatz_person")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn archiv_mit_gestaffelten_bloecken_und_klartext_bis_nach_der_karenz() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let schluessel = schluessel(&pool).await;
    let id = einsatz(&pool, leit).await;
    frist(&pool, id, K::Personenauskunft, 60).await;
    frist(&pool, id, K::Behandlung, 3650).await;

    assert_eq!(
        faellige(&pool, &crate::zeit::jetzt()).await.unwrap(),
        vec![id]
    );
    assert!(archivieren(&pool, id, Utc::now()).await.unwrap());

    // Am Hub (LLH-2635): vorgemerkt und gesperrt, der Klartext bleibt bis nach der Karenz.
    let (geloescht, geschwaerzt): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT geloescht_at, geschwaerzt_at FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(geloescht.is_some() && geschwaerzt.is_none());
    assert_eq!(
        person(&pool).await,
        (
            Some("Mustermann".into()),
            Some("Hauptstraße 1".into()),
            Some("stabil".into())
        )
    );
    let etb = letzter_etb(&pool, id).await;
    assert!(etb.contains("archiviert in 3 Blöcken"), "{etb}");
    assert!(etb.contains("nach der Karenz am"), "{etb}");

    // Drei Blöcke: alles, ohne Personenauskunft, ohne beides.
    let b = bloecke(&pool, id).await;
    assert_eq!(b.len(), 3);
    assert!(b[0].1.is_some() && b[1].1.is_some() && b[2].1.is_none());
    for (_, _, inhalt, sha) in &b {
        assert!(inhalt.starts_with(crate::backup::verschluesselung::AGE_KOPF));
        assert!(!inhalt.windows(10).any(|w| w == b"Mustermann"));
        assert_eq!(sha.len(), 64);
    }
    let (_d1, b1) = oeffne_block(&b[0].2, &schluessel).await;
    assert_eq!(
        person(&b1).await,
        (
            Some("Mustermann".into()),
            Some("Hauptstraße 1".into()),
            Some("stabil".into())
        )
    );
    let anhang: Vec<u8> = sqlx::query_scalar("SELECT daten FROM anhang")
        .fetch_one(&b1)
        .await
        .unwrap();
    assert_eq!(anhang, b"ABC");
    let (_d2, b2) = oeffne_block(&b[1].2, &schluessel).await;
    let (name, herkunft, zustand) = person(&b2).await;
    assert_eq!(name.as_deref(), Some("Mustermann"));
    assert_ne!(herkunft.as_deref(), Some("Hauptstraße 1"));
    assert_eq!(zustand.as_deref(), Some("stabil"));
    let (_d3, b3) = oeffne_block(&b[2].2, &schluessel).await;
    let (name, herkunft, zustand) = person(&b3).await;
    assert_ne!(
        name.as_deref(),
        Some("Mustermann"),
        "Personenstamm mit beiden Kategorien weg"
    );
    assert_ne!(herkunft.as_deref(), Some("Hauptstraße 1"));
    assert_ne!(zustand.as_deref(), Some("stabil"));

    // Konten ohne Anmeldedaten; der Kopf und die Migrationen sind dabei.
    let (hash, totp, aktiv): (String, Option<String>, i64) =
        sqlx::query_as("SELECT passwort_hash, totp_secret, aktiv FROM benutzer WHERE id = ?")
            .bind(leit)
            .fetch_one(&b1)
            .await
            .unwrap();
    assert_eq!((hash.as_str(), totp, aktiv), ("", None, 0));
    let kopf: String = sqlx::query_scalar("SELECT bezeichnung FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&b1)
        .await
        .unwrap();
    assert_eq!(kopf, "Hochwasser");
    let migrationen = "SELECT COUNT(*), MAX(version) FROM _sqlx_migrations";
    let im_archiv: (i64, i64) = sqlx::query_as(migrationen).fetch_one(&b1).await.unwrap();
    let am_hub: (i64, i64) = sqlx::query_as(migrationen).fetch_one(&pool).await.unwrap();
    assert_eq!(im_archiv, am_hub);

    // Ein zweiter Lauf tut nichts.
    assert!(faellige(&pool, &crate::zeit::jetzt())
        .await
        .unwrap()
        .is_empty());
    assert!(!archivieren(&pool, id, Utc::now()).await.unwrap());

    // Vor dem Ende der Karenz schwärzt Phase B nicht, danach schon; die Blöcke bleiben.
    let tag29 = crate::zeit::formatiere_utc(Utc::now() + chrono::Duration::days(29));
    assert!(!crate::einsatz::repo::schwaerze_einsatz(&pool, id, &tag29)
        .await
        .unwrap());
    let tag31 = crate::zeit::formatiere_utc(Utc::now() + chrono::Duration::days(31));
    assert!(crate::einsatz::repo::schwaerze_einsatz(&pool, id, &tag31)
        .await
        .unwrap());
    assert_eq!(person(&pool).await, (None, None, None));
    let anhaenge: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(anhaenge, 0, "der Nachlauf löscht die Anhänge");
    let etb = letzter_etb(&pool, id).await;
    assert!(
        etb.contains("Karenz nach der Archivierung abgelaufen"),
        "{etb}"
    );
    assert_eq!(bloecke(&pool, id).await.len(), 3);
}

pub(super) async fn letzter_etb(pool: &SqlitePool, id: i64) -> String {
    sqlx::query_scalar(
        "SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn ohne_gepruefte_schluessel_oder_als_meldende_seite_kein_archiv() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    let id = einsatz(&pool, leit).await;
    let jetzt = crate::zeit::jetzt();
    assert!(
        faellige(&pool, &jetzt).await.unwrap().is_empty(),
        "kein Schlüssel"
    );
    sqlx::query(
        "INSERT INTO org_archiv_empfaenger (org_id, empfaenger, bezeichnung, fingerabdruck) \
         VALUES (1, ?, 'Ungeprüft', 'x')",
    )
    .bind(
        crate::age_schluessel::neue_identitaet()
            .to_public()
            .to_string(),
    )
    .execute(&pool)
    .await
    .unwrap();
    assert!(
        faellige(&pool, &jetzt).await.unwrap().is_empty(),
        "ungeprüft"
    );
    schluessel(&pool).await;
    assert_eq!(faellige(&pool, &jetzt).await.unwrap(), vec![id]);

    // Aufbewahrung endet vor jetzt: Phase A ist dran, nicht das Archiv.
    sqlx::query("UPDATE einsatz SET retention_bis = datetime('now', '-1 hour') WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(faellige(&pool, &jetzt).await.unwrap().is_empty());
    sqlx::query("UPDATE einsatz SET retention_bis = NULL WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();

    // Die Org meldet sich bei einem Hub: dort entsteht das Archiv.
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (richtung, gegenueber_kennung, gegenueber_name, \
            gegenueber_schluessel, gegenueber_adresse, zustand) \
         VALUES ('meldet_sich', 'hub', 'Hub', 'schluessel', 'https://hub.example', 'aktiv') \
         RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
            fremde_org_name) VALUES (?, 1, 'o', 'O')",
    )
    .bind(kopplung)
    .execute(&pool)
    .await
    .unwrap();
    assert!(faellige(&pool, &jetzt).await.unwrap().is_empty());
}

#[tokio::test]
async fn abgelaufener_block_geht_und_der_naechste_gilt() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    schluessel(&pool).await;
    let id = einsatz(&pool, leit).await;
    frist(&pool, id, K::Personenauskunft, 60).await;
    assert!(archivieren(&pool, id, Utc::now()).await.unwrap());
    let jetzt = crate::zeit::jetzt();
    let vorher = angabe(&pool, id, &jetzt).await.unwrap().unwrap();
    assert_eq!((vorher.block, vorher.bloecke), (1, 2));
    assert!(vorher.gueltig_bis.is_some());

    assert_eq!(
        abgelaufene_bloecke_loeschen(&pool, &crate::live::LiveHub::new(), &jetzt)
            .await
            .unwrap(),
        0
    );
    let spaeter = crate::zeit::formatiere_utc(Utc::now() + chrono::Duration::days(61));
    assert_eq!(
        abgelaufene_bloecke_loeschen(&pool, &crate::live::LiveHub::new(), &spaeter)
            .await
            .unwrap(),
        1
    );
    let danach = angabe(&pool, id, &spaeter).await.unwrap().unwrap();
    assert_eq!(
        (danach.block, danach.bloecke, danach.gueltig_bis),
        (2, 1, None)
    );
    let (block, inhalt) = gueltiger_block(&pool, id, &spaeter).await.unwrap().unwrap();
    assert_eq!(block, 2);
    assert!(inhalt.starts_with(crate::backup::verschluesselung::AGE_KOPF));
    let etb: String = sqlx::query_scalar(
        "SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(etb.contains("Block 1"), "{etb}");
}

#[tokio::test]
async fn stamm_deckt_alle_verweise_und_spalten() {
    let pool = crate::db::test_pool().await;
    let stamm: std::collections::BTreeMap<&str, &[(&str, bauen::Stammspalte)]> =
        bauen::STAMM.iter().copied().collect();
    let einsatz: std::collections::BTreeSet<&str> = bauen::tabellen().collect();
    let mut verwiesen = std::collections::BTreeSet::new();
    for t in bauen::tabellen().chain(stamm.keys().copied()) {
        let eltern: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT \"table\" FROM pragma_foreign_key_list('{t}')"
        )))
        .fetch_all(&pool)
        .await
        .unwrap();
        for e in eltern {
            if !einsatz.contains(e.as_str()) {
                verwiesen.insert(e);
            }
        }
    }
    let bekannt: std::collections::BTreeSet<String> = stamm.keys().map(|s| s.to_string()).collect();
    assert_eq!(
        verwiesen, bekannt,
        "Verweise aus dem Archiv auf Tabellen außerhalb des Einsatzes: in STAMM einordnen"
    );
    for (t, spalten) in &stamm {
        let schema: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT name FROM pragma_table_info('{t}') ORDER BY cid"
        )))
        .fetch_all(&pool)
        .await
        .unwrap();
        let eingeordnet: Vec<String> = spalten.iter().map(|(s, _)| s.to_string()).collect();
        assert_eq!(schema, eingeordnet, "{t}: jede Spalte in STAMM einordnen");
    }
}

/// Der Purge-Lauf archiviert (Phase N); das Skelett wartet in Phase D auf den letzten Block.
#[tokio::test]
async fn purge_archiviert_und_das_skelett_wartet_auf_das_archiv() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    schluessel(&pool).await;
    let id = einsatz(&pool, leit).await;
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, skelett_dauer_tage) VALUES (1, 1) \
         ON CONFLICT (org_id) DO UPDATE SET skelett_dauer_tage = 1",
    )
    .execute(&pool)
    .await
    .unwrap();
    let live = crate::live::LiveHub::new();
    assert!(crate::einsatz::purge_scheduler::tick_einmal(&pool, &live, Utc::now()).await >= 1);
    assert_eq!(bloecke(&pool, id).await.len(), 1);

    let spaeter = Utc::now() + chrono::Duration::days(400);
    crate::einsatz::purge_scheduler::tick_einmal(&pool, &live, spaeter).await;
    let da: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(da, 1, "das Skelett bleibt, solange das Archiv gilt");
}

/// Ein Prozessabbruch lässt Zwischendateien liegen; der Start räumt nur sie weg.
#[tokio::test]
async fn start_raeumt_liegengebliebene_zwischendateien_weg() {
    let dir = tempfile::tempdir().unwrap();
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            sqlx::sqlite::SqliteConnectOptions::new()
                .filename(dir.path().join("hub.sqlite"))
                .create_if_missing(true),
        )
        .await
        .unwrap();
    let liegen = dir
        .path()
        .join("lifeline-zwischen-archiv-7-voll-00ff.sqlite");
    let nachbar = dir
        .path()
        .join("lifeline-zwischen-archiv-7-voll-00ff.sqlite-journal");
    let fremd = dir.path().join("sicherung.sqlite");
    // Ein Einspielen läuft als eigener Prozess: seine Datei geht erst, wenn sie lange liegt.
    let einspielen_frisch = dir
        .path()
        .join("lifeline-zwischen-archiv-0-einspielen-0a.sqlite");
    let einspielen_alt = dir
        .path()
        .join("lifeline-zwischen-archiv-0-einspielen-0b.sqlite");
    // Ein Block, der gerade über die Verwaltung hochgeladen wird (LLH-1711), ebenso.
    let hochgeladen_frisch = dir
        .path()
        .join("lifeline-zwischen-archiv-0-hochgeladen-0c.sqlite");
    let hochgeladen_alt = dir
        .path()
        .join("lifeline-zwischen-archiv-0-hochgeladen-0d.sqlite");
    for p in [
        &liegen,
        &nachbar,
        &fremd,
        &einspielen_frisch,
        &einspielen_alt,
        &hochgeladen_frisch,
        &hochgeladen_alt,
    ] {
        std::fs::write(p, b"x").unwrap();
    }
    for alt in [&einspielen_alt, &hochgeladen_alt] {
        std::fs::File::options()
            .write(true)
            .open(alt)
            .unwrap()
            .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(7 * 3600))
            .unwrap();
    }
    zwischendateien_aufraeumen(&pool).await;
    assert!(!liegen.exists());
    assert!(!nachbar.exists());
    assert!(fremd.exists(), "nur Zwischendateien des Archivbaus");
    assert!(
        einspielen_frisch.exists(),
        "ein laufendes Einspielen behält seine Datei"
    );
    assert!(!einspielen_alt.exists());
    assert!(
        hochgeladen_frisch.exists(),
        "ein laufender Upload behält seine Datei"
    );
    assert!(!hochgeladen_alt.exists());
    assert!(dir.path().join("hub.sqlite").exists());
}

/// Die Klartext-Kopie ist nur für den Dienst lesbar, von Anfang an.
#[cfg(unix)]
#[tokio::test]
async fn vollkopie_ist_nur_fuer_den_dienst_lesbar() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("hub.sqlite");
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            sqlx::sqlite::SqliteConnectOptions::new()
                .filename(&pfad)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    crate::db::migrate(&pool).await.unwrap();
    let voll = bauen::vollkopie(&pool, 1).await.unwrap();
    let modus = std::fs::metadata(voll.pfad()).unwrap().permissions().mode();
    assert_eq!(modus & 0o077, 0, "{modus:o}");
}

/// Eine Zwischendatei entsteht nur neu und privat. Ein vorhandener Pfad bleibt unberührt, auch
/// nicht beim Aufräumen des gescheiterten Versuchs.
#[cfg(unix)]
#[test]
fn zwischendatei_ueberschreibt_und_loescht_keinen_vorhandenen_pfad() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir
        .path()
        .join("lifeline-zwischen-archiv-1-block1-0.sqlite");
    let (eigene, handle) = bauen::Zwischendatei::anlegen(pfad.clone()).unwrap();
    drop(handle);
    let modus = std::fs::metadata(&pfad).unwrap().permissions().mode();
    assert_eq!(modus & 0o077, 0, "{modus:o}");
    drop(eigene);
    assert!(!pfad.exists());

    std::fs::write(&pfad, b"fremd").unwrap();
    assert!(bauen::Zwischendatei::anlegen(pfad.clone()).is_err());
    assert_eq!(std::fs::read(&pfad).unwrap(), b"fremd");
}

/// LLH-1976 (`src/AGENTS.md`, „Backend — ETB live verteilen“): der Eintrag am Skelett geht nach
/// dem Commit mit seiner ID hinaus; das Skelett bleibt lesbar.
#[tokio::test]
async fn abgelaufener_block_verteilt_seinen_etb_eintrag() {
    let pool = crate::db::test_pool().await;
    let leit = leitung(&pool).await;
    schluessel(&pool).await;
    let id = einsatz(&pool, leit).await;
    frist(&pool, id, K::Personenauskunft, 60).await;
    assert!(archivieren(&pool, id, Utc::now()).await.unwrap());
    let spaeter = crate::zeit::formatiere_utc(Utc::now() + chrono::Duration::days(61));
    let live = crate::live::LiveHub::new();
    let mut rx = live.abonniere(id);
    let (anzahl, luecken) =
        crate::etb::nachlauf::klammer(&pool, abgelaufene_bloecke_loeschen(&pool, &live, &spaeter))
            .await;
    assert_eq!(anzahl.unwrap(), 1);
    assert!(
        luecken.is_empty(),
        "{}",
        crate::etb::nachlauf::melde(&luecken)
    );
    let etb_id: i64 = sqlx::query_scalar("SELECT MAX(id) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let nachricht = rx.try_recv().expect("etb-Ereignis");
    assert_eq!(nachricht.event, crate::live::LiveEvent::Etb);
    assert!(
        nachricht.data.contains(&format!(r#""etb_id":{etb_id}"#)),
        "{}",
        nachricht.data
    );
}

/// Eine kleine SQLite-Datei unter `dir`, wie sie `bauen::oeffnen` erwartet (es legt nichts an).
async fn kleine_datei(dir: &std::path::Path) -> std::path::PathBuf {
    let pfad = dir.join("block.sqlite");
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            sqlx::sqlite::SqliteConnectOptions::new()
                .filename(&pfad)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    sqlx::query("CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('a')")
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
    pfad
}

/// LLH-2186 (DATEI-03): Eine Archivdatei öffnet gehärtet: kein vertrautes Schema, Prüfung der
/// Zellgrößen, Defensive-Modus (`writable_schema` lässt sich nicht einschalten).
#[tokio::test]
async fn eine_archivdatei_oeffnet_gehaertet() {
    let dir = tempfile::tempdir().unwrap();
    let pool = bauen::oeffnen(&kleine_datei(dir.path()).await, false)
        .await
        .unwrap();
    let wert = |pragma: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(pragma)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    assert_eq!(wert("PRAGMA trusted_schema").await, 0);
    assert_eq!(wert("PRAGMA cell_size_check").await, 1);
    sqlx::query("PRAGMA writable_schema = ON")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(wert("PRAGMA writable_schema").await, 0);
    pool.close().await;
}

/// LLH-2186 (DATEI-03): Ist die Frist einer fremden Archivdatei verstrichen, bricht jede
/// Anweisung ab, auch eine, die nie endet; mit neuer Frist geht es weiter.
#[tokio::test]
async fn eine_verstrichene_frist_bricht_jede_anweisung_ab() {
    let dir = tempfile::tempdir().unwrap();
    let frist = bauen::Frist::ab_jetzt(std::time::Duration::from_secs(60));
    let pool = bauen::oeffnen_fremd(&kleine_datei(dir.path()).await, &frist)
        .await
        .unwrap();
    frist.bis(std::time::Instant::now());
    let endlos = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) \
                  SELECT COUNT(*) FROM n";
    assert!(sqlx::query_scalar::<_, i64>(endlos)
        .fetch_one(&pool)
        .await
        .is_err());
    assert!(frist.hat_abgebrochen());
    frist.bis(std::time::Instant::now() + std::time::Duration::from_secs(60));
    let x: String = sqlx::query_scalar("SELECT x FROM t")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(x, "a");
    pool.close().await;
}

/// LLH-2186 (DATEI-03): Eine beschädigte Datei ist kein Archivblock; das sagt die Prüfung der
/// Seiten, bevor eine Migration auf ihr läuft.
#[tokio::test]
async fn eine_beschaedigte_datei_ist_kein_archivblock() {
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("block.sqlite");
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            sqlx::sqlite::SqliteConnectOptions::new()
                .filename(&pfad)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    crate::db::migrate(&pool).await.unwrap();
    pool.close().await;
    // Seite 2 (eine Tabelle der Migrationen) mit Unsinn überschreiben.
    let mut bytes = std::fs::read(&pfad).unwrap();
    let seite: usize = u16::from_be_bytes([bytes[16], bytes[17]]).into();
    bytes[seite..seite + 64].fill(0xA5);
    std::fs::write(&pfad, bytes).unwrap();
    let archiv = bauen::oeffnen(&pfad, false).await.unwrap();
    let fehler = einspielen::migrieren(&archiv).await.unwrap_err();
    assert!(fehler.to_string().contains("kein Archivblock"), "{fehler}");
    archiv.close().await;
}

/// LLH-2186 (Review): Ein Trigger einer fremden Datei, der beim Migrieren läuft, belegt weder
/// beliebig Speicher (Länge eines Werts) noch beliebig Platte (Seitenzahl der Datei).
#[tokio::test]
async fn eine_fremde_datei_waechst_nicht_ohne_grenze() {
    let dir = tempfile::tempdir().unwrap();
    let frist = bauen::Frist::ab_jetzt(std::time::Duration::from_secs(60));
    let pool = bauen::oeffnen_fremd(&kleine_datei(dir.path()).await, &frist)
        .await
        .unwrap();
    let zu_lang = format!("SELECT length(zeroblob({}))", bauen::LAENGE_MAX + 1);
    assert!(sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(zu_lang))
        .fetch_one(&pool)
        .await
        .is_err());
    // Bis 64 MiB darf die kleine Datei wachsen, darüber nicht.
    let mut fehler = None;
    for _ in 0..12 {
        if let Err(e) = sqlx::query("INSERT INTO t VALUES (zeroblob(8 * 1024 * 1024))")
            .execute(&pool)
            .await
        {
            fehler = Some(e.to_string());
            break;
        }
    }
    assert!(
        fehler.is_some_and(|f| f.contains("full")),
        "Datei wuchs ohne Grenze"
    );
    assert!(!frist.hat_abgebrochen());
    pool.close().await;
}
