# Regeln, Paket B: Bausteinwahl und UI-Form-Leitlinie

Entwurf vom 23.12.2026, nichts davon gilt schon. Geprüft: `frontend/AGENTS.md`, Zeile 488 bis 887, Regel für Regel.

`F:570` heißt `frontend/AGENTS.md:570`. `(×3)` heißt: drei Einzelregeln in einer Zeile. Kürzel wie MP2 oder SF4 stehen in den Bedingungen dieses Durchgangs, „Paket 05“ meint `ansichten/05-…`. Pfade ohne Präfix liegen unter `frontend/src/`.

## Ergebnis

| Geprüft | Bleibt | Neu gefasst | Wandert in einen Baustein | Fällt | Nicht berührt |
| --- | --- | --- | --- | --- | --- |
| 187 Regeln in 134 Zeilen | 30 | 61 | 52 | 35 | 9 |

- Aus 47 KB Regeltext werden 21 kurze Regeln am Ende dieser Datei. Fachregeln, die bleiben, ziehen zu ihrem Modul.
- 87 Regeln muss niemand mehr lesen: 52 erzwingt **ein Baustein**, der Einsatzgrund bleibt dabei. 35 schützten nur die alte Gestaltung, antd oder standen doppelt.
- Vier alte Regeln waren selbst ein Risiko: Pfeiltasten schreiben den Lagezustand ins ETB (Nr. 95), Ungesehenes in der Gefahrenmatrix sieht aus wie „keine Gefahr“ (Nr. 98), Listen rücken unter dem Finger nach (Nr. 85), feste Statusknöpfe überschreiben fremde Werte still (Nr. 62). Diese vier lohnen auch ohne neues Design.

**Urteile.** „Bleibt“: der Inhalt gilt weiter und jemand muss ihn kennen. „Neu gefasst“: neuer Wortlaut rechts. „Wandert in einen Baustein“: der Inhalt gilt weiter, aber niemand muss ihn lesen. „Fällt“: nur alte Gestaltung, Umweg um antd, doppelt oder überholt. „Nicht berührt“: Wegweiser zu anderen Dateien.

## Jede Regel einzeln

### 1 Bausteinwahl: Einleitung und Rahmen

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 1. Erste Frage: Welcher Baustein trägt den Bedarf? 60 Zeilen Antwort, F:490-498 | neu gefasst | Die Tabelle muss man lesen, bevor man eine Seite baut; eine Form, die ihre Bausteine mitbringt, nicht. | Eine Seite wählt für jeden Teil eine **Form**. Die Form bringt ihre Bausteine mit. Ein eigenes Layout gibt es nicht. |
| 2. Tabelle und Karten im Design System deckungsgleich, F:493-495 | wandert in einen Baustein | Reines Werkzeug. Die Übersicht kann aus dem Ordner der Bausteine erzeugt werden, dann gibt es nichts abzugleichen. | — |
| 3. Seite: `EinsatzSeite` oder `AdminPage` mit Kopf, F:499-500 | wandert in einen Baustein | Titel, Module, „Mehr“ und Haupttaste sind feste Plätze. `Seite` nimmt genau eine Haupttaste an und keine eigene Kopfzeile. | — |
| 4. Zusammengehöriges in `Paneel`, F:501 | fällt | Schützt nur die alte Gestaltung. Neun Arten von Paneel liegen in `components/instrument/`; Überschrift und Abstand trennen auch. | — |
| 5. Lagebild aus dem Dashboard-Baukasten, F:502 | fällt | Raster aus gleichen Kästen. Ersatz sind Stränge auf einer Zeitachse (Paket 11). „Eine Zahl, eine Quelle“ (MP6) steht in Paket Gestaltungssprache. | — |
| 6. Kopfaktion mit wechselndem Wortlaut hält ihre Breite, F:503 | wandert in einen Baustein | Nichts springt unter dem Finger (MP2). Das kann die Taste selbst: Platz des längsten Worts. | — |
| 7. Übung über Band und Marke, F:504 | wandert in einen Baustein | UE1 bleibt voll. Kopf, Druckkopf und das Ding „Einsatz“ tragen „ÜBUNG“ selbst; wer einen Einsatz zeigt, kann es nicht vergessen. | — |
| 8. Navigation: Rail, Modulpanel, Drawer, F:505 | fällt | Ersetzt durch Bereiche im Kopf, am Handy unten (Paket 15). Kein Einsatzgrund hängt an der Spalte. | — |

### 2 Bausteinwahl: Darstellen

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 9. Angaben in `Datenraster`, F:507 | wandert in einen Baustein | Aufgabe der Akte: Etikett, Wert, Unterkante bei änderbar. | — |
| 10. Nebenangaben in `MetaZeile`, F:508 | fällt | Ketten mit Mittelpunkt sind verboten. Die zweite Zeile eines Dings zeigt höchstens zwei Angaben, den Rest die Akte. | — |
| 11. `Textstufe`, `Stapel`, `Knopfreihe` (×3), F:509-511 | wandert in einen Baustein | Schrift, Abstand und Tastenabstand (HH2) kommen aus der Form. Eine Seite setzt weder Größe noch Lücke. | — |
| 12. Führende Zahl `Kennzahl`, Band einklappbar `KlappBand` (×2), F:512-513 | neu gefasst | Gleich große Kästen sagen nicht, was wichtig ist; was man einklappt, wurde nicht gebraucht. | Eine Zahl steht mit Wort und Maßstab („8 von 5 Plätzen“). **(Gegenprüfung)** Uhrzeit nur, wenn der Stand alt oder ohne Netz ist oder aus einer Meldung stammt (Paket D, Nr. 33). Über einer Liste filtert sie auf Druck. |
| 13. „Welcher von diesen?“ heißt Tabelle, F:514 | wandert in einen Baustein | Siehe „Die Liste ist die zweite Frage“ in Abschnitt 9. Der Baustein `Liste` entscheidet nach Frage und Platz. | — |
| 14. `Status` und bedienbare `StatusWahl` (×2), F:515-516 | wandert in einen Baustein | Ein Baustein `Stand`: ohne Handlung reine Angabe, mit Handlung bekommt er die Unterkante. | — |
| 15. Kennzeichnung ohne Zustand als `Marke`, nie rohes `Tag`, F:517 | fällt | „ad-hoc“, Rolle oder Typ sind Wörter in der Zeile. Ein Kästchen darum ist nur Schmuck. | — |
| 16. Sichtung nur als `SichtungsTag`, F:518 | wandert in einen Baustein | FS1, FS2. Baustein `SK`, Form siehe Abschnitt 11. | — |
| 17. Zeit über `zeitDarstellung.ts` und `dauer.ts`, F:519 | wandert in einen Baustein | FS5, FS6, MP7. `Zeit` ist der einzige Weg, eine Zeit zu zeigen; eine Formatfunktion wird nicht ausgeführt. | — |
| 18. Diagramm-Baukasten, Wasserfall, Bilanz (×3), F:520-522 | neu gefasst | Heute hat jedes Bild seine eigene Zeitachse, in neun Ansichten (Paket 11, Ansicht 6). | Sechs Bildarten: Maß, Anteil, Verlauf, Säulen, Spur, Zerlegung. Alle auf der Achse der Zeitlinie, war durchgezogen, kommt gestrichelt, mit einem Satz darüber. |
| 19. Fachbausteine: Verbindungen, taktisches Zeichen, Körperschema (×3), F:523-525 | bleibt | Fachwerkzeuge (FS4, HH1). Sie bleiben und werden aus den Grundteilen gebaut. | — |
| 20. Großbild: `GrossKennzahl`, `GrossZeile`, F:526 | neu gefasst | Zweite Bausteine für dieselben Dinge zeigen irgendwann zweierlei (UHS „frei“ und „überbelegt“, Befund in `seite.js`). | Der Monitor zeigt dieselben Dinge in der Größe **Anzeige**: Zahl ≥ 72 px, Text ≥ 28 px, ohne Tasten, rollt nicht (LL11). **(Gegenprüfung)** Er zeigt nie Personen: keine Namen, keine Kennungen, keine Meldungstexte, auch nicht in der Antwort des Servers (PD5). „Dieselben Dinge“ heißt dieselbe Zahl, nicht derselbe Inhalt. |

### 3 Bausteinwahl: Rückmeldung

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 21. Laden, leer, Fehler; `SeitenAnfang` für leere Listen (×2), F:528-529 | neu gefasst | SF10 bleibt. Fünf eigene Flächen sagen dasselbe in fünf Gestalten (Paket 15, Ansicht 12). | Ein Zustand ist eine Zeile am Ort der Sache: Zeichen, Satz, höchstens eine Taste. Unbekannt ist „—“, nie 0. |
| 22. Hinweis über `RechteHinweis`, `WarnstufenHinweis`, `Alert`, F:530 | neu gefasst | Gefärbte Kästen für Nebensachen verbrauchen die Farbe, die der Lage gehört. | Ein Hinweis ist ein Satz. Farbe trägt er nur, wenn er Lage ist. Rechte stehen einmal oben: „Nur lesen“ und welches Recht fehlt; Sperrgründe an der Taste. **(Gegenprüfung)** „Du liest mit“ verschweigt den Grund und spricht an (Paket C, Nr. 9, Paket D, Nr. 73). |
| 23. Gleichartige Meldungen als `Sammelbanner`, F:531 | wandert in einen Baustein | MP2. „3 neue zeigen“ gehört zu jeder `Liste`, `Tafel` und jedem `Zeitplan`. | — |
| 24. `AlarmZeile`, `AlarmZone`, Eingangsband (×3), F:532-534 | neu gefasst | Fünf Orte für eine Sache; das Blatt sagte „Keine Eingänge“, während es brannte (Paket 15, Ansicht 5). | Alarm hat einen Ort: das Wort im Kopf und eine Zeile darunter, am Handy die Zeile unten über der Leiste (HH6, Paket A, Nr. 76). **(Gegenprüfung)** Einzeln „gesehen“, nie gesammelt. Er verdeckt nichts. Ein Eingang ist kein Alarm. |

### 4 Bausteinwahl: Eingabe

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 25. Knopf über antd mit Farben aus `antdKnopf`, F:536 | wandert in einen Baustein | `Taste` hat zwei Gestalten: Haupttaste und Taste. Es gibt keine Farbe, die man angeben könnte. | — |
| 26. Gesperrt mit Grund, F:537 | wandert in einen Baustein | BT6, HH3. `Taste`, `Angabe` und `Wahl` nehmen `gesperrt` nur als Text an, nicht als Ja/Nein. Ohne Grund lässt es sich nicht übersetzen. | — |
| 27. `Feld` mit Breite, `FeldFehler`; `ZeitpunktEingabe` (×2), F:538-539 | wandert in einen Baustein | BT8, BE5, SF4. Ein Feld trägt Etikett, Fehler und Eingabesperre; die Zeit ist eine Art davon. | — |
| 28. `Ortsfeld`, `StammdatenFeld`, `SichtungsWahl` (×3), F:540-541, F:543 | bleibt | TE10 und PD3 (Ort), kein Raten (Stammdaten), FS3 (Sichtung) stecken schon im Baustein. Nur das Aussehen wechselt. | — |
| 29. `Geheimfeld`: setzen, nie lesen, Wert nie im Cache, F:542 | bleibt | Schutz von Zugangsdaten, kein Aussehen. | — |
| 30. Formularseite aus `Formularpaneel` mit Speicherleiste, F:544 | neu gefasst | Vorgaben und Einstellungen werden je Angabe übernommen (Pakete 03, 14). **(Gegenprüfung)** „Fällt“ war zu früh: Der Server nimmt Einstellungen heute nur als Vollersatz (F:1777-1781). Einzeln übernommen, überschriebe die eine Person still die andere (MP1). | Die Speicherleiste bleibt auf jeder Seite, bis deren Server einzelne Angaben mit Altwert annimmt (Paket D, Nr. 79 bis 81). Erst dann fällt sie. Lange Aufnahmen sind eine `Erfassung`. |
| 31. Gegliedertes Dokument über `DokumentEntwurf`, F:545 | wandert in einen Baustein | Wird zur Form **Dokument**. Verlustschutz und Freigabe bleiben (SF4, BE10). | — |

### 5 Bausteinwahl: Umschalten

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 32. Fläche umschalten, Status bis 5 Werte, kurze Wahl im Formular, Wahl mit Erklärung, viele Werte, Zweizustand (×6), F:547, F:549, F:551-554 | wandert in einen Baustein | Sechs Wege für eine Tätigkeit. `Wahl` nimmt die Werte und wählt selbst: Flächen nebeneinander, untereinander oder Suchliste. Rolle für Vorleser folgt daraus, ob sie eine Fläche steuert (BT1). | — |
| 33. Führt ein Reiter auf eine andere Seite, wählt erst Enter, F:547 | neu gefasst | Der Kern trägt weiter als die alte Regel, siehe Lagezustand in Abschnitt 11. | Was die Seite wechselt, ist ein Verweis. Was speichert, tut es nie durch eine Pfeiltaste. |
| 34. Dokumentreiter mit antd `Tabs` für ETB-Entwürfe, F:548 | fällt | Das Tagebuch legt Entwürfe beiseite statt Reiter zu führen (Paket 02). BE6 hält der Entwurfsspeicher, nicht der Reiter. | — |
| 35. Höchstens eine Leiste je Ebene, F:549 | wandert in einen Baustein | Die Formen Bestand und Strom haben genau einen Platz dafür: die Fragenleiste. | — |
| 36. Weitere Einschränkung als Auswahlfeld daneben, F:550 | neu gefasst | Gesetzte Filter verstecken Patienten, wenn sie nicht dastehen (SF14). | Ein Suchfeld nimmt Text und Filter. Gesetztes steht als löschbares Wort im Feld, Ausgeblendetes wird gezählt. |
| 37. antds `Segmented` nie, F:555 | fällt | Aufgegangen in einer Sperre für alles: Seiten importieren nichts aus antd. | — |

### 6 Bausteinwahl: Bearbeiten

Die Zeilen 556 bis 564 verweisen auf Abschnitt 7 bis 9. Hier zählt nur die Wahl des Bausteins.

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 38. Einzelwert: `InlineAngabe`, `BemerkungZelle`, F:557 | wandert in einen Baustein | Wird `Angabe`, siehe Abschnitt 8. | — |
| 39. Mehrere Werte: `BearbeitbaresPaneel`, zwei Betriebsarten (×2), F:558-559 | neu gefasst | Der Wechsel einer ganzen Ansicht in ein Formular verdeckt, was man gerade las. | Werte, die nur zusammen stimmen, sind eine **Angabengruppe** mit einem „Übernehmen“ (Verbleib, Zeitfenster, Maße). |
| 40. Anlegen im `ErfassungsModal`, Serie in der `Schnellerfassungszeile` (×2), F:560-561 | neu gefasst | Der Dialog verdeckt die Liste, in der man nachsehen müsste; er steht heute in 130 Dateien. | Angelegt wird in einer **Erfassung** neben oder über der Liste, am Handy als ganze Fläche. Serie ist ein Zustand davon. |
| 41. Blockierende Aktion als Modal; Unumkehrbares als rote `Popconfirm` (×2), F:562-563 | neu gefasst | SF2 bleibt, das Rot fällt: Rot bedient nichts (LL6). | **Rückfrage** nur vor Unumkehrbarem. Sie nennt die Sache, die Folge und trägt das Verb auf der Taste. Nicht rot, Vorfokus auf dem Rückweg. |
| 42. Nur ansehen im Drawer, F:564 | fällt | Einzelheiten stehen in der Akte daneben. Bei Personen ersetzt der Seitenblick den Drawer (PD1). | — |

### 7 Form nach Umfang und die Ausnahmen für Drawer

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 43. Vollseite ab etwa 5 Feldern, Modal bis etwa 3 (×2), F:570-572 | fällt | Die Zahl der Felder sagt nichts über die Aufgabe. Es bleiben SF4 und MP1, beide im Baustein. | — |
| 44. Zusatz inline oder als Aufklapper, F:572 | neu gefasst | Aufgeklappte Einzelheiten schieben die Zeilen darunter weg (Paket 05). | In der Zeile klappt nur der nächste Schritt auf. Einzelheiten stehen in der Akte. |
| 45. Drawer nur zum Ansehen, nie zum Anlegen, höchstens 480 px (×2), F:573-574 | fällt | Nicht mehr nötig und nicht vollständig: Diese Stelle nennt drei Ausnahmen, fünf weitere Drawer stehen in `EingaengeKnopf`, `ListenzugriffeDrawer`, `EingabeAmOrt` (Eingabe, im Fernmeldewesen eigens erlaubt), `useFassungAmPlan`, `OfflineRecoveryDrawer`. | — |
| 46. Ausnahme 1: Navigations-Drawer, F:575-577 | fällt | Entfällt mit der Seitenspalte. | — |
| 47. Ausnahme 2: Hilfe als Leiste mit 480 px, F:578-581 | neu gefasst | Die Leiste liegt über der Schreibzeile (Paket 15, Ansicht 9). | Hilfe steht wie eine Akte **neben** dem Inhalt und verdrängt ihn. Fehlt der Platz, nimmt sie die Fläche, mit Rückweg. |
| 48. Ausnahme 3: Seitenblätter am Tablet, F:582-585 | fällt | Eine Akte, die sich nach ihrem Platz richtet, braucht keine Tablet-Sonderform. | — |
| 49. Liste mit Detail: wann, F:586-589, F:593-594 | neu gefasst | Heute zwei Aufrufer und zwei ältere Einzelbauten. Es ist die häufigste Form. | Bestand und Tafel haben immer eine **Akte** daneben. Sie öffnet auf Wahl und behält Platz und Rollstand der Liste. |
| 50. Ab `lg` daneben, darunter aufgeklappt und in den Blick geholt (×2), F:589-591 | neu gefasst | Feste Stufe statt Platz. Das Nachrollen war ein Ausgleich dafür. | Die Akte steht daneben, solange die Liste lesbar bleibt. Sonst ersetzt sie die Liste, mit Rückweg an dieselbe Stelle. |
| 51. Handlungen nur im Detail, nie an der Karte, F:591-592 | neu gefasst | Kostet bei jeder Quittung einen Griff. | Eine Zeile trägt höchstens **eine** Taste, den nächsten Schritt. Alles andere steht in der Akte. |
| 52. Gewählt ist Fläche ohne Linie, F:592 | wandert in einen Baustein | LL3, LL4: Die Zeile zeigt „gewählt“ selbst, mit Fläche und Kante links. | — |

### 8 Bearbeiten in der Ansicht

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 53. Punkt 1: Bestehendes wird in seiner Ansicht bearbeitet, F:599-603 | neu gefasst | Kern bleibt und wird strenger; die Ausnahme für kurze Modale fällt. | Geändert wird an der Sache. Kein Formular ersetzt oder verdeckt, was man ändert. |
| 54. Punkt 2: drei Stufen Einzelwert, Paneel, ganze Ansicht, F:604-611 | neu gefasst | Zwei genügen, siehe Angabengruppe. | Eine **Wahl** wirkt sofort und lässt sich zurücknehmen. Benachrichtigt sie andere (Sichtung, Gefahr „akut“), braucht sie zwei Griffe. **Text und Zahl** gelten mit „Übernehmen“. Bloßes Verlassen speichert nie. |
| 55. Punkt 3: höchstens eine offene Bearbeitung, alles andere gesperrt, F:612-617 | neu gefasst | Schützt vor Verlust (SF4), hält aber auf, wenn ein Funkspruch dazwischenkommt. | Offen ist eine Angabe zur Zeit, gesperrt wird keine. Öffnet man eine zweite, bleibt die erste als Entwurf stehen, und die Akte nennt sie („Führer nicht übernommen“). Wer die Seite verlässt, wird gefragt. An einer Person hält der Entwurf die Akte fest und liegt nie auf dem Gerät. |
| 56. Punkt 3: Sperrgrund bei Listen einmal in der Werkzeugzeile, F:617-620 | fällt | Mit der Sperre fällt ihr Grund. | — |
| 57. Punkt 4: nur geänderte Felder senden; Altwert mitschicken (×2), F:621-625 | wandert in einen Baustein | MP1. `Angabe` sendet immer Altwert und Neuwert, einen Weg ohne Altwert gibt es nicht. Braucht am Server je Feld den Vergleich. | — |
| 58. Punkt 4: Rückfrage bei fremder Änderung, mit Wert, Person, Zeit (×2), F:625-631 | neu gefasst | MP1. Inhalt bleibt, das Fenster fällt. | Beide Werte stehen am Feld: „inzwischen 104, S2, 1851“. Tasten: „Meinen Wert setzen“, „Anderen behalten“. Die Eingabe bleibt stehen. |
| 59. Punkt 4: nur der Sperrkonflikt fragt, andere 409 stehen als Grund da, F:626-628 | wandert in einen Baustein | Unterscheidung bleibt nötig (SF5), gehört in den Schreibweg der `Angabe`. | — |
| 60. Punkt 4: Änderungsvermerk leise an der Zeile, F:631-633 | wandert in einen Baustein | Wer, wann: `Angabe` zeigt es auf Wunsch, in der Akte auf der Zeitlinie. | — |
| 61. Punkt 4: Ziehen, Platzieren, Umhängen mit Altwert, F:633-636 | bleibt | MP1 nennt genau diese Wege. Gilt neu auch für „antippen, Ziel antippen“. | — |
| 62. Punkt 4: Knöpfe mit festem Wert ohne Altwert, F:636-637 | neu gefasst | So überschreibt „Status 4“ still den Status, den gerade jemand anderes setzte. | Auch ein fester Wert geht mit Altwert. Passt er nicht, fragt die Taste: „Inzwischen 7, S2, 1916. Trotzdem 4?“ Sonst wirkt sie sofort. |
| 63. Punkt 5: Prüffehler am Feld, Ablehnung am Ort, F:638-639 | wandert in einen Baustein | SF5, BT8. Teil von `Angabe`, `Feld`, `Erfassung`. | — |
| 64. Punkt 5: Enter speichert, Escape bricht ab, Fokus hin und zurück, F:639-641 | neu gefasst | BT5: Esc verwirft nie still Getipptes. „Bricht ab“ tut genau das. | Enter übernimmt eine Zeile. Esc schließt; geänderter Text bleibt als Entwurf stehen. Der Fokus kehrt an die Angabe zurück. |
| 65. Punkt 6: jede Detailansicht hat eine Adresse, F:642 | bleibt | TE7. Jede Akte ist verlinkbar; ohne Namen in der Adresse (PD2). | — |
| 66. Punkt 7: nach dem Anlegen in die neue Ansicht, F:643-644 | neu gefasst | Kern bleibt, in Serie stört er. | Nach dem Anlegen öffnet die Akte des Neuen. In Serie leert sich die Erfassung, das Neue erscheint in der Liste. |
| 67. Kein Modul baut einen zweiten Baustein dafür, F:646 | wandert in einen Baustein | Prüft eine Import-Sperre, kein Satz. | — |
| 68. Welche Seiten noch umzustellen sind, F:646-648 | fällt | Arbeitsstand, keine Regel. Gehört an die Aufgabe. | — |

### 9 Ort von „Bearbeiten“, Anlegen, Tabelle oder Liste

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 69. „Bearbeiten“ im Paneelkopf, im Kopf oder im ⋮, F:650-652 | fällt | Es gibt keine Taste „Bearbeiten“ mehr. Was sich ändern lässt, hat eine Unterkante. | — |
| 70. Anlegen im Dialog, eigene Seite nur bei Ablauf, kein Drawer (×3), F:652-655 | fällt | Ersetzt durch die Form **Erfassung** (Abschnitt 6). | — |
| 71. Jeder Einstieg öffnet dieselbe Erfassung, F:655-656 | bleibt | Ein Vorgang, ein Weg. Zwei Masken für dasselbe laufen auseinander (Betroffene heute vier, Paket 07). | — |
| 72. Eingeklappte Formulare über der Liste: Nachforderung, Meldung, Erinnerung, F:656-658 | fällt | Alle drei bekommen eigene Entwürfe (Pakete 05, 12, 01). | — |
| 73. „Die Liste ist die zweite Frage“, F:660-662 | neu gefasst | Gute Regel, falsches Ergebnis: Sie ordnet Bausteine zu, nicht Aufgaben. | Vergleichen heißt Spalten mit stehendem Kopf und fester Kennung. Abarbeiten heißt Zeilen mit nächstem Schritt. Verteilen heißt Tafel. |
| 74. Karten unter `md` nur begründet; keine Katalogtabelle wird Karten (×2), F:663-664 | neu gefasst | Zwei Wege zwingen zum Begründen. Am Handy darf nichts quer rollen müssen, um zu handeln (HH8). | Wird es eng, bricht die Zeile um, in fester Reihenfolge. Kennung, Stand und Taste stehen immer vorn. Was nicht mehr passt, nennt die Zeile („2 weitere Angaben“) und zeigt die Akte. |
| 75. Kein Schalter Tabelle oder Karte; Überblick nach einer Achse erlaubt (×2), F:666-671 | neu gefasst | Kern bleibt. Die neuen Entwürfe haben Umschalter (Liste/Karte, Tafel/Plan), die der alte Wortlaut nicht trägt. | Umschalten lässt sich nur, was eine **andere Frage** beantwortet: nach Ort, Zeit oder Gliederung. Nie dieselbe Liste in zwei Gestalten. |

### 10 FMS, Organigramm, Zufluss, Tabellentechnik

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 76. FMS-Tableau als eigene Ansicht, F:672-673 | fällt | Liste und Tableau werden eine Seite (Paket 05). `?ansicht=tableau` leitet um (TE7). | — |
| 77. Eine Kachel, ein Bedienziel; Rufname 22 px, Kachel ab 240 px (×2), F:673-676 | neu gefasst | Heute heißen zwei Rettungswagen gleich, weil die Nummer abgeschnitten ist (`bilder/heute-fms.png`). | Die unterscheidende Kennung steht vorn und wird nie gekürzt. Die Statusziffer ist die Taste, der Name öffnet die Akte. |
| 78. Reihenfolge Abschnitt, Einheit, Rufname, nie Status, F:676 | bleibt | MP2: Beim Setzen springt nichts. Gilt neu für jede Liste, in der man Stände setzt. | — |
| 79. Geerbter Abschnitt; Ziffer mit doppelter Belegung setzt nichts (×2), F:676-679 | bleibt | Eine Quelle (MP6) und kein Raten. Gehört nach `kraefte/AGENTS.md`. | — |
| 80. Organigramm als eigene Ansicht, F:680-682 | fällt | Gliederung und Organigramm werden ein Bild, das man bearbeitet (Paket 03). | — |
| 81. Gliederung nur aus `buildFuehrungsorganisation`; Stärke, Einsatzleiter und Stab je aus einer Quelle (×3), F:682-688 | bleibt | MP6. Gehört nach `fuehrung/AGENTS.md`. | — |
| 82. Ein Baumgerüst, keine Graph-Bibliothek, F:688-691 | wandert in einen Baustein | Aufgabe der `Tafel` in der Ordnung Baum, mit Druck. Passt es nicht nebeneinander, bricht es um (HH8). | — |
| 83. Live-Zufluss nur über die Schleuse des Gerüsts, F:691-696 | wandert in einen Baustein | MP2. Die Schleuse sitzt in `Liste`, `Tafel` und `Zeitplan`, nicht in der Seite. | — |
| 84. `Datensicht` bricht fest bei `md`, F:697 | fällt | Bausteine richten sich nach ihrem Behälter. | — |
| 85. Entfallenes: im Baum bleibt der Platz, in der Liste rückt sofort nach, F:695, F:700-701 | neu gefasst | Zwei Antworten auf dieselbe Gefahr. In der Liste rückt genau dann die falsche Zeile unter den Finger (MP2). | Unter Zeiger, Fokus oder offenem Menü bleibt der Platz eines entfallenen Eintrags leer stehen, überall. Neues wartet mit Zahl. |
| 86. Fokus oder Zeiger hält; offenes Menü hält; `zufluss="sofort"` nur ohne Bedienziel (×3), F:698-705 | wandert in einen Baustein | MP2. Der Baustein kennt seine Ziele und offenen Menüs selbst; die Seite meldet nichts mehr an. | — |
| 87. Wächst darüber eine Fläche, hält sie mit, F:705-708 | wandert in einen Baustein | MP2. Die Form hält als Ganzes, nicht jede Fläche für sich. | — |
| 88. Geblätterte Liste: Suche, Filter, Sortierung beim Server, Zahlen aus `…/kennzahlen` (×3), F:709-714 | wandert in einen Baustein | SF14, MP6: Suche und Zahl gelten für alle Einträge, nie nur für die geladenen. `Liste` zeigt „200 von 1.140“. | — |
| 89. `naechste_lagebesprechung_at`: Schnellwahl, geschrieben nur im Modul, F:715-717 | fällt | Fachregel am falschen Ort und doppelt: steht in `lagebesprechung/AGENTS.md`, „Ein Termin, ein Schreibweg“. | — |
| 90. Fließende Spalte, `scroll.x`, `tableLayout`, F:718-723 | fällt | Umweg um antds Tabelle. Bleibt als Eigenschaft der `Liste`: Text bricht um, statt abgeschnitten zu werden. | — |
| 91. Verweise: ETB; Anhänge beim Server (×2), F:725-728 | nicht berührt | Wegweiser, keine Gestaltungsregel. | — |

### 11 Farbachsen: Fachliches

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 92. Personenstatus neutral, „vermisst“ gelb; Personenstatus und Sichtung unabhängig (×2), F:732-733, F:778-779 | neu gefasst | Sichtung ist die einzige Farbe an der Person (FS2). Die Unabhängigkeit bleibt. | Der Personenstatus ist ein Wort ohne Farbe. Gelb trägt die offene **Handlung** („Abgleich zu R-004 offen“), nicht der Mensch. |
| 93. Schadenstatus mit Blau für „übergeben“; Ausmaß (×2), F:733-734 | neu gefasst | Blau als Zustand fällt mit der Bedienfarbe. | Ausmaß: „groß“ gelb, „katastrophal“ rot, beides nur, solange der Schaden offen ist. Status als Wort (Paket 09). |
| 94. Lagezustand mit Grün, Gelb, Rot; nicht beurteilt ist ein leeres Feld, F:735-736 | neu gefasst | Grün ist Farbe für nichts; ein leeres Feld sieht aus wie Entwarnung (SF11). | „angespannt“ gelb, „kritisch“ rot, „planmäßig“ ohne Farbe, „nicht beurteilt“ immer als Wort. |
| 95. Jede Wahl speichert sofort, auch per Pfeiltaste, F:736-738 | neu gefasst | Jeder Wechsel schreibt ins ETB (`AbschnittDetail.tsx`, Kommentar vor `LagezustandSelect`). Wer mit Pfeilen von „planmäßig“ zu „kritisch“ geht, kann „angespannt“ verewigen (BE5). | Pfeile wandern, Leertaste oder Enter setzt. Gilt für jede `Wahl`, die speichert. |
| 96. Nur der Wechsel schreibt ins ETB; schlechtere Unterabschnitte melden sich (×2), F:736, F:738 | bleibt | BE5 und SF11: Eine ruhige Zeile oben darf „kritisch“ darunter nicht verdecken. | — |
| 97. Fortschritt hat keine Oberfläche, F:738-740 | fällt | Erklärt, was es nicht gibt. Gehört in einen Kommentar an der Spalte. | — |
| 98. Gefahrenmatrix: Ungesehenes zeigt „–“ wie „keine“, ohne Zähler, F:741-742 | neu gefasst | SF11 verletzt. Der Server kennt den Unterschied (Paket 09). | „·“ nicht beurteilt, „–“ ausdrücklich keine, schraffiert nicht anwendbar. Dazu die Zahl: „4 von 58 beurteilt“. |
| 99. Beurteilung am Gebiet bestätigen, mit Person und Zeit, F:742-744 | bleibt | Unterschrift unter einer Verantwortung (SF11). Neu: Ein geändertes Feld bestätigt nicht mehr das Ganze. | — |
| 100. Ungültiges Paar schraffiert, F:744-745 | bleibt | LL5, auch im Druck lesbar. | — |
| 101. Ganze Zelle ist das Ziel, F:746-747 | wandert in einen Baustein | HH1. | — |
| 102. Gefahren alphabetisch, eine Sortierung, F:747-749 | bleibt | Feste Orte in der Matrix (MP2). Die Zusammenfassung darüber ordnet nach Schwere. | — |
| 103. Marke für Erläuterungen und Liste darunter, F:749-753 | neu gefasst | Der Text steht in „Was droht“ bei seiner Gefahr (Paket 09). **(Gegenprüfung)** Dort stehen aber nur Gefahren. Eine Erläuterung an „keine“ oder an einer nicht beurteilten Zelle wäre unsichtbar, obwohl sie die Beurteilung belegt (SF11). | Jede Erläuterung ist erreichbar, auch an „keine“ und „nicht beurteilt“. Die Zelle zeigt, dass es eine gibt, der Druck nennt sie. |
| 104. Eine Stelle entscheidet, welche Zellen etwas sagen, F:753-755 | bleibt | MP6: Matrix, Karte, Lagebild und Vortrag dürfen nicht Verschiedenes nennen. | — |
| 105. Sichtungsfarben nach BBK, „unverletzt“ ohne Farbe, F:756-757 | bleibt | FS1, gleich in jedem Licht. | — |
| 106. Angezeigt umrandet, gewählt gefüllt, F:757-762 | neu gefasst | Umrandet heißt künftig „quittiert“. Sichtung kennt keine Quittung. | Eine Sichtung ist **immer** gefüllt und trägt Ziffer oder Wort. Eine Kante trennt Gelb vom hellen und Schwarz vom dunklen Grund (≥ 3 : 1). |
| 107. Nach der Wahl schrumpfen die übrigen auf einen Innenrahmen, F:762-763 | neu gefasst | Farben wechseln ihre Form genau, wenn jemand vergleicht. | Alle sechs Flächen behalten ihre Farbe. Gewählt heißt Haken und dicker Rand; „bisher“ steht an der alten. |
| 108. „tot“ schraffiert, „unverletzt“ ohne Fläche, F:763-764 | bleibt | LL5: ohne Farbe unterscheidbar, auch gedruckt. | — |
| 109. Startfokus auf der Gruppe, nicht auf SK I; kein Dropdown (×2), F:764-765 | bleibt | FS3. Dazu neu zwei Griffe: Fläche, dann „R-009 auf SK I sichten“ (Paket 07). | — |
| 110. Flächen genau 72 × 96 px in jeder Stufe, F:765 | neu gefasst | Der Einsatzgrund ist die Untergrenze, nicht das Maß. | Mindestens 72 px hoch in jeder Stufe, 16 px Abstand mit Handschuh. |
| 111. Urteile sind Zustände, Kennzeichnungen sind neutral, Blau bedient, F:766-770 | neu gefasst | Der erste Teil trägt, der Rest beschreibt Kästchen, die fallen. | Ein Urteil („unterbesetzt“) steht im `Stand` mit Wort und Zeichen. Rolle, Typ und Herkunft sind schlichter Text. |

### 12 Farbachsen: Aussehen und Kontrast

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 112. Rahmen heißt bedienbar, kein Kasten im Kasten, F:771-777 | neu gefasst | Durch die zweite Regel der Lebenslinie ersetzt. | Bedienbar ist, was eine **Unterkante** hat (≥ 3 : 1). `Stand` und `SK` bekommen sie nur, wenn sie etwas auslösen. |
| 113. Übergabe, Geschädigter, Verortung tragen Blau, F:778 | wandert in einen Baustein | Es sind Verweise auf andere Dinge. Der Baustein `Wort` trägt die Unterkante. | — |
| 114. Bedientext, Links und Radio in Blau (×2), F:780-783 | fällt | Umweg um antd und Bedienfarbe Blau. | — |
| 115. Geerbter Text: Beschreibung, Tabellenkopf, Formularmeldung (×2), F:784-788 | fällt | Nur nötig, weil antd eigene Töne erbt. LL1 hält die Farbtabelle. | — |
| 116. Roter Fehlertext in `alarmText`, F:789-793 | fällt | Ein Fehler ist nicht von selbst Lage. Er steht als Satz mit Zeichen am Ort (SF5), rot nur, wenn eine Eingabe verloren gehen kann. | — |
| 117. Kontrast: Tag ≥ 7, Nacht ≥ 5, Durchscheinen mitgerechnet, F:794 | bleibt | LL1, LL2. Neu: Dämmerung mitmessen. **(Gegenprüfung)** Dämmerung hält 7, denn sie ist die Vorgabe und wird auch mittags gelesen. | — |
| 118. Primärknopf hält den Textboden in jedem Zustand, F:795-797 | wandert in einen Baustein | LL3. Eine Haupttaste, ein Test, drei Lichter. | — |
| 119. Gedrückt trägt den Zeigerton, F:798-802 | neu gefasst | Mit Handschuh spürt man den Treffer nicht (SF9). | Gedrückt sieht in ≤ 100 ms deutlich anders aus als Ruhe **und** als „übernommen“. |
| 120. Gefahrrot für Menüeintrag und Knopf, F:803-808 | fällt | Rot bedient nichts. Schutz geben Ort, Abstand, Verb und Rückfrage. | — |
| 121. Hinweisflächen sind Statusflächen, F:809-815 | fällt | Hinweise haben keine Fläche mehr, Alarm und Handlung tragen `Stand`. | — |
| 122. Auswahlfläche als eigene Rolle, F:816-823 | wandert in einen Baustein | LL3. „Gewählt“ ist ein Wert je Licht, geprüft in einem Test. | — |
| 123. Hervorhebung nach einem Sprung: Fläche plus zwei Linien, F:824-831 | wandert in einen Baustein | Der Mensch muss die Zeile finden (SF15, SF16). Jede `Zeile`, `Karte` und `Angabe` kennt den Zustand „angesprungen“. | — |
| 124. Farbwerte in CSS nur in einer Datei, F:831-833 | bleibt | Ohne sie kehren die 53 Farbbedeutungen zurück. Prüft ein Wächter. | — |
| 125. Tagmodus: Textfarben und Hervorhebung halten den vollen Boden (×2), F:834-841 | wandert in einen Baustein | LL3: gemessen auf dem Grund, auf dem der Text steht. Eine Testtabelle aus Rolle mal Grund mal Licht. | — |
| 126. Jede Textstufe hält den Boden, Stufen unterscheiden sich um 5 ΔL* (×2), F:842-848 | neu gefasst | LL1 bleibt. Der Abstand der Stufen kam von zu vielen Grautönen. | Zwei Textfarben je Licht: Text und Nebentext. Beide halten am Tag und in der Dämmerung ≥ 7 : 1, in der Nacht ≥ 5 : 1 (Gegenprüfung). Rang entsteht durch Größe und Gewicht. |
| 127. Gesperrtes hält ≥ 4,5 auf seiner Fläche, F:849-853 | wandert in einen Baustein | BT6. | — |
| 128. Gesperrt trägt eine Strichlinie; gestrichelt heißt nur gesperrt, F:854-858 | neu gefasst | Neu heißt gestrichelt „kommt“ oder „ungewiss“ (Pakete 04, 09, 11, 15). Beides zugleich geht nicht. | Gesperrt heißt: **keine Unterkante**, ein Schloss und der Grund daneben, mit Tab erreichbar. Gestrichelt heißt „noch nicht so“. |

### 13 Sprungmarken und Wegweiser

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| 129. Verweis Lagekarte, F:860 | nicht berührt | Wegweiser. | — |
| 130. Entscheidungen, Patienten, Vermisste, Skizze als Marken im Menü, F:862-874 | fällt | Keine Navigationspunkte mehr, sondern Fragen auf ihrer Seite (Paket 15). | — |
| 131. Die Sicht ist Zustand der Adresse, Ungenanntes gilt als Vorgabe, F:869 | bleibt | SF14, TE7. Gilt für jede Seite, ohne Namen in der Adresse (PD2). | — |
| 132. Gesperrt mit Schloss, nicht weg, F:871-872 | bleibt | SF15, MP9: Wer etwas sucht, muss den Grund sehen. | — |
| 133. Jede Marke steht in der Palette, mit Schlagworten, F:872-873 | wandert in einen Baustein | Die Suche kennt jede Frage jeder Seite, weil die Form sie anmeldet. | — |
| 134. Verweise: Fernmeldewesen, Informationstelefon, Lagebesprechung, Führungsfunktionen, Betreuung, Kräfte und Ablösung (×6), F:875-887 | nicht berührt | Wegweiser, stehen auch in der Tabelle der Wurzel-`AGENTS.md`. Nur die Pfade unter `pages/` fehlen dort. | — |

## Damit „wandert in einen Baustein“ stimmt

Der Entwurf nennt 19 Grundbausteine (`seite.js`, `BAU`). Für dieses Paket reichen sie nicht: Es fehlen **Erfassung**, **Zustandszeile**, **Zeitplan** und **SK**. Mit ihnen sind es 23; Paket C nennt dazu die **Quittung**. Eine Regel gilt erst als gewandert, wenn der Baustein sie so trägt, dass man sie nicht umgehen kann:

| Baustein | Nimmt nicht an | Erzwingt damit |
| --- | --- | --- |
| `Seite` | eigene Kopfzeile, eigene Abstände, zweite Haupttaste | eine Haupttaste, Platz, Schrift, Tastenabstand |
| `Taste` | Farbe; `gesperrt` ohne Text | Rot bedient nichts, Grund vor dem Druck, Druckbild |
| `Angabe` | Speichern ohne Altwert | fremder Wert nie still überschrieben, Entwurf bleibt, Fehler am Ort |
| `Wahl` | Darstellung als Vorgabe | richtige Form nach Zahl der Werte, Pfeile speichern nie |
| `Liste`, `Tafel`, `Zeitplan` | eigene Zufluss-Logik, Zahl nur der geladenen Zeilen | nichts springt, Ausgeblendetes gezählt, Text bricht um, Seite rollt nie quer |
| `Akte` | bei Personen ein Laden ohne ausdrückliches Öffnen | Zugriffsprotokoll bleibt ehrlich, Platz entscheidet über daneben oder statt |
| `Erfassung` | Schließen mit Verlust | Eingabe bleibt nach Ablehnung, Serie, Vormerken ohne Netz |
| `Rückfrage` | „OK“ als Beschriftung, Aufruf ohne Folge | zweite Handlung mit Verb und Folge |
| `Stand`, `SK` | freie Farbe, Farbe ohne Wort | Farbe gehört der Lage, Sichtung immer gefüllt |
| `Zeit`, Ding „Einsatz“ | rohes Datum, Einsatz ohne Einsatzart | eine Schreibweise, „ÜBUNG“ überall |

Dazu eine Sperre im Lint: Seiten importieren weder antd noch Farbwerte. Sie ersetzt die Einzelverbote für `Tag`, `Segmented`, `Tabs`, `Radio.Group` und `Drawer`.

**Erst dann löschen.** Eine Regel verlässt die `AGENTS.md`, wenn ihre letzte alte Seite umgezogen ist und ein Test am Baustein sie hält. Bis dahin gilt für alte Seiten der alte Text.

## Wo Streichen einen Einsatzgrund treffen kann

1. **Rot an Unumkehrbarem fällt** (Nr. 41, 120). Stornieren sieht dann aus wie jede Taste. Es braucht festen Ort („Beenden“ am Ende der Akte), Abstand und Rückfrage mit Folge. Erst mit Leuten prüfen.
2. **Die Sperre „nur eine offene Bearbeitung“ fällt** (Nr. 55). Ohne Entwurf je Angabe geht Getipptes verloren (SF4). Reihenfolge: erst Entwurf, dann Sperre weg.
3. **Akte neben der Liste bei Personen** (Nr. 49). Jedes Laden ist eine Protokollzeile (PD1). Neben der Liste steht nur der Seitenblick aus Listendaten. `personen/PersonDetailDrawer.tsx` lädt heute im Grundriss schon das volle Detail.
4. **„Vermisst“ verliert das Gelb** (Nr. 92). Trägt niemand die offene Handlung in den Überblick, wird die Person leiser statt klarer. Beides zusammen einführen.
5. **Schmale Zeilen zeigen weniger** (Nr. 74). Kontamination, Sperre und offene Handlung gehören zum Stand und dürfen nie in „weitere Angaben“ verschwinden.
6. **Gesperrt ohne Strichlinie** (Nr. 128). Eine fehlende Kante allein sieht niemand. Schloss und Grund sind Pflicht, nicht Zugabe.
7. **Hinweise ohne Fläche** (Nr. 22). „Ohne Netz“ und „Stand alt“ dürfen dabei nicht untergehen; sie haben ihren festen Platz im Kopf.

## Widersprüche, die jemand entscheiden muss

- **Regel 5 der Lebenslinie ist zu weit.** „Gefüllt, umrandet“ gilt nur für Alarm, Meldung und Handlung mit Quittung. Sichtung, Plätze, Flächen auf der Karte, Soll im Zeitplan und Gefahrenstufen sind ausgenommen. Sechs Ansichtspakete melden dasselbe (07, 08, 09, 10, 12, 13).
- **Gesperrt** hat drei Bilder: Paket 15 sagt „umrandet“, 03 und 05 sagen „ohne Unterkante“, heute gilt die Strichlinie. Vorschlag hier: ohne Unterkante, mit Schloss und Grund.
- **Angefangener Text:** Paket 04 lässt weiterblättern, Paket 07 hält fest, das Regelpaket D führt beim Antippen einer zweiten Angabe in die erste zurück. Vorschlag hier: Der Entwurf bleibt liegen und stört nicht, denn der Funkspruch wartet nicht. Nur an Personen hält er fest, damit nichts bei der falschen landet. (Gegenprüfung: Paket D, Nr. 84 und 85, ist darauf angeglichen.)
- **Breite der Akte:** Paket 05 nennt 420 px und eine Grenze bei 1 000 px, Paket 07 rund 1 100, Paket 04 „nach Platz“. Vorschlag hier: der Baustein rechnet es einmal, keine Seite nennt eine Zahl.
- **„Eine Haupttaste je Ansicht“** heißt: eine zu jedem Zeitpunkt. Sie wandert zur begonnenen Eingabe. Die Form Anzeige hat keine.

## Die neuen Regeln dieses Pakets

**Aufbau**

1. Jeder Teil einer Seite hat eine Form. Die Form bringt Bausteine, Schrift und Abstand mit; Seiten bauen kein Layout und importieren kein antd.
2. Bestand und Tafel zeigen das Gewählte in der Akte daneben. Fehlt der Platz, ersetzt sie die Liste, mit Rückweg an dieselbe Stelle.
3. Bei Personen lädt die Akte erst auf „Akte öffnen“. Daneben steht nur, was die Liste schon weiß.
4. Jede Akte und jede Sicht hat eine Adresse, nie mit Namen. Was sie nicht nennt, gilt als Vorgabe.
5. Vergleichen sind Spalten, Abarbeiten sind Zeilen, Verteilen ist eine Tafel. Umschalten lässt sich nur auf eine andere Frage.
6. Wird es eng, bricht die Zeile um. Kennung, Stand und Taste bleiben vorn, die Kennung wird nie gekürzt, Fehlendes wird genannt.

**Handeln**

7. Bedienbar ist, was eine Unterkante hat. Zu jedem Zeitpunkt ist höchstens eine Taste hell; sie nennt Handlung und Sache.
8. Eine Zeile trägt höchstens eine Taste, den nächsten Schritt. Alles andere steht in der Akte.
9. Geändert wird an der Sache. Eine Wahl wirkt sofort und lässt sich zurücknehmen; benachrichtigt sie andere, braucht sie zwei Griffe. Text und Zahl gelten mit „Übernehmen“. Verlassen und Pfeiltasten speichern nie; nur ein Dokument sichert sich selbst (Paket F, Nr. 17). (Gegenprüfung)
10. Offen ist eine Angabe zur Zeit. Angefangenes bleibt als Entwurf stehen und sperrt nichts anderes. An einer Person hält es die Akte fest.
11. Jede Änderung nennt dem Server den Wert, den man gesehen hat, auch Ziehen und feste Statustasten. Passt er nicht, stehen beide Werte mit Person und Zeit da.
12. Neues entsteht in einer Erfassung, für jeden Vorgang genau eine, von jedem Einstieg aus. Danach öffnet die Akte, in Serie leert sie sich.
13. Eine Rückfrage steht nur vor Unumkehrbarem und Ungewöhnlichem. Sie nennt Sache und Folge, die Taste trägt das Verb. Nichts Bedienbares ist rot.
14. Gesperrt heißt: keine Unterkante, Schloss, Grund daneben, mit Tab erreichbar. Gestrichelt heißt „noch nicht so“.

**Zeigen**

15. Unter Zeiger, Fokus oder offenem Menü springt nichts. Entfallenes lässt seinen Platz leer, Neues wartet mit Zahl.
16. Listen, in denen man Stände setzt, ordnen nie nach dem Stand. Die Handlungsliste im Überblick ordnet nach Dringlichkeit, aber nie unter Zeiger oder Fokus (Regel 15). (Gegenprüfung)
17. Eine Suche mit Filtern gilt für alle Einträge, nicht nur die geladenen. Gesetztes steht da, Ausgeblendetes ist gezählt.
18. Gelb und Rot trägt nur eine offene Handlung oder eine Gefahr, immer mit Wort. „In Ordnung“ hat keine Farbe. „Nicht beurteilt“ steht immer als Wort oder eigenes Zeichen da.
19. Sichtung ist die einzige Farbe an der Person: BBK-Farben, immer gefüllt, mit Ziffer oder Wort, „tot“ schraffiert, „unverletzt“ als Wort ohne Fläche (Nr. 108, Gegenprüfung). Gewählt wird auf Flächen ab 72 px, ohne Vorwahl, in zwei Griffen.
20. Eine Zahl steht mit Wort und Maßstab und hat eine Quelle. Eine Uhrzeit trägt sie, wenn sie alt, ohne Netz oder gemeldet ist, an Anzeigen aus der Ferne immer. (Gegenprüfung)
21. Text hält am Tag und in der Dämmerung ≥ 7 : 1, in der Nacht ≥ 5 : 1 (Gegenprüfung), Kanten ≥ 3 : 1, gemessen in jedem Licht auf dem Grund, auf dem er steht.

**Ziehen zu ihrem Modul** (Inhalt unverändert): geerbter Abschnitt und doppelte Statusziffer nach `kraefte/`; Gliederung, Stärke, Einsatzleiter und Stab aus je einer Quelle nach `fuehrung/`; ETB-Eintrag nur beim Wechsel des Lagezustands und „Unterabschnitt kritisch“ zu den Abschnitten; Bestätigen, Schraffur, Reihenfolge und eine Quelle der Gefahrenmatrix zu den Gefahren; Sichtungsfarben nach `personen/`. Für Abschnitte und Gefahren gibt es noch keine Bereichsdatei.

## Nicht geprüft

- Keine App gestartet, keine Bilder für dieses Paket neu angesehen. Belege zu Ansichten stammen aus den Paketen 03 bis 15.
- Ob die Spalten- und Aktenlogik in der iOS-Hülle ab 17.4 trägt; Behälter-Abfragen gelten laut Recherche dort als verfügbar.
- Welche Schreibwege am Server heute einen Vergleich je Feld können. Regel 11 braucht ihn überall.
- Dass ein geändertes Feld nicht mehr die ganze Gefahrenbeurteilung bestätigt, verlangt eine Änderung am Server (Paket 09). Das eigene Zeichen für „nicht beurteilt“ nicht.
- Wie oft die vier Risiken oben im Alltag auftreten: Der Pfeiltasten-Fall ist im Code belegt, das Nachrücken in `useZuflussSchleuse.ts:64-65`. Beide wurden nicht vorgeführt.
