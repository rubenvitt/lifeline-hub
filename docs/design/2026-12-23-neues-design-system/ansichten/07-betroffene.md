# Betroffene, Aufnahme, Akte, Sichtung, Vermisste, Transport, Ausgeben

## Kern

- Eine Liste statt vier Ansichten, fünf Reitern und einer Seitenleiste. Eine Leiste mit den Sichtungskategorien zählt und filtert zugleich.
- Wer eine Person antippt, sieht daneben sofort, was die Liste schon weiß, und handelt dort. Erst „Akte öffnen“ lädt die Akte und wird protokolliert.
- Die Akte beginnt mit dem nächsten Schritt: eine helle Taste, die sagt, was mit wem geschieht („Übergabe von R-009 quittieren“).
- Aufnehmen ist ein Vorgang mit einer Taste: Fläche, Fläche, Zahl, Erfassen, nächste Person. Vermisst melden und „Versorgt und entlassen“ sind Fälle davon.
- Vermisste und Angetroffene stehen beim Abgleich nebeneinander, statt dass jemand R-Nummern aus einer Klappliste rät.
- Name und Medizinisches bleiben aus Adresse, Zeitlinie, Alarm und automatischen ETB-Einträgen heraus.

Belegpfade ohne Präfix liegen unter `frontend/src/`. Bilder „Rundgang“, `shots/`, `kritik/` liegen im Arbeitsordner dieses Durchgangs, „Handbuch“ unter `docs/anwender/bilder/`. Vorgeschlagene Tasten und Maße sind Entwurf, nicht am Gerät geprüft. „Hilfsstelle“ heißt in der App heute „Unfallhilfsstelle“ oder „UHS“; der Name folgt `08-stellen.md`.

## Übersicht: heute und neu

| Heute | Form neu | Neu zu finden |
| --- | --- | --- |
| Betroffene, Ansicht „Zeilen“ | Bestand | Betroffene |
| Ansicht „Sichtungsraster“, Menüpunkt „Patienten“ | keine eigene | Betroffene, Gliederung „nach Sichtung“ |
| Ansicht „Karte“ | Karte | Betroffene, Umschalter „Liste / Karte“ |
| Ansicht „Anmeldung“ | Handlung | Betroffene, „Transport“ |
| Reiter „Vermisst“, Menüpunkt „Vermisste“, Abgleich | Handlung | Betroffene, „Vermisste“ |
| Seite Aufnahme, Dialog Erfassen, Vermisst melden, Versorgt und entlassen, Kurzeingabe | Erfassung | „Person erfassen“ |
| Personendetail, Schublade im Grundriss, Palettenvorschau | Akte, davor Seitenblick | Zeile wählen, dann „Akte öffnen“ |
| Dialoge Sichtung, Verbleib, Übergabe, UHS | keine eigene | Fläche im Seitenblick und in der Akte |
| PASS-Liste, CSV, vier Drucke, Listenzugriffe | Dokument | Betroffene, „Ausgeben“ |
| Gerät „Patienten“ (UHS), „Betroffene“ (Betreuungsstelle) | Bestand | gleiche Bausteine; Aufbau und Reiter legt `13-geraete.md` fest |

Alte Adressen leiten weiter: `?ansicht=raster`, `?ansicht=karte`, `?ansicht=anmeldung`, `?filter=vermisst`, `/personen/aufnahme?uhs=`.

---

## 1. Betroffene (Liste)

**Form:** Bestand. **Aufgabe:** Wen haben wir, wie schlecht geht es ihnen, wer hängt noch in der Luft? Das fragt die Einsatzleitung laufend, S1 beim Zählen, die Leitung der Hilfsstelle bei jedem Zugang.

**Was heute bricht**
- Vier Bedienbänder vor der ersten Person: Ansichten und Knöpfe, Statusreiter, Suche, Kurzeingabe. Die erste Zeile beginnt bei etwa 335 von 900 Punkten (Rundgang `fuekw/035-e-personen.png`).
- Der wichtigste Text ist abgeschnitten: „Bewusstlo…“, „Atemnot n…“. Links stehen 298, rechts 268 Punkte Rahmen; dazu eine Querrollung (gleiches Bild).
- Am Tablet mit Handschuh ist keine Zeile ganz zu sehen, „SICHTUNG“ bricht je Buchstabe um (`shots/tablet-handschuh/07-personen.png`). Am Handy mit Handschuh: eine Person (`shots/handy-handschuh/07-personen.png`).
- Dieselbe Zahl steht dreimal: Reiter, Sichtungsbild, Raster. „Verbleib offen“ steht in der Zeile doppelt.
- Das Raster versteckt die Ungesichteten unter dem Bildrand (Handbuch `betroffene/raster.dunkel.png`: R-012 fehlt im ersten Bild). Gerade sie brauchen als Erste jemanden.
- Neun Dialoge hängen an einer Seite (`pages/PersonenPage.tsx`).

**Entwurf, Rechner 1440**

```
Betroffene   [Liste] Karte   Vermisste 1   Transport 5   Ausgeben        [ Person erfassen  N ]
[ offen 1 ][ SK I 1 ][ SK II 3 ][ SK III 6 ][ SK IV 1 ][ tot 0 ][ unverletzt 0 ]    12 Personen
Suchen: Name, R-, PAT-Nummer, Ort     Verbleib offen 4    Gliedern: nach Sichtung    Anzeige
------------------------------------------------------------------+------------------------------
  Sichtung  Person                  Zustand            Verbleib   |  SK I   Muster, Ida
  ohne Sichtung, 1                                                |  R-009, w ~41, UHS Turnhalle
> offen     Unbekannt, Emil         kein Zustand       ◆ offen    |
            ? ~30, R-012            eingetragen        seit 1856  |  Bewusstlos, Verdacht auf
  SK I, 1                                                         |  Schädel-Hirn-Trauma    [ändern]
  SK I      Muster, Ida             Bewusstlos, Ver-   UHS Turn-  |  gesichtet 1816, vor 42 min
            w ~41, R-009            dacht auf SHT      halle 1816 |
  SK II, 3                                                        |  Sichten  Verbleib  Verlegen
  …                                                               |  Zustand  Transport
                                                                  |  Akte öffnen ↵
                                                                  |  wird protokolliert
```

- **Sichtungsleiste:** eine Zeile, jede Kategorie eine Fläche mit Wort und Zahl. Tippen filtert, nochmal tippen hebt auf. „offen“ steht links, nicht hinten. Null bleibt als Null stehen. Sie ersetzt Sichtungsbild, Statusreiter und den Filter im Spaltenkopf.
- **Zustand steht ganz da**, zwei Zeilen lang. Nummer, Geschlecht und Alter wandern unter den Namen; das spart zwei Spalten.
- **Gliedern:** ohne, nach Sichtung, nach Ort, nach versorgender Einheit, nach Abschnitt. Jede Überschrift trägt ihre Zahl. Damit ersetzt „nach Ort“ den Kasten „Verbleib“ und „nach Einheit“ den Kasten „Versorgt von“. Die Gliederung merkt sich das Gerät. Einen Filter merkt es sich nie.
- **Aktiver Filter** steht als Satz über der Liste: „4 von 12: Verbleib offen. Alle zeigen“.
- **Anzeige** enthält, was selten gebraucht wird: Spalten (Transport, PZC, Vermerk, Abschnitt, Fundort, Zeit), Status (erfasst, betroffen, verstorben, abgemeldet), „Fundort offen“, „Abgeschlossene zeigen“. Die Zahl der Abgeschlossenen steht immer am Listenende: „3 Abgeschlossene nicht gezeigt. Zeigen“.
- **Neues springt nicht hinein:** „2 neue Personen. Zeigen“ steht über der Liste, solange jemand etwas gewählt hat oder rollt. Danach trägt die Zeile „neu seit 1856“.
- **Tastatur:** ↑/↓ wandert, rechts folgt der Seitenblick, die Eingabetaste öffnet die Akte, `/` springt in die Suche, `N` erfasst. Einzelne Buchstaben wirken nur außerhalb von Eingabefeldern; heute gibt es so nur `?` und `/` in der Hilfe, `N` wäre neu.

**Entwurf, Handy**

```
Betroffene 12              Suche
[offen 1][SK I 1][SK II 3][SK III 6] ›     Leiste rollt in sich, die Seite nie quer
------------------------------------------
offen   Unbekannt, Emil      ? ~30  R-012
        kein Zustand         ◆ Verbleib offen
SK I    Muster, Ida          w ~41  R-009
        Bewusstlos, Verdacht auf Schädel-Hirn-Trauma
        UHS Turnhalle, 1816
------------------------------------------
[        Person erfassen        ] [ Mehr ]     fest unten, über der Navigation
```

Tippen auf eine Person zeigt den Seitenblick als eigene Fläche. Zurück führt an dieselbe Stelle. „Mehr“ enthält Karte, Vermisste, Transport, Gliedern, Anzeige, Ausgeben; Vermisste und Transport zeigen dort ihre Zahl. Mit Handschuh entfällt die Zeile „UHS, Zeit“, nie der Zustand.

**Haupttaste:** „Person erfassen“. Sobald im Seitenblick eine Wahl offen ist, wird deren Taste hell und „Person erfassen“ normal. Nie sind zwei hell.

**Direkt an der Sache:** Sichtung, Zustand, Verbleib, Ort, Transport im Seitenblick (Abschnitte 2 und 3). In der Zeile selbst wird nichts mehr umgeschaltet. Das heutige Auswahlfeld „SK III ▼“ liegt auf dem Weg jedes Klicks.

**Zustände**

| Lage | Was da steht |
| --- | --- |
| leer | „Noch keine Person erfasst.“ mit „Person erfassen“ und „Vermisst melden“ |
| Filter ohne Treffer | „Keine Person mit SK I. Alle zeigen“ |
| lädt | Zeilen als Platzhalter, Leiste ohne Zahlen, nie eine Null |
| Netz weg | „Stand 1902, ohne Verbindung“. Fehlende Felder heißen „nicht geladen“. Vorgemerkte Personen stehen oben als „R-…, vorgemerkt“ |
| kein Recht zu schreiben | Liste bleibt, statt der Haupttaste steht der Grund |
| Modul gesperrt | Seite sagt, wer freigeben kann; kein leerer Rahmen |
| geschwärzt | Wort „geschwärzt“ im Feld, nicht „—“ |
| sehr viele | Gruppen klappen einzeln zu, Überschrift klebt beim Rollen, gerendert wird nur das Sichtbare |

**Zeitlinie:** links „R-012 erfasst“, „R-009 auf SK I“, rechts erwartete Rettungsmittel („1920 RTW für R-009“, steht schon in der Liste: `api/types.generated.ts:9647`). Nur R-Nummern, nie Namen, nie Befunde. Dichte Zeiten werden gebündelt: „5 Personen erfasst“.

**Entfällt:** Reiter „Erfasst/Betroffen/Verstorben“ als Reiter (jetzt unter Anzeige, Status), Raster als Kachelfläche, Seitenleiste, Zeilenmenü (seine Einträge stehen im Seitenblick), Schalter „Nur Lücken zeigen“ (jetzt „Verbleib offen“ vorn und „Fundort offen“ unter Anzeige). Keine Funktion fällt weg.

---

## 2. Seitenblick (neu)

**Form:** Teil des Bestands, keine eigene Seite. **Aufgabe:** Eine Person handhaben, ohne ihre Akte zu öffnen. Das brauchen alle, die eine Liste abarbeiten.

**Was heute bricht**
- Jede Handlung aus der Liste öffnet einen Dialog oder die ganze Akte. Jeder Abruf der Akte ist eine Zeile im Zugriffsprotokoll.
- Die Vorschau der Sprungpalette und die Schublade im Grundriss laden heute das volle Detail (`personen/PersonVorschau.tsx`, `personen/PersonDetailDrawer.tsx`). Wer nur die richtige Person sucht, steht danach im Protokoll.

**Entwurf**
- Er zeigt nur, was die Liste schon hat: Sichtung mit Zeit, Name, Nummern, Alter, Zustand, Ort, Verbleib, Transport, Rettungsmittel, Anlass, versorgende Einheit, Kontamination, Kostform und Unverträglichkeiten.
- Nicht dabei sind Verlauf, Maßnahmen, Verletzungen, Dateien. Dort steht: „Verlauf und Maßnahmen in der Akte“. So hält niemand „nichts da“ für „nichts geschehen“.
- Adresse, Melder und Notiz stehen hinter „Weitere Angaben“, damit beim Blick über die Schulter weniger offen liegt.
- Er folgt den Pfeiltasten sofort und löst dabei keinen Abruf aus.
- Eine begonnene Eingabe bleibt an ihrer Person. Blättern geht weiter, in der Zeile steht „R-009: Verbleib angefangen. Weiter, Verwerfen“ (wie `16-dialoge.md`, Abschnitt 4). So landet nie eine Eingabe bei der falschen Person.
- Derselbe Baustein ersetzt Palettenvorschau und Schublade im Grundriss. „Akte öffnen“ bleibt überall der eine bewusste Schritt.
- Ab etwa 1100 Punkten Breite steht er neben der Liste, darunter als eigene Fläche. Er richtet sich nach dem Platz, nicht nach dem Gerät.

**Haupttaste:** die der offenen Wahl. Ohne offene Wahl hat er keine helle Taste. **Zeitlinie:** wie Liste, die Marken der gewählten Person treten hervor.

---

## 3. Sichtung (ein Griff überall)

**Form:** Erfassung, eingebettet in Seitenblick, Akte, Aufnahme und Gerät. **Aufgabe:** Eine Kategorie setzen, in Sekunden, mit Handschuh. Das tun Sichtende und die Leitung der Hilfsstelle.

**Was heute bricht**
- Dieselbe Wahl steckt in drei Hüllen: Popover der Zeile, Dialog, Fläche in der Akte (`personen/ZeilenSichtung.tsx`, `personen/SichtungDialog.tsx`, `personen/PatientenkopfPaneele.tsx`).
- Am Gerät liegt der helle Knopf „Übernehmen“ direkt über dem hellen „Erfassen“ der Notiz (Handbuch `geraet-uhs/sichtung.dunkel.png`).
- Der Prototyp kennt „unverletzt“ nicht (`app.js:98`). Er schreibt sofort, obwohl SK I alle benachrichtigt, die Betroffene lesen dürfen (`src/routes/einsatz_person.rs:126-144`).

**Entwurf**

```
Sichten: Muster, Ida, R-009                              bisher SK II, 1816
[ SK I  ][ SK II  ][ SK III ][ SK IV     ][ tot        ][ unverletzt     ]
[ akut  ][ schwer ][ leicht ][ abwartend ][ verstorben ][ ohne Verletzung]
Grund (freiwillig) ______________      Bestätigt von (nur am Gerät) ________
[ R-009 auf SK I sichten ]   Verwerfen
Ins ETB: „Person R-009: Sichtung SK I“. Hinweis „Sichtung I“ an alle, die Betroffene lesen.
```

- Sechs Flächen, immer Ziffer und Wort, immer in den festen Farben, in jedem Licht gleich. Keine ist vorgewählt, der Fokus liegt nicht auf SK I. Die bisherige trägt „bisher“.
- **Zwei Griffe:** Fläche wählen, dann die Haupttaste mit Nummer und Kategorie. Ein einzelner Fehlgriff mit Handschuh löst sonst Eintrag und Hinweis aus. Zurücknehmen geht nur mit einer zweiten Sichtung.
- Tasten 1 bis 4, `T`, `U` wählen, die Eingabetaste übernimmt. Sie wirken nur bei offener Sichtung.
- „tot“ fragt nicht in einem Dialog nach. Unter der Fläche erscheint „Status auch auf verstorben setzen“, nicht angehakt. Heute kommt dieser Hinweis erst danach in der Akte (`pages/PersonenDetailPage.tsx:488-522`). Er bleibt dort für Altfälle.
- **Form der Marke:** Eine Sichtung ist überall eine gefüllte Fläche mit Schrift. Gewählt heißt: Haken und dicker heller Rand. Die Regel „gefüllt = unquittiert“ gilt ausdrücklich nicht für Sichtung.
- Handy: zwei Spalten, drei Reihen. Die Haupttaste sitzt unten. Handschuh: jede Fläche 72 Punkte hoch, 16 Punkte Abstand.
- Keine Mehrfachauswahl, keine Sammelsichtung.

**Zustände:** Netz weg: „vorgemerkt, 1902“, die Taste heißt „vormerken“. Hat inzwischen jemand anderes gesichtet: „1901 von UHS Turnhalle auf SK II gesichtet“ steht über der Wahl, die eigene Wahl bleibt stehen. Kein Recht: Flächen fehlen, die Marke bleibt, der Grund steht daneben.

**Haupttaste:** „R-009 auf SK I sichten“. **Zeitlinie:** nach dem Übernehmen eine Marke „R-009 auf SK I“. **Entfällt:** Dialog und Popover.

---

## 4. Person erfassen (Aufnahme)

**Form:** Erfassung. **Aufgabe:** Eine Person in unter 20 Sekunden anlegen und gleich die nächste. Das tun Sichtende am Tablet, Funker nach Durchsage, Betreuende an der Tür. Die 20 Sekunden sind das Ziel, nicht gemessen.

**Was heute bricht**
- Vier Wege nebeneinander: Seite, Dialog, Kurzeingabe, „Versorgt und entlassen“. Dazu „Vermisst melden“.
- „Zustand/Verdacht“ und der Name liegen unter „Weitere Angaben“ (Rundgang `036-e-personen-aufnahme.png`). In der Betreuungsstelle ist der Name die Hauptsache und trotzdem versteckt (Handbuch `geraet-betreuungsstelle/aufnahme.dunkel.png`).
- Das Geschlecht ist eine Klappliste, obwohl es nur vier Werte hat (`personen/AufnahmeFelder.tsx:298-309`).
- Zwei Speicherknöpfe. „Strg+↵“ steht auch am Handy.
- „Weitere Angaben“ ist auf jedem Gerät gleich, obwohl jede Stelle andere Angaben zuerst braucht.

**Entwurf, Rechner:** Die Erfassung öffnet dort, wo sonst der Seitenblick steht. Die Liste bleibt sichtbar.

```
[Angetroffen]  Vermisst  Versorgt und entlassen                            Schließen
Schnell:  Kowalski, Anna w 34 sk3 @Turnhalle_                   füllt die Felder darunter
[ SK I ][ SK II ][ SK III ][ SK IV ][ tot ][ unverletzt ]            ohne Wahl: offen
[ weiblich ][ männlich ][ divers ][ unbekannt ]      Alter ~ [34]
Zustand / Verdacht  __________________________
Fundort  Turnhalle     Ort suchen   Auf Karte wählen   Mein Standort    [x] stehen lassen
Aufenthalt  [ keiner ][ UHS Turnhalle ][ UHS Schule ]
Name ____________  Vorname ____________
Weitere Angaben: Anlass, Koordinate, versorgende Einheit, Notiz
[ Erfassen  Strg+↵ ]      R-013 erfasst, 1903.  Öffnen
```

- **Eine Taste.** „Erfassen“ speichert, leert das Formular und bleibt offen. Die Quittung mit der neuen Nummer steht daneben, bis die nächste kommt. Das vereint „Erfassen“ und „Speichern und nächste“. „Schließen“ beendet die Serie.
- **Kurzeingabe wird die oberste Zeile.** Sie füllt die Felder sichtbar aus, statt eine eigene Vorschau zu haben. Unverstandenes wird im Text markiert und hält „Erfassen“ auf. Alle heutigen Kürzel bleiben (`personen/personBefehl.ts`). Sie erscheint nur mit Maus und Tastatur.
- **Reihenfolge nach Stelle:** Hilfsstelle und Führung beginnen mit Sichtung. Die Betreuungsstelle beginnt mit Name und Alter, dort ohne Sichtung und Medizinisches wie heute.
- **„Stehen lassen“** am Fundort und Aufenthalt ersetzt „Werte behalten“. Es ist aus, bis jemand es setzt, und das Stehengelassene ist als solches markiert.
- **Mitdenken ohne Entscheiden:** Passt die Eingabe zu einer vermissten Person, steht unter dem Namen „R-004 vermisst: Muster, Ida, w 41. Abgleichen“. Verglichen wird nur mit der schon geladenen Liste, nie über einen fremden Dienst. An Geräten entfällt das, sie kennen nur ihre Stelle. Eine Prüfung auf Doppelte habe ich heute nicht gefunden.
- Nichts ist Pflicht im Fall „Angetroffen“. „R-013, unbekannt, offen“ ist eine gültige Person.

| Fall | Zuerst | Pflicht | Haupttaste | Folge steht darunter |
| --- | --- | --- | --- | --- |
| Angetroffen | Sichtung, Geschlecht, Alter, Zustand, Ort | keine | „Erfassen“ | bei SK I: Hinweis an alle, die Betroffene lesen |
| Vermisst | Name, Alter, Geschlecht, zuletzt gesehen, vermisst seit, Melder | eine Angabe | „Vermisst melden“ | „Alarm an alle, die Betroffene lesen, nur mit R-Nummer“ |
| Versorgt und entlassen | Anlass, bis zu drei Maßnahmen, versorgt von | Anlass | „Versorgt und entlassen“ | ein ETB-Eintrag, keine offene Person |

**Handy:** ganze Fläche. Sichtung in zwei Spalten, Geschlecht in einer Reihe, Alter mit Zifferntastatur. Die Haupttaste klebt über der Tastatur, die Quittung direkt darüber. Mit Handschuh liegen Fundort und Name unter dem ersten Bild, Sichtung, Geschlecht und Alter nicht. Die Navigation unten tritt während der Aufnahme zurück.

**Zustände:** Netz weg: Taste „Vormerken“, Quittung „vorgemerkt, Nummer folgt“. Fehler beim Speichern: Eingaben bleiben, Grund steht an der Taste. Ungespeichertes beim Verlassen bleibt im Arbeitsspeicher und wird als „angefangene Aufnahme“ angeboten; es liegt nie im Gerätespeicher, Neuladen und Abmelden räumen es. Kein Recht: Vorgang öffnet nicht, der Grund steht an der Taste in der Liste.

**ETB:** Automatische Sätze nennen nur die Nummer. Der Prototyp schreibt heute den Namen hinein (`app.js:241`); das muss vor der Übernahme weg, weil sich ein ETB-Eintrag nicht löschen lässt.

**Zeitlinie:** Während der Aufnahme eine schmale Zeile, nur Uhr und Verbindung. Danach eine Marke „R-013 erfasst“.

**Entfällt:** eigene Dialoge für alle drei Fälle, zweiter Speicherknopf, Band der Kurzeingabe über der Liste. Die Adresse `/personen/aufnahme` bleibt als Sprungziel.

---

## 5. Akte (eine Person)

**Form:** Akte. **Aufgabe:** Alles über eine Person wissen und den nächsten Schritt tun. Das brauchen Behandelnde bei der Übergabe, die Leitung bei Rückfragen, die Betreuung bei Angehörigen.

**Was heute bricht**
- Die einzige helle Taste ist „Erfassen“ der Notiz, also die unwichtigste Handlung (Rundgang `fuekw/084-e-personen-12.png`). Bei der ungesichteten R-012 steht „ungesichtet“ in einem Kasten, der nicht nach Taste aussieht.
- Dreizehn „+“-Verweise in zwei Reihen, alle gleich laut. Die halbe Breite bleibt leer, der Verlauf beginnt erst bei etwa 490 von 900 Punkten (gleiches Bild).
- Am Handy stehen zwei gleich aussehende Punktmenüs nebeneinander. Sichtung, Zustand und Aufenthalt füllen den ersten Schirm (Rundgang `handy/084-e-personen-12.png`).
- Beim Rollen verschwindet, um wen es geht. Der Name ist nur in der Ortsleiste.

**Entwurf, Rechner**

```
‹ Betroffene   [SK I]  Muster, Ida     w ~41   R-009   PAT 4711   UHS Turnhalle, Platz 3    Mehr
               kontaminiert: nein      gesichtet 1816 von A. Probe                 klebt oben
----------------------------------------------------------------------------------------------
Nächster Schritt                                          | Verlauf                 neu oben
Zielklinik fehlt. Transport ist seit 1840 angemeldet.     | 1840 Transport Priorität 1
[ Zielklinik für R-009 eintragen ]                        | 1822 Zugang gelegt      aufheben
Sichten   Verbleib   Verlegen   Maßnahme   Verletzung     | 1816 SK I, war SK II
                                                          | 1816 UHS Turnhalle
Versorgung                                                | 1809 erfasst, nachgetragen 1812
 Zustand       Bewusstlos, Verdacht auf SHT   [ändern]    |
 Anlass        Sturz                          [ändern]    | Notiz ______________________
 Verletzungen  1 Kopf, schwer        (Figur)  [ergänzen]  | nicht änderbar, nicht im ETB
 Transport     Priorität 1, liegend, PZC …    [ändern]    |                 Notiz eintragen
 Rettungsmittel RTW erwartet 1920             [anzeigen]  |
Angaben   Name, Geburtsdatum, Adresse, Melder, Kost …     |
Bezüge 1   Dateien 2   Zugriffe                           |
```

- **Nächster Schritt** folgt nur aus fehlenden Angaben. Er ist nie ein medizinischer Rat. Die Begründung steht darüber.

| Was fehlt | Haupttaste |
| --- | --- |
| Sichtung | „R-012 sichten“ |
| Aufenthalt und Verbleib | „R-012 in Hilfsstelle aufnehmen“ (ohne Netz gesperrt), daneben „Verbleib festlegen“ |
| Zielklinik bei Transportstand | „Zielklinik für R-009 eintragen“ |
| Abfahrt bei gesetzter Zielklinik | „Transport von R-009 erfassen“ |
| Übergabe bei „unterwegs“ | „Übergabe von R-009 quittieren“ |
| Person vermisst, Vorschlag offen | „Abgleich zu R-004 ansehen“ |
| nichts | keine helle Taste; „Versorgung abgeschlossen, 1950“ |

- **Fester Kopf:** Sichtung, Name, Nummern, Alter, Ort, Kontamination. Er bleibt beim Rollen stehen. Die Nummer steht zusätzlich in jeder Haupttaste.
- **Ein Vorgang, eine Fläche:** Ein Tipp auf „Verbleib“ öffnet die Fläche an der Stelle des nächsten Schritts, nicht unter dem Kopf und nicht als Dialog. Immer nur eine ist offen.
- **Verlauf ist die Lebenslinie der Person** und steht von Anfang an im Bild. Notizen entstehen dort. „Notiz eintragen“ ist eine normale, keine helle Taste.
- **Leere Angaben** werden eine Zeile: „Nicht angegeben: Anlass, PAT-Nummer, Kontamination“. Jedes Wort ist tippbar.
- **Angaben** werden feldweise geändert, mit sichtbarem Übernehmen. Ist der Wert inzwischen fremd geändert, stehen beide da: „Eigene Eingabe“ und „1903 von S1: …“. Nichts wird still überschrieben.
- **Ein Menü „Mehr“** statt zwei: Druckansicht, Status setzen, Stornieren. Verstorben und Stornieren verlangen eine zweite Handlung mit Nummer und Name. Aufgehobenes bleibt im Verlauf stehen, mit Zeit des Aufhebens.
- **Liste bleibt als schmale Spalte** ab 1440 Punkten, wenn man aus ihr kommt. ↑/↓ wandert, erst die Eingabetaste lädt die nächste Akte.
- Beim Öffnen steht einmal im Kopf: „Zugriff protokolliert, 1903“. Adresse und Tab-Titel tragen nur die Nummer.

**Alle Vorgänge an der Person, eine Form**

| Vorgang | Felder | Haupttaste | ohne Netz |
| --- | --- | --- | --- |
| Verbleib | Art als Flächen: Transport, Notunterkunft, Entlassung vor Ort, verbleibt vor Ort, Verbleib des Leichnams; dann nur die Felder dieser Art. Weitere: Einsatznummer der Leitstelle, gegen Rat, Unterschrift, Notiz | „R-009 Transport ins … erfassen“ | vormerken |
| Übergabe | Ziel, übergeben um | „Übergabe von R-009 quittieren“ | vormerken |
| Transport | Priorität und Art als Flächen, Fachrichtung, Indikation, Dringlichkeit („aus Sichtung“); PZC entsteht sichtbar daneben | „Transportstand übernehmen“ | vormerken nur, solange der volle Stand geladen ist; nach Neustart ohne Netz gesperrt, sonst löscht der gekürzte Stand PZC und Fachrichtung |
| Maßnahme | Flächen, durchgeführt um | „Maßnahme erfassen“ | vormerken; Aufheben gesperrt |
| Verletzung | Figur, dann Art, Schwere freiwillig; Region auch als Liste | „Verletzung erfassen“ | vormerken; Aufheben gesperrt |
| Aufnehmen, Verlegen, Austragen | Hilfsstelle, Platz. Austragen sofort, „Rückgängig“ 10 Minuten | „R-009 in Hilfsstelle … aufnehmen“ | gesperrt mit Grund (`offline/queue.ts` kennt es nicht) |
| Anlass, Zustand, versorgt von, PAT-Nummer, Kontamination | ein Feld an Ort und Stelle | „Übernehmen“ | nur Anlass vormerken, sonst gesperrt mit Grund |
| Rettungsmittel | führt zu den Nachforderungen, vorbelegt mit R-009 | „Rettungsmittel anfordern“ | gesperrt mit Grund |

Medizinisches geht nie ins ETB. Unter jeder Taste steht, ob ein ETB-Satz entsteht, und wie er lautet. Bei „Maßnahme“ steht: „nur in der Akte“.

**Handy**

```
‹  [SK I]  Muster, Ida               Mehr      klebt oben
   w ~41  R-009  UHS Turnhalle
Zielklinik fehlt.
Zustand  Bewusstlos, Verdacht auf SHT
Verlauf  1840 Transport Priorität 1
         1822 Zugang gelegt            alle 5
Versorgung ›   Angaben ›   Dateien 2 ›   Zugriffe ›
[ Zielklinik für R-009 eintragen ] [ Weitere ]    fest unten
```

„Weitere“ zeigt Sichten, Verbleib, Verlegen, Maßnahme, Verletzung, Notiz als große Flächen. Die Zeitlinie des Einsatzes ist hier eine schmale Zeile. Im Prototyp schneidet sie die Wahl des Verbleibs ab (`kritik/handy-betroffene-akte.png`).

**Zustände:** lädt: Kopf aus der Liste sofort, Rest als Platzhalter. Netz weg: „nicht geladen“ je Feld, Vormerkbares bleibt bedienbar. Storniert, während offen: Banner im Kopf, alle Tasten gesperrt, über den protokollfreien Stand (ADR-0066). Sonst lädt nichts nach; „Neu laden“ sagt, dass es protokolliert wird. Kein Recht: Seite nennt nur R-Nummer und Grund. Langer Verlauf: die letzten zehn, dann „alle 34 zeigen“.

**Haupttaste:** die des nächsten Schritts; ist ein Vorgang offen, dessen Taste. **Zeitlinie:** unten läuft weiter die Linie des Einsatzes, die Marken dieser Person treten hervor (nur „R-009“, keine Befunde). Ihre eigene Zeit steht im Verlauf, nur dort mit Medizinischem.

**Entfällt:** großer Sichtungsbalken, zwei „+“-Reihen, zweites Punktmenü, eigener Kasten Aufenthalt. Fotos und Dateien, Bezüge zu Tier und Schaden, Zugriffe, Haushalt, Kostform, „Auf Lagekarte verorten“ bleiben in der Akte.

---

## 6. Vermisste und Abgleich

**Form:** Handlung. **Aufgabe:** Ist die gesuchte Person schon bei uns? Das fragt S1 oder die Auskunft, wenn Angehörige anrufen oder jemand Unbekanntes eintrifft.

**Was heute bricht**
- Vorschlagen geht nur im Reiter „Vermisst“, über eine Klappliste mit „R-… Name“. Die Auswahl speichert sofort (`personen/personenSpalten.tsx:962-993`).
- Entschieden wird an anderer Stelle, in der Akte der vermissten Person. Dort steht nur die Nummer der anderen (`pages/PersonenDetailPage.tsx:536-600`). Zum Vergleichen muss man beide Akten öffnen: zwei Protokollzeilen und viel Gedächtnis.
- Offene Vorschläge sieht niemand in der Liste. Die Listenantwort kennt sie nicht, nur das Detail.
- Für den Reiter mit Einträgen und für den Abgleich gibt es kein Bild; die Vorführdaten haben null Vermisste.

**Entwurf, Rechner**

```
Vermisste 1    aufgeklärt 2                                              [ Vermisst melden ]
----------------------------------------------------------------------------------------------
R-004  Muster, Ida  w 41                    | Wen vergleichen?   Suchen: R-Nummer, Name, Ort
vermisst seit 1530, 3 h 33 min              | R-009  Muster, Ida  w ~41   gleiches Alter, Geschl.
zuletzt: Mühlbachweg                        | R-007  unbekannt    w ~45   Fundort 400 m entfernt
Melder: Bruder, Rufnummer in der Akte       |
----------------------------------------------------------------------------------------------
                 Vermisst R-004        Angetroffen R-009
Name             Muster, Ida           Muster, Ida             gleich
Alter            41                    ~41                     passt
Zuletzt / Fund   Mühlbachweg           Brückenstraße           anders
Zeit             seit 1530             erfasst 1809            passt
Notiz            rote Jacke            —                       fehlt
[ R-004 und R-009 als dieselbe Person vorschlagen ]     Nicht dieselbe Person
```

- **Nebeneinander aus der Liste.** Alle verglichenen Felder liegen schon in der Listenantwort. Der Vergleich öffnet keine Akte und erzeugt keine Protokollzeile. Ob das Protokoll diesen Vergleich trotzdem festhalten soll, muss die Datenschutzregel klären; nicht geprüft.
- **Reihenfolge mit Gründen:** Geschlecht, Alter, Ort, Zeit. Die Gründe stehen als Wörter da. Kein Prozentwert, keine Vorauswahl.
- **Zwei Rollen, ein Ort:** Wer schreiben darf, schlägt vor. Wer entscheiden darf (Recht „Personendaten-Protokolle und Exporte“), sieht an derselben Stelle „R-004 und R-009 sind dieselbe Person“ und „Vorschlag verwerfen“. Wer nicht darf, liest: „wartet auf Entscheidung, dafür ist das Datenschutzrecht nötig“.
- Unter der Entscheidung steht der ETB-Satz, den der Server schon heute schreibt: „Vermisstmeldung R-004 aufgeklärt — identisch mit R-009“ (`src/routes/einsatz_person.rs:2927`). Dazu die Folge: R-004 wird abgemeldet.
- Offene Vorschläge stehen auch im Überblick als Handlung, nur mit Nummern.
- Der Vergleich startet auch umgekehrt: aus dem Seitenblick einer Angetroffenen („Mit Vermissten vergleichen“) und aus der Aufnahme.

**Haupttaste:** ohne Wahl „Vermisst melden“, mit gewähltem Paar die Taste des Paars.

**Handy:** Liste, dann Kandidaten, dann Vergleich, je eine Fläche. Beim Vergleich steht je Merkmal eine Zeile mit beiden Werten untereinander.

**Zustände:** leer: „Niemand ist als vermisst gemeldet.“ Keine Kandidaten: „Noch keine passende Person. Alle Angetroffenen zeigen“. Netz weg: vergleichen geht mit dem, was da ist; Fundort und Notiz heißen „nicht geladen“; vorschlagen gesperrt mit Grund.

**Zeitlinie:** „R-004 vermisst seit“ und „R-004 aufgeklärt“. **Braucht vom Server:** offene Abgleiche in der Liste. **Entfällt:** Klappliste je Zeile, Abgleichdialog, Entscheidung nur in der Akte (dort bleibt ein Verweis).

---

## 7. Transport (heute „Anmeldung“)

**Form:** Handlung. **Aufgabe:** Patienten der Leitstelle vorlesen, Zielklinik zurückbekommen, eintragen. Das tut eine Person am Telefon oder Funk, mit einer Hand am Hörer.

**Was heute bricht:** Die Zielklinik hat einen eigenen Dialog mit genau einem Feld (`personen/AnmeldeAnsicht.tsx`). Alter und Ort fehlen, obwohl die Leitstelle danach fragt (Handbuch `betroffene/anmeldung.dunkel.png`; dass sie fragt, ist meine Annahme). Der Name „Anmeldung“ klingt nach Einloggen.

**Entwurf**

```
Transport   ohne Zielklinik 3   angemeldet 2   unterwegs 1                Druckansicht
----------------------------------------------------------------------------------------
> 1  R-009  PZC 252 41 1   w 41   Schädel-Hirn-Trauma   UHS Turnhalle   RTW 1920
     Zielklinik  [ Klinikum Musterstadt_____ ]   [ R-009 anmelden ↵ ]
  2  R-002  PZC …          m 71   Atemnot               UHS Turnhalle   kein Rettungsmittel
     Zielklinik fehlt
```

- Die Zeile, die gerade vorgelesen wird, ist groß (20 Punkte) und trägt das Eingabefeld. Eingabetaste übernimmt und springt zur nächsten ohne Ziel.
- Reihenfolge wie heute: PZC-Dringlichkeit, Transportpriorität, älteste Sichtung (`personen/anmeldeliste.ts`).
- Bereits genannte Kliniken erscheinen als Vorschlag mit Zahl: „Klinikum Musterstadt, heute 2“.
- Danach bietet die Zeile den Folgeschritt an: „Transport erfassen“, dann „Übergabe quittieren“. „Unterwegs“ ist neu hier und stand bisher nur in Liste und Akte.
- Namen stehen nicht in dieser Ansicht, wie heute. „Akte öffnen“ bleibt.

**Haupttaste:** „R-009 anmelden“ in der aktiven Zeile, nur dort. **Handy:** eine Person je Schirm, vor und zurück unten. **Zustände:** leer: „Niemand wartet auf einen Transport.“ Netz weg: Die Zielklinik wird vorgemerkt, solange der volle Stand geladen ist. Nach Neustart ohne Netz stehen PZC und Fachrichtung als „nicht geladen“ da und das Feld ist gesperrt mit Grund, wie heute (`personen/AnmeldeAnsicht.tsx:162-168`). Zwei melden dieselbe Person an: Die Zeile zeigt „1904 von S1: Klinikum Nord“, die eigene Eingabe bleibt stehen. Kein Schreibrecht: Liste ohne Eingabe, der Grund oben. Ohne PZC: „PZC fehlt: Fachrichtung eintragen“. **Zeitlinie:** erwartete Rettungsmittel rechts, Übergaben links. **Entfällt:** Dialog mit einem Feld.

---

## 8. Karte der Betroffenen

**Form:** Karte. **Aufgabe:** Wo wurden sie gefunden, wo häuft es sich? Für Einsatzleitung und S2. Kein Bild vorhanden.

- Gleicher Kopf, gleiche Sichtungsleiste, gleicher Filter wie die Liste. Umschalten verliert nichts.
- Zeichen tragen Sichtung als Farbe und Ziffer. Nahe Zeichen bündeln sich mit Zahl; das Bündel nennt die schwerste Kategorie.
- Links eine schmale Liste „ohne Koordinate 4“. Heute wird nur die Zahl genannt.
- **Neu:** Person dort antippen, dann in die Karte tippen, dann „Fundort für R-012 setzen“. Heute führt der Weg über Akte oder Lagekarte (`personen/BetroffeneKarte.tsx`). Kein Ziehen nötig; die Koordinate lässt sich auch eintippen.
- Tippen auf ein Zeichen öffnet den Seitenblick, keine Akte.
- **Haupttaste:** „Person erfassen“, beim Verorten „Fundort für R-012 setzen“. **Zustände:** Karte aus: Liste nach Ort mit Satz „Karte nicht verfügbar“. Netz weg: „Fundorte nicht geladen“, nicht „keine Fundorte“. Kein Fundort: leere Karte des Einsatzorts mit Satz. **Zeitlinie:** wie Liste.
- Am Handy liegt die Liste „ohne Koordinate“ hinter ihrer Zahl. Adressen und Orte gehen an keinen fremden Dienst.

---

## 9. Ausgeben: PASS, CSV, Drucke, Zugriffe

**Form:** Dokument. **Aufgabe:** Personendaten bewusst herausgeben und später sagen können, wer es war. Für Einsatzleitung und S1.

**Was heute bricht:** Druckansicht, CSV, PASS-Liste und Listenzugriffe liegen im selben Punktmenü wie „Versorgt und entlassen“ (`pages/PersonenPage.tsx:1370-1423`). Die Anmeldeliste gibt es nur aus der Ansicht „Anmeldung“. Dass ein Abruf protokolliert wird, steht erst auf der Druckseite (Rundgang `056-e-personen-druck.png`). Bilder der Dialoge PASS und Listenzugriffe fehlen.

**Entwurf:** eine Seite, links die Wahl, rechts, was darin steht und wer es sehen wird. Es werden vorher keine Namen gezeigt.

| Ausgabe | Inhalt | wer | Protokoll |
| --- | --- | --- | --- |
| Betroffenenliste, Druck | aktueller Filter, als Satz genannt | wer die Liste lesen darf | Druck |
| Betroffenenliste, CSV | wie Druck | Datenschutzrecht (`incident:privacy`) | Export |
| Anmeldeliste, Druck | alle mit Transportstand | wie heute | wie heute |
| PASS-Liste, Druck oder CSV | zehn Spalten mit Anschrift | Datenschutzrecht | eigener Eintrag, Zweckbindung vorher sichtbar |
| Personenblatt | eine Person, aus der Akte | wie Akte | Druck |

- **Haupttaste** nennt Ding und Zahl: „Liste mit 12 Personen drucken“, „PASS-Liste mit 12 Personen ausgeben“. Darunter: „Wird mit deinem Namen protokolliert.“
- Rechts darunter „Letzte Ausgaben“ (die heutigen Listenzugriffe), nur mit Datenschutzrecht (`src/routes/einsatz_person.rs:2184-2188`).
- Die Druckseiten selbst bleiben schwarz auf weiß und beim Öffnen frisch geladen.
- **Zustände:** kein Recht: Zeile bleibt mit Grund stehen. Netz weg: alles gesperrt, „Ausgeben braucht Verbindung“. Leer: Taste gesperrt mit Grund. **Handy:** Liste, dann Einzelseite. **Zeitlinie:** Ausgaben erscheinen dort nicht. **Entfällt:** PASS-Dialog, Schublade Listenzugriffe, die Menüeinträge dazu.

---

## 10. Gekoppelte Geräte: Patienten (UHS), Betroffene (Betreuungsstelle)

**Form:** Bestand, aus denselben Bausteinen wie Abschnitt 1. **Aufgabe:** Wer ist bei uns, wer kommt zuerst dran?

**Was heute bricht:** Das UHS-Bild ist ruhig und gut lesbar (Handbuch `geraet-uhs/patienten.dunkel.png`), Seitenblick und direkte Handlung fehlen. In der Betreuungsstelle steht an jeder Zeile gelb „Fundort offen“, obwohl alle hier sind (Handbuch `geraet-betreuungsstelle/betroffene.dunkel.png`). Das ist ein Hinweis ohne Handlung. „Aufnehmen“ gibt es doppelt, oben und unten.

| | UHS | Betreuungsstelle |
| --- | --- | --- |
| Kopf | Sichtungsleiste, nur eigene Stelle | „3 hier, 5 weitergezogen“ |
| Reihenfolge | ungesichtet, SK I bis IV, tot, unverletzt; dann Priorität, dann Wartezeit | zuletzt gekommen |
| Zeile | Sichtung, Person, Zustand, Platz, wartet seit | Person, Kostform, Haushalt, hier seit |
| Haupttaste | „Patient aufnehmen“ | gezählt „Belegung melden“, namentlich „Haushalt registrieren“ (`08-stellen.md`, Abschnitt 7); „Person aufnehmen“ steht daneben |
| im Seitenblick | Sichten, Verlegen, Verbleib, Maßnahme, Transport | Weitergezogen nach …, Angaben |
| nie dort | Status, Storno, Abgleich, Ausgeben, fremde Stellen | dazu keine Sichtung, kein Anlass, kein Zustand |
| zweite Gruppe | „Ausgetreten 4“, zugeklappt | „Weitergezogen 5“, zugeklappt |

- „Bestätigt von“ steht einmal fest unter der Haupttaste, freiwillig und ohne Vorauswahl. „Name stehen lassen“ gibt es nicht, damit niemand unter fremdem Namen bestätigt.
- „Fundort offen“ entfällt an der Betreuungsstelle. Kostform und Haushalt in der Zeile sind neu; ob das Gerät beide Felder bekommt, ist nicht geprüft.
- „Versorgt und entlassen“ ist an der UHS ein Fall der Aufnahme.
- Am Handy der Einheit bleibt „Kontakte“ mit „Entlassen“, „Zur UHS“, „RTW nötig“ unverändert ohne Personalien. Es nutzt dieselben Anlass- und Maßnahmenflächen.
- **Zustände:** leer: „Niemand hier.“ Netz weg: enger eigener Stand mit Uhrzeit, Aufnehmen vormerkbar. Kopplung läuft aus: Hinweis im Kopf. **Zeitlinie:** nur Uhr und Ereignisse der eigenen Stelle. Grundriss und Material gehören zu anderen Ansichten.

---

## Was der Server dafür neu können müsste

1. Offene Abgleiche in der Personenliste (Abschnitt 6).
2. „tot“ und Status „verstorben“ in einem Schritt (Abschnitt 3); sonst zwei Schritte nacheinander, bei Fehler des zweiten sichtbar.
3. Vergleich beim Transportstand: Er wird als Ganzes geschrieben, eine Prüfung auf fremde Änderung habe ich in `crates/lifeline-fachmodule/src/person/transport_repo.rs` nicht gefunden. Ohne sie gewinnt still der Letzte (MP1).
4. Der Rest von Liste, Seitenblick und Vergleich kommt aus der heutigen Listenantwort (`api/types.generated.ts:8578` ff.).

## Wo Richtung und Formen nicht tragen

- „Bestand folgt der Auswahl“ darf bei Personen nie die Akte laden. Deshalb der Seitenblick als eigene Stufe zwischen Liste und Akte.
- „Gefüllt = unquittiert, umrandet = quittiert“ gilt nicht für Sichtung. Eine Marke SK I ist immer gefüllt, auch wenn alle sie kennen.
- Zeitlinie, Schnellerfassung und Navigation nehmen am Handy im Prototyp rund 220 von 844 Punkten (`kritik/handy-betroffene.png`). In Liste, Aufnahme und Akte muss die Linie eine schmale Zeile werden.
- Die ETB-Schnellerfassung unten steht neben der Kurzeingabe für Personen. Ein Name in der falschen Zeile steht für immer im ETB. Auf diesen Seiten ist sie zu und öffnet nur auf Tastendruck; ihre Taste „Eintragen“ ist dort nicht hell.
- „Genau eine helle Taste je Ansicht“ muss heißen: genau eine zu jedem Zeitpunkt. Sie wandert zur begonnenen Wahl.

## Gegenprüfung

- Geprüft: 11 Belegstellen am Code, Bilder 035 und 084 (Führungswagen). Sie treffen zu.
- Behoben: Zielklinik ohne Netz vormerken hätte nach einem Neustart PZC und Fachrichtung gelöscht.
- Behoben: Aufnehmen, Verlegen, Austragen und Rettungsmittel gehen ohne Netz nicht; vorher „nicht geprüft“.
- Behoben: „Hinweis an alle“ stimmt nicht, er geht nur an Leser der Betroffenen. PASS, CSV und Zugriffe hängen am Datenschutzrecht, nicht an der Einsatzleitung.
- Behoben: Der Seitenblick hielt bei angefangener Eingabe fest, `04` und `16` blättern weiter. Angefangenes lag ohne Grenze.
- Offen: `13-geraete.md:180` hat zwei Aufnahmetasten, hier ist es eine. Der Vergleich ohne Protokollzeile braucht ein Wort vom Datenschutz.
- Nicht geprüft: Karte, Vermisste mit Einträgen und PASS-Fenster (kein Bild), Lesbarkeit mit Handschuh.
