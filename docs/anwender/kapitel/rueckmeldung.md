---
titel: Rückmeldung geben
gruppen: [alle]
reihenfolge: 80
quellen: [frontend/src/rueckmeldung/, frontend/src/hilfe/HilfePage.tsx, frontend/src/components/KopierbarerText.tsx]
---

## Überblick

Fehler, Wünsche und Fragen zu Lifeline Hub gehen als Rückmeldung per E-Mail an die Entwicklung, an
rueckmeldung@lifeline-hub.de. Ein Konto bei einem fremden Dienst braucht es dafür nicht. Die
Übersicht der Hilfe bietet die E-Mail an, mit Version, Oberfläche und Bereich der App schon im
Text.

## Abläufe

### Rückmeldung per E-Mail

1. Aus der Seite, um die es geht, das Benutzermenü öffnen und „Hilfe“ wählen. Am breiten Schirm
   mit Maus öffnet sie aus einem Einsatz in einem neuen Tab, in der Desktop-App in einem eigenen
   Fenster, am Tablet im selben Tab; der Bereich der App reist in beiden Fällen mit.
2. In der Übersicht der Hilfe unter „Fehler gefunden oder eine Idee?“ „E-Mail schreiben“ wählen.
   Das Mailprogramm des Rechners öffnet eine neue E-Mail an rueckmeldung@lifeline-hub.de mit dem
   Betreff „Rückmeldung“ und den Angaben im Text.

   ![Abschnitt „Fehler gefunden oder eine Idee?“ in der Übersicht der Hilfe mit der Adresse, dem Knopf „E-Mail schreiben“ und den Angaben Version, Oberfläche und Bereich der App, darunter Version und „Lizenzen“](../bilder/rueckmeldung/hilfe-rueckmeldung.png)

3. Unter den Angaben beschreiben, was passiert ist und was gewünscht wäre. Bei einem Fehler helfen
   die Schritte zum Nachstellen und was stattdessen erwartet war.
4. Die E-Mail absenden.

Öffnet sich kein Mailprogramm, etwa an einem Rechner, an dem E-Mails nur im Browser gelesen
werden: Neben der Adresse und neben den Angaben steht je ein Knopf zum Kopieren. Beides in eine
neue E-Mail im gewohnten Postfach einfügen und wie oben weiter.

Ohne Netz die Beobachtung mit Version und Uhrzeit notieren und später senden.

### Sicherheitslücke melden

1. Eine E-Mail an rueckmeldung@lifeline-hub.de schreiben, Betreff beginnend mit „Sicherheit:“.
2. Version, betroffene Oberfläche und die Schritte zum Nachstellen nennen. Keine echten Einsatz-
   oder Personendaten mitschicken.

## Hintergrund

### Was in eine Rückmeldung gehört

Eine Rückmeldung per E-Mail ist nicht öffentlich; sie geht an die Entwicklung und kann dort
weitergegeben werden. Namen von Betroffenen, Patienten oder Einsatzkräften, Lagemeldungen,
Einsatztagebuch-Einträge und Bildschirmfotos mit solchen Inhalten gehören trotzdem nicht hinein.
Ein Bildschirmfoto mit Demo-Daten ([Demo-Daten](demo-daten.md)) zeigt dasselbe ohne echte Daten.

### Was die Anwendung mitgibt

Die Angaben unter der Adresse und im Text der E-Mail sind drei Zeilen: die Version, die Oberfläche
(Browser, Desktop-App mit macOS oder Windows, iOS-App, Android-App; am gekoppelten Gerät mit
„Gekoppeltes Gerät“ davor) und der Bereich der App als Muster, etwa `/einsatz/:id/etb`: der
Bereich, aus dem die Hilfe über das Benutzermenü geöffnet wurde, sonst die Hilfe selbst. Kennungen
von Einsatz, Personen oder Einheiten stehen nicht darin, ebenso wenig Name, Benutzername oder die
Adresse des Servers. Alles Weitere steht nur in der E-Mail, wenn es dort eingetragen wird.

### Was danach passiert

Die Entwicklung übernimmt jede Rückmeldung von Hand in ihre Aufgabenliste. Rückfragen und
Antworten kommen per E-Mail an die Absenderadresse. Ergänzungen gehen als Antwort auf dieselbe
E-Mail, nicht als neue Rückmeldung.

### Gekoppelte Geräte

Auch auf gekoppelten Geräten steht „E-Mail schreiben“ in der Übersicht der Hilfe. Hat das Gerät
kein Mailprogramm, die Adresse und die Angaben abschreiben und von einem anderen Gerät aus senden.

### Lizenzen

Die Hinweise zu den Lizenzen eingebetteter Bibliotheken stehen unten in der Übersicht der Hilfe
unter „Lizenzen“, neben der Version.
