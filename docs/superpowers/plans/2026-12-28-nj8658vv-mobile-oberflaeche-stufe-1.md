# Mobile Oberfläche, Stufe 1: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Am Handy steht auf jeder Listenseite der erste Eintrag höchstens bei 300 px und die Haupttaste unten beim Daumen.

**Architecture:** Der Hebel sind die gemeinsamen alten Bausteine (`EinsatzSeite`, `Datensicht`, `Kennzahlenband`), nicht 78 Seiten. Sie erfahren über `NeuerRahmenContext`, dass sie im neuen Rahmen am Handy stehen, und geben ihre Haupttaste per Portal in einen Platz des Rahmens. Ohne neuen Rahmen bleibt ihr Baum, wie er ist.

**Tech Stack:** React, TypeScript, antd, Vitest, Playwright; kein Backend.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md`

## Global Constraints

- Sichtbar nur im neuen Rahmen am Handy; nur Aufgabe 1 wirkt überall.
- „Am Handy“ ist `isAmHandy`: unter 768 px Breite oder unter 500 px Höhe.
- Erster Eintrag ≤ 300 px bei 390 × 844 und 360 × 800, Hand „hand“, ohne Alarm. Kein Seitwärtsrollen bei 360.
- Trefffläche: 48 px, mit Handschuh 72 px, auch quer.
- `lebenslinie/` kommt nur per `import()` ins Bündel: Alte Bausteine importieren daraus nichts.
- Bezeichner nach LFH-1312, UI-Texte deutsch. Keine Aufgabe braucht mehr Griffe als heute.
- `EinsatzSeite` behält genau eine `h1`, auch wenn sie nicht zu sehen ist.

## Review Focus

- Wechsel auf eine Seite ohne Haupttaste: Die alte Taste bleibt nicht unten stehen, „Als Nächstes“ kommt zurück (Aufgabe 2).
- Haupttaste gesperrt oder lädt: unten derselbe Zustand und derselbe Grund wie oben (Aufgabe 2).
- Filter gesetzt und zugeklappt, dann Seite verlassen und zurück: Der Text nennt ihn weiter (Aufgabe 4).
- Kein Schreibrecht: kein leerer Platz unten (Aufgabe 2).
- Drehen des Handys mit offenem Filter oder halb getippter Suche: Eingabe und Fokus bleiben (Aufgabe 4).

---

### Task 1: Fehler, die jede Oberfläche hat

**Files:** Modify `components/instrument/Zeitachseneintrag.tsx`, `pages/bereitstellungsraum/*.tsx`, `pages/MeldungenPage.tsx`, `pages/ChatPage.tsx`, `pages/uhs/UhsDetailPage.tsx` bzw. `components/EinsatzSeite.css`, `etb/`-Schnellerfassung, `pages/TiereDetailPage.tsx`. Test: die Vitest-Datei daneben, `e2e/handy-ueberlauf.spec.ts` (neu).

**Interfaces:** Produces `e2e/handy-ueberlauf.spec.ts` mit der Liste `SEITEN`, die Task 8 weiterbenutzt.

- [x] **Step 1:** `handy-ueberlauf.spec.ts`: je Seite bei 360 und 390 px in alter und neuer Oberfläche `scrollWidth - clientWidth <= 0`; dazu „keine Taste liegt über dem Meldungstext“ (Rechtecke schneiden sich nicht) für Lagemeldungen; quer 844 × 390 dasselbe für Art, Zeit und Haken im Tagebuch und für Pfad und Name der Hilfsstelle.
- [x] **Step 2:** Lauf: rot an genau den gemessenen Stellen (Bereitstellungsräume, Meldungen 360, Chat, Lagemeldungen, Tagebuch quer, Hilfsstelle quer).
- [x] **Step 3:** Jede Ursache einzeln beheben. Lagemeldungen: `aktionen` stehen in `Zeitachseneintrag` am Handy unter dem Text in voller Breite; Verfasser und Weg bleiben rechts oben. `useForm is not connected` in der Tierakte an der Ursache beheben.
- [x] **Step 4:** Lauf grün; Vitest der berührten Ordner grün. Commit `fix(handy): …`.

### Task 2: Haupttaste unten beim Daumen

**Files:** Modify `einsatz/neuerRahmen.ts`, `components/useViewport.ts` (nimmt `isAmHandy` auf), `components/EinsatzSeite.tsx`, `lebenslinie/rahmen/{Rahmen.tsx,Rahmen.css,useWeichen.ts}`, alle Seiten mit `type="primary"` in `aktionen`.

**Interfaces:** Produces
- `NeuerRahmen.handy: { hauptPlatz: HTMLElement | null; titel: string | undefined } | null` (null, wenn nicht am Handy)
- `useHandyRahmen(): NeuerRahmen['handy']` in `einsatz/neuerRahmen.ts`
- `EinsatzSeite`-Prop `haupt?: ReactNode` — die eine Haupttaste; `aktionen` trägt keine mehr.

- [x] **Step 1:** Eigener `refactor`-Commit: Haupttaste je Seite aus `aktionen` nach `haupt`. Ohne `useHandyRahmen()` rendert `EinsatzSeite` `{aktionen}{haupt}` in derselben Reihe und Reihenfolge wie bisher; die Dev-Warnung meldet jetzt auch eine Haupttaste in `aktionen`. Stand sie vorn, bleibt sie vorn.
- [x] **Step 2:** Tests: `haupt` steht im Portalplatz und nicht im Kopf; gesperrt und ladend gleich; nach dem Wechsel auf eine Seite ohne `haupt` ist der Platz leer; ohne `haupt` steht „Als Nächstes“ da.
- [x] **Step 3:** `Unten` bekommt `.ll-rahmen-haupt` in der Reihe der Zeitlinie, links von „Eintragen“; ist er belegt, blendet CSS (`:has(> .ll-rahmen-haupt:not(:empty))`) die Zeitlinie aus. Quer steht er vor „Eintragen“ in der Bereichsreihe. Mit Handschuh hochkant gibt es heute keine Zeitlinie: dort eigene Reihe, dafür fällt oben eine weg.
- [x] **Step 4:** Browsertest: Taste liegt im unteren Drittel, Höhe ≥ 48 bzw. 72 px, verdeckt keine Quittung. Commit `feat(lebenslinie): …`.

### Task 3: Ein Kopf statt zwei

**Files:** Modify `components/EinsatzSeite.tsx`, `components/EinsatzSeite.css`, `lebenslinie/rahmen/Rahmen.tsx`.

- [x] **Step 1:** Tests mit `useHandyRahmen()`: Ist `titel === handy.titel`, ist die `h1` nur für Vorlesegeräte da; sonst (Akte) steht sie sichtbar in einer Zeile. Meta und Stand teilen sich eine Zeile mit `weitere` und `aktionen`; kein Umbruch durch eintreffende Meta.
- [x] **Step 2:** Umsetzen. Der Ortspfad bleibt am Handy der Rückweg, auch quer; auf Seiten der ersten Ebene entfällt er. `CLS` beim Laden 0 (`lagebild-cls-schmal`-Muster).
- [x] **Step 3:** Lauf grün, Commit.

### Task 4: Eine Taste „Filter“

**Files:** Create `components/FilterBereich.tsx`, `components/FilterBereich.test.tsx`. Modify `components/Datensicht.tsx`.

**Interfaces:** Produces
```ts
interface FilterBereichProps {
  name: string;                       // zugänglicher Name
  suche?: ReactNode;                  // bleibt immer sichtbar
  gesetzt: readonly { text: string; onAufheben: () => void }[];
  children: ReactNode;                // Filter, Sortieren, Ansicht
  className?: string; style?: CSSProperties;
}
```
- [x] **Step 1:** Tests: ohne Handy-Rahmen stehen `suche` und `children` im selben Behälter wie bisher; am Handy stehen Suche und `FilterKnopf` („Filter“ bzw. „Filter (n)“) in einer Zeile, `children` erst nach dem Druck; jede gesetzte Wahl steht als Text mit Taste „… aufheben“; Drehen behält Fokus und Text der Suche.
- [x] **Step 2:** Umsetzen; `Datensicht` nutzt es für Suche, Sortieren und Kartenfilter. Wo die Seite `wahlenVerborgen` steuert (Betroffene, Fahrzeuge), bleibt es bei deren einer Taste: nie zwei „Filter“.
- [x] **Step 3:** Lauf grün (`Datensicht.test.tsx`, `datensicht-schmal`, `betroffene-*`), Commit.

### Task 5: Seiten mit eigener Filterleiste

**Files:** Modify `pages/{Lagemeldungen,Meldungen,Nachforderungen,Erinnerungen,Material,Schaeden,Tiere,Verpflegung,Infotelefon,Einsatzabschnitte}Page.tsx`, `auftraege/{AuftraegeListe,BefehlListe,EmpfaengerFilter}.tsx`, `etb/EtbFilterleiste.tsx`.

**Interfaces:** Consumes `FilterBereich`.

- [x] **Step 1:** Je Seite ein Test: am Handy genau eine Taste „Filter“, die Suche sichtbar, ein gesetzter Filter als Text aufhebbar.
- [x] **Step 2:** Umstellen. Ein Umschalter, der die Fläche wechselt (Aufträge/Befehle, Reiter), ist kein Filter und bleibt. „Alle als gesehen markieren“ bleibt ein Griff: Sie steht am Handy in der Zeile von Anzahl und Stand (`aktionen`), nicht unter `weitere`.
- [x] **Step 3:** Lauf grün, Commit.

### Task 6: Zahlen in einer Zeile

**Files:** Modify `components/instrument/Kennzahl.tsx`, `theme/sprache.css`.

- [x] **Step 1:** Tests am Handy: Jede Kennzahl steht als „Zahl Wort“, das Band ist eine Zeile und bricht nie in eine zweite; passt es nicht, rollt nur das Band, sichtbar angeschnitten; Alarm und Achtung tragen weiter Kante und Wort; `laden` und `fehler` wie bisher unterscheidbar; ein Ziel hat 48 bzw. 72 px.
- [x] **Step 2:** Umsetzen. Ausgenommen sind Bänder, die der Inhalt der Seite sind (Wetter, Kräfteverlauf, Lage-Dashboard): Sie setzen `alsInhalt`.
- [x] **Step 3:** Lauf grün, Commit.

### Task 7: Tabellen werden Listen

**Files:** Modify `betreuung/BezirkTabelle.tsx`, `betreuung/StellenBlock.tsx`, `pages/gefahren/GefahrenMatrix.tsx`.

- [x] **Step 1:** Beide Listen erzwingen `form="tabelle"` und haben schon eine `karte`. `Datensicht` nimmt am Handy im neuen Rahmen den Kartenzweig auch bei `form="tabelle"`; Test je Liste: keine `ant-table-body`, jede Karte trägt Name, Stand und das Aufklappen der Meldungen. Fehlt der Karte eine Handlung der Tabelle, kommt sie dazu.
- [x] **Step 2:** Gefahren am Handy: je Gefahr eine Zeile mit den betroffenen Schutzgütern als Text, Druck öffnet dieselbe Bearbeitung wie heute die Zelle; Griffe zählen und im Test festhalten.
- [x] **Step 3:** Lauf grün, Commit.

### Task 7b: Keine farbigen Balken, keine Großbuchstaben (Nachtrag, Vorgabe vom 29.12.2026)

**Files:** Create `theme/randkante.ts`, `theme/randkante.guard.test.ts`, `e2e/lebenslinie-ohne-balken.spec.ts`. Modify alle Stellen mit einer farbigen Kante an nur einer senkrechten Seite, `theme/sprache.css`.

Gilt im neuen Rahmen auf allen Größen, auch in Dialogen und Blättern; alter Rahmen, Druck, Gerätehülle und Großbild bleiben gleich.

- [x] **Step 1:** Eine Quelle für Kante und Großbuchstaben mit Rückfall auf den bisherigen Wert; der Rahmen schaltet sie an `<html>`.
- [x] **Step 2:** Was der Balken sagte, steht als Zeichen und Wort da, wo es drängt auf getönter Fläche; „Achtung“ trägt ◆ statt ▮.
- [x] **Step 3:** Wächter im Quelltext (Ausnahmen mit Grund) und an den berechneten Stilen je Seite bei 390 und 1440, Regel in `lebenslinie/AGENTS.md`, Commit.

### Task 7c: Ruhige Gestalt an den gemeinsamen Bausteinen (Nachtrag)

**Files:** Create `components/instrument/kette.tsx`, `e2e/gestalt-kern.ts`. Modify `components/instrument/{Kennzahl,Paneel,MetaZeile,Datenraster}.tsx`, `kommunikation/KommKarte.tsx`, `betreuung/{StellenBlock,BezirkTabelle}.tsx`, `verpflegung/ZeitfensterKarte.tsx`.

- [x] **Step 1:** Zahl und Wort lesen sich als Satz, keine Riesenzahl; kein Kasten im Kasten; keine Mittelpunkte zwischen Angaben.
- [x] **Step 2:** Karten der Betreuungsstellen und Bezirke am Handy deutlich niedriger, „Verlauf“, „Belegung melden“ und Menü in einer Reihe.
- [x] **Step 3:** Der Wächter aus 7b misst die neuen Verbote mit; was Stufe 2 und 3 umbauen, steht dort in `OFFEN`. Commit.

### Task 8: Messen, Regeln, Bilder, PR

**Files:** Create `e2e/lebenslinie-handy-seiten.spec.ts`. Modify `frontend/AGENTS.md`, `lebenslinie/AGENTS.md`, `docs/anwender/` (Kapitel zur neuen Oberfläche).

- [ ] **Step 1:** Spec über alle Listenseiten mit Demo-Daten: erster Eintrag ≤ 300 px bei 390 × 844 und 360 × 800, gemeldet mit Seite und Wert. Rote Seiten beheben, die Schwelle nicht heben.
- [ ] **Step 2:** Aufnahme aller 42 Seiten wie in der Bestandsaufnahme; jede Seite ansehen, Werte vorher und nachher als Tabelle in den PR.
- [ ] **Step 3:** Regeln je einmal in die Bereichsdatei: `haupt`, `FilterBereich`, `alsInhalt`, Messziel.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e`, Review durch einen Agenten, PR gegen `alpha` mit Label `voll`.
