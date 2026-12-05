# Maßnahme vor dem Einsatzbeginn: Rückfrage statt 400 (LLH-2423) — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Durchführungszeit vor dem Einsatzbeginn wird nach einer Rückfrage im Paneel
„Maßnahme erfassen“ gespeichert; der Server lehnt sie nicht mehr ab.

**Architecture:** Der Server verliert die Untergrenze (`support::durchfuehrungszeitpunkt` kappt
nur noch die Zukunft). Die Oberfläche fragt selbst: eine reine Grundfunktion vergleicht Feldwert
und Einsatzbeginn, `useUngewoehnlich` hält die Bestätigung je Wert, und das `ErfassungsFormular`
bekommt mit `vorAbsenden` den Anschluss, der den ersten Druck zurückhält.

**Tech Stack:** Rust (axum, sqlx, chrono), React 18 + antd + TanStack Query, Vitest + MSW.

**Spec:** `docs/superpowers/specs/2026-12-04-f5o10p0y-massnahme-vor-einsatzbeginn-design.md`
(freigegeben von Ruben am 04.12.2026, alle fünf Entscheidungen).

Zunder: https://zunder.rubeen.dev/#/aufgabe/f5o10p0yyu9q2d0gohw3umwx

## Global Constraints

- Hinweistext: „liegt 20 min vor dem Einsatzbeginn (13:30)“; Knopf nach dem ersten Druck:
  „Trotzdem erfassen“ (`trotzdemText(u, 'Erfassen', 'erfassen')`).
  **Umgesetzt mit „… vor der Alarmzeit (13:30)“:** so heißt der Beginn in den Einsatzdaten. Die
  Testschritte unten nennen noch den geplanten Wortlaut (Entwurf, „Umsetzung: Abweichungen“).
- Hinweis in Achtung, nie rot (`UngewoehnlichHinweis`), kein Modal, kein Toast.
- Die Zukunftsgrenze bleibt: mehr als 60 s nach jetzt ist 400; `keineZukunftstage` bleibt am Feld.
- Kein 409, kein Flag im Body, kein neues Wire-Feld, keine Migration, kein Typ-Codegen.
- Keine neue harte Untergrenze, keine zweite Handlung im Paneel.
- Ohne bekannten Einsatzbeginn keine Rückfrage; gesendet bzw. vorgemerkt wird trotzdem.
- Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“; Prosa (Kommentare, Testnamen, Commits) deutsch.
- Jede Aufgabe per TDD; Commits tragen die Zeile `Zunder: …` (oben).

## Review Focus

1. Einsatzbeginn mit Sekunden (`13:30:42`), Eingabe `13:30`: keine Rückfrage, verglichen wird auf
   die Minute (Aufgabe 2).
2. Einsatz-Abfrage lädt noch oder scheitert: kein Hinweis, „Erfassen“ sendet beim ersten Druck
   (Aufgabe 4).
3. Ein zurückgehaltener Serienlauf oder eine zurückgehaltene Nebenaktion färbt das nächste
   Absenden nicht (Aufgabe 3).
4. Zeit nach der ersten Anfrage geleert: „Erfassen“ sendet sofort ohne `zeitpunkt_at`
   (Aufgabe 4).
5. Taktische Zeitdarstellung: der Hinweis nennt den Beginn als `1330` (Aufgabe 2).

---

### Task 1: Server nimmt die Zeit vor dem Einsatzbeginn an

**Files:**
- Modify: `src/routes/support.rs` (`durchfuehrungszeitpunkt` und sein Unit-Test)
- Modify: `src/routes/person_massnahme.rs` (Aufruf, Kommentar)
- Modify: `src/person/massnahme_repo.rs:69` (Kommentar)
- Test: `tests/person_massnahme.rs`

**Interfaces:**
- Produces: `pub fn durchfuehrungszeitpunkt(eingabe: Option<&str>, jetzt: DateTime<Utc>) -> Result<String, AppError>`

- [x] **Step 1: Unit-Test umschreiben** — `durchfuehrungszeitpunkt_hat_keine_untergrenze_nur_die_zukunft_ist_400`
  mit `jetzt = 2026-10-18 14:20:00`: `13:50:00` → gleich; `13:29:59` → gleich; `2026-10-15 08:00:00`
  → gleich; `14:21:01` → 400; `14:21:00` → `14:20:00`; `None` → `14:20:00`.
- [x] **Step 2: Integrationstest drehen** — `durchfuehrung_vor_dem_einsatzbeginn_wird_angenommen`
  (statt `…_bleibt_vor_dem_einsatzbeginn_400`): Beginn `zeit(-3600)`, `zeitpunkt_at: zeit(-7200)`
  → 201, `zeitpunkt_at` unverändert, Detail zeigt beide Maßnahmen; `zeit(120)` → 400. Der Teil
  „Sichtung bleibt gekappt“ bleibt stehen.
- [x] **Step 3: Rot sehen** — `cargo test --lib durchfuehrungszeitpunkt` (kompiliert nicht bzw. rot),
  `cargo test --test person_massnahme durchfuehrung` (rot: 400 statt 201).
- [x] **Step 4: Umsetzen** — Funktion auf `meldezeitpunkt(eingabe, jetzt)` reduzieren, Doku-Kommentar:
  bewusst keine Untergrenze (LLH-2423, „Plausibilität ist keine Validierung“), die Rückfrage
  stellt das Paneel. Aufruf in `person_massnahme.rs` anpassen; `repo::laden` bleibt für
  `fordere_angetroffen`.
- [x] **Step 5: Grün sehen** — beide Kommandos aus Step 3, dazu `cargo test --test person_massnahme`.
- [x] **Step 6: Commit** — `feat(personen): Maßnahme vor dem Einsatzbeginn nimmt der Server an (LLH-2423)`

### Task 2: Grundtext `vorBeginnGrund`

**Files:**
- Create: `frontend/src/anzeige/vorBeginnGrund.ts`
- Test: `frontend/src/anzeige/vorBeginnGrund.test.ts`
- Modify: `frontend/src/components/ungewoehnlich.tsx` (Re-Export neben `zukunftGrund`)

**Interfaces:**
- Produces: `vorBeginnGrund(zeit: Dayjs | null | undefined, beginn: string | null | undefined, konv: AnzeigeKonventionen, jetzt?: Dayjs | number): string | null`
  — `beginn` im Wire-Format (`einsatz.begonnen_at`).

- [x] **Step 1: Tests schreiben** (Zone `Europe/Berlin`, `jetzt` am selben Tag 14:20 Ortszeit,
  Beginn 13:30 Ortszeit):
  - 13:10 → `'liegt 20 min vor dem Einsatzbeginn (13:30)'`
  - 13:30 und 13:45 → `null`
  - Beginn mit Sekunden `…:30:42`, Zeit 13:30 → `null`; Zeit 13:29 → `'liegt 1 min vor …'`
  - zwei Tage und drei Stunden davor → beginnt mit `'liegt 2 d 03 h vor dem Einsatzbeginn ('`
  - Beginn gestern (relativ zu `jetzt`) → Klammer nennt Tag und Uhrzeit (`zeitKurz`)
  - Darstellung `taktisch` → `'… vor dem Einsatzbeginn (1330)'`
  - `zeit` oder `beginn` fehlt, `beginn` unlesbar → `null`
- [x] **Step 2: Rot sehen** — `mise exec -- pnpm -C frontend exec vitest run src/anzeige/vorBeginnGrund.test.ts`
- [x] **Step 3: Umsetzen** — Beginn über `alsZeitpunkt`, auf die Minute abgeschnitten; Abstand in
  Minuten über `dauer(min, { tage: true })`; Beginn in der Klammer über `zeitKurz(beginn, konv, jetzt)`.
- [x] **Step 4: Grün sehen** — Kommando aus Step 2.
- [x] **Step 5: Commit** — `feat(anzeige): Grundtext „vor dem Einsatzbeginn“ (LLH-2423)`

### Task 3: `ErfassungsFormular` hält den ersten Druck zurück (`vorAbsenden`)

**Files:**
- Modify: `frontend/src/components/Erfassung.tsx` (Props, `abschicken`)
- Test: `frontend/src/components/Erfassung.test.tsx`

**Interfaces:**
- Produces: Prop `vorAbsenden?: (werte: T) => boolean` an `ErfassungsFormular` (und damit
  `ErfassungsModal`). `false` = nicht senden: kein `onErfassen`, kein Leeren, kein `onFertig`,
  Zähler unverändert.

- [x] **Step 1: Tests schreiben** — neuer Block „ErfassungsFormular — Rückfrage vor dem Absenden
  (LLH-2423)“:
  - `vorAbsenden` liefert `false`: Klick auf den Primärknopf ruft `onErfassen` nicht, der Feldwert
    bleibt, `onFertig` bleibt aus; liefert es beim zweiten Klick `true`, wird einmal mit den Werten
    gesendet.
  - bekommt die geprüften Werte (`toHaveBeenCalledWith` mit dem Feldwert).
  - Feldprüfung zuerst: bei fehlendem Pflichtfeld wird `vorAbsenden` nicht gerufen.
  - Serie: zurückgehaltenes „Speichern und nächste“, danach Primärknopf mit `true` → `onFertig`
    wird gerufen (kein Serienlauf).
- [x] **Step 2: Rot sehen** — `mise exec -- pnpm -C frontend exec vitest run src/components/Erfassung.test.tsx`
- [x] **Step 3: Umsetzen** — in `abschicken` nach dem Sende-Riegel und vor `setPruefFehler`:
  bei `false` `serienlaufRef` und `nebenaktionRef` zurücksetzen und zurückkehren, ohne den Riegel
  zu setzen. Prop-Kommentar verweist auf `components/ungewoehnlich.tsx`.
- [x] **Step 4: Grün sehen** — Kommando aus Step 2 (ganze Datei).
- [x] **Step 5: Commit** — `feat(erfassung): Rückfrage vor dem Absenden an der Erfassungs-Hülle (LLH-2423)`

### Task 4: Paneel „Maßnahme erfassen“ fragt nach

**Files:**
- Modify: `frontend/src/personen/PatientenkopfPaneele.tsx` (`MassnahmePaneel`)
- Modify: `frontend/src/components/ungewoehnlich.guard.test.ts` (Grund des Eintrags)
- Test: `frontend/src/personen/Patientenkopf.test.tsx`

**Interfaces:**
- Consumes: `vorBeginnGrund` (Aufgabe 2), `vorAbsenden` (Aufgabe 3), `useUngewoehnlich`,
  `trotzdemText`, `UngewoehnlichHinweis`, `ladeEinsatz`, `einsatzKeys.einsatz`.

- [x] **Step 1: Tests schreiben** — Block „Patientenkopf — Maßnahme vor dem Einsatzbeginn
  (LLH-2423)“, MSW `GET /api/incidents/1` mit `begonnen_at` = jetzt − 60 min (auf die Minute):
  - Zeit 20 min vor dem Beginn eingetragen: Hinweis `[data-ungewoehnlich]` mit
    „liegt 20 min vor dem Einsatzbeginn“; erster Klick auf „Erfassen“ sendet nicht, der Knopf heißt
    „Trotzdem erfassen“, der Fokus steht im Feld „Durchgeführt“; zweiter Klick sendet
    `{ art, zeitpunkt_at, client_id }` mit genau dieser Zeit.
  - Zeit 10 min nach dem Beginn: kein Hinweis, erster Klick sendet.
  - nach der ersten Anfrage auf eine andere Zeit vor dem Beginn geändert: Knopf heißt wieder
    „Erfassen“, erster Klick sendet nicht.
  - nach der ersten Anfrage geleert: sendet sofort ohne `zeitpunkt_at`.
  - `GET /api/incidents/1` antwortet 500: kein Hinweis, erster Klick sendet.
- [x] **Step 2: Rot sehen** — `mise exec -- pnpm -C frontend exec vitest run src/personen/Patientenkopf.test.tsx`
- [x] **Step 3: Umsetzen** — Einsatz über `useQuery({ queryKey: einsatzKeys.einsatz(einsatzId),
  queryFn: () => ladeEinsatz(einsatzId) })`; Feldwert über `Form.useWatch('durchgefuehrt', form)`;
  `useUngewoehnlich(wert ?? null, (w) => vorBeginnGrund(w, einsatz?.begonnen_at, konventionen), gleich über valueOf)`;
  `UngewoehnlichHinweis` im `Feld` unter der Eingabe (per `aria-describedby` verbunden, soweit
  `Feld` das trägt); `vorAbsenden` des Formulars ruft `u.vorAbsenden(werte.durchgefuehrt ?? null)`
  und setzt bei `false` den Fokus aufs Feld. Wächtertext: nur noch die Zukunftsgrenze, Verweis
  auf die Rückfrage nach unten.
- [x] **Step 4: Grün sehen** — Kommando aus Step 2, dazu
  `mise exec -- pnpm -C frontend exec vitest run src/components/ungewoehnlich.guard.test.ts src/components/erfassungsVerb.guard.test.ts`
- [x] **Step 5: Commit** — `feat(personen): Maßnahme vor dem Einsatzbeginn fragt einmal nach (LLH-2423)`

### Task 5: Regeln und Anwenderdoku

**Files:**
- Modify: `frontend/src/personen/AGENTS.md` (Punkt „Transport, Maßnahme, Verletzung“)
- Modify: `frontend/AGENTS.md` („Drei Sorten Grenze“: `vorAbsenden` am `ErfassungsFormular` als
  dritter Anschluss neben `useUngewoehnlich` und `InlineAngabe`)
- Modify: `docs/anwender/kapitel/betroffene.md` (Schritt 3 von „Eine Maßnahme erfassen“, Absatz
  „Erfassungszeit und Verlauf“)
- Modify: `docs/superpowers/specs/2026-12-04-f5o10p0y-massnahme-vor-einsatzbeginn-design.md`
  (Freigabevermerk, Abweichungen der Umsetzung, falls es welche gibt)

- [x] **Step 1:** `docs/anwender/AGENTS.md` lesen (Kapitelform, Wächter, Mitänderungsregel), dann
  die drei Texte ändern: in der Doku statt „lehnt der Server ab“ die Rückfrage mit „Trotzdem
  erfassen“ und ein Satz zum Weg, den Einsatzbeginn zu berichtigen (Einsatzdaten, „Beginn“); in
  `personen/AGENTS.md` der Satz zur Sorte samt Vermerk, dass das Szenario „Uhrzeit vor dem
  Einsatzbeginn“ der eingefrorenen Spec `personen-massnahmen` überholt ist.
- [x] **Step 2:** Wächter der Doku und Prettier: `./scripts/check-all.sh --nur schnell` (grün).
- [x] **Step 3: Commit** — `docs: Maßnahme vor dem Einsatzbeginn in Regel und Kapitel (LLH-2423)`

### Task 6: Gates, Bilder, PR

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf, grün.
  **Gefahren in drei Bündeln** (`--nur schnell`, `--nur frontend`, `--nur rust`): der eine Aufruf
  passt nicht in Speicher (14,3 GB) und Zeitlimit der Cloud-Sitzung. Grün bis auf den Bau der
  Desktop-Hülle in Schritt 4, dem dort die GTK-Pakete fehlen; Einzelheiten im PR, „Geprüft“.
- [x] **Step 2:** Bilder des Paneels (ohne Hinweis, mit Hinweis, nach dem ersten Druck) per
  Wegwerf-Spec `frontend/e2e/doku-bilder/zz-f5o10p0y.bilder.ts` (nicht committen), Ablage für den
  PR unter `pr-bilder/f5o10p0y/` in eigenem Commit, danach wieder entfernt.
- [x] **Step 3:** Review nach Ermessen entscheiden und im PR unter „Geprüft“ vermerken.
- [x] **Step 4:** Push, PR gegen `alpha` nach Vorlage, Zunder auf `review` mit `pr_url`,
  `release_task`.
