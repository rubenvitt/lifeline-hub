# Führung: handeln

Überblick, Aufträge und Einsatzbefehle, Termine (heute Erinnerungen), Lagebesprechung.

Belege: `fuekw/018` meint `rundgang/fuekw/018-….png` (1440 × 900) des Rundgangs vom 23.12.2026, `handy/…` entsprechend (390 × 844), `shots/…` die früheren Aufnahmen; alle liegen nur im Arbeitsordner der Sitzung, nicht im Repo. Codepfade ohne Präfix gelten ab `frontend/src/`. „Server nötig“ heißt: Das geht heute mit den vorhandenen Schreibwegen nicht. Die Skizze des Überblicks folgt den Demo-Daten um 2203, die übrigen Skizzen tragen erfundene Beispiele. `[[ … ]]` ist die eine helle Haupttaste, `[ … ]` eine normale Taste.

## Kern

- Der Überblick zeigt keine Zähler mehr, sondern Sätze mit der passenden Taste. Der nächste Schritt klappt in der Zeile auf.
- Rot ist, was niemand angefasst hat. Sobald eine Stelle übernimmt, wird aus der Fläche ein Umriss.
- Aufträge und Befehle stehen in einer Liste, geordnet nach dem Schritt, der fehlt, nicht nach „ohne Frist“.
- Erteilt wird neben der Liste, nicht in einem Dialog darüber. Die Taste nennt den Empfänger.
- Aus dem Modul Erinnerungen wird „Termine“: die große Ansicht der Zeitlinie, mit allem, was kommt.
- Die Lagebesprechung führt durch Vorbereiten, Halten und Abschließen. Aus dem Entschluss entstehen Aufträge.

---

## 1. Überblick

**Seitenform:** Handlung. Startseite jedes Einsatzes (`/ueberblick`).

**Aufgabe:** „Was muss ich jetzt tun, und kümmert sich schon jemand?“ Das fragen Einsatzleitung, S3 und Führungsassistenz alle paar Minuten, und jede ablösende Person beim Hinsetzen.

**Was heute bricht**
- Keine Zeile trägt eine Handlung. „kritisch: UHS Turnhalle“ und „Ausfall: Rettungsstaffel …“ sind nur Sprünge (`fuekw/018`; Ziele in `lage/alarmZiel.ts`).
- Eine Sofortmeldung von 2007 ist seit 2007 bestätigt, aber niemand bearbeitet sie (`fuekw/051`, Text). Der Überblick zeigt nur ein rotes „SOFORT“ und sagt weder das eine noch das andere (`fuekw/018`).
- Dieselbe Sache steht mehrfach da: „Nächste Lagebesprechung 2219“ und „Lagebesprechung 2219“, weil Termin und Erinnerung getrennte Quellen sind (`pages/fuehrung/ueberblickDaten.ts:577-594`).
- Fünf Abschnitte nach Modul mit je höchstens drei Einträgen (`pages/fuehrung/offeneVorgaenge.ts:45`). Man muss wissen, in welchem Modul das Problem liegt.
- Am Handy beginnt die erste Meldung bei rund 640 von 844 px, der zweite Alarm ist nur „+1“ (`handy/018`).

**Neuer Entwurf, Rechner**

```
 Sechs Dinge brauchen eine Handlung           [Alle | Meine Stelle]  |  Lage
                                                                      |  5 Abschnitte, 1 kritisch
 ■ UHS Turnhalle ist kritisch                       gemeldet 2059     |
   „Aufnahmekapazität nahezu erschöpft“, Nr. 179                      |  EA 1 Sanitätsdienst  angespannt
   [[ Auftrag erteilen ]]  [ Ich übernehme das ]  [ Öffnen ]          |    1/1/6//8   zuletzt 2144
                                                                      |   EA 1.1 UHS Turnhalle  kritisch
 □ Sofortmeldung der Rettungsstaffel              2007, bestätigt     |  EA 2 Betreuung       planmäßig
   Niemand bearbeitet sie, seit 1 h 56.                               |    0/1/0//1   zuletzt 2134
   [ Ich übernehme das ]  [ Öffnen ]                                  |  EA 3 Logistik        planmäßig
 ▲ Rettungsstaffel und Sanitätsgruppe UHS: Ausfall                    |    …
   [ Ersatz anfordern ]  [ Ich übernehme das ]  [ 30 min später ]     |
 ▲ 3 Aufträge ohne Quittung                 ältester seit 1 h 29      |  Zuletzt entschieden
   [ Nachfragen ]  [ Öffnen ]                                         |  2129  Nr. 191  Weitere
 ▲ 12 neue Meldungen                              älteste 1741        |        Sanitätsgruppe nachgefordert
   [ Meldungen lesen ]                                                |
 ▲ 2 Gefahrengebiete nicht bestätigt                [ Prüfen ]        |
                                                                      |
 Läuft, andere sind dran (2)                                          |
 □ 2 RTW nachgefordert       Leitstelle, seit 1 h 02   [ Nachfragen ] |
 □ 1 Betreuungsgruppe        Kreisverband, zugesagt    [ Nachfragen ] |
──────────────────────────────────────────────────────────────────────┴─────────────────────────────
 2007 □      2059 ■     2129 │ jetzt 2203 │  2219 Lagebesprechung   2329 Ablösung Rettungsstaffel
 Schreiben:  2203  Meldung  von …  an …   Satz …                                        [ Eintragen ]
```

- **Ein Satz je Sache.** Zeichen, Satz, seit wann, ein Zusatz, dann die Tasten. Was passiert, steht auf der Taste, nie „Bearbeiten“ oder „OK“.
- **Der Schritt klappt in der Zeile auf.** „Auftrag erteilen“ öffnet drei Felder darunter (An, Was, bis wann), der Empfänger ist vorbelegt, darunter der Satz, der ins Tagebuch geht. Die Liste bleibt sichtbar.
- **„Ich übernehme das“** trennt gesehen von übernommen. Die Zeile wandert nach „Läuft“ und trägt Stelle und Uhrzeit, nicht nur den Namen. Für Meldungen gibt es eine zuständige Person schon (`crates/lifeline-fachmodule/src/meldung/mod.rs:150`); für die übrigen Arten ist der Server nötig. Übernommenes Rot verschwindet nicht: Es steht in „Läuft“ ganz oben mit rotem Umriss und kommt nach 15 min ohne Fortschritt als Fläche zurück.
- **Rot lässt sich nicht zurückstellen,** nur übernehmen oder erledigen. „30 min später“ gibt es nur bei Gelb und legt eine Erinnerung an, die man sieht. Der Prototyp erlaubt es noch überall.
- **Gleiches wird gebündelt, nie weggelassen.** „3 Einheiten ohne Rückmeldung: …“ ist eine Zeile mit allen Namen, statt drei. Bestätigt wird trotzdem einzeln.
- **Zwei Leute, eine Sache.** Wer zuerst übernimmt, hat sie; der Zweite liest „S2 hat 2204 übernommen“ statt es still zu überschreiben. Heute gewinnt beim Zuweisen der Letzte (`crates/lifeline-fachmodule/src/meldung/repo.rs:920-926`), das muss der Server ändern.
- **Nichts springt.** Erledigt jemand anderes eine Zeile, bleibt sie mit „erledigt von S2“ stehen, bis man weitergeht; das Ziel einer Taste wechselt nie von selbst. Nach jedem Druck zeigt der Platz der Taste zwei Sekunden nur die Quittung (Regel aus Paket 13), sonst löst ein doppelter Tipp mit Handschuh die nächste Zeile aus. Neues wartet als „2 neue Punkte zeigen“ über der Liste. Eine neue Sofortmeldung meldet sich zusätzlich im Kopf und mit Ton nach den Einstellungen.

**Welche Art welche Taste bekommt** (heutige Arten aus `lage/alarmZeile.ts:24-37`)

| Rot | Gelb |
| --- | --- |
| Sofortmeldung, überfällige Bestätigung: Empfang bestätigen; danach mit rotem Umriss, bis jemand sie übernimmt (neu) | Dringende Meldung: Empfang bestätigen, falls verlangt, sonst Ich übernehme das |
| Vermisst: Suche anordnen | **Ausfall (heute rot): Ersatz anfordern** |
| Abschnitt kritisch: Auftrag erteilen | Nachforderung überfällig: Nachfragen |
| Rückmeldung oder Auftrag überfällig: Rückmeldung eintragen | Erinnerung fällig: Erledigt |
| | Einsatzzeit zu lang, Ruhe zu kurz: Ablösung planen |
| | Auftrag lange ohne Quittung (neu, siehe 2.): Nachfragen |

„Empfang bestätigen“ ist endgültig und braucht wie heute eine zweite Handlung an derselben Stelle (Paket 12).

Der Ausfall wird gelb, weil die Kraft schon weg ist; die Folge daraus (Abschnitt kritisch) bleibt rot. Das ändert eine heutige Festlegung und hält das Alarmbudget.

**Handy und Handschuh.** Die Überschrift ist einzeilig, die erste Handlung steht direkt darunter. Tippen auf eine Zeile wählt sie, ihre Tasten liegen dann unten in Daumennähe, darüber steht, welcher Sache sie gelten.

```
 ÜBUNG Starkregen…  ■1   2203
 Sechs brauchen eine Handlung
 ■ UHS Turnhalle ist kritisch
   „Aufnahmekapazität nahezu …“
   gemeldet 2059
 □ Sofortmeldung, bestätigt
   niemand bearbeitet sie
 ▲ Zwei Einheiten: Ausfall
 ▲ 3 Aufträge ohne Quittung
 ▲ 12 neue Meldungen
 ▲ 2 Gebiete nicht bestätigt
 Läuft (2) ›        Lage ›
────────────────────────────────
 UHS Turnhalle:
 [[      Auftrag erteilen      ]]
 [ Übernehmen ]      [ Eintragen ]
 Führung  Kräfte  Betroffene  …
```

Mit Handschuh passen drei Zeilen statt fünf ins Bild, die Überschrift zählt weiter alle. Die Zeitlinie ist am Handy eine Zeile „Als Nächstes: 2219 Besprechung“ in „Lage“, nicht über den Tasten.

**Haupttaste:** die erste Taste der gewählten Zeile, ohne Wahl die der obersten. Alle anderen Zeilen haben dieselben Wörter auf normalen Tasten.

**Direkt bearbeitet:** bestätigen, übernehmen, zurückstellen, kurzer Auftrag, Rückmeldung einer Einheit, Lagezustand und Rückmeldezeit eines Abschnitts rechts am Wort.

**Zustände.** *Neuer, leerer Einsatz:* Die Startliste ist die Handlungsliste: Einsatzort, Einsatzleiter, Einsatzabschnitte, Kräfte, erste Lagefeststellung (`pages/fuehrung/startliste.ts`), jede Zeile mit ihrer Taste, ausblendbar wie heute. *Nichts zu tun:* „Nichts wartet auf euch. Stand 2212.“ Nur, wenn alle Quellen geladen sind, sonst „Meldungen konnten nicht geladen werden, die Liste ist unvollständig“ mit „Noch einmal laden“. *Lädt:* Zeilen in Umrissen, Überschrift ohne Zahl. *Netz weg:* letzter Stand mit Uhrzeit. Neue Einträge gehen und heißen „vorgemerkt“. „Empfang bestätigen“ und „Auftrag erteilen“ sind gesperrt und sagen das vor dem Tippen, mit „Als Eintrag vormerken“ als Ausweg. *Kein Recht:* Eine letzte Zeile nennt die Teile: „Nicht für dich freigegeben: Meldungen, Betroffene.“ Wer nur liest, sieht die Sätze ohne Tasten. *Viele:* Rot steht immer ganz da. Gelb ab der achten Zeile hinter „9 weitere zeigen“, gezählt in der Überschrift. *Nach Ablösung oder längerer Pause:* einmal oben „Seit 2040: 14 Einträge, 2 neue Aufträge, UHS Turnhalle jetzt kritisch“ mit „Durchgehen“. Führt in die Übergabe (Paket 02, Ansicht 5).

**Zeitlinie:** links Sofortmeldungen, Zustandswechsel und Entscheidungen, in der Mitte jetzt, rechts die sieben heutigen Quellen der „Nächsten Marken“ (Auftragsfrist, Erinnerung, Lagebesprechung, Pegelhöchststand, Ablösung, Unwetterbeginn, Programmpunkt) und die Bestätigungsfrist einer Meldung. Termin und Erinnerung an denselben Termin sind eine Marke.

**Entfällt oder zieht um.** Die Alarmzeile wird die Liste; ihr Rechenkern bleibt, auch für Lagebild und Lagemonitor (ADR-0057). „Nächste Marken“ geht in die Zeitlinie und in „Termine“ (4.). „Offene Vorgänge“ wird „Jetzt“ und „Läuft“; alle oder meine Stelle bleibt in der Adresse. „n ohne Schicht“ wird eine gelbe Zeile mit „Ablösung planen“. Die Einsatzabschnitte stehen rechts, die Gründe ihres Zustands beim Aufklappen, ebenso „Abschnitt anlegen“. Warnstufe, unbestätigte Gebiete und Pegelnotiz stehen im Kopf, als gelbe Zeile, wenn etwas zu bestätigen ist. Die Tasten Lagebild und Lagebericht entfallen (Navigation „Lage“, Suche). Aus „Eintrag“ wird die Schreibzeile, am Handy „Eintragen“ unten.

---

## 2. Aufträge und Befehle

**Seitenform:** Bestand mit Akte daneben. Die Gruppen sind die Schritte eines Auftrags, wie die Spalten einer Tafel, nur untereinander.

**Aufgabe:** „Ist mein Auftrag angekommen, und wo hängt er?“ S3 und Führungsassistenz, vom Erteilen bis zur Abnahme; Abschnittsleitungen lesen und quittieren.

**Was heute bricht**
- Reiter, Erklärsatz, Überschrift mit Taste und Filterzeile stehen vor drei Aufträgen. Die erste Karte beginnt am Rechner bei rund 310 px, am Handy bei 500 px; mit Handschuh ist am Handy kein einziger Auftrag im Bild (`fuekw/022`, `handy/022`, `shots/handy-handschuh/06`).
- Ein Auftrag ist rund 1,5 h alt, 0 von 1 quittiert, und nichts fällt auf, weil er keine Frist hat (`fuekw/022`). Gruppiert wird nach Frist, nicht nach dem fehlenden Schritt.
- Der Dialog „Auftrag erteilen“ verdeckt die Liste, am Handy liegt seine Taste unter dem Rand (`shots/fuekw-nacht/20`, `shots/handy-nacht/31`).
- Dieselbe Quittung hat beim Befehl einen Rückweg, beim Auftrag nicht (`auftraege/EmpfaengerQuittung.tsx:15-17`, `auftraege/AuftragTeile.tsx:184`).
- Wartezeiten stehen nur in der eigenen Sicht „Verlauf“ (`auftraege/auftragVerlaufKern.ts`).

**Neuer Entwurf, Rechner**

```
 Aufträge und Befehle   [Offen 5 | Abgeschlossen 3]   Suchen …   Filter   [ Auftrag erteilen ]
──────────────────────────────────────────────────┬──────────────────────────────────────────────────
 Wartet auf Quittung (2)                          │ Deich am Pegel kontrollieren              Nr. 12
 ▸ Deich am Pegel kontrollieren   Logistiktrupp   │ An Logistiktrupp. Erteilt 2034 von S3.
   erteilt 2034 ━━━━━━━━━━ 1 h 38 ohne Quittung ▲ │
   Einsatzbefehl Nr. 2, Fassung 3                 │ Auftrag   Deich zwischen km 3 und 5 ablaufen
   3 von 5 quittiert, seit 22 min                 │ Mittel    1 GW-L               Ziel  Deichweg ›
                                                  │ Frist     keine, [ Frist setzen ]
 In Arbeit (1)                                    │ [ Alle Angaben ]
   Zweite UHS einrichten          Abschnitt Süd   │
   quittiert nach 4 min ━ begonnen ━━━ bis 2230   │ 2034  erteilt            ETB Nr. 188
                                                  │ jetzt 1 h 38 ohne Quittung
 Vollzogen, noch abzunehmen (1)                   │
   Sandsäcke zum Tor 2            THW             │ [[ Quittung über Funk erfassen ]]
                                                  │ [ Vollzug melden ]  [ Lagekarte ]  [ Mehr ]
 Entwürfe (1)                                     │
   Einsatzbefehl Nr. 3            zuletzt 2158    │
──────────────────────────────────────────────────┴──────────────────────────────────────────────────
```

- **Gruppen in fester Folge:** Überfällig (nur wenn etwas darin steht, rot), Wartet auf Quittung, In Arbeit, Vollzogen und noch abzunehmen, Entwürfe. Darin sofort, dringend, normal, dann nach Alter.
- **Die Spur in der Zeile** zeigt, wo die Zeit blieb. Das ist die heutige Sicht „Verlauf“ (bis Quittung, bis Beginn, in Arbeit, bis Abnahme), nun an jedem Auftrag.
- **Lange ohne Quittung wird gelb.** Eine Vorgabe je Einsatz oder Organisation gibt es im Server schon (`src/routes/auftrag.rs:208`), sie ist nur nicht immer gesetzt. Vorschlag: Vorgabe ab Werk 15 min, bei sofort 5 min, abschaltbar.
- **Ein Schritt ist hell.** Offen: Quittung erfassen. Quittiert: Vollzug melden, daneben „Bearbeitung beginnen“. Vollzogen: Abnehmen.
- **„Quittung über Funk erfassen“** sagt ehrlich, dass die Führungsstelle für den Empfänger einträgt. Der Empfänger selbst sieht an seinem Gerät „Quittieren“.
- **Rückwege gleich machen.** Quittung und Abnahme bekommen einen zweiten Eintrag „zurückgenommen“ wie beim Befehl (Server nötig). Bis dahin bleiben die heutigen Rückfragen.

**Auftrag erteilen** öffnet in der rechten Spalte, die Liste bleibt stehen:

```
 Neuer Auftrag                                   Entwurf, nur auf diesem Gerät
 An      Abschnitt Süd  ×   Logistiktrupp  ×   + weitere
 Was     Zweite UHS in der Turnhalle Ost einrichten
 Bis     [ 15 min ] [ 30 min ] [ 1 h ] [ Uhrzeit ] [ ohne ]        [ dringend ] [ sofort ]
 Mehr    + Mittel  + Ziel  + Weg  + Zeit  + Lage  + Absicht  + Verbindung  + Sicherheit
 ──
 So steht es im Tagebuch: „Auftrag an Abschnitt Süd und Logistiktrupp: Zweite UHS …, bis 2245.“
 Abschnitt Süd: am Gerät, zuletzt verbunden 2211. Logistiktrupp hat kein Gerät: über Funk durchgeben.
 [[ An 2 Empfänger erteilen ]]   [ Erteilen und nächster ]   [ Verwerfen ]
```

Ob ein Gerät den Auftrag wirklich zeigt, verspricht der Bogen nicht: Er nennt den letzten Zugriff (`letzter_zugriff_at`, `crates/lifeline-fachmodule/src/geraet/repo.rs:73`), erst die Quittung ist der Beleg. War das Gerät länger als 5 min weg, steht dort „über Funk nachfassen“. Jedes „+“ öffnet genau ein Feld. Die Reihenfolge ist die der FwDV 100. „Werte behalten“ geht in „Erteilen und nächster“ auf: Empfänger und Frist bleiben stehen und sind sichtbar. Strg+Eingabe erteilt; die Eingabetaste allein bricht im Feld „Was“ nur um. Richtung extern, eigene Bezeichnung der Stelle und „Erteilt am“ stehen unter „Mehr“.

**Handy und Handschuh:** eine Kopfzeile mit „Offen 5“, Suche und Filter als Zeichen mit Wort im Vorlesetext. Die Liste beginnt bei höchstens 160 px. Der Auftrag öffnet als eigene Seite mit der hellen Taste am unteren Rand; ebenso das Erteilen, dort steht der Tagebuchsatz direkt über der Taste.

**Haupttaste:** ohne gewählten Auftrag „Auftrag erteilen“, mit gewähltem dessen nächster Schritt, beim Erteilen „An … erteilen“.

**Direkt bearbeitet:** Frist, Dringlichkeit und Text am Wort, aber nur solange der Server das Berichtigen zulässt (offen, keine Quittung). Danach steht dort „Schon quittiert: neuen Auftrag erteilen oder aufheben“.

**Zustände.** *Leer:* „Noch kein Auftrag. Der erste steht hier, sobald er erteilt ist.“ *Lädt:* Zeilen in Umrissen. *Netz weg:* lesbar mit Stand; Erteilen, Quittung und Vollzug gesperrt mit Grund, weil eine nachgereichte Quittung nach einer Aufhebung ankommen könnte (so begründet in `geraet/GeraetAuftraegePage.tsx`); Ausweg „Als Tagebucheintrag vormerken“. *Kein Recht:* lesen ohne Tasten, ganz gesperrt mit Satz und Ansprechstelle. *Viele:* „Überfällig“ und „Wartet auf Quittung“ immer offen, „In Arbeit“ ab 20 seitenweise; Abgeschlossen lädt wie heute ältere nach und nennt „n von m“. *Gleichzeitig geändert:* „S3 hat 2210 die Frist geändert“ am Feld, mit beiden Werten.

**Zeitlinie:** links Erteiltes und Vollzogenes, rechts Fristen. Der gewählte Auftrag hebt seine Marken hervor.

**Entfällt oder zieht um.** Die Reiter Einzelaufträge und Einsatzbefehle werden eine Liste mit Filter „Art“. Die Sicht „Verlauf“ wird die Spur in jeder Zeile, auch bei Abgeschlossenen und dort ohne die 12-Stunden-Grenze. Der Dialog wird die rechte Spalte, am Handy eine Seite; aus Tagebuch, Meldung, Chat und Suche öffnet derselbe Bogen vorbelegt. Richtung, Empfänger und „nur überfällig“ stehen unter „Filter“, gewählt sichtbar und gezählt; alte Adressen bleiben gültig. Die Etiketten „Normal“ und „Offen“ entfallen, nur dringend und sofort stehen da. Aus dem ⋮ wird „Mehr“ mit Berichtigen, Aufheben und Erinnerung. Empfängerstände, Helfer-Apps, Zustellung, Herkunft, Zielkarte und Druck bleiben in der Akte im vollen Umfang.

---

## 3. Einsatzbefehl

**Seitenform:** Dokument. Eine Adresse je Befehl (`/auftraege/befehle/…`), geöffnet aus der gemeinsamen Liste.

**Aufgabe:** eine schriftliche Anordnung schreiben, freigeben und sehen, wer sie hat. S3 und Einsatzleitung, wenige Male je Einsatz, oft unter Zeitdruck kurz vor der Lagebesprechung.

**Was heute bricht** (Vollseite eines freigegebenen Befehls: `fuekw/077`; Entwurf und Freigabe nur aus dem Code)
- Vier gleich starke Tasten (Fortschreiben, Senden, Zum ETB-Eintrag, Drucken), keine führt. Wer den Befehl hat, steht auf der Seite nicht (`fuekw/077`).
- Zwei Orte für denselben Befehl: Volltext im Detail der Liste und „Vollansicht“ als Seite (`auftraege/BefehlDetail.tsx`, `pages/BefehlDetailPage.tsx`).
- Vor dem ersten Wort steht ein Dialog für Schema und Titel (`auftraege/BefehlListe.tsx`).
- Schreiben und Lesen sind verschiedene Flächen.

**Neuer Entwurf, Rechner**

```
 ‹ Aufträge     Einsatzbefehl Nr. 3, Entwurf          gesichert 2158        [ Drucken ] [ Mehr ]
 ───────────────┬──────────────────────────────────────────────────┬────────────────────────────────
 Lage           │ 1 Lage                                           │ Empfänger (5)     + hinzufügen
 Auftrag        │   Der Pegel steigt bis etwa 0010 weiter …        │ Abschnitt Nord
 Durchführung ● │                                                  │ Abschnitt Süd
 Versorgung     │ 2 Auftrag                                        │ UHS Turnhalle
 Führung        │   …                                              │ THW               kein Gerät
                │ 3 Durchführung                                   │ Leitstelle        per Mail
 2 Teile leer   │   |                                              │
                │   [ Aus der Lage einfügen ]                      │ Anlagen (1)       + Bild
                │                                                  │ Fassungen: noch keine
 ───────────────┴──────────────────────────────────────────────────┴────────────────────────────────
                          [ Vorschau wie gedruckt ]      [[ An 5 Empfänger freigeben ]]
```

- Der Text ist zugleich Lese- und Schreibfläche. Ein Absatz wird zum Feld, wenn man hineintippt.
- „Neuer Befehl“ fragt nur nach dem Schema, als drei Flächen mit einem Satz dazu (LAD, LADEF, SCHNEE). Der Titel wird im Dokument geschrieben. Das alte Schema „Einzelauftrag“ bleibt nur im Bestand lesbar.
- Freigeben zeigt in der rechten Spalte, was geschieht: „Geht an 5 Empfänger, steht dann im Tagebuch und lässt sich nur durch eine neue Fassung ändern. 2 Teile sind leer.“ Danach die zweite Taste „Freigeben“.
- Freigegeben ist das Blatt nicht mehr beschreibbar, der Knopf heißt „Neue Fassung schreiben“ (heute „Fortschreiben“). Rechts stehen Quittungen mit Uhrzeit und Rückweg, Versand nach außen und die Fassungen. Quittiert wird nur an der geltenden Fassung.

**Handy:** Gliederung als Auswahl oben, je Teil eine Seite, Empfänger und Anlagen hinter „Empfänger 5“. Lesen und Quittieren sind der Regelfall, Schreiben geht, ist aber nicht die Stärke.

**Haupttaste:** Entwurf „An n Empfänger freigeben“, freigegeben „Neue Fassung schreiben“, für Empfangende „Quittieren“.

**Direkt bearbeitet:** Titel, Text, Empfänger, Anlagen, Zeitstand im Entwurf.

**Zustände.** *Leer:* Schema mit leeren Teilen. *Netz weg:* Lesen mit Stand; der Entwurf bleibt auf dem Gerät und heißt dann „nur auf diesem Gerät“. Heute sichert er beim Server (`entwurf/useEntwurfVerlustschutz.ts`), eine Kopie auf dem Gerät käme neu hinzu. *Gleichzeitig:* „S3 schreibt gerade an Teil 3.“ *Kein Recht:* lesen ohne Schreibmarken. Der Verlustschutz beim Verlassen und das Sichern alle 30 s bleiben.

**Zeitlinie:** Freigaben, Quittungen und der Zeitstand des Befehls. **Entfällt:** Detail in der Liste mit Volltext (dort nur noch Stand und Quittungen), Taste „Entwurf speichern“ (ersetzt durch „gesichert 2158“; Strg+S bleibt), Dialog für den Titel. Senden, Drucken und PDF, Sprung ins Tagebuch bleiben unter „Mehr“ oder rechts.

---

## 4. Termine (heute Erinnerungen)

**Seitenform:** Plan. Die ausgeklappte Zeitlinie: Ein Druck auf das Wort „kommt“ in der Zeitlinie führt hierher.

**Aufgabe:** „Was kommt in den nächsten Stunden, und was darf ich nicht vergessen?“ Führungsassistenz laufend, Einsatzleitung vor Entscheidungen, jede Stelle für ihre eigenen Wecker.

**Was heute bricht**
- Von sechs offenen Erinnerungen kommen fünf automatisch aus der Ablösung, dieselbe Rettungsstaffel steht als „in 30 min“ und als „fällig“ da (`fuekw/050`).
- Jede Karte ist rund 115 px hoch und trägt eine eigene blaue Taste: fünf Haupttasten im Bild. „automatisch“ ist gelb, obwohl nichts zu beachten ist.
- Das Modul steht unter Kommunikation (`einsatz/modulRegistry.ts:576`), Termine und Fristen stehen aber zusätzlich im Überblick, in der Lagebesprechung, in den Aufträgen und der Ablösung.

**Neuer Entwurf, Rechner**

```
 Termine      [Offen 6 | Erledigt 4]    Filter: alles, was kommt          [[ Erinnerung anlegen ]]
 ─────────────────────────────────────────────────────────────────────────────────────────────────
 Fällig
  2205 ▲  Rückmeldung aller Abschnitte einholen      für S2, alle 30 min   [ Erledigt ] [ Erübrigt ]
 jetzt 2212 ─────────────────────────────────────────────────────────────────────────────────────
  2219    Lagebesprechung                                                             [ Öffnen ]
  2230    Rettungsstaffel ablösen, keine Ablösung geplant                    [ Ablösung planen ]
  2245    Frist: Zweite UHS einrichten               Abschnitt Süd                    [ Öffnen ]
 Heute Nacht
  0010    Pegel erreicht etwa den Höchststand                                       Vorhersage
```

- Eine Zeile je Sache. Vorwarnung, Fälligkeit und Planungshinweis einer Ablösung sind eine Zeile mit einer Taste. „Automatisch“ steht nur noch im Detail.
- Erinnerungen lassen sich hier abschließen, alles andere öffnet seine Sache. So bleibt jede Frist an einer Stelle gepflegt.
- **Anlegen in einer Zeile:** „2230 Rückmeldung Nord einholen, alle 30 min, für S2“. Das Feld zeigt, was es verstanden hat, und lässt jeden Teil antippen. Verstanden wird nur Eindeutiges, sonst bleibt der Teil leer. Titel und Zeit sind Pflicht, Beschreibung, Abstand und Empfänger freiwillig (`erinnerung/ErinnerungFormular.tsx`). Dasselbe geht in der Schreibzeile mit der Art „Erinnern“, an jeder Meldung und jedem Auftrag und mit Strg+Umschalt+E.
- „Erledigt“ und „Erübrigt“ bleiben zwei Dinge. Beide gelten sofort, mit „Zurücknehmen“ an der Zeile.
- Eine fällige Erinnerung bleibt gelb, nie rot (Regel aus `erinnerung/erinnerungZustand.ts`).

**Handy und Handschuh:** dieselbe Liste, Zeit links, ein Tipp klappt die Tasten auf. „Erinnerung anlegen“ liegt unten. Statt 2,5 Karten sind rund sieben Zeilen zu sehen (gerechnet mit 72 px je Zeile, nicht am Bild geprüft).

**Haupttaste:** „Erinnerung anlegen“. **Direkt bearbeitet:** Zeit, Empfänger und Text einer eigenen Erinnerung am Wort (Server nötig: Heute gibt es nur Anlegen, Erledigen, Erübrigen und Wiederöffnen, `src/app.rs:942-962`). Bis dahin: „Erübrigt“ und neu anlegen.

**Zustände.** *Leer:* „Es steht nichts an.“ *Netz weg:* lesbar mit Stand; Erledigt und Erübrigt werden wie heute mit der Uhrzeit des Tippens vorgemerkt (ADR-0166); Neues anlegen ist gesperrt mit Grund, denn Vormerken gibt es dafür nicht (`offline/schreiben.ts`). *Kein Recht:* Ist nur „Erinnerungen“ gesperrt, bleiben die übrigen Termine, mit dem Satz „Erinnerungen sind für dich nicht freigegeben“. *Viele:* nach heute, Nacht, morgen gegliedert.

**Zeitlinie:** Die Seite ist ihre große Fassung; die Zeitlinie unten zeigt dann den Ausschnitt, der gerade im Bild ist.

**Entfällt oder zieht um:** das Modul unter Kommunikation (neu unter Führung, Adresse `/erinnerungen` leitet um, Recht bleibt eigenständig); die Gruppen fällig, heute, später (ersetzt durch die Zeit selbst); das Formular, das in der Seite offen steht. Erledigte bleiben unter „Erledigt“. Die nächsten Erinnerungen in der Glocke bleiben. Der Bezug auf Meldung, Auftrag, Eintrag oder Ablösung bleibt als Sprung.

---

## 5. Lagebesprechung

**Seitenform:** Dokument in drei Schritten: vorbereiten, halten, abschließen.

**Aufgabe:** Der Stab bringt sich auf einen Stand und fasst einen Entschluss. Führungsassistenz bereitet vor, Einsatzleitung führt, alle schauen auf den großen Schirm.

**Was heute bricht**
- Die Haupttaste ist 16 Minuten vor der Besprechung schon „Lagebesprechung abschließen“ (`fuekw/023`).
- „Abgeschlossen 0“ ist so groß wie der Termin und sagt niemandem etwas.
- Elf Zeilen Zahlen, aber keine Antwort auf „was ist neu seit der letzten Besprechung“ und nichts, was man dort anfassen kann.
- Der Entschluss wird erst danach in einen Dialog getippt; Aufträge daraus muss man von Hand neu schreiben (`lagebesprechung/LagebesprechungModal.tsx`).

**Neuer Entwurf, Rechner (halten)**

```
 Lagebesprechung Nr. 4      1 Vorbereiten   2 Halten   3 Abschließen        [ Großbild ] [ Mehr ]
 Beginn 2219, läuft seit 6 min
 ───────────────────────────────────────────────┬─────────────────────────────────────────────────
 Neu seit Nr. 3 (2040)                          │ Entschluss
   ▲ UHS Turnhalle jetzt kritisch         2138  │   Zweite UHS in der Turnhalle Ost.
   ▲ Zwei Einheiten ausgefallen           2131  │     Auftrag an Abschnitt Süd, bis 2245  ✓
     Evakuierung Deichstraße beendet      2122  │   Rettungsstaffel wird 2300 abgelöst.
     14 weitere Einträge ›                      │     [ Als Auftrag erteilen ]
                                                │   |
 Zu besprechen                                  │
   ○ Keine Ablösung für Rettungsstaffel         │ Nächste Besprechung
   ● Zweite UHS                                 │   [ +30 min ] [ +1 h ] [ +2 h ] [ Zeit ] [ keine ]
   + Punkt                                      │
 Lage in Zahlen                                 │ [[ Nr. 4 abschließen, Entschluss ins Tagebuch ]]
   Kräfte 1/4/14//19   Betroffene 12   …        │
```

- **Vorbereiten:** Links steht, was sich seit der letzten Besprechung geändert hat, darunter offene Punkte als Tagesordnung, vorgeschlagen aus dem Überblick. Jeder Punkt führt zu seiner Sache. Zum Schluss „Lage in Zahlen“ mit den elf heutigen Zeilen, Quelle beim Antippen; unbekannt bleibt „—“ mit Grund.
- **Neu seit Nr. 3** geht ohne neuen Speicher: Alles mit Zeitstempel nach der letzten Besprechung. Alte Zahlen daneben („Betroffene 9, jetzt 12“) brauchen einen festgehaltenen Stand beim Abschluss (Server nötig; heute wird bewusst nichts eingefroren, `lagebesprechung/AGENTS.md`).
- **Halten:** Der Entschluss wird mitgeschrieben. Jede Zeile kann ein Auftrag werden, mit demselben Bogen wie in Abschnitt 2. Er bleibt als Entwurf auf dem Gerät.
- **Abschließen:** Zweite Handlung zeigt den Eintrag, der entsteht, den nächsten Termin und die Aufträge daraus. Ein in der Zwischenzeit von anderen geänderter Termin wird nie still überschrieben (heutige Regel, `lagebesprechung/lagebesprechungAbschluss.ts`). Der Zeitpunkt der Besprechung lässt sich ändern.
- „Halten“ ist ein Zustand der Seite, kein amtlicher. Ob andere Geräte „läuft“ sehen, braucht den Server.

**Haupttaste nach Schritt:** Vorbereiten „Besprechung beginnen“, Halten und Abschließen „Nr. 4 abschließen, Entschluss ins Tagebuch“. Ohne Termin „Termin setzen“.

**Handy:** drei Schritte nacheinander, die helle Taste unten. Großbild gibt es dort nicht, wie heute.

**Direkt bearbeitet:** Termin am Wort oben (alle vier Schnellwahlen), Tagesordnung, Entschluss.

**Zustände.** *Noch keine:* „Erste Besprechung. Setzt einen Termin, dann seht ihr hier, was offen ist.“ *Termin vorbei:* gelb „seit 5 min überfällig“, nie rot. *Netz weg:* Vorbereitung mit Stand, Entschluss bleibt als Entwurf, Abschließen gesperrt mit Grund. *Kein Recht:* je Zeile „nicht freigegeben“. *Viele:* Änderungen auf Wichtiges gekürzt, Rest gezählt.

**Zeitlinie:** Strecke von der letzten bis zur nächsten Besprechung, dazwischen alles Neue.

**Entfällt oder zieht um:** Kennzahl „Abgeschlossen“ (die Nummer steht im Titel); das Paneel „Termin“ (Zeile oben); der Abschlussdialog (Spalte rechts). In „Mehr“: „Lagevortrag anlegen“, „In Kalender übernehmen“, „Frühere Besprechungen“ mit Entschluss, damaligem Termin und Tagebucheintrag. Die Ankündigung an Einsatzleitung und S1 bis S7 bleibt.

---

## 6. Kleine Schritte und Ableger

Eine Form: Der Schritt öffnet dort, wo die Taste war, nennt die Folge in einem Satz und hat eine benannte Taste. Kein Fenster über der Seite.

| Schritt | Ort neu | Abweichung |
| --- | --- | --- |
| Vollzug melden | in der Akte unter der Taste | Text ist Pflicht, wie heute (`auftraege/VollzugMeldenModal.tsx`); geht ins Tagebuch, nicht rücknehmbar (`auftraege/AuftraegeListe.tsx:400`) |
| Auftrag aufheben | in der Akte, zweite Handlung rot | Grund Pflicht, unumkehrbar, bis zur Abnahme |
| Auftrag berichtigen | am Wort | nur vor der ersten Quittung |
| Abnehmen | in der Akte | bis zum Server-Rückweg mit Rückfrage |
| Auftragsblatt drucken | eigene Druckansicht | bleibt: hell, Schnappschuss mit Stand, „Neu laden“ |
| Befehl drucken | Vorschau im Dokument | je Bild ein Blatt, wie heute |
| Großbild Lagebesprechung | Seitenform Anzeige | drei Spalten; oben „Neu seit Nr. 3“, dann Tagesordnung, dann Zahlen; „Abgeschlossen“ entfällt |
| Aufträge am gekoppelten Gerät | Seitenform Handlung | nur der eigene Bereich, eine Taste je Auftrag, Befehle darunter; genauer im Paket Geräte |
| Glocke im Kopf | bleibt | „Alle gelesen“ nimmt Alarme schon heute aus (`alarm/useBenachrichtigungVerlauf.ts:35`); das soll dort dabeistehen: „Alarme bleiben“ |

## 7. Wo Richtung und Seitenformen nicht reichen

1. **„Genau eine Haupttaste“ und eine Liste aus Handlungen** widersprechen sich. Lösung hier: Nur die gewählte Zeile hat die helle Taste. Die Regel sollte „eine helle Taste je Ansicht, sie folgt der Auswahl“ heißen.
2. **Rot für „handeln“ ist zu weit.** Auf dieser Seite wartet alles auf Handlung. Rot braucht „und niemand kümmert sich, und Warten schadet“.
3. **Die Form Bestand kennt keinen Ablauf.** Aufträge brauchen Gruppen nach Schritt und eine Zeitspur in der Zeile. Das sollte eine benannte Spielart werden; Nachforderungen und Transporte haben vermutlich dieselbe.
4. **Die Lagebesprechung ist mehr Ablauf als Dokument.** Sie teilt mit Übergabe und Abschluss des Einsatzes die Form „Schritte“. Diese Seitenform fehlt.
5. **Rücknahme durch einen zweiten Eintrag** gibt es für Quittung, Vollzug und Abnahme eines Auftrags heute nicht. Ohne Server-Änderung bleibt es dort bei der Rückfrage.

## 8. Nicht geprüft

- Keine Bilder von: Befehl im Entwurf, Reiter Einsatzbefehle, Abgeschlossen und Verlauf der Aufträge, Dialoge für Vollzug, Aufheben, Freigabe und Abschluss, Großbild, Startliste, Auftragsblatt, Aufträge am Gerät; mit Handschuh auch Überblick, Erinnerungen und Lagebesprechung.
- Alle neuen Maße sind gerechnet oder geschätzt, nicht am gebauten Schirm gemessen. Kontraste nicht gemessen.
- Ob 15 und 5 Minuten bis zur gelben Quittung fachlich passen.
- Ob der Bogen „Auftrag erteilen“ und der Entschluss heute eine Eingabe über Neuladen hinweg halten; der Entwurf verlangt es.

## Gegenprüfung

Geprüft an `fuekw/018, 022, 023, 050, 051, 077`, `handy/018, 022`, `shots/handy-handschuh/06`, `shots/handy-nacht/31` und 14 Codebelegen.
- Falsch war der Leitfall: Die Sofortmeldung 2007 ist seit 2007 bestätigt. Skizze und Mängelliste sind auf den echten Stand gebracht; offen ist, dass niemand sie bearbeitet.
- Ein Bild der Befehlsseite gibt es doch (`fuekw/077`); es zeigt zwei Mängel mehr.
- Ergänzt: gleichzeitiges Übernehmen, Schutz vor doppeltem Tipp, Ziel der Taste am Handy, zweite Handlung beim Bestätigen.
- „Sieht ihn sofort am Gerät“ war ein Versprechen ohne Beleg und nennt jetzt den letzten Zugriff.
- Modern ja: Die Liste ist neu gedacht. Am wenigsten neu ist Abschnitt 2, dort trägt vor allem die Spur in der Zeile.
- Offen: Ohne Server bleibt „Ich übernehme das“ auf Meldungen beschränkt, der Überblick hätte dann zwei Klassen von Zeilen.
