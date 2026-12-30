---
titel: Einsatzdaten und Führungsstelle
gruppen: [fuehrung]
reihenfolge: 120
quellen: [frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/pages/einsatzdaten/EinsatzAbschlussPaneel.tsx, frontend/src/pages/einsatzdaten/UebungPaneel.tsx, src/routes/uebung.rs, frontend/src/pages/einsatzdaten/regie/RegiePage.tsx, frontend/src/pages/einsatzdaten/regie/RegieEinlagen.tsx, frontend/src/pages/einsatzdaten/regie/RegieplanDruckPage.tsx, frontend/src/pages/einsatzdaten/regie/AuswertungPage.tsx, frontend/src/pages/einsatzdaten/regie/AuswertungDruckPage.tsx, crates/lifeline-einsatz/src/uebung/auswertung/regeln.rs, crates/lifeline-einsatz/src/uebung/einlage.rs, crates/lifeline-fachmodule/src/uebung/takt.rs, crates/lifeline-einsatz/src/uebung/spieler/mod.rs, crates/lifeline-einsatz/src/uebung/spieler/uhs.rs, crates/lifeline-einsatz/src/uebung/spieler/rueckfrage.rs, crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs, crates/lifeline-fachmodule/src/uebung/sprachmodell.rs, frontend/src/pages/einsatzdaten/UebungDrehbuch.tsx, frontend/src/components/druck/useDruckNebenwege.ts, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/FeldVermerkAnzeige.tsx, crates/lifeline-kern/src/feld_cas.rs, crates/lifeline-einsatz/src/einsatz/feld_vermerk.rs, frontend/src/instanz/FuehrungPaneel.tsx, frontend/src/components/InlineAngabe.tsx, frontend/src/anzeige/KoordinatenEingabe.tsx, frontend/src/fernmeldewesen/rufnameVorschlaege.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, src/routes/einsatz.rs, src/routes/einsatz_fuehrungsstelle.rs, crates/lifeline-einsatz/src/einsatz/repo.rs, frontend/src/pages/EinsatzleiterAngabe.tsx, frontend/src/einsatz/einsatzleiter.ts, crates/lifeline-fachmodule/src/einsatz/fuehrungsstelle.rs, frontend/src/stammdaten/externeStellenVorschlaege.ts, frontend/src/anzeige/Ortsfeld.tsx, frontend/src/anzeige/Kartenausschnitt.tsx, frontend/src/anzeige/KarteWaehlen.tsx, src/routes/ort_suche.rs, crates/lifeline-fachmodule/src/geocoding/offline.rs, src/routes/ort_vorschau.rs, frontend/src/programmpunkt/AblaufPaneel.tsx, src/routes/programmpunkt.rs, frontend/src/live/praesenz.ts, crates/lifeline-einsatz/src/live/praesenz.rs, src/routes/praesenz.rs, frontend/src/offline/lagebildKuerzung.ts]
---

## Überblick

Die Seite „Einsatzdaten“ hält die Stammangaben des Einsatzes. Im Seitenkopf stehen neben dem
Titel die Einsatznummer und die Leitstellen-Nr., darunter die Kopfleiste mit Stichwort,
Alarmzeit, Einsatzort und Einsatzleitung. Es folgen die Paneele „Einsatz“, „Einsatzort“ mit
Adresse, Koordinate und Kartenausschnitt, „Ablauf“ mit den Programmpunkten der Veranstaltung,
„Erstmeldung“ und „Eigene Führungsstelle“ mit dem Einsatzleiter, am breiten Schirm in zwei
Spalten. Darunter folgen „Führung“, wenn die Organisation gekoppelt und die Führung je Einsatz
eingeschaltet ist, in einer laufenden Übung „Übung“ und zuletzt „Einsatzabschluss“: am laufenden Einsatz nur mit dem Recht
„Einsatz abschließen und wieder öffnen“, am abgeschlossenen für alle, die ihn lesen. Im Seitenkopf
öffnen „Einsatzbericht – Druckansicht“ und „Einsatzakte – Druckansicht“ die beiden Druckstücke
des Einsatzes; wer „Zugriff verwalten“ darf, findet dort auch den gleichnamigen Sprung. Lesen
können alle Mitglieder des Einsatzes. Ändern darf, wer das Recht „Kopfdaten und Einstellungen“
hat, sowie die Administration der Organisation, der der Einsatz gehört. Wer in den Einsatz darf,
regelt in den Einstellungen unter „Zugriff“, wer „Zugriff verwalten“ darf (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Eine Angabe ändern

1. „Einsatzdaten“ öffnen.

   ![Seite „Einsatzdaten“ mit Kennungen im Seitenkopf, Kopfleiste und den Paneelen Einsatz, Einsatzort, Ablauf, Erstmeldung und Eigene Führungsstelle](../bilder/einsatzdaten/einsatzdaten.png)

2. Den Wert der Zeile wählen (Stift daneben) oder, wenn die Zeile leer ist, „… eintragen“.
3. Den neuen Wert eingeben.
4. Mit Enter oder „Speichern“ übernehmen. Escape oder „Abbrechen“ verwirft die Eingabe. Die App
   meldet „… gespeichert“.
5. Hat jemand anderes dieselbe Angabe inzwischen geändert, steht im offenen Feld „Inzwischen
   geändert von …“ mit dem neuen Wert; die eigene Eingabe bleibt. Beim Speichern fragt die App
   „Zwischenzeitlich geändert“: „Meine Änderung übernehmen“ speichert die eigene Eingabe,
   „Verwerfen und neu laden“ übernimmt den neuen Stand.

So lassen sich Bezeichnung, Einsatzstichwort, Alarmzeit, Einsatzart, Leitstellen-Nr., Meldende
Stelle, Sachverhalt / Meldebild und Anzahl Betroffene (initial) ändern. Den Termin der nächsten
Lagebesprechung setzt das Kapitel [Lagebesprechung](lagebesprechung.md).
Ein eigenes Formular für alle Angaben gibt es nicht. Den Einsatzort ändert das Paneel „Einsatzort“
(nächster Ablauf); die Kopfleiste zeigt ihn nur an.

### Den Einsatzort suchen und verorten

1. Im Paneel „Einsatzort“ an der Zeile „Adresse“ den Wert wählen oder „Adresse eintragen“.
2. Die Adresse eintippen, etwa „Bahnhofstraße 1, Musterstadt“, und Enter drücken oder „Ort
   suchen“ wählen. Die Suche braucht mindestens drei Zeichen.
3. Aus der Liste „Treffer“ den passenden Ort wählen. Der Text des Treffers steht dann im Feld,
   darunter eine kleine Karte mit einer Nadel und eine Zeile mit Ortsname und Entfernung zum
   nächsten Objekt auf der Lagekarte.

   ![Paneel „Einsatzort“ mit der Adresse im Suchfeld und der Liste der Treffer](../bilder/einsatzdaten/einsatzort.png)

4. Liegt die Nadel nicht genau richtig, sie mit der Maus oder dem Finger an die richtige Stelle
   ziehen; mit der Tastatur verschieben die Pfeiltasten die Nadel, mit Umschalt in großen
   Schritten. Der Text bleibt dabei stehen.
5. „Speichern“ wählen. Adresse und Koordinate werden zusammen gespeichert, der Kartenausschnitt
   zeigt den Ort mit einer Nadel.

Ein Ort ohne Adresse (Waldweg, Autobahn-Kilometer) wird als freier Text eingetragen. Den Punkt
dazu setzt „Auf Karte wählen“: in der großen Karte an die Stelle tippen, die Nadel bei Bedarf
ziehen und „Übernehmen“ wählen. Das geht auch ohne Netz, mit den installierten Offline-Karten.
Wer eine Koordinate kennt, tippt sie gleich ins Adressfeld, in jedem Format, das
„Koordinatenformat“ anbietet; die Zeile „Koordinate“ geht ebenso. „Auf Lagekarte zeigen“ öffnet
die Lagekarte um den Einsatzort.

Bei „Meldende Stelle“ schlägt die App beim Tippen die externen Stellen aus den
[Stammdaten](stammdaten.md) vor, nach Art gruppiert. Ein Vorschlag lässt sich wählen oder ein
anderer Text eintragen.

### Die Koordinate eintragen

1. Im Paneel „Einsatzort“ „Koordinate eintragen“ oder die bisherige Koordinate wählen.
2. Die Koordinate eingeben; daneben unter „Koordinatenformat“ das Format wählen, in dem sie
   vorliegt.
3. „Speichern“ wählen. Ist die Eingabe nicht lesbar, steht unter dem Feld „Ungültige Koordinate
   im Format …“; „Speichern“ übernimmt dann nichts, und die Zeile bleibt offen.

### Den Ablauf der Veranstaltung pflegen

Bei einem Sanitätsdienst steht hier das Programm: Einlass, Feuerwerk, Ende. Kommt der Einsatz aus
einer Vorplanung, steht ihr Ablauf schon hier (Kapitel [Vorplanung](vorplanung.md)).

1. Im Paneel „Ablauf“ oben rechts „Programmpunkt“ wählen.
2. Im Dialog „Programmpunkt anlegen“ den „Zeitpunkt“ und die „Bezeichnung“ eintragen, etwa
   „Feuerwerk“.
3. „Erfassen“ wählen oder Enter drücken. Der Punkt steht in der Liste nach Zeit.
4. Zeitpunkt oder Bezeichnung eines Punkts ändern wie jede andere Angabe: den Wert wählen, ändern,
   mit Enter oder „Speichern“ übernehmen.
5. Zum Löschen das Mülleimer-Zeichen der Zeile wählen und „Löschen“ bestätigen.

### Die eigene Führungsstelle erfassen

1. In „Einsatzdaten“ zum Paneel „Eigene Führungsstelle“ gehen.

   ![Paneel „Eigene Führungsstelle“ mit Einsatzleiter, Art, Bezeichnung, Standort, Funkangaben und Führungsfahrzeug](../bilder/einsatzdaten/fuehrungsstelle.png)

2. Unter „Art“ „mobil“ oder „ortsfest“ wählen. Die Wahl gilt sofort.
3. „Bezeichnung“ eintragen, etwa „ELW 2 Musterstadt“ oder „TEL Rathaus“.
4. Bei „Standort“ die Adresse und die Koordinate eintragen. „wie Einsatzort“ übernimmt beides
   vom Einsatzort; danach „Speichern“ wählen.
5. „Rufname“, „Sprechgruppen“, „Telefon und weitere Verbindungen“ und „Führungsfahrzeuge“
   Zeile für Zeile eintragen und speichern wie jede andere Angabe. Rufname und Sprechgruppen sind
   der Funk. Jede hinzugefügte oder entfernte Sprechgruppe steht danach im Einsatztagebuch; was
   ein anderer Arbeitsplatz währenddessen an den Sprechgruppen ändert, bleibt erhalten. Unter
   „Telefon und weitere Verbindungen“ wählt ein Tipp auf eine Nummer sie;
   geändert wird über „Bearbeiten“ neben der Liste, und „Verbindung hinzufügen“ fügt je Nummer
   oder Adresse eine Zeile mit Mittel und Hinweis an, wie bei Abschnitt und Einheit. Bei
   „ortsfest“ stehen die Führungsfahrzeuge eingeklappt; ein Klick auf die Anzahl öffnet sie.
   Beim „Rufname“ schlägt die Liste die Funkrufnamen der Führungsfahrzeuge vor; Tippen grenzt
   sie ein, ein Eintrag übernimmt den Funkrufnamen unverändert, freier Text bleibt möglich.

### Den Einsatzleiter festlegen oder übergeben

1. Im Paneel „Eigene Führungsstelle“ „Einsatzleiter eintragen“ oder den bisherigen Einsatzleiter
   wählen.
2. Eine Person aus dem disponierten Personal wählen. Für einen Einsatzleiter, der nicht im
   Personal steht, den Namen eintippen und den Vorschlag „… als externen Einsatzleiter
   übernehmen“ wählen.
3. Unter „seit“ die Uhrzeit der Übernahme eintragen. Leer gilt die Zeit des Speicherns. Beim
   ersten Einsatzleiter steht dort schon die Alarmzeit des Einsatzes mit dem Hinweis „Vorschlag:
   Alarmzeit“; sie lässt sich ändern oder leeren. Eine
   Zeit in der Zukunft, etwa für eine geplante Übernahme, nennt die App mit dem Abstand („„seit“
   liegt 1 d 02 h in der Zukunft“); die Angabe gilt trotzdem schon ab dem Speichern.
4. „Speichern“ wählen. Liegt „seit“ in der Zukunft, heißt der Knopf danach „Trotzdem speichern“
   und speichert erst beim zweiten Mal. „Einsatzleiter leeren“ und dann „Speichern“ nimmt die Angabe zurück.

### Eine Übung steuern

In einem laufenden Einsatz mit der Einsatzart „Übung“ und mit dem Recht „Übung leiten“
(mitgeliefert: die Einsatzverwaltung) steuert die Seite „Regie“ die Übung. Sie öffnet sich im
Paneel „Übung“ mit „Regie öffnen“ oder im Band „ÜBUNG“ mit „Regie“.

1. Unter „Drehbuch“ nach Bedarf ein Drehbuch wählen und jeder Rolle unter „Zuordnung“ eine UHS
   oder Einheit des Einsatzes zuordnen; die Leitstelle spielt die Regie. Gleicht der Name einer
   Stelle dem Vorschlag oder der Rolle, ist sie vorgewählt. „Übung vorbereiten“ wählen (mit
   gewähltem Drehbuch geht auch „Ohne Drehbuch vorbereiten“). Unter „Stellen“ stehen danach die
   Rollen mit ihren Stellen; solange die Übung vorbereitet ist, ändert „Zuordnung ändern“ sie.
2. „Starten“ wählen. Die Übungszeit läuft ab T+0:00; das Band „ÜBUNG“ zeigt sie allen im Einsatz.
3. „Anhalten“ hält die Übungszeit an, „Fortsetzen“ lässt sie weiterlaufen.
4. „Zur nächsten Einlage · T+…“ springt auf die Zeit der nächsten offenen Einlage. Für eine andere
   Zeit „Springen …“ wählen, unter „Springen auf“ Stunden und Minuten eintragen und „Springen“
   wählen. Zurück geht es nicht.
5. „Beenden…“ wählen und die Rückfrage „Übung beenden?“ mit „Beenden“ beantworten.

Danach lässt sich eine neue Übung vorbereiten. Was die Übungszeit ist, steht in
[Oberfläche im Einsatz](einsatz-oberflaeche.md) unter „Übung oder Realeinsatz“.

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

### Eine Stelle spielen lassen oder besetzen

Jede Rolle eines Drehbuchs spielt von Haus aus die App: Sie handelt dort wie ein gekoppeltes
Gerät dieser Stelle, mit genau dessen Rechten. Was eine gespielte Stelle erfasst (Meldungen,
ETB-Einträge, Personen), trägt die Marke „GESPIELT“ mit der Rolle, etwa „GESPIELT · UHS 1“.

1. Auf der Seite „Regie“ steht unter „Stellen“ bei jeder Rolle die Wahl „gespielt“ oder
   „besetzt“, solange die Übung nicht beendet ist.
2. „besetzt“ wählen, wenn Menschen an der Stelle arbeiten. Die App handelt dort nicht mehr; das
   ETB hält „Übung: UHS 1 wird ab jetzt besetzt.“ fest.
3. „gespielt“ wählen, um die Stelle wieder an die App zu geben. Sie macht bei der aktuellen
   Übungszeit weiter, ohne die besetzte Zeit nachzuholen.

Koppelt jemand an einer gespielten UHS ein UHS-Tablet oder einen UHS-Laptop (an einer gespielten
Einheit ein Gerät der Einheit), übernimmt das Gerät die Stelle: Die App schaltet sie auf
„besetzt“, das ETB hält etwa „Übung: UHS 1 wird ab jetzt besetzt (Gerät „Tablet 1“ gekoppelt).“
fest. Wer danach wieder „gespielt“ wählt, gibt die Stelle zurück; das schon gekoppelte Gerät
übernimmt dann nicht noch einmal, erst eine neue Kopplung.

Eine gespielte Einheit quittiert die Aufträge an sie, bearbeitet sie nacheinander und meldet sie
als vollzogen. Hat sie kein Fahrzeug, setzt sie dabei ihren Status (3, 4, wieder 1). Sie gibt in
festem Abstand eine Rückmeldung und auf einen Auftrag mit „Lage“ oder „Sachstand“ eine
Lagemeldung. Quittung, Vollzug und Status tragen die Marke ebenso.

### Eine gespielte Stelle fragen

Eine gespielte Stelle beantwortet Rückfragen der Übenden aus dem, was sie gerade weiß. Die
Antwort ändert nie, was die Stelle tut.

1. Eine Meldung erfassen, unter „Empfänger / Adressat“ die Rolle oder den Namen der Stelle
   (etwa „UHS 1“, „UHS Festplatz“ oder „Leitstelle“), unter „Meldungsart“ „Anfrage“ wählen oder
   die Frage mit „?“ schließen, etwa „Wie viele Behandlungsplätze sind frei?“.
2. Nach 30 bis 90 Sekunden Übungszeit antwortet die Stelle mit einer eigenen Meldung an den
   Absender, auf demselben Meldeweg und mit der Marke „GESPIELT“, etwa „UHS Festplatz: Zu Ihrer
   Anfrage Nr. 12: 2 von 8 Behandlungsplätzen frei, 6 belegt.“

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

Mit dem Recht „Übung leiten“ zeigt die Seite „Auswertung“, wie die Übenden auf jede Einlage
reagiert haben, schon während der Übung (Stand jetzt), nach dem Ende und nach dem Abschluss des
Einsatzes. Sie nennt nur Nummern, Stellen und Zeiten, nie wer etwas getan hat.

1. Auf der Seite „Regie“ im Seitenkopf „Auswertung“ wählen (am Handy unter „Weitere“), nach dem
   Ende einer Übung auch im Paneel „Übung“. Hatte der Einsatz mehrere Übungen, wählt „Übung“
   oben die gewünschte.
2. „Zusammenfassung“ zählt Einlagen, Ereignisse gespielter Stellen, erfüllte und offen gebliebene
   Erwartungen und nennt den Median und die längsten Zeiten bis „gesichtet“ und „erledigt“.
3. „Einlagen“ zeigt je Einlage Eingang, „Erfasst“, „Gesichtet“, „Bearb.“ und „Erledigt“ in
   Übungszeit, darunter die erwarteten Reaktionen mit Nachweis, etwa „ETB erfüllt · ETB 34“.
   Offenes steht in Blau.
4. Bei einem Sprechzettel schlägt die App unter „Erfasst“ die erste passende Meldung oder den
   ersten ETB-Eintrag der Übenden vor. Stimmt der Vorschlag nicht, dort eine andere Meldung oder
   „nicht erfasst“ wählen.
5. Eine erwartete Reaktion wählen, um sie von Hand auf „Erfüllt“ oder „Offen“ zu setzen, mit
   Notiz; „Regel“ gibt sie an die App zurück. Die Marke zeigt dann „von der Regie“.
6. „Druckansicht“ im Seitenkopf druckt Zusammenfassung, Einlagen und Ereignisse für die
   Nachbesprechung; der Kopf trägt „ÜBUNG“.

Nach dem Abschluss des Einsatzes und am Spiegel ist die Auswertung nur lesbar.

### Zum Zugriff wechseln

Mit dem Recht „Zugriff verwalten“ (mitgeliefert: die Einsatzverwaltung):

1. Im Seitenkopf „Zugriff verwalten“ wählen (am Handy unter „Weitere“).
2. Es öffnen sich die Einstellungen des Einsatzes im Reiter „Zugriff“; die Abläufe dort stehen in
   [Rechte im Einsatz](rechte-im-einsatz.md).

## Hintergrund

### Wer was darf

- **Angaben und eigene Führungsstelle** ändert, wer das Recht „Kopfdaten und Einstellungen“
  hat (mitgeliefert: Einsatzverwaltung und Führungspersonal), sowie die Administration der
  Organisation des Einsatzes, solange der Einsatz läuft. Wer das nicht darf, sieht den Hinweis
  „ohne Recht „Kopfdaten und Einstellungen““.
- **Zugriff** (Mitglieder, Rollen, Führungsstelle je Mitglied) verwaltet nur, wer das Recht
  „Zugriff verwalten“ hat, in den Einstellungen des Einsatzes. Nur wer es hat, sieht den Sprung
  „Zugriff verwalten“.
- Was die Rollen im Einzelnen bedeuten, steht in [Rechte im Einsatz](rechte-im-einsatz.md),
  eigene Rollen in [Einsatzrollen](einsatzrollen.md).
- **Übung** steuert nur, wer das Recht „Übung leiten“ hat; nur wer es hat, sieht „Regie öffnen“ und die
  Einlagen mit Wortlaut und Regie-Notiz. Alle anderen sehen im Paneel „Übung“ Zustand und
  Übungszeit, auf der Seite „Regie“ dazu den Hinweis „ohne Recht „Übung leiten““. Hat die
  Organisation den Trainingsmodus ausgeschaltet (siehe [Verwaltung](verwaltung.md)), steht dort
  „Trainingsmodus der Organisation aus“, und nur „Beenden…“ bleibt.
- **Führung:** Gehört der Einsatz einer gekoppelten Organisation und ist die Führung je Einsatz
  eingeschaltet, steht vor „Einsatzabschluss“ das Paneel „Führung“. Führt eine andere
  Installation, ist der Einsatz hier ein Spiegel, an dem beantragt wird. Bedienung und
  Folgen stehen in [Instanzkopplung](instanzkopplung.md).

### Was eine Änderung bewirkt

- Jede Zeile speichert nur ihren eigenen Wert, die Koordinate als Paar aus Breite und Länge. So
  überschreibt niemand die Angabe, die eine andere Person gerade in einer anderen Zeile
  gespeichert hat. Wer eine Zeile verlässt, ohne zu speichern, behält den alten Wert.
- Hat eine andere Person **dieselbe** Angabe seit dem Öffnen geändert, speichert die App nicht
  still darüber, sondern fragt nach (Ablauf „Eine Angabe ändern“). Das gilt für die Kopfdaten,
  den Einsatzort, Zeitpunkt und Bezeichnung eines Programmpunkts und die eigene Führungsstelle,
  auch für den Einsatzleiter: zwei gleichzeitige Übergaben ergeben nur einen Eintrag im
  Einsatztagebuch.
- Unter jeder geänderten Angabe steht leise, wer sie zuletzt geändert hat und wann („Geändert von
  …“), im Kopf jedes Paneels die jüngste Änderung („Zuletzt geändert von …“). Eine Angabe, die seit
  dem Anlegen niemand geändert hat, trägt keinen Vermerk.
- Hat eine andere Person eine Angabe gerade offen, steht an deren Stelle „Wird gerade bearbeitet
  von …“, bis sie speichert oder abbricht, spätestens eine Minute nach dem Schließen ihres Tabs.
  Ist es das eigene Konto in einem anderen Fenster, heißt es „Wird gerade in einem anderen Fenster
  dieses Kontos bearbeitet“. Der Hinweis sperrt nichts: speichern kann jeder, die Rückfrage
  „Zwischenzeitlich geändert“ bleibt das Netz. Gekoppelte Geräte zeigen und melden ihn nicht.
- „Bezeichnung“ und „Alarmzeit“ sind Pflicht: leer gespeichert bleibt der bisherige Wert stehen,
  und die Zeile sagt, dass die Angabe Pflicht ist.
- Änderungen an Angaben und eigener Führungsstelle erscheinen sofort an allen anderen Geräten. Sie
  schreiben keinen Eintrag ins Einsatztagebuch, mit zwei Ausnahmen: der Einsatzleiter und jede
  Sprechgruppe, die an der Führungsstelle hinzukommt oder wegfällt.
- Die „Einsatznummer“ vergibt das System; sie lässt sich nicht ändern. Sie steht im Seitenkopf und
  im Paneel „Einsatz“, ebenso die Leitstellen-Nr., mit der Leitstelle, Rückfragen und
  Einsatzbericht arbeiten.
- Die **eigene Führungsstelle** ist der Ort, an dem die Einsatzleitung arbeitet: mobil in einem
  Führungsfahrzeug oder ortsfest in einem Gebäude. Ihre Bezeichnung erscheint in Funkplan,
  Fernmeldeskizze und Organigramm (siehe
  [Fernmeldewesen](funkplan.md)), ihr Standort auf der
  Lagekarte; bearbeitet wird sie nur hier.
  „Führungsfahrzeuge“ bietet nur disponierte Fahrzeuge an und nur, wenn das Modul Fahrzeuge
  freigegeben ist.
- Der **Einsatzleiter** ist die Person, die den Einsatz nach FwDV 100 führt. Die Rolle
  Einsatzverwaltung im „Zugriff“ trägt nur Rechte und macht niemanden zum Einsatzleiter. Die
  Kopfleiste, die Wurzel des Organigramms, die Zeile der Führungsstelle im Funkplan, die
  Lagebericht-Übernahmen und der Einsatzbericht zeigen alle denselben Einsatzleiter. Ist keiner
  festgelegt, steht dort „nicht erfasst“.
- Jedes Festlegen, Übergeben und Leeren schreibt genau einen Eintrag ins Einsatztagebuch, etwa
  „Übergabe der Einsatzleitung von … an …“, mit der Zeit aus „seit“. Dieselbe Person mit anderer
  Uhrzeit schreibt keinen.
- Der erste Einsatzleiter führt meist von Anfang an. Deshalb schlägt die Zeile die Alarmzeit als
  „seit“ vor, solange kein Einsatzleiter gespeichert ist, auch nach „Einsatzleiter leeren“. Liegt
  die Alarmzeit in der Zukunft, etwa bei einem geplanten Sanitätsdienst, bleibt „seit“ leer. Bei
  jeder Übergabe an einen anderen Einsatzleiter bleibt „seit“ leer und meint die Zeit des
  Speicherns.
- Eine Person als Einsatzleiter anbieten kann die Zeile nur, wenn das Modul Personal freigegeben
  ist; sonst steht „Personal nicht freigegeben — nur Freitext“. Wird die Person aus dem Einsatz
  entlassen, bleibt ihr Name mit „nicht mehr disponiert“ stehen. Bei der Schwärzung des Einsatzes
  wird der Name gelöscht.
- „wie Einsatzort“ übernimmt Adresse und Koordinate einmal. Wird der Einsatzort danach
  geändert, bleibt der Standort der Führungsstelle, wo er ist.
- Die Adresse gehört ins Feld „Standort“, nicht in die „Bezeichnung“: Beim Löschen der
  personenbezogenen Daten nach Ablauf der Frist werden Adresse und Koordinate der Führungsstelle
  geleert, Art und Bezeichnung bleiben stehen.
- Die Vorschläge für den **Rufname** stehen in Gruppen, in dieser Folge: die Fahrzeuge, die der
  Führungsstelle zugeordnet sind, die übrigen disponierten Führungsfahrzeuge, dann die
  Führungsfahrzeuge der Organisation, die im Dienst und nicht disponiert sind, und zuletzt deren
  Demo-Daten. Als Führungsfahrzeug gilt, was auf der Lagekarte das Zeichen Führung trägt (etwa
  ELW, KdoW). Ohne Freigabe des Moduls Fahrzeuge fehlen die ersten beiden Gruppen, und die
  Organisation nennt dann auch disponierte Fahrzeuge. Enter speichert den getippten Text; einen
  Vorschlag übernimmt Enter erst, wenn er mit den Pfeiltasten angesteuert ist. Trägt die
  Führungsstelle genau ein Fahrzeug, steht dessen Funkrufname grau im leeren Feld; gespeichert
  wird er erst, wenn ihn jemand wählt.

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

### Wann der Textbaustein gilt

- Das Sprachmodell bekommt nur eine Vorlage: Namen, Kennungen und Arten stehen darin als
  Platzhalter wie {A}. Es sieht weder Personen noch den Einsatz.
- Seine Antwort gilt nur, wenn sie alle Platzhalter und dieselben Zahlen und Sichtungskategorien
  in derselben Reihenfolge enthält, eine Zeile bleibt und nicht länger als 300 Zeichen ist. Sonst
  geht der Textbaustein hinaus.
- Die Übung wartet nie: Antwortet das Modell nicht binnen 4 Sekunden, gilt der Textbaustein, und
  in diesem Takt fragt die App nicht mehr. Nach einem Fehler oder ohne Netz fragt sie zwei Minuten
  lang gar nicht. Ohne Sprachmodell oder Netz läuft die Übung vollständig mit den Textbausteinen.

### Programmpunkte

- Ein Programmpunkt ist eine Uhrzeit der Veranstaltung, keine Frist und keine Erinnerung: Er
  löst keinen Ton und keine Benachrichtigung aus und hat keinen Status. Die anstehenden Punkte
  stehen im [Überblick](ueberblick.md) unter „Nächste Marken“ und, wenn ein
  [Lagemonitor](lagemonitor.md) gekoppelt ist, dort in der Kachel „Ablauf“. Mit ihrer Uhrzeit
  fallen sie dort heraus; im Paneel „Ablauf“ bleiben sie gedämpft stehen.
- Pflegen dürfen dieselben Personen wie die übrigen Angaben, solange der Einsatz läuft. Ein
  Einsatz hat höchstens 50 Programmpunkte, die Bezeichnung höchstens 100 Zeichen.
- Die Bezeichnung steht auf dem Lagemonitor in der Führungsstelle: Namen von Personen gehören nicht
  hinein. Bei der Schwärzung des Einsatzes wird sie ersetzt, die Uhrzeit bleibt.

### Adresse und Koordinate des Einsatzorts

- Ein gewählter Treffer speichert Adresse und Koordinate in einem Schritt. Wird danach der Text
  geändert, gilt er als freie Adresse: gespeichert wird nur der Text, die bisherige Koordinate
  bleibt. Unter der Koordinate steht der Ortsname, den die Koordinate ergibt; weicht er von der
  Adresse ab, passen beide nicht zusammen.
- Ein Punkt, der auf der Karte gesetzt wurde (Nadel gezogen, „Auf Karte wählen“), bleibt, auch
  wenn der Text danach geändert wird. Ergibt der Punkt einen anderen Ortsnamen als den Text, bietet
  das Feld „Als Adresse übernehmen“ an; einen eingetragenen Text überschreibt es von sich aus nie.
- Ist das Feld leer, wenn ein Punkt auf der Karte gesetzt wird, steht danach die Koordinate als
  Text darin. So wird der Punkt mit gespeichert. Wer das Feld leert, nimmt auch den Punkt weg.
- Eine Koordinate im Adressfeld erkennt die App beim Tippen, ohne Anfrage an den Server. „Ort
  suchen“ bleibt dann gesperrt.
- Die Suche fragt zuerst die Adressen der installierten Offline-Karten auf dem Server, dann den
  Geocoder der Organisation (ohne Einstellung den öffentlichen Nominatim), und bevorzugt Orte in
  der Umgebung des bisherigen Einsatzorts. Treffer aus einer Offline-Karte stehen vorn und tragen
  den Zusatz „aus Offline-Karte“; meldet der Geocoder denselben Ort noch einmal, steht er nur
  einmal da. Hat der Server kein Internet, findet die Suche so weiter die Adressen der Regionen,
  deren Offline-Karte einen Adressindex mitbringt (siehe [Karten](karten.md)); Orte außerhalb
  dieser Regionen findet sie dann nicht. Sie sucht erst auf Enter oder
  „Ort suchen“, nie beim Tippen. Für alle Nutzer zusammen geht höchstens eine Anfrage je Sekunde
  hinaus; ist die Suche gerade belegt, steht „Adresssuche ausgelastet“ am Feld, und „Erneut
  suchen“ versucht es wieder. „Adresssuche nicht erreichbar“ heißt, der Geocoder antwortet
  nicht. Läuft der Server bewusst ohne Internet und hat die Organisation keinen eigenen Geocoder,
  sucht die App nur in den Offline-Karten; ohne Treffer steht dann „Keine Adresse zu „…“ in den
  Offline-Karten“.
- An den Geocoder gehen nur der Suchtext und ein grober Ausschnitt um den Einsatzort, keine
  weiteren Einsatzdaten. Die Suche in den Offline-Karten bleibt auf dem Server.
- Den Ortsnamen unter der Koordinate nimmt die App aus derselben Offline-Karte, wenn dort eine
  Hausadresse in höchstens 75 m Entfernung steht, sonst vom Geocoder.
- Die Suche braucht das Recht, die Einsatzdaten zu ändern, aber kein Recht auf die Lagekarte.
  „Auf Lagekarte zeigen“ steht nur, wenn der Einsatzort eine Koordinate hat und die Lagekarte
  freigegeben ist.
- Der Kartenausschnitt nimmt die Kartengrundlage nach der Vorgabe der Lagekarte: die
  Online-Karte, wenn eine eingerichtet ist (Kacheln kommen über den Kachelspeicher des Servers),
  sonst die installierten Offline-Karten, sonst eine Karte ohne Kacheln mit der Nadel. Ohne
  Koordinate steht dort „Nicht verortet“. Kann der Browser keine Karte zeichnen (Voraussetzung
  wie bei der [Lagekarte](lagekarte.md)), steht dort „Karte auf diesem Gerät nicht darstellbar“;
  Adresse, Koordinate und „Auf Lagekarte zeigen“ bleiben.

### Meldende Stelle und Katalog

Gespeichert wird nur der Text der meldenden Stelle, kein Verweis auf den Katalog. Wird eine
externe Stelle später umbenannt oder deaktiviert, behält der Einsatz den Text von damals. Die
meldende Stelle darf höchstens 200 Zeichen lang sein.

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

### Ohne Netz

Die Angaben des Einsatzkopfs und der eigenen Führungsstelle bleiben ohne Netz lesbar (siehe
[Arbeiten ohne Netz](ohne-netz.md)). Nach einem Neuladen ohne Netz stehen bei der Führungsstelle
die Adresse unter „Standort“ und „Telefon und weitere Verbindungen“ als „nicht geladen“ und lassen
sich nicht bearbeiten; die Koordinate steht weiter da. Die Adresssuche ist ohne Netz gesperrt („Adresssuche ohne
Netz nicht verfügbar“). Gemeint ist das Gerät ohne Verbindung zum Server; fehlt nur dem Server
das Internet, sucht die Adresssuche weiter in den Offline-Karten.
