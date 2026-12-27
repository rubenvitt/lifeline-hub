# Lagebild, Lagemonitor, Lageberichte, Seiten für Externe, Diagramme

Entwurf vom 23.12.2026. Kein Produktcode.

## Kern

1. Das Lagebild sagt nicht mehr nur „wie viele“, sondern „wie viele, seit wann, und wird es mehr oder weniger“. Aus sechs gleichen Kästen und fünf Paneelen werden fünf Stränge auf einer gemeinsamen Zeitachse.
2. Der Lagemonitor zeigt zuerst, was brennt, als ganze Sätze. Was ruhig ist, schrumpft auf eine Zeile. Veraltete Zahlen erkennt man aus vier Metern.
3. Die Hilfsstelle heißt überall „0 von 5 belegt, 8 warten“ und nicht mehr „8/5 überbelegt“. Bis der Server Wartende getrennt liefert, steht dort „8 vor Ort, 5 Plätze“.
4. Der gültige Lagevortrag liegt offen da, sobald man „Lageberichte“ antippt. Geschrieben wird im gesetzten Text, gespeichert von selbst, geprüft am Rand statt in einem Dialog.
5. Externe lesen erst drei Sätze, dann Zahlen. Wer Fotos schickt, beginnt mit dem Foto, und ein abgelaufener Code löscht nichts mehr.
6. Alle Diagramme folgen einer Regel: links war, rechts kommt, eine Linie ist jetzt, die Beschriftung steht am Bild.

**Belege.** Pfade ohne Präfix liegen unter `frontend/src/`. „Rundgang“ sind Aufnahmen der heutigen App (1440 × 900 und 390 × 844, nur der erste Schirm). „Shot“ und „Kritik“ liegen im selben Arbeitsordner, „Doku“ unter `docs/anwender/bilder/`. Zahlen in den Skizzen sind Beispiele. In den Skizzen ist `[[Taste]]` die Haupttaste, `[Taste]` eine normale, `_Wert_` am Ort änderbar.

## Übersicht: heute und neu

| Heute | Neu |
| --- | --- |
| Lagebild `/lage-dashboard` | bleibt als Seite, ganz umgebaut (1) |
| Großbild des Lagebilds | bleibt, wird eine Spielart der Form Anzeige (2) |
| Lagemonitor | bleibt, umgebaut (2) |
| Externe Lagemonitore | keine Ansicht von uns: fremde Anzeigen lesen über eine Anbindung. Sie bekommen die Zusammenfassung schon heute, darum zählt die Freigabe sie mit (3) |
| Lageberichte, Liste und Detail | eine Fläche: links Fassungen, Mitte Text (3). Beide Adressen gelten weiter |
| Lagebild für Externe, zwei Stufen | bleibt, Reihenfolge gedreht (4) |
| Dateien senden für Externe `/eingang` | bleibt, Ablauf gedreht (5) |
| QR-Anzeige am Rechner | bleibt, wird Form Anzeige (5) |
| Eingang prüfen, übernehmen, verwerfen | bei den Dokumenten, siehe Paket 03 Abschnitt 7 |
| Link ausgeben und widerrufen, Geräte koppeln | „Zugang zum Einsatz“, siehe Paket 03 Abschnitt 9 |
| Diagramme in neun Ansichten | sechs Bildarten, eine Regel (6) |

---

## 1. Lagebild

**Form:** Plan mit Zahlen, eigene Spielart „Stränge“. Keine der zwölf Formen passt genau (siehe Schluss).

**Aufgabe:** In 20 Sekunden wissen, wie die Lage steht, wohin sie sich bewegt und wie alt das Wissen ist. Das brauchen S2 vor der Besprechung, die Einsatzleitung nach einer Erkundung, die Ablösung und jeder Besuch in der Führungsstelle.

**Was heute bricht**

- Sechs gleich große Kästen, „Vermisste 0“ so groß wie „Betroffene“ (Rundgang fuekw/043). Wer hinsieht, muss jede Zahl lesen, um zu wissen, dass nichts ist.
- Keine Zahl sagt, ob sie steigt oder fällt, und keine trägt eine Uhrzeit. Genau das ist aber die Frage in der Besprechung.
- „Einsatzdauer 5 h 05 min“ steht zweimal auf dem Schirm, in der Kachel und unten in der Navigation (Rundgang fuekw/043).
- Gefahrenmatrix und Sichtung stehen nebeneinander und benutzen beide Orange und Rot, einmal für die Warnstufe, einmal für die Sichtungskategorie. Unter beiden bleibt rund ein Drittel der Fläche leer (Rundgang fuekw/043).
- Die Spalte „Jüngste ETB-Einträge“ zeigt Systemzeilen in fünf Farben und wiederholt das ETB. Die Bilanz, das Klügste auf der Seite, liegt unter dem Rand.
- Es gibt keine Karte auf der Seite, die Lagebild heißt.
- Tablet mit Handschuh: die Paneele beginnen erst bei etwa 632 von 800 Punkten, Wörter brechen als „EVAKU-IERT“ und „VER-MISSTE“ (Shot tablet-handschuh/01-dashboard).
- Handy: vom zweiten Alarm bleibt „+1“ (Rundgang handy/043). Die Seite ist 2366 Punkte lang.

**Neu, Rechner**

```
Lagebild                                                       [Anzeige anpassen] [Auf großen Schirm]

Wasser steigt weiter, Mühlbachweg wird geräumt. Zwei Züge vor Ort,        +---------------------------+
der dritte ist für 2230 zugesagt.                                         |  Karte, nur ansehen       |
Lagevortrag Fassung 1, Stand 2059, vor 66 min                             |  tippen öffnet Lagekarte  |
[[Neuen Lagevortrag daraus machen]]                                       +---------------------------+

Drei Dinge zu tun: 2 Sofortmeldungen offen, 1 Bestätigung überfällig                          zum Überblick >
---------------------------------------------------------------------------------------------------------------
                                    1900       2000       2100       | 2205 jetzt      2300       2400
GEFAHR
Ertrinken, akut        2140         ........hoch........####akut#####|
Gerstungen 312 cm, steigt    2145   ___________----------''''''''''''|- - - - - - - -  340 um 0400, von Hand
                                    . . . . . . . . . . . . mittleres Hochwasser 480 cm
BETROFFENE
12 erfasst             Stand 2203   ____----------------''''''''''''|
[I 1][II 3][III 5][ohne 3]          8 in Versorgung, 2 unterwegs, 2 Verbleib offen               Woraus? v
                                    SK IV steht als eigenes Feld da, sobald es jemanden gibt

KRÄFTE
1/4/14//19             Stand 2158   __________-------------------'''|- - - - - - - -  Zug 3 2230
11 Einheiten im Einsatz, 1 erwartet                                                             Woraus? v

STELLEN
Turnhalle: 0 von 5 belegt, 8 warten   2201                           Bezirk Mühlbach: etwa 96 von 120, 2140

SCHADEN UND NACHSCHUB
4 Schäden offen von 9               3 Nachforderungen offen, älteste seit 1 h 10                  1 zugesagt 2230

Keine Vermissten. Stand 2203
---------------------------------------------------------------------------------------------------------------
Zeitlinie   1850 Alarm    2010 Räumung angeordnet  2059 Lagevortrag   | 2205 |   2230 Zug 3   2300 Besprechung
```

Die Überschriften der Stränge stehen im Produkt in normaler Schreibung. In der Skizze sind sie nur zur Trennung groß.

**So funktioniert es**

- **Oben die Worte eines Menschen.** Die Sätze sind die Zusammenfassung des jüngsten freigegebenen Lagevortrags, unverändert, mit Fassung, Stand und Alter. Kein Text wird von der Anwendung erfunden. Ein Lagevortrag zur Entscheidung hat keine Zusammenfassung; dann steht dort nur sein Titel mit Stand und Weg zum Text. Stammt sie aus dem Sprachmodell, steht das dabei (BE13). Gibt es noch keinen Lagevortrag, steht dort: „Noch kein Lagevortrag. Er fasst die Lage für alle in Worte.“
- **Karte** ist der Baustein aus Paket 10 in der Größe Ausschnitt.
- **Eine Achse für alles.** Alle Stränge und die Zeitlinie unten haben dieselbe Zeitteilung und dieselbe Jetzt-Linie. Dadurch sieht man ohne Rechnen, dass das Wasser stieg, bevor die Betroffenen mehr wurden.
- **Drei Teile je Strang, immer gleich.** Links Satz, Zahl und Uhrzeit. In der Mitte, was war. Rechts der Jetzt-Linie, was kommt: Vorhersage, zugesagte Kräfte, gesetzte Fristen. Kommt nichts Bekanntes, bleibt es dort leer. Eine Warnstufe endet darum immer an der Jetzt-Linie.
- **Nichts Erfundenes.** Eine Grenzlinie erscheint nur, wenn sie jemand festgelegt hat (Kennwert des Pegels mit Quelle, Plangröße). Wo der Server keine Geschichte liefert, steht eine Zahl ohne Kurve und nicht eine glatte Linie.
- **Ruhiges wird klein.** Was keinen Befund hat, wandert in die letzte Zeile: „Keine Vermissten, keine Nachforderung offen“. Ein Name steht dort nur, wenn seine Quelle geladen ist. Eine nicht geladene Quelle bekommt „nicht geladen“ und bleibt als eigene Zeile stehen. „Nicht beurteilt“ ist nie „keine Gefahr“.
- **Woraus?** klappt unter dem Strang die Zerlegung auf (heute Paneel „Bilanz“): erfasst, davon entlassen, übergeben, in Notunterkunft, verstorben, dadurch in Versorgung mit Teilmengen. Bei Kräften: geführt, entlassen, im Einsatz mit vor Ort, alarmiert, abgelöst, ohne Zeitachse.
- **Jede Zahl führt zu ihren Gezählten.** Tippen auf „II 3“ öffnet die Betroffenen, gefiltert auf SK II. So ist es heute an den Kennzahlen, künftig gilt es für jede Zahl.
- **Sanitätsdienst** ist dieselbe Seite mit anderen Strängen: Kontakte (Gesamtzahl, letzte Stunde gegen die Stunde davor, Säulen je Stunde nach Anlass), Versorgung (in Hilfsstelle, unterwegs, Transporte), Kräfte (Einheiten verfügbar), Stellen, Gefahr. Vermisste stehen wie sonst in der Ruhezeile oder, wenn es welche gibt, als Zeile bei den Kontakten.
- **Vermisste gibt es:** dann steht die Zahl rot im Strang Betroffene, mit Zeichen und dem Wort „vermisst“, und fehlt in der Ruhezeile. „Seit über 4 Stunden offen“ bleibt als Zusatz wie heute.

**Haupttaste:** genau eine, abhängig vom Zustand: „Ersten Lagevortrag schreiben“, „Neuen Lagevortrag daraus machen“ oder „Entwurf weiterschreiben, 5 von 8 Abschnitten“. Wer nicht schreiben darf, sieht keine.

**An der Sache bearbeitet wird** nur die Anzeige selbst. „Anzeige anpassen“ trägt am Ort, was heute in den Einstellungen liegt: die Reihe Sanitätsdienst und „Nachforderungen offen“ an dritter Stelle (`pages/einstellungen/EinsatzKennzahlen.tsx:75-106`). In Strängen ist der zweite Schalter eine Frage der Reihenfolge, weil beide Zahlen Platz haben. Zahlen ändert man an ihrer Quelle, sonst gäbe es zwei Wahrheiten.

**Handy**

```
Lagebild                      2205
Wasser steigt weiter, Mühlbachweg
wird geräumt. mehr v
Lagevortrag 2059, vor 66 min
3 Dinge zu tun                   >
----------------------------------
Gefahr
Ertrinken, akut             2140
Gerstungen 312 cm, steigt   2145
__________------''''''|- - -
----------------------------------
Betroffene
12 erfasst                  2203
[I 1][II 3][III 5][ohne 3]
----------------------------------
Kräfte    1/4/14//19        2158
Stellen   0 von 5, 8 warten
Karte öffnen                     >
----------------------------------
[[Entwurf weiterschreiben]]
Führung Kräfte Betroffene Lage Komm.
```

Auf dem ersten Schirm stehen alle fünf Stränge mit ihrer Zahl. Eine Kurve zeigen nur Gefahr und der Strang, den man antippt. Was zu tun ist, öffnet sich hinter der einen Zeile vollständig, kein „+1“ mehr. **Handschuh:** Strangzeile 72 Punkte, ganze Zeile tippbar, SK-Flächen mindestens 72 Punkte breit und in zwei Reihen, Wörter werden nie getrennt. Ablesen im Verlauf geht durch Tippen, nicht durch Ziehen.

**Zustände**

| Zustand | Verhalten |
| --- | --- |
| leer, frischer Einsatz | Die Stränge stehen da, je mit der einen Taste, die sie füllt: „Gefahren bewerten“, „Person aufnehmen“, „Kräfte aufnehmen“. Keine Nullen |
| lädt | Aufbau und Achse stehen sofort, Zahlen als „…“, nichts rückt nach |
| Netz weg | Gelbe Zeile oben „Stand 2141, ohne Netz“. Die Verläufe enden dort, die Jetzt-Linie läuft weiter, dazwischen eine Lücke mit dem Wort „unbekannt“ |
| ein Teil nicht freigegeben | Der Strang bleibt mit Namen und „nicht freigegeben“, ohne Zahl |
| eine Quelle fällt aus | nur dieser Strang: „Kräfte nicht geladen“, „Neu laden“ |
| viele Einträge | Gefahr zeigt drei Zeilen, höchste zuerst, dann „5 weitere, höchste: mittel“. Stellen ebenso. Der Rest nennt immer seinen schlimmsten Wert |
| Übung | Band und Wort „ÜBUNG“ wie überall, aus der Einsatzart |

**Zeitlinie:** ganzer Einsatz, dieselbe Teilung wie die Stränge. Zieht man sie, ziehen die Stränge mit. Sie ersetzt die ETB-Spalte. Neues seit dem letzten Blick trägt eine Marke am Strang selbst („Betroffene, 2 neu seit 2150“).

**Spätere Stufe, Zurück in der Zeit:** Regler auf 2000 ziehen, die ganze Seite zeigt den Stand 2000, mit Rahmen und Band „Stand 2000, nicht jetzt“, ohne Tasten, die schreiben. Nur die Stränge, deren Geschichte belegt ist. Die anderen sagen „für 2000 nicht bekannt“.

**Entfällt oder zieht um**

| Heute im Lagebild | Dann |
| --- | --- |
| Jüngste ETB-Einträge, „2 neu“ | Zeitlinie und ETB, Marke am Strang |
| Einsatzdauer | Beginn der Zeitlinie und Kopf, einmal |
| Bilanz (Betroffene, Kräfte) | „Woraus?“ im Strang |
| Stand Lagebericht | Satz oben mit Alter |
| Hilfsstellen aktiv, geplant | Strang Stellen |
| Gefahrenmatrix-Balken, Warnstufe und Wettermarke im Kopf | Strang Gefahr, in Worten: Stufe je Gefahr, unbestätigte Gebiete, amtliche Warnung mit Quelle |
| Taste „Überblick“ | Navigation und Zeile „zum Überblick“ |
| Banner „Kennzahlreihe geändert, übernehmen“ | ruhige Zeile „Anzeige von S2 geändert, übernehmen“, nichts springt von allein |
| Betroffene unterwegs, offen, abgeschlossen | Satz unter dem SK-Streifen |

---

## 2. Anzeige: Lagemonitor und Großbilder

**Form:** Anzeige. Dieselbe Komposition an mehreren Orten, mit verschiedenem Inhalt.

**Aufgabe:** Aus vier Metern sehen, ob etwas brennt und ob das Bild noch stimmt. Das brauchen alle im Raum, ohne Maus, oft nebenbei und nachts.

**Was heute bricht (Lagemonitor)**

- Die größte Fläche gehört der Karte, und sie ist im Bild fast leer: zwei Zonen, von ihren eigenen Marken verdeckt (Shot lagemonitor/02-monitor-nacht).
- „0 Sofortmeldungen offen“ hat eine eigene große Kachel. Ruhe bekommt so viel Platz wie Alarm (dasselbe Bild).
- „8/5 überbelegt“ in Rot ist eine falsche Aussage. Gezählt werden alle Personen, die der Stelle zugeordnet sind, auch Wartende. Bei den Plätzen fehlt aber der Wartebereich (`crates/lifeline-fachmodule/src/lagemonitor.rs:850-856`, `geraet/lagemonitorFlaechen.ts:87-94`). In den Demodaten sind die fünf Plätze frei (Paket 08).
- Sichtungskategorien II bis IV stehen ohne ihre Farbe, I nur als rote Ziffer.
- Ein Satz an der Karte („Karte ohne Einheiten, Skizzen …“) ist trotz der eigenen 28-Punkte-Regel winzig.
- Helle Karte und rote Schrift auf Grau im dunklen Bild, schlecht lesbar (Doku lagemonitor/livebild.dunkel).
- Im Gerätemenü ist die gewählte Taste hell auf Hellblau und kaum zu lesen (Doku lagemonitor/geraetemenue.dunkel).
- „ÜBUNG“ steht nur klein unten links.

**Neu, Lagemonitor 1920 × 1080.** Paket 13 (Geräte, Abschnitt 12) beschreibt denselben Schirm vom Gerät her. Aufbau und Wortlaut sind hier daran angeglichen: Sätze oben links, Karte darunter, Zahlen rechts.

```
======================================= ÜBUNG ===========================================
Starkregen Musterstadt                                                            22:05
-----------------------------------------------------------------------------------------
■ Hilfsstelle Turnhalle: 8 warten, längste 3 h 10          |  Betroffene
■ 2 Sofortmeldungen offen, älteste seit 4 min              |   12      keine vermisst
■ 1 Bestätigung überfällig, seit 6 min                     |  [SK I 1][SK II 3][SK III 5]
und 1 weiterer: Erinnerung fällig                          |  ungesichtet 3
-----------------------------------------------------------|
                                                           |  Kräfte
                                                           |   1/4/14//19    11 Einheiten
                      K A R T E                            |
        Abschnitte, Zonen, Stellen, Zeichen                |  Hilfsstellen
                                                           |  Turnhalle    0 von 5   8 warten
                                                           |  Überflutung Unterstadt, akut
-----------------------------------------------------------------------------------------
 2130 SK I von 0 auf 1   2144 Turnhalle in Betrieb | 2205 |  2230 Zug 3   2300 Lagebesprechung
 Stand 2205, verbunden                                                Monitor Führungsstelle
```

- **Sätze statt Kacheln.** Höchstens drei Handlungssätze, der schlimmste zuerst, aus demselben Kern wie die Alarmzeile des Lagebilds. Was darüber hinausgeht, wird benannt und nicht nur gezählt.
- **Brennt nichts,** steht dort klein „Nichts offen“, nur wenn alle Quellen geladen sind. Die Karte wächst in den freien Platz.
- **Farbe:** unbestätigt ist gefüllt, bestätigt ist umrandet. Den Stand der Bestätigung liefert der Server dem Monitor nicht; bis dahin sind alle Zeichen gefüllt. SK-Felder sind immer gefüllt und tragen Wort und Ziffer. Kein Blinken, kein Ton. Steigt die Zahl der Sofortmeldungen oder SK I, steht 60 Sekunden lang „neu“ daneben, mit hellem Rand.
- **Übung** ist ein Band über die ganze Breite mit dem Wort, nicht ein Schild unten links.
- **Nie Namen, Meldungstexte oder Einträge.** Der Server gibt sie heute nicht heraus, dabei bleibt es. Das Wandbild im Prototyp mit „Schwer verletzte Person aus dem Keller Mühlbachweg 34“ ist damit nicht zulässig und muss geändert werden.
- **Zeitlinie ohne Schreibzeile.** Rechts die nächsten drei Programmpunkte, die es heute als „Ablauf“ gibt. Links nur Zahlenereignisse (Anstieg SK I, Pegel, Stelle in Betrieb), gleich mit Paket 13. Dafür braucht es vom Server eine eigene Liste aus Uhrzeit, Art und Stelle. Bis dahin bleibt links leer.
- **Kein Wechsel von allein.** Seiten, die sich selbst umblättern, zeigen im entscheidenden Moment die falsche.
- **Einheiten auf der Karte** fehlen heute (`geraet/LagemonitorKarte.tsx:70`), der Server liefert sie dem Monitor nicht. Bis dahin steht an der Karte in 28 Punkten „ohne Einheiten“.
- **Ohne Karte** (kein Ort, kein Kartenbild, Rechner ohne Grafik) fällt sie weg, und die Sätze bekommen den Platz. Der Grund steht in 28 Punkten.
- **Livebild der Drohne** steht unter der flacheren Karte, nur mit dem bestehenden Schalter an der Lagekarte, Vorgabe aus. Handlungssätze verdeckt es nie.
- **Hilfsstellen:** höchstens sechs wie heute, wartende und überbelegte zuerst, dann „3 weitere, niemand wartet“. „Überbelegt“ steht erst da, wenn mehr Menschen auf Plätzen liegen, als es Plätze gibt. Dass „8 warten“ als Handlungssatz erscheint, ist neu und gehört dann in den gemeinsamen Kern.
- **Sanitätsdienst:** „Hilfeleistungen“ statt „Betroffene“. Kräfte an Hilfsstellen stehen als Zusatz bei den Kräften, beides wie heute.

**Zustände**

| Zustand | Lagemonitor |
| --- | --- |
| veraltet ab 2 min | Gelber Rand um den ganzen Schirm, und als erster Satz eine volle gelbe Leiste: „Stand 2134, seit 31 min keine neuen Daten“. Zahlen gedämpft. Die Uhr läuft weiter |
| keine Verbindung beim Start | „Keine Verbindung. Dieser Monitor speichert nichts.“ und die Uhr |
| ein Teil fällt aus | nur dieser Teil sagt „nicht geladen“ |
| Bereich nicht freigegeben | fehlt wie heute, die übrigen rücken auf |
| Kopplung beendet | „Kopplung beendet“ und der Weg zum neuen Code, wie heute |
| viele Handlungssätze | drei ganz, der Rest benannt |
| Hell, Dämmerung, Nacht | alle drei Lichter, auch die Karte |

**Haupttaste:** nur am Anfang „Anzeige starten“ (Vollbild, wach halten, mit Hinweis, wenn der Browser das nicht kann). Danach keine.

**An der Sache bearbeitet wird** nichts. Das Gerätemenü bleibt hinter drei Sekunden Druck auf die unterste Zeile, mit allem von heute: Vollbild, neu laden, Hell, Dunkel, System, Helligkeit, abmelden mit Rückfrage, schließt nach 30 Sekunden. Neu ist die Dämmerung und eine lesbare Auswahl: dunkle Schrift auf heller Fläche. Vorschlag für später: Licht und Neuladen auch aus „Zugang zum Einsatz“, damit niemand auf einen Stuhl steigt. Das braucht den Server.

**Abweichungen der Anzeigen** (Karte ist überall der Baustein aus Paket 10)

| Anzeige | Wer sieht sie | Handlungssätze | Karte | Zeitlinie | Bedienung |
| --- | --- | --- | --- | --- | --- |
| Lagemonitor | jeder im Raum | bis 3, ohne Namen | groß | Zahlenereignisse, Programm | nur Gerätemenü |
| Großbild Lagebild („Auf großen Schirm“) | Stab am angemeldeten Rechner | bis 3, ohne Namen | groß | wie Monitor | Esc, Vollbild |
| Großbild Lagebesprechung (Paket 01) | Teilnehmende | keine, dafür „Neu seit Nr. 3“ | nein | nein | Weiter, Zurück |
| Lagevortrag vortragen (Abschnitt 3) | Teilnehmende | keine | nur als Anlage | nein | Pfeiltasten |
| Lagebild für Externe (Abschnitt 4) | Empfänger des Links | keine | ja | nein | Rollen, Karte bewegen |
| QR-Anzeige (Abschnitt 5) | wer ein Foto schicken soll | keine | nein | nein | Sperren, Schließen |

Das Großbild des Lagebilds war bisher ein eigener Bau mit sechs Zahlen (`pages/lage-dashboard/LagebildGrossbild.tsx`). Künftig ist es dieselbe Fläche wie der Lagemonitor, auch ohne Namen, weil dort dieselben Leute hinsehen. Die Zusammenfassung des Lagevortrags fehlt dort vorerst: Sie ist Freitext und kann Namen enthalten (Frage 1). **Entfällt:** die Kachel „Meldungen“ (geht in die Handlungssätze), die Kachel „Ablauf“ (geht in die Zeitlinie), im Großbild die Zeile „Stand“ mit Hilfsstellen und Bericht (Hilfsstellen stehen in den Zahlen, „Lagevortrag 2059, vor 66 min“ in der untersten Zeile).

---

## 3. Lageberichte: eine Fläche statt Liste und Detail

**Form:** Dokument, mit den Fassungen links.

**Aufgabe:** Die Lage für eine Besprechung oder eine andere Stelle in Worte fassen, prüfen, freigeben und verschicken. Das macht S2, meist mit Uhr im Nacken. Alle anderen wollen nur den gültigen Text lesen.

**Was heute bricht**

- Wer den gültigen Bericht lesen will, landet auf einer zu drei Vierteln leeren Liste. „0 Entwürfe“ und „Kein Entwurf in Arbeit“ sagen dasselbe zweimal (Rundgang fuekw/045).
- Stand 2059 bei Uhrzeit 2205: dass der Bericht über eine Stunde alt ist, muss man rechnen.
- Im Bericht stehen vier gleich graue Tasten, keine führt (Rundgang fuekw/079).
- Der Entwurf zeigt Rohtext mit „# Kräfteübersicht“ und „**Stand:**“. Wie er aussieht, sieht man erst nach dem Umschalten (Doku lageberichte/entwurf.dunkel).
- „Entwurf speichern“ steht neben einem Entwurf, der alle 30 Sekunden selbst speichert. Beides nebeneinander macht unsicher.
- Übernommene Zahlen veralten im Text, ohne dass es jemand sieht.
- Der Dialog zur Freigabe verdeckt genau den Text, den man prüfen soll (Doku lageberichte/freigeben.dunkel).
- **Zwei Schreibende verlieren Text.** Jedes Speichern schickt alle Abschnitte (`pages/LageberichtDetailPage.tsx:182-186`), und der Server ersetzt sie, ohne den Ausgangsstand zu prüfen (`src/routes/vorlagendokument.rs:162-216`, `crates/lifeline-fachmodule/src/vorlagendokument/repo.rs:373-378`). Das ist gelesen, nicht im Betrieb ausprobiert.

**Neu, Rechner, beim Schreiben**

```
Fassungen            | Fassung 2, Entwurf      _Stand 2200_    gespeichert 2204  | Prüfen
                     |                                                            |
in Arbeit            | Lagevortrag zur Information                                | 6 von 8 Abschnitten
> Fassung 2   2204   |                                                            |  Medienlage leer
  6 von 8            | 1  Auftrag                                                 |  Anträge leer
                     | Räumung Mühlbachweg bis 2300, Betreuung in der Turnhalle.  | Stand vor 5 min
gilt                 |                                                            | 1 Name im Text
  Fassung 1   2059   | 3  Eigene Lage                               S3 schreibt   |  "Müller", Abschnitt 8
  vor 66 min         | +--------------------------------------------------------+ | Geht an
                     | | Kräfte 1/4/14//19, 11 Einheiten       Lagebild 2100    | |  _Leitstelle, Bürgermeister_
früher               | | jetzt 1/4/16//21           [Neuen Stand übernehmen]    | | Zusammenfassung
  keine              | +--------------------------------------------------------+ |  an 2 Links, 1 Monitor
                     | Zug 1 pumpt am Mühlbach, Zug 2 stellt die Räumung sicher. |
freie Berichte       | _weiter schreiben ..._                                     |
  1                  |                                                            |
                     | 7  Medienlage                                              |
[Neuer Bericht v]    | leer  [Aus dem Lagebild füllen]                            |
                     |                                                            | [[Fassung 2 freigeben,
                     |                                                            |   geht an 2 Links, 1 Monitor]]
```

**So funktioniert es**

- **Antippen heißt lesen.** „Lageberichte“ öffnet den gültigen Lagevortrag. Ist ein Entwurf in Arbeit und man darf schreiben, steht oben eine Zeile „Fassung 2 in Arbeit, S3, 2204“ mit Sprung dorthin. Adressen einzelner Berichte gelten weiter.
- **Links die Kette:** in Arbeit, gilt, früher, freie Berichte. Jede Fassung mit Stand und Alter in Worten. Schmal klappt sie zu einem Feld über dem Text zusammen.
- **Der gesetzte Text ist die Schreibfläche.** Antippen, schreiben, Überschrift und Liste über drei Tasten am Absatz. Kein Umschalter, kein Rohtext. Erste Stufe ohne Änderung am Format: ein Abschnitt zeigt sich gesetzt, solange niemand darin schreibt, und beim Antippen wird er zum heutigen Textfeld.
- **Übernommenes ist ein eigener Block** mit Quelle und Stand. Ändert sich die Quelle, steht der neue Wert daneben, „Neuen Stand übernehmen“ tauscht ihn. Von selbst ändert sich im Bericht nichts. Heute kennt der Entwurf nur den Zeitpunkt der Übernahme. Der Vergleich braucht den übernommenen Wert als Feld.
- **Speichern geschieht je Abschnitt,** beim Verlassen des Abschnitts und nach 30 Sekunden. Der Kopf sagt „gespeichert 2204“, „nicht gespeichert seit 2205“ oder „ohne Netz, liegt auf diesem Rechner“. Die Taste entfällt, Strg+S wirkt weiter. Der Server muss den Ausgangsstand des Abschnitts prüfen.
- **Zwei schreiben gleichzeitig:** am Abschnitt steht „S3 schreibt“. Schreiben beide denselben, bleibt der eigene Text stehen, der fremde daneben: „Meinen behalten“, „Anderen nehmen“, „Beide untereinander“.
- **Prüfen steht am Rand und immer.** Leere Abschnitte, Alter des Standes, Stand in der Zukunft, Namen im Text, Verteiler und wer den Text danach sieht. Antippen springt zur Stelle. Die Taste nennt die Außenwirkung; nach außen, an Lagebild-Links und externe Monitore, geht nur die Zusammenfassung. Liegt der Einsatz als Spiegel an einer anderen Stelle, zählt deren Empfänger getrennt. Namen sucht die Prüfung wie heute nur dort und nur unter denen, die man selbst sehen darf. „Kein Name gefunden“ heißt deshalb nie „kein Name drin“. Schreibt gerade jemand, steht auch das hier.
- **Freigeben braucht zwei Handlungen** (SF2), denn es ist endgültig, steht im ETB und geht nach außen. Der erste Druck speichert und prüft neu, dann heißt die Taste am selben Platz „Endgültig freigeben“ (bei Warnungen „Trotzdem freigeben“, Grund darüber), daneben „Zurück“. Eine Sekunde lang nimmt sie nichts an, damit ein Doppeltipp mit Handschuh nicht freigibt. Kein Fenster verdeckt den Text.
- **Nach der Freigabe** ist der Text fest und sieht anders aus: kein Rand, kein Feld, „Freigegeben 2207 von S2, ETB Nr. 201“. Rechts stehen statt der Prüfliste „Änderungen zu Fassung 1“ (Abschnitt für Abschnitt, nur Unterschiede), die Versandliste und der Verteiler.
- **Vortragen (neu):** ein Abschnitt je Schirm, groß, Pfeiltasten oder Tippen, unten „3 von 8“. Kein eigener Text, keine Bearbeitung.
- **Vorformulieren** bleibt je Abschnitt, nur mit eingerichtetem Sprachmodell. Der Vorschlag trägt den Rand „Vorschlag, nicht geprüft“, bis ein Mensch ihn übernimmt. „Vorformuliert mit Sprachmodell“ bleibt danach am Abschnitt, auch nach Änderungen, und steht in Freigabe, Druck und ETB (BE13, ADR-0178). Vorhandener Text wird nie ohne Frage ersetzt.

**Haupttaste je Zustand**

| Zustand | Haupttaste |
| --- | --- |
| noch kein Bericht | „Ersten Lagevortrag schreiben“, daneben normal: zur Entscheidung, freier Bericht |
| Entwurf | „Fassung 2 freigeben, geht an 2 Links, 1 Monitor“, dann „Endgültig freigeben“ |
| gilt, kein Entwurf | „Fortschreiben“ |
| gilt, Entwurf vorhanden | „Entwurf weiterschreiben“ |
| frühere Fassung | „Zur gültigen Fassung“ |
| nur lesen | keine |

**An der Sache bearbeitet werden** Titel, Stand, Verteiler (bis 50, auch externe Stellen), jeder Abschnitt und die Anlagen (Fernmeldeskizze, Lageplan) am Ende des Textes. Entfernen aus dem Verteiler ist ein ruhiges „entfernen“ in der Zeile mit „Rückgängig“, kein roter Papierkorb.

**Alles andere und wo es bleibt**

| Heute | Neu |
| --- | --- |
| Neuer Lagevortrag, leerer Lagevortrag, zur Entscheidung, Freier Bericht | „Neuer Bericht“ unter den Fassungen |
| Leere Abschnitte aus dem Lagebild füllen | über dem ersten leeren Abschnitt, dazu einzeln im Abschnitt |
| „aus der Vorfassung“ | bleibt am Abschnitt |
| Kopieren, Lesefassung, leeren | Kopieren und leeren im Menü des Abschnitts, die Lesefassung entfällt, weil der Text selbst gesetzt ist |
| Senden (Mail, Matrix, Threema, Fax), Schreibweise, erneut senden | rechter Rand nach der Freigabe. Senden löst immer ein Mensch aus |
| Drucken, als PDF, Nebenwege | „Ausgeben“ oben rechts |
| Zum ETB-Eintrag | im Satz „Freigegeben 2207 …, ETB Nr. 201“ |
| Rückfrage beim Verlassen | nur noch, wenn wirklich etwas nicht gespeichert ist |
| „0 Entwürfe“, „Kein Entwurf in Arbeit“ | entfallen, eine leere Gruppe erscheint nicht |

**Handy und Handschuh:** Lesen steht zuerst, die Fassungen liegen in einem Feld über dem Text, Prüfen ist eine Zeile unten („2 Abschnitte leer, 1 Name“), die sich aufklappt. Schreiben geht Abschnitt für Abschnitt auf ganzem Schirm mit „Weiter“ und „Fertig“. Mit Handschuh wird gelesen, vorgetragen und freigegeben. Zum Schreiben gibt es am Abschnitt die Diktiertaste der Tastatur, kein eigenes Mikrofon.

**Zustände:** Lädt: Fassungen und Gliederung sofort, Text als Zeilen. Netz weg: heute wird kein Bericht vorgehalten. Vorschlag: der gültige Lagevortrag liegt auf dem Gerät, mit „Stand 2059, ohne Netz“. Der Entwurf bleibt auf diesem Rechner stehen, Freigeben und Senden sind gesperrt mit Grund daneben. Kein Recht: Lesen ohne Tasten, ein Satz nennt das fehlende Recht. Entwurf inzwischen von anderen freigegeben: Band „Fassung 2 wurde 2207 freigegeben“, eigener ungespeicherter Text bleibt kopierbar. Viele Fassungen: die letzten fünf, dann „alle 14“.

**Zeitlinie:** Freigaben, der Stand des offenen Berichts als zweite Marke und die nächste Besprechung. So sieht man, ob der Bericht rechtzeitig frisch ist. Schreibzeile bleibt.

---

## 4. Lagebild für Externe

**Form:** Anzeige, zum Lesen am Handy. Zwei Stufen: „Lagebild“ und „Öffentlich“.

**Aufgabe:** Bürgermeisterin, Nachbarleitstelle oder Pressestelle wollen ohne Konto und ohne Fachsprache wissen, was los ist. Sie öffnen den Link meist einmal, am Handy, unterwegs.

**Was heute bricht** (Doku lagebild-extern/lagebild)

- Drei Kastenbänder stehen zuerst, die erklärenden Sätze ganz unten.
- „8/5“ geht hier nach außen, ohne ein Wort dazu, mit demselben Zählfehler wie auf dem Monitor.
- „SK I“ und „1/4/14//19“ sagen Laien nichts.
- Bricht die Verbindung ab, steht nur ein Zusatz neben dem Stand. Wie alt die Zahlen sind, muss man ausrechnen.

```
============ ÜBUNG ============
Starkregen Musterstadt
Stand 2205

Wasser steigt weiter, Mühlbachweg
wird geräumt. Zwei Züge vor Ort.
Lagevortrag 2059, vor 66 min

12 Betroffene
[1][3][5][3]
1 lebensbedrohlich, 3 schwer,
5 leicht, 3 noch nicht gesichtet

19 Einsatzkräfte, 11 Einheiten
Turnhalle: 8 Menschen vor Ort
[ Karte ]
Einzelheiten                     v
Gültig bis 24.12., 1000
```

- Reihenfolge: Worte, Zahlen als Sätze, Karte, Einzelheiten (Sichtung mit Kategorien, Stärke in Fachschreibweise, Stellen, ganzer Lagevortrag).
- **SK IV** kommt nicht in Laienworte: Der Satz sagt „1 in Kategorie IV“, damit die Summe stimmt und niemand etwas Falsches liest. **Vermisste** stehen als eigener Satz, wie heute als Zahl. Die Laienworte für SK I bis III sind ein Vorschlag und brauchen eine fachliche Freigabe.
- Stufe „Öffentlich“ zeigt nur Gesamtzahlen, Ort und Absperrungen, wie heute. Sie zeigt keine Zeile „nicht freigegeben“, damit niemand nach dem Fehlenden fragt.
- Karte zum Bewegen mit zwei Fingern, damit sie beim Rollen nicht hängen bleibt.
- **Haupttaste:** keine. **Bearbeitet wird:** nichts. **Zeitlinie:** keine, sie würde Interna verraten.
- **Zustände:** lädt: „Lagebild wird geladen“. Verbindung weg: gelbe Leiste oben „Keine Verbindung. Stand 2205, vor 14 min“. Leer: „Noch keine Angaben“. Nicht übertragen: der Teil heißt „nicht übertragen“, nie 0. Link abgelaufen oder widerrufen: „Dieser Link gilt nicht mehr. Einen neuen bekommst du von der Einsatzleitung.“ Welche Stelle ihn ausgab, steht dort nicht. Am Spiegel bleibt der Hinweis auf den letzten Abgleich.
- **Entfällt:** die Kastenbänder. Kein Inhalt fällt weg.

---

## 5. Dateien senden: `/eingang` und die QR-Anzeige

### Am Handy der fremden Kraft

**Form:** Erfassung ohne Konto. **Aufgabe:** Jemand am Schadensort soll jetzt ein Foto in die Führungsstelle bringen, einmal im Leben, im Regen.

**Was heute bricht:** Erst kommen Name, Stelle und Hinweis, dann das Foto. Vom Foto bleibt „IMG_4021.png 200 B“, kein Bild (Doku dateien-von-externen/extern-senden). Läuft der Code beim Senden ab, ersetzt die Fehlerseite alles, Dateien und Angaben sind weg (`extern/DokumentEingangPage.tsx:125-128`). Der Code wechselt alle 10 Minuten.

```
=========== ÜBUNG ===========
Fotos und Dateien senden

[   Foto aufnehmen   ] [ Datei wählen ]

+------+ +------+ +------+
| Bild | | Bild | | Plan |
+------+ +------+ +------+
entfernen entfernen entfernen

Dein Name      _Jana Weber_
Deine Stelle   _THW Musterstadt_
Hinweis        _Keller Nr. 34_   freiwillig

[[ 3 Dateien senden ]]
Dieser Code gilt noch 13 min
```

- **Kein Einsatzname.** Die Seite zeigt heute bewusst keine Einsatzdaten (`extern/DokumentEingangPage.tsx:59`), dabei bleibt es. „ÜBUNG“ und das Ende des Codes gibt der QR-Code selbst im Fragment der Adresse mit. Eine Antwort des Servers mit Daten verböte ADR-0173.
- **Foto zuerst,** dann die Angaben. Fehlt der Name, springt das Feld in den Blick, nichts geht verloren. Name und Stelle bleiben für die nächste Datei im selben Fenster stehen, nicht länger.
- **Haupttaste:** „3 Dateien senden“, erst ab einer Datei hell. Bis dahin ist „Foto aufnehmen“ die helle Taste.
- **Beim Senden** trägt jedes Bild seinen eigenen Fortschritt. Ein Fehler hält nur dieses Bild an, mit Grund und „noch einmal“.
- **Gültigkeit:** Der Code wechselt alle 10 Minuten und gilt danach noch 5. Was vor dem Ablauf begonnen hat, kommt an; nach „Sperren“ oder Abschluss des Einsatzes kommt nichts mehr an.
- **Code abgelaufen:** die Bilder bleiben stehen, darüber: „Der Code ist abgelaufen. Scanne den neuen in der Führungsstelle, deine Bilder bleiben hier.“ Das Neu-Scannen öffnet meist ein neues Fenster. Sauber wird es erst mit einem Sende-Schein: Wer den Code rechtzeitig geöffnet hat, darf noch eine festgelegte Zeit senden. Das braucht den Server und eine Entscheidung.
- **Fertig:** „Danke, 3 Dateien sind angekommen. 2207.“ und „Weitere senden“.
- **Übrige Zustände:** kein Netz: „Kein Netz, die Bilder warten hier“, die Taste bleibt. Grenze erreicht: „20 Dateien je Code, für mehr den neuen Code scannen“. Falsche Art oder zu groß: steht am Bild, bevor gesendet wird. Übung: Band aus dem QR-Code. **Zeitlinie:** keine.

### Am Rechner der Führungsstelle

**Form:** Anzeige. Der Code steht groß und dunkel auf Weiß, auch bei Nacht, weil Kameras das brauchen. Darunter in ganzen Sätzen: „Mit der Handy-Kamera scannen und Fotos senden. Neuer Code in 7:40.“ Rechts laufen Eingänge mit kleinem Bild und Stelle ein.

- **Was heute bricht:** die Anzeige bekommt nur den Einsatznamen (`dokumente/eingang/QrAnzeige.tsx:36`). „ÜBUNG“ steht im Bild nur, weil es im Namen der Demodaten steht. Die Einsatzart muss das Band liefern.
- **Haupttaste:** keine, der Code ist die Handlung. „Sperren“ und „Schließen“ sind normale Tasten. Gesperrt heißt es „Anzeige beendet“ mit „Neuen Code zeigen“ als Haupttaste.
- **Netz weg:** der Code verschwindet nach Ablauf und sagt es, statt einen toten Code zu zeigen. **Kein Recht:** die Taste „QR-Code für Externe“ fehlt bei den Dokumenten.
- **Eingegangenes** prüft man bei den Dokumenten (Paket 03 Abschnitt 7). „Eingegangen (3)“ springt dorthin.

---

## 6. Diagramme

**Aufgabe:** Eine Veränderung schneller zeigen, als ein Satz sie sagen kann. Kann der Satz es genauso gut, gibt es kein Bild.

**Was heute gut ist und bleibt:** eigene Zeichnung ohne Fremdpaket, eine Aussage in Worten je Bild, ein Tab-Stopp mit Pfeiltasten, Ablesen durch Zeiger oder Tippen, keine Bewegung beim Zeichnen (`components/instrument/diagramm/`, ADR-0139).

**Was heute bricht:** Jedes Bild hat seine eigene Zeitachse. Die Bilanz erklärt vier Blautöne in einer Legende darunter (Doku lagebild/bilanz.dunkel). Der Verlauf der Kontakte braucht drei Schalter in der Legende, bevor man eine Reihe allein sieht. Vergangenes und Erwartetes sehen je nach Seite verschieden aus.

**Sechs Bildarten**

| Bildart | Sagt | Wo | Heute |
| --- | --- | --- | --- |
| Maß | wie voll, gegen Plan oder Kapazität | Stellen, Lagebild, Monitor | Zahl in der Kachel |
| Anteil (SK-Streifen) | wie sich eine Menge aufteilt | Betroffene, Lagebild, Monitor, extern | Balken je Zeile |
| Verlauf | wie eine Zahl steigt und fällt, als Stufe bei Meldungen, als Linie bei Messwerten | Kräfte, Pegel, Evakuierung, Betreuung, Lagebild | Kräfteverlauf, Verlaufslinie, Stufenlinie, je eigen |
| Säulen | wie viel je Stunde dazukam | Kontakte im Sanitätsdienst, Regen, Informationstelefon | Verlauf mit Legende |
| Spur | wer wann wie lange, Ist gefüllt, Soll umrandet | Schichten, Fristen, Nachforderung in ihrer Zeile | Dienstzeit-Paneel, zwei Wasserfälle |
| Zerlegung | woraus eine Zahl besteht | „Woraus?“ im Lagebild, Einsatzbericht | Bilanz-Wasserfall |

**Regeln für alle**

1. Dieselbe Achse wie die Zeitlinie der Seite. Zeitlinie ziehen heißt, das Bild zieht mit.
2. War ist durchgezogen, kommt ist gestrichelt, jetzt ist eine Linie. Unbekanntes ist eine Lücke, keine gerade Linie.
3. Beschriftung am Ende der Linie oder in der Fläche, keine Legende. Passt sie nicht, wird das Bild zur Tabelle.
4. Farbe nur für Lage und Sichtung. Alles andere ist hell und dunkel und unterscheidet sich durch Form: gefüllt, umrandet, schraffiert.
5. Eine Grenze nur, wenn sie jemand festgelegt hat, mit Namen und Quelle: „mittleres Hochwasser 480 cm, PEGELONLINE“ oder „Plan 120, von S2“. Kennwerte sind keine Meldestufen (Paket 09).
6. Eine Aussage darüber: „Pegel steigt seit 1900 um 38 cm“. Sie wird gerechnet, nicht gedeutet. „Lage verschärft sich“ schreibt nur ein Mensch.
7. Höchstens drei Reihen je Bild. Mehr Reihen werden kleine Bilder untereinander auf derselben Achse.
8. Ablesen durch Tippen und Pfeiltasten. Mit Handschuh genügt es, in die Nähe zu tippen, der nächste Punkt gewinnt, seine Zahl steht groß darüber.
9. Druck schwarzweiß lesbar, mit Zahlen am Bild. Im Druck kein Abschnitt, der nur durch Farbe zu verstehen ist.

**Was entfällt und wo es dann ist:** die Legendenschalter beim Kontaktverlauf (stattdessen je Anlass ein kleines Bild auf „Einzeln“), die Wasserfälle bei Aufträgen und Nachforderungen (Spur in der Zeile, Pakete 01 und 05), das Dienstzeit-Paneel (gemeinsamer Zeitplan, Paket 06), das Paneel „Bilanz“ (aufgeklappt im Strang). **Haupttaste, Bearbeitung:** keine im Bild. Gehandelt wird in der Zeile daneben.

**Zustände:** Weniger als zwei Werte: kein Bild, der Satz „erste Meldung 2140: 64“. Lädt: Achse steht, Fläche leer. Netz weg: Kurve endet am letzten Stand. Viele Werte: je Bildpunkt der höchste und der tiefste, damit keine Spitze verschwindet.

---

## Was der Server dafür neu können müsste

- Je Hilfsstelle belegte Plätze und Wartende getrennt, dazu die längste Wartezeit, für Monitor und Externe. Das ist zugleich eine Korrektur und sollte vorgezogen werden.
- Verlaufswerte der Zahlen und der Warnstufe im Lagebild, soweit sie nicht schon aus Kräfte-Zeitachse, Pegeln und Meldungen folgen.
- Eine Ereignisliste ohne Personen und Freitext für den Monitor, der Stand der Bestätigung je Alarm und die Orte der Einheiten.
- Speichern je Abschnitt mit Prüfung des Ausgangsstandes, übernommene Werte als Feld.
- Einsatzart für die QR-Anzeige, Sende-Schein für begonnene Uploads.
- Gültigen Lagevortrag ohne Netz vorhalten.

## Wo Richtung und Seitenformen nicht tragen

1. **Lagebild:** weder Tafel noch Plan. Eine Tafel hätte wieder Kästen, ein Plan kennt keine großen Zahlen. Vorschlag: „Stränge“ als Spielart von Plan.
2. **Eine helle Haupttaste je Seite** gilt nicht für die Form Anzeige. Monitor und externes Lagebild haben bewusst keine.
3. **Zeitlinie mit Schreibzeile überall** gilt nicht für Monitor, Externe und `/eingang`. Dort sehen Unbefugte mit.
4. **Wandbild im Prototyp** zeigt eine verletzte Person mit Adresse und „8 auf 5“. Beides ist mit Datenschutz und Zählweise nicht vereinbar. Es nennt weder Datenstand noch Verbindung.
5. **Der Zeitregler** verspricht mehr, als belegt ist. Für Sichtung, Belegung und Warnstufe habe ich keine lückenlose Geschichte gefunden. Darum nur als spätere Stufe.

## Offen für den Inhaber

1. Darf die freigegebene Zusammenfassung des Lagevortrags auch auf Lagemonitor und Großbild stehen? Sie ist Freitext und kann Namen enthalten. Der Entwurf lässt sie auf beiden weg.
2. Darf, wer den QR-Code rechtzeitig geöffnet hat, danach noch 30 Minuten senden? Das rettet Fotos beim Codewechsel, hält einen Zugang aber länger offen. „Sperren“ müsste ihn sofort beenden.

## Nicht geprüft

- Kein Bild gesehen von: Großbild des Lagebilds, Reihe Sanitätsdienst, leeren, gesperrten und Offline-Zuständen, unterer Hälfte des Lagebilds am Handy, externem Lagebild am Handy und in Stufe „Öffentlich“, Senden und Versandliste, Entwurf am Handy und mit Handschuh, beendeter QR-Anzeige.
- Bei den Diagrammen nur Lagebild und Bilanz im Bild gesehen, die übrigen im Code oder in den Nachbarpaketen.
- Verlust bei zwei Schreibenden: im Code gelesen, nicht ausprobiert. Was der Browser mit fremden Änderungen am offenen Entwurf macht, nicht im Einzelnen verfolgt.
- Maße in den Skizzen sind geschätzt, Kontraste nicht gemessen, nichts am Gerät oder aus vier Metern erprobt.
- Paket 12 lag beim Schreiben nicht vor. Paket 09, 10 und 13 entstanden zeitgleich, abgeglichen sind nur Wetter und Pegel, die Kartengrößen und der Lagemonitor.
- Ob alle Sätze, Karte und sechs Hilfsstellen in den geforderten Schriftgrößen zusammen auf den Monitor passen, muss ein Bild zeigen.

## Gegenprüfung

- Geprüft: 11 Belege am Code, Rundgang 043 und 079, Shots von Monitor und Tablet. Alle stimmen.
- Behoben: endgültige Freigabe mit einem Druck; Marke des Sprachmodells verschwand nach dem Bearbeiten (gegen ADR-0178).
- Behoben: `/eingang` nannte den Einsatz gegenüber jedem mit Code; Großbild zeigte Freitext, der Namen tragen kann.
- Behoben: Warnstufe reichte in die Zukunft; „Hochwasser“ und „beachten“ gibt es im Gefahrenkatalog nicht; SK IV fehlte im Lagebild und nach außen.
- Monitor an Paket 13 angeglichen: links nur Zahlenereignisse, Einheiten erst mit Server.
- Ohne die Trennung von belegt und wartend bleibt die wichtigste Verbesserung ein Ersatzsatz. Sie gehört an den Anfang.
- Modern: Lagebild und Berichte ja. Das externe Lagebild ist gut geordnet, in der Form aber schlicht.
