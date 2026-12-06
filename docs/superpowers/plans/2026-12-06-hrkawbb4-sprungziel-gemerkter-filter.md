# Sprungziel hinter gemerktem Filter (Personal, Material) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Sprung auf eine Kraft (`?personal=`) oder einen Materialposten (`?material=`) zeigt immer die Zielzeile oder einen Hinweis mit Ausweg; das Muster wird Regel mit Wächter.

**Architecture:** Beide Seiten übernehmen das Muster von `pages/FahrzeugePage.tsx` (LLH-2473): `zielParameter` an `useListenGedaechtnis`, ein `sprungziel`-Zustand, im `anwenden` von `useQueryParamSelektion` gesetzt und an die `Datensicht` gereicht. Bausteine bleiben unverändert. Regel in `frontend/AGENTS.md`, Wächter in `components/DeeplinkHinweis.guard.test.ts`.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, msw.

**Spec:** `docs/superpowers/specs/2026-12-06-hrkawbb4-sprungziel-gemerkter-filter-design.md`

## Global Constraints

- Hinweistext und Knopf kommen aus `Datensicht`: „‹Name› ist vom Filter verborgen“, „‹Name› zeigen“.
- Name im Sprungziel: Personal `name` der Kraft, Material `bezeichnung` des Postens.
- Keine Änderung an `listenGedaechtnis.ts`, `Datensicht.tsx`, `useQueryParamSelektion.ts`.
- Prosa deutsch, Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“.
- Tests laufen in `frontend/` über `mise exec -- pnpm exec vitest run <datei>`.

## Review Focus

- Sprung auf eine entlassene Kraft bzw. einen herausgenommenen Posten: kein `sprungziel` (das `anwenden` kehrt vorher zurück), kein Hinweis — bestehende Tests decken das.
- Sprung auf eine unbekannte Kennung: nur `DeeplinkHinweis`, kein Sprungziel-Hinweis — bestehende Tests.
- Gruppierte Liste (Material nach Ort/Status, Personal nach Einheit): Hinweis und Ausweg wirken trotz Gruppen — Task 1/2, Test 2 läuft auf der gruppierten Liste.
- Gemerkter Stand der Sitzung bleibt nach dem Sprung erhalten — Task 1/2, Test 1.

---

### Task 1: Personalliste

**Files:**
- Modify: `frontend/src/pages/PersonalPage.tsx` (Gedächtnis ~Z. 126, Deeplink ~Z. 195–210, `<Datensicht` ~Z. 740)
- Test: `frontend/src/pages/PersonalPage.test.tsx` (neben den `?personal=`-Tests ~Z. 386)
- Modify: `docs/anwender/kapitel/personal.md` („Filter und Sortierung bleiben stehen“)

**Interfaces:**
- Consumes: `zielParameter?: string` (Option von `useListenGedaechtnis`), Prop `sprungziel?: { schluessel: Key; name: string } | null` der `Datensicht`, `listenGedaechtnisBinden(benutzerId)` aus `components/listenGedaechtnis`.
- Produces: —

- [ ] **Step 1: Tests schreiben** (in `describe('PersonalPage')`; `render` bekommt einen optionalen letzten Parameter `daneben?: ReactNode`, gerendert neben `<Routes>`; Benutzer ist `admin`):
  - `'ein Sprung von außen gewinnt gegen den gemerkten Filter, der Filter bleibt gemerkt (LLH-2502)'`: `listenGedaechtnisBinden(admin.id)`, `sessionStorage.setItem('lfh:liste:personal:7', 'f.status=verfuegbar')`, Route `/einsaetze/7/personal?personal=10` → `[data-row-key="10"]` hat `zeile-hervorgehoben`; `ort.aktuell` wird `/einsaetze/7/personal`; `sessionStorage.getItem('lfh:liste:personal:7')` bleibt `'f.status=verfuegbar'`.
  - `'verbirgt der Filter der offenen Liste die Kraft, nennt ein Hinweis sie und setzt den Filter zurück (LLH-2502)'`: Route `/einsaetze/7/personal?f.status=verfuegbar`, `daneben` = `<Link to="/einsaetze/7/personal?personal=10">Sprung</Link>`; Zeile 10 fehlt; Klick „Sprung“ → `findByText('Thomas Müller ist vom Filter verborgen')` liegt in `[role="status"]`; Klick Knopf „Thomas Müller zeigen“ → Zeile 10 hat `zeile-hervorgehoben`, Hinweistext weg.
- [ ] **Step 2: rot sehen** — `mise exec -- pnpm exec vitest run src/pages/PersonalPage.test.tsx -t LLH-2502`; erwartet: beide FAIL (Zeile 10 fehlt bzw. Hinweis fehlt).
- [ ] **Step 3: umsetzen** — `zielParameter: 'personal'` mit Kommentar wie in `FahrzeugePage.tsx`; `const [sprungziel, setSprungziel] = useState<{ schluessel: number; name: string } | null>(null)` mit Doc-Kommentar; im `anwenden` nach `setHighlightId(pid)` `setSprungziel({ schluessel: pid, name: <name der Kraft> })`; `sprungziel={sprungziel}` an die `Datensicht`.
- [ ] **Step 4: grün sehen** — ganze Datei `src/pages/PersonalPage.test.tsx`; erwartet: PASS.
- [ ] **Step 5: Doku** — in `personal.md` den Absatz aus `fahrzeuge.md` (Z. 354–358) übertragen: Sprung auf eine Person (Lagekarte, Schaden, Kräfteübersicht) öffnet ohne die Einschränkung vom letzten Mal; „‹Name› ist vom Filter verborgen“, „‹Name› zeigen“.
- [ ] **Step 6: Commit** — `fix(personal): Sprung auf eine Kraft gewinnt gegen den gemerkten Filter (LLH-2502)`, Body mit Zunder-Zeile.

### Task 2: Materialliste

**Files:**
- Modify: `frontend/src/pages/MaterialPage.tsx` (Gedächtnis ~Z. 256, Deeplink ~Z. 319–333, `<Datensicht` ~Z. 1163)
- Test: `frontend/src/pages/MaterialPage.test.tsx` (neben den `?material=`-Tests ~Z. 209)
- Modify: `docs/anwender/kapitel/material.md` („Filter und Sortierung bleiben stehen“, ~Z. 392)

**Interfaces:** wie Task 1.

- [ ] **Step 1: Tests schreiben** (`render` bekommt optional `daneben?: ReactNode` als 7. Parameter, gerendert im Element der Route neben dem bestehenden Link; Posten `em` = „Wolldecke“, id 10, Status `einsatzbereit`; Filter `f.status=defekt` schließt ihn aus):
  - `'ein Sprung von außen gewinnt gegen den gemerkten Filter, der Filter bleibt gemerkt (LLH-2502)'`: `listenGedaechtnisBinden(admin.id)`, `sessionStorage.setItem('lfh:liste:material:1', 'f.status=defekt')`, Route `/einsaetze/1/material?material=10` → Zeile 10 `zeile-hervorgehoben`; `ort.aktuell` ohne `material=`; Sitzungswert unverändert.
  - `'verbirgt der Filter der offenen Liste den Posten, nennt ein Hinweis ihn und setzt den Filter zurück (LLH-2502)'`: Route `/einsaetze/1/material?f.status=defekt`, Link `?material=10` „Sprung“ → „Wolldecke ist vom Filter verborgen“ in `[role="status"]`; „Wolldecke zeigen“ → Zeile 10 hervorgehoben, Hinweis weg.
- [ ] **Step 2: rot sehen** — `vitest run src/pages/MaterialPage.test.tsx -t LLH-2502`; erwartet FAIL.
- [ ] **Step 3: umsetzen** — `zielParameter: 'material'`; `sprungziel`-Zustand wie Task 1, gesetzt mit `name: <bezeichnung des Postens>`; an die `Datensicht`.
- [ ] **Step 4: grün sehen** — ganze Datei; PASS.
- [ ] **Step 5: Doku** — Absatz in `material.md` wie Task 1, Sprung aus der Nachforderung, „‹Bezeichnung›“.
- [ ] **Step 6: Commit** — `fix(material): Sprung auf einen Posten gewinnt gegen den gemerkten Filter (LLH-2502)`.

### Task 3: Regel und Wächter

**Files:**
- Modify: `frontend/src/components/DeeplinkHinweis.guard.test.ts`
- Modify: `frontend/AGENTS.md` („Frontend — Deeplink-Muster“, neuer Punkt nach „Ein Objekt, das es nicht (mehr) gibt“)

- [ ] **Step 1: Wächterfall schreiben** — im Kopfkommentar „Was er zählt“ ergänzen (LLH-2502); neuer `describe('Sprungziel-Wächter (LLH-2502)')` über dieselben `quellen`: `listen` = Dateien mit `/\buseListenGedaechtnis\(/` und `/\buseQueryParamSelektion\(/`, ohne `components/listenGedaechtnis.ts` und den Hook.
  - `'findet die Listen (Gegenprobe gegen einen leeren Scan)'`: `listen.length >= 3`.
  - `'jede Liste mit Gedächtnis und Zeilenmarke setzt zielParameter und sprungziel'`: Liste der Pfade ohne `/\bzielParameter:/` oder ohne `/\bsprungziel=\{/` ist `[]`.
- [ ] **Step 2: grün sehen und Mutationsprobe** — Datei laufen lassen: PASS. Dann `zielParameter: 'material'` in `MaterialPage.tsx` vorübergehend auskommentieren → Fall 2 FAIL mit `pages/MaterialPage.tsx`; zurücknehmen, wieder PASS.
- [ ] **Step 3: Regel** — Punkt in `frontend/AGENTS.md`: „**Zeilenmarke und Listen-Gedächtnis** (LLH-2473, LLH-2502): eine Liste mit `useListenGedaechtnis` und einer Zeilenmarke über `useQueryParamSelektion` setzt den Parameter der Marke als `zielParameter` (der Sprung gewinnt gegen den gemerkten Stand der Sitzung) und reicht das Ziel jedes Sprungs als neues Objekt `sprungziel` an die `Datensicht` (verbirgt der Filter der offenen Liste die Zeile, nennt sie das mit Ausweg). Sonst verschwindet das Ziel still hinter einem vergessenen Filter. Wächter `components/DeeplinkHinweis.guard.test.ts`.“ Prettier über die Datei.
- [ ] **Step 4: Commit** — `test(deeplink): Wächter und Regel für Sprungziel hinter gemerktem Filter (LLH-2502)`.

### Task 4: Prüfen und Bilder

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` im Repo-Wurzelverzeichnis; erwartet grün.
- [ ] **Step 2:** Bilder der Änderung (Hinweis über Personal- und Materialliste) per Wegwerf-Spec `frontend/e2e/doku-bilder/zz-hrkawbb4.bilder.ts`, danach löschen.
- [ ] **Step 3:** Plan abgehakt, Push, PR gegen `alpha`.
