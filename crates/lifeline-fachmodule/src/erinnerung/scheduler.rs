//! Zeitbasierter Scheduler für Erinnerungen: ein dünner Tokio-`interval`-Task
//! ruft periodisch `tick_einmal`. Die Fälligkeit ist aus `faellig_at` abgeleitet
//! (siehe repo) — ein verpasster Tick verzögert nur den Live-Nudge, nicht die
//! Korrektheit der offenen Liste.

use crate::erinnerung::faelligkeit::naechste_faelligkeit;
use crate::erinnerung::repo;
use crate::live::LiveEvent;
use crate::live::LiveHub;
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;
use std::time::Duration;

/// Pollintervall des Schedulers.
const TICK_SEKUNDEN: u64 = 30;

/// Ein Scheduler-Durchlauf für den Zeitpunkt `jetzt`. Publiziert je fälliger
/// Erinnerung ein SSE-Event `erinnerung` (Payload `{einsatz_id, erinnerung_id,
/// bezug_typ, bezug_id}`), meldet ihre Benachrichtigung (`super::benachrichtigung`) und
/// schreibt wiederkehrende per skip-forward fort.
/// Async + injiziertes `jetzt` = deterministisch testbar.
pub async fn tick_einmal(pool: &SqlitePool, live: &LiveHub, jetzt: DateTime<Utc>) -> usize {
    // Benachrichtigungen abräumen (LLH-1207, design.md D1): quittierte nach 24 h, unquittierte
    // 24 h nach dem letzten Ruf, ein nicht erledigter Alarm eines laufenden Einsatzes nicht
    // (LLH-2662). Ein Fehler hier hält die Erinnerungen nicht auf.
    if let Err(e) = crate::benachrichtigung::repo::aufraeumen(pool, jetzt).await {
        tracing::warn!("Benachrichtigungen nicht abgeräumt: {e}");
    }
    // Ausgang und Eingang der Hinweise über den Hub (LLH-1495, design.md D2).
    if let Err(e) = crate::instanz::spiegel::hinweis::aufraeumen(pool, jetzt).await {
        tracing::warn!("Hinweise über den Hub nicht abgeräumt: {e}");
    }
    // Lagebesprechung steht an (LLH-1215, design.md D10): 10 min vorher und bei Termin an den
    // Stab. Eigene Fehler und Panics halten die Erinnerungen nicht auf.
    isoliert(
        "Lagebesprechung",
        crate::lagebesprechung::ankuendigung::ankuendigen(pool, live, jetzt),
    )
    .await;
    // Rückmeldung überfällig (LLH-1425): je Überfälligkeit einer Einheit einmal an die, die
    // Meldungen bearbeiten. Eigene Fehler und Panics halten die Erinnerungen nicht auf.
    isoliert(
        "Rückmeldung",
        crate::meldung::rueckmeldung::ueberfaellige_melden(pool, live, jetzt),
    )
    .await;
    // Dienst zu lang (LLH-2277): je Dienststrecke einer Einheit einmal an die Ablösung.
    isoliert(
        "Dienststrecke",
        crate::zeitachse::einstufung::zu_lange_melden(pool, live, jetzt),
    )
    .await;
    // Nachforderung überfällig (LLH-2277): je erwarteter Zeit einmal an Ersteller und S4.
    isoliert(
        "Nachforderung",
        crate::nachforderung::benachrichtigung::ueberfaellige_melden(pool, live, jetzt),
    )
    .await;
    // Wechsel an UHS und Pause fällig (LLH-2277): je Zeitpunkt einmal an die Ablösung.
    isoliert(
        "Planwechsel",
        crate::abloesung::schichtplan::hinweis::faellige_melden(pool, live, jetzt),
    )
    .await;
    // Kopplung läuft ab (LLH-2277): je Ablaufzeit eines Geräts einmal an die Einsatzleitung.
    isoliert(
        "Kopplungsablauf",
        crate::geraet::ablauf::vorwarnen(pool, live, jetzt),
    )
    .await;
    // Übernahme ohne Handlung abgelaufen (LLH-2662): sie endet, ihr offener Alarm ruft wieder.
    isoliert(
        "Übernahme",
        crate::uebernahme::ablauf::rufe_wieder(pool, live, jetzt),
    )
    .await;
    let jetzt_s = crate::zeit::formatiere_utc(jetzt);
    // Freigabe einer Anbindung abgelaufen (LLH-2337): Ende ins ETB, mit dem Zeitpunkt des Ablaufs.
    isoliert(
        "Freigabeablauf",
        crate::public_api::freigabe_ablauf::abgelaufene_beenden(pool, live, &jetzt_s),
    )
    .await;
    let faellige = match repo::faellige_zum_ausloesen(pool, &jetzt_s).await {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Scheduler-Abfrage fehlgeschlagen: {e}");
            return 0;
        }
    };

    let mut ausgeloest = 0;
    for f in &faellige {
        // Jede Zeile für sich (LFH-924): eine Panic in einer Zeile kostet nur diese, nicht den
        // Tick und nicht die Zeilen dahinter.
        let wofuer = format!("Erinnerung {}", f.id);
        if isoliert(&wofuer, loese_aus(pool, live, f, jetzt, &jetzt_s)).await == Some(true) {
            ausgeloest += 1;
        }
    }
    ausgeloest
}

/// Löst eine fällige Erinnerung aus; `false`, wenn ein DB-Schreib scheiterte und sie im
/// nächsten Tick erneut drankommt.
async fn loese_aus(
    pool: &SqlitePool,
    live: &LiveHub,
    f: &repo::FaelligeErinnerung,
    jetzt: DateTime<Utc>,
    jetzt_s: &str,
) -> bool {
    // Eskalation einer bestätigungspflichtigen Sofortmeldung (LFH-97) ZUERST: die Auto-Frist-
    // Erinnerung trägt bezug_typ='meldung' + die Meldungs-ID. setze_eskaliert ist One-Shot
    // (eskaliert=0-Guard) und prüft unbestätigt+überfällig. Bewusst VOR markiere_ausgeloest:
    // schlägt der DB-Schreib fehl, wird NICHT markiert (`false`) → der einmalige Reminder
    // bleibt fällig und wird nächsten Tick erneut versucht, statt die Eskalation + das
    // Re-Highlight dauerhaft zu verlieren. Reitet auf demselben Tick, kein neuer Timer.
    let mut eskaliert_mid: Option<i64> = None;
    if f.bezug_typ.as_deref() == Some(crate::kommunikation::OBJEKT_MELDUNG) {
        if let Some(mid) = f.bezug_id {
            match crate::meldung::repo::setze_eskaliert(pool, mid, jetzt_s).await {
                Ok(true) => eskaliert_mid = Some(mid),
                Ok(false) => {}
                Err(e) => {
                    tracing::warn!("Eskalation Meldung {mid} fehlgeschlagen: {e}");
                    return false;
                }
            }
        }
    }
    let neu = match (f.intervall_minuten, crate::zeit::parse_utc(&f.faellig_at)) {
        (Some(iv), Some(fa)) if iv > 0 => {
            let neu = naechste_faelligkeit(fa, iv, jetzt).map(crate::zeit::formatiere_utc);
            if neu.is_none() {
                // Giftzeile (LFH-924): kein darstellbarer nächster Slot. Einmal auslösen und
                // stehen lassen, statt den Planer daran sterben zu lassen.
                tracing::warn!(
                    "Erinnerung {id}: kein nächster Slot (fällig {fa}, Intervall {iv} min), \
                     nur als ausgelöst markiert",
                    id = f.id,
                    fa = f.faellig_at
                );
            }
            neu
        }
        _ => None, // einmalig oder unparsbar → nur als ausgelöst markieren
    };
    if let Err(e) = repo::markiere_ausgeloest(pool, f.id, neu.as_deref(), jetzt_s).await {
        tracing::warn!("Scheduler-Update {id} fehlgeschlagen: {e}", id = f.id);
        return false;
    }
    live.publiziere_event(
        f.einsatz_id,
        LiveEvent::Erinnerung,
        serde_json::json!({
            "einsatz_id": f.einsatz_id,
            "erinnerung_id": f.id,
            "bezug_typ": f.bezug_typ,
            "bezug_id": f.bezug_id,
        })
        .to_string(),
    );
    // Ablösungsfrist (LFH-635): zusätzlich das Modul-Event `abloesung` mit `art` (Spec
    // `kraefte-abloesung`, „Kopplung an den Erinnerungs-Scheduler“). Das Gate von `erinnerung`
    // erreicht nur Leser des Moduls `erinnerungen`; die Ablösungsliste frischen so auch die auf,
    // die nur die Ablösung führen. Ton und Toast trägt seit LLH-1209 die Benachrichtigung unten.
    let art = match f.bezug_typ.as_deref() {
        Some(crate::kommunikation::OBJEKT_ABLOESUNG) => Some("faellig"),
        Some(crate::kommunikation::OBJEKT_ABLOESUNG_VORWARNUNG) => Some("vorwarnung"),
        _ => None,
    };
    if let (Some(art), Some(abloesung_id)) = (art, f.bezug_id) {
        // Die Fälligkeit der Schicht, nicht die der Vorwarn-Frist: der Hinweis nennt die
        // Uhrzeit, zu der abgelöst werden muss. Seit LLH-1122 liegt die Vorwarnung je
        // Schichtmodell verschieden weit davor; gelesen wird deshalb die Schicht selbst. Fehlt
        // sie (inzwischen gelöscht), gilt die Vorgabe von 30 min.
        let faellig_at = match art {
            "vorwarnung" => match schicht_faellig_at(pool, abloesung_id).await {
                Some(faellig_at) => faellig_at,
                None => crate::zeit::plus_minuten(
                    &f.faellig_at,
                    crate::abloesung::VORWARNUNG_VORGABE_MINUTEN,
                )
                .unwrap_or_else(|| f.faellig_at.clone()),
            },
            _ => f.faellig_at.clone(),
        };
        live.publiziere_event(
            f.einsatz_id,
            LiveEvent::Abloesung,
            serde_json::json!({
                "einsatz_id": f.einsatz_id,
                "abloesung_id": abloesung_id,
                "art": art,
                "titel": f.titel,
                "faellig_at": faellig_at,
            })
            .to_string(),
        );
    }
    // Re-Highlight nur bei frischer Eskalation (ein Event, kein Spam auf Folge-Ticks). Das
    // Ereignis frischt die Meldungslisten auf (der Merker `eskaliert` ändert sich); alarmiert
    // wird über die Benachrichtigung.
    if let Some(mid) = eskaliert_mid {
        live.publiziere_objekt(f.einsatz_id, LiveEvent::Sofortmeldung, "meldung_id", mid);
    }
    // Benachrichtigung nach dem Merker (LLH-1209): ein erneuter Tick löst nicht noch einmal aus.
    super::benachrichtigung::melden(pool, live, f, eskaliert_mid).await;
    true
}

/// Gespeicherte Fälligkeit einer Schicht der Ablösung; `None`, wenn es sie nicht mehr gibt oder
/// das Lesen scheitert (geloggt, der Hinweis geht trotzdem hinaus).
async fn schicht_faellig_at(pool: &SqlitePool, abloesung_id: i64) -> Option<String> {
    sqlx::query_scalar("SELECT faellig_at FROM einsatz_abloesung WHERE id = ?")
        .bind(abloesung_id)
        .fetch_optional(pool)
        .await
        .unwrap_or_else(|e| {
            tracing::warn!("Fälligkeit der Schicht {abloesung_id} nicht lesbar: {e}");
            None
        })
}

pub use crate::erinnerung::isoliert;
/// Startet den Hintergrund-Scheduler (nur im Produktivlauf aus `main.rs`).
/// Dünner Wrapper um `tick_einmal`; die Logik selbst ist oben testbar.
pub fn starte_scheduler(pool: SqlitePool, live: LiveHub) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(TICK_SEKUNDEN));
        // Fenster für das Ende von Gerätekopplungen (LLH-1316): jeder Ablauf genau einmal, auch
        // wenn ein Takt länger braucht oder ausfällt.
        let mut fenster = crate::geraet::ablauf::AblaufFenster::ab(Utc::now());
        loop {
            ticker.tick().await;
            let jetzt = Utc::now();
            // Eine Panic im Tick beendet nur diesen Tick, nie die Schleife (LFH-924): das
            // JoinHandle wird verworfen, ein gestorbener Task fiele niemandem auf.
            isoliert("Tick", tick_einmal(&pool, &live, jetzt)).await;
            if let Some(Err(e)) = isoliert("Kopplungsende", fenster.takt(&pool, &live, jetzt)).await
            {
                tracing::warn!("Abgelaufene Gerätekopplungen nicht gemeldet: {e}");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::erinnerung::repo::ErinnerungDaten;

    fn t(s: &str) -> DateTime<Utc> {
        crate::zeit::parse_utc(s).unwrap()
    }

    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) VALUES (1,'L','l','h') RETURNING id")
            .fetch_one(pool).await.unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (b, e)
    }

    #[tokio::test]
    async fn einmalige_loest_genau_einmal_aus() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        repo::anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Einmal",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: None,
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        // Vor Fälligkeit: nichts.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 09:30:00")).await, 0);
        // Nach Fälligkeit: genau einmal.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        // Erneuter Tick: kein Doppel-Nudge.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:02:00")).await, 0);
    }

    #[tokio::test]
    async fn wiederkehrende_schiebt_faellig_at_per_skip_forward() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let r = repo::anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Lagemeldung",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: Some(30),
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        // Server „2h weg": jetzt 12:10 → ein Nudge, nächster Slot 12:30 (kein Sturm).
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 12:10:00")).await, 1);
        let nachher = repo::laden(&pool, r.id, "2026-06-11 12:10:00")
            .await
            .unwrap();
        assert_eq!(nachher.faellig_at, "2026-06-11 12:30:00");
        // Sofortiger zweiter Tick: nichts (12:30 > 12:10).
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 12:11:00")).await, 0);
    }

    #[tokio::test]
    async fn erledigte_loesen_nicht_aus() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let r = repo::anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "X",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: None,
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();
        repo::status_setzen(
            &pool,
            r.id,
            crate::erinnerung::STATUS_ERLEDIGT,
            "2026-06-11 09:30:00",
        )
        .await
        .unwrap();

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 0);
    }

    #[tokio::test]
    async fn faellige_publiziert_sse_event_erinnerung() {
        // Deckt das AK „Live-Auslösung über SSE" direkt ab: ein Abonnent des
        // Einsatz-LiveHub erhält beim Tick ein Event mit Tag `erinnerung`.
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        let r = repo::anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Lagemeldung",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: None,
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        let nachricht = rx.recv().await.unwrap();
        assert_eq!(nachricht.event.as_str(), "erinnerung");
        let v: serde_json::Value = serde_json::from_str(&nachricht.data).unwrap();
        assert_eq!(v["einsatz_id"], e);
        assert_eq!(v["erinnerung_id"], r.id);
        assert_eq!(v["bezug_typ"], serde_json::Value::Null);
        assert_eq!(v["bezug_id"], serde_json::Value::Null);
    }

    /// LFH-635: je Ablösungsfrist genau ein `abloesung`-Ereignis mit `art` — Vorwarnung und
    /// Fälligkeit je einmal, beim nächsten Tick keines mehr. Die Vorwarnung nennt die
    /// Fälligkeit der Schicht, nicht ihre eigene.
    #[tokio::test]
    async fn abloesungsfristen_publizieren_je_einmal_das_modul_event() {
        use crate::kommunikation::{OBJEKT_ABLOESUNG, OBJEKT_ABLOESUNG_VORWARNUNG};
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        let mut conn = pool.acquire().await.unwrap();
        repo::setze_auto_frist_tx(
            &mut conn,
            e,
            b,
            OBJEKT_ABLOESUNG_VORWARNUNG,
            9,
            "Ablösung in 30 min: Florian 1",
            "2026-09-22 15:00:00",
        )
        .await
        .unwrap();
        repo::setze_auto_frist_tx(
            &mut conn,
            e,
            b,
            OBJEKT_ABLOESUNG,
            9,
            "Ablösung fällig: Florian 1",
            "2026-09-22 15:30:00",
        )
        .await
        .unwrap();
        drop(conn);

        let abloesung_events = |rx: &mut tokio::sync::broadcast::Receiver<_>| {
            let mut v: Vec<serde_json::Value> = Vec::new();
            while let Ok(n) = rx.try_recv() {
                let n: crate::live::LiveNachricht = n;
                if n.event.as_str() == "abloesung" {
                    v.push(serde_json::from_str(&n.data).unwrap());
                }
            }
            v
        };

        tick_einmal(&pool, &live, t("2026-09-22 15:00:30")).await;
        let v = abloesung_events(&mut rx);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0]["art"], "vorwarnung");
        assert_eq!(v[0]["abloesung_id"], 9);
        assert_eq!(v[0]["faellig_at"], "2026-09-22 15:30:00");
        assert_eq!(v[0]["titel"], "Ablösung in 30 min: Florian 1");

        tick_einmal(&pool, &live, t("2026-09-22 15:30:30")).await;
        let v = abloesung_events(&mut rx);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0]["art"], "faellig");

        tick_einmal(&pool, &live, t("2026-09-22 15:31:00")).await;
        assert!(abloesung_events(&mut rx).is_empty(), "keine Wiederholung");
    }

    /// LLH-1122: die Vorwarnung liegt je Schichtmodell verschieden weit vor der Fälligkeit
    /// (hier 45 min). Das Ereignis nennt die gespeicherte Fälligkeit der Schicht, nicht die
    /// Vorwarnzeit + 30 min.
    #[tokio::test]
    async fn vorwarnung_nennt_die_faelligkeit_der_schicht() {
        use crate::kommunikation::OBJEKT_ABLOESUNG_VORWARNUNG;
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
             VALUES (?, ?, '2026-09-22 09:30:00', 360, 'einsatz', '2026-09-22 15:30:00', ?) \
             RETURNING id",
        )
        .bind(e)
        .bind(einheit)
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        let mut conn = pool.acquire().await.unwrap();
        repo::setze_auto_frist_tx(
            &mut conn,
            e,
            b,
            OBJEKT_ABLOESUNG_VORWARNUNG,
            schicht,
            "Ablösung in 45 min: Florian 1",
            "2026-09-22 14:45:00",
        )
        .await
        .unwrap();
        drop(conn);

        tick_einmal(&pool, &live, t("2026-09-22 14:45:30")).await;
        let mut gesehen = Vec::new();
        while let Ok(n) = rx.try_recv() {
            if n.event.as_str() == "abloesung" {
                gesehen.push(serde_json::from_str::<serde_json::Value>(&n.data).unwrap());
            }
        }
        assert_eq!(gesehen.len(), 1);
        assert_eq!(gesehen[0]["art"], "vorwarnung");
        assert_eq!(gesehen[0]["faellig_at"], "2026-09-22 15:30:00");
    }

    /// LFH-97: die Auto-Frist-Erinnerung einer bestätigungspflichtigen Sofortmeldung
    /// (bezug_typ='meldung') eskaliert die Meldung beim Frist-Tick und re-highlightet via
    /// SSE-Tag 'sofortmeldung' — auf demselben Tick, ohne Fremdtabellen-Polling.
    #[tokio::test]
    async fn meldung_frist_eskaliert_und_publiziert_sofortmeldung() {
        use crate::kommunikation::OBJEKT_MELDUNG;
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);

        // Bestätigungspflichtige Sofortmeldung + Auto-Frist-Erinnerung mit Bezug.
        let m = crate::meldung::repo::anlegen(
            &pool,
            e,
            b,
            crate::meldung::repo::MeldungDaten {
                absender: "Florian Nord 1",
                empfaenger: None,
                empfaenger_funktion: None,
                meldeweg: "funk",
                inhalt: "MANV",
                meldungsart: crate::meldung::ART_SOFORTMELDUNG,
                prioritaet: crate::meldung::PRIO_SOFORT,
                richtung: "intern",
                ereigniszeit: "2026-06-11 09:55:00",
                eingang_at: "2026-06-11 09:55:00",
                bestaetigung_pflicht: true,
                bestaetigung_frist_at: Some("2026-06-11 10:00:00"),
                einheit_id: None,
                abschnitt_id: None,
                geo: None,
                lage_ort: None,
            },
        )
        .await
        .unwrap();
        repo::anlegen_aus_frist(
            &pool,
            e,
            b,
            OBJEKT_MELDUNG,
            m.id,
            "Nachfass",
            "2026-06-11 10:00:00",
            "2026-06-11 09:55:00",
        )
        .await
        .unwrap();

        // Tick nach Frist: ein Auslösen, Meldung eskaliert, und ein 'sofortmeldung'-Event folgt.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        assert!(
            crate::meldung::repo::laden(&pool, m.id, "2026-06-11 10:01:00")
                .await
                .unwrap()
                .eskaliert
        );
        let mut tags = vec![
            rx.recv().await.unwrap().event.as_str(),
            rx.recv().await.unwrap().event.as_str(),
        ];
        tags.sort();
        assert_eq!(tags, vec!["erinnerung", "sofortmeldung"]);
    }

    /// One-Shot über den Scheduler: ein zweiter Tick nach der Eskalation publiziert KEIN
    /// weiteres 'sofortmeldung'-Event (kein Alarm-Spam), während die Liste über das computed
    /// ist_ueberfaellig weiter hervorhebt.
    #[tokio::test]
    async fn meldung_eskalation_kein_respam_auf_folge_tick() {
        use crate::kommunikation::OBJEKT_MELDUNG;
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        let m = crate::meldung::repo::anlegen(
            &pool,
            e,
            b,
            crate::meldung::repo::MeldungDaten {
                absender: "Florian Nord 1",
                empfaenger: None,
                empfaenger_funktion: None,
                meldeweg: "funk",
                inhalt: "MANV",
                meldungsart: crate::meldung::ART_SOFORTMELDUNG,
                prioritaet: crate::meldung::PRIO_SOFORT,
                richtung: "intern",
                ereigniszeit: "2026-06-11 09:55:00",
                eingang_at: "2026-06-11 09:55:00",
                bestaetigung_pflicht: true,
                bestaetigung_frist_at: Some("2026-06-11 10:00:00"),
                einheit_id: None,
                abschnitt_id: None,
                geo: None,
                lage_ort: None,
            },
        )
        .await
        .unwrap();
        repo::anlegen_aus_frist(
            &pool,
            e,
            b,
            OBJEKT_MELDUNG,
            m.id,
            "Nachfass",
            "2026-06-11 10:00:00",
            "2026-06-11 09:55:00",
        )
        .await
        .unwrap();

        // Erster Tick: ein Auslösen, zwei Events (erinnerung + sofortmeldung) — drainen.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        rx.recv().await.unwrap();
        rx.recv().await.unwrap();
        // Zweiter Tick: Reminder ist one-shot ausgelöst → kein Nudge, kein erneuter Alarm.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:02:00")).await, 0);
        assert!(
            rx.try_recv().is_err(),
            "kein weiteres Event auf dem Folge-Tick"
        );
    }

    /// Bereits bestätigt → Tick eskaliert NICHT (Erinnerung wurde geschlossen, Meldung quittiert).
    #[tokio::test]
    async fn bestaetigte_meldung_eskaliert_nicht() {
        use crate::kommunikation::OBJEKT_MELDUNG;
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let m = crate::meldung::repo::anlegen(
            &pool,
            e,
            b,
            crate::meldung::repo::MeldungDaten {
                absender: "Florian Nord 1",
                empfaenger: None,
                empfaenger_funktion: None,
                meldeweg: "funk",
                inhalt: "MANV",
                meldungsart: crate::meldung::ART_SOFORTMELDUNG,
                prioritaet: crate::meldung::PRIO_SOFORT,
                richtung: "intern",
                ereigniszeit: "2026-06-11 09:55:00",
                eingang_at: "2026-06-11 09:55:00",
                bestaetigung_pflicht: true,
                bestaetigung_frist_at: Some("2026-06-11 10:00:00"),
                einheit_id: None,
                abschnitt_id: None,
                geo: None,
                lage_ort: None,
            },
        )
        .await
        .unwrap();
        repo::anlegen_aus_frist(
            &pool,
            e,
            b,
            OBJEKT_MELDUNG,
            m.id,
            "Nachfass",
            "2026-06-11 10:00:00",
            "2026-06-11 09:55:00",
        )
        .await
        .unwrap();
        // Bestätigen schließt die Erinnerung + quittiert die Meldung.
        crate::meldung::repo::bestaetige(&pool, 1, e, m.id, b, "2026-06-11 09:58:00")
            .await
            .unwrap();

        // Kein fälliger Nudge mehr (Erinnerung erledigt), keine Eskalation.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 0);
        assert!(
            !crate::meldung::repo::laden(&pool, m.id, "2026-06-11 10:01:00")
                .await
                .unwrap()
                .eskaliert
        );
    }

    /// LFH-118: eine Auto-Frist-Erinnerung mit bezug_typ='auftrag' publiziert `erinnerung` mit
    /// Diskriminator + IDs im Payload — und KEIN zweites (sofortmeldung-)Event (Nicht-Meldung).
    #[tokio::test]
    async fn auftrag_frist_erinnerung_traegt_bezug_typ_und_id_im_payload() {
        use crate::kommunikation::OBJEKT_AUFTRAG;
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        // bezug_id ist ein generischer Sachbezug ohne FK (migration 0044) → beliebige ID genügt;
        // der Scheduler dereferenziert sie nur für bezug_typ='meldung'.
        let r = repo::anlegen_aus_frist(
            &pool,
            e,
            b,
            OBJEKT_AUFTRAG,
            42,
            "Auftrag #1 Quittierfrist",
            "2026-06-11 10:00:00",
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        let n = rx.recv().await.unwrap();
        assert_eq!(n.event.as_str(), "erinnerung");
        let v: serde_json::Value = serde_json::from_str(&n.data).unwrap();
        assert_eq!(v["erinnerung_id"], r.id);
        assert_eq!(v["bezug_typ"], "auftrag");
        assert_eq!(v["bezug_id"], 42);
        assert!(
            rx.try_recv().is_err(),
            "kein sofortmeldung-Event für Nicht-Meldungs-Bezug"
        );
    }

    /// Wiederkehrende, fällige Erinnerung (10:00, alle 30 min) im Einsatz `e`.
    async fn wiederkehrende_um_zehn(pool: &SqlitePool, e: i64, b: i64) -> i64 {
        repo::anlegen(
            pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Lagemeldung",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: Some(30),
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap()
        .id
    }

    /// LFH-699: ein beendeter Einsatz löst keine Erinnerung mehr aus — abgeschlossen (Nachlauf
    /// eingeschlossen; Schreib-Freeze, niemand könnte quittieren), soft-gelöscht (Karenz) und
    /// geschwärzt. Kein Live-Ereignis, kein `zuletzt_ausgeloest_at`, kein Weiterrücken der
    /// wiederkehrenden Erinnerung. Gegenprobe: der aktive Einsatz löst aus.
    #[tokio::test]
    async fn beendete_einsaetze_loesen_nicht_aus() {
        let pool = crate::db::test_pool().await;
        let (b, aktiv) = setup(&pool).await;
        let live = LiveHub::new();
        let mut beendete = Vec::new();
        // Die letzten beiden Fälle brechen die Invariante „Tombstone ⇒ abgeschlossen“ bewusst:
        // sie pinnen die Tombstone-Riegel im WHERE, die sonst kein Test sähe.
        for (bezeichnung, status, geloescht_at, geschwaerzt_at) in [
            ("Abgeschlossen", "abgeschlossen", None, None),
            (
                "Soft-gelöscht",
                "abgeschlossen",
                Some("2026-06-11 09:40:00"),
                None,
            ),
            (
                "Geschwärzt",
                "abgeschlossen",
                Some("2026-06-11 09:40:00"),
                Some("2026-06-11 09:45:00"),
            ),
            (
                "Soft-gelöscht, Status aktiv",
                "aktiv",
                Some("2026-06-11 09:40:00"),
                None,
            ),
            (
                "Geschwärzt, Status aktiv",
                "aktiv",
                None,
                Some("2026-06-11 09:45:00"),
            ),
        ] {
            let e: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id",
            )
            .bind(bezeichnung)
            .fetch_one(&pool)
            .await
            .unwrap();
            let r = wiederkehrende_um_zehn(&pool, e, b).await;
            // Abschluss nach dem Anlegen der Erinnerung, aber vor ihrer Fälligkeit; 10:01 liegt
            // in der Nachlauffrist (24 h).
            sqlx::query(
                "UPDATE einsatz SET status = ?, abgeschlossen_at = ?, \
                        abgeschlossen_von = ?, geloescht_at = ?, geschwaerzt_at = ? \
                 WHERE id = ?",
            )
            .bind(status)
            .bind("2026-06-11 09:30:00")
            .bind(b)
            .bind(geloescht_at)
            .bind(geschwaerzt_at)
            .bind(e)
            .execute(&pool)
            .await
            .unwrap();
            beendete.push((bezeichnung, e, r, live.abonniere(e)));
        }
        let r_aktiv = wiederkehrende_um_zehn(&pool, aktiv, b).await;
        let mut rx_aktiv = live.abonniere(aktiv);

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);
        let n = rx_aktiv.recv().await.unwrap();
        let v: serde_json::Value = serde_json::from_str(&n.data).unwrap();
        assert_eq!(v["erinnerung_id"], r_aktiv);

        for (bezeichnung, _, r, rx) in &mut beendete {
            assert!(rx.try_recv().is_err(), "{bezeichnung}: kein Live-Ereignis");
            let (faellig_at, zuletzt): (String, Option<String>) = sqlx::query_as(
                "SELECT faellig_at, zuletzt_ausgeloest_at FROM erinnerung WHERE id = ?",
            )
            .bind(*r)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                faellig_at, "2026-06-11 10:00:00",
                "{bezeichnung}: nicht weitergerückt"
            );
            assert_eq!(zuletzt, None, "{bezeichnung}: nicht als ausgelöst markiert");
        }

        // Auch Stunden später nichts: die Erinnerung bleibt stehen, statt endlos zu rücken.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 14:00:00")).await, 1);
        for (bezeichnung, _, _, rx) in &mut beendete {
            assert!(rx.try_recv().is_err(), "{bezeichnung}: kein Live-Ereignis");
        }
    }

    /// Schreibt eine Erinnerung an der Route vorbei, wie sie vor LFH-924 durchkam.
    async fn giftzeile(pool: &SqlitePool, e: i64, b: i64, faellig: &str, intervall: i64) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO erinnerung (einsatz_id, titel, faellig_at, intervall_minuten, \
                                     erstellt_von_id) \
             VALUES (?, 'Gift', ?, ?, ?) RETURNING id",
        )
        .bind(e)
        .bind(faellig)
        .bind(intervall)
        .bind(b)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// LFH-924: Giftzeilen (riesiges Intervall, Jahr 0226 bzw. −262000) legen den Planer nicht
    /// still. Sie lösen einmal aus und blockieren nichts; die übrigen fälligen Erinnerungen
    /// kommen im selben und im nächsten Tick dran.
    #[tokio::test]
    async fn giftzeilen_legen_den_planer_nicht_still() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        // Vor der gesunden Zeile einsortiert (ORDER BY faellig_at), wie im Befund.
        let riesig = giftzeile(&pool, e, b, "2026-06-11 09:00:00", 999_999_999_999).await;
        let jahr_0226 = giftzeile(&pool, e, b, "0226-05-01 10:00:00", 1).await;
        let jahr_negativ = giftzeile(&pool, e, b, "-262000-05-01 10:00:00", 1).await;
        let gesund = repo::anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Lagemeldung",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: Some(1),
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: None,
                bezug_id: None,
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap()
        .id;
        let faellig_at = |id: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, String>("SELECT faellig_at FROM erinnerung WHERE id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap()
            }
        };

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:30")).await, 4);
        assert_eq!(faellig_at(gesund).await, "2026-06-11 10:02:00");
        // Kein darstellbarer nächster Slot: bleibt stehen, als ausgelöst markiert.
        assert_eq!(faellig_at(riesig).await, "2026-06-11 09:00:00");
        // Der Tippfehler rückt in einem Schritt auf den nächsten echten Slot.
        assert_eq!(faellig_at(jahr_0226).await, "2026-06-11 10:02:00");
        assert_eq!(faellig_at(jahr_negativ).await, "2026-06-11 10:02:00");

        // Nächster Tick: die gesunde (und die eingefangenen Tippfehler) wieder, die riesige nicht.
        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:02:30")).await, 3);
        assert_eq!(faellig_at(gesund).await, "2026-06-11 10:03:00");
        assert_eq!(faellig_at(riesig).await, "2026-06-11 09:00:00");
    }

    /// LFH-924: eine Panic im Tick beendet nur den Tick; der Aufrufer läuft weiter.
    #[tokio::test]
    async fn isoliert_faengt_eine_panic_ab() {
        let panikt = async {
            panic!("Giftzeile");
        };
        assert_eq!(isoliert("Test", panikt).await, None::<()>);
        assert_eq!(isoliert("Test", async { 7 }).await, Some(7));
    }

    /// LFH-699: die Frist einer Sofortmeldung in einem abgeschlossenen Einsatz eskaliert nicht
    /// (LFH-97) — der Scheduler sieht die Auto-Frist-Erinnerung gar nicht erst.
    #[tokio::test]
    async fn meldung_im_abgeschlossenen_einsatz_eskaliert_nicht() {
        use crate::kommunikation::OBJEKT_MELDUNG;
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let live = LiveHub::new();
        let mut rx = live.abonniere(e);
        let m = crate::meldung::repo::anlegen(
            &pool,
            e,
            b,
            crate::meldung::repo::MeldungDaten {
                absender: "Florian Nord 1",
                empfaenger: None,
                empfaenger_funktion: None,
                meldeweg: "funk",
                inhalt: "MANV",
                meldungsart: crate::meldung::ART_SOFORTMELDUNG,
                prioritaet: crate::meldung::PRIO_SOFORT,
                richtung: "intern",
                ereigniszeit: "2026-06-11 09:55:00",
                eingang_at: "2026-06-11 09:55:00",
                bestaetigung_pflicht: true,
                bestaetigung_frist_at: Some("2026-06-11 10:00:00"),
                einheit_id: None,
                abschnitt_id: None,
                geo: None,
                lage_ort: None,
            },
        )
        .await
        .unwrap();
        repo::anlegen_aus_frist(
            &pool,
            e,
            b,
            OBJEKT_MELDUNG,
            m.id,
            "Nachfass",
            "2026-06-11 10:00:00",
            "2026-06-11 09:55:00",
        )
        .await
        .unwrap();
        sqlx::query(
            "UPDATE einsatz SET status = 'abgeschlossen', abgeschlossen_at = ?, \
                    abgeschlossen_von = ? WHERE id = ?",
        )
        .bind("2026-06-11 09:58:00")
        .bind(b)
        .bind(e)
        .execute(&pool)
        .await
        .unwrap();

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 0);
        assert!(
            !crate::meldung::repo::laden(&pool, m.id, "2026-06-11 10:01:00")
                .await
                .unwrap()
                .eskaliert
        );
        assert!(rx.try_recv().is_err(), "kein Live-Ereignis");
    }

    /// LLH-1492 (design.md D10): ein Spiegel lässt der Takt aus. Seine fällige Erinnerung bleibt
    /// stehen, und kein Schreibversuch scheitert am Schutz-Trigger (kein `einsatz_ist_spiegel` im
    /// Log). Der eigene Einsatz löst im selben Takt aus. Alte Benachrichtigungen räumt der Takt an
    /// beiden ab (LLH-1495, design.md D8): `benachrichtigung` wird nicht gespiegelt und hat keinen
    /// Schutz-Trigger, und am Hub entstehen Hinweise an Spiegeln.
    #[tokio::test]
    async fn spiegel_bleibt_unberuehrt_und_haelt_den_takt_nicht_auf() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let pool = crate::db::test_pool().await;
        let (b, eigen) = setup(&pool).await;
        let spiegel: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Spiegel') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let r_spiegel = wiederkehrende_um_zehn(&pool, spiegel, b).await;
        let r_eigen = wiederkehrende_um_zehn(&pool, eigen, b).await;
        let mut alte = Vec::new();
        for e in [spiegel, eigen] {
            let id: i64 = sqlx::query_scalar(
                "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                     bezug_id, erstellt_at) \
                 VALUES (?, ?, 'meldung', 'hinweis', 'meldung', 1, '2026-06-10 00:00:00') \
                 RETURNING id",
            )
            .bind(e)
            .bind(b)
            .fetch_one(&pool)
            .await
            .unwrap();
            alte.push(id);
        }
        crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, spiegel).await;
        let live = LiveHub::new();
        let mut rx_spiegel = live.abonniere(spiegel);

        assert_eq!(tick_einmal(&pool, &live, t("2026-06-11 10:01:00")).await, 1);

        let stand = |id: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_as::<_, (String, Option<String>)>(
                    "SELECT faellig_at, zuletzt_ausgeloest_at FROM erinnerung WHERE id = ?",
                )
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        assert_eq!(
            stand(r_eigen).await,
            (
                "2026-06-11 10:30:00".to_string(),
                Some("2026-06-11 10:01:00".to_string())
            ),
            "der eigene Einsatz löst aus"
        );
        assert_eq!(
            stand(r_spiegel).await,
            ("2026-06-11 10:00:00".to_string(), None),
            "der Spiegel bleibt stehen"
        );
        assert!(
            rx_spiegel.try_recv().is_err(),
            "kein Live-Ereignis am Spiegel"
        );
        let uebrig: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM benachrichtigung WHERE erstellt_at = '2026-06-10 00:00:00' ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(
            uebrig.is_empty(),
            "beide alten abgeräumt: {uebrig:?} von {alte:?}"
        );
        let log = puffer.text();
        assert!(
            !log.contains(crate::instanz::spiegel::SCHUTZ_NACHRICHT),
            "{log}"
        );
    }

    /// Der Erinnerungs-Scheduler räumt bei jedem Takt die Benachrichtigungen mit ab (aus den
    /// Benachrichtigungs-Tests in Fach A, LLH-2699).
    #[tokio::test]
    async fn scheduler_takt_raeumt_ab() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        sqlx::query(
            "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
             bezug_id, erstellt_at) VALUES (?, ?, 'meldung', 'hinweis', 'meldung', 1, \
             '2026-06-10 00:00:00')",
        )
        .bind(e)
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
        tick_einmal(&pool, &LiveHub::new(), t("2026-06-11 12:00:00")).await;
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 0);
    }
}
