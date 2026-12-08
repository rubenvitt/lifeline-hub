//! ETB-Liste nach Ereigniszeit (LLH-2289): `?ordnung=zeit` mit Keyset-Cursor über das Paar
//! `(ereigniszeit, lfd_nr)`.
//!
//! Die tragende Zusicherung: seitenweise Blättern nach unten (`before_eintrag`) und nach oben
//! (`after_eintrag`) ergibt dieselbe Folge wie eine einzige große Seite — auch bei Gleichstand
//! der Sekunde über die Seitengrenze, sonst fielen Einträge still heraus oder doppelt an.

use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{anfrage, einsatz_anlegen, login_cookie, setup};

async fn erfassen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    typ: &str,
    inhalt: &str,
    zeit: &str,
) -> i64 {
    let body = format!(
        r#"{{"von":"ELW 1","an":"ELW 1","typ":"{typ}","inhalt":"{inhalt}","ereigniszeit":"{zeit}"}}"#
    );
    let (status, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "erfassen: {v:?}");
    v["id"].as_i64().unwrap()
}

async fn aufbau() -> (axum::Router, String, i64) {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    (app, admin, einsatz)
}

async fn liste(app: &axum::Router, cookie: &str, einsatz: i64, query: &str) -> (StatusCode, Value) {
    anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb{query}"),
        cookie,
        None,
    )
    .await
}

/// Liste mit 200 und den Einträgen als Vektor.
async fn liste_ok(app: &axum::Router, cookie: &str, einsatz: i64, query: &str) -> Vec<Value> {
    let (status, v) = liste(app, cookie, einsatz, query).await;
    assert_eq!(status, StatusCode::OK, "liste{query}: {v:?}");
    v.as_array().unwrap().clone()
}

fn ids(eintraege: &[Value]) -> Vec<i64> {
    eintraege
        .iter()
        .map(|e| e["id"].as_i64().unwrap())
        .collect()
}

fn inhalte(eintraege: &[Value]) -> Vec<String> {
    eintraege
        .iter()
        .map(|e| e["inhalt"].as_str().unwrap().to_string())
        .collect()
}

/// Sechs Einträge mit gemischten Zeiten, darunter ein Gleichstand (Nachtrag und Nachzügler).
async fn gemischte_zeiten(app: &axum::Router, admin: &str, einsatz: i64) {
    for (inhalt, zeit) in [
        ("a", "2030-01-01T10:00:00Z"),
        ("b", "2030-01-01T09:00:00Z"),
        ("c", "2030-01-01T10:00:00Z"),
        ("d", "2030-01-01T08:00:00Z"),
        ("e", "2030-01-01T10:00:00Z"),
        ("f", "2030-01-01T11:00:00Z"),
    ] {
        erfassen(app, admin, einsatz, "meldung", inhalt, zeit).await;
    }
}

#[tokio::test]
async fn zeit_ordnung_liefert_spaeteste_ereigniszeit_zuerst() {
    let (app, admin, einsatz) = aufbau().await;
    erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "eins",
        "2030-01-01T08:00:00Z",
    )
    .await;
    erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "zwei",
        "2030-01-01T09:00:00Z",
    )
    .await;
    // Nachtrag: spät erfasst, früh geschehen.
    erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "drei",
        "2030-01-01T07:30:00Z",
    )
    .await;

    let nach_zeit = liste_ok(&app, &admin, einsatz, "?typ=meldung&ordnung=zeit").await;
    assert_eq!(inhalte(&nach_zeit), ["zwei", "eins", "drei"]);
    let nach_nr = liste_ok(&app, &admin, einsatz, "?typ=meldung").await;
    assert_eq!(inhalte(&nach_nr), ["drei", "zwei", "eins"]);
}

#[tokio::test]
async fn zeit_ordnung_gleichstand_ueber_seitengrenze() {
    let (app, admin, einsatz) = aufbau().await;
    erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "davor",
        "2030-01-01T07:00:00Z",
    )
    .await;
    for inhalt in ["g1", "g2", "g3"] {
        erfassen(
            &app,
            &admin,
            einsatz,
            "meldung",
            inhalt,
            "2030-01-01T08:00:00Z",
        )
        .await;
    }
    let voll = liste_ok(&app, &admin, einsatz, "?typ=meldung&ordnung=zeit&limit=100").await;
    // Gleichstand: absteigende laufende Nummer.
    assert_eq!(inhalte(&voll), ["g3", "g2", "g1", "davor"]);

    let mut gesammelt: Vec<i64> = Vec::new();
    let mut cursor: Option<i64> = None;
    loop {
        let q = match cursor {
            Some(c) => format!("?typ=meldung&ordnung=zeit&limit=2&before_eintrag={c}"),
            None => "?typ=meldung&ordnung=zeit&limit=2".to_string(),
        };
        let seite = liste_ok(&app, &admin, einsatz, &q).await;
        if seite.is_empty() {
            break;
        }
        gesammelt.extend(ids(&seite));
        cursor = seite.last().unwrap()["id"].as_i64();
    }
    assert_eq!(gesammelt, ids(&voll), "keine Lücke, kein Doppelter");
}

#[tokio::test]
async fn zeit_ordnung_blaettert_lueckenlos_in_beide_richtungen() {
    let (app, admin, einsatz) = aufbau().await;
    gemischte_zeiten(&app, &admin, einsatz).await;
    let voll = liste_ok(&app, &admin, einsatz, "?ordnung=zeit&limit=100").await;
    let voll_ids = ids(&voll);

    // Nach unten, von der neuesten Seite.
    let mut unten: Vec<i64> = Vec::new();
    let mut cursor: Option<i64> = None;
    loop {
        let q = match cursor {
            Some(c) => format!("?ordnung=zeit&limit=2&before_eintrag={c}"),
            None => "?ordnung=zeit&limit=2".to_string(),
        };
        let seite = liste_ok(&app, &admin, einsatz, &q).await;
        if seite.is_empty() {
            break;
        }
        unten.extend(ids(&seite));
        cursor = seite.last().unwrap()["id"].as_i64();
    }
    assert_eq!(unten, voll_ids, "nach unten");

    // Nach oben, von der ältesten Seite: jede Seite kommt absteigend, die Seiten aufsteigend.
    let mut seiten_oben: Vec<Vec<i64>> = Vec::new();
    let mut cursor = *voll_ids.last().unwrap();
    loop {
        let seite = liste_ok(
            &app,
            &admin,
            einsatz,
            &format!("?ordnung=zeit&limit=2&after_eintrag={cursor}"),
        )
        .await;
        if seite.is_empty() {
            break;
        }
        // Die Seite direkt über dem Cursor endet (absteigend) mit dem Eintrag nächst dem Cursor.
        cursor = seite.first().unwrap()["id"].as_i64().unwrap();
        seiten_oben.push(ids(&seite));
    }
    seiten_oben.reverse();
    let oben: Vec<i64> = seiten_oben.into_iter().flatten().collect();
    assert_eq!(oben, &voll_ids[..voll_ids.len() - 1], "nach oben");
}

#[tokio::test]
async fn bis_und_ab_eintrag_schliessen_den_cursor_ein() {
    let (app, admin, einsatz) = aufbau().await;
    gemischte_zeiten(&app, &admin, einsatz).await;
    let voll = ids(&liste_ok(&app, &admin, einsatz, "?ordnung=zeit&limit=100").await);
    let k = voll[3];

    let bis = liste_ok(
        &app,
        &admin,
        einsatz,
        &format!("?ordnung=zeit&limit=100&bis_eintrag={k}"),
    )
    .await;
    assert_eq!(ids(&bis), &voll[3..], "bis_eintrag beginnt mit dem Cursor");

    let ab = liste_ok(
        &app,
        &admin,
        einsatz,
        &format!("?ordnung=zeit&limit=100&ab_eintrag={k}"),
    )
    .await;
    assert_eq!(ids(&ab), &voll[..=3], "ab_eintrag endet mit dem Cursor");
}

#[tokio::test]
async fn zeit_ordnung_mit_filtern() {
    let (app, admin, einsatz) = aufbau().await;
    gemischte_zeiten(&app, &admin, einsatz).await;
    erfassen(
        &app,
        &admin,
        einsatz,
        "anordnung",
        "x",
        "2030-01-01T09:30:00Z",
    )
    .await;

    for query in [
        "typ=meldung",
        "ohne_system=true",
        "von=2030-01-01T09:00:00Z&bis=2030-01-01T10:00:00Z",
        "von=2030-01-01T09:00:00Z&bis=2030-01-01T10:00:00Z&ohne_system=true&typ=meldung",
    ] {
        let mut ohne = ids(&liste_ok(&app, &admin, einsatz, &format!("?{query}&limit=100")).await);
        let mut mit = ids(&liste_ok(
            &app,
            &admin,
            einsatz,
            &format!("?{query}&limit=100&ordnung=zeit"),
        )
        .await);
        assert!(!ohne.is_empty(), "{query}: Menge nicht leer");
        ohne.sort();
        mit.sort();
        assert_eq!(mit, ohne, "{query}: dieselbe Menge");
    }
}

#[tokio::test]
async fn ordnung_aendert_zaehler_nicht() {
    let (app, admin, einsatz) = aufbau().await;
    gemischte_zeiten(&app, &admin, einsatz).await;
    for pfad in ["count", "counts"] {
        let (s1, ohne) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/etb/{pfad}"),
            &admin,
            None,
        )
        .await;
        let (s2, mit) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/etb/{pfad}?ordnung=zeit"),
            &admin,
            None,
        )
        .await;
        assert_eq!((s1, s2), (StatusCode::OK, StatusCode::OK), "{pfad}");
        assert_eq!(mit, ohne, "{pfad}");
    }
}

#[tokio::test]
async fn unbekannte_ordnung_ist_400() {
    let (app, admin, einsatz) = aufbau().await;
    let (status, _) = liste(&app, &admin, einsatz, "?ordnung=typ").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn unbekannte_ordnung_ist_400_auch_vor_einer_unpassenden_kombination() {
    // Erst das Feld (400), dann die Kombination (422; `src/AGENTS.md`, Statuscode-Konvention).
    let (app, admin, einsatz) = aufbau().await;
    let (status, v) = liste(
        &app,
        &admin,
        einsatz,
        "?typ=system&ohne_system=true&ordnung=xyz",
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{v:?}");
}

#[tokio::test]
async fn cursor_kombinationen_sind_422() {
    let (app, admin, einsatz) = aufbau().await;
    let id = erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "a",
        "2030-01-01T08:00:00Z",
    )
    .await;
    for query in [
        "?ordnung=zeit&before_lfd_nr=3".to_string(),
        format!("?before_eintrag={id}"),
        format!("?ordnung=zeit&before_eintrag={id}&after_eintrag={id}"),
        format!("?ordnung=zeit&bis_eintrag={id}&ab_eintrag={id}"),
    ] {
        let (status, v) = liste(&app, &admin, einsatz, &query).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{query}: {v:?}");
    }
}

#[tokio::test]
async fn zeit_cursor_aus_fremdem_einsatz_ist_422() {
    let (app, admin, einsatz) = aufbau().await;
    let fremder = einsatz_anlegen(&app, &admin).await;
    let fremd_id = erfassen(
        &app,
        &admin,
        fremder,
        "meldung",
        "b",
        "2030-01-01T08:00:00Z",
    )
    .await;
    for cursor in [fremd_id, 999_999] {
        let (status, v) = liste(
            &app,
            &admin,
            einsatz,
            &format!("?ordnung=zeit&before_eintrag={cursor}"),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{cursor}: {v:?}");
    }
}

/// Blättert nach unten (`before_eintrag`) bis zur leeren Seite und sammelt die Kennungen.
async fn alle_nach_unten(app: &axum::Router, cookie: &str, einsatz: i64, query: &str) -> Vec<i64> {
    let mut gesammelt: Vec<i64> = Vec::new();
    let mut cursor: Option<i64> = None;
    loop {
        let q = match cursor {
            Some(c) => format!("?{query}&limit=2&before_eintrag={c}"),
            None => format!("?{query}&limit=2"),
        };
        let seite = liste_ok(app, cookie, einsatz, &q).await;
        if seite.is_empty() {
            break;
        }
        gesammelt.extend(ids(&seite));
        cursor = seite.last().unwrap()["id"].as_i64();
    }
    gesammelt
}

#[tokio::test]
async fn zeit_cursor_unter_ohne_system_ueberspringt_benachbarte_systemeintraege() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    gemischte_zeiten(&app, &admin, einsatz).await;
    // Systemeinträge entstehen mit der Uhrzeit der Erfassung; hier rücken sie auf dieselben
    // Sekunden wie die Meldungen, damit sie im Paar (zeit, nr) direkt neben ihnen liegen.
    common::einheit_bilden(&app, &admin, einsatz, "Trupp 1").await;
    common::einheit_bilden(&app, &admin, einsatz, "Trupp 2").await;
    let system = common::system_etb_ids(&app, &admin, einsatz).await;
    assert!(system.len() >= 2, "Systemeinträge vorhanden: {system:?}");
    for (id, zeit) in system.iter().zip(
        ["2030-01-01 10:00:00", "2030-01-01 09:00:00"]
            .iter()
            .cycle(),
    ) {
        sqlx::query("UPDATE etb_eintrag SET ereigniszeit = ? WHERE id = ?")
            .bind(zeit)
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
    }

    let voll = ids(&liste_ok(
        &app,
        &admin,
        einsatz,
        "?ohne_system=true&ordnung=zeit&limit=100",
    )
    .await);
    assert!(
        voll.iter().all(|id| !system.contains(id)),
        "ohne Systemeinträge"
    );
    assert_eq!(
        alle_nach_unten(&app, &admin, einsatz, "ohne_system=true&ordnung=zeit").await,
        voll,
        "nach unten: keine Lücke, kein Doppelter, kein Systemeintrag"
    );

    // Ein Systemeintrag als Cursor (ein Sprung auf ihn) ordnet sich ein, ohne selbst zu kommen.
    let ungefiltert = ids(&liste_ok(&app, &admin, einsatz, "?ordnung=zeit&limit=100").await);
    let s = system[0];
    let stelle = ungefiltert.iter().position(|id| *id == s).unwrap();
    let darunter: Vec<i64> = ungefiltert[stelle + 1..]
        .iter()
        .copied()
        .filter(|id| !system.contains(id))
        .collect();
    let darueber: Vec<i64> = ungefiltert[..stelle]
        .iter()
        .copied()
        .filter(|id| !system.contains(id))
        .collect();
    let seite = ids(&liste_ok(
        &app,
        &admin,
        einsatz,
        &format!("?ohne_system=true&ordnung=zeit&limit=100&before_eintrag={s}"),
    )
    .await);
    assert_eq!(seite, darunter, "before_eintrag auf einen Systemeintrag");
    let seite = ids(&liste_ok(
        &app,
        &admin,
        einsatz,
        &format!("?ohne_system=true&ordnung=zeit&limit=100&bis_eintrag={s}"),
    )
    .await);
    assert_eq!(
        seite, darunter,
        "bis_eintrag: das Ziel fehlt, der Rest stimmt"
    );
    let seite = ids(&liste_ok(
        &app,
        &admin,
        einsatz,
        &format!("?ohne_system=true&ordnung=zeit&limit=100&after_eintrag={s}"),
    )
    .await);
    assert_eq!(seite, darueber, "after_eintrag auf einen Systemeintrag");
}

#[tokio::test]
async fn volltext_mit_zeit_ordnung() {
    let (app, admin, einsatz) = aufbau().await;
    for (inhalt, zeit) in [
        ("Pumpe eins", "2030-01-01T09:00:00Z"),
        ("Sandsack", "2030-01-01T09:30:00Z"),
        ("Pumpe zwei", "2030-01-01T10:00:00Z"),
        // Nachtrag: zuletzt erfasst, am frühesten geschehen.
        ("Pumpe nachgetragen", "2030-01-01T08:00:00Z"),
        ("Pumpe drei", "2030-01-01T10:00:00Z"),
    ] {
        erfassen(&app, &admin, einsatz, "meldung", inhalt, zeit).await;
    }
    let voll = liste_ok(&app, &admin, einsatz, "?q=Pumpe&ordnung=zeit&limit=100").await;
    assert_eq!(
        inhalte(&voll),
        [
            "Pumpe drei",
            "Pumpe zwei",
            "Pumpe eins",
            "Pumpe nachgetragen"
        ]
    );
    assert_eq!(
        alle_nach_unten(&app, &admin, einsatz, "q=Pumpe&ordnung=zeit").await,
        ids(&voll),
        "Volltext blättert lückenlos"
    );
}

#[tokio::test]
async fn zeit_cursor_aus_fremder_organisation_ist_422() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    erfassen(
        &app,
        &admin,
        einsatz,
        "meldung",
        "eigen",
        "2030-01-01T08:00:00Z",
    )
    .await;
    common::fremde_org_anlegen(&pool, "Fremde Org", "fremd", "fremdpw12", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw12").await;
    let fremder_einsatz = einsatz_anlegen(&app, &fremd).await;
    let fremd_id = erfassen(
        &app,
        &fremd,
        fremder_einsatz,
        "meldung",
        "fremd",
        "2030-01-01T08:00:00Z",
    )
    .await;
    for cursor in [
        "before_eintrag",
        "bis_eintrag",
        "after_eintrag",
        "ab_eintrag",
    ] {
        let (status, v) = liste(
            &app,
            &admin,
            einsatz,
            &format!("?ordnung=zeit&{cursor}={fremd_id}"),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{cursor}: {v:?}");
    }
}

/// Die Schritte von `EXPLAIN QUERY PLAN` (Spalte `detail`); `sql` beginnt damit.
async fn plan(pool: &sqlx::SqlitePool, sql: &'static str) -> Vec<String> {
    use sqlx::Row;
    sqlx::query(sql)
        .fetch_all(pool)
        .await
        .unwrap()
        .iter()
        .map(|r| r.get::<String, _>("detail"))
        .collect()
}

#[tokio::test]
async fn ein_index_traegt_zeit_ordnung_und_zeitraumfilter() {
    // Migration 0434: `(einsatz_id, ereigniszeit, lfd_nr)` ersetzt `(einsatz_id, ereigniszeit)`
    // aus 0004; jede Abfrage auf `ereigniszeit` nimmt den neuen als Präfix.
    let (_app, pool) = common::setup_mit_pool().await;
    let indizes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'etb_eintrag'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(
        indizes
            .iter()
            .any(|n| n == "idx_etb_einsatz_ereigniszeit_lfd"),
        "{indizes:?}"
    );
    assert!(
        !indizes.iter().any(|n| n == "idx_etb_einsatz_ereigniszeit"),
        "der alte Index ist ein Präfix des neuen: {indizes:?}"
    );
    for (was, sql, ohne_sortierung) in [
        (
            "Seite nach Zeit",
            "EXPLAIN QUERY PLAN SELECT e.id FROM etb_eintrag e WHERE e.einsatz_id = 1 \
             AND (e.ereigniszeit, e.lfd_nr) < ('2030-01-01 10:00:00', 5) \
             ORDER BY e.ereigniszeit DESC, e.lfd_nr DESC LIMIT 100",
            true,
        ),
        (
            "Zeitraum nach Nr.",
            "EXPLAIN QUERY PLAN SELECT e.id FROM etb_eintrag e WHERE e.einsatz_id = 1 \
             AND e.ereigniszeit >= '2030-01-01 08:00:00' \
             AND e.ereigniszeit <= '2030-01-01 10:00:00' ORDER BY e.lfd_nr DESC LIMIT 100",
            false,
        ),
        (
            "Zeitraum zählen",
            "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM etb_eintrag e WHERE e.einsatz_id = 1 \
             AND e.ereigniszeit >= '2030-01-01 08:00:00' \
             AND e.ereigniszeit <= '2030-01-01 10:00:00'",
            true,
        ),
    ] {
        let schritte = plan(&pool, sql).await;
        assert!(
            schritte
                .iter()
                .any(|s| s.contains("INDEX idx_etb_einsatz_ereigniszeit_lfd (einsatz_id=? AND")),
            "{was}: {schritte:?}"
        );
        if ohne_sortierung {
            assert!(
                !schritte.iter().any(|s| s.contains("TEMP B-TREE")),
                "{was}: {schritte:?}"
            );
        }
    }
}
