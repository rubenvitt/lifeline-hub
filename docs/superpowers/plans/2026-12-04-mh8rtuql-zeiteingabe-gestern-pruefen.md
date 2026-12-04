# Uhrzeit knapp voraus bleibt heute (LLH-2426) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Ereignisfeld verlegt eine Uhrzeit, die höchstens 60 min voraus liegt, nicht mehr
still auf gestern (oder in den Vormonat), sondern lässt sie heute gelten und nennt die Zukunft.

**Architecture:** Die Deutung ändert sich an genau einer Stelle (`anzeige/zeitParser.ts`). Der
Baustein `ZeitpunktEingabe` nennt eine Zukunftszeit im Ereignisfeld als ungewöhnlichen Hinweis;
das ETB braucht keinen neuen Ablauf, weil seine Rückfrage aus LLH-2276 dann von selbst greift.

**Tech Stack:** TypeScript, React, antd, dayjs, Vitest mit Testing Library. Kommandos in
`frontend/` über `mise exec -- pnpm …`.

**Spec:** `docs/superpowers/specs/2026-12-04-mh8rtuql-zeiteingabe-gestern-pruefen-design.md`
(freigegeben von Ruben am 04.12.2026, samt den vier eigenen Entscheidungen).

## Global Constraints

- Fenster: mehr als 5 min (`TOLERANZ_MIN`) und höchstens 60 min (`FENSTER_MIN = 60`) nach jetzt;
  genau 60 min zählt noch als knapp.
- Nur Ereignisfelder (`art="ereignis"`, oder ohne `art` mit `keineZukunftstage`). Fristfelder und
  Felder ohne Art bleiben unverändert.
- `falschHerum` bleibt bei 5 min; doppelte Stunde (LLH-1471) und Lücke (LLH-1472) ändern sich nicht.
- Feldhinweis: Kurzform „in 10 min“ (`relativ(…, 'in')`), Farbe `rollen.achtungText`, nie Rot,
  Prüfgriff `data-ungewoehnlich`. Der volle Satz „liegt 10 min in der Zukunft“ bleibt in der
  ETB-Fußzeile.
- Felder mit `keineZukunftstage`: jede getippte Zeit mehr als 5 min voraus → `GRUND.zukunft`
  („liegt in der Zukunft“), wird nicht übernommen.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“);
  Kommentare, Testnamen und Commits deutsch.
- Jede Aufgabe testgetrieben (`superpowers:test-driven-development`); Tests tippen über
  `test/zeitEingabe.ts` (`tippeZeit`, `zeitFeld`).
- Commit-Body: `Zunder: https://zunder.rubeen.dev/#/aufgabe/mh8rtuqlyibivxelqz3xb12i`.

## Review Focus

1. **Kurz vor Mitternacht:** 23:40, „0010“ im Ereignisfeld bleibt heute 00:10 (23 h 30 min her);
   mit Tag „180010“ (morgen 00:10, 30 min voraus) gilt wie getippt, im harten Feld abgelehnt. → Task 1.
2. **Doppelte Stunde:** 02:40 Sommerzeit, „0250“ im Ereignisfeld gilt das erste 02:50 (10 min
   voraus), nicht das zweite und nicht gestern. → Task 1.
3. **Rand der Toleranz im harten Feld:** „+5“ wird übernommen, „+6“ abgelehnt; „1601“ (61 min
   voraus) fällt dort weiter auf gestern. → Task 1.
4. **Wert von morgen im Ereignisfeld** (volles Datum): das Feld nennt die Zukunft mit dem Abstand,
   nicht „morgen“. → Task 2.
5. **Aufrufer nennt die Zukunft selbst** (Einsatzleiter „seit“): kein doppelter Hinweis am
   geltenden Wert. → Task 2.

---

### Task 1: Deutung im Parser

**Files:**
- Modify: `frontend/src/anzeige/zeitParser.ts`
- Test: `frontend/src/anzeige/zeitParser.test.ts`

**Interfaces:**
- Produces: `deuteZeit` unverändert in der Signatur. Neues Verhalten: Ereignis-Kandidat ≤ 60 min
  voraus gilt wie getippt; mit `keineZukunftstage` `{ ok: false, grund: GRUND.zukunft }` für jede
  Deutung mehr als `TOLERANZ_MIN` nach `jetzt`.

- [x] **Step 1: Tests schreiben** (in `describe('Richtung nach Feldart …')`, `JETZT` = 15:00 Berlin)

```ts
it('Ereignis bis 60 min voraus bleibt heute, darüber fällt es auf gestern (LLH-2426)', () => {
  const o = { art: 'ereignis' as const };
  expect(utcVon('1504', o)).toBe('2026-10-17 13:04:00');
  expect(utcVon('1506', o)).toBe('2026-10-17 13:06:00');
  expect(hinweis('1506', o)).toBeUndefined();
  expect(utcVon('1600', o)).toBe('2026-10-17 14:00:00');
  expect(utcVon('1601', o)).toBe('2026-10-16 14:01:00');
  expect(hinweis('1601', o)).toBe('gestern');
});
it('Tag mit Uhrzeit knapp voraus gilt wie getippt, nicht im Vormonat oder Vorjahr', () => {
  const o = { art: 'ereignis' as const };
  expect(utcVon('171530', o)).toBe('2026-10-17 13:30:00');
  expect(utcVon('171530okt', o)).toBe('2026-10-17 13:30:00');
  expect(utcVon('17.10. 1530', o)).toBe('2026-10-17 13:30:00');
  expect(utcVon('171601', o)).toBe('2026-09-17 14:01:00');
});
it('harte Grenze: mehr als 5 min voraus wird nicht übernommen', () => {
  const o = { art: 'ereignis' as const, keineZukunftstage: true };
  expect(utcVon('1530', o)).toBe('✗ liegt in der Zukunft');
  expect(utcVon('171530', o)).toBe('✗ liegt in der Zukunft');
  expect(utcVon('+6', o)).toBe('✗ liegt in der Zukunft');
  expect(utcVon('+5', o)).toBe('2026-10-17 13:05:00');
  expect(utcVon('1601', o)).toBe('2026-10-16 14:01:00');
  expect(utcVon('1530', { keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
});
it('Frist und Feld ohne Art bleiben: knapp vorbei fällt die Frist auf morgen', () => {
  expect(utcVon('1450', { art: 'frist' })).toBe('2026-10-18 12:50:00');
  expect(utcVon('1530')).toBe('2026-10-17 13:30:00');
});
it('kurz vor Mitternacht: „0010“ bleibt heute, „180010“ gilt wie getippt', () => {
  const jetzt = dayjs.utc('2026-10-17 21:40:00'); // 23:40 Berlin
  expect(utcVon('0010', { jetzt, art: 'ereignis' })).toBe('2026-10-16 22:10:00');
  expect(utcVon('180010', { jetzt, art: 'ereignis' })).toBe('2026-10-17 22:10:00');
  expect(utcVon('180010', { jetzt, keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
});
```

Im Block der doppelten Stunde: `'0250'` mit `jetzt = dayjs.utc('2026-10-25 00:40:00')`
(02:40 Sommerzeit), `art: 'ereignis'` → `'2026-10-25 00:50:00'`. Bestehende Erwartungen anpassen:
`'1506'` (Zeile „wenige Minuten voraus“) und `'+2h'` mit `keineZukunftstage` (→ `✗ liegt in der
Zukunft`).

- [x] **Step 2: Rot sehen** — `mise exec -- pnpm exec vitest run src/anzeige/zeitParser.test.ts`
- [x] **Step 3: Umsetzen** — `const FENSTER_MIN = 60`; `function knappVoraus(kandidat: Dayjs, o:
  DeutungsOptionen): boolean` (Ereignisrichtung, falsch herum, höchstens `FENSTER_MIN` nach
  `o.jetzt`); in `ausUhrzeit` (nur ohne `bezug`) und in `passt` von `ausTeilDatum` gilt der
  Kandidat dann. In `deuteZeit` nach der Tagesprüfung die Prüfung der harten Grenze. Kopfkommentar
  und Kommentar an `TOLERANZ_MIN` nachziehen.
- [x] **Step 4: Grün sehen** — dieselbe Datei, alle Tests grün.
- [x] **Step 5: Commit** — `feat(zeiteingabe): Uhrzeit knapp voraus bleibt im Ereignisfeld heute`

### Task 2: Hinweis am Feld

**Files:**
- Modify: `frontend/src/anzeige/zukunftGrund.ts`, `frontend/src/anzeige/ZeitpunktEingabe.tsx`,
  `frontend/src/pages/EinsatzleiterAngabe.tsx`
- Test: `frontend/src/anzeige/zukunftGrund.test.ts` (neu, falls es keine gibt),
  `frontend/src/anzeige/ZeitpunktEingabe.test.tsx`, `frontend/src/pages/EinsatzdatenPage.test.tsx`

**Interfaces:**
- Produces: `zukunftKurz(zeit: Dayjs | null | undefined, jetzt: Dayjs): string | null` („in 10 min“,
  Schwelle und Rundung wie `zukunftGrund`). `ZeitHinweis` bekommt `ungewoehnlich?: true` (der
  Schlüssel fehlt, wenn nicht ungewöhnlich). Neue Prop `ohneZukunftHinweis?: boolean` an
  `ZeitpunktEingabe`: der Aufrufer nennt die Zukunft am geltenden Wert selbst.

- [x] **Step 1: Tests schreiben** (im `describe` mit `uhrSteht('2026-11-12T16:59:00Z')`, 17:59 Berlin)

```tsx
it('Ereignisfeld nennt eine Zeit knapp voraus in Achtung, beim Tippen und danach (LLH-2426)', async () => {
  const user = userEvent.setup();
  render(mitZone(BERLIN, <ZeitpunktEingabe aria-label="Eingang" art="ereignis" />));
  await user.type(zeitFeld('Eingang'), '1810');
  const beimTippen = screen.getByText('= 121810nov26 · in 11 min');
  expect(beimTippen).toHaveAttribute('data-ungewoehnlich');
  await user.keyboard('{Enter}');
  expect(zeitFeld('Eingang')).toHaveValue('121810nov26');
  expect(screen.getByText('in 11 min')).toHaveAttribute('data-ungewoehnlich');
});
it('Fristfeld und Feld ohne Art nennen die Zukunft nicht', …) // „1810“: kein „in 11 min“
it('ein Wert von morgen nennt im Ereignisfeld den Abstand, nicht „morgen“', …) // value 2026-11-13 10:00:00 → /^in 17 h/
it('meldet die Sorte über onHinweis', …)
// toHaveBeenLastCalledWith({ art: 'deutung', text: '= 121810nov26 · in 11 min', ungewoehnlich: true })
// nach Enter: { art: 'tag', text: 'in 11 min', ungewoehnlich: true }
it('mit ohneZukunftHinweis steht am geltenden Wert nichts, beim Tippen schon', …)
it('harte Grenze: „1810“ wird nicht übernommen, das Feld nennt „liegt in der Zukunft“', …)
```

`zukunftKurz`: `null` bis 60 s, „in 1 min“ ab 61 s, „in 25 min“, „in 1 d 02 h“.
`EinsatzdatenPage.test.tsx`, bestehender Test „seit in der Zukunft“: zusätzlich kein Text
`/^in \d/` neben dem Hinweis „liegt … in der Zukunft“.

- [x] **Step 2: Rot sehen** — `mise exec -- pnpm exec vitest run src/anzeige/ZeitpunktEingabe.test.tsx src/anzeige/zukunftGrund.test.ts src/pages/EinsatzdatenPage.test.tsx`
- [x] **Step 3: Umsetzen** — Ereignisfeld = `art === 'ereignis' || (art === undefined &&
  keineZukunftstage)`. Beim Tippen hängt die Kurzform an der Deutung (statt „morgen“), am geltenden
  Wert steht sie als Hinweis der Art `tag` (vor „morgen“), außer mit `ohneZukunftHinweis` oder
  `nurTag`. Farbe und `data-ungewoehnlich` am Suffix; der Effekt für `onHinweis` hängt zusätzlich an
  `ungewoehnlich`. `EinsatzleiterAngabe` setzt `ohneZukunftHinweis`. Kopfkommentar des Bausteins
  nachziehen.
- [x] **Step 4: Grün sehen** — dieselben drei Dateien.
- [x] **Step 5: Commit** — `feat(zeiteingabe): Ereignisfeld nennt eine Zeit in der Zukunft in Achtung`

### Task 3: ETB — Rückfrage greift bei bloßer Uhrzeit

**Files:**
- Modify: `frontend/src/etb/Schnellerfassung.tsx` (Fußzeile, Farbe des Feldhinweises)
- Test: `frontend/src/etb/Schnellerfassung.test.tsx`, `frontend/src/etb/schnellerfassungModell.test.ts`

**Interfaces:**
- Consumes: `ZeitHinweis.ungewoehnlich` aus Task 2; `deuteZeit` aus Task 1.

- [x] **Step 1: Tests schreiben** (Uhr der Suite: 14:31 Berlin am 17.10.2026)

  - Modell: `parseZeitBefehl('Pumpe /zeit 1450 läuft', { zone, jetzt })` → `zeitpunkt` heute
    `2026-10-17 12:50:00` UTC (vorher gestern).
  - „`/zeit 1450` knapp voraus führt zur Rückfrage (LLH-2426)“: Inhalt „Pumpe läuft /zeit 1450“,
    Enter → Feld Zeit `1450`, Fußzeile „Zeit liegt 19 min in der Zukunft“; „Erfassen als 1450“
    sendet nicht, „Trotzdem erfassen als 1450“ sendet `ereigniszeit: '2026-10-17 12:50:00'`.
  - „eine bloße Uhrzeit im Feld Zeit knapp voraus fragt an“: im Feld `1450{Enter}` → dieselbe Folge.
  - „die Fußzeile zeigt die Deutung beim Tippen in Achtung“: im Feld `1450` ohne Enter →
    `[data-lfh="etb-zeit-hinweis"]` mit Text „Zeit = 171450okt26 · in 19 min“ und
    `data-ungewoehnlich`.
  - Kommentar im Test „eine geänderte Zeit … fragt erneut an“ berichtigen: 18:30 liegt mehr als
    60 min voraus, darum mit vollem Tag.

- [x] **Step 2: Rot sehen** — `mise exec -- pnpm exec vitest run src/etb/Schnellerfassung.test.tsx src/etb/schnellerfassungModell.test.ts`
- [x] **Step 3: Umsetzen** — Fußzeile: ein Feldhinweis mit `ungewoehnlich` in `rollen.achtungText`
  mit `data-ungewoehnlich`; sonst wie bisher. Kommentar an `parseZeitBefehl` nachziehen.
- [x] **Step 4: Grün sehen** — beide Dateien, dazu `src/etb` ganz.
- [x] **Step 5: Commit** — `feat(etb): Zukunfts-Rückfrage greift auch bei einer Uhrzeit knapp voraus`

### Task 4: Regel, Anwenderdoku, Design System

**Files:**
- Modify: `frontend/AGENTS.md` („Zeiteingabe ist ein Textfeld“; „Drei Sorten Grenze“, Sorte
  Ungewöhnlich), `docs/anwender/kapitel/einsatz-oberflaeche.md` („Wie Zeitfelder Zeiten lesen“),
  `docs/anwender/kapitel/einsatztagebuch.md` (Schritt zur Zukunftszeit),
  `docs/design/design-system/project/**` (erzeugt)

- [x] **Step 1: Regel schreiben** — die fünf Punkte aus dem Design-Doc, Abschnitt „Regel“, als ein
  Punkt „Knapp voraus bleibt heute (LLH-2426)“ mit Verweis auf das Design-Doc und dem Vermerk, dass
  das Szenario „Richtung nach Feldart“ der eingefrorenen Spec `zeiteingabe` für das Fenster überholt
  ist; bei „Drei Sorten Grenze“ der Hinweis am Feld (`ZeitHinweis.ungewoehnlich`).
- [x] **Step 2: Kapitel nachziehen** — Fenster von 60 min, Hinweis „in 10 min“, der Weg für
  gestern („031830“), harte Felder lehnen ab; im ETB-Kapitel: die Rückfrage greift auch bei einer
  bloßen Uhrzeit knapp voraus.
- [x] **Step 3: Design System** — `mise exec -- pnpm -C frontend design-system`; das Erzeugte
  mitcommitten.
- [x] **Step 4: Wächter** — `mise exec -- pnpm exec vitest run src/hilfe/anwenderdoku.guard.test.ts src/components/ungewoehnlich.guard.test.ts` und der Wächter des Design Systems grün; Prettier über `frontend/AGENTS.md`.
- [x] **Step 5: Commit** — `docs(zeiteingabe): Regel und Kapitel – knapp voraus bleibt heute`

### Task 5: Abschluss

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün (ein Aufruf).
- [x] **Step 2:** e2e-Spec `frontend/e2e/zeiteingabe-tippen.spec.ts` gelesen: tippt sie eine Zeit
  im Fenster, Erwartung nachziehen.
- [x] **Step 3:** Bilder der Änderung (ETB-Fußzeile, Feld „Eingang“ einer Meldung,
  Kräfte-Zeitachse), vorher und nachher.
- [x] **Step 4:** PR gegen `alpha`, Zunder auf `review`, Folgeaufgaben anlegen (Rückfrage in den
  übrigen Formularen; Spiegelfall Fristfeld).
