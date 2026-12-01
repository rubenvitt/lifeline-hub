# „Braucht Aufmerksamkeit“ hält mit der Liste — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Solange die Einheitenliste der Kräfteübersicht ihren Zufluss hält, ändert das Paneel „Braucht Aufmerksamkeit“ seine Höhe nicht.

**Architecture:** Die `Datensicht` meldet den Wechsel ihres Haltezustands (`onGehaltenAenderung`). Die Seite reicht ihn als `halten` an `AufmerksamkeitPaneel`; das Paneel merkt sich beim Halten seine Plätze und zeigt sie über eine reine Funktion (`aufmerksamkeitPlaetze.ts`): Inhalt frisch, Erledigtes als leere Zeile, Neues als Zahl im Kopf.

**Tech Stack:** React 19, antd, Vitest + Testing Library, Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-12-01-wnleoszo-aufmerksamkeit-haelt-mit-liste-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/wnleoszoxjhq131vula2tleo

## Global Constraints

- Gehalten = Schleuse `gefroren` (der Auftrag `neu` nach einer Benutzeraktion meldet kurz `false`, Ruling in Task 5); gemeldet wird nur der Wechsel, aus einem Layout-Effekt; Aushängen meldet `false`, wenn zuletzt `true`.
- Gemerkt werden die gezeigten Plätze, höchstens `AUFMERKSAMKEIT_SICHTBAR` (6).
- Kopf: echte Gesamtzahl, bei wartenden Einträgen dahinter „ · n neu“ (z. B. „4 · 1 neu“).
- Leere Zeile: `aria-hidden`, kein Knopf, kein Text, dieselbe Mindesthöhe und Unterkante wie ein Eintrag.
- Sicht „Abschnitte“: `halten` immer `false`.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“); Prosa deutsch.
- Node/pnpm nur über `mise exec -- …`.

## Review Focus

1. Halten beginnt bei schon gebündeltem Paneel (8 Einträge): die zwei verborgenen gelten nicht als „neu“ → Test in Task 2.
2. Ein gemerkter Eintrag verschwindet und kommt während des Haltens zurück: er steht wieder auf seinem Platz, nicht als „neu“ → Test in Task 2.
3. Wechsel auf „Abschnitte“, während die Liste hält: die Liste hängt aus, das Paneel muss freigeben → Aushängen-Test in Task 1.
4. Ein neuer Datenstand, während gehalten wird, meldet nicht erneut `true` → Test in Task 1.
5. Paneel war beim Halten leer, dann kommt ein Eintrag: es bleibt weg, bis zur Freigabe → Test in Task 3.

---

### Task 1: `Datensicht` meldet ihren Haltezustand

**Files:**
- Modify: `frontend/src/components/Datensicht.tsx` (Prop neben `halten` ~Z. 633, Destrukturierung ~Z. 1169, Effekte nach `useZuflussSchleuse` ~Z. 1594)
- Test: `frontend/src/components/Datensicht.test.tsx` (im `describe('Datensicht · Zeiger schließt die Schleuse (LFH-1020)')`)

**Interfaces:**
- Produces: Prop `onGehaltenAenderung?: (gehalten: boolean) => void` an `DatensichtProps`.

- [x] **Step 1: Failing tests** — `sicht(daten, onGehalten?)` erweitern:
  - „meldet das Halten einmal und das Loslassen“: `pointerMove` mouse → `toHaveBeenCalledWith(true)` genau einmal; `rerender` mit neuer Zeile → weiterhin 1 Aufruf; `pointerLeave` → letzter Aufruf `false`, insgesamt 2.
  - „Aushängen beim Halten meldet false“: `pointerMove`, `unmount()` → letzter Aufruf `false`.
  - „ohne Halten meldet nichts“: nur `rerender` mit neuen Daten → nicht aufgerufen.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/components/Datensicht.test.tsx -t "Zeiger schließt"` → FAIL.
- [x] **Step 3:** Implementieren: `gehalten = schleuse.art !== 'offen'`; Callback per Ref (stets aktuell); Ref `gemeldet` (Start `false`); Layout-Effekt über `gehalten` meldet nur bei Abweichung; Layout-Effekt mit Aufräumen meldet `false`, wenn `gemeldet.current`. Doc-Kommentar an der Prop mit Verweis auf LLH-2246 und `frontend/AGENTS.md`, „Zufluss der `Datensicht`“.
- [x] **Step 4:** Gleicher Lauf → PASS; danach ganze Datei grün.
- [x] **Step 5:** Commit `feat(datensicht): Haltezustand melden (LLH-2246)`.

### Task 2: Reine Platzfunktion

**Files:**
- Create: `frontend/src/kraefte/meldebild/aufmerksamkeitPlaetze.ts`
- Test: `frontend/src/kraefte/meldebild/aufmerksamkeitPlaetze.test.ts`

**Interfaces:**
- Consumes: `HinweisEintrag` (`./hinweise`), `AUFMERKSAMKEIT_SICHTBAR` (nach hierher verschieben und aus `AufmerksamkeitPaneel.tsx` re-exportieren, damit kein Zyklus entsteht).
- Produces:
  - `hinweisSchluessel(h: HinweisEintrag): string` = `` `${h.einheitKey}-${h.art}-${h.mittelKey ?? ''}` `` (derselbe Schlüssel wie heute als `key` im Paneel)
  - `interface Halt { plaetze: readonly string[]; bekannt: ReadonlySet<string> }`
  - `merkeHalt(eintraege: readonly HinweisEintrag[]): Halt` — `plaetze` = Schlüssel der ersten 6, `bekannt` = alle Schlüssel
  - `type Platz = { art: 'eintrag'; eintrag: HinweisEintrag } | { art: 'frei'; schluessel: string }`
  - `plaetzeImHalten(halt: Halt, frisch: readonly HinweisEintrag[]): { plaetze: Platz[]; neu: number }`

- [x] **Step 1: Failing tests** (Fabrik `eintrag(id, teil)` wie in `AufmerksamkeitPaneel.test.tsx`):
  - „Inhalt frisch auf dem gemerkten Platz“: Halt aus `[e1, e2]`, frisch `[e2', e1]` mit geändertem Text bei e2 → Plätze in Folge e1, e2 mit neuem Text; `neu` 0.
  - „Erledigtes lässt seinen Platz frei“: Halt `[e1, e2, e3]`, frisch `[e1, e3]` → `['eintrag','frei','eintrag']`, frei trägt `hinweisSchluessel(e2)`.
  - „Neues wartet und wird gezählt“: Halt `[e1]`, frisch `[e1, e4, e5]` → ein Platz, `neu` 2.
  - „verborgene Einträge beim Halten zählen nicht als neu“: Halt aus 8 Einträgen → 6 Plätze, frisch dieselben 8 → `neu` 0.
  - „zurückgekehrter Eintrag steht wieder auf seinem Platz“: Halt `[e1, e2]`, frisch `[e1, e2]` nach zwischenzeitlichem Fehlen → zwei `eintrag`, `neu` 0.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/kraefte/meldebild/aufmerksamkeitPlaetze.test.ts` → FAIL.
- [x] **Step 3:** Implementieren (Map Schlüssel → frischer Eintrag).
- [x] **Step 4:** Gleicher Lauf → PASS.
- [x] **Step 5:** Commit `feat(kraefte): Plätze des gehaltenen Aufmerksamkeitspaneels (LLH-2246)`.

### Task 3: `AufmerksamkeitPaneel` hält

**Files:**
- Modify: `frontend/src/kraefte/meldebild/AufmerksamkeitPaneel.tsx`
- Test: `frontend/src/kraefte/meldebild/AufmerksamkeitPaneel.test.tsx`

**Interfaces:**
- Consumes: Task 2.
- Produces: Prop `halten?: boolean` (Vorgabe `false`).

- [x] **Step 1: Failing tests** (neues `describe('… im Halten (LLH-2246)')`, `rerender` mit neuen `eintraege`):
  - „ein neuer Eintrag wartet, der Kopf zählt ihn“: `halten` mit `[e1, e2]`, dann `[e1, e2, e3]` → 2 `aufmerksamkeit-eintrag`, Kopf enthält „3 · 1 neu“.
  - „Erledigtes hinterlässt eine leere Zeile“: `halten` mit `[e1, e2]`, dann `[e2]` → 1 Eintrag (Einheit 2) und 1 `[data-lfh="aufmerksamkeit-frei"]` mit `aria-hidden="true"` und leerem `textContent` (nur Leerraum).
  - „alles erledigt: das Paneel bleibt stehen“: `halten` mit `[e1]`, dann `[]` → Paneel da, eine leere Zeile.
  - „war beim Halten nichts da, bleibt es weg“: `halten` mit `[]`, dann `[e1]` → kein Paneel.
  - „Freigabe zeigt den frischen Stand“: aus dem ersten Fall `halten={false}` → 3 Einträge, Kopf „3“ ohne „neu“.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/kraefte/meldebild/AufmerksamkeitPaneel.test.tsx` → FAIL.
- [x] **Step 3:** Implementieren: Zustand `halt: Halt | null`, beim Wechsel von `halten` im Render angepasst (React-Muster „Zustand bei Prop-Wechsel anpassen“; meldet der Linter es, Layout-Effekt). Leer, wenn `halt ? halt.plaetze.length === 0 : eintraege.length === 0`. Zeilenform (Mindesthöhe, Innenabstand, Unterkante) in eine Stilfunktion ziehen, die Eintrag und leere Zeile teilen. Meta: `${eintraege.length}` plus `` ` · ${neu} neu` `` bei `neu > 0`. „alle n zeigen“ unverändert nach der frischen Zahl. Doc-Kommentar um das Halten ergänzen.
- [x] **Step 4:** Gleicher Lauf → PASS (alte Fälle inklusive).
- [x] **Step 5:** Commit `feat(kraefte): Aufmerksamkeitspaneel hält mit der Liste (LLH-2246)`.

### Task 4: Seite verdrahtet

**Files:**
- Modify: `frontend/src/pages/KraefteuebersichtPage.tsx` (Paneel ~Z. 1043, `Datensicht` ~Z. 1167)
- Test: `frontend/src/pages/KraefteuebersichtPage.test.tsx` (im `describe('… Braucht Aufmerksamkeit (LLH-2241 D3)')`)

- [x] **Step 1: Failing test** „hält die Liste, wartet ein neuer Ausfall im Paneel (LLH-2246)“: `mitEinheit()`, eigener `neuerQueryClient()` an `renderMitProviders`; warten auf `[['1. ZugKeine Rückmeldung','alarm']]`; `fireEvent.pointerMove(region 'Kräfteübersicht', mouse)`; Fahrzeug F1 auf `status_id: 106, status_kategorie: 'nicht_verfuegbar'` mocken und `client.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(1) })`; warten, bis der Kopf „2 · 1 neu“ zeigt; Einträge weiterhin nur „Keine Rückmeldung“; `pointerLeave` → beide Einträge.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/pages/KraefteuebersichtPage.test.tsx -t "Braucht Aufmerksamkeit"` → FAIL.
- [x] **Step 3:** `useState(false)` für den Haltezustand, `onGehaltenAenderung` an die `Datensicht`, `halten={darstellung === 'liste' && listeGehalten}` an das Paneel.
- [x] **Step 4:** Gleicher Lauf → PASS, dann die ganze Datei.
- [x] **Step 5:** Commit `feat(kraefte): Kräfteübersicht hält das Paneel mit der Liste (LLH-2246)`.

### Task 5: Regel, Anwenderdoku, e2e

**Files:**
- Modify: `frontend/AGENTS.md` (Absatz „Zufluss der `Datensicht`“), `docs/anwender/kapitel/meldebild.md` (Schritt 3), `frontend/e2e/meldebild-sammelbanner.spec.ts`

- [x] **Step 1:** Regel, ein Satz am Ende des Zufluss-Absatzes: Wächst über einer `Datensicht` eine Fläche mit dem Live-Strom, hält sie mit ihr über `onGehaltenAenderung` (LLH-2246): Erledigtes lässt seinen Platz frei, Neues wartet mit Zahl im Kopf. `docs/anwender/AGENTS.md` vorher lesen.
- [x] **Step 2:** `meldebild.md`, Schritt 3: Satz, dass ein neuer Eintrag wartet, solange der Mauszeiger auf der Liste steht, der Kopf ihn als „1 neu“ zählt und ein erledigter Eintrag seinen Platz frei lässt.
- [x] **Step 3:** e2e: Route auf 403 für `check-ins` entfernen, Kopfkommentar anpassen. Vor dem Zufluss Zahl der `aufmerksamkeit-eintrag` merken; danach: gleiche Zahl, Paneel enthält „1 neu“, CLS ≤ 0,001 und Kopf ruht (bestehende Prüfungen). Nach dem Bannerklick die Maus aus der Liste (`page.mouse.move(5, 5)`) → Paneel ohne „neu“, eine Zeile mehr.
- [x] **Step 4:** Lauf, sofern die Umgebung Backend und Browser trägt: `cargo build` im Wurzelverzeichnis, dann in `frontend/` `mise exec -- pnpm exec playwright test e2e/meldebild-sammelbanner.spec.ts --trace off`. Sonst im PR benennen.
- [x] **Step 5:** `mise exec -- pnpm -C frontend exec prettier --check AGENTS.md e2e/meldebild-sammelbanner.spec.ts` → grün; Commit `docs(kraefte): Paneel hält mit der Liste — Regel, Kapitel, e2e (LLH-2246)`.

### Task 6: Gates

- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` → grün; Ergebnis für „Geprüft“ im PR notieren.
