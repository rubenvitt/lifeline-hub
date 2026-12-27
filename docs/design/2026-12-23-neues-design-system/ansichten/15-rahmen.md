# 15 Der Rahmen: Kopf, Navigation, Zeitlinie, Suche, Alarm, Zugang, Zustände

## Kern

- Die linke Spalte fällt weg. Der Inhalt bekommt am Führungswagen 298 px Breite zurück und beginnt trotzdem nicht tiefer als heute.
- Jedes Modul ist in höchstens zwei Griffen da: Bereich, Modul. Am Handy heute drei; mit Handschuh am Handy bleiben es drei.
- Alarm hat einen Ort: das Wort „Alarme 2“ im Kopf und eine Zeile darunter, die auf die Sache führt. Kein Fenster mehr, das „Keine Eingänge“ sagt, während etwas brennt.
- „Ohne Netz seit 1432“ steht als Zustand neben der Uhr, nicht als roter Streifen.
- Licht, Griffgröße und Helligkeit stellt ein Knopf im Kopf um, auch mit Handschuh und schon vor dem Anmelden.
- Höchstens drei Zeilen Rahmen über dem Inhalt. Sieben mögliche Bänder neben dem Alarm werden zu einer Hinweiszeile.

Skizzen: `[[ … ]]` ist die eine Haupttaste, `[ … ]` eine normale Taste, `_Wert_` am Ort änderbar. Codes wie SF8 stehen in den Bedingungen. Zahlen und Namen in Skizzen sind Beispiele. Pfade gelten unter `frontend/src/`.

## Alle Ansichten des Pakets

| Heute | Form | Neu |
| --- | --- | --- |
| Kopf im Einsatz | Rahmen, keine Seitenform | umgebaut, Ansicht 1 |
| Kopf außerhalb des Einsatzes (Einsätze, Planungen, Verwaltung) | Rahmen | angeglichen, Ansicht 1 |
| Rail, Modulpanel, Drawer am Handy | Rahmen | entfallen, Ansicht 2 |
| Zeitlinie (nur im Prototyp) | Rahmen, große Fassung: Plan | neu, Ansicht 3 |
| Sprungpalette | Erfassung über der Seite | umgebaut, Ansicht 4 |
| Alarmzone, Eingangsband, Leiste am Handy, Blatt „Eingänge“, Alarmzentrale | Handlung | zusammengelegt, Ansicht 5 |
| Betriebszeile, Übungsband und fünf weitere Bänder | Rahmen | eine Hinweiszeile, Ansicht 6 |
| Benutzermenü | Rahmen | geteilt in „Umstände“ und „Ich“, Ansicht 7 |
| Profil, Benachrichtigungen | Einrichtung | eine Seite, Ansicht 8 |
| Hilfe, Hilfe zur Seite, Tastenkürzel, Rundgang, Willkommen | Dokument | umgebaut, Ansicht 9 |
| Neuigkeiten | Dokument | umgebaut, Ansicht 10 |
| Anmelden, Code, neues Passwort, App-Anmeldung, Sitzung endet, anderes Konto | Zugang | eine Form, Ansicht 11 |
| Laden, Leer, Gesperrt, Ausgefallen, Fehler, nicht gefunden | Zustand, keine Seitenform | eine Tabelle, Ansicht 12 |
| Eigene Seiten der Hüllen (Desktop, iOS, Android): Server wählen, Status, Serverliste, Updates | Zugang, Einrichtung | angeglichen, Ansicht 13 |

---

## 1. Kopf

**Form:** Rahmen. **Aufgabe:** In einem Blick wissen: welcher Einsatz, Übung oder nicht, brennt etwas, stimmt der Stand, wie spät. Das braucht jeder, immer (SF8).

**Was heute bricht**

- „ÜBUNG“ steht dreimal übereinander: Marke, Einsatzname, Band (`shots/fuekw-nacht/01b-ueberblick.png`).
- Eingänge, Ton und Benachrichtigung sind drei graue Zeichen ohne Wort. Zwei rote Zeilen stehen im Inhalt, der Kopf sagt nichts davon (gleiches Bild).
- Am Tablet mit Handschuh beginnt der Inhalt bei 312 von 800 px, dazu gehen links 298 von 1280 px weg (`shots/tablet-handschuh/01-dashboard.png`).
- Am Handy macht „Benachrichtigung blockiert“ den Kopf dauerhaft zweizeilig (`rundgang/handy/018`). Tippen hilft dort nicht, das sitzt im Browser.
- „Offline“ steht klein und rot neben der Uhr (`docs/anwender/bilder/ohne-netz/etb-ohne-netz.png`). Es sagt nicht, seit wann.

**Entwurf, Rechner**

```
▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨ Übungsstreifen, 8 px, nur bei Übung ▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨
Starkregen Musterstadt ▾  ÜBUNG   Führung  Kräfte  Betroffene  Lage  Kommunikation   [Suchen Strg K]  ■ Alarme 2   Eingänge 3   ⌁ 2127   ◐   ELW 1, S3 ▾
■ UHS Turnhalle: Material kritisch, seit 2104              und 1 weiterer                                            [Öffnen] [Gesehen]
Kräfte    Kräfte  Fahrzeuge  Material  Verpflegung  Bereitstellungsräume  Nachforderungen  Ablösung                 [Mehr]  [[Einheit melden]]
```

1. **Übungsstreifen**, nur Form. Das Wort steht genau einmal, neben dem Namen, und wird nie gekürzt. Beginnt der Einsatzname selbst mit „ÜBUNG“, lässt der Kopf dieses Wort im Namen weg. Die Quelle bleibt die Einsatzart (UE1).
2. **Kopfzeile**, 56 px Maus, 68 px Hand, 92 px Handschuh (Ziel plus 20, wie im Prototyp).
3. **Alarm- oder Hinweiszeile**, nur wenn es etwas gibt (Ansicht 5 und 6).
4. **Ortszeile** mit Titel, Modulen, „Mehr“ und Haupttaste (Ansicht 2).

| Stelle im Kopf | Zeigt | Ein Griff öffnet |
| --- | --- | --- |
| Einsatzname ▾ | Name, „ÜBUNG“; „Kopie“, wenn eine andere Stelle führt | Einsatz wechseln, Alle Einsätze, Einstellungen, Zugang zum Einsatz, Einsatznummer, Einsatzdauer, „Führung bei …“ |
| Bereiche | fünf Wörter, der aktuelle mit Kante | zuletzt benutztes Modul (Ansicht 2) |
| Suchen | Wort und Taste | Suche (Ansicht 4) |
| Alarme | Wort und Zahl. Gefüllt, solange einer ungesehen ist; Rand, wenn alle gesehen, aber offen. Ohne Alarm steht nur das Zeichen | Blatt „Alarme und Eingänge“ |
| Eingänge | Zahl ungelesen | dasselbe Blatt, zweiter Teil |
| Verbindung und Uhr | Zeichen „verbunden“ und Serveruhr. Bei Störung kommt ein Wort dazu | Blatt „Verbindung“ (Ansicht 6) |
| ◐ Umstände | Zeichen des Lichts | Licht, Griff, Helligkeit (Ansicht 7) |
| Eigene Stelle ▾ | „ELW 1, S3“, ohne Stelle der Anzeigename | Ich-Menü mit Übergabe (Ansicht 7) |

Die Uhr zeigt Serverzeit. Geht das Gerät mehr als eine Minute falsch, steht wie heute „Gerät +5 min“ daneben.

**Entwurf, Handy**

```
▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨▨
Starkregen M… ▾ ÜBUNG ■ 2 ⌁ 2127
■ UHS Turnhalle: Material kritisch  ›
Kräfte ▾                      [Mehr]
Inhalt
Als Nächstes 2219 Ablösung  [Eintragen]
Führung Kräfte Betroffene Lage Kommunik.
```

**Wird es eng,** gibt der Kopf in fester Folge nach: Abstände der Bereiche, „Suchen“ wird Zeichen, „Eingänge“ wird Zeichen mit Zahl. Name, „ÜBUNG“, Alarm, Verbindung und Uhr geben nie nach. Gerechnet am Rechner mit Maus: 1.401 px im Normalfall, 1.532 px mit „Ohne Netz seit 1432“, nach allen drei Schritten rund 1.330 px. Das hält bei 1440 und 1366. Darunter und am Tablet passen die Bereiche nicht in den Kopf (Ansicht 2).

Umstände, Suche, Eingänge und eigene Stelle liegen am Handy im Blatt des Bereichs (Ansicht 2). Der Kopf bleibt eine Zeile. Gekürzt wird nur der Name, nie „ÜBUNG“, Alarm oder Uhr. Bei Störung steht das Wort „Ohne Netz“ am Handy in der Ortszeile, im Kopf nur das durchgestrichene Zeichen; für beides ist dort kein Platz. Der volle Name steht im Blatt.

**Außerhalb des Einsatzes** hat der Kopf dieselben Plätze: Bildmarke, dann Einsätze, Karte, Planungen, Verwaltung statt der fünf Bereiche. Wer keinen Zugang zur Verwaltung hat, sieht sie wie heute mit Schloss und Grund (`components/AppLayout.tsx`, `GlobalLink`). Planungen fehlt ohne Recht, wie heute. Statt des Einsatznamens steht „Zurück zu Starkregen Musterstadt“. Zeitlinie und Schnellerfassung gibt es dort nicht. Am Handy liegen die vier Ziele unten statt als Text im Kopf (`rundgang/handy/001`).

**Haupttaste:** Der Kopf hat keine. Sie steht in der Ortszeile der Ansicht. **Direkt bearbeitet:** nichts, auch nicht der Name.

**Zustände**

- *Lädt:* Name, „ÜBUNG“, Bereiche und Uhr stehen sofort aus dem letzten Stand. Zahlen erst, wenn sie stimmen, bis dahin „—“.
- *Netz weg:* „Ohne Netz seit 1432“ neben der Uhr, Zeichen durchgestrichen, gelb. Die Uhr läuft auf dem Gerät weiter.
- *Kein Recht:* ein Bereich ohne freies Modul bleibt mit Schloss stehen, der Grund steht im Modulblatt.
- *Viele:* ab 100 steht „99+“, im Blatt die volle Zahl. Lange Namen kürzen in der Mitte, damit Ort und Nummer am Ende lesbar bleiben.

**Entfällt oder wandert:** Statuspunkt und Einsatznummer (Einsatzmenü), Übungsband (Streifen), Glocke und Tonknopf (Blatt „Alarme und Eingänge“), „?“ (Ich-Menü, Suche, Taste F1), Knopf „Helfer alarmieren“ (Bereich Kräfte und Suche, wie Paket 03 es vorsieht), „Einsatzdauer“ aus dem Modulpanel (Einsatzmenü, Überblick), Wortmarke. Der **Arbeitsmodus** für ETB und Lagekarte entfällt: Er blendete eine Spalte aus, die es nicht mehr gibt. Alte Adressen führen auf die Seite selbst (TE7). Die Zahl im Tab-Titel und am App-Zeichen bleibt.

---

## 2. Navigation: 31 Module ohne Seitenspalte

**Form:** Rahmen. **Aufgabe:** Zu einem Modul kommen, ohne zu lesen, wo man ist. Mehrmals pro Minute, oft einhändig.

**Was heute bricht**

- Bereich, Modulpanel und Ortspfad nennen denselben Ort dreimal (`shots/fuekw-nacht/01b-ueberblick.png`).
- Am Handy: Drawer öffnen, Kategorie aufklappen, Modul tippen. „Kommunikation“ liegt unter dem Rand (`shots/handy-nacht/30-drawer-navigation.png`).
- Die Reiterzeile des Prototyps rollt am Handy quer (`app.css:178`). Das ist nach HH8 nicht erlaubt.

**Bestand nach den Zusammenlegungen der Pakete 01 bis 12.** Zählung heute: 32 Module im Menü und dazu Einstellungen (`einsatz/modulRegistry.ts`). „Lagemeldungen“ wird nach Paket 12 eine Sicht der Meldungen; der Punkt unter „Lage“ führt dorthin, bis die Frage 2 dort beantwortet ist.

| Bereich | Module in fester Reihenfolge |
| --- | --- |
| Führung (8) | Überblick, ETB, Termine, Aufträge, Lagebesprechung, Führungsorganisation, Dokumente, Einsatzdaten |
| Kräfte (7) | Kräfte, Fahrzeuge, Material, Verpflegung, Bereitstellungsräume, Nachforderungen, Ablösung |
| Betroffene (6) | Betroffene, Hilfsstellen, Evakuierung, Betreuung, Tiere, Schäden |
| Lage (6) | Lagebild, Lagekarte, Lageberichte, Gefahren, Wetter und Pegel, Lagemeldungen |
| Kommunikation (4) | Meldungen, Chat, Informationstelefon, Fernmeldewesen |

Zusammen 31. Die Sprungmarken von heute (Funkplan, Fernmeldeskizze, Entscheidungen, Patienten, Vermisste, FMS-Tableau, Ohne Schicht; `einsatz/sprungmarken.ts:77-161`) sind keine Navigationspunkte mehr. Sie sind Fragen oder Umschalter auf ihrer Seite und bleiben über die Suche erreichbar.

**Regel für den Platz: alle oder keiner.** Entweder passen alle Module des breitesten Bereichs in die Ortszeile, dann stehen in jedem Bereich alle da. Oder es steht nur der Titel mit ▾, und er öffnet das Modulblatt. Kein „Mehr“, hinter dem je nach Fenster andere Module verschwinden, kein Querrollen. Gerechnet mit den Schriftbreiten von DINish, 600er Schnitt, und den Abständen des Prototyps (nicht am Bild geprüft):

| Breite der Module | Maus 16 px | Hand 18 px | Handschuh 20 px |
| --- | --- | --- | --- |
| Führung | 763 | 874 | 985 |
| Kräfte | 685 | 784 | 883 |
| Betroffene | 485 | 557 | 629 |
| Lage | 590 | 675 | 760 |
| Kommunikation | 410 | 468 | 526 |

Dazu kommen 257 px für den längsten Titel (28 px) und rund 220 px für die Tasten. Das ergibt:

| Gerät | Bereiche | Module |
| --- | --- | --- |
| Rechner 1440 und 1366, Maus | im Kopf | alle in der Ortszeile |
| Rechner 1024, Maus | unten, in einer Reihe mit „Als Nächstes“ und „Eintragen“ | Titel ▾ |
| Tablet 1280, Hand oder Handschuh | ebenso unten. Im Kopf bräuchte die Zeile 1.618 oder 1.759 px, unten 960 oder 1.084 px | Titel ▾ oder zweiter Tipp auf den Bereich |
| Tablet hochkant, Handy, Hand | unten | Titel ▾ oder zweiter Tipp auf den Bereich |
| Handy, Handschuh | eine Taste „Bereiche“ unten | Blatt |

**Ortszeile am Rechner.** Der Titel steht links, die Module beginnen in jedem Bereich an derselben Stelle. Das aktuelle Modul bleibt an seinem Platz und trägt die Kante. So lernt die Hand den Ort. Auf einer Akte wird der Titel zu „‹ Betroffene  R-014“; die Module bleiben stehen.

**Modulblatt** (zweiter Klick auf den Bereich, ▾ am Titel, Pfeil runter):

```
Rechner, alle fünf Bereiche nebeneinander          Handy, von unten, Daumennähe
Führung        Kräfte           Betroffene …       Kräfte                         Suchen
Überblick      Kräfte           Betroffene         Kräfte                 142 vor Ort
ETB            Fahrzeuge        Hilfsstellen       Fahrzeuge
Termine      1 Material         Evakuierung        Material                 2 kritisch
Aufträge     2 Verpflegung      Betreuung          Verpflegung
…              …                Tiere  gesperrt   …
                                                   ◐ Umstände    Eingänge 3   ELW 1, S3
```

- Ein Griff auf den Bereich führt in das zuletzt benutzte Modul, wie heute. Ein zweiter Griff öffnet das Blatt. Also zwei Griffe zu jedem Modul.
- Eine Zahl steht nur, wenn jemand etwas tun muss. Bestandszahlen wie „ETB 167“ entfallen im Menü; sie stehen auf der Seite. Die Zahl kommt aus derselben Quelle wie die Seite (MP6).
- Gesperrte Module stehen mit Schloss und Grund da. Vom Einsatz ausgeblendete fehlen, wie heute.
- Kurzbeschreibung je Modul („Bezeichnung, Stichwort, Zeiten, Leitung“) nur im Modulblatt am Rechner beim gewählten Eintrag, nicht mehr an allen.

**Handy mit Handschuh.** Fünf Bereiche zu 72 px mit je 16 px Abstand brauchen 424 px, der Schirm hat 390. Deshalb stehen dort drei Tasten: `[Überblick] [Eintragen] [Bereiche]`. „Bereiche“ öffnet eine ganze Seite mit fünf Zeilen, darunter die Module des gewählten. Das sind drei Griffe. Die Haupttaste der Seite steht als eigene Reihe darüber. „Als Nächstes“ steht dann nur im Überblick und unter „Termine“; Überfälliges meldet sich über die Alarmzeile. Der Preis ist bewusst: Mit Handschuh wird gemeldet und quittiert, nicht gewandert.

**Haupttaste:** gehört der Seite. Am Handy sitzt sie direkt über der Navigation und ersetzt dort die Zeile „Als Nächstes“ (Ansicht 3).

**Zustände.** *Freigaben nicht geladen:* Die Module stehen da, Unbekanntes trägt „—“, die Hinweiszeile sagt es mit „Erneut abrufen“. *Netz weg:* Module, die ohne Netz nichts zeigen können, tragen „nicht geladen“, bevor man tippt. *Leer:* gibt es nicht.

**Tastatur:** Sprunglink zum Inhalt bleibt das Erste. Bereiche und Module sind je ein Halt für Tab, Pfeiltasten gehen darin weiter. Esc schließt das Blatt, der Fokus kehrt zurück.

**Entfällt:** Rail, Modulpanel samt Ein- und Ausklappen, Ortspfad, Drawer. „Hilfe zu dieser Seite“ und Benutzermenü aus dem Drawer stehen unter „Ich“.

---

## 3. Zeitlinie und Schnellerfassung

**Form:** Rahmen; die große Fassung ist „Termine“ (Paket 01, Form Plan). **Aufgabe:** Sehen, was gerade war und was als Nächstes kommt, und von jeder Seite aus eintragen. Alle Führenden, dauernd.

**Was heute bricht:** Fristen stehen je Modul für sich. Im Prototyp nimmt die Linie 83 px und die Schreibzeile rund 56 px (`app.css:111`, `:122`), am Handy mit Navigation rund 220 von 844 px (Paket 07). Auf jeder Seite in voller Höhe trägt das nicht.

**Drei Größen, je Seitenform fest:**

| Größe | Höhe, Maus | Wo |
| --- | --- | --- |
| Voll | 83 px, mit Beschriftung | Überblick, Termine |
| Flach | 48 px, eine Reihe Marken, Wörter nur an „jetzt“, am nächsten Termin und an Überfälligem | ETB (als Regler, Paket 02) und alle übrigen Einsatzseiten |
| Keine | | Einsatzliste, Planung, Anlegen, Einsatz abschließen, Druck, Verwaltung, Einstellungen, Zugang, Hilfe, Zählflächen wie „Ausgabe“ (Paket 06) |

```
Rechner, flach
2000 ─●──●●─────●─── 2100 ─────●─■3─●── ┃2127┃ ─ ─ ○2219 Ablösung ─ ─ ○2300 Lagebesprechung ─ ─ 0000
[jetzt] [Meldung ▾] [Von          ] [Was ist geschehen?                                        ] [Eintragen]

Handy                                              Handy, Seite mit eigener Haupttaste
Als Nächstes 2219 Ablösung        [Eintragen]      [[ Person erfassen ]]          [Eintragen]
```

- **War:** Einträge im ETB und gesehene Alarme. **Kommt:** Fristen, Termine, Ablösung. Liegen Marken näher als 8 px, werden sie eine Marke mit Zahl; ein Griff zeigt die Liste dahinter.
- **Farbe** nur für die Lage: rot überfällig, gelb bald. Sonst blaugrau. Zukunft ist gestrichelt, nicht nur blasser.
- **Neuer Eingang:** erscheint zehn Sekunden mit Wort an der Marke „jetzt“ („Meldung, Abschnitt Nord“). Am Handy ersetzt er so lange „Als Nächstes“. Das löst das Eingangsband unten rechts ab, das über dem Inhalt lag. Fehlt die Linie, zählt nur der Kopf.
- **Keine Personennamen** auf der Linie, nie. Betroffene nur mit Nummer und nur, wenn die Marke ohne Nummer nichts sagt (PD2).
- **Alles steht auch in Worten:** Die Linie ist für Tastatur und Vorlesen eine Liste, „Zuletzt 2117 Lage. Jetzt 2127. Als Nächstes 2219 Ablösung.“ Ein Halt für Tab, Pfeile gehen von Marke zu Marke, Eingabetaste öffnet.
- **Der Fokus liegt nie unter Linie oder Schreibzeile.** Rollt die Seite, bleibt so viel Rand (BT2).
- **Zuklappen** gilt je Person und Gerät. Übrig bleibt eine Zeile „2219 Ablösung“ und „Eintragen“. Überfälliges klappt sie nicht von selbst auf; dafür ist der Alarm da.

**Haupttaste und Schreibzeile:** Die helle Taste gehört der Seite. Steht Text in der Schreibzeile, wird „Eintragen“ hell und die Taste der Seite ruhig. Es ist also immer genau eine. Enter trägt nur ein, wenn der Fokus in der Schreibzeile steht (BE5).

**Quittung:** Nach dem Eintragen steht zehn Sekunden „Nr. 168 eingetragen, 2127 [Zurücknehmen]“ an der Stelle der Schreibzeile, nicht über dem Inhalt. Wer weiterschreibt, schiebt sie weg. Zurücknehmen ist ein zweiter Eintrag.

**Zustände.** *Leer:* „Noch nichts eingetragen“, die Schreibzeile hat den Fokus nicht von selbst. *Lädt:* Strich, „jetzt“ und Uhr stehen sofort. *Netz weg:* die Linie endet links von „jetzt“ in „Stand 1432“; eigene Einträge stehen umrandet als „vorgemerkt“. *Kein Schreibrecht:* die Schreibzeile fehlt, die Linie bleibt. *Einsatz abgeschlossen:* die Linie endet am Abschluss, statt „jetzt“.

**Spätere Stufe, Rückschau:** Die Linie als Regler für den Stand von 2000. Dann muss die ganze Seite einen Rahmen tragen und oben „Stand 2000, nicht jetzt [Zurück zu jetzt]“ stehen, und alles Ändern ist gesperrt. Setzt Daten voraus, die der Server heute nicht je Zeitpunkt liefert (nicht geprüft). Nicht Teil des ersten Umbaus; das ETB als Regler geht ohne.

---

## 4. Suche

**Form:** Erfassung über der Seite. **Aufgabe:** Finden oder hinkommen, ohne zu wissen, wo es steht. Am Schreibtisch der erste Weg, am Handy der Notweg.

**Was heute bricht:** Leer geöffnet stehen zwölf Schnellaktionen vor allem anderen, Module erst beim Rollen. Im Fuß erklären sechs Tastenmarken die Bedienung (`shots/fuekw-nacht/25-palette.png`).

```
[ turnhalle                                                                    ]
Finden
 ⛨ UHS Turnhalle            Hilfsstelle, 8 in Behandlung                   ↵
 ▤ Betreuungsstelle Turnhalle   71 von 150 Plätzen
 ▥ 2112  UHS Turnhalle: acht Patienten …      ETB Nr. 166
Tun
   Meldung von UHS Turnhalle eintragen
Gehen
   Lagekarte auf „Turnhalle“
 Weitere 4 im ETB
```

- **Finden steht zuerst**, dann Tun, dann Gehen. Drei Gruppen statt der zwölf von heute (`command-palette/typen.ts`); beim Tippen stehen Treffer heute ungruppiert nach Bewertung. Innerhalb der Gruppe wie heute nach Nutzung.
- **Leer geöffnet:** zuletzt benutzt, dann drei Handlungen, die zur offenen Seite passen, dann die Module dieses Bereichs. Alle übrigen Handlungen hinter „Alle Handlungen“.
- **Tippen ohne Raten:** kein unscharfes Treffen, wie heute. Dafür Synonyme, Funkrufname, Nummer, Koordinate. Die Zeichen `>`, `#`, `@` bleiben für Geübte, stehen aber nur noch in der Hilfe.
- **Eine Person** erscheint mit Nummer und Name aus der Liste, ohne Abruf der Akte. Gesuchte Namen stehen nie in der Adresse und nie unter „zuletzt“ (PD2).
- **Ortssuche** geht erst auf Eingabe hinaus, mit „Adresse auf der Karte suchen“ (TE10).
- **Schreiben gehört nicht hierher.** Die Suche schreibt nie selbst ins ETB. „Meldung … eintragen“ füllt nur die Schreibzeile und setzt den Fokus dorthin.
- **Jede Taste zeigt ihr Kürzel hier rechts.** So lernt man es beim Benutzen.

Alle heutigen Befehle bleiben: 17 Schnellaktionen und „Erinnerung anlegen“, Speichern, Verwerfen, Filter zurücksetzen, Neue Zeile, Spalten, Status setzen, Einsatzbericht und Einsatzakte drucken, Einsatz wechseln, Koordinatensprung, Anzeige-Einstellungen, Profil, Hilfe, Tastenkürzel, Rundgang, Stammdaten, Verwaltung, Karte, Planungen, Benutzer, Abmelden (`command-palette/befehle.ts:141-344`). Es entfallen nur die Einträge „im Arbeitsmodus“.

**Haupttaste:** der oberste Treffer, Eingabetaste. Strg und Eingabe öffnet wie heute einen neuen Tab, Pfeil rechts zeigt die Vorschau.

**Handy:** eigene Fläche, Feld unten über der Tastatur, Treffer darüber, der beste am nächsten zum Daumen. **Handschuh:** höchstens fünf Treffer zu 72 px, „Weitere“ als Taste.

**Zustände.** *Kein Treffer:* „Nichts zu ‚turnhale‘“ und „im ETB suchen“ als Handlung. *Lädt:* örtliche Treffer sofort, darunter „ETB wird durchsucht“; Nachgeladenes hängt sich unten an und verschiebt nichts. *Netz weg:* „Gesucht im Stand von 1432“. *Kein Recht:* Treffer aus gesperrten Modulen erscheinen nicht, das Modul selbst mit Schloss.

**Spätere Stufe:** ein Satz wie „RTW 83-1 Status 4“ wird als Handlung mit Rückblick angeboten. Nicht Erkanntes bleibt Suche und wird nie Eintrag.

---

## 5. Alarme und Eingänge

**Form:** Handlung. **Aufgabe:** Merken, dass etwas brennt, hinkommen, sagen „gesehen“. Jeder Führende, jederzeit, auch wenn er gerade schreibt.

**Was heute bricht**

- Das Blatt „Eingänge“ sagt „Keine Eingänge.“, während dahinter „kritisch“ rot steht (`shots/fuekw-nacht/27-alarm.png`).
- Fünf Orte für eine Sache: Alarmzone, Eingangsband, Leiste am Handy, Eingänge-Knopf, Alarmzentrale für Ton und Browser.
- „Alle gelesen“ nimmt Alarme aus, sagt es aber nicht (`alarm/useBenachrichtigungVerlauf.ts:35`).
- „✕“ blendet nur aus. Das sieht aus wie erledigt.

**Alarmzeile.** Eine Zeile unter dem Kopf. Sie schiebt den Inhalt einmal und verdeckt nichts (SF7).

```
■ UHS Turnhalle: Material kritisch, seit 2104        und 1 weiterer        [Öffnen] [Gesehen]
```

- Die Zeile zeigt den dringendsten ungesehenen Alarm, dahinter die Zahl der übrigen. Passt nicht alles, steht das da.
- **Gefüllt** heißt ungesehen, **Rand** heißt gesehen und noch offen. Sind alle gesehen, verschwindet die Zeile, das Wort im Kopf bleibt mit Rand, bis die Sache erledigt ist.
- „Gesehen“ heißt gesehen, nicht erledigt. Die Quittung gilt nur für einen selbst. Deshalb steht im Blatt „von mir gesehen 2106“.
- „Öffnen“ führt auf die Sache und gilt als gesehen, wie heute. Es gibt kein „✕“ mehr.
- **Im Überblick** steht derselbe Alarm schon als erste Handlung. Die Zeile erscheint dort nur, wenn dieser Eintrag nicht im Bild ist.
- Neu auftreten: einmal Ton, einmal eine kurze Bewegung von oben (höchstens 150 ms), danach Ruhe. Text blinkt nie. Kommt ein zweiter Alarm, ändert sich nur die Zahl; die Tasten bleiben am Ort, damit niemand den falschen quittiert. Rückt nach „Gesehen“ der nächste nach, reagiert die Taste eine halbe Sekunde nicht.

**Blatt „Alarme und Eingänge“** (rechts am Rechner, neben dem Inhalt; von unten am Handy)

```
Alarme und Eingänge                                     Ton an   [Ton prüfen] [Stumm]
■ UHS Turnhalle: Material kritisch          seit 2104    [Öffnen] [Gesehen]
□ Auftrag 5 überfällig                      von mir gesehen 2106   [Öffnen]
Neu
 2118 Meldung  Abschnitt Nord  „Pegel am Mühlbach …“
 2115 Auftrag 9 erledigt
Früher …
[Eingänge gelesen]  Alarme bleiben               Einstellen, was sich meldet ›
```

Eine Reihe, dringendes oben. Erinnerungen stehen nicht mehr hier, sondern unter „Termine“ (Paket 01); fällige erscheinen als Eingang.

**Ton und Browser.** Der Tonzustand steht im Blatt als Wort: an, stumm, vom Browser gesperrt. Ist er gesperrt und ein Griff hilft, sagt es die Hinweiszeile mit „Ton einschalten“. Stumm geschaltet zeigt das Zeichen im Kopf durchgestrichen, dauerhaft. „Benachrichtigung blockiert“ steht im Blatt und im Profil, nicht mehr dauerhaft im Kopf. Ein Alarm ist nie nur Ton und nie nur Bild (SF6).

**Handschuh:** Am Handy ist die Alarmzeile zweizeilig, oben der Satz, darunter `[Öffnen]` und `[Gesehen]` je halbe Breite. Am Tablet bleibt sie eine Zeile zu 88 px, sonst begänne der Inhalt so tief wie heute. **Handy ohne Handschuh:** Die ganze Zeile öffnet, „Gesehen“ steht im Blatt.

**Haupttaste:** „Öffnen“ des obersten Alarms im Blatt. In der Zeile ist keine Taste hell, sonst stünde sie neben der Haupttaste der Seite.

**Zustände.** *Leer:* „Kein Alarm. Keine neuen Eingänge.“ *Lädt:* „Stand 1432, wird geladen“, nie „keine“. *Nicht abrufbar:* „Eingänge nicht abrufbar“, gelb, mit „Erneut“. *Netz weg:* „Gesehen“ und „Eingänge gelesen“ gehen und werden vorgemerkt, wie heute. Oben steht: „Neue Alarme kommen erst mit Netz.“ *Viele:* mehr als fünf gleiche Alarme werden eine Zeile mit Zahl, quittiert wird trotzdem einzeln.

**Zeitlinie:** Alarm als rote Marke an seiner Uhrzeit. **Entfällt:** Eingangsband (Linie, Ansicht 3), Leiste am Handy (Wort im Kopf und Zeile), Alarmzentrale als eigenes Menü, „✕“.

---

## 6. Hinweiszeile und Verbindung

**Form:** Rahmen. **Aufgabe:** Erfahren, dass am System etwas anders ist, ohne dass die Arbeit nach unten rutscht.

**Was heute bricht:** Unter dem Kopf können sich stapeln: Betriebszeile, Übungsband, Alarmzone, Übernahme der Führung, iOS-Hinweis, wartende Helfer, nicht geladene Freigaben, Band der Kopie (`einsatz/EinsatzLayout.tsx`, `live/LiveStatusBanner.tsx`). Die Betriebszeile mischt in einer Zeile Verbindung, neue Version und bis zu fünf Zähler, und ist bei jeder Störung rot.

**Eine Zeile, eine Sache.** Gezeigt wird nur der oberste Punkt der Rangfolge, dahinter „und 2 weitere“. Steht ein Alarm da, tritt sie ganz zurück und zählt im Blatt mit. Zwei Dinge bleiben dann trotzdem im Kopf: „1 abgelehnt“ an der Uhr und in der letzten Viertelstunde „Anmeldung endet“ an der eigenen Stelle.

| Rang | Was | Taste | Heute |
| --- | --- | --- | --- |
| 1 | Übernahme der Führung wartet auf Entscheidung | Entscheiden | Band; steht auch als Handlung im Überblick |
| 2 | 1 Eintrag abgelehnt: Grund | Ansehen | Zähler in der Betriebszeile |
| 3 | Anmeldung endet 2230 | Jetzt erneuern | Kopfhinweis und Fenster |
| 4 | Ton vom Browser gesperrt | Ton einschalten | Wort im Kopf |
| 5 | Modulfreigaben nicht geladen | Erneut abrufen | Band |
| 6 | 2 Helfer warten auf Bestätigung | Ansehen | Band; steht auch als Handlung im Überblick |
| 7 | Alarme dieses iPhones kommen über den Hub | Zum Hub | Band |
| 8 | Neue Version | Neu laden | Betriebszeile |

„Neue Version“ nennt die Folge: „Neu laden, Eingaben bleiben“. Das darf nur dastehen, wenn es für alle Eingaben stimmt; sonst nennt es die offenen. Neu geladen wird wie heute nur auf Griff.

**Verbindung** ist ein Zustand, kein Hinweis. Sie steht an der Uhr und öffnet ein Blatt:

```
Ohne Netz seit 1432                          Gelesen wird der Stand von 1432.
Eintragen geht weiter: ETB, Meldung, Person, Schaden, Anruf, Eintreffen, Ausgabe.
Vorgemerkt, wird mit Netz gesendet (3)
 1440 Meldung  „Funkmeldung: Pegel am Mühlbach steigt weiter.“              [Verwerfen]
Abgelehnt (1)
 1425 Material: Decken, 3 Stück. Mehr als übrig.               [Neu erfassen] [Verwerfen]
```

| Zustand | Wort an der Uhr | Farbe |
| --- | --- | --- |
| verbunden | nur Zeichen | keine |
| verbindet wieder | „verbindet“, erst nach 3 Sekunden | keine |
| Netz oder Server weg | „Ohne Netz seit 1432“; bei erreichbarem Netz „Server antwortet nicht seit 1432“ | gelb |
| Einträge warten | „3 warten“ | keine |
| Eintrag abgelehnt | „1 abgelehnt“ | rot, hier muss jemand handeln |
| Kopie eines anderen Standorts | „Kopie, Stand 1432“ | keine, gelb erst bei Stillstand |

Das Blatt nimmt auf, was heute im Bereich „Wiederherstellung“ steht: nicht Gesendetes, Abgelehntes, abgelehnte Anträge an die führende Stelle, Einträge aus früherer Kopplung, alte Daten ohne Zuordnung (`live/LiveStatusBanner.tsx`, `offline/OfflineRecoveryDrawer.tsx`). Verwerfen braucht eine zweite Handlung. Am Handy mit wenig Platz steht statt des Satzes „Ohne Netz“, die Uhrzeit im Blatt und an jeder Liste.

**Haupttaste:** keine in der Zeile. Im Blatt bei Abgelehntem „Neu erfassen“ der obersten Zeile.

---

## 7. Umstände und „Ich“

**Form:** Rahmen. **Aufgabe:** Den Schirm an Licht und Hand anpassen, in Sekunden, mitten in der Arbeit. Davon getrennt und selten: eigenes Konto, Hilfe, Abmelden.

**Was heute bricht:** Ein Menü von rund 555 px mischt Person, Gerät, Karte und Hilfe (`shots/fuekw-nacht/26-benutzermenue.png`). Wer Handschuhe anzieht, muss mit Handschuh in ein Menü für die Maus.

```
◐ Umstände                                   ELW 1, S3 ▾
Licht    [Tag] [Dämmerung] [Nacht]           Einsatzleitung, @el-muster
Griff    [Maus] [Hand] [Handschuh]           [S3 übergeben]
Helligkeit  [−]  ▮▮▮▮▮▮▯▯  [+]               Stelle ändern
Gilt für dieses Gerät.                       Profil und Hinweise
                                             Hilfe zu dieser Seite
                                             Neuigkeiten   neu
                                             Server wechseln    nur App
                                             Abmelden
```

- Sechs Tasten statt vorgefertigter Pakete: Licht und Handschuh hängen nicht zusammen. Der Griff wirkt sofort, das Blatt bleibt offen. Die Tasten sind **immer** 72 px hoch, auch im Griff „Maus“, damit der Weg hinein mit Handschuh geht.
- Nichts stellt sich selbst um (HH5). „Wie das Gerät“ (heute „System“) bleibt als Wahl im Profil.
- Helligkeit wie heute 20 bis 100. Bei offenem Alarm mindestens 80.
- Der Wechsel des Lichts blendet nicht und macht keinen hellen Zwischenschritt (LL10). Auf der Anmeldeseite steht derselbe Knopf.
- „Stelle ändern“ übernimmt „Eigene Stelle ändern“ aus der ETB-Erfassung. „Übergeben“ ist Paket 02.

**Abmelden** fragt wie heute nach, der Fokus liegt auf „Abbrechen“. Neu nennt die Frage, was offen ist: „3 Einträge warten auf Netz. Sie bleiben auf diesem Gerät und gehen erst hinaus, wenn du dich wieder anmeldest.“ Die Warteschlange bleibt bei jedem Abmelden (BE7, `offline/AGENTS.md`, „Gerätedaten beim Abmelden“). Angefangene Entwürfe gehen verloren, das steht im selben Satz.

**Entfällt oder wandert:** Rolle und Version → Profil. Karte → Kopf außerhalb des Einsatzes und Suche. Schieber der Helligkeit → Stufentasten, weil Ziehen mit Handschuh nicht geht.

**Haupttaste:** keine, es sind Einstellungen mit sofortiger Wirkung.

---

## 8. Profil und Hinweise

**Form:** Einrichtung. **Aufgabe:** Eigenes Passwort, zweiter Faktor, Geräte; dazu, was sich meldet. Selten, am Schreibtisch. Ausnahme: ein verlorenes Gerät abmelden, dann eilig.

**Was heute bricht:** Das Profil nutzt 900 von 1440 px, rechts ist leer (`rundgang/fuekw/005`). Die Benachrichtigungen sind 2373 px hoch: sieben Zeilen „immer an“, dann rund 36 gleiche Schalter (`rundgang/fuekw/006`).

```
Profil                          Konto   Anmeldungen und Sicherheit   Was sich meldet   Dieses Gerät
Was sich meldet
Alarme melden sich immer: Sofortmeldung, unbestätigte Sofortmeldung, überfälliger Auftrag,
fällige Ablösung, Vermisste, Unwetter, ungültige Übernahme der Führung.
Für meine Stelle            [alle an]        ▸ 6 von 6
Aufträge und Befehle        [alle an]        ▾ 3 von 4
     Neuer Auftrag  an     Neuer Befehl  an     Auftrag erledigt  aus     …
Kräfte und Ablösung         [alle an]        ▸
Lage, Gefahren, Wetter      [alle an]        ▸
Dieses Gerät   Hinweise auch bei geschlossener App  an      Mit Inhalt  aus      [Hinweis zur Probe]
```

- Eine Seite mit vier Abschnitten nebeneinander wählbar, am Handy untereinander. `/profil` und `/benachrichtigungen` bleiben gültig und springen an ihren Abschnitt.
- **Konto:** Name, Benutzername, Rollen, Organisation, Version.
- **Anmeldungen und Sicherheit:** Passwort ändern („beendet alle anderen Anmeldungen“), Passkeys, zweiter Faktor, Wiederherstellungscodes mit Kopieren. Die Liste der Geräte steht **oben**, je Zeile „Beenden“, ab zwei „Alle anderen beenden“. Bestätigung mit Passwort, Passkey oder Anmeldedienst wie heute, als Zeile an Ort und Stelle statt im Fenster.
- **Was sich meldet:** Gruppen mit einer Taste für alles und Klappe für einzelne Arten. Keine Art fällt weg. Die fünf Arten für die Administration bilden eine eigene Gruppe, die nur sie sieht. Dazu kommt „Stumm“ aus dem Eingänge-Blatt.
- **Dieses Gerät:** Umstände, „wie das Gerät“, Zeitdarstellung, Koordinaten, Hinweise des Browsers oder des Telefons mit ihrem Zustand als Wort.

**Haupttaste:** keine dauerhafte. Schalter wirken sofort; wird ein Passwort geändert, ist „Passwort ändern“ in dieser Zeile die helle Taste. **Zustände.** *Schalter nicht gespeichert:* Er springt zurück, der Grund steht in der Zeile. *Netz weg:* lesbar, Ändern gesperrt mit Grund; „Dieses Gerät“ geht weiter. *Vom Browser blockiert:* sagt, wo man es im Browser erlaubt. *Kein lokales Passwort:* der Abschnitt fehlt wie heute (`pages/ProfilPage.tsx:148-155`). **Zeitlinie:** keine.

---

## 9. Hilfe, Tastenkürzel, Rundgang, Willkommen

**Form:** Dokument. **Aufgabe:** Eine Frage beantworten, ohne die Arbeit zu verlassen. Neue Leute, vor der Übung; Erfahrene selten, dann unter Druck.

**Was heute bricht:** Die Hilfe-Leiste liegt mit 480 px über der Schreibzeile und den Einträgen (`shots/fuekw-nacht/28-drawer-hilfe.png`). Die Willkommenskarte ist am Handy 275 px hoch, steht vor den Einsätzen (`rundgang/handy/001`) und sagt „führen links die Module durch die Arbeit“ (`hilfe/WillkommenKarte.tsx`). Das stimmt nach dem Umbau nicht mehr. Die Seite `/hilfe` war im Rundgang leer abgebildet, sie ist hier nur aus dem Code beschrieben.

- **Hilfe zu dieser Seite** steht neben dem Inhalt wie eine Akte und verdrängt ihn, statt ihn zu verdecken. Ist kein Platz, liegt sie als ganze Fläche darüber, mit „Zurück zu Kräfte“.
- Sie beginnt mit den Abläufen als Liste: „Einheit anmelden“, „Einheit entlassen“. Ein Griff zeigt die Schritte. Überblick und Hintergrund darunter. Die Texte stehen schon so gegliedert (`docs/anwender/AGENTS.md`, Kapitelform).
- **Tastenkürzel** zeigt die Seite selbst: Strg halten blendet nach einer Sekunde die Kürzel an den Tasten ein. „?“ öffnet wie heute die Liste. F1 und „?“ bleiben. Die Einblendung ist neu und mit Bildschirmlesern nicht geprüft.
- **Volle Hilfe** bleibt ohne Anmeldung und ohne Netz lesbar, mit Suche, Lesergruppe, Vor und Zurück, Druck eines Kapitels oder der ganzen Einweisungsmappe, Rückmeldung per E-Mail, Angaben zum Kopieren und Lizenzhinweis. Neu ist nur die Startseite: Suchfeld zuerst, dann die fünf Bereiche als Listen, keine Karten. Die Mappe entsteht erst auf „Mappe drucken“, nicht bei jedem Öffnen (`hilfe/HilfePage.tsx` nennt 3,7 Sekunden bei gebremstem Rechner).
- **Willkommen** wird eine Zeile über der Einsatzliste: „Neu hier? [Rundgang] [Einweisung] [Nicht mehr zeigen]“. Der **Rundgang** bleibt und zeigt fünf Halte: Bereiche, Suche, Alarme, Zeitlinie, Umstände. Am Handy gibt es ihn heute nicht; das bleibt, dort steht nur „Einweisung“.

**Haupttaste:** keine; auf der Mappe „Drucken“. **Zustände.** *Kein Treffer:* „Nichts zu ‚xyz‘“ und „Rückmeldung schreiben“. *Bild ohne Netz:* Beschreibung des Bildes statt eines Lochs, wie heute. **Zeitlinie:** auf `/hilfe` keine; neben einer Einsatzseite bleibt sie stehen.

---

## 10. Neuigkeiten

**Form:** Dokument. **Aufgabe:** Nach einem Update wissen, was für mich anders ist. Eine Minute, einmal.

**Was heute bricht:** Die Seite ist 286.691 px hoch, am Handy 524.172 px. Zuoberst steht ein Betreiberthema zur Verschlüsselung (`rundgang/fuekw/002`, `rundgang/index.tsv`).

```
Neuigkeiten   Version 1.4                                 [Alle Versionen ▾]
Für die Arbeit im Einsatz
 Kräfte      Einheiten lassen sich in der Tafel umhängen.          Ansehen ›
 ETB         Suche versteht „seit 2000“.                           Ansehen ›
Für Betrieb und Verwaltung  ▸ 12
Seit 1.2 außerdem  ▸ 2 Versionen
```

Je Version eine kurze Liste, nach den fünf Bereichen geordnet, mit Sprung in die Ansicht. Technisches in einer Klappe, für die Administration offen. Ältere Versionen erst auf Griff. Der Filter nach Kanal (Alpha, Beta, Stabil) liegt unter „Alle Versionen“. Das setzt voraus, dass die Einträge Bereich und Leser tragen; heute kommt der Text aus dem Änderungsprotokoll (`neuigkeiten/changelogZerlegen.test.ts`). Fehlt die Angabe, steht der Eintrag unter „Betrieb“, nicht vorn.

Die Hinweiskarte auf der Einsatzliste wird eine Zeile, „Neue Version 1.4 [Was ist neu]“, höchstens bis man sie schließt. Im Einsatz erscheint sie nie. **Haupttaste:** keine. **Leer:** „Keine Neuigkeiten für den Einsatz in dieser Version.“ **App älter als der Server:** „Die Notizen kommen mit der Aktualisierung der App“, wie heute.

---

## 11. Zugang

**Form:** Zugang. **Aufgabe:** Hineinkommen, nachts, müde, vielleicht mit Handschuh; und nach Ablauf genau dort weitermachen.

**Was heute bricht:** Die Anmeldung ist eine 437 px breite Karte in der Mitte. Sie sagt nicht, an welchem Server man sich anmeldet und ob er antwortet (`shots/fuekw-nacht/16-login.png`). Läuft die Anmeldung über den Anmeldedienst ab, verlässt man die Seite, und Eingaben gehen verloren (`frontend/src/auth/AGENTS.md`).

**Ein Aufbau für alle Schritte:** eine Spalte, links am Rechner, am Handy volle Breite. Oben, wo man ist. Darunter die eine Frage. Die Haupttaste sagt, was geschieht. Keine Karte, kein Schatten.

```
Lifeline Hub                                                        ◐ Umstände
lage.musterverband.example      ⌁ Server antwortet

Anmelden
Benutzername   [                         ]
Passwort       [                         ] [Zeigen]
[[ Anmelden ]]
[ Mit Passkey anmelden ]   [ Mit Verbandskonto anmelden ]

Passwort vergessen? Die Administration setzt es zurück.          Hilfe
```

| Schritt | Frage und Haupttaste | Abweichung |
| --- | --- | --- |
| Anmelden | Name, Passwort: „Anmelden“ | Passkey und Anmeldedienst nur, wenn eingerichtet. In der App „Im Browser anmelden“. Fehler nennt nie, ob es den Namen gibt |
| Code | „Code aus der App“, sechs Ziffern: „Weiter“ | sendet mit der sechsten Ziffer selbst, wie heute. „Wiederherstellungscode benutzen“ darunter |
| Neues Passwort | „Neues Passwort festlegen“: „Speichern und weiter“ | Regeln stehen vorher da |
| Wartet auf Freischaltung | „Das Konto wartet auf Freischaltung.“ „Erneut prüfen“ | sagt, wer freischaltet |
| App-Anmeldung | „In der App anmelden als Muster, Ida?“: „In der App anmelden“ | Warnung über der Taste: nur bestätigen, wenn die Anmeldung gerade selbst begonnen wurde. „Mit anderem Konto“. Danach: „Fertig. Dieses Fenster kann zu.“ |
| App-Link unvollständig | „Der Link ist unvollständig.“ „In der App neu beginnen“ | keine Anmeldung möglich |
| Anmeldung endet bald | Hinweiszeile „Anmeldung endet 2230“: „Jetzt erneuern“ | ab 24 Stunden im Ich-Menü, ab einer Stunde als Zeile bis zur Erneuerung. **Kein Fenster mehr** mitten im Schreiben. Ohne Netz: „Erneuern braucht Netz“ |
| Anmeldung beendet | blickdichte Fläche, „Weiter als Muster, Ida“: „Weiterarbeiten“ | die Seite bleibt dahinter erhalten, 15 Minuten, mit Restzeit, wie heute. „Als jemand anderes anmelden“ verwirft und sagt das |
| Anderer Tab, anderes Konto | „In einem anderen Fenster ist jetzt Beispiel, Moritz angemeldet.“ „Als Beispiel, Moritz neu laden“ | nennt offene Eingaben, die verloren gehen |

- **Vor dem Anmeldedienst** sichert die App offene Eingaben auf dem Gerät und stellt sie derselben Person wieder hin. Das gibt es heute für die Entwurfsfelder (`frontend/src/entwurf/AGENTS.md`), für alle Formulare nicht geprüft. Bis dahin nennt die Fläche, was verloren geht. Angaben zu Betroffenen und Passwörter werden nie so abgelegt (Paket 16, Abschnitt 4).
- **Nach dem Anmelden:** dorthin, wo man war. Ohne letzten Ort auf die Einsatzliste. Nie von selbst in einen Einsatz, der nicht der letzte war.
- **Kein zuletzt benutzter Name** auf gemeinsamen Geräten.
- **Zustände.** *Server antwortet nicht:* steht oben, bevor jemand tippt; die Taste bleibt bedienbar. *Netz weg, Anmeldung gilt noch:* die App startet mit dem letzten Stand, bis 24 Stunden, ohne diese Seite. *Zu viele Versuche:* sagt, wann es wieder geht. *Schnellanmeldung* bleibt nur im Entwicklungsbau.
- **Zeitlinie:** keine. Koppeln und Helfer-Anmeldung haben eigene Pakete und nehmen denselben Aufbau.

---

## 12. Zustände: lädt, leer, gesperrt, kaputt, nicht da

**Form:** keine Seitenform. Ein Zustand sitzt an der Stelle der Sache, nicht in der Mitte der Seite. **Aufgabe:** In einer Sekunde unterscheiden: gibt es nichts, weiß man es nicht, darf ich nicht, oder ist etwas kaputt (SF10).

**Was heute bricht:** Jeder Zustand hat eine eigene Fläche mit eigener Gestaltung (`components/SeitenZustand.tsx`, `components/Fehlergrenze.tsx`, `einsatz/ModulGesperrt.tsx`, `einsatz/SeiteNichtGefunden.tsx`, `offline/NichtGeladen.tsx`). Eine falsche Adresse außerhalb eines Einsatzes führt ohne ein Wort zur Einsatzliste (`App.tsx:761`).

Alle Zustände sind eine Zeile: **Zeichen, Satz, höchstens eine Taste.** Rahmen, Navigation und Zeitlinie bleiben immer stehen.

| Zustand | Satz (Beispiel) | Taste | Aussehen |
| --- | --- | --- | --- |
| Lädt | nichts bis 120 ms, dann Umriss der echten Zeilen; ab 15 s „Lädt seit 15 s“ | ab 15 s „Abbrechen“ | Umrisse stehen still, kein Schimmern |
| Aktualisiert im Hintergrund | keiner | | Inhalt bleibt, nichts springt |
| Leer | „Noch keine Fahrzeuge.“ | der erste Schritt, das ist dann die Haupttaste | Text links, wo die erste Zeile stünde |
| Gefiltert leer | „Kein Fahrzeug mit Status 6.“ | „Alle zeigen“ | wie leer, die Frage bleibt sichtbar |
| Veraltet | „Stand 1432“ | „Neu laden“ | gelbes Zeichen am Titel, Inhalt bleibt |
| Ohne Netz nicht geladen | „Ohne Netz nicht da. Zuletzt geladen: nie.“ | keine | gestrichelter Rand, nie „0“ oder „keine“ |
| Teil ausgefallen | „Wetter nicht abrufbar seit 2110.“ | „Erneut abrufen“ | nur dieser Teil, gelb |
| Modul gesperrt | „Gesperrt, keine Freigabe. Freigeben kann: Muster, Ida (Einsatzleiter).“ | wer darf: „Freigabe öffnen“ | Schloss. Drei Gründe wie heute: kein Recht, ausgeblendet, noch nicht fertig |
| Taste gesperrt | Grund in Worten unter oder neben der Taste, vor dem Drücken | | ohne Unterkante, mit Schloss, erreichbar mit Tab |
| Person nicht einsehbar | „Angaben gesperrt.“ | wer darf: „Mit Grund öffnen“ | keine Andeutung des Inhalts |
| Sache gibt es nicht mehr | „Auftrag 12 gibt es nicht mehr.“ | „Zu den Aufträgen“ | Zeile oben in der Liste, die Liste bleibt |
| Seite nicht gefunden, im Einsatz | „Diese Adresse gibt es im Einsatz nicht.“ Adresse darunter | „Zum Überblick“ | im Rahmen |
| Seite nicht gefunden, außerhalb | „Diese Adresse gibt es nicht.“ Adresse darunter | „Zu den Einsätzen“ | **neu**, statt stiller Weiterleitung |
| Einsatz nicht zugänglich | „Kein Zugriff auf diesen Einsatz.“, „Nicht mehr einsehbar“ (Frist), „Nicht gefunden“ oder „Nicht geladen“ | „Zu den Einsätzen“, beim letzten „Erneut“ | ohne Namen des Einsatzes, außer man durfte ihn sehen |
| Ansicht abgestürzt | „Diese Ansicht ist ausgefallen. Der Fehler ist gemeldet. Alles andere läuft.“ | „Neu laden“, daneben „Zum Überblick“ | Rahmen, Alarm, Linie und Schreibzeile laufen weiter |
| Rahmen abgestürzt | dasselbe, dazu „Eingetragenes ist gesichert“, nur wenn es stimmt | „Neu laden“ | ohne Navigation, mit Uhr. Letzter Ausweg |

- Unbekannt ist „—“, null ist „0“. Nie das eine für das andere.
- „Der Fehler ist gemeldet“ steht nur, wenn das Melden geklappt hat. Ohne Netz: „Wird gemeldet, sobald Netz da ist“, falls es das gibt (nicht geprüft).
- Alte Adressen (`/benutzer`, `/stammdaten`, `stab/…` und alle Zusammenlegungen der Pakete) leiten auf den neuen Ort und sagen es einmal: „Personal steht jetzt unter Kräfte.“
- **Viele Einträge** sind auch ein Zustand: Die Liste zeigt „200 von 1.140“ und lädt beim Rollen nach. Suche und Zahl gelten immer für alle.
- **Bewegung:** Seitenwechsel höchstens 150 ms, nie an einem Abruf hängend, nie bei Alarm oder Schreibzeile, aus bei „weniger Bewegung“.

**Handschuh:** Satz zuerst, Taste in voller Breite darunter.

---

## 13. Eigene Seiten der App-Hüllen: Server wählen, Verbindung, Updates

Nachgetragen beim Abgleich (`abdeckung.md`). Gemeint sind die Hüllen von Lifeline Hub auf Desktop, iOS und Android. Die Helfer-Apps stehen in `13-geraete.md`, Abschnitt 14.

**Form:** Zugang, im Aufbau von Abschnitt 11. Serverliste und Einstellungen sind Einrichtung. **Aufgabe:** Beim ersten Start den Server finden. Später: merken, warum nichts kommt, und mit einem Griff weiter.

**Was heute bricht**

- Drei Gesichter: Desktop zeigt eine Karte mit Großbuchstaben-Zeile (`src-tauri/ui/index.html:18`), iOS und Android zeigen Systemlisten in Systemfarben.
- Am iPhone führt ein Knopf von 18 × 44 px mit Glas und 80 % Deckkraft zur Serverliste (`ios/App/Seiten/RootView.swift:114-133`). Das ist zu klein (HH1) und liegt über dem Inhalt. Android hat denselben Knopf (`android/app/…/Wurzel.kt:274`).
- „Server entfernen“ ist rot (`ios/App/Seiten/ServerlisteView.swift`, `android/app/…/seiten/ServerlisteSeite.kt`), obwohl nichts brennt (LL6).

```
Lifeline Hub                                    Version 1.4

Mit welchem Server verbinden?
Adresse   [ lage.musterverband.example        ]
[[ Verbinden ]]
[ QR-Code scannen ]          nur Handy und Tablet

Schon benutzt
  Musterverband     lage.musterverband.example     heute 1910
  Übungsserver      uebung.musterverband.example   am 12.12.
```

| Seite | Satz und Haupttaste | Besonderes |
| --- | --- | --- |
| Server wählen | „Mit welchem Server verbinden?“: „Verbinden“ | Die Prüfung läuft am Feld. Abgelehnt: Grund und Schritte darunter, dazu „Nicht gespeichert“ |
| Verbindet | „Verbinde mit Musterverband.“ | nach 5 s „Server wechseln“ als normale Taste |
| Nicht erreichbar | „Musterverband antwortet nicht. Prüft weiter, zuletzt 1914.“: „Erneut prüfen“ | gelb, nicht rot. Lädt von selbst, sobald er antwortet. „Server wechseln“ daneben |
| Zertifikat | „Dieses Gerät vertraut dem Server nicht.“: „Erneut prüfen“ | nummerierte Schritte für dieses System; nie „Trotzdem verbinden“ |
| App zu alt | „Der Server braucht eine neuere App.“ Beide Versionen: „App aktualisieren“ | Desktop sucht selbst, iOS nennt TestFlight, Android den eigenen Weg oder den Play Store |
| Server zu alt | „Der Server ist zu alt für diese App.“ Beide Versionen: „Erneut prüfen“ | sagt, dass die Administration ihn aktualisiert |
| Serverliste | je Server Name, Adresse, zuletzt verbunden; der aktive mit Kante und Wort | Antippen wechselt. Name an Ort und Stelle ändern. „Freigaben zurücksetzen“ sofort. „Entfernen“ mit zweiter Handlung: „Musterverband entfernen, nicht übertragene Einträge gehen verloren“. Der aktive lässt sich nicht entfernen |
| Link will wechseln | „Ein Link möchte zu uebung.musterverband.example.“: „Zu Übungsserver wechseln“, „Hier bleiben“ | die Adresse steht immer da |
| Fremde Seite offen | Zeile oben: „Fremde Seite: beispiel.example“, „Zurück zu Lifeline“ | schiebt, verdeckt nichts |
| Einstellungen der App | Haptik, Version, Build; Android dazu Kanal und Stand des Updates | „Jetzt installieren“, „Erlaubnis erteilen“, „Jetzt prüfen“ je nach Stand |
| App aktualisiert sich (Android) | „Lifeline wird aktualisiert und startet neu.“ | nur, wenn niemand arbeitet, wie heute |

- **Ein Weg zur Serverliste:** „Server wechseln“ im Ich-Menü (Abschnitt 7), nur in der App. Dafür braucht die Brücke einen neuen Befehl; heute gibt es ihn nicht (Suche nach „Serverliste“ in `frontend/src`). Der Knopf am Rand entfällt erst, wenn der Befehl da ist. Antwortet der Server nicht, steht der Weg auf der nativen Seite selbst. Am Desktop bleibt der Menüpunkt „Server wechseln…“.
- **Keine Logik:** Die Seiten zeigen Urteile des Kerns und bieten Wege an. Prüfregeln, Texte und Fälle bleiben, wo sie sind (TE1, ADR-0083).
- **Licht:** Tag und Dämmerung nach dem System, wie bei den Helfer-Apps. Ziele mindestens 48 pt, Haupttaste 60 pt. Radius 0, kein Glas an eigenen Tasten.
- **Name eines Servers** kommt vom Menschen, nie vom Server. Die Hülle weiß nichts über Einsätze, also steht hier auch kein „ÜBUNG“; dafür hilft der eigene Name.
- **Schutz beim App-Wechsel** bleibt: Die Vorschau im Umschalter zeigt nur eine Fläche (PD, `ios/AGENTS.md`, „Umschalter-Schutz“).
- **Zeitlinie:** keine.

---

## Vorrang, wenn es eng wird

1. Eingabe, die gerade geschrieben wird. 2. Alarm. 3. Inhalt. 4. Haupttaste. 5. Zeitlinie. 6. Hinweiszeile.

Bei offener Bildschirmtastatur weichen Navigation, Zeitlinie und Hinweiszeile; Kopf und Alarmzeile bleiben. Erwartete Höhen ohne Alarm, aus den Maßen des Prototyps gerechnet, nicht am Bild gemessen:

| Gerät | Inhalt beginnt heute | neu, Rahmen oben | neu, Rahmen unten | Inhalt neu |
| --- | --- | --- | --- | --- |
| Rechner 1440 × 900, Maus | 139, links 298 weg | 8 + 56 + 60 = 124 | flach 48 + 56 = 104, voll 139 | 672 oder 637 hoch, 1440 breit |
| Tablet 1280 × 800, Handschuh | 312, links 298 weg | 8 + 92 + 88 = 188, mit Alarm 276 | eine Zeile mit Bereichen und „Eintragen“ 88 | 524 hoch, mit Alarm 436, 1280 breit |
| Handy 390 × 844, Hand | nicht gemessen | 8 + 52 + 56 = 116 | 56 + 62 = 118 | 610, auch mit Haupttaste |
| Handy 390 × 844, Handschuh | rund 320 | 8 + 72 + 80 = 160 | drei Tasten 88 | 596, mit Haupttaste 508 |

## Wo Richtung und Seitenformen nicht tragen

1. **„Zeitlinie auf jeder Einsatzseite“ geht nur in Stufen.** Voll auf zwei Seiten, sonst flach, bei Zählflächen und Einrichtung gar nicht.
2. **Fünf Bereiche unten und Handschuh schließen sich am Handy aus:** 424 px nötig, 390 da. Dort drei Tasten.
3. **Bereiche im Kopf und Module als Reiter tragen nur ab etwa 1366 px mit Maus.** Darunter stehen die Bereiche unten und der Titel mit ▾. Die gerollte Reiterzeile des Prototyps verletzt HH8.
4. **Rahmen und Zustand sind keine Seitenformen.** Ohne eigene Regel erfindet sie jede Seite neu.
5. **„Eine Zeile für alles“ widerspricht dem Schutz des ETB.** Suchen und Eintragen bleiben zwei Felder.

Kleiner Widerspruch: Der Prototyp setzt die Beschriftung unten auf 13 px (`app.css:176`), die Stufen beginnen bei 14. Mit 14 px ist „Kommunikation“ in voller Breite 93 px, der Platz 78. Es braucht den schmalen Schnitt der Schrift; damit rund 70 px (hochgerechnet).

## Frage an den Inhaber

Soll „Gesehen“ an einem Alarm für die ganze Stelle gelten? Heute gilt es je Person (`crates/lifeline-fachmodule/src/benachrichtigung/repo.rs`). Vorschlag: Es bleibt so, aber das Blatt zeigt zusätzlich „gesehen von S2, 2106“, damit niemand doppelt nachfragt. Das wäre neu im Server.

## Nicht geprüft

- Keine Bilder gab es von: App-Anmeldung, beendeter und endender Sitzung, anderem Konto, Fehlergrenze, nicht gefundener Seite, gesperrtem Modul, Alarmzeile mit echtem Alarm, Eingangsband, Leiste am Handy. Beschrieben nach dem Code.
- `/hilfe` ist im Rundgang leer abgebildet.
- Alle Höhen und Breiten des neuen Rahmens sind gerechnet, nicht am Gerät gesehen. Handschuh am Tablet im Kopf ist knapp.
- Ob alle Formulare einen Neustart überleben und ob der Server Stände je Zeitpunkt liefern kann.
- Eigene Seiten der Hüllen (Ansicht 13): nur Quelltext gelesen, keine Hülle gestartet; ein Bild gibt es im Rundgang nicht.
- Verhalten in der iOS-, Android- und Desktop-Hülle (sicherer Rand, Tastatur, Zurück-Geste).

## Gegenprüfung

- Geprüft: 14 Belege am Code, 2 Bilder (`27-alarm`, Tablet `01-dashboard`), die Höhen in `rundgang/index.tsv`. Alle stimmen. Die Breiten sind mit der Schriftdatei nachgerechnet, nicht am Bild.
- Größter Fehler: Die Kopfzeile passte am Tablet nicht (1.618 und 1.759 von 1.280 px) und am Rechner nicht, sobald das Netz weg war. Bereiche stehen dort jetzt unten beim Daumen, der Kopf gibt in fester Folge nach.
- Berichtigt: Breite der Module von Führung, Lage und Kommunikation, „umrandet“ für gesperrt, Verbleib der Warteschlange beim Abmelden, Reihenfolge nach Paket 12.
- Ergänzt: Verbindung am Handy, Alarmzeile am Tablet mit Handschuh, was bei offenem Alarm im Kopf bleibt.
- Modern ist: keine Seitenspalte, ein Alarmort, ein Knopf für Licht und Griff.
- Zweifel: „Gesehen“ (je Person) steht neben „Ich übernehme das“ (je Stelle, Paket 01). Zwei Wörter für fast dasselbe um drei Uhr nachts.
