//! Der Hintergrundlauf der Webhooks (LLH-1656, design.md D3, Spec `webhook-zustellung`,
//! „Zustellung der Reihe nach aus der Outbox“).
//!
//! Je [`super::TAKT`] ein Durchgang: die fälligen Webhooks laden, bis zu [`super::PARALLEL`]
//! gleichzeitig beliefern, je Webhook streng der Reihe nach und höchstens
//! [`super::MAX_JE_TAKT`] Ereignisse. Während der HTTP-Anfrage hält der Lauf keine
//! Datenbankverbindung; das Ergebnis schreibt er danach in einer Transaktion.
//!
//! Den Weg nach draußen nimmt der Lauf als [`Zusteller`] entgegen; Tests setzen einen ein, der
//! aufzeichnet (Loopback ist für den echten Weg immer gesperrt).

use std::collections::HashSet;
use std::panic::AssertUnwindSafe;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tracing::Instrument as _;

use chrono::{DateTime, Utc};
use futures::FutureExt;
use sqlx::SqlitePool;
use tokio::sync::{watch, Semaphore};
use tokio::task::JoinHandle;

use super::repo::{self, Webhook};
use super::ziel::{Ergebnis, HttpZusteller, Zusteller, Zustellung};
use super::zustand::nach_fehlschlag;
use super::{ruht_grund, MAX_JE_TAKT, PARALLEL, TAKT};
use crate::error::AppError;
use crate::instanz::identitaet::{self, Identitaet};
use crate::instanz::signatur::{new_jti, sign_webhook};
use crate::public_api::events::{self, Naechstes};
use crate::public_api::{freigabe, zugang};
use crate::zeit;

/// Webhooks, die gerade beliefert werden; ein Durchgang lässt sie aus.
type Laufend = Arc<Mutex<HashSet<String>>>;

/// Startet den Lauf. Jeder Takt startet nur Webhooks, die nicht schon beliefert werden, und wartet
/// nicht auf sie: Ein langsames Ziel hält die übrigen nicht auf. Ein Absturz in einer Belieferung
/// beendet nur diese. Springt `stopp` auf `true` (oder fällt sein Sender), beginnt keine neue
/// Belieferung mehr, und der Lauf endet, sobald die laufenden fertig sind; `herunterfahren` in
/// `main.rs` wartet darauf begrenzt.
pub fn start(pool: SqlitePool, mut stopp: watch::Receiver<bool>) -> JoinHandle<()> {
    let zusteller = Arc::new(HttpZusteller);
    let laufend: Laufend = Arc::default();
    let plaetze = Arc::new(Semaphore::new(PARALLEL));
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(TAKT);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut laufende: Vec<JoinHandle<()>> = Vec::new();
        loop {
            tokio::select! {
                biased;
                geaendert = stopp.changed() => {
                    if geaendert.is_err() || *stopp.borrow() {
                        break;
                    }
                }
                _ = ticker.tick() => {
                    laufende.retain(|h| !h.is_finished());
                    // Die Belieferungen laufen weiter; der Takt wartet nicht auf sie.
                    match takt(&pool, &zusteller, Utc::now(), &laufend, &plaetze).await {
                        Ok(neu) => laufende.extend(neu),
                        Err(e) => tracing::error!("Webhook-Durchgang fehlgeschlagen: {e}"),
                    }
                }
            }
        }
        // Wer noch auf einen Platz wartet, beginnt nicht mehr; laufende Zustellungen enden mit
        // ihrem Ergebnis, bevor der Pool schließt.
        plaetze.close();
        for h in laufende {
            let _ = h.await;
        }
        tracing::info!("Webhook-Zustellung beendet");
    })
}

/// Ein Durchgang zum Zeitpunkt `jetzt`, der wartet, bis jede gestartete Belieferung fertig ist
/// (für Tests und Werkzeuge; der Lauf selbst wartet nicht).
pub async fn durchgang<Z: Zusteller>(
    pool: &SqlitePool,
    zusteller: &Arc<Z>,
    jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    let laufend: Laufend = Arc::default();
    let plaetze = Arc::new(Semaphore::new(PARALLEL));
    for handle in takt(pool, zusteller, jetzt, &laufend, &plaetze).await? {
        let _ = handle.await;
    }
    Ok(())
}

/// Startet für jeden fälligen Webhook, der nicht schon beliefert wird, eine Belieferung und
/// liefert ihre Handles. Höchstens [`PARALLEL`] liefern gleichzeitig (`plaetze`).
async fn takt<Z: Zusteller>(
    pool: &SqlitePool,
    zusteller: &Arc<Z>,
    jetzt: DateTime<Utc>,
    laufend: &Laufend,
    plaetze: &Arc<Semaphore>,
) -> Result<Vec<JoinHandle<()>>, AppError> {
    let faellige = repo::faellige(pool, &zeit::formatiere_utc(jetzt)).await?;
    if faellige.is_empty() {
        return Ok(Vec::new());
    }
    let identitaet = Arc::new(instanz_identitaet(pool).await?);
    let mut handles = Vec::new();
    for webhook in faellige {
        if !laufend
            .lock()
            .expect("Merker nicht vergiftet")
            .insert(webhook.id.clone())
        {
            continue;
        }
        let (pool, identitaet, zusteller) = (pool.clone(), identitaet.clone(), zusteller.clone());
        let (laufend, plaetze) = (laufend.clone(), plaetze.clone());
        // Die Uhr läuft ab hier, auch während der Belieferung auf einen Platz wartet.
        let gestartet = Instant::now();
        handles.push(tokio::spawn(
            async move {
                let id = webhook.id;
                if let Ok(_platz) = plaetze.acquire_owned().await {
                    let lauf = beliefern(&pool, &identitaet, &*zusteller, &id, jetzt, gestartet);
                    match AssertUnwindSafe(lauf).catch_unwind().await {
                        Ok(Ok(())) => {}
                        Ok(Err(e)) => {
                            tracing::error!(webhook = %id, "Webhook-Zustellung fehlgeschlagen: {e}")
                        }
                        Err(_) => tracing::error!(webhook = %id, "Webhook-Zustellung abgestürzt"),
                    }
                }
                laufend.lock().expect("Merker nicht vergiftet").remove(&id);
            }
            // Je Belieferung ein eigener Trace (LLH-2522).
            .instrument(
                tracing::info_span!(parent: None, "lauf", otel.name = "Webhook-Zustellung"),
            ),
        ));
    }
    Ok(handles)
}

/// Beliefert einen Webhook der Reihe nach, bis nichts mehr fällig ist, ein Versuch scheitert oder
/// [`MAX_JE_TAKT`] erreicht ist. Webhook und Zugang werden vor jedem Versuch neu gelesen: Ein
/// Widerruf, ein entzogenes Recht, eine Kopplung mit einem Hub, ein neues Ziel oder das Entfernen
/// wirken ab dem nächsten Ereignis. `beginn` ist die Zeit des Durchgangs, `gestartet` der Augenblick dazu; jeder Versuch
/// rechnet mit der Zeit, zu der er geschieht, Wartezeit auf einen Platz eingeschlossen.
async fn beliefern<Z: Zusteller>(
    pool: &SqlitePool,
    identitaet: &Identitaet,
    zusteller: &Z,
    webhook_id: &str,
    beginn: DateTime<Utc>,
    gestartet: Instant,
) -> Result<(), AppError> {
    let jetzt = || beginn + chrono::Duration::from_std(gestartet.elapsed()).unwrap_or_default();
    for _ in 0..MAX_JE_TAKT {
        let (webhook, zugang, org_am_hub) = {
            let mut conn = pool.acquire().await?;
            let Some(webhook) = repo::load(&mut conn, webhook_id).await? else {
                return Ok(());
            };
            let Some(zugang) = zugang::laden(&mut conn, &webhook.zugang_id).await? else {
                return Ok(());
            };
            let org_am_hub = freigabe::is_org_am_hub(&mut conn, zugang.org_id).await?;
            (webhook, zugang, org_am_hub)
        };
        if webhook.is_angehalten() {
            return Ok(());
        }
        let jetzt_s = zeit::formatiere_utc(jetzt());
        let ruht = ruht_grund(&zugang, &jetzt_s, org_am_hub).is_some();
        let sichtbar = events::sichtbare_arten(&zugang.scopes);
        let arten: Vec<_> = webhook
            .arten()
            .into_iter()
            .filter(|a| sichtbar.contains(a))
            .collect();

        match events::naechstes(
            pool,
            &webhook.zugang_id,
            &arten,
            webhook.cursor,
            webhook.offen_id,
        )
        .await?
        {
            Naechstes::Leer { uebersprungen_bis } => {
                let rueckt = uebersprungen_bis.is_some_and(|bis| bis > webhook.cursor);
                if rueckt || webhook.offen_id.is_some() || webhook.fehler_seit.is_some() {
                    crate::write_retry!(pool, |conn| {
                        repo::record_leer(
                            conn,
                            &webhook.id,
                            &webhook.geaendert_at,
                            uebersprungen_bis,
                        )
                        .await?;
                        Ok(())
                    })?;
                }
                return Ok(());
            }
            Naechstes::Verloren { head } => {
                tracing::warn!(
                    webhook = %webhook.id,
                    "Webhook: wartendes Ereignis ist schon gelöscht, setzt beim aktuellen Stand an"
                );
                crate::write_retry!(pool, |conn| {
                    repo::record_verlust(conn, &webhook.id, head, &jetzt_s).await?;
                    Ok(())
                })?;
            }
            Naechstes::Ereignis(ereignis) => {
                if ruht {
                    // Ruhen beendet eine Störung (LLH-2240, `src/AGENTS.md`, „Backend —
                    // Webhooks“): nach dem Ruhen gilt eine neue Frist.
                    if webhook.offen_id.is_none() || webhook.fehler_seit.is_some() {
                        crate::write_retry!(pool, |conn| {
                            repo::mark_ruht(conn, &webhook.id, &webhook.geaendert_at, ereignis.id)
                                .await?;
                            Ok(())
                        })?;
                    }
                    return Ok(());
                }
                let body = serde_json::to_vec(&ereignis).map_err(|e| {
                    AppError::Internal(format!("Ereignis nicht serialisierbar: {e}"))
                })?;
                let signatur = sign_webhook(
                    identitaet,
                    &webhook.id,
                    &body,
                    jetzt().timestamp(),
                    &new_jti(),
                    is_hybrid(&zugang),
                );
                let ergebnis = zusteller
                    .senden(Zustellung {
                        url: webhook.url.clone(),
                        lan_erlaubt: webhook.lan_erlaubt,
                        signatur,
                        ereignis_id: Some(ereignis.id),
                        body,
                        zertifikat_pin: webhook.zertifikat_pin.clone(),
                    })
                    .await;
                // Festgehalten wird mit der Zeit nach dem Versuch.
                let danach = zeit::formatiere_utc(jetzt());
                if ergebnis.is_erfolg() {
                    let gilt = crate::write_retry!(pool, |conn| {
                        Ok(repo::record_erfolg(
                            conn,
                            &webhook.id,
                            &webhook.geaendert_at,
                            ereignis.id,
                            &ergebnis,
                            &danach,
                        )
                        .await?)
                    })?;
                    if !gilt {
                        // Ein Admin hat den Webhook während des Versuchs geändert; der nächste
                        // Takt beginnt mit dem neuen Stand.
                        return Ok(());
                    }
                } else {
                    let folge = nach_fehlschlag(
                        webhook.fehler_seit.as_deref(),
                        webhook.fehlversuche,
                        &danach,
                    );
                    crate::write_retry!(pool, |conn| {
                        repo::record_fehlschlag(
                            conn,
                            &webhook.id,
                            &webhook.geaendert_at,
                            ereignis.id,
                            &ergebnis,
                            &folge,
                            &danach,
                        )
                        .await?;
                        Ok(())
                    })?;
                    return Ok(());
                }
            }
        }
    }
    Ok(())
}

/// Hybrid signiert wird an einen Zugang, dessen gebundener Schlüssel hybrid ist (LLH-2654): nur
/// dann kennt sein Empfänger den ML-DSA-Schlüssel der Instanz aus dem Einlösen.
fn is_hybrid(zugang: &zugang::Zugang) -> bool {
    zugang
        .schluessel
        .as_deref()
        .is_some_and(zugang::is_hybrid_schluessel)
}

async fn instanz_identitaet(pool: &SqlitePool) -> Result<Identitaet, AppError> {
    identitaet::load_or_create(pool)
        .await
        .map_err(|e| AppError::Internal(format!("Instanzidentität nicht lesbar: {e}")))
}

/// Body des Testereignisses: `{"type":"ping","occurred_at":"…"}`.
pub fn ping_body(jetzt_s: &str) -> Vec<u8> {
    serde_json::to_vec(&serde_json::json!({ "type": "ping", "occurred_at": jetzt_s }))
        .expect("JSON ist serialisierbar")
}

/// Sendet ein signiertes Testereignis an das Ziel des Webhooks und hält es im Verlauf fest.
/// Cursor, Zustand und Wartezeit bleiben unberührt (Spec „Testzustellung“).
pub async fn testereignis<Z: Zusteller>(
    pool: &SqlitePool,
    zusteller: &Z,
    webhook: &Webhook,
    jetzt: DateTime<Utc>,
) -> Result<Ergebnis, AppError> {
    let identitaet = instanz_identitaet(pool).await?;
    let hybrid = {
        let mut conn = pool.acquire().await?;
        zugang::laden(&mut conn, &webhook.zugang_id)
            .await?
            .is_some_and(|z| is_hybrid(&z))
    };
    let jetzt_s = zeit::formatiere_utc(jetzt);
    let body = ping_body(&jetzt_s);
    let signatur = sign_webhook(
        &identitaet,
        &webhook.id,
        &body,
        jetzt.timestamp(),
        &new_jti(),
        hybrid,
    );
    let ergebnis = zusteller
        .senden(Zustellung {
            url: webhook.url.clone(),
            lan_erlaubt: webhook.lan_erlaubt,
            signatur,
            ereignis_id: None,
            body,
            zertifikat_pin: webhook.zertifikat_pin.clone(),
        })
        .await;
    crate::write_retry!(pool, |conn| {
        repo::record_test(conn, &webhook.id, &ergebnis, &jetzt_s).await?;
        Ok(())
    })?;
    Ok(ergebnis)
}
