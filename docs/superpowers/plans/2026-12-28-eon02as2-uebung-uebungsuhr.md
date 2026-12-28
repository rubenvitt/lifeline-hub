# Übung und Übungsuhr (Trainingsmodus 1/11) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Übung als Gegenstand am Übungseinsatz mit neustartfester Übungsuhr, Recht „Übung leiten“, Org-Schalter „Trainingsmodus“, einem Prüfpunkt für alle Schreibwege und der Uhr im Übungsband.

**Architecture:** Kern in `crates/lifeline-einsatz/src/uebung/` (Fach A), weil der Einsatzkopf (`EinsatzAnzeige`), der Artwechsel und der Abschluss dort liegen; das Design-Doc nannte `lifeline-fachmodule`, die Aufteilung war dem Umsetzenden überlassen. Handler in `src/routes/uebung.rs`. Die Uhr ist Stand plus Startzeitpunkt in der Tabelle `uebung`; der Kopf trägt sie, das Frontend tickt mit der Serveruhr.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + antd + TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-28-eon02as2-uebung-uebungsuhr-design.md`

## Global Constraints

- Zustände `vorbereitet` · `laeuft` · `pausiert` · `beendet`; `beendet` endgültig; höchstens eine nicht beendete Übung je Einsatz.
- Übungszeit = `uebungszeit_ms + (jetzt − laeuft_seit)`, kein Takt im Server.
- Sprung nur vorwärts; falscher Übergang 422; kein Übungseinsatz 422; Org-Schalter aus 403; Spiegel 409; zweite offene Übung 409.
- „Beenden“ geht immer (auch Schalter aus, Art geändert); Artwechsel weg von `uebung` und Einsatzabschluss beenden die Übung in derselben Transaktion.
- Recht `incident:exercise` „Übung leiten“, `KATALOG_STAND = 4`.
- Org-Schalter `org_einstellungen.trainingsmodus`, Vorgabe 1, vom Hub verteilt.
- Tabelle `uebung` gespiegelt, ohne Personenbezug außer `angelegt_von` (FK).
- Routen englisch unter `/api/incidents/{id}/exercise`; Wire-Felder englisch.
- Band: „ÜBUNG · T+12:34“, pausiert „… · angehalten“, vorbereitet/beendet nur „ÜBUNG“; Zeit in Mono; ab 1 h „T+1:02:03“. Externes Lagebild ohne Uhr.
- Migration 0490, ADR-0205 (vor dem Merge gegen alpha prüfen).

## Review Focus

- Zwei Leitende klicken gleichzeitig Start/Anhalten: Übergänge laufen in einer Transaktion mit Zustandsbedingung im UPDATE (`WHERE zustand = ?`), der zweite bekommt 422 statt doppelter Zeit.
- Sprung während `laeuft`: neuer Stand ab jetzt, `laeuft_seit` = jetzt; Test „Sprung im Lauf zählt ab dem Sprung weiter“.
- Gerät ruft Steuerroute: 403 (nicht in `darf_route`); Test in `tests/uebung.rs`.
- Übung am Spiegel steuern: 409 durch den Prüfpunkt, bevor der Schutz-Trigger greift; Test.
- Uhr über 24 h (`T+25:00:00`): Formatierer zählt Stunden weiter, Test in `dauer.test.ts`.

---

### Task 1: Migration, Spiegel- und Schwärzungsregister, Org-Schalter im Backend

**Files:**
- Create: `migrations/0490_uebung.sql`
- Modify: `crates/lifeline-kern/src/db/tests.rs` (Test `migration_0490_uebung`)
- Modify: `crates/lifeline-einsatz/src/einsatz/spiegel_bausteine.rs` (`g("uebung", K::Fuehrung)`)
- Modify: `crates/lifeline-einsatz/src/einsatz/schwaerzung_registry.rs` (TabellenRegel `uebung`)
- Modify: `crates/lifeline-einsatz/src/org/einstellungen.rs`, `src/routes/org_einstellungen.rs`, `crates/lifeline-fachmodule/src/instanz/stammdaten/art.rs` (+ `uebernehmen.rs`, falls Vorgabe nötig)

**Interfaces:**
- Produces: Tabelle `uebung(id, einsatz_id, zustand, uebungszeit_ms, laeuft_seit, gestartet_at, beendet_at, beendet_grund, angelegt_von, angelegt_at, geaendert_at)`; Spalte `org_einstellungen.trainingsmodus INTEGER NOT NULL DEFAULT 1 CHECK (IN (0,1))`; Wire `OrgEinstellungenAnzeige.trainingsmodus: bool`, `OrgEinstellungenUpdate.trainingsmodus: Option<bool>`, `OrgEinstellungenHinweis.trainingsmodus: bool`.

- [ ] Test `migration_0490_uebung`: Zustand aus Katalog (CHECK), `laeuft_seit` nur bei `laeuft` (CHECK `(zustand = 'laeuft') = (laeuft_seit IS NOT NULL)`), zweite nicht beendete Übung je Einsatz verletzt den Teilindex, nach `beendet` geht eine neue, Zeilen gehen mit dem Einsatz, `trainingsmodus` steht nach Migration auf 1.
- [ ] Migration schreiben: Tabelle, Teilindex `uebung_offen_je_einsatz ON uebung(einsatz_id) WHERE zustand <> 'beendet'`, Spiegel-Trigger (Text aus 0476 mit Tabellennamen `uebung`), Spalte `trainingsmodus`, Schutz-Trigger `org_einstellungen_schutz_u` wie 0469 plus `OR OLD.trainingsmodus IS NOT NEW.trainingsmodus`.
- [ ] Register: Spiegel `K::Fuehrung`, Schwärzung (`retain` je Spalte, `angelegt_von` als `G_FK`); `trigger_passen_zur_beschreibung` und `schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte` grün.
- [ ] Org-Einstellungen: Struct, Upsert, Route (bool auf dem Draht), Hinweis für Mitglieder, verteilte Spalte, Prüfung `is_gueltiger_verteilter_wert` (`schalter()`), Beispielwert `json!(1)`.
- [ ] `cargo test -p lifeline-kern migration_0490` und betroffene Unit-Tests grün; Commit.

### Task 2: Recht „Übung leiten“

**Files:**
- Modify: `crates/lifeline-einsatz/src/einsatz/recht.rs`
- Modify: `frontend/src/einsatz/rechte.ts`, `frontend/src/einsatz/rollenVokabular.ts`, ggf. `frontend/src/admin/einsatzrollen/rechteMenge.ts`, `frontend/src/einsatz/schreibrecht.test.ts`

**Interfaces:**
- Produces: `EinsatzRecht::Exercise => "incident:exercise"`, Marker `UebungLeiten`, `KATALOG_STAND = 4`, `NEUE_RECHTE` + `(4, "incident:exercise")`.

- [ ] Test `stand_4_bringt_uebung_leiten`: Einsatzleitung hat das Recht, Führungspersonal/Fachberater nicht, Geräte-Ansichten nicht, `neue_rechte` einer eigenen Rolle mit Stand 3 nennt es.
- [ ] Umsetzen (Gruppe im `katalog()` wie `incident:command`), Label „Übung leiten“ im Frontend.
- [ ] Rust-Unit-Tests `recht::`, Vitest `schreibrecht`/`rollenVokabular` grün; Commit.

### Task 3: Kern `uebung` (Zustand, Uhr, Prüfpunkt, Kopf)

**Files:**
- Create: `crates/lifeline-einsatz/src/uebung/mod.rs`, `…/uebung/repo.rs`
- Modify: `crates/lifeline-einsatz/src/lib.rs`, `crates/lifeline-einsatz/src/einsatz/mod.rs` (`EinsatzAnzeige.exercise`), `…/einsatz/repo.rs` (Spalten-Makro in `laden` und `liste_fuer`)

**Interfaces:**
- Produces:
  - `wire_enum! UebungZustand { Vorbereitet => "vorbereitet", Laeuft => "laeuft", Pausiert => "pausiert", Beendet => "beendet" }`, `UebungEnde { Manuell, Einsatzart, EinsatzAbgeschlossen }`.
  - `pub struct UebungAnzeige { id, state: UebungZustand, exercise_time_ms: i64, running_since: Option<String> }` (`ToSchema`).
  - `pub fn uebungszeit_ms(stand_ms: i64, laeuft_seit: Option<DateTime<Utc>>, jetzt: DateTime<Utc>) -> i64`.
  - `pub struct Uebungseinsatz { einsatz_id: i64 }` (Felder privat), `pub async fn pruefe_uebungseinsatz(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<Uebungseinsatz, AppError>`.
  - `repo::vorbereiten(conn, &Uebungseinsatz, benutzer_id) -> Result<i64>`, `starten`, `anhalten`, `fortsetzen`, `springen(conn, &Uebungseinsatz, ziel_ms)`, jeweils `-> Result<(), AppError>`; `repo::beenden(conn, einsatz_id, UebungEnde) -> Result<bool, AppError>` (kein Merkmal, `true` wenn eine beendet wurde); `repo::offene(conn, einsatz_id) -> Result<Option<UebungAnzeige>>`.
  - `EinsatzAnzeige.exercise: Option<UebungAnzeige>` (`skip_serializing_if = None`): die nicht beendete Übung.

- [ ] Unit-Tests: `uebungszeit_ms` (läuft, pausiert, Uhr rückwärts → nie kleiner als Stand); Übergänge (alle erlaubten, je ein verbotener 422); Sprung rückwärts 422; Sprung im Lauf zählt ab Sprung; `pruefe_uebungseinsatz` für Realeinsatz 422, abgeschlossen 422 (wie `fordere_aktiv`), Schalter aus 403, Spiegel 409.
- [ ] Umsetzen; Übergänge als `UPDATE … WHERE id = ? AND zustand = ?` (0 Zeilen → 422).
- [ ] Kopf: Makro `uebung_spalten!()` (korreliert, `uebung_id`, `uebung_zustand`, `uebung_zeit_ms`, `uebung_laeuft_seit`), flatten `UebungSpalten`, in beiden Abfragen; Snapshot o. Ä. setzen `None`, wo der Compiler es verlangt.
- [ ] `cargo test -p lifeline-einsatz uebung` grün; Commit.

### Task 4: Routen, Artwechsel, Abschluss

**Files:**
- Create: `src/routes/uebung.rs`, `tests/uebung.rs` (in `tests/buendel_einsatz/main.rs`)
- Modify: `src/routes/mod.rs`, `src/app.rs`, `src/api_doc.rs`, `scripts/api-routen-woerter.tsv` (`exercise	uebung`, `jump	springen`, `start`/`end` falls fehlen), `src/routes/einsatz.rs` (PATCH, Abschluss)

**Interfaces:**
- Consumes: Task 2 Marker `UebungLeiten`, Task 3 Repo.
- Produces: `POST /api/incidents/{id}/exercise`, `…/exercise/start`, `…/pause`, `…/resume`, `…/jump` (`{ "exercise_time_ms": i64 }`), `…/end`; Antwort jeweils `UebungAnzeige` (bei `end` 204); nach jedem Wechsel `kopf_geaendert`.

- [ ] Integrationstests (`tests/uebung.rs`): `realeinsatz_weist_jeden_schreibweg_ab` (422, keine Zeile), `neustart_mitten_in_der_uebung_laesst_die_uhr_weiterlaufen` (Router neu auf demselben Pool, `exercise_time_ms` ≥ Stand + vergangene Zeit; pausiert unverändert), `ohne_recht_403`, `geraet_darf_nicht_steuern`, `schalter_aus_403_beenden_geht`, `artwechsel_beendet_die_uebung`, `abschluss_beendet_die_uebung`, `zweite_offene_uebung_409`, `sprung_rueckwaerts_422`, `kopf_traegt_die_uhr`.
- [ ] Routen und Gate `EinsatzLeitungszugriff<UebungLeiten>`; `end` ohne `pruefe_uebungseinsatz`, aber mit Spiegelschutz.
- [ ] PATCH: bei Art-Wechsel weg von `uebung` `repo::beenden(…, Einsatzart)` in der Transaktion von `patche_kopf` (oder unmittelbar danach in derselben Verbindung); Abschluss ebenso.
- [ ] `scripts/check-api-routen.sh`, `scripts/check-typ-codegen.sh` (OpenAPI + Typen neu), Tests grün; Commit.

### Task 5: ADR-0205 und Regeln

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0205-uebungsregie-im-server.md`
- Modify: `src/AGENTS.md` (Abschnitt „Trainingsmodus“), Wurzel-`AGENTS.md`-Tabelle (Stichwort), `docs/architektur/05-bausteinsicht.md` (Modul `uebung`), `docs/architektur/12-glossar.md` (Übungszeit, gespielte Stelle)

- [ ] ADR (status vorgeschlagen, unter 80 Zeilen) mit Regeln: Schreibwege nur über `Uebungseinsatz`; keine Takt-Uhr; gespielte Stelle schreibt nur über Routen ihrer Funktionsansicht; Leitstelle nur Stand der Nachforderung; Marke „gespielt“ an jedem erzeugten Datensatz. Prüfung: `verlange 'pub struct Uebungseinsatz' 'crates/lifeline-einsatz/src/uebung/**'`.
- [ ] `scripts/check-architektur.sh`, `scripts/check-adr-nummern.sh` grün; Commit.

### Task 6: Frontend

**Files:**
- Modify: `frontend/src/anzeige/dauer.ts` (+ `dauer.test.ts`): `uebungszeit(ms: number): string`
- Modify: `frontend/src/components/instrument/Uebung.tsx` (+ Test): Prop `uebung?: UebungAnzeige | null`, Uhr über `useUhr(1000)`
- Modify: Aufrufer des Bands (`EinsatzLayout.tsx`, `lebenslinie/rahmen/Rahmen.tsx`, `geraet/GeraeteLayout.tsx`): `uebung={einsatz?.exercise}`; `geraet/LagemonitorPage.tsx` Statusleiste
- Create: `frontend/src/api/uebung.ts` (Mutationen), `frontend/src/pages/einsatzdaten/UebungPaneel.tsx` (+ Test); einhängen auf der Seite Einsatzdaten
- Modify: `frontend/src/pages/einstellungen/EinsatzDefaults.tsx`, `orgEinstellungenForm.ts`, `api/types.ts` (+ Tests): Schalter „Trainingsmodus“

**Interfaces:**
- Consumes: Task 4 Routen, generiertes `UebungAnzeige`.

- [ ] Tests: `uebungszeit(0)` „T+0:00“, `754_000` „T+12:34“, `3_723_000` „T+1:02:03“, `90_000_000` „T+25:00:00“; Band zeigt je Zustand den Text aus den Constraints; Paneel ohne Recht „Nur Ansicht“, mit Recht die passenden Knöpfe je Zustand; Schalter wird gesendet.
- [ ] Umsetzen; Wächter (`serveruhr.guard`, `dauer.guard`, `schriftgroesse.guard`, `queryKeys.guard`, `mono-ohne-worte`) beachten.
- [ ] Vitest der berührten Dateien, `pnpm lint`, `tsc` grün; Commit.

### Task 7: Anwenderdoku, Gates, Bilder, PR

- [ ] `docs/anwender/kapitel/einsatz-oberflaeche.md` („Übung oder Realeinsatz“: Übungsuhr), Kapitel Einstellungen (Schalter), Rechte-Kapitel („Übung leiten“); keine neuen Bilder nötig (Demo ohne laufende Übung), Wächter grün.
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e`; Ergebnis in den PR.
- [ ] Bilder per Wegwerf-Spec: Band läuft/angehalten (alter und neuer Rahmen, hell/dunkel), Paneel, Schalter.
- [ ] Review nach Ermessen (Anlass: Rechte, Migration, Spiegel) als ein Agent.
- [ ] PR gegen `alpha`, Zunder `review`.
