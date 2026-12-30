# Karte: Lagekarte, Karte ohne Einsatz, Skizze, Planung

Entwurf vom 23.12.2026, kein Produktcode. „Rundgang“ und „Shot“ sind Aufnahmen der heutigen App (nur im Arbeitsordner der Sitzung), „Doku“ liegt unter `docs/anwender/bilder/`. Codepfade ohne Präfix gelten ab `frontend/src/`. `[[ … ]]` ist die eine helle Haupttaste, `[ … ]` eine normale. „Server nötig“ heißt: geht mit den heutigen Schreibwegen nicht. Namen und Zahlen in Skizzen sind Beispiele.

## Kern

1. Die Karte ist die Seite. Kopfleiste mit sieben Tasten, Menüspalten und feste Leiste entfallen; ein Feld geht rechts nur auf, wenn man etwas wählt.
2. Es gibt einen Weg, etwas auf die Karte zu bringen: „Setzen“. „83-1“ tippen setzt das echte Fahrzeug, nicht ein gemaltes Zeichen daneben.
3. Was keinen Ort hat, verschwindet nicht mehr: Es steht am Schild seines Abschnitts und lässt sich der Reihe nach setzen.
4. Mit Handschuh zielt ein festes Fadenkreuz in der Mitte, gesetzt wird mit einer großen Taste. Dieselbe Bedienung trägt die Tastatur.
5. Frühere Lagestände liegen auf der Zeitlinie. Wer zurückgeht, sieht unverwechselbar, dass es nicht jetzt ist.
6. Nachts blendet die Karte nicht mehr: Der Grund wird dunkler, die taktischen Zeichen bleiben, wie sie sind.

---

## Was für jede Karte gilt

**Ein Baustein, vier Größen.** Ausschnitt (ansehen), Ort wählen (ein Punkt), Arbeitskarte (diese Datei), Anzeige (Lagemonitor). Gleiche Zeichen, gleiche Farben, gleiche Bündel. Siehe Ansicht 9.

**Farbe.** Eine Karte bringt eigene Farben mit: Grund, Organisationsfarben der Zeichen, fremde Daten. Handlungsrot darf darin nicht untergehen. Deshalb trägt eine offene Handlung auf der Karte immer eine **Fahne**: rotes oder gelbes Schild mit Wort direkt am Zeichen („8 warten“). Eine rote Fläche allein heißt nie „handeln“.

| Ding | heute | neu |
| --- | --- | --- |
| Gefahrengebiet hoch, akut | rot getönt | bleibt rot, Name und Stufe als Text |
| Gefahrengebiet niedrig, mittel | gelb | bleibt gelb, mit Wort. In Paket 09 ist niedrig ohne Farbe; hier nicht, weil farblos Absperrung heißt |
| Beurteilung nicht bestätigt | „unbestätigt“ im Text | bleibt im Text: „Deich Nord, hoch, nicht bestätigt“ |
| Gefahrengebiet ohne gesetzte Stufe | rot, „KEINE STUFE“ (Doku `lagestand`) | gelb, gestrichelt, „keine Stufe gesetzt“ und Taste „Stufe setzen“. Nie farblos, das sähe nach Entwarnung aus (SF11) |
| Absperrbereich, Absperrgrenze, Sperrgebiet | orange, rot, grau (`pages/lagekarte/zonenStil.ts:21-25`) | farblos, unterschieden durch die Form: Strichkante innen, Doppellinie, Schraffur; dazu das Wort |
| Abschnitt | violett | dünne Linie und Schild (unten) |
| Evakuierungsbezirk | braun | Punktkante, Wort zum Stand der Räumung |
| Freie Skizze | Blau `#1677ff` | Stiftfarben ohne Rot und Gelb; gespeicherte Farben bleiben |
| Bündel | Ring aus zwölf Farben, darunter Grün und Orange (`clusterDonut.ts:19-36`) | farbloses Schild mit Inhalt: „2 Einheiten, 1 Schaden“, eng nur die Zahl. Nur Bündel von Betroffenen tragen Sichtungsfarben mit Kürzel |
| Wird gezeichnet, ist gewählt | blau | Bedienfarbe, doppelte Kante hell und dunkel, damit sie auf jedem Grund steht |

Falls DV 102 für Absperrungen eigene Linienzeichen vorgibt, gelten die (nicht geprüft).

**Drei Lichter.** Am Tag bleibt der Grund, wie er ist. In Dämmerung und Nacht liegt zwischen Grund und Lage eine dunkle Schicht; Zeichen bekommen dann den hellen Rand, den es heute auf dunklem Grund schon gibt (`zeichen/zeichenTheme.ts`). Umgefärbt oder umgekehrt wird kein Zeichen (FS4). Das ändert die heutige Regel, nach der eine Online-Karte dem Licht nie folgt. „Grund hell lassen“ bleibt als Wahl in den Ebenen.

**Beschriftung.** Normale Schreibung statt Großbuchstaben (`kartenLayer.ts:254`). Weit weg nur Zeichen, näher der Name, ganz nah Name und Stand. Einsatzort, Fahnen und Gefahrengebiete haben Vorrang; ein Bündel weicht ihnen aus. Heute verdeckt es den Namen des Einsatzorts (Doku `lagekarte`).

**Abschnittsschild.** An jeder Abschnittsfläche steht ein Schild: „Nord, 0/1/7//8, 3 ohne genauen Ort“. Das ist wahr und erfindet keine Position (SF12). Antippen öffnet den Abschnitt mit genau diesen dreien.

**Außerhalb des Bilds.** Hat etwas eine Fahne und liegt nicht im Ausschnitt, steht am Rand ein Pfeil mit Namen und Entfernung: „UHS Turnhalle, 600 m“. Antippen führt hin.

**Finger und Maus.** Ziehen bewegt immer die Karte, nie ein Zeichen. Liegen mehrere Dinge unter dem Finger, fragt eine kurze Liste (gibt es heute für Flächen, HH9). Die Karte kippt nicht. Die Taste „Norden“ erscheint nur, wenn sie gedreht ist.

**Tastatur.** Pfeile schieben, `+` und `-` zoomen, `Tab` geht durch die sichtbaren Dinge nach Entfernung zur Mitte, Eingabetaste wählt. `/` sucht, `Z` setzt, `M` misst, `E` öffnet Ebenen, `L` die Liste. Einzelne Buchstaben gelten nur, solange die Karte den Fokus hat. `Esc` nimmt immer genau eine Stufe zurück: Menü, Figur, Werkzeug, Auswahl, Hervorhebung.

**Karte fehlt.** Ohne Grafik oder Grund bleibt die **Liste** voll bedienbar. Sie sagt den Ort in Worten: „UHS Turnhalle, 350 m südöstlich vom Einsatzort“. Das ist zugleich die Karte für Vorleseprogramme (BT7, NW6). Ohne Kartengrund steht statt einer schwarzen Fläche ein Raster mit Maßstab; Abstände bleiben ablesbar.

---

## 1. Lagekarte: lesen

**Form:** Karte (`/einsaetze/:id/lagekarte`). Erste Seite unter „Lage“.

**Aufgabe:** „Wo ist was, und wo klemmt es?“ Einsatzleitung und S2 dauernd, Abschnittsleitung vor jeder Anordnung, alle beim Dazukommen.

**Was heute bricht**
- Die Karte bekommt 842 × 706 von 1440 × 900, das sind 46 % (gemessen an Rundgang `fuekw/044`). Darüber stehen zwei Reihen mit sieben Tasten, fünf davon für Druck, Export und Anlage.
- Die Leiste rechts zeigt Ebenen, auch wenn niemand Ebenen ändert. In Doku `lagekarte` sind 5 von 11 sichtbaren Zeilen leer („0“). Die Farbfelder daneben erklären die Karte nicht, das sagt der Code selbst (`leistenDaten.ts`, `ebenenFarbe`).
- „26 nicht verortet“ steht im Bild, „48“ im Text derselben Seite wenige Sekunden später (Rundgang `fuekw/044`, `.png` und `.txt`). Eine halb geladene Zahl sieht aus wie eine fertige (SF10).
- Keine Handlung ist zu sehen. Eine Hilfsstelle mit Wartenden sieht aus wie jede andere.
- Am Tablet mit Handschuh wäre die Knopfspalte acht Tasten hoch, gerechnet 576 von 800 px (Tasten nach `KartenUeberlagerung.tsx`, je 72 px).
- Am Handy: Titel, „Weitere“, „Leiste einblenden“, dann die Karte; die Leiste nimmt offen 45 % der Höhe (`pages/LagekartePage.tsx:2340`).

**Neuer Entwurf, Rechner**

```
 Starkregen Musterstadt  ÜBUNG   Führung  Kräfte  Betroffene  [Lage]  Kommunikation     ▲2    2205
 ÜBUNG ═════════════════════════════════════════════════════════════════════════════════════════════
 │ / Einheit, Zeichen, Ort, Koordinate      │                       Ansicht Standard   [ Ebenen ] [ Mehr ]
 │                                                                                                  │
 │            ⌂ Parkplatz Stadion Nord                                         ▭ Logistiktrupp      │
 │        ┌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐                                                                  │
 │       ╱  Deich Nord            ╲        ┌───────────────────────────────┐                    [+] │
 │      ╱   hoch, nicht bestätigt  ╲       │ Nord  0/1/7//8                │                    [−] │
 │     ╱      ▽ Mühlbachweg         ╲      │ 3 ohne genauen Ort            │             [ Position ] │
 │     ╲      ▲ S-001               ╱      └───────────────────────────────┘                        │
 │      ╲__________________________╱            ⊕ UHS Turnhalle ▌8 warten▐          Betreuung 600 m → │
 │                                                                                                  │
 │ 200 m    [ 43 ohne Ort ]          [[ Setzen  Z ]]  [ Messen  M ]  [ Liste  L ]     © Kartenquelle │
 ├──────────────────────────────────────────────────────────────────────────────────────────────────┤
 │ 1743 Stand   1858 Gebiet Nord   2031 S-001   │ 2205 jetzt │  2219 Besprechung  0010 Pegel  [ Eintragen ]
```

- **Vier feste Orte, sonst nichts:** oben links suchen, oben rechts was ich sehe, rechts bewegen, unten arbeiten. Kein Seitentitel im Bild; die `h1` „Lagekarte“ bleibt für Vorleseprogramme und Tab.
- **Platz:** ohne offenes Feld rund 85 %, mit Feld (380 px) rund 62 % des Schirms (gerechnet: Kopf 56, Übungsband 26, Linie 56 px).
- **Ein Suchfeld für alles.** Es findet Dinge des Einsatzes, Ebenen, Zeichenarten, Koordinaten und Adressen, in Gruppen mit Überschrift. Adressen fragt es erst auf Eingabetaste ab (TE10). Ein Treffer fliegt hin und wählt.
- **Das Feld rechts** zeigt genau eins: Auswahl, Ebenen, Liste oder Setzen. Es rückt die Karte zur Seite und verdeckt nichts; das gewählte Zeichen wird nur so weit geschoben, dass es sichtbar bleibt (wie heute). Bleiben der Karte daneben keine 640 px, kommt das Feld von unten.
- **„43 ohne Ort“** steht nur, wenn es welche gibt, und erst mit fertiger Zahl; bis dahin „…“, bei Ausfall „—“ mit Grund.
- **Oben eine Handlungszeile nur bei Bedarf:** „Der Einsatzort fehlt. [ Auf der Karte setzen ] [ Adresse eintragen ]“ (heute Band unten links).
- **Neu seit deinem letzten Blick:** Wer nach mehr als 5 Minuten wiederkommt, sieht an geänderten Dingen einmal „neu“ oder „verlegt“ mit Uhrzeit. Kein Ticker.

**Handy** (gerechnet rund 600 von 844 px Karte, frei von Tasten bis auf „+“, „−“, „Position“)

```
 Starkregen  ÜBUNG   ▲2  2205
┌──────────────────────────────┐
│ / Suchen                     │
│        ⌂ Parkplatz        [+]│
│   ┌╌╌ Deich Nord ╌╌┐      [−]│
│   ╎ ▽   ▲S-001     ╎      [◎]│
│   └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘         │
│       ⊕ UHS ▌8 warten▐       │
│ 200 m       43 ohne Ort      │
├─ Stand live, 2205 ───────────┤
│ [Ebenen] [Mehr] [[ Setzen ]] │
│ Führung Kräfte Betr. Lage Kom│
└──────────────────────────────┘
```

Die Zeitlinie schrumpft auf eine Zeile, Antippen öffnet sie. Schreiben, Messen und Liste liegen unter „Mehr“. Ein gewähltes Ding öffnet unten ein Feld in zwei festen Höhen (ein Drittel, ganz) mit Taste zum Vergrößern; Wischen ist der zweite Weg. **Handschuh:** alle Tasten 72 px, Abstand 20; es bleiben „+“, „−“, „Setzen“, „Position“, weil Zwei-Finger-Zoom mit Handschuh unsicher ist.

**Haupttaste:** „Setzen“. Sie folgt dem, was gerade läuft: beim Zeichnen heißt die eine helle Taste „Gefahrengebiet anlegen“, bei einer Auswahl mit offener Handlung heißt sie wie die Handlung. Ohne Schreibrecht gibt es keine.

**An der Sache bearbeitet:** alles in der Auswahl (Ansicht 3).

**Zustände.** *Leer:* Karte am Einsatzort und ein Satz: „Noch nichts auf der Karte. 43 Dinge haben keinen Ort.“ mit „Der Reihe nach setzen“. *Lädt:* Grund und Tasten sofort, Zeichen erscheinen je Quelle; fehlt eine Quelle, steht oben „Schäden nicht geladen, erneut laden“. *Netz weg:* „Ohne Netz, Stand 2149“; Lesen, Suchen im Bestand, Ebenen und Messen gehen; „Setzen“ ist gesperrt mit Grund, bevor jemand tippt. Heute fragt die Seite die Verbindung nur bei Anlage und Fremdebene ab (`LagekartePage.tsx:1755, 1766`). *Kein Recht an einem Modul:* die Ebene steht mit „nicht freigegeben“, ohne Zahl. *Viele:* Bündel, Schilder und Beschriftung nach Vorrang; die Suche nennt Treffer außerhalb des Bilds.

**Zeitlinie:** Ansicht 6.

**Entfällt oder zieht um:** Tabelle in Ansicht 10.

---

## 2. Setzen: Zeichen, Flächen, echte Einheiten

**Form:** Erfassung im Feld der Karte. Fasst zusammen: Schnellwahl, Zeichenmenü, „Platzieren“ in der Objektliste, Stempel, Kreis und „Eigenes Zeichen“.

**Aufgabe:** Etwas an seinen Ort bringen, meist während es am Funk gesagt wird. S2, Führungsassistenz; am Handy die Erkundung.

**Was heute bricht**
- Drei Türen für eine Absicht: „Zeichen“, „Zeichnen“ und Leiste → „Objekte“ → Gruppe → „Platzieren“. Die ersten zwei Wörter unterscheiden sich um einen Buchstaben und stehen untereinander (Doku `lagekarte`).
- **Doppelte Wahrheit:** Das Handbuch zeigt, wie man ein gemaltes RTW-Zeichen „RTW 83-1“ nennt (`docs/anwender/kapitel/lagekarte.md`, „Ein gesetztes Zeichen beschreiben“). Das echte Fahrzeug bleibt ohne Ort; die Ebene zählt „Fahrzeuge 0“ (Doku `lagestand`). Status und Stärke hängen am falschen Ding (MP6).
- Jedes Platzieren endet einzeln. 43 Dinge heißt 43-mal Liste, Zeile, Karte.
- Nach dem Platzieren eines echten Dings gibt es kein Rückgängig, nur beim gemalten Zeichen (`useKartenInteraktion.ts:702` gegen `:730-765`).
- Eine Fläche braucht „Abschließen“ und danach „Speichern“; „Weitere zeichnen“ ist vorgewählt (`useKartenInteraktion.ts:496`). Der Kreis öffnet einen Kasten mit fünf Reihen (Doku `kreis-zeichnen`).
- Ein Name entsteht erst danach, in der Auswahl. Bis dahin heißt die Fläche nichts.

**Rechner**

```
 Setzen                              Schließen │
 [ 83-1                                      ] │      Danach auf der Karte:
                                               │
 Im Einsatz                                    │      Das Zeichen hängt am Zeiger, Klick setzt.
 ▶ RTW 83-1        Rettungsstaffel   ohne Ort  │      Unten:
   KTW 83-1/85     Sanitätsgruppe 2  steht ›   │      RTW 83-1 gesetzt, 120 m nördlich vom Einsatzort
 Als Zeichen, ohne Verbindung zum Einsatz      │      [ Rückgängig ]   Nächstes: KTW 83-2 [[ Hier setzen ]]
   RTW   Rettungswagen                         │                                          [ Überspringen ]
 ───────────────────────────────────────────── │
 Ohne Suche:                                   │
 Ohne Ort 43        [ Der Reihe nach setzen ]  │
   Einheiten 7   Fahrzeuge 12   Schäden 4   …  │
 Zeichen   zuletzt, angeheftet, dann Suche     │
 Flächen   Gefahrengebiet  Absperrbereich      │
           Absperrgrenze   Sperrgebiet  Skizze │
 Eigenes Zeichen zusammensetzen                │
```

- **Echt vor gemalt.** Passt die Eingabe auf etwas im Einsatz, steht es oben. Gemalte Zeichen heißen ausdrücklich „ohne Verbindung zum Einsatz“. Bekommt ein gemaltes Zeichen später einen Namen, den es im Einsatz gibt, bietet die Karte an: „Das echte Fahrzeug 83-1 hierher setzen und das Zeichen entfernen“. Nie von selbst.
- **Ein Wort reicht:** „absperr 300“ schlägt „Absperrbereich, Kreis 300 m“ vor. Zwei mögliche Treffer heißt wählen, geraten wird nicht.
- **Rückgängig** stellt den vorigen Ort wieder her, auch „ohne Ort“ (SF1). Hat inzwischen jemand anders gesetzt, sagt die Quittung das und lässt dessen Ort stehen.
- **Flächen in einem Zug.** Punkte setzen; ab dem dritten wird die eine Taste hell: „Gefahrengebiet anlegen“. Darunter das Feld „Name“ (darf leer bleiben) und der Satz, der entsteht: „Ins Tagebuch: Gefahrengebiet «Deich Nord» eingerichtet“. Damit hat ein Mensch den Eintrag bestätigt, den der Server heute von selbst schreibt (`src/routes/lage_zone.rs:221`).
- **Die Form gehört zur Fläche, nicht ins Menü:** Beim Setzen steht unten „Punkte | Kreis | Linie“. Kreis: Mitte tippen, dann 50, 100, 300, 500, 1000 m, Zahl oder Griff. Mitte auch vom Einsatzort oder vom Suchtreffer.
- **„Noch eines“** steht in der Quittung statt als Schalter vorweg. Gemalte Zeichen setzt weiter jeder Tipp, bis „Fertig“; die Zahl steht dabei.
- **Danach fragt die Karte nach dem Nächsten:** Nach einem Gefahrengebiet geht die Auswahl auf mit „Welche Gefahr, welche Stufe?“. Überspringen erlaubt; dann bleibt „keine Stufe gesetzt“ mit gelber Fahne.
- **Punkt zurück:** Rücktaste, Strg+Z oder Taste. `Esc` verwirft erst die Figur, dann das Werkzeug. Punkte ändern, einfügen, entfernen und Mitte verschieben laufen mit derselben Leiste und enden mit „Neue Form übernehmen“.
- **Vom Ort aus:** Rechtsklick oder langer Druck öffnet „Hier“: Setzen mit den letzten Zeichen, Kreis hier, Messen ab hier, Koordinate kopieren. **Neu:** „Schaden hier aufnehmen“, „Meldung zu diesem Ort“, „Person hier aufnehmen“; die Erfassung öffnet mit ausgefülltem Ort. Heute entsteht so etwas anderswo und wird danach verortet.
- **Eigenes Zeichen** klappt im Feld auf statt als Dialog, damit die Karte sichtbar bleibt: Was ist es, Aufgabe, Organisation, Stärke, Mehr. Schritte, Wächter und Anheften bleiben.

**Handy und Handschuh: das Fadenkreuz**

```
│              │               │   Die Karte wird unter dem Kreuz geschoben, der Finger
│          ────┼────           │   verdeckt die Stelle nicht. Direkt antippen geht weiter;
│              │               │   mit Handschuh und Tastatur ist das Kreuz die Vorgabe.
│ RTW 83-1, 120 m nördlich     │
│ [Abbrechen]  [[ Hier setzen ]]   bei Flächen: [Punkt zurück] [Punkt setzen] [[ Anlegen ]]
```

Bei Flächen ist „Punkt setzen“ die helle Taste, bis drei Punkte liegen; dann wechselt das Helle auf „Anlegen“, die Plätze bleiben gleich.

**Koordinate** lässt sich überall statt eines Tipps eintragen, UTM oder Grad.

**Zustände.** *Fremde Änderung:* steht am Ort: „Seit deinem Beginn von S2 nach Stadion Nord gesetzt, 2203. [ Meinen Ort nehmen ] [ Lassen ]“. Für Einheit, Fahrzeug, Personal, Betreuungsstelle und Einsatzort gibt es das. Hilfsstelle, Schaden, Betroffene, Bereitstellungsraum, Tier und Sammelstelle schickt die Karte heute ohne alten Ort (`useKartenInteraktion.ts`, `verortenMutation`); sie brauchen es ebenso. Für **Flächen gewinnt heute still der Letzte** (`lagekarte.md:637`); das verletzt MP1, Server nötig. *Abgelehnt:* Figur und Name bleiben stehen, Grund darüber. *Netz weg:* gesperrt. Schaden, Meldung und Person „hier“ lassen sich vormerken und stehen gestrichelt mit „vorgemerkt“ auf der Karte, ungezählt (neu; heute fehlt Vorgemerktes auf der Karte, `offline/AGENTS.md:389`). *Einsatz abgeschlossen:* „Setzen“ fehlt, ein Satz sagt warum. *Viele ohne Ort:* nach Art gruppiert, zuerst was im Einsatz und nicht entlassen ist.

**Zeitlinie:** Ein Gebiet erscheint sofort als Punkt. Gemalte Zeichen und reine Ortswechsel nicht; sie schreiben kein Tagebuch, außer bei Übernahme aus fremden Daten (`src/routes/freies_zeichen.rs:129`, `useKartenInteraktion.ts:631-643`). Wer es dort haben will, wählt „auch ins Tagebuch“.

---

## 3. Auswahl: die kurze Akte

**Form:** Akte in der Größe „Karte“, im Feld rechts. Gleicher Baustein wie auf der Kräftetafel und bei den Stellen.

**Aufgabe:** „Was ist das, und was mache ich jetzt damit?“ Nach jedem Tipp.

**Was heute bricht**
- Die einzige blaue Taste ist „Im Fachmodul öffnen“ (`Inspector.tsx`). Handeln heißt also: Karte verlassen.
- „Löschen“ und „Verortung löschen“ stehen als breite rote Tasten da, so groß wie alles andere (Doku `zeichen-auswahl`). „Verortung löschen“ ist umkehrbar und trotzdem rot, ein Rückgängig fehlt.
- Ein Fahrzeug trägt „Organisation (Override)“ und „Fachaufgabe“ offen im Feld, Status und Auftrag kann man nur lesen.

```
 ⊕ UHS Turnhalle                          Schließen
 8 warten, 5 Plätze frei            seit 2143
 [[ Platz geben ]]     [ Rückmeldung eintragen ]
 Stand      in Betrieb          Abschnitt  Nord
 Zuletzt    2148  „Zwei Liegen frei …“
 Ort        32U MB 12345 67890   Mühlbachweg 4
            120 m nördlich vom Einsatzort   [ Verschieben ]
 [ Akte öffnen ]  [ Mehr ]
```

| Ding | erste Handlung | an Ort und Stelle änderbar | unter „Mehr“ |
| --- | --- | --- | --- |
| Einheit, Fahrzeug | Rückmeldung eintragen | Status, Auftrag, Ort | Tagebuch der Einheit, Zeichen (Fachaufgabe, Organisation), von der Karte nehmen |
| Geortetes Fahrzeug, Helfer-App | wie oben | Ort; „Ortung, vor 7 min, veraltet“ steht dabei | Hinweis: die nächste Messung ersetzt die Handsetzung |
| Personal | Akte öffnen | Ort | Zeichen, von der Karte nehmen |
| Hilfs-, Betreuungs-, Sammelstelle, Bereitstellungsraum | was die Stelle gerade braucht | Meldung (Zahl), Ort | von der Karte nehmen |
| Schaden, Tier | nächster Schritt des Vorgangs | Status, Ort | von der Karte nehmen |
| Betroffene | Akte öffnen, mit „Zugriff wird protokolliert“ | Fundort | nur was der Marker schon hat: Nummer und Sichtung; die Akte lädt nie von selbst (PD1) |
| Lagemeldung | Meldung öffnen | Lage-Angaben: Text, Ort | |
| Abschnitt | Auftrag erteilen | Fläche | **hervorheben** (Fokus), Fläche löschen (zweite Handlung) |
| Gefahrengebiet | Stufe setzen oder ändern | Name, Art, Notiz, Form, Radius | Matrix öffnen, aufheben |
| Andere Fläche, Bezirk | je nach Art | Name, Art, Farbe (nur Skizze), Notiz, Form, Bezirk | sichtbar auf, aufheben |
| Gemaltes Zeichen | Name eintragen | Name, Organisation | Zeichen tauschen, anheften, als Begriff speichern, sichtbar auf, löschen |
| Einsatzort, Führungsstelle | Akte öffnen | Einsatzort: Ort; Führungsstelle nur in den Einsatzdaten | |
| Pegel (PEGELONLINE) | „Als maßgeblichen Pegel festlegen“; ist er es schon, steht „maßgeblicher Pegel“ oder „Leitpegel“ da und die Taste fehlt | nichts | Verlauf in Wetter und Pegel öffnen; Quelle, Stand, alle Angaben |
| Amtliche Warnung (NINA) | „Vollmeldung lesen“, öffnet warnung.bund.de und sagt das; ohne Netz gesperrt mit Grund | nichts | Quelle, Stand, alle Angaben des Auszugs |
| Andere Fachebene, Drohnenfoto, fremde Daten | keine; fremde Daten: „Als eigene Zeichnung übernehmen“ | nichts | Quelle, Stand, alle Angaben |

- **Speichern:** Name mit Eingabetaste oder „Übernehmen“. Beim bloßen Verlassen wird nicht mehr still gespeichert, wie es Bezeichnung und Radius heute tun; der Text bleibt als Entwurf stehen.
- **Ort in Worten**, Koordinate darunter in der gewählten Schreibweise.
- **Pegel festlegen** braucht das Schreibrecht in Wetter und Pegel. Ist die Liste voll, ist die Taste gesperrt und nennt Grund und Ziel: „Schon 5 Pegel. In Wetter und Pegel einen entfernen“ (heute `pages/lagekarte/FachebenenInspector.tsx:261-325`; Paket 09 führt die Liste). Nachgetragen beim Abgleich, ebenso die Vollmeldung (`FachebenenInspector.tsx:133-160`): die Karte trägt nur einen Auszug der Warnung.
- **Von der Karte nehmen** geht sofort und trägt Rückgängig. Rot und mit zweiter Handlung nur, was verloren geht: „Fläche von Nord löschen“, „Gefahrengebiet Deich Nord aufheben, die Bewertung geht verloren“.
- **Nur Abschnitt Nord hervorheben** bleibt: Fremde Kräfte werden blass, nichts verschwindet, keine Zahl ändert sich. Unten steht das Band mit „Aufheben“.
- **Zurück:** Kam man von einer Seite, um etwas zu verorten, steht „Zurück zu R-005“ oben im Feld, nur dort.

**Haupttaste:** die erste Handlung aus der Tabelle. **Handy:** das erste Drittel zeigt Name, Maß und Taste, der Rest folgt auf Antippen. **Zustände:** *kein Recht:* Felder ohne Kante, Grund als Satz. *Netz weg:* vormerken lassen sich Meldungen und die Zahlen von Bezirk und Betreuungsstelle, wie heute (`offline/queue.ts:34-59`). Status, Ort und alles Übrige ist gesperrt mit Grund. *Inzwischen entfernt:* „S-001 wurde 2204 storniert“, Getipptes bleibt lesbar. *Mehrere gewählt:* gibt es nicht; das Bündel öffnet eine Liste statt eines Fächers auf der Karte, wenn mehr als sechs Dinge darin sind.
**Zeitlinie:** Ereignisse des Gewählten treten hervor, der Rest wird leiser. Umgekehrt zeigt ein Punkt der Linie sein Ding auf der Karte.

---

## 4. Ebenen und Ansichten

**Form:** Einrichtung im Feld rechts; zugleich die Legende.

**Aufgabe:** „Was will ich sehen?“ Selten: beim Einrichten, vor der Lagebesprechung, bei neuer Gefahr.

**Was heute bricht:** Drei Begriffe für Ähnliches (Kartenansicht, Ebenen, Kartengrundlage) an zwei Orten. „In dieser Ansicht speichern“ ist die lauteste Taste (Doku `kartenansicht`), sagt aber nicht, dass es für alle gilt. Was in der Ansicht „Verkehrslage“ gezeichnet wird, fehlt auf „Standard“ und auf dem Lagemonitor (`useKartenInteraktion.ts:756, 1106`; `lagekarte.md`, „Kartenansichten“). Ein Gefahrengebiet kann so für andere unsichtbar sein.

```
 Ebenen                                   Schließen
 Ansicht   (•) Standard   ( ) Verkehrslage   [ Neue ]
 Nur bei dir geändert:  [ Für alle speichern ] [ Zurücksetzen ]
 / Ebene suchen
 Kräfte                                        alle
   ▭ Einheiten               4   sichtbar
   ⊡ Bereitstellungsräume    1   sichtbar
   leer: Fahrzeuge, Personal, Abschnitte            ›
 Lage            … Einsatzort, Zonen, Schäden
 Betroffene und Versorgung   Betroffene aus
 Amtlich und fremd
   DWD-Warnungen   Stand 2158   sichtbar
   Pegel           nicht erreichbar seit 2140       ›
 Grund   (•) Grundkarte  ( ) Offline  ( ) ohne   [x] nachts dunkler
```

- **Das Zeichen in der Zeile ist das Zeichen auf der Karte.** Damit ist die Liste die Legende. Bei Betroffenen und Fachebenen klappt die Erklärung auf.
- **Leere Ebenen** stehen in einer Zeile zusammen, sind aber schaltbar und werden gefunden. Kommt etwas hinzu, rücken sie heraus.
- **Fachebenen** bleiben alle: Warnungen (NINA, DWD), Pegel, Hochwasser, Luftqualität, Strahlung, Autobahn, Parken, KRITIS, Energie, Satellit und seine Bilder, Drohne. Mit Stand, „veraltet“ und Grund bei Ausfall.
- **Neue Zeichnungen stehen auf allen Ansichten.** Nur hier zu sehen ist eine bewusste Wahl in „Mehr“. Verdeckt eine Ansicht Zeichnungen, steht oben „2 Zeichnungen nur auf Verkehrslage“ (SF14). Siehe Frage 1.
- **Bild unterlegen** (Lageplan, Luftbild): Zeile mit Deckkraft. Einpassen über **zwei Punkte**: Punkt im Bild wählen, gleichen Punkt auf der Karte wählen, noch einmal, fertig. Griffe für Verschieben, Größe und Drehen bleiben als zweiter Weg, auch zum Nachstellen.
- **Fremde Daten** (GeoJSON, KML, KMZ, Adresse) kommen hier hinzu statt im Seitenkopf. **Drohne:** zuschalten, Livebild und Fotos wie heute; das Bildfenster lässt Karte und Tasten frei.
- **Haupttaste:** keine in Ruhe. „Für alle speichern“ wird hell, sobald etwas abweicht. Schalten selbst wirkt sofort.
- **Handy:** ganze Fläche; „Fertig“ unten. **Zustände:** *lädt:* „…“ statt Zahl; *Netz weg:* Schalten und Ansicht wechseln gehen, speichern nicht; *kein Recht:* Zeile mit Grund, ohne Zahl; *viele Ansichten:* ab fünf wird die Reihe zur Auswahl. **Zeitlinie:** Beginn und Ende amtlicher Warnungen, Pegelspitze.
- **Löschen einer Ansicht** fragt wie heute, was mit den Zeichnungen geschieht; Umbenennen und „als Standard“ stehen an der Ansicht.

---

## 5. Messen

**Form:** Werkzeug der Karte. **Aufgabe:** „Wie weit, wie groß, wie weit reicht es?“ Alle, auch ohne Schreibrecht, Sekunden lang.

**Was heute bricht:** Der Wert steht im Kasten unten, nicht an der Linie (Doku `messen`). Aus einem gemessenen Radius wird keine Absperrung, man fängt neu an.

- Taste `M` oder „Messen“, dann tippen. Der Wert steht **an der Linie**, Teilstrecken an jedem Stück. Unten eine Zeile: „Strecke 1,2 km“, „Strecke | Fläche | Radius“, `[ Neu ]`, `[[ Fertig ]]`.
- **Weiter damit:** „Als Absperrbereich 300 m setzen“ oder „Als Linie behalten“ reicht die Figur an „Setzen“ weiter. Ohne Schreibrecht fehlt das.
- Beginn vom Einsatzort, vom gewählten Ding oder von „Messen ab hier“. Ein Tipp auf ein Zeichen nimmt dessen Ort als Punkt; heute setzt er keinen.
- Handy und Handschuh: Fadenkreuz wie beim Setzen. Zustände: Messen geht ohne Netz und im Lagestand; nichts wird gespeichert, nichts steht auf der Zeitlinie.

---

## 6. Lagestände auf der Zeitlinie

**Form:** Karte, zurückgestellt. **Aufgabe:** Zeigen, wie es war und was sich geändert hat. Zur Lagebesprechung, bei Ablösung, in der Nachbereitung.

**Was heute bricht:** Eine eigene Zeitachse mit Schieber, Abspielen und Auswahl unten (Doku `lagestand`), dazu ein gelbes Band oben. Die Karte selbst sieht dabei aus wie jetzt; Ebenen, Knöpfe und Farben sind gleich.

```
 ╔═ Stand 1743, Lagebesprechung 1 ═══ nicht jetzt ═══════════ [[ Zurück zu jetzt ]] ═╗
 ║   Karte in gedämpftem Grund, Zeichen und Sichtung unverändert                      ║
 ║        neu seit 1743: 2      verlegt: 3      weg: 1        [x] Unterschied zeigen  ║
 ╚════════════════════════════════════════════════════════════════════════════════════╝
   ◆1743 ──── ◆1930 ──── ◆2100 ──────────── 2205 jetzt         [ Abspielen ]
```

- **Gesicherte Stände sind Rauten auf der Linie.** Antippen stellt die Karte zurück, Abspielen geht von Raute zu Raute. Dazwischen gibt es keine Daten; die Linie rastet ein und tut nicht so, als wüsste sie mehr.
- **Rahmen rundum** und dauerhaftes Wort „nicht jetzt“. Setzen, Auswahl-Handlungen und Schreiben verschwinden. Lesen, Messen, Ebenen, Drucken und Exportieren bleiben, die Ausgabe trägt den Stand.
- **Unterschied zeigen** (neu): was seither kam, wegging oder umzog, mit Wort am Zeichen und als Liste. Beide Stände liegen vor; ob die Kennungen dafür reichen, ist nicht geprüft.
- **Stand sichern** steht an der „jetzt“-Marke, mit freiem Namen. Die Lagebesprechung schlägt es beim Beginn vor („Stand sichern und beginnen“). Von selbst sichert heute nichts, gefunden wurde nur der Weg über die Taste.
- **Zustände:** *kein Stand:* nur „Stand sichern“. *Netz weg:* frühere Stände „ohne Netz nicht geladen“. *Fehlt etwas im Stand:* Betroffene, Drohne und Führungsstelle nennt ein Satz, nicht nur die gesperrte Ebene. *Mehr als zwölf Stände:* enge Rauten fassen sich zu einer Zahl zusammen, Antippen öffnet die Liste. Umbenennen und Löschen gibt es wie heute nicht.
- **Handy:** Linie öffnen, Raute wählen, „Zurück zu jetzt“ liegt unten beim Daumen.

---

## 7. Ausgeben: Druck, Anlage, Datei

**Form:** Dokument. **Aufgabe:** Die Lage mitgeben, an Bericht, Befehl, Nachbarn oder Aushang. S2, wenige Male je Einsatz.

**Was heute bricht:** Fünf der sieben Tasten im Kopf, jeden Tag sichtbar, selten gebraucht (Rundgang `fuekw/044`). Dass Personen und Freitexte im Export fehlen, erfährt man erst danach in der Meldung.

Unter „Mehr“ steht ein Eintrag **„Karte ausgeben“**. Er öffnet rechts die Wahl, links wird die Karte zum Blatt mit Rand:

```
 Ausgeben als   (•) Blatt A4 quer   ( ) Anlage an Bericht oder Befehl   ( ) Datei
 Blatt:   Ausschnitt verschieben und zoomen, Maßstab ca. 1 : 5 000, Legende aus dem Gezeigten
 Anlage:  Lagebericht „Lage 1400“  |  Befehl „Verlegung …“  |  neuer Lagevortrag
 Datei:   Google Earth (KMZ)  |  GIS (GeoJSON)  |  Fireboard und GPS (GPX)
          Enthält 14 Dinge. Nicht dabei: Personen, Tiere, Lagemeldungen, Funktionen, fremde Daten, Freitexte.
 [[ Blatt drucken ]]   heißt je nach Wahl  „An Lagebericht 1400 anhängen“, „KMZ mit 14 Dingen speichern“
```

Zustände: *nichts eingeblendet, lädt, ohne Netz, kein offener Entwurf, Karte nicht darstellbar:* Grund neben der Taste, wie heute im Wortlaut. *Übung:* „ÜBUNG“ im Kopf des Blatts; ob KMZ, GeoJSON und GPX es tragen, ist nicht geprüft und gehört hinein (UE1). *Alter Stand:* Blatt und Datei tragen seine Zeit. Zeitlinie: Eine Anlage steht am Bericht, nicht hier.

---

## 8. Karte ohne Einsatz, Skizze, Planungskarte

**Form:** Karte, gleicher Baustein, anderer Rahmen. **Aufgabe:** Nachschlagen (jedes Konto), vordenken (Skizze, vor Übung oder Dienst), einen Dienst auf der Karte vorbereiten (Planende). Am Schreibtisch, manchmal am Handy.

**Was heute bricht**
- Der Entwurf lebt nur im Speicher: Neuladen verwirft ihn nach einer Browserfrage (`karte-ohne-einsatz.md`, „Zeichnen und als Skizze ablegen“; `pages/lagekarte/AGENTS.md`, „Skizzen“). Still geht nichts verloren, ein Absturz des Browsers kostet trotzdem alles.
- Der Name steht doppelt im Kopf, einmal im Pfad, einmal daneben (`karte/KartePage.tsx`, `karte/SkizzeKartePage.tsx`).
- Ohne Karte zeigt die Seite Schwarz und einen Verweis auf die Verwaltung, auch wer dort nicht hin darf (Rundgang `fuekw/003`, `handy/003`; für Konten ohne Verwaltungsrecht nicht geprüft).
- Nichts lässt sich drucken oder als Datei mitnehmen.

```
 ‹ Skizzen   _Stadtfest Aufbau_   geteilt mit der Organisation          [ In Einsatz oder Planung übernehmen ] [ Mehr ]
 │ / Ort, Koordinate, Zeichen        │                                          Ebenen
 │        ▒ Festmeile                                                                          [+]
 │        ○ Feuerwerk, 120 m                                                                   [−]
 │ 100 m                      [[ Setzen ]]  [ Messen ]  [ Liste ]
```

| | Karte (`/karte`) | Skizze | Planungskarte |
| --- | --- | --- | --- |
| Rahmen | „Karte“, kein Einsatz | Name, am Wort änderbar | Rückweg zur Planung, Name, Zeitraum |
| Links oben | Suche; leer: eigene und geteilte Skizzen als Vorschläge | Suche | Suche |
| Haupttaste | „Setzen“, mit Entwurf „Als Skizze ablegen“ | „Setzen“ | „Setzen“ |
| Speichern | bleibt als Entwurf am Gerät, „Entwurf von 1720“, bis abgelegt oder verworfen; beim Abmelden gelöscht (TE4) | sofort | sofort |
| Setzen bietet | gemalte Zeichen, Absperrbereich, Absperrgrenze, Sperrgebiet, Skizze | dasselbe | dasselbe; neu: Posten des Plans mit Ort (Server nötig) |
| Teilen, löschen | „Verwerfen“ mit Rückgängig | „Mehr“: teilen, löschen mit zweiter Handlung | an der Planung |
| Übernehmen | erst ablegen | zeigt vorher „4 Flächen, 3 Zeichen in Einsatz Starkregen, steht im Tagebuch“, dann diese Taste | geht mit der Planung in den Einsatz |
| Nur lesen | nie | fremde geteilte: „von Anna Probe, nur ansehen“ | nach Übernahme, mit Weg zum Einsatz |
| Zeitlinie | keine | keine | keine; Zeitraum im Kopf |

- **Skizzen-Liste:** Name, wann geändert, Zahl der Flächen und Zeichen, geteilt oder eigen, im Suchfeld und unter `L`. „Skizzen 0, Keine Skizzen“ entfällt als Kasten.
- **Sieht aus wie eine Lagekarte, ist keine:** Statt des Einsatznamens steht „Kein Einsatz“, bei Planung „Planung“. Niemand darf eine Skizze für die Lage halten. Fachebenen, Position, Messen und Ausgeben (neu) sind dieselben wie im Einsatz.
- **Handy:** wie Ansicht 1 ohne Linie, die Karte reicht bis zur Tastenreihe. **Zustände:** *leer:* Karte am Standort der Organisation, kein Text nötig. *Netz weg:* Entwurf geht weiter, Ablegen gesperrt mit Grund. *Skizze gibt es nicht oder ist nicht geteilt:* gleicher Satz, damit nichts verraten wird. *Grenzen* (200 Skizzen, 500 Flächen, 500 Zeichen): Hinweis ab 90 %, nicht erst als Fehler.

---

## 9. Kleine und fremde Karten

Derselbe Baustein, von anderen Paketen eingebaut. Hier nur, was er dort können muss.

| Ort | Größe | Bedienung | Abweichung |
| --- | --- | --- | --- |
| Einsatz anlegen, Einsatzdaten, Fundort, Schaden, Stelle | Ort wählen | Fadenkreuz, „Diesen Ort nehmen“ | ersetzt den Sprung zur Lagekarte und zurück; „In der Lagekarte öffnen“ bleibt |
| Akte einer Person, Stelle, eines Bezirks | Ausschnitt | ansehen, Antippen öffnet groß | ohne Karte: Ort in Worten |
| Karte der Betroffenen (Paket 07) | Arbeitskarte | gleiche Bündel und Fadenkreuz | nur Betroffene |
| Karte am Gerät eines Abschnitts (`geraet/GeraetAbschnittKarte.tsx`) | Arbeitskarte | lesen, Position | nur die eigene Stelle, kein Setzen |
| Lagemonitor | Anzeige | keine | große Schrift, keine Betroffenen, Stand sichtbar. Heute auch ohne Einheiten, Skizzen, Bezirke und fremde Daten (`geraet/LagemonitorKarte.tsx:70`); Einheiten brauchen den Server |

---

## 10. Wo jede heutige Funktion bleibt

| Heute | Neu |
| --- | --- |
| Drucken, Als Anlage an, drei Exporte | „Mehr“, Karte ausgeben |
| Fremdebene hinzufügen, umbenennen, färben, entfernen | Ebenen, „Amtlich und fremd“ |
| Arbeitsmodus | entfällt: die Karte hat den Platz von selbst. Vollbild und zweites Fenster über „Mehr“ und Strg+K; `?arbeitsmodus=1` landet auf der Karte |
| Leiste ein- und ausblenden, Reiter Ebenen, Objekte, Auswahl | entfällt: ein Feld, das nur bei Bedarf da ist |
| Objekte mit Gruppen, „Nicht verortet“, Geortet | „Liste“; „ohne Ort“ als Taste; „geortet“ als Filter mit Alter |
| Knöpfe Zeichen, Zeichnen, Platzieren, Fläche zeichnen | Setzen |
| Kartengrundlage oben links | Ebenen, „Grund“; bei Ausfall des Grunds eine Zeile auf der Karte mit „Offline nehmen“ |
| Zeigerkoordinate oben links | neben dem Maßstab, nur mit Maus |
| Norden, Position, Zoom | bleiben rechts; Norden nur bei gedrehter Karte |
| Kartenansicht und ihre Aktionen, Hell oder Dunkel der Karte | Ebenen, oben und „Grund“ |
| Suchnadel | bleibt am Treffer, „Entfernen“ am Schild |
| Aufgefächertes Bündel | bis sechs Dinge wie heute, darüber Liste |
| Zeitachse, Stand, Abspielen | Zeitlinie |
| Kontextmenü | „Hier“, erweitert |
| Alte Adressen (`?platzieren`, `?zeichnen`, `?zentrum`, `?ort`, `?abschnitt`, `?snapshot`, `?ansicht`, `?gefahrengebiet`, `?evakuierungsbezirk`) | gelten weiter und öffnen Feld oder Werkzeug (TE7) |

Ganz gestrichen sind nur Formen: feste Leiste, Modus-Band, Fuß-Kästen, Schalter „Weitere zeichnen“.

## Wo Richtung und Seitenformen nicht tragen

1. **„Karte: die Fläche ist der Inhalt“ reicht nicht.** Fällt die Fläche aus oder hört jemand die Seite nur, muss dieselbe Lage als Liste da sein. Die Form heißt besser „Karte mit Liste“.
2. **„Farbe gehört der Lage“ gilt auf der Karte nur für das, was wir zeichnen.** Kartengrund, Organisationsfarben und Fachebenen sind bunt. Darum trägt Handlungsrot hier Fahne und Wort.
3. **„Unquittiert gefüllt, quittiert umrandet“ gilt nicht für Flächen.** Ein Gebiet ist gefüllt, weil es eine Fläche ist.
4. **Die Zeitlinie ist kein stufenloser Regler.** Zwischen zwei gesicherten Ständen weiß niemand, wo eine Einheit stand. Ein Regler, der gleitet, erfindet Daten.
5. **Linie und Schreibzeile kosten auf der Karte zu viel Höhe.** Hier eine Zeile von 56 px mit Taste „Eintragen“, am Handy eine Textzeile.

## Fragen an den Inhaber

1. Sollen neue Flächen und Zeichen immer auf allen Kartenansichten stehen? Empfehlung: ja. Sonst kann ein Gefahrengebiet für den Lagemonitor und andere Plätze fehlen. Bestehende Zuordnungen bleiben.
2. Soll der Beginn einer Lagebesprechung den Stand der Karte mitsichern? Empfehlung: ja, vorgewählt und abwählbar. Das füllt die Zeitlinie, kostet Speicher und hält mehr Beweisstände.

## Nicht geprüft

- Die Rundgang-Bilder der Lagekarte zeigen keinen Kartengrund; `handy/044` ist beim Laden aufgenommen und leer. Beurteilt nach Doku-Bildern (nur Rechner) und Code. Bilder mit Handschuh, am Tablet, von Ortssuche, Gefahrengebiet-Auswahl, Bild einpassen und Skizze fehlen.
- Alle Flächenmaße sind gerechnet, die Dunkelschicht über dem Grund und die Kontraste der neuen Kanten nicht gemessen. Farbenfehlsichtigkeit nicht erprobt.
- Fadenkreuz mit Handschuh im fahrenden Wagen, Einpassen über zwei Punkte, Schilder bei zehn und mehr Abschnitten: nicht erprobt.
- Ob die Kartenbibliothek `Tab` durch Zeichen und das Fadenkreuz per Tastatur ohne eigenen Aufbau trägt.
- Ob Ortswechsel von Einheit, Fahrzeug, Schaden und Hilfsstelle einen Tagebucheintrag schreiben. Belegt „kein Eintrag“ nur für Bereitstellungsraum, Tier und Sammelstelle.
- Ob „Meldung zu diesem Ort“ und „Schaden hier“ ihre Koordinate ohne Netz mit vormerken.

## Gegenprüfung

- Geprüft: 15 Belege am Code, das Handbuchkapitel bis Zeile 760, Rundgang 044 am Rechner und Shot 03. Alle stimmen; „26“ im Bild gegen „48“ im Text ist wirklich so.
- Keine heutige Funktion fehlt, soweit gelesen. Ansicht 10 deckt alle Abläufe des Kapitels ab.
- Behoben: Ohne Netz geht an der Auswahl mehr als beschrieben (Bezirk, Betreuungsstelle) und beim Status weniger.
- Behoben: Alter Ort fehlt heute bei sechs weiteren Arten; die Datei nannte nur die Flächen. Rückgängig hätte fremde Ortswechsel überschreiben können.
- Behoben: Bestätigungsstand der Gefahr fehlte auf der Karte; Farbe für niedrig widersprach Paket 09 ohne Begründung.
- Bedingung für den Bau: Schutz vor stillem Überschreiben bei Flächen zuerst, sonst macht „Setzen“ den Verlust nur schneller.
- Modern: ja, das ist die stärkste der drei Dateien. Fadenkreuz und Dunkelschicht gehören vor dem Bau auf ein echtes Tablet.
