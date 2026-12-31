---
titel: Einsatz abschließen und Einsatzbericht
gruppen: [fuehrung]
reihenfolge: 610
quellen: [frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/pages/einsatzdaten/EinsatzAbschlussPaneel.tsx, frontend/src/pages/einsatzdaten/EinsatzAbschlussDialog.tsx, frontend/src/pages/einsatzdaten/EinsatzWiedereroeffnenDialog.tsx, crates/lifeline-fachmodule/src/einsatz/abschluss.rs, crates/lifeline-einsatz/src/einsatz/kontext.rs, frontend/src/pages/EinsatzberichtDruckPage.tsx, frontend/src/druck/einsatzbericht/Auswahlleiste.tsx, frontend/src/druck/einsatzbericht/auswahl.ts, frontend/src/druck/einsatzbericht/quellen.ts, frontend/src/druck/einsatzbericht/verdichtung.ts, frontend/src/pages/EinsatzakteDruckPage.tsx, frontend/src/druck/einsatzakte/quellen.ts, frontend/src/druck/einsatzakte/abruf.ts, frontend/src/druck/einsatzakte/WetterwarnungsListe.tsx, src/routes/einsatzakte.rs, crates/lifeline-fuehrung/src/einsatzakte/mod.rs, frontend/src/personen/personenBilanz.ts, frontend/src/kraefte/kraefteBilanz.ts, frontend/src/components/instrument/diagramm/Bilanz.tsx, crates/lifeline-fuehrung/src/person/verbleib_repo.rs, frontend/src/einsatz/einsatzleiter.ts, frontend/src/einsatz/schreibrecht.ts, src/routes/einsatz.rs, crates/lifeline-einsatz/src/einsatz/repo.rs, crates/lifeline-einsatz/src/einsatz/berechtigung.rs, crates/lifeline-einsatz/src/einsatz/nachbereitung.rs, crates/lifeline-fuehrung/src/instanz/spiegel/uebernehmen.rs, crates/lifeline-fuehrung/src/lagebild_extern/mod.rs, crates/lifeline-fuehrung/src/helfer/einladung.rs, frontend/src/pages/einsatzdaten/HelferstundenPaneel.tsx, crates/lifeline-einsatz/src/helferstunden/mod.rs, crates/lifeline-einsatz/src/helferstunden/repo.rs, src/routes/helferstunden.rs]
---

## Überblick

Ist ein Einsatz vorbei, schließt die Einsatzverwaltung ihn in den Einsatzdaten ab. Vorher nennt ein
Dialog, was noch offen ist, und verlangt die Einsatznummer oder die Bezeichnung des Einsatzes.
Danach ist er schreibgeschützt: niemand legt mehr Einträge an oder berichtigt sie. War es der
falsche Einsatz oder zu früh, öffnen Einsatzverwaltung und System-Admins der Organisation ihn binnen
24 Stunden mit Grund wieder. Der Einsatzbericht fasst den Einsatz zum Drucken oder als PDF
zusammen, aus Stammdaten, Zeiten, Führung, Kräften, Kräfteverlauf, Lage, Bilanz, Hilfeleistungen
und einem Auszug des Einsatztagebuchs. Er lässt sich jederzeit erzeugen, auch während der Einsatz noch
läuft. Für den Auftraggeber eines Sanitätsdienstes gibt es einen Kurzbericht ohne
Einsatztagebuch und ohne Anlagen. Für die Übergabe an die Einsatzleitung sichert die Einsatzakte
das ganze Einsatzgeschehen in einem Zug: ein Druckstück und ein ZIP mit allen Anhängen und
Tabellen.

## Abläufe

### Den Einsatzbericht drucken

1. Im Einsatz „Einsatzdaten“ öffnen und oben „Einsatzbericht – Druckansicht“ wählen (am Handy
   unter „Weitere“). Die Druckansicht des Einsatzberichts öffnet sich.
2. Unter „Blöcke“ abwählen, was nicht in den Bericht soll, und bei Bedarf eine der Anlagen
   dazunehmen.

   ![Paneel „Blöcke“: alle Blöcke des Berichts gewählt, dazu die „Anlage Einheiten mit Einsatzzeiten“](../bilder/einsatzabschluss/bericht-bloecke.png)

3. „Drucken / als PDF“ wählen und im Druckdialog des Browsers drucken oder als PDF speichern.

„Standardumfang“ stellt die Auswahl auf alle Blöcke des Berichts ohne Anlagen zurück. „Neu laden“
holt den aktuellen Stand, „Zurück zu den Einsatzdaten“ verlässt die Druckansicht.

### Kurzbericht für den Auftraggeber

1. Die Druckansicht wie oben öffnen.
2. Unter „Blöcke“ „Kurzbericht für den Auftraggeber“ wählen. Gewählt sind dann „Stammdaten“,
   „Zeiten“, „Kräfte“ und „Hilfeleistungen“, der Kopf nennt als Umfang „Kurzbericht für den
   Auftraggeber“.
3. Bei Bedarf eine Anlage dazunehmen, etwa „Anlage Materialverbrauch“. Der Kopf nennt dann die
   gewählten Blöcke als „Auswahl“.
4. „Drucken / als PDF“ wählen.

### Nur den Kräfteverlauf drucken

1. Die Druckansicht wie oben öffnen.
2. Unter „Blöcke“ alle Blöcke außer „Kräfteverlauf“ abwählen. Der Kopf nennt als Umfang
   „Auswahl: Kräfteverlauf“.

   ![Block „Kräfteverlauf“ im Einsatzbericht: Zeitraum, Höchststand, Bild der Stärke und der Einheiten](../bilder/einsatzabschluss/bericht-kraefteverlauf.png)

3. „Drucken / als PDF“ wählen.

Was der Block zeigt, steht unter „Der Kräfteverlauf im Bericht“.

### Einsatzakte sichern

1. Im Einsatz „Einsatzdaten“ öffnen und oben „Einsatzakte – Druckansicht“ wählen (am Handy unter „Weitere“).
   Die Seite „Einsatzakte – Druckansicht“ öffnet sich und lädt alle Kapitel.
2. „Drucken / als PDF“ wählen und im Druckdialog des Browsers als PDF speichern oder drucken.
3. „Anhänge und Tabellen (ZIP)“ wählen. Der Browser lädt eine Datei
   `Einsatzakte_<Einsatznummer>_<Datum>_Anlagen.zip` herunter.

„Neu laden“ holt den aktuellen Stand, „Zurück zu den Einsatzdaten“ verlässt die Druckansicht.

### Einsatz abschließen

Für die Einsatzverwaltung:

1. Im Einsatz „Einsatzdaten“ öffnen.
2. Ganz unten im Paneel „Einsatzabschluss“ „Einsatz abschließen…“ wählen. Der Dialog „Einsatz
   abschließen“ nennt Bezeichnung und Einsatznummer in voller Länge und unter „Aufbewahrung“,
   welche Frist der Abschluss ergibt: „bis …“ für eine schon eingetragene Frist, „… Tage ab
   Abschluss“ für eine Aufbewahrungs-Dauer. Steht dort „ohne Frist“, führt „Frist eintragen“ in
   den Reiter „Aufbewahrung“ der Einstellungen; dort lässt sich die Dauer vor dem Abschluss
   festlegen.
3. Unter „Noch offen“ prüfen, was noch offen ist: nicht entlassene Kräfte mit ihrem Status,
   offene Aufträge und Meldungen, laufende Nachforderungen sowie vermisste Betroffene und solche,
   deren Verbleib offen oder unterwegs ist. Je Gruppe stehen die Zahl und bis zu drei Einträge;
   „alle ›“ springt in das Modul, der Einsatz bleibt dabei aktiv. Steht „Nichts offen“, ist
   alles erledigt. Steht „Ohne Netz nicht geladen“, fehlt die Verbindung; „Erneut abrufen“ holt
   die Liste, sobald sie wieder da ist.
4. In „Zur Bestätigung Einsatznummer oder Bezeichnung eintippen“ die interne Einsatznummer oder
   die Bezeichnung eintippen. Groß- und Kleinschreibung spielen keine Rolle.

   ![Dialog „Einsatz abschließen“ mit offenen Kräften, Aufträgen, Meldungen, Nachforderungen und Betroffenen unter „Noch offen“ und der eingetippten Bezeichnung](../bilder/einsatzabschluss/abschluss-dialog.png)

5. „Einsatz abschließen“ wählen. Der Knopf ist erst aktiv, wenn die Eingabe passt, und nur mit
   Verbindung zum Server; ohne steht dort „Ohne Verbindung nicht änderbar“.

Die App meldet „Einsatz abgeschlossen“. Am besten den Einsatzbericht vor dem Abschluss einmal
durchsehen.

### Einsatz wieder öffnen

Für die Einsatzverwaltung und System-Admins der Organisation des Einsatzes, binnen 24 Stunden nach
dem Abschluss:

1. Die „Einsatzdaten“ des abgeschlossenen Einsatzes öffnen. Das Paneel „Einsatzabschluss“ nennt
   „Abgeschlossen am … von …“ und daneben, bis wann der Einsatz wieder zu öffnen ist.
2. „Einsatz wieder öffnen…“ wählen.
3. Unter „Grund“ eintragen, warum der Einsatz wieder geöffnet wird.

   ![Dialog „Einsatz wieder öffnen“ mit eingetragenem Grund](../bilder/einsatzabschluss/wieder-oeffnen.png)

4. „Einsatz wieder öffnen“ wählen. Ohne Verbindung zum Server ist der Knopf gesperrt („Ohne
   Verbindung nicht änderbar“).

Die App meldet „Einsatz wieder geöffnet“. Der Einsatz ist wieder aktiv und beschreibbar.

### Helferstunden ins Personalsystem übertragen

Für alle, die im abgeschlossenen Einsatz das Modul Personal lesen:

1. Die „Einsatzdaten“ des abgeschlossenen Einsatzes öffnen. Unter dem Paneel „Einsatzabschluss“
   steht das Paneel „Helferstunden“: je Person eine Zeile für jede Zeit im Einsatz, mit Beginn,
   Ende und Dauer. Oben rechts stehen die Zahl der Personen und die Summe.

   ![Paneel „Helferstunden“ mit drei Personen, Beginn, Ende und Dauer je Dienst, einer Zeile „bis Abschluss“ und der Marke „ohne Kennung“](../bilder/einsatzabschluss/helferstunden.png)

2. „CSV exportieren“ wählen. Der Browser lädt eine Datei `helferstunden-einsatz-<Nr>-<Datum>.csv`
   herunter. Der Winkel daneben bietet „Taktisch“ und „Datum und Uhrzeit“, wenn die Zeiten in einer
   anderen Schreibweise als der des Einsatzes stehen sollen.
3. Die Zeilen im Personalsystem der Organisation nachtragen, etwa als Helferstunden in HiOrg.

Am laufenden Einsatz gibt es das Paneel nicht: erst der Abschluss legt die Zeiten fest.

## Hintergrund

### Was der Abschluss bewirkt

- Der Einsatz ist eingefroren, auch für Einsatzverwaltung und System-Admins. Binnen 24 Stunden lässt
  er sich wieder öffnen (unten), danach nicht mehr.
- Das Einsatztagebuch erhält den Systemeintrag „Einsatz abgeschlossen“ mit der Person, die
  abgeschlossen hat.
- Offene Punkte warnen nur; der Abschluss geht auch mit offenen Aufträgen oder Betroffenen. Die
  Zahlen im Dialog zählen den ganzen Einsatz, auch Module, die für die eigene Person gesperrt sind.
  Bei einem gesperrten Modul steht nur die Zahl mit „nicht freigegeben“, ohne Einträge; „alle ›“
  steht nur bei Modulen, die sie öffnen darf.
- Abschließen und wieder öffnen gehen nur mit Verbindung zum Server. Ohne Netz wird nichts
  vorgemerkt: der Schritt geht sofort hinaus oder gar nicht.
- Hat jemand anderes den Einsatz inzwischen abgeschlossen oder wieder geöffnet, oder ist die
  Frist abgelaufen, schließt ein offener Dialog von selbst; das Paneel zeigt den neuen Stand.
- Nicht entlassene Fahrzeuge, Einheiten und Einsatzkräfte bleiben mit ihrem letzten Status in
  diesem Einsatz stehen; der Abschluss entlässt sie nicht. Für andere Einsätze sind sie frei und
  lassen sich dort disponieren. Der Dialog sagt das immer, auch wenn die offenen Punkte noch
  laden.
- Alle gekoppelten Geräte verlieren ihre Kopplung, und die Freigabe für Maschinenzugänge
  ([Anbindungen](anbindungen.md)) endet. Ebenso enden die Links des
  [Lagebilds für Externe](lagebild-extern.md) und die Einladung für [Helfer](helfer-anmelden.md):
  beide gelten nur, solange der Einsatz läuft.
- Hat der Einsatz oder die Organisation eine Aufbewahrungs-Dauer und noch keine
  Aufbewahrungsfrist, setzt der Abschluss die Frist auf Abschluss plus Dauer. Das
  Einsatztagebuch hält das fest. Eine schon gesetzte Frist bleibt unverändert.
- Bleibt der Einsatz ohne Frist, bekommen die System-Admins der Organisation einen Eingang
  „Einsatz ohne Aufbewahrungsfrist“, auch ohne Mitgliedschaft im Einsatz; wer abschließt, nicht.
  Er springt in den Reiter „Aufbewahrung“ des Einsatzes und ist für alle erledigt, sobald dort
  eine Frist steht oder der Einsatz wieder geöffnet wird.
- Hat die Organisation Vorgaben je Datenkategorie, entstehen daraus die Fristen für
  Behandlung, Personenauskunft und Anhänge dieses Einsatzes.
- Hat die Organisation eine Nachbereitung in Tagen, setzt der Abschluss ihr Ende auf Abschluss
  plus Dauer. Das Einsatztagebuch hält das fest. Danach übergibt ein ELW, der mit einem Hub
  gekoppelt ist, den Einsatz dem Hub; ohne Kopplung bleibt er, wo er ist.

Nur Aufbewahrungsfrist und Nachbereitung lassen sich danach noch ändern; das Kapitel
[Aufbewahrung](aufbewahrung.md) beschreibt den Weg und die Folgen.

### Was das Wiederöffnen bewirkt

- Der Einsatz ist wieder aktiv; Abschlusszeitpunkt und abschließende Person sind geleert.
- Das Einsatztagebuch erhält einen Systemeintrag „Einsatz wieder geöffnet“ mit dem
  ursprünglichen Abschlusszeitpunkt, der Person, die abgeschlossen hatte, und dem Grund; Erfasser
  ist die Person, die wieder öffnet.
- Was der Abschluss selbst gesetzt hat, nimmt das Wiederöffnen zurück, je mit einem Eintrag im
  Einsatztagebuch: die Aufbewahrungsfrist, die Fristen je Datenkategorie samt ihrer Vormerkung
  und das Ende der Nachbereitung. Eine von Hand gesetzte Aufbewahrungsfrist oder Kategorie-Frist
  bleibt; eine von Hand geänderte Nachbereitung geht mit. Ein erneuter Abschluss setzt die
  Fristen ab dem neuen Zeitpunkt.
- Gekoppelte Geräte und Maschinenzugänge bleiben getrennt: Geräte werden neu gekoppelt, die
  Freigabe einer Anbindung neu erteilt. Das gilt auch für Kopplungen an einer Installation, die
  den Einsatz nur spiegelt.
- Links des Lagebilds für Externe und die Einladung für Helfer leben nicht wieder auf: das
  Wiederöffnen widerruft sie. Jeder widerrufene
  Link steht mit seinem Empfänger im Einsatztagebuch; wer das Lagebild weiter braucht, bekommt
  einen neuen Link, und Helfer melden sich über eine neue Einladung an.

### Wie die Helferstunden gerechnet werden

- Eine Zeit im Einsatz beginnt mit der Alarmierung, ohne Alarmierung mit dem Eintreffen, und endet
  mit der Entlassung oder der Ablösung. Wer nach einer Ablösung zurückkommt, hat zwei Zeilen.
- Pausen zählen mit: eine Kraft in der Pause bleibt im Einsatz.
- Wer beim Abschluss noch nicht entlassen war, zählt bis zum Abschluss. Die Zeile trägt die Marke
  „bis Abschluss“.
- Die Dauer zählt volle Minuten je Zeile. Die Summe ist dieselbe wie die Helferstunden im
  Einsatzbericht.
- Stornierte Personen und gestrichene Zeitpunkte zählen nicht. Personen ohne Zeitpunkt in der
  Zeitachse stehen nur als Zahl unten im Paneel („… ohne Zeitachse“).
- „ohne Kennung“ trägt eine Person, die nicht aus den Stammdaten kommt (eine Spontankraft) oder
  dort keine Kennung aus einem Personalabruf hat. Sie lässt sich nur von Hand zuordnen.
- Die CSV-Datei hat die Spalten `name`, `beginn`, `ende`, `dauer` (Stunden und Minuten), `stunden`
  (Dezimalstunden mit Komma, auf zwei Stellen gerundet) und `vermerk`. Sie enthält Namen: wie jede
  Ausgabe mit Personenbezug nur so lange aufheben, wie es der Nachweis verlangt.

### Wann sich ein Einsatz nicht wieder öffnen lässt

- 24 Stunden nach dem Abschluss: der Knopf fehlt dann.
- Wenn die Aufbewahrung schon greift: der Einsatz oder eine seiner Datenkategorien ist
  geschwärzt, ein Löschersuchen ist gestellt, der Einsatz ist archiviert, zur Verwahrung
  übergeben oder zum Abräumen vorgesehen. Der Dialog nennt dann den Grund.
- Ist der Einsatz zur Löschung vorgemerkt, liest ihn niemand mehr, und er lässt sich auch nicht
  wieder öffnen.
- Am Spiegel eines Einsatzes, den eine gekoppelte Installation führt: wieder öffnen kann nur die
  führende Installation, der Spiegel folgt mit dem nächsten Abgleich.

### Wer einen abgeschlossenen Einsatz noch liest

Mitglieder des Einsatzes lesen ihn noch 24 Stunden nach dem Abschluss. Danach lesen ihn nur noch
die Einsatzverwaltung, Führungskräfte der Organisation und System-Admins, bis die
Aufbewahrungsfrist abläuft. Danach liest ihn niemand mehr, auch den Einsatzbericht nicht: die
Druckansicht zeigt dann „Einsatzbericht nicht verfügbar“ mit „Kein Zugriff oder
Aufbewahrungsfrist abgelaufen“.

### Wer abschließen und drucken darf

- **Abschließen** darf nur die Einsatzverwaltung eines laufenden Einsatzes. Ein System-Admin ohne
  diese Rolle sieht das Paneel am laufenden Einsatz nicht.
- **Wieder öffnen** dürfen binnen 24 Stunden die Einsatzverwaltung und System-Admins der
  Organisation des Einsatzes, auch ohne Rolle im Einsatz. Führungspersonal, Beobachter,
  Führungskräfte der Organisation, gekoppelte Geräte und System-Admins anderer Organisationen
  dürfen es nicht; ihnen fehlt der Knopf. Wer den abgeschlossenen Einsatz liest, sieht im Paneel,
  wann und von wem er abgeschlossen wurde.
- **Drucken** darf jeder, der die Einsatzdaten liest, auch ein Beobachter. Jeder Block holt
  seine Daten mit den Rechten der Person, die druckt. Sperrt der Einsatz ein Modul für sie, steht
  am Block „– kein Zugriff: …“ mit dem Modul, und die Druckansicht zeigt „Einsatzbericht nicht
  verfügbar“, bis der Block abgewählt ist.
- Ein im Einsatz ausgeblendetes Modul erscheint im Bericht als „In diesem Einsatz nicht genutzt“.

### Was die Einsatzakte enthält

Das Druckstück hat sieben Kapitel, jedes beginnt auf einer neuen Seite mit eigenem Druckkopf:

- **Einsatzbericht** mit allen Blöcken und allen drei Anlagen,
- **Einsatztagebuch** mit allen Einträgen,
- **Betroffene** mit Namen, wie die Betroffenenliste,
- **Aufträge** als Liste mit Nummer, Auftrag, Empfänger, Status, Erteilung und Abschluss; auch
  aufgehobene stehen darin,
- **Einsatzbefehle** und **Lageberichte**, nur freigegebene, je Kette der jüngste Stand, mit
  ihren Bildanlagen.
- **Amtliche Wetterwarnungen**, jede Fassung, die der Server während des Einsatzes festgehalten
  hat, nach Beginn: Stufe, Ereignis und Zeitraum, darunter wie sie endete („abgelaufen“,
  „aufgehoben …“, „ersetzt …“ durch eine neuere Fassung, „gilt noch“ oder „galt bei Abschluss
  noch“), die Gemeinde, wenn sie nicht die des Einsatzorts ist, und Überschrift und Text der
  Warnung. Anders als auf der Seite „Wetter & Pegel“ stehen auch ersetzte Fassungen darin. Eine
  Warnung, die kam und ging, während kein Gerät den Einsatz offen hatte, fehlt.

Ein Kapitel ohne Daten steht mit „keine Einträge“ da, ein im Einsatz ausgeblendetes Modul mit
„nicht genutzt“. Bei einem laufenden Einsatz trägt jeder Druckkopf „Vorläufig – Einsatz läuft“.

Das ZIP enthält jeden nicht gelöschten Anhang eines nicht stornierten Eintrags aus Einsatztagebuch, Dokumentenablage,
Betroffenen, Schäden, Tieren, Unfallhilfsstellen und den Anlagen freigegebener Befehle und
Lageberichte, je Modul und Datensatz in einem eigenen Ordner, dazu unter `Tabellen/` die Listen
der Betroffenen, Tiere und Schäden als CSV und die Datei `inhalt.csv` mit Pfad, Größe und
Prüfsumme jeder Datei. Die Dateien sind dieselben wie beim einzelnen Herunterladen, also ohne
Standort- und Gerätedaten. Eine Datei, die sich davon nicht bereinigen lässt, fehlt und steht in
`inhalt.csv` als „nicht enthalten“. Chat-Anhänge gehören nicht dazu.

Die Einsatzakte gibt es nur vollständig: wer eines ihrer Module nicht lesen darf, sieht
„Einsatzakte nicht verfügbar“ mit den gesperrten Modulen und bekommt kein ZIP. Wer die Akte
öffnet, steht im Zugriffsprotokoll der Betroffenen mit einem Druck; wer das ZIP lädt, mit einem
Export und je Anhang einer Person einem Eintrag, ebenso im Protokoll der Dateien jeder
Unfallhilfsstelle. Auf einem gekoppelten Gerät gibt es kein ZIP. Wird das ZIP für einen Einsatz
gerade erstellt, lehnt Lifeline Hub einen zweiten Abruf ab, bis das erste fertig ist; entstehen
auf dem Server schon zwei ZIPs, kommt der Hinweis, es gleich noch einmal zu versuchen.

### Wer im Bericht als Einsatzleitung steht

Der Block „Führung“ nennt unter „Einsatzleitung“ den Einsatzleiter mit „Seit“, wie er in
„Einsatzdaten“ festgelegt ist (siehe [Einsatzdaten und Führungsstelle](einsatzdaten.md)), sonst
„nicht erfasst“. Mitglieder mit der Rolle Einsatzverwaltung stehen dort nicht; die Rolle ist ein
Recht, keine Führungsfunktion.

Darunter nennt der Block unter „Führungsfunktionen“ für EL und S1 bis S6 die Mitglieder, die die
Funktion in ihrer Mitgliedschaft tragen, mehrere alphabetisch, sonst „nicht vergeben“; S7 steht
nur, wenn jemand es trägt. Gepflegt wird die Funktion im Reiter „Zugriff“ der Einstellungen (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).

### Was die Hilfeleistungen zählen

Der Block „Hilfeleistungen“ zählt Kontakte: jede erfasste Person außer den vermissten. Er nennt
sie nach Anlass, nach Stunde der Erfassung (in der Zeitzone der Organisation), nach Verbleib und
„Entlassen an“, dazu die Transporte nach Rettungsmittel und Ziel, die Ablehnungen gegen Rat und
die Kontakte je versorgender Einheit. Es sind nur Zahlen: kein Name, keine Registriernummer, kein
Fundort. Ein vorangemeldeter Transport zählt noch nicht als Transport. Eine Ablehnung gegen Rat
bleibt gezählt, wenn der Eigentransport danach übergeben wird. Das Ziel steht nur bei
Transporten im Bericht. Der Block braucht das Recht am Modul Betroffene, wie die Bilanz.

### Die Bilanzen im Bericht

Zwei Abschnitte zeigen als Bild, woraus ein Bestand entsteht, wie das Paneel „Bilanz“ im
[Lagebild](lagebild.md): im Block „Bilanz“ unter „Personen“ die Betroffenen von „erfasst“ bis „in
Versorgung“, im Block „Kräfte“ unter „Bilanz der Personen“ die Kräfte von „geführt“ bis „Personen
im Einsatz“, mit Stand Druckzeitpunkt, nach dem Abschluss höchstens dem Abschluss. Jede Säule trägt
Wort und Zahl, die Teile der letzten Säule stehen in einer Zeile darunter. „Personen im Einsatz“
zählt Personen; die Zeile „Stärke“ darüber ist die Stärke der Einheiten und kann davon abweichen.

### Der Kräfteverlauf im Bericht

Der Block „Kräfteverlauf“ zeigt die Stärke über den ganzen Einsatz und das Kommen und Gehen der
Einheiten, mit denselben Zahlen wie die Ansicht „Verlauf“ unter „Kräfte“ (siehe
[Kräfte und Kräfte-Zeitachse](meldebild.md)):

- unter „Stärke über die Zeit“ den Zeitraum von der ersten Alarmierung bis zum Abschluss (bei
  einem laufenden Einsatz bis zum Stand), den Höchststand mit Uhrzeit und die Zahl der Einheiten,
  darunter das Bild: oben die Stärke, hell darunter die Kräfte vor Ort, je Einheit eine Zeile mit
  „alarmiert“ und „vor Ort“ und dem Ende, etwa „abgelöst 13:30“. Bei mehr als 20 Einheiten steht
  das Bild in mehreren Stücken mit je eigener Zeitleiste untereinander.
- unter „Stärke je Stunde“ eine Zeile für den Beginn, jede volle Stunde und das Ende: Stärke, vor
  Ort, alarmiert und Einheiten.
- unter „Kommen und Gehen der Einheiten“ jede Alarmierung, jedes Eintreffen, jede Ablösung und
  Entlassung, älteste zuerst, mit dem Sprung der Personen und der Stärke danach. Aufgelöste
  Einheiten stehen mit „(aufgelöst)“.

Die Stärke zählt Personen ab ihrer Alarmierung; Personen ohne Einheit zählen mit, haben aber keine
eigene Zeile. Der Block braucht das Recht an den Modulen Einheiten und Personal. Ist Personal im
Einsatz ausgeblendet, fehlt die Stärke, und „Personal in diesem Einsatz nicht genutzt“ steht an
ihrer Stelle. Im Kurzbericht steht der Block nicht.

### Stand, Anlagen und Adresse

- Ein Bericht zu einem laufenden Einsatz trägt im Kopf „Vorläufig – Einsatz läuft“.
- Der Bericht ist ein Schnappschuss: Er zeigt den Stand beim Öffnen und ändert sich erst mit
  „Neu laden“.
- Die „Anlage Personal je Kopf“ „enthält Namen von Einsatzkräften“; vor der Weitergabe
  bedenken, wer den Ausdruck bekommt.
- Die „Anlage Materialverbrauch“ nennt je Verbrauchsgut die ausgegebene Menge, auch von Posten,
  die aus dem Einsatz genommen sind. Geräte stehen nicht darin. Sie braucht das Recht am Modul
  Material.
- Mindestens ein Block bleibt immer gewählt; der letzte lässt sich nicht abwählen.
- Die Auswahl steht in der Adresse der Seite. Ein Lesezeichen oder ein geteilter Link öffnet
  den Bericht mit denselben Blöcken.
