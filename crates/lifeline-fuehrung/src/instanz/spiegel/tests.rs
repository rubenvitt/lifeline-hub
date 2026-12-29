//! Liefern und Übernehmen gegeneinander (design.md D5–D7), mit zwei Datenbanken ohne Leitung: der
//! Führer liefert, der Spiegel übernimmt, bis nichts mehr kommt.

use super::kontingent::Kontingent;
use super::liefern::{self, Absender, Budget};
use super::paket::EinsatzStand;
use super::uebernehmen::{self, Empfaenger};
use sqlx::SqlitePool;
use std::collections::HashMap;

async fn exec(pool: &SqlitePool, sql: &str) {
    sqlx::query(sqlx::AssertSqlSafe(sql.to_string()))
        .execute(pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"));
}

async fn eine<T>(pool: &SqlitePool, sql: &str) -> T
where
    T: Send + Unpin + for<'r> sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
        .fetch_one(pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

/// Org 1 und eine Kopplung je Seite. Der Führer meldet sich (ELW), der Spiegel wird gemeldet
/// (Hub): Push wie im häufigsten Fall.
async fn zwei_seiten() -> (SqlitePool, SqlitePool) {
    let f = crate::db::test_pool().await;
    // Die Ursprungskennung braucht die eigene Instanzkennung (LLH-1497).
    crate::instanz::identitaet::load_or_create(&f)
        .await
        .unwrap();
    let s = crate::db::test_pool().await;
    // Die Ursprungskennung braucht die eigene Instanzkennung (LLH-1497).
    crate::instanz::identitaet::load_or_create(&s)
        .await
        .unwrap();
    for (pool, richtung, adresse) in [
        (&f, "meldet_sich", "'https://hub.example.org'"),
        (&s, "wird_gemeldet", "NULL"),
    ] {
        exec(
            pool,
            "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Org')",
        )
        .await;
        exec(
            pool,
            &format!(
                "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
                 gegenueber_name, richtung, zustand, gegenueber_adresse) \
                 VALUES (1, 'gegen', 'x', 'Gegenstelle', '{richtung}', 'aktiv', {adresse})"
            ),
        )
        .await;
        exec(
            pool,
            "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (1, 1, 1, 'hub/1', 'Org')",
        )
        .await;
    }
    (f, s)
}

async fn konto(pool: &SqlitePool, name: &str) -> i64 {
    eine(
        pool,
        &format!(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
             aktiv, erstellt_at, org_rolle) VALUES (1, '{name}', '{name}', 'x', 'keiner', 1, \
             '2026-11-10 00:00:00', 'keine') RETURNING id"
        ),
    )
    .await
}

async fn etb(pool: &SqlitePool, einsatz: i64, lfd: i64, konto: i64) -> i64 {
    eine(
        pool,
        &format!(
            "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit, \
             received_at) VALUES ({einsatz}, {lfd}, 'meldung', 'Eintrag {lfd}', {konto}, \
             '2026-11-10 00:00:00', '2026-11-10 00:00:00') RETURNING id"
        ),
    )
    .await
}

/// Ein Abgleich mit höchstens `zeilen` Zeilen; liefert die Zahl der Lieferungen. Ein Hinweis der
/// Übernahme ist ein Fehler.
async fn abgleichen(f: &SqlitePool, s: &SqlitePool, zeilen: usize) -> usize {
    let (anzahl, hinweise) = abgleichen_mit_hinweisen(f, s, zeilen).await;
    assert!(hinweise.is_empty(), "{hinweise:?}");
    anzahl
}

/// Wie [`abgleichen`], liefert aber die Hinweise der Übernahme, statt an ihnen zu scheitern.
async fn abgleichen_mit_hinweisen(
    f: &SqlitePool,
    s: &SqlitePool,
    zeilen: usize,
) -> (usize, Vec<String>) {
    abgleichen_mit_kontingent(f, s, zeilen, Kontingent::default()).await
}

/// Wie [`abgleichen_mit_hinweisen`] mit dem Kontingent des Spiegels (LLH-2184).
async fn abgleichen_mit_kontingent(
    f: &SqlitePool,
    s: &SqlitePool,
    zeilen: usize,
    kontingent: Kontingent,
) -> (usize, Vec<String>) {
    let (anzahl, hinweise, _) = abgleichen_voll(f, s, zeilen, kontingent).await;
    (anzahl, hinweise)
}

/// Wie [`abgleichen_mit_kontingent`], liefert dazu die geänderten Mitgliedschaften
/// (`Ergebnis::geaenderte_mitglieder`, LLH-2526).
async fn abgleichen_voll(
    f: &SqlitePool,
    s: &SqlitePool,
    zeilen: usize,
    kontingent: Kontingent,
) -> (usize, Vec<String>, Vec<(i64, i64)>) {
    let staende: Vec<(String, i64)> =
        sqlx::query_as("SELECT fremde_kennung, stand FROM einsatz_spiegel")
            .fetch_all(s)
            .await
            .unwrap();
    let staende: HashMap<String, i64> = staende.into_iter().collect();
    // Was das Gegenüber kann, steht je Seite an ihrer Kopplung (LLH-1817, design.md D7).
    let mitarbeit = |p: &SqlitePool| {
        let p = p.clone();
        async move {
            eine::<bool>(
                &p,
                "SELECT gegenueber_rolle_mitarbeit FROM instanz_kopplung WHERE id = 1",
            )
            .await
        }
    };
    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: mitarbeit(f).await,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut budget = Budget::neu(1024 * 1024);
    budget.zeilen = zeilen;
    let mut fc = f.begin().await.unwrap();
    let mut lieferungen = Vec::new();
    for e in liefern::list_gefuehrt(&mut fc, 1, &staende).await.unwrap() {
        let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
        let seit = staende.get(&k).copied().unwrap_or(0);
        if let Some(l) = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", seit, &mut budget)
            .await
            .unwrap()
        {
            lieferungen.push(l);
        }
    }
    fc.commit().await.unwrap();
    let gegenueber_mitarbeit = mitarbeit(s).await;
    let mut sc = s.begin().await.unwrap();
    let e = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 1,
        org_id: 1,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent,
    };
    let mut hinweise = Vec::new();
    let mut mitglieder = Vec::new();
    for l in &lieferungen {
        let erg = uebernehmen::uebernehmen(&mut sc, &e, l).await.unwrap();
        hinweise.extend(erg.hinweise);
        mitglieder.extend(erg.geaenderte_mitglieder);
        let _ = EinsatzStand {
            kennung: l.kennung.clone(),
            stand: erg.stand,
            bruch: Vec::new(),
            aussen: None,
        };
    }
    sc.commit().await.unwrap();
    (lieferungen.len(), hinweise, mitglieder)
}

#[tokio::test]
async fn ein_einsatz_kommt_vollstaendig_und_in_der_reihenfolge_der_laufenden_nummer_an() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd) \
         VALUES (1, 'Hochwasser', 2026, 1) RETURNING id",
    )
    .await;
    // Am Hub gibt es schon einen eigenen Einsatz mit derselben Nummer.
    exec(
        &s,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd) VALUES (1, 'Eigen', 2026, 1)",
    )
    .await;
    for lfd in 1..=300 {
        etb(&f, einsatz, lfd, erika).await;
    }
    let mut runden = 0;
    while abgleichen(&f, &s, 120).await > 0 {
        runden += 1;
        assert!(runden < 20, "Abgleich endet nicht");
    }
    assert!(runden >= 3, "Budget teilt die Lieferung ({runden} Runden)");
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    let lfd: Vec<i64> =
        sqlx::query_scalar("SELECT lfd_nr FROM etb_eintrag WHERE einsatz_id = ? ORDER BY id")
            .bind(spiegel)
            .fetch_all(&s)
            .await
            .unwrap();
    assert_eq!(
        lfd,
        (1..=300).collect::<Vec<_>>(),
        "alle, keiner doppelt, in Reihenfolge"
    );
    let name: String = eine(
        &s,
        &format!(
            "SELECT b.anzeigename FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {spiegel} AND e.lfd_nr = 7"
        ),
    )
    .await;
    assert_eq!(name, "Erika", "Verfasser über den Stellvertreter");
    let (aktiv, rolle): (i64, String) = sqlx::query_as(
        "SELECT b.aktiv, b.system_rolle FROM spiegel_konto k JOIN benutzer b ON b.id = k.benutzer_id",
    )
    .fetch_one(&s)
    .await
    .unwrap();
    assert_eq!(
        (aktiv, rolle.as_str()),
        (0, "keiner"),
        "Stellvertreter meldet sich nie an"
    );
    let bezeichnung: String = eine(
        &s,
        &format!("SELECT bezeichnung FROM einsatz WHERE id = {spiegel}"),
    )
    .await;
    assert_eq!(bezeichnung, "Hochwasser");

    // Änderung, Löschung und Umbenennung kommen mit dem nächsten Abgleich.
    exec(
        &f,
        &format!("UPDATE einsatz SET bezeichnung = 'Hochwasser Süd' WHERE id = {einsatz}"),
    )
    .await;
    exec(
        &f,
        &format!("UPDATE benutzer SET anzeigename = 'Erika M.' WHERE id = {erika}"),
    )
    .await;
    let neu = etb(&f, einsatz, 301, erika).await;
    exec(&f, &format!("DELETE FROM etb_eintrag WHERE id = {neu}")).await;
    let uhs: i64 = eine(
        &f,
        &format!(
            "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES ({einsatz}, 'sonstige', 'UHS 1', {erika}, {erika}) RETURNING id"
        ),
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES ({uhs}, 'bett', 'Bett 1')"
        ),
    )
    .await;
    while abgleichen(&f, &s, 120).await > 0 {}
    let bezeichnung: String = eine(
        &s,
        &format!("SELECT bezeichnung FROM einsatz WHERE id = {spiegel}"),
    )
    .await;
    assert_eq!(bezeichnung, "Hochwasser Süd");
    let anzahl: i64 = eine(
        &s,
        &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {spiegel}"),
    )
    .await;
    assert_eq!(anzahl, 300, "gelöschte Zeile fehlt auch im Spiegel");
    let platz: String = eine(
        &s,
        &format!(
            "SELECT p.bezeichnung FROM uhs_platz p JOIN uhs u ON u.id = p.uhs_id \
             WHERE u.einsatz_id = {spiegel}"
        ),
    )
    .await;
    assert_eq!(platz, "Bett 1", "Kind über die Elternzeile abgebildet");
    let name: String = eine(
        &s,
        "SELECT b.anzeigename FROM spiegel_konto k JOIN benutzer b ON b.id = k.benutzer_id",
    )
    .await;
    // Die Umbenennung allein ändert keine Einsatzzeile; sie kommt mit der nächsten Zeile, die
    // auf das Konto zeigt (hier die UHS).
    assert_eq!(name, "Erika M.");
}

#[tokio::test]
async fn verweis_auf_eine_spaeter_geaenderte_zeile_kommt_vorher_mit() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    let meldung: i64 = eine(
        &f,
        &format!(
            "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, ereigniszeit, \
             eingang_at, erfasst_von_id) VALUES ({einsatz}, 1, 'A', 'funk', 'M', \
             '2026-11-10 00:00:00', '2026-11-10 00:00:00', {erika}) RETURNING id"
        ),
    )
    .await;
    let eintrag = etb(&f, einsatz, 1, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET meldung_id = {meldung} WHERE id = {eintrag}"),
    )
    .await;
    // Die Meldung ändert sich danach: ihr Stand liegt über dem des Eintrags.
    exec(
        &f,
        &format!("UPDATE meldung SET inhalt = 'M2' WHERE id = {meldung}"),
    )
    .await;
    // Ein Budget von zwei Zeilen endet vor der Meldung.
    abgleichen(&f, &s, 2).await;
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    let verweis: Option<String> = eine(
        &s,
        &format!(
            "SELECT m.inhalt FROM etb_eintrag e LEFT JOIN meldung m ON m.id = e.meldung_id \
             WHERE e.einsatz_id = {spiegel}"
        ),
    )
    .await;
    assert_eq!(
        verweis.as_deref(),
        Some("M2"),
        "Meldung kam mit dem Eintrag"
    );
}

#[tokio::test]
async fn stammdaten_bildet_die_meldende_seite_ab_und_demo_bleibt_draussen() {
    let (f, s) = zwei_seiten().await;
    // Ein Fahrzeug vom Hub (Herkunft am ELW) und ein geliehenes, das es nur am ELW gibt.
    let hub_fahrzeug: i64 = eine(
        &s,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1') RETURNING id",
    )
    .await;
    let elw_fahrzeug: i64 = eine(
        &f,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO stammdaten_herkunft (kopplung_org_id, org_id, art, fremder_schluessel, \
             lokaler_schluessel) VALUES (1, 1, 'fahrzeug', '{hub_fahrzeug}', '{elw_fahrzeug}')"
        ),
    )
    .await;
    let geliehen: i64 = eine(
        &f,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Leih 1') RETURNING id",
    )
    .await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    for (fz, name) in [(elw_fahrzeug, "Hub 1"), (geliehen, "Leih 1")] {
        exec(
            &f,
            &format!(
                "INSERT INTO einsatz_fahrzeug (einsatz_id, fahrzeug_id, snap_funkrufname) \
                 VALUES ({einsatz}, {fz}, '{name}')"
            ),
        )
        .await;
    }
    let demo: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Übung') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO demo_import (org_id, einsatz_id, bericht) VALUES (1, {demo}, '{{}}')"
        ),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    let anzahl: i64 = eine(&s, "SELECT COUNT(*) FROM einsatz_spiegel").await;
    assert_eq!(anzahl, 1, "Demo-Einsatz wird nicht gespiegelt");
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    let zeilen: Vec<(String, Option<i64>)> = sqlx::query_as(
        "SELECT snap_funkrufname, fahrzeug_id FROM einsatz_fahrzeug WHERE einsatz_id = ? \
         ORDER BY snap_funkrufname",
    )
    .bind(spiegel)
    .fetch_all(&s)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            ("Hub 1".to_string(), Some(hub_fahrzeug)),
            ("Leih 1".to_string(), None),
        ],
        "Hub-Fahrzeug über die Herkunft, geliehenes leer mit Schnappschuss"
    );
}

#[tokio::test]
async fn unbekannte_freigabestufe_haelt_den_spiegel_an() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    etb(&f, einsatz, 1, erika).await;
    while abgleichen(&f, &s, 500).await > 0 {}
    let vorher: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    let kennung: String = eine(&s, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    let l = super::paket::EinsatzLieferung {
        kennung,
        org: "hub/1".into(),
        org_id: 1,
        freigabestufe: "nur_lage".into(),
        seit: vorher,
        bis: vorher + 10,
        ..Default::default()
    };
    let mut sc = s.acquire().await.unwrap();
    let e = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 1,
        org_id: 1,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: Kontingent::default(),
    };
    let erg = uebernehmen::uebernehmen(&mut sc, &e, &l).await.unwrap();
    assert_eq!(erg.stand, vorher, "Stand bleibt");
    assert!(erg
        .hinweise
        .iter()
        .any(|h| h.contains("Freigabestufe unbekannt")));
}

#[tokio::test]
async fn die_volltextsuche_findet_gespiegelte_eintraege() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit, \
             received_at) VALUES ({einsatz}, 1, 'meldung', 'Deichbruch bei Kilometer 4', {erika}, \
             '2026-11-10 00:00:00', '2026-11-10 00:00:00')"
        ),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    let treffer: i64 = eine(
        &s,
        "SELECT COUNT(*) FROM etb_eintrag_fts WHERE etb_eintrag_fts MATCH 'Deichbruch'",
    )
    .await;
    assert_eq!(treffer, 1);
}

/// CodeRabbit auf #1266: eine Zeile, deren Abhängigkeit das Restbudget sprengt, geht nur als
/// erste des Pakets. Nach einer früheren Lieferung wartet der Einsatz, ohne das Budget zu
/// verbrauchen; mit frischem Budget kommt er voran.
#[tokio::test]
async fn grosse_abhaengigkeit_nach_einer_frueheren_lieferung_wartet() {
    use super::paket::ZEILEN_MAX;
    let (f, _) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    let meldung: i64 = eine(
        &f,
        &format!(
            "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, ereigniszeit, \
             eingang_at, erfasst_von_id) VALUES ({einsatz}, 1, 'A', 'funk', 'M', \
             '2026-11-10 00:00:00', '2026-11-10 00:00:00', {erika}) RETURNING id"
        ),
    )
    .await;
    let eintrag = etb(&f, einsatz, 1, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET meldung_id = {meldung} WHERE id = {eintrag}"),
    )
    .await;
    // Die Meldung wächst danach weit über das Restbudget; ihr Stand liegt über dem des Eintrags.
    exec(
        &f,
        &format!(
            "UPDATE meldung SET inhalt = '{}' WHERE id = {meldung}",
            "x".repeat(20_000)
        ),
    )
    .await;
    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .remove(0);
    let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
    let groesse = |l: &super::paket::EinsatzLieferung| {
        l.zeilen
            .iter()
            .map(|z| serde_json::to_vec(z).unwrap().len())
            .sum::<usize>()
    };

    // Eine frühere Lieferung hat das Paket angebrochen: höchstens die Zeilen vor der Meldung,
    // und nie mehr Bytes, als übrig waren.
    let mut seit = 0;
    let mut runden = 0;
    loop {
        let mut budget = Budget::neu(4_000);
        budget.zeilen = ZEILEN_MAX - 1;
        let vorher = budget.clone();
        let Some(l) = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", seit, &mut budget)
            .await
            .unwrap()
        else {
            assert_eq!(budget.bytes, vorher.bytes, "Budget unverbraucht zurück");
            assert_eq!(budget.zeilen, vorher.zeilen);
            break;
        };
        assert!(groesse(&l) <= vorher.bytes, "Lieferung bleibt im Budget");
        assert!(l.bis > seit);
        seit = l.bis;
        runden += 1;
        assert!(runden < 10, "Liefern endet nicht");
    }
    let rest: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_aenderung WHERE einsatz_id = ? AND stand > ?",
    )
    .bind(einsatz)
    .bind(seit)
    .fetch_one(&mut *fc)
    .await
    .unwrap();
    assert!(rest > 0, "die Meldung steht noch aus");

    // Als erste des Pakets geht es weiter, bis nichts mehr aussteht.
    loop {
        let mut budget = Budget::neu(4_000);
        let Some(l) = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", seit, &mut budget)
            .await
            .unwrap()
        else {
            break;
        };
        assert!(l.bis > seit, "Fortschritt");
        seit = l.bis;
        runden += 1;
        assert!(runden < 20, "Liefern endet nicht");
    }
    let rest: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_aenderung WHERE einsatz_id = ? AND stand > ?",
    )
    .bind(einsatz)
    .bind(seit)
    .fetch_one(&mut *fc)
    .await
    .unwrap();
    assert_eq!(rest, 0, "alles geliefert");
}

/// CodeRabbit auf #1266: `gegen_id` trifft nur ein echtes Konto der Org des Einsatzes. Ein Konto
/// einer anderen Org und ein Stellvertreter (auch einer anderen Kopplung) zählen nicht; dann
/// greift der Stellvertreter dieser Kopplung.
#[tokio::test]
async fn gegen_id_auf_ein_fremdes_konto_wird_stellvertreter() {
    use super::abbildung::konto_lokal;
    use super::paket::KontoAngabe;
    let (_, s) = zwei_seiten().await;
    let eigen = konto(&s, "eigen").await;
    exec(
        &s,
        "INSERT INTO organisation (id, name) VALUES (2, 'Fremd')",
    )
    .await;
    let fremd: i64 = eine(
        &s,
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
         aktiv, erstellt_at, org_rolle) VALUES (2, 'fremd', 'fremd', 'x', 'keiner', 1, \
         '2026-11-10 00:00:00', 'keine') RETURNING id",
    )
    .await;
    let mut conn = s.acquire().await.unwrap();
    let angabe = |id: i64, gegen_id: i64| KontoAngabe {
        id,
        anzeigename: format!("Konto {id}"),
        gegen_id: Some(gegen_id),
        ursprung: None,
    };

    let lokal = konto_lokal(&mut conn, 1, 1, 1, false, &angabe(10, eigen))
        .await
        .unwrap();
    assert_eq!(lokal, eigen, "ein Konto der eigenen Org gilt");

    let lokal = konto_lokal(&mut conn, 1, 1, 1, false, &angabe(11, fremd))
        .await
        .unwrap();
    assert_ne!(lokal, fremd, "ein Konto einer anderen Org nie");
    let stellvertreter: i64 =
        sqlx::query_scalar("SELECT benutzer_id FROM spiegel_konto WHERE fremde_id = 11")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(lokal, stellvertreter);

    let lokal = konto_lokal(&mut conn, 1, 1, 1, false, &angabe(12, stellvertreter))
        .await
        .unwrap();
    assert_ne!(lokal, stellvertreter, "ein Stellvertreter nie");
}

/// Ein Absender vor LLH-1629 liefert eine genutzte Katalog-Sprechgruppe nicht mit. Der Spiegel
/// rückt dann trotzdem vor (mit Hinweis), statt bis zu dessen Update stehen zu bleiben; ein
/// neuer Absender liefert sie nach, dort wartet der Spiegel.
#[tokio::test]
async fn ohne_katalogzeile_eines_aelteren_absenders_rueckt_der_spiegel_vor() {
    let (f, s) = zwei_seiten().await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    let abschnitt: i64 = eine(
        &f,
        &format!(
            "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES ({einsatz}, 'Nord') \
             RETURNING id"
        ),
    )
    .await;
    let sg: i64 = eine(
        &f,
        "INSERT INTO sprechgruppe (org_id, bezeichnung, betriebsart) VALUES (1, 'Kanal 7', 'DMO') \
         RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatzabschnitt_sprechgruppe (abschnitt_id, sprechgruppe_id) \
             VALUES ({abschnitt}, {sg})"
        ),
    )
    .await;
    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut budget = Budget::neu(1024 * 1024);
    let mut fc = f.begin().await.unwrap();
    let staende = HashMap::new();
    let e = liefern::list_gefuehrt(&mut fc, 1, &staende)
        .await
        .unwrap()
        .remove(0);
    let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
    let mut l = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", 0, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung");
    fc.commit().await.unwrap();
    assert!(l.katalog);
    let voll = l.clone();
    let vorher = l.zeilen.len();
    l.zeilen
        .retain(|z| !(z.art == "sprechgruppe" && z.schluessel == sg.to_string()));
    assert_eq!(l.zeilen.len(), vorher - 1, "Katalogzeile war mitgeliefert");
    let empf = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 1,
        org_id: 1,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: Kontingent::default(),
    };
    for (katalog, rueckt_vor) in [(true, false), (false, true)] {
        l.katalog = katalog;
        let mut sc = s.begin().await.unwrap();
        let erg = uebernehmen::uebernehmen(&mut sc, &empf, &l).await.unwrap();
        assert!(
            erg.hinweise.iter().any(|h| h.contains("Bezug fehlt")),
            "{:?}",
            erg.hinweise
        );
        assert_eq!(erg.stand == l.bis, rueckt_vor, "katalog = {katalog}");
        sc.rollback().await.unwrap();
    }

    // Der ältere Absender liefert wirklich, danach kommt er mit Update: Mit der nächsten Änderung
    // des Einsatzes holt der Spiegel die übersprungene Zuordnung samt Sprechgruppe nach.
    l.katalog = false;
    let mut sc = s.begin().await.unwrap();
    uebernehmen::uebernehmen(&mut sc, &empf, &l).await.unwrap();
    sc.commit().await.unwrap();
    let zuordnungen = "SELECT COUNT(*) FROM einsatzabschnitt_sprechgruppe z \
         JOIN einsatzabschnitt a ON a.id = z.abschnitt_id JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE e.spiegel = 1";
    assert_eq!(eine::<i64>(&s, zuordnungen).await, 0);
    let ab: i64 = eine(&s, "SELECT katalog_ab FROM einsatz_spiegel").await;
    assert!(ab >= 2, "{ab}");
    // Eine kürzere Wiederholung unterhalb des Merkers (Budget): Stand höchstens davor, Merker bleibt.
    let mut kurz = l.clone();
    kurz.katalog = true;
    kurz.seit = ab - 2;
    kurz.bis = ab - 1;
    kurz.zeilen
        .retain(|z| z.stand > kurz.seit && z.stand <= kurz.bis);
    let mut sc = s.begin().await.unwrap();
    let erg = uebernehmen::uebernehmen(&mut sc, &empf, &kurz)
        .await
        .unwrap();
    assert_eq!(erg.stand, ab - 1);
    let merker: Option<i64> = sqlx::query_scalar("SELECT katalog_ab FROM einsatz_spiegel")
        .fetch_one(&mut *sc)
        .await
        .unwrap();
    assert_eq!(merker, Some(ab));
    sc.rollback().await.unwrap();
    // Eine Wiederholung über den Merker nach verlorener Antwort, in der die Zuordnung wieder
    // scheitert: Der Stand fällt vor sie zurück, obwohl er schon höher stand.
    let mut wieder = l.clone();
    wieder.katalog = true;
    wieder.seit = 1;
    wieder.zeilen.retain(|z| z.stand > wieder.seit);
    let hoeher = "UPDATE einsatz_spiegel SET stand = stand + 50";
    let mut sc = s.begin().await.unwrap();
    sqlx::query(hoeher).execute(&mut *sc).await.unwrap();
    let erg = uebernehmen::uebernehmen(&mut sc, &empf, &wieder)
        .await
        .unwrap();
    assert_eq!(erg.stand, ab - 1);
    sc.rollback().await.unwrap();
    // Gelingt eine solche Wiederholung bis zum Merker, gilt höchstens ihr Ende: Was der ältere
    // Absender danach noch übersprungen haben kann, kommt erneut.
    let mut bis_merker = voll.clone();
    bis_merker.katalog = true;
    bis_merker.seit = 1;
    bis_merker.bis = ab;
    bis_merker.zeilen.retain(|z| {
        (z.art == "sprechgruppe" && z.schluessel == sg.to_string())
            || (z.stand > 1 && z.stand <= ab)
    });
    let mut sc = s.begin().await.unwrap();
    sqlx::query(hoeher).execute(&mut *sc).await.unwrap();
    let erg = uebernehmen::uebernehmen(&mut sc, &empf, &bis_merker)
        .await
        .unwrap();
    assert_eq!(erg.stand, ab);
    let merker: Option<i64> = sqlx::query_scalar("SELECT katalog_ab FROM einsatz_spiegel")
        .fetch_one(&mut *sc)
        .await
        .unwrap();
    assert_eq!(merker, None);
    sc.rollback().await.unwrap();
    exec(
        &f,
        &format!("UPDATE einsatzabschnitt SET name = 'Nord 2' WHERE id = {abschnitt}"),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    assert_eq!(eine::<i64>(&s, zuordnungen).await, 1, "nachgeholt");
    assert!(
        eine::<Option<i64>>(&s, "SELECT katalog_ab FROM einsatz_spiegel")
            .await
            .is_none()
    );
}

#[tokio::test]
async fn ein_spiegel_bekommt_nie_die_id_eines_entfernten_demo_einsatzes() {
    let (f, s) = zwei_seiten().await;
    exec(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd) \
         VALUES (1, 'Hochwasser', 2026, 1)",
    )
    .await;
    // Am Hub war ein Demo-Einsatz 40, er ist entfernt; seine ID bleibt gesperrt (LFH-690).
    exec(
        &s,
        "INSERT INTO demo_import (org_id, einsatz_id, entfernt_at, bericht) \
         VALUES (1, 40, '2026-11-10 00:00:00', '{}')",
    )
    .await;
    while abgleichen(&f, &s, 120).await > 0 {}
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    assert_eq!(
        spiegel, 41,
        "über der gesperrten Demo-ID, nicht MAX(id)+1 = 1"
    );
    let herkunft: String = eine(
        &s,
        "SELECT lokaler_schluessel FROM spiegel_herkunft WHERE art = 'einsatz'",
    )
    .await;
    assert_eq!(herkunft, "41");
}

/// Ein Einsatz des Führers mit der Nummer `E-2026-0001` und den Zahlen `jahr`/`lfd`, dazu ein
/// Eintrag im Einsatztagebuch als übrige Lieferung.
async fn fuehrer_einsatz(f: &SqlitePool, jahr: i64, lfd: i64) -> i64 {
    let erika = konto(f, "Erika").await;
    let id: i64 = eine(
        f,
        &format!(
            "INSERT INTO einsatz (org_id, bezeichnung, einsatznummer_intern, nummer_jahr, \
             nummer_lfd) VALUES (1, 'Hochwasser', 'E-2026-0001', {jahr}, {lfd}) RETURNING id"
        ),
    )
    .await;
    etb(f, id, 1, erika).await;
    id
}

/// (Nummerntext, Jahr, laufende Nummer, ETB-Einträge) des Spiegels.
async fn spiegel_nummer(s: &SqlitePool) -> (Option<String>, Option<i64>, Option<i64>, i64) {
    sqlx::query_as(
        "SELECT e.einsatznummer_intern, e.nummer_jahr, e.nummer_lfd, \
         (SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = e.id) \
         FROM einsatz e JOIN einsatz_spiegel s ON s.einsatz_id = e.id",
    )
    .fetch_one(s)
    .await
    .unwrap()
}

/// Spec `einsatznummer`, „Die Zahlen eines Spiegels liegen in festen Grenzen“ (LLH-1859): Eine
/// laufende Nummer nahe am Höchstwert kommt leer an, Text und übrige Zeilen kommen trotzdem.
#[tokio::test]
async fn eine_laufende_nummer_ausserhalb_der_grenze_kommt_leer_mit_hinweis_an() {
    let (f, s) = zwei_seiten().await;
    let id = fuehrer_einsatz(&f, 2026, i64::MAX).await;
    let mut hinweise = Vec::new();
    loop {
        let (anzahl, h) = abgleichen_mit_hinweisen(&f, &s, 120).await;
        hinweise.extend(h);
        if anzahl == 0 {
            break;
        }
    }
    assert_eq!(
        spiegel_nummer(&s).await,
        (Some("E-2026-0001".into()), None, None, 1)
    );
    assert!(
        hinweise.iter().any(|h| h.contains("Einsatznummer")),
        "{hinweise:?}"
    );
    // Auch eine spätere Fassung des Kopfs (Aktualisierung des Spiegels) kommt nicht durch.
    exec(
        &f,
        &format!("UPDATE einsatz SET bezeichnung = 'Hochwasser Nord' WHERE id = {id}"),
    )
    .await;
    let (_, h) = abgleichen_mit_hinweisen(&f, &s, 120).await;
    assert!(h.iter().any(|h| h.contains("Einsatznummer")), "{h:?}");
    assert_eq!(
        spiegel_nummer(&s).await,
        (Some("E-2026-0001".into()), None, None, 1)
    );
}

#[tokio::test]
async fn ein_unplausibles_jahr_kommt_leer_an() {
    let (f, s) = zwei_seiten().await;
    fuehrer_einsatz(&f, 99999, 3).await;
    let (_, hinweise) = abgleichen_mit_hinweisen(&f, &s, 120).await;
    assert_eq!(hinweise.len(), 1, "{hinweise:?}");
    let (_, jahr, lfd, _) = spiegel_nummer(&s).await;
    assert_eq!((jahr, lfd), (None, None));
}

/// Gültige Zahlen kommen unverändert und ohne Hinweis an (`abgleichen` scheitert an jedem).
#[tokio::test]
async fn gueltige_zahlen_kommen_unveraendert_an() {
    let (f, s) = zwei_seiten().await;
    fuehrer_einsatz(&f, 2026, 12).await;
    while abgleichen(&f, &s, 120).await > 0 {}
    assert_eq!(
        spiegel_nummer(&s).await,
        (Some("E-2026-0001".into()), Some(2026), Some(12), 1)
    );
}

#[tokio::test]
async fn die_eigene_einsatznummer_zaehlt_spiegel_nicht_mit() {
    let (_f, s) = zwei_seiten().await;
    let erika = konto(&s, "Erika").await;
    exec(
        &s,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd, \
         einsatznummer_intern, spiegel) VALUES (1, 'Spiegel', 2026, 7, 'E-2026-0001', 1)",
    )
    .await;
    let jetzt = chrono::DateTime::parse_from_rfc3339("2026-06-01T12:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let eigen = crate::einsatz::repo::anlegen_zum(
        &s,
        crate::einsatz::repo::NeuerEinsatzDaten {
            bezeichnung: "Eigen",
            stichwort: None,
            einsatzart: None,
            begonnen_at: None,
            ort: Default::default(),
            vorlage_id: None,
        },
        erika,
        jetzt,
    )
    .await
    .unwrap();
    assert_eq!(
        eigen.einsatznummer_intern.as_deref(),
        Some("E-2026-0001"),
        "Nummer des Spiegels belegt die eigene nicht, und die Zählung springt nicht über ihn"
    );
}

#[tokio::test]
async fn eine_zeile_ueber_der_paketgrenze_kommt_als_hinweis_und_haelt_den_abgleich_nicht_an() {
    use super::paket::{RESERVE, SPIEGEL_MAX, ZEILE_MAX};
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd) \
         VALUES (1, 'Hochwasser', 2026, 1) RETURNING id",
    )
    .await;
    etb(&f, einsatz, 1, erika).await;
    let gross: i64 = etb(&f, einsatz, 2, erika).await;
    sqlx::query("UPDATE etb_eintrag SET inhalt = ? WHERE id = ?")
        .bind("x".repeat(ZEILE_MAX + 1))
        .bind(gross)
        .execute(&f)
        .await
        .unwrap();
    etb(&f, einsatz, 3, erika).await;

    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    // Erster Einsatz eines leeren Pakets: dort ging eine übergroße Zeile bisher allein mit und
    // trieb das Paket über die Grenze.
    let mut budget = Budget::neu(SPIEGEL_MAX - RESERVE);
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .remove(0);
    let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
    let l = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", 0, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung");
    fc.commit().await.unwrap();
    assert!(
        serde_json::to_vec(&l).unwrap().len() < SPIEGEL_MAX - RESERVE,
        "Paket bleibt unter der Grenze"
    );
    let z = l
        .zeilen
        .iter()
        .find(|z| z.art == "etb_eintrag" && z.schluessel == gross.to_string())
        .expect("die große Zeile ist dabei");
    assert!(z.zu_gross && z.daten.is_none());

    let mut sc = s.begin().await.unwrap();
    let erg = uebernehmen::uebernehmen(
        &mut sc,
        &Empfaenger {
            kopplung_id: 1,
            kopplung_org_id: 1,
            org_id: 1,
            meldend: false,
            vor_ort: false,
            gegenueber_mitarbeit: true,
            gegenueber_rollen_rechte: true,
            gegenueber_rollen_lesen: true,
            kontingent: Kontingent::default(),
        },
        &l,
    )
    .await
    .unwrap();
    sc.commit().await.unwrap();
    assert_eq!(erg.stand, l.bis, "der Stand rückt vor");
    assert!(
        erg.hinweise
            .iter()
            .any(|h| h.contains("zu groß für den Abgleich")),
        "{:?}",
        erg.hinweise
    );
    // Nur übernommene Zeilen erledigen einen Hinweis „zu groß“, die große selbst nicht.
    let erledigt: Vec<&str> = erg
        .erledigt
        .iter()
        .filter(|(art, _)| art == "etb_eintrag")
        .map(|(_, s)| s.as_str())
        .collect();
    assert_eq!(erledigt.len(), 2, "{erledigt:?}");
    assert!(!erledigt.contains(&gross.to_string().as_str()));
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    let lfd: Vec<i64> =
        sqlx::query_scalar("SELECT lfd_nr FROM etb_eintrag WHERE einsatz_id = ? ORDER BY lfd_nr")
            .bind(spiegel)
            .fetch_all(&s)
            .await
            .unwrap();
    assert_eq!(lfd, [1, 3], "die übrigen Zeilen kommen an");
}

/// Eine Schwärzung beim Führer nimmt am Spiegel jede gesicherte Kopie und alles Geklärte; offene
/// Zeilen bleiben ohne Kopie und werden weiter gefragt (LLH-1649, Review #1284).
#[tokio::test]
async fn schwaerzung_nimmt_die_kopien_und_laesst_offene_zeilen_weiter_fragen() {
    let (_, pool) = zwei_seiten().await;
    let e: i64 = eine(
        &pool,
        "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'Spiegel', 'k/1') \
         RETURNING id",
    )
    .await;
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, e).await;
    exec(
        &pool,
        &format!(
            "UPDATE einsatz_spiegel SET bruch_offen = 1, kopplung_org_id = 1 WHERE einsatz_id = {e}"
        ),
    )
    .await;
    // entfernt, geklärt, offen, zurückgestellt
    for (schluessel, entfernt, geklaert) in [("1", 1, 1), ("2", 0, 1), ("3", 0, 0), ("4", 0, 2)] {
        sqlx::query(
            "INSERT INTO einsatz_bruchstelle (einsatz_id, art, schluessel, stand, daten, \
             entfernt, geklaert, gesichert_at) \
             VALUES (?, 'einsatz_person', ?, 1, '{\"name\":\"Muster\"}', ?, ?, '2026-11-11 12:00:00')",
        )
        .bind(e)
        .bind(schluessel)
        .bind(entfernt)
        .bind(geklaert)
        .execute(&pool)
        .await
        .unwrap();
    }
    let mut conn = pool.acquire().await.unwrap();
    super::fuehrung::raeume_bruchstelle(&mut conn, e)
        .await
        .unwrap();
    drop(conn);
    let uebrig: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT schluessel, daten FROM einsatz_bruchstelle WHERE einsatz_id = ? ORDER BY schluessel",
    )
    .bind(e)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(uebrig, vec![("3".into(), None), ("4".into(), None)]);
    let offen = format!("SELECT bruch_offen FROM einsatz_spiegel WHERE einsatz_id = {e}");
    assert_eq!(
        eine::<i64>(&pool, &offen).await,
        1,
        "offene Zeilen werden weiter gefragt"
    );

    // Die weiteren Antworten des Führers: Was geklärt ist, geht ganz, statt als leerer Eintrag
    // stehen zu bleiben. Ist nichts mehr offen, fragt der Spiegel nicht mehr.
    let anzahl = format!("SELECT COUNT(*) FROM einsatz_bruchstelle WHERE einsatz_id = {e}");
    let antwort = |unbekannt: Vec<[String; 2]>, bis: &str| super::paket::BruchAntwort {
        kennung: format!("x/{e}"),
        kennt: true,
        unbekannt,
        bis: Some(["einsatz_person".into(), bis.into()]),
    };
    let mut conn = pool.acquire().await.unwrap();
    super::fuehrung::uebernimm_bruch_antworten(
        &mut conn,
        1,
        &[antwort(vec![["einsatz_person".into(), "3".into()]], "3")],
    )
    .await
    .unwrap();
    drop(conn);
    assert_eq!(
        eine::<i64>(&pool, &anzahl).await,
        1,
        "die unbekannte Zeile ist fort"
    );
    assert_eq!(
        eine::<i64>(&pool, &offen).await,
        1,
        "die zurückgestellte kommt noch"
    );
    let mut conn = pool.acquire().await.unwrap();
    super::fuehrung::uebernimm_bruch_antworten(&mut conn, 1, &[antwort(Vec::new(), "4")])
        .await
        .unwrap();
    drop(conn);
    assert_eq!(eine::<i64>(&pool, &anzahl).await, 0);
    assert_eq!(eine::<i64>(&pool, &offen).await, 0);
}

/// LLH-2182, INST-04: Die Antwort eines früheren Führers klärt die Bruchstelle eines Spiegels
/// nicht mehr, sobald die Zuordnung widerrufen oder der Spiegel beendet ist.
#[tokio::test]
async fn bruch_antwort_nach_dem_widerruf_aendert_nichts() {
    let (_, pool) = zwei_seiten().await;
    let mut ids = Vec::new();
    for kennung in ["k/1", "k/2"] {
        let e: i64 = eine(
            &pool,
            &format!(
                "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'Spiegel', \
                 '{kennung}') RETURNING id"
            ),
        )
        .await;
        crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, e).await;
        exec(
            &pool,
            &format!(
                "UPDATE einsatz_spiegel SET bruch_offen = 1, kopplung_org_id = 1, \
                 fremde_kennung = '{kennung}' WHERE einsatz_id = {e}"
            ),
        )
        .await;
        exec(
            &pool,
            &format!(
                "INSERT INTO einsatz_bruchstelle (einsatz_id, art, schluessel, stand, daten, \
                 entfernt, geklaert, gesichert_at) VALUES ({e}, 'einsatz_person', '3', 1, \
                 '{{\"name\":\"Muster\"}}', 0, 0, '2026-11-11 12:00:00')"
            ),
        )
        .await;
        ids.push(e);
    }
    let antwort = |kennung: &str| super::paket::BruchAntwort {
        kennung: kennung.into(),
        kennt: true,
        unbekannt: vec![["einsatz_person".into(), "3".into()]],
        bis: Some(["einsatz_person".into(), "3".into()]),
    };
    let offen = |e: i64| format!("SELECT bruch_offen FROM einsatz_spiegel WHERE einsatz_id = {e}");
    let geklaert =
        |e: i64| format!("SELECT geklaert FROM einsatz_bruchstelle WHERE einsatz_id = {e}");

    // Beendeter Spiegel bei gültiger Zuordnung.
    exec(
        &pool,
        &format!(
            "UPDATE einsatz_spiegel SET beendet_at = '2026-11-22 00:00:00' WHERE einsatz_id = {}",
            ids[0]
        ),
    )
    .await;
    let mut conn = pool.acquire().await.unwrap();
    let ergebnis = super::fuehrung::uebernimm_bruch_antworten(&mut conn, 1, &[antwort("k/1")])
        .await
        .unwrap();
    drop(conn);
    assert!(ergebnis.is_empty(), "beendeter Spiegel");
    assert_eq!(eine::<i64>(&pool, &offen(ids[0])).await, 1);
    assert_eq!(eine::<i64>(&pool, &geklaert(ids[0])).await, 0);

    // Laufender Spiegel einer widerrufenen Zuordnung.
    exec(
        &pool,
        "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-22 00:00:00'",
    )
    .await;
    let mut conn = pool.acquire().await.unwrap();
    let ergebnis = super::fuehrung::uebernimm_bruch_antworten(&mut conn, 1, &[antwort("k/2")])
        .await
        .unwrap();
    drop(conn);
    assert!(ergebnis.is_empty(), "widerrufene Zuordnung");
    assert_eq!(eine::<i64>(&pool, &offen(ids[1])).await, 1);
    assert_eq!(eine::<i64>(&pool, &geklaert(ids[1])).await, 0);
}

// ── Ursprungskennung (LLH-1497, design.md D5) ───────────────────────────────────────────────

#[tokio::test]
async fn nach_ursprung_findet_eigene_und_uebernommene_zeilen_nie_fremde_org_oder_stellvertreter() {
    use super::abbildung::{konto_ursprung, nach_ursprung, ursprung};
    use crate::instanz::stammdaten::StammdatenArt;
    let (pool, _) = zwei_seiten().await;
    crate::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    let ich: String = eine(&pool, "SELECT kennung FROM instanz_identitaet").await;
    // Eigene Zeile: eigenes Präfix.
    let fz: i64 = eine(
        &pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Eigen 1') RETURNING id",
    )
    .await;
    assert_eq!(
        ursprung(
            &mut *pool.acquire().await.unwrap(),
            StammdatenArt::Fahrzeug,
            fz
        )
        .await
        .unwrap()
        .as_deref(),
        Some(format!("{ich}/{fz}").as_str())
    );
    assert_eq!(
        nach_ursprung(
            &mut *pool.acquire().await.unwrap(),
            1,
            StammdatenArt::Fahrzeug,
            &format!("{ich}/{fz}")
        )
        .await
        .unwrap(),
        Some(fz)
    );
    // Eine Zeile einer anderen Org gilt nicht.
    exec(
        &pool,
        "INSERT OR IGNORE INTO organisation (id, name) VALUES (2, 'Fremd')",
    )
    .await;
    let fremd: i64 = eine(
        &pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (2, 'Fremd 1') RETURNING id",
    )
    .await;
    assert_eq!(
        nach_ursprung(
            &mut *pool.acquire().await.unwrap(),
            1,
            StammdatenArt::Fahrzeug,
            &format!("{ich}/{fremd}")
        )
        .await
        .unwrap(),
        None
    );
    // Übernommene Zeile: über die gespeicherte Ursprungskennung.
    let vom_hub: i64 = eine(
        &pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1') RETURNING id",
    )
    .await;
    exec(
        &pool,
        &format!(
            "INSERT INTO stammdaten_herkunft (kopplung_org_id, org_id, art, fremder_schluessel, \
             lokaler_schluessel, ursprung) VALUES (1, 1, 'fahrzeug', '7', '{vom_hub}', 'hub/7')"
        ),
    )
    .await;
    assert_eq!(
        ursprung(
            &mut *pool.acquire().await.unwrap(),
            StammdatenArt::Fahrzeug,
            vom_hub
        )
        .await
        .unwrap()
        .as_deref(),
        Some("hub/7")
    );
    assert_eq!(
        nach_ursprung(
            &mut *pool.acquire().await.unwrap(),
            1,
            StammdatenArt::Fahrzeug,
            "hub/7"
        )
        .await
        .unwrap(),
        Some(vom_hub)
    );
    assert_eq!(
        nach_ursprung(
            &mut *pool.acquire().await.unwrap(),
            1,
            StammdatenArt::Fahrzeug,
            "hub/8"
        )
        .await
        .unwrap(),
        None
    );
    // Ein Stellvertreter hat keine Ursprungskennung und wird nie gewählt.
    let sv = konto(&pool, "stellvertreter").await;
    exec(
        &pool,
        &format!(
            "INSERT INTO spiegel_konto (kopplung_id, fremde_id, benutzer_id) VALUES (1, 99, {sv})"
        ),
    )
    .await;
    assert_eq!(
        konto_ursprung(&mut *pool.acquire().await.unwrap(), sv)
            .await
            .unwrap(),
        None
    );
    assert_eq!(
        nach_ursprung(
            &mut *pool.acquire().await.unwrap(),
            1,
            StammdatenArt::Konto,
            &format!("{ich}/{sv}")
        )
        .await
        .unwrap(),
        None
    );
}

/// Protokoll 2 und 3 verstehen einander (LLH-1497, design.md D7): Die neuen Felder sind optional,
/// fehlen in einer Nachricht von Protokoll 2 und stehen leer gar nicht auf der Leitung.
#[test]
fn die_neuen_felder_sind_optional_und_fehlen_leer_auf_der_leitung() {
    use super::paket::{Antrag, KontoAngabe, Zeile};
    let zeile: Zeile = serde_json::from_value(serde_json::json!({
        "art": "etb_eintrag", "schluessel": "1", "stand": 3, "kategorie": "etb"
    }))
    .unwrap();
    assert!(zeile.ursprung.is_empty());
    let text = serde_json::to_string(&zeile).unwrap();
    assert!(!text.contains("ursprung"), "{text}");
    let konto: KontoAngabe =
        serde_json::from_value(serde_json::json!({"id": 1, "anzeigename": "A"})).unwrap();
    assert_eq!(konto.ursprung, None);
    assert!(!serde_json::to_string(&konto).unwrap().contains("ursprung"));
    let antrag: Antrag = serde_json::from_value(serde_json::json!({
        "id": 1, "kennung": "x/1", "art": "etb", "methode": "POST", "pfad_vorlage": "/",
        "daten": {}, "konto": {"id": 1, "anzeigename": "A"}, "erfasst_at": "2026-11-12 08:00:00"
    }))
    .unwrap();
    assert!(antrag.ursprung.is_empty());
    let l: crate::instanz::stammdaten::StammdatenLieferung =
        serde_json::from_value(serde_json::json!({"art": "konto", "schluessel": "1", "stand": 1}))
            .unwrap();
    assert_eq!(l.ursprung, None);
    // Empfänger am Spiegel (LLH-2586): fehlen bei älteren Gegenstellen und dann auf der Leitung.
    let stand: super::paket::EinsatzStand =
        serde_json::from_value(serde_json::json!({"kennung": "x/1", "stand": 2})).unwrap();
    assert_eq!(stand.aussen, None);
    assert!(!serde_json::to_string(&stand).unwrap().contains("aussen"));
}

#[tokio::test]
async fn ohne_eigene_instanzkennung_gibt_es_keine_erfundene_ursprungskennung() {
    // Liefern aus einer Archivdatei (LLH-1494): dort fehlt `instanz_identitaet`.
    let pool = crate::db::test_pool().await;
    let u = super::abbildung::ursprung(
        &mut *pool.acquire().await.unwrap(),
        crate::instanz::stammdaten::StammdatenArt::Fahrzeug,
        42,
    )
    .await
    .unwrap();
    assert_eq!(u, None);
}

/// LLH-1851: Nach Widerruf und Neuzuordnung derselben Gegen-Org an eine andere Org hier nimmt der
/// Spiegel die Lieferung nicht an. Er bleibt beendet an seiner Zuordnung, und der Absender bekommt
/// Stand 0: Über diese Zuordnung ist nichts übernommen (design.md D2).
#[tokio::test]
async fn eine_zuordnung_einer_anderen_org_haengt_den_spiegel_nicht_um() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    etb(&f, einsatz, 1, erika).await;
    while abgleichen(&f, &s, 500).await > 0 {}
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    let mut sc = s.acquire().await.unwrap();
    super::beende_fuer_zuordnung(&mut sc, 1, "2026-11-13 00:00:00")
        .await
        .unwrap();
    drop(sc);
    exec(
        &s,
        "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-13 00:00:00' WHERE id = 1",
    )
    .await;
    exec(
        &s,
        "INSERT INTO organisation (id, name) VALUES (2, 'Org Y')",
    )
    .await;
    exec(
        &s,
        "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) VALUES (2, 1, 2, 'hub/1', 'Org')",
    )
    .await;
    let vorher: (i64, Option<i64>, Option<String>, i64) = sqlx::query_as(
        "SELECT e.org_id, s.kopplung_org_id, s.beendet_at, s.stand FROM einsatz e \
         JOIN einsatz_spiegel s ON s.einsatz_id = e.id WHERE e.id = ?",
    )
    .bind(spiegel)
    .fetch_one(&s)
    .await
    .unwrap();
    let kennung: String = eine(&s, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    let l = super::paket::EinsatzLieferung {
        kennung,
        org: "hub/1".into(),
        org_id: 1,
        freigabestufe: "alles".into(),
        seit: 0,
        bis: vorher.3 + 10,
        ..Default::default()
    };
    let e = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 2,
        org_id: 2,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: Kontingent::default(),
    };
    let mut sc = s.acquire().await.unwrap();
    let erg = uebernehmen::uebernehmen(&mut sc, &e, &l).await.unwrap();
    drop(sc);
    assert!(
        erg.hinweise
            .iter()
            .any(|h| h.contains("anderen Organisation")),
        "{:?}",
        erg.hinweise
    );
    assert_eq!(erg.stand, 0, "nichts übernommen");
    assert_eq!(
        erg.einsatz_id, None,
        "kein Hinweis am Spiegel der anderen Org"
    );
    let nachher: (i64, Option<i64>, Option<String>, i64) = sqlx::query_as(
        "SELECT e.org_id, s.kopplung_org_id, s.beendet_at, s.stand FROM einsatz e \
         JOIN einsatz_spiegel s ON s.einsatz_id = e.id WHERE e.id = ?",
    )
    .bind(spiegel)
    .fetch_one(&s)
    .await
    .unwrap();
    assert_eq!(nachher, vorher, "Spiegel unverändert");
}

// ── Einsatzrolle „Mitarbeit“ und ältere Gegenüber (LLH-1817, design.md D7) ──────────────────

/// Ein Konto am Hub, das der ELW als Stammdatum übernommen hat: Mitgliedschaften kommen beim
/// Spiegel als echtes Konto an, nicht als Stellvertreter. Liefert (Konto am ELW, Konto am Hub).
async fn gemeinsames_konto(f: &SqlitePool, s: &SqlitePool, name: &str) -> (i64, i64) {
    let hub = konto(s, name).await;
    let elw = konto(f, name).await;
    exec(
        f,
        &format!(
            "INSERT INTO stammdaten_herkunft (kopplung_org_id, org_id, art, fremder_schluessel, \
             lokaler_schluessel) VALUES (1, 1, 'konto', '{hub}', '{elw}')"
        ),
    )
    .await;
    (elw, hub)
}

async fn rolle(pool: &SqlitePool, benutzer: i64) -> String {
    eine(
        pool,
        &format!("SELECT einsatz_rolle FROM einsatz_mitgliedschaft WHERE benutzer_id = {benutzer}"),
    )
    .await
}

#[tokio::test]
async fn mitarbeit_geht_an_altes_gegenueber_als_beobachter() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let max = konto(&f, "Max").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika}, 'mitarbeit'), ({einsatz}, {max}, 'fuehrungspersonal')"
        ),
    )
    .await;
    for (kann, erwartet) in [(false, "beobachter"), (true, "mitarbeit")] {
        let a = Absender {
            kennung: "elw",
            kopplung_id: 1,
            kopplung_org_id: 1,
            meldend: true,
            gegenueber_mitarbeit: kann,
            gegenueber_rollen_rechte: true,
            gegenueber_rollen_lesen: true,
        };
        let mut fc = f.begin().await.unwrap();
        let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
            .await
            .unwrap()
            .remove(0);
        let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
        let mut budget = Budget::neu(1024 * 1024);
        let l = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", 0, &mut budget)
            .await
            .unwrap()
            .expect("Lieferung");
        fc.commit().await.unwrap();
        let rollen: HashMap<i64, String> = l
            .zeilen
            .iter()
            .filter(|z| z.art == "einsatz_mitgliedschaft")
            .filter_map(|z| {
                let d = z.daten.as_ref()?;
                Some((
                    d["benutzer_id"].as_i64()?,
                    d["einsatz_rolle"].as_str()?.to_string(),
                ))
            })
            .collect();
        assert_eq!(rollen.get(&erika).map(String::as_str), Some(erwartet));
        assert_eq!(
            rollen.get(&max).map(String::as_str),
            Some("fuehrungspersonal"),
            "andere Rollen gehen unverändert"
        );
    }
    // Herabgestuft wird nur, was hinausgeht: die Zeile hier bleibt Mitarbeit.
    assert_eq!(rolle(&f, erika).await, "mitarbeit");
}

#[tokio::test]
async fn beobachter_vom_alten_gegenueber_ueberschreibt_mitarbeit_nicht() {
    let (f, s) = zwei_seiten().await;
    let (erika_elw, erika_hub) = gemeinsames_konto(&f, &s, "Erika").await;
    let (max_elw, max_hub) = gemeinsames_konto(&f, &s, "Max").await;
    exec(
        &f,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika_elw}, 'mitarbeit'), ({einsatz}, {max_elw}, 'mitarbeit')"
        ),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    assert_eq!(rolle(&s, erika_hub).await, "mitarbeit");

    // Das Gegenüber kennt die Mitarbeit nicht (es liefert, was es als Beobachter bekam). Seine
    // übrigen Spalten gelten, die Rolle bleibt.
    exec(
        &s,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 0",
    )
    .await;
    exec(
        &f,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET einsatz_rolle = 'beobachter', \
             fuehrungsstelle = 'ELW 1' WHERE benutzer_id = {erika_elw}"
        ),
    )
    .await;
    // Eine andere Rolle als Beobachter übernimmt der Spiegel auch von diesem Gegenüber.
    exec(
        &f,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET einsatz_rolle = 'fuehrungspersonal' \
             WHERE benutzer_id = {max_elw}"
        ),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    assert_eq!(rolle(&s, erika_hub).await, "mitarbeit");
    let stelle: Option<String> = eine(
        &s,
        &format!(
            "SELECT fuehrungsstelle FROM einsatz_mitgliedschaft WHERE benutzer_id = {erika_hub}"
        ),
    )
    .await;
    assert_eq!(stelle.as_deref(), Some("ELW 1"), "übrige Spalten gelten");
    assert_eq!(rolle(&s, max_hub).await, "fuehrungspersonal");
    assert_eq!(
        abgleichen(&f, &s, 500).await,
        0,
        "die behaltene Rolle löst keine neue Lieferung aus"
    );

    // Ein Gegenüber, das die Mitarbeit kennt, stuft wirklich herab.
    exec(
        &s,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    exec(
        &f,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET fuehrungsstelle = 'ELW 2' \
             WHERE benutzer_id = {erika_elw}"
        ),
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    assert_eq!(rolle(&s, erika_hub).await, "beobachter");
}

/// Stand einer Zeile im Log des Führers.
async fn log_stand(pool: &SqlitePool, art: &str, schluessel: &str) -> i64 {
    eine(
        pool,
        &format!(
            "SELECT stand FROM einsatz_aenderung WHERE art = '{art}' AND schluessel = '{schluessel}'"
        ),
    )
    .await
}

/// Führer mit einer Mitarbeit (Erika), einem Führungspersonal (Max) und einem ETB-Eintrag; der
/// Spiegel ist ein älterer Stand und hat Erika als Beobachter übernommen. Liefert (Einsatz am
/// Führer, Erika am Führer, Erika am Spiegel, Max am Führer).
async fn mitarbeit_beim_alten_spiegel(f: &SqlitePool, s: &SqlitePool) -> (i64, i64, i64, i64) {
    let (erika_elw, erika_hub) = gemeinsames_konto(f, s, "Erika").await;
    let (max_elw, _) = gemeinsames_konto(f, s, "Max").await;
    let einsatz: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        f,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika_elw}, 'mitarbeit'), ({einsatz}, {max_elw}, 'fuehrungspersonal')"
        ),
    )
    .await;
    etb(f, einsatz, 1, erika_elw).await;
    while abgleichen(f, s, 500).await > 0 {}
    assert_eq!(rolle(s, erika_hub).await, "beobachter");
    (einsatz, erika_elw, erika_hub, max_elw)
}

#[tokio::test]
async fn aufgeruestetes_gegenueber_bekommt_mitarbeit_nachgeliefert() {
    // Beide Speicherstellen: die meldende Seite aus der Antwort, die erreichte aus der Anfrage.
    for erreicht in [false, true] {
        let (f, s) = zwei_seiten().await;
        let (einsatz, erika, erika_hub, max) = mitarbeit_beim_alten_spiegel(&f, &s).await;
        let erika_key = format!("[{einsatz},{erika}]");
        let max_key = format!("[{einsatz},{max}]");
        let vorher_erika = log_stand(&f, "einsatz_mitgliedschaft", &erika_key).await;
        let vorher_max = log_stand(&f, "einsatz_mitgliedschaft", &max_key).await;
        let vorher_einsatz = log_stand(&f, "einsatz", &einsatz.to_string()).await;
        // Das Gegenüber ist aufgerüstet und nennt die Fähigkeit beim nächsten Melden.
        let mut fc = f.acquire().await.unwrap();
        if erreicht {
            crate::instanz::repo::save_rolle_mitarbeit(&mut fc, 1, true)
                .await
                .unwrap();
        } else {
            crate::instanz::repo::save_faehigkeiten(&mut fc, 1, false, false, false, None, true)
                .await
                .unwrap();
        }
        drop(fc);
        exec(
            &s,
            "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
        )
        .await;
        assert!(
            log_stand(&f, "einsatz_mitgliedschaft", &erika_key).await > vorher_erika,
            "die Mitarbeit steht neu im Log"
        );
        assert_eq!(
            log_stand(&f, "einsatz_mitgliedschaft", &max_key).await,
            vorher_max,
            "andere Rollen bleiben"
        );
        assert_eq!(
            log_stand(&f, "einsatz", &einsatz.to_string()).await,
            vorher_einsatz,
            "andere Tabellen bleiben"
        );
        assert_eq!(abgleichen(&f, &s, 500).await, 1);
        assert_eq!(
            rolle(&s, erika_hub).await,
            "mitarbeit",
            "erreicht={erreicht}"
        );
    }
}

#[tokio::test]
async fn zweites_melden_ohne_wechsel_liefert_nichts_nach() {
    let (f, s) = zwei_seiten().await;
    mitarbeit_beim_alten_spiegel(&f, &s).await;
    let mut fc = f.acquire().await.unwrap();
    crate::instanz::repo::save_faehigkeiten(&mut fc, 1, false, false, false, None, true)
        .await
        .unwrap();
    drop(fc);
    exec(
        &s,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    while abgleichen(&f, &s, 500).await > 0 {}
    let log: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    // Nächste Meldungen mit derselben Fähigkeit, von beiden Speicherstellen.
    let mut fc = f.acquire().await.unwrap();
    crate::instanz::repo::save_faehigkeiten(&mut fc, 1, false, false, false, None, true)
        .await
        .unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut fc, 1, true)
        .await
        .unwrap();
    drop(fc);
    assert_eq!(
        eine::<i64>(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await,
        log,
        "kein neuer Logeintrag"
    );
    assert_eq!(abgleichen(&f, &s, 500).await, 0, "nichts nachgeliefert");
}

/// Ein Austausch, der seine Kopplung vor dem Wechsel geladen hat, darf die Nachlieferung nicht mit
/// der alten Fähigkeit verbrauchen: Die Lieferung liest sie frisch (LLH-1817, design.md D7).
#[tokio::test]
async fn nachlieferung_nutzt_das_frische_flag() {
    let (f, s) = zwei_seiten().await;
    let (_, erika, _, _) = mitarbeit_beim_alten_spiegel(&f, &s).await;
    let veraltet = crate::instanz::repo::load_kopplung(&f, 1).await.unwrap();
    assert!(!veraltet.gegenueber_rolle_mitarbeit);
    let mut fc = f.acquire().await.unwrap();
    crate::instanz::repo::save_faehigkeiten(&mut fc, 1, false, false, false, None, true)
        .await
        .unwrap();
    drop(fc);
    let staende: Vec<(String, i64)> =
        sqlx::query_as("SELECT fremde_kennung, stand FROM einsatz_spiegel")
            .fetch_all(&s)
            .await
            .unwrap();
    let staende: HashMap<String, i64> = staende.into_iter().collect();
    let eigen = crate::instanz::identitaet::load_or_create(&f)
        .await
        .unwrap();
    let mut fc = f.begin().await.unwrap();
    let orgs = crate::instanz::repo::list_orgs_aktiv(&mut fc, 1)
        .await
        .unwrap();
    let mut budget = Budget::neu(1024 * 1024);
    let lieferungen =
        super::abgleich::liefere_alle(&mut fc, &eigen, &veraltet, &orgs, &staende, &mut budget)
            .await
            .unwrap();
    fc.commit().await.unwrap();
    let rollen: Vec<String> = lieferungen
        .iter()
        .flat_map(|l| &l.zeilen)
        .filter(|z| z.art == "einsatz_mitgliedschaft")
        .filter_map(|z| {
            let d = z.daten.as_ref()?;
            (d["benutzer_id"].as_i64() == Some(erika)).then(|| d["einsatz_rolle"].to_string())
        })
        .collect();
    assert_eq!(rollen, ["\"mitarbeit\""]);
}

// ── Mitarbeit-Nachtrag an den Führer (LLH-2007) ─────────────────────────────────────────────

/// Der Spiegel `s` hält Erika als `mitarbeit` gegen einen älteren Führer `f` fest (über
/// `keep_mitarbeit`, wie nach einer Rückgabe), Max ist dort Führungspersonal. Beide Flags stehen
/// danach auf 0. Liefert (Einsatz am Spiegel, Erika am Spiegel, Max am Spiegel, Erika am Führer).
async fn mitarbeit_am_spiegel_festgehalten(f: &SqlitePool, s: &SqlitePool) -> (i64, i64, i64, i64) {
    let (erika_elw, erika_hub) = gemeinsames_konto(f, s, "Erika").await;
    let (max_elw, max_hub) = gemeinsames_konto(f, s, "Max").await;
    exec(
        f,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    let einsatz: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        f,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika_elw}, 'mitarbeit'), ({einsatz}, {max_elw}, 'fuehrungspersonal')"
        ),
    )
    .await;
    while abgleichen(f, s, 500).await > 0 {}
    // Der Führer ist (wieder) ein älterer Stand: er liefert Erika als Beobachter.
    exec(
        f,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 0",
    )
    .await;
    exec(
        f,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET einsatz_rolle = 'beobachter' \
             WHERE benutzer_id = {erika_elw}"
        ),
    )
    .await;
    while abgleichen(f, s, 500).await > 0 {}
    assert_eq!(rolle(s, erika_hub).await, "mitarbeit", "festgehalten");
    let spiegel: i64 = eine(s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    (spiegel, erika_hub, max_hub, erika_elw)
}

async fn nachtraege(pool: &SqlitePool) -> Vec<String> {
    sqlx::query_scalar("SELECT schluessel FROM mitarbeit_nachtrag ORDER BY id")
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn wechsel_der_faehigkeit_merkt_festgehaltene_mitarbeit_vor() {
    let (f, s) = zwei_seiten().await;
    let (spiegel, erika, _, _) = mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let vorher: i64 = eine(&s, "SELECT COALESCE(MAX(stand), 0) FROM einsatz_aenderung").await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    drop(sc);
    assert_eq!(nachtraege(&s).await, vec![format!("[{spiegel},{erika}]")]);
    let grenze: Option<i64> = eine(
        &s,
        "SELECT mitarbeit_grenze_stand FROM instanz_kopplung WHERE id = 1",
    )
    .await;
    assert_eq!(grenze, Some(vorher));
}

#[tokio::test]
async fn zweites_melden_merkt_nichts_neu_vor() {
    let (f, s) = zwei_seiten().await;
    mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    let grenze: Option<i64> =
        sqlx::query_scalar("SELECT mitarbeit_grenze_stand FROM instanz_kopplung WHERE id = 1")
            .fetch_one(&mut *sc)
            .await
            .unwrap();
    sqlx::query("DELETE FROM mitarbeit_nachtrag")
        .execute(&mut *sc)
        .await
        .unwrap();
    // Etwas ändert sich im Log, dann meldet das Gegenüber die Fähigkeit erneut.
    sqlx::query("INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES (1, 'x', 'y')")
        .execute(&mut *sc)
        .await
        .unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    drop(sc);
    assert!(nachtraege(&s).await.is_empty(), "nichts neu vorgemerkt");
    let nachher: Option<i64> = eine(
        &s,
        "SELECT mitarbeit_grenze_stand FROM instanz_kopplung WHERE id = 1",
    )
    .await;
    assert_eq!(nachher, grenze, "Grenze unverändert");
}

#[tokio::test]
async fn nur_aktive_spiegel_dieser_kopplung() {
    let (f, s) = zwei_seiten().await;
    mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    exec(
        &s,
        "UPDATE einsatz_spiegel SET beendet_at = '2026-11-22 00:00:00'",
    )
    .await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    drop(sc);
    assert!(nachtraege(&s).await.is_empty(), "beendeter Spiegel");

    let (f, s) = zwei_seiten().await;
    mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let mut sc = s.acquire().await.unwrap();
    super::nachtrag::queue_nachtraege(&mut sc, 1).await.unwrap();
    let vorgemerkt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM mitarbeit_nachtrag")
        .fetch_one(&mut *sc)
        .await
        .unwrap();
    assert_eq!(vorgemerkt, 1);
    // Ohne die Fähigkeit des Gegenübers geht nichts hinaus.
    assert!(super::nachtrag::list_offene(&mut sc, 1)
        .await
        .unwrap()
        .is_empty());
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1")
        .execute(&mut *sc)
        .await
        .unwrap();
    assert_eq!(
        super::nachtrag::list_offene(&mut sc, 1)
            .await
            .unwrap()
            .len(),
        1
    );
    // Widerrufene Org: nichts mehr.
    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-22 00:00:00'")
        .execute(&mut *sc)
        .await
        .unwrap();
    assert!(super::nachtrag::list_offene(&mut sc, 1)
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn offener_nachtrag_nennt_kennung_und_gegenstueck() {
    let (f, s) = zwei_seiten().await;
    let (spiegel, erika, _, erika_elw) = mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    let offen = super::nachtrag::list_offene(&mut sc, 1).await.unwrap();
    drop(sc);
    let kennung: String = eine(&s, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    let fuehrer_einsatz: i64 = eine(&f, "SELECT id FROM einsatz").await;
    assert_eq!(offen.len(), 1);
    assert_eq!(offen[0].kennung, kennung);
    assert_eq!(offen[0].schluessel, format!("[{spiegel},{erika}]"));
    assert_eq!(
        offen[0].gegen.as_deref(),
        Some(format!("[{fuehrer_einsatz},{erika_elw}]").as_str()),
        "Schlüssel beim Führer aus der Herkunft"
    );
}

#[tokio::test]
async fn quittung_loescht_nur_eigene() {
    let (f, s) = zwei_seiten().await;
    mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    let id: i64 = sqlx::query_scalar("SELECT id FROM mitarbeit_nachtrag")
        .fetch_one(&mut *sc)
        .await
        .unwrap();
    super::nachtrag::delete_quittiert(&mut sc, 2, &[id])
        .await
        .unwrap();
    drop(sc);
    assert_eq!(
        nachtraege(&s).await.len(),
        1,
        "fremde Kopplung löscht nicht"
    );
    let mut sc = s.acquire().await.unwrap();
    super::nachtrag::delete_quittiert(&mut sc, 1, &[id])
        .await
        .unwrap();
    drop(sc);
    assert!(nachtraege(&s).await.is_empty());
}

/// Führer O nach der Übernahme von Kopplung 1: eigener Einsatz `n/1` mit Erika als Beobachter,
/// deren Zeile von N stammt (`spiegel_herkunft`: `[7,9]` bei N). O kennt die Fähigkeit von N, die
/// Grenze ist gesetzt. Liefert (Einsatz, Erika).
async fn fuehrer_nach_rueckgabe(o: &SqlitePool) -> (i64, i64) {
    let erika = konto(o, "Erika").await;
    let einsatz: i64 = eine(
        o,
        "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'Lage', 'n/1') RETURNING id",
    )
    .await;
    exec(
        o,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika}, 'beobachter')"
        ),
    )
    .await;
    exec(
        o,
        &format!(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES ({einsatz}, 'einsatz_mitgliedschaft', '[7,9]', '[{einsatz},{erika}]')"
        ),
    )
    .await;
    exec(
        o,
        &format!(
            "INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, bezeichnung, status, \
             epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, stand, \
             geaendert_at, herkunft_kopplung_id, uebernommen_stand) VALUES ('n/1', {einsatz}, 1, \
             'Lage', 'aktiv', 2, 'gegen', 'eigen', 'Hub', 'uebergabe', 1, '2026-11-22 00:00:00', \
             1, 0)"
        ),
    )
    .await;
    exec(
        o,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    let mut c = o.acquire().await.unwrap();
    super::nachtrag::save_grenze(&mut c, 1).await.unwrap();
    (einsatz, erika)
}

fn nachtrag_n(id: i64, gegen: Option<String>) -> super::nachtrag::MitarbeitNachtrag {
    super::nachtrag::MitarbeitNachtrag {
        id,
        kennung: "n/1".into(),
        schluessel: "[7,9]".into(),
        gegen,
    }
}

async fn annehmen(
    o: &SqlitePool,
    kopplung: i64,
    n: &[super::nachtrag::MitarbeitNachtrag],
) -> super::nachtrag::Annahme {
    let mut c = o.begin().await.unwrap();
    let a = super::nachtrag::accept(&mut c, kopplung, n).await.unwrap();
    c.commit().await.unwrap();
    a
}

async fn stand_der_zeile(o: &SqlitePool, einsatz: i64, erika: i64) -> i64 {
    eine(
        o,
        &format!(
            "SELECT COALESCE(MAX(stand), 0) FROM einsatz_aenderung WHERE art = \
             'einsatz_mitgliedschaft' AND schluessel = '[{einsatz},{erika}]'"
        ),
    )
    .await
}

async fn grenze(o: &SqlitePool) -> i64 {
    eine(
        o,
        "SELECT mitarbeit_grenze_stand FROM instanz_kopplung WHERE id = 1",
    )
    .await
}

#[tokio::test]
async fn nachtrag_hebt_beobachter_an() {
    let (o, _) = zwei_seiten().await;
    let (einsatz, erika) = fuehrer_nach_rueckgabe(&o).await;
    let a = annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert_eq!(rolle(&o, erika).await, "mitarbeit");
    assert_eq!(a.quittungen, vec![1]);
    assert_eq!(a.einsaetze, vec![einsatz]);
    assert!(stand_der_zeile(&o, einsatz, erika).await > grenze(&o).await);
}

#[tokio::test]
async fn nachtrag_ueber_das_gegenstueck_hebt_an() {
    let (o, _) = zwei_seiten().await;
    let (einsatz, erika) = fuehrer_nach_rueckgabe(&o).await;
    exec(&o, "DELETE FROM spiegel_herkunft").await;
    let mut n = nachtrag_n(1, Some(format!("[{einsatz},{erika}]")));
    n.schluessel = "[99,99]".into();
    annehmen(&o, 1, &[n]).await;
    assert_eq!(rolle(&o, erika).await, "mitarbeit");
}

#[tokio::test]
async fn vor_der_grenze_bearbeitet_hebt_trotzdem_an() {
    let (o, _) = zwei_seiten().await;
    let (_, erika) = fuehrer_nach_rueckgabe(&o).await;
    // Bearbeitet an der noch alten Instanz, also vor der Grenze.
    exec(
        &o,
        "UPDATE instanz_kopplung SET mitarbeit_grenze_stand = NULL",
    )
    .await;
    exec(
        &o,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET fuehrungsstelle = 'Abschnitt Nord' WHERE benutzer_id = {erika}"
        ),
    )
    .await;
    let mut c = o.acquire().await.unwrap();
    super::nachtrag::save_grenze(&mut c, 1).await.unwrap();
    drop(c);
    annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert_eq!(rolle(&o, erika).await, "mitarbeit");
}

#[tokio::test]
async fn abgelehnter_nachtrag_legt_die_zeile_neu_ins_log() {
    let (o, _) = zwei_seiten().await;
    let (einsatz, erika) = fuehrer_nach_rueckgabe(&o).await;
    exec(
        &o,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET fuehrungsstelle = 'Abschnitt Nord' WHERE benutzer_id = {erika}"
        ),
    )
    .await;
    let nach_bearbeitung = stand_der_zeile(&o, einsatz, erika).await;
    let a = annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert_eq!(rolle(&o, erika).await, "beobachter");
    assert_eq!(a.quittungen, vec![1]);
    assert!(a.einsaetze.is_empty());
    assert!(
        stand_der_zeile(&o, einsatz, erika).await > nach_bearbeitung,
        "neu im Log, damit der Spiegel dem Führer folgt"
    );
}

#[tokio::test]
async fn wiederholter_nachtrag_aendert_nichts() {
    let (o, _) = zwei_seiten().await;
    let (_, erika) = fuehrer_nach_rueckgabe(&o).await;
    annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    let log: i64 = eine(&o, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    let a = annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert_eq!(a.quittungen, vec![1]);
    assert_eq!(rolle(&o, erika).await, "mitarbeit");
    assert_eq!(
        eine::<i64>(&o, "SELECT MAX(stand) FROM einsatz_aenderung").await,
        log,
        "kein neuer Logeintrag"
    );
}

#[tokio::test]
async fn ohne_faehigkeit_des_spiegels_wartet_der_nachtrag() {
    let (o, _) = zwei_seiten().await;
    let (_, erika) = fuehrer_nach_rueckgabe(&o).await;
    exec(
        &o,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 0",
    )
    .await;
    let a = annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert!(a.quittungen.is_empty(), "nicht quittiert");
    assert_eq!(rolle(&o, erika).await, "beobachter");
}

/// Review-Befund 2: Auch hier folgt der Spiegel dem Führer (neu ins Log), statt dauerhaft uneinig
/// zu bleiben.
#[tokio::test]
async fn fuehrung_von_anderer_kopplung_hebt_nicht_an() {
    let (o, _) = zwei_seiten().await;
    let (einsatz, erika) = fuehrer_nach_rueckgabe(&o).await;
    exec(
        &o,
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, gegenueber_rolle_mitarbeit) \
         VALUES (2, 'dritte', 'y', 'Dritte', 'wird_gemeldet', 'aktiv', 1)",
    )
    .await;
    let vorher = stand_der_zeile(&o, einsatz, erika).await;
    let a = annehmen(&o, 2, &[nachtrag_n(1, None)]).await;
    assert_eq!(a.quittungen, vec![1]);
    assert_eq!(rolle(&o, erika).await, "beobachter");
    assert!(
        stand_der_zeile(&o, einsatz, erika).await > vorher,
        "neu im Log, damit der Spiegel dem Führer folgt"
    );
}

#[tokio::test]
async fn gegen_aus_einem_anderen_einsatz_hebt_nicht_an() {
    let (o, _) = zwei_seiten().await;
    let (_, erika) = fuehrer_nach_rueckgabe(&o).await;
    let max = konto(&o, "Max").await;
    let anderer: i64 = eine(
        &o,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Anderer') RETURNING id",
    )
    .await;
    exec(
        &o,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({anderer}, {max}, 'beobachter')"
        ),
    )
    .await;
    exec(&o, "DELETE FROM spiegel_herkunft").await;
    let mut n = nachtrag_n(1, Some(format!("[{anderer},{max}]")));
    n.schluessel = "[99,99]".into();
    let a = annehmen(&o, 1, &[n]).await;
    assert_eq!(a.quittungen, vec![1]);
    assert_eq!(rolle(&o, max).await, "beobachter");
    assert_eq!(rolle(&o, erika).await, "beobachter");
}

#[tokio::test]
async fn spiegel_nimmt_keinen_nachtrag_an() {
    let (_, s) = zwei_seiten().await;
    let erika = konto(&s, "Erika").await;
    let einsatz: i64 = eine(
        &s,
        "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'Lage', 'n/1') RETURNING id",
    )
    .await;
    exec(
        &s,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika}, 'beobachter')"
        ),
    )
    .await;
    exec(
        &s,
        &format!(
            "INSERT INTO spiegel_uebernahme (id) VALUES (1); \
             INSERT INTO einsatz_spiegel (einsatz_id, kopplung_org_id, fremde_kennung) \
             VALUES ({einsatz}, 1, 'n/1'); DELETE FROM spiegel_uebernahme"
        ),
    )
    .await;
    exec(
        &s,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 1",
    )
    .await;
    let mut n = nachtrag_n(1, Some(format!("[{einsatz},{erika}]")));
    n.schluessel = "[99,99]".into();
    let a = annehmen(&s, 1, &[n]).await;
    assert_eq!(a.quittungen, vec![1]);
    assert_eq!(rolle(&s, erika).await, "beobachter");
}

/// Der Spiegel als erreichte Seite: seine offenen Nachträge gehen in der Antwort hinaus, die
/// Quittungen der Anfrage löschen sie (LLH-2007, Design D3).
#[tokio::test]
async fn erreichter_spiegel_schickt_nachtraege_und_loescht_quittierte() {
    let (f, s) = zwei_seiten().await;
    mitarbeit_am_spiegel_festgehalten(&f, &s).await;
    let mut sc = s.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut sc, 1, true)
        .await
        .unwrap();
    drop(sc);
    let live = crate::live::LiveHub::new();
    let eigen = crate::instanz::identitaet::load_or_create(&s)
        .await
        .unwrap();
    let kopplung = crate::instanz::repo::load_kopplung(&s, 1).await.unwrap();
    let antwort = super::abgleich::handle_abgleich(
        &s,
        &live,
        None,
        &eigen,
        &kopplung,
        &super::paket::SpiegelPaket::default(),
    )
    .await
    .unwrap();
    assert_eq!(antwort.mitarbeit_nachtraege.len(), 1);
    let quittiert = super::paket::SpiegelPaket {
        mitarbeit_quittungen: vec![antwort.mitarbeit_nachtraege[0].id],
        ..Default::default()
    };
    let antwort = super::abgleich::handle_abgleich(&s, &live, None, &eigen, &kopplung, &quittiert)
        .await
        .unwrap();
    assert!(antwort.mitarbeit_nachtraege.is_empty());
    assert!(nachtraege(&s).await.is_empty());
}

/// Review-Befund 1: Die Grenze gilt ab dem Aufrüsten, nicht erst ab dem ersten Melden danach.
/// Eine bewusste Wahl dazwischen überstimmt kein Nachtrag.
#[tokio::test]
async fn bearbeitung_nach_dem_aufruesten_vor_dem_melden_bleibt() {
    let (o, _) = zwei_seiten().await;
    let (_, erika) = fuehrer_nach_rueckgabe(&o).await;
    exec(
        &o,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET fuehrungsstelle = 'Abschnitt Nord' WHERE benutzer_id = {erika}"
        ),
    )
    .await;
    // Erst jetzt meldet sich der Spiegel mit der Fähigkeit.
    exec(
        &o,
        "UPDATE instanz_kopplung SET gegenueber_rolle_mitarbeit = 0",
    )
    .await;
    let mut c = o.acquire().await.unwrap();
    crate::instanz::repo::save_rolle_mitarbeit(&mut c, 1, true)
        .await
        .unwrap();
    drop(c);
    annehmen(&o, 1, &[nachtrag_n(1, None)]).await;
    assert_eq!(
        rolle(&o, erika).await,
        "beobachter",
        "die bewusste Wahl bleibt"
    );
}

// ---------- Funktion nur in der Führung (LLH-2064, Entwurf D4) ----------

fn mitgliedschaft_werte(
    rolle: Option<&str>,
    funktion: Option<&str>,
    stelle: Option<&str>,
) -> Vec<(String, serde_json::Value)> {
    let mut werte = vec![
        ("einsatz_id".to_string(), serde_json::json!(7)),
        ("benutzer_id".to_string(), serde_json::json!(9)),
        ("fuehrungsfunktion".to_string(), serde_json::json!(funktion)),
        ("fuehrungsstelle".to_string(), serde_json::json!(stelle)),
    ];
    if let Some(r) = rolle {
        werte.push(("einsatz_rolle".to_string(), serde_json::json!(r)));
    }
    werte
}

fn wert<'a>(werte: &'a [(String, serde_json::Value)], name: &str) -> &'a serde_json::Value {
    &werte.iter().find(|(s, _)| s == name).unwrap().1
}

#[test]
fn normalize_funktion_macht_beobachter_s4_zu_freitext() {
    let mut werte = mitgliedschaft_werte(Some("beobachter"), Some("s4"), None);
    uebernehmen::normalize_funktion(&mut werte, false);
    assert!(wert(&werte, "fuehrungsfunktion").is_null());
    assert_eq!(wert(&werte, "fuehrungsstelle"), "S4");
}

#[test]
fn normalize_funktion_macht_mitarbeit_fachberater_zu_freitext() {
    let mut werte = mitgliedschaft_werte(Some("mitarbeit"), Some("fachberater"), Some("THW"));
    uebernehmen::normalize_funktion(&mut werte, false);
    assert!(wert(&werte, "fuehrungsfunktion").is_null());
    assert_eq!(wert(&werte, "fuehrungsstelle"), "Fachberater: THW");
}

#[test]
fn normalize_funktion_laesst_fuehrung_stehen() {
    let mut werte = mitgliedschaft_werte(Some("fuehrungspersonal"), Some("s4"), None);
    let vorher = werte.clone();
    uebernehmen::normalize_funktion(&mut werte, false);
    assert_eq!(werte, vorher);
}

#[test]
fn normalize_funktion_geschwaerzt_nur_code_weg() {
    let mut werte = mitgliedschaft_werte(Some("beobachter"), Some("s4"), None);
    uebernehmen::normalize_funktion(&mut werte, true);
    assert!(wert(&werte, "fuehrungsfunktion").is_null());
    assert!(wert(&werte, "fuehrungsstelle").is_null());
}

#[test]
fn normalize_funktion_ohne_rollenspalte_unveraendert() {
    let mut werte = mitgliedschaft_werte(None, Some("s4"), None);
    let vorher = werte.clone();
    uebernehmen::normalize_funktion(&mut werte, false);
    assert_eq!(werte, vorher);
}

/// Ein älteres Gegenüber kennt die Regel nicht und liefert Beobachter + `s4`: der Spiegel
/// übernimmt die Zeile ohne Hinweis, die Funktion als Bezeichnung (LLH-2064, Entwurf D4/D7).
#[tokio::test]
async fn beobachter_mit_funktion_vom_alten_gegenueber_kommt_als_bezeichnung_an() {
    let (f, s) = zwei_seiten().await;
    let (erika_elw, erika_hub) = gemeinsames_konto(&f, &s, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    // Das Gegenüber hat den CHECK aus 0363 nicht; hier nur auf dieser einen Verbindung aus.
    let mut c = f.acquire().await.unwrap();
    sqlx::query("PRAGMA ignore_check_constraints = ON")
        .execute(&mut *c)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
         fuehrungsfunktion) VALUES (?, ?, 'beobachter', 's4')",
    )
    .bind(einsatz)
    .bind(erika_elw)
    .execute(&mut *c)
    .await
    .unwrap();
    sqlx::query("PRAGMA ignore_check_constraints = OFF")
        .execute(&mut *c)
        .await
        .unwrap();
    drop(c);

    while abgleichen(&f, &s, 500).await > 0 {}

    let (rolle, code, stelle): (String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT einsatz_rolle, fuehrungsfunktion, fuehrungsstelle FROM einsatz_mitgliedschaft \
         WHERE benutzer_id = ?",
    )
    .bind(erika_hub)
    .fetch_one(&s)
    .await
    .unwrap();
    assert_eq!(rolle, "beobachter");
    assert_eq!(code, None);
    assert_eq!(stelle.as_deref(), Some("S4"));
}

/// Ist der Einsatz hier geschwärzt, fällt nur der Code weg; Text kommt nicht in die geschwärzte
/// Spalte (LLH-2064, Entwurf D1/D4).
#[tokio::test]
async fn strip_funktion_liest_die_schwaerzung_am_lokalen_einsatz() {
    let pool = crate::db::test_pool().await;
    let mut conn = pool.acquire().await.unwrap();
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&mut *conn)
        .await
        .unwrap();
    let t = super::schema::schema()
        .await
        .unwrap()
        .tabelle("einsatz_mitgliedschaft")
        .unwrap()
        .clone();
    for (geschwaerzt, erwartet) in [
        (false, serde_json::json!("S4")),
        (true, serde_json::Value::Null),
    ] {
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, geschwaerzt_at) \
             VALUES (1, 'Lage', CASE WHEN ? THEN '2026-11-01 00:00:00' END) RETURNING id",
        )
        .bind(geschwaerzt)
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        let mut werte = mitgliedschaft_werte(Some("beobachter"), Some("s4"), None);
        uebernehmen::strip_funktion(&mut conn, &t, einsatz, &mut werte)
            .await
            .unwrap();
        assert!(wert(&werte, "fuehrungsfunktion").is_null());
        assert_eq!(
            wert(&werte, "fuehrungsstelle"),
            &erwartet,
            "geschwärzt={geschwaerzt}"
        );
    }
}

// ── Kontingent je Kopplung (LLH-2184) ─────────────────────────────────────────────────────────

async fn fuehrer_lage(f: &SqlitePool, name: &str) -> i64 {
    eine(
        f,
        &format!("INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, '{name}') RETURNING id"),
    )
    .await
}

fn nur_einer() -> Kontingent {
    Kontingent {
        einsaetze: 1,
        ..Kontingent::default()
    }
}

#[tokio::test]
async fn ueber_dem_kontingent_entsteht_kein_neuer_spiegel() {
    let (f, s) = zwei_seiten().await;
    fuehrer_lage(&f, "Erste").await;
    fuehrer_lage(&f, "Zweite").await;
    let (anzahl, hinweise) = abgleichen_mit_kontingent(&f, &s, 100, nur_einer()).await;
    assert_eq!(anzahl, 2, "der Führer liefert beide");
    assert!(hinweise.is_empty(), "{hinweise:?}");
    assert_eq!(
        eine::<i64>(&s, "SELECT COUNT(*) FROM einsatz_spiegel").await,
        1
    );
    assert_eq!(eine::<i64>(&s, "SELECT COUNT(*) FROM einsatz").await, 1);
}

#[tokio::test]
async fn ein_bestehender_spiegel_gleicht_ueber_der_grenze_weiter_ab() {
    let (f, s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let erste = fuehrer_lage(&f, "Erste").await;
    abgleichen(&f, &s, 100).await;
    fuehrer_lage(&f, "Zweite").await;
    etb(&f, erste, 1, erika).await;
    abgleichen_mit_kontingent(&f, &s, 100, nur_einer()).await;
    assert_eq!(
        eine::<i64>(&s, "SELECT COUNT(*) FROM einsatz_spiegel").await,
        1
    );
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    assert_eq!(
        eine::<i64>(
            &s,
            &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {spiegel}")
        )
        .await,
        1
    );
}

#[tokio::test]
async fn der_hinweis_zum_kontingent_steht_an_der_kopplung() {
    let (f, s) = zwei_seiten().await;
    fuehrer_lage(&f, "Erste").await;
    abgleichen(&f, &s, 100).await;
    let k = crate::instanz::repo::load_kopplung(&s, 1).await.unwrap();
    let o = {
        let mut conn = s.acquire().await.unwrap();
        crate::instanz::repo::list_orgs(&mut conn, 1)
            .await
            .unwrap()
            .remove(0)
    };
    let stand = crate::instanz::repo::load_spiegel_stand_mit(&s, &k, &o, Kontingent::default())
        .await
        .unwrap();
    assert_eq!(stand.hinweis, None);
    let stand = crate::instanz::repo::load_spiegel_stand_mit(&s, &k, &o, nur_einer())
        .await
        .unwrap();
    assert_eq!(
        stand.hinweis.as_deref(),
        Some(
            "Kontingent erreicht: 1 gespiegelte Einsätze von Gegenstelle (Grenze 1); \
             weitere werden nicht übernommen."
        )
    );
}

/// Zwei geführte Einsätze A und B (LLH-2179); A hat seine Kennung.
async fn zwei_einsaetze(f: &SqlitePool) -> (i64, i64, String) {
    let a: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A') RETURNING id",
    )
    .await;
    let b: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'B') RETURNING id",
    )
    .await;
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.id == a)
        .unwrap();
    let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
    fc.commit().await.unwrap();
    (a, b, k)
}

async fn anhang_in(f: &SqlitePool, einsatz: i64, konto: i64, daten: &[u8]) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, \
         hochgeladen_von) VALUES (?, 'foto.jpg', 'image/jpeg', ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(daten.len() as i64)
    .bind(sha_hex(daten))
    .bind(daten)
    .bind(konto)
    .fetch_one(f)
    .await
    .unwrap()
}

fn sha_hex(daten: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(daten)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

async fn teile(
    f: &SqlitePool,
    kennung: &str,
    art: &str,
    schluessel: i64,
    sha256: &str,
    ab: i64,
) -> Vec<super::paket::AnhangTeil> {
    let mut conn = f.acquire().await.unwrap();
    super::anhang::liefere_teile(
        &mut conn,
        1,
        &[super::paket::AnhangAbruf {
            kennung: kennung.into(),
            art: art.into(),
            schluessel: schluessel.to_string(),
            sha256: sha256.into(),
            ab,
        }],
        1 << 20,
    )
    .await
    .unwrap()
}

/// Akzeptanz LLH-2179: Ein Anhang in A wird gelöscht, SQLite vergibt seine ID in B neu. Die
/// Lieferung von A nennt die Löschung und enthält weder die Zeile noch die Bytes von B.
#[tokio::test]
async fn eine_in_anderem_einsatz_neu_vergebene_id_geht_als_loeschung_hinaus() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let (a, b, k) = zwei_einsaetze(&f).await;
    let alt = anhang_in(&f, a, erika, b"Foto aus A").await;
    exec(&f, &format!("DELETE FROM anhang WHERE id = {alt}")).await;
    let geheim = b"Foto aus B, geheim";
    let neu = anhang_in(&f, b, erika, geheim).await;
    assert_eq!(neu, alt, "SQLite vergibt die ID in B neu");

    let a_abs = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.id == a)
        .unwrap();
    let mut budget = Budget::neu(1024 * 1024);
    let l = liefern::liefere_einsatz(&mut fc, &a_abs, &e, &k, "hub/1", 0, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung von A");
    fc.commit().await.unwrap();
    let z = l
        .zeilen
        .iter()
        .find(|z| z.art == "anhang" && z.schluessel == alt.to_string())
        .expect("die Löschung des Anhangs ist dabei");
    assert!(z.geloescht, "{z:?}");
    assert!(z.daten.is_none() && z.blob.is_none(), "{z:?}");

    // Auch die Bytes von B gehen unter der Kennung von A nicht hinaus, mit keinem Startpunkt.
    for ab in [0, 1] {
        assert!(
            teile(&f, &k, "anhang", alt, &sha_hex(geheim), ab)
                .await
                .is_empty(),
            "keine Bytes von B ab {ab}"
        );
    }
}

/// LLH-2179: Jedes Stück eines Inhalts setzt die passende Prüfsumme voraus, nicht nur das erste.
#[tokio::test]
async fn jedes_stueck_braucht_die_passende_pruefsumme() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let (a, _b, k) = zwei_einsaetze(&f).await;
    let daten = b"Foto aus A";
    let id = anhang_in(&f, a, erika, daten).await;
    let echt = sha_hex(daten);
    let falsch = sha_hex(b"anderes");
    for ab in [0, 1] {
        assert!(
            teile(&f, &k, "anhang", id, &falsch, ab).await.is_empty(),
            "falsche Prüfsumme ab {ab}"
        );
        assert_eq!(
            teile(&f, &k, "anhang", id, &echt, ab).await.len(),
            1,
            "passende Prüfsumme ab {ab}"
        );
    }
}

/// LLH-2179: Die Bytes eines Kartenbilds tragen keine eigene Prüfsumme; geprüft wird trotzdem,
/// gegen den Inhalt und die Prüfsumme des Bilds.
#[tokio::test]
async fn ein_kartenbild_geht_nur_mit_passender_pruefsumme_hinaus() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let (a, _b, k) = zwei_einsaetze(&f).await;
    let daten = b"PNG-Bytes";
    let echt = sha_hex(daten);
    let bild: i64 = sqlx::query_scalar(
        "INSERT INTO karte_hintergrundbild (einsatz_id, name, mime, groesse, sha256, ecken_json, \
         hochgeladen_von) VALUES (?, 'Plan', 'image/png', ?, ?, '[]', ?) RETURNING id",
    )
    .bind(a)
    .bind(daten.len() as i64)
    .bind(&echt)
    .bind(erika)
    .fetch_one(&f)
    .await
    .unwrap();
    sqlx::query("INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (?, ?)")
        .bind(bild)
        .bind(&daten[..])
        .execute(&f)
        .await
        .unwrap();
    let falsch = sha_hex(b"anderes");
    for ab in [0, 1] {
        assert!(
            teile(&f, &k, "karte_hintergrundbild_daten", bild, &falsch, ab)
                .await
                .is_empty(),
            "falsche Prüfsumme ab {ab}"
        );
        assert_eq!(
            teile(&f, &k, "karte_hintergrundbild_daten", bild, &echt, ab)
                .await
                .len(),
            1,
            "passende Prüfsumme ab {ab}"
        );
    }
}

/// LLH-2179: Eine Katalog-Sprechgruppe (`einsatz_id IS NULL`) geht mit dem Einsatz hinaus, aber
/// nur aus seiner Org. Unter einer alten Löschung in A vergibt SQLite die ID im Katalog einer
/// anderen Org neu: Sie geht als Löschung hinaus.
#[tokio::test]
async fn eine_katalogzeile_einer_anderen_org_geht_als_loeschung_hinaus() {
    let (f, _s) = zwei_seiten().await;
    let (a, _b, k) = zwei_einsaetze(&f).await;
    let alt: i64 = eine(
        &f,
        &format!(
            "INSERT INTO sprechgruppe (org_id, einsatz_id, bezeichnung, betriebsart) \
             VALUES (1, {a}, 'Kanal A', 'DMO') RETURNING id"
        ),
    )
    .await;
    exec(&f, &format!("DELETE FROM sprechgruppe WHERE id = {alt}")).await;
    exec(
        &f,
        "INSERT INTO organisation (id, name) VALUES (2, 'Andere')",
    )
    .await;
    let neu: i64 = eine(
        &f,
        "INSERT INTO sprechgruppe (org_id, bezeichnung, betriebsart) \
         VALUES (2, 'Kanal fremd', 'DMO') RETURNING id",
    )
    .await;
    assert_eq!(neu, alt, "SQLite vergibt die ID im fremden Katalog neu");

    let abs = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.id == a)
        .unwrap();
    let mut budget = Budget::neu(1024 * 1024);
    let l = liefern::liefere_einsatz(&mut fc, &abs, &e, &k, "hub/1", 0, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung von A");
    fc.commit().await.unwrap();
    let z = l
        .zeilen
        .iter()
        .find(|z| z.art == "sprechgruppe" && z.schluessel == alt.to_string())
        .expect("die Löschung der Sprechgruppe ist dabei");
    assert!(z.geloescht && z.daten.is_none(), "{z:?}");
}

/// LLH-2179 (Review): Liefert der alte Führer, jetzt Spiegel, Stücke an den neuen (E7) und stimmt
/// die Spalte `sha256` eines Altbestands nicht, korrigiert er sie nicht: Am Spiegel bräche der
/// Schutz-Trigger das Schreiben und mit ihm den ganzen Abgleich ab. Das Stück geht nicht hinaus.
#[tokio::test]
async fn am_spiegel_bleibt_eine_falsche_pruefsumme_ohne_korrektur_und_ohne_abbruch() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let e: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'Spiegel', 'hub/7') \
         RETURNING id",
    )
    .await;
    let id = anhang_in(&f, e, erika, b"Foto vom Hub").await;
    let falsch = sha_hex(b"Altbestand");
    exec(
        &f,
        &format!("UPDATE anhang SET sha256 = '{falsch}' WHERE id = {id}"),
    )
    .await;
    crate::einsatz::spiegel_filter::als_spiegel_markieren(&f, e).await;
    exec(
        &f,
        &format!("UPDATE einsatz_spiegel SET kopplung_org_id = 1 WHERE einsatz_id = {e}"),
    )
    .await;
    assert!(
        teile(&f, "hub/7", "anhang", id, &falsch, 0)
            .await
            .is_empty(),
        "kein Stück zur falschen Prüfsumme"
    );
    let spalte: String = eine(&f, &format!("SELECT sha256 FROM anhang WHERE id = {id}")).await;
    assert_eq!(spalte, falsch, "am Spiegel unverändert");
}

/// LLH-2179 (Review): Stimmt die Prüfsumme am Kartenbild nicht zum Inhalt, gehen die Stücke zur
/// echten Prüfsumme trotzdem hinaus: ab dem zweiten wird nachgerechnet.
#[tokio::test]
async fn ein_kartenbild_mit_falscher_pruefsumme_am_bild_bleibt_nicht_haengen() {
    let (f, _s) = zwei_seiten().await;
    let erika = konto(&f, "Erika").await;
    let (a, _b, k) = zwei_einsaetze(&f).await;
    let daten = b"PNG-Bytes";
    let bild: i64 = sqlx::query_scalar(
        "INSERT INTO karte_hintergrundbild (einsatz_id, name, mime, groesse, sha256, ecken_json, \
         hochgeladen_von) VALUES (?, 'Plan', 'image/png', ?, 'falsch', '[]', ?) RETURNING id",
    )
    .bind(a)
    .bind(daten.len() as i64)
    .bind(erika)
    .fetch_one(&f)
    .await
    .unwrap();
    sqlx::query("INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (?, ?)")
        .bind(bild)
        .bind(&daten[..])
        .execute(&f)
        .await
        .unwrap();
    for ab in [0, 1] {
        assert_eq!(
            teile(
                &f,
                &k,
                "karte_hintergrundbild_daten",
                bild,
                &sha_hex(daten),
                ab
            )
            .await
            .len(),
            1,
            "ab {ab}"
        );
    }
}

// ── LLH-2339: Zeitpunkte und Zahlen der Gegenstelle ─────────────────────────────────────────

/// Einsatz am Führer mit einem ETB-Eintrag; liefert (Einsatz, Konto).
async fn fuehrer_mit_etb(f: &SqlitePool) -> (i64, i64) {
    let erika = konto(f, "Erika").await;
    let id: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung, nummer_jahr, nummer_lfd) \
         VALUES (1, 'Hochwasser', 2026, 1) RETURNING id",
    )
    .await;
    etb(f, id, 1, erika).await;
    (id, erika)
}

/// Gleicht ab, bis nichts mehr kommt; liefert alle Hinweise. Kommt nach 20 Takten noch etwas,
/// hält eine Zeile den Abgleich fest (LLH-2346).
async fn abgleichen_bis_ruhe(f: &SqlitePool, s: &SqlitePool) -> Vec<String> {
    let mut hinweise = Vec::new();
    for _ in 0..20 {
        let (anzahl, h) = abgleichen_mit_hinweisen(f, s, 120).await;
        hinweise.extend(h);
        if anzahl == 0 {
            return hinweise;
        }
    }
    panic!("der Abgleich kommt nicht zur Ruhe: {hinweise:?}");
}

async fn spiegel_text(s: &SqlitePool, spalte: &str) -> Option<String> {
    eine(
        s,
        &format!("SELECT e.{spalte} FROM einsatz e JOIN einsatz_spiegel s ON s.einsatz_id = e.id"),
    )
    .await
}

/// Akzeptanzkriterium: Ein Abschluss am Rand des Datumsbereichs und eine Frist im ISO-Format
/// kommen leer an, mit Hinweis.
#[tokio::test]
async fn ein_einsatz_mit_abschluss_am_rand_kommt_mit_leerem_zeitpunkt_an() {
    let (f, s) = zwei_seiten().await;
    let (id, _) = fuehrer_mit_etb(&f).await;
    exec(
        &f,
        &format!(
            "UPDATE einsatz SET abgeschlossen_at = '+262142-12-31 00:00:00', \
             retention_bis = '2026-11-01T00:00:00' WHERE id = {id}"
        ),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    assert_eq!(spiegel_text(&s, "abgeschlossen_at").await, None);
    assert_eq!(spiegel_text(&s, "retention_bis").await, None);
    assert_eq!(
        spiegel_text(&s, "bezeichnung").await.as_deref(),
        Some("Hochwasser")
    );
    for spalte in ["einsatz.abgeschlossen_at", "einsatz.retention_bis"] {
        assert!(
            hinweise.iter().any(|h| h.contains(spalte)),
            "{spalte}: {hinweise:?}"
        );
    }
}

#[tokio::test]
async fn ungueltige_frist_ersetzt_eine_gueltige_durch_leer() {
    let (f, s) = zwei_seiten().await;
    let (id, _) = fuehrer_mit_etb(&f).await;
    exec(
        &f,
        &format!("UPDATE einsatz SET retention_bis = '2027-01-01 00:00:00' WHERE id = {id}"),
    )
    .await;
    assert!(abgleichen_bis_ruhe(&f, &s).await.is_empty());
    assert_eq!(
        spiegel_text(&s, "retention_bis").await.as_deref(),
        Some("2027-01-01 00:00:00")
    );
    exec(
        &f,
        &format!("UPDATE einsatz SET retention_bis = '+262142-12-31 00:00:00' WHERE id = {id}"),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    assert_eq!(spiegel_text(&s, "retention_bis").await, None);
}

/// Eine neue Zeile ohne gültigen Pflicht-Zeitpunkt kommt nicht an, hält den Stand aber nicht
/// fest; sobald der Führer sie gültig liefert, ist sie da.
#[tokio::test]
async fn neuer_etb_eintrag_mit_ungueltiger_ereigniszeit_fehlt_mit_haftendem_hinweis() {
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let kaputt = etb(&f, id, 2, erika).await;
    etb(&f, id, 3, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01T08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    let anfang = uebernehmen::ungueltig_anfang("etb_eintrag", &kaputt.to_string());
    assert!(
        hinweise.iter().any(|h| h.starts_with(&anfang)),
        "{hinweise:?}"
    );
    let anzahl: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag").await;
    assert_eq!(anzahl, 2);
    let stand_f: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    let stand_s: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    assert_eq!(
        stand_s, stand_f,
        "der Stand bleibt nicht vor der Zeile stehen"
    );
    // Kein Nachholen: ohne Änderung kommt nichts mehr.
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);

    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01 08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    assert!(abgleichen_bis_ruhe(&f, &s).await.is_empty());
    let anzahl: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag").await;
    assert_eq!(anzahl, 3);
}

#[tokio::test]
async fn vorhandener_etb_eintrag_behaelt_seine_ereigniszeit() {
    let (f, s) = zwei_seiten().await;
    let (id, _) = fuehrer_mit_etb(&f).await;
    assert!(abgleichen_bis_ruhe(&f, &s).await.is_empty());
    exec(
        &f,
        &format!(
            "UPDATE etb_eintrag SET ereigniszeit = 'gestern', inhalt = 'Neu' \
             WHERE einsatz_id = {id}"
        ),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    assert!(
        hinweise
            .iter()
            .any(|h| h.contains("etb_eintrag.ereigniszeit")),
        "{hinweise:?}"
    );
    let (inhalt, zeit): (String, String) =
        sqlx::query_as("SELECT inhalt, ereigniszeit FROM etb_eintrag")
            .fetch_one(&s)
            .await
            .unwrap();
    assert_eq!(
        (inhalt.as_str(), zeit.as_str()),
        ("Neu", "2026-11-10 00:00:00")
    );
}

#[tokio::test]
async fn einstellungen_mit_zahlen_ausserhalb_der_grenzen_kommen_ohne_sie_an() {
    let (f, s) = zwei_seiten().await;
    let (id, _) = fuehrer_mit_etb(&f).await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatz_einstellungen (einsatz_id, retention_dauer_tage, \
             schichtplan_min_ruhe_min, zeitzone) VALUES ({id}, 1000000000, 600, 'Europe/Berlin')"
        ),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    assert!(
        hinweise
            .iter()
            .any(|h| h.contains("einsatz_einstellungen.retention_dauer_tage")),
        "{hinweise:?}"
    );
    let (tage, ruhe, zone): (Option<i64>, Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT retention_dauer_tage, schichtplan_min_ruhe_min, zeitzone FROM einsatz_einstellungen",
    )
    .fetch_one(&s)
    .await
    .unwrap();
    assert_eq!(
        (tage, ruhe, zone.as_deref()),
        (None, Some(600), Some("Europe/Berlin"))
    );
}

/// Review LLH-2339: Lehnt die Datenbank eine Zeile nach der Prüfung ab (hier ein Upsert, dem die
/// Pflichtspalte fehlt), behält der Spiegel die bisherige Fassung mit haftendem Hinweis und holt
/// die Zeile nicht in jedem Takt neu.
#[tokio::test]
async fn abgelehnte_zeile_nach_der_pruefung_haelt_den_stand_nicht_fest() {
    let (f, s) = zwei_seiten().await;
    let (id, _) = fuehrer_mit_etb(&f).await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatz_unterkunft_richtwert (einsatz_id, schluessel, wert, geaendert_at) \
             VALUES ({id}, 'qm', 3.5, '2026-11-10 00:00:00')"
        ),
    )
    .await;
    assert!(abgleichen_bis_ruhe(&f, &s).await.is_empty());
    exec(
        &f,
        &format!(
            "UPDATE einsatz_unterkunft_richtwert SET wert = 4.0, \
             geaendert_at = '2026-11-11T00:00:00' WHERE einsatz_id = {id}"
        ),
    )
    .await;
    let (_, hinweise) = abgleichen_mit_hinweisen(&f, &s, 120).await;
    assert!(
        hinweise
            .iter()
            .any(|h| h.starts_with("Zeile einsatz_unterkunft_richtwert ")
                && h.contains("hat einen ungültigen Zeitpunkt")),
        "{hinweise:?}"
    );
    let stand_f: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    let stand_s: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    assert_eq!(
        stand_s, stand_f,
        "der Stand bleibt nicht vor der Zeile stehen"
    );
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);
    let (wert, zeit): (f64, String) =
        sqlx::query_as("SELECT wert, geaendert_at FROM einsatz_unterkunft_richtwert")
            .fetch_one(&s)
            .await
            .unwrap();
    assert_eq!((wert, zeit.as_str()), (3.5, "2026-11-10 00:00:00"));
}

// ── LLH-2346: Zeilen, die an einer ausgelassenen Zeile hängen ────────────────────────────────

/// Akzeptanzkriterium: Ein neuer ETB-Eintrag mit ungültiger Ereigniszeit und einer zugeordneten
/// Einheit hält den Stand nicht fest; ohne Änderung liefert der Abgleich nichts nach.
#[tokio::test]
async fn zuordnung_an_einem_ausgelassenen_eintrag_haelt_den_stand_nicht_fest() {
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let einheit: i64 = eine(
        &f,
        &format!(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES ({id}, 'Florian 1') \
             RETURNING id"
        ),
    )
    .await;
    let kaputt = etb(&f, id, 2, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01T08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO etb_eintrag_einheit (eintrag_id, einheit_id) VALUES ({kaputt}, {einheit})"
        ),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    let anfang = uebernehmen::ungueltig_anfang("etb_eintrag", &kaputt.to_string());
    assert!(
        hinweise.iter().any(|h| h.starts_with(&anfang)),
        "{hinweise:?}"
    );
    let stand_f: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    let stand_s: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    assert_eq!(
        stand_s, stand_f,
        "der Stand bleibt nicht vor der Zuordnung stehen"
    );
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);
    let zuordnungen: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag_einheit").await;
    assert_eq!(zuordnungen, 0);

    // Der Führer berichtigt die Ereigniszeit: Eintrag und Zuordnung kommen an.
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01 08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    let zuordnungen: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag_einheit").await;
    assert_eq!(zuordnungen, 1);
    let eintraege: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag").await;
    assert_eq!(eintraege, 2);
    assert_eq!(ausgelassen_am_spiegel(&s).await, 0);
    let stand_f: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    let stand_s: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    assert_eq!(stand_s, stand_f);
}

async fn ausgelassen_am_spiegel(s: &SqlitePool) -> i64 {
    eine(s, "SELECT COUNT(*) FROM spiegel_ausgelassen").await
}

/// Ein nullbarer Verweis auf eine ausgelassene Zeile bleibt leer und wird gesetzt, sobald sie
/// gültig ankommt, auch in einer späteren Lieferung.
#[tokio::test]
async fn nullbarer_verweis_auf_eine_ausgelassene_zeile_zieht_nach() {
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let kaputt = etb(&f, id, 2, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01T08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    let berichtigung = etb(&f, id, 3, erika).await;
    exec(
        &f,
        &format!(
            "UPDATE etb_eintrag SET berichtigt_eintrag_id = {kaputt} WHERE id = {berichtigung}"
        ),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    let verweis: Option<i64> = eine(
        &s,
        "SELECT berichtigt_eintrag_id FROM etb_eintrag WHERE lfd_nr = 3",
    )
    .await;
    assert_eq!(verweis, None);
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);

    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01 08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    let (verweis, ziel): (Option<i64>, i64) = sqlx::query_as(
        "SELECT b.berichtigt_eintrag_id, k.id FROM etb_eintrag b, etb_eintrag k \
         WHERE b.lfd_nr = 3 AND k.lfd_nr = 2",
    )
    .fetch_one(&s)
    .await
    .unwrap();
    assert_eq!(verweis, Some(ziel));
    assert_eq!(ausgelassen_am_spiegel(&s).await, 0);
}

/// Dasselbe für eine Zeile „zu groß“ (LLH-1630): Die Zuordnung hält den Stand nicht fest und kommt
/// an, sobald der Eintrag wieder passt.
#[tokio::test]
async fn zuordnung_an_einem_zu_grossen_eintrag_kommt_nach() {
    use super::paket::ZEILE_MAX;
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let einheit: i64 = eine(
        &f,
        &format!(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES ({id}, 'Florian 1') \
             RETURNING id"
        ),
    )
    .await;
    let gross = etb(&f, id, 2, erika).await;
    sqlx::query("UPDATE etb_eintrag SET inhalt = ? WHERE id = ?")
        .bind("x".repeat(ZEILE_MAX + 1))
        .bind(gross)
        .execute(&f)
        .await
        .unwrap();
    exec(
        &f,
        &format!(
            "INSERT INTO etb_eintrag_einheit (eintrag_id, einheit_id) VALUES ({gross}, {einheit})"
        ),
    )
    .await;
    let hinweise = abgleichen_bis_ruhe(&f, &s).await;
    assert!(
        hinweise.iter().any(|h| h.contains("zu groß")),
        "{hinweise:?}"
    );
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET inhalt = 'kurz' WHERE id = {gross}"),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    let zuordnungen: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag_einheit").await;
    assert_eq!(zuordnungen, 1);
    assert_eq!(ausgelassen_am_spiegel(&s).await, 0);
}

/// Liefert einen Einsatz ab `seit` mit höchstens `zeilen` Zeilen und übernimmt ihn, wie eine
/// Wiederholung nach verlorener Antwort.
async fn liefern_ab(f: &SqlitePool, s: &SqlitePool, seit: i64, zeilen: usize) {
    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut budget = Budget::neu(1024 * 1024);
    budget.zeilen = zeilen;
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .remove(0);
    let k = liefern::ensure_kennung(&mut fc, "elw", &e).await.unwrap();
    let l = liefern::liefere_einsatz(&mut fc, &a, &e, &k, "hub/1", seit, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung");
    fc.commit().await.unwrap();
    let mut sc = s.begin().await.unwrap();
    let e = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 1,
        org_id: 1,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: Kontingent::default(),
    };
    uebernehmen::uebernehmen(&mut sc, &e, &l).await.unwrap();
    sc.commit().await.unwrap();
}

/// Review LLH-2346: Kommt die ausgelassene Zeile in einer Wiederholung unter dem Stand des
/// Spiegels an, die nur einen Teil der abhängigen Zeilen trägt, holt der Spiegel die übrigen
/// trotzdem nach.
#[tokio::test]
async fn wiederholung_unter_dem_stand_holt_die_uebrigen_abhaengigen_nach() {
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let mut einheiten = Vec::new();
    for name in ["Florian 1", "Florian 2"] {
        einheiten.push(
            eine::<i64>(
                &f,
                &format!(
                    "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES ({id}, '{name}') \
                     RETURNING id"
                ),
            )
            .await,
        );
    }
    let kaputt = etb(&f, id, 2, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01T08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    for einheit in &einheiten {
        exec(
            &f,
            &format!(
                "INSERT INTO etb_eintrag_einheit (eintrag_id, einheit_id) \
                 VALUES ({kaputt}, {einheit})"
            ),
        )
        .await;
    }
    abgleichen_bis_ruhe(&f, &s).await;
    let erste: i64 = eine(
        &f,
        &format!(
            "SELECT MIN(stand) FROM einsatz_aenderung WHERE art = 'etb_eintrag_einheit' \
             AND einsatz_id = {id}"
        ),
    )
    .await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01 08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    // Die Antwort auf die Lieferung ging verloren: Der Führer liefert ab vor der ersten Zuordnung,
    // nur sie, und den Eintrag als Abhängigkeit.
    liefern_ab(&f, &s, erste - 1, 1).await;
    let zuordnungen: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag_einheit").await;
    assert_eq!(zuordnungen, 1);
    abgleichen_bis_ruhe(&f, &s).await;
    let zuordnungen: i64 = eine(&s, "SELECT COUNT(*) FROM etb_eintrag_einheit").await;
    assert_eq!(zuordnungen, 2);
}

/// Löscht der Führer die ausgelassene Zeile, fällt ihr Eintrag weg, ohne dass der Spiegel neu
/// holt.
#[tokio::test]
async fn geloeschte_ausgelassene_zeile_holt_nichts_nach() {
    let (f, s) = zwei_seiten().await;
    let (id, erika) = fuehrer_mit_etb(&f).await;
    let einheit: i64 = eine(
        &f,
        &format!(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES ({id}, 'Florian 1') \
             RETURNING id"
        ),
    )
    .await;
    let kaputt = etb(&f, id, 2, erika).await;
    exec(
        &f,
        &format!("UPDATE etb_eintrag SET ereigniszeit = '2026-11-01T08:00:00' WHERE id = {kaputt}"),
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO etb_eintrag_einheit (eintrag_id, einheit_id) VALUES ({kaputt}, {einheit})"
        ),
    )
    .await;
    abgleichen_bis_ruhe(&f, &s).await;
    assert!(ausgelassen_am_spiegel(&s).await > 0);
    exec(&f, &format!("DELETE FROM etb_eintrag WHERE id = {kaputt}")).await;
    let stand_vorher: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    abgleichen_bis_ruhe(&f, &s).await;
    let stand_s: i64 = eine(&s, "SELECT stand FROM einsatz_spiegel").await;
    let stand_f: i64 = eine(&f, "SELECT MAX(stand) FROM einsatz_aenderung").await;
    assert!(stand_s > stand_vorher);
    assert_eq!(stand_s, stand_f);
    assert_eq!(abgleichen_mit_hinweisen(&f, &s, 120).await.0, 0);
}

// ── Inhalte an den Einsatz gebunden (LLH-2227) ────────────────────────────────────────────────

/// Ein Kartenbild mit Inhalt in `einsatz`; liefert seine ID.
async fn kartenbild_in(pool: &SqlitePool, einsatz: i64, konto: i64, daten: &[u8]) -> i64 {
    let bild: i64 = sqlx::query_scalar(
        "INSERT INTO karte_hintergrundbild (einsatz_id, name, mime, groesse, sha256, ecken_json, \
         hochgeladen_von) VALUES (?, 'Plan', 'image/png', ?, ?, '[]', ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(daten.len() as i64)
    .bind(sha_hex(daten))
    .bind(konto)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (?, ?)")
        .bind(bild)
        .bind(daten)
        .execute(pool)
        .await
        .unwrap();
    bild
}

/// Die ganze Lieferung eines hier geführten Einsatzes an Kopplung 1, samt seiner Kennung.
async fn lieferung_von(
    pool: &SqlitePool,
    einsatz: i64,
) -> (String, super::paket::EinsatzLieferung) {
    let a = Absender {
        kennung: "hub",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut c = pool.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut c, 1, &HashMap::new())
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.id == einsatz)
        .expect("hier geführt");
    let k = liefern::ensure_kennung(&mut c, "hub", &e).await.unwrap();
    let mut budget = Budget::neu(1024 * 1024);
    let l = liefern::liefere_einsatz(&mut c, &a, &e, &k, "elw/1", 0, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung");
    c.commit().await.unwrap();
    (k, l)
}

/// Das Kartenbild des Führers kommt am Spiegel an; liefert dessen Einsatz und die lokale ID der
/// Bytes. Der Inhalt bleibt offen: `abgleichen` holt keine Stücke.
async fn kartenbild_am_spiegel(f: &SqlitePool, s: &SqlitePool) -> (i64, i64, String) {
    let erika = konto(f, "Erika").await;
    let a: i64 = eine(
        f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'A') RETURNING id",
    )
    .await;
    let bild = kartenbild_in(f, a, erika, b"Plan des Fuehrers").await;
    abgleichen(f, s, 1000).await;
    let lokal: String = eine(
        s,
        "SELECT lokaler_schluessel FROM spiegel_anhang WHERE art = 'karte_hintergrundbild_daten'",
    )
    .await;
    let x: i64 = eine(s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    (bild, x, lokal)
}

/// Der Führer löscht das Bild (die Bytes gehen per CASCADE mit); am Spiegel kommt die Löschung
/// des Bilds vor der seiner Bytes an. Dann nimmt die CASCADE am Spiegel die Bytes mit, und deren
/// eigene Löschung trifft keine Zeile mehr (LLH-2227). Der Führer legt sie heute zuerst ins Log;
/// jede andere Reihenfolge (Bruchstelle, ältere Gegenstelle) endet so. Mit `neu` legt der Führer
/// in derselben Lieferung ein neues Bild mit diesen Bytes an.
async fn bild_vor_den_bytes_loeschen(
    f: &SqlitePool,
    s: &SqlitePool,
    bild: i64,
    neu: Option<&[u8]>,
) {
    let (einsatz, konto): (i64, i64) = eine_zeile(
        f,
        &format!("SELECT einsatz_id, hochgeladen_von FROM karte_hintergrundbild WHERE id = {bild}"),
    )
    .await;
    exec(
        f,
        &format!("DELETE FROM karte_hintergrundbild WHERE id = {bild}"),
    )
    .await;
    // Am Führer unter einer eigenen ID: Vergäbe er die alte neu, käme statt der Löschung eine
    // Änderung an.
    if let Some(daten) = neu {
        sqlx::query(
            "INSERT INTO karte_hintergrundbild (id, einsatz_id, name, mime, groesse, sha256, \
             ecken_json, hochgeladen_von) VALUES (?, ?, 'Plan', 'image/png', ?, ?, '[]', ?)",
        )
        .bind(bild + 100)
        .bind(einsatz)
        .bind(daten.len() as i64)
        .bind(sha_hex(daten))
        .bind(konto)
        .execute(f)
        .await
        .unwrap();
        sqlx::query("INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (?, ?)")
            .bind(bild + 100)
            .bind(daten)
            .execute(f)
            .await
            .unwrap();
    }
    let (kennung, seit): (String, i64) =
        eine_zeile(s, "SELECT fremde_kennung, stand FROM einsatz_spiegel").await;
    let a = Absender {
        kennung: "elw",
        kopplung_id: 1,
        kopplung_org_id: 1,
        meldend: true,
        gegenueber_mitarbeit: false,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
    };
    let mut fc = f.begin().await.unwrap();
    let e = liefern::list_gefuehrt(&mut fc, 1, &HashMap::new())
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.kennung.as_deref() == Some(kennung.as_str()))
        .unwrap();
    let mut budget = Budget::neu(1024 * 1024);
    let mut l = liefern::liefere_einsatz(&mut fc, &a, &e, &kennung, "hub/1", seit, &mut budget)
        .await
        .unwrap()
        .expect("Lieferung");
    fc.commit().await.unwrap();
    l.zeilen.sort_by_key(|z| z.art != "karte_hintergrundbild");
    assert!(
        l.zeilen
            .iter()
            .any(|z| z.geloescht && z.art == "karte_hintergrundbild_daten"),
        "die Löschung der Bytes kommt danach noch"
    );
    let mut sc = s.begin().await.unwrap();
    let emp = Empfaenger {
        kopplung_id: 1,
        kopplung_org_id: 1,
        org_id: 1,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: false,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: Kontingent::default(),
    };
    let erg = uebernehmen::uebernehmen(&mut sc, &emp, &l).await.unwrap();
    assert!(erg.hinweise.is_empty(), "{:?}", erg.hinweise);
    sc.commit().await.unwrap();
}

async fn eine_zeile<T>(pool: &SqlitePool, sql: &str) -> T
where
    T: Send + Unpin + for<'r> sqlx::FromRow<'r, sqlx::sqlite::SqliteRow>,
{
    sqlx::query_as(sqlx::AssertSqlSafe(sql.to_string()))
        .fetch_one(pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

/// Akzeptanz LLH-2227: Am Spiegel wird ein Kartenbild gelöscht, solange sein Inhalt offen ist
/// (die Bytes gehen per CASCADE mit dem Bild). Vergibt diese Instanz die ID danach in einem
/// eigenen Einsatz neu, gehen Angabe und Stücke des neuen Bilds normal hinaus.
#[tokio::test]
async fn ein_geloeschtes_kartenbild_mit_offenem_inhalt_haelt_die_neu_vergebene_id_nicht_auf() {
    let (f, s) = zwei_seiten().await;
    let (bild, _x, lokal) = kartenbild_am_spiegel(&f, &s).await;
    bild_vor_den_bytes_loeschen(&f, &s, bild, None).await;

    let max = konto(&s, "Max").await;
    let y: i64 = eine(
        &s,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Y') RETURNING id",
    )
    .await;
    let neu = b"Eigener Plan in Y";
    let neues_bild = kartenbild_in(&s, y, max, neu).await;
    assert_eq!(
        neues_bild.to_string(),
        lokal,
        "SQLite vergibt die ID in Y neu"
    );

    let (k, l) = lieferung_von(&s, y).await;
    let z = l
        .zeilen
        .iter()
        .find(|z| z.art == "karte_hintergrundbild_daten" && z.schluessel == lokal)
        .expect("die Bytes des neuen Bilds sind dabei");
    assert_eq!(
        z.blob,
        Some(super::paket::BlobAngabe {
            groesse: neu.len() as i64,
            sha256: sha_hex(neu),
        }),
        "Angabe des neuen Bilds, nicht die des gelöschten"
    );
    assert_eq!(
        teile(
            &s,
            &k,
            "karte_hintergrundbild_daten",
            neues_bild,
            &sha_hex(neu),
            0
        )
        .await
        .len(),
        1,
        "die Stücke des neuen Bilds gehen hinaus"
    );
}

/// LLH-2227: Ein fertiger Inhalt, dessen Zeile per CASCADE ging, zählt nicht weiter gegen das
/// Kontingent der Kopplung (LLH-2184).
#[tokio::test]
async fn ein_per_cascade_geloeschter_fertiger_inhalt_belegt_kein_kontingent() {
    let (f, s) = zwei_seiten().await;
    let (bild, _x, _lokal) = kartenbild_am_spiegel(&f, &s).await;
    exec(
        &s,
        "UPDATE spiegel_anhang SET fertig_at = '2026-12-01 09:00:00', empfangen = groesse",
    )
    .await;
    bild_vor_den_bytes_loeschen(&f, &s, bild, None).await;
    let mut c = s.acquire().await.unwrap();
    let belegt = super::kontingent::load_bytes_belegt(&mut c, 1)
        .await
        .unwrap();
    drop(c);
    assert_eq!(belegt, 0);
    let uebrig: i64 = eine(&s, "SELECT COUNT(*) FROM spiegel_anhang").await;
    assert_eq!(uebrig, 0);
}

/// Ein veralteter offener Eintrag in `spiegel_anhang` für Einsatz B unter der ID eines Kartenbilds,
/// das inzwischen in A liegt (LLH-2227). Liefert A, B, die Kennung von A, das Bild und seine
/// Bytes.
async fn veralteter_eintrag(f: &SqlitePool) -> (i64, i64, String, i64, &'static [u8]) {
    let erika = konto(f, "Erika").await;
    let (a, b, k) = zwei_einsaetze(f).await;
    let daten: &'static [u8] = b"Plan in A";
    let bild = kartenbild_in(f, a, erika, daten).await;
    exec(
        f,
        &format!(
            "INSERT INTO spiegel_anhang (einsatz_id, art, lokaler_schluessel, fremder_schluessel, \
             sha256, groesse) VALUES ({b}, 'karte_hintergrundbild_daten', '{bild}', '99', 'alt', 3)"
        ),
    )
    .await;
    (a, b, k, bild, daten)
}

/// LLH-2227: Ein offener Abruf eines anderen Einsatzes ändert weder die Angabe noch die Stücke
/// der Zeile, die unter derselben ID in A liegt.
#[tokio::test]
async fn ein_offener_abruf_eines_anderen_einsatzes_aendert_die_lieferung_nicht() {
    let (f, _s) = zwei_seiten().await;
    let (a, _b, k, bild, daten) = veralteter_eintrag(&f).await;
    let (_, l) = lieferung_von(&f, a).await;
    let z = l
        .zeilen
        .iter()
        .find(|z| z.art == "karte_hintergrundbild_daten" && z.schluessel == bild.to_string())
        .expect("die Bytes sind dabei");
    assert_eq!(
        z.blob,
        Some(super::paket::BlobAngabe {
            groesse: daten.len() as i64,
            sha256: sha_hex(daten),
        })
    );
    assert_eq!(
        teile(
            &f,
            &k,
            "karte_hintergrundbild_daten",
            bild,
            &sha_hex(daten),
            0
        )
        .await
        .len(),
        1
    );
}

/// LLH-2227: Das Bild in A ist hier vorhanden, auch wenn ein anderer Einsatz unter seiner ID noch
/// einen Inhalt holt; angefordert wird dabei nichts.
#[tokio::test]
async fn ein_offener_abruf_eines_anderen_einsatzes_haelt_das_lesen_nicht_auf() {
    let (f, _s) = zwei_seiten().await;
    let (_a, _b, _k, bild, _daten) = veralteter_eintrag(&f).await;
    super::anhang::pruefe_vorhanden_mit(
        &f,
        "karte_hintergrundbild_daten",
        &bild.to_string(),
        i64::MAX,
    )
    .await
    .expect("vorhanden");
    let angefordert: Option<String> = eine(&f, "SELECT angefordert_at FROM spiegel_anhang").await;
    assert_eq!(angefordert, None);
}

/// LLH-2227: Ein fertiger Inhalt von B landet nie in der Zeile von A, die dieselbe ID trägt.
#[tokio::test]
async fn einsetzen_schreibt_nur_in_die_zeile_des_eigenen_einsatzes() {
    let (f, _s) = zwei_seiten().await;
    let (_a, b, _k, bild, daten) = veralteter_eintrag(&f).await;
    let tab = super::schema::schema()
        .await
        .unwrap()
        .tabelle("karte_hintergrundbild_daten")
        .unwrap();
    let mut c = f.begin().await.unwrap();
    let da = super::anhang::inhalt_einsetzen(
        &mut c,
        b,
        tab,
        "karte_hintergrundbild_daten",
        &bild.to_string(),
        b"fremd",
    )
    .await
    .unwrap();
    c.commit().await.unwrap();
    assert!(!da, "in B gibt es die Zeile nicht");
    let jetzt: Vec<u8> = eine(
        &f,
        &format!("SELECT daten FROM karte_hintergrundbild_daten WHERE bild_id = {bild}"),
    )
    .await;
    assert_eq!(jetzt, daten);
}

/// LLH-2227 (Review): Kommt in derselben Lieferung ein neues Bild mit denselben Bytes, nimmt es
/// am Spiegel die ID des gelöschten ein. Der fertige Eintrag des gelöschten zählt nicht für das
/// neue: Dessen Inhalt wird geholt, statt leer zu bleiben.
#[tokio::test]
async fn ein_neues_bild_mit_denselben_bytes_unter_der_alten_id_wird_geholt() {
    let (f, s) = zwei_seiten().await;
    let (bild, _x, lokal) = kartenbild_am_spiegel(&f, &s).await;
    exec(
        &s,
        "UPDATE spiegel_anhang SET fertig_at = '2026-12-01 09:00:00', empfangen = groesse",
    )
    .await;
    bild_vor_den_bytes_loeschen(&f, &s, bild, Some(b"Plan des Fuehrers")).await;
    let neu_lokal: i64 = eine(&s, "SELECT id FROM karte_hintergrundbild").await;
    assert_eq!(neu_lokal.to_string(), lokal, "SQLite vergibt die ID neu");
    let offen: Option<String> = eine(
        &s,
        &format!(
            "SELECT fertig_at FROM spiegel_anhang \
             WHERE art = 'karte_hintergrundbild_daten' AND lokaler_schluessel = '{lokal}'"
        ),
    )
    .await;
    assert_eq!(offen, None, "der Inhalt des neuen Bilds ist offen");
}

/// LLH-2227 (Review): Ein Eintrag eines anderen Einsatzes mit derselben Prüfsumme unter dem
/// Schlüssel ersetzt nicht den Abruf dieses Einsatzes.
#[tokio::test]
async fn ein_eintrag_eines_anderen_einsatzes_mit_gleicher_pruefsumme_ersetzt_den_abruf_nicht() {
    let (f, _s) = zwei_seiten().await;
    let (a, b, _k, bild, _daten) = veralteter_eintrag(&f).await;
    let mut c = f.begin().await.unwrap();
    super::anhang::merke_inhalte(
        &mut c,
        a,
        &[super::uebernehmen::OffenerInhalt {
            art: "karte_hintergrundbild_daten".into(),
            fremder_schluessel: "5".into(),
            lokaler_schluessel: bild.to_string(),
            angabe: super::paket::BlobAngabe {
                groesse: 3,
                sha256: "alt".into(),
            },
        }],
    )
    .await
    .unwrap();
    c.commit().await.unwrap();
    let (einsatz, fremd): (i64, String) = eine_zeile(
        &f,
        "SELECT einsatz_id, fremder_schluessel FROM spiegel_anhang",
    )
    .await;
    assert_eq!(
        (einsatz, fremd.as_str()),
        (a, "5"),
        "nicht der Eintrag von {b}"
    );
}

/// LLH-2526: Eine am Spiegel geschriebene oder gelöschte Mitgliedschaft wird gemerkt, damit nach
/// dem Commit der Live-Strom der Person endet und mit den neuen Rechten neu aufgebaut wird.
#[tokio::test]
async fn geaenderte_mitgliedschaft_am_spiegel_wird_fuer_live_gemerkt() {
    let (f, s) = zwei_seiten().await;
    let (erika_elw, erika_hub) = gemeinsames_konto(&f, &s, "Erika").await;
    let einsatz: i64 = eine(
        &f,
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .await;
    exec(
        &f,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) VALUES \
             ({einsatz}, {erika_elw}, 'beobachter')"
        ),
    )
    .await;
    let (_, _, mitglieder) = abgleichen_voll(&f, &s, 500, Kontingent::default()).await;
    let spiegel: i64 = eine(&s, "SELECT einsatz_id FROM einsatz_spiegel").await;
    assert_eq!(mitglieder, vec![(spiegel, erika_hub)], "neu geschrieben");

    exec(
        &f,
        &format!("DELETE FROM einsatz_mitgliedschaft WHERE benutzer_id = {erika_elw}"),
    )
    .await;
    let (_, _, mitglieder) = abgleichen_voll(&f, &s, 500, Kontingent::default()).await;
    assert_eq!(mitglieder, vec![(spiegel, erika_hub)], "gelöscht");
}
