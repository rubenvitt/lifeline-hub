# 04 Kräfte: Tafel, Personen, Verlauf, Einheit, Vorlage, Einsatzkraft

Entwurf vom 23.12.2026. Kein Produktcode. Codepfade gelten ab `frontend/src/`, Bilder ab dem Arbeitsordner des Rundgangs (`rundgang/`, `shots/`) oder ab `docs/anwender/bilder/`.

## Kern

1. Es gibt **eine** Seite „Kräfte“. „Einheiten“ und „Personal“ sind keine eigenen Ziele mehr, sondern Blickwinkel darauf.
2. Oben steht, **was jemand tun muss** (Rückmeldung einholen, Eintreffen eintragen), jeweils mit Taste. Zahlen kommen danach.
3. Einheit und Einsatzkraft öffnen sich als **Akte neben der Tafel**. Die Lage bleibt sichtbar.
4. **„Im Einsatz“ und „vor Ort“ sind getrennt.** Heute zählt „Wer ist da“ auch alarmierte Kräfte mit.
5. Zuordnen geht überall gleich: antippen, „Verschieben“, Ziel antippen. Ziehen bleibt ein Zweitweg für die Maus.
6. Am Handy stehen die Abschnitte untereinander. Niemand rollt mehr quer.

## Gemeinsam für das ganze Paket

**Aufbau.** Die Kategorie „Kräfte“ im Kopf öffnet das zuletzt benutzte Modul, beim ersten Mal die Tafel (`15-rahmen.md`). Umschalter in der Seite: **Tafel, Personen, Verlauf**. Fahrzeuge, Material, Ablösung und die übrigen Nachbarn liegen in der zweiten Ebene der Navigation (eigene Pakete).

**Warum zusammenlegen.** „Kräfte“ und „Einheiten“ stehen heute untereinander in der Navigation und führen zur selben Tafel (`rundgang/fuekw/025`, `026`; `einsatz/modulRegistry.ts:321-354`). „Personal“ hat schon keinen Navigationseintrag mehr (`modulRegistry.ts:353`). Rechte und Freigaben je Modul bleiben, wie sie sind.

**Adressen.** `personal`, `einheiten` und ihre Parameter leiten weiter wie heute (`App.tsx:226,228`). Einheit und Einsatzkraft behalten ihre Adresse. Sie öffnet am breiten Schirm Tafel plus Akte, am schmalen die Akte allein.

**Wörter, die überall dasselbe heißen:**

| Wort | Bedeutung | heute |
| --- | --- | --- |
| im Einsatz | ab Alarmierung, bis entlassen | „Wer ist da“ zählt alle disponierten Personen, ohne den Status zu prüfen (`kraefte/tafel/fragen.ts:168-181`) |
| vor Ort | ab Eintreffen in der Zeitachse; fehlt es, „—“ | nur im Verlauf unterschieden |
| frei (Einheit) | Einheit oder ein eigenes Fahrzeug verfügbar | Tafel sagt „1 frei“, der Personenpool gleichzeitig „Frei 0“ |
| nicht eingeteilt (Person) | keiner Einheit zugeordnet | heißt im Pool ebenfalls „frei“ |
| Stärke | mit Untereinheiten; eigene Kräfte stehen in Worten daneben | Sanitätszug: Tafel 6, Arbeitsplatz „Ist 2“ (`kraefte/arbeitsplatz/EinheitFelder.tsx:127`) |

**Akte neben der Liste.** Ein gemeinsamer Baustein entscheidet nach dem Platz der Seite, ob sie daneben steht oder die Tafel ersetzt; diese Datei nennt dafür kein eigenes Maß. Bedingung hier: Daneben bleiben zwei Spalten lesbar. „Breit“ macht die Akte zur ganzen Seite. `Esc` schließt, `↑`/`↓` geht zur nächsten Einheit, der Fokus kehrt zur Karte zurück. Ein angefangener Text sperrt das Weiterblättern nicht, er bleibt als Entwurf an seiner Einheit.

**Fremde Änderung.** Jedes Feld schickt den Wert mit, den man gesehen hat, wie heute. Bei Abweichung steht am Feld: „Von Meyer um 1412 geändert: Logistik. Deinen Wert trotzdem setzen?“ Der Status am Fahrzeug tut das heute nicht („Der FMS-Status fragt nicht nach“, Kapitel `fahrzeuge`); er braucht es, bevor er direkt an der Karte änderbar wird. Ändert sich die Tafel, während jemand zeigt, wählt oder zieht, sammelt sie die Änderungen und zeigt „3 Änderungen übernehmen“ (gibt es heute, bleibt).

**Netz weg.** Lesbar bleiben Einheiten, Personal, Fahrzeuge, Material, Abschnitte, Aufträge und Zeitachse (`api/queryKeys.ts:1843-1863`). Eine Rückmeldung lässt sich vormerken. Alles, was Bestehendes ändert, ist vorher gesperrt, mit einem Satz oben: „Ohne Verbindung. Stand 1432. Rückmeldungen werden vorgemerkt, Umgliedern geht erst wieder mit Verbindung.“ Gesperrte Tasten tragen das Schloss, bevor jemand tippt; Antippen nennt denselben Grund. Nachforderungen und damit „kommt“ liegen nicht im Lagebild: Nach einem Neuladen steht dort „ohne Netz nicht geladen“, „Eintreffen eintragen“ ist gesperrt. Ohne Netz vormerken lässt sich ein Eintreffen nur im Bereitstellungsraum (`offline/schreiben.ts:315`).

**Rücknahme.** Umgliedern, Status, Zuordnung, Entlassen: sofort, mit „Rückgängig“ in der Quittung und am Eintrag (heute 10 min, gleiche Person, `kraefte/tafel/useUmgliedern.ts:27`). Auflösen und Stornieren: zweite Handlung mit dem Namen auf dem Knopf.

---

## 1. Kräfte, Tafel

**Form:** Tafel, darüber ein kurzer Kopf aus der Form Handlung. Die Route bleibt `kraefteuebersicht`.

**Aufgabe:** Sehen, wer wo mit welchem Auftrag steht, und jemanden verschieben. S1 und S3 haben sie dauernd offen, die Einsatzleitung schaut vor jeder Entscheidung hinein, der Abschnittsleiter am Tablet sucht seine Spalte.

**Was heute bricht**
- Sechs gleich große Kennzahlen stehen vor der ersten Einheit. Die zwei, die Handeln verlangen, sehen aus wie die anderen (`rundgang/fuekw/025`).
- Am Führungswagen passen gut vier Spalten; die vierte ist angeschnitten, die Personensuche unsichtbar. 298 px gehen an die Navigation, eine Spalte braucht 280 px (`kraefte/tafel/KraefteTafel.tsx:139`; `docs/design/2026-12-23-neues-design-system/bilder/heute-kraefte-tag.png`).
- Mit Handschuh sind zwei Karten im Bild, am Handy mit Handschuh keine einzige (`shots/fuekw-handschuh/04…`, `shots/handy-handschuh/04…`).
- „Ausfall“ zählt Fahrzeuge und Material in einer Zahl und zeigt sie rot („3 Sanitätsrucksack +2“, `rundgang/fuekw/025`). Auf der Karte ist das Material gelb.
- Die Rückmeldung nennt ihr Alter, nicht die Fälligkeit: „vor 1 h 40 min“ ohne Hinweis lässt offen, ob das gut ist. Eine ruhende Einheit gilt nie als überfällig (`meldungen/rueckmeldung.ts:93`), die Karte sagt das nicht.
- Vier Knöpfe nebeneinander, dazu Umschalter und Pfeil.

**Neu, Rechner (1440 × 900, Akte zu)**

```
Kräfte   19 im Einsatz, 11 vor Ort   1/4/14//19        Tafel  Personen  Verlauf     [Einheit bilden]  Mehr

! Sanitätsgruppe 2 hat sich noch nicht gemeldet, fällig seit 1840         Rückmeldung eintragen
  Betreuungsgruppe, Rotkreuz Kreisverband 2/20-1, erwartet um 1945         Eintreffen eintragen
  1 weiteres: KTW 85-2 ausgefallen (Sanitätsgruppe UHS)                     Ansehen

Zeigen: alle 11   frei 1   ohne Auftrag 6   Ausfall 1   Material offen 1   Suchen: Einheit, Fahrzeug, Name

Neu / ohne Abschnitt 1    Sanitätsdienst 8        Betreuung 1          Logistik 2         Personensuche 7
0/1/0//1                  angespannt 1/1/6//8     planmäßig 0/1/0//1   planmäßig 0/0/2//2 0/1/6//7
----------------------    --------------------    -----------------    ----------------   ----------------
[TZ] Logistiktrupp   1    [TZ] San-Zug       6    [TZ] Betreuungs-     [TZ] Erkundungs-   [TZ] Rettungs-
auf Anfahrt               am Einsatzort           gruppe          1    trupp Mühlbach 2   hundegruppe  7
Nr. 4 Stromerzeuger …     Nr. 5 Erkundung …       ohne Auftrag         ohne Auftrag       ...
S3 93-1                   S4 11-1                 S4 19-1              ohne Fahrzeug
1720, fällig 1920         1815, fällig 2015         1835, fällig 2035    1815, fällig 2015
kommt 1945                | Rettungsstaffel  4
Betreuungsgruppe          | am Einsatzort, 1 Fahrzeug auf Anfahrt
Eintreffen eintragen      | S4 83-1  S3 83-2
                          ! Sanitätsgruppe 2  0
                          noch keine Rückmeldung

Entlassen 3   Aufgelöst 1   Aus dem Einsatz genommen 2
================================ Zeitlinie =========================================================
```

Zahlen und Uhrzeiten in allen Skizzen sind Beispiele. `!` trägt nur, was jetzt fällig ist; Erwartetes steht ruhig darunter und bekommt es erst, wenn die Zeit verstrichen ist.

**Karte.** Keine Umrandung, nur Abstand und eine Linie zwischen Einheiten. Vier feste Zeilen: *Zeichen, Name, Stärke* / *Stand und Auftrag* / *Fahrzeuge mit Status* / *letzte Rückmeldung, fällig um*. Eine Hinweiszeile gibt es nur, wenn etwas fehlt. Ruhende Einheit: „Rückmeldung nicht erwartet“. Die Karte sagt „fällig 1920“, keine Farbe; ab der Fälligkeit steht das Zeichen `!` davor und die Zeile ist gefüllt.

**Namen der Besatzung** stehen nicht mehr auf jeder Karte. Sie erscheinen in der Akte, bei Treffern der Suche und über „Mehr, Besatzung zeigen“ (merkt sich die Person). Grund: Sie nehmen je Karte ein bis drei Zeilen und beantworten die Frage „wer steht wo“ selten.

**Spalten nach Platz.** Die Zahl der Spalten folgt der Breite der Tafel. Passen nicht alle, steht am Rand „noch 2 Abschnitte: Personensuche, Verpflegung“ als Taste, nicht eine angeschnittene Karte. Leere Abschnitte schrumpfen auf ihren Kopf, bleiben aber Ziel beim Verschieben. „Neu / ohne Abschnitt“ steht zuerst, weil dort Arbeit wartet: nicht übernommen, nicht eingeteilt, kommt. Ist alles eingeteilt und nichts erwartet, fällt die Spalte auf den Kopf zusammen.

**Direkt an der Sache:** Name antippen öffnet die Akte. Status am Fahrzeug antippen wählt den neuen Status. Karte wählen (Langdruck, `x` oder Häkchen beim Überfahren), dann unten die Leiste „Sanitätsgruppe 2: Verschieben, Rückmeldung, Ablösung planen, Entlassen“. „Verschieben“ hebt alle gültigen Ziele hervor (Abschnitt, Unterabschnitt, Obereinheit), ungültige nennen den Grund. Ein Tipp verschiebt. Pfeiltasten bewegen nur den Fokus, erst `Enter` setzt. Das sind drei Schritte ohne Ziehen, wie `kraefte/AGENTS.md` verlangt. Mehrere Einheiten gehen zusammen.

**Haupttaste:** „Einheit bilden“. Ist eine Akte offen, geht die helle Taste an die Akte, „Einheit bilden“ wird eine gewöhnliche Taste.

**Unter „Mehr“:** Personal holen, Drucken oder als PDF, Meldeblatt, In Lagebericht übernehmen, Besatzung zeigen. „In Lagebericht übernehmen“ bleibt gesperrt mit Grund, bis alle Listen da sind.

**Handy, auch Handschuh**

```
Kräfte  19 im Einsatz              Zeigen: alle
! Sanitätsgruppe 2 meldet sich nicht
  Rückmeldung eintragen
v Sanitätsdienst 8   angespannt
  San-Zug            6   am Einsatzort   fällig 2015
  | Rettungsstaffel  4   1 Fz auf Anfahrt
  ! San-Gruppe 2     0   keine Rückmeldung
> Betreuung 1   > Logistik 2   > Personensuche 7
[ Einheit bilden ]
Führung  Kräfte  Betroffene  Lage  Kommunikation
```

Abschnitte sind aufklappbare Gruppen, der eigene Abschnitt ist offen, sofern bekannt. Eine Einheit hat zwei Zeilen. Bei Handschuh steht nur eine Handlungszeile oben, der Rest unter „2 weitere“. Verschieben: Einheit öffnen, „Verschieben“, Abschnitt aus einer Liste mit großen Zielen.

**Tablet am Führungsfahrzeug:** wie Rechner, 2 bis 3 Spalten, wischen springt spaltenweise. Die Akte legt sich über die Tafel, die gewählte Spalte bleibt links sichtbar.

**Zustände**
- *Leer:* „Noch keine Einheit im Einsatz.“ Drei Wege mit Zahl: „Aus Vorlage (4)“, „Eigene Einheit bilden“, „Fahrzeuge holen (12 bereit)“. Kommt schon jemand, steht die Zeile „kommt“ davor.
- *Lädt:* Spaltenköpfe sofort, Karten als ruhige Platzhalter in ihrer späteren Höhe. Keine Null, solange eine Zahl fehlt.
- *Kein Recht:* Fehlt das Leserecht für Fahrzeuge, zeigt die Karte „Fahrzeuge: keine Freigabe“, nicht „ohne Fahrzeug“. Eine Frage, die diese Daten braucht, ist aus und nennt den Grund.
- *Viele (50+):* ab 8 Einheiten je Abschnitt nur Zeile 1 und 2 je Einheit, Untereinheiten eingeklappt mit Zahl. Handlungsbedürftige Einheiten bleiben voll. Suche springt zur Karte und rahmt sie, sie blendet nichts aus. Nicht geprüft, ab wann das Bild kippt.
- *Filter:* „frei 1“ dämpft die anderen und nennt sich: „Zeigt 1 von 11, alle zeigen“. Beim nächsten Öffnen ist er weg.

**Zeitlinie:** war: alarmiert, eingetroffen, umgegliedert, entlassen. Kommt: erwartetes Eintreffen, Ablösung, fällige Rückmeldung. Ein Punkt führt zur Karte.

**Entfällt, und wo es bleibt**

| heute | neu |
| --- | --- |
| Fragezeile mit sechs Kästen | Handlungszeilen oben, Rest in „Zeigen“; Ablösung fällig ist eine Handlungszeile |
| „8 Fahrzeuge“ im Kopf | im Bestand Fahrzeuge |
| „Stand 1900“ im Kopf | nur noch, wenn die Daten nicht aktuell sind |
| „Personal disponieren“ im Kopf | „Mehr“, Ansicht Personen, Akte der Einheit |
| Drei-Punkte-Menü je Karte | Leiste der gewählten Einheit, gleiche Punkte |

---

## 2. Kräfte, Personen (bisher auch „Personal“)

**Form:** Bestand, rechts die Akte der Einsatzkraft.

**Aufgabe:** Eine Person finden oder die passende Qualifikation, und sehen, wer zu lange im Einsatz ist. S1 bei Eintreffen und Ablösung, die Einsatzleitung bei „Haben wir noch einen Notarzt?“.

**Was heute bricht**
- Rund 60 px je Zeile, acht Personen im Bild (`shots/fuekw-nacht/05b-personal.png`); mit eingeblendeter Einheit sind vier von zwanzig Zeilen drei Textzeilen hoch (`docs/anwender/bilder/personal/einteilen.png`).
- Nach Einheit gruppiert, aber ohne Gruppenköpfe: Die Einheiten stehen als Zahlensatz über der Tabelle. Der Tabellenzweig zeichnet absichtlich keine (`components/Datensicht.tsx:449-450`). Die Spalte Einheit ist zugleich ausgeblendet mit der Begründung, der Gruppenkopf trage sie (`kraefte/personen/PersonenAnsicht.tsx:611-613,1084`).
- Jede Zelle trägt einen Stift oder „Fahrzeug eintragen“. Im Bild sind das über 40 blaue Stellen, die alle gleich wichtig aussehen.
- „alarmiert“ steht bei allen 20 Personen als Knopf mit Kante, auch bei Kräften am Einsatzort.
- Handy: anderthalb Personen im Bild (`rundgang/handy/027`).

**Neu, Rechner**

```
Kräfte   19 im Einsatz, 11 vor Ort        Tafel  Personen  Verlauf           [Personal holen]  Mehr
Zeigen: alle 19  nicht eingeteilt 1  über 12 h 0  Notarzt 1  Sprechfunker 4  ...   Nach: Einheit   Suchen

Nicht eingeteilt                                                                           1
  M   Neu, Tim         Helfer               —            alarmiert    0 min               Einteilen
Sanitätszug Musterstadt                                   1/0/1//2, mit Untereinheiten 6
  F   Mustermann, Max  Zugführer            11-1         am Einsatzort   —
  M   Platzhalter, N.  Sprechfunker         11-1         am Einsatzort   —
| Rettungsstaffel                                         0/0/4//4
  M   Probe, Anna      Notarzt              83-1         am Einsatzort   4 h 47 von 12 h
```

- Zeile 36 px, einzeilig. Lange Qualifikation wird gekürzt, die wichtigste zuerst; vollständig in der Akte.
- Der Gruppenkopf bleibt beim Rollen oben stehen und führt zur Einheit. Er kommt als Überschrift über der Teilliste, nicht als Tabellenzeile. So bleiben feste Spalten und Vorlesen sauber.
- „Im Einsatz“ steht gegen die Grenze: „4 h 47 von 12 h“. Ab der Grenze „zu lang“ in Gelb, nicht Rot: heute ist es die Rolle `achtung` (`kraefte/AGENTS.md:90`). Ohne Ereignis „—“.
- Spalten nach Platz: Position, Name mit Marke der Helfer-App, Qualifikation, Fahrzeug, Status, Dienst. Einheit als Spalte, sobald nicht nach ihr gruppiert wird. Funktion, Abschnitt, Ruhe, Träger, Bemerkung über „Spalten“. Fällt eine Spalte aus Platzmangel weg, steht sie dort als „kein Platz“.

**Direkt an der Sache:** Feld antippen oder `Enter`, ändern, `Enter`. Ohne Dauerstift: Die Unterkante zeigt sich bei Zeiger oder Fokus, bei Hand und Handschuh öffnet die Zeile die Akte. Mehrere wählen, dann „Einteilen“, „Status“, „Entlassen“. Jede Sammelhandlung nennt danach Zahl und Namen und lässt sich zusammen zurücknehmen.

**Haupttaste:** „Personal holen“. Sie öffnet **eine** Erfassung statt zweier Dialoge: tippen, Treffer aus dem Stamm wählen; ohne Treffer „Neu, Tim als Person ohne Stammeintrag aufnehmen“ mit Qualifikation, Träger, Position. Dazu wohin (Einheit, Fahrzeug) und unten die Taste „3 Kräfte in Rettungsstaffel holen“. Serie über „und weiter“. „Nichts gefunden“ und „Stamm nicht geladen“ bleiben zwei verschiedene Sätze.

**Handy:** zwei Zeilen je Person: Name und Status / Position, Einheit, Fahrzeug, Dienst nur bei Warnung. Gruppenkopf klebt oben. Suche und „Zeigen“ in einer Zeile.

**Zustände:** *Leer:* „Noch niemand im Einsatz“, Wege Personal holen und Einheit aus Vorlage. *Kein Recht an Einheiten:* Gruppierung nach Einheit aus, Spalte fehlt mit Satz über der Liste, nie „nicht eingeteilt“. *Viele (200+):* nur sichtbare Zeilen zeichnen, Suche im Browser muss über die Suche der Seite laufen; Messung offen. *Netz weg:* wie oben.

**Zeitlinie:** Eintreffen, Entlassen, Ablösung; ist eine Person gewählt, nur ihre Ereignisse.

**Bleibt:** Entlassene als eigene Gruppe am Ende, erneut disponieren von dort; Druckliste unter „Mehr“; Sortierung und Filter in der Adresse, aber der nächste Neueinstieg zeigt alle.

---

## 3. Kräfte, Verlauf

**Form:** Plan. Kein Bild im Rundgang; gesehen wurde nur `docs/anwender/bilder/meldebild/kraefteverlauf.png`.

**Aufgabe:** Nachvollziehen, wann wie viele da waren. Für Lagebericht, Übergabe, Einsatznachbereitung. Selten, dann aber genau.

**Was heute bricht**
- Balken und Legende widersprechen sich: „vor Ort“ ist in der Legende dunkel gefüllt, im Bild gibt es keinen dunklen Balken. Die Zeit ab Eintreffen erscheint als leeres gestricheltes Feld „noch im Einsatz“. Das liest sich wie „fehlt“.
- Das Bild endet bei jetzt. Erwartete Kräfte und Ablösungen fehlen, obwohl die Tafel sie kennt.
- Drei Zeitbilder derselben Sache: Verlauf, Zeitachse in der Akte und künftig die Zeitlinie.

**Neu, Rechner**

```
Kräfte                             Tafel  Personen  Verlauf                         Mehr
                  08      10      12   jetzt 1206    14      16      18
im Einsatz   9    ____|"""""""""""""""""""|. . . . . . . . . .  +20 kommt 1945
vor Ort      9            ________________|
San-Zug           ---====================>|
Rettungsstaffel   ---====================>|               Ablösung 1700
San-Gruppe UHS          =================>|
kommt: Betreuungsgruppe                   |                         o 1945
------------------------------------------------------------------------------
1101  Sanitätsgruppe UHS eingetroffen, +3, danach 9          Zeit berichtigen
```

- Eine Sprache für alle Balken: dünn = alarmiert, voll = vor Ort, Pfeil = läuft weiter, Kreis = erwartet. Das Wort steht am ersten Balken, keine Legende darunter.
- Rechts von jetzt nur Zugesagtes und Geplantes, gestrichelt und beschriftet. Keine Hochrechnung der Stärke.
- **Zeitregler:** Marke ziehen, `←`/`→` oder Uhrzeit eingeben. Oben steht dann in Gelb: „Stand 1130, nicht jetzt“ mit „Zurück zu jetzt“. Alle Tasten zum Ändern sind so lange aus. Die Tafel zu einem früheren Zeitpunkt zu zeigen ist wünschenswert; ob der Server Gliederung und Abschnitt je Zeitpunkt kennt, ist nicht geprüft. Bis dahin gilt der Regler nur für Verlauf und Stärke.
- Die Liste darunter ist die gleichwertige Textform, neueste oben, Punkt und Zeile markieren einander.

**Haupttaste:** keine. Es ist eine Leseansicht; „In Lagebericht übernehmen“ steht unter „Mehr“. **Direkt:** Zeit eines Ereignisses berichtigen, mit Grund; das Alte bleibt durchgestrichen stehen.

**Handy:** Kurve in voller Breite, darunter die Liste. Balken je Einheit erst nach Tippen auf „nach Einheit“.

**Zustände:** *Leer:* „Noch keine Kraft alarmiert oder eingetroffen.“ *Personal nicht lesbar:* Balken ja, Stärke „keine Freigabe“. *Viele:* nach Abschnitt gebündelt, aufklappbar. *Netz weg:* Ende der Kurve am letzten Stand, dahinter leer.

**Zeitlinie:** ist hier dieselbe Achse. Die Leiste unten rückt deshalb nicht als zweites Bild daneben, sondern richtet sich am selben Zeitausschnitt aus.

---

## 4. Akte der Einheit (bisher „Arbeitsplatz“, auch „aufgelöst“)

**Form:** Akte.

**Aufgabe:** Eine Einheit führen: Was meldet sie, was tut sie, wer ist dabei? S3 und Fernmelder beim Funkspruch, S1 beim Zusammenstellen, der Abschnittsleiter für seine Leute.

**Was heute bricht**
- Fünf Spalten nebeneinander: zwei Navigation, Gliederung, Mitte, Personenpool (`shots/fuekw-nacht/05d-einheit-detail.png`).
- Personen ordnet man auf vier Wegen zu: „Personal der Einheit übernehmen“ (je Fahrzeug), „Person zuordnen …“, Pool „→ Einheit“, „Disponieren“ (`docs/anwender/bilder/einheiten/arbeitsplatz.png`).
- Der Auftrag steht auf der Tafelkarte, hier aber erst im Reiter Angaben (`pages/EinheitDetailPage.tsx:1085`). Funk ebenso.
- Abschnitt und Über-Einheit stehen doppelt (`EinheitFelder.tsx:117`, `pages/einheit/EinheitKopf.tsx:355`), „Auflösen“ im Fuß und in den Angaben (`EinheitDetailPage.tsx:1185`, `pages/einheit/EinheitAufloesen.tsx`).
- „unterbesetzt“ ist rot, obwohl niemand jetzt handeln muss.
- „Zur Tafel“ ist eine Taste, weil man die Tafel verlassen hat.

**Neu, Rechner neben der Tafel**

```
Sanitätszug Musterstadt   [TZ]                                  Breit   Schließen
Sanitätsdienst, keiner Einheit unterstellt      6, davon eigene 2      Soll 22

Rückmeldung   zuletzt 1815 über Funk: „Turnhalle belegt, 12 betreut“   fällig 2015
[ Wortlaut …                                    ]  Lage unverändert
[Rückmeldung eintragen]           wird Meldung und ETB-Eintrag, über Funk, 1902

Auftrag       Nr. 5 Erkundung Kirchberg, erteilt 1740                   Auftrag erteilen
Hinweis       Material: Sanitätsrucksack, Desinfektion nötig            Desinfektion eintragen
Dienst        seit 1413, 4 h 47 von 12 h                                 Ablösung planen

Fahrzeuge und Besatzung                                                 Zuordnen
  11-1  ELW 1    S4 am Einsatzort          2 von 3
        F  Mustermann, Max    Zugführer, führt die Einheit
        M  Platzhalter, Nora  Sprechfunker
  ohne Fahrzeug  —
Untereinheiten   Rettungsstaffel 4,  Sanitätsgruppe 2 0,  Sanitätsgruppe UHS 2
Kann   Notarzt 1, Notfallsanitäter 2, Rettungssanitäter 2 …   fehlt: Arzt 1

Material 4 >     Funk: Rotkreuz 1, Telefon >     Zeitachse 6 >     Angaben >
Weiteres: Untereinheit bilden, Gerät koppeln, Entlassen, Auflösen
```

- Keine Reiter für das, was man im Einsatz braucht. Material, Funk, Zeitachse und Angaben klappen an Ort und Stelle auf. Alte Verweise auf Reiter und Felder öffnen den passenden Block.
- **Haupttaste „Rückmeldung eintragen“.** Weg und Zeit sind vorbelegt, die Zeit änderbar für Nachträge. Daneben steht, was daraus wird. Eine Rückmeldung wird Meldung und im selben Vorgang ETB-Eintrag (`crates/lifeline-fachmodule/src/meldung/repo.rs:453-496`), solange „Automatische ETB-Einträge“ an ist (Vorgabe an, `crates/lifeline-fachmodule/src/einsatz/effektiv.rs:72`). Ist es aus, sagt die Zeile „wird nur Meldung“. Einen Haken zum Abwählen gibt es nicht: Er würde den Nachweis schwächen. „Lage unverändert“ füllt den Text, sendet aber nicht.
- **Status** gehört dem Fahrzeug. Der Prototyp zeigt vier Wahltasten für die ganze Einheit; das stimmt nur für Einheiten ohne Fahrzeuge, sonst leitet sich der Stand aus den Fahrzeugen ab. Neu: Status am Fahrzeug antippen; bei mehreren dazu „alle Fahrzeuge setzen“, das die einzelnen Änderungen vorher nennt.
- **Ein Weg „Zuordnen“:** Er öffnet ein Suchfeld im Block. Treffer sind Personen und Fahrzeuge zusammen: zuerst nicht eingeteilte, dann aus dem Stamm, dann „bei anderer Einheit“ mit deren Namen. Qualifikation filtert („Notarzt“). Wählen, Fahrzeug antippen oder „ohne Fahrzeug“, fertig. Umhängen nennt vorher, wen es wo wegnimmt. „Alle freien der Einheit auf 11-1“ bleibt als Vorschlag über der Liste.
- **Breit** (oder Adresse direkt am großen Schirm): links die Gliederung, Mitte die Akte, rechts fest die Zuordnung mit Pool. Das ist der heutige Arbeitsplatz ohne die beiden Navigationsspalten und bleibt für das Zusammenstellen eines Zuges. Ziehen geht hier mit der Maus.
- „2 von 3“ steht in ruhiger Schrift. Gelb wird es erst, wenn eine geforderte Qualifikation fehlt.
- **Nicht übernommen** (aus Bereitstellungsraum): Oben steht „Übernehmen“ als Haupttaste, „Abweisen“ mit seiner Folge daneben (braucht zusätzlich Schreibrecht an Fahrzeugen), alles andere ist lesbar darunter.
- **Aufgelöst:** dieselbe Akte, lesend, mit Satz „Aufgelöst um 1822 von …“, letzter Besatzung, Material, Zeitachse. Keine zweite Seite im Kopf der Leute.

**Direkt an der Sache:** Name, Abschnitt, Obereinheit, Einheitsführer, Soll an Stärke und Qualifikation, Funkrufname, Bemerkung, Zeichen: Feld antippen, ändern, übernehmen. **Zweite Handlung:** „Sanitätszug Musterstadt auflösen“, darunter die Folgen: 2 Kräfte werden frei, 3 Untereinheiten rücken hoch, 1 Gerät endet. Ebenso „Übernahme stornieren“ und „Einheit stornieren“: für versehentlich angelegte Einheiten, nur ohne Kräfte, mit eigenem ETB-Text. Herkunft („aus Nachforderung #4“) steht unter Angaben.

**Zeitachse** als Block: Ereignisse untereinander, Uhrzeit links. „Zeit berichtigen“ und „Streichen“ stehen nicht mehr als zwei Knöpfe an jedem Ereignis (`docs/anwender/bilder/meldebild/zeitachse.png`), sondern öffnen sich mit dem Ereignis. Gestrichenes bleibt durchgestrichen mit Grund stehen. „Nachtragen“ und „Zeitraum nachtragen“ werden eine Taste mit der Wahl „Zeitpunkt oder Zeitraum“.

**Handy**

```
< Kräfte   Sanitätszug Musterstadt
6, davon eigene 2    am Einsatzort
zuletzt 1815, fällig 2015
[ Rückmeldung eintragen ]           fest unten
Auftrag Nr. 5 Erkundung Kirchberg
11-1  S4 am Einsatzort   2 von 3    >
Untereinheiten 3 >  Material 4 >  Funk >  Zeit >
```

Mit Handschuh bleibt über der Haupttaste nur die Lage (Stand, fällig, Auftrag), der Rest ist eine Liste großer Zeilen.

**Zustände:** *Leer:* „Noch keine Kräfte. Zuordnen.“ *Lädt:* Name und Stärke kommen aus der Karte sofort mit. *Kein Recht an Aufträgen, Material, Meldungen:* der Block bleibt mit „keine Freigabe“. *Nur lesen:* Felder ohne Unterkante, Haupttaste fehlt, ein Satz sagt warum. *Netz weg:* Rückmeldung geht und trägt „vorgemerkt“ (braucht sie eine Freigabe: „beantragt“), alles andere gesperrt. *Viele Kräfte:* Besatzung je Fahrzeug eingeklappt ab 20. *Zweite Person ändert gerade:* „Meyer bearbeitet den Abschnitt“ am Feld.

**Zeitlinie:** nur diese Einheit: Alarmierung, Eintreffen, Rückmeldungen, Aufträge, kommend Fälligkeit und Ablösung.

**Entfällt:** „Zur Tafel“ (schließen), vier Zuordnungswege (einer), doppelte Felder, Reiter. Alle Funktionen haben oben einen Platz.

---

## 5. Einheit bilden (Dialog, Vorlage, Untereinheit)

**Form:** Erfassung. Eine Fläche statt Dialog, der auf eine Seite weiterschickt. Kein Bild im Rundgang; gesehen: `docs/anwender/bilder/einheiten/vorlage-bilden.png`, `einheit-bilden.png`.

**Aufgabe:** Aus einem alarmierten Zug mit einem Vorgang eine führbare Einheit machen. S1 in den ersten Minuten, oft unter Zeitdruck.

**Was heute bricht**
- Wer im Dialog eine Vorlage wählt, landet auf einer anderen Seite mit neuem Aufbau.
- Dieselbe Tatsache steht zweimal je Zeile: links „umhängen aus «Rettungsstaffel»“, rechts „in «Rettungsstaffel»“.
- Fahrzeuge sind vorgewählt, Personen nicht. Das sieht nach Vergessen aus und ist nicht erklärt.
- Eine Obereinheit lässt sich mit Vorlage nicht wählen.

**Neu**

```
Einheit bilden                                                          Schließen
Vorlage   Sanitätszug Musterstadt v      Name  Sanitätszug Musterstadt 2
                                                „Sanitätszug Musterstadt“ gibt es schon
Abschnitt Sanitätsdienst v               Unterstellt  keiner Einheit v

Kommt mit                                              alle   keine
[x] Sanitätszug, Zugtrupp     Soll 1/1/2//4
    [x] 11-1  ELW 1
    [ ] Mustermann, Max   Zugführer, als Führer
    [x] Rettungsstaffel
        [x] 83-3  RTW
Schon woanders eingesetzt                              einzeln wählen
    [ ] 83-1 RTW       ist bei Rettungsstaffel, würde dort fehlen
Geht nicht
    85-2 KTW           außer Dienst

[Zug mit 2 Untereinheiten, 3 Fahrzeugen und 6 Kräften bilden]
```

- Ohne Vorlage fehlt nur der mittlere Teil; dieselbe Fläche, dieselbe Taste. „Untereinheit bilden“ öffnet sie mit gesetzter Obereinheit.
- Gruppen nach Folge statt nach Baum: kommt mit, schon woanders eingesetzt, geht nicht. Wegnehmen ist nie vorgewählt.
- Personen bleiben ungewählt, bis jemand sie anhakt; darüber steht: „Wer ist wirklich dabei? 6 stehen in der Vorlage“ mit „alle 6 übernehmen“. Eine Vorlage weiß nicht, wer gekommen ist.
- Die Haupttaste nennt, was entsteht. Scheitert ein Teil, entsteht nichts; der Grund steht an der Zeile und der Fokus dort.
- Danach öffnet sich die Akte der neuen Einheit neben der Tafel; die Karte ist kurz markiert.

**Handy:** Schritte untereinander, Haupttaste fest unten, jede Zeile ein großes Ziel. Mit Handschuh ist jede Einheit eine Zeile mit „3 Fahrzeuge, 6 Kräfte, ändern“. **Zustände:** keine Vorlage: Feld entfällt, „Vorlagen verwalten“ nur mit Recht. Vorlage lädt nicht: „ohne Vorlage bilden“ bleibt offen. Netz weg: gesperrt vor dem Öffnen, Eingaben bleiben als Entwurf. Große Vorlage: Untereinheiten eingeklappt mit Zahl.

**Zeitlinie:** Vorschau eines Punktes bei jetzt, „wird gebildet“. Ob das Eintreffen gleich mit eingetragen werden soll, fragt ein Schalter „schon eingetroffen, um …“, Vorgabe aus. Ob der Server das in einem Vorgang kann, ist nicht geprüft.

---

## 6. Akte der Einsatzkraft

**Form:** Akte, klein. Gesehen: `rundgang/{fuekw,handy}/081-e-personal-1.png`, `docs/anwender/bilder/personal/ansicht.png`.

**Aufgabe:** Eine Person einteilen, ihre Dienstzeit prüfen, sie entlassen. S1, Führer einer Einheit.

**Was heute bricht**
- Eine Seite mit 1100 px Breite für sieben kurze Felder; Stifte an jedem.
- „alarmiert“ neben „im Einsatz 4 h 47 min“ und einer Einheit am Einsatzort: Status und Zeitachse sagen nicht dasselbe.
- „Streichen“ steht rot an jeder Zeile der Zeitachse. Rot heißt hier „Vorsicht“, nicht „handeln“.
- „Kräfte ›“ und „Einheit ›“ sind Umwege zurück.

**Neu**

```
Probe, Anna     Notarzt                                          Schließen
Rettungsstaffel, 83-1, Mannschaft          Sprechfunkerin
am Einsatzort seit 0610
Dienst  4 h 47 von 12 h     Ruhe davor 9 h                          Ablösung planen
Hinweis Status steht noch auf alarmiert, Eintreffen 0610             Status angleichen
[Woanders einteilen]
Funktion Sprechfunkerin    Unfallhilfsstelle Turnhalle >    Bemerkung eintragen
Zeitachse 3 >    Stammdaten > (aus dem Stamm, dort ändern)
Aus dem Einsatz: Entlassen, Stornieren (noch 11 min)
```

- **Haupttaste nach Lage:** nicht eingeteilt „Einteilen“; eingeteilt „Woanders einteilen“; entlassen „Erneut holen“.
- „Status angleichen“ ist ein Vorschlag, keine Automatik.
- Entlassen: sofort, mit Rückgängig. Stornieren: zweite Handlung mit Namen, nur 15 Minuten lang (`pages/EinsatzkraftPage.tsx:102`), danach steht der Grund statt der Taste.
- Personen ohne Stammeintrag: Name, Qualifikation, Träger direkt änderbar, Kennwort „ohne Stammeintrag“ statt „ad-hoc“.

**Handy:** ganze Seite, Haupttaste unten. **Zustände:** kein Recht an Einheiten: „Einheit: keine Freigabe“; Netz weg: lesbar, Ändern gesperrt; keine Zeitachse: „—“ und „Eintreffen eintragen“. **Zeitlinie:** Ereignisse dieser Person; ihr Name steht nicht in der Zeitlinie anderer Seiten. **Bleibt:** Marken „führt die Einheit“ und Helfer-App, Zeitachse einer Entlassenen berichtigen, Zuordnung zur Unfallhilfsstelle, „im Stamm ändern“ für die Verwaltung.

---

## 7. Kleine Vorgänge

Sie stehen dort, wo man ist, nicht als Dialog in der Mitte. Am Handy als Blatt von unten.

| Vorgang | neu | Haupttaste | Besonderes |
| --- | --- | --- | --- |
| Rückmeldung | Zeile in der Akte; von der Tafel öffnet sie die Akte mit Fokus im Feld | „Rückmeldung eintragen“ | geht ohne Netz |
| Eintreffen | an der Zeile „kommt“ | „Eintreffen um 1948 eintragen“ | Zeit änderbar; bestehende oder neue Einheit wählbar |
| Entlassen einer Einheit | in der Akte, Folgen als Satz vom Server | „Sanitätsgruppe 2 mit 4 Kräften entlassen“ | mit Rückgängig |
| Fahrzeuge holen | gleiche Erfassung wie „Personal holen“ | „2 Fahrzeuge holen“ | Paket Fahrzeuge entscheidet die Einzelheiten |
| Besatzung übernehmen | Vorschlag in „Zuordnen“ | „4 Kräfte auf 83-1 setzen“ | nennt, wer schon woanders sitzt |
| Drucken, Meldeblatt | unter „Mehr“ | „Drucken“ | eigener Druckaufbau bleibt |

## 8. Helfer alarmieren

Nachgetragen beim Abgleich (`abdeckung.md`). `03-einsatz-und-planung.md` (Abschnitt 8) und `15-rahmen.md` (Abschnitt 1) schicken den Helfer-Alarm hierher.

**Form:** Handlung. Auslösen ist eine seitliche Fläche der Tafel, der laufende Alarm eine Handlungszeile über ihr, die Rückmeldungen sind eine Akte neben ihr.

**Aufgabe:** Kräfte mit der Helfer-App nachrufen und sehen, wer wann kommt. Selten, dann eilig, oft nachts.

**Was heute bricht**

- Der Alarm steht unter Einstellungen, Geräte, über der Helferliste (`pages/einstellungen/EinsatzGeraete.tsx:484`). Wer kommt, sieht man dort, nicht bei den Kräften.
- Der zweite Weg ist ein Zeichen ohne Wort im Kopf (`einsatz/HelferAlarmKopfKnopf.tsx:33`).
- Das Auslösen braucht nur einen Druck (`pages/einstellungen/HelferAlarmDialog.tsx:77`). Alarmieren verlangt zwei Handlungen (SF2).
- „Kommt“, „angemeldet“ und „noch keine Antwort“ stehen als gleiche graue Kette (`docs/anwender/bilder/helfer-alarmieren/rueckmeldungen.png`).

**Neu, Rechner, der Alarm läuft**

```
Kräfte   19 im Einsatz, 11 vor Ort            Tafel  Personen  Verlauf     [Einheit bilden]  Mehr

  Helfer alarmiert 1322, 2 Gruppen: 3 kommen, 1 nicht, 4 ohne Antwort, 1 nicht erreichbar     Ansehen

 ... Tafel ...                              | Helfer-Alarm 1322              Schließen
                                            | Bereitschaft Süd, Fahrer. Von Muster, Ida
                                            | „Treffpunkt Parkplatz Sporthalle.“
                                            |
                                            | Kommen 3
                                            |   Kim Beispiel      gegen 1405
                                            |   Alex Muster       gegen 1350, angemeldet
                                            | Ohne Antwort 4
                                            |   Robin Beispiel    zugestellt, nicht gesehen
                                            | Kommen nicht 1
                                            | ! Jo Muster         noch angemeldet, klären
                                            | Nicht erreichbar 1
                                            |   Sam Beispiel      auf anderem Weg nachfassen
                                            |
                                            | [ Nochmals alarmieren ]   [ Alarm beenden ]
```

**Auslösen.** „Mehr“, dann „Helfer alarmieren“; dieselbe Fläche öffnet die Suche („alarmieren“).

```
Helfer alarmieren                                   Schließen
Gruppen     [x] Bereitschaft Süd    6 von 9 erreichbar
            [ ] Fahrer              2 von 2 erreichbar
Mitteilung  _Treffpunkt Parkplatz Sporthalle, bis 600 Zeichen_
Dazu geht   MANV Stadthalle, Musterstadt, Beginn 1310

[[ Bereitschaft Süd alarmieren ]]
```

- **Zwei Handlungen.** Der erste Druck macht aus der Taste „Jetzt alarmieren, Geräte klingeln“, daneben „Zurück“. Eine Sekunde lang nimmt sie nichts an. Nicht rot (LL6).
- **Zahl mit Vorbehalt.** Wer in zwei Gruppen ist, zählt in der Vorschau doppelt, der Server alarmiert das Gerät nur einmal (`HelferAlarmDialog.tsx:60-61`). Bei mehreren Gruppen steht deshalb „bis zu 8 Geräte“. Die Quittung nennt die echte Zahl: „9 Geräte alarmiert, 6 erreichbar“.
- **Kein Gerät erreichbar:** „Der Alarm klingelt nirgends. Auf anderem Weg nachfassen.“ Auslösen geht trotzdem (SF3).
- **Wer schon am Einsatz angemeldet ist, klingelt nicht** (ADR-0176). Das steht als Satz unter den Gruppen, sonst sucht jemand die fehlenden Geräte.
- **Antworten** kommen in die Gruppe, zu der sie gehören; unter dem Zeiger springt nichts (MP2). „Gegen 1405“ setzt eine Marke auf die Zeitlinie, ohne Namen (PD2).
- **Angemeldet ist nicht bestätigt.** Wer „Komme“ antwortet, wartet unbestätigt am Einsatz. Die Zeile trägt „Bestätigen“ und führt in `03-einsatz-und-planung.md`, Ansicht 9. „Einer Einheit zuordnen“ folgt danach wie bei jeder Kraft ohne Einheit.
- **Widerspruch** („Komme nicht“, aber noch angemeldet) ist gelb mit Satz; er bleibt, bis jemand abmeldet.
- **Beenden** braucht zwei Handlungen: „Alarm beenden, Geräte hören auf zu klingeln, weitere Antworten gehen nicht mehr ein“.
- **Beendete Alarme** bleiben lesbar unter „Mehr“, „Frühere Alarme“, mit allen Antworten.

**Haupttaste:** in der Fläche „‹Gruppe› alarmieren“. Auf der Tafel bleibt „Einheit bilden“.

**Handy und Handschuh:** Fläche als ganze Seite, Gruppen als Zeilen von 48 oder 72 px, Taste unten. Der laufende Alarm ist eine Zeile: „3 kommen, 4 ohne Antwort“.

**Zustände**

| Zustand | Anzeige |
| --- | --- |
| keine Gruppen | „Noch keine Gruppe. Gruppen legt die Verwaltung unter Helfergeräte an.“ |
| Gruppen nicht ladbar | „Gruppen nicht geladen“, „Erneut abrufen“ |
| Netz weg | Auslösen und Beenden gesperrt mit Grund, bevor jemand tippt (NW4). Antworten mit Stand. Ob sie im Lagebild ohne Netz liegen, ist nicht geprüft |
| kein Recht | keine Taste; wer Helfer lesen darf, sieht den laufenden Alarm (`EinsatzGeraete.tsx:484`) |
| Einsatz wird woanders geführt | „Alarmiert die führende Instanz“ (NW7) |
| Übung | „ÜBUNG“ steht in der Fläche neben der Haupttaste (UE1). Ob der Alarm am Handy das Wort trägt, siehe `13-geraete.md`, Abschnitt 14 |

**Entfällt:** Zeichen im Kopf, Kasten in den Einstellungen, Bestätigungsblase. Die alte Adresse der Einstellungen zeigt den Verweis „Helfer-Alarm steht jetzt unter Kräfte“ (TE7).

---

## Wo die Richtung nicht glatt trägt

1. **Eine Form je Ansicht reicht für Kräfte nicht.** Tafel, Handlungszeilen und Akte stehen zugleich. Sauberer wäre: eine Hauptform plus zwei erlaubte Anbauten, „Handlungszeile“ und „Akte daneben“.
2. **Rot ist für zwei Dinge vergeben.** Ein ausgefallener KTW ist ein Zustand, keine Handlung. Vorschlag: Ausfall gelb, rot nur mit Taste daneben (überfällige Rückmeldung).
3. **Zeitlinie, Verlauf und Zeitachse** zeigen dieselben Ereignisse. Gelöst durch gleiche Zeichen und, im Verlauf, eine gemeinsame Achse. Drei verschiedene Bilder wären ein Fehler.
4. **Eine Akte neben der Tafel ist zum Zusammenstellen eines Zuges zu schmal.** Darum „Breit“. Das ist eine Ausnahme von „Akte daneben“ und soll die einzige bleiben.
5. **Status dreifach:** Person, Fahrzeug und Einheit tragen je einen eigenen. Die Oberfläche kann Widersprüche zeigen, aber nicht auflösen. Dafür braucht es eine Regel.

## Fragen an den Inhaber

1. Soll der Status einer eingeteilten Person dem ihres Fahrzeugs folgen, solange niemand ihn von Hand setzt? Empfehlung: ja. Sonst bleiben alle auf „alarmiert“, und „vor Ort“ stimmt nur über die Zeitachse.
2. Sollen die Namen der Besatzung von Anfang an auf der Tafel stehen? Empfehlung: nein, einschaltbar je Person.

## Nicht geprüft

- Abschnitt 8 (Helfer alarmieren): Code der Oberfläche und ein Bild gelesen, keinen Alarm ausgelöst. „Nochmals alarmieren“ ist heute ein zweiter Alarm; ob der Server ihn neben einem laufenden annimmt, ist nicht geprüft.
- Verlauf und Vorlage liegen nur als Bild der Anwenderdokumentation vor; ihre Handy- und Handschuhansicht wurde nicht gesehen.
- Ob fünf Spalten mit DINish bei 1440 px lesbar sind, wurde nicht gemessen.
- Verhalten mit 50 und mehr Einheiten oder 200 Personen.
- Ob der Server Gliederung und Abschnitt zu einem früheren Zeitpunkt liefern kann (Zeitregler).
- Warum der Logistiktrupp nach 1 h 40 min nicht als überfällig gilt: längere Frist oder ruhend.
- Personal, Fahrzeug holen und Entlassen als Dialoge: nur Code und einzelne Bilder der Anwenderdokumentation gelesen.
- Der Satz „Von Meyer um 1412 geändert“ setzt voraus, dass die Antwort bei einem Konflikt Person und Zeit nennt.

## Gegenprüfung

- Geprüft: 15 Codestellen, 6 Bilder. 14 Codestellen stimmen.
- Schwer falsch: „Rückmeldung legt keinen ETB-Eintrag an“. Sie tut es. Der Haken mit Vorgabe aus hätte den Nachweis geschwächt und ist gestrichen.
- Falsch: „Kein Bild“ für die Einsatzkraft und die Beschreibung der Zahl „Ausfall“. Berichtigt.
- Netz weg: „kommt“ und sein Eintreffen sind dann nicht verfügbar; jede gesperrte Taste zeigt es vorher.
- Nachgetragen: Einheit stornieren, Qualifikationssoll, Einsatzfunktion, Helfer-App-Marke, Herkunft.
- Angeglichen an 06 und 15: Dienst zu lang bleibt gelb wie heute, „Kräfte“ öffnet das zuletzt benutzte Modul.
- Offen: Status am Fahrzeug fragt bei fremder Änderung nicht nach; das braucht Arbeit am Server.
