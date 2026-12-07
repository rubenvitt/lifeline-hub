# Stadtfest (LLH-2316, Teil 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Lage Stadtfest zeigt die Eigenheiten eines Sanitätsdienstes (Lagebild-Reihe „Sanitätsdienst“, laufender Schichtplan, Handstatus an „Streife 1“), bleibt Einsatzart Übung; die Ablösung öffnet auf „Schichtplan“, sobald ein Einsatz einen Schichtplan hat.

**Architecture:** Zwei neue Szenario-Felder (`lagekennzahlen`, `einsatzplan`) statt neuer Drehbuch-Vorgänge: beide haben keine ETB-Zeile und keinen Schrittzeitpunkt. Der Import wählt die Reihe über ein neu geteiltes `lagekennzahl::waehlen_tx` und legt die Blöcke nach dem Drehbuch über `plan_repo::create_block_tx::<Einsatzplan>` an (Muster `demo/planung.rs`, dort mit `Vorplanung`). Der Handstatus ist der bestehende Vorgang `Handstatus` (Teil 1). Die Ablösungsseite liest den Plan unter demselben Query-Key wie die Schichtplan-Ansicht.

**Tech Stack:** Rust (axum, sqlx/SQLite), React/TS (TanStack Query, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-qg9dfis1-uebungslagen-erweitern-design.md`, Abschnitte „Stadtfest“, „Zeit und Alarm“, „Stadtfest: Ablösung öffnet auf Schichtplan“, „Prüfungen, die sich ändern“; ADR-0164.

## Global Constraints

- Einsatzart bleibt `uebung`; die Vorplanung am Samstag bleibt unverändert.
- Nur der Plan: keine laufenden Schichten im Modul Ablösung am Stadtfest, kein Schichtmodell.
- Erster Scheduler-Takt nach dem Import löst nichts aus; bis Import + 29 min nichts der Stufe Alarm (ADR-0164) — auch für das Stadtfest.
- Ein Block läuft beim Import, der nächste beginnt **nach** der 30-Minuten-Grenze.
- Blockzeiten im 15-Minuten-Raster (`zerlegung::im_raster`), relativ zum Import.
- Import nur über `…_tx(conn)`-Funktionen (`src/AGENTS.md`, „Demo-Daten zur Laufzeit“). Neue Stammdaten entstehen keine; alles hängt am Demo-Einsatz und fällt über die Kaskade.
- Öffnungsregel gilt für jeden Einsatz: „plan“, wenn Einsatzart Sanitätsdienst **oder** der Plan mindestens einen Block hat; sonst „laufend“.
- Build: `CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=1`, nie zwei cargo-Läufe gleichzeitig.

## Calls des Baus (Spec: „Dem Bau überlassen“)

- **Bezugsquelle „hat einen Schichtplan“:** die Seite fragt `fetchSchichtplan` unter `einsatzKeys.schichtplan(einsatzId)` (derselbe Cache wie `SchichtplanAnsicht`), kein neues Feld am Einsatz. „Hat einen Plan“ = `bloecke.length > 0` (auch Pause). Die Vorgabe steht erst, wenn Einsatz **und** Plan geladen sind; scheitert der Plan, gilt die Einsatzart allein.
- **Blöcke:** Posten „Streife 1“ und „Streife 2“ (Einheiten, keine UHS: „Wechsel fällig“ meldet nur UHS und Pause). Anker = Importzeit auf die Viertelstunde abgerundet. Block A je Streife `[Anker − 240, Anker + 60)` mit der eigenen Besatzung, Block B `[Anker + 60, Anker + 300)` mit der Besatzung der anderen Streife (die Streifen tauschen ihre Bereiche). Dienst je Person 9 h < 12 h Vorgabe, also ohne Befund. Anker + 60 ≥ Import + 45.
- **Handstatus:** „Streife 1“ FMS 1 (frei über Funk, auf Streife), Schrittzeit 270 min vor dem Import.
- **Reihe:** `lagekennzahlen: &[Lagekennzahl::Sanitaetsdienst]`, gewählt vom Import-Admin direkt nach der Einsatzanlage.

## Review Focus

1. Import um xx:44 bzw. xx:59: der nächste Block beginnt trotzdem nicht vor Import + 30 min, und alle Zeiten liegen im Raster.
2. Stadtfest neben Starkregen: Starkregen bekommt keine Wahl und keine Blöcke.
3. Entfernen des Stadtfests: Blöcke und Wahl sind weg (Kaskade), der Bestand wie vorher.
4. Ablösungsseite eines Einsatzes ohne Plan und ohne Sanitätsdienst: öffnet „Laufend“ wie bisher, auch während der Plan noch lädt (kein Springen).
5. Ein `?ansicht=laufend` in der Adresse gewinnt weiter gegen die Vorgabe „plan“.

---

### Task 1: Lagebild-Reihe „Sanitätsdienst“

**Files:**
- Modify: `src/einsatz/lagekennzahl.rs` (`waehlen` → `waehlen_tx` + Pool-Hülle)
- Modify: `src/demo/szenario.rs` (Feld `lagekennzahlen` an `Szenario`, Starkregen `&[]`)
- Modify: `src/demo/szenario_stadtfest.rs` (`&[Lagekennzahl::Sanitaetsdienst]`)
- Modify: `src/demo/import.rs` (nach der Einsatzanlage)
- Test: `src/demo/stadtfest_tests.rs`, `src/demo/import_tests.rs`

**Interfaces:**
- Produces: `pub async fn waehlen_tx(conn: &mut SqliteConnection, einsatz_id: i64, benutzer_id: i64, gewaehlt: &[Lagekennzahl]) -> Result<WahlErgebnis, AppError>`; `waehlen` ruft sie in `write_retry!`.
- Produces: `Szenario::lagekennzahlen: &'static [Lagekennzahl]`.

- [ ] **Step 1: Failing tests** — `stadtfest_waehlt_die_reihe_sanitaetsdienst`: nach dem Import enthält `einsatz_lagekennzahl_wahl` genau `sanitaetsdienst` mit `gewaehlt_von_id = admin`; Einsatzart bleibt `uebung`. In `import_tests.rs` `starkregen_waehlt_keine_reihe`: keine Zeile in `einsatz_lagekennzahl_wahl`.
- [ ] **Step 2: Run, expect FAIL** (`cargo test -p lifeline-hub --lib demo::stadtfest_tests::stadtfest_waehlt` → 0 Zeilen).
- [ ] **Step 3: Implement** `waehlen_tx`, Feld, Aufruf im Import (nur bei nicht leerer Liste).
- [ ] **Step 4: Run, expect PASS**, dazu `cargo test -p lifeline-hub --lib lagekennzahl` und `--test` des Routen-Tests der Wahl.
- [ ] **Step 5: Commit** (mit Task 2/3 zusammen, s. Task 4).

### Task 2: Laufender Schichtplan im Stadtfest-Einsatz

**Files:**
- Modify: `src/demo/szenario.rs` (Typ `EinsatzplanBlockVorlage`, Feld `einsatzplan`, Starkregen `&[]`)
- Modify: `src/demo/szenario_stadtfest.rs` (vier Blöcke, s. Calls)
- Create: `src/demo/einsatzplan.rs` (`import_einsatzplan_tx`)
- Modify: `src/demo/import.rs` (nach dem Drehbuch, vor 6a), `src/demo/mod.rs`
- Test: `src/demo/stadtfest_tests.rs`

**Interfaces:**
- Produces: `pub struct EinsatzplanBlockVorlage { pub einheit: &'static str, pub von_min: i64, pub bis_min: i64, pub personal: &'static [&'static str] }` — Minuten relativ zum Anker (Importzeit, auf 15 min abgerundet).
- Produces: `pub(super) async fn import_einsatzplan_tx(conn, einsatz_id, admin_id, jetzt: NaiveDateTime, bloecke: &[EinsatzplanBlockVorlage], einheiten: &BTreeMap<&str, (i64, _)>, stamm: &StammdatenErgebnis) -> Result<(), AppError>` über `plan_repo::create_block_tx(conn, &Einsatzplan { einsatz_id }, …)` mit `PlanPerson::Stamm`.

- [ ] **Step 1: Failing tests** — `stadtfest_hat_einen_laufenden_schichtplan`: 4 Blöcke in `einsatz_planschicht`, je Streife einer mit `von <= Import < bis` und einer mit `von >= Import + 30 min`; alle Zeiten im Raster; je Block 2 Personen; keine Zeile in `einsatz_abloesung`. `naechster_block_liegt_auch_bei_import_kurz_vor_der_viertelstunde_hinter_30_minuten`: Import um 10:44:59 und 10:59:59 → frühester künftiger Beginn ≥ Import + 30 min. `stadtfest_plan_ohne_befund`: die Ladefunktion des Plans liefert keinen Befund an den Blöcken.
- [ ] **Step 2: Run, expect FAIL** (0 Blöcke).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; dazu `beide_lagen_nebeneinander_entfernen_trifft_nur_die_eigene` und die Entfernen-Tests (Kaskade).

### Task 3: Handstatus an „Streife 1“ und 30-Minuten-Regel am Stadtfest

**Files:**
- Modify: `src/demo/szenario_stadtfest.rs` (Schritt `Vorgang::Handstatus { einheit: "streife1", fms: 1 }` bei 270)
- Test: `src/demo/stadtfest_tests.rs`, ggf. `src/demo/szenario.rs` (Katalogbedarf)

- [ ] **Step 1: Failing tests** — `streife1_hat_einen_handstatus`: `einsatz_einheit.status_id` von „Streife 1“ ist der Status mit FMS 1 und `status_von_hand`/Quelle wie in Teil 1 (Feld so prüfen, wie `import_tests` es für „Erkundungstrupp Mühlbach“ tut). `stadtfest_keine_alarmstufe_in_den_ersten_30_minuten`: Takte 0..30 min, keine Benachrichtigung der Stufe Alarm (ohne Gegenprobe-Pflicht, falls das Stadtfest keine Hinweise erzeugt; dann wenigstens: Takt 0 löst nichts aus).
- [ ] **Step 2: Run, expect FAIL** (Handstatus fehlt).
- [ ] **Step 3: Implement**; Katalogbedarf nimmt FMS 1 automatisch auf (`katalog_bedarf_einsatz`), Test der Zahlen in `szenario_stadtfest.rs` (`drehbuch_traegt_die_zahlen_des_tickets`) nachziehen, falls er Schritte zählt.
- [ ] **Step 4: Run, expect PASS**: `cargo test -p lifeline-hub --lib demo::`.

### Task 4: Commit Backend, Integrationstest

- [ ] `tests/demo_daten.rs`: Lagekennzahlen des Stadtfests über die API (`sanitaetsdienst` gewählt), Starkregen weiter ohne „pegel“.
- [ ] Commit `feat(demo): Stadtfest mit Reihe Sanitätsdienst, laufendem Schichtplan und Handstatus`.

### Task 5: Ablösung öffnet auf Schichtplan

**Files:**
- Modify: `frontend/src/pages/AbloesungPage.tsx` (`vorgabeAnsicht`)
- Test: `frontend/src/pages/AbloesungPage.test.tsx` (Block „Schichtplan (LLH-1554)“)

- [ ] **Step 1: Failing tests** — „eine Übung mit Schichtplan öffnet auf dem Schichtplan“ (Einsatzart `uebung`, `fetchSchichtplan` mit einem Block → Ansicht Schichtplan, Adresse ohne `ansicht`); „eine Übung ohne Blöcke öffnet laufend“; „`?ansicht=laufend` gewinnt gegen einen vorhandenen Plan“; „scheitert der Plan, entscheidet die Einsatzart“.
- [ ] **Step 2: Run, expect FAIL** (`pnpm exec vitest run src/pages/AbloesungPage.test.tsx -t "Schichtplan"`).
- [ ] **Step 3: Implement** — Plan-Query auf der Seite (gleicher Key und `queryFn` wie `SchichtplanAnsicht`); `vorgabeAnsicht` erst nach Einsatz und (Plan geladen oder gescheitert); der Kommentar am Ort nennt die Regel.
- [ ] **Step 4: Run, expect PASS**, dazu die ganze Datei und `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(abloesung): öffnet auf dem Schichtplan, sobald der Einsatz einen hat`.

### Task 6: Gesamtlauf

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e`; Umgebungsrot (mise `-C`, gdk) dokumentieren.
