# Einsatztagebuch, Übergabe und Tageswechsel

## Kern

- Das Tagebuch bekommt die ganze Breite. Von und An stehen immer ausgeschrieben da, heute sind sie in fast jeder Zeile abgeschnitten.
- Geschrieben wird in einer Zeile, die sich als Satz liest: Zeit, Art, von wem, an wen, worüber, was. Mit Handschuh nimmt sie erst Platz, wenn jemand schreibt.
- Wer einen Eintrag antippt, bekommt alles dazu an Ort und Stelle: Verfasser, Dateien, Verweise und die drei Folgen Berichtigen, Auftrag, Erinnerung. Die Fenster dafür entfallen.
- Kommt ein Funkspruch dazwischen, legt eine Taste den halben Text beiseite. Die Berichtigung stört die laufende Eingabe nicht mehr.
- Ein neuer Tag ist eine sichtbare Grenze mit Datum, im Tagebuch, auf der Zeitlinie und im Zeitfeld.
- Neu ist die Übergabe: Punkt für Punkt übernehmen, was offen, zurückgestellt und als Nächstes dran ist. Am Ende steht ein Eintrag im Tagebuch.

## Was es heute gibt und wo es bleibt

| Heute (Beleg) | Neu |
| --- | --- |
| Tagebuch (`/etb`, `pages/EtbPage.tsx`) | Ansicht 1, umgebaut |
| Sprung „Entscheidungen“ in der Navigation (`einsatz/sprungmarken.ts:112`) | entfällt als Navigationspunkt; Wahl „Entscheidung“ im Tagebuch, Treffer in der Suche, alte Adresse gilt |
| Erfassungsleiste mit Reitern für Entwürfe (`Schnellerfassung.tsx`, `EtbEntwurfsTabs.tsx`) | Ansicht 2, umgebaut |
| Dialog Bausteinlücken (`BausteinPlatzhalterModal.tsx`) | entfällt; Lücken stehen im Text (Ansicht 2) |
| Berichtigung in der Erfassungsleiste | am Eintrag (Ansicht 3) |
| Dialoge Wiedervorlage und Auftrag (`WiedervorlageModal.tsx`, `AuftragAusEtbModal.tsx`) | entfallen; Zeile am Eintrag (Ansicht 3). „Wiedervorlage“ heißt überall „Erinnerung“, wie an Meldung und Auftrag |
| Druckansicht (`/etb/druck`, `EtbDruckPage.tsx`) | Ansicht 6, umgebaut |
| Tageswechsel, Übergabe einer Stelle | fehlen; Ansichten 4 und 5, neu |

Angesehen: Rundgang 019 und 055 (Führungswagen, Handy), `shots/*/02-etb.png` (Führungswagen am Tag und mit Handschuh, Tablet und Handy mit Handschuh), Dialogbilder
aus `docs/anwender/bilder/einsatztagebuch/`, dazu der Prototyp in drei Größen. Kein Bild gibt es von: Auftrag aus Eintrag, Bausteinliste, leerem und
gesperrtem Tagebuch, Netz weg, Handy beim Schreiben. Diese sind nur aus dem Code gelesen.

## 1 Tagebuch

**Form:** Strom. **Aufgabe:** Nachlesen, was wann von wem kam, und das Nächste festhalten. Wer das Tagebuch führt, hat es die ganze Schicht offen; die Führung sucht darin einzelne Dinge.

**Was heute bricht**
- Von und An sind bei 1440 px in allen 10 ausgefüllten Zeilen des Bilds abgeschnitten („System → Sanitätsz…“). Der Empfänger fehlt also gerade bei der Anordnung (Rundgang 019).
- Mit Handschuh am Tablet passen zwei Einträge ins Bild. Die Erfassung nimmt rund 350 von 800 px, auch wenn niemand schreibt (`shots/tablet-handschuh/02-etb.png`).
- Fünf Farben für Eintragsarten, darunter Rot für „Berichtigung“ (Rundgang 019). Farbe sagt hier nichts über die Lage.
- „Nach oben“ liegt auf dem Vermerk der vorletzten Zeile (beide Bilder am Führungswagen).
- Um an den Rest eines Eintrags zu kommen, gibt es vier Wege: „mehr“, „+1“, ⋮ und den Hinweis beim Zeigen. Der Verfasser steht in der Spaltenzeile nur in den letzten beiden (`etb/AGENTS.md`, Spaltenzeile).
- Wartende Einträge stehen doppelt: als Zeile und in einem Kasten darunter (`EtbPage.tsx:1677-1715`).
- Der Prototyp ist hier selbst schwach: die Zeit rückt bei Anordnungen ein, die Quittung liegt über den jüngsten Zeilen (`app.css:125`), Suche, Meldeweg und Verfasser fehlen, und eine
  Berichtigung wäre dort eine „Meldung“ ohne Verweis (`app.js:246`). Das wird hier ersetzt.

**Neuer Entwurf, Rechner**
```
 ETB   44 Einträge, 155 vom System ausgeblendet                        [ Im Tagebuch suchen        / ]  [Drucken]
 [Alle 44] Meldung 21  Anordnung 7  Entscheidung 7  Lage 9   System 155      Zeitraum   Stelle    Reihenfolge: Nr.
 ── Mittwoch, 23. Dezember 2026, erster Einsatztag ───────────────────────────────────────────────────────────────
 2129  191  Entscheidung  Vermerk Einsatzleitung                   Weitere Sanitätsgruppe über die Leitstelle …
 2132  194  Anordnung     System an RH-Trupp Fläche 1              Flächensuche am Ostufer zwischen …    Auftrag 6, offen
 2134  196  Meldung       Betreuungsgruppe an Einsatzleitung, Funk Gesamtschule: 71 Personen …           Meldung 11
 ── Neu seit 2134, 3 Einträge ─────────────────────────────────────────────────────────── [Bis hier gelesen] ──────
 2141  197  Meldung       Rettungshundegruppe an Einsatzleitung …  Fläche 1 sucht am Ostufer …           Meldung 12
 2149  199  Lage          Vermerk Einsatzleitung                   Regen lässt nach, Pegel stagniert …   Erinnerung 2230
 ~~~ Zeitlinie, 48 px hoch ~~~~[ sichtbar ]~~~~~~~~~~~~~~~~~ 2203  2 neu ┄┄ 2219 Lagebesprechung ┄┄ 2230 Erinnerung
 Schreibzeile (Ansicht 2)
```
- Älteste oben, neueste unten bleibt. Die Zeit steht immer in derselben Flucht, nichts rückt ein.
- Arten stehen als Wort, ohne Farbe. Anordnung und Entscheidung tragen halbfetten Text, weil andere danach handeln. Farbe hat nur, was Lage ist: eine Sofortmeldung, die niemand quittiert hat, steht rot gefüllt „Sofort“, danach umrandet „Empfang bestätigt 1712“. Dafür muss der Server Dringlichkeit und Quittung der Meldung am Eintrag mitliefern; heute fehlt beides (`crates/lifeline-fachmodule/src/etb/mod.rs:249-335`).
- Von und An stehen, wie sie gespeichert sind, auch „System“ als Absender eines Auftrags aus der Anwendung. Die Anzeige setzt nie eine Stelle ein, die nicht im Eintrag steht. Sind beide gleich, heißt es wie heute „Vermerk Einsatzleitung“. Beide brechen auf zwei Zeilen um, sie enden nie mit „…“. Der Meldeweg steht als Wort dahinter. Der Verfasser steht am geöffneten Eintrag und im Druck.
- Lange Texte (Lagebericht, Befehl) zeigen Titel und zwei Zeilen; Öffnen zeigt alles.
- Die Suche nimmt Wörter und versteht Eingrenzungen als Vorschlag: „Rettungsst“ bietet „von oder an Rettungsstaffel“, „2000“ bietet „seit 2000“, dazu „seit letzter Lagebesprechung“ und neu „seit letzter Übergabe“. Jede Eingrenzung steht als entfernbares Wort in der Filterzeile, mit „7 von 44, Filter aufheben“. Fundstellen sind im Text markiert.
- „Berichtigung“ steht in der Filterzeile, sobald es eine gibt; eine Null kostet keinen Platz.
- „System“ blendet Systemeinträge ein, leiser und ab drei in Folge gebündelt, wie heute. Die Lücken der Nummern erklärt der geöffnete Eintrag: „davor 2 Systemeinträge zeigen“.
- Wer hochgerollt ist, dem springt nichts weg: „2 neu“ steht als Taste am Jetzt der Zeitlinie und führt ans Ende. „Nach oben“, „Zur Marke springen“ und das schwebende Banner entfallen, die Linie trägt diese Sprünge.
- Platz: etwa 16 einzeilige Einträge bei 1440 × 900 (gerechnet mit 36 px je Zeile, nicht gebaut), heute 12 ganze im Bild.

**Handy und Handschuh**
```
 ETB  44 Einträge          [Suchen]      Mit Handschuh am Tablet dieselben Spalten in 20 px Schrift.
 ─ Mittwoch, 23.12. ───────────────      Die Filterzeile wird zur Taste „Filtern“ und öffnet eine
 2144  Meldung                 198      Fläche mit 72 px hohen Zeilen. Die Schreibzeile ist zu,
 Sanitätsgruppe UHS                      es bleibt „Eintragen“ rechts neben der Linie. Gerechnet
 an Einsatzleitung, Funk                 stehen so 6 Einträge im Bild statt 2.
 UHS Turnhalle: acht Patienten in
 Behandlung, zwei zum Transport.         Ein gesetzter Filter bleibt auch am Handy sichtbar:
 Meldung 13                              „7 von 44, aufheben“ direkt unter dem Titel.
 ~~~~[ ]~~~~~ 2203 ┄┄   [Eintragen]
```

**Haupttaste:** „Eintragen“. Sie wird erst hell, wenn Text in der Schreibzeile steht. „Drucken“ ist nie hell.

**Tastatur:** `/` außerhalb eines Felds springt in die Suche. Pfeil hoch aus der leeren Schreibzeile geht zum letzten Eintrag, Pfeile wandern, Eingabetaste öffnet, Esc führt zurück ins Schreiben. B, A und E (Berichtigen, Auftrag, Erinnerung) gelten nur, solange ein Eintrag den Fokus hat, und stehen an den Tasten.

**Zustände**
- *Leer:* „Noch kein Eintrag“, Cursor steht in der Schreibzeile; keine Kachel dazwischen. Mit Filter: „Kein Eintrag passt“, daneben „Filter aufheben“.
- *Lädt:* Datum, Filterzeile und Schreibzeile stehen sofort und sind benutzbar, die Zeilen kommen dazu. *Fehler:* Grund und „Erneut laden“ über dem Strom, Geladenes bleibt.
- *Netz weg:* „Stand 2149, ohne Netz“ oben. Eigene neue Einträge stehen unten mit „vorgemerkt“ statt Nummer. Nie geladen heißt „auf diesem Gerät nicht geladen“, nicht „leer“. Die andere Reihenfolge ist ohne Netz gesperrt, wenn sie nie geladen war.
- *Abgelehnt:* Grund an der Zeile, dort „Erneut senden“, „Nur ins Tagebuch“ (wenn die Meldung das Problem war) und „Verwerfen“ mit zweiter Handlung. Der Kasten darunter entfällt, „1 abgelehnt“ steht im Kopf und führt hin. „alles übertragen“ entfällt: Ruhe braucht kein Wort.
- *Kein Recht:* statt der Schreibzeile ein Satz („Nur lesen: Einsatz seit 2310 abgeschlossen“). Mitarbeit sieht an fremden Einträgen „Berichtigen“ gesperrt mit Grund, heute fehlt es stumm. Führt eine andere Stelle, heißt die Taste „Eintrag beantragen“.
- *Viele:* es lädt beim Hochrollen nach, die Lesestelle bleibt. „Ältere laden“ steht als Taste für die Tastatur weiter da.

**Zeitlinie:** Hier ist sie der Regler des Stroms, deshalb nur 48 px hoch. Links die Dichte der Einträge, eine Klammer für den sichtbaren Teil, Striche für Suchtreffer, die Lesemarke und die Tagesgrenze. Rechts Erinnerungen, Lagebesprechung, Ablösung. Tippen links rollt zum Eintrag, rechts öffnet es die Sache. In Worten: „Tagebuch von 1659 bis 2203, sichtbar 2059 bis 2149“.

**Entfällt oder wandert:** Stundenzeilen „2100“ (Stunden stehen auf der Linie). ⋮, „+1“, „mehr“ und der Hinweis beim Zeigen (geöffneter Eintrag; Rechtsklick öffnet dieselben Tasten). Umschalter „Nr./Zeit“ heißt „Reihenfolge“ und sitzt in der Filterzeile, am Handy unter „Filtern“; „1 Nachtrag weiter oben“ bleibt als Hinweis an der Linie. „Arbeitsmodus“ verliert seinen Zweck, weil die linken Spalten weg sind; Vollbild und zweites Fenster bleiben über die Suche.

## 2 Schreibzeile

**Form:** Erfassung, fest am Strom. Auf jeder anderen Einsatzseite steht dieselbe Zeile, dort ohne Zusätze. **Aufgabe:** Einen Funkspruch mitschreiben, während er gesprochen wird.

**Was heute bricht**
- Vier Reihen übereinander, rund 160 px; „Weg“ fällt bei 1440 px allein in eine eigene Reihe (Rundgang 019).
- In Ruhe stehen 19 Bedienstellen da (gezählt im Rundgang 019), vier davon Textlinks in der Fußzeile, die mit dem Eintrag selten zu tun haben.
- Reiter für Entwürfe verlangen, vor dem Unterbrechen eine Ablage anzulegen. Der Funk wartet nicht.
- Ein Baustein mit Lücken öffnet einen Dialog über dem Tagebuch, während gesprochen wird.
- Der Prototyp kennt kein „An“ bei der Meldung, keinen Weg, als Absender nur eigene Einheiten und statt Beschriftungen nur Platzhalter (`app.js:181-182`). Damit wären weder die Pflicht zu Von und An noch die Lesbarkeit der Felder erfüllt.

**Neuer Entwurf, Rechner:** zwei Reihen, rund 108 px, dieselbe Höhe in Ruhe und beim Schreiben.
```
 [2203 jetzt] [Meldung] Anordnung  Entscheidung  Lage   von [Rettungsst|    ] an [ELW 1] über [Funk]  [✓ Meldungseingang] [Dazu]
 [ Pumpe am Mühlbachweg läuft wieder, zwei Keller frei                                              ]  [Eintragen  ↵]
                                                           2 beiseite: 2158 „Transport mit 83-2 …“, 2201 „Leitstelle …“
```
- Der Meldeweg ist nie vorbelegt, wie heute; „Funk“ in der Skizze hat jemand gewählt. Tab läuft von links nach rechts in den Text. Der Cursor beginnt im ersten leeren Pflichtfeld. Vorbelegt wird nach Art wie heute: Meldung an die eigene Stelle, Anordnung von ihr, Entscheidung und Lage beides.
- **Von schlägt zuerst vor, wer zuletzt gesprochen hat**, dann Einheiten im Einsatz, Stammdaten, externe Stellen. Freitext geht immer. Die Buchstabierhilfe sitzt am Ende dieser Liste statt als zweites Zeichen neben jedem Feld.
- `@` für Rufnamen, `/` für Arten, Zeit, Felder und Bausteine bleiben. Ein Befehl wird nie Text im Tagebuch; ein unbekannter bleibt stehen, der Grund steht darunter.
- **Bausteine:** „/ankunft“ setzt den Text mit Lücken ein: „[Einheit] um 2203 an [Ort] eingetroffen“. Tab springt von Lücke zu Lücke. Mit offener Lücke fragt die Taste „Lücke Ort offen, trotzdem eintragen“. Bausteine liegen auch unter „Dazu“, zuletzt benutzte zuerst.
- **Dazu** trägt den Rest: Datei anhängen (höchstens 10), Veranlassung, Baustein, „Von, An und Weg halten“ (früher „Werte behalten“), eigene Stelle ändern, Vorschau bei Formatierung, „Als Lagebericht schreiben“. Was gesetzt ist, steht danach sichtbar in der Zeile, etwa „2 Dateien“ oder „wird gehalten“ an den Feldern.
- **Beiseitelegen** (Taste neben dem Text oder „/beiseite“; Strg+Umschalt+B gehört dem Browser) räumt die Zeile mit einem Griff und legt Text, Felder und Dateien darunter ab. Antippen holt zurück und tauscht. Verwerfen fragt nur, wenn Text darin steht.
- **Nichts geht verloren:** Text, Felder und Beiseitegelegtes überleben Neuladen, Seitenwechsel und abgelaufene Sitzung, je Person auf dem Gerät. Wer sich selbst abmeldet, während Entwürfe liegen, wird vorher gefragt; gesendete, noch wartende Einträge bleiben auch danach in der Warteschlange.
- **Nachtrag:** weicht die Zeit ab, heißt die Taste „Eintragen als 1912“, daneben „Nachtrag, vor 14 Minuten“. Zeit in der Zukunft fragt einmal nach, unlesbare Zeit sendet nicht. Gleich wie heute, nur an einer Stelle gesagt.
- **Antwort:** ein eben eingetragener Funkspruch bietet „Antworten“; das setzt Anordnung und den Absender als Empfänger. Neu.
- **Nach dem Eintragen** steht der Eintrag sofort unten im Strom, erst mit „wird übertragen“, dann mit seiner Nummer. „Berichtigen“ steht am eigenen letzten Eintrag offen da. Es gibt kein Band, das Zeilen verdeckt. Auf anderen Seiten steht die Quittung in der Zeitlinie: „Nr. 200 eingetragen, ansehen“.

**Handy und Handschuh:** „Eintragen“ öffnet eine Fläche von unten bis unter den Kopf.
```
 Neuer Eintrag                     Schließen      Oben steht der letzte Eintrag in einer Zeile, damit der
 zuletzt 2149 Lage, Regen lässt nach …            Zusammenhang bleibt. Von öffnet eine Liste, die zuletzt
 [Meldung ▾]  [2203 jetzt]  [Funk]                Gesprochenen zuerst, je Zeile 48 oder 72 px.
 von [Rettungsstaffel          ]                  Umbruch ist Umbruch, gesendet wird nur über die Taste.
 an  [ELW 1                    ]                  Schließen verwirft nichts: der Text liegt danach beiseite,
 [ Pumpe läuft wieder …        ]                  „Eintragen“ trägt dann „1 beiseite“.
 [✓ Meldungseingang]     [Dazu]                   Mit Handschuh stehen Art, Zeit und Weg untereinander,
 [ Eintragen                  ]  über der Tastatur   die Haupttaste bleibt über der Tastatur stehen.
```

**Haupttaste:** „Eintragen“, mit Zusatz, wenn etwas vom Normalen abweicht („als 1912“, „mit 2 Dateien“, „vormerken“).

**Zustände:** *Ohne eigene Stelle:* die Zeile fragt einmal „Eigene Stelle, zum Beispiel ELW 1“ und merkt sie sich am Gerät. *Pflicht fehlt:* Grund am Feld, Cursor dort, nichts geht verloren. *Netz weg:* Taste heißt „Vormerken“, Dateien sind gesperrt mit „braucht Netz“. *Kein Recht am Modul Meldungen:* „Meldungseingang“ aus und gesperrt mit Grund. *Mitarbeit:* nur Meldung und Lage. *Lange Texte:* Zähler erst kurz vor 20 000 Zeichen.

**Zeitlinie:** Beim Eintippen einer anderen Zeit wandert eine Marke auf der Linie an diese Stelle. So fällt „gestern“ oder „Zukunft“ vor dem Senden auf.

**Entfällt oder wandert:** Reiter (Beiseitelegen), Bausteindialog (Lücken im Text), Fußzeile (Dazu), Kalendertaste am Zeitfeld (öffnet sich beim Tippen auf die Zeit). Einträge ohne Text, nur mit Dateien, gibt es weiter nicht.

## 3 Eintrag, geöffnet

**Form:** kein eigenes Bild, sondern der Strom, der an dieser Stelle aufgeht. **Aufgabe:** Einen Eintrag prüfen und daraus etwas folgen lassen. Hat jeder, der das Tagebuch liest; Folgen auslösen darf nur, wer schreiben darf.

**Was heute bricht**
- „Berichtigen“ ersetzt die Erfassung. Solange ein anderer Entwurf sendet, ist es gesperrt (`EtbPage.tsx:506`, „erst nach dem Senden“), und wer berichtigt, kann keinen Funkspruch mitschreiben.
- Das Berichtigungsfeld ist leer. In der Doku steht deshalb „Richtig: Pumpe am Keller Lindenstraße 6, nicht 4.“ statt des richtigen Wortlauts (`bilder/einsatztagebuch/berichtigung.png`).
- Die Erinnerung öffnet ein Fenster mit drei Feldern; der Eintrag selbst zeigt danach nicht, dass es eine gibt (kein Fall dafür in `etb/vermerke.ts`).
- Der alte Text steht ganz durchgestrichen da. Welches Wort falsch war, muss man suchen.

**Neuer Entwurf**
```
 2134  196  Meldung   Betreuungsgruppe an Einsatzleitung, Funk
            Gesamtschule: 71 Personen in Betreuung, Verpflegung für den Abend angefordert.
            Eingetragen 2134 von Administrator, EL        Veranlassung: keine
            Meldung 11, neu        Foto Speisesaal.jpg, 2,1 MB        davor 1 Systemeintrag
            [Berichtigen B]  [Auftrag geben A]  [Erinnerung E]  [Antworten]

 Berichtigen:   [ Gesamtschule: 17 Personen in Betreuung, Verpflegung …            ]   alter Wortlaut vorbelegt
                von [Betreuungsgruppe] an [Einsatzleitung] über [Funk]             [Nr. 196 berichtigen]  Abbrechen
                Meldung 11 bekommt den Verweis auf die Berichtigung, ihr Wortlaut bleibt.

 Erinnerung: [in 15 min] [30 min] [1 h] [2 h] [zur Lagebesprechung 2219] [Uhrzeit]      Notiz (wahlweise)
 Auftrag:       an [Betreuungsgruppe]  bis [Uhrzeit]  [ Verpflegung für 71 Personen … ]  Weitere Angaben  [Auftrag erteilen]
```
- Es ist immer ein Eintrag offen. Antippen, Eingabetaste oder Rechtsklick öffnet, Esc schließt. Solange er offen ist, steht der Strom still.
- **Berichtigen am Eintrag.** Die Schreibzeile läuft daneben weiter. Entstanden ist ein neuer Eintrag mit eigener Nummer und Verweis. Am alten steht „überholt durch Nr. 203“, der Text bleibt voll lesbar und wird leiser; nur die geänderten Wörter sind durchgestrichen, im neuen unterstrichen. Weichen die Texte stark ab, wird nichts markiert. Eine Berichtigung ist wieder berichtigbar, die Kette steht da („Nr. 135, davor Nr. 134“). Ein unveränderter Wortlaut lässt sich nicht senden: Weil das Feld vorbelegt ist, stünde sonst eine leere Berichtigung für immer im Buch.
- **Erinnerung mit einem Griff:** die Zeit antippen legt sie an, Titel ist der Eintrag. Danach steht „Erinnerung 2230“ in der Zeile, mit „Zurücknehmen“ und „Ändern“, und als Marke rechts auf der Zeitlinie. Ist sie fällig, steht sie im Überblick mit Rückweg hierher. Dass der Eintrag seine Erinnerungen kennt, muss der Server neu liefern.
- **Auftrag** braucht nur Empfänger und Text. „Weitere Angaben“ öffnet Priorität, Richtung, externe Stelle, Zeitpunkt der Erteilung und Ausführung. Der Wortlaut des Eintrags bleibt darüber stehen.
- Dateien zeigen ihr Vorschaubild. „Original mit Standort“ steht nur bei Berechtigung daneben.

**Handy und Handschuh:** Der offene Eintrag bekommt die Tasten gestapelt in voller Breite. Berichtigen und Auftrag öffnen die Fläche aus Ansicht 2: oben der alte Wortlaut, darunter das Feld, die Taste über der Tastatur. Erinnerung zeigt sechs große Zeiten.

**Haupttaste:** je offenem Vorgang eine („Nr. 196 berichtigen“, „Auftrag erteilen“). So lange ist „Eintragen“ unten nicht hell. **Zustände:** Ohne Netz gehen Berichtigen (wird vorgemerkt) und Lesen, Erinnerung und Auftrag sind gesperrt mit „braucht Netz“. Berichtigt jemand gleichzeitig, steht vor dem Senden „eben von S2 berichtigt, Nr. 203“ mit dem neuen Wortlaut. Ohne Netz sieht das niemand; dann stehen beide Berichtigungen im Buch und am alten Eintrag „überholt durch Nr. 203 und 205“. Vorgemerkte Einträge haben keine Folgen. **Zeitlinie:** die Zeit des offenen Eintrags ist markiert, seine Folgen rechts hervorgehoben.

## 4 Tageswechsel

**Form:** Teil des Stroms, der Linie und jedes Zeitfelds, keine eigene Seite. **Aufgabe:** Nach Mitternacht nicht auf den falschen Tag schreiben und den richtigen Tag wiederfinden.

**Was heute bricht:** Ein Tag hat keine Grenze. Nach Mitternacht wechselt nur der Stundenkopf von „2300“ auf „232300“ (`etb/zeitachseModell.ts:38-55`); die Zeile darunter zeigt weiter die Uhrzeit. Ordnet das Tagebuch nach Nummer, erzeugt jeder Nachtrag eine weitere Stundengruppe (`zeitachseModell.ts:52-55`). Im Prototyp fehlt der Tag ganz (`index.html:56`).

**Neuer Entwurf**
```
 2341       211  Meldung     Betreuungsgruppe an Einsatzleitung …   Nachtruhe in der Gesamtschule, 68 Personen.
 ══ Donnerstag, 24. Dezember 2026, zweiter Einsatztag ═══════════ ab Nr. 212 ══ Mittwoch: 211 Nummern, 61 von Hand  [Tag drucken] ══
 0007       212  Meldung     RH-Trupp Fläche 2 an Einsatzleitung …  Suche für die Nacht unterbrochen.
 Mi 2350    213  Meldung     Leitstelle an Einsatzleitung, Telefon  Nachtrag, eingetragen 0012. Deichwache übernimmt …
 ~~~~~ Mi 23.12. ~~~~~~~~~~~~┃ Do 24.12. ~~~~ 0031 ┄┄┄┄ 0600 Übergabe S3 ┄┄┄ 0700 Lagebesprechung
```
- **Eine Grenze je Tag, genau einmal.** Nach Nummer geordnet trennt der Tag des Eintragens, nach Zeit geordnet der Tag des Ereignisses. So bleibt die Folge der Nummern unverletzt. Der Tageskopf klebt beim Rollen unter der Filterzeile; es steht also immer da, welcher Tag im Bild ist.
- **Eine Zeit ohne Tag gilt für den Tag ihres Kopfs.** Gehört das Ereignis zu einem anderen Tag, trägt genau diese Zeile den Tag mit („Mi 2350“). Wer taktische Zeiten gewählt hat, liest dort „232350dez26“.
- **Schreiben nach Mitternacht:** Bis 0400 zeigt das Zeitfeld den Tag mit, „0012 Do“. Wer „2350“ tippt, bekommt „2350 Mi, vor 22 Minuten“, die Taste heißt „Eintragen als Mi 2350“. Die Deutung selbst bleibt die heutige (bis 60 Minuten voraus gilt heute, sonst gestern).
- **Springen:** Am linken Rand der Linie steht der Vortag als Taste; „Zeitraum“ bietet „Heute“, „Gestern“ und jeden Einsatztag mit seinen Nummern. Bei mehrtägigen Einsätzen lässt sich die Spanne der Linie zwischen 6 Stunden, Tag und ganzem Einsatz umschalten.
- **Kein Eintrag von selbst.** Mitternacht schreibt nichts ins Tagebuch. Die Zeile ist Anzeige, ihre Zahlen kommen vom Server; ohne Zählung stehen keine Zahlen.
- **Uhrumstellung im Herbst:** Zwischen den beiden Stunden 0200 steht „Uhr zurückgestellt, 0300 auf 0200“, sonst sähe die Folge falsch aus. Die Eingabe trennt die doppelte Stunde schon heute (`anzeige/zeitParser.test.ts:327-340`), die Anzeige sagt es nicht.

**Handy:** Kopf verkürzt „Donnerstag, 24.12., ab Nr. 212“; Zahlen und „Tag drucken“ stehen beim Antippen. **Haupttaste:** keine eigene, es bleibt „Eintragen“. **Zustände:** Ein Tag ohne Eintrag bekommt eine Zeile „Freitag, 25.12., kein Eintrag“, damit eine Lücke nicht wie ein Ladefehler aussieht. Ohne Netz endet der Strom sichtbar mit „ältere Tage nicht geladen“. **Entfällt:** nichts; die Stundenköpfe gehen in Linie und Tageskopf auf.

## 5 Übergabe

**Form:** Handlung, mit einem Beleg am Ende. **Aufgabe:** Eine Stelle (Einsatzleitung, S1 bis S7, Tagebuchführung) so weitergeben, dass nichts Offenes liegen bleibt. Haben zwei Menschen beim Schichtwechsel, meist nebeneinander, müde und in Eile.

**Was heute bricht:** Es gibt sie nicht. „Ablösung“ meint Einheiten. Nur der Einsatzleiter lässt sich in den Einsatzdaten umtragen; das schreibt „Übergabe der Einsatzleitung von … an …“ (`crates/lifeline-fachmodule/src/einsatz/fuehrungsstelle.rs:484-503`), aber niemand sieht dort, was offen ist. Wer S3 übernimmt, liest heute Überblick, Tagebuch, Erinnerungen und Lagebesprechung nacheinander.

**Einstieg:** Taste an der eigenen Stelle rechts im Kopf, die Marke „0600 Übergabe S3“ auf der Zeitlinie und die Suche.
```
 Übergabe S3   von Beispiel, Moritz   an [Muster, Ida     ]   Schicht seit 1800              6 von 9 übernommen
 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Lage in einem Satz
 „Unterstadt evakuiert, Suche am Ostufer ruht bis 0700.“   geschrieben 0540 von Beispiel              ✓ übernommen
 Jetzt zu tun
 ▲ UHS Turnhalle: 8 Patienten auf 5 Plätzen      seit 1853, quittiert von EL                          [Übernehmen]
 ▲ KTW 85-2 nicht einsatzbereit                  Werkstatt ab 0800                                    [Übernehmen]
   3 Aufträge laufen, keiner überfällig          Auftrag 5, 6, 9                                      ✓ übernommen
 Zurückgestellt
   Nachschub Sandsäcke, bis 0630                 von Beispiel um 0210                                 ✓ übernommen
 In dieser Schicht entschieden                   4 Entscheidungen, 7 Anordnungen, Nr. 188 bis 236     [Übernehmen]
 Kommt als Nächstes                              0700 Lagebesprechung, 0730 Ablösung Rettungsstaffel  ✓ übernommen
 Darauf achten
 „Pegel steigt nach Regen mit zwei Stunden Verzug.“                                                   ✓ übernommen
 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Ins Tagebuch: „Übergabe S3 von Beispiel an Muster um 0600. Offen übernommen: Auftrag 5, 6, 9. …“   [S3 übernehmen]
```
- **Der Abgebende bereitet vor:** Alles aus dem Bestand steht schon da und führt mit einem Griff zur Sache. Selbst schreibt er nur zwei Sätze, Lage und „Darauf achten“. Als Vorschlag steht der letzte Lageeintrag mit Nummer daneben, übernommen wird er nur auf Tastendruck.
- **Der Übernehmende bestätigt Punkt für Punkt.** Jede rote und gelbe Sache einzeln, Ruhiges je Gruppe. Nie alles auf einmal. Neben „Übernehmen“ steht „Rückfrage“; der Punkt bleibt dann offen und trägt die Frage. Ändert sich etwas während der Übergabe, kommt der Punkt mit „neu seit 0552“ zurück.
- **Übernommen heißt nicht erledigt und nicht quittiert.** Ein Alarm bleibt in seinem Zustand.
- **Offene Punkte sperren nicht.** Fehlen welche, heißt die Taste „S3 übernehmen, 3 Punkte offen“, verlangt eine zweite Handlung, und der Eintrag nennt sie.
- **Ein Eintrag, kein zweites Protokoll.** Im Tagebuch steht die Übergabe als „Meldung“ mit Von, An, Uhrzeit, den offenen Nummern und beiden Sätzen. Keine Namen Betroffener, nichts Medizinisches; Personen nur als R-Nummer. Der Stand der Übergabe ist danach eingefroren und lesbar.
- **Folgen:** Beim Einsatzleiter wird die Angabe in den Einsatzdaten mit umgetragen, es entsteht nur dieser eine Eintrag statt zweier. Die Lesemarke des Übernehmenden rückt auf die Nummer der Übergabe, das sagt die Seite vorher. „seit letzter Übergabe“ steht danach als Eingrenzung bereit.
- **Ein gemeinsames Gerät ist der Normalfall.** Dann ist „an [Muster, Ida]“ eine Angabe, keine Anmeldung; der Eintrag sagt „laut Angabe“. Mit eigenem Gerät sieht der Übernehmende dieselbe Übergabe live und bestätigt unter seinem Namen.

**Handy und Handschuh:** ein Punkt je Bild, oben „4 von 9“, der Punkt in großer Schrift, unten „Übernehmen“ in voller Breite, darüber mit Abstand „Rückfrage“. Nach dem Druck zeigt der Platz zwei Sekunden nur „Übernommen“ (Regel aus Paket 13), sonst bestätigt ein doppelter Tipp einen ungelesenen Punkt. Zurück geht jederzeit. Keine Wischgeste.

**Haupttaste:** „S3 übernehmen“; beim Vorbereiten „Übergabe bereitstellen“. **Direkt bearbeitet:** die zwei Sätze, die Person, Zeiten Zurückgestelltes.

**Zustände:** *Nichts offen:* „Nichts offen, nichts zurückgestellt“, die Übergabe bleibt möglich. *Netz weg:* Lesen und Bestätigen gehen auf dem Gerät weiter, die Taste heißt „Übergabe vormerken“. Vorgemerkt wird nur der Eintrag, die Angabe des Einsatzleiters folgt erst mit Netz und Blick auf den aktuellen Wert. *Modul gesperrt:* die Gruppe steht da mit „keine Berechtigung, mündlich übergeben“ und zählt als offen. *Niemand kommt:* bereitgestellte Übergaben bleiben stehen und werden mit jeder Änderung nachgeführt. *Viele Punkte:* Rotes und Überfälliges zuerst, je Gruppe höchstens fünf Zeilen, dann „weitere 7 ansehen“, die Gruppe lässt sich erst nach dem Aufklappen bestätigen.

**Zeitlinie:** die Schicht des Abgebenden ist hinterlegt, vom letzten Wechsel bis jetzt; rechts beginnt die neue. Entscheidungen sind Marken, Zurückgestelltes steht an seiner Zeit.

**Setzt voraus:** einen Datensatz „Übergabe“ (Server neu). „Zurückgestellt“ sind die Erinnerungen, die der Überblick mit „30 min später“ anlegt (Paket 01); dafür muss eine Erinnerung sich auch auf Abschnitt oder Einheit beziehen können, heute gehen nur Auftrag, Meldung, Eintrag und Ablösung (`erinnerung/bezugWort.ts`). Wer übergeben darf, ist offen (siehe Fragen).

## 6 Tagebuch drucken

**Form:** Dokument. **Aufgabe:** Das Tagebuch als Beleg ausgeben, am Einsatzende, für die Akte oder je Tag. **Was heute bricht:** Die Seite steht im Rahmen der App im Dunkeln, das Blatt sieht anders aus als auf dem Papier. Vier Tasten stehen im Kopf, zwei davon führen nur zurück oder laden neu (Rundgang 055). Am Handy nehmen sie drei Reihen.
```
 ‹ ETB   Tagebuch drucken                                                    199 Einträge   [Drucken oder als PDF]
 [Ganzer Einsatz]  Mi 23.12.  Do 24.12.  seit letzter Übergabe  wie gefiltert      Zeiten: taktisch      Stand 2205, bis Nr. 199, neu laden
 ┌ Blatt, immer hell, mit Seitenumbruch und Laufzeile, Kennzeichnung ÜBUNG in Wort und Rahmen ┐
```
- Haupttaste „Drucken oder als PDF“, gesperrt, bis alles geladen ist („120 von 199 geladen“). Vollständig oder gar nicht bleibt, ebenso der feste Stand, die Ordnung nach Nummer, Systemeinträge in der Vorgabe dabei, Erfasser und Meldeweg je Zeile.
- Neu: Umfang wählen, ohne vorher zu filtern, und der Tag als Blattgrenze. Die Auswahl steht im Druckkopf.
- Zustände: Teilabruf gescheitert heißt „nicht vollständig, kein Druck“, mit „Erneut laden“. Ohne Recht steht der Grund, ohne Netz „braucht Netz“. Handy: dieselbe Seite, das Blatt verkleinert und zoombar, Tasten unten.
- Zeitlinie: der gedruckte Zeitraum als Klammer. Entfällt: „Zurück zum ETB“ (Rückweg am Titel).

## Was diese Ansichten von anderen brauchen

- **Überblick:** „30 min später“ legt eine Erinnerung mit Bezug und Stelle an, sonst kennt die Übergabe das Zurückgestellte nicht.
- **Meldungen:** Dringlichkeit und Quittung am Tagebucheintrag; Reihenfolge der Rufnamen nach letztem Gespräch.
- **Stammdaten:** Bausteine werden weiter dort gepflegt (`admin/adminNav.tsx:84`), nur die Eingabe der Lücken zieht um.
- **Personal und Zugriff:** Wechsel der Führungsfunktion hängt heute an den Mitgliedern des Einsatzes, nicht an einer Übergabe (`fuehrung/AGENTS.md`).

## Nicht geprüft

- Alle Höhen und Zeilenzahlen des Entwurfs sind gerechnet, nicht gebaut. Nichts wurde mit Handschuh, in der Sonne oder von einer Einsatzkraft bedient.
- Kürzel `/`, B, A und E sind nicht gegen Browser, Bildschirmleser und die bestehenden Kürzel (`hilfe/tastenkuerzel.ts`) abgeglichen.
- Ob die Zeitlinie bei mehrtägigen Einsätzen genug Daten bekommt, ohne den ganzen Bestand zu laden, ist offen; das Tagebuch lädt heute Seiten zu 100 (`api/etb.ts:21`).
- Kein Beleg für die Übergabe aus dem Betrieb: Gliederung und Reihenfolge folgen `moderne.md`, nicht einer beobachteten Schichtübergabe.

## Gegenprüfung

Geprüft an Rundgang 019 (055 nur als Seitentext), `shots/tablet-handschuh/02-etb`, `berichtigung.png`, `app.js`, `app.css` und 12 Codebelegen; alle Zählungen (10 Zeilen, 12 Einträge, 19 Bedienstellen, 2 Einträge mit Handschuh) stimmen.
- Schwer: Die Skizze zeigte „Einsatzleitung“ als Absender von Nr. 194, im Buch steht „System“. Ein Beweis zeigt, was gespeichert ist; Skizze und Regel sind berichtigt.
- Ergänzt: Meldeweg nie vorbelegt, keine leere Berichtigung, zwei Berichtigungen ohne Netz, Schutz vor doppeltem Tipp in der Übergabe.
- „Zurückgestellt“ passt jetzt zu Paket 01; „Wiedervorlage“ und „Erinnerung“ waren zwei Wörter für dieselbe Sache.
- Modern ja: Öffnen am Ort, Beiseitelegen und Übergabe sind neue Bedienung. Der Strom selbst bleibt bewusst nah am Heutigen.
- Offen: Die Schreibzeile hat bei 1280 px mit 18 px Schrift zehn Dinge in einer Reihe; ob sie passt, zeigt erst ein Bau.
