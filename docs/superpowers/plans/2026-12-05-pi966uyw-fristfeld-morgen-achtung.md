# Fristfeld: knapp vorbei bleibt morgen, in Achtung — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Fristfeld, das eine höchstens 60 min vergangene Uhrzeit nach vorn legt, nennt den Abstand in Achtung, beim Tippen und am übernommenen Wert.

**Architecture:** `deuteZeit` meldet am Ergebnis `knappVorbei: true` (Gegenstück zu `knappVoraus`); `ZeitpunktEingabe` macht daraus einen `ZeitHinweis` mit `ungewoehnlich: true` und merkt sich den übernommenen Wert, solange er gilt.

**Tech Stack:** React, dayjs, vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-05-pi966uyw-fristfeld-morgen-achtung-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/pi966uyw6krbmakl8cuzt3wd

## Global Constraints

- Fenster = `FENSTER_MIN` (60) in `anzeige/zeitParser.ts`, kein zweiter Wert; Uhrentoleranz `TOLERANZ_MIN` (5) unverändert.
- Deutung der Fristfelder ändert sich nicht (Zeitpunkt bleibt morgen bzw. nächster Monat/nächstes Jahr).
- Kein Hinweis mit `bezug`, bei vollem Datum, relativ, Kalender, Schnellwahl; Ereignisfelder und Felder ohne Art unverändert.
- Abstand über `zukunftKurz` (`anzeige/zukunftGrund.ts`), Text „= <dtg> · morgen · in 23 h 51 min“ bzw. am Wert „morgen · in 23 h 51 min“.
- Prosa deutsch, Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“ (neues Feld fachlich: `knappVorbei`).

## Review Focus

- Tag ohne Monat am Monatsende („311810“ am 31. um 18:20) — Sprung über mehrere Monate trägt den Hinweis ebenso (Test in Task 1).
- Genau 60 min zurück: Hinweis; 61 min: kein Hinweis (Test in Task 1).
- Bis 5 min zurück bleibt heute, ohne Hinweis (Test in Task 1).
- Wert ändert sich von außen nach der Übernahme: Hinweis fällt weg (Test in Task 2).
- `onHinweis` meldet `ungewoehnlich` für Fristfelder (Test in Task 2).

---

### Task 1: Parser meldet `knappVorbei`

**Files:**
- Modify: `frontend/src/anzeige/zeitParser.ts` (`Deutung`, `Ergebnis`, `ausUhrzeit`, `ausTeilDatum`, `deuteZeit`, Kopfkommentar)
- Test: `frontend/src/anzeige/zeitParser.test.ts` (Block „Richtung nach Feldart“)

**Interfaces:**
- Produces: `Deutung` ok-Zweig `{ ok: true; zeitpunkt; hinweis?; knappVorbei?: true }`.

- [ ] **Step 1: Failing tests** (JETZT = 15:00 Berlin): `it('Frist bis 60 min vorbei fällt auf morgen und ist knapp vorbei (LLH-2469)')`: `deute('1450',{art:'frist'})` → Zeitpunkt `2026-10-18 12:50:00`, `knappVorbei: true`, `hinweis: 'morgen'`; `'1400'` → `knappVorbei: true`; `'1359'` → kein `knappVorbei`, morgen; `'1456'` → heute `2026-10-17 12:56:00`, kein `knappVorbei`. `it('Frist Tag ohne Monat knapp vorbei springt in den Folgemonat und ist knapp vorbei')`: `'171450'` → `2026-11-17 13:50:00`, `knappVorbei: true`; `'171450okt'` → `2027-10-17 12:50:00`, `knappVorbei: true`. `it('Ereignis, Feld ohne Art und Bezug tragen nie knappVorbei')`: `'1450'` mit `art:'ereignis'`, ohne Art, und `art:'frist'` mit `bezug` → `knappVorbei` undefined.
- [ ] **Step 2:** `mise exec -- pnpm vitest run src/anzeige/zeitParser.test.ts` → neue Tests FAIL.
- [ ] **Step 3:** `knappVorbei(kandidat, o)`: `richtung(o) === 1 && falschHerum(kandidat, o) && !kandidat.isBefore(o.jetzt.subtract(FENSTER_MIN,'minute'))`. `ausUhrzeit` (ohne Bezug) und `ausTeilDatum` (wenn der getippte Kandidat existiert, nicht passt und der Schritt nach vorn geht) geben `knappVorbei: true` mit; `deuteZeit` reicht es durch.
- [ ] **Step 4:** gleicher Lauf → PASS (alle Tests der Datei).
- [ ] **Step 5:** Commit `feat(zeiteingabe): Frist knapp vorbei erkennen (LLH-2469)`.

### Task 2: Feld nennt den Abstand in Achtung

**Files:**
- Modify: `frontend/src/anzeige/ZeitpunktEingabe.tsx` (Hinweisbildung, `uebernimmText`, Kopfkommentar, Doc an `ZeitHinweis.ungewoehnlich`)
- Test: `frontend/src/anzeige/ZeitpunktEingabe.test.tsx` (neuer `describe('ZeitpunktEingabe — Frist knapp vorbei (LLH-2469)')`, Uhr 17:59 Berlin wie LLH-2426)

**Interfaces:**
- Consumes: `Deutung.knappVorbei` aus Task 1.

- [ ] **Step 1: Failing tests:** `'1750'` in `art="frist"` → Text `= 131750nov26 · morgen · in 23 h 51 min` mit `data-ungewoehnlich`; nach Enter `morgen · in 23 h 51 min` mit `data-ungewoehnlich`, Feldwert `131750nov26`. `onHinweis` meldet `{art:'deutung',…,ungewoehnlich:true}` und danach `{art:'tag',text:'morgen · in 23 h 51 min',ungewoehnlich:true}`. Neuer Wert von außen (`rerender` mit anderem `value` am nächsten Tag) → nur `morgen`, ohne `data-ungewoehnlich`. `'1650'` (69 min vorbei) → `= 131650nov26 · morgen` ohne `data-ungewoehnlich`. Bestehender Test „Fristfeld und Feld ohne Art nennen die Zukunft nicht“ bleibt grün.
- [ ] **Step 2:** `mise exec -- pnpm vitest run src/anzeige/ZeitpunktEingabe.test.tsx` → FAIL.
- [ ] **Step 3:** Beim Tippen: `deutung.knappVorbei` → Suffix `· ${deutung.hinweis} · ${zukunftKurz(...)}` (ohne Tag, wenn `hinweis` fehlt), `ungewoehnlich: true`. Zustand `knappVorbeiWert: number | null` (valueOf des übernommenen Zeitpunkts), gesetzt in `uebernimmText`, sonst `null`; am Wert gilt er nur bei `wertKey === knappVorbeiWert` → `{art:'tag', text: 'morgen · in …', ungewoehnlich:true}`.
- [ ] **Step 4:** gleicher Lauf → PASS.
- [ ] **Step 5:** Commit `feat(zeiteingabe): Fristfeld nennt knapp vorbei in Achtung (LLH-2469)`.

### Task 3: Regel und Anwenderkapitel

**Files:**
- Modify: `frontend/AGENTS.md` (Punkt „Knapp voraus bleibt heute“: Satz „Fristfelder und Felder ohne Art deuten wie bisher.“ ersetzen)
- Modify: `docs/anwender/kapitel/einsatz-oberflaeche.md` („Wie Zeitfelder Zeiten lesen“: Absatz nach dem Ereignis-Absatz)

- [ ] **Step 1:** Regeltext: Fristfeld legt eine Uhrzeit ohne Tag bzw. Tag ohne Monat/Jahr, die höchstens 60 min zurückliegt, weiter nach vorn, nennt den Abstand aber in Achtung (`Deutung.knappVorbei`, beim Tippen und am übernommenen Wert, bis er sich ändert); Herleitung Design-Doc LLH-2469; Felder ohne Art wie bisher.
- [ ] **Step 2:** Kapiteltext: „1750“ um 17:59 in einem Fristfeld ist morgen 17:50; das Feld nennt „morgen · in 23 h 51 min“ in Gelb. Wer heute meint, war zu spät dran.
- [ ] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e` (Repo-Wurzel) → grün; Wächter der Anwenderdoku eingeschlossen.
- [ ] **Step 4:** Commit `docs(zeiteingabe): Fristfeld knapp vorbei in Regel und Kapitel (LLH-2469)`.
