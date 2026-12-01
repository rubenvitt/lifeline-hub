# Frist für lesende Datenbankanweisungen — Umsetzungsplan (LLH-2226)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine nur lesende Anweisung auf dem Hauptpool rechnet höchstens fünf Sekunden; danach bricht SQLite sie ab, und ihre Verbindung ist sofort wieder im Pool.

**Architecture:** Jede Verbindung aus `db::connect` (und den Test-Pools) bekommt beim Öffnen einen Trace-Haken (`sqlite3_trace_v2`, Start und Ende je Anweisung) und einen Progress-Handler. Der Handler bricht ab, wenn die laufende Anweisung nur liest, keine Schreibtransaktion offen ist, kein Marker sie ausnimmt und die Frist abgelaufen ist. `SQLITE_INTERRUPT` wird in `AppError` zu 503.

**Tech Stack:** Rust, sqlx 0.9.1 (`LockedSqliteHandle`), `libsqlite3-sys` 0.40 (FFI), tokio.

**Spec:** `docs/superpowers/specs/2026-12-01-oe17os9d-lesefrist-datenbank-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/oe17os9d8glbqoecgl2y2apk

## Global Constraints

- `LESE_FRIST` = 5 s je Anweisung, gemessen ab `SQLITE_TRACE_STMT` (Wanduhr).
- Marker wörtlich `/* frist: keine */`, am Anfang des SQL-Texts.
- Nie abbrechen: `sqlite3_stmt_readonly(stmt) == 0`, `sqlite3_txn_state(db, NULL) == SQLITE_TXN_WRITE`, Marker.
- Abbruch → 503, Meldung wörtlich „Die Anfrage hat das Zeitbudget des Servers überschritten.“
- Bezeichner nach Wurzel-`AGENTS.md` (Fachbegriff deutsch, Technik englisch); Prosa deutsch.
- `unsafe` nur in `src/db/lesefrist.rs`, jeder Block mit `// SAFETY:`.
- Kein `| tail` um Gate-Kommandos; vor dem PR `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

- Ein Trigger-Unterprogramm meldet eigenes `SQLITE_TRACE_STMT` (Text beginnt mit `-- `): Es darf Startzeit und Ausnahme der obersten Anweisung nicht überschreiben → Test in Task 1 (teurer Trigger auf einer Schreibanweisung läuft durch).
- Verbindung schließt, während noch eine Anweisung im Cache liegt (Pool `close()` nach abgebrochenem Stream): Der Trace-Kontext muss bis zum letzten Ereignis leben → Test in Task 1 (Pool schließen nach fallen gelassenem `fetch`, kein Absturz).
- Lesen in aufgeschobener Transaktion, danach geht derselbe Code weiter: Er bekommt den Fehler und rollt zurück, nichts wird halb geschrieben → Test in Task 1.
- Ein Lesestream mit langsamem Verbraucher auf dem Hauptpool (Wanduhr zählt Wartezeit mit) → Bestandsaufnahme in Task 3, Marker nur dort.
- Andere sqlx-Fehler dürfen nicht in den 503-Zweig rutschen (Code-Vergleich exakt) → Test in Task 2.

---

### Task 1: Lesefrist je Verbindung

**Files:**
- Create: `src/db/lesefrist.rs`
- Modify: `src/db.rs` (`mod lesefrist;`, `connect`, `leerer_test_pool`, `test_pool_datei`)
- Test: `src/db/tests.rs`

**Interfaces:**
- Produces:
  - `pub const LESE_FRIST: std::time::Duration` (5 s) in `src/db/lesefrist.rs`, re-exportiert als `db::LESE_FRIST`.
  - `pub const OHNE_FRIST: &str = "/* frist: keine */";` re-exportiert als `db::OHNE_FRIST`.
  - `pub(crate) async fn setup(conn: &mut sqlx::SqliteConnection, frist: Duration) -> Result<(), sqlx::Error>` — richtet Trace und Progress-Handler ein.
  - `pub fn is_fristabbruch(e: &sqlx::Error) -> bool` — `true` genau für `sqlx::Error::Database` mit Code `"9"` (`SQLITE_INTERRUPT`); re-exportiert als `db::is_fristabbruch`.
  - `pub(crate) async fn connect_with_frist(db_path: &str, frist: Duration) -> Result<SqlitePool, sqlx::Error>` in `src/db.rs`; `connect` ruft sie mit `LESE_FRIST`.

- [x] **Step 1: Failing tests in `src/db/tests.rs`** (Pool per `connect_with_frist` auf Datei in `tempfile::tempdir()`, Frist 200 ms, `max_connections` bleibt 5; Teuer-SQL `WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 1000000000) SELECT count(*) FROM c`; jeder Test mit `tokio::time::timeout(Duration::from_secs(30), …)` als Hängeschutz):
  - `teure_leseanweisung_bricht_nach_der_frist_ab`: Fehler, `is_fristabbruch(&e)`, Dauer < 5 s.
  - `abgebrochene_anfrage_gibt_verbindung_nach_der_frist_frei`: Pool mit `max_connections(1)` (eigene Optionen + `setup` in `after_connect`), Teuer-Abfrage in `timeout(50 ms)` fallen lassen, danach `pool.acquire()` in < 5 s, `SELECT 1` = 1.
  - `schreibanweisung_laeuft_ueber_die_frist`: `CREATE TABLE t(x)`, dann `INSERT INTO t SELECT x FROM (… x < 3000000 …)` ok, Dauer > Frist (sonst Test schwach: `assert!(dauer > frist)`), `count(*)` = 3000000.
  - `lesen_in_schreibtransaktion_laeuft_ueber_die_frist`: Verbindung, `BEGIN IMMEDIATE`, Teuer-SQL mit `x < 3000000` ok, `COMMIT`.
  - `vacuum_into_laeuft_ueber_die_frist`: Tabelle mit 3 Mio. Zeilen, `VACUUM INTO '<tmp>/kopie.db'` ok.
  - `marker_nimmt_leseanweisung_aus`: `format!("{OHNE_FRIST} {TEUER_3M}")` ok.
  - `trigger_unterprogramm_ueberschreibt_die_ausnahme_nicht`: Tabelle `t`, Tabelle `u`, `AFTER INSERT ON t` Trigger, der `INSERT INTO u SELECT x FROM (… x < 3000000 …)` macht; `INSERT INTO t VALUES (1)` ok.
  - `lesen_in_aufgeschobener_transaktion_bricht_ab_und_rollt_zurueck`: `pool.begin()`, `INSERT INTO t VALUES (1)` NICHT vorher, Teuer-SQL → Fehlerabbruch; Transaktion fallen lassen; `count(*)` auf `t` = 0.
  - `pool_schliesst_nach_fallen_gelassenem_stream`: `SELECT x FROM c` (rekursiv bis 1 000 000 000) per `fetch`, zwei Zeilen lesen, Stream fallen lassen, `pool.close().await`; der Test endet ohne Absturz.
  - `lese_frist_ist_fuenf_sekunden`: `assert_eq!(LESE_FRIST, Duration::from_secs(5))`. Dass `connect` die Frist einrichtet, hält die ADR-Prüfung (Task 4) fest; ein Verhaltenstest mit 5 s wäre zu langsam.

- [x] **Step 2: Laufen lassen, Fehlschlag sehen**

Run: `cargo test --lib db::tests:: -- --nocapture` (Filter auf die neuen Namen)
Expected: Kompilierfehler (`connect_with_frist`, `OHNE_FRIST`, `is_fristabbruch` fehlen).

- [x] **Step 3: `src/db/lesefrist.rs` umsetzen**

Zustand je Verbindung in `Arc<Zustand>`: `start_ns: AtomicU64` (ns seit einem prozessweiten `Instant`-Anker via `OnceLock`, 0 = keine Anweisung), `ausgenommen: AtomicBool`, `db: usize` (Rohzeiger als Zahl), `frist_ns: u64`. Trace-Rückruf (`SQLITE_TRACE_STMT | SQLITE_TRACE_PROFILE`), Kontext = `Arc::as_ptr`:
- `STMT`: SQL-Text (`x` als `*const c_char`) beginnt mit `-- ` → nichts tun (Trigger). Sonst `ausgenommen = stmt_readonly(p) == 0 || text.starts_with(OHNE_FRIST)`, `start_ns = jetzt` (mindestens 1).
- `PROFILE`: `start_ns = 0` (feuert nur für die oberste Anweisung; Trigger-Unterprogramme haben kein eigenes Anweisungsobjekt).

Progress-Handler über `lock_handle().await?.set_progress_handler(1000, closure)`; die Closure hält den `Arc` (dadurch lebt der Trace-Kontext bis `ConnectionState::drop` den Handler entfernt, nachdem es die Anweisungen abgeräumt hat — sqlx 0.9.1, Kommentar mit Datei `sqlx-sqlite/src/connection/mod.rs`, `impl Drop for ConnectionState`). Rückgabe `false` (= abbrechen) genau, wenn `start_ns != 0 && !ausgenommen && txn_state != SQLITE_TXN_WRITE && jetzt - start > frist`. Reihenfolge in `setup`: erst Progress-Handler setzen (hält den `Arc`), dann `sqlite3_trace_v2`.

- [x] **Step 4: Einbinden** — `connect` → `connect_with_frist(db_path, LESE_FRIST)`; dort `.after_connect(move |conn, _| Box::pin(async move { lesefrist::setup(conn, frist).await }))`. Ebenso in `leerer_test_pool` und `test_pool_datei` mit `LESE_FRIST`. Doc-Kommentar an `connect` um einen Absatz „Lesefrist (LLH-2226)“ mit Verweis auf ADR-0125 ergänzen.

- [x] **Step 5: Tests grün**

Run: `cargo test --lib db::` 
Expected: alle neuen und alten `db::`-Tests PASS.

- [x] **Step 6: Commit** `fix(db): Frist für lesende Anweisungen gibt hängende Verbindungen frei (LLH-2226)`

### Task 2: Fehlerbild 503

**Files:**
- Modify: `src/error.rs` (`ist_ueberlast` bleibt; neuer Zweig in `status()` und `public_message()`), `src/zulassung.rs` (Konstante)
- Test: `src/error.rs` (bestehendes `mod tests`)

**Interfaces:**
- Consumes: `crate::db::is_fristabbruch(&sqlx::Error) -> bool` (Task 1).
- Produces: `pub(crate) const ZEIT_UEBERSCHRITTEN: &str` in `src/error.rs` (aus `src/zulassung.rs` umgezogen, dort per `use` gelesen).

- [x] **Step 1: Failing tests**
  - `fristabbruch_ist_503_mit_zeitbudget_meldung`: echten Fehler erzeugen (`connect_with_frist` mit 50 ms + Teuer-SQL, wie Task 1), `AppError::from(e)`: `status() == 503`, `public_message() == ZEIT_UEBERSCHRITTEN`.
  - `anderer_datenbankfehler_bleibt_500`: `SELECT * FROM gibt_es_nicht` → `AppError::from(e).status() == 500`.
- [x] **Step 2: Laufen lassen** — `cargo test --lib error::tests::` → FAIL (500 statt 503).
- [x] **Step 3: Umsetzen** — in `status()` vor `ist_ueberlast`: `if crate::db::is_fristabbruch(e) { SERVICE_UNAVAILABLE }`; in `public_message()` eigener Zweig mit `static FRIST_ABBRUCH: Sammelzeile` und `tracing::warn!(anzahl, seit_s, "Leseanweisung nach Frist abgebrochen (503), Sammelzeile: {e}")`, Rückgabe `ZEIT_UEBERSCHRITTEN`. Konstante umziehen, `src/zulassung.rs` liest sie.
- [x] **Step 4: Grün** — `cargo test --lib error:: zulassung::` PASS.
- [x] **Step 5: Commit** `fix(error): abgebrochene Leseanweisung antwortet 503 (LLH-2226)`

### Task 3: Ausnahmen und Wächter

**Files:**
- Modify: `src/einsatz/archiv/bauen.rs` (`kopiere`: SQL beginnt mit `OHNE_FRIST`)
- Create: `tests/lesefrist_guard.rs`

**Interfaces:**
- Consumes: `lifeline_hub::db::OHNE_FRIST` (Task 1).

- [x] **Step 1: Bestandsaufnahme** (keine Änderung ohne Befund): `git grep -n '\.fetch(' -- src` und die Lesewege der CLI-Befehle in `src/main.rs`, die `db::connect` nehmen. Ausgenommen wird nur ein Lesestream auf dem Hauptpool, dessen Verbraucher je Zeile schreibt oder wartet. Erwartet: nur `kopiere` (`spiegel/anhang.rs` liest in einer Schreibtransaktion und sammelt in den Speicher; `PRAGMA quick_check`/`foreign_key_check` laufen auf dem Archiv-Pool). Ergebnis als Kommentar an der Zunder-Aufgabe.
- [x] **Step 2: Failing guard** `tests/lesefrist_guard.rs`: liest alle `src/**/*.rs`, sammelt Dateien, die `OHNE_FRIST` oder den wörtlichen Marker enthalten (ohne `src/db/lesefrist.rs`, `src/db.rs`, `src/db/tests.rs`), vergleicht mit `const ERLAUBT: &[(&str, &str)] = &[("src/einsatz/archiv/bauen.rs", "Archivbau streamt die Quelltabelle und schreibt je Zeile ins Archiv; die Wanduhr zählte die Schreibzeit mit")]`. Test `marker_stehen_nur_an_erlaubten_stellen` (beide Richtungen: neue Stelle und toter Eintrag scheitern). Erst fehlschlagen lassen (Eintrag steht, Marker fehlt noch).
- [x] **Step 3: Laufen lassen** — `cargo test --test lesefrist_guard` → FAIL (toter Eintrag).
- [x] **Step 4: Marker in `kopiere` setzen** — `format!("{OHNE_FRIST} SELECT * FROM {tabelle} WHERE {bedingung}")`, Kommentar mit Grund.
- [x] **Step 5: Grün** — `cargo test --test lesefrist_guard` PASS; `cargo test --lib einsatz::archiv` PASS.
- [x] **Step 6: Commit** `fix(archiv): Archivbau nimmt seinen Lesestream von der Frist aus (LLH-2226)`

### Task 4: Entscheidung und Regeln festhalten

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0125-eine-nur-lesende-datenbankanweisung-rechnet-hoechstens-fuenf-sekunden.md`
- Modify: `src/AGENTS.md` (Abschnitt „Backend — Frist für Leseanweisungen (LLH-2226)“ + Eintrag in der Inhaltszeile der Wurzel-`AGENTS.md`-Tabelle für `src/AGENTS.md`), `docs/architektur/08-querschnittliche-konzepte.md` (8.7, ein Satz)

- [x] **Step 1: ADR schreiben** nach `VORLAGE.md`, `status: akzeptiert`, `gilt_fuer`: `src/db.rs`, `src/db/**`, `src/error.rs`, `src/einsatz/archiv/bauen.rs`; `herleitung`: Design-Doc. Regeln: MUST Frist an jeder Verbindung aus `connect` und den Test-Pools; MUST NOT abbrechen bei schreibender Anweisung oder offener Schreibtransaktion; MUST Ausnahme nur per `OHNE_FRIST` und Eintrag in `tests/lesefrist_guard.rs`; MUST `SQLITE_INTERRUPT` → 503; MUST ein sqlx-Bump prüft die Drop-Reihenfolge von `ConnectionState` (Kommentar in `src/db/lesefrist.rs`). Prüfung: `verlange 'connect_with_frist\(db_path, LESE_FRIST\)' 'src/db.rs'`, `verlange 'lesefrist::setup' 'src/db.rs'` und `verlange 'is_fristabbruch' 'src/error.rs'`. Nummer vorher gegen `origin/alpha` und offene PRs prüfen.
- [x] **Step 2: `src/AGENTS.md`-Abschnitt** (kurz: was gilt, wann der Marker erlaubt ist, Verweis auf die ADR) und Satz in Kapitel 8.7.
- [x] **Step 3: Prüfen** — `./scripts/check-architektur.sh` und `scripts/adr-fuer.sh src/db.rs` (nennt ADR-0125) grün.
- [x] **Step 4: Commit** `docs: ADR-0125 Frist für lesende Datenbankanweisungen (LLH-2226)`

### Task 5: Gates

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` — grün. Ergebnis im PR unter „Geprüft“.
