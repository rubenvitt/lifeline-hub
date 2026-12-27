# 06 Zeitpläne: Ablösung, Schichtplan, Verpflegung, Ausgabe

## Kern

- Ablösung ist **ein** Zeitplan statt vier Reitern und einem Kasten: links die Einheiten, quer die Zeit, in der Mitte „jetzt“.
- Oben steht immer der nächste Wechsel mit einer Taste, die sagt, was geschieht: „Rettungsstaffel ablösen“. Sie öffnet die Akte; festgehalten wird erst dort.
- Keine Einheit fehlt mehr still: ohne Schicht oder ohne Eintreffen steht sie im Plan und bietet den Ausweg an.
- Essen ist ein Tagesband. Darunter steht, **wer noch nichts hat**, statt drei gleich großer Zahlenkästen.
- Eine Mahlzeit ist nicht mehr rot, nur weil sie gerade begonnen hat.
- Beim Zählen gehört die untere Hälfte des Schirms den Tasten, auch −1, +5 und +10 sind handschuhgroß.

Codes wie HH7 oder NW4 stehen in den Bedingungen. Zahlen in Skizzen sind Beispiele, soweit kein Bild genannt ist. „Rundgang“ meint die Bilder vom Stand vor dem Umbau.

## Gemeinsam: der Zeitplan

Ablösung und Verpflegung nutzen denselben Baustein, damit man ihn nur einmal lernt.

- **Eine Zeit, zwei Maßstäbe.** Die Zeitlinie unten bleibt auf jeder Einsatzseite stehen und zeigt das Ganze. Der Plan ist ihre Lupe: auf der Linie markiert eine Klammer den Ausschnitt, den der Plan zeigt. Wer auf die Linie tippt, verschiebt den Plan. So stehen nicht zwei gleiche Achsen übereinander.
- **Ausschnitt** wählen: 6 h, 12 h, Einsatz (gibt es heute im Schichtplan). Schritte „früher“ und „später“ und „Jetzt“ sind Tasten; Wischen ist der zweite Weg (BT4). „Jetzt“ steht am Anfang auf einem Drittel der Breite: wenig war, viel kommt.
- **Ist und Soll unterscheiden sich in der Form, nicht nur in der Farbe:** Ist gefüllt, Soll umrandet. Normal ist farblos. Gelb und Rot tragen Zeichen und Wort.
- **Nur der Plan rollt waagerecht**, nie die Seite (HH8). Die Namensspalte bleibt stehen.
- **Der Plan springt nicht.** Er rückt mit der Uhr nur nach, solange niemand Zeiger, Fokus oder eine offene Akte darin hat. Neues von anderen wartet als „2 neu“ (MP2).
- **Jede Aussage steht auch als Satz** in der Zeile oder darüber (BT7). Mit Pfeiltasten geht es von Zeile zu Zeile und von Balken zu Balken, Enter öffnet die Akte, Esc schließt sie.
- **Am Handy ist er eine Liste nach Uhrzeit.** Zeit läuft dort senkrecht. Ein Raster auf 390 px wäre nicht lesbar; schon heute zeigt das Handy den Plan als Liste „jetzt / als Nächstes“.

---

## 1. Ablösung (Plan mit Handlungskopf)

Ersetzt: Laufend, Ohne Schicht, Vergangen, Schichtplan, Dienstzeit, Wechsel-Leiste.

**Aufgabe.** Rechtzeitig wissen, wer raus muss, wer dafür kommt, und den Wechsel festhalten. Einsatzleitung, Abschnittsleitung und S1 sehen im Laufe einer langen Lage alle ein bis zwei Stunden hin. Beim Sanitätsdienst plant jemand vorher alle Posten und arbeitet am Tag die Zeitpunkte ab.

**Was heute bricht**

- Dieselbe Frage steht auf vier Ansichten und in einem Kasten darunter (`pages/AbloesungPage.tsx:1000-1012`, `abloesung/DienstzeitPaneel.tsx`). Wer den Plan sieht, sieht nicht die laufende Schicht auf derselben Achse.
- „2 laufend“, „Ohne Schicht (0)“ und „Keine Einheit im Dienst“ stehen auf **einem** Schirm (`rundgang/fuekw/034-e-abloesung.png`). Das liest sich wie „alles versorgt“. Im Code zählt „Ohne Schicht“ nur Einheiten mit offener Einsatzperiode (`abloesung/ohneSchicht.ts:4-8`), die übrigen fehlen ohne Hinweis. Verstoß gegen SF11 und MP6.
- Am Handy sind rund 320 von 844 px weg, bevor die erste Schicht kommt: Kopf, Übung, Titel, Taste, zwei Leisten (`rundgang/handy/034-e-abloesung.png`).
- Taktung, Ablöserstand, Warnungen und „gilt auch für“ sind auf eine Zeile gekürzt. Der volle Text steht nur im Schwebetext (`abloesung/AbloesungKarte.tsx:62, 233, 273, 411, 461`). Am Touchgerät ist er nicht zu lesen (HH3).
- „Besetzt“ ist im Raster grün (`abloesung/schichtplan/SchichtplanRaster.tsx:163-164`). Ein guter Plan leuchtet; die Lücke geht darin unter.
- Zeichnen und Schieben geht nur mit Maus und Stift (`SchichtplanRaster.tsx:282`). Die Personenleiste ist länger als das Raster (`docs/anwender/bilder/vorplanung/plan.dunkel.png`).

**Neuer Entwurf, Rechner (1440)**

```
Ablösung                       6 h  12 h  Einsatz   ‹ früher  Jetzt  später ›   Mehr
─────────────────────────────────────────────────────────────────────────────────────
Als Nächstes   2329  Rettungsstaffel geht, Sanitätsgruppe 2 kommt      in 1 h 25 min
               Sanitätsgruppe 2 ist alarmiert, noch nicht eingetroffen
               [ Rettungsstaffel ablösen ]    Anders planen
Danach 0459 Erkundungstrupp Mühlbach, niemand geplant   ›
─────────────────────────────────────────────────────────────────────────────────────
                          20     21     22 ┃jetzt  23     00     01     02     03
Sanitätsdienst  Schichtlänge 4 h
 Rettungsstaffel          ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┃▒▒▒▒▒▒▒▒▒▒│┌ Sanitätsgruppe 2 ──────────
Logistik
 Erkundungstrupp Mühlbach        ▓▓▓▓▓▓▓▓▓▓┃▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ›
Ohne Schicht, 9 Einheiten
 1. Betreuungszug         im Einsatz seit 1940          Schicht beginnen
 Technischer Zug          Eintreffen nicht bekannt      Eintreffen nachtragen
 7 weitere ohne bekanntes Eintreffen                    alle zeigen
─────────────────────────────────────────────────────────────────────────────────────
Zeitlinie        ·  · ·      ├─────── Ausschnitt ───────┤        Schnellerfassung
```

- **Kopf „Als Nächstes“**: genau ein Wechselpunkt, als Satz. Fallen mehrere auf dieselbe Zeit, heißt er „1400, 3 Wechsel“ und die Taste „3 Wechsel um 1400 durchgehen“. Dahinter steht der übernächste als Zeile, mehr nicht.
- **Zeile** = Einheit oder Posten (UHS, Pause), gruppiert nach Abschnitt. Gefüllt bis jetzt, blass bis zur Fälligkeit, dahinter umrandet der Nächste. Folgt eine Schicht dem Plan, steht nur der Plan da, keine zweite Rechnung.
- **Höchstdienst** ist ein Strich in derselben Zeile. Läuft ein Balken darüber, steht am Ende „13 h, zu lang“. „Ruhe zu kurz“ steht in der Lücke zwischen zwei Balken. Damit entfällt der Dienstzeit-Kasten. Umschalter „Einheiten, Personen“ zeigt dieselbe Achse je Person.
- **Ohne Schicht** ist die letzte Gruppe desselben Plans. Neu darin: Einheiten ohne bekanntes Eintreffen. Die Zahl nennt beide.
- **Schichtlänge** steht im Gruppenkopf und ist dort zu ändern (gleiches Recht wie in den Einstellungen).
- **Farbe**: überfällig rot mit Zeichen und Wort. Gelb: in der Vorwarnzeit, Posten mit Lücke („2 offen“), doppelt verplant. Ein Planfehler ist kein Alarm, deshalb wird „doppelt verplant“ von Rot auf Gelb gesetzt. Die Vorwarnzeit ist die eingestellte (Vorgabe 30 min), nichts wird neu erfunden.

**Handy**

```
Ablösung                                Mehr
Als Nächstes
2329   in 1 h 25 min
Rettungsstaffel geht
Sanitätsgruppe 2 kommt, alarmiert
────────────────────────────────────────────
240459  Erkundungstrupp Mühlbach
        niemand geplant                    ›
Ohne Schicht, 9                            ›
Vorher, 3 vollzogen                        ›
────────────────────────────────────────────
[        Rettungsstaffel ablösen          ]
Führung  Kräfte  Betroffene  Lage  Kommunikation
```

Keine Umschaltleisten mehr. Die Haupttaste steht über der Navigation, mit dem Daumen erreichbar. **Handschuh**: nur „Als Nächstes“ und die Zeilen mit Bedarf; Text bricht um, statt gekürzt zu werden.

**Haupttaste**: „‹Einheit› ablösen“. Ein Tipp vollzieht nichts, er öffnet die Akte (Abschnitt 2) mit dem fertigen Satz. Solange die Akte offen ist, ist nur deren Taste hell, die im Kopf tritt zurück. Sie ist hell, sobald ein Wechsel in der Vorwarnzeit liegt oder überfällig ist; davor ist sie da, aber zurückgenommen, weil auch früher abgelöst wird. Gibt es keine laufende Schicht, ist es „Schicht beginnen“.

**Direkt an der Sache**: Ablöser, Schichtlänge, Beginn, Abschnitt und Postenzeit in der Akte daneben (Abschnitt 2). Kein Dialog über dem Plan.

**Zustände**

| Zustand | Was dasteht |
| --- | --- |
| leer | „Noch keine Schicht. 11 Einheiten sind im Einsatz.“ mit „Schicht beginnen“ und „Schichtplan einlesen“ |
| lädt | Namensspalte und Achse stehen, Balken fehlen; kein „0“ |
| ohne Netz | Plan bleibt lesbar mit „Stand 2204“. Alle Tasten sind gesperrt, der Grund steht oben, bevor jemand tippt: „Ablösen geht erst wieder mit Netz“ (NW4). „Eintreffen nachtragen“ bleibt offen (NW2). Rufnummern der Helfer: „ohne Netz nicht geladen“, wie heute |
| nur lesen | Plan ohne Haupttaste, darunter ein Satz mit dem Grund |
| Modul Einheiten fehlt | Schichten bleiben; statt der Gruppe: „Ohne Schicht: nicht zu sehen, Modul Einheiten ist gesperrt“, nie „0“ |
| Personal fehlt | Balken zeigen Besetzung als Zahl, keine Namen |
| über 50 Zeilen | Gruppen ohne Bedarf sind zugeklappt mit Zahl; Filter nennt „12 von 63“ (SF14); Suche springt zur Zeile |

**Zeitlinie**: ein Zeichen je Wechselpunkt, gebündelt („1400, 3 Wechsel“), links die vollzogenen. Nie Personennamen.

**Wegfall**: nichts an Funktion. „Vergangen“ ist der Plan links von jetzt, am Handy „Vorher“. „Beendet“ (entlassen, aufgelöst) steht dort am Balkenende als Wort.

---

## 2. Akte der Schicht: vollziehen, planen, Posten bearbeiten (Akte neben dem Plan)

Ersetzt fünf Dialoge: Schicht beginnen, Ablösung vollziehen, Ablösung planen, Schichtlänge ändern, Block bearbeiten. Dazu die Dialoge für den Wechsel an der UHS und in der Pause.

**Aufgabe.** Einen Wechsel so festhalten, wie er wirklich war, während der Plan sichtbar bleibt. Meist mit dem Funkgerät in der anderen Hand.

**Was heute bricht**: Der Vollzug ist ein Fenster über der Karte mit Art, Ablösern, Zeitpunkt, Abschnitt und „Danach“ (`abloesung/AbloesungDialoge.tsx:644-731`; `docs/anwender/bilder/abloesung/vollziehen.dunkel.png`). Der Normalfall „wie geplant, jetzt“ ist darin nicht zu erkennen. Ob Karte, Plan oder Wechsel-Leiste: jeder Einstieg öffnet ein eigenes Fenster.

**Neuer Entwurf**: Der Regelfall ist ein Satz. Jedes unterstrichene Stück ist antippbar und wird an Ort und Stelle zum Feld.

```
Rettungsstaffel                                    schließen
Sanitätsdienst, im Einsatz seit 1929, 2 h 35 min

 Ablösen
 Es kommt     Sanitätsgruppe 2                       ändern
 Zeitpunkt    jetzt, 2204                            ändern
 Abschnitt    Leitung geht an Sanitätsgruppe 2 über  ändern
 Danach       Rettungsstaffel geht in Ruhe           ändern
 Achtung: Sanitätsgruppe 2 ist noch nicht eingetroffen

 Ins ETB: Ablösung vollzogen: Rettungsstaffel durch Sanitätsgruppe 2.
 [ Rettungsstaffel ablösen ]

 Nur einzelne wechseln      Posten endet, niemand kommt
 ───────────────────────────────────────────────────────
 Schicht      Länge 4 h, fällig 2329                 ändern
 Geplant      Sanitätsgruppe 2, alarmiert 2150       ändern
 Gilt auch für 2 Untereinheiten                      zeigen
```

- **Vorbelegt** aus der Planung: Plan vor Hand, ausdrücklich Geplantes vor dem Plan (Regel von heute). Fehlt ein Ablöser, ist die Zeile „Es kommt: noch offen“ aufgeklappt und bietet zuerst Einheiten im Bereitstellungsraum an. Ohne Wahl löst die Taste nicht aus und nennt den Grund (SF5).
- **Nur einzelne wechseln** (Besatzungswechsel) klappt in derselben Akte auf: Geht, Kommt, Bleibt, Fehlt. Verteilen auf Einheit und Fahrzeug steht je Person darunter. „Laut Plan“ ist die Vorbelegung, keine eigene Art mehr.
- **Posten endet** heißt die Taste „Rettungsstaffel abziehen“.
- **Mehrere Wechsel**: Nach dem Vollzug kommt der nächste desselben Zeitpunkts, oben „2 von 3“. Jeder wird einzeln bestätigt, es gibt kein „alle vollziehen“. Die Taste nimmt einen Doppeltipp nicht in den nächsten Wechsel mit.
- **Rückgängig**: Danach steht an Stelle des Satzes „Um 2204 abgelöst. Zurücknehmen“, auch am alten Balken. Die Rücknahme schreibt einen zweiten Eintrag, sie löscht nichts. Sie geht nur, solange die Folgeschicht unberührt läuft und die Einheit keine neue Schicht hat (`crates/lifeline-fachmodule/src/abloesung/repo/lesen.rs:83-85`). Sonst steht dort der Grund: „Folgeschicht ist schon abgelöst“. Was andere inzwischen geändert haben, bleibt stehen (MP3).
- **Posten im Plan**: dieselbe Akte mit Posten, Beginn, Ende, Personen, Soll, Qualifikationen und Notiz. Taste „Posten speichern“; „Kopieren“ (als nächsten Block) daneben; „Löschen“ ganz unten mit zweiter Handlung.
- **Anlegen ohne Ziehen**: Tipp auf eine freie Stelle der Zeile legt eine Schicht mit Beginn dort und üblicher Länge an und öffnet die Akte. Mit Maus und Stift bleibt das Aufziehen, Schieben und Kopieren (Strg oder Alt).
- **Personen zuteilen**: erst Person antippen, dann Posten, oder in der Akte suchen. Ziehen bleibt am breiten Schirm. Die Leiste zeigt zuerst Verfügbare, die zur Zeit frei sind, und der Rest steht hinter der Suche; sie hat eine eigene Rollfläche.
- Über 24 h fragt einmal nach und lässt es zu (SF3, ADR-0159). 5-min-Raster und 10 min Mindestlänge bleiben.

**Wechsel an der UHS und in der Pause** sind dieselbe Akte: „Es kommen, es gehen“ mit Personen statt Einheiten, eigene Rücknahme.

**Handy**: ganze Fläche, Haupttaste unten. Die Zeitlinie weicht, der Entwurf bleibt beim Zurückgehen erhalten (SF4). **Handschuh**: nur Satz und Taste; „ändern“ öffnet eine Liste mit 72-px-Zeilen, keine Tastatur für „jetzt“ oder „vor 10 min“.

**Zeitlinie**: Der neue Wechsel erscheint sofort als Zeichen bei seinem Zeitpunkt; die Rücknahme setzt ein zweites, das erste bleibt.

**Zustände**: Hat jemand inzwischen geändert, steht der fremde Wert neben dem eigenen, beide wählbar (MP1). Ohne Netz ist die Akte lesbar, alle „ändern“ fehlen, oben steht warum. Ist die Schicht schon abgelöst: „Vollzogen um 2201 von Führungsassistenz“ und keine Taste.

---

## 3. Nebenwege der Ablösung

Alle liegen unter „Mehr“ am Plan. Keiner hat einen eigenen Platz in der Navigation.

| Heute | Form | Neu |
| --- | --- | --- |
| Blöcke erzeugen (Dialog) | Erfassung | Akte „Posten füllen“: Posten, von, bis, Länge. Das Ergebnis steht umrandet im Plan, **bevor** man „6 Schichten anlegen“ drückt |
| Schichtplan einlesen (xlsx, csv) | Erfassung | ganze Fläche: Datei, Prüfen, Übernehmen. Unklares zuerst („4 unsicher, 1 neu, 31 gefunden“), Fehler mit Zeile der Datei. Taste „36 Schichten übernehmen“ |
| Helfer (Schalter, ersetzt das Raster) | Bestand | in der Personenleiste: „Helfer anlegen“, Zeile antippen öffnet die Akte (Name, Organisation, Telefon, Qualifikationen, Löschen). Der Plan bleibt stehen |
| Schichtplan drucken (`App.tsx:611`) | Dokument | Vorschau mit Wahl Je Posten, Je Person, einzelnes Blatt. Leerer Plan: ein Satz und der Rückweg statt gesperrter Taste (`rundgang/fuekw/059-e-abloesung-schichtplan-druck.png`). Blatt immer vollständig (BE11) |
| Excel ausgeben | Dokument | neben „Drucken“; Wahl taktische Zeit oder Datum und Uhrzeit bleibt |
| Vorgaben (Link) | Einrichtung | bleibt in den Einstellungen; Schichtlänge zusätzlich im Gruppenkopf |
| Grenzwerte Höchstdienst, Mindestruhe | Einrichtung | Einstellungen; antippbar am Strich „Höchstdienst“ |
| Plan in der Vorplanung | Plan | derselbe Baustein ohne „jetzt“, ohne Ist, ohne Kopf „Als Nächstes“ |

**Alte Adressen** (TE7), alle auf `abloesung`: `?ansicht=ohne-schicht` springt zur Gruppe, `?ansicht=vergangen` samt `?vergangen=` stellt den Ausschnitt nach links, `?ansicht=plan` öffnet 12 h, `?schicht=`, `?wechsel=` und `?dienstzeit=` öffnen Akte, Zeitpunkt oder Personenzeilen. Die Druckadresse bleibt.

---

## 4. Verpflegung (Tagesband mit Handlungsteil)

**Aufgabe.** Dafür sorgen, dass jeder zu essen bekommt: planen, wie viel, sehen, wer noch fehlt, Fehlendes nachfordern. S4 oder Verpflegungstrupp, zwei bis vier Mal am Tag kurz, sonst nie.

**Was heute bricht**

- „Unterdeckung“ ist rot, sobald die Mahlzeit begonnen hat und etwas fehlt (`verpflegung/deckung.ts:45-51`). Zu Beginn fehlt immer alles: jede Mahlzeit startet als Alarm. Im selben Code steht „Unterdeckung ist kein Alarmereignis“ (`einsatz/modulRegistry.ts:377`). Das nutzt Rot ab (SF6).
- Bedarf, Ausgegeben und Fehlt stehen als drei gleich große Kästen (`rundgang/fuekw/030-e-verpflegung.png`). Das ist eine Zahl zu viel und ein Rahmen zu viel.
- Die eigentliche Arbeit, „Einheiten ohne Ausgabe“, liegt eingeklappt darunter, mit „0 ohne Ausgabe, 11 ohne Eintreffen, 30 EP ohne Empfänger“. Elf Einheiten sind also nicht beurteilt, und kein Weg führt hinaus (SF15).
- Mahlzeiten sind Zeiten, aber eine Zeitachse fehlt; vergangene liegen auf einem eigenen Reiter, Stellen auf dem dritten.

**Neuer Entwurf, Rechner**

```
Verpflegung      ‹  Mi 23. Dez., heute  ›           Mahlzeit planen      Mehr
─────────────────────────────────────────────────────────────────────────────
 06    08    10    12    14    16    18    20   ┃jetzt  22    00    02
   Frühstück        Mittagessen          Abendessen          ┌Nachtverpfl.┐
   90 von 90        88 von 90            ▓▓▓▓░░ 30 von 81    └ 19 geplant ┘
─────────────────────────────────────────────────────────────────────────────
Abendessen, 1900 bis 2130, noch 34 min
30 von 81 ausgegeben, es fehlen 51                 [ Abendessen ausgeben ]
Darin 6 vegetarisch, 2 fehlen        Bedarf ändern   51 nachfordern
                                                     Ausgabe nachtragen
Noch nichts bekommen, 4                       Stellen
 1. Betreuungszug       28   Ausgabe zählen    Feldküche Gesamtschule    30
 Technischer Zug        12   Ausgabe zählen    Turnhalle Nord      geplant
 …                                             Stelle anlegen
Eintreffen nicht bekannt, 11   nachtragen
Hat bekommen, 1                               Letzte Ausgaben
30 Portionen ohne Empfänger    zuordnen        2058  30  Feldküche  zurücknehmen
```

- **Band**: ein Balken je Mahlzeit, Füllung ist der ausgegebene Anteil, Text darin. Überlappen zwei, bekommt das Band eine zweite Reihe. Der gewählte Balken trägt die helle Unterkante. Beim Öffnen ist die laufende, sonst die nächste Mahlzeit gewählt.
- **Darunter die Mahlzeit in voller Breite**, keine Akte am Rand: es gibt nur eine Sache, die gerade zählt.
- **Wer fehlt, steht vorn.** „Ausgabe zählen“ in der Zeile öffnet die Zählfläche mit dieser Einheit schon gewählt. „Nachtragen“ bei fehlendem Eintreffen führt auf eine Liste dieser elf, nicht in ein Modul.
- **„Zuordnen“** bei Portionen ohne Empfänger gibt es heute nicht als Handlung. Ohne neue Serverfunktion heißt der Weg: zurücknehmen und mit Empfänger nachtragen. So lange steht dort nur die Zahl.
- **Bedarf** ist ein Zahlenpaar, Einsatzkräfte und Betreute, mit Sonderkost; antippen macht es zum Feld, der Vorschlag mit Herkunft steht daneben („19 aus Kräfte im Einsatz, übernehmen“).
- **Stellen** sind eine kurze Liste rechts. Zeile öffnet die Akte: Art, Standort mit Ortssuche, „In Betrieb nehmen“, „Auflösen“, „Stornieren“ (nur geplant), gebundenes Gerät. Aufgelöste stehen hinter „2 aufgelöst“. Auflösen verliert das Rot, behält aber die zweite Handlung.
- **Farbe**: läuft die Mahlzeit, ist der Balken neutral, das Fehlende steht als Zahl. Ist sie vorbei und fehlt etwas, gelb mit „51 nicht ausgegeben“, nur am selben Tag. Rot nur, wenn ein Mensch oder das Tablet an der Stelle eine Fehlmenge gemeldet hat oder eine Buchung verloren ging. Eine Schwelle „zu spät dran“ rät die App nicht, weil sie den Vorrat nicht kennt.

**Handy**: Tagesband wird eine Liste nach Uhrzeit, die laufende Mahlzeit ist offen, Reihenfolge: Satz, wer fehlt, Stellen, Ausgaben. Haupttaste unten „Abendessen ausgeben“. **Handschuh**: nur Satz, wer fehlt, Haupttaste.

**Haupttaste**: „‹Mahlzeit› ausgeben“. Läuft keine: „Mahlzeit planen“. Es ist immer nur eine der beiden hell.

**Zustände**: *leer* zeigt die Mahlzeiten der Vorlage umrandet im Band (Abschnitt 5). *Ohne Netz*: lesbar mit Stand, Ausgeben und Nachtragen gehen als „vorgemerkt“, zählen aber nicht in „30 von 81“, sondern stehen daneben: „dazu 9 vorgemerkt“ (NW3). Planen, Bedarf, Stellen, Löschen und das Zurücknehmen einer Ausgabe sind gesperrt mit Grund. *Gleichzeitig geändert*: Beim Bedarf steht der fremde Wert neben dem eigenen, beide wählbar (MP1). *Nur lesen*: Band und Listen ohne Tasten. *Viele Einheiten*: „Hat bekommen“ ist zu, „Noch nichts“ zeigt 8 und „alle zeigen“.

**Zeitlinie**: ein Zeichen je Mahlzeit mit Beginn. Keine Mengen, keine Kostform (PD12).

**Zusammengelegt**: „vergangen“ ist der Tag links im Band; „Stellen“ steht rechts; Löschen einer Mahlzeit in „Mehr“ der Mahlzeit, gesperrt mit Grund, solange Ausgaben gelten. `?ansicht=` leitet auf Tag oder Stellenliste.

---

## 5. Tag aus Vorlage (Zustand des Tagesbands, keine eigene Seite)

**Aufgabe.** Am Abend die Mahlzeiten von morgen auf einmal anlegen. S4, einmal am Tag.

**Was heute bricht**: vier gleiche Kästen mit zusammen acht Feldern, im Bild überall 19 und 71, dazu viermal derselbe Herkunftssatz (`docs/anwender/bilder/verpflegung/tag-aus-vorlage.dunkel.png`; `verpflegung/TagAusVorlage.tsx`).

**Neu**: Ein Tag ohne Mahlzeiten zeigt die Vorlage umrandet im Band. Darunter gilt **eine** Zahl für alle, Abweichungen stehen in der Zeile.

```
Do 24. Dez., noch nichts geplant
Für jede Mahlzeit   Kräfte 19   Betreute 71        aus Kräfte im Einsatz, 2204
 ✓ Frühstück      0700 bis 0900     wie oben
 ✓ Mittagessen    1200 bis 1400     wie oben
 ✓ Abendessen     1800 bis 2000     Betreute 40     zurück auf 71
 – Nachtverpfl.   schon angelegt
 [ 3 Mahlzeiten für 24. Dez. anlegen ]          Einzelne Mahlzeit planen
```

- Haken nimmt eine Mahlzeit heraus. Zahl in der Zeile antippen macht sie zur Abweichung.
- Danach steht „3 Mahlzeiten angelegt. Zurücknehmen“; das löscht sie wieder, solange nichts ausgegeben ist. Anlegen und Löschen stehen beide im ETB (`src/routes/verpflegung.rs:302-312, 425-431`), das sagt die Zeile vorher. Ob der Server das in einem Zug kann, ist nicht geprüft; sonst einzeln.
- Bleibt: alles oder nichts, höchstens 24, bereits Angelegtes wird übersprungen und genannt, Hinweis an Tagen der Zeitumstellung.
- Handy: gleiche Liste, zwei Zahlen oben, Taste unten. Ohne Netz gesperrt mit Grund. Keine Vorlage hinterlegt: ein Satz und der Weg in die Einstellungen, soweit das Recht da ist.
- Zeitlinie: Vorschläge stehen dort nicht. Erst nach dem Anlegen erscheinen die Mahlzeiten als Zeichen.
- `verpflegung/aus-vorlage?tag=` öffnet diesen Zustand. Hat der Tag schon Mahlzeiten, heißt der Weg „Fehlende aus der Vorlage“ unter „Mehr“.

---

## 6. Ausgabe (Zählfläche)

**Aufgabe.** An der Theke jede Portion zählen, ohne hinzusehen. Ein Helfer mit Handschuh, eine Stunde lang, Tablet oder Handy; am Rechner nur, wer nachträgt.

**Was heute bricht**

- +1 ist 72 px hoch, die übrigen Zähltasten rund 30 px (`docs/anwender/bilder/verpflegung/ausgabe-zaehlen.dunkel.png`). Auf dem Tablet sind es etwa 48 mal 30 px, das untere Drittel ist fast leer (`docs/anwender/bilder/geraet-verpflegung/ausgabe-zaehlen.png`). Das bricht HH7 für alles außer +1.
- „davon 1 vegetaris…“ ist abgeschnitten, die letzten Buchungen sind verdeckt (dieselben Bilder).
- Ob eine Zählung schon gebucht ist, entscheidet eine Pause von 3 s (`verpflegung/ausgabeSammlung.ts:24-28`). Das ist richtig, aber kaum zu sehen.

**Neuer Entwurf, Tablet und Rechner**

```
‹ Verpflegung    Abendessen bis 2130      39 von 81      Feldküche Gesamtschule
──────────────────────────────────────────────────────────────────────────────
Für wen                              │            9
 ● 1. Betreuungszug          28      │   für 1. Betreuungszug
   Technischer Zug           12      │   davon 2 vegetarisch
   Rettungsstaffel            9      │   bucht in 3 s   ▁▁▁▁▁     Jetzt buchen
   ohne Empfänger                    │
   suchen                            │  Zuletzt
                                     │  2102  12  Technischer Zug  zurücknehmen
──────────────────────────────────────────────────────────────────────────────
  vegetarisch +1  │  ohne Schwein +1  │  weitere Kost  │  Menge eingeben
      − 1         │       + 5         │      + 10      │
──────────────────────────────────────┴────────────────┤         + 1
      alle 28 für 1. Betreuungszug                     │
```

**Handy**

```
‹ Abendessen        39 von 81
Feldküche Gesamtschule
Für  1. Betreuungszug, 28          ändern
─────────────────────────────────────────
                  9
davon 2 vegetarisch, bucht in 3 s
Zuletzt 12 Technischer Zug  zurücknehmen
─────────────────────────────────────────
 vegetarisch +1  │  andere Kost
    − 1    │    + 5    │    + 10
 Menge     │    alle 28
              + 1
```

- **Untere Hälfte sind Tasten.** Jede mindestens 72 px, in jeder Stufe (HH7), mit Handschuh 16 px Abstand (HH2); die Skizze zeigt nur die Lage. +1 ist am größten, volle Breite am Handy, ein Drittel am Tablet. Reihenfolge und Plätze ändern sich nie, auch nicht mit der Einheit.
- **Der Stand ist die größte Zahl auf dem Schirm** (44). Die Summe der Mahlzeit steht klein oben.
- **Die Pause sieht man**: „bucht in 3 s“ mit ablaufendem Strich, „Jetzt buchen“ daneben. Wechsel von Empfänger oder Stelle bucht vorher. Grenzen bleiben (3 s Ruhe, 15 s, 50 Portionen).
- **Kurz vibrieren** bei jedem Tipp, wo das Gerät es kann; nie die einzige Rückmeldung.
- **Für wen**: ohne Ausgabe zuerst, dann der Rest; Zuführung in einen Abschnitt und Betreuungsstelle bleiben wählbar. „Alle 28“ ist die heutige Stärke-Taste. Hat die Einheit schon etwas bekommen, auch gerade eben an einem anderen Gerät, sagt die Taste „hat schon 28“ und bucht erst beim zweiten Tipp. Sonst zählen zwei Helfer dieselbe Einheit doppelt. Ohne Netz ist das nicht zu sehen; dann steht dort „ohne Abgleich“.
- **Zurücknehmen** ist endgültig (`src/routes/verpflegung.rs:589`). Deshalb zweite Handlung an derselben Stelle: „12 Portionen zurücknehmen?“, kein Fenster. Ohne Netz ist es gesperrt mit Grund, die Warteschlange kennt keine Rücknahme (`offline/queue.ts`). Vorgemerktes lässt sich verwerfen, solange es nicht gesendet ist.
- **Haupttaste** ist +1. Sie trägt als einzige die helle Fläche.

**Zustände**

| Zustand | Was dasteht |
| --- | --- |
| ohne Netz | Zählen geht weiter. Oben „Ohne Netz, 9 vorgemerkt“, die Summe zählt sie nicht mit (NW3). Geräteverlust ist dann Datenverlust, das steht dabei |
| nicht gebucht | roter Streifen über den Tasten: „12 Portionen nicht gebucht, Stelle ist aufgelöst“, mit „Erneut“ und „Verwerfen“; bleibt, bis jemand handelt |
| Mahlzeit vorbei | Tasten gesperrt, an ihrer Stelle „Seit 2130 vorbei. Trotzdem zählen“ |
| noch keine Stelle gewählt | an Stelle der Tasten die Stellenliste in 72 px |
| Stelle aufgelöst | Tasten gesperrt mit Grund, Nachtragen mit Zeit davor bleibt offen |
| kein Recht | Stand lesbar, statt Tasten ein Satz |
| fremde Buchungen | warten hinter „2 neu“, solange jemand in der Liste ist (Regel von heute) |

**Zeitlinie**: Diese Fläche ist die Ausnahme. Unten gehören die Tasten hin, deshalb gibt es hier **keine Zeitlinie und keine Schnellerfassung**. Rote Hinweise erscheinen im Kopf und überdecken keine Taste. „Zurück“ bringt die Linie wieder.

**Nicht im ETB**: Ausgabe und Rücknahme stehen heute nicht dort; das bleibt so. Zeitfenster, Bedarf sowie Betrieb und Auflösung einer Stelle schreiben weiter einen Eintrag (`src/routes/verpflegung.rs:50-53`).

**Abweichungen, eine Form für alle**

| | am Tablet der Stelle | am eigenen Gerät |
| --- | --- | --- |
| Übersicht davor | nur Mahlzeiten der eigenen Stelle, laufende offen | Tagesband (Abschnitt 4) |
| Stelle | steht fest, keine Wahl; „Ausgabe anderswo“ beim Nachtragen | wählbar, zuletzt gewählte vorbelegt |
| Fehlt etwas | „Fehlmenge melden“ öffnet die Meldung mit Text | „nachfordern“ |
| Planen, Bedarf, Löschen, Stellen | nicht vorhanden | nach Recht |
| Navigation unten | keine, Hülle des Geräts | ausgeblendet, „‹ Verpflegung“ führt zurück |

---

## Fenster und wohin sie gehen

| Heute ein Fenster | Neu |
| --- | --- |
| Schicht beginnen | Zeile „Ohne Schicht“, Akte mit Beginn (Eintreffen vorbelegt) und Länge |
| Ablösung vollziehen, planen, Schichtlänge | Akte der Schicht |
| Vollzug zurücknehmen | am Balken und in der Akte |
| Block anlegen, bearbeiten, löschen; Rechtsklickmenü | Akte; Rechtsklick bleibt als zweiter Weg |
| Wechsel an UHS, in der Pause | Akte |
| Blöcke erzeugen, einlesen | Akte, ganze Fläche |
| Helfer anlegen, bearbeiten, löschen | Personenleiste und Akte |
| Zeitfenster anlegen | „Mahlzeit planen“ als Zeile unter dem Band |
| Ausgabe nachtragen | Zeile unter der Mahlzeit: Menge, für wen, Stelle, Zeit |
| Menge eingeben | Ziffernblock an der Stelle der Tasten |
| Ausgabe zurücknehmen, Mahlzeit löschen | zweite Handlung an der Stelle |
| Stelle anlegen, bearbeiten | Akte der Stelle |

Als echte Unterbrechung bleibt nur die Nachfrage „Schicht länger als 24 h“, und auch sie steht am Feld.

**Entfallen ersatzlos, als Darstellung, nicht als Funktion**: Umschaltleisten beider Seiten, Kasten „Dienstzeit“, die drei Zahlenkästen je Mahlzeit, Grün für „besetzt“, „gedeckt“ und „aktiv“, die Vorgabe „welche Ansicht zuerst“ für den Sanitätsdienst.

## Was hier den Seitenformen widerspricht

1. **Plan allein trägt nicht.** Die eilige Frage „was tue ich jetzt“ beantwortet ein Raster zu langsam. Der Plan braucht immer den Handlungskopf.
2. **Ausgabe ist kein Plan** und auch keine gewöhnliche Erfassung. Sie ist eine Zählfläche und sollte eine eigene Form werden; Sichtung oder Eintreffen vieler könnten sie mitnutzen (nicht geprüft).
3. **„Die Zeitlinie steht auf jeder Seite“ gilt beim Zählen nicht.** HH7 verlangt den Platz unten.
4. **Am Handy gibt es keinen waagerechten Plan**, sondern eine Liste nach Uhrzeit.
5. **Verpflegung hat keine Akte am Rand** für die Mahlzeit. Bei einer einzigen Sache wäre sie nur schmaler Text neben leerer Fläche.

## Nicht geprüft

- Der gefüllte Schichtplan eines Einsatzes, der Schichtplan am Handy, die Fenster für Block, Einlesen, UHS und Pause: kein Bild gesehen, nur Code und das Bild der Vorplanung.
- Ausgabe und Tag aus Vorlage fehlen im Rundgang; benutzt sind die Bilder der Anwenderdokumentation.
- Warum die Demo „Keine Einheit im Dienst“ zeigt: vermutlich fehlen den Einheiten die Einsatzperioden, nicht nachgewiesen.
- Tempo des Plans mit mehr als 50 Zeilen; Zurücknehmen eines ganzen angelegten Tages; Vibration in den Hüllen.

## Gegenprüfung

- Geprüft: 11 Belegstellen am Code, Bilder 030 und 034 (Führungswagen) und „ausgabe-zaehlen“. Sie treffen zu.
- Behoben: Die Taste im Kopf und die Taste in der Akte heißen gleich; jetzt steht da, dass nur die Akte vollzieht.
- Behoben: „Zurücknehmen dauerhaft“ stimmte nicht, der Server lehnt es nach dem nächsten Wechsel ab.
- Behoben: Zwei Helfer konnten dieselbe Einheit mit „alle 28“ doppelt buchen. Rücknahme ohne Netz war nicht geregelt.
- Behoben: Es klang, als stünde von der Verpflegung nichts im ETB. Nur Ausgaben fehlen dort.
- Offen: `13-geraete.md:449` färbt gelb schon 30 min vor Ende und rot nach Ende; hier gilt gelb nach Ende, rot nur bei gemeldeter Fehlmenge.
- Nicht geprüft: Tablet- und Handschuhbilder der Ausgabe, Schichtplan mit vielen Zeilen, Zählfläche am Gerät.
