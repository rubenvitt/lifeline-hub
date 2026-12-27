---
titel: Fachebenen der Lagekarte
gruppen: [alle, fuehrung]
reihenfolge: 415
quellen: [frontend/src/pages/lagekarte/fachebenen.ts, frontend/src/pages/lagekarte/leistenDaten.ts, frontend/src/pages/lagekarte/Ebenenbaum.tsx, frontend/src/pages/lagekarte/FachebenenAbschnitt.tsx, frontend/src/pages/lagekarte/FachebeneStand.tsx, frontend/src/pages/lagekarte/FachebenenInspector.tsx, frontend/src/pages/lagekarte/fachebenenLayer.ts, frontend/src/pages/lagekarte/useFachebenen.ts, frontend/src/pages/lagekarte/Klassenlegende.tsx, frontend/src/pages/lagekarte/dwdGueltigkeit.ts, frontend/src/pages/lagekarte/hochwasserStil.ts, frontend/src/pages/lagekarte/odlStil.ts, frontend/src/pages/lagekarte/luftqualitaetStil.ts, frontend/src/pages/lagekarte/CopernicusZusatz.tsx, frontend/src/theme/statusFarben.ts, crates/lifeline-fachmodule/src/karte/quellen.rs, crates/lifeline-fachmodule/src/karte/cache.rs, docs/fachebenen-quellen.md]
---

## Überblick

Fachebenen legen Lagedaten von außen über die [Lagekarte](lagekarte.md): amtliche Warnungen,
Pegel und Hochwasser, Umweltmessungen, die Lage an den Autobahnen, wichtige Einrichtungen,
Energieanlagen und Satellitenauswertungen. Der Server holt die Daten bei den Quellen und gibt sie
an die Karte weiter; niemand im Einsatz pflegt sie. Jede Person, die die Lagekarte sieht, kann
Fachebenen ein- und ausschalten und ihre Objekte ansehen. Fachebenen sind Hinweise aus fremden
Quellen, keine Lageobjekte des Einsatzes: Sie gehen nicht in den Export, und ein gesicherter
Lagestand hält sie nicht fest. Wer einen gesicherten Lagestand ansieht, sieht eingeschaltete
Fachebenen mit ihrem aktuellen Stand, nicht mit dem beim Sichern.

## Abläufe

### Eine Fachebene einschalten

1. Auf der Lagekarte in der Leiste die Ansicht „Ebenen“ öffnen und die Gruppe „Fachebenen“
   aufklappen.
2. Die Untergruppe aufklappen, etwa „Wasser“, und die Zeile der Ebene wählen, etwa „Pegel /
   Hochwasser“. Die Zeile ist der Schalter.
3. Unter dem Namen steht der Stand der Ebene, etwa „Stand 1430“. Ebenen mit Farbstufen zeigen
   darunter ihre Legende. Rechts in der Zeile sagt „lädt“, „offline“, „keine Daten“ oder „näher
   heranzoomen“, warum die Ebene gerade nichts zeigt.
4. Soll die Ebene für alle eingeschaltet bleiben, sie in der Kartenansicht speichern (Kapitel
   [Lagekarte, Zeichnen und Messen](lagekarte.md)). Sonst gilt die Wahl nur an diesem Gerät bis
   zum Neuladen.

### Ein Objekt einer Fachebene ansehen

1. Auf der Karte einen Punkt oder eine Fläche der Ebene antippen. Die Leiste zeigt unter
   „Auswahl“ die Angaben der Quelle, etwa den Wasserstand eines Pegels oder Gültigkeit und
   Quelle einer Warnung.
2. Unten steht „Ebene abgerufen …“ mit der vollen Zeit, zu der der Server die Daten geholt hat.
3. Esc oder das Schließen der Auswahl führt zurück.

### Einen Pegel als maßgeblich festlegen

Für Einsatzverwaltung und Führungspersonal in einem laufenden Einsatz.

1. Die Ebene „Pegel / Hochwasser“ einschalten und den Pegel auf der Karte antippen.
2. Unter „Auswahl“ „Als maßgeblichen Pegel festlegen“ wählen. Die App meldet „Als maßgeblicher
   Pegel festgelegt“; statt des Knopfs steht „maßgeblicher Pegel“, beim ersten „maßgeblicher
   Pegel · Leitpegel“.
3. Sind schon fünf Pegel festgelegt, ist der Knopf gesperrt, und „Höchstens 5 Pegel · Pegel
   verwalten“ führt in die Einstellungen (Kapitel [Wetter und Pegel](wetter-pegel.md)).

## Hintergrund

### Die Gruppen

Die Fachebenen stehen in sechs Untergruppen:

- **Warnungen:** „Amtliche Warnungen (NINA)“ und „Wetterwarnungen (DWD)“.
- **Wasser:** „Pegel / Hochwasser“ und „Hochwasser-Meldeklassen (LHP)“.
- **Umwelt:** „Luftqualität (UBA)“ und „Strahlung / ODL (BfS)“.
- **Verkehr & Infrastruktur:** „Autobahn-Lage (BAB)“, „Lkw-Parkplätze (BAB)“, „KRITIS /
  sensible Objekte“ und „Energieanlagen“.
- **Satellitenauswertung:** „Satellitenauswertung (Copernicus EMS)“ und
  „Copernicus-Satellitenbilder“.
- **Drohne:** „Drohnenlage (Suchlage)“, das Drohnenbild des Einsatzes. Zuschalten, Livebild und
  Fotos beschreibt das Kapitel [Lagekarte, Zeichnen und Messen](lagekarte.md).

Schaltet der Betreiber des Servers eine Quelle ab, fehlt ihre Zeile. Eine Ebene, die nur einen
Teil des Landes abdeckt, nennt das unter ihrem Namen, etwa „nur an
Messstationen“ oder „nur Bundesautobahnen“. Eine leere Stelle auf der Karte heißt dort nicht, dass
nichts ist.

### Stand und Alter

Der Server fragt jede Quelle in ihrem eigenen Takt ab, Warnungen alle anderthalb bis fünf Minuten,
Rastanlagen einmal am Tag. Die Zeile nennt, wann er den gezeigten Stand geholt hat („Stand 1430“,
an einem Vortag „Stand 291430“). Ist der Stand älter, als die Quelle es erwarten lässt, steht
davor „⧖ veraltet ·“, etwa bei NINA nach 15 Minuten, bei den Pegeln nach einer Stunde, bei KRITIS
nach 14 Tagen. Die Daten bleiben dabei auf der Karte.

Erreicht der Server eine Quelle nicht, zeigt er den zuletzt geholten Stand weiter, bei den
Warnungen von NINA und DWD höchstens 6 Stunden, bei den übrigen Ebenen höchstens 48 Stunden.
Danach und ohne jeden Stand steht die Ebene auf „offline“. „keine Daten“ heißt: die Quelle
antwortet, hat aber nichts zu melden. Ebenen, die je Kartenausschnitt fragen (KRITIS, Energie,
beide Copernicus-Ebenen), laden beim Verschieben nach; Energie und Copernicus fragen erst ab einer
Zoomstufe, die etwa einen Landkreis zeigt, und sagen darüber „näher heranzoomen“.

Wer welche Quelle liefert, unter welcher Lizenz und in welchem Takt, steht für Betreiber in
`docs/fachebenen-quellen.md`. Die Pflichtangabe der Quellen eingeschalteter Ebenen steht unten
rechts auf der Karte.

### Warnungen

„Amtliche Warnungen (NINA)“ zeigt die Warnflächen des Modularen Warnsystems (MoWaS) des
Bundes. Eine Warnung zeigt in ihren Details nur einen Auszug.
Die vollständige Meldung mit Beschreibung und Handlungsanweisung öffnet „Vollmeldung bei
warnung.bund.de“ in einem neuen Tab. Dort lässt sich auch die Echtheit der Warnung prüfen. Ohne
Netz ist der Knopf gesperrt und nennt den Grund.

„Wetterwarnungen (DWD)“ zeigt die Warnungen des Deutschen Wetterdienstes je Gemeinde als Fläche.
Die Auswahl nennt die Stufe („Wetterwarnung“, „Markantes Wetter“, „Unwetterwarnung“, „Extremes
Unwetter“), „Dringlichkeit“, „Gültig“ und „Quelle“, dazu Beschreibung und „Handlungsempfehlung“.
Eine Warnung, die erst später beginnt, steht gestrichelt und blasser da, in der Auswahl mit
„angekündigt · ab …“. Eine abgelaufene Warnung verschwindet von selbst, auch aus gehaltenen Daten.
Die Warnungen für den Einsatzort selbst führt die Seite „Wetter & Pegel“ (Kapitel
[Wetter und Pegel](wetter-pegel.md)).

### Wasser

„Pegel / Hochwasser“ zeigt die Pegel von PEGELONLINE der Wasserstraßen- und
Schifffahrtsverwaltung des Bundes mit dem letzten Wasserstand. Die Auswahl nennt den Messwert mit
Zustand („Hoch“, „Normal“, „Niedrig“, gemessen an den mittleren Niedrig- und Hochwasserständen),
„Gewässer“, „Stations-km“ und „Stand“ der Messung; fehlt er, steht „Kein aktueller Messwert“. Hier
lässt sich ein Pegel als maßgeblich festlegen (siehe Abläufe).

„Hochwasser-Meldeklassen (LHP)“ zeigt die Pegel der Hochwasserzentralen der Länder mit ihrer
amtlichen Meldeklasse: „kein Hochwasser“, „kleines“, „mittleres“, „großes“ und „sehr großes
Hochwasser“, dazu „ohne Meldeklassen“ und „keine Daten“. Farbe und Größe des Punkts folgen der
Klasse, die Legende steht unter der Zeile. Einen Wasserstand liefert diese Quelle nicht; dafür
steht die Ebene „Pegel / Hochwasser“ daneben.

### Umwelt

„Luftqualität (UBA)“ zeigt die Messstationen des Umweltbundesamts mit ihrem jüngsten
Luftqualitätsindex: „sehr gut“, „gut“, „mäßig“, „schlecht“, „sehr schlecht“. Die Auswahl nennt den
„Leitschadstoff“, die Messwerte von NO₂, O₃, PM10, PM2,5 und SO₂, soweit gemessen,
„Messzeitpunkt“, Ort und Art der Station; fehlen Werte, steht „Unvollständige Datenbasis“. Die
Quelle meldet mit rund zwei Stunden Verzug; das gilt nicht als veraltet. Zwischen den Stationen
sagt die Ebene nichts.

„Strahlung / ODL (BfS)“ zeigt die ortsfesten Sonden des Bundesamts für Strahlenschutz mit der
Ortsdosisleistung der letzten Stunde, eingestuft als „unauffällig“, „erhöht“ oder „stark erhöht“.
Die Stufen sind eine Einteilung der App, keine amtliche Bewertung: Kennt die Sonde ihren
Grundpegel, gilt über dem 1,5-Fachen „erhöht“ und über dem 3-Fachen „stark erhöht“, sonst der
natürliche Bereich von 0,05 bis 0,2 µSv/h. Regen kann die Werte kurzzeitig bis aufs Dreifache
heben; die Auswahl sagt das unter dem Wert. Sie nennt außerdem „Messende“, „Grundpegel“ und
„Faktor“, soweit bekannt. Messungen von Einsatzkräften zeigt die Ebene nicht.

### Verkehr und Infrastruktur

„Autobahn-Lage (BAB)“ zeigt Baustellen, Sperrungen und Verkehrsmeldungen an Bundesautobahnen. Eine
Verkehrsmeldung nennt oben, was los ist, etwa „Stau · +17 min Reisezeitverlust“. „Lkw-Parkplätze
(BAB)“ zeigt die Rastanlagen mit ihren Pkw- und Lkw-Stellplätzen und der Ausstattung, nützlich bei
der Suche nach einem Bereitstellungsraum an der Autobahn. Wie voll eine Anlage gerade ist, weiß die
Quelle nicht. Beide Ebenen holen ihre Daten nach dem Einschalten erst im Hintergrund und zeigen bis
dahin „offline“, meist eine halbe Minute, sind beide zugleich an, bis zu einer Minute. Eine
Webcam zeigt ihr Standbild direkt vom Betreiber; bietet er es nur über `http://` an, steht statt
des Bildes „Standbild nur über http verfügbar“ und der Knopf „Bild öffnen“, der es in einem eigenen
Fenster zeigt.

„KRITIS / sensible Objekte“ zeigt Einrichtungen aus OpenStreetMap, die bei einer Lage zählen:
Krankenhaus, Pflegeeinrichtung, Schule / Kita, Wasserversorgung, Umspannwerk, Feuerwehr und
Polizei. Der Server liest dafür einmal in der Woche einen Auszug von OpenStreetMap; die Daten sind
nicht amtlich und nicht vollständig. Viele Objekte nah beieinander stehen als Bündel mit Zahl,
das sich beim Heranzoomen auflöst. Die Auswahl nennt die Art, „Adresse“, „Betreiber“, „Telefon“,
„Web“ und bei Krankenhäusern die „Notaufnahme“, soweit OpenStreetMap sie kennt. Ist der Auszug auf dem
Server nicht eingeschaltet, bleibt die Ebene leer.

„Energieanlagen“ zeigt Kraftwerke und andere Erzeugungsanlagen aus OpenStreetMap und dem
Marktstammdatenregister; aus dem Register nur Anlagen über 10 MW. Die Auswahl nennt
„Anlagenart“, „Leistung“, „Betreiber“, „Betriebsstatus“ und „Herkunft“, bei Anlagen aus dem
Register die „MaStR-Nummer“ mit Verweis auf den Eintrag und die Lizenz. Fasst ein Punkt mehrere
Einheiten zusammen, nennt „MaStR-Einheiten“ ihre Zahl; die Leistung ist dann die Summe.

### Satellitenauswertung

„Satellitenauswertung (Copernicus EMS)“ zeigt die Karten des europäischen Notfalldienstes, wo er
für eine Großschadenslage aktiviert wurde: betroffene Flächen, Wassertiefe und Schäden an Gebäuden
und Straßen, gestrichelt umrandet das ausgewertete Gebiet. Außerhalb dieses Umrisses hat niemand
ausgewertet; eine leere Fläche dort heißt nicht „trocken“. Unter der Zeile stehen die Aktivierungen
im Ausschnitt mit ihrer Aufnahmezeit, denn ein Satellitenbild ist Stunden bis Tage alt. Gezeigt
werden laufende und in den letzten 30 Tagen geänderte Aktivierungen; „Ältere Aktivierungen“
blendet frühere ein, bis die Seite neu lädt. Von den Aktivierungen vor 2023 zeigt sie
ausgewählte, etwa das Hochwasser im Ahrtal 2021; für sie steht statt der Aufnahmezeit die
Lieferzeit da, denn diese Daten nennen keine Aufnahme.

„Copernicus-Satellitenbilder“ legt das Satellitenbild unter diese Flächen, aus dem der Dienst sie
ausgewertet hat, und unter alle anderen Fachebenen. So lässt sich prüfen, ob eine Fläche wirklich
Wasser ist und wie eine Straße aussieht. Gezeigt wird nur das Bild zu den Flächen, die gerade zu
sehen sind; Radaraufnahmen haben keins. Unter der Zeile stehen je Bild Aktivierung, Gebiet, Sensor
und Aufnahmezeit, bei einer Aufnahme älter als 24 Stunden mit „Satellitenaufnahme vom …“ in
Warnfarbe. Der Regler „Deckkraft“ blendet das Bild ab, damit Karte und Flächen durchscheinen; er
steht nach dem Neuladen wieder auf 80 %. „Nicht darstellbar“ heißt: Das Bild liegt in einer
Projektion vor, die die Karte nicht lagerichtig zeigen kann. „Ältere Aktivierungen“ gilt für beide
Copernicus-Ebenen und steht an der Zeile der Auswertung; ist sie aus, an der Zeile der Bilder. Die
Bilder lädt der Server; einmal angesehene Kacheln zeigt er weiter, wenn die Quelle ausfällt.

### Rechte und ohne Netz

Fachebenen ein- und ausschalten und ihre Objekte ansehen kann jede Person, die die Lagekarte sieht.
Einen Pegel festlegen braucht das Schreibrecht im Einsatz (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)), die Wahl der Fachebenen für alle zu speichern ebenso.

Die Daten holt der Server aus dem Internet. Hat der Server kein Internet, stehen die Ebenen auf
„offline“, sobald die gehaltenen Stände abgelaufen sind. Die App hält die Fachebenen nicht für
die Arbeit ohne Netz vor: Nach einem Neuladen ohne Netz fehlen sie (Kapitel
[Arbeiten ohne Netz](ohne-netz.md)).
