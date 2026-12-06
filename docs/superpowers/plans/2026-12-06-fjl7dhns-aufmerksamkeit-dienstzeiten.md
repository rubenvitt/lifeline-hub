# Sicht „Aufmerksamkeit“ mit Dienstzeiten — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Einheiten mit „zu lang“ oder „Ruhe zu kurz“ erscheinen in der Sicht „Aufmerksamkeit“ der Kräfteübersicht, genau die, die die Alarmzeile zählt, mit Hinweis und Ausweg „Ablösung planen“.

**Architecture:** Eine reine Funktion in `kraefte/zeitachse.ts` rechnet die Einstufung je Einheit. `useWasBrennt` bildet daraus die Alarmzeilen-Quelle, die Kräfteübersicht daraus „Im Einsatz“ und die Hinweise. Der Ausweg im Seitenblick springt auf die laufende Schicht der Einheit.

**Tech Stack:** React, TanStack Query, Vitest, Testing Library (Frontend, `frontend/`).

**Spec:** `docs/superpowers/specs/2026-12-06-fjl7dhns-aufmerksamkeit-dienstzeiten-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/fjl7dhnsytzpr7vqa18t1l3m

## Global Constraints

- Neue Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“).
- Dauern im Hinweistext über `dauer` aus `anzeige/dauer` (wie `einstufungText`): ergibt „13 h 20 min“; das Design-Doc schrieb beispielhaft „13:20 h“, maßgeblich ist laut Entscheidung „Dauer wie einstufungText“.
- Rolle der Dienst-Hinweise `achtung`, `mittelKey` `null`.
- `toenungsGruende`, Überblick und Druck bleiben unverändert.
- Laufende Schichten nur mit Freigabe des Moduls `abloesung`, Key `einsatzKeys.abloesungListe(einsatzId, 'laufend')`.
- Tests laufen mit `mise exec -- pnpm -C frontend exec vitest run <pfad>` aus der Repo-Wurzel.

## Review Focus

- Untereinheit erbt die Schicht des Vorfahren: Ausweg führt auf dessen Schicht (`erbende_einheiten`), nicht auf „Ohne Schicht“ — Test in Task 4.
- Aufgelöste Einheit mit offener Periode: weder Alarmzeile noch Sicht nennen sie — Test in Task 1.
- Grenzwerte laden noch: Sicht blitzt nicht grau auf (Grund erst bei `gesperrt`/`fehler`) — Test in Task 3.
- Einheit mit Ausfall **und** „zu lang“: zwei Hinweise, Ausfall zuerst; Sichtzahl zählt die Einheit einmal — Test in Task 2.
- Träger-Filter aktiv: Sicht zeigt nur Treffer im gefilterten Raster (unverändert über `rasterBasis`) — keine neue Logik, kein Test.

---

### Task 1: Einstufung je Einheit, eine Funktion für Alarmzeile und Seite

**Files:**
- Modify: `frontend/src/kraefte/zeitachse.ts`, `frontend/src/lage/wasBrennt.ts`, `frontend/src/lage/useWasBrennt.ts`
- Test: `frontend/src/kraefte/zeitachse.test.ts`, `frontend/src/lage/wasBrennt.test.ts`

**Interfaces:**
- Produces: `buildEinstufungen(einheiten: readonly { id: number; aufgeloest_at?: string | null }[], perioden: readonly EinheitPerioden[], grenzwerte: SchichtplanGrenzwerte, jetztMs: number): Map<number, Einstufung>` in `kraefte/zeitachse.ts` (aufgelöste aus, nur Einheiten mit Einstufung in der Map).
- Produces: `buildDienstQuelle(einheiten: readonly Einheit[], einstufungen: ReadonlyMap<number, Einstufung>): { zuLang: Benannt[]; ruheZuKurz: Benannt[] }` in `lage/wasBrennt.ts` (Folge `sortier`, dann `id`, wie bisher).

- [ ] **Step 1: Failing tests** — `zeitachse.test.ts`: „buildEinstufungen: aufgelöste Einheit fehlt, Untereinheit mit eigener offener Periode zählt, Einheit ohne Einstufung fehlt“ (VORGABE 12 h/8 h, Einheit 1 offen seit 06:10 um 18:30 → `zu_lang`; Einheit 2 gleich, aber `aufgeloest_at` gesetzt → fehlt; Einheit 3 offen seit 17:00 → fehlt). `wasBrennt.test.ts`: „buildDienstQuelle ordnet nach sortier und trennt zu lang / Ruhe zu kurz“.
- [ ] **Step 2:** Tests laufen rot (`… vitest run src/kraefte/zeitachse.test.ts src/lage/wasBrennt.test.ts`).
- [ ] **Step 3:** Beide Funktionen implementieren; `useWasBrennt` ersetzt seine Schleife durch `buildDienstQuelle(einheiten, buildEinstufungen(einheiten, perioden, grenzwerte, jetzt.valueOf()))`.
- [ ] **Step 4:** Tests und `src/lage/useWasBrennt.test.tsx` grün.
- [ ] **Step 5:** Commit `refactor(kraefte): Einstufung je Einheit an einer Stelle (LLH-2501)`.

### Task 2: Hinweise „Dienst zu lang“ und „Ruhe zu kurz“, Gleichlauf mit der Alarmzeile

**Files:**
- Modify: `frontend/src/kraefte/meldebild/hinweise.ts`
- Test: `frontend/src/kraefte/meldebild/hinweise.test.ts`, Create `frontend/src/kraefte/meldebild/dienstGleichlauf.test.ts`

**Interfaces:**
- Consumes: `buildEinstufungen`, `buildDienstQuelle` (Task 1), `Einstufung` aus `kraefte/zeitachse`.
- Produces: `HinweisArt` + `'dienst_zu_lang' | 'ruhe_zu_kurz'`; `hinweiseDerEinheit(z, r, einstufung?: Einstufung | null): Hinweis[]`; `alleHinweise(zeilen, rJe, einstufungen?: ReadonlyMap<number, Einstufung> | null): HinweisEintrag[]` (Einstufung über `z.einheitId`).

- [ ] **Step 1: Failing tests** in `hinweise.test.ts`:
  - `zu_lang` mit `streckeMinuten: 800` → `{ art: 'dienst_zu_lang', rolle: 'achtung', text: 'Dienst zu lang, 13 h 20 min', mittelKey: null }`.
  - `ruhe_zu_kurz` mit `ruheMinuten: 300` → `text: 'Ruhe zu kurz, 5 h'`; mit `ruheMinuten: null` → `'Ruhe zu kurz'`.
  - Reihenfolge bei Ausfall (ktw) + Rückmeldung überfällig + Material + `zu_lang`: Arten `['ausfall_fahrzeug', 'rueckmeldung_ueberfaellig', 'dienst_zu_lang', 'material']`.
  - `alleHinweise` mit Map `{1 → zu_lang}` liefert den Eintrag mit `einheitId: 1`.
- [ ] **Step 2: Gleichlauf-Test** `dienstGleichlauf.test.ts`: drei Einheiten (1 zu lang, 2 Ruhe zu kurz, 3 ohne Befund, dazu 4 aufgelöst mit zu lang), Raster aus `testZeile`-Einheitenzeilen 1–3; `einstufungen = buildEinstufungen(...)`; erwartet: Ids aus `buildDienstQuelle` (zuLang ∪ ruheZuKurz) gleich `sichtTreffer(raster, 'aufmerksamkeit', { hinweise: Map aus alleHinweise(raster, new Map(), einstufungen), ohneAuftrag: null })` = `{1, 2}`; `sichtZahlen(...).aufmerksamkeit` = 2.
- [ ] **Step 3:** Rot sehen, dann `hinweise.ts` erweitern (Texte über `dauer`; Reihenfolge `[...ausfall, ...rueckmeldung, ...dienst, ...material]`).
- [ ] **Step 4:** Alle Tests unter `src/kraefte/meldebild/` grün (auch `AufmerksamkeitPaneel`, `einheitenSpalten`, `AbschnittSicht`).
- [ ] **Step 5:** Commit `feat(kraefte): Sicht Aufmerksamkeit kennt Dienst zu lang und Ruhe zu kurz (LLH-2501)`.

### Task 3: Kräfteübersicht reicht die Einstufung durch, Sicht gesperrt ohne Dienstzeiten

**Files:**
- Modify: `frontend/src/pages/KraefteuebersichtPage.tsx`
- Test: `frontend/src/pages/KraefteuebersichtPage.test.tsx`

**Interfaces:**
- Consumes: `buildEinstufungen` (Task 1), `hinweiseDerEinheit`/`alleHinweise` mit Einstufung (Task 2).

- [ ] **Step 1: Failing tests:**
  - „Sicht Aufmerksamkeit zeigt eine Einheit, deren einziger Befund Dienst zu lang ist“: Perioden mit offener Periode > 12 h, Grenzwerte Vorgabe; Aufruf mit `?sicht=aufmerksamkeit`; Zeile der Einheit sichtbar, `[data-lfh="einheit-hinweis"]` „Dienst zu lang, …“.
  - „Sicht gesperrt mit Grund, wenn die Dienstzeiten scheitern“: Perioden-Abruf 500 → Segment „Aufmerksamkeit“ gesperrt, Grund „Dienstzeiten nicht abrufbar“.
  - „kein Grau-Aufblitzen, solange die Grenzwerte laden“: Grenzwerte hängen → Segment nicht gesperrt.
- [ ] **Step 2:** Rot sehen.
- [ ] **Step 3:** `einstufungen`-Memo (Einheiten der Seite, Perioden, Grenzwerte, `jetztMs`; `null`, solange etwas fehlt); `imEinsatzJeEinheit` liest `einstufungen?.get(id) ?? null`; `hinweiseJeEinheit`/`alleHinweise` bekommen die Map; `dienstZustand = schlechtesterZustand(periodenZustand, grenzwerteZustand)`; `sichtQuellen.hinweise` `null`, solange Meldungen oder Dienstzeiten nicht `daten`; `aufmerksamkeitGrund` = erster nicht-`null` aus Meldungen- und Dienstzeiten-Grund, beide ohne Grund bei `laden`.
- [ ] **Step 4:** Seitentest grün.
- [ ] **Step 5:** Commit `feat(kraefte): Kräfteübersicht zeigt Dienstzeiten in der Sicht Aufmerksamkeit (LLH-2501)`.

### Task 4: Ausweg „Ablösung planen“ im Seitenblick

**Files:**
- Create: `frontend/src/kraefte/meldebild/abloesungAusweg.ts` (+ `.test.ts`)
- Modify: `frontend/src/kraefte/meldebild/EinheitSeitenblick.tsx`, `frontend/src/pages/KraefteuebersichtPage.tsx`
- Test: `frontend/src/kraefte/meldebild/EinheitSeitenblick.test.tsx`

**Interfaces:**
- Produces: `type AbloesungPlanen = { ziel: string } | { gesperrt: string } | { wartet: true }`; `abloesungZiel(einsatzId: number, einheitId: number, laufend: readonly Abloesung[]): string` (Schicht mit `einheit_id` oder in `erbende_einheiten` → `abloesungPfad(einsatzId, { schicht })`, sonst `abloesungPfad(einsatzId, { ansicht: 'ohne-schicht' })`); Seitenblick-Prop `abloesungPlanen?: AbloesungPlanen | null`.

- [ ] **Step 1: Failing tests:** `abloesungAusweg.test.ts`: eigene Schicht → `?schicht=5`; Erbe → Schicht des Vorfahren; keine → `?ansicht=ohne-schicht`. Seitenblick: Dienst-Hinweis trägt Knopf „Ablösung planen“ (`data-lfh="abloesung-planen"`), Klick navigiert zum Ziel; `{ gesperrt: 'Ablösung nicht freigegeben' }` → Knopf gesperrt mit Grund; ohne Dienst-Hinweis kein Knopf.
- [ ] **Step 2:** Rot sehen.
- [ ] **Step 3:** Funktion schreiben; Seitenblick rendert für `dienst_zu_lang`/`ruhe_zu_kurz` einen `AuswegKnopf` (`onClick: navigate(ziel)`, `gesperrt`, `wartet`); Seite lädt laufende Schichten mit `enabled: !istSprungGesperrt('abloesung', freigaben)` und reicht für die Blick-Einheit `{ ziel }`, `{ wartet: true }` (laden), `{ gesperrt: 'Ablösungen nicht abrufbar' }` (Fehler) oder `{ gesperrt: <Kurzgrund der Sperre> }`.
- [ ] **Step 4:** Tests grün.
- [ ] **Step 5:** Commit `feat(kraefte): Dienst-Hinweis führt zur Ablösung der Einheit (LLH-2501)`.

### Task 5: Regeltext, Gates, Bilder

**Files:**
- Modify: `frontend/src/kraefte/AGENTS.md` (Absatz „Einstufung“)

- [ ] **Step 1:** Absatz „Einstufung“ ergänzen wie im Design-Doc, Abschnitt „Regeltext“.
- [ ] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] **Step 3:** Bilder: Sicht „Aufmerksamkeit“ mit Dienst-Hinweis, Seitenblick mit „Ablösung planen“.
- [ ] **Step 4:** Commit `docs(kraefte): Einstufung erscheint als Hinweis der Sicht Aufmerksamkeit (LLH-2501)`.
