# LLH-2461 · Pegel-Kennwerte als Bezugslinien der Verlaufskurve

Zunder: https://zunder.rubeen.dev/#/aufgabe/v6k0tasyyj0zhyy5923mrv2l
Herkunft: LLH-2421, Design-Doc `2026-12-04-x110yxvo-wetter-pegel-lesbar-design.md`, Abschnitt W2.

## Ausgangslage

Die Pegelkurve auf „Wetter & Pegel“ hat seit LLH-2421 Höhenlinien, Zeitachse und die Prognose,
aber keine Bezugsgröße: Wer 3,12 m liest, weiß nicht, ob das viel ist. Meldestufen liefert
PEGELONLINE nicht (LFH-881); sie bleiben weg.

PEGELONLINE führt je Station und Zeitreihe aber **Kennwerte** (gewässerkundliche Hauptwerte):
`GET {basis}/stations/{uuid}/W.json?includeCharacteristicValues=true` liefert
`characteristicValues: [{ shortname, longname, unit: "cm", value, … }]`.

Gemessen am 17.12.2026 über alle 739 W-Reihen:

| Kennwert | Stationen | Bedeutung (Quelle) |
|---|---|---|
| MW | 384 | Mittel der Tageswasserstände |
| MNW | 377 | Mittel der Niedrigwasserstände |
| MHW | 376 | Mittel der Hochwasserstände |
| HHW | 326 | Höchster Hochwasserstand |
| NNW | 296 | Niedrigster Niedrigwasserstand |
| HSW, M_I–M_III | 128 / ≤ 59 | Schifffahrtsmarken |
| MThw, MTnw … | ≈ 100 | Tidewerte (Küste) |

Rund die Hälfte der Stationen hat MNW/MW/MHW. Die Lage der Werte zur Kurve (Median über 376
Stationen mit MHW und MNW): MHW liegt **1,10 m über** dem aktuellen Stand, MNW 0,54 m darunter.
Die 24-h-Kurve schwankt dagegen meist um wenige Zentimeter (Mindestspanne 20 cm).

## Entscheidungen

### 1 · Welche Kennwerte

**MNW, MW, MHW** (empfohlen). Sie haben die meisten Stationen, sind Mittelwerte einer
Jahresreihe und sagen „normal / niedrig / hoch für diese Stelle“. Tidewerte und
Schifffahrtsmarken bleiben weg: Die Marken I–III der Schifffahrt liegen nahe an dem, was Leser
für Meldestufen halten, und sind keine.

Offen: **HHW** (höchster je gemessener Stand) dazunehmen? In einem echten Hochwasser ist „wie
nah am Rekord?“ eine Frage der Führung; in allen anderen Lagen liegt die Linie weit weg.

### 2 · Wort an der Linie

**Ausgeschrieben** (empfohlen): „Mittleres Hochwasser 7,25 m“, „Mittelwasser 2,97 m“,
„Mittleres Niedrigwasser 1,14 m“ (`HHW`: „Höchster Hochwasserstand“). Kein Kürzel, also kein
Eintrag in `anzeige/kuerzel.ts`; das Wort steht an der Linie, wie heute „Prognose 3,35 m“.
Keine Linie heißt „Meldestufe“ (Akzeptanzkriterium, im Test gepinnt).

Alternative: Kürzel MHW/MW/MNW, eingeführt in `kuerzel.ts` und im Kapitel „Zeiten und Kürzel“.
Kürzer an der Kurve, aber drei neue Kürzel, die außerhalb der Wasserwirtschaft kaum jemand liest.

### 3 · Mindestspanne und Kennwerte außerhalb der Kurve

**Variante A (empfohlen): Kennwerte ziehen die Spanne nicht mit.** Die Skala bleibt wie heute
(Messreihe + Prognose, Mindestspanne 20 cm). Ein Kennwert, der in der Skala liegt, ist eine
dünne Bezugslinie über die ganze Breite mit Wort und Wert rechts. Ein Kennwert über oder unter
der Skala steht als **Randvermerk** am oberen bzw. unteren Bildrand rechts: „▲ Mittleres
Hochwasser 7,25 m“, „▼ Mittleres Niedrigwasser 1,14 m“; je Rand nur der **nächstgelegene**.
So bleibt die Kurve lesbar, und es ist trotzdem immer sichtbar, wo die Bezüge liegen. Im
Normalfall liegt Mittelwasser oft im Bild, im Hochwasser rückt Mittleres Hochwasser von selbst
hinein.

Variante B: Der nächste Kennwert über und unter der Reihe zieht die Spanne mit. Immer eine
Linie im Bild, aber im Median wird die Kurve dann über 1,6 m statt 20 cm gezeichnet und ist
flach; ein Anstieg um 10 cm in der Nacht verschwindet.

### 4 · Draht und Abruf (eigene Entscheidung, zum Abnicken)

- **An `PegelVerlauf`, nicht an `PegelAnzeige`** (Abweichung von der Aufgabe): Nur die Kurve
  braucht die Werte. Die Liste (`GET …/gauges`) laden Dashboard und Überblick alle 5 min, die
  Verlaufsroute (`GET …/gauges/history`) nur die Modulseite; dieselbe Begründung, aus der der
  Verlauf seine eigene Route hat.
- **Drei flache, optionale Felder** im bestehenden (deutschen) Typ: `mnw_cm`, `mw_cm`,
  `mhw_cm` (ggf. `hhw_cm`), je weggelassen, wenn die Station den Wert nicht führt. Ein neues Feld
  in einem bestehenden Typ folgt dessen Sprache (Wurzel-`AGENTS.md`, „Bezeichner-Sprache“); die
  Kürzel sind die Namen der Quelle. Typ-Codegen mitziehen.
- **Abruf** in neuem Modul `src/pegel/kennwerte.rs` nach dem Muster von `vorhersage.rs`: Cache je
  Station unter `pegel-kw:<uuid>`, **24 h** gültig (Kennwerte ändern sich in Jahresabständen);
  auch „führt keine“ wird gecacht. Abgelaufen → alten Stand ausliefern und im Hintergrund
  erneuern; ohne Eintrag einmalig höchstens `ABRUF_FRIST` warten, sonst ohne Kennwerte
  antworten. Je Station höchstens ein Abruf zugleich und Abkühlung nach Fehlschlag wie
  `abruf.rs`. Ein fehlender Kennwert ist nie ein Fehler: Die Kurve sieht dann aus wie heute.
- Ein Kennwert mit anderer Einheit als `cm` oder nicht endlichem Wert wird verworfen.

### 5 · Oberfläche im Einzelnen

- Bezugslinie: `Bezugslinie` aus dem Baukasten, durchgezogen in `rasterLinie`-Stärke, gedämpft;
  die Prognose bleibt gestrichelt und links beschriftet, die Kennwerte rechts, damit sich die
  Texte nicht decken. Liegen zwei Beschriftungen näher als eine Zeile, rückt die untere nach
  unten.
- Farbe trägt keine Bedeutung (wie bisher); kein Rot, keine Warnung.
- Zugänglicher Name des Bilds um die Bezüge ergänzt: „…, Mittleres Hochwasser 7,25 m“.
- Kapitel `docs/anwender/kapitel/wetter-pegel.md`, Abschnitt „Den Verlauf eines Pegels lesen“:
  ein Schritt zu den Bezugslinien und Randvermerken, Bild `pegel-verlauf.png` neu (Demo mit
  Kennwerten).

## Tests

- Rust: Parser der Kennwerte (MHW/MW/MNW gefunden, Tidewerte und Marken ignoriert, falsche
  Einheit verworfen, fehlendes Feld → keine), Cache-Regel wie `vorhersage.rs`, Route liefert die
  Felder bzw. lässt sie weg.
- Vitest `Verlaufslinie.test.tsx`: Linie im Bild mit Wort und Wert; Kennwert außerhalb → keine
  Linie, ein Randvermerk je Rand (der nächste); ohne Kennwerte unverändert; die Skala ändert sich
  durch Kennwerte nicht (Variante A); kein Text „Meldestufe“.
- Bild der Änderung über `verify` (hell und dunkel, eine Station mit, eine ohne Kennwerte).

## Nicht im Umfang

Meldestufen der Länder je Station; Abstand zum Kennwert als Zahl im Block links; Tidewerte.
