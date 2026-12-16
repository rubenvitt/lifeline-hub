# Erinnerungen überall zur Hand (LLH-2312) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Dialog „Neue Erinnerung“ ist im ganzen Einsatz erreichbar (Palette, Strg+Shift+E,
⋮ an Meldung/Auftrag, Eingänge), und die offenen Erinnerungen stehen als Block in den Eingängen.

**Architecture:** Ein `ErinnerungAnlegenProvider` im `EinsatzRahmen` hält den Dialog, hört auf
das Kürzel und auf ein Fensterereignis (die Palette lebt über dem Einsatzrahmen in `App.tsx`).
`useErinnerungAnlegen()` gibt Karten und Block den Öffner. Der Block in den Eingängen liest die
Fächer, die Modul und Überblick schon lesen. Kein Server.

**Tech Stack:** React 19, antd 6, TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-dcz6t7i2-erinnerungen-ueberall-design.md`

## Global Constraints

- Keine Änderung an `src/` (Server), API, Migrationen.
- Kürzel: Strg+Shift+E, am Mac ⌘⇧E (`metaKey`); Marke über `istApplePlattform`.
- Recht: `darfZielmodulSchreiben(einsatz, 'erinnerungen', freigaben)` und `useGeraetDarf()('fremde-module')`.
- Wortlaut wörtlich: „Neue Erinnerung“, „Erinnerung anlegen“, „Erinnerung angelegt“, „Anzeigen“,
  „Bezug entfernen“, „Keine offenen Erinnerungen.“, „Alle Erinnerungen →“, „fällig“,
  „Erledigt (durchgeführt)“, „Erübrigt (zur Kenntnis)“.
- Titelvorschlag: `Meldung #<lfd>: <Wortlaut>` / `Auftrag #<lfd>: <auftrag_text>`, eine Zeile, über 80
  Zeichen auf 77 + „…“ gekürzt (wie `titelAusEintrag` der Wiedervorlage).
- Block: alle fälligen, dann die nächsten 3 nicht fälligen nach `faellig_at`; am offenen Bezug
  getragene Auto-Fristen fehlen (`amBezugGetragen` mit `bezugTraeger`, Listen wie
  `ErinnerungenPage` mit `meldungenPhase(id,'offen','alle')`, `auftraegePhase(id,'offen','alle','alle')`).
- Keine Erklärtexte in der Oberfläche (LFH-1078).

## Review Focus

- Kürzel bei offener Palette oder offenem Dialog: nichts passiert, kein `preventDefault`.
- Kürzel mit `isComposing`/`repeat`: ignoriert.
- Einsatzwechsel bei offenem Dialog: Bezug und Anlegen gehören zum Einsatz beim Öffnen (Mutation trägt `einsatzId`).
- Beendeter Einsatz / Beobachter: kein ⋮-Eintrag, keine Palettenzeile, Kürzel ohne Wirkung, Block ohne Knöpfe.
- Meldung ohne Wortlaut / Auftrag ohne `lfd_nr`: Titel fällt auf „Meldung“/„Auftrag“ ohne Nummer zurück, nie „undefined“.

---

### Task 1: Felder teilen, Dialog, Provider, Kürzel

**Files:**
- Modify: `frontend/src/erinnerung/ErinnerungFormular.tsx` (Felder als `ErinnerungFelder`, Umrechnung als `erinnerungAusWerten`)
- Create: `frontend/src/erinnerung/ErinnerungAnlegen.tsx`
- Test: `frontend/src/erinnerung/ErinnerungAnlegen.test.tsx`

**Interfaces:**
- Produces:
  - `type ErinnerungBezug = { typ: 'meldung' | 'auftrag'; id: number; lfdNr: number | null; text: string }`
  - `function erinnerungsTitel(b: ErinnerungBezug): string`
  - `const ERINNERUNG_ANLEGEN_EVENT = 'lfh:erinnerung-anlegen'` (detail `{ einsatzId: number }`)
  - `function ErinnerungAnlegenProvider(p: { einsatzId: number; einsatz: Einsatz | undefined; freigaben: ModulFreigaben | undefined; children: ReactNode })`
  - `function useErinnerungAnlegen(): ((bezug?: ErinnerungBezug) => void) | null` (null ohne Provider oder ohne Recht)
  - `function bezugAusElement(el: Element | null, quelle: BezugQuelle): ErinnerungBezug | null` – liest `[data-meldung-id]`/`[data-auftrag-id]`; die Karten melden ihren Bezug über `useMeldeBezug` an den Provider (Map id → Bezug), damit Nummer und Text da sind.

- [x] Tests: `erinnerungsTitel` (Kürzung 80, ohne Nummer); Provider ohne Recht → Hook null; Strg+Shift+E öffnet Dialog „Neue Erinnerung“; ⌘⇧E ebenso; Kürzel bei `isComposing` nichts; Fokus in Karte `[data-meldung-id="7"]` → Bezug „› Meldung #3“ steht und Titel vorbelegt; „Bezug entfernen“ nimmt ihn weg, gesendet ohne `bezug_typ`; Anlegen sendet `bezug_typ: 'meldung', bezug_id: 7`; Ereignis `lfh:erinnerung-anlegen` mit fremder `einsatzId` öffnet nichts.
- [x] Felder aus `ErinnerungFormular` in `ErinnerungFelder({ einsatzId })` ziehen, `erinnerungAusWerten(w, katalog): NeueErinnerung` exportieren; Modul-Formular unverändert im Verhalten (`ErinnerungFormular.test.tsx` grün).
- [x] Dialog über `ErfassungsModal` (Titel „Neue Erinnerung“, `speicherFehlerTitel` „Erinnerung nicht angelegt“), Erfolg: `message.success` mit Link „Anzeigen“ → `erinnerungenPfad(id, { erinnerung })`, `invalidateQueries(einsatzKeys.erinnerungen)`.
- [x] Hörer `keydown` am `window`: nur `(ctrlKey||metaKey) && shiftKey && !altKey && key in e/E`, nicht bei offenem Dialog oder `document.querySelector('[data-lfh="sprungpalette"]')`-offener Palette (Zustand aus `useCommandPalette().offen`).
- [x] Palette-Bezug: `focusin`-Hörer merkt das letzte Element mit `[data-meldung-id]`/`[data-auftrag-id]` außerhalb `[role="dialog"]`.
- [x] Tests grün, Commit.

### Task 2: Provider im Einsatzrahmen

**Files:** Modify `frontend/src/einsatz/EinsatzLayout.tsx`; Test `EinsatzLayout.test.tsx` (ein Fall: Kürzel öffnet den Dialog im Rahmen).

- [x] `<ErinnerungAnlegenProvider einsatzId einsatz freigaben={modulFreigaben}>` um das ganze `<Layout>`; Dialog innen in `EinsatzAnzeigeProvider`.
- [x] Test, Commit.

### Task 3: Palette

**Files:** Modify `command-palette/befehle.ts`, `useBefehle.ts`, `schnellaktionen.guard.test.ts`, `command-palette/AGENTS.md`; Test `befehle.test.ts`.

**Interfaces:** Consumes `ERINNERUNG_ANLEGEN_EVENT`. `SCHNELLAKTIONEN` wird Union: Sprungzeile (`parameter`, `pfad`) | Dialogzeile (`dialog: 'erinnerung-anlegen'`). `BefehlKontext.oeffneDialog?: (d: 'erinnerung-anlegen') => void`.

- [x] Tests: Zeile „Erinnerung anlegen“ (Id `aktion:erinnerung-anlegen`, Gruppe `schnellaktionen`, Kontext „Erinnerungen“, Kürzel „Strg+Shift+E“ bzw. „⌘⇧E“) nur mit `darfSchreibenIn('erinnerungen')` und Freigabe; `ausfuehren` ruft `oeffneDialog` und zählt; feste Folge-Pin in `befehle.test.ts` ergänzt (letzte Zeile).
- [x] Guard prüft nur Sprungzeilen; neuer Fall: jede Dialogzeile hat einen Hörer (`ERINNERUNG_ANLEGEN_EVENT` wird in `erinnerung/ErinnerungAnlegen.tsx` angemeldet).
- [x] `useBefehle`: `oeffneDialog` = `window.dispatchEvent(new CustomEvent(ERINNERUNG_ANLEGEN_EVENT, { detail: { einsatzId } }))`.
- [x] AGENTS.md der Palette: Absatz „Dialogzeilen“. Tests, Commit.

### Task 4: ⋮ an Meldung und Auftrag

**Files:** Modify `meldungen/MeldungKarte.tsx`, `auftraege/AuftragTeile.tsx`, `auftraege/AuftragKarte.tsx`; Tests in `MeldungKarte.test.tsx`, `AuftragKarte.test.tsx`.

- [x] Tests: mit Provider und Recht steht „Erinnerung anlegen“ in ⋮/Kontextmenü (Meldung auch ohne Schreibrecht in Meldungen; Auftrag auch abgenommen); Wahl öffnet Dialog mit Bezug; ohne Provider kein Eintrag (Bestandstests unverändert).
- [x] `MeldungKarte`: Eintrag `{ key: 'erinnerung', label: 'Erinnerung anlegen' }` ans Ende von `weitere`, unabhängig von `darfSchreiben`.
- [x] `auftragAktionen({ …, onErinnerung })`: `weitere` bekommt `'erinnerung'` am Ende, auch bei `!darfSchreiben`; `AuftragHandlungen` und `AuftragKarte` holen `onErinnerung` aus dem Hook.
- [x] Karten melden ihren Bezug (`useMeldeBezug`) für Kürzel/Palette. Tests, Commit.

### Task 5: Block „Erinnerungen“ in den Eingängen

**Files:** Create `erinnerung/ErinnerungenBlock.tsx` (+ Test); Modify `alarm/EingaengeKnopf.tsx`.

**Interfaces:** `function ErinnerungenBlock(p: { einsatzId: number; schliessen: () => void })`; `function blockAuswahl(offen: Erinnerung[], jetzt: number, traegt): { faellig: Erinnerung[]; naechste: Erinnerung[] }`.

- [x] Tests `blockAuswahl`: getragene Auto-Frist fehlt, fällige alle, nächste höchstens 3 nach `faellig_at`. Komponente: Modul nicht frei → nichts; leer → „Keine offenen Erinnerungen.“; Knöpfe nur an fälligen und nur mit Recht; „Erinnerung anlegen“ schließt Klappfläche und öffnet Dialog.
- [x] Abschluss über `saveErinnerungAbschlussOfflineCapable` mit Rückgängig (`zeigeRueckgaengig`) und Vormerk-Hinweis wie `ErinnerungenPage`; Fehler an der Zeile (`ZeilenFehler`).
- [x] Im `VerlaufPaneel` zwischen Kopf und Liste; am Handy nach `AlarmAbschnitt`. Tests, Commit.

### Task 6: Doku, e2e, Bilder

**Files:** `docs/anwender/kapitel/erinnerungen.md`, `meldungen.md`, `auftraege-befehle.md`, `einsatz-oberflaeche.md` (+ Bildlauf, falls Kapitelbilder per `doku:bilder`), `e2e/…erinnerung…spec.ts`.

- [x] Kapitel nach Spec „Doku“; Kürzeltabelle.
- [x] e2e: Meldung ⋮ → „Erinnerung anlegen“ → Erfassen → Karte im Modul trägt „› Meldung #…“; Eingänge zeigen fällige Erinnerung, „Erledigt (durchgeführt)“ nimmt sie heraus.
- [x] Gates (Vitest der berührten Dateien + Guards, tsc, lint), Bilder per `verify`, Commit.

## Abweichungen bei der Umsetzung

- **Palette:** keine Union in `SCHNELLAKTIONEN`, sondern eine eigene Tabelle `DIALOG_SCHNELLAKTIONEN` in `befehle.ts`. Der Schnellaktionen-Wächter bleibt unverändert, weil er nur Sprungzeilen kennt; das Ereignis hört `ErinnerungAnlegen.tsx` (Tests in `befehle.test.ts` und `ErinnerungAnlegen.test.tsx`).
- **Provider im Rahmen (Task 2):** kein eigener Fall in `EinsatzLayout.test.tsx`; den Weg im echten Rahmen belegt `e2e/erinnerung-ueberall.spec.ts`.
- **Bezug-Anmeldung:** Hook heißt `useBezugAnmelden`, je Schlüssel mehrere Anmeldungen (Listenkarte und Detail desselben Auftrags).
- **Kürzel:** greift auch nicht, wenn der Fokus in einem anderen offenen Dialog steht.
- **Block:** `useAmBezugTraeger` aus `ErinnerungenPage` herausgezogen; Abschluss trägt die Einsatz-Id in den Variablen wie die Seite.
- **Wort zum Bezug:** eine Quelle `erinnerung/bezugWort.ts` für Karte, Block und Dialog.
