# D2 Bedien-Leitlinie, zweite Hälfte

Geprüft: `frontend/AGENTS.md`, Zeile **1391 bis 1885** (495 Zeilen, 47 Punkte, drei Verweise). Beginn ist die Regel „Zeiteingabe in der Anzeigezone“.
Der Punkt davor (Dezimalzahlen, Zeile 1385) gehört zur ersten Hälfte. Lange Punkte sind in ihre Einzelregeln zerlegt.

`F:n` = `frontend/AGENTS.md:n`. Kürzel wie SF4 stehen in den Bedingungen, „Paket 03“ meint `ansichten/03-…`. Codepfade gelten ab `frontend/src/`.

| Urteil | Bedeutung |
| --- | --- |
| bleibt | gilt inhaltlich weiter, höchstens kürzer |
| neu gefasst | der Grund bleibt, die Form ändert sich |
| Baustein | der Baustein erzwingt es; niemand muss es mehr lesen |
| fällt | schützt nur die alte Gestaltung oder ist doppelt |
| nicht berührt | reine Code- oder Testtechnik; zieht in Testanleitung oder Codekommentar um |

## Ergebnis in Zahlen

101 Regeln geprüft: 37 wandern in einen Baustein, 30 neu gefasst, 16 bleiben, 12 fallen, 6 nicht berührt. Aus 495 Zeilen werden 17 Sätze für Menschen und Prüffälle an den Bausteinen.

## Kern

1. **Der größte Teil ist Zeit:** 138 der 495 Zeilen (F:1391-1528). Fast alles davon kann ein Baustein „Zeit“ tragen. Übrig bleiben vier Sätze für Menschen.
2. **Wirklich wertvoll sind sechs Gedanken:** Rückweg statt Rückfrage, nachfragen statt sperren, Grund am Ort, Ausweg am Hinweis, nichts Getipptes geht verloren, nichts springt. Sie bleiben alle.
3. **Der Rest repariert die alte Form:** Speicherleisten, gemischte Speicherwege, Toasts, farbige Kartenränder, Knopfabstände in antd, dauerdunkle Leiste.
4. **Vier Regeln widersprechen sich heute selbst** oder den Bedingungen, siehe unten.

## Zeiteingabe

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 1 | Jede Zeiteingabe nimmt den einen Baustein, der Wert ist ein Zeitpunkt, gewandelt wird nur im Feld; kein antd-Picker (F:1391-1396) | Baustein | Falsche Zone im Beweismittel ist ein Einsatzschaden (FS6), aber niemand muss den Weg kennen. | „Zeit“ als Feld; andere Zeitfelder sperrt der Lint. |
| 2 | Tagesgrenzen über Helfer, `.local()` nur in `anzeige/`, außerhalb des Einsatzes Zone der Organisation (F:1396-1399) | Baustein | Reine Innenseite von Nr. 1. | „Zeit“ holt sich die Zone selbst und wirft ohne Quelle. |
| 3 | „Jetzt“ gilt nach der Serveruhr (F:1399-1400) | Baustein | MP7. | „Jetzt“ gibt es nur aus dem Baustein. |
| 4 | Uhr und Datenstand laufen in der Zone des Geräts (F:1400-1401, 1512, 1525-1526) | neu gefasst | Widerspricht FS6: Steht das Gerät in einer anderen Zone, zeigt der Kopf eine andere Uhrzeit als das ETB. | **Jede Uhrzeit am Schirm steht in der Zone des Einsatzes, auch Uhr und Stand.** |
| 5 | Testzone Europe/Berlin, `TZ_ERZWUNGEN`, Zonentests auf UTC (F:1401-1404) | nicht berührt | Testaufbau. | Zieht in die Testanleitung. |
| 6 | Uhrzeit ohne Datum: ein Leser, doppelte Stunde nimmt die erste, Lücke nach vorn, beim Tippen das nächstliegende Mal (F:1404-1410) | Baustein | Zweimal im Jahr echt, aber reine Rechnung. | Prüffälle am Kern von „Zeit“. |
| 7 | Kalenderdatum ohne Uhrzeit ist zonenlos, zweistelliges Jahr nie in der Zukunft, keine Schnellwahl (F:1410-1415) | Baustein | Ein Geburtsdatum, das um einen Tag rutscht, ist die falsche Person. | „Zeit“, Art „Tag“. |
| 8 | Zeit ist ein Textfeld, versteht taktisch, deutsch, ISO und relativ; Unlesbares wird nie übernommen oder still korrigiert (F:1416-1419) | bleibt | Schnellster Weg am Schreibtisch und mit einer Hand; FS5, SF4. | **Zeit wird getippt, in jeder üblichen Schreibweise. Daneben steht sofort, was verstanden wurde.** |
| 9 | Das Feld zeigt immer die taktische Zeitgruppe, kein eigenes Format (F:1420-1421) | fällt | Widerspricht F:1500-1501: dort zeigt das Feld die gewählte Darstellung. Die jüngere Fassung gilt. | |
| 10 | Feldart `ereignis` oder `frist` setzt der Aufrufer, wo sie aus dem Feld folgt (F:1421-1423) | Baustein | Ohne Art rät das Feld falsch; heute kann man sie vergessen. | Pflichtangabe: Ereignis, Frist, Tag, Uhrzeit, Zeitraum oder „ohne Richtung“ (Filter, Planung). |
| 11 | Schnellwahl aus einer Tabelle, Kalender nur Nebenweg (F:1423-1425) | Baustein | Mit Handschuh der erste Weg, also Tasten in Zielgröße, nicht im Kalender versteckt. | „Zeit“: „jetzt, −5, −15“ und „+15, +30, +1 h, +2 h“; bei Hand und Handschuh sichtbar am Feld. |
| 12 | Tests tippen über Helfer (F:1425-1426) | nicht berührt | Testtechnik. | Testanleitung. |
| 13 | Suffix immer im DOM, sonst verliert antds Feld den Fokus (F:1426-1428) | Baustein | Folge von antd; der Verlust beim Tippen selbst wäre ein Schaden. | Prüffall „Fokus bleibt beim Tippen“ am Baustein. |
| 14 | In der 190 px breiten ETB-Zeile meldet das Feld seinen Hinweis nach außen (F:1428-1430) | fällt | Folge fester Breiten. | Das Feld richtet sich nach seinem Platz und setzt den Hinweis selbst darunter. |
| 15 | Ereignisfeld: bis 60 min voraus bleibt heute, weiter voraus gilt gestern; ebenso ohne Monat oder Jahr (F:1431-1438) | Baustein | Ein still auf gestern gelegter Eintrag verfälscht die Spur (BE3). | Rechnung in „Zeit“, sichtbar durch Nr. 8. |
| 16 | Liegt die Zeit in der Zukunft, sagt es das Feld in Achtung mit Abstand, auf jedem Weg; nicht doppelt, wenn der Aufrufer es sagt (F:1438-1445) | Baustein | BE5. Das „nicht doppelt“ entfällt, wenn nur noch das Feld spricht. | „Zeit“ zeigt „in 10 min“ mit gelbem Zeichen und Wort. |
| 17 | Felder mit harter Grenze nehmen nichts, was mehr als 5 min voraus liegt (F:1445-1447) | bleibt | Eine künftige Ankunft verfälscht die Stärke „jetzt“. Sorte „Sperre“, Nr. 57. | Angabe am Baustein; die Liste der Felder bleibt wie heute. |
| 18 | Fristfeld: gerade vorbei rutscht auf morgen und sagt es, mit Abstand (F:1447-1453) | Baustein | Sonst ist die Frist einen Tag weg und niemand merkt es. | „Zeit“, Art „Frist“. |
| 19 | Jedes Formular mit Ereignisfeld ohne harte Grenze fragt nach; wer wo was verdrahtet (F:1453-1460) | Baustein | Der Grund ist BE5, die Verdrahtung von Hand ist das Risiko. | Art „Ereignis“ bringt die Rückfrage mit (Nr. 58). |
| 20 | Unlesbares bleibt mit Grund stehen und sperrt das Absenden; Esc verwirft; Zeitfeld nie roh im Formular (F:1461-1470) | Baustein | SF4. | „Feld“: Text bleibt, Taste nennt den Grund, Fokus geht ins Feld. **(Gegenprüfung)** Esc schließt nur und verwirft nie still (BT5, Paket B, Nr. 64); der unlesbare Text bleibt als Entwurf. |
| 21 | Liegt der Wert gestern oder morgen, steht das am Feld (F:1470-1471) | Baustein | Nachts um eins der häufigste Irrtum. | „Zeit“ nennt den Tag, sobald er nicht heute ist. |

## Zeitanzeige, Uhr, Dauer

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 22 | Drei Rollen: Zeitpunkt, kurz, Uhrzeit; Schreibweise der Zeitgruppe nach DV 810 (F:1472-1478) | Baustein | FS5. Die Rolle folgt fast immer aus dem Ort. | „Zeit“ als Anzeige, Vorgabe „kurz“: heute `1430`, sonst mit Tag. |
| 23 | Taktisch oder Datum mit Uhrzeit; Gerät vor Einsatz vor Organisation (F:1478-1481) | Baustein | Kräfte lesen verschieden, das Gerät gehört dem, der liest. | Einmal im Rahmen aufgelöst. |
| 24 | Druck nimmt nie die Gerätewahl (F:1482-1483), Lageplan und Skizze nach außen ebenso (F:1489-1490), Titel und Startinhalt eines Lagevortrags ebenso (F:1494-1496) | neu gefasst | BE11: Dasselbe Dokument darf nicht je Gerät anders aussehen. Drei Regeln, ein Satz. | **Was gedruckt, gespeichert oder verschickt wird, richtet sich nie nach dem Gerät.** |
| 25 | Schreibweise wählen im Winkel des Druckknopfs, Adresse, Nebenwege (F:1483-1489) | Baustein | Selten; gehört in die Druckvorschau, nicht an jeden Knopf. | Wahl in der einen Druckvorschau, vorbelegt mit dem Einsatz. |
| 26 | Kein `.format('…')` mit Uhr- oder Tagesteilen außerhalb des Kerns, Wächter (F:1490-1494) | Baustein | Der Wächter wirkt, die Schuldliste ist leer (`anzeige/zeitDarstellung.guard.test.ts:72`). | Lint-Regel statt Regeltext. |
| 27 | Zeiten in Servertexten kommen mit Stellen und werden am Schirm umgeschrieben (F:1496-1500) | nicht berührt | Vertrag mit dem Server, unsichtbar. | Zieht nach `src/AGENTS.md`, wo die Serverseite steht. |
| 28 | Eingabefeld und Zeitraum zeigen die gewählte Darstellung, gelesen wird jede (F:1500-1501) | Baustein | FS5; löst Nr. 9 ab. | „Zeit“. |
| 29 | Nebenformen: Kalendertag, Wanduhrzeit, Zeitraum, leere Uhrzeit, „heute“ einer Nebenzeit (F:1502-1509) | Baustein | Sechs Funktionsnamen, die keine Seite kennen muss. | Folgt aus der Art an „Zeit“ (Nr. 10). |
| 30 | Uhr zeigt Serverzeit; geht das Gerät ab 1 min falsch, steht „GERÄT +5 MIN“ darunter (F:1510-1516) | Baustein | MP7. Großbuchstaben-Etikett fällt. | Rahmen: „Gerät +5 min“ neben der Uhr (Paket 15). |
| 31 | Keine zweite Uhr neben einem Seitentitel (F:1516) | fällt | Uhr steht im Rahmen auf jeder Einsatzseite (SF8); die Linie zeigt „jetzt“. | |
| 32 | Dauer nur aus einem Kern, „5 h 01 min“, nie mit Doppelpunkt, Tage nur für die Einsatzdauer, Server gleich (F:1516-1524) | Baustein | „5:01“ liest man als Uhrzeit. | „Zeit“ als Dauer, gemeinsame Prüffälle mit dem Server bleiben. |
| 33 | Datenstand heißt „Stand 1731“, ohne Netz mit Zusatz, mit Alter ab 1 min, nie „vor 0 s“ (F:1525-1528) | neu gefasst | NW1. An jeder Liste ein Stand ist Rauschen, solange alles stimmt. | **Stimmt der Stand, sagt ihn niemand. Ist er alt oder ohne Netz, steht „Stand 1731“ an der Sache und im Kopf.** Anzeigen aus der Ferne nennen ihn immer. |

## Status

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 34 | Status wechselt man an der Statusanzeige, Menü senkrecht, richtiger Steckplatz (F:1529-1531) | neu gefasst | Direkt an der Sache ist modern und richtig; der Steckplatz ist Technik der alten Liste. | **Ein Status wird dort gewechselt, wo er steht.** Baustein „Stand“ mit „Wahl“; mit Handschuh als sichtbare Flächen. |
| 35 | Rollenfarbe als getönte Fläche, Farbe der Organisation nur als Punkt (F:1532-1535) | neu gefasst | Regel 1 und 5: gefüllt oder umrandet statt getönt. Die Tönung hebt sich nachts kaum ab (bis 1,06 : 1, `seite.js`, „Alarm hebt sich nicht ab“). | **Gefüllt ist nur, was ruft: rot oder gelb. Alles andere ist ein Wort.** Farbe der Organisation höchstens als Punkt, ohne Rot, Gelb und SK-Farben (Paket 14, Frage 2). |
| 36 | Statusmenü: Rufname als Kopf, öffnet zur größeren Seite, zwei oder drei Spalten mit Handschuh (F:1536-1540) | Baustein | HH1: eine lange Statusliste mit 72 px je Zeile passt nicht untereinander. Der Rufname schützt vor dem falschen Fahrzeug. | „Menü“ misst selbst und trägt den Namen der Sache im Kopf. |
| 37 | Quittung und Rückweg nach jedem Statuswechsel (F:1540-1541) | bleibt | SF1. Einzelheiten stehen schon bei den Kräften. | Siehe Nr. 56. |
| 38 | Material hat überall dieselbe Darstellung, denselben Schreibweg, einen Dialog (F:1542-1548, 1550) | neu gefasst | MP6. Mit einem Ding „Material“ kann es keine zweite Fassung geben. **(Gegenprüfung)** Der Farbwechsel ist nicht nur Farbe: Der Browser zählt den Ausfall nach der Farbrolle (`kraefte/materialVerdichtungKern.ts:23-28`), der Server nach dem Status (`tests/fixtures/verdichtung/regeln.json:128`). Farbloses „verbraucht“ fiele im Browser still aus dem Ausfall. | „Dinge: Material“. Zuerst zählt der Ausfall nach dem Statuswert, mit Prüffall auf beiden Seiten. Dann erst die Farben nach Paket 05: defekt gelb, verbraucht ohne Farbe, im Ausfall gezählt bleiben beide. |
| 39 | Rechte am Ort wie beim Zuordnen; beendeter Ort sperrt Zuordnen und Ausgeben, nicht Status und Lösen (F:1549-1550) | bleibt | Fachregel: Auch nach dem Ende muss Material heimkommen. | Zieht zur Kräfte-Regel, ist keine Gestaltung. |
| 40 | Eine gelöste Zeile hält ihre Stelle, bis Zeiger und Fokus weg sind; Rückgängig dort (F:1551-1553) | neu gefasst | MP2. Heute nur beim Material, nötig überall. | **Was du gerade entfernt hast, bleibt als Zeile „Gelöst, Rückgängig“ stehen, bis du weitergehst.** Trägt der Baustein „Zeile“. |
| 41 | Ein offenes Menü gilt nicht als Verlassen der Liste; jsdom-Falle (F:1554-1555) | Baustein | MP2, aber reine Innenseite von Liste und Menü. | „Tabelle“ und „Menü“ kennen einander; Prüffall am Baustein. |
| 42 | Jeder Status steht im gemeinsamen Vertrag, jede neue Karte ist begründet, kein rohes `Tag` (F:1556-1566) | neu gefasst | Eine Stelle für Wort und Farbe bleibt nötig (FS9). Mit nur noch zwei Farben schrumpft der Vertrag auf „Wort und: ruft es?“. | **Ein Zustand hat ein Wort und die Angabe: rot, gelb oder nichts. Das steht an einer Stelle.** Baustein „Stand“. |

## Farbe und Zeichen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 43 | Rot bedient nichts, jede Statusfarbe hat einen zweiten Kanal (F:1570-1571) | bleibt | LL5, LL6; ist Regel 1. „Bedienen blau“ entfällt. | Regel 1. Der Baustein „Stand“ nimmt keine Farbe ohne Wort an. |
| 44 | Farbwerte nur aus den Tokens (F:1571) | Baustein | Lint sperrt jeden Literalwert. | Lint. |
| 45 | Gelb heißt bald handeln, Rot überfällig, Ausfall, Gefahr; Normalbetrieb trägt nie Gelb; Eingang ist neutral (F:1572-1577) | neu gefasst | LL6, SF6. Die Trennung nach Handlung ist schärfer, darf aber nicht jede Aufgabe rot machen. | **Rot: jetzt muss jemand etwas tun, sonst entsteht Schaden. Gelb: beachten, noch ist Zeit. Normalbetrieb, „in Ordnung“ und Eingang sind farblos.** |
| 46 | Die Zahl ungesichteter Meldungen bleibt gelb (F:1577-1578) | neu gefasst | Eine immer gelbe Zahl stumpft ab. | Farblos, gelb erst, wenn eine Meldung ihre Frist überschreitet. Entscheidung vom 16.11.2026, vor dem Umbau fragen. |
| 47 | Sprechwunsch 5 und 0 ist gelb (F:1578-1581) | neu gefasst | Paket 05 trennt: 0 ist der priorisierte Ruf. | 0 rot, 5 gelb, Status 6 gelb. Frage der Sicherheit, vor dem Umbau mit dem Inhaber klären. |
| 48 | Fokusring blau, aus einem antd-Token, Regler mit eigener Farbe (F:1582-1585) | neu gefasst | BT2 und LL4 bleiben, die Farbe und der Umweg fallen. | **Der Fokus ist ein eigener Ring in Schriftfarbe, ≥ 3 : 1 auf jedem Grund, nie nur die Unterkante.** Einmal global. |
| 49 | Flächenfarben sind eine dritte Sorte, eine vierte wird benannt (F:1586-1587) | fällt | Ordnung der alten Palette. Farben von Fachebenen und Warnstufen gehören zur Karte. | |
| 50 | Demo-Marke nur aus einem Baustein, Demo-Daten beim Disponieren hinten (F:1588-1591) | bleibt | UE3. | „Wahl“ stellt markierte Beispieldaten selbst nach hinten, mit dem Wort „Beispiel“. |
| 51 | Ein Helligkeitsregler, über eine Deckschicht, bei Warnung mindestens 80 %, die Sperre ändert die Wahl nicht (F:1592-1602) | neu gefasst | LL8 bleibt. Quellen der Sperre werden einfacher: ein offener Alarm. | **Bei offenem Alarm bleibt der Schirm mindestens 80 % hell. Danach gilt wieder die eigene Wahl.** Trägt der Rahmen („Umstände“); das Licht „Nacht“ bleibt dabei wählbar. |
| 52 | Dauerdunkler Rahmen hält am Tag 7 : 1, Gesperrtes 4,5 : 1 mit Schloss (F:1603-1609) | neu gefasst | LL2 bleibt; auch im neuen Tag ist der Kopf dunkel (`app.css:9`). | **Die Schwelle folgt dem Licht, nicht der Farbe der Fläche: am Tag und in der Dämmerung 7 : 1 überall, in der Nacht 5 : 1, Gesperrtes 4,5 : 1.** Gerechnet je Licht für jedes Paar der Tokens. **(Gegenprüfung)** Dämmerung ist die Vorgabe, also liest sie auch, wer mittags im Fahrzeug sitzt (LL2). In `app.css:5` fehlen dafür auf „Erhöht“ drei Paare: Nebentext 6,0, Rottext 5,1, Gelbtext 6,7. |
| 53 | Ein Iconsatz, Bezugsweg, Lizenz, ein Importort (F:1640-1650) | bleibt | Einheitliche Zeichen findet man schneller; NW5 verlangt eigene Dateien. Gefüllte Fassung für „aktiv“ fällt, weil gefüllt jetzt „ruft“ heißt. | **Ein Satz, eigene Dateien, neben jedem Zeichen ein Wort** (Ausnahme: Kopf und Zähltasten mit zugänglichem Namen). Herstellung steht in `scripts/icons/`. |
| 54 | Kein Emoji, Wort im Druck, erlaubte Textzeichen (F:1651-1655) | Baustein | Emoji sehen je Gerät anders aus. Der Wächter reicht. | Wächter bleibt, Regeltext geht. |
| 55 | Verweis auf die Personen-Regeln (F:1657-1659) | nicht berührt | Nur ein Verweis; das neue Ding „Person“ liegt in einem Ordner. | |

## Tasten und Beenden

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 56 | Umkehrbar heißt sofort, mit Rückgängig, nur wenn der Server zurück kann; es stellt den Zustand davor her und überschreibt niemanden (F:1663-1670, Verweis F:1540-1541) | neu gefasst | SF1, MP3. Der Toast verschwindet nach 6 s (`kommunikation/rueckgaengig.tsx:17`), der Server erlaubt zehn Minuten (`kraefte/AGENTS.md:110`). | **Umkehrbares wirkt sofort. Der Rückweg steht an der Sache, solange der Server ihn annimmt. Was inzwischen jemand anderes geändert hat, bleibt und wird genannt.** |
| 57 | Drei Sorten Grenze; Sperre nur bei Schaden an Daten, Rechten, Sicherheit oder fachlich Unmöglichem (F:1671-1678) | bleibt | SF3, der wichtigste Gedanke des Pakets. | **Gesperrt wird nur, was Daten beschädigt, Rechte verletzt oder nie stimmen kann.** Die geprüfte Liste mit Grund bleibt. |
| 58 | Ungewöhnliches fragt einmal, Grund in Achtung am Feld, Taste wird „Trotzdem …“, gilt nur für diesen Wert (F:1679-1711) | neu gefasst | SF3. Von 33 Zeilen sind etwa 25 Verdrahtung. | **Ungewöhnliches nennt den Wert am Feld. Die Haupttaste heißt dann „Trotzdem eintragen“; der zweite Druck gilt.** Träger: „Feld“ und „Taste“. |
| 59 | Doppelklick binnen 400 ms und gehaltene Eingabetaste bestätigen nicht (F:1687-1690) | Baustein | HH2: Mit Handschuh prellt der Finger. Gilt künftig für jede zweite Handlung, auch für „Gesehen“. | „Rückfrage“ und „Taste“. |
| 60 | Folgenreich, aber umkehrbar: keine Rückfrage (F:1712) | fällt | Doppelt zu Nr. 56. | |
| 61 | Knopfreihen mit festem Abstand 12/20/24, keine eigenen Abstände, antd-Variablen (F:1610-1613, 1616-1624) | Baustein | HH2 braucht 8 px bei Berührung und 16 px mit Handschuh, sonst nichts. | „Reihe“ kennt den Abstand. Achtung: Der Prototyp hat mit Handschuh nur 12 px (`app.css:15`, `:74`). |
| 62 | Primär im Kopf vorn, im Fuß hinten; Dialogfuß am Handy, „Abbrechen“ im Kopf (F:1612-1616) | neu gefasst | Zwei Reihenfolgen je Ort muss man lernen. | **Eine helle Haupttaste je Ansicht; am Schreibtisch an fester Stelle, bei Berührung unten am Daumen.** |
| 63 | Umkehrbar: rot ohne Rückfrage; unumkehrbar: roter Knopf mit Rückfrage; im Menü nur Unumkehrbares rot (F:1625-1631) | neu gefasst | Widerspricht „Rot bedient nichts“ (F:1570). SF2 verlangt die zweite Handlung und den Namen, nicht die Farbe. | **Beenden steht in jeder Akte zuletzt, abgesetzt. Unumkehrbares braucht eine zweite Handlung, die Taste nennt Tat, Sache und Folge.** Keine Taste ist rot. |
| 64 | Einsatzabschluss steht nicht in Kopf oder Menü, nennt Offenes, sperrt nicht, verlangt Eintippen, 24 h wieder zu öffnen (F:1632-1639) | bleibt | SF2 für die größte Handlung überhaupt. Nur das Rot fällt, das Fenster wird Seite (Paket 03, Ansicht 4). | **Der Abschluss des Einsatzes verlangt, Nummer oder Bezeichnung einzutippen, und zeigt vorher, was offen ist.** |

## Rückmeldung, Fehler, Rechte

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 65 | Linker Kartenrand mit genau einer Farbe, Gefahr gewinnt (F:1713-1716) | fällt | Farbige Kanten sind alte Gestaltung; Dringlichkeit trägt „Stand“ mit Wort. | |
| 66 | Eine fällige Erinnerung ist ein Wecker: gelb „fällig“, nie „überfällig“, nie rot (F:1716-1720) | bleibt | SF6; Paket 01 hält es genauso. | Zieht zum Ding „Termin“. |
| 67 | Grund einer Ablehnung steht am Ort bis zum nächsten Versuch, je Zeile eigener Grund (F:1721-1729) | neu gefasst | SF5. Heute je nach Ort eine andere Anzeige (Dialog, Paneel, Zeile, Karte, Seitenkopf). | **Wird etwas abgelehnt, steht der Grund genau dort, wo gedrückt wurde, bis zum nächsten Versuch.** Träger: „Taste“, „Zeile“, „Angabe“. |
| 68 | Dialog schließt erst beim Erfolg, Abbrechen ist bis dahin gesperrt (F:1730-1731) | neu gefasst | SF4, SF5. Ein gesperrtes „Abbrechen“ bei zähem Netz hält die Arbeit auf (SF9). | Baustein „Erfassung“: bleibt offen, bis der Server antwortet; ab 15 s „Im Hintergrund weiter“, eine Ablehnung steht dann in der Hinweiszeile und öffnet die Eingabe wieder. |
| 69 | Ist der Ort weg, steht der Grund oben an der Seite; ein Wechsel des Einsatzes räumt; nichts erscheint am falschen Ort (F:1732-1737) | Baustein | SF5, sonst verschwindet die Ablehnung mit der Zeile. | „Zeile“ bleibt bei Ablehnung stehen; fehlt sie wirklich, sagt es die Hinweiszeile im Rahmen. |
| 70 | Kein Fehler-Toast, außer ohne Ort (F:1738-1739) | neu gefasst | Auch der Erfolgs-Toast hat keinen Nutzen, wenn die Sache selbst antwortet. | **Es gibt keine Toasts. Erfolg sieht man an der Sache, Fehler am Ort, Ortloses in der Quittungszeile über der Linie.** |
| 71 | Gescheiterte Freigabe meldet sich im Dialog (F:1740-1742) | fällt | Sonderfall von Nr. 67. | |
| 72 | Ein Hinweis trägt seinen Ausweg; ein Klick genau an die Stelle; ohne Ausweg kein Gelb oder Rot (F:1743-1755) | neu gefasst | SF15, ist Regel 4. | **Jeder Hinweis nennt die Tat als Taste oder führt mit einem Schritt an die Stelle. Gibt es nichts zu tun, ist er nicht farbig.** „Stand“ in Rot verlangt einen Weg. |
| 73 | Fehlendes Recht wird benannt; Haupttaste gesperrt sichtbar; Zeilentasten entfallen (F:1756-1759) | neu gefasst | SF15, MP9. Paket 05 und 09 blenden alle Tasten aus und schreiben „Du liest mit.“; das nennt keinen Grund. | **Wer nicht ändern darf, sieht Werte ohne Unterkante und einmal oben, welches Recht fehlt. Die Haupttaste bleibt gesperrt stehen.** |
| 74 | Was der Server sicher ablehnt, ist vorher gesperrt mit Grund; letzte Verwaltung, letzter Admin, eigenes Konto (F:1760-1765) | bleibt | SF15; ein Einsatz ohne Verwalter wäre nicht mehr zu retten. | **Was sicher abgelehnt würde, ist vorher gesperrt, der Grund steht daneben.** |
| 75 | Sofort-Speichern sperrt nur die eigene Zeile (F:1766-1767) | Baustein | Niemand soll auf eine fremde Zeile warten. | „Angabe“. |
| 76 | Zeilenlayout ohne feste Spalten, unter `md` gestapelt, Beschriftung (F:1768-1770) | Baustein | BT8 bleibt, der Rest ist Rastertechnik. | „Zeile“ richtet sich nach ihrem Behälter. |
| 77 | Ein Absende-Ziel erscheint nie später als seine Felder (F:1771) | Baustein | MP2; Vorgriff auf Bewegung. | Bewegung nur in Bausteinen, nie an Tasten. |
| 78 | Codefeld nur einmal gebaut (F:1772-1773) | Baustein | Selbstverständlich, sobald es „Feld“ als Baustein gibt. | „Feld“, Art „Code“. |

## Bearbeiten und Speichern

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 79 | Einstellungen gehen als Vollersatz hinaus, jede Sektion schickt alle Felder (F:1777-1781) | neu gefasst | Zwei Personen in zwei Sektionen überschreiben sich still (MP1). Kein Grund, das zu behalten. | **Jede Angabe wird einzeln gesendet, mit dem Wert, den man beim Öffnen sah.** Server nötig; **bis dahin gilt die alte Regel wörtlich.** |
| 80 | Klebende Speichern-Leiste mit Fokusabstand (F:1782-1787) | fällt | Die Leiste entfällt (Paket 03 und 14), je Seite erst mit dem Schreibweg aus Nr. 79 (Gegenprüfung). BT2 geht auf den Rahmen über, denn Linie und Schnellerfassung kleben auch. | Rahmen: Der Fokus wird nie von etwas Klebendem verdeckt. Der Browsertest zieht mit um. |
| 81 | Eine Speichern-Leiste je Seite, sie speichert alles; in Ansichten gilt anderes (F:1788-1794) | neu gefasst | Heute zwei Modelle nebeneinander, niemand weiß, was schon gilt. | **Ein Weg überall: Angabe öffnen, ändern, „Übernehmen“.** Ausnahme: Ein Dokument sichert sich selbst (Paket F, Nr. 17, Gegenprüfung). Gesammelt wird nur, was nur zusammen stimmt (Einsatzrolle, Einlesen, Erfassung). |
| 82 | Ungespeichertes trägt einen Punkt, Speichern nennt die Zahl, offene Angabe sagt „Nicht gespeichert“ (F:1795-1807) | neu gefasst | SF4. Mit einem Weg genügt ein Zeichen am offenen Feld. | „Angabe“: offen mit Änderung steht „noch nicht übernommen“ neben der Taste. Die Sammelfälle aus Nr. 81 zählen ihre Änderungen. |
| 83 | Rückfrage beim Verlassen, eigener Merker, Data Router in Tests (F:1808-1816) | neu gefasst | SF4. Behalten ist besser als fragen, aber nur, wenn es wirklich hält. | **Getipptes bleibt, auch wenn du die Seite wechselst, bis du es übernimmst oder verwirfst.** Personendaten nur im offenen Tab, weg beim Abmelden (PD9). Wo Behalten nicht geht, bleibt die Rückfrage. **(Gegenprüfung)** An Betroffenen und Geheimnissen bleibt sie immer (Paket B, Nr. 55, Paket E, C15). |
| 84 | Höchstens eine offene Angabe je Seite, die übrigen sind gesperrt, Grund an einer Stelle, Listen mit Grundzeile (F:1817-1829) | neu gefasst | Eine offene Angabe passt zu einer hellen Haupttaste. Gesperrte Felder mit Verweis sind unnötig. | **Offen ist eine Angabe zur Zeit. Wer eine zweite antippt, öffnet sie; die erste bleibt als Entwurf stehen und wird genannt. An einer Person hält der Entwurf die Akte fest.** Unverändert schließt sie still. **(Gegenprüfung)** Der Weg zurück in die erste hielt auf, wenn ein Funkspruch dazwischenkommt; angeglichen an Paket B, Nr. 55. |
| 85 | Umschalten in der Seite fragt wie Verlassen (F:1830-1835) | neu gefasst | Doppelt, sobald Getipptes bleibt (Nr. 83). **(Gegenprüfung)** Bei Betroffenen bleibt es nicht liegen: Ohne Frage ginge der Text verloren oder landete bei der falschen Person (SF4). | Umschalten fragt nicht, wo der Entwurf nachweislich bleibt. An Betroffenen und Geheimnissen fragt es wie das Verlassen. |
| 86 | Ein Klappkopf im Formular sendet nicht ab (F:1836) | Baustein | BE5: kein Absenden aus Versehen. | „Taste“ sendet nur, wenn sie die Haupttaste ist. |
| 87 | Direkteinstieg in das zuletzt gewählte Ding, Liste unter `…/liste` (F:1837-1839) | neu gefasst | Mit Liste und Akte nebeneinander braucht es keine Weiche. | „Bestand“ öffnet die Liste und bietet das zuletzt Geöffnete als erste Zeile an, außer bei Personen (PD1). Alte Adressen leiten um (TE7). |
| 88 | Kern-Dateien heißen `…Kern.ts` (F:1839-1841) | nicht berührt | Dateinamen, keine Bedienung. | Codekommentar oder Lint. |
| 89 | Stärke wird an einer Stelle summiert, leer ist nicht 0 (F:1842-1844) | Baustein | MP6, FS7, SF10. | „Zahl“, Art „Stärke“. |
| 90 | Abschnitt anlegen ist eine Erfassung mit drei Feldern, danach jede Angabe einzeln (F:1844-1847) | fällt | Einzelfall von Nr. 81; das Muster gilt für alle Dinge. | |
| 91 | Verweis auf die Entwurf-Regeln (F:1849-1851) | nicht berührt | Nur ein Verweis; gehört zur Form „Dokument“. | |

## Layout, Live, Eingänge

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 92 | Höhenkette: Rollbereiche begrenzt die Seite selbst in `dvh` (F:1855-1858) | Baustein | HH6: Die Eingabe muss über der Bildschirmtastatur bleiben. Heute rechnet es jede Seite. | Rahmen gibt jeder Form eine feste Fläche; gerollt wird im Inhalt. Test prüft „im Bild“, nicht „vorhanden“. |
| 93 | Unten bleiben hängt am jüngsten Eintrag, nicht an der Länge (F:1859) | Baustein | MP2 in ETB und Chat. | Form „Strom“. |
| 94 | Live springt nichts unter dem Zeiger, Sammelhinweis (F:1860-1861) | bleibt | MP2. | **Neues wartet mit Zahl, solange Zeiger, Fokus oder Finger in der Liste sind.** Träger: „Tabelle“, „Strom“, „Handlungsliste“. |
| 95 | Alarmbudget, höchstens drei Stufen, kein blinkender Text (F:1861-1862) | bleibt | SF6, LL9. | Zahl roter Dinge im Demo-Einsatz ist Teil der Abnahme jeder Seite. |
| 96 | Ausnahme: Der Alarm schiebt den Inhalt um eine Zeile (F:1862-1864) | bleibt | SF7. Geschoben wird einmal, danach ändert sich nur die Zahl (Paket 15). | **Nur ein Alarm darf schieben, einmal und um eine Zeile.** |
| 97 | Ausnahmen: Präsenzhinweis und „Ablösung vollziehen“ wachsen in die Seite (F:1864-1868) | fällt | Beides löst ein freigehaltener Platz an „Angabe“ und Karte; jede Ausnahme mehr macht Nr. 94 stumpf. | |
| 98 | Ein Eingang ist kein Alarm, steht nie in der Alarmzone; Ton höchstens 1 je 2 min; nichts Neues während einer Eingabe (F:1869-1871, 1874-1876) | bleibt | SF6, SF7. | **Ein Eingang ändert nur die Zahl im Kopf und setzt eine Marke auf die Linie. Er tönt höchstens alle zwei Minuten und nie, während jemand tippt.** |
| 99 | Eingangsband unten, eigene Leiste von 48 px am Handy, ✕ blendet aus ohne zu quittieren (F:1870-1874) | fällt | Fünf Orte für eine Sache; „✕“ sieht aus wie erledigt (Paket 15, Ansicht 5). | |
| 100 | Eine Zahl für Eingänge in Knopf, Tab-Titel, App-Zeichen; ein Abruf (F:1877-1881) | bleibt | MP6, TE8. | **Eine Zahl, eine Quelle, überall dieselbe.** |
| 101 | Plakette ohne Breite, Bündelung im Kopf, Suche gibt Breite her (F:1881-1885) | fällt | Rechnung für den alten Kopf. | Im Kopf stehen Wort und Zahl; am Handy im Blatt (Paket 15). |

## Widersprüche, die der heutige Text enthält

1. **Rot.** „Rot bedient nichts“ (F:1570), aber Beenden trägt rote Knöpfe (F:1625-1631, 1637). Vorschlag: keine rote Taste (Nr. 63).
2. **Zeitfeld.** „Zeigt die taktische Zeitgruppe“ (F:1420), aber auch „zeigt die gewählte Darstellung“ (F:1500-1501). Es gilt das Zweite (Nr. 9).
3. **Zone der Uhr.** Uhr und Stand laufen in der Zone des Geräts (F:1400-1401), alle anderen Zeiten nie (FS6, ADR-0012). Der Codekommentar begründet es so: Der Stand messe den Browser, nicht den Einsatz (`components/Datenstand.tsx:47`). Für die Person davor ist es trotzdem eine zweite Uhrzeit (Nr. 4).
4. **Rückweg.** Der Server erlaubt zehn Minuten, die Taste ist nach sechs Sekunden weg (Nr. 56).

Zwischen den neuen Entwürfen: „Du liest mit.“ (Paket 05, 09) nennt keinen Grund und lässt die Haupttaste weg. SF15 verlangt den Grund (Nr. 73).

## Wo das Streichen einen Einsatzgrund verletzen könnte

| Nr. | Gefahr | Was vorher da sein muss |
| --- | --- | --- |
| 79, 81 | Einzeln übernehmen auf dem heutigen Vollersatz überschreibt still fremde Werte (MP1). | Schreibweg je Angabe mit altem Wert. Vorher fällt keine Speichern-Leiste. |
| 83, 85 | Ohne Rückfrage geht Text verloren, wenn das Behalten eine Lücke hat; behaltene Personendaten liegen am geteilten Gerät (SF4, PD9). | Behalten je Form nachgewiesen, Löschen beim Abmelden geprüft. Bis dahin bleibt die Rückfrage. |
| 63 | Ohne Rot fehlt ein Warnzeichen vor Storno und Löschen (SF2). | Abschnitt „Beenden“, zweite Handlung und genauer Name im Baustein; in der Übung mit Handschuh messen. |
| 45, 46, 35 | Fällt Grün weg, kann „in Ordnung“ aussehen wie „nicht beurteilt“ (SF11). | „Stand“ kennt „nicht beurteilt“ als eigenes Wort mit eigener Form. |
| 38 | Verbrauchtes Material verliert mit der Farbe seinen Platz im Ausfall (MP6, Gegenprüfung). | Ausfall zählt nach Statuswert, Prüffall in `regeln.json`, Browser und Server gleich. |
| 47 | Ausfall (Status 6) sinkt von Rot auf Gelb und wird übersehen. | Entscheidung des Inhabers. |
| 70, 99 | Ohne Band und Toast bleibt ein Eingang unbemerkt, wenn niemand auf Kopf oder Linie sieht. | Zahl im Kopf, Ton und Linie auf jeder Einsatzseite; dort, wo die Linie fehlt, nur Zahl und Ton. |
| 33 | Schweigt der Stand, wirkt eine hängende Verbindung wie „aktuell“ (NW1). | Ausfall sicher erkannt, auch ohne Fehler; sonst Stand immer zeigen. |
| 4 | Lagemonitor und Geräte dürfen die Einstellungen des Einsatzes nicht lesen und kennen die Zone nicht (Design zu LLH-1750, D4). | Zone reist mit den Gerätedaten. Server nötig. |
| 68 | „Im Hintergrund weiter“ kann doppelt senden. | Kennung je Eingabe am Server, sonst bleibt nur Warten. |
| 48 | Ein weißer Fokusring verschwindet auf der hellen Haupttaste (BT2). | Ring mit Abstand zur Taste, gerechnet auf jedem Grund. |

## Die neuen Regeln dieses Pakets

Was ein Baustein erzwingt, steht hier nicht mehr. Regel 1 bis 6 der Lebenslinie werden nicht wiederholt, nur geschärft.

**Zeit**
1. Zeit wird getippt, in jeder üblichen Schreibweise. Daneben steht sofort, was verstanden wurde. Unlesbares bleibt stehen und wird nie übernommen.
2. Jede Uhrzeit am Schirm steht in der Zone des Einsatzes und läuft nach der Serveruhr.
3. Was gedruckt, gespeichert oder verschickt wird, richtet sich nie nach dem Gerät.
4. Stimmt der Stand, sagt ihn niemand. Ist er alt oder ohne Netz, steht er an der Sache und im Kopf.

**Farbe**

5. Rot: Jetzt muss jemand etwas tun, sonst entsteht Schaden. Gelb: Beachten, noch ist Zeit. Normalbetrieb, „in Ordnung“ und Eingänge sind farblos. Keine Taste ist rot.
6. Ein Zustand ist ein Wort und die Angabe rot, gelb oder nichts, festgelegt an einer Stelle. „Nicht beurteilt“ ist ein eigenes Wort.
7. Der Kontrast folgt dem Licht im Raum: am Tag und in der Dämmerung 7 : 1, in der Nacht 5 : 1 (Gegenprüfung). Bei offenem Alarm bleibt der Schirm mindestens 80 % hell.

**Handeln**

8. Eine Angabe wird dort geändert, wo sie steht: öffnen, ändern, „Übernehmen“. Eine zur Zeit; die vorige bleibt als Entwurf, an einer Person hält sie die Akte fest (Gegenprüfung). Gesammelt wird nur, was nur zusammen stimmt.
9. Umkehrbares wirkt sofort. Der Rückweg steht an der Sache, solange der Server ihn annimmt, und nimmt niemandem etwas weg.
10. Unumkehrbares steht zuletzt und abgesetzt, braucht eine zweite Handlung, und die Taste nennt Tat, Sache und Folge.
11. Gesperrt wird nur, was Daten beschädigt, Rechte verletzt oder nie stimmen kann. Alles andere Ungewöhnliche fragt einmal: „Trotzdem eintragen“.
12. Jeder Hinweis trägt die Tat als Taste oder führt mit einem Schritt hin. Gibt es nichts zu tun, ist er nicht farbig.

**Rückmeldung**

13. Erfolg sieht man an der Sache. Eine Ablehnung steht dort, wo gedrückt wurde, bis zum nächsten Versuch. Es gibt keine Toasts.
14. Was nicht geht, ist vorher gesperrt und nennt den Grund: fehlendes Recht, kein Netz oder sichere Ablehnung.
15. Getipptes bleibt, bis jemand es übernimmt oder verwirft. Personendaten bleiben nur im offenen Tab, dort fragt das Verlassen und Umschalten weiter (Gegenprüfung).

**Ruhe**

16. Neues wartet mit Zahl, solange jemand in der Liste arbeitet. Nur ein Alarm darf schieben, einmal und um eine Zeile.
17. Ein Eingang ist kein Alarm: eine Zahl im Kopf, eine Marke auf der Linie, ein Ton höchstens alle zwei Minuten und nie beim Tippen.

Dazu eine Zusage für den Umbau: Eine alte Regel fällt erst, wenn der Baustein, der sie trägt, einen Prüffall dafür hat.

## Nicht geprüft

- Keine Bilder angesehen; dieses Paket urteilt über Regeltext und Code. Zitierte Pakete 03, 05, 09, 14 und 15 nur in den genannten Teilen gelesen.
- Ob der Server bei jeder Rücknahme zehn Minuten einhält: belegt nur für Statuswechsel.
- Ob „Getipptes bleibt“ heute für alle Formulare geht. Belegt ist es für Dokumententwürfe (`entwurf/AGENTS.md`).
- Kontrast des Fokusrings in den drei Lichtern: nicht gerechnet.
- Verweise auf die gestrichenen Regeln in Code, ADRs und Tests: nicht gesucht, das gehört in den Umsetzungsplan.
