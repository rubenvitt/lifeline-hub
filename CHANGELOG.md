## [1.0.0-alpha.233](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.232...v1.0.0-alpha.233) (2026-12-13)

### Wichtige Änderungen

- **Neue Datenbankmigration:** Dieses Release enthält eine Migration. Die führende Instanz merkt sich künftig die Zahlen, die ein gekoppelter Spiegel für Lagebild-Links und externe Monitore nennt.
- **Erweiterter Abgleich mit gekoppelten Instanzen:** Ein Spiegel meldet seine Zahlen jetzt zusammen mit dem Stand im Abgleich. Die Angabe ist optional.

### Lagekarte

- **Zeichen als Begriff speichern:** In der Auswahl eines freien Zeichens können Administratoren das Zeichen mit „Als Begriff speichern …“ als Begriff der Organisation übernehmen.
  - Der Knopf öffnet den Dialog „Begriff anlegen“ in den Stammdaten. Das Zeichen ist bereits eingetragen.
  - Das Kürzel wird aus der Bezeichnung vorbelegt, sofern diese höchstens 20 Zeichen lang ist. Die Beschreibung wird aus den Teilen des Zeichens gebildet.
- **Bekannte Zeichen werden benannt:** Steht ein Zeichen schon im festen oder im eigenen Katalog, fehlt der Knopf. Kopfzeile und Unterzeile der Auswahl nennen stattdessen den vorhandenen Begriff.

### Lageberichte

- **Vollständigere Rückfrage beim Freigeben:** Die Rückfrage unter „Zusammenfassung“ nennt jetzt auch die Lagebild-Links und externen Monitore, die eine gekoppelte Instanz als Spiegel des Einsatzes ausgibt.
  - Hat ein Spiegel noch keine Zahlen genannt, verweist der Satz auf den Spiegel selbst.
- **Eindeutigerer Hinweis zu Namen:** Die Hilfezeile am Abschnitt „Zusammenfassung“ und die Rückfrage „Lagebericht freigeben?“ lauten jetzt „Namen gehören nicht hinein.“ statt „Keine Namen.“. Neben der Warnung „Die Zusammenfassung enthält einen Namen aus dem Einsatz“ klingt der neue Text nicht mehr wie eine Feststellung, sondern wie eine Anweisung. Das Anwenderhandbuch ist entsprechend angepasst.

## [1.0.0-alpha.232](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.231...v1.0.0-alpha.232) (2026-12-13)

### Wichtige Änderungen

- **Sitzungs- und Anmelde-Cookies unter TLS:** Bei TLS-Betrieb (`--tls`, `--cookie-secure` oder `X-Forwarded-Proto: https`) heißen das Sitzungscookie `__Host-lifeline_sid` und das OIDC-Cookie `__Host-oidc_state`. Ein von einer Nachbar-Subdomain zugeworfenes Cookie mit dem alten Namen zählt dort nicht mehr. Ohne TLS bleiben die alten Namen.
  - Bestehende Sitzungen werden beim ersten Aufruf über TLS einmal unter dem neuen Namen zurückgegeben. Niemand wird abgemeldet. Die Übergangsfrist für den alten Namen ist auf 30 Tage begrenzt.
  - Die Helfer-Apps (iOS, Android) senden bei https beide Namen und bevorzugen `__Host-`.
- **Datenbank:** Das Update ergänzt Tabellen und Spalten für eigene Zeichenbegriffe, Planungszeichnungen und die Cookie-Übergangsfrist.
- **Helfer-Anmeldung begrenzt:**
  - Je Organisation sind höchstens 100 offene Geräteanträge möglich. Darüber antwortet der Server mit 422 (`requests_limit`).
  - Ein Helfergerät darf höchstens 10 neue Kopplungen in 60 Minuten anlegen. Darüber antwortet der Server mit 429 (`join_limit`) und `Retry-After`.
  - Stammdaten → Helfergeräte zeigt beim Erreichen der Grenze einen Hinweis mit „Org-QR ersetzen …“.
- **Ortssuche:** Die Ortssuche (`GET /api/place-search`) braucht kein Anlegerecht mehr, jedes angemeldete Konto darf sie nutzen. Ohne Sitzung antwortet sie weiterhin mit 401. Gekoppelte Geräte erreichen sie nicht.
- **Materialstamm:** Eine Änderung am Materialstamm wird mit 409 abgelehnt, wenn das Material dadurch erst zum Gerät mit Bestandsnummer würde und gleichzeitig doppelt oder mit Menge über 1 disponiert ist. Das gilt für laufende Einsätze und für aktive Einheiten-Vorlagen.

### Lagekarte

- **Schnellwahl für taktische Zeichen:**
  - Der Knopf „Zeichen“ (oder die Taste Z) öffnet im Kartenfuß eine Suche im Wortkatalog. Dazu gibt es eine „Zuletzt“-Reihe mit Kacheln, die per Ziffer wählbar sind.
  - Eine Wahl startet den Stempel: Das Zeichen hängt am Zeiger, jeder Tipp setzt eines, jede Quittung bietet „Rückgängig“, Esc beendet.
  - Kürzel dienen als Kartenbeschriftung.
  - Der Schalter „Weitere platzieren“ entfällt.
- **Zeichen direkt an der Stelle setzen:** Rechtsklick oder langer Druck auf eine freie Stelle öffnet mit Schreibrecht die Schnellwahl „Hier setzen“.
  - Ein Tipp setzt das Zeichen sofort dort.
  - „Koordinate kopieren“, „Messen ab hier“ und „Kreis hier“ stehen im Fuß der Schnellwahl.
  - Am Handy erscheint die Wahl als Bahn am Kartenrand, gegenüber der Druckstelle.
- **Baukasten „Eigenes Zeichen“:** Zeichen werden in Wörtern zusammengesetzt (Was ist es? · Aufgabe/Funktion/Symbol · Organisation · Stärke). Der Hauptknopf richtet sich nach dem Zweck (Stempeln, Setzen, Übernehmen). Der Baukasten ersetzt die bisherigen Zeichen-Dialoge.
- **Auswahl eines gesetzten Zeichens:**
  - Das Zeichen wird groß dargestellt.
  - Bezeichnung und Organisation lassen sich direkt bearbeiten.
  - „Zeichen tauschen …“ klappt die Schnellwahl auf.
  - „Anheften“ legt bis zu vier Zeichen je Gerät in die Gruppe „Angeheftet“ (Ziffern 5 bis 8). Ist die Gruppe voll, fällt das älteste heraus, mit „Rückgängig“ in der Quittung.
  - Meldet der Browserspeicher einen Fehler, steht „Nicht angeheftet“ direkt am Knopf.
- **Eigene Zeichenbegriffe der Organisation:** Unter Stammdaten → Zeichenbegriffe pflegt jede Organisation eigene Begriffe mit Kürzel, Name, Suchwörtern und Zeichen.
  - Die Schnellwahl durchsucht festen und eigenen Katalog, eigene Treffer tragen die Marke „ORG“.
  - Schreiben dürfen Admins, lesen dürfen Stammdatenleser.
  - Die Begriffe werden an den ELW verteilt und live aktualisiert.
  - Übungslagen bringen den Begriff „GW-San“ mit. Beim Entfernen der Übungsdaten wird er wieder abgeräumt.
- **Lagebild für Externe und Lagemonitor:**
  - Die Stufe „Lagebild“ unter /extern zeichnet freie taktische Zeichen, ohne Namen. Die Stufe „Öffentlich“ zeigt weiterhin keine Zeichen.
  - Der Lagemonitor zeigt sie bei sichtbarer Lagekarte in doppelter Größe.
  - Zeichen zählen beim Kartenausschnitt mit, Ortsmarken weichen ihnen aus.
- **Bearbeitungsgriffe:** Griffe für Bild, Zonen und Kreise liegen jetzt über den Kräfte-Donuts. Ein Live-Update konnte sonst einen Donut über einen Griff schieben, sodass ein Tipp den Donut statt des Griffs traf.

### Karte ohne Einsatz und Vorplanung

- **Neue Karte unter /karte:** Sie steht jedem angemeldeten Konto ohne laufenden Einsatz offen und bietet Grundkarte, Ortssuche, Fachebenen, Messen und Eigenposition. Der Eintrag „Karte“ steht im Benutzermenü und in der Sprungpalette. Eine Drohnenlage gibt es dort nicht. Die Suche spricht dort nicht von „Kartenobjekten“.
- **Zeichnen an einer Planung:** Jede Planung hat eine eigene Karte (/planungen/{id}/karte, Knopf „Karte“ im Kopf der Planung).
  - Gezeichnet werden können Absperrbereich, Absperrgrenze, Sperrgebiet, Freie Skizze und freie taktische Zeichen. Schnellwahl und Baukasten stehen wie auf der Lagekarte zur Verfügung.
  - Die Übernahme in einen neuen Einsatz legt Zonen und Zeichen auf dessen Lagekarte an, auch wenn die Vorlage die Lagekarte ausblendet. Vorschau und Ergebnis zählen sie mit.
  - „Als Kopie anlegen“ nimmt die Zeichnungen mit.
  - Nach der Übernahme ist die Karte der Planung nur noch lesbar.

### Lageberichte

- **Empfänger sichtbar:** Der Abschnitt „Zusammenfassung“ des Lagevortrags zeigt, an wie viele Lagebild-Links und externe Monitore sie geht. Die Rückfrage zur Freigabe nennt das ebenfalls.
- **Namenswarnung vor der Freigabe:** Nennt die Zusammenfassung einen Namen aus dem Einsatz, warnt die Rückfrage, und der Knopf heißt „Trotzdem freigeben“.
  - Die Prüfung läuft nur mit Schreibrecht.
  - Verglichen wird nur mit Namen, die der Aufrufer selbst lesen darf: Personen nur mit Freigabe des Moduls „personen“, Personal nur mit „personal“.
  - Der Text ist auf 10 000 Zeichen begrenzt.
  - Scheitert die Prüfung, geht die Freigabe nicht still durch, sondern verlangt „Trotzdem freigeben“.
  - Während die Prüfung läuft, bleibt „Abbrechen“ bedienbar.
- **Dokumentation:** Das Kapitel Lageberichte nennt die Überschrift im Lagebild für Externe jetzt „Lagebericht“.

### Kräfte und Mittel

- **Schichtplan:** Die Zeile „Pause“ steht in Raster und Handy-Liste, in Einsatz und Vorplanung, als eigene Kopfzeile in der Optik eines Abschnittskopfs. Bisher stand sie optisch unter dem letzten Abschnitt, im Einsatz unter „Ohne Abschnitt“.
- **Helfer:** Am gespiegelten Einsatz entfällt das Band „Helfer warten“. Dort entscheidet die führende Gegenstelle über wartende Helfer, und der Hub hat keinen Knopf dafür. Der Bereich „Helfer“ zeigt weiterhin „wartet am ELW“.

### Bedienung

- **Benutzermenü:** „Karte“ steht jetzt im Benutzermenü statt als Link in der Kopfzeile. Die Kopfzeile bleibt am Handy einzeilig.
- **Benutzermenü am Handy:** „Profil“ und „Karte“ stehen nebeneinander in einer Zeile, und das Menü nutzt den Platz bis zum Fensterrand. „Abmelden“ ist nicht mehr abgeschnitten, auch nicht in den Dichten „komfortabel“ und „handschuh“.

## [1.0.0-alpha.231](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.230...v1.0.0-alpha.231) (2026-12-12)

### Wichtige Änderungen

- **Neue Speicherkennung je Konto:** Jedes Konto trägt jetzt eine eigene feste Kennung, die in die Speicherkennung der Offline-Ablage eingeht. Der Hintergrund: Benutzer-IDs können wiedervergeben werden, etwa nach dem Löschen eines Archivkontos oder dem Zurückspielen einer älteren Sicherung. Die Offline-Warteschlange prüft die Kennung des Kontos gegen die der Instanz. Die instanzweite Kennung von vor dem Update gilt im Übergang wie keine Kennung. Das Update bringt zwei Datenbankmigrationen mit.
- **Neues Betriebskommando für geklonte Instanzen:** Mit `instanz-identitaet-erneuern --server-gestoppt` erhält eine Kopie der Datenbank eine eigene Identität. Dabei entstehen eine neue Kennung und ein neues Schlüsselpaar, alle Sitzungen werden beendet und der Vorgang wird im Zugangsprotokoll vermerkt. Die Betriebsdokumentation zu Sicherung und Wiederherstellung wurde ergänzt.
- **Threema-Bestätigungen brauchen eine Callback-URL:** Empfangs- und Lesebestätigungen kommen nur an, wenn der Betreiber im Threema-Gateway die Callback-URL des Hubs einträgt. Ohne Eintrag bleibt der Versandstatus wie bisher bei „übergeben“. Dafür gibt es eine weitere Datenbankmigration.
- **Neue Benachrichtigungsart „Gefahr verschärft“:** Sie bringt eine weitere Datenbankmigration mit.
- **Sprachmodell-Anbindung (optional):** Für das Vorformulieren von Lageberichten gibt es eine neue Anbindungsart für OpenAI-kompatible Dienste. Die Funktion lässt sich abschalten.
- **Helfer-App Android:** Die App benötigt zusätzlich die Berechtigung, nach einem Neustart zu starten.

### Lageberichte und Führung

- **Abschnitte vorformulieren:** Im Lagevortrag zur Information lassen sich Abschnitte eines Lageberichts mit einem Sprachmodell vorformulieren. Das Ergebnis wird erst durch ausdrückliche Übernahme gespeichert. Vorformulierte Texte sind markiert und im Tagebuch-Stand des Lageberichts vermerkt. Solange das Modell rechnet, ist die Übernahme gesperrt. Die Funktion ist abschaltbar.
- **Bilanz im Lagebild und im Einsatzbericht:** Ein neues Paneel „Bilanz“ zeigt als Wasserfall, wie sich der Bestand der Betroffenen und der Kräfte vom Start bis zum aktuellen Stand verändert hat. Berücksichtigt sind Abgänge wie Entlassungen oder Verbleib, dazu gibt es eine Zeitachse. Jede Säule trägt Zahl und Wort, die Säulen sind schmal gehalten. Auch im Einsatzbericht gibt es einen Baustein „Bilanz“. Die Farbmarken erscheinen auch im Druck. Fällt eine der beiden Hälften aus oder ist gesperrt, nennt das Paneel für jede den Grund und bietet „Erneut laden“ an.
- **Einsatzkopf:** „Helfer alarmieren“ steht ab großer Bildschirmbreite in einer eigenen Spalte neben der Suche. Der Kopf bricht bei 1024 und 1280 px nicht mehr zweizeilig um und springt beim Laden nicht mehr.
- **Mobile Ansicht:** Der Einsatzbericht läuft am Handy nicht mehr über, weil die Bilanz dort jetzt in einer Spalte steht.

### Lagekarte und Gefahrengebiete

- **„Gefahr verschärft“:** Steigt die Warnstufe eines Gefahrengebiets auf „akut“, erhalten die Leser der Lagekarte einen abschaltbaren Hinweis mit Sprung zum Gebiet. Wer bewertet, erhält ihn nicht. Der Hinweis kommt nur beim Übergang von unten. Weitere akute Zellen melden nichts, erst ein erneuter Anstieg nach einem Absinken löst ihn wieder aus.
- **Exporte nennen, was fehlt:** KMZ-, GeoJSON- und GPX-Dateien tragen jetzt einen festen Hinweis, was sie nicht enthalten. Die Meldung nach dem Export nennt es ebenfalls. Im Lagemonitor und im externen Lagebild steht unter der Karte eine Zeile „Karte ohne …“.
- **Lagemonitor:** Der Kartenausschnitt wird jetzt auch in flachen Karten eingepasst. Zuvor blieb die Karte auf der Startansicht, und Zonen und Flächen fehlten.

### Kräfte und Mittel

- **Dienstzeit je Kraft:** In der Ablösung zeigt das Paneel „Dienstzeit“ unter „Laufend“ für jede Einheit oder Person im Dienst einen Balken. Der Höchstdienst ist gestrichelt markiert. Rechts stehen Dauer und Einstufung. Ein Umschalter wechselt zwischen Einheiten und Personen, und die zehn am längsten Eingesetzten stehen oben. Die Wahl steht in der Adresse und lässt sich so weitergeben.
- **Pause ist kein Ausfall:** Eine Person mit dem Kennzeichen „Pause im Schichtplan“ gilt als nicht verfügbar, wird aber nicht mehr als Ausfall gezählt. Das gilt für Lagemonitor, Meldebild, Verteilung, Überblick und Alarmzeile. Die Tafel zeigt die Person gedämpft mit „Pause“. Maßgeblich ist das Kennzeichen, nicht die Bezeichnung des Status.
- **Schnellerfassung von Status:** Ein unter Fahrzeug- oder Personal-Status neu angelegter Status steht jetzt hinten in der Reihenfolge. Zuvor übernahm er unbemerkt die Rolle des Anfangsstatus jeder neuen Disposition.

### Kommunikation

- **Threema:** Der Hub nimmt Bestätigungen des Threema-Gateways an. Der Versandstatus wechselt auf „zugestellt“, bei Lesebestätigung steht „zugestellt · gelesen HH:MM“. Die Callback-URL wird im Paneel angezeigt. „Erneut senden“ setzt beide Zeiten zurück.

### Helfer-Alarm

- **Hub:** Helfergeräte lassen sich in Gruppen ordnen. Gruppen können angelegt, umbenannt und gelöscht werden. Beim Freischalten fragt der Hub gleich nach den Gruppen. Im Einsatz gibt es das Paneel „Helfer-Alarm“ und den Dialog „Helfer alarmieren“. Er zeigt je Gruppe „n von m erreichbar“, warnt bei null erreichbaren Geräten und erlaubt einen optionalen Text. Pro Alarm sind die Rückmeldungen zu sehen, nämlich „kommt“ (mit Ankunft), „kommt nicht“, „ohne Antwort“ und „nicht erreichbar“. Ein Widerspruch bei laufender Kopplung wird angezeigt. Alarme lassen sich beenden. Die Übersicht aktualisiert sich live bei jeder Änderung.
- **Helfer-Apps (iOS und Android):**
  - Auf dem eigenen, freigeschalteten Gerät lässt sich „Alarmierung empfangen“ einschalten. Die Karte „Alarmierung“ gibt Hinweise und löst einen Probealarm aus. Ein Band „Offener Alarm“ zeigt offene Alarme.
  - Die Alarmseite erscheint über allen anderen Fenstern und Dialogen. Sie zeigt Stichwort, Ort, Text und Zeit. Geantwortet wird mit „Komme“, „Komme in …“ (5, 10, 15 oder 30 min) oder „Komme nicht“.
  - Nach der Antwort meldet sich die App am Einsatz an, ohne Ziel. Die Ortung wird nur genutzt, wenn das Recht schon erteilt ist. Verbietet die Organisation die Ortung, folgt ein zweiter Versuch ohne. Bei vorübergehenden Fehlern gibt es „Erneut anmelden“.
  - Alarme kommen auch bei geschlossener App an, als Mitteilung mit Zustellmeldung, bei iOS mit Critical Alerts. Auf Android gibt es einen eigenen Alarmkanal mit Dauerton, Vollbild und „Alarm“ auf dem Sperrbildschirm. Der Empfang startet nach Neustart und Update wieder. Offene, unbeantwortete Alarme klingeln danach bewusst erneut.
  - Bei einem Wechsel der Heimat oder auf ein geteiltes Gerät sowie bei Entzug der Freischaltung wird die Alarmierung abgemeldet oder ausgeschaltet. Offene Alarme werden dann vergessen.

### Betrieb und Installation

- **Neukopplung derselben UHS:** Beim Koppeln eines Geräts derselben UHS werden vorgemerkte Einträge wieder übernommen. Der Fehler trat auf, seit jedes Gerätekonto eine eigene Speicherkennung trägt.
- **Altbestand wird nicht übernommen:** Ein neues Konto mit wiedervergebener ID übernimmt keine Vormerkungen und Entwürfe aus der Zeit vor seiner Anlage mehr.
- **iOS-App:** Die Webview-Datenspeicher je Server (u. a. Sitzungs-Cookie, Offline-Daten) werden aus iCloud- und Computer-Sicherungen ausgenommen. Das gilt bei jedem Start und bei jeder Rückkehr in den Vordergrund, auch im Simulator.

### Dokumentation

- Das Inhaltsverzeichnis der Doku-Kapitel zeigt „&“ wieder korrekt und nicht als „&amp;“.
- Kapitel zu Gefahren, Lagekarte, Lagebild, Ablösung, Stammdaten und Kartenausgaben wurden an die Neuerungen angepasst.

## [1.0.0-alpha.230](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.229...v1.0.0-alpha.230) (2026-12-10)

### Wichtige Änderungen

- **Datenmodell erweitert:** Meldungen speichern jetzt zusätzlich einen Ortstext neben der Koordinate. Dafür gehört zu diesem Release eine neue Datenbankmigration, die beim Update berücksichtigt werden muss.

### Meldungen und Lagemeldungen

- **Ortsfeld statt reinem Koordinatenfeld:** Beim Erfassen einer Lagemeldung, beim Übernehmen in die Lage und beim Bearbeiten der Lage-Angaben gibt es ein gemeinsames Ortsfeld. Es bietet Adresssuche, Koordinate und Platzieren einer Nadel auf der Karte.
- **Ortstext wird gespeichert:** Der Ort einer Lagemeldung bleibt als Text erhalten und wird in der Lage-Sicht angezeigt. Wird die Meldung aus der Lage genommen, wird der Ortstext wieder geleert. Eine Ortsänderung lässt die Lagemeldung als „gesehen“ bestehen.
- **Sprung „Auf Karte“:** Lagemeldungen zeigen in der Zeile ihren Ort und bieten einen direkten Sprung zur Karte.
- **Übernahme in die Lage:** Ortstext und Koordinate werden nur gemeinsam und nur dann gesetzt, wenn die Meldung noch keinen Ort hat. So erhält z. B. der Standort eines Einheitengeräts keinen fremden Ortstext.
- **Schwärzung:** Wird eine Meldung geschwärzt, wird auch ihr Ortstext entfernt, wie bereits der Lagetext.

### Dokumentation

- Das Kapitel zu Lagemeldungen beschreibt Ortsfeld, Sprung zur Karte und „gesehen“. Die Kapitelbilder zeigen die neuen Bedienelemente.

## [1.0.0-alpha.229](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.228...v1.0.0-alpha.229) (2026-12-10)

### Lagekarte

- Gefahrengebiete zeigen jetzt das taktische Zeichen der führenden Gefahr, also der schwersten im Gebiet. Das Zeichen steht mit dem Hinweis nach DV 102 über dem Gebiet.
- Die Plakette des Gebiets nennt Name, führende Gefahr, die Anzahl weiterer Gefahren (+n) und die Stufe.
- Das Zeichen ist reine Anzeige und nicht anklickbar. Es stört also die Bedienung der Karte nicht.
- Im Nachtmodus wird das Zeichen dunkel dargestellt.

### Gefahrengebiete

- Jedes Gefahrengebiet nennt seine Gefahrentypen. Sie werden aus der vorhandenen Gefahrenmatrix abgeleitet, schwerste zuerst. Bei gleicher Schwere gilt die Reihenfolge des Katalogs.
- Gebietsliste, Detailansicht und Vorschau zeigen das Zeichen der Gefahr.

### Kommunikation

- Die Versand-Anbindung zeigt das neue Feld „Letzte Übergabe“. Es nennt, wann der Ausgang zuletzt etwas über die Anbindung übergeben hat.
- Abschlüsse, die an einer Vorprüfung enden, zählen nicht als Übergabe. Das gilt auch dann, wenn früher schon ein Versuch stattgefunden hat. Solche Fälle sind überholte oder gespiegelte Meldungen sowie fehlende oder angehaltene Anbindungen.
- Dafür speichert die Datenbank künftig den Zeitpunkt des letzten Versuchs im Ausgang.

## [1.0.0-alpha.228](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.227...v1.0.0-alpha.228) (2026-12-10)

### Führung

- **Neuer Arbeitsmodus für Einsatztagebuch und Lagekarte:** Ein Schalter im Einsatzrahmen blendet alles aus, was beim reinen Arbeiten stört, und gibt mehr Platz für den Inhalt. Ausgeblendet werden Navigationsleiste, Modulpanel, Suche, Hilfe, Benutzermenü, Wortmarke und Ortspfad.
- **Wichtiges bleibt sichtbar:** Alarmzentrale, Verbindungsstatus, Uhr, Übungskennzeichnung, Alarmzone und die Bänder werden im Arbeitsmodus weiterhin angezeigt.
- **Einfacher Wechsel:** Mit „Arbeitsmodus verlassen“ als letztem Element der Kopfzeile kehren Sie zur gewohnten Ansicht zurück.
- **Modus bleibt erhalten:** Der Arbeitsmodus bleibt im Browser-Tab bestehen, auch nach dem Neuladen der Seite. Er gilt nur für den Einsatz, in dem er aktiviert wurde, und nicht für andere Einsätze.

### Einsatztagebuch

- Der Einsatztagebuch-Bereich bietet im Seitenkopf den Knopf „Arbeitsmodus“ (ab großen Bildschirmbreiten, als letzter Knopf der Reihe). Einträge lassen sich so ohne umgebenden Rahmen erfassen.

### Lagekarte

- Die Lagekarte bietet denselben Einstieg über den Knopf „Arbeitsmodus“ in ihrer Knopfreihe. Im Modus entfällt auch hier der Ortspfad.

### Bedienung

- **Sprungpalette:** Lagekarte und Einsatztagebuch erscheinen unter „Ansichten“ jeweils mit einem eigenen Eintrag für den Arbeitsmodus, sofern Sie Leserecht auf das Modul haben. Mit Strg/⌘ + Enter öffnet sich die Ansicht in einem neuen Tab.
- **Direkter Aufruf per Adresse:** Der Arbeitsmodus lässt sich auch über einen Link starten, zum Beispiel für einen zweiten Bildschirm.
- **Anwenderhilfe:** Die Kapitel zu Einsatztagebuch und Lagekarte enthalten nun eine Anleitung „Im Arbeitsmodus bearbeiten“.

## [1.0.0-alpha.227](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.226...v1.0.0-alpha.227) (2026-12-10)

### Wichtige Änderungen

- **Neue Datenbankmigration:** Dieses Release legt Tabellen für Helfergruppen, Helfer-Alarme, Empfänger und Push-Anmeldungen an. Die Migration läuft beim Start automatisch, danach ist ein Zurückgehen auf eine ältere Version nicht ohne Weiteres möglich. Vor dem Update sollte eine Sicherung erstellt werden.
- **Neues Recht für Helfer-Alarme:** Alarme auslösen, beenden und einsehen setzt das Einsatzrecht für Helfer voraus. Bestehende Rollen sollten daraufhin geprüft werden.
- **Neue Schnittstellen:** Helfergruppen, Helfer-Alarme sowie Push-Anmeldung und Live-Verbindung der Helfergeräte sind neu hinzugekommen.

### Kommunikation: Alarmierung über die Helfer-App

- **Helfergruppen:** Die Leitung legt Gruppen für Helfergeräte an und ordnet Geräte zu. Die Geräteliste zeigt die Gruppenzugehörigkeit.
- **Alarm auslösen:** Die Leitung alarmiert gewählte Gruppen. Vorab zeigt die Anwendung die Erreichbarkeit. Empfänger sind nur freigeschaltete Geräte der Organisation ohne laufende Kopplung und ohne offenen Alarm an diesem Einsatz.
- **Rückmeldung der Helfer:** Helfer antworten in der App mit „Komme“, „Komme in … Minuten“ oder „Komme nicht“. „Komme nicht“ beendet eine noch unbestätigte Kopplung. Beim Beitreten lässt sich ein Alarm verknüpfen.
- **Zustellung auf iOS und Android:**
  - iOS-Geräte erhalten den Alarm per Push. Die Stufe „kritisch“ wird nur mit Freigabe verwendet.
  - Android-Geräte halten eine Live-Verbindung zum Server und erhalten Alarm und Alarmende darüber. Bricht die Verbindung ab, verbindet sich die App neu.
- **Erinnerung:** iOS-Geräte ohne Antwort werden nach 2 und nach 5 Minuten erinnert, sofern der Alarm noch offen und das Gerät freigeschaltet ist.
- **Zustellnachweis und Probealarm:** Die Zustellung wird nachgewiesen. Ein gedrosselter Probealarm prüft die Erreichbarkeit eines Geräts.
- **Alarmende:** Die Leitung kann einen Alarm beenden. Er endet auch automatisch bei Einsatzabschluss, bei Führungswechsel und wenn ein Gerät gesperrt wird. Gesperrte Geräte verlieren zugleich ihre Push-Anmeldung. Die Geräte werden über das Ende informiert.
- **Übersicht:** Sie zeigt je Helfer, ob er dem Einsatz beigetreten ist („joined“). Das gilt nur, solange die Kopplung läuft. Sie bleibt auch an einem abgeschlossenen Einsatz einsehbar.
- **Gespiegelte Einsätze:** Alarme lassen sich nur dort auslösen, wo der Einsatz geführt wird. Auf einem Spiegel wird die Anfrage abgelehnt.

### Einsatztagebuch

- Das Auslösen und Beenden eines Helfer-Alarms wird automatisch im Einsatztagebuch vermerkt.
- Schließt die Leitung den Einsatz mit noch offenen Alarmen ab, trägt die Anwendung für jeden einen Eintrag mit den Zählungen der Rückmeldungen ein. Bei einem Führungswechsel entsteht kein solcher Eintrag.

### Verwaltung und Datenschutz

- Änderungen an Helfergruppen erscheinen im Verwaltungsprotokoll.
- Bei der Schwärzung eines Einsatzes wird der Alarmtext entfernt. Gruppen- und Empfängerdaten der Alarme sind in die Schwärzung einbezogen.
- Einsätze mit Helfer-Alarmen lassen sich vollständig löschen, auch beim Abräumen und beim Entfernen von Demo-Daten.

### Betrieb und Installation

- **Sicherheits-Update:** Die E-Mail-Komponente wurde auf eine Version aktualisiert, die bekannte Schwachstellen behebt. Dazu zählen Header- und SMTP-Injektion, ein möglicher Pfadausbruch beim Schreiben von Mails in Dateien und eine ineffiziente Zeilenende-Umwandlung. Betreiber mit E-Mail-Versand sollten dieses Update einspielen.

## [1.0.0-alpha.226](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.225...v1.0.0-alpha.226) (2026-12-10)

### Wichtige Änderungen

- **Datenmodell erweitert:** Der Transportstand einer Person trägt jetzt eine Zielklinik. Dafür gibt es eine neue Datenbankmigration. Die Zielklinik gehört zum Personenstamm, erzeugt keinen Eintrag im Einsatztagebuch und wird nicht über den Live-Kanal verteilt.
- **Seitenblick der Seite „Kräfte“ entfällt:** Alle bisherigen Wege dorthin öffnen jetzt den Arbeitsplatz der Einheit. Alte Links auf die Kräfteübersicht mit Einheitenangabe werden weitergeleitet.
- **Geänderte Sprungziele:** Die Hinweise „Rückmeldung überfällig“ und „Dienst zu lang“ (ohne laufende Schicht) springen jetzt in den Arbeitsplatz der Einheit.

### Betroffene

- **Neue Ansicht „Anmeldung“:** Sie zeigt alle angetroffenen Personen mit Transportstand und ohne Verbleib. Die Sortierung folgt der PZC-Dringlichkeit, dann der Priorität und der ältesten Sichtung. Das ist die vierte Ansicht neben den bisherigen.
- **Zielklinik erfassen:** Über „Ziel eintragen“ lässt sich die Zielklinik direkt in der Anmeldung setzen. Ohne Netzverbindung wird die Eingabe vorgemerkt.
- **Zielklinik überall sichtbar:** Patientenkopf und Verlauf zeigen sie an, und das Paneel „Transport festlegen“ übernimmt sie. Ein Stand, der nur eine Zielklinik enthält, gilt als Transport.
- **Verbleib „Transport“:** Das Ziel wird mit der Zielklinik vorbelegt. Wechselt man den Verbleib, entfällt die unveränderte Vorbelegung wieder.
- **Neuer Druck „Anmeldeliste“:** Der Kopf nennt Einsatz, Stand und PZC-Liste, sodass die Liste für die Leitstelle direkt verwendbar ist.

### Kräfte und Mittel

- **Ein einheitlicher Weg zur Einheit:** Name und Karte einer Einheit, „Ansehen“ an Ausfall- und Materialhinweisen, „Rückmeldung überfällig“, „Dienst zu lang“, der Kräfteverlauf und „Einheit aus Vorlage bilden“ führen alle in den Arbeitsplatz der Einheit. Ist ein Mittel angegeben, wählt der Arbeitsplatz den passenden Reiter und hebt die Zeile hervor.
- **Personen und „Ohne Einheit“:** Personen öffnen ihre eigene Ansicht. „Ohne Einheit“ öffnet die Frage „frei“ der Personalseite.
- **Mehr Funktionen im Arbeitsplatz:**
  - Hinweise mit Auswegen, etwa Desinfektion oder Rückmeldung erfassen
  - ein Feld für die Rückmeldung
  - der Handstatus einer Einheit ohne Fahrzeug als Feld oben
  - das Zeichen der Helfer-App
  - das Telefon im Reiter Besatzung

### Lage und Auswertung

- **Legende im Lagebild-Verlauf schaltbar:** Reihen lassen sich über die Legende aus- und einblenden. Ausgeblendete Reihen erscheinen durchgestrichen mit leerem Kästchen. Die letzte sichtbare Reihe bleibt immer eingeschaltet.
- **Auswertung folgt der Auswahl:** Skala, Säulen, Spitze, Ablesung und Aussage berücksichtigen nur sichtbare Anlässe. Die Aussage nennt die ausgeblendeten. Die Auswahl gilt nur lokal im jeweiligen Paneel.

### Dokumentation

- Das Kapitel zur Seite „Kräfte“ ist neu geschrieben. Es beschreibt Fragezeile, Tafel, die Ansichten Tafel · Personen · Verlauf, den Arbeitsplatz und das Umgliedern. Neu sind je ein Ablauf für Tafel und Arbeitsplatz am Tablet.
- Das Kapitel „Betroffene und Sichtung“ beschreibt die Anmeldung bei der Leitstelle, die Zielklinik und die Anmeldeliste. Auch „Stammdaten“ sowie „Drucken und Export“ sind ergänzt.
- Der Begriff „Kräfteübersicht“ ist in den übrigen Kapiteln durch „Kräfte“ ersetzt, außer im Lagebericht, wo die App das Wort noch zeigt.
- Mehrere Abbildungen sind neu erstellt, darunter neue Tablet-Bilder. Das Bild des Seitenblicks ist entfernt.

### Betrieb und Installation

- **Sicherheitsupdate:** Eine transitiv über die Passkey-Anmeldung eingebundene Kryptografie-Bibliothek wurde auf eine Version aktualisiert, die eine gemeldete Sicherheitslücke behebt.

## [1.0.0-alpha.225](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.224...v1.0.0-alpha.225) (2026-12-09)

### Kräfte und Mittel

- **Tafel am Tablet:** In den Dichten „Komfortabel“ und „Handschuh“ sowie auf mittelgroßen und größeren Bildschirmen gilt jetzt eine eigene Tablet-Darstellung.
  - Die Fragezeile zeigt „Wer ist frei“, „Ohne Rückmeldung“ und „Weitere Fragen“. Die übrigen vier Fragen öffnen sich dort als Blase.
  - Die Tafel rastet spaltenweise ein. Darunter zeigt eine Seitenmarke mit einem Strich je Spalte, wo man sich befindet.
  - Die Griffe behalten die Höhe der gewählten Dichte. Ziehen gibt es in dieser Darstellung nicht, stattdessen führt ein Menüweg zum Ziel.
- **Arbeitsplatz am Tablet:** Der Arbeitsplatz zeigt nur noch die Einheit selbst. Gliederung und Personen öffnen sich als Seitenblätter.
- **Tafel als Raster:** Die Spalten der Tafel sind jetzt so hoch wie ihr Inhalt. Bei langen Spalten bleibt der Spaltenkopf zuverlässig oben stehen und scrollt nicht mehr mit weg.

### Dokumentation

- Die Anleitung zu Tafel und Arbeitsplatz beschreibt jetzt auch die Dichten „Komfortabel“ und „Handschuh“. Passende Abbildungen für die Tablet-Darstellung folgen in einem späteren Release.

## [1.0.0-alpha.224](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.223...v1.0.0-alpha.224) (2026-12-09)

### Wichtige Änderungen

- **Datenbankmigration:** Beim Update wird die Tabelle der externen Stellen neu aufgebaut. Sie enthält jetzt zusätzlich die Felder „Fachrichtungen“ und „Ort“, die nur bei der Art „Krankenhaus“ zulässig sind.
- **Schnittstelle:** Neue Abfrage der Krankenhäuser eines Einsatzes im Modul Personen. Sie steht auch UHS- und Betreuungsstellen-Geräten zur Verfügung.
- **Prüfung der Eingaben:** Unbekannte oder zu viele Fachrichtungen sowie ein zu langer Ort werden abgelehnt. Fachrichtungen oder Ort an einer anderen Art als „Krankenhaus“ werden ebenfalls abgelehnt.

### Verwaltung

- Externe Stellen kennen jetzt die Art „Krankenhaus“. Dafür gibt es die Felder „Fachrichtungen“ und „Ort“. Zur Auswahl stehen die acht Fachrichtungen, die auch beim Transport verwendet werden.
- Die Stammdaten-Seite zeigt Fachrichtungen und Ort als eigene Spalten in der Tabelle.
- Der Hub verteilt Fachrichtungen und Ort an die angeschlossenen Geräte.

### Betroffene

- Beim Ziel eines Transports werden die aktiven Krankenhäuser der Organisation vorgeschlagen. Krankenhäuser, die zur Fachrichtung des Transports passen, stehen oben.
- Das Ziel lässt sich weiterhin frei eintippen. Gespeichert wird der angezeigte Text.
- Die Krankenhausliste steht auch offline zur Verfügung, auf dem Lagebild und auf dem UHS-Gerät.

### Dokumentation

- Die Anwenderdokumentation zu Stammdaten und Betroffenen wurde um die neuen Funktionen ergänzt.

## [1.0.0-alpha.223](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.222...v1.0.0-alpha.223) (2026-12-09)

### Wichtige Änderungen

- **Datenbankmigration:** Der Transportstand von Betroffenen wird um PZC-Felder erweitert (Rückmeldeindikation, Behandlungsdringlichkeit, zugehörige PZC-Liste, Kennzeichen „Dringlichkeit aus Sichtung übernommen“). Die Migration läuft beim ersten Start automatisch.
- **Strengere Prüfung durch den Server:** Der Server prüft PZC-Angaben gegen die für den Einsatz gültige PZC-Liste. Unbekannte Listen, Indikationen oder Dringlichkeiten werden abgelehnt. Eine Dringlichkeit, die die Liste für die gewählte Indikation nicht vorsieht, wird ebenfalls abgelehnt. Das betrifft auch Aufrufe über die Schnittstelle.

### Betroffene

- **PZC am Transport festlegen:** Im neuen Paneel „Transport festlegen“ wählen Sie die Rückmeldeindikation und die Behandlungsdringlichkeit.
  - Die Indikation ist durchsuchbar und gruppiert. Bereich und Fassung der Liste stehen darüber.
  - Die Dringlichkeit wählen Sie über ein Segment. Sie wird aus der Sichtungskategorie SK I–III vorbelegt und mit „aus Sichtung“ markiert. Dringlichkeiten, die die Liste für die Indikation nicht vorsieht, sind gesperrt.
- **PZC im Patientenkopf und auf dem Druckblatt:** Der Code steht in Festbreitenschrift mit Klartext daneben. Fehlende Angaben sind sichtbar als Lücken dargestellt. Fehlt das Alter, führt „+ Alter“ direkt in die Personendaten.
- **Betroffenenliste:** Neue Spalte „PZC“. Sie lässt sich in jedem Reiter ausblenden.
- **Alter:** Das Alter wird nicht gespeichert, sondern bei der Anzeige aus den Personendaten berechnet.

### Datenschutz

- Rückmeldeindikation und Behandlungsdringlichkeit gehören zur Kategorie „Behandlung“ und werden entsprechend geschwärzt. Sie erscheinen weder im Einsatztagebuch noch im Live-Kanal.

### Betrieb und Installation

- **Offline-Betrieb:** Die PZC-Listen werden lokal gespeichert und stehen auch ohne Internetverbindung zur Verfügung. Die PZC-Angaben zu einzelnen Betroffenen werden nicht auf der Platte gespeichert.
- **Gekoppelte Geräte:** Die PZC-Listen sind jetzt für alle gekoppelten Geräte verfügbar und müssen nicht mehr je Ansicht geladen werden. Die Listen sind für alle gleich und enthalten keine Personendaten.

## [1.0.0-alpha.222](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.221...v1.0.0-alpha.222) (2026-12-09)

### Wichtige Änderungen

- **Seite „Personal“ entfällt:** Die Personenliste ist jetzt die Ansicht „Personen“ auf der Seite Kräfte. Der Navigationseintrag „Personal“ ist weg, alte Links führen weiter dorthin. Freigabe und Rechte des Moduls Personal gelten unverändert.
- **Seite „Einheiten“ entfällt:** Links dorthin führen auf die Kräfte-Tafel. Ein alter Link auf eine einzelne Einheit öffnet deren Arbeitsplatz.
- **Material entnehmen und zurücklegen wird als einzelne Bewegung gebucht:** Bisher wurde der Gesamtstand überschrieben. Jetzt rechnet der Server mit der gebuchten Menge, sodass sich zwei Arbeitsplätze am selben Posten nicht mehr überschreiben. Mehr zu entnehmen als vorhanden oder mehr zurückzulegen als ausgegeben wird mit Hinweis auf den aktuellen Stand abgelehnt. Eine Buchung wird bei Wiederholung nicht doppelt gezählt.
- **Neue Datenbankmigrationen:** Material-Bewegungen, PZC-Liste je Organisation und Einsatz, Herkunftsmarken für Demo-Qualifikationen und Einheitenstatus sowie der gemerkte Zustand beim Entlassen einer Einheit. Vor dem Update ist eine Datensicherung ratsam.
- **PZC-Liste als Organisationseinstellung:** Der Hub verteilt sie mit den übrigen Stammdaten der Organisation. Eine neue Abfrage liefert alle verfügbaren Listen an jede angemeldete Person.

### Kräfte und Mittel

- **Neue Seite „Kräfte“:**
  - Eine Fragezeile mit sechs Fragen: Wer ist da, Wer ist frei, Ohne Rückmeldung, Ablösung fällig, Ausfall, Erwartet.
  - Eine Frage hebt die Treffer hervor und dämpft den Rest, ohne dass etwas springt.
  - Darunter steht die Tafel mit einer Spalte je Einsatzabschnitt.
  - Neue Einheiten erscheinen über eine Zuflussschleuse mit Sammelbanner.
- **Ansicht „Personen“:**
  - Sie zeigt Name, Qualifikation, Einsatzfunktion, Fahrzeug, Status und „Im Einsatz“.
  - Einheit, Abschnitt, Position, Träger, Ruhe und Bemerkung lassen sich einblenden.
  - Sie kann nach Einheit oder Abschnitt gruppiert, nach Qualifikation gefiltert und gedruckt werden.
  - Auf Tablets passen Einheit und Position ins Bild.
  - Ohne Freigabe Personal steht die Sperre mit Grund da. Das gilt auch für den Sprung vom Führungsmarker der Lagekarte.
  - Die Fragezeile filtert hier die Liste und bleibt beim Wechsel zwischen Tafel, Personen und Verlauf erhalten.
- **Arbeitsplatz der Einheit** in drei Spalten:
  - Links die Gliederung, in der Mitte die Einheit mit den Reitern Besatzung, Angaben, Material und Zeitachse, rechts die Personen mit Suche und Filtern.
  - Personen lassen sich per Klick oder Ziehen in die Einheit setzen.
  - Am Fuß stehen Untereinheit bilden, Ablösen, Auflösen und „Zur Tafel“.
  - Der Name einer Karte auf der Tafel öffnet den Arbeitsplatz, „Ansehen“ öffnet weiter den Seitenblick.
- **Einheit bilden und Aufgelöst:** „Einheit bilden“ öffnet den Dialog direkt auf der Seite Kräfte. Aufgelöste Einheiten stehen dort in einem eingeklappten Block „Aufgelöst“.
- **Umgliedern auf der Tafel:**
  - Per Menü (In Einheit …, Aus Einheit lösen, Abschnitt wechseln, Unterstellen unter …) oder durch Ziehen.
  - Eine Quittung am Fuß der Tafel nimmt den Schritt innerhalb von 10 Minuten zurück.
  - Sie weist darauf hin, wenn die Führung einer verlassenen Einheit endet. Diese kommt mit „Rückgängig“ nicht zurück.
  - Eine Person lässt sich in einem Schritt in Einheit und Fahrzeug setzen, mit einem Eintrag im Einsatztagebuch.
  - Schritte, die ein Fahrzeug verlassen, sind ohne Schreibrecht Fahrzeuge gesperrt.
- **Einheit entlassen mit Rückgängig:**
  - Über das ⋮ der Karte oder den Fuß des Arbeitsplatzes wird die ganze Einheit samt Untereinheiten entlassen. Vorher zeigt eine Vorschau Personal, Fahrzeuge und Material, auch die Beladung der Fahrzeuge.
  - Fehlt ein Recht, ist die Aktion mit Grund gesperrt. Haben sich die Mengen inzwischen geändert, wird nicht entlassen.
  - Die Einheiten werden nicht gelöscht, sondern aufgelöst. Im Einsatztagebuch entsteht ein Eintrag.
  - Die entlassende Person kann das einmal innerhalb von 10 Minuten zurücknehmen. Die Quittung nennt, was nicht zurückkam.
- **Material im Feld:**
  - Der neue Reiter „Material“ steht am UHS-Tablet, am UHS-Laptop und am Tablet des Bereitstellungsraums. Dort lässt sich Material entnehmen und zurücklegen, und der Gerätestatus lässt sich setzen und zurücknehmen.
  - Es funktioniert auch ohne Netz: Buchungen werden vorgemerkt und nach der Rückkehr genau einmal übertragen. Abgelehnte Buchungen stehen verständlich in der Wiederherstellung, etwa „Nicht gebucht: 3 × Rettungsdecke“.
  - UHS-Geräte sehen und buchen nur Material am eigenen Ort.
  - Am Bereitstellungsraum lässt sich Material an eine Einheit im selben Raum weitergeben, mit Menge, Schnellwerten, Ziel und „Danach“.
  - „Nachschub melden“ öffnet eine vorbelegte Meldung an die Einsatzleitung mit den angekreuzten Posten. Vorgeschlagen werden Posten mit höchstens 20 % Rest. Die Priorität ist „dringend“, es entsteht nie eine Nachforderung.
  - „Ausfall melden“ belegt Gerät und Status vor.
- **Rettungshunde:** Die Fachaufgabe „Rettungshunde“ ist an Einheit, Einheitenvorlage und im Inspector der Lagekarte wählbar und wird als „Orten, biologisch“ gezeichnet.

### Lagekarte

- Die Fachaufgabe „Rettungshunde“ steht im Inspector zur Auswahl (siehe Kräfte und Mittel).

### Betroffene

- **Kurzeingabe „>verm“:** Mit „>verm“ oder „>vermisst“ wird eine Person mit Status „vermisst“ angelegt, mit demselben Alarm „Vermisstenmeldung“ wie über „Vermisst melden“. Kombinationen mit Sichtung, Anlass, Maßnahme, „>entl“ oder „@UHS“ nennt die Zeile als Problem, ebenso Meldungen ohne jede Angabe zur Person. „Maske“ öffnet mit „>verm“ die Maske „Vermisst melden“.
- **Vorbelegung bleibt erhalten:** Angaben aus der Kurzeingabe unter „Weitere Angaben“, etwa Name oder Alter, gingen verloren und werden jetzt übernommen.
- **Vermisstenabgleich:** Er nennt jetzt die Registriernummer der anderen Person statt ihrer internen ID. Die Nummer führt zur anderen Person.
- **Verbleib „verstorben“:** Er beendet den Aufenthalt in der Unfallhilfsstelle. Der Platz geht auf „in Aufbereitung“, und das Einsatztagebuch nennt den Austritt „durch Verbleib verstorben“. Der Status bleibt unverändert, die Personenseite bietet wie bei Sichtung „tot“ den Hinweis „Auf ‚verstorben‘ setzen“.

### Verwaltung

- **PZC-Liste wählbar:** Die Rückmeldeindikationen des Patientenzuweisungscodes liegen als feste Listen vor: Bayern (gültig ab 06.12.2023) sowie Berlin, Brandenburg, Sachsen und Sachsen-Anhalt (Version 1.1). Gewählt wird je Organisation unter „Anzeige“ und je Einsatz unter „Allgemein“ im neuen Bereich „Patientenanmeldung“. Gilt der Einsatz, dann die Organisation, sonst die Vorgabe „ost-1.1“. Ist die Auswahl leer, nennt der Platzhalter die geltende Liste.
- **Übungslage „Starkregen“:**
  - Sie enthält jetzt eine Rettungshundegruppe mit drei Trupps (Fläche 1, Fläche 2, Mantrailing) im neuen Abschnitt „EA 4 Personensuche“, als Vorlage und im Einsatz.
  - Die Hundeführer tragen die Sparten-Qualifikation, die Einheiten ihr Qualifikationssoll. Ein Trupp steht auf „Suche“, einer auf „Pause“, einer am Einsatzort.
  - Der Demo-Import legt fehlende Qualifikationen und Einheitenstatus mit Demo-Marke an. „Entfernen“ löscht sie wieder, solange nichts sie nutzt. Gleichnamige aktive Einträge werden mitbenutzt, deaktivierte brechen den Import mit Fehler 422 ab.

### Dokumentation

- Die Anwenderdoku ist erweitert:
  - Rettungshundeteams führen
  - Material im Feld (UHS-Geräte, Bereitstellungsraum)
  - Umgliedern und Entlassen auf der Kräfte-Tafel
  - Fragezeile in der Ansicht „Personen“
  - Kurzeingabe „>verm“
  - Registriernummern im Vermisstenabgleich
  - Verbleib „verstorben“
  - PZC-Liste
- Zu den neuen Abläufen gibt es aktualisierte Bilder.

## [1.0.0-alpha.221](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.220...v1.0.0-alpha.221) (2026-12-09)

### Wichtige Änderungen

- **Neuer Aufrufparameter `--dokument-eingang-allow-http`:** Der Dokumenten-Eingang für Externe ist standardmäßig nur über HTTPS nutzbar. Ohne HTTPS bleibt der „QR-Code für Externe“ gesperrt, bis dieser Parameter gesetzt wird.
- **Rechtekatalog erweitert:** Lesen ist jetzt je Modul ein eigenes Recht, und im Modul Dokumente gibt es zusätzlich das Recht „Erfassen“. Bestehende Rollen und Abzüge werden beim Update um das Lesen ergänzt. In der Rechtematrix trägt die Spalte „Lesen“ bei Rollen auf dem alten Katalogstand die Marke „neu“. Neue Module bekommen eigene Rollen erst nach Bestätigung.
- **Datenbank:** Das Update bringt neue Migrationen für den Dokumenten-Eingang und die Leserechte mit.
- **Instanzkopplung:** Eine ältere Gegenstelle erhält Mitglieder mit eingeschränktem Lesen nicht. Beide Seiten sollten daher auf demselben Stand sein.

### Dokumente

- **Dokumenten-Eingang:** Die Mitarbeit legt Dateien über „In den Eingang legen“ vor der Dokumentenablage ab und sieht den Stand unter „Meine Eingänge“. Die Führung findet sie in der Fläche „Eingang (n)“ und übernimmt oder verwirft sie. Beim Übernehmen öffnet sich der Ablege-Dialog, vorbefüllt mit Herkunft und Hinweis.
- **Dateien von Externen annehmen:**
  - Über „QR-Code für Externe“ zeigt die Anzeige im Vollbild einen wechselnden Code mit Restzeit und der Liste des bisher Eingegangenen. Die Anzeige lässt sich schließen oder sperren.
  - Externe brauchen kein Konto. Sie scannen den Code und öffnen eine Seite, auf der sie Name, Stelle und Hinweis angeben und ein Foto aufnehmen oder Dateien wählen. Der Upload zeigt den Fortschritt je Datei.
  - Je Code sind höchstens 20 Dateien möglich.
  - Ein gültiger Code funktioniert auch von einer gesperrten Adresse aus. So werden nicht alle Handys hinter demselben Netzzugang ausgeschlossen, wenn einer Unfug treibt.
  - „Sperren“ der Anzeige und der Abschluss des Einsatzes treffen auch Uploads, die schon liefen.
  - Ist der Code gesperrt, weil HTTPS fehlt, steht der Grund sichtbar am Knopf.
- **ETB, Spiegel, Schwärzung und Speicherbelegung** berücksichtigen den Eingang.
- **Mitarbeit im Dokumenten-Eingang:** Die Mitarbeit kann im Modul Dokumente erfassen. Ihre Eigen-Sicht folgt dem Schreibrecht im Modul.
- Die Anwenderdokumentation enthält ein neues Kapitel „Dateien von Externen annehmen“.

### Rechte und Rollen

- **Lesen je Modul:** In eigenen Einsatzrollen lässt sich das Lesen je Modul abwählen. Eine Rolle ohne Lesen sieht das Modul weder in der Navigation noch auf Seiten, in Listen, im Live-Strom, im Druck oder in der Suche. Das ETB bleibt vollständig sichtbar. Die mitgelieferten Rollen behalten alle Rechte.
- Eine gesperrte Seite nennt: „Die eigene Rolle liest dieses Modul nicht“, und sagt, wer die Rolle ändern darf.
- Ändert sich ein Recht, werden laufende Live-Verbindungen beim Führer und am Spiegel geschlossen.
- **Gesperrte Knöpfe und Felder:** Wo ein Weg in ein anderes Modul schreibt, sind Knöpfe und Felder jetzt gesperrt, wenn der eigenen Rolle dort das Schreibrecht fehlt. Der Grund steht dabei. Bisher endeten solche Wege mit „403“ (keine Berechtigung). Die mitgelieferten Rollen bleiben unverändert. Das betrifft:
  - die Startliste der Einsatzvorbereitung: Offene Punkte ohne Recht am Ziel springen nicht mehr in die Erfassung.
  - Antrag stellen aus Bruchstellen: Jede Zeile prüft das Erfassungsrecht im Modul ihrer Antragsart. „Alle stellen“ erscheint nur, wenn mindestens zwei Zeilen stellbar sind.
  - die Kopplung von Geräten: Eine Ansicht mit mehr Rechten, als man selbst hat, ist in der Auswahl gesperrt. „Neuen Code ausstellen“ und „Verlängern“ fehlen an solchen Kopplungen.

### Kräfte und Mittel

- **Nachforderungen:** „Als Einheit übernehmen“, „In BR … eintragen“, „Als Material übernehmen“ und das Anlegen eines Raums setzen das Schreibrecht im jeweiligen Zielmodul voraus. Der Storno einer Übernahme, die aus einem Bereitstellungsraum bucht, braucht das Schreibrecht in Bereitstellungsräumen.
- **Disponieren und Einheit-Ansicht:** Ziel-Einheit und Ziel-Fahrzeug der Sammel-Disposition sind ohne Recht gesperrt. „Aus dem Stamm“, die Besatzungswege und neue Abschnitte in der Einheit-Ansicht prüfen das Recht im Modul der Kraft. „Abweisen“ einer unangemeldeten Einheit braucht das Schreibrecht in Fahrzeugen.
- **Einheit aus Vorlage:** Fahrzeuge, Personal und Material ohne Schreibrecht im jeweiligen Modul erscheinen wie eine gesperrte Freigabe. Wer die Seite nur liest, sieht weiter alle Zeilen.
- **Abruf aus dem Bereitstellungsraum:** Ziel-Abschnitt und Auftrag sind ohne Schreibrecht in Einheiten bzw. Aufträgen gesperrt.
- **Eintreffen buchen:** Neuanlagen brauchen Einheiten und Fahrzeuge. Bekannte Kräfte lassen sich weiter buchen.
- **Helfer bestätigen:**
  - „Als Kraft aufnehmen“ und „Aus Stammdaten“ sind gesperrt, wenn das Schreibrecht in Personal oder am Ziel fehlt. „Vorhandene Kraft“ und „Keine“ bleiben möglich.
  - „Alle bestätigen“ fehlt ohne Schreibrecht in Personal. Wartende Helfer, deren Ziel das Recht fehlt, warten weiter.
- **Unfallhilfsstelle (UHS):**
  - Bedarf anfordern an der Betreuungsstelle sowie Fehlmenge melden an der UHS erscheinen nur mit dem Zielrecht.
  - Zuordnen und Lösen im Materialreiter der UHS setzen das Schreibrecht in Material voraus.
  - Die Posten bleiben lesbar.

### Betroffene

- **Aufnehmen, Verlegen und Austragen:** Die Wege in die UHS erscheinen nur mit Schreibrecht in Unfallhilfsstellen. Das gilt für Liste, Patientenkopf und „UHS anlegen“.
- **Erfassung von Personen:**
  - „Versorgt von“ sperrt UHS ohne Recht, die Einheiten bleiben wählbar. `@UHS` in der Kurzeingabe und ein UHS-Auftrag nennen den Grund.
  - Auf dem Einheiten-Handy fehlt „Zur UHS“ ohne Recht. „RTW nötig“ wird ohne Erfassungsrecht in Meldungen zu „RTW über Funk“.
  - Beim Verbleib Notunterkunft ist die Betreuungsstelle ohne Schreibrecht in der Betreuung gesperrt, der Verbleib geht dann ohne Stelle.

### Führung

- **Ablösung (Vollzug):** Besatzungswechsel, „Abschnitt übergeben“, „Laut Plan“ (sobald die Vorlage Personen übernimmt) und die Räume unter „Danach“ sind ohne das Schreibrecht im Zielmodul gesperrt. Die Planung einer Ablösung bleibt an die Freigabe gebunden.
- **Schichtplan:**
  - Zeilen ohne Recht im Modul ihres Postens sind gesperrt. Ihre Blöcke bleiben lesbar, öffnen den Blockdialog aber nur lesend, mit Grund.
  - Das Personenfeld, die Seitenleiste und die Helferliste sperren auch ohne Schreibrecht in Personal.
  - Ohne dieses Recht fehlen „Block löschen“ an belegten Blöcken, der Wechsel aus dem Plan und „Schichtplan einlesen“.
  - Der Wechsel an einer UHS braucht zusätzlich das Schreibrecht in Unfallhilfsstellen.

### Meldungen und Einsatztagebuch

- Die Option „Lage in den Meldungseingang“ gibt es nur mit Schreibrecht in Meldungen, bei der ETB-Schnellerfassung und bei der Heraufstufung aus dem Chat. Bisher wurde das Recht im ETB geprüft, und der Server lehnte die Aktion ab.

### Bedienung

- **Lade-Zustand:** Das Zielrecht gilt als offen, solange der Einsatz noch lädt. Knöpfe sind dann nicht vorschnell gesperrt.
- **Wortlaut:** Die Grenze beim Koppeln heißt jetzt „mehr Rechte als die eigenen“ statt „mehr Rechte als Sie“.

## [1.0.0-alpha.220](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.219...v1.0.0-alpha.220) (2026-12-08)

### Wichtige Änderungen

- **Rechte statt Rollen im Einsatz:** Zugriffe im Einsatz richten sich jetzt nach einzelnen Rechten der Mitgliedschaft, nicht mehr nach dem Rollennamen. Die mitgelieferten Rollen Einsatzleitung, Führungspersonal, Mitarbeit und Beobachter verhalten sich unverändert. Die Datenbank wird um neue Tabellen und Spalten erweitert (Migrationen).
- **Geänderte Rechteprüfung bei Fachfunktionen:** Sprechgruppen, maßgeblicher Pegel und die Wahl der Lagekennzahl verlangen jetzt das Schreibrecht im jeweiligen Fachmodul. Bisher genügte das Schreibrecht in irgendeinem Modul. Eigene Rollen, die nur in einem anderen Modul schreiben dürfen, verlieren diese Möglichkeit.
- **Führungswechsel und Kopplung:** Installationen, die eigene Einsatzrollen noch nicht kennen, erhalten Mitgliedschaften nur mit der Grundstufe. Solange im Einsatz eine eigene Rolle vergeben ist, sind Übergabe, Abgabe per Code und eine wartende Anfrage der Führung an eine solche Installation gesperrt (Fehler 409).
- **Planung übernehmen:** Eine Planung lässt sich nur noch in einen **neuen** Einsatz übernehmen. Die Übernahme in einen laufenden Einsatz entfällt und wird von der Schnittstelle mit Fehler 400 abgelehnt. Die Antwort enthält das Feld für den bisherigen Einsatz nicht mehr. Einen Plan in einen laufenden Einsatz bringt man nur noch über die Mappe und „Schichtplan einlesen“.
- **Schnittstellen:** Unbekannte Rechte beim Speichern einer Einsatzrolle ergeben jetzt Fehler 400 statt 422. Die Rücknahme nach dem Entlassen braucht keinen mitgeschickten Vorzustand mehr. Neu sind Schnittstellen zum Kopieren einer Planung, zum Buchen des Eintreffens an einer Nachforderung und zum Bestätigen neuer Rechte.

### Führung und Rechte im Einsatz

- **Eigene Einsatzrollen:** Unter Verwaltung › Stammdaten › Einsatzrollen legen Administratoren eigene Rollen mit einer Rechtematrix an. Die Matrix regelt je Modul Erfassen und Schreiben (Lesen bleibt für alle Mitglieder offen) und enthält Rechte zur Führung des Einsatzes. Mitgelieferte Rollen sind gesperrt, lassen sich aber kopieren. Eigene Rollen dürfen nicht wie mitgelieferte heißen.
- **Zuweisen im Reiter „Zugriff“:** Die Rollenauswahl bietet nur Rollen an, deren Rechte in den eigenen Rechten liegen. Auch Zuweisen, Koppeln und Verlängern einer Gerätekopplung vergeben nie mehr Rechte, als man selbst hat. Ausgenommen ist die Organisationsverwaltung.
- **Rollenänderungen wirken sofort:** Ändert sich eine Rolle, werden die Mitgliedschaften laufender Einsätze nachgeführt, und im Einsatztagebuch erscheint je Einsatz ein Systemeintrag. Eine in einem laufenden Einsatz vergebene Rolle lässt sich nicht löschen. Der Dialog nennt die betroffenen Einsätze und verlinkt auf deren Reiter „Zugriff“.
- **Schutz der Verwaltung:** Die letzte aktive Person mit „Zugriff verwalten“ lässt sich weiterhin nicht entfernen oder herabstufen. Ein Warnkasten erscheint, wenn niemand Aktives dieses Recht trägt.
- **Neue Rechte erkennen:** Bringt ein Update neue Rechte, markiert die Seite sie mit „neu“ (an Modul, Kategorie, Recht und Gruppe). Ein Hinweis mit „Bestätigen“ quittiert den neuen Stand, und die Bestätigung steht im Zugangsprotokoll.
- **Oberfläche passt sich den Rechten an:** Knöpfe, die der Server ablehnen würde, erscheinen gesperrt mit Begründung. Das betrifft Registrieren an der Betreuungsstelle, Belegung in der UHS, Pegel, Lagekennzahl-Wahl, neue Sprechgruppen sowie „Zu ETB“ oder „Zu Auftrag“ im Chat. Querverbindungen in andere Module verlangen dort ebenfalls das Schreibrecht. Die „Hinzufügen“-Vorgabe wählt eine Rolle innerhalb der eigenen Rechte. Texte nennen das fehlende Recht statt einer Rolle.
- **Kopplung mehrerer Installationen:** Die Rechte eigener Rollen reisen mit der Mitgliedschaft zur gekoppelten Installation. Bestätigt eine Installation eine Übernahme durch ein Gegenüber ohne Rollenrechte, steht ein Vermerk zur Grundstufe im Verlauf der Führung. Eine wartende Führungsanfrage nennt bei Sperre den Grund, und „Übergeben“ ist dann gesperrt.
- **Sammelantrag bei Bruchstellen:** „Alle stellen“ prüft je Antragsart das Erfassungsrecht. Was die Person nicht erfassen darf, bleibt offen und erscheint mit Grund.

### Kräfte und Mittel

- **Erwartete Kräfte sichtbar:** Der neue Block „Erwartet“ zeigt in Kräfteübersicht, Einheiten und Fahrzeugen, welche Kräfte aus Nachforderungen noch unterwegs sind. Die Kachel „Zulauf“ führt direkt dorthin, und „Eintreffen buchen“ öffnet den Dialog zum Eintreffen.
- **Kräfteverlauf:** Die Kräfteübersicht hat neben Liste und Abschnitten die Darstellung „Verlauf“. Sie zeigt die Stärke über den gesamten Einsatz (alarmiert und vor Ort), je Einheit eine Zeile und die Ereignisse mit Stärke danach.
- **Rückgängig nach dem Entlassen:** Für Personal, Fahrzeuge und Material steht „Rückgängig · bis HH:MM“ für die volle Frist von zehn Minuten an der Zeile im Block „Entlassen“ bzw. „Aus dem Einsatz genommen“. Es steht außerdem im Paneel „Aus dem Einsatz“ der Personenansicht. Die Möglichkeit besteht nur für die Person, die entlassen hat. Bisher blieb der Hinweis nur Sekunden stehen.
- **Pausen bei der Ablösung:** Wer beim Beginn eines Pausenblocks schon den Status „Pause“ trägt, wird jetzt mitgenommen und bekommt am Ende den Status vor seiner Pause zurück. Ist dieser Status unbekannt, bleibt die Person in Pause und erscheint unter „Von Hand prüfen“ im Dialog und im Einsatztagebuch. Zuvor blieben diese Kräfte nach dem Pausenende fälschlich auf „Pause“.
- **Tablet:** Die Werkzeugzeile der Kräfteübersicht bleibt auch mit der dritten Darstellung einreihig, weil sich der Abschnittsfilter verkleinert.

### Nachforderungen, Aufträge und Befehle

- **Eintreffen und Verbleib in einem Schritt:** Der Dialog „Eintreffen“ an der Nachforderungskarte meldet das Eintreffen und übernimmt in einem Zug als Einheiten (mit Typ und Verbleib in Bereitstellungsraum oder Einsatzabschnitt), als Material (mit Ort) oder nur als Meldung. „Eintreffen melden“ gibt es jetzt auch im Zustand „Zugesagt“.
- **Automatisch eingetroffen:** Eine Buchung am Bereitstellungsraum setzt die Nachforderung auf „Eingetroffen“, sobald die angeforderte Anzahl erreicht ist (ohne Anzahl bei der ersten Kraft). Ersteller und S4 werden benachrichtigt. Der Material-Ort ist mit dem Ziel-Raum vorbelegt.
- **Vorgangs-Wasserfall:** Nachforderungen („Board | Verlauf“) und Einzelaufträge (Ansicht „Verlauf“) zeigen je Vorgang die Phasen auf einer Zeitachse und machen sichtbar, wo etwas hängt. Offene Phasen laufen gestrichelt bis jetzt. Angezeigt werden offene und in den letzten 12 Stunden abgeschlossene Vorgänge. Bei Aufträgen erscheinen fehlende Quittungen und der Stand der Helfer-App. Die Ablesung geht per Zeiger, Finger und Pfeiltasten.

### Vorplanung

- **Planung als Kopie anlegen:** Im Menü jeder Planung, auch einer bereits übernommenen, legt „Als Kopie anlegen“ eine neue offene Planung an. Sie enthält Kopf, Grenzwerte, Posten, Blöcke, Helfer, Einteilungen und Ablauf. Mit „Erster Tag“ verschiebt man Zeitraum, Blöcke und Programmpunkte um ganze Tage, die Uhrzeit in der Zone der Organisation bleibt erhalten.
- **Übernahme nur in neuen Einsatz:** Der Dialog zeigt den neuen Einsatz und die Vorlagenwahl statt der Zielwahl. Wurde eine Planung in den falschen Einsatz übernommen, gibt es einen Rückweg.

### Helfer-App

- **Einrichten ohne Kamera-Scan:** „Bild wählen“ liest den QR-Code aus einem Bildschirmfoto, auf der Seite „Heimat“ und am Scanner für den Einsatz-QR. Die Erkennung läuft auf dem Gerät, es wird nichts hochgeladen.
- **Adresse und Org-Code:** Der Dialog „Adresse eingeben“ hat ein freiwilliges zweites Feld „Org-Code“. Mit Code gilt die Eingabe wie der Org-QR. Die Stammdaten zeigen am Org-QR und im Druck Adresse und Org-Code zum Eintippen.

### Dokumentation und Betrieb

- Neues Anwenderkapitel „Sichtung mit der Helfer-App“ (Sichten, Übersicht, Senden an den Hub, Abgleich, Fristen).
- Betriebsdoku um den Abschnitt „Sichtung am Handy“ ergänzt, die Berechtigungen sind berichtigt (Kamera, Standort für den Fundort).
- Neue Vorlage für die Datenschutz-Folgenabschätzung zur Sichtung.
- Neues Kapitel „Einsatzrollen“. Die Kapitel zu Rechten im Einsatz, Einstellungen, Chat, Betroffenen, Meldebild, Stammdaten und Zugangsprotokoll nennen Rechte statt Rollen.
- Die Kapitel zu Kräfteübersicht, Personal, Fahrzeugen, Material, Nachforderung, Aufträgen und Bereitstellungsräumen sind auf den neuen Stand gebracht, die Bilder neu aufgenommen.

## [1.0.0-alpha.219](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.218...v1.0.0-alpha.219) (2026-12-08)

### Betrieb und Installation

**Ablaufverfolgung (Traces) per OpenTelemetry für Hub und Kartendienst**

Betreiber können den Weg einer Anfrage jetzt durch das System nachverfolgen. Das hilft bei der Suche nach Fehlern und Engpässen.

- **Nur auf Wunsch aktiv:** Die Ablaufverfolgung startet nur, wenn der Endpunkt über `OTEL_EXPORTER_OTLP_ENDPOINT` gesetzt ist. Die Daten gehen dann per OTLP über HTTP an diesen Endpunkt. Ohne die Variable wird nichts gesendet, und das Log bleibt wie bisher.
- **Anfragen:** Jede Anfrage erscheint als eigener Abschnitt der Ablaufverfolgung, benannt nach Methode und Route. Antworten ab Status 500 gelten als Fehler. Ein vom Aufrufer mitgegebener Ablaufkontext wird übernommen.
- **Hub und Kartendienst gemeinsam:** Ruft der Hub den Kartendienst auf, erscheinen beide Seiten in derselben Ablaufverfolgung.
- **Datenbank:** Datenbankzugriffe werden miterfasst, jedoch nur mit einer Kurzform der Anweisung.
- **Fehler im Log:** Fehlermeldungen im Log markieren den zugehörigen Abschnitt als fehlerhaft und fügen die Fehlerdetails an.
- **Eigene Abläufe:** Folgende Hintergrundvorgänge werden je Lauf eigenständig erfasst:
  - Sicherung
  - Aufbewahrung
  - KRITIS-Import
  - Adapter-Abruf
  - Zustellung von Ausgang und Webhooks
  - Cron-Läufe
  - Bau
- **Beim Beenden:** Noch ausstehende Daten werden vor dem Beenden gesendet.

**Log im JSON-Format**

Mit `LIFELINE_LOG_FORMAT=json` für den Hub bzw. `KS_LOG_FORMAT=json` für den Kartendienst schreibt das Log maschinenlesbare JSON-Zeilen. Diese enthalten Kennungen für Ablaufverfolgung und Abschnitt, sodass sich Logzeilen und Traces einander zuordnen lassen. Standard bleibt das bisherige Textformat.

**Dokumentation**

Die Betriebsdokumentation enthält eine neue Beschreibung zur Beobachtbarkeit. Das Runbook für den Kartendienst und die betreffenden Kapitel der Dokumentation sind ergänzt.

## [1.0.0-alpha.218](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.217...v1.0.0-alpha.218) (2026-12-08)

### Wichtige Änderungen

- **Neue Datenbankmigrationen:** Dieses Release bringt vier Migrationen (0433 bis 0436) für den Notweg, die Ordnung des Einsatztagebuchs, den Lesestand der Neuigkeiten und die gleitende Sitzung. Der bisherige Lesestand der Neuigkeiten wird dabei für jede bestehende Person übernommen.
- **Längere Anmeldung:** Das Sitzungs-Cookie einer Person lebt jetzt bis zur Höchstdauer von 30 Tagen statt 7 Tagen. Die Anmeldung gleitet bei Benutzung (siehe „Verwaltung“). Gerätesitzungen behalten 7 Tage und gleiten nicht.
- **Neuer Aufrufparameter `--passwort-leckpruefung`:** Er schaltet die Prüfung neuer Passwörter gegen einen Leckdienst ein. Häufige Passwörter werden auch ohne ihn immer abgelehnt.
- **Schnittstellen:**
  - Die ETB-Liste nimmt den Parameter `ordnung=zeit` an. Eine unbekannte Ordnung ergibt 400.
  - `/me` liefert zusätzlich `sitzung_endet_spaetestens`.
  - Für den Notweg gibt es eine neue Kandidaten-Route und eine neue Benachrichtigungsart.
- **Namen der Rechtestufe:** Nur die Bezeichnung in der Oberfläche ändert sich. Wire-Werte, Bezeichner und gespeicherte Schlüssel bleiben unverändert.

### Einsatztagebuch

- **Wahl der Ordnung:** Das Einsatztagebuch lässt sich wahlweise nach Nummer oder nach Ereigniszeit ordnen. Die Wahl gilt je Gerät.
  - Auf breiten Bildschirmen steht der Umschalter im Seitenkopf, auf kleinen im Menü „Weitere“ („Nach Nr. ordnen“ / „Nach Zeit ordnen“).
  - Ein Pfeil im Spaltenkopf zeigt die aktive Ordnung.
  - Der Druck ordnet weiterhin nach Nummer.
- **Nach Zeit:**
  - Jede ungelesene Zeile trägt die Marke „Neu“, nach derselben Zählung wie die Lesemarke. Eine Trennlinie gibt es in dieser Ordnung nicht.
  - Ein fremder Nachtrag, der weiter oben einsortiert wird, meldet sich als „Nachtrag weiter oben · zeigen“.
  - „Zeigen“ und „Zur Marke springen“ rollen zur passenden Zeile. Auch Sprünge außerhalb des geladenen Ausschnitts finden ihr Ziel.
  - Der eigene Eintrag rollt ans Ende oder wird hervorgehoben.
  - Ohne Netz steht nur eine zuvor geladene Ordnung zur Verfügung.
- **Korrekturen:**
  - Beim Wechsel der Ordnung springt die Ansicht zum Anfang der Zielordnung.
  - Am Ende stehend bleibt die Ansicht auch bei fremden Nachträgen unten.
  - Ein Sprung auf einen ausgeblendeten Systemeintrag blendet ihn ein.
  - Solange die eigene Benutzerkennung noch nicht geladen ist, erscheint keine falsche Marke „Neu“.
  - Der Fokus auf „zeigen“ friert die Zeitachse nicht mehr ein.
  - Die Abfrage nach Zeit ist über einen neuen Datenbankindex beschleunigt.

### Führung und Rechte

- **Rechtestufe „Einsatzverwaltung“:** Die oberste Rechtestufe im Einsatz heißt in der Oberfläche, in Servertexten und in der Dokumentation der öffentlichen API jetzt „Einsatzverwaltung“.
  - „Einsatzleitung“ meint nur noch die Person oder Funktion, die den Einsatz führt.
  - Die Fernmeldeskizze zum Bearbeiten der Einsatzdaten heißt jetzt „Einsatzdaten“.
- **Notweg zur Einsatzverwaltung:** Fällt die Einsatzverwaltung eines laufenden Einsatzes aus, kann ein System-Admin oder eine Führungskraft der Einsatz-Organisation im Reiter „Zugriff“ eine weitere Einsatzverwaltung bestimmen. Das geht auch bei aktiver Leitung.
  - Ein Grund ist Pflicht (bis 500 Zeichen).
  - Eine Kandidatenliste hilft bei der Auswahl.
  - Das Einsatztagebuch hält Person und Grund fest, ebenso das Protokoll der Administration.
  - Die bisherige Einsatzverwaltung erhält einen Hinweis, der nennt, wer sie bestimmt hat. Der Grund steht dort nicht. Der Hinweis ist in den Benachrichtigungs-Einstellungen einstellbar.
  - Der bisherige Weg „durch die Administration bestimmt“ entfällt.

### Verwaltung

- **Anmeldung gleitet:** Eine Anmeldung bleibt bei Benutzung bis zur Höchstdauer gültig. Der Leerlauf beträgt 7 Tage, die Höchstdauer 30 Tage.
  - Ab 24 Stunden vor dem Ende steht im Kopf, wann die Anmeldung endet.
  - Eine Stunde vorher fragt ein Hinweis einmal je Tab mit „Erneuern“ und „Später“.
  - „Erneuern“ zeigt die Anmeldung über der aktuellen Seite. Die Seite geht dabei nicht verloren.
  - Meldet sich dieselbe Person erneut an, läuft der Tab ohne Neuladen weiter. Eine andere Person lädt die Seite neu.
  - Jede Anmeldung ersetzt die bisherige Sitzung derselben Person. Andere Tabs übernehmen die erneuerte Sitzung.
  - Auf der Seite der App-Anmeldung erscheint der Erneuern-Hinweis nicht mehr doppelt.
- **App-Anmeldung:** Sie erbt die Höchstdauer der Browsersitzung. Endet diese in weniger als 24 Stunden, verlangt die Seite zuerst eine frische Anmeldung im Browser.
- **Passwörter:** Beim Wechsel im Profil und beim Festlegen nach einem Einmalpasswort lehnt das System häufige Passwörter anhand einer eingebetteten Liste immer ab (422).
  - Ist `--passwort-leckpruefung` aktiv, werden auch bekannt gewordene Passwörter abgelehnt.
  - Die Prüfung gegen den Leckdienst läuft per k-Anonymität.
  - Fällt die Leckprüfung aus, wird der Grund protokolliert.
- **Neuigkeiten:** Der Lesestand gilt jetzt je Person. Bisher nahm eine Person, die las, Karte und Punkt allen anderen weg. Ohne eigenen Eintrag gilt die zuletzt gestartete Version als gelesen.

### Betrieb und Installation

- Neuer Betriebsschalter `--passwort-leckpruefung` (siehe „Wichtige Änderungen“).
- Beim Update werden die Migrationen 0433 bis 0436 angewendet.

## [1.0.0-alpha.217](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.216...v1.0.0-alpha.217) (2026-12-08)

### Wichtige Änderungen

- **Ausrollen per Pull-Agent nur noch mit geprüften Abbildern:** Der Agent rollt ein Release nur noch aus, wenn es genau die drei Abbilder (Hub, Karten, Relais) enthält, jedes per Digest und mit Herkunftsnachweis. Releases ohne diese Angaben lassen sich nicht mehr per Agent ausrollen. Ein Rücksprung auf solche Releases geht nur von Hand.
- **Neue Datenbankmigrationen:** Das Release erweitert die Datenbank für Schäden, Anrufe am Informationstelefon, Erinnerungen und die Herkunft von Demo-Konten. Sie müssen beim Update mit eingespielt werden.
- **Schnittstellen erweitert:**
  - Das Anlegen von Schäden und die Anrufe am Informationstelefon nehmen jetzt optional eine Client-Kennung und die Erfassungszeit an. Wiederholte Sendungen mit derselben Kennung erzeugen keine Dubletten.
  - Das Erledigen und Quittieren von Erinnerungen nimmt optional einen Zeitpunkt an.
  - Ein anderer Abschluss oder ein Wiederöffnen einer Erinnerung nach einem vorgemerkten Abschluss wird mit Grund abgelehnt (422).
  - Neu ist eine schmale Route für Tier-Marker der Lagekarte.
- **Begriffe in der Oberfläche geändert:** Die Zeile „Was brennt“ heißt jetzt „Handlungsbedarf“. Der Begriff „Stab“ ist aus Oberfläche und Anwenderdokumentation entfernt. Das Lagebild für Externe nennt die Zusammenfassung des Lageberichts „Lagebericht“ statt „Lagemeldung“. Das Schnittstellenfeld und gespeicherte Schlüssel bleiben unverändert.
- **Rückmeldung per E-Mail:** Die Hilfe öffnet kein GitHub-Formular mehr, sondern verweist auf eine E-Mail-Adresse.

### Arbeiten ohne Netz

**Mehr Inhalte ohne Netz lesbar**
- Ohne Verbindung lesbar sind jetzt Gefahrenmatrix, Pegel, Wetter, Ablösung mit Schichtplan, Verpflegung, Sprechgruppen, Lagebesprechung, Fernmeldeskizze und offene Erinnerungen. Zahlen des Informationstelefons gehören ebenfalls dazu.
- Der Meldungseingang steht in festen Ansichten bereit: offene Meldungen je Richtung, Kennzahlen und überfällige Bestätigungen.
- Die Seite eines Bereitstellungsraums lässt sich nach einem Neuladen ohne Netz öffnen. Verlauf und erwartete Kräfte bleiben draußen.
- Die Tierebene der Lagekarte steht ohne Netz zur Verfügung. Das Kartenpaneel eines Tiers zeigt keine Zeile „Fundort“ mehr.
- Die eigene Führungsstelle und die Mitglieder werden gekürzt vorgehalten, also ohne Adresse, Verbindungen, Vermerke und Benutzernamen. Fehlende Angaben stehen als „nicht geladen“ da. Die Fernmeldeskizze und der Kommunikationsplan zeigen ohne Netz die Besetzung.
- Die PAT-Nummer bleibt auf dem Gerät. Die Palette findet Personen auch nach einem Start ohne Netz.
- Rufnummern von Helfern werden bewusst nicht auf das Gerät übernommen. Die Spalte „Telefon“ zeigt ohne Netz „nicht geladen“.
- Aus einem vorgehaltenen Stand werden Erinnerungen anhand der Uhrzeit auf der Seite als „fällig“ erkannt, auch ohne Netz. Pegel und Warnungen zeigen ohne Netz „veraltet“ mit ihrer Zeit.

**Neu ohne Netz vormerken und nachreichen**
- Anrufe am Informationstelefon werden vorgemerkt, mit „Nicht gesendet“ über dem Protokoll. Die Zählung in der Leiste entspricht der Warteschlange.
- Schäden lassen sich ohne Netz erfassen. Am Spiegel entstehen daraus Anträge. Vorgemerkte und beantragte Schäden stehen getrennt über der Liste und fließen nicht in Liste und Kennzahlen ein.
- Erinnerungen lassen sich ohne Netz als „Erledigt“ oder „Erübrigt“ vormerken, mit der Zeit des Klicks. Die Karte bleibt unter „Offen“ und trägt den Vermerk „vorgemerkt“. Ein Rückgängigmachen ist erst möglich, wenn der Server den Wechsel kennt.
- Abgelehnte Schaden-Anträge erscheinen im Hinweisband mit Art, Typ und Ort und mit dem Weg zur Erfassung auf der Schadenseite.

### Lage und Lagekarte

- Die Alarmzeile unter dem Seitenkopf von Überblick, Lagebild, Großbild und Lagemonitor heißt „Handlungsbedarf“. Im Ruhezustand zeigt sie „Kein akuter Handlungsbedarf“.
- Abgelaufene Wetterwarnungen stehen als eigene Gruppe „Abgelaufen“ im Warnpaneel, ohne Stufenfarbe und mit der Endzeit. Gezählt und im Seitenkopf, im Unwetter-Alarm und im Lagebericht berücksichtigt werden nur geltende und angekündigte Warnungen.

### Lageberichte und Lagebesprechung

- Das Paneel „Vorbereitung“ der Lagebesprechung bietet „Lagevortrag anlegen“ statt „In Lagebericht übernehmen“. Der Knopf legt einen Lagevortrag zur Information mit Startinhalt an. Die Vorbereitung speichert selbst nichts mehr.
- Im Lagebild für Externe heißt das Paneel „Lagebericht“, ebenso der Hinweis „nicht übertragen“ und die Stufe in den Einsatz-Einstellungen.

### Aufträge und Befehle

- Unter dem Umschalter „Einzelaufträge / Einsatzbefehle“ erklärt eine Fachzeile den gewählten Reiter. Dieselbe Zeile steht im Leerzustand beider Listen.

### Führung und Einsatzdaten

- Beim ersten Einsatzleiter wird „seit“ mit der Alarmzeit des Einsatzes vorbelegt, mit dem Hinweis „Vorschlag: Alarmzeit“. Liegt die Alarmzeit in der Zukunft, wird sie nicht vorgeschlagen, und ein Wechsel bleibt bei „jetzt“.
- Das Organigramm zeigt den Kasten „Sachgebiete“ statt „Stab“ und nennt S7, sobald ein Mitglied es trägt. Die erste Gruppe im Kommunikationsplan heißt „Führungsstelle und Führungsfunktionen“.

### Kräfte und Mittel

- Die Ablösung öffnet auf dem Schichtplan, sobald der Einsatz einen Plan mit mindestens einem Block hat, nicht mehr nur im Sanitätsdienst. Die Ansicht wird je Einsatz einmal festgelegt und springt nicht mehr um, wenn jemand anderes Blöcke anlegt oder löscht.

### Helfer-App

- Die Helfer-Apps für iOS und Android können eine Sichtung an den Hub senden („An Hub senden“):
  - Die Seite listet die Ziele auf, ein Band zeigt den Stand.
  - Das Senden läuft live im Vordergrund und lässt sich mit „Nicht mehr senden“ beenden.
  - Ohne Weg zum Hub löst sich die Verbindung, und die Frist läuft weiter.
- Von Hand beendetes Senden wird auf iOS neutral statt rot dargestellt.

### Übungslagen und Demo-Daten

- Die Lage „Stadtfest“ zeigt die Besonderheiten eines Sanitätsdienstes: Die Lagebild-Reihe „Sanitätsdienst“ ist gewählt, beide Streifen haben einen laufenden Schichtplan, und „Streife 1“ trägt einen Status von Hand. Die Besatzungen bleiben im Plan auf ihrer Streife, sodass auch Stunden nach dem Import keine Abweichungen gemeldet werden.

### Dokumentation und Hilfe

- Das Kapitel „Lageberichte“ erklärt die Begriffe Lagemeldung, Lagebericht, Lagevortrag und Vorbereitung. Die Kapitel „Aufträge und Befehle“ und „Demo-Daten“ sind erweitert, unter anderem um das Verhalten von „Neu importieren“ ohne Übungskonten.
- Alle Anwenderbilder wurden auf den erweiterten Übungslagen neu erzeugt, die Texte dazu angepasst. Der Einarbeitungs-Leitfaden ist neu erzeugt und ordnet das Kapitel „Fachebenen der Lagekarte“ ein. Das Schulungspaket „Am gekoppelten Gerät“ übt jetzt an der Lage Starkregen.
- Die Kapitel zur Arbeit ohne Netz und die Betriebsseite zu Endgeräten beschreiben, was auf dem Gerät liegt.

### Betrieb und Installation

- Eine Sicherheitsaktualisierung der JSON-Bibliothek des Servers (serde_json 1.0.157) schließt zwei veröffentlichte Schwachstellen-Meldungen.
- Die Hilfe „Rückmeldung geben“ zeigt die E-Mail-Adresse, einen Link „E-Mail schreiben“ mit vorbefülltem Betreff und Text sowie die Angaben zum Kopieren: Version, Oberfläche und Bereich. Das funktioniert auch auf gekoppelten Geräten. Die Anleitung nennt den E-Mail-Weg ausdrücklich auch für Sicherheitslücken.

## [1.0.0-alpha.216](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.215...v1.0.0-alpha.216) (2026-12-06)

### Wichtige Änderungen

- **Gekoppelte Geräte halten jetzt einen engen Stand ohne Netz.** Bisher hielt ein gekoppeltes Gerät nichts auf der Platte. Jetzt startet es nach einem Neustart ohne Netz aus seinem Stand und meldet sich selbst wieder an.
  - Die Frist beträgt höchstens 24 Stunden oder bis zum Ende der Kopplung, je nachdem, was früher eintritt. Verglichen wird mit der Serveruhr.
  - UHS-Tablet und UHS-Laptop halten die Patientenliste ihrer UHS. Die **Bildschirmsperre am Gerät ist dafür Pflicht**, die Kopplungsmaske weist darauf hin.
  - Beim Widerruf der Kopplung wird der Stand am Gerät gelöscht.
  - Lagemonitor und Helfer halten weiterhin nichts.
- **Neue Datenbankmigrationen:** Index für Chat-Anhänge, Verknüpfung von Meldung und Auftrag sowie die Marke für Übungskonten.
- **Schnittstellen erweitert:** Aufträge nennen ihre Meldung, Meldungen tragen den Verknüpfungsstatus. Neu sind außerdem Abrufe für Speicherbelegung und abgerufene Veranstaltungen sowie Bearbeiten und Entfernen von Sprechgruppen. Der Demo-Import nimmt den neuen Parameter „Übungskonten“ an.
- **Sperre des Push-Relais für iOS gilt nur noch 15 Minuten statt einen Tag.** Ein gesperrter Hub fragt alle 15 Minuten beim Relais nach. Der ELW springt nicht ein.
- **Anbindungen:** Die Rechte „Alarmmeldungen einliefern“ und „Positionen einliefern“ öffnen an einer Anbindung keinen Weg. Sie sind bei der Auswahl gesperrt und mit „(ohne Wirkung)“ markiert. Alarme und Positionen kommen über Einwurf-Zugänge.

### Einsatztagebuch und Zeiteingaben

- Liegt eine Ereigniszeit mehr als 60 Sekunden in der Zukunft, fragt die Anwendung einmal nach („Trotzdem speichern“). Das gilt für:
  - Einsatztagebuch und Meldungen
  - Aufträge
  - Infotelefon
  - Verpflegung
  - Ablösung
  - Lagebesprechung
  - Lagebericht (Rückfrage bei der Freigabe)
  - Alarmzeit
  - Fernmeldeskizze (gezeichnet am, DTG)
- Fristfelder erkennen eine knapp vergangene Zeit (bis 60 Minuten). Sie wird auf morgen gelegt und in Achtung angezeigt, etwa „morgen · in 23 h 51 min“.
- Läuft „Gültig bis“ eines Maschinenzugangs ab, wird die Freigabe sofort beendet und der Ablauf steht mit dem Zeitpunkt im Einsatztagebuch. Am Spiegel geht das Ende als Antrag an den Führer.

### Kräfte und Mittel

- Die Sicht „Braucht Aufmerksamkeit“ in der Kräfteübersicht zeigt jetzt auch „Dienst zu lang“ und „Ruhe zu kurz“, gleich eingestuft wie die Alarmzeile.
  - Der Hinweis führt über „Ablösung planen“ zur Schicht der Einheit.
- Ein Sprung auf eine Kraft, einen Posten oder ein Fahrzeug setzt sich gegen den gemerkten Filter durch. Verbirgt ein Filter der offenen Liste das Ziel, nennt eine Leiste das und bietet das Zurücksetzen an.
- Einheiten-Vorlagen sind an beiden Enden sichtbar:
  - Fahrzeug- und Personalseite zeigen ihre Vorlagen.
  - Die Materialliste hat die Spalte „Vorlagen“, die bei langen Einträgen umbricht.
  - In der Vorlage lassen sich Fahrzeug, Person und Material direkt anlegen.
- Der Block „Material“ an Fahrzeug und Bereitstellungsraum erscheint ohne Freigabe gesperrt mit Grund statt zu fehlen.
- Bereitstellungsräume und Nachforderungen zeigen einander:
  - Der Bereitstellungsraum listet erwartete Nachforderungen.
  - Die Liste hat die Spalte „Erwartet“.
  - Ein unbekannter Name unter „Wohin“ lässt sich als Bereitstellungsraum anlegen.
- Einsatzabschnitte: Einheiten lassen sich im Abschnitt hinzufügen und lösen, ein Abschnitt lässt sich direkt anlegen. „Einheit bilden“ fragt jetzt den Abschnitt.
- Das Organigramm bietet bei „n Einheiten ohne Führer“ den Ausweg „Einheitsführer eintragen“.
- Eine aufgelöste Einheit springt aus „Rückmeldung überfällig“ und „Dienst zu lang“ zur Einheit selbst statt in die Kräfteübersicht.
- Der Sammel-Sprung des Eingangsbands führt je nach Art auf die passende eingegrenzte Sicht. Beispiele sind überfällige Nachforderungen, fällige Erinnerungen und der Ablösungsplan.
- Der Kennzahl-Sprung am Handy behält Abschnitt und Träger.

### Meldungen, Aufträge und Befehle

- Eine Meldung lässt sich nachträglich mit einem bestehenden Auftrag verknüpfen und wieder lösen. Der Auftrag nennt seine Meldung.
- Einheit und Abschnitt zeigen ihre Aufträge.
- Die Empfänger eines Befehls (Abschnitt, Einheit) führen auf ihre Ansicht, auch im Verteiler von Befehl und Lagebericht.
  - Am gekoppelten Gerät gibt es diese Links nicht mehr, sie führten dort ins Leere.
- Die Kennzahlen „Unbearbeitet“ und „Bestätigung überfällig“ öffnen die Sicht auf genau die gezählten Meldungen.

### Betroffene und Betreuung

- Die UHS lässt sich direkt aus der Betroffenenliste setzen:
  - Stift an der Verbleib-Zelle
  - Zeilenmenü mit „In UHS aufnehmen“, „Verlegen“ und „Austragen“ (mit „Rückgängig“)
  - Platzwahl im Dialog
  - geplante UHS wählbar (werden beim Aufnehmen aktiviert)
  - „UHS anlegen“ mit Rückkehr zur Person
- Ohne Freigabe des Moduls Unfallhilfsstellen sind die UHS-Einträge gesperrt und nennen den Grund.
- In der Betreuungsübersicht führen „Voll/überbelegt“ und „Frei“ 0 auf die vollen Stellen.
- Helfer-App für iOS und Android: Erstehelfer sichten Patienten am Handy ohne Hub, Einsatz oder Einrichtung.
  - PAT-Nummer scannen oder eintippen, Kategorie antippen.
  - Es gibt Übersicht, Patientenverlauf, Nachsichtung, Notiz und Fundort.
  - „Sichtung beenden“ und „Als PDF teilen“ stehen zur Verfügung.
  - Die Daten liegen verschlüsselt auf dem Gerät und sind 72 Stunden gültig.

### Kommunikation

- Sprechgruppen lassen sich von beiden Seiten pflegen, in der Kanalbelegung und in der Fernmeldeskizze:
  - Teilnehmer hinzufügen und lösen (mit „Rückgängig“)
  - einsatzlokale Sprechgruppen bearbeiten und entfernen, das Entfernen erst, wenn sie keine Teilnehmer mehr haben
  - neue Sprechgruppen aus der Palette oder aus „Verbinden mit …“ anlegen
  - ohne Schreibrecht gesperrt mit Grund
- Der Lagemonitor bietet „Gerät abmelden …“ mit Rückfrage. Die Darstellung heißt dort wie überall „Hell / Dunkel / System“.

### Verwaltung und Anbindungen

- Neue Sektion „Speicher“ in den Einsatz-Einstellungen: Sie zeigt Belegung, Hinweisgrenze, Ablagen und größte Dateien mit „Öffnen“. Der Hinweis „Viel Speicher belegt“ führt jetzt dorthin. Einzelne Dokumente lassen sich per Link in der Ablage hervorheben.
- Anbindungen:
  - Die Freigabe privater Netze heißt überall „Ziel im lokalen Netz erlauben“.
  - Die Adapteransicht zeigt abgerufene Veranstaltungen mit Zeitraum, Art, Status, Ort und Veranstalter.
- Der Demo-Import kann Übungskonten (Führung, Mitarbeit) anlegen.
  - Die Einmalpasswörter erscheinen nur einmal in einem Dialog.
  - Beim Entfernen werden die Konten deaktiviert.
  - Ein wieder genommenes Konto wird vollständig zurückgesetzt.
- Die Übungslage Starkregen ist umfangreicher. Sie enthält jetzt:
  - Nachforderungen
  - eine Feldküche mit Verpflegung
  - Tierfälle
  - verortete Schäden
  - laufende Ablösungen
  - einen Einsatzort
  - Dabei werden keine überfälligen Vorwarnungen aus der Vergangenheit ausgelöst.

### Betrieb

- Das Kapitel „Ohne Netz“ enthält eine Tabelle, was je Modul offline geht und warum Übriges nicht.
- Betriebs- und Anwenderdokumentation nennen die Frist beim Geräteverlust und die Pflicht zur Bildschirmsperre.

## [1.0.0-alpha.215](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.214...v1.0.0-alpha.215) (2026-12-05)

### Wichtige Änderungen

- **Neuer Startschalter für den Review-Zugang der Helfer-App:** Mit `--review-zugang-code` (Umgebungsvariable `LIFELINE_REVIEW_ZUGANG_CODE`) hält der Server einen dauerhaften Testzugang. Ein Wert in falscher Form bricht den Start ab, ohne den Wert zu nennen. **Ohne den Schalter widerruft der Start jede bestehende Review-Einladung.** Der Store-Upload für iOS nutzt das Geheimnis `HELFER_REVIEW_ZUGANG`.
- **Datenbankmigrationen** (laufen beim Start automatisch):
  - Die Schichtlänge eines Postens in der Vorplanung ist nicht mehr auf 24 Stunden begrenzt, sondern auf bis zu 7 Tage.
  - Neue Spalte, die die vom Server gehaltene Review-Einladung markiert.
  - Der Standard-FMS-Status 0 heißt im Bestand jetzt „0 – Priorisierter Sprechwunsch“. Betroffen sind nur Zeilen mit unverändertem Namen. Umbenannte Status, Namenskollisionen und vom Hub verteilte Zeilen auf gekoppelten Instanzen bleiben unangetastet; Letztere erhalten den Namen über die Verteilung vom Hub.
- **Schnittstellen:**
  - Der Server nimmt Schichtblöcke über 24 Stunden an. Die bisherige Ablehnung entfällt.
  - Maßnahmen mit einem Zeitpunkt vor der Alarmzeit werden nicht mehr mit Fehler 400 abgewiesen. Abgewiesen wird nur ein Zeitpunkt in der Zukunft.
  - Planungszeiträume sind bis 366 Tage zulässig, bisher 14.
  - Die Meldungsliste kennt den Filter `bestaetigung_ueberfaellig=true`.
  - Die Vorhersage für Wetter & Pegel wird für 27 statt 24 Stunden abgerufen; das Datenformat bleibt gleich.
  - Neue Adressparameter für Sprungziele: `?nur=`, `?feld=`, `?meldung=`, `?kopplung=`. Bestehende Adressen funktionieren weiter.

### Führung und Lage

- **Alarmzeile grenzt auf die Betroffenen ein:** Ein Hinweis wie „1 Sofortmeldung“ öffnet die Zielseite jetzt mit genau den Einträgen, die der Zähler zählt. Das gilt für Meldungen (sofort, dringend, Bestätigung überfällig), überfällige Aufträge, fällige Erinnerungen, überfällige Nachforderungen und kritische Abschnitte.
  - Ein Band nennt die Eingrenzung und lässt sich zurücksetzen.
  - Ein einzelner Treffer ist hervorgehoben und wird ins Bild gerollt.
  - Bei kritischen Abschnitten zeigt die Gliederung nur diese und ihre übergeordneten Abschnitte, aufgeklappt.
- **„Öffnen“ an einem Eingang führt dorthin, wo gehandelt wird:**
  - Nachforderung: hervorgehobene Karte.
  - „In die Lage übernommen“: Zeile der Meldung in den Lagemeldungen.
  - „Kopplung läuft ab“: Gerät mit geöffnetem „Verlängern“.
  - „Führung angefragt“ und „Ungültige Übernahme der Führung“: Paneel „Führung“ der Einsatzdaten.
  - „Dienst zu lang“: laufende Schicht mit „Ablösung planen“ und „Schicht ändern“. Ohne Schicht öffnet sich der Seitenblick der Einheit in der Kräfteübersicht.

### Kräfte und Mittel

- **Schichten über 24 Stunden sind ungewöhnlich, nicht mehr gesperrt:**
  - Die Länge je Schicht und die Schichtlänge eines Postens gehen bis 7 Tage. Über 24 Stunden fragen Dialoge und Raster einmal nach („Trotzdem anlegen/ändern“ oder „Verwerfen“).
  - Das Ende eines Blocks nennt ab 24 Stunden den Tag.
  - Beim Einlesen eines Schichtplans erscheinen lange Schichten als Hinweis und bleiben übernehmbar.
- **FMS-Status 0** heißt im Standardkatalog „0 – Priorisierter Sprechwunsch“. Bestehende Tagebucheinträge behalten ihren Text.

### Kommunikation

- **Funkplan-Lücken springen aufs Feld:** Ein Treffer führt direkt zum Feld, in dem die Angabe fehlt (Sprechgruppen, Funkrufname, Telefon). Das Feld wird hervorgehoben und erhält den Fokus. Eine fehlende Gegenstelle führt zum Paneel „Führungsstelle“ der Einsatzdaten.
- **Dialog „Sprechgruppe zuordnen“:** Bei Lücken zu Sprechgruppen ohne Zuordnung oder mit nur einem Teilnehmer lassen sich mehrere Stellen in einem Zug zuordnen. Der Dialog zeigt die heutigen Teilnehmer. Lehnt der Server eine Stelle ab, bleibt der Dialog offen und die übrige Auswahl bestehen. Ohne Schreibrecht oder Verbindung ist er gesperrt und nennt den Grund.

### Betroffene

- **Maßnahme vor der Alarmzeit:** Das Paneel „Maßnahme erfassen“ fragt einmal nach („Trotzdem erfassen“), statt einen Fehler zu zeigen. Der Hinweis nennt die Alarmzeit und den Abstand dazu. Die Hinweiszeile ist immer vorhanden, damit ein Mausklick auf „Erfassen“ nicht verloren geht.

### Planung und Formulare

- **Vorplanung:** Zeiträume bis 366 Tage sind möglich. Über 14 Tagen fragen „Planung anlegen“ und der Kopf der Planung einmal nach. Beim Ändern fragt der Kopf nur, wenn sich der Zeitraum ändert.
- **Zeitraum über Monatsgrenzen:** Er wird mit Monat und Jahr dargestellt, damit er nicht mehr mehrdeutig erscheint.
- **Rückfrage bei Ungewöhnlichem in Formularen:** Der Grund steht am Feld, der erste Druck sendet nicht, der Knopf heißt danach „Trotzdem …“. Eine gehaltene Enter-Taste bestätigt die Rückfrage nicht.

### Wetter und Pegel

- **Kommendes zuerst:** Die Seite ist einspaltig. Reihenfolge: amtliche Warnungen, Vorhersage, Pegel, zuletzt die aktuellen Bedingungen als Band mit vier Kennzahlen.
- **Vorhersage als Tabelle:**
  - Sie besteht aus Drei-Stunden-Blöcken mit Balken für Regen und Böen.
  - Marken mit Wort zeigen erreichte Warnkriterien des DWD, etwa „Frost“ oder „Extrem heftiger Starkregen“.
  - Die Tabelle passt sich schmalen Bildschirmen an.
  - Zahl und Marke runden gleich; „−0,0“ erscheint nicht mehr.
  - Die Vorhersage reißt nach einem Stundenwechsel nicht mehr ab.
- **Warnungen:** Die DWD-Überschrift in Versalien steht im aufgeklappten Wortlaut. Der Warnzeitraum nennt den Tag an beiden Enden, wenn er über heute hinausreicht.
- **Pegel:** Die Verlaufskurve ist größer, mit Höhenlinien in Metern und einer Zeitachse in Sechs-Stunden-Schritten mit Tageswechsel.
- **Quellen:** Eine Zeile am Seitenende nennt die Datenbasis. Die einzelnen Paneelfüße entfallen.

### Helfer-App

- **Review-Zugang ohne Handbestätigung:** Der Server legt den Einsatz „App-Review (Testzugang)“ mit der Einheit „Review-Team“ und einer Einladung ohne Ablauf an und hält sie. Nach dem Einlösen bestätigt er die Anmeldung nach zwei Sekunden selbst und schickt 30 Sekunden später einen Beispielauftrag. Hat die Einsatzleitung bereits entschieden, tut der Server nichts. Wartende Anmeldungen holt er nach einem Neustart nach.
- **Schutz der Einladung:** Die Einladung des Review-Einsatzes lässt sich über die Oberfläche weder anlegen noch widerrufen (Fehler 409). Das Paneel „Helfer“ nennt dort stattdessen, dass der Server sie verwaltet und wie der Zugang abgeschaltet wird. Bei einem Codewechsel wird die Einladung mit dem alten Code widerrufen, auch wenn sich der neue nicht einrichten lässt.

### Betrieb und Installation

- **Review-Einsatz bleibt lokal:** Wie ein Demo-Einsatz wird er nicht an den Hub gespiegelt, auch nicht in Führungsakte, Archiv und Verwahrung. Das gilt auch nach Widerruf der Einladung.
- **Review-Einsatz ohne Dauerabgleich:** Er hält den Abgleich einer Instanzkopplung nicht im kurzen Takt.

## [1.0.0-alpha.214](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.213...v1.0.0-alpha.214) (2026-12-05)

### Wichtige Änderungen

- **Datenbank:** Drei neue Migrationen kommen hinzu. Sie speichern die Zeitstellen automatischer Einsatztagebuch-Einträge, die Schreibweise je Versand im Ausgang sowie Herkunft und Konto bei Sichtungen aus der Helfer-App. Ältere Versandeinträge ohne gespeicherte Schreibweise folgen weiter dem Einsatz.
- **Schnittstellen:** Die Excel-Mappen (Schichtplan, Planung) und die Schäden-CSV nehmen den Parameter `time_notation` (`taktisch` oder `datum_uhrzeit`) an. Fehlt er, gilt die Schreibweise des Einsatzes; ein unbekannter Wert wird mit 400 abgelehnt. Der Versand im Ausgang nimmt `time_notation` im Body entgegen.
- **Einsatzleiter „seit“ in der Zukunft:** Der Server lehnt das nicht mehr mit 422 ab, sondern nimmt es an. Die Oberfläche fragt vorher einmal nach.
- **Helfer-App:** Der Ablauf ist neu geschnitten (Einrichten, Zuhause, „Ich bin dabei“). „Abmelden“ heißt jetzt „Ich bin raus“, die Startseite entfällt. Die Vermittlung Hub → ELW setzt eine entsprechende Fähigkeit am Hub voraus. Das Einladen von Helfern geht jetzt ohne „Ortung im Einsatz“.
- **Bedienoberfläche:** Die Kategorienleiste ist 90 statt 64 px breit und zeigt die Namen ausgeschrieben. Das ändert die Spaltenbreiten einiger Tabellen.

### Einsatztagebuch und Zeiten

- Eine Uhrzeit bis 60 Minuten voraus bleibt in Zeitfeldern heute und fällt nicht mehr still auf gestern, Vormonat oder Vorjahr zurück. Weiter voraus gilt wie bisher die Rückfalllogik.
- Liegt ein Ereignis in der Zukunft, steht der Abstand („in 10 min“) in Achtungsfarbe neben der Eingabe. Felder mit harter Zukunftsgrenze nehmen keine getippte Zeit mehr an, die mehr als 5 Minuten voraus liegt, auch nicht „+30“.
- Im Einsatztagebuch fragt „Trotzdem erfassen“ jetzt auch bei einer bloßen Uhrzeit knapp voraus nach. „Vermisst seit“ nennt die Zukunft nur einmal.
- Ungewöhnliches wird mit Rückfrage zugelassen statt verboten:
  - Zukunftszeiten im Einsatztagebuch
  - Einsatzleiter „seit“ in der Zukunft
  - die Verpflegungsausgabe bei vergangenem Zeitfenster („Trotzdem zählen“)
- Zeitfelder, Kalender-Uhrzeit, „Zeitraum“ und LB-Bezüge folgen der gewählten Zeitdarstellung. Unter „Datum und Uhrzeit“ stehen nicht mehr zwei Schreibweisen auf einem Schirm.
- Automatische Einträge im Einsatztagebuch und Benachrichtigungen zeigen ihre Zeiten am Schirm in der Schreibweise des Geräts. Die Vorwarnung zum Ablauf einer Helfer-Anmeldung nennt das Ende nicht mehr als UTC-Rohwert.
- Die Uhr in der Kopfzeile geht nach der Serveruhr. Weicht das Gerät um mehr als eine Minute ab, zeigt eine Marke „GERÄT +5 MIN“. Datenstand, Druckköpfe, Dateinamen, Lageberichte und weitere Anzeigen rechnen ebenfalls nach der Serveruhr.

### Druck, Export und Ausgang

- Die Schreibweise der Zeiten ist wählbar: „Taktisch“ oder „Datum und Uhrzeit“. Vorgabe ist die des Einsatzes, die Einstellung des Geräts gilt dort nie.
- Das gilt für Druckansichten (Wahl am Pfeil von „Drucken / als PDF“), Lageplan-Anlage, Fernmeldeskizze, Excel, Schäden-CSV, Einsatzakte und den Dialog „Senden“.
- Nach einer Matrix-Sperre wartet der Ausgang bis zum Ende der Sperre, auch bei knapp berechneter Wartezeit.

### Kräfte und Mittel

- Der Abschnittsfilter der Kräfteübersicht schließt Unterabschnitte ein, also dieselben Einheiten, die die Abschnittskarte im Überblick zählt. Ein Unterabschnitt bleibt einzeln wählbar.
- Die Kennzahlen „ohne Auftrag“ und „nicht einsatzbereit“ führen auf die entsprechend eingegrenzte Liste.
- „Ohne Leiter“ hat einen Ausweg: „Leiter eintragen“ in der Gliederung und „Abschnittsleiter eintragen“ im Organigramm öffnen das Leiterfeld direkt.
- Material: Der Status eines Postens ist im Seitenblick wählbar. Am Hinweis „Desinfektion nötig“ steht „Desinfektion erfassen“, mit Quittung und „Rückgängig“.
- Fahrzeuge ohne erfasste Besatzung tragen „Besatzung erfassen ›“. Auch „Besatzung nicht erfasst“ in der Fahrzeugliste führt zur Eingabe.
- Verknüpfungen sind an beiden Enden sichtbar und änderbar:
  - Einheit, Fahrzeug, Abschnitt, Material-Ort, Besatzung, Auftragsempfänger, UHS und Nachforderungsziel sind Links.
  - Findet eine Auswahl einen getippten Namen nicht, legt sie das Ziel direkt an.
- Wörter wie „Einheit“, „Fahrzeug“, „Material“ und „Personal“ sind ausgeschrieben. Die Kürzeltabelle kennt neu „EL“ und „S1–S7“.
- Behoben: Beim Laden der Fahrzeugliste erschien eine Fehlermeldung durch einen geschlossenen Besatzungs-Dialog.

### Betreuung und Verpflegung

- Das Zeitfenster der Verpflegung ist verdichtet:
  - Die Karte zeigt Ist je Stelle und Sonderkost, genau ein „Ausgabe öffnen“ und die Buchungen in einer Klappe.
  - „Bedarf“ ersetzt „Soll“, „Ohne Ausgabe“ / „Mit Ausgabe“ ersetzen „(noch nicht) verpflegt“.
- Die Ausgabeansicht hat eine Zählwelt: Empfänger werden nur über die Auswahl oben gewählt, die Sammelzeile zeigt „nichts gezählt“, „n EP gezählt · noch nicht gebucht“ oder „n EP gebucht“. Am Handy stehen drei Kennzahlen je Zeile.

### Führung und Lagebild

- Die roten Gründe einer Abschnittszeile im Überblick (Ausfall, Rückmeldung überfällig, keine Rückmeldung) führen in die eingegrenzte Kräfteübersicht. Ohne Zugriff darauf bleiben sie Text.
- Kennzahlen führen auf das Gezählte statt aufs Modul:
  - „Vermisste“ öffnet die Betroffenen mit dem Status „Vermisst“.
  - „Verbleib offen“ öffnet die Lückenliste.
  - „Schäden offen“ öffnet die Sicht „Offen“.
  - „Einheiten verfügbar“ öffnet die Kräfteübersicht in der Sicht „Frei“.
  - „Offene Rückrufe“ im Informationstelefon führt auf deren Sicht.
  - Bei 0 bleibt alles wie bisher.

### Kommunikation

- Die Zähler von Chat und Ablösung führen auf das Gezählte. Der Chat öffnet den obersten Kanal mit Ungelesenem, die Ablösung bei fälligen Schichten die Ansicht „Laufend“.
- Das iOS-Push-Band führt per „Kommunikationsplan“ zu den Erreichbarkeiten. Ohne Zugriff auf das Fernmeldewesen ist der Sprung mit Grund gesperrt.

### Betroffene

- Der Seitenkopf klebt nicht mehr, solange „Verletzung markieren“ offen ist. So bleibt die Wahl der Art im Bild.
- Sichtungen aus der Helfer-App erscheinen im Verlauf der Person.

### Helfer-App

- **Einrichten und Zuhause:** Es gibt neue Seiten für Willkommen, Heimat (Org-QR, Adresse oder Einsatz-QR), Profil und Zuhause. Das Zuhause zeigt die Freischaltung und die laufenden Einsätze. Ein Einsatz-QR funktioniert auch vor dem Einrichten.
- **„Ich bin dabei“:** Das Blatt führt zu Profil, Ziel und der Ortungswunsch-Einwilligung („Mich orten lassen“). Ohne diesen Wunsch erfolgt keine Ortung. „Ich bin raus“ führt direkt nach Zuhause.
- **Sichtungen und Vermittlung:**
  - Der Hub nimmt Sichtungen aus der Helfer-App an.
  - Eine Bestätigung am Hub gilt sofort, Person und Ziel werden nachgetragen.
  - Der Hub räumt widerrufene Kopplungen aus dem Ausgang und begrenzt Meldungen je Kennung.
  - Der ELW quittiert nur fachliche Ablehnungen.
- **Android:** Ein Keystore-Fehler beim Speichern lässt die App nicht mehr abstürzen. Schließen und Zurück sind gesperrt, solange eine Anmeldung läuft.
- **iOS:** Die Abfrage startet nach jeder neuen Kopplung neu. Eine Heimat ohne Schlüssel gilt nicht mehr als freigeschaltet.
- Beide Plattformen zeigen dieselben Texte und Hinweise.

### Betrieb und Installation

- Die Helfer-APK hängt wieder am Release. Das Release der Vorversion alpha.212 bleibt ohne Helfer-APK.
- Die Website-Seite „Helfer-App“ zeigt den App Store, sobald der Link gesetzt ist. Vorher bleibt sie wie bisher.
- Die Datenschutz-Folgenabschätzung, Betriebsdokumentation, Store-Texte und Anwenderdokumentation sind für die neue Helfer-App und die Schreibweisen aktualisiert. Die Löschung unbenutzter Helfergeräte nach 12 Monaten ist als noch nicht umgesetzt vermerkt.

## [1.0.0-alpha.213](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.212...v1.0.0-alpha.213) (2026-12-04)

### Wichtige Änderungen

- **Datenbankmigrationen:** Dieses Release enthält zwei Migrationen für neue Hinweisarten. Bitte vor dem Update eine Datensicherung anlegen.
- **Neue Einstellung:** Die Schwelle für die Wartezeit im Bereitstellungsraum ist unter Einsatz › Org einstellbar (Vorgabe: 120 Minuten).
- **Ablösung und Schichtplan neu geordnet:**
  - Vorgaben zur Ablösung gibt es nur noch unter Einstellungen › Ablösung.
  - „Rhythmus“ heißt jetzt „Schichtlänge“, auch im Einsatztagebuch.
  - „Schicht beginnen“ entfällt im Schichtplan.

### Hinweise und Benachrichtigungen

- **Stille Grenzen melden sich:** Folgende Situationen erzeugen jetzt einen Hinweis im Eingang oder färben die Anzeige ein. Einen neuen Alarm lösen sie nicht aus.
  - Rückmeldefrist überschritten. Sie zählt jetzt ab dem Eintreffen der Einheit.
  - Dienst zu lang.
  - Zu lange Wartezeit im Bereitstellungsraum.
  - Überfällige Nachforderung.
  - Planwechsel an UHS und Pause.
  - Ablauf der Gerätekopplung.
- **Nachforderung:** Wird eine Nachforderung abgesetzt, meldet das System dies an S4, außer S4 setzt sie selbst ab.
- **Alarmzeile:** Gesperrte Module nennt sie gedämpft als „ohne …“.
- **Erinnerungen:** Eine Erinnerung an eine unbesetzte Funktion geht an die Erstellerin bzw. den Ersteller. Darf diese Person nicht schreiben, geht sie an die Einsatzleitung.
- **Lagemonitor:** Der Alarmblock unterscheidet „Dienst zu lang“ und „Ruhe zu kurz“. „Dienst“ ist als eigene Quelle ausblendbar.

### Aufträge und Befehle

- Aufträge an eine Einheit, einen Abschnitt oder ein Fahrzeug erreichen deren Führung, beim Erteilen wie bei „überfällig“. Das sind Einheitsführer, Abschnittsleiter oder der Führer der Einheit des Fahrzeugs.
- Empfänger ohne Konto, also externe oder frei getippte Funktionen, tragen den Hinweis „ohne Zustellung“.

### Kräfte und Mittel

- **Hinweis mit Ausweg:** „Keine Rückmeldung“ und „Rückmeldung überfällig“ bieten die Handlung direkt an.
  - Der Wert in der Spalte „Rückmeldung“ öffnet die vorbelegte Erfassung.
  - Der Seitenblick der Einheit bietet „Rückmeldung erfassen“ an. Fehlt das Recht, ist die Funktion gesperrt und nennt den Grund.
- Der Eingang „Rückmeldung überfällig“ öffnet die Kräfteübersicht mit dem Seitenblick der Einheit. Ist die Kräfteübersicht ausgeblendet, springt er zur Einheit.
- **Abruf-Ton am Bereitstellungsraum:** Das Tablet vibriert bei einem neuen Abruf kurz und spielt einen dezenten Ton. Die Zeile bleibt unter „Abgerufen“ hervorgehoben, bis sie angetippt wird. Beim Laden bereits abgerufene und eigene Abrufe bleiben still.
- **Helfer im Seitenblick:** Personen mit aktiver Helfer-App tragen ein Zeichen am Namen und ihre Telefonnummer als Anruf-Link. Ohne Nummer steht dort „kein Telefon“. Die Daten werden nur der Einsatzleitung angezeigt.

### Ablösung und Schichtplan

- Die Karte nennt genau eine Planung des nächsten Wechsels: erst die ausdrückliche Planung, dann der Schichtplan, dann Schichtlänge oder Wechselzeit. Sieht der Plan trotz Planung noch Personen vor, erscheint ein Hinweis mit „Planung aufheben“. Eine Ablehnung wird an der Karte gemeldet.
- Eine feste Wechselzeit erscheint als Uhrzeit („Wechselzeit 1800 (Einsatz)“), nie als Dauer.
- Einstufung und „Ablösung vollziehen“ stehen nur dann prominent da, wenn die Ablösung ansteht. Sonst liegt die Funktion im Menü ⋮.
- Neues Paneel „Schichtlänge je Abschnitt“ unter Einstellungen › Ablösung. „Vorgaben“ ist ein Nebenweg der Seite.
- Der Schichtplan hat einen kompakten Kopf mit „Block anlegen“ und „Mehr“ (Blöcke erzeugen, Schichtplan einlesen) und eine einzeilige Wechselleiste.
- Kurze Blöcke zeigen nur „1600 · 1“ und führen das Ampelwort in eigener Zeile. Die Farbe steht nie allein.
- „Nicht am Posten“ führt im Block-Dialog direkt in den Vollzug der offenen Ablösung.
- Die Leiste „Personen“ ist auf Tablets standardmäßig zugeklappt.

### Betroffene

- Der Kopf passt in eine Zeile: „Betroffene erfassen“, „Vermisst melden“, weitere Wege hinter ⋮.
- Die Kurzeingabe ist die erste Zeile der Liste. Am Handy und in Touch-Ansichten gibt es nur die Maske, die das bereits Getippte übernimmt.
- Der Entwurf der Kurzeingabe bleibt je Einsatz über Reiter- und Ansichtswechsel erhalten, und der Fokus kehrt nach dem Erfassen ins Feld zurück.
- Die Spaltenvorgabe gilt je Statusreiter, der Status steht als Marke am Namen. Der Zustand ist einzeilig, ein leerer Verbleib erscheint als „offen“, der gelbe Zeilengrund entfällt. In der Karte erscheint der Status nur noch als Marke am Namen.
- Das Sichtungsraster zeigt Bahnen je Kategorie mit neuer Karte.
- Im Patientenkopf gibt es einen einheitlichen Aktionsstil. Leere Angaben stehen gesammelt in der Zeile „Ohne Angabe“ und verschieben sich nach dem Speichern ins Raster, der Fokus folgt. Die rechte Spalte erscheint nur mit Inhalt, und „Austragen“ ist nicht mehr rot.

### Helfer-App und Verwaltung

- **Helfergeräte in den Stammdaten:** Die Seite zeigt Beantragt, Freigeschaltet und Gesperrt.
  - Geräte lassen sich freischalten, ablehnen, sperren, wieder freischalten und entfernen.
  - Der Org-QR lässt sich erstellen, ersetzen und widerrufen. Gezeigt werden QR, Code und „Drucken …“ erst danach, mit „gültig seit“.
  - Das Verwaltungsmenü zeigt die Zahl beantragter Geräte.
- **Selbstanmeldung:** Im Einsatz gibt es unter Geräte › Helfer den Schalter „Selbstanmeldung aus der App“. Wartende Helfer erscheinen mit Qualifikationen, Telefon, Wunschziel und Ortungswunsch. Angemeldete Helfer mit aufgenommener Kraft tragen die Marke „Kraft“.
- **Alle bestätigen:** Die Funktion gibt es ab zwei Wartenden. Abgelehnte Personen bleiben wartend, und die Zahl der nicht Bestätigten wird angezeigt. Wartende mit gleichnamiger Kraft im Einsatz bleiben ebenfalls wartend.
- **Dialog „Helfer bestätigen“:** Er bietet eine Kraftwahl: als Kraft aufnehmen, vorhandene Kraft, aus Stammdaten oder keine. Bei gleichnamiger Kraft im Einsatz wird diese vorgeschlagen. Außerdem lassen sich Ziel und Ortungsgerät wählen. Der Dialog startet bei jedem Öffnen frisch und übernimmt nicht mehr das Ziel des zuvor geöffneten Helfers.
- **Gespiegelte Einsätze:** Der Spiegel zeigt „entscheidet <ELW>“ und „wartet am ELW“. Ohne Vermittlung steht dort „nur vor Ort per QR“.

### Einsatzabschluss

- Der Abschlussdialog nennt unter „Aufbewahrung“ die Frist, die der Abschluss ergibt, oder „ohne Frist“ mit „Frist eintragen“.
- Bleibt der Einsatz ohne Aufbewahrungsfrist, erhalten die System-Admins der Organisation den Eingang „Einsatz ohne Aufbewahrungsfrist“. Er erledigt sich, sobald eine Frist gesetzt oder der Einsatz wiedergeöffnet wird.

## [1.0.0-alpha.212](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.211...v1.0.0-alpha.212) (2026-12-03)

### Wichtige Änderungen

- **Herkunftsprüfung für Browseranfragen:** Schreibende Anfragen von fremden Webseiten werden jetzt abgewiesen, bevor sie verarbeitet werden. Auch lesende Aufrufe mit Wirkung funktionieren nur noch aus der eigenen Oberfläche. Wer Lifeline Hub hinter einem Reverse-Proxy betreibt, sollte prüfen, dass der Host korrekt weitergereicht wird. Eigene Skripte, die solche Routen aus anderen Seiten ansprechen, sind betroffen.
- **Neue Betreiberrolle:** Instanzweite Routen und Einstellungen sind der Betreiberrolle vorbehalten. Die Admin-Rolle lässt sich per Befehl am Server vergeben und entziehen.
- **Engere Zugriffsgrenzen:**
  - Lesezugriffe auf Stammdaten sind nur noch mit einer Rolle möglich.
  - Ein System-Admin liest nur noch Einsätze der eigenen Organisation.
  - Bei Instanzen mit mehreren Organisationen kann die Organisationsverwaltung keinen System-Admin mehr vergeben.
  - Die Übernahme einer Organisation entzieht dieser nie ihren letzten aktiven Admin.
- **Lokaler Browserspeicher an die Instanz gebunden:** Entwürfe, Warteschlange, Lagebild und Gerätekonten gehören jetzt zu einer bestimmten Instanz und Benutzeridentität. Das verhindert Vermischungen zwischen Servern.
- **Neue Datenbankmigration:** Sie legt das Helfergerät und das Profil an der Kopplung an. Dazu kommt ein neuer Index für schnellere Abfragen.
- **Veröffentlichte Releases bleiben unveränderlich:** Bereits veröffentlichte Dateien und Abbilder werden nie ersetzt. Das Deployment nennt die Abbilder per Digest, und für Server-Dateien und Abbilder gibt es einen Herkunftsnachweis.

### Helfer-App und Ferne Helfer

- **Eigenes Handy als Helfergerät:**
  - Helfer melden sich selbst mit einem Profil an. Die Anmeldung läuft über eine Einsatzliste mit Selbstanmeldung je Einsatz.
  - Geräte werden per Organisations-QR-Code freigeschaltet und erhalten einen Geräteschlüssel.
  - Ortung ist ein Häkchen der Anmeldung. Die Helfer-Seite folgt diesem Häkchen und dem Stand der Aufnahme.
  - Nach der Bestätigung wird der Helfer als Kraft aufgenommen, auch als Fahrzeugbesatzung. Die Aufnahme ist wiederholbar, ohne Doppeleinträge zu erzeugen.
  - „Ich bin raus“ meldet den Helfer ab. Nur diese Aktion löst die Rausmeldung aus, und sie wartet nicht hinter offenen Meldungen.
  - Anzeigenamen werden von Füll- und anderen Formatzeichen bereinigt.
  - Unbestätigte Helfer erhalten keinen Live-Strom, erzeugen keinen ETB-Eintrag und können Meldungen nicht ungedrosselt absetzen.
  - Eingefrorene Spiegel erscheinen nicht mehr in der Einsatzliste.
  - Das Helfergerät ist enger an Zustand, Spiegel und Datenschutz gebunden.
- **Ferne Helfer-Kopplung am ELW:** Helfer lassen sich über eine Vermittlung am ELW koppeln.
  - Positionen, Pausen, Aufträge und Quittungen laufen über diese Vermittlung. Änderungen erreichen die Hub-App live.
  - Entscheidungen des ELW gehen an die vermittelte Kopplung zurück.
  - Ein Führungswechsel beendet vermittelte Kopplungen, auch ohne Gegenüber.
  - Eine gestrichene Quittung blockiert nicht mehr. Widerruf, Person und Austritt sind in der Vermittlung korrigiert.
  - Eine unbekannte Meldungsart bricht das Paket nicht mehr ab.
  - Ein quittierter Vermittlungsstand wird beim Schwärzen mit der Kraft mitgeführt.
- **Verteilung:**
  - Die Android-Helfer-App gibt es in APK-Kanälen und mit gemeinsamem Updater.
  - Die iOS-App ist im App Store nicht gelistet. Die Einladungsseite verlinkt den öffentlichen TestFlight-Link.
  - Eine neue Website-Seite „Helfer-App“ bietet TestFlight-Link und APK je Kanal als QR-Code, dazu einen Hilfe-Abschnitt.
- **Mitteilungen und Datenschutz:**
  - Kritische Mitteilungen (Critical Alerts) sind vorbereitet und gehen nur an Geräte mit Freigabe.
  - Die Helfer-App führt Profil und Push-Kennung im Privacy-Manifest.
  - Der iOS-Push-Schlüssel bleibt nur auf dem Gerät, die App-Daten sind aus der Gerätesicherung ausgenommen.
  - Push-Untertitel stammen aus der Serverliste, und beim Entfernen eines Servers wird der Schlüssel sofort gelöscht.

### Mobile und Desktop-Apps

- **Berechtigungen je Server:** Android gibt Kamera und Standort je Server frei, iOS Standort und Mitteilungen. Der Freigabedialog verlangt kein Wegtippen mehr und bündelt Rückfragen mit einer Frist.
- Der App-Umschalter zeigt keine Inhalte mehr an.
- Ohne Push-Verzeichnis gestaltet die iOS-Extension Mitteilungen wie zuvor.
- Die Desktop-App stößt Downloads nur noch aus einer Seite des Servers an.

### Lagekarte und Lagebild

- Der Online-Kartenstil wird über ein eigenes Protokoll geladen, das Sprite mit absolutem Pfad.
- Der Fehlertext der Kartenaktualisierung und der Karten-Automatik erscheint nur noch für Betreiber bzw. Admin.
- Neuer Diagramm-Baukasten mit Pegelanzeige und Stufenlinie. Der Verlauf im Lagebild nutzt ihn.

### Kräfte und Mittel

- Der Einheitenname öffnet den Seitenblick, auch per Tastatur.

### Betroffene und Betreuung

- Der Status „abgemeldet“ oder „verstorben“ beendet jetzt die Registrierung.
- In der Verpflegung sind die Zähltasten gesperrt, wenn die eigene Stelle aufgelöst ist.
- Die Ortssuche der Betreuungsstelle und der Grundriss der UHS sind in den Bedienabläufen abgesichert.

### Bedienung und Oberfläche

- **Schärfere Bedienelemente:** Knöpfe, Segmentleiste als Spur und der Sprung-Pfeil „›“ sind überarbeitet. Die Segmentschrift hat 12 px, der Wertknopf nutzt die Textfarbe.
- **Ohne Netz:** Nicht geladene Stände zeigen jetzt auf allen Seiten den Ladefehler statt einer leeren Ansicht. Das gilt auch für angehaltene Abfragen ohne Stand, etwa bei Helfern und Einsatzrahmen.
- **Downloads:** Sie haben keine feste Gesamtdauer mehr, die Frist gilt je Portion. Abgebrochene Downloads geben die Verbindung frei.
- Sperrhinweise nennen Module mit ihrem Registry-Namen.
- Die Lesefrist greift auch nach dem Neuvorbereiten.
- Unter „Sitzung beendet“ wird keine Seite mehr gedruckt, und der Absturzbericht enthält keinen Fehlertext.
- Markdown-Inhalte erlauben Bilder nur noch über den dafür vorgesehenen Renderer. Linkziele sind auf http, https, mailto und die eigene Herkunft beschränkt.
- Das Baum-Symbol in der Datensicht wird korrekt dargestellt.

### Verwaltung und Betrieb

- **Push-Relais:** Es gibt Gesamtgrenzen für Registrierungen und Sendungen, IPv6 wird je /56 gezählt. Ungenutzte Zugänge verfallen. Bei überwiegend ungültigen Token sperrt sich ein Zugang selbst. Der Schalter-Modus liest alle X-Forwarded-For-Zeilen.
- **Instanzen im Netz:** Die LAN-Ankündigung ist signiert, und das Neuauflösen probiert zuerst die neueste signierte Ankündigung. Wiederholte Signaturen werden vor der Prüfung aussortiert.
- **Pull-Agent:** Der Pull-Agent für den Betrieb gehört jetzt zum Projekt und wird per Digest mit Herkunftsprüfung bezogen. Er bricht bei unlesbarer oder leerer Token-Datei ab, und die Token-Ausstattung ist dokumentiert.
- **KI-Notizen:** Dauer und Verbrauch der KI-Notizen werden protokolliert.

### Dokumentation

- Die Anwenderdokumentation ist umfassend überarbeitet. Sie behandelt Kräfte und Mittel, Lagestand, Kartenansicht und Fachebenen, Meldungen, Lageberichte, Betroffene (u. a. Schwärzung, Verstorbene in der UHS, Zugriffsprotokoll), Verwaltung und Benutzer, Rechte und Abschlussabläufe sowie den Betrieb ohne Netz.
- Widersprüche zu Demo-Daten, Alarmnamen, Einmalpasswort, Eintreffen aus Stammdaten und Schichtmodell sind bereinigt.
- Mehrere Kapitel haben neue Bilder und Skizzen.
- Die Architekturdokumentation ist nachgezogen: sieben Entscheidungen sind akzeptiert, die Instanzkopplung ist als Konzeptstand gekennzeichnet.

## [1.0.0-alpha.211](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.210...v1.0.0-alpha.211) (2026-12-02)

### Wichtige Änderungen

- **Datenbank-Migration beim Update:** Beim ersten Start wird die Datenbank automatisch erweitert. Gespiegelte Einsätze, die zuletzt den dauerhaften Hinweis „zu groß“ oder „ungültiger Zeitpunkt“ zeigten, werden dabei einmalig neu abgeglichen. So kommen auch Einträge an, die vor dem Update ausgelassen wurden. Bei großen Einsätzen kann dieser erste Abgleich etwas länger dauern.

### Instanzkopplung (Spiegel)

- **Abgleich hängt nicht mehr an einem einzelnen fehlerhaften Eintrag:** Der Spiegel überspringt einen Eintrag, wenn ein Pflicht-Zeitpunkt fehlt oder ungültig ist, die Prüfung ihn ablehnt oder er zu groß ist. Einträge, die von diesem Eintrag abhängen, halten den Abgleich jetzt nicht mehr an. Der Spiegel übernimmt alle übrigen Daten und merkt sich, was er später nachholen muss.
- **Ausgelassene Einträge werden nachgeholt:** Kommt der übersprungene Eintrag später in gültiger Form an, liefert der nächste Abgleich die abhängigen Einträge erneut. Das gilt auch, wenn eine Lieferung wiederholt werden musste, weil eine Antwort verloren ging.
- **Verlässlichere Hinweise:** Steuerzeichen in Hinweisen zum Abgleich werden ersetzt. Die Gegenstelle kann keinen dauerhaften Hinweis mehr vortäuschen.

## [1.0.0-alpha.210](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.209...v1.0.0-alpha.210) (2026-12-02)

### Wichtige Änderungen

- **Offline-Kartenkatalog nur noch signiert:** Der Hub prüft das Manifest des Offline-Kartenkatalogs jetzt mit einem fest eingetragenen öffentlichen Schlüssel. Ab dieser Version nimmt er nur noch die signierte Fassung an. Die Übergangszeit, in der auch unsignierte Manifeste galten, ist damit beendet. Wer einen eigenen Kartendienst betreibt, muss dessen Manifest signieren.
- **Datenbankmigration:** Eine neue Tabelle hält je Einsatz fest, wann zuletzt ein Speicherhinweis verschickt wurde. Die Migration läuft beim Start automatisch.

### Lagekarte

- Der Offline-Katalog zeigt wieder alle Regionen, sobald das signierte Manifest geprüft ist.

### Betroffene und Unfallhilfsstelle (UHS)

- Belegung, Grundriss, Lagezeile und Bewegungen der UHS fragen Personendaten nur noch ab, wenn das Modul Personen freigegeben ist. Ohne diese Freigabe gab es bisher Fehlermeldungen in der Konsole.
- Ohne Freigabe für Personen zeigen die Lagezeile und die Listen des Grundrisses „nicht freigegeben“ statt Nullen oder „leer“.
- Die Listen des Grundrisses unterscheiden jetzt zwischen „lädt“ und „Fehler“. Die Bewegungen zeigen beim Laden keine nackten Kennungen mehr.

### Anhänge und Uploads

- Große Uploads über eine schwache Funkstrecke brechen nicht mehr nach einer festen Gesamtzeit von 120 Sekunden ab. Abgebrochen wird erst, wenn eine Minute lang keine Daten mehr fließen. Nach dem vollständigen Senden gilt weiter eine Frist für die Antwort des Servers: 120 Sekunden bei Uploads, 30 Minuten beim Archiv.
- Der Hinweis auf hohen Speicherverbrauch eines Einsatzes kommt jetzt höchstens einmal in 24 Stunden. Das gilt auch, wenn die Einsatzleitung nur über den Hub erreichbar ist. Bisher löste dort jeder weitere Upload über der Grenze einen neuen Hinweis aus.

### Verwaltung

- Wird ein Zugang nach Bestätigung deaktiviert, nennt das Zugangsprotokoll die Einsätze, die dadurch ohne Leitung sind, z. B. „Letzte Einsatzleitung in: #12 Hochwasser“.
- Mitgliedschaften und die Einsatzleitung lassen sich nur noch an aktiven Einsätzen ändern. Beim Bestimmen der Einsatzleitung wird jetzt auch die Organisation geprüft.

### Instanzkopplung

- Beim Empfang gespiegelter Daten werden Zeitpunkte und Zahlen der Gegenstelle geprüft. Ungültige Werte werden geleert oder verworfen.
- Eine neue Zeile ohne gültigen Pflicht-Zeitpunkt wird nicht angelegt. Der Spiegel zeigt dazu einen Hinweis, bis die Zeile gültig ankommt. Andere Abweichungen erscheinen als ein Hinweis je Tabelle und Spalte am Spiegel und im Log.
- Lehnt die Datenbank eine Zeile ab, bleibt deren bisherige Fassung mit Hinweis erhalten. Der Abgleich wird dabei nicht mehr in jedem Takt wiederholt.
- Fehlerhafte Zeitwerte einer Gegenstelle bringen den Server nicht mehr zum Absturz. Betroffen waren bisher das Ende von Kalendereinträgen (ICS), die Toleranz bei Folgeblöcken, Abweichungsfenster und die Mindestruhe.
- Nach einem Führungswechsel räumt der Abgleich verwaiste Inhalte wie gelöschte Kartenbilder auf. Bisher wurden sie bei jedem Abgleich erneut angefragt und belegten Plätze beim Vorabladen. Alte Einträge dieser Art werden dabei ebenfalls bereinigt.

## [1.0.0-alpha.209](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.208...v1.0.0-alpha.209) (2026-12-02)

### Wichtige Änderungen

- **Content-Security-Policy jetzt verbindlich:** Das eingebettete Frontend erzwingt die vollständige Content-Security-Policy (CSP). Bisher wurden Verstöße nur gemeldet. Falls im Betrieb etwas blockiert wird, schaltet der neue Startparameter `--csp-nur-bericht` (Umgebungsvariable `LIFELINE_CSP_NUR_BERICHT`) zurück: Erzwungen wird dann nur die Mindest-CSP, die volle Policy meldet Verstöße nur noch. Beim Start erscheint in diesem Fall eine Warnung. Bereits installierte Offline-Fassungen der App bieten danach eine Aktualisierung an und laden die Seite mit den gelockerten Vorgaben neu.
- **Neuer Endpunkt für CSP-Verstöße:** `POST /api/csp-reports` nimmt Berichte über Verstöße an, ohne Anmeldung. Ins Log kommen nur die verletzte Regel, die Herkunft der blockierten Quelle und die Seitenart, nie Seitenadressen oder Inhalte. Die Einträge sind gedrosselt.
- **Direkte Kartenquellen nur noch über https:** Eine direkte Kartenquelle mit http-Adresse lässt sich nicht mehr anlegen oder auf eine solche Adresse ändern (422). Für Quellen über den Proxy gilt das nicht. Bestehende http-Quellen lassen sich weiter umbenennen oder abschalten. In der Verwaltung sind sie mit „lädt nicht (http)“ markiert.
- **Kopplungscode bindet die Adresse:** Ein Standard-Kopplungscode wird nur noch zusammen mit der Adresse ausgestellt, unter der die andere Instanz die ausstellende erreicht. Beim Einlösen nennt die Gegenstelle diese Adresse signiert, und gekoppelt wird nur, wenn es genau die benutzte Adresse ist. Eine Gegenstelle, die keine Adresse nennt, wird abgewiesen. Codes „vor Ort“ binden keine Adresse.
- **Frist für lesende Datenbankabfragen:** Lesende Abfragen werden nach 5 Sekunden abgebrochen und mit 503 beantwortet. So halten abgebrochene Anfragen keine Datenbankverbindung mehr fest.
- **Datenbankmigrationen:** Dieses Release bringt mehrere Migrationen mit:
  - Die Herkunft gespiegelter Daten wird je Einsatz eindeutig, die zugehörigen Datenbank-Trigger werden neu angelegt.
  - Die Adressbindung für Kopplungscodes wird gespeichert.
  - Es kommt ein Zähler für Einsatzabschlüsse hinzu.

### Kräfte und Mittel

- In der Seitenansicht einer Einheit in der Kräfteübersicht können Einsatzleitung und Führungspersonal den FMS-Status eines Fahrzeugs direkt setzen, wie in der Fahrzeugliste.
  - Danach erscheint eine Quittung mit „Rückgängig“. Wird der Wechsel abgelehnt, steht der Grund unter dem Fahrzeug.
  - Ohne Schreibrecht oder Statuskatalog bleibt der Status nur lesbar.
- Das Feld „Braucht Aufmerksamkeit“ hält mit der Einheitenliste mit, solange diese angehalten ist:
  - Die Höhe des Felds bleibt gleich, und Erledigtes bleibt als leere Zeile stehen.
  - Neue Einträge warten mit dem Hinweis „n neu“.
  - Ein Klick auf den Hinweis, eine Sortierung, eine Suche oder ein Filter zeigt den neuen Stand.

### Lagekarte

- Ein Webcam-Standbild mit http-Adresse erscheint nicht mehr als leeres Bild. Stattdessen steht dort „Standbild nur über http verfügbar“ mit dem Link „Bild öffnen“.

### Kopplung zwischen Instanzen (ELW und Hub)

- Im Dialog „Code ausstellen“ wird jetzt die Adresse dieser Instanz abgefragt, vorbelegt mit der Adresse im Browser. Der Code-Dialog zeigt die gebundene Adresse. „Code vor Ort“ bleibt ein Klick.
- Gibt eine Instanz die Führung ab, wird auch die Helfer-Einladung widerrufen. Ein alter Helfer-QR-Code nimmt nach dem Zurückholen der Führung keine Anmeldungen mehr an.
- Hat die führende Instanz ohne Netz abgeschlossen und den Einsatz innerhalb von 24 Stunden wieder geöffnet, erkennt der Spiegel den verpassten Abschluss jetzt. Er beendet dann einmal alle Zugänge: Lagebild-Links, Gerätekopplungen, Freigaben für Maschinenzugänge, Drohnenquellen und Helfer-Einladungen.
- Nachgeladene Inhalte wie Bilder werden an den richtigen Einsatz gebunden. Ein eigenes Bild bleibt nicht mehr dauerhaft auf „wird geholt“, und verwaiste Einträge belegen kein Kontingent mehr.
- Löschungen kommen bei der Gegenstelle zuverlässig an, auch wenn die Datensatz-Nummer inzwischen in einem anderen Einsatz neu vergeben wurde. Verweise zeigen nicht mehr versehentlich auf Datensätze eines anderen Einsatzes.
- Nach einem eigenen Widerruf tauscht die meldende Seite keine Führungsdaten mehr mit dem früheren Gegenüber aus.
- Die Suche nach einer neuen Adresse der Gegenstelle und die Liste der Instanzen im lokalen Netz sind gegen Störer im Netz gehärtet. Langsame oder gefälschte Adressen bremsen die Suche nicht mehr und können keine echten Instanzen verdrängen.
- Abgelehnte Anfragen anderer Instanzen erscheinen im Log als Sammelzeile: höchstens eine je Minute und Grund. Fremde Kennungen stehen dort nur gekürzt.

### Anbindungen und Webhooks

- An einem gekoppelten ELW und an einer widerrufenen Anbindung lässt sich ein Webhook nur noch entfernen. Bearbeiten, Einrichten, Testen und „Wieder aufnehmen“ stehen dort nicht mehr zur Verfügung. Ein Hinweis nennt den Grund.
- Ruht ein Webhook, etwa während einer Kopplung mit einem Hub oder bei abgelaufenem Zugang, beendet das eine laufende Störung. Danach beginnt die 24-Stunden-Frist bis „angehalten“ neu, statt dass der erste neue Fehler den Webhook sofort anhält.

### Verwaltung und Sicherheit

- „Sitzungen beenden“ beendet jetzt auch die iOS-Push-Benachrichtigungen der Person. Ein verlorenes iPhone bekommt danach keine Meldungen mehr. Das gilt auch für:
  - Einmalpasswort
  - Zurücksetzen des zweiten Faktors und Notfall-Reset
  - Passkeys mit Sitzungsende
  - Deaktivieren des Kontos
  - „ELW verloren“

  Ein Passwortwechsel beendet die Meldungen aller anderen Anmeldungen.
- Scheitert „Freischalten“ bei einem SSO-Konto, lautet die Meldung jetzt „Nicht freigeschaltet“ statt „Nicht reaktiviert“.
- Abgewiesene Zugriffe von gesperrten Quellen erscheinen im Log als eine Sammelzeile je Zugangsweg und Minute statt als eine Zeile je Quelle. So füllen viele Angreiferadressen das Journal nicht mehr.

### Betrieb und Installation

- Fristen, die eine gekoppelte Instanz für die Aufbewahrung liefert, werden geprüft. Extreme Werte bringen die Berechnung nicht mehr zum Absturz. Der Löschlauf fängt Fehler ab, statt bis zum Neustart stehen zu bleiben.
- Für Abhängigkeiten mit gemeldeten Sicherheitslücken (u. a. cross-spawn und minimatch) gibt es aktualisierte Versionen.

## [1.0.0-alpha.208](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.207...v1.0.0-alpha.208) (2026-12-01)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release erweitert das Datenmodell. Sitzungen speichern jetzt den Zeitpunkt der letzten Bestätigung, Passkeys den Zeitpunkt ihrer letzten Nutzung. Hinzu kommen neue Ereignisse im Anmelde- und Admin-Protokoll und eine neue Tabelle, die festhält, woher ausgeführte Anträge gekoppelter Instanzen stammen.
- **Passkey nur nach Bestätigung:** Wer einen Passkey anlegen will, muss die laufende Sitzung zuvor neu bestätigen, per Passwort (mit Code bei aktivem zweitem Faktor), mit einem vorhandenen Passkey oder über SSO. Sonst lehnt der Server ab.
- **Geocoder-URL gilt je Instanz:** Der Hub verteilt die Geocoder-URL nicht mehr. Sie wird an jeder Instanz eigens gepflegt und hat dafür einen eigenen Speicherweg. Die allgemeine Speicherung der Org-Einstellungen übernimmt sie nicht mehr. Ein bereits vom Hub übernommener Wert bleibt erhalten.
- **Letzte Einsatzleitung geschützt:** Ein Konto, das in einem Einsatz die letzte aktive Einsatzleitung ist, lässt sich nur nach einer ausdrücklichen Rückfrage deaktivieren.
- **Unfallhilfsstellen ohne Personenrecht:** Wer kein Recht am Modul Personen hat, sieht in der UHS-Ansicht und in den Antworten zur Platzbelegung keinen Personenbezug mehr.

### Anmeldung und Sicherheit

- **Bestätigungsfenster:** Eine bestätigte Sitzung bleibt 10 Minuten lang bestätigt. Sitzungen nach einer Anmeldung mit Passwort, Zweitfaktor oder Passkey beginnen bestätigt. Über den Systembrowser, per Gerätecode oder SSO entstandene Sitzungen beginnen unbestätigt.
- **SSO-Bestätigung:** Eine Sitzung lässt sich über den Anmeldedienst neu bestätigen, ohne dass eine neue Sitzung entsteht. Der Knopf heißt „Bei ‹Anbieter› neu anmelden“. SSO gilt nur dann als frische Anmeldung, wenn sie nach dem Start des Vorgangs stattgefunden hat. Ein liegengelassenes Tablet lässt sich so nicht mehr ohne Eingabe bestätigen.
- **Gesperrter Passwortweg:** Wiederholte falsche Passwörter bei der Bestätigung führen zu einer Sperre. Unter Passkey-Pflicht steht der Passwortweg nicht zur Verfügung.
- **Protokolliert:** Abgewiesene Bestätigungen sowie angelegte und entfernte Passkeys erscheinen im Zugangsprotokoll.

### Profil

- **Eigene Passkeys:** Der Abschnitt „Passkey“ listet die eigenen Passkeys und erlaubt, sie zu entfernen. Vor dem Entfernen kommt eine Rückfrage. Das vorab gesetzte Häkchen „Auch alle anderen Anmeldungen beenden“ beendet die übrigen Anmeldungen im selben Schritt.
- **„Passkey hinzufügen“:** Der Dialog führt in zwei Schritten durch Bestätigung und Anlegen. Die vorgeschlagene Bezeichnung trägt das Datum und lässt sich ändern. Eine eigene Bezeichnung bleibt auch nach dem Umweg über SSO erhalten.
- **Letzter Passkey:** Unter Passkey-Pflicht bleibt immer mindestens ein Passkey bestehen, sofern das Konto ein nutzbares lokales Passwort hat.

### Verwaltung

- **Passkeys anderer Konten:** Die Benutzerverwaltung zeigt die Anzahl der Passkeys je Konto. Über das Zeilenmenü „Passkeys …“ lassen sich einzelne oder alle Passkeys entfernen, auf Wunsch zusammen mit allen Anmeldungen dieses Kontos. Die Meldung danach nennt, wie viele Passkeys entfernt und wie viele Anmeldungen beendet wurden. Die eigenen Passkeys verwaltet die Administration im Profil.
- **„ELW verloren“:** Die Aktion entfernt jetzt auch die Passkeys der betroffenen Konten. Wieder hinein geht es nur per Einmalpasswort. Der handelnde Admin behält seinen Passkey.
- **Deaktivieren mit Rückfrage:** Ist ein Konto die letzte aktive Einsatzleitung, nennt die Rückfrage die betroffenen Einsätze. „Trotzdem deaktivieren“ führt die Deaktivierung durch.

### Führung

- **Einsatzleitung bestimmen:** Hat ein Einsatz keine aktive Einsatzleitung mehr, sieht der Admin der Einsatz-Organisation im Reiter „Zugriff“ einen Hinweis und kann eine neue bestimmen. Das Einsatztagebuch hält das mit einem Systemeintrag fest, das Admin-Protokoll ebenfalls.
- **Mitgliederliste:** Inaktive Konten sind als „inaktiv“ gekennzeichnet. Beim Herabstufen oder Entfernen zählen nur aktive Einsatzleitungen. Auch gleichzeitige Änderungen können die letzte aktive Einsatzleitung nicht mehr entfernen.

### Betroffene

- **Unfallhilfsstellen ohne Recht am Modul Personen:** Zugeordnete Personen und Notizen der Belegungen sind ausgeblendet, ebenso Reservierungen für eine Person. Das Bewegungsprotokoll zeigt stattdessen einen Strich. Belegen, Zurücknehmen und Reservieren für eine Person setzen dieses Recht voraus. Das Material am Ort bleibt sichtbar.

### Instanzkopplung

- **Keine stille Adressänderung:** Beim Erneuern übernimmt eine Kopplung eine neue Adresse nur, solange keine andere Organisation sie aktiv nutzt. Jede Adressänderung erscheint in der Spur jeder beteiligten Organisation.
- **Liste „Im Netz gefunden“:** Jede gefundene Adresse hat einen eigenen Knopf „Übernehmen“. Kündigen mehrere Quellen dieselbe Instanz an, warnt die Liste.
- **Neuauflösen einer Direktkopplung:** Ist eine Direktkopplung nicht erreichbar, sucht die Instanz sie nur in ihren eigenen Netzen neu. Die Suche läuft im Hintergrund, ist nach spätestens 10 Sekunden beendet und hält die übrigen Kopplungen nicht auf.
- **Anträge der Gegenstelle:** Ein Antrag wirkt nur, wenn das antragstellende Konto Mitglied des Einsatzes ist. Die Gegenstelle kann nicht mehr selbst bestimmen, unter welchem Konto der Antrag ausgeführt wird. Für jeden ausgeführten Antrag hält die führende Instanz fest, von welcher Instanz und welchem Konto er stammt.
- **Verteilte Org-Einstellungen:** Vom Hub verteilte Einstellungen werden Feld für Feld geprüft. Ein ungültiger Wert lässt den lokalen Wert stehen und erzeugt einen Hinweis. Ungültige Werte verwerfen nicht mehr die ganze Übernahme.

### Einstellungen

- **Geocoder-URL am ELW:** Admins können das Feld auch unter Hub-Einstellungen selbst bearbeiten. Der Hinweis „Gilt nur für diese Instanz.“ steht am Feld. Das Formular prüft die Adresse vor dem Speichern.

## [1.0.0-alpha.207](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.206...v1.0.0-alpha.207) (2026-12-01)

### Wichtige Änderungen

- **Start-Admin:** Das beim ersten Start angelegte Admin-Konto muss sein Passwort bei der ersten Anmeldung neu festlegen, auch wenn es mit `--admin-password` vorgegeben wurde. Ein vorgegebenes Passwort muss 8 bis 128 Zeichen lang sein.
- **SSO-Konten:** Neue Konten aus dem ersten OIDC-Login sind zunächst inaktiv. Ein Admin muss sie in der Benutzerverwaltung über „Freischalten“ freigeben.
- **Neue Startoptionen:**
  - `--hsts` (bzw. `LIFELINE_HSTS`) schaltet HSTS ein. Das wirkt nur zusammen mit `--tls`.
  - `--upload-mindestplatz-mib` und `--einsatz-speicher-hinweis-mib` legen den freien Mindestplatz für Uploads und die Grenze für den Speicherhinweis je Einsatz fest.
  - `--instanz-spiegel-einsaetze-max` (Vorgabe 2000) und `--instanz-spiegel-inhalt-gib-max` (Vorgabe 20 GiB) begrenzen, was eine Instanzkopplung spiegeln darf.
  - `--offline-katalog-schluessel` gibt den Schlüssel an, dem der Hub beim signierten Offline-Kartenkatalog vertraut.
- **Sicherungs-Download:** Liegen auf einer Instanz mehrere Organisationen, gibt es ohne `--backup-empfaenger` keine unverschlüsselte Sicherung mehr über HTTP.
- **Kartenquellen:** Kartenquellen über `http` sind nur noch im Entwicklungsbau erlaubt. Fachebenen, Copernicus-Bilder und die Kartenkonfiguration brauchen eine Anmeldung oder einen Lagebild-Link.
- **Schnittstellen:**
  - Die Liste der Meldungsvorschläge enthält höchstens 200 Einträge und ist anders aufgebaut. Je Zugang gibt es neue Grenzen; wer sie überschreitet, bekommt 429.
  - Bei der Helfer-Bestätigung muss das gesehene Ziel mitgeschickt werden.
  - Die ETB-Volltextsuche lehnt Suchtexte über 200 Zeichen ab.
- **Datenbank:** Neue Migrationen für die TOTP-Einrichtung und für die Protokollierung von Sicherungs-Downloads.
- **Dateirechte:** Datenbank, Sicherungen, Akte-ZIPs und selbst erzeugte TLS-Schlüssel entstehen nur noch mit Rechten für den Eigentümer. Beim Start warnt der Server, wenn Datenbank oder TLS-Schlüssel für andere lesbar sind.

### Kräfte und Mittel

- **Neue Kräfteübersicht:** Die Seite zeigt Kennzahlen, einen Bereich „Braucht Aufmerksamkeit“ und eine Einheitenliste mit den Sichten Alle, Aufmerksamkeit, Ohne Auftrag und Frei.
  - Ein Klick auf eine Einheit öffnet einen Seitenblick mit Fahrzeugen, Besatzung, Material und Untereinheiten.
  - Statusband und „Personal nach Status“ fallen weg. Den Kräftebaum gibt es nur noch als gedrucktes Meldeblatt.
- **Neue Darstellung „Abschnitte“:**
  - Je Einsatzabschnitt gibt es ein Feld mit Kopfzahlen und Lagezustand.
  - Jede Einheit erscheint als Karte, Untereinheiten stehen unter ihrer Obereinheit.
  - Die gewählte Darstellung bleibt am Gerät gespeichert.
- **Suche:** Die Suche zeigt nur Einheiten mit Treffer, der Seitenblick hebt den Treffer hervor.
- **Lagewort:** Statt „gemischt“ steht bei einer Einheit ein eigenes Lagewort.
- **Alte Links:** Links mit den Filtern „ohne Auftrag“ oder „Rückmeldung fehlt“ öffnen die passende Sicht. Ein Link auf eine aufgelöste Einheit zeigt einen Hinweis.

### Einsatztagebuch

- **Volltextsuche:** Das Suchfeld nimmt höchstens 200 Zeichen an, es zählen die ersten zehn Wörter. Lange Suchen bremsen den Server so nicht mehr aus.
- **Mehrfach-Upload:** Mehrere Dateien werden erst alle gelesen und dann gespeichert. Ein Abbruch hinterlässt keine halbe Ablage mehr.

### Lagekarte

- **Kartenbilder:** Den Namen eines Kartenbilds kürzt jetzt der Server. Beim Umbenennen ist das Feld auf die zulässige Länge begrenzt.
- **Kartenproxy:** Der Kartenproxy liefert nur noch Kacheln, Bilder und Geodaten aus, und zwar mit strengen Schutzköpfen. Eingeschleuste SVG- oder HTML-Inhalte laufen nicht mehr im Browser.
- **Fachebenen:**
  - Je Kartenausschnitt laufen höchstens 4 Abrufe gleichzeitig.
  - Der Zwischenspeicher ist gedeckelt, auf 1.000 Einträge und 256 MiB.
  - Weiterleitungen fremder Server werden nicht mehr befolgt.
- **Offline-Kartenkatalog:** Der Katalog kann mit Ed25519 signiert werden. Vertraut der Hub einem Schlüssel, nimmt er nur noch gültig signierte Kataloge an.

### Betroffene

- **Sichtung:** Der Sichtungsknopf in der Betroffenenliste hat nur noch einen Rahmen. Alle Kategorien sind gleich breit.

### Meldungen und Kommunikation

- **Meldungsvorschläge von Fremdsystemen:** Die Vorschläge sind gedeckelt.
  - Je Zugang sind höchstens 200 Vorschläge offen und höchstens 1.000 je Tag möglich.
  - Ohne Freigabe oder bei einem widerrufenen Zugang verfallen Vorschläge.
  - Die Liste nennt die Gesamtzahl und „und N weitere“.
  - Je Zugang lassen sich alle offenen Vorschläge mit einem Knopf verwerfen.
- **Ausgangskorb:**
  - Dieselbe Fassung an dieselbe Adresse wird nicht doppelt versandt; dafür gibt es „Erneut senden“.
  - Je Einsatz, Person und Kanal sind höchstens 60 Versände pro Stunde möglich, bei Fax 20.
  - Der Senden-Dialog wählt bereits beschickte Adressen nicht mehr vor und markiert sie.
- **Chat:**
  - Für Anhänge und Sachbezüge braucht es die Freigabe des jeweiligen Moduls.
  - Ein Kanalname hat höchstens 100 Zeichen, eine Kanalbeschreibung höchstens 2.000 Zeichen.
  - Eine Nachricht trägt höchstens 10 Anhänge.
- **Eingangsband:** Das Eingangsband erscheint wieder in der App-Schrift statt in Times.

### Lagebild und Helfer

- **Wiederöffnen eines Einsatzes:** Lagebild-Links und die Helfer-Einladung werden dabei widerrufen, mit einem ETB-Eintrag je Link. Sie leben also nicht wieder auf.
- **Lagebild-Links:** Das Abrufprotokoll speichert je Link höchstens 500 Öffnungen. Mehr als 120 Abrufe pro Minute werden abgewiesen.
- **Helfer bestätigen:**
  - Die Bestätigung gilt nur für das Ziel, das die Leitung gesehen hat.
  - Ändert der Helfer sein Ziel währenddessen, zeigt der Dialog den Wechsel an und verlangt eine neue Bestätigung.

### Instanzkopplung

- **Getrennte Kopplungen:** Jede Kopplung meldet und gleicht für sich ab. Fehler oder Abstürze einer Gegenstelle halten die übrigen Kopplungen nicht mehr an.
- **Kontingent je Kopplung:**
  - Über der Grenze entstehen keine neuen Spiegel und es werden keine neuen Inhalte geholt.
  - Bestehende Spiegel gleichen weiter ab.
  - Die Kopplung zeigt einen Hinweis.
- **Instanz-Eingang:**
  - Die Signatur wird geprüft, bevor der Inhalt gelesen wird.
  - Fehlversuche sperren die Quelle.
  - Fehlerantworten sind signiert, Fehlertexte gekürzt.
- **Widerrufene Kopplungen:** Nach einem Widerruf räumen sie nichts mehr ab und verändern die Führungszähler nicht mehr.
- **Lieferungen:** Lieferungen sind fest an ihren Einsatz gebunden. Jedes Teilstück wird über eine Prüfsumme kontrolliert.
- **Webhooks am gekoppelten ELW:** Webhooks ruhen dort mit sichtbarem Grund und lassen sich entfernen.
- **Archivdateien:** Sie werden beim Einspielen gehärtet geöffnet. Ein fremdes oder verändertes Datenbankschema wird abgelehnt.

### Verwaltung und Anmeldung

- **Passkey-Pflicht:** Die Pflicht greift nur, wenn der Passkey-Weg aktiv ist. Solange ein Admin darunter steht, lässt sich der Passkey-Weg nicht abschalten.
- **Passwortlänge:** Die Mindestlänge zählt Zeichen statt Bytes.
- **Fehlversuche bei Codes und Links:** Gerätekopplung, Helfer-Einladung, Instanzkopplung, App-Code und Lagebild-Link zählen ihre Fehlversuche getrennt. Sie sperren nicht mehr die Passwort-Anmeldung.
- **Zweiter Faktor (TOTP):**
  - Die Einrichtung verfällt nach 15 Minuten oder nach fünf falschen Codes.
  - Mit „Neu beginnen“ lässt sie sich neu starten.
  - Aktivierung und abgewiesene Versuche stehen im Zugangsprotokoll.
- **App-Sitzungen:** Eine per App-Code eingelöste Sitzung endet zusammen mit der Sitzung, die den Code ausgestellt hat.
- **Benutzernamen:** Namen mit Steuerzeichen werden abgewiesen.
- **Sicherungs-Download:**
  - Der Download lässt sich nicht mehr über Links fremder Seiten auslösen.
  - Jeder Download steht als „Sicherung heruntergeladen“ im Zugangsprotokoll.

### Betrieb und Installation

- **Schutzköpfe:**
  - Jede Antwort trägt Rahmenschutz und eine Referrer-Policy.
  - Antworten unter `/api/` werden nicht zwischengespeichert, auch die CSV-Exporte.
  - Die App-CSP läuft vorerst im Report-Only-Modus.
- **Uploads:**
  - Je Konto laufen höchstens zwei Uploads gleichzeitig.
  - Uploads brauchen einen Mindestdurchsatz von 64 KiB pro Minute.
  - Unter dem Mindestplatz werden Uploads mit Angabe des freien und nötigen Platzes abgewiesen.
  - Je Einsatz gibt es einen Speicherhinweis.
- **Logs:**
  - Abgelehnte Anfragen, Health-Checks und Overpass-Ausfälle erscheinen gedrosselt als Sammelzeile.
  - Eingaben wie Passwörter oder Zeilenumbrüche gelangen nicht mehr ins Log.
  - Tokens, Schlüssel und Adressen mit Zugangsdaten werden nicht mehr protokolliert.
- **Ausgehende Verbindungen:** Antworten von Push-Relais und Karten-Service sind in der Größe begrenzt. sipgate und Threema laufen über den Zielschutz.
- **Karten-Service:**
  - Das Token wird zeitkonstant geprüft.
  - MBTiles-Dateien und der Adressindex werden gehärtet geöffnet.
- **Zurückspielen einer Sicherung:** Die eingespielte Datenbank bekommt Rechte nur für den Eigentümer. Sicherungsziele der Form `file:` werden abgelehnt.
- **ClamAV:** Beim Start meldet der Server den Zustand des Virenscanners.

## [1.0.0-alpha.206](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.205...v1.0.0-alpha.206) (2026-11-30)

### Helfer-App

- **Auftragsort öffnet die Karten-App:** Hat ein Auftrag einen Ortstext und eine Koordinate, kann man den Ort in der Auftragsansicht antippen. Unter iOS zeigt Apple Karten den Punkt mit dem Ortstext als Bezeichnung, unter Android öffnet sich die eingestellte Karten-App. Die App zeigt nur den Punkt und startet keine Navigation. Eine Route bietet die Karten-App selbst an. Hat ein Auftrag keine Koordinate, bleibt der Ort wie bisher reiner Text.

### Lagekarte und Ortung

- **Gekoppelte Instanzen löschen Personenpositionen:** Schaltet der Hub „Auch Personen orten“ oder „Ortung im Einsatz“ aus, löscht jetzt auch die gekoppelte Instanz die Positionen der Helfer. Bisher übernahm sie nur die Schalter, und die Positionen blieben auf ihrer Karte sichtbar. Ein Abgleich, der an der Ortung nichts ändert, löscht nichts. Die Vorlage für die Datenschutz-Folgenabschätzung nennt diese Löschung jetzt auch für gekoppelte Instanzen.

### Datenschutz

- **Vollständigere Schwärzung bei Aufträgen:** Beim Schwärzen werden jetzt auch der Ablehnungsgrund und die Rückmeldung eines Auftragsempfängers geleert. Das gilt auch, wenn die personenbezogenen Daten einer externen Kraft entfernt werden.

### Betrieb und Installation

- **Sicherheitsupdate:** Eine Kryptografie-Bibliothek hatte im AVX-512-Teil einen Rechenfehler (RUSTSEC-2026-0620). Sie ist jetzt auf die korrigierte Fassung gehoben. Zwei Abhängigkeiten setzen noch die ältere Fassung ein, für die es keine Korrektur gibt. Dort wird der fehlerhafte Teil nur mit einem Nightly-Compiler gewählt, und alle Auslieferungen werden mit dem stabilen Compiler gebaut.
- Abhängigkeiten aktualisiert, unter anderem die Bibliotheken für PDF- und Excel-Ausgabe.

## [1.0.0-alpha.205](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.204...v1.0.0-alpha.205) (2026-11-29)

### Wichtige Änderungen

- **Datenbankmigration:** Beim Update legt eine neue Migration einen Speicher für die öffentlichen Threema-Schlüssel der Empfänger an. Sie läuft beim Start automatisch und verändert keine bestehenden Daten.
- **Neuer Versandkanal Threema:** Externe Stellen können jetzt per Threema benachrichtigt werden. Dafür braucht es eine eigene Anbindung an das Threema Gateway, die in der Verwaltung eingerichtet wird.

### Kommunikation

- **Versand per Threema an externe Stellen:** Meldungen und Dokumente lassen sich im Senden-Dialog direkt an eine Threema-ID schicken. Die Nachrichten sind Ende-zu-Ende-verschlüsselt.
- **Lange Texte und Anlagen:** Ein langer Text geht in mehreren Teilen hinaus, die Anlagen folgen danach. Eine Teilzustellung wird erst gezählt, wenn alle Textteile angekommen sind.
- **Gesperrte Kanäle im Senden-Dialog:** Jeder Kanal ohne Anbindung ist gesperrt, auch Mail und Fax. Fehlende Anbindungen werden gesammelt gemeldet statt einzeln.
- **Ersatzkanal:** Fällt ein Kanal aus, rückt der nächste in der Reihenfolge Matrix → Threema → Mail nach. Eine gesperrte Faxnummer löst keinen Ersatzversand aus.
- **Keine doppelten Nachrichten:** Bricht die Verbindung erst nach dem Absenden ab, wiederholt Lifeline Hub den Versand nicht, weil die Zustellung dann ungewiss ist. Kurze Störungen beim Hochladen von Anlagen gelten als vorübergehend und werden nicht mehr als „Threema-ID unbekannt“ gemeldet.
- **Klarere Fehlermeldungen:** Lehnt der Server einen Versand ab, zeigt Lifeline Hub für jeden Kanal den Text, den der Server zurückgibt.

### Verwaltung

- **Threema-ID in den Stammdaten:** Externe Stellen können eine Threema-ID als Kanaladresse bekommen.
- **Anbindung „Threema Gateway“:** In den Anbindungen gibt es ein neues Gateway mit Gateway-ID und API-Secret. Versehentliche Leerzeichen am Anfang und Ende des API-Secrets werden ignoriert.
- **Gemerkte Schlüssel:** Lifeline Hub speichert die öffentlichen Schlüssel der Empfänger, damit es sie nicht vor jedem Versand neu abrufen muss.

### Dokumentation

- Die Anwender- und die Architekturdokumentation beschreiben jetzt den Threema-Versand, auch im Vergleich mit der Direktkopplung zweier ELW.

## [1.0.0-alpha.204](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.203...v1.0.0-alpha.204) (2026-11-29)

### Wichtige Änderungen

- **Datenbank:** Mit diesem Release kommen zwei neue Migrationen. Sie speichern, wie weit jeder Empfänger einen Auftrag bearbeitet hat, und ergänzen die Benachrichtigung „Auftrag abgelehnt“. Die Migrationen laufen beim Start automatisch. Danach lässt sich nicht ohne Weiteres auf eine ältere Version zurückgehen.
- **Schnittstelle:** Die Helfer-App hat neue Aufrufe, um einen Auftrag anzunehmen, abzulehnen und als erledigt zu melden.

### Aufträge und Befehle

- **In der Helfer-App auf Aufträge antworten (iOS und Android):** Wer einen Auftrag erhält, kann ihn für sich annehmen, ablehnen oder als erledigt melden. Das Annehmen gilt zugleich als Quittung. Bei einer Ablehnung lässt sich ein Grund angeben, beim Erledigt eine Rückmeldung. Beides ist freiwillig.
- **Der Auftragsstatus folgt den Antworten:** Sobald jemand annimmt, steht der Auftrag auf „in Bearbeitung“. Ist kein Empfänger mehr offen und hat mindestens einer erledigt gemeldet, gilt der Auftrag als vollzogen.
- **Die App zeigt das ganze Befehlsschema** eines Auftrags.
- **Stand je Empfänger für die Leitung:** Die Leitung sieht für jeden Empfänger mit Namen, ob er angenommen, abgelehnt oder erledigt gemeldet hat.
- **Neue Benachrichtigung „Auftrag abgelehnt“:** Die Leitung erfährt sofort, wenn jemand einen Auftrag ablehnt. Die Benachrichtigung lässt sich in den Einstellungen ein- und ausschalten.

### Kräfte und Mittel

- **Der Status folgt dem Auftrag:** Antwortet eine Kraft in der Helfer-App auf einen Auftrag, ändert sich ihr Status mit.
  - Fahrzeuge wechseln zwischen Status 3 und Status 1.
  - Einheiten folgen ihren Fahrzeugen oder ihrem von Hand gesetzten Status.
  - Personen wechseln zwischen „im Einsatz“ und „verfügbar“.

### Verwaltung

- **Vom Hub übernommene Einstellungen stehen in der Admin-Spur:** Übernimmt eine gespiegelte Instanz Fristen oder Ortungsschalter vom Hub, wird jede echte Änderung in ihrer Admin-Spur festgehalten. Der Eintrag sieht aus wie bei einer Änderung von Hand. Als Urheber steht die Gegenstelle drin, dazu Kennung, Organisation sowie alter und neuer Wert.
- **Die Detailansicht der Admin-Spur** zeigt bei solchen Einträgen die geänderte Frist und die Gegenstelle zusammen an.

## [1.0.0-alpha.203](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.202...v1.0.0-alpha.203) (2026-11-29)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release bringt mehrere Migrationen mit:
  - eine neue Ablage für Meldungsvorschläge sowie Herkunftsangaben an Meldungen
  - eine Spalte für fehlende Anlagen im Versand
  - erweiterte Aktionen im Zugangsprotokoll
  - einen angepassten Schutz der Org-Einstellungen bei Hub-Kopplung
- **Öffentliche API v1:**
  - Der neue Scope `meldungen:write` und der neue Weg `POST /api/v1/report-suggestions` nehmen Meldungsvorschläge von Fremdsystemen an.
  - Der neue Fehlercode `incident_not_released` (409) bedeutet: Der Einsatz ist nicht freigegeben, oder das Modul Meldungen ist dort ausgeblendet.
  - Für die Einsatzfreigabe gelten neue Regeln für Scopes mit Einsatzbezug, lesend und schreibend. Sie lösen die bisherige Entscheidung ab.
- **Org-Einstellungen:**
  - Der Schalter „Fremdebenen im eigenen Netz“ hat einen eigenen Schreibweg (`PUT /api/org-settings/foreign-layers/lan`). Das allgemeine Speichern der Org-Einstellungen schreibt ihn nicht mehr.
  - Liefert ein Hub die Org-Einstellungen, lehnt das allgemeine Speichern jetzt immer als Ganzes mit 409 ab, auch wenn sich keiner der verteilten Werte geändert hat.
- **Versand-Anbindungen (SMTP, Matrix, Fax):** Sie prüfen in festem Takt. Ein abweichendes Intervall beim Anlegen oder Ändern wird mit 400 abgelehnt.
- **Ortung:** Beim Koppeln eines Fahrzeugs lässt sich jetzt die Instanzkopplung angeben, über die die Kennung kommt.

### Kräfte und Mittel

- **Ortung über eine Direktkopplung zweier ELW:** Ein ELW kann Ortungskennungen von einem direkt gekoppelten ELW übernehmen, nicht mehr nur über den Hub.
- Der Koppeldialog nennt bei solchen Kennungen die Herkunft („· über …“).
- Antwortet eine Quelle nicht, meldet der Dialog das nur für diese Quelle. Die Kennungen der übrigen Quellen bleiben wählbar.

### Meldungen

- **Meldungsvorschläge von Fremdsystemen** (z. B. Mesh-Knoten): Maschinelle Zugänge können Meldungen als unverifizierte Vorschläge einreichen. Daraus entsteht weder ein ETB-Eintrag noch eine Meldung, bis ein Mensch den Vorschlag übernimmt.
- Über der Meldungsliste steht der Bereich „Vorschläge · unverifiziert (n)“ mit Zeit, Herkunft (etwa Knoten, signiert oder nicht) und Wortlaut.
- **„Als Meldung übernehmen“** öffnet das Meldungsformular vorbelegt:
  - Inhalt und Absender
  - Meldeweg Funk, Art Sonstige
  - Ereigniszeit aus der Sendezeit, sonst aus dem Empfang

  Ist der Vorschlag inzwischen weg, sagt der Dialog das und bietet „Als neue Meldung erfassen“ an.
- **„Verwerfen“** fragt vorher nach, denn Verwerfen lässt sich nicht rückgängig machen.
- Übernehmen und Verwerfen brauchen Schreibrecht im Einsatz. Die Mitarbeit sieht die Vorschläge nur, Gerätekonten sehen den Bereich nicht.
- Übernommene Meldungen und Lagemeldungen tragen ein Etikett „unverifiziert übernommen“ mit ihrer Herkunft.
- Der Modulzähler der Meldungen zählt offene Vorschläge mit.
- Vorschläge verfallen nach 12 Stunden oder wenn der Einsatz nicht mehr aktiv ist. Nach 7 Tagen werden sie gelöscht.

### Lagekarte

- Das Livebild der Drohne steht jetzt im linken Kartenblock unter der Zeigerkoordinate und verdeckt sie nicht mehr. Die Breite passt sich an, das Seitenverhältnis 16:9 bleibt.
- Unter dem Livebild bleibt kein farbiger Kasten mehr auf der Karte zurück.
- „Suchlage zuschalten“ blendet die Ebene „Drohnenlage (Suchlage)“ an diesem Arbeitsplatz gleich ein. Andere Arbeitsplätze und der Lagemonitor bleiben unverändert.

### Kommunikation

- **Senden-Dialog:** Fehlt für einen Kanal die Anbindung, sperrt der Dialog die Adressen genau dieses Kanals und nennt den Grund an der Adresse, nicht mehr nur bei Matrix.
  - Ist Mail gesperrt, springt die erste Matrix-Adresse ein, und umgekehrt.
  - Faxnummern werden ohne Ersatz gesperrt.
- **Matrix-Teilzustellung:** Ging der Text hinaus, aber nicht alle Anlagen, steht im ETB „teilweise zugestellt (Text ja, n Anlagen nein)“ mit Grund. Die Versandliste zeigt denselben Zustand.
- **Matrix-Fehler** sind genauer eingeordnet:
  - Ein Schlüsselspeicher, der sich nicht öffnen lässt, erscheint als eigener Fehler mit Handlungsbedarf.
  - Ein verweigerter Schlüsselabgleich gilt als Ablehnung, nicht mehr als „ungültige Antwort“ oder „kein Zutritt zum Raum“.
  - Kurzzeitige Speicherprobleme gelten als vorübergehend.

### Verwaltung

- **Anbindungen:**
  - SMTP, Matrix und Fax zeigen jetzt „Prüfung“ statt „Abruf“: kein Intervall beim Anlegen, „Zuletzt geprüft“, „Nächste Prüfung“ und „Letzte Prüfungen“.
  - Am gekoppelten ELW lassen sich reine Meldungszugänge anlegen und ihr Code lässt sich einlösen. Weitere Rechte bleiben dort mit Begründung gesperrt.
  - An einem Spiegel ist ein Meldungszugang nicht schaltbar. Der Grund steht an der Zeile, eine bestehende Freigabe lässt sich beenden.
- **Einstellungen:**
  - Die Seite hat wieder eine einzige Speichern-Leiste.
  - Liefert der Hub die Org-Einstellungen, bleibt der Schalter „Fremdebenen“ am ELW trotzdem bedienbar, mit dem Hinweis „Wird am Hub gepflegt · außer Fremdebenen“.
  - Der Schalter gilt je Instanz, übersteht die Übernahme vom Hub und wird nicht übertragen.
- **Zugangsprotokoll:** Änderungen an Aufbewahrungsdauer, Skelett-Frist und Nachbereitung erscheinen jetzt mit altem und neuem Wert.

### Betrieb und Installation

- Die iOS-Push-Sperre eines Hubs wird nicht mehr in Lage-Snapshots eingefroren.
- Zwei gleichnamige gesperrte Hubs werden in der Hinweisleiste korrekt angezeigt.
- Gelöschte Matrix-Anbindungen hinterlassen keine Reste mehr im Speicher.

## [1.0.0-alpha.202](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.201...v1.0.0-alpha.202) (2026-11-27)

### Helfer-App

- **Aufträge melden sich deutlicher:** Ein neuer Auftrag in der Helfer-App kommt jetzt mit einem eigenen Pagerton statt mit dem Standardton für Mitteilungen.
- **Android:** Aufträge laufen über einen eigenen Benachrichtigungskanal, der als Alarm eingestuft ist. Der Ton wiederholt sich, bis jemand reagiert. Der Auftrag öffnet sich als Vollbild, auch auf dem gesperrten Gerät.
- **Erinnerung an offene Aufträge:** Ist ein Auftrag für ein gekoppeltes Gerät noch offen, erinnert die App nach 2 und nach 5 Minuten erneut daran. Damit fällt ein überhörter Auftrag nicht mehr unter den Tisch. Das gilt unter iOS und Android.

## [1.0.0-alpha.201](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.200...v1.0.0-alpha.201) (2026-11-27)

### Betrieb und Installation

- **Helfer-App erscheint mit jedem Release:** Mit jeder Freigabe einer neuen Version wird jetzt auch die Helfer-App gebaut und bereitgestellt, für iOS über TestFlight und für Android als APK. Bisher wurde sie nur bei Bedarf einzeln gebaut, sodass ein neues Release ohne passende Helfer-App erscheinen konnte.

## [1.0.0-alpha.200](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.199...v1.0.0-alpha.200) (2026-11-27)

### Betrieb und Installation

- **Linux-Programmdatei (x86_64) läuft wieder auf verbreiteten Linux-Systemen:** Sie wird jetzt wie die ARM64-Ausgabe auf Ubuntu 24.04 gebaut. Damit startet sie auch auf Systemen mit älterer glibc, zum Beispiel auf Debian 13 und im offiziellen Container-Abbild. Die Vorgängerversion 1.0.0-alpha.199 brach dort beim Start ab und wurde deshalb weder freigegeben noch ausgeliefert. Wer von einer früheren Version aktualisiert, erhält ihre Änderungen mit diesem Release.

## [1.0.0-alpha.199](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.198...v1.0.0-alpha.199) (2026-11-27)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release legt neue Tabellen und Spalten an: Ausgangskorb mit Zustellzuständen, Kanaladressen je Externer Stelle, Ortungskopplungen (auch über den Hub), Push-Anmeldungen und Quittungen der Helfer-App sowie neue Protokollarten für die PASS-Liste. Vor dem Update ein Backup anlegen.
- **Neue Anbindungsarten:** „E-Mail (SMTP)“, „Fax (sipgate)“, „Matrix“ und „Drohnenbild (HLS-Adresse)“. Jede Anbindung lässt sich vorab prüfen.
- **http im lokalen Netz:** Einige Anbindungsarten, etwa das Drohnenbild über eine HLS-Adresse, erlauben jetzt `http://` zu privaten IP-Adressen im LAN. Alle anderen Arten verlangen weiterhin `https://`.
- **Push-Relais:** Das Relais kann jetzt je Nachricht ein eigenes Thema setzen. Diese Fähigkeit ist Voraussetzung für Mitteilungen an die Helfer-App.

### Kommunikation: Senden an Externe Stellen

- **Neu: Ausgangskorb.** Freigegebene Lageberichte, Befehle und Nachforderungen lassen sich direkt an Externe Stellen senden, per **E-Mail**, **Fax** oder in einen **Matrix-Raum**. Matrix-Räume dürfen Ende-zu-Ende-verschlüsselt sein.
- An jeder Externen Stelle lassen sich jetzt Mailadressen, Faxnummern und Matrix-Räume pflegen. Der Senden-Dialog schlägt Empfänger vor und zeigt die Adressen jeder Stelle zusammen an.
- Jeder Versand wird ins Einsatztagebuch eingetragen. Die Versandliste zeigt den Zustand jedes Versands. Ein fehlgeschlagener Versand lässt sich mit „Erneut senden“ wiederholen.
- Der Server erzeugt aus dem Inhalt ein PDF. Es geht als Fax hinaus und hängt bei E-Mails als Anlage an. Anlagen werden nur bereinigt verschickt, nie im Original.
- Bei Faxen fragt Lifeline Hub nach, ob sie zugestellt wurden, und zeigt den Zustand „zugestellt“. Ist ein Dokument für ein Fax zu lang, nennt der Dialog das.
- Eine hängengebliebene Zustellung wird im laufenden Betrieb als „ungewiss“ markiert und wartet nicht mehr bis zum nächsten Neustart. Wird eine Anfrage wiederholt, geht nichts doppelt hinaus.
- Matrix: eigene Fehlermeldungen, wenn der Zugang zum Raum fehlt oder ein Verschlüsselungsproblem auftritt. Auch wenn der Server keine Größengrenze für Anlagen nennt, gibt es einen eigenen Hinweis. Formatierter Text erscheint ohne sichtbare Steuerzeichen. `matrix.to`-Links, die einen abweichenden Text zeigen, werden abgelehnt.
- Ohne Netz zeigt der Senden-Dialog einen Hinweis.

### Lagekarte

- **Neu: Fahrzeugortung.** Fahrzeuge lassen sich im Einsatz mit einer Ortung koppeln. Die Lagekarte zeigt dann die GPS-Position und markiert sie, wenn sie veraltet ist.
  - Für hauptamtliche Besatzungen gibt es einen eigenen Schalter.
  - Eine Kopplung endet, wenn das Fahrzeug den Einsatz verlässt, der Einsatz endet oder die Führung abgegeben wird.
  - Gesicherte Lagestände behalten die Position zum Zeitpunkt der Sicherung.
- **Ortung in gespiegelten Einsätzen:** Der ELW übernimmt Positionen vom Hub und kann an Kennungen des Hubs koppeln. Antwortet der Hub nicht, endet die Nachfrage nach 15 Sekunden.
- **Objekte aus Fremdebenen übernehmen:** Ein Objekt einer Fremdebene lässt sich als Zone oder freies Zeichen übernehmen. Die Herkunft bleibt vermerkt.
- Fremdebenen sind jetzt in gesicherten Ständen enthalten und werden im Speicher für den Betrieb ohne Netz berücksichtigt. Der Rückblick zeigt sie mit an, ändert sie dort aber nicht.
- **Neu: Export als GPX für Fireboard.** Der Export von Geodaten verwendet immer die Tagesfarben.
- Das Drohnenbild lässt sich jetzt auch aus einer reinen HLS-Adresse einbinden, zum Beispiel aus Suchlage.

### Lagemonitor

- **Neue Kachel „Livebild“:** Sie zeigt das Drohnenbild, wenn an der Drohnenquelle der Schalter „Livebild auf dem Lagemonitor“ eingeschaltet ist. Neben dem Livebild steht nur der nächste Programmpunkt.

### Betroffene

- **Neu: PASS-Liste für die Personenauskunftsstelle.** Sie lässt sich drucken und als CSV exportieren. Druck und Export werden protokolliert. Umlaute werden nach DIN 5007-1 sortiert. Die Personenliste bietet dafür einen eigenen Eintrag „PASS-Liste“.

### Helfer-App

- **Aufträge auf dem Handy (iOS und Android):** Die Helfer-App empfängt Aufträge mit Push-Mitteilung und kann sie mit „Übernommen“ quittieren. Am Auftrag sieht die Führung, ob er zugestellt und quittiert wurde.
- Wird ein Empfänger aus einem Auftrag entfernt, erfährt er von der Berichtigung.
- Die Push-Anmeldung endet zusammen mit der Kopplung.
- Behoben: Mitteilungen erscheinen nur noch einmal, und ein Auftrag öffnet sich aus der Mitteilung nur einmal. Der Empfang ist stabiler, wenn die Verbindung abbricht. iOS fragt die Erlaubnis für Mitteilungen ohne App-Badge an.
- Das Markenzeichen der App ist jetzt die Lebenslinie statt des roten Kreuzes.

### Lagebesprechung

- In der iOS-App öffnet eine Kalenderdatei (.ics) den Dialog „Neues Ereignis“, damit der Termin der Lagebesprechung direkt in den Kalender übernommen werden kann.

### Überblick

- Ist ein Pegelwert veraltet, steht „veraltet“ an der Stelle des Trends.
- Das Statuswort in der Verteilungsliste erscheint in der normalen Textschrift.

### Verwaltung

- Der Org-Schalter für die Fahrzeugortung liegt jetzt in der Verwaltung.
- Übernommene Stammdaten erscheinen sofort bei allen anderen Nutzern, ohne neu zu laden.

### Betrieb und Installation

- Spiegelung und Schwärzung berücksichtigen jetzt die neuen Daten des Ausgangs und der Ortungskopplung.
- Die Prüfung von Fax-Anbindungen funktioniert auch ohne Netz.

## [1.0.0-alpha.198](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.197...v1.0.0-alpha.198) (2026-11-25)

### Wichtige Änderungen

- **API-Pfade auf Englisch umgestellt:** Der Einsatz-Präfix `/api/einsaetze` heißt jetzt `/api/incidents`. Auch die Unterpfade sind englisch, darunter Personen, Verletzte, Tiere, Evakuierung, UHS, Betreuung, Verpflegung, Kräfte, Fahrzeuge, ETB, Meldungen, Aufträge, Stab, Fernmeldewesen, Lagebesprechung, Lage, Karte und Stammdaten. Auch Aktionen haben englische Namen, zum Beispiel `stand-down` statt „entlassen“, `strike` statt „streichen“ und `annul` statt „stornieren“. Externe Anbindungen und Skripte, die diese Pfade aufrufen, müssen angepasst werden. Gespeicherte und offene Spiegel-Anträge werden beim Update auf die neuen Pfade umgeschrieben.
- **Neuer Aufrufparameter `--nina false`:** Damit lässt sich die NINA-Fachebene je Instanz abschalten. Abgeschaltete Fachebenen erscheinen nicht mehr im Ebenenbaum der Lagekarte.
- **Datenbank-Erweiterungen:** Neue Migrationen für die Helfer-App, Fremdebenen, Kennungen von Stammdaten und geprüfte Stammdaten-Stände.
- **Neue Organisationsschalter:** „Ortung im Einsatz“ für die Helfer-App und ein Schalter für Fremdebenen aus dem eigenen Netz.

### Helfer-App (neu)

- Neue native Apps **Lifeline Helfer** für iOS und Android. Damit können Einsatzkräfte ihre Position an den Einsatz senden.
- Anmeldung über einen Einladungs-QR-Code am Einsatz: Die Helferin oder der Helfer löst die Einladung ein, die Leitung bestätigt. Beim Bestätigen lässt sich das Ziel noch ändern, eine Person wird nur auf Wunsch zugeordnet.
- Die Helfer-Übersicht zeigt, ob die Ortung freigegeben ist. Positionen werden mit Quelle und Zeitpunkt geführt.
- Die Apps senden nur frische Messungen und kommen auch mit ungefährer Ortung aus. Fehlen Rolle oder Ortungsfreigabe, pausieren sie, statt die Kopplung zu beenden.
- Gibt die Führung den Einsatz ab, enden alle Helfer-Kopplungen und die Personenpositionen werden gelöscht. Auch auf jedem anderen Weg endet eine Kopplung samt Position.
- Der Name der Helferin oder des Helfers steht nur in der geschwärzten Spalte.

### Lagekarte

- **Fremdebenen:** Eigene Ebenen aus GeoJSON-, KML- oder KMZ-Dateien oder von einer Adresse hinzufügen. Ebenen von einer Adresse werden nur bei Änderungen neu abgerufen. Laden und Ladefehler werden angezeigt. Zu große oder tief verschachtelte Dateien werden mit einer eindeutigen Meldung abgelehnt.
- **Export der Lagekarte** als GeoJSON oder als KMZ mit taktischen Zeichen. Der Export enthält den gezeigten Stand, Flächen bleiben geschlossen und Punkte ohne Zeichen behalten ihre Farbe.
- **Fachebene Drohne:** Eine Drohnenquelle (Suchlage) lässt sich je Einsatz zu- und abschalten; das Schalten setzt Leitungszugriff voraus. Drohnenfotos erscheinen mit Vorschau im Inspector. Das Livebild läuft in einem Videofenster und verbindet sich nach einem Fehler neu. Wird der Einsatz abgeschlossen, endet die Zuschaltung.
- **Copernicus-Satellitenbilder** als Rasterebene. Auch ältere Aktivierungen vor 2023 sind verfügbar, mit Anzeige der Lieferzeit und nur im sichtbaren Kartenausschnitt.
- **Autobahn:** Neue Ebene für Lkw-Parkplätze an Bundesautobahnen mit Rastanlagen. Verkehrsmeldungen erscheinen im Inspector, der Reisezeitverlust wird einheitlich angezeigt.
- NINA-Warnungen verlinken auf die vollständige Meldung bei warnung.bund.de.
- GeoJSON-Quellen fremder Kartenstile werden über den Server geladen.

### Lagebesprechung

- Einen Termin per Knopf in den eigenen Kalender übernehmen (ICS-Datei). Die Terminzeit steht im Dateinamen.
- Unter Android öffnen sich Kalenderdateien direkt.

### Überblick und Lagemonitor

- Der Lagemonitor zeigt keine Kacheln ausgeblendeter Module mehr. Eine wieder eingeblendete Kachel gilt nicht als Anstieg.
- Im Seitenkopf des Überblicks bleibt Platz für die Pegel-Notiz, solange der Pegel lädt.

### Verwaltung und Stammdaten

- **Stammdaten aus einer Datei einlesen:** Die Daten werden über Kennung, Erkennungsmerkmal und Name abgeglichen. Eine Vorschau zeigt das Ergebnis, bevor es in einem Schritt übernommen wird. Doppelte Kennungen gelten als Fehler, Kandidaten außer Dienst werden nicht verändert.
- **Personal aus der Mitgliederverwaltung abrufen:** Abgerufene Stände werden in der Oberfläche geprüft, bevor sie gelten. Nach der Übernahme werden alarmierte Fahrzeuge benachrichtigt.
- Veranstaltungen lassen sich über eine neue Adapter-Schnittstelle abrufen.

### Oberfläche

- Wörter erscheinen in der Textschrift statt in Festbreitenschrift. Kennungen haben eine eigene, einheitliche Darstellung.
- Die Spaltenüberschrift „Aktionen“ steht einzeilig, Tabellenköpfe sind einheitlicher gesetzt.
- Hilfekapitel werden im Hintergrund vorbereitet, die Hilfe reagiert dadurch schneller.

## [1.0.0-alpha.197](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.196...v1.0.0-alpha.197) (2026-11-24)

### Wichtige Änderungen

- **API-Routen auf Englisch umgestellt:** Fast alle Pfade der Schnittstelle haben neue, englische Namen. Das betrifft die Karte (`/api/karte` → `/api/map`), Planungen (`/api/planungen` → `/api/plans`, Programmpunkte heißen jetzt `agenda-items`), Admin-, Konto-, Organisations- und Systemrouten, die Aufbewahrung, die Instanzkopplung, die Anmeldung (Einlösen jetzt über `/redeem`), iOS-Push, den Versionsstand (`/api/release-notes`) und den Zertifikatsabruf von Webhooks. Eigene Skripte und Integrationen, die diese Pfade direkt aufrufen, müssen angepasst werden.
- **Öffentliche API v1 mit englischen Pfaden:** Auch die öffentliche API und der Lagebild-Link nutzen jetzt englische Pfade, zum Beispiel `/api/v1/alarm`. Ab Version 1.0.0 gilt eine Stabilitätszusage: v1 ändert sich dann nur noch abwärtskompatibel, inkompatible Änderungen kommen erst mit einer v2.
- **Apps brauchen Hüllen-Vertrag 2:** Desktop-, iOS- und Android-App akzeptieren nur noch Server mit Hüllen-Vertrag 2. Ältere App-Versionen und dieser Server passen nicht mehr zusammen, App und Server müssen zusammen aktualisiert werden.
- **Instanzkopplung Protokoll 6:** Gekoppelte Instanzen (Hub und ELW) müssen auf demselben Softwarestand sein. Bei abweichendem Stand erscheint jetzt eine klare Meldung.
- **Schlüssel des Geheimnisspeichers:** Der Schlüssel für die Geheimnisse der Anbindungen kann jetzt aus einer Datei gelesen werden. Für einen Schlüsselwechsel lässt sich zusätzlich der alte Schlüssel angeben. Beim Start werden dann alle gespeicherten Geheimnisse auf den neuen Schlüssel umgeschlüsselt, Reste meldet das System.
- **Datenbank-Migrationen:** Neue Migrationen für die Rücknahme von Statuswechseln, Störungsmeldungen von Anbindungen, iOS-Push-Anmeldungen, Fingerabdrücke von Webhook-Zertifikaten und die Funktion in Mitgliedschaften (nur noch für die Führung).

### Einsatztagebuch

- Die Filterleiste bleibt bei 1180 px Breite auch mit dreistelligen Zählern einzeilig.
- Der Hinweis zum Feld „Zeit“ steht jetzt in der Fußzeile statt im Feld selbst.
- Mitarbeitende können Einträge, die schon in der Lage stehen, nicht mehr berichtigen. Diese Sperre gilt über die ganze Berichtigungskette.

### Kräfte und Mittel

- **Rücknahme von Statuswechseln:** Wechsel des Personal-, Material- und Einheitsstatus lassen sich zurücknehmen, auch am gekoppelten Gerät.
- **Quittung nach Statuswechsel:** Nach jedem Statuswechsel erscheint eine Quittung, auch am Gerät.
- Eine Rücknahme räumt auch Vollzug und Quittung einer automatisch gesetzten Frist auf. Ein „Rückgängig“, das sicher scheitern würde oder einen Stand herstellen würde, den es nie gab, wird nicht mehr angeboten.
- Das Kräftebild ordnet Mittel an einer unbekannten Einheit genauso ein wie die Kräfteübersicht.
- In der Fahrzeugliste hat der Funkrufname wieder etwas mehr Platz.

### Führung

- Eine Führungsfunktion kann nur noch Mitgliedern der Führung zugewiesen werden. Die Funktionsangabe ist jetzt Freitext.
- Benachrichtigungen an eine Funktion erreichen nicht mehr Mitarbeitende und Beobachter.
- Eine Einsatzleitung ohne Mitgliedschaft im Einsatz gilt für Benachrichtigungen als nicht anwesend.

### Überblick, Fristen und Alarme

- Automatische Fristen stehen nur noch am zugehörigen Vorgang. „Nächste Marken“ zeigt jede Frist genau einmal, und der Zähler „fällig“ zählt keine Fristen doppelt.
- Hat ein Vorgang einen bereits geschlossenen Bezug, erscheint dessen Frist als Erinnerung.
- Die Paneelreihen im Überblick verrutschen nach dem ersten Aufbau nicht mehr.
- Alarmhinweise nennen jetzt auch bei Auftrag, Befehl, Lagebericht, Gefahr, Nachforderung und Chat, worum es geht.
- Die Alarmzeile des Lagemonitors lässt ausgeblendete Module weg und meldet deren Alarmquellen als gesperrt.
- Die gebündelte Alarmmarke ist breit genug für „Benachrichtigung blockiert“.

### Kommunikation

- **Informationstelefon:** Das Hinweisband erscheint auch bei Anrufen, die dasselbe Konto auf einem anderen Gerät angenommen hat. Ein älterer Anruf, der in der Liste nachrückt, zählt nicht mehr als neu.
- **Sprungpalette:** Die Schnellaktionen für Einsatztagebuch und Meldung stehen auch Mitarbeitenden zur Verfügung. Nach dem Schließen springt der Fokus an seine vorige Stelle zurück.

### Bedienung und Darstellung

- **Zoom ist frei:** Die Seite lässt sich wieder vergrößern. Auf Touch-Geräten haben Eingabefelder 16 px Schrift, damit der Browser beim Antippen nicht von selbst zoomt.
- **Bessere Lesbarkeit:** Keine Schrift ist kleiner als 11 px, Seitentitel haben 16 px, die Seitenleiste ist 64 px breit. Nebenangaben stehen in der normalen Textschrift, Zahlen in einer feinen Festbreitenschrift. Feldbeschriftungen und Abschnittsköpfe sind klarer getrennt.
- Beim ersten Aufruf zeigt jede Einsatzseite sofort ihren Kopf. In der Kräfteübersicht sind die Spaltenköpfe im Druck 7,5 pt groß.
- **Ohne Netz:** Schreibvorgänge scheitern sofort mit einer Meldung, statt unbemerkt liegen zu bleiben. Anlegedialoge bleiben dabei bedienbar.
- Kleinere Korrekturen:
  - Die Filterzeile der Aufträge bricht nicht mehr um.
  - Das Statusmenü öffnet, ohne die Seite zu verschieben.
  - In der Rückfrage hat „Weiter bearbeiten“ zuverlässig den Fokus.
  - Hinweise im Organigramm verschieben den Baum nicht mehr.
  - Detailansicht und Vorschau bei Personen laden beim Fensterwechsel nicht mehr neu.

### Anbindungen und Verwaltung

- **Störungen von Anbindungen:** Admins erhalten eine Benachrichtigung, wenn eine Anbindung gestört ist, auch in der iOS-App. Sobald ein Admin eingreift, gilt die Meldung als erledigt.
- **Zertifikats-Pinning für Webhooks:** In der Webhook-Verwaltung lässt sich der Fingerabdruck des Server-Zertifikats hinterlegen und anzeigen. Danach werden nur noch Verbindungen zu diesem Zertifikat akzeptiert.

### Instanzkopplung

- Unter engen Bedingungen kann die Führung die Mitarbeit nachtragen. Diese Nachträge werden zwischen den gekoppelten Instanzen übertragen, auch nach einem Rollentausch mit einer älteren Instanz.
- Der ELW zeigt in Einsatz, Kopplung und über ein Hinweisband an, wenn das Push-Relais den Hub für iOS-Push gesperrt hat. Die Instanzverwaltung warnt ebenfalls. Eine Sperre gilt einen Tag, danach versucht das System es erneut.
- Weitere Korrekturen:
  - Eine Meldung bleibt bei mehr als 256 Organisationen nicht mehr hängen.
  - Die Platzprüfung beim Koppeln gilt nur noch in Meldungsrichtung.
  - Ein Gegenabgleich ordnet keine Zeilen eines anderen Einsatzes mehr zu.
  - Ein Löschen über eine veraltete Herkunft bleibt im richtigen Einsatz.

### Apps (iOS, Android, Desktop)

- **iOS-Push-Benachrichtigungen:**
  - Die iOS-App empfängt Alarme über Apple Push mit verschlüsseltem Inhalt und hat dafür einen eigenen Schalter.
  - Ein Tippen auf eine Meldung öffnet den passenden Server und die passende Seite.
  - Meldungen ohne Einsatzbezug werden nicht per Push verschickt.
  - Abmelden, Deaktivieren und „Andere Sitzungen beenden“ entfernen auch die Push-Anmeldungen, auch auf einem verlorenen Gerät.
  - Sicherungen enthalten keine Geräteanmeldungen und keine Zugangsdaten zum Relais.
- **iOS ohne Server starten:** Die App startet auch ohne erreichbaren Server mit der zuletzt gespeicherten Oberfläche.
- **Neue Android-App:**
  - Jeder Server läuft in einem eigenen Profil, die Anmeldung erfolgt im Browser.
  - Dateiauswahl und Kamera funktionieren in der Oberfläche.
  - Ein eingebauter Updater installiert nur, wenn die App gerade nicht im Vordergrund läuft.
  - Neben dem laufenden Kanal gibt es einen stabilen Update-Kanal, zu jeder Freigabe erscheint eine APK.
- **Standort in den Apps:** iOS- und Android-App liefern den Gerätestandort an die Oberfläche. Ist der Standort verweigert, nennt der Hinweis in der App die passenden Einstellungen.
- **Desktop-App:** Die App prüft vor dem Laden, ob der Server zu ihr passt. Sie zeigt „Verbinde…“ und bei Unverträglichkeit eine eigene Seite. Rückmeldungen nennen jetzt die Plattform.
- **Alle Apps:** Hostnamen mit Umlauten funktionieren. Adressen auf Ports, die der eingebettete Browser sperrt, werden gleich abgelehnt. Gespeicherte Server bleiben erhalten, wenn eine neue Adresse abgelehnt wird.

### Betrieb und Installation

- **Neues Push-Relais:**
  - Eigener Dienst mit Container-Image und Betriebsdokumentation, der iOS-Push über Apples Dienst zustellt.
  - Registrierung und Versand sind begrenzt, Nachrichten werden parallel und mit Zeitlimits zugestellt.
  - Hinter einem Proxy wie Cloudflare liest das Relais die echte Client-Adresse über eine Liste vertrauter Proxys (`PUSH_RELAIS_TRUSTED_PROXIES`) und eine CDN-Liste.
- Auch der Server ermittelt die Client-Adresse hinter einem CDN über eine solche Liste.
- Eine Sicherheitslücke in einer Cookie-Bibliothek ist geschlossen.

## [1.0.0-alpha.196](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.195...v1.0.0-alpha.196) (2026-11-22)

### Wichtige Änderungen

- **Neue Einsatzrolle „Mitarbeit“:** Mitarbeitende dürfen erfassen, auch ohne Schreibrecht. Sie schreiben im Chat, laden Anhänge hoch, erfassen ETB-Einträge und Meldungen und berichtigen ihre eigenen Einträge. Sie löschen nur selbst hochgeladene Anhänge und korrigieren nichts, was schon in die Lage übernommen ist. Die Rolle kommt mit einer Datenbankmigration samt Tabellenumbau. Bei gekoppelten Instanzen wird die Rolle für ältere Gegenstellen herabgestuft und nachgeliefert, sobald die Gegenstelle sie kennt.
- **Adapter-Rahmen mit Geheimnisspeicher:** Externe Anbindungen laufen jetzt über einen gemeinsamen Rahmen. Er bringt einen Speicher für Zugangsdaten, Abrufe mit Wartezeit, einen eigenen Zustand je Adapter und eine neue Admin-Schnittstelle mit. Ändert sich das Ziel eines Adapters, werden seine gespeicherten Geheimnisse entfernt.
- **Start-Stichworte an Einsatz-Vorlagen gebunden:** Eine Migration koppelt die vorhandenen Start-Stichworte bestehender Organisationen an deren Einsatz-Vorlagen.
- **Begründete Lesesperre:** Wird der Zugriff auf einen Einsatz verweigert, nennt die Antwort jetzt einen Grund: kein Mitglied, Nachlaufzeit abgelaufen oder nicht mehr lesbar.
- **Instanzkopplung:** Eine einzelne Meldung zwischen gekoppelten Instanzen darf höchstens 192 KiB groß sein. Wird eine ID neu vergeben, ersetzt der neue Datensatz beim Gegenüber die gelöschte Zeile.
- **Neue Schnittstelle für App-Hüllen:** Ein neuer Endpunkt nennt die Serverversion und den Vertrag mit den App-Hüllen.
- **Sicherheit:** SQLite ist auf 3.54.1 angehoben. Damit ist eine gemeldete Sicherheitslücke geschlossen.

### Bedienung allgemein

- **Rundgang für neue Nutzer:** Er führt durch Einsatzliste, Einsatz, Lagekarte und Sprungpalette.
- **Hilfe zur aktuellen Seite:** Mit dem Knopf „?“ im Kopf oder den Tasten ? und F1 öffnet sich eine Seitenleiste. Sie zeigt das passende Kapitel der Anwenderhilfe und die Tastenkürzel. Neu ist außerdem eine Willkommenskarte auf der Einsatzliste.
- **Ansicht, Filter und Rollposition bleiben erhalten:** Sie stehen jetzt in der Adresse und sind nach dem Zurückgehen wieder da. Das gilt für fast alle Module. Detailseiten, Unterseiten, Druck und Verwaltung kehren über den Ortspfad zur Liste zurück, an die zuletzt gezeigte Stelle.
- **Ungespeichertes ist sichtbar:** Geänderte Felder tragen einen Punkt, offene Einzelangaben zeigen „Nicht gespeichert“.
- **Dialoge schützen Eingaben:** Sie schließen nicht mehr durch einen Klick neben das Fenster. Vor dem Verwerfen geänderter Eingaben fragen sie nach.
- **Einheitliche Erfassung:**
  - ein Sendeverb („Erfassen“ oder „Anlegen“) und klare Regeln für die Enter-Taste
  - Pflichtfehler lauten einheitlich „‹Feld› fehlt“
  - Scheitert die Prüfung, rollt die Seite zum Fehler, und der Fehler wird auch am Knopf genannt.
- **Keine stillen Korrekturen mehr:**
  - Zahlenfelder prüfen den Wert, statt ihn zu kappen.
  - Unlesbare Zeitangaben bleiben stehen und sperren das Speichern.
  - „gestern/morgen“ bleibt sichtbar.
- **Am Handy:**
  - Der Erfassungsknopf klebt am unteren Rand und über der Tastatur.
  - In Dialogen klebt nur der Abschluss, „Abbrechen“ steht im Kopf.
  - Filter liegen hinter „Filter (n)“.
  - In Liste-und-Detail-Ansichten rückt das Detail ins Bild.
- **Gleichzeitiges Bearbeiten:**
  - Eine Präsenzanzeige zeigt, wenn jemand anderes gerade dieselbe Angabe bearbeitet.
  - Zahlreiche Einzelangaben prüfen vor dem Speichern, ob sie zwischenzeitlich geändert wurden. Das betrifft Kräfte, Abschnitte, Betreuung, Lagekarte, Personen, Programmpunkte, Gefahrengebiete und die Fernmeldeskizze.
- **Status:** ein einheitlicher Status-Baustein mit Statusknopf und Tableau-Kachel. Ein FMS-Status lässt sich zurücknehmen.
- **Kürzel und Texte:**
  - Kürzel und die Schreibweise der Stärke lassen sich antippen und werden dann erklärt.
  - Die Oberfläche spricht unpersönlich, Begriffe sind vereinheitlicht.
  - Fehlermeldungen enthalten keine technischen Reste mehr.
- **Seitenkopf und Lagefläche:**
  - Der Seitenkopf ist einzeilig, Nebenwege liegen bei größerer Bedienstufe hinter „Weitere“.
  - Beim Modulwechsel erscheint sofort ein Seitengerüst.
  - Fällt auf einer Lagefläche eine einzelne Kachel aus, bleibt der Rest der Seite stehen.
- **Leistung:** Große Tabellen öffnen spürbar schneller.

### Einsatz und Rollen

- **Mitglieder beim Anlegen:** Sie lassen sich schon im Anlegedialog eines Einsatzes wählen.
- **Vorlage im Anlegedialog:** Die Vorlage ist das oberste Feld, die Stichwortliste erscheint erst beim Tippen.
- **Rollen verständlicher:**
  - Rollennamen sind vereinheitlicht.
  - Jede Rolle zeigt, was sie im Einsatz darf.
  - Gesperrte Module nennen, wer sie öffnen kann.
- **Fehlendes Recht:** Ein Direktlink ohne Recht nennt den Weg zum Zugang, statt „Erneut abrufen“ anzubieten. Eine leere Einsatzliste sagt, wer Einsätze aufnimmt.
- **Stornierte Datensätze:**
  - Eine Stornierung an einem Platz sperrt sofort die offenen Detailseiten von Personen, Tieren, Schäden und Betreuungsstellen an anderen Plätzen.
  - Es erscheint ein Hinweis, wer storniert hat.
  - Stammdaten aufgelöster Stellen sind auch serverseitig gesperrt.
- **Erinnerungen:**
  - Die Fälligkeit ist mit +30 Minuten vorbelegt.
  - Fällige Erinnerungen stehen auch im Modul unter „Achtung“.
  - Erledigen, Quittieren und Wieder öffnen laufen zuverlässig als ein Schritt.

### Einsatztagebuch

- **Systemeinträge in Echtzeit:** Sie erscheinen jetzt aus allen Modulen sofort bei allen Nutzern. Das gilt auch für Einträge aus Aufbewahrung und Löschlauf.
- **Erfassen:**
  - „Erfassen“ mit leerem Inhalt meldet „Inhalt fehlt“ am Feld.
  - Ein Kurzbefehl landet nie als Text im Tagebuch.
  - Enter im leeren Feld schaltet den Sendeweg nicht mehr um.
  - Fehlt in einer Meldung der Rufname, wird das erklärt.
- **Hinweis-Banner:** Er zählt auch Einträge desselben Kontos von anderen Geräten.
- **Druck:** Jede Seite trägt eine Laufzeile mit Einsatz und Stand, Systemeinträge sind verdichtet.

### Lagekarte

- **Neue Ebene Copernicus EMS:** Sie zeigt die Satellitenauswertung aus Copernicus EMS Rapid Mapping für den Kartenausschnitt.
- **Fehlender Einsatzort:** Ein Band weist darauf hin.
- **Esc während des Ziehens:** Wer an einem Griff zieht, beendet den Zug mit Esc sauber.
- **Kartenabruf:** Er sperrt Multicast-, reservierte und Benchmark-Netze.

### Kräfte und Mittel

- **Stärke im Seitenkopf:** Sie steht als Angabe im Kopf. Einheiten zeigen die Besatzung vor den Kopfdaten und haben eine Sprungleiste zu den Paneelen.
- **Rücknahme:** Sie setzt nicht mehr versehentlich in eine neue Einheit mit alter ID. Ohne Modulrecht nennt sie keine Namen.
- **Unterkunfts- und Betreuungsstellen (UHS):**
  - Platzkacheln wachsen mit der Fläche.
  - Stornieren und Reservieren prüfen die Belegung zuverlässig.
- **Bereitstellung:** Die Besatzungsspalte bleibt einzeilig. Die Betreuungsstellen zeigen „frei“ am Handy ohne Querscrollen.

### Betroffene

- **Personendetail:**
  - Name im Kopf und ein einziges „Bearbeiten“ im Patientenkopf.
  - Das Körperschema rollt ins Bild und zeigt Regionen.
- **Kurzeingabe „/person“:** Sie versteht Farben und „ca“, markiert Unerkanntes und nutzt am Handy die volle Breite.
- **Robustere Anzeige:** Eine unbekannte Sichtung und ein fehlender Status bringen Liste, Detail, Karte und Druck nicht mehr zum Absturz.
- **Abgleich:** Beim Bestätigen werden beide Personen erneut geprüft.
- **Leere Datensätze:** Personen und Tiere werden nicht mehr durch einen Fehlklick leer angelegt.

### Meldungen, Aufträge und Kommunikation

- **Meldungen:**
  - Die eigene Stelle ist je nach Art vorbelegt.
  - Eine Empfängerfunktion ersetzt die vorbelegte eigene Stelle.
- **Meldebild:**
  - neue Schnellfilter „ohne Auftrag“ und „Rückmeldung fehlt oder überfällig“
  - Drucken und Übernahme in einen Lagebericht als Nebenwege im Kopf
  - „In die Lage übernehmen“ zeigt je Meldung ihren eigenen Text.
- **Aufträge:** „Vollzug melden“ nennt eine leere Rückmeldung am Feld.
- **Chat und Infotelefon:**
  - Ältere Einträge laden sich beim Blättern nach oben nach.
  - Der Chat bricht auf Touch-Geräten mit Enter in eine neue Zeile um.

### Ohne Netz und Sitzung

- **Ehrlicher Sendestatus:**
  - „n nicht gesendet“ im Kopf führt zum Wiederherstellungsbereich.
  - Vorgemerkte Meldungen stehen als „Nicht gesendet“ über der Liste.
  - Bei einem Serverfehler heißt es „wird erneut gesendet“.
  - „Erfasst: n“ zählt nur, was der Server angenommen hat.
- **Gerätespeicher räumen:** Er lässt sich leeren, ohne den Speicher des aktuellen Tabs zu verlieren.
- **Sitzungsende im Betrieb:**
  - Die Arbeit wird unterbrochen, statt abzumelden.
  - Die Anmeldung erscheint als Dialog über der Seite.
  - Leseanfragen warten auf die erneute Anmeldung.
  - Live-Verbindungen bauen sich danach neu auf.

### Druck und Export

- **Einsatzakte:** Neu ist eine Druckansicht. Dazu kommt ein ZIP-Export mit Anhängen und Tabellen eines Einsatzes.
- **Druckeinstiege:** Sie heißen einheitlich „Druckansicht“. Der Seitendruck steht im Seitenkopf, der Druck eines einzelnen Objekts im Kopf des Objekts.

### Verwaltung

- **Übersicht als Einstieg:** Die Verwaltung beginnt mit einer Übersicht und einer Wertung der Bereitschaft. Am Handy ist die ganze Zeile der Sprung.
- **Adapter auf der Seite Anbindungen:** Jeder Adapter zeigt Zustand, Prüfung, Verlauf und Zugangsdaten. Zugangsdaten werden über ein Feld hinterlegt, das nur geschrieben, nie angezeigt wird.

### iOS-App

- **Erste iOS-App als Hülle um die Weboberfläche:**
  - Serverliste mit QR-Code, Prüfung von Version und Vertrag des Servers
  - getrennter Datenspeicher je Server
  - Anmeldung im Systembrowser
- **Bedienung:**
  - Rückfragen der Seite erscheinen als native Dialoge.
  - Haptik bei Erfassung, Alarm und Segmentwechsel.
  - „Zur Oberfläche“ führt von einer fremden Seite zurück.
- **Netz und Zertifikate:**
  - Ein Captive Portal oder ein Auth-Proxy gilt nicht als zu alter Server.
  - Bei einem Zertifikatsfehler erscheint eine Anleitung.
- **Im Zugangsprotokoll:** Die App meldet sich als „iOS-App“, die Anmeldung über die App als „Lifeline-App“.
- **Verteilung:** Builds kommen je Kanal (auch Alpha) über TestFlight an die passenden Testgruppen.

### Betrieb und Installation

- **Copernicus EMS:** Es steht jetzt in der Liste der Datenquellen.
- **Laufzeitumgebung:** Node.js ist auf 26.13.1 angehoben, dazu aktualisierte Rust- und JavaScript-Abhängigkeiten.

## [1.0.0-alpha.195](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.194...v1.0.0-alpha.195) (2026-11-18)

### Wichtige Änderungen

- **Gleichzeitiges Bearbeiten:** Kopfdaten des Einsatzes, Einheiten, Führungsstellen, Unfallhilfsstellen und Bereitstellungsräume prüfen beim Speichern, ob ein Feld inzwischen von jemand anderem geändert wurde. Der Server lehnt einen solchen Konflikt als „veraltet“ ab. Die Oberfläche zeigt dann einen Änderungsvermerk, statt die fremde Änderung still zu überschreiben. Schreibende Fremdsysteme müssen den Stand mitschicken, auf dem ihre Änderung beruht.
- **Einsatzabschluss neu geregelt:** Ein Dialog listet vor dem Abschluss die offenen Punkte auf. Er nennt dabei nur Inhalte aus Modulen, die die Person lesen darf. Zur Bestätigung wird der Einsatzname eingetippt. Der Abschluss schreibt „Einsatz abgeschlossen“ ins ETB und beendet Gerätekopplungen und Freigaben, auch am Spiegel. Binnen 24 Stunden lässt sich der Einsatz wieder öffnen. Dabei wird eine begonnene Nachbereitung zurückgenommen.
- **Kopplung und Archiv:** Eine Direktkopplung vor Ort macht eine Instanz nicht mehr zum Hub und sperrt keine Anbindungen. Fremdsysteme einer Organisation sperrt nur noch eine Standardkopplung.
- **Live-Verbindung:** Eine stumme Live-Leitung wird jetzt an fehlenden Lebenszeichen erkannt.

### Lage und Übersichten

- **Alarmzeile „Was brennt“:** Sie steht oben im Überblick, im Lagebild, im Großbild des Lagebilds und auf dem Lagemonitor. Der Lagemonitor nennt den Ausfall je Einheit, gezählt vom Server. Ein gescheiterter Abruf erscheint als „Stand unvollständig“.
- **Überblick:**
  - Das Kennzahlenband entfällt. Die nächsten Fristen stehen in der ersten Reihe, und im Menü heißt der Überblick „Fristen, Vorgänge, Entscheidungen“.
  - Neu ist die Startliste „Einsatz starten“. Sie führt direkt zu Einsatzort, eigener Führungsstelle und zum Anlegen eines Abschnitts.
  - Sofort- und Dringendmeldungen stehen zuoberst. Abschnittskarten nennen überfällige Rückmeldungen und Ausfälle.
- **Lagebild:**
  - Es hat ein Großbild für den Beamer.
  - Aufträge und Meldungen sind aus dem Lagebild herausgenommen.
  - Ohne Netz steht „offline“ statt „live“, und Sichtungskategorie IV heißt „abwartend“.
  - Der Hinweis auf neue ETB-Einträge sitzt im Paneelkopf.
- **Lagemonitor:**
  - Gefahrenzonen tragen Bezeichnung, Warnstufe und Bestätigung.
  - Eine Überbelegung wird als Alarm gezeigt.
  - Kartenmarken weichen dem Einsatzort und einander aus.
  - Lange Gebietsnamen brechen um, statt gekürzt zu werden.
- **Lagebesprechung:** Sie hat ebenfalls ein Großbild, und die Vorbereitung passt darin ohne Bildlauf.
- **Organigramm:** Jeder Knoten zeigt seinen Lagezustand. Eine fehlende Leitung wird einmal in einer festen Sammelzeile oben gemeldet.
- **Gefahren und Wetter:** Statt „nicht beurteilt“ steht „unbestätigt“, Stufe und Zusatz stehen in einem Etikett. Fehlt der Einsatzort, erklärt die Wetterseite das einmal.

### Übungen

- Eine Übung ist überall deutlich gekennzeichnet:
  - im Einsatzrahmen mit Band und Marke, in jeder Breite;
  - im Tab-Titel mit „ÜBUNG ·“;
  - in Einsatzliste, Einsatzwechsler, Sprungpalette und Planungsübernahme;
  - im externen Lagebild, in der Gerätehülle und auf dem Lagemonitor.
- Gedruckte Blätter tragen „ÜBUNG“ im Kopf und am Rand. Das Schriftfeld der Fernmeldeskizze beginnt mit „ÜBUNG ·“.

### Einsatztagebuch

- Eine unlesbare Zeitangabe hält das Senden an und markiert die Angabe.
- HEIC-Fotos lassen sich über das Zeilenmenü in der Großansicht öffnen. Ohne Netz meldet die Großansicht das, statt endlos umzuwandeln. Ein neuer Versuch und Abbrechen sind möglich.
- Das „/“-Menü rollt die gewählte Zeile mit und wird nie höher als der verfügbare Platz.
- Die Filterleiste bleibt bei schmalen Fenstern einzeilig.
- Das ETB steht in der Navigation unter „Führung“, „Entscheidungen“ direkt darunter.

### Lagekarte

- Die Knöpfe tragen ein Wort. Bei Bedienung per Touch ist die Leiste zunächst zugeklappt.
- Gibt es noch keinen gespeicherten Stand, steht nur der Knopf „Stand sichern“ da.
- Die Messkarte passt im Handschuh-Modus auch auf schmale Handys.
- Einheiten werden dem Abschnitt zugezählt, in dem sie stehen.

### Kräfte und Mittel

- **Stärke:**
  - Ein Abschnitt zählt, wer in ihm steht. Das gilt auch für abgestellte Einheiten und Untereinheiten mit geerbtem Abschnitt.
  - Die Stärke wird überall gleich geschrieben und bricht nicht mehr mitten im Kürzel um.
  - Kräfte an Unfallhilfsstellen zählen nur bei aktiven Stellen.
- **Kräfteübersicht** (bisher „Meldebild“): „Kräfte“ zählt Köpfe, Fahrzeuge werden gesondert gezählt. Gründe der Einfärbung erscheinen als Etiketten mit Dauer. Die Auswahlzahl erscheint nur bei gesetztem Filter.
- **Rückgängig, wo es geht:** Zurücknehmen lassen sich:
  - Entlassungen von Fahrzeugen und Personen;
  - die Herausnahme von Material, das wieder an seinen Ort kommt;
  - „Aus Einheit lösen“ und das Austragen.

  Rückgängig wird nur angeboten, solange das Objekt nicht anderweitig gebunden ist. Entlassene Fahrzeuge erscheinen nicht mehr auf der Karte.
- **Beenden und Lösen:** Auflösen und Stornieren sind an Bereitstellungsräumen, Unfallhilfsstellen und Einheiten gleich gebündelt. „Lösen“ liegt neutral im ⋮-Menü.
- **Unfallhilfsstellen und Bereitstellungsräume:**
  - Sie werden im Dialog angelegt.
  - Ihre Angaben lassen sich direkt in der Ansicht bearbeiten.
  - Die Kennzahlen der Unfallhilfsstellen sind eindeutig benannt, und die Seite läuft am Handy nicht mehr quer über.
- **Tabellen:**
  - Die Aktionsspalte ist rechts fixiert.
  - Zellen werden in einer schwebenden Bearbeitung direkt an der Zelle geändert.
  - Spaltenköpfe stehen sauber über ihren Spalten.
  - Der Spaltenschalter zeigt einen Zähler erst nach eigener Auswahl.
- **Personal, Fahrzeuge, Einheiten:** Die Qualifikation wird als Wert angezeigt und per Stift bearbeitet. Unter dem Funkrufnamen steht der Fahrzeugtyp. Einheiten erscheinen am Handy als Karten.
- **Verpflegung:** Sammlung und „Buchen“ stehen in der klebenden Leiste neben „+1“.

### Betroffene und Betreuung

- In der Navigation gibt es die Kategorie „Betroffene & Schäden“.
- Rückgängig nach dem Schließen einer Betreuungsstelle setzt den vorherigen Status wieder.
- Der Sperrgrund einer Registrierung steht neben dem Knopf.
- Die Sichtungsauswahl ist farblich überarbeitet.

### Meldungen und Kommunikation

- Lagemeldungen werden in einem einspaltigen Erfassungsdialog erfasst.
- Wird eine Chatnachricht als Meldung oder Lage heraufgestuft, legt das die Meldung im Eingang an.
- Die Meldungsliste zeigt beim Laden kein „0 offen“ mehr. Bei einem Kaltstart ohne Netz erscheint eine Fehlermeldung statt eines endlosen Ladebilds.
- Das Alter der ältesten Sofortmeldung zählt ab dem Sofortalarm.
- Alarme erscheinen in einer eigenen Alarmzone statt als Toast-Stapel. Ausblenden quittiert einen Alarm nicht.
- Eine verweigerte Benachrichtigungserlaubnis wird auch ohne Service Worker gemeldet.
- Die Fernmeldeskizze behält den Verband wie der Funkplan.

### Bedienung und Navigation

- **Kopfleiste:**
  - Sie bleibt in jeder Breite stehen, am Handy einzeilig mit Uhr.
  - Der Einsatzname hat Vorrang vor der Suche.
  - Ruhezustände erscheinen nur als Symbol, ein Wort steht nur bei einer Störung.
- **Rahmen:**
  - Modulpanel und Seitenkopf bleiben beim Rollen stehen.
  - Die Rail führt ins zuletzt besuchte Modul.
  - Module lassen sich per Link in einem neuen Tab öffnen.
  - Sprungmarken stehen als eingerückte Unteransicht.
- **Einsatzwechsel:** Der Wechsel behält das aktuelle Modul, auch aus der Sprungpalette. Die Nebenzeile nennt Einsatzart oder Beginn.
- **Sprungpalette:**
  - Neue Schnellaktionen: Meldung, Lagemeldung, Auftrag, Nachforderung und Fahrzeugstatus.
  - Die Schnellaktionen sind nach der eigenen Nutzung geordnet.
  - Treffer kommen über Wortanfang und Teilwort.
- **Benutzermenü:** „Abmelden“ steht am Menüende und fragt nach. Das Profil hat einen Reiter „Anzeige“. Die Hilfe führt mit „Zurück zu <Einsatz>“ zurück und öffnet am breiten Schirm in einem neuen Tab.
- **Nicht vorhandene Seiten und Objekte:** Sie werden einheitlich behandelt. Eine unbekannte Adresse bleibt im Einsatz und meldet „Seite nicht gefunden“. Links auf gelöschte Objekte bekommen eine Hinweisleiste. Fehler fängt jeder Rahmen einzeln ab.
- **Zugänglichkeit und Darstellung:**
  - Jeder Rahmen hat den Sprunglink „Zum Inhalt springen“.
  - Dauern, Uhrzeiten und Datenstände haben eine einheitliche Form, Kürzel werden eingeführt oder erklärt.
  - Statt Tabs und Knopfgruppen gibt es eine Segmentleiste.
  - Die Abstände folgen einem einheitlichen Raster.
  - Gelb wird sparsamer eingesetzt, und die Ortsmarke ist jetzt blau.
  - Meldungswörter und Links erreichen im Tagbetrieb ein Kontrastverhältnis von 7 : 1.
- **Druck:** Aus dem Nachtbetrieb wird im hellen Farbschema gedruckt.

### Gekoppelte Geräte

- Die Restzeit einer Kopplung wird ohne Doppelungen angezeigt.
- Fehlt der Einsatzkopf, erscheint „Einsatzart nicht geladen“ statt einer leeren Ansicht.
- Die Einheitenliste folgt dem tatsächlich wirksamen Abschnitt und zeigt die eigene Stärke.

### Betrieb und Installation

- Abstürze im Browser und in der Gerätehülle werden an den Server gemeldet.
- Die Einsatznummer eines Spiegels ist begrenzt. Freie Nummern an der Grenze werden ohne Überlauf neu vergeben.

## [1.0.0-alpha.194](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.193...v1.0.0-alpha.194) (2026-11-15)

### Wichtige Änderungen

- **Schnittstelle, Erfassung am Spiegel mit Anhängen:** Wer am Spiegel eine Erfassung mit Anhängen sendet, erhält jetzt den Statuscode 422 statt 400. Der Wortlaut der Meldung ist gleich geblieben. Die eigenen Clients behandeln beide Codes gleich; eigene Anbindungen sollten das prüfen.
- **Schnittstelle, Erfassung an einem entfernten Bezug:** Erfasst man am Spiegel an einer Zeile, die es nicht mehr gibt, antwortet der Server jetzt mit 422 und „Bezug nicht mehr vorhanden.“. Bisher kam „Bezug noch nicht beim Führer.“, und die Erfassung blieb wartend stehen.
- **Lagebild für Externe:** Geometrien von Zonen und Abschnitten enthalten nur noch Typ und Koordinaten. Zusätzliche Angaben in einer Geometrie, etwa eine Notiz, gehen nicht mehr nach außen, auch nicht auf der Stufe „öffentlich“. Geometrien ohne solche Angaben bleiben unverändert.

### Kräfte und Mittel

- **Fehlanlage stornieren:** Im Einheit-Detail heißt das letzte Paneel jetzt „Einheit auflösen oder stornieren“. Neben „Einheit auflösen“ gibt es dort den Knopf „Einheit stornieren“ mit eigener Rückfrage. Die Rückfrage nennt alle Folgen: Unter-Einheiten rücken eine Ebene hoch, und gekoppelte Geräte werden beendet. Ob eine Einheit schon Spuren hat und deshalb nicht storniert werden kann, entscheidet der Server. Lehnt er ab, steht der Grund im Paneel unter „Nicht storniert“.

### Lagekarte

- **Kreis zeichnen:** Wer mitten im Ziehen eines Kreis-Griffs Esc drückt, verliert den Griff nicht mehr. Bisher hing er danach an der alten Stelle fest und ließ sich nicht mehr greifen.
- Ein kurzes Tippen auf den Randgriff mit leichtem Zittern wird nicht mehr als Ziehen gewertet. Bisher konnte es die Kreismitte an den Rand versetzen.

### Vorplanung

- Kopf, Liste und Übernahme-Dialog einer übernommenen Vorplanung zeigen die Einsatznummer, die der Einsatz gerade trägt. Bisher stand dort nach einer Umnummerierung beim Führungswechsel die alte Nummer, im schlimmsten Fall die eines anderen Einsatzes.
- Wird der Einsatz später endgültig gelöscht, steht dort die Nummer, die er zuletzt trug.

### Instanzkopplung (Hub, ELW und Spiegel)

- **Widerspruch gegen eine Notübernahme:** Fällt der Hub danach zum Spiegel zurück, entfernt er jetzt alle Zeilen, die nicht vom Führer stammen. Ihr Inhalt bleibt in der Bruchstelle gesichert. Neue Einträge des ELW im Einsatztagebuch kommen wieder an; bisher konnte ein Eintrag mit derselben laufenden Nummer dauerhaft fehlen. Der Spiegel wird außerdem sofort neu versorgt und nicht erst bei der nächsten Änderung am ELW.
- **Nach einem Führungswechsel:** Zeilen, die im Einsatz stehen, aber vom neuen Führer noch nicht abgeglichen sind, nehmen Erfassungen weiter an. Die Erfassung wartet auf den nächsten Abgleich und wird nicht mehr irrtümlich als „Bezug nicht mehr vorhanden.“ abgelehnt.
- **„Einsätze beim Gegenüber“:** Scheitert der erste Abruf, zeigt das Paneel jetzt einheitlich „Daten nicht abrufbar“ mit dem Knopf „Erneut abrufen“.

## [1.0.0-alpha.193](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.192...v1.0.0-alpha.193) (2026-11-14)

### Wichtige Änderungen

- **Datenbank:** Neue Migrationen für Webhooks, den Führungswechsel vor Ort und die neue Benachrichtigung „Führung angefragt“. Beim ersten Start einer bestehenden Datenbank werden sie automatisch eingespielt.
- **Instanzkopplung, Protokoll 4:** Der Führungswechsel über die Direktkopplung braucht Protokoll 4. Erst alle beteiligten Instanzen auf Protokoll 3 bringen, danach auf 4 umstellen. Eine Gegenstelle mit älterem Stand zeigt einen Hinweis zum Update.
- **Einsatztagebuch, geändertes Verhalten:**
  - Systemeinträge sind jetzt standardmäßig ausgeblendet. Über die Filterleiste lassen sie sich einblenden.
  - Bei einer Meldung ist „Von“ jetzt ein Pflichtfeld.
  - Das Bilanz-Paneel entfällt. Die Zahlen stehen jetzt an den Typ-Segmenten und im Seitenkopf.
- **ETB-Druckadressen:** Eine Druckadresse ohne Auswahl druckt wieder das vollständige Tagebuch. Ältere Links, die Systemeinträge ausschließen, funktionieren weiter.
- **Neue Schnittstellen:** Webhooks für angebundene Fremdsysteme und das Einspielen von Archivblöcken über die Verwaltung (Details unter „Verwaltung“).

### Einsatztagebuch

- **Neue Erfassung mit festen Feldern:**
  - Typ, Zeit, Von, An, Meldeweg und „+ Veranlassung“ stehen in einer Feldzeile und ersetzen Chips und Einzeleditoren.
  - Von und An werden je nach Typ vorbelegt. Bei einer Meldung ist An die eigene Stelle, bei einer Anordnung ist es Von.
  - Enter in einem Feld springt in den Inhalt. Der Fokus startet im ersten leeren Pflichtfeld.
  - Gründe für fehlende oder ungültige Angaben stehen direkt am Feld, auch eine Zeit in der Zukunft schon vor dem Senden.
- **Fußzeile der Erfassung:**
  - „Auch in den Meldungseingang“ ist voreingestellt, außer beim eigenen Vermerk.
  - „Werte behalten“ übernimmt nur ausdrücklich eingegebene Werte.
  - Reiter für Entwürfe erscheinen erst ab dem zweiten Entwurf.
- **Platzsparend:** Auf niedrigen Bildschirmen, etwa 1366 × 768 im Führungskraftwagen, wird die Erfassung abhängig von der Darstellungsdichte einzeilig. Auf dem Handy ist sie eingeklappt.
- **Neue Leseansicht in Spalten:**
  - Spalten Zeit, Nr., Typ, Von → An, Inhalt und Vermerk, mit klebendem Spaltenkopf. Es passen deutlich mehr Einträge auf den Bildschirm.
  - Lange Einträge werden auf drei Zeilen gekürzt und lassen sich mit „mehr“ aufklappen.
  - Berichtigte Inhalte sind durchgestrichen.
  - Auf dem Handy gibt es eine eigene, gut lesbare Zeilenform.
- **Anhänge:** Bild-Anhänge sind über das Zeilenmenü erreichbar, als Vorschau und für Berechtigte auch als Original mit Standort.
- **Filter und Seitenkopf:**
  - Filterleiste und Seitenkopf bleiben beim Rollen stehen.
  - Der Kopf nennt die Anzahl der Einträge und der ausgeblendeten Systemeinträge.
  - Der Sendestatus vorgemerkter Einträge springt zu den betroffenen Zeilen.
- **Lesemarke und Sprungpalette:** Die Lesemarke und die Trefferzahl in der Sprungpalette zählen ausgeblendete Systemeinträge nicht mit.
- **Ohne Netz:** Die Standardansicht bleibt auch ohne Netz lesbar. Vorgemerkte Einträge stehen als jüngste Zeile unten.
- **Behoben:**
  - Ein schneller erster Tastendruck beim Betreten von Von oder An ging verloren.
  - „Nach oben“ verdeckte das Menü der jüngsten Zeile.

### Eingabe mit Vorschlägen

- Enter und Tab übernehmen den obersten passenden Vorschlag. Ein exakter Treffer steht immer ganz oben.
- Freitext wird über einen eigenen Listeneintrag „… als Freitext übernehmen“ gewählt.
- Tab ohne vorheriges Tippen überschreibt keinen bestehenden Wert mehr.

### Meldungen, Aufträge und Erinnerungen

- Die Listen abgeschlossener Meldungen, Aufträge und Erinnerungen halten nur noch einen begrenzten Seitenausschnitt. Live-Aktualisierungen bleiben dadurch auch bei langen Einsätzen schnell.
- Mit „Zu den neuesten springen“ geht es zurück an den Anfang der Liste.

### Führung und Instanzkopplung

- **Führungswechsel vor Ort:** Zwei Einsatzleitwagen können die Führung über die Direktkopplung gleichrangig wechseln, ohne Umweg über den Hub.
  - Möglich sind Übergabe, Abgabecode, Anfrage und Notübernahme. Eine Übernahme gilt nur mit Beweis.
  - Eine Anfrage entscheidet die Einsatzleitung mit „Übergeben“ oder „Ablehnen“. Dazu kommt die neue Benachrichtigung „Führung angefragt“.
  - Der Hub zieht einen Wechsel zwischen zwei Einsatzleitwagen nach.
  - Unterschriftsschlüssel werden in beide Richtungen weitergereicht. Ein Widerruf gilt je Schlüssel.
  - Gibt es mehrere Ziele, nennt der Knopf „Führung per Code … abgeben“ das jeweilige Ziel.
- **Behoben:** Wird eine neue Führungsakte an einen vorhandenen Spiegel gehängt, erfahren offene Bildschirme jetzt davon und werden vollständig abgeglichen.

### Kräfte und Mittel

- **Schichtplan:** Im Schichtplan des Einsatzes gibt es jetzt eine Helferliste. Sie ist über den Knopf „Helfer“ erreichbar und funktioniert wie in der Vorplanung. Ohne Personal ist sie gesperrt, ohne Schreibrecht nur lesbar.
- **Einheiten:** Eine Änderung mit nicht zuordenbaren Sprechgruppen wird jetzt abgelehnt, bevor etwas gespeichert ist. Vorher blieben Teiländerungen ohne Tagebucheintrag zurück.

### Betroffene und Unfallhilfsstellen

- **Personenabgleich:** Zwei gleichzeitige Entscheidungen überschreiben sich nicht mehr. Die zweite wird mit einem Konflikt abgewiesen.
- **Unfallhilfsstellen:** Beim Stornieren und Reservieren von Plätzen ist von außen nicht mehr erkennbar, ob ein fremder Platz belegt ist.

### Verwaltung

- **Archiv einspielen:**
  - System-Admins können einen Archivblock direkt in der Verwaltung unter „Aufbewahrung“ in die eigene Organisation einspielen.
  - Der Schlüssel kann als Datei oder als Text übergeben werden, optional mit Passphrase. Er wird nicht gespeichert.
  - Das Ergebnis nennt Einsatz, Frist und Inhalte und führt direkt in den Einsatz.
  - Das Einspielen ist nicht am Hub möglich und auf 256 MiB begrenzt. Für größere Archive bleibt der Befehl.
  - Der Vorgang wird mit Person in der Admin-Spur festgehalten.
- **Webhooks:**
  - An jeder Anbindung lässt sich ein Webhook einrichten. Ereignisse werden signiert und der Reihe nach an das Fremdsystem zugestellt.
  - Schlägt die Zustellung fehl, wird sie wiederholt, mit Abständen von 1 Minute bis 6 Stunden. Nach 24 Stunden ohne Erfolg wird der Webhook angehalten. Beim Wiederaufnehmen wird nachgeliefert.
  - Es gibt ein Testereignis und einen Verlauf der letzten Versuche.
  - Adressen im lokalen Netz sind nur mit ausdrücklicher Ausnahme erlaubt.
  - Nur der System-Admin sieht die vollständige Ziel-URL.
  - Die Referenz-Clients für Rust, TypeScript und Python können die Signatur prüfen.

### Betrieb und Installation

- Mehrere Speichervorgänge warten bei kurz belegter Datenbank jetzt ab, statt mit Fehler 503 abzubrechen. Betroffen sind Lage-Zonen, das Festlegen und Löschen von Kartenansichten und die Nachbereitung.
- Für das Einspielen großer Archive hinter einem Reverse-Proxy beschreibt die Betriebsdokumentation das nötige Lese-Zeitlimit.

## [1.0.0-alpha.192](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.191...v1.0.0-alpha.192) (2026-11-14)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Neue Migrationen legen die Tabellen für Ausgangsereignisse an Fremdsysteme samt Triggern an und erweitern das Zugangsprotokoll um neue Aktionen für das Archiv. Sie werden beim Start automatisch eingespielt.
- **Öffentliche Schnittstelle, neue Routen:** `GET /api/v1/events` liefert Ereignisse für Fremdsysteme. `GET /api/v1/einsaetze` und `GET /api/v1/einsaetze/{id}` lesen freigegebene Einsätze.
- **Recht „Einsätze lesen“ (`einsaetze:read`) braucht jetzt eine Freigabe:** Wie „Lage lesen“ wirkt es nur für Einsätze, die die Einsatzleitung für die Anbindung freigegeben hat. Solche Anbindungen erscheinen im Paneel „Anbindungen“ der Einsatzleitung. **Jede Änderung** an Rechten mit Einsatzbezug, ob hinzugefügt oder entzogen, beendet die Freigabe. Das wird im Einsatztagebuch vermerkt.
- **Rechner-API Unterkunft:** Neuer optionaler Parameter `einsatz_id` im Body von `POST /api/v1/rechner/unterkunft` und als Abfrageparameter an `…/richtwerte`.
- **Neue Kommandozeilenbefehle:** `archiv loeschersuchen` und `archiv personen` für Löschersuchen an archivierten Einsätzen (siehe „Aufbewahrung und Archiv“).

### Anbindungen an Fremdsysteme

- **Ereignisse abrufen:** Fremdsysteme können Änderungen an freigegebenen Einsätzen abrufen: Einsatz freigegeben, Einsatzkopf geändert, Einsatz beendet und Lage geändert. Der Abruf kann bis zu 25 Sekunden auf neue Ereignisse warten. Ereignisse werden sieben Tage aufbewahrt. Ist ein Cursor zu alt, meldet die Schnittstelle das, damit das Fremdsystem seinen Stand neu aufbauen kann.
- **Einsätze lesen:** Fremdsysteme sehen die laufenden, für sie freigegebenen Einsätze mit dem Einsatzkopf: Nummer, Bezeichnung, Stichwort, Einsatzart, Leitstellennummer, Einsatzort, Koordinate und Beginn.
- **Unterkunft mit Einsatz-Richtwerten:** Der Unterkunftsrechner kann mit den Richtwerten eines freigegebenen Einsatzes rechnen. Es gilt diese Rangfolge: Wert der Anfrage, dann Einsatz, dann Organisation, dann Basiswert. Für jeden nicht freigegebenen Einsatz antwortet die Schnittstelle mit „nicht gefunden“.
- Anleitung für Fremdsysteme und Anwenderkapitel „Anbindungen“ sind entsprechend ergänzt.

### Betroffene

- **Spürbar weniger Datenverkehr bei großen Lagen:** Ändert sich eine Person, laden offene Personenlisten, die Personenauswahl und die Betroffenen je Betreuungsstelle nur noch diese eine Zeile nach. Bisher lud jede Ansicht die ganze Liste neu, bei 2 000 Personen rund 3 MB je Tab und Änderung.
- Werden eine Einheit oder ein Abschnitt umbenannt, umgehängt oder aufgelöst, aktualisieren sich die Angaben bei den versorgten Personen sofort. Das gilt auch für Abruf aus dem Bereitstellungsraum und Abschnittsübergaben.
- Ungespeicherte Änderungen in der Liste werden durch die Aktualisierung nicht überschrieben.

### Aufträge und Befehle

- Zwei gleichzeitige Vollzugsmeldungen zum selben Auftrag erzeugen keine doppelten Einträge im Einsatztagebuch mehr. Eine Rücknahme kann einen gleichzeitigen Vollzug nicht mehr überholen. Der zweite Versuch wird abgelehnt.

### Lagekarte

- Nach einem langen Ausfall der Internetverbindung ruft der Server jede Fachebene (DWD, NINA, PEGELONLINE, ODL, Hochwasser, Luftqualität) nur noch einmal ab, statt einmal je offener Lagekarte. Bisher blieben die Ebenen bei schmaler Leitung dauerhaft offline, solange Karten offen waren.
- Ein fehlgeschlagener Abruf im Hintergrund sperrt eine Ebene nicht mehr bis zum Neustart.

### Führung und Instanzkopplung

- **Führung zurückholen ohne gekoppelte Führung:** Wurde eine Kopplung widerrufen, während die gekoppelte Führung ausgeschaltet war, blieb ein gespiegelter Einsatz bisher gesperrt. Einsatzleitung oder Admin der Einsatz-Organisation können ihn jetzt mit Angabe eines Grundes zurückholen. Paneel „Führung“ und Hinweisband zeigen die beendete Kopplung an und bieten das Zurückholen an.
- Ein gespiegelter Einsatz endet nur noch, wenn sein Führer laut Akte das Ende meldet. Das gilt auch bei fremdem Präfix.
- Ein gespiegelter Einsatz nimmt Lieferungen nur noch über eine Zuordnung seiner eigenen Organisation an. Bisher konnte er nach Widerruf und Neuzuordnung an eine andere Organisation umziehen, sodass Konten der alten Organisation einen Einsatz der neuen lesen konnten.
- Im Dialog „Einsätze beim Gegenüber“ wird die gewählte Akte über ID und Kennung zugeordnet und am Server gegengeprüft. So kann kein anderer Einsatz mehr angezeigt oder bedient werden, wenn eine ID neu vergeben wurde. Liegt unter der Akte inzwischen ein anderer Einsatz, wird die Liste sofort neu geladen.
- Widerruft das Gegenüber eine Kopplung, aktualisiert sich der Einsatzkopf in offenen Ansichten jetzt live.
- **Zurückspielen einer Sicherung am Hub:** Neue Unterschriftsschlüssel, Widerrufe und geänderte Stammdaten erreichen den ELW danach wieder zuverlässig. Der ELW räumt Schlüssel und Stammdaten ab, die der Hub nicht mehr führt. Je nach Art werden sie gelöscht oder stillgelegt, oder das Konto wird samt Sitzungen deaktiviert. Ein Hinweis an der Kopplung zeigt, was erneut übertragen wurde. Grenzen und Ablauf beschreiben die Betriebsdoku und das Kapitel „Instanzkopplung“.

### Aufbewahrung und Archiv

- **Löschersuchen für eine Person an einem archivierten Einsatz:** In der Archivakte stehen jetzt „Person per Kennung schwärzen“ (z. B. R-042, EK-17, IT-5) und „Einsatz und Archiv löschen“ zur Verfügung. Ein fälliger Personen-Antrag zeigt „wartet auf Befehl mit Archiv-Schlüssel“. Zurücknehmen lässt er sich in den ersten 24 Stunden.
- **Befehl `archiv loeschersuchen`:** Vollzieht fällige Löschersuchen mit dem Archiv-Schlüssel in allen Archivblöcken, eingrenzbar mit `--einsatz` oder `--org`. Ein Abbruch per Strg+C wirkt erst nach der laufenden Ablage. Ein Fehler an einem Einsatz hält die übrigen nicht auf.
- **Befehl `archiv personen`:** Sucht Personen in einem Archivblock. Namen erscheinen nur im Terminal, die Admin-Spur hält die Suche ohne Suchtext fest.
- Beide Befehle dürfen neben dem laufenden Server laufen. Das Zugangsprotokoll führt die neuen Aktionen „Person im Archiv geschwärzt“ und „Archiv durchsucht“.
- Wird ein Einsatz abgeräumt, verschwindet er sofort aus offenen Einsatzlisten. Bisher endete ein Klick darauf in „nicht gefunden“.

## [1.0.0-alpha.191](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.190...v1.0.0-alpha.191) (2026-11-13)

### Wichtige Änderungen

- **Der Lesezugang für externe Lagemonitore per Bearer-Schlüssel entfällt ohne Übergang.** Ab dieser Version gibt es die Schnittstelle `GET /api/lagemonitor/v1/lage`, die Schlüssel `llh_lm_…`, die Verwaltungsseite „Lagemonitore“ und das Paneel „Externe Lagemonitore“ nicht mehr. Bestehende Schlüssel gelten nach dem Update nicht mehr. Eine Migration löscht die bisherigen Lagemonitor-Zugänge und -Freigaben mit allen Inhalten. Ältere Einträge im Zugangsprotokoll der Admins bleiben lesbar.
- **Lagemonitore werden jetzt als Anbindung angebunden.** Dafür legt man unter „Anbindungen“ einen Zugang mit der Berechtigung „Lage lesen“ an. Der Lagemonitor ruft die Lage dann mit Signatur über `GET /api/v1/lage` ab. Er sieht nur den Einsatz, den die Einsatzleitung für ihn freigegeben hat.
- **Neuer Startschalter `--einwurf-allow-http`.** Der neue Einwurf-Zugang (siehe unten) nimmt Daten nur über TLS an, entweder direkt oder über einen vertrauten Proxy. Sonst lehnt er sie ab. Mit dem Schalter nimmt er Daten auch unverschlüsselt an.
- **Anzeigenamen sind auf 200 Zeichen begrenzt.** Wer ein Konto über die Schnittstelle mit einem längeren Namen anlegt oder ändert, bekommt eine Fehlermeldung. Namen, die von außen kommen (vom Hub, bei der ersten Anmeldung per SSO, von Stellvertretern), werden ohne Hinweis auf 200 Zeichen gekürzt. Vorhandene längere Namen bleiben unverändert stehen.

### Einsatztagebuch

- Eine eingetippte Ereigniszeit gilt jetzt schon, wenn man das Feld mit Tab oder Klick verlässt. Bisher bekam der Eintrag „jetzt“, wenn man danach ein weiteres Feld öffnete oder mit offenem Zeitfeld absendete.
- Liegt die Ereigniszeit in der Zukunft, schließt der Zeit-Editor, und der Grund steht am Zeit-Chip. Bisher war das Senden gesperrt, ohne dass ein Grund angezeigt wurde.
- Wer das Zeitfeld leert, bekommt wieder „jetzt“. Bisher wurde in diesem Fall noch die vorher übernommene Zeit gesendet.
- Ändert man die Zeit mit `/zeit`, während der Zeit-Editor offen ist, zeigt der Chip jetzt die neue Zeit.

### Lagekarte

- Der Griff zum Ziehen des Radius bleibt nach dem Loslassen unter dem Zeiger. Bisher sprang er bei Last, zum Beispiel auf langsamen Tablets, oder nach einem Wechsel der Zonenart an den Ostrand des Kreises.

### Anbindungen und Schnittstellen

- **Einsatz für Anbindungen freigeben:** Auf der Seite „Geräte“ gibt es das neue Paneel „Anbindungen“. Dort schaltet die Einsatzleitung, welche Anbindung mit „Lage lesen“ ihren Einsatz lesen darf.
  - Jeder Zugang liest höchstens einen Einsatz. Gibt man ihn für einen anderen Einsatz frei, liest er ab dann nur diesen.
  - Die Freigabe wirkt auch an einem gespiegelten Einsatz.
  - Freigabe und Ende stehen im Einsatztagebuch.
  - Die Freigabe endet, wenn der Einsatz abgeschlossen, die Anbindung widerrufen oder ihre Berechtigung zum Lesen entzogen wird oder der Zugang abläuft. Ein verlängerter Zugang braucht eine neue Freigabe.
  - Ohne Verbindung sind die Schalter mit sichtbarem Grund gesperrt. Kann der Stand nicht abgerufen werden, erscheint der Hinweis „Stand nicht aktuell“.
  - Eine Freigabe, die schon bestand, bevor sich die Instanz bei einem Hub angemeldet hat, wird als ruhend angezeigt und lässt sich beenden.
- **Neue Lage-Schnittstelle:** Sie liefert den Kopf des Einsatzes, Zahlen, Unfallhilfsstellen, offene Sofortmeldungen, die Lagemeldung und die Karte, aber keine Daten zu Personen. Die Karte lässt sich weglassen oder nur bei Änderungen abrufen. Ohne Freigabe kommt eine leere Antwort ohne Einsatz.
- Die Seite „Anbindungen“ zeigt, welchen Einsatz eine Anbindung gerade liest.
- Neues Kommando `lifeline-hub zugang lage`: Es prüft, ob Anbindung und Freigabe stehen. Mit `--karte` holt es auch die Karte.
- **Einwurf-Zugang für Absender ohne Signatur** (zum Beispiel BOSWatch, FE2, Divera-Webhook, OsmAnd):
  - Admins legen auf der Seite „Anbindungen“ im neuen Paneel „Einwurf-Zugänge“ einen Zugang mit Name, Zweck und Ablaufdatum an.
  - Die Adresse mit dem Schlüssel wird nur einmal angezeigt. Schlüsselwechsel und Widerruf wirken sofort.
  - Angenommen werden Alarmmeldungen und Positionen. Doppelte Alarmmeldungen werden erkannt, von jeder Kennung bleibt nur die letzte Position.
  - Alarmmeldungen werden nach 7 Tagen gelöscht, Positionen nach 24 Stunden.
  - Pro Zugang sind 30 Einwürfe pro Minute erlaubt.
  - Der Schlüssel erscheint in keinem Protokoll.
  - Das Paneel weist darauf hin, wenn Einwürfe unverschlüsselt angenommen oder mangels TLS abgelehnt werden.

### Instanzkopplung und Führung

- Löscht die führende Instanz einen Einsatz, verschwindet er beim nächsten Abgleich auch bei den Gegenübern unter „Einsätze beim Gegenüber“. Das gilt auch für Einsätze, die dort nie gespiegelt wurden. Bisher blieben sie dort dauerhaft stehen.
  - Das Ende wird über den Hub an weitere ELW weitergegeben.
  - Eine Instanz, die aus einer Sicherung zurückgespielt wurde, meldet keine Löschungen.
- Eine Notübernahme wird abgelehnt, wenn ihre Erklärung für das Gegenüber zu groß wäre. Das passiert, bevor sie lokal wirkt. Bisher konnten sich dadurch beide Seiten für die führende Instanz halten. Als Unterzeichner trägt die Erklärung höchstens die ersten 200 Zeichen des Anzeigenamens.
- Eine Notübernahme mit Unterschrift verlangt jetzt auch auf dem Server einen Admin aus der Organisation des Einsatzes, wie es die Oberfläche schon tat.

### Verwaltung

- Das Feld für den Anzeigenamen in der Benutzerverwaltung zählt die Zeichen mit und erlaubt höchstens 200. Ist ein vorhandener Name länger, lässt sich das Konto erst nach dem Kürzen speichern.

### Website

- lifeline-hub.de hat jetzt eine Sitemap und eine `robots.txt`.

## [1.0.0-alpha.190](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.189...v1.0.0-alpha.190) (2026-11-13)

### Führung

- **Führung zurückholen ohne Fehlalarm bei anderen Einsatzleitwagen:** Wenn sich die Zentrale (Hub) die Führung von einem Einsatzleitwagen (ELW) zurückholt, per Notübernahme oder durch Widerruf der Kopplung, haben andere gekoppelte Einsatzleitwagen das bisher als „Ungültige Übernahme“ gemeldet und den neuen Stand verworfen. Das passierte auch, wenn der Wechsel sie gar nicht betraf.
  - Ein Einsatzleitwagen, gegen den sich der Wechsel nicht richtet, behält den neuen Stand jetzt als offen und gibt keinen Alarm. Die Einsatzleitung bestätigt den Wechsel oder widerspricht ihm.
  - Wenn eine Zuordnung widerrufen wird, schreibt das System dazu eine eigene Erklärung („Kopplung widerrufen“). Andere Einsatzleitwagen sehen sie im Verlauf.
  - Der Alarm mit Verwerfen bleibt in drei Fällen: Es fehlt eine Erklärung, sie ist unlesbar, oder sie betrifft den eigenen Stand des Einsatzleitwagens.
  - Bei einer direkten Kopplung holt ein Widerruf die Führung weiterhin nicht zurück.
- **Anwenderdokumentation:** Das Kapitel zur Instanzkopplung beschreibt jetzt, wie der Hub die Führung zurückholt.

## [1.0.0-alpha.189](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.188...v1.0.0-alpha.189) (2026-11-13)

### Wichtige Änderungen

- **Datenbank:** Dieses Release bringt mehrere neue Migrationen mit, unter anderem für die Direktkopplung, den Maschinenzugang, Hinweise über den Hub, Archivblöcke und das Nachreichen aus der Bruchstelle. Sie laufen beim Start automatisch. Vorher eine Sicherung anlegen.
- **Öffentliche API v1:** Unter `/api/v1/` gibt es jetzt einen festen Vertrag mit eigenem OpenAPI-Dokument und stabilen Fehlercodes. Fremdsysteme melden sich über einen eigenen Maschinenzugang an. Für Anfragen ohne Längenangabe gilt die Größengrenze jetzt ebenfalls.
- **Push-Benachrichtigungen an gekoppelten ELW:** Hinweise zu einem geführten Einsatz gehen jetzt an den Hub, und der Hub verschickt den Push. Push über den Hub erhalten nur Konten, die der Hub kennt.
- **Unterschrift beim Führungswechsel:** Die eigene Unterschrift der Einsatzleitung bieten wir nur noch Admins der Organisation an, die den Einsatz führt. Ohne diese Rolle wird sie abgelehnt.

### Führung und Instanzkopplung

- **Neu: Direktkopplung vor Ort.** Zwei ELW koppeln sich im lokalen Netz direkt, ohne Hub. Grundlage ist ein beglaubigtes Zertifikat. Gegenstellen werden im Netz automatisch gefunden und lassen sich unter „Im Netz gefunden“ übernehmen. Konten und Stammdaten tragen eine Ursprungskennung. Eine Direktkopplung löst keine Hub-Nebenwirkungen aus und verschickt keine Hinweise zu Kontogeheimnissen. Wird sie widerrufen, holt das keine Führung zurück.
- **Zwei ELW an einem Hub:** Der unterlegene ELW erfährt jetzt, dass ein Dritter die Führung hat. „Einsätze beim Gegenüber“ erscheinen nur bei aktiver Zuordnung der Organisation. Ladefehler werden dort angezeigt.
- **Offene Übernahme:**
  - Sie springt nicht mehr bei jedem Meldetakt hin und her.
  - Beim Eingang und beim Bestätigen wird sie erneut geprüft.
  - Beim Widerruf eines Schlüssels verfällt sie, auch ohne Schalter.
  - Jeder übernommene Wechsel löscht eine überholte Anfrage.
- **Widerruf ohne Schalter:** Die Führungsakten bleiben erhalten.
- **Führungswechsel:** Jeder Wechsel wird in der Admin-Spur und im Einsatzkopf festgehalten. Ohne Netz sind die Aktionen der Führung gesperrt, statt mitten im Ablauf anzuhalten. Der Dialog beim Gegenüber bleibt während einer laufenden Aktion offen und beim richtigen Einsatz. Zum Zeitpunkt eines Wechsels erscheint kein doppelter Hinweis mehr.
- **Führungsakten:**
  - Sie werden auch fortgeschrieben, wenn der Einsatz am Hub verwahrt ist.
  - Eine Akte, die das Gegenüber ablehnt, wird übersprungen und hält den Abgleich nicht mehr an.
  - Nach dem Zurückspielen einer Sicherung fließen die Akten weiter. Ein Rückschritt des Zählers bleibt erkennbar, auch wenn eine Antwort verloren geht. Der Hinweis, der danach erscheint, ist in der Anwenderdoku erklärt.
- **Einsatznummer:** Wird ein gespiegelter Einsatz zum eigenen, etwa bei einer Notübernahme mit gleicher Nummer, bekommt er automatisch eine freie Einsatznummer.
- **Nur-Ansicht am Spiegel:** Auf einem Spiegel nennen die Kräfte-Seiten den Grund „Nur Ansicht“. Die Einstellungen nennen die führende Instanz.

### Spiegel und Bruchstelle

- Personen lassen sich samt Verlauf aus der Bruchstelle nachreichen.
- Das Band „Nicht übernommen“ klappt auf und bietet „Stellen“ und „Verwerfen“. Nach der letzten Erfassung klappt es wieder zu.
- Absender und Inhalt stehen in der Liste getrennt. Verweise zwischen Einträgen, die zusammen entfernt wurden, werden aufgelöst. Kann die Liste nicht nachladen, wird angeboten, die Seite neu zu laden.
- Schwärzt die führende Instanz Einträge, räumt der Spiegel seine Bruchstelle passend auf, aber nur bei einer dort unbekannten Marke.

### Kommunikation und Benachrichtigungen

- Die Push-Einstellung am gekoppelten ELW verweist auf den Hub.
- Eine Kenntnisnahme reicht nur Meldungen des Einsatzes an den Hub weiter, die tatsächlich gesehen wurden.
- Alte Benachrichtigungen werden auch am Spiegel abgeräumt.

### Fernmeldewesen

- Bei gleichzeitigen Zuordnungen von Sprechgruppen kann kein ungültiges Paar mehr entstehen.

### Verwaltung

- **Neu: Seite „Anbindungen“.** Admins legen dort Maschinenzugänge für Fremdsysteme an, ändern sie und widerrufen sie. Jeder Zugang hat eigene Leserechte und wird einzeln gedrosselt. Ein widerrufener Zugang hat keinen Schlüssel mehr.
- **Neu: Archiv-Schlüssel der Organisation.** Archive einer Einsatzakte werden in gestaffelten Blöcken abgelegt und haben eine eigene Oberfläche. Ein Archivblock lässt sich per Befehl wieder einspielen, auch bei Direktkopplungen.

### Schnittstellen

- **Maschinenzugang:** Ein Fremdsystem löst einen Einladungscode ein, prüft seine Identität und ruft die öffentlichen Schlüssel ab. Referenz-Clients in TypeScript und Python liegen bei, außerdem Testvektoren. Zugänge lassen sich auch über die Kommandozeile einrichten.
- **Neu: Rechner-API für Unterkunft und Zelte** unter `/api/v1/`, beschrieben in der API-Anleitung und in der Anwenderdoku.

### Betrieb und Installation

- Migrationen, die ohne Transaktion laufen müssen, werden jetzt trotzdem atomar eingespielt. Eine abgebrochene Migration hinterlässt keinen halben Stand mehr.
- Die Anwenderdoku zur Instanzkopplung ist aktualisiert und beschreibt jetzt die Direktkopplung, zwei ELW an einem Hub, den Widerruf bei ausgeschalteter Führung und Hinweise nach dem Zurückspielen einer Sicherung.

## [1.0.0-alpha.188](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.187...v1.0.0-alpha.188) (2026-11-12)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release spielt mehrere Migrationen ein. Sie betreffen die Führung je Einsatz, den Primärschlüssel der Planschicht-Zuordnungen, das Lagebild für Externe sowie Nachbereitung und Lebensende. Das Löschprotokoll wird dabei neu angelegt und führt jetzt auch die Art der Löschung und die Gegenstelle.
- **Vorhandene Führungsakten werden gelöscht:** Die Führung je Einsatz baut jetzt auf dem Spiegel auf. Die bisherige eigene Führungssperre am Einsatz entfällt, und vorhandene Führungsakten werden neu angelegt. Betroffen ist nur, wer die Führung je Einsatz (`LIFELINE_FUEHRUNG`) bereits eingeschaltet hatte.
- **Neue Schnittstellen:**
  - öffentlicher Abruf des Lagebilds für Externe, nur mit dem Schlüssel aus dem Link
  - abgelehnte Anträge des eigenen Kontos über alle Einsätze hinweg
  - Ändern der Nachbereitungsfrist am Einsatz
  - Abfrage von Sprechgruppen, die im Katalog und im Einsatz denselben Namen tragen
- **Sprechgruppen:** Eine Katalog-Sprechgruppe und eine Einsatz-Sprechgruppe mit gleichem Namen und gleicher Betriebsart werden jetzt mit einer Fehlermeldung abgelehnt.
- **Rückmeldungen:** Freie GitHub-Issues sind abgeschaltet. Rückmeldungen laufen nur noch über das Formular „Rückmeldung“.

### Führung und Instanzkopplung

- **Führung je Einsatz:** Gekoppelte Instanzen einigen sich je Einsatz auf genau eine führende Instanz. Dafür gibt es diese Wege:
  - Übergabe
  - Anfrage
  - Abgabe per Code
  - Notübernahme mit Grund und Admin-Unterschrift oder Code
- **Notübernahme:** Die meldende Seite gibt die Führung nie still ab. Eine gültige Übernahme wartet dort auf „Übernahme bestätigen“ oder „Widersprechen“. Eine ungültige wird verworfen, löst einen Alarm aus und wird in der Admin-Spur vermerkt.
- **Wechsel der Führung:** Wer die Führung abgibt, hält den Einsatz danach als Spiegel und stellt Anträge. Wer sie bekommt, schreibt den bisherigen Spiegel weiter.
  - Übergabe und Anfrage gehen erst, wenn der Abgleich nachgezogen hat; vorher meldet das System „Abgleich läuft noch“.
  - Offene Anträge des früheren Spiegels führt der neue Führer genau einmal aus. Fehlende Anhänge holt er beim alten Führer.
- **Bruchstelle:** Die abgelöste Seite fragt nach, was der neue Führer nicht kennt, nimmt es aus dem Einsatz und sichert es gesondert. Das Hinweisband zählt diese Einträge.
- **Anzeige:**
  - Das Paneel „Führung“ unter Einsatzdaten zeigt Übergabe, Anfrage, Notübernahme und den Verlauf.
  - Auf der Seite Instanzkopplung steht neu die Liste „Einsätze beim Gegenüber“.
  - Der Chip „Führung: …“ im Einsatzkopf erscheint nur, wenn eine andere Instanz führt.
- **Widerruf einer Org-Zuordnung:** Einsätze, die das Gegenüber führte, kommen danach zurück und bleiben nicht gesperrt.
- **Feld „Grund“:** Es zeigt einen Zeichenzähler, statt eingefügten Text still zu kürzen.
- **Zuverlässigerer Spiegel:**
  - Anhänge sind auf 32 MiB begrenzt.
  - Zu große Zeilen kommen als Hinweis an und halten den Abgleich nicht mehr auf.
  - Prüfsummen werden verlässlicher geprüft.
  - Bei vielen Spiegeln kommen alle reihum dran.
  - Abgeschlossene Spiegel behalten einen Platz im Abgleich.
- **Lagebild-Freigabe beim Führungswechsel:** ETB-Anträge aus einer Lagebild-Freigabe gehen beim Wechsel der Führung nicht mehr verloren.

### Einsatzabschluss, Nachbereitung und Aufbewahrung

- **Nachbereitungsfrist:**
  - Neue Org-Vorgabe „Nachbereitung (Tage ab Abschluss)“.
  - Der Abschluss setzt daraus das Ende der Nachbereitung und vermerkt es im ETB.
  - Einsatzleitung und Admin der Einsatz-Org können die Frist am abgeschlossenen Einsatz im Paneel „Nachbereitung“ ändern oder aufheben.
- **Verwahrung am Hub:**
  - Nach der Nachbereitung übergibt ein ELW seinen Einsatz zur Verwahrung an den Hub. Das geht nur mit Hub-Kopplung.
  - Der Hub macht aus seinem Spiegel einen eigenen Einsatz und vergibt bei einer Kollision eine neue Nummer. Erst danach räumt der ELW ab.
  - Fehlen Daten oder Anhänge, wartet die Übergabe und nennt den Grund.
  - Wird der Einsatz während der Übergabe geändert, bleibt er am ELW.
- **Gelöschte Einsätze:** Der Führer meldet sie an die gekoppelte Gegenstelle, und die räumt ihren Spiegel ab. Das gilt in beide Richtungen. Soft-gelöschte Einsätze kommen weiter an, damit Sperre und Wiederherstellung greifen.
- **Aufbewahrungsübersicht:** Sie zeigt verwahrte Einsätze mit dem Zustand „verwahrt“ und der Gegenstelle.
- **Abgelehnte Anträge nach der Verwahrung:**
  - Die eigenen abgelehnten Anträge bleiben 30 Tage nach der Ablehnung erreichbar, über alle Einsätze hinweg.
  - Sie stehen in der Betriebszeile („Anträge abgelehnt“) und im Wiederherstellungs-Drawer, jeweils mit Einsatz, vollständigen Daten, Grund und Frist.
  - Dort gibt es „Kopieren“ und „Verwerfen“.

### Lagebild für Externe

- **Links je Empfänger:** Die Einsatzleitung gibt das Lagebild auf der Seite „Geräte“ als Link je Empfänger frei.
  - Stufe „Lagebild“ oder „Öffentlich“
  - Gültig 2, 12 oder 24 Stunden oder bis zum Einsatzende
  - Der Link wird einmal mit QR-Code angezeigt und lässt sich nach Rückfrage widerrufen.
  - Die Liste nennt Öffnungen und Abrufe. Protokolliert wird ohne IP-Adresse.
- **Seite `/extern`:**
  - Aktualisiert sich alle 30 Sekunden.
  - Zeigt je nach Stufe Zahlen, Unfallhilfsstellen, Karte mit Quellenangabe und die Lagemeldung.
  - Nennt Felder, die nicht übertragen werden.
  - Meldet bei ungültigem Link „Dieser Link gilt nicht mehr.“

### Kommunikation

- **Gleichnamige Sprechgruppen:**
  - Der Auswahldialog wählt eine vorhandene Sprechgruppe gleichen Namens aus, statt eine neue anzulegen.
  - Bereits vorhandene Doppelungen zeigen die Stammdaten mit der Marke „auch lokal“ und den betroffenen Einsätzen.

### Oberfläche

- **Benutzermenü:**
  - Darstellung, Bediendichte und Helligkeit stehen unter „Anzeige“ als je eine Segmentleiste. Eine Wahl wirkt sofort, und das Menü bleibt offen.
  - Im Handschuh-Betrieb stehen Profil und Abmelden nebeneinander. Am Handy überlappen die Helligkeitsstufen nicht mehr.
- **Hilfe und Eingänge:**
  - Rückmeldung und Lizenzen sind in die Übersicht der Hilfe umgezogen.
  - Die Eingänge führen zusätzlich zu den Benachrichtigungs-Einstellungen.

### Rückmeldung

- **Formular „Rückmeldung“:** Der Eintrag „Rückmeldung“ in der Hilfe öffnet ein GitHub-Formular. Es ist mit Version, Oberfläche und Bereich vorbefüllt, nie mit Kennungen aus dem Einsatz.
- **Eingang:** Jede Rückmeldung landet automatisch im Eingang der Entwicklung und wird mit „aufgenommen“ oder „nicht-aufgenommen“ gekennzeichnet.
- **Ersatzweg und Sicherheitsmeldungen:** Ohne GitHub geht es per E-Mail an rueckmeldung@lifeline-hub.de. Sicherheitslücken lassen sich privat melden.

### Verwaltung und Datenschutz

- **Organisationslogo:** Es wird ohne Metadaten wie Gerät, Aufnahmezeit oder GPS gespeichert und ausgeliefert. Das gilt auch für bereits hochgeladene Logos. Ein Bild, das sich nicht bereinigen lässt, wird abgelehnt.
- **Gesicherte Einträge aus der Bruchstelle:** Löschersuchen nach Art. 17 DSGVO und das Schwärzen von Datenkategorien erfassen sie mit.

## [1.0.0-alpha.187](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.186...v1.0.0-alpha.187) (2026-11-11)

### Wichtige Änderungen

- **Datenbank-Migration:** Dieses Release bringt eine Migration für die Sprechgruppen-Zuordnung bei gekoppelten Instanzen mit. Sie läuft beim ersten Start der neuen Version automatisch.
- **Gekoppelte Instanzen mit unterschiedlichen Versionen:** Läuft die führende Instanz noch auf einer älteren Version, kann sie Sprechgruppen aus dem Katalog nicht mitliefern. Die gespiegelte Instanz übernimmt die übrigen Daten trotzdem. Die fehlenden Sprechgruppen-Zuordnungen holt sie automatisch nach, sobald die führende Instanz aktualisiert ist.

### Kommunikation

- **Sprechgruppen aus dem Katalog kommen auf gespiegelten Instanzen an:** Nutzt ein Einsatz Sprechgruppen aus dem Sprechgruppen-Katalog der Organisation, liefert die führende Instanz sie jetzt mit. Hat die gespiegelte Instanz dieselbe Sprechgruppe in ihrem eigenen Katalog, wird diese verwendet. Sonst legt sie eine Kopie als eigene Sprechgruppe an.
- **Änderungen am Katalog werden weitergegeben:** Wird eine Sprechgruppe im Katalog geändert, erhalten alle Einsätze die Änderung, die diese Sprechgruppe nutzen. Auf der gespiegelten Instanz folgt nur eine dort neu angelegte Kopie den Änderungen. Eine dort schon vorhandene Sprechgruppe mit demselben Namen bleibt unverändert.
- **Fernmeldeskizze:** Sprechgruppen, die nur in der Fernmeldeskizze vorkommen, werden jetzt ebenfalls an gespiegelte Instanzen übertragen.

### Betrieb und Installation

- **Abgleich gekoppelter Instanzen ist robuster:** Geht eine Antwort verloren oder kann eine Zeile nicht übernommen werden, bestätigt die gespiegelte Instanz den Empfang nur bis vor diese Zeile. So kommen beim nächsten Abgleich auch alle folgenden Daten erneut an, und es fehlt nichts still.
- **Datenschutz:** Die neuen Katalogdaten auf gespiegelten Instanzen werden beim Schwärzen personenbezogener Daten berücksichtigt.

## [1.0.0-alpha.186](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.185...v1.0.0-alpha.186) (2026-11-11)

### Wichtige Änderungen

- **KRITIS-Extrakt ist jetzt standardmäßig ausgeschaltet.** Neue Installationen laden den Deutschland-Extrakt nicht mehr von selbst herunter. Er ist 4–5 GB groß, und jeder neue Stand wird erneut geladen. Wer die KRITIS-Daten braucht, schaltet sie mit `LIFELINE_KRITIS_EXTRAKT=true` ein.

### Lagekarte

- **Offline-Karten funktionieren ohne weitere Einstellung.** Eine neue Installation bietet die Kartenregionen des Projekt-Kartendienstes direkt zum Herunterladen an. Jede Region wird über eine Prüfsumme abgesichert.
- **Der Abruf des Kartenkatalogs ist robuster.** Das Verzeichnis der verfügbaren Regionen wird beim Herunterladen auf 1 MiB begrenzt. Auch eine Antwort ohne Größenangabe kann den Server dadurch nicht mehr überlasten.
- **Der Kartenbau ist nachvollziehbar.** Er nutzt eine fest benannte Version des Bauwerkzeugs statt der jeweils neuesten.

### Betrieb und Installation

- **Neuer Vorabkanal „Beta“.** Er läuft neben „Alpha“ und hat eigene Versionsnummern (`1.0.0-beta.N`). Bereits veröffentlichte Alpha-Stände können nach Beta übernommen werden. Für Beta gibt es kein eigenes Deployment.
- **Desktop-App:** Mit dem eigenen Beta-Kanal erhalten Beta-Installationen nur Beta-Stände und stabile Versionen als Updates, keine Alpha-Stände.
- **Container-Abbilder:** Neben `:latest` gibt es jetzt die gleitenden Tags `:alpha` und `:beta`. Sie zeigen immer auf das neueste Release ihres Kanals und springen nicht auf einen älteren Stand zurück. Das gilt auch, wenn mehrere Releases kurz nacheinander erscheinen.

## [1.0.0-alpha.185](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.184...v1.0.0-alpha.185) (2026-11-11)

### Betroffene und Betreuung

- **Bezugsperson wechseln:** An der Registrierstelle kann die Bezugsperson eines Haushalts jetzt gewechselt werden.
- **Personen zwischen Haushalten umhängen:** Eine Person lässt sich in einen anderen Haushalt derselben Stelle oder in einen neuen Haushalt verschieben.
- **Bedienung:** In der Registrierliste stehen die Aktionen im Menü ⋮ neben „Abmelden“. Auf der Detailseite einer Person liegen sie als Knöpfe „Zur Bezugsperson machen“ und „Haushalt ändern“ am Haushalt.
- **Bezugsperson rückt nach:** Verlässt die Bezugsperson den Haushalt oder wird sie storniert, übernimmt eine andere Person des Haushalts. Beim Abmelden geschieht das nicht.
- **Einsatztagebuch:** Für jeden Wechsel oder jedes Umhängen entsteht ein Eintrag im Einsatztagebuch. Namen stehen darin nicht.
- **Berechtigungen:** Es gelten dieselben Rechte wie bei der Registrierung.
- **Person ohne Haushalt:** Ist eine Person an einer Stelle registriert, gehört aber noch zu keinem Haushalt, lässt sie sich auf ihrer Detailseite über „Haushalt ändern“ einem Haushalt zuordnen.
- **Offene Bearbeitung:** Solange in den Personendaten ein Feld bearbeitet und noch nicht gespeichert ist, sind die Haushalt-Aktionen gesperrt. Ein Hinweis nennt den Grund.
- **Ohne Netz:**
  - Ohne Verbindung sind die Haushalt-Aktionen gesperrt.
  - Fällt die Verbindung weg, während der Dialog offen ist, lässt sich nicht speichern und der Dialog nennt den Grund.
  - Änderungen werden nicht unbemerkt später nachgeholt.
  - Auf der Detailseite erscheint der Hinweis „Ohne Verbindung nicht änderbar“ nur noch einmal oben auf der Seite.

### Gekoppelte Geräte

- Die neuen Haushalt-Aktionen gibt es auch auf Geräten, die als Betreuungsstelle gekoppelt sind.

### Dokumentation

- Die Anwenderdokumentation hat ein neues Bild der Registrierliste. Es zeigt die Bezugsperson und das Menü ⋮.

## [1.0.0-alpha.184](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.183...v1.0.0-alpha.184) (2026-11-11)

### Wichtige Änderungen

- **Datenbank-Migration:** Dieses Update bringt eine Migration mit. Sie legt ein Änderungsprotokoll je Einsatz an, ergänzt die Einsätze um Kennung und Freigabestufe und fügt die Tabellen für gespiegelte Einsätze und Anträge hinzu. Die Migration läuft beim ersten Start automatisch.
- **Instanzkopplung, Protokoll 2:** Gekoppelte Instanzen sprechen jetzt Protokollversion 2. Ein Gegenüber mit einer älteren Version spiegelt keine Einsätze. Beide Seiten zeigen dann „Update nötig“ an.
- **Neuer Aufrufparameter `--instanz-spiegel-sekunden`:** legt fest, wie oft gespiegelte Einsätze abgeglichen werden, solange kein Einsatz aktiv ist. Bei einem aktiven Einsatz läuft der Abgleich alle 5 Sekunden.
- **Neuer Aufrufparameter `--betreiber-kontakt`** (Umgebungsvariable `LIFELINE_BETREIBER_KONTAKT`): Damit trägt jeder ausgehende Abruf zusätzlich den Kontakt des Betreibers.
- **Hintergrundbilder der Lagekarte:** Bilder, deren Metadaten sich nicht entfernen lassen, lehnt der Server schon beim Hochladen ab. Die Bilder werden außerdem nicht mehr dauerhaft im Browser zwischengespeichert.

### Einsätze über gekoppelte Instanzen (Spiegel)

- Ein Einsatz lässt sich jetzt an einer gekoppelten Instanz **spiegeln**, die ihn nicht führt. Der Spiegel zeigt den vollständigen Einsatz, ist aber schreibgeschützt. Die Daten gehen in beide Richtungen und werden nach einer Verbindungsunterbrechung nachgeholt.
- **Anträge statt Schreiben:** Wer am Spiegel eine der Erfassungen vornimmt, die auch ohne Netz möglich sind, stellt einen Antrag an die führende Instanz.
  - Die Eingabe erscheint als „beantragt“. Die führende Instanz führt den Antrag im Namen des Kontos aus und meldet das Ergebnis zurück.
  - Es gilt die Zeit, zu der der Antrag erfasst wurde, nicht die Zeit der Ausführung.
  - Eigene Anträge lassen sich einsehen und verwerfen. Erledigte Anträge werden nach 30 Tagen aufgeräumt.
- **Hinweisband am Einsatzkopf:** Es nennt Gegenstelle und Datenstand sowie die Zahl der ausstehenden und abgelehnten Anträge. Steht die Verbindung bei laufendem Einsatz länger als eine Minute, zeigt es „keine Verbindung seit …“.
- An der Instanzkopplung sind gespiegelte und gelieferte Einsätze mit ihrem Stand aufgeführt.
- **Anhänge auf Abruf:** Anhänge, Kartenbilder und UHS-Pläne werden erst geholt, wenn jemand sie öffnet. Bis dahin steht dort „wird geholt“, danach laden Vorschau und Bild von selbst nach.
- **Widerruf der Kopplung:** Er beendet den Abgleich, und offene Anträge werden mit „Kopplung widerrufen“ abgelehnt. Der Spiegel bleibt lesbar und geschützt.
- **Was am Spiegel lokal bleibt bzw. gesperrt ist:**
  - Benachrichtigungen, „gelesen“ und Quittieren werden nicht gespiegelt und bleiben lokal.
  - Fristen lassen sich nicht ändern.
  - Geräte können nicht gekoppelt werden. Die Freigabe externer Lagemonitore bleibt möglich.
- **Fremde Konten:** Hat ein Konto der führenden Instanz kein Gegenstück, erscheint es am Spiegel als Platzhalter ohne Anmeldung. So bleiben etwa die Verfasser im Einsatztagebuch erhalten. Diese Platzhalter tauchen nicht in Benutzerverwaltung und Auswahllisten auf.
- **Hintergrundläufe:** Erinnerungen, Fristen, Ankündigungen der Lagebesprechung und Aufbewahrungsläufe berücksichtigen nur Einsätze, die die eigene Instanz führt.

### Einsatztagebuch

- **Kontextmenü an der Zeitachse:** Rechtsklick, die Kontextmenü-Taste oder Umschalt+F10 öffnen an ETB-Einträgen, abgelehnten Zeilen und an den Chips der Erfassung dieselben Aktionen wie das ⋮-Menü.
  - Ein langer Druck öffnet hier bewusst kein Menü, damit sich Text am Tablet weiter markieren lässt.
  - Die Rechtsklick-Taste eines Stifts öffnet das Menü sofort.
- Solange ein Menü offen ist, hält die Zeitachse an. Danach läuft sie zuverlässig weiter, auch wenn die Zeile inzwischen verschwunden ist. Neue Einträge bleiben nicht mehr hinter dem Sammelbanner hängen.
- „Nur protokollieren“ wirkt jetzt auch, wenn diese Möglichkeit erst nachträglich angeboten wird.

### Lagekarte

- **Datenschutz:** Hintergrundbilder werden ohne Metadaten ausgeliefert, also ohne EXIF, GPS, XMP, IPTC und Kommentare. Erhalten bleibt nur die Ausrichtung. Ein Drohnenfoto verrät so weder Standort noch Gerät.
  - Das gilt auch für Bilder, die schon vorher hochgeladen wurden. Gespeichert bleibt das Original.
  - Lässt sich ein Bild nicht bereinigen, wird es abgelehnt und nie im Original ausgeliefert.

### Betrieb und Installation

- **Kennung bei ausgehenden Abrufen:** Alle ausgehenden Abrufe des Servers nennen jetzt Anwendung, Version und Projektadresse. Das betrifft Geocoder, Fachebenen, Kartendienst und Kartendownload, Anmeldung über OIDC, Web Push und Instanzkopplung. Bei Bedarf kommt der Kontakt des Betreibers hinzu (siehe oben). Bisher fehlte diese Kennung teilweise ganz oder war nur ein Platzhalter.

## [1.0.0-alpha.183](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.182...v1.0.0-alpha.183) (2026-11-10)

### Wichtige Änderungen

- **Datenbank-Migration:** Planungen bekommen einen eigenen Bearbeitungsstand. Die Migration läuft beim Start automatisch.
- **Übernahme einer Planung:** Die Vorschau „In Einsatz übernehmen“ nennt jetzt den Planungsstand, auf dem sie beruht. „Übernehmen“ schickt diesen Stand mit. Hat jemand die Planung seitdem geändert, lehnt der Server die Übernahme ab. Eigene Anbindungen an die Übernahme müssen den Stand aus der Vorschau mitschicken.

### Bedienung: Kontextmenü an weiteren Stellen

Rechtsklick, langer Druck und Umschalt+F10 öffnen an vielen weiteren Stellen ein Kontextmenü. Es zeigt dieselben Aktionen wie die Knöpfe und das ⋮-Menü.

- **Chat:** Nachrichten haben ein Kontextmenü. Auf Anhängen, Vorschaubildern und gelöschten Nachrichten bleibt das Menü des Browsers, zum Beispiel für „Bild speichern unter“.
- **Karten:** Meldungen, Nachforderungen, Aufträge, Ablösungen, Zeitfenster, Betreuungsstellen, Evakuierungsbezirke und Verpflegungsstellen haben ein Kontextmenü. Es zeigt alle Knöpfe der Karte vor den ⋮-Einträgen. Rückfragen erscheinen als Dialog, und eine gesperrte Aktion nennt ihren Grund. Wird eine Aktion hinfällig, während ihre Rückfrage offen ist, löst „OK“ sie nicht mehr aus, etwa wenn der Auftrag anderswo abgenommen wurde.
- **Tabellen und Listen:** Kontextmenüs gibt es jetzt auch in diesen Bereichen:
  - Schichtmodelle, Externe Stellen, Sprechgruppen, Verpflegungsplan und Benutzer
  - die Dienststatus-Spalte bei Fahrzeugen, Personal und Material
  - Pegel, Geräte und Lagemonitor-Zugänge
  - die Besatzung in Fahrzeugen
  - die Bild-Hintergründe, nur am Namen
  - der Kommunikationsplan, samt „+ Verbindung“

  Am Hub gepflegte Einträge haben keine Einträge im Kontextmenü.
- Der Ausgabe-Zählschirm der Verpflegung hat bewusst kein Kontextmenü.
- Enter im Kontextmenü löst nur den gewählten Eintrag aus und betätigt nicht zusätzlich das Element dahinter.

### Lageberichte, Aufträge und Befehle

- **Neu:** Jeder Abschnitt hat im Kopf ein ⋮-Menü mit diesen Einträgen:
  - „Text kopieren“
  - „In der Lesefassung zeigen“
  - „Abschnitt leeren“, mit Rückfrage und an leeren Abschnitten gesperrt

  Dieselben Einträge öffnen sich per Kontextmenü am Abschnittskopf. In der Gliederung kommt „Zum Abschnitt springen“ dazu.
- **Behoben:** Von Hand eingegebener Text geht nicht mehr verloren, wenn direkt nach dem Speichern „Leere Abschnitte aus dem Lagebild füllen“ läuft.
- **Behoben:** Wer mehrmals kurz hintereinander speichert, behält immer die zuletzt gespeicherte Fassung:
  - Beim Lagebericht konnte eine ältere Speicherung eine neuere überschreiben. Speicherungen laufen jetzt nacheinander ab, wie schon beim Befehl.
  - Das Formular zeigt nach zwei Speicherungen nicht mehr kurz den Stand der ersten. Wer in diesem Moment weitertippte, schrieb bisher auf dem älteren Text weiter.
- **Behoben:** Änderungen anderer Nutzer, die während des eigenen Speicherns eingehen, erscheinen danach zuverlässig im Formular.

### Vorplanung

- **Neu:** Bei der Übernahme in einen neuen oder laufenden Einsatz werden fehlende Einsatzabschnitte neuer Posten mit angelegt. Die Vorschau nennt die neuen Abschnitte und markiert die Posten darin, und jeder Abschnitt bekommt einen ETB-Eintrag. Das erfordert das Recht für das Modul Einsatzabschnitte. Beim Einlesen einer Datei werden keine Abschnitte angelegt.
- **Neu:** Wurde die Planung seit der Vorschau geändert, lädt der Dialog die Vorschau mit derselben Auswahl neu und meldet „Planung geändert, Vorschau neu geladen“. Andere Ablehnungen, etwa bei einer schon übernommenen Planung oder einem abgeschlossenen Einsatz, zeigt der Dialog weiter mit der Meldung des Servers.
- **Behoben:** Ist eine Qualifikation seit dem Planen deaktiviert, nennt der Hinweis sie jetzt mit Namen („Qualifikation «Bootsführer» deaktiviert, ausgelassen“) statt nur mit einer Nummer.

### Führung

- **Behoben:** „meine Stelle“ im Paneel „Offene Vorgänge“ erkennt jetzt auch S7, Fachberater und Führungshilfspersonal, nicht mehr nur S1 bis S6. Fachberater und Führungshilfspersonal werden zusätzlich über ihre Bezeichnung zugeordnet.

### Betroffene

- **Behoben (Unfallhilfsstelle):** Der Knopf „Auflösen“ ist von Anfang an so breit wie seine längste Form („Auflösen (noch … Personen)“). Bisher konnte der Seitenkopf beim Ablegen des ersten Patienten umbrechen. Dann rutschte der Grundriss nach unten, und der nächste Klick ging daneben.

### Informationstelefon

- **Behoben:** Die Aufgliederung „Nach Anliegen“ trennt Anliegen und Zahl sichtbar, also nicht mehr „Vermisstensuche1“. Sie wird auch von Screenreadern als Liste vorgelesen.

## [1.0.0-alpha.182](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.181...v1.0.0-alpha.182) (2026-11-10)

### Wichtige Änderungen

- **Datenbank-Migration:** Beim ersten Start nach dem Update wird die Datenbank automatisch erweitert, damit weitere Kataloge an gekoppelte ELW verteilt werden können.
- **Gekoppelte ELW übernehmen mehr Kataloge vom Hub:** Nach dem Update erhalten gekoppelte ELW acht weitere Kataloge vom Hub (siehe „Verwaltung“). Einträge, die vom Hub kommen, lassen sich am ELW nicht mehr bearbeiten. Betreiber gekoppelter Fahrzeuge sollten diese Kataloge künftig am Hub pflegen.

### Kräfte und Mittel

- **Kontextmenü im Schichtplan:** Ein Block im Schichtplan-Raster hat jetzt ein eigenes Menü. Es öffnet sich per Rechtsklick, durch langes Drücken oder mit der Kontextmenü-Taste bzw. Umschalt+F10. Das Menü bietet:
  - „Bearbeiten“
  - „Als nächsten Block kopieren“: kopiert den Block direkt, ohne Dialog
  - „Wechsel vollziehen …“: nur im laufenden Einsatz und nur, wenn ein Wechsel möglich ist
  - „Block löschen …“: fragt vor dem Löschen nach
- Das Menü gibt es im Einsatz und in der Vorplanung. Wer keine Schreibrechte hat, sieht weiterhin das normale Browsermenü.
- Wer einen Eintrag im Menü mit der Enter-Taste wählt, schickt den Dialog, der sich danach öffnet, nicht mehr sofort ab. Bisher wurde zum Beispiel ein Block über „Bearbeiten“ sofort gespeichert und der Dialog wieder geschlossen.

### Verwaltung

- **Weitere Kataloge für gekoppelte ELW:** Der Hub verteilt jetzt auch diese Kataloge an gekoppelte ELW:
  - Schichtmodelle
  - Einsatz-Vorlagen samt ausgeblendeten Modulen
  - Stichwort-Vorschläge
  - Verpflegungs-Vorlagen
  - Sprechgruppen der Organisation
  - ETB-Bausteine
  - Externe Stellen
  - Unterkunft-Richtwerte
- **Herkunft in den Stammdaten sichtbar:** In den betroffenen Reitern zeigt ein Abzeichen, ob ein Eintrag „vom Hub“ kommt oder „nur hier“ gepflegt wird. Bei Einträgen vom Hub steht statt der Aktionen der Hinweis „Wird am Hub gepflegt“. Eigene Einträge lassen sich weiterhin überall anlegen.
- **Vorgaben folgen dem Hub:**
  - Kommt das Standard-Schichtmodell vom Hub, kann am ELW kein eigenes Modell als Vorgabe gesetzt werden.
  - Kommt die zuständige Leitstelle vom Hub, lässt sich am ELW keine andere Externe Stelle als zuständige Leitstelle markieren.
- **Unterkunft-Richtwerte je Wert:** Jeder Richtwert ist einzeln gesperrt. Einen Richtwert, den der Hub nicht vorgibt, kann die Organisation am ELW weiterhin selbst setzen. Werte, die im Einsatz gesetzt sind, bleiben unberührt.
- **Sprechgruppen:** Verteilt werden nur die Sprechgruppen aus dem Katalog der Organisation. Gibt es mehrere Sprechgruppen mit gleichem Namen, wird eine aktive gegenüber einer stillgelegten bevorzugt.
- **Löschen am Hub:** Schichtmodelle, Einsatz-Vorlagen, Stichwort-Vorschläge und Unterkunft-Richtwerte werden am ELW nicht stillgelegt, wenn der Hub sie löscht. Verweist eine eigene Vorlage des ELW auf ein Schichtmodell, das am Hub gelöscht wurde, bleibt das Modell am ELW erhalten und gehört dann dem ELW.
- **Abgleich robuster:** Scheitert eine Löschung, weil der Eintrag noch verwendet wird, holt der ELW sie nach, sobald der Rest der Lieferung übernommen ist. Legt der Hub dabei einen gleichnamigen Eintrag neu an, wird der vorhandene übernommen, statt dass der Abgleich abbricht. Das gilt auch für Material und Fahrzeuge, die ein Einsatz verwendet.
- Das Kapitel „Instanzkopplung“ und die Beschreibung des Schichtplan-Kontextmenüs in der Anwenderdokumentation sind ergänzt.

## [1.0.0-alpha.181](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.180...v1.0.0-alpha.181) (2026-11-10)

### Wichtige Änderungen

- **Datenbank-Migration:** Das Zugriffsprotokoll für Personendaten kennt eine neue Eintragsart „Registrierliste gedruckt“. Die Migration läuft beim ersten Start der neuen Version automatisch. Danach lässt sich die Datenbank nicht mehr ohne Weiteres mit einer älteren Version öffnen.

### Betroffene – Betreuung und Verpflegung

- **Neu: Registrierliste einer Betreuungsstelle drucken.** Im Paneel „Registrierung“ gibt es den Knopf „Registrierliste drucken“. Er steht rechtsbündig in der ersten Zeile des Paneels und ist auch ohne Schreibrecht nutzbar.
- **So sieht das Blatt aus:**
  - Summen je Kostform
  - Personen nach Haushalt gruppiert, jeder Haushalt steht ganz auf einer Seite
  - eine Abhakspalte für die Arbeit vor Ort
  - ein Druckkopf mit Umfang, Stand und der Angabe, ob Gesundheitsangaben enthalten sind
- **Gesundheitsangaben nur auf Wunsch:** Unverträglichkeiten erscheinen nur, wenn „Unverträglichkeiten mitdrucken“ eingeschaltet ist.
- **Fester Stand mit „Neu laden“:** Die Druckansicht zeigt den Stand zum Zeitpunkt des Abrufs. Mit „Neu laden“ holt man den aktuellen Stand.
- **Jeder Druck wird protokolliert:** Für jede Person auf der Liste entsteht ein Eintrag „Registrierliste gedruckt“ im Zugriffsprotokoll. Dieser Eintrag ist vom Druck des Blatts einer einzelnen Person getrennt. Daten werden erst ausgegeben, wenn das Protokoll geschrieben ist.
- **Nur protokollierte Personen auf dem Blatt:** Ist eine Bezugsperson nicht mehr an der Stelle registriert, fehlt sie im Kopf des Haushalts.

### Gekoppelte Geräte

- Ein Gerät, das als „Betreuungsstelle“ gekoppelt ist, kann die Registrierliste der Stelle drucken, an die es gebunden ist.

### Dokumentation

- Die Kapitel „Betreuung“ und „Gerät Betreuungsstelle“ der Anwenderdokumentation beschreiben jetzt „Registrierliste drucken“. Das Bild zum Paneel „Registrierung“ ist in heller und dunkler Darstellung neu aufgenommen.

## [1.0.0-alpha.180](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.179...v1.0.0-alpha.180) (2026-11-10)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release bringt neue Migrationen für die Stammdaten-Verteilung, die Bestätigung von Unterschriftsschlüsseln und die Registrierstelle in der Betreuung. Eine Rückkehr auf eine ältere Version ist danach nicht ohne Weiteres möglich.
- **Passwort-Anmeldung für Admins eingeschränkt:** Eine Instanz kann die Kontodaten ihrer Organisation an gekoppelte ELW verteilen. Admins mit Passkey können sich an einer solchen Instanz nicht mehr per Passwort anmelden. Das gilt auch dann weiter, wenn die Kopplung widerrufen wurde, sofern ihr Passwort einmal an einen ELW ging. Der abgewiesene Versuch zählt nicht als Fehlversuch. System-Admins ohne Anmelde-Passkey bekommen ihre Kontodaten gar nicht an den ELW verteilt.
- **Neuer Startbefehl `admin-zugang-zuruecksetzen <benutzername>`:** Rettungsweg, wenn der letzte Admin seinen Passkey verloren hat. Der Befehl entfernt die Passkeys des Kontos, gibt ein Einmalpasswort am Terminal aus, beendet alle Sitzungen und trägt den Vorgang in die Admin-Spur ein.
- **Nachgelieferte Unterschriftsschlüssel brauchen eine Bestätigung:** Ein neuer Schlüssel, den die Gegenstelle nachliefert, gilt erst, wenn ein Admin auf der übernehmenden Seite ihn bestätigt hat. Die Schlüssel beim ersten Koppeln und Widerrufe brauchen keine Bestätigung.
- **Admin-Rolle am ELW:** Führt ein ELW mehrere Organisationen, kommt ein Admin vom Hub dort ohne Rolle an. Die Kopplung zeigt dazu einen Hinweis.

### Betreuung und Verpflegung

- **Neue Registrierstelle:** An einer Betreuungsstelle lassen sich Haushalte namentlich aufnehmen. Die Maske fragt Adresse und Kontakt einmal je Haushalt ab und zeigt jede Person in einer eigenen Zeile mit Personendaten, Kostform und Unverträglichkeiten. Nichts ist eingeklappt, die Tastaturbedienung bleibt durchgängig.
- **Registrierliste:** Zeigt die aufgenommenen Personen mit einem Überblick über die Kostformen. Personen lassen sich dort auch abmelden. Registrierungen und Abmeldungen gehen auch ohne Netz und werden nachgesendet.
- **Belegung gezählt oder namentlich:** Jede Stelle führt ihre Belegung entweder gezählt oder namentlich. Bei namentlicher Führung meldet das System die Belegung selbst, sobald sich die Zahl der Registrierten ändert. Das gilt auch, wenn eine Person die Stelle wechselt oder storniert wird. Im Meldeverlauf erscheinen diese Meldungen mit der Herkunft „Registrierung“. Eine geschlossene namentliche Stelle nimmt niemanden mehr auf.
- **Sonderkost-Vorschlag:** Die Verpflegung schlägt die Sonderkost aus den erfassten Kostformen vor. Die Zählung ist ohne Personenbezug und aktualisiert sich sofort.
- Kostform und Unverträglichkeiten lassen sich in den Personendaten bearbeiten. Unverträglichkeiten werden wie Behandlungsdaten geschützt und geschwärzt.
- Das Gerät einer Betreuungsstelle bekommt einen eigenen Reiter für die Registrierung und sieht nur die Daten der eigenen Stelle.

### Kräfte und Mittel

- **Wechsel-Leiste im Schichtplan:** Über dem Raster steht für jeden Wechselzeitpunkt ein Knopf, zum Beispiel „14:00 · 3 Wechsel“. Vergangene Zeitpunkte mit offenen Wechseln sind als „überfällig“ markiert. Wählt man einen Zeitpunkt, zeigt die Leiste seine Wechsel mit Posten, Art und Stand. Von dort lässt sich die Ablösung direkt vollziehen oder der Wechsel einer Pause bzw. UHS bearbeiten.
- **Ein Hinweis je Zeitpunkt:** Sind mehrere Schichten zum selben Zeitpunkt fällig, kommen Vorwarnung und Fälligkeit nur je einmal, etwa „15 Wechsel um 1400“. Ein Klick auf den Hinweis führt direkt zu diesem Zeitpunkt im Schichtplan. Kommt nach der Quittung noch eine Schicht dazu, meldet sich der Zeitpunkt erneut. Schichten, die nach Rangfolge abgelöst werden, melden sich weiter einzeln.
- **Ruhiger Schichtplan beim Arbeiten:** Neue, entfallene und umsortierte Posten anderer Nutzer warten hinter einem Sammelbanner, solange man im Schichtplan arbeitet. Das gilt für Fokus, Mauszeiger, Ziehen und offene Dialoge, im Einsatz wie in der Vorplanung und auf dem Handy. Entfallene Posten bleiben bis dahin als leere Zeile „(entfallen)“ stehen, Änderungen an Blöcken erscheinen sofort.

### Patientenablage

- Scheitert die Zustellung einer RTW-Meldung, erscheint die neue Person trotzdem sofort live in den anderen Ansichten.

### Instanzkopplung (Hub und ELW)

- **Stammdaten vom Hub:** Der Hub verteilt seine Stammdaten an gekoppelte ELW und liefert sie bei jeder Meldung nach. Dazu gehören Fahrzeuge, Material, Personal, Qualifikationen, Status-Kataloge, Einheitstypen, Einheiten-Vorlagen, Führungsfunktionen, Org-Einstellungen und Benutzerkonten. Eine Organisation bezieht ihre Stammdaten nur aus einer Kopplung.
- **Herkunft sichtbar:** Listen und Detailseiten zeigen „vom Hub“ oder „nur hier“. Zeilen vom Hub sind am ELW gesperrt („Wird am Hub gepflegt“). Nach dem Widerruf der Kopplung gehören sie der Instanz.
- **Anmeldung am ELW ohne Netz:** Passwort, zweiter Faktor und Pflicht zum Passwortwechsel gehen Ende-zu-Ende verschlüsselt an den ELW. Voraussetzung ist, dass dort die Verschlüsselung des Datenträgers bestätigt ist. Ein Einmalpasswort, das vor Ort vergeben wurde, gilt so lange, bis am Hub ein neues Passwort gesetzt wird.
- **„ELW verloren“:** Widerruft die Zuordnung zum verlorenen ELW. Passwort und zweiter Faktor aller Konten, die dorthin verteilt wurden, werden ungültig, und ihre Sitzungen werden beendet. Das geht auch nach einem normalen Widerruf noch.
- **„Stammdaten erneut abgleichen“:** Steht auf der meldenden Seite zur Verfügung. Die Kopplungsseite zeigt den Stand der Stammdaten und Hinweise, zum Beispiel bei Namenskonflikten zwischen Konten.
- **Schlüssel bestätigen:** Wartende Schlüssel werden in einem Dialog bestätigt. Er zeigt Fingerabdruck, Inhaber, Unterzeichner und Zeitpunkt, zur Bestätigung gibt man die letzten vier Zeichen des Fingerabdrucks ein. Ein Schlüssel lässt sich nach Rückfrage auch zurückweisen und kann danach nicht wieder aufleben. Die Kopplung zeigt wartende Schlüssel an und warnt, wenn die eigene Organisation keinen gültigen Schlüssel mehr hat.

### Verwaltung

- **Letzter Schlüsselhalter:** Beim Deaktivieren des letzten Admins mit Unterschriftsschlüssel fragt die Benutzerverwaltung nach und nennt die Kopplungen, die danach neu aufgebaut werden müssen. Beim Herabstufen warnt der Bearbeiten-Dialog. Das Deaktivieren selbst bleibt möglich.
- Vergibt man einem Admin mit Passkey-Pflicht ein Einmalpasswort, werden seine Anmelde-Passkeys entfernt. Das Zugangsprotokoll nennt ihre Zahl.
- Am verteilenden Hub zeigt die Benutzerverwaltung Admins ohne Passkey an. Konten vom Hub lassen sich am ELW nicht bearbeiten.

## [1.0.0-alpha.179](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.178...v1.0.0-alpha.179) (2026-11-09)

### Wichtige Änderungen

- **Datenbank-Migration:** Beim ersten Start nach dem Update legt Lifeline Hub eine neue Tabelle für die Programmpunkte der Vorplanung an. Vorhandene Daten bleiben unverändert.

### Vorplanung

- **Programmpunkte schon in der Vorplanung:** Eine Planung hat jetzt den Reiter „Ablauf“. Dort lässt sich das Programm einer Veranstaltung vorab erfassen. Bedienung und Grenzen sind dieselben wie bei den Einsatzdaten: höchstens 100 Zeichen je Programmpunkt und höchstens 50 Programmpunkte je Planung.
- **Übernahme in den Einsatz:** Bei der Übernahme einer Planung gehen die Programmpunkte in den Einsatz mit. Die Vorschau zeigt vorher, welche Punkte neu sind und welche es im Einsatz schon gibt. Als vorhanden gilt ein Punkt mit derselben Bezeichnung (Groß- und Kleinschreibung zählt nicht) und demselben Zeitpunkt.
- Hätte der Einsatz nach der Übernahme mehr als 50 Programmpunkte, bricht die Übernahme mit einer Fehlermeldung ab. Es wird nichts stillschweigend weggelassen.
- Das Einsatztagebuch hält fest, wie viele Programmpunkte übernommen wurden.
- Nach der Übernahme lässt sich das Programm der Planung nicht mehr ändern.
- Die Demo-Planung „Stadtfest Musterstadt“ enthält jetzt ein Beispielprogramm.
- Die Anwenderdokumentation hat ein neues Kapitel dazu.

### Betrieb und Sicherheit

- In der eingebauten SQLite-Datenbank gibt es eine bekannte Sicherheitslücke (CVE-2026-119375). Ein Update, das sie behebt, ist mit der verwendeten Datenbankbibliothek noch nicht möglich. Für einen Angriff wäre ein fremd geschriebenes Paar aus Datenbankdatei und zugehöriger Protokolldatei nötig. Lifeline Hub öffnet aber nur eigene Dateien und entfernt diese Begleitdateien vor jeder Wiederherstellung. Die Lücke ist deshalb befristet bis 30.11.2026 von der automatischen Sicherheitsprüfung ausgenommen. Sie wird geschlossen, sobald die Bibliothek ein Update erlaubt.

## [1.0.0-alpha.178](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.177...v1.0.0-alpha.178) (2026-11-09)

### Wichtige Änderungen

- **Das Modul „Stab“ entfällt, samt Presse- und Medienarbeit (S5).** Mit dem Update werden die Stab-Seite, die Besetzung, die Checkliste, das Presse-Log, die Pressemitteilungen und die Medienkontakte entfernt. **Diese Daten werden beim Start aus der Datenbank gelöscht.** Pressemitteilung gibt es nicht mehr als Dokumentart. Wer alte Adressen der Stab- oder Presseseiten aufruft, landet im Einsatz. Offene Löschersuchen für Medienkontakte gelten als erledigt. Ein neues Löschersuchen für einen Medienkontakt wird abgelehnt, alte bleiben in der Akte lesbar. **Vor dem Update eine Sicherung anlegen.**
- **Führungsfunktionen (EL, S1–S7) kommen jetzt aus den Mitgliedern des Einsatzes.** Gepflegt werden sie unter Einstellungen → Zugriff, nicht mehr über die Stab-Besetzung. Nach dem Update müssen die Funktionen dort neu vergeben werden. Ein eigenes Modulrecht braucht man dafür nicht mehr. Eine Funktion kann mehrere Träger haben, die Namen stehen dann alphabetisch.
- **Das Informationstelefon ist ein eigenes Modul.** Es hat eine eigene Adresse, die alte Adresse leitet weiter. Rollen und Sichtbarkeiten werden vom bisherigen Stab-Modul übernommen, auch in Einsatz-, Organisations- und Startvorlagen.
- **Mehrere neue Datenbank-Migrationen** für Vorplanung, Instanzkopplung, Wechsel aus dem Schichtplan, RTW-Anforderung und den erweiterten Maßnahmenkatalog. Sie laufen beim ersten Start automatisch.
- **Neue Startoptionen** für die Instanzkopplung: `--instanz-name` und `--instanz-melden-sekunden`.

### Vorplanung

- **Neu: Dienste planen, bevor es einen Einsatz gibt.** Eine Planung hat eine Liste, einen Kopf, der sich direkt in der Ansicht bearbeiten lässt, und die Reiter Plan, Posten und Helfer. Der Plan bietet dasselbe Raster, denselben Blockdialog und „Schichten erzeugen“ wie der Schichtplan im Einsatz. Auf dem Handy erscheinen alle Blöcke je Posten als Liste.
- Posten und Helfer lassen sich in Serie anlegen („Speichern und nächste“, wahlweise mit „Werte behalten“).
- Die Liste zeigt je Planung Soll, Ist, Offen und Konflikte.
- **Planen dürfen** System-Admins und organisationsweite Führungskräfte. „Planungen“ erscheint in der Kopfleiste und in der Befehlspalette nur für sie.
- **Drucken und Excel:** Eine Planung druckt dieselben Aushänge und Schichtzettel wie der Schichtplan eines Einsatzes und lässt sich als Excel-Mappe ausgeben.
- **Übernahme in einen Einsatz:** „In Einsatz übernehmen“ legt einen neuen Einsatz an (wahlweise mit Einsatz-Vorlage) oder ergänzt einen laufenden Einsatz der eigenen Organisation. Vor dem Schreiben zeigt eine Vorschau, was entsteht:
  - Posten werden Einheiten oder UHS.
  - Stamm-Personal und Helfer kommen in den Plan des Einsatzes.
  - Das Einsatztagebuch nennt die Planung.
  - Danach ist die Planung nur noch lesbar, und die Liste zeigt „übernommen in …“.
  - Eine Übernahme ohne jede Änderung in einen laufenden Einsatz wird abgelehnt.
- Planungen werden 90 Tage nach ihrem Ende automatisch gelöscht.
- Die Demo-Lage „Stadtfest“ bringt die Planung „Stadtfest Musterstadt“ mit.
- Korrigiert: Bei der Zeitumstellung beginnen die Tage jetzt richtig. Das Soll eines Postens reicht bis 200 Personen.

### Kräfte und Mittel – Schichtplan und Ablösung

- **Schichtplan drucken:**
  - „Je Posten“ druckt einen Aushang je Einheit oder UHS mit Zeiten, Eingeteilten und offenen Plätzen.
  - „Je Person“ druckt einen Schichtzettel mit Pausen und Stunden ohne Pausen.
  - Jedes Blatt beginnt auf einer neuen Seite.
  - Ohne das Modul Personal erscheint nur die Besetzung als Zahl.
- **Excel-Mappe:** Der Schichtplan lässt sich mit den Blättern Austausch, Übersicht, Je Posten, Je Person und Befunde ausgeben. Liest man die Mappe wieder in denselben Einsatz ein, ergibt sich „unverändert“.
- **Schichtplan-Datei einlesen (Excel oder CSV):**
  - Eine Vorschau ordnet Posten (Einheit, UHS, Pause) und Personen zu, jede Zuordnung lässt sich ändern.
  - Geschrieben wird erst mit „Übernehmen“. Ein zweiter Lauf derselben Datei ändert nichts.
  - Unbekannte Personen werden Helfer des Plans.
  - Eine Beispieldatei „Stadtfest“ liegt bei.
- **Schneller planen:**
  - Mit Strg oder Alt beim Loslassen wird aus dem Verschieben eine Kopie.
  - „Als nächsten Block kopieren“ legt einen Block mit gleicher Dauer direkt im Anschluss an.
  - Das Qualifikationssoll lässt sich im Blockdialog einstellen.
  - „Schichten erzeugen“ steht neben „Block anlegen“ und nennt jeden überschnittenen Block.
- **Fälligkeit laut Schichtplan:** Die Ablösung richtet Fälligkeit und Vorwarnung nach dem Plan. Beim Vollzug übernimmt die Art „Laut Plan“ die Besetzung des Folgeblocks. Endet ein Posten, wird das Abziehen vorgeschlagen.
- **Wechsel an der UHS und Pausen aus dem Plan vollziehen:**
  - „Wechsel vollziehen“ im Blockdialog bringt Kommende an die UHS und nimmt sie den Gehenden.
  - Ein Pausenblock setzt einen Status, den man im Statuskatalog als „Pause im Schichtplan“ kennzeichnet.
  - Wechsel lassen sich zurücknehmen.
- **Höchstdienst und Mindestruhe einstellen:** Das neue Paneel „Dienst und Ruhe“ liegt unter Einstellungen › Ablösung und hat „Vorgaben wiederherstellen“ mit Rückgängig. Der Schichtplan zeigt die Werte in einer Lesezeile.
- **Einsatzdauer im Blick:** Meldebild und Personal-Seite kennzeichnen „zu lang“ und „Ruhe zu kurz“ gegen diese Grenzwerte. Es gibt keinen Alarm. Geänderte Grenzwerte erreichen auch Nutzer ohne das Modul Ablösung sofort.

### Betroffene

- **Leichte Fälle in einem Schritt:**
  - „Versorgt und entlassen“ gibt es in der Betroffenenliste und am UHS-Tablet.
  - Erfasst werden Anlass, bis zu drei Maßnahmen und optional Name und Alter.
  - Die Kurzeingabe kennt dafür z. B. „+kuehl“ und „>entl“.
  - Ohne Netz wird der Fall vorgemerkt.
- Der Maßnahmenkatalog enthält neu Wundversorgung, Kühlung, Lagerung und Betreuung/Gespräch.
- **Kontakte am Handy der Einheit:** Der neue Reiter „Kontakte“ bietet die Ausgänge Entlassen, Zur UHS und RTW nötig. „RTW nötig“ erzeugt sofort eine Meldung „RTW angefordert“, die bestätigt werden muss. Am Gerät erscheinen keine Personalien.

### Führung

- Das Organigramm zeigt eine Stabsstelle, sobald ein Mitglied S1–S6 führt.
- Der Kommunikationsplan füllt die Spalte „Besetzung“ aus den Mitgliedern.
- Eigene Lage und Einsatzbericht haben jetzt „Führungsfunktionen“ statt „Stab“.
- Empfängerfelder, Vorschläge im Einsatztagebuch und Chat-Erwähnungen nehmen die Namen aus den Mitgliedern.

### Einsatzbericht

- Der neue Block „Hilfeleistungen“ zählt Kontakte nach Anlass, Stunde, Verbleib, Transporten, Verweigerungen gegen ärztlichen Rat und versorgender Einheit.
- Neue Voreinstellung „Kurzbericht für den Auftraggeber“.
- Neue Anlage „Materialverbrauch“ mit den ausgegebenen Mengen der Verbrauchsgüter.

### Bedienung

- **Kontextmenü an Datensätzen:** Rechtsklick, langer Druck oder Umschalt+F10 öffnen an Listenzeilen, Karten und Elementen der Fernmeldeskizze dieselben Aktionen wie das ⋮-Menü.

### Verwaltung

- **Neu: Instanzkopplung.** Zwei Lifeline-Hub-Installationen lassen sich über einen Einmal-Code koppeln und tauschen danach signierte Meldungen aus. Die neue Seite unter Einstellungen zeigt:
  - die Identität mit Fingerabdruck,
  - gekoppelte Instanzen mit Zustand und Hinweisen,
  - die Unterschriftsschlüssel der Org-Admins (per Passkey, mit Gegenzeichnung und Widerruf).
- Einen Widerruf reicht die Instanz nach, bis die Gegenseite ihn bestätigt.
- Lesen darf, wer die Verwaltung sieht, handeln nur der System-Admin.
- Das Zugangsprotokoll zeigt die Vorgänge der Instanzkopplung.

## [1.0.0-alpha.177](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.176...v1.0.0-alpha.177) (2026-11-08)

### Wichtige Änderungen

- **Datenbankmigration:** Nachforderungen erhalten zwei neue Felder: den Bezug auf eine betroffene Person und die Einsatznummer der Leitstelle. Die Migration kommt mit dem Update. Vorher eine Sicherung anlegen.

### Betroffene

- **Rettungsmittel für einen Patienten anfordern:** Im Patientenkopf und am belegten Platz der UHS gibt es den neuen Eintrag „Rettungsmittel anfordern“. Er öffnet die Erfassung der Nachforderung mit Bezug auf diesen Patienten. Einiges ist schon eingetragen:
  - als Mittel ein RTW, als Ziel die UHS
  - die Priorität aus der Transportpriorität des Patienten
  - als Begründung nur „Für R-…“, also keine weiteren Angaben zur Person
- **Stand an der Person:** An der Person steht, wie weit die Anforderung ist: angefordert, zugesagt, unterwegs oder eingetroffen. Der Stand ändert sich mit jeder Änderung der Nachforderung sofort mit. Am Platz und im Wartebereich der UHS zeigt eine Marke den Stand.
- **Verbleib vorbelegt:** Ist das Rettungsmittel eingetroffen, trägt die Verbleib-Maske bei „Transport fremd“ das Rettungsmittel und die Einsatznummer der Leitstelle schon ein.
- Die Vorgaben werden beim Öffnen der Erfassung einmal frisch geladen und nicht aus einem älteren Stand der Personenseite übernommen. Klappt das Laden nicht, steht dort „nicht geladen“ mit der Schaltfläche „Erneut laden“.

### Kräfte und Mittel

- **Nachforderung mit Personenbezug:** Die Karte der Nachforderung zeigt „Für R-…“ und springt auf Klick zur Person. Bei einer Anforderung für eine Person ist die Anzahl auf 1 festgelegt und lässt sich auch beim Bearbeiten nicht ändern.
- **Einsatznummer der Leitstelle:** Bei der Zusage lässt sich die Einsatznummer der Leitstelle erfassen. Sie steht nie im Einsatztagebuch.

### Betrieb ohne Netz

- Ohne Netz zeigt der Stand des Rettungsmittels weniger: keine Rufnamen und keine Einsatznummer der Leitstelle. Die Art erscheint nur als gängige Abkürzung, ein frei eingegebener Text wird zu „Rettungsmittel“. Die Marke an der UHS bleibt sichtbar, der Verbleib wird ohne Netz aber nicht vorbelegt.

### Datenschutz

- Beim Schwärzen bleibt der Bezug zwischen Nachforderung und Person erhalten. Die Einsatznummer der Leitstelle wird entfernt, sobald der Einsatz geschwärzt wird oder ein Löschersuchen für die Person umgesetzt wird.

## [1.0.0-alpha.176](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.175...v1.0.0-alpha.176) (2026-11-07)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release spielt beim Start drei neue Migrationen ein:
  - Personen können eine versorgende Einheit und die Meldung tragen, aus der sie entstanden sind.
  - Am Einsatz lässt sich die neue Kennzahlreihe „Sanitätsdienst“ wählen.
  - Demo-Importe werden je Lage geführt.
- **Schnittstelle Demo-Daten geändert:** Die Lage ist jetzt Teil der Adresse (`/api/demo-daten/{lage}`, Neuimport über `/api/demo-daten/{lage}/neu`). Die Abfrage liefert alle Lagen gemeinsam als Liste. Eine unbekannte Lage beantwortet der Server mit 404. Aufrufe der bisherigen Pfade ohne Lage müssen angepasst werden.
- **Lagemonitor und Schnittstelle v1:** Ist am Einsatz die Reihe Sanitätsdienst gewählt, enthalten die Antworten einen zusätzlichen, optionalen Block `sanitaetsdienst`.

### Lagebild

- **Neue Kennzahlreihe „Sanitätsdienst“:** Statt der sechs Plätze zeigt sie diese Werte:
  - Kontakte
  - Kontakte der letzten Stunde
  - Patienten in Versorgung
  - Transporte
  - verfügbare Einheiten
  - Vermisste
- **Paneel „Verlauf“:** Bei dieser Reihe ersetzt es die Gefahrenmatrix. Es zeigt die Kontakte je Stunde über zwölf Stunden, gestapelt nach Anlass.
- **Einstellung und Umschalten:** Die Reihe wird unter Einstellungen › Kennzahlen eingeschaltet. Ein Wechsel wirkt sofort, offene Lagebilder weisen mit „Kennzahlreihe geändert“ darauf hin.
- **Einsätze der Art Sanitätsdienst:** Sie wählen die Reihe beim Anlegen bereits vor, auch über die Start-Vorlage.
- **Lagemonitor:** Bei Sanitätsdienst-Einsätzen zeigt er die Kachel „Hilfeleistungen“ statt „Betroffene“.

### Kräfte und Mittel – Ablösung

- **Neue Ansicht „Schichtplan“:** Je Posten gibt es eine Zeile, sortiert in dieser Reihenfolge:
  - Einheiten und UHS nach Abschnitt
  - Posten ohne Abschnitt
  - die Pause

  Die Zeitachse lässt sich auf 6 h, 12 h oder den ganzen Einsatz stellen, eine Linie markiert die aktuelle Zeit.
- **Blöcke bearbeiten:**
  - Ein Block entsteht durch Aufziehen mit der Maus.
  - Er lässt sich verschieben, auch in eine andere Zeile, und an den Kanten verlängern oder kürzen.
  - Das Raster beträgt 5 Minuten, ein Block dauert mindestens 10 Minuten.
  - Blöcke dürfen sich nicht überschneiden, außer in der Pause. Esc bricht ab.
- **Personen zuordnen:** Personen werden aus der Seitenleiste auf einen Block gezogen. Angeboten werden Verfügbare, Personen im Einsatz, Stammpersonal im Dienst und Helfer. Ohne das Modul Personal ist das Zuordnen gesperrt, ein Hinweis nennt den Grund.
- **Blockdialog:**
  - Er enthält Posten, Zeit, Personen, Soll-Stärke und eine Notiz.
  - Lücken und Befunde (etwa doppelt verplant) stehen dort in Worten.
  - Löschen fragt vorher nach.
- **Ohne Maus bedienbar:** „Block anlegen“ und jeder einzelne Block sind als Knöpfe erreichbar.
- **Ampel mit Text:** Sie zeigt „besetzt“, „n offen“, „Befund“, „ohne Soll“, „unbesetzt“ oder „Pause“. Ein Pausenblock mit Befund zeigt jetzt den Befund an.
- **Auf dem Handy:** Je Posten stehen „jetzt“ und „als Nächstes“. Zwischen „Schichten“ und „Plan“ wechselt eine eigene Leiste.
- **Sanitätsdienst-Einsätze:** Bei der Einsatzart Sanitätsdienst öffnet die Ablösung direkt den Plan.
- **Links auf fällige Schichten:** Erinnerungen, die Marke im Überblick und der Sprung „Ablösungen“ bei den offenen Vorgängen führen ausdrücklich zu den laufenden Schichten.
- **Dienstdauer lesbarer:** „zu lange im Dienst“ zeigt die Dauer jetzt in der Form „45 min“ oder „12:30 h“.

### Betroffene

- **„Versorgt von“ im Patientenkopf:** Eine neue Zeile nennt Einheit und Abschnitt der versorgenden Einheit.
  - Wer Schreibrechte hat, ändert sie direkt an Ort und Stelle.
  - Ohne Netz ist das Feld gesperrt, an gekoppelten Geräten nur lesbar.
- **Verweis auf die Meldung:** Ist ein Patient aus einer Meldung entstanden, verweist „aus Meldung #n“ auf sie.
- **Maske „Betroffene erfassen“:** Unter „Weitere Angaben“ gibt es das neue Feld „Versorgende Einheit“.
- **Seitenleiste:** Der neue Block „Versorgt von“ zählt die Kontakte je Einheit, ohne stornierte und mit abgeschlossenen.
- **„Eigene Position“ beim Fundort:** Der Standort wird einmalig übernommen und nicht verfolgt. Ohne HTTPS ist die Funktion gesperrt, ein Hinweis nennt den Grund.
- **Spuren der Einheit:** Ein versorgter Patient erscheint als Spur der Einheit.

### Kommunikation – Meldungen

- **„Patient anlegen“ an der Meldungskarte:** Öffnet die Erfassungsmaske mit vorbelegtem Bezug, Verortung und Absender-Einheit. Jeder so angelegte Patient erscheint an der Meldung als Verweis.
- **Aktuelle Einheitenliste:** Die Maske fragt die Einheiten bei jedem Öffnen neu ab. Eine inzwischen aufgelöste Einheit wird nicht mehr vorbelegt.
- **Ohne Netz:** Die Maske öffnet sofort mit den vorhandenen Daten, aber ohne vorbelegte Einheit. Beim Wiederverbinden bleibt sie offen und behält die Eingaben.
- **Gekoppelte Geräte:**
  - Ein Gerät verknüpft Patienten nur mit Meldungen, die es selbst erfasst hat.
  - Ein Gerät ohne Zugriff auf Meldungen, etwa das UHS-Tablet, kann keine Meldung verknüpfen.

### Verwaltung – Demo-Daten

- **Zweite Demo-Lage „Stadtfest“:** Sie bildet einen Sanitätsdienst als Übung ab:
  - Abschnitte Bühne, Eingang und Festmeile
  - zwei Streifen
  - eine UHS mit Plätzen im Grundriss
  - ein KTW
  - 20 Kontakte über den Abend, jeweils mit Anlass, versorgender Einheit und meist mit Verbleib, darunter ein Transport über die Leitstelle mit Einsatznummer
- **Lagen unabhängig verwalten:** Starkregen und Stadtfest werden je für sich importiert, neu importiert und entfernt. Das Entfernen einer Lage lässt die andere stehen.
- **Bedienung:** Jede Lage hat ein eigenes Paneel, Rückfragen und Meldungen nennen die jeweilige Lage. Der Hinweis auf Demo-Daten in der Einsatzliste erscheint nur, solange noch keine Lage importiert ist.
- **Anwenderdokumentation:** Abbildungen und Texte zu Betroffenen, Meldungen, Einheiten und Demo-Daten sind auf den neuen Stand gebracht.

## [1.0.0-alpha.175](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.174...v1.0.0-alpha.175) (2026-11-07)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Beim ersten Start werden mehrere Migrationen automatisch eingespielt. Sie legen neue Tabellen und Spalten an: Schichtplan samt Helfern und Grenzwerten, Programmpunkte der Veranstaltung, Anlass der Hilfeleistung an der Person, zusätzliche Angaben zum Verbleib, die Kopplung eines Geräts an eine Einheit und den Auslöser bei Ablösungshinweisen. Vor dem Update eine Sicherung anlegen.
- **Neue Längengrenzen bei Eingaben:** Längere Eingaben lehnt der Server jetzt mit einer Fehlermeldung ab. Das gilt für:
  - Betreuungsstellen: Bezeichnung bis 200, Standort bis 500, Notiz bis 2.000 Zeichen
  - Evakuierungsbezirke: Bezeichnung bis 200, Sammelstelle bis 500, Notiz bis 2.000 Zeichen
  - Lagezonen: Notiz bis 2.000 Zeichen; die Farbe einer freien Skizze muss die Form `#rrggbb` haben

  Wer Daten über die Schnittstelle einspielt, sollte das berücksichtigen.
- **Schnittstelle Lagemonitor:** Die Antwort enthält jetzt zusätzlich die anstehenden Programmpunkte. Die externe Schnittstelle v1 bleibt unverändert.

### Betroffene

- **Anlass der Hilfeleistung:** Jede Person kann einen Anlass aus einem festen Katalog tragen: Verletzung, internistisch, neurologisch, Intoxikation, Hitze/Kälte, Allergie/Insektenstich, psychisch oder Sonstiges. Er lässt sich an drei Stellen setzen und wechseln:
  - in der Erfassungsmaske unter „Weitere Angaben“
  - im Patientenkopf
  - in der Kurzeingabe per Kürzel (z. B. `!intox`, `!verl`)

  Jede Änderung steht im Verlauf, und ohne Netz wird der Anlass vorgemerkt. Der Anlass zählt datenschutzrechtlich zur Kategorie Behandlung und erscheint nie im Einsatztagebuch.
- **Mehr Angaben zum Verbleib:** Zum Verbleib lassen sich jetzt vier weitere Angaben erfassen:
  - die Einsatznummer der Leitstelle, wenn ein fremdes Rettungsmittel transportiert
  - an wen entlassen wurde (selbst, Angehörige/Begleitung, Sorgeberechtigte, Polizei)
  - ob Behandlung oder Transport gegen ärztlichen Rat abgelehnt wurden
  - ob die Unterschrift dazu auf Papier vorliegt oder verweigert wurde

  Die Angaben stehen im Patientenkopf, im Dialog, im Grundriss der Unfallhilfsstelle und am gekoppelten Gerät zur Verfügung. Verlauf, Kopf und Druckansicht zeigen sie an, das Einsatztagebuch nennt keine davon.
- **Aufbewahrung:** Ist die Einsatznummer der Leitstelle der einzige Behandlungsbezug einer Person, bleibt ihr Personenstamm jetzt so lange erhalten wie bei anderen Behandlungsdaten. Bisher wurde er schon mit der Personenauskunft gelöscht.

### Gekoppelte Geräte

- **Neue Funktionsansicht „Einheit“:** Ein gekoppeltes Handy kann jetzt für genau eine Einheit des Einsatzes arbeiten. Gekoppelt wird auch direkt aus dem Einheiten-Detail über „Gerät koppeln“. Auf dem Gerät kann die Einheit:
  - ihre eigenen Aufträge sehen (Startseite), quittieren und den Vollzug melden
  - ihren Status über Flächen aus dem Katalog der Organisation setzen
  - Meldungen absenden, auf Knopfdruck mit dem eigenen Standort

  Ein neuer Auftrag löst eine kurze Vibration aus. Ohne Verbindung sind Quittung, Vollzug und Status gesperrt, das Gerät zeigt dann den letzten Stand. Die Führung sieht den Standort einer Meldung und kann zur Karte springen.
- Wird eine Einheit aufgelöst oder storniert, werden ihre Gerätekopplungen automatisch widerrufen und im Einsatztagebuch vermerkt.

### Aufträge

- „In Bearbeitung“ kann einen bereits vollzogenen oder aufgehobenen Auftrag nicht mehr zurücksetzen. Bisher konnte ein Gerät mit veralteter Liste dabei still Vollzugszeit und -person löschen.

### Kräfte und Mittel

- **Schichtplan im Einsatz (Grundlage, die Oberfläche folgt):**
  - Planblöcke für Einheiten, Unfallhilfsstellen und Pausen, jeweils mit Soll-Anzahl, Qualifikationssoll und eingeteilten Personen
  - Einteilen lassen sich Stammpersonal, Ad-hoc-Kräfte und reine Planhelfer
  - Der Plan meldet Lücken und gibt Hinweise, ohne etwas zu blockieren: doppelt verplant, Qualifikation fehlt, zu lange im Dienst (einstellbar, Vorgabe 12 h Dienst / 8 h Ruhe), nicht verfügbar, Abweichung vom Ist
  - „Schichten erzeugen“ füllt einen Zeitraum nach Schichtlänge oder Schichtmodell
- **Ablösung durch Verbände:** Ist ein Verband als Ablöser geplant, zählen Alarmierung und Eintreffen jeder seiner Untereinheiten für den Verband. Der Hinweis nennt den Verband und die auslösende Untereinheit, z. B. „Verband Nord (durch 1. Staffel)“. Die Karte zeigt je Art den frühesten Zeitpunkt im Verband.

### Einsatzdaten, Überblick und Lagemonitor

- **Ablauf der Veranstaltung:** Die Einsatzdaten haben ein neues Paneel „Ablauf“ für Programmpunkte wie Einlass, Feuerwerk oder Ende. Punkte lassen sich anlegen, ändern und löschen; verstrichene Punkte bleiben gedämpft stehen.
  - Im Überblick erscheinen anstehende Programmpunkte als „Nächste Marken“, ohne Hervorhebung. Ein Klick führt in die Einsatzdaten.
  - Auf dem Lagemonitor zeigt die neue Kachel „Ablauf“ höchstens drei anstehende Punkte. Lange Bezeichnungen werden umgebrochen statt abgeschnitten.

### Einsatztagebuch

- „anzeigen“ bei Nachträgen vor der Lagebesprechung setzt den Zeitraum jetzt auf die volle Minute. Einträge aus derselben Minute bleiben nicht mehr verborgen.

### Lagekarte

- Taktische Zeichen mit Schadensgrad „gering“ (Grün) und „groß“ (Orange) erhalten wie „katastrophal“ eine weiße Unterlegung der roten Diagonalen und sind dadurch besser lesbar. Die Strichelung einer Organisation bleibt erhalten.
- Der Zoneninspektor zählt die Zeichen der Notiz ab 80 % der Grenze und schickt eine zu lange Notiz nicht ab, statt sie zu kürzen.

### Betreuung und Evakuierung

- Die Masken für Betreuungsstellen und Evakuierungsbezirke zeigen die neuen Längengrenzen mit Zeichenzähler an.
- Ein langer Bezirksname verhindert nicht mehr das Zeichnen des Bezirks auf der Lagekarte.

### Bedienung allgemein

- Fehlerbanner bleiben jetzt stehen, während ein neuer Abruf läuft, und „Erneut abrufen“ zeigt den Ladezustand. Das gilt für Stab, Lagebesprechung, Presse, Lageberichte und Fahrzeuge.
- Direktlinks, die eine Erfassung öffnen, wirken jetzt nur einmal und öffnen eine geschlossene Erfassung nicht erneut. Betroffen sind Tiere, Bereitstellungsräume, Nachforderungen, Schäden, Dokumente, Unfallhilfsstellen, Einsatztagebuch und Personen. Auf der Personenseite bleibt ein gesetzter Filter dabei erhalten.

### Verwaltung

- Die mitgelieferte Einsatzvorlage „Sanitätsdienst“ zeigt jetzt auch Fernmeldewesen sowie Wetter & Pegel. Das gilt nur für neue Organisationen; bestehende Vorlagen und Einsätze bleiben unverändert.

## [1.0.0-alpha.174](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.173...v1.0.0-alpha.174) (2026-11-06)

### Wichtige Änderungen

- **Fünf neue Datenbank-Migrationen** werden beim Start automatisch eingespielt:
  - **Bereinigung im Bereitstellungsraum:** Fahrzeuge, die einer Einheit zugeordnet wurden, aber noch im Raum standen, bekommen nachträglich den Austritt „Einheit zugeordnet“. Danach erscheinen sie nicht mehr doppelt, zählen nicht mehr als belegt, und der Raum lässt sich wieder auflösen. Gibt es keinen solchen Altbestand, ändert die Migration nichts.
  - **Ablösung:** Der Vermerk einer entfallenen Planung merkt sich jetzt die Entlassung, durch die sie entfallen ist.
  - **Nachforderungen:** Jede Nachforderung bekommt einen Schlüssel gegen doppeltes Anlegen.
  - **Hinweise zur Ablösung:** Ein Hinweis merkt sich, welche Einheit er meint.
  - **Qualifikationen:** Neu sind der Einschluss zwischen Qualifikationen und das Qualifikationssoll. Im Bestand werden die Ketten (z. B. Notfallsanitäter → Rettungssanitäter → Sanitäter) nur dort gesetzt, wo die Bezeichnungen genau übereinstimmen.
- **Geänderte Schnittstellen:**
  - Die Abfrage der eigenen Anmeldung nennt jetzt auch die Kennung der Sitzung.
  - Die Abmeldung nimmt die erwartete Sitzung an. Passt sie nicht zur aktuellen Sitzung, antwortet der Server mit 412 und beendet nichts.
  - Beim Wechsel zwischen Bereitstellungsräumen kann der Raum mitgeschickt werden, aus dem verlegt wird. Steht die Kraft inzwischen woanders, lehnt der Server mit 409 ab.
  - Nachforderungen nehmen beim Anlegen einen Schlüssel an (höchstens 64 Zeichen). Wird derselbe Schlüssel erneut gesendet, liefert der Server die schon gespeicherte Nachforderung zurück.
  - Neu ist ein Weg, an der Zeitachse eine ganze Einsatzperiode nachzutragen.
  - Taktische Zeichen nehmen bei der Dekontamination den Zusatz „P“ oder „G“ an. Jeder andere Zusatz wird mit 400 abgelehnt.
- **Neue Längengrenzen:**
  - Die Bezeichnung von Lagezonen und Gefahrengebieten darf höchstens 200 Zeichen lang sein, sonst 400.
  - Die Notiz beim Nachtragen an der Zeitachse darf höchstens 500 Zeichen lang sein.

### Kräfte und Mittel

- **Periode nachtragen:** An der Zeitachse von Einheit und Person lassen sich Alarmierung und/oder Eintreffen und die Entlassung in einem Schritt nachtragen. Das geht auch an einer schon entlassenen Person, ohne sie neu zu disponieren, und auch vor einer laufenden Periode. An einer Einheit gilt der Nachtrag für alle zugeordneten Personen oder für keine. Im ETB entsteht ein einziger Eintrag.
- **Qualifikationen:** Eine Qualifikation kann andere einschließen, z. B. Zugführer → Gruppenführer → Truppführer. Einheitentypen, Vorlagen, Einheiten und Unfallhilfsstellen (UHS) tragen ein Qualifikationssoll. Vorlage und Einheit übernehmen es vom Typ, die UHS bekommt zusätzlich eine Soll-Anzahl.
- Fehlermeldungen an der Zeitachse nennen Zeitpunkte in der Zeitzone und Schreibweise des Einsatzes, nicht mehr in UTC mit Sekunden.
- **Ablösung:**
  - Wird die Entlassung einer ablösenden Einheit gestrichen, ist die Einheit wieder als Ablöser geplant. Das ETB hält das fest, und die Leser bekommen einen Hinweis.
  - Wird ein Eintreffen gestrichen, entfällt auch die Schicht, die mit ihm automatisch begonnen hat. Eine Planung an dieser Schicht entfällt mit. Wird das Eintreffen nur berichtigt, verschiebt sich die Schicht auf die neue Zeit.
  - Ohne Freigabe für das Modul Einheiten zeigen Vollzug und „Ablösung planen“ die geplanten Ablöser jetzt mit Namen, statt nur ihre Kennungen oder eine leere Liste. Unter der Auswahl steht, warum sie gesperrt ist.
  - Wird der Besatzungswechsel erst gesperrt, während der Dialog schon offen ist, erscheint der Grund an der Auswahl der Ablöseart. Im Vollzug wird die Art dabei nicht mehr still umgestellt.
  - Die Freigabe für Einheiten ist nur noch nötig, wenn beim Vollzug tatsächlich ein Abschnitt übergeben wird.
  - Ein Hinweis zur ablösenden Einheit nennt die Einheit, die er meint, auch wenn danach umgeplant wurde.
- **Bereitstellungsraum:**
  - Hat jemand anderes die Kraft schon in einen anderen Raum verlegt, lehnt der Verlegen-Dialog jetzt ab und sagt das im Dialog. Bisher entstand dabei still ein zweiter Wechsel.
- **Material:**
  - Steht ein Gerät aus dem Stamm mehrfach im Einsatz (Altbestand), trägt seine Materialzeile die Marke „doppelt“. Ein solches Doppel lässt sich über „Als Gerät führen“ auflösen, wenn das Gerät nur in einer Zeile steht, oder über „Aus dem Einsatz nehmen“.
- **Nachforderungen:**
  - Eine eingetroffene Nachforderung hat jetzt ein eigenes Kartenmenü mit „Eintreffen zurücknehmen“. Hängt schon übernommenes Material oder eine verknüpfte Einheit an ihr, ist der Eintrag gesperrt und nennt den Grund.
  - Bricht die Verbindung nach dem Speichern ab und wird der Versuch wiederholt, entsteht keine doppelte Nachforderung mehr. Das gilt auch für den Unterkunfts-Dialog.
- Wird ein Abschnitt umbenannt oder aufgelöst, zeigen Einheiten, Dokumente und Ablösung den neuen Stand sofort, ohne Neuladen.

### Lagekarte

- **Dekontamination:** Im Zeichen-Picker gibt es unter „Fachaufgabe“ jetzt „Dekontaminieren von Personal“ und „Dekontaminieren von Gerät“. Das Zeichen trägt dann „P“ oder „G“ zwischen den Klammern.
- Bei Ausmaß „katastrophal“ sind die Schadensgrad-Diagonalen auf dem rot gefüllten Gefahr-Dreieck jetzt sichtbar.
- Scheitert ein Abruf, auch nach einem Neuladen ohne Netz, zeichnet die Karte Betreuungsstellen, Evakuierungsbezirke und Tiere weiter mit dem letzten Stand. Die Ebene wird als ausgefallen angezeigt.
- Die Felder für die Bezeichnung von Zonen und Gefahrengebieten begrenzen die Eingabe auf 200 Zeichen.

### Einsatzdaten und Ortsangaben

- Ein Punkt, der in einem leeren Ortsfeld auf der Karte gewählt wurde, geht beim Speichern nicht mehr verloren. Das Feld trägt dann die Koordinate im eingestellten Format als Text ein.
- Auch ein Punkt, der auf der Lagekarte ohne Text verortet wurde, bleibt beim Bearbeiten und Speichern erhalten.
- Koordinate im Text und Nadel auf der Karte nennen immer denselben Ort. Kleine Korrekturen am Text verschieben den Punkt nicht.
- Wird der Text geleert, entfällt auch der Kartenpunkt. In den Einsatzdaten wird dann auch die gespeicherte Koordinate gelöscht.

### Einsatztagebuch und Meldungen

- ETB-Einträge zur Aufbewahrung nennen Fristen und Löschvormerkungen in der Zeitzone und Schreibweise des Einsatzes.
- In den Lagemeldungen steht unter „Seit letzter Lagebesprechung“ ein Hinweis auf Nachträge, die zwar nach der Besprechung erfasst wurden, aber davor geschahen. Über „anzeigen“ werden sie eingeblendet.
- Zeichenzähler zählen ohne Leerzeichen am Anfang und Ende, wie es auch beim Speichern gezählt wird. „Zu lang“ erscheint nicht mehr fälschlich.

### Betroffene und Betreuung

- **UHS:** Eine ohne Netz vorgemerkte Aufnahme kommt zur Zeit ihrer Erfassung in den Eingang, nicht erst bei der Übertragung. Die Wartezeit und der ETB-Eintrag stimmen damit.
- **Verpflegung:**
  - Auf dem Handy behält eine Kurzzeile Soll, ausgegeben und fehlt beim Scrollen im Blick.
  - Auf dem Gerät reicht das Tastenfeld bis an die Bildschirmkante.
  - Die Sonderkost-Tasten stehen auf dem Handy gleich breit untereinander. Lange Namen brechen um.
  - Die Zahlen auf den Tasten haben einen festen Platz: Eine Buchung verändert die Größe der Taste nicht mehr, auch nicht bei vierstelligem Soll oder bei mehr Ausgaben als Soll.
- **Unterkunftsrechner:** Die Knöpfe „Abzug hinzufügen“ und „Raum entfernen“ stehen weiter auseinander, damit man sie auch mit Handschuhen sicher trifft.

### Bedienung

- Ein Link, der eine Listenseite in einer bestimmten Ansicht öffnet, wirkt nur noch einmal. Ein späterer Ansichtswechsel wird nicht mehr zurückgesetzt, etwa im Infotelefon oder auf der Fahrzeugseite. Auch eine geschlossene Erfassung öffnet sich nicht mehr von selbst.

### Anmeldung und Sitzung

- Scheitert die Abmeldung beim Server (Netzfehler, Serverfehler), bleibt man trotzdem abgemeldet. Kein anderer Tab und kein Neuladen übernimmt die aufgegebene Sitzung. Die Abmeldung beim Server wird später nachgeholt.
- Das Nachholen trifft nur genau die Sitzung, die abgemeldet werden sollte. Hat sich inzwischen jemand neu angemeldet, bleibt diese Sitzung bestehen.

## [1.0.0-alpha.173](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.172...v1.0.0-alpha.173) (2026-11-05)

### Wichtige Änderungen

- **Datenbank-Migration:** Bei Online-Kartenquellen wird jetzt gespeichert, ob die Karte dunkel ist. Die Migration läuft beim ersten Start automatisch. Bestehende Einträge, die aus dem Katalog übernommen wurden, stellt sie dabei passend ein. Die Kartenkonfiguration der Schnittstelle liefert dazu eine neue, optionale Angabe.

### Lagekarte

- **Taktische Zeichen bleiben nachts lesbar:** Im Nachtbetrieb wurden taktische Zeichen bisher immer im dunklen Stil gezeichnet, auch auf hellen Online-Karten. Die weiße Hinterlegung und die Kopfmarken waren dann nur noch als Punkte zu sehen. Jetzt richtet sich das Aussehen der Zeichen nach der Helligkeit der Karte darunter:
  - Blindkarte und Offline-Vektorkarte folgen wie bisher dem Farbschema der App.
  - Online- und Raster-Offline-Karten gelten als hell, außer eine Online-Quelle ist als dunkel gekennzeichnet.
- Die Betroffenenkarte und die Abschnittskarte der Geräte stellen ihre Zeichen jetzt ebenfalls passend zur gewählten Karte dar. Bisher zeigten sie die Zeichen auch auf dunklen Karten immer hell.
- Das Anwenderhandbuch zu Karten und Lagekarte ist entsprechend aktualisiert, mit neuen Bildern.

### Verwaltung

- Für Online-Kartenquellen gibt es den neuen Schalter **„Dunkle Karte“**. Damit legen Sie fest, ob eine eigene Quelle dunkel ist. „OpenFreeMap Dark“ ist im Katalog bereits als dunkel eingetragen.

### Überblick

- **Der Überblick springt beim Laden nicht mehr:** Hatte ein Einsatz Einheiten, wuchs das Paneel „Einsatzabschnitte“ beim Laden Zeile für Zeile. Alles darunter rutschte dabei nach unten, auf schmalen Bildschirmen deutlich spürbar. Die Paneele unter dem Kennzahlenband erscheinen jetzt erst, wenn die Gliederung des Einsatzes vollständig geladen ist. Ein Ladefehler, fehlendes Netz oder ein gesperrtes Modul halten die Anzeige nicht auf.

## [1.0.0-alpha.172](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.171...v1.0.0-alpha.172) (2026-11-05)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release spielt beim Start drei neue Migrationen ein: eine für die Stummschaltung von Web-Push-Abos und zwei für die neuen Lesezugänge der Lagemonitore samt ihrer Freigaben.
- **Neue Schnittstelle für externe Lagemonitore:** Unter `GET /api/lagemonitor/v1/lage` können externe Anzeigen jetzt das Lagebild eines freigegebenen Einsatzes abrufen. Sie melden sich dafür mit einem Bearer-Schlüssel an.
- **Web-Push-Schnittstelle erweitert:** Bei der Anmeldung eines Push-Abos kann ein Gerät jetzt angeben, welche Eingangsarten bei ihm stumm sind. Die Abfrage der Push-Einstellungen liefert diese Liste mit.

### Lagemonitore

- **Lagebild für externe Anzeigen:** Externe Anzeigen wie der Lagemonitor im FüKW können das Lagebild eines Einsatzes jetzt lesen, ohne als Gerät gekoppelt zu sein.
- **Was der Monitor zeigt:**
  - Einsatzkopf und Zahlen
  - Belegung der UHS
  - offene Sofortmeldungen
  - die Zusammenfassung des zuletzt freigegebenen Lageberichts, so wie sie freigegeben wurde
  - die Karte mit der Koordinate des Einsatzorts und den Bezeichnungen von Abschnitten und UHS

  Namen, Meldungstexte und das ETB gibt der Monitor nicht weiter. Die Karte lässt sich abschalten oder nur bei Änderungen neu laden.
- **Freigabe durch die Einsatzleitung:** Auf der Seite „Geräte“ gibt die Einsatzleitung ihren Einsatz für einen Lesezugang frei.
  - Ein Zugang zeigt immer höchstens einen Einsatz.
  - Freigabe, Umstellen, Ende und Widerruf werden im Einsatztagebuch festgehalten.
  - Beim Abschluss des Einsatzes enden alle seine Freigaben.
  - Wird ein Einsatz gerade abgeschlossen, während jemand ihn freigibt, lehnt das System die Freigabe ab. Sie bleibt also nicht an einem beendeten Einsatz hängen.
- **Fehler werden angezeigt:** Lassen sich die Freigaben nicht laden, steht der Fehler sichtbar auf der Seite „Geräte“. Bisher verschwand der Bereich dann ohne Hinweis.

### Verwaltung

- **Lesezugänge anlegen:** Unter „Lagemonitore“ legt der System-Admin neue Lesezugänge an. Der Schlüssel wird genau einmal im Dialog angezeigt. Der Server speichert nur einen Hash davon.
- **Admin-Protokoll:** Das Anlegen und Widerrufen von Zugängen wird im Admin-Protokoll festgehalten.

### Benachrichtigungen

- **„Stumm auf diesem Gerät“ gilt jetzt auch bei geschlossener App:** Ist eine Eingangsart auf einem Gerät stumm geschaltet, schickt der Server diesem Gerät dafür keinen Push mehr. Bisher meldete das Betriebssystem stumme Arten trotzdem, sobald kein Tab der App im Vordergrund war.
- **Alarme kommen immer an:** Alarme lassen sich nicht stumm schalten.
- **Schnelles Umschalten:** Schaltet man die Stummschaltung kurz hintereinander mehrmals um, gilt jetzt zuverlässig der zuletzt gewählte Stand.

### Kräfte und Mittel

- **Nur eine offene Bearbeitung je Liste:** Ändert man in den Listen für Fahrzeuge und Material eine Angabe direkt in der Zeile, sind die übrigen Angaben und Bemerkungen gesperrt, bis die Änderung gespeichert oder verworfen ist. Der Grund für die Sperre steht einmal oben in der Werkzeugzeile der Liste.

### Gekoppelte Geräte

- **Ortsfeld ohne Ortssuche:** An gekoppelten Geräten bieten Ortsfelder keine Ortssuche und keine Ort-Vorschau mehr an, weil diese Funktionen dort nicht zur Verfügung stehen. Freitext, eine eingetippte Koordinate und die Auswahl auf der Karte funktionieren weiter.

## [1.0.0-alpha.171](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.170...v1.0.0-alpha.171) (2026-11-05)

### Kräfte und Mittel

- **Gesperrte Module werden als Sperre angezeigt, nicht als Fehler:** Meldebild, Fahrzeuge, FMS-Tableau, Bereitstellungsräume, Ablösung und die Verdichtungszeile laden die Listen von Personal, Fahrzeugen, Einheiten und Aufträgen erst, wenn die Modulfreigaben bekannt sind. Fehlt eine Freigabe, steht der Grund sichtbar da (z. B. „Modul Personal gesperrt“). Bisher erschien in diesem Fall ein Abruffehler.
- **Unbekannte Zahlen stehen als „—“:** Stärke, Zahl der Einheiten und Zahl der Kräfte zeigen „—“, solange die zugehörige Liste fehlt. Vorher stand dort „0“.
- **Statusband:** Jedes Paneel zeigt seinen eigenen Zustand. Ist es gesperrt, nennt es das gesperrte Modul.
- **Meldebild:**
  - „In Lagebericht übernehmen“ geht erst, wenn alle Listen geladen sind.
  - Ohne Einsatzabschnitte ist die Übernahme mit Begründung gesperrt. Der Bericht ist nach Abschnitten gegliedert, sonst würden Einheiten fehlen.
  - Neuladen fragt nur die Listen ab, die freigegeben sind.
  - Ist das Modul Einheiten gesperrt, sagt das Raster das, statt einen leeren Einsatz zu zeigen.
- **Meldebild ohne Springen beim Laden:** Während Einheiten oder Personal laden, hält der Kopf den Platz für die Angaben frei. Die Aktionen rutschen nicht mehr in eine eigene Zeile, und der Inhalt verschiebt sich nicht mehr.
- **Fahrzeuge:**
  - Bei gesperrtem Personal steht in der Besatzung „Modul Personal gesperrt“ statt „nicht erfasst“.
  - Ist die Besatzung unbekannt, zeigt der Aufklapper „—“ oder den Abruffehler, ohne Auswahl und ohne Ist/Soll.
  - Bei „Als eigene Einheit führen“ nennt die Besatzungszeile gesperrtes oder unbekanntes Personal, statt die Zeile wegzulassen.
- **Bereitstellungsräume:**
  - Liste, Detail, Seitenleiste und Eintreffen-Dialog nennen die Sperre.
  - Lädt eine Liste noch, ist sie gesperrt oder gescheitert, behaupten sie keine leere Menge mehr („Keine Treffer“). Sie zeigen dann den Ladezustand oder den Fehler.
- **Ablösung:** Der Grund einer Sperre steht unter der Ansichtsleiste. „Schicht beginnen“ geht erst, wenn die Freigabe für Einheiten bekannt und erteilt ist.
- **Freigaben, die nicht geladen werden konnten,** zeigen einen Fehler mit der Möglichkeit, erneut zu laden. Bisher lief die Anzeige endlos weiter.
- **Rechteentzug wirkt sofort:** Wird eine Modulfreigabe entzogen, verschwinden die Daten des gesperrten Moduls aus Anzeige und Zwischenspeicher. Sie werden nicht lokal gespeichert und kommen auch nicht über die Wiederherstellung zurück. Laufende Abrufe werden abgebrochen, damit eine verspätete Antwort die Daten nicht wieder einspielt. Freigegebene Module bleiben unberührt.

### Kommunikation

- **Benachrichtigungen ohne Netz als gelesen markieren:** Ohne Verbindung lässt sich ein einzelner Eingang öffnen oder schließen, über den Verlauf, über „Öffnen“ oder mit ✕ an Hinweis und Eingangsband. Er wird dann als gelesen vorgemerkt. Die Zahl der ungelesenen Eingänge sinkt sofort, auch nach einem Neuladen. Sobald wieder Netz da ist, wird der Eingang genau einmal als gelesen gemeldet.
- Ist eine vorgemerkte Benachrichtigung auf dem Server inzwischen aufgeräumt, verschwindet sie ohne Fehlermeldung.
- Lehnt der Server das Gelesen-Markieren endgültig ab, gilt der Eingang wieder als ungelesen und erscheint erneut.
- In der Org-Zentrale geht das Gelesen-Markieren weiterhin nur mit Netz.

### Betrieb und Installation

- „Gelesen“ und „Alle gelesen“ prüfen am Server jetzt dieselbe Benutzerkennung der Offline-Warteschlange wie die übrigen Schreibwege, die ohne Netz funktionieren. Die Anwendung sendet diese Kennung selbst mit.

## [1.0.0-alpha.170](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.169...v1.0.0-alpha.170) (2026-11-04)

### Zeitangaben und Zeitumstellung

- **Doppelte Stunde bei der Rückstellung auf Winterzeit:** In der Nacht der Rückstellung gibt es 02:00–02:59 zweimal. Bisher galt eine getippte Uhrzeit aus dieser Stunde immer beim ersten Mal. Eine Ereigniszeit lag dadurch im zweiten Durchgang eine Stunde zu früh, und eine Frist konnte auf den nächsten Tag fallen. Jetzt hängt die Deutung von der Art des Feldes ab:
  - **Ereigniszeit:** das spätere Vorkommen, das nicht in der Zukunft liegt
  - **Frist:** das frühere Vorkommen, das noch nicht vorbei ist
  - **Ende eines Zeitraums:** das erste Vorkommen nach dem Beginn
- **Lücke bei der Vorstellung auf Sommerzeit:** Eine Ereigniszeit, die in die übersprungene Stunde fällt und nach vorn gerückt noch in der Zukunft läge, gilt jetzt um die Länge der Lücke früher. Bisher landete sie am Vortag.
- **Zeitangaben in Einsatztagebuch-Einträgen:** Einige automatisch geschriebene Einträge zeigten Uhrzeiten bisher im technischen Rohformat. Sie erscheinen jetzt im Zeitstil, der für den Einsatz eingestellt ist (Einsatz vor Organisation vor Standard):
  - Abhaltezeit und nächster Termin der Lagebesprechung
  - Zeitstand von Befehl, Lagebericht und Pressemitteilung
  - Beginn der Karenzzeit bei der Löschvormerkung einer Datenkategorie und des ganzen Einsatzes

  Bereits geschriebene Einträge bleiben unverändert.
- Die Anwenderdokumentation erklärt unter „Wie Zeitfelder Zeiten lesen“ jetzt beide Fälle der Zeitumstellung.

### Kräfte und Mittel

- **Einheit aus Vorlage bilden:** Wird dabei eine Person umgehängt, die ihre bisherige Einheit führt, endet die Führung nicht mehr unbemerkt. Der Sammeleintrag im Einsatztagebuch nennt das ausdrücklich (z. B. „Einheitsführer von «2. Zug» endet“), und die betroffene Einheit wird gemeldet.
- Die Vorschau beim Bilden aus einer Vorlage kennzeichnet solche Personen mit der Marke „Einheitsführer“, wie es Personalliste und Personenansicht schon tun.

### Bedienung und Darstellung

- **Ruhiger Seitenkopf:** Auf breiteren Bildschirmen erschienen Datenstand und Zusatzangaben im Seitenkopf erst mit den Daten. Die Aktionsknöpfe brachen dann in eine neue Zeile um, und der Inhalt rutschte nach unten. Diese Angaben halten ihren Platz jetzt von Anfang an. Das gilt unter anderem für Einsatzabschnitte, Verpflegung, Schäden, Tiere und Material.
- **Eingangsband verdeckt nichts mehr:**
  - **Einsatztagebuch:** Das Band weicht jetzt dem Knopf „Nach oben“ und dem Sammelbanner der Zeitachse aus.
  - **Lagekarte:** Das Band weicht jetzt den Knöpfen „Abschließen“ und „Beenden“ beim Messen, dem Knopf „Zeitachse einblenden“ und der Zeitachse im Kartenfuß aus.
  - Auch über vielen gestapelten Leisten bleibt das Band vollständig im sichtbaren Bereich.
- **Meldebild:** Das Sammelbanner für neue Einträge schwebt jetzt als kleine Pille über dem Tabellenkopf. Bisher hielt es dafür eine leere Zeile frei. Beim Erscheinen verschiebt sich nichts, und beim Scrollen bleibt die Pille sichtbar.

## [1.0.0-alpha.169](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.168...v1.0.0-alpha.169) (2026-11-03)

### Kräfte und Mittel

- **Zeitpunkt eines Ereignisses berichtigen:** In der Kräfte-Zeitachse einer Einheit oder Person steht an jedem Ereignis „Zeit berichtigen“. Sie geben den neuen Zeitpunkt und einen Grund an. Die App ersetzt das alte Ereignis in einem Schritt durch eines derselben Art zur neuen Zeit und schreibt dazu einen einzigen ETB-Eintrag („… berichtigt von … auf … — Grund: …“).
  - Geprüft wird nur das Ergebnis. Dadurch lässt sich jetzt auch ein Eintreffen verschieben, mit dem ein Einsatzabschnitt beginnt. An einer entlassenen Person lässt sich auch die Zeit der Entlassung berichtigen.
  - Bei einer Einheit werden die Einträge der Personen im Einsatz mitgezogen. Die Zeitachse bereits entlassener Personen bleibt unverändert. Würde die Berichtigung bei einer Person die Reihenfolge verletzen, lehnt die App sie ab, nennt die Person und speichert nichts.
  - Für die Schicht der Ablösung zählt die Berichtigung wie Streichung und Nachtrag. Der Schichtbeginn wird nicht mitverschoben.
- **Grund höchstens 500 Zeichen:** Beim Streichen und Berichtigen eines Zeitachsen-Ereignisses darf der Grund höchstens 500 Zeichen lang sein. Die Dialoge zählen die Zeichen mit.
- **Streichen an der Einheit ändert entlassene Personen nicht mehr:** Bisher wurde beim Streichen an der Einheit auch die Kopie bei einer bereits entlassenen Person gestrichen. Ihre Periode war danach wieder offen, und Berichtigungen an ihr scheiterten mit einem irreführenden Hinweis. Ist eine solche Periode aus älteren Daten noch offen, weist die App jetzt darauf hin, die Entlassung nachzutragen.
- Am Eintreffen der neuen Besatzung nach einem Besatzungswechsel bietet die Zeitachse „Zeit berichtigen“ und „Streichen“ nicht mehr an. Bisher wurden diese Aktionen angezeigt und dann abgelehnt.
- **Material von einer Nachforderung lösen:** Wurde ein Posten versehentlich einer Nachforderung zugeordnet oder aus ihr übernommen, lösen Sie ihn in der Materialliste über „Von Nachforderung lösen“. Menge, Ort und Status bleiben erhalten. Danach lässt sich „Eingetroffen“ zurücknehmen. Der Schritt wird im ETB vermerkt und lässt sich rückgängig machen. Bisher blieb nur der Storno des ganzen Postens.
- **Unfallhilfsstelle:** Der Seitenkopf zeigt „0 Posten“ nicht mehr, wenn die UHS kein Material hat. Die Materialzahl erscheint wie beim Bereitstellungsraum und bei der Einheit nur noch, wenn Posten vorhanden sind.

### Kommunikation

- **Sprechgruppen an Abschnitt und Führungsstelle einzeln speichern:** Abschnitte und die eigene Führungsstelle speichern Sprechgruppen jetzt wie Einheiten einzeln. Zwei Arbeitsplätze überschreiben sich dabei nicht mehr gegenseitig.
- Jede Änderung schreibt einen eigenen ETB-Eintrag, zum Beispiel „Abschnitt «Nord»: Sprechgruppe «311» (TMO) zugeordnet“. Das gilt auch für Änderungen aus der Fernmeldeskizze. Externe Stellen im Kommunikationsplan schreiben weiterhin keinen ETB-Eintrag.

### Einsatztagebuch

- Im ungefilterten ETB ohne Lagebesprechung konnte das Neuladen nach einem Live-Ereignis oder einem eigenen Eintrag mit einem Fehler abbrechen. Das ist behoben.

### Dokumentation

- Die Anwenderdokumentation zu Meldebild, Personal, Ablösung, Material, Nachforderung, Sprechgruppen und Unfallhilfsstellen beschreibt die neuen Abläufe.
- Die Bilder zu „Fahrzeuge und FMS“ und „Bereitstellungsraum am Gerät“ sind neu erzeugt. Für den Bereitstellungsraum gibt es ein neues Bild zum Ansehen des Materials am Tablet.

## [1.0.0-alpha.168](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.167...v1.0.0-alpha.168) (2026-11-03)

### Wichtige Änderungen

- **Datenbank-Migration:** Beim Start wird eine Migration eingespielt, die an jedem Web-Push-Abo speichert, ob die Benachrichtigung Absender und Wortlaut zeigen darf. Bestehende Abos stehen danach auf „aus“.
- **Neue Grenzen in der Schnittstelle:**
  - Die Bewertung einer Gefahrenmatrix-Zelle wird mit 400 abgelehnt, wenn die Erläuterung mehr als 2.000 Zeichen oder „Gemeldet von“ mehr als 200 Zeichen hat.
  - Ein Materialposten, dessen Stamm-Gerät eine Bestandsnummer trägt, lässt sich nicht mehr als Verbrauchsgut führen (422). Ein solcher Posten lässt sich auch nicht mehr aufteilen (409).
- **Schnittstelle erweitert:** Der Web-Push-Status meldet zusätzlich, ob für das Gerät Absender und Wortlaut eingeschaltet sind.

### Einsatztagebuch

- Wird die Erfassungsleiste bei einem niedrigen Fenster sehr hoch, etwa durch Anhänge, Hinweise oder eine Berichtigungswarnung, rutscht „Nach oben“ nicht mehr hinter den klebenden Kopf. Der Knopf erscheint nur, wenn er ganz sichtbar ist. Bisher war er dort ein unsichtbarer Tab-Stopp.
- Im Handschuh-Betrieb fällt der doppelte Abstand über der Erfassung weg. Er hatte den Knopf schon bei normaler Leiste unter den Kopf geschoben.

### Lagekarte

- **Neu: Sammelstellen als Marker.** Hat ein Evakuierungsbezirk eine verortete Sammelstelle, steht sie als eigener Marker in der neuen Ebene „Sammelstellen“ (Gruppe „Betroffene & Versorgung“). Das gilt nicht für stornierte Bezirke und nicht, wenn die Räumung aufgehoben ist. Der Marker trägt das taktische Zeichen „Sammelplatz für Betroffene“ und die Beschriftung „Sammelstelle <Bezirk>“.
  - Wählt man ihn aus, zeigt die Karte Freitext, Räumungsstand, Zahl der Evakuierten und Abschnitt. Von dort geht es zur Bezirksseite.
  - Die Sammelstelle lässt sich auf der Karte neu setzen oder ihre Verortung löschen. Eine Sammelstelle ohne Punkt steht unter „Nicht verortet“.
  - Hat ein Bezirk keine Fläche, springt die Karte auf seine Sammelstelle. „Auf Karte zeigen“ steht dann auch im Bezirksmenü, aber nur, wenn die Karte die Sammelstelle tatsächlich zeigt.
  - Sichtbar nur mit dem Recht für das Modul Evakuierung.
- Links, die die Karte öffnen und etwas darauf zeigen, wirken nur noch einmal. Das gilt für Links auf ein Gefahrengebiet, einen Evakuierungsbezirk, einen Ort, ein Zentrum oder einen Abschnitt und für Links, die das Platzieren oder Zeichnen starten. Bisher kamen eine aufgehobene Auswahl, ein abgebrochener Platziermodus oder die Suchnadel manchmal von selbst zurück. Ein Link mit mehreren solchen Angaben wirkt jetzt vollständig und nur einmal.
- Im Rückblick wartet der Startausschnitt der Karte auf die Modulfreigaben, damit Stellen und Sammelstellen mitberücksichtigt werden.

### Kräfte und Mittel

- Ein Gerät mit Bestandsnummer ist ein bestimmtes Stück. Es bleibt Gerät und lässt sich nicht mehr als Verbrauchsgut aufteilen. So steht dasselbe Stück nicht mehr doppelt im Einsatz.

### Betroffene und Versorgung

- Der Standort einer Verpflegungsstelle nutzt jetzt dasselbe Ortsfeld mit Kartenvorschau wie Schadensort, Standort und Sammelstelle:
  - Eine Korrektur am Text behält den gespeicherten Kartenpunkt.
  - Ein neuer Suchtreffer ersetzt den Punkt, und die Nadel kann ihn berichtigen.
  - Ein geleertes Feld leert Text und Punkt.

### Gefahren

- Erläuterung und „Gemeldet von“ in der Gefahrenmatrix haben eine Längengrenze von 2.000 bzw. 200 Zeichen. Der Dialog zeigt einen Zähler und weist auf zu lange, bereits gespeicherte Texte hin.

### Kommunikation und Benachrichtigungen

- **Push-Meldungen bei geschlossener App mit Absender und Wortlaut, nur auf Wunsch.** Unter „Auch bei geschlossener App“ gibt es auf der Seite Benachrichtigungen einen zweiten Schalter: „Mit Absender und Wortlaut“. Er ist anfangs aus.
  - Ist er an, nennt die Benachrichtigung bei Sofortmeldungen, deren Eskalation und neuen Meldungen den Absender und den Anfang des Textes.
  - Die Wahl gilt je Gerät und endet mit der Sitzung. Bei einer erneuten Anmeldung wird sie mitgenommen.
  - Der Inhalt selbst wird nicht über den Push-Dienst verschickt. Das Gerät holt ihn mit der eigenen Sitzung. Klappt das nicht rechtzeitig, bleibt der allgemeine Text.

### Anmeldung und Sitzung

- Meldet sich in einem anderen Tab eine andere Person an, zeigt der Tab jetzt den Konfliktdialog zum Benutzerwechsel. Bisher stand dort fälschlich „Keine Berechtigung“, wenn der neuen Person ein Recht fehlte.
- Nach dem Abmelden übernimmt eine verspätet abgelehnte Leseanfrage keine Sitzung mehr, die auf dem Server noch gültig ist.

### Website

- Die Modulliste der Website entspricht wieder der App: Lagebesprechung, Evakuierung und Fernmeldewesen sind ergänzt, die Beschreibungen von Stab und Betreuung aktualisiert. Eine automatische Prüfung meldet künftig, wenn die beiden Listen auseinanderlaufen.

## [1.0.0-alpha.167](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.166...v1.0.0-alpha.167) (2026-11-02)

### Wichtige Änderungen

- **Datenbankmigration:** Dieses Release legt eine neue Tabelle für Richtwerte zur Unterkunftsplanung an. Die Migration läuft beim ersten Start automatisch.

### Betroffene: Betreuung und Unterkunft

- **Neu: „Unterkunft planen“ an der Betreuungsstelle.** Der Rechner ermittelt den Unterkunftsbedarf aus der Zahl der Personen und aus Räumen, Fläche oder Zelten. Auf Wunsch rechnet er getrennt nach Männern und Frauen.
- Das Ergebnis lässt sich als **Kapazität der Betreuungsstelle übernehmen**.
- Aus dem Ergebnis lassen sich **Nachforderungen mit Bezug zur Stelle** anlegen, mehrere in einem Durchgang.
- **Kein doppeltes Anlegen bei Netzproblemen:** Bricht beim Anlegen die Verbindung ab oder kommt keine Antwort, bleibt offen, ob die Nachforderung gespeichert wurde. Der Posten gilt dann als erledigt, damit ein zweiter Durchgang ihn nicht noch einmal anlegt.
  - Ein Hinweis bittet darum, in der Liste der Nachforderungen nachzusehen.
  - In der Zusammenfassung stehen solche Posten als „ungeklärt“, nicht als „nicht angelegt“.
  - Der Dialog bleibt offen, bis der Hinweis gelesen werden konnte.

### Verwaltung

- **Richtwerte für die Unterkunftsplanung lassen sich anpassen:**
  - für die ganze Organisation unter *Stammdaten → Unterkunft* (nur Administratoren)
  - für einen einzelnen Einsatz in den *Einsatz-Einstellungen* (mit Verwaltungszugriff auf den Einsatz)
- Es gilt der Wert des Einsatzes, sonst der Wert der Organisation, sonst die mitgelieferte Vorgabe. Jede Zeile zeigt die Vorgabe zum Vergleich an.

### Dokumentation

- Die Kapitel Betreuung, Stammdaten und Einsatz-Einstellungen der Anwenderdokumentation beschreiben jetzt den Unterkunftsrechner und die Richtwerte.

## [1.0.0-alpha.166](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.165...v1.0.0-alpha.166) (2026-11-02)

### Wichtige Änderungen

- **Datenbank-Migration:** Für geplante Besatzungswechsel und deren Verteilung kommen neue Tabellen und Spalten hinzu. Die Migration läuft beim Start automatisch. Die neuen Daten werden beim Schwärzen berücksichtigt.

### Kräfte und Mittel

- **Besatzungswechsel vorab planen:** In „Ablösung planen“ wählt man jetzt die Art, wie beim Vollzug. Eine Schicht plant entweder Ablöser oder einen Besatzungswechsel, nicht beides. Ist ein Besatzungswechsel geplant, verschwindet der Hinweis auf die fehlende Planung. Beim Vollzug sind Art, Personen und Verteilung dann schon ausgefüllt. Die Karte zeigt „Besatzungswechsel geplant · neu: …“.
- **Neue Besatzung verteilen:** Für jede Person lässt sich festlegen, zu welcher Einheit sie kommt (die Einheit selbst oder eine ihrer Untereinheiten) und auf welches Fahrzeug. Das ist freiwillig. Im Dialog steht die Verteilung unter dem eingeklappten Punkt „Verteilen“. Seine Überschrift zeigt, wo die Verteilung abweicht. Beim Vollzug werden die Personen entsprechend zugeordnet.
- **Folgeschicht nennt ihre Besatzung:** Nach einem Besatzungswechsel zeigt die Karte der neuen Schicht „nach Besatzungswechsel · Besatzung: …“.
- **Rücknahme vollständig:** Nimmt man einen Besatzungswechsel zurück, verlassen die verteilten Personen ihre Ziel-Einheit und ihr Ziel-Fahrzeug wieder. Außerdem gilt wieder die Planung von vor dem Vollzug, also die vorgesehenen Ablöser oder der geplante Wechsel.
- **Planung wird nicht versehentlich überschrieben:** Der Planungsdialog speichert nur, was man geändert hat. Wer unverändert speichert, überschreibt keine Planung, die inzwischen jemand anderes geändert hat. Der Dialog leert den geplanten Wechsel auch nicht, solange Personal oder Einheiten noch laden oder nicht geladen werden konnten.

### Einsatztagebuch

- Weicht die Verteilung beim Besatzungswechsel ab, steht im Eintrag zum Wechsel, wohin die Personen gekommen sind.

### Dokumentation

- Die Anwenderdokumentation beschreibt jetzt, wie man Besatzungswechsel plant und verteilt, mit einem Bild.

## [1.0.0-alpha.165](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.164...v1.0.0-alpha.165) (2026-11-01)

### Wichtige Änderungen

- **Zwei neue Datenbank-Migrationen** werden beim Start automatisch eingespielt:
  - Die Ablösung speichert jetzt, wie eine Schicht begann. Bestehende Folgeschichten gelten als „Folgeschicht“, alle anderen Schichten als „von Hand begonnen“.
  - Einsatz-Vorlagen können auf ein Schichtmodell verweisen.
- **Erfassungszeit bei ohne Netz aufgenommenen Personen:** Beim Anlegen einer Person nimmt der Server jetzt die Zeit der Erfassung an. Liegt sie mehr als 60 Sekunden in der Zukunft, lehnt er die Anfrage ab. Ein Zeitpunkt vor dem Einsatzbeginn wird nicht übernommen.

### Einsatztagebuch

- Ein berichtigter ETB-Eintrag ist jetzt überall als „berichtigt“ gekennzeichnet und hat einen Sprung auf die jüngste Berichtigung. Das gilt im Lagebild („Jüngste ETB-Einträge“), im Überblick („Entscheidungen“) und in der Lageentwicklung des Lagevortrags.
- Die Typkante „Entscheidung“ ist im Nachtbetrieb heller und damit deutlich besser zu erkennen.

### Meldungen

- Den Zeitraum der Lagemeldungen wählen Sie jetzt mit derselben Schnellwahl wie im Einsatztagebuch: „Letzte Stunde“, „Letzte 4 Stunden“, „Seit letzter Lagebesprechung“, „Heute“ und „Eigener Zeitraum“. Ein geteilter Link zeigt dem Empfänger genau denselben Zeitraum.

### Lagekarte

- Tiere erscheinen mit einem Tierzeichen statt als Kreis mit „T“. Hinter einem vermissten Tier liegt eine farbige Scheibe, damit es auch in weit herausgezoomten Ansichten auffällt.
- Die Dekontamination von Personen und von Geräten ist jetzt an „P“ bzw. „G“ im Zeichen zu unterscheiden. Tragen an einem freien Zeichen Symbol und Fachaufgabe verschiedene Dekon-Zusätze, gilt das Zeichen als vereinfacht.
- Die Ebene „Bereitstellungsräume“ zeigt nach einem Abruffehler den zuletzt geladenen Stand, statt die Räume auszublenden.

### Kräfte und Mittel

- **Ablösung:**
  - Die Schichtkarte zeigt, wie die Schicht begann: „im Einsatz seit“ (von Hand), „seit Eintreffen“ (automatisch) oder „Folgeschicht seit“.
  - Die gewählte Ansicht der Ablösung („Ohne Schicht“, „Vergangen“) steht in der Adresse und lässt sich als Link weitergeben.
  - Der Überblick zeigt unter „Ablösungen“, wie viele Einheiten ohne Schicht sind, und springt direkt dorthin. Die Sprungpalette kennt die Ansicht ebenfalls.
  - Untereinheiten eines Verbands, der als Ablöser geplant ist, erscheinen unter „Ohne Schicht“ jetzt als geplant. Bisher wurde ihnen fälschlich „Schicht beginnen“ angeboten.
  - Lassen sich die Freigaben unter „Ohne Schicht“ nicht laden, erscheint eine Fehlermeldung mit „Erneut abrufen“ statt eines endlosen Ladesymbols.
- **Bereitstellungsräume:**
  - Eine bereitgestellte Kraft lässt sich mit „In anderen BR verlegen …“ direkt in einen anderen Raum verlegen. Ist die Kraft inzwischen nicht mehr im Raum oder wurde der Ziel-Raum geschlossen, sperrt der Dialog das Verlegen und nennt den Grund.
  - Die Liste der Bereitstellungsräume mit Standort und Belegung bleibt jetzt auch ohne Netz lesbar.

### Betroffene

- **Personen:** Eine ohne Netz aufgenommene Person steht mit ihrer tatsächlichen Erfassungszeit im Verlauf und im ETB, nicht mehr mit der Zeit der Übertragung. Im ETB erscheint sie als nachgetragen.
- **Betreuung:**
  - Die Detailseite einer Betreuungsstelle zeigt ab zwei Meldungen den Verlauf der Belegung als Stufenlinie, mit der Kapazität als gestrichelter Linie.
  - Ein Verbleib „Notunterkunft“ führt aus Patientenkopf und Personenverlauf direkt auf die Seite der Stelle.
- **Evakuierung:** Beim Anlegen eines Evakuierungsbezirks lässt sich als Gebiet ein Radius um den Einsatzort wählen, als Zahl oder per Schnellwahl von 50 bis 1000 m. Die Lagekarte öffnet den Kreis anschließend vorbelegt zum Übernehmen.
- **Schäden:** Einsatzbericht und Archivakte schlüsseln Schäden zusätzlich nach Gefahr und nach Schadensgrad auf.

### Gekoppelte Geräte

- Was ein Gerät ohne Netz vorgemerkt hat, geht nach dem Ende der Kopplung nicht mehr verloren. Wird das Gerät erneut für denselben Einsatz, dieselbe Ansicht und dieselbe Stelle gekoppelt, überträgt es diese Einträge. Andernfalls zeigt die Gerätehülle sie als „Aus früherer Kopplung“ an und bietet „Verwerfen“ nach Rückfrage.
- Wird ein Gerät an einer Verpflegungsstelle gekoppelt, entkoppelt oder läuft seine Kopplung ab, aktualisiert sich die Stellenliste sofort, ohne neu zu laden.

### Verwaltung

- Eine Einsatz-Vorlage kann ein Schichtmodell vorgeben. Beim Anlegen eines Einsatzes gilt das Modell der Vorlage, sonst die Vorgabe der Organisation.
- Die Vorlagenliste zeigt das Schichtmodell in einer eigenen Spalte. Die Rückfrage beim Löschen eines Modells nennt die betroffenen Vorlagen.

### Bedienung

- In Segmentleisten hat ein gesperrtes Segment jetzt eine Strichlinie und ist auch im Tagbetrieb klar von einem freien zu unterscheiden. Der Fokusring bleibt sichtbar, auch wenn der Mauszeiger auf dem Segment steht.

## [1.0.0-alpha.164](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.163...v1.0.0-alpha.164) (2026-11-01)

### Wichtige Änderungen

- **Datenbankmigration:** Diese Version erweitert das Datenmodell der Ablösung. Gespeichert werden jetzt der Verbleib der abgelösten Einheit, der gewählte Bereitstellungsraum und die dabei entstandenen Raumbuchungen, damit sich ein Vollzug später zurücknehmen lässt.

### Kräfte und Mittel

**Verbleib der abgelösten Einheit beim Vollzug**
- Wird eine Ablösung als „Ganze Einheit“ vollzogen, fragt der Dialog jetzt im Feld „Danach“, wohin die abgelöste Einheit geht. Zur Wahl stehen: **In Ruhe** (Vorgabe), **in einen aktiven Bereitstellungsraum** oder **entlassen**.
- **Bereitstellungsraum:** Die Einheit tritt im selben Schritt in den Raum ein. Dafür muss das Modul Bereitstellungsräume freigegeben sein. Ist der Raum nicht mehr aktiv oder storniert, oder steht die Einheit schon darin, bricht der Vollzug ab. Es wird dann nichts teilweise gespeichert.
- **Entlassen:** Die Zeitachse der Einheit, ihrer Teileinheiten und ihrer Personen zeigt „Entlassung“ statt „Ablösung“. Die Schicht gilt weiter als abgelöst und wird nicht doppelt beendet.
- **Ablöser aus dem Bereitstellungsraum:** Wartet die ablösende Einheit in einem Raum, wird sie automatisch abgerufen und aus dem Raum ausgebucht. Ist sie schon abgerufen, wird sie nur ausgebucht.
- Der Eintrag im Einsatztagebuch nennt den Verbleib und den Abruf. Kommen sehr viele Räume zusammen, fallen überzählige Angaben weg und werden nur gezählt. Der Verbleib steht immer im Eintrag.
- Die Karte der Ablösung zeigt den Verbleib als „danach …“.
- Lässt sich die Liste der Räume nicht laden, nennt der Dialog unter „Danach“ den Grund.
- **Rücknahme:** Wird ein Vollzug zurückgenommen, werden auch die Raumbuchungen rückgängig gemacht, solange sie das jüngste Ereignis der Einheit sind. Eine Entlassung wird dabei gestrichen. Eine ablösende Einheit kehrt nur in einen Raum zurück, der noch aktiv und nicht storniert ist, und nur, wenn die Einheit nicht aufgelöst wurde.
- Die Anwenderdokumentation zur Ablösung ist ergänzt, mit Bild.

**Bereitstellungsraum**
- Verschwindet ein gerade ausgewählter Knopf aus der Liste, gibt die Liste neu eingehende Einträge wieder frei. Vorher konnte sie stehen bleiben.

### Betreuung und Verpflegung

- **„Letzte Buchungen“ springt nicht mehr:** Zählt ein zweites Gerät im selben Zeitfenster mit, schieben seine Buchungen die Liste nicht mehr nach unten. Solange die Liste mit Maus oder Stift bedient wird, ein Knopf darin ausgewählt ist oder eine Rückfrage offen ist, warten neue Buchungen anderer Geräte. Sie werden hinter einem Hinweis oben in der Liste gesammelt, etwa „1 neu“. So bleibt die Zeile stehen, auf der gerade „Zurücknehmen“ getippt wird.
- Eigene Ausgaben erscheinen sofort, auch nachgetragene und solche, die nach einer Zeit ohne Netz nachgesendet werden.
- Am Gerät mit kleinem Bildschirm (390 × 700) muss in der Ausgabeansicht nicht mehr gescrollt werden.
- Die Anwenderdokumentation zu „Verpflegung“ und „Verpflegung am Gerät“ ist angepasst.

## [1.0.0-alpha.163](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.162...v1.0.0-alpha.163) (2026-11-01)

### Wichtige Änderungen

- **Zwei neue Datenbankmigrationen:** Ablösungsschichten speichern jetzt einen Vermerk, wenn ihre Planung entfallen ist. Verpflegungsausgaben können eine Betreuungsstelle als Empfänger tragen. Beide Migrationen laufen beim Start automatisch.
- **Schnittstelle Verpflegung:** Eine Ausgabe kann jetzt neben Einheit und Abschnitt eine Betreuungsstelle als Empfänger haben. Gibt eine Anfrage mehr als einen Empfänger an, lehnt der Server sie ab. Die Verpflegungsübersicht liefert dafür zusätzlich die Liste der Betreuungsstellen.
- **Schnittstelle Bereitstellungsraum:** Für Bezeichnung (200 Zeichen), Standort (500) und Notiz (2.000) eines Raums gelten jetzt Höchstlängen, ebenso für die Notiz einer Belegung (2.000). Längere Werte lehnt der Server ab und nennt das Feld. Neu ist eine Abfrage für Treffer aus den Stammdaten beim Eintreffen.
- **Eintreffen buchen:** Beim Eintreffen kann jetzt eine Einheiten-Vorlage angegeben werden. Dann wird die Einheit direkt aus den Stammdaten gebildet.

### Kräfte und Mittel

- **Eintreffen aus den Stammdaten:** Im Dialog „Eintreffen buchen“ erscheint ab drei eingegebenen Zeichen die Gruppe „Aus den Stammdaten“ mit bis zu zehn passenden Einheiten-Vorlagen der Organisation. Ein Klick auf „Eintreffen“ bildet die Einheit samt Untereinheiten und freien Stammfahrzeugen, aber ohne Besatzung und Material. Die Einheit tritt sofort in den Raum ein, und es entsteht ein ETB-Eintrag. Eine Meldung an die Einsatzleitung geht dabei nicht raus. Das BR-Gerät sieht weiterhin nicht den ganzen Stammdaten-Katalog.
- **Stärke im Bereitstellungsraum korrigiert:** „Bereitgestellt“ zählt nur noch Kräfte, die tatsächlich im Raum stehen. Bisher wurden Untereinheiten, die in einem anderen Raum oder schon im Einsatz waren, mitgezählt und erschienen auch auf der Lagekarte doppelt. Die Zeile einer Einheit zeigt die Einheit samt ihren Untereinheiten im selben Raum. Fehlen Angaben, steht dort „—“ statt einer zu kleinen Zahl.
- **Bereitstellungsraum bearbeiten:** Die Masken „anlegen“ und „bearbeiten“ zeigen einen Zeichenzähler und senden nicht, solange ein Feld zu lang ist. Bei einem stornierten Raum fallen „Bearbeiten“ und „Auf Karte verorten“ weg.
- **Ablösung:** Fällt eine Planung weg, weil die geplante Einheit aufgelöst oder entlassen wurde, zeigt die Karte der laufenden Schicht dezent zum Beispiel „Planung entfallen · 2. Rettungsstaffel aufgelöst“. Eine neue Planung entfernt den Vermerk. Steht der Ablöser abgerufen im Bereitstellungsraum, nennt die Karte die Abrufzeit („· abgerufen 1425“). Lässt sich die Raumliste nicht laden, weist die Ansicht „Laufend“ darauf hin.
- **Funkrufnamen einheitlich:** Wird ein Fahrzeug in den Stammdaten umbenannt, zeigen jetzt alle Stellen den neuen Namen wie die Fahrzeugliste, und zwar live ohne Neuladen. Das betrifft Bereitstellungsraum, Kartenmarker, Benachrichtigungen, Auftragsempfänger, Kräfte-Disposition, das Bilden aus einer Vorlage und die letzte Besetzung einer Einheit. Bestehende ETB-Einträge bleiben unverändert.
- **Verpflegung an Betreuungsstellen:** Eine Verpflegungsausgabe lässt sich jetzt an eine Betreuungsstelle buchen. In der Empfängerwahl haben die Stellen eine eigene Gruppe. Geschlossene Stellen stehen nur im Nachtrag zur Wahl. Unter „Verpflegt“ erscheint die Stelle als eigene Zeile. Wird eine Betreuungsstelle storniert, verlieren ihre Ausgaben den Bezug zu ihr.
- **Ausgabeansicht der Verpflegung:** Der Kopf mit Soll, ausgegeben und fehlt bleibt im Bild. Die Seite lässt sich nicht mehr um Kopfleiste und Gerätenavigation verschieben. Auf schmalen Bildschirmen brechen die Kennzahlen um, statt überzulaufen.
- **Verpflegungsstelle in Betrieb nehmen:** Bis der Server antwortet, zeigt die Zeile einen Ladezustand und lässt keinen zweiten Aufruf zu. Lehnt der Server ab, steht der Grund an der Zeile. Nach Erfolg springt die Zeile nicht mehr auf „geplant“ zurück.
- **Verpflegung ohne Daten:** Konnte die Modulseite keinen Stand laden, zeigt sie jetzt „nicht geladen“ statt einer leeren Liste.

### Führung

- **Abschnittsname live:** Wird ein Abschnitt umbenannt oder aufgelöst, sehen Bereitstellungsräume, Betreuungsstellen und Evakuierungsbezirke die Änderung sofort, auch bei Nutzenden ohne Recht auf Einsatzabschnitte.

### Kommunikation

- **Erinnerung an fällige Meldungen:** Die automatische Erinnerung nennt jetzt die Meldungsart, zum Beispiel Lage- oder Rückmeldung, statt immer „Sofortmeldung“. Meldungen mit Priorität „sofort“ heißen weiterhin „Sofortmeldung“, sonstige Meldungen heißen „Meldung“.

### Arbeiten ohne Netz

- **Abgelehnte Verpflegungsausgabe:** Wurde eine offline vorgemerkte Ausgabe abgelehnt, weil die Verpflegungsstelle inzwischen aufgelöst ist, nennt der Wiederherstellungsbereich jetzt den Namen der Stelle statt einer internen Kennung. Lässt sich die Stelle nicht zuordnen, steht dort „unbekannte Stelle“.

### Betrieb und Installation

- **Desktop-Updater:** Die Aktualisierung der Desktop-App nutzt jetzt eine neuere Version ihrer Entpack-Bibliothek. Damit sind drei bekannte Sicherheitslücken geschlossen.

## [1.0.0-alpha.162](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.161...v1.0.0-alpha.162) (2026-10-30)

### Kräfte und Mittel

- **Bereitstellungsraum: Fahrzeug verlässt beim Zuordnen zu einer Einheit den Raum.** Bisher blieb ein Fahrzeug, das ohne Einheit in einem Bereitstellungsraum stand, nach dem Zuordnen zu einer Einheit dort weiter eingetragen. Es erschien dann doppelt in der Raumansicht, wurde bei „noch n belegt“ weiter mitgezählt, und der Raum ließ sich nicht auflösen. Jetzt verlässt das Fahrzeug beim Zuordnen den Raum. Der Austritt wird mit dem Vermerk „Einheit zugeordnet“ festgehalten, und die Raumansicht aktualisiert sich bei allen Beteiligten sofort.
- Das gilt für jeden Weg, auf dem ein Fahrzeug einer Einheit zugeordnet wird: Zuordnen und Umhängen, Einheit bilden, Einheit aus einer Vorlage anlegen und der Import von Demo-Daten.
- **Abgerufene Fahrzeuge erst nach Ausrücken oder Rücknahme zuordnen:** Ein Fahrzeug, das aus dem Bereitstellungsraum abgerufen wurde, lässt sich keiner Einheit mehr zuordnen. Das geht erst wieder, wenn es ausgerückt ist oder der Abruf zurückgenommen wurde.

## [1.0.0-alpha.161](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.160...v1.0.0-alpha.161) (2026-10-29)

### Lagekarte

- **Freie Zeichen „Person, Führungskraft“ in Altform werden jetzt vollständig dargestellt.** Sie tragen das Führungskraft-Kennzeichen (Raute mit Kappe), so wie es Fachobjekte schon haben. Im Inspector erscheint bei diesen Zeichen kein Hinweis „vereinfacht“ mehr.
- Lässt sich das Führungskraft-Kennzeichen in einem Einzelfall nicht zeichnen, erscheint das Zeichen trotzdem, nur ohne das Kennzeichen.
- Für die Angabe „Sonderfunktion“ an Altzeichen gibt es weiterhin kein Gegenstück. Sie wird nicht dargestellt, und der Inspector markiert solche Zeichen weiter als „vereinfacht“.

## [1.0.0-alpha.160](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.159...v1.0.0-alpha.160) (2026-10-28)

### Dokumentation

- Die Bilder in den Kapiteln **Material** und **Einsatzoberfläche** der Anwenderdokumentation sind neu erstellt und zeigen wieder den aktuellen Stand der Oberfläche.
- Die Bildbeschreibungen im Kapitel **Material** passen jetzt zu den neuen Bildern. Das Beispiel zum Dialog „Material disponieren“ nimmt dafür ein freies Gerät, das noch keinem Einsatz zugewiesen ist.

## [1.0.0-alpha.159](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.158...v1.0.0-alpha.159) (2026-10-28)

### Kommunikation

- **Eingangshinweis für Alarmierungen in richtiger Reihenfolge:** Kommen mehrere Meldungen kurz hintereinander an, zeigt der Hinweis sie jetzt in derselben Reihenfolge wie der Verlauf auf dem Server: geordnet nach dem Eingangszeitpunkt, die neueste oben. Bisher konnte ein älterer Eingang oben stehen, wenn sein Meldungstext erst nach dem eines neueren Eingangs geladen war.

## [1.0.0-alpha.158](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.157...v1.0.0-alpha.158) (2026-10-27)

### Lagekarte

- Wird die Lagekarte ohne Netz neu aufgebaut, zeigt sie wieder alle Marker. Bisher konnte eine ohne Internetverbindung neu geöffnete Karte keine Marker zeichnen.

### Kräfte und Mittel

- **Materialliste:** Auf schmaleren Bildschirmen wird die Spalte „Kategorie“ ausgeblendet. Ihr Filter bleibt dann als Auswahlfeld „Kategorie“ über der Tabelle erreichbar. Er wirkt wie gewohnt und erscheint als Filter-Chip.
- **Seitenkopf:** Der Seitentitel steht auf Fahrzeuge und Material jetzt genauso hoch wie auf Personal. Bisher rutschte er dort durch die Segmentleiste in den Bedienmodi „komfortabel“ und „Handschuh“ einige Pixel nach unten. Im kompakten Modus behält der Kopf seine vorgesehene Höhe.
- **Unfallhilfsstellen:** Im Kopf einer Unfallhilfsstelle stand vor der Materialzahl ein Stück Entwicklertext. Er wird nicht mehr angezeigt.

### Betrieb und Installation

- Die Anwendung lädt beim Start deutlich weniger Code vorab: Der Hauptteil ist von etwa 3,2 MB auf etwa 2,1 MB geschrumpft. Die Kartenbibliothek wird separat geladen.
- Die Bibliothek der taktischen Zeichen und weitere Bausteine der Oberfläche sind aktualisiert.

### Anwenderdokumentation

- In den Bildern der Dokumentation stehen Zeitangaben jetzt in taktischer Zeit.
- Neue Bilder zeigen die aktuelle Oberfläche: Zeiteingabe, Lagekarte im Nachtbetrieb, Ortsfeld mit „Ort suchen“ und das Feld „Kategorie“ in der Materialliste. Auch die Listen von Tieren, Betroffenen, Evakuierung und Bereitstellungsräumen sind neu abgebildet, jetzt mit Sortieren und Filtern im Spaltenkopf.
- Das Kapitel Unfallhilfsstellen hat einen neuen Ablauf mit Bild: „Die Liste der Unfallhilfsstellen sortieren und filtern“.

## [1.0.0-alpha.157](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.156...v1.0.0-alpha.157) (2026-10-27)

### Betroffene

- **Körperschema mit neu gezeichneten Figuren:** Die drei Umrisse (männlich, weiblich, neutral) haben jetzt eine weiche, natürliche Kontur statt der bisherigen kantigen Formen. Die Arme stehen frei vom Rumpf, Kopf und Füße sind realistischer geformt.
- **Vorder- und Rückansicht leichter zu unterscheiden:** Feine Binnenlinien zeigen, welche Seite zu sehen ist. Vorn sind es Schlüsselbeine und Knie, hinten Wirbelsäule, Schulterblätter und Gesäßfalte. Die Linien sind zurückhaltender als die Kontur, fehlen in der kleinen Figur und erscheinen im Druck schwarz ohne Füllung.
- **Bestehende Einträge bleiben gültig:** Die antippbaren Körperbereiche sind gleich geblieben. Bereits gesetzte Markierungen stehen weiterhin am selben Körperteil.
- **Anwenderdokumentation:** Die Abbildung zum Körperschema zeigt die neuen Figuren.

## [1.0.0-alpha.156](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.155...v1.0.0-alpha.156) (2026-10-27)

### Wichtige Änderungen

- **Datenbankmigrationen:** Dieses Release spielt beim Start vier neue Migrationen ein. Sie legen die Benachrichtigungs-Vorgaben je Funktion an, erweitern die Benachrichtigungsquellen, benennen Felder um und entfernen Altspalten.
- **Altspalten endgültig entfernt:** Abschnitte, Einheiten und die eigene Führungsstelle haben die alten Felder „Kommunikationsmittel“ und „Erreichbarkeit“ nicht mehr. Telefon und weitere Wege stehen schon seit einem früheren Release als typisierte Verbindungen bereit. Einen Rückweg zu den alten Spalten gibt es nicht. Veraltete Clients, die die Felder noch senden, bekommen weiterhin einen Fehler.
- **Schnittstelle: Feld umbenannt.** Im Presse-Log und an der Betreuungsstelle heißt das Feld „erreichbarkeit“ jetzt „kontaktweg“. Die gespeicherten Werte bleiben erhalten, die Oberfläche ändert sich nicht. Eine Anfrage mit dem alten Feldnamen wird abgelehnt und fordert dazu auf, die Seite neu zu laden. Sie wird nicht mehr still verworfen.
- **Neue Schnittstelle:** Die Benachrichtigungs-Vorgaben je Einsatz lassen sich jetzt lesen und setzen. Setzen dürfen nur Nutzer mit Verwaltungsrecht.

### Benachrichtigungen und Eingänge

- **Vorgabe je Funktion am Einsatz:** In den Einsatz-Einstellungen legt die Einsatzleitung unter dem neuen Reiter „Benachrichtigungen“ je Eingangsart fest, für welche Führungsfunktionen sie still ist. Das gilt auch für Mitglieder ohne Funktion. Hat jemand mehrere Funktionen, gewinnt die lauteste Einstellung. Ohne eigene Festlegung ist der Lagebericht standardmäßig still. Wer kein Verwaltungsrecht hat, sieht die Vorgaben nur.
- **„Stumm auf diesem Gerät“:** Im Verlauf am Knopf „Eingänge“ lässt sich jede Eingangsart für das eigene Gerät stumm schalten. Eine stumme Art zeigt dann kein Band, spielt keinen Ton und erzeugt keine Systemmeldung. Die Zahl der Eingänge und der Verlauf bleiben erhalten.
- **Neue Anlässe für Benachrichtigungen:**
  - Wenn die letzte Rückmeldung einer Einheit überfällig ist, bekommen alle, die Meldungen bearbeiten, je Überfälligkeit einen Eingang.
  - Wird eine Person als vermisst angelegt oder auf „vermisst“ gesetzt, geht ein **Alarm** an alle, die das Modul Personen lesen.
  - Streicht jemand die Alarmierung oder das Eintreffen der geplanten ablösenden Einheit in der Kräfte-Zeitachse, wird das gemeldet.
  - Unwetterwarnungen ab Warnstufe Rot sind jetzt ein Alarm mit lautem Ton, der sich nicht abschalten lässt.
- **Eingänge ohne Netz:** Der Verlauf der eigenen Benachrichtigungen ist ohne Verbindung lesbar, auch nach einem Neuladen. Das Paneel zeigt dann den Datenstand mit dem Zusatz „offline“. „Alle gelesen“ wird ohne Netz vorgemerkt und nach der Rückkehr gesendet. Die Zahl fällt sofort und springt danach nicht zurück.
- **Eingangsband verdeckt keine Leisten mehr:** Das Band rückt jetzt über angepinnte Fußleisten, etwa „Erfassen“ im Einsatztagebuch oder „Freigeben“ am Befehlsentwurf. Das gilt auf schmalen wie breiten Bildschirmen und auch beim Rollen innerer Bereiche.

### Betroffene

- Der Fundort bei der Personen-Aufnahme ist jetzt ein Ortsfeld mit Ortssuche und Kartenvorschau. Auf gekoppelten Geräten bleibt er ein Textfeld mit Koordinaten.
- Koordinaten dürfen auch mit „/“ als Trenner eingegeben werden.
- Eine Unfallhilfsstelle (UHS) lässt sich nachträglich bearbeiten: Bezeichnung, Standort und Notiz. „Stornieren“ und weitere Kopfaktionen liegen jetzt in einem Aktionsmenü.

### Aufträge und Befehle

- Das Auftragsdetail zeigt bei einem verorteten Ziel einen Kartenausschnitt und bietet „Auf Lagekarte zeigen“ an.

### Kräfte und Mittel

- Bei Fahrzeugen und Material fragt die Anwendung jetzt nach, bevor eine geänderte, noch nicht gespeicherte Angabe verloren geht. Das gilt auch beim Wechsel zwischen Liste und Tableau.
- Die Wechselzeiten von Schichtmodellen im Einsatztagebuch folgen der Zeitdarstellung des Einsatzes: taktisch „0600/1800“, bei „Datum und Uhrzeit“ „06:00/18:00“.

### Betreuung und Verpflegung

- Wenn zwei Personen gleichzeitig ein Verpflegungszeitfenster ändern, kommt jetzt die Rückfrage „Zwischenzeitlich geändert“. Zur Wahl stehen „Verwerfen und neu laden“ und „Meine Änderung übernehmen“.
- Beim Nachtragen einer Ausgabe hat das Ortsfeld eine Ortssuche. Gespeichert wird nur der Text.

### Zeitdarstellung

- Vorbelegte Titel von Lagevorträgen, die Ereigniszeit beim Erfassen, die Uhrzeiten im Verpflegungsplan und die Wechselzeiten der Schichtmodelle folgen jetzt der gewählten Zeitdarstellung. Bisher waren sie immer taktisch.
- Gespeicherte Titelvorschläge richten sich nur nach den Einstellungen von Einsatz und Organisation, nicht nach der Wahl am einzelnen Gerät.
- Vom Server erzeugte Texte, etwa zu Verpflegung, Zeitachse, Auftragsfrist, Nachforderung und Ablösung, nutzen einheitlich die Zeitzone und Darstellung des Einsatzes. Fehlt dort eine Einstellung, gilt die der Organisation, sonst Europe/Berlin. Eine ungültige Zeitzone am Einsatz verdrängt keine gültige der Organisation mehr.

### Darstellung

- Im Nachtbetrieb werden taktische Zeichen auch außerhalb der Lagekarte richtig hell dargestellt: im Meldebild, im Organigramm, in der Gefahrauswahl und in der Skizze. Das helle Quadrat hinter dem Zeichen entfällt. Am Tag und im Druck bleibt die gewohnte Farbgebung, auch bei Zeichen, die erst für den Druck aufgebaut werden.

### Betrieb und Installation

- Die Desktop-App zeigt die Zahl ungelesener Eingänge am App-Symbol, unter macOS im Dock. Wo das System das nicht kennt, etwa unter Windows, entfällt die Anzeige ohne Fehlermeldung. Sind mehrere Fenster offen, zeigt das Symbol die größte Zahl.

## [1.0.0-alpha.155](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.154...v1.0.0-alpha.155) (2026-10-27)

### Lageüberblick

- **Kein Springen mehr beim Laden der „Offenen Vorgänge“:** Während die Abschnitte laden, halten sie schon so viele Platzhalterzeilen, wie Einträge zu erwarten sind (höchstens drei). Die Bereiche darunter verrutschen nicht mehr, wenn die Listen erscheinen. Das macht sich vor allem auf breiten Bildschirmen bemerkbar.

### Meldungen

- **Spaltenauswahl im Meldebild in der Werkzeugzeile:** Der Schalter „Spalten“ steht jetzt in derselben Zeile wie Druck, Lagebericht und Ausklappstufe statt in einer eigenen zweiten Zeile. Damit die Zeile auch bei 1366 px Breite einzeilig bleibt, startet das Suchfeld schmaler. Im Ausdruck erscheint die Zeile weiterhin nicht.

### Kommunikation

- **Funkplan merkt sich die gewählte Darstellung:** Der gewählte Reiter, zum Beispiel „Sprechgruppen“, bleibt in der Adresse stehen. Wer von dort einem Teilnehmer folgt und dann „Zurück“ wählt, landet wieder in derselben Darstellung mit Filter und Sortierung und nicht mehr in der Tabelle. Ein Reiterwechsel legt keinen eigenen Schritt im Browserverlauf an. Links aus Sprungmarken, Sprungpalette, Stab-Seite und Kommunikationsplan funktionieren wie bisher.

### Benachrichtigungen

- **„Erinnerung fällig“ führt direkt zur Erinnerung:** Ein Klick auf die Benachrichtigung öffnet die Erinnerungsseite und hebt die betroffene Erinnerung hervor. Eine fällige Erinnerung bleibt dabei als Alarm markiert. Die Anwenderdokumentation ist entsprechend ergänzt.

### Verwaltung und Datenschutz

- **Listeneinstellungen gehören zum angemeldeten Benutzer:** Sortierung, Filter und Suchbegriffe einer Liste gelten jetzt nur noch für den Benutzer, der sie gesetzt hat. Bisher konnte eine andere Person nach einem Kontowechsel im selben Browser, etwa über einen zweiten Tab, die Listen mit den Suchbegriffen und Filtern der vorigen Person sehen. Ein Suchbegriff kann dabei einen Namen enthalten. Wer die Seite nur neu lädt, behält seine Einstellungen.

## [1.0.0-alpha.154](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.153...v1.0.0-alpha.154) (2026-10-26)

### Bedienoberfläche

- **Ruhiger Seitenaufbau beim Öffnen eines Einsatzes:** Beim Laden einer Einsatzseite sprang bisher der ganze Rahmen mit Seitenleiste, Bereichsleiste und Inhalt um etwa eine Zeilenhöhe nach unten. Der Grund: Der Kopf wechselte während des Ladens von einer auf zwei Zeilen. Der Rahmen bleibt jetzt stehen, in allen Darstellungsdichten.
- **Benutzermenü mit fester Breite:** Im Einsatz hat das Benutzermenü oben rechts jetzt immer dieselbe Breite. Es wird also nicht mehr breiter, wenn nach dem Laden die Funktion statt des Namens erscheint (z. B. „Einsatzleitung“ statt „Administrator“). Ein längerer Name oder eine längere Funktion wird mit „…“ gekürzt. Der volle Text steht im Tooltip und im Menü selbst.
- **Mehr Platz auf kleineren Bildschirmen:** Der Kopf bleibt in der kompakten Darstellung bis 1280 px Breite einzeilig. Auf einem typischen Laptop-Bildschirm im Führungsfahrzeug mit 1366 px gibt es daher keinen Umbruch mehr.
- **Schriften schon beim ersten Bild:** Die App zeigt die erste Ansicht jetzt in den richtigen Schriften. Bisher erschien kurz eine Ersatzschrift, und der Seitenkopf rutschte danach zurecht. Beim Start wartet die App dafür höchstens 0,3 Sekunden auf die Schriften. Laden die Schriften nicht, startet die App trotzdem ohne Verzögerung.

### Dokumentation

- Die Bilder in den Kapiteln „Einsatz-Oberfläche“ und „Anmelden und abmelden“ der Anwenderdokumentation zeigen jetzt den neuen Seitenkopf.

## [1.0.0-alpha.153](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.152...v1.0.0-alpha.153) (2026-10-25)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Drei neue Migrationen werden beim Start automatisch eingespielt. Sie halten die Herkunft „am Raum“ an Einheiten aus einer Nachforderung fest, speichern Material-Positionen an Einheiten-Vorlagen und sichern die letzte Besetzung beim Auflösen einer Einheit.
- **Schnittstelle entfernt:** Die Routen `PUT` und `DELETE /api/einsaetze/{id}/einheiten/{eid}/material/{em_id}` gibt es nicht mehr. Den Ort von Material setzt und löst nur noch die Material-Disposition (Disponieren, Aufteilen, Ändern eines Postens). Dafür ist die Freigabe für das Modul Material nötig.
- **Neue Schnittstellen und Parameter:**
  - `PUT /api/einheit-vorlagen/{id}/material` pflegt das Material einer Vorlage.
  - Mit `?aufgeloeste=1` liefert die Einheitenabfrage auch die letzte Besetzung.
  - Die Nachforderung liefert zusätzlich die Einheiten, die am Bereitstellungsraum eingetroffen sind.
- **Sprechgruppen einer Einheit:** Die Anwendung ordnet Sprechgruppen jetzt einzeln zu und löst sie einzeln, statt die ganze Liste zu überschreiben. Die bisherige Sammeländerung am Server bleibt erhalten.

### Kräfte und Mittel

- **Aufgelöste Einheiten lesend öffnen:** Eine aufgelöste Einheit lässt sich ohne Bedienelemente ansehen, mit ihrer letzten Besetzung (Personen mit Führer und Sitz, Fahrzeuge, Material mit Menge). Sie öffnet sich aus dem Block „Aufgelöst“ der Einheitenliste oder aus dem ETB-Eintrag der Auflösung.
- **Material in Einheiten-Vorlagen:** Vorlagen haben eine Sektion „Material“. Dort stehen Material aus dem Stamm, die Menge und der Ort (an der Einheit oder auf einem Fahrzeug der Vorlage).
  - Beim Bilden einer Einheit wird das Material gleich mit disponiert.
  - Die Vorschau zeigt je Position den Zustand und sperrt Material, das außer Dienst oder schon im Einsatz ist. Der Grund steht an der Zeile.
  - Das ETB vermerkt das Material im Sammeleintrag.
- **Besatzung im Paneel „Fahrzeuge und Besatzung“:**
  - Je Fahrzeug übernimmt „Personal der Einheit übernehmen“ freie Kräfte der Einheit bis zum Soll.
  - Lehnt der Server eine Zuordnung ab, steht der Grund an der Zeile.
  - Ist die Zeile inzwischen live verschwunden, erscheint der Grund als schließbarer Hinweis auf der Seite, statt verloren zu gehen.
- **Einheitswechsel einer Person:** Das ETB nennt die alte und die neue Einheit und gegebenenfalls „Einheitsführer von … endet“. Wer dieselbe Einheit erneut wählt, verliert die Führung nicht mehr still.
- **Aktueller Funkrufname:** Mitgliederlisten von Einheiten und das Freigeben eines Fahrzeugs zeigen nach einer Umbenennung im Stamm den aktuellen Funkrufnamen statt des alten.
- **Zeitachse entlassener Personen berichtigen:** An der Zeitachse einer entlassenen Person gehen „Nachtragen“ und „Streichen“ wieder. Danach darf keine Einsatzperiode offen bleiben. Das ETB vermerkt „berichtigt nach Entlassung“.
- **Nachforderung:**
  - Die Karte trennt Einheiten, die „am Raum eingetroffen“ sind, von denen, die „als Einheit übernommen“ wurden.
  - „Als Einheit übernehmen“ macht ein gleichnamiges aktives Fahrzeug ohne Einheit zur Einheit, samt Besatzung und Raum, statt die Übernahme abzulehnen.
  - Ein Storno nach der Verknüpfung am Raum bucht nicht aus.
- **Sprung zum Material:** „Material ↗“ an der Nachforderungskarte springt direkt auf den Posten und hebt ihn in der Materialliste hervor, wenn genau ein Posten im Einsatz steht.

### Kommunikation

- **Sprechgruppen einer Einheit:** Änderungen gehen einzeln an den Server. So überschreibt ein Arbeitsplatz nicht mehr, was ein anderer oder die Fernmeldeskizze inzwischen zugeordnet hat. Jede wirksame Zuordnung oder Lösung erhält einen eigenen ETB-Eintrag.
- **Verbindungen:** Ein Klick auf eine Nummer oder Mailadresse wählt bzw. schreibt direkt. „Bearbeiten“ ist ein eigener Knopf daneben.
- **Erinnerungen:** Ein Link kann jetzt auf eine einzelne Erinnerung zeigen. Sie wird hervorgehoben und ins Bild gerollt, offen oder abgeschlossen. „Offene Vorgänge“ und „Nächste Marken“ im Führungsüberblick verlinken jede Erinnerung einzeln.

### Einsatztagebuch

- ETB-Einträge zeigen die genannten Einheiten als Verweis „Einheit «Name»“, auch bei Auftragseinträgen.

### Betreuung und Verpflegung

- Wer in der Verpflegung das Segment wechselt (laufend, vergangen, Stellen), während eine Bearbeitung ungespeichert ist, wird jetzt gefragt („Bleiben“/„Verwerfen“). Bisher ging die Eingabe ohne Rückfrage verloren.

### Bedienung und Darstellung

- **Erfassungsdialog im Handschuh-Modus:**
  - Das Schließkreuz überlappt das erste Feld nicht mehr.
  - Auf schmalen Bildschirmen bleibt die Knopfleiste mit „Übernehmen“ am unteren Rand sichtbar.
- **Seitenleiste:** Der Fuß der Navigationsleiste klebt nicht mehr. Bei geringer Bildschirmhöhe verdeckt er keine Kategorien mehr.
- **Abstände:** Kopfaktionen in Personal, Material, Fahrzeuge, Einsatzabschnitte, Kräfteübersicht, Presse, Lagemeldungen und Schaden-Detail halten den vorgesehenen Abstand. Im Handschuh-Modus sind das 16 statt 7 px.
- **Tabellen:**
  - Sortierbare Spaltenköpfe reagieren nur auf ihren Inhalt, nicht auf die Polsterung. Benachbarte Köpfe lassen sich so nicht mehr versehentlich treffen.
  - Ein offenes Filtermenü behält seine angehakten Werte, auch wenn sich die Tabelle im Hintergrund aktualisiert.
- **Datensicht-Karten:** Längere Werte brechen nicht mehr unnötig um. Felder halten in allen Dichtestufen den Zielabstand zueinander.

## [1.0.0-alpha.152](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.151...v1.0.0-alpha.152) (2026-10-23)

### Lagekarte

- **Adresssuche ohne Internet:** Die Ortssuche in der Lagekarte und im Ortsfeld (mit und ohne Einsatz) sucht zuerst in den installierten Offline-Karten und erst danach beim Geocoder. Treffer aus der Offline-Karte stehen oben und tragen den Zusatz „aus Offline-Karte“.
- Ist der Geocoder nicht erreichbar, liefert die Suche trotzdem die Treffer aus der Offline-Karte. Füllen diese alle fünf Plätze der Trefferliste, fragt Lifeline Hub den Geocoder gar nicht erst an.
- Zeigt der Geocoder einen Ort mit gleichem Namen, der weniger als 30 m von einem Treffer aus der Offline-Karte entfernt liegt, erscheint er nicht noch einmal in der Liste.
- **Ortsname ohne Internet:** In der Ort-Vorschau steht die nächste Adresse im Umkreis von 75 m aus der Offline-Karte. Der Geocoder wird nur gefragt, wenn dort keine passende Adresse liegt.

### Einsatztagebuch

- **Von/An mit Vorschlägen:** Die Felder Von und An schlagen in festen Gruppen vor: „Im Einsatz“ (Funkrufnamen), „Stammdaten“ (Fahrzeuge, externe Stellen) und „Zuletzt verwendet“. Ein Wort am Eintrag zeigt, woher er stammt, nicht nur eine Farbe. Demo-Einträge stehen am Ende der Liste.
- Frei eingetippte Werte lassen sich mit „In Stammdaten übernehmen“ in die Stammdaten aufnehmen. Wer dafür kein Recht hat, sieht die Schaltfläche gesperrt und den Grund dazu.
- Die Eingabetaste verhält sich wie bisher: Bei offener Vorschlagsliste übernimmt sie einen Vorschlag nur, wenn er vorher mit den Pfeiltasten gewählt wurde, sonst wird der Eintrag abgeschickt. Im Handschuh-Modus sind die Zeilen der Vorschlagsliste größer.
- Die Liste „Zuletzt verwendet“ wird auf dem Gerät gespeichert und beim Abmelden gelöscht.

### Kommunikation

- Absender und Empfänger im Meldungsformular haben dieselben Vorschläge wie Von/An im Einsatztagebuch.

### Führung

- **Offene Vorgänge im Überblick:** Das neue Paneel „Offene Vorgänge“ ersetzt im Führungsüberblick die Paneele „Offene Aufträge“ und „Nachforderungen“. Es hat fünf Abschnitte in fester Reihenfolge: Meldungen, Aufträge, Nachforderungen, Erinnerungen und Ablösungen.
- Jeder Abschnitt zeigt die Anzahl offener Vorgänge, die drei dringendsten Einträge mit direktem Sprung dorthin und einen Link „alle ↗“ ins jeweilige Modul.
- Ohne offene Vorgänge steht dort „keine“. Ist ein Bereich gesperrt, steht „—“ mit Grund. Wurde der Bereich mangels Netz nie geladen, steht „ohne Netz nicht geladen“.
- Mit der Umschaltung „alle / meine Stelle“ lassen sich die Einträge auf die eigene Stelle beschränken. Die Zahlen bleiben dabei gleich.
- Bei den Nachforderungen zählt der Überblick jetzt auch die überfälligen: Sie sind zugesagt oder unterwegs, aber der erwartete Eintreffzeitpunkt ist vorbei. Es gilt dieselbe Regel wie auf dem Nachforderungs-Board.

### Betrieb und Installation

- Offline-Karten kommen jetzt mit einem Adressindex. Lifeline Hub lädt ihn mit der Region herunter, aktualisiert ihn zusammen mit der Karte und prüft seine Prüfsumme. Beim Löschen einer Region und beim Aufräumen nach dem Start wird er mit entfernt.
- Der Kartendienst baut den Adressindex für jede Region aus denselben OpenStreetMap-Daten wie die Karte und nennt ihn im Kartenkatalog. Ältere Kataloge ohne Adressindex funktionieren weiter. Scheitert der Bau des Index, wird die Region trotzdem bereitgestellt, nur ohne Index.
- Für das Update ist keine Datenbankmigration nötig.

## [1.0.0-alpha.151](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.150...v1.0.0-alpha.151) (2026-10-23)

### Wichtige Änderungen

- **Erster Start nur mit Lizenzannahme:** Auf einer leeren Datenbank startet der Server nur mit `--lizenz-akzeptiert` oder `LIFELINE_LIZENZ_AKZEPTIERT=true`. Fehlt der Schalter, gibt der Server den Lizenztext aus und bricht ab, bevor Organisation oder Admin angelegt werden. Bestehende Installationen starten ohne Änderung.
- **Zeitformat wird zur Zeitdarstellung:** Die bisherige Einstellung „Zeitformat“ (24h/12h) an Organisation und Einsatz heißt jetzt „Zeitdarstellung“. Sie hat die Werte „taktisch“ und „Datum und Uhrzeit“. Bisher gespeicherte Werte werden zurückgesetzt. Damit gilt die Vorgabe: taktische Zeit als DTG, z. B. `101430okt26`.
- **Funk und Telefon statt „Erreichbarkeit“:** Abschnitt, Einheit und eigene Führungsstelle haben jetzt typisierte Verbindungen (Mittel, Wert, Hinweis). Die Felder „Kommunikationsmittel“ und „Erreichbarkeit“ entfallen. Bestehende Angaben werden ohne Verlust übernommen. Wer über die Schnittstelle schreibt: Anfragen mit den alten Feldern lehnt der Server jetzt mit einem Fehler ab.
- **Stamm-Gerät nur einmal je Einsatz:** Ein Gerät mit Bestandsnummer lässt sich in einem Einsatz nicht mehr zweimal aktiv disponieren. Gerät ohne Bestandsnummer und Verbrauchsgut sind nicht betroffen.
- **Eingabegrenzen am Material-Stamm:** Freitexte haben höchstens 200 Zeichen, die Bemerkung höchstens 2 000. Längere Eingaben werden abgewiesen.
- **Datenbankmigrationen:** Neu in der Datenbank sind:
  - Stufe „still“ für Benachrichtigungen
  - Verbindungen am Einsatz
  - Zeitdarstellung
  - Koordinaten für das Ziel eines Auftrags und die Sammelstelle
  - Herkunft einer Übernahme aus einer Nachforderung
  - Merker für den Sofortalarm
  - Wahl der Lagekennzahlen

### Zeitdarstellung

- Alle Anzeigen zeigen Zeiten einheitlich, in der Vorgabe taktisch: in Listen und Zeitachsen heute „1446“, an einem anderen Tag „091446“, in Details der volle Zeitpunkt „091446okt26“. Das gilt für ETB, Meldungen, Lagebild, Kräfte, Ablösung, Aufträge, Betreuung, Verpflegung, Lagekarte, Chat, Alarme und mehr.
- Im Profil („Darstellung auf diesem Gerät“) und in der Sprungpalette lässt sich je Gerät „Datum und Uhrzeit“ wählen. Die Wahl am Gerät geht vor der des Einsatzes, diese vor der der Organisation.
- Ausdrucke tragen die volle DTG und folgen immer der Einstellung von Einsatz oder Organisation, nie der Gerätewahl.
- Texte, die der Server ins ETB schreibt, nennen Zeiten in der Darstellung des Einsatzes. Beispiele: Nachträge, Verpflegungszeiträume, Eintreffen einer Nachforderung, Fristen und Ablösungshinweise. Bereits geschriebene Einträge behalten ihren Wortlaut.
- Auch der Datenstand („Stand 1405“) folgt der gewählten Darstellung.
- Zeitfelder nehmen überall eine Kurzeingabe wie „1430“ und übernehmen sie mit Enter. Der Filter „von“/„bis“ im Zugangsprotokoll ist jetzt ein zusammenhängender Zeitraum. „gez. DTG“ in der Fernmeldeskizze fällt nie in die Zukunft.
- Dezimalzahlen stehen mit Komma: „1,20 km“, „1,5 MB“. Dezimalfelder nehmen Komma und Punkt.

### Einsatztagebuch

- Zeitspalte und Stundenköpfe zeigen taktische Zeit. Bausteine setzen `{uhrzeit}` als „1430“ und `{datum}` als „10okt26“ ein.
- Der ETB-Druck, Modullisten und der Einsatzbericht zeigen die volle DTG.

### Listen und Tabellen

- Tabellen sortieren und filtern direkt im Spaltenkopf. Ein Filterhinweis zeigt die Trefferzahl, Chips zeigen die aktiven Filter, und „Filter zurücksetzen“ hebt alle auf.
- Sortierung, Filter und Suche stehen in der Adresse. Ein Link zeigt damit dieselbe Sicht, und ohne Parameter gilt der zuletzt genutzte Stand der Sitzung.
- Verfügbar für:
  - Fahrzeuge, Personal, Material und Sprechgruppen
  - Betroffene, Tiere und Evakuierung
  - Unfallhilfsstellen samt UHS-Kräften und Bereitstellungsräume
  - Mitglieder, Aufbewahrung, alle Stammdaten und Kataloge
  - Presse-Log (Filter nach Art)
- Bei Betroffenen wird der Suchbegriff wegen der Personendaten nicht in die Adresse übernommen.

### Kräfte und Mittel

- **Nachforderungen und Bereitstellungsraum:**
  - Der Dialog „Eintreffen buchen“ zeigt die erwarteten Kräfte aus zugesagten oder unterwegs befindlichen Nachforderungen, auch am gekoppelten Gerät des Raums. Die gebuchte Einheit wird mit der Nachforderung verknüpft.
  - Trifft ein Fahrzeug ohne Einheit aus einer Nachforderung ein, wird es automatisch zur Einheit, am Raum gebucht und verknüpft.
  - „Diese buchen“ bei der Warnung vor einer Doppelbuchung behält jetzt den Verweis auf die Nachforderung.
  - Sind bereits Einheiten verknüpft, bietet die Karte nur noch Schritte nach vorn an. Zurückziehen, Ablehnen und Rücknahme sind dann mit Grund gesperrt.
  - Eine fälschlich übernommene Einheit lässt sich mit „Übernahme stornieren“ zurücknehmen, auch wenn sie schon am Raum gebucht ist.
  - Schnellwahl und Vorschläge bei der Erfassung berücksichtigen die häufigen Arten aus anderen Einsätzen der Organisation.
  - Übernommene Einheiten stehen in der Kartenzeile kompakt hintereinander statt jede in einer eigenen Zeile.
  - Der Ablehnungsgrund hat höchstens 200 Zeichen.
- **Material:**
  - Ein von Hand erfasster Posten lässt sich nachträglich einer eingetroffenen Nachforderung zuordnen.
  - Das Gerät am Bereitstellungsraum zeigt das Material seines Raums, nur zum Lesen.
  - Statuswechsel nennen im ETB und im Kräftebild das Wort der Oberfläche statt eines internen Werts.
  - Der Aufklapper der Fahrzeugliste heißt „Details“. Leerzustände sind klarer („Kein anderes Material“, „Kein Material im Einsatz“).
- **Meldebild:** Das Statusband zeigt den „Zulauf“ aus Nachforderungen je Art mit erwartetem Eintreffen und markiert überfälliges Eintreffen.
- **Verpflegung:** Den Bedarf eines Zeitfensters bearbeitet man direkt in der Karte statt in einem Dialog.

### Führung

- Der „Überblick“ zeigt sechs Kennzahlen wie das Lagebild. Die Warnstufe steht als Hinweis im Seitenkopf. Jedes Paneel hat einen Sprung ins jeweilige Modul.
- Das Statusband des Meldebilds besteht aus Paneelen: Einheiten nach FMS-Status, Personal nach Status und „keine Rückmeldung“.
- „Nachforderungen offen“ lässt sich am Einsatz als Lagekennzahl wählen.

### Kommunikation und Meldungen

- **Funk und Telefon:**
  - Unter „Telefon und weitere Verbindungen“ werden Telefon und weitere Verbindungen erfasst. Ein Abschnitt hat einen eigenen Rufnamen.
  - Der Funkplan hat eine Spalte „Telefon“ und zeigt Lücken „ohne Funkrufname“ und „ohne Telefon“.
  - Der Kommunikationsplan zeigt alle Verbindungen.
- **Benachrichtigungen:**
  - Neuer Knopf „Eingänge“ mit einem Verlauf, unterteilt in „Neu“ und „Früher“, und der Aktion „Alle gelesen“. „Alle gelesen“ wirkt auf allen Geräten der Person.
  - Tab-Titel und App-Symbol zeigen die Zahl der ungelesenen Eingänge.
  - Eingänge erscheinen gebündelt in einem Band unten. Die Toasts oben zeigen nur noch Alarme. Dadurch verdrängt ein Eingang keinen stehenden Alarm mehr.
  - Abgeschaltete Benachrichtigungsarten kommen still in den Verlauf, ohne Toast und Ton.
  - Ungelesene Einträge bleiben 24 statt 12 Stunden erhalten.
  - Eine von Hand erfasste normale Meldung ohne Empfängerfunktion geht als Eingang an alle mit Schreibrecht im Modul Meldungen.
- **Meldungen:**
  - Die Empfängerfunktion lässt sich nachträglich korrigieren. Die Hinweise gehen dann an die richtigen Personen.
  - Eine Meldung lässt sich nachträglich zur Sofortmeldung heraufstufen. Das löst den Sofortalarm einmalig aus.
  - Eine ETB-Berichtigung erscheint an Meldungskarte, Lagemeldung und Vorschau der Sprungpalette als Marke „berichtigt“ mit Sprung zum ETB-Eintrag.

### Orte und Lagekarte

- Ortssuche mit Kartenvorschau gibt es jetzt auch für:
  - Schadensort
  - Standort einer Betreuungsstelle und Sammelstelle eines Evakuierungsbezirks
  - Standort von UHS und Bereitstellungsraum
  - Fundort eines Tiers
  - Ziel eines Auftrags
- Ein gewählter Treffer, eine getippte Koordinate oder ein Punkt auf der Karte speichert die Koordinate mit.
- Beim Anlegen eines Einsatzes schlägt das Ortsfeld nach Kartenwahl oder Koordinate den Ortsnamen vor.
- Taktische Zeichen auf dunkler Kartengrundlage haben eine eng anliegende helle Kontur und bleiben im Nachtbetrieb gut lesbar.

### Betrieb und Installation

- Der Server zeigt die Lizenz an:
  - beim ersten Start vollständig
  - bei jedem Start und bei `--help` als Kurzzeile
  - über den neuen Unterbefehl `lifeline-hub lizenz`
- Das Container-Abbild enthält die Lizenzdatei, und jedes Release enthält eine eigene Lizenzdatei.
- Sicherheitsupdate einer kryptografischen Abhängigkeit nach einer Meldung über nicht zeitkonstante Vergleiche.
- Die Architekturdokumentation (arc42 mit Architekturentscheidungen) ist auf der Website unter „Architektur“ zu finden.

## [1.0.0-alpha.150](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.149...v1.0.0-alpha.150) (2026-10-22)

### Wichtige Änderungen

- **Lagemeldungen sind jetzt Meldungen.** Jede Lagemeldung ist eine Meldung der Art „Lagemeldung“. Eine Datenbankmigration überträgt Lage-Text, Verortung, Übernahme in die Lage und Kenntnisnahme in die Meldungen und entfernt die bisherige eigene Tabelle für Lagemeldungen. Alte Lage-Stände bleiben auf der Karte lesbar.
- **Schnittstelle zur Kenntnisnahme geändert:** Lagemeldungen werden jetzt über die Kennung der Meldung als gesehen markiert. Dafür gibt es neue Pfade je Meldung und für die Sammel-Kenntnisnahme. Die Sammel-Kenntnisnahme erwartet eine Liste von Meldungskennungen. Fremde Anbindungen müssen angepasst werden.
- **Weitere Migrationen:** Nachforderungen erhalten Ziel, Bedarfszeit, Zusagedaten, den neuen Endzustand „zurückgezogen“ und eine Verknüpfung zu Einheiten; die Tabelle der Nachforderungen wird dafür neu aufgebaut. Neu sind außerdem Tabellen für Einsatz-Vorlagen. Bestehende Organisationen bekommen eine Startliste von Vorlagen.
- **Neue Schnittstellen:**
  - Meldungen lassen sich nachträglich korrigieren.
  - Nachforderungen lassen sich bearbeiten und zurückziehen.
  - Eingetroffene Nachforderungen lassen sich als Einheit übernehmen.
  - Einsatz-Vorlagen haben eigene Endpunkte; ein Stichwort lässt sich mit einer Vorlage koppeln.
  - Beim Anlegen eines Einsatzes kann eine Vorlage mitgegeben werden.
  - ETB-Einträge können über ein neues Feld einen Vorgang im Meldungseingang anlegen.
- **Geänderte Regel:** Wer eine Sofortmeldung bestätigt, sichtet sie damit auch. Sie zählt danach nicht mehr als unbearbeitet.
- **Neue Begriffe:**
  - Das Modul heißt jetzt „Meldungen“ statt „Meldungen (eingehend)“.
  - Der Vorgang an der Meldung heißt überall „In die Lage übernehmen“. Neue ETB-Systemeinträge lauten „in die Lage übernommen“; bestehende Einträge bleiben unverändert.

### Meldungen und Lage

- **Meldungen korrigieren:** Über „Bearbeiten“ an der Meldungskarte lassen sich Art, Priorität, Richtung, Von und Empfänger nachträglich ändern.
  - Wortlaut, Absender, Meldeweg und Zeiten bleiben unverändert.
  - Jede Korrektur steht als Systemeintrag mit Verweis im ETB.
  - Der Hinweis „Später nicht änderbar“ entfällt.
- **Aus der Lage nehmen:** Mit Rückfrage. Lage-Text und Verortung lassen sich in den Lagemeldungen und im Inspector der Lagekarte setzen, ändern und leeren. Kommt eine Meldung durch eine Korrektur neu in die Lage, werden S2 und die Einsatzleitung benachrichtigt.
- **Lagemeldung direkt erfassen:** Auf der Seite Lagemeldungen erfassen Sie eine Lagemeldung jetzt direkt. Die Zeilen zeigen Art, Priorität, Richtung, Gerät und Bearbeitungsstand. Ein Filter trennt Meldungen von Geräten und übernommene Meldungen. Am gekoppelten Gerät wählt eine Leiste zwischen Meldung und Lagemeldung.
- **Zeitachse nach Ereigniszeit:** Die Zeitachse der Lagemeldungen ordnet jetzt nach der Ereigniszeit. Nachgereichte Meldungen stehen damit nicht mehr oben. Der Zeitpunkt der Übernahme steht zusätzlich in der Zeile.
- **Eingangshinweis:** Neue Meldungen, die jemand bearbeiten soll, erscheinen gebündelt je Einsatz.
  - Der Hinweis zeigt Absender und Wortlautanfang und bietet „Sichten“ an.
  - Der Ton kommt höchstens alle zwei Minuten.
  - Der Hinweis nimmt während einer Eingabe nicht den Fokus.
  - Die Zahl unbearbeiteter Meldungen steht im Tab-Titel und am App-Symbol.
- **Benachrichtigt werden:**
  - bei dringenden Meldungen, Lagemeldungen und Meldungen von gekoppelten Geräten: alle mit Schreibrecht im Modul Meldungen, bzw. die gewählte Empfängerfunktion und die Einsatzleitung
  - bei der ersten Übernahme in die Lage: S2 und die Einsatzleitung
- **Sofortalarm:** Der Alarm nennt jetzt Absender und Wortlautanfang und springt direkt zur Meldung.
- **Vorschlag S2:** Für eine Lagemeldung wird S2 als Empfängerfunktion vorgeschlagen.
- **Neue Bezeichnungen:** Der Schnellknopf heißt „Lagemeldung an übergeordnete Stelle“, das Paneel im Lagebild „Jüngste ETB-Einträge“.

### Einsatztagebuch

- **Meldungseingang aus dem ETB:** ETB-Einträge vom Typ Meldung oder Lage legen beim Erfassen jetzt zugleich den Vorgang im Meldungseingang an.
  - Der Schalter „Nur protokollieren“ hält einen Eintrag rein im ETB. Er springt nach jedem Erfassen zurück.
  - Ohne Freigabe des Moduls Meldungen bleibt der Schalter an und gesperrt.
  - Wird eine solche Zeile beim Abspielen nach einer Offline-Phase abgelehnt, kann sie mit „Nur protokollieren“ erneut gesendet werden.
- **Verweise:** ETB-Einträge verweisen auf Meldungen und Nachforderungen („Meldung #n ↗“, „Nachforderung ↗“) und springen zur hervorgehobenen Karte. Jede Stufe einer Nachforderung schreibt immer einen Systemeintrag ins ETB.
- **Erfassungsleiste:** „Nur protokollieren“ und „Werte behalten“ stehen ab mittlerer Bildschirmbreite im Reiterband der Entwürfe. Die Leiste wächst im Handschuh-Betrieb nicht mehr in eine zweite Zeile.

### Kräfte und Mittel

- **Status-Board für Nachforderungen:**
  - Spalten Angefordert, Zugesagt, Unterwegs, Eingetroffen; Abgelehnt und Zurückgezogen stehen eingeklappt daneben.
  - Fortschalten per Knopf mit Rückgängig.
  - Auf schmalen Geräten eine Leiste der Stufen mit Zahl.
  - Das Modul steht unter Kräfte & Mittel.
- **Offene Nachforderungen** stehen auch im Führungsüberblick (mit den am längsten wartenden), in der Vorbereitung der Lagebesprechung und im Modulmenü.
- **Schnellere Erfassung:**
  - Sichtbar sind nur Was, Anzahl und Wohin; alles Weitere liegt unter „Weitere Angaben“.
  - Eine Schnellwahl bietet die häufigsten Arten an. „2× RTW“ ist damit mit Klick, Ziffer und Enter erfasst.
  - Ziel kann ein Bereitstellungsraum, ein Einsatzabschnitt oder Freitext sein; neu ist die Angabe „Benötigt bis“.
- **Zusage erfassen:**
  - mit Menge, Wer und voraussichtlichem Eintreffen
  - Eine Teilzusage teilt die Nachforderung; der Rest bleibt angefordert.
  - Ein verstrichenes Eintreffen wird als „überfällig“ markiert.
- **Weitere Aktionen:** Nachforderungen lassen sich bearbeiten und mit Grund zurückziehen.
- **Als Einheit übernehmen:**
  - Eingetroffene Kräfte werden als Einheit angelegt oder mit einer vorhandenen Einheit verknüpft.
  - Bei einem Bereitstellungsraum als Ziel werden Eintritt und Eintreffen automatisch gebucht.
  - Die Einheit zeigt ihre Herkunft mit Sprung zurück zur Nachforderung.

### Lagekarte

- **Zeichenwerkzeuge:** Sie öffnen sich als Menü direkt an der Karte. Es bietet zuletzt verwendete taktische Zeichen zum direkten Platzieren. Das Paneel „Zeichnen“ in der Leiste entfällt.
- **Zonen bearbeiten:** Zonen lassen sich punktweise bearbeiten: Punkte verschieben, einfügen und entfernen, mit Rückgängig. Bei Kreiszonen lässt sich die Mitte verschieben.
- **Radius messen:** Beim Messen „Radius“ erscheint der Kreis als gestrichelte Vorschau.
- **Abschnittsfokus:** „Auf Karte zeigen ↗“ auf der Seite Einsatzabschnitte öffnet die Lagekarte im Fokus des Abschnitts. Bündel aus ausschließlich fremden Kräften werden dabei gedämpft, auch im Lageplan.
- **Ohne WebGL2:** Auf Geräten ohne WebGL2 erscheint „Karte auf diesem Gerät nicht darstellbar“ statt der Fehlerseite der App.
  - Gilt für Lagekarte, Kartenausschnitt des Einsatzorts, Kartenbild des Evakuierungsbezirks und Lagemonitor.
  - Bedienung, Listen und übrige Kacheln bleiben nutzbar.
  - Druck und Anlage des Lageplans nennen den Grund.

### Einsatz anlegen und Einsatzdaten

- **Einsatz-Vorlagen je Organisation:**
  - gepflegt in den Stammdaten, mit Einsatzart und den Modulen, die ausgeblendet werden sollen
  - Stichworte lassen sich mit einer Vorlage koppeln.
  - Beim Anlegen stellt das Stichwort die Vorlage ein, solange keine von Hand gewählt ist.
  - Schreiben dürfen nur System-Admins.
- **Ortsfeld:**
  - zeigt eine Kartenvorschau mit verschiebbarer Nadel (Maus, Finger oder Pfeiltasten)
  - „Auf Karte wählen“ öffnet eine interaktive Karte, auch offline.
  - Eine getippte Koordinate wird ohne Suche erkannt.
  - Ein auf der Karte gesetzter Punkt bleibt beim Nachtippen der Adresse erhalten.
  - Eingebaut in „Einsatz anlegen“ und in die Einsatzdaten.
- **Herkunftsadresse Betroffener:** Sie wird als reiner Text ohne Anfrage an einen Geocoder erfasst.

### Führung und Dokumente

- **Lagevortrag:** Abschnitte mit übernommenem Text zeigen den „Stand der Übernahme“. Ein Stand aus der Vorfassung wird auffällig markiert.
- **Gefahren drucken:** Die Gefahrenseite lässt sich über „Drucken / als PDF“ ausgeben, mit Kopf, Legende, Matrix und Erläuterungen der Bewertung. Der Ausdruck ist schwarz-weiß-tauglich.

### Bedienung

- **Tabellen:** Wer rückwärts in die erste Tabellenzeile tabbt, landet nicht mehr unter dem stehenden Tabellenkopf. Das gilt für alle Katalogtabellen.

## [1.0.0-alpha.149](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.148...v1.0.0-alpha.149) (2026-10-21)

### Lageberichte, Befehle und Pressemitteilungen

- **Rückfrage beim Verlassen eines Entwurfs:** Wer einen Lagebericht oder eine Pressemitteilung bearbeitet und die Seite verlassen will, ohne zu speichern, wird jetzt gefragt. Das gilt wie schon beim Befehl für Brotkrume, Seitenmenü und die Zurück-Taste des Browsers. Zur Wahl stehen „Verwerfen“, „Bleiben“ und „Speichern und weiter“. Ungespeicherte Änderungen gehen so nicht mehr versehentlich verloren.
- Bei der Pressemitteilung prüft „Speichern und weiter“ vor dem Speichern, ob ein Titel eingetragen ist. Der Titel ist das einzige Pflichtfeld.

### Lagebild und Gefahren

- Das Paneel „Gefahrenmatrix“ im Lagebild und der Matrixauszug in der Sprungpalette markieren Gefahren mit Erläuterung jetzt genauso wie die Matrix auf der Gefahrenseite. Sie zeigen ein Dreieck und den Zusatz „· mit Erläuterung“. Den Text der Erläuterung zeigen Paneel und Auszug nicht.
- Paneel und Auszug führen jetzt auch Gefahren der Stufe „keine“, wenn eine Erläuterung dazu erfasst ist, wie schon Lagekarte und Lagevortrag. Die Gebietsliste zählt solche Einträge weiterhin nicht als Gefahr.

### Anwenderdokumentation

- Die Kapitel Lagebild, Gefahren, Lageberichte und Presse beschreiben die neuen Abläufe. Das Bild des Lagebilds zeigt die neue Markierung „mit Erläuterung“.

## [1.0.0-alpha.148](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.147...v1.0.0-alpha.148) (2026-10-21)

### Lagekarte

- **Neue Objektliste in der Kartenleiste:** Die Ansicht „Objekte“ zeigt jetzt alle Objekte in einer durchsuchbaren Liste, verortete wie nicht verortete.
  - Oben steht ein Suchfeld. Die Marke „Nicht verortet“ dient als Filter.
  - Der Einsatzort steht immer in der ersten Zeile.
  - Die Objekte sind nach Art gruppiert. Jede Gruppe zeigt, wie viele ihrer Objekte schon verortet sind („verortet/gesamt“).
  - Ohne Suchbegriff sind die Gruppen zugeklappt. Welche Gruppen offen sind, merkt sich jedes Gerät.
- **Die Paneele „Nicht verortet“, „Verortet“ und „Einsatzort“ gibt es nicht mehr.** Ihre Inhalte stehen jetzt in der Objektliste.
- **Neue Ansicht „Auswahl“:** Ein ausgewähltes Objekt öffnet sich in einer eigenen Ansicht. Dafür gibt es ein drittes Segment „Auswahl“, das nur bei einer aktiven Auswahl erscheint.
  - Eine neue Auswahl wird sofort im Vordergrund angezeigt.
  - Wer zu „Ebenen“ oder „Objekte“ wechselt, behält die Auswahl.
  - Der Rückweg „← Ebenen“ bzw. „← Objekte“ hebt die Auswahl auf, ebenso die Esc-Taste. Ein vorher eingegebener Suchbegriff bleibt dabei erhalten.
  - Ist ein Bündel geöffnet, schließt Esc zuerst das Bündel und hebt erst beim nächsten Druck die Auswahl auf.
- **Abschnitte ohne Fläche** lassen sich jetzt über die Objektliste auswählen und auf der Karte in den Fokus nehmen.
- **Korrektur:** Die Zahl „nicht verortet“ im Seitenkopf zählt wieder nur die Lageobjekte. Ein Einsatzort ohne Koordinate wird dort nicht mehr mitgezählt, er erscheint in der Objektliste und an der Marke. Vorher wurde die Zahl dadurch länger, mit drei Folgen:
  - Auf Handgeräten brach die Kopfzeile um.
  - Ohne Netz wurde der Kopf höher.
  - Beim Laden sprang die Karte.

### Anwenderdokumentation

- Das Kapitel „Lagekarte“ beschreibt jetzt die Objektliste und die Ansicht „Auswahl“, einschließlich Rückweg und der Reihenfolge, in der Esc wirkt.
- Die Abschnitte zu Bereitstellungsräumen und Tieren verweisen jetzt auf die Kartenleiste statt auf „Nicht verortet“.
- Es gibt ein neues Bild der Objektliste. Die Bilder der Lagekarte und des gezeichneten Bezirks wurden neu erstellt.

## [1.0.0-alpha.147](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.146...v1.0.0-alpha.147) (2026-10-21)

### Lagekarte

- **Kartenleiste mit zwei Ansichten:** Die Leiste ist in die Ansichten „Ebenen“ und „Objekte“ geteilt. Das Gerät merkt sich, welche Ansicht zuletzt gewählt war. Ist noch keine gewählt, steht „Ebenen“ vorn. Unter „Objekte“ liegen die bisherigen Paneele, auch das Zeichnen.
- **Ebenenbaum:** Die Ebenen stehen in Gruppen, die sich einklappen lassen: Kräfte, Lage, Betroffene & Versorgung (mit der Tiere-Ebene), Fachebenen mit vier Untergruppen und Hintergrund.
  - Eigene Ebenen und Fachebenen sehen gleich aus. Ein Tipp auf die Zeile schaltet die Ebene ein oder aus.
  - Jede Gruppe hat einen eigenen Schalter. Er zeigt „teilweise“, wenn nur ein Teil der Ebenen sichtbar ist.
  - Mit „Ebene suchen“ lässt sich der Baum filtern. Die Kartenansicht wählt man jetzt im Kopf der Leiste.
- **Modus-Band:** Auf breiten Bildschirmen sitzt die Bedienung der Leistenmodi in einem Band unter der Ansichtswahl, darunter auch die Koordinateneingabe. Zeilen und Paneele zeigen nur noch den Zustand.
- **Gefahrengebiete im Inspector:** Ein Gefahrengebiet nennt bis zu fünf gesetzte Gefahren mit Stufe und Erläuterung. Von dort springt man zu den übrigen.
- Auf großen Bildschirmen ist die Leiste mit einer offenen Gruppe so kurz, dass man nicht rollen muss. Im Handschuhmodus bleiben alle Zeilen und Schalter gut zu treffen.

### Gefahren

- **Kompaktere Matrix:** Die ganze Zelle reagiert jetzt auf den Tipp, auch ihre Ecken. Die Zeilen sind so hoch wie die Bedienelemente der gewählten Dichte, deshalb passen bei 1440 × 900 dreizehn Zeilen auf den Schirm.
- **Gefahren alphabetisch:** Die Gefahren stehen jetzt in alphabetischer Reihenfolge, und zwar überall: in der Matrix, im Lagebild, in der Sprungpalette und in der Gefahrenauswahl bei den Schäden.
- **Gebietsliste mit Aussage:** Jedes Gebiet zeigt jetzt seine Bewertung, etwa „3 Gefahren · hoch“, oder „nicht beurteilt“. Die Zahl der Zonen steht am Sprung „Auf Karte zeigen ↗ · 1 Zone“.
- **Erläuterungen sichtbar:**
  - Zellen mit Erläuterung tragen eine Marke, die in der Legende erklärt ist.
  - Unter der Matrix steht die Liste „Erläuterungen“ mit Datum, Uhrzeit und Namen der letzten Änderung. Ein Tipp auf einen Eintrag öffnet mit Schreibrecht den Dialog, ohne Schreibrecht hebt er die Zelle hervor.
  - Die Schaltfläche „Details …“ heißt jetzt „Erläuterung …“.
- Behoben: Wer mit der Tastatur rückwärts durch die Matrix ging, sah die erste Zeile nicht, weil sie unter der stehenden Kopfzeile lag.

### Lageberichte

- **Neuer Lagevortrag startet mit dem Lagebild:** „Neuer Lagevortrag“ füllt fünf Abschnitte gleich beim Anlegen mit dem aktuellen Stand: Gefahren-/Schadenlage, Eigene Lage, Lageentwicklung, Besondere (Führungs-)Probleme und Medienlage.
  - Ist eine Quelle gesperrt oder nicht abrufbar, bleibt der Abschnitt nicht leer. Er zeigt dann „— (Grund)“.
  - Über den Pfeil am Knopf gibt es weiterhin einen „Leeren Lagevortrag“.
- **Leere Abschnitte nachfüllen:** Im Entwurf füllt „Leere Abschnitte aus dem Lagebild füllen“ nur die Abschnitte, die noch leer sind. Bereits geschriebener Text bleibt unberührt.
- **Gefahrengebiete im Lagevortrag:** Die Übernahme „Gefahren-/Schadenlage“ enthält jetzt den Teil „Gefahrengebiete“ mit Stufe und Erläuterung zu jeder Zelle.

### Betrieb und Installation

- Zwei Bibliotheken zur Zertifikatsprüfung sind auf Versionen aktualisiert, die bekannte Sicherheitslücken schließen.
- Die Anwenderdokumentation zu Lagekarte, Gefahren und Lageberichten ist nachgezogen, die Bilder sind neu erzeugt.

## [1.0.0-alpha.146](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.145...v1.0.0-alpha.146) (2026-10-21)

### Wichtige Änderungen

- **Evakuierung ist jetzt ein eigenes Modul.** Die Evakuierungsbezirke haben eigene Rechte und einen eigenen Zähler. Ihre Schnittstellen liegen nicht mehr unter Betreuung, sondern unter `/api/einsaetze/{id}/evakuierung/…`. Die alten Adressen gibt es nicht mehr. Externe Anbindungen müssen umgestellt werden. Für Live-Aktualisierungen gibt es das neue Ereignis `evakuierung`.
- **Rechte werden übernommen.** Beim Update erhält das Modul Evakuierung dieselben Rollen- und Sichtbarkeitsvorgaben, die bisher für Betreuung galten.
- **Alte Links funktionieren weiter.** Links auf `…/betreuung?bezirk=` leiten auf die neue Seite um. Standmeldungen, die ohne Netz vorgemerkt wurden, gehen nach dem Update an die neue Stelle.
- **Mehrere Datenbank-Migrationen.** Neu sind:
  - Gefahr und Schadensgrad am Schaden
  - Rechte für das Modul Evakuierung
  - Fundort-Koordinate an Tieren
  - Leitung und Erreichbarkeit an Betreuungsstellen
  - Beurteilung je Gefahrengebiet
  - Anlagen-Art „Lageplan“ für Lagebericht und Befehl
  - Bezug einer Nachforderung auf eine Betreuungsstelle
  - Zonen als Kreis

  Die Migrationen laufen beim Start automatisch.
- **Zwei Dialoge entfallen.** „Bearbeiten (Status, Kapazität)“ in der Betreuungsübersicht und „Plangröße fortschreiben“ bei Evakuierungsbezirken sind weg. Beides wird jetzt auf den neuen Detailseiten bearbeitet.

### Lagekarte

- **Absperr- und Gefahrenbereich als Kreis:** Kreise lassen sich über das Paneel „Zeichnen“ oder im Kontextmenü mit „Kreis hier …“ anlegen.
  - Die Mitte wird per Tipp, über den Einsatzort oder über die Suchnadel gesetzt.
  - Der Radius wird eingetippt, per Schnellwahl (50 bis 1000 m) gewählt oder am Rand gezogen.
  - Die Karte zeigt den Radius an der Zone an. Im Inspector lässt er sich ändern, die Änderung steht im ETB.
  - Das Messwerkzeug kann jetzt auch Radien messen.
  - Kreise lassen sich auch per Link vorbelegen.
- **Lageplan drucken und anhängen:** „Drucken / als PDF“ druckt den aktuellen Ausschnitt auf ein A4-Blatt quer. Das Blatt hat Druckkopf, Maßstab, Nordpfeil und eine Legende, die nur das Gezeichnete enthält. Mit „Als Anlage an …“ kommt der Lageplan an einen offenen Entwurf oder an einen neuen Lagevortrag. Der Lageplan passt auch mit Organisationslogo und langer Legende auf ein Blatt.
- **Einsatzabschnitt fokussieren:** Die Karte zoomt auf den Abschnitt und blendet Fremdes gedämpft weiter ein. Ein Band im Kartenfuß beendet den Fokus, Esc ebenso. Es wird nichts gespeichert. Der Fokus lässt sich auch per Link öffnen.
- **Ebene „Tiere“:** Offene und vermisste Tiere stehen als Kreis mit „T“ auf der Karte, vermisste deutlich markiert. Unverortete Tiere lassen sich platzieren. Ohne Freigabe des Moduls Tiere bleibt die Ebene gesperrt, ohne Netz bleibt sie leer.
- **Gefahrenzeichen bei Schäden:** Das Zeichen zeigt jetzt auch den Gefahrenhinweis nach DV 102 und den Schadensgrad als Schraffur.
- **Behoben:** Ein Zeichenauftrag per Link wurde in manchen Fällen ein zweites Mal ausgeführt und verdrängte die Rückmeldung „Gebiet gespeichert“.

### Evakuierung

- **Eigene Seite:** Das neue Modul steht direkt vor „Betreuung“. Die Seite zeigt ein Kennzahlenband „Räumung in Zahlen“ und die Bezirkstabelle. Im Lagebild gibt es die neue Kennzahl „Evakuiert“.
- **Detailseite je Bezirk:**
  - Kopf mit „Stand melden“ und den Räumungsschritten als Knöpfe; „Anordnung aufheben“ fragt vorher nach.
  - Kennzahlen und ein Kartenausschnitt mit Sprung auf die Lagekarte.
  - Stammdaten, die direkt auf der Seite bearbeitet werden.
  - Der Standverlauf.

  Die Detailseite öffnet sich aus der Tabelle und aus der Lagekarte.
- **Bezirk mit Gebiet anlegen:** Beim Anlegen lässt sich direkt eine Fläche zeichnen. Die Lagekarte öffnet dann im Zeichenmodus für den neuen Bezirk und bietet danach „Zurück zu Bezirk …“ an. Weitere Teilflächen lassen sich später von der Detailseite aus zeichnen.

### Betreuung

- **Übersicht als Lagebild der Unterbringung:** Das Band „Unterbringung in Zahlen“ zeigt:
  - In Betreuung
  - Kapazität
  - Frei
  - Stellen in Betrieb
  - Voll/überbelegt
  - mit Personenrecht zusätzlich „Davon namentlich“

  Ein Klick auf eine Zeile öffnet die Stelle. Gibt es noch keine Stelle, führt die Seite direkt zu „Betreuungsstelle anlegen“.
- **Detailseite je Betreuungsstelle:**
  - Belegung melden und Status ändern (In Betrieb nehmen, Schließen, Wieder öffnen).
  - Stammdaten mit den neuen Feldern Leitung und Erreichbarkeit.
  - Meldeverlauf.
  - „Betroffene hier“ (nur mit Personenrecht).
- **Bedarf als Nachforderung:** Das Paneel „Bedarf“ zeigt die offenen Nachforderungen der Stelle. „Bedarf anfordern“ legt eine Nachforderung mit Bezug zur Stelle an. In der Nachforderungsliste lässt sich nach Stelle filtern.

### Schäden und Gefahren

- **Gefahr und Schadensgrad am Schaden:** Beide Angaben lassen sich erfassen, auf der Detailseite ändern und in der Liste filtern. Das ETB nennt sie beim Anlegen.
- **CSV-Export der Schadensliste:** Der Export enthält keine Angaben zu Geschädigten.
- **Gefahrenmatrix:**
  - Jede gültige Zelle zeigt „–“ (keine), bis eine Stufe gesetzt wird.
  - Nicht anwendbare Felder sind schraffiert.
  - Je Gefahrengebiet steht „beurteilt <Zeit> · Name“ oder „nicht beurteilt“.
  - Mit „Beurteilung bestätigen“ wird die Beurteilung im ETB festgehalten.
- **Lagebild und Überblick:** Das Lagebild zeigt nur Gefahren über „keine“ und nennt nicht beurteilte Gebiete.

### Tiere

- **Neues Feld „Verortung“ auf der Detailseite:** „Auf Karte verorten“ bzw. „Auf Karte versetzen“ öffnet die Lagekarte. Die Koordinate lässt sich auch eintippen. Das Verorten erzeugt keinen ETB-Eintrag.

### Lageberichte und Dokumente

- **„Neuer Lagevortrag“ ohne Dialog:** Der Knopf öffnet sofort einen Entwurf. Über den Pfeil am Knopf lassen sich „Lagevortrag zur Entscheidung“ und „Freier Bericht“ wählen.
- **Neue Übersicht:** Paneele „Aktueller Lagevortrag“, „In Arbeit“ (mit Füllstand) und „Verlauf“.
- **Einheitliches Dokumentmuster für Lagebericht, Befehl und Pressemitteilung:**
  - Alle Abschnitte sind offen.
  - Die Eingabefelder wachsen mit dem Inhalt.
  - Eine Gliederung zum Springen markiert leere Abschnitte.
  - Ein Umschalter „Bearbeiten | Lesefassung“ gilt für das ganze Dokument.
- **Teil „Pegel“:** Ein übernommener Lagevortrag enthält den Teil „Pegel“ nur noch, wenn am Einsatz ein Pegel festgelegt ist.

### Lagebild, Wetter und Pegel

- **DWD-Warnung im Kopf des Lagebilds:** Gilt eine amtliche Warnung oder ist eine angekündigt, zeigt das Lagebild sie mit Stufe, Ereignis und Zeitraum an. Die Anzeige führt auf „Wetter & Pegel“.
- **„Wetter & Pegel“:** Die Seite zeigt zuerst die Warnungen. Der Pegel steht nur weiter oben, wenn einer festgelegt ist. „Pegel festlegen“ ist jetzt ein Nebenweg im Kopf.

### Betrieb und Installation

- **Sicherheitsupdate:** Zwei Komponenten für TLS-Verbindungen sind aktualisiert und schließen die Sicherheitslücken RUSTSEC-2026-0382 und RUSTSEC-2026-0383.

## [1.0.0-alpha.145](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.144...v1.0.0-alpha.145) (2026-10-20)

### Betroffene: Tiere

- **„Verbleib erfassen“ statt „Abschließen“:** Ein Tier wird jetzt so abgeschlossen wie eine Person. Im Dialog „Verbleib von T-…“ wählen Sie aus, was mit dem Tier geschehen ist, zum Beispiel „an Tierarzt übergeben“ oder „freigelassen“.
- **Halter wird vorgeschlagen:** Wählen Sie „an Halter übergeben“, steht der bekannte Halter schon im Feld „Übergeben an / Ort“.
- **„Wieder aufnehmen“ statt „Wiederöffnen“:** Ein abgeschlossenes Tier lässt sich wieder in Bearbeitung nehmen.
- **Verbleib überall sichtbar:** Liste, Druck und Archivakte zeigen den Verbleib in einer eigenen Spalte bzw. Angabe. Im Einsatztagebuch steht er als Handlung, etwa „Tier T-001 (Hund): an Tierarzt übergeben“. Wird ein Tier wieder aufgenommen, vermerkt das Einsatztagebuch „Verbleib zurückgenommen“.

### Schadenserfassung

- **Neue Beschriftungen:** Die Schaltflächen heißen jetzt „Schaden übergeben“ und „Schaden abschließen“. So sind sie nicht mit dem Status „übergeben“ zu verwechseln.

### Bedienung der Detailansichten (Tiere und Schäden)

- **Klarere Kopfzeile:** Je Zustand gibt es genau eine Hauptaktion. Daneben steht immer sichtbar „Bearbeiten“. Weitere Statuswechsel und „Stornieren“ finden Sie im Menü der Kopfzeile.
- **Stornieren mit Rückfrage:** Vor dem Stornieren fragt ein Dialog nach. Schlägt das Stornieren fehl, erscheint der Fehler direkt in diesem Dialog.
- **Storniert auf einen Blick:** Stornierte Einträge tragen eine Zustandsmarke „storniert“.
- Die Schaltfläche „Zurück zur Liste“ gibt es nicht mehr.

### Anwenderdokumentation

- Die Kapitel „Tiere“ und „Schäden“ samt Bildern beschreiben die neue Bedienung.

## [1.0.0-alpha.144](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.143...v1.0.0-alpha.144) (2026-10-20)

### Wichtige Änderungen

- **Datenbank-Migration für den Patientenverbleib:** Der Verbleib einer Person wird neu aufgebaut. Er kennt jetzt, wer transportiert (fremdes Rettungsmittel oder Eigentransport mit einem Fahrzeug aus dem Einsatz), und den neuen Status „übergeben“. Die Migration läuft beim Start automatisch.
- **Transport braucht ein Rettungsmittel:** Wer einen Transport erfasst, muss jetzt das Rettungsmittel angeben.
- **Schnittstelle Personendaten:** Personendaten lassen sich feldweise ändern. Dabei kann der Client den erwarteten bisherigen Wert mitgeben. Einen Konflikt (409) gibt es nur noch, wenn genau dieses Feld inzwischen geändert wurde. Ein Geburtsdatum muss ein gültiger Kalendertag sein und darf nicht in der Zukunft liegen, auch beim Anlegen.
- **Neue Höchstlängen, Überschreitung wird abgelehnt:**
  - **Personen:** Name und Vorname je 200 Zeichen; Herkunft, Fundort, Melder und Zustand/Verdacht je 500; Notiz und Verlaufsnotiz je 2.000.
  - **Einheiten:** Funkrufname und Erreichbarkeit je 200 Zeichen, Bemerkung 2.000.
- **Storno von Bereitstellungsräumen und Unfallhilfsstellen:** Liegt dort noch Material, wird der Storno abgelehnt. Das Material muss vorher gelöst werden.

### Betroffene

- **Rettungsmittel beim Transport:**
  - Die Verbleib-Maske hat ein Feld „Rettungsmittel“.
  - Es schlägt Fahrzeuge aus dem Einsatz vor (Eigentransport), außerdem bisher verwendete Rettungsmittel und Fahrzeuge aus dem Fahrzeugstamm.
  - Die Vorschläge stehen auch ohne Netz und an UHS- und Betreuungsgeräten zur Verfügung.
- **„Übergabe quittieren“:** Bei einem Eigentransport wird die Übergabe im Patientenkopf oder über das Zeilenmenü der Betroffenenliste bestätigt. Das geht auch ohne Netz, die Quittung wird vorgemerkt.
- **Versorgungszustand offen, unterwegs oder abgeschlossen:**
  - Abgeschlossene Patienten werden in der Betroffenenliste, in der Lage und auf der Lagekarte standardmäßig ausgeblendet.
  - Der Schalter „Abgeschlossene zeigen (n)“ blendet sie wieder ein.
  - Der Druck bleibt vollständig.
  - Vermisste Personen gelten immer als offen.
- **Sichtungsboard:** Das Sichtungsraster zeigt jetzt je Sichtungskategorie eine Spalte, die älteste Sichtung oben.
  - Die Karten springen nicht weg, solange Zeiger oder Fokus auf ihnen liegen.
  - Auf schmalen Bildschirmen stehen die Spalten untereinander und lassen sich einklappen.
- **Personendaten feldweise bearbeiten:**
  - Das Sammelformular „Bearbeiten“ entfällt. Jede Angabe wird direkt in der Ansicht einzeln gespeichert.
  - Leere Angaben erscheinen als Knöpfe „+ …“ in der Zeile „Ohne Angabe“.
  - Hat jemand ein Feld zwischenzeitlich geändert, fragt die App nach und zeigt den aktuellen Wert. Zur Wahl stehen „Überschreiben“ und „Verwerfen und neu laden“.
  - Wer eine offene Änderung hat und die Seite verlassen will, wird gefragt.
- **Geburtsdatum als Datum:** Es wird als Datum eingegeben und als TT.MM.JJJJ angezeigt, auch in Liste, Vorschau und Druckblatt.
- **Personendaten und „Zustand / Verdacht“ ohne Netz:** Sie sind ohne Netz mit sichtbarem Grund gesperrt, im Kopf wie in der Liste. Ein angefangener Entwurf bleibt erhalten.
- **Zu lange Freitexte:** Ein Zeichenzähler zeigt die Länge, ein Fehler steht direkt am Feld. Zu lange Texte werden nicht gesendet und nie still gekürzt.
- **Tiere und Schäden:**
  - Prüffehler wie „Ort ist Pflicht“ stehen sichtbar am Feld.
  - Ein Alter außerhalb von 0–120 wird gemeldet statt still korrigiert.
  - Wer ungespeicherte Änderungen hat und die Seite verlassen will, wird gefragt.
  - Speichern und Abbrechen stehen in der festen Speicherleiste.

### Unfallhilfsstellen

- **Gemeinsame Verbleib-Maske:** Der Grundriss nutzt dieselbe Verbleib-Maske wie die Betroffenenliste, einschließlich Betreuungsstelle und „Bestätigt von“.
- **Spalte „Unterwegs“ statt „Auf Transport gebracht“:**
  - Sie zeigt nur Eigentransporte mit offener Übergabe, mit der Dauer seit Abfahrt.
  - Ab 60 Minuten erscheint die Marke „Übergabe offen“.
  - Die Übergabe lässt sich direkt in der Spalte quittieren.
- **Wartebereich und „Noch nicht aufgenommen“:** Jede Person steht zweizeilig. Lange Namen werden umbrochen statt gekürzt.
- **Lagezeile:** Sie zählt „Unterwegs“ statt „Abtransportiert“.

### Kräfte und Mittel

- **Teilmenge an einen Ort verlegen:**
  - Der Dialog „Aufteilen …“ hat ein Feld „Ort“. Die abgeteilte Menge wird in einem Schritt mit einem ETB-Eintrag verlegt.
  - Beim Zuordnen eines aufteilbaren Verbrauchsguts an Einheit, Fahrzeug, UHS oder Bereitstellungsraum fragt die App die Menge ab.
- **Material lösen ohne Fehlgriff:**
  - Nach „Lösen“ bleibt die Zeile als „Gelöst“ stehen, bis Zeiger und Fokus den Baustein verlassen haben. Ein schneller zweiter Tipp trifft so nicht versehentlich den nächsten Posten.
  - Über „Rückgängig“ lässt sich das Lösen zurücknehmen.
- **Meldebild-Suche:** Ein Treffer am Fahrzeug zeigt dessen ganze Beladung. Ein Treffer an einem Beladungsposten zeigt das tragende Fahrzeug mit.
- **Einheiten:** Die Ansicht beachtet die neuen Höchstlängen. Die Bemerkung zeigt einen Zeichenzähler und sperrt das Speichern bei Überlänge.
- **Nachforderungen:** „Rückgängig“ nach „Zusage erfassen“ funktioniert wieder. Der Zeitpunkt der zurückgenommenen Zusage wird nicht mehr angezeigt.

### Lage und Lagemonitor

- **Lage-Dashboard:** Es zeigt „Unterwegs / offen / abgeschlossen“ und weist abgeschlossene Patienten gesondert aus.
- **Lagemonitor:** Abgeschlossene Patienten zählen nicht mehr als Patienten.

### Lagekarte

- **Neue Grundzeichen:** „Zweirad“ und „Kraftrad“. Der Server nimmt diese Zeichen und die neuen Körpermarken jetzt an.

### Bedienung

- **Wechsel auf „Kompakt“:** Der Wechsel der Darstellungsdichte im laufenden Betrieb löst keine Browserwarnung mehr aus.

### Betrieb und Installation

- **Desktop-App unter Linux:** Sie baut nach dem Update der Desktop-Plugins wieder.

## [1.0.0-alpha.143](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.142...v1.0.0-alpha.143) (2026-10-19)

### Wichtige Änderungen

- **Datenbank-Migrationen 0217 bis 0221** werden beim Start automatisch eingespielt:
  - Sichtung, Verbleib und Verlaufsnotiz speichern jetzt eine Erfassungszeit und eine Kennung gegen doppeltes Speichern.
  - An der Person kommen PAT-Nummer und Kontamination hinzu.
  - Neue Tabellen für Transport, Maßnahmen und Verletzungen.
- **Neue Schnittstellen an der Person:**
  - Transport festlegen
  - Maßnahme erfassen und aufheben
  - Verletzung markieren und aufheben
  - Druckansicht einer Person, die einen Eintrag im Zugriffsprotokoll schreibt
- **Bestehende Schnittstellen sind erweitert:** Sichtung, Verbleib und Notiz nehmen optional eine Erfassungszeit und eine Kennung an. Die Personendetails enthalten jetzt Aufenthalt, Transporte, Maßnahmen und Verletzungen.
- **Aufbewahrung:** In die Kategorie „Behandlung“ fallen jetzt auch Transport, Maßnahmen, Verletzungen, PAT-Nummer und eine Kontamination „ja“. Sie halten den Namen der Person, bis die Behandlungsdaten geschwärzt sind. Beim Schwärzen werden die PAT-Nummer, die benötigte Fachrichtung, die Lage am Körperschema und Notizen zu Verletzungen geleert.
- **Neue Gerätefähigkeit „Behandlung“:** Nur Geräte einer Unfallhilfsstelle (UHS) erfassen Behandlungsdaten. Betreuungsstelle und Lagemonitor sehen sie nicht.

### Betroffene

- **Patientenkopf auf der Detailseite:**
  - Er zeigt oben Sichtung mit Zeitpunkt und „vor n min“, Zustand / Verdacht, Aufenthalt bzw. Verbleib, Transport, Maßnahmen, Verletzungen und die letzte Notiz. Auf breiten Bildschirmen steht das in zwei Spalten.
  - Sichten, Verbleib, Notiz, Transport und Maßnahme werden direkt im Kopf erfasst, ohne Dialog.
  - Aufnehmen in die UHS, Verlegen und Austragen stehen ebenfalls im Kopf.
- **Transport:** Priorität (sofort, dringlich, normal), Transportart und benötigte Fachrichtung lassen sich festlegen. Ins Einsatztagebuch kommt nur ein Wechsel der Priorität. Ein nachgetragener älterer Stand nennt dort auch die weiter geltende Priorität.
- **Maßnahmen:** Erfasst werden sie aus einem festen Katalog, optional mit der Uhrzeit der Durchführung. Diese Uhrzeit darf vor der Registrierung der Person liegen, etwa bei einem Tourniquet am Fundort. Eine Maßnahme lässt sich genau einmal aufheben, nach einer Rückfrage.
- **Körperschema für Verletzungen:**
  - Es gibt eigene Figuren für männlich und weiblich sowie eine neutrale Figur, jeweils von vorn und von hinten.
  - Markiert wird mit zwei Tipps: erst die Region, dann die Art. Die Schwere ist optional.
  - Jede Verletzung bekommt eine feste Nummer, als Sternchen in der Figur und in einer Liste daneben. Die Liste zeigt die jüngsten Einträge zuerst, mit Uhrzeit.
  - Die Trefferflächen sind auch im Handschuh-Modus groß genug. Die Figur passt sich der Bildschirmbreite an und lässt sich mit der Tastatur bedienen.
- **PAT-Nummer und Kontamination:** Beide werden direkt in der Kopfzeile bearbeitet. Kontaminierte Personen tragen in den Listen die Marke „kontaminiert“. Die PAT-Nummer lässt sich in der Betroffenenliste suchen.
- **Verlauf:** Er führt jetzt auch Transporte, Maßnahmen und Verletzungen, Aufgehobene mit Zeitpunkt. Einträge, die später eingegangen sind, tragen „nachgetragen“.
- **Sichtung über große Farbflächen:** Die Kategorien stehen als Flächen in den Farben des BBK, statt in einem Auswahlmenü, sowohl bei der Erfassung als auch beim Nachsichten.
- **Betroffenenliste:**
  - Sichten und Verbleib erfassen geht direkt aus der Zeile.
  - Das Zeilenmenü bietet „Sichten“, „Verbleib erfassen“ und „Auf Lagekarte verorten“.
  - Neu ist die sortierbare Spalte „Transport“.
  - Ohne Schreibrecht steht „Nur Ansicht“ über der Liste, und die leere Spalte „Aktionen“ entfällt.
- **Tiere und Schäden** werden auf der Personenseite als eine Liste „Bezüge“ geführt und über „Bezug hinzufügen“ ergänzt.
- **Einheitlicher Begriff:** Das Feld heißt überall „Fundort“, auch im Einsatztagebuch-Eintrag beim Schwärzen. Bisher stand dort teils „Antreffort“.
- **Fehlerbehebungen:**
  - Beim Wechsel auf eine andere Person bleiben keine Notiz und kein offenes Paneel der vorigen Person stehen.
  - Solange gespeichert wird, ist der Wechsel zwischen den Paneelen gesperrt.
  - Ein Zeilenmenü, dessen Einträge alle wegfallen, gibt die Liste wieder frei.

### Unfallhilfsstellen

- **Bereiche:** Die UHS-Seite ist in die Bereiche Belegung, Material, Kräfte, Bewegungen und Dateien gegliedert. Der gewählte Bereich steht in der Adresse.
- **Lage der Stelle in Zahlen:** Am Führungskraftwagen über dem Grundriss und am UHS-Laptop stehen die Personen in der Stelle, freie Plätze, Wartende (mit der längsten Wartezeit) und Abtransportierte.
- **Grundriss:**
  - Jede Personenmarke zeigt die Sichtung.
  - Im Wartebereich steht die Wartezeit, und die Personen sind nach Dringlichkeit sortiert: erst nach Sichtung, dann nach Transportpriorität, dann nach Wartezeit.
  - Die Transportspalte zeigt die Priorität.
- **„Patient zuweisen“:** Die Kandidaten stehen als Liste mit Sichtung, Wartezeit und Zustand, der dringlichste ist vorgewählt. Fällt die gewählte Person weg, kommt eine Meldung statt einer stillen Umverteilung.
- **Material am Ort:** Status setzen und Material erfassen geht direkt an der UHS, an der Einheit, am Fahrzeug und im Bereitstellungsraum. Die Materialzahl im Kopf springt in den Bereich Material.
- **„Fehlmenge melden“** an der UHS öffnet eine vorbelegte Nachforderung.

### Ohne Netz

- **Einträge vormerken:** Sichtung, Verbleib, Notiz, Transport, Maßnahme und Verletzung lassen sich ohne Verbindung vormerken. Am jeweiligen Ort steht dann „Offline vorgemerkt“, auch am Platz und im Wartebereich des Grundrisses. Mit dem Netz wird jeder Eintrag genau einmal gesendet und behält die Erfassungszeit von unterwegs.
- **Abgelehnte Einträge** zeigt der Wiederherstellungsbereich mit Art und Registriernummer an.
- **Weiterhin nur mit Verbindung:** Maßnahmen und Verletzungen aufheben sowie PAT-Nummer und Kontamination ändern. Die Sperre greift auch bei WLAN ohne erreichbaren Server.
- **PAT-Nummer:** Sie wird nicht auf dem Gerät gespeichert. Nach einem Start ohne Netz findet die Suche sie deshalb nicht.
- **Fehlerbehebungen:**
  - Ein nachgereichter Verbleib, der älter ist als eine erneute Aufnahme, trägt die Person nicht mehr aus der UHS aus.
  - Nach dem Abgleich zeigen Liste und Grundriss sofort den neuen Stand.

### Gekoppelte Geräte

- **„Bestätigt von“** gibt es am UHS-Tablet und -Laptop jetzt für alle Einträge. Geprüft wird zum Zeitpunkt der Erfassung: Eine inzwischen entlassene Kraft kann einen vorgemerkten Eintrag aus ihrer Einsatzzeit noch bestätigen.
- **Das UHS-Tablet** zeigt in der Patientenliste die Spalte Zustand und sortiert nach Dringlichkeit vor.
- **Fehlerbehebung:** Die Auswahl „Bestätigt von“ bleibt auch ohne Netz gefüllt.

### Kräfte und Mittel

- **Fehlerbehebung:** Eine Kraft, die am Gerät eine Verletzung, eine Maßnahme oder einen Transport bestätigt hat, lässt sich nicht mehr stornieren.

### Lagekarte

- **Verorten aus Person, Schaden, Betreuungsstelle oder Bereitstellungsraum:**
  - Die passende Ebene wird eingeblendet, auch wenn sie ausgeschaltet ist.
  - Nach dem Tipp erscheint „… verortet“ mit „Zurück zu …“ und „Auf der Karte bleiben“.
  - „Zurück“ im Browser führt danach auf die Liste, nicht noch einmal auf die Karte.

### Druck

- **Druckansicht einer Person:** Personendaten, Sichtung, Zustand, Transport, PAT-Nummer, Kontamination, Maßnahmen und das Körperschema in Schwarz-Weiß. Sie ist auch ohne Schreibrecht erreichbar, aber nicht an Geräten.
- **Zugriffsprotokoll:** Es unterscheidet „Blatt gedruckt“ (eine Person) von „Liste gedruckt“.

### Sprungpalette

- **Suche nach PAT-Nummer:** Eine reine Zifferneingabe findet Personen jetzt auch über die PAT-Nummer.

### Lagemonitor

- **Datenstand:** Ab einer Stunde heißt es „vor 3 h 4 min“ statt „vor 184 min“.

## [1.0.0-alpha.142](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.141...v1.0.0-alpha.142) (2026-10-18)

### Einsatztagebuch

- **Neuer Knopf „Nach oben“:** Wer im Einsatztagebuch weit zurückgescrollt hat, sieht rechts über der Erfassung einen Knopf „Nach oben“. Er erscheint, sobald mehr als eine Bildschirmhöhe über der aktuellen Lesestelle liegt. Ein Klick springt ohne Animation an den Anfang zurück, wo Filterleiste und „Ältere laden“ stehen. Ist zugleich der Sammelhinweis eingeblendet, steht der Knopf darüber und verdeckt ihn nicht.
- **Erfassungszeile zeigt den Eintragstyp deutlicher:** Der ganze Rahmen der Erfassungszeile hat jetzt die Farbe des gewählten Eintragstyps, bei einer Anordnung zum Beispiel Orange. Auch die Fokusmarkierung übernimmt diese Farbe. So sieht man schon vor dem Absenden, welcher Typ eingestellt ist.
- **Anwenderhandbuch:** Das Kapitel „Einsatztagebuch“ beschreibt beide Neuerungen. Die Bilder zur Erfassungsleiste, zur Berichtigung und zur Zeitachse wurden neu erstellt.

## [1.0.0-alpha.141](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.140...v1.0.0-alpha.141) (2026-10-18)

### Bedienung auf Mobilgeräten

- **Kein ungewolltes Zoomen mehr beim Tippen:** Auf iPhone und iPad vergrößerte sich die Ansicht bisher jedes Mal, wenn man in ein Eingabefeld tippte. Das ist behoben. Die App verhält sich jetzt wie eine native App und zoomt gar nicht mehr, auch nicht per Doppeltipp oder beim Drehen des Geräts. Wie groß die Schrift ist, bestimmt weiterhin die eingestellte Darstellungsdichte.
- Die Lagekarte und die Ziehgriffe reagieren weiter wie gewohnt auf Wischen und Zoomen.

## [1.0.0-alpha.140](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.139...v1.0.0-alpha.140) (2026-10-18)

### Einsatztagebuch

**Neue Reihenfolge wie im Funkprotokoll**
- Die Zeitachse steht jetzt chronologisch: der älteste Eintrag oben, der neueste unten direkt über der Erfassung. Die Seite öffnet am Ende und rückt bei neuen Einträgen automatisch mit.
- Wer nach oben scrollt, hält die Zeitachse an, wie beim Schreiben in der Erfassung. Neue Einträge werden dann gesammelt und unten mit einem Hinweis angezeigt. Beim Nachladen bleibt die Lesestelle erhalten.
- „Ältere laden“ steht oben, „Neuere laden“ unten.
- Die Lesemarke ist eine Trennlinie unter dem zuletzt gelesenen Eintrag. Ist dieser Eintrag nicht zu sehen, erscheint ein Hinweis mit „Zur Marke springen“.
- Der Druck behält seine bisherige Reihenfolge.

**Eine Filterleiste über der Zeitachse**
- Ab mittlerer Bildschirmbreite stehen alle Filter in einer Leiste über der Zeitachse: Eintragstyp, Umschalter „System“, Zeitraum, Einheit und Volltextsuche. Im Seitenkopf gibt es keine Filter mehr.
- Für den Zeitraum gibt es eine Schnellwahl: letzte Stunde, letzte 4 Stunden, seit der letzten Lagebesprechung, heute oder ein eigener Zeitraum. Jede Wahl wird mit festen, minutengenauen Grenzen in die Adresse geschrieben. Ein geteilter Link zeigt deshalb genau denselben Ausschnitt. Die Beschriftungen richten sich nach der Serveruhr, nicht nach der Uhr des Geräts.

**Filterhinweis**
- Solange ein Filter aktiv ist, steht über der Erfassung „Gefiltert · n von m Einträgen sichtbar“. Der Hinweis nennt die gesetzten Filter und bietet „Filter zurücksetzen“ an.
- Der Hinweis meldet auch, wenn der eigene neue Eintrag außerhalb des Filters liegt und deshalb nicht angezeigt wird. Ebenso meldet er Nachträge, die zeitlich vor der Lagebesprechung liegen.
- Auf dem Handy bricht der Hinweis um, statt über den Rand zu laufen.

**Berichtigte Einträge**
- Ein berichtigter Eintrag trägt die Marke „berichtigt“. Ein Klick darauf springt zur jüngsten Berichtigung, auch wenn diese noch nicht geladen ist oder durch einen Filter ausgeblendet wird.
- „Berichtigen“ steht an jedem gesendeten Eintrag. Beim Berichtigen wird die bisherige Folge von Berichtigungen angezeigt.

**Ruhigere Systemeinträge**
- Systemeinträge sind optisch zurückgenommen, die Angabe „System → System“ entfällt.
- Drei oder mehr aufeinanderfolgende einfache Systemeinträge innerhalb einer Stunde werden zu einer aufklappbaren Zeile zusammengefasst. Das gilt nicht beim Filter auf Systemeinträge, bei der Volltextsuche und im Druck.

**Erfassung**
- Vor dem Eingabefeld steht der gewählte Eintragstyp als Wort in seiner Typfarbe. Die Eingabezeile ist am Rand in derselben Farbe markiert.
- „Werte behalten“ übernimmt jetzt auch den Eintragstyp.
- Neue Kurzeingabe für Nachträge: `/zeit 1420 …` setzt eine feste Ereigniszeit, `/zeit -10 …` eine Zeit vor 10 Minuten. Die Angabe greift, sobald ein Leerzeichen dahinter getippt wird oder der ganze Text eingefügt wird. Eine Zeit in der Zukunft wird schon vor dem Absenden abgewiesen, auch ohne Netz. Reicht ein Nachtrag über Mitternacht zurück, wird der Tag mitgenannt.
- Die Mehrzahl von „Lage“ heißt jetzt durchgängig „Lagefeststellungen“.

### Kommunikation

- Das Informationstelefon nutzt dieselbe Reihenfolge wie das Einsatztagebuch: neueste Einträge unten, die Seite öffnet am Ende und rückt bei neuen Einträgen mit.

### Dokumentation

- Die Bilder zum Einsatztagebuch und zum Informationstelefon in der Anwenderdokumentation zeigen jetzt die neue Reihenfolge, die Filterleiste und den Eintragstyp in der Erfassung.

## [1.0.0-alpha.139](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.138...v1.0.0-alpha.139) (2026-10-17)

### Wichtige Änderungen

- **Zeiten werden jetzt getippt statt gerollt.** Jedes Zeitfeld in der Anwendung ist jetzt ein Textfeld. Die bisherigen Auswahlfenster mit Scrollspalten für Datum und Uhrzeit gibt es nicht mehr. Der Kalender ist nur noch ein zusätzlicher Weg zur Eingabe. Die Daten selbst und die Schnittstellen bleiben unverändert.

### Zeiteingabe (alle Bereiche)

- **Taktische Schreibweisen:** Eine Zeit lässt sich kurz eintippen, zum Beispiel `1430`, `101430`, `101430okt26` oder `10.10.26 1430`. Möglich sind auch relative Angaben wie `-5` oder `+2h` und `j` für jetzt.
- **Richtung je nach Feld:** Bei Ereigniszeiten wird eine mehrdeutige Angabe in der Vergangenheit gesucht, bei Fristen in der Zukunft.
- **Anzeige als Datum-Zeit-Gruppe nach FwDV/DV 810:** Das Feld zeigt Zeiten einheitlich in der Form `161430okt26`.
- **Klare Rückmeldung:** Am Feld steht, wie die Eingabe verstanden wurde oder warum sie nicht lesbar ist. Eine unlesbare Eingabe wird nie übernommen und auch nicht stillschweigend korrigiert.
- **Tastatur:** Enter übernimmt die Eingabe. Beim Verlassen des Feldes wird übernommen, was lesbar ist. Escape verwirft die Eingabe und setzt nur das Feld zurück. Strg/⌘+S speichert auch Text, der gerade erst getippt wurde.
- **Kalender als Nebenweg:** Der Kalender hat ein Uhrzeitfeld statt Scrollspalten und beginnt die Woche am Montag. Nach dem Schließen springt der Fokus zurück ins Feld. Wo Zukunftszeiten nicht erlaubt sind, lassen sich zukünftige Tage weder wählen noch durchblättern. Auf schmalen Bildschirmen und im Handschuhmodus öffnet sich der Kalender als Blatt in Bildschirmbreite, auf Touchgeräten ohne automatischen Fokus. Der Knopf nennt sein Feld, zum Beispiel „Kalender und Uhrzeit zu Beginn“.
- **Schnellwahl:** Für Ereigniszeiten gibt es die Knöpfe „jetzt“, „−5 min“ und „−15 min“, für Fristen die gewohnten Terminvorschläge.
- **Zeiträume:** Ein Zeitraum besteht aus zwei Feldern. Ein Ende ohne Tag gilt für den Tag des Beginns, und Enter im Beginn springt ins Ende. Bei der Verpflegung müssen jetzt beide Enden ausgefüllt sein.

### Einsatztagebuch

- Der Zeit-Chip bei der Erfassung arbeitet mit der neuen Eingabe und hat eine Schnellwahl. Er holt sich nach dem Verlassen nicht mehr ungewollt den Fokus zurück.
- Die Zeitfilter haben jetzt eindeutige Namen.

### Einsatzdaten und Inline-Angaben

- Bei direkt bearbeitbaren Angaben übernimmt Enter den neuen Wert und speichert ihn mit demselben Tastendruck.

### Hilfe

- Das neue Kapitel „Eine Zeit eintragen“ in der Anwenderdokumentation beschreibt alle Schreibweisen. Als Quelle nennt es die FwDV/DV 810.

## [1.0.0-alpha.138](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.137...v1.0.0-alpha.138) (2026-10-17)

### Wichtige Änderungen

- **Datenbank-Migration:** Das Update legt eine neue Tabelle für Besatzungswechsel an. Die Migration läuft beim ersten Start der neuen Version automatisch. Vorher bitte wie gewohnt eine Sicherung anlegen.
- **Schnittstelle zum Vollzug einer Ablösung erweitert:** Ein Vollzug gibt jetzt die Art an, also ganze Einheit oder Besatzungswechsel, und beim Besatzungswechsel die neue Besatzung (höchstens 50 Personen). Für einen Besatzungswechsel braucht es die Freigabe des Moduls Einheiten. Fehlt sie, lehnt der Server den Vorgang ab.

### Kräfte und Mittel – Ablösung

- **Neu: Besatzungswechsel.** Eine Ablösung kann jetzt auch nur die Mannschaft tauschen. Einheit, Fahrzeug und Abschnitt bleiben bestehen, und die Folgeschicht gehört zur selben Einheit.
- **Art im Vollzug-Dialog wählen:** „Ganze Einheit“ oder „Besatzungswechsel“. Beim Besatzungswechsel zeigt der Dialog die bisherige Besatzung, also die Einheit und ihre Untereinheiten. Die neue Besatzung wählt man aus dem Personal des Einsatzes.
  - Wer schon zur Besatzung gehört, steht nicht in der Auswahl.
  - Wer eine andere Einheit führt, erscheint gesperrt mit Begründung.
  - Ohne Freigabe der Module Einheiten und Personal ist der Besatzungswechsel gesperrt, ebenfalls mit Begründung.
- **Was beim Vollzug passiert:** Die bisherige Besatzung verlässt Einheit, Fahrzeug und Führungsfunktion. Die neue Besatzung kommt in die Einheit. Auf der Zeitachse stehen dazu nur Einträge zu den Personen, die Einheit selbst bekommt keinen Eintrag. Grenzwerte und Ruhezeiten werden dabei nicht berechnet.
- **Anzeige:** Die Karte der abgelösten Schicht zeigt „Besatzungswechsel · neu: …“. Der Hinweis nach dem Vollzug nennt die neue Besatzung. Die Ansichten Einheiten und Personal aktualisieren sich nach Vollzug und Rücknahme sofort.
- **Rücknahme:** Wird ein Besatzungswechsel zurückgenommen, entfallen die zugehörigen Einträge auf der Zeitachse. Jede Person kehrt an ihren alten Platz zurück, solange sie seit dem Vollzug nicht anderweitig umgesetzt wurde. Diese Einträge lassen sich nur über die Rücknahme entfernen, nicht einzeln.
- **Rücknahme bei eigener Folgeschicht:** Eine bereits angelegte eigene Folgeschicht verhindert die Rücknahme nicht mehr.
- **Datenschutz:** Personenbezüge aus Besatzungswechseln werden beim Schwärzen berücksichtigt.

### Dokumentation

- Das Kapitel „Ablösung“ der Anwenderdokumentation hat einen neuen Ablauf „Die Besatzung wechseln“ und erklärt den Hintergrund des Besatzungswechsels. Die Abschnitte zu Zeitachse und Einsatztagebuch sind angepasst.
- Der Ablauf „Eine Ablösung vollziehen“ beschreibt das neue Feld „Art“. Die Bildschirmfotos sind aktualisiert.

## [1.0.0-alpha.137](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.136...v1.0.0-alpha.137) (2026-10-17)

### Kräfte und Mittel

- **Stand der ablösenden Einheit auf der Schichtkarte:** Die Karte einer laufenden Schicht zeigt jetzt, wie weit die geplante Ablösung ist, zum Beispiel „Ablösung: 2. Rettungsstaffel · alarmiert 1340 · eingetroffen 1412 (BR Sportplatz)“. Diese Zeile ersetzt den bisherigen Hinweis „Ablösung geplant durch …“, sobald für die ablösende Einheit ein Ereignis in der Kräfte-Zeitachse erfasst ist. Die Zeile bleibt einzeilig, der volle Text erscheint beim Darüberfahren. Den Bereitstellungsraum sieht nur, wer die Bereitstellungsräume einsehen darf.
- **Planungswarnungen direkt an der Karte:** Die Warnungen, die beim Planen einer Ablösung erscheinen, stehen jetzt auch dezent auf der Schichtkarte. Ein Beispiel ist „… steht selbst im Einsatz seit 1340“. Der Wortlaut ist derselbe wie beim Planen, die Uhrzeit steht wie alle Zeiten der Karte in fester Ziffernbreite.
- **Sprung zur Schicht:** Benachrichtigungen zur Ablösung führen jetzt direkt zur betroffenen Schicht statt nur zur Ablösungsübersicht. Das gilt für Vorwarnung, Fälligkeit, Planungshinweise und Hinweise zur ablösenden Einheit. Die Ansicht wechselt dabei zur passenden Liste (laufend, abgelöst oder beendet), rollt die Schichtkarte ins Bild und hebt sie einige Sekunden hervor. Auch ein Link auf eine bestimmte Schicht funktioniert so. Eine unbekannte Schicht ändert die Ansicht nicht.

### Dokumentation

- Das Handbuchkapitel zur Ablösung beschreibt jetzt den Stand der ablösenden Einheit, die Warnungen an der Karte und den Sprung zur Schicht, mit neuen Bildern.

## [1.0.0-alpha.136](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.135...v1.0.0-alpha.136) (2026-10-17)

### Wichtige Änderungen

- **Zwei neue Datenbank-Migrationen:** Die Benachrichtigungstabelle wird für zwei neue Hinweisarten neu aufgebaut. Außerdem werden die Ablöser einer Schicht jetzt als Liste gespeichert. Bestehende Einzelplanungen werden beim Update automatisch in diese Liste übernommen.
- **Schnittstelle der Ablösung erweitert:** Bei Planung und Vollzug lassen sich jetzt mehrere ablösende Einheiten angeben. Die bisherige Angabe einer einzelnen ablösenden Einheit gibt es weiter, sie zeigt immer den ersten Eintrag der Liste. Schichten haben den neuen Status „beendet“ mit Zeitpunkt, Person und Grund. Die Schichtliste lässt sich nach diesem Status filtern.
- **Auflösen einer Einheit löscht ihre laufende Schicht nicht mehr.** Die Schicht wird stattdessen mit dem Grund „Auflösung“ beendet und bleibt nachvollziehbar.

### Kräfte und Mittel – Ablösung

**Schicht folgt der Kräfte-Zeitachse**
- Trifft eine Einheit ein, beginnt ihre Schicht automatisch. Voraussetzung: Für den Abschnitt oder den Einsatz ist eine Vorgabe festgelegt. Ohne Vorgabe beginnt keine Schicht. Das gilt auch für Nachträge und für das Eintreffen im Bereitstellungsraum. Im Einsatztagebuch steht dann „mit dem Eintreffen begonnen“.
- Wird eine Einheit entlassen, endet ihre laufende Schicht als „beendet“. Ihre Fristen schließen, eine entlassene Einheit wird also nicht mehr als „überfällig“ gemeldet. Wird die Entlassung gestrichen, läuft die Schicht wieder.
- Untereinheiten ohne eigene Schicht erben die Schicht ihres Verbands. Die Karte zeigt sie unter „gilt auch für: …“. Eine von Hand begonnene Schicht hat Vorrang.
- Behoben: Bisher bekam eine geplante ablösende Einheit beim Eintreffen eine eigene Schicht, und der Vollzug scheiterte danach. Jetzt beginnt ihre Schicht erst mit dem Vollzug.

**Neue Ansichten auf der Seite Ablösung**
- Neues Segment **„Ohne Schicht“**: Es listet die Einheiten im Einsatz, die weder eine eigene noch eine geerbte Schicht haben, jeweils mit dem Knopf „Schicht beginnen“. Geplante Ablöser erscheinen mit der Einheit, die sie ablösen sollen. Ohne Freigabe des Moduls Einheiten ist das Segment gesperrt und nennt den Grund. Scheitert das Laden, erscheint jetzt eine Fehlermeldung, statt dass die Ansicht endlos lädt.
- „Abgelöst“ heißt jetzt **„Vergangen“** und lässt sich nach „Abgelöst“ und „Beendet“ filtern. Beendete Schichten zeigen ihr Ende und den Grund („entlassen“ oder „aufgelöst“).
- Auf schmalen Geräten im Handschuh-Betrieb stehen die Zahlen im Kopf statt in den Segmenten. So bleiben Leiste und Hinweisbanner vollständig lesbar.

**Vollzug mit mehreren Ablösern**
- Planung und Vollzug nehmen bis zu acht ablösende Einheiten. Der Vollzug ist mit der Planung vorbelegt.
- Löst ein Verband ab, bekommt nur der Verband eine Folgeschicht. Seine Untereinheiten erben sie, und das Ablösungs-Ereignis wird auch bei ihnen und ihren Personen eingetragen.
- Hat ein Ablöser schon eine eigene laufende Schicht ohne Vorgänger, übernimmt der Vollzug diese Schicht, statt abzulehnen. In der Auswahl ist sie mit „· Schicht läuft“ gekennzeichnet. Wird der Vollzug zurückgenommen, wird die übernommene Schicht nur wieder gelöst, nicht gelöscht.
- Neu: **„Abschnitt übergeben“**. Die ablösenden Einheiten übernehmen den Abschnitt der abgelösten Einheit. Die Option ist vorbelegt, wenn die abgelöste Einheit einem Abschnitt zugeordnet ist, und erfordert die Freigabe des Moduls Einheiten. Bei einer Rücknahme wird der vorherige Stand wiederhergestellt.
- Karte und Bestätigungsmeldung nennen alle Ablöser und den übergebenen Abschnitt.

**Hinweise und Planungswarnungen**
- Neuer **Planungshinweis**: Ist eine Schicht noch ohne ablösende Einheit, erscheint ein Hinweis. Er kommt um den Planungsvorlauf des Schichtmodells vor der Fälligkeit, ohne Modell 2 Stunden vorher. Der Hinweis schließt beim Planen oder beim Vollzug. Er steht in den Erinnerungen mit Sprung zur Ablösung.
- Hinweise zur geplanten ablösenden Einheit kommen bei Alarmierung, Eintreffen, Eintreffen im Bereitstellungsraum und Abruf.
- Wird die geplante Einheit aufgelöst oder entlassen, wird die Planung aufgehoben. Dazu gibt es einen Eintrag im Einsatztagebuch und einen Hinweis.
- Beim Speichern einer Planung warnt die Anwendung, wenn die Einheit schon für eine andere Schicht geplant ist oder selbst im Einsatz steht. Gespeichert wird die Planung trotzdem.
- Beide neuen Hinweisarten lassen sich in den Einstellungen einzeln abschalten.

**Schichtmodell des Einsatzes**
- Die Karte zeigt „(Vorgabe Einsatz)“ als Quelle. Ein Bereich „Vorgabe des Einsatzes“ führt direkt in die Einsatz-Einstellungen.
- „Schicht beginnen“ und „Rhythmus ändern“ übernehmen die Einsatzvorgabe als letzte Stufe der Rangfolge. Das Feld darf leer bleiben.
- Der Rhythmus wird als Dauer eingegeben und angezeigt („8 h“, „7:30“, „7,5“, „90 min“) statt als Stundenzahl („8.0“).
- Vorwarnzeiten gelten jetzt je Schicht nach ihrem Schichtmodell, nicht mehr pauschal 30 Minuten. Das gilt auch für Einstufung, Modulzähler und Uhr.
- Behoben: Ändert sich nur die Vorwarnzeit, wird „fällig“ nicht ein zweites Mal gemeldet. Wird eine Vorgabe entfernt, verschiebt sich die Fälligkeit nicht mehr um einige Sekunden. Eine Rücknahme setzt die Fristen nach der aktuellen Vorgabe. Eine ungültige Zeitzone des Einsatzes verdrängt nicht mehr die Zeitzone der Organisation.
- Die Rhythmuszeile bleibt auch auf schmalen Geräten einzeilig, der Wert wird nie abgeschnitten.

### Einsatz-Einstellungen

- Neuer Reiter **„Ablösung“**: Hier lässt sich ein Schichtmodell der Organisation übernehmen oder mit eigenen Werten festlegen. Die Vorgabe lässt sich auch wieder entfernen, mit Rückgängig. Die Rechte entsprechen denen der Abschnittsvorgabe. Kann die Anwendung die Modulfreigaben nicht laden, zeigt sie einen Ladefehler mit „Wiederholen“ statt „nicht freigegeben“.

### Verwaltung

- Neuer Stammdaten-Reiter **„Schichtmodelle“**: Modelle lassen sich anlegen, bearbeiten und löschen. Einsätze behalten dabei ihre eigene Kopie. Ein Modell lässt sich als Vorgabe der Organisation setzen oder als Vorgabe aufheben. Als Typ gibt es Rhythmus oder feste Wechselzeiten (z. B. „0600/1800“), dazu Vorwarnung und Planungsvorlauf. Nur Administratoren dürfen Schichtmodelle ändern.
- „Neuen Einsatz anlegen“ nennt das Vorgabe-Schichtmodell der Organisation, sofern eines gesetzt ist.

### Dokumentation

- Das Anwenderkapitel „Ablösung“ ist überarbeitet und hat neue Bilder: Beginn mit dem Eintreffen, Ende mit der Entlassung, „Ohne Schicht“, Vollzug mit mehreren Ablösern und Abschnittsübergabe, Hinweise. Die Kapitel zu Stammdaten, Einsatz-Einstellungen und Erinnerungen beschreiben jetzt auch die Schichtmodelle und den Planungsvorlauf.

## [1.0.0-alpha.135](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.134...v1.0.0-alpha.135) (2026-10-17)

### Wichtige Änderungen

- **Datenbank-Migration für Gerätekopplungen:** Beim Update wird die Tabelle der Gerätekopplungen neu aufgebaut, damit ein Gerät auch an eine Verpflegungsstelle gebunden werden kann. Bestehende Kopplungen, ihre Codes, Ereignisse und angemeldeten Gerätesitzungen bleiben erhalten. Alle bestehenden Kopplungen gelten danach als „ohne Stelle“.
- **Stornieren von Verpflegungsstellen eingeschränkt:** Eine geplante Verpflegungsstelle mit einem gekoppelten Gerät (wartend oder aktiv) lässt sich nicht mehr stornieren. Der Server lehnt das mit „Gerät gekoppelt“ ab.

### Kräfte und Mittel – Bereitstellungsräume

- **Kräfte abrufen:** Für jede bereitgestellte Kraft ist „Abrufen“ jetzt die wichtigste Aktion. Im Dialog wählt die Führung einen Ziel-Abschnitt und einen Auftrag. Der Ziel-Abschnitt ist mit dem Abschnitt des Raums vorbelegt und gilt nur bei einer Einheit. „Abrufen und austragen“ (für Lagen ohne Einweiser) und „Austragen“ stehen im Aktionsmenü der Zeile. Das rote „entfernen“ gibt es nicht mehr.
- **Abgerufene Kräfte oben im Raum:** Abgerufene Kräfte stehen gesondert unter „Abgerufen“ mit Uhrzeit, Ziel und Auftrag, zum Beispiel „abgerufen 1432 → EA Deich · Auftrag Nr. 7“. Dort gibt es „Ausrücken buchen“ und „Abruf zurücknehmen“. Wird ein Abruf zurückgenommen, erscheinen auch die mitgenommenen Untereinheiten sofort wieder bei den bereitgestellten Kräften.
- **Verlauf:** Wurde eine Untereinheit mit ihrer Einheit abgerufen, nennt der Verlauf das, zum Beispiel „Abruf mit 1. Zug nach EA Deich“.
- **Am BR-Tablet:** Das Tablet sieht Abrufe sofort und kann für abgerufene Kräfte „Ausrücken buchen“. Abrufen und einen Abruf zurücknehmen kann nur die Führung, nicht das Gerät. Ausgetragen wird am Tablet über das Aktionsmenü.
- **Eintreffen ohne Netz:** Am Bereitstellungsraum lässt sich das Eintreffen von bekannten und unangemeldeten Kräften auch ohne Netz buchen. Die Buchung wird mit ihrer Erfassungszeit vorgemerkt und erscheint am Raum unter „Vorgemerkt“. Sie fließt nicht in die Kennzahlen ein. Sobald wieder Netz da ist, wird sie nachgesendet. Bricht die Verbindung mitten in der Antwort ab, entsteht trotzdem keine doppelte Einheit und keine doppelte Meldung. Abgelehnte Buchungen landen im Wiederherstellungsbereich mit Kraft und Raum.
- **Keine Doppelbuchungen ohne Netz:** Eine schon vorgemerkte Kraft wird nicht noch einmal zur Buchung angeboten. Bei einer vorgemerkten unangemeldeten Kraft mit gleichem Namen meldet der Dialog „Schon vorgemerkt“.
- Die Vorbelegung des Ziel-Abschnitts klappt jetzt auch, wenn die Modulfreigaben erst nach dem Öffnen des Dialogs geladen werden.
- Bei 390 px Breite stehen die Knöpfe einer abgerufenen Kraft unter der Angabe statt daneben. Das Ziel bleibt lesbar.

### Betreuung und Verpflegung

- **Verpflegungsgerät an einer Verpflegungsstelle:** Ein Verpflegungsgerät kann wahlweise an eine geplante oder aktive Verpflegungsstelle gekoppelt werden. Vorgabe bleibt „ohne Stelle (einsatzweit)“.
  - Ein gebundenes Gerät sieht die Zeitfenster seiner Stelle und die einsatzweiten.
  - Es zeigt keine Stellenwahl, und jede Ausgabe wird an der eigenen Stelle gebucht.
  - Der Gerätekopf zeigt den Namen der Stelle. Wird sie umbenannt, ändert sich der Name sofort, ohne dass sich das Gerät neu anmelden muss.
- **„Anderswo verpflegt“:** Hat eine Einheit an einer anderen Stelle oder ohne Stelle Portionen bekommen, steht sie unter „Verpflegt“ als „anderswo verpflegt · n EP“ statt als „noch nicht verpflegt“.
- **Stornieren gesperrt:** Für eine Stelle mit gekoppeltem Gerät ist „Stornieren“ gesperrt, mit dem Grund „Gerät gekoppelt“.
- **Tag aus Vorlage anlegen:** Neu auf der Verpflegungsseite. Man wählt einen Tag, und für jede aktive Mahlzeit des Verpflegungsplans entsteht ein Zeitfenster mit vorgeschlagenem Bedarf. Der Vorschlag zeigt seine Herkunft und lässt sich überschreiben.
  - Die Uhrzeiten stimmen auch an den Tagen der Zeitumstellung.
  - Schon am Tag vorhandene Zeitfenster mit gleichem Namen stehen als „schon angelegt“ da und werden übersprungen.
  - Ändert sich während der Eingabe etwas, bleibt die Vorschau stehen. Die Quittung nennt, was übersprungen wurde.
  - Ohne Schreibrecht ist die Seite mit Begründung gesperrt. Am Verpflegungsgerät gibt es sie nicht.

### Verwaltung

- **Stammdaten „Verpflegungsplan“:** Neuer Tab unter Verwaltung › Stammdaten. Hier pflegt der Admin die Mahlzeiten der Organisation mit Bezeichnung, Beginn, Ende und Art.
  - Uhrzeiten lassen sich in Kurzform eingeben, etwa „0630“.
  - Mahlzeiten über Mitternacht stehen mit „+1 Tag“ in der Tabelle.
  - Mahlzeiten werden nicht gelöscht, sondern deaktiviert oder aktiviert.
  - Ungültige Eingaben werden schon am Feld gemeldet.
- **Gerät koppeln:** Beim Koppeln eines Verpflegungsgeräts gibt es das neue Feld „Verpflegungsstelle“.

### Betrieb und Installation

- Drei bekannte Sicherheitslücken in einer Komponente des Desktop-Updaters wurden bewertet. Der Updater entpackt nur unter Windows und erst, nachdem er die Signatur gegen den eingebauten Schlüssel geprüft hat. Ein manipuliertes Update-Paket bräuchte also den privaten Release-Schlüssel. Eine korrigierte Version der Komponente gibt es noch nicht.

### Dokumentation

- Neue und überarbeitete Kapitel in der Anwenderdokumentation zu folgenden Themen, mit neuen Bildern:
  - Abrufen, Ausrücken und Austragen am Bereitstellungsraum
  - Eintreffen ohne Netz
  - Verpflegungsgerät an einer Verpflegungsstelle
  - Tag aus Vorlage
  - Verpflegungsplan

## [1.0.0-alpha.134](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.133...v1.0.0-alpha.134) (2026-10-16)

### Wichtige Änderungen

- **Datenbankmigration bei der Ablösung:** Beim Update wird die Tabelle für Ablösungen neu aufgebaut. Sie bekommt Felder für einen beendeten Status samt Zeitpunkt, beendender Person und Grund, für die Art der Ablösung (Einheit oder Besatzung) und für die Übergabe eines Abschnitts. Neu sind außerdem Tabellen für Schichtmodelle, für das Schichtmodell eines Einsatzes und für eine Liste mehrerer Ablöser. Vor dem Update eine Sicherung anlegen.
- **Neue Schnittstelle für Schichtmodelle:** Schichtmodelle sind Stammdaten der Organisation. Alle in der Organisation können sie lesen, nur Admins dürfen sie anlegen oder ändern. Jeder Einsatz kann eine eigene Schichtmodell-Vorgabe lesen und setzen. Die Antworten zu Ablösungen enthalten jetzt die Vorwarnzeit in Minuten und als Herkunft des Rhythmus den neuen Wert „Einsatz“.

### Lagekarte

- **Bereitstellungsräume als eigene Ebene:** Räume mit Standort erscheinen mit dem taktischen Zeichen „Bereitstellungsraum“. Die Beschriftung nennt Name, Stärke im Raum und Zahl der Fahrzeuge, z. B. „BR Sportplatz · 0/2/9//11 · 3 Fz“. Ein geplanter Raum hat einen gestrichelten Ring und den Zusatz „geplant“. Aufgelöste und stornierte Räume werden nicht angezeigt.
- Räume ohne Standort stehen unter „Nicht verortet“ und lassen sich dort platzieren, so wie Betreuungsstellen.
- Änderungen erscheinen sofort auf allen offenen Karten. Auch der gesicherte Stand der Karte zeigt die Bereitstellungsräume. Ein Klick auf einen Raum führt zu seiner Detailseite.
- Ist das Modul „Bereitstellungsräume“ nicht freigegeben, fehlt die Ebene oder sie ist mit Begründung gesperrt.
- Einen Raum zu verorten erzeugt keinen Eintrag im Einsatztagebuch.

### Kräfte und Mittel

- **Bereitstellungsräume:** Auf der Detailseite eines Raums gibt es den Knopf „Auf Karte verorten“. Hat der Raum schon einen Standort, heißt er „Auf Karte versetzen“. Der Knopf öffnet die Lagekarte direkt im Platziermodus. Er erscheint nur für Personen, die den Raum bearbeiten dürfen. Ist die Lagekarte nicht freigegeben, ist er mit Begründung gesperrt.
- **Ablösung nach Schichtmodell:** Der Schichtrhythmus richtet sich zuerst nach dem eigenen Wert der Einheit, dann nach der Vorgabe des Abschnitts und zuletzt nach der Vorgabe des Einsatzes. Ein Schichtmodell gibt entweder einen festen Rhythmus vor oder feste Wechselzeiten (z. B. 06:00 und 18:00). Bei Wechselzeiten wird die Ablösung zum ersten Wechsel nach Schichtbeginn plus Mindestdauer fällig. Dabei zählt die Zeitzone des Einsatzes, ersatzweise die der Organisation, und die Zeitumstellung wird berücksichtigt.
- Die Vorwarnzeit kommt jetzt aus dem Schichtmodell und ist nicht mehr fest auf 30 Minuten gesetzt. Ändert sich die Vorgabe des Einsatzes, werden laufende Schichten nach dieser Vorgabe und alle Vorwarnfristen angepasst.
- Folgt eine Schicht der Vorgabe des Einsatzes, steht auf der Karte „Vorgabe“ statt „eigen“. In diesem Fall trägt der Rhythmus-Dialog keinen Wert vor. So wird beim Speichern ohne Änderung kein eigener Rhythmus angelegt.
- Eine Einheit, die als Ablöser eingeplant ist, wird bei Bedarf aufgelöst, aber nicht gelöscht.

### Betreuung und Verpflegung

- **Empfänger bei der Ausgabe:** In der Ausgabeansicht lässt sich neben der Stelle ein Empfänger wählen. Möglich sind „ohne Empfänger“ (Standard), eine Einheit mit Funkrufname und Stärke oder ein Abschnitt als Zuführung.
- Ist eine Einheit gewählt, zählt die Taste „+n“ ihre Ist-Stärke einschließlich aller untergeordneten Einheiten. Mit „−1“ und „Menge …“ lässt sich der Wert ändern.
- Ein Wechsel von Empfänger oder Stelle bucht die bisher gesammelten Ausgaben auf den bisherigen Empfänger.
- Die Wahl wird nirgends gespeichert. Der Stab und das gekoppelte Verpflegungsgerät zeigen dieselbe Ansicht.
- **„Noch nicht verpflegt“ und „Verpflegt“:** Für jedes Zeitfenster gibt es zwei Listen:
  - Die noch nicht verpflegten Einheiten stehen in der Reihenfolge des Kräftebaums, jeweils mit Funkrufname, Stärke und Abschnitt. Einheiten ohne Eintreffen stehen getrennt.
  - Die verpflegten Einheiten stehen mit Menge und Uhrzeit, dazu die Zuführungen.

  Eine Einheit gilt als verpflegt, wenn die Ausgabe an sie selbst oder an eine übergeordnete Einheit ging. Zurückgenommene Ausgaben zählen nicht, und eine Zuführung an einen Abschnitt verpflegt keine Einheit. Vorgemerkte Ausgaben stehen als „ausstehend“ bei ihrer Einheit. Mit „Wählen“ an einer Zeile wird die Einheit direkt zum Empfänger.
- **„Ausgabe nachtragen“** hat ein Feld „Empfänger“. Neben Einheiten und Abschnitten lassen sich dort auch aufgelöste Einheiten wählen, für Nachträge aus der Zeit vor ihrer Auflösung. Die Menge wird mit der Stärke der Einheit vorbelegt. Eine selbst eingetippte Zahl bleibt dabei stehen. „Ort“ bzw. „Zuführungsziel“ steht jetzt unter „Weitere Angaben“.
- Die Zeitfensterkarte und „Letzte Buchungen“ nennen bei jeder Ausgabe den Empfänger, z. B. „an 2. Gruppe“ oder „Zuführung Deich“. Der Bereich „Einheiten“ zeigt in der Überschrift, wie viele Einheiten noch nicht verpflegt, ohne Eintreffen oder verpflegt sind.

### Verwaltung

- **Schichtmodelle in den Stammdaten:** Ein Schichtmodell gibt einen festen Rhythmus oder feste Wechselzeiten vor. Die Vorwarnung ist standardmäßig 30 Minuten, der Planungsvorlauf 120 Minuten. Jede Organisation hat höchstens eine Vorgabe, und jede Bezeichnung darf nur einmal vorkommen. Ein neuer Einsatz übernimmt die Vorgabe der Organisation als Kopie. Diese Kopie kann der Einsatz übernehmen, mit eigenen Werten anpassen oder entfernen.
- **Demo-Daten:** Der Import legt das Schichtmodell „12-h-Schicht Hochwasser“ an: Wechsel um 06:00 und 18:00, Mindestdauer 4 Stunden. Es wird nie zur Vorgabe der Organisation. Hat die Organisation keine eigene Vorgabe, bekommt der Demo-Einsatz dieses Modell als Vorgabe. Beim Entfernen der Demo-Daten wird es mitgelöscht.

### Dokumentation

- Das Handbuch hat neue Abschnitte zu Bereitstellungsräumen auf der Lagekarte, zu Empfängern und zu „Noch nicht verpflegt“ in der Verpflegung (auch am gekoppelten Gerät) und zur Schichtmodell-Vorgabe bei der Ablösung. Die Bilder dazu sind neu erstellt.

## [1.0.0-alpha.133](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.132...v1.0.0-alpha.133) (2026-10-16)

### Verpflegung

- **Neue Ansicht „Stellen“:** Das Verpflegungsmodul hat neben „aktuell“ und „vergangen“ eine dritte Ansicht für Verpflegungsstellen, zum Beispiel Feldküche, Ausgabestelle oder Zuführung. Dort legen Sie Stellen mit Bezeichnung, Art, Standort und optional einem Abschnitt an und bearbeiten sie. Die Zahl an der Ansicht zählt aufgelöste Stellen nicht mit.
- **Status als Klartext:** Jede Stelle ist „geplant“, „aktiv“ oder „aufgelöst“. Welche Aktionen eine Stelle anbietet, hängt von ihrem Status ab, zum Beispiel „in Betrieb nehmen“, „auflösen“ oder „stornieren“. Vor dem Auflösen und Stornieren kommt eine deutlich rot markierte Rückfrage. Die Liste zeigt zu jeder Stelle das laufende Zeitfenster und die dort bereits ausgegebene Menge.
- **Zeitfenster mit Art und Stellen:** Im Zeitfensterdialog gibt es einen aufklappbaren Bereich „Art und Stellen“. Dort legen Sie die Verpflegungsart fest und ordnen dem Zeitfenster Stellen zu. Die Zeitfensterkarte zeigt die Verpflegungsart. Sobald an Stellen ausgegeben wurde, zeigt sie auch, wie viel an welcher Stelle ausgegeben wurde, einschließlich aufgelöster, nicht zugeordneter und Ausgaben ohne Stelle.
- **Direkt zur Ausgabe einer Stelle:** Auf breiteren Bildschirmen öffnet „Ausgabe öffnen“ an der Zeile einer Stelle die Ausgabeansicht mit dieser Stelle bereits ausgewählt. Das gilt auch am Tablet.
- **Stelle beim Zählen auswählen:** In der Ausgabeansicht wählen Sie die Verpflegungsstelle aus. Zugeordnete Stellen stehen oben, aufgelöste werden nicht angeboten. Angezeigt wird, wie viel an der gewählten Stelle bereits ausgegeben wurde. Die Vorauswahl kommt aus dem Sprung von der Karte. Gibt es dort keine, nimmt der Desktop die zuletzt gewählte Stelle des Einsatzes, sonst wird die einzige zugeordnete Stelle gewählt. Die Vorauswahl wird beim Öffnen festgelegt und ändert sich danach nicht mehr von selbst, auch nicht, wenn ein anderer Client das Zeitfenster umplant.
- **Stellenwechsel beim Zählen:** Wechseln Sie mitten im Zählen die Stelle, werden die bis dahin gezählten Ausgaben noch an der bisherigen Stelle gebucht. Ausgaben, die ohne Netz vorgemerkt oder vom Server abgelehnt wurden, behalten ihre Stelle bis in den Wiederherstellungsbereich.
- **Nachtragen mit Stelle:** Beim Nachtragen einer Ausgabe lässt sich die Stelle angeben. Das Feld „Ort“ heißt bei Zeitfenstern mit Stellen „Zuführungsziel“ und fällt weg, sobald eine Stelle gewählt ist. Ausgabelisten nennen statt des Orts die Stelle.
- **Schmale Bildschirme:** Bei 390 px Breite und großen Bedienflächen (Handschuh-Betrieb) passte die Leiste mit den drei Ansichten und dem Hinweis „1 neu“ nicht mehr in eine Zeile, und der Hinweis wurde abgeschnitten. Auf schmalen Bildschirmen tragen deshalb „vergangen“ und „Stellen“ keine Zahl mehr, und der Abstand ist knapper. Jetzt passt alles vollständig in die Zeile.

### Gekoppelte Geräte

- Gekoppelte Geräte zeigen die Verpflegungsstellen nur an und bieten dort keine Aktionen. Beim Zählen lässt sich am Gerät eine Stelle wählen. Das Gerät merkt sich diese Wahl nicht.
- Beim Abmelden wird die am Desktop gemerkte Stellenwahl mit gelöscht.

### Dokumentation

- Die Kapitel „Verpflegung“ und „Verpflegung am Gerät“ beschreiben die neuen Abläufe: Stellen anlegen und in Betrieb nehmen, Zeitfenstern zuordnen, Ausgaben je Stelle einsehen, Stellen auflösen oder stornieren sowie Zählen und Nachtragen mit Stelle. Hintergrundabschnitte erklären Status, Zuführungsziel, Verpflegungsart, Stellenwahl, Einträge im Einsatztagebuch, Rechte und die Arbeit ohne Netz.
- „Was das Abmelden löscht“ nennt jetzt auch die gemerkte Verpflegungsstelle. Die Bilder zeigen jetzt Beispiele mit Verpflegungsstellen.

## [1.0.0-alpha.132](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.131...v1.0.0-alpha.132) (2026-10-16)

### Wichtige Änderungen

- **Datenbank-Migration:** Eine neue Tabelle speichert den Verpflegungsplan der Organisation. Die Migration läuft beim ersten Start der neuen Version automatisch.
- **Neue Schnittstellen:** Es gibt neue Endpunkte für den Verpflegungsplan (lesen, anlegen, ändern) und für das Anlegen eines ganzen Verpflegungstags aus der Vorlage. Am Bereitstellungsraum kommen Schnittstellen für das Eintreffen sowie für Übernehmen und Abweisen einer unangemeldeten Einheit hinzu.

### Kräfte und Mittel – Bereitstellungsraum

- **„Eintreffen buchen“:** Neuer Hauptknopf im Kopf der Detailseite des Bereitstellungsraums.
  - Ist der Raum geplant oder aufgelöst, ist der Knopf gesperrt und zeigt „BR nicht in Betrieb“.
  - Ohne Schreibrecht wird er nicht angezeigt.
- **Suche im Dialog:** Der Dialog durchsucht erwartete und bereits eingesetzte Kräfte. Gesucht wird nach Name, Typ und Funkrufname, auch nach den Funkrufnamen der Fahrzeuge einer Einheit. Ein Treffer lässt sich mit einem Tipp buchen.
- **Unangemeldete Kräfte erfassen:** Über „Nicht in der Liste“ legen Sie eine Kraft an, die ohne Anmeldung eingetroffen ist.
  - Angaben: Funkrufname, Trägerorganisation, Fahrzeugtyp und Stärke.
  - Bemerkung und weitere Fahrzeuge lassen sich aufklappen. Hat ein weiteres Fahrzeug einen Typ, ist auch sein Funkrufname Pflicht.
- **Schutz vor Doppelbuchung:** Steht eine passende Kraft schon im Einsatz, erscheint ein Hinweis mit „Trotzdem neu anlegen“. „Diese buchen“ wird nur angeboten, solange die vorhandene Kraft in keinem Raum steht.
- **Geteilte Seitenleiste:** Die Seitenleiste zeigt „Erwartet“ und „Im Einsatz“ getrennt. Einheiten mit eigenem oder geerbtem Abschnitt stehen unter „Im Einsatz“. Dieser Bereich ist eingeklappt und zeigt die Anzahl.

### Kräfte und Mittel – Unangemeldete Einheiten

- **Kennzeichen „nicht übernommen“:** Unangemeldet eingetroffene Einheiten sind sichtbar markiert (ohne Blinken):
  - in der Belegung des Raums,
  - im Kräftebaum des Meldebilds,
  - in der Einheitenliste,
  - im Kopf der Einheit-Ansicht.

  Nach der Übernahme steht in der Belegung nur noch neutral „unangemeldet“.
- **Übernehmen oder Abweisen:** Mit dem Recht „Einheiten“ erscheint in der Einheit-Ansicht direkt unter dem Kopf ein Bereich „Übernahme“.
  - „Übernehmen“ ordnet die Einheit einem Abschnitt und optional einer übergeordneten Einheit zu.
  - „Abweisen“ verlangt eine Bestätigung und zusätzlich das Recht „Fahrzeuge“.

### Kommunikation – Meldungen

- Die Meldung zu einer unangemeldet eingetroffenen Einheit hat jetzt ebenfalls die Knöpfe „Übernehmen“ und „Abweisen“. Nach der Übernahme verschwinden sie.
- Ohne das Recht „Einheiten“ zeigt die Meldung nur einen Verweis zur Einheit.

### Betreuung und Verpflegung

- **Verpflegungsplan der Organisation:** Administratoren pflegen einen Katalog von Mahlzeiten. Jede Mahlzeit hat eine Bezeichnung, Beginn und Ende sowie optional eine Verpflegungsart. Alle Mitglieder der Organisation können den Plan lesen.
  - Uhrzeiten werden als „HH:MM“ oder „HHMM“ angenommen.
  - Liegt das Ende vor dem Beginn, endet die Mahlzeit am Folgetag. Ende und Beginn dürfen nicht gleich sein.
  - Jede Bezeichnung darf unter den aktiven Mahlzeiten nur einmal vorkommen, ohne Unterschied zwischen Groß- und Kleinschreibung.
  - Mahlzeiten werden deaktiviert statt gelöscht.
- **Tag aus der Vorlage:** Die Zeitfenster eines Verpflegungstags lassen sich in einem Schritt anlegen, höchstens 24.
  - Entweder entstehen alle Zeitfenster oder keines.
  - Gibt es an diesem Tag schon ein Fenster mit derselben Bezeichnung, wird es übersprungen und in der Antwort genannt.
  - Jedes angelegte Fenster erzeugt seinen Eintrag im Einsatztagebuch.
  - Angelegte Zeitfenster bleiben vom Plan unabhängig: Änderungen am Plan wirken nicht auf sie zurück.
- Diese Version liefert nur den Serverteil. Die Oberfläche dafür folgt.

### Gekoppelte Geräte

- **Tablet am Bereitstellungsraum:** Das Tablet kann am eigenen Raum Eintreffen buchen, auch für unangemeldete Kräfte. Übernehmen und Abweisen bleiben der Führung vorbehalten, und die Suche greift nicht auf die Stammdaten zu.
- **Verpflegungsgerät:** Es darf weder einen Tag aus der Vorlage anlegen noch den Verpflegungsplan lesen.

### Dokumentation

- Die Anwenderdokumentation ist mit neuen Abläufen und Bildschirmbildern ergänzt:
  - Bereitstellungsräume: Eintreffen buchen und Doppelbuchung
  - Gerät am Bereitstellungsraum
  - Einheiten: unangemeldete Einheit übernehmen oder abweisen
  - Meldungen
  - Meldebild: Kennzeichen „nicht übernommen“

## [1.0.0-alpha.131](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.130...v1.0.0-alpha.131) (2026-10-16)

### Wichtige Änderungen

- **Datenbank-Migrationen beim Start:** Dieses Release spielt mehrere Migrationen ein. Die Tabelle der Bereitstellungsraum-Belegung wird neu aufgebaut, damit sie Abruf, Ziel und Auftrag speichern kann. Die Zeitachse der Kräfte wird neu aufgebaut und kennt jetzt den Bereitstellungsraum als Herkunft. Neue Spalten gibt es für:
  - das Kennzeichen „nicht übernommen“ an Einheiten,
  - den Wiederholungsschutz bei Belegungen,
  - die Koordinate eines Bereitstellungsraums,
  - den Empfänger einer Verpflegungsausgabe.
- **Schnittstelle Bereitstellungsräume:** Die Liste der Räume liefert jetzt zusätzlich je Raum den Abschnittsnamen, die Kennzahlen der Belegung und die Einheiten im Raum. Raum und Detail tragen die Koordinate. Neu sind diese Aufrufe:
  - Verlauf eines Raums,
  - Eintreffen buchen,
  - unangemeldete Einheit übernehmen oder abweisen,
  - Kraft abrufen und Abruf zurücknehmen.

  Über die allgemeine Belegungsbuchung lassen sich Abruf und Rücknahme nicht buchen.
- **Schnittstelle Verpflegung:** Die Verpflegungsdaten enthalten jetzt eine Empfängerliste. Eine Ausgabe kann optional eine Einheit oder einen Abschnitt als Empfänger nennen.
- **Lage-Snapshots** enthalten jetzt die Bereitstellungsräume. Ältere Stände haben dieses Feld nicht.

### Kräfte und Mittel – Bereitstellungsraum

- **Wartezeiten auf der Detailseite:**
  - Oben stehen die Kennzahlen „Bereitgestellt“, „Fahrzeuge“, „Einheiten“ und „Längste Wartezeit“.
  - Zu jeder Einheit sieht man Typ, Stärke, die Funkrufnamen ihrer Fahrzeuge und die Wartezeit, etwa „seit 1342 · 48 min“. Die Wartezeit zählt mit der Uhr weiter.
  - Wer am längsten wartet, steht oben.
  - Im Druck gilt die Wartezeit zum Zeitpunkt des Drucks.
- **„Fahrzeuge“ zählt jetzt auch die Fahrzeuge der Einheiten im Raum.** Ändern sich die Fahrzeuge einer Einheit (zuordnen, umhängen, freigeben, entlassen, Sammel-Disposition), aktualisiert sich die Anzeige des Raums sofort. Das gilt auch für Leser ohne Recht auf Einheiten oder Fahrzeuge.
- **Verlauf:** Ein aufklappbarer Bereich zeigt Eintritte, Wechsel (mit Herkunft bzw. Ziel), Austritte samt Notiz und Abrufe. Er lädt erst beim Aufklappen und aktualisiert sich live. Das Gerät am Bereitstellungsraum sieht den Verlauf seines eigenen Raums.
- **Liste der Räume:**
  - Neue Spalten: Abschnitt, Stärke, Fahrzeuge, Einheiten und längste Wartezeit.
  - Abschnitt und Standort lassen sich ausblenden. Auf schmalen Bildschirmen entfallen sie automatisch.
  - Ist eine Stärke unvollständig, steht dort sichtbar „— unvollständig“ statt eines bloßen Strichs.
  - Wird ein Abschnitt umbenannt, aktualisiert sich die Liste.
- **Serverseitig vorbereitet (Oberfläche folgt):**
  - **Eintreffen einbuchen:** Bekannte und unangemeldete Kräfte lassen sich am Raum einbuchen. Das Eintreffen landet in der Kräfte-Zeitachse. Doppelte Buchungen und Wiederholungen werden abgefangen. Kommt eine Kraft unangemeldet an, entsteht eine Meldung an die Einsatzleitung mit Bestätigungsfrist. Die Einheit lässt sich danach übernehmen (mit Wahl der Unterstellung) oder abweisen.
  - **Kräfte abrufen:** Eine Kraft lässt sich samt ihrem Verband in einen Abschnitt abrufen, auf Wunsch mit Auftrag. Ein Abruf lässt sich zurücknehmen. Abruf und Rücknahme stehen im Einsatztagebuch. Das Ausrücken erscheint dort als „… rückt aus … nach …“. Eine abgerufene Kraft lässt sich nicht in einen anderen Raum wechseln.
  - **Koordinate am Raum:** Die Koordinate lässt sich setzen, ändern und entfernen, ohne Eintrag im Einsatztagebuch. Andere Ansichten sehen die Änderung sofort.

### Lagekarte

- Ein gesicherter Lagestand hält jetzt auch die Bereitstellungsräume fest: Koordinate, Status, Belegung und Einheiten.
- **Korrektur:** Beim Sichern und Ändern eines Lagestands werden die Daten jetzt wie beim Abruf nach Modulrechten geschwärzt. Bisher konnten Nutzer mit Schreibrecht auf die Lagekarte dabei Inhalte ausgeblendeter Module sehen.

### Betreuung und Verpflegung

- **Neue Ausgabeansicht mit Portionszähler** statt des bisherigen Dialogs, im Stab wie am Verpflegungsgerät:
  - Über „Ausgabe öffnen“ an laufenden oder anstehenden Zeitfenstern gelangt man direkt dorthin.
  - Der Kopf zeigt Soll, ausgegeben und fehlt.
  - Das Tastenfeld hat eine große Taste „+1“ sowie „−1“, „+5“, „+10“ und „Menge …“.
  - Für Sonderkost gibt es eigene Tasten, nur wenn Bedarf besteht. Weitere Kostformen stehen im Menü.
- **Gesammelte Buchung:** Tipps werden gesammelt. Gebucht wird nach 3 Sekunden Ruhe, spätestens nach 15 Sekunden oder 50 Portionen, oder sofort über „Buchen“. Wer die Seite verlässt oder das Zeitfenster wechselt, verliert keine Portionen, sie werden vorgemerkt. Ohne Netz bleiben sie vorgemerkt und werden später genau einmal gebucht.
- Die letzten Buchungen lassen sich zurücknehmen. Wird eine Rücknahme abgelehnt, steht der Grund an fester Stelle unter den Tasten.
- Die Bedienung bleibt auch auf schmalen Geräten ruhig: Beim Tippen verrutscht keine Taste mehr.
- **„Ausgabe nachtragen“** ersetzt „Ausgabe erfassen“. Eine zu große Menge wird jetzt mit dem Hinweis „Höchstens 100000 EP“ abgelehnt, statt still gekappt zu werden.
- **Korrektur:** Eine noch laufende Buchung zählt nach einem Wechsel des Zeitfensters nicht mehr fälschlich beim neuen Zeitfenster mit.
- **Serverseitig vorbereitet (Oberfläche folgt):** Eine Ausgabe kann eine Einheit (Abholung) oder einen Abschnitt (Zuführung) als Empfänger nennen.
  - Die Empfängerliste enthält Einheiten mit Name, Funkrufname, Gliederung, Abschnitt, Stärke und Eintreffen, aber keine Personendaten. Sie aktualisiert sich live, auch für das Verpflegungsgerät.
  - Eine Einheit, an die ausgegeben wurde, bleibt beim Auflösen erhalten und lässt sich nicht stornieren.

### Gekoppelte Geräte

- Das Gerät am Bereitstellungsraum sieht Wartezeiten und Verlauf des eigenen Raums. Es kann Eintreffen buchen und das Ausrücken einer abgerufenen Kraft bestätigen, aber selbst nicht abrufen und den Raum nicht verorten.
- Das Verpflegungsgerät zählt Portionen über die neue Ausgabeansicht.

### Dokumentation

- Die Anwenderkapitel zu Bereitstellungsräumen und Verpflegung beschreiben Wartezeiten, Verlauf, Portionszähler und Nachtragen, jeweils mit neuen Bildern. Das Kapitel „Einheiten“ zählt die Verpflegungsausgabe zu den Spuren, die beim Auflösen einer Einheit zu beachten sind.

## [1.0.0-alpha.130](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.129...v1.0.0-alpha.130) (2026-10-16)

### Wichtige Änderungen

- **Datenbank-Migration:** Neue Tabellen für Verpflegungsstellen und für ihre Zuordnung zu Verpflegungszeitfenstern. Zeitfenster bekommen das Feld Verpflegungsart, Ausgaben einen Verweis auf eine Verpflegungsstelle. Die Migration läuft beim Start automatisch.
- **Schnittstelle Verpflegung erweitert:** Neue Schreibwege legen Verpflegungsstellen an, ändern, stornieren und setzen ihren Status. Die Verpflegungsübersicht liefert zusätzlich die Liste der Stellen und das Ist je Stelle.
- **Neue Längengrenzen für Freitexte:** Für die Bezeichnung eines Zeitfensters (200 Zeichen) sowie Ort (500) und Bemerkung (2 000) einer Ausgabe gibt es jetzt Höchstlängen. Längere Eingaben lehnt der Server ab. Ausgaben, die vor Einführung der Grenze gespeichert und nur erneut gesendet werden, kommen weiterhin an.

### Betreuung und Verpflegung

- **Verpflegungsstellen (Serverseite):** Für jeden Einsatz lassen sich Verpflegungsstellen führen, jeweils mit Art, Standort, Koordinate und Abschnitt. Eine Stelle durchläuft die Status *geplant → aktiv → aufgelöst*, wie ein Bereitstellungsraum. Stornieren lässt sie sich nur, solange sie geplant ist und noch nichts ausgegeben hat. Die Bedienoberfläche für die Stellen folgt in einem späteren Release.
- **Einsatztagebuch:** Inbetriebnahme und Auflösung einer Verpflegungsstelle werden automatisch im ETB vermerkt.
- **Zeitfenster:** Ein Zeitfenster kann bis zu 20 Verpflegungsstellen zugeordnet bekommen und trägt eine Verpflegungsart (warm, kalt oder Getränke).
- **Ausgaben an einer Stelle:** Eine Ausgabe lässt sich einer Verpflegungsstelle zuordnen. An einer aufgelösten Stelle wird sie nur angenommen, wenn ihr Zeitpunkt vor der Auflösung liegt.
- **Ist je Stelle:** Die Deckung zeigt zusätzlich, wie viel an jeder Stelle tatsächlich ausgegeben wurde. Das Soll bleibt am Zeitfenster.
- **Eingabemasken mit Zeichenzähler:** Die Felder Bezeichnung, Ort und Bemerkung zeigen einen Zeichenzähler. Ist ein Text zu lang, sendet die Maske nicht und kürzt auch nichts.
- **„Weitere Angaben“ verständlicher:** Ist die Bemerkung zu lang, öffnet sich der Klappbereich von selbst. Sein Kopf nennt die Abweichungen von der Vorgabe, etwa „Weitere Angaben · 3 vegan · Bemerkung“: Sonderkost je Kostform, Nachforderung und Bemerkung.
- **Datenschutz:** Wird ein Einsatz geschwärzt, wird der Standort einer Verpflegungsstelle geleert. Bezeichnung, Art, Status, Koordinate und Zuordnungen bleiben erhalten.

### Gekoppelte Geräte

- Das Verpflegungsgerät sieht die Verpflegungsstellen und kann Ausgaben an einer Stelle buchen. Stellen anlegen oder ändern und Stellen einem Zeitfenster zuordnen kann es nicht.

### Dokumentation

- Die Anwenderkapitel zur Verpflegung am Desktop und am Gerät beschreiben jetzt die Längengrenzen der Angaben und den neuen Kopf von „Weitere Angaben“.

## [1.0.0-alpha.129](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.128...v1.0.0-alpha.129) (2026-10-15)

### Wichtige Änderungen

- **Neue Startoption für Web Push:** Mit `--web-push` stellt der Server Benachrichtigungen auch an Browser zu, in denen die App geschlossen ist. Die Option ist ab Werk aus. Wer sie einschaltet, muss zusätzlich `--web-push-kontakt` angeben.
- **Datenbank:** Neue Tabellen für den Schlüssel der Instanz und für die Web-Push-Abos. Der Schlüssel wird beim ersten Start erzeugt.
- **Schnittstelle:** Neue Endpunkte zum Abfragen und Verwalten von Web-Push-Abos. Ist Web Push ausgeschaltet, antworten sie mit „nicht gefunden“. Gerätekonten haben keinen Zugriff.

### Benachrichtigungen

- **Auch bei geschlossener App:** Auf der Seite „Benachrichtigungen“ lässt sich Web Push für jeden Browser einzeln einschalten. Hat der Browser die Erlaubnis blockiert, zeigt die Seite einen Warnhinweis. Ein Klick auf die Meldung quittiert sie. Nach jeder Anmeldung wird das Abo erneuert, wenn dieselbe Person Web Push auf diesem Browser eingeschaltet hatte.
- Ein Abo gilt immer nur für die Sitzung, in der es angelegt wurde. Abmelden, Ablauf oder Beenden der Sitzung entfernt es. Abos, die der Push-Dienst nicht mehr kennt, werden automatisch gelöscht. Der Server nimmt nur Adressen bekannter Push-Dienste an.
- **Testbenachrichtigung:** Ein neuer Knopf auf der Seite „Benachrichtigungen“ löst eine Meldung des Systems samt Hinweiston aus, auch bei sichtbarem Fenster. Hat der Browser noch nicht entschieden, fragt der Klick zuerst nach der Erlaubnis. Danach steht am Knopf, wie es ausging: „gesendet“, „blockiert“, „nicht verfügbar“ oder „aus“.

### Kräfte und Mittel

- **Besatzung wechselt mit dem Fahrzeug:** Wird ein Fahrzeug einer Einheit zugeordnet oder in eine andere Einheit umgehängt, wechselt seine aktive Besatzung mit. Das gilt auch beim Disponieren und beim Bilden aus einer Vorlage. Der Führer der bisherigen Einheit bleibt dort, ebenso Personen, die einer dritten Einheit angehören. Der ETB-Eintrag nennt die Personen, die mitgewechselt sind.
- **Umhängen mit einem Klick:** Wird eine angehakte Kraft zwischen Öffnen und Absenden schon anderswo gebunden, lehnt der Server ab. Unter der Zeile steht dann „umhängen aus «…»“ bzw. „umhängen von «…»“, und ein Klick übernimmt die Kraft. Still umgehängt wird nichts.
- **Bilden aus Vorlage:** Entlassene Fahrzeuge der Vorlage werden wieder aufgenommen statt abgelehnt. Die Seite zeigt sie als „entlassen, wird wieder aufgenommen“.
- **Nachweis im Meldebild:** In der Kräfteübersicht, im Druck und bei der Übernahme in einen Lagebericht stehen unter „Entlassen“ jetzt auch entlassene Fahrzeuge. Unter „Aus dem Einsatz genommen“ steht das herausgenommene Material. Jeder Eintrag trägt die DTG seines Endes, stornierte Einträge erscheinen nicht.
- **Stärke einheitlich gezählt:** Eine Person ohne Stärke-Position zählt jetzt überall als Mannschaft. Bisher ließ der Server sie weg, das Meldebild zählte sie dagegen mit. Einheiten-Seite, Einsatzabschnitte, UHS, Lagemonitor und Einsatzbericht zeigen damit dieselbe Stärke wie das Meldebild.
- **„Bestätigt von“** zeigt Personen jetzt wie die übrigen Personenauswahlen als „Name · Funktion“.

### Lagekarte

- **Kennzeichen für Führungskräfte:** Einheitsführer und Abschnittsleiter tragen im taktischen Zeichen den Indikator für Führungskräfte (Raute mit schwarzer Kappe). Alle anderen Personen bleiben ohne.
- Die Seitenleiste nennt unter dem Namen einer Person ihre Einsatzfunktion und zeigt Funktion und Qualifikation getrennt. Das taktische Zeichen richtet sich weiter nach der Qualifikation.

### Bedienung

- Das Aufklappsymbol in Baumtabellen (Einheiten, Meldebild, Funkplan, Kommunikationsplan) wächst jetzt mit der eingestellten Bediendichte und ist damit auch bei großer Darstellung gut zu treffen.

### Desktop-App

- **Mehrere Fenster:** Über das Menü „Neues Fenster“ (⌘N bzw. Strg+N) öffnet sich ein weiteres Fenster mit derselben Seite. Schließt man das erste Fenster, bleiben die anderen offen. Kommt dieselbe Meldung aus mehreren Fenstern, erscheint sie nur einmal.
- **Serverauswahl:** Die Verbindungsmaske merkt sich bis zu acht zuletzt verbundene Server. Ein Klick verbindet, „×“ entfernt einen Server aus der Liste.
- **„Server nicht erreichbar“:** Antwortet der Server nicht, zeigt das Fenster eine eigene Anzeige mit „Erneut versuchen“ und „Server wechseln“. Sobald der Server wieder antwortet, lädt die Seite von selbst.

### Demo und Dokumentation

- Der Demo-Einsatz enthält jetzt einen Sanitätszug mit Untereinheiten, besetzten Fahrzeugen und zwei Materialposten. Einer davon hat einen Ausfall.
- Die Anwenderdokumentation beschreibt Web Push, die Testbenachrichtigung und den neuen Nachweis im Meldebild. Die Bilder sind auf den aktuellen Stand gebracht, darunter Baumtabellen, Kräftebaum und gesperrte Steuerelemente mit gestricheltem Rand.

## [1.0.0-alpha.128](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.127...v1.0.0-alpha.128) (2026-10-15)

### Betrieb und Installation

- **Desktop-App jetzt auch für Vorabversionen:** Auch Alpha-Versionen gibt es jetzt als Desktop-App, für macOS als notarisierte DMG und für Windows. Die Pakete erscheinen kurz nach der Freigabe einer Alpha-Version. Release und Deployment warten dabei nicht mehr auf die Prüfung durch Apple.
- **Eigener Update-Kanal für Alpha:** Eine Desktop-App mit Vorabversion bezieht ihre Updates automatisch aus dem Alpha-Kanal. Eine stabil installierte App bleibt bei den stabilen Versionen. Der Alpha-Kanal bietet nur neuere Versionen an und erst dann, wenn die Pakete für alle Plattformen bereitstehen.
- **App bleibt in ihrem Kanal:** Eine Desktop-App, die einmal als Vorabversion lief, merkt sich den Alpha-Kanal. Sie bleibt dort auch dann, wenn sie über diesen Kanal eine stabile Version erhalten hat. Eine stabil installierte App wechselt nie von selbst in den Alpha-Kanal.

## [1.0.0-alpha.127](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.126...v1.0.0-alpha.127) (2026-10-15)

### Wichtige Änderungen

- **Neues Benachrichtigungssystem:** Alarme und Hinweise laufen jetzt über eine gemeinsame Benachrichtigungszentrale. Ton und Einblendung bei Sofortmeldung, Erinnerung und Ablösung kommen nur noch über diesen Weg. Wer welche Benachrichtigung bekommt, hängt von Funktion und Modulrechten ab.
- **Material-Modell umgestellt (Datenbankmigration):** Jeder Materialposten ist jetzt entweder **Gerät** oder **Verbrauchsgut** und hat **höchstens einen Ort**: Einheit, Fahrzeug, Unfallhilfsstelle (UHS) oder Bereitstellungsraum (BR). Die Migration ordnet den vorhandenen Bestand automatisch zu. Die Art ergibt sich dabei aus Bestandsnummer und Menge, und jede Umstellung ist in der Bemerkung des Postens vermerkt.
- **Geänderte Rechte beim Material:** Zum Zuordnen, Lösen und Ausgeben braucht man jetzt Schreibrecht und die Freigabe für Material. Das Recht auf die Einheit oder den Ort genügt nicht mehr.
- **Fahrzeuge mit Beladung:** Ein Fahrzeug mit Beladung lässt sich nicht mehr stornieren. Wird es entlassen, bleibt seine Beladung ohne Ort im Einsatz.
- **Nachforderungen:** Ist aus einer Nachforderung Material übernommen, lässt sie sich nicht mehr von „Eingetroffen“ auf „Unterwegs“ zurücksetzen.
- **Desktop-App:** Benachrichtigungen erscheinen als native Systemmeldung. Unter macOS und Windows muss das Betriebssystem dafür die Berechtigung erteilen.
- Mehrere neue Datenbankmigrationen werden beim Start automatisch eingespielt.

### Benachrichtigungen

- **Einblendungen:** Höchstens drei einzelne Einblendungen gleichzeitig. Alles Weitere fasst ein Sammelhinweis zusammen, etwa „4 weitere Hinweise“ oder „2 × Neuer Auftrag“, mit einem Sprung je Bereich.
- **Quittieren:** Mit ✕ oder „Öffnen“. Dieselbe Benachrichtigung erscheint nie doppelt.
- **Verpasste Benachrichtigungen:** Nach einem Verbindungsabbruch oder beim Öffnen eines Einsatzes werden offene Benachrichtigungen mit Uhrzeit nachgereicht, dazu höchstens ein dezenter Ton.
- **Systemmeldung:** Ist der Browser-Tab verdeckt, kommt zusätzlich eine Meldung des Betriebssystems.
- **Einstellungen:** Neuer Eintrag „Benachrichtigungen“ im Benutzermenü. Alarme sind immer an, Hinweise lassen sich je Art abschalten, auch die Unwetterwarnung.
- **Neue Anlässe:**
  - Sofortmeldung und Eskalation an alle mit dem Modul Meldungen; die eigene Sofortmeldung bleibt still.
  - Überschrittene Quittierfrist eines Auftrags an den Auftraggeber und an alle, die noch nicht quittiert haben.
  - Fällige Erinnerung an die Empfängerfunktion, sonst an den Ersteller.
  - Vorwarnung und Fälligkeit einer Ablösung, mit Einheit und Uhrzeit.
  - „Neue Meldung“ an die Nutzer der Funktion, an die eine Meldung gerichtet ist.
  - Statuswechsel einer Nachforderung an Ersteller und S4.
  - Freigabe von Befehl oder Lagebericht an die Funktionen im Verteiler.
  - Neues Gefahrengebiet an alle, die die Lagekarte lesen.
  - Neue oder hochgestufte Person der Sichtungskategorie I an alle, die das Modul Personen lesen; genannt wird nur die Registriernummer.
  - Lagebesprechung 10 Minuten vorher und bei Fälligkeit an EL und S1 bis S7.
  - Einheit oder Fahrzeug wieder verfügbar, an EL und S3.
  - Erwähnung im Chat.
  - „Aufgenommen in …“ bei der Aufnahme in einen Einsatz; neuer Einsatz an die Führungskräfte der Organisation.

### Kräfte und Mittel

- **Ort des Materials:** Die Materialliste zeigt den Ort in einer einzigen Angabe über alle Ortsarten. Sie lässt sich nach Ort oder Status gruppieren; die Wahl gilt je Einsatz. Jeder Ortswechsel steht im Einsatztagebuch (ETB).
- **Ausgabe:** Verbrauchsgut lässt sich ausgeben und zurücknehmen, mit Restanzeige („30 von 50 übrig“). Die Menge ist über „Menge ändern …“ anpassbar. Aufgebrauchtes Verbrauchsgut zählt als Ausfall.
- **Geräte und Art:** Geräte werden je Stück geführt, Menge 1. Ad-hoc-Posten bieten „Art ändern …“ zwischen Gerät und Verbrauchsgut. Stammdaten führen das Feld „Art“ als Spalte und Filter.
- **Material am Ort:** Einheiten, UHS und Bereitstellungsräume zeigen ihr Material mit Menge und Status. Fahrzeuge zeigen ihre Beladung im eigenen Block „Beladung“. An allen diesen Stellen lässt sich Material zuordnen, lösen und ausgeben, auch im geplanten Bereitstellungsraum.
- **Gesperrte Orte:** Stornierte oder aufgelöste UHS und Bereitstellungsräume erlauben nur noch das Lösen.
- **Kräftebaum:** Das Material steht dort, wo es ist: Beladung unter dem Fahrzeug, Material ohne Ort unter „Ohne Einheit“. Material an UHS und Bereitstellungsräumen erscheint nicht im Baum. Der Lagebericht nennt „Beladung: n Posten, k Ausfall“.
- **Einheiten:** Sie erscheinen in den Material-Dialogen in derselben Reihenfolge wie im Kräftebaum.
- **Auswahl „Material zuordnen“:** Sie nutzt die volle Breite, damit gleichnamige Posten am Ort unterscheidbar bleiben.

### Nachforderungen

- **„Als Material übernehmen“:** Eine eingetroffene Nachforderung lässt sich direkt als Materialposten übernehmen. Bezeichnung und Menge sind vorbelegt, der Ort ist wählbar. Mit „Weiteren Posten übernehmen“ lassen sich bewusst weitere Posten ergänzen.
- **Übernommene Posten an der Karte:** Die Nachforderungskarte zeigt die übernommenen Posten mit Menge, Ort und „übernommen x von y“ und springt ins Material.
- **Verweis zurück:** Übernommenes Material verweist in der Materialliste mit „aus Nachforderung: …“ zurück auf die Nachforderung. Der Verweis bleibt auch beim Aufteilen und Stornieren erhalten.
- **Einsatztagebuch:** Die Übernahme erzeugt genau einen ETB-Eintrag mit Herkunft.
- **Storno rückgängig machen:** Ein stornierter Posten aus einer Nachforderung lässt sich nur wieder aktivieren, wenn die Nachforderung noch „Eingetroffen“ ist.

### Kommunikation

- **Meldungen an eine Funktion:** Meldungen lassen sich an eine Funktion aus dem Katalog richten. Die Erfassung bietet die besetzten Funktionen an und füllt den Empfänger mit dem Kürzel vor.
- **Erwähnungen im Chat:** Nach „@“ schlägt der Chat Mitglieder und besetzte Funktionen vor, höchstens 20 je Nachricht.
- **Handschuh-Betrieb:** Das Chat-Eingabefeld hat dort wieder die volle Trefffläche.

### Lagemonitor und gekoppelte Geräte

- **Kachel „Meldungen“:** Neu im Lagemonitor, mit der Zahl offener Sofortmeldungen. Steigt diese Zahl oder die Zahl der Personen in Sichtungskategorie I, wird sie 60 Sekunden lang hervorgehoben, ohne Blinken und ohne Ton.
- **Gekoppelte Geräte:** Sie spielen keine Töne mehr.

### Bedienung

- **Segmentschalter:** Sie sind jetzt mindestens so breit wie hoch, auch bei kurzen Beschriftungen in den Größen „komfortabel“ und „Handschuh“.

### Betrieb und Installation

- **Desktop-App:** Sie meldet sich bei verdecktem Fenster über eine native Systemmeldung. Ein Klick darauf holt das Fenster nach vorn. Das Betriebshandbuch beschreibt die nötige Berechtigung unter macOS und Windows.
- **Anwenderdokumentation:** Die Kapitel zu Benachrichtigungen, Material, Nachforderungen, Meldungen, Chat, Lagemonitor und Lagebesprechung sind samt Bildern aktualisiert.

## [1.0.0-alpha.126](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.125...v1.0.0-alpha.126) (2026-10-15)

### Wichtige Änderungen

- **Datenbank-Migration:** Für Benachrichtigungen kommt eine neue Tabelle hinzu. Sie wird beim Start automatisch eingespielt. Benachrichtigungen werden mit ihrem Einsatz gelöscht.
- **Neue Schnittstellen für Benachrichtigungen:** Benachrichtigungen lassen sich auflisten, einzeln abrufen und quittieren. Neu ist auch eine Einstellung, mit der Nutzer einzelne Hinweis-Arten abschalten. Alarme lassen sich nicht abschalten.
- **Personalliste ohne Zeilenaktionen:** Entlassen, Stornieren und die Zeitachse einer Person stehen jetzt in der neuen Personenansicht. Der Name in der Liste führt dorthin.
- **Einheit-Ansicht ohne Formular:** Das Formular mit Speichern-Leiste entfällt. Jede Angabe wird einzeln an ihrem Wert bearbeitet und gespeichert.

### Aufträge und Befehle

- **Benachrichtigungen zu Aufträgen:** Wird ein Auftrag erteilt (direkt, aus dem Einsatztagebuch, aus einer Meldung oder aus dem Chat), erhalten Funktionen und Personen unter den Empfängern eine Benachrichtigung. Wird ein Auftrag berichtigt, werden nur neu hinzugekommene Empfänger benachrichtigt.
- Der Auftraggeber erfährt, wenn ein Empfänger den Auftrag zum ersten Mal quittiert und wenn der Auftrag erledigt ist. Eine wiederholte Quittung löst keine weitere Benachrichtigung aus.
- Wer selbst handelt, wird über die eigene Aktion nicht benachrichtigt.

### Benachrichtigungen

- Neues Grundgerüst für Benachrichtigungen mit festen Stufen je Art. Gerätekonten, inaktive Konten und Nutzer ohne Leserecht am Einsatz oder am betroffenen Modul erhalten keine Benachrichtigung.
- Beim Lesen werden die Rechte erneut geprüft.
- Benachrichtigungen werden automatisch aufgeräumt: quittierte nach 24 Stunden, offene nach 12 Stunden.
- Benachrichtigungen an viele Empfänger gleichzeitig belasten die Live-Verbindungen anderer Nutzer nicht mehr. In großen Lagen wird damit ein vollständiger Neuabgleich im Moment eines Alarms vermieden.

### Kräfte und Mittel

#### Personal
- **Neue Personenansicht** je Einsatzkraft mit den Bereichen:
  - Einteilung: Status, Funktion, Einheit, Fahrzeug, Unfallhilfsstelle, Position, Bemerkung
  - Person: Angaben von Ad-hoc-Personen berichtigen
  - Zeitachse
  - Aus dem Einsatz: Entlassen mit Rückgängig, Stornieren mit Rückfrage
- Eine entlassene Person bleibt lesbar und kann erneut disponiert werden. Die Sprungpalette öffnet direkt die Personenansicht.
- Die **Personalliste ist nach Einheit gruppiert**, „nicht eingeteilt“ steht zuerst. Einheit, Fahrzeug und Position werden direkt in der Zeile gewählt und mit „Speichern“ übernommen. Wird eine Änderung abgelehnt, steht der Grund an der Angabe.
- Fahrzeuge der eigenen Einheit stehen in der Auswahl vorn. Fahrzeuge anderer Einheiten sind markiert.
- Die Marke „Einheitsführer“ erscheint jetzt auch in der Liste.
- Spalten für Module ohne Freigabe werden ausgeblendet.
- Kann der Statuskatalog nicht geladen werden, zeigt die Personenansicht eine Fehlermeldung und bietet „Erneut abrufen“ an. Bisher blieb das Statusmenü ohne Hinweis leer.
- Kopf und Karten passen auf schmale Bildschirme, ohne seitlich überzulaufen oder beim Laden zu springen.

#### Fahrzeuge
- Neue Spalten **Einheit, Abschnitt und „Seit“**. Die Einheit lässt sich direkt in der Zeile ändern. Beim Wechsel nennt das Einsatztagebuch die vorige Einheit.
- Lange Einheitsnamen brechen nur an Silbengrenzen um.
- **Zeilenmenü** mit „Entlassen“ als erstem Eintrag, „Angaben ändern …“, „Im Stamm ändern“ (für die Verwaltung) und „Stornieren“.
- **Angaben von Ad-hoc-Fahrzeugen ändern:** Funkrufname, Typ, Kennzeichen, Träger und OPTA lassen sich im Einsatz ändern. Jede Änderung erzeugt einen Tagebucheintrag mit altem und neuem Wert. Stamm-Fahrzeuge werden weiterhin im Stamm gepflegt.
- **„Als eigene Einheit führen …“:** Ein Fahrzeug ohne Einheit wird in einem Schritt zur Einheit. Die Besatzung kommt mit. Der Vorgang gelingt ganz oder gar nicht.
- **„Personal der Einheit übernehmen“:** Freie Kräfte der Einheit werden in einem Schritt auf das Fahrzeug gesetzt, vorausgewählt bis zum Soll. Es entsteht genau ein Tagebucheintrag. Fällt eine vorgewählte Kraft zwischenzeitlich weg, wird sie nicht mehr mitgeschickt.
- In der Besatzung heißt der Knopf jetzt „Vom Fahrzeug lösen“. Position und Funktion jeder Person werden angezeigt.
- Das FMS-Tableau gliedert Untereinheiten ohne eigenen Abschnitt unter den Abschnitt der übergeordneten Einheit.
- Neue Längengrenzen: 200 Zeichen für die Ad-hoc-Angaben, 2 000 Zeichen für die Bemerkung.

#### Einheiten
- **Neue Einheit-Ansicht:**
  - Kopf mit Name, Typ, Funkrufname, Abschnitt, Über-Einheit, Einheitsführer, Soll-Stärke und Bemerkung, jede Angabe einzeln bearbeitbar
  - Großes taktisches Zeichen, Ist-Stärke mit Bewertung gegen das Soll, Status mit „seit“
  - Handstatus für Einheiten ohne Fahrzeug
  - Änderungen anderer Arbeitsplätze werden nicht mehr überschrieben.
- **Paneel „Fahrzeuge und Besatzung“:** Es ersetzt die bisherigen Paneele „Personal“ und „Fahrzeuge“.
  - Je Fahrzeug: FMS-Wahl, Besatzung Ist/Soll und die zugehörigen Personen
  - Menü je Person: „Als Einheitsführer“, „Auf …“ (Fahrzeug), „Vom Fahrzeug lösen“, „Aus Einheit lösen“
  - Eine FMS-Wahl sperrt nur das eigene Fahrzeug.
- **Zuordnen aus dem Stamm:** „Person zuordnen …“ und „Fahrzeug zuordnen …“ bieten Kräfte, die im Einsatz frei sind, Kräfte aus dem Stamm und Demo-Daten an.
- Eigene Paneele für **Material**, **Funk und Kommunikation** und **Taktisches Zeichen**. Ist keine Organisation gesetzt, wird die Vorgabe der Organisation angezeigt.
- **„Einheit auflösen“** steht abgesetzt im letzten Paneel und fragt vorher nach.
- Ohne Freigabe für Personal oder Fahrzeuge wird die Ansicht ohne Besatzung angezeigt. Ein Hinweis nennt dann die gesperrten Module.
- Der Einheitsname ist beim Bilden und Ändern auf die Längengrenze des Servers begrenzt. Eine gerade aufgelöste Einheit nimmt kein Fahrzeug mehr auf.

#### Material
- Die Liste zeigt eine **Materialverdichtung** („einsatzbereit · im Einsatz · Ausfall“). Als Ausfall zählen defekt, verbraucht und „Desinfektion nötig“.
- Neue Spalte **„Ort“** mit Einheit und Unfallhilfsstelle, jeweils mit ausdrücklichem Speichern. Dazu kommen Filter „ohne Ort“, je Einheit und je Unfallhilfsstelle.
- Beim Umhängen nennt das Einsatztagebuch die vorige Einheit.
- Die **Menge** wird nur noch mit Enter oder „Speichern“ übernommen.
- **Zeilenmenü:**
  - „Angaben ändern“ für Ad-hoc-Posten
  - „Aufteilen“: einen Posten in zwei teilen
  - „Stornieren“: gesperrt, solange der Posten einer Einheit oder Unfallhilfsstelle zugeordnet ist
- Eine aufgelöste Unfallhilfsstelle sperrt „Material zuordnen“ und nennt den Grund.
- Die Tabelle passt auf Bildschirme mit 1366 px Breite. Die Kategorie rückt auf schmaleren Bildschirmen unter die Bezeichnung. Karten am Handy halten ausreichend Abstand.
- Die Einheit-Auswahl ist in Material, Personal und Fahrzeugen einheitlich und nach Abschnitt gegliedert.

### Bedienung und Oberfläche

- **Gesperrte Bedienelemente** sind jetzt auch ohne Farbe erkennbar: Sie tragen einen gestrichelten Rand. Gestrichelt bedeutet damit nur noch „gesperrt“. Die bisher gestrichelten Knöpfe („Neuer Einsatz“, „Feld“ und „Anhang“ in der Schnellerfassung) sind normale Knöpfe.
- In der Handschuh-Dichte springt der Kopfbereich bei mittleren Bildschirmbreiten beim Start nicht mehr zwischen ein- und zweizeiliger Darstellung.
- Bei niedrigen Fensterhöhen verdecken der Fuß der Navigationsleiste und die Einsatzdauer-Leiste kein Element mehr, das per Tabulator angesprungen wird.
- Besatzungs- und Materialzeilen halten den empfohlenen Abstand zwischen Bedienelementen ein, auch mit Handschuhen.

### Betrieb und Sicherheit

- Eine TLS-Komponente wurde wegen vier Sicherheitsmeldungen (RUSTSEC-2026-0346 bis 0349) aktualisiert.

## [1.0.0-alpha.125](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.124...v1.0.0-alpha.125) (2026-10-14)

### Wichtige Änderungen

- **Kräfte werden entlassen statt gelöscht.** Personal, Fahrzeuge und Material werden nicht mehr aus dem Einsatz gelöscht, sondern entlassen bzw. aus dem Einsatz genommen. Einheiten werden aufgelöst. Die Einträge bleiben im Nachweis erhalten. Für Schnittstellennutzer entfällt das Löschen einer Disposition. An seine Stelle treten eigene Aufrufe zum Entlassen, Stornieren und Reaktivieren.
- **Datenbank-Migrationen:** Dieses Release spielt mehrere Migrationen ein:
  - Zustandsspalten für Entlassen und Auflösen an allen Kräftetabellen
  - Neuaufbau der Kräfte-Zeitachse: Personen und Einheiten mit Ereignissen lassen sich nicht mehr löschen
  - Storno-Sperre für Personal, Fahrzeuge und Material
  - neues Feld „Einsatzfunktion“ je Person
  - Entfernen der Altspalten freier Zeichen auf der Lagekarte
- **Freie Zeichen nur noch im neuen Format:** Der alte Schreibweg (Grundzeichen mit Overlays) ist abgeschaltet und wird mit einer Fehlermeldung abgelehnt. Bestehende Altzeichen bleiben sichtbar. Beim nächsten Bearbeiten werden sie ins neue Format überführt.
- **Geänderte Statuscodes:** Wer eine Person, ein Fahrzeug oder Material „außer Dienst“ disponiert, erhält jetzt 422 statt 400. Schreibzugriffe auf eine entlassene Kraft oder eine aufgelöste Einheit beantwortet der Server mit 409.
- **Neue Sammelaufrufe** zum Disponieren von Personal und Fahrzeugen. Bei einer Ablehnung nennt die Antwort den Grund je Kraft.

### Kräfte und Mittel

**Entlassen, Stornieren, Auflösen**
- Personal und Fahrzeuge werden mit einem Klick und ohne Rückfrage entlassen, Material wird ebenso aus dem Einsatz genommen. Danach lässt sich der Schritt rückgängig machen.
- Entlassene Kräfte stehen eingeklappt unter der Liste im Block „Entlassen (n)“ und lassen sich dort erneut disponieren. Aufgelöste Einheiten zeigt der Block „Aufgelöst (n)“.
- Eine Fehldisposition lässt sich in den ersten 15 Minuten über das Zeilenmenü stornieren, solange keine Bindung und keine Spur entstanden ist. Wer einmal entlassen war, kann nicht mehr storniert werden.
- Beim Entlassen eines Fahrzeugs lösen sich Besatzung, Einheit, Führungsstelle und Bereitstellungsraum.
- Eine Einheit, auf die Aufträge, Meldungen, Dokumente oder Verteiler verweisen, wird aufgelöst statt gelöscht. Die Verweise bleiben erhalten.
- Aufgelöste Einheiten kommen nicht mehr als Ziel in Frage für Ablösung, Bereitstellungsraum, Unterstellung, Fernmeldeskizze oder neue Dokumentbezüge.
- Zähler, Lagemonitor, Meldebild, Kräftebaum und Auswahllisten berücksichtigen nur noch aktive Kräfte.
- Meldebild und Lagebericht hängen einen Block „Entlassen“ an.
- Der Einsatzbericht führt Entlassene und aufgelöste Einheiten im Nachweis, die Stärke zum Druckzeitpunkt zählt nur aktive Kräfte.

**Gesammelt disponieren**
- „Personal disponieren“ nimmt mehrere Personen auf einmal und ordnet sie optional einer Einheit und einem Fahrzeug dieser Einheit zu.
- „Fahrzeuge disponieren“ nimmt mehrere Fahrzeuge auf einmal und ordnet sie optional einer Einheit zu.
- Wird eine Kraft abgelehnt, steht der Grund an der jeweiligen Person bzw. am Fahrzeug. „Abgelehnte abwählen“ nimmt diese Kräfte aus der Auswahl.
- Pro Vorgang sind höchstens 50 Kräfte möglich.
- Ins Einsatztagebuch kommt genau ein Sammeleintrag, der in allen Ansichten sofort erscheint.

**Einsatzfunktion je Person**
- In der Personalliste lässt sich je Person eine Einsatzfunktion direkt in der Zeile setzen. Vorschläge kommen aus bereits vergebenen Funktionen, den Vorgaben nach FwDV und den Qualifikationen. Die Qualifikation steht weiterhin darunter.
- Meldebild, Lagebericht, Druck, Auswahllisten und die UHS-Kräftetabelle zeigen die Einsatzfunktion vor der Qualifikation.
- Bei Ad-hoc-Kräften lassen sich Name, Qualifikation und Trägerorganisation nachträglich ändern. Das Einsatztagebuch hält alten und neuen Wert fest.
- Im Ad-hoc-Dialog heißt das Freitextfeld jetzt „Qualifikation“.
- Die Bemerkung zählt Zeichen bis 2 000 und lässt sich darüber hinaus nicht speichern.

**Einheit aus Vorlage bilden**
- Der Dialog „Einheit bilden“ bietet das neue Feld „Vorlage“. Mit „Weiter“ öffnet sich eine Seite mit dem Baum der Vorlage, auf der jede Kraft ihren Zustand zeigt.
- Bereits gebundene Kräfte kommen nur mit, wenn sie ausdrücklich „umgehängt“ werden. Kräfte außer Dienst sind gesperrt. Die Hinweise „ohne Fahrzeug“ und „verlässt «…»“ stehen direkt an der Person.
- Gebildet wird alles oder nichts. Die Vorlage darf höchstens 20 Einheiten enthalten, und der Vorgang erzeugt einen Sammeleintrag im Einsatztagebuch.
- Danach springt die Anwendung ins Meldebild und markiert die neue Einheit.

**Einheiten-Gliederung**
- Die Gliederung ist jetzt eine Tabelle im selben Kräftebaum wie das Meldebild, mit den Spalten Einheitsführer, Ist (kumuliert), Soll, Abschnitt (auch geerbt) und Fahrzeuge.
- Unterbesetzte Einheiten sind als „unterbesetzt“ markiert.
- Auf dem Handy bleiben Name, Ist und Soll vollständig sichtbar, die übrigen Spalten wandern in den Spaltenschalter, und der Baum rückt schmaler ein.

**Material**
- Die Angaben von Ad-hoc-Material (Bezeichnung, Kategorie, Bestandsnummer, Trägerorganisation) lassen sich im Einsatz korrigieren. Das Einsatztagebuch hält alt und neu fest.
- Ein Posten lässt sich in zwei Zeilen aufteilen, z. B. 50 → 30 + 20.
- Beim Umhängen auf eine andere Einheit nennt das Einsatztagebuch die vorherige Einheit.
- Eine aufgelöste UHS nimmt kein Material mehr an.

**Weitere Korrekturen**
- In der Fahrzeugliste weicht die Spalte „Typ“ unter 1600 px Breite in den Spaltenschalter, damit Funkrufnamen nicht umbrechen.
- Die Rückmeldungen je Einheit lassen aufgelöste Einheiten weg.

### Lagekarte

- Sieben Alt-Symbole werden jetzt richtig gezeichnet statt als Platzhalter: Sichten, Sammeln, Sammelplatz Betroffene, Fernschreiben, Festbildübertragung (Draht und Funk) und Drohne.
- Kürzel in taktischen Zeichen erscheinen in der Schrift „Einsatzzeichen Sans“.
- Die Zeichenauswahl benennt Altbestände nach SKK 2010.
- UHS und Betreuungsstelle tragen die Organisation des Betreibers statt fest einer Hilfsorganisation. Ohne Vorgabe erscheinen sie neutral.
- Führungskräfte zeigen ihre Fachaufgabe im Zeichen.
- Eine Kartenansicht anzulegen oder zu löschen holt nicht mehr auf die Karte zurück, wenn die Seite inzwischen verlassen wurde.

### Betroffene

- Nach einem Einsatzwechsel tauchen in der Erfassungszeile und im Aufnahme-Formular keine Eingaben aus dem vorherigen Einsatz mehr auf.

### Oberfläche

- Gesperrte Knöpfe, Felder und Menüeinträge sind im Tag- und im Nachtmodus deutlich besser lesbar.
- Der Einsatz-Kopf springt beim Start nicht mehr in der Höhe, während Ton- und Verbindungsprüfung laufen.
- Suche und Spaltenfilter in Katalogtabellen folgen der eingestellten Dichte. Spaltenfilter lassen sich per Tastatur erreichen und öffnen.

### Verwaltung

- Die Warnleiste „Datenträger unverschlüsselt“ schiebt die Stammdaten-Listen beim Laden nicht mehr nach unten.

## [1.0.0-alpha.124](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.123...v1.0.0-alpha.124) (2026-10-14)

### Wichtige Änderungen

- **Zwei neue Datenbank-Migrationen:** Beim ersten Start werden sie automatisch eingespielt. Eine Migration legt die Tabellen für die neuen Einheiten-Vorlagen an. Die andere ergänzt jede Zeile des Zugangsprotokolls um die Organisation, zu der sie gehört; vorhandene Einträge werden dabei nachgetragen.
- **Zugangsprotokoll nur noch je Organisation:** Bisher sah ein System-Admin in der Anmelde- und der Admin-Spur Namen, Ereignisse und Adressen aller Organisationen. Jetzt sieht er nur noch die Einträge der eigenen Organisation und Anmeldeversuche mit einem Namen, zu dem es kein Konto gibt.
- **Modulfreigabe strenger:** Die Freigabestufen „Führungskraft der Organisation“ und „Führung im Einsatz“ greifen nur noch für Führungskräfte aus der Organisation, die den Einsatz führt. Führungskräfte anderer Organisationen bekommen über diese Stufen keinen Zugriff mehr.
- **Neue Schnittstelle für Einheiten-Vorlagen:** Alle Mitglieder einer Organisation können die Vorlagen lesen. Anlegen und Ändern dürfen nur Admins.

### Kräfte und Mittel

- **Meldebild als Kräftebaum:** Untereinheiten stehen eingerückt unter ihrer Einheit. Darunter folgen die Fahrzeuge mit ihrer Besatzung, „Ohne Fahrzeug“ und das Material. Einheiten, Fahrzeuge, Personen und Gruppen sind an Zeichen, Einzug und Schrift zu erkennen: taktisches Zeichen, Fahrzeugzeichen, Positionsmarken F/UF/M und die Kennzeichnung „EF“.
- **Drei Ausklappstufen:** „Einheiten“ (beim Öffnen eingestellt), „mit Fahrzeugen“ und „alles“. Beim Drucken wird immer alles aufgeklappt. Die gewählte Stufe bleibt auch dann stehen, wenn mehrere Stufen dieselben Zeilen öffnen.
- **Werkzeugzeile:** Die Filter für Träger und Status liegen jetzt hinter „Filter (n)“, damit die Werkzeugzeile einzeilig bleibt.
- **Sprung in die Module:** Ein Klick auf einen Namen öffnet das passende Modul. Ohne Leserecht steht der Name als reiner Text da.
- **Stärke und Rückmeldung:** Die Zeile einer Einheit zeigt die Stärke zusammen mit ihren Untereinheiten. Rückmeldung und die Kennzahl „keine Rückmeldung“ zählen die Untereinheiten mit. Fällt Material aus, wird die Einheit farblich hervorgehoben.
- **Besatzung:** Am Fahrzeug steht die Besatzung als Ist und Soll untereinander, statt in der schmalen Spalte umzubrechen.
- **Statusband:** Je Gruppe gibt es eine Kennzahl mit Aufgliederung nach Status. Das Band nutzt die volle Breite und hat keine leeren Kacheln mehr.
- **Abschnittsfilter:** Eine Gruppe ohne eigenen Abschnitt bleibt beim Filtern unter ihrem Zug sichtbar.
- **Lagebericht-Text:** Die Kräftegliederung folgt jetzt demselben Baum wie das Meldebild, mit Fahrzeugen, Besatzung, Material und Untereinheiten. Bisher fehlten verwaiste Einheiten in der Gliederung, wurden aber in der Gesamtstärke gezählt; bei verschachtelten Zuordnungen fehlten sogar ganze Einheiten. Beides ist behoben.

### Verwaltung

- **Einheiten-Vorlagen in den Stammdaten:** In der neuen Sektion steht eine Liste mit Untereinheiten als Baum, Typ, Unterstellung, Fahrzeugen, Soll und Aktiv-Zustand. Neue Vorlagen werden in einem Dialog angelegt.
- **Detailseite einer Vorlage:** Hier lassen sich Name, Typ, Unterstellung, Funkrufname, taktisches Zeichen mit Vorschau, Soll und Bemerkung bearbeiten. Dazu kommen Untereinheiten, Stamm-Fahrzeuge und Stammbesetzung.
  - Ein Fahrzeug oder eine Person darf innerhalb eines Vorlagenbaums nur einmal vorkommen. Hinweise wie „außer Dienst“ und „auch in …“ stehen direkt am Eintrag.
  - Ohne eigenes Soll gilt das Soll des Einheitstyps.
  - Ohne Admin-Recht ist die Seite nur lesbar, und der Grund wird angezeigt.
  - Die Bedienelemente haben auch im Handschuh-Modus ausreichend Abstand zueinander.

### Kommunikation

- **Kommunikationsplan:** Beim Hinzufügen einer externen Stelle werden die aktiven Einträge aus dem Katalog „Externe Stellen“ vorgeschlagen. Bezeichnung und Rufnummer werden übernommen; die Rufnummer wird als Festnetz-Verbindung eingetragen. Fehlt im Plan eine Leitstelle, wird die zuständige Leitstelle angeboten.

### Gekoppelte Geräte und Lagemonitor

- **Karte des Lagemonitors:** Die Kachel „Lagekarte“ zeigt jetzt die Gefahrenzonen und die gezeichneten Flächen der Einsatzabschnitte und aktualisiert sie live. Notizen und Namen der Abschnittsleitungen bleiben für den Monitor gesperrt.
- **Umbenannte Stelle:** Wird eine Stelle umbenannt, zeigt der Kopf des gekoppelten Geräts den neuen Namen sofort, ohne neue Anmeldung. Das gilt auch für den Seitenkopf der Betroffenen und den Absender von Meldungen.
- **Stab-Besetzung:** Geräte sehen die Stab-Besetzung in Aufträgen und Erinnerungen nur noch, wenn ihre Ansicht den Stab einschließt. Bisher sah zum Beispiel ein Gerät eines Einsatzabschnitts die Namen der Besetzung.

### Führung

- **Organigramm:** Der Kopf bleibt beim Laden nicht mehr auf „Leitung: lädt“ stehen, wenn der Mauszeiger über dem Organigramm liegt. Die Stabsstelle erscheint jetzt ebenfalls zuverlässig.

### Einsatztagebuch

- **Entwürfe bei Konflikt:** Bekommt ein Entwurf wegen eines Konflikts beim Speichern eine neue Kennung, wird zuerst die neue Fassung gespeichert und erst danach die alte entfernt. So geht bei einem Speicherfehler im Browser keine Fassung mehr verloren, und an der Erfassung steht weiterhin der Konflikt als Grund.

### Demo-Daten

- Der Zugführer „Max Mustermann“ ist jetzt Einsatzleiter der Führungsstelle; dazu gehört ein passender Eintrag im Einsatztagebuch.
- Die Demo-Daten enthalten die Einheiten-Vorlagen „Sanitätszug Musterstadt“ und „Rettungsstaffel“ als Untereinheit, mit Fahrzeugen und Stammbesetzung. Gibt es schon eine aktive Vorlage mit demselben Namen, wird sie mitbenutzt. Beim Entfernen der Demo-Daten werden die Vorlagen vor Personal und Fahrzeugen gelöscht.

### Anwenderdokumentation

- Neue oder überarbeitete Kapitel zu Meldebild und Kräftebaum, Einheiten-Vorlagen, Kommunikationsplan mit externen Stellen und Lagemonitor-Karte, jeweils mit aktualisierten Bildern.

## [1.0.0-alpha.123](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.122...v1.0.0-alpha.123) (2026-10-13)

### Wichtige Änderungen

- **Datenbank-Migration:** Beim Update wird die Datenbank automatisch erweitert, damit Lagemeldungen den Stand „gesehen“ mit Zeitpunkt und Person speichern können. Alle bereits vorhandenen Lagemeldungen gelten danach als gesehen und erscheinen nicht als neu.

### Meldungen

- **Neue Lagemeldungen sind erkennbar:** Eine übergebene Lagemeldung trägt die Marke „Neu“, bis jemand mit Schreibrecht im Modul sie als gesehen markiert. Dieser Stand gilt für alle Nutzer gleich, und es zählt die erste Kenntnisnahme.
- Jede Zeile hat den Knopf „Als gesehen markieren“, im Seitenkopf gibt es „Alle als gesehen markieren“. Bei einer gesehenen Meldung steht, wann und von wem sie als gesehen markiert wurde.
- Wird eine Lagemeldung mit geändertem Text erneut übergeben, gilt sie wieder als neu.
- Klappt das Markieren nicht, steht der Hinweis direkt an der betroffenen Zeile. Scheitert „Alle als gesehen markieren“, erscheint der Hinweis oben auf der Seite.

### Führung

- **Zähler für neue Lagemeldungen:** Das Modulmenü und die Kachel S2 auf der Stab-Seite zeigen die Zahl der neuen Lagemeldungen, beide mit demselben Wert wie die Liste. Ohne Freigabe für das Modul wird kein Zähler angezeigt.

### Einsatzübersicht

- **Kacheln bleiben beim Bedienen stehen:** Steht der Mauszeiger oder der Fokus in der Übersicht, springen neue Einsätze aus anderen Sitzungen nicht mehr zwischen die Kacheln. Eine Leiste meldet sie stattdessen, etwa „1 neuer Einsatz“ mit „anzeigen“. Die neuen Einsätze werden eingeordnet, sobald Zeiger und Fokus die Übersicht verlassen. „anzeigen“ setzt den Fokus auf die vorderste Kachel.
- Die Leiste verdeckt keine Kacheltitel. Passt die Übersicht ins Fenster, steht sie unter den Kacheln, sonst am unteren Fensterrand.
- Das Suchfeld taucht nicht mehr plötzlich auf und verschwindet nicht, während jemand darin tippt oder mit dem Zeiger über der Übersicht steht.

### Dokumentation

- Die Anwenderdokumentation zu den Lagemeldungen und zur Einsatzübersicht ist auf dem neuen Stand, die Bilder zu den Lagemeldungen sind neu erzeugt.

## [1.0.0-alpha.122](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.121...v1.0.0-alpha.122) (2026-10-13)

### Gekoppelte Geräte

- **Abschnittsgeräte quittieren Einsatzbefehle:** Das Tablet eines Einsatzabschnitts zeigt auf der Seite „Aufträge“ einen neuen Block „Einsatzbefehle“. Dort stehen die geltenden Fassungen der Einsatzbefehle, deren Verteiler einen Eintrag für diesen Abschnitt enthält. Das Gerät kann den Befehlstext öffnen, seinen Eintrag selbst quittieren und die Quittung wieder zurücknehmen. Das geht auch, wenn die Leitung die Quittung gesetzt hat.
- Entwürfe, überholte Fassungen und Einträge anderer Abschnitte sieht das Gerät nicht. An fremden Zeilen gibt es keinen Knopf zum Quittieren.
- Das Anwenderkapitel zum Abschnittsgerät beschreibt die Befehlsquittung und hat ein neues Bild dazu.

### Kräfte und Mittel

- **Ablösungen erscheinen ohne Neuladen:** Wird eine Ablösung vollzogen oder zurückgenommen, sehen andere Nutzer die Änderung an der Einheit und an ihren Personen jetzt sofort. Bisher sahen Nutzer, die nur Einheiten oder nur Personal sehen dürfen, die Änderung erst nach dem Neuladen der Seite.

## [1.0.0-alpha.121](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.120...v1.0.0-alpha.121) (2026-10-13)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Beim Start laufen zwei neue Migrationen.
  - Eine Migration fügt den Verteilern von Einsatzbefehlen Felder für die Quittung hinzu: Zeitpunkt und quittierende Person.
  - Eine zweite Migration entfernt die Spalte „Fortschritt“ aus den Einsatzabschnitten. **Die vorhandenen Fortschrittswerte werden gelöscht.** Seit einiger Zeit hat keine Ansicht sie mehr gezeigt.
- **Schnittstelle Einsatzabschnitte:** Abschnitte haben kein Feld „Fortschritt“ mehr. Ältere Clients, die den Wert noch senden, bekommen keinen Fehler. Der Wert wird verworfen.
- **Schnittstelle Informationstelefon:** Die Anrufliste kommt immer seitenweise. Neu sind ein Zähl-Endpunkt, der denselben Filter wie die Liste nutzt, und ein Abruf für einen einzelnen Anruf.
- **Schnittstelle Einsatzbefehle:** Neu sind Endpunkte, mit denen man den Empfang je Verteiler-Empfänger quittiert und die Quittung zurücknimmt. Die Befehlsliste enthält jetzt den Verteiler und zeigt, ob ein Befehl quittiert werden kann.
- **Neuer Lesepfad am Einsatz:** Ein neuer Endpunkt liefert die Modul-Vorgaben der Organisation, zu der der Einsatz gehört.

### Führung und Stab

- **Neue Stab-Seite als Übersicht:** Statt der Besetzungsliste zeigt die Seite sechs Kacheln für die Stabsfunktionen S1 bis S6. Am Handy stehen sie untereinander, auf größeren Bildschirmen in zwei oder drei Spalten.
- **Inhalt einer Kachel:**
  - die Besetzung und die Schaltfläche „Besetzung ändern“
  - eine gekürzte Zeile mit den Aufgaben des Sachgebiets, die Fundstelle bleibt sichtbar
  - alle Werkzeuge des Sachgebiets als gleich große Schaltflächen
- **Werkzeuge:** Die Begrenzung auf drei Werkzeuge je Kachel entfällt. Nachforderungen gibt es jetzt auch bei S1. S6 bietet Funkplan, Fernmeldeskizze, Sprechgruppen und Kommunikationsplan.
- **Gesperrte Werkzeuge:** Ein gesperrtes Werkzeug bleibt sichtbar und nennt den Grund. Ausgeblendete Werkzeuge fehlen. Das gilt für Module und Unterseiten gleich.
- **Zahl je Werkzeug:** Jedes Werkzeug zeigt eine Zahl aus seiner eigenen Quelle:
  - die Modulzähler wie im Modulmenü
  - überfällige Aufträge, als Warnung hervorgehoben
  - offene Presseanfragen
  - Lücken im Funkplan

  Fehlt die Quelle, steht „—“ mit Grund. Ist ohne Netz kein Stand vorhanden, steht „nicht geladen“ statt einer endlosen Ladeanzeige.
- **Besetzungsstand:** Der Seitenkopf zeigt, wie viele Funktionen besetzt sind („n/6 besetzt“).
- **Checkliste Arbeitsaufnahme:** Sind beim Öffnen alle sieben Punkte erledigt, ist die Checkliste eingeklappt und zeigt „7/7 erledigt“. Nach dem letzten Haken klappt sie nicht sofort ein. Nimmt man einen Haken im eingeklappten Zustand zurück, klappt sie wieder auf.
- **Funkplan:** Das Paneel „Lücken“ zeigt die Zahl der Lücken in seinem Kopf.

### Aufträge und Befehle

- **Quittung je Verteiler-Empfänger:** Jeder Empfänger im Verteiler eines Einsatzbefehls kann den Empfang quittieren. Die Quittung lässt sich auch zurücknehmen.
  - Quittiert wird ohne Rückfrage. Der Hinweis danach bietet „Rückgängig“.
  - Jede Quittung schreibt einen Eintrag ins Einsatztagebuch. Der Eintrag nennt den Empfänger als Absender sowie die Fassung und die Nummer des Freigabe-Eintrags.
- **Nur die gültige Fassung:** Quittieren kann man nur die zuletzt freigegebene Fassung eines Befehls. Wird ein Befehl fortgeschrieben, übernimmt die neue Fassung keine Quittungen.
- **Befehlskarte und Detail:** Die Karte nennt den Verteiler und zählt bei freigegebenen Befehlen die Quittungen. Das Detail zeigt den Verteiler zusammen mit dem Quittungsstand.
- **Empfängerfilter:** Der Filter nach Empfänger steht jetzt im Reiter Aufträge und im Reiter Einsatzbefehle.

### Kommunikation und Presse

- **Informationstelefon für viele Anrufe:** Das Anrufprotokoll lädt die Anrufe seitenweise. Mit „Ältere laden“ holt man weitere.
  - Kennzahlen und die Aufteilung „Nach Anliegen“ zählt der Server. Sie stimmen deshalb auch, wenn nicht alle Anrufe geladen sind.
  - Medienlage und Presseseite nutzen dieselbe Zählung.
- **Deeplinks auf einen Anruf:** Ein Link öffnet den Anruf zuverlässig, auch aus der Ansicht „offene Rückrufe“.
- **Ältere Seiten nachladen:** Während man ältere Anrufe nachlädt, rutschen neue Anrufe anderer Nutzer nicht mehr unbemerkt in die Ansicht.

### Einsatzabschnitte und Überblick

- Der Fortschritt eines Einsatzabschnitts ist ganz entfernt, auch aus Demo-Daten, Import und Schwärzung. In der Anwenderdokumentation sind die Kapitel „Einsatzabschnitt“ und „Überblick“ entsprechend korrigiert.

### Verwaltung

- **Editor „Module“:** Eine Einsatzleitung sieht jetzt auch ohne Rolle in der Organisation, welche Vorgaben die Organisation macht. Dazu gehören der Rollen-Hinweis und die Ausblendung durch die Organisation, auch wenn ein eigener Wert gesetzt ist.
- **Wer die Vorgaben lesen darf:** Wer im Einsatz mitarbeitet oder zur Organisation des Einsatzes gehört. System-Admins fremder Organisationen ohne Mitgliedschaft und gekoppelte Geräte haben keinen Zugriff.
- Ändert die Verwaltung eine Modul-Vorgabe, übernehmen alle Einsätze sie.

### Dokumentation

- Die Anwenderdokumentation ist für die neue Stab-Seite, die Quittung von Einsatzbefehlen und das Informationstelefon ergänzt. Die Bilder der betroffenen Kapitel sind neu erzeugt.

## [1.0.0-alpha.120](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.119...v1.0.0-alpha.120) (2026-10-13)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Dieses Release spielt zwei Migrationen ein. Beim ersten Start werden sie automatisch angewendet.
  - Die Einstellungen der Organisation je Modul haben jetzt auch eine Sichtbarkeit. Die Sichtbarkeit am Einsatz kann jetzt leer sein; leer heißt, der Einsatz übernimmt die Vorgabe der Organisation. Hatte ein Einsatz ein Modul gespeichert auf „sichtbar“, übernimmt er danach die Vorgabe der Organisation. Ein ausgeblendetes Modul bleibt ausgeblendet.
  - Das neue Modul „Fernmeldewesen“ übernimmt aus dem Stab nur die Rollen-Vorgabe, nicht die Ausblendung. **Wer den Stab ausgeblendet hat, sieht das Fernmeldewesen nach dem Update wieder.**
- **Schnittstelle der Modul-Einstellungen:** Die Organisations-Vorgaben liefern je Modul jetzt die benötigte Rolle und die Sichtbarkeit. Beim Speichern ist die Sichtbarkeit optional; fehlt sie, bleibt der Wert unverändert. Am Einsatz bedeutet eine leere Sichtbarkeit „von der Organisation übernehmen“. Module, die man nicht ausblenden kann, lehnt der Server auf jeder Ebene ab.
- **Neue Adressen in der Oberfläche:** Funkplan, Fernmeldeskizze, Sprechgruppen und Kommunikationsplan liegen jetzt unter „Fernmeldewesen“ statt unter „Stab“. Alte Lesezeichen leiten weiter. Die Pfade der Programmierschnittstelle bleiben gleich.

### Kommunikation

- **Fernmeldewesen ist ein eigenes Modul** (Kategorie Kommunikation) mit eigener Freigabe. Funkplan, Fernmeldeskizze, Sprechgruppen und Kommunikationsplan erreichen Sie dort über Reiter. So kann z. B. ein ELW 1 ohne Stab funken, Sprechgruppen planen und den Kommunikationsplan pflegen, auch wenn der Stab ausgeblendet ist.
- Ob die Skizze angefügt werden kann, ob der Lagebericht Inhalte übernimmt, der Offline-Betrieb, die Sprungpalette und die S6-Zeile auf der Stab-Seite richten sich nach der Freigabe des Fernmeldewesens.
- In der Besetzung des Stabs zeigt die S6-Zeile „—“ mit einer Begründung, wenn das Fernmeldewesen nicht verfügbar ist.
- Das Modul hat ein eigenes Symbol (Funkmast). Die Anwenderdokumentation und ihre Bilder sind aktualisiert.

### Verwaltung

- **Module für alle Einsätze ausblenden:** Das Paneel „Rollen-Vorgabe je Modul“ heißt jetzt „Module für alle Einsätze“ und hat die neue Spalte „Sichtbar“. Eine Vorgabe der Organisation gilt auch für laufende Einsätze.
- **Ein Einsatz kann die Vorgabe überstimmen:** Im Editor „Module“ zeigt der Schalter, was am Einsatz tatsächlich gilt. Darunter steht, woher der Wert kommt, z. B. „Vorgabe der Organisation: ausgeblendet“. Ein am Einsatz gesetzter Wert lässt sich mit „Vorgabe übernehmen“ zurücksetzen.
- Ein schneller zweiter Klick kann eine eben gesetzte Ausblendung nicht mehr aus Versehen aufheben. Eine Zeile bleibt gesperrt, bis die neuen Daten geladen sind.

### Kräfte und Mittel

Mehr Änderungen erscheinen jetzt bei allen Nutzern sofort, ohne die Seite neu zu laden:

- **Personal:** Wird eine Kraft entlassen, aktualisieren sich die Stärke ihrer UHS und der zugehörige Schaden. Eine geänderte Stärke-Position aktualisiert die Einheit und die UHS.
- **Fahrzeuge:** Wird ein Fahrzeug entfernt, aktualisieren sich seine Einheit, die bisherige Besatzung und der Bereitstellungsraum, in dem es stand. Ein Statuswechsel aktualisiert die Einheit und ihren Status. Zwei Statuswechsel zur gleichen Zeit verschlucken keinen ETB-Eintrag und keinen Zeitachsen-Eintrag mehr.
- **Material:** Entfernen und Ändern aktualisieren die Einheit und die UHS, an der das Material steht. Wird es an eine andere UHS verlegt, aktualisieren sich die alte und die neue UHS.
- **Zeitachse der Personen:** Ändert sich der Status eines Fahrzeugs oder einer Einheit, erscheint der neue Eintrag sofort in der Zeitachse der betroffenen Personen. Das gilt auch für Nutzer, die nur das Recht für Personal haben.

### Betrieb und Installation

- **Prüfung der Verschlüsselung im Docker-Container:** Ist der Host vollständig verschlüsselt, erkennt die Prüfung jetzt auch dessen Swap-Partition und die Quelle eines btrfs-Mounts. Bisher meldete die Verwaltung hier fälschlich „Verschlüsselung unbekannt“. Eine Swap-Datei des Hosts bleibt im Container weiterhin „unbekannt“.

## [1.0.0-alpha.119](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.118...v1.0.0-alpha.119) (2026-10-13)

### Kräfte und Mittel

- **Entlassene Personen verschwinden sofort aus Einheiten und Abschnitten:** Wenn eine Person entlassen wird, sehen jetzt alle, die die betroffenen Einheiten oder Abschnitte geöffnet haben, die Änderung sofort. Das betrifft Führer, Abschnittsleiter und die Mitgliederliste der Einheit. Bisher kam die Änderung nur bei Nutzern mit Zugriff auf das Personal oder die Lagekarte sofort an. Alle anderen sahen bis zum Neuladen der Seite noch den alten Stand.

## [1.0.0-alpha.118](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.117...v1.0.0-alpha.118) (2026-10-13)

### Wichtige Änderungen

- **Die Lagebesprechung ist jetzt ein eigenes Einsatzmodul.** Sie steht unter Führung, hat eine eigene Freigabe und hängt nicht mehr am Stab.
- **Datenbank-Migration beim Update:** Für die Lagebesprechung gilt zunächst dieselbe Rollen-Vorgabe wie für den Stab. Wer den Stab für eine Rolle ausgeblendet hatte, sieht die Lagebesprechung nach dem Update wieder. Die Sichtbarkeit sollte danach geprüft und bei Bedarf neu eingestellt werden.
- **Geänderte Schnittstelle:** Die bisherigen Stab-Pfade für die Lagebesprechung gibt es nicht mehr. Das Modul hat eigene Endpunkte für Stand, Termin, Verlauf und Abschluss sowie ein eigenes Live-Ereignis. Wer den Termin über die Einsatzkopf-Daten setzen will, bekommt jetzt einen Fehler (400) zurück. Eigene Anbindungen müssen angepasst werden.
- **Eine Terminänderung schreibt keinen Eintrag mehr ins Einsatztagebuch.**

### Führung

- Die neue Seite „Lagebesprechung“ fasst Termin, Vorbereitung, Abschluss und Verlauf zusammen. Der Termin lässt sich über eine Schnellwahl setzen.
- Das Löschkreuz am Feld „Termin wählen“ entfernt den Termin.
- Die Stab-Seite zeigt den Termin der Lagebesprechung in einer eigenen Zeile mit Sprung zur Seite Lagebesprechung. Ist die Lagebesprechung gesperrt, bleiben die Zeile und die Markierung trotzdem sichtbar.
- Der Termin wird nicht mehr in den Einsatzdaten gepflegt, sondern nur noch im Modul Lagebesprechung.
- Überblick, Sprungpalette, Lagebericht und Einsatzbericht greifen jetzt auf das neue Modul zu.

### Hilfe und Dokumentation

- Die Anwenderhilfe hat ein eigenes Kapitel zur Lagebesprechung. Die Kapitel Stab und Einsatzdaten sind angepasst, die Bilder wurden neu erstellt.

## [1.0.0-alpha.117](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.116...v1.0.0-alpha.117) (2026-10-13)

### Wichtige Änderungen

- **Datenbankmigration:** Eine neue Migration legt Tabellen für den Verteiler von Befehlen und Lageberichten an. Bestehende Daten bleiben unverändert.
- **Schnittstelle:** Befehle und Lageberichte haben ein neues Feld „Verteiler“. Beim Speichern ersetzt es den bisherigen Verteiler vollständig. Einsatzliste und Einsatzdetail liefern jetzt auch den Einsatzleiter mit. Gekoppelte Geräte wie Lagemonitor oder Verpflegung erhalten dieses Feld nicht.

### Aufträge, Befehle und Lageberichte

- **Verteiler an Befehl und Lagebericht:** Befehlsentwurf und Lageberichtsentwurf haben ein Feld „Verteiler“.
  - Empfänger können Abschnitte, Einheiten, Führungsfunktionen und Freitext sein. Funktionen werden mit ihrer aktuellen Besetzung vorgeschlagen.
  - Externe Stellen tragen Sie als eigene Zeilen mit Kategorie und Bezeichnung ein.
  - Ein Verteiler hat höchstens 50 Empfänger. Ein Freitext-Eintrag darf bis zu 200 Zeichen lang sein. Zu lange Angaben werden nicht gekürzt, sondern markiert.
  - Der Druckkopf nennt den Verteiler, im Entwurf auch mit noch nicht gespeicherten Änderungen.
  - Bei der Freigabe stehen die Empfänger im Einsatztagebuch als Adressaten und in einem eigenen Abschnitt „Verteiler“.
  - Wird ein Dokument fortgeschrieben, übernimmt die neue Fassung den Verteiler.
- **Einzelauftrag drucken:** Im Detail eines Auftrags führt „Druckansicht“ zu einem eigenen Druckblatt. Der Knopf erscheint auch ohne Schreibrecht. Das Blatt hat drei Teile:
  - den Auftrag in der Reihenfolge nach FwDV 100,
  - die Quittung je Empfänger,
  - die Bearbeitung mit Zeitpunkten.

  Die Ansicht zeigt einen festen Stand, den Sie mit „Neu laden“ erneuern. Gedruckt werden kann erst, wenn dieser Stand geladen ist.

### Stab

- **Arbeitsseiten des Stabs im Modulmenü:** Pressearbeit, Informationstelefon, Funkplan, Fernmeldeskizze und Kommunikationsplan stehen als Sprungmarken unter „Stab“, nach Sachgebiet geordnet. Sperre und Sichtbarkeit richten sich nach dem Stab.
- **Sprungpalette:** Alle Sprungmarken stehen in der neuen Gruppe „Ansichten“ und lassen sich über Schlagworte finden, zum Beispiel findet „funk“ den Funkplan. Sie erscheinen nur, wenn das Zielmodul freigegeben ist.
- **Schnellaktion „Anruf erfassen“:** Sie öffnet das Informationstelefon und setzt den Cursor direkt in das Feld „Anliegen“.

### Einsatzübersicht und Kommunikationsplan

- **Einsatzleiter auf einen Blick:** Jede Einsatzkachel zeigt „EL …“ oder „EL nicht erfasst“, bei aktiven wie bei abgeschlossenen Einsätzen.
- Im Kommunikationsplan steht in der Zeile „Führungsstelle“ nach dem Rufnamen der Einsatzleiter oder der Hinweis „Einsatzleiter nicht erfasst“. Das gilt am Bildschirm und im Druck.

### Einsatzabschnitte

- Ein verschobener Abschnitt lässt sich in der Gliederung wieder ziehen. Bisher reagierte sein Griff nach dem Umhängen nicht mehr. Der Griff markiert außerdem keinen Text mehr, auch nicht bei langem Druck auf dem Tablet.

### Druck

- In Druckblättern brechen lange Wörter ohne Trennstelle jetzt um, statt die Seite zu verbreitern. Das wirkt auch auf dem Handy und im Einsatzbericht.

### Anwenderdokumentation

- Neue oder überarbeitete Abschnitte gibt es in den Kapiteln Aufträge und Befehle, Lageberichte, Drucken und Export, Stab, Einsatz-Oberfläche, Funkplan, Presse/Infotelefon, Einsatzliste und Kommunikationsplan. Die zugehörigen Bilder wurden neu aufgenommen.

## [1.0.0-alpha.116](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.115...v1.0.0-alpha.116) (2026-10-12)

### Wichtige Änderungen

- **Datenbankmigration:** Beim Start wird eine neue Datenbankmigration eingespielt. Sie legt fest, welche Einheiten ein Auftragseintrag im Einsatztagebuch betrifft. Bestehende Einträge erhalten dabei die Einheiten, die heute als Empfänger eingetragen sind.

### Einsatztagebuch

- **Einheitenfilter bei Aufträgen:** Der Filter „Einheit“ ordnet Auftragseinträge jetzt den Einheiten zu, die beim Schreiben des Eintrags Empfänger waren. Wurden die Empfänger eines Auftrags vor der ersten Quittung berichtigt, erscheint die ursprüngliche Anordnung weiter bei der alten Einheit. Bisher wanderte sie zum neuen Empfänger. Der Eintrag über die geänderten Empfänger erscheint bei der alten und bei der neuen Einheit.

### Aufträge und Meldungen

- **Meldung erneut als Auftrag erteilen:** Wurde der Auftrag zu einer Meldung aufgehoben, lässt sich aus der Meldung wieder ein Auftrag erteilen. Die Meldungskarte zeigt dann „Auftrag aufgehoben“ und bietet wieder „Auftrag erteilen“ an. Der alte Auftrag bleibt im Einsatztagebuch und in der Ansicht der abgeschlossenen Aufträge nachvollziehbar. Die Meldungsansicht aktualisiert sich live, sobald ein zugehöriger Auftrag aufgehoben wird.
- **Berichtigen von Aufträgen:**
  - Werden dieselben Empfänger nur umsortiert, gilt das nicht mehr als Änderung. Es entsteht auch kein überflüssiger Eintrag „Empfänger … (vorher …)“ mehr im Einsatztagebuch.
  - Bisher scheiterte das Berichtigen eines anderen Felds mit einem Fehler, wenn das Ziel eines vorhandenen Empfängers inzwischen aufgelöst war. Das ist behoben. Nur neu hinzukommende Empfänger werden geprüft.
  - Mehrere Empfänger mit aufgelöstem Ziel zählen beim Berichtigen nur einmal.
  - Ist ein Empfänger-Abschnitt oder eine Empfänger-Einheit aufgelöst, ist das Empfängerfeld im Formular gesperrt. Bisher erschien dort ein fehlerhafter Eintrag, der beim nächsten Speichern falsch übernommen werden konnte.

### Führung

- **Entlassene Personen in Führungsfunktionen:** Wird der Einsatzleiter oder eine Person aus der Stab-Besetzung entlassen, zeigen Führungsstelle und Stab den Hinweis „nicht mehr disponiert“ sofort live an. Das gilt auch für Nutzer ohne Zugriff auf das Personal, etwa Beobachter.

## [1.0.0-alpha.115](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.114...v1.0.0-alpha.115) (2026-10-12)

### Aufträge und Befehle

- **Neue Ansicht mit Liste und Detailbereich:** Beide Reiter („Einzelaufträge“ und „Einsatzbefehle“) haben jetzt denselben Aufbau. Auf breiten Bildschirmen steht links die Liste und rechts das Detail. Das Detail bleibt beim Scrollen unter dem Kopfbereich stehen. Auf schmalen Geräten klappt das Detail direkt unter der gewählten Karte auf.
- **Handlungen nur noch im Detail:** Quittieren, Vollzug melden, Abnehmen, Berichtigen und Aufheben macht man jetzt im Detail des gewählten Auftrags. Die Karten in der Liste haben keine Knöpfe mehr. Auch Rückgängig und Fehlermeldungen erscheinen im Detail. Die Karten in der Geräteansicht bleiben bedienbar wie bisher.
- **Detail eines Auftrags:** Das Detail zeigt die Handlungen unter dem Auftragstext, die Empfänger, die Felder nach FwDV 100 und den Verlauf. Im Verlauf steht auch, wenn ein Auftrag aufgehoben wurde. Nach einer Handlung zeigt das Detail sofort den neuen Stand: Nach „Vollzug melden“ steht zum Beispiel „Abnehmen“ bereit.
- **„Auftrag erteilen“ als Dialog:** Ein neuer Auftrag wird in einem Dialog erteilt, auch als Serie. „Berichtigen“ öffnet denselben Dialog mit dem bestehenden Auftrag.
- **Übersichtliche Auftragsliste:** Im Bereich „Offen“ sind die Aufträge nach Fälligkeit gruppiert. Im Bereich „Abgeschlossen“ lassen sich ältere Aufträge nachladen. Ein Auftrag, der über einen Link geöffnet wurde, steht oben in der Liste. Bevor die ersten Daten da sind, zeigt die Liste keine irreführenden Anzahlen wie „Offen (0)“ mehr.
- **Suche über alle Aufträge:** Die Suche findet Aufträge über die Kennung (#n), den Auftragstext und die Empfänger. Sie findet auch abgeschlossene Aufträge, die noch nicht nachgeladen sind, und die Kennzahlen berücksichtigen die Suche ebenfalls. Aufträge aus sehr frühen Versionen haben keine Nummer und lassen sich deshalb nicht über die Kennung finden. Wer einen Link zu einem Auftrag öffnet, sieht die Liste ohne gesetzte Filter und Suchbegriffe.
- **Einsatzbefehle direkt im Detail lesen und bearbeiten:** Die Befehlsliste ist in „Entwürfe“ und „Freigegeben“ geteilt. Gibt es einen Entwurf, öffnet sich zuerst „Entwürfe“. Die Suche durchsucht Titel und Schema. Jede Karte zeigt den Zeitstand und die Versionsnummer. Im Detail lässt sich ein Befehl lesen, freigeben und fortschreiben. Die Vollansicht bleibt für das Entwerfen, den Druck und Links erreichbar. Auf dem Weg zurück aus der Vollansicht bleibt der Befehl in der Liste ausgewählt.
- **Bedienung im Einsatz:**
  - Ein Klick in das aufgeklappte Detail klappt es nicht mehr versehentlich zu.
  - Ein Auftrag, der nach einer Handlung aus der Liste fällt, bleibt an seiner Stelle sichtbar und zeigt den neuen Stand.
  - Ein über einen Link angesprungener Eintrag ist farblich klar von der eigenen Auswahl zu unterscheiden.
  - Auf breiten Bildschirmen führt ein Link „Zum Detail“ von der gewählten Karte per Tastatur ins Detail.
  - Liste, Detail und Sprunglinks sind groß genug, um sie auf schmalen Geräten auch mit Handschuhen zu treffen.
- **Live-Aktualisierung:** Kommen neue Einträge an, bleibt die Liste ruhig, solange man darin arbeitet. Bei Änderungen in Echtzeit wird nur die betroffene Karte neu angezeigt.

### Anwenderdokumentation

- Das Kapitel „Aufträge und Befehle“ ist neu geschrieben, mit neuen Bildern. Es beschreibt: Auftrag im Dialog erteilen, Karte wählen und im Detail quittieren, Vollzug melden und abnehmen, Befehl im Detail lesen, Suche.
- „Einen Einsatzbefehl lesen“ (für alle Rollen) und „Einen Einsatzbefehl freigeben und fortschreiben“ (für Einsatzleitung und Führungspersonal) sind jetzt getrennte Abschnitte.

## [1.0.0-alpha.114](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.113...v1.0.0-alpha.114) (2026-10-12)

### Wichtige Änderungen

- **Datenbankmigration:** Aufträge haben ein neues Feld „Weg“. Die Datenbank wird beim ersten Start der neuen Version angepasst. Bestehende Aufträge bleiben unverändert.
- **Befehlsvorlage „Einzelauftrag (EA/ZMW)“:** Für neue Befehlsentwürfe steht sie nicht mehr zur Auswahl. Einzelaufträge erteilen Sie jetzt als Auftrag. Bestehende Befehle mit dieser Vorlage können Sie weiterhin lesen, bearbeiten, freigeben und fortschreiben.

### Aufträge und Befehle

- **Auftragsschema nach FwDV 100:** Formular und Auftragskarte folgen jetzt der Reihenfolge Einheit – Auftrag – Mittel – Ziel – Weg, dazu die Zeit.
- **Empfänger zuerst:** Beim Erteilen steht der Cursor sofort im Feld für den Empfänger. Auch nach „Speichern und nächste“ springt er wieder dorthin.
- **Übersichtlicheres Formular:** Sichtbar sind nur Empfänger, Auftrag, Priorität und Frist. Mittel, Ziel, Weg und Zeit stehen im aufklappbaren Bereich „Ausführung“, alles Übrige unter „Weitere Angaben“. Ist eine Eingabe in einem zugeklappten Bereich fehlerhaft, öffnet sich dieser Bereich von selbst.
- **Neues Feld „Weg“:** Sie können den Anfahrts- oder Marschweg angeben, auf allen Wegen, auf denen ein Auftrag entsteht. Beim Berichtigen eines Auftrags lässt sich auch der Weg ändern.
- **Klarere Bezeichnungen:** „Ort / Wo“ heißt jetzt „Ziel / Ort“, auch beim Berichtigen. „Absicht“ ist ein eigenes Feld.
- **Richtung „Extern“ bleibt erkennbar:** Übernehmen Sie mit „Werte behalten“ die Angaben in den nächsten Auftrag, zeigt der zugeklappte Bereich „Weitere Angaben · Richtung: Extern“. So geht kein Folgeauftrag unbemerkt nach außen.

### Dokumentation

- Das Handbuchkapitel zu Aufträgen und Befehlen beschreibt das neue Schema und den Weg. Es nennt FwDV 100 als Grundlage und hat neue Abbildungen im hellen und dunklen Design.

## [1.0.0-alpha.113](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.112...v1.0.0-alpha.113) (2026-10-12)

### Wichtige Änderungen

- **Datenbankmigration:** Aufträge haben neue Felder für Zeitpunkt, Person und Grund einer Aufhebung.
- **Neuer Auftragsstatus „Aufgehoben“:** Schnittstellen, die den Bearbeitungsstatus eines Auftrags auswerten, müssen diesen Wert kennen. Ein aufgehobener Auftrag gilt als abgeschlossen. Er zählt nie als offen und nie als überfällig.
- **Neue Schnittstellen:** Mit der einen wird ein Auftrag aufgehoben, mit der anderen berichtigt. Neu ist auch die Angabe am Auftrag, ob er noch berichtigt werden kann. Abschnittsgeräte können keine der beiden Schnittstellen nutzen.

### Aufträge und Befehle

- **Erteilten Auftrag aufheben:** An der Auftragskarte gibt es den roten Knopf „Auftrag aufheben“. Bei drei oder mehr Aktionen steht er im Menü. Ein Dialog fragt nach dem Grund, der Pflicht ist und bis zu 2 000 Zeichen lang sein darf. Die Aufhebung lässt sich nicht rückgängig machen. Bereits abgenommene oder schon aufgehobene Aufträge lassen sich nicht aufheben.
- **Aufgehobene Aufträge:** Die Karte zeigt Zeitpunkt, Person und Grund der Aufhebung. Quittung, Vollzugsmeldung und Abnahme nimmt ein aufgehobener Auftrag nicht mehr an. Das gilt auch, wenn jemand gleichzeitig aufhebt und meldet.
- **Auftrag vor der ersten Quittung berichtigen:** „Berichtigen“ öffnet das Auftragsformular mit den bisherigen Werten. Auftragstext, Empfänger, Priorität, Frist und Befehlsschema lassen sich ändern, und nur geänderte Felder werden übernommen. Hat ein Empfänger quittiert, ist „Berichtigen“ gesperrt und zeigt den Grund dafür. Empfänger, die das Formular nicht darstellen kann, stehen gesperrt im Formular.
- **Darstellung und Zählung:** Der Status „Aufgehoben“ erscheint bei den abgeschlossenen Aufträgen in neutraler Farbe und nicht wie ein erledigter Auftrag. In der Bilanz der Abschnitte im Überblick zählen aufgehobene Aufträge nicht mit.
- **Erinnerung „Quittierfrist“:** Beim Aufheben wird die Erinnerung geschlossen. Beim Berichtigen folgt sie der geänderten Frist.

### Einsatztagebuch

- Wird ein Auftrag aufgehoben, steht automatisch die Anordnung „Auftrag #N aufgehoben: <Grund>“ im Einsatztagebuch. Das gilt auch, wenn der automatische ETB-Eintrag sonst abgeschaltet ist.
- Eine Berichtigung schreibt die Anordnung „Auftrag #N geändert: …“ mit neuem und altem Wert ins Einsatztagebuch. Bei geänderten Feldern des Befehlsschemas steht nur der Feldname im Eintrag. Ohne echte Änderung entsteht kein Eintrag.

### Dokumentation

- Das Kapitel „Aufträge und Befehle“ beschreibt jetzt, wie man einen Auftrag berichtigt oder aufhebt und was dabei mit der Erinnerung und dem Einsatztagebuch passiert. Neue Bilder in hellem und dunklem Design zeigen die Auftragsliste und den Dialog „Auftrag aufheben“.

## [1.0.0-alpha.112](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.111...v1.0.0-alpha.112) (2026-10-12)

### Betrieb und Installation

- **Releases erscheinen wieder regulär:** Seit Version 1.0.0-alpha.110 blieben Releases als Entwurf liegen, weil der Bau für macOS (Apple Silicon) abbrach. Der Fehler ist behoben, die Pakete für alle Plattformen werden wieder veröffentlicht.
- **Bilder im HEIC-Format:** Die Komponente, die HEIC-Fotos öffnet (etwa von iPhones), ist auf eine neuere Fassung gehoben. Die mitgelieferten Lizenz- und Quellenhinweise sind daran angepasst.
- **Neuere Fremdkomponenten:** Die Kartendarstellung, die Zeichenwerkzeuge der Lagekarte, die Desktop-Anwendung samt Update-Funktion und die Serverbasis nutzen jetzt neuere Fassungen ihrer Bibliotheken.

## [1.0.0-alpha.111](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.110...v1.0.0-alpha.111) (2026-10-12)

### Wichtige Änderungen

- **Koordinaten des Einsatzorts werden geprüft:** Beim Anlegen und Ändern eines Einsatzes nimmt der Server die Koordinate nur noch als vollständiges Paar an. Fehlt ein Wert, antwortet er mit 422, liegt ein Wert außerhalb des gültigen Bereichs, mit 400. Bisher wurde jeder Wert ungeprüft gespeichert. Der Einsatzort selbst darf höchstens 500 Zeichen lang sein.
- **Neue Felder beim Anlegen eines Einsatzes:** Die Schnittstelle zum Anlegen nimmt jetzt auch den Einsatzort und dessen Koordinate an.
- **Andere Berechtigung für die Ortssuche im Einsatz:** Die Adresssuche im Einsatz verlangt jetzt das Recht auf die Einsatzdaten statt auf die Lagekarte. Für das Anlegen eines Einsatzes gibt es zusätzlich eine Ortssuche auf Ebene der Organisation. Sie steht Admins und Führungskräften zur Verfügung und nutzt den Geocoder der eigenen Organisation.
- **Einsatzdaten ohne Vollformular:** Die Schaltfläche „Bearbeiten“ mit dem großen Formular gibt es nicht mehr. Jede Angabe wird direkt an ihrem Wert bearbeitet.

### Einsatzdaten

- **Neue Gliederung:** Die Angaben stehen in den Paneelen „Einsatz“, „Einsatzort“, „Erstmeldung“ und „Eigene Führungsstelle“. Auf breiten Bildschirmen stehen sie zweispaltig, jede Angabe genau einmal.
- **Kennungen im Seitenkopf:** Einsatznummer und Leitstellen-Nummer stehen jetzt oben im Seitenkopf. Den Klappbereich „Technische Angaben“ gibt es nicht mehr.
- **Bezeichnung und Koordinate direkt bearbeiten:** Beide sind jetzt eigene Zeilen. Eine unlesbare Koordinate wird nicht gespeichert. Das Feld ist dann als fehlerhaft markiert, nennt den Grund auch für Screenreader und behält den Fokus.
- **Zugriff in den Einstellungen:** Die Mitgliederverwaltung ist aus den Einsatzdaten in die Einsatz-Einstellungen unter „Zugriff“ umgezogen. Die Einsatzleitung erreicht sie über „Zugriff verwalten“. Alle anderen sehen dort „Nur Ansicht · nur Einsatzleitung“. Die Rechte selbst sind unverändert.
- **Schnellaktion „Mitglied aufnehmen“:** In einem laufenden Einsatz bietet die Sprungpalette der Einsatzleitung „Mitglied aufnehmen“ an. Die Aktion öffnet direkt die Personenauswahl.

### Einsatzort und Ortssuche

- **Paneel „Einsatzort“:** Adresse und Koordinate werden gemeinsam gepflegt.
  - Die Adresssuche startet mit Enter oder mit „Ort suchen“, nie schon beim Tippen.
  - Die Trefferliste zeigt eine Kurzadresse („Straße Nr, PLZ Ort“).
  - Ein gewählter Treffer übernimmt Adresse und Koordinate in einem Schritt. Wird der Text danach von Hand geändert, entfällt die Koordinate.
- **Kartenausschnitt:** Unter der Adresse zeigt eine kleine Karte den Ort mit einer Nadel. Ohne Koordinate steht dort „Nicht verortet“. Mit Lagekarten-Recht springt „Auf Lagekarte zeigen ↗“ direkt zum Ort auf der Lagekarte.
- **Einsatzort beim Anlegen:** Der Dialog „Neuen Einsatz anlegen“ hat ein optionales Feld für den Einsatzort. Es bietet dieselbe Suche, und ein kleiner Kartenausschnitt bestätigt den gewählten Ort.
- Die Suche im Einsatz bevorzugt Treffer in der Umgebung des Einsatzorts. Ohne Netz ist sie gesperrt.
- Bedienung: Escape schließt zuerst nur die offene Trefferliste. Nach der Wahl eines Treffers kehrt der Fokus ins Feld zurück. Auf schmalen Handy-Bildschirmen läuft die Trefferzeile nicht mehr über den Rand.
- Die Kopfleiste des Einsatzes zeigt den Einsatzort nur noch an. Bearbeitet wird er im Paneel.

### Führung – Einsatzabschnitte

- **Bearbeiten direkt in der Ansicht:** Jede Angabe eines Abschnitts wird an ihrem Wert bearbeitet. Gespeichert wird nur das geänderte Feld, so überschreibt eine Änderung nicht mehr, was ein anderer Arbeitsplatz inzwischen geändert hat.
- **Lagezustand per Segmentleiste:** Der Lagezustand wechselt mit einem Klick. Eine Wahl während einer noch laufenden Speicherung geht nicht mehr verloren.
- **Abschnitt anlegen:** Ein kurzer Dialog mit drei Feldern ersetzt das lange Formular. Danach ist der neue Abschnitt im Detail ausgewählt.
- **Auflösen** geht jetzt über „Weitere Aktionen“, mit Rückfrage. Der Abschnitt verschwindet sofort aus der Ansicht.
- Die Zeile „Über-Abschnitt“ entfällt. Ein Abschnitt wird stattdessen durch Ziehen umgehängt.
- Leere Angaben wie Leiter, Kommunikationsmittel oder Erreichbarkeit zeigen einen Platzhalter.
- **Fortschritt entfernt:** Detail, Sprungpalette, Funktionsansicht und Führungsüberblick zeigen keinen Fortschritt mehr. Bereits gespeicherte Werte bleiben erhalten.

### Dokumentation

- Die Anwenderkapitel zu Einsatzdaten, Einsatz anlegen, Rechten im Einsatz, Einstellungen und Einsatzabschnitten beschreiben die neuen Abläufe. Die Bilder wurden neu aufgenommen.

## [1.0.0-alpha.110](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.109...v1.0.0-alpha.110) (2026-10-11)

### Wichtige Änderungen

- **Datenbank-Migrationen:** Beim ersten Start nach dem Update werden mehrere Migrationen eingespielt:
  - Die Tabelle der freien Lagekarten-Zeichen wird umgebaut und erhält eine neue Zeichenbeschreibung. Vorhandene Zeichen bleiben erhalten.
  - Die eigene Führungsstelle erhält Felder für Art, Bezeichnung, Standort und Einsatzleiter.
  - Für den neuen Katalog „Externe Stellen“ kommt eine eigene Tabelle hinzu.
- **Schnittstelle für freie Lagekarten-Zeichen:** Neue Zeichen werden als Zeichenbeschreibung gespeichert. Clients mit dem alten Format (Grundzeichen mit Zusätzen) werden während des Übergangs weiter angenommen. Eine Anfrage, die beide Formen oder keine davon enthält, wird abgelehnt. In der Antwort sind Zeichenbeschreibung und Grundzeichen jetzt optional.
- **Meldende Stelle begrenzt:** Beim Ändern eines Einsatzes wird eine meldende Stelle mit mehr als 200 Zeichen abgelehnt. Längere Einträge, die schon gespeichert sind, bleiben stehen.
- **Neue Schnittstelle für externe Stellen:** Alle angemeldeten Nutzer der Organisation können externe Stellen lesen. Nur Administratoren können sie anlegen und ändern. Löschen ist nicht vorgesehen.
- **Zuletzt verwendete Zeichen:** Die Liste der zuletzt verwendeten Zeichen wird im Browser in ein neues Format übernommen. Zeichen, die sich nicht übersetzen lassen, fallen aus der Liste.

### Lagekarte

- **Neue Zeichenwahl für freie Zeichen:** Grundzeichen, Symbole, Organisation, Fachaufgabe und Einheit stammen jetzt aus dem aktuellen Vokabular der taktischen Zeichen. Neu ist außerdem:
  - Mit „Kein Grundzeichen“ lassen sich Symbole auch einzeln setzen. Gesetzt oder gespeichert werden kann erst, wenn ein Symbol gewählt ist.
  - Hat ein Symbol eine zweite Darstellung, erscheint sie als eigene Kachel, zum Beispiel „(Funk)“ und „(Draht)“.
  - Farben kommen nur noch aus der Palette und gelten nur bei Zeichen mit Füllung.
  - Die Angabe „Funktion“ gibt es nicht mehr.
- **Bestehende Zeichen bleiben lesbar:** Ältere freie Zeichen werden in die neue Darstellung übersetzt. Geht das nicht vollständig, zeigt der Inspector den Hinweis „vereinfacht dargestellt“. Wird so ein Zeichen geändert, speichert die Lagekarte es im neuen Format. Wer ein Zeichen nur umbenennt, ändert nur den Namen.
- **Nachtmodus:** Kacheln, Vorschau und „Zuletzt verwendet“ zeigen die Zeichen auf einer hellen Zeichenplatte, damit sie gut lesbar bleiben.
- **Schnellere Zeichenwahl:** Nach dem Laden der Lagekarte bereitet die Lagekarte die Zeichenwahl im Hintergrund vor. Danach öffnet sie spürbar schneller. Das Raster endet mit der letzten vollständigen Kachelreihe.
- **Eigene Führungsstelle auf der Karte:** Ist eine Koordinate erfasst, erscheint die Führungsstelle als Befehlsstelle mit ihrer Bezeichnung. Sie hat eine eigene Ebene „Führungsstelle“ und lässt sich auf der Karte nicht verschieben. Der Inspector verweist auf die Einsatzdaten. Kann die Führungsstelle nicht abgerufen werden, nennt der Ausfallhinweis das.

### Führung

- **Einsatzleiter an der Führungsstelle:** In „Eigene Führungsstelle“ kann der Einsatzleiter eingetragen werden: entweder eine Person aus dem disponierten Personal oder ein externer Einsatzleiter als Freitext, jeweils mit „seit“. Bleibt „seit“ leer, gilt der aktuelle Zeitpunkt.
- **Übergabe im Einsatztagebuch:** Jeder Wechsel des Einsatzleiters erzeugt im Einsatztagebuch automatisch einen Eintrag mit dem Übergabezeitpunkt.
- **Eine Angabe für alle Ansichten:** Kopfleiste, Organigramm, Funkplan, Lagebericht und Einsatzbericht zeigen den Einsatzleiter aus der Führungsstelle. Die Kopfleiste leitet die Einsatzleitung nicht mehr aus der App-Rolle ab. Das Organigramm meldet daher keine abweichende Einsatzleitung mehr.
- **Art, Bezeichnung und Standort der Führungsstelle:**
  - Art: mobil oder ortsfest.
  - Bezeichnung: frei wählbar.
  - Standort: Adresse und Koordinate. Mit „wie Einsatzort“ werden beide in einem Schritt übernommen.
  - „Fahrzeuge“ heißt jetzt „Führungsfahrzeuge“ und ist bei einer ortsfesten Stelle eingeklappt.
- **Rufname aus den Stammdaten:** Für den Rufnamen der Führungsstelle schlägt die App die Funkrufnamen der Führungsfahrzeuge gruppiert vor. Freitext bleibt möglich. Hat die Führungsstelle genau ein Fahrzeug, steht dessen Rufname als Vorschlag im Feld, wird aber nicht automatisch eingetragen.
- **Datenschutz bei der Schwärzung:** Die Schwärzung entfernt den Namen des Einsatzleiters sowie Adresse und Koordinate der Führungsstelle.

### Stab

- **Fernmeldeskizze:** Der Kasten „Einsatzleitung“ zeigt die Bezeichnung der Führungsstelle.
- **Organigramm und Lagebericht:** Die Wurzel nennt Bezeichnung, Rufname und Einsatzleiter. Das gilt auch, wenn das Organigramm in den Lagebericht übernommen wird.
- **Funkplan:** Die Zeile „Führungsstelle“ zeigt die Bezeichnung und den Einsatzleiter.
- **Checkliste Arbeitsaufnahme:** Der Punkt heißt jetzt „Standort der Führungsstelle festgelegt“. Er zeigt Bezeichnung und Standort und verweist auf die Einsatzdaten. Abgehakt wird er weiterhin von Hand.

### Einsatzabschnitte

- **Abschnitte umhängen:** In der Gliederung lassen sich Abschnitte am Griff ziehen. Auf einen anderen Abschnitt gezogen, wird ein Abschnitt dessen Unterabschnitt. Auf „Oberste Ebene“ gezogen, steht er ohne übergeordneten Abschnitt. Eigene Unterabschnitte sind als Ziel gesperrt.
- **Ohne Ziehen:** Im Menü „Weitere Aktionen“ verschiebt „Verschieben unter …“ einen Abschnitt. Dort steht jetzt auch „Auflösen“, mit Rückfrage, die den Abschnitt nennt.
- **Rückgängig:** Nach jedem Umhängen lässt sich die Änderung im Hinweis zurücknehmen.
- **Einheiten zuordnen:** Einheiten aus „Zugeordnete Einheiten“ lassen sich auf einen Abschnitt ziehen.
- **Stabile Gliederung:** Während man in der Gliederung arbeitet, ändern Änderungen anderer Nutzer die Struktur nicht. Sie warten gesammelt in einem Hinweis.

### Verwaltung

- **Katalog „Externe Stellen“:** Unter Verwaltung → Stammdaten lassen sich externe Stellen verwalten:
  - Filter nach Art und Zustand.
  - Rufnummer und Funkrufname.
  - Markierung der zuständigen Leitstelle. Je Organisation kann nur eine aktive Leitstelle zuständig sein.
  - Stellen lassen sich deaktivieren und wieder aktivieren.

### Kommunikation

- **Meldende Stelle:** In den Einsatzdaten schlägt die App für die meldende Stelle die aktiven externen Stellen vor, nach Art gruppiert. Freitext bleibt möglich.
- **Nachforderung:** Die Adressat-Bezeichnung schlägt externe Stellen vor. Bei der Kategorie „Leitstelle“ ist die zuständige Leitstelle vorbelegt, ohne eine eigene Eingabe zu überschreiben.

## [1.0.0-alpha.109](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.108...v1.0.0-alpha.109) (2026-10-11)

### Wichtige Änderungen

Diese Version bringt umfangreiche Verbesserungen der Dokumentation und führt ein Neuigkeiten-System ein, das Sie über Änderungen zwischen Versionen informiert.

### Dokumentation

Die Anwenderdokumentation wurde grundlegend überarbeitet:

- **Dunkelmodus-Unterstützung**: Alle Screenshots liegen jetzt in heller und dunkler Ausführung vor und werden automatisch passend zum gewählten Modus angezeigt
- **Volltextsuche**: Neue Suchfunktion (Tastenkürzel ⌘K/Strg+K oder „/") durchsucht Kapitel und Anleitungen
- **Verbessertes Inhaltsverzeichnis**: Einklappbare Bereiche, Anzeige der Lesestelle und geschätzten Lesezeit
- **Optimierte Navigation**: Kapitelübersicht im Raster, dauerhafte Sprungleiste, auf Mobilgeräten klappbare Kapitelliste

Die Website zeigt jetzt echte 404-Fehlerseiten für unbekannte Adressen statt der Startseite, was verhindert, dass Browser nach Updates zwischengespeicherte Inhalte falsch darstellen.

### Neuigkeiten und Versionsinformationen

- **Versionshinweise direkt in der Anwendung**: Nach einem Update erscheint ein Hinweis auf der Einsatzliste mit den Änderungen der neuen Version
- **Neuigkeiten-Seite**: Zeigt alle Änderungen seit der zuletzt verwendeten Version sowie ein durchsuchbares Archiv nach Kanälen (Neue Funktionen, Verbesserungen, Fehlerbehebungen)
- **Offline-Verfügbarkeit**: Alle Versionshinweise sind ohne Internetverbindung lesbar
- **Intelligente Lesestandverwaltung**: Der Lesestand wird nur aktualisiert, wenn die Versionshinweise tatsächlich angezeigt werden können

### Technische Grundlagen

Neue Konventionen für die Codebase festgelegt: Fachbegriffe der Domäne (Einsatztagebuch, Lagekarte, Betroffene etc.) bleiben deutsch, technisches Vokabular wird künftig englisch geschrieben. Die Umstellung erfolgt schrittweise beim Bearbeiten bestehenden Codes.

## [1.0.0-alpha.108](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.107...v1.0.0-alpha.108) (2026-10-11)

### Hilfe und Dokumentation

Die Anwenderdokumentation wurde vollständig neu gestaltet und ist jetzt sowohl auf der Website (/doku/) als auch in der App deutlich übersichtlicher:

- **Website**: Übersichtsseite zeigt alle Kapitel nach Bereichen gegliedert mit Kurztext. Neue Suchfunktion und Filter nach Lesergruppe (Führungskraft, Sachbearbeiter, Administrator). Kapitelseiten mit nummerierten Schritten, Abschnittsübersicht „Auf dieser Seite" und Vor/Zurück-Navigation zwischen Kapiteln.

- **App**: Hilfe-Bereich mit Navigation nach Bereichen, Suchfunktion und Übersichtskarten zu jedem Bereich. Am Ende jedes Kapitels finden Sie Vor/Zurück-Buttons zur nächsten Seite. Die Druckmappe bleibt unverändert.

- **Nachtmodus**: Fotos und Screenshots werden im Dunkelmodus jetzt automatisch invertiert, sodass helle Bildschirminhalte nicht blenden.

- **Tastatursteuerung**: Mit Strg+K (Windows/Linux) bzw. Cmd+K (Mac) springen Sie direkt ins Suchfeld.

- **Werkzeugleiste**: Die Filter-Buttons der Übersichtsseite werden auf schmalen Bildschirmen (unter 1100 px Breite) gestapelt dargestellt und zeigen keine grauen Restbalken mehr.

## [1.0.0-alpha.107](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.106...v1.0.0-alpha.107) (2026-10-11)

### Verwaltung

Die Übersichtstabellen für Fahrzeuge, Dokumente und Aufbewahrung wurden für den Einsatz am Führungsarbeitsplatz optimiert und passen nun ohne horizontales Scrollen auf Bildschirme mit 1440 × 900 Pixeln (typische Auflösung von Fükw-Displays).

**Fahrzeuge:** Bei schmaleren Fenstern werden Kennzeichen und Träger in den Spaltenschalter ausgeblendet und können bei Bedarf eingeblendet werden. Die Besatzungsanzeige zeigt Ist- und Soll-Besatzung kompakt in einer Zeile. Sehr lange Funkrufnamen (z.B. mit Ad-hoc-Zusätzen) werden bei Bedarf umgebrochen.

**Aufbewahrungsübersicht:** Bei Fensterbreiten unter 1600 Pixeln werden die Spalten „Vorgemerkt am", „Schwärzung auf Antrag ab" und „Geschwärzt am" automatisch in den Spaltenschalter ausgeblendet. Die wichtigsten Informationen zum Aufbewahrungsstatus bleiben über die Zustandsmarken sichtbar. Bei Bedarf können die zusätzlichen Spalten über den Spaltenschalter eingeblendet werden.

Alle drei Tabellen verwenden nun eine einheitliche Regelung: Eine Spalte (Funkrufname, Titel oder Bezeichnung) passt sich flexibel an die verfügbare Breite an, während alle anderen Spalten feste Breiten haben. Die Schaltflächen „Entfernen" und der Papierkorb sind ohne Querscrollen erreichbar.

## [1.0.0-alpha.106](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.105...v1.0.0-alpha.106) (2026-10-11)

### Kräfte und Mittel

- **Bereitstellungsräume bearbeiten**: Bezeichnung, Standort und Notiz eines geplanten oder aktiven Bereitstellungsraums können jetzt nachträglich bearbeitet werden. Die Bearbeiten-Funktion steht direkt an den Raumdaten zur Verfügung.
- **Stabilität bei Live-Aktualisierung**: Eingaben in offenen Bearbeitungs-Dialogen bleiben bei eingehenden Live-Updates erhalten und werden nicht überschrieben. Änderungen anderer Nutzer werden erst nach dem Speichern oder Schließen sichtbar.
- **Automatische Aktualisierung**: Beim Wechsel des Bereitstellungsraums wird der Bearbeitungs-Dialog automatisch geschlossen und Gerätekopplungen werden neu geladen.

### Dokumentation

- Anwenderdokumentation zum Thema Bereitstellungsräume wurde an die neuen Bearbeitungsmöglichkeiten angepasst und Bildmaterial aktualisiert.

## [1.0.0-alpha.105](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.104...v1.0.0-alpha.105) (2026-10-11)

### Verwaltung

**Einmalpasswörter für Benutzerkonten**

Die Administration kann jetzt im Bearbeiten-Dialog eines Benutzerkontos ein vom System erzeugtes Einmalpasswort vergeben. Beim Vergeben werden alle aktiven Sitzungen der betroffenen Person beendet. Bei der nächsten Anmeldung mit diesem Einmalpasswort – auch nach erfolgreicher Zwei-Faktor-Authentifizierung – muss die Person sofort ein neues Passwort festlegen, bevor sie auf das System zugreifen kann.

Die Vergabe von Einmalpasswörtern wird in der Administrationsspur protokolliert. Auch neu angelegte Benutzerkonten starten automatisch mit Passwort-Änderungszwang.

Diese Funktion ermöglicht es, Konten nach Sicherheitsvorfällen oder bei Geräteverlust schnell abzusichern und gleichzeitig den betroffenen Personen einen kontrollierten Wiedereinstieg zu ermöglichen.

## [1.0.0-alpha.104](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.103...v1.0.0-alpha.104) (2026-10-11)

### Wichtige Änderungen

Die Anwendung verfügt nun über eine vollständige Anwenderdokumentation mit über 40 Kapiteln und Bildmaterial zu allen wesentlichen Funktionen. Die Dokumentation ist direkt in der Anwendung unter dem Hilfe-Menü verfügbar und funktioniert auch ohne Internetverbindung.

### Dokumentation

- Vollständige Anwenderdokumentation mit Bildern zu allen Modulen: Einsatztagebuch, Meldungen, Aufträge, Erinnerungen, Nachforderung, Lagekarte, Gefahren, Wetter und Pegel, Lageberichte, Kräfte und Mittel, Einsatzabschnitte, Stab, Funkplan, Presse und Informationstelefon, Dokumente, Betroffene, Unfallhilfsstellen, Betreuung, Tiere, Schäden, Einstellungen, Verwaltung sowie alle Gerätevarianten
- Jedes Kapitel enthält einen Überblick, Schritt-für-Schritt-Abläufe mit Bildern, Hintergrundwissen und Quellenangaben
- Die Bilder werden beim ersten Aufruf geladen und stehen danach auch offline zur Verfügung
- Kapitel zu Arbeiten ohne Netz, Gerät verloren, Rechte im Einsatz, Profil und Sicherheit überarbeitet
- Betriebsdokumentation für Endgeräte an aktuelle Funktionen angepasst (Sitzungen beenden statt Benutzer deaktivieren)

### Zugriffsverwaltung

- Einsatzleitungen können ohne Systemadministrator-Rechte Personen der eigenen Organisation in den Einsatz aufnehmen – die Auswahl zeigt nur noch die Personen der eigenen Organisation
- Systemadministratoren sehen in der Benutzerverwaltung nur noch die Konten der eigenen Organisation und können keine Benutzer anderer Organisationen mehr verwalten
- Neuer zweiter Faktor kann in der Benutzerverwaltung zurückgesetzt werden, wenn ein Gerät verloren ging – mit deutlichem Hinweis, dass die eigene Anmeldung dabei beendet wird
- Die Aktionen in der Benutzerverwaltung sind auf allen Bildschirmgrößen im Menü gebündelt statt als Knopfreihe dargestellt

### Module und Berechtigungen

- Neue Berechtigungsstufe „Führung im Einsatz" für Module: lässt Einsatzleitung, Führungspersonal und Führungskräfte der Organisation hinein, nicht aber Beobachter oder gekoppelte Geräte
- Die bisherige Stufe „Führungskraft" heißt jetzt „Führungskraft der Organisation" und prüft weiterhin nur die Organisationsrolle
- Gekoppelte Geräte werden nicht als „Führung im Einsatz" gezählt, auch wenn sie von Führungspersonal bedient werden

### Zugangsprotokoll

- Das Zugangsprotokoll zeigt Anmeldewege als Klartext (z. B. „Zweiter Faktor", „Gerätecode", „Mac-App") statt interner Kennungen
- Zugangsänderungen enthalten strukturierte Angaben: alte und neue Rollen in Klartext, betroffenes Gerät, Zeitpunkt der Anmeldung im DTG-Format der Organisation
- Der Kontofilter findet Personen auch bei Eingabe von Namensteilen
- Die Sitzung merkt sich den Anmeldeweg und zeigt ihn auch beim Beenden an

### Führung und Stab

- Der Kommunikationsplan zeigt die eigene Führungsstelle (aus Einsatzdaten) als erste Zeile, wenn sie erfasst ist – mit Rufname und Verbindung aus Kommunikationsmittel und Erreichbarkeit
- Taktische Zeichen in Meldebild und Organigramm sind im Nachtbetrieb durch eine helle Unterlage besser sichtbar

### Einsatztagebuch

- Schäden und Tiere werden im Einsatztagebuch mit Klartext-Bezeichnungen angezeigt statt mit internen Schlüsseln (z. B. „Umweltschaden (groß)" statt „umweltschaden (gross)")
- Fehler beim Schließen eines Entwurfs werden abgefangen und als Hinweis über den Reitern angezeigt – der Reiter schließt trotzdem, das nächste Laden holt das Entfernen nach
- Erfassungsknöpfe behalten nach dem Speichern zuverlässig ihre Beschriftung „Erfassen" und „Speichern und nächste"

### Meldungen und Aufträge

- Erinnerungen verweisen auf Meldungen, Aufträge und Tagebucheinträge mit der laufenden Nummer statt der Datenbank-ID
- Späte Antworten nach einem Einsatzwechsel erscheinen nicht mehr fälschlich im neuen Einsatz – betrifft Betroffenen-Abgleich, Personenaufnahme und Lagekarten-Ansichten
- Chat-Nachrichten behalten Zeilenumbrüche im Verlauf (Umschalt+Enter im Eingabefeld)

### Lage

- Warnstufe „Keine" wird in der Gefahren-Matrix als „–" dargestellt und nicht mehr herausgefiltert
- Gefahrengebiete können per Deeplink direkt ausgewählt werden, ohne dass ein zweiter Klick die Auswahl wieder aufhebt
- Entwurfs-Gruppierungen zeigen „1 Entwurf" statt „1 Entwürfe"
- Kennzahlen des Lagebilds (Kräftemeldebild) werden in der Übernahme-Vorschau als Liste dargestellt

### Oberfläche

- Der Einsatzname in der Kopfzeile überdeckt auf schmalen Bildschirmen (Führungs-Tablet, 1024 px) nicht mehr die Suche – die Kopfzeile bricht bei Bedarf auf zwei Zeilen um
- Ein unsichtbarer Platzhalter hält die Breite der Einsatznummer beim Laden, damit die Kopfzeile nicht nachträglich springt
- Präfix-Platzhalter in den Nummernkreis-Einstellungen sind jetzt spezifisch („z. B. M-", „z. B. A-")
- Das Fristfeld der Sofortmeldung ist breiter, sodass der Platzhalter nicht mehr abgeschnitten wird
- R-Nummern im Register brechen auf Handschuh-Dichte nicht mehr um
- Der Kopfknopf heißt jetzt „Schaden erfassen" statt „Schnellerfassung"
- Das Zugangsprotokoll zeigt den Ortspfad „Verwaltung" für seine eigene Seite

### Geräte

- Abgelaufene Kopplungen bieten kein Aktionsmenü mehr an – ein vergessenes Gerät soll nicht wieder aufwachen
- Abgelehnte Queue-Einträge werden nach 30 Tagen automatisch vom Gerät gelöscht

### Druck

- Titel vor langen Tabellen bleiben im Firefox-Druck bei Kopf und erster Zeile der Tabelle – kein Seitenumbruch mehr direkt nach dem Titel
- Bilder in der Hilfe werden nicht über Seitengrenzen zerteilt und bleiben in der Seitenbreite

### Datenschutz

- Betroffene liegen ohne Freitexte auf der Gerätespeicherung
- Daten einer Kategorie bleiben während der 30-tägigen Karenz nach Einsatzende lesbar – Organisationen mit gesetzlicher Höchstfrist müssen Aufbewahrungsdauer plus Karenz unter der Höchstfrist halten

### Verwaltung

- Die Vorgabe-Quittierfrist für Aufträge heißt in der Verwaltung nun wie im Einsatz „Vorgabe-Quittierfrist Aufträge (Minuten)"

## [1.0.0-alpha.103](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.102...v1.0.0-alpha.103) (2026-10-10)

### Lagekarte

- **Verbesserte Fehlermeldungen:** Fehler bei Kartenaktionen (Zeichnen, Verorten, Verschieben, Inspektoren, Kartenbilder) werden nun direkt über der Karte in einem schließbaren Hinweis angezeigt. Fehler in Ansichten erscheinen im jeweiligen Ansichts-Panel oder – falls die Leiste verborgen ist – ebenfalls im Kartenhinweis. Während längerer Operationen (Snapshot erstellen, Ansicht anlegen/umbenennen/löschen, "Zeichen hier setzen") wird ein Dialog mit Wartehinweis eingeblendet.

- **Zuverlässigere Offline-Wiederherstellung:** Die Offline-Wiederherstellung der Lagekarte zeigt bei Problemen den Fehlergrund direkt an der Karte an und lädt die Ansicht automatisch neu, wenn der Fehler behoben wurde.

## [1.0.0-alpha.102](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.101...v1.0.0-alpha.102) (2026-10-10)

### Wichtige Änderungen

**Zugriffsrechte:** System-Administratoren können jetzt nur noch Einsätze der eigenen Organisation verwalten. Administratoren ohne Einsatzrolle (Einsatzleitung oder Führungspersonal) können in Einsätzen nicht mehr schreiben – auch nicht an Modulen wie Einsatztagebuch, Meldungen oder Betroffenen.

### Verwaltung

**Zugangsprotokoll:** Neue Seite „Zugangsprotokoll" für System-Administratoren mit zwei Spuren: Anmeldungen/Abmeldungen und administrative Zugangsänderungen (Rechte, Sperren, Passwörter). Filter nach Zeitraum, Konto und Ereignis. Rechtliche Prüfpunkte (Beschäftigtendaten, Speicherdauer, Mitbestimmung) sind in der Betriebsdokumentation beschrieben.

**Datenträgerverschlüsselung:** Der Server prüft beim Start und stündlich, ob Datenverzeichnis, Sicherungsverzeichnis und Auslagerung auf verschlüsselten Datenträgern liegen (Linux: dm-crypt, macOS: FileVault, Windows: BitLocker). Bei unverschlüsselten oder unbekannten Datenträgern erscheint eine Warnleiste für System-Administratoren. Der Betrieb wird dadurch nicht blockiert.

**Zugriffsrechte:** Die Seiten „Einsatzdaten", „Einstellungen" und „Führungsstelle" (in der Fernmeldeskizze) können nur noch von Einsatzleitung, Führungspersonal oder Administratoren der Einsatz-Organisation bearbeitet werden. Administratoren anderer Organisationen können weiterhin lesen.

### Einsatztagebuch

**Fehlermeldungen:** Abgelehnte Speichervorgänge erscheinen jetzt direkt im Eingabefeld oder Dialog mit Begründung, nicht mehr nur als Toast-Benachrichtigung. Dialoge schließen sich erst nach erfolgreichem Speichern. Betrifft: ETB-Erfassung, Zeitachse, Lesemarke, Wiedervorlage und Aufträge.

### Meldungen, Erinnerungen und Chat

**Fehlermeldungen:** Abgelehnte Speichervorgänge zeigen den Grund direkt im Dialog, an der Karte oder als Seitenhinweis. Dialoge warten auf die Antwort und schließen erst bei Erfolg. Betrifft auch Karten, die durch Filter oder Suche ausgeblendet sind.

### Kräfte und Mittel

**Fehlermeldungen:** Abgelehnte Speichervorgänge erscheinen jetzt direkt im Dialog, an der Zeile, Karte oder als Seitenhinweis statt als Toast. Betrifft: Fahrzeuge, Material, Personal, Einheiten, Abschnitte, Kräfteübersicht, Ablösung, Ad-hoc-Personen, Nachforderungen und Verpflegung. Bemerkungen und Mengenangaben warten auf die Antwort und senden abgelehnte Werte nicht erneut.

**Meldebild drucken:** Das gedruckte Meldebild zeigt jetzt nur noch die Grundspalten für bessere Lesbarkeit auf A4. Zusatzspalten bleiben am Bildschirm sichtbar.

### Betroffene und Schäden

**Datenschutz offline:** Betroffenen-Listen speichern beim Übergang in den Offline-Betrieb keine Freitextfelder mehr auf dem Gerät: Adresse, Melderkontakt, Notiz, Zustand und Fundort bleiben weg. Ohne Netzverbindung werden diese Felder als „nicht geladen" angezeigt.

**Fehlermeldungen:** Abgelehnte Speichervorgänge erscheinen direkt im Dialog, am Formular, an der Zeile oder als Seitenhinweis. Rückfragen warten auf die Antwort. Betrifft: Personen, Unterkünfte und Hilfestellen, Bedarfs- und Ressourcenmeldungen, Tiere und Schäden.

### Drucken

**Safari-Kompatibilität:** Druckstücke (Lagebericht-Entwurf, Befehl, Meldebild, Einsatztagebuch) werden in Safari nicht mehr abgeschnitten. Schriften werden jetzt über die FontFace-API geladen, wodurch WebKit die Seiten korrekt zählt.

### Betrieb und Installation

**Eingabebegrenzung:** Anfragen werden ab sofort auf maximal 256 KiB begrenzt (bisher 2 MiB). Zu große Anfragen werden mit Statuscode 413 und dem Hinweis „Anfrage ist zu groß" abgelehnt. Ausnahmen: Zonen anlegen und Abschnittsflächen (320 KiB), damit die Geometrieprüfung die wirksame Grenze bleibt.

**Einstellungen:** Die Pegel-Sektion zeigt Beobachtern jetzt die korrekte Begründung „nur Einsatzleitung und Führungspersonal", wenn sie keine Schreibrechte haben.

**Kopfzeile:** Die Alarmmarke „Ton blockiert" bricht auf Handschirmen jetzt zeilenweise um, statt die Kopfzeile zu verdoppeln und die Seite springen zu lassen.

## [1.0.0-alpha.101](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.100...v1.0.0-alpha.101) (2026-10-10)

### Kommunikation

- **Verbesserte Fehlerbehandlung bei Aufträgen**: Fehlermeldungen beim Speichern von Aufträgen werden jetzt direkt im Bearbeitungsdialog angezeigt, statt nur kurz als Toast-Nachricht aufzublinken. Das gilt auch für das Anlegen neuer Aufträge, das Fortschreiben bestehender Aufträge und beim Hinzufügen von Anlagen. Dialoge können während des Speichervorgangs nicht mehr versehentlich geschlossen werden.

### Kräfte und Mittel

- **Verbesserte Fehlerbehandlung bei Geräten**: Fehler beim Speichern von Geräten werden jetzt direkt an der betreffenden Stelle angezeigt, nicht mehr nur als flüchtige Meldung.

## [1.0.0-alpha.100](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.99...v1.0.0-alpha.100) (2026-10-09)

### Benutzerschnittstelle und Bedienung

- **Benachrichtigungen verdecken nicht mehr die Kommandoleiste**: Stehende Alarme und Benachrichtigungen erscheinen nun unterhalb der Kommandoleiste und des Seitenkopfes, sodass wichtige Bedienelemente auf allen Bildschirmgrößen zugänglich bleiben – auch im gerollten Zustand und auf kleineren Displays (ab 820 px Breite)

- **Stabilere Bedienung von Auswahllisten**: Auswahllisten in allen Bereichen (Kommunikationsplan, Fernmeldeskizze, Dokumente, Gerätekopplung, Lagekarte, Betreuungsstellen, Unterbringungsskizzen, Grundrisse, Führungsfunktionen, Hilfe und weiteren) reagieren zuverlässiger auf Klicks – Optionen werden erst nach vollständigem Einblenden der Liste anwählbar

### Hilfe und Dokumentation

- Die Anwenderhilfe wird nun korrekt in die Anwendung eingebunden und bei Änderungen automatisch aktualisiert

## [1.0.0-alpha.99](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.98...v1.0.0-alpha.99) (2026-10-09)

### Wichtige Änderungen

- **Endgeräte-Sicherheit**: Betriebsvorgabe zur Geräteverschlüsselung, automatischen Bildschirmsperre und Umgang mit Gemeinschaftsgeräten. Was auf einem Gerät im Klartext liegt und wie bei Geräteverlust vorzugehen ist, ist jetzt dokumentiert.
- **Mindestanforderung Server-Datenträger**: Schreibrate des Datenträgers muss für schnelle Schwärzung größerer Anhänge ausreichen (> ~5,2 MB/s). Prüfkommando für Betreiber verfügbar.
- **Sitzungsverwaltung**: Personen und Admins können einzelne oder alle anderen Anmeldungen desselben Kontos beenden, ohne das Konto zu deaktivieren. Betroffene Geräte fallen sofort auf die Anmeldung zurück.
- **Release-Prozess**: Neue Versionen werden erst veröffentlicht, wenn alle Plattformen erfolgreich gebaut wurden. Bei Fehlern bleibt das Release als Entwurf stehen.

### Einsatztagebuch

- **Volltextsuche mit Markierung**: Gefundene Begriffe werden in Inhalt, Von, An und Veranlassung farblich hervorgehoben. Die Markierung funktioniert auch bei Groß-/Kleinschreibung und Umlauten.
- **Schnellerfassung nimmt Fokus nicht mehr weg**: Wer bereits in der Volltextsuche tippt, verliert den Fokus nicht mehr, wenn die Schnellerfassung nachlädt.
- **Auftrag erteilen**: Die Funktion „Auftrag erteilen" aus Einsatztagebuch und Meldungen verlangt die Freigabe des Moduls „Aufträge". Ohne Freigabe ist der Eintrag gesperrt.

### Lagekarte

- **Kachel-Proxy nur mit Anmeldung**: Online-Basiskarten sind nur noch mit gültiger Sitzung abrufbar. Anonyme Zugriffe, die das Kontingent verbrauchen konnten, sind nicht mehr möglich.
- **Stand-Auswahl zeigt Erfassungszeit**: Jeder gespeicherte Lagestand zeigt in der Auswahl neben der Bezeichnung auch die Erfassungszeit.
- **Bildangaben fallen mit Kategorie „Anhänge"**: Bei der Kategorieschwärzung werden auch Bildangaben in Lage-Ständen gelöscht.

### Kräfte und Mittel

- **Fahrzeuge der eigenen Führungsstelle**: Die Einsatzleitung kann eigene Fahrzeuge (z. B. ELW 2) der Führungsstelle zuordnen. Diese erscheinen im Kasten „Einsatzleitung" der Fernmeldeskizze und unter der Führungsstelle im Funkplan, nicht mehr bei ihrer Einheit.
- **Belegungslisten springen nicht mehr**: Fremde An- und Abmeldungen in Belegungslisten erscheinen gesammelt in einem Banner, solange Fokus oder Zeiger in der Liste stehen. Eigene Anmeldungen erscheinen sofort.

### Alarm und Benachrichtigungen

- **Alarm-Meldungen auf Android**: Chrome auf Android zeigt Benachrichtigungen jetzt über den Service Worker. Ein Klick auf die Benachrichtigung führt zur Quelle.
- **Benachrichtigungs-Knopf lesbarer**: Der Knopf nennt den aktuellen Zustand vorn im Namen („Benachrichtigung aus – aktivieren"), um Screenreader-Nutzung zu verbessern.

### Führung

- **Fernmeldeskizze im Nachtbetrieb**: Taktische Zeichen ohne Organisation stehen auf heller Unterlage, damit sie auf dunklem Grund lesbar bleiben (Kontrast 21:1 statt 1,12:1). Druck und Anlage bleiben unverändert.
- **Zeitraumwahl nachts lesbarer**: Die Schrift auf den Bereichsenden der Zeitraumwahl ist im Nachtbetrieb jetzt hell genug (6,19:1 statt 3,22:1).
- **Zeitpanel am Tablet als Blatt**: In den Dichtestufen „komfortabel" und „handschuh" erscheint das Zeitpanel auf Tablets als Blatt statt neben dem Feld, wenn es nicht daneben passt.

### Dokumentation und Drucken

- **Anwenderdokumentation**: Neue Hilfe-Seite in der App mit Kapiteln zu Anmelden/Abmelden, Arbeiten ohne Netz und Geräteverlust. Druckbar als Einzelkapitel oder Mappe je Lesergruppe. Auch auf der Website unter /doku/ verfügbar.
- **Einsatzbericht: Titel bleiben zusammen**: Titel im Einsatzbericht brechen nicht mehr einzeln am Seitenende, auch nicht in Firefox.
- **Drucken in Safari**: Safari öffnet den Druckdialog jetzt auch bei offenem Live-Strom. Der Strom wird vorher geschlossen und danach neu aufgebaut.
- **Safari-Tabellenkopf im Druck**: WebKit wiederholt Tabellenköpfe nicht über Seitenumbrüche. Dies wird als Engine-Grenze hingenommen.
- **Markdown-Editor: „Vorschau"-Etikett lesbarer**: Das Etikett im Vorschaumodus ist nicht mehr halbtransparent, sondern nutzt die schwache Textrolle (8,2:1 am Tag, 5,7:1 nachts).

### Detailseiten und Bedienung

- **Detailseiten am Handy**: „Drucken / als PDF" und „Zum ETB-Eintrag" sind auf dem Handy unter „Weitere" zusammengefasst, ab Tablet als Knöpfe sichtbar.
- **Informationstelefon am Handy**: Anrufliste steht jetzt zuerst, Erfassungsleiste klappt automatisch ein. Mindestens zwei Anrufe sind immer über der Leiste sichtbar.

### Verpflegung

- **Funktionsansicht für Verpflegungsgeräte**: Gekoppelte Verpflegungsgeräte können Portionen buchen, Ausgaben zurücknehmen und Fehlmengen als vorbelegte Meldung an die Einsatzleitung schicken. Nachforderungen, Personal, Betreuung und ETB bleiben gesperrt.

### Verwaltung

- **Sitzungen beenden**: Im Profil und in der Benutzerverwaltung können einzelne oder alle anderen Anmeldungen derselben Person beendet werden. Offene Ströme enden sofort, das Gerät fällt auf die Anmeldeseite.

### Betrieb und Installation

- **Offline-Queue räumt abgelehnte Einträge**: Abgelehnte ETB-Einträge und Schreibaktionen werden nach 30 Tagen automatisch gelöscht. Ausstehende Einträge bleiben unbefristet.
- **CI-Optimierung**: Pull Requests fahren nur noch die Testsuiten der geänderten Bereiche. Reine Frontend-Änderungen lösen keine Rust-Tests aus.
- **Fehlerbehandlung**: Netzfehler und Ablehnungen erscheinen direkt am Ort der Eingabe (Dialog, Zeile, Feld) statt nur im Toast. Betrifft Stammdaten, Karten, Zeitwerte und Zeilenanpassungen.
- **Zeitwerte am Rand**: Eingaben außerhalb plausibler Jahresgrenzen (2000–2100) oder zu langer Fristen werden mit 400 abgelehnt, statt den Server abstürzen zu lassen.
- **Body-Größe begrenzt**: Zweitfaktor-Abschluss, App-Code-Einlösung und Gerätekopplung akzeptieren maximal 4 KiB Body.

## [1.0.0-alpha.98](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.97...v1.0.0-alpha.98) (2026-10-09)

### Wichtige Änderungen

Keine Breaking Changes in diesem Release.

### Betroffene

Die neue **Gerätesicht für Betreuungsstellen** ermöglicht die dezentrale Arbeit direkt vor Ort: Tablets an der Betreuungsstelle können Betroffene aufnehmen, die aktuelle Belegung an die Führung melden und Meldungen austauschen. Aufgenommene Personen werden automatisch als „betroffen" erfasst und der Notunterkunft der jeweiligen Stelle zugeordnet. Die Betreuungsübersicht, der Meldeverlauf und die Belegungsmeldungen filtern nach der eigenen Stelle, sodass jede Betreuungsstelle nur ihre eigenen Betroffenen sieht und verwaltet.

### Kommunikation

Die **Fernmeldeskizze** nutzt nun alle Zeichen der @einsatzzeichen-Bibliothek: Bedingungszeichen, Sammelschienenführung, Leitungen und Stichleitungen (einschließlich Funk-Markierung und „geplant"-Kennzeichnung), Bereiche sowie die Verbindungsarten Melder, sonstige Verbindungen und Satellit werden normgerecht dargestellt. Die Zeichnung wurde vollständig auf die Kommunikationsskizze der Bibliothek umgestellt, sodass alle Zeichen einheitlich und normkonform erscheinen.

### Betrieb und Installation

Die Marketing-Website ist nun über **Cloudflare Pages** bereitgestellt und läuft unter dem Projekt „lifeline-hub". Die Dokumentation für Entwickler und Betreiber wurde entsprechend aktualisiert.

## [1.0.0-alpha.97](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.96...v1.0.0-alpha.97) (2026-10-09)

### Kommunikation

#### Fernmeldeskizze

- Die Fernmeldeskizze passt sich nun automatisch an verschiedene Bildschirmgrößen und Eingabegeräte an – mit optimierten Trefflächen für Touch-Bedienung am Handy (72 px Mindestgröße für Finger), Tablet mit Handschuhen und präzise Maussteuerung am Desktop
- Bei starker Verkleinerung wechselt die Ansicht automatisch in einen Übersichtsmodus: Ein Tippen oder Klick zoomt die Skizze an der gewählten Stelle heran, erst dann können einzelne Elemente ausgewählt werden
- Verbindungslinien zwischen Stellen sind nun auch mit Handschuhen sicher zu treffen
- Komponenten und externe Stellen werden mit ausreichendem Abstand dargestellt, sodass sie auch auf kleinen Bildschirmen (ab 390 px Breite) gut bedienbar bleiben
- Das Layout wurde korrigiert: Komponenten und Stichleitungen werden nun an der richtigen Position gezeichnet, Abstände zwischen den Zeilen wurden optimiert

## [1.0.0-alpha.96](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.95...v1.0.0-alpha.96) (2026-10-09)

### Kräfte und Mittel

**Kräfte können nun Unterstützungseinheiten zugeordnet werden.** Die Stärke einer UHS wird automatisch aus den ihr zugeordneten Einsatzkräften berechnet. In der UHS-Detailansicht steht ein neuer Reiter „Kräfte" zur Verfügung, der die Stärke, Qualifikationen und eine Liste der zugeordneten Kräfte zeigt. Über das UHS-Laptop können Kräfte der eigenen UHS zugeordnet, erfasst oder abgezogen werden. Im Lagemonitor und Lage-Dashboard wird die Anzahl der Kräfte an einer UHS angezeigt.

**Bereitstellungsräume können nun über ein gekoppeltes Tablet verwaltet werden.** Die BR-Leitung kann über ein zugeordnetes Gerät Einheiten und Fahrzeuge im eigenen Bereitstellungsraum an- und abmelden sowie den Raum in Betrieb nehmen. Das Gerät zeigt nur den eigenen Bereitstellungsraum und kann Meldungen an die Einsatzleitung senden. Die Verwaltung von Stammdaten und das Auflösen von Räumen bleibt der Einsatzleitung vorbehalten.

### Betrieb und Installation

**Verbesserte Stabilität bei hoher Systemlast.** Zwei Anzeigeprobleme wurden behoben, die bei hoher Auslastung zu falschem Scroll-Verhalten in der Sprungpalette und zu fehlendem Fokus in Infotelefon-Formularen führen konnten.

## [1.0.0-alpha.95](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.94...v1.0.0-alpha.95) (2026-10-09)

### Wichtige Änderungen

- **Datenbankmigrationen**: Dieses Release enthält mehrere Datenbankmigrationen (0158–0166), die beim ersten Start automatisch ausgeführt werden. Eine Datensicherung vor dem Update wird empfohlen.

### Kommunikation

- **Sprechgruppen mit Netz und Sicherheit**: Sprechgruppen können jetzt die Bedingungsangaben „Netz" und „Sicherheit" (je max. 40 Zeichen) tragen. Diese werden im Katalog, beim einsatzlokalen Anlegen, im taktischen Zeichen, im Funkplan und in der Fernmeldeskizze angezeigt.

- **Fernmeldeskizze als Anlage**: Die aktuelle Fernmeldeskizze kann nun als Bild-Anlage an Lageberichte und Befehle angehängt werden. Anlagen werden im Paneel angezeigt und im Ausdruck auf einem eigenen Blatt A4 quer dargestellt.

- **Stabilere Live-Aktualisierung der Fernmeldeskizze**: Während Zeiger oder Fokus in der Skizze liegen, springen Elemente nicht mehr unter dem Zeiger, wenn andere Arbeitsplätze Änderungen vornehmen. Der Bildlauf gleicht Größenänderungen aus.

### Führung

- **Gerätekopplung für Einsatzabschnitte**: Geräte können nun an Einsatzabschnitte gebunden werden und zeigen eine angepasste Ansicht mit Einheiten des Teilbaums, Aufträgen mit Quittung, Meldemöglichkeit und einer Lagekarte mit Gefahrenzonen. Die Kopplung ist während der Dauer der Führungsaufgabe aktiv; aufgelöste Abschnitte widerrufen ihre Kopplungen automatisch.

- **Erweiterte Stellenbindung**: Neben UHS-Stellen können Geräte künftig auch an Betreuungsstellen, Bereitstellungsräume und Verpflegungsstellen gebunden werden (Ansichten noch nicht aktiviert).

- **Namentliche Bestätigung bei UHS-Geräten**: Bei Sichtung, Erst-Sichtung und Verbleib kann am UHS-Gerät eine Person aus dem Einsatzpersonal als Bestätigende eingetragen werden. Die Bestätigung erscheint im Einsatztagebuch und im Verlauf der Personenakte.

### Zeiterfassung und Erinnerungen

- **Korrekte Zeitvorbelegung bei vorgehenden Uhren**: Zeitfelder (Auftragserteilung, Alarmzeit, Erinnerungsfälligkeit, Lagebesprechungsabschluss, Wiedervorlage) nutzen jetzt die Serverzeit statt der Gerätezeit. Auf Geräten mit vorgehender Uhr werden dadurch keine zu frühen Zeitstempel mehr gesendet.

- **Datenlöschung nach Kategoriefristen**: Die Karenzfrist für Datenkategorien beginnt jetzt ab dem Fristablauf, nicht erst ab dem nächsten Prüflauf. Nach Rückspielen einer Sicherung oder einem Stillstand beginnt die Karenz nicht neu.

### Barrierefreiheit und Bedienung

- **Verbesserte Treflflächen**: Beschriftete Optionsknöpfe haben jetzt die volle Zielhöhe nach den Dichtestufen (24/48/72 px), nicht mehr nur die Schrifthöhe.

- **Kontrastverbesserung**: Zurückgenommene Texte in der Fernmeldeskizze erreichen jetzt im Tag-Modus das Ziel 7:1 statt nur den Boden 4,5:1 (Deckkraft von 0,6 auf 0,72 erhöht).

### Betrieb und Installation

- **Marketing-Website**: Neue statische Website unter `website/` mit Astro, die Module, Zeitachse, Leitsätze und Beispiele in der Gestaltungssprache „Instrumententafel" zeigt.

- **Beschleunigte CI-Läufe**: Änderungen, die ausschließlich die Marketing-Website betreffen, durchlaufen nur noch Schnellprüfungen statt der vollständigen Test-Suite.

### Fehlerbehebungen

- **Stabile Kartenansicht**: Der Cache für Kartenkacheln wird jetzt nur noch pro Pfad verworfen, nicht mehr global. Parallele Tests beeinflussen sich dadurch nicht mehr gegenseitig.

- **Robustere E2E-Tests**: Mehrere Zuverlässigkeitsverbesserungen in den automatisierten Tests, unter anderem besseres Warten auf Dialoge, Behandlung ausgehängter DOM-Knoten und Schließen stehender Benachrichtigungen vor Klicks im Seitenkopf.

## [1.0.0-alpha.94](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.93...v1.0.0-alpha.94) (2026-10-08)

### Datensicht

**Verbesserte Übersichtlichkeit bei hierarchischen Ansichten:** In Baumansichten wie dem Kommunikationsplan und Funkplan werden neu hinzugefügte, verschobene oder umsortierte Zeilen zunächst eingeklappt und durch ein Banner gekennzeichnet. Ein Klick in die Liste oder das Bewegen der Maus bzw. des Stiftes über den Bereich öffnet diese Zeilen automatisch. Dies verhindert, dass sich die Ansicht während der Arbeit unerwartet verändert und erleichtert die Orientierung bei größeren Datenmengen. Die Funktion ist in der Druckansicht nicht aktiv.

## [1.0.0-alpha.93](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.92...v1.0.0-alpha.93) (2026-10-08)

### Führung und Kommunikation

**Funkplan in Befehle übernehmen**: Der Funkplan kann jetzt direkt in einen neuen Befehl übernommen werden. Dabei werden Baum und Kommunikationsskizze als Text im Abschnitt „Führung und Kommunikation" eingefügt. Die Funktion steht neben „In Lagebericht übernehmen" zur Verfügung, sofern das Modul Aufträge freigegeben ist und Schreibrechte vorliegen.

**Sprechgruppen zeigen Führungsstelle als Teilnehmer**: In der Sprechgruppen-Ansicht erscheint die eigene Führungsstelle nun als erster Teilnehmer jeder Sprechgruppe mit Rufname und Verweis auf die Einsatzdaten. Kann die Führungsstelle nicht geladen werden, wird dies entsprechend angezeigt.

**Fernmeldeskizze zeigt Führungsmittel und Funktionen**: Die Kästen in der Fernmeldeskizze zeigen nun Führungsmittel (EAL/UEAL bei eingetragener Leitung) und Führungsfahrzeuge der Einheiten mit taktischen Zeichen. Der Kasten „Einsatzleitung" zeigt besetzte Sachgebiete S1–S6. Fehlen Informationen zu Fahrzeugen oder Stab-Besetzung, wird die Quelle genannt.

### Bedienung und Barrierefreiheit

**Alarmton-Knopf mit klarerem Zustand**: Der Alarmton-Knopf zeigt den aktuellen Zustand nun deutlicher an („Ton bereit – stummschalten", „Ton stumm – einschalten", „Ton wird geprüft – freischalten", „Ton blockiert – freischalten"). Dies verbessert die Barrierefreiheit.

**Rückfragen mit aussagekräftigen Handlungstexten**: Rote Bestätigungsdialoge zeigen nun klare Handlungsanweisungen wie „Einheit auflösen", „Abschnitt auflösen", „Tier stornieren" oder „Stichwort löschen" statt eines allgemeinen „OK".

**Erklärtexte entfernt**: In den Bereichen Rahmen, Alarm, Sprungpalette, Chat, Dokumentenverwaltung, Presse und Infotelefon wurden überflüssige Erklärtexte entfernt, um die Oberfläche aufgeräumter zu gestalten.

**Verbesserte Farbkontraste bei Status-Kennzeichnungen**: Status-Kennzeichnungen (z.B. bei Kartenhintergründen, Offline-Karten) verwenden nun definierte Statusrollen, die sowohl bei Tag als auch bei Nacht ausreichenden Kontrast bieten.

### Lagekarte

**Zuverlässigere Uploads großer Dateien**: Das Hochladen von Kartenhintergründen und Chat-Anhängen zeigt nun einen Fortschritt an und nutzt ein verlängertes Zeitlimit von 120 Sekunden. Dies verhindert Abbrüche bei größeren Dateien über langsame Verbindungen. Fehlermeldungen erscheinen direkt an der Upload-Stelle statt in einem Toast.

### Sicherheit

**TOTP-Einrichtung nur mit aktuellem Passwort**: Die Einrichtung der Zwei-Faktor-Authentifizierung erfordert nun die Eingabe des aktuellen Passworts. Dies verhindert, dass jemand mit Zugriff auf eine fremde Sitzung den Kontoinhaber aussperren kann.

### Wetterinformationen

**Stabile Unwetterhinweis-Darstellung**: Die Anzeige von Unwetterhinweisen arbeitet nun zeitzonenunabhängig zuverlässig.

### Druckfunktionen

**Safari-Druckprüfung dokumentiert**: Die Druckausgaben wurden in Safari 27.0.1 geprüft und dokumentiert. Erkannte Abweichungen sind als separate Aufgaben vermerkt.

### Betrieb und Dokumentation

**Webcam-Dienst der Autobahn-API**: Der leere Webcam-Dienst der Autobahn-API wurde als nicht verfügbar abgeschlossen. Weitere Prüfungen sind nicht vorgesehen.

**Richtlinie für UI-Entwürfe**: Größere Gestaltungsänderungen (neue Seiten, Module, Rahmenumbauten) werden künftig mit Entwürfen über Claude Design dokumentiert.

## [1.0.0-alpha.92](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.91...v1.0.0-alpha.92) (2026-10-08)

### Wichtige Änderungen

Keine Breaking Changes in diesem Release.

### Schäden

- Die Schadenliste lädt große Bestände jetzt seitenweise nach – beim Scrollen erscheint ein „Ältere laden"-Knopf
- Suche, Spaltenfilter und Sortierung der Schadenliste werden jetzt serverseitig verarbeitet, was die Performance bei vielen Einträgen deutlich verbessert
- Die Kopfzeile zeigt „x von N geladen", wenn noch nicht alle Schäden geladen sind
- Auswahlfelder für Schäden (z.B. bei Chat-Bezügen oder Auftrags-Zuweisungen) laden eine schlanke Auswahlliste statt aller Details

### Presse und Öffentlichkeitsarbeit

- Das Presse-Log trennt jetzt offene und erledigte Medienkontakte
- Offene Medienkontakte werden vollständig angezeigt, erledigte können seitenweise mit „Ältere laden" nachgeladen werden
- Die Medienlage und Zähler in der Kopfzeile berücksichtigen den gesamten Bestand, auch nicht geladene erledigte Kontakte
- Deeplinks auf noch nicht geladene Medienkontakte holen diese automatisch einzeln nach

### Aufträge und Befehle

- Die Auftragsliste lädt abgeschlossene Aufträge jetzt erst auf Anforderung und seitenweise
- Offene Aufträge werden sofort geladen, abgeschlossene erscheinen beim Öffnen des Bereichs mit „Ältere laden"-Funktion
- Die Zähler für offene und abgeschlossene Aufträge basieren jetzt auf serverseitigen Kennzahlen
- Deeplinks auf noch nicht geladene Aufträge holen diese automatisch einzeln nach
- Die Reiter heißen jetzt „Einzelaufträge" und „Einsatzbefehle" statt nur „Einzelauftrag" und „Einsatzbefehl"

### Einsatztagebuch

- Der „Erfassen"-Knopf zeigt ab mittleren Bildschirmen die Tastenkombination als Symbol
- Der Anhang-Knopf zeigt den Kurzgrund direkt am Knopf statt in einer separaten Zeile
- Die Hinweise zu „Anhänge entfernen" und „Von/An setzen" erscheinen direkt am jeweiligen Knopf
- Überflüssige Hinweiszeilen in der Erfassungsmaske wurden entfernt

### Meldungen und Lageberichte

- Der Knopf „In Lagebericht übernehmen" zeigt während des Ladens eine Ladeanzeige statt nur eines Tooltips
- Erklärtexte wurden durch direkt sichtbare Informationen ersetzt

### Lagekarte

- Der Leerzustand bei Gefahren zeigt jetzt „Gefahrengebiet zeichnen" als Handlungsaufforderung
- Die Skizzenfläche unterstützt jetzt Tastatur-Shortcuts (aria-keyshortcuts)

### Kräfte und Mittel

- Überflüssige Erklärtexte bei Einheiten, Abschnitten, Kräften und Stab wurden entfernt
- Die Kurzbezeichnung faltet jetzt ohne Berücksichtigung von Groß-/Kleinschreibung
- Die Zeitachsen-Abfrage erscheint nur noch, wenn die Freigabe für Einheiten aktiviert ist
- Vorausgewählte Werte bleiben auch dann sichtbar, wenn die ursprüngliche Auswahl nicht mehr verfügbar ist
- FMS-Status-Ziffern können jetzt per Tastatur-Shortcuts gesetzt werden (aria-keyshortcuts)

### Druck und Export

- Druckvorschau zeigt bei fehlenden Zugriffsrechten jetzt „Kein Zugriff: …" auch an abgewählten Blöcken
- Vollständige Listen (für Druck, Einsatzbericht, Lage-Snapshot) werden weiterhin ohne Blätterung geladen

### Betrieb und Installation

- Die CI-Pipeline ist jetzt robuster gegen langsame oder hängende Paketquellen: apt-Schritte haben Zeitlimits und werden bei Bedarf wiederholt

## [1.0.0-alpha.91](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.90...v1.0.0-alpha.91) (2026-10-07)

### Wichtige Änderungen

**Verschlüsselung von Sicherungen:** Sicherungen können jetzt mit age verschlüsselt werden. Die neue Startoption `--backup-empfaenger` (oder Umgebungsvariable `LIFELINE_BACKUP_EMPFAENGER`) nimmt öffentliche X25519-Schlüssel entgegen. Automatische Sicherungen, manuelle Backups über `lifeline-hub backup` und der Download über die API liefern dann `.sqlite.age`-Dateien aus. Die Wiederherstellung entschlüsselt mit `--identitaet` (Datei oder stdin). Ohne Empfänger bleibt alles beim bisherigen Klartext; der Start warnt einmal. Die CLI bietet `--unverschluesselt` für Klartext-Backups trotz konfigurierter Verschlüsselung.

**HEIC-Decoder austauschbar:** Der HEIC-Decoder (libheif, LGPL 3.0) lässt sich jetzt ohne Neubau ersetzen. Mit `--heic-decoder-verzeichnis` (oder `LIFELINE_HEIC_DECODER_VERZEICHNIS`) können Sie angepasste Versionen von Glue-Code und WASM bereitstellen. Jedes Release enthält ein Paket mit den Quellen der verwendeten Bibliotheksversionen. Der Lizenzhinweis ist über das Benutzermenü verlinkt.

**Dokumentation Verschlüsselung:** Die Betriebsdokumentation weist jetzt explizit darauf hin, dass Datenträgerverschlüsselung für Mini-PC/ELW und Geräte mit Desktop-App oder Browser erforderlich ist. Die App verschlüsselt die Datenbank nicht selbst; Sicherungen auf USB-Medien gehören auf verschlüsselte Datenträger.

### Druck

**Einsatztagebuch:** Überlange Einträge (z. B. freigegebene Lageberichte mit vollem Text) beginnen jetzt auf der ersten Seite, statt diese leer zu lassen und auf Seite 2 zu rutschen. Kurze Einträge bleiben wie bisher ungebrochen.

**Abschnittstitel:** In Firefox bleiben Abschnittstitel jetzt bei ihrem Text und stehen nicht mehr allein am Seitenende. Die Darstellung in Chromium bleibt unverändert.

**Meldebild:** Das Meldebild ist im Druck auf A4 jetzt lesbar. Die Spaltenbreiten werden sinnvoll verteilt, Namen umbrechen höchstens auf zwei Zeilen, Spaltenköpfe brechen nur zwischen Wörtern. Das Ergebnis passt auf wenige Seiten statt auf über 40.

### Lagekarte

**Einsatzort verorten:** Das Verorten des Einsatzorts auf der Lagekarte sendet jetzt nur noch die Koordinaten und überschreibt nicht mehr versehentlich zwischenzeitlich geänderte Kopfdaten (Leitstellennummer, Stichwort, Sachverhalt).

### Verwaltung

**Protokollierung:** Zugangsänderungen durch Administratoren werden jetzt protokolliert: Benutzer anlegen, deaktivieren, reaktivieren, Rolle ändern, Zweitfaktor zurücksetzen, Anmeldeweg schalten. Das Protokoll hält fest: handelnde Person, Ziel, Detail, Quell-IP, Zeitpunkt. Aufbewahrung 365 Tage.

### Bedienung

**Modulnamen:** Alle Module tragen jetzt einen einheitlichen Namen in Überschrift, Menü, Ortspfad und Tab. Die Kurzbeschreibung steht als zweite Zeile im Modulmenü und in der Sprungpalette. Leere Lagemeldungen bieten einen Link „Zu den Meldungen".

**Einsatzabschluss:** „Einsatz abschließen" steht jetzt am Ende der Einsatzdaten (statt im Einsatztagebuch), nur für die Einsatzleitung sichtbar. Die Rückfrage sagt deutlich „Einsatz endgültig abschließen".

**Rückfragen:** Rote Rückfragen (löschen, stornieren, auflösen) nennen jetzt die Handlung im Text und beschreiben die Folge klar.

**Erklärtexte reduziert:** Zweck-Absätze unter Titeln, Feld-Tooltips mit „Leer = …", lange Rechte-Erklärungen und ausführliche Rückfragen sind in den Einstellungen, Stammdaten, Verwaltung und Kartenquellen entfernt. Platzhalter zeigen den wirksamen Wert, Rechtegründe stehen kompakt als „Nur Ansicht · Grund", Rückfragen haben einen Satz zur Folge. Die Einsatznummer zeigt eine Vorschau ihrer Form.

### Benutzermenü

**Lizenzen:** Das Benutzermenü enthält jetzt einen Eintrag „Lizenzen", der den Lizenzhinweis zu Drittanbieter-Bibliotheken öffnet.

## [1.0.0-alpha.90](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.89...v1.0.0-alpha.90) (2026-10-07)

### Navigation und Orientierung

Klarere Orientierung in der Anwendung:

- **Seitentitel im Browser-Tab** zeigen jetzt das aktuelle Modul und den Einsatz (z. B. „Einsatztagebuch · Großlage Nord · lifeline-hub")
- **Brotkrumenpfade (Breadcrumbs)** zeigen in allen Modulen den Weg: Im Einsatztagebuch, auf der Lagekarte, im Meldebild und in den Einstellungen wird der Einsatzname mit angezeigt
- **Kompaktere Darstellung auf mobilen Geräten**: Der Einsatzname im Breadcrumb wird bei Platzmangel gekürzt, der vollständige Name erscheint beim Überfahren
- **Einsatzstatus** wird nicht mehr als Chip am Seitentitel angezeigt, sondern als beschriftetes Feld „Einsatzstatus: Abgeschlossen" bei abgeschlossenen Einsätzen
- **Einsatzwechsler** hebt den aktuellen Einsatz optisch hervor; ein Klick darauf bleibt im aktuellen Modul statt zu den Stammdaten zu springen
- **Rückweg zur Arbeit**: Von Profil und Verwaltung führt ein „Zurück zu <Einsatz>"-Link direkt zum zuletzt geöffneten Modul des Einsatzes
- In der Einsatzliste wird der Reiter „Aktiv" jetzt einheitlich „Offen" genannt

### Lagekarte

Einfacheres Platzieren von Elementen auf der Karte:

- **Fadenkreuz in der Kartenmitte** zeigt während des Platzierens, wo das Element erscheinen wird
- **Tastenkürzel-Hinweise (z. B. Esc)** werden nur noch angezeigt, wenn die Esc-Taste tatsächlich den aktuellen Schritt abbricht
- **Statusanzeige statt Anleitungstext**: Die Karte zeigt den aktuellen Zustand (z. B. „Platzierung") statt ausführlicher Bedienhinweise
- **Auf mobilen Geräten** (unter 768 px Breite) wird der Breadcrumb ausgeblendet, um mehr Platz für die Karte zu schaffen

### Einsatztagebuch

- **Kompakterer Breadcrumb**: Der Pfad zeigt „Einsätze ›" statt den vollständigen Einsatznamen, der Einsatzname steht im Einsatzwechsler – dadurch bleibt die Kopfzeile auch bei 1440 px Breite einzeilig und die Zeitachse zeigt mehr Einträge

### Betroffene und Kräfte

Deutlich bessere Performance bei großen Datenmengen:

- **Virtualisierung großer Listen**: Ab 201 Personen oder Einheiten werden nur noch die sichtbaren Zeilen plus Puffer gerendert – Listen mit 1.000+ Einträgen scrollen flüssig
- **Optimiertes Rendering**: Tabellenzellen, Personenkarten und Boards werden nur noch bei tatsächlichen Änderungen neu gezeichnet
- **Deeplinks funktionieren auch bei großen Listen**: Direktlinks zu einzelnen Personen (z. B. `?person=123`) rendern die Zielzeile auch außerhalb des Sichtbereichs

### Aufträge und Nachforderungen

- **Flüssigeres Auftragsboard**: Optimiertes Rendering auch bei vielen Aufträgen, ab 51 abgeschlossenen Aufträgen wird virtualisiert gescrollt
- **Deeplinks zu Aufträgen** (`?auftrag=xyz`) funktionieren zuverlässig auch bei vielen Einträgen

### Suchfunktionen

- Der Button „Erneut suchen" wird jetzt in normaler Schriftgröße dargestellt

## [1.0.0-alpha.89](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.88...v1.0.0-alpha.89) (2026-10-07)

### Betroffene

- Die Kürzeleingabe für Betroffene erklärt nun die verwendeten Sonderzeichen (skt, sku, #, @) direkt beim Eingabefeld
- Dialogtitel und Rückmeldungen verwenden verständliche Formulierungen statt Kürzel (z.B. „Unfallhilfsstelle auflösen?" statt des internen Kürzels)
- Beim Auflösen von Unfallhilfsstellen wird nun die Anzahl der noch belegten Personen angezeigt
- Gesperrte Aktionen zeigen den Grund direkt im Knopf (z.B. „Auflösen (noch n belegt)" oder „Patient zuweisen · niemand wartet")

### Betreuung und Verpflegung

- Betreuungsräume zeigen nach der Belegung eine aussagekräftige Rückmeldung (Handlung und betroffenes Objekt) statt nur „Erfolgreich"
- Bei Verpflegungsdaten erscheint die Erklärung „EP = Essensportionen" direkt am ersten Eingabefeld
- Die Zeitangabe „Stand" wird in allen Verpflegungsvorschlägen als Uhrzeit dargestellt
- Feldhilfen nutzen nun Platzhalter; Leerzustände beschreiben klar den aktuellen Zustand ohne ausführliche Erklärtexte
- Nur-Ansicht-Bereiche zeigen „Nur Ansicht · Grund" als kompakte Information

### Unfallhilfsstellen

- Rückfragen und Dialoge verwenden durchgängig verständliche Formulierungen
- Leerzustände und gesperrte Funktionen informieren direkt über den aktuellen Zustand

### Schichtverwaltung

- Der Schicht-Dialog zeigt Informationen zum Rhythmus erst nach der Auswahl der Einheiten an, wenn diese Angabe tatsächlich erforderlich wird
- Vor der Einheitenauswahl erscheint kein irreführender Hinweistext mehr

### Tiere

- Dialoge und Statusanzeigen verwenden kompakte Zustandsinformationen statt ausführlicher Erklärtexte

## [1.0.0-alpha.88](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.87...v1.0.0-alpha.88) (2026-10-07)

### Wichtige Änderungen

Die Anwendung nutzt jetzt gestuft klebende Kopf- und Navigationsbereiche. Bei schmalen Bildschirmen bleibt die Betriebszeile (Offline-Hinweise, Verbindungsstatus) beim Scrollen sichtbar, ab mittleren Bildschirmen der gesamte Seitenkopf. Das Modulmenü ist am Tablet standardmäßig eingeklappt und lässt sich über einen neuen Griff öffnen oder schließen; ab großen Bildschirmen bleibt es automatisch geöffnet. Tabellenköpfe positionieren sich unterhalb des klebenden Rahmens.

### Einsatztagebuch

Die Zeitachse zeigt jetzt eine kompaktere Zeilenform: Verfasser und Meldeweg stehen einzeilig in der Metazeile, das Zeilenmenü erscheint am Ende dieser Zeile statt in einer separaten Spalte. Systemeinträge (z. B. automatisch erzeugte Status- oder Wechselmeldungen) lassen sich über einen neuen Schalter „Systemeinträge zeigen" ausblenden; der Schalter zeigt im ausgeschalteten Zustand die Anzahl der ausgeblendeten Einträge. Dieser Filter wirkt in Liste, Zählung, Druck und URL. Ein Sprung auf einen ausgeblendeten Eintrag blendet die Systemeinträge wieder ein und meldet das sichtbar.

### Lagekarte

Gesperrte Sprungaktionen im Objekt-Inspektor („Im Fachmodul öffnen", „ETB", „Gefahrenmatrix bearbeiten") zeigen den Grund der Sperrung jetzt sichtbar im Knopftext oder daneben – nicht mehr nur als Tooltip, der auf Touch-Geräten nicht erscheint.

### Kräfte und Mittel

Die Disponierung von Material, Personal und Fahrzeugen erfolgt nicht mehr durch sofortige Auswahl im Seitenkopf, sondern über einen „…disponieren"-Knopf, der ein Erfassungsformular mit explizitem Absenden-Knopf öffnet. Die Mengenfelder tragen jetzt Pflicht-Namen, erlauben nur ganze Zahlen ab 1 und zeigen keine englischen Stufenknopf-Beschriftungen mehr.

Die Einheiten-Gliederung stellt Knoten am Handy als Block aus zwei Zeilen dar (Name und Typ, darunter Ist/Soll/Führer); der Einzug ist unter mittleren Bildschirmen schmaler. Aufklapp-Auslöser in Tabellen stehen nun neben der Kennung in derselben Zeile und brechen nur bei Platzmangel um. In der Personalübersicht fließt die Namensspalte, übrige Spalten nutzen Zahlbreite; Funktion, Träger, Fahrzeug und Einheit weichen gestaffelt aus. Bei 1440 und 1180 Pixeln Breite ist kein Querscrollen mehr nötig.

Im Meldebild stehen Status, Rückmeldung und Auftrag ganz vorn; Funkrufname und Mittel erscheinen erst ab sehr großen Bildschirmen, die Einheit fließt. Bei 1440 und 1366 Pixeln entfällt das frühere Querscrollen vollständig. Getönte Zeilen nennen ihren Grund als Wort in der Statusspalte („Rückm. überfällig", „keine Rückm.", „N Ausfall"). Filter nutzen deutsche zugängliche Namen, die Suche zeigt keinen englischen Lupenknopf mehr. Zahlen vor Wörtern in Gruppen und Verdichtungszeilen erhalten sichtbare Trenner, FMS-Status erscheinen überall als „S4 · Wort", die Gesamtstärke als „Σ", Einheitenzahlen mit „direkt"/„inkl. UA", „verfügbar" statt „frei".

### Betroffene und Tiere

Die Erfassung von betroffenen Personen und Tieren erfolgt jetzt in einer gemeinsamen Maske. Nebenwege (z. B. Nacherfassung, Druck, Export) stehen unter „Weitere Angaben". Unter mittleren Bildschirmen erscheint der Auslöser „Weitere" vor den Hauptfeldern, damit die erste Personenzeile bei 390 Pixeln Breite vollständig im ersten Bildschirm liegt. Die Stammdaten-Felder nutzen ein Datenraster, die medizinische Spalte steht ab mittleren Bildschirmen zuerst. Tiere gehen jetzt ins Feldbudget der Betroffenen ein. Die Sichtungszeile zeigt kompaktere Darstellung.

### Kommunikation

Meldungen zeigen am Handy den Wortlaut vor Weg, Art und Bearbeiter. Statt des Kennzahlenbands erscheint eine Zeile, statt der Richtungs-Segmentleiste ein Filterknopf, damit der Wortlaut der ersten Karte bei 390×844 Pixeln vollständig im ersten Bildschirm liegt. Die Erfassungsmaske zeigt eingeklappt Wortlaut, Absender und Empfänger; der Kopf von „Weitere Angaben" nennt jede Abweichung von der Vorgabe, ein Prüffehler darin klappt ihn automatisch auf. Der Fokus liegt beim Öffnen und nach jeder Vorbelegung im Wortlaut.

Meldungen und Erinnerungen werden jetzt in Phasen geladen: ohne Parameter nur offene, abgeschlossene seitenweise über einen „Ältere laden"-Knopf. Kennzahlen stammen aus einer gruppierten Abfrage. Verlinkte Meldungen zählen zu den geladenen, ein zweiter Verweis auf dieselbe Meldung schaltet erneut um. Die Personenauswahl verzichtet auf Freitexte für Auswahlfelder, Sprungpalette und Chat-Bezug und ist offline lesbar. Antworten werden mit gzip oder Brotli komprimiert, wenn sie mindestens 1 KiB JSON umfassen.

### Führung

Auf der Einsatzkachel steht die eigene Rolle jetzt als „Deine Rolle: …" in Klartext statt als Rohwert. Einheiten zeigen die Stärke-Position in Klartext und erklären einen Führer ohne Einheitsführer-Merkmal. Zähler in Mitgliedern, Lageberichten, Chat und Befehlen verwenden bei eins die Einzahl. Die Abschnittszeile im Führungsüberblick hält die Stärke auch bei schmaler Liste neben dem Namen.

### Verwaltung

Fehlende Rechte werden nicht mehr als Info-Kasten, sondern als Statuszeile mit Marke „Nur Ansicht" und dem Grund in wenigen Wörtern angezeigt; der Grund bleibt ohne Hover sichtbar. Die langen Modulsätze („… sind nur noch lesbar", „die Werte stehen hier zum Nachlesen") entfallen. Die Marke nennt den Grund je nach Kontext (z. B. „nur System-Admin", „Einsatz beendet", „nur Führungspersonal").

Abgelehnte Speichervorgänge bei Einsatz anlegen, Zugriff, Gefahrenmatrix und Benutzerverwaltung erscheinen nicht mehr im Toast, sondern im Dialog oder an der Seite, bis zum nächsten Absenden. Die letzte Einsatzleitung lässt sich weder entfernen noch herabstufen, der letzte aktive Admin und das eigene Konto nicht deaktivieren; der Grund steht sichtbar neben der gesperrten Aktion. Die eigene Herabstufung ohne Systemrolle fragt nach. „Deaktivieren" wirkt ohne Rückfrage.

Voreingestellte Werte heißen jetzt durchgängig „Vorgabe" statt „Default", „Fallback" oder „Standard". Platzhalter nennen den Wert, der leer gilt (z. B. Zeitzone „Gerätezeit", Meldungsfrist 5 Minuten, Rückmeldefrist 60). Die Einsatz-Einstellungen zeigen in Platzhaltern die Vorgabe der Organisation oder – falls nicht gesetzt – die des Systems.

Die Bedienoberfläche verzichtet jetzt durchgängig auf erklärende Sätze, die beschreiben, was Felder tun oder wie sie funktionieren. Stattdessen zeigen Komponenten ihren Zustand direkt (z. B. „Aktualisierung fehlgeschlagen · Stand womöglich veraltet", „Kopieren fehlgeschlagen", „Update lädt", „Bau gestartet"). Dies betrifft Aufbewahrung, Anmeldung, Profil, Geräte, Wetter, Offline-Karten und allgemeine Bausteine.

### Betrieb und Installation

Die Kopfleiste zeigt „WARTET" statt „QUEUE", der Knopf der Betriebszeile heißt „Alte Offline-Daten ansehen". Profil und Anmeldung sagen „Zweiter Faktor", „Wiederherstellungscode" und „Schlüssel" statt 2FA, TOTP, Recovery und Secret. Die Anmeldung erklärt, wer ein vergessenes Passwort zurücksetzt.

Offline-Karten zeigen die URL-Maske mit Prüfung auf https und .mbtiles statt eines beschreibenden Kastens. Die Sektion trägt Titel und Liste ohne Absatz über MBTiles und Prep-Phase; ohne Admin-Recht steht „Nur Ansicht · nur System-Admin". Region-Picker und Übernahme-Dialog verlieren ihre Erklärabsätze, die Meldungen nennen den Zustand.

Der Browserspeicher-Zugriff für Aktiv-Merker von Entwürfen läuft jetzt über die gesicherten Hilfsfunktionen, die einen gesperrten Speicher selbst abfangen.

## [1.0.0-alpha.87](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.86...v1.0.0-alpha.87) (2026-10-07)

### Bedienung

#### Sprungpalette auf Touchscreens

Die Sprungpalette erkennt jetzt automatisch Touch-Bedienung und passt sich an:

- Schließen-Button (mindestens 48 px groß) statt Esc-Taste-Hinweis
- Präfixe (Meldung, Auftrag, Lage) als antippbare Chips statt Tastaturkürzel
- „Öffnen" in der Vorschau statt Enter-Hinweis
- Keine Tastaturmarken in Fußzeile und Zeilen

An Geräten mit Tastatur und Maus bleibt alles wie gewohnt.

#### Klarere Beschriftungen

**Fortschaltknöpfe** benennen jetzt die Handlung statt den Zielstatus:
- Meldungen: „Weitergeben" statt „Weitergegeben", „Als Auftrag erteilen" statt „Erteilt"
- Aufträge: „Erteilen" statt „Erteilt", „Als erledigt melden" statt „Gemeldet"
- Nachforderungen: „Weitergeben" statt „Weitergegeben", „Bewilligen" statt „Bewilligt"
- Dienststatus: „Dienst übernehmen" statt „Im Dienst", „Dienst beenden" statt „Außer Dienst"

**Erinnerungen** heißen jetzt:
- „Erübrigt (zur Kenntnis)" statt nur „Zur Kenntnis"
- „Erledigt (durchgeführt)" statt nur „Erledigt"
- Hover-Tooltips entfallen (Text spricht für sich)

**Meldungsseite** zählt „Bestätigung überfällig" statt „Alarmiert".

**Gesperrte Funktionen** zeigen den Grund direkt im Button:
- „Patient aufnehmen (Keine Berechtigung)" statt nur im Tooltip
- Auch bei „Material zuordnen" sichtbar

### Einsatzverwaltung

#### Einsatzdaten auf schmalen Bildschirmen

Die Einsatzdaten-Seite nutzt auf Smartphones (unter 768 px Breite) den Platz besser aus:

- Lagedaten: Etikett steht über dem Wert statt daneben
- Knöpfe („Führungsstelle eintragen", „Lagedaten eintragen") brechen um, wenn der Platz nicht reicht
- Zugriffstabelle: zwei Spalten statt vier; Führungsstelle als zweite Zeile unter dem Namen, „Entfernen"-Button unter dem Rollenfeld

Die Seite passt jetzt auf 390 px Breite ohne Verkleinerung durch den Browser.

## [1.0.0-alpha.86](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.85...v1.0.0-alpha.86) (2026-10-07)

### Wichtige Änderungen

- **Offline-Speicher**: Das Einsatztagebuch wird nur noch in den Hauptansichten offline verfügbar gehalten. Freie Filter- und Zeitfenstervarianten werden nach 5 Minuten aus dem Speicher entfernt, um Speicherplatz zu sparen.
- **Browserspeicher**: Bei gesperrtem localStorage (z. B. im privaten Modus oder bei vollem Speicher) bleibt die Anwendung bedienbar. Die Anmeldung funktioniert weiterhin, auch wenn keine lokalen Einstellungen gespeichert werden können.

### Einsatztagebuch

- **Bedienung am Smartphone**: Beim Anlegen von Einträgen aus tief gescrollten Positionen öffnet sich der Erfassungsdialog korrekt. Sprünge zu Einträgen brechen bei Serverfehlern ab, statt endlos zu versuchen.
- **Personenbilanz**: Die Bilanz im Einsatzbericht ist nun in drei Gruppen gegliedert (Nach Sichtung, Nach Personenstatus, Nach Verbleib) und am Smartphone lesbar dargestellt.
- **Druckansicht**: Einsatzberichte und ETB-Drucke sind am Smartphone optimiert – Zeitangaben brechen mehrzeilig um, Tabellen scrollen in sich, Metadaten (Typ, Von/An, Erfasser) stehen platzsparend in der Inhaltszelle.
- **Sprung zum Eintrag**: Links „Zum ETB-Eintrag" auf Lageberichten, Befehlen und Pressemitteilungen erscheinen jetzt als deutlich sichtbare Schaltflächen mit ausreichendem Abstand zu anderen Bedienelementen.

### Lagekarte

- **Gesperrte Kartengrundlagen**: Auf Touchgeräten wird erklärt, warum eine Grundlage nicht verfügbar ist (z. B. nicht konfiguriert). Ein Fingertipp auf ein gesperrtes Segment zeigt den Sperrgrund unter der Leiste an.
- **Ohne Karte**: Die Grundlage „Ohne Karte" heißt jetzt verständlicher und zeigt einen Hinweis direkt auf der Karte, der die schwarze Fläche erklärt.
- **Zeigerkoordinate**: Die Koordinate wird nur noch bei feiner Zeigersteuerung (Maus) angezeigt, nicht auf Touchgeräten.

### Kräfte und Mittel

- **Fahrzeuge**: Der Besetzungsstatus wird als beschriftete Karte dargestellt. „Besatzung nicht erfasst" erscheint neutral, Ist- und Soll-Besetzung sind klar beschriftet.
- **Statusfarben**: Statusangaben werden grundsätzlich mit Text dargestellt, nicht nur mit Farbe. Rot wird ausschließlich für Gefahrensituationen verwendet, nicht für neutrale oder organisatorische Zustände.
- **Verwaltungstabellen am Smartphone**: Benutzer-, Fahrzeug-, Personal-, Sprechgruppen- und Materialtabellen sind am Smartphone und Tablet bedienbar. Spalten lassen sich ein- und ausblenden, Status und Aktionen stehen rechts fixiert, Aktionen öffnen sich bei schmalen Bildschirmen im Menü.
- **Besatzungsrückmeldung**: Kräfte ohne Besatzungsrückmeldung zeigen einen deutlichen Button „Zuweisen" mit zugänglichem Namen.

### Betroffene

- **Betreuungsstellen am Smartphone**: Spalten sind nach Wichtigkeit sortiert (Belegung zuerst), unter schmalen Bildschirmen steht „Belegung melden" direkt bei der Kennung.
- **Datensicht-Filter**: Spaltenfilter zeigen ihre Beschriftung als Präfix auch nach der Auswahl. Leere Ergebnislisten erklären „Keine Treffer für die gewählten Filter" mit Möglichkeit zum Zurücksetzen, statt nur „Keine Daten" zu zeigen.
- **Personenbilanz**: Einheitliche Darstellung mit Großbuchstaben, Gliederung in Gruppen, Vermerk trennt „Tot" und „Verstorben", „Personen gesamt" statt unklarer Summenzeile.

### Kommunikation

- **Chat am Smartphone**: Kanäle können jetzt auch am Smartphone angelegt werden – über eine neue Schaltfläche „+ Kanal" neben der Kanalliste.

### Führung

- **Aufträge und Befehle**: Die beiden Reiter sind klar getrennt. Der Reiter „Befehle" steht in der URL, Brotkrume und Zurück-Navigation führen korrekt dorthin. Im Reiter „Befehle" heißt alles Befehl, Schaltflächen sind eindeutig beschriftet.
- **Erteilungszeit**: Auftrags- und Befehlskarten zeigen die Erteilungszeit sichtbar und beschriftet an.
- **Stab am Smartphone**: Die Ansicht „Stab" und das Informationstelefon sind am Smartphone bedienbar. Aktionen stehen unter dem Inhalt, Felder sind umrandet, Texte umbrechen korrekt.
- **Sichtungsangaben**: Sichtungsteile (z. B. „T3 · E2 · VER 1") brechen nur noch an Trennpunkten um, nicht mitten im Teil.

### Verwaltung

- **Seitenleiste**: Die Verwaltungs-Seitenleiste klebt ab mittleren Bildschirmen, scrollt in sich und holt den markierten Eintrag automatisch ins Sichtfeld.
- **Gliederungsbaum**: Der Lagezustand wird wie im Überblick dargestellt, „ohne Leiter" erscheint als beschrifteter Chip statt als gelber Farbpunkt.
- **Deaktivieren**: Das Deaktivieren von Einträgen fragt mit beschrifteter Schaltfläche nach, nicht nur mit „Bestätigen".

### Betrieb und Installation

- **Offline-Speicher begrenzt**: Die Offline-Warteschlange lädt gedrosselt und zählt Einträge ohne vollständige Nutzdaten. ETB-Entwürfe älter als 24 Stunden ohne Inhalt werden automatisch entfernt. Der Ortscache hält maximal 5000 Einträge für 30 Tage.
- **Persister-Stabilität**: Das Speichern des Lagebilds erfolgt gedrosselt, mit Einzelflug-Schutz und getrennten Köpfen, um Schreiblast zu reduzieren.
- **Serverzeit**: Die Serverzeit wird nur noch bei Abweichungen über 1 Sekunde oder nach 10 Minuten gespeichert, nicht bei jedem Tick.
- **IndexedDB-Upgrade**: Versionsprünge der Datenbank werden vermieden. Offene Tabs mit altem Code blockieren keine Upgrades mehr – jede Datenbank gibt ihre Verbindung bei künftigen Upgrades frei.

### Barrierefreiheit und Bedienbarkeit

- **Touch-Ziele**: Schaltflächen und interaktive Elemente haben die empfohlene Mindesthöhe für Touchbedienung (44 px). Abstände zwischen Zielen sind ausreichend.
- **Dialoge am Smartphone**: Erfassungsmasken (z. B. Serienerstellung, ETB-Filter) bleiben vollständig im Bildschirm. Datum- und Zeitauswahl öffnen sich als Blatt am unteren Rand, „Abbrechen" und „OK" sind immer erreichbar. Oberhalb des Blatts bleibt ein Streifen zum Wegtippen.
- **Fokus-Sichtbarkeit**: Fokussierte Elemente hinter fixierten Spalten werden durch Scroll-Padding freigehalten (WCAG 2.4.11).
- **Leere Rasterzellen**: Kennzahlen- und Datenraster ohne Inhalt zeigen die Hintergrundfläche statt grauer Kacheln.
- **UHS-Grundriss**: Die Darstellung passt sich der Inhaltsbreite an, Personenmarken haben Touch-gerechte Höhe, Drag-Aktionen sind beschriftet, gesperrte Materialzustände werden erklärt.

## [1.0.0-alpha.85](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.84...v1.0.0-alpha.85) (2026-10-06)

### Betrieb und Installation

- **Verbesserte Stabilität bei externen Dienstausfällen**: Die Anwendung begrenzt nun die Größe eingehender Antworten von externen Diensten (Geocodierung, Fachebenen, Authentifizierung) auf ein sicheres Maximum. Dies verhindert übermäßigen Speicherverbrauch bei fehlerhaften oder manipulierten Antworten.

- **Robustere Authentifizierung bei Netzproblemen**: Wenn der Authentifizierungsdienst (Identity Provider) nicht erreichbar ist, werden bereits abgerufene Konfigurationsdaten zwischengespeichert und weiterverwendet. Die Anwendung bleibt dadurch bei temporären Netzausfällen oder Problemen des Authentifizierungsdienstes einsatzfähig. Parallele Authentifizierungsanfragen werden gebündelt, um die Belastung externer Dienste zu reduzieren.

- **Optimierte Netzwerk-Kommunikation**: Die Verbindungen zu externen Diensten wurden überarbeitet, um Ressourcen effizienter zu nutzen und Fehler durch wiederverwendete Verbindungen zu vermeiden.

## [1.0.0-alpha.84](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.83...v1.0.0-alpha.84) (2026-10-06)

### Wichtige Änderungen

Alle Schreibendpunkte prüfen jetzt Eingabegrenzen und lehnen zu lange Texte, zu viele Empfänger oder zu komplexe Geometrien mit einer Fehlermeldung ab. Bestehende Daten bleiben unverändert, neue Eingaben müssen die Grenzen einhalten.

### Einsatztagebuch

- Eingabefelder zeigen ab 80 % der maximal zulässigen Länge einen Zeichenzähler an und verhindern das Absenden zu langer Einträge
- Die maximal zulässige Länge liegt bei 5.000 Zeichen pro Eintrag

### Lagekarte

- Schäden werden auf der Karte deutlich schneller geladen, da nur noch die für die Darstellung notwendigen Daten übertragen werden
- Beim Zeichnen von Flächen und Zonen wird die Anzahl der Stützpunkte begrenzt, um zu komplexe Geometrien zu verhindern
- Der Zähler beim Flächenzeichnen berücksichtigt jetzt auch den Schlusspunkt korrekt

### Aufträge und Befehle

- Pro Auftrag können maximal 50 Empfänger ausgewählt werden
- Die Liste der Empfänger wird automatisch von Duplikaten bereinigt
- Bei Aufträgen mit zu vielen Empfängern erscheint ein entsprechender Hinweis im ETB-An-Feld nur dann, wenn tatsächlich Empfänger abgeschnitten wurden
- Das Textfeld im Auftragsformular zeigt einen Zeichenzähler an, wenn die Eingabe lang wird
- Befehle werden schneller geladen, da zunächst nur Überschriften ohne die ausführlichen Abschnitte übertragen werden. Die Details werden erst beim Öffnen nachgeladen

### Lageberichte

- Lageberichte werden deutlich schneller geladen: Die Liste zeigt nur noch Überschriften, die Details werden erst beim Öffnen eines Berichts nachgeladen
- Beim Bearbeiten eines Entwurfs laden andere Sitzungen nur noch die geänderten Inhalte nach, nicht mehr den gesamten Bestand

### Betroffenen- und Schadenserfassung

- Schäden werden auf dem Dashboard schneller angezeigt, da nur noch die notwendigen Daten für die Übersicht geladen werden
- Die Schnellerfassung prüft bereits vor dem Hochladen, ob die eingegebenen Texte die zulässige Länge überschreiten
- Änderungen an Schäden werden gezielt nachgeladen: Andere Sitzungen holen nur noch die tatsächlich geänderten Einträge ab, nicht mehr die gesamte Liste
- Anhang-Änderungen werden effizienter übertragen und lösen nur noch das Nachladen der Anhangliste aus

### Meldungen und Nachforderungen

- Eingabefelder für Meldungen und Nachforderungen zeigen einen Zeichenzähler an und lassen maximal die vom Server erlaubte Länge zu
- Die Art einer Nachforderung ist auf 200 Zeichen begrenzt

### Kommunikation

- Chat-Eingabefeld zeigt den Zeichenzähler unterhalb der Eingabezeile an, die Treffgröße für Touchbedienung bleibt bei 72 Pixel
- Eingaben werden auf maximal 2.000 Zeichen begrenzt

### Presse

- Pressemitteilungen werden schneller geladen: Die Liste zeigt zunächst nur Überschriften, die vollständigen Texte werden erst beim Öffnen nachgeladen
- Das Presse-Log lädt Änderungen gezielt nach, anstatt bei jeder Aktualisierung alle Einträge neu zu übertragen
- Eingabefelder für Pressemitteilungen zeigen einen Zeichenzähler an und begrenzen die Eingabelänge

### Infotelefon

- Eingabefelder im Infotelefon begrenzen die Textlänge und zeigen bei längeren Eingaben einen Zeichenzähler an

### Kräfte und Mittel

- Sprechgruppen und Qualifikationen werden automatisch von Duplikaten bereinigt
- Die Anzahl der eingetragenen Sprechgruppen und Qualifikationen ist begrenzt

### Betrieb

- Listen werden nicht mehr mit veralteten Daten befüllt, wenn ein gezieltes Nachladen einzelner Einträge läuft
- Die Lagebericht-Vorschau in der Sprungpalette zeigt an, wenn ein Bericht nicht mehr vorhanden ist

## [1.0.0-alpha.83](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.82...v1.0.0-alpha.83) (2026-10-06)

### Wichtige Änderungen

- Die Datenbank wird automatisch migriert und enthält neue Indizes für Ablösungen, eine getrennte Tabelle für Kartenhintergründe sowie Erweiterungen für den Kachel-Proxy
- Offline-Kartendateien werden nach einem Neustart aufgeräumt; unvollständige Downloads (`.mbtiles.part`) werden automatisch gelöscht
- Der Karten-Service benötigt nun `tini` als PID 1 im Container-Image

### Lagekarte

- Kartenhintergründe werden schneller geladen: Die Bilddaten liegen in einer separaten Tabelle, sodass Listen und Metadaten ohne Übertragung großer Dateien abgerufen werden können
- Der Kachel-Proxy prüft jetzt die Koordinaten und lehnt ungültige Anfragen ab, bevor Ressourcen belastet werden
- Mehrere gleichzeitige Anfragen für dieselbe Kachel werden gebündelt und rufen die Quelle nur einmal ab
- Die Anzahl gleichzeitiger Kachel-Abrufe ist auf 32 begrenzt; darüber wird sofort mit „Service nicht verfügbar" geantwortet
- Der Kachel-Cache verdrängt alte Einträge effizienter im Hintergrund, ohne alle Daten zu lesen
- Proxy-Konfigurationen werden nur noch bei tatsächlichen Änderungen geschrieben, nicht bei jedem Abruf
- Offline-Regionen werden je Karte im Arbeitsspeicher gecacht, parallele Zugriffe öffnen die Datei nicht mehrfach
- Das Löschen einer Offline-Region wirkt sich nicht mehr auf andere Regionen aus
- Während eines laufenden Downloads kann die Region nicht gelöscht werden
- Der Kartenbau wird nach einer Frist abgebrochen (6 Stunden je Region, 72 Stunden für Weltkarten), damit der Bauplatz nicht dauerhaft blockiert bleibt
- Der Weltbau läuft nicht mehr im regelmäßigen Cron, kann aber weiterhin manuell gestartet werden
- Bauplätze werden vor jedem Bau und nach jedem Upload aufgeräumt; alte Dateien verbleiben bis zum erfolgreichen Abschluss
- Die Prüfsumme der Kartendateien wird direkt aus dem Bau-Werkzeug übernommen

### Kommunikation

- Meldungen und Aufträge werden über performante Aggregat-Zählungen ausgewertet, statt alle Listeneinträge zu laden
- Die Auftragsliste filtert jetzt im Datenbankzugriff nach Status, Richtung und Empfänger, was die Abfrage deutlich beschleunigt
- Empfänger werden gebündelt abgerufen, statt für jeden Auftrag einzeln nachzuschlagen

### Führung

- Die Einsatzliste prüft Tombstones, Aufbewahrungsfristen und Organisationsgrenzen direkt beim Datenbankzugriff, was die Abfrage beschleunigt
- Ablösungen werden über einen Index schneller ermittelt, ohne die gesamte Historie zu durchsuchen
- Organisationslabels werden nur noch für sichtbare Einsätze geladen

### Verwaltung

- Abgelaufene Sitzungen werden automatisch gelöscht, nicht nur bei der Authentifizierung übersprungen
- Verwaiste Anhänge werden einzeln in eigenen Transaktionen gelöscht, mit kurzen Pausen dazwischen, um die Datenbank nicht zu blockieren
- Die Write-Ahead-Log-Datei wird nach großen Löschvorgängen zurückgeschrieben, damit sie nicht dauerhaft groß bleibt

### Betrieb und Installation

- Live-Aktualisierungen werden gebündelt in 300-Millisekunden-Fenstern versendet, statt bei jeder Änderung einzeln
- Jeder Benutzer kann maximal 16 gleichzeitige Live-Verbindungen halten, insgesamt sind 512 erlaubt
- Live-Verbindungen enden automatisch nach 30 bis 45 Minuten; der Browser verbindet sich neu und prüft dabei Sitzung und Berechtigungen
- Kurze Verbindungsabbrüche werden ausgeblendet, ein Wiederaufbau-Hinweis erscheint erst nach 8 Sekunden
- HTTP/2-Verbindungen erlauben maximal 64 gleichzeitige Streams
- Uploads und Downloads sind auf 4 bzw. 8 gleichzeitige Vorgänge begrenzt; darüber wird mit „Service nicht verfügbar" und Wiederholungs-Zeitpunkt geantwortet
- Uploads für Einsatztagebuch-Anhänge und Schadenserfassungen haben keine Zeitbegrenzung mehr, andere Uploads werden nach 60 Sekunden ohne Datenfluss abgebrochen
- Downloads belegen ihren Platz bis zum Ende der Übertragung, nicht nur bis zum Start
- TCP-Keepalive ist an allen Verbindungen aktiv
- Die Anmeldung über OIDC, Passkey und Einmalcodes ist auf eine feste Anzahl offener Vorgänge begrenzt; bei vollem Speicher antwortet das System mit „Service nicht verfügbar"
- Öffentliche Anmeldungen werden je IP-Adresse gedrosselt (60 pro Minute)
- Eine ungültige Anfrage-ID wird durch eine Server-ID ersetzt, statt das Protokoll zu stören
- Pfade werden auf 256 Zeichen gekürzt, HTTP/1-Anfragen mit sehr großen Headern abgelehnt
- Gesperrte Quellen erzeugen maximal eine Warnmeldung pro Minute, statt bei jedem Versuch
- Lastabwurf, Schreibkonflikte und Überlastungen werden als Sammelzeilen protokolliert, nicht mehr einzeln
- Das Protokoll wird verlustbehaftet ohne Blockierung geschrieben
- Sicherheitslücken in Abhängigkeiten wurden durch Versionsübersteuerung behoben (seroval, source-map-js)

## [1.0.0-alpha.82](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.81...v1.0.0-alpha.82) (2026-10-05)

### Aufbewahrung und Datenschutz

- Bildhintergründe der Lagekarte (Luft- und Drohnenbilder, Pläne) werden nun bei der Schwärzung von Einsätzen vollständig entfernt – wie bereits zuvor bei Anhängen. Bisher blieben diese Bilder als Skelett erhalten.
- Bilder bereits geschwärzter Einsätze werden beim nächsten Aufbewahrungslauf automatisch nachträglich entfernt.

### Bedienung

- Die Sprungpalette (Strg/⌘+K) wurde grundlegend überarbeitet:
  - Die Markierung folgt jetzt nur noch der Mausbewegung, nicht mehr automatisch während der Tastatureingabe
  - Strg/⌘+Rücktaste löscht nun das gesamte Suchfeld auf einmal
  - Die Startansicht zeigt keine doppelten Einträge mehr
  - Schnellaktionen zeigen jetzt das Icon und den Namen des zugehörigen Moduls
  - Die Beschriftungen wurden überarbeitet (Objekt + Verb statt alter Formulierungen)
  - Das Design wurde kompakter: schmalerer Kopfbereich, einfachere Rahmen, einzeilige Fußzeile mit Kurzformen der Tastenkombinationen

## [1.0.0-alpha.81](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.80...v1.0.0-alpha.81) (2026-10-05)

### Wichtige Änderungen

- **Datenmodell:** Die Aufbewahrungsfristen werden jetzt mit einem Setzungszeitpunkt gespeichert. Nach dem Zurückspielen einer Sicherung beginnt die Karenzzeit ab dem ursprünglichen Fristablauf, nicht erst ab dem nächsten Prüflauf.
- **Anmeldung:** Benutzernamen werden beim Login nun ohne Berücksichtigung von Groß-/Kleinschreibung verglichen. Bestehende Konten mit kollidierenden Namen müssen vor der Migration eindeutig sein.

### Einsatztagebuch

- Auf Mobilgeräten wird beim Öffnen des Einsatztagebuches zunächst die Zeitachse angezeigt. Die Erfassungsleiste startet eingeklappt und öffnet sich erst beim Fokussieren.
- Das Textfeld für neue Einträge nutzt auf größeren Bildschirmen die volle Breite der Erfassungszeile.
- Auf Touchgeräten fügt die Enter-Taste einen Zeilenumbruch ein. Zum Senden wird die Schaltfläche „Erfassen" oder Strg+Enter verwendet.
- Entwürfe mit Inhalt können nur noch nach Rückfrage verworfen werden.
- Auf Mobilgeräten stehen Druck und Abschluss im Menü „Weitere", die Filterleiste kann ein- und ausgeklappt werden.
- Die Zeilenhöhe der Schnellerfassung passt sich nun korrekt der eingestellten Dichtestufe an.

### Lagekarte

- Die Karte gibt ihre Ressourcen (Zeichenwerkzeuge, Bilder, Hintergründe) nun zuverlässiger frei, auch bei längeren Laufzeiten oder häufigem Modulwechsel.
- Zeitangaben in Lagekarte, Historienbanner und Fachebenen-Inspektor werden in der eingestellten Anzeigezone formatiert.

### Kräfte und Mittel

- Im Funkplan und in anderen Baumansichten bleibt der Einzug von Untereinheiten nun auch bei Zeilenumbrüchen erhalten. Lange Einheitennamen oder Fahrzeugbezeichnungen rutschen nicht mehr unter das Aufklappsymbol.
- Taktische Zeichen nutzen jetzt die Version 4.1 der Einsatzzeichen-Bibliothek. Bisher fehlende Fachaufgaben werden nun abgeleitet dargestellt.
- Kennungen und Bezeichnungen in Tabellen und Listen sind als Links erkennbar und erfüllen die Mindesthöhe für Touch-Bedienung.

### Betroffene und Personen

- Die Einsatzleitung kann nun Zugriffe auf die Personenliste (Export und Druck) einsehen. Eine neue Schaltfläche „Listenzugriffe" zeigt eine Übersicht aller Zugriffe auf die Liste.
- Das Zugriffsprotokoll einzelner Personen enthält nun auch Export- und Druckvorgänge aus dem Erfassungsfenster.

### Unterstützungsanfragen (UHS)

- Pläne oder Grundrisse können nun als Hintergrundbild unter dem Platz-Layout hochgeladen werden. Im Bearbeitungsmodus stehen Funktionen für Helligkeit, Kontrast, Umkehrung und automatisches Einpassen zur Verfügung.

### Gefahren und Lage

- In der Gefahrenmatrix wird nun deutlich zwischen „nicht bewertet" und „keine Gefahr" unterschieden. Nicht bewertete Felder bleiben leer und werden gezählt.
- Gebiete können über eine Schaltfläche umbenannt werden statt über das kleine Stift-Symbol.

### Alarmierung und Benachrichtigungen

- Blockierte Desktop-Benachrichtigungen oder Alarmtöne werden nun angezeigt. Eine Geste irgendwo in der Anwendung schaltet den Ton frei.
- Desktop-Benachrichtigungen schließen sich automatisch, sobald der Tab wieder sichtbar ist oder die Meldung quittiert wurde.
- Verpasste Alarme werden nach einer Unterbrechung der Verbindung automatisch nachgeliefert.

### Chat und Kommunikation

- Zeitangaben im Chat und bei Nachforderungen werden in der eingestellten Anzeigezone formatiert.

### Verwaltung und Organisation

- Der Name der Organisation kann nun direkt auf der Einstellungsseite gespeichert werden.
- Formularseiten mit ungespeicherten Änderungen fragen vor dem Verlassen nach und warnen beim Schließen des Browsers.
- Modul-Overrides können nur noch von Systemadministratoren der eigenen Organisation des Einsatzes geändert werden, nicht mehr von Administratoren anderer Organisationen.

### Anmeldung und Zugriffssicherheit

- Benutzernamen werden automatisch von führenden und nachfolgenden Leerzeichen befreit und beim Login ohne Unterscheidung von Groß-/Kleinschreibung verglichen.
- Die maximale Länge von Benutzernamen beträgt 128 Zeichen, neue Passwörter ebenfalls 128 Zeichen.
- Das Hashing von Passwörtern bei der Anmeldung und bei Passwortwechseln ist nun ressourcenschonend gedrosselt.
- Bei entzogenem Einsatzzugriff (HTTP 403) wird die Live-Verbindung nicht mehr automatisch neu aufgebaut.

### Druck

- Meldebild, Funkplan und Führungsorganisation drucken nun auch in Firefox und WebKit-basierten Browsern korrekt.

### Markdown und Formatierung

- Zitatblöcke in Markdown-Inhalten nutzen eine dedizierte Textrolle statt Transparenz, wodurch die Lesbarkeit und der Kontrast verbessert werden.

### Aufbewahrung und Datenschutz

- Die Karenzzeit vor der endgültigen Schwärzung beginnt nun ab dem Fristablauf, nicht erst ab dem nächsten Prüflauf. Nach dem Zurückspielen einer Sicherung oder nach einem Stillstand wird die Karenz nicht neu gestartet.
- Nach einer Schwärzung werden der Browser-Speicher und das Offline-Lagebild geöffneter Clients automatisch geräumt. Ein Schwärzungsstand wird im Einsatzkopf mitgeführt.

### Erinnerungen

- Der Erinnerungsplaner ist nun robuster gegen ungültige Eingaben. Intervalle von 1 bis 10.080 Minuten (7 Tage) und Fälligkeiten zwischen 2000 und 2100 werden akzeptiert.
- Bestehende Erinnerungen mit ungültigen Werten werden bei der Migration entschärft.

### Offline-Karten

- Alte, nicht mehr genutzte Aktualisierungswege für Offline-Karten wurden entfernt. Karten werden nur noch in-place aktualisiert.

### Sicherung und Wiederherstellung

- Sicherungen werden nun als Teildateien erstellt und erst nach erfolgreichem Abschluss umbenannt. Abgebrochene Sicherungen werden automatisch aufgeräumt.
- Der Sicherungsplaner wartet beim Herunterfahren des Servers bis zu 45 Sekunden auf laufende Sicherungen.
- Konfigurationswerte für Sicherungsintervall und Anzahl der zu behaltenden Sicherungen müssen nun mindestens 1 betragen.
- Der Download einer Sicherung legt die Kopie neben der Datenbank ab und erlaubt nur einen gleichzeitigen Download.

### Betrieb und Installation

- Der Dev-Seed wird nun im Sammel-Gate gebaut und getestet, wenn das Feature aktiviert ist.

## [1.0.0-alpha.80](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.79...v1.0.0-alpha.80) (2026-10-05)

### Wichtige Änderungen

- Der Einsatzbericht kann jetzt individuell zusammengestellt werden: Einzelne Blöcke lassen sich über Auswahlkästchen aktivieren oder deaktivieren. Zwei neue optionale Anlagen stehen zur Verfügung: eine Übersicht der eingesetzten Einheiten mit Einsatzzeiten sowie eine personenbezogene Aufstellung mit Namen, Funktionen und Einsatzzeiten.

### Bedienung

- Alle Bedienelemente mit Text (Auswahlkästchen, Navigationslinks im Seitenkopf) halten jetzt die vorgegebenen Mindesthöhen für Bedien­ziele in allen drei Dichte­stufen (kompakt/normal/handschuh). Die Schriftgröße bleibt unverändert, die zusätzliche Trefffläche wird durch transparente Ränder realisiert.
- Der Sammelbanner im Meldungs­strom auf dem Lage-Dashboard verschiebt beim Eintreffen neuer Einträge keine Inhalte mehr – er liegt als Überlagerung über der Liste. Nach dem Klick auf „anzeigen" erhält die Liste den Fokus.

### Schwärzung und Aufbewahrung

- Bei der Schwärzung werden aus dem Presse-Log jetzt auch Medium, Thema, Antwort und Freigabe­angabe entfernt. Erhalten bleiben Art, Status, Zeitangaben und Verweise.
- Die Schreib­sperre beim Schwärzen eines Einsatzes mit vielen Anhängen wurde deutlich verkürzt: Die Anhänge werden nicht mehr in einer einzigen Transaktion gelöscht, sondern einzeln im Nachlauf.

### Berechtigungen

- Das Heraufstufen einer Chat-Nachricht ins Einsatz­tageb­uch oder zum Auftrag verlangt jetzt die entsprechende Modul­freigabe. Ohne Berechtigung werden die Menü­einträge gesperrt angezeigt.
- Beim Senden von Chat-Nachrichten können nur noch eigene freie Uploads oder Dateien verknüpft werden, die an mindestens einer nicht gelöschten Nachricht hängen. Dies verhindert das Verknüpfen fremder Entwürfe oder gesperrter Dateien.

### Betrieb und Installation

- Ein neuer Prüfschritt im Build-Prozess meldet Dateien, die sich nur in der Groß-/Klein­schreibung unterscheiden. Dies verhindert Build-Fehler auf Systemen mit groß-/klein­schreibungs­empfindlichen Dateisystemen.

## [1.0.0-alpha.79](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.78...v1.0.0-alpha.79) (2026-10-05)

### Betrieb und Installation

- **Fehler bei macOS-Builds behoben**: Ein Problem mit der Dateinamen-Groß-/Kleinschreibung, das den Build-Prozess auf macOS unterbrochen und die Bereitstellung von ausführbaren Dateien verhindert hat, wurde behoben. Die Anwendung kann nun wieder auf allen unterstützten Plattformen ausgeliefert werden.

## [1.0.0-alpha.78](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.77...v1.0.0-alpha.78) (2026-10-05)

### Wichtige Änderungen

- **Datenbankmigrationen**: Neue Tabellen für die taktische Fernmeldeskizze (Lage, Komponenten, Verbindungen, Bereiche, Schriftfelder) und die Gerätekopplung
- **Einsatztagebuch**: Von- und An-Angaben sind jetzt Pflichtfelder bei der ETB-Erfassung

### Stabsarbeit und Fernmeldewesen

- **Taktische Fernmeldeskizze**: Neues Werkzeug zur grafischen Darstellung der Fernmeldeverbindungen mit Sammelschienen, Zeichenfläche nach BBK-Anhang J, Drag-and-Drop-Zuordnung, externen Stellen, Verbindungen, Komponenten und Querformat-Druck mit Funkplan-Anlage
- **Funkplan**: Betriebsart wird nicht mehr doppelt vor der Sprechgruppen-Bezeichnung gesetzt
- **Kommunikationsplan**: Übernahme-Funktion berücksichtigt jetzt auch Fernmeldeskizzen-Daten und externe Stellen bei der Lückenzählung
- **Lagebericht**: Funkplan-Lückenberechnung für "Besondere (Führungs-)Probleme" bezieht externe Stellen und Komponenten aus der Fernmeldeskizze mit ein

### Einsatztagebuch

- **Standard-Rufname**: Jede Person kann einen Standard-Rufnamen für Von/An-Felder hinterlegen, der automatisch vorgeschlagen wird
- **Pflichtfelder**: Von- und An-Angaben sind nun bei der Erfassung verpflichtend
- **Volltextsuche**: Findet jetzt auch Wortanfänge (z.B. "Deich" findet "Deichbruch gemeldet")
- **Ereigniszeit**: Die Vorschlagswerte für "jetzt" richten sich nach der Serveruhr, nicht nach der Gerätezeit
- **Offline-Betrieb**: Standard-Rufnamen bleiben auch ohne Serververbindung verfügbar

### Dokumente

- **Bezugswahl**: Die ETB-Suche im Bearbeiten-Dialog findet jetzt auch Einträge außerhalb der jüngsten 100 und unterstützt Volltextsuche am Server

### Lagekarte

- **Zeitachse**: Kompaktere Darstellung mit Auswahl-Dropdown statt Knopfreihe, platzsparender (202 statt 282 Pixel im Handschuh-Betrieb)
- **Stand sichern**: Erfolgt jetzt über einen Dialog statt direkt über Knöpfe

### Kommunikation (Meldungen und Aufträge)

- **Hervorhebung**: Angesprungene Meldungen und Aufträge werden mit Ober- und Unterlinie statt Ring markiert; Alarmfarben haben Vorrang
- **Ereigniszeit**: Vorschlagswert "jetzt" richtet sich nach der Serveruhr

### Führung und Übersicht

- **Modulfreigaben**: Gesperrte Module werden im Überblick genannt; Sprünge in gesperrte Module sind nicht mehr möglich
- **Einsatzrahmen**: Zeigt einen Hinweis, wenn ein Modul für die Person nicht freigegeben ist, statt die Seite zu laden
- **Sprungziele**: Alle Navigations-Elemente prüfen, ob das Zielmodul freigegeben ist, und zeigen andernfalls einen Sperrhinweis
- **Fristquellen**: Die Übersicht "Nächste Marken" nennt gesperrte Fristquellen explizit
- **Kräftekennzahl**: Wird nur noch angezeigt, wenn die zugrundeliegenden Datenquellen (Personal, Einheiten) freigegeben sind

### UHS und Betroffenenerfassung

- **UHS-Tablet**: Neues gekoppeltes Gerät mit eigener Oberfläche für Patientenliste, Aufnahme und Grundriss der zugeordneten UHS
- **UHS-Laptop**: Neues gekoppeltes Gerät mit Bearbeitung von Plätzen, Material-Einsicht, Meldungen und Dateien der zugeordneten UHS
- **Lagemonitor**: Neues gekoppeltes Kiosk-Gerät mit Vollbild-Anzeige (1920×1080) für Lagekarte, Kopfzahlen, Kräfte und UHS-Belegung ohne Bedienelemente

### Geräteverwaltung

- **Gerätekopplung**: Neue Funktion zur Kopplung von UHS-Tablets, UHS-Laptops und Lagemonitoren über QR-Code oder Texteingabe mit zeitlich begrenzter Gültigkeit und sofortigem Widerruf
- **Funktionsansichten**: Gekoppelte Geräte haben eingeschränkte Rechte und sehen nur Daten ihrer zugeordneten UHS bzw. verdichtete Lagebilder

### Datei-Uploads

- **Fortschrittsanzeige**: ETB-Anhänge und Erfassungsanhänge zeigen jetzt den Upload-Fortschritt in Prozent und eine ehrliche Statusmeldung bei Abbruch

### Bedienung und Barrierefreiheit

- **Farbkontraste**: Rote Fehlertexte, blaue Kennzeichnungen, gedrückte Knöpfe und Hervorhebungsflächen erfüllen durchgängig WCAG-Kontrastanforderungen (4,5:1 für Text, 3:1 für Bedienelemente)
- **Layout-Stabilität**: Kennzahlen, Seitenkopf und Paneele im Lage-Dashboard springen beim Laden nicht mehr (besonders im Handschuh-Betrieb bei 390 Pixel Breite)

### Entwicklung und Wartung

- Aktualisierung von Tauri, TypeScript-ESLint, Vitest, Vite und weiteren Abhängigkeiten

## [1.0.0-alpha.77](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.76...v1.0.0-alpha.77) (2026-10-04)

### Lagekarte

- **Pegelstände:** Die Farbkodierung der Pegelzustände wurde vereinheitlicht – hohe und niedrige Wasserstände werden nun in der Warnfarbe Orange dargestellt, Normalzustände in Grün. Werte über dem mittleren Hochwasser erscheinen nicht mehr in Rot, da hier noch keine Meldestufe vorliegt.

- **Warnmeldungen:** Die Anzeige der Warnquelle wurde korrigiert – bei fehlenden Absenderinformationen zeigt die Karte nun je nach Ebene den korrekten Herausgeber an (Deutscher Wetterdienst bei Wetterwarnungen, BBK/MoWaS bei NINA-Warnungen).

### Allgemeine Verbesserungen

- **Darstellung bei Nachtmodus:** Die Lesbarkeit von Code-Blöcken und formatierten Texten im Dunkelmodus wurde verbessert – Hintergründe und Rahmen fügen sich nun einheitlich in das Farbschema ein und bieten durchgängig ausreichenden Kontrast für gute Lesbarkeit.

## [1.0.0-alpha.76](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.75...v1.0.0-alpha.76) (2026-10-04)

### Führung

#### Organigramm und Fernmeldeskizze

Die Darstellung von Organigramm und Fernmeldeskizze wurde grundlegend überarbeitet. Bei Interaktion mit der Maus oder bei Fokus auf einem Element bleibt die Struktur des Organigramms stabil: Knoten bleiben an ihrem Platz, auch wenn sich deren Inhalt ändert. Neue Einheiten, umgehängte Strukturen oder entfallene Elemente werden in einem Banner mit fester Höhe angezeigt, bevor sie ihre endgültige Position einnehmen. Entfallene Einheiten bleiben als Platzhalter sichtbar, ohne dass die gesamte Struktur verrutscht. Der Kopf des Organigramms passt sich automatisch an die verfügbare Breite an. Im Druck wird immer der aktuelle Stand dargestellt.

## [1.0.0-alpha.75](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.74...v1.0.0-alpha.75) (2026-10-04)

### Führung

#### Lageberichte

**Automatische Übernahme aus dem Einsatztagebuch**  
Lagevorträge zur Information können nun mit einem Klick Inhalte aus dem laufenden Einsatz übernehmen:

- **Eigene Lage**: Funkplan, Baustein-Module mit Zählern, Anzahl Einsatzkräfte und Führungskräfte – jeweils mit Zeitstempel
- **Besondere Führungsprobleme**: Zähler der Module, überfällige Aufträge (Nummer, Art, Frist), unbestätigte Meldungen (Nummer, Art, Frist), Lücken im Funkplan
- **Gefahren- und Schadenlage**: Betroffene, Vermisste, Sichtungsergebnisse, offene Schäden, aktuelle Warnstufe, DWD-Warnungen, Wetterbedingungen, maßgebliche Pegel mit Werten – Texte wie in der Lagebild-Vorbereitung
- **Lageentwicklung**: Anzahl neuer Einsatztagebuch-Einträge je Typ seit der letzten Lagebesprechung (ohne System-Einträge und freigegebene Lagevorträge), neue Entscheidungen mit Nummer und Zeit

Jeder Abschnitt trägt einen eigenen „Aus dem ETB übernehmen"-Button. Sind erforderliche Berechtigungen oder Daten nicht vorhanden, erscheint ein Hinweis. Zeitangaben im DTG-Format.

### Verwaltung

- Dokumentation der Übernahme-Funktion in Lagevortrag-Spezifikation aufgenommen
- Technische Schnittstellen für Lagevortrag-Übernahme synchronisiert

## [1.0.0-alpha.74](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.73...v1.0.0-alpha.74) (2026-10-04)

### Lagekarte

- **Verbesserte Bedienbarkeit im Handschuh-Betrieb**: Kartenknöpfe, Ansichtsleiste und Grundlagen-Auswahl haben nun größere Abstände zwischen den Bedienelementen (mindestens 16 Pixel im Handschuh-Modus). Dies verhindert Fehlbedienungen beim Arbeiten mit Handschuhen.
- **Knopfspalte scrollt bei vielen Elementen**: Die Spalte mit Kartenknöpfen passt sich der verfügbaren Kartenhöhe an und scrollt bei Bedarf, ohne dabei Bedienelemente anderer Bereiche zu überlagern oder Klicks abzufangen.

### Führung und Lagevortrag

- **Eigene Lage automatisch zusammenstellen**: Der Abschnitt "Eigene Lage" im Lagevortrag kann nun Informationen aus dem Kräftemeldebild und der Führungsorganisation übernehmen. Die Übernahme zeigt den aktuellen Stand an und berücksichtigt automatisch, welche Module freigeschaltet sind. Gesperrte oder nicht verfügbare Daten werden entsprechend gekennzeichnet.
- **Schutz vor ungewollten Links in übernommenen Texten**: Namen und Bezeichnungen wie "www.thw-nord.de" oder E-Mail-Adressen werden in übernommenen Lageberichten, Funkplänen und Organigrammen nicht mehr automatisch in anklickbare Links umgewandelt.

### Kräfte und Mittel

- **Stabile Ereignisliste bei Live-Aktualisierungen**: Während Sie in der Ereignisliste einer Kraft arbeiten (Fokus oder Mauszeiger in der Liste), werden neu eintreffende Ereignisse anderer Benutzer zunächst zurückgehalten und erscheinen erst nach Verlassen der Liste. Dies verhindert, dass sich Zeilen unter dem Cursor verschieben. Ihre eigenen Einträge und Streichungen werden weiterhin sofort angezeigt.
- **Zuverlässigere Datenverarbeitung**: Die interne Verarbeitung eingehender Kräftemeldungen wurde robuster gemacht.

### Sicherheit und Anmeldung

- **Wirksamere Login-Sperre bei IPv6**: Die automatische Sperrung nach fehlgeschlagenen Anmeldeversuchen erfasst IPv6-Verbindungen nun pro Anschluss (/64-Netz) statt pro Einzeladresse. Dies verhindert Umgehungsversuche durch Rotation der IP-Adresse.

## [1.0.0-alpha.73](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.72...v1.0.0-alpha.73) (2026-10-04)

### Lagekarte

- Freie Zonen und freie taktische Zeichen können jetzt farblos angelegt werden – die Anwendung zeigt dann eine einheitliche Vorgabefarbe an
- Farbdarstellung im gesamten Kartenmodul vereinheitlicht (Zeichenwerkzeuge, Symbolpalette, Zonenstile)

### Führung

- Das Lage-Dashboard wird jetzt automatisch aktualisiert, sobald sich Lagekennzahlen ändern (z. B. beim Festlegen eines Pegels oder beim Anordnen einer Evakuierung) – ein manuelles Neuladen der Ansicht ist nicht mehr erforderlich
- Änderungen, die keine Lagekennzahlen beeinflussen (z. B. Standmeldungen, Prognosen, zweiter Pegel in derselben Kategorie), lösen keine unnötige Aktualisierung mehr aus

### Betrieb und Installation

- Alle HTTP-Antworten der Anwendung (JSON-Daten, Kartenhintergrundbilder, Fehlerseiten) enthalten jetzt den Sicherheits-Header `X-Content-Type-Options: nosniff` zum Schutz vor MIME-Type-Sniffing-Angriffen

## [1.0.0-alpha.72](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.71...v1.0.0-alpha.72) (2026-10-04)

### Wichtige Änderungen

- **Datenmodell-Erweiterung**: Neue Datenbanktabellen für Führungsstelle und Kommunikationsplan erfordern automatische Migration beim Start

### Führung

- **Eigene Führungsstelle erfassen**: Die eigene Führungsstelle kann jetzt mit Rufname, Sprechgruppen, Kommunikationsmitteln und Erreichbarkeit in den Einsatzdaten gepflegt werden
- **Führungsstelle in Funkplan und Fernmeldeskizze**: Die eigene Führungsstelle erscheint automatisch als erste Zeile im Funkplan und als Wurzelknoten in der Fernmeldeskizze
- **Kommunikationsplan für S6**: Neue Unterseite im Stab zur Erfassung und Darstellung des Kommunikationsplans mit Stellen und Verbindungen, druckbar und offline lesbar
- **Sprechgruppen-Darstellung im Funkplan**: Dritte Darstellungsvariante des Funkplans nach Sprechgruppen verfügbar
- **Überfällige Lagebesprechungen einheitlich gekennzeichnet**: Erreichte oder verstrichene Besprechungstermine werden auf der Stab-Seite und im Führungsüberblick mit demselben Warnton und derselben Formulierung („jetzt fällig" / „überfällig seit…") angezeigt

### Einsatztagebuch

- **Echtzeit-Aktualisierung bei Abschluss und Wiederherstellen**: System-Einträge beim Einsatzabschluss, bei Änderung der Aufbewahrungsfrist und beim Wiederherstellen aus dem Archiv werden sofort auf allen offenen Einsatztagebuch-Ansichten sichtbar

### Einsatzverwaltung

- **Rollenwechsel in Echtzeit**: Änderungen der Einsatzrollen (z.B. von Beobachter zu Führungspersonal) werden sofort auf dem Bildschirm der betroffenen Person wirksam, ohne dass die Seite neu geladen werden muss

### Lagekarte

- **Schnellere Aktualisierung der Fachebenen**: Externe Datenquellen wie NINA-Warnungen, DWD-Unwetterwarnungen, Pegelstände, Hochwasserlagen, Luftqualität und Autobahnstörungen werden deutlich häufiger abgerufen und zeigen aktuellere Daten (Verbesserung von bis zu 20 Minuten je nach Quelle)

## [1.0.0-alpha.71](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.70...v1.0.0-alpha.71) (2026-10-03)

### Lagekarte

- **Kontextmenü per Rechtsklick und langem Druck**: An freien Kartenstellen und auf Flächen kann nun per Rechtsklick (Desktop) oder langem Druck (Touch) ein Menü geöffnet werden, um Koordinaten zu kopieren, eine Messung zu beginnen oder direkt ein Zeichen zu setzen
- Kontextmenü erscheint nicht auf Kräfte-Clustern, um versehentliche Aktionen zu vermeiden
- Dialog „Zeichen hier setzen" kann während des Speicherns nicht mehr versehentlich geschlossen werden und schließt nach erfolgreicher Anlage automatisch

### Benutzerverwaltung

- **Passwort-Bereich im Profil**: Benutzer, die sich ausschließlich über Single Sign-On (SSO) anmelden, sehen im Profil keinen Passwort-Bereich mehr – der Button „Passwort ändern" wird nur noch angezeigt, wenn ein lokales Passwort gesetzt ist

### Sicherheit

- **Anmelde-Protokollierung erweitert**: Erfolgreiche und fehlgeschlagene Anmeldungen über Zweifaktor-Authentifizierung (TOTP), Single Sign-On (OIDC) und Passkeys werden nun vollständig im Audit-Log erfasst
- Störungen beim Identity Provider (z. B. nicht erreichbar, ungültige Konfiguration) erzeugen keine Fehleinträge mehr im Anmelde-Protokoll – nur tatsächliche Anmeldeversuche mit laufender Zeremonie werden dokumentiert
- Anfragen ohne gültige Anmelde-Session werden nicht mehr protokolliert, um das Audit-Log sauber zu halten

### Betrieb und Installation

- Verbesserungen an der internen Test-Infrastruktur für stabilere Builds unter Last
- Aufräumarbeiten in der Dokumentation: veraltete Agent-Konfigurationen entfernt

## [1.0.0-alpha.70](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.69...v1.0.0-alpha.70) (2026-10-03)

### Wichtige Änderungen

- **Datenbank-Migration**: Neue Spalten für Zwei-Faktor-Authentifizierung und Audit-Ereignisse (Migrationen 0142, 0143, 0144)
- **Automatische Korrektur**: Kollidierende Migrationsnummern in Pull Requests werden automatisch umnummeriert

### Authentifizierung und Sicherheit

- Zwei-Faktor-Authentifizierung gegen Durchprobieren und Wiederverwendung abgesichert: Codes können nicht mehrfach verwendet werden, nach 5 Fehlversuchen wird der zweite Faktor für 15 Minuten gesperrt
- TOTP-Einrichtung kann aktivierte Zwei-Faktor-Authentifizierung nicht mehr abschalten – Neueinrichtung nur nach Administrator-Reset
- Login-Sperre wird jetzt pro Benutzerkonto statt pro IP-Adresse aufgehoben, verhindert Umgehung durch parallele Anmeldeversuche
- Passwortwechsel wird im Audit-Protokoll mitgeschrieben (erfolgreiche Änderungen und abgewiesene Versuche)
- Fehlgeschlagene Login-Versuche werden in der Datenbank begrenzt, um unbegrenztes Wachstum zu verhindern

### Einsatztagebuch

- Folgeaufträge aus Entscheidungen werden in der Zeitachse mit Verweisen angezeigt, die direkt zum jeweiligen Auftrag führen
- Offline-Erfassung funktioniert auch beim Kaltstart ohne Serververbindung – Einträge landen in der Warteschlange und werden bei Netzrückkehr übertragen

### Lagekarte

- Zeichnen-Modus kann jetzt per Link geöffnet werden (`?zeichnen=<zonentyp>`) – Schnellaktion "Gefahrengebiet zeichnen" verfügbar
- Kartenzeichen werden bei Wechsel der Pixeldichte (z.B. anderer Monitor oder geänderter Browser-Zoom) automatisch neu gerastert, keine unscharfen Zeichen mehr
- Offline-Kartendarstellung funktioniert jetzt auch beim ersten Laden ohne vorherigen Online-Besuch
- Pegel-Inspector zeigt auch ohne Schreibrecht alle Informationen korrekt an

### Einsatzverwaltung

- Einsatzdaten-Formular sendet nur noch geänderte Angaben statt aller Felder – verhindert versehentliches Überschreiben gleichzeitig geänderter Daten
- Einsatz-Standardwerte können jetzt auch von Organisations-Führungskräften eingesehen werden (nur Administratoren dürfen ändern)

### Kommunikation

- Chat-Nachrichten und Kanalanlage behalten Eingaben bei Sendefehlern – kein Verlust durch Netzprobleme oder abgelehnte Anfragen
- Nachrichten werden nur geleert, wenn sie tatsächlich erfolgreich gesendet wurden

### Betroffene und Schäden

- Erfassungswerte werden an den angemeldeten Benutzer gebunden – nach Benutzerwechsel im selben Tab werden keine fremden Vorbelegungen mehr übernommen
- Löschersuchen für betroffene Personen entfernt auch zugehörige Fotos und Dateien vollständig

### Benutzerverwaltung

- Namensspalte in der Benutzerliste hat jetzt eine feste Breite, "Bearbeiten"-Knopf ist auf schmalen Bildschirmen nicht mehr verdeckt

### Bedienung

- Listeneinträge verwenden die zur Überschriftenstruktur passende Ebene statt festem h4 – bessere Barrierefreiheit durch korrekte Hierarchie
- Erfassungsdialoge setzen sich beim Abbrechen korrekt zurück, keine versehentlich behaltenen Werte mehr

### Betrieb und Installation

- Test-Binaries deutlich verkleinert (von 501 auf 142 MB unter Linux) durch reduzierte Debug-Informationen, Backtraces bleiben vollständig
- Druckausgabe in Firefox geprüft und dokumentiert (Lagebericht, Befehle, Einsatztagebuch)
- Automatische Korrektur kollisionierter Migrationsnummern in Pull Requests mit Kommentar am PR

### Qualitätssicherung

- Zahlreiche Stabilitätsverbesserungen in Tests unter Last (Modulfreigaben, Deeplink-Vorbelegung, Touch-Bedienung, Layout-Messungen)
- Behoben: Timer-Drain wartet auf Upload-Listen, verhindert Testabbrüche unter Last

## [1.0.0-alpha.69](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.68...v1.0.0-alpha.69) (2026-10-03)

### Wichtige Änderungen

**Datenbankmigrationen:** Diese Version enthält mehrere Datenbankmigrationen, die beim ersten Start automatisch ausgeführt werden. Ein Backup der Datenbank vor dem Update wird empfohlen.

### Aufbewahrung und Datenschutz

**Löschersuchen nach Art. 17 DSGVO:** Organisationsadministratoren können jetzt Anträge auf sofortige Schwärzung personenbezogener Daten stellen – unabhängig von den regulären Aufbewahrungsfristen. Nach einer 24-Stunden-Karenzfrist werden betroffene Personen und ihre Daten aus abgeschlossenen Einsätzen dauerhaft geschwärzt. In der Archivakte steht ein neues Paneel „Löschersuchen (Art. 17)" zur Verfügung, das eine pseudonyme Personensuche, Antragstellung mit Aktenzeichen und Rücknahmemöglichkeit bietet. Einsätze mit beantragter Schwärzung werden in der Übersicht und Archivakte entsprechend gekennzeichnet.

**Verbesserte Zugriffskontrolle:** Offline gespeicherte Meldungen (Einsatztagebuch, Personen, Betreuung, Verpflegung) werden nach Ablauf der Aufbewahrungsfristen oder bei gesperrten Einsätzen nicht mehr ausgespielt – auch nicht aus dem lokalen Replay-Speicher. Führungspersonal erhält nach Ende der Nachlauffrist keinen Zugriff mehr auf gespeicherte Offline-Daten.

**Vollständige Löschung bei Löschersuchen:** Werden personenbezogene Daten auf Antrag gelöscht, werden jetzt auch alle zugehörigen Dateianhänge (Fotos, Dokumente) automatisch mit entfernt.

### Betroffene und Personenerfassung

**Dateianhänge an Personen:** Auf der Personendetailseite können jetzt Fotos und andere Dateien hochgeladen, angezeigt und heruntergeladen werden. Jeder Download wird aus Datenschutzgründen im Zugriffsprotokoll erfasst. Die Anhänge erscheinen in einem aufklappbaren Abschnitt und werden erst beim Öffnen geladen. Im Einsatztagebuch werden Dateianhänge pseudonym protokolliert.

**Datenschutzkonforme Schwärzung:** Bei der Schwärzung einer Person werden jetzt auch alle ihre Dateianhänge automatisch gelöscht. Telefonnummern von Meldenden werden nicht fälschlicherweise als personenbezogene Daten der Betroffenen behandelt.

### Betrieb und Installation

**Behobene Migrationskonflikte:** Mehrere parallel entwickelte Datenbankmigrationen, die dieselbe Versionsnummer verwendeten, wurden aufgelöst. Frische Installationen starten jetzt fehlerfrei durch.

## [1.0.0-alpha.68](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.67...v1.0.0-alpha.68) (2026-10-03)

### Wichtige Änderungen

Bei diesem Update wird eine Datenbankmigrierung durchgeführt, die Duplikate in den Migrationsnummern auflöst. Nach dem Update sollte sichergestellt werden, dass alle Migrationen erfolgreich durchgelaufen sind.

### Aufbewahrung und Archivierung

- Einsätze können nun unterschiedliche Aufbewahrungsfristen für verschiedene Datenkategorien haben (Behandlungsdaten, Personenauskunft, Anhänge). Jede Kategorie kann mit eigener Frist und Rechtsgrundlage versehen werden.
- In den Organisationseinstellungen können Standardfristen für Datenkategorien hinterlegt werden, die beim Einsatzabschluss vorgeschlagen werden.
- Die Archivakte zeigt nun den Aufbewahrungsstatus getrennt nach Datenkategorien an.
- Geschwärzte Einsätze können nach Ablauf einer optionalen Skelett-Frist endgültig aus der Datenbank gelöscht werden. Die Skelett-Frist wird in den Organisationseinstellungen festgelegt.
- Beim erstmaligen Setzen oder Verkürzen einer Skelett-Frist muss dies explizit bestätigt werden.
- Die Aufbewahrungsübersicht zeigt nun das Löschdatum und bereits endgültig gelöschte Einsätze an.
- Gelöschte Einsätze belegen ihre Einsatznummern und IDs dauerhaft, um Verwechslungen auszuschließen. Die Löschung wird in einem separaten Protokoll dokumentiert.
- Wiederherstellungen aus Backups werden beim nächsten Aufbewahrungslauf automatisch erneut gelöscht, wenn die Frist abgelaufen ist.

### Anhänge

- An Tieren können nun Fotos und Dateien abgelegt werden. In der Tier-Detailansicht erscheint ein neues Paneel "Fotos und Dateien".
- An Unbewohnbaren Häusern/Objekten (UHS) können nun Dateien hochgeladen werden. In der UHS-Detailansicht gibt es einen neuen Reiter "Dateien".
- Bei UHS wird jeder Zugriff auf Anhänge protokolliert. Das Zugriffsprotokoll ist nur für die Einsatzleitung einsehbar und kann in der Detailansicht aufgeklappt werden.
- Anhänge an Tieren und UHS werden bei der Aufbewahrung nach denselben Regeln wie Schadenanhänge behandelt.

### Lagekarte

- Die Eigenposition wird nun automatisch so eingerahmt, dass der Genauigkeitskreis sichtbar ist, maximal bis Zoomstufe 15.
- Nach manueller Bedienung der Karte (Verschieben, Zoomen, Kartenmodus) erfolgt kein automatischer Anflug der Eigenposition mehr.
- Die Drehung der Karte bleibt beim Anflug auf die Eigenposition erhalten.
- Beim Zeichnen werden Stützpunkte nicht mehr von der Eigenpositionsanzeige verdeckt.

### Bedienung

- Die Helligkeitsregelung berücksichtigt nun auch aktuelle DWD-Unwetterwarnungen: Bei schweren oder extremen Unwetterwarnungen am Einsatzort kann die Bildschirmhelligkeit nicht unter den Warnboden gedimmt werden.
- In der Ablösungsansicht werden Uhrzeiten nun in einer Festbreitenschrift angezeigt, sodass die Breite der Zeilen unabhängig von der dargestellten Zeit konstant bleibt.

### Gerätedaten und Datenschutz

- Beim Abmelden werden personenbezogene Gerätedaten automatisch vom Gerät entfernt, darunter Personen-Erfassungsquittungen, Ortsdaten-Cache und Erfassungswerte.
- Bei freiwilligem Abmelden werden zusätzlich Einsatztagebuch-Entwürfe gelöscht.
- Entwürfe ohne angemeldeten Besitzer werden nach 24 Stunden automatisch entfernt.
- Die Offline-Warteschlange bleibt beim Abmelden erhalten.

### Technisches

- Ein Fehler in der Migrationsnummerierung wurde behoben: Doppelt vergebene Migrationsnummern wurden aufgelöst.
- Die Volltextsuche im Einsatztagebuch löscht nun auch die Suchindizes entfernter Einträge vollständig.

## [1.0.0-alpha.67](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.66...v1.0.0-alpha.67) (2026-10-02)

### Wichtige Änderungen

- **Aufbewahrungsfristen können jetzt unbegrenzt gesetzt werden:** Der Dialog zur Aufbewahrungsfrist bietet einen Schalter „Unbegrenzt aufbewahren", der eine gesetzte Frist ohne Rückfrage aufhebt. Diese Option steht auch in der Archivakte zur Verfügung.

- **Organisationsprüfung bei Aufbewahrungsfristen:** Nur Administratoren der Organisation, zu der ein Einsatz gehört, können die Aufbewahrungsfrist ändern. Administratoren fremder Organisationen erhalten keinen Zugriff mehr, auch wenn sie als Einsatzleitung eingetragen sind.

### Einsatztagebuch

- **Weniger personenbezogene Daten im System-Tagebuch:** Neu angelegte System-Einträge enthalten künftig keine Informationen mehr, die nach einer Schwärzung im Tagebuch verbleiben würden. Betroffen sind Schadensorte bei Anlage, Adressaten bei Schadenübergaben, Ziele bei Verbleibseinträgen, Notizen bei manuellen Austritten und Dokumenttitel. Bestehende Einträge bleiben unverändert.

- **Einsatztagebuch-Aktualisierung bei Schadensänderungen:** Wenn in einer anderen Sitzung ein Schaden angelegt, übergeben, abgeschlossen oder storniert wird, erscheint der neue Einsatztagebuch-Eintrag automatisch in allen geöffneten Sitzungen, ohne die Seite neu laden zu müssen.

- **Client-IDs auch ohne verschlüsselte Verbindung:** Die Schnellerfassung und alle Tagebuch-Funktionen arbeiten jetzt auch, wenn der Server im Einsatz-LAN über unverschlüsseltes HTTP erreicht wird.

### Schäden

- **Bildvorschau bei Anhängen:** An jedem Foto erscheint jetzt eine Vorschau. Mit einem Klick öffnet sich eine Großansicht in der App, in der Sie mit Tastatur oder Maus zwischen den Bildern blättern können. Die Vorschau funktioniert auch bei HEIC-Bildern (iPhone-Fotos), die der Browser direkt auf dem Gerät umwandelt.

- **Ruhigere Anzeige neuer Anhänge:** Wenn in einer anderen Sitzung Fotos oder Dateien zu einem Schaden hinzugefügt werden, erscheint ein Banner „1 neue Datei — anzeigen" statt die Liste sofort zu verändern. Ein Klick auf „anzeigen" zeigt die neuen Einträge an.

### Dokumente

- **Klarere Benennung im Einsatztagebuch:** Änderungen und Löschungen von Dokumenten in der Ablage werden im Einsatztagebuch künftig mit „Ablage ETB {laufende Nummer}" statt mit dem Dokumenttitel vermerkt. Bei Titeländerungen steht nur noch „Titel geändert".

- **Bildvorschau in der Dokumentenablage:** Auch Bilddokumente zeigen jetzt eine Vorschau mit Großansicht.

### Benutzer und Profil

- **Bessere Kopierfunktion für TOTP-Geheimnis:** Der Knopf zum Kopieren des TOTP-Geheimnisses im Benutzerprofil ist jetzt in allen Dichtestufen gut bedienbar und erfüllt die Anforderungen an Bedienelemente (mindestens 30 × 30 px).

### Archiv und Aufbewahrung

- **Veraltete Archivansicht erkennbar:** Wenn der Server einen Neuabruf der Archivakte oder des Archiv-Tagebuchs ablehnt (wegen fehlender Berechtigung oder gelöschtem Einsatz), wird der gecachte Stand verworfen. Bei anderen Fehlern bleibt der Stand sichtbar mit dem Hinweis „Stand veraltet".

- **Übersichtstabelle ohne veraltete Daten:** Die Archivübersicht zeigt bei Ladefehlern entweder eine leere Tabelle (bei fehlender Berechtigung) oder eine Fehlermeldung mit Hinweis auf veraltete Daten. Kein Leertext mehr unter Fehlermeldungen.

- **Schwärzung berücksichtigt Karenzzeit korrekt:** Ein Einsatz, der zwischen Löschung und Schwärzung wiederhergestellt und erneut zum Löschen vorgemerkt wurde, wird erst nach erneutem Ablauf der Karenzzeit geschwärzt.

### Technik

- **Verbesserte Sicherheit bei Anhängen:** Alle Anhang-Antworten tragen jetzt Schutz-Header, die verhindern, dass Browser den Inhalt als ausführbaren Code interpretieren.

- **Umbenennung Icon-Dateien:** Alle Bezeichner und Pfade für Icons wurden von „Ikone" auf „Icon" vereinheitlicht. Dies betrifft nur den Quellcode, nicht die Bedienung.

- **Bessere Erkennung von Schreibzugriffen im Archiv:** Die Prüfung, ob Routen unerlaubt auf das Archiv schreiben, erkennt jetzt auch verschachtelte und zusammengeführte Router.

## [1.0.0-alpha.66](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.65...v1.0.0-alpha.66) (2026-10-02)

### Lagekarte

- Offline-Karten aktualisieren sich jetzt automatisch im Hintergrund, wenn eine neue Version im Katalog verfügbar ist. Die Funktion ist über die Kartenverwaltung ein- und ausschaltbar, der Prüfabstand kann angepasst werden.
- In der Kartenverwaltung wird angezeigt, seit wann eine Karte auf dem Gerät liegt, welche Phase gerade läuft (z. B. Download, Kartenbau), wann die letzte und nächste Prüfung stattfindet und ob ein Update fehlgeschlagen ist.
- Ein neuer Button „Jetzt aktualisieren" ersetzt die bisherigen Funktionen „Aktualisieren" und „Neu laden" und stößt sofort eine Aktualisierung an.

### Einsatztagebuch und Anhänge

- Fotos werden beim Download standardmäßig von Standort- und Metadaten bereinigt (EXIF, GPS, Geräteinformationen). Nur die Bildausrichtung bleibt erhalten, damit Fotos korrekt dargestellt werden.
- Das Original mit allen Metadaten bleibt als Beweismittel gespeichert und kann von Einsatzleitung und Systemadministratoren über einen separaten Verweis „Original (mit Standort)" heruntergeladen werden. Der Download wird im Einsatztagebuch vermerkt.
- Die Metadaten-Bereinigung funktioniert für JPEG, PNG, WebP, GIF, HEIF und TIFF.
- Auch Dokumente, die in der Zeitachse des Einsatztagebuchs angezeigt werden, erhalten den Verweis auf das Original, sofern es sich um Bilder handelt.

### Betrieb und Installation

- Die Offline-Karten-Aktualisierung läuft als Hintergrunddienst und prüft in regelmäßigen Abständen (einstellbar), ob neue Kartenstände verfügbar sind. Der nächste geplante Lauf wird in der Verwaltung angezeigt.
- Der Kartenbau für Frankreich läuft jetzt korrekt durch, nachdem die Prüfung der erwarteten geografischen Ausdehnung an die tatsächliche Katalog-Bounding-Box angepasst wurde.

## [1.0.0-alpha.65](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.64...v1.0.0-alpha.65) (2026-10-02)

### Einsatztagebuch

- Dokumente der Ablage, die einen ETB-Eintrag als Bezug haben, werden jetzt direkt am Eintrag in der Zeitachse als Download-Verweise angezeigt
- Die Druckansicht des Einsatztagebuchs führt unter jedem Eintrag dessen Anhänge mit Dateiname und Größe auf
- Bei abgelehnten ETB-Einträgen, deren Anhänge bereits durch die automatische Bereinigung entfernt wurden, kann der Eintrag jetzt ohne die Anhänge erneut gesendet werden
- Beim Absenden eines ETB-Eintrags werden Eingabefelder für Schlagworte während des Sendevorgangs gesperrt
- Entwürfe mit ausgewählten Dateien bleiben auch dann gespeichert, wenn der Eintragstext vollständig gelöscht wird
- Fehlermeldungen zu fehlgeschlagenen Uploads bleiben auch nach einer Berichtigung des Eintrags sichtbar
- Anhänge anderer Nutzer werden beim Erfassen jetzt einheitlich als "unbekannt" abgelehnt, auch wenn sie bereits an einen anderen Eintrag gebunden sind
- Die Schaltfläche "Berichtigen" wird nicht mehr blockiert, wenn ein Entwurf in einem anderen Einsatz noch gesendet wird

### Kommunikation

- Der Chat lehnt Anhänge im Format HEIC, HEIF und TIFF ab, auch wenn diese über die ETB-Upload-Funktion hochgeladen wurden

### Benutzeroberfläche

- Die Hintergründe von Hinweisflächen (Info, Warnung, Fehler, Erfolg) wurden angepasst, sodass Schaltflächen-Ränder darauf sowohl im Tag- als auch im Nachtmodus ausreichend Kontrast aufweisen (mindestens 3:1)

### Lagekarte

- Die Anzeige von Live-Aktualisierungen auf mehreren gleichzeitig geöffneten Lagekarten wurde stabilisiert

## [1.0.0-alpha.64](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.63...v1.0.0-alpha.64) (2026-10-01)

### Wichtige Änderungen

- **Datenbankmigrationen**: Diese Version enthält neue Migrationen für die Verpflegungserfassung und die Protokollierung von Druckvorgängen. Ein Datenbankupgrade ist erforderlich.

### Betroffene und Schadenserfassung

- **Druckansichten**: Die Listen für Betroffene, Tiere und Schäden können jetzt ausgedruckt werden. Der Ausdruck ist gefiltert nach den in der Liste gewählten Kriterien (Status, Spezies, Sichten) und funktioniert auch offline mit den zuletzt geladenen Daten.
- **Zugriffsprotokolle**: Der Ausdruck der Betroffenenliste wird automatisch im Zugriffsprotokoll vermerkt – auch wenn die Druckfunktion nicht abgeschlossen wird.
- **Offline-Verhalten**: Druckansichten zeigen jetzt eine Fehlermeldung, wenn keine Verbindung besteht, statt veraltete Daten anzuzeigen.

### Kräfte und Mittel

- **Verpflegungsausgaben offline erfassen**: Ausgaben von Verpflegung können jetzt auch ohne Internetverbindung erfasst werden. Sie werden vorgemerkt und automatisch synchronisiert, sobald die Verbindung wiederhergestellt ist. Vorgemerkte Ausgaben erscheinen als „ausstehend" in der Zeitfenster-Ansicht.
- **Zeiteingaben**: Uhrzeiten bei Schichtbeginn, Ablösung und Nachträgen in der Kräfte-Zeitachse folgen jetzt der eingestellten Zeitzone des Einsatzes statt der Gerätezeit.
- **Druckansicht**: Die Kräfteübersicht kann ausgedruckt werden.

### Einsatztagebuch

- **Zeiteingaben**: Ereigniszeiten, Wiedervorlage und Zeitraumfilter im Einsatztagebuch folgen jetzt der eingestellten Zeitzone des Einsatzes. Dies gilt auch für die Textbausteine `{datum}` und `{uhrzeit}`.
- **Wiederhergestellte Entwürfe**: Die Ereigniszeit wiederhergestellter Einträge wird jetzt in der korrekten Zeitzone angezeigt.

### Kommunikation

- **Zeiteingaben**: Ereigniszeiten bei Meldungen, Fälligkeiten von Aufträgen und Erinnerungen sowie Fristen folgen jetzt der eingestellten Zeitzone des Einsatzes. Die Einteilung „Heute fällig" und „Überfällig" richtet sich nach dem Kalendertag der Einsatzzone, nicht nach der Gerätezeit.

### Führung

- **Lageberichte**: Zeitpunkte und „Zuletzt gespeichert" bei Lageberichten folgen jetzt der Zeitzone des Einsatzes. Der vorgeschlagene Berichtstitel verwendet die korrekte Uhrzeit.
- **Presse**: Eingangszeitpunkte von Presseanfragen und Veröffentlichungszeiten von Pressemitteilungen folgen der Einsatzzone.
- **Lagebesprechungen**: Termine, Zeitpunkte und Schnellwahlen für Lagebesprechungen folgen der Einsatzzone.
- **Infotelefon**: Zeitstände folgen der Einsatzzone.

### Verwaltung

- **Einsatzdaten**: Die Eingabe von Einsatzbeginn, -ende und anderen Zeitangaben folgt jetzt der eingestellten Zeitzone der Organisation bzw. des Einsatzes. Ein Hinweis erscheint, wenn die Browserzone von der Anzeigezone abweicht.
- **Archivakte**: Die Archivansicht eines Einsatzes verwendet dessen Zeitzone, die Archivliste verwendet die Zeitzone der Organisation.
- **Aufbewahrungsfristen**: Zeitpunkte bei der Festlegung von Aufbewahrungsfristen folgen der Organisationszone.
- **Ablösungshinweise**: Die Uhrzeit im Ablösungshinweis der Alarmzentrale folgt der Einsatzzone.
- **Pegelprognosen**: Zeitpunkte folgen der Einsatzzone.

### Betrieb

- **Live-Updates**: Die Einsatzliste und Stammdaten (z. B. Alarmstichwörter, Einheiten, Fahrzeuge) werden jetzt in Echtzeit aktualisiert, auch wenn kein Einsatz geöffnet ist. Jeder Browser-Tab hält genau eine Verbindung zum Server.

## [1.0.0-alpha.63](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.62...v1.0.0-alpha.63) (2026-10-01)

### Wichtige Änderungen

- **macOS-Pakete werden jetzt signiert und notarisiert**: Die Desktop-Anwendung für macOS ist nun mit einer Apple Developer ID signiert und notarisiert, wodurch die Sicherheitswarnungen beim ersten Start entfallen und Updates reibungsloser verlaufen.

### Einsatztagebuch

- **Berichtigungen sind jetzt in der Vorschau sichtbar**: Wurde ein Eintrag berichtigt, zeigt die Vorschau nun „berichtigt durch Nr. …" mit Verweis auf die Berichtigung.
- **Chat-Anhänge können beim Heraufstufen ins Tagebuch übernommen werden**: Beim Übertragen einer Chat-Nachricht ins Einsatztagebuch können bis zu zehn Dateien ausgewählt und als Kopie mitgenommen werden.
- **Schnellere Entwurfs-Navigation**: Die Entwurfstabs im Tagebuch passen sich besser der gewählten Bediendichte an und nehmen weniger Platz weg.

### Lagekarte

- **Ortssuche auf der Karte**: Das Suchfeld der Karte erkennt nun Koordinaten und sucht auf Enter nach Adressen. Gefundene Orte werden mit einer Suchnadel markiert.
- **Adresssuche in der Sprungpalette**: Über die Palette (Strg+K) kann jetzt auch nach Adressen gesucht und direkt zur Lagekarte gesprungen werden.
- **Unwetterwarnungen des DWD besser sichtbar**: Abgelaufene Warnungen werden nicht mehr angezeigt, angekündigte Warnungen erscheinen gestrichelt. Die Warnstufe wird farblich korrekt nach Schwere dargestellt.
- **Schwere Unwetterwarnungen als Modulzähler und Hinweis**: Unwetterwarnungen der Stufen „schwer" und „extrem" werden gezählt, lösen einen einmaligen Hinweis aus und erscheinen als Marke im Überblick.
- **Fachebenen-Inspector besser erreichbar**: Die Schalter zum Ein- und Ausblenden von Fachebenen sind nun durchgehend benannt und mit der Tastatur besser zugänglich.
- **Betroffenen-Karte stabiler bei Live-Updates**: Personen-Marker auf der Karte springen nicht mehr, solange sich der Zeiger über der Karte befindet oder ein Bündel aufgefächert ist. Änderungen werden in einem Banner angezeigt.
- **Datensichten mit Lagekarte prüfen Modulrechte**: Das Verorten von Personen auf der Karte ist nur noch möglich, wenn das Modul „Personen" freigegeben ist.

### Kräfte und Mittel

- **Ablösungskarte springt nicht mehr kurz vor Mitternacht**: Die Karte behält ihre Höhe bei, auch wenn die Zeitangaben von kurzer zu langer Form wechseln.
- **Funkplan mit Fernmeldeskizze**: Der Funkplan kann jetzt auch als Fernmeldeskizze dargestellt werden, die Verbindungen über gemeinsame Sprechgruppen visualisiert.
- **Besatzung besser erreichbar**: Die Besatzung von Fahrzeugen lässt sich nun über einen beschrifteten Aufklappbereich öffnen, auch auf schmalen Bildschirmen.

### Betroffene und Schadenserfassung

- **Offline-Erfassung nach Serveruhr**: Betreuungsmeldungen, die ohne Netzverbindung vorgemerkt werden, erhalten automatisch einen Zeitstempel, der mit der Serveruhr abgeglichen wird. Dadurch werden Meldungen von vorgehenden Geräten nicht mehr abgelehnt.
- **CSV-Export für Betroffene und Tiere**: Die Listen von Personen und Tieren können jetzt als CSV-Datei exportiert werden.

### Führung

- **Einsatzbericht drucken**: Die Seite „Einsatzdaten" bietet jetzt einen Einsatzbericht als Druckvorlage mit allen wichtigen Daten des Einsatzes.
- **Führungs-Freitexte werden bei Schwärzung entfernt**: Bei der Schwärzung nach Ablauf der Aufbewahrungsfrist werden Freitexte von Meldungen, Aufträgen, Nachforderungen, Lageberichten, Befehlen und Pressemitteilungen entfernt. Das Einsatztagebuch bleibt vollständig erhalten.
- **Geschwärzte Daten physisch überschrieben**: Geschwärzte personenbezogene Daten werden nun auch in den physischen Blöcken der Datenbank überschrieben, sodass sie nicht mehr wiederherstellbar sind.

### Dokumente

- **Upload-Fortschritt sichtbar**: Beim Hochladen von Dokumenten wird der Fortschritt in Prozent und mit Balken angezeigt, auch während der Prüfphase nach dem Upload.
- **Dokumente nachträglich bearbeiten**: Titel, Kategorie und Bezug eines abgelegten Dokuments können jetzt nachträglich geändert werden.
- **Bezugswahl durchsuchbar**: Beim Ablegen von Dokumenten kann der Bezug (z. B. ein Tagebucheintrag) nun auch über eine Volltextsuche gefunden werden, die am Server läuft und auch ältere Einträge findet.
- **Bezugswahl springt nicht mehr**: Die Liste der möglichen Bezüge bleibt beim Öffnen stabil, auch wenn neue Einträge hinzukommen.

### Wetter und Pegel

- **Aktuelle Bedingungen am Einsatzort**: Die Seite „Wetter & Pegel" zeigt nun die gemessenen Werte der nächsten DWD-Station mit Wetterlage, Temperatur, Luftdruck, Luftfeuchtigkeit, Sichtweite, Windgeschwindigkeit und Windböen.

### Alarmierung und Hinweise

- **Ton-Status klarer**: Solange der Alarmton noch nicht geprüft wurde, erscheint „Ton prüft" statt „Ton blockiert", um keine falsche Störung zu melden.
- **Unwetterhinweise nur einmal**: Schwere Unwetterwarnungen lösen einen Hinweis mit Ton aus, der pro Einsatz und Person nur einmal erscheint.

### Kommunikation

- **Dreipunkt-Menüs durchgehend benannt**: Die Aktionsmenüs (⋮) tragen nun durchgehend eindeutige Namen, z. B. „Aktionen zu Nachricht von … um …".
- **Chat-Löschung über eigenen Dialog**: Das Löschen einer Chat-Nachricht wird jetzt in einem eigenen Dialog bestätigt, nicht mehr im Menü.

### Bedienung und Barrierefreiheit

- **Textkontraste durchgehend erhöht**: Links, Beschreibungstexte, Tabellenköpfe, Formularmeldungen und Knöpfe unter dem Zeiger halten nun auch bei hellem Hintergrund den vollen Textkontrast von mindestens 7:1 (Tag) bzw. 5:1 (Nacht).
- **Tertiärtext besser lesbar**: Augenbrauen, Meta-Angaben, Platzhalter und Feldhilfen sind nun heller, sodass sie auch auf helleren Flächen lesbar bleiben.
- **Primärknopf besser lesbar**: Die Beschriftung auf Primärknöpfen hält nun auch am Tag den vollen Textkontrast.
- **Gefahrrot besser lesbar**: Rote Menüeinträge und Gefahrknöpfe verwenden nun einen dunkleren Rotton, der auch am Tag den Textkontrast hält.
- **Fokusring durchgehend sichtbar**: Der Fokusring an Eingabefeldern, Links und Knöpfen ist nun in allen Situationen ausreichend kontrastreich.
- **Formularmeldungen klarer**: Fehlermeldungen in Formularen sind nun besser lesbar und folgen den Kontrastregeln.
- **Deeplink-Hervorhebung einheitlich**: Hervorgehobene Zeilen (z. B. nach Sprung aus der Palette) nutzen nun eine einheitliche Farbe aus dem Rollensystem statt hartkodiertem Gelb.
- **Handschuh-Betrieb verbessert**: Im Handschuh-Modus sind Dialogfüße und Klappköpfe nun ausreichend groß.
- **Dateiname in Upload-Listen kein Tab-Stopp mehr**: Der Dateiname in Upload-Listen ist kein unnötiger Tab-Stopp mehr, da er keine Aktion auslöst.
- **Rail-Etiketten nicht mehr abgeschnitten**: Die Etiketten in der Seitenleiste (z. B. „Erfass.") werden nicht mehr abgeschnitten.
- **Sammelbanner auf schmalen Bildschirmen lesbar**: Das Sammelbanner in Ablösung und Verpflegung zeigt auf schmalen Bildschirmen nun eine Kurzform und läuft nicht mehr über.
- **Lage-Dashboard und Überblick ohne Layoutsprung**: Auf schmalen Bildschirmen (390 px) springen die Seiten beim Laden nicht mehr.

### Verwaltung und Einstellungen

- **Modulfreigaben vom Server**: Die Sichtbarkeit und Zugriffsberechtigung von Modulen wird nun vollständig vom Server berechnet und berücksichtigt Organisations-Vorgaben.
- **Demo-Daten durchgehend gekennzeichnet**: Demo-Stammdaten (Fahrzeuge, Personen, Einheiten) sind nun in Katalogen, Auswahllisten, Detailseiten und Einsatz-Tabellen als „Demo" gekennzeichnet.
- **Dokumente-Zähler vom Server**: Der Zähler im Navigationsrahmen für neue Dokumente wird nun vom Server berechnet und berücksichtigt gelöschte Dokumente korrekt.

### Betrieb und Installation

- **macOS-App signiert und notarisiert**: Die Desktop-Anwendung für macOS ist nun mit einer Apple Developer ID signiert und notarisiert, wodurch Sicherheitswarnungen beim ersten Start entfallen.
- **Druck in Firefox und WebKit getestet**: Druckvorlagen (Lagebericht, Befehl, Pressemitteilung, Einsatzbericht) werden nun auch in Firefox und WebKit automatisch getestet.
- **Logo und Seitenzählung im PDF**: Gedruckte Dokumente enthalten nun das Logo im Druckkopf und eine Seitenzählung „Seite n von m".
- **Dev-Seed nutzt Organisation des Erstellers**: Der Entwicklungs-Seed legt Einsätze und Tagebucheinträge nun über die regulären Wege an und nutzt die Organisation des Bootstrap-Admins.
- **Erinnerungen lösen nur in aktiven Einsätzen aus**: Erinnerungen werden nur noch in aktiven Einsätzen ausgelöst, nicht mehr in abgeschlossenen, gelöschten oder geschwärzten Einsätzen.
- **404 des Einsatzes beendet Live-Feed**: Nach dem Löschen eines Einsatzes versucht der Live-Feed nicht mehr endlos, sich neu zu verbinden.
- **Einsatzabschnitte werden geprüft**: Beim Anlegen von Unterkünften und Bereitstellungsräumen wird nun geprüft, dass der Einsatzabschnitt zum eigenen Einsatz gehört.
- **Ansichts-IDs werden geprüft**: Beim Anlegen von Zonen, freien Zeichen und Bild-Hintergründen auf der Lagekarte wird nun geprüft, dass die Ansichts-ID zum eigenen Einsatz gehört.

### Drucken

- **Entwurfsdruck ohne Formularfelder**: Beim Druck eines Entwurfs (Lagebericht, Befehl) stehen Titel- und Zeitstand-Felder nicht mehr doppelt auf dem Papier.
- **Druckkopf aus Formularwerten**: Der Druckkopf eines Entwurfs zeigt den aktuellen Stand der Eingabefelder, auch wenn dieser noch nicht gespeichert ist.
- **Einsatzbericht-Druckvorschau kontrastgeprüft**: Die Druckvorschau des Einsatzberichts hält nun in Tag- und Nachtbetrieb die Kontrastanforderungen.

### Technische Verbesserungen

- **Vitest-Tests stabiler**: Drei unter Last wacklige Tests wurden an der Ursache gefasst und warten nun auf echte Ereignisse statt auf feste Zeitgrenzen.
- **E2E-Dev-Server stabiler**: Der Vite-Dev-Server der E2E-Suite stürzt nicht mehr unter Node 26.7.0 ab, da vorgebündelte Pakete ohne Sourcemap ausgeliefert werden.
- **Energie-Tests warten auf Signal**: Tests der Energie-Abfrage warten nun auf ein Signal des Abrufs statt auf die Wanduhr, wodurch sie unter Last nicht mehr scheitern.

## [1.0.0-alpha.62](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.61...v1.0.0-alpha.62) (2026-10-01)

### Betrieb und Installation

#### Login-Sperre hinter Reverse-Proxy korrigiert

Bei Betrieb hinter einem Reverse-Proxy (z.B. Traefik) wurden Fehlversuche beim Login nicht mehr pro Client, sondern pro Proxy gezählt. Das führte dazu, dass zehn Fehlversuche von beliebigen Clients den Passwort-Login für alle Nutzer sperrten.

**Neu:** Die Anwendung kann nun vertrauenswürdige Proxies über die Umgebungsvariable `LIFELINE_TRUSTED_PROXIES` erkennen (Komma-getrennte Liste von IP-Adressen oder Netzwerk-Bereichen). Liegt die Verbindungsquelle in dieser Liste, wird die tatsächliche Client-Adresse aus dem `X-Forwarded-For`-Header ermittelt. Ohne diese Angabe bleibt es bei der direkten Gegenstelle; der Header wird nicht ausgewertet.

Die aktive Proxy-Liste erscheint beim Start im Log. Weitere Hinweise zur Konfiguration finden sich in der Betriebsdokumentation.

**Hinweis:** Wird die Anwendung über einen Reverse-Proxy mit veröffentlichten Docker-Ports betrieben, sollte geprüft werden, ob die Proxy-Liste konfiguriert werden muss, um die Login-Sperre korrekt pro Client wirksam zu machen.

## [1.0.0-alpha.61](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.60...v1.0.0-alpha.61) (2026-10-01)

### Wichtige Änderungen

- **Neue Konfigurationsoption für TLS-Proxys**: Bei Betrieb hinter einem TLS-terminierenden Reverse-Proxy (z.B. Traefik) können Sitzungs-Cookies jetzt über die Umgebungsvariable `LIFELINE_COOKIE_SECURE=true` oder den Parameter `--cookie-secure` als „Secure" markiert werden. Die Anwendung erkennt den `X-Forwarded-Proto`-Header automatisch und setzt das Secure-Flag entsprechend.

### Lagekarte

- **Verbesserte Bedienbarkeit von Fachebenen-Punkten**: Punkt-Symbole auf Fachebenen (z.B. KRITIS-Standorte) erhalten jetzt größere, unsichtbare Trefferzonen für einfacheres Anklicken – die Größe passt sich der gewählten Bedienkomfort-Stufe an (30/48/72 Pixel)
- **Bessere Erkennbarkeit von Fachebenen-Punkten**: Punkt-Symbole auf Fachebenen und gebündelte Punkte werden jetzt mit einer zweifarbigen Kontur (weiß/schwarz) dargestellt, die bei allen Kartentypen und in beiden Farbmodi gut sichtbar ist
- **Stabilerer Mauszeiger**: Der Mauszeiger bleibt beim Überfahren von Fachebenen-Punkten zuverlässig als Zeiger erhalten, auch wenn mehrere Ebenen übereinander liegen

### Führung

- **Führungsorganisation als Organigramm**: Die Seite „Einsatzabschnitte" zeigt jetzt neben der bisherigen Gliederung auch ein Organigramm der Führungsorganisation. Die Darstellung wird automatisch aus den erfassten Einsatzabschnitten und Einheiten aufgebaut und zeigt Zeichen, Rufnamen, Leitungen und Stärken übersichtlich in Spalten an
- **Organigramm drucken**: Das Organigramm kann als PDF gedruckt werden – die Darstellung wird automatisch auf zwei Spalten im A4-Format optimiert
- **Organigramm in Lagebericht übernehmen**: Die Führungsorganisation kann mit einem Klick als formatierter Text in einen neuen Lagebericht übernommen werden

### Bedienung und Benutzerfreundlichkeit

- **Größere Abstände zwischen klickbaren Kennzahlen**: Im Handschuh-Betrieb liegen klickbare Kennzahlen (z.B. im Lage-Dashboard) jetzt mindestens 16 Pixel auseinander, in der komfortablen Ansicht mindestens 8 Pixel – das verhindert Fehlklicks bei der Bedienung mit Handschuhen oder auf Touchscreens
- **Stabilere Formularverarbeitung**: Fehlermeldungen beim Bearbeiten von Personen, Schäden, Tieren und bei der Entwurfsverwaltung wurden behoben – Formulare werden nur noch angesprochen, wenn sie tatsächlich dargestellt werden

## [1.0.0-alpha.60](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.59...v1.0.0-alpha.60) (2026-10-01)

### Wichtige Änderungen

- **Neue Datenbankmigrationen**: Die Version führt drei neue Datenbank-Migrationen ein (0127 für Presse- und Medienarbeit, 0128 für Führungsfunktionen, 0129 für Kräfte-Zeitachse sowie 0130). Bei der ersten Verwendung dieser Version werden automatisch alle notwendigen Tabellen und Spalten angelegt. Bestehende Einsätze werden dabei nicht beeinträchtigt.

### Kräfte und Mittel

- **Einsatzdauer und Ruhezeit**: Im Meldebild erscheint eine neue Spalte „Im Einsatz", die anzeigt, wie lange eine Einheit oder Person bereits im Einsatz ist. Auf der Personalkarte lässt sich die vollständige Zeitachse mit allen Statuswechseln aufklappen. Die Berechnung erfolgt automatisch aus den markierten Statuswechseln in den Kräfte-Katalogen.

- **Zeitachse für Einheiten und Personal**: Jede Einheit und jede Person führt nun eine Zeitachse, die dokumentiert, wann sie in den Einsatz gekommen ist, Pausen hatte oder abgelöst wurde. Diese Zeitachse kann nachträglich korrigiert werden, falls ein Statuswechsel nicht rechtzeitig erfasst wurde. Streichungen sind nur mit Pflichtangabe eines Grundes möglich.

- **Ablösungen mit Schichtbeginn**: Bei der Ablösung einer Einheit oder Person lässt sich nun festhalten, wann die Ablösung tatsächlich die Arbeit aufgenommen hat. Liegt kein expliziter Schichtbeginn vor, wird das Eintreffen verwendet. Diese Information fließt in die Berechnung der Einsatzdauer ein.

- **Konfigurierbare Zeitachsen-Marke**: In den Kräfte-Katalogen (Personal-Status und Einheiten-Status) kann festgelegt werden, welche Status als „im Einsatz" gelten und für die Zeitachse erfasst werden sollen. So lässt sich die Einsatzdauer-Berechnung an die eigenen Bedürfnisse anpassen.

### Führung und Stab

- **Presse- und Medienarbeit (S5)**: Ein neuer Bereich für das Sachgebiet S5 steht zur Verfügung. Das Presse-Log erfasst alle Medienkontakte (eingehend/ausgehend, Presse/Social Media) mit Status, Antwort und optionaler Freigabeangabe. Pressemitteilungen können als Entwurf angelegt, automatisch gespeichert und nach Freigabe gedruckt werden. Das Informationstelefon protokolliert alle Anrufe mit Zeitachse und Kennzahlen. Die Medienlage erscheint ohne Personenbezug und lässt sich in Lagevorträge übernehmen.

- **Zufluss-Schleuse im Informationstelefon**: Neue Anrufe werden während der Arbeit am Informationstelefon in einem Sammelbanner angezeigt, damit nichts unter dem Cursor einspringt. So bleibt die Arbeit störungsfrei.

- **Vorbereitung der Lagebesprechung**: Lagevorträge enthalten nun einen vorbereiteten Abschnitt „Medienlage", in dem sich aktuelle Informationen aus dem Presse-Log übernehmen lassen.

### Lagekarte

- **Sichtbares Alter der Fachebenen-Daten**: Jede zugeschaltete Fachebene zeigt nun, wann ihr Datenstand zuletzt abgerufen wurde (z. B. „Stand 14:30"). Veraltete Daten werden mit „⧖ veraltet" gekennzeichnet, sobald die Ebene ihre Aktualisierungsschwelle überschreitet. Im Inspector-Werkzeug erscheint der vollständige Abrufzeitpunkt. Die Einstufung altert im Minutentakt mit und bleibt auch bei Offline-Betrieb sichtbar, solange gehaltene Daten angezeigt werden.

- **Optimierter Datenabruf der Fachebenen**: Der Abruf von Fachebenen-Daten nutzt nun gzip-Komprimierung, wodurch die Datenmengen deutlich sinken (z. B. ODL von 892 KB auf 81 KB). Dies verkürzt die Ladezeiten insbesondere bei schwachen Mobilfunkverbindungen erheblich. Kachel-Proxy und Download-Funktion bleiben davon unberührt und liefern Daten unverändert aus.

- **Korrigierte Statusmarken-Darstellung**: Die Statusmarken der Fachebenen in der Seitenleiste erscheinen nun zuverlässig einzeilig, auch bei schmalen Browserfenstern. Zuvor konnte es bei Ebenen mit Geltungszeile (Autobahn, Luftqualität, Strahlung) zu mehrzeiligen Umbrüchen kommen.

### Betrieb und Installation

- **Verbesserte Kontrastmessung**: Die automatisierten Tests zur Barrierefreiheit warten nun ab, bis alle Animationen und Übergänge abgeklungen sind, bevor Kontrastverhältnisse gemessen werden. Dies verhindert falsche Fehlalarme bei der Qualitätssicherung.

## [1.0.0-alpha.59](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.58...v1.0.0-alpha.59) (2026-09-30)

### Benutzeroberfläche

Die gesamte Anwendung verwendet nun einen einheitlichen Ikonensatz (Icons8 iOS 27) für alle Symbole und Bedienelemente. Dadurch wirkt die Oberfläche konsistenter und professioneller. Die Navigation, Kopfleiste, Formulare und alle Funktionsbereiche zeigen jetzt durchgängig denselben visuellen Stil.

In der Seitenleiste wird die aktuell aktive Kategorie durch ein gefülltes Symbol hervorgehoben, wodurch die Orientierung in der Anwendung erleichtert wird.

Die Verbindungsanzeige in der Kopfleiste zeigt den Netzwerkstatus nun klarer mit WLAN-Symbol und entsprechenden Status-Symbolen (Haken für verbunden, Kreuz für getrennt).

## [1.0.0-alpha.58](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.57...v1.0.0-alpha.58) (2026-09-30)

### Wichtige Änderungen

- **Neue Datenbank-Migrationen:** Funktionskatalog für Führungsfunktionen und Checkliste Arbeitsaufnahme der Führungseinheit erfordern beim Update automatische Datenbank-Migrationen
- **Cargo-Build-Ziel:** Bei Entwicklungs- und Build-Umgebungen wird das Build-Ziel nun pro Checkout isoliert, um Konflikte zwischen parallelen Arbeitsständen zu vermeiden

### Führung und Stab

- **Funktionskatalog:** Führungsfunktionen (Einsatzleitung, S1–S7, Führungshilfspersonal, Fachberater) können zentral verwaltet und mit Personen besetzt werden. Bei Aufträgen, Erinnerungen und Führungsstellen kann aus dem Katalog gewählt werden, wobei die aktuelle Besetzung angezeigt wird (z.B. "S2 – Lage (Müller)")
- **Checkliste Arbeitsaufnahme:** Auf der Stabseite steht eine Checkliste mit sieben festen Punkten zur Arbeitsaufnahme der Führungseinheit bereit. Erledigte Punkte können abgehakt und mit Bemerkungen versehen werden. Die Meldung der Einsatzbereitschaft an die Leitstelle wird automatisch im Einsatztagebuch dokumentiert
- **Funkplan (S6):** Unter der neuen Seite "Funkplan" wird eine tabellarische Übersicht aller Einheiten mit Rufnamen, Leitern, Funkkanälen und Erreichbarkeit aus den vorhandenen Daten abgeleitet. Der Funkplan kann gedruckt und in Lageberichte übernommen werden
- **Vorbereitung der Lagebesprechung:** Auf der Stabseite werden unter "Vorbereitung" die aktuellen Zahlen zu Aufträgen, Meldungen, Kräften und Abschnitten zusammengestellt. Diese können mit einem Klick in den Lagebericht übernommen werden
- **Live-Aktualisierung Einsatzkopf:** Änderungen am Termin der Lagebesprechung werden auf allen offenen Seiten automatisch aktualisiert, ohne dass neu geladen werden muss

### Lagekarte

- **Fachebenen-Farben:** Die Farben der Fachebenen (KRITIS, Pegel, Luftqualität etc.) passen sich jetzt dem Hell-/Dunkelmodus an und bleiben beim Moduswechsel konsistent lesbar
- **Legenden für Klassenebenen:** Fachebenen mit farbkodierten Klassen (Hochwasser, ODL, Luftqualität) zeigen im Bedienfeld eine Legende mit Farbpunkt und Bedeutung an
- **Optimierte Datenübertragung:** Fachebenen werden nur noch übertragen, wenn sich ihre Daten tatsächlich geändert haben, was bei stabilen Lagen die Netzlast deutlich reduziert
- **Robustere Kartengrundlage:** Wenn eine Online-Kartengrundlage nicht erreichbar ist, wechselt die Karte automatisch zur Offline-Grundlage, statt ohne Kartenhintergrund dazustehen

### Einsatztagebuch

- **Zuverlässigere Entwurfsspeicherung:** Entwürfe im Einsatztagebuch bleiben auch bei Seitenneuladen oder Tab-Schließen während des Speichervorgangs erhalten
- **Vorbelegung von Absender/Empfänger:** Bei Führungsstellen wird das eigene Sachgebiet (falls vorhanden) automatisch als Absender vorgeschlagen

### Anmeldung und Desktop-Anwendung

- **macOS-Anmeldung im Systembrowser:** Die macOS-Desktop-Anwendung bietet jetzt einen Weg zur Anmeldung über den Systembrowser an. Dies ist besonders für Passkey-Nutzer relevant, da Passkeys im eingebetteten Webview nicht funktionieren
- **Passkey-Hinweis in macOS-App:** In der macOS-Anwendung wird der Passkey-Anmeldeknopf ausgeblendet, da diese Funktion dort nicht unterstützt wird. Bei reinen Passkey-Konten erscheint ein Hinweis, wie die Anmeldung über den Browser erfolgen kann

### Betroffene und Kräfte

- **Bessere Koordinaten-Validierung:** Ungültige Koordinateneingaben werden erkannt und verhindern das Speichern, statt still eine falsche oder gelöschte Koordinate zu übernehmen
- **Kontraststärkere Statusanzeigen:** Die Statuszahlen in der Kräfte-Verdichtungszeile (frei, gebunden, nicht verfügbar) sind jetzt besser lesbar und erfüllen die Barrierefreiheitsanforderungen auch am Tag

### Bedienung und Oberfläche

- **Zuverlässigere Menüauswahl:** Nach dem Verschieben von Elementen (z.B. auf der Lagekarte) kann das Kontextmenü beim ersten Klick geöffnet werden, ohne dass ein zweiter Klick nötig ist
- **Status setzen in Sprungpalette:** Der Befehl "Status setzen" in der Sprungpalette wirkt auf die aktuell fokussierte Zeile, auch wenn mehrere Einträge ausgewählt sind
- **Akkordeon-Bedienung:** Die Kopfzeile des Navigations-Drawers ist auch auf kleinen Bildschirmen und bei der Handschuh-Dichtestufe ausreichend groß für eine sichere Bedienung
- **Alarmton-Anzeige:** Die Glocke in der Kopfleiste zeigt keinen irreführenden roten Punkt mehr, wenn der Alarmton funktioniert. Der Status wird weiterhin über das Symbol (durchgestrichen bei Störung) und den Menüeintrag klar kommuniziert

### App-Symbol und Marke

- **Neue Bildmarke "Lebenslinie":** Die Anwendung hat ein neues App-Symbol mit der stilisierten Lebenslinie erhalten, das in allen Desktop- und PWA-Umgebungen sowie in der Kopfleiste angezeigt wird

### Betrieb und Installation

- **Lagekarte bei mobilen Auflösungen:** Die Lagekarte gibt auf mobilen Geräten den gesamten Bildschirm frei, wenn die Kartenleiste unter die Karte wandert. Die Zeitachse verdeckt die Karte nicht mehr
- **Dokumentation:** Verbesserungen in der Betriebsdokumentation zur Desktop-Anwendung und zu bekannten Grenzen (z.B. Passkeys in macOS-Hülle)

### Planung und Dokumentation

- **OpenSpec-Changes werden beim Merge archiviert:** Umgesetzte Spezifikationsänderungen werden vor dem Merge archiviert, um die aktiven Planungsartefakte übersichtlich zu halten
- **Aufgeteilte Entwicklungsdokumentation:** Die zentrale Entwicklungsdokumentation wurde in bereichsspezifische Dateien aufgeteilt, um die Navigation und Wartbarkeit zu verbessern

## [1.0.0-alpha.57](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.56...v1.0.0-alpha.57) (2026-09-30)

### Kräfte und Mittel

- **Neue Paletten-Aktion „Status setzen":** Ermöglicht das direkte Setzen des Status der aktuell fokussierten Zeile über die Befehlspalette, unabhängig davon, ob die Ansicht als Tabelle oder Karte dargestellt wird. Die Aktion ist nur verfügbar, wenn eine Zeile den Fokus hat.

### Technische Verbesserungen

- **Robustere Authentifizierung:** Optimierung der Timing-Messungen in der Authentifizierungsschicht für zuverlässigere Sicherheitsprüfungen bei unterschiedlichen Systemlasten.

## [1.0.0-alpha.56](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.55...v1.0.0-alpha.56) (2026-09-30)

### Wichtige Änderungen

- **Desktop-App verfügbar**: Die Anwendung wird für macOS (arm64) und Windows (x64) als ausführbare Desktop-App ausgeliefert. Sie verbindet sich mit einem Server über HTTPS, merkt sich die Adresse und prüft automatisch nach Updates. Ein Deeplink-Schema `lifeline://verbinden` erlaubt das Vorbelegen der Serveradresse.

### Lagekarte

- **Fachobjekt-Zeichen aktualisiert**: Kartenmarker und taktische Zeichen nutzen nun die aktuelle Einsatzzeichen-Bibliothek mit verbesserter Darstellung und Symbolauflösung.
- **Bildgriffe nur mit ausreichend Platz**: Beim Anpassen von Bildern auf der Karte werden Kantengriffe nur angezeigt, wenn sie sich nicht mit Eckgriffen oder anderen Kanten überschneiden. Ein Hinweis weist auf das Heranzoomen hin, wenn Griffe ausgeblendet sind.
- **Eindeutige Klickziele**: Ein Tipp auf die Karte gehört eindeutig zu genau einem Ziel. Gezeichnete Markierungen haben Vorrang vor Trefferzonen, diese vor Flächen. Eigene Flächen werden dabei vor Warnflächen des DWD oder NINA angeboten.
- **Kartenmodi geben die Karte frei**: Auf Tablets und größeren Bildschirmen schließt die Werkzeugleiste automatisch, solange ein Kartenmodus aktiv ist (Platzieren, Zeichnen, Messen, Bild einpassen). Die Bedienung erscheint in einem Band am unteren Bildschirmrand. Nach dem Modus stellt sich der vorherige Zustand der Leiste wieder her.

### Kräfte und Mittel

- **Meldebild-Spalte aktualisiert**: Die taktischen Zeichen in der Meldebild-Spalte nutzen die aktuelle Einsatzzeichen-Bibliothek. Ungültige Werte führen nicht mehr zum Absturz der Anzeige.

### Führung

- **Schnellerfassung per Link**: Tiere, Bereitstellungsräume und Einsatzabschnitte lassen sich über einen Link mit `?neu=1` direkt zur Erfassung öffnen – wie bereits bei anderen Modulen.
- **Zuletzt besuchte Module merken sich mehr Zugänge**: Die Palettengruppe „Zuletzt besucht" füllt sich jetzt auch über die Startseite Führung · Überblick, das Lage-Dashboard und Schnellaktionen. Einträge verfallen nach 12 Stunden und gelten je Benutzer und Einsatz.

### Kommunikation

- **Chat-Anhänge als Download**: Chat-Anhänge werden als native Downloads angeboten statt in einem neuen Fenster zu öffnen. Die Hülle öffnet neue Fenster, fremde Links und Datei-Links nach klaren Regeln: eigene Inhalte in Nebenfenstern, fremde Links im Systembrowser.

### Verwaltung

- **Anmeldeverfahren für Org-Führungskraft lesbar**: Die Verwaltungssektion „Anmeldeverfahren" zeigt der Org-Führungskraft die konfigurierten Verfahren in einer Nur-Lese-Ansicht.

### Bedienung

- **Detailköpfe brechen bei langem Namen um**: Lange Namen in Unterstützende Stellen und Bereitstellungsräumen brechen auf schmalen Bildschirmen um, statt über den Rand zu ragen.
- **Gruppenköpfe als Überschriften**: Listen mit Gruppenköpfen (z.B. Marker-Suche, Befehle) verwenden echte Überschriften, die per Screenreader anspringbar sind.

### Betrieb und Installation

- **Abhängigkeiten aktualisiert**: Sicherheitslücken in der Bibliothek `brace-expansion` wurden durch Aktualisierung der Versionen behoben.

## [1.0.0-alpha.55](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.54...v1.0.0-alpha.55) (2026-09-29)

### Wichtige Änderungen

- **Anmeldung bleibt nach Neustart erhalten**: Die Anwendung merkt sich die Anmeldung bis zu 7 Tage. Nach einem Neustart müssen sich Nutzer nicht mehr erneut anmelden. Die Sitzung endet nur durch explizites Abmelden, Kontosperrung oder Passwortwechsel.

### Lagekarte

- **Übereinanderliegende Flächen auswählbar**: Wenn mehrere Flächen (z.B. Zonen, Einsatzabschnitte, Warngebiete) an derselben Stelle liegen, öffnet ein Tipp ein Auswahlmenü. Eigene Flächen werden dabei vor Warnflächen des DWD oder NINA angeboten.
- **Kartenmodi geben die Karte frei**: Auf Tablets und größeren Bildschirmen schließt die Werkzeugleiste automatisch, solange ein Kartenmodus aktiv ist (Platzieren, Zeichnen, Messen, Bild einpassen). Die Bedienung erscheint in einem Band am unteren Bildschirmrand. Nach dem Modus stellt sich der vorherige Zustand der Leiste wieder her.
- **Bildgriffe nur mit ausreichend Platz**: Beim Anpassen von Bildern auf der Karte werden Kantengriffe nur angezeigt, wenn sie sich nicht mit Eckgriffen oder anderen Kanten überschneiden. Ein Hinweis weist auf das Heranzoomen hin, wenn Griffe ausgeblendet sind.
- **Eindeutige Klickziele**: Ein Tipp auf die Karte gehört eindeutig zu genau einem Ziel. Gezeichnete Markierungen haben Vorrang vor Trefferzonen, diese vor Flächen.
- **Fachobjekt-Zeichen aktualisiert**: Kartenmarker und taktische Zeichen nutzen nun die aktuelle Einsatzzeichen-Bibliothek mit verbesserter Darstellung und Symbolauflösung.

### Einsatztagebuch

- **Einsatzdaten zeilenweise bearbeiten**: Die wichtigsten Einsatzdaten (Stichwort, Alarmzeit, Einsatzort, Einsatzart, nächste Lagebesprechung, meldende Stelle, Sachverhalt, Anzahl Betroffene, Leitstellen-Nr.) lassen sich direkt in der Leseansicht bearbeiten, ohne das gesamte Formular zu öffnen. Die übrigen Angaben bleiben dabei sichtbar.

### Kräfte und Mittel

- **Keine Rückfrage mehr bei „Außer Dienst"**: Das Setzen von Fahrzeugen, Personal oder Material auf „Außer Dienst" erfolgt ohne Bestätigungsdialog, da der Vorgang jederzeit umkehrbar ist und keine Disposition auslöst.
- **Statusfarben vereinheitlicht**: Der Dienststatus wird nun einheitlich mit denselben Farben wie alle anderen Statusanzeigen dargestellt.
- **Speicherquittung stapelt nicht mehr**: Nach dem schnellen Schalten mehrerer Modulzeilen erscheint nur noch eine Erfolgsmeldung statt mehrerer nacheinander.

### Führung

- **Schnellerfassung per Link**: Tiere, Bereitstellungsräume und Einsatzabschnitte lassen sich über einen Link mit ?neu=1 direkt zur Erfassung öffnen – wie bereits bei anderen Modulen.
- **Zuletzt besuchte Module merken sich mehr Zugänge**: Die Palettengruppe „Zuletzt besucht" füllt sich jetzt auch über die Startseite Führung · Überblick, das Lage-Dashboard und Schnellaktionen. Einträge verfallen nach 12 Stunden und gelten je Benutzer und Einsatz.

### Kommunikation

- **Lageberichte drucken Markdown korrekt**: Beim Drucken eines Lagebericht-Entwurfs erscheint die gerenderte Fassung mit Überschriften, Fettungen und Listen – nicht der Rohtext aus dem Eingabefeld. Dies gilt für alle Layout-Varianten (Toggle, Split, Akkordeon).

### Verwaltung

- **Passwort selbst ändern**: Im eigenen Profil können Nutzer unter „Sicherheit" ihr Passwort selbst ändern, sofern die Passwort-Anmeldung aktiviert ist. Alle anderen Sitzungen desselben Benutzers enden dabei, die aktuelle Sitzung bleibt bestehen.
- **Fehler bei Katalogaktionen bleiben sichtbar**: Fehler beim Statuswechsel, Deaktivieren oder Löschen in Stammdaten-Katalogen erscheinen als stehender Hinweis oben auf der Seite, nicht nur als kurzer Toast.
- **Anmeldeverfahren für Org-Führungskraft lesbar**: Die Verwaltungssektion „Anmeldeverfahren" zeigt der Org-Führungskraft die konfigurierten Verfahren in einer Nur-Lese-Ansicht.

### Bedienung

- **Speicherleiste hält Fokusziele frei**: Die Speicherleiste am unteren Bildschirmrand verdeckt keine Eingabefelder mehr. Ein Tabulator-Sprung rollt die Seite so, dass das Ziel vollständig sichtbar ist.
- **Rollen-Spalte fällt nicht mehr zusammen**: In den Modul-Einstellungen bleibt die Rollen-Auswahl bei 1280 Pixel Breite vollständig lesbar, statt auf 56 Pixel zusammenzufallen.
- **Detailköpfe brechen bei langem Namen um**: Lange Namen in Unterstützende Stellen und Bereitstellungsräumen brechen auf schmalen Bildschirmen um, statt über den Rand zu ragen.

### Betrieb und Installation

- **Desktop-App verfügbar**: Die Anwendung wird für macOS (arm64) und Windows (x64) als ausführbare Desktop-App ausgeliefert. Sie verbindet sich mit einem Server über https, merkt sich die Adresse und prüft automatisch nach Updates. Ein Deeplink-Schema lifeline://verbinden erlaubt das Vorbelegen der Serveradresse.

## [1.0.0-alpha.55](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.54...v1.0.0-alpha.55) (2026-09-29)

### Wichtige Änderungen

- **Anmeldung bleibt nach Neustart erhalten**: Die Anwendung merkt sich die Anmeldung bis zu 7 Tage. Nach einem Neustart müssen sich Nutzer nicht mehr erneut anmelden. Die Sitzung endet nur durch explizites Abmelden, Kontosperrung oder Passwortwechsel.

### Lagekarte

- **Übereinanderliegende Flächen auswählbar**: Wenn mehrere Flächen (z.B. Zonen, Einsatzabschnitte, Warngebiete) an derselben Stelle liegen, öffnet ein Tipp ein Auswahlmenü. Eigene Flächen werden dabei vor Warnflächen des DWD oder NINA angeboten.
- **Kartenmodi geben die Karte frei**: Auf Tablets und größeren Bildschirmen schließt die Werkzeugleiste automatisch, solange ein Kartenmodus aktiv ist (Platzieren, Zeichnen, Messen, Bild einpassen). Die Bedienung erscheint in einem Band am unteren Bildschirmrand. Nach dem Modus stellt sich der vorherige Zustand der Leiste wieder her.
- **Bildgriffe nur mit ausreichend Platz**: Beim Anpassen von Bildern auf der Karte werden Kantengriffe nur angezeigt, wenn sie sich nicht mit Eckgriffen oder anderen Kanten überschneiden. Ein Hinweis weist auf das Heranzoomen hin, wenn Griffe ausgeblendet sind.
- **Eindeutige Klickziele**: Ein Tipp auf die Karte gehört eindeutig zu genau einem Ziel. Gezeichnete Markierungen haben Vorrang vor Trefferzonen, diese vor Flächen.

### Einsatztagebuch

- **Einsatzdaten zeilenweise bearbeiten**: Die wichtigsten Einsatzdaten (Stichwort, Alarmzeit, Einsatzort, Einsatzart, nächste Lagebesprechung, meldende Stelle, Sachverhalt, Anzahl Betroffene, Leitstellen-Nr.) lassen sich direkt in der Leseansicht bearbeiten, ohne das gesamte Formular zu öffnen. Die übrigen Angaben bleiben dabei sichtbar.

### Kräfte und Mittel

- **Keine Rückfrage mehr bei „Außer Dienst"**: Das Setzen von Fahrzeugen, Personal oder Material auf „Außer Dienst" erfolgt ohne Bestätigungsdialog, da der Vorgang jederzeit umkehrbar ist und keine Disposition auslöst.
- **Statusfarben vereinheitlicht**: Der Dienststatus wird nun einheitlich mit denselben Farben wie alle anderen Statusanzeigen dargestellt.
- **Speicherquittung stapelt nicht mehr**: Nach dem schnellen Schalten mehrerer Modulzeilen erscheint nur noch eine Erfolgsmeldung statt mehrerer nacheinander.

### Führung

- **Schnellerfassung per Link**: Tiere, Bereitstellungsräume und Einsatzabschnitte lassen sich über einen Link mit ?neu=1 direkt zur Erfassung öffnen – wie bereits bei anderen Modulen.
- **Zuletzt besuchte Module merken sich mehr Zugänge**: Die Palettengruppe „Zuletzt besucht" füllt sich jetzt auch über die Startseite Führung · Überblick, das Lage-Dashboard und Schnellaktionen. Einträge verfallen nach 12 Stunden und gelten je Benutzer und Einsatz.

### Kommunikation

- **Lageberichte drucken Markdown korrekt**: Beim Drucken eines Lagebericht-Entwurfs erscheint die gerenderte Fassung mit Überschriften, Fettungen und Listen – nicht der Rohtext aus dem Eingabefeld. Dies gilt für alle Layout-Varianten (Toggle, Split, Akkordeon).

### Verwaltung

- **Passwort selbst ändern**: Im eigenen Profil können Nutzer unter „Sicherheit" ihr Passwort selbst ändern, sofern die Passwort-Anmeldung aktiviert ist. Alle anderen Sitzungen desselben Benutzers enden dabei, die aktuelle Sitzung bleibt bestehen.
- **Fehler bei Katalogaktionen bleiben sichtbar**: Fehler beim Statuswechsel, Deaktivieren oder Löschen in Stammdaten-Katalogen erscheinen als stehender Hinweis oben auf der Seite, nicht nur als kurzer Toast.
- **Anmeldeverfahren für Org-Führungskraft lesbar**: Die Verwaltungssektion „Anmeldeverfahren" zeigt der Org-Führungskraft die konfigurierten Verfahren in einer Nur-Lese-Ansicht.

### Bedienung

- **Speicherleiste hält Fokusziele frei**: Die Speicherleiste am unteren Bildschirmrand verdeckt keine Eingabefelder mehr. Ein Tabulator-Sprung rollt die Seite so, dass das Ziel vollständig sichtbar ist.
- **Rollen-Spalte fällt nicht mehr zusammen**: In den Modul-Einstellungen bleibt die Rollen-Auswahl bei 1280 Pixel Breite vollständig lesbar, statt auf 56 Pixel zusammenzufallen.
- **Detailköpfe brechen bei langem Namen um**: Lange Namen in Unterstützende Stellen und Bereitstellungsräumen brechen auf schmalen Bildschirmen um, statt über den Rand zu ragen.

### Betrieb und Installation

- **Desktop-App verfügbar**: Die Anwendung wird für macOS (arm64) und Windows (x64) als ausführbare Desktop-App ausgeliefert. Sie verbindet sich mit einem Server über https, merkt sich die Adresse und prüft automatisch nach Updates. Ein Deeplink-Schema lifeline://verbinden erlaubt das Vorbelegen der Serveradresse.

## [1.0.0-alpha.55](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.54...v1.0.0-alpha.55) (2026-09-29)

### Betrieb und Installation

- **Anmeldung bleibt nach Neustart erhalten**: Nutzer müssen sich nicht mehr nach jedem Neustart der Anwendung erneut anmelden. Die Sitzung bleibt bis zu 7 Tage gültig, sofern sie nicht durch Abmelden, Kontosperrung oder Passwortwechsel widerrufen wird.

## [1.0.0-alpha.54](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.53...v1.0.0-alpha.54) (2026-09-29)

### Wichtige Änderungen

In dieser Version wurden umfangreiche Architektur- und Spezifikationsarbeiten durchgeführt. 33 bereits umgesetzte Änderungen wurden archiviert und 35 neue Fähigkeiten in die technischen Spezifikationen übernommen.

### Einsatzverwaltung

**Verbesserte Fehlerbehandlung bei ungültigen Einsatz-IDs**: Die Anwendung prüft jetzt beim Aufruf von Einsatzseiten, ob die ID in der Adresszeile gültig ist. Bei ungültigen IDs (z.B. durch fehlerhafte Lesezeichen oder manipulierte Links) erfolgt eine automatische Weiterleitung zur Einsatzliste statt einer Fehlermeldung.

### Darstellung und Bedienoberfläche

**Einheitliche Kopfleisten-Hintergründe**: Die Hintergrundfarbe der Kopfleisten in der Haupt- und Einsatzansicht wird jetzt konsistent aus dem Farbschema berechnet. Dies stellt sicher, dass die Kontrastberechnung für Texte in den Kopfleisten immer korrekt funktioniert.

### Betrieb und Installation

**Dokumentierte Systemanforderungen für automatisierte Tests**: Die Systemanforderungen für das Ausführen der automatisierten Test-Suite wurden dokumentiert. Auf ausgelasteten Systemen können Tests unzuverlässig werden – die Dokumentation beschreibt die Erkennungsmerkmale und empfohlene Gegenmaßnahmen.

## [1.0.0-alpha.53](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.52...v1.0.0-alpha.53) (2026-09-29)

### Bedienbarkeit und Barrierefreiheit

- **Verbesserte Lesbarkeit im Rahmen bei Tageslicht**: Die dauerhaft dunkle Kopfleiste und Navigation erfüllt jetzt durchgängig die Kontrastschwelle von 7:1 für Tageslicht. Gedämpfte Texte (inaktive Menüpunkte, Suchfeld-Hinweise, Kürzel) wurden aufgehellt und sind dadurch besser lesbar. Gesperrte Funktionen zeigen zusätzlich zum Text ein Schloss-Symbol, damit die Information auch ohne Farbe erkennbar bleibt.

- **Klarere Alarmfarbe bei Verbindungsstörungen**: Die Störungsmeldungen GETRENNT, OFFLINE und PRÜFEN in der Synchronisierungsanzeige sind jetzt bei Tageslicht besser vom dunklen Hintergrund abgesetzt und erreichen ebenfalls einen Kontrast von mindestens 7:1.

### Betrieb und Installation

- OpenSpec-Kommandozeilenwerkzeuge (apply, archive, explore, propose, sync, update) wurden als wiederverwendbare Skills für Agenten bereitgestellt. Dies betrifft nur die interne Entwicklungsumgebung und hat keine Auswirkung auf die ausgelieferte Anwendung.

## [1.0.0-alpha.52](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.51...v1.0.0-alpha.52) (2026-09-29)

### Wichtige Änderungen

- **Navigationsrahmen**: Alle interaktiven Elemente im Navigationsrahmen (Rail, Drawer, Akkordeon-Köpfe) folgen jetzt durchgängig der gewählten Handschuh-Stufe – ohne Ausnahme. Die Rail-Spalte wächst in der Handschuh-Einstellung mit, um die Zielflächen von 72 px zu gewährleisten.

- **Node- und pnpm-Versionen**: Werkzeugversionen werden zentral über `mise.toml` gesteuert. Bei Installation aus dem Quellcode muss mise eingesetzt werden.

### Bedienung und Darstellung

- **Helligkeitsregler mit Warnsperre**: Neue Darstellungsachse mit fünf Helligkeitsstufen (100 % bis 20 %), gespeicherte Wahl je Benutzer, Bootstrap direkt beim Laden. Bei aktiven Warnungen (Gefahrengebiet mit Alarmstufe oder überfällige Meldungsbestätigung) gilt automatisch ein Helligkeitsboden von 80 %, um die Sichtbarkeit zu sichern. Bedienung über das Benutzermenü und die Sprungpalette.

- **Dateiname in Upload-Liste**: Nach Update auf aktuelle Bibliotheksversion ist der Dateiname in der Upload-Liste ohne Vorschau kein Tab-Stopp mehr (entspricht dem Verhalten ohne anklickbare Funktion).

### Lagebild ohne Netz

- **Offline-Fähigkeit**: Das Lagebild (Einsatztagebuch, Kräfte und Mittel, Betroffene, Schäden, Tiere, Gefahren, Bereitstellungsräume, Unterkünfte, Lagekarte) kann ohne Netzverbindung gelesen werden. Der Stand wird automatisch auf dem Gerät gespeichert und bis zu 24 Stunden nach der letzten Serverbestätigung vorgehalten. Der Verbindungszustand und die Uhrzeit des letzten Serverstands werden im Seitenkopf und auf der Lagekarte angezeigt.

- **Offline-Anmeldung**: Anmeldung mit den Zugangsdaten des zuletzt angemeldeten Benutzers ist ohne Netz möglich, wenn ein gültiger Lagebild-Stand vorliegt.

- **Rechteentzug**: Bei Rechteentzug auf einen Einsatz oder ein Modul wird der betroffene Bereich sofort aus dem lokalen Speicher entfernt und nicht mehr angezeigt.

### Authentifizierung und Sitzungen

- **Benutzerwechsel in mehreren Tabs**: Schreibanfragen sind an den angezeigten Benutzer gebunden. Wechselt der Benutzer in einem anderen Tab, wird ein Konfliktdialog angezeigt, der die Wahl zwischen Übernahme oder Abmeldung bietet. Parallel geöffnete Tabs gleichen An- und Abmeldungen automatisch ab.

### Qualität und Stabilität

- **End-to-End-Tests**: Zahlreiche Stabilisierungen der automatischen Testläufe – unter anderem warten Tests jetzt auf vollständige Datenladezustände statt auf Netzstille, UHS-Grundriss-Tests warten auf abgeschlossene Belegungen, Zeitprüfungen laufen unabhängig von der lokalen Zeitzone.

- **Abhängigkeiten**: Sicherheitsaktualisierungen für Build-Zeit-Abhängigkeiten (utoipa 6, antd 6.6.5, maplibre-gl 6.11.2, Fast-URI auf 3.1.7, weitere Minor- und Patch-Updates).

- **Prüfabläufe**: Das Sammel-Gate bricht nicht mehr nach dem ersten roten Schritt ab, sondern läuft alle Prüfungen durch und meldet den Gesamtstatus.

### Betrieb und Installation

- **Doppel-Storno**: Gleichzeitige Stornierungen derselben Entität (Person, Tier, Schaden, Unterkunft, Bereitstellungsraum, Platz) werden jetzt atomar im Datenbankupdate abgewiesen, sodass nur ein Storno-Nachweis entsteht.

- **Desktop-Hülle**: Messprotokoll für Tauri-2-basierte Desktop-Anwendung (macOS und Windows) liegt vor. Service Worker, Offline-Queue, Karte, Up-/Download und Deeplinks laufen auf beiden Plattformen.

### Dokumentation und Code-Pflege

- **Kommentare**: Code-Kommentare im gesamten Repository auf den heute tragenden Grund gekürzt – Ticket-Historie, Messanekdoten und Alternativerzählungen entfallen.

- **Aufräumarbeiten**: Toten Code, redundante Helfer, ungenutzte Exporte und doppelte Test-Hilfsfunktionen entfernt. Gemeinsame Muster (Katalogverwaltung, Vorlagendokumente, Anlegen-Dialoge, optimistische Updates, Fehlerbehandlung) zentralisiert.

## [1.0.0-alpha.51](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.50...v1.0.0-alpha.51) (2026-09-28)

### Lagekarte

**Zeichnungen können jetzt korrigiert werden**

- Beim Zeichnen von Linien und Flächen können einzelne Punkte mit dem neuen Knopf „Letzten Punkt zurück" widerrufen werden
- Ein Punktzähler zeigt während des Zeichnens die Anzahl der gesetzten Punkte an
- Die Esc-Taste verhält sich jetzt zweistufig: Erstes Drücken verwirft die aktuelle Zeichnung mit Quittung „Zeichnung verworfen" und lässt den Zeichenmodus aktiv, zweites Drücken beendet den Zeichenmodus
- Wenn Menüs oder Dialoge geöffnet sind, schließt Esc nur diese, nicht die Zeichnung

**Eigene Position auf der Karte**

- Neue Funktion zur Anzeige der eigenen Position als Punkt mit Genauigkeitskreis
- Die Position wird live nachgeführt und beim ersten Aktivieren einmal angeflogen
- Ein-/Ausschalten über Umschalter im Knopfblock der Karte
- Ohne sicheren Kontext (kein HTTPS/localhost) ist die Funktion gesperrt und zeigt beim Antippen den Grund an
- Die Position wird nicht gespeichert und verlässt das Gerät nicht

**Bedienung verbessert**

- Die Zeichnen-Steuerung passt jetzt auch bei schmalen Bildschirmen (ab 390 px) und halbierter Karte vollständig in den Kartenfuß
- Gesperrte Knöpfe zeigen durch blasse Farbe und Mauszeiger visuell die Sperrung an, nicht nur für Screenreader

## [1.0.0-alpha.50](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.49...v1.0.0-alpha.50) (2026-09-28)

### Betrieb und Installation

- **Stabilität unter Node.js 26 verbessert**: Der in früheren Alpha-Versionen bei End-to-End-Tests aufgetretene Absturz des Entwicklungsservers (verursacht durch V8-Fast-API-Aufrufe bei großen vorgebündelten Modulen) wurde behoben. Die Anwendung läuft nun zuverlässig auch unter Node.js 26.

### Dokumentation

- **Entwickler-Dokumentation aufgeräumt**: Die technische Dokumentation für Entwickler und KI-Agenten wurde konsolidiert und von redundanten Inhalten befreit, um die Wartbarkeit des Projekts zu verbessern.

## [1.0.0-alpha.49](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.48...v1.0.0-alpha.49) (2026-09-28)

### Wichtige Änderungen

Diese Version führt neue Datenbanktabellen und Abläufe ein:
- Neue Tabelle für Anhänge an Schäden mit Soft-Delete-Mechanismus
- Automatische Aufbewahrungsfrist-Verwaltung mit Vormerkung und Schwärzung personenbezogener Daten nach festgelegten Fristen
- Archiv-Namensraum für abgeschlossene Einsätze, zugänglich nur für System-Administratoren

### Lagekarte

**Touch-Bedienung**
- Touch-Gesten (Wischen, Zoomen mit zwei Fingern, Drehen) funktionieren jetzt zuverlässig auf Mobilgeräten und Tablets
- Kippen der Kartenansicht ist deaktiviert – die Lagekarte bleibt immer in der Draufsicht
- Größere Trefferzonen (30/48/72 px je nach Dichtestufe) für alle Marker – Kräfte, Objekte und Betroffene lassen sich leichter antippen
- Fingergroße Bildgriffe zum Verschieben, Größe ändern und Drehen von taktischen Zeichen
- Umschalter für Griffmodus (Verschieben/Größe/Drehen), damit immer nur die gewünschten Griffe aktiv sind

**Zeichen-Werkzeug überarbeitet**
- Zeichenwahl jetzt als Bildraster mit Vorschau statt Dropdown-Listen
- Suchfeld für Grundzeichen und Symbole
- „Zuletzt verwendet"-Liste der letzten sechs platzierten Zeichen
- Enter-Taste startet das Platzieren direkt aus der Suche
- Änderungen an taktischen Zeichen werden gebündelt gespeichert (600 ms Ruhezeit), nicht mehr bei jedem Klick

**Objektsuche**
- Neues Suchfeld im Paneel „Verortet" findet alle wählbaren Kartenobjekte: Einheiten, Einsatzort, Betreuungsstellen, Betroffene, taktische Zeichen
- Suche auch nach Objektart möglich („takt", „fahrzeug")
- Treffer fliegt zur Position und wählt das Objekt aus

**Kartenleiste ausblendbar**
- Ab Tablet-Breite (1024 px) lässt sich die Seitenleiste ausblenden, um mehr Platz für die Karte zu schaffen
- Wahl wird je Breitenklasse (Tablet/Desktop vs. Smartphone) gespeichert
- Zeichen-Modi öffnen die Leiste automatisch, da „Abbrechen" nur dort erreichbar ist

**Bedienung verbessert**
- Bei Smartphones (unter 390 px Breite) schließt die Wahl eines Zeichenwerkzeugs die Leiste automatisch, damit genug Karte zum Platzieren sichtbar bleibt
- Fuß der Kartenleiste rollt bei Platzmangel in sich selbst, statt andere Bedienelemente zu überdecken
- Leisten-Umschalter sitzt ab Tablet-Breite unten am Kartenrand statt im Seitenkopf
- Klick auf Personen-Cluster öffnet wieder zuverlässig die Auffächerung statt versehentlich ein anderes Zeichen auszuwählen
- Moduswechsel (z. B. Wechsel der Griffgröße) wartet ab, bis laufende Ziehgesten beendet sind

**Rückmeldungen**
- Rückfrage vor jedem unwiderruflichen Löschen: Zonen, freie Zeichen, gezeichnete Abschnittsflächen
- Erfolgsquittungen nach dem Speichern: „Zeichen gespeichert", „Fläche gespeichert", „Symbol gespeichert", „Verortung gelöscht"
- Fehler beim Speichern werden gemeldet, Erfolgsquittung erscheint nur bei tatsächlichem Erfolg

### Schäden

**Fotos und Dateien**
- Neues Paneel „Fotos und Dateien" auf der Schaden-Detailseite
- Erlaubte Formate: JPEG, PNG, WebP, HEIC, HEIF, PDF (bis 25 MB)
- Download über Schadensroute, pseudonyme Spur im Einsatztagebuch ohne Dateinamen
- Entfernen mit Rückfrage – Datei verschwindet aus der Liste, ETB-Nachweis bleibt
- Fotos und Dateien werden bei der Schwärzung nach Aufbewahrungsfrist automatisch gelöscht
- Keine Fotos/Dateien bei stornierten Schäden oder ohne Schreibrecht am Modul Schäden

### Verwaltung

**Aufbewahrung abgeschlossener Einsätze**
- Neuer Bereich „Aufbewahrung" in der Verwaltung, nur für System-Administratoren der eigenen Organisation
- Übersicht aller abgeschlossenen Einsätze mit Aufbewahrungszustand und Fristen
- Archivakte zeigt pseudonyme Register (Personen, Tiere, Schäden) und Einsatztagebuch – alle personenbezogenen Daten sind geschwärzt
- Aufbewahrungszustände: ohne Frist, Frist läuft, fällig, vorgemerkt, Schwärzung steht aus, geschwärzt
- Wiederherstellen während 30-Tage-Karenz: hebt Vormerkung auf und setzt neue Frist
- Nach Ablauf der Karenz ist Wiederherstellen nicht mehr möglich

**Aufbewahrungsfrist setzen**
- Frist-Paneel in den Einsatz-Einstellungen (für Einsatzleitung und System-Admin)
- Frist verkürzen (auch erstmaliges Setzen) nur nach Rückfrage
- Frist aufheben ohne Rückfrage
- Ohne Recht gesperrt mit Hinweis

**Automatische Vormerkung und Schwärzung**
- System prüft regelmäßig abgelaufene Fristen und merkt Einsätze automatisch vor
- Nach 30-Tagen-Karenz: Schwärzung aller personenbezogenen Daten (Namen, Adressen, Geburtsdaten, Notizen, etc.)
- Registriernummern, Einsatztagebuch-Wortlaut und Zeitstempel bleiben erhalten
- Fehlerhafte Audit-Einträge blockieren die Schwärzung – System versucht automatisch erneut beim nächsten Lauf

### Einsatztagebuch

**Archiv-Ansicht**
- Archiv-Einsatztagebuch zeigt Wortlaut, Eingangszeit, Berichtigungsverweise und Veranlassung
- Typfilter und „Ältere laden"-Funktion
- Nachträge und Berichtigungen bleiben nach der Schwärzung im Wortlaut sichtbar

### Einsatzakte

**Lesesperre bei Aufbewahrung**
- Hinweis „eingefroren … außer der Aufbewahrungsfrist" bei gesperrten Einsätzen
- Nach Fristablauf: reguläre Routen (Detail, ETB, Personen, Anhänge, Live) sind für alle Rollen gesperrt (403)
- Zugriff nur noch über Archiv-Namensraum für System-Admin

### Dokumente

**Gemeinsame Bausteine**
- Dateifeld und Download-Anker sind jetzt in Schäden und Dokumentenablage einheitlich gestaltet
- Verbesserte Kontraste der Dateinamen und Zusatzangaben in Tag- und Nacht-Modus
- Fokus nach „Speichern und nächste" landet jetzt zuverlässig auf „Datei wählen", auch wenn das erste Eingabefeld versteckt ist

### Betrieb und Installation

**Anhang-System**
- Einheitliche Prüfkette für alle Datei-Uploads: Typ, Größe, Virenscan vor dem Speichern
- Linker-Register für modulgebundene Anhänge – neue Anhang-Typen werden zentral registriert
- Entfernte Schaden-Anhänge bleiben generisch gesperrt und können nicht erneut über andere Wege verknüpft werden
- Abschottung als ablegende Person: Anhänge können nur über die zugehörige Modulroute gelöscht werden

**Sicherheit**
- Fremde Organisationen können keine Anhänge verknüpfen oder löschen
- Chat und ETB akzeptieren keine Schaden-Anhänge
- Virenscan-Ausfall führt zu 503-Fehler (fail-closed) – keine Datei wird ohne Prüfung gespeichert
- Audit-System bricht bei fehlenden Akteuren ab, statt Einträge stumm auszulassen

## [1.0.0-alpha.48](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.47...v1.0.0-alpha.48) (2026-09-25)

### Wichtige Änderungen

- **Neue Datenbanktabellen**: Mit diesem Release werden neue Datenbanktabellen für das Organisationslogo (`org_logo`) und für Anhänge im Einsatztagebuch (`etb_eintrag_anhang`) eingeführt. Die Datenbankmigrationen werden beim ersten Start automatisch ausgeführt.

### Einsatztagebuch

- **Fotos und Dokumente anhängen**: Einsatztagebuch-Einträge können jetzt mit bis zu 10 Dateien (Fotos, PDFs, Office-Dokumente) versehen werden. Die Dateien werden direkt beim Erfassen hochgeladen und erscheinen in der Zeitachse mit Download-Link.

- **Druckansicht**: Das Einsatztagebuch kann jetzt über einen neuen "Drucken / als PDF"-Link ausgedruckt werden. Die Druckansicht zeigt alle Einträge der aktuellen Filterauswahl in einer übersichtlichen Tabelle mit Organisationslogo und Druckkopf. Berichtigungen werden in beide Richtungen dargestellt.

- **Verbesserte Offline-Unterstützung**: Während eines laufenden Hochladevorgangs bleibt die Erfassung gesperrt, auch wenn zwischen Tabs gewechselt wird. Ohne Internetverbindung ist die Anhang-Funktion deaktiviert, Texteinträge können weiterhin erfasst werden.

- **Datenschutz bei Anhängen**: Hochgeladene Dateien, die noch nicht an einen Eintrag gebunden sind, können nur von der Person eingesehen werden, die sie hochgeladen hat.

### Lagekarte

- **Bessere Bedienbarkeit auf kleinen Bildschirmen**: Die Zeitachse nutzt den verfügbaren Platz besser aus und verdeckt keine Kartenknöpfe mehr. Beim Durchblättern mit der Tastatur werden fokussierte Elemente nicht mehr von der Zeitachse überlagert.

### Kräfte und Mittel

- **Verbesserte Druckdarstellung**: Die Tabellenkopfzeile wird jetzt beim Ausdruck auf jeder Seite wiederholt. Der Seitenkopf wurde entfernt, um Dopplungen mit dem Druckkopf zu vermeiden.

### Führung und Dokumentation

- **Überarbeiteter Druck für alle Browser**: Lageberichte, Befehle und das Meldebild drucken jetzt in Firefox, Safari und Chromium korrekt über mehrere Seiten. Die Druckausgabe erfolgt direkt über den Browser, nicht mehr über den Server.

- **Lagebericht-Entwurf vollständig druckbar**: Auch wenn die Vorschau nicht eingeschaltet ist, wird der Lagebericht-Entwurf jetzt vollständig als formatierter Text gedruckt, nicht mehr als Rohtext-Eingabefeld.

- **Gemeinsamer Druckkopf**: Alle Druckstücke zeigen jetzt einen einheitlichen Kopf mit Organisationslogo, Dokumentart, Einsatznummer, Ersteller und Druckzeitpunkt in der eingestellten Zeitzone.

- **Drucken erst mit vollständigen Daten**: Der Druckdialog öffnet sich erst, wenn alle benötigten Daten (z.B. Organisationsname) geladen sind. Bei Ladefehlern bleibt der Druckknopf gesperrt und zeigt den Grund an.

### Verwaltung

- **Organisationsname und Logo**: In der Verwaltung unter "Organisation" können Administratoren jetzt den Namen der Organisation ändern und ein Logo (PNG oder JPEG, maximal 1 MB) hochladen. Das Logo erscheint auf allen Druckstücken neben dem Organisationsnamen.

### Bedienung und Barrierefreiheit

- **Verbesserte Touch-Bedienung auf Mobilgeräten**: Die Erfassungsleiste im Einsatztagebuch nutzt auf Smartphones den Platz besser aus und belegt höchstens die halbe Bildschirmhöhe. Metadatenfelder lassen sich jetzt waagerecht durchscrollen, statt untereinander zu stapeln.

- **Fokusführung optimiert**: Beim Durchblättern mit der Tastatur werden fokussierte Elemente nicht mehr von angepinnten Leisten oder fixierten Spalten überdeckt. Dies betrifft Einsatztagebuch, Gefahrenmatrix und Befehlsseite.

- **Ruhigeres Laden**: Spät eintreffende Daten verschieben bereits angezeigte Inhalte nicht mehr (Cumulative Layout Shift reduziert). Das betrifft insbesondere das Einsatztagebuch, die Lagekarte und die Einsatzauswahl.

### Fehlerbehebungen

- **Stabile Namensänderung**: Nach dem Speichern des Organisationsnamens wird der neue Name sofort angezeigt, auch wenn die Bestätigung vom Server verzögert eintrifft oder fehlschlägt.

- **Druckkopf präzisiert**: Der Druckkopf zeigt jetzt "Gedruckt von" statt "Erstellt von", um klarzustellen, dass die druckende Person gemeint ist, nicht die Urheberschaft des Dokuments.

- **Schutz vor Datenverlust**: Im Einsatztagebuch werden eingetippte Texte und gewählte Dateien nicht mehr stillschweigend verworfen, wenn während eines Hochladevorgangs Änderungen vorgenommen oder zwischen Tabs gewechselt wird. Bei widersprüchlichen Einträgen (z.B. zwei Browser-Tabs mit demselben Entwurf) erhält der zweite Tab eine klare Fehlermeldung statt eines unerwarteten Verhaltens.

- **Konfigurationstests robuster**: Ein seltener Fehler, bei dem Konfigurationstests in der Entwicklung das gesamte Test-Binary beendeten, wurde behoben.

## [1.0.0-alpha.47](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.46...v1.0.0-alpha.47) (2026-09-25)

### Wichtige Änderungen

- **Demo-Daten zur Laufzeit**: Über den neuen Schalter `--demo-daten` bzw. die Umgebungsvariable `LIFELINE_DEMO_DATEN=true` wird eine neue Verwaltungssektion für Demo-Daten freigeschaltet. Ohne diesen Schalter bleiben die Endpunkte vollständig unsichtbar. Der Schalter aktiviert einen harten Löschweg für Demo-Daten – beim Start wird eine Warnung ausgegeben.

- **Neue Datenbanktabellen**: Die Migration 0123 legt die Tabellen `demo_import` (Importkopf mit aktiver Import-Sperre je Organisation) und `demo_herkunft` (Herkunftsmarke an Demo-Stammdaten) an.

- **ID-Sperre für Demo-Einsätze**: Einsatz-IDs, die einmal für einen Demo-Einsatz verwendet wurden, werden auch nach dessen Entfernen nicht mehr für echte Einsätze vergeben. Die Historie bleibt als Sperre bestehen.

### Verwaltung

- **Demo-Daten-Verwaltung**: System-Administratoren finden unter „Demo-Daten" eine neue Sektion zur Verwaltung von Demo-Daten. Sie zeigt den aktuellen Stand (nicht importiert, oder importiert am … mit Verweis auf den Demo-Einsatz) und erlaubt das Importieren, Neu-Importieren und Entfernen des Demo-Szenarios. Neu-Importieren und Entfernen stehen nur bei vorhandenem Import zur Verfügung, beide hinter einer Sicherheitsrückfrage.

- **Demo-Hinweis in der Einsatzliste**: System-Administratoren sehen in der Einsatzliste einen Info-Hinweis auf verfügbare Demo-Daten, solange noch kein Demo-Einsatz importiert ist. Der Hinweis steht unter dem Kachelraster und verweist per Knopf auf die Demo-Verwaltung.

- **Spaltenschalter in Kartenverwaltungen**: Die Verwaltungen für Online-Kartenquellen und Offline-Karten zeigen jetzt einen Spaltenschalter mit Zähler in der Werkzeugzeile. Bei kleineren Bildschirmbreiten (unter 992 px) werden die Spalten „URL" und „Attribution" automatisch ausgeblendet und können über das Spaltenmenü wieder eingeblendet werden. Die Aktionsspalte bleibt stets sichtbar.

### Betrieb und Installation

- **Demo-Szenario „Starkregen Musterstadt"**: Das importierte Szenario umfasst einen vollständigen Übungseinsatz mit vier Einsatzabschnitten, fünf Einheiten, acht Fahrzeugen (mit FMS-Status 2, 3, 4, 6), zwölf Personen, acht Meldungen (darunter eine überfällige Rückmeldung und eine bestätigte Sofortmeldung), fünf Aufträgen (drei vollzogen, zwei offen), einer UHS mit sechs Plätzen, einem Bereitstellungsraum, zwölf Betroffenen (verschiedene Sichtungskategorien, acht in der UHS), zwei Gefahrengebieten mit Warnstufen, einem Evakuierungsbezirk mit Standmeldungen, einer Betreuungsstelle mit Belegungen, einem freigegebenen Befehl, einem freigegebenen Lagebericht und drei Erinnerungen. Insgesamt 131 Einsatztagebucheinträge über alle Pflichttypen verteilt.

- **Importverhalten**: Der Import erfolgt atomar in einer Transaktion. Scheitert ein Schritt, bleibt die Datenbank unverändert. Vorhandene Stammdaten derselben Organisation mit gleicher Kennung (Funkrufname, Personalnummer, Bestandsnummer) werden mitbenutzt, ohne die Demo-Herkunftsmarke zu erhalten. Der Import dauert unter Laborbedingungen etwa 40–60 ms.

- **Konfliktbehandlung**: Läuft bereits ein Import für die eigene Organisation, wird ein weiterer Import mit HTTP 409 abgelehnt. Nach einem Fehler (z. B. Netzfehler, Timeout, 409) wird der aktuelle Demo-Stand automatisch neu geladen, um sicherzustellen, dass die Anzeige den tatsächlichen Serverstand widerspiegelt.

### Stabilität und Qualität

- **Test-Stabilisierung**: Mehrere Timing-bedingte Test-Wackler in der Ende-zu-Ende-Testsuite wurden behoben, darunter Wettläufe beim Warten auf Cluster-Marker, beim Anfangsfokus in Dialogen, bei Spaltenschalter-Tests mit aktiven Online-Quellen und bei der Betreuungs-Betroffenen-Ansicht.

- **Lagekarten-Marker**: Lagekarten-Specs warten jetzt aktiv auf das Erscheinen von Cluster-Markern, statt sie einmalig zu lesen. Spaltenschalter-Tests hinterlassen keine aktiven, unerreichbaren Online-Quellen mehr, die nachfolgende Specs stören könnten.

- **Ablösungsschicht-Tests**: Eine Minutengrenze im Live-Zufluss-Test wurde entschärft, um Abrundungseffekte zu vermeiden.

## [1.0.0-alpha.46](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.45...v1.0.0-alpha.46) (2026-09-25)

### Wichtige Änderungen

Beim Export von Einsatzdaten (Archivierung, Datenübergabe) werden nun auch Freitexte in Chat-Kanälen, Chat-Nachrichten und Erinnerungen anonymisiert. Die Struktur (Zeitpunkte, Verfasser, Status) bleibt dabei erhalten.

### Betreuung

Für Betreuungsbezirke und -stellen steht jetzt ein Meldeverlauf zur Verfügung, der alle Stand- und Belegungsmeldungen chronologisch anzeigt – einschließlich nachgetragener und zurückgenommener Einträge. In der Datensicht lässt sich der Verlauf per Aufklappbereich ein- und ausblenden. Meldungen können einzeln zurückgenommen werden; eine Rückfrage schützt vor versehentlichen Änderungen.

### Datenschutz und Archivierung

Die DSGVO-konforme Schwärzung von Einsatzdaten wurde umfassend erweitert:

- **Chat und Erinnerungen**: Kanalnamen, Nachrichteninhalte, Erinnerungstitel und -beschreibungen sowie Empfängerfunktionen werden beim Export anonymisiert. Gelöschte Nachrichten und Nachrichten mit Anhängen werden ebenfalls berücksichtigt.

- **Lagekarte und Einsatzabschnitte**: Freitextfelder wie Abschnittsbemerkungen, Erreichbarkeit, Abschnittsaufträge, Hinweise zu Sprechgruppen, Kartennamen und Lage-Snapshots werden geschwärzt. Strukturierte Daten wie Kurzbezeichnungen, Labels und Kommunikationsmittel (Digitalfunk, Mobil, Festnetz) bleiben erhalten.

- **Zonen und Gefahrengebiete**: Nutzer-Labels werden entfernt, während die geografischen Geometrien und die zugehörigen Einsatztagebuch-Einträge erhalten bleiben.

- **Technische Absicherung**: Ein automatisierter Wächter prüft bei Datenmodell-Änderungen, dass keine personenbezogenen Daten durch neue Verknüpfungen versehentlich der Schwärzung entgehen. Kommunikationsmittel-Eingaben werden auf die zulässigen Werte geprüft.

## [1.0.0-alpha.45](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.44...v1.0.0-alpha.45) (2026-09-25)

### Lagekarte

- **Verbesserte Bedienbarkeit auf Touch-Geräten**: Schalter (Kippschalter) in der Lagekarten-Seitenleiste passen sich nun an die gewählte Dichte-Stufe (Kompakt/Normal/Komfortabel) an. Auf Führungs-Tablets sind die Schalter jetzt in allen Stufen ausreichend groß für die Bedienung mit Handschuhen (24–72 px statt bisher einheitlich 23 px).

- **Optimierte Darstellung der Seitenleiste**: Die Bildnamens-Zeilen in der Lagekarten-Seitenleiste brechen nun bei langen Namen korrekt um, sodass bei komfortabler Dichte nichts mehr aus der 300-px-Leiste ragt. Der Bildname erhält mindestens 100 px Breite, bevor die Zeile umbricht.

- **Barrierefreiheit**: Alle Schalter für Fachebenen (z. B. Wetterwarnungen, Energieanlagen) verfügen nun über zugängliche Namen für Screenreader und andere Hilfstechnologien.

## [1.0.0-alpha.44](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.43...v1.0.0-alpha.44) (2026-09-25)

### Wichtige Änderungen

- Neue Datenbank-Migrationen für Betreuungsstellen und Verbleibserfassung – Automatische Migration beim ersten Start dieser Version

### Betroffenenerfassung

- Beim Verbleib „Notunterkunft" kann nun eine konkrete Betreuungsstelle angegeben werden, um nachzuvollziehen, wo Betroffene untergebracht sind
- Die Betreuungsübersicht zeigt bei entsprechender Berechtigung, wie viele Personen namentlich erfasst sind

### Betreuung und Unterbringung

- Stand- und Belegungsmeldungen können jetzt offline erfasst werden – bei unterbrochener Verbindung werden sie vorgemerkt und automatisch übertragen, sobald das Netz wieder steht
- Bereits gespeicherte Meldungen werden beim erneuten Senden erkannt und nicht doppelt eingetragen
- Dialoge zeigen immer den aktuellen Datenstand, auch wenn während der Bearbeitung neue Meldungen von anderen Geräten eintreffen
- Personenzahlen (Plangröße, Kapazität, Belegung, Evakuierte) sind auf maximal 1.000.000 begrenzt, um versehentliche Zahlendreher abzufangen
- Meldezeitpunkte aus der Zukunft (z. B. durch falsch gestellte Geräteuhr) werden auf die aktuelle Zeit korrigiert, damit die Kopfzahlen korrekt berechnet werden
- Bereits erfolgte Leermeldungen können nicht mehr versehentlich doppelt abgesetzt werden
- Der Räumungsstatus folgt automatisch neuen Meldungen, solange er nicht aktiv geändert wurde
- Betreuungsstellen können auch nach Schließung noch als Verbleib gewählt werden, für bereits untergebrachte Personen
- Kontrast-Verbesserungen: ausgewählte Optionen (z. B. „geschlossen", „geschätzt", „gezählt") sind nun auch bei Tageslicht besser lesbar

### Unterbringung – Platzverwaltung

- Die Platzkarte in Unterbringungsstellen kann auf Touchgeräten (Tablet, Handschuh-Modus) jetzt über ein Aktionsmenü bedient werden – ein Antippen der Karte öffnet alle Funktionen (Zuweisen, Freigeben, Umbetten, Bearbeiten) in einem Menü
- Das Menü bleibt auch bei kleinen Bildschirmen vollständig im sichtbaren Bereich und kann per Tastatur bedient werden (Enter öffnet, Escape schließt)
- Nach Datenaktualisierungen schließt sich ein offenes Menü automatisch

### Lagekarte

- Ab fünf nicht verorteten Objekten erscheint ein Suchfeld über der Liste, um schnell bestimmte Einheiten, Fahrzeuge oder Personen zu finden
- Die Suchfilterung arbeitet live und zeigt die Trefferzahl an
- Abstände und Schaltflächen passen sich jetzt durchgängig an die gewählte Dichtestufe (kompakt/komfortabel/handschuh) an

### Kommunikation – Aufträge und Befehle

- Aufträge mit mehr als drei Empfängern können nun vollständig quittiert werden – bisher waren Empfänger ab dem vierten nicht mehr erreichbar
- Die Anzeige unterscheidet klar zwischen quittierten und offenen Empfängern

### Bedienung und Barrierefreiheit

- Kleine Schaltflächen (z. B. „OK" in Bestätigungsdialogen) wachsen nun auch in der Breite mit der Dichtestufe, nicht mehr nur in der Höhe
- Tabellenüberschriften verdecken keine fokussierten Bedienelemente mehr beim Rückwärts-Tabben durch eine Tabelle
- Die Sprungpalette (Schnellnavigation mit Strg+K) zeigt ein Vorschau-Symbol, das auch per Toucheingabe erreichbar ist

### Verwaltung

- Modulzeilen in den Einstellungen zeigen jetzt, warum ein Modul nicht ausgeblendet werden kann (z. B. „nur Einsatzleitung", „nur Admins", „Einsatz abgeschlossen")

### Betrieb und Installation

- Dokumentation zum Betrieb im Einsatz-LAN ergänzt: Hinweise zu HTTPS-Einrichtung mit festem Hostnamen für stabile Offline-Funktionalität, Einschränkungen bei Klartext-HTTP über IP-Adresse (kein Service Worker, keine Passkeys)

## [1.0.0-alpha.43](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.42...v1.0.0-alpha.43) (2026-09-25)

### Betroffene und Schäden

**Betreuungsstellen: Volle Stellen im Blickfeld**  
Die Anzahl voller Betreuungsstellen wird jetzt im Seitenkopf und im Blockkopf „Betreuungsstellen" angezeigt. Bisher stand die Auslastung „voll" oder „überbelegt" nur in der Stellentabelle, die bei mehreren Bezirkskarten oft unter der Falz liegt. Die neue Anzeige „· n voll" erscheint in der Meta-Zeile des Seitenkopfs – der einzigen Zeile, die immer sichtbar bleibt.

**Kopfzahl „ohne Meldung" berücksichtigt jetzt den Betriebsstatus**  
Die Berechnung der Betreuungsstellen ohne Meldung wurde korrigiert: Es werden nur noch Stellen gezählt, die zum Stichtag auch tatsächlich betrieben wurden. Bisher wurden auch Stellen mitgezählt, die erst nach dem Stichtag angelegt oder zum Stichtag bereits geschlossen waren. Der Hinweis „Untergrenze" in der Verpflegungsplanung erscheint dadurch seltener.

### Lagekarte

**Karten-Dialoge lassen sich mit Enter abschicken**  
In beiden Karten-Dialogen (Kartenquelle hinzufügen, Attribution bearbeiten) kann die Eingabe jetzt mit Enter im URL-Feld abgeschickt werden. Bisher musste der Absende-Button geklickt werden.

### Betrieb und Installation

**Deutlich schnellere Test-Ausführung**  
Die Ausführungszeit der Rust-Tests wurde erheblich reduziert: Datenbankmigrationen werden nur einmal je Testlauf statt bei jedem einzelnen Test durchgeführt. Die Passwort-Hashing-Geschwindigkeit in Debug-Builds wurde optimiert. Lokal verringert sich die reine Testzeit von über 7 Minuten auf unter 2 Minuten.

**Zuverlässigerer Offline-Test für Lagekarte**  
Der automatisierte Test für die Offline-Verfügbarkeit der Lagekarte wartet jetzt auf die vollständige Aktivierung des Service Workers, bevor die Funktionalität geprüft wird. Dies verhindert gelegentliche Fehlschläge bei schnellen Systemen.

## [1.0.0-alpha.42](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.41...v1.0.0-alpha.42) (2026-09-24)

### Wichtige Änderungen

Diese Version bringt umfangreiche Datenbankänderungen durch mehrere Migrationen:

- **Migration 0118**: Neue Tabellen für das Fachmodul Verpflegung (Zeitfenster und Ausgaben) sowie Koordinaten für Betreuungsstellen
- **Migration 0119**: Evakuierungsbezirke als neuer Zonentyp auf der Lagekarte mit Verknüpfung zu den Evakuierungsbezirken der Betreuung
- **Migration 0120**: Konsolidierung nach Alpha-Merge

Ein Datenbankbackup vor dem Update wird empfohlen.

### Lagekarte

- Betreuungsstellen können jetzt auf der Lagekarte verortet werden – die Stellen erscheinen als Marker in der Betroffenen-Ebene und lassen sich aus dem Modul Betreuung heraus platzieren
- Evakuierungsbezirke werden als eigener Zonentyp auf der Lagekarte dargestellt – Flächen mit Beschriftung "Name · Räumung: ..." in Siena-Braun
- Aus dem Modul Betreuung heraus kann direkt zu Stellen und Evakuierungsbezirken auf der Karte gesprungen werden ("Auf Karte zeigen")
- Unverortete Betreuungsstellen zeigen den Menüeintrag "Auf Karte verorten", der direkt in den Platziermodus der Lagekarte führt
- Die Darstellung von Betreuungsstellen und Evakuierungsbezirken ist nur bei Lesezugriff auf das Modul Betreuung sichtbar
- Deeplinks für Betreuungsstellen (`?stelle=`) und Evakuierungsbezirke (`?evakuierungsbezirk=`) ermöglichen den direkten Sprung zu Elementen auf der Karte
- Beim Stornieren von Betreuungsstellen werden zugeordnete Kartenflächen automatisch entfernt

### Kräfte und Mittel

**Neues Fachmodul Verpflegung** zur Planung und Überwachung der Verpflegungsversorgung:

- Zeitfenster für geplante Verpflegung mit Bezeichnung, Zeitraum, Bedarf (Einsatzkräfte/Betreute/Gesamt) und Kostformen (Standard, vegetarisch, vegan, halal, koscher)
- Erfassung ausgegebener Portionen mit Ort, Zeitpunkt, Menge und Kostformen sowie optionaler Bemerkung
- Automatische Deckungsüberwachung: Anzeige von Bedarf, bereits Ausgegebenem und Fehlmengen – sowohl gesamt als auch je Kostform
- Einstufung der Versorgungslage: "Gedeckt" (ab Beginn gedeckt), "Offen" (noch nicht erreicht), "Unterdeckung" (Beginn erreicht, Fehlmenge vorhanden)
- Segmentierung der Zeitfenster in "laufend & anstehend" und "vergangen"
- Bedarfsvorschläge auf Basis der aktuellen Einsatzkräfte (aus dem Personalmodul) und Betreuungszahlen (aus dem Betreuungsmodul)
- Direkte Nachforderung aus der Verpflegung heraus mit vorausgefüllter Begründung bei Unterdeckung
- Ausgaben können zurückgenommen werden (z.B. bei Fehleingaben)
- Kennzahlen im Seitenkopf: Anzahl Zeitfenster und Anzahl mit Unterdeckung
- Das Modul ist über die Stab-Ansicht als S4-Werkzeug "Verpflegung" erreichbar (ersetzt "Fahrzeuge" in der S4-Zeile)

### Kommunikation

- Nachforderungen können jetzt über Deeplinks mit Vorbelegung geöffnet werden – wird vom Verpflegungsmodul bei Unterdeckung genutzt
- Das Begründungsfeld bei Nachforderungen wächst jetzt auf bis zu vier Zeilen, damit längere Texte vollständig sichtbar sind

### Betrieb und Installation

- Lage-Snapshots erfassen jetzt auch verortete Betreuungsstellen und Evakuierungsbezirke
- Schwärzung: Koordinaten von Betreuungsstellen bleiben erhalten, Ort und Bemerkung bei Verpflegungsausgaben werden entfernt
- Rechteprüfung: Zuordnung von Evakuierungsbezirken zu Zonen erfordert Schreibzugriff auf das Modul Betreuung
- Live-Updates: Änderungen an Verpflegungsdaten, Betreuungsstellen-Verortungen und Evakuierungsbezirks-Zuordnungen werden in Echtzeit an alle Clients verteilt
- Zeitangaben in ETB-Einträgen zur Verpflegung verwenden die Zeitzone der Organisation

## [1.0.0-alpha.41](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.40...v1.0.0-alpha.41) (2026-09-24)

### Lage-Dashboard

- Die Kennzahl „Evakuiert" wird auf Lageplatz B angezeigt, sobald der Einsatz aktive Evakuierungsbezirke hat. Sie zeigt die Anzahl evakuierter Personen und die geplante Gesamtzahl. Ohne aktive Bezirke bleibt der Platz leer. Ein Klick auf die Kennzahl führt zur Betreuungsseite, sofern das Modul freigeschaltet ist.

### Betroffene

- Änderungen an Evakuierungsbezirken auf der Betreuungsseite aktualisieren die Einsatzansicht, damit die Kennzahl „Evakuiert" sofort den neuen Stand widerspiegelt.

### Bedienung und Navigation

- Die Sprungpalette zeigt nun für alle Datensatzsorten eine Vorschau-Ansicht (→): Einsatztagebuch-Einträge, Meldungen, Aufträge, Fahrzeuge, Personal, Einheiten, Schäden, Unterbringungs- und Hilfsmittelstandorte, Lageberichte, Gefahrengebiete und Einsatzabschnitte können direkt in der Palette betrachtet werden, ohne die aktuelle Seite zu verlassen.
- Vorschauen von Gefahrengebieten zeigen die bewerteten Gefahren als Matrixauszug.
- Verweise innerhalb der Vorschau schließen die Palette automatisch.
- Existiert ein Datensatz nicht mehr, wird dies in der Vorschau als „nicht mehr vorhanden" angezeigt.

### Ablösung

- Die Reihenfolge der Schichtkarten bleibt nach Fälligkeit eingefroren, auch wenn andere Nutzer Rhythmus oder Beginn ändern. Weicht die Sortierung des Servers ab, erscheint ein Sammelbanner „Reihenfolge geändert" mit Hinweis auf fällige Schichten, die weiter unten stehen. Ein Klick auf das Banner übernimmt die neue Sortierung. Die Ansicht taut auch bei Ansichtswechsel oder eigener Änderung von Rhythmus oder Vorgabe auf.

## [1.0.0-alpha.40](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.39...v1.0.0-alpha.40) (2026-09-23)

### Wichtige Änderungen

Diese Version führt ein neues Fachmodul **Betreuung** ein, das Evakuierung und Betreuungsstellen verwaltet. Es wird eine Datenbankmigration durchgeführt, die automatisch beim ersten Start erfolgt.

### Betreuung

Neu: Das Fachmodul **Betreuung** steht ab dieser Version zur Verfügung. Es unterstützt die Erfassung und Dokumentation von Evakuierungsmaßnahmen und Betreuungsstellen.

**Evakuierung:**
- Evakuierungsbezirke können angelegt und bearbeitet werden
- Plangröße der zu evakuierenden Personen kann hinterlegt werden (geschätzt oder konkret)
- Standmeldungen dokumentieren den Fortschritt der Evakuierung
- Kennzahl „Evakuiert" zeigt den aktuellen Stand im Verhältnis zur Plangröße
- Kartendarstellung im Plan-Modus zeigt alle Evakuierungsbezirke auf einen Blick

**Betreuungsstellen:**
- Betreuungsstellen können angelegt, bearbeitet und geschlossen werden
- Kapazität (Plangröße) wird beim Anlegen erfasst
- Belegungsmeldungen dokumentieren die Auslastung
- Freie Plätze und Auslastung (gering/mittel/hoch/voll) werden angezeigt
- Tabellendarstellung mit allen relevanten Informationen auf einen Blick
- Vor dem Schließen einer Stelle muss eine Leermeldung (Belegung 0) erfasst werden

**Bedienung:**
- Direktlinks zu einzelnen Bezirken oder Stellen mit automatischem Scrollen und Hervorhebung
- Rückgängig-Funktion für Stand- und Belegungsmeldungen direkt nach dem Melden
- Aktionsmenü an jeder Karte und Tabellenzeile mit allen verfügbaren Aktionen
- Ohne Schreibrecht werden gesperrte Aktionen mit Hinweis auf den Grund angezeigt
- Zeitpunkte können bei allen Meldungen angepasst werden, jedoch maximal 60 Sekunden in der Zukunft

**Einsatztagebuch:**
- Alle Aktionen im Betreuungsmodul werden automatisch im Einsatztagebuch dokumentiert
- Nachträge und Rücknahmen werden korrekt gekennzeichnet und unterschieden
- Bei Nachtragung älterer Meldungen wird der aktuelle Stand mit angegeben

**Lagedarstellung:**
- Betreuungsdaten werden in Echtzeit über Live-Ereignisse an alle Arbeitsplätze verteilt
- Status von Evakuierungsbezirken und Betreuungsstellen sind farblich gekennzeichnet

**Datenschutz:**
- Bezeichnungen von Bezirken und Stellen werden bei der Schwärzung von Einsätzen automatisch anonymisiert

## [1.0.0-alpha.39](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.38...v1.0.0-alpha.39) (2026-09-23)

### Wichtige Änderungen

Die Backend-Migrationen dieses Releases müssen in der richtigen Reihenfolge angewendet werden. Beim Zusammenführen mehrerer Entwicklungszweige wurde eine automatische Prüfung eingeführt, die Migrationsnummern-Kollisionen verhindert.

### Führung und Lageüberblick

Das Lage-Dashboard zeigt nun eine **lagebezogene Kennzahlreihe** mit sechs Plätzen: vier feste Kernplätze (Betroffene, Kräfte, Vermisste, Einsatzdauer) und zwei Lageplätze. Der erste Lageplatz zeigt den Pegel nur bei festgelegtem Pegel, sonst „Verbleib offen". Der dritte Platz zeigt „Schäden offen". Die Kennzahlreihe reagiert auf bewusste Entscheidungen am Einsatz und hält den gewählten Zuschnitt mit einem Sammelbanner.

Ein neues Fachmodul **Wetter & Pegel** steht zur Verfügung und bietet:
- 24-Stunden-Pegelverlauf mit Verlaufslinie, Minimal- und Maximalwerten
- DWD-Warnungen der Warnzelle des Einsatzorts (aktuelle und angekündigte) mit amtlicher Warnstufe und Beschreibung
- 24-Stunden-Wettervorhersage im 3-Stunden-Takt

Jeder Teil des Moduls trägt seinen eigenen Datenstand und zeigt an, wenn Informationen veraltet sind (ab 30 Minuten für Pegel, ab 3 Stunden für Wetter) oder der Abruf fehlgeschlagen ist. Das Modul ist über die Pegel-Kennzahl und die Überblick-Marke erreichbar.

### Einsatztagebuch

Das Einsatztagebuch zeigt nun **serverseitige Zähler**: Die Kopfzeile und Bilanz-Leiste zeigen die exakte Gesamtzahl aller Einträge und die Verteilung nach Typ – auch über das aktuell geladene Fenster hinaus. Im Filter wird die genaue Trefferzahl angezeigt („7 Treffer" statt einer Zählung der sichtbaren Zeilen).

### Lagekarte

Die Lagekarte bietet eine neue Ebene **„Betroffene"**, die Personen als eigene Kartenelemente anzeigt. Die Ebene ist standardmäßig ausgeblendet und folgt dem Zugriffsrecht auf das Modul „Personen". Sie zeigt:
- Personen-Marker mit vergrößerter Trefferzone je Dichtestufe (30/48/72 px)
- Personen-Cluster, die ihre Zusammensetzung nach Sichtungskategorie farblich darstellen
- Sichtungslegende mit modusfolgender Außenkante
- Verortung löschen für Personen im Inspector

Die Cluster werden in einer eigenen Ebene unter den Kräfte-Markern dargestellt. Bei geteilter Ansicht bleibt die Ebenenauswahl „Betroffene" auch ohne Modulzugriff gespeichert. Im Historienmodus wird die Ebene bei ausgeblendeten Modulen nicht angezeigt.

### Kräfte und Mittel

Die Fahrzeugseite bietet eine neue Ansicht **„FMS-Tableau"**, die Fahrzeuge nach Einheiten gegliedert als Kachelraster darstellt. Jede Kachel zeigt Rufname und FMS-Status und kann per **Ziffernkürzel 0–9** direkt angesteuert werden. Nach einem Statuswechsel kehrt der Fokus automatisch zum Auslöser zurück, sodass mehrere Fahrzeuge hintereinander per Tastatur bedient werden können. Die Ansicht ist über eine Segmentleiste „Liste / FMS-Tableau" und einen Deeplink `?ansicht=tableau` erreichbar.

Die Modulzähler im Überblick (Einheiten, Einsatzabschnitte, Meldungen, Aufträge, Erinnerungen, Chat) werden nun **serverseitig** gezählt und zeigen exakte Zahlen ohne Laden der vollständigen Listen. Die Anzeige aktualisiert sich live bei Änderungen.

### Betroffene

Die **Zustand-Zelle** in der Personenliste zeigt während des Speicherns den eingegebenen Wert mit Ladeanzeige und hält diesen Zustand bis zum Refetch. Fehler beim Speichern werden direkt an der betroffenen Zeile angezeigt statt als Toast. Der Zustandswert wird als Textknopf mit Stift-Symbol dargestellt, sodass die gesamte Zelle als Trefffläche dient.

Auf der Betroffenen-Karte tragen Personen-Marker eine **schwarze Außenkante** außerhalb des weißen Rands, um gegen jeden Kartenhintergrund Kontrast zu halten. Die Trefferzone der Marker wurde auf die volle Höhe der Dichtestufe vergrößert. Personen-Cluster zeigen ihre Zusammensetzung nach Sichtungskategorie mit farbigem Donut und dem Kürzel der dringlichsten Kategorie im Kern.

Der Kartenhinweis „Alle angetroffenen Personen stehen auf der Karte" steht dauerhaft über der Karte – ohne automatischen Kartensprung beim ersten Öffnen.

### Sprungpalette

Die Sprungpalette unterstützt neue Öffnungswege:
- **Strg+↵** bzw. **⌘+↵** (oder Strg/⌘+Klick) öffnen das Ziel der markierten Zeile in einem **neuen Tab**
- **→** am Ende des Suchfelds zeigt eine **Vorschau** direkt in der Palette (z. B. Personendetails), **Esc** oder **←** führen zurück zur Trefferliste

Nach der Rückkehr aus der Vorschau scrollt die markierte Zeile wieder in den sichtbaren Bereich. Die Fußzeile der Palette zeigt die verfügbaren Öffnungswege statisch an.

### Betrieb und Installation

Es wurde eine automatische Prüfung der **Migrationsnummern** eingeführt: Pull Requests dürfen nur neue Migrationen anhängen, nicht einschieben. Bei Konflikten bietet das Prüfskript eine automatische Umnummerierung an. Die Prüfung läuft als GitHub-Commit-Status und verhindert, dass zwei parallel entwickelte Branches dieselbe Migrationsnummer verwenden.

Die Kontrast- und Layoutstabilität der Betroffenen-Flächen wurde gemessen und verbessert: Bedienelemente wie „Zustand hinzufügen" und „Auf Lagekarte verorten" erfüllen die Kontrastanforderungen (Tag ≥ 7:1, Nacht ≥ 5:1), die Schnellerfassung bleibt auch bei schmalen Displays (390 px) layoutstabil.

## [1.0.0-alpha.38](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.37...v1.0.0-alpha.38) (2026-09-23)

### Ablösung und Schichtverwaltung

**Überarbeitete Darstellung neuer Schichten:** Schichten, die von anderen Stationen begonnen wurden, erscheinen nicht mehr sofort in der Übersicht, sondern werden zunächst in einem Sammelbanner zusammengefasst. Erst nach Bestätigung werden sie in die Ansicht übernommen. Dies verhindert ungewollte Unterbrechungen während der Arbeit. Eigene Schichten und Änderungen an bereits sichtbaren Schichten erscheinen weiterhin sofort.

**Verbesserte Lesbarkeit bei Tag und Nacht:** Die Kontrastverhältnisse der Schichtkarten wurden überprüft und erfüllen nun durchgängig die Anforderungen für gute Lesbarkeit sowohl im Tagmodus als auch im Nachtmodus. Dies betrifft alle Kartenzustände (planmäßig, ablösebedürftig, abgelöst) sowie die zugehörigen Dialoge.

## [1.0.0-alpha.37](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.36...v1.0.0-alpha.37) (2026-09-23)

### Wichtige Änderungen

Die Einsatznummer wird ab dieser Version automatisch vom System vergeben und kann nicht mehr manuell bearbeitet werden. Das Format lautet `<Präfix><Jahr>-<laufende Nummer>`, wobei das Präfix in den Organisationseinstellungen konfiguriert werden kann. Bestehende Einsätze mit dem bisherigen Format `JJJJ-NNN` werden bei der Aktualisierung übernommen. Die Jahresgrenze richtet sich nach der in den Organisationseinstellungen hinterlegten Zeitzone (Vorgabe: Europe/Berlin).

### Verwaltung

**Einsatznummer-Vergabe:** Die Einsatznummer wird jetzt automatisch beim Anlegen eines Einsatzes vergeben. Das Eingabefeld in den Einsatzdaten entfällt. In den Einstellungen kann unter „Einsatz-Defaults" ein individuelles Präfix für die Einsatznummer der Organisation festgelegt werden. Die laufende Nummer wird je Kalenderjahr und Organisation neu gezählt.

### Betrieb und Installation

**Datenbankmigrationen:** Ein Fehler in den Datenbank-Migrationsdateien wurde behoben, der beim Update von Version alpha.34 auf neuere Versionen zu Abbrüchen führen konnte. Die Migration für die automatische Einsatznummer-Vergabe läuft nun korrekt durch.

**CI-Pipeline:** Die Code-Coverage-Messung wurde in einen eigenen Workflow ausgelagert, um lange Wartezeiten bei aufeinanderfolgenden Releases auf dem Alpha-Kanal zu vermeiden. Neue Commits brechen nun veraltete Coverage-Läufe ab.

## [1.0.0-alpha.36](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.35...v1.0.0-alpha.36) (2026-09-23)

### Dokumentenablage

Neue Funktion zur strukturierten Ablage von Einsatzdokumenten:
- Dokumente können kategorisiert hochgeladen und direkt einem Einsatztagebuch-Eintrag, einem Kartenelement (Schadenstelle, Einheit, Betroffener, Gefahrengebiet) oder einem Auftrag zugeordnet werden
- Schnellaktion „Dokument ablegen" aus allen relevanten Modulen heraus verfügbar
- Filter nach Kategorie, Bezug und Suchbegriff in der Dokumentenliste
- Unterstützte Dateitypen: PDF, Office-Dokumente, Bilder (JPEG, PNG, HEIC, HEIF, TIFF) bis 25 MiB
- Dokumente erscheinen automatisch im Einsatztagebuch und lösen Live-Benachrichtigungen aus
- Entfernen von Dokumenten ist nachvollziehbar: Das Dokument wird gelöscht, der ETB-Eintrag mit Titel bleibt erhalten

### Lagekarte

Messwerkzeug für Entfernungen und Flächen:
- Neuer Lineal-Knopf in der Kartensteuerung zum Messen von Strecken und Flächen
- Live-Anzeige der Messwerte während des Zeichnens
- Messergebnisse werden nicht gespeichert, für schnelle Lagefeststellung vor Ort

Satellitenansicht als Kartengrundlage:
- Online-Katalog bietet nun Satellitenbilder (Esri) als zusätzliche Kartengrundlage
- Umschaltung zwischen klassischer Karte und Satellitenansicht über die Kartensteuerung

Verbesserungen:
- Einheiten auf der Karte zeigen jetzt einen direkten Link zum Einsatztagebuch für alle ETB-Einträge dieser Einheit
- Mehrere Zeichenwerkzeuge können nun gleichzeitig auf einer Karte verwendet werden

### Einsatztagebuch

- Neuer Filter nach Einheit: zeigt alle Einträge, die eine bestimmte Einheit betreffen (eigene Aufträge, Funkverkehr mit dieser Einheit)

### Release-Prozess

- Release-Notizen werden nun KI-gestützt erstellt, mit automatischem Rückfall auf konventionelle Generierung bei Fehlern
- Konsistente Release-Notizen zwischen Changelog und GitHub-Release

## [1.0.0-alpha.35](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.34...v1.0.0-alpha.35) (2026-09-23)

### Features

* **abloesung:** Hinweis in der AlarmZentrale und Marken im Überblick (LFH-635) ([fe07ffb](https://github.com/rubenvitt/lifeline-hub/commit/fe07ffbe0d3c31ac4dbf24bd8b3c88fc058f717e))
* **abloesung:** Routen, Live-Ereignis, Scheduler-Hinweis und Frontend-Unterbau (LFH-635) ([7e3ed37](https://github.com/rubenvitt/lifeline-hub/commit/7e3ed3712b42e5fa233aba654e16f1047d669ca5))
* **abloesung:** Schichten, Fristen und Vollzug im Backend-Repo (LFH-635) ([c9b6dbd](https://github.com/rubenvitt/lifeline-hub/commit/c9b6dbde7fd19fb88f61aca5cff8d71ef2a39083))
* **abloesung:** Seite mit Schichtliste, Vollzug, Rückgängig und Rhythmus-Vorgaben (LFH-635) ([650d30a](https://github.com/rubenvitt/lifeline-hub/commit/650d30a7c99c1ef8bb9d1841550cc8e98ef9e7bb))
* **etb:** Zählroute für die Trefferzahl eines ETB-Filters (LFH-619) ([58d7d8c](https://github.com/rubenvitt/lifeline-hub/commit/58d7d8c0b7fa67d3f47807cb3cf6b29ce20a0e2c))
* **palette:** Koordinatensprung auf die Lagekarte (LFH-619) ([e12ddfb](https://github.com/rubenvitt/lifeline-hub/commit/e12ddfb25cf35323003f1aa1085f11ad81e54403))
* **palette:** Lageberichte, Gefahrengebiete, Abschnitte und ETB-Sammeltreffer (LFH-619) ([e126430](https://github.com/rubenvitt/lifeline-hub/commit/e12643014b3c61f6b405a1b5947dd286bc5252e9))

### Bug Fixes

* **abloesung:** Abstand der Kartenaktionen folgt der Dichte, im Handschuh 16 px (LFH-635) ([11c6a94](https://github.com/rubenvitt/lifeline-hub/commit/11c6a94974db0cb76dfb8efff9e765d6673aa61d))
* **abloesung:** Modulzähler liest die Zeit bei neuer Liste frisch (LFH-635) ([708df92](https://github.com/rubenvitt/lifeline-hub/commit/708df92afb8015e4b9e17229606924aa9893b496))
* **migrations:** Doppelte 0113 auflösen, meldung_rueckmeldung → 0114 ([c98bea6](https://github.com/rubenvitt/lifeline-hub/commit/c98bea6cc7990f73d2c16c71ee195a01ae36954c)), closes [#108](https://github.com/rubenvitt/lifeline-hub/issues/108)
* **palette:** Review-Korrekturen am Koordinatensprung und Sammeltreffer (LFH-619) ([1c785d2](https://github.com/rubenvitt/lifeline-hub/commit/1c785d2912f32ce92ee2a65fbae73ad366875e61))

## [1.0.0-alpha.34](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.33...v1.0.0-alpha.34) (2026-09-22)

### Features

* **fuehrung,lagekarte:** letzte Rückmeldung im Überblick und in der Lagekarte (LFH-610) ([fbc22e9](https://github.com/rubenvitt/lifeline-hub/commit/fbc22e9cf23697c34cf2e22047fde45e06bfdb54))
* **kraefte:** Rückmeldung je Einheit im Meldebild (LFH-610) ([9125862](https://github.com/rubenvitt/lifeline-hub/commit/9125862cd92345271ef253346927d89d21f2253b))
* **meldung:** Rückmeldung je Einheit/Abschnitt mit Frist (LFH-610) ([310051f](https://github.com/rubenvitt/lifeline-hub/commit/310051f71907f5efd2f8b4bedb27d12257cbc968))

### Bug Fixes

* **meldung:** Review-Befunde zur Rückmeldung (LFH-610) ([35c880b](https://github.com/rubenvitt/lifeline-hub/commit/35c880b4138d3d2f1efe1887f21a13f9f1c52d56))

## [1.0.0-alpha.33](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.32...v1.0.0-alpha.33) (2026-09-22)

### Features

* **person:** Codegen und Frontend-Typen für die Lagedaten der Betroffenen ([37fc1c4](https://github.com/rubenvitt/lifeline-hub/commit/37fc1c4945b9b7ef0e85f253507f2ccd63f36c0d))
* **personen:** Zustand, Koordinate, Verbleib-Zählung, Kartenansicht und Dashboard-Angaben ([7923f5b](https://github.com/rubenvitt/lifeline-hub/commit/7923f5b17d0e603f9539d6cc0d8f6a4101b0c7bb))
* **person:** Migrationen und Schwärzung für die Lagedaten der Betroffenen ([379dcad](https://github.com/rubenvitt/lifeline-hub/commit/379dcad0bf13fbea6797fa3031cfe42242ee6ade))
* **person:** Zustand, Fundort-Koordinate, Verbleib-Struktur und „vermisst seit“ in der API ([33ab0ee](https://github.com/rubenvitt/lifeline-hub/commit/33ab0ee7f9d0d5153697b2e012c16209183eb722))

### Bug Fixes

* **migrations:** LFH-613-Migrationen auf 0106/0107 umnummerieren ([436921c](https://github.com/rubenvitt/lifeline-hub/commit/436921c0ee063624cd4063dd887d4cd3e1c7542f))
* **migrations:** LFH-613-Migrationen auf 0111/0112 umnummerieren ([46561d1](https://github.com/rubenvitt/lifeline-hub/commit/46561d1314829c456eee0366eb60804e65d4ef52))
* **personen:** Fundort-Angaben nur an angetroffenen Personen, e2e für die Karte ([c79b113](https://github.com/rubenvitt/lifeline-hub/commit/c79b11396623830880af26585af9d2ca5e378fc8))
* **personen:** Sichtung auf der Karte ohne Zoomschwelle lesbar, Kürzel-Hinweis #Koordinate ([9f5f6e1](https://github.com/rubenvitt/lifeline-hub/commit/9f5f6e1a4a12ab1487365b48e70dc3a9e6af004a)), closes [#Koordinate](https://github.com/rubenvitt/lifeline-hub/issues/Koordinate)

## [1.0.0-alpha.32](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.31...v1.0.0-alpha.32) (2026-09-22)

### Features

* **einheit:** Einheitenstatus mit „Seit“, abgeleitet aus den Fahrzeugen (LFH-609) ([978d1aa](https://github.com/rubenvitt/lifeline-hub/commit/978d1aa13467f235e17c19abf6ab022974b0172c))
* **einheit:** Funkrufname als Stammfeld der Einheit (LFH-614) ([5a8c027](https://github.com/rubenvitt/lifeline-hub/commit/5a8c02750568ae9d2e7bd9ae4077d33bc173f024))
* **einsatzabschnitt:** Lagezustand, Abschnittsauftrag, Fortschritt und Kürzel (LFH-608) ([717d30e](https://github.com/rubenvitt/lifeline-hub/commit/717d30e08b90c14f6b4dbe4728d1e2a477483ccb))
* **einsatz:** Funktion des Mitglieds ableiten und am ETB-Eintrag festschreiben (LFH-615) ([78076d4](https://github.com/rubenvitt/lifeline-hub/commit/78076d44c59bb7a2e6e9993b4064e7fa00901e90))
* **etb:** Folgeauftrag-Verweis am ETB-Eintrag (LFH-636) ([8432032](https://github.com/rubenvitt/lifeline-hub/commit/8432032e08c4ffb276df92d49abad53064b39388))
* **frontend:** Funktion im Kopf und am ETB-Verfasser aus dem Backend (LFH-615) ([0805ee5](https://github.com/rubenvitt/lifeline-hub/commit/0805ee5118df355f61232522bcfb99f635e1f772))
* **kraefte:** Einheitenstatus in Meldebild, Lagekarte und Überblick (LFH-609) ([19eb5a1](https://github.com/rubenvitt/lifeline-hub/commit/19eb5a1072b6f02552eef935b088afe92c14ad69))
* **pegel:** Backend für die Pegel-Kennzahl mit Trend (LFH-606) ([2e6b65b](https://github.com/rubenvitt/lifeline-hub/commit/2e6b65bf1820f053d36e4282a857fa54656677c2))
* **pegel:** Einstellungssektion „Pegel“ (LFH-606) ([ba755a0](https://github.com/rubenvitt/lifeline-hub/commit/ba755a06f5f4797b58d77b1269650321312f8e49))
* **pegel:** erwarteter Höchststand am maßgeblichen Pegel (LFH-628) ([7a7cc92](https://github.com/rubenvitt/lifeline-hub/commit/7a7cc92909b4edae15cfa80144411f03df6adc9c))
* **pegel:** Pegel-Kennzahl auf Platz 1 des Lage-Dashboards (LFH-606) ([7e7403e](https://github.com/rubenvitt/lifeline-hub/commit/7e7403e2f32106019880f78a7ed9f1b90076d758))
* **pegel:** Pegel-Notiz an der Warnstufe im Überblick (LFH-606) ([0e4ab8c](https://github.com/rubenvitt/lifeline-hub/commit/0e4ab8cb1c1ff528049bac5407304c233ea5fdd2))
* **pegel:** Schnellweg „Als maßgeblichen Pegel festlegen“ im Fachebenen-Inspector (LFH-606) ([d468847](https://github.com/rubenvitt/lifeline-hub/commit/d46884770fd26b86d105a343a7013040938dbab9))
* **ueberblick:** Lagekante, Kürzel, fester Auftrag und Fortschritt je Abschnitt (LFH-608) ([cfa0ee4](https://github.com/rubenvitt/lifeline-hub/commit/cfa0ee43854765bd14ab7c7ab1672fd29835abca))

### Bug Fixes

* **einheit:** Migration auf 0105 umnummeriert — 0104 trägt LFH-606 (LFH-609) ([3358cbf](https://github.com/rubenvitt/lifeline-hub/commit/3358cbfb82864a37faa8dd8998ef809b9b73133b))
* **einheit:** Review-Befunde zum Einheitenstatus (LFH-609) ([b60ba5e](https://github.com/rubenvitt/lifeline-hub/commit/b60ba5e769a472115268bf315617481c54046a0f))
* **einsatzabschnitt:** Lagewechsel und ETB-Eintrag atomar, UA-Etikett mit Rollenrand (LFH-608) ([955a318](https://github.com/rubenvitt/lifeline-hub/commit/955a318594540f761f09064eaaa8c65eee48a09d))
* **etb:** Migration auf 0105 umnummeriert (LFH-636) ([ca847c2](https://github.com/rubenvitt/lifeline-hub/commit/ca847c2ad2c9f59838e91a7d66cf075b4a502a6c))
* **etb:** Review-Nachzüge LFH-636 – Migration 0106, Sortier-Test gegen Anlagereihenfolge ([43b0e19](https://github.com/rubenvitt/lifeline-hub/commit/43b0e192e7ed23e32b100e225e841ff1eb16ac3a))
* **etb:** Verfasserzeile mit Funktion umbrechen statt die Zeitachse zu verbreitern (LFH-615) ([bd04737](https://github.com/rubenvitt/lifeline-hub/commit/bd047374b0366845e9c1561308b0d98a94cffc5d))
* **pegel:** abgelaufener Messstand kommt sofort, Erneuerung im Hintergrund (LFH-606) ([5c2d3fc](https://github.com/rubenvitt/lifeline-hub/commit/5c2d3fc52b8ad39057d53e96e5d6f914297fb6e1))
* **pegel:** Auswahl ohne wählbare Station sagt warum (LFH-606) ([5a7e11c](https://github.com/rubenvitt/lifeline-hub/commit/5a7e11c4f0b1897556f3b11762489678ad7a4ff4))
* **pegel:** kalter Abruf gebremst, Schreibrouten warten nie, volle Liste 422 (LFH-606) ([a84d473](https://github.com/rubenvitt/lifeline-hub/commit/a84d4738a2a198329a7aadc613dc24b17ec3bb26))
* **pegel:** Migration auf 0104 umnummeriert (LFH-606) ([f56a98b](https://github.com/rubenvitt/lifeline-hub/commit/f56a98bf297bdedb12e3dd7109a50c46ad42c016))
* **pegel:** Migration auf 0104, Nummer 0103 ist mit etb_lesemarke doppelt belegt (LFH-606) ([ead6e35](https://github.com/rubenvitt/lifeline-hub/commit/ead6e356f956d6b5d3691ab8386320c72766d95d))
* **pegel:** Prognose-Migration auf 0106, alpha belegt 0105 (LFH-628) ([007554d](https://github.com/rubenvitt/lifeline-hub/commit/007554d636f83c8a843cbb9272bf2815c3a89ac5))
* **pegel:** Review-Befunde im Frontend (LFH-606) ([6fbc90a](https://github.com/rubenvitt/lifeline-hub/commit/6fbc90a6957f7c62131249c2c4b649914b5d5ab6))
* **pegel:** Überblick-Marke nennt die Station, Gewässer als Zusatz (LFH-628) ([ace543f](https://github.com/rubenvitt/lifeline-hub/commit/ace543ff23aeba4b6c81c23e45e5f9c8891f3a81))
* **security:** CodeQL-Alerts [#1](https://github.com/rubenvitt/lifeline-hub/issues/1)-[#25](https://github.com/rubenvitt/lifeline-hub/issues/25) sichten, drei beheben, Rest begründen ([67277e8](https://github.com/rubenvitt/lifeline-hub/commit/67277e8e84e80a369d601590721ce8b71a68f75d)), closes [#11](https://github.com/rubenvitt/lifeline-hub/issues/11) [12-#23](https://github.com/rubenvitt/12-/issues/23) [#9](https://github.com/rubenvitt/lifeline-hub/issues/9) [4-#8](https://github.com/rubenvitt/4-/issues/8) [#10](https://github.com/rubenvitt/lifeline-hub/issues/10) [#3](https://github.com/rubenvitt/lifeline-hub/issues/3)
* **security:** Kapazitätsangabe streichen statt Menge nur zu klemmen (CodeQL) ([a177211](https://github.com/rubenvitt/lifeline-hub/commit/a17721136f6257630fe7cecd2ee514b16c990e0d)), closes [#11](https://github.com/rubenvitt/lifeline-hub/issues/11) [#11](https://github.com/rubenvitt/lifeline-hub/issues/11)
* **theme:** Hellmodus des Neuentwurfs sichtgeprüft und nachgeschärft (LFH-618) ([232a41f](https://github.com/rubenvitt/lifeline-hub/commit/232a41f5d5b3978e9764ce007d6753dcbefc3d48)), closes [604200/#8f1c12](https://github.com/604200/lifeline-hub/issues/8f1c12)
* **theme:** Review-Befunde zum Hellmodus (LFH-618) ([f91e264](https://github.com/rubenvitt/lifeline-hub/commit/f91e264d8913cd66fd1fc6f896da8c5fe5d1292f))

## [1.0.0-alpha.31](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.30...v1.0.0-alpha.31) (2026-09-22)

### Features

* **etb:** Banner „neu seit Ihrer letzten Sichtung“ über der Zeitachse (LFH-611) ([4eb2e2d](https://github.com/rubenvitt/lifeline-hub/commit/4eb2e2d198914f5a4f9afcd4ab54121a92c00ba1))
* **etb:** Lesemarke je Benutzer und Einsatz (LFH-611) ([d2981f0](https://github.com/rubenvitt/lifeline-hub/commit/d2981f0062eaaf5a392795354449b1897a0a6c41))

### Bug Fixes

* **etb:** Review-Befunde zur Lesemarke (LFH-611) ([724e0c6](https://github.com/rubenvitt/lifeline-hub/commit/724e0c68b77b67a2c1fafd48d83fccca1df26baf))

## [1.0.0-alpha.30](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.29...v1.0.0-alpha.30) (2026-09-22)

### Features

* **lagekarte:** Namensplaketten an den Markern, Mono-Glyphen offline (LFH-622) ([8a87b0c](https://github.com/rubenvitt/lifeline-hub/commit/8a87b0c3892ee6dcd2770a33261ca12fbecdf8a2))

## [1.0.0-alpha.29](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.28...v1.0.0-alpha.29) (2026-09-22)

### Features

* **navigation:** Sprungmarken Entscheidungen, Patienten, Vermisste im Modulpanel (LFH-620) ([4e28481](https://github.com/rubenvitt/lifeline-hub/commit/4e284812c7ed0b977ea429d6dc5699c4c19190a5))

### Bug Fixes

* **navigation:** Sprungmarke mit Ikone statt Zeichen, ES2020-kompatibler Test (LFH-620) ([8066f8d](https://github.com/rubenvitt/lifeline-hub/commit/8066f8dd0d71d95927b7f7b4ccef05be70a4b5d9))

## [1.0.0-alpha.28](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.27...v1.0.0-alpha.28) (2026-09-22)

### Features

* **markdown:** Überschriftenebene nennt der Einbauort (LFH-621) ([a37962c](https://github.com/rubenvitt/lifeline-hub/commit/a37962c97946745b4e096e3ad31ca6231552d105))

### Bug Fixes

* **chat:** aria-current an der Kanal-Schaltfläche statt am inneren Element (LFH-621) ([0c238e9](https://github.com/rubenvitt/lifeline-hub/commit/0c238e9ddff0c1354f9df321cd148187d1fb4596))

## [1.0.0-alpha.27](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.26...v1.0.0-alpha.27) (2026-09-22)

### Bug Fixes

* **etb:** Bausteinformular nur bei offenem Dialog zurücksetzen (LFH-624) ([1d952fa](https://github.com/rubenvitt/lifeline-hub/commit/1d952face9188def7e7c41cc1c1e0652cec71c7c))
* **live:** Live-Feed schickt beim Aufbau sofort ein erstes Byte (LFH-624) ([e120430](https://github.com/rubenvitt/lifeline-hub/commit/e1204306e8c050795e9328bc65f2b665bde03c9d))

## [1.0.0-alpha.26](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.25...v1.0.0-alpha.26) (2026-09-22)

### Features

* **shell:** Neuentwurf-Rahmen und Instrument-Bausteine ([82e9440](https://github.com/rubenvitt/lifeline-hub/commit/82e9440faa8f3f7fd77af5fba1e1d8d6a22935b9))
* **theme:** Neuentwurf-Fundament – Nachtbetrieb als Vorgabe, neue Palette und Rollen ([aed31b4](https://github.com/rubenvitt/lifeline-hub/commit/aed31b40bc56ac549763e358573bf44f22557cb8)), closes [#4d94d6](https://github.com/rubenvitt/lifeline-hub/issues/4d94d6)
* **ui:** Neuentwurf konsolidiert – volle Breite, Bausteine, Restflächen, Karte/Meldebild/Dashboard ([060a1b3](https://github.com/rubenvitt/lifeline-hub/commit/060a1b3921cfd26dede44d3f301da1368e43d2a5))
* **ui:** Neuentwurf-Screens – Überblick, Lage-Dashboard, ETB-Zeitachse, Lagekarte, Meldebild, Betroffene, Restseiten ([69ff732](https://github.com/rubenvitt/lifeline-hub/commit/69ff7321667615612585c972a4d257f634f93bb3))

### Bug Fixes

* **theme:** Selektor im Rollen-Guard vollständig escapen (CodeQL) ([c79b2d7](https://github.com/rubenvitt/lifeline-hub/commit/c79b2d71828140df0a958a223d45201ece9dc3b2))
* **ui:** e2e-Befunde des Neuentwurfs – Deeplink-Anker, Fokusabstand zur Fußzeile, Verwaltung mobil, Chat-Lesebreite, Kopfleiste einzeilig ab 1024 px ([dd702d5](https://github.com/rubenvitt/lifeline-hub/commit/dd702d50989f643dac8b1b68cbd913f4fc2b05ec))
* **ui:** Review-Befunde – ETB-Einfrieren per Wassermarke, Überblick-Schreibrecht, Kartenstart wartet auf Ansichten, Dashboard-Wassermarke je Einsatz ([fbbd8b2](https://github.com/rubenvitt/lifeline-hub/commit/fbbd8b27ccd1fa784afe5103f054b4393779a075))

## [1.0.0-alpha.25](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.24...v1.0.0-alpha.25) (2026-09-22)

### Features

* **lagekarte:** Energieanlagen in der Ebenenauswahl, Ausschnitt für jede bbox-Ebene (LFH-81) ([60a995f](https://github.com/rubenvitt/lifeline-hub/commit/60a995f50c3eda0e5424f5be24907ebd823b62a2))
* **lagekarte:** Fachebene Energieanlagen im Backend (LFH-81) ([f53687c](https://github.com/rubenvitt/lifeline-hub/commit/f53687cea13fd0c94ee9ca317a7fef8e5fc32c89))

### Bug Fixes

* **auth:** OIDC-Login am Service Worker vorbei, Fehlschlag sichtbar machen ([e6b41e4](https://github.com/rubenvitt/lifeline-hub/commit/e6b41e4329677cb5facd9804a49484199192c720))
* **ci:** Vitest-5-Blobpfad frontend/.vitest/blob/ statt .vitest-reports/ ([8e17508](https://github.com/rubenvitt/lifeline-hub/commit/8e1750862a8134aa2532b5b06fb06b7ca031010a))
* **deps:** jsdom bei 30.0.1 halten, 30.1.0 bricht Datei-Uploads in Tests ([d45a399](https://github.com/rubenvitt/lifeline-hub/commit/d45a3993fcb2d9244af2dfc311ed3e7676368009)), closes [value/#checkedness](https://github.com/value/lifeline-hub/issues/checkedness)
* **lagekarte:** Energie-Abruf hält die Kartenanfrage nicht auf, keine Doppelpunkte am Rand (LFH-81) ([ec7d2db](https://github.com/rubenvitt/lifeline-hub/commit/ec7d2dbcf20ed02b1e2ac0f78fdfcf740f8e9416))
* **lagekarte:** Energie-Ebene bleibt auf breiten Schirmen nicht leer (LFH-81) ([7a59cb6](https://github.com/rubenvitt/lifeline-hub/commit/7a59cb69cd07cfa4d9538d0e78c055c4af440981))
* **lagekarte:** Energie-Ebene fragt eine unvollständige Antwort bald neu ab (LFH-81) ([8420148](https://github.com/rubenvitt/lifeline-hub/commit/842014825756b1046a017a481a6b64c6cccc94f4))
* **lagekarte:** Energie-Sammlung aktualisiert sich, Quellennennung folgt den gezeichneten Punkten (LFH-81) ([438dd68](https://github.com/rubenvitt/lifeline-hub/commit/438dd6878b16bfc75c457dc59c0fcad850aca19b))

## [1.0.0-alpha.24](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.23...v1.0.0-alpha.24) (2026-09-21)

### Features

* **karte:** Fachebene Luftqualität (UBA) im Backend (LFH-79) ([cbe4ad0](https://github.com/rubenvitt/lifeline-hub/commit/cbe4ad083790f705747e8546bf9a10489d4f8bdd))
* **lagekarte:** Fachebene Luftqualität (UBA) im Frontend (LFH-79) ([1d80698](https://github.com/rubenvitt/lifeline-hub/commit/1d80698c523d885d5b5e12d4a94a1987bb19e0a5))

### Bug Fixes

* **karte:** Formbruch der UBA-Antwort und Koordinaten-Wertebereich (LFH-79) ([be5156a](https://github.com/rubenvitt/lifeline-hub/commit/be5156af602b2076d16c89feb570aa287dab9240))
* **lagekarte:** Review-Befunde zur Fachebene Luftqualität (LFH-79) ([4be59d6](https://github.com/rubenvitt/lifeline-hub/commit/4be59d6be4351be2a9f9545444ee4831c6963c57))

## [1.0.0-alpha.23](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.22...v1.0.0-alpha.23) (2026-09-21)

### Features

* **karte:** ODL-Stufe relativ zum Standort-Grundpegel je Sonde (LFH-598) ([f1e575e](https://github.com/rubenvitt/lifeline-hub/commit/f1e575e79a623aca584f9ebc353b0f3b6c8e6797))

### Bug Fixes

* **karte:** Review-Nachzüge zum ODL-Grundpegel (LFH-598) ([c310f30](https://github.com/rubenvitt/lifeline-hub/commit/c310f30f233e966e0188d1706610474df7a9176a))

## [1.0.0-alpha.22](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.21...v1.0.0-alpha.22) (2026-09-21)

### Features

* **deployment:** Alpha-Releases automatisch ausrollen, karten-service als Abbild (LFH-602) ([c4801df](https://github.com/rubenvitt/lifeline-hub/commit/c4801dfc15d0d9f661450255168e8dd3f0be3c5b))
* **karte:** KRITIS aus dem Deutschland-OSM-Extrakt statt Overpass (LFH-83) ([1ccd57a](https://github.com/rubenvitt/lifeline-hub/commit/1ccd57a6d12081a9c75028ed34a4ceeccd213e8c))
* **karte:** KRITIS-Extrakt periodisch importieren, Default-an (LFH-83) ([e5ebb9b](https://github.com/rubenvitt/lifeline-hub/commit/e5ebb9b1602d4a4e81b25f415973fc8a77d82523))
* **lagekarte:** KRITIS in jeder Zoomstufe, gebündelt statt gesammelt (LFH-83) ([839c96b](https://github.com/rubenvitt/lifeline-hub/commit/839c96bb35e389c7eabbeb07a2555769461b565e))

### Bug Fixes

* **container:** Abbild auf distroless cc-debian13, damit die Binary überhaupt startet (LFH-602) ([bd41226](https://github.com/rubenvitt/lifeline-hub/commit/bd41226827b7a1dd8a03ab1c089eef75aaede5ed))
* **karte:** Review-Befunde zu LFH-83 — Weltkopie und Fehlerabstand ([5422769](https://github.com/rubenvitt/lifeline-hub/commit/5422769dac973b582e68a424af7cc7a4f6fdb109))
* **lagekarte:** Statusmarke der Fachebene bricht nicht mehr im Wort um (LFH-83) ([c6781b0](https://github.com/rubenvitt/lifeline-hub/commit/c6781b0d6909d3035d7198370cd27089d14b0f6d))

### Performance Improvements

* **karte:** KRITIS-Import auf 4 Threads begrenzt, Quellendoku mit Messung (LFH-83) ([888d300](https://github.com/rubenvitt/lifeline-hub/commit/888d300aca8df92bb31a7136ab23aad132ddc44a))

## [1.0.0-alpha.21](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.20...v1.0.0-alpha.21) (2026-09-21)

### Bug Fixes

* **lagekarte:** Fachebenen-Kennzahlen ans angeklickte Feature koppeln (LFH-282) ([cd664f2](https://github.com/rubenvitt/lifeline-hub/commit/cd664f22a13318d551a6135905157a7f46f74bcf))
* **lagekarte:** Fachebenen-Klick über die Properties statt über den Index zuordnen (LFH-282) ([aed6231](https://github.com/rubenvitt/lifeline-hub/commit/aed62313072c355de4d325785f5e82669e6f458e)), closes [#78](https://github.com/rubenvitt/lifeline-hub/issues/78)

## [1.0.0-alpha.20](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.19...v1.0.0-alpha.20) (2026-09-21)

### Features

* **lagekarte:** Backend-Adapter für die ODL-Fachebene des BfS (LFH-78) ([c846a41](https://github.com/rubenvitt/lifeline-hub/commit/c846a41acb2cfba3d301a4f4c9203adcf4cbe2a0))
* **lagekarte:** Inspector der ODL-Sonde mit Messwert und Einteilungshinweis (LFH-78) ([adc8d9f](https://github.com/rubenvitt/lifeline-hub/commit/adc8d9feb65c0565592e94439e0c28cdad41ba9e))
* **lagekarte:** ODL-Fachebene im Frontend — Panel, Stufenfarbe, Persistenz (LFH-78) ([b254607](https://github.com/rubenvitt/lifeline-hub/commit/b25460706bf0b2550c4d1f398fc93b531572b455))

### Bug Fixes

* **lagekarte:** Review-Korrekturen an der ODL-Fachebene (LFH-78) ([a833f6f](https://github.com/rubenvitt/lifeline-hub/commit/a833f6f4fd7852481c517449c42d0979f4c4475b))

## [1.0.0-alpha.19](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.18...v1.0.0-alpha.19) (2026-09-21)

### Features

* **lagekarte:** Fachebene Autobahn-Lage (Webcams, Baustellen, Sperrungen) ([76f90ac](https://github.com/rubenvitt/lifeline-hub/commit/76f90ac0ccf53ccb8671de7e54b5c7c4a136a52b))

### Bug Fixes

* **lagekarte:** Abkühlung nach gescheitertem Autobahn-Fächer (LFH-80) ([8e18299](https://github.com/rubenvitt/lifeline-hub/commit/8e1829993002b06acf31acb96c3679ea8c8aac4c))
* **lagekarte:** Autobahn-Aufwärmtakt zählt auch den Fehlerfall (LFH-80) ([0354057](https://github.com/rubenvitt/lifeline-hub/commit/03540574b131e16e50faaafc66dbb0c2795969fb))
* **lagekarte:** Autobahn-Fächer hängt an keinem Request mehr (LFH-80) ([2b8f5f9](https://github.com/rubenvitt/lifeline-hub/commit/2b8f5f975b65c9f8daa793adae0a5ff92e11a827))
* **lagekarte:** ein misslungener Cache-Schreibvorgang gilt als Fehlschlag (LFH-80) ([8655bc6](https://github.com/rubenvitt/lifeline-hub/commit/8655bc6b9e481fce705cd8a5e45443a45b872b27))
* **lagekarte:** Review-Korrekturen an der Autobahn-Fachebene (LFH-80) ([ae1d5db](https://github.com/rubenvitt/lifeline-hub/commit/ae1d5db3a74048708bcbb11b666dff8f80976461))
* **lagekarte:** Webcam-Standbild setzt seinen Fehlerzustand strukturell zurück (LFH-80) ([c4a5384](https://github.com/rubenvitt/lifeline-hub/commit/c4a5384b48d387db4267380698b3ee2bdda25b7c))
* **lagekarte:** zwei weitere Review-Befunde an der Autobahn-Fachebene (LFH-80) ([d7ada34](https://github.com/rubenvitt/lifeline-hub/commit/d7ada3446bc948e341032dc37be4e3100e56b7f1))

## [1.0.0-alpha.18](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.17...v1.0.0-alpha.18) (2026-09-20)

### Features

* **lagekarte:** Fachebene Hochwasser-Meldeklassen (LHP) (LFH-77) ([c2c7942](https://github.com/rubenvitt/lifeline-hub/commit/c2c7942c8c5048891c2fcac6404c9493bb9aeb91))

### Bug Fixes

* **lagekarte:** Review-Korrekturen an der Hochwasser-Fachebene (LFH-77) ([1de1f35](https://github.com/rubenvitt/lifeline-hub/commit/1de1f3536b05e25e11832d869eb7fc703626543f))

## [1.0.0-alpha.17](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.16...v1.0.0-alpha.17) (2026-09-13)

### Features

* **stab:** API-Client, Typen und stabPfad (LFH-542) ([5cb917d](https://github.com/rubenvitt/lifeline-hub/commit/5cb917d1472685639d3b77f1e652ef65f73330f6))
* **stab:** Countdown und Abschluss-Logik der Lagebesprechung (LFH-543) ([f5e0941](https://github.com/rubenvitt/lifeline-hub/commit/f5e09418db680e5e2e313ecfc4814a70a3979e0c))
* **stab:** Lagebesprechung auf der Stab-Seite, Kopfaktion und ?neu=1 (LFH-543) ([b06bf29](https://github.com/rubenvitt/lifeline-hub/commit/b06bf2937bb37ca8258e1002f0dc2d234b0ca28e))
* **stab:** Lagebesprechungs-API und Query-Sub-Key (LFH-543) ([90db4b8](https://github.com/rubenvitt/lifeline-hub/commit/90db4b8dea8c1a95b35a85b8ef9ee544ee60dcc3))
* **stab:** Maske „Besetzung ändern“ mit Ad-hoc-Anlage (LFH-542) ([7842097](https://github.com/rubenvitt/lifeline-hub/commit/78420975da57175e94e82c9da1f63777cbe4e71d))
* **stab:** Maske Lagebesprechung abschließen mit Toast-Deeplink (LFH-543) ([40e673e](https://github.com/rubenvitt/lifeline-hub/commit/40e673e1520de302de293a610b254958de0fe360))
* **stab:** Sachgebiete und Besetzungslogik mit Wertgleichheits-Riegel (LFH-542) ([ca547b5](https://github.com/rubenvitt/lifeline-hub/commit/ca547b5df2ff4cb26e7d3e41bc923c77f6d41e37))
* **stab:** Schnellaktion Lagebesprechung abschließen in der Kommandopalette (LFH-543) ([5e6d9c7](https://github.com/rubenvitt/lifeline-hub/commit/5e6d9c762784e6dfad93ce9f9b028e9cfc842e27))
* **stab:** Stab-Seite mit Besetzung S1–S6, Modul freigeschaltet (LFH-542) ([763aa9a](https://github.com/rubenvitt/lifeline-hub/commit/763aa9a8fe11addae00758e4c618c84c4964730f))
* **stab:** Stand und Historie der Lagebesprechung (LFH-543) ([8fa5ce3](https://github.com/rubenvitt/lifeline-hub/commit/8fa5ce34dad13a54f3ca893967b32152882298b1))
* **stab:** Werkzeug-Filter und Trefffläche der Zeilenziele (LFH-542) ([4059328](https://github.com/rubenvitt/lifeline-hub/commit/4059328c1efd3097bb8c7ad7c54906e6e7047292))

### Bug Fixes

* **stab:** „Besetzung ändern“ erst mit geladenen Daten (LFH-542) ([77bed81](https://github.com/rubenvitt/lifeline-hub/commit/77bed811c3f1d19cbfbf38751cfc60af33772497))
* **stab:** Abschluss aendert nur den Termin, den die Maske gesehen hat (LFH-543) ([9a5cbf0](https://github.com/rubenvitt/lifeline-hub/commit/9a5cbf0fae7a773c7fb9a4583fc07971b817ccab))
* **stab:** Countdown unter einer Minute lesbar (LFH-543) ([beef654](https://github.com/rubenvitt/lifeline-hub/commit/beef654eef30a38e79dd4fb139b7d74aea42011a))
* **stab:** gleichnamige Personen über die Funktion unterscheidbar (LFH-542) ([c8c5666](https://github.com/rubenvitt/lifeline-hub/commit/c8c5666670cd0fc0149e5bb46ed24fb7ac777f60))
* **stab:** Historie unterscheidet leer und gescheitert über die Länge (LFH-543) ([d7188b2](https://github.com/rubenvitt/lifeline-hub/commit/d7188b2cc753052944f79a1c7ebe83fdfdc53283))
* **stab:** Historie zeigt drei Eintraege, der Rest im Inline-Expander (LFH-543) ([c2a9470](https://github.com/rubenvitt/lifeline-hub/commit/c2a9470eee3f93b1c50e94d389c6c2851bbee7f0))
* **stab:** Maske steht nach Rechteverlust nicht wieder auf, Sperrgruende getestet (LFH-543) ([6b1b09e](https://github.com/rubenvitt/lifeline-hub/commit/6b1b09e09ef9b55d87dc1f5365ef94c298b07989))
* **stab:** Maske vergleicht gegen den Stand beim Öffnen (LFH-542) ([3d05e47](https://github.com/rubenvitt/lifeline-hub/commit/3d05e472709601ca92fb1778dfa724457e6e0ca0))
* **stab:** Request-Body nach API-Konvention benennen (LFH-542) ([4cabfa4](https://github.com/rubenvitt/lifeline-hub/commit/4cabfa455178ea375ef96aca43e1e4698c34ea6e))
* **stab:** Schnellwahl rechnet vom spaeteren von Zeitpunkt und jetzt (LFH-543) ([c3d3ec3](https://github.com/rubenvitt/lifeline-hub/commit/c3d3ec3074e6ecd35772f08cda6ad64ed9741921))
* **stab:** stabPfad-Kommentar behauptet kein Verhalten vor ST5 (LFH-542) ([9b553c6](https://github.com/rubenvitt/lifeline-hub/commit/9b553c694ec7a115a572b0bd558eae14c1d32d2f))
* **stab:** Typen der Besetzung an die Laufzeit angleichen (LFH-542) ([b0c7b34](https://github.com/rubenvitt/lifeline-hub/commit/b0c7b34fe8400f6c34c60707c5e0a85d2aff8f1b))

## [1.0.0-alpha.16](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.15...v1.0.0-alpha.16) (2026-09-13)

### Bug Fixes

* **auth:** totp-rs 6 API-Migration ([653766c](https://github.com/rubenvitt/lifeline-hub/commit/653766cf2e08c9e93cd464c9918bb702a22b6a84))
* **navigation:** „Zuletzt"-Gruppe aus dem Modul-Panel entfernt ([ee05197](https://github.com/rubenvitt/lifeline-hub/commit/ee051979251d240fda72ac561054cfc3ce9af92a))

## [1.0.0-alpha.15](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.14...v1.0.0-alpha.15) (2026-09-13)

### Features

* **theme:** Statusfarb-Vertrag abdichten (LFH-358) ([7c0f62b](https://github.com/rubenvitt/lifeline-hub/commit/7c0f62ba32e371f20a25015e66e381a2b009d8ef))

### Bug Fixes

* **theme:** den Zeichenketten-Filter auch am Tag-Guard (LFH-358) ([b194669](https://github.com/rubenvitt/lifeline-hub/commit/b1946694e53969d107a7338c9c98aab581fe6c44))
* **theme:** der Alias muss die Wurzel der Kette sein (LFH-358) ([e49d790](https://github.com/rubenvitt/lifeline-hub/commit/e49d79016cf1ba1576be8731bd1ac538e629027f))
* **theme:** der Namensvergleich nimmt Bezeichner, keine Muster (LFH-358) ([c30b5e6](https://github.com/rubenvitt/lifeline-hub/commit/c30b5e62d54507f9abfec0006821cab535c2b684))
* **theme:** der Namensvergleich sieht keine Zeichenketten (LFH-358) ([f40dae2](https://github.com/rubenvitt/lifeline-hub/commit/f40dae2488be7e5d42fd04a3ed48847080be4345))
* **theme:** der Wire-Scan steigt in eine Template-Substitution hinab (LFH-358) ([b07f2c6](https://github.com/rubenvitt/lifeline-hub/commit/b07f2c62ef830f1c856db6a853e32b1c27bd9911))
* **theme:** der Wire-Wert-Scan kennt jetzt Maskierung (LFH-358) ([c4fe51d](https://github.com/rubenvitt/lifeline-hub/commit/c4fe51d3ab5f69cf00938b49b0a54be2b1e8bfcd))
* **theme:** die Karten-Marke braucht eine Wortgrenze (LFH-358) ([d564cbb](https://github.com/rubenvitt/lifeline-hub/commit/d564cbb890ca9807b8f555e1b360fd73aa2aa226))
* **theme:** die Methoden-Kurzform ist auch ein Schluessel (LFH-358) ([1c5d2e0](https://github.com/rubenvitt/lifeline-hub/commit/1c5d2e0d6a8f0719aa3267c210c99a186d5bf296))
* **theme:** ein Apostroph im JSX-Text ist kein Zeichenketten-Anfang (LFH-358) ([5370b3b](https://github.com/rubenvitt/lifeline-hub/commit/5370b3bf2883d719fb46bf571ce7f52efde71890))
* **theme:** ein Namensraum wird über seinen Alias gelesen (LFH-358) ([a39a320](https://github.com/rubenvitt/lifeline-hub/commit/a39a320fba9f01334439eb2321f4aaf7a58a0816))
* **theme:** ein Objekt-Schluessel liest keine Bindung (LFH-358) ([dee8aed](https://github.com/rubenvitt/lifeline-hub/commit/dee8aed5fc70122174fe7a704494216e413988c9))
* **theme:** eine Klammer ist Gruppierung, kein Typ (LFH-358) ([dbedfb9](https://github.com/rubenvitt/lifeline-hub/commit/dbedfb93a8a02981c63729deec0ae3a892a4ed74))
* **theme:** eine Zeichenkette ist keine Deklaration (LFH-358) ([878115d](https://github.com/rubenvitt/lifeline-hub/commit/878115d636facf53e6d8ba2e5c198ccbf44f267b))
* **theme:** Funktionstyp und Hülle-plus-Durchschnitt im Typparser (LFH-358) ([4e3071b](https://github.com/rubenvitt/lifeline-hub/commit/4e3071bd2168ee6c2e5385905077250ad04f92a1))
* **theme:** Geschwister-Import und durchsichtige Hüllen im Vertrags-Guard (LFH-358) ([2aaa262](https://github.com/rubenvitt/lifeline-hub/commit/2aaa2626b01bafa0e38d35683107990d124af54d))
* **theme:** Hüllen-Abschälung eingrenzen, Durchschnitt erkennen (LFH-358) ([4ec37a1](https://github.com/rubenvitt/lifeline-hub/commit/4ec37a12988d29b56fccdd4fac53018fc0b9a194))
* **theme:** kanonische Anweisung nachziehen, Guards gegen drei Umgehungen härten (LFH-358) ([72d9393](https://github.com/rubenvitt/lifeline-hub/commit/72d939373d24ef2354ccc98b02eec4946d6307b0))
* **theme:** Kartenguard schneidet die Vertragsdatei, nicht das Verzeichnis (LFH-358) ([572f8d4](https://github.com/rubenvitt/lifeline-hub/commit/572f8d4c4499e13e06de65cc0187064cf23ed578))
* **theme:** Tag-Guard folgt auch einer Umbenennung des Tags selbst (LFH-358) ([5a3162e](https://github.com/rubenvitt/lifeline-hub/commit/5a3162ebe68ff1a3fbbdfac1ddaa76bdb4773bb5))
* **theme:** Tag-Guard löst umbenannte Vertragsimporte auf (LFH-358) ([e14b660](https://github.com/rubenvitt/lifeline-hub/commit/e14b66059b660f7b711210fe53d2d94cd30794a1))
* **theme:** Vertrags-Guards zerlegen Typargumente und Attributebene (LFH-358) ([9cecaa8](https://github.com/rubenvitt/lifeline-hub/commit/9cecaa8404f61f69de8ac7c1d2cf1246627b2003))
* **theme:** Vertragsnamen nur zählen, wo sie importiert sind (LFH-358) ([dde4944](https://github.com/rubenvitt/lifeline-hub/commit/dde4944f1289d571035892ba56af57fbf6236635))

## [1.0.0-alpha.14](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.13...v1.0.0-alpha.14) (2026-09-13)

### Bug Fixes

* **lfh-356:** Kachel-Parsen wirklich prüfen, Netz-Rennen schließen ([8607794](https://github.com/rubenvitt/lifeline-hub/commit/8607794cb2d624220cdc7c0ccb1b424e1372c740))

## [1.0.0-alpha.13](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.12...v1.0.0-alpha.13) (2026-09-13)

### Bug Fixes

* **lagekarte:** Anlegen einer Gefahrengebiet-Zone invalidiert auch die Gruppen ([83015c3](https://github.com/rubenvitt/lifeline-hub/commit/83015c3b25856b43014de1f593a0ff8415faa95d))
* **lagekarte:** fehlender Gebiets-Nachschlag heisst „unbekannt", nicht „keine" ([59d788b](https://github.com/rubenvitt/lifeline-hub/commit/59d788bb3a952df17f995724fa4a9467ac8a1be3))
* **lagekarte:** Warnstufe als Text an der Zone, statt nur als Farbe ([2b5ab87](https://github.com/rubenvitt/lifeline-hub/commit/2b5ab878fb5bed1689c09eb18ccb145f12ca8892))

## [1.0.0-alpha.12](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.11...v1.0.0-alpha.12) (2026-09-13)

### Bug Fixes

* **lagekarte:** Zeichnen-Steuerung nicht mehr von der Zeitachse verdeckt ([837f48b](https://github.com/rubenvitt/lifeline-hub/commit/837f48b05afea6d9ecbc18112b824b75e7556654))

## [1.0.0-alpha.11](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.10...v1.0.0-alpha.11) (2026-09-13)

### Features

* **stab:** Backend Besetzung S1–S6 (LFH-539) ([ccdb3e7](https://github.com/rubenvitt/lifeline-hub/commit/ccdb3e7671914d70185002f5f26862e4dc5f4979))
* **stab:** Lagebesprechung abschliessen als eine Transaktion (LFH-540) ([98be0dd](https://github.com/rubenvitt/lifeline-hub/commit/98be0dd04e49c2c12ffb2fbf8637984bf48d3d18))

### Bug Fixes

* **stab:** Review-Befunde zu PR [#60](https://github.com/rubenvitt/lifeline-hub/issues/60) (LFH-539/540) ([39131a4](https://github.com/rubenvitt/lifeline-hub/commit/39131a40491219fa6f948c1593267cef96a91a5b))
* **stab:** zweite Review-Runde zu PR [#60](https://github.com/rubenvitt/lifeline-hub/issues/60) (LFH-539/540) ([4abf5ca](https://github.com/rubenvitt/lifeline-hub/commit/4abf5ca6ef9b8f40e9ed1829da6df4e8f76b4be6))

## [1.0.0-alpha.10](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.9...v1.0.0-alpha.10) (2026-09-12)

### Bug Fixes

* **lfh-316:** Advisory-Gate hermetisch gegen das Lockfile fahren ([c0afd94](https://github.com/rubenvitt/lifeline-hub/commit/c0afd949f7ac32db186ce5b0d5dca8849544c132))
* **lfh-316:** python3 aus dem check-deps-Selbsttest entfernen ([c09e3d9](https://github.com/rubenvitt/lifeline-hub/commit/c09e3d97a002e441ecd401f03ff8191342ff81bd))
* **lfh-316:** zwei vakuum-grüne Aussagen im check-deps-Selbsttest schliessen ([3d58bec](https://github.com/rubenvitt/lifeline-hub/commit/3d58bec8f324327c2197eafa583dc7dca353bccf))

## [1.0.0-alpha.9](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.8...v1.0.0-alpha.9) (2026-09-12)

### Bug Fixes

* **lfh-354:** Drucktest gegen die Anführungszeichen-Schreibweise unempfindlich machen ([1cac5c6](https://github.com/rubenvitt/lifeline-hub/commit/1cac5c6519ec0240e31f5a1615a1ae3f87148cd7))

## [1.0.0-alpha.8](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.7...v1.0.0-alpha.8) (2026-09-12)

### Bug Fixes

* **auth:** SSO-only-Konten sind nicht mehr per Timing aufzählbar (LFH-310) ([1dee12b](https://github.com/rubenvitt/lifeline-hub/commit/1dee12b0ca4ddad8daa7502e587d2f7b0ed57ebf))

## [1.0.0-alpha.7](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.6...v1.0.0-alpha.7) (2026-09-12)

### Bug Fixes

* **cas:** Baseline beim Öffnen der Maske einfrieren statt beim Absenden lesen (LFH-303) ([015b7c0](https://github.com/rubenvitt/lifeline-hub/commit/015b7c0c0638732499c18ffb56235e1f389a4673))

## [1.0.0-alpha.6](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.5...v1.0.0-alpha.6) (2026-09-12)

### Bug Fixes

* **etb:** langen Meldungstext im Tabellenzweig umbrechen (LFH-523) ([44efa8a](https://github.com/rubenvitt/lifeline-hub/commit/44efa8a12e472c3400bad86fcc2af3c9ed4d8665))

## [1.0.0-alpha.5](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.4...v1.0.0-alpha.5) (2026-09-11)

### Bug Fixes

* **entwurf:** Gescheiterte Freigabe meldet im Dialog statt im Toast (LFH-535) ([41714bc](https://github.com/rubenvitt/lifeline-hub/commit/41714bcf655abaf772b7fa1a57905c80c9b3318a))

## [1.0.0-alpha.4](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.3...v1.0.0-alpha.4) (2026-09-11)

### Features

* **entwurf:** Einstiegsfokus in den ersten leeren Abschnitt (LFH-495) ([8e13b95](https://github.com/rubenvitt/lifeline-hub/commit/8e13b95ced2d51dc3b0bd537a95b6744c35eaaa5))

### Bug Fixes

* **entwurf:** ein Klick auf „Entwurf speichern" ist ein PATCH (LFH-495) ([7c0cb9e](https://github.com/rubenvitt/lifeline-hub/commit/7c0cb9e0d7979a1543e3ff06fa944d24227683e4))

### Performance Improvements

* **lagebericht:** Tippkaskade des Entwurfs unterbinden, gemessen (LFH-495) ([f8c30da](https://github.com/rubenvitt/lifeline-hub/commit/f8c30dad287f858b6dc4ad788ea5d5548c47223d))

## [1.0.0-alpha.3](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.2...v1.0.0-alpha.3) (2026-09-11)

### Features

* **entwurf:** Speicher-/Anlegefehler in der Seite statt nur als Toast (LFH-494) ([082e457](https://github.com/rubenvitt/lifeline-hub/commit/082e457d417c063b5b6e11b2c6c38f958163ad72))

### Bug Fixes

* **ci:** SBOM im Release tatsächlich füllen statt nur benennen ([1dc0c45](https://github.com/rubenvitt/lifeline-hub/commit/1dc0c45d583c8e6c8db6f5457d0e334cca5b2c72))

## [1.0.0-alpha.2](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.1...v1.0.0-alpha.2) (2026-09-10)

### Bug Fixes

* **ci:** openapi.json vom Versions-Bump des Releases entkoppeln ([4e966bf](https://github.com/rubenvitt/lifeline-hub/commit/4e966bf954cb8086a80d2853055955f708b01c29)), closes [#LFH-527](https://github.com/rubenvitt/lifeline-hub/issues/LFH-527)
* **ci:** Release-Text auf GitHubs Zeichengrenze kappen ([ee3fa22](https://github.com/rubenvitt/lifeline-hub/commit/ee3fa22ed939c4a38bd7359faf83bee2952cb885)), closes [#LFH-527](https://github.com/rubenvitt/lifeline-hub/issues/LFH-527)

## 1.0.0-alpha.1 (2026-09-10)

### ⚠ BREAKING CHANGES

* **lfh-267:** leeres Pflichtfeld ist 400 — Konvention an den Bestand angleichen (F22-B)
* **lfh-163:** SqlSafeStr (sqlx#3723): query()/query_as()/query_scalar() nehmen
jetzt `impl SqlSafeStr`, das nur fuer &'static str implementiert ist. Die 80
dynamischen Query-Strings (Struktur via {SELECT}-Konstanten + optionale
WHERE-Klauseln; alle Werte weiterhin via .bind()) in sqlx::AssertSqlSafe(...)
gewrappt - semantisch korrekt, da kein User-Input in die SQL-Struktur fliesst.

### Features

* Admin-Bootstrap beim ersten Start ([f57fd3f](https://github.com/rubenvitt/lifeline-hub/commit/f57fd3f670c8d4faeb5fd9a666fff552ec13a7e4))
* Admin-Bootstrap und Config-Felder in der Binary verdrahten ([0db84bd](https://github.com/rubenvitt/lifeline-hub/commit/0db84bdf60bf651a1d0cd25895b968fb2bb7b286))
* **admin-einstellungen:** AdminLayout-Shell + /admin-Routing + Header-Umbau (Task 13) ([144f197](https://github.com/rubenvitt/lifeline-hub/commit/144f19710f6434576fdccf27334305b4f08393dd))
* **admin-einstellungen:** Auto-ETB-Gate aus Effektivwert (Einsatz ?? Org ?? an) (Task 10) ([01664db](https://github.com/rubenvitt/lifeline-hub/commit/01664db0f1de82dad98210ed1eb444270b5a5fc2))
* **admin-einstellungen:** Default-Fristen aus Effektivwert (Einsatz??Org) ableiten (Task 8) ([5022a63](https://github.com/rubenvitt/lifeline-hub/commit/5022a63f1553acbe425977cbe04420df6cc8edab))
* **admin-einstellungen:** Effektivwert-Resolver EffektiveEinstellungen (Task 3) ([184030b](https://github.com/rubenvitt/lifeline-hub/commit/184030b407a59d0c1657eceb953742c05904a49b))
* **admin-einstellungen:** GET /einstellungen liefert org_defaults (Task 6) ([572b596](https://github.com/rubenvitt/lifeline-hub/commit/572b596b406eeb9e1c0629bc9ce4184e975461da))
* **admin-einstellungen:** GlobalEinstellungenPage unter /admin/einstellungen (Task 14) ([5f3aad6](https://github.com/rubenvitt/lifeline-hub/commit/5f3aad69b128a5b57015fe05c4da5f455593cfe9))
* **admin-einstellungen:** HTTP-Integrationstest Org-Default-Guard via Route (Task 11) ([aafd7a1](https://github.com/rubenvitt/lifeline-hub/commit/aafd7a19632384ae54d87635fcf65c4654829109))
* **admin-einstellungen:** HTTP-Routen GET/PUT /api/org-einstellungen (Task 4) ([b652c86](https://github.com/rubenvitt/lifeline-hub/commit/b652c8689fca5661ec2d4867c82aa56128c9e1bd))
* **admin-einstellungen:** HTTP-Routen GET/PUT /api/org-modul-einstellungen (Task 5) ([fc5db89](https://github.com/rubenvitt/lifeline-hub/commit/fc5db89e0fb6c44f57e1584b0d6e30384bd175dd))
* **admin-einstellungen:** Migration + org_einstellungen-Domain (Task 1) ([d8428f4](https://github.com/rubenvitt/lifeline-hub/commit/d8428f4dadc2c2fd53e24e2c95194b9737689e36))
* **admin-einstellungen:** Modul-Guard nutzt Org-Rollen-Default (Task 11) ([3fb705d](https://github.com/rubenvitt/lifeline-hub/commit/3fb705d7b342cf53f826c068a108f8f9c3f4d003))
* **admin-einstellungen:** org_modul_einstellung-Repo (Task 2) ([00526ae](https://github.com/rubenvitt/lifeline-hub/commit/00526ae735ee67df33eff731ee0fbe507295df29))
* **admin-einstellungen:** Org-Standard-Hinweise in Einsatz-Einstellungen (Task 15) ([9295fe5](https://github.com/rubenvitt/lifeline-hub/commit/9295fe5d4a273915d0c543e49afdb71c84bf3e19))
* **admin-einstellungen:** Retention-Auto-Befüllung aus Effektivwert (Einsatz ?? Org) (Task 9) ([926a710](https://github.com/rubenvitt/lifeline-hub/commit/926a710b56f7f1942c7bffcaa6b61b57725b4edd))
* **admin-einstellungen:** Typen + API-Client für Org-Einstellungen (Task 12) ([9c3f146](https://github.com/rubenvitt/lifeline-hub/commit/9c3f1461592c1c6aa7724954cf563035db3dae63))
* admin-gesteuerte Benutzerverwaltung (Liste/Anlegen/Deaktivieren) ([cc7c734](https://github.com/rubenvitt/lifeline-hub/commit/cc7c7342b99804cf9ab88bc0631f7ffb88699af0))
* AppLayout als globale Topbar (Stammdaten/Benutzer/Profil) ([cc12e63](https://github.com/rubenvitt/lifeline-hub/commit/cc12e630c6ab36e00021b575ae20f1def66afa64))
* AppState, Router und Health-Endpoint ([891ea53](https://github.com/rubenvitt/lifeline-hub/commit/891ea538048b2647cda445a65dda841b9a3fbef4))
* **app:** UHS-Routen registrieren (CRUD, Plätze, Belegung) ([4beced0](https://github.com/rubenvitt/lifeline-hub/commit/4beced013421fd4eb014d4f7dea9b3e7fdc2fc8b))
* **auftrag:** Befehlsschema vollständig – Zeit/Wann + Erteilt am (nachträglich) im Formular, Befehlsdetails-Read-back in der Liste (Review LFH-89/52) ([6caad55](https://github.com/rubenvitt/lifeline-hub/commit/6caad555fafa3acb0012f495c70312c41bdc5812))
* **auftrag:** Board-Statusfilter (LFH-92) ([75724fd](https://github.com/rubenvitt/lifeline-hub/commit/75724fdab1f3c5b1e72ba846cdabafcaea7af87c))
* **auftrag:** Empfänger-Filter im Board + strukturierte EA/Einheit-Auswahl im Formular (Review LFH-92) ([7b086ea](https://github.com/rubenvitt/lifeline-hub/commit/7b086eaf9fa4a1fab09057864a589fb2388b6e21))
* **auftrag:** ETB→Auftrag-Kopplung mit dediziertem Quell-Bezug (LFH-112) ([cce25ea](https://github.com/rubenvitt/lifeline-hub/commit/cce25ea292ee9d2770bbc5e0449e1e43acf6c5b5))
* **auftrag:** externer Adressat am Auftrag (LFH-87) ([ecc3f1e](https://github.com/rubenvitt/lifeline-hub/commit/ecc3f1e779e008b5d522bdec79fd1706ec8cdd47))
* **auftrag:** Frontend-API-Client für Aufträge (LFH-52) ([0285680](https://github.com/rubenvitt/lifeline-hub/commit/0285680667c83cc1ae13df2afb346f0da60e1dd0))
* **auftrag:** Frontend-Typen Auftrag/Empfänger/NeuerAuftrag (LFH-52) ([4901b9a](https://github.com/rubenvitt/lifeline-hub/commit/4901b9af2e1e03a0971358c3dd4040c88dcd4c9f))
* **auftrag:** Lage-Dashboard-Kachel zeigt echte Auftragslage (LFH-92) ([f5411ce](https://github.com/rubenvitt/lifeline-hub/commit/f5411ceced17557837f1fc64aed30a1185199f2a))
* **auftrag:** laufende Nummer lfd_nr je Einsatz (atomar) — Vorarbeit Nummernkreise (LFH-133) ([fb74c5d](https://github.com/rubenvitt/lifeline-hub/commit/fb74c5d50582f7f9c19fd17488726607be33b3b5))
* **auftrag:** Migration für Aufträge/Befehle + Empfänger + ETB-Backlink (LFH-52) ([b85754f](https://github.com/rubenvitt/lifeline-hub/commit/b85754f75739a275c0fbce11779ff0b35010a2ce))
* **auftrag:** Modul + Repo – Anlegen mit Empfängern + ETB-Anordnung, Laden, Liste (LFH-89) ([5555464](https://github.com/rubenvitt/lifeline-hub/commit/5555464979bda2aff6794225dd4371b144ea474b))
* **auftrag:** Modul real schalten – Page, Formular, Board, Live-Event (LFH-89) ([e417901](https://github.com/rubenvitt/lifeline-hub/commit/e4179010f6168806cc84164dcb647304faa21802))
* **auftrag:** Quittieren pro Empfänger im Board (LFH-90) ([2f18683](https://github.com/rubenvitt/lifeline-hub/commit/2f186836892d39dbe84306d60d045f6bf9555b24))
* **auftrag:** Repo – Quittierung pro Empfänger (LFH-90) ([3beea47](https://github.com/rubenvitt/lifeline-hub/commit/3beea474fdcbffaabde19afa61d571336b0a8d93))
* **auftrag:** Repo – Vollzug (in_arbeit/vollzogen+ETB-Meldung) und Abnahme (LFH-91) ([fe265df](https://github.com/rubenvitt/lifeline-hub/commit/fe265df797ffd49ba9c8c8f3ccb473035a5de67e))
* **auftrag:** Route Liste + Anlegen (Validierung Empfänger+Text, ETB, SSE) (LFH-89) ([bfe76ea](https://github.com/rubenvitt/lifeline-hub/commit/bfe76ea4bd0392250198cd14d400413f8778a683))
* **auftrag:** Route Quittierung pro Empfänger + Test (LFH-90) ([0464fbb](https://github.com/rubenvitt/lifeline-hub/commit/0464fbbaa3d2e447a9d634539dc9f827915ac85a))
* **auftrag:** Routen Vollzug + Abnahme inkl. ETB-Folgeeintrag (LFH-91) ([7e0f27c](https://github.com/rubenvitt/lifeline-hub/commit/7e0f27c457c3ff3c9ad302ade4e1b3169bf69ce9))
* **auftrag:** Visual-Overhaul – Karten-Board + inline Anlege-Formular (LFH-112) ([b35b2cb](https://github.com/rubenvitt/lifeline-hub/commit/b35b2cbb8d135bd93fd849f44fcd015021b8c2f7)), closes [#fff1f0](https://github.com/rubenvitt/lifeline-hub/issues/fff1f0)
* **auftrag:** Vollzug/Abnahme-Aktionen + Vollzugsmeldungs-Modal (LFH-91) ([e6cf9c1](https://github.com/rubenvitt/lifeline-hub/commit/e6cf9c10f15c452a426faaf9aae5067ebc3349e4))
* auth-Modul mit Benutzer-Typen und Argon2-Passwort-Hashing ([2060f7d](https://github.com/rubenvitt/lifeline-hub/commit/2060f7d4fd8b647339f2474490985f5d0a93f950))
* Autorisierungs-Guards für Einsatz-Endpunkte ([29f723c](https://github.com/rubenvitt/lifeline-hub/commit/29f723cdec22a587b9a7a65ad0de39a39369631d))
* Backup-Kernfunktion vacuum_into (konsistente SQLite-Sicherung) ([3d2b598](https://github.com/rubenvitt/lifeline-hub/commit/3d2b598ca8ea24e9096ea4150bafc75dd94bdf27))
* **be:** /api/karte/fachebenen/{quelle} Route + Validierung (LFH-69) ([b6e8242](https://github.com/rubenvitt/lifeline-hub/commit/b6e8242e45eebf466a7de2327d83d73130881a1f))
* **be:** Abschnitt-Fläche (GeoJSON) + tz_* + aktualisiere_flaeche ([c8ab10a](https://github.com/rubenvitt/lifeline-hub/commit/c8ab10a4f7c102d481f433d9e05770f03bdcc7f2))
* **be:** Basemap-Routen — /api/karte/config + PMTiles per HTTP-Range (ServeFile) ([0b20929](https://github.com/rubenvitt/lifeline-hub/commit/0b209291f478f79626673ac13b30e6a77b21c92a))
* **be:** Bbox-Parsing + Overpass-Normalisierung für KRITIS (LFH-69) ([ac68aa4](https://github.com/rubenvitt/lifeline-hub/commit/ac68aa480e81606d84516d52ada6695d6a34b3fc))
* **be:** bootstrap seedet einheit_typ-Default für neue Orgs ([27927b6](https://github.com/rubenvitt/lifeline-hub/commit/27927b609461ce2b44c2890c5d6e758aa8c7fb86))
* **be:** Bootstrap seedet ETB-Schnellbausteine fuer neue Orgs (LFH-42) ([52603a4](https://github.com/rubenvitt/lifeline-hub/commit/52603a40195651aec66b5bdbebd356145640f2da))
* **be:** Config für Basemap (PMTiles-Pfad + Online-Style-URL) + KarteConfig ([31524aa](https://github.com/rubenvitt/lifeline-hub/commit/31524aa14235d7cdb76b8da078d134d3eda60730))
* **be:** CSV-Export trägt SK-Sichtungsspalte (LFH-10) ([f7ee739](https://github.com/rubenvitt/lifeline-hub/commit/f7ee739115652ce69d782fdcd83477369aaf10a7))
* **be:** DWD-Wetterwarnungen als Fachebene (WFS-GeoJSON) (LFH-69) ([bab46c8](https://github.com/rubenvitt/lifeline-hub/commit/bab46c8e50c2ba938a7a47507b84f54bc86677b4))
* **be:** E-5 Geschädigter als Person/Einsatzkraft/eigene Org/extern (Migration 0033) ([aed89c7](https://github.com/rubenvitt/lifeline-hub/commit/aed89c7b8d800f807161775988f8e0a789e5ec35))
* **be:** E-5 Schaden-Domänenmodell (Enums, Status-Maschine, DTO) ([04505dd](https://github.com/rubenvitt/lifeline-hub/commit/04505dde3085067604e1a0d5361962844948c729))
* **be:** E-5 Schaden-Migration 0032 + Constraint-Tests ([9170206](https://github.com/rubenvitt/lifeline-hub/commit/9170206242447d97d07904ebbff9e0b8841fee4b))
* **be:** E-5 Schaden-Repo (CRUD, Status-Aktionen, Soft-Delete) ([b454466](https://github.com/rubenvitt/lifeline-hub/commit/b454466f5b5cfbe5817ae0aa05fa6f808eb40553))
* **be:** E-5 Schaden-Routen (CRUD, uebergeben/abschliessen, SSE, ETB) ([08dc42f](https://github.com/rubenvitt/lifeline-hub/commit/08dc42f601a33a7e4dc04e77abd2587dbf5a4a67))
* **be:** einheit mitglied_repo (Zuordnen/Freigeben, Exklusivität, Ist-Stärke) ([e1ad35a](https://github.com/rubenvitt/lifeline-hub/commit/e1ad35a4a023abc5df054d287152f85991b4652d))
* **be:** einheit_typ-Katalog-Repo (CRUD, Soft-Delete, nullable Soll) ([459602e](https://github.com/rubenvitt/lifeline-hub/commit/459602e32eb7cf90b6cf6b258c37dab96ac24ce8))
* **be:** Einheit-Geo-/Symbol-Felder + aktualisiere_position ([e11b843](https://github.com/rubenvitt/lifeline-hub/commit/e11b8438901aa4ef89859fc4b154643233d959b7))
* **be:** einheit-Repo (CRUD, Baum, Zyklen, Soll/Ist, kumuliert, Auflösen) ([9295ea1](https://github.com/rubenvitt/lifeline-hub/commit/9295ea16ccfe32bc031d024d0d8a649c4a15e518))
* **be:** einsatzabschnitt-Repo (CRUD, Baum, Zyklen-Check, Auflösen) ([7eb3bff](https://github.com/rubenvitt/lifeline-hub/commit/7eb3bff5b2a3618ec168b3f32b606f85a3e33e91))
* **be:** etb_baustein-Repo (org-scoped CRUD + Soft-Delete) (LFH-42) ([239b5ae](https://github.com/rubenvitt/lifeline-hub/commit/239b5ae231e786290ebe1f9c37210c74ebfabca4))
* **be:** etb_repo::anlegen_tx + EtbEintragAnzeige.lagebericht_id (LFH-48) ([34cf273](https://github.com/rubenvitt/lifeline-hub/commit/34cf273fedba02ffa714e32ea5b239bf3fee9729))
* **be:** etb-bausteine-Routen (AdminUser-CRUD, CurrentUser-Liste) (LFH-42) ([155e1cd](https://github.com/rubenvitt/lifeline-hub/commit/155e1cd436cf96e791391c5bced1a15798ec0c9a))
* **be:** EtbBaustein-Modell + Startliste (LFH-42) ([382fce1](https://github.com/rubenvitt/lifeline-hub/commit/382fce1957b2cb6baec2e33e69a21bd7c992e41a))
* **be:** Fachebenen-Aggregator-Gerüst (Cache, Envelope, reqwest) (LFH-69) ([a8ed24d](https://github.com/rubenvitt/lifeline-hub/commit/a8ed24d4f6951a125a03654cce298773ce1dca51))
* **be:** Fachebenen-Cache in SQLite persistieren (übersteht Neustarts) (LFH-69) ([5179b6d](https://github.com/rubenvitt/lifeline-hub/commit/5179b6de6400ca50533c019d27c9f43100092cef))
* **be:** Fachebenen-Details anreichern + Overpass robuster (LFH-69) ([e539113](https://github.com/rubenvitt/lifeline-hub/commit/e5391137f003fb54c7fd2afa47196c9281c6c964))
* **be:** Fahrzeug-Geo-/Symbol-Felder + aktualisiere_position ([9c4ebbd](https://github.com/rubenvitt/lifeline-hub/commit/9c4ebbd1084cb9498101ce1b1edd4edde1b67549))
* **befehl:** Aktionsleiste unterhalb des Tablet-Breakpoints verankern (LFH-465) ([1a5d956](https://github.com/rubenvitt/lifeline-hub/commit/1a5d956dd1e38d085acf0a7714aa8ed7a90f9f96))
* **befehl:** AuftraegePage in Tabs Aufträge/Befehle (AuftraegeListe extrahiert) (LFH-64) ([4e16851](https://github.com/rubenvitt/lifeline-hub/commit/4e1685172f7578daa47a4250746dc838a75659ac))
* **befehl:** Befehls-Liste-Komponente (LFH-64) ([63f1eb6](https://github.com/rubenvitt/lifeline-hub/commit/63f1eb611871162e93e5b54d56e9c442b539c8cc))
* **befehl:** Befehlsschemata LAD/LADEF/SCHNEE/EA-ZMW + Render/Validierung (LFH-64) ([df5abcb](https://github.com/rubenvitt/lifeline-hub/commit/df5abcb3c83054a965ad2375452274ba5725946a))
* **befehl:** Detail-Page (Entwurf/Freigabe/Fortschreibung/Druck) mit Hilfetext (LFH-64) ([b3f930a](https://github.com/rubenvitt/lifeline-hub/commit/b3f930a556765fcd968d45d24d87b445221d1cdf))
* **befehl:** Frontend-Typen, API-Client, Befehlsvorlagen mit Hilfetext (LFH-64) ([909b028](https://github.com/rubenvitt/lifeline-hub/commit/909b028754ef15000bf0cbf8e8afed3df0919772))
* **befehl:** HTTP-Routen /api/einsaetze/{id}/befehle (LFH-64) ([5aeaa0a](https://github.com/rubenvitt/lifeline-hub/commit/5aeaa0a3c7795a023f7aad904d5010b7a8b9e3e1))
* **befehl:** Migration befehl-Tabelle + ETB-Rückverweis (LFH-64) ([ce7b189](https://github.com/rubenvitt/lifeline-hub/commit/ce7b1892defecf2cea573e59dc4373c018002197))
* **befehl:** Repo CRUD + Freigabe-Snapshot (typ=anordnung) + Fortschreibung (LFH-64) ([5d238bd](https://github.com/rubenvitt/lifeline-hub/commit/5d238bd1e342cdf742e352c7d0b7907a4e7da1ab))
* **be:** Führungskräfte-Karten-Lesepfad + Personal-Position ([8fd8a34](https://github.com/rubenvitt/lifeline-hub/commit/8fd8a34a885f8271b2d97e17c0bd49e9f9d13bb0))
* **be:** gefahr-Modul Kataloge + DTO + kombination_gueltig (LFH-53) ([a79bb9a](https://github.com/rubenvitt/lifeline-hub/commit/a79bb9ae2bd00799879a5c6453cd83f453bb72dc))
* **be:** gefahr-Repo upsert/liste/lazy_create + Unit-Tests (LFH-53) ([293d059](https://github.com/rubenvitt/lifeline-hub/commit/293d05983311d4978f8dab642faf1ed246c08b4c))
* **be:** Gefahrenmatrix pro Gefahrengebiet (LFH-70) ([8d1e2da](https://github.com/rubenvitt/lifeline-hub/commit/8d1e2da5afc4658784c6822793c5bcc2a863d8de))
* **be:** Gefahrenmatrix-Routen (GET/PUT/SSE) + ETB-Spur (LFH-53) ([22de764](https://github.com/rubenvitt/lifeline-hub/commit/22de7649f6ca4c6a0a1b3fd221750f5d717c03bf))
* **be:** Geo-PATCH-Routen + Führungskräfte-Lesepfad + SSE-Streams (Einheit/Fahrzeug/Personal/Abschnitt) ([11c42d3](https://github.com/rubenvitt/lifeline-hub/commit/11c42d3368e8d1ad8326d748ef5aecd0c657a4bb))
* **be:** Geo-Spalten lat/lon auf UHS und Schäden (L‑1 Fundament) ([f27c1b5](https://github.com/rubenvitt/lifeline-hub/commit/f27c1b550cda2e2d17eda47858b49aa289cdc645))
* **be:** GET/PATCH /api/organisation für DV-102-Org-Default ([1b5f932](https://github.com/rubenvitt/lifeline-hub/commit/1b5f93203011810773d8535d814affc25f5d18e6))
* **be:** KRITIS/OSM via Overpass als bbox-Fachebene (LFH-69) ([762a815](https://github.com/rubenvitt/lifeline-hub/commit/762a815b03397de97fac3195cd9143aa9ca2262c))
* **be:** lage_zone Gefahren-Zuordnung (DTO/Repo/Lazy-Create) (LFH-53) ([a59a1f4](https://github.com/rubenvitt/lifeline-hub/commit/a59a1f4d055653d0bbcaa9737fae882fc8d01383))
* **be:** lage_zone POST/PATCH akzeptiert Gefahren-Zuordnung + Tests (LFH-53) ([8282203](https://github.com/rubenvitt/lifeline-hub/commit/8282203b5a411d83c22e269c9f8dd95fdece1bb9))
* **be:** Lagebericht-Freigabe (transaktional) + Fortschreibung (LFH-48) ([92500cc](https://github.com/rubenvitt/lifeline-hub/commit/92500cc54eb06a07661c6d324a0c60d6ae67f247))
* **be:** Lagebericht-Repo CRUD (anlegen/laden/liste/aktualisiere) (LFH-48) ([58bffcc](https://github.com/rubenvitt/lifeline-hub/commit/58bffcc9ec0d8c82d7fb881bab8191b407592f90))
* **be:** Lagebericht-Routen + Integrationstests (LFH-48) ([47df7e3](https://github.com/rubenvitt/lifeline-hub/commit/47df7e384dce98e9a52780c3bc69deefbb9889fd))
* **be:** Lagebericht-Vorlagenregistry, Render, Validierung (LFH-48) ([6bec488](https://github.com/rubenvitt/lifeline-hub/commit/6bec4889834b145f0a99f5a39edc731a293f03d4))
* **be:** Live-Publish in alle K&M-Mutationen (Einheit/Fahrzeug/Personal/Abschnitt) ([ef73770](https://github.com/rubenvitt/lifeline-hub/commit/ef737706c69ed4d7295e336d85da0e7028a150c2))
* **be:** Migration etb_baustein-Katalog (LFH-42) ([3f19eb5](https://github.com/rubenvitt/lifeline-hub/commit/3f19eb50e95d38f35df200d3d1f6644524c083ae))
* **be:** Migration gefahr_bewertung (Gefahrenmatrix) (LFH-53) ([74c9226](https://github.com/rubenvitt/lifeline-hub/commit/74c922668dff1bd33f57de439b8e533627ab7d36))
* **be:** Migration lage_zone Gefahren-Zuordnung (LFH-53) ([4f958e8](https://github.com/rubenvitt/lifeline-hub/commit/4f958e8aadb21fbe5b5dd1c8e6db09523f4499bc))
* **be:** Migration lagebericht + etb_eintrag.lagebericht_id (LFH-48) ([3f2c733](https://github.com/rubenvitt/lifeline-hub/commit/3f2c733dd4c26e19f1d549ef92a7d4dc3a5a81a2))
* **be:** NINA/MoWaS-Warnungen als Fachebene (mapData+Geometrie, BBK-Quelle) (LFH-69) ([548af97](https://github.com/rubenvitt/lifeline-hub/commit/548af970a29cb150539eb2628b62f40eabee6b58))
* **be:** Online-Basemaps als Liste (OnlineStyle) + Default-Shortlist (LFH-29) ([00d2076](https://github.com/rubenvitt/lifeline-hub/commit/00d2076c79df933ecec84369ae09e9197e4d7361))
* **be:** PEGELONLINE-Pegel als Fachebene (Punkte) (LFH-69) ([9f803a1](https://github.com/rubenvitt/lifeline-hub/commit/9f803a1183f8d1bd4afac1a590273408be472f72))
* **be:** Routen einheit-typen (Admin-Katalog-CRUD, Integrationstests) ([a81b495](https://github.com/rubenvitt/lifeline-hub/commit/a81b49504cc1bbb5e5bac049aa24b1c4a40527ab))
* **be:** Routen einheiten (CRUD, Mitglieder, Führer, ETB, Gating) ([d80a11b](https://github.com/rubenvitt/lifeline-hub/commit/d80a11b35b62bf3193b52118fe72097635e64c61))
* **be:** Routen einsatzabschnitte (CRUD, Auflösen, ETB, Gating, Org-Isolation) ([364dd54](https://github.com/rubenvitt/lifeline-hub/commit/364dd547f3fc7d11db5f364ea140aefd151155c5))
* **be:** Schaden verorten — PATCH nimmt lat/lon als Paar (422 bei Teilpaar/Range) ([8fff67d](https://github.com/rubenvitt/lifeline-hub/commit/8fff67de6d664fc434025f6c248c4f4a10b74d04))
* **be:** UHS verorten — PATCH nimmt lat/lon als Paar (422 bei Teilpaar/Range) ([fc92e81](https://github.com/rubenvitt/lifeline-hub/commit/fc92e816e4f4fbe490962bbad65e9e4e3c3bc27e))
* **bootstrap:** Qualifikations- und Personal-Status-Default für neue Orgs seeden ([2fd7de6](https://github.com/rubenvitt/lifeline-hub/commit/2fd7de63872d01b90be60c9b564c036f4ee9c268))
* **br:** Belegung-Events + Cache + Regeln (LFH-14) ([e339660](https://github.com/rubenvitt/lifeline-hub/commit/e339660d46831739be8e86cbde64088de0dbfe9e))
* **br:** Frontend-API + Typen (LFH-14) ([e758ceb](https://github.com/rubenvitt/lifeline-hub/commit/e758ceb43efc543fe8762697d636a559782aa45f))
* **br:** Frontend-Modul Bereitstellungsräume (LFH-14) ([078851e](https://github.com/rubenvitt/lifeline-hub/commit/078851e06cb0629c236e6a9e1531d732a5ba7daa))
* **br:** HTTP-Routen + ETB + SSE (LFH-14) ([62be1ce](https://github.com/rubenvitt/lifeline-hub/commit/62be1ce89faaca2563ae6270f932c111126d644e))
* **br:** Migrationen BR-Entity + Belegung + Cache (LFH-14) ([958a73c](https://github.com/rubenvitt/lifeline-hub/commit/958a73c9fb1e41498368b46f2d06eb882b1dd113))
* **br:** Modul-Enums + Anzeige-Structs (LFH-14) ([fb87aa5](https://github.com/rubenvitt/lifeline-hub/commit/fb87aa591229ba91082b036840c6a02ab0cd64b8))
* **br:** Repo CRUD + Status (LFH-14) ([1151057](https://github.com/rubenvitt/lifeline-hub/commit/1151057c5ddb951d2b778a08a5255355142e4ffa))
* **chat:** "Ältere laden" – Nachrichten-Pagination im UI (LFH-105) ([ac8a08b](https://github.com/rubenvitt/lifeline-hub/commit/ac8a08b374a519a1f98158a02d1ecdba92abf3b7))
* **chat:** Bezug-Tag mit Klick-Popover (Inline-Kurzinfo) – LFH-103 navigierbar ([a0404e9](https://github.com/rubenvitt/lifeline-hub/commit/a0404e907fd30874f5bd81488078c6b34a5dfdf4))
* **chat:** chat-Event im Einsatz-Live-Stream (invalidiert Kanäle + Nachrichten) ([f252ccf](https://github.com/rubenvitt/lifeline-hub/commit/f252ccfa0e925d2d64826af8af5bd8aaaa9ccc86))
* **chat:** ChatPage + Routing-Registrierung, Modul auf 'fertig' (LFH-50) ([6c9c672](https://github.com/rubenvitt/lifeline-hub/commit/6c9c672d7e2df6b5a42c1ee08a007fdd2c324d0d))
* **chat:** Datei-Anhänge an Nachrichten (LFH-102) ([f6cb4a6](https://github.com/rubenvitt/lifeline-hub/commit/f6cb4a6447517321437bacd76892ef37a80c5d94))
* **chat:** Frontend-Typen + API-Modul für Chat (LFH-50) ([a6f5353](https://github.com/rubenvitt/lifeline-hub/commit/a6f53536bd4b315532b3dac34a04b88bc4c1b51f))
* **chat:** Heraufstufen einer Nachricht zu ETB-Eintrag (transaktional, Doppel-Guard) ([37ff6d6](https://github.com/rubenvitt/lifeline-hub/commit/37ff6d67319d71a42d875b0f2d59ed0456b6b16f))
* **chat:** HTTP-Handler + Router-Verdrahtung (Kanäle, Nachrichten, Heraufstufen) ([54fc797](https://github.com/rubenvitt/lifeline-hub/commit/54fc797f6fa7aa6df52f9246c458191d48fb78a3))
* **chat:** KanalListe + HeraufstufenModal (presentational, getestet) ([8ca3e40](https://github.com/rubenvitt/lifeline-hub/commit/8ca3e4003a99ac530a3b1423a9f40c40ec18ecf3))
* **chat:** Konsistenz-Touches (lokale Zeit, Lösch-Confirm, Aktions-Dropdown) ([89ec84e](https://github.com/rubenvitt/lifeline-hub/commit/89ec84eb4803f583cf54a37cca4729a87b166b9b))
* **chat:** Migration + Domain-Structs für einsatzinternen Chat (LFH-50) ([91a3526](https://github.com/rubenvitt/lifeline-hub/commit/91a35263d881345a9cd47501c962fe9d4a914100))
* **chat:** Nachricht zu Auftrag heraufstufen (LFH-101) ([49c79ac](https://github.com/rubenvitt/lifeline-hub/commit/49c79ac0226aa1a83077a7d0de8a38b6d81ca62e))
* **chat:** Nachricht-Bearbeiten via antd-Modal statt window.prompt (LFH-104) ([d3b9455](https://github.com/rubenvitt/lifeline-hub/commit/d3b9455ff3ad13a8df03145208ad215f8b95c0c3))
* **chat:** NachrichtenStrom + NachrichtEingabe (presentational, getestet) ([b5ecab4](https://github.com/rubenvitt/lifeline-hub/commit/b5ecab4393a1ec03196ee09c46868596a1c9a7cc))
* **chat:** Pille „n neue Nachrichten" statt bedingungslosem Sprung (LFH-466) ([9f04134](https://github.com/rubenvitt/lifeline-hub/commit/9f04134971e4399cad5deb7cc03d977ee3d1612c))
* **chat:** polymorpher Sachbezug einer Nachricht (LFH-103) ([45f86ca](https://github.com/rubenvitt/lifeline-hub/commit/45f86caa5513ae49cc150df08c3e2211097b8276))
* **chat:** Repository für Bearbeiten/Soft-Löschen (autor_von, bearbeiten, loeschen) ([9fca833](https://github.com/rubenvitt/lifeline-hub/commit/9fca833cffeda3aa175b5f2c49f1670f178e1205))
* **chat:** Repository für Kanäle (Default-Anlage, gehoert_zu_einsatz) ([9bfd501](https://github.com/rubenvitt/lifeline-hub/commit/9bfd501a9501c8d357a7dea591dd966a15c5e73c))
* **chat:** Repository für Nachrichten (anlegen, abfrage, cursor, tombstone-select) ([23c06dd](https://github.com/rubenvitt/lifeline-hub/commit/23c06ddbf58da4b31a34a1f102c35d12a3aa696b))
* **ci:** alpha als Default-Branch und Vorabkanal, kein Bootstrap-Tag ([b34c036](https://github.com/rubenvitt/lifeline-hub/commit/b34c036c101fb98f0a654c10c2db8d4be80a6d78))
* CLI-Subkommandos backup und restore (Offline-/Skriptbetrieb) ([9a90d0f](https://github.com/rubenvitt/lifeline-hub/commit/9a90d0fd007854bd0a64b30f380776d9f38df640))
* **command-palette:** baueBefehle mit Modul- + Navigationsbefehlen, Rollenfilter (LFH-11) ([3905ac2](https://github.com/rubenvitt/lifeline-hub/commit/3905ac2103729387d76efbf81e392a143da5584d))
* **command-palette:** einsatzIdAusPfad-Helper (LFH-11) ([aed4623](https://github.com/rubenvitt/lifeline-hub/commit/aed46231669717ca3937986e8d69206164468db5))
* **command-palette:** Fuse.js-Fuzzy-Filter filtereBefehle (LFH-11) ([8cc7588](https://github.com/rubenvitt/lifeline-hub/commit/8cc75885c2113929e7368646e8a9cd2d642845d5))
* **command-palette:** präsentationale Palette mit Fuzzy-Suche + Tastatur-Navigation (LFH-11) ([870bf7f](https://github.com/rubenvitt/lifeline-hub/commit/870bf7f9bdfe732004aab8f8216b37556859be9c))
* **command-palette:** Provider + CMD/STRG+K-Hotkey, in main.tsx eingehängt (LFH-11) ([44fc623](https://github.com/rubenvitt/lifeline-hub/commit/44fc623f25b5ab486e704e3e3a0174eb6714688f))
* **command-palette:** Schnellaktionen, Einsatz-Wechsel, Schnelleinstellungen (LFH-11) ([b172fb4](https://github.com/rubenvitt/lifeline-hub/commit/b172fb4012e21fcaefddf44c8bd8b3407f63bbb3))
* **command-palette:** useBefehle-Hook verdrahtet Kontextquellen (LFH-11) ([eba29af](https://github.com/rubenvitt/lifeline-hub/commit/eba29af8c491502aac5c2449a31e9431af368288))
* Config aus CLI-Flags und Umgebungsvariablen ([c24d43e](https://github.com/rubenvitt/lifeline-hub/commit/c24d43ed55be84455d451ebb56804d9e9325d17a))
* **db,person:** Migration 0029 + UHS-Cache-Felder auf PersonAnzeige ([c01ff60](https://github.com/rubenvitt/lifeline-hub/commit/c01ff60e1d223fcefc9f3d769fa2650fa7beb738))
* **db:** L-2 Geo-/Symbol-Spalten + tz_organisation-Default (Migration 0035) ([7c1b692](https://github.com/rubenvitt/lifeline-hub/commit/7c1b692b0fe455e5757d9c03b72e42569dc2923f))
* **db:** Migration 0014 einsatzabschnitt (Abschnitts-Baum) ([e874e0a](https://github.com/rubenvitt/lifeline-hub/commit/e874e0a4842348ceb9406fc15540574e36039166))
* **db:** Migration 0015 einheit_typ (Typ-Katalog mit Soll-Stärke) ([f3ff3d9](https://github.com/rubenvitt/lifeline-hub/commit/f3ff3d97f2082f7049eacb71c5786652bcfc198b))
* **db:** Migration 0016 einsatz_einheit (Einheiten-Baum) ([1d0e40a](https://github.com/rubenvitt/lifeline-hub/commit/1d0e40a0996d87424c3f336474699981765de0d8))
* **db:** Migration 0017 einheit_id an Dispozeilen (exklusive Mitgliedschaft) ([0d55330](https://github.com/rubenvitt/lifeline-hub/commit/0d55330c3507dfbd4b57450a9cae93af2bfe63d3))
* **db:** Migration 0027 (uhs — Unfallhilfsstelle einsatz-scoped) ([5dc3a2c](https://github.com/rubenvitt/lifeline-hub/commit/5dc3a2ce6a53ceb14cacf487cb99f96ddcf02f99))
* **db:** Migration 0028 (uhs_platz — benannte 1:1-Slots mit Verfügbarkeit) ([59a03d5](https://github.com/rubenvitt/lifeline-hub/commit/59a03d5147a2655c0fc34c787ebb3e8318edfef1))
* **db:** Migration 0030 (einsatz_material.uhs_id für Verortung) ([cdf577c](https://github.com/rubenvitt/lifeline-hub/commit/cdf577c2e888cad4ed052345b8e43a75fae2dc31))
* **db:** Migration einsatz_person (einsatz-scoped Personen-Stamm) ([bfb5050](https://github.com/rubenvitt/lifeline-hub/commit/bfb5050a2ec0086474a74b71c2f393ef355702e1))
* **db:** Migration person_zugriff_audit (append-only Lese-Audit) ([f86d10d](https://github.com/rubenvitt/lifeline-hub/commit/f86d10daed880c357d2ebd39a36d965367285cfc))
* **db:** Migrationen 0023-0026 (Sichtung, Notiz, Verbleib, Abgleich) ([99180f3](https://github.com/rubenvitt/lifeline-hub/commit/99180f35fd683b07423a677d46b6f4d156280851))
* **db:** Migrationen für Personal-Stamm, Qualifikationen, Status & Disposition ([248bb27](https://github.com/rubenvitt/lifeline-hub/commit/248bb27e326bde7ae28c683d744a92e06e21f83b))
* **deeplinks:** ?meldung= und ?auftrag= in den Listen konsumieren (LFH-153) ([be2c17f](https://github.com/rubenvitt/lifeline-hub/commit/be2c17ffd3b010d6cb8bfb83889f25d9f6d71f05))
* **deeplinks:** Geschädigt-/Belegungs-Bezüge klickbar machen (LFH-25, ⑤) ([f0340c0](https://github.com/rubenvitt/lifeline-hub/commit/f0340c074df0b2ed4b9fc09d757a2e9c45468e39)), closes [#id-Fallback](https://github.com/rubenvitt/lifeline-hub/issues/id-Fallback)
* **deeplinks:** Listen-Selektion per Query-Param auf den Inspector-Zielen (LFH-25, ③b) ([a607598](https://github.com/rubenvitt/lifeline-hub/commit/a60759853331ec15c51421d55c97825538d0340b))
* **deeplinks:** Personen→Tiere-Bezug auf Tier-Detail-Route; CLAUDE.md tiere als Item-Route (LFH-147) ([1c7c267](https://github.com/rubenvitt/lifeline-hub/commit/1c7c26725467540c29e52b5e876500dda6bcf0f0))
* **deeplinks:** tiereDetailPfad (Item-Route) + tierePfad (Liste) (LFH-147) ([8ffd25c](https://github.com/rubenvitt/lifeline-hub/commit/8ffd25cdaaf66ad8c423c0b9a11043328b43948b))
* Default-Modul-Redirect fuer /einsaetze/:id ([7587d4c](https://github.com/rubenvitt/lifeline-hub/commit/7587d4c627d3e666d1d8ad846ba4ec58684df901))
* **dev-seeds:** /api/dev/users-Endpoint hinter Feature-Gate ([00da7e7](https://github.com/rubenvitt/lifeline-hub/commit/00da7e749499251df55f249107a5fd9ca3e13269))
* **dev-seeds:** bootstrap_admin vor dev_seed → Katalog auch im Dev-Modus ([b23d111](https://github.com/rubenvitt/lifeline-hub/commit/b23d1117a183932a4ccd04f7ef9f3bcbae30a17c))
* **dev-seeds:** Cargo-Feature und Seed-Benutzer-Konstante ([98a3c63](https://github.com/rubenvitt/lifeline-hub/commit/98a3c63393041ebbaa148a22e2907c995b0cb990))
* **dev-seeds:** dev_seed vor bootstrap_admin aufrufen (feature-gegated) ([858f1ac](https://github.com/rubenvitt/lifeline-hub/commit/858f1ac35db935cc056deaeac218d3a55fa6d5cb))
* **dev-seeds:** Dev-Login-Picker auf der LoginPage ([2a11160](https://github.com/rubenvitt/lifeline-hub/commit/2a111605b5e38f1ceb33f3f72205b4382fa47cb5))
* **dev-seeds:** Einsatz-Mitgliedschaften idempotent seeden ([7a20818](https://github.com/rubenvitt/lifeline-hub/commit/7a2081881ffcc15aea5368bc47d65ac73d3c8dc3))
* **dev-seeds:** Einsätze idempotent seeden ([9c878d3](https://github.com/rubenvitt/lifeline-hub/commit/9c878d33517f0ab5d7524bd0f4f8f4845dde19d1))
* **dev-seeds:** ETB-Beispieleinträge idempotent seeden ([539ac50](https://github.com/rubenvitt/lifeline-hub/commit/539ac50630364693d0b8252fa1db47c055b2a850))
* **dev-seeds:** Frontend-Helfer devBenutzerLaden ([9534b54](https://github.com/rubenvitt/lifeline-hub/commit/9534b54f9b6c012ce94d838e5051781c6bf68851))
* **dev-seeds:** Organisation und Benutzer idempotent seeden ([40d804c](https://github.com/rubenvitt/lifeline-hub/commit/40d804cf171439ae9ab57d8c238495e7a6e27aad))
* Drei-Ebenen-Routing mit registry-abgeleiteten Modul-Routen ([f3e7adb](https://github.com/rubenvitt/lifeline-hub/commit/f3e7adbddba2f009cf644519b210cbe718ff5716))
* einheit_id in Personal-/Fahrzeug-Dispo-Anzeige (K&M-3 Vorbereitung) ([91f2ccc](https://github.com/rubenvitt/lifeline-hub/commit/91f2ccc86ca48dee5959b5ad06c493b4981e5247))
* Einsaetze-Heimseite als Kachel-Grid mit Workspace-Navigation ([523f2d7](https://github.com/rubenvitt/lifeline-hub/commit/523f2d7e41ce4641f018d61f5897afae70346404))
* Einsatz-Kopffelder im Struct, EinsatzAnzeige und SELECTs ([2b8b7d9](https://github.com/rubenvitt/lifeline-hub/commit/2b8b7d9d0d8170a136491b4593f951725ce77a9d))
* Einsatz-Mitgliederverwaltung mit Rollen und Schutzregeln ([39cfc53](https://github.com/rubenvitt/lifeline-hub/commit/39cfc53b5e1f98675ee6f9bf107de33bcffc6343))
* einsatz-Modul mit Domänentypen und EinsatzRolle ([fa3d620](https://github.com/rubenvitt/lifeline-hub/commit/fa3d6203034dade4c30403155c37d2d1810873c9))
* einsatz-Repository (Anlegen, Lebenszyklus, Mitglieder) ([e0ae54b](https://github.com/rubenvitt/lifeline-hub/commit/e0ae54b935c5ad34dbf8b0c997b92b1ad0a8924e))
* Einsatz-Routen Anlegen/Liste/Detail/Abschließen ([4b56f3a](https://github.com/rubenvitt/lifeline-hub/commit/4b56f3a869d9ba85616e717aa68230c7adf773aa))
* **einsatzabschnitt:** Funk-Felder im Repo lesen/schreiben (LFH-86) ([7b11134](https://github.com/rubenvitt/lifeline-hub/commit/7b111340fb2805c62057d26fd30b09ff262698be))
* **einsatzabschnitt:** Funk-Felder im Route-Body (LFH-86) ([350d8e3](https://github.com/rubenvitt/lifeline-hub/commit/350d8e37694db05a646fb2d616b8adff613e820b))
* **einsatzabschnitt:** Migration für Funk-Felder (LFH-86) ([d21ede3](https://github.com/rubenvitt/lifeline-hub/commit/d21ede3eea4c53ecd66716d306c60e6e89951c85))
* **einsatz:** Anzeige-Konventionen — Context/Hook + EinsatzLayout-Wrap (LFH-136) ([b0e6d3f](https://github.com/rubenvitt/lifeline-hub/commit/b0e6d3f3ff7e04a40702359ae7424936df4b993f))
* **einsatz:** Anzeige-Konventionen — Inspector-Koordinate auf Hook umstellen (LFH-136) ([6747f4a](https://github.com/rubenvitt/lifeline-hub/commit/6747f4a81be6149146084f044f3a521c2d774164))
* **einsatz:** Anzeige-Konventionen — kommunikation/zeit.ts auf format.ts delegieren (LFH-136) ([ad77e7c](https://github.com/rubenvitt/lifeline-hub/commit/ad77e7c0052649d7f043f24b960b17d8916c1e69))
* **einsatz:** Anzeige-Konventionen — Migration + Backend-Domain/Validatoren (LFH-136) ([3af0583](https://github.com/rubenvitt/lifeline-hub/commit/3af058326b5cf96e9ebe8984847ed7f7b4f79141))
* **einsatz:** Anzeige-Konventionen — PUT/GET tragen + validieren die vier Felder (LFH-136) ([d6b14ae](https://github.com/rubenvitt/lifeline-hub/commit/d6b14ae96a290ae91db605290289e01895831ba0))
* **einsatz:** Anzeige-Konventionen — reine Formatlogik (Zeit/Koordinaten/Einheiten) (LFH-136) ([f7d2ae9](https://github.com/rubenvitt/lifeline-hub/commit/f7d2ae9c072f680f7c6e2a90d28d2e14b7f559eb))
* **einsatz:** Anzeige-Konventionen — Settings-Sektion (Zeitzone/Format/Einheiten/Koordinaten) (LFH-136) ([029c6bb](https://github.com/rubenvitt/lifeline-hub/commit/029c6bb95531ded69e45b4f863e34f3e2b38bfdd))
* **einsatz:** aufloeseStandardModul + Einstellungen-Modul auf fertig (LFH-131) ([f5b685d](https://github.com/rubenvitt/lifeline-hub/commit/f5b685d5088aa08183ce46221e2f64367b298ed7))
* **einsatz:** Auto-Befüllung der Aufbewahrungsfrist beim Abschluss (LFH-135) ([dcee997](https://github.com/rubenvitt/lifeline-hub/commit/dcee9976b56be7b9d1670fd702a34e2ca1758892))
* **einsatz:** Default-Modul-Override im Einstieg-Redirect (LFH-131) ([fd028b3](https://github.com/rubenvitt/lifeline-hub/commit/fd028b3f5faec6c7ea5f04260ea1101473ed435e))
* **einsatz:** einsatz_einstellungen-Tabelle + Repo (Foundation, LFH-131) ([bb5c1f7](https://github.com/rubenvitt/lifeline-hub/commit/bb5c1f79f21f72d83ca4a3b93a77efc045c30bde))
* **einsatz:** Einstellungen-Seite ersetzt Platzhalter (LFH-131) ([96711e6](https://github.com/rubenvitt/lifeline-hub/commit/96711e642618e4da2ee0e29d48bda10c09f13aa0))
* **einsatz:** Frist-Politik retention_dauer_tage + PUT-Route (LFH-135) ([bf0c32e](https://github.com/rubenvitt/lifeline-hub/commit/bf0c32e035d1e0114f4992ad3f774cb2c5cb649c))
* **einsatz:** Frontend-API + Typen für Modul-Overrides (LFH-132) ([991a6bf](https://github.com/rubenvitt/lifeline-hub/commit/991a6bfb1e0a8ab873b520de73d27846b194c8b3))
* **einsatz:** Frontend-API für Einsatz-Einstellungen (LFH-131) ([35eed5e](https://github.com/rubenvitt/lifeline-hub/commit/35eed5e8a5c23b55ffcfe03e917d84fbc0bd71e3))
* **einsatz:** Frontend-Sektion „Aufbewahrung & Archiv" (LFH-135) ([194877b](https://github.com/rubenvitt/lifeline-hub/commit/194877b0d040dc482dbef4acb2940876a0597d05))
* **einsatz:** GET/PUT /einstellungen mit Freeze + Validierung (LFH-131) ([f03a4f7](https://github.com/rubenvitt/lifeline-hub/commit/f03a4f7c15082e7bd66503cf41441c4ed051acc0))
* **einsatz:** GET/PUT Modul-Override-Routen (LFH-132) ([6df1479](https://github.com/rubenvitt/lifeline-hub/commit/6df1479de5e907dfc85a21d1f760e90ab1e58343))
* **einsatz:** Guard fordere_modul_zugriff gegen Override-Map (LFH-132) ([3dccb27](https://github.com/rubenvitt/lifeline-hub/commit/3dccb2791bcec607ce5e628d528b09c99c1f7a77))
* **einsatz:** istModulGesperrt/istModulSichtbar mit Override-Kontext (LFH-132) ([9de05af](https://github.com/rubenvitt/lifeline-hub/commit/9de05af9580223e6753ed7f0f6d110741f20a46b))
* **einsatz:** Karten-Defaults (Basemap/Lage-Layer) aus Einsatz-Einstellungen als Einstieg-Fallback (LFH-131) ([8f29741](https://github.com/rubenvitt/lifeline-hub/commit/8f2974100a85b91a3679c23f0f4e9f43358fd0d3))
* EinsatzLayout als Ebene-2-Workspace-Shell ([7d9b3e9](https://github.com/rubenvitt/lifeline-hub/commit/7d9b3e9d7cb37930924291cd55827114ba47f3a3))
* **einsatz:** Modul-Guard in allen Modul-Handlern (LFH-132) ([556bf03](https://github.com/rubenvitt/lifeline-hub/commit/556bf03e25879dd1e1c82ae7ea0c350a266dd43e))
* **einsatz:** Modul-Guard in ETB-Handlern (Muster) (LFH-132) ([04c9311](https://github.com/rubenvitt/lifeline-hub/commit/04c93117e42b77539999fd6b477bad098b0b8a18))
* **einsatz:** Modul-Override-Migration + Backend-Modul-Registry (LFH-132) ([e3b0bac](https://github.com/rubenvitt/lifeline-hub/commit/e3b0bacaae968cf474345f32a8df8ba824cbe347))
* **einsatz:** Nav reflektiert Modul-Overrides (LFH-132) ([47c373d](https://github.com/rubenvitt/lifeline-hub/commit/47c373d1a6fc2a364887d9a4170fe98f1d0e7387))
* Einsatznummer JJJJ-NNN automatisch beim Anlegen vergeben ([9c79e43](https://github.com/rubenvitt/lifeline-hub/commit/9c79e43c3f1a604f97159526a57307e57a47db2b))
* **einsatz:** Nummernkreis-Freeze-Helfer + Anzeige-Flags (LFH-133) ([c2770cf](https://github.com/rubenvitt/lifeline-hub/commit/c2770cf25f75e9a6576dab6c7651d57f6954a60e))
* **einsatz:** Override-Domain + Repo (laden_alle/setzen) (LFH-132) ([13932c6](https://github.com/rubenvitt/lifeline-hub/commit/13932c60cf8f2ba478d0b2324f2ab478de2b4dc4))
* **einsatz:** Purge-Tick Phase A — Soft-Delete nach Fristablauf (LFH-135) ([1a3bf14](https://github.com/rubenvitt/lifeline-hub/commit/1a3bf14edfdab3b1d65304cdf789e99277f650f4))
* **einsatz:** Purge-Tick Phase B — irreversible PII-Schwärzung (LFH-135) ([55912c4](https://github.com/rubenvitt/lifeline-hub/commit/55912c4427752c1ae2fca2e0c2d5fcb522bdd24d))
* **einsatz:** PUT-Route nimmt Verhalten-Felder + Freeze-Guard (409) (LFH-133) ([652dbd7](https://github.com/rubenvitt/lifeline-hub/commit/652dbd720daed8a20ca717067ca0ba1f67828765))
* **einsatz:** Retention-Foundation – Aufbewahrungsfrist + Lese-Sperre (LFH-130) ([508163b](https://github.com/rubenvitt/lifeline-hub/commit/508163b7720b1c8adfa57fc89cd7fdf5838ba089))
* **einsatz:** Schreibrecht-Prüfung für ETB-Erfassung ([264b362](https://github.com/rubenvitt/lifeline-hub/commit/264b3624ab8aa97a2926ce4d2e651f0ba610efc0))
* **einsatz:** Settings-Sektion Modul-Sichtbarkeit & Berechtigungen (LFH-132) ([7973e8d](https://github.com/rubenvitt/lifeline-hub/commit/7973e8d4a6929debb0173815e59fd976165ac1e4))
* **einsatz:** Soft-Delete am Zugriff — darf_lesen honoriert geloescht_at (LFH-135) ([39232f3](https://github.com/rubenvitt/lifeline-hub/commit/39232f3686b388a9ea15235d10f32fe8b997663f))
* EinsatzSwitcher mit aktiven Einsaetzen und Rueckwegen ([36e6079](https://github.com/rubenvitt/lifeline-hub/commit/36e60791baaa271558044501b3845e9afa4ffd00))
* **einsatz:** Verhalten & Automatik — Migration + Einstellungen-Domain (LFH-133) ([7cfc42c](https://github.com/rubenvitt/lifeline-hub/commit/7cfc42c85ae6adcf40215053c748afc8f0394e93))
* **einsatz:** Verhalten & Automatik — Settings-Sektion im Frontend (LFH-133) ([5e8f87a](https://github.com/rubenvitt/lifeline-hub/commit/5e8f87aaaf31ebbd80d4133b60df3f81a285efbc))
* **erinnerung:** Anzeige liest Quittung/Vollzug aus kommunikation_status (LFH-84) ([96ed488](https://github.com/rubenvitt/lifeline-hub/commit/96ed4880a3e12b6ee2f2958d6899537f05f216e6))
* **erinnerung:** Backfill Bestandsstatus nach kommunikation_status (LFH-84) ([9ee4dc2](https://github.com/rubenvitt/lifeline-hub/commit/9ee4dc21615a82e5e98c0616898308cf9ee48c21))
* **erinnerung:** ErinnerungenPage mit Liste + Formular (LFH-51) ([465b58a](https://github.com/rubenvitt/lifeline-hub/commit/465b58a69ebad82a30ba011c6eb9ca547ea63659))
* **erinnerung:** ETB→Erinnerung-Kopplung (Wiedervorlage) (LFH-106) ([bd09ea3](https://github.com/rubenvitt/lifeline-hub/commit/bd09ea3694d5c5fcbeecf63f7708dd56bf6d128c))
* **erinnerung:** Frontend zeigt Quittung/Vollzug-Achsen (LFH-84) ([dfbbef3](https://github.com/rubenvitt/lifeline-hub/commit/dfbbef3df3ae19e621fa02b75e8098118352a1d4))
* **erinnerung:** Frontend-Typen + API-Wrapper (LFH-51) ([d7c96fd](https://github.com/rubenvitt/lifeline-hub/commit/d7c96fd1c01c2f047400d95ae477092bb379fc5e))
* **erinnerung:** generischer Auto-Quelle-Hook mit Idempotenz (LFH-51) ([388a7eb](https://github.com/rubenvitt/lifeline-hub/commit/388a7eb202fc33180ffc4d83d9f138d313323b48))
* **erinnerung:** HTTP-Routen + Integrationstests (LFH-51) ([279f04f](https://github.com/rubenvitt/lifeline-hub/commit/279f04fb121c6fcbbfab8cd1bae292dfe32d3bac))
* **erinnerung:** Migration + Anzeige-Typ + Repo-CRUD (LFH-51) ([cc4a1ef](https://github.com/rubenvitt/lifeline-hub/commit/cc4a1ef99de91ff3d1e6f51a4574536f49cfa3e1))
* **erinnerung:** presentational Liste + Formular mit Tests (LFH-51) ([2d68b5d](https://github.com/rubenvitt/lifeline-hub/commit/2d68b5d71a102bd96f657f2e017d3d8fbd906253))
* **erinnerung:** quittieren/erledigen schreiben kommunikation_status (LFH-84) ([ba6d853](https://github.com/rubenvitt/lifeline-hub/commit/ba6d853fc5702a319bef8247c6c589b280cc6029))
* **erinnerung:** reine skip-forward-Wiederholungslogik (LFH-51) ([08a0df2](https://github.com/rubenvitt/lifeline-hub/commit/08a0df27dec37d6f3f071b0a113bf70ebe6f5ac9))
* **erinnerung:** Scheduler beim Serverstart spawnen (LFH-51) ([959f7b7](https://github.com/rubenvitt/lifeline-hub/commit/959f7b75f1aa9619903da0e77ad40d4b7c2fd44e))
* **erinnerung:** Scheduler-Queries + testbarer Tick-Kern (LFH-51) ([4a31a36](https://github.com/rubenvitt/lifeline-hub/commit/4a31a361c195782826e56199bf77a2ad7d78a8a8))
* **erinnerung:** SSE-Listener + Routing + Modul 'fertig' (LFH-51) ([693e6ac](https://github.com/rubenvitt/lifeline-hub/commit/693e6acc9e79c55264e3541f32386063502f4910))
* **erinnerung:** UI-Pattern + Erledigt-Ansicht + Quittiert/Erledigt-Semantik (LFH-106) ([07b2032](https://github.com/rubenvitt/lifeline-hub/commit/07b2032a4fb055c72587b8e888ea40c7a1fce89e))
* **erinnerung:** Visual-Overhaul – Karten-Board + inline Formular (LFH-106) ([ac22677](https://github.com/rubenvitt/lifeline-hub/commit/ac226778e09d1b5668f9de278d8603c9fd8cb1a6))
* **error:** AppError::UnprocessableEntity (422) für ungültige Übergänge ([2d42acf](https://github.com/rubenvitt/lifeline-hub/commit/2d42acfa8d50bc8381d2f1d45e65654e4c87f3c3))
* **etb:** ?neu=1 fokussiert Erfassungszeile für Palette-Schnellaktion (LFH-11) ([062ba65](https://github.com/rubenvitt/lifeline-hub/commit/062ba659a51a0d9f9f7412e50b49ee4b62e827ae))
* **etb:** Abfrage mit Typ-/Zeit-/Erfasser-Filtern und Cursor-Pagination ([2c802b3](https://github.com/rubenvitt/lifeline-hub/commit/2c802b3bd6f25847b63bf970a6e5eee1563f948f))
* **etb:** auftrag_id-Backlink in EtbEintragAnzeige (LFH-52) ([0f99e06](https://github.com/rubenvitt/lifeline-hub/commit/0f99e0649060de9355e580e29b04a26231c25c2c))
* **etb:** Backlink-Badges + ?eintrag=-Deeplink (laden-bis-gefunden) (LFH-25, ④) ([1e9b3de](https://github.com/rubenvitt/lifeline-hub/commit/1e9b3de4c585f4e3b3c9f9d4f3e71cd29de7cff4))
* **etb:** baueEintrag Merge-Logik (LFH-72) ([168a524](https://github.com/rubenvitt/lifeline-hub/commit/168a5245279636060bc3218af0506cd14a98636d))
* **etb:** BausteinPlatzhalterModal aus BausteinPicker extrahiert (LFH-72) ([9d2a368](https://github.com/rubenvitt/lifeline-hub/commit/9d2a368451a1675dd870ffaac72408e86f75f2e9))
* **etb:** Domänentypen (EtbTyp, MeldeWeg, Zeitnormalisierung) ([0d7e60b](https://github.com/rubenvitt/lifeline-hub/commit/0d7e60b9821c4acebd2e15296bab35cacd757d44))
* **etb:** Entwurf-Modell + dayjs/ISO-Konvertierung (LFH-142) ([bc68c5c](https://github.com/rubenvitt/lifeline-hub/commit/bc68c5c3092a1ad519ba1f310a8ae91ca6fe1078))
* **etb:** Erfassung als angepinnte Kommandoleiste oben + Slash-Menü lesbar ([abaa6be](https://github.com/rubenvitt/lifeline-hub/commit/abaa6bed0671a975ebae5b872ef8d8ef2561df62)), closes [#1f1f1f](https://github.com/rubenvitt/lifeline-hub/issues/1f1f1f)
* **etb:** Erfassung mit atomarer lfd_nr-Vergabe und Laden ([40415b8](https://github.com/rubenvitt/lifeline-hub/commit/40415b8a89b0a881c91719e3a98c44edf8b9110f))
* **etb:** Erfassungs-Endpoint mit Live-Publish und Berechtigungen ([afec61d](https://github.com/rubenvitt/lifeline-hub/commit/afec61d7f9748a4253fa616c455c1668c3609aeb))
* **etb:** erkenneSlashTrigger (Wortanfang-Regel) (LFH-72) ([46cd1cd](https://github.com/rubenvitt/lifeline-hub/commit/46cd1cdeaf30e7cb501e0df31e9fe946734168e1))
* **etb:** EtbEntwurfsTabs-Container (parallele Entwürfe als Tabs) (LFH-142) ([448a63f](https://github.com/rubenvitt/lifeline-hub/commit/448a63fc6ab85bd2e5ebb895ed8022ab663dfc27))
* **etb:** EtbPage rendert Entwurf-Tabs (Berichtigung getrennt) (LFH-142) ([93bebfc](https://github.com/rubenvitt/lifeline-hub/commit/93bebfcdb31497736a2c737c2d267a7694da16d3))
* **etb:** Feld-Katalog für Schnellerfassung-Modell (LFH-72) ([a6a70c1](https://github.com/rubenvitt/lifeline-hub/commit/a6a70c107f9776a9b4364936dcdd377301d9b427))
* **etb:** filterSlashEintraege (Felder + Bausteine) (LFH-72) ([e9c12b6](https://github.com/rubenvitt/lifeline-hub/commit/e9c12b6607ba75a8e51e2519c3d3f1a831093ef0))
* **etb:** Funkrufname-Auswahl für Absender/Empfänger, Freitext bleibt Fallback (LFH-86) ([8dc8151](https://github.com/rubenvitt/lifeline-hub/commit/8dc8151bcd0e7990a8fdeec5ff23cf0df741a202))
* **etb:** Funkrufnamen-Hook aus disponierten Fahrzeugen/Einheiten (LFH-86) ([d668385](https://github.com/rubenvitt/lifeline-hub/commit/d668385edf1dd5c0c124e5409301946914a827a0))
* **etb:** IndexedDB-Store für ETB-Entwürfe (LFH-142) ([afd9f6a](https://github.com/rubenvitt/lifeline-hub/commit/afd9f6a753421154ebac2b5d2f975218f3dd04ef))
* **etb:** Lagebesprechung und Tablet-Umbruch (LFH-463, LFH-464) ([1ce7b59](https://github.com/rubenvitt/lifeline-hub/commit/1ce7b5977ce7b8573826f82335e512310225d030))
* **etb:** Lagebesprechung und Tablet-Umbruch (LFH-463, LFH-464) ([566e054](https://github.com/rubenvitt/lifeline-hub/commit/566e0543ac2ac253f5efe62f9f2df9ca740f66c3))
* **etb:** Liste/Suche-Endpoint mit Filtern und Cursor-Pagination ([dcfe20e](https://github.com/rubenvitt/lifeline-hub/commit/dcfe20ef23d8333fa6fbfb593308e305719d9395))
* **etb:** MetaChip mit feldtyp-Inline-Editor (LFH-72) ([b9b6858](https://github.com/rubenvitt/lifeline-hub/commit/b9b68588379a4e8d004cf7758016c6b3f26ab4a5))
* **etb:** Migration 0004 mit etb_eintrag, FTS5-Index und Trigger ([7e86b4e](https://github.com/rubenvitt/lifeline-hub/commit/7e86b4e4132a4cd18a1b67b590db68d1e6ec1963))
* **etb:** Nummernkreis-Startwert in ETB-Repo (Hot-Path-Signatur) (LFH-133) ([a662940](https://github.com/rubenvitt/lifeline-hub/commit/a662940ab0ee1486e3ba7179ffe6dc0783ab03bf))
* **etb:** Schnellerfassung Container auf Command-Bar umgebaut (LFH-72) ([468432c](https://github.com/rubenvitt/lifeline-hub/commit/468432cacd8de34cf5377a4370ffb4d1dd70955f))
* **etb:** Schnellerfassung mit initialWerte + onWerteChange (LFH-142) ([72eccd7](https://github.com/rubenvitt/lifeline-hub/commit/72eccd763b5c34937a6b79f1c5d58b8c8c4755a1))
* **etb:** SlashMenu gruppiertes Overlay mit Tastatur-Nav (LFH-72) ([2c6f701](https://github.com/rubenvitt/lifeline-hub/commit/2c6f7015ff626fa9252636b21269e7c6f365b5a2))
* **etb:** SSE-Live-Stream pro Einsatz für neue Einträge ([400f0c4](https://github.com/rubenvitt/lifeline-hub/commit/400f0c407454830008190c1230e3da6b74092774))
* **etb:** useEtbEntwuerfe-Hook (Tab-Liste, Autosave, min-1) (LFH-142) ([2666d75](https://github.com/rubenvitt/lifeline-hub/commit/2666d755a593c741d5ebc6155767c7aa9e593a7d))
* **fahrzeug:** Besatzung – Personen einem Fahrzeug zuordnen (LFH-9) ([f9622af](https://github.com/rubenvitt/lifeline-hub/commit/f9622af0ede182d74329b37f7a8cc859c6114616))
* **fahrzeug:** Besatzungsstärke als Ampel-Badge + positionslose Crew als Mannschaft (LFH-9) ([b6238f7](https://github.com/rubenvitt/lifeline-hub/commit/b6238f73b629754510edfe68853cc8c8ea88007d))
* **fahrzeug:** Bootstrap seedet Status-Default-Katalog für neue Orgs ([593a1cc](https://github.com/rubenvitt/lifeline-hub/commit/593a1cca7273a2c59d374aeee843b7ec163d4307))
* **fahrzeug:** Dispositions-Repo (Snapshot, Live-Auflösung, Org-Isolation) ([b1879d3](https://github.com/rubenvitt/lifeline-hub/commit/b1879d3b627c698cd2e3b80d4adeaca2a462048c))
* **fahrzeug:** Dispositions-Routen mit System-ETB-Einträgen + Integrationstests ([927bb6c](https://github.com/rubenvitt/lifeline-hub/commit/927bb6c591f64659941cca4c8e21b517e4c119e2))
* **fahrzeug:** Domänen-Typen (Fahrzeug, FahrzeugStatus, EinsatzFahrzeugAnzeige) ([57e1740](https://github.com/rubenvitt/lifeline-hub/commit/57e1740718a2a31ffe70e38ae1834360c7eff21b))
* **fahrzeug:** Frontend-Typen + API-Module (Stamm, Status, Disposition) ([fd71604](https://github.com/rubenvitt/lifeline-hub/commit/fd716043fa699b55a99f96856985cd2342f611b3))
* **fahrzeug:** Migration Disposition (0009) mit Snapshot-Feldern ([44a1285](https://github.com/rubenvitt/lifeline-hub/commit/44a1285ba03f0554287c5b5f01ea8e7acc744a75))
* **fahrzeug:** Migration Fahrzeug-Stamm (0007) mit partiellem Funkrufname-Index ([8d7c84f](https://github.com/rubenvitt/lifeline-hub/commit/8d7c84f8f03d3d000da52b3667ffdabfb9118a82))
* **fahrzeug:** Migration Status-Katalog (0008) mit Bestands-Org-Seed ([0aaf6b9](https://github.com/rubenvitt/lifeline-hub/commit/0aaf6b99a5f4e5e318bcaf04e2ac55073a9bb32f))
* **fahrzeug:** Stamm-Repo (CRUD, Soft-Delete, Reaktivierungs-Conflict) ([bfec986](https://github.com/rubenvitt/lifeline-hub/commit/bfec9860863ce6d046b6324c7bbf06ca8091fa8f))
* **fahrzeug:** Stamm-Routen (Admin-CRUD, Soft-Delete) + Integrationstests ([6882d34](https://github.com/rubenvitt/lifeline-hub/commit/6882d349eb3296b0b375d3c6e24db0d5d0b76979))
* **fahrzeug:** Stammdaten-Comboboxen — Trägerorganisation & Standort schlagen verwendete Werte vor ([d35c0d8](https://github.com/rubenvitt/lifeline-hub/commit/d35c0d84653d8509c8cd2a2a1f37e91eaa8abced))
* **fahrzeug:** Status-Katalog-Repo (CRUD, Deaktivieren, Kategorie-Lookup) ([12206f3](https://github.com/rubenvitt/lifeline-hub/commit/12206f36953d7c967401d8f5eb9629e6881d1393))
* **fahrzeug:** Status-Katalog-Routen (Admin-CRUD, Deaktivieren) + Tests ([697fe42](https://github.com/rubenvitt/lifeline-hub/commit/697fe42a78bd4b3ffc8c98ca37aff677b82f4539))
* **fahrzeug:** wiederverwendbarer Staerke-Typ (F/UF/M, Gesamt berechnet) ([b78c9da](https://github.com/rubenvitt/lifeline-hub/commit/b78c9da956749351a64e13df2ec5d3945d615f0a))
* **fe:** [@dnd-kit](https://github.com/dnd-kit)-Deps + UHS-Typen + API-Client (E-3) ([b5618c9](https://github.com/rubenvitt/lifeline-hub/commit/b5618c9b1c08ac7d8776c2629c0c06c43806796c))
* **fe/tier:** Personen-Drawer „Zugeordnete Tiere" (lesend, live) ([d34d397](https://github.com/rubenvitt/lifeline-hub/commit/d34d397b7c3c84bf98293574d4c75834718f0edf))
* **fe/tier:** TierePage + Routing + Modul aktiviert ([4e58124](https://github.com/rubenvitt/lifeline-hub/commit/4e581244eaceb19dc542b1a6775ddd8ba5d95167))
* **fe/tier:** Typen, API-Client, SSE-Hook ([941af46](https://github.com/rubenvitt/lifeline-hub/commit/941af46f32bb29ba70524794604608984de4ea04))
* **fe:** Abschnittsflächen rendern + Polygon-Zeichenmodus (terra-draw) ([da5a4b3](https://github.com/rubenvitt/lifeline-hub/commit/da5a4b36be5e7ed2390abb92fe97cc829db5a27c))
* **fe:** Admin-CRUD-Tab fuer ETB-Schnellbausteine (LFH-42) ([836add9](https://github.com/rubenvitt/lifeline-hub/commit/836add9816a7b1f090d93b96a26ce794a838d0ba))
* **fe:** aktualisiereEinsatz und Stichwort-API ([7f32833](https://github.com/rubenvitt/lifeline-hub/commit/7f328335825afeefd49a8c700ec41d12eed6311d))
* **fe:** Anlege-Flows Schnellerfassung/Vermisst/Betroffen ([d1329b7](https://github.com/rubenvitt/lifeline-hub/commit/d1329b7e1ecde1ccc04c4b6424d9c1d3e38bcbec))
* **fe:** API-Client + Typ fuer ETB-Schnellbausteine (LFH-42) ([93056cd](https://github.com/rubenvitt/lifeline-hub/commit/93056cd3ebf4661648d020e0f49677f929ff1a19))
* **fe:** API-Client + Typen für Lage-Zonen (L-3) ([f81e408](https://github.com/rubenvitt/lifeline-hub/commit/f81e4081232ecce761867bcd82dfbf015c88c441))
* **fe:** API-Client für Fachebenen (LFH-69) ([22ebd8a](https://github.com/rubenvitt/lifeline-hub/commit/22ebd8a747ef059feb70484e147998bd8ded2802))
* **fe:** API-Client Gefahrenmatrix (laden/setzen) (LFH-53) ([26ffa6d](https://github.com/rubenvitt/lifeline-hub/commit/26ffa6d63ec59c5b978ee349bb650d5b673c9f6d))
* **fe:** API-Clients für taktische Objekte (lesen, verorten, Org-Default) ([fafa039](https://github.com/rubenvitt/lifeline-hub/commit/fafa0398c45d0acdf45e2a02e8f4a302ad47eef8))
* **fe:** API-Typen + Module für Einsatzabschnitte und Einheiten ([003d886](https://github.com/rubenvitt/lifeline-hub/commit/003d8861b9f40fe09418b3ef71e0b4cd97ef588c))
* **fe:** Auto-Platzhalter-Hinweis in ETB-Baustein-Admin (LFH-42) ([c9635d3](https://github.com/rubenvitt/lifeline-hub/commit/c9635d33aab9449dcbd3734dfa363b9ebf4a68cf))
* **fe:** automatischer Dark Mode mit 3-stufigem Toggle ([bb282e2](https://github.com/rubenvitt/lifeline-hub/commit/bb282e2b8f4a350c18fbd29aff3ca7166c2e3d46))
* **fe:** Basemap-Style-Erzeugung (online/offline/blind, hell/dunkel) ([1dd9de2](https://github.com/rubenvitt/lifeline-hub/commit/1dd9de21006e52f6bc5c780b1455a18df4ab1584))
* **fe:** BausteinPicker (Dropdown + Ausfuell-Dialog) (LFH-42) ([b0d215e](https://github.com/rubenvitt/lifeline-hub/commit/b0d215e0e019d0c8548ca4855c935960d9919475))
* **fe:** BausteinPicker in Schnellerfassung integriert (LFH-42) ([3bb82f5](https://github.com/rubenvitt/lifeline-hub/commit/3bb82f562d3543c445b15a88fae51f56ef86820b))
* **fe:** Darkmode-Feinschliff — ThemeToggle auf dunklem Header, Layout-Anpassungen ([c61c36d](https://github.com/rubenvitt/lifeline-hub/commit/c61c36d40dacae505b22545f0a29ad188dc5a809))
* **fe:** Drawer-Tab „Medizinischer Verlauf" (Re-Sichten, Notiz, Verbleib, tot-Hinweis) ([6ddd9c7](https://github.com/rubenvitt/lifeline-hub/commit/6ddd9c71a8ae8c48b7e827f33f28f79540212474))
* **fe:** Druck-/PDF-Ansicht für Lageberichte (Print-CSS) (LFH-48) ([98b281f](https://github.com/rubenvitt/lifeline-hub/commit/98b281fb0debdf665f12a17b28f3b886182fc57f))
* **fe:** Druck-/PDF-Ansicht fürs Meldebild (LFH-49) ([618d2a8](https://github.com/rubenvitt/lifeline-hub/commit/618d2a80f7b2cd74acbf5e4c2974ad858bd175e8))
* **fe:** DV-102-SVG-Marker + FMS-Statusring in Kartenflaeche ([70a30e0](https://github.com/rubenvitt/lifeline-hub/commit/70a30e05166d211a34e08e34d61767ae9e4942f9))
* **fe:** dynamische AttributionControl je Online-View (LFH-29) ([7978a51](https://github.com/rubenvitt/lifeline-hub/commit/7978a5166aeaa87736ba92585441b7af5f9b3eba))
* **fe:** E-2-Typen + API-Funktionen (Sichtung, Verbleib, Notiz, Abgleich) ([b10bb8f](https://github.com/rubenvitt/lifeline-hub/commit/b10bb8fe8c6255079961c9094d406306d6e59c95))
* **fe:** E-5 offene Geschädigt-Combobox (Person/Einsatzkraft/eigene Org/extern) ([917c1f4](https://github.com/rubenvitt/lifeline-hub/commit/917c1f402d0e5ebf39e9e995a680ae826400cce4))
* **fe:** E-5 Personen-Drawer-Block 'Als Geschädigte bei Schäden' ([51e88b8](https://github.com/rubenvitt/lifeline-hub/commit/51e88b8291c8839c07987609b7a0f7245e2fd7fe))
* **fe:** E-5 Schäden-Modul aktivieren (Registry + Route) ([cda11fc](https://github.com/rubenvitt/lifeline-hub/commit/cda11fc484834beb88cd084fa0e5e99efbb5ef21))
* **fe:** E-5 Schaden-Typen + API-Client ([07c1b4d](https://github.com/rubenvitt/lifeline-hub/commit/07c1b4d393c251171e661d844244bb2e412d5e0b))
* **fe:** E-5 SchaedenPage (Liste, Filter, Drawer, Übergabe/Abschluss) ([614bffb](https://github.com/rubenvitt/lifeline-hub/commit/614bffb83d549ee935fa090a422572e6ad8f9b64))
* **fe:** E-5 useSchaedenStream SSE-Hook ([2092f8c](https://github.com/rubenvitt/lifeline-hub/commit/2092f8cbd4bd01eeabf6c36b8ae1a47d3ef9fec1))
* **fe:** Einheiten & Einsatzabschnitte als fertige Module verdrahten ([db0bd9f](https://github.com/rubenvitt/lifeline-hub/commit/db0bd9f9e165bf0c33fe54abcf471be0851b434c))
* **fe:** EinheitenPage (Baum/Detail, Mitglieder, Führer, Soll/Ist, Auflösen) ([fc12fd0](https://github.com/rubenvitt/lifeline-hub/commit/fc12fd0b732939f0c5f44ef85933ec9953dc3a51))
* **fe:** Einsatz-Modul Material (Disposition, Menge, Status, Ad-hoc) statt Stub ([fb9f53a](https://github.com/rubenvitt/lifeline-hub/commit/fb9f53a54ac2923ca2accf93c307a37a1b87fe10))
* **fe:** Einsatz-Modul Personal (Disposition, Ad-hoc, Status/Position) statt Stub ([b1905c6](https://github.com/rubenvitt/lifeline-hub/commit/b1905c6c170970b05cc8e12eefaf202d17fc0eda))
* **fe:** EinsatzabschnittePage (Baum/Detail, Leiter, zugeordnete Einheiten) ([d9d74f9](https://github.com/rubenvitt/lifeline-hub/commit/d9d74f96e40deb4a2e7b8a3778f2d1255ec7b1b8))
* **fe:** EinsatzAnzeige-Kopffelder, Einsatzart, StichwortVorschlag ([478a88b](https://github.com/rubenvitt/lifeline-hub/commit/478a88b505b416ad5927cf86333e22afdbb871a0))
* **fe:** EinsatzdatenPage als echtes Modul (Lesemodus + Bearbeiten) ([6ca2927](https://github.com/rubenvitt/lifeline-hub/commit/6ca292739835a15b4e605a296f8fe66ad8dd1c0a))
* **fe:** ETB-Schnellerfassung-Einstieg in strukturierten Lagebericht (LFH-48) ([e4c90e7](https://github.com/rubenvitt/lifeline-hub/commit/e4c90e7778e0f05364617f71bc2bb98c35597b5f))
* **fe:** Fachebenen in Lagekarte verdrahtet (Queries, Persistenz, Attribution, Offline) (LFH-69) ([1529235](https://github.com/rubenvitt/lifeline-hub/commit/1529235d484764eb6d2f8bc19bffe4998d367e28))
* **fe:** Fachebenen in Style-Wechsel-Re-Anlage einhängen (LFH-69) ([eb53e97](https://github.com/rubenvitt/lifeline-hub/commit/eb53e97e525836d11a2ba328de792c810dc99ba7))
* **fe:** Fachebenen-Auswahlpanel in der Sidebar (LFH-69) ([17ed51a](https://github.com/rubenvitt/lifeline-hub/commit/17ed51acd4d1bac3bc9f647e9f40d4f2d41a2bd0))
* **fe:** Fachebenen-Panel — Warntitel umbrechen + Wetter-Icons, Pegel-Zustand korrekt (LFH-69) ([2121fd2](https://github.com/rubenvitt/lifeline-hub/commit/2121fd2fec28de890854ff8435ff7687c0a7791c))
* **fe:** Fachebenen-Registry (LFH-69) ([119ebc6](https://github.com/rubenvitt/lifeline-hub/commit/119ebc6286c0d7fdb4aae14c0179e53a2c622f66))
* **fe:** Fachebenen-Sichtbarkeit pro Einsatz persistieren (LFH-69) ([b88bba0](https://github.com/rubenvitt/lifeline-hub/commit/b88bba017dc9408f90da2078534b254049ef5d24))
* **fe:** Fahrzeuge-Modul aktiv, Abrollbehälter entfernt (Entscheidung 9) ([da33e90](https://github.com/rubenvitt/lifeline-hub/commit/da33e906ba68a5844538011b2de5663733ff574e))
* **fe:** FahrzeugePage — Disposition (Stamm/Ad-hoc, Status, Bemerkung, Entfernen) ([3284024](https://github.com/rubenvitt/lifeline-hub/commit/3284024791bc886becd6b3238713fda10be4b653))
* **fe:** Filter (Abschnitt/TO/Status/Suche) fürs Meldebild (LFH-49) ([589f6fa](https://github.com/rubenvitt/lifeline-hub/commit/589f6fae02e3bf415645d5131a314088cd450f15))
* **fe:** Gefahren-Modul als Deep-Link auf die Lagekarte (LFH-53) ([91aa01b](https://github.com/rubenvitt/lifeline-hub/commit/91aa01bafc37399a4dda0cefdcdd39f01b88a3bd))
* **fe:** Gefahren-Seite in Registry/Routing + Live-Invalidierung (LFH-53) ([b9d0d96](https://github.com/rubenvitt/lifeline-hub/commit/b9d0d960e85d9d9f7eaddb08896fa36070fb7914))
* **fe:** Gefahren-Verdichtung (höchste Warnstufe) (LFH-47) ([454e39b](https://github.com/rubenvitt/lifeline-hub/commit/454e39bf4e402f8981b4f0a2117624607548b648))
* **fe:** Gefahrenmatrix pro Gefahrengebiet — Karte/Inspector/Drawer/Live (LFH-70) ([8213f74](https://github.com/rubenvitt/lifeline-hub/commit/8213f7401da25753100e613ed42e5033f36bce44))
* **fe:** GefahrenMatrix-Komponente + API/Typen auf Gefahrengebiet (LFH-70) ([8097532](https://github.com/rubenvitt/lifeline-hub/commit/8097532a27980672facfb196e21f1610f79e47e5))
* **fe:** GefahrenPage 13x5-Matrix-Grid + Test (LFH-53) ([2c363dc](https://github.com/rubenvitt/lifeline-hub/commit/2c363dc0f5336e002a02f4f706ba7630ade28cdb))
* **fe:** GefahrenPage als Gebiete-Übersicht (LFH-70) ([598c681](https://github.com/rubenvitt/lifeline-hub/commit/598c681d70eef8e2da9ebe8658283bbd8af8bef2))
* **fe:** gefahrenSchema Kataloge + kombinationGueltig + Farben (LFH-53) ([e9e0bb7](https://github.com/rubenvitt/lifeline-hub/commit/e9e0bb7579d4ee6529750a242343174561afd3c0))
* **fe:** Inspector — Fach-Modul-Links + Symbol-Auswahl für taktische Objekte ([2d64e67](https://github.com/rubenvitt/lifeline-hub/commit/2d64e6785c92a8372287e1f9a58168f9e140592f))
* **fe:** Kartenflaeche — dünner MapLibre/PMTiles-Wrapper (mockbare Test-Naht) ([9d77508](https://github.com/rubenvitt/lifeline-hub/commit/9d77508b72ad553949f949e4402c0eb4fabd59ea))
* **fe:** Kartenflaeche rendert Fachebenen + meldet Viewport-bbox (LFH-69) ([2963275](https://github.com/rubenvitt/lifeline-hub/commit/29632751fffd0027f1bcbcf9d15832703c9450fb))
* **fe:** Kartenflaeche rendert/zeichnet Zonen (datengetriebenes Paint) (L-3) ([ccbed87](https://github.com/rubenvitt/lifeline-hub/commit/ccbed87a00403da5991ea949267a8131f6a9d0bc))
* **fe:** Kartenwahl pro Einsatz merken (Lage) ([9ea22b7](https://github.com/rubenvitt/lifeline-hub/commit/9ea22b786349ea825fac38b7d51df6566c57f4a9))
* **fe:** Kräfteübersicht-Modul aktiviert mit Verdichtungskopf (LFH-49) ([57e9f65](https://github.com/rubenvitt/lifeline-hub/commit/57e9f65a97722fd3913190bfbe8dd308c52dcd11))
* **fe:** KRITIS-Objekte akkumulieren statt ersetzen (bleiben beim Zoomen/Wechsel sichtbar) (LFH-69) ([286e87e](https://github.com/rubenvitt/lifeline-hub/commit/286e87ef750cb307dbcd8bededd6349709388ef8))
* **fe:** Lade-Spinner je Fachebene in der Sidebar (v.a. KRITIS/Overpass) (LFH-69) ([a502e70](https://github.com/rubenvitt/lifeline-hub/commit/a502e7052c747f97cc7c5702aa2cc762d86dd431))
* **fe:** Lage-Dashboard als Default-Route aktivieren (LFH-47) ([49809a7](https://github.com/rubenvitt/lifeline-hub/commit/49809a7e1903d70b29e2d1b268cce0e705ca67a5))
* **fe:** Lage-Dashboard Page + Kacheln (LFH-47) ([bc5944a](https://github.com/rubenvitt/lifeline-hub/commit/bc5944a4487712d5f6b0e629bd4c13ce7da0477e))
* **fe:** Lagebericht-Detail mit Editor, Freigabe, Fortschreibung (LFH-48) ([db569d4](https://github.com/rubenvitt/lifeline-hub/commit/db569d4089c91843644b287fa0f7463eaa2d73d8))
* **fe:** Lagebericht-Editor Freitextfelder mit autoSize statt fixer Mini-Höhe (LFH-68) ([4cf96d2](https://github.com/rubenvitt/lifeline-hub/commit/4cf96d26f79580bcf844cb74228ab1d699d9678a))
* **fe:** Lagebericht-Typen, Vorlagen-Registry, API-Wrapper (LFH-48) ([ac3b6c8](https://github.com/rubenvitt/lifeline-hub/commit/ac3b6c8ada64a13ad0677032c932b1ef3e68eeda))
* **fe:** Lageberichte-Modul aktiviert + Routing + Live-Listener (LFH-48) ([bc64140](https://github.com/rubenvitt/lifeline-hub/commit/bc64140c9a5ac01aff67e4cbc507c4d6b4b09674))
* **fe:** LageberichtePage Liste + Anlegen-Dialog (LFH-48) ([ccf0176](https://github.com/rubenvitt/lifeline-hub/commit/ccf017679d211ddc5a2fb8226cae7e7b0ec5e858))
* **fe:** Lagebild-Streifen zeigt Patientenzahl (LFH-10) ([10df005](https://github.com/rubenvitt/lifeline-hub/commit/10df005953f8bd45781966837db5744bf04305d6))
* **fe:** Lagekarte verdrahtet Zonen-Layer, Zeichnen, Inspector, Live (L-3) ([3056688](https://github.com/rubenvitt/lifeline-hub/commit/3056688cd8dc4f8c7f8a1db80ed0334a09566b48))
* **fe:** Lagekarte-Modul aktivieren (Registry fertig + Lazy-Route) ([d8d6f45](https://github.com/rubenvitt/lifeline-hub/commit/d8d6f45dab08dd61547edc3fe821df75bf4faeb1))
* **fe:** LagekartePage + Sidebar + Inspector (Verorten, Live, Basemap-Umschalter) ([b274ff1](https://github.com/rubenvitt/lifeline-hub/commit/b274ff19f7fc0ebb2f04d19d4ceb9316628d669e))
* **fe:** Live-Stream invalidiert Personal/Material fürs Meldebild (LFH-49) ([afde4f8](https://github.com/rubenvitt/lifeline-hub/commit/afde4f83604c51135ad4d4e75f550d1d5d290926))
* **fe:** MapLibre Source/Layer je Fachebene (LFH-69) ([6f457bc](https://github.com/rubenvitt/lifeline-hub/commit/6f457bc31994927c772f2b16f3771e79ddf18e36))
* **fe:** maplibre-gl/pmtiles-Deps, lat/lon-Typen, Karte-Config-API ([5f9275b](https://github.com/rubenvitt/lifeline-hub/commit/5f9275b4ad0682e435241ddce79a0d0718fe4cfe))
* **fe:** Markdown in ETB & Lagebericht echt rendern (LFH-67) ([5087167](https://github.com/rubenvitt/lifeline-hub/commit/50871674a7bf86c4c0cd6086702bd659799755f4))
* **fe:** Markdown-Eingabe mit Live-Vorschau (LFH-73) ([ff5cc23](https://github.com/rubenvitt/lifeline-hub/commit/ff5cc23e20eee453e272c9b00c4045c218dc245f))
* **fe:** Marker-Builder (verortet/nicht-verortet) für die Lagekarte ([66a5dd3](https://github.com/rubenvitt/lifeline-hub/commit/66a5dd373934252cc0971a66ea128d71243a5f42))
* **fe:** Material-Mitglieder-Sektion in der Einheiten-Ansicht ([86289d4](https://github.com/rubenvitt/lifeline-hub/commit/86289d4ad8180af1f2d4da9c2026ccd730ec066e))
* **fe:** Material-Typen + API-Module (Stamm + Disposition) ([5e3a64a](https://github.com/rubenvitt/lifeline-hub/commit/5e3a64af9fa2b6b7665e2e2d23b5de28b0de54f7))
* **fe:** Meldebild als Lagebericht übernehmen (LFH-49) ([cd88466](https://github.com/rubenvitt/lifeline-hub/commit/cd8846688c5033c2303a482d10e65e1fd1bc02d6))
* **fe:** moderner Fachebenen-Detail-Panel (antd) statt Popup (LFH-69) ([e59b188](https://github.com/rubenvitt/lifeline-hub/commit/e59b1889c2e9277b09f4996686074309f72922d1))
* **fe:** neuesterLagebericht für Lage-Dashboard (LFH-47) ([4b633b3](https://github.com/rubenvitt/lifeline-hub/commit/4b633b342a6dd8a2cf92e91fa9a73cd1c8d6f6b1))
* **fe:** Online-Sub-Switcher (Select) in der Sidebar (LFH-29) ([9195d4e](https://github.com/rubenvitt/lifeline-hub/commit/9195d4e9054e82e070c9e6bdefa7269582cf65bd))
* **fe:** OnlineStyle-Liste + Raster-Wrap + Attribution-Seam (LFH-29) ([983381b](https://github.com/rubenvitt/lifeline-hub/commit/983381b23674a53dd37ae2e5d77af1f227570ea9))
* **fe:** Page-Verdrahtung Online-Multi-View + Attribution (LFH-29) ([21d4d9a](https://github.com/rubenvitt/lifeline-hub/commit/21d4d9ae6f9161782623dcaf2a59bf273ec37fce))
* **fe:** Patient-Tag im Personen-Drawer (LFH-10) ([6ba5c35](https://github.com/rubenvitt/lifeline-hub/commit/6ba5c356466f6f0d184a87b70262a1c550194048))
* **fe:** Patienten-Tab mit SK-Abschnitten (LFH-10) ([8286702](https://github.com/rubenvitt/lifeline-hub/commit/82867020473731259a3d787996a09ef85037eb8f))
* **fe:** Personal-Typen und API-Module ([0c71b09](https://github.com/rubenvitt/lifeline-hub/commit/0c71b0923629290d377b50aade4b6586d58f5db9))
* **fe:** Personen-API-Client und Typen ([6718804](https://github.com/rubenvitt/lifeline-hub/commit/67188045b4140855a3a704848b5f6d6ad5ad0745))
* **fe:** Personen-Detail-Drawer mit Status, Bearbeiten, Stornieren und Audit-Einsicht ([7766e65](https://github.com/rubenvitt/lifeline-hub/commit/7766e65cd8705f856a35ab675b50c4f5022aee14))
* **fe:** Personen-Modul aktivieren + Komponententests; PROGRESS E-1 erledigt ([a7cd814](https://github.com/rubenvitt/lifeline-hub/commit/a7cd814b0c9ba35d2c0b44074a37f291ee0c0c85))
* **fe:** PersonenPage mit Status-Sichten und Live-Liste ([9bc3418](https://github.com/rubenvitt/lifeline-hub/commit/9bc3418421a82570878fcdd577cdc0c3c51ba8bd))
* **fe:** Polygon-Zentroid + GeoJSON-Parser-Helfer ([b4a866a](https://github.com/rubenvitt/lifeline-hub/commit/b4a866a12a0f07cec20bf5c9bddf407844e368a6))
* **fe:** pure Kräftebild-Aggregation mit Stärkenachweis-Invariante (LFH-49) ([1e13bd2](https://github.com/rubenvitt/lifeline-hub/commit/1e13bd2929e8deccdaacad1c6e7eca8315dca8a5))
* **fe:** reine Platzhalter-Engine fuer ETB-Schnellbausteine (LFH-42) ([471233d](https://github.com/rubenvitt/lifeline-hub/commit/471233d14e8a80dee0d853e6171b72a312d790db))
* **fe:** Schaden-Detail per ?schaden=-Deep-Link (Inspector-Link der Lagekarte) ([49f1ca3](https://github.com/rubenvitt/lifeline-hub/commit/49f1ca36c50be55cf09fa724b54dc0e08587cc64))
* **fe:** Sidebar-Layer + LagekartePage-Verdrahtung für taktische Objekte (Platzieren/Polygon/Live) ([f786127](https://github.com/rubenvitt/lifeline-hub/commit/f786127b58658655ecc080b69270bd52d57a7e53))
* **fe:** SK-Spalte mit Farb-Badge + Lagebild-Zählung über der Tabelle ([160c321](https://github.com/rubenvitt/lifeline-hub/commit/160c32183fb44aa45ac6e152fe33e12dbad59d6f))
* **fe:** SSE-Hooks für Einheiten/Fahrzeuge/Abschnitte ([206d9a0](https://github.com/rubenvitt/lifeline-hub/commit/206d9a00aa531e57f091e016332079ca9b9d58ce))
* **fe:** Stammdaten-Seite mit Einsatz-Stichwort-Pflege ([274e090](https://github.com/rubenvitt/lifeline-hub/commit/274e0908328a3296fc89e6864cd2a8f0e2b636fd))
* **fe:** Stammdaten-Tab Einheitstypen (Admin-CRUD, Soll-Stärke) ([d1d8001](https://github.com/rubenvitt/lifeline-hub/commit/d1d800106d0a0133f9e86a99ed53e9cce7b87a43))
* **fe:** Stammdaten-Tab für DV-102-Org-Default ([2828097](https://github.com/rubenvitt/lifeline-hub/commit/28280976487511b38eb9f761552b5a7823da2d92))
* **fe:** Stammdaten-Tab Material (CRUD/Soft-Delete, Kategorie-AutoComplete) ([758931a](https://github.com/rubenvitt/lifeline-hub/commit/758931a44f724775589d784d91be52bb1f3424ba))
* **fe:** Stammdaten-Tab Personal mit Formular (Qualifikationen, Position, Benutzer-Link) ([1b0a697](https://github.com/rubenvitt/lifeline-hub/commit/1b0a6979c8ce481948953bc2daab89684131b616))
* **fe:** Stammdaten-Tab Personal-Status ([d4f95eb](https://github.com/rubenvitt/lifeline-hub/commit/d4f95ebbb3ea36c3677933415ffd550a218ce57b))
* **fe:** Stammdaten-Tab Qualifikationen ([c1271e1](https://github.com/rubenvitt/lifeline-hub/commit/c1271e157e432f2f6f80656199dbf47c4732ca60))
* **fe:** Stammdaten-Tabs Fahrzeuge + Fahrzeug-Status (Admin-CRUD) ([e8df0ab](https://github.com/rubenvitt/lifeline-hub/commit/e8df0ab388391540d4d35b4b94f0cb9a7c74b8e1))
* **fe:** taktische Marker-Ableitung (Einheit/Fahrzeug/Führung) + erweiterte Nicht-verortet-Liste ([0c707d8](https://github.com/rubenvitt/lifeline-hub/commit/0c707d87602e917d646ed645cbfd86b6cd2b66e3))
* **fe:** Tier-/UHS-/Schaden-Verdichtung (LFH-47) ([a13a568](https://github.com/rubenvitt/lifeline-hub/commit/a13a568179dcdbffe41fd0e44b030986dc05118c))
* **fe:** Tree-Table-Meldebild Abschnitt/Einheit/Mittel (LFH-49) ([3216125](https://github.com/rubenvitt/lifeline-hub/commit/3216125ae885cebbe869026260e215424dcca76a))
* **fe:** Typen Gefahrentyp/Schutzobjekt/Warnstufe/GefahrBewertung (LFH-53) ([0f24aa6](https://github.com/rubenvitt/lifeline-hub/commit/0f24aa6c84ba8cff65a296b7bb0948ed4718f09b))
* **fe:** TZ-Mapping-Modul (Objekt → DV-102-Props) ([91cbf63](https://github.com/rubenvitt/lifeline-hub/commit/91cbf6322846ced84cd670a54e59e662c2499c33))
* **fe:** UHS-Default wählt erste UHS + Header-Switcher statt Vollseiten-Liste ([d46dfce](https://github.com/rubenvitt/lifeline-hub/commit/d46dfce1252c6ee93cf25f16b537e8b0ff51ab0b))
* **fe:** UHS-Default-Einstieg — Redirect in erste aktive UHS statt Liste ([ea6eca0](https://github.com/rubenvitt/lifeline-hub/commit/ea6eca0c6a817ce211edce575c9f886256b1d57f))
* **fe:** UHS-Detail Tabs Material + Bewegungen ([e205b18](https://github.com/rubenvitt/lifeline-hub/commit/e205b1884e796b9fcbbc765c9074c267f671078e))
* **fe:** UHS-Detail-Drawer mit Grundriss-Tab + DnD + Personen-Sidebar ([8359e85](https://github.com/rubenvitt/lifeline-hub/commit/8359e85437c5b6adba8ce88c276918a9950a1149))
* **fe:** UHS-Stream-Hook + Liste + Anlege-Flow ([3d1d0d9](https://github.com/rubenvitt/lifeline-hub/commit/3d1d0d9bbcbe3033a278a142dfb4c8f477905f15))
* **fe:** Unfallhilfsstellen-Modul aktivieren (Status fertig) ([3ff5f53](https://github.com/rubenvitt/lifeline-hub/commit/3ff5f538a5ca314ab4eb0fefa8e090fa94fb54ee))
* **fe:** usePersonenStream-Hook (invalidiert nur die Liste) ([6c62a78](https://github.com/rubenvitt/lifeline-hub/commit/6c62a7867c073aff785af0185f1f8f1f7ed83bf0))
* **fe:** useZonenStream + ZonenInspector (L-3) ([2743eb7](https://github.com/rubenvitt/lifeline-hub/commit/2743eb7835819ea19cf5eb0181d9711b64734a4e))
* **fe:** verdichtePersonen für Lage-Dashboard (LFH-47) ([1e76d18](https://github.com/rubenvitt/lifeline-hub/commit/1e76d182c1caffe2f64263c5e3f91cbfad9638c7))
* **fe:** Verdichtungskopf mit getrennten Status-Achsen (LFH-49) ([dcc1b3a](https://github.com/rubenvitt/lifeline-hub/commit/dcc1b3a933de8390b19e02f16d27951719fcc014))
* **fe:** Vermisstenabgleich-Flow (Verdacht vorschlagen, Bestätigen/Verwerfen) ([54942e0](https://github.com/rubenvitt/lifeline-hub/commit/54942e0cf0c338bed7b05f284b3ad59592b85bdf))
* **fe:** Zonen-Gefahren-Zuordnung im Inspector + Zonen-Badge in der Matrix (LFH-53) ([48a5523](https://github.com/rubenvitt/lifeline-hub/commit/48a5523f26cc9266dc61affd1df7c2022bb33af8))
* **fe:** zonenStil.ts + geo.ts parseGeometry (Polygon+Linie) (L-3) ([6369714](https://github.com/rubenvitt/lifeline-hub/commit/6369714a4e8cdf0a324452c2a2bb412b01332145)), closes [#1677ff](https://github.com/rubenvitt/lifeline-hub/issues/1677ff)
* Frontend in Binary einbetten und mit SPA-Fallback ausliefern ([3a9e2b9](https://github.com/rubenvitt/lifeline-hub/commit/3a9e2b9939de289d10f824b0fbfebccaf5948060))
* **frontend:** API-Client mit Fehlerformat-Parsing und DTO-Typen ([3dd0c2b](https://github.com/rubenvitt/lifeline-hub/commit/3dd0c2be026ed29dde278fc78b703a98c2b4c8a4))
* **frontend:** AppLayout mit Topbar (Nutzer, Rolle, Logout) ([ec61b10](https://github.com/rubenvitt/lifeline-hub/commit/ec61b102f622ebd76c9adf60181e62956d5db413))
* **frontend:** AuthContext mit /me-Bootstrap, Login und Logout ([81cc432](https://github.com/rubenvitt/lifeline-hub/commit/81cc432cbffd2f322b8f04f6f64f5408469a2495))
* **frontend:** Benutzerverwaltung (Admin) – Liste, Anlegen, Deaktivieren ([28c8366](https://github.com/rubenvitt/lifeline-hub/commit/28c8366bb28e9013abe3fe617809137449826427))
* **frontend:** Berichtigungen beidseitig verknüpft und hervorgehoben ([d4c0c17](https://github.com/rubenvitt/lifeline-hub/commit/d4c0c170f01be7656c702bef14031739e72beba4))
* **frontend:** Einsatz abschließen (Einsatzleitung) macht ETB read-only ([a4d6ad6](https://github.com/rubenvitt/lifeline-hub/commit/a4d6ad6260b0ea10df01d38bb7f684fbaaa003d7))
* **frontend:** Einsatz-API und Einsatzauswahl-Seite mit Anlegen ([7362d10](https://github.com/rubenvitt/lifeline-hub/commit/7362d10153ea1d23d621bb8156af7bc8c086b4b0))
* **frontend:** ETB-Such-/Filterleiste (Volltext, Typ, Zeitraum) ([ff8660f](https://github.com/rubenvitt/lifeline-hub/commit/ff8660f703c66f05bb8fbff07422ab48e1ce01d1))
* **frontend:** ETB-Tabelle mit Typ-Farben/⧖ und paginierter EtbPage ([16b7669](https://github.com/rubenvitt/lifeline-hub/commit/16b76699b9ab7c436fb0b7fcd65b13cdf6c1bcb8))
* **frontend:** Funk-Erreichbarkeit im Abschnitts-Detail anzeigen (LFH-86) ([03a7027](https://github.com/rubenvitt/lifeline-hub/commit/03a70278b43138a9d163027d7cdc4dd01bf548c2))
* **frontend:** Funk-Felder im Abschnitts-Formular pflegen (LFH-86) ([558b818](https://github.com/rubenvitt/lifeline-hub/commit/558b818014ce378f30909cc4838d77cf2f968391))
* **frontend:** Funk-Felder in Einsatzabschnitt-Typen (LFH-86) ([c1be737](https://github.com/rubenvitt/lifeline-hub/commit/c1be7376c97aa75881c32030f1b3c2fa59b31007))
* **frontend:** Mitglieder-Verwaltung im Einsatz (Drawer) ([f2c00ab](https://github.com/rubenvitt/lifeline-hub/commit/f2c00abf18a689def84299b3f5410bdf03f62c18))
* **frontend:** Offline-Puffer (IndexedDB) mit Flush bei Reconnect ([147d66b](https://github.com/rubenvitt/lifeline-hub/commit/147d66bd7794b0e9470164bf5f5bcc3d77eed0dc))
* **frontend:** Routing, Login-Seite und Auth-Guard ([202fa44](https://github.com/rubenvitt/lifeline-hub/commit/202fa443ed0b6a81fb9b151262d7237760d851a9))
* **frontend:** Schnellerfassung mit Optionalfeldern und Berichtigung ([f95317f](https://github.com/rubenvitt/lifeline-hub/commit/f95317f0d47d306bf52bd98951ac7a3bc8e9ec32))
* **frontend:** SSE-Live-Hook invalidiert ETB bei neuen Einträgen ([e0a80b3](https://github.com/rubenvitt/lifeline-hub/commit/e0a80b343e0d781f512fe9dbfad97ac9357e77cf))
* **frontend:** Vite/React/antd-Skelett mit Vitest-Smoke-Test und dynamischen Dev-Ports ([d1d3f03](https://github.com/rubenvitt/lifeline-hub/commit/d1d3f032ddd71f7fa379f01d9967a46b247f6759))
* generische Platzhalter-Komponente ([888a97d](https://github.com/rubenvitt/lifeline-hub/commit/888a97d919dff94f27b408f5a0ccb81da971a163))
* **geocoding:** 90-Tage Stale-while-revalidate für Ortsnamen (Server) ([fbd1362](https://github.com/rubenvitt/lifeline-hub/commit/fbd13622aa9ae1b366bf92827e6133c7ff6751ce))
* **geocoding:** Admin-Feld Geocoder-URL in den globalen Einstellungen ([008cd51](https://github.com/rubenvitt/lifeline-hub/commit/008cd514e502838601285cd9801038a59c69f3e8))
* **geocoding:** geocoder_url in Org-Einstellungen (Struct/Load/Save/Validierung) ([7a7aad7](https://github.com/rubenvitt/lifeline-hub/commit/7a7aad7de72ab9e7c32388fd5492da981d763988))
* **geocoding:** GET /api/einsaetze/:id/ort-vorschau liefert Peilung (ortsname noch null) ([4bc1d63](https://github.com/rubenvitt/lifeline-hub/commit/4bc1d63a2e29a865f69f107575e5f01f1d5708f4))
* **geocoding:** Marker-Loader (verortete Einsatz-Marker als Peilungs-Bezug) ([702309d](https://github.com/rubenvitt/lifeline-hub/commit/702309d3b7ed3c8579c2336cb8ed8d46c7a5ce3d))
* **geocoding:** Migration 0071 (geocoding_cache + geocoder_url) + Cache-Repo ([b5c2664](https://github.com/rubenvitt/lifeline-hub/commit/b5c266482148ca624586ce6489c1693a9f2cdf03))
* **geocoding:** ort-vorschau-Route füllt ortsname via Reverse-Geocoding (org-konfigurierbar) ([6a802f0](https://github.com/rubenvitt/lifeline-hub/commit/6a802f0f85cb7fbf4f8b32ca462f9c926c451668))
* **geocoding:** Peilungs-Mathematik (Haversine + 8-Strich-Bearing + nächster Marker) ([ab40c72](https://github.com/rubenvitt/lifeline-hub/commit/ab40c72d6f6f2725524ff16e5738adb15d4e67d1))
* **geocoding:** Reverse-Geocoding-Dienst (Cache→Rate-Limit→HTTP, harter Timeout) ([793f27a](https://github.com/rubenvitt/lifeline-hub/commit/793f27a433c531281c54458e017978a2494d2129))
* GET /api/backup — admin-only Hot-Backup-Download ([9cd9148](https://github.com/rubenvitt/lifeline-hub/commit/9cd91485ae1d71afffad7a7004148e2026c7672f))
* globale Platzhalter-Seiten Stammdaten und Profil ([24ed414](https://github.com/rubenvitt/lifeline-hub/commit/24ed4144f64e707d81eccbdd5200d0fc1b110c63))
* Health-Endpoint liefert 503 bei DB-Ausfall ([d4025f8](https://github.com/rubenvitt/lifeline-hub/commit/d4025f8af08481a249a95b6a855c2e11c1c472f5))
* IconRail fuer Kategorie-Navigation ([c01a75f](https://github.com/rubenvitt/lifeline-hub/commit/c01a75feb5a5bc5ec254a080fe1ecc6912e63c71))
* implement LFH-334 operational feedback ([fc34354](https://github.com/rubenvitt/lifeline-hub/commit/fc343545526072b909635c7469f360dd970eba7f))
* **komm:** Richtungskennzeichnung intern/extern an Meldung & Auftrag (LFH-87) ([3daf866](https://github.com/rubenvitt/lifeline-hub/commit/3daf8666ef7cd123d236cb87288a1a7fdd65eaf9))
* **kommunikation:** geteilte UI-Primitive + Aufträge als Template (LFH-112) ([373a99f](https://github.com/rubenvitt/lifeline-hub/commit/373a99fcb4db8f87598a4cf4342da2bed8102d07))
* **kommunikation:** Migration geteilte Zustellung/Status-Tabellen (LFH-84) ([a461e1e](https://github.com/rubenvitt/lifeline-hub/commit/a461e1ecab8904d261092c1bc62c8bd3f98ff823))
* **kommunikation:** Modul-Skelett, Enums + Vokabular-Re-Exports (LFH-84) ([a3f45f8](https://github.com/rubenvitt/lifeline-hub/commit/a3f45f8529f307ff9b3196a6e7ce4697e37523eb))
* **kommunikation:** OBJEKT_AUFTRAG-Konstante für Aufträge (LFH-52) ([fc9f54a](https://github.com/rubenvitt/lifeline-hub/commit/fc9f54a277224087b00c9cec33e09aa18bf839dc))
* **kommunikation:** Repo quittiere/setze_vollzug/zustellung + Isolationstests (LFH-84) ([7430922](https://github.com/rubenvitt/lifeline-hub/commit/7430922a02e94c640c0923311764b105989cd30c))
* **koordinaten:** Anzeige-Konvention bezieht System-Override ein ([7faaa4a](https://github.com/rubenvitt/lifeline-hub/commit/7faaa4a2177f46938d787e6376b6c7d1672c676c))
* **koordinaten:** Backend-Whitelist um dms/gk erweitern ([0454853](https://github.com/rubenvitt/lifeline-hub/commit/0454853205ec2584b089cbe614e4db588b5b6724))
* **koordinaten:** debounced useOrtVorschau-Hook + API-Client ([e42d86a](https://github.com/rubenvitt/lifeline-hub/commit/e42d86a451aab09946b7f4fea559ac4013bf147d))
* **koordinaten:** dms/gk in Org- und Einsatz-Einstellungen wählbar ([003db77](https://github.com/rubenvitt/lifeline-hub/commit/003db77a302ea30572ebbb03a67dfbd6216ebb3e))
* **koordinaten:** EinsatzdatenPage Anzeige+Eingabe formatbewusst (Pilot) ([85eb4d2](https://github.com/rubenvitt/lifeline-hub/commit/85eb4d23032db00555665df95736cce94c6a5521))
* **koordinaten:** format.ts delegiert an Seam, deckt dms/gk ab ([a6ee833](https://github.com/rubenvitt/lifeline-hub/commit/a6ee8339be806cf766e777cff3b937f47f947951))
* **koordinaten:** formatiere/parse-Seam + WGS84-dezimal ([3d235f2](https://github.com/rubenvitt/lifeline-hub/commit/3d235f248d6c6a04e3360a9466b9703d123bb6c5))
* **koordinaten:** Gauß-Krüger via proj4 (EPSG:31466-31469) ([ec02157](https://github.com/rubenvitt/lifeline-hub/commit/ec02157c50cd2ae3577e8d896a3824416982964f))
* **koordinaten:** globaler session-sticky System-Override ([018b35f](https://github.com/rubenvitt/lifeline-hub/commit/018b35f26fb97139728f204f05e4e4d699c48a2e))
* **koordinaten:** KoordinatenAnzeige (Output-Komponente mit Ort-Zeile) ([82150a0](https://github.com/rubenvitt/lifeline-hub/commit/82150a0d307f5342c9cd17323c37e8f6bcedc27f))
* **koordinaten:** KoordinatenEingabe-Widget (Textfeld + Umschalter) ([21715f0](https://github.com/rubenvitt/lifeline-hub/commit/21715f07a56d204bb7b7cdb42b23354cda9d0773))
* **koordinaten:** Lagekarte-Sidebar formatbewusste Eingabe ([690798d](https://github.com/rubenvitt/lifeline-hub/commit/690798de72ba30e686b270295bbe2bc0174c89e5))
* **koordinaten:** LagemeldungenPage-Anzeige formatbewusst ([50a5436](https://github.com/rubenvitt/lifeline-hub/commit/50a543616333978313aed4132bc307bbee5ae3af))
* **koordinaten:** LagerelevantModal-Verortung formatbewusst ([7c83009](https://github.com/rubenvitt/lifeline-hub/commit/7c830091ba4f4b94fc3b1bc9caf56397cf871260))
* **koordinaten:** MGRS via mgrs-Paket (beide Richtungen) ([b676502](https://github.com/rubenvitt/lifeline-hub/commit/b676502a2277fbf141dc0dccd9a3626fb0c364dd))
* **koordinaten:** Ort-Anzeige in EinsatzdatenPage-Detail, Inspector, Lagemeldungen-Liste ([b9dce72](https://github.com/rubenvitt/lifeline-hub/commit/b9dce724237548ec6790e40b5e42f8910a11db45))
* **koordinaten:** Ort-Vorschau in Lagekarte-Sidebar + Lagerelevant-Modal ([c05fd68](https://github.com/rubenvitt/lifeline-hub/commit/c05fd68fe8ada8768269c30a583db2fd7690d24a))
* **koordinaten:** persistenter idb-Ortsnamen-Store (ortCache) ([971a9d7](https://github.com/rubenvitt/lifeline-hub/commit/971a9d70a4dfc1ed902dd9bac06d1d738d67f754))
* **koordinaten:** proj4 + mgrs Deps + GK-Bootstrap (EPSG:31466-31469) ([fdb9b15](https://github.com/rubenvitt/lifeline-hub/commit/fdb9b1598f407b0e6045b283f3b702d7605f8d5f))
* **koordinaten:** sekundäre Ort-Zeile in KoordinatenEingabe + Einsatzort-Verdrahtung ([07db4df](https://github.com/rubenvitt/lifeline-hub/commit/07db4df02bb12f0b14890ff0d36ed68b3b671314))
* **koordinaten:** useOrtVorschau persistiert Ortsname + Peilung bleibt live ([fb35c3e](https://github.com/rubenvitt/lifeline-hub/commit/fb35c3e60eb0f240e8a58693cd28fdaa1c62be82))
* **koordinaten:** UTM via proj4 (beide Richtungen) ([499375b](https://github.com/rubenvitt/lifeline-hub/commit/499375bdb0a2082e7a3a4c570b97e01bea71a80d))
* **koordinaten:** WGS84-DMS formatiere/parse ([0641e1d](https://github.com/rubenvitt/lifeline-hub/commit/0641e1d4ed2dd92bdc4a86a96f37fac5b0facd5d))
* **lagekarte:** Inspector-Deeplinks über zentralen markerToUrl-Adapter (LFH-25, ③a) ([adaf0b8](https://github.com/rubenvitt/lifeline-hub/commit/adaf0b885a3a440291d2c0a463d8fcf1d3c2ba8b))
* **lage:** lage_zone-Modul (DTO, Katalog-Helfer, CRUD-Repo) (L-3) ([16ba045](https://github.com/rubenvitt/lifeline-hub/commit/16ba045f6d1b393a56892f48c20af06bc3259be2))
* **lage:** Migration lage_zone-Tabelle (L-3) ([e02e526](https://github.com/rubenvitt/lifeline-hub/commit/e02e526f6f1925c26aa2d33fbc385521d5f2a907))
* **lage:** zonen-Routen (CRUD, ETB, SSE-Kanal lage_zone) (L-3) ([cb29675](https://github.com/rubenvitt/lifeline-hub/commit/cb296751cc068cf56775b457a5cefe0ee9d85540))
* Lese-Policy (fordere_lesezugriff/ist_hoehere_berechtigung) und Einsätze-Übersicht abschließen ([3351837](https://github.com/rubenvitt/lifeline-hub/commit/335183711162a7c31c661145c4ef21f4e0c1e41e))
* **lfh-107:** Einsatzabschnitte-Ansicht auf Überblick-zuerst umbauen ([c2edb75](https://github.com/rubenvitt/lifeline-hub/commit/c2edb7529ef10a8779f7b0946b072aaee656a0b3))
* **lfh-108:** Funk-/Kommunikationsdaten auch an der Einheit ([1b6ee20](https://github.com/rubenvitt/lifeline-hub/commit/1b6ee208b720dd5b26ecba32d5cf01801e60a5d8))
* **lfh-110:** Buchstabieralphabet als Eingabehilfe beim ETB-Erfassen ([5e38cc0](https://github.com/rubenvitt/lifeline-hub/commit/5e38cc05eb79bb4a1ac53b3284efc019614b5f29))
* **lfh-114:** ClamAV-Upload-Virenscan (clamd) hinter Feature-Gate ([ad8545f](https://github.com/rubenvitt/lifeline-hub/commit/ad8545f35e03b98e972d8e5043a227fc2c1afd1f))
* **lfh-118:** AlarmZentrale — Erinnerungs-/Auftrags-Toasts, Desktop-Notification, globaler Mute ([b55eaae](https://github.com/rubenvitt/lifeline-hub/commit/b55eaae806eff5a46ce0149fb7185f60970e3b99))
* **lfh-118:** Auftrags-Quittierfrist über anlegen_aus_frist/schliesse_offene_auto verdrahten ([ab9aaa5](https://github.com/rubenvitt/lifeline-hub/commit/ab9aaa5e78d2f8046ac44f34c9523247b3e680d9))
* **lfh-118:** Desktop-Notification-Helper (Hintergrund-Tab + Permission-Gate) ([763d59b](https://github.com/rubenvitt/lifeline-hub/commit/763d59b490ef413b7a5d85ee92017c130e63bfde))
* **lfh-118:** erinnerung-SSE-Payload um bezug_typ-Diskriminator + IDs anreichern ([6bcac78](https://github.com/rubenvitt/lifeline-hub/commit/6bcac786106023afe5029e0f8a85dd5555ceca76))
* **lfh-118:** erinnerung-SSE-Side-Effect — abgestufter Alarm + auftraege-Invalidierung, Meldungs-Doppel-Alarm-Guard ([4b51e16](https://github.com/rubenvitt/lifeline-hub/commit/4b51e167c1a47dcc274ad842dba358acdedf44c0))
* **lfh-118:** erinnerungenPfad-Deeplink-Builder ([5690fee](https://github.com/rubenvitt/lifeline-hub/commit/5690fee25a9bc29175f0db2770c74f58da495f08))
* **lfh-120:** 29 Orphan-Union-Enums als utoipa-Schema-Anker (Task 1b) ([126cb08](https://github.com/rubenvitt/lifeline-hub/commit/126cb08bf2f3129c86537dd06265419cec7ca6c1))
* **lfh-120:** OpenApi-Doc (135 Schemas) + committete openapi.json + types.generated.ts (Task 3) ([a00c3ec](https://github.com/rubenvitt/lifeline-hub/commit/a00c3ec2b41a358a63669a6714b0beec769982c4))
* **lfh-120:** ToSchema + value_type-Overrides auf alle Response-Structs (Task 2) ([c5e825b](https://github.com/rubenvitt/lifeline-hub/commit/c5e825b40c2dae0cd99d657ba45bd4e7641dced6))
* **lfh-120:** Typ-Drift-Gate-Skript + CLAUDE.md-Doku (Task 5) ([9c7f2f3](https://github.com/rubenvitt/lifeline-hub/commit/9c7f2f308a818af0a027844daeb292bf45895324))
* **lfh-120:** types.ts als Re-Export-Barrel über generierte Typen (Task 4) ([9d7f875](https://github.com/rubenvitt/lifeline-hub/commit/9d7f875b2877a9e2d5b3e414a91d50ba36ff1999))
* **lfh-139:** Personalseite zeigt zugeordnetes Fahrzeug + Einheit je Kraft ([cac9013](https://github.com/rubenvitt/lifeline-hub/commit/cac90138707283b5be5ee784f527ede11a416730))
* **lfh-141:** Zeiten app-weit in taktischer Schreibweise ([8ec9e52](https://github.com/rubenvitt/lifeline-hub/commit/8ec9e52bf5152b6029880bb023f7aabe85d7db17))
* **lfh-145:** KartenHandle.zoneAbschliessen/abschnittAbschliessen (delegiert an zeichnen) ([d2ac0bd](https://github.com/rubenvitt/lifeline-hub/commit/d2ac0bd404fc9704d851efcdfd8b9440c2458b0e))
* **lfh-145:** zeichnen.ts – Cleanup bis Ende aufschieben, abschliessen() (native Enter-Finish) ([55d4a1b](https://github.com/rubenvitt/lifeline-hub/commit/55d4a1b1ee39a66161900fda01266ae4f43f890b))
* **lfh-145:** ZeichnenSteuerung-Overlay (Abschließen/Abbrechen, Speichern/Verwerfen) ([64dbf18](https://github.com/rubenvitt/lifeline-hub/commit/64dbf18e9281a4701f2d49503228a3c3ebff8e47))
* **lfh-145:** Zonen-Zeichnen mit Abschluss-Overlay + Speicher-Bestätigung (Persistenz erst nach Bestätigung) ([2cf40f3](https://github.com/rubenvitt/lifeline-hub/commit/2cf40f312be9b29d60e5a30cb2159efba55f2e0b))
* **lfh-146:** Fläche/Umfang/Länge + Metadaten für Gebiete/Layer auf der Lagekarte ([dd2cc05](https://github.com/rubenvitt/lifeline-hub/commit/dd2cc0504673c3b0bfdbb4780bde5aea1585e75f))
* **lfh-151:** Tiere/Schäden von der Personen-Detailseite zuweisen + lösen ([7700ce9](https://github.com/rubenvitt/lifeline-hub/commit/7700ce9253447d6990af555595385c3757d4ea3e))
* **lfh-152:** UHS-Zuweisung von der Personen-Detailseite (Gegenrichtung zum Grundriss) ([3c342cd](https://github.com/rubenvitt/lifeline-hub/commit/3c342cdb6fbaccdbc1b37ac9e8b21ca014dc0229))
* **lfh-155:** Reverse-Deeplink GefahrenPage ↔ Lagekarte ([3fa707c](https://github.com/rubenvitt/lifeline-hub/commit/3fa707cb8eaca3fe660fb61d4348b91883092f3c))
* **lfh-159:** antd 5.29 → 6.4.5 + @ant-design/icons 6 Migration ([24bee67](https://github.com/rubenvitt/lifeline-hub/commit/24bee67bcc637e1b1a1320db0c084ac9117635f7))
* **lfh-170:** DV-102-Picker + Editor + Sidebar-Einstieg (Etappe 4/4) ([e0bc180](https://github.com/rubenvitt/lifeline-hub/commit/e0bc180f140ceab62d08e520a6f0da98bb0e99fa))
* **lfh-170:** FE-Datenpfad + Rendering für freie Zeichen (Etappe 2/4) ([f926652](https://github.com/rubenvitt/lifeline-hub/commit/f92665293ca88432faff0e805944b45c1cc59f16))
* **lfh-170:** freies_zeichen Backend-Entität (Etappe 1/4) ([e33c256](https://github.com/rubenvitt/lifeline-hub/commit/e33c25638040cbb4d0323f8b8e22f3f74bd60470))
* **lfh-170:** Platzier-FSM für freie Zeichen (Etappe 3/4) ([0bfde07](https://github.com/rubenvitt/lifeline-hub/commit/0bfde07357eb666acdca2332d2388c02ba19a669))
* **lfh-171:** Fahrzeug-Zeichen aus Fahrzeugtyp/OPTA/Träger ableiten ([ea52d0e](https://github.com/rubenvitt/lifeline-hub/commit/ea52d0ebd2399fd54a822ad433e9e83fb29d69b0))
* **lfh-172:** Personal-Zeichen aus Funktion differenzieren (reduzierter Scope) ([2012c12](https://github.com/rubenvitt/lifeline-hub/commit/2012c1255568d09eeeaf22df0d2b5e7394db13a8))
* **lfh-173:** baueMarkerFc/baueEinsatzortFc — Marker als GeoJSON-FeatureCollection ([1fa3a59](https://github.com/rubenvitt/lifeline-hub/commit/1fa3a596896b30788035896db5731077b05e4714))
* **lfh-173:** Marker in die setStyle-Re-Anlage-Sequenz einhängen ([382e107](https://github.com/rubenvitt/lifeline-hub/commit/382e1074cb2c39aa05708c4ebaa4f9ebacf8818f))
* **lfh-173:** Marker-Rendering von DOM-Markern auf GeoJSON-Layer + Clustering ([bc89053](https://github.com/rubenvitt/lifeline-hub/commit/bc89053f7d41fee7d3b4dd423a6ab858aadd686e))
* **lfh-173:** moderne Cluster als DOM-Donut-Marker (Zusammensetzung + Tiefe) ([a3bbc25](https://github.com/rubenvitt/lifeline-hub/commit/a3bbc25ba47ae434d609c062a585886462b2d10d))
* **lfh-173:** sorgeFuerMarkerLayer — Cluster-Source + circle/symbol-Layer ([e4cf124](https://github.com/rubenvitt/lifeline-hub/commit/e4cf1249bfdc99ddde800f77cddcefc4cee4b4ee))
* **lfh-173:** tzIconKey — deterministischer Image-Key für taktische Zeichen ([b6167b8](https://github.com/rubenvitt/lifeline-hub/commit/b6167b89242d9c95b172c70951ab9623f41aa4cb))
* **lfh-175:** baueSpiderFc — Leaf- + Beinchen-FCs via injiziertem Projektor ([3175c34](https://github.com/rubenvitt/lifeline-hub/commit/3175c34f4791316c69b3b88f81070637e154e696))
* **lfh-175:** pure Spider-Anordnung (Kreis/Spirale, Pixel-Offsets) ([bb3d9ec](https://github.com/rubenvitt/lifeline-hub/commit/bb3d9ecdb89a643593b2deddfc161b840b1a66bb))
* **lfh-175:** Spider-Controller — Donut-Klick fächert auf, Einklappen + Race-Guard ([e98e54b](https://github.com/rubenvitt/lifeline-hub/commit/e98e54bab98730dda24e87780307913316277643))
* **lfh-175:** Spider-Sources/Layer + geteilte Paint-Configs + setzeSpiderDaten ([1bc3c97](https://github.com/rubenvitt/lifeline-hub/commit/1bc3c970eaba5c02521df450f020ffe35c985b47))
* **lfh-179:** Karten-Registry DB-gestützt — Routen lesen DB, Admin-CRUD, ENV raus ([a46a261](https://github.com/rubenvitt/lifeline-hub/commit/a46a26164379ebb7c9b9819ba98b0d2f59f55492))
* **lfh-180:** Online-Quellen-Verwaltung im Admin-UI (/admin/karten) ([d173c20](https://github.com/rubenvitt/lifeline-hub/commit/d173c2057c685956986f24c023ab6cd9e5e35808))
* **lfh-181:** Download-Fortschrittsbalken + Logging, lädt-Tag-Fix ([62016d6](https://github.com/rubenvitt/lifeline-hub/commit/62016d66d411bc151e70d539a58ef5218e610506))
* **lfh-181:** erste fertige Offline-Karte automatisch als Basemap aktivieren ([6266c53](https://github.com/rubenvitt/lifeline-hub/commit/6266c5384cdf73cbdcbc08c90784bb986586ba0a))
* **lfh-181:** Offline-Karten-Manager — In-App-Download von PMTiles ([0c5f6d5](https://github.com/rubenvitt/lifeline-hub/commit/0c5f6d55b4293f84d3f5741b02785c9ade523c30))
* **lfh-181:** Update-Erkennung + Datenstand in der Offline-Karten-Admin-UI ([1590c51](https://github.com/rubenvitt/lifeline-hub/commit/1590c5126b59f575cfd5c4fa233852df5dc85b8a))
* **lfh-182:** /config-Rewrite auf relative Proxy-URLs + url-Maskierung ([9dc03b4](https://github.com/rubenvitt/lifeline-hub/commit/9dc03b4457a0c9d8c97c9537ffc2a98e009bf56b))
* **lfh-182:** Admin-Proxy-Schalter + Vektor-Style-URL-Absolutierung ([12236ee](https://github.com/rubenvitt/lifeline-hub/commit/12236ee7d2c0f564813cfdf7eb74f32e75ad051f))
* **lfh-182:** hole_asset mit Byte-Cap + Header-Hygiene (Loopback-getestet) ([97111d5](https://github.com/rubenvitt/lifeline-hub/commit/97111d5fae77ae98c3fe1413ccaa087494737073))
* **lfh-182:** hole_style/hole_tilejson fetch+rewrite+slots, fail-closed ([025341c](https://github.com/rubenvitt/lifeline-hub/commit/025341c03831065ac8f34bb6a9badb6e83baa7fc))
* **lfh-182:** Migration + proxy-Flag durch Repo/CRUD + Slot-Map + Validierung ([339c791](https://github.com/rubenvitt/lifeline-hub/commit/339c791874ea6180fc92bb8e975d278cc55f5064))
* **lfh-182:** pinnender SSRF-Resolver + proxy_client; redirect-policy geteilt ([c3c192a](https://github.com/rubenvitt/lifeline-hub/commit/c3c192a340028fe9e569817b5ee190beb3e8f836))
* **lfh-182:** Proxy-Endpunkte (style/raster/tile/tilejson/sprite/glyphs) + Routen ([e56e3ba](https://github.com/rubenvitt/lifeline-hub/commit/e56e3ba794ddd87ffb87c35d83ffd990026b76d7))
* **lfh-182:** proxy.rs URL-Bauer/Substitution/Validatoren (rein) ([daf8780](https://github.com/rubenvitt/lifeline-hub/commit/daf8780c6592c4fdcbc0d24b221fc5b81fc2e981))
* **lfh-182:** Rewrite-Walker (strukturell+neutralize) + TileJSON + contains_secret ([c86f4ea](https://github.com/rubenvitt/lifeline-hub/commit/c86f4eaca5671d81db7eeacd62df177455a2bea0))
* **lfh-183:** One-Click-Update (Swap neu<->alt, Aktiv-Status vererbt) + Katalog-Hash in der Offline-Karten-Antwort ([b82dba1](https://github.com/rubenvitt/lifeline-hub/commit/b82dba1435d35c729a9a16d1d6e19273c2e8d400))
* **lfh-183:** optionales sha256 im Offline-Katalog-Eintrag und Download-Body ([e6382a1](https://github.com/rubenvitt/lifeline-hub/commit/e6382a1d33fef2c8a490d95717e904dc9d498765))
* **lfh-183:** SHA256-Pin beim Offline-Download verifizieren (HashMismatch) ([4c979da](https://github.com/rubenvitt/lifeline-hub/commit/4c979da97a13e85eb12d252e3302b1d197aef635))
* **lfh-183:** sha256-Pin in beide Download-Pfade + One-Click-Update (ersetzt_karte_id) ([3d8a1be](https://github.com/rubenvitt/lifeline-hub/commit/3d8a1be49d178e05955c8be37ce14d60483eab84))
* **lfh-185:** Offline-Raster-Support (format-Feld, Content-Type-Branch, Frontend-Raster-Style) ([e213e0f](https://github.com/rubenvitt/lifeline-hub/commit/e213e0fbe90326d78d66692f5ae4af1ff78af35e))
* **lfh-187:** Download-Härtung — DNS-Pinning (B1) + Max-Size/Platz-Guards (B2) ([60c5bf5](https://github.com/rubenvitt/lifeline-hub/commit/60c5bf5c02b61306b1447b4b4ac1047a950814cc))
* **lfh-187:** Frontend-Anbindung In-Place-Hot-Swap (B3) — „Neu laden" für die aktive Karte ([1ca6328](https://github.com/rubenvitt/lifeline-hub/commit/1ca6328b4d7cccccf3da789a217091eab51e9e6a))
* **lfh-187:** In-Place-Hot-Swap der aktiven Offline-Karte (B3) ([b5b330e](https://github.com/rubenvitt/lifeline-hub/commit/b5b330ea106ad93ff70e790539c762e11c7a2f89))
* **lfh-188/199:** alle Bundesländer + Nachbarländer im Katalog, mehrere Regionen gemeinsam anzeigen ([f727e1b](https://github.com/rubenvitt/lifeline-hub/commit/f727e1b94cfd36dd8a4f0542bc28019e8f0a3158))
* **lfh-190:** Frontend — Proxy-Switch default-an + ToS-Hinweis ([8004343](https://github.com/rubenvitt/lifeline-hub/commit/8004343cf9e5a23173e6c9581a7b4795a221c685))
* **lfh-190:** Proxy default-an auf API-Ebene (serde-Default true) ([5a93aad](https://github.com/rubenvitt/lifeline-hub/commit/5a93aad2225e4d12d2a0e7260ad84666f970f75a))
* **lfh-190:** Proxy-Asset-Handler nutzt den Tile-Cache ([84848d4](https://github.com/rubenvitt/lifeline-hub/commit/84848d456dfd8552e3c8386fcb7313681d552d3d))
* **lfh-190:** Tile-Cache-Modul (separate DB, Cache-Control/ETag, LRU) ([df2ea32](https://github.com/rubenvitt/lifeline-hub/commit/df2ea325fcb34c4b5ac99b666a9330b9abc7ebc0))
* **lfh-192:** beschrifteter Protomaps-Online-Style (Labels + öffentliche Glyphs) ([191698e](https://github.com/rubenvitt/lifeline-hub/commit/191698ecb0fc06da1ec55695b6f10eafa6d0615b))
* **lfh-192:** OnlineStyleTyp::Protomaps + config liefert proxied TileJSON-URL ([645865c](https://github.com/rubenvitt/lifeline-hub/commit/645865c93c7c8e821dd959fe6c4aef1258f7f6c1))
* **lfh-192:** Quellen-Formular Typ Protomaps (proxy erzwungen) ([6372c00](https://github.com/rubenvitt/lifeline-hub/commit/6372c00b0bb3bc43b98fc861e0c4ed716b8d2871))
* **lfh-192:** slot-loser TileJSON-Proxy-Entry + proxy-Zwang für protomaps ([bd5fcb8](https://github.com/rubenvitt/lifeline-hub/commit/bd5fcb80f193dfc3fe2f625b7b5eab70d129d54b))
* **lfh-195:** Config offline_*-Vertrag + Tile-URL; Download-Datei .mbtiles ([20dd744](https://github.com/rubenvitt/lifeline-hub/commit/20dd7447b284106bd8330afa42b4e51ebf8fbb26))
* **lfh-195:** eingebettete Offline-Glyphs/Sprite ausliefern ([9246684](https://github.com/rubenvitt/lifeline-hub/commit/92466840721a474527c15a73d3e125d2055d5952))
* **lfh-195:** Frontend KarteServerConfig offline_*-Vertrag ([fe95b38](https://github.com/rubenvitt/lifeline-hub/commit/fe95b38ec4de0da29a7073af6ee50b1d4976a373))
* **lfh-195:** Frontend Offline-Style Shortbread + lokale Labels ([0e7d9f9](https://github.com/rubenvitt/lifeline-hub/commit/0e7d9f9a8add77e035a9c61e0dbc153fad1061a4))
* **lfh-195:** karten-build — Gerüst für bau-zeitigen Shortbread-MBTiles-Build (Docker/Planetiler) ([94d0f1d](https://github.com/rubenvitt/lifeline-hub/commit/94d0f1d07ca66078afa2ce15273d88c82adb0466))
* **lfh-195:** MBTiles-Leser mit TMS-Y-Flip (SQLite) ([b4921be](https://github.com/rubenvitt/lifeline-hub/commit/b4921be474cb0e61acd3a26d0387ed3316db771f))
* **lfh-195:** Offline-Katalog auf Shortbread-DE (Eigenbau) + kachel_schema-Default shortbread ([a277e31](https://github.com/rubenvitt/lifeline-hub/commit/a277e3107cbe7caae924a60d7b6cc0ebaa0016f3))
* **lfh-195:** Offline-Tile-Endpoint aus MBTiles (gzip, NO_CONTENT bei Loch) ([71c3a41](https://github.com/rubenvitt/lifeline-hub/commit/71c3a4131d275bc8bb19d6a0401990281157a6ca))
* **lfh-196:** Migration 0079 — Online-typ-CHECK ohne protomaps ([83f440c](https://github.com/rubenvitt/lifeline-hub/commit/83f440c9a0da4a63891415831e23b6c507b8fa73))
* **lfh-197:** karten-lokale Theme-Wahl (Auto/Hell/Dunkel) + vollständige Shortbread-Layer ([3c069e5](https://github.com/rubenvitt/lifeline-hub/commit/3c069e5ae8bd581d654ed667954cc4bc5b2e6db7))
* **lfh-197:** Offline-Karten-Assets echt — OFL-Glyphs + CC0-Sprite via gen-assets.sh (Slice) ([eb0a540](https://github.com/rubenvitt/lifeline-hub/commit/eb0a540ff5cc9a14b7650b507c143f241b0a330d))
* **lfh-199:** gruppierter Regions-Picker + sprechender Einstieg (Frontend) ([56a87d7](https://github.com/rubenvitt/lifeline-hub/commit/56a87d75839ddff1f9e2ea6153297e6a37e3c510))
* **lfh-199:** kuratierte Regions-Platzhalter im Offline-Katalog (~6 Einträge, gruppiert) ([434ee0c](https://github.com/rubenvitt/lifeline-hub/commit/434ee0c5c9c8ea50a4bd335d3162b2ee25ee3b4a))
* **lfh-199:** lokaler Region-Import (gebaute MBTiles ohne Hosting übernehmen) ([5abf2c0](https://github.com/rubenvitt/lifeline-hub/commit/5abf2c073ea3a20d6626bfac85e226900552a5b1))
* **lfh-199:** merge_offline_katalog + gruppe-Feld (Hybrid-Katalog, override per name) ([94a9d68](https://github.com/rubenvitt/lifeline-hub/commit/94a9d6849707fd70abc504d9bff151b12fae2af8))
* **lfh-199:** Remote-Manifest-Fetch + prozessweiter Cache, Handler auf Effektiv-Katalog ([f9c74fb](https://github.com/rubenvitt/lifeline-hub/commit/f9c74fb7877ec4614910a2d3f7e281d74a136384))
* **lfh-201:** /builds-API (Bearer-Auth, enqueue-only Trigger, Status) ([235ba5b](https://github.com/rubenvitt/lifeline-hub/commit/235ba5b8f3961a90a58b8eec68666e9f40c0dbf9))
* **lfh-201:** BuildRunner-Trait + build_region (PathBuf, validate→gestreamter Upload) ([7eceeeb](https://github.com/rubenvitt/lifeline-hub/commit/7eceeebe08c78b6ceaf2278df6800c66b43e756f))
* **lfh-201:** Download-Katalog zeigt nur lieferbare Regionen (keine ungebauten Platzhalter) ([7f6753b](https://github.com/rubenvitt/lifeline-hub/commit/7f6753b49a523abf157d5cf8ee335703641db939))
* **lfh-201:** fahre_build (volles atomares Manifest) + Startup-Seed ([6bc7ee2](https://github.com/rubenvitt/lifeline-hub/commit/6bc7ee2da90e675855c615cd3da2ee0d2aa32ee0))
* **lfh-201:** fixer Region-Satz (einzelne Geofabrik-Extrakte, kein DACH-Kombi) ([a68a0ce](https://github.com/rubenvitt/lifeline-hub/commit/a68a0ce70555299d14df05b13532c6d6d0f022bb))
* **lfh-201:** Job-Registry (FIFO-Queue, naechster_queued, Ein-Build-Guard) ([aa63b33](https://github.com/rubenvitt/lifeline-hub/commit/aa63b33377477e23850c032dd3e68c0ade8e9e16))
* **lfh-201:** karten-service-Skelett (Config, /healthz, lib) ([2e71a8e](https://github.com/rubenvitt/lifeline-hub/commit/2e71a8ee41610642c3e84252f546e85d3569bf96))
* **lfh-201:** MakeRunner (make -C karten-build, gestreamter sha256, bounds) ([b5d2c77](https://github.com/rubenvitt/lifeline-hub/commit/b5d2c77267fc25cc9296d6b6dd357e23a12d6e3f))
* **lfh-201:** Manifest-Generator + Seed-Parser (datierte URL, vollständig gepinnt) ([83973ef](https://github.com/rubenvitt/lifeline-hub/commit/83973efdea08f1b17105398435c7eab3f9f50f1b))
* **lfh-201:** OFFLINE_KATALOG_MANIFEST_URL per ENV überschreibbar ([5bbe481](https://github.com/rubenvitt/lifeline-hub/commit/5bbe481fc3b92d662498e48383c85441fb7e78d9))
* **lfh-201:** opt-in Dev-Flag LIFELINE_DOWNLOAD_ALLOW_LOOPBACK (Offline-Download von Loopback) ([f63dacc](https://github.com/rubenvitt/lifeline-hub/commit/f63dacc1e5f50b371379b97e90026f000c0e5af1))
* **lfh-201:** Post-Build-Bounds-Validierung (Falschregion-Schutz) ([4e7e7bd](https://github.com/rubenvitt/lifeline-hub/commit/4e7e7bd4d1adc9b4f679615f21e14aacc82d3c69))
* **lfh-201:** serieller Build-Worker (Queue-Drain) + Cron-Scheduler ([5c1d124](https://github.com/rubenvitt/lifeline-hub/commit/5c1d1240c0272e0cbb138b1b6f91c1519a09a48a))
* **lfh-201:** serve/build-CLI (Seed+Worker+Scheduler) + Bremen-Smoke (ignored) ([245b589](https://github.com/rubenvitt/lifeline-hub/commit/245b589edbaafab19d9cb5b3b2e04f91f6cdafd6))
* **lfh-201:** Storage-Trait (put_datei gestreamt/put_bytes/get_bytes) + Fake + S3 ([6a97a5e](https://github.com/rubenvitt/lifeline-hub/commit/6a97a5ede9fd2254e2580319d61c09ef4eb313de))
* **lfh-203:** Admin-UI Region-Bau (Picker + Status-Spiegelung, feature-gated) ([f309cea](https://github.com/rubenvitt/lifeline-hub/commit/f309ceaa9432a539e214a6965e033136dc5bdab3))
* **lfh-203:** Config+AppState für karten-service (URL/Token) + karten_bau_verfuegbar-Flag ([4893267](https://github.com/rubenvitt/lifeline-hub/commit/48932675d0995b51dc945bbbfc66e4ccd4c8ed11))
* **lfh-203:** Frontend-API-Seam für Region-Bau (Trigger/Status/Regionen) ([6d13a85](https://github.com/rubenvitt/lifeline-hub/commit/6d13a85e57cb65f0c99f70557a48eb015de31924))
* **lfh-203:** GET /regions am karten-service (baubare Regionen fürs UI) ([4699631](https://github.com/rubenvitt/lifeline-hub/commit/4699631d628aac1e906afc66fe045a447ff83792))
* **lfh-203:** Katalog-Nachzug (kein unbaubares DACH; Regionen dynamisch übers Manifest) ([78a1576](https://github.com/rubenvitt/lifeline-hub/commit/78a15763ec74719a38cc82b953e79805bc9bb360))
* **lfh-203:** Proxy GET /baubare-regionen + /bau-status → karten-service ([b97510b](https://github.com/rubenvitt/lifeline-hub/commit/b97510b6b3d14c92179b730ed7550c28c61e4f26))
* **lfh-203:** Proxy POST /offline-karten/bauen → karten-service (server-side Token) ([bfd5b4b](https://github.com/rubenvitt/lifeline-hub/commit/bfd5b4b872b28181bf02a766cb93fea61ee703d4))
* **lfh-206:** ein Weg „Region aufs Gerät bringen" — bauen (falls nötig) + laden in einem Picker ([609919c](https://github.com/rubenvitt/lifeline-hub/commit/609919ccc896d914aa36880ff7210874006b7b63))
* **lfh-207:** eingebettete Welt-Übersicht als immer-präsente Low-Zoom-Basis (graceful-optional) ([ccaa8a8](https://github.com/rubenvitt/lifeline-hub/commit/ccaa8a839f3445c2490d3e199c06b5fa398ea74b))
* **lfh-226:** G08 Zulassungssteuerung — Zeitbudget + Gleichzeitigkeits-Cap ([f985378](https://github.com/rubenvitt/lifeline-hub/commit/f9853785f8f776128dc92b2cac2dfba0ff6cf29d))
* **lfh-230:** Modul-Marker-Typen (ModulMarker/OhneModul/MARKER_KEYS) ([199f8d6](https://github.com/rubenvitt/lifeline-hub/commit/199f8d6891dc78cec311bc7d81169af7df0a9d87))
* **lfh-230:** Pfad→Key-Registry (PFAD_KEY + key_fuer_pfad) ([ce18e51](https://github.com/rubenvitt/lifeline-hub/commit/ce18e511a5d2f016181cb80044ff89d73d7f8e79))
* **lfh-230:** typisierte Extractor-Varianten EinsatzLesezugriff/Schreibzugriff ([75e0367](https://github.com/rubenvitt/lifeline-hub/commit/75e036729550103714c5fb3d9bf79ec44965f683))
* **lfh-231:** G10 Slow-Loris-Schutz auf Verbindungsebene ([586d80e](https://github.com/rubenvitt/lifeline-hub/commit/586d80e8eff01fed3b18af8cfb1e39ae47bbef7d))
* **lfh-233:** G02 eingebackene SQLite-Version nachhalten + Patch-Pfad dokumentieren ([3edee0d](https://github.com/rubenvitt/lifeline-hub/commit/3edee0dbcf28bfbbe5432c679dedb32d7f1580ee))
* **lfh-234:** FE-Schreibrecht zentralisieren (schreibrecht.ts, admin-global) ([89ac0d0](https://github.com/rubenvitt/lifeline-hub/commit/89ac0d04e7844c27bbb7e55990a0fb3ca1d188d4))
* **lfh-239:** F18 sicherheitsrelevante Env-Schalter über die clap-Config ([5bf87b8](https://github.com/rubenvitt/lifeline-hub/commit/5bf87b84e6d7a60718185425073eccd8cdf66e47))
* **lfh-240:** F09 — restliche 8 read-then-write-Sites + BUSY→503 ([90a6d81](https://github.com/rubenvitt/lifeline-hub/commit/90a6d81929994b50bd6736e22df71f11c788aa83))
* **lfh-240:** F09 Cache-Auslagerung — geocoding/fachebenen in eigene Cache-DB ([a147b5d](https://github.com/rubenvitt/lifeline-hub/commit/a147b5d181f8719681ec76b5a7d359e82b04f97f))
* **lfh-240:** F09 Writer-Disziplin — write_retry!-Makro + uhs-Sites + busy_timeout ([6419d06](https://github.com/rubenvitt/lifeline-hub/commit/6419d066fb096fdaca28dda1bdb29e6185f54667))
* **lfh-244:** F06 Tier-A Pilot — einsatz_tier atomar (Domäne+ETB in einer Tx) ([35f8206](https://github.com/rubenvitt/lifeline-hub/commit/35f8206d4c77694bc0d2f0d0b35ded41a0e1ae39))
* **lfh-244:** F06 Tier-A Rollout — 11 Module atomar (Domäne+ETB in einer Tx) ([6e153ab](https://github.com/rubenvitt/lifeline-hub/commit/6e153abe5226c38f4345d4b80237d178e940403e))
* **lfh-244:** F06 Tier-B — zentraler System-ETB-Helfer + Degradation (killt falschen 500) ([e8c2082](https://github.com/rubenvitt/lifeline-hub/commit/e8c2082eb548d63a825128f5df993602208c2251))
* **lfh-249:** F30 Request-Kontext, Auth-Audit-Spur und Anmelde-Bremse ([e9e4f85](https://github.com/rubenvitt/lifeline-hub/commit/e9e4f85dd345b81ebe8b9ccd3f323305fc9cc2eb))
* **lfh-250:** Anhang-Einzellöschung + Orphan-Sweep (Freigabepfad) ([dbf2e6e](https://github.com/rubenvitt/lifeline-hub/commit/dbf2e6eaa9b8e99700e2054b944ad5b766b3e60b))
* **lfh-251:** F31 Restore atomar + Benutzungs-Erkennung, automatische Sicherung ([7e8104c](https://github.com/rubenvitt/lifeline-hub/commit/7e8104c15e2f00a65eb9092deebde2504721713a))
* **lfh-253:** G01 Dependency-Advisory-Scan + SBOM — und 2 HIGH-Findings behoben ([4483fd9](https://github.com/rubenvitt/lifeline-hub/commit/4483fd9c0ec9707c486158906eb3c2109f85eee9))
* **lfh-258:** Asset-Downloads mit ETag/Cache-Control/304 + Admission-Control ([c4c98e4](https://github.com/rubenvitt/lifeline-hub/commit/c4c98e46a3720be65eed4ee380004159d92d97c6))
* **lfh-265:** Karten-Domaene an den Typ-Codegen anschliessen (Teil A, Backend) ([e58471c](https://github.com/rubenvitt/lifeline-hub/commit/e58471cccee8c6dc858c9323ae1e564c18094a49))
* **lfh-265:** Karten-FE auf Barrel-Re-Exporte — Handrollen raus, Guard gegen Rueckfall ([5d5d125](https://github.com/rubenvitt/lifeline-hub/commit/5d5d125f6280b4bff97b6958daac5506f539a341))
* **lfh-268:** geteilte QueryClient-Fabrik mit globaler 401-Erkennung (F24) ([99a9015](https://github.com/rubenvitt/lifeline-hub/commit/99a90154a6783c91f5eafab7461c2746ebe4d028))
* **lfh-268:** Melde-Sperre nach erfolgreichem Login loesen (F24) ([63bbb30](https://github.com/rubenvitt/lifeline-hub/commit/63bbb307d9dc02f355a59baa2b0ab82e041e40f0))
* **lfh-268:** QueryClient-Fabrik in main.tsx und Test-Providern verdrahten (F24) ([227fc53](https://github.com/rubenvitt/lifeline-hub/commit/227fc53e9e22faaa2e1e76021df8319848a738f1))
* **lfh-268:** Sitzungsablauf-Event mit Wiederhol-Sperre (F24) ([bfb2b02](https://github.com/rubenvitt/lifeline-hub/commit/bfb2b021e17518507164126608ffde6005fd942a))
* **lfh-268:** Sitzungswache auf App-Ebene mit vollstaendiger Rueckkehr-URL (F24) ([3e222ab](https://github.com/rubenvitt/lifeline-hub/commit/3e222abfa6561a46cdbb75133f629c9841f0f834))
* **lfh-274:** HTTPS-Serve-Zweig (axum-server/rustls) + Secure-Cookie-Aktivierung ([dadc107](https://github.com/rubenvitt/lifeline-hub/commit/dadc107d84228d2fd46f0d9eb3d586d25a8b39bd))
* **lfh-274:** mkcert-Beschaffung + Präzedenz-Ausführung mit rcgen-Fallback ([4893511](https://github.com/rubenvitt/lifeline-hub/commit/4893511fddb65cec7800f5ad6f461e4fdd4b1268))
* **lfh-274:** rcgen-PEM-Erzeugung + Cache-Pfade/Gültigkeit ([4a3abec](https://github.com/rubenvitt/lifeline-hub/commit/4a3abecab68e895a5a28a1bc6259a7e75d343c46))
* **lfh-274:** reine Cert-Präzedenz-Auflösung + mkcert-Seam ([78760ab](https://github.com/rubenvitt/lifeline-hub/commit/78760ab9bbb80bc2210d62b174612831fd33aa4f))
* **lfh-274:** Secure-Cookie via prozessweiten OnceLock (HTTPS-gebunden) ([a2ed107](https://github.com/rubenvitt/lifeline-hub/commit/a2ed107204508cbbe6834efe884695fb31309d33))
* **lfh-274:** TLS-Config-Flags + axum-server/rcgen-Dependencies ([da79bb1](https://github.com/rubenvitt/lifeline-hub/commit/da79bb126a3710dfc18c07a6b9ff0c41185cc7bf))
* **lfh-275:** Frontend Passkey-Enroll (Profil) + Passkey-Login (LoginPage) ([38187f7](https://github.com/rubenvitt/lifeline-hub/commit/38187f726c31310bfa440887890a271d63c4d341))
* **lfh-275:** Passkey-Storage (opak serialisiert, Counter-Rückschreiben, UNIQUE→409) ([940867c](https://github.com/rubenvitt/lifeline-hub/commit/940867cd0db6a5756903ad8ed1d83701da5c8c15))
* **lfh-275:** WebAuthn-Ceremony-State-Store (TTL, Einmal-Nutzung, Guard-sync-only) ([b256925](https://github.com/rubenvitt/lifeline-hub/commit/b256925aa92baf3f509506808093255253198882))
* **lfh-275:** WebAuthn-Config + user_handle + eager Boot-Build + Registry-webauthn + Enum + Migration ([37be6d3](https://github.com/rubenvitt/lifeline-hub/commit/37be6d3f8b93a17dec75d8778dd137f11705111c))
* **lfh-275:** WebAuthn-Login (auth/start|finish, Counter-Check+Writeback, no-enumeration, Session) ([2dd555b](https://github.com/rubenvitt/lifeline-hub/commit/2dd555bc76eef58cb2c3f164d12fe63386161ffe))
* **lfh-275:** WebAuthn-Registrierung (register/start|finish, exclude, UNIQUE→409) ([0427b6e](https://github.com/rubenvitt/lifeline-hub/commit/0427b6e2ee72820227cb16ac9b026a8e0f0fddcc))
* **lfh-276:** beliebiges disponiertes Personal auf der Karte platzierbar ([36d4924](https://github.com/rubenvitt/lifeline-hub/commit/36d4924642a114bedfbd302f7511b0ecd7d2c873)), closes [#3](https://github.com/rubenvitt/lifeline-hub/issues/3)
* **lfh-277:** Provider-Endpoint splitten — public enabled-only vs. admin-full-state ([e13715e](https://github.com/rubenvitt/lifeline-hub/commit/e13715eca2e7187411123719a9c91df45d746f9f))
* **lfh-27:** Einsatzort/UHS/Schaden als standardisierte taktische Zeichen ([6780271](https://github.com/rubenvitt/lifeline-hub/commit/6780271a9c784380df2d1c95fecda78b9e3b85bb))
* **lfh-280:** Admin-UI Provider-Verwaltung + Tab-Gliederung Globale Einstellungen ([9e7a7b6](https://github.com/rubenvitt/lifeline-hub/commit/9e7a7b6b181d58fdef62171e52a54c3aae028b9e))
* **lfh-281:** geteilte Admin-UI-Komponenten AdminPage/SegmentSektionen/SektionHeader ([18aeda2](https://github.com/rubenvitt/lifeline-hub/commit/18aeda28a122997ef0ea4af43df3d073ad4e4fa2))
* **lfh-284:** Admin-Nav-Registry + zentrale Pfad-Builder ([a259170](https://github.com/rubenvitt/lifeline-hub/commit/a259170f6625c9acc4c43d75a2d587192f3aaa3c))
* **lfh-284:** Admin-Sidebar scharfschalten — Sider+Menu + registry-getriebene Routen ([5b337b8](https://github.com/rubenvitt/lifeline-hub/commit/5b337b8acc9ea104d877c8b4fd66a65b6a0b456e))
* **lfh-284:** Einstellungen in 3 Sektions-Komponenten (Vollersatz-sicherer Merge-Save) ([023028d](https://github.com/rubenvitt/lifeline-hub/commit/023028db9d7f9b39a117b3827b81ada0eb7c949f))
* **lfh-284:** Karten-Sektionen als eigenständige Routen-Elemente ([d0aea67](https://github.com/rubenvitt/lifeline-hub/commit/d0aea672762816897a0da246eb1775a437c0ac0a))
* **lfh-286:** Benutzer bearbeiten — PATCH /api/benutzer/{id} + Modal-Edit-UI ([ac967d6](https://github.com/rubenvitt/lifeline-hub/commit/ac967d672ac43fdc15c9c962f74fb70ee0978142))
* **lfh-288:** Combobox-Suche als Default via Select-Wrapper + Import-Guard ([4dcf52d](https://github.com/rubenvitt/lifeline-hub/commit/4dcf52d590ff50f16b927ef04b541e6a2503196b))
* **lfh-298:** LiveEvent im OpenAPI-Schema + FE-Cross-Language-Kontrakttest ([d1032f1](https://github.com/rubenvitt/lifeline-hub/commit/d1032f1406710368b13f4ce2f6d3c39c3799db6f))
* **lfh-306:** 14 Vollersatz-PATCH-Routen auf echte Teil-Patches mit Tri-State ([75c3145](https://github.com/rubenvitt/lifeline-hub/commit/75c314540434f38b672d8d74ab5e3ffb636fe062))
* **lfh-307:** globalKeys-Registry — 90 Inline-Query-Keys migriert, Allowlist auf null ([43799df](https://github.com/rubenvitt/lifeline-hub/commit/43799dfb9142e9441c4b4a0bff19eb8d40826c33))
* **lfh-309:** e2e als Schritt 7 ins Sammel-Gate — bedingt, mit Guard ([6e8cdf9](https://github.com/rubenvitt/lifeline-hub/commit/6e8cdf9390b7b8961621f99154d2b0b0de7e27e7))
* **lfh-309:** e2e-Harness selbsttragend — Backend und Vite starten mit (F29) ([afdc910](https://github.com/rubenvitt/lifeline-hub/commit/afdc910081454fecd16a1433b8e86702d8b11f3f))
* **lfh-312:** enum_wire_kontrakt erzwingt Vollstaendigkeit statt sie zu behaupten ([727dae6](https://github.com/rubenvitt/lifeline-hub/commit/727dae64525e6bf64ffe1bbb9ba3f5b5ec0dae59))
* **lfh-312:** queryKeys-Guard auf TS-AST + Allowlist statt zeilenlokaler Regex ([b2b7efc](https://github.com/rubenvitt/lifeline-hub/commit/b2b7efc794dc9a1c96b065fa048ee93024167337))
* **lfh-313:** usernameless/discoverable Passkey-Login ([6c57199](https://github.com/rubenvitt/lifeline-hub/commit/6c57199c70bebcbd8917df7ed3dcc8bc10073071))
* **lfh-313:** usernameless/discoverable Passkey-Login ([3ab3947](https://github.com/rubenvitt/lifeline-hub/commit/3ab3947aabdcc1a1f1c120f6b7336010b90ccb52))
* **lfh-314:** Login-Seite UX-Feinschliff ([e0c8503](https://github.com/rubenvitt/lifeline-hub/commit/e0c8503251ad5af21f306c24e81936559ee5a76d))
* **lfh-317:** Path-Rejections liefern {error}-JSON — PfadParam-Extractor + Guard ([2e0e35c](https://github.com/rubenvitt/lifeline-hub/commit/2e0e35cd1dcb5abf488d7e1c4d16375ee206fb22))
* **lfh-319:** FE-Vertragsanbindung Kartenansichten — queryKeys, API-Modul, Deeplink ([4595c30](https://github.com/rubenvitt/lifeline-hub/commit/4595c30303cf5ac0c739895ac30885eb668e2170))
* **lfh-319:** karten_ansicht Backend — Entität, Standardansicht-Seed, „Für den Einsatz speichern" ([b30b556](https://github.com/rubenvitt/lifeline-hub/commit/b30b556786151f20e2a9df2fbd05de039a2331c4))
* **lfh-319:** Karten-Defaults raus aus der Einstellungsseite — Bestandswert-Pass-through ([3ebe787](https://github.com/rubenvitt/lifeline-hub/commit/3ebe787590a8fae556ce8ddfef5f597fd249d1f7))
* **lfh-319:** Lagekarte-FE auf die geteilte Ansicht umgestellt — localStorage entmachtet ([2435354](https://github.com/rubenvitt/lifeline-hub/commit/2435354e46a377aa9eb9fca74b26abb8b06ffbe7))
* **lfh-319:** useKartenAnsicht — zentraler State-Owner der Karten-Konfiguration ([d65798c](https://github.com/rubenvitt/lifeline-hub/commit/d65798cf0092a48dbebe14d59f596bd10f23c96f))
* **lfh-320:** Ansichts-Switcher, Objekt-Filterung + Verschieben (Frontend) ([b0072dd](https://github.com/rubenvitt/lifeline-hub/commit/b0072dd0468fc9c6fe64d704aae9404840ee2a40))
* **lfh-320:** ansichtsgebundene Karten-Objekte + Ansichts-CRUD (Backend) ([2a712b1](https://github.com/rubenvitt/lifeline-hub/commit/2a712b1c3cf45278eccb7638e1774a60034e9e66))
* **lfh-321:** lage_snapshot in DSGVO-Schwaerzung (ZeileLoeschen) ([d8e81fd](https://github.com/rubenvitt/lifeline-hub/commit/d8e81fde71e272d3f07b81cc09bb67126889d65e))
* **lfh-321:** lage_snapshot-Routen (POST/GET/PATCH/DELETE) + Gating ([4cff0ca](https://github.com/rubenvitt/lifeline-hub/commit/4cff0ca2085b3827d37d841ae33d0edfd5c3bd01))
* **lfh-321:** lage_snapshot-Tabelle + Metadaten/Dokument-Repo ([8304f7c](https://github.com/rubenvitt/lifeline-hub/commit/8304f7ce98a7b0cea32dade576116b27c03e12a8))
* **lfh-321:** LageSnapshot Codegen + FE-queryKeys + API-Client ([692d46e](https://github.com/rubenvitt/lifeline-hub/commit/692d46e4a389b3e0092c2ee75fafb4cbbfcebd7d))
* **lfh-321:** LiveEvent::LageSnapshot SSE-Verankerung + Wire-Pin ([216681b](https://github.com/rubenvitt/lifeline-hub/commit/216681ba21a2603b7baf47abf74cd8f2281fefa7))
* **lfh-321:** Snapshot-Capture friert volles Lagebild ein (rohe DTOs) ([167d72f](https://github.com/rubenvitt/lifeline-hub/commit/167d72fa3b53be2763122ebf8bc4975d11a93e5a))
* **lfh-321:** Snapshot-Sidebar/Leiste, Historien-Banner, ?snapshot=-Deeplink ([fbac933](https://github.com/rubenvitt/lifeline-hub/commit/fbac933df20bcceac9f2f2f370ef5b08804f4458))
* **lfh-321:** Standquelle live|snapshot in useLagekarteDaten (Historien-Modus) ([573c2fb](https://github.com/rubenvitt/lifeline-hub/commit/573c2fba300e012fa07be2cf9a046cd996cf2330))
* **lfh-322:** Replay der Lage-Snapshots — Zeitleiste mit Slider + Play/Pause ([dd2f8c7](https://github.com/rubenvitt/lifeline-hub/commit/dd2f8c76c5e6efb24ee56e89ba86663189fb34ae))
* **lfh-323:** karten-service-Wire-Typen ins geteilte Crate — Cross-Service-Vertrag durch den Codegen ([57ffa4c](https://github.com/rubenvitt/lifeline-hub/commit/57ffa4cbbe78ddb65db8a935456231cf6de575c7))
* **lfh-328:** Bereitstellungsräume lesen ihren Status aus dem Vertrag ([e6ca2b2](https://github.com/rubenvitt/lifeline-hub/commit/e6ca2b2af911b33ad1142e1f931c01f53d4eea0d))
* **lfh-328:** darfVerwaltung als eine Quelle für das Verwaltungs-Gate ([86d4c4c](https://github.com/rubenvitt/lifeline-hub/commit/86d4c4c7be50125b1d4ad073f29f1847028b513d))
* **lfh-328:** Dichte-Staffel und Flächen-Token im Fundament ([4f8a749](https://github.com/rubenvitt/lifeline-hub/commit/4f8a7495f5cfea8d2bf3ba5b5087da6f57810d28))
* **lfh-328:** EinsaetzePage unterscheidet Laden, Fehler und Leer ([c64b51d](https://github.com/rubenvitt/lifeline-hub/commit/c64b51d347e79fdbcc2fd4588de4d9dff6d40ebc))
* **lfh-328:** EinsatzSeite als Seitenkopf-Primitiv mit Akzentstrich ([3465a5f](https://github.com/rubenvitt/lifeline-hub/commit/3465a5f9a7b627f39215cde0fb910d47e4bd4976))
* **lfh-328:** ETB liest Eintragstyp aus dem Vertrag ([7458649](https://github.com/rubenvitt/lifeline-hub/commit/74586498e56d32324bacb5120a87109b47bee986))
* **lfh-328:** Fahrzeug- und Personalstatus fallen auf den Vertrag zurück ([c758296](https://github.com/rubenvitt/lifeline-hub/commit/c75829657c659df021e2426846d0df5974c1eccb))
* **lfh-328:** FeldLabel als Feldbeschriftungs-Primitiv ([ee28418](https://github.com/rubenvitt/lifeline-hub/commit/ee28418260fa4a6d4bdf09bd8931293d06a82eeb))
* **lfh-328:** GeoKennzahlen als ein Raster für Fläche/Umfang/Länge ([f75c105](https://github.com/rubenvitt/lifeline-hub/commit/f75c10548ca4589f57a1db4a621664598f109782))
* **lfh-328:** Innenabstände der Liste an die Dichte hängen, Restfarben der Lagekarten-Sidebar auf Rollen ([d319d4a](https://github.com/rubenvitt/lifeline-hub/commit/d319d4ad2bf940e649110eea855fd44bfd444e73))
* **lfh-328:** Kräfteübersicht und Lagebild lesen Statusrollen aus dem Vertrag ([b279672](https://github.com/rubenvitt/lifeline-hub/commit/b279672949256907b33bdc6b523a1d6529828557))
* **lfh-328:** Optionslisten, ModulEinstellungsListe, EinsatzEinstellungenPage ([758bcc5](https://github.com/rubenvitt/lifeline-hub/commit/758bcc51096ad8647082e3098301f9532a9bd198))
* **lfh-328:** Sackgasse im Modul „Stab" auflösen ([1226313](https://github.com/rubenvitt/lifeline-hub/commit/122631302464fb2d0e656718ecfaab886a5eaa42))
* **lfh-328:** Seitenköpfe tragen die Signatur, statt sie zu wiederholen ([c51de87](https://github.com/rubenvitt/lifeline-hub/commit/c51de87882df3f13e379b74649baf7306680f613))
* **lfh-328:** Statusfarb-Vertrag mit Pflicht-Text + StatusTag ([346396e](https://github.com/rubenvitt/lifeline-hub/commit/346396ea5857c98e3651fe2756577a01062f3505))
* **lfh-328:** Statuskataloge lesen Kategorie-Label und -Farbe aus dem Vertrag ([93b1b88](https://github.com/rubenvitt/lifeline-hub/commit/93b1b88b0daba94bb901baf44c25e2f8ec80a2c3))
* **lfh-328:** Unfallhilfsstellen lesen Status, Typ und Bewegungsart aus dem Vertrag ([c038b21](https://github.com/rubenvitt/lifeline-hub/commit/c038b21c4a8764569a9e2457a2e1eecddc616ee6))
* **lfh-328:** Zustands-Primitive SeitenSkeleton und SeitenFehler ([4fac133](https://github.com/rubenvitt/lifeline-hub/commit/4fac13338b3bde91eff1b2da546bc49ba10c1e31))
* **lfh-329:** die Bediendichte wird wählbar — kompakt, komfortabel, Handschuh ([be0b29c](https://github.com/rubenvitt/lifeline-hub/commit/be0b29ca9957f283da71b2b163efd8060694cb80))
* **lfh-329:** die Kopfzeile gibt dem Einsatznamen die Restbreite ([c629596](https://github.com/rubenvitt/lifeline-hub/commit/c629596b15fba7141159886174fb0bd5801bfe1c))
* **lfh-329:** die Seitenrinne schrumpft auf schmalem Schirm, statt ein Viertel der Breite zu belegen ([48c22da](https://github.com/rubenvitt/lifeline-hub/commit/48c22da7a9180e980364dbdd8d12d99a9c5f4e73))
* **lfh-329:** eine Breitenachse für alle — useViewport liefert abBreite, istSchmal und die Zeigerart aus genau einer Quelle ([7d65d5a](https://github.com/rubenvitt/lifeline-hub/commit/7d65d5a8321d8b2be808aa36d1f2d9d6b03e9ec6))
* **lfh-329:** Katalogtabellen scrollen in sich, statt die Seite breit zu drücken ([8f995d5](https://github.com/rubenvitt/lifeline-hub/commit/8f995d5cb347d5e598ceb215b901db2ce0fbb636))
* **lfh-329:** unter lg liegt die Einsatz-Navigation hinter einem Griff im Kopf ([cdc822e](https://github.com/rubenvitt/lifeline-hub/commit/cdc822e225c4d6876e6c7d088786c6326585205f))
* **lfh-330:** der Reiterzustand bleibt beim Reiter, die Ordnung bekommt ein Gate, die Prüfliste steht ([86bbedf](https://github.com/rubenvitt/lifeline-hub/commit/86bbedfe384d8396ca4aaf991aeb2b66d4e101d2))
* **lfh-330:** eine Spaltendefinition, zwei Darstellungsformen — das Datensicht-Primitiv ([01cff07](https://github.com/rubenvitt/lifeline-hub/commit/01cff07ef3e1f85f854bf3a951457875dc90646f))
* **lfh-330:** elf Katalogtabellen bekommen Ordnung — Sortierung, Filter, Suche ([bfec9a1](https://github.com/rubenvitt/lifeline-hub/commit/bfec9a1c19868e719037f1700fbdbb9a31362cb5))
* **lfh-330:** neun Listen ziehen auf die Datensicht — Zeit, Gruppen, Filter, Ampelspalten ([82c2885](https://github.com/rubenvitt/lifeline-hub/commit/82c28852a34180469d62d800fd0bf4f386556bc0))
* **lfh-331:** elf Kataloge sagen jetzt, ob leer auch wirklich leer heisst ([6bed441](https://github.com/rubenvitt/lifeline-hub/commit/6bed441f67d7fd90b776d1e780d826b6770c505c))
* **lfh-331:** Lagekarte, Layout, Dashboard und ETB sagen jetzt, was los ist ([a0105c9](https://github.com/rubenvitt/lifeline-hub/commit/a0105c9b05008eea59c39f0facb095edf1a44b45))
* **lfh-331:** Modulseiten und Leerzustaende — leer heisst jetzt ueberall leer ([d0bfcf5](https://github.com/rubenvitt/lifeline-hub/commit/d0bfcf5bbc65ed70f0f0f32d5f133fc64b78e62e))
* **lfh-331:** vier Zustaende, ein Baustein — und fuenf Kopien weniger ([5c0e121](https://github.com/rubenvitt/lifeline-hub/commit/5c0e1211ac8ae44a1e25317a3e5b10da8e9e577e))
* **lfh-332:** acht Erfassungsmasken auf die Huelle, Serienmodus an ([db49f9f](https://github.com/rubenvitt/lifeline-hub/commit/db49f9f4840013e3cb137815ba585edd9b011b84))
* **lfh-332:** der Anlegedialog erfasst vier Felder — das kostete Backend ([bfe2b67](https://github.com/rubenvitt/lifeline-hub/commit/bfe2b675650d75f5792796132ceec27cefd80018))
* **lfh-332:** die Formularhuelle — Enter sendet, weil der Knopf drin liegt ([2cf780b](https://github.com/rubenvitt/lifeline-hub/commit/2cf780bae1c672c0f12555197e2e36f27a508505))
* **lfh-332:** die Lagekarte haelt den Platzier-Modus ([5b006a3](https://github.com/rubenvitt/lifeline-hub/commit/5b006a32bc4157101c4498b2ba621a5adf9f4f8e))
* **lfh-332:** Quick-Add fuer die vier Ein-/Zweifeld-Kataloge ([9ea0064](https://github.com/rubenvitt/lifeline-hub/commit/9ea00642760885535fc618ebe226659eaa6850de))
* **lfh-332:** Wiederholfelder ueberleben das Senden — ETB und Meldungen ([acf9f4e](https://github.com/rubenvitt/lifeline-hub/commit/acf9f4e14648f2e29c875fd64e915a0734b9c0ee))
* **lfh-335:** verbessere Tastaturbedienung und Enter-Vertrag ([d425e96](https://github.com/rubenvitt/lifeline-hub/commit/d425e9692cf6e0d841c288ee14ed92c83a9f8648))
* **lfh-336:** leite Kurzlisten und Lageauszug im Lagebild ab ([f696372](https://github.com/rubenvitt/lifeline-hub/commit/f696372cb9117f8c2674760b873a289e11ed7d86))
* **lfh-336:** zeige Meldungen, Aufträge und Lage als Kurzliste statt Zähler ([9b14b56](https://github.com/rubenvitt/lifeline-hub/commit/9b14b56cdd8f77d9cc5b595e6bc7e1db91ae5a5e))
* **lfh-336:** zeige Ort, Beginn und Einsatzart auf der Einsatzkarte ([60c72c8](https://github.com/rubenvitt/lifeline-hub/commit/60c72c8d5e2ff8c62011fd99175f6792a9226c26))
* **lfh-337:** beschriftet die Kategorie-Rail sichtbar statt nur im Tooltip ([5c5d429](https://github.com/rubenvitt/lifeline-hub/commit/5c5d429851ba7ce01b2a2a615308342f3acaf1ee))
* **lfh-337:** führt der Rail-Klick in das erste Modul einer fremden Kategorie ([25751ae](https://github.com/rubenvitt/lifeline-hub/commit/25751ae4292364914e6aef80b8accb0abdb12a59))
* **lfh-337:** merkt die zuletzt besuchten Module je Einsatz ([75fc7ec](https://github.com/rubenvitt/lifeline-hub/commit/75fc7ec893e124200ad8f10b1e776594c790e997))
* **lfh-337:** sortiert die Befehlspalette nach Nützlichkeit und zeigt Zuletzt ([1580eaf](https://github.com/rubenvitt/lifeline-hub/commit/1580eaf71f242573af9baa10bd68be15735a2d53))
* **lfh-337:** zeigt zuletzt besuchte Module oben im Modul-Panel ([0be662b](https://github.com/rubenvitt/lifeline-hub/commit/0be662b6597e9376b65f5ee739f47758648279e8))
* **lfh-338:** beschriftet den Kopf ehrlich und führt den ungefilterten Bezugswert mit ([5cea0ee](https://github.com/rubenvitt/lifeline-hub/commit/5cea0ee49a30608ebfc8934484bd2f93f979789a))
* **lfh-338:** ergänzt den Deeplink-Builder kraefteuebersichtPfad ([80cb200](https://github.com/rubenvitt/lifeline-hub/commit/80cb200ca49b677edd1ac6e82538147a7f0a2f22))
* **lfh-338:** führt die Verdichtung im Kopf der vier Kräfte-Modulseiten ([59647c9](https://github.com/rubenvitt/lifeline-hub/commit/59647c92ab56034c0236e1ebc3d9acf75c392fb4))
* **lfh-338:** gibt dem Ausdruck Einsatzbezug, Zeitstand und Auswahl ([fe87e03](https://github.com/rubenvitt/lifeline-hub/commit/fe87e03f77af71b6f15aa7cf8861e328f86430b9))
* **lfh-338:** lässt den Monitoring-Kopf umbrechen statt waagerecht zu scrollen ([e43c603](https://github.com/rubenvitt/lifeline-hub/commit/e43c603d6856e17877297e70d342e0b06a642c30))
* **lfh-338:** startet das Meldebild aufgeklappt und macht die Zeile zum Trefferziel ([abc6fdb](https://github.com/rubenvitt/lifeline-hub/commit/abc6fdbf5b62ec8d3ce9ac9afb85dcadc1683e66))
* **lfh-339:** fragt den Einheitennamen ab, statt einen Platzhalter anzulegen ([a7b6765](https://github.com/rubenvitt/lifeline-hub/commit/a7b6765064ff9899474a53d051689ef724585a8b))
* **lfh-339:** gibt dem Statusslot der Datensicht einen Bedienweg ([223a0f8](https://github.com/rubenvitt/lifeline-hub/commit/223a0f84e6958105afe0a4ab14dc6ff1afd285b6))
* **lfh-339:** gibt der Einheiten-Detailansicht eine eigene Route ([ed7e105](https://github.com/rubenvitt/lifeline-hub/commit/ed7e1054325ab740a9bbaea638784d19e9d35cc5))
* **lfh-339:** löst den Fahrzeug-Statuswechsel aus dem Auswahlfeld ([b583a63](https://github.com/rubenvitt/lifeline-hub/commit/b583a6351c00552960a1fc1f8948bc9ad23c5123))
* **lfh-339:** löst den Materialstatus aus dem Auswahlfeld und trägt die letzte Klein-Angabe ab ([ab44f40](https://github.com/rubenvitt/lifeline-hub/commit/ab44f40ee662f0264655ada220aca019d8bedc3c))
* **lfh-339:** löst den Personal-Statuswechsel aus dem Auswahlfeld ([1d5fcda](https://github.com/rubenvitt/lifeline-hub/commit/1d5fcdaeae7a76d6399e01b128f579d6e5d93d83))
* **lfh-339:** macht die Statusanzeige zum Auslöser der Statuswahl ([ed52102](https://github.com/rubenvitt/lifeline-hub/commit/ed5210278790dfecc3ce72fc702dd63ab960bd61))
* **lfh-340:** gibt der Personen-Aufnahme eine eigene Route ([4f743a2](https://github.com/rubenvitt/lifeline-hub/commit/4f743a27febab5a0d2dfd543879708c4b90e9571))
* **lfh-340:** gibt der Personen-Detailseite einen Anker und bündelt die Statuswechsel ([8ce29e4](https://github.com/rubenvitt/lifeline-hub/commit/8ce29e4c5614cec95ebe5bc44d6be6da20a61064))
* **lfh-340:** macht den Verortungsstand der Schäden sichtbar und verortbar ([3d683f2](https://github.com/rubenvitt/lifeline-hub/commit/3d683f272e9938e0d537f43b7c8052a568c84e5c))
* **lfh-340:** nimmt die Erst-Sichtung beim Anlegen einer Person entgegen ([03ed236](https://github.com/rubenvitt/lifeline-hub/commit/03ed236e0feef550438995b8f349030bbd34d576))
* **lfh-340:** vergibt die Sichtungskategorie in der Personen-Schnellerfassung ([54ca72d](https://github.com/rubenvitt/lifeline-hub/commit/54ca72dd2b448b434afb010615b29613e7c8c235))
* **lfh-341:** bricht den Grundriss unter lg in drei Reiter um ([a7e55f5](https://github.com/rubenvitt/lifeline-hub/commit/a7e55f5b151131d4d1eff73f110836181af26597))
* **lfh-341:** gibt dem Materialstatus die Farbrolle, die C4 offen gelassen hat ([4ea7a0f](https://github.com/rubenvitt/lifeline-hub/commit/4ea7a0f97a6f158776bf0b5ca8598a542beee2a4))
* **lfh-341:** laesst Gliederungsbaum und BR-Kraeftespalte unter md umbrechen ([1cc7b5b](https://github.com/rubenvitt/lifeline-hub/commit/1cc7b5b5c22d8cff1d3b680936d654b2d86a305d))
* **lfh-341:** nimmt Patienten von der UHS-Kopfzeile aus auf ([07a09f4](https://github.com/rubenvitt/lifeline-hub/commit/07a09f4f3329d5f509d7c75b391dd8da85c09cd2))
* **lfh-341:** zieht die UHS-Detailseite auf den gemeinsamen Modul-Seitenkopf ([a89e58b](https://github.com/rubenvitt/lifeline-hub/commit/a89e58b2d2bfdee305e95ed20c6d8d97418adbc6))
* **lfh-342:** baut die ETB-Chronologie auf das Datensicht-Primitiv um ([70b30e6](https://github.com/rubenvitt/lifeline-hub/commit/70b30e6c2cbda2fcc73f6f0f0ffb066a2e15b05e))
* **lfh-342:** belegt die Wiedervorlage sinnvoll vor und zieht sie auf die Erfassungshuelle ([0a1ae9e](https://github.com/rubenvitt/lifeline-hub/commit/0a1ae9e20d1383a5cf63ec9f80d70342b3510329))
* **lfh-342:** entprellt die ETB-Suche und haengt den Filter an die URL ([fb52711](https://github.com/rubenvitt/lifeline-hub/commit/fb52711ad1efa6206dcf4dd547583d0c8c367978))
* **lfh-342:** fuehrt den Zeilentyp der ETB-Chronologie ein ([786e8e1](https://github.com/rubenvitt/lifeline-hub/commit/786e8e199e918a9f788d522113e7999096362948))
* **lfh-342:** sichert den Befehlsentwurf gegen Verlust ([5c4180f](https://github.com/rubenvitt/lifeline-hub/commit/5c4180fed9fe5e4409a1de08de878116c829e803))
* **lfh-342:** traegt die ETB-Filterachse in beide Richtungen ([b6b904c](https://github.com/rubenvitt/lifeline-hub/commit/b6b904c0e04650f97c2e990d2f23cc9261b5b066))
* **lfh-343:** bringt das Auftrags-Modal auf vier Felder und in die Erfassungshuelle ([184d02f](https://github.com/rubenvitt/lifeline-hub/commit/184d02f539e53a05d25151134c2f7f8b8d52539f))
* **lfh-343:** erfasst Erinnerung und Nachforderung in Serie, Erinnerung mit Rueckweg ([1202301](https://github.com/rubenvitt/lifeline-hub/commit/1202301afffdbf9db4d7829caf7dbdbd6a6c7d4c))
* **lfh-343:** gibt dem Chat einen Scroll-Container und der Befehlskopfzeile Umbruch ([709bd73](https://github.com/rubenvitt/lifeline-hub/commit/709bd739c4c5afbc9044b51da2066aa22267dac4))
* **lfh-343:** macht die umkehrbaren Statusschritte einklickbar ([d7d2909](https://github.com/rubenvitt/lifeline-hub/commit/d7d29092b38d77aec6d625157dff8bfa438ca2fe))
* **lfh-343:** trennt unbearbeitet von gesichtet und macht den Wortlaut zum Anker ([573e91c](https://github.com/rubenvitt/lifeline-hub/commit/573e91ce319f40612794678fd596ec731585981b))
* **lfh-345:** entstaffelt die Anmeldung und teilt die TOTP-Eingabe ([d1608c0](https://github.com/rubenvitt/lifeline-hub/commit/d1608c09eb733f808c9095f480a34c555bde177b))
* **lfh-345:** gibt der Profilseite Kopfdaten statt eines Platzhalters ([7ec848f](https://github.com/rubenvitt/lifeline-hub/commit/7ec848f71cef39cc69d3cad335ad4939f36783bb))
* **lfh-345:** sperrt und markiert Einstellungszeilen einzeln statt global ([6521116](https://github.com/rubenvitt/lifeline-hub/commit/6521116be99269225bef5d1895b4b57963dee98c))
* **lfh-345:** stellt die Einsatz-Kopfdaten heraus und klappt Technik weg ([ff8ef33](https://github.com/rubenvitt/lifeline-hub/commit/ff8ef33d9844c9a9daed11914a25e42ebc6c4767))
* **lfh-345:** traegt Speicherfehler und Rechtehinweis als Primitiv ([49a0103](https://github.com/rubenvitt/lifeline-hub/commit/49a0103698fc88591215392117fe0186a1b66941))
* **lfh-346:** gruppiert die Modulzeilen und sichert die Einsatz-Defaults gegen Verlassen ([4a39ffc](https://github.com/rubenvitt/lifeline-hub/commit/4a39ffc19356c32ea7bc262e17aa0a40e8d20347))
* **lfh-346:** hebt Fahrzeug- und Personal-Stammdaten auf eigene Routen ([79b1fc1](https://github.com/rubenvitt/lifeline-hub/commit/79b1fc1b8b0def4c5e12d154db203315b4c67d72))
* **lfh-346:** hebt sechs Verwaltungs-Erfassungsmasken auf die Huelle ([2fbb488](https://github.com/rubenvitt/lifeline-hub/commit/2fbb488787c6289e76241558fed272c54860e027))
* **lfh-347:** gibt dem Bereitstellungsraum den Direkteinstieg der UHS ([23c9141](https://github.com/rubenvitt/lifeline-hub/commit/23c91414fdac81c81e2b89aad1fd634b93b2ed5e))
* **lfh-347:** gibt dem Gliederungsbaum Stärke, Einheitenzahl und Führungspunkt aus Tokens ([a49554f](https://github.com/rubenvitt/lifeline-hub/commit/a49554f44990080338e63e4a6a3e1f44acb1e4a6)), closes [#888](https://github.com/rubenvitt/lifeline-hub/issues/888)
* **lfh-347:** gibt der Sidebar der freien Kräfte Suche, Scroll und Typgruppen ([99a17e0](https://github.com/rubenvitt/lifeline-hub/commit/99a17e0afc54327451439f34b83f72b9bf18b31f))
* **lfh-347:** legt einen Abschnitt erst beim Speichern an statt beim Klick ([bd22e08](https://github.com/rubenvitt/lifeline-hub/commit/bd22e087fff6f527d0a28ddff933da751662c52e))
* **lfh-347:** rechnet die Abschnitts-Stärke eigene und inkl. Unterabschnitte als reine Funktion ([a8ce8b3](https://github.com/rubenvitt/lifeline-hub/commit/a8ce8b37cfe6557c346cd34822d6367ec1c8cbb8))
* **lfh-347:** zeigt die Abschnitts-Stärke eigene und inkl. Unterabschnitte getrennt ([ffbca21](https://github.com/rubenvitt/lifeline-hub/commit/ffbca21e62f7f8ed069729068628bdd0a93b4053))
* **lfh-347:** zeigt im Bereitstellungsraum Typ, Stärke und Summenzeile ([becb0f8](https://github.com/rubenvitt/lifeline-hub/commit/becb0f8c696cce37100d03b400ed5bb91ae4effe))
* **lfh-348:** Abschnittsakkordeon mit Leer-Marke, ein offener Editor, Vorschau nur auf Wunsch neben dem Text (H62) ([26528fa](https://github.com/rubenvitt/lifeline-hub/commit/26528faaaae8075bd0b6d50615ebafe788ecc571))
* **lfh-348:** Lageberichte-Liste zeigt je Fortschreibungskette eine Karte; Anlege-Modal auf ErfassungsModal mit Titelvorschlag und Zeitstand (N23) ([4c98df7](https://github.com/rubenvitt/lifeline-hub/commit/4c98df7dd3550d7d7eb098545434ebda47d5db63))
* **lfh-348:** Lagemeldungen mit taktischer Zeit, Rückweg zur Meldung, Tagesgruppen und Filtern (M85) ([5c756a7](https://github.com/rubenvitt/lifeline-hub/commit/5c756a70e454380c1e469e8437a7c000e446bdbf))
* **lfh-352:** Gestaltungssprache E in der Anwendung — Rollen, Schriften, Referenzseite ([548e00f](https://github.com/rubenvitt/lifeline-hub/commit/548e00f0a851d540646bf35a425ef35c2ebfb5a1))
* **lfh-352:** Gestaltungssprache entschieden — E · Lagekarte nachts ([6545098](https://github.com/rubenvitt/lifeline-hub/commit/6545098ca7c9406546ed0e1e45aac20a153c4527))
* **lfh-352:** Richtung D als Kreuzung aus A und C ([cdf0f8a](https://github.com/rubenvitt/lifeline-hub/commit/cdf0f8a741704a3a4222f7c8dd15292ae7c81a34))
* **lfh-352:** Variantenrunde der Gestaltungssprache als lauffähige Sandbox ([b62c8b1](https://github.com/rubenvitt/lifeline-hub/commit/b62c8b1e5d044d90555f8cb5c74ce152825b7951))
* **lfh-353:** Snapshot-/Zeitachsen-Leiste ein- und ausklappbar ([69c9dd5](https://github.com/rubenvitt/lifeline-hub/commit/69c9dd58d9386468659cb7907d26d7f447234d8a))
* **lfh-35:** Bild-Overlays in Kartenflaeche + Platzierungs-Panel (Drag + Koordinaten) ([5f5bdcf](https://github.com/rubenvitt/lifeline-hub/commit/5f5bdcf1c18021b4e67328a8566cbe74d006913a))
* **lfh-35:** Direkte Bild-Manipulation auf der Karte + UX-Fixes nach Review ([b66927c](https://github.com/rubenvitt/lifeline-hub/commit/b66927c1c80fb557989acfbc65d6bda551a920a8))
* **lfh-35:** Frontend-API-Client für Bild-Hintergründe ([047426e](https://github.com/rubenvitt/lifeline-hub/commit/047426e2e8eeb19c84ca04453af2c3e932cc8fa8))
* **lfh-35:** Geometrie-Mathematik Rechteck <-> 4 Ecken ([286c17b](https://github.com/rubenvitt/lifeline-hub/commit/286c17b28017668ced29c673dea26983c78b9c9e))
* **lfh-35:** Kantengriffe zum freien Strecken (ohne Seitenverhältnis) ([6837ae6](https://github.com/rubenvitt/lifeline-hub/commit/6837ae6e20c6f39ce5ff84f44ed6a562d6473431))
* **lfh-35:** LagekartePage verdrahtet Bild-Hintergründe (Query/SSE/Blob-URLs) ([d6a36e7](https://github.com/rubenvitt/lifeline-hub/commit/d6a36e7780e62efd0b5fe7230e98acd589fb4ded))
* **lfh-35:** MapLibre image-Overlay-Layer für Bild-Hintergründe ([e463e24](https://github.com/rubenvitt/lifeline-hub/commit/e463e24c6abed273ac5380aa0df3d5512547ef0e))
* **lfh-35:** Migration + Modul-Grundgerüst karte_hintergrundbild ([0ce704c](https://github.com/rubenvitt/lifeline-hub/commit/0ce704cb30f6ac213054feb16ffcdb11ed7db98f))
* **lfh-35:** PII-Schwärzung des Bild-Hintergrund-Namens ([854a090](https://github.com/rubenvitt/lifeline-hub/commit/854a09006d5e90934483261af60f9ae407047508))
* **lfh-35:** Repo für karte_hintergrundbild (BLOB-CRUD) ([27c89bd](https://github.com/rubenvitt/lifeline-hub/commit/27c89bd6e62a69cfe83c960a0545a893b7956875))
* **lfh-35:** Routen + SSE für karte_hintergrundbild ([0aa4d8f](https://github.com/rubenvitt/lifeline-hub/commit/0aa4d8f46378a0efbfd9101ac52479cce1ff47a4))
* **lfh-35:** Sidebar-Panel Bild-Hintergründe (+ LagekartePage Stub-Props) ([57f7b2b](https://github.com/rubenvitt/lifeline-hub/commit/57f7b2b2de0def0d8391bad184fa0f2030b7b570))
* **lfh-362:** der Dichte-Guard haelt die Trefferflaechen, die Bestaetigungs-Huelle entfaellt ([70d71a7](https://github.com/rubenvitt/lifeline-hub/commit/70d71a74afdc0c64cc043fea2b3039ad66c455ba))
* **lfh-363:** die destruktive Aktion bekommt Abstand, die Klein-Angaben fallen ([12cce76](https://github.com/rubenvitt/lifeline-hub/commit/12cce76839f7bb30d9b386a5c1edae5df3565a79))
* **lfh-364:** die Kommunikationskarten erben ihre Trefferflaechen, quittieren bekommt eine Zeile ([2540504](https://github.com/rubenvitt/lifeline-hub/commit/2540504941144fc1ab66b6065aa08832065a0e21))
* **lfh-365:** das Einsatztagebuch buendelt seine Aktionen, das Nachtrags-Merkmal bekommt ein Wort ([7243856](https://github.com/rubenvitt/lifeline-hub/commit/7243856496add0ee60d40b41ae245fb75de9b3a3))
* **lfh-366:** die Bild-Zeile buendelt ihre Aktionen, sieben Kartenknoepfe erben wieder die Dichte ([8bcd0f7](https://github.com/rubenvitt/lifeline-hub/commit/8bcd0f7c296bd2c3119396acbe329a90e0dc4d78))
* **lfh-367:** der Platz nimmt den Patienten per Klick, nicht nur per Zug ([f1a0530](https://github.com/rubenvitt/lifeline-hub/commit/f1a0530ef6a628900eddbe3126d76c9bcf97c30b))
* **lfh-368:** die Warnstufen-Flaeche zieht in den Farbvertrag, mit Nachtmodus ([e2460b9](https://github.com/rubenvitt/lifeline-hub/commit/e2460b9671229c9152aba771a2a3560aa47d7213))
* **lfh-368:** eine Matrixzelle, ein Ausloeser — Stufe und Details im selben Menue ([56cad5d](https://github.com/rubenvitt/lifeline-hub/commit/56cad5dcd4cd05b5117ba9f9224a19bb033e5ad6))
* **lfh-368:** unter lg stapeln Gebietsliste und Matrix ([12c81f9](https://github.com/rubenvitt/lifeline-hub/commit/12c81f92fb70d6ca9c1dfc7079d3d00bfe7fe880))
* **lfh-369:** die leere Bemerkung sagt endlich, dass man sie schreiben kann ([faac220](https://github.com/rubenvitt/lifeline-hub/commit/faac22029e0f951a6471e7f558a2ce8547f93f9b))
* **lfh-370:** das Segment-Ziel folgt der Staffel — die Kopfzeile war umgekehrt kaputt ([7893a46](https://github.com/rubenvitt/lifeline-hub/commit/7893a4681f115dc6516e2f9e3b8695d202eded61))
* **lfh-370:** der Weg zu den Recovery-Codes war still, der Sperrgrund unerreichbar ([ffc9a73](https://github.com/rubenvitt/lifeline-hub/commit/ffc9a737cad2a35e0b7b3199356b82576fa59f25))
* **lfh-370:** die B5j-Schuldzeile ist leer — 14 Stellen in 9 Dateien ([61a9e08](https://github.com/rubenvitt/lifeline-hub/commit/61a9e0801e66a81c28fd0d57fe8da5dbc62ffd72))
* **lfh-370:** die Modulzeile liest die Staffel statt gar nichts ([7d764ea](https://github.com/rubenvitt/lifeline-hub/commit/7d764ea09e59d8faadd7208a4d2bf33332e2dc12))
* **lfh-370:** sprache.css liest die Staffel — und ein Kaskadenfehler war der eigentliche Fund ([fa59d75](https://github.com/rubenvitt/lifeline-hub/commit/fa59d757adee241f37997c14807bea34f759bc49))
* **lfh-372:** die Meldungskarte traegt zwei Aktionen, der Rest haengt am Menue ([6d2d27b](https://github.com/rubenvitt/lifeline-hub/commit/6d2d27bed1f35399ae6582c4946e0f70f6d4a89e))
* **lfh-372:** offene Empfaenger stehen auf der Auftragskarte einmal, nicht zweimal ([9261817](https://github.com/rubenvitt/lifeline-hub/commit/926181742632dc2ef771da6c8039809bb4054cd6))
* **lfh-391:** Datensatz-Finder und Befehls-Gedächtnis (Etappen C und D) ([0b1d78d](https://github.com/rubenvitt/lifeline-hub/commit/0b1d78d5e46d3deb1a58b821aa3ac7fb5f1ff1a2))
* **lfh-391:** Kommandopalette kennt Seitenaktionen — Ebenen-Kette statt einer Ebene (Etappe B) ([785f410](https://github.com/rubenvitt/lifeline-hub/commit/785f4105ed6bcfbd7ba170ea19e774a6c9b409fa))
* **lfh-391:** Rangfolge statt reinem Filter, Schnellaktions-Guard, >-Modus (Etappe A) ([ff76b7d](https://github.com/rubenvitt/lifeline-hub/commit/ff76b7db888c00b40849cd3c7bc4b711ffa66cdf))
* **lfh-41:** Enforcement-Seam — Passwort-Login respektiert Provider-Toggle (defensiv) ([16d6b06](https://github.com/rubenvitt/lifeline-hub/commit/16d6b06859977024ce780615ebe6628e79dbb1de))
* **lfh-41:** GET /api/auth/oidc/callback (Token-Validierung, JIT, aktiv-Check, Session) ([8029428](https://github.com/rubenvitt/lifeline-hub/commit/80294284bc850727063934bf5f169a992b6abb0f))
* **lfh-41:** GET /api/auth/oidc/start (PKCE/nonce/state, Enforcement) ([08b65c7](https://github.com/rubenvitt/lifeline-hub/commit/08b65c72a2d589b15db71d183c821c341397f855))
* **lfh-41:** kurzlebiger OIDC-State-Store (Einmal-Nutzung, TTL, Guard-sync-only) ([7d59fe8](https://github.com/rubenvitt/lifeline-hub/commit/7d59fe81fd616d5d024820e05d4f6490de43c7e8))
* **lfh-41:** LoginPage OIDC-Redirect-Button ([552a952](https://github.com/rubenvitt/lifeline-hub/commit/552a95261f862317cb663307957574b9200d73ca))
* **lfh-41:** OIDC-Client + lazy gecachte Discovery (offline-tolerant, SSRF-Policy) ([d59b7e1](https://github.com/rubenvitt/lifeline-hub/commit/d59b7e1e2efb09cb4b5f8bed8c0baf3be5b92999))
* **lfh-41:** OIDC-Config + Sentinel-Hash + Registry-oidc-Provider (ohne Netz) + Enum ([f62648e](https://github.com/rubenvitt/lifeline-hub/commit/f62648e81704a856275f0db46e1a5277bf1aeea1))
* **lfh-41:** pure OIDC-Provisioning (least privilege, Sentinel, kein E-Mail-Link) ([c963ef9](https://github.com/rubenvitt/lifeline-hub/commit/c963ef9f08911a8d4a08b34c3c6512a6af897c0e))
* **lfh-43:** Admin-TOTP-Reset + MFA-Status (totp_aktiviert in BenutzerAnzeige) ([0003d3a](https://github.com/rubenvitt/lifeline-hub/commit/0003d3ac0c590945ae185b5349f69dd1d7514cdb))
* **lfh-43:** Frontend TOTP-Enroll (Profil, QR + Recovery) + zweite Login-Stufe ([72ebe5d](https://github.com/rubenvitt/lifeline-hub/commit/72ebe5da734209ce5489b0307f990f7d5333da3e))
* **lfh-43:** Pending-MFA-State-Store (single-use, TTL, Guard-sync-only) ([f4754d9](https://github.com/rubenvitt/lifeline-hub/commit/f4754d9b3a5a672bb2c9f1ffe678a0b8276eca40))
* **lfh-43:** pure TOTP-Core (Secret/otpauth/Verify) + Recovery-Codes (sha256) ([f470813](https://github.com/rubenvitt/lifeline-hub/commit/f470813119009d9700c4c532d23b336cc9f112e7))
* **lfh-43:** Recovery-Code-Storage (atomarer single-use Verbrauch) ([f57a2ca](https://github.com/rubenvitt/lifeline-hub/commit/f57a2ca3cd4f38f76bf7613f1e9c910da9638974))
* **lfh-43:** TOTP-Enroll (start/finish, Recovery-Codes einmalig) ([cdcaa6d](https://github.com/rubenvitt/lifeline-hub/commit/cdcaa6d3dcfd7c3f4b027567f23a0a528a8458bc))
* **lfh-43:** zweistufiger Passwort→TOTP-Login (Pending-State-Gating, Recovery-Fallback) ([6925604](https://github.com/rubenvitt/lifeline-hub/commit/69256041d7a15270b8b6848e5732b13065c63c42))
* **lfh-453:** Koordinaten bei der Schadens-Erfassung setzen ([62e181d](https://github.com/rubenvitt/lifeline-hub/commit/62e181de0e86c2b075c33a6ba335343b114cf72b))
* **LFH-461:** Führungsstelle je Einsatzmitgliedschaft vorbelegen ([0fc9348](https://github.com/rubenvitt/lifeline-hub/commit/0fc9348e66eb04facdcef2a1d402688e9c8b36bd))
* **LFH-461:** Führungsstelle je Einsatzmitgliedschaft vorbelegen ([49de431](https://github.com/rubenvitt/lifeline-hub/commit/49de431f6191eb88be790df2a17396ef1ca58e32))
* **lfh-57:** additive Auth-Provider-Schema-Migration (0083) ([d3094a9](https://github.com/rubenvitt/lifeline-hub/commit/d3094a9d59dcb90242bfa463aded81a6794752ae))
* **lfh-57:** GET /api/auth/providers + AuthProvider-Schemas + Enum-Kontrakt ([a42a48e](https://github.com/rubenvitt/lifeline-hub/commit/a42a48ef5a579ad8d38653ae781e3b68dc7b4910))
* **lfh-57:** LoginPage rendert Provider aus /api/auth/providers ([56306c0](https://github.com/rubenvitt/lifeline-hub/commit/56306c092e4519ca42e1711da764a07defb025f8))
* **lfh-57:** Provider-Registry (Override-Default) + Aussperr-Guard ([182d100](https://github.com/rubenvitt/lifeline-hub/commit/182d100d681b856ef6426cbe81fe0bffa6fd0c94))
* **lfh-57:** PUT /api/auth/providers/{id} Admin-Toggle mit Aussperr-Guard ([c7d7ca6](https://github.com/rubenvitt/lifeline-hub/commit/c7d7ca687f94b41b34d4d643918cbe6af69acbe8))
* **lfh-75:** Tiere live im Einsatz-Stream — tier-Event im konsolidierten Hook ([dbab550](https://github.com/rubenvitt/lifeline-hub/commit/dbab550a9c5826c6e83dfff45b6ab73e0a9064f8))
* **live:** Broadcast-Registry pro Einsatz für SSE-Updates ([21ef5b0](https://github.com/rubenvitt/lifeline-hub/commit/21ef5b0ef762f6d9ba3d9204748389e9e0d02904))
* **live:** getaggte LiveNachricht + publiziere_event für dedizierte SSE-Events ([5b5c418](https://github.com/rubenvitt/lifeline-hub/commit/5b5c41820cd3c70d75245c2793c84dbab115b2c9))
* **live:** Material live im Meldebild via material-SSE-Event (LFH-66) ([1e19677](https://github.com/rubenvitt/lifeline-hub/commit/1e19677bedc3001320e038b1eb611b05a489fb88))
* Login-Seite mit Lagebild-Hintergrund und Glas-Card neu gestaltet ([3fea8e1](https://github.com/rubenvitt/lifeline-hub/commit/3fea8e10d2c083299fe302024ebcfd0dcb7b4239))
* Login/Logout/Me-Endpoints mit Session-Cookie ([fd4826d](https://github.com/rubenvitt/lifeline-hub/commit/fd4826db379f03cba6f4d288be57080455620337))
* maplibre-gl 5 → 6 ([d9e7655](https://github.com/rubenvitt/lifeline-hub/commit/d9e7655e0affbffb1444a7c89093d8703f4ac4ea))
* **material:** Dispositions-Repository (Stamm/Ad-hoc, Menge/Status, Snapshot) ([d7afd0b](https://github.com/rubenvitt/lifeline-hub/commit/d7afd0bcfe73b084c5b819352cf3185d69e4bed7))
* **material:** Dispositions-Routen + ETB-Integration + Tests ([b66d255](https://github.com/rubenvitt/lifeline-hub/commit/b66d255c0b9c5e6b50e23da44503aa0b5382eff9))
* **material:** Material→Einheit-Mitgliedschaft + Freigabe beim Auflösen ([003b59e](https://github.com/rubenvitt/lifeline-hub/commit/003b59e91f0892606c16f895cb58738aef01214f))
* **material:** Migration 0018 + Stamm-/Status-Typen ([4816a62](https://github.com/rubenvitt/lifeline-hub/commit/4816a62bff2d40bd0a4bb83384958aba996cc6ad))
* **material:** Migration 0019 (einsatz_material) — Menge + Status-Enum ([658eca9](https://github.com/rubenvitt/lifeline-hub/commit/658eca9e36ca56983b6d596bcd45963d7c70a7dd))
* **material:** Stamm-Repository mit Soft-Delete + Kategorie-Vorschlägen ([a3c0dab](https://github.com/rubenvitt/lifeline-hub/commit/a3c0dabe430fe75cd5fad5c77d4188d20030cabf))
* **material:** Stamm-Routen (CRUD/Soft-Delete/Kategorien) + Tests ([2488b64](https://github.com/rubenvitt/lifeline-hub/commit/2488b64d3370b7a336cad47efb8e2aa8a1f6e8f3))
* **material:** uhs_id-Verortung (PATCH-Erweiterung + liste_je_uhs) ([21fb5a1](https://github.com/rubenvitt/lifeline-hub/commit/21fb5a18f022596107650484310b76f1aea75cae))
* **md:** MarkdownEditor Ref/onKeyDown + toggle-Vorschau-Variante (LFH-72) ([1304803](https://github.com/rubenvitt/lifeline-hub/commit/1304803f2d264c793ac9b546b145b095d703536f))
* **meldung,auftrag:** Auto-ETB-Schalter gated Pattern-B-Dual-Publish (LFH-133) ([2b06fe6](https://github.com/rubenvitt/lifeline-hub/commit/2b06fe6a7e52b845b7e0f396ba0ef1cd24173bb7))
* **meldung,auftrag:** Default-Fristen aus Einstellungen (LFH-133) ([d29506c](https://github.com/rubenvitt/lifeline-hub/commit/d29506cabfe5f51f1dd28cacc9fa0d0ddf7ccf18))
* **meldung,auftrag:** Nummernkreis-Startwert für eigene lfd_nr (LFH-133) ([68007ab](https://github.com/rubenvitt/lifeline-hub/commit/68007abf62b0f993ab3ee8de8504bbffce1fb081))
* **meldung:** Backend-Modul – anlegen mit ETB-Kopplung, laden, liste, Cross-Einsatz-Schutz (LFH-93/54) ([867e401](https://github.com/rubenvitt/lifeline-hub/commit/867e401fd91f3b7f29211cfdaf0dd3e38ec2e3a0))
* **meldung:** Dashboard-Kachel Meldungen (offen/neu/überfällig) (LFH-113) ([3f81687](https://github.com/rubenvitt/lifeline-hub/commit/3f81687a6a1664a46ed8b8f2f2144bd0bd79490d))
* **meldung:** erledigt_at end-to-end (LFH-113) ([231a913](https://github.com/rubenvitt/lifeline-hub/commit/231a913be6e0c2691e6c1b9983fc793e66814f8f))
* **meldung:** Frontend Posteingang – Erfassungsmaske, Liste, Seite + Test, Modul-Verdrahtung, SSE (LFH-93/54) ([689806e](https://github.com/rubenvitt/lifeline-hub/commit/689806e2b9576614accb0f7c4b18bd233eb5cc0a))
* **meldung:** Lage-Lese-Oberfläche (Lagemeldungen) + Übergabe/Status-Tests (LFH-94+95/54) ([71c9a61](https://github.com/rubenvitt/lifeline-hub/commit/71c9a61d52ed794db51d4ded3098f3714b686322))
* **meldung:** Lage-Übergabe – als_lagerelevant (Lageobjekt + Rückverweis), Lage-Liste, Routen (LFH-95/54) ([0844c17](https://github.com/rubenvitt/lifeline-hub/commit/0844c17ba8ae2eed11133fac6b59c85af67d2315))
* **meldung:** Lagekarte-Verortung lagerelevanter Meldungen (LFH-113) ([7ee0472](https://github.com/rubenvitt/lifeline-hub/commit/7ee04728e98a58fa0348752a5bbc33ad3268bd57))
* **meldung:** Lagemeldung an übergeordnete Führung (extern) – Fast-Path (LFH-87) ([fe6db45](https://github.com/rubenvitt/lifeline-hub/commit/fe6db455dd3ed1de2021e36868932fe21341466e))
* **meldung:** Meldung→Auftrag-Kopplung (LFH-113) ([9fd51c2](https://github.com/rubenvitt/lifeline-hub/commit/9fd51c216ce313432d69d9c2cb0060ef222fc033))
* **meldung:** Migrationen meldung + lage_meldung + ETB-Backlink (LFH-54) ([2a840c6](https://github.com/rubenvitt/lifeline-hub/commit/2a840c633e0082b5975c091006fb3086228a8a76))
* **meldung:** Routen liste + anlegen (Dual-Publish, Gates, Validierung) (LFH-93/54) ([de23873](https://github.com/rubenvitt/lifeline-hub/commit/de23873d59ff2be35f02a21187693bcedbb42e64))
* **meldung:** Sofortmeldung & Eskalation – bestätigungspflichtig (LFH-85/96/97) ([4867453](https://github.com/rubenvitt/lifeline-hub/commit/4867453b7b18460ae7f70594f3cd7a3c8b67fe80))
* **meldung:** Status-Workflow – setze_status + Status-Route mit Bearbeiter-Zuweisung & Gates (LFH-94/54) ([1b5ef62](https://github.com/rubenvitt/lifeline-hub/commit/1b5ef622c6c933f6e43194f8c235e81cb6c3de3b))
* **meldung:** UI-Pattern Kern – Offen/Abgeschlossen, Badges, Quittungs-Achse (LFH-113) ([863097b](https://github.com/rubenvitt/lifeline-hub/commit/863097bdc95601c2d314a5a0ddaccaba862a4c08))
* **meldung:** Visual-Overhaul – Karten-Board + inline Formular (LFH-113) ([05afbb5](https://github.com/rubenvitt/lifeline-hub/commit/05afbb5f286207fb2b280a5049b8a9e78903d555)), closes [#lfd_nr](https://github.com/rubenvitt/lifeline-hub/issues/lfd_nr) [rgba/#ff4d4f](https://github.com/rgba/lifeline-hub/issues/ff4d4f)
* Migration 0005 — Einsatz-Kopffelder und Einsatznummer-Unique-Index ([01b6e71](https://github.com/rubenvitt/lifeline-hub/commit/01b6e71b7bd6c58e166dbba0e761aa31a7abf941))
* Migration 0006 — Stichwort-Vorschlag-Tabelle ([4a8f362](https://github.com/rubenvitt/lifeline-hub/commit/4a8f362a8f46ee4bcb9763444e7fa8d0b179e2e3))
* Migration für einsatz, einsatz_mitgliedschaft und org_rolle ([60ddeff](https://github.com/rubenvitt/lifeline-hub/commit/60ddeff28fbe74bef417eaf7b045dc014dc60a72))
* Migration für organisation, benutzer und session ([ebba07a](https://github.com/rubenvitt/lifeline-hub/commit/ebba07afefc10e76a7b05b4eff56cff3688ea625))
* Migrationen einspielen und In-Memory-Test-Pool ([52a6b3d](https://github.com/rubenvitt/lifeline-hub/commit/52a6b3d406d872a08dc8603d649a6f516c3319e6))
* Modul-Registry als zentrale Nav-/Routing-Quelle ([edccdb4](https://github.com/rubenvitt/lifeline-hub/commit/edccdb4adaa1c65d9a869f72a21ed8b0fd28d316))
* ModulPanel mit disabled-statt-versteckt-Logik ([8b216b4](https://github.com/rubenvitt/lifeline-hub/commit/8b216b4c4fdb7521e414ed9cb800e47b3f2fe90a))
* ModulStub fuer geplante/WIP-Module ([95b4791](https://github.com/rubenvitt/lifeline-hub/commit/95b47915213c0658ac256293135c9b94a20476eb))
* **nachforderung:** Nachforderung Kräfte/Mittel als eigenes Modul (LFH-87) ([0232dc9](https://github.com/rubenvitt/lifeline-hub/commit/0232dc98d44157e799c71920b5f63f18edff24dc))
* **nachforderung:** UI-Pattern – Offen/Abgeschlossen, Badges, Timeline ([6eea432](https://github.com/rubenvitt/lifeline-hub/commit/6eea43279e757303a429a77408607f5be8ead36a))
* **nachforderung:** Visual-Overhaul – Karten-Board + inline Formular ([dfa2dce](https://github.com/rubenvitt/lifeline-hub/commit/dfa2dcea5a3fd1a37115749698dceef8a5f52ff0))
* org_rolle (Führungskraft) im Benutzer-Modell und in der Benutzerverwaltung ([9281739](https://github.com/rubenvitt/lifeline-hub/commit/9281739790d505fcb222194409872592bcbf368b))
* PATCH /api/einsaetze/{id} für Kopfdaten + Integrationstests ([941c6da](https://github.com/rubenvitt/lifeline-hub/commit/941c6dacd7653f97cb9ab31939de64f51a17fedd))
* PATCH-Gate fordere_schreibrecht_oder_admin ([77f782e](https://github.com/rubenvitt/lifeline-hub/commit/77f782edb8a34780fa26d5841505dd8d6bbc84cd))
* **person:** abgleich_repo (Verdacht/Entscheidung, transaktional, Unique-Konflikt) ([0013cb8](https://github.com/rubenvitt/lifeline-hub/commit/0013cb89db53a705307f1d2c900df92fb7ab1ae1))
* **personal:** Dispositions-Repo mit Snapshot, Live-Auflösung und Stärke-Position ([a79f07d](https://github.com/rubenvitt/lifeline-hub/commit/a79f07dbb7ca1e51ec09a44356e1007783ba1217))
* **personal:** Domänen-Typen, Seed-Listen und Modulgerüst ([e53944f](https://github.com/rubenvitt/lifeline-hub/commit/e53944f8980cf32a58c6306a238fe00308c64a46))
* **personal:** Personal-Status-Katalog-Repo (ohne FMS-Anker) ([f66d3a2](https://github.com/rubenvitt/lifeline-hub/commit/f66d3a2d80ba03d98220feea79cb05a61e65b1d1))
* **personal:** Qualifikations-Katalog-Repo + funktion_text-Komposition ([02ed15a](https://github.com/rubenvitt/lifeline-hub/commit/02ed15a93e364bf8ebfae6240c79c5f1cebd3758))
* **personal:** Stamm-Repo mit Soft-Delete, Qualifikations-Zuordnung und Benutzer-Link ([dd1c8af](https://github.com/rubenvitt/lifeline-hub/commit/dd1c8af7965c827a7bbb15978884214d4e7c8da4))
* **person:** append-only Lese-Audit-Repo (anlegen + liste_je_person) ([afd410d](https://github.com/rubenvitt/lifeline-hub/commit/afd410d7f912e1ee784bc1d98623be5cf100c7c5))
* **person:** Audit-Einsicht (nur Leitung) und CSV-Export mit Export-Audit ([bd785ed](https://github.com/rubenvitt/lifeline-hub/commit/bd785edd6e8bb7d70b4f0e61dbdbb2b4f1e8b97d))
* **person:** Cross-Modul-Hooks für UHS-Auto-Austritt (Status/Verbleib/Storno) ([b23454f](https://github.com/rubenvitt/lifeline-hub/commit/b23454f017703b9e07f2618ca33d57c2ffd91875))
* **person:** Detail-Antwort um medizinischen Verlauf erweitern (ein Audit) ([3137378](https://github.com/rubenvitt/lifeline-hub/commit/3137378f52bafd0e438211dba0102e522f920fef))
* **person:** Detail-Route mit Lese-Audit und PATCH-Bearbeitung ([bd811df](https://github.com/rubenvitt/lifeline-hub/commit/bd811dff53514f4f337ee3f3a4793b844bcfd214))
* **personen:** ?neu=1 öffnet Schnellerfassung für Palette-Schnellaktion (LFH-11) ([70a2525](https://github.com/rubenvitt/lifeline-hub/commit/70a2525729ac83e936a9d8d1434197f3247c3939))
* **personen:** Detailseiten-Gerüst + Route, Liste navigiert statt Drawer (LFH-19) ([6462a16](https://github.com/rubenvitt/lifeline-hub/commit/6462a16f1bdac66b9d8bf6426762bf99f5120631))
* **personen:** med.-Verlauf-Spalte mit Sichtung/Verbleib/Notiz/Abgleich (LFH-19) ([d275623](https://github.com/rubenvitt/lifeline-hub/commit/d27562362a973208450a2514cad1fe7f6029e4bb))
* **personen:** Stammdaten-Spalte mit Read/Edit, Status-FSM, Zuordnungen, Audit (LFH-19) ([9f84d44](https://github.com/rubenvitt/lifeline-hub/commit/9f84d441bbff5b54ae8db235f0e3340a53b6743c))
* **personen:** Zwei-Spalten-Layout (Stammdaten | med. Verlauf), responsive (LFH-19) ([d03a423](https://github.com/rubenvitt/lifeline-hub/commit/d03a423a648ac6b6f3fda53774460a31e8f2f4e5))
* **person:** medizinische Cache-Spalten auf einsatz_person (E-2 Fundament) ([573b20c](https://github.com/rubenvitt/lifeline-hub/commit/573b20ca119666327b58d269f2a24f0940a2ef9f))
* **person:** POST /abgleich (Verdacht anlegen, vermisst↔betroffen/verstorben) ([820daca](https://github.com/rubenvitt/lifeline-hub/commit/820dacaa26345e4618b7f2a3286000d2d8486eb1))
* **person:** POST /abgleich/{aid}/entscheidung (nur Leitung, ETB, →abgemeldet) ([b2b75b6](https://github.com/rubenvitt/lifeline-hub/commit/b2b75b6c3432367d4fbab1a8b2d695f303eed3cf))
* **person:** POST /notizen (append-only Befund, KEIN ETB) ([d13f08a](https://github.com/rubenvitt/lifeline-hub/commit/d13f08a8395dcb9682d8b873ea8eeaab1a2a44a3))
* **person:** POST /sichtung (Verlauf, Cache, erfasst-Anhebung, tot≠verstorben) ([b589cee](https://github.com/rubenvitt/lifeline-hub/commit/b589cee04a55633f4813c684bf5af779009076f4))
* **person:** POST /verbleib (Verlauf, Cache-Kurzform, ETB mit Ziel) ([07dc893](https://github.com/rubenvitt/lifeline-hub/commit/07dc893cf0cab8cecac78ad36e21e18463ca24bc))
* **person:** Repo mit CRUD, fortlaufender Registriernummer und Soft-Delete ([b0e5bf3](https://github.com/rubenvitt/lifeline-hub/commit/b0e5bf37697dbb99250506181a77475288c534a3))
* **person:** Routen Liste/Anlegen/Stream mit pseudonymer ETB-Spur und person-SSE ([3b870fc](https://github.com/rubenvitt/lifeline-hub/commit/3b870fca82a939ad8f1628f351a5bedce73c519b))
* **person:** sichtung_repo (Verlauf + Cache + erfasst-Anhebung, transaktional) ([11e5f8f](https://github.com/rubenvitt/lifeline-hub/commit/11e5f8f3fc6731cb1205733096d6acfa138357b0))
* **person:** Sichtungskategorie- und VerbleibArt-Enums mit ETB-Labels ([96c2f04](https://github.com/rubenvitt/lifeline-hub/commit/96c2f040351da7f6f2a8daa4ba331cc2d61b1931))
* **person:** Status-Maschine, Geschlecht, Anzeige-Typ und Übergangsregeln ([70cd703](https://github.com/rubenvitt/lifeline-hub/commit/70cd703970e7046c9afd1a163acb8db1db85f69a))
* **person:** Status-Wechsel (422 bei ungültig) und Stornieren mit ETB-Spur ([ad84904](https://github.com/rubenvitt/lifeline-hub/commit/ad84904f37cd4e194f1a03fa83788fcffa90bbea))
* **person:** verbleib_repo (Verlauf + Cache, transaktional) ([a67a903](https://github.com/rubenvitt/lifeline-hub/commit/a67a903ca4951931a96a646ba3d4fca86fdd1a44))
* **person:** verlaufsnotiz_repo (append-only Befundnotizen) ([85c529f](https://github.com/rubenvitt/lifeline-hub/commit/85c529f32f73b57be4a9f7027f8b47ad5ec3b969))
* repo::aktualisiere_kopf für atomares Speichern der Kopfdaten ([2ed1c4c](https://github.com/rubenvitt/lifeline-hub/commit/2ed1c4c5dfd2df06a5201aa01da2a061103ab0b2))
* Restore-Kernfunktion (Sicherung validieren und einspielen) ([f262a43](https://github.com/rubenvitt/lifeline-hub/commit/f262a43f8e0d25d656e9567400e41dfc58767867))
* **routes:** einsatz_uhs (UHS-/Platz-/Belegungs-Handler + auto_austritt-Wrapper) ([160baec](https://github.com/rubenvitt/lifeline-hub/commit/160baec16c86b82b1df5b620e3d93870c4f7e655))
* **routes:** globaler Personal-Stamm (CRUD, Soft-Delete, Qualifikations-Zuordnung) ([8db6a04](https://github.com/rubenvitt/lifeline-hub/commit/8db6a048328bfe5f17f0b2b7d860df76a4f5fb4b))
* **routes:** Personal-Disposition im Einsatz mit ETB-Einträgen ([ec4b15c](https://github.com/rubenvitt/lifeline-hub/commit/ec4b15ca02f4f80a409c8734e791c52d2fb6fef4))
* **routes:** Personal-Status-Katalog (CRUD, Deaktivieren) ([66aabcf](https://github.com/rubenvitt/lifeline-hub/commit/66aabcf428c2f7fec0d3f633a4d1c94e8cc5ab89))
* **routes:** Qualifikations-Katalog (CRUD, Deaktivieren) ([c990087](https://github.com/rubenvitt/lifeline-hub/commit/c99008703cec607e78dc5a07f44c5d7afbd472d9))
* **routes:** UHS-SSE-Stream (Clients filtern auf uhs/person-Events) ([30052d7](https://github.com/rubenvitt/lifeline-hub/commit/30052d70a0d8949bd88df2aa912828e3b459dee2))
* **routing:** NaN-Guards für Detail-Deeplinks + :bid→:befehlId + ?schaden=-Cleanup (LFH-25, ②) ([4fd8abf](https://github.com/rubenvitt/lifeline-hub/commit/4fd8abfcac5138d528d4dc782c43717a2e43fa54))
* **routing:** zentraler Deeplink-URL-Builder + Muster-Doku (LFH-25, ①) ([1595c75](https://github.com/rubenvitt/lifeline-hub/commit/1595c759493413e430421b4719e9b0d0a66faaec))
* **schaeden:** ?neu=1 öffnet Erfassung (darfSchreiben-Guard) für Palette-Schnellaktion (LFH-11) ([7e80956](https://github.com/rubenvitt/lifeline-hub/commit/7e809565f6366b170ac0ce2670b7c697cf1b6389))
* **seed:** FMS-Status-Katalog (0–9) und Einsatzstichworte (Brand/MANV) als Default ([82aecbd](https://github.com/rubenvitt/lifeline-hub/commit/82aecbd3c0c444657e06d5b2bb9f0844c52e94e2))
* Server-Binary mit Migration und Graceful Shutdown ([55cea94](https://github.com/rubenvitt/lifeline-hub/commit/55cea94c08a774166379c0b4132468a5558b59ee))
* Session-Store und CurrentUser/AdminUser-Extractors ([37e9c7c](https://github.com/rubenvitt/lifeline-hub/commit/37e9c7cec6e5524513da63cd16ab9951bc098e10))
* **sprechgruppe:** Abschnitt-Form nutzt SprechgruppenPicker (LFH-109) ([e013307](https://github.com/rubenvitt/lifeline-hub/commit/e013307bdfe9deeb1f01b0ec67fed65c35d549e0))
* **sprechgruppe:** Betriebsart-Konstanten + Validierung (LFH-109) ([0432fb9](https://github.com/rubenvitt/lifeline-hub/commit/0432fb9f2b9105ee53b60bde140128c4fc057144))
* **sprechgruppe:** Domain-Typen Sprechgruppe/Anzeige (LFH-109) ([42dc2fd](https://github.com/rubenvitt/lifeline-hub/commit/42dc2fd9f327de423602dc2a82f80f4e4e5e0838))
* **sprechgruppe:** Einheit-Form nutzt SprechgruppenPicker (LFH-109) ([514d2e7](https://github.com/rubenvitt/lifeline-hub/commit/514d2e7914dd20dd22ef82af0e619d7a0978796d))
* **sprechgruppe:** einsatz-lokales Anlegen + Auswahlmenge je Einsatz (LFH-109) ([6789d33](https://github.com/rubenvitt/lifeline-hub/commit/6789d33c4c25e0b790b8af7576f4f96c0796d245))
* **sprechgruppe:** Frontend-API-Client + Typen (LFH-109) ([f88231c](https://github.com/rubenvitt/lifeline-hub/commit/f88231c581209a5c1e3feb77479bc7de0ba4fa74))
* **sprechgruppe:** HTTP-Routen Katalog + einsatz-lokal (LFH-109) ([3203963](https://github.com/rubenvitt/lifeline-hub/commit/3203963e0ab46a43a92eb3090d5e78ba879cfb26))
* **sprechgruppe:** Join-Helfer für Abschnitt & Einheit mit Org/Einsatz-Validierung (LFH-109) ([c76140f](https://github.com/rubenvitt/lifeline-hub/commit/c76140f0d0d76462a220a1ce248231adf94350ab))
* **sprechgruppe:** Migration 0073 — Katalog + Joins + LFH-86-Datenmigration (LFH-109) ([b3df220](https://github.com/rubenvitt/lifeline-hub/commit/b3df220451937672d0d9d79a19c92b911c8bcf77))
* **sprechgruppe:** Repo Katalog-CRUD + Soft-Delete (LFH-109) ([49140ae](https://github.com/rubenvitt/lifeline-hub/commit/49140ae423dcd21d55e33c30be6306fbf215d1d2))
* **sprechgruppe:** SprechgruppenPicker (Checkboxen + inline einsatz-lokal) (LFH-109) ([fbdfb21](https://github.com/rubenvitt/lifeline-hub/commit/fbdfb219f28baa28e594d59732b8c446e52ff796))
* **sprechgruppe:** Stammdaten-Tab Katalogpflege (LFH-109) ([412feed](https://github.com/rubenvitt/lifeline-hub/commit/412feed7a4eabf6bef7cf9d664994b2123a549f0))
* **sprechgruppe:** Zuordnung an Einsatz-Einheit anbinden (LFH-109) ([5878669](https://github.com/rubenvitt/lifeline-hub/commit/587866990b4b0345b50be965a47fd7edf76d6cd5))
* **sprechgruppe:** Zuordnung an Einsatzabschnitt; Freitext-Sprechgruppe eingefroren (LFH-109) ([4577e6b](https://github.com/rubenvitt/lifeline-hub/commit/4577e6badbe9ca61e98208a4819f94c10bc963ee))
* SQLite-Pool mit WAL-Modus und Foreign Keys ([5470169](https://github.com/rubenvitt/lifeline-hub/commit/5470169392b8cc977a6bf184ff62ce55f8a8c5fc))
* **staerke:** StaerkePosition-Enum + Staerke::aus_positionen für Disposition ([b725e49](https://github.com/rubenvitt/lifeline-hub/commit/b725e490250d2e9a0b1603eef809b02640d5e258))
* **staerke:** wiederverwendbare StaerkeAnzeige + StaerkeEingabe (LFH-8) ([799e5cc](https://github.com/rubenvitt/lifeline-hub/commit/799e5cc1bc9d09b1666ec3d15cdb47935bbcbf54))
* stichwort-Modul mit Vorschlags-Repo ([116130c](https://github.com/rubenvitt/lifeline-hub/commit/116130c702bfe8699101e1110f7594377c8535e2))
* Stichwort-Startliste beim Org-Bootstrap seeden ([bca7ddd](https://github.com/rubenvitt/lifeline-hub/commit/bca7ddd50741950e3ca3dfe1c32062e57611758b))
* Stichwort-Vorschlag-Endpunkte (GET alle, POST/DELETE Admin) ([f2ac1a4](https://github.com/rubenvitt/lifeline-hub/commit/f2ac1a48419f9a7ec4fdd9c5ad57439b152b8b11))
* **tiere:** TiereDetailPage (Vollseite, einspaltig) + Route /tiere/:tierId (LFH-147) ([03c079e](https://github.com/rubenvitt/lifeline-hub/commit/03c079eeb18b31a04276751c74a851fb9bb830a0))
* **tier:** Migration 0031 einsatz_tier + DB-CHECK-Test ([19d4ffd](https://github.com/rubenvitt/lifeline-hub/commit/19d4ffd6129543f8f0e6571fcb07bf5039e526d0))
* **tier:** mod.rs Enums + Status-Maschine + TierAnzeige ([54fae1b](https://github.com/rubenvitt/lifeline-hub/commit/54fae1b9eda1f29e7f724d9f6a5b41a28911587a))
* **tier:** repo.rs CRUD + Status + Soft-Delete (8 Tests grün) ([c318ff1](https://github.com/rubenvitt/lifeline-hub/commit/c318ff16ef0d8484b4ea11b43e8b9769c9645f9f))
* **tier:** Routen (CRUD/Status/Storno/Export/SSE) + Mount ([058ba32](https://github.com/rubenvitt/lifeline-hub/commit/058ba3254f69dbf85161ffffa0198ae648d5811f))
* **uhs:** ?neu=1 öffnet Anlegen-Drawer für Palette-Schnellaktion (LFH-11) ([520cd49](https://github.com/rubenvitt/lifeline-hub/commit/520cd49cec46fc3f29b7ca86db0015ee30a54ada))
* **uhs:** belegung_repo (eintritt/wechsel/austritt + Auto-Aufbereitung + Reservierungs-Logik) ([9d546a2](https://github.com/rubenvitt/lifeline-hub/commit/9d546a28c1b4ca5827acecbcbbddbc4d8119c36d))
* **uhs:** Grundriss – Patient-Aktionen als Icons, Drag in Wartebereich/Transport, einheitliche Kartengröße (LFH-17) ([08226e9](https://github.com/rubenvitt/lifeline-hub/commit/08226e9ed13a472da8e4bb2be462f86fcdecaaa9))
* **uhs:** Modul-Skelett mit Enums, Status-Maschine, Anzeige-Structs ([a298cc3](https://github.com/rubenvitt/lifeline-hub/commit/a298cc3e1c238d1e75ca9c02cd0964fd5c260d54))
* **uhs:** Patient-Klick öffnet Detail-Drawer + Verbleib/Entlassung mit Art-Wahl (LFH-17) ([65ff4be](https://github.com/rubenvitt/lifeline-hub/commit/65ff4be639c7ef4a8b79ab3588c0c44c16f6eb38))
* **uhs:** platz_repo (CRUD, Verfügbarkeit mit Reservierung, Soft-Delete) ([1f03adb](https://github.com/rubenvitt/lifeline-hub/commit/1f03adbfa5c9cd7570f0d298d93b28691333f4ef))
* **uhs:** Plätze nach Typ + Menge anlegen (Auto-Naming) (LFH-16) ([94dc3d4](https://github.com/rubenvitt/lifeline-hub/commit/94dc3d49e6a8586642f28af7300e291d72753fb8))
* **uhs:** repo (CRUD, Status-Maschine, Soft-Delete mit Belegungs-Check) ([1852aad](https://github.com/rubenvitt/lifeline-hub/commit/1852aadada1ec882539d5c52c8476db409bd914e))
* zentrales error-Modul mit AppError und IntoResponse ([cf56c2c](https://github.com/rubenvitt/lifeline-hub/commit/cf56c2c211210a59ad0837d6e8dafb9768fdaa2d))

### Bug Fixes

* **admin-einstellungen:** 5 Review-Findings behoben (A–E) ([2ab9e9d](https://github.com/rubenvitt/lifeline-hub/commit/2ab9e9d09e7ed1ff85e04cc5bf15449bef405de6))
* **anzeige:** Org-Default greift ohne Einsatz-Override (LFH-136) ([899f92e](https://github.com/rubenvitt/lifeline-hub/commit/899f92ea21a83ba7e84e34978e7f258a2afda40e))
* **auftrag:** Doppel-Vollzug (422) und doppelten Empfänger-Filter (400) abweisen (Review LFH-52) ([d27a402](https://github.com/rubenvitt/lifeline-hub/commit/d27a4021c6ab61ac79a1d5d4349d5eb378249bea))
* **auftrag:** Vollzug atomar – ETB-Meldung + Vollzug-Achse + Abnahme in einem Commit, Abnahme idempotent (Review LFH-91) ([14cd694](https://github.com/rubenvitt/lifeline-hub/commit/14cd69425a2863845e64173ab6681a20825fb114))
* **be:** aktualisiere mit Entwurf-Status-Guard absichern (LFH-48) ([6246b02](https://github.com/rubenvitt/lifeline-hub/commit/6246b0236286af0717344a04356780439bc73171))
* **befehl:** AuftraegeListe — toten einsatz-Prop entfernt + Titel auf Aufträge (LFH-64) ([8c8f535](https://github.com/rubenvitt/lifeline-hub/commit/8c8f5353ee9d11d8267b6146d9309e2ea46e71b9))
* **befehl:** Migration 0073→0074 (Nummernkollision mit LFH-109 Sprechgruppe) ([6539168](https://github.com/rubenvitt/lifeline-hub/commit/6539168f9373eedf43d8efa8cbc34e7678b6a3c9))
* **be:** KRITIS-bbox auf gültigen Bereich + Maximalfläche begrenzen (LFH-69) ([ec29958](https://github.com/rubenvitt/lifeline-hub/commit/ec299587a27b185d2aaa42125a9007ca7d29181a))
* **be:** Lagebericht-Fortschreibung übernimmt Vorgänger-Inhalte (LFH-65) ([76857c0](https://github.com/rubenvitt/lifeline-hub/commit/76857c0419bab33b503a9c65dfe632b57190bee0))
* **be:** NINA-Warnungstitel auf Deutsch (serde_json sortiert i18nTitle-Keys → vorher Arabisch) (LFH-69) ([0056680](https://github.com/rubenvitt/lifeline-hub/commit/005668036f68d2fd3d2a321a7f5713914db5fe50))
* **be:** pruefe_fuehrer mit einsatz_id-Prädikat + HTTP-Tests für Org-Isolation/Abschluss der Einheiten-Routen ([26946db](https://github.com/rubenvitt/lifeline-hub/commit/26946dbee59e879c349126ea9048c715e001b714))
* **br:** aktueller_br_id in Kräfte-Listen + Sidebar-Filter (LFH-14) ([11e6777](https://github.com/rubenvitt/lifeline-hub/commit/11e6777810ae74f5a1c6a845581a908c32508dae))
* **br:** Migration-0062 FK-sicher (no-transaction) + BR-SSE-Listener (LFH-14) ([25e77a5](https://github.com/rubenvitt/lifeline-hub/commit/25e77a5ace2e3874ee2f21043c7158ea618bb5ef))
* **br:** SSE einheit/fahrzeug + ETB-Objektname + Test-Luecken (LFH-14) ([3188bb1](https://github.com/rubenvitt/lifeline-hub/commit/3188bb1746dddac2dd6f33899d119d8810a88f97))
* **br:** stornierten BR + austritt-br_id absichern (LFH-14) ([7345cc5](https://github.com/rubenvitt/lifeline-hub/commit/7345cc53e657eb77e76482095b2783429e4fb12d))
* **chat:** Edit/Löschen auf Schreibrecht gaten + toten SEITENGROESSE_CHAT-Export entfernen (LFH-50) ([5599632](https://github.com/rubenvitt/lifeline-hub/commit/5599632a250b6cbbadafa4641e08969b26e1c484))
* **chat:** eigene Absendung springt, Review-Nachzüge (LFH-466) ([3e23330](https://github.com/rubenvitt/lifeline-hub/commit/3e23330b6df1383765db790b97f9315beaf212de))
* **chat:** Review-Findings LFH-103 – Bezug-Tag-Guard, Label-Konvention, Testabdeckung ([eb1ed48](https://github.com/rubenvitt/lifeline-hub/commit/eb1ed48e38828c0b3c13272f0102beb61d55a622))
* **ci:** Changelog-Preset auf die Version pinnen, die semantic-release trägt ([18b9bc0](https://github.com/rubenvitt/lifeline-hub/commit/18b9bc048ba1da2841a5bf7979f89591f428820a)), closes [#LFH-527](https://github.com/rubenvitt/lifeline-hub/issues/LFH-527)
* **ci:** ClickUp-Verknüpfung im PR-Template braucht die Raute ([929235a](https://github.com/rubenvitt/lifeline-hub/commit/929235a8631e1984925e527eb5c3be2a6be38175))
* **ci:** Plattenplatz auf dem Runner schaffen, Debug-Info reduzieren ([6008493](https://github.com/rubenvitt/lifeline-hub/commit/60084932d641326c296758697f8812f2472a469b))
* **ci:** Playwright-Fristen an die Runner-Hardware, Coverage-Flags reparieren ([9e249b7](https://github.com/rubenvitt/lifeline-hub/commit/9e249b7b021e0a92d41bd9b56aacf3d8904a6886))
* **ci:** Release-Lauf nicht durch einen Folge-Push abbrechen ([7749aac](https://github.com/rubenvitt/lifeline-hub/commit/7749aace4220604aea8d28be4619a4a2027f0d36))
* **ci:** Timeouts an einen kalten Lauf anpassen, Cache-Teufelskreis brechen ([1ceda12](https://github.com/rubenvitt/lifeline-hub/commit/1ceda1265618307c8f2bb92d72613f2283ea0abe))
* **ci:** Zeitzone für den Testlauf festnageln, Coverage-Timeout erhöhen ([766ce78](https://github.com/rubenvitt/lifeline-hub/commit/766ce78f15cea548de93c3342c7a04c4fecf9541))
* **command-palette:** Full-AK5 Schreibrecht-Filter für Schnellaktionen + PersonenPage-Guard + Review-Minors (LFH-11) ([d09610a](https://github.com/rubenvitt/lifeline-hub/commit/d09610a0ed8bf73dc9e7b4921ce83660911f61b1))
* **command-palette:** German-Schlagworte + IconType + Rollen-Lock-Test für Schnellaktion (LFH-11) ([250097b](https://github.com/rubenvitt/lifeline-hub/commit/250097bada211774c1270cf029ab2afeac5f2a90))
* deaktivierten Ziel-Benutzer als 409 ablehnen + Test ([8d5cc46](https://github.com/rubenvitt/lifeline-hub/commit/8d5cc46bcbe1a27b1cf71498cb24e5ae70622135))
* **deeplinks:** bestätigte Review-Findings abgearbeitet (LFH-25, Phase 4) ([484f890](https://github.com/rubenvitt/lifeline-hub/commit/484f8908f99a99a22769860ca0f0b022516829a8))
* **deps:** aktualisiere verwundbare nanoid-Transitivabhängigkeit ([075c2ac](https://github.com/rubenvitt/lifeline-hub/commit/075c2ac709eff57d27d101501e4ac32b013268e7))
* **deps:** brace-expansion >=2.1.2 & js-yaml >=4.3.0 per Override erzwingen ([6d19542](https://github.com/rubenvitt/lifeline-hub/commit/6d195429070d9336eac162ed4a692d180da3010a))
* **deps:** js-yaml-Override nachziehen, maplibre-gl auf gepatchte Version heben ([41a10c3](https://github.com/rubenvitt/lifeline-hub/commit/41a10c3565ed2b154a85092498e4cb1647f6eb3d))
* **deps:** zieht den nanoid-Override auf das verschärfte Advisory nach ([bc77cee](https://github.com/rubenvitt/lifeline-hub/commit/bc77cee857f8e55e3485d2e5152c43fdf0ff1083))
* Einsatz-Workspace horizontal anordnen (inneres Layout hasSider) ([d9b81c1](https://github.com/rubenvitt/lifeline-hub/commit/d9b81c16fffde87b87271a22f463a85ef02a7420))
* **einsatz:** Auftrags-Nummernkreis-Freeze ignoriert lfd_nr IS NULL (Review LFH-133) ([8b0de2f](https://github.com/rubenvitt/lifeline-hub/commit/8b0de2fbbcb010536ff1e36d1a5ae59f1bafbf55))
* **einsatz:** nicht-ausblendbare Module nie sperrbar (Selbst-Aussperr-Schutz) (LFH-132) ([3ebef96](https://github.com/rubenvitt/lifeline-hub/commit/3ebef9604423e010da188fed9881b04352c9beed))
* **einsatz:** Schwärzung erfasst Verbleib-Cache + Tier-Kennzeichnung (Review LFH-135) ([d1a4991](https://github.com/rubenvitt/lifeline-hub/commit/d1a4991b31e6bad3043983f7296d65c5515793ea))
* **einsatz:** Sofortalarm-Megafon im Header immer weiß ([2adffd4](https://github.com/rubenvitt/lifeline-hub/commit/2adffd4780273f2ae38c6a7a0b29c9460260fd66))
* **einsatz:** ungültige Zeitzone crasht das Zeit-Rendering nicht mehr (Review LFH-136) ([2047f33](https://github.com/rubenvitt/lifeline-hub/commit/2047f33997a8b71253f108e2dc9c5dac87f7b602))
* **erinnerung:** Cross-Einsatz-Guard für Sachbezug + ETB→Auftrag-Tests (Review [#1](https://github.com/rubenvitt/lifeline-hub/issues/1), [#4](https://github.com/rubenvitt/lifeline-hub/issues/4)) ([f99f157](https://github.com/rubenvitt/lifeline-hub/commit/f99f157b8e9b2773892b2d22dbb2f1213f2a00fd))
* **etb:** AFTER DELETE-Trigger hält FTS-Index bei Cascade-Delete synchron ([bbaa751](https://github.com/rubenvitt/lifeline-hub/commit/bbaa75144fc7ea5bb29f0b673e767bd83e7c35fa))
* **etb:** Enter bei leerem /-Menü + Feld-Button-Reset (LFH-72) ([84c54db](https://github.com/rubenvitt/lifeline-hub/commit/84c54db7b6036bc439d1f970e2b6b9b17dc23679))
* **etb:** ereigniszeit-Format vereinheitlicht + Modell-Tests ergänzt (LFH-72) ([3c2e7b8](https://github.com/rubenvitt/lifeline-hub/commit/3c2e7b8fd398aea61692ecd5d783f2bfb685bb99))
* **etb:** Felder-Erfassung im Berichtigungsmodus erhalten + Enter-Guard (LFH-72) ([d6a4d90](https://github.com/rubenvitt/lifeline-hub/commit/d6a4d90fa0871684492912c6472ef0452dcfb397))
* **etb:** FTS5-MATCH ohne Alias + Volltextsuche-/Filter-Tests ([8e6e38c](https://github.com/rubenvitt/lifeline-hub/commit/8e6e38c8862fe320f976055a6fc82eb75b02982e))
* **etb:** Live-Publish loggt Serialisierungsfehler + Beobachter-Test gehärtet ([bd9470a](https://github.com/rubenvitt/lifeline-hub/commit/bd9470aba1a30f967a5755cbafc97833dd2e8196))
* **etb:** SlashMenu Escape bei leerem Ergebnis + Tastatur-Nav-Test (LFH-72) ([1e7fc96](https://github.com/rubenvitt/lifeline-hub/commit/1e7fc967301aa65115a092ce77c6768ce14c2966))
* **fe:** AttributionControl-Ref im Init-Cleanup nullen (StrictMode-Remount-Crash) (LFH-29) ([dacfa73](https://github.com/rubenvitt/lifeline-hub/commit/dacfa73834b3d1a3911636c2bbf56bec84001eb6))
* **fe:** Basemap-Switcher nicht-konfigurierte Modi deaktivieren ([d384258](https://github.com/rubenvitt/lifeline-hub/commit/d3842588017e8aaa4dbc762c0a9f9e053e61345a))
* **fe:** Gefahren-Button zeigt die Gefahrenmatrix statt Lagekarte (LFH-74) ([bfe836e](https://github.com/rubenvitt/lifeline-hub/commit/bfe836ee7d215ede40de36155b8137e19d24f5c2))
* **fe:** GefahrenPage Live-Stream, Fehler-/Read-only-Hinweise, robuste Zell-Farbe (LFH-53) ([8df770a](https://github.com/rubenvitt/lifeline-hub/commit/8df770abd4e40d945c7cc039f6027c8728ca4117))
* **fe:** kein allowClear im Org-Default-Select (Review-Fix) ([ee17e4d](https://github.com/rubenvitt/lifeline-hub/commit/ee17e4d4cdf5463604ade4deaaa0e1854cb49a72))
* **fe:** KRITIS ab Zoom 10 + Hinweis statt stiller Leere; Detail-Popup für Fachebenen-Objekte (LFH-69) ([7e1f8b9](https://github.com/rubenvitt/lifeline-hub/commit/7e1f8b98d80684221bfdd5470dc31b0bae6ed638))
* **fe:** KRITIS lädt initial + nur ab Mindest-Zoom (LFH-69) ([9fa8b36](https://github.com/rubenvitt/lifeline-hub/commit/9fa8b36e8fc4bd1b0b13a0ac63a744e674cf9a64))
* **fe:** KRITIS-Website-Link gegen javascript:-URI-XSS absichern (LFH-69) ([a73c40d](https://github.com/rubenvitt/lifeline-hub/commit/a73c40deefd99e7154828c15b8818c4fc6ecc047))
* **fe:** Ladezustand + personen-Guard im Patienten-Tab (LFH-10) ([6ff9466](https://github.com/rubenvitt/lifeline-hub/commit/6ff9466ef9b36a61dda4696c2a7c411d4b4c4319))
* **fe:** Lage-Dashboard a11y (Tastatur), Breadcrumb-Konsistenz, Infrastruktur-Kachel entdoppelt (LFH-47) ([241bb7f](https://github.com/rubenvitt/lifeline-hub/commit/241bb7ffebc69fccf477fba89f1875b2ea0a3d16))
* **fe:** Lagebericht-Freigabe speichert Editor-Inhalt vorab (kein falsches „leer") ([e6cb89d](https://github.com/rubenvitt/lifeline-hub/commit/e6cb89d140668f7f6d6ba7756b853241e11323cc))
* **fe:** Lagekarte über EINE SSE-Verbindung — Zonen-POST hing am HTTP/1.1-Limit ([e4e7b23](https://github.com/rubenvitt/lifeline-hub/commit/e4e7b2378805f3a2c3ca2bb7ffa0dfc4f7433972))
* **fe:** Lagekarte-Zonen/Abschnitte live sichtbar — setData robust gegen "Style lädt" ([201615b](https://github.com/rubenvitt/lifeline-hub/commit/201615bf0a1bc4084436341b1bddc62f33f67f39))
* **fe:** Modul-Hervorhebung auf UHS-Sub-Routen erhalten ([6cac74e](https://github.com/rubenvitt/lifeline-hub/commit/6cac74e5e571aefc18a741c7930d23289cf737ce))
* **fe:** Stärke teilweise ausfüllbar — leere Felder zählen als 0 ([3afbca4](https://github.com/rubenvitt/lifeline-hub/commit/3afbca46e43fbe93cc6ff69894849a3af9184760))
* **fe:** UHS-Grundriss-DnD — Platz-Karte ohne Drop-Zone verschieben ([46dc7d5](https://github.com/rubenvitt/lifeline-hub/commit/46dc7d5e7f17210096f29bd244a5980a2d7af33a))
* **fe:** Unterabschnitt-Filter zeigt Kräfte korrekt + Formatter-Dedup (LFH-49) ([ce642f8](https://github.com/rubenvitt/lifeline-hub/commit/ce642f80b35a87b4ff58f4443c136b168b40e0f8))
* **fe:** Warnstufen-Farbe auf Tabellenzelle statt Select (LFH-53) ([9eec4a0](https://github.com/rubenvitt/lifeline-hub/commit/9eec4a06b54970d3bd2f4c0c1f5fafe8b36ff1d7))
* **fe:** Zeichnungen überleben Basemap-Wechsel bei Vektor-Styles (Lage) ([7e3a25e](https://github.com/rubenvitt/lifeline-hub/commit/7e3a25e1f6ec2efb7166c54056e459e23f513609))
* **fe:** Zell-Detail (beschreibung/gemeldet_von) editierbar + Clobber-Schutz, Gefahrentyp-Optionen symmetrisch sperren (LFH-53) ([a2c4bd6](https://github.com/rubenvitt/lifeline-hub/commit/a2c4bd6f18d77756a58b0be1f11d8899a409d098))
* **fe:** Zonen-/Marker-/Zeichen-Auswahl gegenseitig ausschließen (L-3) ([2935d7b](https://github.com/rubenvitt/lifeline-hub/commit/2935d7b8983bf63ca6da51afc80be57d261f26e2))
* **fe:** Zonen-Inspector über der Karte statt unterhalb (Lage) ([588abf7](https://github.com/rubenvitt/lifeline-hub/commit/588abf71e4d4e10a9a4b8e02e38fe2dc5fafa434))
* **frontend:** /me-Bootstrap-Effekt mit Cleanup gegen setState nach Unmount ([bd74cb9](https://github.com/rubenvitt/lifeline-hub/commit/bd74cb99b76b07f93b2bdb1f5bd2c48141e40142))
* **frontend:** BenutzerPage admin-Gate und Beobachter-Read-only-Test ([dedfb10](https://github.com/rubenvitt/lifeline-hub/commit/dedfb1020fc3e5b8772651f963a7bbceb1d41c7d))
* **frontend:** Build-Artefakte gitignoren, Favicon-Farbe und typecheck-Hinweis ([ad98ab7](https://github.com/rubenvitt/lifeline-hub/commit/ad98ab7f8529b4edbea1011fbed0595721ca0d24))
* **frontend:** E2E-Locator exact + Playwright lädt .env.local ([194398a](https://github.com/rubenvitt/lifeline-hub/commit/194398ac22c135d226424d001f87b1a923fc3ab4))
* **frontend:** Offline-Puffer meldet abgelehnte Einträge statt sie still zu verwerfen ([19b29de](https://github.com/rubenvitt/lifeline-hub/commit/19b29de07b11b0d9d47246cf6e11346aaaad362b))
* **frontend:** testing-library cleanup nach jedem Test registrieren ([784587d](https://github.com/rubenvitt/lifeline-hub/commit/784587d3ec0cef5a6a656ea5c91fc82d14cc07c7))
* **frontend:** TS-Config an TypeScript 5.9 anpassen (noEmit/composite) ([5b97c08](https://github.com/rubenvitt/lifeline-hub/commit/5b97c08cb7644bc6b49f9e7194f5245a4d9b6b01))
* **gate:** Node im Gate pinnen, Advisories nachziehen, drei Tests entrasen ([b22643d](https://github.com/rubenvitt/lifeline-hub/commit/b22643d9ce0d933e4cd4cea703b9a5b002aa0474))
* **gefahren:** Deeplink-Auswahl überlebt StrictMode-Doppeleffekt (LFH-150) ([a816429](https://github.com/rubenvitt/lifeline-hub/commit/a816429ef1dac886acc1635933af3879a18f6e1e))
* **geocoding:** vergifteten Bucket-Mutex tolerieren (kein Request-Crash) + Test-Stub ohne Shutdown-Panic ([ad2939f](https://github.com/rubenvitt/lifeline-hub/commit/ad2939f26b273ce3e2664199643ca5eb8179ac6f))
* **km3:** Einheitsführer statt Führer in sichtbaren Texten (Label, ETB, Validierung) ([6d3a92b](https://github.com/rubenvitt/lifeline-hub/commit/6d3a92b531b5a69960ad09aa0ffa5d7026a0f26a))
* **koordinaten:** formatiere fällt bei out-of-range projiziert auf WGS84 zurück (kein Render-Crash) ([5eecaa9](https://github.com/rubenvitt/lifeline-hub/commit/5eecaa9aa28b18cdf742e6c80c7c4f482a63ab9b))
* **koordinaten:** Inspector schließt Einsatzort über die echte einsatzId aus (nicht id 0) ([6e78361](https://github.com/rubenvitt/lifeline-hub/commit/6e783612c5ebca240bc459996acf594cb47ed7f6))
* **koordinaten:** KoordinatenEingabe reicht status=warning durch + Live-Switch-Test ([f449222](https://github.com/rubenvitt/lifeline-hub/commit/f449222f13cf12bc942876ac2fb3f984fee6073c))
* **koordinaten:** Sidebar schließt Einsatzort über echte einsatzId aus + ortCache-Test-Isolation ([0bf90b2](https://github.com/rubenvitt/lifeline-hub/commit/0bf90b2e5df914d399d03d645c5f0ecbfdc609e3))
* **koordinaten:** useOrtVorschau debounct auch den ersten Wert (kein Mount-Fire) + Test härtet Gating ([c936a63](https://github.com/rubenvitt/lifeline-hub/commit/c936a63692e82648410d8e9fd284dc6e3981bc6b))
* **kraefteliste:** die Zierde ist ein Piktogramm, kein Emoji ([86768b2](https://github.com/rubenvitt/lifeline-hub/commit/86768b27334ea2b91d0955485cfa4597ba0be2ba))
* **lagekarte:** die Aktionen der Detail-Karte stapeln, statt aus ihr zu laufen ([334f20f](https://github.com/rubenvitt/lifeline-hub/commit/334f20f26c6a75b0b11f24bda01580a193d88512))
* **lfh-114:** clamd-Timeout + ERROR-Antworten sauber klassifizieren ([d38036d](https://github.com/rubenvitt/lifeline-hub/commit/d38036db29afec90f1d2b91cb1f127a9b86a3bbb))
* **lfh-115:** Org-Isolation — Cross-Org-Lesezugriff der Führungskraft schließen ([c6ef570](https://github.com/rubenvitt/lifeline-hub/commit/c6ef570905cbbbb601726d8bf5a1c1b47dc35189))
* **lfh-116:** Anhang-Download & -Metadaten bei soft-gelöschter Chat-Nachricht sperren ([ffb864c](https://github.com/rubenvitt/lifeline-hub/commit/ffb864c2808ad0da7f2557184ea53a9571e0df3a))
* **lfh-118:** kein Fehlalarm auf CRUD-erinnerung-Events (nur scheduler-Fälligkeit alarmiert) ([89d287a](https://github.com/rubenvitt/lifeline-hub/commit/89d287aea9c90f83f1014f9e60a37d196ea66dc5))
* **lfh-119:** uhs-typ-CHECK FK-sicher ohne 'bereitstellungsraum' rebuilden ([1ffdc74](https://github.com/rubenvitt/lifeline-hub/commit/1ffdc740c4f02dd22930c5bfa6f0f5380e57d4f4))
* **lfh-120:** Review-Nachzug — ZugriffArt + ErinnerungStatus als Schema-Anker ([42c2700](https://github.com/rubenvitt/lifeline-hub/commit/42c2700e23479c033fd962c9a0cf2748c32558b8))
* **lfh-145:** zeichnen.ts – starten() verwirft offenen Entwurf beim Moduswechsel ([593085e](https://github.com/rubenvitt/lifeline-hub/commit/593085ef2d34ef9215d9a2c0dc224b7ca231e37c))
* **lfh-145:** Zone→Zone-Wechsel gleichen Modus (Nonce erzwingt Entwurf-Cleanup) + Verwerfen während Speichern deaktivieren ([1ff0a63](https://github.com/rubenvitt/lifeline-hub/commit/1ff0a63be25fd0ddf9f910d0421a82b85e34138a))
* **lfh-156:** useQueryParamSelektion klont searchParams statt In-place-Mutation ([8dbae7e](https://github.com/rubenvitt/lifeline-hub/commit/8dbae7ef1190218ab67dece311b87890331fac57))
* **lfh-159:** letztes Drawer width→size (BereitstellungsraeumePage) ([dd062e3](https://github.com/rubenvitt/lifeline-hub/commit/dd062e35377fd633b6f5fe5287e96799bc8a4382))
* **lfh-164:** vorbestehende eslint-Errors grün machen ([ed6297e](https://github.com/rubenvitt/lifeline-hub/commit/ed6297e1e5c77d1e60b7c34db4b7314c8f57f85e))
* **lfh-166:** exhaustive-deps-Warnings + tote eslint-disable bereinigen ([47134d3](https://github.com/rubenvitt/lifeline-hub/commit/47134d37236dbe7266589766653d2ad39cf683a3))
* **lfh-167:** Review-Findings am Liste-Modul (a11y-Semantik, Loading-Empty, Aktionsfarbe) ([cd1b9f0](https://github.com/rubenvitt/lifeline-hub/commit/cd1b9f0f0213c1a6e6ee2c332f0e6c8397b58d59))
* **lfh-170:** freies_zeichen in EinsatzKontext-Guard-Allowlist (LFH-121) ([95dc9b6](https://github.com/rubenvitt/lifeline-hub/commit/95dc9b6300a9c985af65a0a4339f59bbd38761ff))
* **lfh-173:** Review-Findings — Marker-Pinning, Icon-Lockout, Aufräumen ([b907c88](https://github.com/rubenvitt/lifeline-hub/commit/b907c880887da57e252623917e0e1dcc51b2366a))
* **lfh-175:** Review — Unmount-Guard für offenen Spider; Plan-Doc nachziehen ([14187f0](https://github.com/rubenvitt/lifeline-hub/commit/14187f06b42be0bdc37fe3daf00efa6f33736677))
* **lfh-181:** Review-Findings — Disk-Cleanup, Read-Timeout, Attribution-Pflicht ([af2757f](https://github.com/rubenvitt/lifeline-hub/commit/af2757f9e0892b16939931f63657b102bde761ab))
* **lfh-182:** Key-Log-Leak + contains_secret-False-Positive + Cleanup (Review [#1](https://github.com/rubenvitt/lifeline-hub/issues/1)/[#2](https://github.com/rubenvitt/lifeline-hub/issues/2)/[#12](https://github.com/rubenvitt/lifeline-hub/issues/12)/[#13](https://github.com/rubenvitt/lifeline-hub/issues/13)) ([c22e7e8](https://github.com/rubenvitt/lifeline-hub/commit/c22e7e85312ee2c953cd943a94702d4bcd745fc6))
* **lfh-182:** Slot-Identität inkl. art (Review [#5](https://github.com/rubenvitt/lifeline-hub/issues/5)) ([c912495](https://github.com/rubenvitt/lifeline-hub/commit/c912495857c04cf955ea692b16b1d59f81f00e4f))
* **lfh-182:** SSRF — ip_ist_intern fängt IPv6-eingebettetes IPv4 (Review [#4](https://github.com/rubenvitt/lifeline-hub/issues/4)) ([916ad4c](https://github.com/rubenvitt/lifeline-hub/commit/916ad4cd53f7794968be3096da16d821da9b59d9))
* **lfh-182:** transformRequest absolutiert root-relative Proxy-URLs (Browser-Smoke) ([3e314f1](https://github.com/rubenvitt/lifeline-hub/commit/3e314f1905872e22c93d6d95692078bdd71209e2))
* **lfh-182:** Walker schont fremde URI-Schemata (Review [#6](https://github.com/rubenvitt/lifeline-hub/issues/6)) ([4ca7f26](https://github.com/rubenvitt/lifeline-hub/commit/4ca7f26c2a6e2939c93ebc96798c3d916beb9c26))
* **lfh-183:** Review — RowNotFound-Kontrakt im Swap + Erfolgs-Finalisierung extrahiert & unit-getestet ([ddd5325](https://github.com/rubenvitt/lifeline-hub/commit/ddd5325ee3cb228803338691947f6e82b9b0a1b0))
* **lfh-185:** Review — validiere_format-Kommentar (400 statt 422) + Negativ-Test ([4c3d35e](https://github.com/rubenvitt/lifeline-hub/commit/4c3d35e62b13711e51bab2a94516685554d3f339))
* **lfh-187:** Review-Findings — TOCTOU-Fix, quell_url-Update, Test-/Doc-Lücken ([20a51d4](https://github.com/rubenvitt/lifeline-hub/commit/20a51d4c3d9b1b1ddc7452c77c74680fa65ee2c2))
* **lfh-190:** Cache-Pool-Fehler degradiert auf Direkt-Fetch (Review) ([53e9730](https://github.com/rubenvitt/lifeline-hub/commit/53e97307b286bb71157e7f0d6b2270dd3f54ce32))
* **lfh-192:** Proxy-Switch für protomaps sichtbar an, Integrationstest deterministisch, Doku-Kommentare ([6f7724c](https://github.com/rubenvitt/lifeline-hub/commit/6f7724c3ec69e80d46dc41cfe34d0c0be052bba3))
* **lfh-195:** karten-build auf korrektes Image (versatiles/versatiles-planetiler) ([1d44a6e](https://github.com/rubenvitt/lifeline-hub/commit/1d44a6ef0d2a6b03eb9c838da96e49401f586e52))
* **lfh-195:** karten-build CLI korrigiert (--area/--format/--checksum, CURDIR) ([48f0da3](https://github.com/rubenvitt/lifeline-hub/commit/48f0da3ff5b377e9f734b3c2df2b8cdf7003f1c4))
* **lfh-195:** Katalog-Modal-Text auf Eigenbau statt Community-Repo ([cbe14c6](https://github.com/rubenvitt/lifeline-hub/commit/cbe14c6d4e1d23c0162622c95fe56ace50b636b1))
* **lfh-195:** offline_tiles härten (z/x/y-Range-Guard + canonicalize-Containment) ([de34734](https://github.com/rubenvitt/lifeline-hub/commit/de34734bd67a42d5b6f37b5d0c96cab3fc6f8540))
* **lfh-195:** offlineStyle 'landuse'->'land' (Shortbread verifiziert) + karten-build Output in result/ ([2ba20c5](https://github.com/rubenvitt/lifeline-hub/commit/2ba20c5984ac1690b2fe4202958a3c7ce772c9d0))
* **lfh-195:** Plan — Tile-URL root-relativ (kein new URL), Fonts-Route .pbf-Strip ([852c7ed](https://github.com/rubenvitt/lifeline-hub/commit/852c7ed90a45681a9014430e8dac6003ad74ddb5))
* **lfh-195:** Reader-Cache bei Karten-Löschen/-Ersetzen invalidieren; oeffne_readonly ohne URI-Escaping ([98f1b83](https://github.com/rubenvitt/lifeline-hub/commit/98f1b83ef60612b8965305c313823258464ea9ea))
* **lfh-196:** Migration 0079 — verwaiste Proxy-Slots vor Quelle-Delete löschen; Katalog-Doc ([12e104e](https://github.com/rubenvitt/lifeline-hub/commit/12e104e7a0cac662610c186a929fe9b0a37c9cc5))
* **lfh-196:** Migration 0079 auf Original zurueck + 0080 fuer Waisen-Slot-Bereinigung ([d2cf89c](https://github.com/rubenvitt/lifeline-hub/commit/d2cf89c91b11536f8f4c7c326a619aeb31447533))
* **lfh-197:** distinkte name-Props für die zwei Basemap-Radio-Gruppen ([8f12703](https://github.com/rubenvitt/lifeline-hub/commit/8f12703315460e83b19ee3edfe5489c1c3bd5162))
* **lfh-199:** Review — Manifest-Fetch timeboxen + TTL-Cache + Größen-Guard ([716b633](https://github.com/rubenvitt/lifeline-hub/commit/716b6336db90a9cc25bba6fa4650c83c63895d6d))
* **lfh-200:** karten-build ehrt AREA — stale Region-PBFs vor Build löschen ([e12d249](https://github.com/rubenvitt/lifeline-hub/commit/e12d249d00f3322fd75d3c07a07a747dd1d30946))
* **lfh-201:** Remote-Katalog erlaubt http für Loopback (lokaler MinIO-Dev) ([5b402ae](https://github.com/rubenvitt/lifeline-hub/commit/5b402ae86bbde56928dfb7416b5b78000003ce1c))
* **lfh-201:** S3 put_datei via WriteMultipart (Part-Größe ≥5MiB) + Abort bei Fehler ([d953b32](https://github.com/rubenvitt/lifeline-hub/commit/d953b3201862c3c3952b6ffbe2efe93f10dea897))
* **lfh-201:** seed_bestand unterscheidet 'kein Manifest' von Lesefehler (kein Katalog-Wipe) ([1223339](https://github.com/rubenvitt/lifeline-hub/commit/1223339c1941f5063bc93aacc7367ffb489de020))
* **lfh-202:** karten-service lädt die gebaute AREA-Datei hoch (nicht die verzeichnis-erste) ([e902f27](https://github.com/rubenvitt/lifeline-hub/commit/e902f27018bad835af50e46834ebc48b8c69b96c))
* **lfh-203:** karten_service_token als GeheimesPasswort (Debug-Maskierung, wie admin_password) ([06aed2a](https://github.com/rubenvitt/lifeline-hub/commit/06aed2a03d565eeb770d978d059b86e83d27bf27))
* **lfh-206:** kein „Update verfügbar" auf ungebaute Platzhalter (Aktualisieren lief auf TODO-URL) ([d407ce6](https://github.com/rubenvitt/lifeline-hub/commit/d407ce65568901bed4653a59adfce2b25b4cf07e))
* **lfh-208:** Klick-Selektion während exklusiver Karten-Modi sperren (kein Doppel-Panel) ([f49892c](https://github.com/rubenvitt/lifeline-hub/commit/f49892c21d35ae0121c8d048dc09c8ec49e8425d))
* **lfh-209:** Review-Findings — DSGVO-Schwärzung freies_zeichen.label + Doppelklick-Duplikat ([999d1b8](https://github.com/rubenvitt/lifeline-hub/commit/999d1b85d9a19e5cd9d059ba9df82e57a17f0325))
* **lfh-214:** ETB-Erfassungsfeld verschwindet nach Absenden unter StrictMode ([eaf769a](https://github.com/rubenvitt/lifeline-hub/commit/eaf769a7aaf5410aa3f64ab9fda61fe3eae1757a))
* **lfh-215:** bare-Prefix-Query-Keys ins queryKeys-Registry ziehen ([841698c](https://github.com/rubenvitt/lifeline-hub/commit/841698c4741c4dc6086e689b5333223dbba3b7e7))
* **lfh-216:** idb-Persistenz aus setEntwuerfe-Updater ziehen ([c6485ea](https://github.com/rubenvitt/lifeline-hub/commit/c6485eadabc75cd59bdc6ff4bf5b994768a73f79))
* **lfh-220:** Review-Findings — Overflow-Guard + Test-Luecken (Strang C) ([ad1d246](https://github.com/rubenvitt/lifeline-hub/commit/ad1d2460fbe09611bfb7ff3e62adb13853997fdf))
* **lfh-222:** Review-Nacharbeit — Permit-Leck, Login-Andrang, HTTP/2, Testlücken ([09f977e](https://github.com/rubenvitt/lifeline-hub/commit/09f977eb131240b902cebd292f0f040dc4b2e225))
* **lfh-227:** F01 Live-Kanal-Modul-AuthZ — Post-Filter statt neun Türen ([d320352](https://github.com/rubenvitt/lifeline-hub/commit/d320352dacc319b44691605a5c3e09336f116a8f))
* **lfh-227:** F01 Nachzug — strukturelles Gate, Wire-Guard, getrennte person/personal-Tests ([ce565bf](https://github.com/rubenvitt/lifeline-hub/commit/ce565bf49dcbcb66e70a414b8c82a5c6d23e7de2))
* **lfh-227:** Review-Nachzug — Karten-Layer entfroren, Gate-Mengen gepinnt, 3 Tests ([5ed2ca6](https://github.com/rubenvitt/lifeline-hub/commit/5ed2ca63968cf16ad748a3e747f245ff9ddbba1c))
* **lfh-228:** G09 Pool-Backpressure ehrlich — acquire_timeout + PoolTimedOut→503 ([0db91d2](https://github.com/rubenvitt/lifeline-hub/commit/0db91d2344477d9f7b3125939b5bc66d5ffe4f8e))
* **lfh-229:** DSGVO-Schwärzung schemagetrieben absichern + Lücken schließen ([bb10c84](https://github.com/rubenvitt/lifeline-hub/commit/bb10c8457e6cb7440d43b2aa7bcfd2d09e562b71))
* **lfh-229:** Review-Findings — Freitext-PII scrubben + ETB-Audit ehrlich ([3d18b58](https://github.com/rubenvitt/lifeline-hub/commit/3d18b5878ff0dc1d9d15fa3b00585145f8306e84))
* **lfh-230:** key_fuer_pfad segment-grenzen-sicher (kein Teil-Segment-Treffer) ([59c9059](https://github.com/rubenvitt/lifeline-hub/commit/59c9059f616090fef39e9f1136355dce27bdcda7))
* **lfh-232:** F05 Audit-Nachzug — „erste Organisation"-Muster getilgt + Guard ([36c9864](https://github.com/rubenvitt/lifeline-hub/commit/36c98640a2ac58678a771514acf5245542386cd5))
* **lfh-232:** F05 Chokepoints — Einsatz-Org vom Ersteller, Mitgliedschaft org-geprüft ([d64259b](https://github.com/rubenvitt/lifeline-hub/commit/d64259b96c910497ff66b9b358f4f99b412ba264))
* **lfh-235:** Config-Default-Tests hermetisch gegen LIFELINE_*-Env-Leak ([1a9a187](https://github.com/rubenvitt/lifeline-hub/commit/1a9a187420f72a73ba1a5142b87db80709085d92))
* **lfh-236:** Review-Findings — Backup-Export härten ([03a0d71](https://github.com/rubenvitt/lifeline-hub/commit/03a0d71c030cff59d7d8b1975d0aec040c252bce))
* **lfh-236:** session-Tabelle aus dem Backup-Export scrubben ([9e727fa](https://github.com/rubenvitt/lifeline-hub/commit/9e727fa249d24d903a4df5d5c036d794b34d166f))
* **lfh-236:** Session-Tokens nur noch als SHA-256-Hash speichern ([9914182](https://github.com/rubenvitt/lifeline-hub/commit/99141821eeeee5c9501cd7eeee5649048074a26b))
* **lfh-237:** Löschstrategie — Hard-Deletes kollidieren nicht mehr mit blockierenden FKs ([01bd13d](https://github.com/rubenvitt/lifeline-hub/commit/01bd13d21cd82a1b8d5cbdf4f0cd1a65dddca679))
* **lfh-237:** Pre-Clean der Führungsrollen einsatz-scopen (DiD aus dem Review) ([a587795](https://github.com/rubenvitt/lifeline-hub/commit/a587795c988001fa77303769550852dcc8945173))
* **lfh-238:** Hintergrundbild-Upload durch AV-Scan-Seam + konsistente Content-Disposition ([d6f162a](https://github.com/rubenvitt/lifeline-hub/commit/d6f162a1870a08b7efaf76ff4f070a1e598cd810))
* **lfh-241:** optimistisches Lock gegen Lost-Updates (Person end-to-end, UHS-Backend) ([b1ff783](https://github.com/rubenvitt/lifeline-hub/commit/b1ff7835403600737ee1ab430c948e9ee6107554))
* **lfh-242:** F19 frischer Checkout baut — dist/.gitkeep + Anti-Stale im Release ([e27e57f](https://github.com/rubenvitt/lifeline-hub/commit/e27e57f08d992e689eaadc8e0fa109dc3189dd50))
* **lfh-245:** zentrales Sicherheitsnetz für DB-Constraint-Verletzungen ([f918681](https://github.com/rubenvitt/lifeline-hub/commit/f918681143b7c431d79e0edad28a0e692f4ebb57))
* **lfh-253:** zwei neue HIGH-Advisories im Frontend-Baum schließen (G01-Nachlauf) ([59ad993](https://github.com/rubenvitt/lifeline-hub/commit/59ad9931cd22cb8cb4b6f623a4a3ac6b907c29fe))
* **lfh-255:** F32 .ts/.tsx-Basename-Kollision auflösen + Guard ([802115f](https://github.com/rubenvitt/lifeline-hub/commit/802115fe14b61e70192f5d960929f2fa3ec618e5))
* **lfh-257:** Erinnerung-/Meldung-Deeplinks selektieren das Bezugsobjekt ([8b4a688](https://github.com/rubenvitt/lifeline-hub/commit/8b4a688940cd899dad5ef818a2686fe15c8c79b5))
* **lfh-259:** Integritäts-Sicherheitsnetze — UNIQUE(lfd_nr) + Enum-Guards im Release ([70d7358](https://github.com/rubenvitt/lifeline-hub/commit/70d735817975bf1e897c021a0badcd274b466f33))
* **lfh-260:** Panik-Abfederung + poisoning-feste Locks + laute Fehlerpfade ([832fe7f](https://github.com/rubenvitt/lifeline-hub/commit/832fe7fa6e0949d05594c9fff50ba1f9a846d148))
* **lfh-261:** Backend — idempotente ETB-Erfassung via client_id (F03) ([7e601cc](https://github.com/rubenvitt/lifeline-hub/commit/7e601cc90262568bda432bb066a3d1a41ced5bc2))
* **lfh-261:** etb_eintrag.client_id in die PII-Schwaerzungs-Registry aufnehmen ([cd47e0e](https://github.com/rubenvitt/lifeline-hub/commit/cd47e0e3f7c5dbabfb03e3548bc2315af75d94af))
* **lfh-261:** Frontend — verlustfreie & idempotente Offline-ETB-Queue (F03) ([83b9526](https://github.com/rubenvitt/lifeline-hub/commit/83b9526de4dafd74e7d04322547181827b831a11))
* **lfh-262:** befehl-Wire-Event live schalten — Befehle aktualisieren im Mehrbenutzerbetrieb ([3de1fbd](https://github.com/rubenvitt/lifeline-hub/commit/3de1fbd9300c63078fdced33b4499730de150f1f))
* **lfh-263:** Backend — monotone Event-IDs + Replay-Ringpuffer (F14 Mittelfrist) ([38eb117](https://github.com/rubenvitt/lifeline-hub/commit/38eb11715a5f8e057bd96438848f1fbd5049b995))
* **lfh-263:** Frontend — Reconnect-Resync + sichtbarer Fehlerpfad (F14 Kurzfrist) ([bf1e9a0](https://github.com/rubenvitt/lifeline-hub/commit/bf1e9a0bed90a1d613a6e8bcc5a178d17e56c176))
* **lfh-266:** PATCH-Tri-State für Dispositions-Bemerkungen (F12-c Klasse B) ([376bd0b](https://github.com/rubenvitt/lifeline-hub/commit/376bd0bd738b8e173f89087e0e35c665244d908e))
* **lfh-266:** PATCH-Tri-State für Person und Tier-Identitätsfelder (F12-b) ([d167778](https://github.com/rubenvitt/lifeline-hub/commit/d167778d6037d479bd1af5210a23e68922894a98))
* **lfh-267:** {error}-JSON-Vertrag für Extractor-Rejections schließen (F22-A) ([22b21eb](https://github.com/rubenvitt/lifeline-hub/commit/22b21eb6138a2c4a7d0dc7d2b33bbca4eacf43aa))
* **lfh-267:** ungültiger Schaden-Status-Übergang ist 422, nicht 409 (F22-B) ([f89832e](https://github.com/rubenvitt/lifeline-hub/commit/f89832e3211c5860ec77b9c68958a8799ac6c30b))
* **lfh-268:** Rueckkehr-URL traegt Query-String und Hash (F24) ([548c82c](https://github.com/rubenvitt/lifeline-hub/commit/548c82cb77e2667a062257d5d675bdd03b831f73))
* **lfh-268:** scheiterndes logout() hinterlaesst keinen halb-abgemeldeten Zustand (Review) ([35322f7](https://github.com/rubenvitt/lifeline-hub/commit/35322f7d063c3f571b1cde5e00003dc4d4f2365c))
* **lfh-268:** totes Re-Login-Signal der ETB-Queue an die Sitzungswache haengen (F24) ([c872d25](https://github.com/rubenvitt/lifeline-hub/commit/c872d25412e33e6c5d3202783780fffd8f4d26d0))
* **lfh-269:** queryKey-Bypässe registrieren + Split-Cache-Bug schließen (F27 Batch 1) ([4fbe67c](https://github.com/rubenvitt/lifeline-hub/commit/4fbe67c0d2e11c60b76e4cc43f951e3823e79bd1))
* **lfh-270:** G07 Argon2id-Login gedrosselt und vom Executor genommen ([1605150](https://github.com/rubenvitt/lifeline-hub/commit/1605150bcee6c259075d97cbdc0a5ae80a40b042))
* **lfh-274:** TLS-Key-Perms 0600 + gitignore + LAN-SAN-Warnung + Serve-Pfad-Test ([9e427f7](https://github.com/rubenvitt/lifeline-hub/commit/9e427f773eb8c30e5c63e3894dd7fc06ac6d01c6))
* **lfh-275:** TLS-Cache SAN-aware invalidieren (Vorbedingung WebAuthn/--tls-hostname) ([181ff43](https://github.com/rubenvitt/lifeline-hub/commit/181ff4348a3687b093e83ad83f538dc3c3098269))
* **lfh-277:** leere/whitespace anzeigename-Claims in OIDC-Provisioning filtern ([b37d42c](https://github.com/rubenvitt/lifeline-hub/commit/b37d42cbf6d7c438b50e87f22db600f15046f10a))
* **lfh-277:** OIDC-Discovery mit TTL-Refresh (IdP-Key-Rotation ohne Neustart) ([6f493e6](https://github.com/rubenvitt/lifeline-hub/commit/6f493e68ebba173b562cde040160a4b7113d2779))
* **lfh-277:** OIDC-state an HttpOnly-Lax-Cookie binden (Session-Fixation-Defense) ([43d33ba](https://github.com/rubenvitt/lifeline-hub/commit/43d33bad388b4457835a3d1507060e8e72f994f2))
* **lfh-277:** OIDC-state-Cookie echtes jar.remove + Registry-Doc-Referenzen ([a67aa62](https://github.com/rubenvitt/lifeline-hub/commit/a67aa62cc96e2aaf4a1f669600f09696d0bfcc71))
* **lfh-277:** race-freie OIDC-Provisionierung (Unique-Recover statt 500 bei Concurrent-First-Login) ([7022c0f](https://github.com/rubenvitt/lifeline-hub/commit/7022c0fc5673eb3a947916796a9723e11382d15a))
* **lfh-299,lfh-300:** Storno-409 nicht als Sperrkonflikt fehldeuten ([ccc5d17](https://github.com/rubenvitt/lifeline-hub/commit/ccc5d171454a4c98757aa5680471285124800d5b))
* **lfh-299:** optimistisches Lock für Tier-Bearbeitung (F10-Folge) ([260309e](https://github.com/rubenvitt/lifeline-hub/commit/260309e2f7ea6df4425c9d212b9482cd8a5891e2))
* **lfh-300:** optimistisches Lock für Schaden-Bearbeitung (F10-Folge) ([659e1bb](https://github.com/rubenvitt/lifeline-hub/commit/659e1bb3ec9ef4802072b48cf48de77ce1a82fce))
* **lfh-302:** Worst-Case-Retry-Latenz auf ~20s deckeln (F09-Folge) ([99ac644](https://github.com/rubenvitt/lifeline-hub/commit/99ac64451155fc39d682785db3d3bb601ab1c96d))
* **lfh-305:** schaden-Filter und -PATCH — Enum 400, leerer Ort 400 ([238f012](https://github.com/rubenvitt/lifeline-hub/commit/238f012753616008c6bdbd356fe2c6311310ffaf))
* **lfh-305:** schaden-Pflichtfelder entwirrt — fehlend/leer/unbekannt sind eigene 400 ([127a9ad](https://github.com/rubenvitt/lifeline-hub/commit/127a9ad4fcf3853984e7ec31ab2591c511e03147))
* **lfh-305:** tier-Statuswechsel — unbekannter Abschlussgrund 400, fehlender bleibt 422 ([0e0ae93](https://github.com/rubenvitt/lifeline-hub/commit/0e0ae93d110a94e60c447bce55eb8590b00acfca))
* **lfh-305:** unbekannter Enum-Wert in gefahr/lage_zone ist 400 ([c1c9cf6](https://github.com/rubenvitt/lifeline-hub/commit/c1c9cf6c1775ab3e3629bf482caae9c97491c4d6))
* **lfh-305:** unbekannter Schluessel/Organisation in befehl, lagebericht, organisation ist 400 ([93f30d1](https://github.com/rubenvitt/lifeline-hub/commit/93f30d18b07d23f70f4f055b956ac0e3ffef5e1e))
* **lfh-309:** e2e-Backend erbte die Dev-Umgebung — Env-Hygiene in die Playwright-Config ([247ae10](https://github.com/rubenvitt/lifeline-hub/commit/247ae10039cde12818af7312ec4a177bd1608c9b))
* **lfh-319:** karten_ansicht in die Schwärzungs-Registry (DSGVO) ([a3261f2](https://github.com/rubenvitt/lifeline-hub/commit/a3261f2b081210706dabd286ec6f31c42f893c1b))
* **lfh-320:** Ansichts-Loeschen feuert die Objekt-Layer-SSE-Events ([8e9f774](https://github.com/rubenvitt/lifeline-hub/commit/8e9f774b71a831d866f3aaa0f4886f2573eb5755))
* **lfh-321/322:** Review-Nacharbeiten (Zeitzone, Query-Key-Prefix, Testluecken) ([67862da](https://github.com/rubenvitt/lifeline-hub/commit/67862da46c37010f9770a63ffc8efd1f1e2e5d2f)), closes [#1](https://github.com/rubenvitt/lifeline-hub/issues/1) [5/#6](https://github.com/5/lifeline-hub/issues/6)
* **lfh-321:** Snapshot-Dokument nach Modul-Rechten des Lesers redigieren ([576c702](https://github.com/rubenvitt/lifeline-hub/commit/576c702072edb467049fc0061b8c384634b44965))
* **lfh-325:** Basemap fällt nicht mehr still auf Blind zurück ([596b1cd](https://github.com/rubenvitt/lifeline-hub/commit/596b1cd4aa614f5104921900a59576c2fa024189))
* **lfh-328:** Code-Review — Warnstufen-Etikett im Zonen-Inspektor, Rail-Kontrast ([49582fb](https://github.com/rubenvitt/lifeline-hub/commit/49582fbb778a23396d6099ae137b99da5eeeee58))
* **lfh-328:** Hinweisbox-Innenabstand auf den stock-gleichen Token ([0e864eb](https://github.com/rubenvitt/lifeline-hub/commit/0e864ebbab889539025204761a33e4c340bdb4b7))
* **lfh-328:** kleine Knöpfe verlieren die Trefffläche, die die Staffel trägt ([974f743](https://github.com/rubenvitt/lifeline-hub/commit/974f743fd3292aa1e9af8811e12ec2beeb3af1ad))
* **lfh-328:** leere Space-Zeile, wo GeoKennzahlen nichts rendert ([6a1c86d](https://github.com/rubenvitt/lifeline-hub/commit/6a1c86dba6cd890b0b563d74fde6c649e92525d1))
* **lfh-328:** Rot ist Marke oder Gefahr, nie Bedienung ([1195395](https://github.com/rubenvitt/lifeline-hub/commit/11953955b18a1b5d6532609c8eed618b840bf537))
* **lfh-329:** der Griff im Kopf folgt seinem Grund, nicht dem Farbschema ([9363280](https://github.com/rubenvitt/lifeline-hub/commit/93632808d2fcfd11d98d2dd55b77cdc89d5b1b92))
* **lfh-330:** der Deeplink findet sein Ziel auch im Kartenzweig ([691dbd5](https://github.com/rubenvitt/lifeline-hub/commit/691dbd5ace10d4a22f6a0ba860298da777b4f19a))
* **lfh-330:** der Spaltenschalter lässt sich wieder mit der Tastatur bedienen ([799dcb4](https://github.com/rubenvitt/lifeline-hub/commit/799dcb44be8141874ae3682912509348531caefd))
* **lfh-330:** Florian 2 steht wieder vor Florian 10 ([9e85436](https://github.com/rubenvitt/lifeline-hub/commit/9e85436737de0f9681dd8379164ef3300d7d5277))
* **lfh-330:** was man nicht sieht, wirkt nicht — und die Karte bleibt in ihrer Gruppe ([01429e1](https://github.com/rubenvitt/lifeline-hub/commit/01429e1e191d56f39878590dfd034daf88342edc))
* **lfh-330:** zwei Drahtwerte raus aus der Suche, drei stumpfe Tests geschärft, die letzten zwei Kataloge ([fc48f60](https://github.com/rubenvitt/lifeline-hub/commit/fc48f609293aec78eae97144d6cdb53615cf7dce))
* **lfh-331:** der Review fand zwei Fehler in der eigenen Spezifikation ([184c675](https://github.com/rubenvitt/lifeline-hub/commit/184c675845fc66f40d0dd7fe9190b3a1bf0a73a9))
* **lfh-331:** drei e2e-Locator praezisieren — der Leerzustand ist ein zweiter Erfassen-Knopf ([4a466b6](https://github.com/rubenvitt/lifeline-hub/commit/4a466b68b8ec1a5c5c28a032d4efff3a44fbbee3))
* **lfh-332:** „Werte behalten" verlaesst die Knopfreihe, startet aus und Strg/Cmd+Enter erfasst weiter ([d20fbcd](https://github.com/rubenvitt/lifeline-hub/commit/d20fbcd0edcea15a55f15db90ed2414fd6a3f968))
* **lfh-332:** das Slash-Menue schliesst nach der Auswahl und beim Klick daneben ([6398c19](https://github.com/rubenvitt/lifeline-hub/commit/6398c19c1862649bcc5dbeb8e6ed3904b28def81))
* **lfh-332:** der Fokus laeuft ueber Effekte, nicht ueber eine Zeitangabe ([d6e7ab3](https://github.com/rubenvitt/lifeline-hub/commit/d6e7ab3455a7188e45beb992c4f9ab737d13e888))
* **lfh-332:** der Mount-Fokus darf nicht aufgeschoben werden ([e541822](https://github.com/rubenvitt/lifeline-hub/commit/e541822958de788db608bd3e2b4627a54875cea7))
* **lfh-332:** die 24 Testaufrufe von repo::anlegen mitziehen ([764a3a2](https://github.com/rubenvitt/lifeline-hub/commit/764a3a2ce680d99f490e274a8c7099da9cd7dcc8))
* **lfh-332:** die Alarmzeit der Einsatzdaten liest und schreibt jetzt UTC ([d691c3e](https://github.com/rubenvitt/lifeline-hub/commit/d691c3e5403a6e7a1fea25dbaa414192493e678d))
* **lfh-332:** drei Fehler, die alle Gates passiert hatten ([4def464](https://github.com/rubenvitt/lifeline-hub/commit/4def4642b68dc09a3cf972770b613140dfa130d8))
* **lfh-332:** zwei Typfehler im neuen Lagekarte-Test ([ec05f38](https://github.com/rubenvitt/lifeline-hub/commit/ec05f38c7bfb6365d5b7ab8b3fd5007cbc675fe2))
* **lfh-335:** ETB-Hinweis auf Schriftrolle und geprüfte Schmalform ([6e650c6](https://github.com/rubenvitt/lifeline-hub/commit/6e650c6128084e72cee98bd0d22d5909b1783047))
* **lfh-335:** setze Kürzel als Marke, entlaste den ETB-Hinweis ([12263fe](https://github.com/rubenvitt/lifeline-hub/commit/12263fed0e9bb5aba637c14dfe21ef9870acbadc))
* **lfh-336:** behebt tsc-Fehler aus M8 (Element vs. HTMLElement) ([23386c2](https://github.com/rubenvitt/lifeline-hub/commit/23386c210d581751d2c07faa0ed98a80ada2275c))
* **lfh-336:** führe Live-Verbindungsanzeige auf eine Quelle zurück ([d0c9cba](https://github.com/rubenvitt/lifeline-hub/commit/d0c9cbaf0ce906bdfffe63e5dca8c216d8306492))
* **lfh-336:** idle behauptet keine Live-Verbindung mehr ([76fe943](https://github.com/rubenvitt/lifeline-hub/commit/76fe943f95e3c4789c21d4464416d7f671f54ca7))
* **lfh-336:** koppelt zustand an dieselbe Quelle wie leer (Aufträge/Meldungen/Lagebericht) ([2f9b5e9](https://github.com/rubenvitt/lifeline-hub/commit/2f9b5e97eb2781b86ea13396144c94f15b911fc7))
* **lfh-336:** mache die Auftragsfrist tagesbewusst ([6e1a267](https://github.com/rubenvitt/lifeline-hub/commit/6e1a267a68b4558c06fc5b601df21d05cdd95ccd))
* **lfh-336:** Nulltreffer-Hinweis, stabiler Sortier-Comparator, geschärfter Suchtest ([8577450](https://github.com/rubenvitt/lifeline-hub/commit/8577450ea12d6c0e9c5e723c6d2f9cde08334208))
* **lfh-336:** schließt Sackgasse der Suche in der Einsatzauswahl (M6) ([5109c73](https://github.com/rubenvitt/lifeline-hub/commit/5109c731805ca57267e6cfdbee8b8759fafdb335))
* **lfh-336:** verdrängt der Leerzustand nicht mehr die Überfällig-Plakette ([f8ebaf2](https://github.com/rubenvitt/lifeline-hub/commit/f8ebaf23f29c6c1f424cb9fe5cf156507182a0b6))
* **lfh-337:** behebt tsc-Fehler aus Fix-Runde 1 (Element vs. HTMLElement) ([ce05826](https://github.com/rubenvitt/lifeline-hub/commit/ce05826051547ae565efc0ecf09d504ed122722e))
* **lfh-337:** entfernt Tooltip-Attrappentest, schaerft Padding-Zusicherung ([72fceb7](https://github.com/rubenvitt/lifeline-hub/commit/72fceb717ac0ca4aac183f099203846770a2c045))
* **lfh-337:** filtert Zuletzt-Module gegen die offene Kategorie ([6eb1df5](https://github.com/rubenvitt/lifeline-hub/commit/6eb1df5a191d90c1c208141a3768366a2287e3b5))
* **lfh-337:** hebt Kontrast des gesperrten Verwaltungs-Links und macht den Grund sichtbar ([b62faab](https://github.com/rubenvitt/lifeline-hub/commit/b62faab718eb0eb703f2c8753ddac51cc64d6b26)), closes [#001529](https://github.com/rubenvitt/lifeline-hub/issues/001529)
* **lfh-337:** korrigiert ASCII-Ersatz zu Umlauten in zuletztModule.test.ts ([699a2a9](https://github.com/rubenvitt/lifeline-hub/commit/699a2a975d1811b1688ab1966d6f50a12623e274))
* **lfh-337:** scopt die Lage-Abfrage im Routing-Test auf das Modul-Panel ([b9a4a25](https://github.com/rubenvitt/lifeline-hub/commit/b9a4a25ee7991a5eea8ab08efdd5227b2b75d076))
* **lfh-337:** zeigt den Sperrhinweis der Topbar erst ab lg ([c569cec](https://github.com/rubenvitt/lifeline-hub/commit/c569ceccccdab3979488085346a8a6d4fddb8ddf))
* **lfh-338:** behebt drei Review-Befunde im neuen Verhalten ([332307f](https://github.com/rubenvitt/lifeline-hub/commit/332307f2a747cdf5c83a2d1028deea94cf12386b))
* **lfh-338:** bricht die Aktionsleiste um und streicht die tote Gate-1-Freistellung ([7eda08f](https://github.com/rubenvitt/lifeline-hub/commit/7eda08f1172c4663f27a20b4e12b7958e0824d2f))
* **lfh-338:** liest die Reiterachse aus dem AST statt per Regex über den Attributtext ([25da52f](https://github.com/rubenvitt/lifeline-hub/commit/25da52f5c58ffbfcc450656a70e364b01ad42264))
* **lfh-339:** beschriftet die Aktionsspalte der Zugriffsliste ([9e491bf](https://github.com/rubenvitt/lifeline-hub/commit/9e491bf6c4e76e825de7ea0c1b95287148912290))
* **lfh-339:** lässt die Seitenköpfe der Kräfte-Module umbrechen ([0e1a874](https://github.com/rubenvitt/lifeline-hub/commit/0e1a87410768cb7ce8e2bf558a66cd2bbc2568ff))
* **lfh-340:** arbeitet die Review-Befunde ein und legt die Prüfliste an ([e7b6f7f](https://github.com/rubenvitt/lifeline-hub/commit/e7b6f7f8633843d35af51625576c57ea960622ac))
* **lfh-341:** behebt drei Abschluss-Review-Befunde am UHS-Modul ([36f1730](https://github.com/rubenvitt/lifeline-hub/commit/36f173087a94d72254a9efa1a2e3bc6a435d5581))
* **lfh-341:** behebt vier Review-Befunde der Grundriss-Reiter-Weiche ([ab9b3f4](https://github.com/rubenvitt/lifeline-hub/commit/ab9b3f49b8f4e0d1698d650cc90aeac9da4f7347))
* **lfh-341:** meldet die Offline-Zuordnung ueber die Navigation hinweg ([f1a21ed](https://github.com/rubenvitt/lifeline-hub/commit/f1a21ede7683937f918801af6f77dd77125a8f25))
* **lfh-343:** traegt den Abstand an der Nachforderungskarte nach ([8f505c6](https://github.com/rubenvitt/lifeline-hub/commit/8f505c66ad245c20c6b31e0de91faa4c8edf865f))
* **lfh-345:** arbeitet die Review-Befunde ab ([a36847c](https://github.com/rubenvitt/lifeline-hub/commit/a36847c8e6aed700d3e631fa8e5b9b693cd70b5d))
* **lfh-345:** bindet den Speicherfehler an die Seite statt an die Toast-Queue ([fe1b03f](https://github.com/rubenvitt/lifeline-hub/commit/fe1b03f06d402e9d3eb7d192c5082e754ec595a8))
* **lfh-346:** begrenzt die Freitext-Spalten der Verwaltungstabellen ([5a3e55f](https://github.com/rubenvitt/lifeline-hub/commit/5a3e55f452909d62c2b53c1f19e21f781443fd2e))
* **lfh-346:** erklaert die fehlende Berechtigung in jeder Verwaltungssektion ([28150d1](https://github.com/rubenvitt/lifeline-hub/commit/28150d13d484ffb1d8eeb0ce0752bbabdd881988))
* **lfh-346:** holt den Bausteininhalt zurück in den Suchkorpus ([eb1f2fc](https://github.com/rubenvitt/lifeline-hub/commit/eb1f2fc8e412ae3690d938991b5cd19a61a07696))
* **lfh-346:** kuerzt fuenf Verwaltungsmasken auf ihre Pflichtfelder ([f311a5c](https://github.com/rubenvitt/lifeline-hub/commit/f311a5c3196e6a909c6f119231231b56cc7379f8))
* **lfh-346:** laesst den Refetch den Entwurf auf den Detailseiten stehen ([7613eab](https://github.com/rubenvitt/lifeline-hub/commit/7613eab5f4765e071538d3b770479eb944640e1b))
* **lfh-346:** laesst die fuenf Katalog-Sektionen ihre Primaeraktion sperren statt verstecken ([72da09d](https://github.com/rubenvitt/lifeline-hub/commit/72da09d167c37774f9ea8549729b171ef497a8cc))
* **lfh-346:** laesst key={id} auf den Detailseiten wirklich wirken ([2068c4c](https://github.com/rubenvitt/lifeline-hub/commit/2068c4c815336e84d1c8d15ed304c7e3af7771b5))
* **lfh-346:** markiert die Sidebar auch auf den Stammdaten-Detailrouten ([71c41a4](https://github.com/rubenvitt/lifeline-hub/commit/71c41a4665c1b6cb72f5e9d8da2725e63a5d1438))
* **lfh-346:** sperrt beim Statuswechsel die Zeile statt der Tabelle ([545f4fa](https://github.com/rubenvitt/lifeline-hub/commit/545f4fa2421c880c010c9c3e20ea0e6af5ba6c04))
* **lfh-347:** meldet eine unvollständige Stärke im Bereitstellungsraum statt einer zu kleinen Zahl ([c07b7bc](https://github.com/rubenvitt/lifeline-hub/commit/c07b7bcfbadd2e92077f28954b006571a0666322))
* **lfh-347:** verwirft den Abschnitts-Entwurf auch beim Deeplink auf einen Abschnitt ([3373636](https://github.com/rubenvitt/lifeline-hub/commit/3373636193e4bbd5ef3ecfc8f17ffe9bd74558c6))
* **lfh-348:** Fremd-Refetch überschreibt keine offene Lagebericht-Fassung mehr; Autosave, Reload-Warner, Zeitstand editierbar (H63, N23) ([20d8e65](https://github.com/rubenvitt/lifeline-hub/commit/20d8e65727ede39f95e6ecf6da72150eb2d8e64d))
* **lfh-348:** Nachzüge aus dem Review — Titelvorschlag beim Öffnen in den Store, Tagesetikett in der Anzeigezone, Änderungszähler im Verlustschutz, Merker nach Freigabe räumen ([0d63dff](https://github.com/rubenvitt/lifeline-hub/commit/0d63dff44e21873d227211c07ced68cf7b2a983f))
* **lfh-349:** nachlaufende Speicher-Quittung der alten Zone erreicht die neue nicht ([88462dd](https://github.com/rubenvitt/lifeline-hub/commit/88462dda041ea3ac174ff23c858d3dea3ee308fb))
* **lfh-350:** Entwurfs-Ausdruck druckt jeden Abschnitt genau einmal (M86) ([68b5f01](https://github.com/rubenvitt/lifeline-hub/commit/68b5f01f8348eebfcce099f02a7f418ff0248293))
* **lfh-350:** Zeitstand von Lagebericht und Befehl als taktische DTG in der Anzeigezone (H60) ([02fbf07](https://github.com/rubenvitt/lifeline-hub/commit/02fbf07f26907f8e886c301b67e1fd3b7bf44a7f))
* **lfh-351:** Personen-Detail — zweiter 409 zeigt Servermeldung statt Überschreiben-Schleife; Meldungsfilter hält vorherige Liste (H65/H48) ([834573a](https://github.com/rubenvitt/lifeline-hub/commit/834573a3416c7b7d60617d07f810b459934e9a2a))
* **lfh-35:** Blob-URL-Revoke nur beim Unmount, nicht bei jedem Refetch ([fd65335](https://github.com/rubenvitt/lifeline-hub/commit/fd6533537bc09ae2be9f745815b7a8ba5965ee8c))
* **lfh-35:** Keine chatty PATCHs beim Platzieren + Blob-URL-Leak schließen ([435e457](https://github.com/rubenvitt/lifeline-hub/commit/435e457944ce06f331173b4db30ea555a1e2690d))
* **lfh-35:** Opacity-Test auf Erstanlage-paint umstellen, name-guard präzisieren ([60d57c8](https://github.com/rubenvitt/lifeline-hub/commit/60d57c8d655ca8dd6ff981531b167494734e8c78))
* **lfh-364:** der Dichte-Guard bleibt quote-fest, die Ausnahme wird Regel statt Inventar ([bb2f26d](https://github.com/rubenvitt/lifeline-hub/commit/bb2f26d26e055849e4f7edf9ac210662c8ccadfc))
* **lfh-365:** sechs Review-Funde am ETB-Umbau, zwei davon echte Fehlgriffe ([5d0d0d5](https://github.com/rubenvitt/lifeline-hub/commit/5d0d0d5ec569aafd48cd417a5c03a84bb1b29491))
* **lfh-366:** fuenf Review-Funde, zwei davon Verweise ins Leere ([41b475f](https://github.com/rubenvitt/lifeline-hub/commit/41b475f0ef3f9053238896d25b67a326662fc09f))
* **lfh-367:** ein dritter blinder Test, und der tote Knopf im leeren Dialog ([a6c981e](https://github.com/rubenvitt/lifeline-hub/commit/a6c981e1e3e69d126fe72c13c39caf420eeed34d))
* **lfh-368:** das Gebiets-Etikett trug eine Flaechenfarbe, die Auswahl antds Blau ([c75b789](https://github.com/rubenvitt/lifeline-hub/commit/c75b78982884e203e754b0e5308c21fbccdffe41))
* **lfh-368:** der Detail-Dialog dreht keine Warnstufe mehr zurueck ([106dc10](https://github.com/rubenvitt/lifeline-hub/commit/106dc10813ca5835087d598939f62ec36e66630c))
* **lfh-368:** die Gebietsliste bekommt einen Boden, drei Zahlen ihre Deckung ([6b0a503](https://github.com/rubenvitt/lifeline-hub/commit/6b0a5039d7e26e7a0590fbbb9cb80b3a237f7aff))
* **lfh-369:** der Fokus faellt auch dann nicht auf body, wenn der Wert nachkommt ([78004db](https://github.com/rubenvitt/lifeline-hub/commit/78004db48a17eb4127c54ac8c4bab80e7882498c))
* **lfh-369:** der Stift war nie namenlos -- zwei echte Fehler und eine falsche Begruendung ([fea74ce](https://github.com/rubenvitt/lifeline-hub/commit/fea74ce50e2c5ca7e92ca3303904360f112825ec))
* **lfh-370:** der Devcontainer behauptete, kein libssl zu brauchen ([e3dbd0e](https://github.com/rubenvitt/lifeline-hub/commit/e3dbd0e0ab3a089c3c085fa2163b1e0f02b86b96))
* **lfh-370:** der Spaltenschalter war keine Benutzeraktion — ein echter Bedienfehler ([77e8721](https://github.com/rubenvitt/lifeline-hub/commit/77e8721646d24f4e45b27cb32a649df5278f5128))
* **lfh-370:** zwei Lagekarte-Tests starben an der Vorrichtung, nicht am Code ([bd73955](https://github.com/rubenvitt/lifeline-hub/commit/bd73955a804b3176b990ed41de8f0a793734f33e))
* **lfh-372:** unter drei Aktionen ist das Menue ein Umweg, keine Buendelung ([5f0e15a](https://github.com/rubenvitt/lifeline-hub/commit/5f0e15a7ab43db4deb0aad43d7720250822f1d0a))
* **lfh-378:** das entfernte Popconfirm war auch der Riegel gegen den zweiten Klick ([16178f5](https://github.com/rubenvitt/lifeline-hub/commit/16178f5f50d37606aa1ae2e183f6f6df9d04aa13))
* **lfh-388:** aktualisiere verwundbare Frontend-Transitivabhängigkeiten ([4a2d583](https://github.com/rubenvitt/lifeline-hub/commit/4a2d583e3c16b79a44444d371f1d0cc41b323f01))
* **lfh-392:** Trenner der Alarmzentrale erst ab lg — 390-px-Budget trägt ihn nicht ([5a985cb](https://github.com/rubenvitt/lifeline-hub/commit/5a985cb3d6b42ef45803a2aaf00001fc1983ff1a))
* **lfh-395:** Dringlichkeitsmarker bekommt einen zweiten Kanal ([50abc59](https://github.com/rubenvitt/lifeline-hub/commit/50abc590413d2f598bda71cfc10a206606cfde29))
* **lfh-396:** Review-Nacharbeit — tote Verweise umgebogen, Such-Knopf per Klasse, Regel auf den Kartenkopf zugeschnitten ([61e76e1](https://github.com/rubenvitt/lifeline-hub/commit/61e76e140e9f636308a93cdc3ff17f68ddb8c4fe))
* **lfh-41:** OIDC-Callback IdP-Detail-Leak härten + IdP-Error-Callback graceful ([d290c69](https://github.com/rubenvitt/lifeline-hub/commit/d290c69290c5ed94175d93e62aca081e3797ced2))
* **lfh-41:** OIDC-HTTP-Client Request-/Connect-Timeout (no-hang bei stummem IdP) ([a39271b](https://github.com/rubenvitt/lifeline-hub/commit/a39271b5a45af5927524fb3024267f57c82ef07d))
* **lfh-41:** OIDC-Provider erst listen/aktivieren wenn redirect_url gesetzt (kein Fake-Button) ([3814017](https://github.com/rubenvitt/lifeline-hub/commit/38140177ac04c2c64cd5be30b1faaf077a36e0ad))
* **lfh-41:** OIDC-start Guard zusätzlich gegen Control-Zeichen härten ([d0dfd4b](https://github.com/rubenvitt/lifeline-hub/commit/d0dfd4b70f1939179b0517816c235b724a3b6d3a))
* **lfh-41:** OIDC-start Open-Redirect-Guard härten (Backslash) + Unit-Tests ([2046d17](https://github.com/rubenvitt/lifeline-hub/commit/2046d1795a7709f0c5d5fcf8511d20f7f5fcdb9e))
* **lfh-41:** OIDC-State-Store opportunistischer TTL-Sweep + Test-Underflow-Robustheit ([23f6fa3](https://github.com/rubenvitt/lifeline-hub/commit/23f6fa361a05b0a0711205f96f299632114ac8af))
* **lfh-446:** Einheiten-Browsergate und Statuskontrast absichern ([e96cd30](https://github.com/rubenvitt/lifeline-hub/commit/e96cd305a521f982cd770728aa59220c1987fa64))
* **lfh-455:** Betroffenenstatus und Sichtungsfarben zentralisieren ([c1d923b](https://github.com/rubenvitt/lifeline-hub/commit/c1d923b8104d59af49ca39106b9cee2533156260))
* **lfh-457:** ein Platzmenü-Auslöser überlebt eine laufende Belegung — die Ursache war ein Unmount, kein Refetch ([a5b4fd8](https://github.com/rubenvitt/lifeline-hub/commit/a5b4fd8a3411084214d8347c26cb4ee1925f249e))
* **LFH-458:** Build-Skripte ohne jq ausfuehren ([9583ba5](https://github.com/rubenvitt/lifeline-hub/commit/9583ba5e73af848ec7c12603e4889a2e744d073e))
* **LFH-458:** UHS-Aufnahme atomar und offlinefaehig speichern ([32210d3](https://github.com/rubenvitt/lifeline-hub/commit/32210d3d209c67cdc83aa1b45ebc487644994327))
* LFH-459 UHS-Grundriss an verbleibende Fensterhöhe anpassen ([d3ee422](https://github.com/rubenvitt/lifeline-hub/commit/d3ee4221bb125594dbc2f6abd29ade42d2e36fac))
* **LFH-460:** Kopfzeilen mit Handschuh-Zielen umbrechen ([65ee9f8](https://github.com/rubenvitt/lifeline-hub/commit/65ee9f8e8422c10c89ab218d38ce849226e46239))
* **LFH-461:** behebe Review-Befunde nach Merge ([6fa931a](https://github.com/rubenvitt/lifeline-hub/commit/6fa931ac50a5a88be8c49ade8855babdaf083c5e))
* **LFH-461:** behebe Review-Befunde nach Merge ([32eb062](https://github.com/rubenvitt/lifeline-hub/commit/32eb062a98242a8e5c86b42092e40c832c838bc7))
* **LFH-462:** protect draft navigation with data router ([a4082d4](https://github.com/rubenvitt/lifeline-hub/commit/a4082d4aa499616103aa3c03d84fd65c8c024941))
* **LFH-462:** protect draft navigation with data router ([e9bb609](https://github.com/rubenvitt/lifeline-hub/commit/e9bb6091dbb62ded646f5eca61ddf2f29ae36cc3))
* **lfh-511:** Alarmzentrale bündelt auf dem Handschirm zu EINEM Ziel ([94340c6](https://github.com/rubenvitt/lifeline-hub/commit/94340c69d1fdbbc1092eda3bfdcf7961520f6ef9))
* **lfh-511:** Einsatz-Kopfzeile passt auf 390 px in jeder Dichtestufe ([9ceac6a](https://github.com/rubenvitt/lifeline-hub/commit/9ceac6abc3c38c3861373ef17f0fae9451c01148))
* **lfh-511:** Review-Nacharbeit — Menü nennt die Handlung, nicht den Zustand ([d0ba9fc](https://github.com/rubenvitt/lifeline-hub/commit/d0ba9fc3e66e2003af3a9b019362030d44208706))
* **lfh-53:** typ-Wechsel nullt Gefahren-Zuordnung (C2), Inspector etabliert Paar atomar (C1) ([57c3c52](https://github.com/rubenvitt/lifeline-hub/commit/57c3c52ae466d09fbb50b03da3123cdd778f571d))
* **lfh-61:** Review-Findings — CLAUDE.md ?gefahrengebiet= + ABSCHLUSS_GRUENDE entdoppeln ([2493cdb](https://github.com/rubenvitt/lifeline-hub/commit/2493cdbf37b3f16213be6edb7311aafd48435861))
* **lfh-87:** Review-Findings – Status-Race, Konsistenz, Ablehnungsgrund-UI, Tests ([040088d](https://github.com/rubenvitt/lifeline-hub/commit/040088d436f6b1f77b746bfd76cedb43ecb51b8d))
* **live:** material-Event auch bei Einheiten-Zuordnung/-Freigabe (LFH-66) ([6efb746](https://github.com/rubenvitt/lifeline-hub/commit/6efb746d97d545dc5811847fd521047ece7380e7))
* **login:** dvh-Höhe und internes Scrollen der Login-Card auf niedrigen Screens ([4acdc94](https://github.com/rubenvitt/lifeline-hub/commit/4acdc94797c320e9206cf3c87fb6f8b3a2ebe623))
* **login:** globaler html/body-Reset gegen Rahmen und äußere Scrollbars ([7c07633](https://github.com/rubenvitt/lifeline-hub/commit/7c076339dce92a7bd74e0e977c55bf5d97f353d0))
* **meldung:** Review-Findings – Bearbeiter-Zuweisung entkoppelt (kein Status-Clobber) + UI-Select, Offen-Filter, HTTP-Integrationstests ([dcb39f3](https://github.com/rubenvitt/lifeline-hub/commit/dcb39f3111cb4f05e6a17be3c36c9aa4dad8187e))
* **meldung:** Review-Findings LFH-97 – atomare Bestätigung, robuste Eskalation ([08b5f8f](https://github.com/rubenvitt/lifeline-hub/commit/08b5f8fa08f6da70e3e6587ddd6a4bede6453e28))
* ModulPanel synchron zur aktiven Kategorie oeffnen (auch nach Default-Redirect) ([d8d345d](https://github.com/rubenvitt/lifeline-hub/commit/d8d345d687175460de6432a53d2d0ce384654342))
* **person:** abgleich_repo::liste_je_person filtert korrekt nach person_id (sqlx ?1-Slot-Konflikt) ([11a8b49](https://github.com/rubenvitt/lifeline-hub/commit/11a8b4936ed253efcd43fa6ba40f0ac1e650a877))
* **personal:** Dispo-Position leerbar + XOR-Meldung präzisiert + Label-Dedup (LFH-4) ([96f88af](https://github.com/rubenvitt/lifeline-hub/commit/96f88afe4d03587d251e512e6a5977d772cfbccf))
* **personen:** Detail-Fehlerzweig von Not-Found trennen (LFH-19, Task-1-Review) ([cede348](https://github.com/rubenvitt/lifeline-hub/commit/cede34861a1a7fb43436d9892f053dab2f6ca92c))
* **person:** stornierte Personen vor Status-Wechsel/Doppel-Storno schützen (409) + CSV-Formel-Injektion entschärfen ([42f893f](https://github.com/rubenvitt/lifeline-hub/commit/42f893f16b42a7128b151a523b66af12cfd1354e))
* **plan:** Pre-Flight-Korrekturen (Schema-Spalten, Cross-Org-Test ohne 2. bootstrap) ([b6426a1](https://github.com/rubenvitt/lifeline-hub/commit/b6426a1e19c1252b30f408c40759e88374233039))
* SIGTERM behandeln und Shutdown-Hängen im Fehlerfall vermeiden ([9440456](https://github.com/rubenvitt/lifeline-hub/commit/94404568415210875c1ba1a4f6428e85760c54bd))
* **sprechgruppe:** org_id aus einsatz; INSERT OR IGNORE für Joins; deaktiviere-Rückgabetyp (LFH-109) ([abfd6a5](https://github.com/rubenvitt/lifeline-hub/commit/abfd6a5c4a79a7c9e68035d1ddc96c72d7db7beb))
* **sprechgruppe:** Picker als Multi-Select; Inline-Anlegen ohne verschachteltes Form (LFH-109) ([ac27f5a](https://github.com/rubenvitt/lifeline-hub/commit/ac27f5affaa74493d69d6a3334c7d4a07da415d7))
* **tiere:** Halter-Link deeplinkt auf Personen-Detailseite statt Liste (LFH-147, Review-Finding) ([ee792ce](https://github.com/rubenvitt/lifeline-hub/commit/ee792ceaa93b8326f4756cf40a4fb4d3087bf2ef))
* **tier:** PATCH-Halter-Exklusivität gegen Bestandswert prüfen (422 statt 500) ([b99a830](https://github.com/rubenvitt/lifeline-hub/commit/b99a830b7a4650fd204216753da543d5ebc6a18f))
* **uhs:** belegten Platz im Grundriss als „belegt" kennzeichnen (LFH-18) ([feb84b0](https://github.com/rubenvitt/lifeline-hub/commit/feb84b0ee86f447af88573f90d5f7533c6dad3f1))
* **uhs:** PATCH lehnt stornierte UHS mit 409 ab (LFH-26) ([14957c2](https://github.com/rubenvitt/lifeline-hub/commit/14957c26c37505f8b05f1ec5d24c31e273a55310))
* **uhs:** Person aus belegtem Platz zurückweisen (Austritt) (LFH-17) ([1fadaac](https://github.com/rubenvitt/lifeline-hub/commit/1fadaacf5f7a516ab13f7d77072a14d2e06f9532))
* **uhs:** Unfallhilfsstelle auf einen Blick – Platz-Überlagerung, Layout, Spalten-Fluss (LFH-58) ([2eff0a7](https://github.com/rubenvitt/lifeline-hub/commit/2eff0a70dcaeadec8520a73e4d8117a256e586fd))
* unbekannte /api-Routen liefern JSON-404 statt SPA-index.html ([3b56a1a](https://github.com/rubenvitt/lifeline-hub/commit/3b56a1a3451b3d360fcd60c3dab786f003ccb242))
* **unknown:** remove md files ([fda895c](https://github.com/rubenvitt/lifeline-hub/commit/fda895c124101272715ccd8f399c54f7955c161d))

### Performance Improvements

* **be:** NINA-Geometrie-Fan-out auf max. 8 parallele Requests begrenzen (LFH-69) ([f41b96d](https://github.com/rubenvitt/lifeline-hub/commit/f41b96d2fcef7e8d97c9ad04510df9ed7dc41283))
* **be:** Stale-while-revalidate für Fachebenen — Cache-Treffer sofort, Refresh im Hintergrund (LFH-69) ([d881a28](https://github.com/rubenvitt/lifeline-hub/commit/d881a288bd0f25f92b91387ebd06cfe78e5fb7b2))
* **ci:** Prüfungen auf parallele Jobs verteilen, Suiten sharden ([ffce245](https://github.com/rubenvitt/lifeline-hub/commit/ffce245b152e787692b953df677678f570a8f76c))
* **fe:** KRITIS-Caching wirksam machen — bbox auf Raster + keepPreviousData (LFH-69) ([42102bb](https://github.com/rubenvitt/lifeline-hub/commit/42102bb43a4274c1219529ad71bd9677098df4ad))
* KRITIS lange cachen (Backend 24h, Frontend 6h) — quasi statische Daten (LFH-69) ([e856283](https://github.com/rubenvitt/lifeline-hub/commit/e85628305aa361683d1b05b8f1e6a54b39f71a4e))
* **lfh-225:** F23 Kräfte-Listen entkaskadiert — O(N²) → konstant ([a6dfc32](https://github.com/rubenvitt/lifeline-hub/commit/a6dfc3200850d10620de5cb30406a136545abd4b))
* **lfh-340:** lädt Zuordnungen und Audit der Personenseite erst beim Aufklappen ([1f9fcfa](https://github.com/rubenvitt/lifeline-hub/commit/1f9fcfac2ccf8ee10b8626ff22754c3558937d5d))

### Documentation

* **lfh-267:** leeres Pflichtfeld ist 400 — Konvention an den Bestand angleichen (F22-B) ([e9c86c8](https://github.com/rubenvitt/lifeline-hub/commit/e9c86c827683ad3a9321ac7ef2ee97adde78e49c))

### Miscellaneous Chores

* **lfh-163:** sqlx 0.8 -> 0.9, libsqlite3-sys 0.30 -> 0.37 ([266f29b](https://github.com/rubenvitt/lifeline-hub/commit/266f29b87b67d1e785d734e922df70476ad94041)), closes [sqlx#4015](https://github.com/rubenvitt/sqlx/issues/4015)
