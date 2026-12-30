//! Webhooks aus der Outbox (LLH-1656, Spec `webhook-zustellung`): Tabellen, Lesen der nächsten
//! fälligen Zeile und der Lauf, gegen die Funktionen aus `public_api::webhook` mit einem
//! aufzeichnenden Zusteller und gesteuerter Zeit.
//!
//! Die Ereignisse entstehen wie im Betrieb über die Trigger an Freigabe und Einsatzkopf. Direkt
//! in die Outbox schreibt hier niemand.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Duration, Utc};
use lifeline_hub::instanz::identitaet::{self, parse_oeffentlich, Identitaet};
use lifeline_hub::instanz::signatur::{verify_webhook, Pruefschluessel, SignaturError};
use lifeline_hub::public_api::events::{self, EventType, Naechstes};
use lifeline_hub::public_api::scope::Scope;
use lifeline_hub::public_api::webhook::lauf::{durchgang, start, testereignis};
use lifeline_hub::public_api::webhook::repo::{self, Eingabe, Webhook};
use lifeline_hub::public_api::webhook::ziel::{Ergebnis, Zusteller, Zustellung};
use lifeline_hub::public_api::webhook::{WebhookFehler, VERLAUF_MAX};
use lifeline_hub::public_api::{freigabe, zugang};
use sqlx::SqlitePool;

const ALLE_LESE_SCOPES: &[Scope] = &[Scope::EventsRead, Scope::EinsaetzeRead, Scope::LageRead];

struct Org {
    pool: SqlitePool,
    id: i64,
    leitung: i64,
}

async fn org() -> Org {
    let pool = lifeline_hub::db::test_pool().await;
    let id: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Test-Orga') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    let leitung: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (?, 'Leitung', 'leitung', 'x') RETURNING id",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    Org { pool, id, leitung }
}

/// Ein aktiver Zugang (Schlüssel gebunden) mit den Scopes.
async fn zugang_mit(o: &Org, name: &str, scopes: &[Scope]) -> String {
    let id = zugang::anlegen(
        &mut *o.pool.acquire().await.unwrap(),
        o.id,
        name,
        scopes,
        None,
        None,
        &lifeline_hub::zeit::jetzt(),
    )
    .await
    .unwrap();
    sqlx::query("UPDATE maschinenzugang SET zustand = 'aktiv' WHERE id = ?")
        .bind(&id)
        .execute(&o.pool)
        .await
        .unwrap();
    id
}

async fn webhook_anlegen(o: &Org, zugang_id: &str, arten: &[EventType]) -> Webhook {
    let mut conn = o.pool.acquire().await.unwrap();
    repo::create(
        &mut conn,
        zugang_id,
        &Eingabe {
            url: "https://empfaenger.example/hook".into(),
            arten: arten.to_vec(),
            lan_erlaubt: false,
            zertifikat_pin: None,
        },
        &lifeline_hub::zeit::jetzt(),
    )
    .await
    .unwrap()
}

async fn webhook(o: &Org, zugang_id: &str) -> Webhook {
    let mut conn = o.pool.acquire().await.unwrap();
    repo::load_by_zugang(&mut conn, zugang_id)
        .await
        .unwrap()
        .unwrap()
}

/// Laufender Einsatz, für den Zugang freigegeben: schreibt `einsatz.created` und `lage.changed`.
async fn einsatz_freigeben(o: &Org, zugang_id: &str) -> i64 {
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Hochwasser') RETURNING id",
    )
    .bind(o.id)
    .fetch_one(&o.pool)
    .await
    .unwrap();
    freigabe::freigeben_tx(
        &mut *o.pool.acquire().await.unwrap(),
        zugang_id,
        einsatz,
        o.leitung,
    )
    .await
    .unwrap();
    einsatz
}

/// Ändert die Bezeichnung: schreibt `einsatz.updated` (und ersetzt `lage.changed`).
async fn kopf_aendern(o: &Org, einsatz: i64, n: usize) {
    sqlx::query("UPDATE einsatz SET bezeichnung = ? WHERE id = ?")
        .bind(format!("Hochwasser {n}"))
        .bind(einsatz)
        .execute(&o.pool)
        .await
        .unwrap();
}

/// Zeichnet jede Zustellung auf und antwortet je nach Schalter mit 204 oder einem Netzfehler.
#[derive(Default)]
struct Aufzeichner {
    erreichbar: AtomicBool,
    gesendet: Mutex<Vec<(Zustellung, bool)>>,
    /// Feste Antworten, die vor dem Schalter gelten (für einzelne Status).
    vorgaben: Mutex<VecDeque<Ergebnis>>,
}

impl Aufzeichner {
    fn neu(erreichbar: bool) -> Arc<Self> {
        let a = Self::default();
        a.erreichbar.store(erreichbar, Ordering::SeqCst);
        Arc::new(a)
    }
    fn erfolgreiche_ids(&self) -> Vec<i64> {
        self.gesendet
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, ok)| *ok)
            .filter_map(|(z, _)| z.ereignis_id)
            .collect()
    }
    fn anzahl(&self) -> usize {
        self.gesendet.lock().unwrap().len()
    }
}

impl Zusteller for Aufzeichner {
    async fn senden(&self, z: Zustellung) -> Ergebnis {
        let ergebnis = self
            .vorgaben
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or_else(|| {
                if self.erreichbar.load(Ordering::SeqCst) {
                    Ergebnis {
                        status: Some(204),
                        fehler: None,
                        dauer_ms: 3,
                    }
                } else {
                    Ergebnis {
                        status: None,
                        fehler: Some(WebhookFehler::Verbindung),
                        dauer_ms: 5000,
                    }
                }
            });
        self.gesendet
            .lock()
            .unwrap()
            .push((z, ergebnis.is_erfolg()));
        ergebnis
    }
}

/// Spielt Durchgänge im Abstand `schritt` von `von` bis einschließlich `bis`.
async fn durchgaenge(
    pool: &SqlitePool,
    z: &Arc<Aufzeichner>,
    von: DateTime<Utc>,
    bis: DateTime<Utc>,
    schritt: Duration,
) {
    let mut t = von;
    while t <= bis {
        durchgang(pool, z, t).await.unwrap();
        t += schritt;
    }
}

// ---------------------------------------------------------------- 1.1 Tabellen

#[tokio::test]
async fn ein_webhook_je_zugang_und_er_geht_mit_dem_zugang() {
    let o = org().await;
    let z = zugang_mit(&o, "Einsatzbuch", ALLE_LESE_SCOPES).await;
    webhook_anlegen(&o, &z, &[EventType::EinsatzCreated]).await;

    let zweiter = repo::create(
        &mut *o.pool.acquire().await.unwrap(),
        &z,
        &Eingabe {
            url: "https://anderer.example/".into(),
            arten: vec![EventType::EinsatzClosed],
            lan_erlaubt: false,
            zertifikat_pin: None,
        },
        &lifeline_hub::zeit::jetzt(),
    )
    .await;
    assert!(matches!(
        zweiter,
        Err(lifeline_hub::error::AppError::Conflict(_))
    ));
    // Auch an der Datenbank vorbei hält der UNIQUE-Index.
    let direkt = sqlx::query(
        "INSERT INTO maschine_webhook (id, zugang_id, url, arten, cursor) \
         VALUES ('x', ?, 'https://a.example/', '[]', 0)",
    )
    .bind(&z)
    .execute(&o.pool)
    .await;
    assert!(direkt.is_err());

    sqlx::query("DELETE FROM maschinenzugang WHERE id = ?")
        .bind(&z)
        .execute(&o.pool)
        .await
        .unwrap();
    let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM maschine_webhook")
        .fetch_one(&o.pool)
        .await
        .unwrap();
    assert_eq!(rest, 0);
}

#[tokio::test]
async fn neuer_webhook_beginnt_beim_hoechststand() {
    let o = org().await;
    let z = zugang_mit(&o, "Einsatzbuch", ALLE_LESE_SCOPES).await;
    einsatz_freigeben(&o, &z).await;
    let w = webhook_anlegen(&o, &z, &EventType::ALLE).await;
    assert_eq!(w.cursor, events::hoechststand(&o.pool).await.unwrap());
    assert!(w.cursor > 0);
}

// ---------------------------------------------------------------- 4.1 Lesen

#[tokio::test]
async fn naechstes_liest_nur_eigene_und_gewaehlte_zeilen() {
    let o = org().await;
    let a = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    let b = zugang_mit(&o, "B", ALLE_LESE_SCOPES).await;
    let ea = einsatz_freigeben(&o, &a).await;
    einsatz_freigeben(&o, &b).await;

    // A: zuerst `einsatz.created`.
    let Naechstes::Ereignis(erstes) = events::naechstes(&o.pool, &a, &EventType::ALLE, 0, None)
        .await
        .unwrap()
    else {
        panic!("Ereignis erwartet");
    };
    assert_eq!(erstes.event_type, EventType::EinsatzCreated);
    assert_eq!(erstes.einsatz_id, ea);

    // Nur `einsatz.closed` gewählt: nichts fällig, und die eigenen Zeilen sind übersprungen.
    let eigene_hoechste: i64 =
        sqlx::query_scalar("SELECT MAX(id) FROM maschine_ereignis WHERE zugang_id = ?")
            .bind(&a)
            .fetch_one(&o.pool)
            .await
            .unwrap();
    assert_eq!(
        events::naechstes(&o.pool, &a, &[EventType::EinsatzClosed], 0, None)
            .await
            .unwrap(),
        Naechstes::Leer {
            uebersprungen_bis: Some(eigene_hoechste)
        }
    );

    // Nach allen Zeilen von A: nichts, auch wenn B noch Zeilen hat.
    let hoechste_a: i64 =
        sqlx::query_scalar("SELECT MAX(id) FROM maschine_ereignis WHERE zugang_id = ?")
            .bind(&a)
            .fetch_one(&o.pool)
            .await
            .unwrap();
    assert_eq!(
        events::naechstes(&o.pool, &a, &EventType::ALLE, hoechste_a, None)
            .await
            .unwrap(),
        Naechstes::Leer {
            uebersprungen_bis: None
        }
    );
}

#[tokio::test]
async fn ersetztes_lage_changed_kommt_mit_neuer_nummer() {
    let o = org().await;
    let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    let e = einsatz_freigeben(&o, &z).await;
    let Naechstes::Ereignis(alt) =
        events::naechstes(&o.pool, &z, &[EventType::LageChanged], 0, None)
            .await
            .unwrap()
    else {
        panic!("lage.changed erwartet");
    };
    kopf_aendern(&o, e, 1).await;
    let Naechstes::Ereignis(neu) =
        events::naechstes(&o.pool, &z, &[EventType::LageChanged], 0, None)
            .await
            .unwrap()
    else {
        panic!("lage.changed erwartet");
    };
    assert!(neu.id > alt.id);
}

#[tokio::test]
async fn verlust_nur_wenn_das_wartende_ereignis_geloescht_ist() {
    let o = org().await;
    let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    einsatz_freigeben(&o, &z).await;
    let (_, purged_vorher) = {
        let mut c = o.pool.acquire().await.unwrap();
        events::load_stand(&mut c).await.unwrap()
    };
    assert_eq!(purged_vorher, 0);

    // Alles löschen (Zeitpunkt weit in der Zukunft).
    events::purge(&o.pool, "2099-01-01 00:00:00").await.unwrap();
    let head = events::hoechststand(&o.pool).await.unwrap();

    // Ohne wartendes Ereignis ist ein Cursor unter der Löschgrenze kein Verlust.
    assert_eq!(
        events::naechstes(&o.pool, &z, &EventType::ALLE, 0, None)
            .await
            .unwrap(),
        Naechstes::Leer {
            uebersprungen_bis: None
        }
    );
    // Wartete Ereignis 1, ist es verloren.
    assert_eq!(
        events::naechstes(&o.pool, &z, &EventType::ALLE, 0, Some(1))
            .await
            .unwrap(),
        Naechstes::Verloren { head }
    );
}

// ---------------------------------------------------------------- 4.3 Lauf

/// Drei Ereignisse an einem Zugang, dessen Webhook vorher angelegt wurde.
async fn drei_ereignisse(o: &Org) -> (String, Webhook) {
    let z = zugang_mit(o, "Einsatzbuch", ALLE_LESE_SCOPES).await;
    let w = webhook_anlegen(o, &z, &EventType::ALLE).await;
    let e = einsatz_freigeben(o, &z).await; // created, lage.changed
    kopf_aendern(o, e, 1).await; // updated, lage.changed ersetzt
    (z, w)
}

#[tokio::test]
async fn stellt_der_reihe_nach_zu_signiert_und_wie_im_abruf() {
    let o = org().await;
    let (z, w) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();

    let erwartet = events::lesen(&o.pool, &z, ALLE_LESE_SCOPES, Some(w.cursor))
        .await
        .unwrap()
        .events;
    assert_eq!(erwartet.len(), 3);
    let gesendet = auf.gesendet.lock().unwrap().clone();
    assert_eq!(gesendet.len(), 3);

    // Der Zugang hat noch keinen Schlüssel gebunden: Zustellungen sind `EdDSA` (ADR-0193).
    let pk = Pruefschluessel::NurEd25519(
        parse_oeffentlich(
            &identitaet::load_or_create(&o.pool)
                .await
                .unwrap()
                .oeffentlich_b64(),
        )
        .unwrap(),
    );
    for ((zustellung, ok), ereignis) in gesendet.iter().zip(&erwartet) {
        assert!(ok);
        assert_eq!(zustellung.ereignis_id, Some(ereignis.id));
        assert_eq!(zustellung.body, serde_json::to_vec(ereignis).unwrap());
        verify_webhook(
            &zustellung.signatur,
            &pk,
            &w.id,
            &zustellung.body,
            Utc::now().timestamp(),
        )
        .expect("Signatur gilt für diesen Webhook");
        assert!(verify_webhook(
            &zustellung.signatur,
            &pk,
            "anderer-webhook",
            &zustellung.body,
            Utc::now().timestamp()
        )
        .is_err());
    }
    let nachher = webhook(&o, &z).await;
    assert_eq!(nachher.cursor, erwartet.last().unwrap().id);
    assert_eq!(nachher.offen_id, None);
    assert!(nachher.letzter_erfolg_at.is_some());
}

/// LLH-2654 (ADR-0193): Hat der Zugang einen hybriden Schlüssel gebunden, sind seine Zustellungen
/// hybrid signiert; eine Prüfung nur mit Ed25519 nimmt sie nicht, und der Testaufruf ist es auch.
#[tokio::test]
async fn hybrider_zugang_bekommt_hybride_zustellungen() {
    let o = org().await;
    let (z, w) = drei_ereignisse(&o).await;
    let client = Identitaet::from_parts("client", [7u8; 32]);
    sqlx::query("UPDATE maschinenzugang SET schluessel = ? WHERE id = ?")
        .bind(zugang::hybrid_schluessel(
            &client.oeffentlich_b64(),
            &client.oeffentlich_pq_b64(),
        ))
        .bind(&z)
        .execute(&o.pool)
        .await
        .unwrap();
    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let i = identitaet::load_or_create(&o.pool).await.unwrap();
    let hybrid =
        Pruefschluessel::gegenueber(&i.oeffentlich_b64(), Some(&i.oeffentlich_pq_b64())).unwrap();
    let nur_ed = Pruefschluessel::NurEd25519(parse_oeffentlich(&i.oeffentlich_b64()).unwrap());
    let gesendet = auf.gesendet.lock().unwrap().clone();
    assert_eq!(gesendet.len(), 3);
    for (zustellung, _) in &gesendet {
        let jetzt = Utc::now().timestamp();
        verify_webhook(
            &zustellung.signatur,
            &hybrid,
            &w.id,
            &zustellung.body,
            jetzt,
        )
        .expect("hybride Signatur gilt");
        assert_eq!(
            verify_webhook(
                &zustellung.signatur,
                &nur_ed,
                &w.id,
                &zustellung.body,
                jetzt
            ),
            Err(SignaturError::Algorithmus)
        );
    }
    let vorher = webhook(&o, &z).await;
    auf.vorgaben.lock().unwrap().push_back(ok());
    testereignis(&o.pool, &*auf, &vorher, Utc::now())
        .await
        .unwrap();
    let (ping, _) = auf.gesendet.lock().unwrap().last().unwrap().clone();
    verify_webhook(
        &ping.signatur,
        &hybrid,
        &w.id,
        &ping.body,
        Utc::now().timestamp(),
    )
    .expect("auch der Testaufruf ist hybrid");
}

#[tokio::test]
async fn zwei_stunden_unerreichbar_danach_alles_in_reihenfolge() {
    let o = org().await;
    let (z, w) = drei_ereignisse(&o).await;
    let erwartet: Vec<i64> = events::lesen(&o.pool, &z, ALLE_LESE_SCOPES, Some(w.cursor))
        .await
        .unwrap()
        .events
        .iter()
        .map(|e| e.id)
        .collect();
    let auf = Aufzeichner::neu(false);
    let t0 = Utc::now();
    // Zwei Stunden lang jede Minute ein Durchgang, das Ziel antwortet nicht.
    durchgaenge(
        &o.pool,
        &auf,
        t0,
        t0 + Duration::hours(2),
        Duration::minutes(1),
    )
    .await;
    assert!(auf.erfolgreiche_ids().is_empty());
    // Versuche bei 0, 1, 3, 7, 15, 31, 63 min.
    assert_eq!(auf.anzahl(), 7);
    let w2 = webhook(&o, &z).await;
    assert!(w2.fehler_seit.is_some());
    assert_eq!(w2.offen_id, Some(erwartet[0]));
    // Der nächste Versuch liegt nach 127 min. Jeder Versuch rechnet mit Durchgangszeit plus der
    // echten Laufzeit (`lauf::beliefern`); dauert einer unter Last über eine Sekundengrenze,
    // rutscht die Folge um einen Durchgang. Darum gilt der gespeicherte Zeitpunkt, nicht 127 min
    // fest.
    let naechster = chrono::NaiveDateTime::parse_from_str(
        w2.naechster_versuch_at
            .as_deref()
            .expect("nächster Versuch geplant"),
        "%Y-%m-%d %H:%M:%S",
    )
    .unwrap()
    .and_utc();
    assert!(
        naechster >= t0 + Duration::minutes(127) - Duration::seconds(1),
        "{naechster} vor 127 min"
    );

    // Wieder erreichbar: beim nächsten Versuch kommt alles der Reihe nach.
    auf.erreichbar.store(true, Ordering::SeqCst);
    durchgaenge(
        &o.pool,
        &auf,
        t0 + Duration::minutes(121),
        naechster + Duration::minutes(1),
        Duration::minutes(1),
    )
    .await;
    assert_eq!(auf.erfolgreiche_ids(), erwartet);
    let w3 = webhook(&o, &z).await;
    assert_eq!(w3.fehler_seit, None);
    assert_eq!(w3.fehlversuche, 0);
}

#[tokio::test]
async fn nach_24_stunden_angehalten_und_danach_kein_versuch() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(false);
    let t0 = Utc::now();
    durchgaenge(
        &o.pool,
        &auf,
        t0,
        t0 + Duration::hours(25),
        Duration::minutes(10),
    )
    .await;
    let w = webhook(&o, &z).await;
    assert!(w.is_angehalten());
    assert!(w.angehalten_at.is_some());
    assert_eq!(w.letzter_fehler(), Some(WebhookFehler::Verbindung));
    let versuche = auf.anzahl();
    durchgaenge(
        &o.pool,
        &auf,
        t0 + Duration::hours(26),
        t0 + Duration::hours(40),
        Duration::hours(1),
    )
    .await;
    assert_eq!(
        auf.anzahl(),
        versuche,
        "angehalten heißt: kein Versuch mehr"
    );
}

#[tokio::test]
async fn ruhender_zugang_bekommt_nichts_und_der_cursor_bleibt() {
    for (fall, sql) in [
        (
            "widerrufen",
            "UPDATE maschinenzugang SET zustand = 'widerrufen' WHERE id = ?",
        ),
        (
            "abgelaufen",
            "UPDATE maschinenzugang SET gueltig_bis = '2000-01-01 00:00:00' WHERE id = ?",
        ),
        (
            "ohne events:read",
            "UPDATE maschinenzugang SET scopes = '[\"einsaetze:read\",\"lage:read\"]' WHERE id = ?",
        ),
    ] {
        let o = org().await;
        let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
        let w = webhook_anlegen(&o, &z, &EventType::ALLE).await;
        let e = einsatz_freigeben(&o, &z).await;
        kopf_aendern(&o, e, 1).await;
        sqlx::query(sql).bind(&z).execute(&o.pool).await.unwrap();
        let auf = Aufzeichner::neu(true);
        durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
        assert_eq!(auf.anzahl(), 0, "{fall}");
        let nachher = webhook(&o, &z).await;
        assert_eq!(nachher.cursor, w.cursor, "{fall}");
    }
}

/// Meldet sich die Instanz für die Org bei einem Hub (aktive Standardkopplung, meldende Seite).
async fn bei_hub_melden(o: &Org) {
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, gegenueber_adresse, zustand) VALUES ('hub-1', 'X', 'Hub Kreis', 'meldet_sich', \
         'https://hub.example', 'aktiv') RETURNING id",
    )
    .fetch_one(&o.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, fremde_org_name) \
         VALUES (?, ?, 'hub-1/1', 'Kreis')",
    )
    .bind(kopplung)
    .bind(o.id)
    .execute(&o.pool)
    .await
    .unwrap();
}

/// LLH-2185 (ADR-0113): Am gekoppelten ELW lehnt der Extractor den Zugang ab; der Webhook ruht
/// genauso, bis die Kopplung endet, und liefert dann nach.
#[tokio::test]
async fn am_gekoppelten_elw_ruht_der_webhook_und_liefert_nach_der_kopplung_nach() {
    let o = org().await;
    let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    let w = webhook_anlegen(&o, &z, &EventType::ALLE).await;
    let e = einsatz_freigeben(&o, &z).await;
    bei_hub_melden(&o).await;
    kopf_aendern(&o, e, 1).await;
    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert_eq!(auf.anzahl(), 0, "am gekoppelten ELW geht nichts hinaus");
    assert_eq!(webhook(&o, &z).await.cursor, w.cursor);

    sqlx::query("UPDATE instanz_kopplung SET zustand = 'widerrufen'")
        .execute(&o.pool)
        .await
        .unwrap();
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert!(
        auf.anzahl() > 0,
        "nach der Kopplung liefert der Webhook nach"
    );
}

/// LLH-2240: Eine Störung von vor dem Ruhen zählt danach nicht weiter. Ruht der Webhook länger
/// als die 24-h-Frist und scheitert danach der erste Versuch, beginnt eine neue Störung, statt
/// sofort anzuhalten. Geprüft für die Kopplung mit einem Hub und einen abgelaufenen, dann
/// verlängerten Zugang (`src/AGENTS.md`, „Backend — Webhooks“).
#[tokio::test]
async fn nach_dem_ruhen_haelt_eine_stoerung_von_davor_nicht_an() {
    for fall in ["gekoppelt", "abgelaufen"] {
        let o = org().await;
        let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
        webhook_anlegen(&o, &z, &EventType::ALLE).await;
        let e = einsatz_freigeben(&o, &z).await;
        kopf_aendern(&o, e, 1).await;
        let auf = Aufzeichner::neu(false);
        let t0 = Utc::now();
        durchgang(&o.pool, &auf, t0).await.unwrap();
        let gestoert = webhook(&o, &z).await;
        assert!(gestoert.fehler_seit.is_some(), "{fall}");
        let versuche = auf.anzahl();

        match fall {
            "gekoppelt" => bei_hub_melden(&o).await,
            _ => {
                sqlx::query(
                    "UPDATE maschinenzugang SET gueltig_bis = '2000-01-01 00:00:00' WHERE id = ?",
                )
                .bind(&z)
                .execute(&o.pool)
                .await
                .unwrap();
            }
        }
        durchgaenge(
            &o.pool,
            &auf,
            t0 + Duration::minutes(1),
            t0 + Duration::hours(30),
            Duration::hours(1),
        )
        .await;
        assert_eq!(auf.anzahl(), versuche, "{fall}: ruhend geht nichts hinaus");
        let ruhend = webhook(&o, &z).await;
        assert_eq!(
            ruhend.fehler_seit, None,
            "{fall}: Ruhen beendet die Störung"
        );
        assert_eq!(ruhend.fehlversuche, 0, "{fall}");
        assert!(
            ruhend.offen_id.is_some(),
            "{fall}: das Ereignis wartet weiter"
        );
        assert_eq!(
            ruhend.letzter_fehler(),
            Some(WebhookFehler::Verbindung),
            "{fall}: der letzte Fehler bleibt zur Diagnose"
        );

        match fall {
            "gekoppelt" => {
                sqlx::query("UPDATE instanz_kopplung SET zustand = 'widerrufen'")
                    .execute(&o.pool)
                    .await
                    .unwrap();
            }
            _ => {
                sqlx::query("UPDATE maschinenzugang SET gueltig_bis = NULL WHERE id = ?")
                    .bind(&z)
                    .execute(&o.pool)
                    .await
                    .unwrap();
            }
        }
        let t1 = t0 + Duration::hours(31);
        durchgang(&o.pool, &auf, t1).await.unwrap();
        assert!(
            auf.anzahl() > versuche,
            "{fall}: nach dem Ruhen wird versucht"
        );
        let danach = webhook(&o, &z).await;
        assert!(
            !danach.is_angehalten(),
            "{fall}: nicht wegen der alten Störung angehalten"
        );
        assert_eq!(danach.fehlversuche, 1, "{fall}");
        // `zeit::FORMAT` sortiert als Text wie die Zeit.
        assert!(
            danach.fehler_seit.unwrap() >= lifeline_hub::zeit::formatiere_utc(t1),
            "{fall}: die neue Störung beginnt nach dem Ruhen"
        );
    }
}

#[tokio::test]
async fn grosser_rueckstand_teilt_sich_auf_und_laesst_andere_dran() {
    let o = org().await;
    let a = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    let b = zugang_mit(&o, "B", ALLE_LESE_SCOPES).await;
    webhook_anlegen(&o, &a, &[EventType::EinsatzUpdated]).await;
    webhook_anlegen(&o, &b, &[EventType::EinsatzUpdated]).await;
    let ea = einsatz_freigeben(&o, &a).await;
    let eb = einsatz_freigeben(&o, &b).await;
    for n in 0..60 {
        kopf_aendern(&o, ea, n).await;
    }
    kopf_aendern(&o, eb, 1).await;

    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let nach_einem = auf.gesendet.lock().unwrap().clone();
    let einsatz_von = |z: &Zustellung| -> i64 {
        serde_json::from_slice::<serde_json::Value>(&z.body).unwrap()["einsatz_id"]
            .as_i64()
            .unwrap()
    };
    let fuer_a = nach_einem
        .iter()
        .filter(|(z, _)| einsatz_von(z) == ea)
        .count();
    let fuer_b = nach_einem
        .iter()
        .filter(|(z, _)| einsatz_von(z) == eb)
        .count();
    assert_eq!(fuer_a, 50, "A höchstens 50 je Durchgang");
    assert_eq!(fuer_b, 1, "B kommt im selben Durchgang dran");

    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert_eq!(auf.anzahl(), 61);

    // Der Verlauf hält höchstens VERLAUF_MAX Einträge.
    let w = webhook(&o, &a).await;
    let verlauf = repo::versuche(&mut *o.pool.acquire().await.unwrap(), &w.id)
        .await
        .unwrap();
    assert_eq!(verlauf.len() as i64, VERLAUF_MAX);
    let gespeichert: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM maschine_webhook_versuch WHERE webhook_id = ?")
            .bind(&w.id)
            .fetch_one(&o.pool)
            .await
            .unwrap();
    assert_eq!(gespeichert, VERLAUF_MAX);
}

#[tokio::test]
async fn verlorenes_ereignis_springt_auf_den_stand_und_haelt_es_fest() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(false);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert!(webhook(&o, &z).await.offen_id.is_some());

    events::purge(&o.pool, "2099-01-01 00:00:00").await.unwrap();
    auf.erreichbar.store(true, Ordering::SeqCst);
    // Der nächste Versuch ist nach einer Minute fällig.
    durchgang(&o.pool, &auf, Utc::now() + Duration::minutes(2))
        .await
        .unwrap();
    let w = webhook(&o, &z).await;
    assert!(w.verlust_at.is_some());
    assert_eq!(w.offen_id, None);
    assert_eq!(w.cursor, events::hoechststand(&o.pool).await.unwrap());
    assert!(auf.erfolgreiche_ids().is_empty());
}

#[tokio::test]
async fn testereignis_aendert_weder_cursor_noch_zustand() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(false);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let vorher = webhook(&o, &z).await;

    auf.vorgaben.lock().unwrap().push_back(Ergebnis {
        status: Some(204),
        fehler: None,
        dauer_ms: 4,
    });
    let ergebnis = testereignis(&o.pool, &*auf, &vorher, Utc::now())
        .await
        .unwrap();
    assert!(ergebnis.is_erfolg());
    let nachher = webhook(&o, &z).await;
    assert_eq!(nachher, vorher);

    let (ping, _) = auf.gesendet.lock().unwrap().last().unwrap().clone();
    assert_eq!(ping.ereignis_id, None);
    let body: serde_json::Value = serde_json::from_slice(&ping.body).unwrap();
    assert_eq!(body["type"], "ping");

    let mut conn = o.pool.acquire().await.unwrap();
    let verlauf = repo::versuche(&mut conn, &vorher.id).await.unwrap();
    assert!(verlauf[0].test);
    assert_eq!(verlauf[0].status, Some(204));
}

#[tokio::test]
async fn stoppsignal_beendet_den_lauf() {
    let o = org().await;
    let (tx, rx) = tokio::sync::watch::channel(false);
    let task = start(o.pool.clone(), rx);
    tx.send(true).unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(5), task)
        .await
        .expect("Lauf endet binnen der Frist")
        .unwrap();
}

// ---------------------------------------------------------------- Befunde aus dem Review

/// Ruft je Zustellung eine Aktion mit der Nummer des Versuchs auf (ab 1), bevor er antwortet.
struct MitAktion<
    F: Fn(usize) -> futures::future::BoxFuture<'static, Ergebnis> + Send + Sync + 'static,
> {
    aktion: F,
    gesendet: Mutex<Vec<Zustellung>>,
}

impl<F: Fn(usize) -> futures::future::BoxFuture<'static, Ergebnis> + Send + Sync + 'static>
    Zusteller for MitAktion<F>
{
    async fn senden(&self, z: Zustellung) -> Ergebnis {
        let n = {
            let mut g = self.gesendet.lock().unwrap();
            g.push(z);
            g.len()
        };
        (self.aktion)(n).await
    }
}

fn ok() -> Ergebnis {
    Ergebnis {
        status: Some(204),
        fehler: None,
        dauer_ms: 1,
    }
}

fn kaputt() -> Ergebnis {
    Ergebnis {
        status: Some(503),
        fehler: Some(WebhookFehler::Status),
        dauer_ms: 1,
    }
}

#[tokio::test]
async fn nicht_gewaehlte_arten_werden_uebersprungen_und_nie_nachgeliefert() {
    let o = org().await;
    let z = zugang_mit(&o, "A", ALLE_LESE_SCOPES).await;
    webhook_anlegen(&o, &z, &[EventType::EinsatzClosed]).await;
    let e = einsatz_freigeben(&o, &z).await;
    kopf_aendern(&o, e, 1).await;
    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert_eq!(auf.anzahl(), 0);
    let w = webhook(&o, &z).await;
    assert_eq!(
        w.cursor,
        events::hoechststand(&o.pool).await.unwrap(),
        "rückt darüber hinweg"
    );

    // Wählt der Admin `einsatz.updated` dazu, kommt das alte nicht nachträglich.
    sqlx::query("UPDATE maschine_webhook SET arten = '[\"einsatz.updated\",\"einsatz.closed\"]'")
        .execute(&o.pool)
        .await
        .unwrap();
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert_eq!(auf.anzahl(), 0);
}

#[tokio::test]
async fn nichts_mehr_faellig_beendet_die_stoerung() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(false);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let w = webhook(&o, &z).await;
    assert!(w.fehler_seit.is_some() && w.offen_id.is_some());

    // Der Admin wählt alle Arten ab, die anstehen: nichts ist mehr fällig.
    sqlx::query("UPDATE maschine_webhook SET arten = '[\"einsatz.closed\"]'")
        .execute(&o.pool)
        .await
        .unwrap();
    durchgang(&o.pool, &auf, Utc::now() + Duration::minutes(2))
        .await
        .unwrap();
    let w = webhook(&o, &z).await;
    assert_eq!(w.fehler_seit, None);
    assert_eq!(w.fehlversuche, 0);
    assert_eq!(w.naechster_versuch_at, None);
    assert_eq!(w.offen_id, None);
}

#[tokio::test]
async fn widerruf_mitten_im_durchgang_stoppt_die_zustellung() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let pool = o.pool.clone();
    let zid = z.clone();
    let auf = Arc::new(MitAktion {
        gesendet: Mutex::new(Vec::new()),
        aktion: move |n| {
            let (pool, zid) = (pool.clone(), zid.clone());
            Box::pin(async move {
                if n == 1 {
                    sqlx::query("UPDATE maschinenzugang SET zustand = 'widerrufen' WHERE id = ?")
                        .bind(&zid)
                        .execute(&pool)
                        .await
                        .unwrap();
                }
                ok()
            })
        },
    });
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    assert_eq!(
        auf.gesendet.lock().unwrap().len(),
        1,
        "nach dem Widerruf geht nichts mehr hinaus"
    );
}

#[tokio::test]
async fn fehlschlag_an_ein_altes_ziel_macht_die_ruecksetzung_nicht_rueckgaengig() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let pool = o.pool.clone();
    let zid = z.clone();
    let auf = Arc::new(MitAktion {
        gesendet: Mutex::new(Vec::new()),
        aktion: move |_| {
            let (pool, zid) = (pool.clone(), zid.clone());
            Box::pin(async move {
                // Während der Versuch läuft, ändert der Admin das Ziel.
                let w = repo::load_by_zugang(&mut *pool.acquire().await.unwrap(), &zid)
                    .await
                    .unwrap()
                    .unwrap();
                repo::update(
                    &mut *pool.acquire().await.unwrap(),
                    &zid,
                    Some(&w.geaendert_at),
                    &Eingabe {
                        url: "https://neu.example/hook".into(),
                        arten: w.arten(),
                        lan_erlaubt: false,
                        zertifikat_pin: None,
                    },
                    "2099-01-01 00:00:00",
                )
                .await
                .unwrap();
                kaputt()
            })
        },
    });
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let w = webhook(&o, &z).await;
    assert_eq!(w.url, "https://neu.example/hook");
    assert_eq!(w.fehler_seit, None, "der Fehlschlag galt dem alten Ziel");
    assert_eq!(w.fehlversuche, 0);
    // Der Versuch steht trotzdem im Verlauf.
    let verlauf = repo::versuche(&mut *o.pool.acquire().await.unwrap(), &w.id)
        .await
        .unwrap();
    assert_eq!(verlauf.len(), 1);
}

// ---------------------------------------------------------------- Fingerabdruck (LLH-1872)

const PIN_A: &str = "aa12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12";
const PIN_B: &str = "bb12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12";

async fn pin_setzen(o: &Org, z: &str, pin: Option<&str>) -> (Webhook, Webhook) {
    let w = webhook(o, z).await;
    repo::update(
        &mut *o.pool.acquire().await.unwrap(),
        z,
        Some(&w.geaendert_at),
        &Eingabe {
            url: w.url.clone(),
            arten: w.arten(),
            lan_erlaubt: w.lan_erlaubt,
            zertifikat_pin: pin.map(str::to_string),
        },
        &lifeline_hub::zeit::jetzt(),
    )
    .await
    .unwrap()
    .unwrap()
}

#[tokio::test]
async fn pin_wechsel_setzt_die_stoerung_zurueck() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    let auf = Aufzeichner::neu(false);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let gestoert = webhook(&o, &z).await;
    assert!(gestoert.fehler_seit.is_some());

    let (vorher, nachher) = pin_setzen(&o, &z, Some(PIN_A)).await;
    assert_eq!(vorher.zertifikat_pin, None);
    assert_eq!(nachher.zertifikat_pin.as_deref(), Some(PIN_A));
    assert_eq!(nachher.fehler_seit, None);
    assert_eq!(nachher.fehlversuche, 0);
    assert!(nachher.geaendert_at > vorher.geaendert_at);
}

#[tokio::test]
async fn gleicher_pin_schreibt_nicht() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    pin_setzen(&o, &z, Some(PIN_A)).await;
    let (vorher, nachher) = pin_setzen(&o, &z, Some(PIN_A)).await;
    assert_eq!(vorher, nachher);
    let (_, entfernt) = pin_setzen(&o, &z, None).await;
    assert_eq!(entfernt.zertifikat_pin, None);
}

#[tokio::test]
async fn lauf_gibt_den_pin_mit() {
    let o = org().await;
    let (z, _) = drei_ereignisse(&o).await;
    pin_setzen(&o, &z, Some(PIN_B)).await;
    let auf = Aufzeichner::neu(true);
    durchgang(&o.pool, &auf, Utc::now()).await.unwrap();
    let gesendet = auf.gesendet.lock().unwrap().clone();
    assert!(!gesendet.is_empty());
    for (zustellung, _) in gesendet {
        assert_eq!(zustellung.zertifikat_pin.as_deref(), Some(PIN_B));
    }
    let w = webhook(&o, &z).await;
    let test = Aufzeichner::neu(true);
    testereignis(&o.pool, &*test, &w, Utc::now()).await.unwrap();
    assert_eq!(
        test.gesendet.lock().unwrap()[0].0.zertifikat_pin.as_deref(),
        Some(PIN_B)
    );
}

#[tokio::test]
async fn db_lehnt_ungueltigen_pin_ab() {
    let o = org().await;
    let (_, w) = drei_ereignisse(&o).await;
    for falsch in ["XYZ", &PIN_A.to_ascii_uppercase(), &PIN_A[..63]] {
        let r = sqlx::query("UPDATE maschine_webhook SET zertifikat_pin = ? WHERE id = ?")
            .bind(falsch)
            .bind(&w.id)
            .execute(&o.pool)
            .await;
        assert!(r.is_err(), "{falsch}");
    }
}
