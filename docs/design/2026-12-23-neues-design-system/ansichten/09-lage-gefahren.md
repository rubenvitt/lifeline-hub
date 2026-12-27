# 09 Gefahren, Wetter & Pegel, Schäden, Tiere

## Kern

- Gefahren: oben steht, **was droht**, in Sätzen und schwerste zuerst. Die Matrix darunter ist Werkzeug, nicht mehr Bild.
- Ein nie angesehenes Feld der Matrix bleibt **leer**. Es sieht nicht mehr aus wie „keine Gefahr“.
- Wetter und Pegel liegen auf **einer Zeitachse**: Warnung, Regen, Böen und Wasserstand übereinander, mit einem Satz darüber.
- Pegel festlegen, ordnen und vorhersagen geht dort, wo der Pegel steht, nicht mehr in den Einstellungen.
- Schäden und Tiere: jede Zeile bietet den **nächsten Schritt** an, und die Liste nennt, was sie gerade nicht zeigt.
- Übergeben, Abschließen und Verbleib sind eine Zeile in der Akte statt ein Fenster davor.

**Lesart.** `[[Taste]]` = die eine helle Haupttaste, `[Taste]` = andere Taste, `_Wert_` = am Ort änderbar. `▲` und `■` stehen nur an Fälligem oder Schwerem. Zahlen und Uhrzeiten in Skizzen sind Beispiele. Codepfade ohne Präfix ab `frontend/src/`. `fuekw/…` und `handy/…` sind die Rundgang-Bilder vom Stand vor dem Umbau. Kürzel wie SF11 oder NW6 stehen in den Bedingungen. **„Server nötig“** heißt: geht mit den heutigen Schreibwegen nicht. „Zeitplan“ meint den Baustein aus `06-zeitplaene.md`, „Bestand“ und „Akte“ die Form aus `05-mittel.md`.

---

## 1. Gefahren (Bestand mit Akte je Gefahrengebiet)

**Aufgabe.** Sagen, welche Gefahr wen in welchem Gebiet trifft, und diese Beurteilung verantworten. Einsatzleitung und S3 zu Beginn, bei jeder Lageänderung und vor der Lagebesprechung; alle anderen lesen.

**Was heute bricht**

- Eine einzige gesetzte Gefahr geht in rund 57 Strichen unter (`fuekw/046`). Das Wichtigste ist das Kleinste.
- „–“ heißt „keine“, auch wo nie jemand hingesehen hat. Der Server kennt den Unterschied: er liefert nur angelegte Felder. Verstoß gegen SF11.
- Am Handy sind zwei von fünf Schutzobjekten zu sehen, „Kraft“ erst nach Querrollen (`handy/046`).
- Wer in einem schon bestätigten Gebiet ein Feld ändert, erscheint danach als Bestätiger der ganzen Beurteilung, mit neuer Uhrzeit (`crates/lifeline-fachmodule/src/gefahr/repo.rs:304-322`). Das ETB bekommt dafür keinen Eintrag (`crates/lifeline-fachmodule/src/gefahr/mod.rs:209-211`).
- Zwei Bediener überschreiben sich still. Der Schreibweg kennt den alten Wert nicht (`crates/lifeline-fachmodule/src/gefahr/repo.rs:116-141`) und schickt den Erläuterungstext aus dem Zwischenspeicher mit (`pages/gefahren/GefahrenMatrix.tsx:324-325`). Verstoß gegen MP1.
- Ein Gebiet entsteht nur durch Zeichnen auf der Karte (`crates/lifeline-fachmodule/src/lage_zone/repo.rs:177, 277`). Verstoß gegen NW6.
- Stufe im Menü, Erläuterung im Dialog, Text in einer Liste unter der Matrix: drei Orte für ein Feld. Das offene Menü verdeckt die Texte (`docs/anwender/bilder/gefahren/bewertung-waehlen.dunkel.png`).

**Neuer Entwurf, Rechner (1440)**

```
Gefahren                    | Überflutung Unterstadt                         Mehr | Ertrinken für Menschen
2 Gebiete, 1 nicht bestätigt| _Name_   1 Fläche, auf Karte zeigen ›             | 4 von 58 beurteilt
                            | Nicht bestätigt. Letzte Änderung 2204, Meyer      |
■ hoch  Überflutung         |                                                   | [keine ] [niedrig]
  Unterstadt                | Was droht                                         | [mittel] [▓hoch▓▓]
  nicht bestätigt           | ■ hoch    Ertrinken für Menschen                  | [akut …          ]
                            |   Unterführung Bahnhof voll, 2 Autos drin         |
  mittel  Chemielager       |   gemeldet von Zug 1, 2204     Auftrag dazu ›     | Erläuterung
  Hafenstraße               |   mittel  Elektrizität für Einsatzkräfte          | _Unterführung Bahnhof…_
  bestätigt 2159            |   Trafohaus im Wasser                             | Gemeldet von
                            |                                                   | _Zug 1_
                            | Alle 13 Gefahren durchgehen                       | [Übernehmen]
                            |               Mensch Tier Umwelt Sache Kraft      |
                            | Absturz          ·     ·     ·     ·     ·        | Verlauf
                            | Atemgifte        –     ·     ·     /     –        | 2204 hoch, Meyer
                            | Elektrizität     ·     ·     ·     ·    [M]       | 2131 mittel, Schulz
                            | Ertrinken       [H]    ·     /     /     ·        |
                            | …                                                 |
                            | · nicht beurteilt   – keine   / nicht anwendbar   |
[Gefahrengebiet anlegen]    | [[Überflutung Unterstadt bestätigen]]             |
==== Zeitlinie ====  ·2131 mittel   ·2204 hoch   │jetzt                    [Schnellerfassung]
```

- **Was droht** verschmilzt die gesetzten Felder mit der Liste „Erläuterungen“. Je Gefahr eine Zeile, schwerste zuerst, mit Text, Melder und Zeit. Sie ist zugleich der Text für die Lagebesprechung. Eine Erläuterung zu „keine“ („geprüft, kein Strom im Keller“) steht darunter als ruhige Zeile „geprüft, keine“; sie ist heute schon eine eigene Aussage (`pages/gefahren/erlaeuterungen.ts`). Felder mit Text tragen in der Matrix eine kleine Marke, das Gebiet links sein taktisches Zeichen, beides wie heute.
- **Matrix** bleibt alphabetisch und still, damit nichts unter dem Finger springt (MP2). Nur gesetzte Felder tragen Fläche und Buchstaben. Drei Zeichen für Ungesetztes: „·“ nicht beurteilt, „–“ ausdrücklich keine, schraffiert nicht anwendbar.
- **Ein Feld, ein Ort.** Feld antippen füllt die rechte Spalte: fünf Flächen, Text, Melder, Verlauf. Die Stufe gilt sofort, mit „Rückgängig“ (SF1). Der Text gilt mit „Übernehmen“. War das Feld vorher nicht beurteilt, muss Rückgängig es wieder auf „·“ bringen, nicht auf „–“, sonst entsteht aus einem Fehlgriff eine Entwarnung (Server nötig: heute lässt sich ein Feld nur auf „keine“ setzen, nicht löschen). Bis dahin heißt die Taste dort „Auf keine setzen“.
- **Durchgehen ohne 54 Griffe:** Am Zeilenende steht „Rest keine“. Es setzt nur die noch nicht beurteilten Felder dieser einen Gefahr und nennt sie vorher: „Absturz: 5 Felder auf keine“. Für die ganze Matrix auf einmal gibt es das nicht.
- **Tastatur:** Pfeile wandern durch die Matrix, `K N M H` setzen die Stufe, `Enter` springt in den Text.
- **Akut** ist die Ausnahme. Das erste akute Feld eines Gebiets schickt allen Lesern der Lagekarte einen Hinweis (`src/routes/gefahr.rs`, ab Zeile 140). Darum zweite Handlung mit Klartext: „Auf akut setzen und alle hinweisen“ (SF2). `A` öffnet diese Taste, löst sie nicht aus. Rückgängig holt den Hinweis nicht zurück, das steht dabei.
- **Bestätigen** ist die Unterschrift. Danach bleibt „bestätigt 2159 von Meyer“ stehen, auch wenn jemand weiterarbeitet: „seither 1 Änderung“ (Server nötig: das Auffrischen war eine bewusste Entscheidung aus LLH-1090, `src/routes/gefahr.rs:127-128`, und fällt weg). Offene Felder stehen vor dem Druck daneben: „54 Felder nicht beurteilt“. Das sperrt nicht, und Bestätigen macht daraus kein „keine“. Der ETB-Eintrag nennt diese Zahl mit, „4 von 58 beurteilt“; heute steht dort nur „bestätigt“ (Server nötig). Hat sich seit dem Öffnen ein Feld geändert, unterschreibt der Druck nicht, sondern zeigt es zuerst (Server nötig: das Bestätigen schickt keinen Stand mit).
- **Fremde Änderung:** Hat jemand das Feld inzwischen geändert, zeigt die Spalte beide Stände und fragt (Server nötig: alter Wert je Feld).
- **Auftrag dazu** öffnet die Auftragserfassung mit Gebiet und Gefahr im Text. Ein Weg zum Vorbelegen wurde im Deeplink-Katalog nicht gefunden.
- **Anlegen ohne Karte:** „Gefahrengebiet anlegen“ fragt nur den Namen. „Fläche zeichnen“ ist der zweite, freie Schritt (Server nötig: heute werden Gebiete ohne Fläche aufgeräumt). Bis dahin führt die Taste wie heute in die Lagekarte.
- **Farbe:** Akut rot gefüllt, hoch rot umrandet mit Form, mittel gelb umrandet, niedrig ohne Farbe. Bestätigt ändert die Farbe nicht: die Gefahr bleibt. „Umrandet“ heißt hier also nicht „quittiert“, deshalb steht immer das Wort dabei. Auf der Karte ist niedrig gelb, weil farblose Flächen dort Absperrungen sind (Paket 10).

**Handy**

```
‹ Überflutung Unterstadt              Mehr
nicht bestätigt, geändert 2204
■ hoch   Ertrinken für Menschen           ›
  Unterführung Bahnhof voll
  mittel Elektrizität für Einsatzkräfte   ›
───────────────────────────────────────────
Durchgehen für  [▓Mensch▓][Tier][Umwelt]
                [Sache][Kraft]
Absturz                  nicht beurteilt  ›
Atemgifte                keine            ›
Ertrinken                ■ hoch           ›
[[ Unterstadt bestätigen ]]
```

Statt der Quermatrix wählt man, **für wen** man durchgeht, und sieht 13 Zeilen mit Wort. Ein Feld öffnet sich von unten mit fünf Flächen übereinander. „Rest keine“ steht hier unter den 13 Zeilen und gilt für die gewählte Gruppe. **Handschuh:** 72 px je Zeile und Fläche; Text ist dort nachrangig, die Stufe genügt.

**Haupttaste:** nicht bestätigt oder seither geändert „‹Gebiet› bestätigen“, sonst und ohne Gebiet „Gefahrengebiet anlegen“. **Direkt an der Sache:** Name, Stufe, Erläuterung, Melder.

**Zustände**

| Zustand | Was dasteht |
| --- | --- |
| leer | „Noch kein Gefahrengebiet.“ mit „Gefahrengebiet anlegen“ und „In der Lagekarte zeichnen“; ohne Kartenrecht nur der erste Weg |
| lädt | Zeilen und Spalten stehen, Felder ohne Zeichen. Nie „·“, das wäre schon eine Aussage |
| Netz weg | Gebiete und Matrix lesbar mit „Stand 2204“. Stufen und Bestätigen gesperrt, Grund oben vor dem Druck (NW4) |
| kein Recht | Matrix und Texte ohne Unterkante, ein Satz „Du liest mit.“ Ein Feld öffnet weiter Text und Verlauf |
| viele Gebiete | links ab 12 Gebieten ein Suchfeld; Reihenfolge nach höchster Stufe, dann Name |
| alles „keine“ | „Keine Gefahr festgestellt, 41 von 58 beurteilt“. Nie nur „keine“ |

**Zeitlinie:** Stufenwechsel und Bestätigungen dieses Gebiets, akut als eigenes Zeichen. Rechts von „jetzt“ steht nichts, denn es gibt keine Frist für die nächste Beurteilung, und wir erfinden keine.

**Entfällt oder zieht um:** Zellmenü und Dialog „Erläuterung“ (rechte Spalte), Liste „Erläuterungen“ (Was droht), Taste „Umbenennen“ (Name selbst), Dauerlegende (ein Satz unter der Matrix). „Drucken“ und „Als PDF“ stehen unter „Mehr“. Der Direktlink auf ein Gebiet und die Vorschau in der Sprungpalette bleiben.

---

## 2. Wetter & Pegel (Plan)

**Aufgabe.** „Was kommt, und wann trifft es uns?“ S2 und Einsatzleitung zu Beginn, vor jeder Lagebesprechung und beim Planen der Nacht. Bei Hochwasser mehrmals je Stunde.

**Was heute bricht**

- Acht Zeilen fast gleicher Zahlen, keine Aussage. Die Spalte „Warnkriterium“ ist meist leer (`fuekw/047`).
- Regen steht als Tabelle nach vorn, der Pegel als Kurve nach hinten, in zwei Kästen mit zwei Achsen (`docs/anwender/bilder/wetter-pegel/pegel-verlauf.dunkel.png`). Ob das Wasser dem Regen folgt, muss man im Kopf zusammensetzen.
- Der Pegel liegt am Handy weit unten auf einer 1546 px hohen Seite (`handy/047`).
- Die einzige Kopftaste „Pegel festlegen“ führt weg in die Einstellungen (`pages/WetterPegelPage.tsx:194`).
- Die rote Marke „Heftiger Starkregen“ aus der Vorhersage sieht aus wie die amtliche „Unwetterwarnung“ (`docs/anwender/bilder/wetter-pegel/wetter-pegel.dunkel.png`). Verstoß gegen den Sinn von FS11.

**Neuer Entwurf, Rechner (1440)**

```
Wetter & Pegel      Gemeinde Gerstungen                 [Zeitbild | Tabelle]          Mehr
Bis morgen 2200 fallen 38,4 mm Regen, die stärkste Böe erreicht zwischen 2200 und 0100 41 km/h.
Amtlich: Starkregen 2300 bis 0500, Stand 2204.         Pegel Gerstungen 312 cm, steigt 4 cm je h.
Jetzt  8 °C   Wind 22 km/h aus SW   Regen 0,4 mm je h                       Weitere Messwerte ›
───────────────────────────────────────────────────────────────────────────────────────────────
                      22 gestern   04    10    16  ┃jetzt   01    04    07    10    13   22
Amtliche Warnungen        ├ Windböen, abgelaufen ┤ ┃  ├ Starkregen 2300 bis 0500 ┤
Regen je Stunde           nicht abgerufen          ┃▁▂▅▇▅▃▂▁▁
                                                   ┃   ┊Starkregen nach DWD-Kriterium
Böen                                               ┃──╲__╱‾╲___
Temperatur                                         ┃ 8   7   6   6   8   11
Gerstungen, Werra   312   _____------‾‾‾‾‾‾‾‾‾‾‾‾‾‾┃┄┄┄┄┄┄┄┄┄┄○ 340 um 0400, von Hand
  mittl. Hochwasser 480 ┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┃┈┈┈┈┈┈┈┈┈┈   _Vorhersage_   Mehr
Bad Salzungen, Werra 288 ____----‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾┃                _Vorhersage_   Mehr
+ Pegel festlegen, 2 von 5
───────────────────────────────────────────────────────────────────────────────────────────────
Um 0100:  Regen 3,1 mm zu 70 %, Wind 20 aus SW, Böen 41 km/h, 7 °C, Starkregenwarnung gilt
[[Vorhersage für Gerstungen eintragen]]
Deutscher Wetterdienst, PEGELONLINE …   Marken nach DWD-Kriterien sind keine amtliche Warnung.
==== Zeitlinie ====      ·abgelaufen 1900   │jetzt   ├─ Starkregen ─┤  ○ Höchststand 0400
```

- **Der Satz oben** folgt festen Regeln aus den Zahlen, er wertet nicht. Er sagt immer, für welche Gemeinde und welchen Stand. Fällt eine Quelle aus, steht genau das im Satz: „Warnungen: Stand unbekannt“.
- **Eine Achse, sechs Bahnen.** 24 h zurück, 24 h voraus. „Jetzt“ ist eine Linie durch alle Bahnen. Es ist der Zeitplan-Baustein: die Zeitlinie unten zeigt den Einsatz, hier liegt die Lupe.
- **Ehrliche Lücken.** Für vergangenen Regen gibt es hier keine Daten, also steht dort „nicht abgerufen“, keine Nulllinie (SF10). Vergangene Böen und Temperaturen fehlen ebenso.
- **Amtlich und berechnet** unterscheiden sich in der Form: Die amtliche Warnung ist ein gefüllter Balken mit Wort und Farbe ihrer Stufe. Eine DWD-Marke ist eine dünne gestrichelte Linie mit Wort, ohne Fläche.
- **Pegel:** gemessen durchgezogen, Vorhersage gestrichelt mit Punkt und „von Hand“ oder Quelle. Mittleres Niedrigwasser, Mittelwasser und mittleres Hochwasser sind blasse Bezugslinien, ausgeschrieben, keine Meldestufen. Ist der vorhergesagte Zeitpunkt vorbei, steht „Vorhersage 340 um 0400 abgelaufen“ mit „ändern“ und „löschen“; der Punkt bleibt nicht als Zukunft stehen. Ohne Kennwert keine Linie und kein Band.
- **Ablesen:** Zeiger oder `←` `→` wandert stundenweise durch alle Bahnen, die feste Zeile unten nennt die Werte im Satz (BT7). Kein Schwebefenster.
- **Warnung antippen** klappt Wortlaut, Handlungsempfehlung und Gebiet darunter auf. „Aufgehoben um“ und „für ‹andere Gemeinde›“ stehen im Balkenwort.
- **Tabelle** bleibt als gleichwertige Sicht mit den acht Blöcken zu drei Stunden und der Summe. Der Inhaber hat sie am 04.12.2026 freigegeben (`docs/superpowers/specs/2026-12-04-x110yxvo-wetter-pegel-lesbar-design.md`). Die Wahl steht in der Adresse und bleibt am Gerät gemerkt.

**Pegel an der Zeile pflegen** (vorher Einstellungen)

| Handlung | So |
| --- | --- |
| festlegen | Feld in der letzten Zeile, suchen nach Station oder Gewässer, `Enter`. Gesucht wird nur auf Absenden, wo die Suche nach außen geht (TE10) |
| ordnen | „Mehr“ an der Zeile: nach oben, nach unten. Der erste ist der Leitpegel und trägt das Wort |
| Höchststand vorhersagen | Zeile klappt auf: Wert, Zeitpunkt, Vorschlag von PEGELONLINE mit „Übernehmen“ (nur wenige Stationen haben einen). Heute wird in Metern getippt („7,10“). Darum gilt mit Komma Meter, ohne Komma cm, und vor dem Druck steht „340 cm, 28 cm über jetzt“ |
| Vorhersage löschen, Pegel entfernen | sofort, mit „Rückgängig“; beim Entfernen setzt es auch Reihenfolge und Vorhersage zurück |

Schreiben darf, wer in Wetter & Pegel schreiben darf. Die alte Einstellungsseite leitet hierher (abgestimmt mit `03-einsatz-und-planung.md`).

**Handy:** Zeit läuft senkrecht, 48 h waagerecht wären auf 390 px nicht lesbar.

```
Wetter & Pegel                        Mehr
Bis morgen 2200: 38,4 mm Regen, Böen bis
41 km/h. Amtlich: Starkregen 2300–0500.
Gerstungen 312 cm, steigt 4 cm je h
      ___---‾‾‾┃┄┄┄○ 340 um 0400          ›
───────────────────────────────────────────
22–01  ▅▅▅▅  21 mm    Böen 41   7 °C
       Starkregen nach DWD-Kriterium
01–04  ▃▃▃   3,1 mm   Böen 33   6 °C
…                    die übrigen 6 Blöcke
[[ Vorhersage für Gerstungen eintragen ]]
```

**Handschuh:** nur Satz, Warnungen und Leitpegel; Blöcke eine Seite tiefer.

**Haupttaste:** „Vorhersage für ‹Leitpegel› eintragen“, bei vorhandener „… ändern“, ohne Pegel „Pegel festlegen“. Wer nur liest, hat keine. **Direkt an der Sache:** Pegel, Reihenfolge, Vorhersage.

**Zustände**

| Zustand | Was dasteht |
| --- | --- |
| kein Einsatzort | „Wetter braucht den Einsatzort.“ mit „Einsatzort eintragen“. Pegel gehen trotzdem |
| kein Pegel | Die Bahn heißt „Noch kein Pegel festgelegt“, das Wetter bleibt vollständig |
| lädt | Achse und Bahnnamen stehen, Satz „wird geladen“, nirgends 0 |
| veraltet | Alter am Wert: „Stand 2010, vor 1 h 54 min“, Kurve endet dort. Schwellen wie heute (Pegel 60 min, Warnungen 30 min) |
| Quelle fällt aus | Bahn „Stand unbekannt“, Satz nennt sie zuerst. Nie „keine Warnung“ (SF11) |
| Netz weg | letzter Stand mit Uhrzeit lesbar, Pegel pflegen gesperrt mit Grund |
| kein Recht | alles ohne Unterkante, „Du liest mit.“ |
| 5 Pegel | Leitpegel groß, die übrigen als flache Bahnen; Antippen vergrößert |

**Zeitlinie:** amtliche Warnungen als Balken, Höchststände als Punkt, links Abgelaufenes. Berechnete DWD-Marken stehen **nicht** dort, sonst wirkt Rechnung wie Warnung. Der Unwetteralarm mit Ton (Stufe schwer und extrem) bleibt unverändert und gehört dem Rahmen.

**Entfällt oder zieht um:** vier Kästen und Spalte „Warnkriterium“ (Linie im Bild, Wort im Block), Kasten „Aktuelle Bedingungen“ (Zeile „Jetzt“, Rest unter „Weitere Messwerte“: Wetterlage, Sicht, Bewölkung, Feuchte, Taupunkt, Druck), Pegelteil der Einstellungen (Pegelzeile). Die Quellenangabe bleibt sichtbar (TE9).

---

## 3. Schäden und Tiere, Liste (Bestand)

Eine Form für beide. Module, Rechte und Nummernkreise bleiben getrennt; beide stehen im Bereich Betroffene.

**Aufgabe.** Schäden: „Was ist kaputt, und wer kümmert sich?“ S3, Abschnittsleitung und Erkunder während der ganzen Lage. Tiere: „Welches Tier haben wir, welches wird gesucht, wohin damit?“ Betreuung und Auskunft, meist bei Evakuierungen.

**Was heute bricht**

- Der Kopf sagt „2 Tiere“, die Liste zeigt eins, das zweite wird nicht erwähnt (`fuekw/041`; Zählung über alle in `pages/TierePage.tsx:438`). Schäden ebenso: „2 Schäden, 1 offen“ über einer Zeile (`fuekw/042`). Verstoß gegen SF14.
- Neun Spalten, keine nächste Handlung. Bei „Alle“ sind Verortung und Geschädigter abgeschnitten (`docs/anwender/bilder/schaeden/liste.dunkel.png`).
- Am Handy kommen vier Filterfelder vor dem ersten Schaden, rund 410 von 844 px (`handy/042`). Die Tierkarte nennt nicht einmal die Tierart (`handy/041`).
- „Mittel“ und „groß“ haben dieselbe Farbe (`theme/statusFarben.ts:174-179`). „Aktiv“ ist grün, obwohl nichts abweicht; der Reiter dazu heißt „Offen“ (`pages/tiere/tierHelfer.ts:49, 73`).
- Die Tiersuche kennt weder Tierart noch Fundort noch Kennzeichnung. Genau danach fragt ein Halter am Telefon.

**Neuer Entwurf, Rechner (1440), hier Schäden**

```
Schäden                                       | S-002  Infrastruktur, groß             ×
[1 offen] [1 übergeben] [2 abgeschlossen]     | Brücke Mühlbach, Geländer weggerissen
[1 nicht verortet]     ⌕ S-Nr., Ort, Text …   | …
──────────────────────────────────────────────|
Nicht gesendet, 1                             |   Akte, Abschnitt 4
  ⇡ Verkehrshindernis, Baum auf L3255  2207   |
──────────────────────────────────────────────|
■■■▫ groß  S-002  Infrastruktur               |
     Brücke Mühlbach, Geländer weggerissen    |
     offen seit 1 h 12 min      [Übergeben]   |
■▫▫▫ gering  S-001  Sachschaden               |
     Bahnhofstraße 4, Scheibe                 |
     bei Bauhof seit 2141       [Abschließen] |
──────────────────────────────────────────────|
Nicht gezeigt: 2 abgeschlossene, zeigen       | [[S-002 übergeben]]
==== Zeitlinie ====   ·2052 S-002   ·2141 S-001 an Bauhof   │jetzt        [Schnellerfassung]
```

- **Fragenleiste** zählt immer alles und filtert mit einem Druck. Weitere Filter stehen als löschbares Wort im Suchfeld: „Typ Infrastruktur ×“. Es gibt keine Filterreihe mehr.
- **Zeile = Sache, Ort, Stand, nächster Schritt.** Der Schritt öffnet die Akte mit dieser Zeile aufgeklappt, er wirkt nicht blind.
- **Ausmaß** ist eine Form mit vier Stufen und Wort. Rot gefüllt nur „katastrophal“, gelb nur „groß“, beides nur solange der Schaden offen ist. Übergeben: umrandet. Abgeschlossen: ohne Farbe.
- **Reihenfolge Schäden:** offen vor übergeben, darin nach Ausmaß, dann ältester zuerst. **Tiere:** vermisst zuerst, dann nach Zeit in Obhut. Neues wartet als „2 neue zeigen“ (MP2).

| | Schäden | Tiere |
| --- | --- | --- |
| Fragen | offen, übergeben, abgeschlossen, nicht verortet | in Obhut (heute „aktiv“), vermisst, abgegeben |
| Zeile | Ausmaß, Nummer, Typ, Ort, Stand | Tierart, Rufname, Nummer, Farbe oder Rasse, Fundort |
| nächster Schritt | „Übergeben“, übergeben: „Abschließen“ | „Verbleib eintragen“, vermisst: „Aufgefunden“ |
| Farbe | groß gelb, katastrophal rot, nur offen | vermisst gelb, sonst keine |
| Suche | S-Nr., Ort, Beschreibung, neu: Empfänger | T-Nr., Rufname, Rasse, neu: Tierart, Fundort, Farbe, Kennzeichnung |
| weitere Filter | Typ, Ausmaß, Gefahr, verortet, Geschädigt | Tierart, Halter bekannt |
| Gruppe oben | „Nicht gesendet“, „Beantragt“ (von verbundenen Instanzen) | keine |
| Haupttaste | „Schaden erfassen“ | „Tier erfassen“ |
| Zeitlinie | erfasst, übergeben, abgeschlossen | erfasst, vermisst, aufgefunden, abgegeben |

**Handy:** Fragen als waagerecht rollende Reihe, darunter gleich die erste Zeile. Suche hinter der Lupe, die Haupttaste unten über der Navigation. Der nächste Schritt steht als eigene Zeile in der Karte. **Handschuh:** eine Zeile je Sache mit Wort und Ort, 72 px.

**Haupttaste:** die Erfassung. Ist eine Akte offen, wandert die helle Taste dorthin, die Erfassung bleibt als normale Taste. **Direkt an der Sache:** in der Liste nichts, in der Akte alles.

**Zustände**

| Zustand | Schäden | Tiere |
| --- | --- | --- |
| leer | „Noch kein Schaden erfasst.“ | „Noch kein Tier erfasst.“ |
| Filter ohne Treffer | „Kein offener Schaden. 2 abgeschlossen“ mit „Filter lösen“ | sinngemäß |
| lädt | Platzhalterzeilen, Fragen mit „—“ | ebenso |
| Netz weg | lesbar mit Stand; Erfassen geht und landet in „Nicht gesendet“; Übergeben und Abschließen gesperrt mit Grund | „Tierliste ist ohne Netz nicht geladen.“ mit Verweis auf die Tiere der Karte. Erfassen ist wie heute gesperrt |
| kein Recht | keine Schritte in der Zeile, „Du liest mit.“ | ebenso; ohne Personenrecht ist die R-Nummer des Halters kein Weg |
| über 100 | nur Sichtbares gezeichnet; der Server blättert, die Fragen zählen trotzdem alle (Server nötig: heute liefert er nur „gesamt“ und „offen“, `pages/SchaedenPage.tsx:427`) | ebenso, Client hat alle |

**Entfällt oder zieht um:** Segmentreiter (Fragen), Spaltenschalter und Sortieren je Spalte (Akte und Suche), Filterfelder (Suchfeld), zweite Kopftaste „Vermisst melden“ (erste Frage der Erfassung), Hervorheben nach dem Speichern (die Zeile steht oben mit „gerade erfasst“). „Druckansicht“ und „CSV“ mit beiden Schreibweisen liegen unter „Mehr“ und nennen den Filter, den sie mitnehmen.

---

## 4. Schaden und Tier, Detail (Akte)

Am Rechner rechts neben der Liste (420 px), unter 1000 px Inhaltsbreite und am Handy eigene Seite mit „zurück“. Alte Adressen öffnen Liste und Akte (TE7). `Esc` schließt, `↑` `↓` blättert.

**Was heute bricht**

- Beim Tier sind sieben von elf Angaben „—“, alle gleich groß (`fuekw/088`).
- Der Ort des Schadens S-002 lautet „0 m N von S-2“: er misst sich gegen sich selbst (`fuekw/089`). Das Eingabefeld schließt den eigenen Punkt aus, die Anzeige nicht (`pages/schaeden/SchadenDaten.tsx:97-101`).
- **Wann** übergeben wurde, steht nirgends, obwohl der Server es weiß (`crates/lifeline-fachmodule/src/schaden/mod.rs:212-215`).
- „Bearbeiten“ macht für ein Wort die ganze Maske auf und sperrt den ganzen Datensatz.
- Ein Schaden ist nach dem Abschluss endgültig zu (`crates/lifeline-fachmodule/src/schaden/mod.rs:138-151`), ein Tier nicht. Ein Fehlgriff ist nicht zu heilen (SF1).

```
S-002  Infrastruktur                   ×   |  T-002  Hund, vermisst                    ×
■■■▫ _groß_   offen seit 1 h 12 min        |  „_Bella_“, _braun, weiße Pfote_
_Brücke Mühlbach, Geländer weggerissen_    |  vermisst seit 1955, zuletzt _Talstraße_
[Foto] [Foto] [+ Foto]   [Karte 420×140]   |  [Foto] [+ Foto]
                                           |
Übergeben an                               |  Könnte T-001 sein: Hund, braun, seit 2110
_Stelle_  zuletzt: Bauhof, Netzbetreiber   |  in Obhut                  [Vergleichen]
[[S-002 übergeben]]                        |  [[T-002 als aufgefunden eintragen]]
                                           |
Ort        _Mühlenweg 3_, 40 m N von S-001 |  Halter     R-004   Personenakte öffnen ›
Gefahr     _Absturz_  Grad _teilzerstört_  |             (Zugriff wird protokolliert)
Geschädigt _Gemeinde Gerstungen_           |  Kennzeichnung _Chip 276…_
Noch nicht angegeben: —                    |  Noch nicht angegeben: Rasse, Alter,
                                           |  Geschlecht, Größe, Notiz, ergänzen
Verlauf                                    |  Verlauf
2052  erfasst, Zug 1                       |  1955  als vermisst gemeldet, Meyer
Beenden                                    |  Beenden
Ohne Übergabe abschließen, Stornieren      |  Stornieren
```

- **Reihenfolge:** was ist es, wie steht es, Bilder, **nächster Schritt**, Angaben, Verlauf, Beenden.
- **Ein Schritt, kein Fenster.** Übergeben, Abschließen, Verbleib und Aufgefunden sind eine Zeile in der Akte. Zuletzt genannte Stellen stehen als Vorschlag da, gerechnet aus diesem Einsatz; vorbelegt ist keine. Nach der Wahl nennt die Taste das Ziel: „S-002 an Bauhof übergeben“.
- **Leeres** schrumpft zu einem Satz mit „ergänzen“. „Unbekannt“ beim Geschlecht ist eine Angabe und bleibt stehen.
- **Jedes Feld einzeln** ändern, `Enter` oder „übernehmen“. Heute prüft der Server den ganzen Datensatz (`src/routes/einsatz_schaden.rs:639-643`, `src/routes/einsatz_tier.rs:241-245`): das geht, meldet aber Konflikte auch bei fremden Feldern. Besser: alter Wert je Feld (Server nötig).
- **Rückgängig** nach Übergabe und Abschluss. Solange der Server das beim Schaden nicht kann, brauchen beide eine zweite Handlung am selben Ort (SF2): „Endgültig an Bauhof übergeben“. Schaden später „Wieder öffnen“ wie heute beim Tier „Wieder aufnehmen“ (Server nötig).
- **Verlauf** zeigt Übergabe und Abschluss mit Uhrzeit. Die Abschlussnotiz steht dort, statt an die Beschreibung angehängt zu werden (`crates/lifeline-fachmodule/src/schaden/repo.rs:622-623`; Server nötig, bis dahin bleibt sie im Text).
- **Vergleich vermisst gegen gefunden:** gleiche Tierart genügt als Hinweis. Die App zeigt beide Fotos und Merkmale nebeneinander, der Mensch entscheidet. „Ist dasselbe Tier“ trägt beim Vermissten „aufgefunden“ ein; echtes Zusammenführen ist Server nötig.
- **Halter** steht als R-Nummer. Der Name lädt erst beim Öffnen der Personenakte (PD1).

| | Schaden | Tier |
| --- | --- | --- |
| Schritt offen | „S-002 übergeben“, nach der Wahl „S-002 an Bauhof übergeben“ | in Obhut: „T-001 an Halter R-004 übergeben“ |
| danach | „S-001 abschließen: behoben“ (oder kein Handlungsbedarf, abgewiesen) | vermisst: „T-002 als aufgefunden eintragen“ |
| am Ende | „Wieder öffnen“ (neu) | „Wieder aufnehmen“ |
| Zielwahl | Stelle als Text mit Vorschlägen | an Halter, Tierarzt, Tierheim, verstorben, freigelassen, Sonstiges, dazu Ort |
| Beenden | „Ohne Übergabe abschließen“, Stornieren | „Als vermisst melden“, Stornieren |
| Ortswahl | Ortsfeld, „Auf Karte verorten“ | dasselbe, nicht mehr nach Abgabe |

Stornieren fragt nach (SF2) und nennt die Nummer. Wird die Sache von anderen storniert, sperrt sich die offene Akte mit Satz und Namen (MP5). Nummer unbekannt: „Diesen Schaden gibt es nicht (mehr).“

**Handy:** eigene Seite; Foto zuerst, „Foto aufnehmen“ als erste Fläche, Haupttaste fest unten. **Handschuh:** Stand, Haupttaste, Foto; alles andere hinter „Angaben“.

**Zustände:** lädt = Nummer aus der Liste steht schon, Rest Platzhalter. Netz weg = Schaden mit Stand lesbar, Schritt gesperrt mit Grund; Tier „ohne Netz nicht geladen“. Kein Recht = Werte ohne Unterkante, kein Schritt, keine Beenden-Zeile. Nicht verortet = „nicht verortet“ mit „verorten“, ohne Kartenfreigabe bleibt das Ortsfeld als Weg (NW6).

**Zeitlinie:** Ereignisse dieser Sache hervorgehoben, nur Nummer und Art („T-002 vermisst“). Nie Rufname, Halter oder Ziel (PD2).

**Entfällt oder zieht um:** Datenraster (Satz, Schritt, Angaben), „Bearbeiten“ (Feld selbst), drei Dialoge (Zeile in der Akte), ⋮-Menü (Beenden), Statusmarke „aktiv“. Fotos und Dateien, Vorschau in der Sprungpalette und Storno-Hinweis bleiben.

---

## 5. Schaden erfassen, Tier erfassen (Erfassung)

**Aufgabe.** Zwischen zwei Funksprüchen festhalten, was gemeldet wird. **Bruch heute:** Dialog mit Ausklappmenüs für sechs Typen und vier Ausmaße; bei Tieren entscheidet schon die Kopftaste über den Modus.

```
Schaden erfassen                         |  Tier erfassen
Was    [Sachschaden][Verkehrshindernis]  |  [▓gefunden▓] [vermisst]
       [Infrastruktur][Umweltschaden]    |  Was  [Hund][Katze][Großtier][Geflügel]
       [Tierkadaver][Sonstiges]          |       [Kleintier][Wildtier][Sonstige]
Wie    [gering][mittel][▓groß▓][katastr.]|  Rufname  _______   Farbe _______
Wo     _Mühlenweg 3_        [Mein Ort]   |  Wo       _Talstraße_
Mehr angeben                             |  Mehr angeben
[[Schaden erfassen]] [Speichern, nächster]|  [[Hund als gefunden erfassen]]
```

- Am Rechner in der rechten Spalte statt über der Liste, am Handy ganze Fläche, Foto als erste Zeile. Die Liste bleibt lesbar.
- **Wo** nimmt Adresse, Koordinate oder „Auf Karte wählen“. Die Adresse wird erst auf Eingabetaste gesucht (TE10); ohne Netz bleibt der Text stehen, wie er ist.
- Keine Vorgabe bei Typ, Ausmaß und Tierart. Fehlendes nennt die Zeile, die Taste bleibt drückbar und springt dorthin.
- „Mehr angeben“ hält alles, was heute unter „Weitere Angaben“ steht: Schaden mit Gefahr samt Zeichen, Schadensgrad, Beschreibung, Geschädigtem (Person, Einsatzkraft, Organisation, extern); Tier mit Rasse, Kennzeichnung, Notiz, bei vermisst dem Halterkontakt.
- Serie bleibt: „Speichern, nächster“ mit „Werte behalten“. `Esc` schließt nur, wenn nichts eingegeben ist, sonst Frage.
- Tier „gefunden“ zeigt nach der Tierart gleich passende vermisste Tiere (Abschnitt 4).
- Netz weg: Schaden geht in „Nicht gesendet“ (heute schon). Tier ohne Netz zu erfassen wäre neu und braucht Warteschlange und Entscheidung zu Halterdaten auf dem Gerät.
- Direktlink mit „neu“ öffnet die Erfassung weiter. Der Einstieg aus der Schnellerfassung bleibt.

---

## 6. Kleine Ansichten

| Ansicht | Form | Was gilt |
| --- | --- | --- |
| Druck Gefahrenbewertung | Dokument | Erst „Was droht“ als Sätze, dann Matrix. Bestätigungsstand und „nicht beurteilt“ stehen gedruckt da, sonst liest das Papier wie Entwarnung |
| Druck Schadensliste | Dokument | bleibt; Kopf nennt Filter und Zahl der nicht gezeigten; Uhrzeit der Übergabe kommt dazu |
| Druck Tierliste | Dokument | bleibt; ebenso. Vorgabe ohne Halter, bei Schäden ohne Geschädigte; mit ihnen wird der Druck protokolliert (Paket 17) |
| Vorschau Gebiet, Schaden, Tier in der Sprungpalette | Akte, klein | bleibt; zeigt Satz, Stand, nächsten Schritt als Weg, nicht als Taste |
| Hinweis „Gefahr verschärft“, Unwetteralarm | Handlung im Rahmen | bleibt; öffnet direkt das Feld bzw. die Warnung |

## Server nötig, gesammelt

1. Gefahren: alter Wert je Feld mitschicken; Feld auf „nicht beurteilt“ zurücksetzen; Bestätigung mit Stand und Zahl der beurteilten Felder, nicht mehr stillschweigend aufgefrischt; Gebiet ohne Fläche erlauben.
2. Schäden: Übergabe und Abschluss zurücknehmen; Abschlussnotiz als eigenes Feld.
3. Schäden und Tiere: alter Wert je Feld; zwei Tierakten zusammenführen.
4. Schäden: Zählung je Stand und „nicht verortet“ über den ganzen Bestand; Suche auch im Empfänger; Reihenfolge nach Stand, dann Ausmaß (`crates/lifeline-fachmodule/src/schaden/repo.rs:92-117` kennt nur je eine Spalte).
5. Druck mit Haltern und Geschädigten protokollieren.
6. Tiere ohne Netz lesen und erfassen (nur mit Entscheidung zum Datenschutz auf dem Gerät).

Alles andere lässt sich nach heutigem Codestand mit vorhandenen Daten bauen. Die leere statt „–“-Darstellung der Matrix braucht keinen Server.

## Nicht geprüft

- Bilder dieser Ansichten für Handschuh, Tablet und Tag wurden nicht gefunden. Die Aussagen dazu folgen aus den Regeln, nicht aus Augenschein.
- Maße der Skizzen, Lesbarkeit von sechs Bahnen übereinander auf 1366 px.
- Ob Stufenwechsel im ETB so strukturiert sind, dass Zeitlinie und Feldverlauf sie sicher einem Feld zuordnen.
- Vorbelegen eines Auftrags aus einer Gefahr.
- Rückgängig nach dem Entfernen eines Pegels: die Liste wird ganz ersetzt, die Vorhersage müsste danach neu gesetzt werden.

## Gegenprüfung

- Geprüft: 16 Belege am Code, dazu Rundgang 041, 042, 046, 047 (Bild) und 088, 089 (nur Text). Alle stimmen, einer war zu weit gefasst (Auffrischen der Bestätigung).
- Behoben: Rückgängig machte aus „nicht beurteilt“ ein „keine“; Bestätigen unterschrieb ungesehene Änderungen; Skizze zeigte zwei anwendbare Felder als nicht anwendbar und „keine amtliche Warnung“ über einer Warnung.
- Behoben: Schaden an einen vorbelegten Empfänger mit einem Druck übergeben, obwohl es heute kein Zurück gibt.
- Ergänzt: „geprüft, keine“, „Rest keine“, abgelaufene Pegelvorhersage, Windrichtung, Regenwahrscheinlichkeit, Meter oder cm, Ortssuche.
- Zwei Bearbeiter: Gefahren sind erst mit altem Wert je Feld sicher. Das ist Voraussetzung für den Umbau, keine spätere Stufe.
- Modern: ja, Sätze, Zeitbild und nächster Schritt sind ein neuer Aufbau. Risiko bleibt das Zeitbild mit sechs Bahnen; vor dem Bau als Bild prüfen.
