//! Takt der Regie (LLH-2717, Trainingsmodus 3/11): spielt in jeder laufenden Übung die fälligen
//! digitalen Einlagen ein und ruft danach die gespielten Stellen der Übung (Teil 4,
//! `uebung::spieler::takt`). Er hält nichts im Speicher: die Übungszeit steht als Stand plus
//! Startzeitpunkt in der Datenbank, „fällig“ ergibt sich daraus. Nach einem Neustart oder einem
//! Sprung kommt beim nächsten Takt, was inzwischen fällig wurde, in Reihenfolge.
//!
//! Je Übung eine Schreibtransaktion hinter dem Prüfpunkt `check_uebungseinsatz`; an einem Spiegel,
//! in einem abgeschlossenen Einsatz oder bei ausgeschaltetem Trainingsmodus spielt er nichts.

use std::time::Duration;

use chrono::{DateTime, Utc};

use crate::app_zustand::AppState;
use crate::live::LiveEvent;
use crate::uebung::sprachmodell::{OrgModell, Pausen};
use crate::uebung::{check_uebungseinsatz, einlage, spieler};

/// Abstand der Takte. Funkverkehr in Übungen ist auf die Minute getaktet; zwei Sekunden halten
/// eine Einlage pünktlich, ohne die Datenbank zu beschäftigen (ohne laufende Übung eine Abfrage).
pub const TAKT: Duration = Duration::from_secs(2);

/// Startet den Takt (nur im Server-Lauf). Der Router geht an die gespielten Stellen, die über ihn
/// schreiben wie ein Gerät (LLH-2718).
pub fn start(state: AppState, router: axum::Router) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut takt = tokio::time::interval(TAKT);
        takt.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        // Pausen des Sprachmodells je Org überdauern die Takte (LLH-2723).
        let pausen = Pausen::default();
        loop {
            takt.tick().await;
            crate::erinnerung::isoliert(
                "Regie-Takt",
                tick_mit(&state, &router, Utc::now(), &pausen),
            )
            .await;
        }
    })
}

/// Ein Takt für den Zeitpunkt `jetzt`; liefert die Zahl der eingespielten Einlagen. Fehler einer
/// Übung halten die anderen nicht auf.
pub async fn tick_einmal(state: &AppState, router: &axum::Router, jetzt: DateTime<Utc>) -> usize {
    tick_mit(state, router, jetzt, &Pausen::default()).await
}

/// Wie [`tick_einmal`], mit den Pausen des Sprachmodells aus früheren Takten.
pub async fn tick_mit(
    state: &AppState,
    router: &axum::Router,
    jetzt: DateTime<Utc>,
    pausen: &Pausen,
) -> usize {
    let laufende = match state.pool.acquire().await {
        Ok(mut conn) => einlage::laufende(&mut conn).await,
        Err(e) => Err(e.into()),
    };
    let laufende = match laufende {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Regie-Takt: laufende Übungen nicht gelesen: {e}");
            return 0;
        }
    };
    let mut anzahl = 0;
    for (uebung_id, einsatz_id) in laufende {
        let wofuer = format!("Regie-Takt Übung {uebung_id}");
        anzahl += crate::erinnerung::isoliert(&wofuer, einlagen(state, einsatz_id, jetzt))
            .await
            .unwrap_or(0);
        let wofuer = format!("Gespielte Stellen Übung {uebung_id}");
        // Das Sprachmodell der Org formuliert den Wortlaut, wenn sie eins hat (LLH-2723).
        let modell = OrgModell::neu(&state.pool, &state.adapter, pausen, einsatz_id);
        let wahl = spieler::wortlaut::Wahl::neu(&modell);
        match crate::erinnerung::isoliert(
            &wofuer,
            spieler::takt(&state.pool, router, uebung_id, jetzt, Some(wahl)),
        )
        .await
        {
            Some(Ok(bericht)) => {
                if bericht.wortlaut_gescheitert {
                    if let Some(org) = modell.org_id() {
                        pausen.setzen(org);
                    }
                }
                if !bericht.uebernommen.is_empty() {
                    // Ein echtes Gerät hat eine gespielte Stelle übernommen: ETB live, Regie
                    // lädt ihre Stellen am Ereignis `einsatz` nach.
                    for etb_id in bericht.uebernommen {
                        state.live.publiziere(einsatz_id, etb_id);
                    }
                    state
                        .live
                        .publiziere_einsatz(einsatz_id, LiveEvent::Einsatz);
                }
            }
            Some(Err(e)) => tracing::warn!("{wofuer}: {e}"),
            None => {}
        }
    }
    anzahl
}

/// Spielt die fälligen digitalen Einlagen eines Einsatzes ein und stellt ihre Meldungen live zu.
async fn einlagen(state: &AppState, einsatz_id: i64, jetzt: DateTime<Utc>) -> usize {
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        let merkmal = check_uebungseinsatz(conn, einsatz_id).await?;
        einlage::faellige_einspielen(conn, &merkmal, jetzt).await
    });
    let eingespielt = match ergebnis {
        Ok(v) => v,
        Err(e) => {
            // Der Prüfpunkt lehnt eine Übung ab, die gerade nicht spielen darf (Schalter aus,
            // Einsatz abgeschlossen): kein Fehler des Takts.
            tracing::debug!("Regie-Takt Einsatz {einsatz_id}: {e}");
            return 0;
        }
    };
    if eingespielt.is_empty() {
        return 0;
    }
    zustellen(state, einsatz_id, &eingespielt).await;
    eingespielt.len()
}

/// Nach dem Commit: jede angelegte Meldung live wie eine erfasste (ETB, Meldungen, Hinweis), dazu
/// das Ereignis `einsatz`, an dem die Regie ihre Einlagen nachlädt. Auch die Routen der Regie
/// stellen so zu.
pub async fn zustellen(state: &AppState, einsatz_id: i64, eingespielt: &[einlage::Eingespielt]) {
    let jetzt_s = crate::zeit::jetzt();
    for e in eingespielt {
        let Some(meldung_id) = e.meldung_id else {
            continue;
        };
        let meldung = match crate::meldung::repo::laden(&state.pool, meldung_id, &jetzt_s).await {
            Ok(m) => m,
            Err(err) => {
                tracing::warn!("Eingespielte Meldung {meldung_id} nicht gelesen: {err}");
                continue;
            }
        };
        if let Err(err) = crate::meldung::live_publikation_sicherstellen(state, &meldung).await {
            tracing::warn!("Eingespielte Meldung {meldung_id} nicht zugestellt: {err}");
        }
    }
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Einsatz);
}
