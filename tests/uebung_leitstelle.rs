//! Gespielte Leitstelle (LLH-2721, ADR-0205): Sie bearbeitet die Nachforderungen der Übenden
//! nach ihrem Modell (zusagen, ablehnen, unterwegs, eingetroffen) unter einer internen
//! Gerätekopplung der Ansicht `leitstelle`, die nur den Stand einer Nachforderung ändern darf.

use axum::http::{Method, StatusCode};
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{anfrage, anfrage_json, login_cookie, setup_mit_pool_und_live};
use lifeline_hub::uebung::drehbuch::Rollenart;
use lifeline_hub::uebung::spieler::modell::{
    Ablaufmodell, Ergebnis, Handlung, Modelle, Schritt, Standardmodelle, Stelle,
};
use lifeline_hub::uebung::spieler::zufall::Zufall;
use lifeline_hub::uebung::spieler::{takt_mit, TaktBericht};

/// Takt-Zeit nach der Anforderung: das erwartete Eintreffen der Zusage rechnet ab ihr und darf
/// nicht vor der Anforderung (Serverzeit) liegen.
fn bei(ms: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2099, 6, 1, 12, 0, 0).unwrap() + Duration::milliseconds(ms)
}

/// Feste Zeiten, damit die Abfolge ohne Zufall prüfbar ist.
fn feste_zeiten() -> Value {
    json!({ "bearbeitung_s": [60, 60], "ausruecken_s": [30, 30], "fahrzeit_s": [300, 300] })
}

/// Übungseinsatz mit gespielter Leitstelle (Rolle 1), die Übung läuft seit T+0. Liefert
/// (Einsatz, Übung).
async fn laufende_uebung(
    app: &axum::Router,
    pool: &SqlitePool,
    cookie: &str,
    titel: &str,
    modell: Value,
) -> (i64, i64) {
    let drehbuch = json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": 4711,
        "injects": [],
        "cast": [{ "role": "Leitstelle", "kind": "leitstelle", "model": modell }]
    });
    let (s, v) = anfrage(
        app,
        "POST",
        "/api/exercise-scripts",
        cookie,
        Some(&drehbuch.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let script = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        cookie,
        Some(&json!({"bezeichnung": "ÜBUNG – Sanitätsdienst Stadtfest", "einsatzart": "uebung"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einsatz = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        cookie,
        Some(&json!({ "script_id": script, "cast": [] })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise/start"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let uebung: i64 = sqlx::query_scalar(
        "UPDATE uebung SET laeuft_seit = '2099-06-01 12:00:00.000', uebungszeit_ms = 0 \
         WHERE einsatz_id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    (einsatz, uebung)
}

/// Die Übenden fordern an; liefert die Kennung der Nachforderung.
async fn fordere_an(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    art: &str,
    anzahl: i64,
    adressat: &str,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        cookie,
        Some(&json!({ "art": art, "anzahl": anzahl, "adressat_kategorie": adressat })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn nachforderung(app: &axum::Router, cookie: &str, einsatz: i64, id: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v.as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == id)
        .cloned()
        .unwrap_or_else(|| panic!("Nachforderung {id} fehlt: {v}"))
}

async fn takte(
    app: &axum::Router,
    pool: &SqlitePool,
    uebung: i64,
    zeiten: &[i64],
    modelle: &dyn Modelle,
) -> Vec<TaktBericht> {
    let mut berichte = Vec::new();
    for &ms in zeiten {
        berichte.push(takt_mit(pool, app, uebung, bei(ms), modelle).await.unwrap());
    }
    berichte
}

/// Was die Leitstelle getan hat: (Übungszeit, Anlass, Status).
fn ablauf(berichte: &[TaktBericht]) -> Vec<(i64, String, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .filter(|a| a.handlung.anlass != "nachforderungen_lesen")
        .map(|a| (a.uebungszeit_ms, a.handlung.anlass.clone(), a.status))
        .collect()
}

/// Abnahme: Eine Nachforderung an die Leitstelle wird zugesagt, geht auf unterwegs und trifft
/// nach der Fahrzeit ein; die Schritte stehen mit Marke im ETB, die Lage der Rolle zählt mit.
#[tokio::test]
async fn sagt_zu_schickt_los_und_laesst_eintreffen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let mut modell = feste_zeiten();
    modell["adressaten"] = json!(["leitstelle"]);
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, "Leitstelle fest", modell).await;
    let n = fordere_an(&app, &admin, einsatz, "RTW", 2, "leitstelle").await;
    let fremd = fordere_an(&app, &admin, einsatz, "Polizei", 1, "andere_bos").await;

    let b = takte(&app, &pool, uebung, &[50_000], &Standardmodelle).await;
    assert!(
        ablauf(&b).is_empty(),
        "noch in Bearbeitung: {:?}",
        ablauf(&b)
    );
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["cast"][0]["state"], "1 angefordert", "{v}");

    let b = takte(&app, &pool, uebung, &[600_000], &Standardmodelle).await;
    let schritte = ablauf(&b);
    let anlaesse: Vec<&str> = schritte.iter().map(|(_, a, _)| a.as_str()).collect();
    assert_eq!(
        anlaesse,
        [
            "nachforderung_zugesagt",
            "nachforderung_unterwegs",
            "nachforderung_eingetroffen"
        ],
        "{schritte:?}"
    );
    assert!(schritte.iter().all(|(_, _, s)| *s == 200), "{schritte:?}");
    // Gelesen bei T+0, geplant im Schritt danach: zugesagt nach 60 s Bearbeitung, unterwegs 30 s
    // nach dem nächsten Schritt, eingetroffen 300 s Fahrzeit nach dem übernächsten.
    let zeiten: Vec<i64> = schritte.iter().map(|(ms, _, _)| *ms).collect();
    assert_eq!(zeiten, [70_000, 110_000, 420_000]);

    let v = nachforderung(&app, &admin, einsatz, n).await;
    assert_eq!(v["status"], "eingetroffen", "{v}");
    assert_eq!(
        v["zusage_rufnamen"],
        json!(["Muster RTW 1", "Muster RTW 2"]),
        "{v}"
    );
    let v = nachforderung(&app, &admin, einsatz, fremd).await;
    assert_eq!(
        v["status"], "angefordert",
        "andere Adressaten bleiben liegen: {v}"
    );

    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let text = etb.to_string();
    assert!(text.contains("\"played_by\":\"Leitstelle\""), "{text}");

    // Nichts davon taucht als Gerät auf, und die Maske legt keine Leitstelle an.
    let (_, geraete) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert!(!geraete.to_string().contains("\"leitstelle\""), "{geraete}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        Some(&json!({ "ansicht": "leitstelle", "bezeichnung": "Leitstelle" })),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Ablehnquote 1: Die Leitstelle lehnt mit Grund ab und rührt die Nachforderung danach nicht
/// mehr an.
#[tokio::test]
async fn ablehnquote_lehnt_mit_grund_ab() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let mut modell = feste_zeiten();
    modell["ablehnen"] = json!(1);
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, "Leitstelle lehnt", modell).await;
    let n = fordere_an(&app, &admin, einsatz, "RTW", 1, "leitstelle").await;

    let b = takte(&app, &pool, uebung, &[600_000, 1_200_000], &Standardmodelle).await;
    let schritte = ablauf(&b);
    assert_eq!(schritte.len(), 1, "{schritte:?}");
    assert_eq!(schritte[0].1, "nachforderung_abgelehnt");
    let v = nachforderung(&app, &admin, einsatz, n).await;
    assert_eq!(v["status"], "abgelehnt", "{v}");
    let grund = v.to_string();
    assert!(
        grund.contains("Leitstelle: Anforderung derzeit nicht möglich"),
        "{v}"
    );
}

/// Besetzt (ein Mensch spielt die Leitstelle) tut das Modell nichts; im Realeinsatz auch nicht.
#[tokio::test]
async fn besetzt_und_realeinsatz_bearbeiten_nichts() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) =
        laufende_uebung(&app, &pool, &admin, "Leitstelle besetzt", feste_zeiten()).await;
    let n = fordere_an(&app, &admin, einsatz, "RTW", 1, "leitstelle").await;
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/exercise/cast/1/played"),
        &admin,
        Some(&json!({"played": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let b = takte(&app, &pool, uebung, &[600_000], &Standardmodelle).await;
    assert!(b[0].handlungen.is_empty(), "{:?}", b[0].handlungen);
    assert_eq!(
        nachforderung(&app, &admin, einsatz, n).await["status"],
        "angefordert"
    );

    let (einsatz, uebung) =
        laufende_uebung(&app, &pool, &admin, "Leitstelle real", feste_zeiten()).await;
    let n = fordere_an(&app, &admin, einsatz, "RTW", 1, "leitstelle").await;
    sqlx::query("UPDATE einsatz SET einsatzart = 'realeinsatz' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let b = takte(&app, &pool, uebung, &[600_000], &Standardmodelle).await;
    assert!(b[0].handlungen.is_empty());
    assert_eq!(
        nachforderung(&app, &admin, einsatz, n).await["status"],
        "angefordert"
    );
}

/// Probe für die Rechte: Die Leitstelle versucht, was ihre Ansicht nicht darf.
struct Uebergriff;

impl Ablaufmodell for Uebergriff {
    fn schritt(&self, stelle: &Stelle, _: &mut Value, _: &mut Zufall, s: Schritt) -> Vec<Handlung> {
        if s.nr != 0 {
            return Vec::new();
        }
        let e = stelle.einsatz_id;
        vec![
            Handlung::senden(
                Method::POST,
                format!("/api/incidents/{e}/reports"),
                json!({ "absender": "Leitstelle", "meldeweg": "funk", "inhalt": "x",
                        "meldungsart": "lagemeldung", "ereigniszeit": s.jetzt }),
                "lagemeldung",
            ),
            // Erfassen darf sie (Antworten auf Rückfragen, LLH-2722).
            Handlung::senden(
                Method::POST,
                format!("/api/incidents/{e}/reports"),
                json!({ "absender": "Leitstelle", "meldeweg": "funk", "inhalt": "x",
                        "richtung": "extern", "ereigniszeit": s.jetzt }),
                "meldung",
            ),
            Handlung::get(format!("/api/incidents/{e}/persons"), "personen"),
            Handlung::senden(
                Method::POST,
                format!("/api/incidents/{e}/resource-requests"),
                json!({ "art": "RTW", "adressat_kategorie": "leitstelle" }),
                "anfordern",
            ),
        ]
    }

    fn antwort(&self, _: &Stelle, _: &mut Value, _: &Handlung, _: &Ergebnis) {}

    fn lage(&self, _: &Stelle, _: &Value) -> Option<String> {
        None
    }
}

struct MitUebergriff;

impl Modelle for MitUebergriff {
    fn fuer(&self, art: Rollenart) -> Option<&dyn Ablaufmodell> {
        (art == Rollenart::Leitstelle).then_some(&Uebergriff as &dyn Ablaufmodell)
    }
}

/// Die Ansicht `leitstelle` darf nur den Stand einer Nachforderung ändern und Meldungen erfassen
/// (LLH-2722): keine Lagemeldung, keine Personen, keine neue Nachforderung.
#[tokio::test]
async fn leitstelle_darf_nur_den_stand_der_nachforderung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, uebung) =
        laufende_uebung(&app, &pool, &admin, "Leitstelle Rechte", feste_zeiten()).await;
    let b = takte(&app, &pool, uebung, &[0], &MitUebergriff).await;
    let status: Vec<(&str, u16)> = b[0]
        .handlungen
        .iter()
        .map(|a| (a.handlung.anlass.as_str(), a.status))
        .collect();
    assert_eq!(
        status,
        [
            ("lagemeldung", 403),
            ("meldung", 201),
            ("personen", 403),
            ("anfordern", 403)
        ],
        "{status:?}"
    );
}
