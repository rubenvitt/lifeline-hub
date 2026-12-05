# LLH-2425 Planung über 14 Tage: ungewöhnlich statt gesperrt — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Vorplanung über 14 Tage wird angenommen (bis 366 Tage); Dialog und Kopf fragen einmal
nach, statt rot zu sperren.

**Architecture:** Die Rückfrage lebt in den Formular-Hüllen (`ErfassungsFormular`,
`BearbeitbaresPaneel`) über einen gemeinsamen Hook auf `useUngewoehnlich`; `Feld` und
`DatenfeldEingabe` zeigen den Hinweis aus einem Kontext. Der Server hebt nur die Konstante; die 14
kennt allein die Oberfläche.

**Tech Stack:** Rust (axum, sqlx), React 19 mit antd-Formularen, Vitest und Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-mw2ud1l4-planung-zeitraum-ungewoehnlich-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/mw2ud1l4toeix0efy9593jfd

## Global Constraints

- Harte Obergrenze **366** Tage (`planung::ZEITRAUM_MAX_TAGE`, Spiegel `PLANUNG_ZEITRAUM_MAX_TAGE`),
  üblich sind **14** (`PLANUNG_ZEITRAUM_UEBLICH_TAGE`, nur Frontend).
- Hinweistext wörtlich: `umfasst 18 Tage, üblich sind höchstens 14` (angefangene Tage). Sperrtext
  Oberfläche: `Höchstens 366 Tage`, Server: `Eine Planung umfasst höchstens 366 Tage`.
- Knopftexte: „Trotzdem anlegen“ (Dialog), „Trotzdem speichern“ (Kopf). Hinweis in Achtung, nie rot.
- Kein Flag, kein 409, keine Migration, keine Wire-Änderung.
- Neue Bezeichner: Fachbegriff deutsch, Technik englisch (`AGENTS.md`, Bezeichner-Sprache); Prosa,
  Testnamen und Commits deutsch. Commit-Body trägt die Zunder-Zeile.
- Vitest in `frontend/`: `mise exec -- pnpm exec vitest run <datei>`. Rust:
  `cargo test --test buendel_kraefte planung::` und `cargo test --test buendel_personen eingabegrenzen_spiegel`.
- Der Wächter `ungewoehnlich.guard.test.ts` bleibt unverändert.

## Review Focus

1. **Nebenaktion oder „Speichern und nächste“ löst die Rückfrage aus:** der gemerkte Abschluss darf
   nicht am nächsten Druck des Hauptknopfs kleben (Aufgabe 2, Test „Nebenaktion fragt an“).
2. **Wert nach der Rückfrage auf üblich korrigiert:** Hinweis weg, Knopf wieder „Anlegen“, ein Druck
   sendet (Aufgabe 2).
3. **Kopf einer 18-Tage-Planung, nur Bezeichnung geändert:** keine Rückfrage (Aufgaben 3 und 4).
4. **`PATCH` nur mit `von` oder nur mit `bis`:** die Obergrenze greift beim Zusammenführen als 422
   (Aufgabe 4, Rust).
5. **Dialog abgebrochen und neu geöffnet:** die Bestätigung gilt nicht weiter (Aufgabe 2).

---

### Task 1: Prüfung des Zeitraums (`planungRegeln.ts`)

**Files:**
- Modify: `frontend/src/planung/planungRegeln.ts`
- Test: `frontend/src/planung/planungRegeln.test.ts` (neu)

**Interfaces:**
- Produces: `export const PLANUNG_ZEITRAUM_UEBLICH_TAGE = 14;`
  `export function zeitraumUngewoehnlich(z: Zeitraum | null | undefined): string | null`

- [x] **Step 1: Test schreiben** (`describe('zeitraumUngewoehnlich (LLH-2425)')`, Zeiten als `dayjs`):
  - genau 14 × 24 h → `null`
  - 14 Tage 1 h → `'umfasst 15 Tage, üblich sind höchstens 14'`
  - 18 Tage → `'umfasst 18 Tage, üblich sind höchstens 14'`
  - `null`, `[von, null]`, Ende vor Beginn → `null`
  - länger als `PLANUNG_ZEITRAUM_MAX_TAGE` Tage → `null` (gesperrt, nicht ungewöhnlich)
- [x] **Step 2:** `mise exec -- pnpm exec vitest run src/planung/planungRegeln.test.ts` → rot (Export fehlt).
- [x] **Step 3:** Konstante und Funktion ergänzen; `zeitraumRegel` bleibt in dieser Aufgabe unverändert.
- [x] **Step 4:** Test grün.
- [x] **Step 5:** Commit `feat(planung): Zeitraum über 14 Tage als ungewöhnlich erkennen (LLH-2425)`.

### Task 2: Rückfrage in `ErfassungsFormular`, Hinweis in `Feld`

**Files:**
- Modify: `frontend/src/components/ungewoehnlich.tsx`, `frontend/src/components/Erfassung.tsx`,
  `frontend/src/components/instrument/Feld.tsx`
- Test: `frontend/src/components/ungewoehnlich.test.tsx`, `frontend/src/components/Erfassung.ungewoehnlich.test.tsx` (neu)

**Interfaces:**
- Produces (in `ungewoehnlich.tsx`):
  ```ts
  export type UngewoehnlichPruefungen<W> = {
    [K in keyof W & string]?: (wert: W[K], werte: W) => string | null;
  };
  /** Rückfrage einer Formular-Hülle über mehrere Felder; bestätigt wird die Kombination. */
  export function useUngewoehnlichFelder<W extends object>(
    werte: Partial<W> | undefined,
    pruefungen: UngewoehnlichPruefungen<W> | undefined,
    /** Nur Felder fragen, deren Wert von diesem Stand abweicht (Vergleich nach Inhalt). */
    ausgangswerte?: W,
  ): {
    gruende: Readonly<Record<string, string>>; // nur Felder mit Grund
    erstesFeld: string | null;
    bereit: boolean;
    vorAbsenden: (werte: W) => boolean;
    zuruecksetzen: () => void;
  };
  export function UngewoehnlichFelderProvider(props: {
    gruende: Readonly<Record<string, string>>;
    children: ReactNode;
  }): ReactElement;
  /** Grund und Hinweis-`id` des Feldes `name`, sonst `null`. */
  export function useUngewoehnlichFeld(name: unknown): { grund: string; id: string } | null;
  ```
- Produces (in `Erfassung.tsx`): Prop `ungewoehnlich?: { felder: UngewoehnlichPruefungen<T>; verb: string }`
  an `ErfassungsFormularProps<T>` (damit auch an `ErfassungsModal`).
- `Feld` zeigt für seinen `name` unter dem Steuerelement `<UngewoehnlichHinweis id>` (über `extra`,
  ein vorhandenes `extra` bleibt davor stehen).

- [x] **Step 1: Hook-Tests** in `ungewoehnlich.test.tsx` (`describe('useUngewoehnlichFelder (LLH-2425)')`):
  ohne Prüfungen `gruende` leer und `vorAbsenden` `true`; ein ungewöhnliches Feld: erster Aufruf
  `false`, zweiter `true`, `bereit` dazwischen `true`; anderer ungewöhnlicher Wert fragt erneut;
  mit `ausgangswerte` gleichen Inhalts kein Grund; zwei Felder: `erstesFeld` ist das erste in der
  Reihenfolge der Prüfungen, ein Druck bestätigt beide.
- [x] **Step 2: Hüllen-Tests** in `Erfassung.ungewoehnlich.test.tsx` (Harness: `ErfassungsFormular`
  mit `Feld name="menge"` als `Input`, Prüfung „Wert über 100“ → `'ist mit 500 ungewöhnlich hoch'`,
  `verb: 'erfassen'`):
  - Hinweis steht mit `data-ungewoehnlich` unter dem Feld, sobald der Wert ungewöhnlich ist
  - erster Druck auf „Erfassen“: `onErfassen` nicht gerufen, Fokus im Feld, Knopf heißt
    „Trotzdem erfassen“ und nennt den Hinweis in `aria-describedby`
  - zweiter Druck sendet genau einmal
  - Wert danach auf üblich: Hinweis weg, Knopf „Erfassen“, ein Druck sendet (Review Focus 2)
  - Wertwechsel auf anderen ungewöhnlichen Wert fragt erneut
  - rote Regel (`required`, leer) geht vor: kein „Trotzdem“, kein Senden
  - Nebenaktion fragt an; der folgende Druck auf den Hauptknopf ruft `onErfassen(werte)` ohne
    Aktion (Review Focus 1)
  - `ErfassungsModal`: nach „Abbrechen“ und erneutem Öffnen mit demselben Wert fragt der erste
    Druck wieder (Review Focus 5)
- [x] **Step 3:** beide Dateien laufen rot.
- [x] **Step 4:** umsetzen. Die Prüfung sitzt in `abschicken` **nach** dem Lesen und Leeren von
  `serienlaufRef`/`nebenaktionRef` und vor dem Senden; bei „nicht senden“ Fokus über
  `form.scrollToField(erstesFeld, { block: 'center', focus: true })`. Nach erfolgreichem Erfassen
  und im Abbruchweg `zuruecksetzen()`. Hauptknopf: `trotzdemText(…, erfassenText, verb)`.
- [x] **Step 5:** beide Dateien grün, dazu `src/components/Erfassung.test.tsx` und
  `src/components/instrument/Feld.test.tsx` unverändert grün.
- [x] **Step 6:** Commit `feat(erfassung): Rückfrage bei Ungewöhnlichem in der Erfassungs-Hülle (LLH-2425)`.

### Task 3: Rückfrage in `BearbeitbaresPaneel`

**Files:**
- Modify: `frontend/src/components/instrument/BearbeitbaresPaneel.tsx`,
  `frontend/src/components/instrument/DatenfeldEingabe.tsx`, `frontend/src/components/SpeicherKnopf.tsx`
- Test: `frontend/src/components/instrument/BearbeitbaresPaneel.test.tsx`, `frontend/src/components/SpeicherKnopf.test.tsx`

**Interfaces:**
- Consumes: `useUngewoehnlichFelder`, `UngewoehnlichFelderProvider`, `useUngewoehnlichFeld` (Task 2).
- Produces: `BearbeitbaresFeld<W>.ungewoehnlich?: (wert: W[Extract<keyof W, string>], werte: W) => string | null`;
  `SpeicherKnopf`-Props `text?: string` (Vorgabe „Speichern“) und `beschriebenVon?: string`
  (weitere `id` für `aria-describedby`).

- [x] **Step 1: Tests** (`describe('BearbeitbaresPaneel · Ungewöhnliches (LLH-2425)')`, `FunkPaneel`
  mit Prüfung am Feld `kanal`: über 100 → `'Kanal 500 ist ungewöhnlich hoch'`):
  - Kanal auf 500: Hinweis unter der Zelle; erster Druck auf „Speichern“ ruft `onSpeichern` nicht,
    Fokus im Feld, Knopf „Trotzdem speichern“; zweiter Druck sendet `{ kanal: 500 }`
  - gespeicherter Wert schon 500, nur Rufname geändert: ein Druck sendet, kein Hinweis
    (Review Focus 3)
  - gespeicherter Wert 500, geändert auf 600: fragt
  - `SpeicherKnopf`: `text` ersetzt die Beschriftung, `beschriebenVon` steht neben der Stand-`id`
- [x] **Step 2:** rot.
- [x] **Step 3:** umsetzen: Prüfungen aus `felder` sammeln, `ausgangswerte = sitzung.werte`, in
  `absenden` vor dem Patch prüfen; `DatenfeldEingabe` hängt den Hinweis wie `Feld` an `extra`.
  „Meine Änderung übernehmen“ (`sende(konflikt.patch, undefined)`) bleibt ohne Prüfung.
- [x] **Step 4:** grün, dazu `DatenfeldEingabe.test.tsx` und `speicherKnopf.guard.test.ts`.
- [x] **Step 5:** Commit `feat(formular): Rückfrage bei Ungewöhnlichem im bearbeitbaren Paneel (LLH-2425)`.

### Task 4: Umstellung der Planung (Server, Spiegel, Dialog, Kopf, Tageswahl)

**Files:**
- Modify: `src/planung/mod.rs`, `src/planung/repo.rs` (nur Doc-Kommentar), `tests/planung.rs`,
  `frontend/src/api/eingabegrenzen.ts`, `frontend/src/planung/planungRegeln.ts`,
  `frontend/src/planung/PlanungAnlegenDialog.tsx`, `frontend/src/planung/PlanungKopf.tsx`,
  `frontend/src/planung/planungZeilen.ts`
- Test: `tests/planung.rs`, `frontend/src/planung/planungRegeln.test.ts`,
  `frontend/src/planung/PlanungenPage.test.tsx`, `frontend/src/planung/PlanungPage.test.tsx`,
  `frontend/src/planung/planungZeilen.test.ts`

**Interfaces:**
- Consumes: `zeitraumUngewoehnlich` (Task 1), Prop `ungewoehnlich` (Task 2), Feld-`ungewoehnlich` (Task 3).

- [x] **Step 1: Rust-Tests.** In `grenzen_400_und_veralteter_stand_409` wird der Fall
  `2027-03-01 … 2027-03-16` zu `2027-03-01 08:00:00 … 2028-03-02 08:00:01` (über 366 Tage). Neuer
  Test `zeitraum_ueber_14_tage_wird_angenommen_ueber_366_gesperrt`: `POST` 15 Tage → 201; `PATCH`
  mit `von` und `bis` über 20 Tage → 200; `PATCH` nur `bis` auf über 366 Tage → 422 mit Text
  `Eine Planung umfasst höchstens 366 Tage`; `POST` 366 Tage genau → 201; `POST` 366 Tage 1 s → 400.
- [x] **Step 2:** `cargo test --test buendel_kraefte planung::zeitraum_` → rot (15 Tage sind 400).
- [x] **Step 3:** `ZEITRAUM_MAX_TAGE = 366` mit Doc-Kommentar (Sorte Sperre, Grund Tageswahl und
  Raster, Verweis LLH-2425 und `frontend/AGENTS.md`, „Drei Sorten Grenze“); Spiegel
  `PLANUNG_ZEITRAUM_MAX_TAGE = 366`.
- [x] **Step 4:** `cargo test --test buendel_kraefte planung::` und
  `cargo test --test buendel_personen eingabegrenzen_spiegel` grün.
- [x] **Step 5: Frontend-Tests.**
  - `planungRegeln.test.ts`: `zeitraumRegel` lehnt 367 Tage mit `Höchstens 366 Tage` ab, nimmt 18 an.
  - `PlanungenPage.test.tsx`: „ein Zeitraum über 14 Tage wird abgewiesen …“ wird zu „… fragt einmal
    nach und legt beim zweiten Druck an“ (01.06.–20.06.27: Hinweis `umfasst 19 Tage, üblich sind
    höchstens 14`, erster Druck kein `POST`, Knopf „Trotzdem anlegen“, zweiter Druck `POST` mit
    `von`/`bis`); neu „über 366 Tage wird abgewiesen, bevor er hinausgeht“ (`Höchstens 366 Tage`).
  - `PlanungPage.test.tsx`: Kopf einer Planung von 18 Tagen, nur Bezeichnung geändert → ein Druck
    sendet `PATCH`; Zeitraum auf 20 Tage → erster Druck sendet nicht, „Trotzdem speichern“ sendet.
  - `planungZeilen.test.ts`: 40 Tage → 40 Einträge; 366 Tage ab Mitternacht der Zone → 366 Einträge,
    der letzte ist der letzte Tag.
- [x] **Step 6:** rot; dann `zeitraumRegel` (Text aus `PLANUNG_ZEITRAUM_MAX_TAGE`, Kommentar
  „höchstens 14 Tage“ und Verweis `pruefe_zeitraum` → `check_zeitraum` berichtigen), Dialog
  (`ungewoehnlich={{ felder: { zeitraum: zeitraumUngewoehnlich }, verb: 'anlegen' }}`), Kopf
  (`ungewoehnlich` am Feld `zeitraum`), `TAGE_MAX = PLANUNG_ZEITRAUM_MAX_TAGE + 1` mit Kommentar.
- [x] **Step 7:** die vier Dateien grün, dazu `mise exec -- pnpm exec vitest run src/planung src/components`.
- [x] **Step 8:** Commit `feat(planung): Zeitraum bis 366 Tage, über 14 Tagen Rückfrage (LLH-2425)`.

### Task 5: Regeln und Doku

**Files:**
- Modify: `frontend/AGENTS.md` („Drei Sorten Grenze“), `docs/anwender/kapitel/vorplanung.md`

- [x] **Step 1:** `frontend/AGENTS.md`: Beispiele der Sorte „Ungewöhnlich“ um „Planung über 14 Tage“
  ergänzen; beim Muster neben `InlineAngabe` die Prop `ungewoehnlich` von
  `ErfassungsFormular`/`ErfassungsModal` und von `BearbeitbaresFeld` nennen (im Paneel nur für
  geänderte Felder); Satz, dass „Zeitraum (höchstens 14 Tage)“ der eingefrorenen Spec `vorplanung`
  überholt ist (366 Tage als Sperre).
- [x] **Step 2:** Kapitel `vorplanung`, „Eine Planung anlegen“, Schritt 2: statt „umfasst höchstens
  14 Tage“: höchstens 366 Tage; bei mehr als 14 Tagen fragt die App einmal nach, „Trotzdem
  anlegen“ legt an. „Den Kopf einer Planung ändern“: derselbe Hinweis beim Ändern des Zeitraums.
  Prüfen, ob ein Bild des Kapitels Dialog oder Kopf zeigt; wenn ja, neu erzeugen.
- [x] **Step 3:** `mise exec -- pnpm exec vitest run src/hilfe/anwenderdoku.guard.test.ts` und
  `mise exec -- pnpm exec prettier --check AGENTS.md` grün.
- [x] **Step 4:** Commit `docs(planung): Zeitraum über 14 Tage fragt nach (LLH-2425)`.

### Task 6: Ansehen und Gates

- [x] **Step 1:** Skill `verify`: Dialog „Planung anlegen“ mit 18 Tagen (Hinweis, „Trotzdem
  anlegen“), Kopf mit geändertem Zeitraum, eine Planung mit 366 Tagen: Tageswahl und „Ganze
  Planung“ bedienbar. Bilder der zwei Stellen für den PR. Befund zum Raster bei 366 Tagen notieren.
- [x] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün (ein Aufruf, kein `| tail`).
  Jeder Schritt war grün, aber nicht in einem Aufruf; siehe „Abweichungen bei der Umsetzung“.
- [x] **Step 3:** Review nach Ermessen prüfen (`dev-zunder-ausfuehren`), Ergebnis im PR unter „Geprüft“.

## Abweichungen bei der Umsetzung

- **Aufgabe 1:** Der Fall „über der Obergrenze ist nichts ungewöhnlich“ kam erst mit Aufgabe 4;
  vorher stand `PLANUNG_ZEITRAUM_MAX_TAGE` noch auf 14.
- **Aufgabe 2:** `UngewoehnlichFelderProvider` und der Hook tragen zusätzlich `hinweisId`: der
  Hauptknopf steht außerhalb des Kontexts und braucht die `id` des Hinweises für
  `aria-describedby`.
- **Aufgabe 4:** Der Hinweis am Zeitraum erscheint beim Verlassen des Felds, nicht beim Tippen:
  `ZeitraumEingabe` meldet ihren Wert erst dann.
- **Nach dem Review** (ein frischer Agent über den ganzen Branch, nichts Kritisches):
  - Der Fokus nach einem Druck, der nicht sendet, kommt aus den Werten dieses Drucks
    (`erstesFeldVon`); die Bestätigung endet auch, wenn ein Paneel von außen geschlossen wird;
    Prüfungen bekommen ehrlich einen möglicherweise fehlenden Wert.
  - Der Hinweis zählt mit einer Stunde Spiel: 14 Kalendertage über das Ende der Sommerzeit sind
    üblich. Die freigegebene Entscheidung „14 Tage 1 h sind 15 Tage“ gilt damit erst ab 14 Tagen
    und mehr als einer Stunde.
  - Kopf und Liste nennen über eine Monatsgrenze Monat und Jahr (`zeitraumVonBis`), Entscheidung
    von Ruben am 04.12.2026.
  - Eigene Aufgaben: LLH-2474 (Stundenmarken im Raster bei „Ganze Planung“), LLH-2475
    (Doppelklick überspringt die Rückfrage), LLH-2470 (Blockliste nennt nur Tag und Uhrzeit).
- **Aufgabe 6, Gate:** Im Cloud-Container kam kein Lauf in einem Zug zustande. Der erste volle Lauf
  war an drei Schritten rot: der Wächter des Design Systems (neu erzeugt, danach grün) und zweimal
  der Rust-Compiler, den der Container wegen Speichermangel beendete. Mit `CARGO_BUILD_JOBS=1`
  sind Rust-Suite, Dev-Seed und Release-Binary grün; ein letzter voller Lauf auf dem Endstand war
  bis einschließlich Rust-Suite grün und lief in der Frontend-Suite in die Zeitgrenze der
  Sitzung (zwei Stunden).
