---
titel: Rückmeldung geben
gruppen: [alle]
reihenfolge: 80
quellen: [frontend/src/rueckmeldung/, frontend/src/components/BenutzerMenu.tsx, frontend/src/hilfe/HilfePage.tsx, .github/ISSUE_TEMPLATE/, scripts/rueckmeldung/, SECURITY.md]
---

## Überblick

Fehler, Wünsche und Fragen zu Lifeline Hub gehen als Rückmeldung an die Entwicklung. Der Weg führt
über ein Formular im öffentlichen Repository von Lifeline Hub auf GitHub; jede Person, die mit der
Anwendung arbeitet, kann es nutzen. Ohne GitHub-Konto geht die Rückmeldung per E-Mail an
rueckmeldung@lifeline-hub.de.

## Abläufe

### Rückmeldung über das Formular

1. Aus der Seite, um die es geht, das Benutzermenü öffnen und „Hilfe“ wählen. Am breiten Schirm
   mit Maus öffnet sie aus einem Einsatz in einem neuen Tab, in der Desktop-App in einem eigenen
   Fenster, am Tablet im selben Tab; der Bereich der App reist in beiden Fällen mit.
2. In der Übersicht der Hilfe unter „Fehler gefunden oder eine Idee?“ „Rückmeldung geben“ wählen.
   Das Formular öffnet sich in einem neuen Fenster des Browsers, in der Desktop-App im
   Standardbrowser des Rechners.

   ![Abschnitt „Fehler gefunden oder eine Idee?“ in der Übersicht der Hilfe mit dem Knopf „Rückmeldung geben“, darunter Version und „Lizenzen“](../bilder/rueckmeldung/hilfe-rueckmeldung.png)

3. Bei GitHub anmelden, falls noch nicht geschehen. Ein Konto lässt sich dort kostenlos anlegen.
4. „Art“ wählen: Fehler, Wunsch oder Frage.
5. „Version“, „Oberfläche“ und „Bereich der App“ sind schon ausgefüllt. Sie stimmen, solange die
   Rückmeldung den Bereich betrifft, aus dem die Hilfe geöffnet wurde.
6. Einen Titel eintragen und im ersten Textfeld beschreiben, was passiert ist und was gewünscht
   wäre. Bei einem Fehler helfen „Schritte zum Nachstellen“ und „Erwartet“.
7. Bestätigen, dass Text und Bilder keine Namen von Betroffenen oder Patienten und keine
   Einsatzinhalte enthalten.
8. Das Formular absenden.

Ohne Netz bleibt das Formular leer. Die Beobachtung wird dann mit Version und Uhrzeit notiert und
später gemeldet.

### Rückmeldung per E-Mail

1. Eine E-Mail an rueckmeldung@lifeline-hub.de schreiben.
2. Die Version (im Benutzermenü die Zeile „Version …“ unter dem Namen, ebenso unten in der
   Übersicht der Hilfe), den Bereich der App und die Beobachtung nennen.

### Sicherheitslücke melden

1. Eine Sicherheitslücke **nicht** über das öffentliche Formular melden.
2. Im Repository von Lifeline Hub auf GitHub den Reiter „Security“ öffnen und „Report a
   vulnerability“ wählen. Diese Meldung sieht nur die Entwicklung.
3. Ohne GitHub-Konto per E-Mail an rueckmeldung@lifeline-hub.de, Betreff beginnend mit
   „Sicherheit:“.

## Hintergrund

### Öffentlich lesbar

Rückmeldungen über das Formular sind auf GitHub für jede Person lesbar, auch außerhalb der eigenen
Organisation. Namen von Betroffenen, Patienten oder Einsatzkräften, Lagemeldungen,
Einsatztagebuch-Einträge und Bildschirmfotos mit solchen Inhalten gehören deshalb nicht hinein.
Ein Bildschirmfoto mit Demo-Daten ([Demo-Daten](demo-daten.md)) zeigt dasselbe ohne echte Daten.

### Was die Anwendung mitgibt

„Rückmeldung geben“ füllt nur drei Felder vor: die Version, die Oberfläche (Browser, Desktop-App
mit macOS oder Windows, iOS-App) und den Bereich der App als Muster, etwa `/einsatz/:id/etb`: den Bereich, aus dem die
Hilfe über das Benutzermenü geöffnet wurde, sonst die Hilfe selbst. Kennungen von Einsatz, Personen
oder Einheiten stehen nicht darin, ebenso wenig Name, Benutzername oder die Adresse des Servers;
auch als Herkunft (Referer) gibt der Aufruf die Adresse nicht weiter. Alles Weitere steht nur im
Formular, wenn es dort eingetragen wird.

### Was danach passiert

Eine Rückmeldung aus dem Formular geht automatisch in die Aufgabenliste der Entwicklung und trägt
danach das Label „aufgenommen“. Das Label „nicht-aufgenommen“ heißt, dass die Übernahme nicht
bestätigt ist. Die Entwicklung bekommt das angezeigt und holt die Übernahme von Hand nach; danach
wechselt das Label auf „aufgenommen“. Steht „nicht-aufgenommen“ nach einem Tag noch da, hilft eine
E-Mail mit der Nummer des Issues an rueckmeldung@lifeline-hub.de. Rückfragen und Antworten stehen
als Kommentar im Issue; GitHub benachrichtigt die meldende Person darüber. Das Issue bleibt der Ort
für Ergänzungen: später hinzugefügter Text erreicht die Entwicklung über das Issue, nicht über eine
neue Rückmeldung.

### Gekoppelte Geräte

Auf gekoppelten Geräten fehlt „Rückmeldung geben“, auch in der Hilfe. Eine Beobachtung dort meldet
eine angemeldete Person über die Hilfe auf einem anderen Gerät oder per E-Mail, mit der Oberfläche
„gekoppeltes Gerät“.

### Lizenzen

Die Hinweise zu den Lizenzen eingebetteter Bibliotheken stehen unten in der Übersicht der Hilfe
unter „Lizenzen“, neben der Version.
