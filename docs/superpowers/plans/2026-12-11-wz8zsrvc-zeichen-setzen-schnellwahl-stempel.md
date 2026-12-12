# Zeichen setzen 1: Wortkatalog, Schnellwahl und Stempel – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/wz8zsrvcp2idqu33jestgj1a (LLH-2575)

**Goal:** Ein RTW ist an der Lagekarte beim ersten Mal in 4 Griffen gesetzt (Zeichen · „rtw“ · Enter ·
Karte), danach in 3, fünf hintereinander in 8.

**Architecture:** Reines Frontend. Ein fester Wortkatalog im Hub (`zeichen/wortkatalog.ts`) bildet
Wörter auf Zeichenbeschreibungen (`AnySpec`, gebaut über `fachobjektZeichen`/`funktionsZeichen`) ab.
Die Schnellwahl (`pages/lagekarte/Schnellwahl.tsx`) steht wie das Werkzeugmenü als oberstes Kind im
`KartenFuss` neben der Knopfspalte und startet den bestehenden Zeichen-Modus
(`useKartenInteraktion`, `art: 'zeichen'`), der zum Stempel wird: immer Serie, Esc beendet,
Quittung mit „Rückgängig“, Zeichen halbdurchsichtig als Zeiger. Keine Server- oder API-Änderung.

**Tech Stack:** React 19, antd, maplibre, @einsatzzeichen 7, vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md` (Abschnitte
„Wortkatalog“, „Schnellwahl“, „Stempel“; Tür B, Auswahl, Baukasten und Org-Begriffe sind LLH-2576…2579).

## Global Constraints

- Kartenknopf „Zeichen“ neben „Zeichnen“, Wort unter dem Symbol (LLH-1751), Taste Z.
- Schnellwahl: Kopf „Zeichen setzen“, Suchfeld, ohne Begriff „Zuletzt“ (bis 4) und „Angeheftet“
  (bis 4, bis LLH-2577 leer und dann nicht gezeigt), mit Begriff Trefferliste (Zeichen, Name, Kürzel,
  Beschreibung), erster Treffer vorgewählt; Pfeile wählen, Enter nimmt, Ziffern 1–8 nehmen eine
  Kachel, Esc schließt; Fuß „Eigenes Zeichen zusammensetzen …“ öffnet bis LLH-2578 den heutigen
  `ZeichenWahlDialog`.
- Fokus ins Suchfeld nur bei Maus/Tastatur, am Touchschirm nicht (Muster `ZeichenWahlDialog`).
- Suche: Kürzel, Name, Suchwörter, Beschreibung; Teilwort, Groß/klein egal, Umlaute wie
  Grundbuchstaben (ä→a, ö→o, ü→u, ß→ss); Kürzel-Treffer zuerst.
- Ein Katalogeintrag, der nicht zeichnet, fällt aus der Liste; Wächtertest über den ganzen Katalog.
- Erster Katalogumfang: RTW, KTW, NEF, RTH, SEG, UHS, LF, Löschzug, ELW, EL, BR, Brand, Gefahr,
  Betreuungsstelle, Bergungsgruppe THW, Rettungsboot, Person, Einsatzabschnitt.
- Stempel: Modus-Band „Stempel · <Name>“, „n gesetzt“, „Fertig“; Esc einstufig; jedes Setzen
  quittiert „<Kürzel> gesetzt“ mit „Rückgängig“ (löscht das zuletzt gesetzte); gesetzt ohne
  Bezeichnung, die Karte beschriftet mit dem Kürzel, bis eine Bezeichnung vergeben ist.
- Der Eintrag „Taktisches Zeichen“ im Werkzeugmenü entfällt.
- Kapitel `lagekarte` und Bild `taktisches-zeichen` ziehen mit; `pages/lagekarte/AGENTS.md`
  (Werkzeugmenü, Kartenknöpfe) wird angepasst.

## Review Focus

- Z beim Schreiben (Suchfeld der Objektliste, ETB-Feld, offener Dialog) öffnet nichts → Test in Task 4.
- Doppeltipp während des POST legt kein Duplikat an (bestehender `isPending`-Riegel bleibt) → Test in
  Task 3 bleibt grün.
- „Rückgängig“ nach Einsatzwechsel löscht nichts im neuen Einsatz: Einsatz reist mit der Mutation →
  Test in Task 3.
- Suche ohne Treffer: Hinweis „Kein Zeichen zu „…““ und Enter tut nichts → Test in Task 2.
- Altes Zeichen ohne Katalogtreffer und ohne Bezeichnung behält „(freies Zeichen)“-Verhalten
  (kein Label) → Test in Task 1.

---

### Task 1: Wortkatalog und Kürzel als Kartenbeschriftung

**Files:**
- Create: `frontend/src/zeichen/wortkatalog.ts`, `frontend/src/zeichen/wortkatalog.test.ts`
- Modify: `frontend/src/pages/lagekarte/marker.ts` (`buildFreieZeichenMarker`), `marker.test.ts`

**Interfaces:**
- Produces:
  - `interface KatalogEintrag { id: string; kuerzel: string; name: string; suchwoerter: readonly string[]; beschreibung: string; zeichenSpec: string }` (`zeichenSpec` = kanonische Serialisierung)
  - `wortkatalog(): readonly KatalogEintrag[]` — nur zeichnende Einträge, gecacht
  - `sucheZeichen(begriff: string): KatalogEintrag[]` — Rangfolge: Kürzel gleich > Kürzel beginnt >
    Name beginnt > Teilwort in Name/Suchwort/Beschreibung; innerhalb eines Rangs Katalogfolge
  - `katalogEintragZu(zeichenSpec: string | null | undefined): KatalogEintrag | null` (über kanonische Form)

- [x] **Step 1: Tests** — `jeder Katalogeintrag zeichnet` (Rohliste `KATALOG_ROH` gleich lang wie
  `wortkatalog()`, jede `zeichenSpec` geht durch `freiesZeichen({ zeichen_spec })` ohne
  `vereinfacht`); `„rtw“ findet RTW zuerst`; `„el“ nennt EL vor ELW` (Kürzel gleich vor beginnt);
  `„lösch“ und „losch“ finden LF und Löschzug`; `„sanit“ findet über die Beschreibung`;
  `katalogEintragZu` findet RTW aus einer nicht kanonisch geschriebenen Spec. In `marker.test.ts`:
  freies Zeichen ohne Label mit RTW-Spec → `label: 'RTW'`; mit Label → Label; ohne Katalogtreffer →
  `FREIES_ZEICHEN_ERSATZLABEL`.
- [x] **Step 2:** Tests laufen rot (`mise exec -- pnpm exec vitest run src/zeichen/wortkatalog.test.ts src/pages/lagekarte/marker.test.ts`).
- [x] **Step 3:** Umsetzen. Einträge bauen ihr Zeichen über `fachobjektZeichen(tz)` (Fahrzeuge,
  Formationen, Stelle, Person, Abschnitt, Gefahr), `funktionsZeichen` (EL),
  `bereitstellungsraumZeichen` (BR) und eine freistehende `AnySpec` (Brand = Ereignis mit
  entwickeltem Brand); ein Eintrag, dessen Bau `null` liefert oder wirft, fällt weg.
  `buildFreieZeichenMarker`: `label: z.label ?? katalogEintragZu(z.zeichen_spec)?.kuerzel ?? FREIES_ZEICHEN_ERSATZLABEL`.
- [x] **Step 4:** Tests grün.
- [x] **Step 5:** Commit `feat(lagekarte): Wortkatalog der taktischen Zeichen (LLH-2575)`.

### Task 2: Schnellwahl

**Files:**
- Create: `frontend/src/pages/lagekarte/Schnellwahl.tsx`, `Schnellwahl.test.tsx`
- Modify: `frontend/src/pages/lagekarte/zeichnenEsc.ts` (`OFFENE_OVERLAYS` kennt `[data-lfh="schnellwahl"]`)

**Interfaces:**
- Consumes: Task 1; `leseZuletztVerwendet`/`abonniereZuletztVerwendet`; `KACHEL_BILD`,
  `ZeichenAufPlatte`, `kachelStil`, `kachelFarben` aus `FreiesZeichenPicker.tsx`
- Produces: `export const SCHNELLWAHL_KENNUNG = 'schnellwahl'`;
  `Schnellwahl(props: { id: string; quelle: 'maus' | 'touch'; onWahl: (spec: FreiesZeichenUpdate) => void; onEigenes: () => void; onSchliessen: () => void; knopf: () => HTMLElement | null })`;
  `ZULETZT_KACHELN = 4`. Name eines Stempels: `stempelName(spec: string): { kuerzel: string; name: string }`
  (Katalog, sonst `zeichenName(leseEntwurf(spec))` für beide).

- [x] **Step 1: Tests** — Kopf „Zeichen setzen“; ohne Begriff „Zuletzt“ mit höchstens 4 Kacheln
  (6 im Speicher), keine Gruppe „Angeheftet“; „rtw“ tippen + Enter → `onWahl({ zeichen_spec: <RTW> })`;
  Pfeil runter + Enter nimmt den zweiten Treffer; Taste „2“ ohne Begriff nimmt die zweite Kachel;
  Esc ruft `onSchliessen`; „xyz“ zeigt „Kein Zeichen zu „xyz““ und Enter ruft nichts;
  „Eigenes Zeichen zusammensetzen …“ ruft `onEigenes`; `quelle: 'touch'` fokussiert das Suchfeld nicht.
- [x] **Step 2:** rot.
- [x] **Step 3:** Umsetzen nach Form und Rahmen von `Werkzeugmenue` (Fläche `role="dialog"`,
  `aria-label="Zeichen setzen"`, Esc-Zuhörer mit `preventDefault`, Außendruck schließt, oberstes Kind
  im Fuß). Trefferliste als `role="listbox"` mit `aria-activedescendant` am Suchfeld; Kacheln tragen
  Zeichen und Kürzel, Name als `aria-label`/Tooltip.
- [x] **Step 4:** grün.
- [x] **Step 5:** Commit `feat(lagekarte): Schnellwahl für taktische Zeichen (LLH-2575)`.

### Task 3: Stempel

**Files:**
- Modify: `pages/lagekarte/useKartenInteraktion.ts` (Zeichen-Modus), `PlatzierSteuerung.tsx`
  (`PlatzierModus` `zeichen`, `modusTitel`, `ModusBedienung`), `ModusBand.tsx`/`Sidebar.tsx`
  (Props `zeichenSerie*` entfallen), `LagekartePage.tsx` (Esc, Zeigerbild), `lagekarte.css`
- Test: `useKartenInteraktion.test.tsx`, `PlatzierSteuerung.test.tsx`, `ModusBand.test.tsx`,
  `Sidebar.test.tsx`, `LagekartePage.test.tsx`

**Interfaces:**
- Consumes: `stempelName` (Task 2), `zeigeRueckgaengig` (`kommunikation/rueckgaengig.tsx`),
  `loescheFreiesZeichen`.
- Produces: `PlatzierModus` `{ art: 'zeichen'; name: string; anzahl: number; onAbbrechen; onFertig }`;
  `modusTitel` → `Stempel · <Name>`; Hook-Option `rueckgaengig: (text: string, aufRueckgaengig: () => void) => void`.

- [x] **Step 1: Tests** — Band zeigt „Stempel · Rettungswagen“, „2 gesetzt“ und „Fertig“ (kein
  Schalter „Weitere platzieren“ mehr); zwei Karten-Tipps legen zwei Zeichen an und der Modus bleibt;
  POST ohne `label`; Quittung „RTW gesetzt“ mit „Rückgängig“ ruft `DELETE …/free-symbols/<id>` des
  angelegten Zeichens im Einsatz des Anlegens; Esc beendet den Stempel (Seite) und nicht, wenn ein
  Feld den Fokus hat; die Kartenspalte trägt `lfh-karte-stempel` mit `--lfh-stempel-zeiger`.
- [x] **Step 2:** rot.
- [x] **Step 3:** Umsetzen: `zeichenSerie` entfällt (immer Serie), Quittung über die neue Option
  statt `erfolg`, Esc-Zuhörer der Seite wie beim Messen (einstufig, `escGehoertOverlay`, nicht in
  Feldern). Zeiger: `renderSvg` des Zeichens mit `opacity="0.6"`, 40 px, als
  `url("data:…") 20 20, crosshair` in `--lfh-stempel-zeiger`; CSS
  `.lfh-karte-stempel .maplibregl-canvas { cursor: var(--lfh-stempel-zeiger) !important }`.
- [x] **Step 4:** grün.
- [x] **Step 5:** Commit `feat(lagekarte): Stempel setzt Zeichen bis „Fertig“ oder Esc (LLH-2575)`.

### Task 4: Kartenknopf „Zeichen“, Taste Z, Werkzeugmenü ohne Zeichen

**Files:**
- Modify: `KartenUeberlagerung.tsx` (Prop `zeichen?: { offen; steuert; onUmschalten }`, Knopf mit
  Wort „Zeichen“, `aria-keyshortcuts="Z"`, Kennung `ZEICHEN_KNOPF = 'zeichen-knopf'`),
  `Werkzeugmenue.tsx` (Gruppe „Taktisches Zeichen“ und Props `onZeichen`, `onWeitere`,
  `zeichenLaeuft` entfallen), `LagekartePage.tsx` (Zustand `schnellwahl: { quelle } | null`,
  Schnellwahl und Werkzeugmenü schließen einander, Taste Z, Fuß öffnet `ZeichenWahlDialog`)
- Test: `KartenUeberlagerung.test.tsx`, `Werkzeugmenue.test.tsx`, `LagekartePage.test.tsx`

- [x] **Step 1: Tests** — Knopf „Zeichen“ nur mit Schreibrecht; Klick öffnet die Schnellwahl
  (`aria-expanded`), zweiter Klick schließt; Z öffnet sie, Z im Eingabefeld nicht, Z mit Strg nicht;
  das Werkzeugmenü hat keine Gruppe „Taktisches Zeichen“; Wahl in der Schnellwahl startet den
  Stempel; „Eigenes Zeichen zusammensetzen …“ öffnet den Dialog „Taktisches Zeichen“.
- [x] **Step 2:** rot.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** grün; `mise exec -- pnpm exec tsc -b` sauber.
- [x] **Step 5:** Commit `feat(lagekarte): Kartenknopf „Zeichen“ öffnet die Schnellwahl (LLH-2575)`.

### Task 5: e2e, Bild, Kapitel, Regeln

**Files:**
- Modify: `frontend/e2e/leisten-kern.ts`, `lagekarte-touch.spec.ts`, `lagekarte-smoke.spec.ts`,
  `lagekarte-werkzeugmenue.spec.ts`, `gate3-trefflaeche.spec.ts`, `fokus-verdeckung.spec.ts`,
  `e2e/doku-bilder/lagekarte.bilder.ts` (Bild `taktisches-zeichen` = Schnellwahl mit „rtw“),
  `docs/anwender/kapitel/lagekarte.md` („Ein taktisches Zeichen setzen“),
  `frontend/src/pages/lagekarte/AGENTS.md` (Werkzeugmenü, Kartenknöpfe, neue Regel „Schnellwahl und
  Stempel“)

- [ ] **Step 1:** e2e auf den neuen Weg umstellen (Knopf „Zeichen“ statt „Weitere …“), Zählungen im
  Werkzeugmenü ohne Kachel und „Weitere …“.
- [ ] **Step 2:** Betroffene e2e-Specs laufen grün (`mise exec -- pnpm exec playwright test <specs>`).
- [ ] **Step 3:** Kapitel und Bild nachziehen, Bildlauf für `taktisches-zeichen`.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] **Step 5:** Commit `docs(lagekarte): Zeichen setzen über die Schnellwahl (LLH-2575)`.
