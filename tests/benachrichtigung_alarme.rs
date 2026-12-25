//! Bestehende Alarme auf dem Weg der Benachrichtigungen (LLH-1209, Change
//! `kcjecn9e-benachrichtigungskonzept`, tasks.md 3.1–3.4, Spec `benachrichtigungen`):
//! Sofortmeldung und ihre Eskalation, überfälliger Auftrag, fällige Erinnerung und Ablösung
//! melden über `benachrichtigung::melden`. Geprüft wird, wer eine Zeile bekommt und wer nicht;
//! jede Zeile ist genau eine Zustellung (`tests/benachrichtigung.rs` belegt den Strom).

use axum::http::StatusCode;
use chrono::{DateTime, Duration, Utc};
use lifeline_hub::erinnerung::scheduler::tick_einmal;
use lifeline_hub::live::LiveHub;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, anfrage_mit_offline_queue_benutzer, benutzer_anlegen, einsatz_anlegen, login_cookie,
    rolle_setzen, setup_mit_pool_und_live,
};

struct Welt {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: LiveHub,
    admin: String,
    admin_id: i64,
    einsatz: i64,
    /// Erfasserin, Auftraggeberin, Erstellerin.
    anna: i64,
    /// Empfänger (S1, S2).
    bert: i64,
    /// Ein weiteres Mitglied mit allen Modulen.
    carl: i64,
}

async fn welt() -> Welt {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let admin_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anna = benutzer_anlegen(&app, &admin, "annika", "keine").await;
    let bert = benutzer_anlegen(&app, &admin, "bertram", "keine").await;
    let carl = benutzer_anlegen(&app, &admin, "carlotta", "keine").await;
    for b in [anna, bert, carl] {
        rolle_setzen(&app, &admin, einsatz, b, "fuehrungspersonal").await;
    }
    // Die Aufnahmen oben melden `einsatz_aufnahme` (tasks.md 15.1, `tests/benachrichtigung_org.rs`);
    // die Tests hier beginnen mit leerer Tabelle.
    sqlx::query("DELETE FROM benachrichtigung")
        .execute(&pool)
        .await
        .unwrap();
    Welt {
        app,
        pool,
        live,
        admin,
        admin_id,
        einsatz,
        anna,
        bert,
        carl,
    }
}

/// Zeitpunkt im Wire-Format der Routen.
fn wire(t: DateTime<Utc>) -> String {
    t.format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Zeitpunkt im DB-Format (UTC), wie es Frist- und Fälligkeitsfelder annehmen.
fn db(t: DateTime<Utc>) -> String {
    t.format("%Y-%m-%d %H:%M:%S").to_string()
}

impl Welt {
    async fn cookie(&self, name: &str) -> String {
        login_cookie(&self.app, name, &format!("{name}pw1")).await
    }

    fn pfad(&self, rest: &str) -> String {
        format!("/api/incidents/{}/{rest}", self.einsatz)
    }

    /// Gibt dem Mitglied `benutzer_id` die Führungsfunktion `funktion` (Mitgliedschaft,
    /// i6k6mzed D2).
    async fn funktion(&self, funktion: &str, benutzer_id: i64) {
        common::funktion_setzen(
            &self.app,
            &self.admin,
            self.einsatz,
            benutzer_id,
            "fuehrungspersonal",
            Some(funktion),
        )
        .await;
    }

    async fn modul_nur_fuer_admins(&self, modul: &str) {
        let (s, v) = anfrage(
            &self.app,
            "PUT",
            &self.pfad(&format!("module-overrides/{modul}")),
            &self.admin,
            Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }

    /// Empfänger der Benachrichtigungen einer Art, aufsteigend.
    async fn empfaenger(&self, art: &str) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT benutzer_id FROM benachrichtigung WHERE art = ? ORDER BY benutzer_id",
        )
        .bind(art)
        .fetch_all(&self.pool)
        .await
        .unwrap()
    }

    async fn tick(&self, jetzt: DateTime<Utc>) {
        tick_einmal(&self.pool, &self.live, jetzt).await;
    }

    /// Erfasst als `name` eine Sofortmeldung mit Bestätigungsfrist von 5 Minuten.
    async fn sofortmeldung(&self, name: &str, benutzer_id: i64, client_id: &str) -> Value {
        let cookie = self.cookie(name).await;
        let (s, v) = anfrage_mit_offline_queue_benutzer(
            &self.app,
            "POST",
            &self.pfad("reports"),
            &cookie,
            Some(
                &json!({
                    "absender": "Florian Nord 1",
                    "meldeweg": "funk",
                    "inhalt": "MANV am Deich",
                    "meldungsart": "sofortmeldung",
                    "ereigniszeit": wire(Utc::now()),
                    "bestaetigung_frist_min": 5,
                    "client_id": client_id,
                })
                .to_string(),
            ),
            benutzer_id,
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    /// Erteilt als `name` einen Auftrag an die Funktionen `funktionen` mit Frist in einer Stunde.
    async fn auftrag_mit_frist(&self, name: &str, funktionen: &[&str]) -> Value {
        let cookie = self.cookie(name).await;
        let empfaenger: Vec<Value> = funktionen
            .iter()
            .map(|f| json!({ "empfaenger_typ": "funktion", "funktion": f }))
            .collect();
        let (s, v) = anfrage(
            &self.app,
            "POST",
            &self.pfad("tasks"),
            &cookie,
            Some(
                &json!({
                    "auftrag_text": "Sandsäcke zum Deich bringen",
                    "frist_at": db(Utc::now() + Duration::hours(1)),
                    "empfaenger": empfaenger,
                })
                .to_string(),
            ),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    /// Legt als `name` eine Erinnerung an, fällig in einer Stunde.
    async fn erinnerung(&self, name: &str, empfaenger_funktion_code: Option<&str>) -> i64 {
        self.erinnerung_zu(name, empfaenger_funktion_code, None)
            .await
    }

    /// Wie [`Self::erinnerung`], von Hand mit Bezug `(bezug_typ, bezug_id)`.
    async fn erinnerung_zu(
        &self,
        name: &str,
        empfaenger_funktion_code: Option<&str>,
        bezug: Option<(&str, i64)>,
    ) -> i64 {
        let cookie = self.cookie(name).await;
        let mut body = json!({
            "titel": "Lagemeldung an die Leitstelle",
            "faellig_at": db(Utc::now() + Duration::hours(1)),
        });
        if let Some(code) = empfaenger_funktion_code {
            body["empfaenger_funktion_code"] = json!(code);
        }
        if let Some((typ, id)) = bezug {
            body["bezug_typ"] = json!(typ);
            body["bezug_id"] = json!(id);
        }
        let (s, v) = anfrage(
            &self.app,
            "POST",
            &self.pfad("reminders"),
            &cookie,
            Some(&body.to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v["id"].as_i64().unwrap()
    }
}

// ───────────────────────── 3.1 Sofortmeldung ─────────────────────────

/// Spec-Szenarien „Neue Sofortmeldung“ und „Eigene Sofortmeldung“: alle mit dem Modul Meldungen
/// bekommen den Alarm, die Erfasserin nicht. Eine Wiederholung derselben Anfrage (Offline-Queue,
/// `client_id`) alarmiert nicht noch einmal; eine gewöhnliche Meldung alarmiert nicht.
#[tokio::test]
async fn neue_sofortmeldung_alarmiert_alle_leser_ausser_der_erfasserin() {
    let w = welt().await;
    let m = w.sofortmeldung("annika", w.anna, "sofort-1").await;

    assert_eq!(
        w.empfaenger("sofortmeldung").await,
        vec![w.admin_id, w.bert, w.carl]
    );
    let (bezug_typ, bezug_id, stufe): (String, i64, String) = sqlx::query_as(
        "SELECT bezug_typ, bezug_id, stufe FROM benachrichtigung WHERE art = 'sofortmeldung' LIMIT 1",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(
        (bezug_typ.as_str(), bezug_id, stufe.as_str()),
        ("meldung", m["id"].as_i64().unwrap(), "alarm")
    );

    // Replay derselben Offline-Aktion: keine zweite Benachrichtigung.
    w.sofortmeldung("annika", w.anna, "sofort-1").await;
    assert_eq!(w.empfaenger("sofortmeldung").await.len(), 3);

    // Eine gewöhnliche Meldung alarmiert nicht: sie ist ein Eingang (LLH-1143 D5), kein Alarm.
    let cookie = w.cookie("bertram").await;
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &w.pfad("reports"),
        &cookie,
        Some(
            &json!({
                "absender": "Florian Nord 2",
                "meldeweg": "funk",
                "inhalt": "Lage ruhig",
                "ereigniszeit": wire(Utc::now()),
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(w.empfaenger("sofortmeldung").await.len(), 3);
    let (alarme,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM benachrichtigung WHERE stufe = 'alarm' AND bezug_id = ?",
    )
    .bind(v["id"].as_i64().unwrap())
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(alarme, 0, "kein Alarm für die gewöhnliche Meldung");
}

/// Wer das Modul Meldungen nicht lesen darf, bekommt den Alarm nicht.
#[tokio::test]
async fn sofortmeldung_erreicht_niemanden_ohne_modul_meldungen() {
    let w = welt().await;
    w.modul_nur_fuer_admins("meldungen").await;
    let cookie = w.admin.clone();
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &w.pfad("reports"),
        &cookie,
        Some(
            &json!({
                "absender": "Florian Nord 1",
                "meldeweg": "funk",
                "inhalt": "MANV",
                "prioritaet": "sofort",
                "ereigniszeit": wire(Utc::now()),
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(w.empfaenger("sofortmeldung").await.is_empty());
}

/// Spec-Szenario „Eskalation“: bleibt die Sofortmeldung unbestätigt, alarmiert der Scheduler
/// alle mit dem Modul Meldungen erneut, jetzt einschließlich der Erfasserin; genau einmal, und
/// ohne eine zweite Benachrichtigung als Erinnerung.
#[tokio::test]
async fn eskalation_alarmiert_alle_leser_einschliesslich_der_erfasserin() {
    let w = welt().await;
    w.sofortmeldung("annika", w.anna, "sofort-2").await;

    w.tick(Utc::now() + Duration::minutes(10)).await;
    assert_eq!(
        w.empfaenger("sofortmeldung_eskaliert").await,
        vec![w.admin_id, w.anna, w.bert, w.carl]
    );
    assert!(w.empfaenger("erinnerung_faellig").await.is_empty());

    w.tick(Utc::now() + Duration::minutes(11)).await;
    assert_eq!(w.empfaenger("sofortmeldung_eskaliert").await.len(), 4);
}

/// Eine bestätigte Sofortmeldung eskaliert nicht.
#[tokio::test]
async fn bestaetigte_sofortmeldung_eskaliert_nicht() {
    let w = welt().await;
    let m = w.sofortmeldung("annika", w.anna, "sofort-3").await;
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &w.pfad(&format!("reports/{}/confirm", m["id"])),
        &w.cookie("bertram").await,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    w.tick(Utc::now() + Duration::minutes(10)).await;
    assert!(w.empfaenger("sofortmeldung_eskaliert").await.is_empty());
}

// ───────────────────────── 3.2 Überfälliger Auftrag ─────────────────────────

/// Spec-Szenario „Auftrag an S2 überfällig“: Auftraggeberin und S2 bekommen den Alarm, ein
/// anderes Mitglied mit dem Modul Aufträge nicht.
#[tokio::test]
async fn auftrag_an_s2_ueberfaellig_alarmiert_auftraggeberin_und_s2() {
    let w = welt().await;
    w.funktion("s2", w.bert).await;
    let a = w.auftrag_mit_frist("annika", &["s2"]).await;

    w.tick(Utc::now() + Duration::minutes(30)).await;
    assert!(
        w.empfaenger("auftrag_ueberfaellig").await.is_empty(),
        "vor der Frist"
    );

    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(
        w.empfaenger("auftrag_ueberfaellig").await,
        vec![w.anna, w.bert]
    );
    let bezug: (String, i64) = sqlx::query_as(
        "SELECT bezug_typ, bezug_id FROM benachrichtigung WHERE art = 'auftrag_ueberfaellig' LIMIT 1",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(bezug, ("auftrag".to_string(), a["id"].as_i64().unwrap()));
    // Die Quittierfrist ist keine eigene Erinnerung für jemanden.
    assert!(w.empfaenger("erinnerung_faellig").await.is_empty());

    w.tick(Utc::now() + Duration::hours(3)).await;
    assert_eq!(w.empfaenger("auftrag_ueberfaellig").await.len(), 2);
}

/// Spec-Szenario „Empfänger hat quittiert“: S3 hat quittiert, also nur Auftraggeberin und S2.
#[tokio::test]
async fn quittierter_empfaenger_bekommt_den_ueberfaelligen_auftrag_nicht() {
    let w = welt().await;
    w.funktion("s2", w.bert).await;
    w.funktion("s3", w.carl).await;
    let a = w.auftrag_mit_frist("annika", &["s2", "s3"]).await;
    let s3_zeile = a["empfaenger"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["funktion"] == "s3")
        .unwrap_or_else(|| panic!("S3-Zeile fehlt: {a}"))["id"]
        .as_i64()
        .unwrap();
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &w.pfad(&format!(
            "tasks/{}/recipients/{s3_zeile}/acknowledge",
            a["id"]
        )),
        &w.cookie("carlotta").await,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");

    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(
        w.empfaenger("auftrag_ueberfaellig").await,
        vec![w.anna, w.bert]
    );
}

/// Haben alle quittiert, ist der Auftrag nicht überfällig: niemand bekommt einen Alarm.
#[tokio::test]
async fn voll_quittierter_auftrag_alarmiert_niemanden() {
    let w = welt().await;
    w.funktion("s2", w.bert).await;
    let a = w.auftrag_mit_frist("annika", &["s2"]).await;
    let zeile = a["empfaenger"][0]["id"].as_i64().unwrap();
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &w.pfad(&format!("tasks/{}/recipients/{zeile}/acknowledge", a["id"])),
        &w.cookie("bertram").await,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    w.tick(Utc::now() + Duration::hours(2)).await;
    assert!(w.empfaenger("auftrag_ueberfaellig").await.is_empty());
}

// ───────────────────────── 3.3 Fällige Erinnerung ─────────────────────────

/// Spec-Szenario „Erinnerung an S1“: die Nutzer von S1 bekommen den Hinweis, die Erstellerin und
/// andere nicht.
#[tokio::test]
async fn erinnerung_an_s1_erreicht_nur_s1() {
    let w = welt().await;
    w.funktion("s1", w.bert).await;
    let id = w.erinnerung("annika", Some("s1")).await;

    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(w.empfaenger("erinnerung_faellig").await, vec![w.bert]);
    let (bezug_typ, bezug_id, stufe): (String, i64, String) = sqlx::query_as(
        "SELECT bezug_typ, bezug_id, stufe FROM benachrichtigung WHERE art = 'erinnerung_faellig'",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(
        (bezug_typ.as_str(), bezug_id, stufe.as_str()),
        ("erinnerung", id, "hinweis")
    );
}

/// Spec-Szenario „Erinnerung ohne Empfänger“: die Erstellerin bekommt den Hinweis, sonst
/// niemand — auch wenn sie ihn selbst angelegt hat (der Scheduler ist der Auslöser).
#[tokio::test]
async fn erinnerung_ohne_empfaenger_erreicht_die_erstellerin() {
    let w = welt().await;
    w.erinnerung("annika", None).await;
    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(w.empfaenger("erinnerung_faellig").await, vec![w.anna]);
}

/// Spec-Szenario „Funktion unbesetzt“ (LLH-2277): besetzt niemand S5, bekommt die Erstellerin den
/// Hinweis.
#[tokio::test]
async fn erinnerung_an_unbesetzte_funktion_erreicht_die_erstellerin() {
    let w = welt().await;
    w.funktion("el", w.carl).await;
    w.erinnerung("annika", Some("s5")).await;
    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(w.empfaenger("erinnerung_faellig").await, vec![w.anna]);
}

/// Spec-Szenario „Funktion unbesetzt, Ersteller nicht mehr im Einsatz“ (LLH-2277): darf die
/// Erstellerin nicht mehr schreiben, bekommt EL den Hinweis.
#[tokio::test]
async fn erinnerung_an_unbesetzte_funktion_ohne_handelnde_erstellerin_erreicht_el() {
    let w = welt().await;
    w.funktion("el", w.carl).await;
    w.erinnerung("annika", Some("s5")).await;
    rolle_setzen(&w.app, &w.admin, w.einsatz, w.anna, "beobachter").await;
    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(w.empfaenger("erinnerung_faellig").await, vec![w.carl]);
}

/// Eine von Hand angelegte Erinnerung mit Bezug auf eine Meldung oder einen Auftrag ist keine
/// Frist ihres Bezugs: sie meldet sich als „Erinnerung fällig“ an ihren Empfänger, nicht als
/// Eskalation und nicht als überfälliger Auftrag.
#[tokio::test]
async fn erinnerung_von_hand_zu_meldung_oder_auftrag_bleibt_eine_erinnerung() {
    let w = welt().await;
    w.funktion("s1", w.bert).await;
    let cookie = w.cookie("annika").await;
    let (s, meldung) = anfrage(
        &w.app,
        "POST",
        &w.pfad("reports"),
        &cookie,
        Some(
            &json!({
                "absender": "Florian Nord 1",
                "meldeweg": "funk",
                "inhalt": "Deich hält",
                "ereigniszeit": wire(Utc::now()),
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{meldung}");
    let auftrag = w.auftrag_mit_frist("annika", &["s2"]).await;
    w.erinnerung_zu(
        "annika",
        Some("s1"),
        Some(("meldung", meldung["id"].as_i64().unwrap())),
    )
    .await;
    w.erinnerung_zu(
        "annika",
        None,
        Some(("auftrag", auftrag["id"].as_i64().unwrap())),
    )
    .await;

    w.tick(Utc::now() + Duration::hours(2)).await;
    assert_eq!(
        w.empfaenger("erinnerung_faellig").await,
        vec![w.anna, w.bert]
    );
    assert!(w.empfaenger("sofortmeldung_eskaliert").await.is_empty());
    // Die Quittierfrist des Auftrags meldet sich daneben auf ihrem eigenen Weg.
    assert_eq!(w.empfaenger("auftrag_ueberfaellig").await, vec![w.anna]);
}

// ───────────────────────── 3.4 Ablösung ─────────────────────────

/// Legt Einheit und Schicht an: Beginn vor einer Stunde, Rhythmus zwei Stunden, also Vorwarnung
/// in 30 und Fälligkeit in 60 Minuten.
async fn schicht(w: &Welt) -> i64 {
    let (s, einheit) = anfrage(
        &w.app,
        "POST",
        &w.pfad("units"),
        &w.admin,
        Some(r#"{"name":"Florian 1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{einheit}");
    let (s, schicht) = anfrage(
        &w.app,
        "POST",
        &w.pfad("reliefs"),
        &w.admin,
        Some(
            &json!({
                "einheit_id": einheit["id"],
                "beginn_at": wire(Utc::now() - Duration::hours(1)),
                "rhythmus_minuten": 120,
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{schicht}");
    schicht["id"].as_i64().unwrap()
}

/// Spec-Szenario „Ablösung fällig“: Vorwarnung als Hinweis und Fälligkeit als Alarm an alle mit
/// dem Modul Ablösung, je genau einmal und ohne zweite Benachrichtigung als Erinnerung.
#[tokio::test]
async fn abloesung_meldet_vorwarnung_und_faelligkeit_an_die_modul_leser() {
    let w = welt().await;
    let id = schicht(&w).await;
    let alle = vec![w.admin_id, w.anna, w.bert, w.carl];

    w.tick(Utc::now() + Duration::minutes(40)).await;
    assert_eq!(w.empfaenger("abloesung_vorwarnung").await, alle);
    assert!(w.empfaenger("abloesung_faellig").await.is_empty());

    w.tick(Utc::now() + Duration::minutes(70)).await;
    assert_eq!(w.empfaenger("abloesung_faellig").await, alle);
    w.tick(Utc::now() + Duration::minutes(71)).await;
    assert_eq!(w.empfaenger("abloesung_vorwarnung").await.len(), 4);
    assert_eq!(w.empfaenger("abloesung_faellig").await.len(), 4);
    assert!(
        w.empfaenger("erinnerung_faellig").await.is_empty(),
        "kein Doppel"
    );

    // Der Toast nennt die Einheit und die Uhrzeit der Fälligkeit, springt in die Ablösung.
    let b: i64 = sqlx::query_scalar(
        "SELECT id FROM benachrichtigung WHERE art = 'abloesung_faellig' AND benutzer_id = ?",
    )
    .bind(w.anna)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let (s, v) = anfrage(
        &w.app,
        "GET",
        &format!("/api/notifications/{b}"),
        &w.cookie("annika").await,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["titel"], "Ablösung fällig");
    assert_eq!(v["bezug_typ"], "abloesung");
    assert_eq!(v["bezug_id"], id);
    let detail = v["detail"].as_str().unwrap_or_default();
    assert!(
        detail.starts_with("Florian 1, ") && detail.len() == "Florian 1, 0000".len(),
        "{v}"
    );
    assert_eq!(
        v["pfad"],
        format!("/einsaetze/{}/abloesung?schicht={id}", w.einsatz).as_str()
    );
}

/// Wer das Modul Ablösung nicht lesen darf, bekommt keine Ablösung.
#[tokio::test]
async fn abloesung_erreicht_niemanden_ohne_modul_abloesung() {
    let w = welt().await;
    schicht(&w).await;
    w.modul_nur_fuer_admins("abloesung").await;
    w.tick(Utc::now() + Duration::minutes(70)).await;
    assert_eq!(w.empfaenger("abloesung_faellig").await, vec![w.admin_id]);
}

// ───────────────────────── Offene Alarme (Spec Lebenslinie, Regel 22) ─────────────────────────

impl Welt {
    async fn offene_alarme(&self, name: &str) -> Value {
        let cookie = self.cookie(name).await;
        let (s, v) = anfrage(&self.app, "GET", &self.pfad("alarms"), &cookie, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v
    }

    /// Schreibt `anzahl` Alarmzeilen für `benutzer_id`, je eine Sache ab `ab`.
    async fn alarmzeilen(&self, benutzer_id: i64, ab: i64, anzahl: i64, quittiert: bool) {
        sqlx::query(
            "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?) \
             INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                 bezug_id, erstellt_at, quittiert_at) \
             SELECT ?, ?, 'auftrag_ueberfaellig', 'alarm', 'auftrag', ? + i, ?, \
                 CASE WHEN ? THEN ? END FROM n",
        )
        .bind(anzahl)
        .bind(self.einsatz)
        .bind(benutzer_id)
        .bind(ab)
        .bind(db(Utc::now()))
        .bind(quittiert)
        .bind(db(Utc::now()))
        .execute(&self.pool)
        .await
        .unwrap();
    }
}

/// Der Verlauf endet nach 200 Zeilen, das Nachreichen nach 12 h; ein offener Alarm steht hier
/// trotzdem, auch gesehen. Fremde Person und fremder Einsatz zählen nicht.
#[tokio::test]
async fn offener_alarm_steht_hinter_200_eingaengen_und_nach_zwoelf_stunden() {
    let w = welt().await;
    let m = w.sofortmeldung("annika", w.anna, "c-alt").await;
    let alt = db(Utc::now() - Duration::hours(30));
    sqlx::query(
        "UPDATE benachrichtigung SET erstellt_at = ?, quittiert_at = ? WHERE benutzer_id = ?",
    )
    .bind(&alt)
    .bind(&alt)
    .bind(w.bert)
    .execute(&w.pool)
    .await
    .unwrap();
    sqlx::query(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200) \
         INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at) \
         SELECT ?, ?, 'erinnerung_faellig', 'hinweis', 'erinnerung', i, ? FROM n",
    )
    .bind(w.einsatz)
    .bind(w.bert)
    .bind(db(Utc::now()))
    .execute(&w.pool)
    .await
    .unwrap();
    // Dieselbe Person hat einen Alarm in einem anderen Einsatz.
    let anderer = einsatz_anlegen(&w.app, &w.admin).await;
    sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at) VALUES (?, ?, 'sofortmeldung', 'alarm', 'meldung', 999, ?)",
    )
    .bind(anderer)
    .bind(w.bert)
    .bind(&alt)
    .execute(&w.pool)
    .await
    .unwrap();

    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 1, "{v}");
    assert_eq!(v["unseen"], 0, "{v}");
    let alarm = &v["entries"][0];
    assert_eq!(alarm["notification"]["bezug_id"], m["id"], "{v}");
    assert_eq!(alarm["notification"]["quittiert_at"], alt.as_str(), "{v}");
    assert_eq!(
        alarm["takeover_references"],
        json!([{ "reference_type": "meldung", "reference_id": m["id"] }]),
    );
    // Die Erfasserin hat keinen Alarm bekommen.
    assert_eq!(
        w.offene_alarme("annika").await,
        json!({ "entries": [], "total": 0, "unseen": 0 })
    );
}

/// Zwei Zeilen zu einer Sache (Stand von vor der Ablösung der früheren) sind ein Alarm; er nennt
/// die ungesehene frühere, damit „Gesehen“ beide trifft.
#[tokio::test]
async fn je_bezug_ein_offener_alarm_und_erledigte_fehlen() {
    let w = welt().await;
    w.sofortmeldung("annika", w.anna, "c-zwei").await;
    let frueher: i64 = sqlx::query_scalar("SELECT id FROM benachrichtigung WHERE benutzer_id = ?")
        .bind(w.bert)
        .fetch_one(&w.pool)
        .await
        .unwrap();
    let neu: i64 = sqlx::query_scalar(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at) \
         SELECT einsatz_id, benutzer_id, 'sofortmeldung_eskaliert', stufe, bezug_typ, bezug_id, ? \
         FROM benachrichtigung WHERE id = ? RETURNING id",
    )
    .bind(db(Utc::now() + Duration::minutes(5)))
    .bind(frueher)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 1, "{v}");
    assert_eq!(v["unseen"], 1, "{v}");
    assert_eq!(v["entries"][0]["notification"]["id"], neu, "{v}");
    assert_eq!(v["entries"][0]["older_unseen_ids"], json!([frueher]), "{v}");

    sqlx::query("UPDATE benachrichtigung SET erledigt_at = ?")
        .bind(db(Utc::now()))
        .execute(&w.pool)
        .await
        .unwrap();
    assert_eq!(w.offene_alarme("bertram").await["total"], 0);
}

/// Über der Obergrenze nennt die Antwort die ganze Zahl; Ungesehenes steht vorn.
#[tokio::test]
async fn offene_alarme_nennen_ueber_der_obergrenze_die_ganze_zahl() {
    let w = welt().await;
    w.alarmzeilen(w.bert, 1000, 1, false).await;
    w.alarmzeilen(w.bert, 2000, 120, true).await;
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 121, "{}", v["total"]);
    assert_eq!(v["unseen"], 1);
    assert_eq!(v["entries"].as_array().unwrap().len(), 100);
    assert_eq!(v["entries"][0]["notification"]["bezug_id"], 1000);

    // Wer das Modul nicht lesen darf, sieht die Alarme nicht und bekommt auch keine Zahl.
    w.modul_nur_fuer_admins("auftraege").await;
    assert_eq!(
        w.offene_alarme("bertram").await,
        json!({ "entries": [], "total": 0, "unseen": 0 })
    );
}

/// „Gesehen“ beendet nur, wessen Ende der Server nicht einträgt: Alles andere bleibt offen, bis die
/// Ursache weg ist, auch wenn es gerade niemand übernehmen kann (hier gibt es die Sache nicht).
#[tokio::test]
async fn gesehen_beendet_nur_arten_ohne_eingetragenes_ende() {
    let w = welt().await;
    for (art, bezug) in [
        ("sofortmeldung", "meldung"),
        ("sofortmeldung_eskaliert", "meldung"),
        ("auftrag_ueberfaellig", "auftrag"),
        ("abloesung_faellig", "abloesung"),
        ("abloesung_faellig", "schichtplan_wechsel"),
        ("vermisstenmeldung", "person"),
        ("fuehrung_ungueltig", "einsatz"),
    ] {
        sqlx::query(
            "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                 bezug_id, erstellt_at) VALUES (?, ?, ?, 'alarm', ?, length(?) + 5000, ?)",
        )
        .bind(w.einsatz)
        .bind(w.bert)
        .bind(art)
        .bind(bezug)
        .bind(art)
        .bind(db(Utc::now()))
        .execute(&w.pool)
        .await
        .unwrap();
    }
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 7, "{v}");
    for alarm in v["entries"].as_array().unwrap() {
        assert_eq!(
            alarm["ends_when_seen"],
            alarm["notification"]["art"] == "fuehrung_ungueltig",
            "{alarm}"
        );
    }

    let cookie = w.cookie("bertram").await;
    for alarm in v["entries"].as_array().unwrap() {
        let pfad = format!(
            "/api/notifications/{}/acknowledge",
            alarm["notification"]["id"]
        );
        let (s, v) = anfrage(&w.app, "POST", &pfad, &cookie, None).await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    }
    let v = w.offene_alarme("bertram").await;
    assert_eq!((&v["total"], &v["unseen"]), (&json!(6), &json!(0)), "{v}");
    assert!(!v.to_string().contains("fuehrung_ungueltig"), "{v}");
}

/// Ein gesehener Alarm geht mit seiner Ursache, bei allen Empfängern.
#[tokio::test]
async fn gesehener_alarm_endet_mit_der_ursache() {
    let w = welt().await;
    let m = w.sofortmeldung("annika", w.anna, "c-ende").await;
    sqlx::query("UPDATE benachrichtigung SET quittiert_at = erstellt_at WHERE benutzer_id = ?")
        .bind(w.bert)
        .execute(&w.pool)
        .await
        .unwrap();
    assert_eq!(w.offene_alarme("bertram").await["total"], 1);
    let pfad = w.pfad(&format!("reports/{}/confirm", m["id"]));
    let (s, v) = anfrage(&w.app, "POST", &pfad, &w.cookie("carlotta").await, None).await;
    assert!(s.is_success(), "{s} {v}");
    for name in ["bertram", "carlotta"] {
        assert_eq!(w.offene_alarme(name).await["total"], 0, "{name}");
    }
}

/// Im abgeschlossenen Einsatz ändert kein Schreibweg mehr die Ursache: Dort endet jeder Alarm mit
/// „Gesehen“, der ungesehene steht noch da und sagt es.
#[tokio::test]
async fn im_abgeschlossenen_einsatz_endet_jeder_alarm_mit_gesehen() {
    let w = welt().await;
    w.alarmzeilen(w.bert, 1000, 1, true).await;
    w.alarmzeilen(w.bert, 2000, 1, false).await;
    assert_eq!(w.offene_alarme("bertram").await["total"], 2);
    // Im Nachlauf ist der Einsatz noch lesbar.
    sqlx::query(
        "UPDATE einsatz SET status = 'abgeschlossen', abgeschlossen_at = datetime('now') \
         WHERE id = ?",
    )
    .bind(w.einsatz)
    .execute(&w.pool)
    .await
    .unwrap();
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 1, "{v}");
    assert_eq!(v["entries"][0]["notification"]["bezug_id"], 2000, "{v}");
    assert_eq!(v["entries"][0]["ends_when_seen"], true, "{v}");
}

impl Welt {
    /// Macht den Einsatz zum Spiegel, wie eine Übergabe es täte.
    async fn zum_spiegel(&self) {
        self.am_spiegel(&format!(
            "INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({0}, 'fremd/{0}')",
            self.einsatz
        ))
        .await;
    }

    /// Ändert den gespiegelten Stand, wie eine Lieferung der führenden Instanz.
    async fn am_spiegel(&self, sql: &str) {
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "INSERT INTO spiegel_uebernahme (id) VALUES (1); {sql}; DELETE FROM spiegel_uebernahme"
        )))
        .execute(&self.pool)
        .await
        .unwrap();
    }

    /// Schreibt `bert` einen gesehenen Alarm zum Bezug.
    async fn gesehener_alarm(&self, art: &str, bezug_typ: &str, bezug_id: i64) {
        sqlx::query(
            "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                 bezug_id, erstellt_at, quittiert_at) VALUES (?1, ?2, ?3, 'alarm', ?4, ?5, ?6, ?6)",
        )
        .bind(self.einsatz)
        .bind(self.bert)
        .bind(art)
        .bind(bezug_typ)
        .bind(bezug_id)
        .bind(db(Utc::now()))
        .execute(&self.pool)
        .await
        .unwrap();
    }
}

/// Am Spiegel trägt niemand `erledigt_at` ein, aber der gelieferte Stand kennt das Ende: Der Alarm
/// bleibt nach „Gesehen“ offen, bis die führende Instanz die Ursache beendet hat, je Art einmal.
#[tokio::test]
async fn am_spiegel_endet_ein_alarm_mit_der_gelieferten_ursache() {
    let w = welt().await;
    let m = w.sofortmeldung("annika", w.anna, "c-spiegel").await["id"].clone();
    let a = w.auftrag_mit_frist("annika", &["s2"]).await["id"].clone();
    let nach_rang = schicht(&w).await;
    let laut_plan = schicht(&w).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "UPDATE auftrag SET frist_at = '2026-01-01 00:00:00' WHERE id = {a}; \
         UPDATE einsatz_abloesung SET faellig_at = '2026-01-01 00:00:00' WHERE id = {nach_rang}; \
         UPDATE einsatz_abloesung SET faellig_at = '2026-01-01 01:00:00', faellig_laut_plan = 1 \
         WHERE id = {laut_plan}; \
         DELETE FROM benachrichtigung",
    )))
    .execute(&w.pool)
    .await
    .unwrap();
    let person: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_person (einsatz_id, status, registrier_nr, erfasst_von, \
             geaendert_von) VALUES (?1, 'vermisst', 1, ?2, ?2) RETURNING id",
    )
    .bind(w.einsatz)
    .bind(w.anna)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let minute: i64 =
        sqlx::query_scalar("SELECT CAST(strftime('%s', '2026-01-01 01:00:00') AS INTEGER) / 60")
            .fetch_one(&w.pool)
            .await
            .unwrap();
    for (art, bezug, id) in [
        ("sofortmeldung", "meldung", m.as_i64().unwrap()),
        ("auftrag_ueberfaellig", "auftrag", a.as_i64().unwrap()),
        ("abloesung_faellig", "abloesung", nach_rang),
        ("abloesung_faellig", "schichtplan_wechsel", minute),
        ("vermisstenmeldung", "person", person),
    ] {
        w.gesehener_alarm(art, bezug, id).await;
    }
    w.zum_spiegel().await;
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["total"], 5, "{v}");
    for alarm in v["entries"].as_array().unwrap() {
        assert_eq!(alarm["ends_when_seen"], false, "{alarm}");
    }

    let jetzt = db(Utc::now());
    for (uebrig, ende) in [
        (
            4,
            format!(
                "INSERT INTO kommunikation_status (org_id, einsatz_id, objekt_typ, objekt_id, \
                     quittiert_at) \
                 SELECT org_id, id, 'meldung', {m}, '{jetzt}' FROM einsatz WHERE id = {} \
                 ON CONFLICT DO UPDATE SET quittiert_at = excluded.quittiert_at",
                w.einsatz
            ),
        ),
        (3, format!("UPDATE auftrag SET abgenommen_at = '{jetzt}' WHERE id = {a}")),
        (
            2,
            format!("UPDATE einsatz_abloesung SET faellig_at = '2099-01-01 00:00:00' WHERE id = {nach_rang}"),
        ),
        (
            1,
            format!("UPDATE einsatz_abloesung SET faellig_at = '2099-01-01 00:00:00' WHERE id = {laut_plan}"),
        ),
        (0, format!("UPDATE einsatz_person SET status = 'betroffen' WHERE id = {person}")),
    ] {
        w.am_spiegel(&ende).await;
        let v = w.offene_alarme("bertram").await;
        assert_eq!((&v["total"], &v["unseen"]), (&json!(uebrig), &json!(0)), "{ende}: {v}");
    }
}

/// Die Uhr des Spiegels darf nachgehen (`UHR_TOLERANZ_S`): Der Führer hat bei Fälligkeit gerufen,
/// hier liegt sie noch 2 min vorn, und der Alarm steht trotzdem da. Eine verschobene Frist beendet
/// ihn.
#[tokio::test]
async fn am_spiegel_mit_nachgehender_uhr_bleibt_ein_eben_gerufener_alarm() {
    let w = welt().await;
    let a = w.auftrag_mit_frist("annika", &["s2"]).await["id"]
        .as_i64()
        .unwrap();
    let s = schicht(&w).await;
    w.gesehener_alarm("auftrag_ueberfaellig", "auftrag", a)
        .await;
    w.gesehener_alarm("abloesung_faellig", "abloesung", s).await;
    w.zum_spiegel().await;
    for (minuten, offen) in [(2, 2), (30, 0)] {
        let frist = db(Utc::now() + Duration::minutes(minuten));
        w.am_spiegel(&format!(
            "UPDATE auftrag SET frist_at = '{frist}' WHERE id = {a}; \
             UPDATE einsatz_abloesung SET faellig_at = '{frist}' WHERE id = {s}"
        ))
        .await;
        let v = w.offene_alarme("bertram").await;
        assert_eq!(v["total"], offen, "in {minuten} min fällig: {v}");
    }
}

/// Ist der Abgleich beendet, kommt kein Stand mehr und mit ihm kein Ende: Dort endet jeder Alarm
/// mit „Gesehen“, bis er wieder angehängt ist.
#[tokio::test]
async fn am_spiegel_ohne_abgleich_endet_jeder_alarm_mit_gesehen() {
    let w = welt().await;
    w.sofortmeldung("annika", w.anna, "c-ohne-abgleich").await;
    w.zum_spiegel().await;
    assert_eq!(
        w.offene_alarme("bertram").await["entries"][0]["ends_when_seen"],
        false
    );
    w.am_spiegel("UPDATE einsatz_spiegel SET beendet_at = '2026-01-01 00:00:00'")
        .await;
    let v = w.offene_alarme("bertram").await;
    assert_eq!(v["entries"][0]["ends_when_seen"], true, "{v}");
    sqlx::query("UPDATE benachrichtigung SET quittiert_at = erstellt_at")
        .execute(&w.pool)
        .await
        .unwrap();
    assert_eq!(w.offene_alarme("bertram").await["total"], 0);

    // Wieder angehängt zählt wieder der gelieferte Stand: Die Meldung ist noch unbestätigt.
    w.am_spiegel("UPDATE einsatz_spiegel SET beendet_at = NULL")
        .await;
    let v = w.offene_alarme("bertram").await;
    assert_eq!((&v["total"], &v["unseen"]), (&json!(1), &json!(0)), "{v}");
    assert_eq!(v["entries"][0]["ends_when_seen"], false, "{v}");
}

/// Eine fremde Organisation bekommt keinen Alarm zu sehen, auch nicht mit einer eigenen Zeile.
#[tokio::test]
async fn fremde_organisation_bekommt_keine_alarme() {
    let w = welt().await;
    w.sofortmeldung("annika", w.anna, "c-fremd").await;
    let (_, fremd) = common::fremde_org_anlegen(
        &w.pool,
        "Zweite Orga",
        "fremdling",
        "fremdpw12",
        "fuehrungskraft",
    )
    .await;
    w.alarmzeilen(fremd, 1000, 1, false).await;
    let cookie = login_cookie(&w.app, "fremdling", "fremdpw12").await;
    let (s, v) = anfrage(&w.app, "GET", &w.pfad("alarms"), &cookie, None).await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "{s} {v}"
    );
    assert!(v.get("entries").is_none(), "{v}");
}

/// Der gebündelte Alarm eines Wechselzeitpunkts nennt die laufenden Schichten dieses Zeitpunkts.
#[tokio::test]
async fn gebuendelter_wechsel_nennt_seine_schichten() {
    let w = welt().await;
    let id = schicht(&w).await;
    sqlx::query("UPDATE einsatz_abloesung SET faellig_laut_plan = 1 WHERE id = ?")
        .bind(id)
        .execute(&w.pool)
        .await
        .unwrap();
    let minute: i64 = sqlx::query_scalar(
        "SELECT CAST(strftime('%s', faellig_at) AS INTEGER) / 60 FROM einsatz_abloesung \
         WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at) \
         VALUES (?, ?, 'abloesung_faellig', 'alarm', 'schichtplan_wechsel', ?, ?)",
    )
    .bind(w.einsatz)
    .bind(w.bert)
    .bind(minute)
    .bind(db(Utc::now()))
    .execute(&w.pool)
    .await
    .unwrap();
    let v = w.offene_alarme("bertram").await;
    assert_eq!(
        v["entries"][0]["takeover_references"],
        json!([{ "reference_type": "abloesung", "reference_id": id }]),
        "{v}"
    );
}
