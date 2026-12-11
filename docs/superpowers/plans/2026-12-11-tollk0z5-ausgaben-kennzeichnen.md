# Ausgaben der Lagekarte kennzeichnen – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export (KMZ/GeoJSON/GPX), Lagemonitor und Lagebild extern nennen an der Ausgabe selbst, was sie nicht enthalten.

**Architecture:** Zwei feste Texte als Konstanten: `EXPORT_OHNE` in `geoExport.ts` (Schreiber und Meldung lesen ihn), `KARTE_OHNE` in `LagemonitorKarte.tsx` (beide Aufrufer zeigen ihn als Zeile unter der Karte). Kein dynamischer Inhalt.

**Tech Stack:** React, antd (`App.useApp().message`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-tollk0z5-ausgaben-kennzeichnen-design.md`

## Global Constraints

- `EXPORT_OHNE` = `Ohne Personen, Tiere, Lagemeldungen, Führungsfunktionen, Fremdebenen und Freitexte.`
- Erfolgsmeldung = `Lagekarte exportiert · ohne Personen, Tiere, Lagemeldungen, Führungsfunktionen, Fremdebenen und Freitexte`
- `KARTE_OHNE` = `Karte ohne Einheiten, Skizzen, Evakuierungsbezirke und Fremdebenen`
- Placemarks im KML bleiben ohne `description`; GPX-`wpt`/`trk` bleiben ohne `desc`.

## Review Focus

- Sonderzeichen (`·`, Umlaute) im XML: `esc()` nutzen, Datei bleibt gültiges UTF-8-XML.
- GPX-Schema-Reihenfolge in `metadata`: `name`, `desc`, `time`.
- Meldung nur nach gelungenem Speichern, nie nach einem Fehler.
- Lagemonitor: die Zeile darf die Kartenkachel nicht verdrängen (feste Schrift, kein Umbruch nötig).

---

### Task 1: Hinweis in den drei Dateien

**Files:** Modify `frontend/src/pages/lagekarte/{geoExport,geojsonWriter,kmlWriter,gpxWriter}.ts`, Tests daneben (`*.test.ts`).

**Produces:** `export const EXPORT_OHNE: string` in `geoExport.ts`.

- [x] Tests: GeoJSON-Wurzel `lfh:hinweis === EXPORT_OHNE`; KML enthält `<Document><name>…</name><description>${EXPORT_OHNE}</description>` und genau ein `<description>`; GPX-`metadata` enthält `<name>…</name><desc>${EXPORT_OHNE}</desc><time>`. Rot laufen lassen.
- [x] Umsetzen, Tests grün (`mise exec -- pnpm -C frontend exec vitest run src/pages/lagekarte`).
- [x] Commit.

### Task 2: Meldung nach dem Speichern

**Files:** Modify `frontend/src/pages/lagekarte/useGeoExport.ts`, Test `useGeoExport.test.tsx`.

**Consumes:** `EXPORT_OHNE` nicht direkt; eigener Meldungstext `EXPORT_GESPEICHERT` (exportiert aus `useGeoExport.ts`).

- [x] Test: nach Wahl von „Exportieren: GIS (GeoJSON)“ erscheint `EXPORT_GESPEICHERT`; bei Fehler im Schreiber nicht. Rot.
- [x] `App.useApp().message.success(EXPORT_GESPEICHERT)` nach `speichereDatei`. Grün.
- [x] Commit.

### Task 3: Zeile unter der Karte (Lagemonitor, Lagebild extern)

**Files:** Modify `frontend/src/geraet/LagemonitorKarte.tsx` (Konstante `KARTE_OHNE`), `frontend/src/geraet/LagemonitorPage.tsx`, `frontend/src/extern/LagebildExternPage.tsx`; Tests `LagemonitorPage.test.tsx`, `LagebildExternPage.test.tsx`.

- [x] Tests: beide Seiten zeigen `KARTE_OHNE`, wenn eine Karte da ist. Rot.
- [x] Gedämpfte Zeile (`rollen.gedaempft`, `data-lfh="karte-ohne"`) unter der Karte. Grün.
- [x] Commit.

### Task 4: Doku

**Files:** `docs/anwender/kapitel/{lagekarte,lagemonitor,lagebild-extern}.md`.

- [x] Je Kapitel einen Satz: was fehlt, warum, und dass die Ausgabe es selbst nennt (Datei, Meldung, Zeile). Wächter der Anwenderdoku nach `docs/anwender/AGENTS.md` (Quellenliste, Mitänderung).
- [x] Commit.

### Task 5: Abschluss

- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` grün (lokaler Lauf, siehe PR „Geprüft“).
- [x] Bilder der Änderung (Lagebild extern, Lagemonitor, Meldung), PR gegen `alpha`.
