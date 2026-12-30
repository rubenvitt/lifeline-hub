---
titel: Übungsregie
gruppen: [fuehrung]
reihenfolge: 180
quellen: [frontend/src/pages/einsatzdaten/UebungPaneel.tsx, frontend/src/pages/einsatzdaten/UebungDrehbuch.tsx, frontend/src/pages/einsatzdaten/regie/RegiePage.tsx, frontend/src/pages/einsatzdaten/regie/RegieEinlagen.tsx, frontend/src/pages/einsatzdaten/regie/RegieplanDruckPage.tsx, frontend/src/pages/einsatzdaten/regie/AuswertungPage.tsx, frontend/src/pages/einsatzdaten/regie/AuswertungDruckPage.tsx, frontend/src/stammdaten/DrehbuecherTab.tsx, frontend/src/stammdaten/DrehbuchEditorPage.tsx, frontend/src/stammdaten/drehbuch/DrehbuchEinlageDialog.tsx, frontend/src/einsatz/GespieltMarke.tsx, src/routes/uebung.rs, src/routes/uebung_drehbuch.rs, crates/lifeline-einsatz/src/uebung/mod.rs, crates/lifeline-einsatz/src/uebung/uhr.rs, crates/lifeline-einsatz/src/uebung/einlage.rs, crates/lifeline-einsatz/src/uebung/besetzung.rs, crates/lifeline-einsatz/src/uebung/drehbuch/, crates/lifeline-einsatz/src/uebung/auswertung/regeln.rs, crates/lifeline-einsatz/src/uebung/spieler/mod.rs, crates/lifeline-einsatz/src/uebung/spieler/uhs.rs, crates/lifeline-einsatz/src/uebung/spieler/einheit.rs, crates/lifeline-einsatz/src/uebung/spieler/leitstelle.rs, crates/lifeline-einsatz/src/uebung/spieler/rueckfrage.rs, crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs, crates/lifeline-fachmodule/src/uebung/takt.rs, crates/lifeline-fachmodule/src/uebung/sprachmodell.rs]
---

## Überblick

Der Trainingsmodus übt die Arbeit der Einsatzleitung an einem Einsatz mit der Einsatzart „Übung“.
Ein Drehbuch legt fest, was zu welcher Übungszeit hereinkommt; die Seite „Regie“ startet die
Übung, spielt die Einlagen ein und zeigt die Stellen des Drehbuchs. Rollen wie eine UHS, eine
Einheit oder die Leitstelle spielt die App selbst, solange keine Menschen sie besetzen. Die
Auswertung zeigt je Einlage, wie schnell sie erfasst, gesichtet und erledigt war, ohne Noten je
Person.

Die Regie führt, wer im Einsatz das Recht „Übung leiten“ hat (mitgeliefert: die
Einsatzverwaltung). Drehbücher schreiben System-Admins und Führungskräfte der Organisation. Alle
anderen im Einsatz sehen nur, dass geübt wird, und die Übungszeit (siehe
[Oberfläche im Einsatz](einsatz-oberflaeche.md), „Übung oder Realeinsatz“).

## Abläufe

### Ein Drehbuch schreiben

Ein Drehbuch legt fest, was in einer Übung zu welcher Übungszeit hereinkommt: Einlagen mit Weg,
Absender, Empfänger und Wortlaut.

1. Unter „Stammdaten“ „Drehbücher“ öffnen und „Neues Drehbuch“ wählen.
2. Unter „Titel“ den Titel eintragen, nach Bedarf „Startwert“ und „Beschreibung“.
3. Unter „Besetzung“ mit „Rolle hinzufügen“ die Rollen anlegen, etwa „UHS Festplatz“ oder
   „Streife 1“, je mit „Stellenart“ (UHS, Einheit oder Leitstelle). Unter „Vorschlag“ steht nach
   Bedarf der Name der Stelle, die beim Vorbereiten vorgewählt wird.

   ![Drehbuch „Starkregen Musterstadt – Abend der Pegelspitze“ im Editor mit Kopf, vier Rollen unter „Besetzung“ und 13 Einlagen](../bilder/uebungsregie/drehbuch.png)

4. Unter „Einlagen“ mit „Einlage hinzufügen“ den Dialog öffnen: „Zeit (T+)“ als `mm:ss` oder
   `h:mm:ss`, „Weg“, „Absender“ (eine Rolle oder „Freier Absender“ mit Namen), „Empfänger“,
   „Wortlaut“, unter „Erwartet“ die erwarteten Reaktionen und nach Bedarf die „Regie-Notiz“.
   „Übernehmen“ wählen.
5. „Speichern“ wählen.

Zum Ändern in der Liste den Titel wählen. Benennt man eine Rolle um, ziehen die Einlagen mit ihr
als Absender mit.

Ein Drehbuch geht als Datei an eine andere Organisation: in der Liste „Auslesen“ wählen, dort
„Einlesen“ und die Datei wählen. Gibt es den Titel schon, fragt die App unter „Titel schon
vergeben“ nach einem neuen. Die Übungslagen der [Demo-Daten](demo-daten.md) bringen je ein
Beispiel-Drehbuch mit.

### Eine Übung vorbereiten

In einem laufenden Einsatz mit der Einsatzart „Übung“ öffnet sich die Seite „Regie“ im Paneel
„Übung“ der [Einsatzdaten](einsatzdaten.md) mit „Regie öffnen“ oder im Band „ÜBUNG“ mit „Regie“.

1. Unter „Drehbuch“ nach Bedarf ein Drehbuch wählen. Daneben stehen die Zahl der Einlagen und die
   Dauer.
2. Jeder Rolle eine UHS oder Einheit des Einsatzes zuordnen; die Leitstelle spielt die Regie.
   Gleicht der Name einer Stelle dem Vorschlag oder der Rolle, ist sie vorgewählt.

   ![Paneel „Übung“ mit gewähltem Drehbuch und den vorgewählten Stellen für Sanitätszug, Rettungsstaffel und Betreuungsgruppe](../bilder/uebungsregie/vorbereiten.png)

3. „Übung vorbereiten“ wählen (mit gewähltem Drehbuch geht auch „Ohne Drehbuch vorbereiten“).
   Unter „Stellen“ stehen danach die Rollen mit ihren Stellen; solange die Übung vorbereitet ist,
   ändert „Zuordnung ändern“ sie.

### Die Übung starten, anhalten und beenden

1. „Starten“ wählen. Die Übungszeit läuft ab T+0:00; das Band „ÜBUNG“ zeigt sie allen im Einsatz.
2. „Anhalten“ hält die Übungszeit an, „Fortsetzen“ lässt sie weiterlaufen.

   ![Paneel „Übungsuhr“ bei T+12:00, angehalten, mit „Fortsetzen“, „Zur nächsten Einlage · T+15:00“, „Springen …“, „Beenden…“ und dem Schalter „Selbstlauf“](../bilder/uebungsregie/uebungsuhr.png)

3. „Zur nächsten Einlage · T+…“ springt auf die Zeit der nächsten offenen Einlage. Für eine andere
   Zeit „Springen …“ wählen, unter „Springen auf“ Stunden und Minuten eintragen und „Springen“
   wählen. Zurück geht es nicht.
4. „Beenden…“ wählen und die Rückfrage „Übung beenden?“ mit „Beenden“ beantworten.

Danach lässt sich eine neue Übung vorbereiten.

### Einlagen einspielen

Unter „Einlagen“ stehen die Einlagen des Drehbuchs in drei Gruppen: „Fällig“ (ihre Zeit ist
erreicht), „Kommend“ und „Gelaufen“. Jede Einlage hat eine Ausgabe:

- **Sprechzettel:** Die Regie liest den Wortlaut über den Weg der Einlage vor (Funk, Telefon,
  Melder) und wählt danach „Vorgelesen“. Vorgabe für alle Wege außer „digital“.
- **Digital:** Zur Zeit der Einlage legt die App eine Meldung an, Absender ist die zugeordnete
  Stelle (sonst die Rolle oder der Name), Empfänger der Empfänger der Einlage oder
  „Einsatzleitung“, Erfasser „Übungsregie · gespielt“. „Jetzt einspielen“ legt sie sofort an.

So geht es:

1. Unter „Ausgabe“ an der Einlage „Sprechzettel“ oder „Digital“ wählen, solange sie offen ist.
2. Eine fällige Einlage mit Sprechzettel vorlesen und „Vorgelesen“ wählen.

   ![Paneel „Einlagen“ mit einer fälligen Einlage samt Wortlaut und Erwartung, drei kommenden und zwei gelaufenen Einlagen, eine vorgelesen, eine digital eingespielt](../bilder/uebungsregie/einlagen.png)

3. „Überspringen“ lässt eine Einlage aus; unter „Gelaufen“ holt „Wieder aufnehmen“ sie zurück.
   Eine eingespielte Einlage bleibt eingespielt.
4. „Selbstlauf“ einschalten, wenn niemand die Regie führt: dann geht jede Einlage zur Zeit
   digital ein.

Bei einer digital eingespielten Einlage steht unter „Gelaufen“ ein Link auf ihre Meldung. Hält die
Übungsuhr an, geht nichts ein; nach „Fortsetzen“ oder einem Sprung kommen alle fälligen digitalen
Einlagen in der Reihenfolge des Drehbuchs.

### Den Regieplan drucken

1. Auf der Seite „Regie“ im Seitenkopf „Regieplan – Druckansicht“ wählen (am Handy unter
   „Weitere“).
2. „Drucken / als PDF“ wählen. Der Regieplan listet alle Einlagen mit Kästchen zum Abhaken,
   Übungszeit, Weg, Absender und Empfänger, Wortlaut, erwarteter Reaktion, Regie-Notiz und
   Ausgabe; der Kopf trägt „ÜBUNG“.

   ![Druckansicht „Regieplan“ mit Kopf „ÜBUNG“, Umfang 13 Einlagen und der Tabelle der Einlagen mit Kästchen, Wortlaut, Erwartung und Ausgabe](../bilder/uebungsregie/regieplan.png)

### Eine Stelle spielen lassen oder besetzen

Jede Rolle eines Drehbuchs spielt von Haus aus die App: Sie handelt dort wie ein gekoppeltes
Gerät dieser Stelle, mit genau dessen Rechten. Was eine gespielte Stelle erfasst (Meldungen,
ETB-Einträge, Personen), trägt die Marke „GESPIELT“ mit der Rolle, etwa „GESPIELT · UHS 1“.

1. Auf der Seite „Regie“ steht unter „Stellen“ bei jeder Rolle die Wahl „gespielt“ oder
   „besetzt“, solange die Übung nicht beendet ist. Darunter steht, was die Stelle gerade tut.

   ![Paneel „Stellen“ mit drei gespielten Einheiten samt Stand und nächster Rückmeldung und der gespielten Leitstelle mit „1 angefordert · 1 zugesagt“](../bilder/uebungsregie/stellen.png)

2. „besetzt“ wählen, wenn Menschen an der Stelle arbeiten. Die App handelt dort nicht mehr; das
   ETB hält „Übung: UHS 1 wird ab jetzt besetzt.“ fest.
3. „gespielt“ wählen, um die Stelle wieder an die App zu geben. Sie macht bei der aktuellen
   Übungszeit weiter, ohne die besetzte Zeit nachzuholen.

Koppelt jemand an einer gespielten UHS ein UHS-Tablet oder einen UHS-Laptop (an einer gespielten
Einheit ein Gerät der Einheit), übernimmt das Gerät die Stelle: Die App schaltet sie auf
„besetzt“, das ETB hält etwa „Übung: UHS 1 wird ab jetzt besetzt (Gerät „Tablet 1“ gekoppelt).“
fest. Wer danach wieder „gespielt“ wählt, gibt die Stelle zurück; das schon gekoppelte Gerät
übernimmt dann nicht noch einmal, erst eine neue Kopplung.

### Eine gespielte Stelle fragen

Eine gespielte Stelle beantwortet Rückfragen der Übenden aus dem, was sie gerade weiß. Die
Antwort ändert nie, was die Stelle tut.

1. Eine Meldung erfassen, unter „Empfänger / Adressat“ die Rolle oder den Namen der Stelle
   (etwa „UHS 1“, „UHS Festplatz“ oder „Leitstelle“), unter „Meldungsart“ „Anfrage“ wählen oder
   die Frage mit „?“ schließen, etwa „Wie viele Behandlungsplätze sind frei?“.
2. Nach 30 bis 90 Sekunden Übungszeit antwortet die Stelle mit einer eigenen Meldung an den
   Absender, auf demselben Meldeweg und mit der Marke „GESPIELT“, etwa „UHS Festplatz: Zu Ihrer
   Anfrage Nr. 12: 2 von 8 Behandlungsplätzen frei, 6 belegt.“

   ![Meldungskarte mit der Marke „GESPIELT · SANITÄTSZUG“ und der Antwort „Sanitätszug Musterstadt: Zu Ihrer Anfrage Nr. 15: Stärke 1/0/1/2.“](../bilder/uebungsregie/rueckfrage.png)

Nennt die Frage ein Thema (Patienten, Plätze, Transport, Material, Status, Auftrag, Stärke,
Nachforderungen), antwortet die Stelle nur dazu, sonst mit ihrer ganzen Lage. Eine besetzte Stelle
antwortet nicht. Was die Stelle gerade weiß, steht auf der Seite „Regie“ unter „Stellen“ bei der
Rolle unter „Faktenblatt“; so kann die Regie auch am echten Funk antworten.

### Den Wortlaut vom Sprachmodell formulieren lassen

Hat die Organisation eine Anbindung „Sprachmodell“ (Kapitel [Anbindungen](anbindungen.md)),
formuliert das Modell Meldungen und Antworten der gespielten Stellen, damit sie nicht immer
gleich klingen. Was eine Stelle tut und welche Zahlen sie meldet, bestimmt weiter die App.

1. Auf der Seite „Regie“ steht über den Stellen der Schalter „Sprachmodell formuliert“. Er ist
   eingeschaltet, solange niemand ihn ausschaltet.
2. Ausschalten, wenn die Stellen nur ihre festen Textbausteine nutzen sollen.

Bei jeder Rolle steht unter „Wortlaut“, wie oft das Sprachmodell formuliert hat und wie oft der
Textbaustein galt, etwa „12 × Sprachmodell · 3 × Textbaustein“.

### Die Übung auswerten

Die Seite „Auswertung“ zeigt, wie die Übenden auf jede Einlage reagiert haben, schon während der
Übung (Stand jetzt), nach dem Ende und nach dem Abschluss des Einsatzes. Sie nennt nur Nummern,
Stellen und Zeiten, nie wer etwas getan hat.

1. Auf der Seite „Regie“ im Seitenkopf „Auswertung“ wählen (am Handy unter „Weitere“), nach dem
   Ende einer Übung auch im Paneel „Übung“. Hatte der Einsatz mehrere Übungen, wählt „Übung“
   oben die gewünschte.
2. „Zusammenfassung“ zählt Einlagen, Ereignisse gespielter Stellen, erfüllte und offen gebliebene
   Erwartungen und nennt den Median und die längsten Zeiten bis „gesichtet“ und „erledigt“.
3. „Einlagen“ zeigt je Einlage Eingang, „Erfasst“, „Gesichtet“, „Bearb.“ und „Erledigt“ in
   Übungszeit, darunter die erwarteten Reaktionen mit Nachweis, etwa „ETB erfüllt · ETB 34“.
   Offenes steht in Blau.

   ![Auswertung mit Zusammenfassung und zwei gelaufenen Einlagen; bei der vorgelesenen steht unter „Erfasst“ ein ETB-Eintrag als Vorschlag und „ETB erfüllt“](../bilder/uebungsregie/auswertung.png)

4. Bei einem Sprechzettel schlägt die App unter „Erfasst“ die erste passende Meldung oder den
   ersten ETB-Eintrag der Übenden vor. Stimmt der Vorschlag nicht, dort eine andere Meldung oder
   „nicht erfasst“ wählen.
5. Eine erwartete Reaktion wählen, um sie von Hand auf „Erfüllt“ oder „Offen“ zu setzen, mit
   Notiz; „Regel“ gibt sie an die App zurück. Die Marke zeigt dann „von der Regie“.
6. „Druckansicht“ im Seitenkopf druckt Zusammenfassung, Einlagen und Ereignisse für die
   Nachbesprechung; der Kopf trägt „ÜBUNG“.

Nach dem Abschluss des Einsatzes und am Spiegel ist die Auswertung nur lesbar.

## Hintergrund

### Wer was darf

- **Regie und Auswertung** sieht nur, wer im Einsatz das Recht „Übung leiten“ hat (Gruppe
  „Übung“ in den [Einsatzrollen](einsatzrollen.md)); nur wer es hat, sieht „Regie öffnen“ und die
  Einlagen mit Wortlaut und Regie-Notiz. Alle anderen sehen im Paneel „Übung“ Zustand und
  Übungszeit, auf der Seite „Regie“ dazu den Hinweis „ohne Recht „Übung leiten““.
- **Drehbücher** lesen und pflegen System-Admins und Führungskräfte der Organisation; wer nur
  übt, sieht sie nicht. Wer eine Übung leitet, sieht beim Vorbereiten nur Titel, Beschreibung,
  Besetzung, Zahl und Dauer der Einlagen, nicht deren Wortlaut.
- **Trainingsmodus der Organisation:** Hat die Organisation ihn ausgeschaltet (siehe
  [Verwaltung](verwaltung.md)), steht auf der Seite „Regie“ „Trainingsmodus der Organisation
  aus“, und nur „Beenden…“ bleibt.
- Nur die Einsatzart zählt: In einem Einsatz mit der Einsatzart „Realeinsatz“ gibt es weder Regie
  noch gespielte Stellen. Die Einsatzart steht in den [Einsatzdaten](einsatzdaten.md).

### Übungszeit und Uhrzeit

Die Übungszeit zählt die Zeit seit dem Start, ohne die Zeiten, in denen die Übung angehalten war,
und nach einem Sprung vom neuen Stand an. Die Einlagen und die gespielten Stellen richten sich nur
nach ihr. Die Uhrzeit des Tages ändert die Übung nicht: Zeiten im Einsatztagebuch und überall
sonst bleiben echte Zeiten.

### Was eine gespielte UHS tut

Eine gespielte UHS arbeitet, als wäre sie besetzt, und nutzt dafür nur, was auch ein UHS-Laptop
kann:

- **Aufbau:** Hat die UHS noch keine Plätze, legt sie Behandlungsplätze an und meldet nach dem
  Aufbau „Aufbau abgeschlossen, einsatzbereit“. Steht die UHS noch auf „geplant“, bittet sie die
  Einsatzleitung, die UHS in Betrieb zu nehmen, und erinnert alle 15 Minuten daran.
- **Patienten:** Im Betrieb kommen Patienten nach der Rate und dem Sichtungsmix des Drehbuchs
  (Vorgabe acht je Stunde, meist SK III). Sie erfasst sie im Eingang, sichtet sie, legt sie
  nach Dringlichkeit auf freie Plätze und entnimmt dabei Material. Aufbereitete Plätze gibt sie
  nach einigen Minuten wieder frei. Patienten, die die Einsatzleitung ihr zuweist oder die
  Menschen an ihr erfassen, übernimmt sie genauso.
- **Transport:** Nach der Behandlung entlässt sie den Patienten oder meldet Transportbedarf mit
  Sichtung, Priorität und Art. Ein Rettungsmittel fordert sie nicht selbst an: Das tut die
  Einsatzleitung mit „Rettungsmittel anfordern“ am Patienten. Erst wenn es dort „eingetroffen“
  ist, übergibt sie den Patienten und erfasst den Verbleib.
- **Wenn es stockt:** Bleibt der Transport aus, erinnert sie nach 15, 30 und 45 Minuten,
  dringlicher von Mal zu Mal. Sind alle Plätze belegt, meldet sie, wie viele warten; ein
  wartender Patient SK II verschlechtert sich nach 30 Minuten auf SK I. Geht ein
  Verbrauchsmaterial zur Neige, meldet sie Nachschub wie „Nachschub melden“ am Gerät.
- **Lage:** Alle 30 Minuten schickt sie eine Lagemeldung mit belegten Plätzen, Wartenden,
  offenen Transporten und Versorgten. Ihren Stand zeigt die Seite „Regie“ unter „Stellen“, etwa
  „4/6 Plätze · 2 wartend · 1 Transport offen“.

Ihre Meldungen gehen an die „Einsatzleitung“, Absender ist die UHS. Ihre Patienten tragen die
Marke „GESPIELT“ auch im Grundriss und im Wartebereich der UHS. Rate, Mix, Plätze und Dauer
stehen im Drehbuch bei der Rolle; ohne Angabe gelten die Vorgaben. Mehr als 30 Patienten
zugleich nimmt sie nicht auf und meldet „UHS voll, keine weitere Aufnahme möglich.“

### Was eine gespielte Einheit tut

Eine gespielte Einheit quittiert die Aufträge an sie, bearbeitet sie nacheinander und meldet sie
als vollzogen. Hat sie kein Fahrzeug, setzt sie dabei ihren Status (3, 4, wieder 1). Sie gibt in
festem Abstand eine Rückmeldung und auf einen Auftrag mit „Lage“ oder „Sachstand“ eine
Lagemeldung. Quittung, Vollzug und Status tragen die Marke „GESPIELT“ ebenso. Unter „Stellen“
steht ihr Stand, etwa „Auftrag 5 in Arbeit · Rückmeldung T+00:54“.

### Die gespielte Leitstelle

Spielt die App eine Rolle der Stellenart Leitstelle, bearbeitet sie die Nachforderungen des
Übungseinsatzes wie eine Leitstelle: nach einer Bearbeitungszeit „Zugesagt“ mit Rufnamen wie
„Muster RTW 1“ und voraussichtlichem Eintreffen, oder „Abgelehnt“ mit Grund. Nach der Ausrückzeit
geht die Nachforderung auf „Unterwegs“, nach der Fahrzeit auf „Eingetroffen“. Sie ändert nur den
Stand der Nachforderung; Einheiten daraus übernimmt die Einsatzleitung selbst. Unter „Stellen“
steht bei ihr, wie viele Nachforderungen angefordert, zugesagt und unterwegs sind.

Zeiten, Ablehnquote, Kontingent je Art (etwa höchstens zwei RTW) und die Adressaten, für die sie
antwortet, stehen im Drehbuch bei der Rolle. Was die Übenden selbst ändern (zurückziehen, von
Hand zusagen), übernimmt sie beim nächsten Blick auf die Liste.

### Wann der Textbaustein gilt

- Das Sprachmodell bekommt nur eine Vorlage: Namen, Kennungen und Arten stehen darin als
  Platzhalter wie {A}. Es sieht weder Personen noch den Einsatz.
- Seine Antwort gilt nur, wenn sie alle Platzhalter und dieselben Zahlen und Sichtungskategorien
  in derselben Reihenfolge enthält, eine Zeile bleibt und nicht länger als 300 Zeichen ist. Sonst
  geht der Textbaustein hinaus.
- Die Übung wartet nie: Antwortet das Modell nicht binnen 4 Sekunden, gilt der Textbaustein, und
  in diesem Takt fragt die App nicht mehr. Nach einem Fehler oder ohne Netz fragt sie zwei Minuten
  lang gar nicht. Ohne Sprachmodell oder Netz läuft die Übung vollständig mit den Textbausteinen.

### Was die Auswertung zählt

- Als Reaktion zählt nur, was die Übenden selbst erfassen: Meldungen, ETB-Einträge, Aufträge,
  Nachforderungen und Einträge in die Lagekarte. Was die Regie oder eine gespielte Stelle
  schreibt, zählt nie, ebenso wenig Systemeinträge und Berichtigungen im ETB.
- Den Vorschlag unter „Erfasst“ sucht die App in den ersten 15 Minuten Übungszeit nach dem
  Vorlesen, eine erwartete Reaktion ohne Verknüpfung zur Einlage in den ersten 30 Minuten nach
  ihrem Eingang.
- Bei einer digital eingespielten Einlage ist die Meldung selbst erfasst; eine erwartete Meldung
  entfällt dort, ein erwarteter ETB-Eintrag zählt nur, wenn er zu dieser Meldung gehört.
- Antworten gespielter Stellen auf Rückfragen zählen nicht als Ereignis gespielter Stellen.
- Steht im Kopf „Zeiten genähert“, lief die Übung, bevor die App den Verlauf ihrer Uhr festhielt;
  die Übungszeiten sind dann aus der Uhrzeit genähert.

### Drehbücher als Datei

- Den Titel gibt es in der Organisation nur einmal, gleich ob groß oder klein geschrieben. Eine
  Organisation hat höchstens 200 Drehbücher, ein Drehbuch höchstens 30 Rollen und 500 Einlagen.
- Die Datei hat das Format `lifeline-hub/drehbuch` mit Versionsnummer. Eine ausgelesene Datei
  liest eine andere Organisation unverändert ein; was nicht passt, nennt die Meldung beim
  Einlesen.
- Die Übung bekommt beim Vorbereiten eine Abschrift. Ein späteres Ändern oder Löschen des
  Drehbuchs ändert eine vorbereitete oder laufende Übung nicht.
- Bezieht die Organisation ihre Stammdaten vom Hub, sind dessen Drehbücher am ELW nur lesbar
  (siehe [Instanzkopplung](instanzkopplung.md)).
