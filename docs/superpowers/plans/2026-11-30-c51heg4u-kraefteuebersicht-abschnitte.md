# Kräfteübersicht · Sicht nach Abschnitten (PR 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Kräfteübersicht zeigt die Einheiten wahlweise als Liste (PR 1) oder in Spalten je Einsatzabschnitt mit einer Karte je Einheit (Entwurf B).

**Architecture:** Eine reine Funktion verteilt die schon gefilterten Listenzeilen (`liste`, Sicht und Suche wirken also gleich) auf Abschnittsspalten nach dem wirksamen Abschnitt der Einheit. Ein Baustein zeichnet die Spalten als umbrechendes Raster; die Seite schaltet zwischen Liste und Abschnitten und merkt die Wahl je Gerät. Druck und Lagebericht bleiben unverändert.

**Tech Stack:** React 19, antd 6, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-c51heg4u-kraefteuebersicht-verstaendlich-design.md` (D1, D4, D8).

## Global Constraints

- UI-Texte erklären nie die Bedienung (`frontend/AGENTS.md`).
- Gesperrtes Personal: Kräfte „—“, nie 0 (LLH-1462).
- Raster `repeat(auto-fill, minmax(260px, 1fr))`, am Handy untereinander, nie quer rollen.
- Vorgabe „Liste“, Wahl je Gerät gemerkt (Muster `KlappBand`, `sichererSpeicher`).

## Review Focus

1. Untereinheit mit eigenem Abschnitt: eigene Karte in ihrer Spalte mit „unter <Obereinheit>“.
2. Einheit ohne (wirksamen) Abschnitt und „Ohne Einheit“: Spalte „Ohne Abschnitt“ am Ende.
3. Gefiltert: Spalten ohne Karte entfallen; ungefiltert stehen leere Abschnitte mit „keine Einheit“.
4. Abschnitte nicht freigegeben: alles in „Ohne Abschnitt“ wäre falsch → eine Spalte ohne Kopfzahlen-Behauptung, Sperrgrund steht ohnehin in der Werkzeugzeile.
5. Spaltenkopf zählt Kräfte nur über Wurzelkarten der Spalte (sonst doppelt über Untereinheiten).

---

### Task 1: `abschnittSpalten` (rein)

**Files:** Create `frontend/src/kraefte/meldebild/abschnittSpalten.ts`, Test `abschnittSpalten.test.ts`.

**Interfaces:**
- Produces: `abschnittSpalten(liste: readonly ListenZeile[], abschnitte: readonly { id: number; name: string; sortier: number; lagezustand?: AbschnittLagezustand | null }[], abschnittVon: (einheitId: number) => number | null, leereZeigen: boolean): AbschnittSpalte[]` mit `AbschnittSpalte { key: string; abschnittId: number | null; name: string; lagezustand: AbschnittLagezustand | null; karten: AbschnittKarte[]; einheiten: number; kraefte: StaerkeSumme | null; fahrzeuge: number }` und `AbschnittKarte { key: string; zeile: RasterZeile; unter: string | null }`.

- [ ] Tests: Reihenfolge nach `sortier`; Untereinheit im selben Abschnitt mit `unter`; abgestellte Einheit (eigener Abschnitt, Wurzel) mit `unter = abgestelltAus`; „Ohne Abschnitt“ am Ende samt „Ohne Einheit“; `leereZeigen` false lässt leere Spalten weg; Kräfte nur über Karten, deren Obereinheit nicht in derselben Spalte liegt.
- [ ] Implementieren, grün, Commit.

### Task 2: `AbschnittSicht` (Baustein)

**Files:** Create `frontend/src/kraefte/meldebild/AbschnittSicht.tsx`, Test `AbschnittSicht.test.tsx`.

**Interfaces:** Consumes Task 1, Zellen aus `einheitenSpalten.tsx` (`LageZelle`, `FahrzeugChips`, `KraefteZelle`, `RueckmeldungKurz`). Props: `spalten`, `ctx: EinheitenSpaltenKontext`, `gewaehlt: string | null`, `onOeffne(key)`.

- [ ] Tests: Spaltenkopf (Name, „n Einheiten · n Kräfte · n Fahrzeuge“, Kräfte „—“ ohne Personal); Karte zeigt Lage, Chips, Rückmeldung; Klick auf die Karte und auf den Namen (Knopf) öffnet; „unter …“ sichtbar; Kante in Rolle des ersten Hinweises.
- [ ] Implementieren: `section` je Spalte mit `aria-label`, Kartenkopf mit `EinheitZeichen` und Namensknopf (Tastaturweg), Klick auf die Karte außer auf Links/Knöpfe öffnet.

### Task 3: Seite, Doku, e2e

**Files:** Modify `frontend/src/pages/KraefteuebersichtPage.tsx`, Test `KraefteuebersichtPage.test.tsx`; `docs/anwender/kapitel/meldebild.md`; `frontend/e2e/doku-bilder/meldebild.bilder.ts`; neue e2e `frontend/e2e/kraefte-abschnitte.spec.ts`.

- [ ] Segmentleiste „Darstellung“ Liste | Abschnitte vor den Sichten, gemerkt unter `lfh:kraefte:darstellung`.
- [ ] Seitentest: Umschalten zeigt Spalten, Wahl überlebt Neurendern (Speicher), Suche wirkt in beiden.
- [ ] Doku: neuer Ablauf „Nach Abschnitten ansehen“ mit Bild `meldebild-abschnitte.png` (hell und dunkel).
- [ ] e2e: Abschnittsspalten mit Demo-Daten, Klick öffnet Seitenblick, 390 px ohne waagerechtes Rollen.
