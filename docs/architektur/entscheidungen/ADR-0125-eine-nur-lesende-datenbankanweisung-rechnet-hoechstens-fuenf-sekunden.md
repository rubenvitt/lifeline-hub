---
id: ADR-0125
titel: Eine nur lesende Datenbankanweisung rechnet höchstens fünf Sekunden
status: akzeptiert
datum: 2026-12-01
gilt_fuer:
  - crates/lifeline-kern/src/db.rs
  - crates/lifeline-kern/src/db/**
  - crates/lifeline-kern/src/error.rs
  - crates/lifeline-fachmodule/src/einsatz/archiv/bauen.rs
herleitung:
  - docs/superpowers/specs/2026-12-01-oe17os9d-lesefrist-datenbank-design.md
---

# ADR-0125: Eine nur lesende Datenbankanweisung rechnet höchstens fünf Sekunden

## Regeln

- MUST: Jede Verbindung aus `db::connect` und den Test-Pools (`test_pool`, `test_pool_datei`)
  richtet in `after_connect` die Lesefrist ein (`db::lesefrist::setup`, `LESE_FRIST` = 5 s je
  Anweisung).
- MUST NOT: Die Frist bricht nie ab, solange die Verbindung eine Schreibtransaktion hält
  (`sqlite3_txn_state` = `SQLITE_TXN_WRITE`); damit läuft jede schreibende Anweisung durch.
- MUST: Ausgenommen wird eine Leseanweisung nur mit dem Marker `db::OHNE_FRIST` am Anfang ihres
  SQL und einem Eintrag mit Grund in `tests/lesefrist_guard.rs`; erlaubt ist das nur für einen
  Lesestream, dessen Verbraucher je Zeile schreibt oder wartet.
- MUST: Ein Abbruch durch die Frist (`db::is_fristabbruch`) antwortet 503 mit der Meldung des
  Zeitbudgets (`error::ZEIT_UEBERSCHRITTEN`), nicht 500.
- MUST: Ein Bump von `sqlx` prüft, dass `ConnectionState::drop` weiter erst die Anweisungen, dann
  den Progress-Handler abräumt (Modulkommentar `src/db/lesefrist.rs`); der Trace-Kontext lebt im
  Handler.
- MUST NOT: Kein zweiter Progress-Handler oder Trace-Rückruf auf Verbindungen des Hauptpools,
  und keiner wird dort entfernt: weder über `set_progress_handler`/`remove_progress_handler` noch
  roh über `sqlite3_progress_handler`, `sqlite3_trace_v2` oder die Altformen `sqlite3_trace` und
  `sqlite3_profile`. Einer ersetzte den anderen still, und der Trace-Kontext verlöre seinen Halter.
  Eigene Pools (Archivdatei in `src/einsatz/archiv/bauen.rs`) dürfen eigene setzen.

## Prüfung

```sh
verlange 'connect_with_frist\(db_path, LESE_FRIST\)' crates/lifeline-kern/src/db.rs
verlange 'lesefrist::setup\(conn, LESE_FRIST\)' crates/lifeline-kern/src/db.rs
verlange 'SQLITE_TXN_WRITE' crates/lifeline-kern/src/db/lesefrist.rs
verlange 'is_fristabbruch\(e\)' crates/lifeline-kern/src/error.rs
# Der Archivbau setzt einen eigenen Handler auf dem Pool der fremden Archivdatei, nicht dem Hauptpool.
# `sqlite3_trace` trifft auch `sqlite3_trace_v2`.
verbiete '(set|remove)_progress_handler|sqlite3_progress_handler|sqlite3_trace|sqlite3_profile' 'src/**/*.rs' ':!crates/lifeline-kern/src/db/lesefrist.rs' ':!crates/lifeline-fachmodule/src/einsatz/archiv/bauen.rs'
```

## Kontext

Das Zeitbudget einer Anfrage (`zulassung::REQUEST_BUDGET`) verwirft nur die HTTP-Antwort. sqlx
rechnet eine Anweisung auf ihrem Worker-Thread zu Ende, und die Verbindung kehrt erst danach in
den Pool zurück (gemessen 3,05 s statt 0,2 s). Fünf teure Leseabfragen belegten so den ganzen Pool
(Security-Review 29.11.2026, QUER-02; LLH-2196 begrenzte den bekannten Weg, die ETB-Suche).

## Konsequenzen

Eine hängende Leseanweisung gibt ihren Platz nach fünf Sekunden frei, bevor ein Wartender nach
dem `acquire_timeout` (10 s) aufgibt. Eine legitime Leseanweisung über fünf Sekunden scheitert mit
503 und einer Sammelzeile im Log; sie gehört dann beschleunigt oder als Stream markiert. Die
Prüfung kostet je Verbindung unter 2 % Rechenzeit.
