# Arbeitsmodus ohne Rahmen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lagekarte und ETB lassen sich im Einsatz in einem schlanken Rahmen bearbeiten: ohne Rail,
Modulpanel, Suchfeld, Hilfe, Benutzermenü, Wortmarke und Ortspfad, mit allem, was einen Zustand
oder Handlungsbedarf zeigt.

**Architecture:** Der Einsatzrahmen (`einsatz/EinsatzLayout.tsx`) liest den Einstieg
`?arbeitsmodus=1`, merkt den Modus je Tab für Einsatz und Modul in `sessionStorage` und räumt den
Parameter weg (apply-then-clean). Ein Kontext gibt `EinsatzSeite` Bescheid: den Ortspfad
weglassen, den Einstiegsknopf zeigen. Freigeschaltet wird über das Registry-Merkmal
`arbeitsmodus: true`.

**Tech Stack:** React 19, react-router, antd 6, Vitest + Testing Library + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-sbovli29-arbeitsmodus-ohne-rahmen-design.md`,
freigegeben am 10.12.2026. Nachtrag vom selben Tag (Zunder-Rückfrage): Der Modus steht nicht
dauerhaft in der Adresse, weil das ETB sie beim Filtern neu baut. Die Adresse ist nur der Einstieg,
der Tab merkt sich den Modus.

## Global Constraints

- Ausgeblendet werden nur: Rail, Modulpanel, Suchfeld der Kopfleiste (`kopf-suche` und die
  Suchzelle `mittel && !breit`), Hilfe-Knopf, Benutzermenü, Wortmarke, Ortspfad im Seitenkopf.
- Nie ausgeblendet: Betriebszeile, Menüknopf unter `lg`, Statuspunkt, Einsatznummer, Führung,
  Übungsmarke und -band, Einsatzname/Wechsler, Eingänge, Alarmzentrale, `SyncAnzeige`,
  `AnmeldungEndetHinweis`, Uhr, Alarmzone, alle Bänder.
- Freigeschaltet nur `lagekarte` und `etb`; auf jedem anderen Modul ist der Modus aus.
- Wortlaut: Einstieg „Arbeitsmodus“, Ausstieg „Arbeitsmodus verlassen“; Palettenzeilen
  „Lagekarte im Arbeitsmodus“ und „ETB im Arbeitsmodus“ in der Gruppe `ansichten`.
- Einstiegsknopf nur ab `lg`. Der Parameter wirkt in jeder Breite.
- Kein Tastenkürzel, Esc beendet den Modus nicht.
- Speicher: `sessionStorage` nur in `try`/`catch` (wie `alarm/benachrichtigungGedaechtnis.ts`),
  ohne Speicher gilt der State. Eintrag in `GERAETESPEICHER`.
- Prosa deutsch, Bezeichner nach `AGENTS.md` (Fachwort deutsch, Technik englisch).

## Review Focus

1. **Filter im ETB im Modus:** Ein Typ-Segment oder eine Suche navigiert über `etbFilterPfad`. Der
   Modus muss bleiben. Test in Task 2 (Navigation ohne Parameter im selben Modul behält den Modus).
2. **Modulwechsel:** Ein Link aus dem ETB in ein anderes Modul beendet den Modus. Bei der Rückkehr
   ins ETB ist er aus. Test in Task 2.
3. **Anderer Einsatz im selben Tab:** Der Modus von Einsatz 7 gilt nicht in Einsatz 8 (Schlüssel
   trägt die Einsatz-ID). Test in Task 1.
4. **Kaputter oder fehlender Speicher:** `sessionStorage` wirft. Der Modus wirkt dann bis zum
   Neuladen über den State, nichts wirft. Test in Task 1.
5. **Störung im Modus:** ohne Netz steht „Offline“ im Kopf, die Alarmzone bleibt. Test in Task 2
   (Wächter) und e2e in Task 5.

---

### Task 1: Zustand des Arbeitsmodus

**Files:**
- Create: `frontend/src/einsatz/arbeitsmodus.ts`
- Create: `frontend/src/einsatz/arbeitsmodus.test.ts`
- Modify: `frontend/src/einsatz/modulRegistry.ts` (Feld an `ModulEintrag`, Einträge `etb`, `lagekarte`)
- Modify: `frontend/src/routing/deeplinks.ts` (Builder)
- Modify: `frontend/src/offline/geraetRaeumung.ts` (`GERAETESPEICHER`)

**Interfaces:**
- Produces:
  - `ModulEintrag.arbeitsmodus?: true`
  - `ARBEITSMODUS_PARAMETER = 'arbeitsmodus'`, `ARBEITSMODUS_SCHLUESSEL = 'lfh:arbeitsmodus'`
  - `arbeitsmodusLesen(): string | null`, `arbeitsmodusSchreiben(wert: string | null): void`
    (Wert `${einsatzId}:${modulKey}`, `null` entfernt; beide fangen jeden Wurf)
  - `arbeitsmodusKennung(einsatzId: number, modulKey: string): string`
  - in `deeplinks.ts`: `mitArbeitsmodus(pfad: string): string` hängt `arbeitsmodus=1` an
    (mit `?` oder `&`)

- [ ] **Step 1: Failing tests** in `arbeitsmodus.test.ts`:
  `arbeitsmodusSchreiben('7:etb')` → `arbeitsmodusLesen() === '7:etb'`; `null` entfernt;
  `sessionStorage.getItem` wirft → `arbeitsmodusLesen() === null` ohne Wurf; `setItem` wirft →
  kein Wurf; `arbeitsmodusKennung(7,'etb') !== arbeitsmodusKennung(8,'etb')`;
  `mitArbeitsmodus('/einsaetze/7/etb') === '/einsaetze/7/etb?arbeitsmodus=1'` und
  `mitArbeitsmodus('/einsaetze/7/etb?typ=lage') === '/einsaetze/7/etb?typ=lage&arbeitsmodus=1'`;
  Registry: genau `etb` und `lagekarte` tragen `arbeitsmodus`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/einsatz/arbeitsmodus.test.ts` → FAIL
- [ ] **Step 3:** Umsetzen. Eintrag in `GERAETESPEICHER`: `ort: 'sessionStorage lfh:arbeitsmodus'`,
  `datei: 'einsatz/arbeitsmodus.ts'`, `entscheidung: 'bleibt'`, Grund: kein Personenbezug, nur
  Einsatz-ID und Modulschlüssel der Ansicht dieses Tabs.
- [ ] **Step 4:** Test und `src/offline/geraetRaeumung.guard.test.ts` → PASS
- [ ] **Step 5:** Commit `feat(einsatz): Zustand des Arbeitsmodus (LLH-2305)`

### Task 2: Rahmen im Arbeitsmodus

**Files:**
- Modify: `frontend/src/einsatz/EinsatzRahmenKontext.tsx` (Kontext)
- Modify: `frontend/src/einsatz/EinsatzLayout.tsx`
- Test: `frontend/src/einsatz/EinsatzLayout.arbeitsmodus.test.tsx` (neu, nutzt `setup` aus dem
  Muster von `EinsatzLayout.test.tsx`; gemeinsame Teile nur kopieren, wenn kein Export besteht)

**Interfaces:**
- Consumes: Task 1.
- Produces: `ArbeitsmodusProvider`, `useArbeitsmodus(): { aktiv: boolean; verfuegbar: boolean;
  einschalten(): void; verlassen(): void }` in `EinsatzRahmenKontext.tsx`. Vorgabe außerhalb
  des Rahmens: `{ aktiv: false, verfuegbar: false, einschalten: () => {}, verlassen: () => {} }`.
  `verfuegbar` = aktuelles Modul trägt `arbeitsmodus`.

- [ ] **Step 1: Failing tests:**
  - `/einsaetze/7/etb?arbeitsmodus=1`: Adresse danach ohne `arbeitsmodus` (Pfad-Sonde); kein
    `[data-lfh="rail-spalte"]`, kein `[data-lfh="modul-panel"]`, kein `[data-lfh="kopf-suche"]`,
    kein Benutzermenü (`aria-label="Benutzermenü"`), kein Hilfe-Knopf; vorhanden:
    `[data-lfh="kopf-alarm"]`, `[data-lfh="kopf-sync"]`, `[data-lfh="kopf-uhr"]`,
    `[data-lfh="kopf-einsatzname"]`, Knopf „Arbeitsmodus verlassen“.
  - Wächter: im Modus steht die Alarmzone im Baum, sobald sie einen Eintrag hat (wie im
    vorhandenen Alarmzonen-Test des Layouts), und das Übungsband bei einer Übung.
  - Klick auf „Arbeitsmodus verlassen“ → Rail wieder da, Fokus auf dem Seitenkopf-Knopf oder dem
    Inhaltsziel (`sprungziel-inhalt`), Speicher leer.
  - Navigation zu `/einsaetze/7/etb?typ=lage` (ohne Parameter) im Modus → Modus bleibt.
  - Navigation zu `/einsaetze/7/lagekarte` → Modus aus; zurück zu `/einsaetze/7/etb` → aus.
  - `/einsaetze/7/einsatzdaten?arbeitsmodus=1` → kein Modus (Modul ohne Merkmal), Parameter geräumt.
  - Speicher `'7:etb'` vorbelegt, Aufruf `/einsaetze/7/etb` → Modus an (Neuladen).
- [ ] **Step 2:** Test laufen lassen → FAIL
- [ ] **Step 3:** Umsetzen in `EinsatzRahmen`: State `kennung` aus `arbeitsmodusLesen()`; Effekt auf
  Parameter: verfügbar → setzen und schreiben, dann Parameter mit `replace` entfernen (übrige
  Parameter bleiben, `setSearchParams` mit Kopie); Effekt auf Modulwechsel: passt die Kennung
  nicht zu `einsatzId:aktuellesModul.key`, auf `null`. `aktiv` = Kennung passt und Modul trägt
  `arbeitsmodus`. Im Modus `IconRail`, `ModulPanel`, Suchzellen, `HilfeKnopf`-Zelle,
  `BenutzerMenu`-Zelle und Wortmarke nicht rendern; als letzte Zelle in `KopfRechts` ein Knopf
  „Arbeitsmodus verlassen“ (Zellform wie die Hilfe-Zelle, `kopfZelleStil`, Icon
  `IconPfeileEinwaerts`). Unter `lg` bleibt der Drawer-Zweig wie er ist. `ArbeitsmodusProvider`
  um den Inhalt neben `ImEinsatzRahmenProvider`.
- [ ] **Step 4:** neuer Test und `src/einsatz/EinsatzLayout.test.tsx` → PASS
- [ ] **Step 5:** Commit `feat(einsatz): Rahmen im Arbeitsmodus ohne Rail, Panel und Suche (LLH-2305)`

### Task 3: Seitenkopf — Ortspfad weg, Einstiegsknopf

**Files:**
- Modify: `frontend/src/components/EinsatzSeite.tsx`
- Test: `frontend/src/components/EinsatzSeite.test.tsx`

**Interfaces:**
- Consumes: `useArbeitsmodus()` aus Task 2.

- [ ] **Step 1: Failing tests** (Kontext per `ArbeitsmodusProvider` setzen):
  `aktiv: true` → kein Ortspfad (`breadcrumb` nicht gerendert), kein Knopf „Arbeitsmodus“;
  `verfuegbar: true, aktiv: false` ab `lg` → Knopf „Arbeitsmodus“ in
  `[data-lfh="seitenkopf-aktionen"]`, Klick ruft `einschalten`; unter `lg` kein Knopf;
  `verfuegbar: false` → kein Knopf.
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** Umsetzen: `breadcrumb` nur ohne `aktiv`; Knopf (Standardknopf, Icon
  `IconPfeileAuswaerts`, nicht primär) als letztes Kind der `Knopfreihe`; die Reihe rendert auch,
  wenn nur er steht. Die Dev-Prüfung „genau eine Primäraktion“ bleibt unberührt.
- [ ] **Step 4:** PASS, dazu `src/components/` Wächter (`feld`, `abstandsraster`, `schriftgroesse`)
- [ ] **Step 5:** Commit `feat(seitenkopf): Einstieg in den Arbeitsmodus, Ortspfad im Modus weg (LLH-2305)`

### Task 4: Sprungpalette

**Files:**
- Modify: `frontend/src/command-palette/befehle.ts` (Abschnitt 3b, „Ansichten“)
- Test: `frontend/src/command-palette/befehle.test.ts`

- [ ] **Step 1: Failing tests:** mit Freigabe von `etb` und `lagekarte` gibt es
  `ansicht:arbeitsmodus:etb` („ETB im Arbeitsmodus“, Ziel `mitArbeitsmodus(etbPfad(7))`) und
  `ansicht:arbeitsmodus:lagekarte` („Lagekarte im Arbeitsmodus“, Ziel
  `mitArbeitsmodus(lagekartePfad(7, {}))`), Gruppe `ansichten`, Schlagworte
  `['zen', 'vollbild', 'konzentriert', 'ohne rahmen']`; ohne Freigabe fehlt die Zeile; ohne
  Schreibrecht ist sie da.
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** Schleife über `modulRegistry.filter((m) => m.arbeitsmodus)`, angeboten bei
  `istModulFreigegeben`, Navigation über `sprungZu` (damit Strg/⌘+↵ den neuen Tab öffnet).
- [ ] **Step 4:** PASS, dazu `befehle.modulstatus.test.ts`, `schnellaktionen.guard.test.ts`
- [ ] **Step 5:** Commit `feat(palette): Lagekarte und ETB im Arbeitsmodus (LLH-2305)`

### Task 5: Regel, Doku, e2e

**Files:**
- Modify: `frontend/AGENTS.md` (Abschnitt „Rahmen“, neuer Unterpunkt „Arbeitsmodus“)
- Modify: `docs/anwender/kapitel/` Kapitel zu Lagekarte und ETB (Namen nach
  `hilfeKapitel` der Registry), Regeln in `docs/anwender/AGENTS.md`
- Create: `frontend/e2e/arbeitsmodus.spec.ts`

- [ ] **Step 1:** e2e schreiben: ETB mit `?arbeitsmodus=1` → Rail fehlt, Kopf zeigt Uhr und
  Alarmzentrale; Eintrag erfassen mit Enter gelingt; `context.setOffline(true)` → `kopf-sync`
  zeigt „Offline“; „Arbeitsmodus verlassen“ → Rail da. Lagekarte: Einstieg per Knopf im
  Seitenkopf, Modulpanel fehlt, Zeichnen-Knopf erreichbar, Neuladen → Modus bleibt.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec playwright test e2e/arbeitsmodus.spec.ts` → PASS
  (Backend-Binary nach `frontend/e2e/AGENTS.md`)
- [ ] **Step 3:** Regelabsatz in `frontend/AGENTS.md`: was ausgeblendet wird und was nie, Einstieg
  per Adresse, Tab-Speicher, Registry-Merkmal, Wächter `EinsatzLayout.arbeitsmodus.test.tsx`.
  Abschnitt in den beiden Anwenderkapiteln nach Kapitelform. Bild nur, wenn die Kapitelregeln es
  verlangen.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün
- [ ] **Step 5:** Commit `docs: Arbeitsmodus in Regeln und Anwenderhilfe (LLH-2305)`
