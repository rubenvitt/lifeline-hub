---
titel: Einstellungen des Einsatzes und Module
gruppen: [fuehrung]
reihenfolge: 600
quellen: [frontend/src/pages/EinsatzEinstellungenPage.tsx, frontend/src/pages/einstellungen/EinsatzAnzeige.tsx, frontend/src/components/AnzeigeLeisten.tsx, frontend/src/pages/einstellungen/EinsatzAllgemein.tsx, frontend/src/pages/einstellungen/EinsatzVerhalten.tsx, frontend/src/pages/einstellungen/EinsatzModule.tsx, frontend/src/pages/einstellungen/ModulEinstellungsListe.tsx, frontend/src/pages/einstellungen/EinsatzZugriff.tsx, frontend/src/pages/einstellungen/EinsatzAbloesung.tsx, frontend/src/pages/einstellungen/EinsatzGrenzwerte.tsx, frontend/src/abloesung/GrenzwerteModal.tsx, frontend/src/abloesung/grenzwerte.ts, src/routes/abloesung_schichtplan.rs, frontend/src/pages/einstellungen/EinsatzKennzahlen.tsx, frontend/src/pages/einstellungen/EinsatzBenachrichtigungen.tsx, frontend/src/pages/einstellungen/EinsatzUnterkunft.tsx, frontend/src/betreuung/unterkunft/RichtwerteListe.tsx, src/routes/unterkunft_richtwerte.rs, crates/lifeline-fachmodule/src/benachrichtigung/vorgabe.rs, crates/lifeline-fachmodule/src/benachrichtigung/aufloesung.rs, src/routes/lagekennzahl_wahl.rs, frontend/src/abloesung/SchichtmodellModal.tsx, src/routes/abloesung.rs, frontend/src/pages/einstellungen/optionen.ts, frontend/src/einsatz/rollenVokabular.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/aufbewahrung/fristModell.ts, crates/lifeline-fachmodule/src/einsatz/berechtigung.rs, crates/lifeline-fachmodule/src/einsatz/kontext.rs, crates/lifeline-fachmodule/src/einsatz/effektiv.rs, crates/lifeline-fachmodule/src/einsatz/modul_override.rs, crates/lifeline-fachmodule/src/einsatz/repo.rs, crates/lifeline-fachmodule/src/schichtmodell/repo.rs, frontend/src/pages/EinsaetzePage.tsx, frontend/src/components/vorgabeText.ts, src/routes/einsatz.rs, crates/lifeline-fachmodule/src/meldung/repo.rs, crates/lifeline-fachmodule/src/auftrag/repo.rs, frontend/src/pages/einstellungen/EinsatzSchichtlaengen.tsx, frontend/src/pages/einstellungen/EinsatzSpeicher.tsx, frontend/src/pages/einstellungen/speicherAblagen.ts, crates/lifeline-fachmodule/src/speicher_belegung.rs, src/routes/speicher_belegung.rs, crates/lifeline-fachmodule/src/speicher.rs]
---

## Überblick

Das Modul „Einstellungen“ eines Einsatzes legt fest, wie dieser eine Einsatz arbeitet: mit
welchem Modul er sich öffnet, wie Zeiten und Koordinaten erscheinen, wie Einträge nummeriert
werden, welche Fristen gelten und wer welche Module sieht. Jede Einstellung gilt nur für diesen
Einsatz. Was hier leer bleibt, übernimmt die Vorgabe der Organisation aus der Verwaltung, und
fehlt auch die, die Vorgabe des Systems.

Bedient wird das Modul mit dem Recht „Kopfdaten und Einstellungen“ (mitgeliefert: Einsatzverwaltung
und Führungspersonal), der Reiter „Module“ mit „Module ein- und ausblenden“, der Reiter „Zugriff“
mit „Zugriff verwalten“ (beide mitgeliefert nur bei der Einsatzverwaltung). Der Reiter „Ablösung“
legt das Schichtmodell fest, nach dem
die Ablösung des Einsatzes rechnet (Kapitel [Ablösung](abloesung.md)), dazu Höchstdienst und
Mindestruhe, gegen die Schichtplan, Seite „Kräfte“ und Personalliste prüfen. Der Reiter „Kennzahlen“
wählt, was Platz 3 der Kennzahlen im Lagebild zeigt, und schaltet die Reihe für den
Sanitätsdienst. Der Reiter „Benachrichtigungen“ legt fest,
welche Eingänge für welche Funktion still bleiben. Den Reiter „Aufbewahrung“ beschreibt das Kapitel
[Aufbewahrung](aufbewahrung.md), die Reiter „Pegel“ und „Geräte“ die Kapitel zu Wetter und
Pegeln und zu gekoppelten Geräten, den Reiter „Zugriff“ (wer im Einsatz mit welcher Rolle
arbeitet) das Kapitel [Rechte im Einsatz](rechte-im-einsatz.md). Der Reiter „Speicher“ zeigt, wie
viel Platz die Dateien des Einsatzes auf dem Server belegen und wo sie liegen; er ändert nichts
und steht jedem offen, der den Einsatz lesen darf. Der letzte Reiter „Anzeige“
ist keine Einstellung des Einsatzes: Er trägt Darstellung, Bediendichte und Helligkeit dieses
Geräts, wie im Benutzermenü (Kapitel [Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).

## Abläufe

### Einstiegsmodul und Anzeige festlegen

1. Im Einsatz „Einstellungen“ öffnen; der Reiter „Allgemein“ ist gewählt.
2. Unter „Einstiegsmodul“ das Modul wählen, mit dem sich der Einsatz öffnet.
3. Unter „Anzeige-Konventionen“ „Zeitzone“, „Zeitdarstellung“, „Einheiten“ und „Koordinatenformat“
   wählen. „Zeitdarstellung“ ist „Taktisch“ (101430okt26, die Vorgabe) oder „Datum und Uhrzeit“
   (10.10.26 14:30); sie gilt am Bildschirm und im Druck.
   Unter „Patientenanmeldung“ die „PZC-Liste“ wählen, wenn der Einsatz in einem anderen
   Leitstellenbereich liegt als die Organisation.

   ![Reiter „Allgemein“ mit Einstiegsmodul und Anzeige-Konventionen, alle Felder auf der Vorgabe](../bilder/einsatz-einstellungen/allgemein.png)

4. „Speichern“ wählen. Die App meldet „Einstellungen gespeichert“.

Ein Feld mit dem Zusatz „(Vorgabe)“ ist nicht gesetzt und folgt der Organisation. Wer ein Feld
leert, stellt es auf die Vorgabe zurück.

### Darstellung, Bediendichte und Helligkeit dieses Geräts wählen

1. Im Einsatz „Einstellungen“ öffnen und den Reiter „Anzeige“ wählen.
2. Unter „Anzeige auf diesem Gerät“ in den Leisten „Darstellung“, „Bediendichte“ und
   „Helligkeit in %“ den Wert wählen. Jede Wahl gilt sofort, ein Speichern gibt es nicht.

### Nummern, Fristen und automatische ETB-Einträge einstellen

1. Den Reiter „Verhalten & Automatik“ öffnen.
2. Für ETB, Meldungen und Aufträge je „Präfix …“ (höchstens acht Zeichen) und „Startwert …“
   eintragen.
3. „Bestätigungsfrist Meldungen (Minuten)“, „Quittierfrist Aufträge (Minuten)“,
   „Rückmeldefrist Einheiten (Minuten)“ und „Wartet lange im Bereitstellungsraum ab (Minuten)“
   eintragen.
4. Unter „Automatische ETB-Einträge“ „An“ oder „Aus“ wählen.

   ![Reiter „Verhalten & Automatik“: Präfixe und Startwerte gesperrt, Fristen und automatische ETB-Einträge auf der Vorgabe](../bilder/einsatz-einstellungen/verhalten.png)

5. „Speichern“ wählen.

### Das Schichtmodell des Einsatzes festlegen

Mit dem Schreibrecht in „Ablösung“ (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Ablösung“ öffnen. Unter „Schichtmodell des Einsatzes“ steht die Vorgabe des
   Einsatzes mit Bezeichnung, Regel, Vorwarnung, Planungsvorlauf und laufenden Schichten.

   ![Reiter „Ablösung“ mit dem Schichtmodell „12-h-Schicht Hochwasser“, Wechsel 0600/1800, Mindestdauer 4 h, darunter die Auswahl „Schichtmodell der Organisation“ mit „Übernehmen“](../bilder/einsatz-einstellungen/abloesung.png)

2. Um ein Schichtmodell der Organisation zu übernehmen, unter „Schichtmodell der Organisation“
   eines wählen und „Übernehmen“ wählen.
3. Für eigene Werte „Werte ändern“ wählen (hat der Einsatz noch kein Schichtmodell: „Eigene
   Werte setzen“), „Bezeichnung“, „Typ“ und „Schichtlänge“ bzw. „Wechselzeiten“ und „Mindestdauer“
   eintragen, nach Bedarf unter „Vorwarnung … · Planungsvorlauf …“ beide Werte, und „Speichern“
   wählen.
4. Soll der Einsatz ohne Schichtmodell arbeiten, „Vorgabe entfernen“ wählen. War das ein
   Versehen, in der Meldung „Rückgängig“ wählen.

Jede Änderung gilt sofort, ohne Speichern-Leiste. Die App meldet „Vorgabe des Einsatzes
gespeichert“.

### Die Schichtlänge je Abschnitt vorgeben

Mit dem Schreibrecht in „Ablösung“ (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Ablösung“ öffnen. Unter „Schichtlänge je Abschnitt“ steht je Abschnitt seine
   Schichtlänge, etwa „6 h · 2 laufend“, oder „keine Vorgabe“.
2. Beim Abschnitt den Stift wählen, die Schichtlänge als Dauer eintragen (leer für keine Vorgabe)
   und „Speichern“ wählen.

Die Vorgabe eines Abschnitts geht der des Einsatzes vor. Laufende Schichten des Abschnitts, die
ihr folgen, rechnen neu; Schichten mit eigener Schichtlänge bleiben (Kapitel
[Ablösung](abloesung.md)).

### Dienst und Ruhe festlegen

Mit dem Schreibrecht in „Ablösung“ (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Ablösung“ öffnen. Unter „Dienst und Ruhe“ stehen „Höchstdienst“ und
   „Mindestruhe“. Gilt die Vorgabe, steht sie mit dem Zusatz, etwa „12 h (Vorgabe)“.

   ![Paneel „Dienst und Ruhe“ mit Höchstdienst 10 h und Mindestruhe 8 h (Vorgabe), darüber das Schichtmodell des Einsatzes](../bilder/einsatz-einstellungen/dienst-und-ruhe.png)

2. „Werte ändern“ wählen. Im Dialog „Dienst und Ruhe“ unter „Höchstdienst“ und „Mindestruhe“ eine
   Dauer eintragen, etwa „10 h“, „7 h 30 min“ oder „90 min“. Ein leeres Feld heißt Vorgabe; der
   graue Text im Feld nennt sie. „Speichern“ wählen.
3. Um alle eigenen Werte auf die Vorgabe zu setzen, „Vorgaben wiederherstellen“ wählen. Der Knopf
   steht nur, solange ein eigener Wert gilt. War das ein Versehen, in der Meldung „Rückgängig“
   wählen.

Die App meldet „Dienst und Ruhe gespeichert“ bzw. „Vorgaben wiederhergestellt“.

### Richtwerte für die Unterkunft anpassen

Mit dem Recht „Kopfdaten und Einstellungen“ (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Unterkunft“ öffnen. Jede Zeile nennt einen Richtwert des Rechners „Unterkunft
   planen“, gruppiert nach „Schlafen“, „Sanitär“, „Gesundheit“, „Ver- und Entsorgung“,
   „Verpflegung“ und „Zelte“.
2. Den Wert für diesen Einsatz ins Feld eintragen und das Feld verlassen oder Enter drücken.
3. Um zum Wert der Organisation zurückzukehren, das Feld leeren und verlassen.

Jede Änderung gilt sofort, ohne Speichern-Leiste. Neben dem Feld steht, woher der wirksame Wert
kommt („Einsatz“, „Organisation“ oder „Vorgabe“), und die Vorgabe des Programms.

### Nachforderungen im Lagebild zeigen

Mit dem Schreibrecht in einem Modul (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Kennzahlen“ öffnen.
2. „Nachforderungen offen auf Platz 3“ einschalten. Platz 3 der Kennzahlen im Lagebild zeigt dann
   „Nachforderungen offen“ statt „Schäden offen“.
3. Zum Zurücknehmen den Schalter ausschalten.

Jede Änderung gilt sofort, ohne „Speichern“.

### Lagebild für den Sanitätsdienst zuschneiden

Mit dem Schreibrecht in einem Modul (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Kennzahlen“ öffnen.
2. „Reihe Sanitätsdienst“ einschalten. Das Lagebild zeigt dann Kontakte, letzte Stunde, in
   Versorgung, Transporte, verfügbare Einheiten und Vermisste, dazu das Paneel „Verlauf“ statt der
   Gefahrenmatrix (Kapitel [Lagebild](lagebild.md)).
3. Zum Zurücknehmen den Schalter ausschalten.

Ein Einsatz, der mit der Einsatzart Sanitätsdienst angelegt wird, etwa über die Vorlage
„Sanitätsdienst“, beginnt mit eingeschalteter Reihe.

### Eingänge für Funktionen still stellen

Mit dem Recht „Kopfdaten und Einstellungen“ (mitgeliefert: Einsatzverwaltung und Führungspersonal):

1. Den Reiter „Benachrichtigungen“ öffnen. Unter „Still je Funktion“ steht je Eingang eine Zeile,
   etwa „Neuer Auftrag“ oder „Neuer Lagebericht“.
2. In der Zeile unter „Still für“ die Funktionen wählen, für die der Eingang still sein soll, etwa
   „S2“ oder „ohne Funktion“. „niemand“ heißt: für alle ein Eingang.
3. Um eine Funktion herauszunehmen, ✕ an ihrem Namen wählen.

Jede Änderung gilt sofort, ohne „Speichern“. Ist die Zeile danach links rot markiert und steht
über der Liste ein Fehler, hat der Server die Änderung nicht angenommen; die Zeile steht wieder wie
vorher.

### Module ausblenden oder auf eine Rolle beschränken

Mit dem Recht „Module ein- und ausblenden“ (mitgeliefert: die Einsatzverwaltung):

1. Den Reiter „Module“ öffnen.
2. Unter „Modul filtern“ einen Teil des Modulnamens eintippen.
3. In der Zeile des Moduls „Sichtbar“ ausschalten, um es auszublenden, oder unter „Benötigte
   Rolle“ „Führung im Einsatz“, „Führungskraft der Organisation“ oder „System-Admin“ wählen.
   Aufgeklappt steht unter jeder Stufe, wer das Modul öffnet.

   ![Liste „Modul-Sichtbarkeit & Berechtigungen“, gefiltert auf „Lage“: Lagebild von der Organisation ausgeblendet, Lageberichte im Einsatz ausgeblendet, Lagemeldungen nur für die Führung im Einsatz](../bilder/einsatz-einstellungen/module.png)

4. Um einen eigenen Wert für „Sichtbar“ zurückzunehmen, in der Zeile „Vorgabe übernehmen“ wählen.
   Das Modul folgt dann wieder der Organisation.

Jede Änderung gilt sofort, ohne „Speichern“. Die App meldet „Modul-Einstellung gespeichert“.

### Belegten Speicher finden und aufräumen

1. Den Reiter „Speicher“ öffnen, oder im Eingang „Viel Speicher belegt“ wählen.
2. Oben stehen die belegte Größe und die Grenze, ab der der Server „Viel Speicher belegt“ meldet;
   der Balken wird rot, sobald die Grenze erreicht ist.
3. Unter „Ablagen“ die größte Ablage suchen. Die Spalte „Entfernen“ sagt, ob Entfernen dort Platz
   frei gibt, etwa „gibt Platz frei“ bei Kartenhintergründen oder „bleibt gespeichert“ bei
   Dokumenten.
4. „Öffnen“ in der Zeile führt zur Ablage, „Öffnen“ unter „Größte Dateien“ zur einzelnen Datei
   bzw. dem Datensatz, an dem sie hängt. Entfernt wird dort.

Fehlt „Öffnen“, darf das eigene Konto das Modul der Ablage nicht öffnen. Statt des Namens steht
dann „Datei in …“ mit dem Namen der Ablage.

## Hintergrund

### Speicherbelegung

Die Zahl oben ist dieselbe, nach der der Server „Viel Speicher belegt“ an alle mit „Zugriff
verwalten“ schickt: alle Dateien des Einsatzes, auch weich entfernte und noch nicht zugeordnete Uploads.
Jede Datei zählt in genau einer Ablage, die Summe der Ablagen ist die Zahl oben.

- **Entfernt, noch gespeichert:** Dateien, die an Dokumenten, Personen, Schäden, Tieren oder
  Unfallhilfsstellen entfernt oder deren Chat-Nachrichten gelöscht wurden, und Dateien, die die
  Schwärzung zum Entfernen vorgesehen hat. Sie bleiben bis zur Schwärzung gespeichert und
  erscheinen nicht unter „Größte Dateien“.
- **Noch nicht zugeordnet:** hochgeladen, aber an nichts gehängt; der Server verwirft sie nach 24
  Stunden.
- **ETB:** Dateien an ETB-Einträgen lassen sich nicht entfernen; ein Eintrag ist unveränderlich.
- **Anlagen von Lageberichten und Befehlen** geben nur im Entwurf Platz frei; danach gehören sie
  zum Dokument.
- **Stornierte Datensätze:** Dateien an stornierten Personen, Schäden, Tieren oder
  Unfallhilfsstellen bleiben in ihrer Ablage, unter „Größte Dateien“ ohne „Öffnen“.
- **Chat:** Dateien aus dem Chat erscheinen ohne Namen; wer sie sehen darf, regelt der Kanal.

Führt eine andere Instanz den Einsatz (Spiegel), steht oben ihr Name statt Grenze und Balken. Die
Zahlen sind dann die der Kopie auf diesem Server; die Meldung „Viel Speicher belegt“ und das
Aufräumen gehören zur führenden Instanz.

### Woher ein Wert kommt

Jede Einstellung gilt in der Reihenfolge Einsatz, Organisation, System. Steht unter einem Feld
„Vorgabe der Organisation: …“, hat die Verwaltung dafür einen eigenen Wert gesetzt; das Kapitel
[Verwaltung](verwaltung.md) beschreibt diese Vorgaben. Das gilt auch für „Sichtbar“ und
„Benötigte Rolle“ der Module. Ohne beide gelten: Einstiegsmodul
„Überblick“, Gerätezeit, 24 Stunden, metrisch, WGS84 dezimal, Bestätigungsfrist 5 Minuten, keine
Quittierfrist, Rückmeldefrist 60 Minuten, „wartet lange“ im Bereitstellungsraum ab 120 Minuten,
automatische ETB-Einträge an. Als Einstiegsmodul stehen nur fertige Module zur Wahl. Die Fristen
und die Wartezeit nehmen 1 bis 10080 Minuten (sieben Tage).

Die Rückmeldefrist läuft ab der letzten Rückmeldung einer Einheit, ohne jede Rückmeldung ab ihrem
Eintreffen, nach einem neuen Eintreffen ab diesem; abgelöste und entlassene Einheiten haben keine
Frist (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)). Ab der Wartezeit unter
„Wartet lange im Bereitstellungsraum ab (Minuten)“ steht eine Kraft im Bereitstellungsraum in Gelb
mit „wartet lange“, ohne Hinweis und ohne Ton (Kapitel
[Bereitstellungsräume](bereitstellungsraeume.md)).

Wer ein Formular mit ungespeicherten Eingaben verlassen will, bekommt die Rückfrage
„Ungespeicherte Änderungen“.

### Schichtmodell des Einsatzes

Beim Anlegen bekommt ein Einsatz eine Kopie des Schichtmodells seiner Einsatz-Vorlage, wenn sie
eines vorgibt, sonst des Schichtmodells, das die Organisation als Vorgabe führt. Der Dialog „Neuen
Einsatz anlegen“ nennt es in der Zeile „Schichtmodell: … (Vorgabe Vorlage)“ oder „Schichtmodell: …
(Vorgabe)“. Hat weder die Vorlage noch die Organisation eines, hat der Einsatz keine Vorgabe. „Übernehmen“ kopiert ein Modell der
Organisation; spätere Änderungen in den Stammdaten erreichen den Einsatz nicht. Ändert sich die
Vorgabe, rechnen die laufenden Schichten neu, die ihr folgen. Entfernen lässt ihre Schichtlänge
stehen, die Vorwarnung fällt auf 30 Minuten. Jede Änderung steht im Einsatztagebuch als
Entscheidung. Ist das Modul Ablösung im Einsatz nicht freigegeben, zeigt der Reiter nur „Modul
„Ablösung“ nicht freigegeben“.

### Dienst und Ruhe

„Höchstdienst“ ist die längste Zeit, die eine Kraft am Stück im Dienst sein soll, 1 h bis 24 h.
„Mindestruhe“ ist die Ruhe, die sie zwischen zwei Diensten braucht, 0 min bis 24 h. Eine Pause,
die kürzer als die Mindestruhe ist, unterbricht den Dienst nicht. Bei „0 min“ trennt jede Lücke.
Ohne eigenen Wert gelten 12 h und 8 h.

Gegen beide Werte prüfen der Befund „zu lange im Dienst“ im Schichtplan und die Wörter „zu lang“
und „Ruhe zu kurz“ auf der Seite „Kräfte“ und in der Personalliste (Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)). Eine Änderung wirkt dort sofort, auch auf
anderen Geräten und ohne Neuladen, auch für Personen, die die Ablösung nicht sehen. Die Ansicht
„Schichtplan“ nennt die Werte über dem Raster; wer sie ändern darf, kommt mit „ändern“ hierher.
Das Einsatztagebuch hält jede Änderung fest, etwa „Schichtplan: höchstens 10 h im Dienst,
mindestens 8 h Ruhe (Vorgabe).“

### Nummern

Präfix und Startwert eines Nummernkreises lassen sich nur ändern, solange darin noch keine
Nummer vergeben ist. Danach sind beide Felder gesperrt: „Erste Nummer bereits vergeben — nicht
mehr änderbar“. So bleiben die Nummern eines Einsatzes eindeutig.

### Automatische ETB-Einträge

Steht die Einstellung auf „An“, schreibt jede neue Meldung einen ETB-Eintrag vom Typ „Meldung“
und jeder neue Auftrag einen vom Typ „Anordnung“. Auf „Aus“ entstehen diese Einträge nicht;
was ins Einsatztagebuch gehört, trägt dann jemand selbst ein.

### Kennzahlen im Lagebild

Das Lagebild zeigt immer sechs Kennzahlen; zwei Plätze wechseln mit Entscheidungen am Einsatz
(Kapitel [Lagebild](lagebild.md)). „Nachforderungen offen“ ist eine solche Entscheidung: gewählt
bleibt gewählt, auch wenn gerade keine Nachforderung offen ist (dann steht dort 0). Eine
angeordnete Evakuierung geht vor: Solange sie besteht, zeigt Platz 3 „Evakuiert“, und der Reiter
nennt das unter dem Schalter. Die Wahl bleibt gespeichert und wirkt wieder, sobald die Evakuierung
aufgehoben ist. Wer das Modul Nachforderungen nicht sehen darf, sieht auf Platz 3 „Nachforderungen
offen“ mit „—“ und „nicht freigegeben“, nie eine Zahl. Lagebilder, die gerade offen sind, bieten
den neuen Zuschnitt über den Hinweis „Kennzahlreihe geändert: …“ an.

Die „Reihe Sanitätsdienst“ ersetzt alle sechs Plätze. Solange sie gilt, wirkt „Nachforderungen
offen auf Platz 3“ nicht, und der Reiter nennt das unter dem Schalter; die Wahl bleibt gespeichert.
Eine spätere Änderung der Einsatzart schaltet die Reihe nicht um. Der Lagemonitor zeigt in dieser
Reihe die Kachel „Hilfeleistungen“ (Kapitel [Lagemonitor](lagemonitor.md)).

### Still je Funktion

Still heißt: Die Benachrichtigung steht nur unter „Eingänge“ bei „Früher“, ohne Band, Ton und
Zahl, wie eine Art, die jemand für sich abgeschaltet hat (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Sie geht an dieselben Personen wie sonst; die
Einstellung ändert nur, wie laut sie bei ihnen ankommt.

Die Funktionen einer Person sind die Funktion ihrer Mitgliedschaft im Einsatz (gepflegt unter
„Mitglieder“) und EL, wenn sie als Einsatzleiter an der eigenen Führungsstelle erfasst ist. Hat
sie keine, gilt „ohne Funktion“. Still wird ein Eingang nur, wenn er für jede ihrer Funktionen
still steht: Wer als Einsatzleiter erfasst ist und S2 trägt, bekommt einen Auftrag als Eingang,
solange nur S2 still steht. Wer eine Art unter „Benachrichtigungen“ im
Benutzermenü selbst abgeschaltet hat, bekommt sie weiter still, gleich was hier steht.

Ohne Einstellung ist „Neuer Lagebericht“ still, alle anderen Eingänge sind laut. Alarme, die
Unwetterwarnung, „Neuer Einsatz“, „Aufnahme in einen Einsatz“ und „Weitere Einsatzverwaltung im
Notweg“ stehen nicht in der Liste; sie
lassen sich hier nicht still stellen. Die Einstellung gilt für Benachrichtigungen, die danach
entstehen; was schon im Verlauf steht, bleibt, wie es ist. Welche Namen die Funktionen tragen,
folgt den Bezeichnungen der Organisation; S7 steht nur in der Liste, wenn die Organisation es
führt.

### Was „Sichtbar“ und „Benötigte Rolle“ bewirken

- **Ausgeblendet** fehlt ein Modul in der Navigation aller Personen und ist für sie gesperrt.
  Nur System-Admins erreichen es noch über seine Adresse; in ihrer Navigation fehlt es ebenso.
- **„Führung im Einsatz“** lässt alle mit dem Recht „Zur Führung gehören“ (mitgeliefert:
  Einsatzverwaltung und Führungspersonal), Führungskräfte der Organisation und System-Admins in das
  Modul. Beobachter und Mitarbeit bleiben draußen, ebenso gekoppelte Geräte: ein Gerät arbeitet an
  einer Stelle und zählt nicht als Führung. Wer als Einsatzverwaltung ein Modul der Führung
  vorbehalten will, wählt diese Stufe; damit sperrt sie sich nicht selbst aus. Eine eigene Rolle
  ohne „Zur Führung gehören“ bleibt draußen ([Einsatzrollen](einsatzrollen.md)).
- **„Führungskraft der Organisation“** lässt nur Führungskräfte der Organisation und
  System-Admins in das Modul. Gemeint ist die Rolle in der Organisation, nicht die im Einsatz:
  Einsatzverwaltung und Führungspersonal ohne diese Organisationsrolle bleiben draußen.
- **„System-Admin“** lässt nur System-Admins in das Modul.
- **„Frei (alle)“** schränkt nichts ein; es gelten die Rollen im Einsatz.

Ohne eigenen Wert im Einsatz folgen „Sichtbar“ und „Benötigte Rolle“ den „Modulen für alle
Einsätze“ der Organisation, auch während der Einsatz läuft. Blendet die Organisation ein Modul aus,
steht der Schalter aus und darunter „Vorgabe der Organisation: ausgeblendet“. Wer ihn einschaltet,
setzt einen eigenen Wert: Das Modul bleibt in diesem Einsatz sichtbar, bis jemand „Vorgabe
übernehmen“ wählt. Eine geänderte Rolle ändert die Sichtbarkeit nicht.
„Einsatzdaten“ und „Einstellungen“ sind „immer sichtbar, nicht ausblendbar“, damit sich niemand
selbst aussperrt.

Wurde der Einsatz mit einer Einsatz-Vorlage angelegt (Kapitel [Stammdaten](stammdaten.md)),
stehen die Module, die sie ausblendet, als eigene Werte des Einsatzes aus: der Schalter ist aus,
und in der Zeile steht „Vorgabe übernehmen“. Einschalten setzt den eigenen Wert auf sichtbar;
„Vorgabe übernehmen“ nimmt ihn zurück, und das Modul folgt wieder der Organisation. Ein Modul, das
die Organisation selbst ausblendet, bleibt auch mit Vorlage ausgeblendet.

### Wer was darf

- „Allgemein“ und „Verhalten & Automatik“ ändert, wer das Recht „Kopfdaten und Einstellungen“
  hat, die Aufbewahrungs-Dauer, wer das Recht „Fristen“ hat; dazu System-Admins der Organisation
  des Einsatzes. „Kopfdaten und Einstellungen“ tragen mitgeliefert Einsatzverwaltung und
  Führungspersonal, „Fristen“ nur die Einsatzverwaltung.
- „Module“ ändert, wer das Recht „Module ein- und ausblenden“ hat (mitgeliefert: die
  Einsatzverwaltung), sowie System-Admins der Organisation des Einsatzes.
  Die Hinweise „Vorgabe der Organisation: …“ in „Module“ sieht jede Person, die im Einsatz
  mitarbeitet oder zur Organisation des Einsatzes gehört, auch ohne Rolle in der Organisation.
- „Zugriff“ bedient in einem laufenden Einsatz nur, wer dort „Zugriff verwalten“ darf, auch ein
  System-Admin nur mit diesem Recht. Verwaltet dort niemand Erreichbares mehr den Zugriff,
  bestimmt ein System-Admin oder eine Führungskraft der Organisation im Notweg eine weitere
  Einsatzverwaltung ([Rechte im Einsatz](rechte-im-einsatz.md)).
- „Ablösung“ ändert, wer im laufenden Einsatz das Schreibrecht in „Ablösung“ hat, wie die
  Schichtlänge eines Abschnitts; ein System-Admin ohne Rolle im Einsatz sieht sie nur.
  Das gilt für das Schichtmodell, die Schichtlänge je Abschnitt und „Dienst und Ruhe“.
- „Unterkunft“ ändert, wer das Recht „Kopfdaten und Einstellungen“ hat, sowie System-Admins der
  Organisation des Einsatzes, solange er läuft; alle anderen sehen die Werte nur.
- „Kennzahlen“ ändert, wer im laufenden Einsatz in irgendeinem Modul schreiben darf, wie die
  Pegel; ein System-Admin ohne Rolle im Einsatz sieht den Schalter nur.
- „Benachrichtigungen“ ändert, wer das Recht „Kopfdaten und Einstellungen“ hat, sowie
  System-Admins der Organisation des Einsatzes, solange er läuft. Wer den Einsatz sieht, sieht die Liste; an den
  Zeilen steht dann „nur lesen“ bzw. nach dem Abschluss „Einsatz abgeschlossen“.
- „Anzeige“ bedient jede Person, die den Einsatz sieht, auch ohne Schreibrecht und im
  abgeschlossenen Einsatz: Die Wahl gilt nur für das eigene Gerät.
- Alle anderen sehen die Einstellungen als „Nur Ansicht“.

Nach dem Abschluss ist der Einsatz eingefroren; nur Aufbewahrungsfrist und Nachbereitung lassen
sich noch ändern. Binnen 24 Stunden lässt er sich wieder öffnen, siehe
[Einsatz abschließen und Einsatzbericht](einsatzabschluss.md). Die Rollen im
Einsatz beschreibt [Rechte im Einsatz](rechte-im-einsatz.md).
