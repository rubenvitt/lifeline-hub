---
titel: Lagekarte, Zeichnen und Messen
gruppen: [alle, fuehrung]
reihenfolge: 410
quellen: [frontend/src/einsatz/arbeitsmodus.ts, frontend/src/einsatz/EinsatzLayout.tsx, frontend/src/pages/LagekartePage.tsx, frontend/src/pages/lagekarte/Sidebar.tsx, frontend/src/pages/lagekarte/MarkerSuche.tsx, frontend/src/pages/lagekarte/objektsuche.ts, frontend/src/pages/lagekarte/Ebenenbaum.tsx, frontend/src/pages/lagekarte/ModusBand.tsx, frontend/src/pages/lagekarte/BildHintergruende.tsx, frontend/src/pages/lagekarte/leistenWahl.ts, frontend/src/pages/lagekarte/kamera.ts, frontend/src/pages/lagekarte/KartenUeberlagerung.tsx, frontend/src/pages/lagekarte/leistenDaten.ts, frontend/src/pages/lagekarte/MessSteuerung.tsx, frontend/src/pages/lagekarte/ZeichnenSteuerung.tsx, frontend/src/pages/lagekarte/zeichnenEsc.ts, frontend/src/pages/lagekarte/Werkzeugmenue.tsx, frontend/src/pages/lagekarte/Schnellwahl.tsx, frontend/src/pages/lagekarte/SchnellwahlAnker.tsx, frontend/src/zeichen/wortkatalog.ts, frontend/src/pages/lagekarte/stempelZeiger.ts, frontend/src/pages/lagekarte/werkzeugZeilen.ts, frontend/src/pages/lagekarte/EigenesZeichenDialog.tsx, frontend/src/pages/lagekarte/baukasten.ts, frontend/src/pages/lagekarte/PlatzierSteuerung.tsx, frontend/src/pages/lagekarte/useKartenInteraktion.ts, frontend/src/pages/lagekarte/verortungsauftrag.ts, frontend/src/pages/lagekarte/klickziel.ts, frontend/src/pages/lagekarte/kontextmenue.ts, frontend/src/pages/lagekarte/zeichenWahl.ts, frontend/src/pages/lagekarte/FreiesZeichenInspector.tsx, frontend/src/pages/lagekarte/angeheftet.ts, frontend/src/zeichen/freiesZeichen.ts, frontend/src/pages/lagekarte/taktischesZeichen.ts, frontend/src/pages/lagekarte/marker.ts, frontend/src/pages/lagekarte/brEbene.ts, frontend/src/pages/lagekarte/tierEbene.ts, frontend/src/pages/lagekarte/tierMarker.ts, frontend/src/pages/lagekarte/sammelstelleMarker.ts, frontend/src/pages/lagekarte/geplantRing.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, frontend/src/pages/lagekarte/basemapStil.ts, frontend/src/pages/lagekarte/useLageplan.ts, frontend/src/pages/lagekarte/kartenGrafik.ts, frontend/src/pages/lagekarte/Kartenflaeche.tsx, frontend/src/pages/lagekarte/lageplan.ts, frontend/src/pages/lagekarte/lageplanBild.ts, frontend/src/pages/lagekarte/LageplanDruck.tsx, frontend/src/pages/lagekarte/LageplanAnlageDialog.tsx, frontend/src/pages/lagekarte/abschnittFokus.ts, frontend/src/pages/lagekarte/useAbschnittFokus.ts, frontend/src/pages/lagekarte/FokusBand.tsx, frontend/src/pages/lagekarte/EinsatzortBand.tsx, frontend/src/pages/lagekarte/clusterDonut.ts, frontend/src/pages/lagekarte/Inspector.tsx, frontend/src/pages/lagekarte/markerIcons.ts, frontend/src/pages/lagekarte/zonenStil.ts, frontend/src/pages/lagekarte/kartenLayer.ts, frontend/src/zeichen/fachobjektZeichen.ts, frontend/src/zeichen/zeichenTheme.ts, frontend/src/routing/deeplinks.ts, src/routes/karte.rs, src/routes/lage_zone.rs, crates/lifeline-fuehrung/src/vorlagendokument/anlage.rs, frontend/src/pages/lagekarte/KreisSteuerung.tsx, frontend/src/pages/lagekarte/kreisVorschau.ts, frontend/src/pages/lagekarte/ZonenInspector.tsx, frontend/src/pages/lagekarte/messung.ts, frontend/src/pages/lagekarte/BearbeitenSteuerung.tsx, frontend/src/pages/lagekarte/zonenBearbeitung.ts, frontend/src/pages/lagekarte/zonenBearbeitungKarte.ts, frontend/src/pages/lagekarte/messZeichnung.ts, frontend/src/pages/lagekarte/lageStand.ts, frontend/src/components/useFeldKonflikt.tsx, frontend/src/pages/lagekarte/CopernicusZusatz.tsx, crates/lifeline-fachmodule/src/karte/copernicus.rs, frontend/src/pages/lagekarte/CopernicusBilderZusatz.tsx, frontend/src/pages/lagekarte/copernicusBildLayer.ts, crates/lifeline-fachmodule/src/karte/copernicus_bilder.rs, frontend/src/pages/lagekarte/useGeoExport.ts, frontend/src/pages/lagekarte/geoExport.ts, frontend/src/pages/lagekarte/geojsonWriter.ts, frontend/src/pages/lagekarte/kmlWriter.ts, frontend/src/pages/lagekarte/gpxWriter.ts, frontend/src/pages/lagekarte/kmzPacker.ts, frontend/src/pages/lagekarte/zeichenPng.ts, frontend/src/pages/lagekarte/FremdebeneDialog.tsx, frontend/src/pages/lagekarte/FremdebenenZeilen.tsx, frontend/src/pages/lagekarte/FremdebeneDetail.tsx, frontend/src/pages/lagekarte/FremdebeneUebernehmenDialog.tsx, frontend/src/pages/lagekarte/useFremdebeneUebernahme.ts, frontend/src/pages/lagekarte/fremdebeneUebernahme.ts, src/routes/freies_zeichen.rs, frontend/src/zeichen/useOrgWortkatalog.ts, frontend/src/pages/lagekarte/useFremdebenen.ts, frontend/src/pages/lagekarte/fremdebenenLayer.ts, frontend/src/api/fremdebenen.ts, src/routes/karte_fremdebene.rs, crates/lifeline-fachmodule/src/karte_fremdebene/mod.rs, crates/lifeline-fachmodule/src/karte_fremdebene/abruf.rs, crates/lifeline-fachmodule/src/karte_fremdebene/einlesen/, frontend/src/pages/lagekarte/geortet.ts, frontend/src/pages/lagekarte/DrohnenQuelle.tsx, frontend/src/pages/lagekarte/DrohnenVideoFenster.tsx, frontend/src/pages/lagekarte/FachebenenInspector.tsx, frontend/src/pages/lagekarte/fachebenenLayer.ts, frontend/src/pages/lagekarte/fachebenen.ts, frontend/src/api/drohne.ts, src/routes/drohne.rs, crates/lifeline-fachmodule/src/drohne/, frontend/src/pages/lagekarte/SnapshotLeiste.tsx, frontend/src/pages/lagekarte/HistorienBanner.tsx, frontend/src/pages/lagekarte/useLageSnapshots.ts, src/routes/lage_snapshot.rs, crates/lifeline-fachmodule/src/lage_snapshot/repo.rs, frontend/src/pages/lagekarte/AnsichtSwitcher.tsx, frontend/src/pages/lagekarte/useKartenAnsicht.ts, frontend/src/pages/lagekarte/AnsichtZuordnung.tsx, src/routes/karten_ansicht.rs, frontend/src/pages/lagekarte/personenEbene.ts]
---

## Überblick

Die Lagekarte zeigt, wo was ist: Einsatzort, Einheiten, Zonen, Gefahrengebiete, Stellen,
Bereitstellungsräume, Lagemeldungen und taktische Zeichen. Rechts steht die Leiste mit den
Ansichten „Ebenen“ und „Objekte“: „Ebenen“ ordnet alles, was die Karte zeigen kann, in Gruppen;
„Objekte“ führt alle Objekte des Einsatzes in einer durchsuchbaren Liste, verortet oder nicht.
Gezeichnet wird über den Knopf „Zeichnen“ rechts an der Karte. Solange ein Objekt gewählt ist, kommt die Ansicht „Auswahl“ dazu. Auf der Karte wird
gelesen, verortet, gezeichnet und gemessen. Lesen und Messen kann jede Person im Einsatz, Verorten und Zeichnen nur,
wer im Einsatz schreiben darf. Welche Ebenen an sind und wie die Karte aussieht, legt die
Kartenansicht für alle fest; „Stand sichern“ hält den Stand der Lage fest, und die Zeitachse zeigt
frühere Stände wieder. Ohne Einsatz gibt es eine reine Ansichtskarte, die
[Karte ohne Einsatz](karte-ohne-einsatz.md).

## Abläufe

### Die Karte lesen und ein Objekt verorten

1. Im Bereich „Lage“ „Lagekarte“ öffnen. Oben links die Kartengrundlage wählen: eine Online-Karte
   (Name nach Einrichtung), „Offline“ oder „Ohne Karte“.
2. In der Leiste unter „Ebenen“ eine Gruppe aufklappen, etwa „Kräfte“, und eine Ebene antippen,
   um sie aus- oder einzublenden; die Zahl rechts nennt ihre Objekte. Das Kästchen am Kopf einer
   Gruppe blendet alle ihre Ebenen auf einmal ein oder aus. „Ebene suchen“ findet eine Ebene über
   ihren Namen oder den Namen ihrer Gruppe.

   ![Lagekarte mit Zonen, Einheiten und Einsatzort, rechts die Leiste mit dem Ebenenbaum](../bilder/lagekarte/lagekarte.png)

3. In der Leiste „Objekte“ wählen und unter „Kartenobjekte suchen“ den Namen eintippen, etwa
   „Turnhalle“; „Nicht verortet“ zeigt nur die Objekte ohne Ort. In der Zeile des Objekts
   „Platzieren“ wählen. Die Zeile sagt dann „wird platziert“; oben in der Leiste stehen das Objekt,
   ein Feld für die Koordinate und „Abbrechen“, am Handy steht „Abbrechen“ im Band unten auf der
   Karte.
4. Auf die Stelle der Karte tippen, an die das Objekt gehört. Die App meldet „Objekt verortet“.

### Den Einsatzort setzen, wenn er fehlt

1. Hat der Einsatz noch keinen Einsatzort, steht unten links auf der Karte „Einsatzort fehlt“.
   Ist nur eine Adresse ohne Punkt eingetragen, steht dort „Einsatzort nicht verortet“ mit der
   Adresse.
2. Wer den Ort auf der Karte sieht, wählt „Auf der Karte setzen“ und tippt auf die Stelle. Wer nur
   die Adresse kennt, wählt „Adresse eintragen“: Die Einsatzdaten öffnen sich beim Paneel
   „Einsatzort“, dort die Adresse suchen und übernehmen.
3. Sobald der Einsatzort einen Punkt hat, verschwindet der Hinweis. Solange gezeichnet, gemessen
   oder platziert wird, tritt er zurück. Ohne Schreibrecht steht er ohne Knöpfe da, in einem
   gesicherten Lagestand gar nicht.

### Ein Objekt wählen

1. Auf der Karte einen Marker antippen oder in der Leiste unter „Objekte“ eine Zeile wählen. Die
   Leiste zeigt die Ansicht „Auswahl“ mit Angaben und Aktionen des Objekts. Ein Tipp auf den Marker
   lässt die Karte stehen; würde die aufgehende Leiste ihn verdecken, rückt die Karte ihn gerade so
   weit ins Bild, ohne zu zoomen. Eine Zeile der Liste fliegt die Karte zum Objekt und zoomt dabei
   nur heran, nie heraus.

   ![Objektliste mit Suchfeld, „Nicht verortet 43“, dem Einsatzort und der aufgeklappten Gruppe „Einheiten 4/11“](../bilder/lagekarte/objektliste.png)

2. Mit „Ebenen“ oder „Objekte“ bleibt das Objekt gewählt, „Auswahl“ holt es zurück.
3. „Zurück zu Objekte“ (oder „Zurück zu Ebenen“) wählen oder Esc drücken: Die Auswahl ist
   aufgehoben, die Leiste steht wieder dort, wo sie vorher stand.

### Ein Objekt von seiner Seite aus verorten

1. Auf der Seite einer Person „Auf Lagekarte verorten“ wählen, auf der Seite eines Schadens,
   Bereitstellungsraums oder Tiers „Auf Karte verorten“, für eine Betreuungsstelle „Auf Karte
   verorten“ in ihrem Menü. Die Lagekarte öffnet sich zum Platzieren dieses Objekts.
2. Auf die Stelle der Karte tippen, an die das Objekt gehört. Die Karte fliegt den neuen Marker
   an und zeigt ihn unter „Auswahl“. Oben in der Leiste, am Handy im Band unten auf der Karte,
   steht die Kennung mit „verortet“, etwa „R-005 verortet“.
3. „Zurück zu R-005“ wählen: Die Seite des Objekts öffnet sich wieder und zeigt die neue
   Koordinate. Wer weiter auf der Karte arbeitet, wählt „Auf der Karte bleiben“.

### Einen Abschnitt fokussieren

1. Auf der Karte die Fläche oder das Zeichen eines Einsatzabschnitts antippen. Er erscheint unter
   „Auswahl“. Ein Abschnitt ohne Fläche wird in der Leiste unter „Objekte“ gewählt.
2. „Abschnitt fokussieren“ wählen. Die Karte zeigt die Fläche des Abschnitts, Kräfte anderer
   Abschnitte erscheinen blass. Unten auf der Karte steht ein Band mit „Fokus“ und dem Namen des
   Abschnitts.
3. „Fokus aufheben“ wählen oder Esc drücken. Ist noch ein Objekt gewählt, hebt das erste Esc die
   Auswahl auf, das zweite den Fokus. Die Karte kehrt zum Ausschnitt vor dem
   Fokus zurück.

### Eine Strecke, Fläche oder einen Radius messen

1. Rechts an der Karte „Messen“ wählen.
2. Im Band unten „Strecke“, „Fläche“ oder „Radius“ wählen.
3. Die Punkte nacheinander auf die Karte tippen; der Wert wächst mit. Beim Radius ist der erste
   Punkt die Mitte und der zweite der Rand; der Kreis steht gestrichelt auf der Karte, und das
   Band zeigt „r = …“ und daneben die Fläche des Kreises. Mit „Beenden“ verschwindet der Kreis.
4. „Abschließen“ wählen. Der Wert bleibt stehen, „Neu messen“ beginnt eine neue Messung.

   ![Gemessene Strecke über drei Punkte mit dem Wert 1,2 km im Band „Strecke“](../bilder/lagekarte/messen.png)

5. „Beenden“ wählen oder Esc drücken.

### Ein taktisches Zeichen setzen

1. Rechts an der Karte „Zeichen“ wählen oder die Taste Z drücken. Die Schnellwahl öffnet sich.
   Unter „Zuletzt“ stehen die zuletzt gesetzten Zeichen, unter „Angeheftet“ die angehefteten
   (Ziffern 5 bis 8); ein Tipp darauf oder ihre Ziffer wählt eines.
2. Sonst ins Suchfeld ein Wort tippen, etwa „rtw“, „Rettungswagen“ oder „Brand“. Die Treffer
   zeigen das Kürzel und den Namen. Eigene Begriffe der Organisation, etwa „GW-San“, tragen die
   Marke „ORG“; wie man sie pflegt, steht im Kapitel [Stammdaten](stammdaten.md). Hinter den
   gängigen Zeichen findet die Suche weitere benannte Zeichen der DV 102 und typische
   Einsatzmittel, etwa „LNA“ oder „Löschgruppe“; ein Teil eines Wortes zählt dort erst ab drei
   Buchstaben. Mit den Pfeiltasten einen Treffer wählen und Enter drücken, oder auf den Treffer
   tippen.

   ![Schnellwahl mit dem Suchbegriff „rtw“, darunter der Treffer „RTW Rettungswagen“](../bilder/lagekarte/taktisches-zeichen.png)

3. Auf die Stelle der Karte tippen. Das Zeichen hängt dabei halbdurchsichtig am Zeiger. Die App
   meldet etwa „Rettungswagen (RTW) gesetzt“; „Rückgängig“ daneben nimmt genau dieses Zeichen
   wieder weg. Die Karte beschriftet das Zeichen mit seinem Kürzel; die Kürzel stehen im Kapitel
   [Zeiten und Kürzel](zeiten-und-kuerzel.md). Fahrzeuge wie RTW und KTW tragen ihr Kürzel wie
   in der DV 102 auch im Zeichen oben links.
4. Jeder weitere Tipp setzt dasselbe Zeichen noch einmal. Oben in der Leiste, am Handy im Band
   unten auf der Karte, steht „Stempel“ mit dem Namen des Zeichens und der Zahl der gesetzten.
   „Fertig“ oder Esc beendet das Setzen.

Schneller geht es von der Stelle aus. Ein langer Druck auf eine freie Stelle der Karte, am Fükw
ein Rechtsklick, öffnet die Schnellwahl dort, mit dem Kopf „Hier setzen“ und der Koordinate der
Stelle; ein Ring markiert die Stelle. Am Handy steht die Schnellwahl am oberen oder unteren Rand
der Karte, gegenüber der Stelle. Ein Tipp auf ein Zeichen unter „Zuletzt“ oder auf einen Treffer
setzt es sofort an diese Stelle, ohne Stempel, und die App meldet wie oben „… gesetzt“ mit
„Rückgängig“. Über „Eigenes Zeichen zusammensetzen …“ heißt der letzte Schritt dort „Setzen“
statt „Stempeln“, und das Zeichen kommt ebenfalls an diese Stelle. Bewegt sich die Karte, schließt sich die Schnellwahl.

Ein Zeichen, das die Schnellwahl nicht kennt, setzt der nächste Ablauf zusammen.

### Ein eigenes Zeichen zusammensetzen

1. Am Fuß der Schnellwahl „Eigenes Zeichen zusammensetzen …“ wählen. War ein Wort getippt,
   beginnt das Zeichen beim hervorgehobenen Treffer, sonst leer. Links steht die Vorschau mit dem
   Namen des Zeichens, rechts die Schritte.
2. „Was ist es?“: Einheit, Fahrzeug, Stelle, Person, Führung, Gefahr, Ereignis, Maßnahme, Gebäude
   oder „nur Symbol“. Beim Fahrzeug folgt die Art: Kfz, Boot, Hubschrauber, Anhänger oder Krad.
3. „Aufgabe“: die häufigen als Knöpfe, etwa Sanität, Betreuung oder Wasserrettung; alle übrigen
   findet das Suchfeld darüber. Bei „Führung“ heißt der Schritt „Funktion“ (etwa Einsatzleitung,
   Abschnitt, Einsatzleiter, LNA), bei „nur Symbol“ „Symbol“ mit Suchfeld und Bildern.
4. „Organisation“, etwa Feuerwehr, HiOrg oder THW; „keine“ lässt sie weg.
5. „Stärke“ von Trupp bis Zug und Verband I bis III, nur bei Einheit und Person.

   ![Eigenes Zeichen: links die Vorschau eines Wasserrettungstrupps, rechts die Schritte mit den gewählten Knöpfen](../bilder/lagekarte/eigenes-zeichen.png)

6. „Stempeln“ (oder Enter) startet den Stempel wie beim Setzen aus der Schnellwahl; ohne Wahl
   bei „Was ist es?“ ist der Knopf gesperrt.

Ein zweiter Tipp auf den gewählten Knopf hebt ihn wieder auf. Ein Wasserrettungstrupp einer
Hilfsorganisation entsteht so mit Einheit, Wasserrettung, HiOrg und Trupp. Unter „Mehr“ stehen
Zustand, Farbe, ein freies Symbol im Zeichen und die Grundform für die seltenen Formen wie
Wechsellader oder Abrollbehälter.

Ein gesetztes Zeichen antippen: Im Inspector stehen „Bezeichnung“ und „Zeichen tauschen …“. Die
Bezeichnung gilt, sobald das Feld verlassen oder Enter gedrückt ist. „Zeichen tauschen …“ öffnet
dieselben Schritte mit dem Zeichen als Anfang; „Übernehmen“ ersetzt das Zeichen, Bezeichnung und
Ort bleiben.

### Ein gesetztes Zeichen beschreiben

Der Stempel setzt Zeichen ohne Bezeichnung. Beschrieben werden sie danach:

1. Das Zeichen auf der Karte antippen. Rechts unter „Auswahl“ steht es groß, darunter
   „Bezeichnung“ und „Organisation“.
2. Unter „Bezeichnung“ den Namen tippen, etwa „RTW 83-1“. Gespeichert wird beim Verlassen des
   Feldes oder mit Enter.
3. Unter „Organisation“ antippen, wer das Zeichen stellt: „Feuerwehr“, „THW“, „Polizei“,
   „Hilfsorganisation“ oder „keine“. Die übrigen Organisationen stehen unter „Weitere …“. Die Wahl
   gilt sofort.

   ![Auswahl eines Rettungswagens mit Bezeichnung „RTW 83-1“, Organisation „Hilfsorganisation“ und den Knöpfen „Zeichen tauschen …“ und „Lösen“](../bilder/lagekarte/zeichen-auswahl.png)

„Zeichen tauschen …“ klappt die Schnellwahl in der Auswahl auf: Ein Treffer ersetzt das Zeichen,
Bezeichnung und Ansicht bleiben. Fachaufgabe, Einheit oder Farbe ändert „Eigenes Zeichen
zusammensetzen …“ darin; der Dialog beginnt beim gewählten Zeichen, „Übernehmen“ speichert es.

„Anheften“ legt das Zeichen in der Schnellwahl unter „Angeheftet“ ab, bis zu vier, nur auf diesem
Gerät. „Lösen“ nimmt es wieder heraus. Wer ein fünftes anheftet, löst das älteste; „Rückgängig“ in
der Meldung holt es zurück.

Ein Admin legt ein eigenes Zeichen mit „Als Begriff speichern …“ als
[Zeichenbegriff](stammdaten.md) der Organisation an. Der Dialog „Begriff anlegen“ trägt das
Zeichen schon, die Bezeichnung als Kürzel; nach „Anlegen“ findet die Schnellwahl es mit „ORG“. Für
ein Zeichen, das schon ein Begriff ist, fehlt der Knopf, die Auswahl nennt dann sein Kürzel.

### Eine Zone zeichnen

1. Rechts an der Karte „Zeichnen“ wählen und unter „Flächen und Linien“ die Art, etwa
   „Gefahrengebiet“. Eine freie Skizze entsteht mit „Freie Skizze“ als Fläche oder mit „Linie“
   daneben als Linie. Esc oder ein Tipp neben das Menü schließt es, ohne zu zeichnen.
2. Die Eckpunkte nacheinander auf die Karte tippen. Das Band unten zählt die Punkte;
   „Letzten Punkt zurück“ nimmt den letzten wieder weg.

   ![Ein Gefahrengebiet mit vier Punkten im Entstehen, unten das Band mit „Weitere zeichnen“, „Abschließen“ und „Abbrechen“](../bilder/lagekarte/zone-zeichnen.png)

3. Soll nur diese eine Zone entstehen, den Schalter „Weitere zeichnen“ ausschalten.
4. „Abschließen“ und danach „Speichern“ wählen. Die App meldet „Zone angelegt“.

### Einen Absperr- oder Gefahrenbereich als Kreis zeichnen

1. Unter „Zeichnen“ neben der Art, etwa „Absperrbereich“, „Kreis“ wählen. Mit
   Schreibrecht geht es auch über einen Rechtsklick oder langen Druck auf die Karte und „Kreis
   hier …“; die Stelle ist dann schon die Mitte.
2. Im Band unten unter „Art“ bei Bedarf eine andere Art wählen.
3. Auf die Mitte des Kreises tippen; ein weiterer Tipp versetzt sie. „Einsatzort“ oder
   „Suchnadel“ übernimmt deren Lage als Mitte.
4. Den Radius in Metern eintragen oder „50 m“, „100 m“, „300 m“, „500 m“ oder „1000 m“ wählen.
   Der Kreis steht gestrichelt auf der Karte; der Griff an seinem Rand stellt den Radius auch durch
   Ziehen ein, das Band zeigt dann den gezogenen Wert.

   ![Ein Absperrbereich als gestrichelter Kreis mit 300 m um die getippte Mitte, rechts am Rand der Griff, unten das Band „Kreis“ mit Mitte, Radius und „Übernehmen“](../bilder/lagekarte/kreis-zeichnen.png)

5. „Übernehmen“ wählen. Die App meldet „Zone angelegt“. Solange „Weitere zeichnen“ an ist, beginnt
   danach der nächste Kreis mit demselben Radius; „Fertig“ beendet das Zeichnen.

### Eine Zone punktweise ändern

1. Die Zone auf der Karte wählen und in der Auswahl „Punkte bearbeiten“ wählen.
2. An jedem Eckpunkt steht ein eckiger Griff: Ziehen verschiebt den Punkt, ein Tipp wählt ihn.
   Ein runder Griff auf der Mitte einer Kante setzt dort einen neuen Punkt; gezogen landet er, wo
   er losgelassen wird.
3. „Punkt entfernen“ nimmt den gewählten Punkt weg, „Letzte Änderung zurück“ die letzte Änderung.
4. „Übernehmen“ wählen. Die App meldet „Zone gespeichert“, und die Zone steht wieder in der
   Auswahl. „Abbrechen“ lässt die Zone, wie sie war.

### Die Mitte eines Kreises verschieben

1. Den Kreis auf der Karte wählen und in der Auswahl „Mitte verschieben“ wählen.
2. Auf die neue Mitte tippen, den Griff in der Mitte ziehen oder „Einsatzort“ oder „Suchnadel“
   wählen. Der Radius bleibt; Zahl, Schnellwahl und der Griff am Rand ändern ihn wie beim Zeichnen.
3. „Übernehmen“ wählen. Die App meldet „Zone gespeichert“, und der Kreis steht wieder in der
   Auswahl.

### Eine Kartenansicht wechseln

1. In der Leiste die Ansicht „Ebenen“ öffnen. Ganz oben steht das Paneel „Kartenansicht“ mit der
   Auswahl „Ansicht“; der Stern kennzeichnet die Standardansicht.
2. Die Auswahl öffnen und eine Ansicht wählen. Die Karte übernimmt Kartengrundlage, Hell oder
   Dunkel und die eingeschalteten Ebenen und Fachebenen der Ansicht und zeigt die Zeichen, Zonen
   und Bild-Hintergründe, die zu ihr gehören.
3. Die Adresse der Seite trägt die Ansicht; ein geteilter Link öffnet die Karte in derselben
   Ansicht.

### Ebenen für alle in der Kartenansicht speichern

Für Einsatzverwaltung und Führungspersonal in einem laufenden Einsatz.

1. Ebenen, Fachebenen oder die Kartengrundlage so schalten, wie die Karte für alle aussehen soll.
   Solange das nicht gespeichert ist, gilt es nur an diesem Gerät.
2. Im Paneel „Kartenansicht“ steht dann „Ungespeicherte Änderungen“. „In dieser Ansicht speichern“
   wählen.

   ![Paneel „Kartenansicht“ mit der Ansicht „Verkehrslage“, darunter „Ungespeicherte Änderungen“ und „In dieser Ansicht speichern“](../bilder/lagekarte/kartenansicht.png)

3. Die App meldet „In der Ansicht gespeichert“. Jeder Arbeitsplatz, der diese Ansicht öffnet, sieht
   die Karte so.

### Eine Kartenansicht anlegen, umbenennen oder löschen

Für Einsatzverwaltung und Führungspersonal in einem laufenden Einsatz.

1. Im Paneel „Kartenansicht“ neben der Auswahl „Ansichts-Aktionen“ (⋮) wählen.
2. Für eine neue Ansicht „Neue Ansicht …“ wählen, einen Namen eintragen, etwa „Verkehrslage“, und
   „Speichern“ wählen. Die neue Ansicht übernimmt, wie die Karte gerade aussieht, und ist danach
   gewählt; die App meldet „Ansicht „Verkehrslage“ angelegt“.
3. Zum Umbenennen „Umbenennen …“ wählen, den Namen ändern und „Speichern“ wählen. „Als Standard“
   macht die gewählte Ansicht zur Standardansicht.
4. Zum Löschen „Löschen …“ wählen. Der Dialog fragt, was mit Zeichen, Zonen und Bildern dieser
   Ansicht geschieht: „Auf allen Ansichten sichtbar machen (empfohlen)“ oder „Mitlöschen“.
   „Löschen“ bestätigt; die App meldet „Ansicht gelöscht“ und wechselt zur Standardansicht. Die
   Standardansicht und die letzte Ansicht lassen sich nicht löschen.

### Den Stand der Lage sichern

Für Einsatzverwaltung und Führungspersonal in einem laufenden Einsatz, etwa vor einer
Lagebesprechung.

1. Unten links an der Karte „Stand sichern“ wählen. Gibt es schon gesicherte Stände, steht der
   Knopf in der Zeitachse; ist sie eingeklappt, öffnet „Zeitachse einblenden“ sie.
2. Bei Bedarf eine „Bezeichnung (optional)“ eintragen, etwa „Lage 08:00“.
3. „Sichern“ wählen. Die App meldet „Stand gesichert“, und der Stand steht in der Auswahl „Stand“
   der Zeitachse. Scheitert das Sichern, steht im Dialog „Stand nicht gesichert“ mit dem Grund.

### Einen gesicherten Lagestand ansehen oder abspielen

1. In der Zeitachse unten an der Karte die Auswahl „Stand“ öffnen. Oben steht „Live“, darunter die
   gesicherten Stände, der jüngste zuerst, mit Bezeichnung und Zeit; ein Stand ohne Bezeichnung
   heißt nach seiner Zeit.
2. Einen Stand wählen oder ihn mit dem Schieber „Zeitleiste“ ansteuern. Über der Karte steht
   „Historischer Stand — schreibgeschützt“ mit Bezeichnung und Zeit; die Karte zeigt die Lage so,
   wie sie beim Sichern war.

   ![Lagekarte in einem gesicherten Lagestand: oben „Historischer Stand — schreibgeschützt“ mit „Lagebesprechung 1“ und „Aktuell“, unten die Zeitachse mit „Abspielen“, Schieber und Auswahl „Stand“](../bilder/lagekarte/lagestand.png)

3. Um die Stände nacheinander zu zeigen, „Abspielen“ (▶) wählen. Die Karte zeigt jeden Stand
   zweieinhalb Sekunden lang, ab dem gewählten Stand, aus „Live“ und vom jüngsten aus ab dem
   ältesten, und hält beim jüngsten an; „Pause“ hält früher an. Das geht ab zwei Ständen.
4. „Aktuell“ im Band über der Karte oder „Live“ in der Auswahl führt zur laufenden Lage zurück.

### Den Lageplan drucken oder anhängen

1. Den Ausschnitt so einstellen, wie er auf dem Blatt stehen soll: Ebenen, Zoom und Drehung.
2. Zum Drucken im Kopf der Seite „Drucken / als PDF“ wählen; auf schmalen Bildschirmen steht der
   Punkt unter „Weitere“. Im Druckdialog des Browsers drucken oder als PDF speichern.
3. Zum Anhängen „Als Anlage an …“ wählen, im Dialog einen offenen Lagebericht oder Befehl oder
   „Neuer Lagevortrag“ wählen und „Anfügen“ wählen. Die App meldet „Lageplan an … angefügt“; ein
   neuer Lagevortrag öffnet sich.

   ![Dialog „Lageplan als Anlage“ mit den Entwürfen „Lagebericht · Lage 1400“ (gewählt) und „Befehl · Verlegung Behandlungsplatz“, darunter „Neuer Lagevortrag“, die Auswahl „Schreibweise“ und die Knöpfe „Abbrechen“ und „Anfügen“](../bilder/lagekarte/lageplan-anlage.png)

### Die Lagekarte exportieren

Lesen genügt: jede Person im Einsatz kann exportieren.

1. Die Ebenen so einstellen, dass die gewünschten Objekte auf der Karte stehen; was ausgeblendet
   ist, kommt nicht in die Datei.
2. Im Kopf der Seite unter „Weitere Aktionen zur Lagekarte“ (auf schmalen Bildschirmen „Weitere“)
   „Exportieren: Google Earth (KMZ)“, „Exportieren: GIS (GeoJSON)“ oder „Exportieren: Fireboard
   (GPX)“ wählen.
3. Der Browser speichert die Datei, etwa `lagekarte-einsatz-42-2026-11-24-1405.kmz`. Steht am
   Eintrag „(Nichts eingeblendet)“, ist er gesperrt, bis mindestens ein Objekt zu sehen ist;
   „(lädt)“ steht da, solange die Karte ihre Daten lädt, „(läuft)“, solange die Datei entsteht.
   Danach meldet die App „Lagekarte exportiert · ohne Personen, Tiere, Lagemeldungen,
   Führungsfunktionen, Fremdebenen und Freitexte“.
4. Scheitert das Erzeugen, steht über der Karte „Export nicht erstellt“ mit dem Grund.

### Eine Fremdebene hinzufügen

Für Einsatzverwaltung und Führungspersonal in einem laufenden Einsatz. Eine Fremdebene zeigt Daten
Dritter auf der Karte, etwa Suchgebiete eines Nachbarkreises als GeoJSON, KML oder KMZ.

1. Im Kopf der Seite unter „Weitere Aktionen zur Lagekarte“ (auf schmalen Bildschirmen „Weitere“)
   „Fremdebene hinzufügen …“ wählen.
2. Unter „Quelle“ „Datei“ oder „Adresse“ wählen. Bei „Datei“ die Datei auswählen (höchstens
   10 MB), bei „Adresse“ die Adresse eintragen; sie muss mit `https://` beginnen.
3. Bei Bedarf einen „Name“ eintragen. Bleibt das Feld leer, schlägt der Server einen vor: der
   Name aus der Datei, bei einer Adresse der Name des Servers.
4. „Anlegen“ wählen. Die App meldet „Fremdebene hinzugefügt“; die Ebene steht danach in der
   Leiste unter „Fremdebenen“ und ist auf der Karte zu sehen.
5. Scheitert das Hinzufügen, steht im Dialog „Nicht hinzugefügt“ mit dem Grund, etwa „Die Datei
   ist zu groß (höchstens 10 MB).“ oder „Die Adresse ist nicht erreichbar.“

### Eine Fremdebene ein- oder ausblenden, umbenennen, färben oder entfernen

1. In der Leiste die Ansicht „Ebenen“ öffnen. Die Gruppe „Fremdebenen“ erscheint, sobald es eine
   Ebene gibt.
2. Die Zeile einer Fremdebene wählen, um sie ein- oder auszublenden. Das gilt nur an diesem
   Arbeitsplatz.
3. Für Einsatzverwaltung und Führungspersonal: am Menü der Zeile „Umbenennen …“, „Farbe …“ oder
   „Entfernen …“ wählen. Die Farbe ist einer von sechs Tönen (Indigo, Petrol, Pflaume, Oliv,
   Violett, Ocker).
4. „Entfernen …“ steht rot unter einem Trenner und fragt nach. Nach „Entfernen“ verschwindet die
   Ebene mit ihren Daten für alle; zurück kommt sie nur, wenn jemand sie neu hinzufügt. Ohne
   Verbindung ist das Menü gesperrt, über den Zeilen steht dann „Ohne Verbindung nicht änderbar“.
5. Ein Objekt einer Fremdebene auf der Karte antippen zeigt seinen Namen und seine Beschreibung
   unter „Fremde Daten“, nur zum Lesen.

### Ein Objekt einer Fremdebene als eigene Zeichnung übernehmen

Für alle, die in der Lagekarte zeichnen dürfen. Aus einem fremden Objekt wird eine Zeichnung des
Einsatzes; sie bleibt, wenn die Fremdebene entfernt wird, und lässt sich wie jede andere ändern
oder löschen.

1. Das Objekt auf der Karte antippen. Die Karte unter „Fremde Daten“ öffnet sich.
2. „Übernehmen …“ wählen.
3. Bei einer Fläche die Art wählen: Gefahrengebiet (vorgewählt), Absperrbereich, Sperrgebiet oder
   freie Skizze. Bei einer Linie: Absperrgrenze (vorgewählt) oder freie Skizze. Bei einem Punkt
   öffnet sich „Eigenes Zeichen“; dort das taktische Zeichen zusammensetzen.
4. „Übernehmen“ bzw. „Setzen“ wählen. Die App meldet „Objekt übernommen“.

Name des Objekts wird die Bezeichnung, bei einer Zone stehen Herkunft und Beschreibung in der
Notiz. Das ETB vermerkt die Herkunft, etwa „Gefahrengebiet «Brandfläche» eingerichtet
(übernommen aus Fremdebene «Lage Kreis X», Datei)“. Ein Objekt aus mehreren Teilen wird zu einer
Zeichnung je Teil, beschriftet „(1/3)“, „(2/3)“ und so fort; mehr als 20 Teile und Objekte, die
Flächen, Linien und Punkte mischen, lassen sich nicht übernehmen. Bricht die Übernahme ab, nennt
die Meldung, wie viele Teile schon angelegt sind.

### Drohnenbild aus Suchlage zuschalten oder abschalten

Für die Einsatzverwaltung in einem laufenden Einsatz. Voraussetzung ist eine Anbindung „Suchlage
(Drohne)“ der Organisation (Kapitel [Anbindungen](anbindungen.md)).

1. In der Leiste unter „Ebenen“ die Gruppe „Fachebenen“ und darin „Drohne“ aufklappen. Unter der
   Ebene „Drohnenlage (Suchlage)“ steht je Drohnenquelle ihr Name und „Nicht zugeschaltet“.

   ![Gruppe „Drohne“ mit der Quelle „Drohnengruppe Suchlage“, „Nicht zugeschaltet“ und dem Knopf „Suchlage zuschalten“](../bilder/lagekarte/drohne-zuschalten.png)

2. „Suchlage zuschalten“ wählen. Die Zeile zeigt danach „Zugeschaltet · Mission …“ mit dem Namen
   des laufenden Einsatzes in Suchlage, und die Ebene „Drohnenlage (Suchlage)“ ist eingeblendet:
   Auf der Karte erscheinen Fluggerät mit Blickrichtung, Flugspur, Suchgebiete und Fotos der
   Drohne. An anderen Arbeitsplätzen steht die Quelle ebenfalls auf „Zugeschaltet“; dort blendet
   man die Ebene mit einem Tipp auf „Drohnenlage (Suchlage)“ selbst ein.
3. Zum Abschalten in derselben Zeile „Abschalten“ wählen. Die Zeile steht wieder auf „Nicht
   zugeschaltet“, und die Drohnenlage verschwindet von der Karte.

### Das Livebild der Drohne ansehen

1. In der Leiste unter „Drohne“ an der zugeschalteten Quelle „Livebild“ wählen. Der Knopf steht
   nur, solange Suchlage ein Video meldet.
2. Über der Karte öffnet sich das Fenster „Livebild“ mit dem Bild der Drohne, ohne Ton. Karte und
   Leiste bleiben bedienbar.

   ![Fenster „Livebild“ mit dem Wärmebild der Drohne über der Karte, daneben Flugspur und Suchgebiet](../bilder/lagekarte/drohne-livebild.png)

3. Das Kreuz oben rechts im Fenster schließt es.

### Ein Foto der Drohne ansehen

1. Bei eingeblendeter Ebene „Drohnenlage (Suchlage)“ auf der Karte einen Bildpunkt der Drohnenlage
   antippen.
2. Die Leiste zeigt unter „Auswahl“ die Vorschau des Fotos mit Linse, Aufnahmezeit und
   Blickrichtung.

   ![Auswahl eines Drohnenfotos mit Wärmebild-Vorschau, Linse, Aufnahmezeit und Blickrichtung](../bilder/lagekarte/drohne-foto.png)

### Im Arbeitsmodus bearbeiten

1. Im Seitenkopf „Arbeitsmodus“ wählen (ab Tablet quer). Oder in der Sprungpalette „Lagekarte im
   Arbeitsmodus“ öffnen; Strg+↵ öffnet die Lagekarte so im anderen Fenster, etwa auf einem zweiten Bildschirm.
2. Modulleiste, Modulmenü, Suchfeld, Hilfe, Benutzermenü und Ortspfad sind ausgeblendet. Einsatzname,
   Übungsmarke, Alarmzentrale, Verbindung und Uhr im Kopf, das Übungsband und die Alarmzone bleiben
   stehen. Die Sprungpalette öffnet weiter mit Strg+K.
3. „Arbeitsmodus verlassen“ rechts im Kopf wählen.

Der Arbeitsmodus gilt in diesem Tab und übersteht das Neuladen. Wer in ein anderes Modul wechselt,
verlässt ihn.

## Hintergrund

### Knöpfe an der Karte

Rechts oben an der Karte stehen die Knöpfe, jeder mit seinem Wort unter dem Symbol: „+“ und „−“
zoomen, „Norden“ richtet die Karte nach Norden aus, „Position“ zeigt den eigenen Standort,
„Messen“ misst Strecken und Flächen, „Zeichnen“ öffnet die Zeichenwerkzeuge und „Leiste“ blendet
die Leiste ein oder aus (ab Tablet quer; darunter steht dieser Knopf im Seitenkopf).

### Die Leiste: Ebenen, Objekte und Auswahl

Am Touch-Gerät ist die Leiste beim ersten Öffnen zu, auch am Tablet quer, damit die Karte die ganze
Breite hat. „Leiste“ blendet sie ein; das Gerät merkt sich die Wahl. Wer mit der Maus arbeitet,
findet sie ab Tablet-Breite offen vor. Wird ein Objekt gewählt, öffnet sie sich immer; wer darin auf
„Ebenen“ oder „Objekte“ wechselt, behält sie offen, bis die Seite neu lädt.

Die Ansicht „Ebenen“ ordnet die Ebenen in feste Gruppen: „Kräfte“ (Einheiten, Fahrzeuge, Personal,
Abschnitte, Bereitstellungsräume), „Lage“ (Einsatzort, Führungsstelle, Zonen, Schäden,
Lagemeldungen, taktische Zeichen), „Betroffene & Versorgung“ (Betroffene, Unfallhilfsstellen,
Betreuungsstellen, Sammelstellen, Tiere), „Fachebenen“ mit „Warnungen“, „Wasser“, „Umwelt“, „Verkehr &
Infrastruktur“, „Satellitenauswertung“ und „Drohne“ sowie „Hintergrund“ mit den Bild-Hintergründen und, am Handy, der Kartengrundlage. Der Kopf einer
Gruppe nennt, wie viele ihrer Ebenen an sind. Eine Ebene, die eine Rolle nicht sehen darf, steht
gesperrt mit ihrem Grund da und bleibt auch beim Kästchen der Gruppe aus. Konnte die App eine
Quelle nicht laden, steht „—“ statt einer Zahl.

Die Fachebenen legen Lagedaten von außen über die Karte, etwa amtliche Warnungen, Pegel oder die
Lage an den Autobahnen. Was jede zeigt und wie aktuell sie ist, beschreibt das Kapitel
[Fachebenen der Lagekarte](fachebenen.md); die Drohnenlage steht hier unter „Drohnenbild aus
Suchlage“.

Ganz oben in „Ebenen“ steht das Paneel „Kartenansicht“ (siehe „Kartenansichten“). Welche Ansicht
der Leiste vorn steht und welche Gruppen offen sind, merkt sich das Gerät. Zu Beginn sind
„Kräfte“ und „Lage“ offen.

Die Ansicht „Objekte“ führt den Einsatzort als erste Zeile, darunter die Objekte in Gruppen je
Art: Einheiten, Fahrzeuge, Führungskräfte, Abschnitte, Bereitstellungsräume, Unfallhilfsstellen,
Betreuungsstellen, Tiere, Schäden, dazu Führungsstelle, Lagemeldungen, taktische Zeichen und
Betroffene, soweit sie verortet sind. Der Kopf einer Gruppe nennt, wie viele ihrer Objekte
verortet sind und wie viele es gibt, etwa „Einheiten 3/5“; ohne Suchbegriff sind die Gruppen zu,
mit Suchbegriff stehen die Gruppen mit Treffern offen. „Nicht verortet“ zeigt nur die Objekte ohne
Ort und nennt ihre Zahl. Eine Zeile trägt, was mit dem Objekt auf der Karte geht: „Platzieren“
für ein Objekt ohne Ort, „Fläche zeichnen“ für einen Abschnitt ohne Fläche. Objekte eines Moduls,
das eine Rolle nicht sehen darf, fehlen in der Liste. Konnte die App eine Liste nicht laden, steht
das über der Liste und „—“ statt der Zahl.

Die Ansicht „Auswahl“ gibt es nur, solange ein Objekt gewählt ist; eine neue Auswahl holt sie nach
vorn. Esc schließt zuerst ein aufgefächertes Bündel von Markern, dann die Auswahl, dann den Fokus
auf einen Abschnitt. Während gezeichnet oder gemessen wird, gilt Esc dem Werkzeug.

### Kartenansichten

Eine Kartenansicht gehört zum Einsatz und gilt für alle, die ihn sehen. Sie hält fest, welche
Kartengrundlage und welcher Kartenstil gelten, ob die Karte hell, dunkel oder nach dem Gerät
erscheint und welche Ebenen und Fachebenen an sind. Ausschnitt und Zoom gehören nicht dazu. Jeder
Einsatz hat mindestens eine Ansicht, die Standardansicht; sie entsteht beim ersten Öffnen der
Karte aus den Einstellungen des Einsatzes. Eine Karte ohne gewählte Ansicht öffnet die
Standardansicht. Mehrere Ansichten helfen, wenn verschiedene Stellen verschiedene Ebenen
brauchen, etwa eine „Verkehrslage“ mit der Autobahn-Lage neben der Standardansicht.

Wer Ebenen schaltet, ändert die Karte zunächst nur am eigenen Gerät; nach dem Neuladen oder einem
Wechsel der Ansicht gilt wieder, was in der Ansicht gespeichert ist. Erst „In dieser Ansicht
speichern“ schreibt den Zustand für alle in die Ansicht. Ohne Schreibrecht fehlen dieser Knopf und
„Ansichts-Aktionen“; wechseln kann jede Person.

Was in einer Ansicht gezeichnet oder platziert wird, gehört zu ihr: Zonen, taktische Zeichen und
Bild-Hintergründe erscheinen nur dort. Gibt es mehr als eine Ansicht, steht bei einem solchen
Objekt unter „Auswahl“ das Feld „Sichtbar auf“: „Allen Ansichten“ zeigt es überall, eine Ansicht
nur dort. Einheiten, Fahrzeuge, Stellen und die übrigen Objekte der Module stehen in jeder Ansicht.
Der [Lagemonitor](lagemonitor.md) und [externe Lagemonitore](externe-lagemonitore.md) zeigen nur
Zeichen, die auf allen Ansichten stehen.

Ansichten anlegen, umbenennen, speichern und löschen braucht eine Verbindung. Die Liste der
Ansichten hält die App für die Arbeit ohne Netz vor; Wechseln geht also auch ohne Netz.

### Gesicherte Lagestände

„Stand sichern“ hält das ganze Lagebild der Karte zu diesem Zeitpunkt fest: Einsatzort, Kräfte,
Abschnitte, Zonen, Gefahrengebiete, Schäden, Stellen, Bereitstellungsräume, Tiere, Lagemeldungen,
taktische Zeichen, Bild-Hintergründe, Kartenansichten und Fremdebenen. Ein gesicherter Lagestand
ändert sich danach nicht mehr, auch wenn sich die Objekte selbst ändern oder gelöscht werden. Er
gehört zum Einsatz; alle, die die Lagekarte des Einsatzes lesen dürfen, sehen ihn in der
Zeitachse. Die Zeitachse ist ein Werkzeug je Gerät: ob sie ein- oder ausgeklappt ist, merkt sich
das Gerät. Ist der Bildschirm schmaler als ein Tablet quer, steht sie zu Beginn eingeklappt.

In einem gesicherten Lagestand ist die Karte schreibgeschützt: Zeichnen, Verorten, Bearbeiten,
„Stand sichern“ und das Anhängen des Lageplans gehen nicht. Lesen, Messen, Drucken und Exportieren
gehen; Blatt und Datei tragen dann den Stand des Lagestands. Die Adresse der Seite nennt den Stand, ein geteilter Link
öffnet ihn also direkt.

Nicht im Lagestand stehen die Betroffenen (ihre Ebene nennt „Nicht in gesicherten
Lageständen“), der Name der Einsatzleitung, Leitung und Kontaktweg der Betreuungsstellen und das
Drohnenbild aus Suchlage. Module, die eine Person nicht sehen darf,
bleiben auch im Lagestand leer. Werden die Anhänge eines abgeschlossenen Einsatzes geschwärzt,
fallen die Bild-Hintergründe und die Inhalte der Fremdebenen aus den Lageständen.

Sichern braucht das Schreibrecht im Einsatz und eine Verbindung. Die gesicherten Lagestände selbst
hält die App nicht für die Arbeit ohne Netz vor. Löschen oder umbenennen lässt sich ein
gesicherter Lagestand in der App nicht.

### Der Lageplan

Gedruckt und angehängt wird der Ausschnitt, der gerade zu sehen ist, als Bild: auf einem Blatt A4
quer mit Druckkopf (Stand, Ansicht, Kartengrundlage), Maßstabsleiste, „Maßstab ca. 1 : …“,
Nordpfeil und einer Legende. Alles steht auf einem Blatt: Trägt der Kopf ein Logo oder ist die
Legende lang, wird das Bild kleiner gedruckt, Maßstabsleiste und „Maßstab ca. 1 : …“ gelten für
das gedruckte Bild. Die Legende nennt nur, was auf dem Bild steht: Ebenen mit Anzahl,
jede Zone mit ihrer Beschriftung samt Warnstufe, Fachebenen mit Stand und sichtbare
Bild-Hintergründe. Eine Ebene, die die eigene Rolle nicht sehen darf, steht weder auf dem Bild
noch in der Legende. Ist eine Fachebene veraltet, steht das über der Legende. Kacheln, die noch
nicht geladen sind, bleiben leere Fläche. In einem gesicherten Lagestand trägt das Blatt dessen
Stand.

Die Anlage ist ein PNG mit Kopf, Karte, Maßstab, Nordpfeil und Legende und steht im Lagebericht
oder Befehl als „Lageplan“ unter den Anlagen. Bei einer Übung beginnt der Kopf des Bilds mit
„ÜBUNG ·“ (Kapitel [Lageberichte](lageberichte.md)).
Anhängen braucht das Schreibrecht im Einsatz und eine Verbindung; angeboten werden nur Entwürfe
der Module, die die eigene Rolle sieht. Fehlt etwas davon, steht „Als Anlage an …“ gesperrt und
nennt den Grund.

### Voraussetzung im Browser

Die Karte zeichnet der Browser über die Grafikschnittstelle WebGL2. Aktuelle Browser auf Fükw,
Tablet und Handy bringen sie mit; fehlen kann sie etwa, wenn die Hardwarebeschleunigung des
Browsers abgeschaltet ist oder der Browser ohne Grafikausgabe läuft. Dann steht an Stelle der
Karte „Karte auf diesem Gerät nicht darstellbar“. Leiste, Objektliste und Auswahl bleiben
bedienbar, nur die Karte selbst fehlt. Ein Lageplan entsteht so nicht: „Drucken / als PDF“
meldet „Lageplan nicht gedruckt“, „Als Anlage an …“ meldet „Lageplan nicht angefügt“, beide mit
demselben Grund.

### Tippen auf der Karte

Ein Tipp gehört genau einem Ziel: Ein Tipp auf ein Zeichen oder einen Marker wählt dieses Objekt;
liegen mehrere Flächen an der Stelle, fragt ein Menü, welche gemeint ist. Beim Messen setzt ein
Tipp auf einen Marker oder ein Bündel keinen Messpunkt, die Punkte gehören auf die freie Karte. Ein Rechtsklick oder ein langer Druck auf eine freie Stelle öffnet mit Schreibrecht die
Schnellwahl „Hier setzen“ (siehe „Ein taktisches Zeichen setzen“); an ihrem Fuß stehen
„Koordinate kopieren“, „Messen ab hier“ und „Kreis hier …“. Ohne Schreibrecht öffnet sich ein Menü
mit „Koordinate kopieren“ und „Messen ab hier“.

### Zeichen auf dunkler Karte

Steht die Karte dunkel, ist jedes taktische Zeichen hell umrandet: ein schmaler weißer Rand folgt
seinem Umriss, Stärkepunkte und Räder sind weiß. Dunkel ist die Karte ohne Kartengrundlage und
die selbst gezeichnete Offline-Karte (Vektorkarte) im Nachtbetrieb oder mit dem Karten-Design
„Dunkel“. Eine Online-Karte behält ihre eigenen Farben; sie gilt als dunkel, wenn die Verwaltung
sie als „Dunkle Karte“ eingetragen hat (siehe Kapitel Karten). Eine Offline-Karte aus fertigen
Bildkacheln (Rasterkarte) behält ebenfalls ihre Farben und gilt als hell. Auf einer hellen
Online- oder Rasterkarte bleiben die Zeichen auch nachts ohne Rand. Zeichen ohne Organisationsfarbe, etwa der Einsatzort, sind sonst nur ein
schwarzer Umriss und wären auf dem dunklen Grund nicht zu sehen. Farbige Flächen und die schwarze
Schrift darin bleiben, wie sie sind; nur Blau ist etwas heller. Auf heller Karte entfällt der
Rand. Der Lageplan zeigt die Karte, wie sie zu sehen ist. Die Symbolkachel im Inspector zeigt das
Zeichen im dunklen Modus ebenso.

### Was „Eigenes Zeichen“ anbietet

„Eigenes Zeichen“ bietet nur an, was sich mit dem gewählten Zeichen darstellen lässt; ein Schritt
ohne Angebot fehlt ganz. Ein Fahrzeug bekommt keine Stärke wie „Zug“, und ein Wechsel bei „Was ist
es?“ verwirft, was das neue Zeichen nicht trägt. Die Farbe kommt aus einer festen Palette und
steht nur bei Zeichen zur Wahl, die eine Füllung tragen, etwa bei der Gefahr; eine freie Farbe gibt
es nicht. Die Aufgabe „Dekontamination“ gibt es auch „von Personal“ und „von Gerät“; das Zeichen
trägt dann „P“ oder „G“. Führt die DV 102 für ein Symbol zwei Darstellungen, stehen bei „nur
Symbol“ beide als eigenes Bild da: bei den Fernmeldezeichen „(Funk)“ für die drahtlose und
„(Draht)“ für die leitergebundene Form. Sonst trägt die zweite ihren eigenen Namen, etwa
„Gefahrstoffe (Chlor)“, oder, wo die DV 102 keinen führt, „(zweite Darstellung)“.

Grundformen, Aufgaben und Symbole heißen so, wie man sie im Einsatz nennt, etwa „Drehleiter“
oder „Verletzte Person“. Die Suche findet sie auch unter der Bezeichnung der DV 102 („Retten aus
Höhen und Tiefen mit Drehleiter“) und unter gängigen Wörtern und Kürzeln wie „DLK“,
„Rettungshunde“ oder „Hubschrauber“.

Zeichen aus älteren Ständen der App zeigt die Karte so genau, wie es geht. Lässt sich ein
solches Zeichen nicht mehr ganz darstellen, nennt das gewählte Zeichen „vereinfacht
dargestellt“ und die alte Angabe; eine gespeicherte freie Farbe erscheint als nächstliegende
Farbe der Palette. Wer das Zeichen tauscht, speichert es neu.

### Verwerfen und Esc beim Zeichnen

Nach „Abschließen“ wirft „Verwerfen“ die Figur weg und beendet das Zeichnen. Esc geht dagegen
schrittweise zurück: Eine abgeschlossene, noch nicht gespeicherte Figur wird verworfen, und es geht
zurück zum Zeichnen; eine angefangene Figur wird verworfen; ohne Figur endet das Zeichnen. Schon
gespeicherte Zonen bleiben, der Knopf heißt dann „Fertig“ statt „Abbrechen“.

Beim Kreis gilt die Mitte als angefangene Figur: Das erste Esc nimmt die Mitte weg, der Radius
bleibt eingetragen; ein Esc ohne Mitte beendet das Zeichnen.

Beim Bearbeiten einer Zone, punktweise oder an der Mitte eines Kreises, gilt jede Änderung als
angefangene Figur: Das erste Esc stellt die gespeicherte Form wieder her, ein Esc ohne Änderung
beendet das Bearbeiten. Das gilt auch mitten im Ziehen eines Griffs: Der Griff lässt los, und
weder Weiterziehen noch Loslassen ändert die Form danach.

### Kreise

Ein Kreis wird als Fläche mit 64 Ecken gespeichert, dazu Mitte und Radius. Er gilt überall als
Zone seiner Art: Ein Gefahrengebiet als Kreis wird wie jedes Gefahrengebiet bewertet. Der Radius darf höchstens 50.000 m betragen. Das Einsatztagebuch nennt
ihn beim Anlegen, etwa „Absperrbereich «Nord» eingerichtet · Kreis r = 300 m“; die Karte schreibt
ihn hinter den Namen („Nord · r = 300 m“).

Wer einen Kreis auf der Karte wählt, sieht unter den Kennzahlen den „Radius“. Mit Schreibrecht
lässt er sich dort als Zahl ändern; nach dem Verlassen des Feldes rechnet die App den Kreis um
dieselbe Mitte neu, und das Einsatztagebuch hält „Radius 300 m → 500 m“ fest. Eine verschobene
Mitte rechnet den Kreis mit demselben Radius neu; das Einsatztagebuch nennt den Versatz, etwa
„Absperrbereich «Nord»: Mitte um 120 m versetzt“, mit geändertem Radius in derselben Zeile.

Wer eine Kreiszone punktweise ändert, macht aus ihr eine gewöhnliche Fläche: Mitte und Radius
entfallen, das Band sagt das vorher mit „Danach kein Kreis mehr“. Das Einsatztagebuch hält
„Absperrbereich «Nord» geändert“ fest.

### Bearbeiten an der Karte

Bearbeiten braucht das Schreibrecht im Einsatz; in einem gesicherten Lagestand fehlen die Knöpfe.
Solange eine Zone bearbeitet wird, steht sie gestrichelt als Vorschau auf der Karte, die
gespeicherte Form ist ausgeblendet. Liegen Griffe auf dem Bildschirm zu dicht, etwa an den 64
Ecken eines kleinen Kreises, fehlen einige, bis näher herangezoomt wird; der gewählte Punkt
steht immer. Wird die Zone währenddessen an einem anderen Gerät aufgehoben, endet das Bearbeiten.
Ändern zwei Geräte dieselbe Zone, gilt die zuletzt übernommene Form.

Andere Module können die Lagekarte mit einem vorbereiteten Kreis öffnen, mit Art, Radius und
Mitte. Angelegt wird erst, wenn der Mensch „Übernehmen“ wählt.

### Verorten von einer Seite aus

Wer ein Objekt von seiner Seite aus verortet, sieht dessen Ebene auf der Karte, auch wenn sie
ausgeschaltet ist; ihr Schalter steht weiter auf aus und trägt den Zusatz „eingeblendet“. Die
Ansicht gilt dadurch nicht als geändert und speichert nichts davon. Die Ebene bleibt eingeblendet,
bis die Lagekarte verlassen wird. Betroffene zeigt die Karte auch so nur mit Zugriff auf das Modul
„Personen“.

„Zurück zu …“ steht nur, wenn die Karte von der Seite des Objekts geöffnet wurde. Eine
Unfallhilfsstelle wird in der Leiste unter „Objekte“ verortet und hat deshalb keinen Rückweg. Ein
Objekt, das aus der Leiste platziert wird, meldet sich wie bisher mit „Objekt verortet“.

Eine aufgelöste Unfallhilfsstelle fehlt auf der Karte und unter „Nicht verortet“, wie ein
aufgelöster Bereitstellungsraum. Ihr Ort lässt sich danach nicht mehr ändern.

### Fokus auf einen Abschnitt

Der Fokus ändert nur, wie die Karte aussieht. Kräfte anderer Abschnitte bleiben auf der Karte und
lassen sich weiter antippen, sie erscheinen nur blass: Einheiten, Fahrzeuge, Abschnittszeichen und
Flächen. Eine Einheit ohne eigenen Abschnitt zählt zum Abschnitt der Einheit, unter der sie steht,
ein Fahrzeug zum Abschnitt seiner Einheit. Unterabschnitte gehören zum fokussierten Abschnitt und
bleiben voll. Kräfte ohne Abschnitt, Personal, Schäden, Zonen und alles Übrige bleiben ebenfalls
voll. Ebenen, Zahlen und Listen der Leiste ändern sich nicht. Ein Bündel mehrerer Marker erscheint
nur dann blass, wenn es ausschließlich Kräfte anderer Abschnitte enthält; ist auch nur ein Marker
dabei, der voll bleibt, bleibt das ganze Bündel voll. Ein blasses Bündel fächert beim Antippen auf
wie jedes andere. Der Lageplan zeigt die Bündel so wie die Karte.

Hat der Abschnitt keine Fläche, zeigt die Karte seine Unterabschnitte und seine verorteten
Kräfte; gibt es auch die nicht, bleibt der Ausschnitt, wie er ist. Der Fokus wird nicht
gespeichert: Nach dem Neuladen und in einem anderen Einsatz ist er aufgehoben. Ein Link auf die
Lagekarte kann einen Abschnitt mitbringen; die Karte öffnet dann mit diesem Fokus. So öffnet
„Auf Karte zeigen ›“ beim gewählten Abschnitt auf der Seite
[Einsatzabschnitte](einsatzabschnitte.md) die Karte.

### Gefahrengebiete

Ein gezeichnetes Gefahrengebiet erscheint im Kapitel [Gefahren](gefahren.md) und wird dort
bewertet und benannt. Auf der Karte trägt es seinen Namen, die führende Gefahr und die höchste
Warnstufe als Text, etwa „HALLE 3 · EXPLOSION +2 · HOCH“. Führend ist die Gefahr mit der höchsten
Stufe, bei gleicher Stufe die erste in der Folge der Matrix; „+2“ heißt, dass zwei weitere Gefahren
über „keine“ liegen. Über der Beschriftung steht das taktische Zeichen „Gefahr“ der führenden
Gefahr nach DV 102 (dasselbe wie bei einem Schaden). Nur für atomare Strahlung, chemische Stoffe,
Explosion, Elektrizität und Ertrinken (Gefahr durch Wassereinbruch) kennt DV 102 einen
Gefahrenhinweis; die übrigen Gefahren zeigen das leere Dreieck, ihr Name steht in der
Beschriftung. Ohne Gefahr über „keine“ fehlen Gefahr und Zeichen.

Ist eine Zone eines Gefahrengebiets gewählt, nennt der Inspector unter „Gefahren“ die gesetzten
Gefahren des Gebiets: jede Zelle der Matrix über „keine“ und jede mit Erläuterung, mit Stufe,
Gefahr × Schutzobjekt mit dem Zeichen der Gefahr und dem Anfang der Erläuterung, in der Folge der
Matrix. Er zeigt höchstens
fünf; bei mehr führt „alle in Gefahren ›“ zur Matrix des Gebiets. Ohne gesetzte Gefahr steht dort
„keine Gefahr über „keine““. Ohne Freigabe für das Modul Gefahren und in einem gesicherten Lagestand
fehlt der Abschnitt.

Ein neu gezeichnetes Gefahrengebiet meldet die App allen im Einsatz, die die Lagekarte lesen,
als Hinweis „Neue Gefahr“ mit Sprung zum Gebiet auf der Karte. Wer das Gebiet zeichnet, bekommt
keinen Hinweis, gekoppelte Geräte ebenso wenig. Steigt die Warnstufe eines bestehenden Gebiets
auf „Akut“, kommt an dieselben Personen der Hinweis „Gefahr verschärft“, ebenfalls mit Sprung zum
Gebiet (Kapitel [Gefahren](gefahren.md)). Ändern, Umbenennen und jede andere Bewertung eines
bestehenden Gebiets bleiben still.

### Fahrzeuge mit Ortung

Ist ein Fahrzeug an ein Gerät gekoppelt (Kapitel [Fahrzeuge und FMS](fahrzeuge.md), „Ein Fahrzeug
orten“), bewegt sich sein Marker mit der gemeldeten Position, ohne dass jemand ihn platziert. Unter
dem Namen steht dann die Quelle mit dem Alter, etwa „Ortung · vor 3 min“, wie bei Positionen aus
der Helfer-App („Helfer-App · vor 6 min“), und das Fahrzeug erscheint in der Liste „Geortet“. Ab
fünf Minuten wird der Marker blass, und die Liste „Geortet“ nennt „veraltet“. In der Ansicht
„Auswahl“ nennt die Zeile „Position“ dasselbe, etwa „Ortung · vor 7 min · veraltet“; eine von
Hand gesetzte Position zeigt „manuell“ und altert nie. Das Alter rechnet die App mit der Uhrzeit
der Messung am Gerät und aktualisiert es jede Minute, auch ohne neue Position. Ein gesicherter
Lagestand misst das Alter gegen seinen Stand, nicht gegen die Uhr.

Ein gekoppeltes Fahrzeug lässt sich weiter von Hand platzieren. Eine später gemessene Position des
Geräts ersetzt die Handsetzung wieder. Hat das Fahrzeug keine Position, bleibt es unter
„Nicht verortet“, bis die erste eintrifft. Nach dem Abschluss des Einsatzes sind die Positionen
aus der Ortung gelöscht, das Fahrzeug steht dann ohne Ort in der Akte; von Hand gesetzte
Positionen bleiben.

### Zwischenzeitliche Änderungen

Platzieren und Verschieben eines Objekts auf der Karte (Einheit, Fahrzeug, Führungskraft,
Betreuungsstelle, Einsatzort, Unfallhilfsstelle, Schaden, Bereitstellungsraum, Betroffene, Tier,
Sammelstelle), „Verortung löschen“, „Fläche zeichnen“ für einen Abschnitt und die Wahl des
taktischen Zeichens eines Objekts haben kein offenes Feld. Als Vergleich gilt der Stand zu Beginn
der Handlung: beim Start des Platzierens oder Zeichnens, beim Zeichen der Stand bei der Wahl. Hat
ein anderer Arbeitsplatz genau diese Angabe inzwischen geändert, fragt die App „Zwischenzeitlich
geändert“: „Meine Änderung übernehmen“ speichert trotzdem; „Verwerfen und neu laden“ oder Esc
lassen die Handlung verfallen. Das Platzieren endet dann ohne „verortet“, und die Karte zeigt den
neuen Stand. Eine Änderung an einer anderen Angabe desselben Objekts, etwa am Zeichen statt am
Ort, löst keine Frage aus.

Flächen, Linien und freie Zeichen fragen genauso, auch an der Karte einer Planung und an einer
Skizze. Verglichen wird mit dem, was die Auswahl zeigt: Bezeichnung, Art, Farbe, Notiz, Zuordnung,
Radius, beim Zeichen das Zeichen und die Bezeichnung. „Punkte bearbeiten“ und „Mitte
verschieben“ vergleichen mit der Form beim Start. „Verwerfen und neu laden“ zeigt den neuen Stand
in der Auswahl. Esc lässt die Eingabe stehen; „Übernehmen“ in der Bearbeitung bleibt dann
ebenfalls stehen und fragt beim nächsten Druck erneut.

### Was der Export enthält

Die Datei enthält nur, was die Karte im Moment zeigt: eingeblendete Ebenen mit Abschnittsflächen,
Zonen, Gefahrengebieten, Evakuierungsbezirken und den Markern von Einsatzort, Führungsstelle,
Einheiten, Fahrzeugen, Stellen, Bereitstellungsräumen, Sammelstellen, Schäden und freien Zeichen.
Personen, Tiere, Lagemeldungen und Führungsfunktionen fehlen, ebenso Fremdebenen, Notizen und
frei eingetragene Texte. Das ist Absicht: Personen, Tiere und Führungsfunktionen tragen Namen,
Lagemeldungen und Notizen sind Freitext, der Personen nennen kann, auch wenn die Meldung verortet
ist; Fremdebenen sind Daten Dritter, deren Weitergabe der Einsatz nicht regeln kann. Jede Datei
sagt das selbst mit dem Satz „Ohne Personen, Tiere, Lagemeldungen, Führungsfunktionen,
Fremdebenen und Freitexte.“: in der KMZ-Datei als Beschreibung des Dokuments, in der
GeoJSON-Datei als Eigenschaft `lfh:hinweis`, in der GPX-Datei als Beschreibung in den Metadaten. In der KMZ-Datei ist die Beschriftung die der Karte; Gefahrengebiete tragen
dort ihre Warnstufe und bei einem Kreis den Radius. Die GeoJSON-Datei trägt als Namen nur die
Bezeichnung, die Warnstufe steht als eigene Eigenschaft daneben. Gefahrengebiete haben feste
Farben nach Stufe, unabhängig vom Hell- oder Dunkelmodus der App. Die KMZ-Datei bringt die
taktischen Zeichen als Bilder mit, Punkte ohne Zeichen als Kreis in ihrer Farbe; die
GeoJSON-Datei trägt Art und Zeichen als Eigenschaften. Die GPX-Datei für Fireboard und
GPS-Geräte kennt weder Farben noch Zeichen: Punkte stehen als Wegpunkte mit der Beschriftung der
Karte und ihrer Art darin, Linien als Spur, Flächen und Kreise als geschlossene Spur entlang ihres
Umrisses. Gefahrengebiete tragen ihre Warnstufe deshalb auch dort im Namen. Als Stand trägt die Datei den Moment des
Exports, in einem gesicherten Lagestand dessen Stand. Mit der Datei verlassen Geodaten das System; wer sie weitergibt,
verantwortet den Empfängerkreis.

### Fremdebenen

Eine Fremdebene ist eine Kartenebene aus Daten Dritter. Sie gehört zum Einsatz und ist für alle
sichtbar, die ihn sehen; ein- oder ausgeblendet wird je Arbeitsplatz, und das Gerät merkt sich
die Wahl je Einsatz. Fremde Daten erscheinen auf der Karte, im Lageplan samt Legende
(„Fremde Daten: Name“), bei der Auswahl und in gesicherten Ständen der Lage; in den Export (KMZ,
GeoJSON, GPX), im Lagemonitor und im Lagebild extern erscheinen sie nicht, weil der Einsatz die
Weitergabe fremder Daten nicht regeln kann. Datei, Lagemonitor und Lagebild extern nennen das
selbst.

- **Dateien:** GeoJSON, KML und KMZ, jeweils bis 10 MB; ein KMZ darf entpackt höchstens 20 MB
  haben. Eine Ebene trägt höchstens 5000 Objekte und 200000 Stützpunkte, eine einzelne Linie oder
  ein Ring höchstens 5000. Koordinaten müssen in Längen- und Breitengrad (WGS84) stehen; Meterangaben
  einer anderen Projektion lehnt die App ab („Die Koordinaten liegen außerhalb der Erde. Ist die
  Datei in WGS84?“). Ist ein Teil eines Objekts unbrauchbar, fehlt nur dieser Teil.
- **Was übernommen wird:** Punkte, Linien und Flächen mit Name und Beschreibung. Stile, Symbole,
  Bilder, Ansichten und Verknüpfungen auf weitere Inhalte (etwa ein KML-„NetworkLink“) werden
  nicht gelesen und nie nachgeladen; in einer Beschreibung bleibt nur Text. Eine Datei mit einer
  DTD wird aus Sicherheitsgründen abgelehnt, ebenso eine, die der Virenscan beanstandet.
- **Adresse:** Der Server holt die Daten selbst ab, nicht der Browser. Erlaubt sind nur
  `https`-Adressen; Weiterleitungen werden nicht verfolgt. Adressen im eigenen Netz, etwa auf
  einem Server der Wache, ruft der Server nur ab, wenn ein System-Admin das erlaubt hat (siehe
  Kapitel [Verwaltung der Organisation](verwaltung.md)); der Server selbst (localhost) bleibt
  gesperrt.
- **Aktualität:** Eine Ebene aus einer Adresse wird nachgeholt, wenn die Karte sie anzeigt, höchstens
  einmal je Minute. Die Zeile nennt den Stand („abgerufen vor 3 min“). Ist der Abruf gestört,
  steht dort ein Warnhinweis mit dem Grund („Die Adresse ist nicht erreichbar.“); die zuletzt
  geholten Daten bleiben sichtbar und werden mit dem nächsten gelungenen Abruf ersetzt. Eine
  Ebene aus einer Datei ändert sich nicht. Nachgeholt wird nur auf der Instanz, die den Einsatz
  führt; eine Spiegel-Instanz zeigt den letzten gespeicherten Stand.
- **Die Adresse sehen nur Schreibende:** Wer nur lesen darf, sieht den Namen des Servers, nicht
  die vollständige Adresse.
- **Gesicherte Lagestände:** „Stand sichern“ hält jede Fremdebene mit ihrem damaligen Inhalt fest.
  Der gesicherte Lagestand zeigt genau diesen Inhalt, auch wenn die Ebene inzwischen neu abgerufen,
  geändert oder entfernt wurde. Werden die Anhänge eines abgeschlossenen Einsatzes geschwärzt,
  fällt der festgehaltene Inhalt mit; die Zeile sagt dann „nicht geladen“.
- **Ohne Netz:** Die App hält die Ebenen für die Arbeit ohne Netz vor, zusammen höchstens 16 MB je
  Einsatz, die kleinsten zuerst, und nur die, die an diesem Gerät eingeblendet waren. Eine Ebene
  darüber steht ohne Netz als „offline“ in der Leiste. Hinzufügen, Umbenennen, Färben und
  Entfernen brauchen eine Verbindung; die Einträge sind ohne Netz gesperrt.
- **Verantwortung:** Fremde Daten sind nicht geprüft und nicht Teil des Lagebilds. Wer sie in
  der Lagedarstellung verwendet, verantwortet ihre Herkunft.

### Drohnenbild aus Suchlage

Suchlage führt die Drohnengruppe: Fluggeräte, Flüge, Suchgebiete, Livebild und Fotos. Lifeline
Hub zeigt davon, was der laufende Einsatz in Suchlage meldet, auf der Lagekarte des Einsatzes, an
dem die Quelle zugeschaltet ist.

- **Ein Einsatz je Quelle:** Eine Drohnenquelle ist höchstens an einem laufenden Einsatz
  zugeschaltet. Hält ein anderer sie, steht in der Zeile „Bereits an Einsatz … zugeschaltet“, ohne
  Leserecht an diesem Einsatz „Bereits an einem anderen Einsatz zugeschaltet“, und kein Knopf.
  Freigegeben wird sie dort mit „Abschalten“ oder mit dem Abschluss jenes Einsatzes. Zu- und
  Abschalten stehen im Einsatztagebuch („Drohnenbild aus Suchlage zugeschaltet“ bzw.
  „… abgeschaltet“).
- **Was die Karte zeigt:** Fluggerät, Flugspuren und Suchgebiete des Einsatzes in Suchlage, auch
  von Flügen vor dem Zuschalten. Fotos erscheinen erst ab dem Zuschalten; was die Drohne davor
  aufgenommen hat, gehört nicht zu diesem Einsatz. Die Lage erneuert sich etwa alle 5 Sekunden.
- **Nichts wird gespeichert:** Lage, Livebild und Fotos holt der Server von Suchlage und gibt sie
  nur weiter. In der Datenbank steht nur, dass und seit wann die Quelle zugeschaltet ist. In einem
  gesicherten Lagestand gibt es weder die Quellenzeile noch das Livebild.
- **Seriennummern bleiben beim Server:** Fluggeräte, Videos und Fotos tragen im Browser eigene
  Kennungen, nicht die Seriennummern von Fluggerät oder Fernsteuerung.
- **Fotos:** Die Vorschau entfernt Metadaten wie Ort und Kamera, bevor sie den Browser erreicht.
  Fotos liefert Suchlage nur, wenn der Großbild-Zugang „Fotos für Lifeline Hub“ trägt.
- **Gestörte Anbindung:** Bringt kein Abruf einen neuen Stand, bleibt die letzte Lage auf der Karte;
  nach einer Minute steht an der Ebene „veraltet · Stand …“ mit der Zeit des letzten Stands. Ohne
  jeden Stand, etwa direkt nach einem Neustart, steht die Ebene auf „offline“. Ist die Anbindung angehalten, braucht sie einen
  Eingriff oder ist Suchlage nicht erreichbar, zeigt das Fenster „Kein Livebild“ und die Auswahl
  eines Fotos „Vorschau nicht abrufbar“. Kommt das Video zurück, startet das Fenster von selbst
  neu. Eine Störung der Anbindung meldet der Server den Admins (Kapitel
  [Anbindungen](anbindungen.md)).
- **Instanzkopplung:** An einer Organisation, die sich bei einem anderen Server meldet, ruft keine
  Anbindung ab; dort gibt es kein Drohnenbild.

### Rechte

Lesen, Ebenen schalten, Messen und Exportieren gehen mit jeder Rolle. Verorten, Zeichnen, Zeichen
setzen und Fremdebenen hinzufügen, ändern und entfernen brauchen das Schreibrecht im Einsatz:
Einsatzverwaltung oder Führungspersonal in einem laufenden Einsatz (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)). Ohne Schreibrecht fehlt der Knopf „Zeichnen“, und
„Fremdebene hinzufügen …“ steht nicht im Menü. Das Drohnenbild aus Suchlage schaltet nur die
Einsatzverwaltung in einem laufenden Einsatz zu und ab; Drohnenlage, Livebild und Fotos sieht jede
Person, die die Lagekarte des Einsatzes lesen darf.

### Bereitstellungsräume

Die Ebene „Bereitstellungsräume“ zeigt jeden verorteten Raum mit dem Zeichen „Bereitstellungsraum“
nach DV 102, beschriftet mit Bezeichnung, Stärke und Zahl der Fahrzeuge. Ein geplanter Raum trägt
einen gestrichelten Ring und „geplant“, ein aufgelöster fehlt. Verortet wird ein Raum aus seiner
Seite heraus oder in der Leiste unter „Objekte“ (Kapitel [Bereitstellungsräume](bereitstellungsraeume.md)).
Wer das Modul Bereitstellungsräume nicht sehen darf, sieht die Ebene gesperrt mit „Keine
Berechtigung“ und findet keinen Raum in der Suche.

### Sammelstellen

Die Ebene „Sammelstellen“ zeigt die verortete Sammelstelle jedes Evakuierungsbezirks mit dem
taktischen Zeichen „Sammelplatz für Betroffene“ im Kreis, beschriftet mit dem Bezirk, etwa
„Sammelstelle Nord“. Fehlt sie, ist der Bezirk storniert oder seine Räumung aufgehoben; ein
geräumter Bezirk behält sie. Ausgewählt zeigt die Karte den Text der Sammelstelle, Räumung,
Evakuiert und Abschnitt und springt mit „Im Fachmodul öffnen“ zur Seite des Bezirks. Eine
Sammelstelle mit Text, aber ohne Punkt steht unter „Objekte“ als nicht verortet und lässt sich von
dort setzen; „Verortung löschen“ nimmt nur den Punkt, der Text bleibt (Kapitel
[Evakuierung](evakuierung.md)). Wer das Modul Evakuierung nicht sehen darf, sieht die Ebene
gesperrt mit „Keine Berechtigung“ und findet keine Sammelstelle in der Suche.

### Tiere

Die Ebene „Tiere“ zeigt offene und vermisste Tiere mit Koordinate mit dem taktischen Zeichen für
ein Tier, beschriftet mit Registriernummer und Spezies, etwa „T-003 (Hund)“; ein vermisstes Tier
liegt auf einer Scheibe in Achtung-Farbe und trägt zusätzlich „vermisst“. Ein abgeschlossenes Tier fehlt. Ausgewählt zeigt die Karte Status, Spezies und
Rufname und springt mit „Im Fachmodul öffnen“ zur Seite des Tiers. Verortet wird ein Tier aus
seiner Seite heraus oder in der Leiste unter „Objekte“ (Kapitel [Tiere](tiere.md)). Wer das Modul Tiere
nicht sehen darf, sieht die Ebene gesperrt mit „Keine Berechtigung“ und findet kein Tier in der
Suche.

### Die eigene Führungsstelle

Trägt die eigene Führungsstelle in den Einsatzdaten eine Koordinate, steht sie auf der Karte mit
dem Zeichen „Befehlsstelle“ und ihrer Bezeichnung, in der Ebene „Führungsstelle“. Auf der Karte
lässt sie sich weder verschieben noch verorten; ihr Standort wird in den Einsatzdaten gepflegt
(Kapitel [Einsatzdaten und Führungsstelle](einsatzdaten.md)). Nach einem Neuladen ohne Netz
bleibt sie auf der Karte; ausgewählt steht ihre Adresse dann als „nicht geladen“. In einem
gesicherten Lagestand fehlt sie.

### Ohne Netz

Zonen, Zeichen, Gefahrengebiete, Schäden, Lagemeldungen, Kartenbilder und die übrigen Objekte der
Karte hält die App für die Arbeit ohne Netz vor (Kapitel [Arbeiten ohne Netz](ohne-netz.md)).
Das gilt auch für die Bereitstellungsräume, die Tiere und die eigene Führungsstelle.

Die Kartengrundlage ist davon getrennt: Eine Online-Karte holt der Server aus dem Internet,
„Offline“ zeigt eine Karte, die auf dem Server selbst liegt, und kommt ohne Internet aus. Ist eine
der beiden nicht eingerichtet, ist sie gesperrt und nennt den Grund. Läuft der Server bewusst
ohne Internet, ist „Online“ gesperrt mit „Online-Karte auf diesem Server abgeschaltet“. „Ohne
Karte“ zeigt die Objekte ohne Kartengrund.

## Grundlagen und Quellen

- Die taktischen Zeichen der Lagekarte folgen der DV 102.
