---
titel: Einsatzabschnitte und Führungsorganisation
gruppen: [fuehrung]
reihenfolge: 130
quellen: [frontend/src/pages/EinsatzabschnittePage.tsx, frontend/src/pages/einsatzabschnitte/abschnittStaerke.ts, frontend/src/pages/einsatzabschnitte/AbschnittDetail.tsx, frontend/src/pages/einsatzabschnitte/AbschnittEinheiten.tsx, frontend/src/pages/einsatzabschnitte/AbschnittWahl.tsx, frontend/src/pages/einsatzabschnitte/AbschnittAnlegenModal.tsx, frontend/src/pages/einsatzabschnitte/GliederungDrag.tsx, frontend/src/pages/einsatzabschnitte/VerschiebenDialog.tsx, frontend/src/pages/einsatzabschnitte/useNewGesture.ts, frontend/src/pages/einsatzabschnitte/gliederungDragKern.ts, frontend/src/pages/einsatzabschnitte/nurKritische.ts, frontend/src/components/organigramm/useGehaltenerBaum.ts, src/routes/einsatz_einheit.rs, frontend/src/pages/einsatzabschnitte/Organigramm.tsx, frontend/src/pages/einsatzabschnitte/fuehrungsorganisation.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/fuehrung/, src/routes/einsatzabschnitt.rs, crates/lifeline-fachmodule/src/einsatzabschnitt/mod.rs, crates/lifeline-fachmodule/src/fuehrung/, frontend/src/einsatz/einsatzleiter.ts, frontend/src/components/SprechgruppenPicker.tsx, frontend/src/components/useFeldKonflikt.tsx, frontend/src/auftraege/AuftraegeDesEmpfaengers.tsx, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

„Einsatzabschnitte“ gliedert den Einsatz räumlich oder nach Aufgaben. Jeder Abschnitt trägt
Leitung, Lage, Auftrag, Funkangaben und die Einheiten, die ihm zugeordnet sind; Abschnitte lassen
sich unterteilen. Die Seite hat zwei Ansichten: die „Gliederung“ zum Pflegen und das
„Organigramm“, das die Führungsorganisation des Einsatzes zeigt, druckt und in einen Lagebericht
übernimmt. Lesen können alle Mitglieder des Einsatzes, pflegen dürfen Einsatzverwaltung und
Führungspersonal.

## Abläufe

### Einen Abschnitt nachsehen

1. „Einsatzabschnitte“ öffnen. Die „Gliederung“ zeigt den Baum der Abschnitte mit Lage, Stärke,
   Zahl der direkt zugeordneten Einheiten und dem Hinweis „ohne Leiter“. Einsatzverwaltung und
   Führungspersonal finden daneben „Leiter eintragen“ (Ablauf „Einen fehlenden Abschnittsleiter
   eintragen“).
2. Einen Abschnitt wählen. Rechts stehen seine Angaben, der „Lagezustand“, die „Zugeordneten
   Einheiten“ und die offenen „Aufträge“ an den Abschnitt. „Alle Aufträge dieses Abschnitts ›“
   öffnet die Einzelaufträge mit dem Abschnitt als Empfängerfilter; Aufträge an seine Einheiten
   zählen dort nicht mit.

   ![Gliederung mit dem gewählten Abschnitt Sanitätsdienst, seinen Angaben und der Stufenleiste des Lagezustands](../bilder/einsatzabschnitte/gliederung.png)

3. „Auf Karte zeigen ›“ oben rechts bei den Angaben öffnet die [Lagekarte](lagekarte.md) mit dem
   Fokus auf diesen Abschnitt: Kräfte anderer Abschnitte erscheinen dort blass.

### Einen Abschnitt anlegen

Für Einsatzverwaltung und Führungspersonal:

1. Im Seitenkopf „Abschnitt anlegen“ wählen. Gibt es noch keinen, steht „Noch keine
   Abschnitte“ mit „Ersten Abschnitt anlegen“, das dasselbe öffnet.
2. „Name“ eintragen, bei Bedarf „Kurzbezeichnung“ und den „Über-Abschnitt“ für einen
   Unterabschnitt.

   ![Dialog „Abschnitt anlegen“ mit Name, Kurzbezeichnung und Über-Abschnitt](../bilder/einsatzabschnitte/abschnitt-anlegen.png)

3. „Anlegen“ wählen. Der neue Abschnitt steht danach gewählt in der Gliederung; Lagezustand,
   Leitung, Auftrag und Funkangaben werden dort ergänzt.

### Die Lage eines Abschnitts setzen

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung den Abschnitt wählen.
2. Unter „Lagezustand“ die Stufe wählen: „nicht beurteilt“, „planmäßig“, „angespannt“ oder
   „kritisch“. Die Wahl gilt sofort.

### Eine Angabe ändern

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung den Abschnitt wählen.
2. Auf den Wert der Angabe tippen, etwa auf den Abschnittsleiter; eine leere Angabe heißt
   „… eintragen“.
3. Den neuen Wert eingeben und „Speichern“ wählen. „Abbrechen“ lässt den alten Wert stehen.
4. Hat ein anderer Arbeitsplatz dieselbe Angabe seit dem Öffnen geändert, fragt die App
   „Zwischenzeitlich geändert“ und nennt den neuen Wert. „Meine Änderung übernehmen“ speichert
   die eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand. Wer die Rückfrage mit
   Escape schließt, entscheidet nichts: die Eingabe bleibt offen.

### Einen fehlenden Abschnittsleiter eintragen

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung beim Abschnitt mit „ohne Leiter“ auf „Leiter eintragen“ klicken. Der
   Abschnitt ist gewählt, und das Feld „Abschnittsleiter“ steht offen.
2. Die Person wählen und „Speichern“ wählen. „ohne Leiter“ verschwindet.
3. Aus dem Organigramm führt „Abschnittsleiter eintragen“ über dem Baum an dieselbe Stelle. Fehlt
   mehreren Abschnitten die Leitung, nennt der Knopf ihre Zahl und öffnet ein Menü mit ihren
   Namen.

Ohne Recht fehlt „Leiter eintragen“ in der Gliederung, und „Abschnittsleiter eintragen“ im
Organigramm ist gesperrt und nennt den Grund, etwa „Einsatz abgeschlossen“. Ist das Modul Personal
für den Einsatz gesperrt, ist das leere Feld „Abschnittsleiter“ gesperrt: „Modul Personal
gesperrt“. Ein eingetragener Leiter lässt sich weiter entfernen.

Funk und Telefon stehen getrennt: „Rufname“ ist der Funkrufname der Abschnittsleitung, etwa
„Rotkreuz Musterstadt 1/10-1“ (höchstens 200 Zeichen), dazu die „Sprechgruppen“. Unter „Telefon
und weitere Verbindungen“ wählt ein Tipp auf eine Nummer sie; geändert wird über „Bearbeiten“
neben der Liste. Dort fügt „Verbindung hinzufügen“ eine Zeile mit Mittel, Nummer oder Adresse und
Hinweis an; „Speichern“ übernimmt die ganze Liste, höchstens zehn Verbindungen. Der Funkplan
nimmt den Rufnamen vor der Kurzbezeichnung.

Fehlt eine Sprechgruppe in der Liste, legt „neue Sprechgruppe anlegen“ sie für diesen Einsatz an
(„Neue Bezeichnung“, „Neue Betriebsart“, dann „Anlegen“). Sie trägt danach den Zusatz „(lokal)“.
Steht die Sprechgruppe mit dieser Betriebsart schon in der Liste, etwa aus dem Katalog der
Organisation, wählt „Anlegen“ sie aus, statt eine zweite anzulegen.

Jede hinzugefügte oder entfernte Sprechgruppe steht danach im Einsatztagebuch. Was ein anderer
Arbeitsplatz währenddessen an den Sprechgruppen ändert, bleibt erhalten.

### Einen Abschnitt umhängen

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung den Abschnitt am Griff vor seinem Namen fassen.
2. Auf den künftigen Über-Abschnitt ziehen und loslassen. Gestrichelt umrandet sind die Ziele,
   die den Abschnitt annehmen; seine eigenen Unterabschnitte und sein jetziger Über-Abschnitt
   tragen keinen Rahmen. Unter dem Baum erscheint dabei „Oberste Ebene“: dort losgelassen, steht
   der Abschnitt ohne Über-Abschnitt.
3. Der Hinweis „„…“ unter „…“ verschoben“ (bzw. „„…“ auf die oberste Ebene verschoben“) bietet
   einige Sekunden lang „Rückgängig“ an.

Für Einsatzverwaltung und Führungspersonal, ohne Ziehen, etwa per Tastatur oder mit Handschuh:

1. Den Abschnitt wählen, im Menü „Weitere Aktionen“ „Verschieben unter …“ wählen.
2. Im Dialog das Ziel wählen; „Oberste Ebene“ steht zuerst, der jetzige Ort trägt den Zusatz
   „(jetziger Ort)“ und ist nicht wählbar. Der Abschnitt selbst und seine Unterabschnitte stehen
   nicht in der Liste.

   ![Dialog „„Sanitätsdienst“ verschieben unter …“ mit den Zielen Oberste Ebene, Betreuung und Logistik](../bilder/einsatzabschnitte/verschieben-unter.png)

### Einheiten im Abschnitt hinzufügen und lösen

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung den Abschnitt wählen.
2. Unter „Zugeordnete Einheiten“ in „Einheit hinzufügen …“ eine Einheit wählen. Einheiten ohne
   Abschnitt stehen zuerst unter „Ohne Abschnitt“, danach die anderer Abschnitte unter deren
   Namen; eine von dort gewählte wechselt den Abschnitt. Der Hinweis „„…“ zu „…“ zugeordnet“
   bietet einige Sekunden lang „Rückgängig“ an.

   ![„Zugeordnete Einheiten“ des Abschnitts mit geöffneter Auswahl „Einheit hinzufügen …“, darin die Gruppen „Ohne Abschnitt“ und die anderer Abschnitte](../bilder/einsatzabschnitte/einheit-hinzufuegen.png)

3. Gibt es die Einheit noch nicht, ihren Namen tippen und „„…“ als Einheit anlegen“ wählen. Sie
   entsteht gleich in diesem Abschnitt; Typ, Stärke und Besatzung kommen auf ihrer Seite dazu.
4. Zum Lösen im Menü „⋮“ der Einheit „Aus Abschnitt lösen“ wählen. Die Zeile bleibt stehen und
   zeigt „Gelöst“; „Rückgängig“ auf der Zeile ordnet die Einheit wieder zu. Danach steht sie
   „nicht zugeordnet“.

Das Menü „⋮“ trägt nur eine Einheit mit eigenem Abschnitt. Eine Einheit mit „über …“ erbt den
Abschnitt ihrer Über-Einheit und geht mit ihr.

Für Einsatzverwaltung und Führungspersonal, mit der Maus:

1. Unter „Zugeordnete Einheiten“ die Einheit am Griff vor ihrem Namen fassen und auf einen
   anderen Abschnitt der Gliederung ziehen.
2. Der Hinweis „„…“ zu „…“ zugeordnet“ bietet einige Sekunden lang „Rückgängig“ an.

Hinzufügen, Lösen und Ziehen verlangen zusätzlich die Freigabe des Moduls Einheiten; ohne sie
fehlen Auswahl und Menü.

### Einen Abschnitt auflösen

Für Einsatzverwaltung und Führungspersonal:

1. In der Gliederung den Abschnitt wählen.
2. Unter den Angaben das Menü „Weitere Aktionen“ öffnen, „Auflösen“ wählen und die Rückfrage
   „Abschnitt „…“ auflösen?“ mit „Abschnitt auflösen“ bestätigen.

### Das Organigramm ansehen, drucken oder übernehmen

1. In der Leiste „Ansicht“ „Organigramm“ wählen.

   ![Organigramm mit Einsatzleitung und den Abschnitten samt Einheiten](../bilder/einsatzabschnitte/organigramm.png)

2. Mit „Alle aufklappen“ und „Alle zuklappen“ die Tiefe wählen; ein Name führt zu seinem
   Datensatz.
3. „Drucken / als PDF“ im Kopf der Seite druckt das Organigramm, ganz aufgeklappt; auf schmalen
   Bildschirmen steht es unter „Weitere“. „In Lagebericht übernehmen“ legt einen
   Lagebericht „Führungsorganisation …“ mit dem heutigen Stand an und öffnet ihn.

## Hintergrund

### Wer was darf

Abschnitte anlegen, ändern und auflösen dürfen Einsatzverwaltung und Führungspersonal, solange der
Einsatz läuft. „In Lagebericht übernehmen“ erscheint nur für sie und nur, wenn das Modul
Lageberichte freigegeben ist. Den Kasten „Sachgebiete“ zeigt das Organigramm allen, die den
Einsatz lesen; ein Modul braucht es dafür nicht. „Auf Karte zeigen ›“ steht für alle, die den Abschnitt lesen; ohne Zugriff auf die Lagekarte
lautet er „Auf Karte zeigen (Keine Berechtigung)“ und ist gesperrt. Einzelheiten stehen in
[Rechte im Einsatz](rechte-im-einsatz.md).

### Kritische Abschnitte in der Zeile „Handlungsbedarf“

Ein kritischer Abschnitt steht in der Zeile „Handlungsbedarf“. Bei genau einem führt der Eintrag auf
diesen Abschnitt, bei mehreren auf die Gliederung mit nur den kritischen Abschnitten und ihren
Über-Abschnitten: darüber steht „Gefiltert“ mit „kritisch“, gewählt ist der erste kritische.
„Filter zurücksetzen“ und der Wechsel auf „Organigramm“ zeigen wieder alle.

### Was ins Einsatztagebuch geht

- Anlegen: „Abschnitt «…» angelegt“, mit Lagezustand, wenn einer gesetzt ist.
- Ein geänderter Lagezustand: „Lage Abschnitt «…»: alt → neu“.
- Eine Einheit in einem anderen Abschnitt: „Einheit «…»: Abschnitt «…» zugeordnet“, auch beim
  Ziehen in der Gliederung und beim „Rückgängig“.
- Auflösen: „Abschnitt «…» aufgelöst“. Ein Gerät, das an den Abschnitt gekoppelt war, verliert
  dabei seinen Zugriff; auch das steht im Einsatztagebuch.
- Eine hinzugefügte oder entfernte Sprechgruppe: „Abschnitt «…»: Sprechgruppe «…» (TMO)
  zugeordnet“ bzw. „… entfernt“, auch aus der Fernmeldeskizze.
- Andere Korrekturen und das Umhängen eines Abschnitts schreiben keinen Eintrag.

### Regeln der Gliederung

- Jede Angabe wird für sich gespeichert. Was ein anderer Arbeitsplatz inzwischen an einer anderen
  Angabe geändert hat, bleibt dabei stehen. Hat er **dieselbe** Angabe geändert, fragt die App
  nach (Ablauf „Eine Angabe ändern“): „Name“, „Kurzbezeichnung“, „Abschnittsleiter“,
  „Abschnittsauftrag“, „Rufname“, „Bemerkung“ und „Telefon und weitere Verbindungen“ (als ganze
  Liste); ebenso das Umhängen (unten). Die Sprechgruppen und der „Lagezustand“ fragen nicht: jede
  Wahl im Lagezustand ist eine neue Beurteilung.
- Die Lage eines Abschnitts trägt der Lagezustand, seinen Arbeitsstand zeigen die offenen
  Aufträge des Abschnitts im Überblick.
- Jede Wahl in „Lagezustand“ gilt sofort, auch mit den Pfeiltasten, und jeder Wechsel steht im
  Einsatztagebuch. Wer mit den Pfeiltasten über eine Stufe hinweg wandert, erzeugt deshalb auch
  für die Zwischenstufe einen Eintrag; ein Klick auf die Zielstufe erzeugt nur einen.
- Die „Kurzbezeichnung“ ist höchstens 20 Zeichen lang und je Einsatz eindeutig, ohne Rücksicht auf
  Groß- und Kleinschreibung; eine doppelte meldet „Schon vergeben (…)“.
- Beim Auflösen rücken Unterabschnitte eine Ebene hoch, zugeordnete Einheiten stehen danach
  „nicht zugeordnet“.
- Ein Abschnitt kann nie unter sich selbst oder einen seiner Unterabschnitte gehängt werden. Die
  Gliederung bietet solche Ziele gar nicht erst an, und der Server lehnt sie ebenso ab.
- Umgehängt wird nur die Stellung im Baum: Name, Leitung, Lage und Einheiten des Abschnitts
  bleiben, wie sie sind. Die Stärke der Über-Abschnitte rechnet sich neu.
- Die „Stärke“ eines Abschnitts zählt, wer in ihm steht: jede Einheit mit ihrem eigenen Personal,
  auch eine, die einer Einheit in einem anderen Abschnitt unterstellt ist (etwa die Gruppe eines
  Zugs an einer UHS). Eine Einheit ohne eigenen Abschnitt steht in dem ihrer Einheit. „Zugeordnete
  Einheiten“ nennt dieselben Einheiten mit ihrer „eigenen“ Stärke, ihre Summe ist die „Stärke“;
  „über …“ heißt, die Einheit trägt den Abschnitt ihrer Einheit. „Stärke einschließlich
  Unterabschnitte“ nimmt die der Unterabschnitte hinzu. Kräfte an einer UHS zählen dabei nicht eigens: sie gehören
  zu ihrer Einheit.

### Änderungen anderer Arbeitsplätze

Was ein anderer Arbeitsplatz anlegt oder umhängt, erscheint in der Gliederung von selbst. Liegt
der Mauszeiger über der Gliederung oder steht der Fokus darin, hält sie still: über dem Baum steht
„Live pausiert“, und neue oder umgehängte Abschnitte warten in einem Hinweis wie „1 umgehängt“,
bis „anzeigen“ sie übernimmt. Namen, Lage und Stärke der übrigen Abschnitte aktualisieren sich
weiter sofort; ein fremd umgehängter Abschnitt zeigt bis „anzeigen“ seinen alten Stand an seinem
alten Ort. Ein aufgelöster Abschnitt verschwindet gleich. Eigene Änderungen erscheinen immer
sofort.

Umhängen per Ziehen oder über „Verschieben unter …“ und das Zuordnen einer Einheit per Ziehen
gehen vom Stand zu Beginn der Handlung aus, beim Greifen bzw. beim Öffnen des Dialogs. Hat ein
anderer Arbeitsplatz denselben Abschnitt oder dieselbe Einheit inzwischen umgehängt, fragt die
App „Zwischenzeitlich geändert“ und nennt den neuen Ort. „Meine Änderung übernehmen“ hängt
trotzdem um; „Verwerfen und neu laden“ oder Escape lassen das Umhängen verfallen, die Gliederung
zeigt den neuen Stand, und kein Hinweis meldet ein Verschieben. „Rückgängig“ fragt ebenso, wenn
der Abschnitt oder die Einheit inzwischen woanders steht.

### Das Organigramm

Das Organigramm wird nicht gepflegt, es entsteht aus Abschnitten, Einheiten, der eigenen
Führungsstelle und den Führungsfunktionen der Mitglieder. Im Kasten der Einsatzleitung stehen Bezeichnung und
Rufname der eigenen Führungsstelle, sobald sie in den Einsatzdaten erfasst sind, und darunter der
Einsatzleiter mit „seit“, wie er in „Einsatzdaten“ festgelegt ist (siehe
[Einsatzdaten und Führungsstelle](einsatzdaten.md)). Ist keiner festgelegt, steht dort „Leitung
nicht erfasst“; die Rolle Einsatzverwaltung im „Zugriff“ macht niemanden zum Einsatzleiter. An der
Wurzel steht keine Stärke; die Gesamtstärke zeigt die Seite „Kräfte“. Abschnitte und Einheiten
zählen wie in der Gliederung: Eine Untereinheit, die selbst in einem anderen Abschnitt steht, hängt
dort mit „aus“ und dem Namen ihrer Einheit, und diese zählt sie nicht mehr mit.

Ein beurteilter Abschnitt trägt neben seinem Namen den Lagezustand („planmäßig“, „angespannt“,
„kritisch“) in derselben Form wie im Gliederungsbaum; ein nicht beurteilter trägt keinen. Jeder
Knoten zeigt nur seinen eigenen Zustand, die Unterabschnitte stehen mit ihrem darunter. Fehlt einem
Abschnitt der Abschnittsleiter oder einer Einheit der Führer, steht am Knoten leise „Leitung nicht
besetzt“. Gezählt stehen die Lücken einmal über dem Organigramm, etwa „2 Abschnitte ohne Leitung“
und „7 Einheiten ohne Führer“; sind alle besetzt, steht dort leise „Leitung überall besetzt“
(fehlen die Einheiten, „Alle Abschnitte mit Leitung“). Solange einem Abschnitt die Leitung fehlt,
steht bei den Knöpfen über dem Organigramm „Abschnittsleiter eintragen“, solange einer Einheit der
Führer fehlt, „Einheitsführer eintragen“. Dieser führt zur Einheit: Ihr Feld „Einheitsführer“
steht im Bild und ist hervorgehoben, ein Klick darauf trägt die Person ein (siehe
[Einheiten](einheiten.md)). Fehlt mehreren Einheiten der Führer, öffnet der Knopf ein Menü mit
ihren Namen. Ohne Recht ist er gesperrt und nennt den Grund, etwa „Einsatz abgeschlossen“ oder
„Modul Einheiten gesperrt“. Im Ausdruck fehlen beide Knöpfe. Die Zahl folgt jeder Änderung sofort, auch
während das Organigramm neue Knoten hinter einem Hinweis wie „1 neu“ zurückhält, bis „anzeigen“
gewählt wird. Der Ausdruck trägt Lagezustand und Sammelzeile wie der Bildschirm; „In Lagebericht
übernehmen“ schreibt den Lagezustand und, wenn eine Leitung fehlt, die Sammelzeile.

Daneben steht der Kasten „Sachgebiete“, sobald ein Mitglied ein Sachgebiet S1 bis S7 führt. Er nennt je
Sachgebiet die Namen der Mitglieder, die es tragen, mehrere alphabetisch; ein Sachgebiet ohne
Mitglied fehlt. Gepflegt wird die Funktion als Führungsstelle der Mitglieder im Reiter „Zugriff“
der Einstellungen (siehe [Rechte im Einsatz](rechte-im-einsatz.md)). „In Lagebericht übernehmen“ schreibt dazu die Zeile
„Führungsfunktionen“ mit EL und S1 bis S7 in den Bericht.

### Führungsfunktionen

Wo die App eine Führungsfunktion anbietet (etwa als Führungsstelle eines Mitglieds, als Empfänger
eines Auftrags oder im Feld „An“ des Einsatztagebuchs), kommt sie aus einem festen Katalog:
Einsatzleitung, S1 bis S7, Führungshilfspersonal und Fachberater. Die Bezeichnungen und ob es S7
gibt, legt die Organisation fest. Ein Freitext wie „S3“ wird nie als Funktion gedeutet. Gespeichert
wird die Funktion, nicht die Person; wer sie trägt, zeigt die App erst beim Lesen, aus den
Funktionen der Mitglieder. Tragen mehrere Mitglieder dieselbe Funktion, gelten alle, und ihre
Namen stehen alphabetisch, getrennt durch Komma. Wer einen Einsatz nur über ein gekoppeltes Gerät
liest, sieht keine Namen.

### Ohne Netz

Abschnitte und Einheiten bleiben ohne Netz lesbar (siehe [Arbeiten ohne Netz](ohne-netz.md)).
Anlegen, Ändern und Auflösen brauchen Netz.

## Grundlagen und Quellen

- FwDV 100: Führungsorganisation, dargestellt als Organigramm.
