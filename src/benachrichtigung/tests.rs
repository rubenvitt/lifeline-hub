//! Katalog-, Text- und Speicher-Tests der Benachrichtigungen. Auflösung, Routen und Zustellung
//! belegt `tests/benachrichtigung.rs` gegen echte Testdaten.

use super::*;
use crate::einsatz::schwaerzung_registry::{klassifikation_von, Klassifikation};
use chrono::{DateTime, Utc};

fn t(s: &str) -> DateTime<Utc> {
    crate::zeit::parse_utc(s).unwrap()
}

/// Katalog LLH-1142 E1 (Entscheidung 22.10.2026): dazu Vermisstenmeldung und Unwetter, das der
/// Browser erkennt und nur bei Warnstufe rot meldet (LLH-1425), und die ungültige Übernahme der
/// Führung (LLH-1491).
#[test]
fn alarm_sind_genau_die_alarme_des_katalogs() {
    let alarm: Vec<BenachrichtigungArt> = BenachrichtigungArt::ALLE
        .iter()
        .copied()
        .filter(|a| a.stufe() == BenachrichtigungStufe::Alarm)
        .collect();
    assert_eq!(
        alarm,
        vec![
            BenachrichtigungArt::Sofortmeldung,
            BenachrichtigungArt::SofortmeldungEskaliert,
            BenachrichtigungArt::AuftragUeberfaellig,
            BenachrichtigungArt::AbloesungFaellig,
            BenachrichtigungArt::Vermisstenmeldung,
            BenachrichtigungArt::Unwetter,
            BenachrichtigungArt::FuehrungUngueltig,
        ]
    );
    // Eine gültige Übernahme der Führung wartet auf eine Entscheidung, sie ist kein Alarm
    // (LLH-1491).
    assert_eq!(
        BenachrichtigungArt::FuehrungUebernommen.stufe(),
        BenachrichtigungStufe::Hinweis
    );
    // Die übrigen neuen Quellen aus LLH-1425 sind Eingänge.
    assert_eq!(
        BenachrichtigungArt::RueckmeldungUeberfaellig.stufe(),
        BenachrichtigungStufe::Hinweis
    );
}

#[test]
fn org_arten_sind_aufnahme_und_neuer_einsatz_und_unwetter_nur_einstellung() {
    let org: Vec<_> = BenachrichtigungArt::ALLE
        .iter()
        .filter(|a| a.ist_org())
        .collect();
    assert_eq!(
        org,
        vec![
            &BenachrichtigungArt::EinsatzAufnahme,
            &BenachrichtigungArt::EinsatzNeu,
            &BenachrichtigungArt::AdapterEingriff,
            &BenachrichtigungArt::AdapterGestoert,
            &BenachrichtigungArt::AdapterWiederOk,
            &BenachrichtigungArt::AufbewahrungOhneFrist,
            &BenachrichtigungArt::EinsatzleitungNotweg,
            &BenachrichtigungArt::EinsatzArchiviert,
            &BenachrichtigungArt::Einsatzvorschlag,
        ]
    );
    let nur: Vec<_> = BenachrichtigungArt::ALLE
        .iter()
        .filter(|a| a.nur_einstellung())
        .collect();
    assert_eq!(nur, vec![&BenachrichtigungArt::Unwetter]);
}

/// Störungen einer Anbindung (LLH-2026): Eingänge an die Admins der Org, nie am Einsatz
/// einstellbar, ohne Modul.
#[test]
fn adapter_arten_sind_eingang_und_nicht_am_einsatz_einstellbar() {
    for art in [
        BenachrichtigungArt::AdapterEingriff,
        BenachrichtigungArt::AdapterGestoert,
        BenachrichtigungArt::AdapterWiederOk,
    ] {
        assert_eq!(art.stufe(), BenachrichtigungStufe::Hinweis, "{art:?}");
        assert!(art.ist_org(), "{art:?}");
        assert!(!art.vorgabe_einstellbar(), "{art:?}");
    }
    assert_eq!(BenachrichtigungBezugTyp::Adapter.modul(), None);
}

/// Eine Benachrichtigung hängt an genau einem Ort: einem Einsatz oder einem Adapter (LLH-2026).
#[tokio::test]
async fn benachrichtigung_hat_genau_einen_ort() {
    let pool = crate::db::test_pool().await;
    crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
        .await
        .unwrap();
    let (benutzer_id, org_id): (i64, i64) =
        sqlx::query_as("SELECT id, org_id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    sqlx::query("INSERT INTO adapter (id, org_id, art, name, intervall_s) VALUES ('a1', ?, 'test', 'Quelle', 60)")
        .bind(org_id)
        .execute(&pool)
        .await
        .unwrap();
    let einsatz_id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'E') RETURNING id",
    )
    .bind(org_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let einfuegen = |einsatz: Option<i64>, adapter: Option<&'static str>| {
        let pool = pool.clone();
        async move {
            sqlx::query(
                "INSERT INTO benachrichtigung (einsatz_id, adapter_id, benutzer_id, art, stufe, \
                     bezug_typ, bezug_id, erstellt_at) \
                 VALUES (?, ?, ?, 'adapter_eingriff', 'hinweis', 'adapter', 1, '2026-11-22 10:00:00')",
            )
            .bind(einsatz)
            .bind(adapter)
            .bind(benutzer_id)
            .execute(&pool)
            .await
        }
    };
    assert!(einfuegen(None, Some("a1")).await.is_ok());
    assert!(einfuegen(Some(einsatz_id), None).await.is_ok());
    assert!(einfuegen(None, None).await.is_err());
    assert!(einfuegen(Some(einsatz_id), Some("a1")).await.is_err());
}

#[test]
fn jedes_bezugsmodul_steht_im_modulkatalog() {
    for typ in BenachrichtigungBezugTyp::ALLE {
        if let Some(m) = typ.modul() {
            assert!(
                crate::einsatz::modul::MODUL_KEYS.contains(&m),
                "{}: Modul {m} unbekannt",
                typ.as_str()
            );
        }
    }
}

/// Liest die Werte einer `CHECK (<spalte> IN (...))`-Liste aus dem Tabellen-SQL.
fn check_liste(sql: &str, spalte: &str) -> Vec<String> {
    let start = sql
        .find(&format!("CHECK ({spalte} IN ("))
        .unwrap_or_else(|| panic!("CHECK auf {spalte} fehlt"));
    let rest = &sql[start + format!("CHECK ({spalte} IN (").len()..];
    let ende = rest.find(')').unwrap();
    rest[..ende]
        .split(',')
        .map(|w| w.trim().trim_matches('\'').to_string())
        .collect()
}

/// Die CHECK-Listen der Migration müssen genau `ALLE` tragen — sonst lehnt die DB eine gültige
/// Art ab oder nimmt eine ungültige an.
#[tokio::test]
async fn check_listen_entsprechen_dem_katalog() {
    let pool = crate::db::test_pool().await;
    let sql: String = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'benachrichtigung'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let arten: Vec<String> = BenachrichtigungArt::ALLE
        .iter()
        .map(|a| a.as_str().to_string())
        .collect();
    assert_eq!(check_liste(&sql, "art"), arten);
    let stufen: Vec<String> = BenachrichtigungStufe::ALLE
        .iter()
        .map(|s| s.as_str().to_string())
        .collect();
    assert_eq!(check_liste(&sql, "stufe"), stufen);
}

/// Die Detailzeile darf nie einen Scrub-Wert zeigen (`src/AGENTS.md`, Aufbewahrung): jede
/// Quelle ist in der Schwärzungs-Registry als Retain erfasst und existiert im Schema.
#[tokio::test]
async fn detail_liest_nur_retain_spalten() {
    let pool = crate::db::test_pool().await;
    for (tabelle, spalte) in text::DETAIL_ABLOESUNG_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "abloesung: {tabelle}.{spalte} ist kein Retain-Wert"
        );
    }
    // Hinweise zur ablösenden Einheit (LLH-1131): beide Einheiten der Schicht; der gebündelte
    // Wechselzeitpunkt (LLH-1555): Blöcke an Einheiten und ihr Name.
    for (tabelle, spalte) in text::DETAIL_ABLOESER_SPALTEN
        .iter()
        .chain(text::DETAIL_SCHICHTPLAN_WECHSEL_SPALTEN.iter())
    {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "abloeser: {tabelle}.{spalte} ist kein Retain-Wert"
        );
        let sql = format!("SELECT {spalte} FROM {tabelle} LIMIT 0");
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .fetch_all(&pool)
            .await
            .unwrap_or_else(|e| panic!("{tabelle}.{spalte}: {e}"));
    }
    for typ in BenachrichtigungBezugTyp::ALLE {
        let Some((tabelle, spalte)) = text::detail_quelle(typ) else {
            continue;
        };
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{}: {tabelle}.{spalte} ist kein Retain-Wert",
            typ.as_str()
        );
        let sql = format!("SELECT {spalte} FROM {tabelle} LIMIT 0");
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .fetch_all(&pool)
            .await
            .unwrap_or_else(|e| panic!("{tabelle}.{spalte}: {e}"));
        if tabelle != "einsatz" {
            let sql = format!("SELECT einsatz_id FROM {tabelle} LIMIT 0");
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .fetch_all(&pool)
                .await
                .unwrap_or_else(|e| panic!("{tabelle} ohne einsatz_id: {e}"));
        }
    }
}

/// Dasselbe für die Detailzeile der Empfänger-Zeile eines Auftrags (Quittung, LLH-1212), die
/// mehrere Spalten liest.
#[tokio::test]
async fn detail_der_auftrag_empfaenger_zeile_liest_nur_retain_spalten() {
    let pool = crate::db::test_pool().await;
    for &(tabelle, spalte) in text::AUFTRAG_EMPFAENGER_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{tabelle}.{spalte} ist kein Retain-Wert"
        );
        let sql = format!("SELECT {spalte} FROM {tabelle} LIMIT 0");
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .fetch_all(&pool)
            .await
            .unwrap_or_else(|e| panic!("{tabelle}.{spalte}: {e}"));
    }
    // Die Abfrage nennt keine Scrub-Spalte der Empfänger-Zeile.
    for scrub in ["snap_anzeige", "funktion_text", "extern_bezeichnung"] {
        assert!(
            !text::AUFTRAG_EMPFAENGER_SQL.contains(scrub),
            "Detailzeile liest {scrub}"
        );
    }
}

/// Dasselbe für die Detailzeile eines Fahrzeugs (LLH-1290): der Snapshot ist Retain, der Name im
/// Stamm `fahrzeug` gehört keinem Einsatz und wird nie geschwärzt (Guard 4 der Registry); die
/// einzige Scrub-Spalte der Disposition, `bemerkung`, liest die Abfrage nicht.
#[tokio::test]
async fn detail_eines_fahrzeugs_liest_nur_retain_spalten() {
    let pool = crate::db::test_pool().await;
    assert!(matches!(
        klassifikation_von("einsatz_fahrzeug", "snap_funkrufname"),
        Some(Klassifikation::Retain(_))
    ));
    assert_eq!(klassifikation_von("fahrzeug", "funkrufname"), None);
    for sql in [text::FAHRZEUG_DETAIL_SQL, text::AUFTRAG_EMPFAENGER_SQL] {
        assert!(
            !sql.contains("bemerkung"),
            "Detailzeile liest bemerkung: {sql}"
        );
    }
    sqlx::query(text::FAHRZEUG_DETAIL_SQL)
        .bind(0_i64)
        .bind(0_i64)
        .fetch_optional(&pool)
        .await
        .expect("Abfrage der Detailzeile");
}

/// Dasselbe für den Sprung zu einer Chat-Nachricht (Erwähnung, LLH-1220): nur der Kanal.
#[test]
fn sprung_zur_chat_nachricht_liest_nur_retain_spalten() {
    for &(tabelle, spalte) in text::CHAT_NACHRICHT_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{tabelle}.{spalte} ist kein Retain-Wert"
        );
    }
}

/// Dasselbe für den Sprung von „Dienst zu lang“ zur laufenden Schicht (LLH-2429): Schicht und
/// Gliederung, kein Scrub-Wert.
#[tokio::test]
async fn sprung_zur_laufenden_schicht_liest_nur_retain_spalten() {
    for &(tabelle, spalte) in text::LAUFENDE_SCHICHT_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{tabelle}.{spalte} ist kein Retain-Wert"
        );
    }
    let pool = crate::db::test_pool().await;
    sqlx::query(text::LAUFENDE_SCHICHT_SQL)
        .bind(0_i64)
        .bind(0_i64)
        .fetch_optional(&pool)
        .await
        .expect("Abfrage der laufenden Schicht");
}

/// Dasselbe für die Stufe 0 der Sprünge zur Einheit (LLH-2482): nur, ob sie aufgelöst ist.
#[tokio::test]
async fn sprung_zur_aufgeloesten_einheit_liest_nur_retain_spalten() {
    for &(tabelle, spalte) in text::EINHEIT_AUFGELOEST_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{tabelle}.{spalte} ist kein Retain-Wert"
        );
    }
    let pool = crate::db::test_pool().await;
    sqlx::query(text::EINHEIT_AUFGELOEST_SQL)
        .bind(0_i64)
        .bind(0_i64)
        .fetch_optional(&pool)
        .await
        .expect("Abfrage der aufgelösten Einheit");
}

#[test]
fn jede_tabellenspalte_der_benachrichtigung_ist_retain() {
    for spalte in [
        "id",
        "einsatz_id",
        "benutzer_id",
        "art",
        "stufe",
        "bezug_typ",
        "bezug_id",
        "ausloeser_id",
        "erstellt_at",
        "quittiert_at",
        "erledigt_at",
        "gerufen_at",
        "einheit_id",
    ] {
        assert!(
            matches!(
                klassifikation_von("benachrichtigung", spalte),
                Some(Klassifikation::Retain(_))
            ),
            "benachrichtigung.{spalte}"
        );
    }
}

#[test]
fn pfade_folgen_den_deeplinks() {
    use BenachrichtigungBezugTyp as B;
    let p = |typ, id| text::pfad(7, Bezug::neu(typ, id));
    assert_eq!(p(B::Einsatz, 7), "/einsaetze/7");
    assert_eq!(p(B::Meldung, 3), "/einsaetze/7/meldungen?meldung=3");
    // Die Übernahme in die Lage springt zur Zeile der Meldung in der Lage-Sicht (LLH-1062,
    // LLH-2429).
    assert_eq!(
        p(B::LageUebernahme, 3),
        "/einsaetze/7/lagemeldungen?meldung=3"
    );
    // Jede Benachrichtigung zu einer Nachforderung springt zu ihrer Karte (LLH-2429).
    for typ in [
        B::Nachforderung,
        B::NachforderungAngefordert,
        B::NachforderungZugesagt,
        B::NachforderungUnterwegs,
        B::NachforderungEingetroffen,
        B::NachforderungAbgelehnt,
    ] {
        assert_eq!(
            p(typ, 5),
            "/einsaetze/7/nachforderungen?nachforderung=5",
            "{}",
            typ.as_str()
        );
    }
    // Der Ablauf einer Kopplung öffnet „Verlängern“ am Gerät (LLH-2429).
    assert_eq!(
        p(B::GeraetKopplung, 6),
        "/einsaetze/7/einstellungen/geraete?kopplung=6"
    );
    assert_eq!(p(B::Auftrag, 4), "/einsaetze/7/auftraege?auftrag=4");
    // Ohne gelesene Zeile die Liste; `bilden` setzt den Auftrag ein.
    assert_eq!(p(B::AuftragEmpfaenger, 4), "/einsaetze/7/auftraege");
    assert_eq!(p(B::Befehl, 5), "/einsaetze/7/auftraege/befehle/5");
    assert_eq!(p(B::Lagebericht, 6), "/einsaetze/7/lageberichte/6");
    // Eine fällige Erinnerung springt zu ihrer Karte (LLH-1467).
    assert_eq!(
        p(B::Erinnerung, 9),
        "/einsaetze/7/erinnerungen?erinnerung=9"
    );
    assert_eq!(
        p(B::Gefahrengebiet, 8),
        "/einsaetze/7/lagekarte?gefahrengebiet=8"
    );
    assert_eq!(p(B::Person, 9), "/einsaetze/7/personen/9");
    assert_eq!(p(B::Fahrzeug, 2), "/einsaetze/7/fahrzeuge?fahrzeug=2");
    // Jede Benachrichtigung der Ablösung springt zu ihrer Schicht (LLH-1131 Teil II).
    for typ in [
        B::Abloesung,
        B::AbloeserAlarmiert,
        B::AbloeserEingetroffen,
        B::AbloeserBrEingetroffen,
        B::AbloeserAbgerufen,
        B::AbloeserEntfallen,
        B::AbloeserAlarmierungGestrichen,
        B::AbloeserEintreffenGestrichen,
        B::AbloeserWiederhergestellt,
    ] {
        assert_eq!(
            p(typ, 3),
            "/einsaetze/7/abloesung?schicht=3",
            "{}",
            typ.as_str()
        );
    }
    for typ in BenachrichtigungBezugTyp::ALLE {
        assert!(p(typ, 1).starts_with("/einsaetze/7"), "{}", typ.as_str());
    }
}

/// Die Übernahme in die Lage hat keine eigene Art, aber ihren Titel aus dem Bezug (LLH-1062,
/// design.md E2); jeder andere Bezug behält den Titel seiner Art.
#[test]
fn uebernahme_in_die_lage_traegt_ihren_titel_im_bezug() {
    use BenachrichtigungBezugTyp as B;
    assert_eq!(
        text::bezug_titel(B::LageUebernahme),
        Some("In die Lage übernommen")
    );
    assert_eq!(B::LageUebernahme.modul(), Some("lagemeldungen"));
    for typ in BenachrichtigungBezugTyp::ALLE {
        if typ != B::LageUebernahme {
            assert_eq!(text::bezug_titel(typ), None, "{}", typ.as_str());
        }
    }
}

#[test]
fn jede_art_hat_einen_titel() {
    let mut gesehen = std::collections::HashSet::new();
    for art in BenachrichtigungArt::ALLE {
        let titel = text::titel(art);
        assert!(!titel.is_empty());
        assert!(gesehen.insert(titel), "Titel doppelt: {titel}");
    }
}

async fn setup(pool: &SqlitePool) -> (i64, i64) {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Hochwasser Nord') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    (b, e)
}

async fn zeile(
    pool: &SqlitePool,
    e: i64,
    b: i64,
    erstellt_at: &str,
    quittiert_at: Option<&str>,
) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at, quittiert_at) \
         VALUES (?, ?, 'meldung', 'hinweis', 'meldung', 1, ?, ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .bind(erstellt_at)
    .bind(quittiert_at)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn ids(pool: &SqlitePool) -> Vec<i64> {
    sqlx::query_scalar("SELECT id FROM benachrichtigung ORDER BY id")
        .fetch_all(pool)
        .await
        .unwrap()
}

/// design.md D1, LLH-1143 D3: quittierte Zeilen 24 h nach der Quittung, unquittierte 24 h nach
/// dem Entstehen (der Verlauf reicht über eine Schicht; nachgereicht wird nur 12 h).
#[tokio::test]
async fn aufraeumen_loescht_quittierte_und_offene_nach_24_stunden() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let offen_frisch = zeile(&pool, e, b, "2026-06-10 12:00:01", None).await;
    let _offen_alt = zeile(&pool, e, b, "2026-06-10 11:59:59", None).await;
    let quittiert_frisch = zeile(
        &pool,
        e,
        b,
        "2026-06-09 00:00:00",
        Some("2026-06-10 12:00:01"),
    )
    .await;
    let _quittiert_alt = zeile(
        &pool,
        e,
        b,
        "2026-06-09 00:00:00",
        Some("2026-06-10 11:59:59"),
    )
    .await;

    let geloescht = repo::aufraeumen(&pool, t("2026-06-11 12:00:00"))
        .await
        .unwrap();
    assert_eq!(geloescht, 2);
    assert_eq!(ids(&pool).await, vec![offen_frisch, quittiert_frisch]);
}

/// LLH-1495 (design.md D8, Spec „Benachrichtigungen an Spiegeln werden aufgeräumt“): am Hub
/// entstehen Hinweise an Spiegeln, und sie gehen nach denselben Fristen. `benachrichtigung` wird
/// nicht gespiegelt und hat keinen Schutz-Trigger, die eine Anweisung trifft beide.
#[tokio::test]
async fn aufraeumen_schliesst_spiegel_ein() {
    let pool = crate::db::test_pool().await;
    let (b, eigen) = setup(&pool).await;
    let spiegel: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Spiegel') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    zeile(&pool, spiegel, b, "2026-06-10 00:00:00", None).await;
    zeile(
        &pool,
        spiegel,
        b,
        "2026-06-09 00:00:00",
        Some("2026-06-10 00:00:00"),
    )
    .await;
    zeile(&pool, eigen, b, "2026-06-10 00:00:00", None).await;
    zeile(
        &pool,
        eigen,
        b,
        "2026-06-09 00:00:00",
        Some("2026-06-10 00:00:00"),
    )
    .await;
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, spiegel).await;

    let geloescht = repo::aufraeumen(&pool, t("2026-06-11 12:00:00"))
        .await
        .unwrap();
    assert_eq!(geloescht, 4, "die alten Zeilen beider Einsätze");
    assert!(ids(&pool).await.is_empty());
}

/// Der Erinnerungs-Scheduler räumt bei jedem Takt mit ab.
#[tokio::test]
async fn scheduler_takt_raeumt_ab() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    zeile(&pool, e, b, "2026-06-10 00:00:00", None).await;
    crate::erinnerung::scheduler::tick_einmal(&pool, &LiveHub::new(), t("2026-06-11 12:00:00"))
        .await;
    assert!(ids(&pool).await.is_empty());
}

/// Die Zeilen fallen mit dem Einsatz (Purge, Skelett-Löschung): ON DELETE CASCADE.
#[tokio::test]
async fn zeilen_fallen_mit_dem_einsatz() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    zeile(&pool, e, b, "2026-06-11 00:00:00", None).await;
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    assert!(ids(&pool).await.is_empty());
}

#[tokio::test]
async fn liste_reicht_zwoelf_stunden_nach_und_filtert_offen_und_einsatz() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let alt = zeile(&pool, e, b, "2026-06-10 23:00:00", None).await;
    let offen = zeile(&pool, e, b, "2026-06-11 08:00:00", None).await;
    let quittiert = zeile(
        &pool,
        e,
        b,
        "2026-06-11 09:00:00",
        Some("2026-06-11 09:01:00"),
    )
    .await;
    let jetzt = t("2026-06-11 12:00:00");
    let alle: Vec<i64> = repo::liste(&pool, b, false, None, jetzt)
        .await
        .unwrap()
        .into_iter()
        .map(|z| z.id)
        .collect();
    assert_eq!(alle, vec![quittiert, offen], "jüngste zuerst, ohne {alt}");
    let nur_offen: Vec<i64> = repo::liste(&pool, b, true, None, jetzt)
        .await
        .unwrap()
        .into_iter()
        .map(|z| z.id)
        .collect();
    assert_eq!(nur_offen, vec![offen]);
    assert!(repo::liste(&pool, b, false, Some(e + 1), jetzt)
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn quittieren_ist_an_den_empfaenger_gebunden_und_idempotent() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let id = zeile(&pool, e, b, "2026-06-11 08:00:00", None).await;
    assert_eq!(repo::quittieren(&pool, id, b + 1).await.unwrap(), None);
    assert_eq!(repo::quittieren(&pool, id, b).await.unwrap(), Some(true));
    assert_eq!(repo::quittieren(&pool, id, b).await.unwrap(), Some(false));
    assert_eq!(repo::quittieren(&pool, id + 99, b).await.unwrap(), None);
    assert!(repo::laden_eigene(&pool, id, b + 1)
        .await
        .unwrap()
        .is_none());
}

#[tokio::test]
async fn text_nimmt_den_bezug_nur_aus_dem_eigenen_einsatz() {
    let pool = crate::db::test_pool().await;
    let (_, e) = setup(&pool).await;
    let anderer: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Fremd') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let eigen = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::EinsatzNeu,
        Bezug::neu(BenachrichtigungBezugTyp::Einsatz, e),
    )
    .await
    .unwrap();
    assert_eq!(eigen.titel, "Neuer Einsatz");
    assert_eq!(eigen.detail.as_deref(), Some("Hochwasser Nord"));
    assert_eq!(eigen.pfad, format!("/einsaetze/{e}"));

    let fremd = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::EinsatzNeu,
        Bezug::neu(BenachrichtigungBezugTyp::Einsatz, anderer),
    )
    .await
    .unwrap();
    assert_eq!(fremd.detail, None, "Bezug aus einem fremden Einsatz");
}

/// Eine Art, die nur als Schalter besteht, wird nie gemeldet.
#[tokio::test]
async fn unwetter_wird_nicht_gemeldet() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let empfaenger = melden(
        &pool,
        &LiveHub::new(),
        Anlass::neu(
            e,
            BenachrichtigungArt::Unwetter,
            Bezug::neu(BenachrichtigungBezugTyp::Einsatz, e),
        )
        .an(Adressat::Nutzer(b)),
    )
    .await;
    assert!(empfaenger.is_empty());
    assert!(ids(&pool).await.is_empty());
}

/// Die Detailzeile einer Ablösung nennt Einheit und Fälligkeit in der Anzeigezone des Einsatzes
/// (LLH-1209; vorher bildete sie der Client, LFH-692): 13:30 UTC ist in Berlin 15:30, eine
/// eigene Zone des Einsatzes geht der Organisation vor.
#[tokio::test]
async fn detail_der_abloesung_nennt_einheit_und_uhrzeit_in_der_anzeigezone() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let einheit: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
             rhythmus_quelle, faellig_at, angelegt_von_id) \
         VALUES (?, ?, '2026-09-22 09:30:00', 240, 'einheit', '2026-09-22 13:30:00', ?) \
         RETURNING id",
    )
    .bind(e)
    .bind(einheit)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let bezug = Bezug::neu(BenachrichtigungBezugTyp::Abloesung, schicht);
    let detail = |art| {
        let pool = pool.clone();
        async move {
            text::bilden(&pool, e, art, bezug)
                .await
                .unwrap()
                .detail
                .unwrap()
        }
    };
    // Ohne Einstellung gilt die Vorgabe Europe/Berlin, taktisch (LLH-1061); die Vorwarnung
    // nennt die Fälligkeit.
    assert_eq!(
        detail(BenachrichtigungArt::AbloesungVorwarnung).await,
        "Florian 1, 1530"
    );
    sqlx::query("INSERT INTO einsatz_einstellungen (einsatz_id, zeitzone) VALUES (?, 'UTC')")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        detail(BenachrichtigungArt::AbloesungFaellig).await,
        "Florian 1, 1330"
    );
    // Die Organisation wählt „Datum und Uhrzeit“, der Einsatz lässt die Vorgabe. Ihre Zone
    // New York verdrängt die des Einsatzes nicht (LLH-1443): die Uhrzeit bleibt die Ortszeit
    // des Einsatzes.
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, zeitzone, zeitdarstellung) \
         VALUES (1, 'America/New_York', 'datum_uhrzeit')",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(
        detail(BenachrichtigungArt::AbloesungFaellig).await,
        "Florian 1, 13:30"
    );
}

/// Hinweise zur ablösenden Einheit (LLH-1131): der Titel kommt aus dem Bezug, das Detail nennt
/// beide Einheiten der Schicht, nach entfallener Planung nur die abzulösende. Beide neuen Arten
/// sind Hinweise, keine Alarme, und springen in die Ablösung.
#[tokio::test]
async fn hinweis_zur_abloesenden_einheit_nennt_titel_aus_dem_bezug_und_beide_einheiten() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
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
    let rs = einheit("Rettungsstaffel").await;
    let rs2 = einheit("2. Rettungsstaffel").await;
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
             rhythmus_quelle, faellig_at, abloesende_einheit_id, angelegt_von_id) \
         VALUES (?, ?, '2026-09-22 09:30:00', 240, 'einheit', '2026-09-22 13:30:00', ?, ?) \
         RETURNING id",
    )
    .bind(e)
    .bind(rs)
    .bind(rs2)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let art = BenachrichtigungArt::AbloesungAbloeser;
    let t = text::bilden(
        &pool,
        e,
        art,
        Bezug::neu(BenachrichtigungBezugTyp::AbloeserEingetroffen, schicht),
    )
    .await
    .unwrap();
    assert_eq!(t.titel, "Ablösende Einheit eingetroffen");
    assert_eq!(
        t.detail.as_deref(),
        Some("Ablösung für Rettungsstaffel: 2. Rettungsstaffel")
    );
    assert_eq!(
        t.pfad,
        format!("/einsaetze/{e}/abloesung?schicht={schicht}")
    );
    for (typ, titel) in [
        (
            BenachrichtigungBezugTyp::AbloeserAlarmiert,
            "Ablösende Einheit alarmiert",
        ),
        (
            BenachrichtigungBezugTyp::AbloeserBrEingetroffen,
            "Ablösende Einheit im Bereitstellungsraum eingetroffen",
        ),
        (
            BenachrichtigungBezugTyp::AbloeserAbgerufen,
            "Ablösende Einheit abgerufen",
        ),
        // Gestrichene Alarmierung bzw. gestrichenes Eintreffen (LLH-1425).
        (
            BenachrichtigungBezugTyp::AbloeserAlarmierungGestrichen,
            "Alarmierung der ablösenden Einheit gestrichen",
        ),
        (
            BenachrichtigungBezugTyp::AbloeserEintreffenGestrichen,
            "Eintreffen der ablösenden Einheit gestrichen",
        ),
        // Gestrichene Entlassung holt die Planung zurück (LLH-1510).
        (
            BenachrichtigungBezugTyp::AbloeserWiederhergestellt,
            "Planung der ablösenden Einheit wiederhergestellt",
        ),
    ] {
        let t = text::bilden(&pool, e, art, Bezug::neu(typ, schicht))
            .await
            .unwrap();
        assert_eq!(t.titel, titel);
    }
    sqlx::query("UPDATE einsatz_abloesung SET abloesende_einheit_id = NULL WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    let t = text::bilden(
        &pool,
        e,
        art,
        Bezug::neu(BenachrichtigungBezugTyp::AbloeserEntfallen, schicht),
    )
    .await
    .unwrap();
    assert_eq!(t.titel, "Planung der ablösenden Einheit entfallen");
    assert_eq!(t.detail.as_deref(), Some("Ablösung für Rettungsstaffel"));

    // Der Planungshinweis nennt Einheit und Fälligkeit wie Vorwarnung und Fälligkeit.
    let t = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::AbloesungPlanung,
        Bezug::neu(BenachrichtigungBezugTyp::Abloesung, schicht),
    )
    .await
    .unwrap();
    assert_eq!(t.titel, "Keine ablösende Einheit geplant");
    assert_eq!(t.detail.as_deref(), Some("Rettungsstaffel, 1530"));
    for a in [
        BenachrichtigungArt::AbloesungPlanung,
        BenachrichtigungArt::AbloesungAbloeser,
    ] {
        assert_eq!(a.stufe(), BenachrichtigungStufe::Hinweis);
    }
}

/// Dasselbe für die Detailzeile eines Nachforderungs-Status (LLH-1216), die zwei Spalten liest:
/// nur Retain-Werte, und die Abfrage nennt keinen Führungs-Freitext der Nachforderung.
#[tokio::test]
async fn detail_der_nachforderung_liest_nur_retain_spalten() {
    let pool = crate::db::test_pool().await;
    for &(tabelle, spalte) in text::NACHFORDERUNG_SPALTEN {
        assert!(
            matches!(
                klassifikation_von(tabelle, spalte),
                Some(Klassifikation::Retain(_))
            ),
            "{tabelle}.{spalte} ist kein Retain-Wert"
        );
    }
    sqlx::query(text::NACHFORDERUNG_SQL)
        .bind(1)
        .bind(1)
        .fetch_all(&pool)
        .await
        .expect("Abfrage passt zum Schema");
    for scrub in [
        "art",
        "bezeichnung",
        "begruendung",
        "abgelehnt_grund",
        "adressat_bezeichnung",
    ] {
        assert!(
            matches!(
                klassifikation_von("nachforderung", scrub),
                Some(Klassifikation::Scrub(..))
            ),
            "nachforderung.{scrub} ist kein Scrub-Wert mehr"
        );
        let gelesen = text::NACHFORDERUNG_SQL
            .split(" FROM ")
            .next()
            .unwrap()
            .split([' ', ','])
            .any(|w| w == scrub);
        assert!(!gelesen, "Detailzeile liest {scrub}");
    }
}

/// Der Titel nennt den Status aus dem Bezug, auch wenn die Nachforderung inzwischen weiter ist.
#[tokio::test]
async fn nachforderung_titel_nennt_den_status_des_wechsels() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let nf: i64 = sqlx::query_scalar(
        "INSERT INTO nachforderung (einsatz_id, art, bezeichnung, anzahl, adressat_kategorie, \
         prioritaet, status, angefordert_at, erstellt_von_id) \
         VALUES (?, 'RTW', 'Verstärkung', 2, 'nachbar_ea', 'normal', 'eingetroffen', \
         '2026-10-14 09:00:00', ?) RETURNING id",
    )
    .bind(e)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let t = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::NachforderungStatus,
        Bezug::neu(BenachrichtigungBezugTyp::NachforderungZugesagt, nf),
    )
    .await
    .unwrap();
    assert_eq!(t.titel, "Nachforderung zugesagt");
    assert_eq!(t.detail.as_deref(), Some("2× an Nachbar-EA"));
    assert_eq!(
        t.pfad,
        format!("/einsaetze/{e}/nachforderungen?nachforderung={nf}")
    );
    sqlx::query("UPDATE nachforderung SET anzahl = NULL WHERE id = ?")
        .bind(nf)
        .execute(&pool)
        .await
        .unwrap();
    let ohne_anzahl = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::NachforderungStatus,
        Bezug::neu(BenachrichtigungBezugTyp::NachforderungAbgelehnt, nf),
    )
    .await
    .unwrap();
    assert_eq!(ohne_anzahl.titel, "Nachforderung abgelehnt");
    assert_eq!(ohne_anzahl.detail.as_deref(), Some("an Nachbar-EA"));
    let fremd = text::bilden(
        &pool,
        e + 1,
        BenachrichtigungArt::NachforderungStatus,
        Bezug::neu(BenachrichtigungBezugTyp::NachforderungAbgelehnt, nf),
    )
    .await
    .unwrap();
    assert_eq!(fremd.detail, None, "Bezug aus einem fremden Einsatz");
}

/// LLH-1290: Die Detailzeile eines Fahrzeugs nennt den Funkrufnamen wie die Fahrzeugliste: nach
/// dem Umbenennen im Stamm den neuen, im abgeschlossenen Einsatz den Namen vom Disponieren.
#[tokio::test]
async fn detail_eines_fahrzeugs_folgt_dem_stamm() {
    let pool = crate::db::test_pool().await;
    let (_, e) = setup(&pool).await;
    let fz: i64 = sqlx::query_scalar(
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Florian 1') RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let ef: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_fahrzeug (einsatz_id, fahrzeug_id, snap_funkrufname) \
         VALUES (?, ?, 'Florian 1') RETURNING id",
    )
    .bind(e)
    .bind(fz)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE fahrzeug SET funkrufname = 'Florian 1 NEU' WHERE id = ?")
        .bind(fz)
        .execute(&pool)
        .await
        .unwrap();
    let detail = || {
        let pool = pool.clone();
        async move {
            text::bilden(
                &pool,
                e,
                BenachrichtigungArt::WiederVerfuegbar,
                Bezug::neu(BenachrichtigungBezugTyp::Fahrzeug, ef),
            )
            .await
            .unwrap()
            .detail
        }
    };
    assert_eq!(detail().await.as_deref(), Some("Florian 1 NEU"));
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(detail().await.as_deref(), Some("Florian 1"));
}

/// LLH-1511: Ein Hinweis zur ablösenden Einheit nennt die Einheit, die beim Erzeugen gemeint war
/// (`benachrichtigung.einheit_id`), nicht den Spiegel der Schicht: nach dem Umplanen weiter die
/// alte, nach entfallener Planung die entfallene, beim zweiten Ablöser der Liste diesen. Ohne
/// festgehaltene Einheit (Zeilen von vor 0275) bleibt die bisherige Zeile; eine verschwundene
/// Einheit nennt das Detail nicht, statt den Spiegel.
#[tokio::test]
async fn hinweis_zur_abloesenden_einheit_nennt_die_festgehaltene_einheit() {
    let pool = crate::db::test_pool().await;
    let (b, e) = setup(&pool).await;
    let mut ids = Vec::new();
    for name in [
        "Rettungsstaffel",
        "2. Rettungsstaffel",
        "3. Rettungsstaffel",
    ] {
        ids.push(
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
    let (rs, rs2, rs3) = (ids[0], ids[1], ids[2]);
    // Geplant ist inzwischen rs3 (umgeplant oder als erster der Liste im Spiegel).
    let schicht: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
             rhythmus_quelle, faellig_at, abloesende_einheit_id, angelegt_von_id) \
         VALUES (?, ?, '2026-09-22 09:30:00', 240, 'einheit', '2026-09-22 13:30:00', ?, ?) \
         RETURNING id",
    )
    .bind(e)
    .bind(rs)
    .bind(rs3)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    let detail_durch = |typ, einheit: Option<i64>, durch: Option<i64>| {
        let pool = pool.clone();
        async move {
            text::bilden_mit_einheit(
                &pool,
                e,
                BenachrichtigungArt::AbloesungAbloeser,
                Bezug::neu(typ, schicht),
                text::HinweisEinheiten {
                    einheit_id: einheit,
                    durch_einheit_id: durch,
                },
            )
            .await
            .unwrap()
            .detail
        }
    };
    let detail = |typ, einheit: Option<i64>| detail_durch(typ, einheit, None);
    use BenachrichtigungBezugTyp as B;
    // LLH-1509: hat eine Untereinheit ausgelöst, folgt sie; eine verschwundene fällt weg.
    assert_eq!(
        detail_durch(B::AbloeserAlarmiert, Some(rs2), Some(rs3))
            .await
            .as_deref(),
        Some("Ablösung für Rettungsstaffel: 2. Rettungsstaffel (durch 3. Rettungsstaffel)")
    );
    assert_eq!(
        detail_durch(B::AbloeserAlarmiert, Some(rs2), Some(rs2 + 1000))
            .await
            .as_deref(),
        Some("Ablösung für Rettungsstaffel: 2. Rettungsstaffel")
    );
    assert_eq!(
        detail(B::AbloeserAlarmiert, Some(rs2)).await.as_deref(),
        Some("Ablösung für Rettungsstaffel: 2. Rettungsstaffel"),
        "die gemeinte Einheit, nicht der Spiegel"
    );
    assert_eq!(
        detail(B::AbloeserAlarmiert, None).await.as_deref(),
        Some("Ablösung für Rettungsstaffel: 3. Rettungsstaffel"),
        "alte Zeile ohne Einheit: wie bisher der Spiegel"
    );

    sqlx::query("UPDATE einsatz_abloesung SET abloesende_einheit_id = NULL WHERE id = ?")
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        detail(B::AbloeserEntfallen, Some(rs3)).await.as_deref(),
        Some("Ablösung für Rettungsstaffel: 3. Rettungsstaffel"),
        "„entfallen“ nennt die entfallene Einheit"
    );
    assert_eq!(
        detail(B::AbloeserEntfallen, None).await.as_deref(),
        Some("Ablösung für Rettungsstaffel")
    );

    // Verschwunden (gelöscht) oder aus einem anderen Einsatz: kein Name, auch nicht der Spiegel.
    sqlx::query("UPDATE einsatz_abloesung SET abloesende_einheit_id = ? WHERE id = ?")
        .bind(rs3)
        .bind(schicht)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        detail(B::AbloeserEntfallen, Some(rs2 + 1000))
            .await
            .as_deref(),
        Some("Ablösung für Rettungsstaffel")
    );
}

// ───────────────────── Ort Adapter (LLH-2026) ─────────────────────

/// Org mit Admin („admin“), zweitem Admin, inaktivem Admin, Führungskraft, Admin einer fremden
/// Org und Adapter `a1` („Quelle“). Liefert `(pool, org_id, [admin, admin2, inaktiv,
/// fuehrungskraft, fremd])`.
async fn adapter_umgebung() -> (SqlitePool, i64, [i64; 5]) {
    let pool = crate::db::test_pool().await;
    crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
        .await
        .unwrap();
    let (admin, org_id): (i64, i64) =
        sqlx::query_as("SELECT id, org_id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    let fremde_org: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Fremd') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let konto = |org: i64,
                 name: &'static str,
                 system: &'static str,
                 org_rolle: &'static str,
                 aktiv: bool| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, \
                     system_rolle, org_rolle, aktiv) VALUES (?, ?, ?, 'x', ?, ?, ?) RETURNING id",
            )
            .bind(org)
            .bind(name)
            .bind(name)
            .bind(system)
            .bind(org_rolle)
            .bind(aktiv)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let admin2 = konto(org_id, "admin2", "admin", "keine", true).await;
    let inaktiv = konto(org_id, "alt", "admin", "keine", false).await;
    let fk = konto(org_id, "fk", "keiner", "fuehrungskraft", true).await;
    let fremd = konto(fremde_org, "fremd", "admin", "keine", true).await;
    sqlx::query(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s, einstellungen, \
             angehalten_grund, letzter_fehler_art, letzter_fehler_status) \
         VALUES ('a1', ?, 'test', 'Quelle', 60, '{\"url\":\"https://nutzer:pw@ziel.example\"}', \
                 'abgelehnt', 'abgelehnt', 401)",
    )
    .bind(org_id)
    .execute(&pool)
    .await
    .unwrap();
    (pool, org_id, [admin, admin2, inaktiv, fk, fremd])
}

async fn konto_laden(pool: &SqlitePool, id: i64) -> crate::auth::Benutzer {
    sqlx::query_as(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
             aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ?",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

fn adapter_anlass(org_id: i64, art: BenachrichtigungArt) -> Anlass {
    Anlass::adapter(
        org_id,
        "a1",
        art,
        Bezug::neu(BenachrichtigungBezugTyp::Adapter, 7),
    )
}

#[tokio::test]
async fn adapter_anlass_erreicht_nur_admins_der_org() {
    let (pool, org_id, [admin, admin2, ..]) = adapter_umgebung().await;
    let live = crate::live::LiveHub::new();
    let empfaenger = melden(
        &pool,
        &live,
        adapter_anlass(org_id, BenachrichtigungArt::AdapterEingriff),
    )
    .await;
    assert_eq!(empfaenger, vec![admin, admin2]);
    let zeilen: Vec<(Option<i64>, Option<String>, String, i64)> = sqlx::query_as(
        "SELECT einsatz_id, adapter_id, stufe, bezug_id FROM benachrichtigung ORDER BY benutzer_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            (None, Some("a1".into()), "hinweis".into(), 7),
            (None, Some("a1".into()), "hinweis".into(), 7),
        ]
    );
}

#[tokio::test]
async fn adapter_art_abgeschaltet_ist_still() {
    let (pool, org_id, [admin, admin2, ..]) = adapter_umgebung().await;
    sqlx::query(
        "INSERT INTO benutzer_einstellungen (benutzer_id, schluessel, wert, geaendert_at) \
         VALUES (?, ?, '[\"adapter_gestoert\"]', '2026-11-22 10:00:00')",
    )
    .bind(admin2)
    .bind(crate::benutzer_einstellungen::SCHLUESSEL_BENACHRICHTIGUNGEN_AUS)
    .execute(&pool)
    .await
    .unwrap();
    let live = crate::live::LiveHub::new();
    let laut = melden(
        &pool,
        &live,
        adapter_anlass(org_id, BenachrichtigungArt::AdapterGestoert),
    )
    .await;
    assert_eq!(laut, vec![admin]);
    let still: String =
        sqlx::query_scalar("SELECT stufe FROM benachrichtigung WHERE benutzer_id = ?")
            .bind(admin2)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(still, "still");
}

#[tokio::test]
async fn adapter_zeile_nur_fuer_admin_der_org_lesbar() {
    let (pool, _, [admin, _, _, fk, fremd]) = adapter_umgebung().await;
    let darf = |id: i64| {
        let pool = pool.clone();
        async move {
            let b = konto_laden(&pool, id).await;
            adapter::darf_lesen(&pool, &b, "a1").await.unwrap()
        }
    };
    assert!(darf(admin).await);
    assert!(!darf(fk).await);
    assert!(!darf(fremd).await);
    sqlx::query("UPDATE benutzer SET system_rolle = 'keiner' WHERE id = ?")
        .bind(admin)
        .execute(&pool)
        .await
        .unwrap();
    assert!(!darf(admin).await);
}

#[tokio::test]
async fn adapter_geloescht_nimmt_seine_zeilen_mit() {
    let (pool, org_id, _) = adapter_umgebung().await;
    let live = crate::live::LiveHub::new();
    melden(
        &pool,
        &live,
        adapter_anlass(org_id, BenachrichtigungArt::AdapterEingriff),
    )
    .await;
    sqlx::query("DELETE FROM adapter WHERE id = 'a1'")
        .execute(&pool)
        .await
        .unwrap();
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn adapter_text_nennt_name_und_fehler() {
    let (pool, _, _) = adapter_umgebung().await;
    let eingriff = adapter::text(&pool, BenachrichtigungArt::AdapterEingriff, "a1")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(eingriff.titel, "Anbindung braucht Eingriff");
    assert_eq!(
        eingriff.detail.as_deref(),
        Some("Quelle · Zugang abgelehnt (401)")
    );
    assert_eq!(eingriff.pfad, "/admin/einstellungen/anbindungen/adapter/a1");

    sqlx::query(
        "UPDATE adapter SET angehalten_grund = NULL, letzter_fehler_art = 'status', \
             letzter_fehler_status = 503 WHERE id = 'a1'",
    )
    .execute(&pool)
    .await
    .unwrap();
    let gestoert = adapter::text(&pool, BenachrichtigungArt::AdapterGestoert, "a1")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(gestoert.titel, "Anbindung gestört");
    assert_eq!(
        gestoert.detail.as_deref(),
        Some("Quelle · Ziel antwortete mit Fehler (503)")
    );
    let ok = adapter::text(&pool, BenachrichtigungArt::AdapterWiederOk, "a1")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(ok.titel, "Anbindung läuft wieder");
    assert_eq!(ok.detail.as_deref(), Some("Quelle"));
    // Nie Einstellungen (URL mit Zugangsdaten) im Text.
    for t in [&eingriff, &gestoert, &ok] {
        let alles = format!("{} {:?} {}", t.titel, t.detail, t.pfad);
        assert!(
            !alles.contains("ziel.example") && !alles.contains("pw@"),
            "{alles}"
        );
    }
    // Ein verschwundener Adapter hat keinen Text.
    assert!(
        adapter::text(&pool, BenachrichtigungArt::AdapterEingriff, "weg")
            .await
            .unwrap()
            .is_none()
    );
}

#[test]
fn adapter_pfad_kodiert_die_kennung() {
    assert_eq!(
        adapter::pfad("a b/c"),
        "/admin/einstellungen/anbindungen/adapter/a%20b%2Fc"
    );
}

#[tokio::test]
async fn erledigen_adapter_quittiert_offene() {
    let (pool, org_id, _) = adapter_umgebung().await;
    let live = crate::live::LiveHub::new();
    melden(
        &pool,
        &live,
        adapter_anlass(org_id, BenachrichtigungArt::AdapterGestoert),
    )
    .await;
    assert_eq!(erledigen_adapter(&pool, &live, org_id, "a1").await, 2);
    let offen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE quittiert_at IS NULL")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(offen, 0);
    assert_eq!(erledigen_adapter(&pool, &live, org_id, "a1").await, 0);
}

/// Die Detailzeile einer Adapter-Meldung liest Org-Stammdaten des Adapters, nie seine
/// Einstellungen (LLH-2026; neben der Schwärzung, die nur Einsatzdaten kennt).
#[tokio::test]
async fn detail_adapter_liest_nur_adapterspalten() {
    let pool = crate::db::test_pool().await;
    // Das SQL der Detailzeile liest genau diese Liste, nicht mehr.
    let sql = adapter::detail_sql();
    for (_, spalte) in adapter::DETAIL_ADAPTER_SPALTEN {
        assert!(sql.contains(spalte), "{spalte} fehlt in {sql}");
    }
    assert!(!sql.contains("einstellungen"), "{sql}");
    assert!(!sql.contains('*'), "{sql}");
    for (tabelle, spalte) in adapter::DETAIL_ADAPTER_SPALTEN {
        assert_eq!(*tabelle, "adapter");
        assert_ne!(*spalte, "einstellungen");
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "SELECT {spalte} FROM {tabelle} LIMIT 0"
        )))
        .fetch_all(&pool)
        .await
        .unwrap_or_else(|e| panic!("{tabelle}.{spalte}: {e}"));
    }
}

/// Ein Hinweis trägt seinen Ausweg (LLH-2459): „Viel Speicher belegt“ springt in die Sektion
/// „Speicher“ der Einsatz-Einstellungen, die Belegung und Orte zum Aufräumen zeigt.
#[tokio::test]
async fn speicherhinweis_springt_in_die_sektion_speicher() {
    let pool = crate::db::test_pool().await;
    let (_, e) = setup(&pool).await;
    let t = text::bilden(
        &pool,
        e,
        BenachrichtigungArt::SpeicherKontingent,
        Bezug::neu(BenachrichtigungBezugTyp::Einsatz, e),
    )
    .await
    .unwrap();
    assert_eq!(t.pfad, format!("/einsaetze/{e}/einstellungen/speicher"));
}

/// LLH-2283 (D6): der Titel des Notwegs nennt weder Grund noch Namen.
#[test]
fn notweg_titel() {
    assert_eq!(
        text::titel(BenachrichtigungArt::EinsatzleitungNotweg),
        "Weitere Einsatzverwaltung im Notweg bestimmt"
    );
}
