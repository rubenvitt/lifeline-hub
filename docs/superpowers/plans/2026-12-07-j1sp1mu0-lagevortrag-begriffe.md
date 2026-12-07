# Begriffe Vorbereitung, Lagebericht, Lagemeldung — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Vorbereitung der Lagebesprechung legt einen Lagevortrag zur Information an statt
eines Freien Berichts, das Lagebild für Externe nennt den Lagebericht „Lagebericht“, und die
vier Begriffe stehen einmal in der Doku.

**Architecture:** Der Anlegeweg der Lageberichte-Seite (Titel + Startinhalt + ein POST) wird
eine Funktion unter `lageberichte/`, die Seite und Paneel Vorbereitung teilen. Extern ändert nur
Anzeigetexte. Die Doku erklärt die Begriffe im Kapitel „Lageberichte“, die übrigen verweisen.

**Tech Stack:** React 19, antd, TanStack Query, Vitest + MSW, Playwright (e2e und Bildlauf).

**Spec:** `docs/superpowers/specs/2026-12-07-j1sp1mu0-lagevortrag-begriffe-design.md`

## Global Constraints

- Keine Wire-Felder, Vorlagen-Schlüssel, Routen oder Modul-Keys umbenennen (`lagemeldung` im
  Extern-DTO, Vorlage `lagebericht` bleiben).
- Kein zweiter Wortlaut für den Startinhalt: nur `loadStartinhalt` aus `lageberichte/startinhalt.ts`.
- Titel nur aus `titelVorschlag` mit `konventionenOhneGeraet` (Kommentar in `lageberichte/uebersicht.ts`).
- Knöpfe „In Lagebericht übernehmen“ in Kräfteübersicht, Funkplan, Führungsorganisation, Meldebild bleiben unverändert.
- Neue Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“).
- Frontend-Kommandos über `mise exec -- pnpm …` in `frontend/`.

## Review Focus

1. Doppelklick auf „Lagevortrag anlegen“ während der Startinhalt lädt → genau ein POST (Knopf `loading` ab Klick; Test in Task 2).
2. Modul Lageberichte frei, aber eine Quelle des Startinhalts gesperrt → Anlage gelingt trotzdem, Abschnitt trägt „— (Grund)“ (deckt `startinhalt.ts` selbst; Task 2 prüft nur, dass der POST kommt).
3. Ohne Schreibrecht oder ohne Modul Lageberichte → kein Knopf (bestehende Tests, neuer Name, Task 2).
4. POST scheitert → Fehler „Lagevortrag nicht angelegt“ am Paneel, keine Navigation (Task 2).
5. Extern-Link der Stufe „Öffentlich“ ohne Lagebericht-Feld → Hinweis „nicht übertragen“ nennt „Lagebericht“ (Task 3).

---

### Task 1: Gemeinsamer Anlegeweg `legeLagevortragAn`

**Files:**
- Create: `frontend/src/lageberichte/lagevortragAnlegen.ts`
- Create: `frontend/src/lageberichte/lagevortragAnlegen.test.ts`
- Modify: `frontend/src/pages/LageberichtePage.tsx` (Mutation `anlegenMutation`, Imports)

**Interfaces:**
- Produces:
  ```ts
  export interface LagevortragAnlage {
    qc: QueryClient;
    einsatzId: number;
    vorlage: LageberichtVorlageKey;
    /** Startinhalt aus den Quellen der Vorlage laden; ohne ihn legt der Server das leere Skelett an. */
    ausLagebild: boolean;
    /** `konventionenOhneGeraet`: Titel und DTG werden gespeichert. */
    konventionen: AnzeigeKonventionen;
  }
  export function legeLagevortragAn(a: LagevortragAnlage): Promise<LageberichtAnzeige>;
  ```
  Titel `titelVorschlag(a.vorlage, serverJetzt(), a.konventionen)`; bei `ausLagebild` Abschnitte
  aus `loadStartinhalt(a.vorlage, { qc, einsatzId, dtg: (iso) => zeitpunkt(iso, konventionen) })`;
  dann `legeLageberichtAn(einsatzId, { vorlage, titel, ...(abschnitte ? { abschnitte } : {}) })`.

- [ ] **Step 1: Failing test** `lagevortragAnlegen.test.ts` mit MSW:
  - „ohne Lagebild: ein POST mit Vorlage und Titel, ohne Abschnitte“ → Body
    `{ vorlage: 'lagebeurteilung' }`, `titel` passt auf `/^Lagebeurteilung \S+$/`, kein Feld `abschnitte`.
  - „mit Lagebild für den Lagevortrag zur Information: Startinhalt im selben POST“ → Body
    `vorlage: 'lagebericht'`, `titel` `/^Lageüberblick /`, `abschnitte` enthält einen Eintrag mit
    `schluessel: 'eigene_lage'`; genau ein POST.
- [ ] **Step 2:** `mise exec -- pnpm exec vitest run src/lageberichte/lagevortragAnlegen.test.ts` → FAIL (Modul fehlt).
- [ ] **Step 3:** `legeLagevortragAn` implementieren; `LageberichtePage` ruft sie in `anlegenMutation.mutationFn` (`qc`, `konventionen` = bisheriges `konventionenOhneGeraet`), nicht mehr benötigte Imports raus.
- [ ] **Step 4:** neuer Test und `src/pages/LageberichtePage.test.tsx` grün; `mise exec -- pnpm exec tsc -b --noEmit` bzw. `pnpm typecheck` grün.
- [ ] **Step 5: Commit** `refactor: Lagevortrag über einen gemeinsamen Anlegeweg anlegen`

### Task 2: Paneel Vorbereitung — „Lagevortrag anlegen“

**Files:**
- Modify: `frontend/src/lagebesprechung/VorbereitungPaneel.tsx`
- Modify: `frontend/src/lagebesprechung/vorbereitung.ts` (`vorbereitungMarkdown` und Dateikopf-Verweis entfernen, falls ungenutzt) und `vorbereitung.test.ts` (dessen `describe` entfernen)
- Modify: `frontend/src/pages/LagebesprechungPage.test.tsx:727-784`
- Modify: `frontend/e2e/lagebesprechung.spec.ts:232,263`, `frontend/e2e/lagebesprechung-vorbereitung.spec.ts:85-109`
- Modify: `frontend/src/lagebesprechung/AGENTS.md` (Absatz „Vorbereitung der Lagebesprechung“), `frontend/src/druck/AGENTS.md:115` nur, falls dort die Vorbereitung gemeint ist
- Modify: `docs/anwender/kapitel/lagebesprechung.md` (Schritt 2 des Ablaufs, Rechte-Absatz Z. ~99, Abschnitt „Vorbereitung“ Z. ~122–128), Bilder `docs/anwender/bilder/lagebesprechung/*`

**Interfaces:**
- Consumes: `legeLagevortragAn` (Task 1) mit `vorlage: VORGABE_VORLAGE` (`'lagebericht'`), `ausLagebild: true`, `konventionen: konventionenOhneGeraet`.

- [ ] **Step 1: Tests umschreiben** in `LagebesprechungPage.test.tsx`:
  - „„Lagevortrag anlegen“ legt EINEN Lagevortrag zur Information an und öffnet ihn“: Knopf
    `{ name: 'Lagevortrag anlegen' }`, Navigation auf `/einsaetze/1/lageberichte/77`,
    `anfragen` Länge 1, `toMatchObject({ vorlage: 'lagebericht' })`, Titel `/^Lageüberblick /`,
    `abschnitte` enthält `schluessel: 'eigene_lage'`.
  - „Doppelklick legt nur einen an“: zwei `userEvent.click` direkt nacheinander → `anfragen` Länge 1.
  - Fehlerfall: Text `Lagevortrag nicht angelegt`.
  - Ohne Schreibrecht / ohne Freigabe Lageberichte: `queryByRole('button', { name: 'Lagevortrag anlegen' })` ist `null`.
  - Kein Test sucht mehr `In Lagebericht übernehmen` im Paneel.
- [ ] **Step 2:** `mise exec -- pnpm exec vitest run src/pages/LagebesprechungPage.test.tsx` → neue Tests FAIL.
- [ ] **Step 3:** Paneel umbauen: Mutation ruft `legeLagevortragAn`; Knopf „Lagevortrag anlegen“, `loading={isPending}`, kein `disabled={laedt}` mehr; `SpeicherFehler titel="Lagevortrag nicht angelegt" fallback="Anlegen fehlgeschlagen"`; Dateikopf-Kommentar und Rechte-Kommentar auf den neuen Weg. `vorbereitungMarkdown` entfernen, wenn `grep -rn vorbereitungMarkdown frontend/src` danach nur noch die Tests trifft.
- [ ] **Step 4:** Vitest für `LagebesprechungPage.test.tsx` und `lagebesprechung/` grün.
- [ ] **Step 5:** e2e anpassen: Knopfname in beiden Specs; in `lagebesprechung-vorbereitung.spec.ts` statt `Quelle: Aufträge/Befehle` prüfen, dass der Entwurf den Abschnitt „Eigene Lage“ zeigt (`getByRole('heading', { name: 'Eigene Lage' })`), Testtitel „Beobachter: Lagestand ja, Lagevortrag anlegen nein“.
- [ ] **Step 6:** Regel in `lagebesprechung/AGENTS.md`: „nichts wird eingefroren; die Vorbereitung speichert nichts. ‚Lagevortrag anlegen‘ legt über `lageberichte/lagevortragAnlegen.ts` einen Lagevortrag zur Information mit Startinhalt an (EIN Aufruf, LLH-2293), keinen Freien Bericht.“
- [ ] **Step 7:** Kapitel `lagebesprechung.md`: Schritt 2 „Für die Besprechung „Lagevortrag anlegen“ wählen. Das legt einen Lagevortrag zur Information mit Inhalten aus den Modulen an und öffnet ihn (siehe [Lageberichte](lageberichte.md)).“; Rechte und „Vorbereitung“ nachziehen („die Vorbereitung speichert nichts“); `quellen:` um `frontend/src/lageberichte/lagevortragAnlegen.ts` ergänzen.
- [ ] **Step 8: Commit** `feat: Vorbereitung legt einen Lagevortrag an statt eines Freien Berichts`

### Task 3: Lagebild für Externe nennt den Lagebericht „Lagebericht“

**Files:**
- Modify: `frontend/src/extern/LagebildExternPage.tsx:40,274` und `LagebildExternPage.test.tsx`
- Modify: `frontend/src/pages/einstellungen/EinsatzLagebildExtern.tsx:45` (+ ihr Test, falls der Text geprüft wird)
- Modify: `src/lagebild_extern/mod.rs:57` (Doku-Kommentar)
- Modify: `frontend/e2e/doku-bilder/lagebild-extern.bilder.ts:54`
- Modify: `docs/anwender/kapitel/lagebild-extern.md:16-18,81-84`

- [ ] **Step 1: Test** in `LagebildExternPage.test.tsx`: das Paneel mit der Zusammenfassung heißt „Lagebericht“; fehlt das Feld (`fehlt` enthält `lagemeldung`), nennt der Hinweis „Lagebericht“; kein Text „Lagemeldung“ auf der Seite.
- [ ] **Step 2:** Vitest → FAIL.
- [ ] **Step 3:** `FELD_WORT.lagemeldung = 'Lagebericht'`, Paneel `titel="Lagebericht"`, `STUFE_INHALT.lagebild = 'Zahlen, Unfallhilfsstellen, Karte, Lagebericht'`, Rust-Kommentar, Bilder-Spec-Text.
- [ ] **Step 4:** Vitest der beiden Seiten grün; `cargo fmt --check` unberührt.
- [ ] **Step 5:** Kapitel: Paneel „Lagebericht“, Erklärung durch Verweis auf die Begriffe in [Lageberichte](lageberichte.md) ersetzen; Satz „keine Lagemeldung aus dem Modul Lagemeldungen“ bleibt sinngemäß.
- [ ] **Step 6: Commit** `fix: Lagebild für Externe nennt den Lagebericht „Lagebericht“`

### Task 4: Begriffe einmal erklären

**Files:**
- Modify: `docs/anwender/kapitel/lageberichte.md` (Überblick), `lagebild.md` (Z. 12, 35), `lagemeldungen.md` (Abschnitt „Lagemeldung und Meldung“)

- [ ] **Step 1:** In `lageberichte.md` unter „Überblick“ einen Absatz mit den vier Begriffen aus dem Design-Doc (Lagemeldung, Lagebericht, Lagevortrag, Vorbereitung), je ein Satz, mit Links auf [Lagemeldungen](lagemeldungen.md) und [Lagebesprechung](lagebesprechung.md). Die Kapitelform (`docs/anwender/AGENTS.md`, „Kapitelform“) bestimmt, ob er im Überblick oder unter „Hintergrund“ steht; die eine Stelle ist er so oder so.
- [ ] **Step 2:** `lagebild.md`, `lagemeldungen.md`: je ein Verweis „(Begriffe: [Lageberichte](lageberichte.md))“ an der ersten Nennung; keine zweite Erklärung.
- [ ] **Step 3:** Wächter `mise exec -- pnpm exec vitest run src/hilfe/anwenderdoku.guard.test.ts` grün.
- [ ] **Step 4: Commit** `docs: Lagemeldung, Lagebericht, Lagevortrag und Vorbereitung einmal erklärt`

### Task 5: Bilder und Gates

- [ ] **Step 1:** `cargo build` im Repo-Wurzelverzeichnis, dann in `frontend/`:
  `mise exec -- pnpm doku:bilder --grep lagebesprechung` und
  `mise exec -- pnpm doku:bilder e2e/doku-bilder/lagebild-extern.bilder.ts`; geänderte PNGs committen.
- [ ] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün; die geänderten e2e-Specs einzeln laufen lassen.
- [ ] **Step 3:** Commit `docs: Bilder Lagebesprechung und Lagebild für Externe neu`; Plan abhaken.
