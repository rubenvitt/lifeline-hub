---
titel: Karte ohne Einsatz
gruppen: [alle]
reihenfolge: 490
quellen: [frontend/src/karte/KartePage.tsx, frontend/src/components/AppLayout.tsx, frontend/src/command-palette/befehle.ts, frontend/src/pages/lagekarte/MarkerSuche.tsx, frontend/src/pages/lagekarte/FachebenenAbschnitt.tsx, frontend/src/pages/lagekarte/useFachebenen.ts, frontend/src/pages/lagekarte/MessSteuerung.tsx, src/routes/ort_suche.rs]
---

## Überblick

Die Karte ohne Einsatz zeigt eine Grundkarte mit Ortssuche, [Fachebenen](fachebenen.md),
Messen und der eigenen Position, ohne dass ein Einsatz offen ist. Sie dient zum Nachschlagen, zur
Vorplanung und zur Vorbereitung von Übungen. Jedes angemeldete Konto kann sie öffnen. Gezeichnet
und gespeichert wird hier nichts; das bleibt der [Lagekarte](lagekarte.md) im Einsatz und der
Karte einer Planung (Kapitel [Vorplanung](vorplanung.md), „Auf der Karte der Planung zeichnen“).

## Abläufe

### Einen Ort suchen

1. In der Kopfleiste „Karte“ wählen, oder in der Sprungpalette „Karte“ eingeben.
2. Im Feld „Ort suchen“ eine Adresse eingeben und mit Enter suchen. Eine Koordinate erkennt das
   Feld schon beim Tippen und bietet sie unter „Koordinate“ an.
3. Einen Treffer antippen. Die Karte fliegt hin und setzt eine Suchnadel; „Suchnadel entfernen“
   unten an der Karte nimmt sie wieder weg.

### Fachebenen einblenden

1. In der Leiste unter „Fachebenen“ eine Gruppe aufklappen und eine Ebene antippen.
2. Einen Punkt oder eine Fläche der Ebene auf der Karte antippen. Die Leiste zeigt die Angaben der
   Quelle; „Schließen“ führt zurück zur Ebenenliste.

### Eine Strecke oder Fläche messen

1. Rechts an der Karte „Messen“ antippen.
2. Unten „Strecke“, „Fläche“ oder „Radius“ wählen und die Punkte auf der Karte setzen.
3. „Abschließen“ beendet die Figur, „Neu messen“ beginnt eine neue, „Beenden“ oder Esc beendet
   das Messen.

## Hintergrund

### Was die Karte ohne Einsatz nicht kann

Ohne Einsatz gibt es keine Objekte, Zonen, Zeichen, Stände und keine Drohnenlage, denn all das
gehört zu einem Einsatz. Die Wahl der Kartengrundlage und der Ebenen gilt nur, solange die Seite
offen ist; die Kartenansichten der Lagekarte bleiben davon unberührt.

### Ortssuche

Die Adresssuche fragt den Geocoder der eigenen Organisation, ohne Einsatz ohne bevorzugte
Umgebung. Sie gilt für jedes angemeldete Konto, ein gekoppeltes Gerät sucht hier nicht. Die
Suche teilt Takt und Zwischenspeicher mit der Ortssuche im Einsatz; ist sie ausgelastet, sagt
die Liste das und bietet einen neuen Versuch an.
