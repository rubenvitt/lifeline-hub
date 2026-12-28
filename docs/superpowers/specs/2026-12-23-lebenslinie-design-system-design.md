# Lebenslinie: neues Design System für alle Ansichten

Stand 24.12.2026. Freigegeben von Ruben am 24.12.2026, die Annahmen aus Abschnitt 11 gelten. Noch kein Produktcode, keine Regel und keine ADR geändert.

Dazu gehören:

- der bedienbare Prototyp: `docs/design/2026-12-23-neues-design-system/index.html`,
- je Ansicht der Entwurf mit Begründung: `docs/design/2026-12-23-neues-design-system/ansichten/01` bis `17`,
- jede heutige Regel mit Urteil: `…/regeln/a` bis `g`,
- Bausteine und Seitenformen im Einzelnen: `…/bausteine.md`.

**Dieses Dokument geht allen anderen vor.** Die Ansichtsdateien sind unabhängig voneinander entstanden und widersprechen sich an einzelnen Stellen. Abschnitt 6 löst die Widersprüche auf. Das gilt besonders für das Aussehen: Wo eine Ansichts-, Regel- oder Bausteindatei Nachtblau, weiße oder runde Tasten, Unterkanten, farbige Balken oder die Linie mit Ausschlägen nennt, gelten die Regeln 6 bis 11 und Abschnitt 5.5.

## 1. Absicht

Lifeline Hub wird unter Druck bedient: im Führungswagen, am Tablet mit Handschuh, am Handy im Regen, von Leuten, die es selten sehen. Heute verlangt jede Seite eigenes Lesen. Der Grund ist nicht ein Fehler, sondern das System:

- Farbe trägt 53 Bedeutungen. Blau heißt Bedienung, Verweis, Auswahl, Meldung und SK IV.
- Zwischen einzelnem Baustein und ganzer Seite ist nichts vorgegeben. Jede Seite baut ihr Layout selbst, 3.501 Stile von Hand in 636 Dateien.
- Deshalb wachsen Regeln: rund 2.000 Zeilen Text und 88 Wächtertests halten zusammen, was die Bausteine nicht halten.

Ziel ist eine Anwendung, die man in Sekunden versteht: Jede Seite sagt zuerst, was zu tun ist, zeigt Farbe nur, wo die Lage sie braucht, und bedient sich überall gleich.

### Ziele

1. Ein ungeübter Mensch findet auf jeder Ansicht den nächsten Schritt ohne Suchen.
2. Die häufigen Wege brauchen weniger Griffe (Abschnitt 9).
3. Jede Ansicht steht auf einer von 14 Seitenformen und auf 35 Bausteinen. Eine neue Seite braucht kein eigenes Layout.
4. Tag, Dämmerung und Nacht sowie Maus, Finger und Handschuh sind gleichwertig.
5. Regeln stecken im Baustein. Übrig bleibt eine Liste, die man in fünf Minuten liest (Abschnitt 4).

### Nicht-Ziele

- Neue Fachfunktionen, außer wo ein Weg sonst nicht aufgeht (Abschnitt 8).
- Neue taktische Zeichen, andere Sichtungsfarben, andere Fachbegriffe.
- Die Helfer-Apps und die Marketing-Seite.
- Ein allgemeines Komponentenpaket für andere Projekte.

### Woran es scheitert, auch wenn es technisch läuft

- Alt und Neu stehen dauerhaft nebeneinander.
- Neue Wächter und Ausnahmen wachsen so schnell wie die alten fallen.
- Eine Sicherung gegen einen echten Einsatzfehler geht beim Umbau verloren.
- Es sieht moderner aus, und niemand ist schneller.

## 2. Bedingungen, die weiter gelten

Vollständig mit Fundstellen in `grundlagen/bedingungen.md`. Die tragenden:

| Bedingung | Folge im Entwurf |
| --- | --- |
| Bedienbar mit Handschuh | 72 px Ziel, 16 px Abstand, alles unten beim Daumen am Handy |
| Lesbar in Sonne und Dunkelheit | Text 7:1 am Tag und in der Dämmerung, 5:1 in der Nacht, Kanten 3:1 |
| Farbe nie allein | jeder Stand trägt Wort und Form |
| Sichtung und taktische Zeichen nach Norm | in jedem Licht gleich, nie umgefärbt oder abgedunkelt |
| Personenabrufe werden protokolliert | Liste, Suche und Seitenblick laden keine Akte |
| Keine Namen Betroffener im Tagebuch, auf der Wand, in Adressen | nur die R-Nummer |
| Tagebuch ist unveränderlich | Berichtigung und Rücknahme sind neue Einträge |
| Ohne Netz weiterarbeiten | Neues wird vorgemerkt, Bestehendes ändern ist gesperrt und sagt warum |
| Übung immer erkennbar | Band und Wort ÜBUNG in jeder Breite |
| Mehrere arbeiten gleichzeitig | jede Änderung nennt den Wert, den man gesehen hat |

## 3. Wie es gebaut wird: drei Wege

| Weg | Was das heißt | Preis |
| --- | --- | --- |
| A. Weiter feilen | heutige Bausteine behalten, Farben und Abstände nachziehen | Jede Runde seit dem Herbst war dieser Weg. Die Ursache bleibt: Zwischen Baustein und Seite fehlt eine Ebene |
| **B. Neu daneben, Seite für Seite** | neues Fundament in eigenem Ordner; eine Seite ist ganz alt oder ganz neu; mit jeder umgezogenen Seite fällt Altes | mehrere Wochen zwei Systeme in einer App |
| C. Alles auf einmal | langer Zweig, ein Umschalttag | Beim Schriftwechsel am 17.11. waren schon rund 30 Layouttests rot. Niemand könnte den Zweig prüfen |

**Empfehlung: B.** Der Beweis kommt früh: Trägt das System die Kräfteseite auf Führungswagen, Tablet mit Handschuh und Handy, trägt es überall. Wenn nicht, ist eine Seite verloren. Ruben hat die Richtung bestätigt, diesen Weg aber noch nicht ausdrücklich; die Freigabe dieses Dokuments schließt ihn ein.

## 4. Die Regeln

Sechs Sätze tragen das System. Was darunter steht, schärft sie. Zusammen ersetzen sie die Gestaltungs- und Bedienregeln in `frontend/AGENTS.md`; fachliche Regeln ziehen zu ihrem Modul.

### 4.1 Farbe gehört der Lage

1. Rot heißt: Warten schadet, und niemand kümmert sich. Gelb heißt: beachten, noch ist Zeit. Blau heißt bedienbar oder ausgewählt und sagt nichts über die Lage. Sonst ist nichts farbig, auch nicht „in Ordnung“.
2. Rot bedient nie, auch nicht beim Löschen oder Abschließen.
3. Fehlendes ist farblos, gestrichelt und trägt „fehlt“. Gestrichelt heißt überall: noch nicht so.
4. „Nicht beurteilt“, „nicht geladen“ und „keine“ sind drei verschiedene Wörter. „Nichts offen“ steht nur, wenn die Quelle geladen ist.
5. Sichtungsfarben und taktische Zeichen stehen außerhalb: feste Farbe an fester Form.

### 4.2 Bedienbar ist, was einen Rahmen hat oder blau ist

6. Taste, Feld und Wahl tragen einen Rahmen von 1 px, der sich 3:1 abhebt. Ein Verweis ist blau. In Navigation, Menü und Tabellenzeile steht die Bedienbarkeit durch den Ort fest, dort bleibt der Text neutral.
7. Ecken sind hart, die Entscheidung vom 03.12. gilt weiter. Zusammengehörige Möglichkeiten stoßen mit der Maus aneinander; mit Finger und Handschuh haben sie den Abstand aus Regel 23.
8. Höchstens eine Taste ist blau gefüllt. Sie folgt der begonnenen Eingabe und nennt Verb, Ding und wenn nötig Ziel: „R-009 auf SK I sichten“. Nie „Speichern“, „OK“, „Ja“.
9. Gesperrt heißt: kein Rahmen, Schloss, Grund daneben, mit Tab erreichbar.
10. Gleichartiges steht als Tabelle mit ausgerichteten Spalten, nicht als Karten. Kein Kasten im Kasten, kein Schatten, kein Verlauf, kein farbiger Balken am Rand, keine Riesenzahl mit kleinem Etikett, keine Großbuchstaben-Etiketten, keine Ketten mit Mittelpunkt.

### 4.3 Zeit läuft auf einer Linie

11. Links war, rechts kommt, die Uhr steht dazwischen. Schlichte Balken zeigen die Einträge je fünf Minuten, Striche die Termine. Sie ist ein Lineal, kein Schmuck. Voll im Überblick und bei den Terminen, sonst flach, am Handy eine Zeile mit dem nächsten Termin. Keine Linie beim Zählen, Einrichten, Drucken, in Verwaltung und Zugang.
12. Neues wartet mit Zahl, solange jemand in der Liste arbeitet. Nur ein Alarm darf schieben, einmal und um eine Zeile.

### 4.4 Erst die Handlung, dann die Lage

13. Jeder Hinweis trägt seinen Ausweg als Taste. Gibt es nichts zu tun, ist er nicht farbig.
14. Geändert wird an der Sache, eine Angabe zur Zeit. Text und Zahl gelten mit „Übernehmen“ oder Enter. Eine Wahl aus festen Möglichkeiten gilt mit dem Antippen und lässt sich zurücknehmen, auch Fahrzeugstatus und Abschnitt. Benachrichtigt sie sofort andere, etwa die Sichtung, braucht sie einen zweiten Griff. Verlassen, Tab, Pfeiltaste und Klick daneben übernehmen nie. Nur ein Dokument sichert sich selbst.
15. Angefangenes bleibt als Entwurf an seiner Sache. An einer Person hält es die Akte fest, damit nichts bei der falschen landet.
16. Umkehrbares wirkt sofort und lässt sich zurücknehmen, solange der Server es annimmt. Unumkehrbares braucht eine zweite Handlung: Die Taste wird zur Frage mit der Folge, „Behalten“ liegt auf dem alten Platz, 400 ms lang nimmt sie nichts an.
17. Die Quittung steht an einer Stelle unten, am Platz der Schreibzeile, mit „Zurücknehmen“. Eine Ablehnung steht dort, wo gedrückt wurde, bis zum nächsten Versuch. Keine Meldungen am Bildschirmrand.
18. Ins Tagebuch kommt nur, was ein Mensch ausgelöst hat.
19. Eine Seite hat neben dem Inhalt genau einen Platz. Dort steht die Akte, die Erfassung oder die Alarme, nie zwei zugleich. Fenster über der Seite gibt es nicht; Abschnitt 6 nennt die drei Ausnahmen.

### 4.5 Gefüllt heißt: niemand kümmert sich

20. Rot gefüllt ruft, rot umrandet heißt: jemand hat es. In Listen ist Gelb nur Schrift mit Zeichen, damit sie nicht aus Marken bestehen. Das gilt für Alarm, Meldung und Auftrag, nie für Sichtung, und das Wort steht immer dabei.
21. „Ich übernehme das“ gilt für alle, nennt Stelle und Uhrzeit, und der Erste gewinnt. Tut sich 15 Minuten nichts, ruft die Sache wieder. Jede Handlung an der Sache setzt die Frist neu; wer länger braucht, verlängert mit „Noch dran“ um 15, 30 oder 60 Minuten.
22. „Gesehen“ gilt nur für die eigene Anmeldung: Es nimmt Alarmzeile und Ton weg, sonst nichts. Der Alarm bleibt im Kopf gezählt und gefüllt, bis jemand übernimmt oder die Ursache weg ist.

### 4.6 Schrift, Ziel und Abstand wachsen zusammen

23. Maus 16 px Schrift, 36 Ziel, 8 Abstand. Finger 18, 48, 10. Handschuh 20, 72, 16. Die Hand wählt der Mensch am Gerät, das System rät sie nie.
24. Fünf Schriftstufen im festen Verhältnis, keine unter 14 px. Eine Schrift, DINish. Kennungen (R-012, 83-1) stehen in fester Breite, damit 0 und O am Funk nicht verwechselt werden. Kennungen werden nie gekürzt.
25. Was fest steht, nimmt höchstens ein Viertel der Höhe; mit offenem Alarm am Tablet ein Drittel. Sichtbar sind in jeder Breite Einsatz, ÜBUNG, Verbindung, Alarme und Uhr.
26. Nichts rollt quer, außer Zeitplan, Tafel und Matrix in ihrer eigenen Fläche.

### 4.7 Wörter

27. Die Oberfläche spricht niemanden an, weder mit Du noch mit Sie. Erlaubt sind Zustand, Fehler, Sperrgrund, Folge und der Hinweis auf Protokollierung. Erklärungen stehen in der Hilfe. Überschriften benennen, sie erzählen nicht: „Offen 6“, nicht „Sechs Sachen brauchen jemanden“. Zahlen stehen als Ziffern.
28. Eine Sache, ein Wort, geprüft an einer Wortliste. Festgelegt: „Gesehen“ am Alarm, „Empfang bestätigen“ an der Meldung, „Quittieren“ an Auftrag und Befehl, „Ich übernehme das“ für Zuständigkeit, „Gelesen“ für den eigenen Lesestand, „Erinnerung“ statt „Wiedervorlage“, „Nachfordern“, „Eintreffen eintragen“, „Auftrag erteilen“, „Ohne Ausgabe“. Auf Seiten heißt es „Hilfsstelle“, im Namen der Stelle bleibt „UHS Turnhalle“.

### 4.8 Bauen

29. Seiten importieren nur eigene Bausteine. Bausteine nehmen kein `style`, keine Größe und keine Farbe an. antd bleibt als Motor für Auswahl und Datum im Baustein versteckt.
30. Farben, Schrift und Maße stehen in einer CSS-Datei. Alles andere wird daraus erzeugt.
31. Eine Zahl hat eine Rechnung, eine Quelle und führt zu ihren Gezählten.
32. Eine Seite ist ganz alt oder ganz neu.
33. Ein alter Wächter fällt erst, wenn sein Ersatz prüft und die letzte Seite weg ist, die er schützt.

## 5. Aufbau

### 5.1 Rahmen

Von oben nach unten: Übungsband, Kopf, Alarmzeile (nur solange ein Alarm ungesehen ist), Seite, Zeitlinie, Schreibzeile.

- **Kopf:** Einsatz, ÜBUNG, die fünf Bereiche Führung, Kräfte, Betroffene, Lage, Kommunikation, dann Suche, Alarme, Eingänge, Verbindung mit Uhr, Umstände (Licht und Hand), Stelle.
- **Ortszeile:** Name der Seite, Module des Bereichs als Wörter, Haupttaste. Sie rollt mit dem Inhalt. Passen nicht alle Module, steht keines da, sondern ein Blatt mit allen Bereichen.
- **Unter 1366 px** stehen die Bereiche unten. Am Tablet liegt „Eintragen“ in derselben Leiste, mit Handschuh entfällt dort die Zeitlinie. Am Handy mit Handschuh bleiben Überblick und „Bereiche“.
- **Schreibzeile:** Zeit, Art, Von oder An, Text. Auf jeder Einsatzseite, zu auf Seiten mit Personen, Chat und Informationstelefon. Suche und Eintragen sind zwei Felder; die Suche trägt nie etwas ein.
- **Seitenplatz:** ab rund 1000 px Inhaltsbreite daneben, sonst anstelle der Liste. Die Breite rechnet der Baustein.
- **Gekoppeltes Gerät:** eigener Kopf mit Stelle statt Person, keine Bereiche. **Verwaltung:** eigene Module, keine Zeitlinie, keine Schreibzeile. **Zugang und Wand:** kein Rahmen.

### 5.2 Vierzehn Seitenformen

| Form | Frage | Ansichten, zum Beispiel |
| --- | --- | --- |
| Handlung | Was ist jetzt zu tun? | Überblick, Meldungen, Stand der Anlage |
| Bestand | Was haben wir, wo ist es? | Betroffene, Fahrzeuge, Material, Aufträge und Nachforderungen nach fehlendem Schritt |
| Akte | Was ist mit diesem einen Ding? | Einheit, Person, Hilfsstelle, Einsatzdaten |
| Tafel | Wer ist wo, wer kann woanders hin? | Kräfte, Bereitstellungsräume, Führungsorganisation |
| Strom | Was ist geschehen? | Tagebuch, Chat, Informationstelefon |
| Plan | Was kommt wann? | Termine, Ablösung, Verpflegung, Wetter und Pegel, Lagebild |
| Karte | Wo ist es? | Lagekarte, Fernmeldeskizze |
| Dokument | Lesen, schreiben, freigeben, drucken | Lageberichte, Druck, Hilfe |
| Erfassung | Etwas Neues festhalten | Person, Einsatz, Registrierung |
| Schritte | Selten und groß, in fester Folge | Lagebesprechung, Übergabe, Einlesen, Einsatz abschließen |
| Zählfläche | Dieselbe Handlung hundertmal | Verpflegungsausgabe, Material zählen |
| Anzeige | Aus fünf Metern lesen | Lagemonitor, Großbild |
| Einrichtung | Selten, in Ruhe | Vorgaben, Module, Profil |
| Zugang | Wer ist da, was ist das für ein Gerät? | Anmelden, Koppeln |

Eine Form gilt für einen Teil der Seite. Überall erlaubt sind zwei Anbauten: oben „Nächster Schritt“, daneben die Akte. Alles Weitere ist eine neue Form und braucht einen Grund. Aufbau, Rollen, Haupttaste und Verhalten je Gerät stehen je Form in `bausteine.md`, Abschnitt 2; Form und Haupttaste jeder einzelnen Ansicht in Abschnitt 6.

### 5.3 Fünfunddreißig Bausteine

Rahmen, Gerüst, Inhalt, Angaben, Bedienung, Antwort und Mitgeben zusammen 35, dazu elf Fachwerkzeuge (Karte, taktisches Zeichen, Körperschema, Grundriss, Gefahrenmatrix, Funkskizze, Ortsfeld, Stammdatenfeld, Geheimfeld, Verbindungen, taktische Stärke). Sie ersetzen 143 Dateien. Vertrag, Zustände und Nachfolge je Baustein: `bausteine.md`, Abschnitt 3.

Erfahrung, die im heutigen Code steckt und **nicht neu erfunden** wird: Zuflussschleuse, Fokus unter Klebendem, Tastaturversatz, Riegel gegen Doppelklick, Altwertvergleich.

### 5.4 Übergänge zwischen den Ansichten

Hier reißt der Faden heute, und hier liegt ein Teil des Gewinns:

- Aus einer Meldung entsteht der Auftrag in einem Schritt. Text, Quelle und vorgeschlagene Einheit stehen schon da.
- Eine angekündigte Person erscheint in der Hilfsstelle und wird dort mit „Ist da“ übernommen.
- Aus der Vermisstenmeldung führt „Suche anordnen“ zum Auftrag mit R-Nummer und Suchgebiet.
- Eine Person, die ohne Netz erfasst wurde, lässt sich weiter versorgen. Heute geht das nicht.
- Kommt das Netz zurück, nennt eine Liste, was jetzt nachzuholen ist, etwa ein Auftrag zur vorgemerkten Meldung.

### 5.5 Licht, Farbe, Schrift

- Drei Lichter: Tag, Dämmerung (Vorgabe, das heutige Dunkel), Nacht (abgesenkt, auch Weiß und Rot). Das Licht gehört dem Gerät.
- Neutrales Grau und eine Bedienfarbe Blau, wie in der heutigen App. Jede Fläche unterscheidet sich von ihrer Umgebung auch nachts durch Ton oder Linie. Werte: `app.css` des Prototyps, Kopf der Datei.
- Bei offenem Alarm bleibt der Schirm mindestens 80 % hell.
- Fünf Schriftstufen von 14 bis 28 px am Führungsplatz; groß wird nur der Lagemonitor.
- DINish als eine Datei, statt Archivo; JetBrains Mono nur als kleiner Teilschnitt für Kennungen. Beide OFL, lokal, ohne Netz.
- Bewegung nur als Antwort auf eine Handlung, höchstens 150 ms, folgt „weniger Bewegung“ und wartet nie auf das Netz. Beim Zählen gar keine.

### 5.6 Technik

Container Queries, Subgrid, `:has()`, `dialog` und `inert` dürfen vorausgesetzt werden, Untergrenze iOS 17.4. Anchor Positioning und `light-dark()` nicht. Der heutige Aufbau bleibt: React, TanStack Query, generierte Typen, Druck über den Browser.

### 5.7 Was der Prototyp gegenüber den Ansichtsdateien geändert hat

Beim Bauen zeigte sich an einigen Stellen ein besserer Weg. Für diese Punkte gilt der Prototyp, nicht die Datei unter `ansichten/`:

| Ansicht | Jetzt |
| --- | --- |
| Aufträge | am Führungsplatz vier Spalten: Erteilt, Quittiert, Vollzogen, Abgenommen. Die Taste sitzt im fehlenden Schritt. Tablet und Handy behalten die Gruppen nach fehlendem Schritt, oben „Auftrag fehlt“ |
| Lagebesprechung | vier Schritte, Punkt für Punkt mit einem Feld für den Entschluss |
| Übergabe | drei Schritte: Vorbereiten, Punkte übernehmen, Abschluss |
| Fahrzeuge | Liste und Tableau umschaltbar. Im Tableau hat jedes Fahrzeug eine Zeile mit den Tasten 1 bis 8, in fester Reihenfolge |
| Material | geordnet nach „Knapp oder aufgebraucht“ und „Vorrat“, nach Ort über „Mehr“ |
| Nachforderungen | vier Schritte mit Uhrzeit in gleich breiten Spalten |
| Bereitstellung | Spalten Kommt, Da, Abgerufen; der Raum wird oben gewählt |
| Ablösung | geplant, angeordnet, abgelöst; Bahnen nach Fälligkeit |
| Evakuierung | die Straße mit ihren Hausnummern statt Zeilen je Bezirk |
| Gefahren | Wörter statt Buchstaben, dazu eine Spalte Gerät: 67 Felder. Eine Stufe gilt erst mit der Taste, weil sie in die Lage eingeht |
| Schäden | „Offen, ohne Stelle“ und „Bei Dritten“ mit Rückmeldefrist |
| Vermisste | nach dem Fund die Folgeschritte: Suche beenden, Angehörige verständigen |
| Lagekarte | Finger und Handschuh setzen mit festem Fadenkreuz in der Mitte, die Maus mit einem Klick |
| Fernmeldewesen | Funkplan als Tabelle mit einem Strang je Sprechgruppe, Kommunikationsplan als Tabelle |

**Im Prototyp vereinfacht, im Produkt wie bisher.** Wer baut, darf aus dem Fehlen hier nichts ableiten: der Grund beim Wieder-Öffnen eines Einsatzes, die getrennten Rechte für Vorschlagen und Bestätigen bei Vermissten, Stornieren und Abschließen ohne Übergabe bei Schäden, Mengen berichtigen beim Material, einzelne Kräfte ablösen, Verteiler und Namensprüfung bei Lageberichten, mehrere Dateien auf einmal, Ziehen als zweiter Weg.

## 6. Aufgelöste Widersprüche

Gilt vor `ansichten/`, `regeln/` und `bausteine.md`.

| Frage | Entscheidung |
| --- | --- |
| Rote Taste bei Unumkehrbarem (01, 10) | nie rot, siehe Regel 2 und 16 |
| „Du“ in einzelnen Texten | gestrichen, Regel 27 |
| Harte Ecken, Entscheidung vom 03.12. | gilt weiter, Regel 7. Ein Zwischenstand vom 23.12. hatte runde Tasten und ist verworfen |
| Benutzer deaktivieren sofort (14) oder mit Rückfrage (16) | Rückfrage, weil laufende Sitzungen enden |
| Speichern beim Verlassen (12) | nein, Regel 14 |
| Druck lädt Personen beim Öffnen (07) | erst mit „Erst ansehen“ oder der Drucktaste, denn jeder Abruf wird protokolliert |
| Rückgängig 6 s, 10 s, 10 min | die Quittung steht 10 Sekunden, am Eintrag bleibt „Zurücknehmen“ so lange, wie der Server es annimmt, bei Status 10 Minuten. Am Tagebuch immer nur „Berichtigen“ |
| Sperre nach dem Druck 400 ms, 1 s, 2 s | 400 ms; 2 s nur, wo dieselbe Taste danach etwas anderes bedeutet |
| Aufnahme: „und nächster“ als zweite Taste (13) | eine Taste; das Formular leert sich und bleibt offen |
| Ziele nur per Ziehen | Antippen, „Verschieben“, Ziel antippen ist der erste Weg, Ziehen der zweite |
| Fragenreihe rollt am Handy quer (09) | bricht um; ab vier Fragen zwei und „Alle Fragen“. Nachtrag 28.12.2026: gebaut ist am Handy nur Suche und „Alle Fragen“, denn Fälliges steht schon oben unter „Offen“ |
| Mahlzeit läuft (Gelb), Ausfall Status 6 (Rot), Sprechwunsch (Gelb) | Mahlzeit farblos, Ausfall und unterbesetzt gelb, Sprechwunsch rot. Siehe Frage 2 |
| Wahl gilt sofort (Regelpaket B) oder mit „Übernehmen“ (Regelpaket D) | sofort mit Zurücknehmen; zwei Griffe nur, wenn andere benachrichtigt werden, Regel 14 |
| Alarm nach „Gesehen“ umrandet (15) | nein, erst wenn jemand übernimmt, Regel 22 |
| Gefahr „niedrig“ in Liste und Karte | Liste farblos mit Wort, Karte gelb mit Wort |
| Übergabe als Seite oder Fenster | Seite in der Form Schritte |
| Helfer alarmieren im Kopf | nein, liegt bei den Kräften |
| Hilfsstelle „8 auf 5, überbelegt“ | falsch gerechnet, siehe Abschnitt 8 |

**Fenster.** Von 309 Stellen, an denen heute ein Fenster aufgeht, bleiben sechs, und die stellen nur drei Fragen: Anmeldung beendet, anderes Konto angemeldet, Verlassen mit Angaben, die nicht liegen bleiben dürfen. Nur die ersten beiden sperren den Schirm. Jede Stelle mit Ziel: `ansichten/16-dialoge.md`.

## 7. Module

Zusammengelegt wird, was dieselbe Sache zweimal zeigt. Alte Adressen führen an den neuen Ort und sagen es.

| Heute | Künftig |
| --- | --- |
| Einheiten, Personal, Kräfteübersicht | Kräfte |
| FMS-Tableau | dichte Sicht der Fahrzeuge |
| Lagemeldungen | Frage „In der Lage“ in den Meldungen |
| Erinnerungen | Termine |
| Planungen | Einsatzliste, Gruppe „Geplant“ |
| Einstellungen je Fach | an der Fachseite; der Rest unter „Zugang und Einrichtung“ |

Im Einsatz bleiben 30 Module in fünf Bereichen:

- Führung: Überblick, Tagebuch, Termine, Aufträge, Lagebesprechung, Führungsorganisation, Dokumente, Einsatzdaten
- Kräfte: Kräfte, Fahrzeuge, Material, Verpflegung, Bereitstellungsräume, Nachforderungen, Ablösung
- Betroffene: Betroffene, Hilfsstellen, Evakuierung, Betreuung, Tiere, Schäden
- Lage: Lagebild, Lagekarte, Lageberichte, Gefahren, Wetter und Pegel
- Kommunikation: Meldungen, Chat, Informationstelefon, Fernmeldewesen

## 8. Was der Server dafür können muss

In dieser Reihenfolge, jeweils vor der Seite, die es braucht:

1. Belegte Plätze und Wartende getrennt zählen. Heute zählt der Lagemonitor Wartende als belegt (`src/routes/lagemonitor.rs`, `belegt`) und meldet „überbelegt“, während fünf Plätze frei sind. Das ist ein Fehler im heutigen Produkt und geht als eigene Aufgabe vor.
2. Eine Angabe einzeln ändern, mit dem gesehenen Wert. Heute ohne diese Prüfung: Fahrzeugstatus, Material, Flächen, Vorlagendokument.
3. „Ich übernehme das“ als Datensatz mit Stelle und Zeit. Heute gewinnt bei der Zuweisung einer Meldung still der Letzte.
4. Rückwege für Quittung, Vollzug, Abnahme und Übergabe eines Schadens.
5. Die Übergabe einer Stelle als Datensatz.
6. Zeitzone des Einsatzes für gekoppelte Geräte.
7. Erinnerungen ändern statt löschen und neu anlegen.
8. Bei Schäden Rückmeldefrist und der Stand „in Arbeit“.
9. Gekochte und ausgegebene Mengen je Stelle, sonst kann die Verpflegung nicht sagen, was fehlt.

Solange ein Rückweg fehlt, zeigt die Seite kein „Zurücknehmen“, sondern fragt vorher.

## 9. Woran wir Erfolg messen

| Weg | Griffe heute | Griffe im Entwurf |
| --- | --- | --- |
| Sofortmeldung aufnehmen bis Auftrag erteilt | 23 bis 26 | 20 |
| Patient aufnehmen bis Transport | 33 bis 34 | 31 |
| Drei Einheiten ablösen | 10 bis 11 | 5 bis 6 |
| Vermisste melden bis Suche angeordnet | 15 bis 18 | 13 bis 14 |
| Evakuierung anlegen bis Stand gemeldet | 23 bis 26 | 17 |
| Meldung ohne Netz | 4 bis 5 | 2 |

Gezählt an Code und Entwurf, nicht mit Menschen gemessen (`ablaeufe.md`). Der Gewinn liegt mehr im Sehen als im Tippen. An einer Stelle wird es langsamer: Nachsichten aus der Liste der Hilfsstelle braucht vier Griffe statt drei. Das ist der Preis für Frage 5.

Jede umgezogene Seite muss zusätzlich bestehen:

- nächster Schritt im ersten Bild auf Führungswagen, Tablet mit Handschuh und Handy,
- Bildmessung bei 390 und 1280 px mit drei Händen und drei Lichtern: Ziele, Abstände, Überlauf, Kontrast, verdeckter Fokus, Verschiebung,
- nur mit Tastatur bedienbar,
- die Fälle leer, ohne Netz, ohne Recht, sehr viele, von anderen geändert.

Dazu kommt vor der dritten Etappe eine Probe mit Menschen (Abschnitt 10).

## 10. Etappen

1. **Fundament.** Eine CSS-Datei mit Farben, Schrift, Maßen; Kontrasttabelle als Test; die Bausteine der Kräfteseite; Importgrenze für den neuen Ordner. Kein sichtbarer Unterschied.
2. **Rahmen und Kräfte.** Kopf, Ortszeile, Zeitlinie, Schreibzeile, Seitenplatz und die Kräfteseite, hinter einem Schalter je Benutzer. Die übrigen Seiten stehen unverändert im neuen Rahmen. Hier fällt die Entscheidung, ob es trägt.
3. **Überblick, Tagebuch, Betroffene, Aufnahme.** Danach arbeitet eine Führungsstelle den ganzen Tag im Neuen.
4. **Übrige Module** in der Reihenfolge ihrer Nutzung: Fahrzeuge, Aufträge, Meldungen, Hilfsstellen; Lagekarte; Zeitpläne; Betreuung und Evakuierung; Lagebild und Berichte; Kommunikation; gekoppelte Geräte.
5. **Verwaltung, Zugang, Druck,** dann der Schalter weg und der alte Ordner leer.

Jede Etappe bekommt einen eigenen Plan. Der erste Plan umfasst nur die Etappen 1 und 2.

**Umfang der Etappe 2** (meine Entscheidung, damit der Beweis früh kommt):

- Neu: Kopf, Ortszeile, Zeitlinie, Schreibzeile, Seitenplatz, Alarme und Eingänge darin, „Umstände“; bei den Kräften die Tafel, die Akte der Einheit, „Einheit bilden“ und der Fahrzeugstatus.
- Noch alt und vom neuen Kopf aus geöffnet: Suche, Benutzermenü, Verbindungsanzeige. Die Übergabe einer Stelle kommt in Etappe 3.
- Noch alt als eigene Seite, mit Verweis aus der neuen Akte: Personal, Kräfte im Verlauf, Helfer alarmieren. Sie folgen in Etappe 4; erst dann verschwinden die alten Module.
- Vorher am Server: „Ich übernehme das“ (Abschnitt 8, Nr. 3) und die Prüfung des gesehenen Werts beim Fahrzeugstatus (Nr. 2). Ohne sie geht der Rahmen nicht an.

**Schalter und Entscheidung** (meine Entscheidung):

- Den Schalter setzt die Verwaltung für einzelne Personen. Bis zum Ende der Etappe 2 gilt er nur in Übungen.
- Er schaltet Rahmen und Seiten zusammen. Trägt es nicht, geht beides weg, nicht nur die Kräfteseite.
- Zwei bis drei Leute aus der Bereitschaft lösen fünf Aufgaben an der neuen Kräfteseite, einmal mit Handschuh und einmal im Dunkeln; den Überblick probieren sie im Prototyp. Es trägt, wenn sie alle fünf ohne Hilfe schaffen, keine mehr Griffe braucht als heute und die Messungen aus Abschnitt 9 bestehen. Ruben entscheidet.

**Licht in der Übergangszeit:** Alte Seiten kennen nur Hell und Dunkel. Dort zeigt auch der Rahmen höchstens Dämmerung, damit beim Seitenwechsel nichts blendet, und „Umstände“ sagt, dass Nacht hier noch nicht gilt.

Angenommene ADRs sind unveränderlich. Darum regelt eine neue ADR, dass im neuen Ordner diese Spec den ADR-0054, 0056, 0057, 0061, 0067, 0070 und 0094 vorgeht; abgelöst werden sie, wenn die letzte alte Seite weg ist. ADR-0053, 0139 und 0161 bleiben im Kern. Die Änderungen gehören in die Etappe, die sie braucht, nicht vorab.

**Fünf Prüfungen statt vieler Wächter:** eine Quelle, Kontrasttabelle, Importgrenze, Bildmessung je Form, Wortliste. Die Verhaltenstests der alten Bausteine ziehen mit um.

## 11. Fragen an Ruben

Meine Annahme gilt, wenn nichts anderes gesagt wird. Die ersten drei ändern am meisten.

1. **Module zusammenlegen** wie in Abschnitt 7? Annahme: ja.
2. **Farbwechsel mit Folgen:** Sprechwunsch wird rot, ein ausgefallenes Fahrzeug und eine unterbesetzte Schicht werden gelb. Annahme: ja, weil am Sprechwunsch jemand wartet, am Ausfall meist nicht.
3. **„Ich übernehme das“** für Alarme, Meldungen und offene Sachen, 15 Minuten Frist, „Gesehen“ nur für die eigene Anmeldung (Regeln 21 und 22), und eine Stelle darf jede angemeldete Führungskraft übergeben. Annahme: ja.
4. **Freigegebenes ablösen:** Sichtungsraster vom 03.12., Wettertabelle vom 04.12., Lageplan der Hilfsstelle nur noch als zweite Sicht. Annahme: ja.
5. **Sichtung in zwei Griffen:** Kategorie wählen, dann „R-009 auf SK I sichten“. Ein Griff wäre schneller, aber ein Fehlgriff benachrichtigt andere. Annahme: zwei.

Nicht Teil dieser Freigabe, mit Annahme bleibt alles wie heute: PDF vom Server, Stammdatenpflege durch Führungskräfte, frei wählbare Statusfarben, Aussehen der Helfer-Apps, Nachlauf eines QR-Codes, Vierfach-Vordruck, Ton am Bereitstellungsraum.

## 12. Was dem Bauenden bleibt

- Technische Namen und Schnitt der Bausteine, nach der Regel zur Bezeichner-Sprache.
- Genaue Maße innerhalb der Stufen, Umbruchpunkte, Reihenfolge von Angaben in einer Akte.
- Wie der Schalter zwischen Alt und Neu technisch sitzt.
- Welche antd-Teile im Baustein bleiben.
- Beispieltexte im Prototyp sind Vorschläge, nicht abgestimmt.

## 13. Nicht geprüft

- Das Aussehen wurde am 24.12. nach Rubens Rückmeldung umgebaut („zu viele KI-typische UI-Merkmale“). Den neuen Stand hat er am selben Tag freigegeben.
- Kein Mensch hat den Entwurf im Einsatz oder in einer Übung bedient.
- Farben sind gerechnet, nicht in Sonne oder dunklem Fahrzeug angesehen; die Vorleseprobe der Kennungen am Funk steht aus.
- Dass 35 Bausteine reichen, ist aus Texten und Prototyp geschlossen. Beleg wird Etappe 2.
- Die Griffe sind gezählt, nicht gestoppt.
- Welche Gefahr für Gerät zutrifft (67 Felder), ist fachlich zu prüfen.
- Der Prototyp füllt Lücken der Übungslage mit erfundenen Angaben (Zeiten, Mengen, Orte). Sie sind keine Vorgabe.
- Die Bildmessung lief über alle Ansichten in Chromium, nicht auf echten Tablets und Handys.
