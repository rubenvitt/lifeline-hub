# Ereigniszeit in der Zukunft: Rückfrage in den übrigen Formularen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jedes Formular mit einem Ereignis-Zeitfeld ohne harte Grenze fragt bei einer Zeit in der Zukunft einmal nach („Trotzdem <Verb>“), der Lagebericht beim Freigeben.

**Architecture:** Die Hüllen tragen die Rückfrage schon (`ErfassungsFormular`/`ErfassungsModal` `ungewoehnlich`, `InlineAngabe ungewoehnlich`). Neu sind eine gemeinsame Prüfung `ereignisZukunft`, zwei Hüllen-Verbesserungen (zurückgehaltener Druck meldet das Feld an `onPruefungGescheitert`; `Feld` hält die Hinweiszeile eines geprüften Felds frei) und ein optionaler Grund am `FreigabeDialog`. Danach je Formular eine Angabe.

**Tech Stack:** React 19, antd 5, Vitest + Testing Library, dayjs.

**Spec:** `docs/superpowers/specs/2026-12-05-yz1oqnnu-ereigniszeit-zukunft-rueckfrage-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/yz1oqnnubxl160galrqp573r

## Global Constraints

- Zukunft = mehr als `ZUKUNFT_TOLERANZ_S` (60 s) nach `serverJetzt()`; Grund aus `zukunftGrund` („liegt 25 min in der Zukunft“).
- Nie Rot, kein neues Modal, keine Sperre; Grund in Achtung über `UngewoehnlichHinweis` (`data-ungewoehnlich`).
- Knopftext nach dem ersten Druck: `Trotzdem <verb>` (`trotzdemText`).
- Felder, deren Grund die Hülle nennt, tragen `ohneZukunftHinweis`; Lagebericht nicht.
- Tests tippen Zeiten über `test/zeitEingabe.ts` bzw. `user.type`, Uhr über `vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`, und immer ein volles Datum („12.06.2026 14:00“), weil ein Ereignisfeld eine Angabe ohne Tag in die Vergangenheit legt.
- Bezeichner nach `AGENTS.md` (Fachbegriffe deutsch, Technik englisch). Prettier über `frontend/`.
- Kein Backend, nichts unter `openspec/`.

## Review Focus

1. **Altwert unverändert:** Ein Formular, das mit einer schon künftigen Zeit vorbelegt ist (Wert aus „Werte behalten“, Serie), fragt beim ersten Senden; das ist gewollt. Ein Bearbeiten über `InlineAngabe` mit unverändertem Wert fragt nicht (kein Speichern). → Test in Task 5 (Einsatzdaten: Zeile öffnen, nichts ändern, kein Grund).
2. **Leeres Feld:** „jetzt“-Platzhalter (Lagebesprechung, Verpflegung, Vollzug) → `undefined`/`null` → kein Grund, sendet sofort. → je Formular der Test „ohne Zeit sendet beim ersten Druck“ wo das Feld leer sein darf (Task 6, 7).
3. **Wert nach dem ersten Druck geändert:** neue künftige Zeit fragt erneut, Vergangenheit sendet. Die Hülle deckt das (`Erfassung.ungewoehnlich.test.tsx`); kein Formular-Test nötig.
4. **Zugeklappter Bereich:** Fokus und Grund nach dem ersten Druck sichtbar. → Tests in Task 3, 6, 8.
5. **Serie/Nebenaktion:** Meldung und Auftrag „Speichern und nächste“: der zurückgehaltene Druck trägt die Serie nicht weiter (Hülle). → Test in Task 3.

---

### Task 1: Hülle — `ereignisZukunft`, Aufklappen, freie Hinweiszeile

**Files:**
- Modify: `frontend/src/components/ungewoehnlich.tsx`
- Modify: `frontend/src/components/Erfassung.tsx` (Prop-Doc `onPruefungGescheitert` ~263, `abschicken` ~489, Provider ~757)
- Modify: `frontend/src/components/instrument/Feld.tsx:82-92`, `frontend/src/components/instrument/DatenfeldEingabe.tsx` (gleiche Stelle)
- Test: `frontend/src/components/Erfassung.ungewoehnlich.test.tsx`, `frontend/src/components/ungewoehnlich.test.tsx`

**Interfaces:**
- Produces: `export function ereignisZukunft(wert: Dayjs | null | undefined): string | null` in `components/ungewoehnlich.tsx` (= `zukunftGrund(wert, serverJetzt())`).
- Produces: `UngewoehnlichFelderProvider` Prop `felder: readonly string[]`; `useUngewoehnlichFeld(name)` liefert `{ grund: string | null; id: string } | null` (`null` = Feld ohne Prüfung).
- Produces: zurückgehaltener Druck ruft `onPruefungGescheitert?.([feld])`.

- [ ] **Step 1: Failing tests**
  - `ungewoehnlich.test.tsx`: `ereignisZukunft` — Systemzeit `2026-06-11T10:00:00Z`: `ereignisZukunft(dayjs('2026-06-11T10:25:00Z'))` → `'liegt 25 min in der Zukunft'`; `+30 s` → `null`; `null`/`undefined` → `null`.
  - `Erfassung.ungewoehnlich.test.tsx`: „ein zurückgehaltener Druck meldet das Feld an onPruefungGescheitert“ — Harness mit `onPruefungGescheitert = vi.fn()`, Menge 500, Erfassen → `toHaveBeenCalledWith(['menge'])`, `onErfassen` nicht gerufen.
  - dito: „ein Feld mit Prüfung hält die Hinweiszeile frei, eins ohne nicht“ — vor jeder Eingabe: `Menge`-`.ant-form-item` enthält `[data-lfh="hinweis-zeile"]`, `Ort`-Item nicht; `[data-ungewoehnlich]` ist `null`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/components/Erfassung.ungewoehnlich.test.tsx src/components/ungewoehnlich.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** `ereignisZukunft` (Import `serverJetzt` aus `../offline/serveruhr`; prüfen, dass kein Importkreis entsteht). Provider/Kontext um `felder` (Schlüssel der Prüfungen, stabil per `useMemo` über `JSON.stringify`). `Feld`/`DatenfeldEingabe`: bei `ungew !== null` immer `<>{extra}<div data-lfh="hinweis-zeile"><UngewoehnlichHinweis id={ungew.id}>{ungew.grund}</UngewoehnlichHinweis></div></>`. In `abschicken` vor `rollZielRef` `onPruefungGescheitert?.([feld])`; die Prop-Doku nennt „oder ein Druck wegen Ungewöhnlichem zurückgehalten“. Prüfen, dass `aria-describedby` am Knopf weiter nur auf vorhandene Gründe zeigt.
- [ ] **Step 4:** Tests von Step 2 plus `src/components/instrument` und `src/personen/Patientenkopf.test.tsx` → PASS.
- [ ] **Step 5: Commit** `feat(erfassung): Rückfrage klappt auf und hält die Hinweiszeile frei (LLH-2468)`

### Task 2: Lagebericht — Rückfrage beim Freigeben

**Files:**
- Modify: `frontend/src/entwurf/FreigabeDialog.tsx`, `frontend/src/entwurf/useDokumentFreigabe.ts` (Rückgabe `freigabeWerte` lesbar machen, falls nötig), `frontend/src/pages/LageberichtDetailPage.tsx:354`
- Test: `frontend/src/entwurf/FreigabeDialog.test.tsx` (anlegen, falls nicht vorhanden), `frontend/src/pages/LageberichtDetailPage.test.tsx`

**Interfaces:**
- Consumes: `ereignisZukunft` (Task 1).
- Produces: `FreigabeDialog` Prop `ungewoehnlich?: string | null` (Grund ohne Subjekt, z. B. „Zeitstand liegt 25 min in der Zukunft“).

- [ ] **Step 1: Failing tests**
  - `FreigabeDialog`: mit `ungewoehnlich="Zeitstand liegt 25 min in der Zukunft"` → Text in `[data-ungewoehnlich]`, Knopf `Trotzdem freigeben`; ohne → Knopf `Freigeben`, kein `[data-ungewoehnlich]`.
  - `LageberichtDetailPage`: „Zeitstand in der Zukunft: der Freigabe-Dialog nennt ihn und heißt Trotzdem freigeben (LLH-2468)“ — Fake-Date, Zeitstand „12.06.2026 14:00“ tippen, „Freigeben“ → Dialog enthält `Zeitstand liegt 1 d 02 h in der Zukunft`, Knopf `Trotzdem freigeben`; Klick löst die Freigabe aus (vorhandener Mitschnitt im Testfile).
- [ ] **Step 2:** vitest auf beide Dateien → FAIL.
- [ ] **Step 3: Implement.** Dialog: `UngewoehnlichHinweis` unter der Warnung, Knopftext per Ternär. Seite: Grund aus den Werten des Freigabe-Versuchs (`freigabe.dialog` bzw. die von `confirmFreigabe` validierten Werte), `ereignisZukunft(alsZeitpunkt(werte.zeitstand))` mit Präfix „Zeitstand “. Feld behält seinen Hinweis (kein `ohneZukunftHinweis`). Befehl übergibt nichts.
- [ ] **Step 4:** vitest auf `src/entwurf src/pages/LageberichtDetailPage.test.tsx src/pages/BefehlDetailPage.test.tsx` → PASS.
- [ ] **Step 5: Commit** `feat(lagebericht): Freigabe fragt bei Zeitstand in der Zukunft nach (LLH-2468)`

### Task 3: Meldung

**Files:** Modify `frontend/src/meldungen/MeldungFormular.tsx` (`huelle` ~410, Feld ~558); Test `frontend/src/meldungen/MeldungFormular.test.tsx`

**Interfaces:** Consumes `ereignisZukunft`; Hüllen-Prop `ungewoehnlich={{ felder: { ereigniszeit: ereignisZukunft }, verb: 'erfassen' }}`.

- [ ] **Step 1: Failing test** „Ereigniszeit in der Zukunft fragt einmal nach, klappt auf und sendet beim zweiten Druck (LLH-2468)“: Fake-Date; „Weitere Angaben“ öffnen, Zeit „12.06.2026 14:00“ tippen, zuklappen; „Erfassen“ → kein POST, Bereich offen, Grund `liegt 1 d 02 h in der Zukunft` sichtbar, kein `in 1 d 02 h` (doppelt), Knopf `Trotzdem erfassen`; Klick → genau ein POST mit der Zeit. Zweiter Test: mit Serie „Speichern und nächste“ hält zurück, danach heißt der Hauptknopf `Trotzdem erfassen`.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** `ungewoehnlich` an `huelle`, `ohneZukunftHinweis` am Zeitfeld; `EINGEKLAPPT` enthält `ereigniszeit` (prüfen).
- [ ] **Step 4:** vitest `src/meldungen` → PASS.
- [ ] **Step 5: Commit** `feat(meldungen): Rückfrage bei Ereigniszeit in der Zukunft (LLH-2468)`

### Task 4: Auftrag

**Files:** Modify `frontend/src/auftraege/AuftragFormular.tsx` (~407, ~449); Test `frontend/src/auftraege/AuftragFormular.test.tsx`

- [ ] **Step 1: Failing tests** „Erteilt am in der Zukunft fragt einmal nach (LLH-2468)“: Fake-Date, Zeit tippen, „Auftrag erteilen“ → kein POST, Grund, `Trotzdem erteilen`, Klick → POST. „Berichtigung fragt nie nach Erteilt am“: im Berichtigungsmodus (Fixture im Testfile) keine `ungewoehnlich`-Prüfung → `[data-lfh="hinweis-zeile"]` am Feld fehlt.
- [ ] **Step 2:** FAIL. **Step 3:** `ungewoehnlich={berichtigung ? undefined : { felder: { erteiltAm: ereignisZukunft }, verb: 'erteilen' }}`, `ohneZukunftHinweis`; `klappteilFuer('erteiltAm')` prüfen. **Step 4:** vitest `src/auftraege` → PASS.
- [ ] **Step 5: Commit** `feat(auftraege): Rückfrage bei „Erteilt am“ in der Zukunft (LLH-2468)`

### Task 5: Alarmzeit — Einsatz anlegen und Einsatzdaten

**Files:** Modify `frontend/src/pages/EinsaetzePage.tsx` (~720, ~783), `frontend/src/pages/EinsatzdatenPage.tsx:255-283`; Tests `frontend/src/pages/EinsaetzePage.test.tsx`, `frontend/src/pages/EinsatzdatenPage.test.tsx`

- [ ] **Step 1: Failing tests**
  - EinsaetzePage: „Alarmzeit in der Zukunft fragt einmal nach (LLH-2468)“ → `Trotzdem anlegen`, zweiter Druck legt an.
  - EinsatzdatenPage: „Alarmzeit in der Zukunft fragt einmal nach (LLH-2468)“ nach dem Muster des Einsatzleiter-Tests (Zeile ~1580): Grund `„Alarmzeit“ liegt 1 d 02 h in der Zukunft`, kein `in 1 d 02 h`, `Trotzdem speichern`, dann PATCH. „Alarmzeit öffnen und ohne Änderung schließen fragt nicht“ (Review Focus 1): gespeicherte künftige Alarmzeit, Zeile öffnen, Escape/Abbrechen → kein `[data-ungewoehnlich]`, kein PATCH.
- [ ] **Step 2:** FAIL. **Step 3:** EinsaetzePage `ungewoehnlich={{ felder: { begonnen_at: ereignisZukunft }, verb: 'anlegen' }}` + `ohneZukunftHinweis`. `ZeitpunktAngabe`: `ungewoehnlich={(d) => { const g = ereignisZukunft(d); return g && \`„${etikett}“ ${g}\`; }}` + `ohneZukunftHinweis` (nur Alarmzeit nutzt die Komponente; falls weitere Aufrufer dazukommen, gilt es für alle Ereignis-Zeitpunkte, also passend). **Step 4:** vitest beide Dateien → PASS.
- [ ] **Step 5: Commit** `feat(einsatz): Rückfrage bei Alarmzeit in der Zukunft (LLH-2468)`

### Task 6: Lagebesprechung

**Files:** Modify `frontend/src/lagebesprechung/LagebesprechungModal.tsx` (~150-170); Test `frontend/src/lagebesprechung/LagebesprechungModal.test.tsx`

- [ ] **Step 1: Failing tests** „Zeitpunkt in der Zukunft fragt einmal nach und klappt ‚Weitere Angaben‘ auf (LLH-2468)“: Zeit tippen, zuklappen, „Abschließen“ → nichts gesendet, Bereich offen, Grund, `Trotzdem abschließen`, zweiter Druck sendet. „ohne Zeitpunkt sendet beim ersten Druck“ (Review Focus 2).
- [ ] **Step 2:** FAIL. **Step 3:** Collapse kontrolliert (`activeKey` aus State, `onChange` setzt), `onPruefungGescheitert` öffnet bei `abgehalten` (und bei bisherigen Fehlerfeldern im Bereich); `ungewoehnlich={{ felder: { abgehalten: ereignisZukunft }, verb: 'abschließen' }}`, `ohneZukunftHinweis`. **Step 4:** vitest `src/lagebesprechung` → PASS.
- [ ] **Step 5: Commit** `feat(lagebesprechung): Rückfrage bei Zeitpunkt in der Zukunft (LLH-2468)`

### Task 7: Verpflegung und Ablösung

**Files:** Modify `frontend/src/verpflegung/VerpflegungDialoge.tsx` (~600-680), `frontend/src/abloesung/AbloesungDialoge.tsx` (~170-190, ~640-680); Tests `frontend/src/verpflegung/VerpflegungDialoge.test.tsx`, `frontend/src/abloesung/AbloesungDialoge.test.tsx`

- [ ] **Step 1: Failing tests**
  - Verpflegung „Ausgabe nachtragen: Zeitpunkt in der Zukunft fragt einmal nach (LLH-2468)“ → `Trotzdem nachtragen`; „ohne Zeitpunkt sendet sofort“.
  - Ablösung „Schicht beginnen: Beginn in der Zukunft fragt einmal nach“ → `Trotzdem beginnen`; „Vollzug: Zeitpunkt in der Zukunft fragt einmal nach“ → `Trotzdem vollziehen`; im Abzug-Zustand (Fixture im Testfile) → `Trotzdem abziehen`.
- [ ] **Step 2:** FAIL. **Step 3:** je Dialog `ungewoehnlich={{ felder: { <feld>: ereignisZukunft }, verb }}` und `ohneZukunftHinweis`; Vollzug: `verb: abziehen ? 'abziehen' : 'vollziehen'` aus derselben Bedingung wie der Knopftext. **Step 4:** vitest `src/verpflegung src/abloesung` → PASS.
- [ ] **Step 5: Commit** `feat(verpflegung,abloesung): Rückfrage bei Zeitpunkt in der Zukunft (LLH-2468)`

### Task 8: Infotelefon — Anruf erfassen (von Hand)

**Files:** Modify `frontend/src/infotelefon/AnrufErfassung.tsx` (Form, `absenden`, Collapse ~200, Feld ~214, Knopf); Test `frontend/src/infotelefon/AnrufErfassung.test.tsx`

**Interfaces:** Consumes `useUngewoehnlich`, `trotzdemText`, `UngewoehnlichHinweis`, `ereignisZukunft`.

- [ ] **Step 1: Failing tests** „Eingang in der Zukunft fragt einmal nach, klappt auf und erfasst beim zweiten Druck (LLH-2468)“: Fake-Date, „Anrufer und Uhrzeit“ öffnen, Zeit tippen, zuklappen, „Erfassen“ → kein POST, Bereich offen, Fokus im Zeitfeld, Grund, kein `in 1 d 02 h`, `Trotzdem erfassen`; Klick → POST; danach (Felder geleert) heißt der Knopf wieder `Erfassen`. „Enter im Notizfeld zählt wie der Knopf“: erster Enter sendet nicht.
- [ ] **Step 2:** FAIL. **Step 3:** `eingang` per `Form.useWatch`; `const ungew = useUngewoehnlich<Dayjs | null | undefined>(eingang, ereignisZukunft, gleicherZeitpunkt)`; in `absenden` zuerst `if (!ungew.vorAbsenden(werte.eingang)) { setKlappOffen(true); fokus aufs Feld (form.scrollToField(['eingang'], { focus: true }) nach dem Commit, Muster `rollTick` aus Erfassung); return; }`; nach Senden und Leeren `ungew.zuruecksetzen()`; `Feld extra={<div data-lfh="hinweis-zeile"><UngewoehnlichHinweis>{ungew.grund}</UngewoehnlichHinweis></div>}`; Knopf `trotzdemText(ungew, 'Erfassen', 'erfassen')`; `ohneZukunftHinweis`. Collapse kontrolliert, `forceRender` bleibt. **Step 4:** vitest `src/infotelefon` → PASS.
- [ ] **Step 5: Commit** `feat(infotelefon): Rückfrage bei Eingang in der Zukunft (LLH-2468)`

### Task 9: Fernmeldeskizze — „gez. DTG“

**Files:** Modify `frontend/src/fernmeldewesen/skizze/Eigenschaftspaneel.tsx` (`ZeitAngabe` ~179); Test `frontend/src/fernmeldewesen/FernmeldeskizzeBild.test.tsx` (oder das Testfile des Paneels)

- [ ] **Step 1: Failing tests** „gez. DTG in der Zukunft fragt einmal nach (LLH-2468)“ → Grund `„gez. DTG“ liegt …`, `Trotzdem speichern`, zweiter Druck speichert. „Gültig ab in der Zukunft fragt nicht“ → speichert beim ersten Druck.
- [ ] **Step 2:** FAIL. **Step 3:** in `ZeitAngabe` bei `art === 'ereignis'`: `ungewoehnlich` wie Task 5 und `ohneZukunftHinweis` am `ZeitpunktEingabe`; sonst unverändert. **Step 4:** vitest `src/fernmeldewesen` → PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Rückfrage bei gez. DTG in der Zukunft (LLH-2468)`

### Task 10: Regel und Abschluss

**Files:** Modify `frontend/AGENTS.md` („Knapp voraus bleibt heute“ letzter Satz; „Drei Sorten Grenze“, Satz zu den Formularhüllen)

- [ ] **Step 1:** Regeltext nach dem Design-Doc, Abschnitt „Regel“: jedes Ereignisfeld ohne harte Grenze fragt nach (Hülle: `ungewoehnlich` mit `ereignisZukunft` + `ohneZukunftHinweis`; `InlineAngabe` ebenso; Lagebericht beim Freigeben über `FreigabeDialog ungewoehnlich`), ein neues Ereignisfeld bringt das mit; zurückgehaltener Druck meldet das Feld an `onPruefungGescheitert`; ein Feld mit Prüfung hält seine Hinweiszeile frei (LLH-2468, Design-Doc-Pfad).
- [ ] **Step 2:** `grep -rn 'art="ereignis"' frontend/src --include=*.tsx | grep -v test` gegen die Liste der Spec abgleichen: jede Stelle hat `keineZukunftstage`, eine Rückfrage aus Task 1–9 oder steht unter Nicht-Ziele.
- [ ] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün.
- [ ] **Step 4: Commit** `docs(frontend): Regel Rückfrage für Ereigniszeit in der Zukunft (LLH-2468)`
