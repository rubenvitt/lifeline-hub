# Nachfrage bei Sperre des Relais — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein am Push-Relais gesperrter Server fragt alle 15 Minuten mit leerem `senden` nach und hebt die Sperre ohne echten Versand auf; der ELW springt weiter nicht ein.

**Architecture:** Frist der Sperre im Hub von 24 h auf 15 min; ein minütlicher Task in `IosPush` ruft bei abgelaufener Sperre `senden(&[])`, das vorhandene Verhalten von `senden` (200 hebt auf, 403 erneuert) tut den Rest. Am Relais nur ein Test, der das leere `senden` als Statusabfrage festhält.

**Tech Stack:** Rust, axum, sqlx/SQLite, tokio.

**Spec:** `docs/superpowers/specs/2026-12-05-atgy3rkd-relais-sperre-nachfrage-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/atgy3rkd2eah7p8mtur9gy2l

## Global Constraints

- Frist 15 Minuten (`SPERRE_GILT_MINUTEN = 15`), Prüftakt 60 Sekunden; keine Konfiguration dafür.
- Kein Codeumbau am Relais, keine neue Route, kein neues Wire-Feld.
- `warn` nur beim Wechsel zu „gesperrt“, erneute Abweisung `debug`, Entsperren `info`.
- ADR-0095 bleibt unverändert; neue ADR mit der nächsten freien Nummer.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`); Prosa deutsch.

## Review Focus

- Kein Kontakt ohne Sperre: ein nicht gesperrter Server ruft das Relais durch die Nachfrage nie auf (Task 3, Test `nachfrage_ohne_sperre_kein_kontakt`).
- Kein Kontakt innerhalb der Frist (Task 3, `nachfrage_in_der_frist_kein_kontakt`).
- Nachfrage meldet nie neu an, auch nicht bei 401 ohne Zugang — ohne gespeicherten Zugang kein Aufruf (Task 3, `nachfrage_ohne_zugang_kein_kontakt`).
- Leeres `senden` zählt in keiner Grenze am Relais (Task 1, Minutenlimit 1 ausgeschöpft → leeres `senden` trotzdem 200).
- Ein Netzfehler bei der Nachfrage lässt die Sperre stehen (durch `senden` gegeben; kein eigener Test).

---

### Task 1: Relais — leeres `senden` ist Statusabfrage

**Files:**
- Modify: `push-relais/tests/senden.rs` (neuer Test hinter `ohne_bearer_401_gesperrt_403`)
- Modify: `push-relais/AGENTS.md` (Abschnitt „Wire deutsch und additiv“)

- [ ] **Step 1: Test `leeres_senden_ist_statusabfrage` schreiben** — `aufbau(&d.basis, 1)`; zuerst ein `senden` mit einer Nachricht (200, schöpft das Minutenlimit 1 aus); dann `{"nachrichten": []}` → 200 und `{"ergebnisse": []}`; `speicher::sperren` → leeres `senden` 403 `{"fehler":"gesperrt"}`; `speicher::entsperren` → wieder 200. Das Doppel sieht genau eine Anfrage.
- [ ] **Step 2: Laufen lassen** — `cargo test -p push-relais --test senden leeres_senden_ist_statusabfrage`. Erwartet: PASS (Verhalten besteht schon; der Test hält es fest). Probe: `minute_zaehlen` testweise vor die Zugangsprüfung ziehen → Test rot, zurücknehmen.
- [ ] **Step 3: Regel in `push-relais/AGENTS.md`** — Satz unter „Wire deutsch und additiv“: ein `senden` mit leerer Liste bleibt gültig und antwortet nach Zugang und Sperre (200/401/403), ohne in einer Grenze zu zählen; Lifeline-Server nutzen es als Statusabfrage (LLH-2338).
- [ ] **Step 4: Commit** `test(push-relais): leeres senden als Statusabfrage festhalten`

### Task 2: Hub — Frist 15 Minuten, Warnung nur beim Wechsel

**Files:**
- Modify: `src/ios_push/mod.rs` (Konstante Z. 46–50, Doku Z. 299–301 und 375–377, `FORBIDDEN`-Zweig Z. 425–433)
- Modify: `src/ios_push/repo.rs` (Import, Doku Z. 286 und 357, `.bind` Z. 308 → `minutes`)
- Modify: `src/instanz/melden.rs:205` (Doku-Kommentar)
- Test: `src/ios_push/tests.rs` (`gesperrt_vor` in Minuten; Tests Z. 678–718)

**Interfaces:**
- Produces: `pub const SPERRE_GILT_MINUTEN: i64 = 15;` in `src/ios_push/mod.rs` (ersetzt `SPERRE_GILT_STUNDEN`).

- [ ] **Step 1: Tests anpassen** — `gesperrt_vor(pool, minuten)` setzt `datetime('now', '-{minuten} minutes')`; `sperre_juenger_als_einen_tag_kein_kontakt` → `sperre_in_der_frist_kein_kontakt` mit 14; die beiden „abgelaufen“-Tests mit 16; Kommentar „gilt wieder einen Tag“ → „gilt wieder 15 Minuten“.
- [ ] **Step 2: Laufen lassen** — `cargo test --lib ios_push::tests` → die beiden „abgelaufen“-Tests FAIL (16 min < 24 h).
- [ ] **Step 3: Umsetzen** — Konstante umbenennen und auf 15 setzen, Abfrage mit `-{SPERRE_GILT_MINUTEN} minutes`, alle Doku-Kommentare nachziehen. Im `FORBIDDEN`-Zweig: `warn!` nur wenn `!zugang.gesperrt`, sonst `debug!("iOS-Push: das Relais sperrt diesen Server weiter")`; Wortlaut der Warnung „… bis zum nächsten Versuch in {SPERRE_GILT_MINUTEN} Minuten …“.
- [ ] **Step 4: Laufen lassen** — `cargo test --lib ios_push::tests` → PASS; `git grep SPERRE_GILT_STUNDEN -- src` leer.
- [ ] **Step 5: Commit** `feat(ios-push): Sperre des Relais gilt 15 Minuten statt einen Tag`

### Task 3: Hub — minütliche Nachfrage

**Files:**
- Modify: `src/ios_push/mod.rs` (`impl IosPush`)
- Modify: `src/main.rs:271-281` (nach `IosPush::einrichten`, vor `live.ios_push_einrichten`)
- Test: `src/ios_push/tests.rs` (Modul mit `aufbau`)

**Interfaces:**
- Consumes: `SPERRE_GILT_MINUTEN` (Task 2), `IosPush::senden`, `repo::relais_zugang`.
- Produces: `pub async fn check_sperre(&self)` — ein Prüfschritt; `pub fn start_sperre_check(&self)` — spawnt den Takt (60 s, `MissedTickBehavior::Delay`) mit einer Klon-Kopie.

- [ ] **Step 1: Tests schreiben**
  - `nachfrage_ohne_zugang_kein_kontakt`: `check_sperre()` auf frischem Pool → `pfade` leer, kein Zugang.
  - `nachfrage_ohne_sperre_kein_kontakt`: Zugang ohne Sperre speichern → `check_sperre()` → `pfade` leer.
  - `nachfrage_in_der_frist_kein_kontakt`: `gesperrt_vor(14)` → `pfade` leer, weiter gesperrt.
  - `nachfrage_nach_der_frist_hebt_freigegebene_sperre_auf`: `gesperrt_vor(16)`, Doppel-Antwort `(200, {"ergebnisse": []})` → `pfade == ["/v1/senden"]`, Rumpf `{"nachrichten": []}`, `Bearer s0.g0`, Zugang nicht mehr gesperrt.
  - `nachfrage_nach_der_frist_erneuert_bestehende_sperre`: `gesperrt_vor(16)`, Antwort 403 → ein Aufruf, `gerade_gesperrt`, zweites `check_sperre()` ohne weiteren Aufruf.
- [ ] **Step 2: Laufen lassen** — FAIL (Methode fehlt).
- [ ] **Step 3: `check_sperre` umsetzen** — `repo::relais_zugang`; nur bei `Some(z)` mit `z.gesperrt` ein `self.senden(&[])`; Fehler `Gesperrt` still (hat `senden` geloggt), andere über `fehler_melden("Nachfrage beim Relais", …)`. `start_sperre_check` spawnt die Schleife.
- [ ] **Step 4: Laufen lassen** — PASS.
- [ ] **Step 5: In `src/main.rs` starten** — `ios_push.start_sperre_check();` direkt nach `einrichten`, Kommentar mit LLH-2338.
- [ ] **Step 6: Commit** `feat(ios-push): gesperrter Server fragt alle 15 Minuten beim Relais nach`

### Task 4: ADR und Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-<nächste>-ein-am-relais-gesperrter-server-fragt-alle-15-minuten-mit-leerem-senden-nach.md` (nach `VORLAGE.md`, unter 80 Zeilen)
- Modify: `src/AGENTS.md:1505-1510`, `docs/architektur/06-laufzeitsicht.md:1329-1333`, `docs/architektur/11-risiken-und-technische-schulden.md` (Kopf-Stand, R54), `docs/betrieb/push-relais.md:218-227`, `docs/anwender/kapitel/instanzkopplung.md` („iOS-Push über den Hub“)

- [ ] **Step 1: ADR** — `gilt_fuer`: `src/ios_push/mod.rs`, `src/ios_push/repo.rs`, `push-relais/src/senden.rs`; `herleitung`: Design-Doc und Zunder-Link. Regeln: MUST Frist `SPERRE_GILT_MINUTEN = 15`; MUST Nachfrage nur bei gespeicherter Sperre nach Ablauf, mit leerem `senden`; MUST das Relais beantwortet ein leeres `senden` nach Zugang und Sperre, ohne zu zählen; MUST NOT der ELW springt ein (Verweis ADR-0095). Prüfung: `verlange 'SPERRE_GILT_MINUTEN: i64 = 15'`, `verlange 'fn check_sperre'`, `verlange 'start_sperre_check' 'src/main.rs'`, `verlange 'leeres_senden_ist_statusabfrage' 'push-relais/tests/senden.rs'`.
- [ ] **Step 2: Doku nachziehen** — 24 h/„einen Tag“ → 15 Minuten samt Nachfrage; R54 ergänzt um die Begründung gegen einen Rückfall (Gerätegeheimnisse, Umgehen der Sperre, Selbstsperre des ELW bei LLH-2209 und warum sie bei einem echten Hub unwahrscheinlich ist); Anwenderkapitel: „innerhalb von etwa einer Viertelstunde, ohne dass erst etwas gesendet werden muss“. Regeln aus `docs/anwender/AGENTS.md` und `docs/architektur/AGENTS.md` beachten.
- [ ] **Step 3: Prüfen** — `scripts/adr-fuer.sh --alle` zeigt die neue ADR; `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] **Step 4: Commit** `docs(ios-push): ADR und Doku zur Nachfrage bei Sperre des Relais`
