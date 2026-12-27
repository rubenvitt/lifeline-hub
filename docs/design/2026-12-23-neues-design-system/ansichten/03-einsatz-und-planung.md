# Einsatz und Planung

Entwurf, kein Produktcode. Pfade ohne Präfix liegen unter `frontend/src/`. „Bild fuekw/001“ meint die
Aufnahmen des Rundgangs, „Handbuchbild“ die Bilder unter `docs/anwender/bilder/`.

## Kern

1. Der laufende Einsatz steht oben und groß, mit vollem Namen; ein Tipp führt dorthin zurück, wo du warst.
2. Ein neuer Einsatz braucht zwei Eingaben: Stichwort und Ort. Den Rest schlägt die Seite sichtbar vor.
3. Der Abschluss ist eine Prüfliste, an der du Offenes gleich erledigst, statt ein Fenster, das nur warnt.
4. Gliederung und Organigramm sind ein Bild. Dort liest, änderst und druckst du die Führungsorganisation.
5. Von 13 Einstellungsreitern bleiben fünf Abschnitte. Alles andere steht dort, wo es wirkt.
6. „Wer sieht diesen Einsatz?“ hat eine Seite: Personen, Geräte, Helfer, Externe, Anbindungen.

## Gemeinsam für alle Ansichten

- **Kopf:** Einsatzname, Übungsmarke, Verbindung, Alarme und Uhr stehen auf jeder Einsatzseite. Skizzen
  zeigen ihn nicht; Namen, Zahlen und Zeiten darin sind Beispiele.
- **Unterkante heißt bedienbar.** In den Skizzen steht `_Wert_` für eine Angabe mit Unterkante und
  `[ Text ]` für eine Taste. `[[ Text ]]` ist die eine helle Haupttaste. ROT und GELB nennen nur die Farbe.
- **Ändern:** Angabe antippen, ändern, „Übernehmen“. Danach steht „geändert 1412, Rückgängig“ an der
  Angabe. Am Handy öffnet die Angabe als ganze Fläche, die Taste liegt unten.
- **Fremde Änderung:** Hat jemand denselben Wert inzwischen geändert, stehen beide Werte nebeneinander, mit Person und Uhrzeit.
  Nichts wird still überschrieben, auch nicht beim Ziehen.
- **Netz weg:** Lesbar bleibt, was zum Lagebild auf der Platte gehört: Einsatz, Abschnitte,
  Führungsstelle, Einstellungen des Einsatzes, Mitglieder gekürzt (`api/queryKeys.ts`, `LAGEBILD_OFFLINE`).
  Dokumente, Planungen, Geräte, Helfer, Links und offene Punkte gehören nicht dazu: Nach einem Neuladen
  heißt es dort „ohne Netz nicht geladen“. Angaben verlieren die Unterkante, bevor jemand sie antippt; der
  Grund steht einmal oben: „Kein Netz. Stand 1408. Ändern geht wieder mit Verbindung.“
- **Handschuh** vergrößert Ziele und zeigt weniger auf einmal. Er sperrt nie etwas (SF3).
- **Lädt / leer / kein Recht / ohne Netz nie geladen** sind vier verschiedene Texte. Unbekannt ist „—“.
- **Rot und Gelb** gehören der Lage. Abschließen, Löschen und Verwerfen sind deshalb nicht rot, sondern
  eine zweite Handlung mit genauem Text. Heute sind sie rot (Handbuchbilder `einsatzabschluss`, `dokumente`).

---

## 1. Einsätze (Startseite, `/einsaetze`) mit „Geplant“

**Form:** Bestand, der erste Teil als Handlung. **Zusammengelegt mit** der Planungsliste.

**Aufgabe:** Nach der Anmeldung in den richtigen Einsatz kommen. Jeder, zu Beginn jeder Schicht, am
Handy oft im Gehen. Seltener: einen neuen anlegen, einen alten nachschlagen, einen Dienst planen.

**Was heute bricht**
- „Neuer Einsatz“ ist eine leere Kachel an erster Stelle, so groß wie ein Einsatz (Bild fuekw/001;
  Mindesthöhe `pages/EinsaetzePage.tsx:117`). Am Handy drückt sie den laufenden Einsatz nach unten.
- Der Name ist im Führungswagen gekürzt („ÜBUNG – Starkregen Muster…“), obwohl der Schirm leer ist.
- Die Suche erscheint erst ab acht aktiven Einsätzen (`:123`) und sucht nicht in den abgeschlossenen.
- Leere Planungen zeigen acht Spaltenköpfe über einem Satz (Bild fuekw/004); am Handy sind sie abgeschnitten.

**Rechner**
```
Einsätze                                _Suchen: Name, Ort, Stichwort, Nummer_   [[ Einsatz anlegen ]]

Läuft  2
│ ÜBUNG │ Starkregen Musterstadt                                              seit 1438, 5 h
          Unwetter, Starkregen     Mühlbachweg, Musterstadt     EL Max Mustermann
          Du: Einsatzleitung S2    Nächste Lagebesprechung 2015
          [ Weiter im Einsatztagebuch ]
-----------------------------------------------------------------------------------------------
Brand Lagerhalle Nord                                                         seit 1901, 40 min
          B4     Industriestraße 8     EL Eva Muster            Du: nur lesen
-----------------------------------------------------------------------------------------------
Geplant  3                                                                 [ Planung anlegen ]
Sa 26.06.  Stadtfest Musterstadt     1000 bis 0000    2 Stellen offen, 2 Konflikte
So 04.07.  Triathlon                 0700 bis 1600    besetzt
Do 12.08.  Sommerkonzert             —                noch keine Posten
-----------------------------------------------------------------------------------------------
Abgeschlossen  _2026_                                                 41 Einsätze, davon 9 Übungen
Datum     Name                      Ort               Stichwort       Nummer         Dauer
```

**Handy / Handschuh:** eine Spalte. Oben der laufende Einsatz über die ganze Breite, darunter die
anderen. „Geplant“ und „Abgeschlossen“ sind zugeklappte Zeilen mit Zahl. „Einsatz anlegen“ steht
unten am Daumen. Mit Handschuh zeigt eine Zeile Name, Übungsmarke, Ort und Dauer; der Rest entfällt dort.

**Haupttaste:** „Einsatz anlegen“. Läuft genau ein Einsatz, bleibt sie trotzdem hell: Der Weg hinein ist
die ganze Zeile. Ohne das Recht dazu fehlt die Taste, und der Grund steht in der Kopfzeile des Teils.

**An der Sache:** Zeile öffnet den Einsatz (Tippen, `↑` `↓` und Eingabetaste). „Weiter im …“ führt an die
zuletzt offene Stelle; gemerkt wird das heute schon je Person für zwölf Stunden (`einsatz/letzterOrt.ts`).
Eine Planung öffnet den Plan.

**Zustände**
- *Leer:* „Kein laufender Einsatz.“ Dazu, wer keinen anlegen darf: „In einen Einsatz aufnehmen kann nur
  dessen Einsatzverwaltung.“
- *Netz weg, Stand da:* Liste mit Uhrzeit, Anlegen ohne Unterkante. *Nie geladen:* „Ohne Netz nicht
  geladen. Geöffnete Einsätze erreichst du über ihre Adresse.“
- *Neuer Einsatz kommt hinzu:* springt nicht hinein, sondern wartet als Zeile „1 neuer Einsatz, zeigen“.
  Das gilt heute schon und bleibt.
- *Viele:* Laufende stehen alle da. Abgeschlossene laden je Jahr. Die Suche findet immer in allen drei Teilen
  und nennt, was sie eingrenzt.

**Zeitlinie:** keine. Hier läuft nicht *ein* Einsatz. Die Zeit trägt jede Zeile selbst („seit 1438“).

**Entfällt oder wandert**
- Anlegen-Kachel → Taste oben rechts bzw. unten.
- Seite „Planungen“ → Teil „Geplant“. `/planungen` landet dort, aufgeklappt. Wer kein Planungsrecht hat,
  sieht den Teil nicht. Soll und Ist stehen als Satz; die genauen Zahlen in der Planung.
  „Übernommen in E-…“ und „wird am … gelöscht“ stehen in der Zeile der Planung.
- Willkommenskarte, „Rundgang“, Neuigkeiten und „Demo-Daten nicht importiert“ → je eine schmale Zeile
  über der Liste, wegklickbar; dauerhaft unter Hilfe. Keine der vier fällt weg.
- Verwaltung bleibt im Kopf.
- Eine Zahl „3 Handlungen offen“ je Einsatz wäre der größte Gewinn. Der Datensatz der Liste trägt sie
  heute nicht; sie braucht ein neues Feld vom Server.

---

## 2. Einsatz anlegen

**Form:** Erfassung als eigene Fläche statt als Fenster.

**Aufgabe:** In unter einer Minute dokumentieren können. Einsatzleitung oder Führungsgehilfe, im
Alarm, oft im fahrenden Wagen.

**Was heute bricht:** Ein Fenster mit sechs Feldern (`pages/EinsaetzePage.tsx:722`) plus Karte und
Klappteil. Die Vorlage steht zuerst, obwohl das Stichwort sie bestimmt. „Übung“ ist ein Eintrag in einer
Auswahlliste und damit leicht zu übersehen, obwohl er den ganzen Einsatz prägt. Ein Bild des Fensters fehlt.

**Rechner**
```
Neuer Einsatz                                                                      [ Abbrechen ]

[ Einsatz ]   [ Übung ]   [ Sanitätsdienst ]   [ Bereitstellung ]

Stichwort      _Unwetter, Starkregen_        Vorlage „Unwetter“ passt dazu,  _andere wählen_
Ort            _Mühlbachweg, Musterstadt_    [ Suchen ]              +---------------------------+
Alarmzeit      _1438_  jetzt                                         |  Karte, Nadel verschiebbar |
Bezeichnung    _Starkregen Musterstadt_                              +---------------------------+
               aus Stichwort und Ort vorgeschlagen

Damit startet der Einsatz:  19 Module, Schichtmodell 12 h, 4 Mitglieder            _ansehen_

                                                                     [[ Einsatz anlegen ]]
```
Bei „Übung“ heißt die Taste „Übung anlegen“, und der Rahmen trägt sofort Wort und Streifen „ÜBUNG“.

**Handy / Handschuh:** eine Angabe nach der anderen, Stichwort zuerst, Karte zugeklappt. Die Taste liegt
unten und ist frei, sobald eine Bezeichnung da steht. Mit Handschuh: letzte Stichworte als große Flächen.

**Haupttaste:** „Einsatz anlegen“ bzw. „Übung anlegen“. Danach geht es direkt in den Einsatz.

**An der Sache:** Alles. Der Bezeichnungsvorschlag folgt Stichwort und Ort, bis jemand ihn anfasst; ab
dann bleibt der eigene Text. „Ansehen“ öffnet Mitglieder und Module der Vorlage zum Ändern.

**Zustände**
- *Keine Vorlagen:* Die Zeile „Damit startet der Einsatz“ nennt die Vorgabe der Organisation.
- *Netz weg:* Anlegen gesperrt, Grund an der Taste, Eingaben bleiben stehen (heutiges Verhalten nicht geprüft).
- *Alarmzeit in der Zukunft:* fragt nach, wie heute.
- *Gleicher Ort und gleiches Stichwort läuft schon:* Hinweis „Läuft seit 1438, öffnen“. Neu, sperrt nicht.

**Zeitlinie:** keine, der Einsatz entsteht erst. **Entfällt:** nichts; Mitglieder und Vorlagenwahl stehen
eine Ebene tiefer.

---

## 3. Einsatzdaten

**Form:** Akte. Umgebaut.

**Aufgabe:** Nachsehen und berichtigen, was über den Einsatz als Ganzes gilt: Ort, Leitung, eigene
Führungsstelle, Erstmeldung. Führungsgehilfe in der ersten halben Stunde, danach selten.

**Was heute bricht**
- Stichwort, Alarmzeit, Ort und Leitung stehen im Kopf, Ort und Leitung nochmals unten. Der Kopf zeigt sie
  nur an, geändert wird woanders (`pages/EinsatzdatenPage.tsx:1720`, `:1727`). Der Kommentar bei `:1653`
  verlangt „jede Angabe genau einmal“.
- Ungleich hohe Kästen lassen im Führungswagen viel Leere (Bild fuekw/020). Jede leere Angabe ist ein
  blauer Verweis „… eintragen“; nichts sagt, was wichtig ist.
- Am Handy eine sehr lange Seite, der Abschluss ganz unten (`:1986`).

**Rechner**
```
Starkregen Musterstadt                         [ Ausgeben ]  [ Einsatz abschließen ]  [[ 4 Angaben ergänzen ]]
E-2026-0001    Übung    seit _1438_    _Unwetter, Starkregen_

Fehlt noch:  Leitstellen-Nummer,  Meldende Stelle,  Rufname der Führungsstelle,  Anzahl Betroffene

Ort und Anlass                                                 +----------------------------------+
Einsatzort        _Mühlbachweg, 99999 Musterstadt_             |                                  |
Koordinate        _32U MB 12345 67890_                         |   Karte, folgt der Zeile         |
Meldebild         _Keller voll, Anwohner eingeschlossen_       |                                  |
Bezeichnung       _Starkregen Musterstadt_                     |                                  |
                                                               +----------------------------------+
Führung                                                        [ In der Lagekarte öffnen ]
Einsatzleitung    _Max Mustermann_   seit 0545
Führungsstelle    _ELW 2 Musterstadt_, mobil, _Parkplatz Turnhalle_        geändert 1412 von S6
Erreichbar        _Rotkreuz Musterstadt 1/11-1_    _DMO 412_    _weitere_
Fahrzeuge         _ELW 2_   _hinzufügen_

Ablauf            1500 Deichkontrolle    1800 Ablösung    _Programmpunkt_
```

**Handy / Handschuh:** Kopf, „Fehlt noch“, dann die drei Abschnitte untereinander, die Karte hinter einer
Zeile „Karte zeigen“. „4 Angaben ergänzen“ führt der Reihe nach durch die leeren Angaben, je eine Fläche mit
„Übernehmen“ und „Weiß ich nicht“. Mit Handschuh stehen Ergänzen und Anrufen oben, der Rest folgt darunter.

**Haupttaste:** „n Angaben ergänzen“. Fehlt nichts, wird „Einsatzbericht ausgeben“ zur Haupttaste. Nach dem
Abschluss heißt sie „Einsatzakte ausgeben“.

**An der Sache:** jede Zeile. Leere Zeilen stehen nicht im Text, sondern gesammelt in „Fehlt noch“; „Weiß ich
nicht“ lässt sie dort. Einsatzleiter wechseln ist eine zweite Handlung mit Uhrzeit, weil sie die Führung ändert;
er kann auch jemand von außen sein, und ein Beginn in der Zukunft fragt nach. Die Führungsstelle behält Art
(mobil, ortsfest), „wie Einsatzort“, Sprechgruppen und weitere Verbindungen. Eine Adresse wird erst auf „Suchen“
nachgeschlagen, nie beim Tippen (TE10).

**Zustände:** *Neuer Einsatz:* „Fehlt noch“ ist lang, darum zeigt es höchstens sechs und „alle zeigen“.
*Kein Recht:* Zeilen ohne Unterkante, Grund einmal oben. *Führung liegt bei anderer Instanz:* Zeile unter dem
Kopf „Geführt von OV Beispiel. Hier nur lesen.“ mit „Einsatz übernehmen“ (Notübernahme mit Grund bleibt).
*Abgeschlossen:* „Abgeschlossen am 091200dez26 von …“, dazu „Wieder öffnen“ bis 24 Stunden danach.

**Zeitlinie:** Links Alarmzeit und Wechsel der Einsatzleitung, rechts die Programmpunkte. Ein Programmpunkt
lässt sich auch direkt rechts auf der Linie anlegen.

**Entfällt oder wandert**
- Kopfleiste mit Doppelangaben → Zeilen der Akte. Einsatzart steht im Kopf und bleibt änderbar; der Wechsel zu
  oder von „Übung“ ist eine zweite Handlung.
- „Angelegt am“ → Verlauf der Akte (Menü „Mehr“), zusammen mit „wer hat wann geändert“.
- Paneel „Führung“ (Übergeben, Übernehmen, Zurückholen, Code) → Abschnitt Führung, Zeile „Geführt von“; nur
  bei gekoppelten Instanzen, alle Rückfragen bleiben.
- „Zugriff verwalten“ → Ansicht 9. Bericht und Akte → „Ausgeben“ (Ansicht 5). Abschluss → Ansicht 4.
- Alte Adressen mit `?paneel=` rollen zum passenden Abschnitt.

---

## 4. Einsatz abschließen

**Form:** Handlung auf eigener Seite statt Fenster. Umgebaut.

**Aufgabe:** Den Einsatz sauber beenden, ohne Kräfte oder Betroffene zu vergessen. Einsatzleitung, einmal,
meist müde und spät.

**Was heute bricht:** Das Fenster ist 640 px breit (`pages/einsatzdaten/EinsatzAbschlussDialog.tsx:122`) und
nennt je Gruppe drei Einträge (`:110`). Es zählt im Handbuchbild 30 Kräfte, 3 Aufträge, 13 Meldungen,
2 Nachforderungen und 12 Betroffene, erledigen lässt sich dort nichts: „alle ›“ führt weg, danach beginnt man
neu. Die Folgen stehen als Absatz unter der Liste.

**Rechner**
```
‹ Einsatzdaten      Einsatz abschließen                       ÜBUNG  Starkregen Musterstadt

Noch offen                                           │ Was dann geschieht
Betroffene          12   Verbleib offen              │ Kräfte bleiben mit ihrem letzten Status
  R-001  Verbleib _eintragen_                        │ stehen und sind für andere Einsätze frei.
  R-002  Verbleib _eintragen_     _alle 12 zeigen_   │ 2 Geräte und 1 Maschinenzugang werden
Kräfte              30   noch nicht entlassen        │ getrennt. Links für Externe und die
  Sanitätszug   am Einsatzort     _entlassen_        │ Helfer-Einladung enden. Alles bleibt es.
Aufträge             3   _der Reihe nach_            │ Aufbewahrung: _ohne Frist_
Meldungen           13   _der Reihe nach_            │ Wieder öffnen: 24 h lang, mit Grund.
Nachforderungen      2   _der Reihe nach_            │ [ Einsatzbericht ansehen ]
-----------------------------------------------------------------------------------------------
Du schließt mit 60 offenen Punkten ab.
Zur Bestätigung E-2026-0001 oder die Bezeichnung eintippen  _              _   [[ Einsatz abschließen ]]
```

**Handy:** eine Spalte: Zahl je Gruppe, Folgen, Bestätigung. Jede Gruppe öffnet als Folge von Karten.
Mit Handschuh genauso; statt der Bezeichnung genügt die Nummer.

**Haupttaste:** „Einsatz abschließen“, frei erst nach dem Eintippen. Der Satz darüber nennt immer die Summe.

**An der Sache:** Jede offene Zeile trägt die Handlung ihres Moduls (entlassen, Verbleib, erledigt,
zurückziehen). Der Verbleib wird aus der Zeile gesetzt, ohne die Personenakte zu laden (PD1). Erledigte Zeilen
bleiben lesbar und abgehakt stehen, mit „Rückgängig“, wo es einen Rückweg gibt; Zurückziehen und Verbleib
nennen vorher ihre Folge. Eine Sammeltaste „alle entlassen“ gibt es bewusst nicht.

**Zustände:** *Nichts offen:* „Nichts mehr offen. Letzte Kraft entlassen 1140.“ *Modul nicht freigegeben:*
„Aufträge: 3, Einträge für dich nicht freigegeben“, nie eine Null. *Netz weg:* gesperrt und nie vorgemerkt. *Kein Recht:*
Prüfliste lesbar, Bestätigung fehlt mit Grund. *Während der Prüfung kommt etwas Neues hinzu:* Zahl oben zählt
mit, die Zeile wartet als „1 neu“; das Eintippen gilt weiter, der Satz nennt die neue Summe. *Jemand anderes hat
inzwischen abgeschlossen:* Die Seite sperrt und nennt Person und Zeit.

**Zeitlinie:** keine (`15-rahmen.md`, Ansicht 3). Es zählt nur diese eine Handlung.

**Wieder öffnen:** kleine Fläche auf derselben Seite, Grund ist Pflicht und geht ins Einsatztagebuch. Abschließen
darf nur die Einsatzverwaltung, wieder öffnen auch der System-Admin. Hat die Aufbewahrung schon gegriffen oder ist
dies nur der Spiegel, steht statt der Taste der Grund.

**Weg dorthin:** Taste in den Einsatzdaten. Sind alle Kräfte entlassen und ist nichts offen, schlägt der
Überblick den Abschluss als Handlung vor.

---

## 5. Ausgeben: Einsatzbericht und Einsatzakte

**Form:** Dokument. Zwei Druckansichten zusammengelegt.

**Aufgabe:** Etwas für Nachbereitung oder Behörde in die Hand bekommen. S2 oder Einsatzleitung, am Rechner.

**Heute:** Zwei Seiten mit zwei Einstiegen; der Unterschied steht nirgends davor.

```
Ausgeben      [ Kurzbericht ]  [ Einsatzbericht ]  [ Einsatzakte ]          [[ Drucken oder als PDF ]]
              wenige Seiten    wählbare Teile      alles, mit Tagebuch      [ Anhänge und Tabellen (ZIP) ]
Teile                          +------------------------------------------------------+
_x_ Stammdaten  _x_ Führung    |   Vorschau des Blatts                                |
_x_ Kräfte      _ _ Bilanz     |   VORLÄUFIG, Einsatz läuft                           |
_ _ Tagebuch-Auszug ...        +------------------------------------------------------+
Stand 1412, _neu laden_
```

- **Haupttaste:** „Drucken oder als PDF“. Das ZIP gibt es nur bei der Einsatzakte.
- **Vollständig oder gar nicht** bleibt: Ein gesperrtes Modul nennt sich, und Abwählen ist der Ausweg.
- Die Akte lädt erst, wenn jemand sie wählt. Ihr Abruf der Betroffenen wird protokolliert
  (`pages/EinsatzakteDruckPage.tsx`, Kopfkommentar); ein bloßes Umschalten darf das nicht auslösen, deshalb
  steht vor der Vorschau „Einsatzakte laden“.
- *Netz weg:* gesperrt mit Grund. *Handy:* Auswahl und Taste, Vorschau darunter in Seitenbreite.
- Die Auswahl der Teile steht wie heute in der Adresse und ist teilbar. Die Einsatzakte behält ihre festen Kapitel
  und Anlagen.
- **Zeitlinie:** keine, weder am Schirm noch auf dem Blatt.
- Alte Adressen `…/einsatzdaten/bericht` und `…/akte` öffnen die passende Wahl.

---

## 6. Führungsorganisation (heute „Einsatzabschnitte“)

**Form:** Tafel als hängender Baum, daneben die Akte des Abschnitts. Zwei Ansichten zusammengelegt.

**Aufgabe:** Festlegen und zeigen, wer wen führt, und sehen, welcher Abschnitt Hilfe braucht.
Einsatzleitung und S3, beim Aufbau und bei jeder Umgliederung; danach liest sie jeder.

**Was heute bricht**
- Zwei Ansichten derselben Daten: Die Gliederung ändert, das Organigramm liest
  (`pages/EinsatzabschnittePage.tsx:135`). Wer das Bild vor Augen hat, kann es nicht anfassen.
- Bild fuekw/021: fünfmal gelb „ohne Leiter“ und fünf gleiche Tasten. Der eine wichtige Wert geht unter.
- „Planmäßig“ ist grün, dazu Gelb, Rot und gelbe Zeichen (Handbuchbild `einsatzabschnitte`). Alles leuchtet.
- Am Handy liegt der gewählte Abschnitt unter dem ganzen Baum.

**Rechner**
```
Führungsorganisation     [ Drucken ]  [ In Lagebericht übernehmen ]  [ Mehr ]      [[ Abschnitt anlegen ]]
4 Abschnitte ohne Leitung, _der Reihe nach eintragen_     6 Einheiten ohne Führer, _eintragen_

                 Einsatzleitung  ELW 2 Musterstadt  Max Mustermann              │ UHS Turnhalle
                 S1 —   S2 Eva Muster   S3 —   S4 —   S5 —   S6 Tim Beispiel    │ in Sanitätsdienst
     ┌──────────────────────┬──────────────────────┐                           │
 Sanitätsdienst         Betreuung              Logistik                         │ Lagezustand
 GELB angespannt        1/20-1                 1/30-1                           │ [nicht beurteilt][planmäßig]
 1/10-1                 0/1/0//1               0/0/2//2                         │ [angespannt][kritisch ✓]
 1/1/6//8                 ▭ Betreuungsgruppe     ▭ Erkundungstrupp              │ seit 1405, S3
 │                                                                              │
 ├ UHS Turnhalle  ROT kritisch  1405                                            │ Leitung    _eintragen_
 │   ▭ Sanitätsgruppe UHS                                                       │ Rufname    _1/11-1_
 └ ▭ Sanitätszug Musterstadt                                                    │ Auftrag    _Patienten …_
                                                                                │ Stärke     0/1/1//2
 Noch nicht zugeordnet:  ▭ Logistiktrupp                                        │ Einheiten  1, _hinzufügen_
                                                                                │ Aufträge   2 offen, zeigen
                                                                                │ [ Umhängen ]  [ Auflösen ]
```
Die Kästen sind taktische Zeichen nach DV 102. Passen die Abschnitte nicht nebeneinander, brechen sie in eine
zweite Reihe um; quer gerollt wird nie.

**Handy / Handschuh**
```
Führungsorganisation
4 ohne Leitung, _eintragen_
ROT  UHS Turnhalle   kritisch 1405
GELB Sanitätsdienst  angespannt
Betreuung            planmäßig
Logistik             nicht beurteilt
[[ Abschnitt anlegen ]]
```
Eine eingerückte Liste, Abweichungen zuerst wählbar. Ein Abschnitt öffnet als ganze Fläche mit Lagezustand
und Anrufen oben. Mit Handschuh sind das vier Flächen zu je 72 px, darunter der Rest der Akte.

**Haupttaste:** „Abschnitt anlegen“. Name genügt, der Rest steht danach rechts offen.

**An der Sache:** Alles in der rechten Akte. Umhängen: Abschnitt oder Einheit wählen, „Umhängen“, dann
bekommen alle erlaubten Ziele eine Unterkante, auch „Oberste Ebene“; der zweite Tipp hängt um. Ziehen geht
zusätzlich. Beides mit Rückgängig. Der Lagezustand wirkt sofort und schreibt wie heute ins Einsatztagebuch
(`pages/einsatzabschnitte/AbschnittDetail.tsx:320`): Er ist eine Beurteilung durch einen Menschen. Deshalb bewegen
Pfeiltasten nur den Fokus; erst Tippen oder Enter setzt (BE5). „Rückgängig“ schreibt einen zweiten Eintrag, der
erste bleibt stehen (BE1). Hat inzwischen jemand anderes beurteilt, fragt die Seite mit dessen Wert nach (MP1).
„Leitung der Reihe nach“ zeigt je Abschnitt Name und Vorschläge aus den dort eingesetzten Kräften.

**Zustände:** *Leer:* Einsatzleitung als Wurzel und „Noch keine Abschnitte. Alle Kräfte führt die
Einsatzleitung direkt.“ *Nicht beurteilt* ist ein eigenes Wort ohne Farbe und nie Entwarnung. *Kein Recht:*
Bild bleibt, Tasten fehlen, Grund oben. *Fremde Umgliederung:* ändert nichts unter dem Zeiger, sondern wartet
als „2 Änderungen, zeigen“. *Viele:* Ab drei Ebenen oder 20 Kästen klappen Einheiten zu „4 Einheiten“ zusammen.

**Zeitlinie:** Wechsel des Lagezustands als Marken; der gewählte Abschnitt hebt seine hervor. So sieht man, seit
wann es kippt.

**Verhältnis zu „Kräfte“:** Die Tafel dort beantwortet „Wer ist wo?“, diese Seite „Wer führt wen?“. Ein
Spaltenkopf dort öffnet dieselbe Akte. Es gibt also eine Bearbeitung, nicht zwei.

**Entfällt oder wandert:** Umschalter Gliederung/Organigramm (alte `?ansicht=` landet hier); Tasten „Leiter
eintragen“ je Zeile → Sammelzeile; „Alle auf-/zuklappen“ → „Mehr“; Fenster „Verschieben unter …“ → Umhängen.
Filter „nur kritische“, Kurzbezeichnung, Stärke mit und ohne Unterabschnitte, „Alle Aufträge dieses Abschnitts“,
Sprechgruppen (auch neu anlegen), weitere Verbindungen, Bemerkung und „Auf Karte zeigen“ bleiben in der Akte.

---

## 7. Dokumente

**Form:** Bestand mit Vorschau. Umgebaut.

**Aufgabe:** Einen Plan oder Befehl schnell ansehen; eine Datei ablegen, die gerade kommt. S2 am Rechner;
Kräfte am Handy, um ein Foto zu geben.

**Was heute bricht**
- Ein Druck auf den Titel lädt die Datei herunter (Handbuch `dokumente.md`, „Den Titel wählen, um die Datei
  herunterzuladen“). Ansehen ist der häufige Wunsch.
- Leer (Bild fuekw/024): ein großer Kasten mit rotem Quadrat vor „Noch keine Dokumente abgelegt“ und zwei
  Einstiegen (`pages/DokumentePage.tsx:422`, `:424`), die im Kopf nochmals stehen (`:469`, `:473`).
- Jede Zeile trägt einen roten Papierkorb (Handbuchbild `dokumente`). Rot ohne Lage.

**Rechner**
```
Dokumente  3       _Suchen_   _Kategorie_   _Bezug_          [ QR-Code für Externe ]   [[ Datei ablegen ]]

■ Eingang 1    Pegel Mühlbach.png    J. Beispiel, Polizei Musterstadt, 2144
               „Pegel an der Brücke, Zufahrt Nordseite überflutet“       [ Übernehmen ]  [ Verwerfen ]
-----------------------------------------------------------------------------------------------
Mühlbach an der Brücke     Foto            —               2144   │  +---------------------------+
Einsatzbefehl Deich        Befehl          —               2144   │  |  Vorschau                 |
Lageplan Ortsteil Nord     Lagekarte/Plan  Sanitätsdienst  2144   │  +---------------------------+
                                                                  │  _Mühlbach an der Brücke_
        Dateien hierher ziehen oder einfügen                      │  Kategorie _Foto_   Bezug _—_
                                                                  │  [ Herunterladen ]  [ Original mit Standort ]
                                                                  │  [ Entfernen ]
```

**Handy / Handschuh:** Haupttaste „Foto oder Datei ablegen“ unten. Zeile öffnet die Vorschau als ganze Fläche.
Mit Handschuh: Foto aufnehmen und ablegen, Kategorie „Foto“ steht als große Fläche oben.

**Haupttaste:** „Datei ablegen“. Wer nur einreichen darf, sieht „In den Eingang legen“ und „Meine Eingänge“.

**Ablegen:** Datei wählen, ziehen, einfügen oder fotografieren. Danach eine Fläche mit fünf sichtbaren
Kategorien; keine ist vorgewählt, das bleibt bewusst so. Der Titel kommt aus dem Dateinamen und ist änderbar.
Mehrere Dateien: gleiche Kategorie für alle oder je Datei. Ob der Server mehrere in einem Zug nimmt: nicht geprüft.

**An der Sache:** Titel, Kategorie und Bezug in der Vorschau. Übernehmen öffnet dieselbe Fläche, vorbefüllt.

**Zustände:** *Leer:* eine Zeile „Noch keine Dokumente“ und die Ablagefläche, sonst nichts. *Lädt hoch:*
Fortschritt in der Zeile, danach „wird geprüft“. *Keine Vorschau möglich:* Dateityp, Größe, Herunterladen.
*Netz weg:* „Dokumente sind ohne Netz nicht geladen“ (`api/queryKeys.ts` nimmt sie bewusst aus), Ablegen
gesperrt, nichts wird vorgemerkt.
*QR nicht möglich:* Grund an der Taste (nur über HTTPS). *Entfernen:* zweite Handlung, „Der Nachweis im
Einsatztagebuch bleibt.“

**Zeitlinie:** Ablagezeitpunkte als Marken; das gewählte Dokument hebt seine hervor.

**Entfällt:** Fenster „Bearbeiten“, Stift und Papierkorb je Zeile (jetzt rechts), Spaltenwahl. Dateiname, Größe
und Ablegende stehen in der Vorschau. Sortieren nach Titel, Kategorie, Bezug und Zeit bleibt.

---

## 8. Einrichtung (heute 13 Reiter „Einstellungen“)

**Form:** Einrichtung, eine durchsuchbare Seite. 13 Reiter werden fünf Abschnitte.

**Aufgabe:** Festlegen, nach welchen Regeln dieser Einsatz arbeitet. Einsatzverwaltung, am Anfang, meist
einmal. Fast immer gilt die Vorgabe der Organisation; gesucht wird die Abweichung.

**Was heute bricht**
- 13 Reiter in zwei Zeilen im Führungswagen, in drei am Handy (Bilder fuekw/060 bis 071, handy/060 bis 072).
  Alles in schmaler Spalte links, rechts leer.
- Drei Speicherwege nebeneinander: Leiste „Speichern“, sofort wirksam, eigenes Fenster.
- Die Leiste ersetzt immer den ganzen Satz (`pages/einstellungen/einsatzEinstellungenForm.ts:16`). Zwei
  Personen in zwei Reitern können sich so überschreiben. Ob der Server das abfängt: nicht geprüft.
- Dinge des laufenden Einsatzes stecken zwischen Vorgaben: Pegel, Helfer alarmieren
  (`pages/einstellungen/EinsatzGeraete.tsx:484`).
- Die Fachseiten schicken dafür weg: `pages/WetterPegelPage.tsx:82` und `:194`, `pages/AbloesungPage.tsx:317`.

**Wohin jeder Reiter geht**

| Heute | Neuer Ort | Abweichung |
| --- | --- | --- |
| Allgemein | Einrichtung, „Regeln und Nummern“ | Einstiegsmodul, Zeit und Zeitzone, Einheiten, Koordinaten, PZC-Liste |
| Verhalten & Automatik | Einrichtung, „Regeln und Nummern“ | Fristen, „Automatische ETB-Einträge“, „Wartet lange im Bereitstellungsraum“; Nummernkreis nach der ersten Nummer gesperrt, Grund an der Zeile |
| Module | Einrichtung, „Module“ | eigene Tabelle; Recht `incident:modules` |
| Benachrichtigungen | Einrichtung, „Benachrichtigungen“ | Matrix Eingang mal Funktion |
| Aufbewahrung | Einrichtung, „Aufbewahrung und Speicher“ | auch nach dem Abschluss änderbar; steht zusätzlich in Ansicht 4 |
| Speicher | Einrichtung, „Aufbewahrung und Speicher“ | nur Anzeige, Sprung zur Datei; am Spiegel die führende Instanz |
| Pegel | Wetter & Pegel, an der Pegelzeile | Recht dort ist heute schon Schreiben in Wetter & Pegel |
| Kennzahlen | Lagebild, „Anzeige anpassen“ | zwei Schalter |
| Ablösung | Einrichtung, „Ablösung“; Schichtlänge zusätzlich im Plan | Schichtmodell, Länge je Abschnitt, Dienst und Ruhe; wie `06-zeitplaene.md` und `16-dialoge.md` |
| Unterkunft | Unterkunft planen, „Richtwerte“ | rund 40 Werte; Quelle auf Tippen statt als Textspalte |
| Geräte (Geräte, Helfer, Externe, Anbindungen) | Zugang zum Einsatz (Ansicht 9) | vier Gruppen, je eigenes Recht |
| Geräte (Helfer-Alarm) | Kräfte, dazu wie heute der Einsatzkopf | Alarmieren ist Handlung, keine Einstellung |
| Zugriff | Zugang zum Einsatz (Ansicht 9) | Gruppe „Personen“ |
| Anzeige | Schalter „Umstände“ im Kopf | gilt fürs Gerät: Hell/Dunkel/System, Dichte, Helligkeit |

Jede alte Adresse landet am neuen Ort. Auf der Seite bleibt ein Verzeichnis „Steht an der Sache“ mit
diesen Zielen, und die Suche findet auch sie („Pegel“ führt zu Wetter & Pegel). Ist das Zielmodul ausgeblendet,
sagt der Treffer das und bietet „Einblenden“ an.

**Rechner**
```
Einrichtung        _Einstellung suchen_            [ Nur Abweichungen: 3 ]
                   │
Regeln und Nummern │ Zeit und Orte
Module             │ Zeitdarstellung          _Taktisch_                 wie Organisation
Benachrichtigungen │ Koordinaten              _MGRS / UTMREF_            wie Organisation
Ablösung           │ Einstieg in den Einsatz  _Überblick_                weicht ab, _zurück zu ETB_
Aufbewahrung und   │
  Speicher         │ Fristen
Steht an der Sache │ Meldung bestätigen bis   _5 min_                    wie Organisation
  Pegel            │ Auftrag quittieren bis   _keine Frist_              wie Organisation
  Kennzahlen       │ Einheit meldet sich alle _45 min_                   weicht ab, _zurück zu 60 min_
  Richtwerte       │
  Zugang           │ Nummern
                   │ Einsatztagebuch          ETB-1      gesperrt, erste Nummer ist vergeben
```

**Module:** eine Zeile je Modul in der Ordnung der Navigation, Schalter „sichtbar“ und benötigte Rolle; oben
„19 von 34 sichtbar, Vorgabe übernehmen“. Zeigt vorher, was eine Änderung bewirkt: „3 Personen sehen es dann nicht.“
**Benachrichtigungen:** Matrix nur am Rechner. Am Handy wählt man zuerst die Funktion („S2“), dann steht die
Liste der Eingänge mit Schalter.

**Handy / Handschuh:** Verzeichnis als Liste, Abschnitt als eigene Fläche, eine Angabe je Bild.

**Haupttaste:** in Ruhe keine. Ist eine Angabe offen, ist „Übernehmen“ hell, und nur sie. Die Leiste
„Speichern“ entfällt; es gibt genau einen Weg.

**Voraussetzung:** „Übernehmen“ je Angabe braucht einen Schreibweg je Feld mit Vergleich des alten Werts. Mit dem
heutigen Vollersatz wäre es gefährlicher als die Leiste.

**Zustände:** *Kein Recht:* je Abschnitt eigener Grund, Werte bleiben lesbar. *Abgeschlossen:* „Einsatz ist
abgeschlossen. Änderbar ist nur die Aufbewahrung.“ *Netz weg:* Werte des Einsatzes lesbar; Vorgaben der
Organisation und Eingänge je Funktion „ohne Netz nicht geladen“. *Suche ohne Treffer:* „Nichts gefunden.
Vorgaben der Organisation stehen in der Verwaltung.“

**Zeitlinie:** keine (`15-rahmen.md`, Ansicht 3). Die Uhr steht im Kopf.

---

## 9. Zugang zum Einsatz (neu)

**Form:** Bestand, der erste Teil als Handlung. Entsteht aus „Zugriff“ und „Geräte“.

**Aufgabe:** Wissen und bestimmen, wer diesen Einsatz sieht oder bedient, und bis wann. Einsatzverwaltung oder
S6; beim Aufbau oft mit dem Handy neben dem Gerät, das gekoppelt wird.

**Was heute bricht:** Die Antwort liegt auf zwei Reitern und fünf Kästen (`EinsatzGeraete.tsx:484` bis `:496`).
Bild fuekw/069 zeigt drei blaue Haupttasten zugleich.

**Rechner**
```
Zugang zum Einsatz      _Suchen_                                             [[ Zugang geben ]]

■ 2 Helfer warten auf Bestätigung      Finn Platzhalter, Nora Exempel   [ Der Reihe nach bestätigen ]
-----------------------------------------------------------------------------------------------
Personen 6        Max Mustermann      Einsatzverwaltung    S3               _ändern_
                  Eva Muster          Führungspersonal     S2               _ändern_
Geräte 2          Tablet UHS          UHS Turnhalle        bis 0600         zuletzt 1410
                  Lagemonitor         nur Anzeige          bis 0600         GELB läuft in 40 min ab
Helfer 14         12 aktiv, 2 pausiert                                      _alle zeigen_
Externe 1         Polizei Musterstadt  Link, nur Gesamtzahlen   bis 2400    3-mal geöffnet
Anbindungen 1     Leitstellen-Abgleich  liest diesen Einsatz                 zuletzt 1409
```
„Zugang geben“ fragt zuerst: **Person, Gerät, Helfer oder Externe?** Danach nur die Angaben dieser Art.
Bei Gerät, Helfer und Externen steht am Ende ein großer QR-Code mit Restzeit; der Gerätecode gilt einmal und
zehn Minuten, wie heute.

| Gruppe | Handlungen, alle bleiben | Recht |
| --- | --- | --- |
| Personen | hinzufügen, Rolle, Führungsstelle/Funktion, entfernen (die letzte Verwaltung nicht); Notweg „Einsatzverwaltung bestimmen“ mit Grund (`pages/einstellungen/EinsatzleitungBestimmen.tsx`) | `incident:members`; Notweg: System-Admin oder Führungskraft der Organisation |
| Geräte | koppeln mit Ansicht/Stelle/Bezeichnung, neuer Code, verlängern, widerrufen | `incident:devices` |
| Helfer | einladen, selbst angemeldete bestätigen oder ablehnen, ändern, verlängern, entfernen, alle abmelden, Review-Zugang | `incident:helpers` |
| Externe | Link mit Empfänger, Stufe und Gültigkeit; Öffnungen; widerrufen | `incident:sharing` |
| Anbindungen | Freigabe je Maschinenzugang geben oder nehmen | `incident:sharing` |

**Handy / Handschuh:** Gruppen mit Zahl, wartende Helfer oben. „Zugang geben“ unten. Der QR-Code füllt den
Schirm und steht immer dunkel auf hell. Helfer werden einzeln bestätigt, weil jeder eine Zuordnung braucht.

**Haupttaste:** „Zugang geben“. **An der Sache:** Rolle, Funktion, Bezeichnung und Gültigkeit in der Zeile.
Widerrufen und „alle Helfer abmelden“ sind zweite Handlungen und nennen die Folge.

**Zustände:** *Leere Gruppen* bleiben als Zeile stehen („Externe: niemand“), denn genau das ist die Auskunft.
*Fehlendes Recht:* Gruppe „nicht freigegeben“, nie „0“. *Netz weg:* Personen lesbar, alle
anderen Gruppen „ohne Netz nicht geladen“; widerrufen geht nicht, und das steht deutlich da. *Viele Helfer:* zusammengefasst, Suche öffnet die Liste. *Abgeschlossen:* Geräte und
Maschinenzugänge „getrennt mit dem Abschluss“, Links und Einladung „beendet“.

**Zeitlinie:** rechts die Abläufe von Geräten, Helfern und Links. Ein Lagemonitor, der um 0600 dunkel wird, steht
damit schon um 0200 sichtbar da.

---

## 10. Planung

**Form:** Plan. Vier Reiter werden eine Fläche.

**Aufgabe:** Einen Dienst so besetzen, dass keine Stelle offen und niemand doppelt verplant ist. Planende der
Bereitschaft, Wochen vorher, am Rechner; kurz vorher am Handy nachbessern.

**Was heute bricht:** Posten, Helfer und Ablauf liegen auf eigenen Reitern (`planung/PlanungPage.tsx:260` bis
`:270`). Wer im Plan sieht, dass ein Posten zu kurz ist, verlässt den Plan. Alle besetzten Blöcke sind grün
umrandet (Handbuchbild `vorplanung/plan`), die zwei roten und der eine gelbe fallen kaum auf. Ein Bild der Seite
im Rundgang fehlt; beurteilt nach den Handbuchbildern `plan`, `posten` und `karte`.

**Rechner**
```
‹ Einsätze   _Stadtfest Musterstadt_   _Sanitätsdienst_   _Marktplatz_   _26.06. 1000 bis 2400_
             höchstens _12 h_ im Dienst, mindestens _8 h_ Ruhe     [ Karte ] [ Mehr ]  [[ In Einsatz übernehmen ]]

2 doppelt verplant, _zeigen_      2 Stellen offen, _zeigen_            [ Ganze Planung ] [ Sa 26.06. ]
                       10    12    14    16    18    20    22    24   │ Personen   _Suchen_
Ablauf                 │Eröffnung            │Konzert    │Feuerwerk   │ frei am gewählten Block
Marktplatz                                                            │ Anna Probe        RS
UHS Marktplatz  3      [GELB Greta, Ben, Mia ][Emil, Ida, Nora     ]  │ Clara Muster      RH
Festmeile                                                             │ schon im Dienst
Streife 1       2            [Karl, Lotte][Karl, Lotte][Karl, Lotte]  │ Karl Beispiel     6 h
Streife 2       2            [Oskar, H.  ][GELB Hanna  ][GELB 2 offen]│ Helfer 2
Pause                                       [ 1 h ]                   │ Finn Platzhalter
_Posten_   _Programmpunkt_   _Schichten erzeugen_                     │ _Helfer erfassen_
```
Besetzt ist ruhig und umrandet. Gefüllt ist nur, was eine Handlung braucht, immer gelb und mit Wort: „offen“,
„doppelt verplant“, „Qualifikation fehlt“, „zu lange im Dienst“, „nicht verfügbar“. Rot kommt nicht vor, ein
Planfehler ist kein Alarm (`06-zeitplaene.md`). Voller Name und Zeit stehen, sobald der Platz reicht, sonst im geöffneten Block.

**Handy / Handschuh:** Kopf, dann die Befunde als Handlungen („Streife 2, 2100 bis 0000: 2 Personen fehlen,
_einteilen_“), dann je Posten die Blöcke nach Beginn. Einteilen über Tippen: Block, dann Personen, die zu dieser
Zeit frei sind. Der Handschuh ist hier selten; Ziele wachsen trotzdem.

**Haupttaste:** „In Einsatz übernehmen“, wie heute. „Einsatz anlegen“ hieße wie der leere Neubeginn in Ansicht 2.
Sie öffnet die Übernahme: Vorschau vom Server, offene Entscheidungen, Vorlage.
Fehler sperren mit Grund; ändert sich der Plan dabei, lädt die Vorschau neu. Es entsteht immer ein neuer Einsatz,
und er beginnt sofort; das steht über der Taste. Nach der Übernahme heißt sie „Zum Einsatz E-2027-0014“.

**An der Sache:** Kopfangaben je für sich. Posten am Zeilenkopf: Herkunft, Bezeichnung, Abschnitt,
Schichtlänge, Soll, Qualifikation, Reihenfolge. Blöcke: aufziehen, verschieben, an der Kante ändern, kopieren;
Ersatzweg ist Antippen und Uhrzeit eingeben. Am Block stehen auch Soll, Qualifikation und Notiz. Einteilen: Block
wählen, Person tippen, oder ziehen. Alles mit Rückgängig. Posten löschen nennt die Zahl der Blöcke, die mitgehen.

**Zustände:** *Neu:* leeres Raster mit einer Zeile: „Zuerst einen Posten anlegen, dann Schichten erzeugen.“
*Mehr als drei Tage:* Tagesauswahl statt Tasten. *Netz weg:* „ohne Netz nicht geladen“; eine offene Seite bleibt lesbar. *Kein Planungsrecht:*
Seite nicht erreichbar, mit Grund. *Übernommen:* schreibgeschützt, Zeile mit Link und Löschdatum. *Zwei planen
zugleich:* Wer zieht, während der andere denselben Block ändert, bekommt beide Stände gezeigt.

**Zeitlinie:** Das Raster ist die Zeit. Die Einsatzlinie unten entfällt, weil noch kein Einsatz läuft. Der Ablauf
steht als oberste Zeile auf derselben Achse.

**Entfällt oder wandert**
- Reiter Posten, Helfer, Ablauf → Zeilenkopf, rechte Leiste, oberste Zeile. Alte `?reiter=` öffnen die Stelle.
- Tabelle der Posten mit Herkunft und Soll → „Mehr“, „Posten als Liste“; praktisch bei vielen Posten.
- Kasten „Planung“ mit „Bearbeiten/Speichern“ → Kopfzeile. Fragt weiter bei mehr als 14 Tagen.
- Karte bleibt eigene Seite. Druck (Aushang je Posten, Zettel je Person), Excel mit drei Zeitformen, „Als Kopie
  anlegen“ und „Planung löschen“ stehen unter „Mehr“.

**Planung anlegen:** dieselbe Fläche wie Ansicht 2, ohne Alarmzeit, mit Zeitraum; Vorgabe Sanitätsdienst.
Haupttaste „Planung anlegen“. Mehr als 14 Tage fragt nach, mehr als 366 geht nicht.

---

## Ausdrücklich gestrichen oder verlegt

- **Ganz gestrichen** sind nur Formen, keine Funktionen: Anlegen-Kachel, Umschalter Gliederung/Organigramm,
  Speichern-Leiste, Spaltenwahl bei Dokumenten und Planungen, Zeilen-Papierkorb.
- **Verlegt:** alles aus der Tabelle in Ansicht 8; Planungsliste; Bericht und Akte; Abschluss.
- **Neu und vom Server abhängig:** Zähler offener Handlungen in der Einsatzliste, Schreibweg je Feld in der
  Einrichtung, Hinweis auf einen gleichen laufenden Einsatz.

## Wo die Vorgaben nicht tragen

1. **Zeitlinie auf jeder Seite:** Einsatzliste, Planung und Anlegen liegen vor oder neben einem Einsatz. Abschließen,
   Ausgeben und Einrichtung brauchen sie nicht; `15-rahmen.md` legt das fest.
2. **Genau eine Haupttaste:** Die Einrichtung hat in Ruhe keine. Eine erfundene Taste wäre schlechter.
3. **Einrichtung gleich Schreibtisch:** Geräte koppeln und Helfer bestätigen geschieht mit dem Handy vor Ort.
   Darum ist Ansicht 9 ein Bestand und keine Einrichtung.
4. **Tafel für Abschnitte:** Spalten zeigen eine Ebene. Abschnitte haben mehrere; es braucht den Baum.
5. **„Ins Einsatztagebuch nur Menschliches“:** Der Wechsel des Lagezustands schreibt heute einen Eintrag von
   selbst. Er gibt eine menschliche Beurteilung wieder und soll bleiben.

## Nicht geprüft

- PDF-Vorschau: Bilder sind als `blob:` erlaubt, eingebettete PDF-Rahmen nennt die Schutzregel nicht
  (`crates/lifeline-fachmodule/src/schutzkoepfe.rs:48`, `:57`). Vermutlich braucht es eine eigene Darstellung; nicht erprobt.
- Ob die Rechte am neuen Ort reichen. Heute: Regeln der Ablösung mit Schreibrecht in der Ablösung, Kennzahlen mit
  Schreibrecht in irgendeinem Modul (Kapitel `einsatz-einstellungen`, „Wer was darf“).
- Wie viele Personen eine Modul-Änderung trifft und ob der Server das liefern kann.
- Bilder fehlen für: Fenster „Einsatz anlegen“, Seite Planung im Rundgang, Anzeige im Führungswagen, gefüllte
  Pegel/Geräte/Speicher, abgeschlossenen Einsatz und alle Ansichten mit Handschuh.
- Die Skizzen sind nicht mit echten Längen und nicht am Handy erprobt.

## Gegenprüfung

- Geprüft: rund 20 Belege an Code und Bildern. Die Fundstellen stimmen.
- Falsch war: Dokumente und Planungen bleiben ohne Netz nicht lesbar. Zugang nur zum Teil. Berichtigt.
- Handschuh sperrte in mehreren Ansichten das Ändern. Jetzt sperrt er nichts mehr.
- Der Lagezustand schreibt ins Einsatztagebuch. Pfeiltasten setzen ihn nicht mehr, ein fremder Wert wird erfragt.
- Angeglichen an 06, 15 und 16: Planfehler gelb, keine Zeitlinie auf drei Seiten mehr, Ablösungsregeln in der Einrichtung.
- Nachgetragen: Folgen des Abschlusses für Links und Helfer, Notweg, vergessene Angaben der Abschnitte.
- Offen: Ohne Schreibweg je Feld am Server darf die Einrichtung nicht umgebaut werden.
- Nicht geprüft: Verhalten am echten Gerät, Längen der Skizzen.
