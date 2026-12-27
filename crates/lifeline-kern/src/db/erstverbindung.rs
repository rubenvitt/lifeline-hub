//! Grund eines Fehlstarts der ersten Datenbankverbindung (LLH-2485).
//!
//! sqlx meldet beim Aufbau des Pools jedes Scheitern innerhalb der Frist nur als
//! `PoolTimedOut`: Ein Fehler aus `after_connect` (hier die Lesefrist) wird bis zur Frist
//! wiederholt und nur als tracing-Zeile geschrieben, ein hängendes Öffnen oder Einrichten endet
//! ohne jede Angabe (`sqlx-core` 0.9, `pool/inner.rs`, `connect`). Der Server schreibt sein Log
//! auf stdout, Playwrights `webServer` zeigt aber nur stderr: Im e2e-Log stand darum allein
//! „pool timed out while waiting for an open connection“ (alpha-Lauf 47472957213).
//!
//! [`Protokoll`] beobachtet das Einrichten jeder Verbindung und setzt beim Fehlstart an die
//! Stelle von `PoolTimedOut` den echten Grund: den letzten Fehler des Einrichtens selbst, sonst
//! die Phase, die hing.

use std::future::Future;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use sqlx::SqlitePool;

#[derive(Default)]
pub(super) struct Protokoll {
    begonnen: AtomicUsize,
    beendet: AtomicUsize,
    letzter_fehler: Mutex<Option<sqlx::Error>>,
}

impl Protokoll {
    /// Führt den Einrichtungsschritt einer Verbindung aus (`after_connect`). Einen Fehler behält
    /// das Protokoll; sqlx bekommt eine Abschrift für seine Log-Zeile und versucht es erneut.
    pub(super) async fn beobachte(
        &self,
        schritt: impl Future<Output = Result<(), sqlx::Error>>,
    ) -> Result<(), sqlx::Error> {
        self.begonnen.fetch_add(1, Ordering::SeqCst);
        let ergebnis = schritt.await;
        self.beendet.fetch_add(1, Ordering::SeqCst);
        ergebnis.map_err(|fehler| {
            let abschrift = sqlx::Error::Configuration(fehler.to_string().into());
            *self
                .letzter_fehler
                .lock()
                .unwrap_or_else(|vergiftet| vergiftet.into_inner()) = Some(fehler);
            abschrift
        })
    }

    /// Das Ergebnis des Pool-Aufbaus, mit dem echten Grund statt `PoolTimedOut`.
    pub(super) fn ergebnis(
        &self,
        ergebnis: Result<SqlitePool, sqlx::Error>,
        db_path: &str,
        frist: Duration,
    ) -> Result<SqlitePool, sqlx::Error> {
        match ergebnis {
            Err(sqlx::Error::PoolTimedOut) => Err(self.grund(db_path, frist)),
            sonst => sonst,
        }
    }

    fn grund(&self, db_path: &str, frist: Duration) -> sqlx::Error {
        let fehler = self
            .letzter_fehler
            .lock()
            .unwrap_or_else(|vergiftet| vergiftet.into_inner())
            .take();
        if let Some(fehler) = fehler {
            return fehler;
        }
        let phase = if self.begonnen.load(Ordering::SeqCst) > self.beendet.load(Ordering::SeqCst) {
            "das Einrichten der Verbindung (Lesefrist) hing"
        } else {
            "das Öffnen der Datei (SQLite-Verbindung samt WAL und PRAGMAs) hing"
        };
        sqlx::Error::Io(std::io::Error::new(
            std::io::ErrorKind::TimedOut,
            format!(
                "Datenbank {db_path}: erste Verbindung nicht binnen {} s bereit, {phase}",
                frist.as_secs_f32()
            ),
        ))
    }
}
