---
titel: Zeiten und Kürzel
gruppen: [alle]
reihenfolge: 90
quellen: [frontend/src/anzeige/zeitDarstellung.ts, frontend/src/anzeige/dauer.ts, frontend/src/components/Datenstand.tsx, frontend/src/components/Kopfleiste.tsx, frontend/src/anzeige/staerke.ts, frontend/src/anzeige/StaerkeAnzeige.tsx, frontend/src/anzeige/kuerzel.ts, frontend/src/anzeige/KuerzelErklaerung.tsx, frontend/src/kraefte/Verdichtungszeile.tsx, frontend/src/fuehrung/sachgebiete.ts, frontend/src/components/schreibweiseVarianten.ts, crates/lifeline-fachmodule/src/zeitstellen.rs, crates/lifeline-fachmodule/src/ausgang/nachricht.rs]
---

## Überblick

Lifeline Hub schreibt Zeiten, Dauern und die Stärke überall gleich. Dieses Kapitel ist das
Glossar der App und das Nachschlagewerk dafür: welche Form eine Uhrzeit, ein Zeitpunkt, eine Dauer und der Datenstand
haben, wie die Stärke zu lesen ist und welche Kürzel die App ohne Erklärung verwendet. Es richtet
sich an alle, die Lifeline Hub lesen oder bedienen.

## Abläufe

### Eine Stärke lesen

1. Im Bereich „Kräfte & Mittel“ „Fahrzeuge“ öffnen. Im Kopf der Seite steht neben dem Titel
   „Stärke F/UF/M//Σ“ und daneben die Stärke, etwa „1/2/5//8“.

   ![Kopf der Fahrzeugseite mit „Stärke F/UF/M//Σ“ und der Stärke](../bilder/zeiten-und-kuerzel/staerke.png)

2. Die Zahlen vor dem Doppelstrich nennen Führer, Unterführer und Mannschaft, die Zahl dahinter die
   Summe. „1/2/5//8“ heißt: ein Führer, zwei Unterführer, fünf Helferinnen und Helfer, zusammen acht.
3. „F/UF/M//Σ“ antippen oder anklicken: Ein Fenster nennt die Bedeutung und ein Beispiel und führt
   mit „Zeiten und Kürzel“ in dieses Kapitel. Mit der Maus auf der Stärke steht die Schreibweise
   zusätzlich ausgeschrieben im Hinweis.

### Den Datenstand lesen

1. Im Kopf einer Seite steht neben dem Titel „Stand 1430“: Um 14:30 hat das Gerät die Daten zuletzt
   vom Server erhalten. Von einem anderen Tag steht der Tag davor, etwa „Stand 091430“.
2. Auf Lagebild, Großbild und Lagemonitor folgt ab einer Minute das Alter, etwa „Stand 1430 · vor
   2 min“. Ohne Netz endet die Angabe mit „· offline“: Die Zahlen sind vorgehalten und kommen nicht
   nach.

## Hintergrund

### Uhrzeit und Zeitpunkt

Zeiten stehen als taktische Datum-Zeit-Gruppe: ein ganzer Zeitpunkt als „101430okt26“ (Tag,
Uhrzeit, Monat, Jahr), in Listen „1430“ für heute und „091430“ für einen anderen Tag. Wer lieber
„10.10.26 14:30“ liest, stellt das im Profil um (Kapitel [Profil und Sicherheit](profil-sicherheit.md));
Einsatz und Organisation können es auch vorgeben (Kapitel
[Einsatz-Einstellungen](einsatz-einstellungen.md)). Die Uhr im Kopf, im Lagemonitor und im Großbild
folgt derselben Wahl: „1430“ oder „14:30“, ebenso jedes Zeitfeld. Sie zeigt die Zeit des Servers in
der Zeitzone des Geräts, im Kopf mit der Abweichung einer falsch gehenden Geräteuhr; eine Seite
stellt keine zweite Uhr neben ihren Titel. Nach derselben Zeit rechnen Fristen, „überfällig“,
Angaben wie „vor 3 min“, die Grenze zwischen „1430“ und „091430“ und der Zeitpunkt „gedruckt“ auf
Ausdrucken. Ausdrucke folgen Einsatz und Organisation, nie der Wahl am Gerät; beim Drucken lässt
sich eine andere Schreibweise wählen (Kapitel [Drucken und Export](drucken-export.md)). Texte, die
der Server selbst schreibt (etwa automatische Einträge im Einsatztagebuch), stehen am Bildschirm in
derselben Wahl, gedruckt in der Schreibweise des Ausdrucks.

### Schreibweise in Export und Versand

Was die App aus der Hand gibt, steht in einer wählbaren Schreibweise: die Excel-Mappe von
Schichtplan und Planung, die CSV der Schäden (auch in den Anlagen der Einsatzakte) und jeder
Versand aus dem Postausgang. Ohne Wahl gilt die Schreibweise des Einsatzes, bei einer Planung die
der Organisation; daneben stehen „Taktisch“ („101430okt26“) und „Datum und Uhrzeit“
(„10.10.26 14:30“). Die Einstellung des Geräts gilt hier nie, denn die Empfänger lesen nicht am
eigenen Bildschirm. Ein Versand behält die gewählte Schreibweise auch beim erneuten Senden. Fest
bleiben Dateinamen, das Blatt „Austausch“ der Mappe, die Pass-CSV, Karten- und Kalenderdateien und
das Archiv: Sie dienen dem Austausch zwischen Programmen und behalten ihre feste Form.

### Dauern

Eine Dauer steht in jeder Darstellung gleich und nie mit Doppelpunkt, damit sie nicht wie eine
Uhrzeit aussieht: „45 min“, „8 h“, „5 h 01 min“. Die Einsatzdauer des Einsatzes zählt ab einem Tag in
Tagen und Stunden, etwa „2 d 14 h“. Dauern von Kräften, Rhythmen und Grenzwerte laufen in Stunden
weiter („26 h 05 min“), weil sie neben Grenzwerten wie „Höchstdienst 12 h“ stehen. Abstände tragen
ein Vorwort: „vor 5 min“, „seit 1 h 05 min“, „in 25 min“, „noch 40 min“; unter einer Minute „gerade
eben“ bzw. „in < 1 min“. Eingaben in Dauerfeldern verstehen auch „7:30“, „7,5“ oder „90 min“.

### Stärke

Die Stärke folgt der BOS-Schreibweise „F/UF/M//Σ“. Jede Ansicht mit einer Stärke nennt diese
Schreibweise einmal sichtbar, als Spaltenkopf, Feldbeschriftung oder Zeile über der Gliederung. Ohne
erfasste Stärke steht „—“, nie „0/0/0//0“. Steht die Schreibweise in einer Zeile, die als Ganzes zu
einem Abschnitt führt, etwa im Überblick, erklärt sie sich einmal über der Liste.

### Kurzbezeichnungen der Organisation

Organisationen vergeben für ihre Einsatzabschnitte eigene Kurzbezeichnungen wie „EA 1“ oder
„EA 1.1“. Das sind Angaben der Organisation, keine Kürzel der App: Lifeline Hub zeigt sie so, wie
sie beim Abschnitt erfasst sind, und erklärt sie nicht. Der Name des Abschnitts steht immer dabei,
im Überblick etwa „Nord“ und darunter die Kurzbezeichnung und die Abschnittsleitung.

### Eingeführte Kürzel

Diese Kürzel stehen in der App ohne Erklärung an Ort und Stelle. Jedes andere schreibt die App aus,
etwa „Unterabschnitte“ statt „UA“.

| Kürzel | Bedeutung |
| --- | --- |
| BR | Bereitstellungsraum |
| B-Gr | Bergungsgruppe des Technischen Hilfswerks |
| BtS | Betreuungsstelle |
| EA | Einsatzabschnitt |
| EL, S1–S7 | Einsatzleiter und die Sachgebiete 1 bis 7 der Führungsstelle |
| ELW | Einsatzleitwagen |
| ETB | Einsatztagebuch |
| F/UF/M//Σ | Führer / Unterführer / Mannschaft // Summe (Stärke) |
| FMS, S1–S9 | Funkmeldesystem und seine Status 1 bis 9 |
| KTW | Krankentransportwagen |
| LF | Löschfahrzeug |
| LZ | Löschzug |
| NEF | Notarzteinsatzfahrzeug |
| RTH | Rettungshubschrauber |
| RTW | Rettungswagen |
| SEG | Schnelleinsatzgruppe |
| SK I–IV | Sichtungskategorie I bis IV |
| UHS | Unfallhilfsstelle |

„S1“ bis „S7“ stehen damit zweimal: in der Besetzung der Führungsstelle für die Sachgebiete, an
Fahrzeugen und im Funk für den Status. Die Sachgebiete heißen S1 Personal, S2 Lage, S3 Einsatz,
S4 Versorgung, S5 Presse- und Medienarbeit, S6 Information und Kommunikation und
S7 Psychosoziale Notfallversorgung; eine Organisation kann sie umbenennen (Kapitel
[Stammdaten](stammdaten.md)).

## Grundlagen und Quellen

- Die taktische Datum-Zeit-Gruppe folgt FwDV/DV 810 „Sprech- und Datenfunkverkehr“, Ausgabe 2018,
  Teil I, 5.1.1.12.
