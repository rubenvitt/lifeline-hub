---
titel: Verwaltung
gruppen: [administration]
reihenfolge: 630
quellen: [frontend/src/admin/adminNav.tsx, frontend/src/admin/AdminLayout.tsx, frontend/src/pages/einstellungen/AnzeigeEinstellungen.tsx, frontend/src/pages/einstellungen/EinsatzDefaults.tsx, frontend/src/pages/einstellungen/ModulEinstellungsListe.tsx, frontend/src/pages/einstellungen/Anmeldeverfahren.tsx, frontend/src/pages/einstellungen/ArchivSchluessel.tsx, frontend/src/einsatz/schreibrecht.ts, crates/lifeline-einsatz/src/einsatz/effektiv.rs, crates/lifeline-einsatz/src/einsatz/berechtigung.rs, crates/lifeline-einsatz/src/org/modul_einstellung.rs, crates/lifeline-einsatz/src/auth/provider/registry.rs, src/routes/ort_vorschau.rs, crates/lifeline-einsatz/src/org/einstellungen.rs, crates/lifeline-fachmodule/src/karte_fremdebene/abruf.rs]
---

## Überblick

Unter „Einstellungen“ in der Verwaltung legt die Organisation fest, was für alle ihre Einsätze
gilt, solange ein Einsatz nichts Eigenes einstellt: die Darstellung, Nummern und Fristen, welche
Module erscheinen und welche eine Rolle verlangen, ob Helfende über die Helfer-App geortet werden
und auf welchen Wegen sich Personen anmelden. Die Einstellungen
eines einzelnen Einsatzes beschreibt das Kapitel
[Einstellungen des Einsatzes und Module](einsatz-einstellungen.md).
Die Zugänge von Fremdsystemen unter „Anbindungen“, auch die externer Lagemonitore, beschreiben
[Anbindungen](anbindungen.md) und [Externe Lagemonitore](externe-lagemonitore.md).
Die Kopplung mit anderen Installationen unter „Instanzkopplung“ beschreibt
[Instanzkopplung](instanzkopplung.md), die Schlüssel für das Archiv abgeschlossener Einsätze unter
„Archiv-Schlüssel“ das Kapitel [Aufbewahrung](aufbewahrung.md) im Ablauf „Archiv-Schlüssel
einrichten“.

Ändern dürfen nur System-Admins. Führungskräfte der Organisation sehen die Verwaltung zum
Nachschlagen.

## Abläufe

### Darstellung und Ortsdienst vorgeben

1. Oben „Verwaltung“ öffnen und unter „Einstellungen“ „Anzeige“ wählen.
2. Unter „Darstellung“ „Zeitzone“, „Zeitdarstellung“, „Einheiten“ und „Koordinatenformat“ wählen.
   „Zeitdarstellung“ ist „Taktisch“ (101430okt26, die Vorgabe) oder „Datum und Uhrzeit“
   (10.10.26 14:30).
3. Unter „Patientenanmeldung“ die „PZC-Liste“ der eigenen Leitstelle wählen. Leer gilt die Liste
   für Berlin, Brandenburg, Sachsen und Sachsen-Anhalt (Version 1.1); ein Einsatz kann eine andere
   wählen.
4. Unter „Ort-Vorschau“ bei Bedarf eine eigene „Geocoder-URL“ eintragen. Sie gilt nur für diese
   Installation.

   ![Seite „Anzeige-Konventionen“ mit Darstellung und Ort-Vorschau, alle Felder auf der Vorgabe](../bilder/verwaltung/anzeige.png)

5. Unter „Fremdebenen“ bei Bedarf „Fremdebenen dürfen das eigene Netz abrufen“ einschalten.
6. „Speichern“ wählen. Die App meldet „Einstellungen gespeichert“.

### Nummern, Fristen und automatische ETB-Einträge vorgeben

1. Unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Verhalten & Automatik“ das „Präfix Einsatznummer“ und die Präfixe für ETB,
   Meldungen und Aufträge eintragen.
3. Die Vorgabe-Fristen für Meldungen und Aufträge, die „Rückmeldefrist Einheiten (Minuten)“ und
   „Wartet lange im Bereitstellungsraum ab (Minuten)“ eintragen.
4. „Automatische ETB-Einträge“ ein- oder ausschalten.

   ![Paneel „Verhalten & Automatik“ der Einsatz-Vorgaben mit Präfixen, Fristen und dem Schalter für automatische ETB-Einträge](../bilder/verwaltung/einsatz-vorgaben.png)

5. „Speichern“ wählen.

Unter dem Präfix der Einsatznummer zeigt „Neue Einsätze: …“, wie die nächste Nummer beginnt. Die
Paneele „Aufbewahrung“ und „Aufbewahrung je Datenkategorie“ auf derselben Seite beschreibt das
Kapitel [Aufbewahrung](aufbewahrung.md).

### Module für alle Einsätze ausblenden oder auf eine Rolle beschränken

1. Unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Module für alle Einsätze“ unter „Modul filtern“ einen Teil des Modulnamens
   eintippen.
3. In der Zeile des Moduls „Sichtbar“ ausschalten, um es auszublenden, oder unter „Benötigte
   Rolle (Vorgabe)“ „Führung im Einsatz“, „Führungskraft der Organisation“ oder „System-Admin“ wählen,
   zum Aufheben „Frei (alle)“.

   ![Paneel „Module für alle Einsätze“, gefiltert auf „Lage“: Lageberichte ausgeblendet, alle Module frei](../bilder/verwaltung/module-vorgabe.png)

Jede Wahl gilt sofort, ohne „Speichern“. Die App meldet „Modul-Vorgabe gespeichert“.

### Ortung für die Helfer-App freigeben

1. Unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Ortung“ „Ortung im Einsatz“ einschalten.
3. Die Rückfrage „Ortung im Einsatz einschalten?“ mit „Bestätigen“ beantworten. Damit bestätigt
   die Organisation, dass eine Einwilligung der Helfenden bzw. eine Betriebsvereinbarung vorliegt.
4. Nach Bedarf „Auch Personen orten“ einschalten.
5. „Speichern“ wählen.

Unter dem Schalter steht danach „Eingeschaltet und bestätigt“ mit dem Zeitpunkt. Ausschalten geht
ohne Rückfrage und nimmt „Auch Personen orten“ mit.

### Trainingsmodus ein- oder ausschalten

1. Unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Übungen“ „Trainingsmodus“ ein- oder ausschalten. Eingeschaltet ist die Vorgabe.
3. „Speichern“ wählen.

Ausgeschaltet lässt sich in keiner Übung der Organisation eine Übung vorbereiten, starten,
anhalten, fortsetzen oder springen lassen; eine laufende Übung lässt sich weiter beenden.

### Verfahren der Vorsichtung vorgeben

1. Unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Sichtung in der Helfer-App“ unter „Vorsichtung“ ein Verfahren wählen, etwa „PRIOR ·
   PRIOR erweitert 2018“. Ein leeres Feld („Keine Vorgabe“) lässt die Wahl am Handy frei.
3. „Speichern“ wählen.

Helfer-Apps, die bei der Organisation eingerichtet sind, übernehmen die Vorgabe beim nächsten
Abruf und zeigen das Verfahren fest mit „Vorgabe der Organisation“. Die Vorgabe gilt für alle
Handys der Organisation, nicht je Einsatz. Was die geführte Vorsichtung tut, beschreibt
[Sichtung mit der Helfer-App](sichtung-helfer-app.md).

### Anmeldeverfahren ein- oder ausschalten

1. Unter „Einstellungen“ „Anmeldeverfahren“ wählen.
2. Im Paneel „Anmeldewege“ den Schalter des Verfahrens umlegen.

Jede Umschaltung gilt sofort.

## Hintergrund

### Welche Vorgabe wo gilt

Jede Vorgabe gilt für alle Einsätze der Organisation, die keinen eigenen Wert gesetzt haben,
auch für laufende. Ein Einsatz mit eigenem Wert behält ihn. Fehlt auch die Vorgabe, gilt die des
Systems; die Felder zeigen sie mit dem Zusatz „(Vorgabe)“. Im Einsatz erscheint ein Wert der
Organisation als „Vorgabe der Organisation: …“.

Für die Module heißt das: Ein ausgeblendetes Modul verschwindet aus jedem Einsatz, der dafür keinen
eigenen Wert hat, auch aus einem laufenden. Die Einsatzverwaltung kann es in ihrem Einsatz wieder
einblenden, und System-Admins erreichen es weiter über seine Adresse. „Einsatzdaten“ und
„Einstellungen“ lassen sich nicht ausblenden.

Das „Präfix Einsatznummer“ gilt nur für neue Einsätze; vergebene Einsatznummern bleiben.

### Rollen-Vorgabe

Die Rolle wirkt wie die „Benötigte Rolle“ im Einsatz: „Führung im Einsatz“ lässt alle mit dem Recht
„Zur Führung gehören“ jedes Einsatzes (mitgeliefert: Einsatzverwaltung und Führungspersonal) sowie
Führungskräfte der Organisation hinein, „Führungskraft der Organisation“ nur Führungskräfte der Organisation, „System-Admin“ nur System-Admins; System-Admins
kommen immer hinein. Was die Stufen im Einzelnen bedeuten, beschreibt das Kapitel
[Einstellungen des Einsatzes und Module](einsatz-einstellungen.md) unter „Was ‚Sichtbar‘ und
‚Benötigte Rolle‘ bewirken“. Die Einsatzverwaltung eines Einsatzes kann die Vorgabe für ihren Einsatz
mit einem eigenen Wert ersetzen.

### Ortung

Helfer anmelden geht auch ohne „Ortung im Einsatz“, dann ohne Position: Die Helfer-App bietet
„Mich orten lassen“ nur mit diesem Schalter an und „… auch als Person“ nur zusätzlich mit „Auch
Personen orten“. Der Server hält fest, wer die Ortung wann bestätigt hat, und jedes Ein- und
Ausschalten beider Schalter steht im [Zugangsprotokoll](zugangsprotokoll.md). Wie Helfende sich
anmelden und was geortet wird, beschreibt [Helfer anmelden](helfer-anmelden.md). Die Rückfrage nennt zudem die Vorlage zur
Datenschutz-Folgenabschätzung im Repository (`docs/datenschutz/dsfa-vorlage-ortung.md`).

### Ort-Vorschau

Die Ort-Vorschau nennt zu einer eingegebenen Koordinate den nächsten Ortsnamen, damit
Zahlendreher auffallen. Dafür schickt der Server die Koordinate an den Dienst unter
„Geocoder-URL“, ohne eigenen Eintrag an `https://nominatim.openstreetmap.org`. Wer keine
Koordinaten an einen fremden Dienst geben will, trägt einen eigenen ein. Die Adresse gilt nur für
diese Installation und wird nicht übertragen: Ein Einsatzleitwagen, dessen übrige
Organisations-Einstellungen ein Hub liefert, trägt seinen Ortsdienst selbst ein, etwa einen
Nominatim im eigenen Netz. Das Feld bleibt dort bedienbar.

Dieselbe Adresse fragt auch die Ortssuche (Kapitel [Einsatzdaten](einsatzdaten.md)). Für die
Beta betreibt das Projekt einen eigenen Geocoder für Deutschland und die Nachbarländer unter
`https://geocoder.rubeen.dev`; wer ihn nutzen will, trägt diese Adresse als „Geocoder-URL“ ein.
Ist der eingetragene Dienst nicht erreichbar, fragt der Server keinen anderen.

### Fremdebenen im eigenen Netz

Eine Fremdebene der Lagekarte kann aus einer https-Adresse stammen, die der Server selbst abruft
(Kapitel [Lagekarte, Zeichnen und Messen](lagekarte.md)). Ohne den Schalter „Fremdebenen dürfen
das eigene Netz abrufen“ erreicht der Server nur öffentliche Ziele. Mit ihm darf er auch einen
Server im lokalen Netz abrufen, etwa den der Wache; der Server selbst (localhost) und
Link-Local-Adressen bleiben gesperrt. Der Schalter gilt für alle Einsätze und wird bei
jedem Abruf neu gelesen, ein Entzug wirkt also beim nächsten Abruf. Wer ihn einschaltet, erlaubt
jedem Schreibenden im Einsatz, den Server eine Adresse im lokalen Netz ansprechen zu lassen. Beide
Änderungen stehen im [Zugangsprotokoll](zugangsprotokoll.md). Der Schalter gilt nur für diese
Installation. Auf einer Instanz, deren Organisations-Einstellungen ein Hub liefert, steht oben
„Wird am Hub gepflegt · außer Geocoder und Fremdebenen“: die übrigen Felder sind gesperrt, Schalter
und „Geocoder-URL“ bleiben bedienbar, und „Speichern“ speichert nur sie. Der Schalter wird nicht
übertragen, ein Einsatzleitwagen gibt also nur sein eigenes Netz frei.

### Anmeldeverfahren

Die Liste zeigt nur Verfahren, die beim Start des Servers eingerichtet wurden, etwa „Passwort“,
„PocketID“ oder „Passkey“. Ein abgeschaltetes Verfahren steht für die Anmeldung nicht mehr zur
Verfügung. „Passwort“ ist „nicht deaktivierbar“: es ist der Weg, auf dem sich ein System-Admin
immer anmelden kann. „Passkey“ bleibt an, solange sich ein Admin am Hub einer
[Instanzkopplung](instanzkopplung.md) nur per Passkey anmelden darf; dann erscheint „Passkeys
können nicht abgeschaltet werden, solange sich ein Admin hier nur per Passkey anmelden darf“. Wie Personen sich anmelden, beschreibt
[Anmelden und Abmelden](anmelden-abmelden.md).

Ein- und ausschalten darf nur der Betreiber, denn die Anmeldeverfahren gelten für alle
Organisationen auf dem Server; alle anderen sehen „Nur Ansicht · nur Betreiber“.

### Wer was darf

Die Verwaltung erreichen System-Admins und Führungskräfte der Organisation. Ändern dürfen nur
System-Admins; alle anderen sehen „Nur Ansicht · nur System-Admin“. Unter „Archiv-Schlüssel“
sehen Führungskräfte auch die Liste der Schlüssel nicht.

Was für den ganzen Server gilt, ändert nur der **Betreiber**: Anmeldeverfahren,
[Karten](karten.md), die Warnung zum Datenträger und die Sicherung. Auf einem Server mit einer
Organisation ist jeder System-Admin Betreiber. Trägt der Server mehrere Organisationen, nennt der
Betreiber beim Start die Konten, die Betreiber sind; ohne diese Angabe ist es niemand.
