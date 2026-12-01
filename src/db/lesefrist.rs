//! Frist für lesende Datenbankanweisungen (LLH-2226, ADR-0125).
//!
//! Bricht eine Anfrage ab, verwirft sqlx nur den Empfänger; die Anweisung rechnet auf ihrer
//! Verbindung weiter, und `return_to_pool` wartet mit seinem Ping dahinter. Eine teure
//! Leseanweisung hielt so ihren Platz im Pool, bis sie fertig war (gemessen: 3,05 s statt
//! 0,2 s). Die Frist bricht jede nur lesende Anweisung nach [`LESE_FRIST`] ab; danach ist die
//! Verbindung sofort wieder frei. Herleitung:
//! `docs/superpowers/specs/2026-12-01-oe17os9d-lesefrist-datenbank-design.md`.
//!
//! Mechanik je Verbindung: `sqlite3_trace_v2` merkt Beginn und Ende einer Anweisung, der
//! Progress-Handler prüft alle [`SCHRITTE_JE_PRUEFUNG`] VM-Schritte. Nie abgebrochen wird, solange
//! die Verbindung eine Schreibtransaktion hält (`sqlite3_txn_state`), und eine Anweisung, die mit
//! [`OHNE_FRIST`] beginnt. Jede schreibende Anweisung öffnet ihre Schreibtransaktion im ersten
//! Schritt (`OP_Transaction`), auch im Autocommit und bei `VACUUM INTO` (schreibt in die
//! angehängte Kopie); eine eigene Prüfung per `sqlite3_stmt_readonly` wäre wirkungslos (Mutation
//! überlebte alle Tests, LLH-2226).
//!
//! **Lebensdauer des Trace-Kontexts:** Er zeigt in den `Arc`, den die Progress-Handler-Closure
//! hält. sqlx 0.9.1 räumt in `impl Drop for ConnectionState`
//! (`sqlx-sqlite/src/connection/mod.rs`) zuerst die Anweisungen ab (deren letzte
//! Trace-Ereignisse), dann den Progress-Handler, dann schließt es das Handle. Ein sqlx-Bump
//! prüft diese Reihenfolge nach (ADR-0125).

use libsqlite3_sys as ffi;
use sqlx::SqliteConnection;
use std::ffi::{c_char, c_int, c_uint, c_void, CStr};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

/// Wie lange eine nur lesende Anweisung höchstens rechnet. Deutlich unter dem `acquire_timeout`
/// des Pools (10 s, [`crate::db::connect`]): eine hängende Anweisung gibt ihren Platz frei, bevor
/// ein Wartender aufgibt.
pub const LESE_FRIST: Duration = Duration::from_secs(5);

/// Steht er am Anfang einer Leseanweisung, gilt für sie keine Frist. Nur für einen Lesestream,
/// dessen Verbraucher je Zeile schreibt oder wartet (die Wanduhr zählt das mit); jede Stelle steht
/// in `tests/lesefrist_guard.rs`.
pub const OHNE_FRIST: &str = "/* frist: keine */";

/// VM-Schritte zwischen zwei Prüfungen. Kosten gemessen: unter 2 % bei 20 000 × `SELECT 1`.
const SCHRITTE_JE_PRUEFUNG: i32 = 1000;

/// `true` genau für den Fehler einer Anweisung, die die Frist abgebrochen hat
/// (`SQLITE_INTERRUPT`). `crate::error::AppError` antwortet darauf 503.
pub fn is_fristabbruch(e: &sqlx::Error) -> bool {
    matches!(e, sqlx::Error::Database(db) if db.code().as_deref() == Some("9"))
}

/// Zustand einer Verbindung, geteilt zwischen Trace-Rückruf und Progress-Handler. Beide laufen auf
/// dem Worker-Thread der Verbindung.
struct Zustand {
    /// Beginn der laufenden obersten Anweisung in ns seit [`anker`], 0 = keine läuft.
    start_ns: AtomicU64,
    /// Die laufende Anweisung trägt [`OHNE_FRIST`].
    ausgenommen: AtomicBool,
    /// Das `sqlite3*` der Verbindung, als Zahl, damit der Zustand `Send` ist.
    db: usize,
    frist_ns: u64,
}

/// Nanosekunden seit einem prozessweiten Anker, nie 0 (0 heißt „keine Anweisung“).
fn jetzt_ns() -> u64 {
    static ANKER: OnceLock<Instant> = OnceLock::new();
    let seit = ANKER.get_or_init(Instant::now).elapsed().as_nanos();
    u64::try_from(seit).unwrap_or(u64::MAX).max(1)
}

impl Zustand {
    fn soll_abbrechen(&self) -> bool {
        let start = self.start_ns.load(Ordering::Relaxed);
        if start == 0 || self.ausgenommen.load(Ordering::Relaxed) {
            return false;
        }
        if jetzt_ns().saturating_sub(start) <= self.frist_ns {
            return false;
        }
        // SAFETY: `db` ist das Handle dieser Verbindung und lebt, solange der Progress-Handler
        // gesetzt ist (sqlx entfernt ihn vor dem Schließen). `sqlite3_txn_state` liest nur und ist
        // im Progress-Handler erlaubt; mit NULL fragt es alle Schemata.
        let txn = unsafe { ffi::sqlite3_txn_state(self.db as *mut ffi::sqlite3, std::ptr::null()) };
        txn != ffi::SQLITE_TXN_WRITE
    }
}

/// Trace-Rückruf (`sqlite3_trace_v2`). `SQLITE_TRACE_STMT` meldet den Beginn einer Anweisung mit
/// ihrem SQL-Text in `x`, `SQLITE_TRACE_PROFILE` ihr Ende.
///
/// Ein Trigger-Unterprogramm meldet ebenfalls `SQLITE_TRACE_STMT` (Text `-- <name>`) und setzt
/// den Start neu. Das schadet nicht: Trigger laufen nur in schreibenden Anweisungen, und die
/// halten eine Schreibtransaktion.
unsafe extern "C" fn trace(
    art: c_uint,
    kontext: *mut c_void,
    _p: *mut c_void,
    x: *mut c_void,
) -> c_int {
    // SAFETY: `kontext` ist `Arc::as_ptr` des Zustands, den die Progress-Handler-Closure hält;
    // er lebt länger als jedes Trace-Ereignis (Modulkommentar).
    let zustand = unsafe { &*(kontext as *const Zustand) };
    if art == ffi::SQLITE_TRACE_STMT as c_uint {
        let markiert = !x.is_null()
            // SAFETY: bei TRACE_STMT ist `x` der nullterminierte SQL-Text oder NULL (oben).
            && unsafe { CStr::from_ptr(x as *const c_char) }
                .to_bytes()
                .starts_with(OHNE_FRIST.as_bytes());
        zustand.ausgenommen.store(markiert, Ordering::Relaxed);
        zustand.start_ns.store(jetzt_ns(), Ordering::Relaxed);
    } else if art == ffi::SQLITE_TRACE_PROFILE as c_uint {
        zustand.start_ns.store(0, Ordering::Relaxed);
    }
    0
}

/// Richtet die Frist auf einer Verbindung ein (in `after_connect` der Pools aus
/// [`crate::db`]).
pub(crate) async fn setup(conn: &mut SqliteConnection, frist: Duration) -> Result<(), sqlx::Error> {
    let mut handle = conn.lock_handle().await?;
    let db = handle.as_raw_handle().as_ptr();
    let zustand = Arc::new(Zustand {
        start_ns: AtomicU64::new(0),
        ausgenommen: AtomicBool::new(false),
        db: db as usize,
        frist_ns: u64::try_from(frist.as_nanos()).unwrap_or(u64::MAX),
    });
    let kontext = Arc::as_ptr(&zustand) as *mut c_void;
    // Zuerst der Handler: seine Closure hält den Zustand, auf den der Trace-Kontext zeigt.
    let im_handler = Arc::clone(&zustand);
    handle.set_progress_handler(SCHRITTE_JE_PRUEFUNG, move || !im_handler.soll_abbrechen());
    // SAFETY: `db` ist das gesperrte Handle dieser Verbindung; `kontext` lebt mit dem Handler
    // (Modulkommentar).
    let rc = unsafe {
        ffi::sqlite3_trace_v2(
            db,
            (ffi::SQLITE_TRACE_STMT | ffi::SQLITE_TRACE_PROFILE) as c_uint,
            Some(trace),
            kontext,
        )
    };
    if rc != ffi::SQLITE_OK {
        handle.remove_progress_handler();
        return Err(sqlx::Error::Configuration(
            format!("Lesefrist nicht einrichtbar: sqlite3_trace_v2 = {rc}").into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
