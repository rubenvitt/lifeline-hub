//! Vertrauenskette der Unterschriftsschlüssel (Spec `org-admin-unterschrift`).

use super::*;
use crate::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;

const JETZT: &str = "2026-11-08 12:00:00";
const ORIGIN: &str = "https://hub.example.org";
const RP: &str = "hub.example.org";
const FREMDE_ORG: &str = "hub-kennung/1";

async fn pool_mit_admin() -> SqlitePool {
    let pool = crate::db::test_pool().await;
    crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
        .await
        .unwrap();
    pool
}

/// Eine Kopplung, in der diese Instanz sich meldet, mit einer Org-Zuordnung; liefert deren id.
async fn kopplung_org(pool: &SqlitePool, richtung: InstanzKopplungRichtung) -> i64 {
    kopplung_org_mit(pool, "hub-kennung", richtung).await
}

/// Richtung einer Kopplung, wie `instanz::InstanzKopplungRichtung`; die Kopplung selbst liegt in
/// den Fachmodulen darüber (ADR-0204), die Tests hier legen sie per SQL an.
#[derive(Clone, Copy, PartialEq, Eq)]
enum InstanzKopplungRichtung {
    MeldetSich,
    WirdGemeldet,
}

/// Wie [`kopplung_org`], mit einer eigenen Gegenstelle `kennung`: eine aktive Kopplung und eine
/// bestätigte Org-Zuordnung, wie sie `instanz::repo` anlegt.
async fn kopplung_org_mit(
    pool: &SqlitePool,
    kennung: &str,
    richtung: InstanzKopplungRichtung,
) -> i64 {
    let meldet_sich = richtung == InstanzKopplungRichtung::MeldetSich;
    let k: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, gegenueber_adresse, zustand, gegenueber_softwarestand, gegenueber_protokoll, \
         art) VALUES (?, 'AAAA', 'Hub', ?, ?, 'aktiv', '1', 1, 'standard') RETURNING id",
    )
    .bind(kennung)
    .bind(if meldet_sich { "meldet_sich" } else { "wird_gemeldet" })
    .bind(meldet_sich.then_some("https://hub.example.org"))
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query_scalar(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name, angelegt_von, bestaetigt_at) \
         VALUES (?, 1, ?, 'Hub-Org', 1, datetime('now')) RETURNING id",
    )
    .bind(k)
    .bind(FREMDE_ORG)
    .fetch_one(pool)
    .await
    .unwrap()
}

fn lieferung(
    id: i64,
    p: &SoftwarePasskey,
    zustand: UnterschriftSchluesselZustand,
    stand: i64,
) -> UnterschriftSchluesselLieferung {
    UnterschriftSchluesselLieferung {
        id,
        benutzer_name: format!("admin{id}"),
        credential_id: p.credential_id.clone(),
        alg: ALG_ES256.into(),
        schluessel: p.oeffentlich(),
        rp_id: RP.into(),
        origin: ORIGIN.into(),
        bezeichnung: "Stick".into(),
        zustand,
        gegenzeichnung: None,
        stand,
        aufnahme_org: None,
    }
}

fn gegengezeichnet(
    mut l: UnterschriftSchluesselLieferung,
    unterzeichner: &SoftwarePasskey,
    org: &str,
) -> UnterschriftSchluesselLieferung {
    let erklaerung = serde_json::to_string(&AufnahmeErklaerung {
        typ: TYP_AUFNAHME.into(),
        org: org.into(),
        credential_id: l.credential_id.clone(),
        schluessel_hash: sha256_b64(&parse_b64(&l.schluessel).unwrap()),
        fingerabdruck: "x".into(),
        inhaber: l.benutzer_name.clone(),
        zeitpunkt: JETZT.into(),
        rp_id: l.rp_id.clone(),
        origin: l.origin.clone(),
        alg: l.alg.clone(),
    })
    .unwrap();
    let assertion = unterzeichner.sign(&erklaerung, ORIGIN, RP, 0x05);
    l.gegenzeichnung = Some(Gegenzeichnung {
        erklaerung,
        assertion,
        unterzeichner_credential_id: unterzeichner.credential_id.clone(),
    });
    l
}

async fn gueltige_fremde(conn: &mut SqliteConnection) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT credential_id FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' \
         AND zustand = 'gueltig' ORDER BY id",
    )
    .fetch_all(&mut *conn)
    .await
    .unwrap()
}

#[tokio::test]
async fn grundstock_gilt_ohne_gegenzeichnung() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    let abgelehnt = accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 3)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    assert!(abgelehnt.is_empty());
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
    let stand: i64 =
        sqlx::query_scalar("SELECT unterschrift_stand FROM instanz_kopplung_org WHERE id = ?")
            .bind(ko)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(stand, 3);
}

#[tokio::test]
async fn untergeschobener_schluessel_ohne_gegenzeichnung_wird_verworfen() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let boese = SoftwarePasskey::new("boese", [9u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    // Ohne Gegenzeichnung
    let ab = accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(
            11,
            &boese,
            UnterschriftSchluesselZustand::Gueltig,
            2,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    // Vom bösen Schlüssel selbst gegengezeichnet (nicht bekannt)
    let selbst = gegengezeichnet(
        lieferung(11, &boese, UnterschriftSchluesselZustand::Gueltig, 2),
        &boese,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel, &[selbst], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1);
    assert!(ab[0].grund.contains("unbekannt"), "{ab:?}");
    // Gegenzeichnung für eine andere Org
    let falsche_org = gegengezeichnet(
        lieferung(11, &boese, UnterschriftSchluesselZustand::Gueltig, 2),
        &a,
        "andere/1",
    );
    let ab = accept_lieferungen(&mut conn, &ziel, &[falsche_org], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1);
    // Gegenzeichnung eines anderen Schlüssels untergeschoben
    let mut fremd = gegengezeichnet(
        lieferung(11, &boese, UnterschriftSchluesselZustand::Gueltig, 2),
        &a,
        FREMDE_ORG,
    );
    fremd.schluessel = SoftwarePasskey::new("boese", [8u8; 32]).oeffentlich();
    let ab = accept_lieferungen(&mut conn, &ziel, &[fremd], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1);
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
}

#[tokio::test]
async fn gegengezeichneter_schluessel_wird_angenommen_und_widerruf_uebernommen() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let neu = gegengezeichnet(
        lieferung(11, &b, UnterschriftSchluesselZustand::Gueltig, 2),
        &a,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel, &[neu], false, JETZT)
        .await
        .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    // Übernommen, aber erst nach der Bestätigung gültig (R24, Change zkvt2l8z).
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
    assert_eq!(zustand_von(&mut conn, 11).await, "wartet_auf_bestaetigung");
    // Widerruf ohne Gegenzeichnung
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(
            10,
            &a,
            UnterschriftSchluesselZustand::Widerrufen,
            3,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    assert!(gueltige_fremde(&mut conn).await.is_empty());
    // Ein widerrufener lebt nicht wieder auf
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 4)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    assert!(gueltige_fremde(&mut conn).await.is_empty());
    assert_eq!(zustand_von(&mut conn, 11).await, "wartet_auf_bestaetigung");
}

#[tokio::test]
async fn lokaler_schluessel_gilt_ohne_kopplung_und_wartet_mit() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let schluessel_a = a.oeffentlich();
    let id_a = create_lokal(
        &mut conn,
        &NeuerSchluessel {
            org_id: 1,
            benutzer_id: 1,
            benutzer_name: "admin",
            credential_id: "a",
            schluessel: &schluessel_a,
            rp_id: RP,
            origin: ORIGIN,
            bezeichnung: "Stick",
        },
    )
    .await
    .unwrap();
    assert_eq!(
        load(&mut conn, 1, id_a).await.unwrap().zustand(),
        UnterschriftSchluesselZustand::Gueltig
    );
    drop(conn);
    // Jetzt verteilt die Org ihre Schlüssel (wir stellen aus).
    kopplung_org(&pool, InstanzKopplungRichtung::WirdGemeldet).await;
    let mut conn = pool.acquire().await.unwrap();
    assert!(is_letzter_bei_kopplung(&mut conn, 1, id_a).await.unwrap());
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let schluessel_b = b.oeffentlich();
    let id_b = create_lokal(
        &mut conn,
        &NeuerSchluessel {
            org_id: 1,
            benutzer_id: 1,
            benutzer_name: "admin",
            credential_id: "b",
            schluessel: &schluessel_b,
            rp_id: RP,
            origin: ORIGIN,
            bezeichnung: "Zweiter",
        },
    )
    .await
    .unwrap();
    assert_eq!(
        load(&mut conn, 1, id_b).await.unwrap().zustand(),
        UnterschriftSchluesselZustand::WartetAufGegenzeichnung
    );
    // Wartende gehen nicht hinaus, nur der gültige.
    let (grund, _) = grundstock(&mut conn, 1, Weiter::NurLokal).await.unwrap();
    assert_eq!(grund.len(), 1);
    assert!(
        nachlieferung(&mut conn, 1, 0, LIEFERUNGEN_MAX, Weiter::NurLokal)
            .await
            .unwrap()
            .iter()
            .all(|l| l.credential_id == "a")
    );
    // Nach dem Widerruf von a ist nichts mehr gültig; Nachlieferung trägt den Widerruf.
    assert!(widerrufen(&mut conn, 1, id_a, JETZT).await.unwrap());
    assert!(
        !widerrufen(&mut conn, 1, id_a, JETZT).await.unwrap(),
        "zweites Mal ohne Wirkung"
    );
    let n = nachlieferung(&mut conn, 1, 1, LIEFERUNGEN_MAX, Weiter::NurLokal)
        .await
        .unwrap();
    assert_eq!(n.len(), 1);
    assert_eq!(n[0].zustand, UnterschriftSchluesselZustand::Widerrufen);
}

#[tokio::test]
async fn widerrufener_schluessel_lebt_unter_neuer_id_nicht_wieder_auf() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let neu = gegengezeichnet(
        lieferung(11, &b, UnterschriftSchluesselZustand::Gueltig, 2),
        &a,
        FREMDE_ORG,
    );
    accept_lieferungen(&mut conn, &ziel, &[neu], false, JETZT)
        .await
        .unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(
            11,
            &b,
            UnterschriftSchluesselZustand::Widerrufen,
            3,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    // Derselbe Schlüssel mit derselben alten Gegenzeichnung unter neuer id
    let wieder = gegengezeichnet(
        lieferung(12, &b, UnterschriftSchluesselZustand::Gueltig, 4),
        &a,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel, &[wieder], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
}

#[tokio::test]
async fn erklaerung_bindet_herkunft_und_rp_des_neuen_schluessels() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let mut neu = gegengezeichnet(
        lieferung(11, &b, UnterschriftSchluesselZustand::Gueltig, 2),
        &a,
        FREMDE_ORG,
    );
    neu.origin = "https://boese.example".into();
    let ab = accept_lieferungen(&mut conn, &ziel, &[neu], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
}

#[tokio::test]
async fn lieferung_ueber_der_grenze_wird_abgelehnt_und_ein_widerruf_derselben_id_greift() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    let zu_viele: Vec<_> = (0..=LIEFERUNGEN_MAX as i64)
        .map(|i| lieferung(i, &a, UnterschriftSchluesselZustand::Gueltig, i))
        .collect();
    assert!(matches!(
        accept_lieferungen(&mut conn, &ziel, &zu_viele, true, JETZT).await,
        Err(AppError::Validation(_))
    ));
    assert!(gueltige_fremde(&mut conn).await.is_empty());

    accept_lieferungen(
        &mut conn,
        &ziel,
        &[
            lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 3),
            lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 3),
            lieferung(10, &a, UnterschriftSchluesselZustand::Widerrufen, 4),
        ],
        true,
        JETZT,
    )
    .await
    .unwrap();
    assert!(
        gueltige_fremde(&mut conn).await.is_empty(),
        "der Widerruf derselben id gilt"
    );
}

#[tokio::test]
async fn grundstock_ueber_der_grenze_scheitert_statt_abzuschneiden() {
    // Ein abgeschnittener Grundstock verlöre Schlüssel still: was danach nachkommt, braucht eine
    // Gegenzeichnung, die ein Schlüssel aus der Zeit vor der Kopplung nicht hat.
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    for stand in 1..=LIEFERUNGEN_MAX as i64 {
        lokaler_gueltiger(&mut conn, stand).await;
    }
    let (grund, _) = grundstock(&mut conn, 1, Weiter::NurLokal).await.unwrap();
    assert_eq!(grund.len(), LIEFERUNGEN_MAX);
    lokaler_gueltiger(&mut conn, LIEFERUNGEN_MAX as i64 + 1).await;
    assert!(matches!(
        grundstock(&mut conn, 1, Weiter::NurLokal).await,
        Err(AppError::Conflict(_))
    ));
}

#[tokio::test]
async fn nachlieferung_liefert_hoechstens_die_grenze_und_der_rest_folgt() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    let anzahl = LIEFERUNGEN_MAX as i64 + 1;
    for stand in 1..=anzahl {
        lokaler_gueltiger(&mut conn, stand).await;
    }
    let erste = nachlieferung(&mut conn, 1, 0, LIEFERUNGEN_MAX, Weiter::NurLokal)
        .await
        .unwrap();
    assert_eq!(erste.len(), LIEFERUNGEN_MAX);
    let bis = erste.last().unwrap().stand;
    assert_eq!(
        bis, LIEFERUNGEN_MAX as i64,
        "nach Stand sortiert, die ältesten zuerst"
    );
    let rest = nachlieferung(&mut conn, 1, bis, LIEFERUNGEN_MAX, Weiter::NurLokal)
        .await
        .unwrap();
    assert_eq!(
        rest.iter().map(|l| l.stand).collect::<Vec<_>>(),
        [anzahl],
        "der Rest folgt mit der nächsten Meldung"
    );
    assert_eq!(
        nachlieferung(&mut conn, 1, 0, 3, Weiter::NurLokal)
            .await
            .unwrap()
            .len(),
        3,
        "das Restbudget der Antwort deckelt"
    );
}

/// Ein gültiger lokaler Schlüssel von Admin 1 in Org 1 mit dem Stand `stand`.
async fn lokaler_gueltiger(conn: &mut SqliteConnection, stand: i64) {
    sqlx::query(
        "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
         credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, \
         stand) VALUES (1, 'lokal', 1, 'admin', ?, 'es256', 'AAAA', ?, ?, 'Stick', 'fp', \
         'gueltig', ?)",
    )
    .bind(format!("c{stand}"))
    .bind(RP)
    .bind(ORIGIN)
    .bind(stand)
    .execute(&mut *conn)
    .await
    .unwrap();
}

#[tokio::test]
async fn registrieren_begrenzt_credential_id_und_kuerzt_den_namen() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    let p = SoftwarePasskey::new("a", [1u8; 32]);
    let oeff = p.oeffentlich();
    let lang = "A".repeat(super::super::pruefen::CREDENTIAL_ID_MAX + 1);
    let name = "ü".repeat(500);
    let neu = |cid: &'static str| NeuerSchluessel {
        org_id: 1,
        benutzer_id: 1,
        benutzer_name: &name,
        credential_id: cid,
        schluessel: &oeff,
        rp_id: RP,
        origin: ORIGIN,
        bezeichnung: "Stick",
    };
    let lang: &'static str = Box::leak(lang.into_boxed_str());
    assert!(matches!(
        create_lokal(&mut conn, &neu(lang)).await,
        Err(AppError::Validation(_))
    ));
    let id = create_lokal(&mut conn, &neu("kurz")).await.unwrap();
    let gespeichert: String =
        sqlx::query_scalar("SELECT benutzer_name FROM unterschrift_schluessel WHERE id = ?")
            .bind(id)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(gespeichert.chars().count(), NAME_MAX);
}

/// Zustand des vom Gegenüber gelieferten Schlüssels mit der id `fremde_id` dort.
async fn zustand_von(conn: &mut SqliteConnection, fremde_id: i64) -> String {
    sqlx::query_scalar(
        "SELECT zustand FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' \
         AND fremde_id = ?",
    )
    .bind(fremde_id)
    .fetch_one(&mut *conn)
    .await
    .unwrap()
}

/// Grundstock mit dem Schlüssel von `a` (id 10), danach `b` (id 11) von `a` gegengezeichnet.
async fn mit_wartendem_b(
    pool: &SqlitePool,
    a: &SoftwarePasskey,
    b: &SoftwarePasskey,
) -> (i64, SqliteConnection) {
    let ko = kopplung_org(pool, InstanzKopplungRichtung::MeldetSich).await;
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap().detach();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let neu = gegengezeichnet(
        lieferung(11, b, UnterschriftSchluesselZustand::Gueltig, 2),
        a,
        FREMDE_ORG,
    );
    accept_lieferungen(&mut conn, &ziel, &[neu], false, JETZT)
        .await
        .unwrap();
    (ko, conn)
}

fn ziel_zu(ko: i64) -> Ziel<'static> {
    Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    }
}

/// Lieferstand der Org-Zuordnung: bis wohin diese Instanz die Schlüssel des Gegenübers kennt.
async fn lieferstand(conn: &mut SqliteConnection, ko: i64) -> i64 {
    sqlx::query_scalar("SELECT unterschrift_stand FROM instanz_kopplung_org WHERE id = ?")
        .bind(ko)
        .fetch_one(&mut *conn)
        .await
        .unwrap()
}

async fn gibt_es(conn: &mut SqliteConnection, fremde_id: i64) -> bool {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' \
         AND fremde_id = ?",
    )
    .bind(fremde_id)
    .fetch_one(&mut *conn)
    .await
    .unwrap()
        > 0
}

#[tokio::test]
async fn wartender_schluessel_taugt_nicht_als_unterzeichner() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let von_b = gegengezeichnet(
        lieferung(12, &c, UnterschriftSchluesselZustand::Gueltig, 3),
        &b,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[von_b], false, JETZT)
        .await
        .unwrap();
    // Zurückgestellt, nicht verworfen: c wartet, bis b hier bestätigt ist.
    assert!(ab.is_empty(), "{ab:?}");
    assert!(
        !gibt_es(&mut conn, 12).await,
        "c gilt und wartet noch nicht"
    );
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
    assert_eq!(lieferstand(&mut conn, ko).await, 2, "c kommt wieder");
}

#[tokio::test]
async fn von_wartendem_gegengezeichneter_kommt_nach_dessen_bestaetigung_durch() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let ziel = ziel_zu(ko);
    let mut conn = pool.acquire().await.unwrap().detach();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    // b (von a) und c (von b) kommen in derselben Meldung.
    let b_von_a = || {
        gegengezeichnet(
            lieferung(11, &b, UnterschriftSchluesselZustand::Gueltig, 2),
            &a,
            FREMDE_ORG,
        )
    };
    let c_von_b = || {
        gegengezeichnet(
            lieferung(12, &c, UnterschriftSchluesselZustand::Gueltig, 3),
            &b,
            FREMDE_ORG,
        )
    };
    let ab = accept_lieferungen(&mut conn, &ziel, &[b_von_a(), c_von_b()], false, JETZT)
        .await
        .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    assert_eq!(zustand_von(&mut conn, 11).await, "wartet_auf_bestaetigung");
    assert!(!gibt_es(&mut conn, 12).await);
    assert_eq!(lieferstand(&mut conn, ko).await, 2);
    // Solange b wartet, ändert die erneute Lieferung nichts.
    accept_lieferungen(&mut conn, &ziel, &[c_von_b()], false, JETZT)
        .await
        .unwrap();
    assert!(!gibt_es(&mut conn, 12).await);
    // b ist hier bestätigt: c kommt durch und wartet seinerseits auf Bestätigung.
    let b_id: i64 =
        sqlx::query_scalar("SELECT id FROM unterschrift_schluessel WHERE fremde_id = 11")
            .fetch_one(&mut conn)
            .await
            .unwrap();
    assert!(confirm(&mut conn, 1, b_id, 1, JETZT).await.unwrap());
    let ab = accept_lieferungen(&mut conn, &ziel, &[c_von_b()], false, JETZT)
        .await
        .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    assert_eq!(zustand_von(&mut conn, 12).await, "wartet_auf_bestaetigung");
    assert_eq!(lieferstand(&mut conn, ko).await, 3);
}

#[tokio::test]
async fn gefaelschte_oder_zurueckgewiesene_gegenzeichnung_wird_nicht_zurueckgestellt() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    // Angeblich von b, unterschrieben aber mit c selbst.
    let mut gefaelscht = gegengezeichnet(
        lieferung(12, &c, UnterschriftSchluesselZustand::Gueltig, 3),
        &c,
        FREMDE_ORG,
    );
    gefaelscht
        .gegenzeichnung
        .as_mut()
        .unwrap()
        .unterzeichner_credential_id = b.credential_id.clone();
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[gefaelscht], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "falsche Unterschrift wird verworfen");
    assert_eq!(lieferstand(&mut conn, ko).await, 3);
    // Ist b hier zurückgewiesen, wartet ein von b gegengezeichneter auf nichts mehr.
    sqlx::query("UPDATE unterschrift_schluessel SET zustand = 'abgelehnt' WHERE fremde_id = 11")
        .execute(&mut conn)
        .await
        .unwrap();
    let von_b = gegengezeichnet(
        lieferung(13, &c, UnterschriftSchluesselZustand::Gueltig, 4),
        &b,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[von_b], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1);
    assert_eq!(lieferstand(&mut conn, ko).await, 4);
}

#[tokio::test]
async fn widerruf_trifft_auch_einen_wartenden_schluessel() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    accept_lieferungen(
        &mut conn,
        &ziel_zu(ko),
        &[lieferung(
            11,
            &b,
            UnterschriftSchluesselZustand::Widerrufen,
            3,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(zustand_von(&mut conn, 11).await, "widerrufen");
}

#[tokio::test]
async fn erneute_lieferung_aendert_wartenden_und_abgelehnten_nicht() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let nochmal = || {
        gegengezeichnet(
            lieferung(11, &b, UnterschriftSchluesselZustand::Gueltig, 4),
            &a,
            FREMDE_ORG,
        )
    };
    accept_lieferungen(&mut conn, &ziel_zu(ko), &[nochmal()], false, JETZT)
        .await
        .unwrap();
    assert_eq!(zustand_von(&mut conn, 11).await, "wartet_auf_bestaetigung");
    sqlx::query("UPDATE unterschrift_schluessel SET zustand = 'abgelehnt' WHERE fremde_id = 11")
        .execute(&mut conn)
        .await
        .unwrap();
    accept_lieferungen(&mut conn, &ziel_zu(ko), &[nochmal()], false, JETZT)
        .await
        .unwrap();
    assert_eq!(zustand_von(&mut conn, 11).await, "abgelehnt");
    // Derselbe Schlüssel unter neuer id lebt nach einer Ablehnung nicht wieder auf.
    let neue_id = gegengezeichnet(
        lieferung(13, &b, UnterschriftSchluesselZustand::Gueltig, 5),
        &a,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[neue_id], false, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1);
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a"]);
}

#[test]
fn fingerabdruck_ende_vergleicht_ohne_trennzeichen_und_schreibweise() {
    let fp = "ABCD-EFGH-JKMN-PQRS";
    assert!(is_fingerabdruck_ende(fp, "PQRS"));
    assert!(is_fingerabdruck_ende(fp, "pqrs"));
    assert!(is_fingerabdruck_ende(fp, " pq-rs "));
    assert!(!is_fingerabdruck_ende(fp, "QRS"), "zu kurz");
    assert!(!is_fingerabdruck_ende(fp, "NPQRS"), "zu lang");
    assert!(!is_fingerabdruck_ende(fp, "ABCD"), "Anfang statt Ende");
    assert!(!is_fingerabdruck_ende(fp, ""));
}

#[tokio::test]
async fn bestaetigen_und_zurueckweisen_nur_aus_dem_wartezustand() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let (_, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let id: i64 = sqlx::query_scalar("SELECT id FROM unterschrift_schluessel WHERE fremde_id = 11")
        .fetch_one(&mut conn)
        .await
        .unwrap();
    assert!(
        !confirm(&mut conn, 2, id, 1, JETZT).await.unwrap(),
        "fremde Org, solange er noch wartet"
    );
    assert_eq!(zustand_von(&mut conn, 11).await, "wartet_auf_bestaetigung");
    assert!(confirm(&mut conn, 1, id, 1, JETZT).await.unwrap());
    assert_eq!(zustand_von(&mut conn, 11).await, "gueltig");
    let (am, von): (Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT entschieden_at, entschieden_von FROM unterschrift_schluessel WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&mut conn)
    .await
    .unwrap();
    assert_eq!((am.as_deref(), von), (Some(JETZT), Some(1)));
    assert!(
        !confirm(&mut conn, 1, id, 1, JETZT).await.unwrap(),
        "zweimal"
    );
    assert!(
        !reject(&mut conn, 1, id, 1, JETZT).await.unwrap(),
        "schon gültig"
    );
    assert_eq!(gueltige_fremde(&mut conn).await, vec!["a", "b"]);
}

#[tokio::test]
async fn zurueckgewiesener_schluessel_bleibt_es() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let (_, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let id: i64 = sqlx::query_scalar("SELECT id FROM unterschrift_schluessel WHERE fremde_id = 11")
        .fetch_one(&mut conn)
        .await
        .unwrap();
    assert!(reject(&mut conn, 1, id, 1, JETZT).await.unwrap());
    assert_eq!(zustand_von(&mut conn, 11).await, "abgelehnt");
    assert!(!confirm(&mut conn, 1, id, 1, JETZT).await.unwrap());
    assert_eq!(zustand_von(&mut conn, 11).await, "abgelehnt");
    // Ein späterer Widerruf vom Gegenüber oder der Widerruf der Zuordnung überschreibt die
    // Entscheidung hier nicht: der Schlüssel bleibt „zurückgewiesen“ (design.md D1).
    let ko: i64 =
        sqlx::query_scalar("SELECT kopplung_org_id FROM unterschrift_schluessel WHERE id = ?")
            .bind(id)
            .fetch_one(&mut conn)
            .await
            .unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel_zu(ko),
        &[lieferung(
            11,
            &b,
            UnterschriftSchluesselZustand::Widerrufen,
            9,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(zustand_von(&mut conn, 11).await, "abgelehnt");
    fremde_der_zuordnung_widerrufen(&mut conn, ko, JETZT)
        .await
        .unwrap();
    assert_eq!(zustand_von(&mut conn, 11).await, "abgelehnt");
    assert_eq!(zustand_von(&mut conn, 10).await, "widerrufen");
}

// ── Direktkopplung und ELW zum Hub (LLH-1678, design.md D6) ───────────────────────────────────

async fn zustand_in(conn: &mut SqliteConnection, ko: i64, cred: &str) -> String {
    sqlx::query_scalar(
        "SELECT zustand FROM unterschrift_schluessel WHERE kopplung_org_id = ? AND credential_id = ?",
    )
    .bind(ko)
    .bind(cred)
    .fetch_one(&mut *conn)
    .await
    .unwrap()
}

#[tokio::test]
async fn ein_widerruf_gilt_je_credential_ueber_alle_zuordnungen() {
    let pool = pool_mit_admin().await;
    let ko1 = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let ko2 = kopplung_org_mit(&pool, "elw-2", InstanzKopplungRichtung::WirdGemeldet).await;
    let ko3 = kopplung_org_mit(&pool, "elw-3", InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let gueltig = lieferung(7, &a, UnterschriftSchluesselZustand::Gueltig, 1);
    accept_lieferungen(&mut conn, &ziel_zu(ko1), &[gueltig.clone()], true, JETZT)
        .await
        .unwrap();
    accept_lieferungen(&mut conn, &ziel_zu(ko2), &[gueltig], true, JETZT)
        .await
        .unwrap();
    // Der Hub widerruft den Schlüssel über die erste Zuordnung: auch die zweite Zeile fällt.
    let widerruf = lieferung(7, &a, UnterschriftSchluesselZustand::Widerrufen, 2);
    accept_lieferungen(&mut conn, &ziel_zu(ko1), &[widerruf], false, JETZT)
        .await
        .unwrap();
    assert_eq!(
        zustand_in(&mut conn, ko1, &a.credential_id).await,
        "widerrufen"
    );
    assert_eq!(
        zustand_in(&mut conn, ko2, &a.credential_id).await,
        "widerrufen"
    );
    // Unter neuer id über eine Zuordnung, die ihn nie hatte, lebt er nicht wieder auf.
    let wieder = lieferung(99, &a, UnterschriftSchluesselZustand::Gueltig, 3);
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko3), &[wieder], true, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(ab[0].grund, "Schlüssel war widerrufen");
}

#[tokio::test]
async fn uebernommene_gehen_ueber_eine_direktkopplung_weiter_nur_nicht_zurueck() {
    let pool = pool_mit_admin().await;
    let vom_hub = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let vor_ort = kopplung_org_mit(&pool, "elw-2", InstanzKopplungRichtung::WirdGemeldet).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel_zu(vom_hub),
        &[lieferung(7, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let cred = |l: &[UnterschriftSchluesselLieferung]| {
        l.iter()
            .map(|l| l.credential_id.clone())
            .collect::<Vec<_>>()
    };
    let weiter = nachlieferung(
        &mut conn,
        1,
        0,
        LIEFERUNGEN_MAX,
        Weiter::AusserZuordnung(vor_ort),
    )
    .await
    .unwrap();
    assert_eq!(cred(&weiter), vec![a.credential_id.clone()]);
    assert_eq!(weiter[0].aufnahme_org.as_deref(), Some(FREMDE_ORG));
    assert!(weiter[0].stand > 0, "Stand in der Zählung dieser Instanz");
    // Nicht zurück über dieselbe Zuordnung, nicht über eine Standardkopplung.
    assert!(nachlieferung(
        &mut conn,
        1,
        0,
        LIEFERUNGEN_MAX,
        Weiter::AusserZuordnung(vom_hub)
    )
    .await
    .unwrap()
    .is_empty());
    assert!(
        nachlieferung(&mut conn, 1, 0, LIEFERUNGEN_MAX, Weiter::NurLokal)
            .await
            .unwrap()
            .is_empty()
    );
    let (grund, _) = grundstock(&mut conn, 1, Weiter::AusserZuordnung(vor_ort))
        .await
        .unwrap();
    assert_eq!(cred(&grund), vec![a.credential_id.clone()]);
    // Nach dem Widerruf geht auch der Widerruf weiter.
    let bis = weiter[0].stand;
    accept_lieferungen(
        &mut conn,
        &ziel_zu(vom_hub),
        &[lieferung(
            7,
            &a,
            UnterschriftSchluesselZustand::Widerrufen,
            2,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    let danach = nachlieferung(
        &mut conn,
        1,
        bis,
        LIEFERUNGEN_MAX,
        Weiter::AusserZuordnung(vor_ort),
    )
    .await
    .unwrap();
    assert_eq!(danach.len(), 1);
    assert_eq!(danach[0].zustand, UnterschriftSchluesselZustand::Widerrufen);
}

/// Der Bestand nennt über eine Direktkopplung dieselben Schlüssel wie die Nachlieferung: sonst
/// widerriefe die Gegenstelle jeden weitergereichten als „nicht mehr geführt“ (LLH-1678 mit
/// LLH-1871).
#[tokio::test]
async fn bestand_nennt_ueber_eine_direktkopplung_die_weitergereichten() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    // Vor dem Koppeln gilt ein lokaler Schlüssel sofort.
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let id_lokal = lokal(&mut conn, &a).await;
    drop(conn);
    let vom_hub = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let vor_ort = kopplung_org_mit(&pool, "elw-2", InstanzKopplungRichtung::WirdGemeldet).await;
    let mut conn = pool.acquire().await.unwrap();
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    accept_lieferungen(
        &mut conn,
        &ziel_zu(vom_hub),
        &[lieferung(7, &b, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    let weiter = nachlieferung(
        &mut conn,
        1,
        0,
        LIEFERUNGEN_MAX,
        Weiter::AusserZuordnung(vor_ort),
    )
    .await
    .unwrap();
    let mut geliefert: Vec<i64> = weiter.iter().map(|l| l.id).collect();
    geliefert.sort();
    assert_eq!(geliefert.len(), 2, "{weiter:?}");
    assert!(geliefert.contains(&id_lokal));
    assert_eq!(
        load_bestand(&mut conn, 1, Weiter::AusserZuordnung(vor_ort))
            .await
            .unwrap(),
        Some(geliefert)
    );
    // Zurück zum Hub und über eine Standardkopplung nur die lokalen.
    assert_eq!(
        load_bestand(&mut conn, 1, Weiter::AusserZuordnung(vom_hub))
            .await
            .unwrap(),
        Some(vec![id_lokal])
    );
    assert_eq!(
        load_bestand(&mut conn, 1, Weiter::NurLokal).await.unwrap(),
        Some(vec![id_lokal])
    );
}

#[tokio::test]
async fn als_grundstock_gilt_nur_was_bis_zum_genannten_stand_reicht() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::WirdGemeldet).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let ab = accept_lieferungen_bis(
        &mut conn,
        &ziel_zu(ko),
        &[
            lieferung(1, &a, UnterschriftSchluesselZustand::Gueltig, 2),
            lieferung(2, &b, UnterschriftSchluesselZustand::Gueltig, 5),
        ],
        Some(3),
        GegenzeichnungPflicht::Pflicht,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(zustand_in(&mut conn, ko, &a.credential_id).await, "gueltig");
    assert_eq!(
        ab.len(),
        1,
        "der spätere ohne Gegenzeichnung wird verworfen"
    );
    assert_eq!(ab[0].grund, "ohne Gegenzeichnung");
}

#[tokio::test]
async fn vom_elw_am_hub_wartet_jeder_schluessel_ohne_gegenzeichnung() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::WirdGemeldet).await;
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let ab = accept_lieferungen_bis(
        &mut conn,
        &ziel_zu(ko),
        &[lieferung(1, &b, UnterschriftSchluesselZustand::Gueltig, 1)],
        None,
        GegenzeichnungPflicht::NurBestaetigung,
        JETZT,
    )
    .await
    .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    assert_eq!(
        zustand_in(&mut conn, ko, &b.credential_id).await,
        "wartet_auf_bestaetigung"
    );
}

// ── Befunde aus dem Review vor dem PR (LLH-1678) ──────────────────────────────────────────────

#[tokio::test]
async fn ein_widerruf_nimmt_die_credential_id_der_gespeicherten_zeile() {
    let pool = pool_mit_admin().await;
    let vom_hub = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let vor_ort = kopplung_org_mit(&pool, "elw-2", InstanzKopplungRichtung::WirdGemeldet).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let x = SoftwarePasskey::new("x", [9u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    // A gilt über den Hub, X über die Direktkopplung (beide Grundstock).
    accept_lieferungen(
        &mut conn,
        &ziel_zu(vom_hub),
        &[lieferung(1, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel_zu(vor_ort),
        &[lieferung(5, &x, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    // Die Gegenstelle widerruft ihre id 5, nennt aber die Credential-ID von A: X fällt, A bleibt.
    let mut falsch = lieferung(5, &x, UnterschriftSchluesselZustand::Widerrufen, 2);
    falsch.credential_id = a.credential_id.clone();
    accept_lieferungen(&mut conn, &ziel_zu(vor_ort), &[falsch], false, JETZT)
        .await
        .unwrap();
    assert_eq!(
        zustand_in(&mut conn, vom_hub, &a.credential_id).await,
        "gueltig"
    );
    assert_eq!(
        zustand_in(&mut conn, vor_ort, &x.credential_id).await,
        "widerrufen"
    );
    // Eine Lieferung, die die Credential-ID von A mit anderem Schlüssel nennt, nimmt keiner an.
    let y = SoftwarePasskey::new("y", [8u8; 32]);
    let mut unterschoben = lieferung(6, &y, UnterschriftSchluesselZustand::Gueltig, 3);
    unterschoben.credential_id = a.credential_id.clone();
    let ab = accept_lieferungen_bis(
        &mut conn,
        &ziel_zu(vor_ort),
        &[unterschoben],
        None,
        GegenzeichnungPflicht::NurBestaetigung,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(
        ab[0].grund,
        "Credential-ID steht hier für einen anderen Schlüssel"
    );
}

#[tokio::test]
async fn ein_echt_widerrufener_lebt_auch_nach_dem_ende_seiner_zuordnung_nicht_wieder_auf() {
    let pool = pool_mit_admin().await;
    let alt = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let neu = kopplung_org_mit(&pool, "elw-3", InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let gueltig = lieferung(7, &a, UnterschriftSchluesselZustand::Gueltig, 1);
    accept_lieferungen(&mut conn, &ziel_zu(alt), &[gueltig.clone()], true, JETZT)
        .await
        .unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel_zu(alt),
        &[lieferung(
            7,
            &a,
            UnterschriftSchluesselZustand::Widerrufen,
            2,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    fremde_der_zuordnung_widerrufen(&mut conn, alt, JETZT)
        .await
        .unwrap();
    let ab = accept_lieferungen(&mut conn, &ziel_zu(neu), &[gueltig], true, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(ab[0].grund, "Schlüssel war widerrufen");
}

#[tokio::test]
async fn nach_dem_ende_einer_zuordnung_nimmt_ein_neues_koppeln_den_schluessel_wieder() {
    let pool = pool_mit_admin().await;
    let alt = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let neu = kopplung_org_mit(&pool, "elw-2", InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let gueltig = lieferung(7, &a, UnterschriftSchluesselZustand::Gueltig, 1);
    accept_lieferungen(&mut conn, &ziel_zu(alt), &[gueltig.clone()], true, JETZT)
        .await
        .unwrap();
    fremde_der_zuordnung_widerrufen(&mut conn, alt, JETZT)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = ? WHERE id = ?")
        .bind(JETZT)
        .bind(alt)
        .execute(&mut *conn)
        .await
        .unwrap();
    let ab = accept_lieferungen(&mut conn, &ziel_zu(neu), &[gueltig], true, JETZT)
        .await
        .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    assert_eq!(
        zustand_in(&mut conn, neu, &a.credential_id).await,
        "gueltig"
    );
}

#[tokio::test]
async fn ueberlange_felder_einer_lieferung_werden_abgelehnt() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    let mut lang = lieferung(7, &a, UnterschriftSchluesselZustand::Gueltig, 1);
    lang.bezeichnung = "x".repeat(20 * 1024);
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[lang], true, JETZT)
        .await
        .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(ab[0].grund, "Felder über den Grenzen");
}

#[tokio::test]
async fn schluessel_eines_elw_am_hub_gehen_nicht_weiter() {
    let pool = pool_mit_admin().await;
    // Diese Instanz ist der Hub: ein ELW meldet sich über eine Standardkopplung.
    let vom_elw = kopplung_org(&pool, InstanzKopplungRichtung::WirdGemeldet).await;
    let vor_ort = kopplung_org_mit(&pool, "elw-3", InstanzKopplungRichtung::WirdGemeldet).await;
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen_bis(
        &mut conn,
        &ziel_zu(vom_elw),
        &[lieferung(1, &b, UnterschriftSchluesselZustand::Gueltig, 1)],
        None,
        GegenzeichnungPflicht::NurBestaetigung,
        JETZT,
    )
    .await
    .unwrap();
    let id: i64 = sqlx::query_scalar("SELECT id FROM unterschrift_schluessel WHERE fremde_id = 1")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert!(confirm(&mut conn, 1, id, 1, JETZT).await.unwrap());
    let weiter = nachlieferung(
        &mut conn,
        1,
        0,
        LIEFERUNGEN_MAX,
        Weiter::AusserZuordnung(vor_ort),
    )
    .await
    .unwrap();
    assert!(weiter.is_empty(), "{weiter:?}");
}

#[tokio::test]
async fn naechster_stand_folgt_der_uhr_und_zaehlt_darueber_weiter() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    assert_eq!(next_stand_um(&mut conn, 1, 1_000).await.unwrap(), 1_000);
    lokaler_gueltiger(&mut conn, 5_000).await;
    assert_eq!(
        next_stand_um(&mut conn, 1, 1_000).await.unwrap(),
        5_001,
        "liegt der höchste Stand über der Uhr, zählt er weiter"
    );
    assert_eq!(next_stand_um(&mut conn, 1, 9_000).await.unwrap(), 9_000);
    assert_eq!(load_hoechster_stand(&mut conn, 1).await.unwrap(), 5_000);
    assert_eq!(load_hoechster_stand(&mut conn, 2).await.unwrap(), 0);
}

// ── Andere id ersetzt den alten Schlüssel (LLH-1853, D5) ─────────────────────────────────────

/// Zustand und fremde id des vom Gegenüber gelieferten Schlüssels mit dieser credential_id.
async fn fremder(conn: &mut SqliteConnection, credential_id: &str) -> Option<(String, i64)> {
    sqlx::query_as(
        "SELECT zustand, fremde_id FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' \
         AND credential_id = ?",
    )
    .bind(credential_id)
    .fetch_optional(&mut *conn)
    .await
    .unwrap()
}

#[tokio::test]
async fn anderer_schluessel_unter_bekannter_id_ersetzt_den_alten() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    // Der zurückgespielte Hub vergibt die id von b an c.
    let c_unter_11 = gegengezeichnet(
        lieferung(11, &c, UnterschriftSchluesselZustand::Gueltig, 3),
        &a,
        FREMDE_ORG,
    );
    let ab = accept_lieferungen(&mut conn, &ziel_zu(ko), &[c_unter_11], false, JETZT)
        .await
        .unwrap();
    assert!(ab.is_empty(), "{ab:?}");
    let (zustand_b, fremde_b) = fremder(&mut conn, "b").await.unwrap();
    assert_eq!(zustand_b, "widerrufen");
    assert!(fremde_b < 0, "b gibt die id frei: {fremde_b}");
    assert_eq!(
        fremder(&mut conn, "c").await,
        Some(("wartet_auf_bestaetigung".to_string(), 11))
    );
    // Dieselbe Lieferung noch einmal ändert nichts mehr.
    let erneut = gegengezeichnet(
        lieferung(11, &c, UnterschriftSchluesselZustand::Gueltig, 3),
        &a,
        FREMDE_ORG,
    );
    accept_lieferungen(&mut conn, &ziel_zu(ko), &[erneut], false, JETZT)
        .await
        .unwrap();
    assert_eq!(
        fremder(&mut conn, "c").await.unwrap().0,
        "wartet_auf_bestaetigung"
    );
}

#[tokio::test]
async fn ersatz_ohne_gueltige_gegenzeichnung_widerruft_den_alten_und_wird_verworfen() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let boese = SoftwarePasskey::new("boese", [9u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let ab = accept_lieferungen(
        &mut conn,
        &ziel_zu(ko),
        &[lieferung(
            11,
            &boese,
            UnterschriftSchluesselZustand::Gueltig,
            3,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(ab.len(), 1, "{ab:?}");
    assert_eq!(fremder(&mut conn, "b").await.unwrap().0, "widerrufen");
    assert_eq!(fremder(&mut conn, "boese").await, None);
}

#[tokio::test]
async fn abgelehnter_alter_bleibt_abgelehnt_wenn_seine_id_neu_vergeben_wird() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    let id_b: i64 = sqlx::query_scalar(
        "SELECT id FROM unterschrift_schluessel WHERE credential_id = 'b' AND herkunft = 'gegenueber'",
    )
    .fetch_one(&mut conn)
    .await
    .unwrap();
    assert!(reject(&mut conn, 1, id_b, 1, JETZT).await.unwrap());
    let c_unter_11 = gegengezeichnet(
        lieferung(11, &c, UnterschriftSchluesselZustand::Gueltig, 3),
        &a,
        FREMDE_ORG,
    );
    accept_lieferungen(&mut conn, &ziel_zu(ko), &[c_unter_11], false, JETZT)
        .await
        .unwrap();
    assert_eq!(fremder(&mut conn, "b").await.unwrap().0, "abgelehnt");
    assert_eq!(
        fremder(&mut conn, "c").await.unwrap().0,
        "wartet_auf_bestaetigung"
    );
}

#[tokio::test]
async fn widerrufener_ersatz_widerruft_den_alten_und_legt_nichts_an() {
    let pool = pool_mit_admin().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let (ko, mut conn) = mit_wartendem_b(&pool, &a, &b).await;
    accept_lieferungen(
        &mut conn,
        &ziel_zu(ko),
        &[lieferung(
            11,
            &c,
            UnterschriftSchluesselZustand::Widerrufen,
            3,
        )],
        false,
        JETZT,
    )
    .await
    .unwrap();
    let (zustand_b, fremde_b) = fremder(&mut conn, "b").await.unwrap();
    assert_eq!(zustand_b, "widerrufen");
    assert!(
        fremde_b < 0,
        "ersetzt, nicht als b widerrufen: die id ist frei ({fremde_b})"
    );
    assert_eq!(fremder(&mut conn, "c").await, None);
}

// ── Netz: neu stempeln nach einem Rückschritt (LLH-1853, D2) ─────────────────────────────────

#[tokio::test]
async fn neu_stempeln_hebt_gueltige_und_widerrufene_ueber_den_gemeldeten_stand() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    for stand in [5, 3, 4, 7] {
        lokaler_gueltiger(&mut conn, stand).await;
    }
    sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'widerrufen' WHERE credential_id = 'c4'",
    )
    .execute(&mut *conn)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'wartet_auf_gegenzeichnung' \
         WHERE credential_id = 'c7'",
    )
    .execute(&mut *conn)
    .await
    .unwrap();
    assert_eq!(
        renew_schluessel_stand_ueber(&mut conn, 1, 100)
            .await
            .unwrap(),
        3
    );
    let staende: Vec<(String, i64)> = sqlx::query_as(
        "SELECT credential_id, stand FROM unterschrift_schluessel ORDER BY credential_id",
    )
    .fetch_all(&mut *conn)
    .await
    .unwrap();
    assert_eq!(
        staende,
        vec![
            ("c3".to_string(), 101),
            ("c4".to_string(), 102),
            ("c5".to_string(), 103),
            ("c7".to_string(), 7),
        ],
        "in der alten Reihenfolge, wartende bleiben"
    );
    assert_eq!(
        renew_schluessel_stand_ueber(&mut conn, 2, 100)
            .await
            .unwrap(),
        0
    );
}

// ── Bestand nach dem Zurückspielen (LLH-1871, Change `n2ge2224-reste-nach-restore-abraeumen`) ──

async fn lokal(conn: &mut SqliteConnection, p: &SoftwarePasskey) -> i64 {
    let schluessel = p.oeffentlich();
    create_lokal(
        conn,
        &NeuerSchluessel {
            org_id: 1,
            benutzer_id: 1,
            benutzer_name: "admin",
            credential_id: &p.credential_id,
            schluessel: &schluessel,
            rp_id: RP,
            origin: ORIGIN,
            bezeichnung: "Stick",
        },
    )
    .await
    .unwrap()
}

#[tokio::test]
async fn bestand_nennt_nur_gueltige_lokale_schluessel() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let id_a = lokal(&mut conn, &a).await;
    drop(conn);
    // Ab jetzt wartet ein neuer lokaler Schlüssel auf Gegenzeichnung, und Fremde kommen dazu.
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::WirdGemeldet).await;
    let mut conn = pool.acquire().await.unwrap();
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let id_b = lokal(&mut conn, &b).await;
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let id_c = lokal(&mut conn, &c).await;
    sqlx::query("UPDATE unterschrift_schluessel SET zustand = 'gueltig' WHERE id = ?")
        .bind(id_c)
        .execute(&mut *conn)
        .await
        .unwrap();
    assert!(widerrufen(&mut conn, 1, id_c, JETZT).await.unwrap());
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let f = SoftwarePasskey::new("f", [4u8; 32]);
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(
            id_a + 100,
            &f,
            UnterschriftSchluesselZustand::Gueltig,
            1,
        )],
        true,
        JETZT,
    )
    .await
    .unwrap();
    assert_eq!(
        load_bestand(&mut conn, 1, Weiter::NurLokal).await.unwrap(),
        Some(vec![id_a])
    );
    assert!(id_b > id_a);
}

#[tokio::test]
async fn bestand_ueber_der_grenze_ist_keiner() {
    let pool = pool_mit_admin().await;
    let mut conn = pool.acquire().await.unwrap();
    for i in 0..=BESTAND_MAX {
        sqlx::query(
            "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
             credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, \
             stand) VALUES (1, 'lokal', 1, 'admin', ?, 'es256', 'AAAA', 'rp', 'o', 'x', 'fp', \
             'gueltig', ?)",
        )
        .bind(format!("cred{i}"))
        .bind(i as i64 + 1)
        .execute(&mut *conn)
        .await
        .unwrap();
    }
    assert_eq!(
        load_bestand(&mut conn, 1, Weiter::NurLokal).await.unwrap(),
        None
    );
}

#[tokio::test]
async fn fehlende_im_bestand_werden_widerrufen_abgelehnte_bleiben() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let d = SoftwarePasskey::new("d", [4u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    // b, c und d kommen gegengezeichnet nach und warten; c wird bestätigt, d zurückgewiesen.
    for (id, p) in [(11, &b), (12, &c), (13, &d)] {
        let neu = gegengezeichnet(
            lieferung(id, p, UnterschriftSchluesselZustand::Gueltig, id),
            &a,
            FREMDE_ORG,
        );
        assert!(accept_lieferungen(&mut conn, &ziel, &[neu], false, JETZT)
            .await
            .unwrap()
            .is_empty());
    }
    let lokale_id = |fremde: i64| {
        sqlx::query_scalar::<_, i64>(
            "SELECT id FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' AND fremde_id = ?",
        )
        .bind(fremde)
    };
    let id_c = lokale_id(12).fetch_one(&mut *conn).await.unwrap();
    let id_d = lokale_id(13).fetch_one(&mut *conn).await.unwrap();
    assert!(confirm(&mut conn, 1, id_c, 1, JETZT).await.unwrap());
    assert!(reject(&mut conn, 1, id_d, 1, JETZT).await.unwrap());
    let staende_vorher: Vec<i64> =
        sqlx::query_scalar("SELECT stand FROM unterschrift_schluessel ORDER BY id")
            .fetch_all(&mut *conn)
            .await
            .unwrap();

    // Der Hub führt nur noch a: b (wartend) und c (gültig) fallen, d bleibt abgelehnt.
    let weg = revoke_fehlende(&mut conn, ko, &[10], JETZT).await.unwrap();
    let mut namen: Vec<String> = weg.iter().map(|w| w.benutzer_name.clone()).collect();
    namen.sort();
    assert_eq!(namen, vec!["admin11", "admin12"]);
    assert_eq!(zustand_von(&mut conn, 10).await, "gueltig");
    assert_eq!(zustand_von(&mut conn, 11).await, "widerrufen");
    assert_eq!(zustand_von(&mut conn, 12).await, "widerrufen");
    assert_eq!(zustand_von(&mut conn, 13).await, "abgelehnt");
    let staende_nachher: Vec<i64> =
        sqlx::query_scalar("SELECT stand FROM unterschrift_schluessel ORDER BY id")
            .fetch_all(&mut *conn)
            .await
            .unwrap();
    assert_eq!(staende_vorher, staende_nachher, "der Stand bleibt");
    // Ein widerrufener kann nicht mehr bestätigt werden.
    let id_b = lokale_id(11).fetch_one(&mut *conn).await.unwrap();
    assert!(!confirm(&mut conn, 1, id_b, 1, JETZT).await.unwrap());

    // Eine leere Liste: Der Hub führt keinen gültigen Schlüssel mehr.
    let weg = revoke_fehlende(&mut conn, ko, &[], JETZT).await.unwrap();
    assert_eq!(weg.len(), 1);
    assert!(gueltige_fremde(&mut conn).await.is_empty());
    assert!(revoke_fehlende(&mut conn, ko, &[], JETZT)
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn bestand_einer_anderen_zuordnung_beruehrt_diese_nicht() {
    let pool = pool_mit_admin().await;
    let ko = kopplung_org(&pool, InstanzKopplungRichtung::MeldetSich).await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let ziel = Ziel {
        kopplung_org_id: ko,
        org_id: 1,
        fremde_org_kennung: FREMDE_ORG,
        vor_ort: false,
    };
    let mut conn = pool.acquire().await.unwrap();
    accept_lieferungen(
        &mut conn,
        &ziel,
        &[lieferung(10, &a, UnterschriftSchluesselZustand::Gueltig, 1)],
        true,
        JETZT,
    )
    .await
    .unwrap();
    assert!(revoke_fehlende(&mut conn, ko + 1, &[], JETZT)
        .await
        .unwrap()
        .is_empty());
    assert_eq!(zustand_von(&mut conn, 10).await, "gueltig");
}
