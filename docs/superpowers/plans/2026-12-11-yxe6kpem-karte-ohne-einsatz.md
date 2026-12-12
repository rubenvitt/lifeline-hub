# Karte ohne Einsatz (Ansichtskarte) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Seite `/karte` für jedes angemeldete Konto: Grundkarte, Ortssuche mit Suchnadel,
Fachebenen, Messen und Eigenposition, ohne Einsatz.

**Architecture:** Neue schlanke Seite `frontend/src/karte/KartePage.tsx` aus den Bausteinen der
Lagekarte. Wo ein Baustein `einsatzId` verlangt, wird er optional (`useFachebenen`) oder bekommt
statt der ID eine Suchfunktion (`MarkerSuche`). Der Fachebenen-Teil des `Ebenenbaum` wird als
eigener Baustein herausgelöst. Im Backend entfällt die Rechteprüfung an `GET /api/place-search`.

**Tech Stack:** React 19 + antd + react-query + MapLibre (Frontend), Rust/axum (Backend), Vitest,
Playwright, cargo test.

**Spec:** `docs/superpowers/specs/2026-12-11-yxe6kpem-karte-ohne-einsatz-design.md`

## Global Constraints

- Die Seite ruft nie `/api/incidents/…` auf (Anti-Ziel).
- `LagekartePage.tsx`, `useKartenInteraktion.ts` und `useLagekarteDaten.ts` ändern ihr Verhalten nicht.
  Erlaubt sind nur angepasste Aufrufe der geänderten Bausteine.
- Texte: Kopf- und Paletteneintrag „Karte“, Suchfeld-Platzhalter „Ort suchen“, Seitentitel „Karte“.
- Regeln aus `frontend/src/pages/lagekarte/AGENTS.md` gelten auf `/karte` unverändert: gestapelte Bänder, Knopfbreite,
  Klickziel, Kamera mit `BEDIENUNG`/`AUTOMATISCH`, Leistenwahl am Handschirm.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, LFH-1312).
- Node/pnpm nur über `mise exec --`.

## Review Focus

1. **Konto ohne jede Rolle** öffnet `/karte`: Karte und Ortssuche gehen, nichts antwortet 403. Abgedeckt durch Task 1 (Rust) und Task 5 (Vitest mit Benutzer ohne Rollen).
2. **Drohnenlage war in einer früheren Sitzung an** (Sichtbarkeit aus der Vorgabe oder einem Merker): auf `/karte` darf keine Drohnen-Query laufen. Abgedeckt durch Task 3, Test mit `drohne: true` ohne Einsatz.
3. **Adresssuche liefert `ausgelastet` oder `nicht_erreichbar`:** derselbe Zustandstext wie auf der Lagekarte, kein Absturz. Abgedeckt durch Task 2, Test mit der Suchfunktion.
4. **Handschirm 390 px:** die Leiste ist zu, Messen gibt die Karte frei. Abgedeckt durch Task 6 (e2e).
5. **Gekoppeltes Gerät** ruft `/api/place-search`: keine Antwort mit Treffern. Abgedeckt durch Task 1.

---

### Task 1: Ortssuche ohne Einsatz für jedes angemeldete Konto (Backend)

**Files:**
- Modify: `src/routes/ort_suche.rs` (`in_org`, Modulkopf)
- Modify: `tests/ort_suche.rs` (`org_suche_ohne_anlegerecht_ist_403_ohne_geocoder`)
- Modify: `frontend/src/api/ortSuche.ts` (Kommentar an `sucheOrtInOrg`)

**Interfaces:**
- Produces: `GET /api/place-search?q=` → 200 `OrtSucheAntwort` für jedes `CurrentUser`, 401 ohne Sitzung.

- [ ] **Step 1: Test umschreiben.** `org_suche_ohne_anlegerecht_ist_403_ohne_geocoder` wird zu
  `org_suche_fuer_jedes_konto_auch_ohne_rolle`: Konto `helfer` mit Org-Rolle `keine` → Status 200,
  `json["zustand"] == "ok"`, der Stub wurde genau einmal gefragt. Dazu `org_suche_ohne_sitzung_ist_401`
  (ohne Cookie → 401, Stub ungefragt). Dazu ein Fall mit einem gekoppelten Gerät, falls `tests/`
  einen Helfer für eine Gerätesitzung hat (`grep -rn "geraet.*cookie\|geraet_koppeln" tests/`):
  Gerät → nicht 200, Stub ungefragt. Fehlt der Helfer, belegt ein Kommentar im Test, dass
  `CurrentUser` keine Gerätesitzung annimmt (Stelle in `src/auth/session.rs` nennen).
- [ ] **Step 2:** `cargo test --test ort_suche` → der neue 200-Fall scheitert mit 403.
- [ ] **Step 3:** In `in_org` die Prüfung `darf_einsatz_anlegen` entfernen. Modulkopf: „ohne Einsatz,
  jedes angemeldete Konto (LLH-2574): Ortsfeld bei ‚Einsatz anlegen‘ und `/karte`“. Den Kommentar in
  `api/ortSuche.ts` ebenso anpassen.
- [ ] **Step 4:** `cargo test --test ort_suche --test ort_suche_offline` → PASS.
- [ ] **Step 5: Commit** `feat(LLH-2574): Ortssuche ohne Einsatz für jedes angemeldete Konto`

### Task 2: `MarkerSuche` sucht Orte über eine Suchfunktion

**Files:**
- Modify: `frontend/src/pages/lagekarte/MarkerSuche.tsx` (`Ortssuche`, `AdressGruppe`, Platzhalter)
- Modify: `frontend/src/pages/lagekarte/Sidebar.tsx:445` (Aufruf)
- Modify: `frontend/src/api/queryKeys.ts` (Doku-Kommentar zu `orgOrtSuche`: auch `/karte`)
- Test: `frontend/src/pages/lagekarte/MarkerSuche.ortssuche.test.tsx`

**Interfaces:**
- Produces (in `MarkerSuche.tsx`, exportiert):
  ```ts
  export interface Ortssuche {
    queryKey: (begriff: string) => QueryKey;
    suche: (begriff: string) => Promise<OrtSucheAntwort>;
    onOrtWaehlen: (ort: GefundenerOrt) => void;
    vorbelegung?: { text: string; nonce: number } | null;
    onVorbelegungVerbraucht?: (nonce: number) => void;
  }
  ```
  `MarkerSuche` bekommt `platzhalter?: string` (Vorgabe „Kartenobjekte suchen“).
- Sidebar übergibt `queryKey: (b) => einsatzKeys.ortSuche(einsatzId, b)` und
  `suche: (b) => sucheOrt(einsatzId, b)`; das Verhalten der Lagekarte bleibt gleich.

- [ ] **Step 1: Test.** `'sucht die Adresse über die übergebene Suchfunktion'`: `suche` = `vi.fn()`
  mit `{ zustand: 'ok', treffer: [<ein Treffer>] }`; Eingabe „Marktplatz 3“ + Enter →
  `expect(suche).toHaveBeenCalledWith('Marktplatz 3')` und `onOrtWaehlen` einmal gerufen (Direktflug
  bei genau einem Treffer). Dazu `'nennt „ausgelastet“ aus der Suchfunktion'`: Zustand
  `ausgelastet` → derselbe Text wie im bestehenden Test dieses Zustands. Bestehende Tests der Datei
  auf die neue Form der Prop umstellen (statt `einsatzId` die beiden Funktionen).
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/pages/lagekarte/MarkerSuche` → FAIL (Typfehler/Aufruf fehlt).
- [ ] **Step 3:** `Ortssuche` und `AdressGruppe` auf `queryKey`/`suche` umstellen, `platzhalter` durchreichen; Sidebar anpassen.
- [ ] **Step 4:** `mise exec -- pnpm -C frontend vitest run src/pages/lagekarte/ src/pages/LagekartePage.test.tsx` → PASS; `mise exec -- pnpm -C frontend tsc -b` (bzw. das Typecheck-Skript aus `package.json`) → grün.
- [ ] **Step 5: Commit** `refactor(LLH-2574): Ortssuche der Objektsuche über eine Suchfunktion`

### Task 3: `useFachebenen` ohne Einsatz

**Files:**
- Modify: `frontend/src/pages/lagekarte/useFachebenen.ts` (`FachebenenArgs.einsatzId?: number`, Drohnen-Query)
- Test: `frontend/src/pages/lagekarte/useFachebenen.test.tsx`

**Interfaces:**
- Produces: `useFachebenen({ einsatzId?: number, fachebenenSichtbar, setFachebenenSichtbar })`. Ohne
  `einsatzId` ist die Drohnen-Query aus (`enabled: einsatzId != null && fachebenenSichtbar.drohne`),
  ihr Ergebnis ist leer wie bei ausgeschalteter Ebene.

- [ ] **Step 1: Test** `'lädt ohne Einsatz keine Drohnenlage, auch wenn sie sichtbar ist'`:
  `renderHook` ohne `einsatzId`, `drohne: true` → kein Aufruf von `loadDrohneFachebene` (Mock) und
  keine Anfrage an einen Pfad mit `/api/incidents/`.
- [ ] **Step 2:** Test laufen lassen → FAIL.
- [ ] **Step 3:** Umsetzen. Der Query-Key bleibt `globalKeys.fachebeneDrohne(einsatzId)`; ist der
  Typ dort `number`, wird die Query ohne Einsatz mit `enabled: false` und dem Key `…(0)` geführt
  (Kommentar: shortcut, kein Einsatz 0 existiert) oder der Key nimmt `number | null`. Der Builder
  wählt das Kleinere.
- [ ] **Step 4:** `vitest run src/pages/lagekarte/useFachebenen` → PASS.
- [ ] **Step 5: Commit** `feat(LLH-2574): Fachebenen ohne Einsatz laden`

### Task 4: Fachebenen-Abschnitt aus dem `Ebenenbaum` herauslösen

**Files:**
- Create: `frontend/src/pages/lagekarte/FachebenenAbschnitt.tsx`
- Modify: `frontend/src/pages/lagekarte/Ebenenbaum.tsx` (`FachebenenZeile` und die Fachebenen-Gruppen wandern dorthin)
- Test: `frontend/src/pages/lagekarte/FachebenenAbschnitt.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type FachebenenAbschnittProps = Pick<SidebarProps,
    'fachebenenSichtbar' | 'onFachebeneToggle' | 'fachebenenStatus' | 'fachebenenLaedt'
    | 'zoomZuKlein' | 'fachebenenAbgeschaltet' | …nur die Felder, die FachebenenZeile wirklich liest>
    & { suche?: string };
  export default function FachebenenAbschnitt(props: FachebenenAbschnittProps): JSX.Element;
  ```
  Die Drohnen-Zeile (`DrohnenQuelle`) bleibt nur, wenn `drohne` und `einsatzId` gesetzt sind
  (beides optional im Pick).

- [ ] **Step 1: Test** `'schaltet eine Fachebene ohne Einsatz-Props'`: Abschnitt nur mit den Props
  oben rendern, Zeile „Pegel“ (Label aus `FACHEBENEN.pegel.label`) antippen →
  `onFachebeneToggle('pegel', true)`. Die Drohnenlage wird ohne `einsatzId` nicht angeboten.
- [ ] **Step 2:** → FAIL (Datei fehlt).
- [ ] **Step 3:** Herauslösen. Klapp- und Suchzustand bleiben im `Ebenenbaum` und kommen als Props;
  der Abschnitt übernimmt bei eigenständigem Einsatz einen eigenen Klappzustand. Der Builder hält
  das so klein wie möglich, ohne Verhalten des `Ebenenbaum` zu ändern.
- [ ] **Step 4:** `vitest run src/pages/lagekarte/` (auch `Sidebar.test.tsx`, unverändert) → PASS.
- [ ] **Step 5: Commit** `refactor(LLH-2574): Fachebenen-Abschnitt als eigener Baustein`

### Task 5: Seite `/karte`, Kopf- und Paletteneintrag

**Files:**
- Create: `frontend/src/karte/KartePage.tsx`, `frontend/src/karte/KartePage.test.tsx`
- Modify: `frontend/src/App.tsx` (lazy `KartePage`, `<Route path="/karte">` neben `/neuigkeiten`)
- Modify: `frontend/src/routing/deeplinks.ts` (`kartePfad(): string` → `'/karte'`)
- Modify: `frontend/src/components/AppLayout.tsx` (`GlobalLink` „Karte“ für jedes Konto, nach „Planungen“)
- Modify: `frontend/src/command-palette/befehle.ts` (`id: 'nav:karte'`, Label „Karte“, ohne Rechteprüfung)
- Test: `AppLayout`-Test und `befehle`-Test der jeweiligen Datei ergänzen

**Interfaces:**
- Consumes: `Ortssuche` (Task 2), `useFachebenen` ohne Einsatz (Task 3), `FachebenenAbschnitt`
  (Task 4), `sucheOrtInOrg` und `globalKeys.orgOrtSuche` (bestehend).
- Die Seite setzt zusammen: `Kartenflaeche` (`style` aus `useBasemap`, `fachebenen`, `messen`,
  `eigenposition`, `suchnadel`, `onBboxAenderung`, `onZoomAenderung`, `onFachebeneKlick`),
  `KartenUeberlagerung` (ohne `livebild` und ohne `zeichenwerkzeuge`; `grundlage` = `GrundlageLeiste`),
  `KartenFuss` mit `MessSteuerung` und `SuchnadelBand`, eine Leiste nach `leistenWahl.ts` mit
  `MarkerSuche` (`eintraege=[]`, `platzhalter="Ort suchen"`, `ortssuche` über `sucheOrtInOrg`) über
  `FachebenenAbschnitt`, und `FachebenenInspector` (ohne `pegelBezug`) für eine gewählte Fachebene.
  Kartenwahl und Theme als `useState`, Vorgabe aus `/api/map/config` (`waehleInitialeBasemap`).
  Den Aufbau der Hooks liest der Builder in `LagekartePage.tsx` ab (Zeilen um `useBasemap`,
  `useEigenposition`, `MessSteuerung`, `KartenUeberlagerung`) und übernimmt nur diese Teile.

- [ ] **Step 1: Tests** (`Kartenflaeche` gemockt wie in `pages/LagekartePage.test.tsx`):
  - `'ruft ohne Einsatz keine Einsatzroute'`: Fetch-Spion über alle Aufrufe während Render,
    Ortssuche-Enter und Einschalten einer Fachebene → keine URL enthält `/api/incidents/`.
  - `'sucht Orte über /api/place-search'`: Enter im Feld „Ort suchen“ → Anfrage an `/api/place-search?q=…`.
  - `'zeigt keinen Zeichnen-Knopf'`: kein Element mit `aria-label` „Zeichnen“.
  - AppLayout: `'zeigt „Karte“ auch einem Konto ohne Rollen'` → Link `href="/karte"`.
  - Palette: `'bietet „Karte“ jedem Konto an'`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Umsetzen. Seitentitel/Tab-Titel nach der Regel „Orientierung“ in `frontend/AGENTS.md`.
- [ ] **Step 4:** `vitest run src/karte src/components/AppLayout src/command-palette` → PASS; Typecheck grün.
- [ ] **Step 5: Commit** `feat(LLH-2574): Karte ohne Einsatz unter /karte`

### Task 6: e2e, Regel und Anwenderdoku

**Files:**
- Create: `frontend/e2e/karte-ohne-einsatz.spec.ts`
- Modify: `frontend/src/pages/lagekarte/AGENTS.md` (Absatz „Karte ohne Einsatz“, Wortlaut aus D8 der Spec)
- Create: `docs/anwender/kapitel/karte-ohne-einsatz.md` (Kopf nach „Kapitelform“ in `docs/anwender/AGENTS.md`, `quellen:` = `frontend/src/karte/`, `src/routes/ort_suche.rs`), Zeile in `docs/anwender/README.md`
- Modify: `docs/anwender/kapitel/lagekarte.md` nur einen Verweissatz auf das neue Kapitel

- [ ] **Step 1: e2e** (Regeln aus `frontend/e2e/AGENTS.md`, Muster `e2e/lagekarte-smoke.spec.ts`):
  bei 1280 px über den Kopf „Karte“ öffnen, Karte sichtbar, „Messen“ startet das Mess-Band;
  bei 390 px Leiste zu, „Messen“ gibt die Karte frei (gleiche Prüfung wie im Smoke der Lagekarte),
  Koordinate „51.0, 10.0“ ins Suchfeld → Gruppe „Koordinate“ erscheint.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec playwright test e2e/karte-ohne-einsatz.spec.ts` → PASS
  (vorher `cargo build`).
- [ ] **Step 3:** Regel und Kapitel schreiben; Wächter der Anwenderdoku laufen in `check-all.sh`.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün.
- [ ] **Step 5: Commit** `docs(LLH-2574): Regel und Anwenderkapitel zur Karte ohne Einsatz` (e2e im selben Commit oder davor als `test(...)`).
