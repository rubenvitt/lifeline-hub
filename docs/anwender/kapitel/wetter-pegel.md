---
titel: Wetter und Pegel
gruppen: [fuehrung]
reihenfolge: 440
quellen: [frontend/src/pages/WetterPegelPage.tsx, frontend/src/wetter/PegelPaneel.tsx, frontend/src/wetter/WetterPaneele.tsx, frontend/src/wetter/VorhersageTabelle.tsx, frontend/src/wetter/vorhersageBloecke.ts, frontend/src/wetter/Verlaufslinie.tsx, frontend/src/wetter/kennwerte.ts, frontend/src/wetter/wetterText.ts, frontend/src/theme/statusFarben.ts, frontend/src/wetter/wetterStand.ts, frontend/src/wetter/unwetter.ts, frontend/src/wetter/kopfWarnung.ts, frontend/src/wetter/useUnwetterHinweis.ts, frontend/src/wetter/UnwetterHinweis.tsx, frontend/src/einsatz/AlarmZentrale.tsx, frontend/src/alarm/useBenachrichtigungsEinstellungen.ts, frontend/src/pages/einstellungen/EinsatzPegel.tsx, frontend/src/pages/einstellungen/PegelPrognoseModal.tsx, frontend/src/pegel/pegelKennzahl.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, frontend/src/druck/einsatzakte/WetterwarnungsListe.tsx]
---

## Überblick

„Wetter & Pegel“ zeigt, was von außen auf den Einsatz wirkt, das Kommende zuerst: die amtlichen
Warnungen des Deutschen Wetterdienstes, die Vorhersage für 24 Stunden, in einer Hochwasserlage
die Wasserstände der maßgeblichen Pegel mit Verlauf und Prognose und zuletzt die aktuellen
Wetterbedingungen am Einsatzort. Welche Pegel maßgeblich sind, legt die Führung in den Einstellungen des Einsatzes fest.
Eine neue Unwetterwarnung meldet die App von selbst als Alarm.

## Abläufe

### Wetter und Pegel ansehen

1. Im Bereich „Lage“ „Wetter & Pegel“ öffnen.
2. Oben „Amtliche Warnungen“ lesen: unter „Gilt jetzt“ die laufenden, unter „Angekündigt“ die
   kommenden, darunter unter „Abgelaufen“ die, deren Ende inzwischen verstrichen ist.
3. Darunter „Vorhersage 24 h“ lesen. Jede Zeile fasst drei Stunden zusammen („19–22“):
   Temperatur, Regen, Regenwahrscheinlichkeit, Wind mit Richtung und die stärkste Böe; die
   Einheit steht im Spaltenkopf. Erreicht ein Wert ein Warnkriterium des Deutschen
   Wetterdienstes, steht es als Marke in der Zeile („Sturmböen“, „Heftiger Starkregen“), auf
   schmalen Bildschirmen (Tablet hochkant, Handy) in einer eigenen Zeile direkt darunter. Die
   letzte Zeile nennt die Regensumme und die stärkste Böe des ganzen Zeitraums.

   ![Seite „Wetter & Pegel“ mit zwei amtlichen Warnungen und der Vorhersage als Tabelle, darin die Marken „Heftiger Starkregen“, „Sturmböen“ und „Windböen“](../bilder/wetter-pegel/wetter-pegel.png)

4. Ist ein maßgeblicher Pegel festgelegt, folgt das Paneel „Pegel“, darunter „Aktuelle
   Bedingungen“ (Messung der nächsten Station). Ohne festgelegten Pegel folgen die aktuellen
   Bedingungen direkt auf die Vorhersage, und ganz unten steht die Zeile „Pegel“ mit „kein Pegel
   festgelegt“.
5. Um die maßgeblichen Pegel zu ändern, „Pegel festlegen“ im Seitenkopf wählen (auf dem Handy
   unter „Weitere“) oder in der Zeile „Pegel“ „Zu Einstellungen › Pegel“. Es öffnen sich die
   Einstellungen des Einsatzes bei „Pegel“.

### Den Verlauf eines Pegels lesen

1. Im Paneel „Pegel“ die Station suchen. Links stehen der Wasserstand, der Trend („steigend“,
   „gleichbleibend“), die Zeit der Messung und eine erfasste Prognose.
2. Rechts den Verlauf der letzten 24 Stunden lesen: Die waagerechten Linien tragen die Höhe in
   Metern, die untere Achse die Uhrzeit in Schritten von sechs Stunden. Der Tageswechsel ist
   eine senkrechte Linie mit dem Tag.

   ![Paneel „Pegel“ mit zwei Stationen, je Wasserstand, Trend und Verlauf über 24 Stunden mit Höhenlinien, Zeitachse, der Prognose als gestrichelter Linie und den Kennwerten der Station](../bilder/wetter-pegel/pegel-verlauf.png)

3. Eine erfasste Prognose steht als gestrichelte Linie mit ihrem Wert im Verlauf.
4. Führt die Station Kennwerte, stehen sie als Bezug am Verlauf: „Mittleres Niedrigwasser“,
   „Mittelwasser“ und „Mittleres Hochwasser“ mit ihrem Wert. Ein Kennwert in der Höhe des
   Verlaufs ist eine durchgezogene Linie; liegt er darüber oder darunter, steht er über dem
   Verlauf mit ▲ oder darunter mit ▼.

### Eine Warnung im Wortlaut lesen

1. Im Paneel „Amtliche Warnungen“ die Warnung suchen. Unter „Gilt jetzt“ stehen die laufenden,
   unter „Angekündigt“ die kommenden, je mit Stufe, Ereignis und Zeitraum, unter „Abgelaufen“
   die verstrichenen.
2. „Beschreibung und Handlungsempfehlung“ wählen. Es erscheinen die Überschrift des Deutschen
   Wetterdienstes, die Beschreibung und die Handlungsempfehlung.

   ![Warnung „Dauerregen“ mit Beschreibung und Handlungsempfehlung, darunter eine angekündigte Unwetterwarnung](../bilder/wetter-pegel/warnung-offen.png)

3. Zum Schließen „Beschreibung ausblenden“ wählen.

### Auf eine Unwetterwarnung reagieren

1. Erscheint in der Alarmzone unter der Kopfzeile (auf dem Handy in der Leiste unten) der Alarm
   „Unwetterwarnung“ mit Ereignis und Zeitraum, „Öffnen“ wählen.

   ![Alarm „Unwetterwarnung“ zu Heftigem Starkregen in der Alarmzone mit dem Knopf „Öffnen“](../bilder/wetter-pegel/unwetter-hinweis.png)

2. „Wetter & Pegel“ öffnet sich; die Warnung steht unter „Amtliche Warnungen“.

### Maßgebliche Pegel festlegen

1. In den Einstellungen des Einsatzes „Pegel“ öffnen. Unter „Maßgebliche Pegel“ stehen die
   festgelegten Stationen; der erste ist der „Leitpegel“.

   ![Paneel „Maßgebliche Pegel“ mit zwei Stationen, dem Leitpegel MUSTERSTADT und dem Feld „Station wählen“](../bilder/wetter-pegel/pegel-festlegen.png)

2. Unter „Station wählen“ nach Name, Gewässer oder Flusskilometer suchen und die Station wählen.
3. „Hinzufügen“ wählen. Die App meldet „Pegel gespeichert“; die Station steht am Ende der Liste.

### Eine Prognose erfassen

1. In den Einstellungen bei „Pegel“ das Menü der Station öffnen und „Prognose erfassen …“ wählen.
2. Liefert PEGELONLINE für die Station eine Vorhersage, steht ihr höchster Wert oben im Dialog.
   „Übernehmen“ trägt ihn ein.

   ![Dialog „Prognose — MUSTERSTADT“ mit übernommener PEGELONLINE-Vorhersage, Höchststand und Zeitpunkt](../bilder/wetter-pegel/pegel-prognose.png)

3. „Erwarteter Höchststand (m)“ und „Zeitpunkt“ prüfen oder selbst eintragen. Den Höchststand
   mit Komma oder Punkt eingeben, beides gilt: „7,10“ und „7.10“ sind 7,10 m.
4. „Speichern“ wählen. Die App meldet „Prognose gespeichert“; die Zeile nennt die Prognose.

## Hintergrund

### Das Kommende zuerst

Was gerade ist, sieht die Einsatzkraft vor Ort selbst; für die Führung zählt, was kommt. Deshalb
stehen die amtlichen Warnungen und die Vorhersage oben und die aktuellen Bedingungen unten. Wetter
betrifft fast jede Lage, auch den Schutz der Einsatzkräfte und Großveranstaltungen; ein Pegel ist
nur in einer Hochwasserlage die führende Größe. Der Pegel steht deshalb nur dann über den
aktuellen Bedingungen, wenn die Führung einen maßgeblichen Pegel festgelegt hat. Dieselbe
Festlegung belegt im Lagebild den ersten Platz der Kennzahlen (Kapitel [Lagebild](lagebild.md))
und entscheidet, ob die Übernahme „Aus dem Lagebild übernehmen“ im Lagevortrag einen Teil „Pegel“
enthält (Kapitel [Lageberichte](lageberichte.md)). Wird ein Pegel festgelegt, während die Seite
offen ist, bleibt die Reihenfolge stehen, und der Pegel erscheint ganz unten; beim nächsten Öffnen
steht er über den aktuellen Bedingungen.

### Pegel und Prognose

- Höchstens fünf Pegel sind maßgeblich; danach meldet die Liste „Maximum erreicht“.
- Das Menü jeder Zeile („Aktionen zu Pegel …“) ordnet mit „Nach oben“ und „Nach unten“ um und
  nimmt eine Station mit „Entfernen“ aus der Liste.
- Der **Leitpegel** steht im Lagebild als erste Kennzahl (Kapitel [Lagebild](lagebild.md)) und im
  Überblick an der Warnstufe.
- Die Prognose ist eine Angabe der Führung: Die App setzt die Vorhersage von PEGELONLINE nie von
  selbst ein, sie bietet sie nur zum Übernehmen an. Der erwartete Höchststand erscheint im
  Überblick unter „Nächste Marken“, bis sein Zeitpunkt verstrichen ist.
- Eine verstrichene Prognose steht als „abgelaufen“ da, bis sie geändert oder gelöscht wird
  („Prognose ändern …“, „Prognose löschen“ im Menü der Station). Ein Löschen lässt sich über die
  Meldung rückgängig machen; „Entfernen“ fragt nicht nach, die Station lässt sich wieder
  hinzufügen.
- Die **Kennwerte** stammen von PEGELONLINE: Mittelwerte der Niedrigwasser-, Tages- und
  Hochwasserstände einer Jahresreihe an dieser Station. Sie sagen, ob ein Stand für diese Stelle
  niedrig, gewöhnlich oder hoch ist. Sie sind keine Meldestufen; die amtlichen Meldeklassen
  der Länder zeigt die Fachebene „Hochwasser-Meldeklassen (LHP)“ (Kapitel
  [Fachebenen](fachebenen.md)). Rund die Hälfte der Stationen führt Kennwerte, an den
  übrigen bleibt der Verlauf ohne Bezug. Der Verlauf wird nicht gestreckt, damit ein Kennwert ins
  Bild passt; sonst sähe ein Anstieg um wenige Zentimeter flach aus.
- Ist PEGELONLINE nicht erreichbar, sagt ein Hinweis das; die festgelegte Liste bleibt bedienbar,
  nur das Hinzufügen wartet.

### Wetter

- Das Wetter gilt für den Einsatzort. Ist er nicht verortet, steht einmal über den Paneelen
  „Einsatzort nicht verortet“ mit dem Knopf „Einsatzort in den Einsatzdaten verorten“; Warnungen,
  Vorhersage und aktuelle Bedingungen sagen dann nur „ohne Einsatzort“.
- „Vorhersage 24 h“ beginnt mit der laufenden Stunde und fasst je Zeile drei Stunden zusammen:
  die Temperatur zu Beginn, der Regen als Summe, die Regenwahrscheinlichkeit und die Böen als
  höchster Stundenwert, der Wind aus der ersten Stunde. Fehlt der Quelle ein Stundenwert, steht
  ein Strich statt einer Teilsumme. Reicht ein älterer Stand nicht mehr für 24 Stunden, zeigt die
  Tabelle weniger Zeilen; die letzte Zeile nennt die Stunden, die sie zusammenfasst („18 h“).
- Die Balken hinter Regen und Böen haben eine feste Skala (voll bei 40 mm in drei Stunden und bei
  120 km/h): dieselbe Länge bedeutet an jedem Tag dasselbe. Sie bewerten nichts.
- Eine Marke in der Vorhersage („Windböen“, „Starkregen“, „Frost“) sagt: ein Stundenwert erreicht
  ein Warnkriterium des Deutschen Wetterdienstes. Sie ist keine amtliche Warnung und löst keinen
  Alarm aus; der Satz unter der Tabelle sagt das auch. Amtliche Warnungen stehen nur im Paneel
  „Amtliche Warnungen“.
- Eine Warnung nennt ihren Zeitraum. Reicht er über den heutigen Tag hinaus, tragen Beginn und
  Ende den Tag.
- Eine Warnung, die während des Einsatzes galt, fällt nach ihrem Ende nicht weg: sie steht unter
  „Abgelaufen“, die zuletzt beendete zuerst, mit „abgelaufen um …“ und ohne Farbe der Stufe. Der
  Server merkt sich jede Warnung, die ein Gerät des laufenden Einsatzes gesehen hat; der Verlauf
  ist deshalb auf jedem Gerät gleich, auch nach dem Neuladen, ohne Netz aus dem vorgehaltenen Stand
  und bei „Stand unbekannt“. Gezählt, im Seitenkopf und im Alarm stehen nur geltende und
  angekündigte.
- Nimmt der Deutsche Wetterdienst eine Warnung vor ihrem Ende zurück, steht sie mit „aufgehoben
  um …“ unter „Abgelaufen“. Hat er sie nur durch eine neue Fassung ersetzt (etwa mit späterem
  Ende), steht allein die neue da.
- Wurde der Einsatzort verlegt, bleiben die Warnungen des alten Orts im Verlauf; „für …“ nennt
  dann die Gemeinde, für die sie galten.
- Hatte kein Gerät den Einsatz offen, als eine Warnung kam und ging, fehlt sie im Verlauf.
- Die Einsatzakte nennt jede festgehaltene Warnung im Kapitel „Amtliche Wetterwarnungen“, dort
  auch die ersetzten Fassungen (siehe [Einsatz abschließen und Einsatzbericht](einsatzabschluss.md)).
  Wer „Wetter & Pegel“ nicht lesen darf, bekommt keine Einsatzakte.
- „Aktuelle Bedingungen“ ist eine Messung naher Stationen, keine Modellrechnung; ihr Stand ist die
  Messzeit. Die Werte stehen ohne Bewertung da.
- Am Seitenende nennt eine Zeile die Quellen: „Datenbasis: Deutscher Wetterdienst, bezogen über
  Bright Sky“ und, sobald Pegel gezeigt werden, „Wasserstände: PEGELONLINE“.
- Jeder Teil nennt seinen Stand. Ein veralteter Stand bleibt mit seiner Zeit sichtbar; ist eine
  Quelle ausgefallen, steht „Stand unbekannt“ statt einer Liste.
- Läuft der Server bewusst ohne Internet, stehen bei den Wetterteilen und den Pegeln „Auf diesem
  Server abgeschaltet“ statt eines Stands. Das ist keine Störung: Wetter, Warnungen und
  Wasserstände kommen dort nicht an, und es gibt auch keinen Unwetteralarm.

### Der Unwetteralarm

Der Alarm „Unwetterwarnung“ erscheint bei einer neuen, gültigen Warnung der amtlichen Stufe
schwer oder extrem (rot und darüber) am Einsatzort, mit dem Alarmton, auf jeder Seite des
Einsatzes und, wenn Benachrichtigungen erlaubt sind, auch im verdeckten Tab. Je Person und Einsatz
meldet die App dieselbe Warnung nur einmal. Wie jeder Alarm lässt er sich unter
„Benachrichtigungen“ nicht abschalten (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Kommen mehrere Alarme zugleich, bündelt
die Alarmzone sie wie alle Benachrichtigungen; eine neuere Unwetterwarnung ersetzt die ältere. Warnungen geringer und
mäßiger Stufe lösen nichts aus. Der
Beginn einer angekündigten Unwetterwarnung steht zudem im Überblick unter „Nächste Marken“. Jede
geltende oder angekündigte Warnung, gleich welcher Stufe, steht außerdem still als Marke im
Seitenkopf des Lagebilds (Kapitel [Lagebild](lagebild.md)).

### Rechte und ohne Netz

Lesen kann jede Person im Einsatz. Pegel festlegen, umordnen und Prognosen erfassen braucht das
Schreibrecht: Einsatzverwaltung oder Führungspersonal in einem laufenden Einsatz (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)). Wetter und Pegel kommen aus externen Quellen. Die App
hält den zuletzt geholten Stand für die Arbeit ohne Netz vor, mit seiner Mess- bzw. Abrufzeit:
nach 60 Minuten heißt der Pegel, nach 30 Minuten heißen die Warnungen „veraltet“ (Kapitel
[Arbeiten ohne Netz](ohne-netz.md)).

## Grundlagen und Quellen

- Deutscher Wetterdienst, Warnkriterien: die Wörter und Grenzen der Marken in der Vorhersage
  (Böen, Starkregen, Frost je Stunde).
