# Wetter & Pegel lesbar machen (LLH-2421) — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Seite „Wetter & Pegel“ zeigt das Kommende zuerst: Vorhersage als Tabelle aus
Drei-Stunden-Blöcken mit Balken und Marken nach den Warnkriterien des DWD, große Pegelkurve mit
Achsen, lesbare Warnzeiten, eine Quellenzeile.

**Architecture:** Reine Blockbildung in `wetter/vorhersageBloecke.ts`, die Zuordnung Wert → Marke
als Karte in `theme/statusFarben.ts`, die Tabelle als eigener Baustein
`wetter/VorhersageTabelle.tsx`; Paneelhüllen bleiben in `wetter/WetterPaneele.tsx`, die Seite
ordnet nur neu. Im Backend ändert sich allein das Abruffenster der Vorhersage.

**Tech Stack:** React, TypeScript, antd-Tokens, Vitest, Playwright; Rust (eine Zeile).

**Spec:** `docs/superpowers/specs/2026-12-04-x110yxvo-wetter-pegel-lesbar-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/x110yxvo7cn2mnjw6eufhys8

## Global Constraints

- Pfade ohne Präfix sind relativ zu `frontend/src/`. Vor jeder Datei die `AGENTS.md` auf dem Weg
  lesen; `scripts/adr-fuer.sh <pfad>` nennt die geltenden ADRs.
- Zeit nur über `anzeige/zeitDarstellung.ts` (`datum`, `stunde`, `uhrzeit`, `tagUndUhrzeit`); kein
  `.format('HH…')`.
- Mono nur für Zahl und Zeit (ADR-0094); Abstände nur aus Tokens (ADR-0067); keine neue
  Schriftgröße als Zahl; Statusfarbe nie ohne Wort; Karten des Statusvertrags nur in
  `theme/statusFarben.ts`.
- Fehlender Wert ist „—“, nie 0, nie eine Teilsumme.
- Bezeichner: Fachbegriffe deutsch, Technik englisch; Prosa, Testnamen und Commits deutsch.
- Jeder Commit trägt die Zeile `Zunder: https://zunder.rubeen.dev/#/aufgabe/x110yxvo7cn2mnjw6eufhys8`.
- Jede Aufgabe per TDD (erst der scheiternde Test). Frontend-Tests:
  `mise exec -- pnpm -C frontend vitest run <datei>`.
- Kein Alarm, kein Zähler, kein Eintrag in Alarmzone, Lagebild oder Lagevortrag; `openspec/` bleibt
  unangetastet.

## Review Focus

1. **Alle Stundenwerte fehlen** (Quelle liefert Zeitstempel ohne Felder): Tabelle mit Strichen,
   keine Marke, Fußzeile mit Strichen, kein `NaN`. → Aufgabe 3 und 4.
2. **Rundung an der Schwelle:** 50,4 km/h zeigt „50“ ohne Marke, 64,6 zeigt „65“ mit „Sturmböen“,
   −0,04 °C zeigt „0,0“ ohne Frost. → Aufgabe 2.
3. **Tag der Zeitumstellung:** Blöcke zählen in echter Zeit; die Beschriftung kommt aus der
   Anzeigezone und darf sich wiederholen oder springen, ohne dass ein Block fehlt. → Aufgabe 3.
4. **Drei lange Marken in einem Block am Handy** („Extrem heftiger Starkregen“, „Orkanartige
   Böen“, „Strenger Frost“) bei 390 px: bricht um, das Dokument rollt nicht quer. → Aufgabe 8
   (Gate 1).
5. **Pegelkurve mit einem Punkt oder waagrechter Reihe:** Höhenlinien und Zeitachse stehen, kein
   Teilen durch 0, zwei bis vier Linien. → Aufgabe 6.

---

### Aufgabe 1: Abruffenster der Vorhersage 27 h (Backend)

**Files:** Modify `src/wetter/abruf.rs` (`vorhersage_url`, sein Test um Zeile 620).

- [ ] **Schritt 1:** Test anpassen: `last_date` liegt 27 h nach der vollen Stunde
  (`…&date=2026-09-23T12:00:00Z&last_date=2026-09-24T15:00:00Z…`, an den Werten des bestehenden
  Tests ausrichten). `cargo test wetter::abruf` → scheitert.
- [ ] **Schritt 2:** `ende = beginn + 27 h`; Doc-Kommentar: 28 Einträge, damit die Anzeige auch
  nach einem Stundenwechsel acht volle Blöcke hat (LLH-2421). Test grün.
- [ ] **Schritt 3:** Commit `fix(wetter): Vorhersage 27 h abrufen, damit 24 h Anzeige nie abreißt`.

### Aufgabe 2: Statuskarte „Warnkriterium DWD“ und Warnzeitraum

**Files:** Modify `theme/statusFarben.ts`, `theme/statusFarben.test.ts`, `wetter/wetterText.ts`,
`wetter/wetterText.test.ts`; betroffene Erwartungen in `wetter/unwetter.test.ts` nachziehen.

**Interfaces (Produces):**

```ts
// theme/statusFarben.ts — Quelle im Kommentar: dwd.de › Warnkriterien, gelesen 04.12.2026
export function dwdKriteriumBoeen(kmh: number | null | undefined): StatusDarstellung | null;
export function dwdKriteriumRegen(mmJeStunde: number | null | undefined): StatusDarstellung | null;
export function dwdKriteriumFrost(celsius: number | null | undefined): StatusDarstellung | null;
```

Jede rundet selbst auf die angezeigte Genauigkeit (Böen ganze km/h, Regen und Temperatur 0,1).

- [ ] **Schritt 1 (Test):** Grenzen genau wie im Spec:
  Böen 50 → null, 50,4 → null, 51 → achtung „Windböen“, 64,4 → „Windböen“, 64,6 → „Sturmböen“,
  90 → „Schwere Sturmböen“ (achtung), 105 → alarm „Orkanartige Böen“, 120 und 160 → alarm
  „Orkanböen“; Regen 14,94 → null, 15 → achtung „Starkregen“, 25 → „Starkregen“, 25,1 → alarm
  „Heftiger Starkregen“, 40 → „Heftiger Starkregen“, 40,1 → alarm „Extrem heftiger Starkregen“;
  Frost 0 → null, −0,04 → null, −0,1 → achtung „Frost“, −10 → „Frost“, −10,1 → achtung „Strenger
  Frost“; `null`, `undefined`, `NaN` → null.
- [ ] **Schritt 2:** Funktionen schreiben, Tests grün.
- [ ] **Schritt 3 (Test) `warnZeitraum`:** beide Enden heute → „seit 1300 · bis 1600“ (wie bisher);
  Ende morgen → „ab 221700 · bis 230800“ (beide mit Tag); Beginn gestern, Ende heute →
  „seit 212200 · bis 221600“; ohne Ende → „seit 1300 · bis auf Weiteres“ bzw. mit Beginn an
  anderem Tag „seit 212200 · bis auf Weiteres“; nur Ende heute → „bis 1600“; eigener
  `zeit`-Parameter bleibt unberührt (Lagevortrag).
- [ ] **Schritt 4:** Standardweg von `warnZeitraum` umstellen (`uhrzeit` bzw. `tagUndUhrzeit`,
  Heute-Vergleich über `datum`); `standZeit`-Import entfällt, wenn ungenutzt. Tests grün,
  `unwetter.test.ts` nachziehen.
- [ ] **Schritt 5:** Commit `feat(wetter): Warnkriterien des DWD als Statuskarte, Warnzeitraum mit Tag an beiden Enden`.

### Aufgabe 3: Blockbildung der Vorhersage

**Files:** Create `wetter/vorhersageBloecke.ts`, `wetter/vorhersageBloecke.test.ts`; Modify
`wetter/wetterStand.ts` und `wetterStand.test.ts` (`dreiStundenTakt` samt Tests entfällt in
Aufgabe 4, sobald ungenutzt).

**Interfaces (Produces):**

```ts
export interface VorhersageBlock {
  beginn: number; // ms, T
  ende: number; // T + 3 h
  temperaturC: number | null; // Eintrag T
  regenMm: number | null; // Summe T+1h…T+3h, null wenn einer fehlt
  wahrscheinlichkeit: number | null; // Höchstwert, null wenn einer fehlt
  windKmh: number | null; // Eintrag T+1h
  windrichtungGrad: number | null; // Eintrag T+1h
  boeenKmh: number | null; // Höchstwert, null wenn einer fehlt
  marken: StatusDarstellung[]; // je Größe höchstens eine, alarm vor achtung
}
export interface VorhersageSumme {
  stunden: number; // 3 × Blöcke
  regenMm: number | null; // null, sobald ein Block null trägt
  staerksteBoe: { kmh: number; block: VorhersageBlock } | null; // ebenso
}
export const BLOECKE_HOECHSTENS = 8;
export function vorhersageBloecke(stunden: readonly WetterStunde[], jetzt: number): VorhersageBlock[];
export function vorhersageSumme(bloecke: readonly VorhersageBlock[]): VorhersageSumme;
```

Regeln: `h` = laufende volle Stunde von `jetzt`; Block k beginnt bei `h + 3k h`. Ein Block
erscheint nur, wenn der jüngste vorhandene Eintrag bei oder nach seinem Ende liegt. Einträge werden
über den Zeitstempel gefunden (nicht über den Index); bei doppeltem Zeitstempel gilt der erste.
Marken: Böen und Regen aus den Einträgen T+1h…T+3h, Frost aus T, T+1h, T+2h; vorhandene Stunden
zählen auch, wenn eine andere fehlt.

- [ ] **Schritt 1 (Tests):** 28 Einträge ab `h` → 8 Blöcke; Summe, Höchstwert und Versatz um eine
  Stunde an festen Zahlen (Eintrag `h` trägt 99 mm und darf in keiner Summe auftauchen); fehlendes
  Feld mitten in der Reihe → `null` im Block, Marke aus den übrigen Stunden bleibt; Reihe endet bei
  `h + 20 h` → 6 Blöcke; `jetzt` eine Stunde später bei denselben 28 Einträgen → weiter 8 Blöcke;
  nur 25 Einträge und `jetzt` eine Stunde später → 7 Blöcke; leere Liste → `[]`; alle Felder leer →
  8 Blöcke nur mit `null`, keine Marke (Review Focus 1); Zeitumstellung 25.10.2026 Europe/Berlin →
  8 Blöcke mit je genau 3 h (Review Focus 3); Marken sortiert alarm vor achtung;
  `vorhersageSumme`: Summe, stärkste Böe mit Block, `null` bei einem `null`-Block, `stunden`.
- [ ] **Schritt 2:** Umsetzen, Tests grün.
- [ ] **Schritt 3:** Commit `feat(wetter): Vorhersage in Drei-Stunden-Blöcke fassen`.

### Aufgabe 4: Vorhersage als Tabelle

**Files:** Create `wetter/VorhersageTabelle.tsx`, `wetter/VorhersageTabelle.test.tsx`; Modify
`wetter/WetterPaneele.tsx` (`VorhersagePaneel`), `wetter/wetterStand.ts`, `wetter/wetterText.ts`
(ungenutzte `niederschlagText`, `windText`, `dreiStundenTakt` samt Tests entfernen, wenn kein
Nutzer bleibt).

**Interfaces:** Consumes Aufgabe 3. Produces:

```tsx
export const REGEN_VOLL_MM = 40;
export const BOEEN_VOLL_KMH = 120;
export default function VorhersageTabelle(props: {
  bloecke: readonly VorhersageBlock[];
  summe: VorhersageSumme;
  jetzt: number;
  konv: AnzeigeKonventionen;
  schmal: boolean; // unter md
}): JSX.Element;
```

Festlegungen: `<table aria-label="Vorhersage je drei Stunden">` in einem Rahmen mit
`overflowX: 'auto'`; Zeile `data-lfh="wetter-block"`; Tageszeile `data-lfh="wetter-tag"` mit
„Heute“/„Morgen“ + `datum`; Zeit „19–22“ aus `stunde`; Spaltenköpfe breit: „Zeit“, „Temperatur °C“,
„Regen mm in 3 h“, „Wahrsch. %“, „Wind aus · km/h“, „Böen km/h, stärkste“, „Warnkriterium“; schmal:
„Zeit“, „°C“, „mm“, „%“, „Wind“, „Böen“ und die Marken in einer Folgezeile
(`data-lfh="wetter-block-marken"`, nur wenn der Block Marken hat). Balken
`data-lfh="wetter-balken"`, `aria-hidden`, Breite `min(1, wert / VOLL)` in Prozent, Textfarbe.
Fußzeile `data-lfh="wetter-summe"`: „24 h“ (bzw. `${summe.stunden} h`), Regensumme, „71 · 01–04“.
Darunter der Satz: „Marke: ein Stundenwert der Vorhersage erreicht ein Warnkriterium des Deutschen
Wetterdienstes. Das ist keine amtliche Warnung.“ (nur in der breiten Fassung als Spalte
„Warnkriterium“, der Satz in beiden).

- [ ] **Schritt 1 (Tests):** Spaltenköpfe und Zeilenköpfe über Rollen (`columnheader`,
  `rowheader`); Zellen einer Zeile („13,6“, „1,2“, „60“, „SW 18“, „34“); Strich bei `null`;
  Tageszeilen „Heute …“ und „Morgen …“ an der richtigen Stelle, Block „22–01“ unter „Heute“;
  Marke mit Wort in der Zeile; Balkenbreite 50 % bei 20 mm, gedeckelt 100 % bei 60 mm, kein Balken
  bei `null`; Fußzeile mit Summe und stärkster Böe, „18 h“ bei sechs Blöcken, Strich bei `null`;
  schmal: sechs Spaltenköpfe, Marken in Folgezeile; der Abgrenzungssatz steht da.
- [ ] **Schritt 2:** Baustein schreiben; `VorhersagePaneel` nutzt `vorhersageBloecke`,
  `vorhersageSumme`, `useViewport().istSchmal`; Meta `standMeta(stand, mitInhalt ? station : null)`;
  `fuss` entfällt. Tests grün.
- [ ] **Schritt 3:** Commit `feat(wetter): Vorhersage als Tabelle mit Balken und Warnkriterien`.

### Aufgabe 5: Warnungen, aktuelle Bedingungen, Reihenfolge, Quellenzeile

**Files:** Modify `wetter/WetterPaneele.tsx`, `wetter/AktuellPaneel.test.tsx`,
`pages/WetterPegelPage.tsx`, `pages/WetterPegelPage.test.tsx`.

**Interfaces (Produces):** `export function Quellenzeile({ mitPegel }: { mitPegel: boolean })` in
`WetterPaneele.tsx`, `data-lfh="wetter-quellen"`, Text „Datenbasis: Deutscher Wetterdienst, bezogen
über Bright Sky“ und mit Pegel „ · Wasserstände: PEGELONLINE“.

- [ ] **Schritt 1 (Tests):** Seite: Folge der Überschriften mit Pegel
  `['Amtliche Warnungen', 'Vorhersage', 'Pegel', 'Aktuelle Bedingungen']`, ohne Pegel
  `['Amtliche Warnungen', 'Vorhersage', 'Aktuelle Bedingungen', 'Pegel']` (Hilfsfunktion
  `paneelFolge` an den neuen Titel anpassen); „Datenbasis: Deutscher Wetterdienst“ genau einmal,
  auch ohne Einsatzort und bei Ausfall; „PEGELONLINE“ nur mit Pegel-Paneel; „SYNOP“ und „MOSMIX“
  nirgends; acht `wetter-block`-Zeilen, bei Ausfall keine; Zuschnitt hält (bestehender Test).
  Warnung: Überschrift nicht in der Zeile, aufgeklappt als erster Absatz; Warnung nur mit
  Überschrift hat den Umschalter. Aktuell: kein Fuß, `Kennzahlenband` ohne feste Spaltenzahl
  (Test „2 × 2“ ersetzen).
- [ ] **Schritt 2:** Umsetzen: Titel „Amtliche Warnungen“; Überschrift in den aufgeklappten
  Wortlaut; drei `fuss` und `QUELLENVERMERK` weg; `Kennzahlenband` ohne `spalten`; Seite einspaltig
  (`display: grid; gap`), Folge nach Spec W5, `Quellenzeile` vor der Pegel-Leerzeile. Tests grün.
- [ ] **Schritt 3:** Commit `feat(wetter): Kommendes zuerst, eine Quellenzeile, Warnung ohne Versalien`.

### Aufgabe 6: Pegelkurve mit Achsen

**Files:** Modify `wetter/Verlaufslinie.tsx`, `wetter/Verlaufslinie.test.tsx`,
`wetter/PegelPaneel.tsx`, `theme/schriftgroesse.schuld.ts`.

**Interfaces (Produces):**

```ts
/** Runde Höhenlinien in cm innerhalb [unten, oben], zwei bis vier. Rein. */
export function hoehenlinien(unten: number, oben: number): number[];
```

`verlaufsPfad` liefert zusätzlich `fenster` und `unten`/`oben` der Skala. Props von
`Verlaufslinie` bleiben. `beschriftungsHoehen`, `verlauf-max`, `verlauf-min`, „−24 h“ und
`verlauf-ende` entfallen.

- [ ] **Schritt 1 (Tests):** `hoehenlinien(300, 340)` → `[300, 320, 340]` bzw. zwei bis vier runde
  Werte aus den Schritten 5, 10, 20, 50, 100, 200, 500 cm, alle im Bereich; waagrechte Reihe
  (Mindestspanne 20 cm) → zwei bis vier Linien (Review Focus 5); Bild: `verlauf-hoehenlinie` mit
  Text „3,00 m“ (aria-hidden); Zeitachse `diagramm-zeitachse` mit den Stunden 00/06/12/18 im
  Fenster; `verlauf-tageswechsel` genau bei 00 mit dem Tag; ein Punkt → Bild ohne Fehler;
  bestehende Tests zu Fenster, Mindestspanne, Prognose, Aussage und Ablesung bleiben (die Zeile zur
  jüngsten Zeit unten rechts entfällt).
- [ ] **Schritt 2:** Umsetzen: Höhe wächst mit der Breite (Muster `betreuung/Stufenlinie.tsx`,
  96–148 px), Meterangaben in einer Spalte links neben dem Bild, `stundenTicks(fenster, konv, 6)` +
  `Zeitachse`. `PegelPaneel`: Zeile als Flex mit Umbruch (Block fest etwa 240 px, Kurve füllt),
  Wasserstand in einer `datenwert`-Stufe statt `monoStil(28, 500)`, Schuld-Eintrag streichen.
  Tests und `theme/schriftgroesse.guard.test.ts` grün.
- [ ] **Schritt 3:** Commit `feat(pegel): Verlaufskurve groß, mit Höhenlinien und Zeitachse`.

### Aufgabe 7: Regel und Kommentare

**Files:** Modify `frontend/AGENTS.md` (neuer Abschnitt „Frontend — Wetter & Pegel (LLH-2421)“ vor
„Frontend — Keine Arbeitsplatzachse“), Kopfkommentare in `pages/WetterPegelPage.tsx`,
`wetter/WetterPaneele.tsx`, `wetter/PegelPaneel.tsx`, `wetter/wetterStand.ts`.

- [ ] **Schritt 1:** Abschnitt schreiben: Reihenfolge; Drei-Stunden-Blöcke samt Versatz; Marken nur
  nach DWD-Warnkriterien (Karte in `statusFarben.ts`), nie eigene Schwellen, nie Alarm oder Zähler;
  aktuelle Bedingungen ohne Bewertung; Quellenvermerk einmal je Seite und Pflicht; löst die
  Anforderungen „Reihenfolge der Modulseite“ und „3-h-Takt“ der eingefrorenen Spec
  `lage-wetter-pegel` ab. Kommentare verweisen auf „`frontend/AGENTS.md`, Wetter & Pegel“.
- [ ] **Schritt 2:** `mise exec -- pnpm -C frontend prettier --check AGENTS.md`; Verweise auf die
  alte Regel greppen (`LLH-1117`, „Reihenfolge der Modulseite“).
- [ ] **Schritt 3:** Commit `docs(frontend): Regel Wetter & Pegel, Kommendes zuerst`.

### Aufgabe 8: e2e, Handbuch, Design System

**Files:** Modify `frontend/e2e/wetter-pegel.spec.ts`, `frontend/e2e/gate1-ueberlauf.spec.ts`
(Stub), `frontend/e2e/doku-bilder/wetter-pegel.bilder.ts`,
`docs/anwender/kapitel/wetter-pegel.md`, Bilder unter `docs/anwender/bilder/wetter-pegel/`,
erzeugte Dateien unter `docs/design/design-system/project/`, ggf.
`frontend/scripts/design-system/previews.tsx`.

- [ ] **Schritt 1:** e2e auf `wetter-block`, neue Titel und Reihenfolge umstellen; Stub mit drei
  langen Marken in einem Block für Gate 1 bei 390 px (Review Focus 4). Lauf:
  `mise exec -- pnpm -C frontend exec playwright test e2e/wetter-pegel.spec.ts --trace off` und der
  Wetter-Durchgang aus `gate1-ueberlauf.spec.ts`.
- [ ] **Schritt 2:** Bilder-Spec: Literale mit Lage (Starkregen, Sturmböen), Wartepunkte und
  Paneelname „Amtliche Warnungen“; `mise exec -- pnpm doku:bilder --grep wetter-pegel` in
  `frontend/`; Bilder ansehen (hell und dunkel, ≤ 300 KB).
- [ ] **Schritt 3:** Kapitel `wetter-pegel.md` an den neuen Stand (Ablauf, Hintergrund, Wetter);
  `mise exec -- pnpm -C frontend vitest run src/hilfe/anwenderdoku.guard.test.ts`.
- [ ] **Schritt 4:** `mise exec -- pnpm -C frontend design-system`; erzeugte Ausgabe committen;
  `designSystem.guard.test.ts` grün.
- [ ] **Schritt 5:** Prüfliste Einsatztauglichkeit (`frontend/AGENTS.md`) an Fükw, Tablet, Handy,
  Tag und Nacht durchgehen (Skill `verify`), Befunde beheben.
- [ ] **Schritt 6:** Commits `test(e2e): …`, `docs(anwender): …`, `chore(design-system): …`.

### Aufgabe 9: Gates und PR

- [ ] **Schritt 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf, ohne `| tail`).
- [ ] **Schritt 2:** Bilder der Änderung (vorher/nachher) für PR und Meldung.
- [ ] **Schritt 3:** Push, PR gegen `alpha` mit Entwurf, Plan und Umsetzung; Zunder `review` mit
  `pr_url`.
