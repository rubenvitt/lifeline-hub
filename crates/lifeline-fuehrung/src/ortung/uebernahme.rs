//! Übernahme der Ablage `position_letzte` in das gekoppelte Einsatzfahrzeug (LLH-2091, Entwurf
//! „Übernahme“, ADR-0103). Ein eigener Schritt nach dem Einwurf: die Antwort des Einwurfs hängt
//! weder von der Kopplung noch vom Ergebnis ab (ADR-0023).
//!
//! - **Geschrieben** wird über den Positionsbaustein [`crate::ortung::schreibe_position`] mit
//!   Quelle `einwurf` und der Messzeit des Geräts, geklemmt mit
//!   [`crate::ortung::klemme_zeitpunkt`]. Vorrang hat damit die Regel des Bausteins: der jüngere
//!   Zeitpunkt gewinnt, eine manuelle Position gilt im Moment des Setzens immer.
//! - **Nur mit Org-Schalter** „Ortung im Einsatz“ (ADR-0101): ist er aus, schreibt die Übernahme
//!   nichts; die Kopplung bleibt stehen.
//! - **Drossel** je Fahrzeug über `position_aktualisiert_at`: liegt die Messzeit eines Fixes
//!   weniger als [`ORTUNG_DROSSEL_S`] nach der gespeicherten Einwurf-Position, wird nicht
//!   geschrieben, sondern genau ein Nachlauf vorgemerkt, der die jüngste Position nach Ablauf
//!   übernimmt. Beide Zeiten stammen vom selben Gerät; ein Versatz der Geräteuhr hebt sich auf.
//!   Der Nachlauf lebt nur im Speicher; ein Neustart verliert höchstens einen, der nächste Fix
//!   holt ihn nach.

// Teil in Fach A (LLH-2699, ADR-0204).
pub use lifeline_einsatz::ortung::uebernahme::*;

use crate::live::LiveHub;
use crate::log_drossel::SammelzeileJe;
use crate::ortung::{publiziere, Ortungsziel};
use crate::write_retry;
use crate::zeit;
use sqlx::SqlitePool;
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

/// Schlüssel eines vorgemerkten Nachlaufs: die Datenbank (Adresse des Pools) und das Fahrzeug.
/// Die Datenbank gehört dazu, weil Einsatzfahrzeug-Nummern nur je Datenbank gelten; so teilen
/// sich Tests mit je eigener Datenbank die Menge nicht.
type NachlaufKey = (usize, i64);

/// Fahrzeuge mit vorgemerktem Nachlauf (je Fahrzeug höchstens einer).
static NACHLAUF: Mutex<Option<HashSet<NachlaufKey>>> = Mutex::new(None);

fn nachlauf_menge<T>(f: impl FnOnce(&mut HashSet<NachlaufKey>) -> T) -> T {
    let mut g = NACHLAUF.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(HashSet::new))
}

fn nachlauf_key(pool: &SqlitePool, ef_id: i64) -> NachlaufKey {
    (std::ptr::from_ref(pool.options()) as usize, ef_id)
}

/// Testhaken: ist für das Einsatzfahrzeug ein Nachlauf vorgemerkt?
pub fn is_nachlauf_vorgemerkt(pool: &SqlitePool, ef_id: i64) -> bool {
    nachlauf_menge(|m| m.contains(&nachlauf_key(pool, ef_id)))
}

thread_local! {
    /// Verkürzte Wartezeit des Nachlaufs für Tests; gilt für den Thread, der ihn vormerkt (ein
    /// Test mit eigener Laufzeit ist eigener Thread), nie für andere Tests.
    static VERZOEGERUNG: std::cell::Cell<Option<Duration>> = const { std::cell::Cell::new(None) };
}

/// Testhaken: kürzt die Wartezeit des Nachlaufs, den dieser Thread danach vormerkt. Ohne
/// Aufruf gilt [`ORTUNG_DROSSEL_S`].
pub fn set_nachlauf_verzoegerung(d: Duration) {
    VERZOEGERUNG.with(|v| v.set(Some(d)));
}

/// Entfernt die Vormerkung, auch wenn die Aufgabe abgebrochen wird (Ende der Laufzeit).
struct NachlaufWache(NachlaufKey);

impl Drop for NachlaufWache {
    fn drop(&mut self) {
        nachlauf_menge(|m| m.remove(&self.0));
    }
}

/// Übernahme nach dem Einwurf: eigene Transaktion, danach live melden bzw. den Nachlauf
/// vormerken. Fehler wirken nicht auf den Einwurf; sie werden ohne Kennung als Sammelzeile
/// gezählt.
pub async fn apply_position(pool: &SqlitePool, live: &LiveHub, zugang_id: &str, kennung: &str) {
    uebernehmen_und_melden(pool, live, zugang_id, kennung, true).await;
}

async fn uebernehmen_und_melden(
    pool: &SqlitePool,
    live: &LiveHub,
    zugang_id: &str,
    kennung: &str,
    drosseln: bool,
) {
    let jetzt = zeit::jetzt();
    let ergebnis = write_retry!(pool, |conn| {
        apply_position_gedrosselt_tx(conn, zugang_id, kennung, &jetzt, drosseln).await
    });
    match ergebnis {
        Ok(Uebernahme::Geschrieben { einsatz_id, ef_id }) => {
            publiziere(live, einsatz_id, Ortungsziel::Fahrzeug(ef_id));
        }
        Ok(Uebernahme::Gedrosselt { ef_id }) => schedule_nachlauf(pool, live, ef_id),
        Ok(Uebernahme::Nichts) => {}
        Err(_) => {
            static FEHLER: SammelzeileJe = SammelzeileJe::neu();
            if let Some(f) = FEHLER.zaehlen(zugang_id) {
                tracing::warn!(
                    zugang = %zugang_id,
                    anzahl = f.anzahl,
                    seit_s = f.seit_s,
                    "Übernahme einer Position in die Ortung fehlgeschlagen, Sammelzeile"
                );
            }
        }
    }
}

/// Merkt für das Fahrzeug einen Nachlauf vor, falls noch keiner läuft.
fn schedule_nachlauf(pool: &SqlitePool, live: &LiveHub, ef_id: i64) {
    let key = nachlauf_key(pool, ef_id);
    if !nachlauf_menge(|m| m.insert(key)) {
        return;
    }
    let wache = NachlaufWache(key);
    let (pool, live) = (pool.clone(), live.clone());
    let warten = VERZOEGERUNG
        .with(|v| v.get())
        .unwrap_or(Duration::from_secs(ORTUNG_DROSSEL_S as u64));
    tokio::spawn(async move {
        run_nachlauf(pool, live, ef_id, wache, warten).await;
    });
}

/// Wartet die Drossel ab und übernimmt dann die jüngste Position der Kennung, die *jetzt* an
/// das Fahrzeug gekoppelt ist (eine Neukopplung während des Wartens ersetzt die Kennung). Die
/// Vormerkung fällt vor dem Lauf weg, damit ein erneut gedrosselter Fix wieder einen Nachlauf
/// vormerken kann; die Drossel gilt für den Nachlauf nicht mehr, er kommt frühestens 15 s nach
/// dem gedrosselten Fix.
async fn run_nachlauf(
    pool: SqlitePool,
    live: LiveHub,
    ef_id: i64,
    wache: NachlaufWache,
    warten: Duration,
) {
    tokio::time::sleep(warten).await;
    drop(wache);
    let kopplung: Result<Option<(String, String)>, _> = sqlx::query_as(
        "SELECT zugang_id, kennung FROM ortung_kopplung \
         WHERE einsatz_fahrzeug_id = ? AND zugang_id IS NOT NULL",
    )
    .bind(ef_id)
    .fetch_optional(&pool)
    .await;
    if let Ok(Some((zugang_id, kennung))) = kopplung {
        uebernehmen_und_melden(&pool, &live, &zugang_id, &kennung, false).await;
    }
}
