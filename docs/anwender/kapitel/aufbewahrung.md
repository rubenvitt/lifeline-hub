---
titel: Aufbewahrung
gruppen: [administration]
reihenfolge: 660
quellen: [frontend/src/aufbewahrung/FristPaneel.tsx, frontend/src/aufbewahrung/NachbereitungPaneel.tsx, frontend/src/aufbewahrung/fristModell.ts, frontend/src/aufbewahrung/KategorieFristen.tsx, frontend/src/aufbewahrung/kategorieText.ts, frontend/src/aufbewahrung/AufbewahrungUebersicht.tsx, frontend/src/aufbewahrung/ArchivAktePage.tsx, frontend/src/aufbewahrung/ArchivPaneel.tsx, frontend/src/pages/einstellungen/ArchivSchluessel.tsx, frontend/src/aufbewahrung/Loeschersuchen.tsx, frontend/src/aufbewahrung/ArchivPersonAntragDialog.tsx, frontend/src/aufbewahrung/PersonensucheDialog.tsx, frontend/src/aufbewahrung/SchwaerzungsantragDialog.tsx, frontend/src/aufbewahrung/WiederherstellenDialog.tsx, frontend/src/pages/einstellungen/EinsatzAufbewahrung.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/pages/einstellungen/EinsatzDefaults.tsx, frontend/src/pages/einstellungen/KategorieVorgabenPaneel.tsx, src/routes/einsatz.rs, src/routes/aufbewahrung.rs, src/main.rs, crates/lifeline-fachmodule/src/config.rs, crates/lifeline-einsatz/src/einsatz/retention.rs, crates/lifeline-fachmodule/src/einsatz/purge_scheduler.rs, crates/lifeline-einsatz/src/einsatz/berechtigung.rs, crates/lifeline-einsatz/src/einsatz/aufbewahrung_kategorie.rs, crates/lifeline-einsatz/src/einsatz/schwaerzung_registry.rs, crates/lifeline-einsatz/src/einsatz/nachbereitung.rs, crates/lifeline-einsatz/src/einsatz/abraeumen.rs, crates/lifeline-fachmodule/src/einsatz/archiv.rs, crates/lifeline-einsatz/src/einsatz/archiv/karenz.rs, crates/lifeline-fachmodule/src/einsatz/archiv/einspielen.rs, frontend/src/aufbewahrung/ArchivEinspielen.tsx, src/routes/archiv_einspielen.rs, crates/lifeline-fuehrung/src/instanz/repo.rs, crates/lifeline-einsatz/src/einsatz/archiv/loeschersuchen.rs, crates/lifeline-einsatz/src/einsatz/archiv/personen.rs, crates/lifeline-einsatz/src/aufbewahrung/antrag.rs, crates/lifeline-einsatz/src/org/archiv_empfaenger.rs, crates/lifeline-fuehrung/src/instanz/spiegel/lebensende.rs, crates/lifeline-fuehrung/src/instanz/fuehrung/loeschvermerk.rs]
---

## Überblick

Ein abgeschlossener Einsatz enthält Personendaten: Namen, Kontakte, Zustand von Patienten,
Fotos. Die Aufbewahrung legt fest, wie lange sie gelesen werden können und wann sie geschwärzt
werden. Dafür trägt jeder Einsatz eine **Aufbewahrungsfrist**, auf Wunsch dazu eigene Fristen je
Datenkategorie. Nach Ablauf schwärzt der Server die Personendaten; übrig bleibt ein pseudonymes
Gerüst, das Skelett, mit dem Einsatztagebuch im Wortlaut.

Die Frist eines Einsatzes setzt die Einsatzverwaltung oder ein System-Admin. Vorgaben, Übersicht,
Archivakte und Löschersuchen sind Sache der System-Admins.

## Abläufe

### Die Aufbewahrungs-Dauer eines laufenden Einsatzes festlegen

Für die Einsatzverwaltung, das Führungspersonal und System-Admins der Organisation des Einsatzes,
solange er läuft:

1. Im Einsatz „Einstellungen“ öffnen und den Reiter „Aufbewahrung“ wählen.
2. Im Paneel „Aufbewahrung & Archiv“ unter „Aufbewahrungs-Dauer (Tage)“ eine Zahl von 1 bis 3650
   eintragen. Bleibt das Feld leer, gilt die Vorgabe der Organisation; das Feld nennt sie als
   „Vorgabe der Organisation: … Tage“.
3. „Speichern“ wählen. Die App meldet „Einstellungen gespeichert“.

Die Dauer wirkt erst mit dem Abschluss: Hat der Einsatz dann noch keine Frist, setzt der Abschluss
sie auf Abschluss plus Dauer. Danach ist das Feld gesperrt („Einsatz abgeschlossen“), und es zählt
nur noch die Frist.

### Die Aufbewahrungsfrist eines Einsatzes setzen

Für die Einsatzverwaltung und System-Admins der Organisation des Einsatzes:

1. Im Einsatz „Einstellungen“ öffnen und den Reiter „Aufbewahrung“ wählen.
2. Im Paneel „Aufbewahrungsfrist“ „Frist ändern“ wählen.
3. Unter „Neue Aufbewahrungsfrist“ einen Zeitpunkt wählen, oder „Unbegrenzt aufbewahren“
   einschalten.

   ![Dialog „Aufbewahrungsfrist ändern“ mit Datumsfeld und dem Schalter „Unbegrenzt aufbewahren“](../bilder/aufbewahrung/frist-aendern.png)

4. „Frist setzen“ wählen, bei unbegrenzter Aufbewahrung „Frist aufheben“.
5. Wird die Frist kürzer, auch beim ersten Setzen, die Rückfrage „Aufbewahrungsfrist
   verkürzen?“ mit „Verkürzen“ bestätigen.

Ist der Einsatz abgeschlossen, stehen unter der Frist die Datenkategorien „Behandlung“,
„Personenauskunft“ und „Anhänge“, jede mit eigenem „Frist ändern“. Die erste Frist einer
Kategorie verlangt eine „Rechtsgrundlage“.

### Die Nachbereitung eines Einsatzes ändern

Für die Einsatzverwaltung und System-Admins der Organisation des Einsatzes, ab dem Abschluss:

1. Im Einsatz „Einstellungen“ öffnen und den Reiter „Aufbewahrung“ wählen.
2. Im Paneel „Nachbereitung“ „Nachbereitung ändern“ wählen.
3. Unter „Ende der Nachbereitung“ einen Zeitpunkt wählen, oder „Ohne Nachbereitung“ einschalten.
4. „Frist setzen“ wählen, ohne Nachbereitung „Frist aufheben“.

### Vorgaben der Organisation festlegen

Für System-Admins:

1. Oben „Verwaltung“ öffnen und unter „Einstellungen“ „Einsatz-Vorgaben“ wählen.
2. Im Paneel „Aufbewahrung“ die „Aufbewahrungs-Dauer (Tage)“ eintragen und bei Bedarf „Skelett
   endgültig löschen nach (Tage ab Abschluss)“ und „Nachbereitung (Tage ab Abschluss)“.
3. Im Paneel „Aufbewahrung je Datenkategorie“ je Kategorie eine Dauer und die Rechtsgrundlage
   eintragen.
4. „Speichern“ wählen.
5. Wird die Skelett-Frist zum ersten Mal gesetzt oder verkürzt, die Rückfrage „Skelett-Frist
   bestätigen?“ mit „Skelette löschen lassen“ bestätigen.

### Archiv-Schlüssel einrichten

Für System-Admins an der Installation, die die Einsätze nach der Nachbereitung verwahrt: am Hub,
oder an einer Installation, die sich bei keiner anderen meldet, etwa einer Einzelinstallation.
Nötig ist das Werkzeug [age](https://age-encryption.org) ab Version 1.3.0 (oder rage ab 0.13.0)
auf dem Rechner, der den privaten Schlüssel verwahrt.

1. Dort einen quantensicheren Schlüssel erzeugen: `age-keygen -pq -o archiv-schluessel.txt`. Die
   Datei enthält den privaten Schlüssel; die Zeile `# public key: age1pq1…` nennt den
   öffentlichen.
2. In der Verwaltung unter „Einstellungen“ „Archiv-Schlüssel“ öffnen und „Schlüssel eintragen“
   wählen.
3. Eine „Bezeichnung“ eintragen, etwa den Ort der Verwahrung, und unter „Öffentlicher Schlüssel“
   die Zeichenkette `age1pq1…` einfügen. „Eintragen“ wählen.
4. Der Dialog „Probe für …“ zeigt einen verschlüsselten Text. Ihn kopieren, in eine Datei
   `probe.age` legen und dort entschlüsseln: `age -d -i archiv-schluessel.txt probe.age`.
5. Den achtstelligen Code unter „Code“ eintragen und „Prüfen“ wählen.

Erst ein geprüfter Schlüssel gilt. Wer den Dialog vorher schließt, gibt den Code später über das
Menü des Schlüssels mit „Code eingeben …“ ein; die Probe selbst zeigt die App nur einmal. Nach
fünf falschen Codes ist die Probe gesperrt: dann den Schlüssel entfernen und neu eintragen.

Ein Schlüssel ohne `-pq` (`age1…`) heißt in der Liste „Klassisch“. Hat die Organisation einen
geprüften quantensicheren Schlüssel, gehen neue Archive nur noch an diese; die klassischen
heißen dann „Klassisch · nicht genutzt“ und zählen nicht mehr zu den zwei Schlüsseln unten.
Ältere Archive bringt der Betrieb per Befehl auf die neuen Schlüssel (Handbuch Betrieb, „Archive
umschlüsseln“); erst danach die klassischen entfernen.

Mindestens zwei geprüfte Schlüssel an getrennten Orten verwahren. Geht der private Schlüssel
verloren, lässt sich kein Archiv mehr öffnen, das an ihn verschlüsselt ist. Ob es sich öffnen
lässt, zeigt sich am ersten Archiv: es in der Karenz prüfen (nächster Ablauf).

### Ein Archiv herunterladen

Für System-Admins:

1. In der Verwaltung „Aufbewahrung“ öffnen und die Archivakte des Einsatzes wählen.
2. Im Paneel „Archiv“ „Herunterladen“ wählen. Die Datei heißt
   `einsatz-<Einsatznummer>-block-<n>.sqlite.age`.
3. Am Rechner mit dem privaten Schlüssel entschlüsseln:
   `age -d -i archiv-schluessel.txt -o einsatz.sqlite einsatz-…-block-1.sqlite.age`.

Jeder Abruf steht im Zugangsprotokoll unter „Archiv heruntergeladen“.

Zum Ansehen in Lifeline Hub wird der Block wieder eingespielt, in der Verwaltung (übernächster
Ablauf) oder durch den Betrieb per Befehl (Handbuch Betrieb, „Archiv eines Einsatzes
einspielen“).

### Ein Archiv in der Karenz prüfen

Für System-Admins, sobald ein Einsatz archiviert ist. Die Benachrichtigung „Einsatz archiviert“
im Eingang springt in seine Archivakte; das Paneel „Archiv“ nennt unter „Schwärzung am“, bis wann
der Einsatz noch im Klartext an der Installation liegt.

1. Den Block herunterladen und entschlüsseln wie im Ablauf oben. Gelingt das, ist alles in
   Ordnung; die Benachrichtigung ist mit dem ersten Download für alle Admins erledigt.
2. Gelingt es nicht, etwa weil der private Schlüssel fehlt: unter „Einstellungen“
   „Archiv-Schlüssel“ einen neuen Schlüssel eintragen und prüfen, den alten entfernen.
3. In der Archivakte „Wiederherstellen“ wählen und eine neue Frist angeben. Das verwirft das
   Archiv und das Ende der Nachbereitung.
4. Am Einsatz im Paneel „Nachbereitung“ ein neues Ende setzen. Endet es, archiviert der Server
   den Einsatz neu, an die dann geprüften Schlüssel.

### Ein Archiv einspielen

Für System-Admins, an einer Installation, bei der sich keine andere meldet. Eine Direktkopplung
vor Ort zählt dabei nicht: ein ELW, der einem zweiten ELW den Code ausgestellt hat, spielt weiter
ein.

1. In der Verwaltung „Aufbewahrung“ öffnen und „Archiv einspielen“ wählen.
2. Unter „Archivblock“ die heruntergeladene Datei `….sqlite.age` wählen.
3. Unter „Privater Archiv-Schlüssel“ „Datei“ wählen und die Schlüsseldatei angeben, oder
   „Eingefügt“ wählen und den Schlüssel `AGE-SECRET-KEY-PQ-1…` (klassisch `AGE-SECRET-KEY-1…`)
   einfügen. Ist die Schlüsseldatei mit
   einer Passphrase geschützt, diese unter „Passphrase der Schlüsseldatei“ angeben.

   ![Dialog „Archiv einspielen“ mit Archivblock, Art des Schlüssels und Passphrase](../bilder/aufbewahrung/archiv-einspielen.png)

4. „Einspielen“ wählen. Nach dem Hochladen steht „Wird eingespielt“; danach nennt die Übersicht
   den Einsatz, bis wann er bleibt, und die Hinweise. „Einsatz öffnen“ führt hinein.

Der Einsatz steht dann bis zu 7 Tage lang in der Einsatzliste, nur lesbar, mit dem Band „Aus dem
Archiv · bis …“ über jeder seiner Seiten, und verschwindet danach von selbst; endet eine Frist
des Blocks früher, schon dann.

### Abgeschlossene Einsätze überblicken

Für System-Admins:

1. In der Verwaltung „Aufbewahrung“ öffnen.
2. Über das Trichterzeichen am Kopf „Zustand“ einen oder mehrere Zustände ankreuzen, etwa
   „Frist läuft“ und „fällig“; die Zahl hinter jedem Zustand nennt, wie viele Einsätze ihn tragen.
   Ein Klick auf einen Spaltenkopf sortiert, etwa nach „Frist“. Sortierung und Filter stehen in der
   Adresse und gelten beim Rückweg aus der Archivakte wieder.

   ![Übersicht „Aufbewahrung“ mit zwei abgeschlossenen Einsätzen, einer ohne Frist, einer mit laufender Frist](../bilder/aufbewahrung/uebersicht.png)

   Ein Einsatz, den ein ELW nach der Nachbereitung an den Hub übergeben hat, steht am ELW als
   „verwahrt“ mit „An … übergeben“; eine Archivakte gibt es dazu nicht mehr.
3. Unter 1600 px Fensterbreite stehen „Vorgemerkt am“, „Schwärzung auf Antrag ab“ und „Geschwärzt am“
   nicht in der Tabelle; bei Bedarf unter „Spalten“ einblenden.
4. Eine Zeile wählen, um die Archivakte des Einsatzes zu öffnen.

Die Archivakte zeigt Aufbewahrung, Datenkategorien, Löschersuchen, Register und das
Einsatztagebuch, alles pseudonym: „ohne Namen, Kontakte, Orte und Sachverhalt“. Oben steht je
nach Zustand „Frist ändern“ oder „Wiederherstellen“. Die Register und die Löschersuchen
sortieren und filtern ebenfalls im Spaltenkopf, etwa nach „Status“ oder „Ausmaß“; diese Wahl gilt,
solange die Akte offen ist.

### Einem Löschersuchen nachkommen

Für System-Admins, wenn eine Person die Löschung ihrer Daten verlangt:

1. In der Verwaltung „Aufbewahrung“ öffnen und die Archivakte des Einsatzes wählen.
2. Im Paneel „Löschersuchen (Art. 17)“ „Person suchen und schwärzen“ wählen, unter „Name oder
   Rufnummer“ den ganzen Namen oder die Rufnummer eintragen, „Suchen“ wählen und beim Treffer
   „Antrag stellen“. Soll der ganze Einsatz geschwärzt werden, stattdessen „Einsatz sofort
   schwärzen“ wählen; in der Karenz nach der Archivierung heißt der Knopf „Einsatz schwärzen und
   Archiv löschen“. Ein archivierter Einsatz hat nach der Karenz keine Personensuche mehr; dafür
   gibt es den nächsten Ablauf.
3. Das „Aktenzeichen des Löschersuchens“ eintragen, ohne Namen.
4. Zur Bestätigung die angezeigte Kennung eintippen.

   ![Dialog „Löschersuchen“ für einen Einsatz mit Warnung, Aktenzeichen DS-2026-017 und Bestätigungsfeld](../bilder/aufbewahrung/loeschersuchen.png)

5. „Einsatz schwärzen lassen“ bzw. „Person schwärzen lassen“ wählen. Die App meldet
   „Löschersuchen erfasst — Vollzug in 24 Stunden“.

Bis zum Vollzug lässt sich der Antrag in der Liste des Paneels zurücknehmen.

### Einem Löschersuchen an einem archivierten Einsatz nachkommen

Für System-Admins nach der Karenz, wenn der Einsatz schon geschwärzt ist, zusammen mit jemandem,
der den Server betreibt und einen privaten Archiv-Schlüssel der Organisation hat:

1. Die Kennung der Person auf dem Server suchen lassen:
   `lifeline-hub archiv personen --einsatz <ID> --identitaet <Schlüsseldatei> --suche <Name>`.
   Die ID steht in der Adresse der Archivakte; die Ausgabe nennt je Treffer Kennung und Namen.
2. In der Verwaltung „Aufbewahrung“ öffnen und die Archivakte des Einsatzes wählen.
3. Im Paneel „Löschersuchen (Art. 17)“ „Person per Kennung schwärzen“ wählen. Soll der ganze
   Einsatz samt Archiv gelöscht werden, stattdessen „Einsatz und Archiv löschen“ wählen und wie
   im Ablauf oben fortfahren.
4. Unter „Kennung der Person“ die Kennung eintragen, etwa `R-042`; darunter steht die Art der
   Person. Das „Aktenzeichen des Löschersuchens“ eintragen, ohne Namen.
5. „Person schwärzen lassen“ wählen. In den ersten 24 Stunden lässt sich der Antrag in der Liste
   zurücknehmen.
6. Nach 24 Stunden steht am Antrag „wartet auf Befehl mit Archiv-Schlüssel“. Dann auf dem Server
   `lifeline-hub archiv loeschersuchen --identitaet <Schlüsseldatei> --einsatz <ID>` ausführen
   lassen, mit der ID aus Schritt 1. Die
   Ausgabe nennt je Einsatz die Kennungen und die Zahl der Blöcke; danach steht der Antrag als
   vollzogen in der Liste.

## Hintergrund

### Der Weg eines Einsatzes

1. **Laufender Einsatz:** Eine Frist sperrt nie einen laufenden Einsatz; sie greift erst ab dem
   Abschluss.
2. **Abschluss:** Ohne gesetzte Frist setzt der Abschluss sie aus der Aufbewahrungs-Dauer des
   Einsatzes oder der Organisation. Ohne Dauer bleibt der Einsatz ohne Frist; das nennt schon der
   Dialog des Abschlusses, und die System-Admins der Organisation bekommen danach einen Eingang
   „Einsatz ohne Aufbewahrungsfrist“, der in den Reiter „Aufbewahrung“ des Einsatzes springt. Wird
   der Einsatz binnen 24 Stunden wieder geöffnet, nimmt das die so gesetzte Frist und die Fristen
   je Datenkategorie zurück; von Hand gesetzte bleiben (siehe
   [Einsatz abschließen und Einsatzbericht](einsatzabschluss.md)).
3. **Frist abgelaufen:** Ab dann ist der Einsatz für alle gesperrt, auch für die Einsatzverwaltung
   und System-Admins; es bleibt nur die pseudonyme Archivakte. Der Server prüft alle zehn
   Minuten und merkt ihn zur Löschung vor.
4. **Karenz:** 30 Tage lang lässt er sich noch wiederherstellen: in der Archivakte
   „Wiederherstellen“ wählen und eine neue Frist in der Zukunft oder „Unbegrenzt aufbewahren“
   angeben. Ein archivierter Einsatz ist ab der Archivierung in dieser Karenz; Wiederherstellen
   verwirft dort sein Archiv und das Ende der Nachbereitung.
5. **Schwärzung:** Danach entfernt der Server die Personendaten, Anhänge und Bilder der
   Lagekarte unwiderruflich. Das Skelett bleibt mit Einsatzdaten, Zählern und dem
   Einsatztagebuch im Wortlaut.
6. **Endgültige Löschung:** Hat die Organisation eine Skelett-Frist, löscht der Server das
   Skelett danach samt Einsatztagebuch. Übrig bleibt eine Zeile im Löschprotokoll der
   Organisation. Kannte eine gekoppelte Installation den Einsatz, bleibt dazu seine technische
   Kennung als Löschvermerk stehen, ohne Bezeichnung, Ort oder Inhalt; mit ihr erfährt die
   andere Installation, dass es den Einsatz nicht mehr gibt.

Vormerkung, Schwärzung und jede Änderung einer Frist stehen im Einsatztagebuch.

### Nachbereitung und Verwahrung

Die Nachbereitung ist die Zeit nach dem Abschluss, in der ein Einsatz an der Installation bleibt,
an der er läuft. Hat die Organisation eine Nachbereitung in Tagen, setzt der Abschluss ihr Ende
auf Abschluss plus Dauer; das Einsatztagebuch hält es fest, ebenso jede Änderung. Das
Wiederöffnen nimmt das Ende zurück, ein erneuter Abschluss setzt es neu.

Mit dem Ende der Nachbereitung gilt an einem ELW, der mit einem Hub gekoppelt ist:

- **Eigene Einsätze** übergibt der ELW dem Hub zur Verwahrung. Der Hub übernimmt den Einsatz mit
  allen Einträgen und Anhängen als eigenen Einsatz; ab dann gelten dort seine Aufbewahrung und
  die Fristen je Datenkategorie, die der ELW mitgibt. Das Einsatztagebuch am Hub nennt „Zur
  Verwahrung übernommen von …“. Trägt am Hub schon ein Einsatz dieselbe Einsatznummer, bekommt
  der übernommene eine neue, und der Eintrag nennt beide. Erst wenn der Hub die Übernahme
  bestätigt, löscht der ELW den Einsatz; im Löschprotokoll bleibt eine Zeile mit der Nummer.
- **Fehlt dem Hub noch etwas**, etwa ein neuerer Stand oder ein Anhang, wartet die Übergabe.
  Das Paneel „Nachbereitung“ nennt dann „Wartet auf …“ und den Grund; fehlende Anhänge holt der
  Hub zuerst. Solange der Hub nicht bestätigt hat, bleibt der Einsatz am ELW. Läuft in dieser
  Zeit seine Aufbewahrungsfrist ab, geht die Frist vor: der ELW merkt ihn zur Löschung vor und
  schwärzt ihn wie jeden anderen Einsatz.
- **Ändert sich der Einsatz am ELW während der Übergabe**, etwa seine Frist, bleibt er am ELW.
  Das Paneel nennt „Nach der Übergabe geändert“. Der Hub behält seinen Stand vom Zeitpunkt der
  Übernahme.
- **Nicht übergeben** wird ein Einsatz, der zur Löschung vorgemerkt oder geschwärzt ist oder ein
  offenes Löschersuchen hat.
- **Spiegel von Einsätzen des Hubs** löscht der ELW nach dem Ende der Nachbereitung, sobald kein
  Antrag mehr offen ist und keine nicht übernommene Änderung (siehe „Instanzkopplung“). Bis dahin
  steht im Hinweisband „Nachbereitung vorbei“, und die Einsatzleitung bekommt einmal die
  Benachrichtigung „Änderungen nicht übernommen“. Der Einsatz bleibt am Hub.

Ohne Kopplung zu einem Hub bleibt ein Einsatz nach der Nachbereitung, wo er ist, außer die
Organisation hat einen geprüften Archiv-Schlüssel (siehe „Archiv nach der Nachbereitung“). Löscht eine
Installation einen Einsatz, den sie führt, löscht die gekoppelte ihren Spiegel davon beim
nächsten Abgleich. Hat sie den Einsatz ursprünglich selbst angelegt und die Führung abgegeben,
gilt das nur, solange bei ihr die Führung je Einsatz eingeschaltet ist; sonst bleibt der Spiegel
stehen.

### Archiv nach der Nachbereitung

Verwahrend ist jede Installation, deren Organisation sich bei keiner anderen meldet: der Hub,
ebenso eine Einzelinstallation oder ein ELW ohne Kopplung. Hat die Organisation dort mindestens
einen geprüften Archiv-Schlüssel, archiviert der Server jeden ihrer Einsätze, sobald dessen
Nachbereitung endet:

- Er legt eine Datei mit dem ganzen Einsatz an, mit Einträgen, Registern, Lagekarte und
  Anhängen, und verschlüsselt sie an alle geprüften Schlüssel der Organisation. Lesen kann das
  Archiv nur, wer einen der privaten Schlüssel hat, auch der Server selbst nicht.
- Danach merkt er den Einsatz zur Löschung vor; geschwärzt wird er erst nach der Karenz von
  30 Tagen. In dieser Zeit lässt sich das Archiv prüfen und der Einsatz wiederherstellen, und die
  System-Admins der Organisation bekommen einen Eingang „Einsatz archiviert“, der in die
  Archivakte springt. Erledigt ist er mit dem ersten Download, mit dem Wiederherstellen oder mit
  der Schwärzung. Das Einsatztagebuch nennt die Archivierung und den Tag der Schwärzung.
- Nach der Schwärzung bleiben an der Installation das Skelett und die Archivakte.
- **Fristen je Datenkategorie** gelten im Archiv weiter. Läuft eine Kategorie früher ab als der
  Einsatz, entstehen mehrere Blöcke: Block 1 mit allem gilt bis zur ersten Kategorie-Frist,
  Block 2 ohne diese Kategorie bis zur nächsten, und so fort; der letzte gilt bis zum Ende der
  Aufbewahrungsfrist des Einsatzes, ohne Frist unbegrenzt. Ein abgelaufener Block wird gelöscht,
  das Einsatztagebuch nennt ihn. Heruntergeladen wird immer der Block, der gerade gilt.
- **Nicht archiviert** wird ein Einsatz, dessen Aufbewahrungsfrist schon abgelaufen ist, der zur
  Löschung vorgemerkt, geschwärzt oder zum Abräumen vorgemerkt ist, ein Demo-Einsatz und ein
  Einsatz mit offenem Löschersuchen. Ein ELW, der seine Einsätze einem Hub übergibt,
  archiviert nicht selbst.
- Ein **Löschersuchen** an einem archivierten Einsatz für den ganzen Einsatz löscht alle Blöcke
  unwiderruflich. Eines für eine Person entfernt sie aus allen Blöcken; die Blöcke behalten
  Nummer und Frist und werden an die heute geprüften Schlüssel der Organisation neu
  verschlüsselt. In der Karenz macht das der Server selbst aus dem Klartext; fehlt ihm ein
  geprüfter Schlüssel, löscht er das Archiv. Nach der Karenz übernimmt den Vollzug ein Befehl
  mit einem privaten Archiv-Schlüssel; bis dahin bleibt der Antrag offen, und der Einsatz wird
  erst geschwärzt, wenn kein solcher Antrag mehr offen ist.
- Die Skelett-Frist wartet, bis der letzte Block gelöscht ist.

### Archiv einspielen

- **Nur in die eigene Organisation**, und nur, wenn sie im Archiv denselben Namen trägt. Sonst
  lehnt die App ab und nennt beide Namen. Ebenso abgelehnt werden ein Block, dessen
  Aufbewahrung abgelaufen ist, ein Schlüssel, der nicht passt, und ein Block, den diese
  Installation selbst schon gelöscht hat. Ist seit dem Download die Frist einer Datenkategorie
  abgelaufen, wird sie vor dem Einspielen geschwärzt; der Hinweis nennt sie.
- **Nicht, wo sich andere melden:** Meldet sich eine andere Installation bei dieser, etwa an
  einem Hub, fehlt „Archiv einspielen“; eine Direktkopplung vor Ort zählt nicht. Der private
  Schlüssel gehört nicht an eine Installation, die aus dem Netz erreichbar ist. An einer
  Einzelinstallation ohne Kopplung geht beides, Archivieren und Einspielen.
- **Der Schlüssel wird nicht gespeichert.** Er liegt nur für das Einspielen im Speicher des
  Servers, nicht in der Datenbank, nicht auf der Platte und nicht im Zugangsprotokoll.
- **Bis 256 MiB.** Einen größeren Block spielt der Betrieb per Befehl ein.
- Das Einspielen hält den Server kurz auf; während eines laufenden Einsatzes besser nicht. Das
  Zugangsprotokoll nennt es unter „Archiv eingespielt“ mit der Person.

### Fristen je Datenkategorie

- **Behandlung**: Zustand, PAT-Nummer, benötigte Fachrichtung, Anlass der Hilfeleistung und
  Unverträglichkeiten der Personen, Lage und Notiz ihrer Verletzungen, die Einsatznummer der Leitstelle am Transport sowie
  die Notizen zu Sichtung, Verlauf und UHS-Belegung.
- **Personenauskunft**: Herkunftsadresse und Melderkontakt der Personen.
- **Anhänge**: Datei-Anhänge und die Bilder der Lagekarte.

Ohne eigene Frist „folgt der Frist des Einsatzes“. Eine Kategorie-Frist wirkt nur, wenn sie
früher abläuft als die des Einsatzes. Danach wird die Kategorie vorgemerkt und nach 30 Tagen
Karenz geschwärzt; der Einsatz selbst bleibt lesbar. Name, Geburtsdatum, Fundort und Verbleib
einer Person bleiben, bis alle Zwecke der Person abgelaufen sind. Zur Behandlung gehört eine
Person, sobald sie eine Sichtung, eine Verlaufsnotiz, eine UHS-Belegung, einen Zustand, eine
Verletzung, eine Maßnahme, einen Transport, eine PAT-Nummer, die Kontamination
„kontaminiert“ oder am Verbleib eine Einsatznummer der Leitstelle trägt, auch wenn der Eintrag
aufgehoben ist („nicht kontaminiert“ zählt nicht); ihr Name bleibt dann bis zum Ablauf der
Behandlung.

Auch nach der Schwärzung bleiben die Angaben aus festen Listen ohne Freitext:
Sichtungskategorie, Körperregion, Ansicht, Art und Schwere einer Verletzung, die Maßnahmen,
Priorität und Art des Transports, die Kontamination sowie am Verbleib „Entlassen an“, die
Ablehnung gegen Rat und der Stand der Unterschrift.

Während der Karenz bleiben die Daten der Kategorie lesbar, auch in Druck und Export. Wer eine
Höchstfrist einhalten muss, wählt die Dauer deshalb so, dass Dauer und 30 Tage Karenz zusammen
darunter bleiben. Daher lautet der Vorschlag für die Personenauskunft 0 Tage.

### Löschersuchen

- Ein Löschersuchen wartet nicht auf Frist und Karenz. Es wird 24 Stunden nach dem Erfassen
  vollzogen; bis dahin lässt es sich zurücknehmen. Ausnahme ist eines für eine Person an einem
  archivierten Einsatz nach der Karenz: Es lässt sich ebenso nur in den ersten 24 Stunden zurücknehmen, vollzogen
  wird es aber erst, wenn auf dem Server der Befehl mit dem Archiv-Schlüssel läuft. Nach den
  24 Stunden steht es bis dahin offen in der Liste, mit „wartet auf Befehl mit Archiv-Schlüssel“.
- **Person:** Entfernt werden Name, Kontakt, Adresse und Notizen der Person, bei Betroffenen
  auch ihre Fotos und Dateien. Erwähnungen in Freitexten (Einsatztagebuch, Chat,
  Führungsmodule) bleiben stehen.
- **Einsatz:** Alle personenbezogenen Angaben des Einsatzes werden geschwärzt; das
  Einsatztagebuch bleibt im Wortlaut.
- Das Aktenzeichen bleibt im Einsatztagebuch stehen und darf deshalb keinen Namen enthalten.
- Wer beim Vollzug eine Person oder eine Druckansicht des Einsatzes offen hat, sieht ihren Inhalt
  sofort verschwinden; dort steht dann „Stand nach einer Schwärzung geleert“. Neu geladen wird
  erst mit „Erneut abrufen“, und erst dann steht ein Zugriff im Zugriffsprotokoll der Betroffenen.
- Möglich ist ein Löschersuchen nur an einem abgeschlossenen, noch nicht geschwärzten Einsatz.
  Ausnahme ist ein archivierter Einsatz nach der Karenz: Er ist schon geschwärzt, ein
  Löschersuchen für den ganzen Einsatz löscht sein Archiv, eines für eine Person schwärzt sie in
  allen Blöcken. In der Karenz schwärzt eines für den ganzen Einsatz ihn und löscht sein Archiv,
  eines für eine Person schwärzt sie im Klartext und in allen Blöcken.
  Heruntergeladene Blöcke erreicht beides nicht: Sie sind mit zu löschen. An dieser Installation
  lässt sich ein vorher heruntergeladener Block danach nicht mehr einspielen, und eine schon
  eingespielte Kopie geht mit.
- Die Suche nach der Kennung im Archiv und der Vollzug im Archiv stehen im Zugangsprotokoll
  („Archiv durchsucht“, „Person im Archiv geschwärzt“), ohne Suchtext und ohne Namen.

### Wer was darf

- **Frist eines Einsatzes und der Kategorien:** Einsatzverwaltung und System-Admins der
  Organisation des Einsatzes, auch nach dem Abschluss.
- **Nachbereitung eines Einsatzes:** wie die Frist, ab dem Abschluss.
- **Aufbewahrungs-Dauer im Einsatz:** Einsatzverwaltung, Führungspersonal und System-Admins der
  Organisation des Einsatzes, nur solange er läuft.
- **Vorgaben, Übersicht, Archivakte, Löschersuchen und Wiederherstellen:** nur System-Admins,
  und nur für Einsätze der eigenen Organisation.
- **Archiv-Schlüssel und Archiv-Download:** nur System-Admins der eigenen Organisation; jede
  Änderung und jeder Abruf steht im Zugangsprotokoll.
- **Archiv einspielen:** nur System-Admins, in die eigene Organisation, und nicht an einer
  Installation, bei der sich eine andere meldet (eine Direktkopplung vor Ort zählt nicht).

## Grundlagen und Quellen

- **Art. 17 DSGVO** (Recht auf Löschung): Grundlage des Löschersuchens.
- **age** ([age-encryption.org](https://age-encryption.org)): Format und Werkzeug der
  Verschlüsselung von Archiv und Schlüsselprobe.
- Vorschläge für die Dauer je Datenkategorie, die die App beim Eintragen nennt:
  - Behandlung 3650 Tage, nach § 630f Abs. 3 BGB entsprechend und der Empfehlung des DRK-LV
    Saarland zur patientenbezogenen Datenerfassung im Sanitätsdienst.
  - Personenauskunft 0 Tage, nach § 46 Abs. 5 BHKG NRW (Auskunftsstelle: höchstens ein Monat).
  - Anhänge 30 Tage, nach § 32b Abs. 3 NKatSG (Drohnenbilder: höchstens zwei Monate).

  Die Vorschläge sind keine Vorgaben; welche Frist gilt, entscheidet die Organisation.
