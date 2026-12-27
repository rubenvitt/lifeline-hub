---
titel: Vorplanung
gruppen: [fuehrung, administration]
reihenfolge: 290
quellen: [crates/lifeline-fachmodule/src/abloesung/schichtplan/plan_repo.rs, frontend/src/planung/PlanungenPage.tsx, frontend/src/planung/PlanungAnlegenDialog.tsx, frontend/src/planung/PlanungPage.tsx, frontend/src/planung/PlanungKopf.tsx, frontend/src/planung/PlanungPostenListe.tsx, frontend/src/planung/PlanungPostenDialog.tsx, frontend/src/abloesung/schichtplan/HelferListe.tsx, frontend/src/planung/PlanungSchichtplan.tsx, frontend/src/abloesung/schichtplan/SchichtplanEditor.tsx, frontend/src/planung/planungZeilen.ts, frontend/src/planung/planungRegeln.ts, frontend/src/abloesung/schichtplan/SchichtplanRaster.tsx, frontend/src/abloesung/schichtplan/SchichtplanListe.tsx, frontend/src/abloesung/schichtplan/SchichtplanSchleuse.tsx, frontend/src/abloesung/schichtplan/zeilenSchleuse.ts, frontend/src/abloesung/schichtplan/SchichtplanBlockDialog.tsx, frontend/src/abloesung/schichtplan/blockZeit.ts, frontend/src/abloesung/schichtplan/blockMenue.ts, frontend/src/abloesung/schichtplan/SchichtenErzeugenDialog.tsx, frontend/src/components/AppLayout.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/planungen.ts, src/routes/planung.rs, crates/lifeline-fachmodule/src/planung/mod.rs, crates/lifeline-fachmodule/src/planung/repo.rs, crates/lifeline-fachmodule/src/planung/zugriff.rs, crates/lifeline-fachmodule/src/abloesung/schichtplan/pruefung.rs, openspec/specs/vorplanung/spec.md, frontend/src/planung/PlanungDruckPage.tsx, frontend/src/planung/ausPlanung.ts, frontend/src/abloesung/schichtplan/ausgabe/, crates/lifeline-fachmodule/src/abloesung/schichtplan/ausgabe/, frontend/src/planung/PlanungUebernahmeDialog.tsx, frontend/src/planung/PlanungAblauf.tsx, crates/lifeline-fachmodule/src/planung/programm.rs, frontend/src/abloesung/schichtplan/ImportVorschauAnsicht.tsx, crates/lifeline-fachmodule/src/planung/uebernahme.rs, crates/lifeline-fachmodule/src/abloesung/schichtplan/uebernahme/repo.rs, crates/lifeline-fachmodule/src/demo/entfernen.rs, frontend/src/karte/PlanungKartePage.tsx, frontend/src/karte/KartenZeichnen.tsx, frontend/src/karte/KartePage.tsx, src/routes/planung_karte.rs, crates/lifeline-fachmodule/src/planung/karte.rs]
---

## Überblick

Die **Vorplanung** plant einen Dienst, bevor es den Einsatz gibt, etwa einen Sanitätsdienst auf
einem Stadtfest: welche Posten es gibt, wann an jedem Posten Schichten laufen und wer in welcher
Schicht steht. Eine Planung gehört der Organisation, nicht einem Einsatz. Sie steht in keiner
Einsatzliste und auf keinem Lagemonitor und löst keine Benachrichtigung aus.

Planen dürfen der System-Admin und die Führungskräfte der Organisation. Für sie steht
„Planungen“ in der Kopfleiste neben „Verwaltung“.

## Abläufe

### Eine Planung anlegen

1. In der Kopfleiste „Planungen“ öffnen. Die Liste zeigt offene Planungen zuerst, dann nach Beginn,
   mit Zeitraum, Ort und den Zahlen „Soll“, „Ist“, „Offen“ und „Konflikte“.
2. „Planung anlegen“ wählen und „Bezeichnung“, „Einsatzart“, „Ort“ sowie „Beginn“ und „Ende“
   eintragen. Ohne Einsatzart wird es ein Sanitätsdienst. Eine Planung umfasst höchstens 366 Tage,
   und keine zwei Planungen der Organisation tragen dieselbe Bezeichnung.
3. „Anlegen“ übernimmt und öffnet die neue Planung. Umfasst der Zeitraum mehr als 14 Tage, steht
   der Hinweis unter dem Zeitraum, und der erste Druck legt nichts an: der Knopf heißt danach
   „Trotzdem anlegen“ und legt beim zweiten Druck an.

### Den Kopf einer Planung ändern

1. In der Planung oben im Paneel „Planung“ „Bearbeiten“ wählen.
2. Bezeichnung, Einsatzart, Ort, Zeitraum, „Höchstens im Dienst“ und „Mindestens Ruhe“ ändern. Die
   beiden Grenzwerte nehmen eine Dauer wie „10 h“ oder „45 min“; leer gilt die Vorgabe von 12 h im
   Dienst und 8 h Ruhe, im Feld steht sie mit „(Vorgabe)“.
3. „Speichern“ übernimmt. Wird der Zeitraum auf mehr als 14 Tage geändert, steht der Hinweis
   unter dem Zeitraum, und erst „Trotzdem speichern“ übernimmt. Hat jemand anderes die Planung
   inzwischen gespeichert, fragt die Seite, ob die eigene Änderung übernommen oder verworfen
   werden soll.

### Posten anlegen und ordnen

1. Den Reiter „Posten“ öffnen und „Posten anlegen“ wählen.
2. Unter „Herkunft“ wählen, woher der Posten kommt: „Frei“, eine „Einheitenvorlage“, ein
   „Stamm-Fahrzeug“ im Dienst oder „UHS“ mit ihrem Typ. Eine Vorlage oder ein Fahrzeug trägt ihren
   Namen in „Bezeichnung“ ein, solange dort noch nichts steht.
3. Optional „Abschnitt“, „Schichtlänge“ (etwa „4 h“), „Soll“ und „Qualifikationssoll“ eintragen.
   Leer übernimmt der Posten das Soll der Vorlage bzw. die Stärke des Fahrzeugs; das Feld nennt es
   mit „(Vorgabe)“. Die Schichtlänge reicht von 10 Minuten bis 168 Stunden (7 Tage); über
   24 Stunden steht die Dauer am Feld, und die App fragt einmal nach („Trotzdem anlegen“ bzw.
   „Trotzdem speichern“).
4. „Anlegen“ übernimmt. Über das Menü ⋮ einer Zeile lässt sich ein Posten bearbeiten, „Nach
   oben“ und „Nach unten“ verschieben oder löschen. In dieser Reihenfolge stehen die Zeilen im Plan.

   ![Reiter „Posten“ der Planung „Stadtfest Musterstadt“ mit fünf Posten, ihrem Abschnitt, Herkunft, Schichtlänge und Soll; am Posten „Streife 1“ ist das Menü ⋮ mit „Bearbeiten“, „Nach oben“, „Nach unten“ und „Löschen“ offen](../bilder/vorplanung/posten.png)

### Helfer erfassen

1. Den Reiter „Helfer“ öffnen und „Helfer anlegen“ wählen.
2. „Name“ eintragen, optional „Organisation“, „Telefon“ und „Qualifikationen“, und „Anlegen“
   wählen.
3. Helfer stehen danach im Plan in der Leiste „Personen“ unter „Helfer“. „Bearbeiten“ und
   „Löschen“ stehen in ihrer Zeile.

### Schichten planen und Personen einteilen

1. Den Reiter „Plan“ öffnen. Je Posten steht eine Zeile, zuletzt die Pause, die Zeit läuft nach
   rechts. Über den Posten steht ihr Abschnitt als Kopfzeile, etwa „Marktplatz“ oder „Festmeile“;
   folgen mehrere Posten desselben Abschnitts aufeinander, steht er einmal. Hat ein Posten keinen
   Abschnitt, während andere einen haben, steht er unter „Ohne Abschnitt“. Die Pause gehört zu
   keinem Abschnitt; ihre Zeile steht wie eine Kopfzeile. Über der Fläche wählt
   man „Ganze Planung“ oder einen Tag; vorgewählt ist der erste Tag. Bei mehr als drei Tagen
   stehen die Tage in einer Auswahl.
2. Viele Schichten auf einmal: „Schichten erzeugen“, „Posten“, „Beginn“ und „Ende“ wählen. Ohne
   „Länge je Schicht“ teilt die Schichtlänge des Postens den Zeitraum, im Feld steht sie mit
   „(Vorgabe)“; hat der Posten keine, ist die Länge Pflicht.
3. Einzelne Blöcke aufziehen, verschieben, an den Kanten ändern und mit „Strg“ oder „Alt“
   kopieren wie im Schichtplan eines Einsatzes (Kapitel [Ablösung](abloesung.md)). Auch hier
   fragt die App bei einem Block über 24 Stunden einmal nach.
4. Personen einteilen: aus der Leiste „Personen“ einen Namen auf den Block ziehen. Die Leiste
   führt das Stamm-Personal im Dienst unter „Stamm“ und die Helfer der Planung unter „Helfer“.

   ![Reiter „Plan“ mit „Ganze Planung“: je Posten eine Zeile unter ihrem Abschnitt („Marktplatz“, „Festmeile“, „Bühne“, „Ohne Abschnitt“) mit Blöcken, die Zeit, Stand und eingeteilte Personen nennen, zuletzt die Pause als eigene Kopfzeile; rechts die Leiste „Personen“ mit „Stamm“ und „Helfer“](../bilder/vorplanung/plan.png)

5. Einen Block wählen, um im Dialog Posten, Zeit, Personen, Soll, Qualifikationssoll und Notiz zu
   ändern, ihn als nächsten Block zu kopieren oder zu löschen. Schneller geht es über das
   Kontextmenü des Blocks (rechte Maustaste, am Tablet langer Druck): „Bearbeiten“, „Als nächsten
   Block kopieren“ (ohne Dialog) und rot „Block löschen …“ mit Rückfrage. Einen Wechsel aus dem
   Plan gibt es in der Vorplanung nicht.

Auf dem Handy steht statt des Rasters je Posten eine Liste aller Blöcke nach Beginn, mit Tag und
Uhrzeit, unter denselben Kopfzeilen der Abschnitte. Ein Eintrag öffnet den Dialog des Blocks.

### Den Ablauf der Veranstaltung planen

1. Den Reiter „Ablauf“ öffnen. Der Reiter nennt die Zahl der Programmpunkte.
2. „Programmpunkt“ wählen, „Zeitpunkt“ und „Bezeichnung“ eintragen, etwa „Feuerwerk“ um 22:30,
   und „Erfassen“ wählen.
3. Ändern und Löschen gehen wie im Paneel „Ablauf“ der Einsatzdaten (Kapitel
   [Einsatzdaten](einsatzdaten.md)).

Ein Punkt darf vor oder nach dem Zeitraum der Planung liegen, etwa der Aufbau am Vortag. Eine
Planung hat höchstens 50 Programmpunkte.

### Auf der Karte der Planung zeichnen

1. In der Planung oben „Karte“ wählen. Die Karte der Planung öffnet sich mit Grundkarte,
   Ortssuche, Fachebenen und Messen wie die Karte ohne Einsatz (Kapitel
   [Karte ohne Einsatz](karte-ohne-einsatz.md)). Liegt schon etwas darauf, zeigt sie alle
   Zeichnungen im Bild.
2. Für Flächen und Linien „Zeichenwerkzeuge“ wählen: „Absperrbereich“, „Absperrgrenze“,
   „Sperrgebiet“ und „Freie Skizze“, je als Fläche, Linie oder Kreis. Gezeichnet wird wie auf der
   Lagekarte (Kapitel [Lagekarte](lagekarte.md)).

   ![Karte einer Planung mit dem Absperrbereich „Festmeile“, der Absperrgrenze „Zufahrt“ und dem Sperrgebiet „Feuerwerk“ als Kreis; das Menü „Zeichenwerkzeuge“ ist offen mit Absperrbereich, Absperrgrenze, Sperrgebiet und Freie Skizze](../bilder/vorplanung/karte.png)

3. Für taktische Zeichen „Zeichen“ wählen, ein Zeichen aussuchen und auf die Karte setzen.
4. Eine Zone oder ein Zeichen auf der Karte antippen: rechts lassen sich Name, Art, Farbe und
   Notiz ändern, Punkte bearbeiten oder die Zeichnung löschen.

Gespeichert wird sofort, an der Planung. Wer die Karte offen hat, sieht Änderungen anderer ohne
neu zu laden. Eine Planung trägt höchstens 500 Zonen und 500 Zeichen.

### Eine Planung drucken oder als Excel ausgeben

1. Im Reiter „Plan“ oben im Kopf der Seite „Druckansicht“ wählen. Die Druckansicht der Planung
   öffnet sich.
2. Unter „Blätter“ „Je Posten“ für einen Aushang je Posten oder „Je Person“ für einen
   Schichtzettel je Person wählen, unter „Blatt“ einen einzelnen Posten oder eine Person, oder
   alle Blätter lassen.
3. „Drucken / als PDF“ wählen. Jedes Blatt beginnt auf einer neuen Seite; der Druckkopf nennt
   die Planung.
4. Für die Excel-Mappe im Reiter „Plan“ oben „Excel“ wählen. Die Datei heißt etwa
   `schichtplan-stadtfest-2027-06-26.xlsx`, nach der Planung und dem Tag des Abrufs. Die Zeiten
   stehen in der Schreibweise der Organisation; der Pfeil neben „Excel“ bietet „Taktisch“ und
   „Datum und Uhrzeit“.

Die Druckansicht ist ein fester Stand: Änderungen an der Planung holt „Neu laden“. „Zurück zur
Planung“ führt zur Planung zurück.

### Eine Planung in einen Einsatz übernehmen

Eine Planung geht immer in einen neuen Einsatz; einen laufenden Einsatz bietet die Übernahme nicht
an. Gehört der Plan doch in einen Einsatz, der schon läuft, kommt er von dort aus hinein: die
Excel-Mappe der Planung herunterladen und ihr Blatt „Austausch“ in der Ablösung des Einsatzes
einlesen (Kapitel [Ablösung](abloesung.md), „Einen Schichtplan einlesen“). Die Planung bleibt dabei
beschreibbar.

1. In der Planung oben rechts „In Einsatz übernehmen“ wählen.
2. Unter „Neuer Einsatz“ steht, was der Einsatz von der Planung trägt: Bezeichnung, Einsatzart und
   Ort. Wahlweise eine „Einsatz-Vorlage“ wählen. Der Einsatz beginnt mit der Übernahme und wird
   von der Person geleitet, die übernimmt.
3. Die Vorschau zeigt, was entsteht („1 Einheit neu“, „4 Schichten neu“ …), je Posten und Person
   das Ziel mit „Gefunden“, „Unsicher“ oder „Neu“ und darunter Fehler und Hinweise. Über die
   Auswahl einer Zeile lässt sich ein Posten anders anlegen und eine Person einer anderen
   zuordnen; die Vorschau rechnet danach neu.
4. „Übernehmen“ legt den Einsatz an und schreibt alles auf einmal. Bei Fehlern in der Vorschau
   bleibt der Knopf gesperrt und nennt den Grund. Hat jemand die Planung geändert, seit die Vorschau
   steht, wird nichts übernommen: der Dialog meldet „Planung geändert, Vorschau neu geladen“ und
   zeigt die Vorschau des neuen Stands, die man dann übernimmt.
5. Nach der Übernahme führt „Zum Schichtplan des Einsatzes“ in die Ablösung des Einsatzes, Ansicht
   „Schichtplan“.

### Eine Planung kopieren

Für die nächste Veranstaltung gleicher Art oder nach einer Übernahme in den falschen Einsatz.

1. In der Planung oben rechts das Menü ⋮ öffnen und „Als Kopie anlegen“ wählen. Das geht auch bei
   einer übernommenen Planung.
2. Die Bezeichnung steht schon da („Stadtfest (Kopie)“), bei Bedarf ändern.
3. Unter „Erster Tag“ den Tag wählen, an dem die Kopie beginnt. Zeitraum, Blöcke und Ablauf rücken
   um ganze Tage dorthin, die Uhrzeiten bleiben, auch über eine Zeitumstellung hinweg. Bleibt der Tag
   stehen, behält die Kopie alle Zeiten.
4. „Anlegen“ wählen. Die Kopie öffnet sich.

Die Kopie bringt alles mit: Kopf mit Grenzwerten, Posten, Blöcke, Helfer mit ihren Einteilungen,
den Ablauf und die Zeichnungen der Karte. Sie ist nie übernommen, also wieder bearbeitbar und übernehmbar. Die Quelle bleibt
unverändert.

### Eine Planung löschen

1. In der Planung oben rechts das Menü ⋮ öffnen und „Planung löschen“ wählen.
2. Die Rückfrage mit „Planung löschen“ bestätigen. Posten, Blöcke, Helfer, Ablauf und Zeichnungen
   gehen mit.

## Hintergrund

### Ampel und Befunde

Jeder Block nennt seinen Stand wie im Schichtplan eines Einsatzes: „besetzt“, offene Plätze oder
das Wort eines Befunds. In einer Planung gibt es „doppelt verplant“, „Qualifikation fehlt“, „zu
lange im Dienst“ und „nicht verfügbar“; „nicht am Posten“ gibt es nicht, weil noch niemand im
Einsatz ist. Blöcke einer Person, zwischen denen weniger als die Mindestruhe liegt, zählen als ein
Dienst; wird er länger als „Höchstens im Dienst“, steht „zu lange im Dienst“. „Nicht verfügbar“
trägt auch ein Posten, dessen Stamm-Fahrzeug außer Dienst ist oder dessen Einheitenvorlage es
nicht mehr gibt. Die Zahlen im Kopf rechnet der Server: „Soll“ und „Ist“ über alle Blöcke an
Posten, „Offen“ als Summe der offenen Plätze, „Konflikte“ als Zahl der Befunde.

### Posten und ihre Blöcke

Ein neuer Block ohne eigenes Soll übernimmt das Soll und das Qualifikationssoll seines Postens.
Ändert sich später das Soll des Postens, bleibt das der vorhandenen Blöcke. Wer einen Posten
löscht, löscht seine Blöcke mit; die Rückfrage nennt, wie viele es sind. Ein gelöschter Helfer
verschwindet aus allen Blöcken.

### Blätter und Mappe

Aushang, Schichtzettel und Mappe sind dieselben wie beim Schichtplan eines Einsatzes (Kapitel
[Ablösung](abloesung.md)); die Pause steht nur auf dem Schichtzettel und zählt nicht zu den
Stunden. Die Zeiten stehen in der Zone der Organisation, die Übersicht der Mappe nennt Ort und
Zeitraum der Planung. Das Blatt „Austausch“ lässt sich in einen Einsatz einlesen; ein zweites
Einlesen derselben Mappe ändert dort nichts mehr.

### Was die Übernahme anlegt

Jeder Posten wird eine Einheit oder eine UHS im Einsatz, auch einer ohne Block. Ein Posten aus einer
Einheitenvorlage wird eine Einheit nach dieser Vorlage, ein Posten mit Stamm-Fahrzeug eine Einheit
ohne das Fahrzeug: disponiert wird es nicht, die Vorschau nennt es als Hinweis „Stamm-Fahrzeug
nicht disponiert“. Der Abschnitt eines Postens entsteht im Einsatz mit; die Vorschau nennt ihn unter „Neue
Abschnitte“ und markiert die Posten darin mit „neu“. Posten mit demselben Abschnitt, auch in
anderer Groß- und Kleinschreibung, kommen in einen gemeinsamen. Ist das Modul Einsatzabschnitte für die
übernehmende Person nicht freigegeben oder passt der Text auf mehrere Abschnitte, bleibt ein Hinweis
stehen, und die Einheit kommt ohne Abschnitt.
Stamm-Personal kommt als feste Zuordnung in den Plan; wer inzwischen außer Dienst ist, macht die
Übernahme mit einem Fehler unmöglich, bis er aus der Planung genommen ist. Helfer der Planung
werden Helfer im Plan des Einsatzes mit der Herkunft „vorplanung“. Jeder Block nimmt sein Soll
und Qualifikationssoll aus der Planung mit; ein Block ohne Soll bleibt auch im Einsatz ohne. Die
Grenzwerte der Planung gelten im Einsatz, solange er keine eigenen
hat. Die Programmpunkte der Planung kommen in den Ablauf des Einsatzes, auch solche, deren Zeit
schon vorbei ist. Zonen und taktische Zeichen der Karte stehen danach auf der Lagekarte des
Einsatzes, auch wenn die Einsatz-Vorlage die Lagekarte ausblendet; die Vorschau zählt sie
(„2 Zonen neu“, „1 freies Zeichen neu“). Niemand wird alarmiert oder disponiert, und niemand ist damit schon im Einsatz: wer im Plan
steht, kommt wie bei jeder Schicht erst mit dem Wechsel in den Einsatz (Kapitel
[Ablösung](abloesung.md)). Das ETB des Einsatzes vermerkt „Planung „…“ übernommen“ mit der
Zählung.

### Nach der Übernahme

Eine übernommene Planung ist schreibgeschützt: oben steht, wann und in welchen Einsatz sie ging,
mit einem Link dorthin. Kopf, Posten, Helfer, Blöcke, Ablauf und Karte lassen sich nur noch ansehen, und eine
zweite Übernahme gibt es nicht. Die Demo-Planung „Stadtfest Musterstadt“ setzt „Neu importieren“
der Lage Stadtfest zurück (Kapitel [Demo-Daten](demo-daten.md)). „Soll“, „Ist“, „Offen“ und „Konflikte“ bleiben auf dem Stand der
Übernahme, auch in der Liste, die „übernommen in …“ mit der Einsatznummer nennt. Bekommt der
Einsatz später eine andere Nummer, etwa bei einem Führungswechsel, steht dort die neue. Löschen geht
weiter, und die Löschfrist bleibt dieselbe. Wird der Einsatz später endgültig gelöscht, führt der
Link ins Leere, und es bleibt die Nummer, die er zuletzt trug.

Ging die Übernahme in den falschen Einsatz, gibt es keinen Rückweg in der Planung selbst. Dann den
falschen Einsatz abschließen oder löschen, die Planung mit „Als Kopie anlegen“ kopieren und die Kopie
übernehmen (Abschnitt „Eine Planung kopieren“).

### Aufbewahrung

Eine Planung wird 90 Tage nach ihrem Ende gelöscht. Ab 14 Tagen vorher nennt die Liste den Tag:
„wird am … gelöscht“. Wer das Ende verschiebt, verschiebt auch das Löschen.

### Rechte, Live-Stand und ohne Netz

Lesen und schreiben dürfen nur der System-Admin und die Führungskräfte der Organisation; allen
anderen fehlt „Planungen“ in der Kopfleiste, und der Server lehnt ab. Neue Einheiten und UHS
verlangen im neuen Einsatz ihre Module. Sind Ablösung oder Personal dort nicht freigegeben, etwa weil die gewählte
Einsatz-Vorlage oder die Organisation sie ausblendet, lehnt der Server die Übernahme ab. Planungen einer anderen
Organisation gibt es für niemanden. Was jemand an einer Planung ändert, sehen alle, die sie offen
haben, ohne neu zu laden. Blöcke stehen sofort in ihrer Zeile, sofern die Zeile schon zu sehen ist; neue, entfallene und umsortierte
Posten warten dagegen, solange die Maus über dem Schichtplan bewegt wurde und ihn nicht verlassen hat, der Fokus darin liegt, gezogen
wird oder ein Dialog offen ist. Ein Hinweis über dem Raster nennt sie, etwa „1 neuer Posten“, und
„anzeigen“ übernimmt sie; ein entfallener Posten steht bis dahin als leere Zeile mit „(entfallen)“.
Die Vorplanung gehört nicht zu dem, was die App für die Arbeit ohne Netz
vorhält (Kapitel [Ohne Netz](ohne-netz.md)).
