//! „Gesehen“, „erledigt“ und „ruft wieder“ (Spec Lebenslinie, Regeln 21 und 22): Gesehen gilt nur
//! für das eigene Konto, erledigt ist ein Alarm für alle, sobald seine Ursache weg ist, und nach
//! dem Ende einer Übernahme ohne Handlung ruft er wieder. Dazu, welche Schreibwege die Frist einer
//! Übernahme neu setzen.

use axum::http::StatusCode;
use chrono::{DateTime, Duration, DurationRound, Utc};
use lifeline_hub::benachrichtigung::{
    alarm, melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use lifeline_hub::erinnerung::scheduler::tick_einmal;
use lifeline_hub::live::LiveNachricht;
use lifeline_hub::uebernahme::{ablauf, UebernahmeBezugTyp};
use lifeline_hub::zeit;
use serde_json::{json, Value};
use tokio::sync::broadcast::Receiver;

use crate::common;
use crate::uebernahme::{id, welt, Welt};
use common::{anfrage, einheit_bilden, multipart_post, person_anlegen, png_bytes};

/// Alarmzeile: (Kennung, Empfänger, quittiert_at, erledigt_at).
type Zeile = (i64, i64, Option<String>, Option<String>);

/// Ein Schreibweg an einem Bezug: Name, Bezugsart, Kennung, Methode, Pfad im Einsatz, Rumpf. Die
/// Methode [`UPLOAD`] legt ein Bild als Datei ab.
type Weg = (
    &'static str,
    &'static str,
    i64,
    &'static str,
    String,
    Option<Value>,
);

const UPLOAD: &str = "UPLOAD";

fn vor(minuten: i64) -> DateTime<Utc> {
    Utc::now() - Duration::minutes(minuten)
}

async fn senden(w: &Welt, name: &str, methode: &str, rest: &str, body: Option<&Value>) -> Value {
    let body = body.map(Value::to_string);
    let pfad = w.pfad(rest);
    let (s, v) = if methode == UPLOAD {
        let bild = png_bytes(4, 4);
        multipart_post(&w.app, &pfad, &w.admin, Some(("bild.png", &bild)), &[]).await
    } else {
        anfrage(&w.app, methode, &pfad, &w.admin, body.as_deref()).await
    };
    assert!(s.is_success(), "{name}: {s} {v}");
    v
}

/// Als Einsatzleitung erfasste Sofortmeldung, noch in ihrer Bestätigungsfrist.
async fn sofortmeldung(w: &Welt) -> i64 {
    id(&w
        .anlegen(
            w.einsatz,
            "reports",
            json!({
                "absender": "Florian Nord 1",
                "meldeweg": "funk",
                "inhalt": "MANV am Deich",
                "meldungsart": "sofortmeldung",
                "ereigniszeit": "2026-06-12 09:00:00",
                "bestaetigung_frist_min": 60,
            }),
        )
        .await)
}

/// Auftrag an S3 (Anna) und S2 (Bert), dessen Frist vor einer Stunde ablief; der Takt hat ihn
/// gemeldet. Liefert die Kennung und die der Empfängerzeilen.
async fn ueberfaelliger_auftrag(w: &Welt) -> (i64, Vec<i64>) {
    let v = w
        .anlegen(
            w.einsatz,
            "tasks",
            json!({
                "auftrag_text": "Sandsäcke zum Deich bringen",
                "frist_at": zeit::formatiere_utc(vor(60)),
                "empfaenger": [
                    { "empfaenger_typ": "funktion", "funktion": "s3" },
                    { "empfaenger_typ": "funktion", "funktion": "s2" },
                ],
            }),
        )
        .await;
    takt(w, Utc::now()).await;
    let zeilen = v["empfaenger"].as_array().unwrap().iter().map(id).collect();
    (id(&v), zeilen)
}

/// Schicht mit vier Stunden Länge, seit einer Stunde fällig, vom Takt noch nicht gemeldet.
async fn faellige_schicht(w: &Welt, einheit: &str, beginn: DateTime<Utc>) -> i64 {
    let e = einheit_bilden(&w.app, &w.admin, w.einsatz, einheit).await;
    id(&w
        .anlegen(
            w.einsatz,
            "reliefs",
            json!({
                "einheit_id": e,
                "beginn_at": beginn.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
                "rhythmus_minuten": 240,
            }),
        )
        .await)
}

async fn takt(w: &Welt, jetzt: DateTime<Utc>) {
    tick_einmal(&w.pool, &w.live, jetzt).await;
}

/// Die Alarme der Art `art` zu `bezug`, nach Kennung.
async fn alarme(w: &Welt, art: &str, bezug: i64) -> Vec<Zeile> {
    sqlx::query_as(
        "SELECT id, benutzer_id, quittiert_at, erledigt_at FROM benachrichtigung \
         WHERE art = ? AND bezug_id = ? AND stufe = 'alarm' ORDER BY id",
    )
    .bind(art)
    .bind(bezug)
    .fetch_all(&w.pool)
    .await
    .unwrap()
}

/// Es gibt Zeilen, und keine ist erledigt.
fn offen(zeilen: &[Zeile]) -> bool {
    !zeilen.is_empty() && zeilen.iter().all(|z| z.3.is_none())
}

/// Es gibt Zeilen, und alle sind erledigt.
fn erledigt(zeilen: &[Zeile]) -> bool {
    !zeilen.is_empty() && zeilen.iter().all(|z| z.3.is_some())
}

/// Die Zeile des Alarms, die `benutzer` gehört.
async fn alarm_von(w: &Welt, art: &str, bezug: i64, benutzer: i64) -> Zeile {
    let zeilen = alarme(w, art, bezug).await;
    zeilen
        .iter()
        .find(|z| z.1 == benutzer)
        .unwrap_or_else(|| panic!("{art}: keine Zeile für {benutzer} in {zeilen:?}"))
        .clone()
}

/// „Gesehen“: das Konto quittiert seine eigene Zeile.
async fn gesehen(w: &Welt, cookie: &str, zeile: i64) {
    let pfad = format!("/api/notifications/{zeile}/acknowledge");
    let (s, v) = anfrage(&w.app, "POST", &pfad, cookie, None).await;
    assert!(s.is_success(), "{s} {v}");
}

/// Die Kennungen neuer Benachrichtigungen je Empfänger, die am Strom des Einsatzes anstehen;
/// Quittier-Ereignisse zählen nicht.
fn gerufen(rx: &mut Receiver<LiveNachricht>) -> Vec<(i64, i64)> {
    let mut gerufen = Vec::new();
    while let Ok(n) = rx.try_recv() {
        for z in n.empfaenger.as_deref().unwrap_or_default() {
            let v: Value = serde_json::from_str(&z.data).unwrap();
            if v["quittiert"] == false {
                gerufen.push((z.benutzer_id, v["benachrichtigung_id"].as_i64().unwrap()));
            }
        }
    }
    gerufen.sort_unstable();
    gerufen
}

async fn uebernahme_zeiten(w: &Welt, u: i64) -> (DateTime<Utc>, String) {
    let (seit, frist): (String, String) =
        sqlx::query_as("SELECT uebernommen_at, frist_at FROM uebernahme WHERE id = ?")
            .bind(u)
            .fetch_one(&w.pool)
            .await
            .unwrap();
    (zeit::parse_utc(&seit).unwrap(), frist)
}

/// Anna sieht den Alarm weg: nur ihre Zeile ist quittiert, erledigt ist nichts. Erst die
/// Bestätigung erledigt ihn, für beide, ohne Berts Zeile als gesehen auszugeben.
#[tokio::test]
async fn gesehen_ist_nicht_erledigt() {
    let w = welt().await;
    let m = sofortmeldung(&w).await;
    let annas = alarm_von(&w, "sofortmeldung", m, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;

    let pfad = format!("/api/notifications/{annas}");
    let (_, v) = anfrage(&w.app, "GET", &pfad, &w.anna_cookie, None).await;
    assert!(v["quittiert_at"].is_string(), "{v}");
    assert!(v.get("erledigt_at").is_none(), "{v}");
    assert!(alarme(&w, "sofortmeldung", m)
        .await
        .iter()
        .all(|z| z.3.is_none()));

    let mut rx = w.live.abonniere(w.einsatz);
    senden(
        &w,
        "bestätigen",
        "POST",
        &format!("reports/{m}/confirm"),
        None,
    )
    .await;
    for z in alarme(&w, "sofortmeldung", m).await {
        assert!(z.3.is_some(), "{z:?}");
        assert_eq!(z.2.is_some(), z.1 == w.anna, "quittiert nur Anna: {z:?}");
    }
    let (_, v) = anfrage(&w.app, "GET", &pfad, &w.anna_cookie, None).await;
    assert!(v["erledigt_at"].is_string(), "{v}");
    // Einen Alarm quittiert jeder selbst: das Erledigen schließt ihn an keinem Schirm.
    while let Ok(n) = rx.try_recv() {
        for z in n.empfaenger.as_deref().unwrap_or_default() {
            let v: Value = serde_json::from_str(&z.data).unwrap();
            assert_ne!(v["art"], "sofortmeldung", "{v}");
        }
    }
}

/// Einen Hinweis räumt der Server für alle weg; erledigt ist er dann auch dort, wo ihn jemand
/// schon gesehen hatte.
#[tokio::test]
async fn hinweis_ist_mit_dem_sichten_fuer_alle_erledigt() {
    let w = welt().await;
    let (m, _) = w.meldung().await;
    let zeilen = || async {
        sqlx::query_as::<_, Zeile>(
            "SELECT id, benutzer_id, quittiert_at, erledigt_at FROM benachrichtigung \
             WHERE art = 'meldung' AND bezug_id = ? AND stufe = 'hinweis'",
        )
        .bind(m)
        .fetch_all(&w.pool)
        .await
        .unwrap()
    };
    let vorher = zeilen().await;
    assert!(vorher.len() >= 2, "{vorher:?}");
    gesehen(
        &w,
        &w.anna_cookie,
        vorher.iter().find(|z| z.1 == w.anna).unwrap().0,
    )
    .await;
    assert!(zeilen().await.iter().all(|z| z.3.is_none()));

    let sichten = json!({"status": "gesichtet"});
    senden(
        &w,
        "sichten",
        "POST",
        &format!("reports/{m}/status"),
        Some(&sichten),
    )
    .await;
    for z in zeilen().await {
        assert!(z.2.is_some() && z.3.is_some(), "{z:?}");
    }
}

/// Je Alarmart jeder Weg, der die Ursache beendet, und einer davor, der sie bestehen lässt.
#[tokio::test]
async fn ursache_weg_setzt_erledigt_at() {
    let w = welt().await;
    let e = w.einsatz;
    // Sofortmeldung: Bestätigen, Erledigen, Herabstufen; auch nach der Eskalation.
    for (name, methode, rest, body) in [
        ("bestätigen", "POST", "/confirm", None),
        (
            "erledigen",
            "POST",
            "/status",
            Some(json!({"status": "erledigt"})),
        ),
        (
            "herabstufen",
            "PATCH",
            "",
            Some(json!({"meldungsart": "sonstige", "prioritaet": "normal"})),
        ),
    ] {
        let m = sofortmeldung(&w).await;
        let sichten = json!({"status": "in_bearbeitung"});
        senden(
            &w,
            name,
            "POST",
            &format!("reports/{m}/status"),
            Some(&sichten),
        )
        .await;
        assert!(offen(&alarme(&w, "sofortmeldung", m).await), "vor {name}");
        senden(
            &w,
            name,
            methode,
            &format!("reports/{m}{rest}"),
            body.as_ref(),
        )
        .await;
        assert!(erledigt(&alarme(&w, "sofortmeldung", m).await), "{name}");
    }
    let m = sofortmeldung(&w).await;
    takt(&w, Utc::now() + Duration::minutes(61)).await;
    assert!(offen(&alarme(&w, "sofortmeldung_eskaliert", m).await));
    senden(
        &w,
        "bestätigen",
        "POST",
        &format!("reports/{m}/confirm"),
        None,
    )
    .await;
    assert!(erledigt(&alarme(&w, "sofortmeldung_eskaliert", m).await));

    // Auftrag überfällig: erst mit der letzten Quittung, mit Vollzug, Aufheben oder neuer Frist.
    let (a, zeilen) = ueberfaelliger_auftrag(&w).await;
    let quittieren = |z: i64| format!("tasks/{a}/recipients/{z}/acknowledge");
    senden(&w, "erste Quittung", "POST", &quittieren(zeilen[0]), None).await;
    assert!(offen(&alarme(&w, "auftrag_ueberfaellig", a).await));
    senden(&w, "letzte Quittung", "POST", &quittieren(zeilen[1]), None).await;
    assert!(erledigt(&alarme(&w, "auftrag_ueberfaellig", a).await));
    for (name, methode, rest, body) in [
        (
            "Vollzug",
            "POST",
            "/execution",
            json!({"status": "vollzogen", "vollzugsmeldung": "Sandsäcke liegen"}),
        ),
        (
            "Aufheben",
            "POST",
            "/void",
            json!({"grund": "Lage geändert"}),
        ),
        (
            "neue Frist",
            "PATCH",
            "",
            json!({"frist_at": zeit::formatiere_utc(Utc::now() + Duration::hours(2))}),
        ),
    ] {
        let (a, _) = ueberfaelliger_auftrag(&w).await;
        assert!(
            offen(&alarme(&w, "auftrag_ueberfaellig", a).await),
            "{name}"
        );
        senden(&w, name, methode, &format!("tasks/{a}{rest}"), Some(&body)).await;
        assert!(
            erledigt(&alarme(&w, "auftrag_ueberfaellig", a).await),
            "{name}"
        );
    }

    // Ablösung fällig: Vollzug, längere Schicht, Auflösen der Einheit.
    let abloeser = einheit_bilden(&w.app, &w.admin, e, "Florian 9").await;
    for (nr, name) in ["Vollzug", "längere Schicht", "Auflösen"]
        .into_iter()
        .enumerate()
    {
        let s = faellige_schicht(&w, &format!("Florian {nr}"), vor(300)).await;
        takt(&w, Utc::now()).await;
        assert!(offen(&alarme(&w, "abloesung_faellig", s).await), "{name}");
        let plan = json!({"abloeser_ids": [abloeser]});
        if name != "Vollzug" {
            senden(&w, name, "PATCH", &format!("reliefs/{s}"), Some(&plan)).await;
            assert!(offen(&alarme(&w, "abloesung_faellig", s).await), "geplant");
        }
        match name {
            "Vollzug" => {
                senden(
                    &w,
                    name,
                    "POST",
                    &format!("reliefs/{s}/execution"),
                    Some(&plan),
                )
                .await;
            }
            "längere Schicht" => {
                let laenger = json!({"rhythmus_minuten": 720});
                senden(&w, name, "PATCH", &format!("reliefs/{s}"), Some(&laenger)).await;
            }
            _ => {
                let einheit: i64 =
                    sqlx::query_scalar("SELECT einheit_id FROM einsatz_abloesung WHERE id = ?")
                        .bind(s)
                        .fetch_one(&w.pool)
                        .await
                        .unwrap();
                senden(&w, name, "DELETE", &format!("units/{einheit}"), None).await;
            }
        }
        assert!(
            erledigt(&alarme(&w, "abloesung_faellig", s).await),
            "{name}"
        );
    }

    // Vermisstenmeldung: Statuswechsel, Abgleich, Storno; ein geändertes Feld nicht.
    for name in ["Status", "Abgleich", "Storno"] {
        let p = w.person().await;
        let feld = json!({"vorname": "Kim"});
        senden(&w, name, "PATCH", &format!("persons/{p}"), Some(&feld)).await;
        assert!(offen(&alarme(&w, "vermisstenmeldung", p).await), "{name}");
        match name {
            "Status" => {
                let s = json!({"status": "betroffen"});
                senden(&w, name, "POST", &format!("persons/{p}/status"), Some(&s)).await;
            }
            "Abgleich" => {
                let g = person_anlegen(&w.app, &w.admin, e, "{}").await;
                let s = json!({"status": "betroffen"});
                senden(&w, name, "POST", &format!("persons/{g}/status"), Some(&s)).await;
                let g = json!({"gefunden_person_id": g});
                let a =
                    id(&senden(&w, name, "POST", &format!("persons/{p}/matches"), Some(&g)).await);
                let ja = json!({"entscheidung": "bestaetigt"});
                let pfad = format!("persons/{p}/matches/{a}/decision");
                senden(&w, name, "POST", &pfad, Some(&ja)).await;
            }
            _ => {
                senden(&w, name, "DELETE", &format!("persons/{p}"), None).await;
            }
        }
        assert!(
            erledigt(&alarme(&w, "vermisstenmeldung", p).await),
            "{name}"
        );
    }
}

/// Laut Schichtplan trägt ein Alarm alle Schichten eines Zeitpunkts: erledigt erst mit der
/// letzten, und er ruft wieder, wenn die Übernahme einer davon abläuft.
#[tokio::test]
async fn gebuendelter_wechsel_ist_erst_mit_der_letzten_schicht_erledigt() {
    let w = welt().await;
    let beginn = vor(300);
    let eins = faellige_schicht(&w, "Florian 1", beginn).await;
    let zwei = faellige_schicht(&w, "Florian 2", beginn).await;
    sqlx::query("UPDATE einsatz_abloesung SET faellig_laut_plan = 1")
        .execute(&w.pool)
        .await
        .unwrap();
    takt(&w, Utc::now()).await;
    let minute = (beginn + Duration::minutes(240)).timestamp() / 60;
    let zeilen = alarme(&w, "abloesung_faellig", minute).await;
    assert!(!zeilen.is_empty());
    let annas = alarm_von(&w, "abloesung_faellig", minute, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;

    let u = id(&w.uebernommen(&w.anna_cookie, "abloesung", eins).await);
    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 9").await;
    let plan = json!({"abloeser_ids": [abloeser]});
    senden(
        &w,
        "zwei",
        "POST",
        &format!("reliefs/{zwei}/execution"),
        Some(&plan),
    )
    .await;
    assert!(alarme(&w, "abloesung_faellig", minute)
        .await
        .iter()
        .all(|z| z.3.is_none()));
    let (seit, _) = uebernahme_zeiten(&w, u).await;
    ablauf::rufe_wieder(&w.pool, &w.live, seit + Duration::minutes(15)).await;
    assert_eq!(
        alarm_von(&w, "abloesung_faellig", minute, w.anna).await.2,
        None
    );

    let dritte = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 8").await;
    let plan = json!({"abloeser_ids": [dritte]});
    senden(
        &w,
        "eins",
        "POST",
        &format!("reliefs/{eins}/execution"),
        Some(&plan),
    )
    .await;
    assert!(alarme(&w, "abloesung_faellig", minute)
        .await
        .iter()
        .all(|z| z.3.is_some()));
}

/// Die Rücknahme eines Vollzugs löscht die Folgeschicht; deren Alarm ist damit erledigt. SQLite
/// kann ihre Kennung neu vergeben.
#[tokio::test]
async fn geloeschte_schicht_erledigt_ihren_alarm() {
    let w = welt().await;
    // Nach Rangfolge steht der Alarm an der Schicht, laut Schichtplan an ihrem Zeitpunkt.
    for laut_plan in [false, true] {
        let s = faellige_schicht(&w, &format!("Florian {laut_plan}"), vor(300)).await;
        let abloeser =
            einheit_bilden(&w.app, &w.admin, w.einsatz, &format!("Neu {laut_plan}")).await;
        let plan = json!({"abloeser_ids": [abloeser]});
        let pfad = format!("reliefs/{s}/execution");
        senden(&w, "Vollzug", "POST", &pfad, Some(&plan)).await;
        // Die Folgeschicht ist in vier Stunden fällig; hier seit einer.
        let (folge, faellig): (i64, String) = sqlx::query_as(
            "UPDATE einsatz_abloesung SET faellig_laut_plan = ?, \
                 faellig_at = datetime(faellig_at, '-5 hours') WHERE einheit_id = ? \
             RETURNING id, faellig_at",
        )
        .bind(laut_plan)
        .bind(abloeser)
        .fetch_one(&w.pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE erinnerung SET faellig_at = ? WHERE bezug_typ = 'abloesung' AND bezug_id = ?",
        )
        .bind(&faellig)
        .bind(folge)
        .execute(&w.pool)
        .await
        .unwrap();
        // Laut Plan meldet die Fälligkeit nur, wer keine Vorwarnung hatte.
        sqlx::query(
            "UPDATE erinnerung SET status = 'erledigt', erledigt_at = datetime('now') \
             WHERE bezug_typ = 'abloesung_vorwarnung' AND bezug_id = ?",
        )
        .bind(folge)
        .execute(&w.pool)
        .await
        .unwrap();
        takt(&w, Utc::now()).await;
        let bezug = if laut_plan {
            let faellig = chrono::NaiveDateTime::parse_from_str(&faellig, "%Y-%m-%d %H:%M:%S");
            faellig.unwrap().and_utc().timestamp() / 60
        } else {
            folge
        };
        let zeilen = alarme(&w, "abloesung_faellig", bezug).await;
        assert!(offen(&zeilen), "laut Plan: {laut_plan}");

        let pfad = format!("reliefs/{s}/execution/undo");
        senden(&w, "Rücknahme", "POST", &pfad, None).await;
        let zeilen = alarme(&w, "abloesung_faellig", bezug).await;
        assert!(erledigt(&zeilen), "laut Plan: {laut_plan}: {zeilen:?}");
    }
}

/// Für jede Bezugsart mit Alarm: 14 Minuten nach der Übernahme bleibt alles, nach 15 endet sie,
/// und jeder Empfänger hört den Alarm wieder, auch wer ihn gesehen hatte. Über den Takt der
/// Erinnerungen, also auch dort eingehängt. Kein ETB-Eintrag, keine neue Meldung am Telefon.
#[tokio::test]
async fn nach_15_minuten_ruft_es_wieder_und_nach_14_nicht() {
    let w = welt().await;
    let m = sofortmeldung(&w).await;
    let (a, _) = ueberfaelliger_auftrag(&w).await;
    let s = faellige_schicht(&w, "Florian 1", vor(300)).await;
    takt(&w, Utc::now()).await;
    let p = w.person().await;

    for (typ, art, bezug) in [
        ("meldung", "sofortmeldung", m),
        ("auftrag", "auftrag_ueberfaellig", a),
        ("abloesung", "abloesung_faellig", s),
        ("person", "vermisstenmeldung", p),
    ] {
        let vorher = alarme(&w, art, bezug).await;
        let annas = alarm_von(&w, art, bezug, w.anna).await.0;
        gesehen(&w, &w.anna_cookie, annas).await;
        let u = id(&w.uebernommen(&w.anna_cookie, typ, bezug).await);
        let (seit, _) = uebernahme_zeiten(&w, u).await;
        let etb = w.etb().await;

        let mut rx = w.live.abonniere(w.einsatz);
        let mut telefon = w.live.android_push().abonnieren();
        takt(&w, seit + Duration::minutes(14)).await;
        assert!(!w.beendet(u).await, "{typ} nach 14 Minuten");
        assert!(gerufen(&mut rx).is_empty(), "{typ} nach 14 Minuten");
        assert!(alarm_von(&w, art, bezug, w.anna).await.2.is_some());

        takt(&w, seit + Duration::minutes(15)).await;
        assert!(w.beendet(u).await, "{typ} nach 15 Minuten");
        let mut erwartet: Vec<(i64, i64)> = vorher.iter().map(|z| (z.1, z.0)).collect();
        erwartet.sort_unstable();
        assert_eq!(gerufen(&mut rx), erwartet, "{typ}");
        assert!(alarme(&w, art, bezug)
            .await
            .iter()
            .all(|z| z.2.is_none() && z.3.is_none()));
        assert_eq!(
            w.etb().await,
            etb,
            "{typ}: der Ablauf steht nicht im Tagebuch"
        );
        assert!(telefon.try_recv().is_err(), "{typ}: kein neuer Push");
    }
}

/// Mit dem Ruf meldet der Takt auch den Bezug: die Übernahme steht dort nicht mehr.
#[tokio::test]
async fn ablauf_meldet_den_bezug() {
    let w = welt().await;
    let (a, _) = w.auftrag(w.einsatz).await;
    let u = id(&w.uebernommen(&w.anna_cookie, "auftrag", a).await);
    let mut rx = w.live.abonniere(w.einsatz);
    ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
    assert!(w.beendet(u).await);
    let ereignisse: Vec<String> = std::iter::from_fn(|| rx.try_recv().ok())
        .map(|n| n.event.as_str().to_string())
        .collect();
    assert_eq!(ereignisse, ["auftrag"], "ohne Alarm kein Ruf");
}

/// Ist die Ursache weg, endet die Übernahme still, auch wenn niemand den Alarm gesehen hat und
/// auch, wenn das Erledigen an einem Altbestand fehlt.
#[tokio::test]
async fn erledigtes_ruft_nie() {
    let w = welt().await;
    for altbestand in [false, true] {
        let m = sofortmeldung(&w).await;
        let annas = alarm_von(&w, "sofortmeldung", m, w.anna).await.0;
        gesehen(&w, &w.anna_cookie, annas).await;
        let u = id(&w.uebernommen(&w.anna_cookie, "meldung", m).await);
        senden(
            &w,
            "bestätigen",
            "POST",
            &format!("reports/{m}/confirm"),
            None,
        )
        .await;
        if altbestand {
            sqlx::query("UPDATE benachrichtigung SET erledigt_at = NULL")
                .execute(&w.pool)
                .await
                .unwrap();
        }
        let vorher = alarme(&w, "sofortmeldung", m).await;

        let mut rx = w.live.abonniere(w.einsatz);
        ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
        assert!(w.beendet(u).await);
        assert!(gerufen(&mut rx).is_empty(), "Altbestand: {altbestand}");
        let nachher = alarme(&w, "sofortmeldung", m).await;
        assert!(nachher.iter().all(|z| z.3.is_some()), "{nachher:?}");
        let gesehen_von = |z: &[Zeile]| z.iter().map(|z| z.2.clone()).collect::<Vec<_>>();
        assert_eq!(gesehen_von(&nachher), gesehen_von(&vorher));
    }
}

#[tokio::test]
async fn zweiter_takt_ruft_nicht_noch_einmal() {
    let w = welt().await;
    let m = sofortmeldung(&w).await;
    w.uebernommen(&w.anna_cookie, "meldung", m).await;
    let spaeter = Utc::now() + Duration::minutes(16);
    let mut rx = w.live.abonniere(w.einsatz);
    ablauf::rufe_wieder(&w.pool, &w.live, spaeter).await;
    assert!(!gerufen(&mut rx).is_empty());

    // Wer ihn danach sieht, hat Ruhe, bis wieder jemand übernimmt und nichts tut.
    let annas = alarm_von(&w, "sofortmeldung", m, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;
    while rx.try_recv().is_ok() {}
    ablauf::rufe_wieder(&w.pool, &w.live, spaeter + Duration::seconds(30)).await;
    assert!(gerufen(&mut rx).is_empty());
    assert!(alarm_von(&w, "sofortmeldung", m, w.anna).await.2.is_some());
}

/// Der Ablauf leert den Bearbeiter wie das Zurückgeben: nur den eigenen, und nicht an einer
/// erledigten Meldung.
#[tokio::test]
async fn ablauf_leert_den_eigenen_bearbeiter_der_offenen_meldung() {
    let w = welt().await;
    let spaeter = Utc::now() + Duration::minutes(16);
    let (offen, _) = w.meldung().await;
    let (fremd, _) = w.meldung().await;
    let (erledigt, _) = w.meldung().await;
    for m in [offen, fremd, erledigt] {
        w.uebernommen(&w.anna_cookie, "meldung", m).await;
    }
    sqlx::query("UPDATE meldung SET bearbeiter_id = ? WHERE id = ?")
        .bind(w.bert)
        .bind(fremd)
        .execute(&w.pool)
        .await
        .unwrap();
    let fertig = json!({"status": "erledigt"});
    senden(
        &w,
        "erledigen",
        "POST",
        &format!("reports/{erledigt}/status"),
        Some(&fertig),
    )
    .await;

    ablauf::rufe_wieder(&w.pool, &w.live, spaeter).await;
    assert_eq!(w.bearbeiter(offen).await, None);
    assert_eq!(w.bearbeiter(fremd).await, Some(w.bert));
    assert_eq!(w.bearbeiter(erledigt).await, Some(w.anna));
}

/// Macht den Einsatz zum Spiegel, wie eine Übergabe es täte.
async fn zum_spiegel(w: &Welt, einsatz: i64) {
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO spiegel_uebernahme (id) VALUES (1); \
         INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) \
         VALUES ({einsatz}, 'fremd/{einsatz}'); \
         DELETE FROM spiegel_uebernahme"
    )))
    .execute(&w.pool)
    .await
    .unwrap();
}

/// An einem Spiegel führt eine andere Instanz, ein abgeschlossener Einsatz ruft nicht mehr. Beide
/// halten den Ablauf eines laufenden Einsatzes nicht auf.
#[tokio::test]
async fn spiegel_und_abgeschlossener_einsatz_rufen_nicht() {
    let w = welt().await;
    let mut faelle = Vec::new();
    for _ in 0..3 {
        let e = common::einsatz_anlegen(&w.app, &w.admin).await;
        let (a, _) = w.auftrag(e).await;
        let (s, v) = anfrage(
            &w.app,
            "POST",
            &format!("/api/incidents/{e}/takeovers"),
            &w.admin,
            Some(&json!({"reference_type": "auftrag", "reference_id": a}).to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        faelle.push((e, id(&v)));
    }
    let [(spiegel, u_spiegel), (zu, u_zu), (_, u_laufend)] = faelle[..] else {
        unreachable!()
    };
    zum_spiegel(&w, spiegel).await;
    let pfad = format!("/api/incidents/{zu}/close");
    let (s, v) = anfrage(&w.app, "POST", &pfad, &w.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
    assert!(!w.beendet(u_spiegel).await, "Spiegel");
    assert!(!w.beendet(u_zu).await, "abgeschlossen");
    assert!(w.beendet(u_laufend).await);
}

/// Eine Übernahme mit unlesbarem Bezug (Datenbank neuer als der Code) hält die übrigen nicht auf.
#[tokio::test]
async fn kaputte_uebernahme_haelt_die_uebrigen_nicht_auf() {
    let w = welt().await;
    let (a, _) = w.auftrag(w.einsatz).await;
    let (b, _) = w.auftrag(w.einsatz).await;
    let kaputt = id(&w.uebernommen(&w.anna_cookie, "auftrag", a).await);
    let heil = id(&w.uebernommen(&w.anna_cookie, "auftrag", b).await);
    let mut conn = w.pool.acquire().await.unwrap();
    sqlx::raw_sql("PRAGMA ignore_check_constraints = ON")
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query("UPDATE uebernahme SET bezug_typ = 'unbekannt' WHERE id = ?")
        .bind(kaputt)
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::raw_sql("PRAGMA ignore_check_constraints = OFF")
        .execute(&mut *conn)
        .await
        .unwrap();
    drop(conn);

    ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
    assert!(!w.beendet(kaputt).await);
    assert!(w.beendet(heil).await);
}

/// Macht die Alarme zum Bezug `erstellt` Stunden alt und vor `gesehen` Stunden gesehen.
async fn altern(w: &Welt, art: &str, bezug: i64, erstellt: i64, gesehen: i64) {
    sqlx::query(
        "UPDATE benachrichtigung SET erstellt_at = ?, quittiert_at = ? \
         WHERE art = ? AND bezug_id = ?",
    )
    .bind(zeit::formatiere_utc(vor(erstellt * 60)))
    .bind(zeit::formatiere_utc(vor(gesehen * 60)))
    .bind(art)
    .bind(bezug)
    .execute(&w.pool)
    .await
    .unwrap();
}

/// Die offenen Benachrichtigungen, wie Anna sie nachgereicht bekommt, ohne ihre Aufnahme in den
/// Einsatz.
async fn nachgereicht(w: &Welt) -> Vec<Value> {
    let pfad = "/api/notifications?offen=true";
    let (s, v) = anfrage(&w.app, "GET", pfad, &w.anna_cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut liste = v.as_array().unwrap().clone();
    liste.retain(|b| b["art"] != "einsatz_aufnahme");
    liste
}

/// Nachgereicht wird zwölf Stunden ab dem letzten Ruf, nicht ab dem ersten: der wieder gerufene
/// steht oben und nennt, wann er gerufen hat.
#[tokio::test]
async fn alter_alarm_wird_nach_dem_wiederruf_nachgereicht() {
    let w = welt().await;
    let m = sofortmeldung(&w).await;
    altern(&w, "sofortmeldung", m, 13, 12).await;
    w.meldung().await;
    w.uebernommen(&w.anna_cookie, "meldung", m).await;
    let vorher = nachgereicht(&w).await;
    assert_eq!(vorher.len(), 1, "{vorher:?}");
    assert_eq!(vorher[0]["art"], "meldung", "{vorher:?}");
    assert!(vorher[0].get("gerufen_at").is_none(), "{vorher:?}");

    let spaeter = Utc::now() + Duration::minutes(16);
    ablauf::rufe_wieder(&w.pool, &w.live, spaeter).await;
    let liste = nachgereicht(&w).await;
    assert_eq!(liste.len(), 2, "{liste:?}");
    assert_eq!(liste[0]["art"], "sofortmeldung", "{liste:?}");
    assert_eq!(liste[0]["gerufen_at"], zeit::formatiere_utc(spaeter));
}

/// Der Takt räumt einen Alarm nicht ab, solange seine Ursache besteht: weder nach dem Wiederruf
/// noch, wenn ihn alle vor mehr als einem Tag gesehen haben.
#[tokio::test]
async fn alter_alarm_uebersteht_das_aufraeumen_und_ruft() {
    let w = welt().await;
    for (gesehen, takt_vorher) in [(20, false), (26, true)] {
        let p = w.person().await;
        let zeilen = alarme(&w, "vermisstenmeldung", p).await.len();
        altern(&w, "vermisstenmeldung", p, 27, gesehen).await;
        if takt_vorher {
            takt(&w, Utc::now()).await;
        }
        w.uebernommen(&w.anna_cookie, "person", p).await;
        let mut rx = w.live.abonniere(w.einsatz);
        let spaeter = Utc::now() + Duration::minutes(16);
        takt(&w, spaeter).await;
        assert_eq!(gerufen(&mut rx).len(), zeilen, "gesehen vor {gesehen} h");
        takt(&w, spaeter + Duration::seconds(30)).await;
        let danach = alarme(&w, "vermisstenmeldung", p).await;
        assert_eq!(danach.len(), zeilen, "gesehen vor {gesehen} h");
        assert!(nachgereicht(&w).await.iter().any(|b| b["bezug_id"] == p));
    }
}

/// Stehen bleibt nur der nicht erledigte Alarm zu einer übernehmbaren Sache im laufenden Einsatz,
/// der hier geführt wird. Alles andere geht nach 24 Stunden wie bisher.
#[tokio::test]
async fn aufraeumen_laesst_nur_offene_alarme_laufender_einsaetze_stehen() {
    let w = welt().await;
    let laufend = w.einsatz;
    let zu = common::einsatz_anlegen(&w.app, &w.admin).await;
    let spiegel = common::einsatz_anlegen(&w.app, &w.admin).await;
    let alt = zeit::formatiere_utc(vor(25 * 60));
    let mut bleibt = Vec::new();
    for (einsatz, art, stufe, bezug, erledigt, steht) in [
        (laufend, "sofortmeldung", "alarm", "meldung", false, true),
        (
            laufend,
            "auftrag_ueberfaellig",
            "alarm",
            "auftrag",
            false,
            true,
        ),
        (
            laufend,
            "abloesung_faellig",
            "alarm",
            "abloesung",
            false,
            true,
        ),
        (
            laufend,
            "abloesung_faellig",
            "alarm",
            "schichtplan_wechsel",
            false,
            true,
        ),
        (laufend, "vermisstenmeldung", "alarm", "person", false, true),
        (laufend, "sofortmeldung", "alarm", "meldung", true, false),
        (laufend, "sofortmeldung", "hinweis", "meldung", false, false),
        (laufend, "unwetter", "alarm", "einsatz", false, false),
        (zu, "sofortmeldung", "alarm", "meldung", false, false),
        (spiegel, "sofortmeldung", "alarm", "meldung", false, false),
    ] {
        for quittiert in [None, Some(&alt)] {
            let zeile: i64 = sqlx::query_scalar(
                "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                     bezug_id, erstellt_at, quittiert_at, erledigt_at) \
                 VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?) RETURNING id",
            )
            .bind(einsatz)
            .bind(w.anna)
            .bind(art)
            .bind(stufe)
            .bind(bezug)
            .bind(&alt)
            .bind(quittiert)
            .bind(erledigt.then_some(&alt))
            .fetch_one(&w.pool)
            .await
            .unwrap();
            if steht {
                bleibt.push(zeile);
            }
        }
    }
    let pfad = format!("/api/incidents/{zu}/close");
    let (s, v) = anfrage(&w.app, "POST", &pfad, &w.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    zum_spiegel(&w, spiegel).await;

    takt(&w, Utc::now()).await;
    let stehen: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM benachrichtigung WHERE erstellt_at = ? ORDER BY id")
            .bind(&alt)
            .fetch_all(&w.pool)
            .await
            .unwrap();
    assert_eq!(stehen, bleibt);
}

/// Alarme von vor der Migration gelten als erledigt, damit keiner liegen bleibt; an Hinweisen
/// ändert sie nichts.
#[tokio::test]
async fn migration_erledigt_den_altbestand() {
    let w = welt().await;
    for spalte in ["erledigt_at", "gerufen_at"] {
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "ALTER TABLE benachrichtigung DROP COLUMN {spalte}"
        )))
        .execute(&w.pool)
        .await
        .unwrap();
    }
    sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at, quittiert_at) \
         VALUES (?1, ?2, 'sofortmeldung', 'alarm', 'meldung', 1, 'e', 'q'), \
                (?1, ?2, 'sofortmeldung', 'alarm', 'meldung', 2, 'e', NULL), \
                (?1, ?2, 'meldung', 'hinweis', 'meldung', 3, 'e', 'q'), \
                (?1, ?2, 'meldung', 'hinweis', 'meldung', 4, 'e', NULL)",
    )
    .bind(w.einsatz)
    .bind(w.anna)
    .execute(&w.pool)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!(
        "../migrations/0489_benachrichtigung_erledigt.sql"
    ))
    .execute(&w.pool)
    .await
    .unwrap();
    let zeilen: Vec<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT erledigt_at, gerufen_at FROM benachrichtigung WHERE erstellt_at = 'e' ORDER BY id",
    )
    .fetch_all(&w.pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        [
            (Some("q".into()), None),
            (Some("e".into()), None),
            (None, None),
            (None, None),
        ]
    );
}

/// Kehrt die Ursache zurück, ist derselbe Alarm wieder offen: ohne zu rufen, ohne die Quittung
/// anzufassen und ohne zweite Zeile. Endet danach eine Übernahme, ruft er einmal.
#[tokio::test]
async fn ursache_kehrt_zurueck_macht_den_alarm_wieder_offen() {
    let w = welt().await;
    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 9").await;
    let s = faellige_schicht(&w, "Florian 1", vor(300)).await;
    takt(&w, Utc::now()).await;
    let herab = sofortmeldung(&w).await;
    let zurueck = sofortmeldung(&w).await;
    for (name, typ, art, bezug, weg, wieder) in [
        (
            "Vollzug zurückgenommen",
            "abloesung",
            "abloesung_faellig",
            s,
            (
                "POST",
                format!("reliefs/{s}/execution"),
                Some(json!({"abloeser_ids": [abloeser]})),
            ),
            ("POST", format!("reliefs/{s}/execution/undo"), None),
        ),
        (
            "herab- und heraufgestuft",
            "meldung",
            "sofortmeldung",
            herab,
            (
                "PATCH",
                format!("reports/{herab}"),
                Some(json!({"meldungsart": "sonstige", "prioritaet": "normal"})),
            ),
            (
                "PATCH",
                format!("reports/{herab}"),
                Some(json!({"meldungsart": "sofortmeldung"})),
            ),
        ),
        (
            "Status zurück",
            "meldung",
            "sofortmeldung",
            zurueck,
            (
                "POST",
                format!("reports/{zurueck}/status"),
                Some(json!({"status": "erledigt"})),
            ),
            (
                "POST",
                format!("reports/{zurueck}/status"),
                Some(json!({"status": "in_bearbeitung"})),
            ),
        ),
    ] {
        let annas = alarm_von(&w, art, bezug, w.anna).await.0;
        gesehen(&w, &w.anna_cookie, annas).await;
        let vorher = alarme(&w, art, bezug).await;
        senden(&w, name, weg.0, &weg.1, weg.2.as_ref()).await;
        assert!(erledigt(&alarme(&w, art, bezug).await), "{name}");

        let mut rx = w.live.abonniere(w.einsatz);
        senden(&w, name, wieder.0, &wieder.1, wieder.2.as_ref()).await;
        takt(&w, Utc::now()).await;
        assert_eq!(alarme(&w, art, bezug).await, vorher, "{name}");
        assert!(gerufen(&mut rx).is_empty(), "{name}");

        w.uebernommen(&w.anna_cookie, typ, bezug).await;
        ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
        assert_eq!(gerufen(&mut rx).len(), vorher.len(), "{name}");
    }
}

/// Der gebündelte Alarm eines Wechselzeitpunkts folgt der letzten seiner Schichten hin und zurück.
#[tokio::test]
async fn gebuendelter_wechsel_wird_wieder_offen() {
    let w = welt().await;
    let beginn = vor(300);
    let s = faellige_schicht(&w, "Florian 1", beginn).await;
    sqlx::query("UPDATE einsatz_abloesung SET faellig_laut_plan = 1")
        .execute(&w.pool)
        .await
        .unwrap();
    takt(&w, Utc::now()).await;
    let minute = (beginn + Duration::minutes(240)).timestamp() / 60;
    for (status, besteht) in [("beendet", false), ("laufend", true)] {
        sqlx::query("UPDATE einsatz_abloesung SET status = ? WHERE id = ?")
            .bind(status)
            .bind(s)
            .execute(&w.pool)
            .await
            .unwrap();
        let mut conn = w.pool.acquire().await.unwrap();
        let typ = UebernahmeBezugTyp::Abloesung;
        alarm::reconcile_tx(&mut conn, w.einsatz, typ, s, &zeit::jetzt())
            .await
            .unwrap();
        drop(conn);
        let zeilen = alarme(&w, "abloesung_faellig", minute).await;
        assert!(!zeilen.is_empty());
        assert_eq!(offen(&zeilen), besteht, "{status}: {zeilen:?}");
    }
}

/// Laufende Schicht an einer Einheit, deren Block im Schichtplan zu `faellig` endet.
async fn schicht_laut_plan(w: &Welt, einheit: &str, faellig: DateTime<Utc>) -> i64 {
    let e = einheit_bilden(&w.app, &w.admin, w.einsatz, einheit).await;
    let von = zeit::formatiere_utc(faellig - Duration::hours(4));
    let block = json!({
        "posten": {"art": "einheit", "einheit_id": e},
        "von": von,
        "bis": zeit::formatiere_utc(faellig),
        "personen": [],
    });
    w.anlegen(w.einsatz, "reliefs/shift-plan/blocks", block)
        .await;
    let schicht = json!({"einheit_id": e, "beginn_at": von, "rhythmus_minuten": 480});
    id(&w.anlegen(w.einsatz, "reliefs", schicht).await)
}

/// Die Rücknahme eines Vollzugs öffnet den gebündelten Alarm wieder. Eine andere Schicht, die erst
/// nach dem Vollzug zum selben, schon vergangenen Zeitpunkt dazukommt, tut es nicht: sonst gälte
/// ihr Alarm wegen Berts ungesehener Zeile als gemeldet, und Anna erführe nie von ihr.
#[tokio::test]
async fn nachgetragene_schicht_zum_alten_wechsel_ruft_alle() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let minute = faellig.timestamp() / 60;
    let a = schicht_laut_plan(&w, "Florian 1", faellig).await;
    takt(&w, Utc::now()).await;
    let annas = alarm_von(&w, "abloesung_faellig", minute, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;
    let alte = alarme(&w, "abloesung_faellig", minute).await;
    assert!(alarm_von(&w, "abloesung_faellig", minute, w.bert)
        .await
        .2
        .is_none());

    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 9").await;
    let plan = json!({"abloeser_ids": [abloeser]});
    let vollzug = format!("reliefs/{a}/execution");
    senden(&w, "Vollzug", "POST", &vollzug, Some(&plan)).await;
    assert!(erledigt(&alarme(&w, "abloesung_faellig", minute).await));
    let ruecknahme = format!("{vollzug}/undo");
    senden(&w, "Rücknahme", "POST", &ruecknahme, None).await;
    assert_eq!(alarme(&w, "abloesung_faellig", minute).await, alte);
    senden(&w, "Vollzug", "POST", &vollzug, Some(&plan)).await;

    schicht_laut_plan(&w, "Florian 2", faellig).await;
    assert!(erledigt(&alarme(&w, "abloesung_faellig", minute).await));
    let mut rx = w.live.abonniere(w.einsatz);
    takt(&w, Utc::now()).await;
    let gerufene: Vec<i64> = gerufen(&mut rx).into_iter().map(|(b, _)| b).collect();
    let mut empfaenger: Vec<i64> = alte.iter().map(|z| z.1).collect();
    empfaenger.sort_unstable();
    assert_eq!(gerufene, empfaenger);
    let zeilen = alarme(&w, "abloesung_faellig", minute).await;
    assert!(offen(&zeilen[alte.len()..]), "{zeilen:?}");
}

/// Endet die Ursache, bevor ihr Alarm geschrieben ist, entsteht er schon erledigt. Am Spiegel
/// bleibt er offen: dort kann der Stand der Sache hinter dem Alarm her sein.
#[tokio::test]
async fn alarm_ohne_ursache_entsteht_erledigt() {
    use BenachrichtigungArt as Art;
    use BenachrichtigungBezugTyp as Typ;
    let w = welt().await;
    let m = sofortmeldung(&w).await;
    let pfad = format!("reports/{m}/confirm");
    senden(&w, "bestätigen", "POST", &pfad, None).await;
    let (a, _) = w.auftrag(w.einsatz).await;
    let s = faellige_schicht(&w, "Florian 1", vor(300)).await;
    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 9").await;
    let plan = json!({"abloeser_ids": [abloeser]});
    let pfad = format!("reliefs/{s}/execution");
    senden(&w, "Vollzug", "POST", &pfad, Some(&plan)).await;
    let p = person_anlegen(&w.app, &w.admin, w.einsatz, r#"{"status":"betroffen"}"#).await;
    let faelle = [
        (Art::Sofortmeldung, Typ::Meldung, m),
        (Art::AuftragUeberfaellig, Typ::Auftrag, a),
        (Art::AbloesungFaellig, Typ::Abloesung, s),
        (Art::AbloesungFaellig, Typ::SchichtplanWechsel, 1),
        (Art::Vermisstenmeldung, Typ::Person, p),
    ];
    for am_spiegel in [false, true] {
        if am_spiegel {
            zum_spiegel(&w, w.einsatz).await;
        }
        for (art, typ, bezug) in faelle {
            let anlass = Anlass::neu(w.einsatz, art, Bezug::neu(typ, bezug));
            let an = melden(&w.pool, &w.live, anlass.an(Adressat::Nutzer(w.anna))).await;
            assert_eq!(an, [w.anna], "{typ:?}");
            let erledigt_at: Option<String> = sqlx::query_scalar(
                "SELECT erledigt_at FROM benachrichtigung WHERE bezug_typ = ? AND bezug_id = ? \
                 ORDER BY id DESC LIMIT 1",
            )
            .bind(typ.as_str())
            .bind(bezug)
            .fetch_one(&w.pool)
            .await
            .unwrap();
            assert_eq!(erledigt_at.is_none(), am_spiegel, "{typ:?}");
        }
    }
}

/// SQLite kann die Kennung einer gelöschten Schicht neu vergeben: deren Alarm lebt nicht auf.
#[tokio::test]
async fn neue_schicht_belebt_keinen_alarm_der_geloeschten() {
    let w = welt().await;
    let s = faellige_schicht(&w, "Florian 1", vor(300)).await;
    let gestern = zeit::formatiere_utc(vor(24 * 60));
    sqlx::query(
        "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
             erstellt_at, erledigt_at) \
         VALUES (?1, ?2, 'abloesung_faellig', 'alarm', 'abloesung', ?3, ?4, ?4)",
    )
    .bind(w.einsatz)
    .bind(w.anna)
    .bind(s)
    .bind(gestern)
    .execute(&w.pool)
    .await
    .unwrap();
    let abloeser = einheit_bilden(&w.app, &w.admin, w.einsatz, "Florian 9").await;
    let plan = json!({"abloeser_ids": [abloeser]});
    let pfad = format!("reliefs/{s}");
    senden(&w, "planen", "PATCH", &pfad, Some(&plan)).await;
    assert!(erledigt(&alarme(&w, "abloesung_faellig", s).await));
}

/// Meldet sich dieselbe Sache neu, löst die neue Zeile die alte ab: je Empfänger ruft eine.
#[tokio::test]
async fn neuer_alarm_loest_den_alten_ab() {
    let w = welt().await;
    let p = w.person().await;
    for status in ["betroffen", "vermisst"] {
        let s = json!({"status": status});
        let pfad = format!("persons/{p}/status");
        senden(&w, status, "POST", &pfad, Some(&s)).await;
    }
    let m = sofortmeldung(&w).await;
    takt(&w, Utc::now() + Duration::minutes(61)).await;

    for (typ, bezug) in [("person", p), ("meldung", m)] {
        let zeilen: Vec<Zeile> = sqlx::query_as(
            "SELECT id, benutzer_id, quittiert_at, erledigt_at FROM benachrichtigung \
             WHERE bezug_typ = ? AND bezug_id = ? AND stufe = 'alarm' ORDER BY id",
        )
        .bind(typ)
        .bind(bezug)
        .fetch_all(&w.pool)
        .await
        .unwrap();
        // Die jüngste Zeile jedes Empfängers.
        let mut juengste: Vec<(i64, i64)> = Vec::new();
        for z in &zeilen {
            juengste.retain(|(b, _)| *b != z.1);
            juengste.push((z.1, z.0));
        }
        juengste.sort_unstable();
        assert!(zeilen.len() > juengste.len(), "{typ}: {zeilen:?}");
        let mut offene: Vec<(i64, i64)> = zeilen
            .iter()
            .filter(|z| z.3.is_none())
            .map(|z| (z.1, z.0))
            .collect();
        offene.sort_unstable();
        assert_eq!(offene, juengste, "{typ}: {zeilen:?}");

        w.uebernommen(&w.anna_cookie, typ, bezug).await;
        let mut rx = w.live.abonniere(w.einsatz);
        ablauf::rufe_wieder(&w.pool, &w.live, Utc::now() + Duration::minutes(16)).await;
        assert_eq!(gerufen(&mut rx), juengste, "{typ}");
    }
}

/// Alle Schreibwege, die als Handlung zählen, je an einem eigenen Bezug, der so steht, dass der
/// Weg gelingt.
async fn wege(w: &Welt) -> Vec<Weg> {
    let e = w.einsatz;
    let mut wege: Vec<Weg> = Vec::new();

    let text = json!({
        "auftrag_text": "Deich prüfen",
        "empfaenger": [{ "empfaenger_typ": "funktion", "funktion_text": "Bauhof" }],
    });
    for (name, methode, rest, body) in [
        (
            "setze_status",
            "POST",
            "/status",
            json!({"status": "gesichtet"}),
        ),
        ("erteile_auftrag_tx", "POST", "/task", text),
        (
            "verknuepfe_auftrag_tx",
            "PUT",
            "/task",
            json!({"task_id": w.auftrag(e).await.0}),
        ),
        ("als_lagerelevant", "POST", "/situation-relevant", json!({})),
        (
            "korrigieren",
            "PATCH",
            "",
            json!({"prioritaet": "dringend"}),
        ),
    ] {
        let (m, _) = w.meldung().await;
        let pfad = format!("reports/{m}{rest}");
        wege.push((name, "meldung", m, methode, pfad, Some(body)));
    }
    let m = sofortmeldung(w).await;
    let pfad = format!("reports/{m}/confirm");
    wege.push(("bestaetige_tx", "meldung", m, "POST", pfad, None));
    let (m, _) = w.meldung().await;
    let pfad = format!("reports/{m}/task");
    let auftrag = json!({"task_id": w.auftrag(e).await.0});
    senden(w, "verknüpfen", "PUT", &pfad, Some(&auftrag)).await;
    wege.push(("loese_auftrag_tx", "meldung", m, "DELETE", pfad, None));

    let in_arbeit = json!({"status": "in_arbeit"});
    let vollzogen = json!({"status": "vollzogen", "vollzugsmeldung": "Fertig"});
    for (name, vorher, methode, rest, body) in [
        (
            "set_in_arbeit",
            None,
            "POST",
            "/execution",
            Some(in_arbeit.clone()),
        ),
        (
            "set_offen",
            Some(&in_arbeit),
            "POST",
            "/execution",
            Some(json!({"status": "offen"})),
        ),
        (
            "melde_vollzug_tx",
            None,
            "POST",
            "/execution",
            Some(vollzogen.clone()),
        ),
        ("nimm_ab", Some(&vollzogen), "POST", "/accept", None),
        (
            "berichtigen_tx",
            None,
            "PATCH",
            "",
            Some(json!({"prioritaet": "sofort"})),
        ),
        (
            "aufheben_tx",
            None,
            "POST",
            "/void",
            Some(json!({"grund": "Lage"})),
        ),
    ] {
        let (a, _) = w.auftrag(e).await;
        if let Some(vorher) = vorher {
            senden(
                w,
                name,
                "POST",
                &format!("tasks/{a}/execution"),
                Some(vorher),
            )
            .await;
        }
        wege.push((
            name,
            "auftrag",
            a,
            methode,
            format!("tasks/{a}{rest}"),
            body,
        ));
    }
    let (a, _) = w.auftrag(e).await;
    let zeile: i64 = sqlx::query_scalar("SELECT id FROM auftrag_empfaenger WHERE auftrag_id = ?")
        .bind(a)
        .fetch_one(&w.pool)
        .await
        .unwrap();
    let pfad = format!("tasks/{a}/recipients/{zeile}/acknowledge");
    wege.push(("quittiere_empfaenger", "auftrag", a, "POST", pfad, None));

    let s = w.abloesung("Florian 1").await;
    let laenger = Some(json!({"rhythmus_minuten": 300}));
    let pfad = format!("reliefs/{s}");
    wege.push(("aendern_tx", "abloesung", s, "PATCH", pfad, laenger));
    let s = w.abloesung("Florian 2").await;
    let abloeser = einheit_bilden(&w.app, &w.admin, e, "Florian 3").await;
    let plan = Some(json!({"abloeser_ids": [abloeser]}));
    let pfad = format!("reliefs/{s}/execution");
    wege.push(("vollziehen_tx", "abloesung", s, "POST", pfad, plan));
    let s = w.abloesung("Florian 4").await;
    let abloeser = einheit_bilden(&w.app, &w.admin, e, "Florian 5").await;
    let plan = json!({"abloeser_ids": [abloeser]});
    let pfad = format!("reliefs/{s}/execution");
    senden(w, "Vollzug", "POST", &pfad, Some(&plan)).await;
    let pfad = format!("{pfad}/undo");
    wege.push(("zuruecknehmen", "abloesung", s, "POST", pfad, None));

    let p = w.person().await;
    let feld = Some(json!({"vorname": "Kim"}));
    let pfad = format!("persons/{p}");
    wege.push(("aktualisiere", "person", p, "PATCH", pfad, feld));
    let p = w.person().await;
    let gefunden = Some(json!({"status": "betroffen"}));
    let pfad = format!("persons/{p}/status");
    wege.push(("wechsle_status_tx", "person", p, "POST", pfad, gefunden));
    wege.extend(wege_im_verlauf(w).await);
    assert_eq!(wege.len(), 38);
    wege
}

/// Die Wege, die an einer Person anhängen statt sie selbst zu ändern.
async fn wege_im_verlauf(w: &Welt) -> Vec<Weg> {
    let e = w.einsatz;
    let mut wege: Vec<Weg> = Vec::new();
    let massnahme = json!({"art": "zugang"});
    let verletzung = json!({"ansicht": "vorn", "region": "thorax", "art": "wunde_blutung"});
    for (name, rest, body) in [
        ("sichtung", "triage", json!({"kategorie": "sk2"})),
        (
            "verbleib",
            "whereabouts",
            json!({"art": "transport", "ziel": "Klinik"}),
        ),
        ("notiz", "notes", json!({"text": "Ansprechbar"})),
        ("transport", "transport", json!({"prioritaet": "normal"})),
        ("anlass", "reason", json!({"anlass": "verletzung"})),
        ("massnahme", "interventions", massnahme.clone()),
        ("verletzung", "injuries", verletzung.clone()),
    ] {
        let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
        let pfad = format!("persons/{p}/{rest}");
        wege.push((name, "person", p, "POST", pfad, Some(body)));
    }
    for (name, rest, body) in [
        ("massnahme_aufheben", "interventions", massnahme),
        ("verletzung_aufheben", "injuries", verletzung),
    ] {
        let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
        let pfad = format!("persons/{p}/{rest}");
        let i = id(&senden(w, name, "POST", &pfad, Some(&body)).await);
        let pfad = format!("{pfad}/{i}/void");
        wege.push((name, "person", p, "POST", pfad, None));
    }

    // Der Abgleich betrifft beide Personen.
    let mut paare = Vec::new();
    for _ in 0..5 {
        let g = person_anlegen(&w.app, &w.admin, e, r#"{"status":"betroffen"}"#).await;
        paare.push((w.person().await, g));
    }
    let gefunden = |g: i64| Some(json!({"gefunden_person_id": g}));
    let (p, g) = paare[0];
    let pfad = format!("persons/{p}/matches");
    wege.push(("abgleich_vermisst", "person", p, "POST", pfad, gefunden(g)));
    let (p, g) = paare[1];
    let pfad = format!("persons/{p}/matches");
    wege.push(("abgleich_gefunden", "person", g, "POST", pfad, gefunden(g)));
    for (nr, name, an_gefundener, entscheidung) in [
        (2, "verwerfen_vermisst", false, "verworfen"),
        (3, "verwerfen_gefunden", true, "verworfen"),
        (4, "bestaetigen_vermisst", false, "bestaetigt"),
    ] {
        let (p, g) = paare[nr];
        let pfad = format!("persons/{p}/matches");
        let a = id(&senden(w, name, "POST", &pfad, gefunden(g).as_ref()).await);
        let body = Some(json!({"entscheidung": entscheidung}));
        let bezug = if an_gefundener { g } else { p };
        let pfad = format!("{pfad}/{a}/decision");
        wege.push((name, "person", bezug, "POST", pfad, body));
    }

    let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
    let pfad = format!("persons/{p}/attachments");
    wege.push(("anhang_ablegen", "person", p, UPLOAD, pfad, None));
    let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
    let pfad = format!("persons/{p}/attachments");
    let i = id(&senden(w, "Anhang", UPLOAD, &pfad, None).await);
    let pfad = format!("{pfad}/{i}");
    wege.push(("anhang_entfernen", "person", p, "DELETE", pfad, None));

    let bhp = json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"});
    let uhs = id(&w.anlegen(e, "uhs", bhp).await);
    let aktiv = json!({"status": "aktiv"});
    let pfad = format!("uhs/{uhs}/status");
    senden(w, "UHS", "POST", &pfad, Some(&aktiv)).await;
    let eintritt = json!({"art": "eintritt", "uhs_id": uhs});
    let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
    let pfad = format!("persons/{p}/uhs-occupancy");
    let body = Some(eintritt.clone());
    wege.push(("uhs_belegung", "person", p, "POST", pfad, body));
    let p = person_anlegen(&w.app, &w.admin, e, "{}").await;
    let pfad = format!("persons/{p}/uhs-occupancy");
    senden(w, "Eintritt", "POST", &pfad, Some(&eintritt)).await;
    let austritt = json!({"art": "austritt"});
    let b = id(&senden(w, "Austritt", "POST", &pfad, Some(&austritt)).await);
    let pfad = format!("{pfad}/{b}/undo");
    wege.push(("uhs_austritt_zurueck", "person", p, "POST", pfad, None));

    let halle = json!({"bezeichnung": "Turnhalle", "art": "notunterkunft",
        "kapazitaet_personen": 50, "belegungsart": "gezaehlt"});
    let stelle = id(&w.anlegen(e, "care/positions", halle).await);
    let familie = json!({"personen": [
        {"name": "Weber", "vorname": "Anna", "kostform": "normal"},
        {"name": "Weber", "vorname": "Tom", "kostform": "normal"},
    ]});
    let pfad = format!("care/positions/{stelle}/registrations");
    let v = senden(w, "Haushalt", "POST", &pfad, Some(&familie)).await;
    let p = id(&v["personen"][1]);
    let pfad = format!("care/positions/{stelle}/persons/{p}/household");
    let neu = Some(json!({"neuer_haushalt": true}));
    wege.push(("haushalt_aendern_tx", "person", p, "PUT", pfad, neu));
    wege
}

/// Frist der Übernahme nach dem Weg, wenn sie davor `minuten` ab jetzt lag.
async fn frist_nach_weg(w: &Welt, weg: &Weg, minuten: i64) -> (String, String) {
    let (name, typ, bezug, methode, pfad, body) = weg;
    let u = id(&w.uebernommen(&w.anna_cookie, typ, *bezug).await);
    let vorher = zeit::formatiere_utc(Utc::now() + Duration::minutes(minuten));
    w.frist_setzen(u, &vorher).await;
    senden(w, name, methode, pfad, body.as_ref()).await;
    (vorher, uebernahme_zeiten(w, u).await.1)
}

#[tokio::test]
async fn handlung_setzt_die_frist_neu() {
    let w = welt().await;
    let mut ohne_neue_frist = Vec::new();
    for weg in wege(&w).await {
        let (_, frist) = frist_nach_weg(&w, &weg, 2).await;
        let ab_jetzt = zeit::parse_utc(&frist).unwrap() - Utc::now();
        if (ab_jetzt - Duration::minutes(15)).num_seconds().abs() > 5 {
            ohne_neue_frist.push(weg.0);
        }
    }
    assert!(ohne_neue_frist.is_empty(), "{ohne_neue_frist:?}");
}

#[tokio::test]
async fn touch_verkuerzt_60_minuten_nicht() {
    let w = welt().await;
    for weg in wege(&w).await {
        let (vorher, frist) = frist_nach_weg(&w, &weg, 60).await;
        assert_eq!(frist, vorher, "{}", weg.0);
    }
}

/// Zwischen Ablauf und Takt gelingt der Schreibweg, die Übernahme lebt davon nicht wieder auf.
#[tokio::test]
async fn handlung_belebt_keine_abgelaufene_uebernahme() {
    let w = welt().await;
    let (m, _) = w.meldung().await;
    let weg: Weg = (
        "setze_status",
        "meldung",
        m,
        "POST",
        format!("reports/{m}/status"),
        Some(json!({"status": "gesichtet"})),
    );
    let (vorher, frist) = frist_nach_weg(&w, &weg, -1).await;
    assert_eq!(frist, vorher);
}

/// Ein Aufruf, der nichts ändert, ist keine Handlung: derselbe Status, derselbe Lage-Text, eine
/// noch einmal übertragene Notiz.
#[tokio::test]
async fn aufruf_ohne_aenderung_verlaengert_nicht() {
    let w = welt().await;
    let (status, _) = w.meldung().await;
    let (lage, _) = w.meldung().await;
    let p = w.person().await;
    let notiz = json!({"text": "Ansprechbar", "client_id": "notiz-1"});
    let mut verlaengert = Vec::new();
    for (name, typ, bezug, pfad, body) in [
        (
            "setze_status",
            "meldung",
            status,
            format!("reports/{status}/status"),
            json!({"status": "gesichtet"}),
        ),
        (
            "als_lagerelevant",
            "meldung",
            lage,
            format!("reports/{lage}/situation-relevant"),
            json!({}),
        ),
        ("notiz", "person", p, format!("persons/{p}/notes"), notiz),
    ] {
        senden(&w, name, "POST", &pfad, Some(&body)).await;
        let weg: Weg = (name, typ, bezug, "POST", pfad, Some(body));
        let (vorher, frist) = frist_nach_weg(&w, &weg, 2).await;
        if frist != vorher {
            verlaengert.push(name);
        }
    }
    assert!(verlaengert.is_empty(), "{verlaengert:?}");
}

/// Der Storno einer Person beendet die Sache, auch wenn er sie aus einer Unfallhilfsstelle
/// austrägt: der Austritt danach ist keine neue Handlung.
#[tokio::test]
async fn storno_einer_belegten_person_verlaengert_nicht() {
    let w = welt().await;
    let bhp = json!({"typ": "behandlungsplatz", "bezeichnung": "BHP Nord"});
    let uhs = id(&w.anlegen(w.einsatz, "uhs", bhp).await);
    let aktiv = json!({"status": "aktiv"});
    let pfad = format!("uhs/{uhs}/status");
    senden(&w, "UHS", "POST", &pfad, Some(&aktiv)).await;
    let p = w.person().await;
    let eintritt = json!({"art": "eintritt", "uhs_id": uhs});
    let pfad = format!("persons/{p}/uhs-occupancy");
    senden(&w, "Eintritt", "POST", &pfad, Some(&eintritt)).await;
    let weg: Weg = (
        "storno",
        "person",
        p,
        "DELETE",
        format!("persons/{p}"),
        None,
    );
    let (vorher, frist) = frist_nach_weg(&w, &weg, 2).await;
    assert_eq!(frist, vorher);
    let austritte: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM person_uhs_belegung WHERE person_id = ? AND art = 'austritt'",
    )
    .bind(p)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(austritte, 1);
}

/// LLH-2671: Eine Schicht von vier Stunden, deren Block im Schichtplan zur selben Zeit endet:
/// nach Rangfolge wie laut Plan zu `faellig` fällig. Liefert Schicht und Einheit.
async fn schicht_mit_gleicher_frist(w: &Welt, einheit: &str, faellig: DateTime<Utc>) -> (i64, i64) {
    let e = einheit_bilden(&w.app, &w.admin, w.einsatz, einheit).await;
    let von = zeit::formatiere_utc(faellig - Duration::hours(4));
    let schicht = json!({"einheit_id": e, "beginn_at": von, "rhythmus_minuten": 240});
    (id(&w.anlegen(w.einsatz, "reliefs", schicht).await), e)
}

async fn block_anlegen(w: &Welt, einheit: i64, faellig: DateTime<Utc>) {
    let block = json!({
        "posten": {"art": "einheit", "einheit_id": einheit},
        "von": zeit::formatiere_utc(faellig - Duration::hours(4)),
        "bis": zeit::formatiere_utc(faellig),
        "personen": [],
    });
    w.anlegen(w.einsatz, "reliefs/shift-plan/blocks", block)
        .await;
}

async fn block_loeschen(w: &Welt, einheit: i64) {
    let (bid, version): (i64, i64) =
        sqlx::query_as("SELECT id, version FROM einsatz_planschicht WHERE einheit_id = ?")
            .bind(einheit)
            .fetch_one(&w.pool)
            .await
            .unwrap();
    let rest = format!("reliefs/shift-plan/blocks/{bid}?version={version}");
    senden(w, "Block löschen", "DELETE", &rest, None).await;
}

async fn laut_plan(w: &Welt, schicht: i64) -> bool {
    sqlx::query_scalar("SELECT faellig_laut_plan FROM einsatz_abloesung WHERE id = ?")
        .bind(schicht)
        .fetch_one(&w.pool)
        .await
        .unwrap()
}

/// Offene Alarmzeilen zu einem Bezug: (Empfänger, gesehen).
async fn offene_zu(w: &Welt, bezug_typ: &str, bezug_id: i64) -> Vec<(i64, bool)> {
    sqlx::query_as(
        "SELECT benutzer_id, quittiert_at IS NOT NULL FROM benachrichtigung \
         WHERE stufe = 'alarm' AND bezug_typ = ? AND bezug_id = ? AND erledigt_at IS NULL \
         ORDER BY benutzer_id",
    )
    .bind(bezug_typ)
    .bind(bezug_id)
    .fetch_all(&w.pool)
    .await
    .unwrap()
}

/// LLH-2671: Wechselt eine schon gemeldete Schicht bei gleicher Fälligkeit von „laut Plan“ zur
/// eigenen Frist, steht ihr offener Alarm danach an ihr. Gesehen bleibt gesehen, und niemand hört
/// ihn noch einmal.
#[tokio::test]
async fn alarm_folgt_vom_plan_zur_eigenen_frist() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let minute = faellig.timestamp() / 60;
    let (s, e) = schicht_mit_gleicher_frist(&w, "Florian 1", faellig).await;
    block_anlegen(&w, e, faellig).await;
    assert!(laut_plan(&w, s).await);
    takt(&w, Utc::now()).await;
    let vorher = offene_zu(&w, "schichtplan_wechsel", minute).await;
    assert!(!vorher.is_empty());
    let annas = alarm_von(&w, "abloesung_faellig", minute, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;

    let mut rx = w.live.abonniere(w.einsatz);
    block_loeschen(&w, e).await;
    assert!(!laut_plan(&w, s).await);
    takt(&w, Utc::now()).await;
    assert_eq!(gerufen(&mut rx), Vec::new(), "niemand hört ihn noch einmal");
    let nachher = offene_zu(&w, "abloesung", s).await;
    let erwartet: Vec<(i64, bool)> = vorher.iter().map(|(b, _)| (*b, *b == w.anna)).collect();
    assert_eq!(nachher, erwartet, "der Alarm steht an der Schicht");
    assert!(offene_zu(&w, "schichtplan_wechsel", minute)
        .await
        .is_empty());
}

/// LLH-2671: umgekehrt, von der eigenen Frist zu „laut Plan“: der Alarm steht danach am Zeitpunkt.
#[tokio::test]
async fn alarm_folgt_von_der_eigenen_frist_zum_plan() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let minute = faellig.timestamp() / 60;
    let (s, e) = schicht_mit_gleicher_frist(&w, "Florian 1", faellig).await;
    assert!(!laut_plan(&w, s).await);
    takt(&w, Utc::now()).await;
    let vorher = offene_zu(&w, "abloesung", s).await;
    assert!(!vorher.is_empty());
    let annas = alarm_von(&w, "abloesung_faellig", s, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;

    let mut rx = w.live.abonniere(w.einsatz);
    block_anlegen(&w, e, faellig).await;
    assert!(laut_plan(&w, s).await);
    takt(&w, Utc::now()).await;
    assert_eq!(gerufen(&mut rx), Vec::new(), "niemand hört ihn noch einmal");
    let nachher = offene_zu(&w, "schichtplan_wechsel", minute).await;
    let erwartet: Vec<(i64, bool)> = vorher.iter().map(|(b, _)| (*b, *b == w.anna)).collect();
    assert_eq!(nachher, erwartet, "der Alarm steht am Zeitpunkt");
    assert!(offene_zu(&w, "abloesung", s).await.is_empty());
}

/// LLH-2671: Läuft zum Zeitpunkt noch eine andere Schicht laut Plan, bleibt ihr gebündelter Alarm
/// stehen, und die Schicht mit eigener Frist bekommt eine Kopie mit demselben „Gesehen“.
#[tokio::test]
async fn alarm_zur_eigenen_frist_laesst_den_zeitpunkt_den_uebrigen() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let minute = faellig.timestamp() / 60;
    let (_, e1) = schicht_mit_gleicher_frist(&w, "Florian 1", faellig).await;
    let (s2, e2) = schicht_mit_gleicher_frist(&w, "Florian 2", faellig).await;
    block_anlegen(&w, e1, faellig).await;
    block_anlegen(&w, e2, faellig).await;
    takt(&w, Utc::now()).await;
    let annas = alarm_von(&w, "abloesung_faellig", minute, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, annas).await;
    let vorher = offene_zu(&w, "schichtplan_wechsel", minute).await;

    let mut rx = w.live.abonniere(w.einsatz);
    block_loeschen(&w, e2).await;
    takt(&w, Utc::now()).await;
    assert_eq!(gerufen(&mut rx), Vec::new());
    assert_eq!(offene_zu(&w, "schichtplan_wechsel", minute).await, vorher);
    assert_eq!(offene_zu(&w, "abloesung", s2).await, vorher);
}

/// LLH-2671: Hat eine Schicht laut Plan schon die Vorwarnung, schweigt ihre Fälligkeit. Wechselt
/// sie danach zur eigenen Frist, alarmiert sie einmal (Ruben 28.12.), dann nicht noch einmal.
#[tokio::test]
async fn schicht_ohne_alarm_meldet_nach_dem_wechsel_einmal() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let (s, e) = schicht_mit_gleicher_frist(&w, "Florian 1", faellig).await;
    block_anlegen(&w, e, faellig).await;
    takt(&w, Utc::now()).await;
    // Wie nach einer ausgelösten Vorwarnung: die Fälligkeit hat ausgelöst und nichts gemeldet.
    sqlx::query("DELETE FROM benachrichtigung")
        .execute(&w.pool)
        .await
        .unwrap();

    let mut rx = w.live.abonniere(w.einsatz);
    block_loeschen(&w, e).await;
    takt(&w, Utc::now()).await;
    let gerufene: Vec<i64> = gerufen(&mut rx).into_iter().map(|(b, _)| b).collect();
    let offen: Vec<i64> = offene_zu(&w, "abloesung", s)
        .await
        .into_iter()
        .map(|(b, gesehen)| {
            assert!(!gesehen);
            b
        })
        .collect();
    assert!(!offen.is_empty());
    assert_eq!(gerufene, offen);
    takt(&w, Utc::now()).await;
    assert_eq!(gerufen(&mut rx), Vec::new(), "einmal");
}

/// LLH-2671: Kommt die Schicht zu einem Zeitpunkt, dessen gebündelter Alarm schon steht, hat danach
/// jeder Empfänger dort eine Zeile; ungesehen bleibt, wer eine davon noch nicht gesehen hat.
#[tokio::test]
async fn alarm_zum_plan_fuehrt_zum_bestehenden_zusammen() {
    let w = welt().await;
    let faellig = vor(60).duration_trunc(Duration::minutes(5)).unwrap();
    let minute = faellig.timestamp() / 60;
    let (_, e1) = schicht_mit_gleicher_frist(&w, "Florian 1", faellig).await;
    let (s2, e2) = schicht_mit_gleicher_frist(&w, "Florian 2", faellig).await;
    block_anlegen(&w, e1, faellig).await;
    takt(&w, Utc::now()).await;
    let wechsel = alarm_von(&w, "abloesung_faellig", minute, w.anna).await.0;
    gesehen(&w, &w.anna_cookie, wechsel).await;
    let eigene = offene_zu(&w, "abloesung", s2).await;
    assert!(!eigene.is_empty());

    let mut rx = w.live.abonniere(w.einsatz);
    block_anlegen(&w, e2, faellig).await;
    assert!(laut_plan(&w, s2).await);
    takt(&w, Utc::now()).await;
    assert_eq!(gerufen(&mut rx), Vec::new());
    let erwartet: Vec<(i64, bool)> = eigene.iter().map(|(b, _)| (*b, false)).collect();
    assert_eq!(offene_zu(&w, "schichtplan_wechsel", minute).await, erwartet);
    assert!(offene_zu(&w, "abloesung", s2).await.is_empty());
}
