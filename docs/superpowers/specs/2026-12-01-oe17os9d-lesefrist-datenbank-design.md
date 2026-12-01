# Frist für lesende Datenbankanweisungen (LLH-2226)

Zunder: https://zunder.rubeen.dev/#/aufgabe/oe17os9d8glbqoecgl2y2apk · Stand 01.12.2026 ·
abgestimmt mit Ruben am 01.12.2026 (alle Punkte „a“, Kommentar an der Aufgabe).

## Absicht

Eine Anfrage, die abgebrochen wird, soll ihre Datenbankverbindung sofort zurückgeben, nicht erst,
wenn SQLite fertig gerechnet hat. Heute verwirft das Zeitbudget der Anfrage
(`REQUEST_BUDGET`, 60 s, `src/zulassung.rs`) nur die HTTP-Antwort; die Anweisung rechnet auf
ihrer Verbindung weiter. Fünf solche Anweisungen belegen den ganzen Pool (`max_connections(5)`,
`src/db.rs`), alle anderen Anfragen bekommen nach `acquire_timeout` (10 s) 503. LLH-2196 hat den
bekannten Weg dorthin (ETB-Volltextsuche) begrenzt; diese Aufgabe schließt die allgemeine Lücke
für jede teure Leseanweisung, heute und künftig (Security-Review 29.11.2026, QUER-02).

## Befund (gemessen, sqlx 0.9.1)

- Der Worker-Thread einer `SqliteConnection` führt eine Anweisung in einem Stück aus
  (`sqlx-sqlite/src/connection/worker.rs`, `Command::Execute`) und merkt einen fallen gelassenen
  Empfänger erst, wenn er eine Zeile senden will. Eine Aggregation, die 60 s bis zur ersten Zeile
  rechnet, läuft also ganz durch.
- `PoolConnection::drop` startet `return_to_pool`; dessen `ping()` wartet hinter der laufenden
  Anweisung. Solange hält die Verbindung ihren Platz im Pool.
- Versuch (teure rekursive CTE, Abbruch nach 200 ms, Pool mit einer Verbindung): Platz frei nach
  **3,05 s** = Laufzeit der Anweisung. Mit dem Mechanismus unten und 0,5 s Frist: frei nach
  **0,50 s**, Verbindung danach brauchbar (`SELECT 1`).
- Schreiben unberührt: autocommit-`INSERT … SELECT` (6 s) und eine teure Leseanweisung in
  `BEGIN IMMEDIATE` (3 s) liefen mit Frist durch. Eine Leseanweisung in einer aufgeschobenen
  Transaktion vor dem ersten Schreiben bricht ab (gewollt, s. u.).
- Kosten: teure Abfrage 2,95 → 2,97 s, 20 000 × `SELECT 1` 2,56 → 2,62 s.
- `sqlite3_stmt_readonly` ist 0 für `VACUUM INTO`, `VACUUM`, `PRAGMA wal_checkpoint`,
  `CREATE`, `INSERT`; 1 für `SELECT` und `PRAGMA foreign_key_check`. Der Text eines führenden
  Kommentars (`/* … */`) kommt im Trace-Ereignis `SQLITE_TRACE_STMT` mit an.

## Ziele

- Eine nur lesende Anweisung, die länger als die Frist rechnet, bricht ab; ihre Verbindung ist
  danach wieder im Pool und brauchbar.
- Schreibwege bleiben unberührt: keine schreibende Anweisung und nichts in einer
  Schreibtransaktion wird abgebrochen, also wird nie eine Transaktion halb beendet.
- Der Abbruch erscheint dem Client als 503 mit der Meldung des Zeitbudgets, im Log als gedrosselte
  Sammelzeile.

## Nicht-Ziele

- Keine Frist für Schreibwege; ein langer Schreiber bleibt Sache von `write_retry!` und
  `busy_timeout` (`src/tx.rs`).
- Kein Abbruch beim Drop des Futures (`sqlite3_interrupt`): Er braucht eine Zuordnung von
  Verbindung zu Handle außerhalb von sqlx und wird durch die Frist überflüssig.
- Andere Pools (`src/cache_db.rs`, `src/karte/mbtiles.rs`, das Archiv-Ziel in
  `src/einsatz/archiv/`) bleiben ohne Frist: Sie sind nicht der geteilte Hauptpool.
- Keine Änderung am Frontend: 503 mit Umschlag liest es schon als „Server ausgelastet“
  (`frontend/src/api/client.ts`).

## Anti-Ziele

- Ein Abbruch, der eine Schreibtransaktion zurückrollt, während der Rust-Code danach im
  Autocommit weiterschreibt. Deshalb die Ausnahme für jede offene Schreibtransaktion.
- Eine stille Ausnahme: Jede Anweisung ohne Frist steht namentlich in einem Wächter.

## Ansätze

1. **Gewählt: Frist je Anweisung über Trace und Progress-Handler**, eingerichtet beim Öffnen jeder
   Verbindung des Hauptpools (`after_connect`). Keine Kosten je Ausleihe, deckt alle Aufrufer ab,
   auch die rund 600 Stellen, die direkt `&pool` nehmen.
2. Frist je Ausleihe (`before_acquire` setzt einen neuen Progress-Handler mit Stichzeit): trifft
   auch lange gehaltene Verbindungen mit vielen kurzen Abfragen (Archivbau, Spiegelabgleich) und
   kostet je Ausleihe einen Umlauf zum Worker. Verworfen.
3. `sqlite3_interrupt` beim Drop der `PoolConnection`: sqlx bietet keinen Haken, der vor dem Ping
   an das Handle kommt; ein Register roher Handles wäre nach dem Schließen ein hängender Zeiger.
   Verworfen.

Ausnahme langer Lesestreams: **Marker im SQL** (`/* frist: keine */` am Anfang der Anweisung)
gewählt, statt einer Funktion `ohne_frist(&mut conn)`, die ein Register von Verbindungen bräuchte.

## Entwurf

### Mechanismus (`src/db.rs`, neues Untermodul `src/db/lesefrist.rs`)

- `LESE_FRIST: Duration = 5 s` je Anweisung. Begründung: deutlich unter `acquire_timeout` (10 s),
  ein Hänger gibt seinen Platz frei, bevor ein Wartender aufgibt; legitime Leseanweisungen liegen
  im ms-Bereich (ETB-Suche nach LLH-2196: 0,08 s).
- Je Verbindung ein Zustand (`Arc`) mit Startzeit der laufenden Anweisung (`AtomicU64`, ns seit
  einem Prozess-Anker, 0 = keine) und dem Merker „ausgenommen“.
- `sqlite3_trace_v2` mit `SQLITE_TRACE_STMT | SQLITE_TRACE_PROFILE`:
  - `STMT` (nur die oberste Anweisung, nicht Trigger-Unterprogramme, deren Text mit `-- `
    beginnt): Startzeit setzen; „ausgenommen“ = `sqlite3_stmt_readonly(p) == 0` oder der Text
    beginnt mit dem Marker.
  - `PROFILE`: Startzeit auf 0.
- `set_progress_handler(N, …)` (N ≈ 1000 VM-Schritte): abbrechen genau dann, wenn eine
  Anweisung läuft, sie nicht ausgenommen ist, `sqlite3_txn_state(db, NULL) != SQLITE_TXN_WRITE`
  und die Frist seit Start abgelaufen ist. Der Handler liest nur, er ändert die Verbindung nicht.
- Eingerichtet in `after_connect` des Pools aus `db::connect` und in `leerer_test_pool`
  (`test_pool`, `test_pool_datei`, falls vorhanden), über eine gemeinsame Funktion, die die Frist
  als Parameter nimmt (Tests nutzen eine kurze Frist).
- **Lebensdauer des Trace-Kontexts:** Der Kontextzeiger zeigt in den `Arc`, den die
  Progress-Handler-Closure hält. sqlx 0.9.1 räumt in `ConnectionState::drop` zuerst die
  Anweisungen ab (letzte Trace-Ereignisse), dann den Progress-Handler, dann schließt es das
  Handle; der Kontext überlebt also jedes Ereignis. Ein Test öffnet und schließt Verbindungen mit
  laufender Anweisung, und die ADR verlangt, dass ein sqlx-Bump diese Reihenfolge nachprüft.
- FFI über `libsqlite3-sys` (schon direkte Abhängigkeit, ADR-0002); das Handle kommt aus
  `lock_handle().as_raw_handle()`.

### Fehlerbild (`src/error.rs`)

- `SQLITE_INTERRUPT` (Code 9) aus `sqlx::Error::Database` wird zu **503** mit der Meldung des
  Zeitbudgets („Die Anfrage hat das Zeitbudget des Servers überschritten.“, heute
  `ZEIT_UEBERSCHRITTEN` in `src/zulassung.rs`; die Konstante zieht an eine Stelle, die beide
  lesen). Log: eigene gedrosselte `Sammelzeile` „Leseanweisung nach Frist abgebrochen (503)“.
- Exakte Prüfung auf den Code, damit der 503-Zweig keine andere Fehlerklasse mitnimmt (wie
  `ist_ueberlast`).

### Ausnahmen

- Heute nur der Lesestream in `kopiere` (`src/einsatz/archiv/bauen.rs`): Die Wanduhr der
  Anweisung zählt die Schreibzeit ins Archiv mit. Er bekommt den Marker.
- Der Plan prüft jede weitere lange Leseanweisung auf dem Hauptpool, mindestens:
  `.fetch(` auf dem Hauptpool, `PRAGMA quick_check`/`foreign_key_check`
  (`src/einsatz/archiv/einspielen.rs`, `src/einsatz/skelett_loeschung.rs`), Lesewege der
  CLI-Befehle in `src/main.rs`, die `db::connect` nehmen. Ausgenommen wird nur, was legitim
  länger als die Frist laufen kann.
- Wächtertest: führt alle Vorkommen des Markers unter `src/` namentlich (Datei), wie
  `tests/zulassung_guard.rs` die Ausnahmen der Zulassung.

### Festhalten

- ADR-0125 (Nummer beim Schreiben gegen `origin/alpha` und offene PRs prüfen) „Eine nur lesende
  Datenbankanweisung rechnet höchstens fünf Sekunden“, `gilt_fuer`: `src/db.rs`, `src/db/**`,
  `src/error.rs`. Regeln: Frist an jeder Verbindung des Hauptpools; nie für Schreibendes;
  Ausnahme nur per Marker und im Wächter; 503 statt 500; sqlx-Bump prüft die Drop-Reihenfolge.
  Prüfung: `verlange` auf Einrichtung in `connect` und `leerer_test_pool`.
- `src/AGENTS.md`: kurzer Abschnitt „Frist für Leseanweisungen“ mit Verweis auf die ADR (Marker,
  wann er erlaubt ist).
- Architektur Kapitel 8 (Konzept Datenbank) bekommt einen Satz mit Verweis; Kapitel 11, falls dort
  das Risiko „Pool-Erschöpfung durch teure Abfragen“ steht, als behoben markieren.

### Tests (Akzeptanzkriterien)

- Teure Leseanweisung (rekursive CTE) mit kurzer Frist: Fehler mit Code 9; ein Pool mit einer
  Verbindung gibt sie innerhalb von Frist + Spielraum wieder aus, `SELECT 1` läuft.
- Abgebrochene Anfrage (`tokio::time::timeout` um die teure Anweisung): Verbindung kommt nach der
  Frist zurück, nicht nach der Laufzeit.
- Schreibwege: teures autocommit-`INSERT … SELECT` und teure Leseanweisung in `BEGIN IMMEDIATE`
  laufen über die Frist hinaus durch; `VACUUM INTO` ebenso.
- Marker: dieselbe teure Leseanweisung mit `/* frist: keine */` läuft durch.
- `AppError` aus Code 9 ist 503 mit der Zeitbudget-Meldung; andere Datenbankfehler bleiben, wie sie
  sind.
- Wächter der Marker.

## Dem Umsetzer überlassen

- Name und Schnitt des Untermoduls, die Wahl von N für den Progress-Handler (Messung im Test darf
  ihn begründen), die Form der Startzeit (Atomic oder Mutex).
- Ob `test_pool_datei` (falls vorhanden) die Frist mitbekommt; Empfehlung ja, mit Produktionswert.

## Nachtrag aus der Umsetzung (01.12.2026)

- Die Ausnahme per `sqlite3_stmt_readonly` entfällt. Eine Mutationsprobe zeigte, dass sie nichts
  trägt: Jede schreibende Anweisung öffnet im ersten Schritt eine Schreibtransaktion (auch
  Autocommit-`INSERT`, Trigger und `VACUUM INTO`, das in die angehängte Kopie schreibt), und die
  Prüfung auf `SQLITE_TXN_WRITE` deckt sie ab.
- Gezählt wird nur die oberste Anweisung. Verschachtelte Anweisungen (Trigger, und vor allem die
  Anweisungen, die FTS5 beim Suchen selbst ausführt) melden eigenen Beginn und eigenes Ende; ohne
  diese Unterscheidung griff die Frist bei einer FTS5-Suche nie (Befund des Reviews, Test
  `verschachtelte_anweisungen_von_fts5_setzen_die_frist_nicht_zurueck`).
- Der Archivbau setzt auf dem Pool der fremden Archivdatei einen eigenen Progress-Handler; das ist
  nicht der Hauptpool. Die ADR verbietet einen zweiten Handler nur dort.
