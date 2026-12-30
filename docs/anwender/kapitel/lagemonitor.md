---
titel: Lagemonitor
gruppen: [geraete]
reihenfolge: 770
quellen: [frontend/src/geraet/LagemonitorPage.tsx, frontend/src/geraet/useGeraetAbmelden.ts, frontend/src/components/KachelGrenze.tsx, frontend/src/live/liveVerbindung.ts, frontend/src/lage/alarmAusMonitor.ts, frontend/src/lage/alarmZeile.ts, crates/lifeline-einsatz/src/live/mod.rs, frontend/src/pages/lage-dashboard/lageVerdichtung.ts, frontend/src/geraet/LagemonitorKarte.tsx, frontend/src/geraet/lagemonitorFlaechen.ts, frontend/src/geraet/monitorZeichen.ts, frontend/src/geraet/GeraeteLayout.tsx, crates/lifeline-fachmodule/src/lagemonitor.rs, crates/lifeline-fachmodule/src/einsatz/ausfall.rs, crates/lifeline-fachmodule/src/einsatz/zaehler.rs, crates/lifeline-einsatz/src/meldung/repo.rs, crates/lifeline-fuehrung/src/geraet/mod.rs, crates/lifeline-fuehrung/src/programmpunkt/repo.rs, frontend/src/geraet/LagemonitorLivebild.tsx, frontend/src/pages/lagekarte/DrohnenQuelle.tsx, src/routes/drohne.rs, frontend/src/einsatz/modulRegistry.ts, frontend/src/api/queryKeys.ts, frontend/src/geraet/KopplungBeendetPage.tsx]
---

## Überblick

Der **Lagemonitor** ist ein Großbildschirm in der Führungsstelle, etwa im Führungsraum oder
Führungsfahrzeug. Er zeigt das Lagebild des Einsatzes verdichtet in festen Kacheln: die Lagekarte mit der Zeile „Handlungsbedarf“
darüber, daneben die offenen Sofortmeldungen, die nächsten Programmpunkte der Veranstaltung, die
Betroffenen, die Kräfte und die Belegung der Unfallhilfsstellen, unten eine Statusleiste. Er zeigt
**keine Namen von Personen** und keinen Meldungstext, spielt keinen Ton und wird nicht bedient: Antippen und
Ziehen auf den Kacheln bleiben ohne Wirkung.

Den Monitor koppelt die Einsatzverwaltung mit der Ansicht „Lagemonitor“ (siehe
[Geräte koppeln](geraete-koppeln.md)). Gekoppelt wird wie bei jedem Gerät (siehe
[Gerät bedienen](geraet-bedienen.md)).
Eine eigene Anzeige außerhalb der App liest das Lagebild als Anbindung, ohne Kopplung (siehe
[Externe Lagemonitore](externe-lagemonitore.md)).
Steht der Fernseher am Rechner eines Führungsplatzes, zeigt die **Wand** denselben Inhalt in einem
Fenster der eigenen Anmeldung, ohne Kopplung (siehe [Mehrere Bildschirme](mehrere-bildschirme.md)).

## Abläufe

### Anzeige starten

1. Den Monitor koppeln. Er öffnet das Großbild mit dem Knopf „Anzeige starten“.
2. „Anzeige starten“ wählen. Der Monitor wechselt in den Vollbildmodus und hält den Bildschirm
   wach.

   ![Lagemonitor mit der Zeile „Handlungsbedarf“ über der Lagekarte samt beschrifteten Gefahrengebieten, Abschnittsfläche und Unfallhilfsstelle, darunter die Kachel Meldungen mit einer offenen Sofortmeldung, rechts die Kacheln Betroffene, Kräfte und Belegung der Unfallhilfsstellen mit „0/5“ und „8 wartend“, unten die Statusleiste](../bilder/lagemonitor/lagemonitor.png)

Kann der Browser den Bildschirm nicht wach halten, steht über der Statusleiste: „Dieser Browser
kann den Bildschirm nicht wach halten: bitte den Bildschirmschoner am Gerät abschalten.“

### Lagebild lesen

1. Die Zeile „Handlungsbedarf“ über der Lagekarte nennt dasselbe wie im Überblick und im Lagebild,
   in derselben Folge (Kapitel [Überblick](ueberblick.md)): offene Sofortmeldungen,
   überfällige Bestätigungen, Vermisste, kritische Abschnitte mit Namen, Einheiten mit
   überfälliger Rückmeldung mit Namen, Einheiten mit Ausfall und überfällige Aufträge in Rot,
   ungesichtete dringende Meldungen, fällige Erinnerungen, überfällige Nachforderungen und
   Einheiten mit „zu lang“ oder „Ruhe zu kurz“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md))
   in Gelb. Die Einheiten stehen in der Reihenfolge der Einheitenliste, Personennamen nennt der
   Monitor nie.
   Was nicht in die Zeile passt, steht als „+…“.
2. „Betroffene“ zählt gesamt, Patienten und vermisst, darunter die Sichtungskategorien SK I bis
   SK IV und „ungesichtet“. Patienten und Sichtungskategorien zählen nur, wer noch in Versorgung
   oder unterwegs ist; übergebene, entlassene und abgeschlossene Patienten zählen nur in
   „gesamt“. Ist am Einsatz die Reihe „Sanitätsdienst“ gewählt (Kapitel [Lagebild](lagebild.md)),
   steht dort „Hilfeleistungen“: Kontakte, letzte Stunde und vermisst, darunter in Versorgung,
   Transporte und SK I.
3. „Kräfte“ zählt Einheiten und die Stärke F/UF/M//Σ; Σ ist das Personal im Einsatz. Oben rechts
   steht, wie viele Kräfte an aktiven Unfallhilfsstellen arbeiten, gezählt wie im Lagebild. Ist
   die Stärke länger als zwölf Zeichen (etwa „3/15/120//138“), steht die Zahl der Einheiten oben
   rechts mit dabei, und die Stärke hat die Zeile für sich.
4. „Belegung der Unfallhilfsstellen“ nennt je UHS belegte Plätze und Plätze, etwa „3/5“, bis zu
   sechs; der Rest steht oben in der Kachel als „+… weitere“. Wer in der UHS ist, aber keinen
   Platz hat oder im Wartebereich steht, zählt wie auf der Seite der Hilfsstelle als wartend und
   steht darunter, etwa „8 wartend“. Hat eine UHS keine Plätze, ist die große Zahl die der Wartenden. Überbelegte
   UHS (mehr Personen auf Plätzen als Plätze) stehen zuerst, rot hinterlegt, und oben in der
   Kachel steht, wie viele es sind, etwa „1 überbelegt“. Danach folgen die UHS mit den meisten
   Personen. Eine volle UHS („5/5“) gilt nicht als überbelegt, auch nicht mit Wartenden.
5. Die Lagekarte zeigt den Einsatzort, jede verortete UHS mit belegten Plätzen, Plätzen und
   Wartenden (überbelegt rot), die Gefahrenzonen und die gezeichneten Flächen der Einsatzabschnitte mit ihrer
   Kurzbezeichnung, ohne Kurzbezeichnung mit ihrem Namen. Ein Gefahrengebiet trägt den Namen
   seines Gebiets und die höchste Warnstufe der Gefahrenmatrix, etwa „Hangrutsch Kirchberg ·
   hoch“, und ist in deren Farbe gefärbt wie auf der [Lagekarte](lagekarte.md); solange niemand
   die Beurteilung bestätigt hat, steht dahinter „unbestätigt“ (Kapitel
   [Gefahren](gefahren.md)). Ist in der Matrix noch keine Gefahr gesetzt, steht dort „keine
   Stufe“, und die Fläche ist vorsichtshalber rot. Ein langer Name bricht in der Beschriftung um.
   Absperrungen und Sperrgebiete tragen nur ihre Art, etwa „Absperrbereich“. Dazu zeigt die
   Karte die taktischen Zeichen der Lagekarte, doppelt so groß wie dort und ohne ihren Namen.
   Liegen Beschriftungen eng beieinander, rücken sie auseinander, statt sich zu überdecken: Die
   Beschriftung einer UHS bleibt an ihrem Ort, die der Flächen weicht aus. Der Punkt des
   Einsatzorts bleibt immer frei, die taktischen Zeichen bleiben frei, solange Platz ist.
6. „Meldungen“ unter der Karte zählt die „Sofortmeldungen offen“, die noch niemand bestätigt
   hat.
7. „Ablauf“ neben „Meldungen“ nennt die nächsten drei Programmpunkte aus den
   [Einsatzdaten](einsatzdaten.md): oben Uhrzeit und Abstand, etwa „in 1 h 30 min“, darunter
   die Bezeichnung über die ganze Breite der Kachel.
   Ein Punkt fällt mit seiner Uhrzeit heraus; steht keiner mehr an, fehlt die Kachel.
   Zeigt der Monitor das Livebild (nächster Abschnitt), nennt „Ablauf“ nur den nächsten Punkt
   und darunter, wie viele noch folgen, etwa „+2 weitere“.
8. Steigt die Zahl der offenen Sofortmeldungen oder die Zahl in SK I, ist sie eine Minute lang
   farbig hinterlegt, und oben in der Kachel steht „Neue Sofortmeldung“ bzw. „Neu in SK I“.
9. Die Statusleiste nennt Einsatz, Gerät, Verbindung („live“, „verbinde …“, „getrennt“), den
   Stand der Daten mit Alter und die Uhr. Kommt 45 Sekunden lang nichts über die Leitung, steht
   dort „verbinde …“, und der Monitor baut die Verbindung neu auf. Bei einer Übung steht vor dem Einsatz die violette
   Marke „ÜBUNG“; „Einsatzart nicht geladen“ heißt, dass der Einsatz gerade nicht abrufbar ist.

### Livebild der Drohne einschalten

Für die Einsatzverwaltung: Ist am Einsatz eine Drohnenquelle zugeschaltet, kann der Monitor ihr
Livebild zeigen. Vorgabe ist aus: Personen im Bild wären auf dem Großbild für alle im Raum
sichtbar.

1. Auf der [Lagekarte](lagekarte.md) in den Ebenen unter „Fachebenen“ die Gruppe „Drohne“
   ansehen. Unter der zugeschalteten Quelle steht der Schalter „Livebild auf dem Lagemonitor“.
   Alle anderen sehen statt des Schalters nur, was gilt.
2. Den Schalter einschalten. Darunter steht „Das Großbild zeigt das Livebild; Personen im Bild
   sind dort sichtbar.“ Das Einsatztagebuch hält fest: „Livebild auf dem Lagemonitor
   eingeschaltet“.

   ![Ebenen der Lagekarte mit der Gruppe Drohne: die zugeschaltete Quelle „Suchlage Staffel Nord“, darunter der eingeschaltete Schalter „Livebild auf dem Lagemonitor“ mit dem Hinweis, dass Personen im Bild auf dem Großbild sichtbar sind](../bilder/lagemonitor/livebild-schalter.png)

### Livebild lesen

1. Mit dem nächsten Abruf nach dem Einschalten, spätestens nach 30 Sekunden, steht unter der
   Lagekarte links die Kachel „Livebild“, rechts daneben „Meldungen“ über „Ablauf“. Die Karte gibt dafür Höhe ab.

   ![Lagemonitor mit der Kachel Livebild unter der Lagekarte, ohne laufenden Stream mit „Kein Livebild“ und oben rechts dem Stand, rechts daneben die Kachel Meldungen mit zwei offenen Sofortmeldungen](../bilder/lagemonitor/livebild.png)

2. Oben rechts in der Kachel steht der Stand der Drohnenlage; ist er älter als zwei Minuten,
   ist er hervorgehoben.
3. Das Bild läuft stumm und ohne Bedienelemente. Kommt kein Stream an, bleibt die Kachel stehen
   und zeigt „Kein Livebild“, ohne Alarmfarbe und ohne Eintrag in „Handlungsbedarf“; der Monitor
   versucht es von selbst erneut.

Ausschalten nimmt die Kachel mit dem nächsten Abruf weg, und der Monitor erreicht das Bild sofort
nicht mehr. Ist die Lagekarte im Einsatz ausgeblendet, zeigt der Monitor auch kein Livebild.

### Gerätemenü öffnen

1. Drei Sekunden lang auf die Statusleiste drücken. Das Gerätemenü öffnet sich.

   ![Gerätemenü des Lagemonitors mit „Vollbild“, „Neu laden“, „Tag“, „Dämmerung“, „Gerät“, den Helligkeitsstufen, „Gerät abmelden …“ und „Schließen“](../bilder/lagemonitor/geraetemenue.png)

2. „Vollbild“ oder „Neu laden“ wählen, das Licht („Tag“, „Dämmerung“, „Gerät“) oder eine
   Helligkeit von 100 % bis 20 % einstellen.
3. „Schließen“ wählen. Ohne Bedienung schließt das Menü nach 30 Sekunden von selbst.

### Monitor abmelden

1. Im Gerätemenü „Gerät abmelden …“ wählen. Das Menü fragt zurück: „Gerät abmelden?“

   ![Rückfrage „Gerät abmelden?“ im Gerätemenü des Lagemonitors mit dem Hinweis „Der Monitor verlässt den Einsatz. Erneut koppeln nur mit neuem Code.“ und den Knöpfen „Abbrechen“ und „Abmelden“](../bilder/lagemonitor/abmelden.png)

2. „Abmelden“ wählen. Der Monitor verlässt den Einsatz und zeigt „Gerät koppeln“.
   „Abbrechen“ führt zurück ins Gerätemenü, ohne etwas zu ändern.

## Hintergrund

### Aktualität

Der Monitor holt das Lagebild alle 30 Sekunden neu; eine neue Sofortmeldung meldet der Server ihm
sofort, ohne Inhalt, und er holt das Lagebild dann gleich. Ist der Stand älter als zwei Minuten, steht
in der Statusleiste hervorgehoben „Veraltet · Stand …“. Dann zuerst die Verbindung prüfen; „Neu
laden“ im Gerätemenü baut die Seite neu auf.

Anders als die übrigen gekoppelten Geräte hält der Monitor nichts für die Arbeit ohne Netz: Er
steht unbeaufsichtigt und meist ohne Bildschirmsperre. Startet er ohne Netz, zeigt er „Keine
Verbindung“ und prüft selbst, sobald das Netz zurück ist (siehe [Arbeiten ohne Netz](ohne-netz.md)).

Kann eine einzelne Kachel nicht angezeigt werden, steht an ihrer Stelle „Diese Kachel konnte
nicht angezeigt werden.“ Die übrigen Kacheln zeigen weiter die Lage. Der Fehler geht als Bericht an
den Server, und mit dem nächsten Abruf versucht der Monitor die Kachel von selbst erneut.

### Offene Sofortmeldungen und neue Dringlichkeit

Als Sofortmeldung zählt eine Meldung der Art „Sofortmeldung“ oder mit der Priorität „Sofort“.
Offen bleibt sie, bis sie bestätigt oder erledigt ist (siehe [Meldungen](meldungen.md)). Der
Monitor erhält nur die Zahl, weder Text noch Absender oder Empfänger.

Ob eine Zahl gestiegen ist, vergleicht der Monitor mit seinem letzten Stand. Eine neue
Sofortmeldung erscheint nach wenigen Sekunden, ohne Verbindung spätestens mit dem nächsten Abruf. Der
erste Stand nach dem Start oder nach „Neu laden“ wird nicht hervorgehoben, eine sinkende oder
gleichbleibende Zahl nie. Die Hervorhebung blinkt nicht und klingt nicht; fällt die Zahl auf
null, endet sie vorzeitig.

### Was der Monitor zeigt und was nicht

Der Monitor zeigt nur Zahlen, die Karte, die Bezeichnungen der nächsten Programmpunkte, in der
Zeile „Handlungsbedarf“ die Namen von Einheiten und Abschnitten und, nur wenn die Einsatzverwaltung es
eingeschaltet hat, das Livebild der Drohne, keine Personendaten und keine Namen von
Personen, keine Texte von Meldungen, Aufträgen oder Erinnerungen. Ist ein Modul im Einsatz
ausgeblendet, fehlt seine Angabe in „Handlungsbedarf“ wie im Überblick, ohne dass der Monitor „Stand
unvollständig“ meldet, und mit ihr die Kachel des Moduls: „Betroffene“ bzw. „Hilfeleistungen“
ohne das Modul „Betroffene“, „Meldungen“ ohne Meldungen, „Kräfte“ ohne Personal oder ohne Einheiten,
„Belegung der Unfallhilfsstellen“ samt „an UHS“ und den UHS auf der Karte ohne
Unfallhilfsstellen. Die übrigen Kacheln nehmen den Platz; „Ablauf“ bleibt. Ein Programmpunkt löst am Monitor keinen Alarm aus und wird nicht
hervorgehoben. Er schreibt
nichts: Er ist ein reiner Beobachter des Einsatzes. Hat der Einsatz keinen verorteten Einsatzort,
keine verortete UHS (ist das Modul Unfallhilfsstellen ausgeblendet, zählen seine UHS nicht), kein
taktisches Zeichen und keine Fläche, zeigt die Kartenkachel „Kein Einsatzort verortet“.
Kann der Browser des Monitors keine Karte zeichnen (Voraussetzung wie bei der
[Lagekarte](lagekarte.md)), steht in der Kartenkachel „Karte auf diesem Gerät nicht darstellbar“;
alle übrigen Kacheln und die Statusleiste laufen weiter.

Die Karte zeigt nur Einsatzort, verortete UHS, Gefahrenzonen, die Flächen der Abschnitte und die
taktischen Zeichen der Lagekarte ohne ihren Namen; Zeichen, die nur in einer eigenen
Kartenansicht stehen, fehlen, und ist die Lagekarte im Einsatz ausgeblendet, zeigt der Monitor
keine Zeichen. Es fehlen Einheiten, Evakuierungsbezirke, freie Skizzen und Fremdebenen; das sagt die Zeile
„Karte ohne Einheiten, Skizzen, Evakuierungsbezirke und Fremdebenen“ unter der Karte. Außerdem
fehlen Beschriftung und Notiz der Gefahrenzonen sowie Leitung und Bemerkung der Abschnitte:
Freitexte können Personen nennen.
Ein Gefahrengebiet trägt deshalb den Namen seines Gefahrengebiets, nicht die Beschriftung der
gezeichneten Fläche; wer die Beurteilung bestätigt hat, erfährt der Monitor nicht. Gehören
mehrere Flächen zu einem Gefahrengebiet, trägt jede die Beschriftung. Gefahrenzonen erscheinen
unabhängig von der Kartenansicht, in der sie gezeichnet wurden.

### Ende der Kopplung

Wie jedes gekoppelte Gerät verliert der Monitor seinen Zugriff mit dem Widerruf, dem Ablauf der
Kopplung oder dem Abschluss des Einsatzes und zeigt dann „Kopplung beendet“. Für einen
Dauerbetrieb über 24 Stunden verlängert die Einsatzverwaltung die Kopplung rechtzeitig (siehe
[Geräte koppeln](geraete-koppeln.md)).

„Gerät abmelden …“ beendet nur die Anmeldung des Monitors; die Kopplung bleibt in der Liste der
Einsatzverwaltung stehen, bis sie abläuft oder widerrufen wird. Zurück kommt der Monitor nur mit
einem neuen Code (siehe [Gerät bedienen](geraet-bedienen.md)).
