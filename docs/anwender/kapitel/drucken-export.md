---
titel: Drucken und Export
gruppen: [alle, fuehrung]
reihenfolge: 170
quellen: [frontend/src/components/druck/DruckKnopf.tsx, frontend/src/components/druck/useDruckNebenwege.ts, frontend/src/components/druck/useDrucken.ts, frontend/src/components/druck/Druckkopf.tsx, frontend/src/druck/druck.css, frontend/src/druck/ListenDruckSeite.tsx, frontend/src/pages/EtbPage.tsx, frontend/src/pages/EtbDruckPage.tsx, frontend/src/etb/EtbDruckTabelle.tsx, frontend/src/etb/etbDruckTabelle.css, frontend/src/etb/druckAuswahl.ts, frontend/src/routing/deeplinks.ts, frontend/src/pages/PersonenDruckPage.tsx, frontend/src/pages/PersonenPage.tsx, frontend/src/pages/TierePage.tsx, frontend/src/pages/SchaedenPage.tsx, frontend/src/pages/BefehlDetailPage.tsx, frontend/src/pages/AuftragDruckPage.tsx, frontend/src/pages/PersonDruckPage.tsx, frontend/src/personen/zugriffArt.ts, frontend/src/auftraege/AuftragDetail.tsx, frontend/src/pages/KraefteuebersichtPage.tsx, frontend/src/pages/EinsatzabschnittePage.tsx, frontend/src/abloesung/schichtplan/ausgabe/useSchichtplanAusgabe.tsx, frontend/src/planung/PlanungPage.tsx, frontend/src/betreuung/registrierung/RegistrierungPaneel.tsx, frontend/src/pages/FunkplanPage.tsx, frontend/src/pages/KommunikationsplanPage.tsx, frontend/src/pages/einsatzabschnitte/Organigramm.tsx, frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/hilfe/HilfePage.tsx, frontend/src/components/useCsvExport.ts, frontend/src/stammdaten/OrganisationTab.tsx, frontend/src/admin/adminNav.tsx, frontend/src/pages/lagekarte/LageplanDruck.tsx, frontend/src/pages/gefahren/GefahrenPage.tsx, frontend/src/entwurf/DokumentAnlagen.tsx, frontend/src/entwurf/dokumentAnlagen.css, frontend/src/pages/lagekarte/lageplanDruck.css, frontend/src/fernmeldewesen/skizze/skizzeDruck.css, frontend/src/pages/EinsatzakteDruckPage.tsx, frontend/src/pages/PassListeDruckPage.tsx, frontend/src/personen/passListe.ts, frontend/src/components/druck/DruckVorschau.tsx, frontend/src/components/druck/SchreibweisePfeil.tsx, frontend/src/anzeige/SchreibweiseWahl.tsx, frontend/src/pages/lagekarte/LageplanAnlageDialog.tsx, frontend/src/personen/PassListeDialog.tsx, crates/lifeline-fachmodule/src/person/pass.rs]
---

## Überblick

Lifeline Hub druckt über den Browser. Es gibt zwei Druckknöpfe, und ihr Name sagt, was passiert:

- **„Drucken / als PDF“** öffnet sofort den Druckdialog des Browsers; dort lässt sich auf Papier
  drucken oder als PDF speichern.
- **„Druckansicht“** öffnet zuerst eine eigene Seite mit dem Blatt, auf der „Drucken / als PDF“
  dann den Druckdialog öffnet. Druckt sie ein anderes Dokument als die Seite, auf der der Knopf
  steht, steht das Dokument davor, etwa „Einsatzbericht – Druckansicht“.

Der Knopf steht immer **oben im Kopf**: Was die ganze Seite druckt, im Kopf der Seite, auf
schmalen Bildschirmen unter „Weitere“. Was nur einen Auftrag oder eine Betreuungsstelle druckt,
im Kopf dieses Auftrags bzw. des Bereichs „Registrierung“. Jedes gedruckte Blatt trägt oben den
**Druckkopf** mit Organisation, Dokumentart, Einsatz und Stand.

**Schreibweise der Zeiten:** Ein Ausdruck nimmt die Zeitdarstellung des Einsatzes, nie die Wahl
dieses Geräts. In einer Druckansicht bietet der Pfeil neben „Drucken / als PDF“ die Wahl
„Einsatz (…)“, „Taktisch“ oder „Datum und Uhrzeit“; die Seite zeigt sofort, was aufs Papier
kommt, und die Wahl bleibt in der Adresse. Am Knopf „Drucken / als PDF“ ohne eigene Seite bietet
der Pfeil daneben „Taktisch“ und „Datum und Uhrzeit“ für diesen einen Druck; der Knopf selbst
druckt wie bisher in der des Einsatzes. Auf schmalen Bildschirmen stehen unter „Weitere“
zusätzlich „Drucken / als PDF · Taktisch“ und „Drucken / als PDF · Datum und Uhrzeit“. Ebenso fragen „Lageplan als Anlage“ und der Pfeil an „Fernmeldeskizze
anfügen“ nach der Schreibweise, denn ihr Bild behält die Zeiten.

Gedruckt werden können unter anderem:

- das Einsatztagebuch, als eigene Druckansicht,
- die Listen der Betroffenen, Tiere und Schäden, ebenfalls als Druckansicht,
- einzelne Aufträge, als Druckansicht,
- der Schichtplan als Aushang je Posten oder Schichtzettel je Person ([Ablösung](abloesung.md)),
- das Blatt einer Person, als Druckansicht ([Betroffene und Sichtung](betroffene.md)),
- die Anmeldeliste für die Leitstelle, aus der Ansicht „Anmeldung“ der Betroffenen,
- Einsatzbefehle und Lageberichte,
- die Kräfte, Funkplan, Kommunikationsplan und das Organigramm der Einsatzabschnitte,
- der Ausschnitt der Lagekarte als Lageplan ([Lagekarte, Zeichnen und Messen](lagekarte.md)),
- die Bewertung eines Gefahrengebiets mit ihren Erläuterungen ([Gefahren](gefahren.md)),
- der Einsatzbericht („Einsatzbericht – Druckansicht“ in den Einsatzdaten),
- die Einsatzakte, das ganze Einsatzgeschehen in einem Druckstück („Einsatzakte – Druckansicht“
  in den Einsatzdaten, siehe [Einsatz abschließen und Einsatzbericht](einsatzabschluss.md)),
- die Registrierliste einer Betreuungsstelle ([Betreuung](betreuung.md)),
- die Hilfe.

Keinen eigenen Druck haben Einheiten und Fahrzeuge: Sie stehen samt Besatzung im Druck der
Seite „Kräfte“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)). Meldungen stehen im Einsatztagebuch und kommen mit
dessen Druck aufs Papier. Die Liste der Lageberichte druckt sich nicht; jeder Lagebericht druckt
sich auf seiner eigenen Seite.

Als Datei exportieren lassen sich die Listen der Betroffenen und der Tiere mit „CSV
exportieren“. Für die Personenauskunftsstelle (PASS) gibt es die Betroffenen zusätzlich als
PASS-Liste, als Datei und als Druckansicht. Alle Anhänge und Tabellen eines Einsatzes zusammen
liefert die Einsatzakte als ZIP.

## Abläufe

### Das Einsatztagebuch drucken

1. Im Modul „ETB“ bei Bedarf einen Filter setzen (siehe [Einsatztagebuch](einsatztagebuch.md)).
2. Im Kopf der Seite „Druckansicht“ wählen. Die „ETB – Druckansicht“ öffnet sich mit demselben
   Filter.

   ![ETB – Druckansicht mit Druckkopf (Organisation, Einsatz, Auswahl, Umfang, Stand, gedruckt von und am), der Laufzeile mit Einsatz und Stand und der Tabelle mit Nr., Zeit, Typ, Von/An, Inhalt und Erfasser; Systemeinträge stehen einzeilig](../bilder/drucken-export/etb-druckansicht.png)

3. Warten, bis die Tabelle steht. Bis alle Einträge geladen sind, ist „Drucken / als PDF“
   gesperrt.
4. „Drucken / als PDF“ wählen und im Druckdialog des Browsers drucken oder als PDF speichern.

Die Druckansicht ist ein fester Stand: Neue Einträge holt „Neu laden“. „Zurück zum ETB“ führt zur
Zeitachse zurück.

### Eine Liste drucken

1. In „Betroffene“, „Tiere“ oder „Schäden“ bei Bedarf die Liste filtern.
2. Im Kopf der Seite „Druckansicht“ wählen; auf schmalen Bildschirmen und in der Bediendichte „Komfortabel“ oder „Handschuh“ steht der Punkt unter „Weitere“. Die Druckansicht übernimmt bei den Betroffenen den Statusfilter und „Nur Lücken
   zeigen“, bei den Tieren die Sicht und die Spezies aus dem Spaltenfilter, bei den Schäden die
   Sicht; weitere Spaltenfilter und die Suche druckt sie nicht mit.

   ![Druckansicht der Betroffenenliste mit dem Hinweis „Zugriff wird protokolliert.“, Druckkopf und Tabelle](../bilder/drucken-export/listen-druckansicht.png)

3. „Drucken / als PDF“ wählen.

Die Druckansicht der Betroffenen zeigt „Zugriff wird protokolliert.“: Jeder Abruf steht im
Zugriffsprotokoll der Betroffenen.

### Einen Auftrag drucken

1. Unter „Aufträge/Befehle“ im Reiter „Einzelaufträge“ den Auftrag wählen und im Kopf des
   Auftrags „Druckansicht“ wählen.
2. Warten, bis das Blatt steht; bis dahin ist „Drucken / als PDF“ gesperrt.
3. „Drucken / als PDF“ wählen.

Wie beim Einsatztagebuch ist die Druckansicht ein fester Stand, den „Neu laden“ erneuert. Den
Aufbau des Blatts beschreibt [Aufträge und Befehle](auftraege-befehle.md).

### Eine Liste als CSV exportieren

1. In „Betroffene“ oder „Tiere“ im Kopf der Seite „CSV exportieren“ wählen; auf schmalen
   Bildschirmen und in der Bediendichte „Komfortabel“ oder „Handschuh“ unter „Weitere“.
2. Die Datei wird heruntergeladen.

Auch jeder CSV-Export der Betroffenen steht im Zugriffsprotokoll der Betroffenen. Ohne Verbindung scheitert der
Export sofort und meldet das an der Seite.

### Die PASS-Liste exportieren oder drucken

Für die Einsatzverwaltung:

1. In „Betroffene“ im Kopf der Seite „PASS-Liste“ wählen; auf schmalen Bildschirmen und in der
   Bediendichte „Komfortabel“ oder „Handschuh“ unter „Weitere“. Der Dialog nennt die
   Zweckbindung.
2. „Als CSV exportieren“ lädt die Datei herunter; „Druckansicht“ öffnet die Druckseite.
   „Abbrechen“ ruft nichts ab.
3. In der Druckansicht „Drucken / als PDF“ wählen.

### Ein Dokument oder einen Plan drucken

1. Den Einsatzbefehl, Lagebericht oder den Plan öffnen.
2. Im Kopf der Seite „Drucken / als PDF“ wählen; auf schmalen Bildschirmen und in der Bediendichte „Komfortabel“ oder „Handschuh“ steht der Punkt unter „Weitere“.
   Das gilt auch für die Seite „Kräfte“, Funkplan, Kommunikationsplan und Organigramm.
3. Im Druckdialog des Browsers drucken oder als PDF speichern.

Die Tafel der Seite „Kräfte“ druckt immer die ganze Gliederung; Funkplan und Organigramm klappen zum
Drucken alle Zweige auf.

### Den Lageplan drucken

1. In der „Lagekarte“ den Ausschnitt so einstellen, wie er auf dem Blatt stehen soll (siehe
   [Lagekarte, Zeichnen und Messen](lagekarte.md)).
2. Im Kopf der Seite „Drucken / als PDF“ wählen; auf schmalen Bildschirmen und in der
   Bediendichte „Komfortabel“ oder „Handschuh“ steht der Punkt unter „Weitere“. Gedruckt wird ein
   Blatt A4 quer mit dem Ausschnitt als Bild.

   ![Druckblatt „Lageplan“ mit Druckkopf (Organisation, Einsatz, Stand, Ansicht, Kartengrundlage, gedruckt von und am), dem Kartenausschnitt, Maßstabsleiste, „Maßstab ca. 1 : …“, Nordpfeil und der Legende mit Ebenen und Zonen](../bilder/drucken-export/lageplan-druckblatt.png)

3. Im Druckdialog des Browsers drucken oder als PDF speichern.

### Den Organisationskopf einrichten

Für System-Admins:

1. In der „Verwaltung“ unter „Stammdaten“ den Bereich „Organisation“ öffnen.
2. Unter „Name der Organisation“ den Namen eintragen und „Speichern“ wählen.
3. Mit „Logo hochladen“ (oder „Logo ersetzen“) ein Logo als PNG oder JPEG mit höchstens 1 MiB
   wählen. Das Logo wird sofort hochgeladen; „Logo entfernen“ nimmt es wieder heraus.

Name und Logo stehen ab dem nächsten Druck im Druckkopf ([Stammdaten](stammdaten.md)).

## Hintergrund

### Was der Druckkopf zeigt

Der Druckkopf trägt Name und Logo der Organisation, die Dokumentart (etwa „Einsatztagebuch“,
„Betroffenenliste“ oder „Auftrag“ mit der Kennung), den Einsatz mit Nummer und je nach Druckstück Auswahl, Umfang und Stand,
dazu „Gedruckt von“ und „Gedruckt am“. Die Fußzeile „Seite … von …“ druckt nur ein
Chromium-Browser (Chrome, Edge). In Firefox und Safari steht die Seitenzahl in der eigenen
Fußzeile des Browsers: im Druckdialog „Kopf- und Fußzeilen drucken“ einschalten. Der Browser
setzt dann auch Titel, Adresse und Datum mit auf das Blatt.

Gehört das Druckstück zu einer Übung, steht neben dem Einsatz ein umrandetes „ÜBUNG“, auch
schwarz-weiß lesbar. Chrome und Edge drucken „ÜBUNG“ zusätzlich oben auf jede Seite, auch auf
Blätter im Querformat. Firefox und Safari drucken dafür am linken Rand jeder Seite einen schmalen
Streifen mit „ÜBUNG“; der Lageplan trägt es dort nur im Druckkopf. Ein Anlageblatt
(Bild an Lagebericht oder Befehl) trägt „ÜBUNG“ in seinem Titel, in jedem Browser. Schichtplan,
Lageplan und eine geplante Übung tragen die Marke ebenso.

Gedruckt wird erst, wenn die Organisation geladen ist. Gelingt das nicht, steht am Knopf
„Organisation nicht geladen“ mit „Erneut laden“. Ein Logo, das nicht lädt, fällt im Druck weg.
Nur die Hilfe druckt ohne Organisation.

### Die ETB-Druckansicht

Die Tabelle zeigt die Einträge in der Reihenfolge ihrer Nummer mit Nr., Zeit, Typ, Von/An, Inhalt
und Erfasser. Berichtigungen und Nachträge sind wie in der Zeitachse gekennzeichnet.

Über den Spaltenköpfen steht eine Laufzeile mit Einsatz und Stand, etwa „Einsatztagebuch ·
Hochwasser Elbe (2026-042) · Stand 181400nov26 · bis Nr. 220“. Sie wiederholt sich mit dem
Tabellenkopf auf jeder Seite, damit ein einzelnes Blatt seinem Einsatz zugeordnet werden kann.
Chrome, Edge und Firefox drucken sie auf jeder Seite; Safari wiederholt den Tabellenkopf nicht und
zeigt sie nur auf der ersten Seite.

Systemeinträge stehen verdichtet: jeder behält seine Zeile mit Nummer und Zeit, Typ, Inhalt und
Erfasser stehen kleiner in einer Zeile dahinter („System · Dokument abgelegt · Erika Muster“). So
bleibt die Nummernfolge lückenlos, und ein Tagebuch mit vielen Systemeinträgen braucht weniger
Seiten.

Gedruckt wird, was die Zeitachse zeigt: Sind dort die Systemeinträge ausgeblendet, fehlen sie auch
im Druck, und der Druckkopf nennt „ohne Systemeinträge“; die Adresse der Druckansicht trägt das als
„system=aus“. Ohne diese Angabe blendet die Druckansicht nichts aus, anders als die Seite des
Einsatztagebuchs: Ein gespeicherter Link auf eine Druckansicht ohne Auswahl druckt das vollständige
Tagebuch samt Systemeinträgen, ihr Kopf nennt „vollständiges Tagebuch“. Ein Link auf das
Einsatztagebuch selbst zeigt ohne „system=an“ keine Systemeinträge
([Einsatztagebuch](einsatztagebuch.md)).

### Rechte

Drucken und Exportieren ist Lesen: Wer eine Liste sehen darf, darf sie auch drucken und
exportieren, ohne Schreibrecht. Das Zugriffsprotokoll der Betroffenen sieht nur die
Einsatzverwaltung, unter „Listenzugriffe“ und „Zugriffs-Audit“ ([Betroffene und Sichtung](betroffene.md)). Das Öffnen der
Druckansicht einer Person steht im „Zugriffs-Audit“ der Person als „Blatt gedruckt“; der Druck der
Liste heißt dort und unter „Listenzugriffe“ „Liste gedruckt“.

### Die PASS-Liste

Die PASS-Liste enthält alle nicht stornierten Betroffenen in der Reihenfolge Name, Vorname,
Kennung, Namenlose zuletzt. Ihre Spalten sind Kennung, Name, Vorname, Geburtsdatum, Alter
(geschätzt, nur ohne Geburtsdatum), Geschlecht, Anschrift, Art der Betroffenheit, Verbleib und
Erfasst am. Die Art der Betroffenheit leitet sich ab, die erste zutreffende Regel gilt:
„verstorben“ (Status oder Verbleib „verstorben“ oder Sichtung „tot“), „vermisst“,
„verletzt/erkrankt“ (Sichtung SK I bis SK IV oder eine nicht aufgehobene Maßnahme oder
Verletzung), „untergebracht“ (Verbleib Notunterkunft), sonst „unverletzt“.

Abrufen darf die PASS-Liste nur die Einsatzverwaltung, auch an der Schnittstelle; ein gekoppeltes
Gerät nie. Jeder Abruf steht unter „Listenzugriffe“ als „PASS-Liste exportiert“ oder „PASS-Liste
gedruckt“, getrennt vom gewöhnlichen Export. Die Datei ist UTF-8 mit Semikolon und öffnet sich in
Excel per Doppelklick mit Umlauten. Das Format folgt den Feldern des PASS-Erlasses NRW; ein
Import in GSL.net ist damit nicht zugesagt.
