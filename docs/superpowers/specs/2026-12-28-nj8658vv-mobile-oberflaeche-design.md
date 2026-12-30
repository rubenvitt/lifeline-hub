# Mobile Oberfläche: Weg in drei Stufen

Zunder: https://zunder.rubeen.dev/#/aufgabe/nj8658vvyjq6t2pehdq5ose8 (LLH-2690)
Freigegeben am 28.12.2026, alle fünf Entscheidungen ohne Änderung.
Gehört zu ADR-0196 („Lebenslinie“).

## Wozu

Am Handy beginnt die erste Sache einer Liste heute bei 410 bis 705 px, sichtbar sind 736 px. Der
Titel steht zweimal da, die Haupttaste oben, Filter nehmen bis zu drei Zeilen. Wer im Einsatz mit
einer Hand arbeitet, soll sofort sehen, was anliegt, und die Haupttaste mit dem Daumen erreichen.

Grundlage: 42 Seiten in fünf Ansichten (390, 390 mit Handschuh, 360, quer 844, alte Oberfläche).
Nicht aufgenommen: Verwaltung, Anmeldung, gekoppelte Geräte, geöffnete Fenster, echte Handys.

## Entscheidungen

1. Erst Stufe 1 für alle Seiten auf einmal, danach die wichtigsten Seiten einzeln neu.
2. Reihenfolge in Stufe 2: Meldungen und Lagemeldungen, Tagebuch samt „Eintragen“, Betroffene mit
   Aufnahme und Akte, Aufträge, Überblick, Lagekarte. Je Seite ein eigener PR mit Bildern vorher und
   nachher, einmal für alle Größen gebaut, zuerst am Handy entworfen. Keine Aufgabe braucht mehr
   Griffe als heute.
3. Sichtbar nur mit dem Schalter „Neue Oberfläche in Übungen“ und nur in Übungen. Echte Fehler werden
   für alle behoben, auch in der bisherigen Oberfläche.
4. Auf Seiten mit Haupttaste weicht unten „Als Nächstes“, damit keine Leiste dazukommt.
5. Stufe 2 beginnt gleich nach Stufe 1, auch wenn die Kräfteseite bis dahin nicht beurteilt ist.

## Stufe 1: alle Seiten

- Der Titel steht einmal da. Anzahl und Stand teilen sich eine Zeile.
- Die Haupttaste steht unten neben „Eintragen“.
- Die Suche bleibt sichtbar. Alle Filter und das Sortieren stehen hinter einer Taste „Filter“; was
  gesetzt ist, steht als Text da und lässt sich aufheben.
- Zahlenkacheln werden am Handy eine Zeile.
- Tabellen in Rechnerbreite werden Listen: Evakuierung, Betreuung, Gefahren.
- Fehler: Tasten verdecken Text (Lagemeldungen); Art, Zeit und Haken übereinander (Tagebuch quer); Pfad
  und Name übereinander (Hilfsstelle quer); Seitwärtsrollen (Bereitstellungsräume 16 bis 46 px,
  Meldungen 15 px bei 360, Chat 2 px).

**Ziel, gemessen und nicht geschätzt:** Der erste Eintrag jeder Listenseite steht ohne Alarm höchstens
bei 300 px. Keine Seite rollt seitwärts, auch nicht bei 360 px.

## Stufe 3

Hilfsstellen, Fahrzeuge, Material, Evakuierung, Betreuung und der Rest nach Nutzung. Eigener Plan nach
Stufe 2.

## Verworfen

- Gleich Seite für Seite: Bis zur letzten Seite blieben die anderen Monate lang, wie sie sind.
- Eigene Handy-App oder eigene Handy-Seiten: Jede Änderung wäre zweimal zu bauen.

## Folgen

Wird die neue Oberfläche verworfen, geht Stufe 2 mit weg. Stufe 1 berührt die Entscheidung über die
Kräfteseite nicht.
