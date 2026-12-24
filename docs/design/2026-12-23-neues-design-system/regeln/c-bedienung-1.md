# Regeln C1: Bedien-Leitlinie, erste Hälfte

Quelle ist `frontend/AGENTS.md`, Abschnitt „Bedien-Leitlinie (Einsatzkontexte)“, **Zeile 889 bis 1390**.
Schnitt nach „Dezimalzahlen nehmen `DezimalFeld`“. Alles zur Zeiteingabe ab Zeile 1391 gehört zur zweiten Hälfte.
`F:966` meint `frontend/AGENTS.md:966`. Kürzel wie PD1 oder HH2 stehen in `kern/bedingungen.md`.
Entwurf vom 23.12.2026, geändert ist nichts außer dieser Datei.

## Ergebnis

1. Der Abschnitt hat 502 Zeilen und 47 KB. Es bleiben 18 kurze Regeln und eine kleine Tabelle, zusammen gut 3 KB (siehe Ende).
   Von 76 Zeilen bleiben 15, werden 23 neu gefasst, wandern 19 in einen Baustein und fallen 19.
2. Der größte Teil schützt keinen Einsatzgrund. Er repariert antd an einzelnen Stellen: Klappkopf, Kästchen, Schließkreuz,
   Sortierpfeil, Kopfbreite. Eigene Bausteine brauchen diese Sätze nicht.
3. Dass die Regeln stimmen und die Seite trotzdem bricht, zeigt `shots/tablet-handschuh/07-personen.png`: 12 Betroffene, im ersten Bild steht
   keine Zeile ganz. „Sichtung“ läuft Buchstabe für Buchstabe senkrecht. Die Tabelle erfüllt dabei ihre
   vorgeschriebene Kopfbreite nicht, und kein Wächter fragt, ob man etwas sieht.
4. Vier Dinge dürfen beim Kürzen nicht verloren gehen: Personenadressen gehen nie an die Ortssuche, das Rückgängig nimmt niemandem
   etwas weg, Endgültiges braucht zwei Handlungen, und ein zweiter Tipp trifft nie den Rückweg.
5. Neu dazu kommt eine Regel, die heute fehlt: **die helle Taste wandert mit der Arbeit** (Zeile 60).

## Was die Bausteine tragen müssen

Damit eine Regel hier wegfallen darf, muss der Baustein sie erzwingen. Die 19 Grundbausteine stehen in `seite.js:18`.

| Baustein | Trägt aus diesem Paket |
| --- | --- |
| Taste, Verweis | Zielhöhe, Zielbreite, Abstand, Druckbild, Sperrgrund als sichtbarer Text, eigene Taste als Marke |
| Feld (Text, Menge, Dezimalzahl, Ort) | Beschriftung als Pflicht, mindestens 16 px, Komma, Fehler am Feld, Fokus zurück |
| Wahl | „‚Name‘ als Einheit anlegen“, Darf-Zeile einer Rolle, ein Menü je Liste statt eines je Zeile |
| Angabe | antippen, ändern, übernehmen; alter Wert geht mit; leer, gesperrt, fremd geändert |
| Zeile, Karte, Tabelle | ein Klickziel, stehender Kopf und Kennung, Fokus nie verdeckt, Umbruch nach dem Platz des Behälters |
| Menü | dieselben Handlungen wie Zeile und Akte, für Rechtsklick und Kontextmenü-Taste |
| Rückfrage | Knopf mit dem Namen der Handlung, Folge in einem Satz |
| Zahl | Stärke mit Summe, Komma, echtes Minus, „—“ für unbekannt |
| Akte | letzter Abschnitt „Beenden“ |
| Tafel | Ziehen, und jeder Zug auch als „Ding wählen, Ziel wählen“ |

**In der Liste der 19 fehlt die Quittung** („Gelöst, Rückgängig“ am Ding). Im Prototyp steckt sie nur als Leiste über der
Zeitlinie (`app.css:125`). Sie trägt die Zeilen 50 und 51 und gehört dazu.

**Drei Prüfungen statt 15 Wächterdateien** (zusammen 2.560 Zeilen, `erklaertext` bis `anredeText`):
- Lint: antd und nackte `button`, `input`, `table` gibt es nur im Ordner der Bausteine.
- Eine Wortliste mit einem Wächter: Anrede, Kürzel, Rollen, Vorgabe, verbotene Knopftexte.
- Ein Browserlauf über alle Routen in drei Händen: Zielgröße, Abstand zwischen Zielen, Querrollen, verdeckter Fokus, und
  „die erste Sache steht im ersten Bild“.

## Jede Regel einzeln

### Rahmen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 1 | Vier Kontexte, F:895-898 | neu gefasst | Die Kontexte sind echt, es fehlen Lagemonitor und Gerät; „kompakt“ als feste Zuordnung fällt | Gebaut und geprüft wird für Führungswagen 1440 × 900 und 1366, Tablet 1280 × 800 mit Handschuh, Handy 390 × 844, ortsfeste Stelle mit Tastatur, Lagemonitor 1920 × 1080 |
| 2 | Prüfliste mit 15 Kriterien je Seite, F:900-902 | neu gefasst | Größe, Kontrast, Fokus und Farbe misst der Browserlauf oder trägt der Baustein; übrig bleibt, was nur ein Mensch sieht | Fünf Fragen je Ansicht: Griffe bis zur Haupthandlung? Erste Sache im ersten Bild, auch mit Handschuh? Wie viel Rot im Demo-Einsatz? Endgültiges mit zweiter Handlung? Leer, ohne Netz, ohne Recht, sehr viele gezeigt? |

### Texte

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 3 | Text erklärt nie die Bedienung, F:906-910 | bleibt | Unter Stress liest niemand Anleitungen; der Grund einer Sperre muss ohne Hover dastehen (HH3, BT6) | |
| 4 | Kein Satz über Formate, Server, Phasen; kein Zweck-Absatz unter dem Titel, F:911-913 | bleibt | Gleicher Grund, geht in Nr. 3 auf | |
| 5 | Erlaubte Texte, F:914-917 | bleibt | Fehler, Zustand, Folge, Datenschutz sind Aussagen zur Lage; „Zugriff wird protokolliert“ ist Bedingung (PD13) | |
| 6 | Erklärendes gehört in die Hilfe, F:918-920 | bleibt | Sonst geht Wissen beim Kürzen verloren | |
| 7 | Wächter für Erklärmuster mit leerer Schuldmenge, F:921-923 | fällt | Einzelheit eines Tests, geht in die Wortliste | |
| 8 | Ausnahme Rundgang, F:924-930 | wandert in einen Baustein | Betrifft genau eine Funktion; Text und Startsperren gehören an den Rundgang, die Sperre im echten Einsatz bleibt scharf | |
| 9 | Niemand wird angesprochen, F:931-937 | bleibt | Entscheidung vom 19.11.2026; an einem geteilten Gerät ist „du“ auch sachlich unklar | |
| 10 | Kürzel sind eingeführt oder auf derselben Fläche erklärt, F:938-944 | bleibt | Wer fremd dazukommt, muss lesen können (FS8) | |
| 11 | Kurzbezeichnungen der Organisation sind Daten, F:944-945 | bleibt | „EA 1.1“ ist ein Name, geht in Nr. 10 auf | |
| 12 | Stärke nur aus `anzeige/staerke.ts`, immer mit Summe, F:945-949 | wandert in einen Baustein | Ohne Summe wird falsch addiert (FS7); „Zahl, Art Stärke“ kann nichts anderes schreiben | |
| 13 | Schreibweise F/UF/M//Σ erklärt sich auf Tippen: Popover, Klickriegel, nie im Link, F:949-957 | neu gefasst | Der Kern ist gut, der Weg über ein Popover in jeder Zeile ist Aufwand; die Akte hat Platz für Worte | In der Zeile steht 1/4/14//19, in der Akte dazu „1 Führer, 4 Unterführer, 14 Mannschaft, zusammen 19“. Je Seite nennt eine sichtbare Stelle die Schreibweise |
| 14 | Kürzel-Knopf darf nur eine Textzeile hoch sein, F:957-962 | fällt | Widerspricht Regel 2 und 6 der Lebenslinie und HH1; mit Nr. 13 gibt es den kleinen Knopf nicht mehr | |

### Listen und Tabellen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 15 | Tabelle nur zum Vergleichen, stehende Köpfe, menschenlesbare Kennung, F:966-967 | neu gefasst | Der Kern schützt vor dem Lesen in der falschen Zeile; „wann Tabelle“ entscheidet jetzt die Seitenform | Eine Tabelle steht, wo Werte untereinander verglichen werden. Kopf und Kennung bleiben stehen, die Kennung ist ein Name, nie eine Datenbanknummer |
| 16 | Spaltenschalter samt Zähler, Häkchen, Zustand außen, F:967-971, 975-981 | fällt | Er löst Platznot, die die Akte löst; was nicht in der Zeile steht, steht vollständig daneben | |
| 17 | Am Handy angepasst, nicht in Karten aufgelöst, F:971-974 | neu gefasst | Mobil gibt es laut F:897 keine Vergleichsansichten; quer rollen darf die Seite nicht (HH8) | Wird es eng, bricht die Zeile um und behält Reihenfolge und Kennung. Nur eine echte Matrix rollt in sich, mit stehender Kennung |
| 18 | Sortieren per Klick auf den Kopf, F:982-984 | neu gefasst | Gewohnt und schnell; heute zeigt aber jede Spalte ihre Pfeile, auch bei einer einzigen Zeile (`rundgang/fuekw/042-e-schaeden.png`) | Der ganze Spaltenkopf sortiert. Einen Pfeil zeigt nur die Spalte, nach der geordnet ist. Ohne Kopf steht die Ordnung in Worten über der Liste („älteste zuerst“) und lässt sich dort ändern |
| 19 | Filter im Spaltenkopf, Chips, Filtermarke, F:983-987 | neu gefasst | Vier kleine Trichter über einer einzigen Zeile (gleiches Bild wie Nr. 18) sind kein Ziel für Finger und verstecken, was gefiltert ist; Treffer von Gesamt und Zurücksetzen bleiben (SF14) | Filter stehen als Zahl mit Wort in der Fragenleiste oder als löschbares Wort im Suchfeld, dazu immer „8 von 41“ und „Filter lösen“ |
| 20 | Filter einer ausgeblendeten Spalte wirkt nicht, F:987-988 | fällt | Ohne ausblendbare Spalten gibt es den Fall nicht | |
| 21 | Kartenzweig: „Sortieren“, Eintrag „wie geliefert“, F:988-991 | fällt | Eine Liste statt zweier Zweige, die Ordnung steht immer in Worten da (Nr. 18) | |
| 22 | Blättert der Server, kommen auch die Zahlen vom Server, F:991-992 | wandert in einen Baustein | Eine Zahl über die geladenen Zeilen wäre falsch (MP6); die Liste nimmt sie nur aus der Antwort | |
| 23 | Sortierung, Filter, Suche in der Adresse, sonst Stand der Sitzung; Spalten am Gerät, F:992-996 | neu gefasst | Adresse ja; das Merken in der Sitzung lässt einen vergessenen Filter wiederkommen und widerspricht SF14 | Filter und Ordnung stehen in der Adresse, die Suche nach Personen nie. Über die Navigation beginnt jede Liste ungefiltert |
| 24 | Sonderfälle: `ausDaten`, Baum ohne Filter, `ohneKartenfeld`, `GEDAECHTNIS_SPALTEN`, Reiter, `MaterialAmOrt`, Rollout-Liste und Nachweise, F:996-1011 | fällt | Folgen des heutigen Aufbaus, keine schützt etwas im Einsatz; gelöste Zeilen halten ihre Stelle über Nr. 50 | |
| 25 | Hauptaktion der Zeile bleibt im Bild, fixierte Aktionsspalte, unter `md` in der Kennung, F:1012-1019 | neu gefasst | Der nächste Schritt darf nicht aus dem Bild rollen; mit Akte braucht es dafür keine zweite fixierte Spalte | Die Zeile trägt höchstens Stand und nächsten Schritt, beide immer im Bild. Alles andere steht in der Akte |
| 26 | Kopf und Körper gleich breit, gerechnete Kopfbreite, F:1020-1026 | fällt | Reparatur an `rc-table`; Subgrid lässt Spalten von selbst fluchten (`kern/moderne.md`, Browsertechnik) | |
| 27 | Kopfwerkzeuge folgen der Dichte, F:1027-1030 | fällt | Reparatur an antd-Symbolen, die es nicht mehr gibt | |
| 28 | Kopfzelle sortiert nur über ihren Inhalt, F:1031-1037 | fällt | Gleiches; im eigenen Kopf ist die Zelle das Ziel und der Abstand gehört zum Baustein | |
| 29 | Aufklappsymbol im Baum folgt der Dichte, F:1038-1041 | fällt | Aufklappen ist eine Taste und hat ihr Maß von dort | |
| 30 | Fokus nie unter dem stehenden Kopf, `scroll-margin-top`, `useFokusUnterKopf`, F:1042-1046 | wandert in einen Baustein | Bedingung (BT2), aber keine Seite muss sie kennen; gilt neu auch für die Zeitlinie unten | |

### Griffgröße

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 31 | Staffel 30 / 48 / 72, F:1047-1049 | neu gefasst | 72 px sind 19 mm und bleiben; 36 statt 30 bei der Maus, und Schrift und Abstand wachsen mit (Regel 6) | Drei Hände: Maus 36, Hand 48, Handschuh 72. Zwischen zwei Zielen mindestens 8 px mit der Hand, 16 px mit Handschuh. Schrift wächst mit |
| 32 | Kein `size="small"`, Schuldmenge, F:1049-1052 | fällt | Eigene Bausteine haben keine Kleinfassung | |
| 33 | Zähltaste immer mindestens 72 px, am unteren Rand, F:1053-1056 | wandert in einen Baustein | Gezählt wird ohne Hinsehen (HH7); „Feld, Art Zähler“ mit der Angabe „Massenerfassung“ | |
| 34 | Zoom nie gesperrt, F:1057-1060 | bleibt | Wer schlecht sieht, zieht groß (LL12) | |
| 35 | Felder 16 px auf Touch, F:1060-1063 | wandert in einen Baustein | Die Grundschrift ist nun 16, 18 und 20 px; das Feld darf nur nie die kleine Stufe nehmen, sonst zoomt iOS | |
| 36 | Stufe folgt dem Gerät, nie der Person; Handschuh nur auf Wahl, F:1064-1069 | bleibt | Springende Größen kosten Treffer (HH5) | |
| 37 | Navigationsrahmen ohne Ausnahme, F:1070-1072 | bleibt | Geht in Nr. 31 auf; der Prototyp verstößt dagegen, siehe unten | |
| 38 | Knopfboden, Schaltermaße, Umbruch in fester Breite, F:1073-1077 | fällt | Reparatur an antd | |
| 39 | Klappkopf, F:1078-1081 | fällt | Reparatur an antd | |
| 40 | Beschriftetes Kästchen, F:1082-1087 | fällt | Reparatur an antd; die ganze Beschriftung bleibt Ziel, das trägt „Wahl“ | |
| 41 | Schließkreuz eines Hinweises, F:1088-1093 | fällt | Reparatur an antd; im neuen Hinweis ist Schließen eine normale Taste | |
| 42 | Handgebautes Bedienziel, Kennungs-Link, Auswahlziel, F:1094-1101 | neu gefasst | Die Regel erlaubt Handarbeit und beschreibt sie; besser gibt es keine | Außerhalb der Bausteine entsteht nichts, das man drückt |
| 43 | Brotkrume folgt der Staffel, F:1102-1107 | fällt | Der Ortspfad entfällt, die Ortszeile sagt, wo man ist (`ansichten/15-rahmen.md:175`) | |
| 44 | Tastenkürzel als Marke, nie nacktes `kbd`, F:1108-1110 | wandert in einen Baustein | Die Taste zeigt ihr Kürzel selbst, so lernt man es beim Arbeiten | |

### Begriffe

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 45 | Rollen-Vokabular mit Darf-Zeile, F:1116-1129 | bleibt | Falsch verstandene Rechte sind im Einsatz teuer; 14 Zeilen Text gehen in die Wortliste, die der Typ schon erzwingt | |
| 46 | „Vorgabe“ statt „Standard“ oder „Default“, F:1130-1134 | bleibt | Ein Wort je Sache (FS9), Eintrag der Wortliste | |
| 47 | Meldung und Lage, „In die Lage übernehmen“, F:1135-1141 | bleibt | Verwechslung von Meldung und Feststellung verfälscht das ETB, Eintrag der Wortliste | |

### Handlungen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 48 | Knöpfe nennen die Handlung, Rückfrage nie „Ja“ oder „OK“; Unterschiede ohne Hover, F:1145-1152 | neu gefasst | Der Kern bleibt und wird schärfer: Wer das Ding auf der Taste liest, prüft vor dem Druck (SF2, `kern/moderne.md`, Vorschlag 7) | Eine Taste nennt Verb, Ding und wo nötig Ziel: „R-014 nach Klinikum Nord verlegen“. Nie „Speichern“, „Ja“, „OK“, nie einen Zustand |
| 49 | „Quittieren“ heißt Empfang bestätigt, Erinnerung „erübrigt“, F:1152-1153 | bleibt | Fachwort (FS9); „Gesehen“ am Alarm ist ein zweites Wort mit anderer Bedeutung und muss mit in die Wortliste | |
| 50 | Gelöste Zeile hält ihren Platz, „Rückgängig“ nie unter demselben Finger, F:1176-1183 | wandert in einen Baustein | Mit Handschuh tippt man doppelt; die Quittung setzt den Rückweg an eine andere Stelle und hält die Höhe | |
| 51 | Rückgängig mit `nur_wenn_frei`, Austragen und Entlassen vollständig zurück, zehn Minuten, F:1185-1195 | neu gefasst | Bedingung (SF1, MP3); die Wege im Einzelnen gehören in `kraefte/AGENTS.md`, hier reicht der Satz | Rückgängig stellt den Zustand davor her und lehnt ab, wenn inzwischen jemand weitergearbeitet hat, mit dem jetzigen Ort. Es steht am Ding, solange der Server es annimmt. **(Gegenprüfung)** „Zehn Minuten“ galt nicht überall: nie nach dem Ausrücken und nie für einen Austritt mit Anlass (F:1190-1192). Eine Taste, die dann ablehnt, ist ein falsches Versprechen |
| 52 | Beenden: fünf Arten mit Verb, Ort und Sicherung, F:1164-1174 | neu gefasst | Die Arten und Sicherungen tragen, der Ort wird für alle gleich; Rot entfällt, weil es nur noch „handeln“ heißt (Regel 1) | Tabelle am Ende. Alles steht im letzten Abschnitt der Akte, „Beenden“, nie als Haupttaste, nie rot |
| 53 | Ab drei Handlungen hinter ⋮, Bedingungen für das Menü, F:1154-1163 | fällt | Ein Zeichen ohne Wort versteckt, was zu tun ist; die Akte zeigt die Handlungen offen | |
| 54 | Kontextmenü über den Baustein, eine Quelle für Knopf und Menü, F:1197-1214 | neu gefasst | Am Rechner ein guter zweiter Weg; der Streit um Ausnahmen je Fläche fällt | Rechtsklick und Kontextmenü-Taste zeigen die Handlungen des Dings, nie eine, die es sonst nicht gibt. Auf Verweis, Feld und markiertem Text bleibt das Menü des Browsers |
| 55 | Langer Druck 550 ms öffnet das Menü, F:1198, 1211-1214 | neu gefasst | Verborgene Geste, sie stört das Markieren; auf Touch öffnet Tippen die Akte | Langer Druck wirkt nur auf der Karte |
| 56 | `KartenAktion[]`: Handlungen einmal beschrieben, F:1215-1221 | wandert in einen Baustein | Sonst zeigen Karte und Menü Verschiedenes; das Ding trägt seine Handlungen, Zeile, Akte und Menü lesen sie | |
| 57 | Verknüpfung an beiden Enden sichtbar, verlinkt, änderbar, auch im Stamm, F:1222-1239, 1249-1253 | bleibt | Wer das Fahrzeug offen hat, muss die Besatzung ändern können; kürzer, weil „Wort“ jede Nennung zum Verweis macht | |
| 58 | Fehlendes Ziel in der Auswahl anlegen, F:1240-1248 | wandert in einen Baustein | Kein Abbruch mitten im Vorgang; trägt „Wahl“ | |
| 59 | Ein Sprung ist keine Handlung, F:1255-1256 | fällt | Gezählt wird nicht mehr; Verweis und Taste sehen verschieden aus | |
| 60 | Genau eine Primäraktion, höchstens zwei Knöpfe im Kopf, F:1261-1265 | neu gefasst | Regel 2 sagt „je Ansicht“, übernimmt aber jemand in der Akte einen Wert, gäbe es zwei helle Tasten | Es gibt eine helle Taste. Ist eine Eingabe offen, gehört sie ihr, und die Taste der Seite wird gewöhnlich |
| 61 | Der Kopf öffnet und sendet nie ab, F:1268 | neu gefasst | Wer absendet, muss sehen, was | Die Taste, die absendet, steht bei ihrer Eingabe, am Handy über der Bildschirmtastatur |
| 62 | Nebenwege über `weitere`, Weichen je Breite und Stufe, F:1269-1284 | neu gefasst | Ein Ort statt vier Fälle; sonst sucht man „Drucken“ am Tablet woanders als am Rechner | Drucken, Ausgeben und seltene Wege stehen in jeder Breite unter „Mehr“ in der Ortszeile |
| 63 | Anker in der Zeile bedient den Klick allein, F:1266-1267 | wandert in einen Baustein | Ein Tipp darf nicht zwei Dinge tun; trägt „Zeile“ | |
| 64 | Ziehen nur mit `ZugPointerSensor`, F:1257-1260 | wandert in einen Baustein | Sonst geht der nächste Klick verloren; trägt „Tafel“, zusammen mit dem Weg ohne Ziehen (BT4) | |
| 65 | Eine Sektion wickelt ihren Seitenrahmen selbst, Admin-Pfade, F:1285-1288 | fällt | Aufbau der heutigen Verwaltung; die Route nennt künftig ihre Seitenform | |

### Ändern und Eingeben

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 66 | In der Zelle schwebt die Bearbeitung im Popover, F:1292-1303 | neu gefasst | Ein Fenster über Nachbarzeilen verdeckt, was man vergleicht; geblieben ist: nichts springt (MP2) | In der Zeile lässt sich nur der Stand setzen, alles andere in der Akte. Zeilen ändern dabei nie Höhe oder Platz |
| 67 | Overlays erst bei Bedarf, stückweises Zeichnen, F:1304-1314 | wandert in einen Baustein | Tempo ist Bedingung (SF9), der Weg dahin nicht: ein Menü je Liste, nur Sichtbares gezeichnet | |
| 68 | Ein leeres Feld sagt, dass man es schreiben kann, F:1315-1321 | neu gefasst | Der Stift neben jedem Wert fällt, weil die Unterkante es sagt; „—“ bleibt für unbekannt | Leer und änderbar: „eintragen“ mit Unterkante. Leer und nur lesbar: „—“ |
| 69 | `InlineAngabe` und `BemerkungZelle`: kein Speichern beim Verlassen, Fehler und Grund am Feld, Fokus zurück, Konflikt, F:1322-1334, 1338-1341 | wandert in einen Baustein | Alles Bedingungen (SF4, SF5, MP1); ein Baustein „Angabe“ statt zweier mit 1.531 Zeilen und 20 Zeilen Anleitung | |
| 70 | Kein Bedienziel im Wertknopf, F:1334-1338 | wandert in einen Baustein | Telefonnummer antippen darf nicht das Feld öffnen; Verweis und „ändern“ stehen nebeneinander | |
| 71 | Einsatzdaten und Einheit nur zeilenweise, Koordinate als Paar, F:1342-1351 | neu gefasst | Zwei Ausnahmen werden zur Regel für alle; nur so überschreibt niemand fremde Felder | Eine Änderung schickt genau ihre Angabe und den Wert, den man gesehen hat. Was fachlich zusammengehört (Koordinate, Soll-Stärke), ist eine Angabe |
| 72 | Jede Ortsangabe über `Ortsfeld`, Suche nur auf Absenden, Abbildungen, Liste der Einbauorte, F:1352-1360, 1362-1375, 1379-1380 | wandert in einen Baustein | Nutzungsregeln von Nominatim (TE10) und ein Verhalten überall; keine Seite braucht die Einzelheiten | |
| 73 | Personenbezogene Adressen nie an die Ortssuche, F:1360-1362 | neu gefasst | Datenschutz (PD3). Heute vergisst man `ohneSuche`, und die Suche läuft; eine Pflichtangabe ohne Vorgabe lässt den Bau scheitern | Jedes Ortsfeld muss angeben, ob der Ort zu einer Person oder zu einer Sache gehört. Bei einer Person gibt es keine Suche und keine Vorschau |
| 74 | Gekoppelte Geräte ohne Ortssuche, F:1375-1379 | wandert in einen Baustein | Die Grenze setzt der Server (MP8), das Feld blendet die Suche nur aus | |
| 75 | Mengen über `MengenFeld`, ohne Stufenknöpfe, F:1381-1384 | wandert in einen Baustein | Beschriftung und ganze Zahlen bleiben; das Verbot der Stufenknöpfe galt nur ihren englischen Namen, der neue Zähler hat „−“ und „+“ mit eigenem Namen | |
| 76 | Dezimalzahlen mit Komma, `zahlText` statt `toFixed`, F:1385-1390 | wandert in einen Baustein | „1.20 km“ wird als 1.200 gelesen (FS10); Feld und Zahl können nur Komma | |

**Nicht berührt:** der Verweis auf Herleitungen (F:891-893) und der auf die Sprungpalette (F:1112).

## Wo Entwürfe gegen bleibende Regeln verstoßen

1. **Anrede.** „Du liest mit.“ und ähnliche Texte stehen in `03-einsatz-und-planung.md:246`, `04-kraefte.md:34`, `05-mittel.md:40`,
   `09-lage-gefahren.md:95`, `10-karte.md:256`, `11-lagebild-berichte.md:398`, `12-kommunikation.md:376`, `13-geraete.md:563` und
   `14-verwaltung.md:224`, dazu an weiteren Stellen. Statt „Du liest mit“ steht: „Nur lesen“. Die Helfer-App
   spricht weiter mit Du (`13-geraete.md:640`), sie ist eine eigene App.
2. **Abstand mit Handschuh.** Der Prototyp setzt 12 px (`app.css:15`), in der Handlungsliste 4 px zwischen zwei Tasten (`:136`),
   in der Wahl 2 px (`:37`). Nötig sind 16 px (HH2).
3. **Leiste unten am Handy.** Sie ist fest 62 px hoch (`app.css:175`) mit 13 px Schrift (`:176`). Mit Handschuh müssten es
   72 px sein, und 13 px ist keine der fünf Stufen. Aus dem CSS gelesen, nicht im Bild geprüft.
4. **Verweis ohne eigenes Maß.** `app.css:41` gibt ihm keine Zielhöhe, drei spätere Zeilen flicken sie je Stelle nach (`:206`,
   `:207`, `:212`). Genau so sind die Zeilen 38 bis 43 dieser Liste entstanden.
5. **Frist für Rückgängig.** Zehn Minuten in `05-mittel.md:44`, sechs Sekunden in `12-kommunikation.md:79`, dauerhaft in
   `06-zeitplaene.md:150`. Vorschlag: am Ding, solange der Server es annimmt (heute meist zehn Minuten, Gegenprüfung), danach „Zurücknehmen“ als zweiter Eintrag.
6. **Sortieren.** `05-mittel.md:134` und `09-lage-gefahren.md:268` streichen es, `03-einsatz-und-planung.md:428` und `04-kraefte.md:182` behalten es.
   Vorschlag: Nr. 18 gilt für alle.

## Wo das Streichen wehtun kann

| Zeile | Gefahr | Was vorher stehen muss |
| --- | --- | --- |
| 53, 66 | Fallen ⋮ und Bearbeiten in der Zeile auch bei Betroffenen, führt jede Handlung über die Akte und schreibt eine Protokollzeile (PD1) | Der Seitenblick aus `07-betroffene.md`, Ansicht 2, der nur Listendaten zeigt |
| 73 | Ohne Pflichtangabe schickt ein neues Feld eine Patientenadresse an einen fremden Dienst | Pflichtangabe im Baustein und ein Test, der ohne sie nicht baut |
| 51 | Verschwindet der Satz, bevor der Server jeden Rückweg prüft, nimmt Rückgängig fremde Zuordnungen weg | Prüfung am Server für jeden neuen Rückweg |
| 52 | Endgültiges ist nicht mehr rot | Zweite Handlung mit dem Namen des Dings, Abstand zu umkehrbaren Tasten; in einer Übung mit Handschuh prüfen |
| 16, 20 | Wer heute nach Kennzeichen oder Träger vergleicht, verliert die Spalte | Nutzung ist nicht geprüft; Stammdatenlisten vorher mit einem Materialwart durchgehen |
| 14, 13 | Wer die Stärke-Schreibweise nicht kennt, tippt auf eine Kopfzahl ohne Akte dahinter | Sichtbare Schreibweise je Seite bleibt Pflicht |
| 2 | Ohne die 15 Kriterien fällt eine Prüfung weg, die niemand ersetzt hat | Browserlauf steht und ist grün, bevor die Liste geht |
| 26 bis 29, 38 bis 41 | Solange antd in den Bausteinen steckt, sind die Fehler noch da | Text erst löschen, wenn die letzte Seite umgezogen ist; bis dahin gelten beide Systeme getrennt |

Betroffene Entscheidungen, die dann abzulösen oder anzupassen sind: ADR-0062 (Tabellenzeilen am Touchschirm: fixierte Aktionsspalte, Popover in der Zelle, Spaltenzähler),
ADR-0067 (Abstandsraster), ADR-0070 (Knopfreihe).

## Die neuen Regeln dieses Pakets

<!-- neu-anfang -->
**Texte**
1. Die Oberfläche zeigt, sie erklärt nicht. Erlaubt sind Zustand, Fehler, Sperrgrund, die Folge einer endgültigen Handlung und der Hinweis auf Protokollierung. Der Rest steht in der Hilfe.
2. Niemand wird angesprochen, weder mit Du noch mit Sie.
3. Eine Taste nennt Verb, Ding und wo nötig Ziel. Nur an der offenen Angabe steht „Übernehmen“ allein, das Ding steht daneben und im vorgelesenen Namen. (Gegenprüfung) Nie „Speichern“, „Ja“, „OK“, nie einen Zustand.
4. Jedes Fachwort, Kürzel und jede Rolle hat einen Namen, und der steht in der Wortliste.

**Bedienen**

5. Was man drückt, kommt aus einem Baustein. Maus 36, Hand 48, Handschuh 72 px; zwischen zwei Zielen 8 px mit der Hand, 16 mit Handschuh. Die Hand wird am Gerät gewählt, Handschuh nie geraten. Der Zoom ist nie gesperrt.
6. Es gibt eine helle Taste. Ist eine Eingabe offen, gehört sie ihr und steht bei ihr.
7. Ein Ding beschreibt seine Handlungen einmal; Zeile, Akte und Rechtsklick zeigen dieselben, langer Druck wirkt nur auf der Karte. Seltene Wege der Seite stehen unter „Mehr“.
8. Die Zeile trägt höchstens Stand und nächsten Schritt, alles andere die Akte. Bei Betroffenen geht jede Handlung aus der Liste ohne Abruf der Akte.
9. Eine Änderung schickt genau ihre Angabe und den Wert, den man gesehen hat. Übernommen wird bewusst, nie beim Verlassen des Feldes.
10. Leer und änderbar heißt „eintragen“, unbekannt heißt „—“.

**Finden**

11. Jede Liste beginnt ungefiltert. Was filtert, steht in Worten mit „8 von 41“ da und in der Adresse, die Personensuche nie.
12. Eine Tabelle steht nur zum Vergleichen: Kopf und Kennung stehen, der Kopf sortiert. Wird es eng, bricht die Zeile um; nur eine Matrix rollt in sich.
13. Jede Nennung eines Dings führt zu ihm. Eine Verknüpfung ist an beiden Enden sichtbar und änderbar; fehlt das Ziel, legt man es in der Wahl an.

**Beenden und zurück**

14. Beenden steht im letzten Abschnitt der Akte, nie als Haupttaste, nie rot, nach dieser Tabelle:

| Art | Wort | Sicherung |
| --- | --- | --- |
| Zuordnung lösen | „Aus … lösen“, „Abziehen“, „Austragen“ | sofort, Rückgängig |
| Kraft entlassen | „… entlassen“, Material „Aus dem Einsatz nehmen“ | sofort mit Rückgängig, wenn der Server den Stand davor herstellt, sonst zweite Handlung. Eine Einheit zeigt vorher immer die Folge für alle Untereinheiten (Paket F, Nr. 194, Gegenprüfung) |
| Gebilde beenden | „Schließen“ umkehrbar, „Auflösen“ endgültig | Schließen: Rückgängig. Auflösen: Folge und zweite Handlung |
| Fehlanlage | „Stornieren“ | zweite Handlung |
| Eigene Buchung | „Zurücknehmen“ | zweite Handlung, Grund nur, wo das Fach ihn verlangt |

15. Rückgängig stellt den Stand davor her und lehnt ab, wenn inzwischen jemand weitergearbeitet hat. Es steht am Ding, solange der Server es annimmt (Gegenprüfung), und nie unter dem Finger, der gerade getippt hat.

**Ort und Zahl**

16. Jedes Ortsfeld gibt an, ob der Ort zu einer Person oder zu einer Sache gehört. Bei einer Person gibt es keine Suche und keine Vorschau.
17. Zahlen schreibt nur der Baustein: Komma, Stärke mit Summe.

**Abnahme**

18. Jede Ansicht wird auf Führungswagen, Tablet mit Handschuh, Handy und mit der Tastatur geprüft: Griffe bis zur Haupthandlung, erste Sache im ersten Bild, Menge an Rot, Endgültiges mit zweiter Handlung, dazu leer, ohne Netz, ohne Recht und sehr viele.
<!-- neu-ende -->
