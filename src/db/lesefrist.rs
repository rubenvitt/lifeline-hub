//! Frist für lesende Datenbankanweisungen (LLH-2226, ADR-0125).
//!
//! Bricht eine Anfrage ab, verwirft sqlx nur den Empfänger; die Anweisung rechnet auf ihrer
//! Verbindung weiter, und `return_to_pool` wartet mit seinem Ping dahinter. Eine teure
//! Leseanweisung hielt so ihren Platz im Pool, bis sie fertig war (gemessen: 3,05 s statt
//! 0,2 s). Die Frist bricht jede nur lesende Anweisung nach [`LESE_FRIST`] ab; danach ist die
//! Verbindung sofort wieder frei. Herleitung:
//! `docs/superpowers/specs/2026-12-01-oe17os9d-lesefrist-datenbank-design.md`.
//!
//! Mechanik je Verbindung: `sqlite3_trace_v2` merkt Beginn und Ende der obersten Anweisung, der
//! Progress-Handler prüft alle [`SCHRITTE_JE_PRUEFUNG`] VM-Schritte. Läuft die oberste Anweisung
//! ohne gemerkten Beginn weiter, startet er ihre Frist selbst ([`Zustand::wiederholung_erkennen`],
//! Neuvorbereiten nach `SQLITE_SCHEMA`, LLH-2345). Nie abgebrochen wird, solange
//! die Verbindung eine Schreibtransaktion hält (`sqlite3_txn_state`), und eine Anweisung, die mit
//! [`OHNE_FRIST`] beginnt. Jede schreibende Anweisung öffnet ihre Schreibtransaktion im ersten
//! Schritt (`OP_Transaction`), auch im Autocommit und bei `VACUUM INTO` (schreibt in die
//! angehängte Kopie); eine eigene Prüfung per `sqlite3_stmt_readonly` wäre wirkungslos (Mutation
//! überlebte alle Tests, LLH-2226).
//!
//! **Keine Uhr bleibt stehen (LLH-2344):** SQLite 3.54 ruft den Progress-Handler auch beim
//! Vorbereiten (`sqlite3ProgressCheck`). Eine nach dem Ende einer Anweisung stehen gebliebene
//! Uhr bräche so ein späteres großes Vorbereiten fälschlich ab. Das geschieht nicht: `STMT` kommt
//! erst aus `OP_Init` (ein gescheitertes Vorbereiten meldet keins), das Einlesen des Schemas läuft
//! ohne SQL-Text und zählt nicht, und zu jeder gezählten Anweisung meldet SQLite `PROFILE` (bei
//! `DONE`, Fehler, `sqlite3_reset` und `sqlite3_finalize`; sqlx setzt jede Anweisung zurück, wenn
//! ihr Iterator fällt). Der Wächter `keine_vorgeschichte_laesst_eine_uhr_stehen` hält das fest.
//!
//! **Lebensdauer des Trace-Kontexts:** Er zeigt in den `Arc`, den die Progress-Handler-Closure
//! hält. sqlx 0.9.1 räumt in `impl Drop for ConnectionState`
//! (`sqlx-sqlite/src/connection/mod.rs`) zuerst die Anweisungen ab (deren letzte
//! Trace-Ereignisse), dann den Progress-Handler, dann schließt es das Handle. Ein sqlx-Bump
//! prüft diese Reihenfolge nach (ADR-0125).

use libsqlite3_sys as ffi;
use sqlx::SqliteConnection;
use std::ffi::{c_char, c_int, c_uint, c_void, CStr};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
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
    /// Zeiger der zuletzt begonnenen obersten Anweisung, 0 = noch keine. Bleibt nach ihrem Ende
    /// stehen (LLH-2345). Nie dereferenziert, bevor er in der Liste der lebenden Anweisungen der
    /// Verbindung gefunden ist.
    oberste: AtomicUsize,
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
        if start == 0 {
            self.wiederholung_erkennen();
            return false;
        }
        if self.ausgenommen.load(Ordering::Relaxed) {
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

    /// Die VM rechnet, ohne dass eine oberste Anweisung ihren Beginn gemeldet hat. Das ist die
    /// Wiederholung nach `SQLITE_SCHEMA` (LLH-2345): Ändert eine andere Verbindung das Schema, meldet
    /// der erste Versuch `TRACE_STMT` und beim Fehlschlag schon `TRACE_PROFILE`; SQLite bereitet die
    /// Anweisung neu vor (gleicher Zeiger, gleicher Text) und meldet für die Wiederholung bewusst
    /// kein zweites `TRACE_STMT` (`sqlite3_step`, tag-20220401a). Läuft die zuletzt begonnene
    /// oberste Anweisung also noch, startet hier ihre Frist. Ihr [`OHNE_FRIST`] gilt weiter, weil
    /// `ausgenommen` nur bei `TRACE_STMT` wechselt.
    ///
    /// Sonst rechnet hier nur das Einlesen des Schemas beim Vorbereiten (SQLite führt es ohne
    /// SQL-Text und damit ohne Trace aus); es bleibt ohne Frist. Normale Anweisungen kommen nie
    /// hierher, ihr `TRACE_STMT` setzt den Start vor dem ersten VM-Schritt.
    fn wiederholung_erkennen(&self) {
        let oberste = self.oberste.load(Ordering::Relaxed);
        if oberste == 0 {
            return;
        }
        let db = self.db as *mut ffi::sqlite3;
        let mut stmt = std::ptr::null_mut();
        loop {
            // SAFETY: `db` ist das Handle dieser Verbindung (siehe `soll_abbrechen`);
            // `sqlite3_next_stmt` liest nur die Liste ihrer lebenden Anweisungen.
            stmt = unsafe { ffi::sqlite3_next_stmt(db, stmt) };
            if stmt.is_null() {
                // Die gemerkte Anweisung ist finalisiert, der Zeiger veraltet.
                return;
            }
            if stmt as usize == oberste {
                break;
            }
        }
        // SAFETY: `stmt` ist eben in der Liste gefunden, also eine lebende Anweisung. Das Einlesen
        // des Schemas hat keinen SQL-Text; trüge es zufällig den alten Zeiger, bliebe es so außen vor.
        let laeuft =
            unsafe { !ffi::sqlite3_sql(stmt).is_null() && ffi::sqlite3_stmt_busy(stmt) != 0 };
        if laeuft {
            self.start_ns.store(jetzt_ns(), Ordering::Relaxed);
        }
    }
}

/// Trace-Rückruf (`sqlite3_trace_v2`). `SQLITE_TRACE_STMT` meldet den Beginn einer Anweisung,
/// `x` ist ihr SQL-Text; `SQLITE_TRACE_PROFILE` meldet ihr Ende.
///
/// Gezählt wird nur die oberste Anweisung. SQLite meldet auch verschachtelte: ein
/// Trigger-Unterprogramm und jede Anweisung, die eine virtuelle Tabelle selbst ausführt (FTS5 liest
/// so Konfiguration und Index), beide mit dem Text `-- …` statt des eigenen SQL und mit eigenem
/// `PROFILE`. Sie setzten sonst die Frist der äußeren Anweisung zurück (Review LLH-2226: bei einer
/// FTS5-Suche griff die Frist nie). Die oberste Anweisung erkennt der Rückruf daran, dass `x` der
/// Text der Anweisung selbst ist (`sqlite3_sql`, derselbe Zeiger), ihr Ende am Zeiger `p`. Das
/// Ende setzt nur den Start zurück; den Zeiger braucht noch [`Zustand::wiederholung_erkennen`].
unsafe extern "C" fn trace(
    art: c_uint,
    kontext: *mut c_void,
    p: *mut c_void,
    x: *mut c_void,
) -> c_int {
    // SAFETY: `kontext` ist `Arc::as_ptr` des Zustands, den die Progress-Handler-Closure hält;
    // er lebt länger als jedes Trace-Ereignis (Modulkommentar).
    let zustand = unsafe { &*(kontext as *const Zustand) };
    if art == ffi::SQLITE_TRACE_STMT as c_uint {
        // SAFETY: bei TRACE_STMT ist `p` eine gültige Anweisung; `sqlite3_sql` liest nur.
        let eigener_text = unsafe { ffi::sqlite3_sql(p as *mut ffi::sqlite3_stmt) };
        if x.is_null() || x as *const c_char != eigener_text {
            return 0;
        }
        // SAFETY: `x` ist der nullterminierte SQL-Text der Anweisung (eben geprüft).
        let markiert = unsafe { CStr::from_ptr(x as *const c_char) }
            .to_bytes()
            .starts_with(OHNE_FRIST.as_bytes());
        zustand.oberste.store(p as usize, Ordering::Relaxed);
        zustand.ausgenommen.store(markiert, Ordering::Relaxed);
        zustand.start_ns.store(jetzt_ns(), Ordering::Relaxed);
    } else if art == ffi::SQLITE_TRACE_PROFILE as c_uint
        && zustand.oberste.load(Ordering::Relaxed) == p as usize
    {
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
        oberste: AtomicUsize::new(0),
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

/// Wie oft das bloße Vorbereiten von `sql` einen Progress-Handler aufruft, auf einer eigenen
/// `:memory:`-Verbindung ohne Lesefrist. Belegt die Voraussetzung des Wächtertests
/// `keine_vorgeschichte_laesst_eine_uhr_stehen` (LLH-2344). Steht hier, weil nur dieses Modul
/// Progress-Handler setzt (ADR-0125).
#[cfg(test)]
async fn pruefungen_beim_vorbereiten(sql: &str) -> usize {
    use sqlx::{Connection, Executor};
    let mut conn = SqliteConnection::connect("sqlite::memory:").await.unwrap();
    let aufrufe = Arc::new(AtomicUsize::new(0));
    let zaehler = Arc::clone(&aufrufe);
    conn.lock_handle()
        .await
        .unwrap()
        .set_progress_handler(SCHRITTE_JE_PRUEFUNG, move || {
            zaehler.fetch_add(1, Ordering::Relaxed);
            true
        });
    let sql = sqlx::SqlSafeStr::into_sql_str(sqlx::AssertSqlSafe(sql.to_owned()));
    conn.prepare(sql).await.unwrap();
    aufrufe.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests;
