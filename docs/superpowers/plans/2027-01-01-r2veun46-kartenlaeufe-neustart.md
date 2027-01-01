# Kartenläufe überstehen Neustarts – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Ein Neustart des karten-service oder ein einmaliger Abruffehler lässt keine Region eines Kartenlaufs ausfallen.

**Architecture:** Die `Registry` schreibt ihren Stand bei jeder Änderung nach `out/auftraege.json`. Der Bau-Container läuft abgekoppelt und mit Label weiter; nach dem Neustart nimmt der Worker zuerst den unterbrochenen Auftrag und übernimmt dessen Container. Nachholen und verpasster Termin stehen im selben Stand.

**Tech Stack:** Rust (tokio, serde_json, chrono), GNU Make, Docker-CLI.

**Spec:** `docs/superpowers/specs/2027-01-01-r2veun46-kartenlaeufe-neustart-design.md`

## Global Constraints

- Schnittstelle zum Hub (`crates/karten-katalog`) unverändert; keine neue Abhängigkeit, keine neue Einstellung.
- Ein Bau zur Zeit. `make tiles` von Hand verhält sich wie bisher (Vordergrund, `--rm`).
- Nachholen nur für Aufträge des Quartalslaufs: nach 1 h, dann nach 24 h.
- Vorhandene Dateien in `out/result/` löscht der Start nicht.

## Review Focus

- Nachholauftrag wird während der Unterbrechung fällig: der unterbrochene Auftrag geht trotzdem vor (Task 1).
- Kaputte oder fremde `auftraege.json`: Start leer, Datei liegt als `.defekt` daneben (Task 1).
- Container endete während der Ausfallzeit, Ergebnisdatei fehlt: neu bauen statt Fehler (Task 3).
- Zwei Dienste auf einem Host: Aufräumen trifft nur Container des eigenen `out/` (Task 3).
- Region von Hand gebaut, bevor das Nachholen fällig ist: kein zweiter Bau (Task 1).

---

### Task 1: Gespeicherte Warteschlange mit Nachholen

**Files:** Create `karten-service/src/queue_file.rs`; Modify `karten-service/src/jobs.rs`, `lib.rs`

**Interfaces – Produces:**
- `QueueFile::new(path)`, `load() -> StoredQueue`, `save(&StoredQueue) -> io::Result<()>`
- `Registry::open(offene_cap, path: &Path) -> Registry`
- `Registry::enqueue_scheduled(slug) -> Result<u64, EnqueueError>` (wartender Auftrag derselben Region wird mitgenutzt)
- `Registry::interrupted() -> Option<(u64, String)>`, `is_interrupted(id) -> bool`
- `Registry::enqueue_due_retries(now)`, `RETRY_DELAYS: [TimeDelta; 2]`
- `Registry::next_run()`, `set_next_run(Option<DateTime<Utc>>)`

- [x] Tests: Stand überlebt erneutes Öffnen (Reihenfolge, Nummern laufen weiter); unterbrochener Auftrag vor fälligem Nachholen; `.defekt`; Nachholen nach 1 h und 24 h, danach Schluss; nicht für Aufträge von Hand; entfällt nach Erfolg
- [x] Rot sehen, umsetzen, grün: `cargo test -p karten-service --lib jobs queue_file`
- [x] Commit

### Task 2: Makefile – Abruf mit Wiederholung, abgekoppelter Start

**Files:** Modify `karten-build/Makefile`; Test `karten-service/tests/makefile.rs` (Docker-Attrappe)

**Interfaces – Produces:** Ziel `tiles-start` (`AREA`, `LABEL`, `DOCKER ?= docker`, `PULL_PAUSE ?= 20`); `tiles` unverändert im Vordergrund.

- [x] Tests: Abruf scheitert einmal → Start gelingt; scheitert dreimal → Fehler, kein `run`; `tiles-start` ohne `--rm`, mit `-d` und `--label`
- [x] Rot, umsetzen, grün; Commit

### Task 3: Runner übernimmt Container

**Files:** Modify `karten-service/src/build/make_runner.rs`, `build/mod.rs`

**Interfaces – Produces:**
- `BuildRunner::resumable(&self, area) -> anyhow::Result<Option<Resumable>>` (Vorgabe `Ok(None)` = neu bauen; `Running(seit)` oder `Finished`) und `resume(&self, area)`
- `BuildRunner::cleanup_orphans(&self, keep: Option<&str>)` (Vorgabe: nichts)
- `build_region(…, resumable: Option<Resumable>)`; `fahre_build` unverändert, es fragt die `Registry`
- `MakeRunner::for_service(dir)` (abgekoppelt) und `MakeRunner::new(dir)` (Kommandozeile, Vordergrund)

- [x] Tests mit Docker-Attrappe: läuft → wartet → Ergebnis; beendet mit 0; beendet mit Fehler → neu; fehlt → neu; fremdes Label → neu; Frist ab Containerstart; Aufräumen verschont den zu übernehmenden
- [x] Rot, umsetzen, grün; Commit

### Task 4: Worker, Zeitplan, Start

**Files:** Modify `worker.rs`, `scheduler.rs`, `main.rs`; Test `karten-service/tests/neustart.rs`

**Interfaces – Produces:** `scheduler::start_cron_lauf(cron, &Registry)` (Cron, verpasster Termin, nächster Termin), `worker::tick_at(&st, now)`

- [x] Tests: Lauf aus drei Regionen, Neustart mitten in der zweiten → alle drei veröffentlicht, die zweite übernommen; Region scheitert einmal → nach 1 h veröffentlicht; verpasster Termin startet den Lauf genau einmal
- [x] Rot, umsetzen, grün; Commit

### Task 5: Doku und Probe

**Files:** Modify `docs/ops/lfh-204-karten-service-ops-runbook.md`, `karten-build/README.md`, ADR-0010

- [x] Texte nachziehen
- [x] Echte Probe mit Docker (Luxemburg aus einem anderen Spiegel, weil Geofabrik aus der Bauumgebung nicht antwortete): kleine Region, Dienst mitten im Bau beenden und neu starten, Veröffentlichung prüfen
- [x] `./scripts/check-all.sh --geaendert --ohne-e2e`; Commit, Review, PR
