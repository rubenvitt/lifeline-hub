# Stellen: Hilfsstellen, Evakuierung, Betreuung

Entwurf vom 23.12.2026. Kein Produktcode. Bilder: „Rundgang“ und „Shot“ sind Aufnahmen der heutigen App, „Doku“ liegt unter `docs/anwender/bilder/`. Die Skizzen zeigen Lage und Wortlaut, keine Maße.

## Kern

1. In der Hilfsstelle stehen Wartende, Plätze und Unterwegs immer gleichzeitig da. Niemand wartet mehr hinter einem Reiter.
2. Auf einen Platz legen heißt: Person antippen, Platz antippen. Kein Dialog. Ziehen geht weiter.
3. Mengen werden in der Zeile gemeldet: Zahl eintippen, „Melden“. Bezirk und Betreuungsstelle bedienen sich gleich.
4. Jede Zahl steht einmal, mit Maß und Uhrzeit. Die Bänder aus fünf und sechs Kacheln entfallen.
5. Eine namentlich geführte Stelle hat eine Haupttaste, die etwas tut: „Haushalt registrieren“.
6. Die Registrierung bekommt den ganzen Schirm und eine Suche. Die Unterkunftsrechnung überlebt das Verlassen der Seite.

## Was für alle gilt

**Stellenzeile.** Hilfsstelle, Bezirk und Betreuungsstelle sind dieselbe Sache in vier Größen: Wort (im Text), Zeile (Übersicht, Sprungpalette), Karte (Überblick, Lagekarte), Akte. Zeichen, Name, Maß und Stand stehen immer in dieser Reihenfolge.

**Maß.** Eine große Zahl, eine Spur mit Marke bei Plan oder Kapazität, daneben die Uhrzeit der letzten Meldung. Ohne Meldung steht „noch keine Meldung“ und nie 0. Geschätztes trägt „etwa“, Gezähltes nichts.

**Farbe.** „Frei“, „aktiv“, „in Betrieb“ und „geräumt“ sind farblos. Grün kommt nur noch in der Sichtung vor.

| Zustand | Farbe | heute |
| --- | --- | --- |
| Wartende, und passende Plätze sind frei | Gelb | keine |
| Wartende, und kein Platz ist frei | Rot | keine |
| Betreuungsstelle fast voll (ab 90 %) oder voll | Gelb | gelb bzw. rot (`theme/statusFarben.ts:684-693`) |
| Betreuungsstelle überbelegt | Rot | rot |
| Bezirk angeordnet, noch nicht begonnen | keine, das Wort genügt | gelb (Rundgang fuekw/039) |

**Zustände, die überall gleich sind**

| Zustand | Verhalten |
| --- | --- |
| lädt | Überschrift, Tasten und Zeilenplätze stehen sofort, Zahlen erscheinen als „…“. Nichts rückt nach. |
| Netz weg | Über dem Inhalt: „Stand 1842, ohne Netz“. Was vorgemerkt werden kann, bleibt bedienbar und heißt danach „vorgemerkt“. Was nicht geht, ist gesperrt, der Grund steht daneben, bevor jemand tippt. |
| nur lesen | Die Tasten fehlen, ein Satz nennt das fehlende Recht. Sperren gelten je Teil, nicht für die ganze Seite. |
| kein Leserecht | Der Teil nennt seinen Namen und „nicht freigegeben“. Er zeigt keine Zahl, auch keine 0. |
| gleichzeitig geändert | Eigene Eingabe bleibt stehen, der fremde Wert steht daneben: „inzwischen 104 (S2, 1851)“. Dann „Meine übernehmen“ oder „Andere behalten“. |
| storniert, aufgelöst | Die Seite bleibt lesbar, oben ein Satz mit Uhrzeit und Person. Getipptes bleibt sichtbar. |

**Zeitlinie.** Sie zeigt auf jeder Seite nur Ereignisse der offenen Stelle, mit Schalter „ganzer Einsatz“. Namen stehen dort nie, nur Registriernummern und Mengen.

---

## 1. Hilfsstellen: Übersicht

**Seitenform:** Tafel. Sie vereint heutige Index-Seite, Liste und den Anlegen-Teil des Umschalters.

**Aufgabe:** Die Einsatzleitung sieht in einem Blick, welche Hilfsstelle Patienten warten lässt und welche noch Platz hat. Sie braucht das bei jeder Lagebesprechung und bei jeder Zuweisung.

**Was heute bricht**
- Die Liste zeigt nur Bezeichnung, Typ, Status und Standort (`pages/UnfallhilfsstellenPage.tsx:136-163`). Belegung, Wartende und freie Plätze fehlen. Die Kernfrage bleibt offen.
- Der Menüpunkt öffnet die zuletzt besuchte Stelle (`pages/UnfallhilfsstellenDefault.tsx`). Bei zwei Stellen sieht man die andere nicht, auch wenn dort jemand wartet.
- Der Knopf heißt „Neu“ und sagt nicht, was entsteht.

**Rechner**

```
Hilfsstellen                                              [ Hilfsstelle anlegen ]
( Alle 3 ) ( Jemand wartet 1 ) ( Kein Platz frei 0 ) ( Geplant 1 )

BHP Turnhalle          Behandlungsplatz, Schulstraße
! 8 warten, 5 Plätze frei     längste Wartezeit 3 h 56 min, SK II
  Sichtung   SK I 1   SK II 3   SK III 3   SK IV 1
  Plätze     0 von 5 belegt  |-----|      Unterwegs 0      Stärke 0/1/2//3     Öffnen >

Ablage Marktplatz      Patientenablage
  niemand wartet, 2 Plätze frei
  Plätze     4 von 6 belegt  |====--|     Unterwegs 2      Stärke 1/1/4//6     Öffnen >

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
BHP Nord               geplant, noch keine Plätze               In Betrieb nehmen
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
aufgelöst (1) anzeigen
```

**Handy:** dieselben Blöcke untereinander. Zeile 1 Name, Zeile 2 der Satz mit Wartenden und Plätzen, Zeile 3 Sichtung. Der ganze Block öffnet. „Hilfsstelle anlegen“ liegt unten über der Navigation.

- **Haupttaste:** „Hilfsstelle anlegen“. Sie öffnet eine kurze Erfassung: Bezeichnung, Typ, Standort, Notiz. Neu dabei: „Plätze gleich anlegen“ mit Typ und Menge, denn ohne Plätze ist die Stelle nicht benutzbar.
- **Direkt bearbeitbar:** „In Betrieb nehmen“ an der geplanten Stelle. Alles andere in der Akte.
- **Reihenfolge:** erst Stellen ohne freien Platz, dann Stellen mit Wartenden, dann der Rest nach Name. Sie wird nur beim Öffnen und auf Wunsch neu gebildet, sonst springt sie unter dem Finger.
- **Genau eine Stelle:** Der Menüpunkt öffnet sofort die Akte.
- **Leer:** „Noch keine Hilfsstelle.“ und die Haupttaste. **Viele:** ab acht Stellen einzeilige Zeilen, Fragen oben bleiben stehen. Die Acht ist gesetzt, nicht erprobt.
- **Ohne Personenrecht:** Plätze und Stärke bleiben, Sichtung und Wartende heißen „nicht freigegeben“. Ob der Server heute so trennt: nicht geprüft.
- **Zeitlinie:** Inbetriebnahme, Auflösung und Aufnahmen je Stelle, eine Spur je Stelle.
- **Entfällt:** Spaltenfilter für Typ und Status. Die Fragen oben ersetzen den Status. Der Typ ist über die Suche der Seite erreichbar. Alte Adressen mit `/liste` leiten hierher, `?neu=1` öffnet die Erfassung. Der Rückweg aus der Personenaufnahme bleibt.
- **Vorarbeit:** Wartende und freie Plätze je Stelle muss der Server für alle Stellen auf einmal liefern. Der Lagemonitor liefert heute nur Personen in der Stelle, Plätze und Kräfte (`crates/lifeline-fachmodule/src/lagemonitor.rs:68-82`).

---

## 2. Hilfsstelle

**Seitenform:** Akte, deren Mitte eine Tafel ist.

**Aufgabe:** Die Führung der Hilfsstelle bringt den dringendsten Wartenden auf einen Platz und meldet jederzeit die Lage. Sie tut das am Laptop oder Tablet, oft mit Handschuh und im Stehen.

**Was heute bricht**
- Wartende stehen erst ab 1206 px Rahmenbreite neben der Fläche (`pages/uhs/Grundriss.tsx:2136`), darunter liegen sie hinter einem Reiter (`:1355-1361`). Am Führungswagen mit 1440 px sieht man deshalb leere Kästen und nicht die acht Wartenden (Shot fuekw-nacht/08c). Ziehen vom Wartebereich auf einen Platz ist dort unmöglich.
- Freie Plätze sind die größten und einzigen farbigen Dinge: grün gerahmt, meist leer. Ein Kasten „Wartebereich frei“ steht neben „Wartend 6“ (Doku unfallhilfsstellen/grundriss).
- Handlungen stecken hinter „…“ und zwei Bildzeichen ohne Wort, Namen brechen ab („SK III R-001 · M…“, dasselbe Bild).
- Am Handy fehlen die Zahlen ganz (`pages/uhs/UhsDetailPage.tsx:334`), die Fläche rollt quer (Shot handy-nacht/08c).
- **Zwei Wahrheiten:** Die Seite sagt „5 von 5 Plätzen frei, 8 wartend“. Der Lagemonitor zählt alle acht als belegt (`crates/lifeline-fachmodule/src/lagemonitor.rs:850`) und nennt dieselbe Stelle überbelegt (`geraet/lagemonitorFlaechen.ts:87-94`). Der Prototyp hat diesen Fehler übernommen.

**Rechner**

```
Hilfsstellen >  BHP Turnhalle v   Behandlungsplatz, in Betrieb seit 1410         [ Patient aufnehmen ]  Mehr
8 in der Stelle   SK I 1   SK II 3   SK III 3   SK IV 1        Stärke 0/1/2//3
( Belegung )( Kräfte und Material )( Verlauf und Angaben )

Warten 6                      | Plätze 3 von 5 frei      ( Liste )( Plan ) | Unterwegs 1
längste 3 h 10 min            |                                            |
[SK I ] R-009 Muster          | Behandlungsplatz 1                         | [SK II] R-011
        1 h 50 min            |  [SK III] R-001 Muster    seit 2 h 05      |  RTW 83-1
        Bewusstlos …          |  Rettungsmittel   Verbleib   Mehr          |  Klinikum Nord
[SK II] R-005 Exempel         | Behandlungsplatz 2                         |  seit 1 h 12 min
        3 h 10 min            |  [SK II] R-002 Beispiel   seit 1 h 20      |  Übergabe offen
[SK II] R-010 Beispiel        |  Rettungsmittel   Verbleib   Mehr          |  Übergabe quittieren
        1 h 35 min            |                                            |
[SK III] R-003 …              | frei   [ Behandlungsplatz 3 ]              |
                              |        [ Trage 1 ]  [ Transport 1 ]        |
Noch nicht aufgenommen 4  >   | nicht nutzbar   Trage 2, defekt            |
------------------------------------------------------------------------------------------------
Zeitlinie dieser Stelle                                       [ Eintrag schreiben ... ]
```

**Nach dem Antippen von R-009** ändert sich nichts an der Lage der Dinge. Die Zeile ist ausgewählt, jeder freie Platz heißt jetzt „R-009 hierher“, und am Fuß der Tafel steht:

```
[SK I] R-009 Muster ausgewählt   Sichten   Verbleib   Rettungsmittel   Akte öffnen   Auswahl aufheben
```

Ein Tipp auf den Platz legt die Person ab. Die Quittung lautet „R-009 liegt auf Behandlungsplatz 3. Rückgängig“. Umgekehrt geht es auch: freien Platz antippen, dann heißen die Wartenden „auf Behandlungsplatz 3“. Beide Wege haben zwei Tipps, der Dialog hatte Karte, Auswahl und „Zuweisen“.

**Handy und Handschuh**

```
BHP Turnhalle v                 Mehr
[ Warten 6 ][ Plätze 3 frei ][ Unterwegs 1 ]     springt zum Abschnitt, blendet nichts aus
Warten, längste 3 h 10 min
[SK I ]  R-009 Muster      1 h 50 min    >
[SK II]  R-005 Exempel     3 h 10 min    >
...
Plätze ...   Unterwegs ...
================================================
[ Patient aufnehmen ]
```

Nach dem Antippen legt sich eine Fläche über die untere Hälfte: Name, Sichtung, darunter die freien Plätze als volle Zeilen. So bleibt alles im Daumenbereich. Mit Handschuh gilt dieselbe Form auch am Tablet unter 1280 px, Zeilen und Plätze sind 72 px hoch.

- **Haupttaste:** in Betrieb „Patient aufnehmen“, geplant „In Betrieb nehmen“. Sie wechselt nicht mit der Auswahl, sonst trifft der Finger das Falsche.
- **Reihenfolge der Wartenden:** wie heute ungesichtet zuerst, dann Sichtung, Transportpriorität, Wartezeit (`pages/uhs/dringlichkeit.ts`). Kommt jemand Dringenderes dazu, während eine Zeile ausgewählt ist, erscheint „1 neu, SK I“ über der Liste. Die Liste ordnet sich erst nach dem Tipp darauf oder nach dem Ablegen.
- **Sichten** steht in derselben Leiste, weil Ungesichtete vorn stehen. **Akte öffnen** ist eine eigene Taste. Auswählen lädt keine Personendaten nach, denn das Lesen der Akte wird protokolliert.
- **Direkt an der Sache:** Verfügbarkeit eines Platzes (frei, in Aufbereitung, defekt, gesperrt; „reserviert für R-009“ steht am Platz, nur sie kann dorthin), Verbleib, Übergabe, Rettungsmittel anfordern, zurück in den Wartebereich, zurückweisen mit Rückgängig.
- **Plan:** Die gezeichnete Fläche mit Lageplan bleibt als zweite Darstellung. Belegte Plätze sind gefüllt, freie nur umrandet. Auch dort gilt Antippen, Antippen. Die Wahl merkt sich das Gerät. „Plätze einrichten“ wird ein eigener Zustand mit „Fertig“: anlegen, verschieben (Ziehen oder Pfeiltasten), löschen, Plan laden, einpassen, Helligkeit, Kontrast, nachts umkehren.

**Kräfte und Material** (Bestand im Kleinen, zwei Spalten): Soll und Ist als Maß („3 von 6 Kräften, 1 Notarzt fehlt“), darunter Personen und Einheiten, daneben Posten mit Rest. Zuordnen, Abziehen, Ausgeben, Lösen, Kraft ohne Einheit erfassen und „Fehlmenge melden“ bleiben. Handlungen nennen ihr Ziel: „Material hierher holen“.

**Verlauf und Angaben:** links jede Bewegung mit Zeit, Person, Art und Platz, mit Suche und Filter nach Art. „Inbox“ heißt dort künftig „Wartebereich“ (`BewegungenTab`). Rechts Bezeichnung, Standort, Soll, Qualifikationen und Notiz, je Feld direkt bearbeitbar, darunter Dateien. Das Zugriffsprotokoll der Dateien sieht weiter nur, wer das Datenschutzrecht hat. Der Typ bleibt fest.

**Zustände**
- **Keine Plätze:** In der Mitte „Noch keine Plätze“ mit Typ, Menge und „Anlegen“. **Niemand wartet:** „Niemand wartet“, eine Zeile hoch.
- **Netz weg:** Sichtung, Verbleib, Übergabe und das Erfassen einer neuen Person werden vorgemerkt. Über den Plätzen steht: „Platz geben geht nur mit Netz“. Auch zurück in den Wartebereich, zurückweisen und Verfügbarkeit sind gesperrt (`offline/queue.ts` kennt sie nicht).
- **Zwei gleichzeitig:** Hat jemand den Platz eben belegt, lehnt der Server ab (`crates/lifeline-fachmodule/src/uhs/belegung_repo.rs:624`). Am Platz steht dann „seit 1852 R-005“, R-009 bleibt ausgewählt, die übrigen freien Plätze bleiben angeboten. Ist die ausgewählte Person inzwischen verlegt oder storniert, sagt es die Leiste, statt dass die Auswahl still verschwindet.
- **Kein Personenrecht:** Plätze zeigen „belegt“ ohne Person, Wartende heißen „nicht freigegeben“.
- **Viele:** Wartende und Plätze rollen getrennt, Überschrift und Summe bleiben stehen. Freie Plätze einer Art werden ab zehn gebündelt: „Trage, 14 frei“.
- **Auflösen:** unter „Mehr“, gesperrt mit „noch 8 Personen in der Stelle“ und Sprung zu ihnen. „Stornieren“ steht nur bei geplanten Stellen, beides mit Rückfrage.

**Zeitlinie:** Aufnahme, Sichtung, Platzwechsel und Abfahrt als Punkte. Darüber die Zahl der Wartenden als Stufenlinie mit dem Satz „Wartende seit 1700 von 3 auf 8“. Ob die Daten die Linie rückwirkend hergeben: nicht geprüft.

**Entfällt oder zieht um:** Reiter Fläche/Wartebereich/Unterwegs (jetzt nebeneinander); Dialog „Patient zuweisen“ (jetzt zwei Tipps); sechs Bereiche werden drei, alte Adressen mit `?bereich=` führen in den passenden Teil; feste Kartengröße 140 × 116 px nur noch im Plan. **Gleiche Zählung auf allen Schirmen:** „belegt“ heißt „liegt auf einem Platz“, Wartende zählen getrennt, auch am Lagemonitor.

---

## 3. Muster „Menge melden“ für Bezirk und Betreuungsstelle

**Seitenform:** Bestand, links Zeilen, rechts die Akte des Gewählten. Hier stehen Mengen und keine Namen, die Vorschau daneben ist also unbedenklich. Die Betreuungsakte lädt daneben nur Zahlen; die Registrierliste öffnet man bewusst.

**Was heute bricht**
- Evakuierung: fünf Kacheln für einen Bezirk, „96 von etwa 120“ steht dreimal auf der Seite (Rundgang fuekw/039). Betreuung: sechs Kacheln für eine Stelle (fuekw/040).
- Am Handy rollt die Tabelle quer, die erste Handlung liegt bei etwa 670 px (handy/039) und 690 px (handy/040) Höhe. Mit Handschuh beginnt die Tabelle bei etwa 680 px (Shot fuekw-handschuh/12-betreuung).
- Schon bei 1440 px ist die letzte Spalte der Betreuung abgeschnitten (fuekw/040).
- Eine Zahl melden braucht einen Dialog mit Titel, Vorwert, Feld, Klappe und zwei Tasten (Doku evakuierung/stand-melden, betreuung/belegung-melden).

**Meldezeile.** „Melden“ öffnet die Eingabe in der Zeile selbst. Der alte Wert bleibt daneben stehen.

```
Mühlbachweg 1–40     bisher 96     evakuiert [ 104 ]   (gezählt)(geschätzt)   jetzt v    [ Melden ]  Abbrechen
```

- Enter meldet, Escape bricht ab. Die Zeit steht auf „jetzt“ und ist eintippbar.
- Kleinere Zahl als bisher, oder größer als Plan bzw. Kapazität: ein Satz neben dem Feld, keine Sperre.
- Quittung: „104 gemeldet, 1852. Rückgängig“. Das nimmt nur diese eine Meldung zurück und schreibt einen zweiten ETB-Eintrag, der erste bleibt. Danach bleibt „Zurücknehmen“ im Verlauf; es ist unumkehrbar und fragt vorher. Ohne Netz geht beides nicht.
- Ohne Netz: „vorgemerkt, 1852“. Der Entwurf überlebt den Wechsel zu einer anderen Zeile.
- **Handy und Handschuh:** Die Eingabe kommt von unten: große Zahl, Zifferntastatur, „Melden“ als volle Zeile.

**Abweichungen der beiden Übersichten**

| | Evakuierung | Betreuung |
| --- | --- | --- |
| Recht | `evakuierung` | `betreuung`, für Namen zusätzlich Personen |
| Gemeldet wird | evakuiert, mit gezählt oder geschätzt | belegt, ohne diese Wahl |
| Maß gegen | Plangröße | Kapazität |
| Zustände | angeordnet, läuft, geräumt, aufgehoben | vorbereitet, in Betrieb, geschlossen |
| Fragen | ohne Meldung, läuft, geräumt | noch Platz, voll, ohne Meldung, namentlich geführt |
| Summe im Kopf | „96 von etwa 120 evakuiert“ | „71 von 150 Plätzen belegt“ |
| Sonderfall | geräumt, aber Zahl unter Plan | Belegung kommt aus der Registrierung |

Summen, denen eine Meldung fehlt, sagen es: „212 evakuiert, 2 Bezirke ohne Meldung“. Evakuiert und Betreut werden nie verrechnet. Aufgehobene und stornierte Bezirke zählen nicht mit. Überbelegte Stellen nehmen anderen keinen freien Platz weg, beides wie heute. Wer beide Rechte hat, sieht im Kopf einen Verweis auf die andere Zahl.

---

## 4. Evakuierung

**Seitenform:** Bestand nach Muster 3.

**Aufgabe:** S2 oder der Evakuierungsabschnitt trägt Stände der Bezirke ein und sieht, wo noch Menschen sind. Das geschieht im Minutentakt am Funk und oft während eines Gesprächs.

**Was heute bricht:** siehe Muster 3. Dazu: Der Bezirk steht auf „angeordnet“, obwohl 96 von etwa 120 gemeldet sind (fuekw/039). Zustand und Stand widersprechen sich, und nichts macht darauf aufmerksam.

**Rechner**

```
Evakuierung    96 von etwa 120 evakuiert    1 Bezirk                        [ Bezirk anlegen ]
( Alle 1 )( Ohne Meldung 0 )( Läuft 0 )( Geräumt 0 )          Bezirk suchen

Mühlbachweg 1–40                                        | Mühlbachweg 1–40            Seite öffnen >
96 von etwa 120  |==========--|  1746   angeordnet      | 96 evakuiert, noch etwa 24
Es sind schon 96 gemeldet.                              | Verlauf 0 > 40 > 96, zuletzt 1746
Sammelstelle Schulhof            Melden   Räumung       | [kleiner Kartenausschnitt]  Auf der Karte
                                          beginnen      | Sammelstelle, Abschnitt, Notiz
```

**Handy:** Kopfsatz, dann je Bezirk ein Block: Name und Zustand, Maß, „Melden“ und der nächste Räumungsschritt nebeneinander. Die Akte ist eine eigene Seite.

- **Haupttaste:** „Bezirk anlegen“. „Melden“ steht in jeder Zeile und ist deshalb zweitrangig gezeichnet. Ist ein Bezirk gewählt und die Tastatur im Spiel, öffnet M seine Meldezeile.
- **Direkt bearbeitbar:** Stand und nächster Räumungsschritt. Seltenes unter „Mehr“: Gebiet zeichnen, weitere Teilfläche, Räumung setzen, stornieren.
- **Zustand gegen Stand:** Liegt eine Meldung über 0 vor und der Bezirk steht auf „angeordnet“, sagt die Zeile es und bietet „Räumung beginnen“. Erreicht der Stand den Plan, bietet sie „Als geräumt melden“. Die App schaltet nie selbst um, denn „geräumt“ ist eine Feststellung der Führung.
- **Bezirk anlegen:** Erfassung in der rechten Hälfte: Bezeichnung mit „Keine Namen von Bewohnern“, Plangröße, gezählt oder geschätzt, Gebiet (keins, zeichnen, Radius), Sammelstelle, Abschnitt, Notiz. Die Klappe „Weitere Angaben“ entfällt am Rechner, der Platz reicht.
- **Leer:** „Noch kein Bezirk.“ und die Haupttaste. **Netz weg:** Melden ja, Anlegen und Räumungsschritte nein. **Viele:** Zeilen einzeilig, Suche nach Name und Sammelstelle, stehende Summe. Aufgehobene und stornierte Bezirke hinter „2 aufgehobene anzeigen“.
- **Zeitlinie:** Anordnung, Beginn, geräumt; dazu die Summe als Linie gegen den Plan.
- **Entfällt:** fünf Kacheln (Summe im Kopf, Zustände als Fragen), Knopf „Spalten“, Verlauf-Aufklapper (jetzt in der Akte). Spaltenfilter „Abschnitt“ wird eine Frage, sobald es Abschnitte gibt. `?bezirk=` wählt weiter den Bezirk.

---

## 5. Bezirk

**Seitenform:** Akte. Am Rechner rechts neben den Zeilen, unter eigener Adresse auch als volle Seite.

**Aufgabe:** Der Abschnitt klärt eine Rückfrage zu einem Bezirk: Wer hat wann wie viel gemeldet, und stimmt das Gebiet?

**Was heute bricht:** Vier Kacheln, Stammdaten und Verlauf nennen Evakuiert und Plan mehrfach. Ein leeres Gebiet belegt fast das rechte Drittel. „Zurücknehmen“ steht als großer Knopf an jeder alten Meldung, auch an längst überholten (alles Doku evakuierung/bezirk-detail).

**Rechner (volle Seite)**

```
Evakuierung >  Uferstraße 2–18                                   [ Stand melden ]   Mehr
Räumung   angeordnet 0915  >  läuft 0939  >  geräumt 1024

64 von 64 evakuiert   |============|   gezählt, 1024        | Gebiet
                                                            | nicht eingezeichnet
Verlauf   von 30 auf 64 in 45 Minuten                       | Gebiet zeichnen
  64 - - - - - - - - - - - - - - +                          |
  30 +---------------------------+                          | Sammelstelle  Parkplatz Uferstraße
     0939                     1024                          | Abschnitt     —
1024  64, gezählt      Administrator     Zurücknehmen       | Plangröße     64, gezählt
0939  30, geschätzt    Administrator                        | Notiz         —
      nachgetragen um 1024
```

- **Haupttaste:** „Stand melden“. Bei aufgehobenem Bezirk „Erneut anordnen“.
- **Räumung als Schrittfolge:** Der nächste Schritt ist die Taste neben dem aktuellen, frühere Schritte stehen mit Uhrzeit. Rückwege („wieder aufnehmen“, „zurück auf angeordnet“) und „Anordnung aufheben“ liegen unter „Mehr“, Letzteres mit Rückfrage. Ob jede Uhrzeit gespeichert ist: nicht geprüft; sonst steht das Wort ohne Zeit.
- **Direkt bearbeitbar:** jedes Feld rechts, einzeln, mit Feldkonflikt nach der Tabelle oben. Der Dialog „Bearbeiten“ entfällt.
- **Zurücknehmen** steht nur an der jüngsten Meldung offen, an älteren unter „Mehr“. Es legt einen zweiten Eintrag an, der erste bleibt durchgestrichen stehen.
- **Karte:** Fällt sie aus oder fehlt das Recht, stehen Fläche und Radius als Text. Kein Schritt braucht nur die Karte.
- **Handy:** Maß, Schrittfolge, Verlauf, Angaben, Gebiet untereinander, „Stand melden“ unten.
- **Leer:** „Noch keine Meldung“ statt Linie. **Eine Meldung:** ein Satz, keine Linie. **Viele:** zehn jüngste, dann „Alle 34 anzeigen“.
- **Zeitlinie:** nur dieser Bezirk. **Entfällt:** Kachel „Anteil“ (die Spur zeigt ihn), Kachel „Letzte Meldung“ (steht am Maß).

---

## 6. Betreuung

**Seitenform:** Bestand nach Muster 3.

**Aufgabe:** Wer Menschen unterbringt, sucht eine Stelle mit genug Platz und hält die Belegung aktuell.

**Was heute bricht:** siehe Muster 3. „79 frei“ steht groß und grün da (fuekw/040), dabei ist die Frage: Wo passen 30 Menschen hin?

**Rechner**

```
Betreuung    145 von 230 Plätzen belegt    2 Stellen in Betrieb       [ Betreuungsstelle anlegen ]
( Alle 2 )( Noch Platz 2 )( Voll 0 )( Namentlich 1 )       Platz für [ 30 ] Personen

Sporthalle Nord      Notunterkunft, Nordring 4            | Sporthalle Nord             Seite öffnen >
74 von 80, noch 6    |=========-|  1016   fast voll       | 74 belegt, 6 frei
                                       Melden   Mehr      | Leitung, Kontakt
Gesamtschule         Betreuungsstelle, namentlich         | Bedarf: nichts offen
71 von 150, noch 79  |=====-----|  1746                   | Verlauf der Belegung
                                  Registrieren   Mehr     | Verpflegung: 74 angemeldet >
```

- **Haupttaste:** „Betreuungsstelle anlegen“: Bezeichnung, Art, Kapazität, Standort, Leitung, Kontakt, Abschnitt, Notiz.
- **Neu, „Platz für … Personen“:** blendet nichts aus, sondern stellt passende Stellen nach oben und sagt bei den übrigen „24 zu wenig“. Reicht keine einzelne, steht da: „Keine Stelle allein, zusammen 85 frei“. Die Zahl bleibt auf dem Schirm und wird nicht gespeichert.
- **Handlung je Zeile:** gezählt „Melden“, namentlich „Registrieren“, vorbereitet „In Betrieb nehmen“. „Verorten“ und „Stornieren“ unter „Mehr“.
- **Handy:** Block je Stelle: Name, „noch 6 frei“ groß, Spur, eine Taste.
- **Leer:** „Noch keine Betreuungsstelle.“ **Netz weg:** Melden und Registrieren vormerkbar, Anlegen nicht. **Viele:** wie Evakuierung. Geschlossene hinter „1 geschlossene anzeigen“. **Kapazität fehlt:** „71 belegt, Kapazität —“, keine Spur.
- **Zeitlinie:** Öffnen, Schließen, voll; Summe der Belegung gegen Summe der Kapazität.
- **Entfällt:** Klappband „Unterbringung in Zahlen“ (Kopfsatz, Fragen, Zeile „davon namentlich“ in der Akte). `?nur=voll` wählt die Frage „Voll“. `?stelle=` und `?bezirk=` leiten weiter um.

---

## 7. Betreuungsstelle

**Seitenform:** Akte.

**Aufgabe:** Die Leitung der Stelle nimmt Menschen auf, meldet Zahlen und fordert an, was fehlt. Sie arbeitet stundenlang auf dieser einen Seite.

**Was heute bricht**
- Acht Paneele untereinander (`pages/BetreuungsstelleDetailPage.tsx`). Bedarf und Unterkunft füllen je ein Paneel mit einem Satz (Doku betreuung/stelle).
- Bei namentlicher Führung ist die Haupttaste „Belegung melden“ tot: „Belegung kommt aus der Registrierung“ (`betreuung/betreuungText.ts:151`). „Registrieren“ steht als graue Taste in der Seitenmitte.
- „Schließen“ steht direkt neben der Haupttaste, obwohl es selten gebraucht wird.
- „Registrierung“ und „Betroffene hier“ sind zwei Listen über dieselben Menschen.

**Rechner**

```
Betreuung >  Gesamtschule v    Betreuungsstelle, in Betrieb        [ Haushalt registrieren ]   Mehr
71 von 150 belegt   |=======--------|   79 frei   aus der Registrierung, 1746
gestern 2200: 40, heute 0800: 63, jetzt 71          Verlauf anzeigen

Menschen hier 71 in 24 Haushalten                         | Was fehlt
Name, R- oder H-Nummer suchen                             | 40 Feldbetten        angefordert 1712
( Alle )( Vorgemerkt 2 )( Ohne Haushalt 3 )               | 2 Toiletten          offen
H-1  Yilmaz, Emre         2 Personen           Abmelden   | Bedarf anfordern
     R-013 Yilmaz, Emre   Bezugsperson, ohne Schwein      | Unterkunft planen
     R-014 Yilmaz, Selin  vegetarisch                     |
H-2  Brandt, Helga        1 Person             Abmelden   | Essen
...                                                       | 48 normal, 9 vegetarisch, 14 andere
Registrierliste drucken                                   | Zur Verpflegung
                                                          | Angaben
                                                          | Leitung, Kontakt, Standort, Notiz
```

- **Haupttaste nach Art der Führung:** namentlich „Haushalt registrieren“, gezählt „Belegung melden“. Die andere Handlung steht bei gezählten Stellen in der Liste („Haushalt registrieren“). Bei namentlichen fehlt „Belegung melden“, der Satz „aus der Registrierung“ sagt warum. Vorbereitet: „In Betrieb nehmen“. Geschlossen: „Wieder öffnen“.
- **Belegungsart ändern** steht bei den Angaben, mit einem Satz zur Folge.
- **Menschen hier** vereint Registrierung und „Betroffene hier“. Die Namen erscheinen erst nach „Liste öffnen“, zum Schutz vor Mitlesenden. Protokolliert wird das Lesen der Liste nicht, nur ihr Druck je Person und das Öffnen einer Akte (`src/routes/betreuung_registrierung.rs:261-300`); die Seite behauptet deshalb nichts anderes. In der Skizze ist die Liste geöffnet. Die Zahl 71 steht immer da.
- **Kostformen** sind ein Satz unter „Essen“, sieben Kacheln entfallen (Doku betreuung/registrierung). Ein Tipp auf „14 andere“ nennt alle Arten. Die Personenzeile zeigt Kostform wie heute, Unverträglichkeit nur mit Wort „Unverträglichkeit“ und im Detail.
- **Direkt bearbeitbar:** alle Angaben je Feld, Kapazität direkt am Maß.
- **Schließen** unter „Mehr“: Eine gezählte, belegte Stelle verlangt wie heute zuerst die Leermeldung. Eine namentliche schließt erst, wenn alle abgemeldet sind, der Grund steht mit Zahl daneben. „Auf Karte zeigen“, „Verorten“, „Stornieren“ ebenfalls dort.
- **Handy und Handschuh:** Maß, Menschen hier, Was fehlt, Essen, Angaben. Haupttaste unten. Haushalte sind geschlossen, ein Tipp öffnet. „Abmelden“ steht erst im geöffneten Haushalt, weil ein Fehlgriff dort teuer ist.
- **Leer:** „Noch niemand registriert.“ **Netz weg:** Zahlen mit Stand, Liste „ohne Netz nicht geladen“, Registrieren und Abmelden vormerkbar, Haushalt ändern gesperrt mit Grund. **Kein Personenrecht:** Zahl bleibt, statt der Liste „Namen nicht freigegeben“. **Viele:** ab 50 Haushalten Suche im Fokus, Liste in Schritten geladen. Die 50 ist gesetzt.
- **Zeitlinie:** Belegung als Linie gegen Kapazität, dazu Mengen („+4, H-24“), nie Namen und nie Kostform.
- **Zieht um:** Paneel Unterkunft und Bedarf in „Was fehlt“, „Alle Nachforderungen der Stelle“ als Verweis darunter, Meldeverlauf hinter „Verlauf anzeigen“ (Zurücknehmen wie heute nur bei gezählten Stellen), Verpflegung als Verweis.

---

## 8. Registrierung

**Seitenform:** Erfassung über die ganze Fläche, mit eigener Adresse unter der Stelle. Die Sprungstelle bleibt die Betreuungsstelle.

**Aufgabe:** Eine Helferin nimmt an der Tür Familien auf, eine nach der anderen, während die Schlange wartet.

**Was heute bricht**
- Die Maske ist ein Dialog. Wer nachsehen muss, ob die Familie schon da ist, schließt ihn. Eine Suche in der Registrierliste wurde im Code nicht gefunden.
- Die sechs Kostformen brechen auf zwei Reihen um. Jede Person braucht dadurch etwa 113 px statt einer Zeile, „Vegetarisch“ wird am Rand abgeschnitten (Doku betreuung/registrieren).
- Geschlecht m/w/d/? ist kaum als Taste zu erkennen (dasselbe Bild).

**Rechner**

```
Gesamtschule >  Haushalt registrieren         79 Plätze frei         zuletzt H-24 Weber, 3 Personen
Herkunft oder Adresse [ Lindenweg 3          ]    Kontakt [                    ]

   Nachname     Vorname    Geburtsdatum  Geschlecht   Kostform                                Unverträglichkeit
1 [ Weber    ][ Anna     ][ 12.04.1988 ](m)(w)(d)(?) (Normal)(Veget.)(Vegan)(o. Schw.)(Diät)(Kleink.) [        ]  x
2 [ Weber    ][ Lea      ][ 03.09.2025 ](m)(w)(d)(?) (Normal)(Veget.)(Vegan)(o. Schw.)(Diät)(Kleink.) [        ]  x
+ Person, Nachname wird übernommen

Schon hier?  H-11 Weber, Karl, 2 Personen     Zu diesem Haushalt hinzufügen
-----------------------------------------------------------------------------------------------
2 Personen                              Registrieren und zurück        [ Registrieren, nächster ]
```

Alle Felder je Person bleiben in einer Zeile, ohne Einklappen. So wurde es am 09.11.2026 entschieden. Gerechnet passen die Spalten in 1440 px Fensterbreite, weil der Dialogrand wegfällt; am Bild geprüft ist das nicht. Reicht es nicht, rückt die Unverträglichkeit unter die Zeile, nicht die Kostform.

**Handy und Handschuh:** eine Person je Block, Felder gestapelt, Geschlecht und Kostform als große Flächen (drei nebeneinander, 72 px mit Handschuh). Fertige Personen schrumpfen auf eine Zeile „Weber, Anna, vegetarisch“ und öffnen sich per Tipp. Unten fest: „Person hinzufügen“ und „Registrieren, nächster“. Das weicht von „ohne Einklappen“ ab, gilt aber nur, wo ohnehin gestapelt wird.

- **Haupttaste:** „Registrieren, nächster“, auch per Strg und Enter. Danach ist die Maske leer, der Fokus steht im ersten Feld, oben steht die Quittung „H-25 Weber, 2 Personen. Öffnen“. Ein Rückgängig für eine Registrierung wurde im Code nicht gefunden; berichtigt wird im Haushalt. Ins ETB geht ein Eintrag je Vorgang, ohne Namen und ohne Kostform.
- **Schon hier?** vergleicht Nachnamen mit der bereits geladenen Liste dieser Stelle, ohne neue Abfrage und ohne die Adresse. Es ist ein Hinweis und sperrt nichts. Er braucht das Personenrecht.
- **Direkt:** Pflicht ist nur der Nachname. „Diät/allergenarm wählen?“ bleibt als Satz an der Person. Adressen gehen nie an einen Ortsdienst.
- **Über der Kapazität:** „2 Personen mehr als Plätze“ steht neben der Haupttaste. Sie bleibt frei, denn abgewiesen wird an der Tür nicht von der App.
- **Liste und Abmelden** liegen in der Akte (7): Haushalt oder Person abmelden, Ziel freiwillig, Bezugsperson setzen, Haushalt ändern (nur mit Netz), Person zum Haushalt hinzufügen.
- **Suche** in der Akte nach Name, R- und H-Nummer. Suchwort nie in Adresse oder Gerätespeicher. Nach Adressen lässt sich nicht suchen, das bleibt so.
- **Netz weg:** Registrieren wird vorgemerkt, statt H-Nummer steht „vorgemerkt 1“. „Schon hier?“ meldet „ohne Netz nicht möglich“. **Verlassen mit Eingabe:** Rückfrage. **Höchstzahl erreicht:** „Mehr Personen in einem zweiten Haushalt erfassen“. **Kein Recht:** nennt, welches der beiden Rechte fehlt.
- **Zeitlinie:** eingeklappt auf eine Zeile, der Platz gehört der Maske. **Druck der Liste** bleibt: je Person protokolliert, Gesundheitsangaben nur auf Wunsch.
- **Entfällt:** Dialograhmen und „Abbrechen“ (Rückweg oben). Keine Funktion entfällt.

---

## 9. Unterkunft planen

**Seitenform:** Erfassung mit mitlaufendem Ergebnis. Keine der zwölf Formen trifft es genau, siehe Widerspruch.

**Aufgabe:** Die Leitung oder S4 rechnet vor dem Öffnen oder bei Zuwachs aus, wie viele Menschen in ein Gebäude passen und was dafür fehlt.

**Was heute bricht**
- Die Eingabe lebt nur, solange die Seite offen ist (`pages/UnterkunftPlanenPage.tsx:97`). Eine Rückfrage beim Verlassen wurde nicht gefunden. Wer acht Räume tippt und kurz ins ETB springt, beginnt neu.
- Das Ergebnis sind vier Kennzahlen und sieben Blöcke gleichen Gewichts. Was zu tun ist, muss man zusammensuchen.
- Richtwerte sind eine eigene Ansicht, das Ergebnis steht dann nicht daneben.
- Ein Bild dieser Seite liegt nicht vor. Die Befunde stammen aus dem Code.

**Rechner**

```
Gesamtschule >  Unterkunft planen                      [ 96 Plätze als Kapazität übernehmen ]
Gerechnet aus  (Räumen)(Fläche)(Zelten)(Personen)      Männer und Frauen getrennt [ ]

Raum          Länge  Breite  Abzug        Plätze   |  96 Plätze     Kapazität heute 80
Turnhalle     [27,0] [15,0]  [Bühne]          81   |
Klasse 1a     [ 9,0] [ 7,0]  —                15   |  Dafür nötig
+ Raum                                             |  [x] Feldbetten          96
                                                   |  [x] Toiletten            …
Womit gerechnet wird                               |  [x] Wasser je Tag        …
Fläche je Person, Toiletten je Person, …           |  [ ] Zelte                0
Basiswerte. Ändern in den Einsatzeinstellungen >   |  3 Posten anfordern
```

Zahlen der Skizze sind Platzhalter, nicht gerechnet.

- **Haupttaste:** „96 Plätze als Kapazität übernehmen“. Beim Weg „Personen“ gibt es keine Kapazität, dann ist „Posten anfordern“ die Haupttaste. Sperrgründe stehen daneben: „entspricht schon der Kapazität“, „noch keine Plätze“, „nur mit Netz“.
- **Nötig statt fehlt:** Ein Abzug des vorhandenen Bestands wäre besser, aber die Seite kennt ihn heute nicht. Sie behauptet deshalb kein „fehlt“. Schon laufende Nachforderungen der Stelle stehen an der Zeile: „40 angefordert 1712“.
- **Posten anfordern:** Haken in der Liste, dann Adressat und Priorität in derselben Fläche. Der Auswahldialog entfällt, denn die Liste ist die Auswahl. Menge je Posten änderbar.
- **Alle Ergebnisse bleiben:** Schlafen, Zelte, Sanitär, Gesundheit, Ver- und Entsorgung, Verpflegung als Gruppen unter „Dafür nötig“, die Rechnung klappt je Zeile auf („96 : 20, aufgerundet“). „Annahme“ und „Basiswerte“ bleiben als Wort.
- **Entwurf:** Räume und Maße bleiben je Stelle auf dem Gerät, mit „Entwurf von 1720, verwerfen“. Es sind keine Personendaten. Nach dem Übernehmen steht in der Akte „Kapazität 96, gerechnet 1731“.
- **Handy:** Eingabe zuerst, unten fest „96 Plätze“ mit Sprung zum Ergebnis. Räume als Blöcke statt Tabelle.
- **Leer:** eine leere Raumzeile mit Fokus, rechts „Maße eintragen“. **Netz weg:** Rechnen geht, Übernehmen und Anfordern nicht. **Nur lesen:** Rechnen geht. **Viele Räume:** Summe bleibt stehen.
- **Zeitlinie:** „Kapazität von 80 auf 96“ und die Nachforderungen, nicht das Tippen.
- **Zieht um:** Ansicht „Richtwerte“ unter „Womit gerechnet wird“, `?ansicht=` öffnet den Aufklapper.

---

## Wo Richtung und Seitenformen nicht tragen

1. **Der Prototyp zeigt eine falsche Lage.** „Überbelegt: 8 Patienten auf 5 Plätzen“ (`app.js`) beschreibt laut Demodaten acht Wartende bei fünf freien Plätzen. Die richtige Handlung ist „Platz geben“, nicht Transport. Vor dem nächsten Vorzeigen ändern.
2. **Eine Form je Seite reicht nicht.** Die Hilfsstelle ist Akte und Tafel zugleich. Formen sollten für Teile einer Seite gelten.
3. **Der Rechner fehlt als Form.** Unterkunft planen ist weder Erfassung noch Plan. Vorschlag: „Erfassung mit Ergebnis“.
4. **Gefüllt und umrandet ist doppelt belegt.** Umrandet heißt „quittiert“, im Plan aber naheliegend auch „frei“. Sichtungsfelder müssen immer gefüllt sein. Die Regel sollte nur für Meldungen und Handlungen gelten.
5. **Zeitlinie und Haupttaste streiten am Handy um den Daumen.** In Hilfsstelle und Registrierung gewinnt die Haupttaste, die Linie schrumpft auf eine Zeile.

## Gerätesichten

Hilfsstellen-Tablet und Tablet der Betreuungsstelle (`App.tsx:409-433`) sollen dieselben Teile benutzen: Tafel aus 2, Meldezeile aus 3, Maske aus 8. Entworfen sind sie hier nicht.

## Nicht geprüft

- Kein Bild von Unterkunft planen; Bezirk, Betreuungsstelle und Registrierung nur aus der Anwenderdoku, dort nur in Führungswagen-Größe und nicht mit Handschuh.
- Ob drei Spalten der Hilfsstelle bei 1366 px und in der Handschuhstufe lesbar bleiben. Vorschlag: unter 1280 px Unterwegs unter die Plätze.
- Ob die Registriermaske mit gekürzten Kostformen in eine Zeile passt und die Kürzungen verstanden werden.
- Gesetzte Grenzen (acht Stellen, zehn Plätze, 50 Haushalte) sind Vorschläge ohne Messung.
- Kein Mensch hat Antippen, Antippen im Einsatz ausprobiert.

## Gegenprüfung

- Geprüft: 13 Belegstellen am Code, Bilder 040 (Führungswagen) und 08c (Nacht). Sie treffen zu.
- Behoben: Zwei Führende auf demselben Platz hatten keinen Zustand; der Server lehnt den Zweiten ab.
- Behoben: „Sichten“ fehlte an der Auswahl, obwohl Ungesichtete vorn stehen. „Reserviert“ fehlte bei den Plätzen.
- Behoben: „Das Öffnen wird protokolliert“ wäre bei der Registrierliste falsch gewesen.
- Behoben: Was ohne Netz an der Hilfsstelle gesperrt ist, und dass „Rückgängig“ einen zweiten Eintrag schreibt.
- Offen: `13-geraete.md`, Abschnitt 6 kennt drei Führungsarten, der Code nur gezählt und namentlich. Der Lagemonitor braucht eine neue Zählung im Server.
- Nicht geprüft: Unterkunft planen (kein Bild), die Registriermaske in einer Zeile, Antippen mit Handschuh.
