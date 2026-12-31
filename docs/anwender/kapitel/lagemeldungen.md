---
titel: Lagemeldungen
gruppen: [fuehrung]
reihenfolge: 450
quellen: [frontend/src/pages/LagemeldungenPage.tsx, crates/lifeline-fachmodule/src/geocoding/marker.rs, frontend/src/einsatz/useModulZaehler.ts, crates/lifeline-fachmodule/src/einsatz/zaehler.rs, frontend/src/lagemeldungen/zeitachse.ts, frontend/src/anzeige/ZeitraumWahl.tsx, frontend/src/anzeige/zeitfenster.ts, frontend/src/meldungen/LagerelevantModal.tsx, frontend/src/meldungen/MeldungKarte.tsx, frontend/src/meldungen/MeldungFormular.tsx, src/routes/meldung.rs, crates/lifeline-einsatz/src/meldung/repo.rs, frontend/src/api/queryKeys.ts, frontend/src/meldungen/LageAngabenBearbeiten.tsx, frontend/src/pages/lagekarte/Inspector.tsx, src/routes/meldung_korrektur.rs, crates/lifeline-einsatz/src/meldung/korrektur.rs, frontend/src/meldungen/BerichtigtMarke.tsx, crates/lifeline-einsatz/src/benachrichtigung/text.rs, frontend/src/anzeige/EinsatzOrtsfeld.tsx, frontend/src/pages/lagekarte/marker.ts, frontend/src/components/SeitenAnfang.tsx, frontend/src/lebenslinie/meldungen/LageListe.tsx, frontend/src/lebenslinie/meldungen/LageZeile.tsx, frontend/src/lebenslinie/meldungen/LageEingrenzen.tsx, frontend/src/lebenslinie/meldungen/BisHierEingearbeitet.tsx, frontend/src/lebenslinie/meldungen/LageAkte.tsx, frontend/src/lebenslinie/meldungen/LageAkteTeil.tsx, frontend/src/lebenslinie/meldungen/LageAendern.tsx, frontend/src/lebenslinie/meldungen/lageSicht.ts, frontend/src/lebenslinie/meldungen/useLage.ts, frontend/src/lebenslinie/meldungen/ErfassenAkte.tsx]
---

## Überblick

Jede Lagemeldung ist eine Meldung. Eine Meldung der Art „Lagemeldung“ steht ab dem Erfassen in
der Lage, gleich ob sie im Meldungsformular, auf der Seite „Lagemeldungen“ oder an einem
gekoppelten Gerät entsteht, und gleich ob sie eingeht oder nach außen geht. Meldungen anderer
Art, die die Lage betreffen, übernimmt die Führung im Modul „Meldungen“ in die Lage, auf Wunsch mit
eigenem Lage-Text und Ort. Das Modul
„Lagemeldungen“ zeigt beide als Zeitachse; verortete erscheinen zusätzlich als Marker auf der
Lagekarte. Eine Lagemeldung ist kein Lagebericht (Begriffe im Kapitel
[Lageberichte](lageberichte.md)).

## Abläufe

### Eine Lagemeldung erfassen

Für Einsatzverwaltung und Führungspersonal:

1. Im Bereich „Lage“ „Lagemeldungen“ öffnen und im Seitenkopf „Lagemeldung erfassen“ wählen.
   Steht noch keine Lagemeldung da, öffnet ihn auch „Erste Lagemeldung erfassen“. Der Dialog
   „Lagemeldung erfassen“ öffnet sich.
2. „Inhalt / Wortlaut“ und „Absender (Funkrufname/Stelle)“ eingeben. Die Meldungsart ist
   „Lagemeldung“. Ist im ETB ein Standard-Rufname gesetzt, steht er schon als Absender da.

   ![Dialog „Lagemeldung erfassen“ mit Wortlaut und Absender](../bilder/lagemeldungen/lagemeldung-erfassen.png)

3. Ist der Ort bekannt, unter „Weitere Angaben“ bei „Ort (optional)“ eine Adresse suchen, eine
   Koordinate eingeben oder den Punkt auf der Karte wählen. Dort stehen auch Richtung, Priorität
   und Ereigniszeit.
4. „Erfassen“ wählen. Der Dialog schließt, die neue Lagemeldung steht mit der Marke
   „Neu“ oben in der Zeitachse.

Dieselbe Lagemeldung lässt sich auch im Modul „Meldungen“ erfassen, mit der Meldungsart
„Lagemeldung“; „Lagemeldung an übergeordnete Stelle“ belegt dort Art und Richtung „Extern“ vor
(Kapitel [Meldungen](meldungen.md)).

### Eine Meldung in die Lage übernehmen

1. Im Bereich „Kommunikation“ „Meldungen“ öffnen.
2. An der Meldung „In die Lage übernehmen“ wählen. Hat die Meldung mehrere Aktionen, liegt es im
   Menü „Aktionen zu Meldung …“.
3. Den vorbelegten „Lage-Text“ prüfen und bei Bedarf kürzen oder umformulieren.
4. Ist der Ort bekannt, unter „Ort (optional)“ eine Adresse suchen, eine Koordinate eingeben oder
   den Punkt auf der Karte wählen.

   ![Dialog „In die Lage übernehmen“ mit vorbelegtem Lage-Text und leerem Ort](../bilder/lagemeldungen/in-die-lage-uebernehmen.png)

5. „Übernehmen“ wählen. Die App meldet „In die Lage übernommen“; die Meldung trägt danach
   „In der Lage ✓“.

### Lagemeldungen lesen und filtern

1. Im Bereich „Lage“ „Lagemeldungen“ öffnen. Je Tag, der jüngste zuerst, stehen die
   Lagemeldungen mit ihrer Ereigniszeit, Lage-Text und, falls verortet, dem Ort (Adresse oder
   Koordinate). Die Zeile
   nennt vorn „Lage“, bei einer übernommenen Meldung anderer Art deren Art (etwa „Rückmeldung“),
   dazu „Sofort“ oder „Dringend“, „Extern“, die Meldung („Meldung #…“, ab „Gesichtet“ mit ihrem
   Stand), „übernommen …“ und den Absender; kam sie von einem gekoppelten Gerät, steht „· Gerät“
   dahinter. Der Kopf nennt die Zahl der Lagemeldungen.

   ![Zeitachse „Lagemeldungen“ mit zwei Lagemeldungen der Demo und vier übernommenen Meldungen, zwei davon verortet](../bilder/lagemeldungen/lagemeldungen.png)

2. Zum Eingrenzen im Suchfeld nach Meldungstext, Absender oder Nummer suchen oder „Zeitraum“
   öffnen, dieselbe Schnellwahl wie im Einsatztagebuch: „Letzte Stunde“, „Letzte 4 Stunden“,
   „Seit letzter Lagebesprechung“ (nur, wenn eine abgehalten ist) und „Heute“; unter „Eigener
   Zeitraum“ lassen sich „von“ und „bis“ taktisch tippen, „bis“ leer heißt bis jetzt. Der Zeitraum
   gilt für die Ereigniszeit und steht mit festen Uhrzeiten in der Adresse der Seite; ein Link
   übernimmt denselben Zeitraum, Suche, Ort und Herkunft nicht. Unter „Seit letzter
   Lagebesprechung“ steht über der Zeitachse außerdem, was nach der Besprechung übernommen wurde,
   aber davor geschah („+1 Nachtrag vor 1330 übernommen“); „anzeigen“ erweitert den Zeitraum um
   diese Lagemeldungen.
3. Im Feld „Ort“ nach „Mit Koordinaten“ oder „Ohne Koordinaten“ filtern, im Feld „Herkunft“
   nach „Gerät“ (von einem gekoppelten Gerät erfasst) oder „Übernommen“ (Meldungen anderer Art,
   die in die Lage übernommen wurden). Der Kopf nennt dann „… von … Lagemeldungen“.
4. Um zur Meldung zu springen, „Meldung #…“ in der Zeile wählen. Um die Stelle auf der Lagekarte
   zu sehen, „Auf Karte“ neben dem Ort wählen; die Karte zeigt sie mit einer Nadel.

### Lagemeldungen als gesehen markieren

Für Einsatzverwaltung und Führungspersonal:

1. Im Bereich „Lage“ „Lagemeldungen“ öffnen. Noch nicht zur Kenntnis genommene Lagemeldungen
   tragen die Marke „Neu“.
2. An einer Zeile „Als gesehen markieren“ wählen. Die Marke verschwindet, die Zeile nennt danach
   „gesehen“ mit Uhrzeit und Namen.
3. Um alle angezeigten auf einmal abzuhaken, über der Zeitachse „Alle als gesehen markieren“
   wählen. Ist ein Filter gesetzt, gilt das nur für die angezeigten.

### Lage-Text und Ort einer Lagemeldung ändern

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Meldungen im Einsatz freigegeben ist:

1. In der Zeile der Lagemeldung „Bearbeiten“ wählen. Auf der Lagekarte heißt der Knopf in der
   Ansicht „Auswahl“ „Lage-Angaben bearbeiten“.
2. Den „Lage-Text“ ändern. Leer gilt wieder der Wortlaut der Meldung.
3. Unter „Ort“ eine Adresse oder Koordinate setzen, ändern oder leeren.
4. „Speichern“ wählen. Die App meldet „Lage-Angaben zu Meldung #… gespeichert“.

Mit Koordinate steht die Lagemeldung danach auf der Lagekarte, ohne nicht mehr.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Einarbeiten geht mit Schreibrecht in den
Lagemeldungen, Text und Ort ändern mit Schreibrecht in den Meldungen:

1. Unter „Lage“ „Lagemeldungen“ öffnen oder in den Meldungen „Lage“ wählen. Unter „Noch einarbeiten“
   steht, was noch niemand in die Lage eingearbeitet hat, das Älteste zuerst; unter „In der Lage“ der
   Rest, das Neueste zuerst. Jede Zeile zeigt Uhrzeit, Ort und den Text für die Lage; ohne Ort steht vorn,
   wer gemeldet hat.
2. Eine Lagemeldung wählen, in die Lage übernehmen und „Eingearbeitet, nächste“ wählen: Es gilt für alle,
   und die nächste steht da. Bei der letzten heißt es „Eingearbeitet“, danach steht wieder die Liste da.
3. Sind alle gezeigten eingearbeitet, unter der Gruppe „Bis hier eingearbeitet“ wählen und noch einmal
   bestätigen. Eingetragen wird nur, was beim Fragen dastand. Es lässt sich nicht zurücknehmen.
4. Zum Eingrenzen „Zeit, Ort, Quelle“ aufklappen und wählen, etwa „Seit letzter Lagebesprechung“ oder
   „Mit Punkt auf der Karte“. Unter „Von, bis“ zwei Zeiten tippen, etwa „1330“, und „Übernehmen“ wählen.
   Mit der Wahl klappt die Fläche zu, und über der Liste steht, wie viele von allen zu sehen sind;
   „aufheben“ zeigt wieder alle.
5. Fehlt unter „Seit letzter Lagebesprechung“ etwas, das davor geschah und erst danach in die Lage kam,
   steht das über der Liste; „Nachtrag zeigen“ nimmt es dazu.
6. „Text und Ort ändern“ aufklappen, ändern und „Ändern“ wählen. Hat jemand anderes dieselbe Angabe
   inzwischen geändert, nennt die Seite sie und ersetzt sie erst mit „Trotzdem ändern“.

„Lagemeldung erfassen“, am Handy unten, öffnet das bekannte Formular neben der Liste oder an deren Stelle.
Nach „Erfassen“ steht wieder die Liste da, mit der neuen unter „Noch einarbeiten“. Es braucht Schreibrecht
in den Meldungen. Ohne Netz steht sie bis zum Senden über der Liste unter „Nicht gesendet“, gleich welcher
Filter gilt.

„Gelesen“ und „Eingearbeitet“ sind zweierlei: Das eine gilt für die Meldung, das andere für die Lage. Wer
nur die Lagemeldungen lesen darf, sieht hier Text und Ort für die Lage, nicht den Wortlaut der Meldung.

## Hintergrund

### Lagemeldung und Meldung

- Eine Lagemeldung ist eine Meldung mit der Meldungsart „Lagemeldung“; sie steht nur einmal in
  der App. Im Modul „Meldungen“ wird sie wie jede Meldung gesichtet und bearbeitet;
  ihr Stand steht in der Zeile der Lagemeldungen an „Meldung #…“.
- „Neu“ in den Lagemeldungen heißt: noch niemand hat sie in der Lage zur Kenntnis genommen. Das ist
  unabhängig davon, ob die Meldung schon gesichtet oder bearbeitet ist.
- Eine Lagemeldung trägt im Einsatztagebuch den Typ „Lage“, sofern automatische Einträge an sind.
- Verortet wird beim Erfassen nur eine Lagemeldung; eine andere Meldung bekommt ihren Ort beim
  Übernehmen.

### Was die Übernahme bewirkt

- Eine Meldung wird genau einmal übernommen; danach fehlt „In die Lage übernehmen“ in ihrem Menü.
  Eine Lagemeldung steht schon in der Lage, ihr fehlt der Punkt von Anfang an.
- Ohne eigenen Lage-Text gilt der Inhalt der Meldung.
- Wird der Eintrag der Meldung im Einsatztagebuch berichtigt, trägt die Zeile die Marke
  „berichtigt“ und „→ ETB Nr. …“ als Sprung zur jüngsten Berichtigung. Der Text der Zeile bleibt
  der Lage-Text oder der Wortlaut; soll die Lage die Berichtigung wiedergeben, wird der Lage-Text
  angepasst (Ablauf „Lage-Text und Ort einer Lagemeldung ändern“).
- Ohne Koordinate steht die Lagemeldung nur in der Zeitachse, mit Koordinate auch auf der
  Lagekarte in der Ebene „Lagemeldungen“ (Kapitel [Lagekarte, Zeichnen und Messen](lagekarte.md)).
  Lage-Text und Ort lassen sich danach ändern (Ablauf oben). Ein Ort ohne Koordinate, etwa eine
  Adresse ohne Treffer, steht nur in der Zeitachse.
- Auf der Karte steht eine Lagemeldung als farbiger Kreis, nicht als taktisches Zeichen: DV 102
  kennt kein Zeichen für eine Meldung. Ergibt sich aus ihr ein Schaden oder eine Gefahr, bekommt
  dieser sein eigenes Zeichen.
- Eine übernommene Meldung anderer Art lässt sich an ihrer Karte wieder „Aus der Lage nehmen“
  (Kapitel [Meldungen](meldungen.md)); Lage-Text und Ort gehen dabei verloren. Eine Lagemeldung
  bleibt in der Lage, auch wenn ihre Art geändert wird.
- Die Meldung selbst bleibt im Modul „Meldungen“ und wird dort weiter bearbeitet.
- Die erste Übernahme steht im Einsatztagebuch als „Meldung #… in die Lage übernommen“.
- Der Hinweis „In die Lage übernommen“ (Kapitel [Meldungen](meldungen.md)) führt mit „Öffnen“
  zur Zeile der Meldung; sie ist hervorgehoben. Verbirgt ein Filter die Zeile, werden dabei alle
  Filter der Liste zurückgesetzt.

### Ereigniszeit und Übernahme

- Die Zeitachse ordnet nach der Ereigniszeit der Meldung, also wann es geschah, nicht wann die
  Meldung in die Lage übernommen wurde. Eine um 13:14 eingegangene und erst um 15:05 übernommene
  Meldung steht unter 13:14, unterhalb einer um 14:41 eingegangenen.
- Wann die Meldung übernommen wurde, steht in der Zeile als „übernommen …“; an einem anderen Tag als
  die Ereigniszeit mit Datum.
- Steht an einer Lagemeldung nur die Koordinate und liegt eine verortete Lagemeldung in der Nähe,
  nennt der Ortsbezug unter der Koordinate sie mit
  der Nummer ihrer Meldung, etwa „496 m NO von Lagemeldung #3“.

### Neu und gesehen

- „Gesehen“ heißt: Wer die Lage führt, hat die Meldung zur Kenntnis genommen und in die Lage
  eingearbeitet; es ist keine Lesebestätigung je Person.
- „Neu“ gilt für alle gleich: Sobald eine Person eine Lagemeldung als gesehen markiert, ist sie
  für alle gesehen. Es zählt die erste Markierung; eine zweite ändert Zeit und Namen nicht.
- Die Zahl der neuen Lagemeldungen steht im Modulmenü am Modul „Lagemeldungen“ („2 neue
  Lagemeldungen“). Steht keine neue an, zeigt das Modulmenü keine Zahl.
- „Alle als gesehen markieren“ erfasst nur die Lagemeldungen, die beim Wählen angezeigt waren.
  Eine, die in diesem Moment eingeht, bleibt neu.
- Wird eine schon gesehene Meldung mit geändertem Lage-Text erneut übernommen oder ihr Lage-Text
  geändert, ist die Lagemeldung wieder neu. Ein geänderter Ort lässt sie gesehen.
- Lagemeldungen, die vor dieser Funktion übernommen wurden, gelten als gesehen, ohne Namen. Ebenso
  Meldungen der Art „Lagemeldung“, die vor der Zusammenführung erfasst und nie übernommen wurden.

### Leere Ansicht

Steht noch keine Lagemeldung da, steht „Noch keine Lagemeldungen“ mit dem Weg „Erste
Lagemeldung erfassen“. Ohne Schreibrecht in den Meldungen steht er gesperrt, der Grund darunter;
ohne Freigabe des Moduls Meldungen steht nur der Titel.
Passt nichts zum Filter, steht „Keine Lagemeldung passt zum Filter“ mit „Filter zurücksetzen“.

### Rechte und ohne Netz

Die Rechte folgen zwei Aufgaben: Erfassen, Übernehmen und Bearbeiten schreiben eine Meldung und
gehören zum Modul „Meldungen“; „Als gesehen markieren“ gehört zur Lage und damit zum Modul
„Lagemeldungen“.
Erfassen und übernehmen dürfen alle, die im Modul „Meldungen“ schreiben dürfen:
Einsatzverwaltung und Führungspersonal eines laufenden Einsatzes (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)). Fehlt das Recht, steht im Seitenkopf „Nur Ansicht“
mit dem Grund, etwa „Modul Meldungen gesperrt“. Ohne Netz merkt die App eine erfasste Lagemeldung
vor und sendet sie, sobald die Verbindung zurück ist.
Als gesehen markieren dürfen alle, die im Modul „Lagemeldungen“ schreiben dürfen; wer nur liest,
sieht die Marke „Neu“, aber keinen Knopf. Die Lagemeldungen hält die App für die Arbeit ohne Netz
vor (Kapitel [Arbeiten ohne Netz](ohne-netz.md)); als gesehen markieren geht nur mit Verbindung,
ohne Netz sind die Knöpfe gesperrt.
