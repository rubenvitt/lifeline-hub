# Regeln F: die Bereiche

Geprüft sind 13 Dateien `frontend/src/<bereich>/AGENTS.md`, zusammen 2798 Zeilen, 247 KB. Stand: Entwurf vom 23.12.2026. **Nichts davon gilt schon**, keine `AGENTS.md` ist geändert.

`personen:6-9` meint `frontend/src/personen/AGENTS.md`, Zeile 6 bis 9. Kürzel wie SF4 stehen in den Bedingungen, „Paket 07“ meint `ansichten/07-…`. Codepfade gelten ab `frontend/src/`, wenn nichts anderes dasteht.

| Urteil | Bedeutung |
| --- | --- |
| bleibt | gilt inhaltlich weiter, höchstens kürzer |
| neu gefasst | der Grund bleibt, die Form ändert sich |
| Baustein | wandert in einen Baustein; er erzwingt es, niemand muss es mehr lesen |
| fällt | schützt nur die alte Gestaltung oder steht schon woanders |
| nicht berührt | Fach-, Server- oder Speicherregel; bleibt, wo sie ist |

## Ergebnis in Zahlen

312 Zeilen, eng Verwandtes zusammengefasst. 76 davon sind Fach- und Serverregeln und **nicht berührt**. Bleiben 236 Regeln zu Gestaltung und Bedienung: **86 bleiben, 70 neu gefasst, 64 wandern in einen Baustein, 16 fallen.**

Rund 134 KB Text handeln heute von Gestaltung und Bedienung, 108 KB nur von Fach und Server. Aus den 134 KB werden 15 Regeln für alle (unten), dazu die kurzen Sätze mit „bleibt“ und „neu gefasst“ je Bereich.

| Bereich | bleibt | neu gefasst | Baustein | fällt | nicht berührt |
| --- | --- | --- | --- | --- | --- |
| Anmeldung (`auth`) | 4 | 2 | 2 | 2 | 6 |
| Führungsfunktionen (`fuehrung`) | 0 | 0 | 0 | 0 | 4 |
| Lagebesprechung (`lagebesprechung`) | 2 | 2 | 2 | 0 | 3 |
| Entwürfe und Dokumente (`entwurf`) | 2 | 8 | 4 | 1 | 2 |
| Suche (heute Sprungpalette) (`command-palette`) | 4 | 4 | 4 | 3 | 1 |
| Druck (`druck`) | 10 | 2 | 11 | 0 | 5 |
| Personen und Sichtung (`personen`) | 17 | 15 | 11 | 4 | 7 |
| Betreuung und Verpflegung (`betreuung`) | 11 | 6 | 8 | 2 | 11 |
| Fernmeldewesen (`fernmeldewesen`) | 8 | 10 | 7 | 1 | 7 |
| Informationstelefon (`infotelefon`) | 0 | 3 | 2 | 0 | 2 |
| Kräfte und Ablösung (`kraefte`) | 11 | 6 | 4 | 1 | 10 |
| Gekoppelte Geräte (`geraet`) | 16 | 10 | 4 | 2 | 11 |
| Ohne Netz (`offline`) | 1 | 2 | 5 | 0 | 7 |
| **Summe** | **86** | **70** | **64** | **16** | **76** |

## Kern

1. **Die Bereiche tragen viel Einsatzwissen.** „Ohne Meldung“ statt 0, „unvollständig“ statt „keine“, nie eine Zwischenzahl erfinden: Das hat mit Aussehen nichts zu tun und bleibt.
2. **Was fällt, beschreibt Kästen.** Spalten je Reiter, Kennzahlenbänder, Paneele, Klappen, Schubladen, feste Maße.
3. **Fenster werden Flächen.** Aufnehmen, Verlegen, leichter Fall, Bezüge, Gebiet, Eintreffen, Anruf bearbeiten und andere geschehen am Ort oder in einer Erfassung.
4. **Personenschutz wird strenger als heute.** Heute lädt die Vorschau der Suche bei Personen die ganze Akte. Künftig zeigt sie nur Listendaten.
5. **Vier Zustände bekommen je ein Wort:** vorgemerkt, beantragt, nicht geladen, gesperrt. Heute erklärt sie jeder Bereich neu.

## Was die Bausteine tragen müssen

Eine alte Regel fällt erst, wenn die letzte alte Seite umgezogen ist und ein Test am Baustein sie hält.

| Baustein | Was er aus diesem Paket übernimmt |
| --- | --- |
| `Angabe` | Ändern am Wort, fremder Wert, Sperrgrund und Ablehnung am Feld, „nicht geladen“, leere Angaben in einer Zeile |
| `Teil`, `Zahl`, `Leer` | Ausfall nur im eigenen Teil, „—“ mit Grund statt 0, „ohne Meldung“, Leer mit einem Weg |
| Zustand „vorgemerkt“ und „beantragt“ | steht getrennt, zählt nicht mit, lässt sich nicht doppelt buchen, nennt den Grund und bei Ablehnung die Sache |
| `Quittung` | am Ding, solange der Server die Rücknahme annimmt (Gegenprüfung), mit Rückgängig, verschiebt nichts |
| `Zählfläche` | alle Tasten ab 72 px, Sammeln nach 3 s, 15 s oder 50 Stück, Zustand in Worten |
| `Dokument` | Schreiben im gesetzten Text, Blöcke mit Quelle und Uhrzeit, Kennzeichen für Vorschläge, schnelles Tippen |
| `Druckblatt` | Einsatz, Stand, Umfang, „ÜBUNG“, Schriften, Umbruch, Warten auf Daten; die Druckläufe in drei Browsern bleiben Abnahme |
| `Zeitplan`, `Linie` | Zeilen springen nicht, Stufen statt schräger Linien, ein Editor |
| `Zeichenfläche`, `Karte`, `Körperschema` | unter dem Finger bewegt sich nichts, zu Kleines wird erst größer, dann bedient |
| `Gerätehülle` | Kopf, Navigation und Haupttaste unten, Rückweg, „ÜBUNG“ |
| `Verdeckt` | blickdicht, nicht wegzuklicken, druckt nicht |
| `Suche`, `Liste`, `Strom`, `SK`, `Zeit` | wie in den Paketen B bis E, ergänzt um die Zeilen unten |

## Jede Regel einzeln

### Anmeldung

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 1 | Vor dem Ende der Anmeldung warnt es ab 24 h im Menü, ab 1 h deutlich; Erneuern ist ein schließbarer Dialog (`auth:101-107`) | neu gefasst | Einsatzgrund bleibt: niemand fliegt mitten im Eintrag hinaus. Ein Fenster, das sich von selbst öffnet, hat keinen Platz mehr. | **Endet die Anmeldung, steht es ab 24 h im Kopfmenü, ab 1 h in der Hinweiszeile mit „Erneuern“. Nie öffnet sich dafür von selbst ein Fenster.** |
| 2 | Meldet sich in einem anderen Tab jemand anderes an, lädt die Seite neu; auch nach einer Unterbrechung (`auth:34-37, 61-64`) | bleibt | Personenwechsel muss verdecken und räumen (MP10). Kein Bild, sondern Schutz. |  |
| 3 | Eine abgelaufene Sitzung unterbricht, statt abzumelden; die Seite bleibt mit allen Eingaben stehen (`auth:43-48`) | bleibt | Eingaben gehen nie still verloren (SF4). Beste Regel der Datei. |  |
| 4 | Die Abdeckung ist undurchsichtig, liegt über allem, lässt sich nicht wegklicken, gilt auch im Druck (`auth:49-55`) | Baustein | Gesundheitsdaten dürfen nicht durchscheinen. Eine Eigenschaft des Bausteins, keine Wahl der Seite. | Baustein „Verdeckt“ |
| 5 | Nach 15 Minuten oder „Abmelden“ endet es wirklich; der Grund steht auf der Anmeldeseite (`auth:65-67`) | bleibt | Schützt ein liegen gelassenes Gerät und erklärt den Ausgang (SF5). |  |
| 6 | Eine Anmeldeform für Seite und Dialog (`auth:68-69`) | Baustein | Zwei Formen laufen auseinander. | Seitenform „Zugang“ |
| 7 | „Sitzungen beenden“ fragt nicht nach (`auth:88-89`) | fällt | Folgt aus „Umkehrbares wirkt sofort“ (Paket D2, Regel 9). |  |
| 8 | Bestätigen und Passkey anlegen sind zwei Klicks (`auth:140-142`) | bleibt | Der Browser verlangt für jeden Schritt eine eigene Handlung. |  |
| 9 | Passkey entfernen: keine Bestätigung, aber Rückfrage; Häkchen „andere Sitzungen beenden“ vorab gesetzt (`auth:145-149`) | neu gefasst | Die Folge muss auf der Taste stehen, nicht in einem Häkchen darüber. | **Die Taste nennt die Folge: „Passkey entfernen, 2 andere Sitzungen beenden“.** |
| 10 | Der Fehler steht im offenen Dialog (`auth:150-151`) | fällt | Gilt überall (SF5), braucht hier keinen eigenen Satz. |  |

Nicht berührt:

- Erwartete Person je Anfrage, 412, Abmelden trotz Fehler, Prüfung nach 403 (`auth:7-8, 10-33`)
- Leseanfragen warten an der Sitzungssperre (`auth:56-60`)
- Sitzungen beenden: Server, Live, Ersetzen der eigenen (`auth:73-87, 90-93`)
- Anmeldung gleitet, Dauer, eine 401 während des Erneuerns, App-Anmeldung (`auth:97-100, 108-114`)
- Einmalpasswort mit Änderungszwang (`auth:116-129`)
- Bestätigungsfenster am Server, Weg über SSO (`auth:136-139, 143-144`)

### Führungsfunktionen

Keine Regel zu Gestaltung oder Bedienung. Das Label ohne Personennamen im Tagebuch bleibt eine Fachregel.

Nicht berührt:

- Katalog der Funktionen, eine Quelle der Wörter, Codespalte neben dem Text (`fuehrung:7-15`)
- Im ETB nur das Label, nie ein Personenname; Besetzung löst sich beim Lesen auf (`fuehrung:16-19`)
- Wer eine Funktion trägt, sagt allein die Mitgliedschaft; Rechte, Auflösung, Geräte, Schwärzung (`fuehrung:21-39`)
- Live-Verteilung der Mitglieder (`fuehrung:40-41`)

### Lagebesprechung

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 11 | Außerhalb des Moduls stehen nur Einstiege, der Kopf der Einsatzdaten zeigt den Termin nur (`lagebesprechung:10-12`) | bleibt | Eine Sache hat einen Ort, an dem man sie ändert. |  |
| 12 | Die Vorbereitung rechnet keine Zahl selbst; fehlt eine Quelle, steht „—“ mit Grund, nie 0 (`lagebesprechung:28-32`) | Baustein | Eine Quelle je Zahl (MP6), „—“ ist keine Null (SF10). Das kann die `Zahl` selbst. | Baustein `Zahl` mit Quelle |
| 13 | Reihenfolge wie das Dashboard (`lagebesprechung:32-34`) | neu gefasst | Das Dashboard als Raster gibt es nicht mehr. | **Die Vorbereitung folgt der Reihenfolge des Lagebilds.** |
| 14 | Der Wert steht direkt neben seiner Bezeichnung (`lagebesprechung:36-37`) | Baustein | Lesbarkeit, einmal gelöst. | Baustein `Angabe` |
| 15 | Großbild zeigt die Vorbereitung groß, ohne Quelle und ohne Bedienung (`lagebesprechung:39-44`) | neu gefasst | Zweck bleibt (LL11). Die Form ist jetzt festgelegt. | **Das Großbild ist die Form „Anzeige“: dieselben Zeilen, keine Namen, nur Weiter und Zurück.** |
| 16 | Ein überfälliger Termin ist gelb mit Wort, nie rot, aus einer Stelle berechnet (`lagebesprechung:46-53`) | bleibt | Alarmbudget (SF6): Eine verspätete Besprechung ist kein Alarm. | „seit 5 min überfällig“ |

Nicht berührt:

- Eigenes Modul, Rechte, Route (`lagebesprechung:7-9, 12-13`)
- Ein Termin, ein Schreibweg (`lagebesprechung:14-26`)
- Kein Vortragsschema als Datenmodell, Einsatzleiter und Anlagen (`lagebesprechung:32-36`)

### Entwürfe und Dokumente

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 17 | Verlustschutz als Hook, Sichern alle 30 s und beim Verlassen eines Felds, „zuletzt gespeichert“ (`entwurf:7-11`) | neu gefasst | Nichts Getipptes geht verloren (SF4). Ein Dokument ist die einzige Fläche, die von selbst sichert. | **Ein Dokument sichert selbst und nennt die Zeit: „gespeichert 2204“. Hat inzwischen jemand anderes geschrieben, stehen beide Texte da.** |
| 18 | Rückfrage beim Verlassen mit „Speichern und weiter“ (`entwurf:12-13`) | neu gefasst | Sichert das Dokument selbst, ist die Frage fast nie nötig. | **Gefragt wird nur, wenn wirklich etwas nicht gesichert werden konnte.** |
| 19 | Ein Klick auf „Entwurf speichern“ ist genau ein Schreibvorgang, kein Ladebild am Knopf (`entwurf:14-15`) | fällt | Die Taste entfällt (Paket 11). Strg+S bleibt als Gewohnheit. |  |
| 20 | Beim Öffnen steht der Fokus im ersten leeren Abschnitt (`entwurf:16-17`) | neu gefasst | Hilft beim Schreiben, stört beim Lesen und öffnet am Handy die Tastatur. | **Öffnen heißt lesen. Der Fokus springt nur, wer „Weiterschreiben“ wählt, in den ersten leeren Abschnitt.** |
| 21 | Anlagen am Dokument, je Anlage ein Blatt, Bild vor dem Druck geladen (`entwurf:18-24`) | Baustein | Technik von Druck und Baustein. | Baustein `Dokument` |
| 22 | Ein Baustein für gegliederte Dokumente, Umschalter „Bearbeiten, Lesefassung“, Gliederung mit Leermarke (`entwurf:25-34`) | neu gefasst | Ein Baustein bleibt richtig. Der Umschalter fällt, weil der gesetzte Text selbst die Schreibfläche ist. | **Der Text sieht beim Schreiben aus wie gedruckt. Links steht die Gliederung, Leeres trägt das Wort „leer“.** |
| 23 | Abschnittskopf mit Hilfetext; jeder Füllweg am selben Platz (`entwurf:35-39`) | neu gefasst | Der gleiche Platz zählt, nicht der Kopf. | **Füllen bietet der leere Abschnitt selbst an.** |
| 24 | ⋮ je Abschnitt: kopieren, Lesefassung, rot „Abschnitt leeren“; dieselben als Kontextmenü (`entwurf:40-48`) | neu gefasst | Rot bedient nichts (LL6), Leeren ist umkehrbar (SF1). | **„Text kopieren“ und „Leeren“ stehen am Abschnitt. Leeren wirkt sofort und lässt sich zurücknehmen.** |
| 25 | Tippen zeichnet nur das eigene Feld neu (`entwurf:49-54`) | Baustein | Tempo auf alten Geräten. Die Messung bleibt als Abnahme. | Baustein `Dokument`, Messung `e2e/lagebericht-tippen.spec.ts` |
| 26 | Zwei Druckfassungen, je nach Umschalter (`entwurf:55-57`) | Baustein | Mit einem gesetzten Text gibt es nur noch eine. | `Druckblatt` |
| 27 | Übersicht mit drei Paneelen; „Neuer Lagevortrag“ legt ohne Dialog an (`entwurf:58-60, 63-66`) | neu gefasst | Ohne Dialog anlegen bleibt gut. Drei Kästen für eine Liste nicht. | **Links die Fassungen, die geltende offen. „Neuer Lagevortrag“ legt sofort an und öffnet ihn.** |
| 28 | Übernahme je Abschnitt: erst beim Klick laden, vor dem Ersetzen fragen, Grund statt fehlendem Knopf (`entwurf:67-76`) | neu gefasst | Eigener Text darf nie still weg (SF4). Die Frage entfällt, wenn sich beides nicht mischt. | **Übernommenes steht als eigener Block mit Quelle und Uhrzeit. Neuer Stand ersetzt nur den Block, nie eigenen Text.** |
| 29 | „Leere füllen“ füllt nur, was beim Eintreffen noch leer ist; Fehlendes steht als „— (Grund)“ (`entwurf:77-83`) | bleibt | Schützt Text, der während des Ladens entsteht (SF4, SF10). |  |
| 30 | Vorformuliertes bleibt gekennzeichnet, auch nach dem Bearbeiten (`entwurf:84-89`) | bleibt | Ein Mensch muss wissen, was die Maschine schrieb (BE13). | Wort: „Vorschlag, nicht geprüft“ |
| 31 | Stand der Übernahme je Abschnitt, auffällig „aus der Vorfassung“ (`entwurf:90-96`) | Baustein | Der Block trägt Quelle und Uhrzeit ohnehin. | Block im Baustein `Dokument` |

Nicht berührt:

- Was als aktueller Lagevortrag gilt (`entwurf:60-63`)
- Zuordnung Abschnitt zu Quelle, eine Verdichtung, kein Freitext Dritter (`entwurf:72-76, 97-111`)

### Suche (heute Sprungpalette)

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 32 | Eingabetaste öffnet, mit Strg im neuen Tab, Pfeil rechts zeigt die Vorschau (`command-palette:6-7`) | bleibt | Bedienung ohne Maus (BT). |  |
| 33 | Feste Maße des Pfeilzeichens, nur bei gemischter Vorschau (`command-palette:7-9`) | fällt | Rein alte Gestaltung; die Zeile regelt es. |  |
| 34 | Ohne Ziel kein stiller Rückfall (`command-palette:10-12`) | bleibt | Sprung ins Leere sagt es (SF16). |  |
| 35 | Die Vorschau liest das Listenfach, nie das Detail (`command-palette:13-19`) | neu gefasst | Jeder Abruf der Akte steht im Protokoll (PD1). **Bei Personen lädt die Vorschau heute die ganze Akte** (Befund 1). | **Suche, Seitenblick und Vorschau zeigen nur Listendaten. Die Personenakte lädt erst „Akte öffnen“.** |
| 36 | Nur ein bewegter Zeiger markiert eine Zeile (`command-palette:20-22`) | Baustein | Nichts springt unter dem Zeiger (MP2). | Baustein `Liste` |
| 37 | Bearbeitungstasten gehören dem Feld (`command-palette:22-24`) | Baustein | Tippen darf nie blättern. | Baustein `Suche` |
| 38 | Jeder Befehl steht einmal (`command-palette:25-27`) | Baustein | Doppeltes kostet Sekunden. | Baustein `Suche` |
| 39 | Fußzeile mit Tastenmarken, einzeilig, feste Maße (`command-palette:28-29`) | fällt | Wer sie braucht, kennt sie; sonst steht sie in der Hilfe (Paket 15). |  |
| 40 | Tasten- oder Tippwege entscheidet allein die Zeigerart; Chips am Handy; feste Höhe (`command-palette:30-37`) | neu gefasst | Der Grund bleibt: ein Tablet mit Tastatur ist beides. Die Chips fallen. | **Der Hauptzeiger entscheidet, nie die Breite. Am Handy steht das Suchfeld unten beim Daumen.** |
| 41 | „Status setzen“ öffnet das Menü der fokussierten Zeile (`command-palette:38-41`) | Baustein | Die Liste kennt ihre Zeile selbst. | Baustein `Liste` |
| 42 | Adresse suchen steht zuletzt, der Abruf geht erst auf Auswahl hinaus (`command-palette:42-45`) | bleibt | Kein getipptes Wort geht ungefragt an einen fremden Dienst (TE10, PD3). |  |
| 43 | Gruppe „Ansichten“ aus den Sprungmarken (`command-palette:46-51`) | neu gefasst | Eine Quelle bleibt. Statt vieler Gruppen reichen drei. | **Die Suche hat drei Teile: Finden, Tun, Gehen. Alle drei kommen aus denselben Tabellen wie die Navigation.** |
| 44 | Kein unscharfer Abgleich; jedes Wort trifft einen Wortanfang (`command-palette:52-56`) | bleibt | Unter Druck zählt Vorhersagbares. |  |
| 45 | Schnellaktionen: feste Folge, Objekt und Verb, alte Wörter als Schlagwort (`command-palette:57-70`) | neu gefasst | Alte Wörter müssen weiter treffen. Die feste Folge ersetzt der Zusammenhang. | **Leer zeigt die Suche: zuletzt Geöffnetes, drei passende Handlungen, dann die Module des Bereichs.** |
| 46 | Schnellaktionen, die einen Dialog öffnen, brauchen eine eigene Bauart (`command-palette:82-89`) | fällt | Dialoge zum Anlegen entfallen; jede Handlung öffnet ihre Erfassung. |  |

Nicht berührt:

- Rechte, Freigabe und Leser je Zeile, Wächter (`command-palette:57-63, 71-81`)

### Druck

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 47 | Eine Druckwurzel je Seite, der Rest weicht; bei verdeckter Seite druckt nichts (`druck:11-26`) | Baustein | Reine Mechanik, mit Beleg in drei Browsern. | `Druckblatt`; die Druckläufe bleiben Abnahme |
| 48 | Druckkopf in der Wurzel; ein Weg zum Druckdialog, der auf Daten und Logo wartet (`druck:27-34`) | Baustein | Sonst fehlt der Kopf oder Safari druckt nicht. | `Druckblatt`, Taste „Drucken“ |
| 49 | Zwei Wörter nach Wirkung: „Drucken / als PDF“ und „Druckansicht“ (`druck:35-43`) | neu gefasst | Der Unterschied hilft nicht dem, der drucken will. Was gedruckt wird, schon. | **Die Taste nennt Ding und Menge: „12 Betroffene drucken“. Auf dem Blatt heißt sie „Drucken oder als PDF“.** |
| 50 | Zwei Plätze: Seitenkopf oder Kopf des Paneels (`druck:44-49`) | neu gefasst | Ein fester Platz bleibt richtig, die Köpfe ändern sich. | **Drucken steht unter „Mehr“, bei Betroffenen und Einsatzdaten unter „Ausgeben“. Hell ist es nur auf der Druckseite.** |
| 51 | Einheiten, Fahrzeuge, Meldungen und die Liste der Berichte haben keinen eigenen Druck (`druck:50-52`) | bleibt | Sie stehen schon auf einem anderen Blatt. Ob ein Meldevordruck nötig ist, fragt Paket 12. |  |
| 52 | „ÜBUNG“ auf jedem Blatt (`druck:53-59`) | Baustein | Ein Übungsblatt darf nie echt wirken (UE1). | `Druckblatt` |
| 53 | Schriften nur über die FontFace-Schnittstelle (`druck:66-70`) | Baustein | Safari schneidet sonst Text ab. Gilt auch für DINish. | Schriftladen, bestehender Wächter |
| 54 | Kein Druck aus dem Eingabefeld (`druck:71`) | Baustein | Text wäre abgeschnitten. | `Druckblatt` |
| 55 | Titel bleibt beim ersten Absatz; Deckel vor langen Tabellen in Firefox (`druck:72-96`) | Baustein | 25 Zeilen Umweg um einen Browser. Niemand außer dem Baustein muss das wissen. | `Druckblatt` |
| 56 | Der Lageplan passt mit Legende auf ein Blatt; ohne Knopf nie ein altes Bild (`druck:97-110`) | Baustein | Ein altes Lagebild auf Papier ist gefährlich. | Baustein `Karte`, Druck |
| 57 | Die Legende nennt nur Gezeichnetes (`druck:108-110`) | bleibt | Eine gesperrte Ebene darf nicht aussehen wie „nichts da“ (SF11). |  |
| 58 | Tabellen verlieren im Druck feste Köpfe, Zellen brechen um (`druck:111-114`) | Baustein | Sonst fehlt Text auf dem Blatt. | `Druckblatt` |
| 59 | ETB-Druck: vollständig, nach Nummer, Einsatz und Stand auf jeder Seite, Systemeinträge verdichtet, aber da (`druck:118-129`) | bleibt | Beweismittel (BE4, BE11). |  |
| 60 | Druckseiten rollen am Handy nicht quer (`druck:130-133`) | Baustein | Gilt für jede Seite (HH8). | `Druckblatt` |
| 61 | Der Filter der Liste reist mit; Drucken geht ohne Schreibrecht (`druck:134-141`) | bleibt | Gedruckt wird, was man sieht. |  |
| 62 | Druck ist ein fester Stand mit „Neu laden“; Felder aus einer Quelle; Kapitel je Posten oder Person (`druck:142-163`) | Baustein | Ein Blatt darf sich beim Lesen nicht ändern. | Form `Dokument` |
| 63 | Druck einer Person nie am Gerät; Marken schwarzweiß unterscheidbar (`druck:168-179`) | bleibt | Zugriff und Lesbarkeit (PD, BE). |  |
| 64 | Registrierliste: Gesundheitsangaben nur auf Wunsch und im Kopf genannt; ein Haushalt bricht nicht (`druck:180-197`) | bleibt | Das Blatt verlässt die App; die Vorgabe gibt so wenig preis wie möglich (PD7). |  |
| 65 | Gefahrenseite trägt Stufen auch ohne Farbe (`druck:198-207`) | bleibt | Papier ist oft schwarzweiß (LL5). |  |
| 66 | Einsatzbericht vollständig oder gar nicht; Gesperrtes ist genannt (`druck:208-217`) | bleibt | Ein halber Bericht wirkt wie ein ganzer (BE11). |  |
| 67 | Der Umfang steht im Druckkopf; Anlagen mit Namen sind aus (`druck:218-225`) | bleibt | Wer das Blatt liest, muss wissen, was fehlt. |  |
| 68 | Der Kurzbericht ist nur eine Voreinstellung; Zahlen aus denselben Zählern (`druck:226-234`) | bleibt | Keine zweite Wahrheit (MP6). |  |
| 69 | Die Akte ist ein Druckstück aus den Bausteinen der Einzeldrucke (`druck:235-244`) | Baustein | Gleicher Inhalt, gleiches Blatt. | `Druckblatt`, Kapitel |

Nicht berührt:

- Gedruckt wird im Browser, Fax und Mail baut der Server (`druck:6-9`)
- Ohne Organisation druckt nur die Hilfe (`druck:60-65`)
- „In Lagebericht übernehmen“ ist ein Aufruf (`druck:115-117`)
- Personendruck nur über den protokollierten Abruf (`druck:164-167`)
- Logo und Name der Organisation (`druck:245-246`)

### Personen und Sichtung

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 70 | Registriernummer nie aus einer internen Kennung (`personen:6-9`) | bleibt | Funk und Papier hängen an der Nummer (FS10). |  |
| 71 | Eine Sichtungswahl an jedem Ort, feste Reihenfolge, nie als Auswahlliste (`personen:13-16`) | Baustein | Handschuh und Tempo (FS3). | Baustein `SK` |
| 72 | Eine Maske „Betroffene erfassen“ als Bauteil; Feldbudget; leichter Fall und Vermisst daneben (`personen:17-21`) | neu gefasst | Ein Bauteil bleibt. Das Budget war ein Ersatz für die richtige Reihenfolge. | **Es gibt eine Erfassung „Person erfassen“. Zuerst steht, was die Stelle zuerst braucht. Nichts ist Pflicht.** |
| 73 | Statuswörter gleich in Filter, Liste und Maske: „Erfasst“, nie „Neu“; Summen heißen „gesamt“ (`personen:22-25`) | bleibt | Ein Wort je Begriff. |  |
| 74 | Sichtungszeile über dem Statusfilter unter `xl` (`personen:25-26`) | fällt | Statusfilter und Seitenleiste fallen (Paket 07). |  |
| 75 | Erfassungsweg je Gerät: Kurzeingabe mit Tastatur, sonst Maske; Kopf in einer Zeile (`personen:27-35`) | neu gefasst | Beide Wege bleiben, nur in einer Fläche. | **Mit Tastatur ist die Schnellzeile die oberste Zeile der Erfassung und füllt die Felder sichtbar. Am Finger gibt es nur die Felder.** |
| 76 | Spaltenvorgabe je Statusreiter (`personen:36-38`) | fällt | Die Reiter gibt es nicht mehr. |  |
| 77 | „Zustand / Verdacht“ einzeilig gekürzt (`personen:39`) | fällt | Der Zustand ist das Wichtigste nach der Sichtung. |  |
| 78 | Eine Lücke steht als Wort in der Zeile, nie als getönter Grund (`personen:39-40`) | bleibt | Nie nur Farbe (LL5). |  |
| 79 | Akte in fester Folge: Kopf, Verlauf, Daten, Rest eingeklappt (`personen:41-43`) | neu gefasst | Die Folge half beim Suchen, nicht beim Handeln. | **Die Akte beginnt mit dem nächsten Schritt, daneben steht der Verlauf. Name und Nummer bleiben beim Rollen stehen.** |
| 80 | Der Name steht nie in Ortspfad, Tab-Titel oder Adresse (`personen:43-45`) | bleibt | Fremde Blicke und Verläufe (PD2). |  |
| 81 | Das Öffnen löst genau einen protokollierten Abruf aus (`personen:45-46`) | bleibt | Ein Blick, eine Zeile im Protokoll (PD1). |  |
| 82 | Leere Angaben stehen in einer Zeile, jedes Wort trägt ein (`personen:47-50, 73-78`) | Baustein | Leere Kästen verdecken Volles. | Baustein `Angabe` |
| 83 | Personendaten feldweise; fremder Wert, Sperrgrund und Fehler am Feld (`personen:51-66`) | Baustein | Nie still überschreiben (MP1), Grund am Ort (SF5). | Baustein `Angabe` |
| 84 | Patientenkopf mit vollem Kern in zwei Spalten, gemessen für 1280 und 1440 (`personen:67-73, 79-80`) | neu gefasst | Alles auf einmal zeigte alles gleich laut. | **Der Kopf nennt Sichtung, Name, Nummer, Alter, Ort und Kontamination. Eine Störung wie „kontaminiert“ steht nie eingeklappt.** |
| 85 | Maßnahmen und Verletzungen mit Uhrzeit, höchstens drei, dann „+ n weitere“ (`personen:78-79`) | bleibt | Kürzung nennt, was fehlt. |  |
| 86 | Nur ein Vorgang ist offen; kein Wechsel, solange einer speichert (`personen:81-83`) | bleibt | An Personen darf nichts bei der falschen landen. |  |
| 87 | Ein Aktionsstil im Kopf, „Übergabe quittieren“ primär, Rot bleibt dem Storno (`personen:83-88`) | neu gefasst | Rot bedient nichts (LL6). | **Auch „Stornieren“ ist nicht rot. Es steht unter „Beenden“, und die zweite Handlung nennt Nummer und Name.** |
| 88 | Aufheben einer Maßnahme verlangt eine zweite Handlung (`personen:88-89`) | bleibt | Medizinische Dokumentation (SF2, BE). |  |
| 89 | Ohne Netz gesperrt mit Grund, geprüft an der Leitung, nicht am Schalter des Browsers (`personen:89-92`) | Baustein | Sonst wirkt eine tote Leitung wie gesund (NW1). | Baustein `Angabe` |
| 90 | Vorgemerktes steht am Ort des Eintrags (`personen:97-98`) | Baustein | Nie „gespeichert“ (NW3). | Zustand „vorgemerkt“ |
| 91 | Im Verlauf gewinnt der jüngste Stand; Nachgetragenes und Aufgehobenes bleibt sichtbar (`personen:99-105`) | bleibt | Nichts verschwindet aus der Akte (BE3, BE8). |  |
| 92 | Anlass: Tippen auf Gewähltes nimmt zurück; nie im ETB (`personen:107-112`) | bleibt | Medizinisches bleibt aus dem ETB (PD12). |  |
| 93 | „Versorgt und entlassen“ als eigener Dialog mit Kurzliste (`personen:113-121`) | neu gefasst | Der schnelle Fall bleibt, das eigene Fenster nicht. | **„Vermisst“ und „Versorgt und entlassen“ sind Fälle derselben Erfassung. Unter der Taste steht die Folge.** |
| 94 | Vermisst per Kürzel `>verm`; eine Vorbelegung öffnet den Bereich „Weitere Angaben“ (`personen:122-126`) | neu gefasst | Das Kürzel bleibt. Der zweite Satz wird allgemein. | **Was vorbelegt ist, ist sichtbar.** |
| 95 | Die Transportpriorität hat keine Farbe und ordnet nie vor der Sichtung (`personen:131-134`) | bleibt | Zwei Farbskalen an einem Menschen verwechselt man (FS2). |  |
| 96 | Eine Zeit vor Einsatzbeginn fragt einmal nach und wird angenommen (`personen:134-140`) | bleibt | Ungewöhnlich ist nicht falsch (SF3). |  |
| 97 | Die Hinweiszeile steht immer, damit die Taste nicht rutscht (`personen:140-142`) | Baustein | Nichts bewegt sich unter dem Finger (MP2). | Baustein `Erfassung` |
| 98 | „kontaminiert“ ist gelb, nie rot; „nicht kontaminiert“ hat keine Marke (`personen:151-155`) | bleibt | Hinweis zum Eigenschutz, aber kein Alarm. |  |
| 99 | Körperfigur: zwei Tipps, 72 px im Handschuh, nie Alarmfarbe, Nummer bleibt fest (`personen:156-174`) | Baustein | Alles davon steckt in einem Bauteil. | Baustein `Körperschema` |
| 100 | Bezüge zu Tier und Schaden als eine Liste, Dialog zum Hinzufügen (`personen:175-179`) | neu gefasst | Eine Liste bleibt, das Fenster nicht. | **Bezüge sind ein Abschnitt der Akte; hinzugefügt wird dort über eine Suche.** |
| 101 | Ein Dialog für Aufnehmen und Verlegen; Unbelegbares gesperrt mit Grund; ein Ladefehler ist nie „keine UHS“ (`personen:180-193`) | neu gefasst | Die Sätze zum Zustand schützen (SF5, SF10), das Fenster nicht. | **Person antippen, Platz antippen. Unbelegbares steht gesperrt mit Grund. Ein Ladefehler heißt nie „keine Hilfsstelle“.** |
| 102 | Filter im Spaltenkopf für Sichtung, Status, Verbleib, Abschnitt (`personen:194-197`) | neu gefasst | Die Sichtungsleiste zählt und filtert zugleich. **(Gegenprüfung)** Sie ersetzt aber nur einen der vier Filter. „Wer ist noch im Abschnitt Nord?“ und „Wer liegt in welcher Klinik?“ wären nicht mehr zu beantworten. | **Sichtung filtert die Leiste. Status, Verbleib und Abschnitt sind Filter im Suchfeld, genannt und gezählt (Paket C, Nr. 19). Der Suchbegriff steht nie in der Adresse.** |
| 103 | Das Suchwort steht nie in der Adresse (`personen:197-199`) | bleibt | Es trägt Namen (PD2). |  |
| 104 | Zeilenmenü und Sichtung direkt in der Zeile (`personen:200-206`) | neu gefasst | Ein Auswahlfeld auf jedem Klickweg lädt zum Fehlgriff ein. | **Die Zeile öffnet den Seitenblick. Gehandelt wird dort, ohne die Akte zu laden.** |
| 105 | Eine geschlossene Lücke bleibt stehen, bis sich die Sicht ändert (`personen:206-207`) | Baustein | Die Liste springt nicht beim Abarbeiten (MP2). | Baustein `Liste` |
| 106 | Ein Wort „Fundort“ (`personen:208`) | bleibt | Ein Name je Sache. |  |
| 107 | Eine Maske für den Verbleib an allen Orten; Rettungsmittel in einem Feld (`personen:209-216, 219-220`) | Baustein | Gleiche Angabe, gleiche Fläche. | Erfassung „Verbleib“ |
| 108 | „Entlassen an“ als drittes sichtbares Feld (`personen:224-225`) | fällt | Feldzählung; gezeigt werden die Felder der gewählten Art. |  |
| 109 | Abgeschlossene fehlen in der Liste, Schalter mit Zahl; Druck bleibt vollständig (`personen:228-234`) | neu gefasst | Ausgeblendetes muss gezählt sein (SF14). | **Am Ende der Liste steht: „3 Abgeschlossene nicht gezeigt. Zeigen“. Druck und Suche zeigen alle.** |
| 110 | Sichtungsboard als eigene Ansicht, Bahnen auch leer (`personen:235-243`) | neu gefasst | Dieselben Menschen in zweiter Form. Der Nutzen steckt in der Gliederung. | **Die Liste gliedert auf Wunsch nach Sichtung. „offen“ steht immer vorn, eine leere Kategorie zeigt 0.** |
| 111 | Sichtungsfarben nur über Schlüssel (`personen:244`) | Baustein | Die Seite kennt keine Farbwerte. | Baustein `SK` |
| 112 | In der Karte bewegt sich unter Zeiger, Fokus oder offenem Bündel nichts (`personen:252-258`) | Baustein | Falsche Person getroffen (MP2, HH9). | Baustein `Karte` |
| 113 | Fotos und Dateien nie als Vorschau, nur als bewusster Abruf (`personen:259-264`) | bleibt | Jeder Abruf wird protokolliert (PD1). |  |
| 114 | Die Akte lädt nicht von selbst nach, ein Storno meldet sich trotzdem (`personen:265-270`) | bleibt | Protokoll bleibt ehrlich (PD1), stornierte Akte sperrt (MP5). |  |
| 115 | Zugriffsprotokoll nur für die Einsatzleitung; Listenzugriffe in einer Schublade (`personen:271-276`) | neu gefasst | Das Recht bleibt, die Schublade fällt. | **„Letzte Ausgaben“ steht unter „Ausgeben“, nur für die Einsatzleitung.** |
| 116 | PASS-Liste nur Einsatzleitung, ein Eintrag, Dialog mit Zweck, Abruf erst mit der Wahl (`personen:277-287`) | neu gefasst | Zweck und bewusster Abruf bleiben (PD8). | **Die PASS-Liste steht unter „Ausgeben“. Der Zweck steht vor der Taste; geladen wird erst nach dem Drücken.** |

Nicht berührt:

- Sichtung geht mit dem Anlegen in einer Anfrage (`personen:10-12`)
- Ein Schreibweg für medizinische Einträge (`personen:93-98`)
- Rechte und Katalog der Anlässe, ein Eintrag je leichtem Fall, Serverzeit (`personen:106-107, 117-119`)
- Transport als voller Stand, Aufheben genau einmal, Durchführungs- und Erfassungszeit (`personen:127-131, 142-146`)
- Kostform, Unverträglichkeit, Haushalt als Personendaten (`personen:147-150`)
- Verbleib: Ableitung am Server, Angaben je Art (`personen:217-219, 221-227`)
- Verortungsauftrag über die Adresse (`personen:245-251`)

### Betreuung und Verpflegung

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 117 | Unbekannte oder stornierte Stelle zeigt „nicht gefunden“, die Adresse bleibt (`betreuung:22-24, 45-46`) | Baustein | Sprung ins Leere sagt es (SF16). | Form `Akte` |
| 118 | „aufgehoben“ verlangt eine zweite Handlung (`betreuung:25-27`) | bleibt | Hebt eine Räumungsanordnung auf (SF2). |  |
| 119 | Kartenbild nur zum Ansehen; ohne Kartengrafik entfällt es (`betreuung:29-31`) | Baustein | Karte darf fehlen (NW6). | Baustein `Karte` |
| 120 | Verlauf als Stufenlinie, nichts zwischen zwei Meldungen erfunden, Kapazität nur wenn bekannt (`betreuung:32-34, 55-57`) | Baustein | Keine erfundenen Daten (SF12). | Baustein `Linie` |
| 121 | Gebiet wählt man im Dialog: keins, zeichnen, Radius (`betreuung:35-41`) | neu gefasst | Die drei Wege bleiben, das Fenster nicht. | **Das Gebiet ist ein Feld der Erfassung: keins, zeichnen oder Radius.** |
| 122 | Status und Stammdaten nur auf der Detailseite (`betreuung:47-50`) | neu gefasst | Mengen zu melden ist der häufigste Griff. | **Mengen meldet man in der Zeile. Status und Stammdaten ändert die Akte.** |
| 123 | „frei“ wird nie negativ (`betreuung:51-52`) | bleibt | „-3 frei“ liest niemand richtig; „3 mehr als Plätze“ schon. |  |
| 124 | Fehlt ein Recht, sagt es die Zeile (`betreuung:52-54`) | Baustein | Je Teil gesperrt (MP9). | Baustein `Teil` |
| 125 | Registriermaske: nichts eingeklappt, Beschriftungen sichtbar, Haushalt vor Person, Kostform als Tasten (`betreuung:119-123`) | bleibt | Entscheidung vom 09.11.2026, an der Tür zählt jede Sekunde. |  |
| 126 | In der Liste ist „Abmelden“ der Knopf, der Rest steht im ⋮ (`betreuung:133`) | neu gefasst | ⋮ je Zeile entfällt; am Handy ist ein Fehlgriff teuer. | **„Abmelden“ steht am Haushalt, am Handy erst im geöffneten. Alles andere steht in ihm.** |
| 127 | Band „Unterbringung in Zahlen“ (`betreuung:137-140`) | fällt | Sechs Kästen für eine Stelle. Ein Satz im Kopf reicht. |  |
| 128 | „in Betreuung“ ist eine Zahl aus der Meldereihe; ohne Meldung steht „ohne Meldung“, nie 0 (`betreuung:140-145`) | bleibt | Muss mit in die `Zahl`, sonst geht es mit dem Band verloren (MP6, SF10). |  |
| 129 | Leer führt weiter: „Betreuungsstelle anlegen“ (`betreuung:145-147`) | Baustein | Leer hat immer einen Weg. | Baustein `Leer` |
| 130 | Eine Meldung zurücknehmen braucht eine zweite Handlung (`betreuung:158-160`) | bleibt | Verändert eine gemeldete Zahl. |  |
| 131 | Ein Bedarf ohne Quelle bleibt leer, nicht 0 (`betreuung:165-166`) | bleibt | „—“ ist nicht 0 (SF10). |  |
| 132 | Zeitfenster in der Karte bearbeiten, eins zur Zeit, fremde Änderung fragt (`betreuung:171-177`) | Baustein | Nie still überschreiben (MP1). | Baustein `Angabe` |
| 133 | Dritte Ansicht „Stellen“ in der Leiste, schmal ohne Zahl; Ist je Stelle als Notiz (`betreuung:184-189`) | fällt | Stellen stehen neben der Mahlzeit (Paket 06). |  |
| 134 | Ein Wechsel von Stelle oder Empfänger bucht vorher beim alten Ziel ab (`betreuung:190-195`) | bleibt | Sonst landen Portionen bei den Falschen. |  |
| 135 | Vorgabe „ohne Empfänger“; der Empfänger wird nie gemerkt (`betreuung:213-217`) | bleibt | Zählen muss sofort gehen; ein alter Empfänger verfälscht. |  |
| 136 | Wer fehlt, steht eingeklappt und ohne Knöpfe (`betreuung:222-224`) | neu gefasst | Genau das ist die Arbeit. | **Wer keine Ausgabe hat, steht vorn, mit „Ausgabe zählen“ in der Zeile.** |
| 137 | Das Wort heißt „Ohne Ausgabe“, nie „nicht verpflegt“ (`betreuung:224-226`) | bleibt | Die App kennt Buchungen, nicht Mahlzeiten (SF12). |  |
| 138 | Empfänger nur in der Auswahl oben; „Ort“ im Nachtrag eingeklappt (`betreuung:226-230`) | neu gefasst | Eine Wahl bleibt. Neu ist der zweite Einstieg aus der Zeile, der dieselbe Wahl vorbelegt. | **Es gibt eine Empfängerwahl. Wer aus einer Zeile kommt, findet sie gesetzt.** |
| 139 | Zählen sammelt: 3 s Ruhe, höchstens 15 s, ab 50 Portionen; der Zustand steht in Worten (`betreuung:231-240`) | Baustein | Schutz vor vielen Einzelbuchungen; heute sind nur wenige Tasten groß genug (HH7). | Baustein `Zählfläche`, alle Tasten ab 72 px |
| 140 | „Bedarf“, nie „Soll“ (`betreuung:240-243`) | bleibt | Ein Wort je Begriff. |  |
| 141 | Kennzahlenband, zwei Klappen, genau ein „Ausgabe öffnen“, ⋮ ab zwei Aktionen (`betreuung:244-251`) | neu gefasst | Beschreibt eine Karte, die es nicht mehr gibt. **(Gegenprüfung)** Ein Satz darin schützt Menschen: Stimmt die Gesamtzahl, fehlt aber eine Kostform, steht das ausdrücklich da. Sonst gilt die Mahlzeit als gedeckt, und wer Sonderkost braucht, bekommt nichts. | **Fehlt eine Kostform, steht sie bei „fehlt“, auch wenn die Gesamtzahl gedeckt ist.** |
| 142 | Übersprungene Mahlzeiten sind genannt; die Vorschau springt nicht (`betreuung:260-262`) | bleibt | Nichts verschwindet still. |  |
| 143 | Vorgemerkte Ausgaben stehen getrennt und zählen nicht mit (`betreuung:266-268, 273-276`) | Baustein | NW3. | Zustand „vorgemerkt“ |

Nicht berührt:

- Zwei Module mit eigenem Recht, Route, Zähler; Live (`betreuung:8-21`)
- Gebiet am Bezirk: Speicherung und Karte (`betreuung:28, 41-44`)
- Verweise und Personenbezug der Stelle (Leitung, Kontakt) (`betreuung:58-62`)
- Bedarf einer Stelle nur als Nachforderung (`betreuung:63-69`)
- Unterkunftsrechner und seine Schnittstelle (`betreuung:70-103`)
- Registrierung: Vorgang, Prüfkette, Belegungsart, Haushalt umbauen, Druckabruf (`betreuung:104-119, 123-136`)
- Verbleib an einer Stelle, Meldeverlauf am Server, Meldungen offline (`betreuung:148-157, 160-164`)
- Verpflegung am Server: Verweise, ETB, Stellen, Empfänger, Betreuungsstelle (`betreuung:166-171, 177-183, 196-212`)
- Wer als „mit Ausgabe“ zählt (`betreuung:217-222`)
- Verpflegungsplan und Tag aus Vorlage: Uhrzeiten und Herkunft (`betreuung:252-260, 262`)
- Ausgaben offline: Wiedergabe und Zeit; Nachschub (S4) (`betreuung:263-273, 277-286`)

### Fernmeldewesen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 144 | Fehlt eine Quelle, fällt nur ihr Teil aus, mit Grund (`fernmeldewesen:12-14`) | Baustein | MP9. | Baustein `Teil` |
| 145 | Drei Reiter, Ansicht in der Adresse, alte Adressen leiten um (`fernmeldewesen:18-28`) | neu gefasst | Drei Seiten für dasselbe Netz. Alte Adressen gelten weiter (TE7). | **Fernmeldewesen ist eine Seite mit der Suche „Wen erreichen?“ und drei Ordnungen: Abschnitt, Sprechgruppe, Skizze. Alte Adressen landen in der passenden.** |
| 146 | Funkplan als Tabelle je Sprechgruppe, eigene Bauform, ohne Sortieren (`fernmeldewesen:30-42`) | neu gefasst | Das Blatt folgt der Vorschrift; am Schirm ist es eine Ordnung der Liste. | **Nach Sprechgruppe geordnet zeigt die Liste, was das Blatt druckt. Buchstaben und Nummern sind die des ganzen Plans.** |
| 147 | Telefonspalte erst ab `xl`, sonst als Bemerkung (`fernmeldewesen:42-44`) | neu gefasst | Eine Rufnummer darf nie still fehlen. | **Wird es eng, wandert die Rufnummer unter die Stelle. Sie verschwindet nie.** |
| 148 | Gegenstelle und Leitstelle an der Wurzel, kein Paneel „Lücken“ (`fernmeldewesen:45-53`) | neu gefasst | Lücke am Ort bleibt richtig, die Wurzel als Kasten fällt. | **Fehlt die Leitstelle, steht sie als erste Zeile mit „eintragen“.** |
| 149 | Eingabe am Ort: Fenster am Auslöser, am Handy Blatt von unten (`fernmeldewesen:55-63`) | neu gefasst | Der Ort bleibt, das schwebende Fenster nicht. | **Rufname, Kanal und Nummer ändert man am Wort selbst.** |
| 150 | Verlassen speichert nie; Klick daneben schließt nur Unverändertes (`fernmeldewesen:64`) | bleibt | Schützt Rufnamen vor Halbgetipptem. Paket 12 will das ändern, siehe Befunde. |  |
| 151 | Eine Lücke ist auch ohne Recht mit der Tastatur erreichbar (`fernmeldewesen:65-66`) | bleibt | Der Grund muss vorlesbar sein (BT). |  |
| 152 | Gemeinsamer Plankopf mit Lückenzahl, ‹ › und „Nur Lücken“ (`fernmeldewesen:68-78`) | neu gefasst | Drei Bedienteile für einen Zweck. | **Eine Zahl nennt die Lücken. „Der Reihe nach eintragen“ führt von einer zur nächsten.** |
| 153 | Lückenfelder der Skizze gestrichelt, gestapelt (`fernmeldewesen:79-87`) | neu gefasst | Die gleiche Regel gilt für alle Ordnungen. | **Fehlendes ist farblos: das Wort „fehlt“ und eine gestrichelte Kante. Gelb nur, wenn es jetzt schadet.** |
| 154 | Skizze: taktische Zeichen nur aus dem Paket, „geplant“ als Strich und Wort; keine Namen, keine Nummern; mobil nur lesen (`fernmeldewesen:107-112, 118-122`) | bleibt | Vorschrift und Datenschutz. |  |
| 155 | Sprechgruppe anlegen über Palette oder „Verbinden mit …“ (`fernmeldewesen:123-127`) | neu gefasst | Zwei Orte für dasselbe. | **Eine Sprechgruppe entsteht im Auswahlfeld, in dem sie fehlt.** |
| 156 | Ruhige Fläche: Unter Zeiger oder Fokus bewegt niemand anderes etwas (`fernmeldewesen:130-135`) | Baustein | MP2. | Baustein `Zeichenfläche` |
| 157 | Zu klein für den Finger heißt Übersicht: das erste Tippen zoomt (`fernmeldewesen:136-144`) | Baustein | HH1 auf einer frei skalierten Fläche. | Baustein `Zeichenfläche` |
| 158 | Zurückgenommenes bleibt lesbar (7 : 1 am Tag, 5 : 1 nachts) (`fernmeldewesen:160-164`) | Baustein | LL1. | Baustein `Zeichenfläche` |
| 159 | ⋮ am Blockkopf und an der Zeile; Gelöstes hält seinen Platz mit „Rückgängig“ (`fernmeldewesen:173-178`) | neu gefasst | Der gehaltene Platz bleibt, die Menüs nicht. | **Teilnehmer ändert man an der Sprechgruppe. Gelöstes bleibt gedämpft stehen, mit „Rückgängig“.** |
| 160 | Eine Sprechgruppe entfernen fragt nach und ist gesperrt, solange Teilnehmer unbekannt sind (`fernmeldewesen:179-183`) | bleibt | Sonst verlieren Einheiten still ihren Kanal. |  |
| 161 | Fehlt eine Quelle, heißt es „unvollständig“, nie „keine“ (`fernmeldewesen:187-188`) | bleibt | Keine Entwarnung (SF11). |  |
| 162 | Kontaktangaben des Personals stehen nie im Plan (`fernmeldewesen:197-198`) | bleibt | Der Plan hängt aus (PD). |  |
| 163 | Telefon und Mail sind antippbar; ohne Netz „nicht geladen“ statt „—“ (`fernmeldewesen:199-206`) | Baustein | PD4. | Baustein `Angabe` |
| 164 | Kommunikationsplan am Schirm als Organigramm mit Kästen (`fernmeldewesen:208-218`) | fällt | Führungsorganisation zeigt den Baum schon. Das Bild bleibt für Druck und Vollbild. |  |
| 165 | Der Umbruch folgt dem Platz des Behälters, nicht dem Fenster (`fernmeldewesen:210-211`) | bleibt | Gilt künftig für jeden Baustein. |  |
| 166 | Jede Lücke steht genau einmal, die Zahl stimmt (`fernmeldewesen:219-224`) | bleibt | Sonst jagt man Geister. |  |
| 167 | Schreiben über „Stelle hinzufügen“, am Ort oder ⋮; kein Ziehen (`fernmeldewesen:224-226`) | neu gefasst | Ziehen darf überall nur Zweitweg sein (BT4). | **Alles geht durch Antippen. Ziehen ist nur eine Abkürzung mit der Maus.** |
| 168 | Eine alte Fassung ist nur lesbar; nie steht der Arbeitsstand an ihrer Stelle (`fernmeldewesen:241-248`) | Baustein | Verwechslung führt auf den falschen Kanal. | Zustand „anderer Zeitpunkt“ |
| 169 | Eine nicht geladene Fassung nennt den Grund statt ewig zu laden (`fernmeldewesen:249-253`) | Baustein | SF10. | Baustein `Teil` |

Nicht berührt:

- Eigenes Modul, Rechte, Quellen, Live, Freigabe (`fernmeldewesen:7-12, 14-18`)
- Einsatzleiter: Quelle, nie aus Rollen abgeleitet (`fernmeldewesen:89-99`)
- Skizze: Ableitung, Speicher, Schreibwege, Live (`fernmeldewesen:101-107, 112-119, 126-129`)
- Ausstattung im Kasten, Netz und Sicherheit (`fernmeldewesen:145-159`)
- Skizze als Anlage (`fernmeldewesen:166-171`)
- Kommunikationsplan: Menge, Teilnehmer, was gepflegt und was abgeleitet wird (`fernmeldewesen:184-187, 190-197`)
- Fassungen: Einfrieren, Vergleich, Spiegel (`fernmeldewesen:228-240`)

### Informationstelefon

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 170 | „Nicht gesendet“ steht getrennt über dem Protokoll und zählt nicht mit (`infotelefon:20-26`) | Baustein | NW3. | Zustand „vorgemerkt“ |
| 171 | Fenster der Liste: „Ältere“ und „Neuere laden“, Zahlen nie aus dem Fenster, Neues springt nicht (`infotelefon:32-51`) | Baustein | MP2, MP6. 20 Zeilen, die kein Mensch behalten muss. | Baustein `Strom` |
| 172 | Protokoll: ältester oben, jüngster unten, wie das ETB (`infotelefon:53-58`) | neu gefasst | Die Leserichtung bleibt. Davor fehlt das, was offen ist. | **Oben stehen die offenen Rückrufe, darunter das Protokoll wie im ETB.** |
| 173 | Am Handy zuerst die Anrufe, Leiste eingeklappt, Kennzahlen im Kopf (`infotelefon:60-65`) | neu gefasst | Der Zweck bleibt, die Teile fallen. | **Am Handy beginnt das Protokoll im ersten Bild. Unten steht fest „Neuer Anruf“.** |
| 174 | Bearbeiten im Dialog, Marke „bearbeitet“, frühere Fassungen auf Abruf (`infotelefon:67-77`) | neu gefasst | Alte Fassungen bleiben sichtbar (BE3). | **Der Anruf klappt zum Ändern auf. Frühere Fassungen stehen darunter und laden erst auf Wunsch.** |

Nicht berührt:

- Eigenes Modul, Rechte, Adresse (`infotelefon:6-13`)
- Ohne Netz: was auf der Platte liegt, Wiedergabe am Server (`infotelefon:15-19, 26-30`)

### Kräfte und Ablösung

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 175 | Ohne Ereignis steht keine Dauer (`kraefte:69-71`) | bleibt | Keine erfundene Zahl (SF12). |  |
| 176 | Zu lange im Dienst: gelb mit Wort und Ausweg, eine Rechnung für alle Stellen, kein Zähler am Modul (`kraefte:81-90, 95-98`) | bleibt | Schützt Menschen vor Übermüdung, ohne das Alarmbudget zu belasten. |  |
| 177 | Paneel „Dienstzeit“ mit Balken je Einheit (`kraefte:90-95`) | fällt | Der Höchstdienst wird ein Strich im selben Plan (Paket 06). |  |
| 178 | Nach jedem Statuswechsel „alt, neu, Rückgängig“, zehn Minuten, dieselbe Person (`kraefte:100-105`) | Baustein | SF1. Heute teils als Meldung am Rand, die verschwindet. | Baustein `Quittung`, am Ding |
| 179 | Die Herkunft der Schichtlänge steht dabei; je Schicht nennt genau eine Zeile den Takt (`kraefte:135-142`) | bleibt | Sonst widersprechen sich Plan und Länge. |  |
| 180 | Sieht der Plan trotz Planung andere vor, steht das gelb mit dem Ausweg „Planung aufheben“ (`kraefte:142-145`) | bleibt | Hinweis führt hin (SF15). |  |
| 181 | „Ablösung vollziehen“ nur, wenn sie ansteht, sonst im ⋮ (`kraefte:145-146`) | neu gefasst | Der Gedanke bleibt, das Menü nicht. | **Der nächste Wechsel trägt die Haupttaste: „Rettungsstaffel ablösen“. Hell ist sie ab der Vorwarnzeit.** |
| 182 | Vorgaben und Grenzwerte ändert man an einer Stelle; „(Vorgabe)“ folgt dem Merker, nie dem Wert (`kraefte:146-149, 283-291`) | bleibt | Eine Quelle (MP6). |  |
| 183 | Dauern als „8 h“ oder „7:30 h“, nie dezimal (`kraefte:149-152`) | bleibt | „7,5 h“ wird am Funk falsch gelesen. |  |
| 184 | „Ohne Schicht“ als eigene Ansicht, gesperrt ohne Freigabe (`kraefte:158-164`) | neu gefasst | Der Inhalt ist wichtig, die eigene Ansicht versteckt ihn. | **Keine Einheit fehlt still. „Ohne Schicht“ und „Eintreffen nicht bekannt“ sind Gruppen im selben Plan, je mit Weg.** |
| 185 | Die Ansicht steht in der Adresse (`kraefte:164-166`) | neu gefasst | Ansichten werden zu Stellen im Plan. Alte Adressen gelten weiter (TE7). | **Alte Adressen springen zur passenden Stelle im Plan.** |
| 186 | Planungswarnungen kommen vom Server, gelb; jeder Hinweis springt zur Schicht (`kraefte:177-179, 193-196`) | bleibt | SF15. |  |
| 187 | Ein Editor für Schichtplan und Vorplanung, eine Helferliste (`kraefte:255-262`) | Baustein | Zwei Editoren laufen auseinander. | Baustein `Zeitplan` |
| 188 | Werkzeugzeile: Spanne, „Block anlegen“, „Mehr“ (`kraefte:262-264`) | neu gefasst | Beschreibt nur Knöpfe. | **Eine Schicht entsteht durch Antippen einer freien Stelle. Seltenes steht unter „Mehr“.** |
| 189 | Über 24 h fragt es einmal nach; das Ende nennt dann den Tag (`kraefte:265-275`) | bleibt | Ungewöhnlich ist nicht falsch (SF3). |  |
| 190 | Zeilen springen nicht, während jemand arbeitet; Neues wartet, Entfallenes bleibt leer stehen (`kraefte:293-301`) | Baustein | MP2. | Baustein `Zeitplan` |
| 191 | Umgliedern ohne Ziehen in höchstens drei Schritten, Ziehen nur mit der Maus (`kraefte:315-318`) | neu gefasst | Der Weg ohne Ziehen bleibt Pflicht (BT4), das ⋮ davor nicht. | **Einheit antippen, „Verschieben“, Ziel antippen. Ziehen ist eine Abkürzung mit der Maus.** |
| 192 | Die Quittung steht zehn Minuten und verschiebt keine Karte; Rückgängig fragt bei fremder Änderung nicht, sondern sagt es (`kraefte:325-328`) | Baustein | SF1, MP1, MP2. | Baustein `Quittung` |
| 193 | Sperre nennt den Grund; endet eine Führung, steht es vorher da (`kraefte:329-333`) | bleibt | Folge vor der Tat (SF2). |  |
| 194 | Eine Einheit entlassen zeigt vorher die Folge aus dem Server, für alle Untereinheiten (`kraefte:333-338`) | bleibt | Betrifft viele Menschen auf einmal. |  |
| 195 | Tablet-Form: drei Fragen, 2,5 Spalten, Seitenmarke, zwei Schubladen (`kraefte:340-347, 348-351`) | neu gefasst | Alles Umwege um zu wenig Platz. | **Die Akte steht neben der Tafel, wenn beide lesbar bleiben, sonst ersetzt sie die Tafel. Schubladen gibt es nicht.** |
| 196 | Kein Ziehen bei Berührung, Griffe ab 48 px (`kraefte:347-348`) | bleibt | Mit Finger rollt man, man verschiebt nicht. |  |

Nicht berührt:

- Zeitachse: Ereignisse, Perioden, Berichtigen, Kopplung (`kraefte:12-68`)
- Kräfteverlauf: eine Rechnung (`kraefte:73-80`)
- Rücknahme eines Statuswechsels am Server (`kraefte:105-114`)
- Verbrauchsgut als Bewegung (`kraefte:116-125`)
- Ablösung: Rangfolge am Server, Modelle, Vererbung, Vorwarnzeit (`kraefte:127-135, 148-149, 152-158`)
- Herkunft des Beginns, was „geplant“ heißt, Stand der Ablöser (`kraefte:167-177, 179-193`)
- Vollzug, Verbleib, Besatzungswechsel (`kraefte:197-242`)
- Schichtplan: Prüfung und Wechsel rechnet der Server (`kraefte:244-255, 276-282`)
- Einlesen des Plans (`kraefte:303-313`)
- Umgliedern: Schreibwege (`kraefte:318-325`)

### Gekoppelte Geräte

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 197 | Einheit: Aufträge und Status auf zwei Seiten, Statusflächen aus dem Katalog (`geraet:54-57`) | neu gefasst | Der häufigste Griff liegt auf der zweiten Seite. | **Die Einheit hat eine Seite: oben der nächste Status als große Taste, darunter ihr Auftrag. „Sprechwunsch“ (5) und „Priorisierter Sprechwunsch“ (0) stehen immer offen daneben, wenn der Katalog sie führt. Alle übrigen Status stehen hinter „anderer Status“.** **(Gegenprüfung)** Wer Hilfe ruft, sucht nicht in einer Liste. |
| 198 | Ohne Netz sind Aufträge und Status gesperrt, der letzte Stand bleibt; RTW nur über Funk (`geraet:57-59, 69-71`) | bleibt | Ein nachgereichter Status von vorhin ist falsch (NW4). |  |
| 199 | Geräte bleiben still, nur das Handy der Einheit vibriert bei neuem Auftrag (`geraet:59-61, 89-93, 278-279`) | bleibt | SF6. **Der Regeltext ist hier veraltet:** Am Bereitstellungsraum gibt es inzwischen eine zweite Ausnahme mit Ton (Befund 2). |  |
| 200 | Kontakte: drei Ausgänge (`geraet:63-65`) | bleibt | Drei Griffe, fertig. |  |
| 201 | Eigene Hülle ohne Module, Benutzermenü und Suche (`geraet:86-89`) | bleibt | Das Gerät gehört einer Stelle, nicht einer Person (PD6). |  |
| 202 | Vorhandene Flächen statt eigener Seiten (`geraet:94-97`) | bleibt | Eine Bedienung für alle. |  |
| 203 | Endet die Kopplung, führt das Gerät auf „Kopplung beendet“, nie auf die Anmeldung (`geraet:98-101`) | neu gefasst | Der Weg stimmt, die Seite sagt zu wenig. | **„Kopplung beendet“ nennt Gerät und Uhrzeit und sagt, wie viele Einträge noch nicht übertragen sind.** |
| 204 | „Bestätigt von“ ohne Vorauswahl; Verlauf nennt Bestätiger und Gerät getrennt (`geraet:102-105, 109-112`) | bleibt | Wer es war, zählt vor Gericht (BE9). |  |
| 205 | Vorgemerktes aus früherer Kopplung ist sichtbar; Verwerfen fragt nach (`geraet:134-137`) | bleibt | Nichts geht still verloren (NW3, SF4). |  |
| 206 | Kopf immer mit Stelle, Gerät, Verbindung, Kopplungsende (`geraet:140-143`) | neu gefasst | Heute fehlt der Einsatzname (SF8); die Restzeit hilft acht Stunden lang niemandem. | **Der Kopf nennt Stelle, Einsatz, „ÜBUNG“, die Verbindung in Worten, die Uhr und offene Alarme, soweit das Gerät sie sehen darf (SF8, Gegenprüfung). Das Kopplungsende steht erst in der letzten Stunde dort, dann gelb.** |
| 207 | Navigation unten, Ziele ab 56 px, Fuß klebt darüber (`geraet:143-149`) | Baustein | HH6. Größen kommen aus der Handstufe. | Baustein `Gerätehülle` |
| 208 | Nach „Erfassen“ mit Seitenwechsel nennt ein Toast die Quittung (`geraet:149-150`) | neu gefasst | Was verschwindet, liest mit Handschuh niemand rechtzeitig. | **Die Quittung bleibt stehen, bis die nächste kommt.** |
| 209 | Größe folgt dem Gerät, Übungsband im Fluss; fehlt der Einsatzkopf, steht „Einsatzart nicht geladen“ (`geraet:150-154`) | Baustein | UE1. | Baustein `Gerätehülle` |
| 210 | Lagemonitor: kein Bildlauf, Zahlen ab 72 px, Text ab 28 px, keine Namen, Stand über 2 min auffällig, Menü nur nach 3 s, ein Teil fällt allein aus (`geraet:155-161, 213-214`) | bleibt | Aus fünf Metern lesbar und ohne Personen (LL11, PD5, SF13). |  |
| 211 | Lagemonitor: feste Kachelung (`geraet:155`) | fällt | Gleich große Kästen. Neu sind Sätze, Karte und wenige Zahlen (Paket 13). |  |
| 212 | Livebild: nur mit Schalter, stumm, ohne Alarm; Platz unter der Karte neben den Meldungen (`geraet:162-173`) | neu gefasst | Der Schalter schützt Menschen im Bild. Nur der Platz ändert sich. | **Ein Livebild steht nur, wenn die Einsatzleitung es einschaltet. Es ist stumm und nennt seinen Stand.** |
| 213 | Marken auf der Karte in Großschrift, lange Namen brechen um (`geraet:184-189`) | bleibt | Lesbar von hinten. |  |
| 214 | Überbelegt ist rot, sobald mehr Menschen als Plätze da sind (`geraet:189-190`) | neu gefasst | Meldet heute „8 von 5“, obwohl alle Plätze frei sind und acht warten. | **„Überbelegt“ heißt: mehr Menschen auf Plätzen als Plätze. Wartende sind ein eigener Satz.** |
| 215 | Kachel „Ablauf“ mit drei Punkten, ohne Alarm (`geraet:190-194`) | neu gefasst | Zeit gehört auf die Linie. | **Die nächsten drei Punkte stehen rechts auf der Zeitlinie.** |
| 216 | Alarmzeile nur mit Zahlen, Einheiten und Abschnitten; ein ausgeblendetes Modul fehlt ganz, ohne „—“ und ohne 0 (`geraet:194-208`) | bleibt | Kein Personenbezug im offenen Raum (PD5). |  |
| 217 | Ein Anstieg ist 60 s mit Farbe und Wort hervorgehoben, ohne Ton und Blinken (`geraet:210-212`) | neu gefasst | Farbe gehört der Lage, nicht der Neuigkeit. | **Ein Anstieg trägt 60 s lang „neu“ und einen hellen Rand.** |
| 218 | Ohne Kartengrafik läuft der Rest weiter (`geraet:214-216`) | bleibt | NW6. |  |
| 219 | Material: ein Knopf je Zeile, Zählseite mit Sammelregel, stehende Quittung (`geraet:227-231`) | Baustein | HH7, SF1. | Bausteine `Zählfläche`, `Quittung` |
| 220 | Entnehmen geht ohne Netz, der Gerätestatus nicht (`geraet:231-234`) | bleibt | Menge ist Zuwachs, Status überschreibt (NW2, NW4). |  |
| 221 | „knapp“ heißt höchstens 20 % Rest (`geraet:236`) | bleibt | Eine feste Schwelle, überall gleich. |  |
| 222 | „Nachschub melden“ und „Ausfall melden“ rechts im Kopf (`geraet:236-239`) | fällt | Der Platz ist jetzt unten beim Daumen. |  |
| 223 | Der Rückweg folgt der Herkunft (`geraet:258-260`) | Baustein | Man landet, wo man war. | Baustein `Gerätehülle` |
| 224 | „Eintreffen buchen“ als vollflächiger Dialog (`geraet:262-264`) | neu gefasst | Es ist eine Erfassung und war nie ein Fenster. | **„Wer ist da?“ ist eine ganze Fläche. Ein Tipp bucht, sie bleibt offen für den Nächsten.** |
| 225 | „Melden“ als Ziel der Navigation, Nachschub nur am Material (`geraet:279-286`) | neu gefasst | Melden ist eine Handlung, kein Ort. | **Melden ist auf jeder Seite eine Taste und öffnet sich von unten. Nur bei der Einheit bleibt es ein Ort.** |
| 226 | Umgeschriebener Wortlaut wird nie überschrieben (`geraet:286-289`) | bleibt | SF4. |  |
| 227 | Nach dem Senden steht wieder „Meldung“ (`geraet:290-293`) | bleibt | Eine stehengebliebene Lagemeldung ginge falsch hinaus. |  |
| 228 | „ohne Stelle (einsatzweit)“ ist eine eigene Wahl, kein Löschkreuz (`geraet:322-324`) | bleibt | Mit Handschuh trifft niemand ein kleines Kreuz (HH1). |  |

Nicht berührt:

- Schranke am Server, Bindung je Art (`geraet:9-27`)
- Abschnittsansicht: Bereich, Filter, Befehle (`geraet:28-44`)
- Einheitenansicht: Bereich, Rechte, Kopplung; Kontakte am Server (`geraet:45-54, 61-63, 65-69, 71-72`)
- Wann eine Ansicht verfügbar wird; Betreuungsstelle und ihr Druck (`geraet:73-85`)
- Bestätiger am Server; Stand auf der Platte; Bindung früherer Kopplungen (`geraet:105-109, 113-133, 137-139`)
- Name der Stelle aus der laufenden Abfrage (`geraet:143-145`)
- Lagemonitor: Datenwege, Freigaben, Live (`geraet:162-184, 208-213`)
- Material: Rechte und Routen (`geraet:217-227, 234-236`)
- Bereitstellungsraum: Rechte, Weitergeben, Eintreffen, Abruf bleibt bei der Führung (`geraet:240-277, 280-283`)
- Lagemeldung am Server; Verpflegungsgerät: Rechte, Zuschnitt, Empfänger (`geraet:293-322, 324-341`)
- Meldungsmodell: keine Korrektur am Gerät (`geraet:343-350`)

### Ohne Netz

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut oder Träger |
| --- | --- | --- | --- | --- |
| 229 | „nicht geladen“ ist nie leer; ohne Netz gesperrt, mit einem Wortlaut, bevor jemand tippt (`offline:69-74, 86-93, 331-339`) | Baustein | PD4, NW4. | Baustein `Angabe` |
| 230 | Ein angehaltener Abruf nennt den Grund; ein Anhang am Spiegel heißt „wird geholt“ (`offline:118-120, 499-503`) | Baustein | SF10. | Baustein `Teil` |
| 231 | „· offline“ entscheidet der Stand selbst, auch bei WLAN ohne Server (`offline:187-193`) | neu gefasst | Die Erkennung ist Gold wert (NW1). Der Zusatz an jeder Zahl nicht. | **Im Kopf steht ruhig „Ohne Netz seit 1432“, sobald der Server nicht antwortet. Zahlen tragen ihren Stand nur, wenn er alt ist.** |
| 232 | Vorgemerktes steht getrennt, zählt nicht mit und lässt sich nicht doppelt buchen; eine Ablehnung nennt die Sache (`offline:348-359, 385-398`) | Baustein | NW3. | Zustand „vorgemerkt“ |
| 233 | „Gelesen“ fällt sofort, auch ohne Netz, und springt nicht zurück (`offline:365-384`) | bleibt | Eine Zahl, die zurückspringt, untergräbt das Vertrauen. |  |
| 234 | Vorgemerkt nennt seinen Grund; Kopfknopf „n NICHT GESENDET“ (`offline:399-411`) | neu gefasst | Die Unterscheidung ist wichtig. Großbuchstaben und doppelte Anzeige sind es nicht. | **Vorgemerkt nennt den Grund: ohne Netz oder Fehler am Server. Im Kopf steht „3 nicht gesendet“ und führt zur Liste mit „Jetzt senden“.** **(Gegenprüfung)** „3 warten“ klingt nach drei wartenden Menschen; Paket G, Nr. 116, behält „nicht gesendet“. |
| 235 | Uhren und „jetzt“ laufen nach dem Server; geht das Gerät falsch, steht „Gerät +5 min“ (`offline:421-427, 434-440`) | Baustein | MP7. | Baustein `Zeit` |
| 236 | Am Spiegel heißt es „beantragt“, ohne Nummer und ohne Rückgängig; gesperrt mit „Spiegel von …“ (`offline:458-464, 474-487, 493-498`) | Baustein | NW7. | Zustand „beantragt“ |

Nicht berührt:

- Was ohne Netz auf der Platte liegt, gekürzt oder nicht (`offline:11-68, 75-85, 94-117, 121-144`)
- Speichern, Wiederherstellen, Löschen, Rechteentzug, Alter (`offline:145-186, 194-204`)
- Räumen nach einer Schwärzung und beim Abmelden (`offline:206-268`)
- Bindung an die Instanz (`offline:270-304`)
- Warteschlange: Ablauf, Kennungen, Erfassungszeit, Anruf (`offline:308-330, 340-347, 360-364, 428-433`)
- Zeitpunkt am Server, Uhren im Code, Tests (`offline:412-420, 441-449`)
- Anträge: Ablauf und Speicher (`offline:465-473, 488-492`)

## Wo das Streichen einen Einsatzgrund treffen kann

| Was fällt oder sich ändert | Gefahr | Bedingung, unter der es geht |
| --- | --- | --- |
| Rückfrage vor dem Ersetzen eines Abschnitts (`entwurf:67-76`) | eigener Text weg (SF4) | Übernommenes und eigener Text sind getrennte Blöcke |
| Rückfrage beim Verlassen eines Dokuments (`entwurf:12-13`) | Text zweier Schreibender überschreibt sich (MP1) | der Server vergleicht den Ausgangsstand; heute tut er es nicht (Befund 3) |
| Statusreiter, Spaltenfilter, Sichtungsboard (`personen:36-38, 194-197, 235-243`) | Ungesichtete fallen nicht auf | „offen“ steht immer vorn, Nullen bleiben sichtbar, ein Filter wird genannt und nie gemerkt |
| Rotes „Stornieren“ (`personen:83-88`) | Griff zur falschen Taste | feste Stelle unter „Beenden“, zweite Handlung mit Nummer und Name |
| Band „Unterbringung in Zahlen“ und Kennzahlen der Verpflegung (`betreuung:137-140, 244-251`) | „ohne Meldung“ wird zu 0 | `Zahl` kennt „ohne Meldung“, bevor das Band fällt |
| Ansicht „Ohne Schicht“ (`kraefte:158-164`) | eine Einheit fehlt still in der Ablösung (SF11) | beide Gruppen stehen immer im Plan, auch zugeklappt mit Zahl |
| Tablet-Form (`kraefte:340-351`) | Ziehen mit dem Finger kommt zurück | „kein Ziehen bei Berührung“ bleibt als eigener Satz und Test |
| Restzeit der Kopplung im Kopf (`geraet:140-143`) | Gerät fällt mitten in der Aufnahme aus | gelbe Warnung in der letzten Stunde, auch auf der Zählfläche |
| Fenster vor Ende der Anmeldung (`auth:101-107`) | niemand sieht die Hinweiszeile | die Zeile bleibt stehen, und danach unterbricht die App, statt abzumelden |
| Kacheln des Lagemonitors (`geraet:155, 189-190`) | Maße und Namensverbot gehen beim Umbau verloren | 72 px, 28 px, keine Namen und 2 Minuten bleiben Prüfungen |
| Telefonspalte und Vorschrift im Funkplan (`fernmeldewesen:30-44`) | eine Nummer fehlt still | die Nummer wandert unter die Stelle; der Druck bleibt wie heute |

## Befunde und Widersprüche

1. **Vorschau lädt die ganze Akte.** `command-palette:13-19` sagt „kein Detailfach“ und nennt als einzige Ausnahme den Lagebericht. `personen/PersonVorschau.tsx:33` ruft trotzdem das volle Detail ab, sobald jemand Pfeil rechts drückt. Dasselbe tut `personen/PersonDetailDrawer.tsx:24`, geöffnet aus dem Grundriss der Hilfsstelle (`pages/uhs/Grundriss.tsx:2282`). Jeder dieser Blicke schreibt eine Zeile ins Zugriffsprotokoll (`personen/personDetailQuery.ts`). Der Abruf ist bewusst ausgelöst, aber mehr als ein kurzer Blick braucht. Regeltext und Code passen heute nicht zusammen.
2. **Ton am Bereitstellungsraum.** `geraet:89-93, 278-279` nennt nur eine Ausnahme und sagt „ohne Ton“. Der Code beschreibt ausdrücklich eine zweite: Bei einem neuen Abruf vibriert das Tablet und spielt einen kurzen, stummschaltbaren Ton (`geraet/abrufHinweis.ts:20-48`, LLH-2277). Der Code ist also gewollt und jünger, der Regeltext veraltet. Offen ist nur, ob der Ton im neuen Entwurf bleibt. Ein Abruf verlangt eine Handlung, das spricht dafür.
3. **Lagevortrag ohne Vergleich.** Beim Speichern prüft `src/routes/vorlagendokument.rs:171-217` nur, ob der Entwurf offen ist, nicht, ob inzwischen jemand anderes geschrieben hat. Selbsttätiges Sichern je Abschnitt braucht vorher diese Prüfung am Server.
4. **Speichern beim Verlassen eines Felds.** `fernmeldewesen:64` verbietet es, Paket 12 sieht es für „Der Reihe nach eintragen“ vor. Vorschlag: Nur die Eingabetaste oder „Übernehmen“ übernimmt; in „Der Reihe nach eintragen“ springt die Eingabetaste gleich zur nächsten Lücke. Tab übernimmt nicht (Gegenprüfung): Tab ist der Weg durch die Seite, wer nur weitergeht, schriebe sonst Halbgetipptes.
5. **„Überbelegt“ mit freien Plätzen.** Der Monitor zählt alle Menschen einer Hilfsstelle gegen Plätze ohne Wartebereich (`crates/lifeline-fachmodule/src/lagemonitor.rs:850`, `geraet/lagemonitorFlaechen.ts:87-94`). Acht Wartende bei fünf freien Plätzen heißen „8/5“. Für die neue Aussage braucht es eine Zahl der belegten Plätze vom Server.
6. **„Nicht verpflegt“.** `betreuung:224-226` verbietet das Wort. Paket 06 schreibt „Noch nichts bekommen“. Gemeint ist „Ohne Ausgabe“; dieses Wort bleibt.
7. **Vorgaben der Ablösung.** `kraefte:146-149` erlaubt sie nur in den Einstellungen, Paket 06 auch am Strich im Plan. Das geht nur, wenn beide dieselbe Stelle öffnen.

## Die neuen Regeln dieses Pakets

Was schon in den Paketen A bis E steht (Farbe, Größen, eine helle Taste, Rückgängig, Entwurf bleibt), fehlt hier absichtlich.

1. **Personenakte:** Suche, Seitenblick und Vorschau zeigen nur, was die Liste schon hat. Die Akte lädt erst „Akte öffnen“.
2. **Eingeben:** Ein Feld übernimmt mit Taste oder Eingabetaste, nie mit Tab, nie durch einen Klick daneben (Gegenprüfung). Fremder Wert, Sperrgrund und Ablehnung stehen am Feld.
3. **Quittung:** Sie steht am Ding, mit „Rückgängig“, solange der Server es annimmt (bei Statuswechseln zehn Minuten, Gegenprüfung), und verschiebt nichts.
4. **Rot:** Auch „Stornieren“ und „Leeren“ sind nicht rot. Die zweite Handlung nennt Ding und Folge.
5. **Fehlendes:** farblos, mit dem Wort „fehlt“ und gestrichelter Kante. Jede Lücke zählt genau einmal. Gelb nur, wenn sie jetzt schadet.
6. **Vier Zustände, vier Wörter:** vorgemerkt, beantragt, nicht geladen, gesperrt. Keiner zählt in einer Zahl mit, jeder nennt seinen Grund.
7. **Zahlen:** „ohne Meldung“ ist nicht 0, „unvollständig“ ist nicht „keine“. Zwischen zwei Meldungen wird nichts erfunden.
8. **Niemand fehlt still:** Was in keine Gruppe passt, steht als eigene Gruppe da. Ausgeblendetes steht mit Zahl und „Zeigen“ am Ende.
9. **Zählen:** Alle Tasten ab 72 px, unten im Bild. Der Zustand steht in Worten. Ein Wechsel des Ziels bucht vorher ab.
10. **Dokument:** Der Text ist beim Schreiben schon das Blatt und sichert sich selbst. Übernommenes und Vorgeschlagenes stehen als Block mit Quelle und Uhrzeit.
11. **Druck:** Die Taste nennt Ding und Menge. Das Blatt ist vollständig oder entsteht nicht, ist schwarzweiß lesbar und nennt Einsatz, Stand, Umfang und „ÜBUNG“. Gesundheitsangaben nur auf Wunsch.
12. **Gerät:** Der Kopf nennt Stelle, Einsatz, „ÜBUNG“, Verbindung, Uhr und Alarme (Gegenprüfung). Die Haupttaste liegt unten. Es bleibt still, außer jemand muss sofort handeln (neuer Auftrag, neuer Abruf), und sieht nur die eigene Stelle.
13. **Anzeige:** Sätze zuerst, Zahlen ab 72 px, Text ab 28 px, keine Namen. Ein Stand über zwei Minuten fällt auf.
14. **Verschieben:** Antippen, „Verschieben“, Ziel antippen. Ziehen nur mit der Maus.
15. **Anmeldung:** Endet sie, wird die Seite verdeckt und unterbrochen. Eingegebenes bleibt, außer es meldet sich jemand anderes an.

## Nicht geprüft

- Kein Bild angesehen, keine App gestartet, kein Test gelaufen. Die Urteile stützen sich auf den Regeltext, die Entwürfe der Ansichten und die genannten Codestellen.
- Die Pakete 01, 09, 10 und 14 nur durchsucht, nicht ganz gelesen; 02, 03, 11, 12 und 15 in Teilen.
- Ob jede „nicht berührt“-Regel heute noch zum Code passt.
- Ob Verweise aus Codekommentaren auf die geänderten Abschnitte zeigen. Vor einer Umsetzung danach suchen.
