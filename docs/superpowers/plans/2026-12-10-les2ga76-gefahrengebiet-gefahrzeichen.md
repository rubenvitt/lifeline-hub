# Gefahrzeichen am Gefahrengebiet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Ein Gefahrengebiet zeigt auf Karte, Gebietsliste, Inspector und Vorschau, welche Gefahr dort
herrscht — als taktisches Zeichen und als Wort.

**Architecture:** Das Backend leitet `gefahrentypen` aus der Matrix ab (nach Schwere). Das Frontend
zeichnet die führende Gefahr über den bestehenden Weg des Schadens (`grundzeichen: 'gefahr'` +
`gefahrenart` → `fachobjektZeichen` / `EinsatzZeichen`), auf der Karte in einem neuen Symbol-Layer
über der Plakette.

**Tech Stack:** Rust/axum/sqlx, React + antd, MapLibre, @einsatzzeichen.

**Spec:** `docs/superpowers/specs/2026-12-10-les2ga76-gefahrengebiet-gefahrzeichen-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/les2ga76bff2j8khdunvzw3c

## Global Constraints

- Keine Migration, kein neues Eingabefeld.
- Das Zeichen ist nie einziger Träger; das Wort steht immer mit (`GEFAHR_LABEL`).
- Ein Gebiet ohne bewertete Gefahr sieht aus wie heute (Plakette, Liste, Inspector).
- Keine eigenen Gefahrenhinweise; die Tabelle bleibt `GEFAHRENHINWEIS`.
- Matrix, Exporte, Lagemonitor, externes Lagebild unverändert.
- Nach DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.

## Review Focus

1. Gleichstand zweier Typen auf derselben Warnstufe → Reihenfolge des Katalogs (`Gefahrentyp::ALLE`), stabil. Test in Task 1.
2. Zellen nur auf `keine` (bewusst vergeben) → Typ zählt nicht. Test in Task 1.
3. Älterer Lage-Snapshot ohne `gefahrentypen` → Karte zeigt kein Zeichen, kein Absturz. Test in Task 2 (`zonenBeschriftung`/Feature-Bau mit `undefined`).
4. Gebiets-Nachschlag fehlt („unbekannt“) → keine Gefahr im Text, kein Zeichen. Test in Task 2.
5. Nachtmodus → Zeichen mit dunklem Präfix gerastert (gleicher Weg wie Marker). Test in Task 2.

---

### Task 1: Backend `gefahrentypen`

**Files:**
- Modify: `src/gefahr/mod.rs` (Feld in `GefahrengebietAnzeige`)
- Modify: `src/gefahr/repo.rs` (`gebiete_liste`, Test)
- Regenerate: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`
- Modify: Frontend-Fixtures mit `hoechste_warnstufe` (+ `gefahrentypen: []`)

**Interfaces:**
- Produces: `GefahrengebietAnzeige.gefahrentypen: Vec<Gefahrentyp>` (Wire `gefahrentypen`, immer da);
  TS `Gefahrengebiet['gefahrentypen']: Gefahrentyp[]`.

- [x] **Step 1: Test** `gebiete_liste_nennt_gefahrentypen_nach_schwere` in `src/gefahr/repo.rs`:
  leeres Gebiet → `[]`; Zellen `brand/menschen/mittel`, `explosion/sachwerte/akut`,
  `einsturz/menschen/mittel`, `absturz/menschen/keine` → `[Explosion, Einsturz, Brand]`
  (Gleichstand `mittel` nach `Gefahrentyp::ALLE`: `Einsturz` vor `Brand`); `Absturz` (nur
  `keine`) fehlt.
- [x] **Step 2:** `cargo test -p lifeline-hub gefahr::repo` → FAIL (Feld fehlt).
- [x] **Step 3:** Dritte Abfrage `SELECT b.gefahrengebiet_id, b.gefahrentyp, MAX(rang)… GROUP BY 1,2`
  (gleicher `CASE` wie `raenge`), im Map je Gebiet: Rang > 0 filtern, sortieren nach
  `(Rang absteigend, Index in Gefahrentyp::ALLE)`, `Gefahrentyp::parse` (Unbekanntes fällt weg).
- [x] **Step 4:** Test grün; `scripts/check-typ-codegen.sh`; Fixtures nachziehen bis `tsc` grün.
- [x] **Step 5:** Commit `feat(gefahren): Gefahrengebiet nennt seine Gefahrentypen (LLH-2306)`.

### Task 2: Lagekarte — Wort und Zeichen

**Files:**
- Modify: `frontend/src/pages/lagekarte/taktischesZeichen.ts` (+ Test), neben `schadenTz`: `gefahrTz(typ: Gefahrentyp): TzProps` = `{ grundzeichen: 'gefahr', gefahrenart: typ }` — gemeinsam für Karte und UI.
- Modify: `frontend/src/pages/lagekarte/zonenStil.ts` (+ `zonenStil.test.ts`): `zonenBeschriftung(label, warnstufe, gefahren?: readonly Gefahrentyp[])`
- Modify: `frontend/src/pages/lagekarte/useLagekarteDaten.ts`: Gebiet-Nachschlag liefert Warnstufe **und** Gefahrentypen; `ZoneFeature.gefahr?: Gefahrentyp` (führende).
- Modify: `frontend/src/pages/lagekarte/kartenLayer.ts` (+ Test): `baueZonenFc(zonen, kartenTheme?)` setzt Property `zeichen` (`markerIconKey({ typ: 'schaden', tz: gefahrTz(gefahr) }, kartenTheme)` oder `''`); neuer Layer `zonen-zeichen` in `sorgeFuerZonenLayer` (Filter `zeichen != ''`, `icon-image: ['get','zeichen']`, `icon-anchor: 'bottom'`, `icon-offset` über die Plakette, `icon-size` so, dass `ZEICHEN_KARTEN_PX` gilt — wie die Marker-Layer).
- Modify: `frontend/src/pages/lagekarte/Kartenflaeche.tsx`: Registry enthält auch die Zonenzeichen; Zonen-Effekt hängt an `kartenTheme`.

**Interfaces:**
- Consumes: `Gefahrengebiet.gefahrentypen` (Task 1); bei `undefined` (alter Snapshot) wie `[]`.
- Produces: `gefahrTz(typ)`, `ZoneFeature.gefahr`.

- [x] **Step 1: Tests**
  - `zonenBeschriftung('Halle 3', 'hoch', ['explosion','brand','einsturz'])` → `'Halle 3 · Explosion +2 · Warnstufe: hoch'` (Stufenwort wie heute aus `warnstufeKarte`).
  - `zonenBeschriftung('Halle 3', 'hoch', [])` und ohne drittes Argument → wie heute.
  - `zonenBeschriftung('Halle 3', 'unbekannt', ['explosion'])` → wie heute (keine Gefahr).
  - `baueZonenFc` mit `gefahr: 'explosion'` → `properties.zeichen` beginnt mit `ez|`; mit `kartenTheme: 'dark'` mit `ez|dark|`; ohne `gefahr` → `''`.
  - `gefahrTz` + `fachobjektZeichen`: `explosion` trägt `explosion-hazard` in der Spec, `einsturz` hat keinen `states`-Eintrag.
- [x] **Step 2:** `mise exec -- pnpm vitest run src/pages/lagekarte/zonenStil.test.ts src/pages/lagekarte/kartenLayer.test.ts src/zeichen` → FAIL.
- [x] **Step 3:** Umsetzen wie oben.
- [x] **Step 4:** Tests grün; `useLagekarteDaten.test.tsx`, `LagekartePage.test.tsx` grün.
- [x] **Step 5:** Commit `feat(lagekarte): Gefahrengebiet zeigt Zeichen und Wort der führenden Gefahr (LLH-2306)`.

### Task 3: Gebietsliste, Inspector, Vorschau

**Files:**
- Modify: `frontend/src/pages/gefahren/GefahrenPage.tsx` (+ Test): in der Gebietszeile vor dem Namen `<EinsatzZeichen tz={gefahrTz(g.gefahrentypen[0])} size={20} theme={zeichenTheme} />`, nur wenn ein Typ da ist; `aria-hidden` (das Wort steht im Zusatz bzw. die Zeile bleibt per Text lesbar).
- Modify: `frontend/src/pages/lagekarte/ZonenInspector.tsx` (+ Test): in `GefahrenImGebiet` je Zeile vor `zellTitel` das Zeichen des Typs (`size={20}`, `aria-hidden`).
- Modify: `frontend/src/pages/gefahren/GefahrengebietVorschau.tsx` (+ Test): `Datenfeld label="Gefahren"` mit je Typ Zeichen + `GEFAHR_LABEL`, ohne Typ „—“.

**Interfaces:**
- Consumes: `gefahrTz` (Task 2), `Gefahrengebiet.gefahrentypen` (Task 1), `useZeichenTheme`.

- [x] **Step 1: Tests:** Vorschau mit `gefahrentypen: ['explosion','brand']` zeigt „Explosion“, „Brand“ und zwei `svg`; mit `[]` „—“. Gebietszeile mit Typ trägt ein `svg`, ohne keins. Inspector-Zeile trägt ein `svg`.
- [x] **Step 2:** vitest der drei Dateien → FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** Tests grün.
- [x] **Step 5:** Commit `feat(gefahren): Zeichen der Gefahr in Liste, Inspector und Vorschau (LLH-2306)`.

### Task 4: Doku, Bilder, ESZ

- [x] Kapitel `docs/anwender/kapitel/gefahren.md` und `lagekarte.md` nachziehen (Regeln in `docs/anwender/AGENTS.md`, Wächter laufen lassen).
- [x] ESZ-Aufgabe (Zunder, Projekt ESZ) für die 8 Typen ohne Hinweis.
- [x] `/verify` für Lagekarte und Gefahrenseite, Bilder der Änderung.
- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [x] Commit `docs(anwender): Gefahrzeichen am Gefahrengebiet (LLH-2306)`.
