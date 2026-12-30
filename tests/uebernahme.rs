//! „Ich übernehme das“ (Spec Lebenslinie, Regel 21): über die echten Routen. Geprüft werden, wer
//! gewinnt, wer verlängern und zurückgeben darf, die Rechte am Modul des Bezugs, der Bearbeiter
//! einer Meldung, der Ablauf der Frist und was Spiegel und Schwärzung daraus machen.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use chrono::{DateTime, Duration, Utc};
use lifeline_hub::live::LiveHub;
use lifeline_hub::uebernahme::{repo, UebernahmeBezugTyp};
use lifeline_hub::zeit;
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einheit_bilden, einsatz_anlegen, funktion_setzen, login_cookie,
    mitglied_mit_funktion, person_anlegen, recv_until_tag, rolle_setzen, setup_mit_optionen_auf,
    setup_mit_pool_und_live, system_etb_inhalte,
};

pub(crate) struct Welt {
    pub(crate) app: axum::Router,
    pub(crate) pool: sqlx::SqlitePool,
    pub(crate) live: LiveHub,
    /// Einsatzverwaltung ohne Führungsfunktion: gilt als „EL“.
    pub(crate) admin: String,
    pub(crate) einsatz: i64,
    /// S3 des Einsatzes, Führungspersonal.
    pub(crate) anna: i64,
    pub(crate) anna_cookie: String,
    /// S2 des Einsatzes, Führungspersonal.
    pub(crate) bert: i64,
    pub(crate) bert_cookie: String,
}

pub(crate) async fn welt() -> Welt {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    welt_from(app, pool, live).await
}

/// Wie [`welt`], auf dem Datei-Pool (WAL, mehrere Verbindungen, wie
/// `tests/benachrichtigung_auftrag.rs`): erst dort laufen zwei Anfragen wirklich gleichzeitig und
/// warten an der Schreibsperre.
async fn welt_concurrent() -> (tempfile::TempDir, Welt) {
    let (dir, pool) = lifeline_hub::db::test_pool_datei().await;
    let (app, pool, live) =
        setup_mit_optionen_auf(pool, lifeline_hub::app::RouterOptionen::default()).await;
    (dir, welt_from(app, pool, live).await)
}

async fn welt_from(app: axum::Router, pool: sqlx::SqlitePool, live: LiveHub) -> Welt {
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anna = mitglied_mit_funktion(&app, &admin, einsatz, "Annika A.", "annika", "s3").await;
    let bert = mitglied_mit_funktion(&app, &admin, einsatz, "Bertram B.", "bertram", "s2").await;
    let anna_cookie = login_cookie(&app, "annika", "annikapw1").await;
    let bert_cookie = login_cookie(&app, "bertram", "bertrampw1").await;
    Welt {
        app,
        pool,
        live,
        admin,
        einsatz,
        anna,
        anna_cookie,
        bert,
        bert_cookie,
    }
}

impl Welt {
    pub(crate) fn pfad(&self, rest: &str) -> String {
        format!("/api/incidents/{}/{rest}", self.einsatz)
    }

    pub(crate) async fn anlegen(&self, einsatz: i64, rest: &str, body: Value) -> Value {
        let (s, v) = anfrage(
            &self.app,
            "POST",
            &format!("/api/incidents/{einsatz}/{rest}"),
            &self.admin,
            Some(&body.to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{rest}: {v}");
        v
    }

    /// Auftrag im Einsatz als `(id, lfd_nr)`.
    pub(crate) async fn auftrag(&self, einsatz: i64) -> (i64, i64) {
        let v = self
            .anlegen(
                einsatz,
                "tasks",
                json!({
                    "auftrag_text": "Sandsäcke zum Deich bringen",
                    "empfaenger": [{ "empfaenger_typ": "funktion", "funktion_text": "Bauhof" }],
                }),
            )
            .await;
        (v["id"].as_i64().unwrap(), v["lfd_nr"].as_i64().unwrap())
    }

    /// Meldung im Einsatz als `(id, lfd_nr)`.
    pub(crate) async fn meldung(&self) -> (i64, i64) {
        let v = self
            .anlegen(
                self.einsatz,
                "reports",
                json!({
                    "absender": "Florian Nord 1",
                    "meldeweg": "funk",
                    "inhalt": "Deich bei km 3 instabil",
                    "ereigniszeit": "2026-06-12 09:00:00",
                }),
            )
            .await;
        (v["id"].as_i64().unwrap(), v["lfd_nr"].as_i64().unwrap())
    }

    pub(crate) async fn person(&self) -> i64 {
        person_anlegen(
            &self.app,
            &self.admin,
            self.einsatz,
            r#"{"status":"vermisst","name":"Mustermann"}"#,
        )
        .await
    }

    pub(crate) async fn abloesung(&self, einheit: &str) -> i64 {
        let e = einheit_bilden(&self.app, &self.admin, self.einsatz, einheit).await;
        let beginn = (Utc::now() - Duration::hours(1)).format("%Y-%m-%dT%H:%M:%SZ");
        self.anlegen(
            self.einsatz,
            "reliefs",
            json!({ "einheit_id": e, "beginn_at": beginn.to_string(), "rhythmus_minuten": 240 }),
        )
        .await["id"]
            .as_i64()
            .unwrap()
    }

    async fn uebernehmen(&self, cookie: &str, typ: &str, id: i64) -> (StatusCode, Value) {
        anfrage(
            &self.app,
            "POST",
            &self.pfad("takeovers"),
            cookie,
            Some(&json!({ "reference_type": typ, "reference_id": id }).to_string()),
        )
        .await
    }

    /// Übernimmt und liefert die Antwort.
    pub(crate) async fn uebernommen(&self, cookie: &str, typ: &str, id: i64) -> Value {
        let (s, v) = self.uebernehmen(cookie, typ, id).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    async fn verlaengern(&self, cookie: &str, id: i64, minuten: i64) -> (StatusCode, Value) {
        anfrage(
            &self.app,
            "POST",
            &self.pfad(&format!("takeovers/{id}/extend")),
            cookie,
            Some(&json!({ "minutes": minuten }).to_string()),
        )
        .await
    }

    pub(crate) async fn zurueckgeben(&self, cookie: &str, id: i64) -> (StatusCode, Value) {
        anfrage(
            &self.app,
            "POST",
            &self.pfad(&format!("takeovers/{id}/return")),
            cookie,
            None,
        )
        .await
    }

    async fn liste(&self, cookie: &str) -> Vec<Value> {
        let (s, v) = anfrage(&self.app, "GET", &self.pfad("takeovers"), cookie, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v.as_array().unwrap().clone()
    }

    pub(crate) async fn etb(&self) -> Vec<String> {
        system_etb_inhalte(&self.app, &self.admin, self.einsatz).await
    }

    async fn etb_mit(&self, teil: &str) -> usize {
        self.etb().await.iter().filter(|t| t.contains(teil)).count()
    }

    pub(crate) async fn frist_setzen(&self, id: i64, frist: &str) {
        sqlx::query("UPDATE uebernahme SET frist_at = ? WHERE id = ?")
            .bind(frist)
            .bind(id)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn ablaufen(&self, id: i64) {
        let frist = zeit::formatiere_utc(Utc::now() - Duration::minutes(1));
        self.frist_setzen(id, &frist).await;
    }

    pub(crate) async fn beendet(&self, id: i64) -> bool {
        sqlx::query_scalar::<_, Option<String>>("SELECT beendet_at FROM uebernahme WHERE id = ?")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .unwrap()
            .is_some()
    }

    pub(crate) async fn bearbeiter(&self, meldung: i64) -> Option<i64> {
        sqlx::query_scalar("SELECT bearbeiter_id FROM meldung WHERE id = ?")
            .bind(meldung)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }

    pub(crate) async fn zuweisen(&self, meldung: i64, bearbeiter: Option<i64>) {
        let (s, v) = anfrage(
            &self.app,
            "POST",
            &self.pfad(&format!("reports/{meldung}/assign")),
            &self.admin,
            Some(&json!({ "bearbeiter_id": bearbeiter }).to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }

    /// Gibt einem Mitglied eine eigene Rolle mit genau diesen Rechten.
    async fn eigene_rolle(&self, benutzer: i64, rechte: &[&str]) {
        sqlx::query(
            "UPDATE einsatz_mitgliedschaft SET einsatz_rolle = 'beobachter', rolle_id = 999, \
             rolle_name = 'Zuschnitt', fuehrungsfunktion = NULL, rechte = ? \
             WHERE einsatz_id = ? AND benutzer_id = ?",
        )
        .bind(serde_json::to_string(rechte).unwrap())
        .bind(self.einsatz)
        .bind(benutzer)
        .execute(&self.pool)
        .await
        .unwrap();
    }
}

pub(crate) fn id(v: &Value) -> i64 {
    v["id"].as_i64().unwrap()
}

fn zeitpunkt(v: &Value) -> DateTime<Utc> {
    zeit::parse_utc(v.as_str().unwrap()).unwrap()
}

/// Liegt `t` höchstens fünf Sekunden neben „jetzt + `minuten`“?
fn in_minuten(t: DateTime<Utc>, minuten: i64) -> bool {
    (t - Utc::now() - Duration::minutes(minuten))
        .num_seconds()
        .abs()
        <= 5
}

/// Beide Anfragen laufen, bevor eine schreibt: eine fremde Verbindung hält die Schreibsperre, bis
/// beide an ihr warten.
#[tokio::test]
async fn der_erste_gewinnt() {
    let (_dir, w) = welt_concurrent().await;
    funktion_setzen(
        &w.app,
        &w.admin,
        w.einsatz,
        w.bert,
        "fuehrungspersonal",
        Some("s3"),
    )
    .await;
    let (auftrag, nr) = w.auftrag(w.einsatz).await;

    let sperre = w.pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    let beide = async {
        tokio::join!(
            w.uebernehmen(&w.anna_cookie, "auftrag", auftrag),
            w.uebernehmen(&w.bert_cookie, "auftrag", auftrag),
        )
    };
    tokio::pin!(beide);
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(500), &mut beide)
            .await
            .is_err(),
        "beide Anfragen warten an der Schreibsperre"
    );
    sperre.rollback().await.unwrap();
    let (a, b) = beide.await;
    let (gewonnen, verloren) = if a.0 == StatusCode::CREATED {
        (a, b)
    } else {
        (b, a)
    };
    assert_eq!(gewonnen.0, StatusCode::CREATED, "{}", gewonnen.1);
    assert_eq!(verloren.0, StatusCode::CONFLICT, "{}", verloren.1);

    let v = &gewonnen.1;
    assert_eq!(v["reference_type"], "auftrag");
    assert_eq!(v["reference_id"], auftrag);
    assert_eq!(v["role"], "S3");
    assert_eq!(v["mine"], true);
    assert!(in_minuten(zeitpunkt(&v["until"]), 15), "{v}");

    // Uhrzeit in der Darstellung des Einsatzes (Vorgabe taktisch, Europe/Berlin).
    let uhrzeit = zeitpunkt(&v["since"])
        .with_timezone(&chrono_tz::Europe::Berlin)
        .format("%H%M")
        .to_string();
    let text = verloren.1["error"].as_str().unwrap();
    assert!(text.contains("S3") && text.contains(&uhrzeit), "{text}");

    assert_eq!(w.etb_mit(&format!("S3 übernimmt Auftrag {nr}")).await, 1);
    let zeilen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uebernahme")
        .fetch_one(&w.pool)
        .await
        .unwrap();
    assert_eq!(zeilen, 1);
}

/// Kein stilles Verlängern: auch wer selbst übernommen hat, bekommt 409.
#[tokio::test]
async fn zweites_uebernehmen_derselben_person_ist_409() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let v = w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await;
    let frist = zeit::formatiere_utc(Utc::now() + Duration::minutes(3));
    w.frist_setzen(id(&v), &frist).await;

    let (s, f) = w.uebernehmen(&w.anna_cookie, "auftrag", auftrag).await;
    assert_eq!(s, StatusCode::CONFLICT, "{f}");
    assert_eq!(w.liste(&w.anna_cookie).await[0]["until"], frist.as_str());
}

#[tokio::test]
async fn liste_nennt_stelle_name_zeit_und_ob_die_eigene() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let v = w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await;

    let fremd = w.liste(&w.bert_cookie).await;
    assert_eq!(
        fremd,
        vec![json!({
            "id": id(&v),
            "reference_type": "auftrag",
            "reference_id": auftrag,
            "role": "S3",
            "user_name": "Annika A.",
            "since": v["since"],
            "until": v["until"],
            "mine": false,
        })]
    );
    assert_eq!(w.liste(&w.anna_cookie).await[0]["mine"], true);
}

/// Die vier Bezüge: je ein ETB-Eintrag mit Nummer (Ablösung: Einheit) und das vorhandene
/// Live-Ereignis des Bezugs, dazu der Eintrag selbst als `etb`.
#[tokio::test]
async fn jeder_bezug_schreibt_etb_und_sendet_sein_ereignis() {
    let w = welt().await;
    let (auftrag, auftrag_nr) = w.auftrag(w.einsatz).await;
    let (meldung, meldung_nr) = w.meldung().await;
    let person = w.person().await;
    let abloesung = w.abloesung("Florian 1").await;

    for (typ, bezug, was) in [
        ("auftrag", auftrag, format!("Auftrag {auftrag_nr}")),
        ("meldung", meldung, format!("Meldung {meldung_nr}")),
        ("person", person, "Person R-001".to_string()),
        (
            "abloesung",
            abloesung,
            "Ablösung von «Florian 1»".to_string(),
        ),
    ] {
        let mut rx = w.live.abonniere(w.einsatz);
        let v = w.uebernommen(&w.anna_cookie, typ, bezug).await;
        let warten = std::time::Duration::from_secs(2);
        recv_until_tag(&mut rx, "etb", warten).await;
        recv_until_tag(&mut rx, typ, warten).await;
        assert_eq!(w.etb_mit(&format!("S3 übernimmt {was}")).await, 1, "{typ}");

        let mut rx = w.live.abonniere(w.einsatz);
        let (s, f) = w.verlaengern(&w.anna_cookie, id(&v), 30).await;
        assert_eq!(s, StatusCode::OK, "{f}");
        recv_until_tag(&mut rx, "etb", warten).await;
        recv_until_tag(&mut rx, typ, warten).await;

        let mut rx = w.live.abonniere(w.einsatz);
        let (s, f) = w.zurueckgeben(&w.anna_cookie, id(&v)).await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{f}");
        recv_until_tag(&mut rx, "etb", warten).await;
        recv_until_tag(&mut rx, typ, warten).await;
        for text in [
            format!("S3 bleibt 30 Minuten an {was}"),
            format!("S3 gibt {was} zurück"),
        ] {
            assert_eq!(w.etb_mit(&text).await, 1, "{text}: {:?}", w.etb().await);
        }
    }
    assert!(w.liste(&w.admin).await.is_empty());
    assert!(
        w.etb().await.iter().all(|t| !t.contains("Mustermann")),
        "nur Nummern, kein Name"
    );
}

/// Ohne Funktion im Einsatz steht „ohne Stelle“.
#[tokio::test]
async fn ohne_funktion_steht_ohne_stelle() {
    let w = welt().await;
    let carl = benutzer_anlegen(&w.app, &w.admin, "carlotta", "keine").await;
    rolle_setzen(&w.app, &w.admin, w.einsatz, carl, "fuehrungspersonal").await;
    let cookie = login_cookie(&w.app, "carlotta", "carlottapw1").await;
    let (auftrag, nr) = w.auftrag(w.einsatz).await;

    let v = w.uebernommen(&cookie, "auftrag", auftrag).await;
    assert_eq!(v["role"], "ohne Stelle");
    assert_eq!(
        w.etb_mit(&format!("Auftrag {nr} übernommen (ohne Stelle)"))
            .await,
        1
    );
    let (s, f) = w.uebernehmen(&w.anna_cookie, "auftrag", auftrag).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(f["error"].as_str().unwrap().contains("ohne Stelle"), "{f}");

    // Die Dauer zählt ab jetzt, nicht zusätzlich zur laufenden Frist.
    let (s, f) = w.verlaengern(&cookie, id(&v), 30).await;
    assert_eq!(s, StatusCode::OK, "{f}");
    let text = format!("Auftrag {nr} für 30 Minuten ab jetzt übernommen (ohne Stelle)");
    assert_eq!(w.etb_mit(&text).await, 1, "{:?}", w.etb().await);
}

#[tokio::test]
async fn verlaengern_nur_15_30_60() {
    let w = welt().await;
    let (auftrag, nr) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);

    for minuten in [0, -15, 14, 45, 61, 1440] {
        let (s, v) = w.verlaengern(&w.anna_cookie, u, minuten).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{minuten}: {v}");
    }
    // 60 vor 15: „ab jetzt“ heißt, dass eine kürzere Wahl die längere ersetzt.
    for minuten in [60, 30, 15] {
        let (s, v) = w.verlaengern(&w.anna_cookie, u, minuten).await;
        assert_eq!(s, StatusCode::OK, "{minuten}: {v}");
        assert!(in_minuten(zeitpunkt(&v["until"]), minuten), "{v}");
        assert_eq!(w.liste(&w.bert_cookie).await[0]["until"], v["until"]);
        assert_eq!(
            w.etb_mit(&format!("S3 bleibt {minuten} Minuten an Auftrag {nr}"))
                .await,
            1
        );
    }

    // Nur wer übernommen hat, auch nicht die Einsatzleitung.
    for cookie in [&w.bert_cookie, &w.admin] {
        let (s, v) = w.verlaengern(cookie, u, 30).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
}

#[tokio::test]
async fn zurueckgeben_darf_wer_uebernommen_hat_oder_die_einsatzleitung() {
    let w = welt().await;
    let (auftrag, nr) = w.auftrag(w.einsatz).await;

    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let (s, v) = w.zurueckgeben(&w.bert_cookie, u).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert!(!w.beendet(u).await);
    let (s, _) = w.zurueckgeben(&w.anna_cookie, u).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert!(w.liste(&w.anna_cookie).await.is_empty());
    assert_eq!(w.etb_mit(&format!("S3 gibt Auftrag {nr} zurück")).await, 1);

    // Danach ist der Auftrag wieder frei, und die Einsatzleitung kann ihn lösen.
    let u2 = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let (s, _) = w.zurueckgeben(&w.admin, u2).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(
        w.etb_mit(&format!("EL gibt Auftrag {nr} zurück, übernommen hatte S3"))
            .await,
        1
    );

    // Auch wer die Funktion EL trägt, ohne den Einsatz zu verwalten.
    funktion_setzen(
        &w.app,
        &w.admin,
        w.einsatz,
        w.bert,
        "fuehrungspersonal",
        Some("el"),
    )
    .await;
    let u3 = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let (s, v) = w.zurueckgeben(&w.bert_cookie, u3).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    // Beendet ist beendet.
    for (s, v) in [
        w.zurueckgeben(&w.anna_cookie, u2).await,
        w.verlaengern(&w.anna_cookie, u2, 15).await,
    ] {
        assert_eq!(s, StatusCode::CONFLICT, "{v}");
    }
}

/// Eine Übernahme mit vergangener Frist gilt nicht mehr, auch bevor der Takt sie beendet.
#[tokio::test]
async fn abgelaufene_uebernahme_gilt_nicht_mehr() {
    let w = welt().await;
    let (auftrag, nr) = w.auftrag(w.einsatz).await;
    let alt = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    w.ablaufen(alt).await;

    assert!(w.liste(&w.anna_cookie).await.is_empty());
    let (s, v) = w.verlaengern(&w.anna_cookie, alt, 30).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = w.zurueckgeben(&w.anna_cookie, alt).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(!w.beendet(alt).await);

    let vorher = w.etb().await.len();
    let neu = w.uebernommen(&w.bert_cookie, "auftrag", auftrag).await;
    assert_eq!(neu["role"], "S2");
    assert!(
        w.beendet(alt).await,
        "der neue POST beendet die abgelaufene"
    );
    assert_eq!(w.liste(&w.anna_cookie).await.len(), 1);
    // Der Ablauf selbst steht nicht im Tagebuch (Spec, Regel 18).
    assert_eq!(w.etb().await.len(), vorher + 1);
    assert_eq!(w.etb_mit(&format!("S2 übernimmt Auftrag {nr}")).await, 1);
}

/// Je Bezugsart: wer nur ihr Modul liest, sieht genau sie; wer es als einziges nicht liest, sieht
/// die drei anderen.
#[tokio::test]
async fn ohne_leserecht_fehlt_der_eintrag() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let (meldung, _) = w.meldung().await;
    let bezuege = [
        ("meldung", "module:meldungen:read", meldung),
        ("auftrag", "module:auftraege:read", auftrag),
        (
            "abloesung",
            "module:abloesung:read",
            w.abloesung("Florian 1").await,
        ),
        ("person", "module:personen:read", w.person().await),
    ];
    for (typ, _, bezug) in bezuege {
        w.uebernommen(&w.anna_cookie, typ, bezug).await;
    }
    let sichtbar = || async {
        w.liste(&w.bert_cookie)
            .await
            .iter()
            .map(|u| u["reference_type"].as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    let alle = bezuege.map(|(typ, _, _)| typ);
    assert_eq!(sichtbar().await, alle);

    for (typ, recht, _) in bezuege {
        w.eigene_rolle(w.bert, &[recht]).await;
        assert_eq!(sichtbar().await, [typ], "nur {recht}");

        let uebrige: Vec<_> = bezuege.iter().filter(|b| b.0 != typ).collect();
        let rechte: Vec<&str> = uebrige.iter().map(|b| b.1).collect();
        w.eigene_rolle(w.bert, &rechte).await;
        let erwartet: Vec<&str> = uebrige.iter().map(|b| b.0).collect();
        assert_eq!(sichtbar().await, erwartet, "ohne {recht}");
    }
}

#[tokio::test]
async fn ohne_schreibrecht_403() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let (meldung, _) = w.meldung().await;

    rolle_setzen(&w.app, &w.admin, w.einsatz, w.bert, "beobachter").await;
    let (s, v) = w.uebernehmen(&w.bert_cookie, "auftrag", auftrag).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Beobachter: {v}");

    // Schreibrecht an Meldungen reicht nicht für einen Auftrag; am fremden Modul verrät der
    // Server auch nicht, ob es den Bezug gibt.
    w.eigene_rolle(
        w.bert,
        &[
            "module:meldungen:read",
            "module:meldungen:write",
            "module:auftraege:read",
        ],
    )
    .await;
    for bezug in [auftrag, 999_999] {
        let (s, v) = w.uebernehmen(&w.bert_cookie, "auftrag", bezug).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
    let u = id(&w.uebernommen(&w.bert_cookie, "meldung", meldung).await);

    // Wer das Schreibrecht danach verliert, verlängert nicht mehr und gibt nicht mehr zurück.
    w.eigene_rolle(
        w.bert,
        &[
            "module:meldungen:read",
            "module:auftraege:read",
            "module:auftraege:write",
        ],
    )
    .await;
    let (s, v) = w.verlaengern(&w.bert_cookie, u, 15).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    let (s, v) = w.zurueckgeben(&w.bert_cookie, u).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    let auftraege: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM uebernahme WHERE bezug_typ = 'auftrag'")
            .fetch_one(&w.pool)
            .await
            .unwrap();
    assert_eq!(auftraege, 0);
}

/// F6: Übernehmen setzt den Bearbeiter, Zurückgeben leert ihn, aber nur den eigenen.
#[tokio::test]
async fn meldung_traegt_den_bearbeiter_mit() {
    let w = welt().await;
    let (meldung, _) = w.meldung().await;

    let u = id(&w.uebernommen(&w.anna_cookie, "meldung", meldung).await);
    assert_eq!(w.bearbeiter(meldung).await, Some(w.anna));
    let (s, _) = w.zurueckgeben(&w.anna_cookie, u).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(w.bearbeiter(meldung).await, None);

    // Ist inzwischen ein anderer eingetragen, bleibt er beim Zurückgeben.
    let u = id(&w.uebernommen(&w.anna_cookie, "meldung", meldung).await);
    sqlx::query("UPDATE meldung SET bearbeiter_id = ? WHERE id = ?")
        .bind(w.bert)
        .bind(meldung)
        .execute(&w.pool)
        .await
        .unwrap();
    let (s, _) = w.zurueckgeben(&w.anna_cookie, u).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(w.bearbeiter(meldung).await, Some(w.bert));

    // Gibt die Einsatzleitung zurück, geht der Bearbeiter dessen, der übernommen hatte.
    let u = id(&w.uebernommen(&w.anna_cookie, "meldung", meldung).await);
    assert_eq!(w.bearbeiter(meldung).await, Some(w.anna));
    let (s, _) = w.zurueckgeben(&w.admin, u).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(w.bearbeiter(meldung).await, None);
}

/// F6: Wer auf der alten Meldungsseite zuweist oder freigibt, beendet die Übernahme.
#[tokio::test]
async fn alte_zuweisung_beendet_die_uebernahme() {
    let w = welt().await;
    let (meldung, _) = w.meldung().await;
    let (andere, _) = w.meldung().await;
    let bleibt = id(&w.uebernommen(&w.anna_cookie, "meldung", andere).await);
    // Ein Auftrag mit derselben Kennung wie die Meldung ist ein anderer Bezug.
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    assert_eq!(auftrag, meldung);
    let auftrag_u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);

    for ziel in [Some(w.bert), None] {
        let u = id(&w.uebernommen(&w.anna_cookie, "meldung", meldung).await);
        w.zuweisen(meldung, ziel).await;
        assert!(w.beendet(u).await, "{ziel:?}");
        assert_eq!(w.bearbeiter(meldung).await, ziel);
    }
    assert!(!w.beendet(bleibt).await);
    assert!(!w.beendet(auftrag_u).await);
}

#[tokio::test]
async fn unbekannter_bezugstyp_ist_400() {
    let w = welt().await;
    let (s, v) = w.uebernehmen(&w.anna_cookie, "schaden", 1).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

#[tokio::test]
async fn fremder_bezug_und_fremde_uebernahme_sind_404() {
    let w = welt().await;
    let anderer = einsatz_anlegen(&w.app, &w.admin).await;
    let (fremd, _) = w.auftrag(anderer).await;
    let (eigen, _) = w.auftrag(w.einsatz).await;

    for (typ, bezug) in [
        ("auftrag", fremd),
        ("auftrag", 999_999),
        ("meldung", 999_999),
        ("person", 999_999),
        ("abloesung", 999_999),
    ] {
        let (s, v) = w.uebernehmen(&w.admin, typ, bezug).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{typ} {bezug}: {v}");
    }

    // Übernahme des eigenen Einsatzes über den anderen Einsatz angesprochen.
    let u = id(&w.uebernommen(&w.admin, "auftrag", eigen).await);
    for (rest, body) in [("extend", Some(r#"{"minutes":30}"#)), ("return", None)] {
        let (s, v) = anfrage(
            &w.app,
            "POST",
            &format!("/api/incidents/{anderer}/takeovers/{u}/{rest}"),
            &w.admin,
            body,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{rest}: {v}");
    }
    assert!(!w.beendet(u).await);
    assert_eq!(
        w.verlaengern(&w.admin, 999_999, 30).await.0,
        StatusCode::NOT_FOUND
    );

    // Ohne Mitgliedschaft im anderen Einsatz ist auch die Liste zu.
    let (s, _) = anfrage(
        &w.app,
        "GET",
        &format!("/api/incidents/{anderer}/takeovers"),
        &w.anna_cookie,
        None,
    )
    .await;
    assert_ne!(s, StatusCode::OK);
}

#[tokio::test]
async fn abgeschlossener_einsatz_lehnt_ab() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let (zweiter, _) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.admin, "auftrag", auftrag).await);
    let (s, v) = anfrage(&w.app, "POST", &w.pfad("close"), &w.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    for (s, v) in [
        w.uebernehmen(&w.admin, "auftrag", zweiter).await,
        w.verlaengern(&w.admin, u, 30).await,
        w.zurueckgeben(&w.admin, u).await,
    ] {
        assert_eq!(s, StatusCode::CONFLICT, "{v}");
        assert!(
            v["error"].as_str().unwrap().contains("abgeschlossen"),
            "{v}"
        );
    }
}

/// Ein gekoppeltes Gerät ist keine Stelle, die etwas übernimmt: die Routen stehen in keiner
/// Routenliste einer Ansicht.
#[tokio::test]
async fn geraet_bekommt_403() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let v = w
        .anlegen(
            w.einsatz,
            "devices",
            json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
        )
        .await;
    let resp = w
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/devices/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "code": v["code"]["code"] }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let geraet = resp.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let _ = to_bytes(resp.into_body(), usize::MAX).await;

    let (s, _) = anfrage(&w.app, "GET", &w.pfad("takeovers"), &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = w.uebernehmen(&geraet, "auftrag", auftrag).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// Am Spiegel führt die andere Instanz: lesen ja, übernehmen nein, und kein ETB-Eintrag bleibt.
#[tokio::test]
async fn spiegel_lehnt_ab() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let (zweiter, _) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let vorher = w.etb().await;
    let e = w.einsatz;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO spiegel_uebernahme (id) VALUES (1); \
         INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({e}, 'fremd/{e}'); \
         DELETE FROM spiegel_uebernahme"
    )))
    .execute(&w.pool)
    .await
    .unwrap();

    for (s, v) in [
        w.uebernehmen(&w.anna_cookie, "auftrag", zweiter).await,
        w.verlaengern(&w.anna_cookie, u, 30).await,
        w.zurueckgeben(&w.anna_cookie, u).await,
    ] {
        assert_eq!(s, StatusCode::CONFLICT, "{v}");
    }
    assert_eq!(w.liste(&w.anna_cookie).await.len(), 1);
    assert_eq!(w.etb().await, vorher);

    // Schon die Tabelle selbst ist geschützt, nicht erst der ETB-Eintrag derselben Transaktion.
    for sql in [
        "UPDATE uebernahme SET frist_at = frist_at",
        "DELETE FROM uebernahme",
        "INSERT INTO uebernahme (einsatz_id, bezug_typ, bezug_id, benutzer_id, stelle, \
         uebernommen_at, frist_at) SELECT einsatz_id, 'person', 1, benutzer_id, stelle, \
         uebernommen_at, frist_at FROM uebernahme",
    ] {
        let f = sqlx::query(sql).execute(&w.pool).await.unwrap_err();
        assert!(f.to_string().contains("einsatz_ist_spiegel"), "{sql}: {f}");
    }
}

#[tokio::test]
async fn schwaerzung_behaelt_nummern_und_zeiten() {
    type Zeile = (String, i64, i64, String, String, String, Option<String>);
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let (s, _) = w.zurueckgeben(&w.anna_cookie, u).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let lesen = || async {
        sqlx::query_as::<_, Zeile>(
            "SELECT bezug_typ, bezug_id, benutzer_id, stelle, uebernommen_at, frist_at, \
             beendet_at FROM uebernahme",
        )
        .fetch_all(&w.pool)
        .await
        .unwrap()
    };
    let vorher = lesen().await;
    assert_eq!(vorher.len(), 1);

    let (s, v) = anfrage(&w.app, "POST", &w.pfad("close"), &w.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE einsatz SET geloescht_at = '2020-01-01 00:00:00' WHERE id = ?")
        .bind(w.einsatz)
        .execute(&w.pool)
        .await
        .unwrap();
    assert!(lifeline_hub::einsatz::repo::schwaerze_einsatz(
        &w.pool,
        w.einsatz,
        "2030-01-01 00:00:00"
    )
    .await
    .unwrap());
    assert_eq!(lesen().await, vorher);
}

/// Die Rücknahme eines Vollzugs löscht die Folgeschicht; SQLite kann ihre Kennung neu vergeben.
/// Ihre Übernahmen, auch schon beendete, gehen mit ihr: sonst gälte die nächste Schicht als schon
/// übernommen, und am Spiegel fehlte der Bezug. Den Nachweis trägt das ETB.
#[tokio::test]
async fn gestrichene_abloesung_beendet_die_uebernahme() {
    let w = welt().await;
    let schicht = w.abloesung("Florian 1").await;
    let bleibt = id(&w.uebernommen(&w.anna_cookie, "abloesung", schicht).await);
    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 2").await;
    let vollzug = w.pfad(&format!("reliefs/{schicht}/execution"));
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &vollzug,
        &w.admin,
        Some(&json!({ "abloeser_ids": [abloeser] }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let folge: i64 = sqlx::query_scalar("SELECT id FROM einsatz_abloesung WHERE einheit_id = ?")
        .bind(abloeser)
        .fetch_one(&w.pool)
        .await
        .unwrap();
    // Ein Auftrag mit derselben Kennung wie die Folgeschicht ist ein anderer Bezug.
    let mut auftrag = 0;
    while auftrag < folge {
        auftrag = w.auftrag(w.einsatz).await.0;
    }
    assert_eq!(auftrag, folge);
    let auftrag_u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let zurueck = id(&w.uebernommen(&w.anna_cookie, "abloesung", folge).await);
    let (s, v) = w.zurueckgeben(&w.anna_cookie, zurueck).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    w.uebernommen(&w.anna_cookie, "abloesung", folge).await;

    let (s, v) = anfrage(&w.app, "POST", &format!("{vollzug}/undo"), &w.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let uebrig: Vec<i64> = sqlx::query_scalar("SELECT id FROM uebernahme ORDER BY id")
        .fetch_all(&w.pool)
        .await
        .unwrap();
    assert_eq!(uebrig, [bleibt, auftrag_u]);
    assert!(!w.beendet(bleibt).await);
    let text = "S3 übernimmt Ablösung von «Florian 2»";
    assert_eq!(w.etb_mit(text).await, 2, "{:?}", w.etb().await);
}

/// `touch_tx`: jede Handlung am Bezug hebt die Frist auf mindestens 15 Minuten, verkürzt nie und
/// belebt nichts wieder. Welche Schreibwege es rufen, prüft `tests/uebernahme_ablauf.rs`.
#[tokio::test]
async fn handlung_setzt_die_frist_auf_mindestens_15_minuten() {
    let w = welt().await;
    let (auftrag, _) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", auftrag).await);
    let jetzt = Utc::now();
    let plus = |m: i64| zeit::formatiere_utc(jetzt + Duration::minutes(m));
    let beruehren = |einsatz: i64, typ: UebernahmeBezugTyp| {
        let (pool, j) = (w.pool.clone(), plus(0));
        async move {
            let mut conn = pool.acquire().await.unwrap();
            repo::touch_tx(&mut conn, einsatz, typ, auftrag, &j)
                .await
                .unwrap();
        }
    };
    let frist = || async {
        sqlx::query_scalar::<_, String>("SELECT frist_at FROM uebernahme WHERE id = ?")
            .bind(u)
            .fetch_one(&w.pool)
            .await
            .unwrap()
    };

    w.frist_setzen(u, &plus(2)).await;
    beruehren(w.einsatz, UebernahmeBezugTyp::Meldung).await;
    beruehren(w.einsatz + 1, UebernahmeBezugTyp::Auftrag).await;
    assert_eq!(frist().await, plus(2), "anderer Bezug, anderer Einsatz");
    beruehren(w.einsatz, UebernahmeBezugTyp::Auftrag).await;
    assert_eq!(frist().await, plus(15));

    w.frist_setzen(u, &plus(60)).await;
    beruehren(w.einsatz, UebernahmeBezugTyp::Auftrag).await;
    assert_eq!(frist().await, plus(60), "verkürzt nie");

    w.frist_setzen(u, &plus(0)).await;
    beruehren(w.einsatz, UebernahmeBezugTyp::Auftrag).await;
    assert_eq!(frist().await, plus(0), "abgelaufen bleibt abgelaufen");

    w.frist_setzen(u, &plus(2)).await;
    sqlx::query("UPDATE uebernahme SET beendet_at = ? WHERE id = ?")
        .bind(plus(0))
        .bind(u)
        .execute(&w.pool)
        .await
        .unwrap();
    beruehren(w.einsatz, UebernahmeBezugTyp::Auftrag).await;
    assert_eq!(frist().await, plus(2), "beendet bleibt beendet");
}
