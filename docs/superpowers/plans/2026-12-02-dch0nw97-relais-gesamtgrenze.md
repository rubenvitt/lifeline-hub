# Push-Relais: Gesamtgrenzen, Verfall, Selbstsperre – Umsetzungsplan (LLH-2209, HUEL-05)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/dch0nw97cxrrk6jgte2otfvk

**Goal:** Das Relais deckelt Registrierungen und Sendungen über alle Zugänge, lässt ungenutzte Zugänge verfallen und sperrt Zugänge mit fast nur ungültigen Token selbst.

**Architecture:** Neue Zählfenster in `RelaisState` (Builder `mit_…`), Verfall per `DELETE` beim Registrieren und beim Start plus Fälligkeitsprüfung beim Senden, 24-h-Zähler je Zugang im Speicher.

**Tech Stack:** Rust (axum, sqlx/SQLite), Crate `push-relais`.

**Spec:** `docs/superpowers/specs/2026-12-02-dch0nw97-relais-gesamtgrenze-design.md`

## Global Constraints

- Vorgaben: Registrierungen gesamt **60/h**; Sendungen gesamt **10.000/min**; IPv6 je **/56**; Verfall ohne Sendung **7 Tage** ab `erstellt_at`, nach letzter Sendung **365 Tage**; gesperrte verfallen nie; Selbstsperre ab **200** Meldungen in **24 h** mit **≥ 90 %** `token_ungueltig`.
- Alle Werte per Umgebung einstellbar, Namen im Stil der vorhandenen `PUSH_RELAIS_*`.
- Über einer Gesamtgrenze: **429** mit `Retry-After`.
- Keine Migration (Zähler für ungültige Token nur im Speicher). `RelaisState::neu` behält seine Parameter.
- ADR-Nummer **0130** (reserviert). ADR-0090 bleibt unverändert.
- Keine Änderung am Hub (`src/ios_push`).

## Review Focus

1. Zeitvergleich: `erstellt_at`/letzte Sendung als RFC-3339-Text `YYYY-MM-DDTHH:MM:SSZ`; Vergleich muss mit genau diesem Format stimmen (z. B. über `strftime` mit gleichem Format), sonst verfallen Zugänge falsch → Test mit Grenzfällen 6 Tage 23 h / 7 Tage 1 h.
2. Gesperrter, alter Zugang ohne Sendung bleibt nach Verfallslauf bestehen → Test.
3. Selbstsperre an der Schwelle: 200/180 sperrt, 200/170 nicht, 199/199 nicht → Test.
4. Zwei /64 aus demselben /56 teilen die Adressgrenze; zwei verschiedene /56 nicht → Test.
5. 429 der Gesamtgrenze trägt `Retry-After` und verbraucht beim Senden kein Fenster eines anderen Zugangs → Test.

---

### Task 1: Umgebung und Gesamtgrenze Registrierungen, IPv6 /56

**Files:** `push-relais/src/config.rs`, `push-relais/src/api.rs` (`RelaisState`, Adressschlüssel Z. ~108), `push-relais/src/main.rs` (Builder-Aufrufe); Test `push-relais/tests/registrierung.rs`

**Interfaces:** Produces `RelaisState::mit_registrierungen_gesamt(max: u32, fenster: Duration)`, `mit_sendungen_gesamt(max: u32, fenster: Duration)`, `mit_verfall(ohne_sendung: Duration, nach_letzter: Duration)`, `mit_selbstsperre(mindestmenge: u32, anteil_prozent: u8)` (Namen dürfen abweichen, wenn im Stil von `mit_gesamtfrist`).

- [x] Tests: 61. Registrierung aus 61 verschiedenen Adressen → 429 mit `Retry-After`; zwei /64 in einem /56 teilen das Adresslimit.
- [x] Umsetzen, Config-Werte mit Vorgaben lesen; `cargo test -p push-relais --test registrierung`.
- [x] Commit `fix(push-relais): Gesamtgrenze Registrierungen, IPv6 je /56 (LLH-2209)`.

### Task 2: Gesamtgrenze Sendungen

**Files:** `push-relais/src/api.rs`, `push-relais/src/senden.rs`; Test `push-relais/tests/senden.rs`

- [x] Test: bei kleiner Grenze (Builder im Test, z. B. 3/min) liefert der 4. Sendeaufruf über zwei Zugänge 429 mit `Retry-After`.
- [x] Umsetzen; Tests grün; Commit `fix(push-relais): Gesamtgrenze Sendungen (LLH-2209)`.

### Task 3: Verfall ungenutzter Zugänge

**Files:** `push-relais/src/speicher.rs`, `push-relais/src/api.rs`, `push-relais/src/main.rs` (Lauf beim Start); Tests in beiden Testdateien

**Interfaces:** Produces `speicher::verfallene_loeschen(pool, fristen) -> Result<u64>` und eine Fälligkeitsprüfung, die `pruefen` (oder der Sendeaufruf) nutzt; fälliger Zugang → 401 wie unbekannt.

- [x] Tests: Zugang mit `erstellt_at` vor 8 Tagen ohne Sendung (per SQL gesetzt) wird beim nächsten Registrieren gelöscht und beim Senden mit 401 abgewiesen; vor 6 Tagen bleibt; letzte Sendung vor 366 Tagen verfällt; gesperrter alter Zugang bleibt.
- [x] Letzte Sendung = vorhandene Spalte `zuletzt_at` (NULL = nie gesendet). Prüfen, wo sie fortgeschrieben wird; wird sie bei einem Aufruf gesetzt, der keine Sendung ist, im Bericht nennen.
- [x] Umsetzen; Commit `fix(push-relais): ungenutzte Zugänge verfallen (LLH-2209)`.

### Task 4: Selbstsperre bei hohem Anteil ungültiger Token

**Files:** `push-relais/src/senden.rs`, `push-relais/src/speicher.rs` (`gesperrt_at` setzen); Test `push-relais/tests/senden.rs`

- [ ] Tests (APNs-Attrappe der vorhandenen Tests): 200 Meldungen, 180 ungültig → Zugang gesperrt, nächster Aufruf wie heute bei gesperrt; 200/170 und 199/199 → nicht gesperrt; `warn`-Log enthält die `server_id`, keine Token.
- [ ] Umsetzen (Zählfenster 24 h je `server_id` im Speicher); Commit `fix(push-relais): Selbstsperre bei überwiegend ungültigen Token (LLH-2209)`.

### Task 5: Doku

**Files:** Create `docs/architektur/entscheidungen/ADR-0130-…md` (Aufbau wie ADR-0127, Titel aus der Spec); Modify `push-relais/AGENTS.md`, `docs/betrieb/push-relais.md`, `docs/architektur/11-risiken-und-technische-schulden.md` (R54)

- [ ] ADR-0130 mit Zahlen, Verfall beim Zugriff, bekannte Grenze (Neuanmeldung im Alarmpfad kann an der Registrierungsgrenze scheitern), Verweis ADR-0090.
- [ ] AGENTS.md: Grenzenliste; Regel „Sperren von Hand per Unterbefehl, selbsttätig nur nach ADR-0130“.
- [ ] Betriebsdoku: Umgebungstabelle, Selbstsperre erkennen und aufheben. R54 ergänzen.
- [ ] `cargo clippy -p push-relais -- -D warnings`, `cargo test -p push-relais`, `./scripts/check-all.sh --nur schnell`; Commit `docs(push-relais): ADR-0130 Gesamtgrenzen und Verfall (LLH-2209)`.
