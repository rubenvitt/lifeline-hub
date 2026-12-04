# LLH-2421 · Wetter & Pegel lesbar machen — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/x110yxvo7cn2mnjw6eufhys8 (Epic LLH-2254, aus LLH-2280)

Mockup vorher/nachher: `docs/design/2026-12-04-wetter-pegel/entwurf.html`
(veröffentlicht: https://claude.ai/artifact/HzJz4JXcovZyT8Z1B8vutm). Bild „vorher“:
`docs/design/2026-12-04-wetter-pegel/vorher/wetter-pegel.dunkel.png`.

## Freigabe

Ruben hat den Entwurf am 04.12.2026 in Zunder freigegeben und alle zwölf vorgelegten
Entscheidungen bestätigt (unten 10–19 sowie Warnzeitraum im Unwetter-Hinweis und Umschalter bei
reiner Überschrift).

## Abstimmung

Ruben hat den Lösungsweg am 04.12.2026 in Zunder gewählt: **Reihenfolge A „Kommendes zuerst“**,
**Hervorhebung A „Balken und DWD-Marke“**, **eine Zeile = drei Stunden zusammengefasst**,
**Pegel-Kennwerte später als Folgeaufgabe**. Die neun Punkte „mache ich so, wenn du nichts dazu
sagst“ blieben ohne Einwand; sie stehen unten je Stelle und noch einmal unter „Eigene
Entscheidungen“.

## Ziel

Wer die Seite öffnet, soll in der ersten Schirmhöhe sehen, was kommt: welche Warnung gilt, wann es
wie stark regnet und stürmt. Werte stehen unter Spaltenköpfen, Auffälliges ist markiert, die Kurve
eines Pegels ist ablesbar, Fachwörter der Quellen stehen nicht mehr im Weg.

**Nicht-Ziele:** kein neues Wire-Feld, keine neue Route (im Backend ändert sich nur das
Abruffenster der Vorhersage, siehe W1); keine Meldestufen am Pegel (die
Quelle liefert keine); keine Kennwerte MHW/MNW (Folgeaufgabe); kein neuer Alarm, kein Zähler, kein
Eintrag in der Alarmzone; keine eigenen Schwellen; Lagebild, Lagemonitor und Lagevortrag bleiben,
wie sie sind.

**Was nicht passieren darf:** Eine Marke der Vorhersage wird als amtliche Warnung gelesen. Eine
Teilsumme sieht aus wie eine Summe. Eine fehlende Zahl sieht aus wie 0.

## Rahmen

- Fast reines Frontend. Die Vorhersage kommt schon stündlich; nur die Anzeige dünnt heute aus
  (`dreiStundenTakt`). Der Abruf holt 25 Einträge ab der vollen Stunde **des Abrufs**
  (`src/wetter/abruf.rs`, `vorhersage_url`) und lebt 30 min im Zwischenspeicher. Nach jedem
  Stundenwechsel fehlt deshalb bis zum nächsten Abruf der Eintrag `h + 24` der Anzeige.
- Bright Sky (`https://api.brightsky.dev/openapi.json`, gelesen 04.12.2026): `precipitation`,
  `precipitation_probability`, `wind_speed`, `wind_gust_speed` und `wind_direction` eines Eintrags
  zum Zeitpunkt T beschreiben die **Stunde vor T**; `temperature` gilt **zum Zeitpunkt T**. Die
  heutige Liste zeigt den Eintrag T als „Stunde T“ und liegt damit bei Regen und Wind eine Stunde
  daneben.
- Zeit nur über `anzeige/zeitDarstellung.ts` (LLH-2278): `datum`, `stunde`, `uhrzeit`,
  `tagUndUhrzeit`. Keine neue Rolle.
- `frontend/AGENTS.md`: Statusvertrag (Karten in `theme/statusFarben.ts`, Farbe nie ohne Wort),
  Mono nur für Zahl und Zeit (ADR-0094), Abstände aus dem Raster (ADR-0067), Diagramme nur aus
  `components/instrument/diagramm/` (ADR-0139), Gate 1 (kein Querrollen des Dokuments bei 1366,
  1024 und 390 px), Kürzel nur eingeführt oder auf derselben Fläche erklärt.
- Der DWD verlangt den Vermerk „Datenbasis: Deutscher Wetterdienst“ je Seite, nicht je Paneel
  (Spec `lage-wetter-pegel`).

## Ansätze

**Reihenfolge.** A (gewählt): Warnungen, Vorhersage, Pegel, aktuelle Bedingungen. B: Pegel bleibt
direkt nach den Warnungen (Regel aus LLH-1117), nur Vorhersage und Messwerte tauschen. Verworfen,
weil die Vorhersage am Handy dann erst nach zwei Schirmhöhen kommt; der Pegel bleibt in A über den
Messwerten und damit weiter vor allem, was nur den Jetzt-Zustand zeigt.

**Hervorhebung.** A (gewählt): Mengenbalken und eine Marke mit Wort, wo ein Stundenwert ein
veröffentlichtes Warnkriterium des DWD erreicht. B: nur Balken, die Seite bewertet nichts (LFH-864).
C: nur Tabelle. A löst „nichts ist hervorgehoben“ wirklich und erfindet dabei keine Schwelle: die
Kriterien sind die des DWD, mit Quelle im Code. Die Einsatzgrenzen eines Geräts (Grund für LFH-864)
bleiben außen vor.

**Zeile.** Drei Stunden zusammengefasst (gewählt) statt Wert jeder dritten Stunde: keine Spitze
fällt zwischen zwei Zeilen.

**Tabelle.** Schlichte HTML-Tabelle im Paneel statt antd-`Table`: acht Zeilen, nichts zu sortieren,
filtern oder umzuschalten; die Pflichten der Vergleichstabelle (Spaltenschalter, klebender Kopf)
hätten hier keinen Nutzen. Vorbild: `admin/BereitschaftUebersicht.tsx`.

**Pegel-Kennwerte.** Später (gewählt): MHW/MNW brauchen einen neuen Abruf bei PEGELONLINE und ein
Wire-Feld; MHW ist außerdem keine Meldestufe (LFH-881) und braucht eine eigene Beschriftungsfrage.

## Die Stellen und ihre Auflösung

### W5 · Das Kommende steht unten → neue Reihenfolge

Die Seite wird einspaltig, jedes Paneel in voller Breite:

1. Hinweis „ohne Einsatzort“ (wie heute, nur wenn er gilt)
2. **Amtliche Warnungen**
3. **Vorhersage 24 h**
4. **Pegel** (nur wenn am Einsatz festgelegt)
5. **Aktuelle Bedingungen**
6. Quellenzeile
7. Pegel als eine Zeile (`PegelLeerzeile`), wenn keiner festgelegt ist

Unverändert: „festgelegt“ ist die Entscheidung am Einsatz, nicht die Pegelliste; der Zuschnitt
hält, solange die Seite offen ist (ein währenddessen festgelegter Pegel erscheint an der Stelle der
Zeile, ganz unten); Kopf-Meta und Nebenweg „Pegel festlegen“.

**Aktuelle Bedingungen** werden ein flaches Band: die vier Kennzahlen (Temperatur, Wind, Böen,
Niederschlag) in einer Reihe (`Kennzahlenband` ohne feste Spaltenzahl: vier nebeneinander am Fükw
und Tablet, zwei am Handy), darunter die übrigen sechs Werte im `Datenraster` wie heute. Inhalt und
Wortlaut der Werte bleiben.

### W1 · Vorhersage als Textzeilen → Tabelle aus Drei-Stunden-Blöcken

**Blöcke.** `h` ist die laufende volle Stunde. Acht Blöcke `[h + 3k, h + 3k + 3)`, k = 0 … 7. Für
einen Block mit Beginn T:

| Spalte | Wert | aus den Einträgen |
| --- | --- | --- |
| Zeit | „19–22“ (`stunde` von T und T + 3 h) | — |
| Temperatur, °C | Wert zu Beginn | T |
| Regen, mm in 3 h | Summe | T + 1 h, T + 2 h, T + 3 h |
| Wahrscheinlichkeit, % | höchster Wert | T + 1 h, T + 2 h, T + 3 h |
| Wind, aus · km/h | Richtung und Mittelwind der ersten Stunde | T + 1 h |
| Böen, km/h, stärkste | höchster Wert | T + 1 h, T + 2 h, T + 3 h |
| Warnkriterium | Marken, siehe unten | alle Stunden des Blocks |

- **Abruffenster:** `vorhersage_url` holt 27 h statt 24 h (28 Einträge, eine Zeile und ihr Test).
  Damit liegen auch nach einem Stundenwechsel alle acht Blöcke vollständig vor. Das Wire-Format
  bleibt; die Anzeige nimmt weiter nur die ersten acht Blöcke.
- **Fehlt ein Stundenwert mitten in der Reihe** (Feld leer), steht in der Summe oder im Höchstwert
  des Blocks ein Strich (nie 0, nie eine Teilsumme).
- **Fehlen am Ende der Reihe Einträge** (alter Abruf bei gestörter Quelle), entfallen die Blöcke,
  denen ein Eintrag fehlt; die Tabelle wird kürzer und die Fußzeile nennt ihre Stunden.
- **Tag als Zwischenzeile** über dem ersten Block und über dem ersten Block jedes weiteren Tags:
  „Heute 04dez26“, „Morgen 05dez26“ (Wort + `datum`). Ein Block über Mitternacht („22–01“) steht
  unter dem Tag seines Beginns. „040000“ gibt es nicht mehr.
- **Einheiten im Spaltenkopf**, in der Zelle nur die Zahl (Mono, rechtsbündig bzw. vor dem Balken).
- **Fußzeile** über die gezeigten Blöcke: „24 h“, Regensumme, stärkste Böe mit ihrem Block
  („71 · 01–04“). Zeigt die Tabelle weniger als acht Blöcke, nennt die Fußzeile deren Stunden
  („18 h“). Enthält eine Blocksumme einen Strich, steht auch in der Fußzeile ein Strich.
- **Balken** in den Spalten Regen und Böen: ein waagrechter Strich hinter der Zahl auf **fester
  Skala** (voll bei 40 mm in 3 h bzw. 120 km/h), in Textfarbe, `aria-hidden` (die Zahl steht
  daneben). Fest, damit ein Balken an jedem Tag dasselbe bedeutet; er bewertet nichts. Die Balken
  sind Zellschmuck einer Tabelle, kein Diagramm im Sinn von ADR-0139 (kein eigenes Bild, keine
  Ablesung).
- **Zugänglichkeit:** `<table aria-label="Vorhersage je drei Stunden">`, Spaltenköpfe
  `<th scope="col">`, die Zeit je Zeile als `<th scope="row">`, Tageszeilen als
  `<th scope="colgroup" colspan>`. Die Tabelle liegt in einem Rahmen mit `overflow-x: auto`; bei
  1366, 1024 und 390 px passt sie ohne Rollen.
- **Handy (< `md`):** dieselbe Tabelle mit sechs schmalen Spalten (Zeit, °C, mm, %, Wind, Böen),
  Kopf zweizeilig gekürzt, Balken als Strich unter der Zahl, die Marken des Blocks in einer eigenen
  Zeile darunter (`colspan`).
- Kopf des Paneels: „Vorhersage 24 h“, Meta „Station Bremen, 4,2 km · Stand 1930“ (die Station
  wandert aus dem Fuß in den Kopf, in der Folge von `standMeta` wie bei den aktuellen Bedingungen),
  an jeder Breite.

**Marken (Warnkriterium).** Quelle: DWD, Warnkriterien
(https://www.dwd.de/DE/wetter/warnungen_aktuell/kriterien/warnkriterien.html, gelesen 04.12.2026).
Geprüft wird je **Stundenwert**; je Block und Größe erscheint höchstens eine Marke, die höchste
erreichte.

| Größe | Stundenwert | Wort | Stufe DWD | Ton |
| --- | --- | --- | --- | --- |
| Böen | über 50 km/h | Windböen | 1 | `achtung` |
| | ab 65 km/h | Sturmböen | 2 | `achtung` |
| | ab 90 km/h | Schwere Sturmböen | 2 | `achtung` |
| | ab 105 km/h | Orkanartige Böen | 3 | `alarm` |
| | ab 120 km/h | Orkanböen | 3 | `alarm` |
| Regen in 1 h | ab 15 mm | Starkregen | 2 | `achtung` |
| | über 25 mm | Heftiger Starkregen | 3 | `alarm` |
| | über 40 mm | Extrem heftiger Starkregen | 4 | `alarm` |
| Temperatur | unter 0 °C | Frost | 1 | `achtung` |
| | unter −10 °C | Strenger Frost | 2 | `achtung` |

- Ton wie `dwdWarnstufe`: Stufe 1–2 `achtung`, Stufe 3–4 `alarm`; immer mit Wort (`Status` mit
  `wort`). Die Zuordnung steht als eigene Karte in `theme/statusFarben.ts` (drei reine Funktionen
  Wert → `StatusDarstellung | null`, Vorbild `capSchwereVon`), mit der Quelle im Kommentar.
- Verglichen wird der Wert in der Genauigkeit, in der die Seite ihn zeigt (Böen auf ganze km/h,
  Regen und Temperatur auf eine Nachkommastelle gerundet), damit Zahl und Marke sich nie
  widersprechen. „Über 50“ heißt: 50 km/h trägt keine Marke, 51 trägt „Windböen“ (der DWD
  schreibt „> 50 km/h“); die übrigen Böenstufen beginnen mit ihrem unteren Wert (65, 90, 105,
  120).
- Nicht geprüft: die Kriterien über 6, 12 und 24 Stunden (Dauerregen, Starkregen in 6 h) und
  „extreme Orkanböen“ (gilt nur überörtlich). Das bleibt Sache der amtlichen Warnung darüber.
- Die Temperatur der Frost-Marke kommt aus den Einträgen T, T + 1 h, T + 2 h (Wert zum Zeitpunkt).
- Marken sortiert: `alarm` vor `achtung`.
- Unter der Tabelle steht ein Satz: „Marke: ein Stundenwert der Vorhersage erreicht ein
  Warnkriterium des Deutschen Wetterdienstes. Das ist keine amtliche Warnung.“ Der Spaltenkopf
  heißt „Warnkriterium“ (kein Kürzel).
- Kein Alarm, kein Zähler im Seitenkopf, kein Eintrag in Alarmzone, Lagebild oder Lagevortrag.

### W2 · Pegelkurven klein, keine Meldestufen → große Kurve mit Achsen

- **Meldestufen:** bleiben weg. PEGELONLINE liefert am Messwert keine; die Meldestufen der Länder
  hängen an der Kartenebene „Hochwasser“ und sind keiner Station zugeordnet. Kennwerte MHW/MNW als
  Bezugslinien: Folgeaufgabe LLH-2461.
- **Zeile eines Pegels:** links der Block wie heute (Name · Gewässer, Wasserstand, Trend, Stand,
  Prognose), rechts die Kurve über die restliche Breite; unter `md` steht die Kurve unter dem
  Block.
- **Kurve** (`wetter/Verlaufslinie.tsx`, weiter aus dem Diagramm-Baukasten):
  - wächst mit der Breite im festen Seitenverhältnis bis zu einer Höchsthöhe (Muster
    `betreuung/Stufenlinie.tsx`); etwa 130–160 px hoch statt 60;
  - **Höhenlinien** in runden Schritten mit Meterangabe am linken Rand („3,00 m“), zwei bis vier
    Linien;
  - **Zeitachse** in Sechs-Stunden-Schritten nach der Uhr (`stundenTicks(…, 6)`, `Zeitachse`), am
    Tageswechsel eine senkrechte Rasterlinie mit dem Tag (`datum`);
  - **Prognose** wie heute gestrichelt mit „Prognose 3,35 m“;
  - Linie in Textfarbe, Endmarke am jüngsten Punkt, Ablesung mit Zeiger und Pfeiltasten wie heute.
- Die Beschriftungen „Höchst-/Tiefstwert rechts“ und „−24 h“ entfallen (die Achsen tragen das);
  die Zeit der jüngsten Messung steht als „Stand …“ im Block links.
- Unverändert und weiter im Test gepinnt: festes 24-h-Fenster bis zum jüngsten Punkt,
  Mindestspanne 20 cm, die Prognose zieht die Spanne mit, ein Bild mit Aussage.
- Der Wasserstand im Block nimmt eine Stufe der Schriftskala statt `monoStil(28, 500)`; der Eintrag
  `wetter/PegelPaneel.tsx` verlässt `theme/schriftgroesse.schuld.ts`.

### W3 · Warnungszeiten und Versalien

- **Zeitraum** (`warnZeitraum`, Standardweg): Liegt Beginn oder Ende nicht am heutigen Tag, tragen
  **beide** Enden den Tag (`tagUndUhrzeit`): „seit 041657 · bis 050457“. Liegen beide heute, trägt
  keines den Tag (`uhrzeit`): „seit 1657 · bis 2330“. „bis auf Weiteres“ bleibt. Das gilt damit
  auch für den Unwetter-Hinweis der Alarmzone (`wetter/unwetter.ts`). Der Lagevortrag übergibt
  seine eigene Zeitform (DTG) und bleibt unverändert.
- **DWD-Überschrift** („Amtliche WARNUNG vor DAUERREGEN“): entfällt in der Zeile. Sie steht als
  erster Satz im aufgeklappten Wortlaut, unverändert geschrieben (amtlicher Text). Die Zeile zeigt
  Stufe (Marke mit Wort), Ereignis in Titelschreibung, Zeitraum.
- Hat eine Warnung nur die Überschrift und sonst keinen Text, bekommt sie trotzdem den Umschalter,
  damit nichts Amtliches verschwindet.
- Paneeltitel **„Amtliche Warnungen“** statt „Warnungen (DWD)“. Die Kopf-Meta der Seite zählt
  weiter „2 Warnungen“.

### W4 · Quellenjargon

- **Eine Quellenzeile am Seitenende**, immer sichtbar: „Datenbasis: Deutscher Wetterdienst,
  bezogen über Bright Sky“; mit Pegel-Paneel dazu „ · Wasserstände: PEGELONLINE“.
- Die drei Paneelfüße entfallen, mit ihnen „SYNOP“, „MOSMIX“ und das Wort „Messung“ im Fuß. Dass
  die aktuellen Bedingungen gemessen sind, sagt weiter die Meta „Station … · Messung 1920“.
- Station und Entfernung stehen im Kopf des jeweiligen Paneels. Die Herkunftsangabe eines
  ergänzten Werts („Station Hameln, 12,1 km“) bleibt am Wert.

## Regeln, die sich ändern

1. **Reihenfolge der Modulseite** (bisher Spec `lage-wetter-pegel`, LLH-1117: Warnungen, Pegel,
   Bedingungen, Vorhersage) → Warnungen, Vorhersage, Pegel, Bedingungen.
2. **„Vorhersage im 3-h-Takt“** (dieselbe Spec) → Drei-Stunden-Blöcke mit Summe und Höchstwert.
3. **„Keine Bewertung der Werte“** (LFH-864) gilt weiter für die aktuellen Bedingungen und für
   jede eigene Schwelle. Neu erlaubt: die Marke nach den Warnkriterien des DWD in der Vorhersage,
   mit Wort, ohne Alarm.
4. **Quellenvermerk** je Seite einmal statt je Paneel.

`openspec/` ist eingefroren und wird nicht angefasst. Die geltende Fassung kommt als neuer
Abschnitt „Wetter & Pegel (LLH-2421)“ in `frontend/AGENTS.md`, mit dem Satz, dass er die genannten
Anforderungen der Spec `lage-wetter-pegel` ablöst. Die Kopfkommentare von `WetterPegelPage.tsx`,
`WetterPaneele.tsx` und `PegelPaneel.tsx` verweisen danach dorthin.

## Wo Mockup und Dokument abweichen

Es gilt das Dokument: Spaltenkopf „Warnkriterium“ (Mockup: „Warnkriterium DWD“), Quellenzeile
„PEGELONLINE“ ohne „(WSV)“, Zeitachse der Kurve nach der Uhr (00, 06, 12, 18; im Mockup ab
Fensterbeginn gezählt), Station im Kopf auch am Handy.

## Was sich mitändert

- **Backend:** `src/wetter/abruf.rs` (`vorhersage_url`, 27 h) mit seinem URL-Test.
- **Tests:** `pages/WetterPegelPage.test.tsx` (Reihenfolge, Vorhersagezeilen, Quellenvermerk
  einmal), `wetter/AktuellPaneel.test.tsx` (Fuß, Band), `wetter/Verlaufslinie.test.tsx`
  (Beschriftungen, Achsen), neue Tests für Blockbildung, Marken und Warnzeitraum;
  `e2e/wetter-pegel.spec.ts`, `e2e/gate1-ueberlauf.spec.ts`, Bilder-Spec
  `e2e/doku-bilder/wetter-pegel.bilder.ts`.
- **Handbuch:** Kapitel `docs/anwender/kapitel/wetter-pegel.md` (Ablauf Schritte 2–4, Hintergrund
  „Wetter vorn, Pegel nach Entscheidung“ und „Wetter“) und seine Bilder
  (`pnpm doku:bilder --grep wetter-pegel`). Die Literale der Bilder-Spec bekommen eine Lage, in der
  Marken und Balken zu sehen sind.
- **Design System:** neue Karte in `statusFarben.ts` → `pnpm -C frontend design-system` und die
  erzeugte Ausgabe mitcommitten; nach dem Merge das Artefakt neu veröffentlichen.
- **Prüfliste Einsatztauglichkeit** für die umgebaute Seite (Fükw, Tablet, Handy; Tag und Nacht).
- **Folgeaufgabe** LLH-2461 (angelegt 04.12.2026): Kennwerte von PEGELONLINE (MHW/MNW) als
  Bezugslinien der Kurve.

## Eigene Entscheidungen

Aus der Abstimmung (ohne Einwand):

1. Tag als Zwischenzeile, darunter nur Stunden.
2. Warnzeitraum: beide Enden mit Tag, sobald er über heute hinausreicht, sonst keines.
3. DWD-Überschrift nur im aufgeklappten Wortlaut.
4. Eine Quellenzeile am Seitenende, ohne SYNOP und MOSMIX; Paneel heißt „Amtliche Warnungen“.
5. Pegelkurve über die Zeilenbreite mit Höhenlinien, Zeitachse und Tageswechsel.
6. Aktuelle Bedingungen als flaches Band.
7. Schlichte Lesetabelle, am Handy sechs Spalten und Marken in eigener Zeile.
8. Ohne festgelegten Pegel bleibt er eine Zeile am Seitenende; der Zuschnitt hält.
9. Die Regel steht künftig in `frontend/AGENTS.md`; Kapitel und Bilder ziehen mit.

Beim Schreiben dazugekommen:

10. Der Abruf der Vorhersage holt 27 h statt 24 h, damit die Tabelle auch kurz nach einem
    Stundenwechsel volle 24 h zeigt. Das ist die einzige Backend-Änderung.
11. Regen, Wahrscheinlichkeit und Böen eines Blocks kommen aus den drei Einträgen **nach** dem
    Blockbeginn, weil Bright Sky sie für die Stunde vor dem Zeitstempel angibt; die Temperatur aus
    dem Eintrag zum Blockbeginn.
12. „Wind zu Beginn“ ist der Mittelwind der ersten Stunde des Blocks.
13. Fehlt ein Stundenwert mitten in der Reihe, zeigt die Summe oder der Höchstwert einen Strich;
    fehlen Einträge am Ende, entfällt der Block.
14. Balkenskala fest: 40 mm in 3 h, 120 km/h.
15. An den Grenzen 25 und 40 mm gehört der Grenzwert zur niedrigeren Stufe („über 25“, „über 40“,
    wie der DWD „> 40“ schreibt). Windböen erst über 50 km/h, die übrigen Böenstufen ab ihrem
    unteren Wert. Verglichen wird der gerundete, angezeigte Wert.
16. Geprüft werden nur Kriterien, die an einem Stundenwert hängen; Dauerregen und „extreme
    Orkanböen“ nicht.
17. Frost und strenger Frost sind dabei (in der Rückfrage genannt); in Frostnächten trägt dann
    jede Zeile die Marke.
18. Der Satz unter der Tabelle grenzt die Marke von der amtlichen Warnung ab.
19. Die Quellenzeile nennt PEGELONLINE nur, wenn das Pegel-Paneel steht.

## Dem Umsetzenden überlassen

Schnitt der Dateien (etwa `wetter/vorhersageBloecke.ts` für die reine Blockbildung, eigenes
Paneel-Modul für die Tabelle), Bezeichner nach der Sprachregel, `data-lfh`-Namen (`wetter-stunde`
wird zum Block und darf umbenannt werden, die e2e-Suite zieht mit), genaue Spaltenbreiten,
Höhe und Schrittweite der Kurve, die Stufe der Schriftskala für den Wasserstand, ob die
Höhenlinien-Schritte in `Verlaufslinie` oder im Diagramm-Baukasten liegen (Baukasten, sobald ein
zweites Diagramm sie braucht), Platz des neuen Abschnitts in `frontend/AGENTS.md`.
