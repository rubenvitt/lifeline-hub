# Meldungen, Lagemeldungen, Chat, Informationstelefon, Fernmeldewesen

## Kern

- Meldungen sind ein Posteingang: links kurze Zeilen, rechts die gewählte Meldung mit dem nächsten Schritt. Eine Sofortmeldung steht oben, bis sie erledigt ist.
- „Lagemeldungen“ ist eine Sicht der Meldungen, keine zweite Liste mit eigenem „Neu“ mehr.
- „Sichten“ heißt „Gelesen“. Sichtung gibt es nur noch bei Patienten.
- Das Informationstelefon zeigt zuerst, wen jemand zurückrufen muss. Aus einem Anruf wird mit einer Taste eine Meldung oder eine Vermisstenanzeige.
- Das Fernmeldewesen beantwortet zuerst „Wen erreiche ich wie?“. Fehlende Angaben trägt man in einem Zug ein, nicht über 39 gelbe Tasten.
- Keine dieser Aufgaben braucht noch ein Fenster über der Seite.

Belege „fuekw/…“ und „handy/…“ sind Rundgangsbilder, „Handbuch …“ Bilder unter `docs/anwender/bilder/`, Codepfade ohne Präfix liegen unter `frontend/src/`. In den Skizzen steht `[[ … ]]` für die eine helle Haupttaste, `[ … ]` für eine normale Taste.

| Heute | Form | Neu |
| --- | --- | --- |
| Meldungen | Handlung mit Akte | „Meldungen“, Abschnitt 1 |
| Meldungskarte, Menü ⋮, vier Dialoge | Akte | rechte Spalte, Abschnitt 2 |
| Meldung erfassen, Vorschläge aus Anbindungen | Erfassung, Handlung | Schreibzeile, Gruppe „Nicht geprüft“, Abschnitt 3 |
| Lagemeldungen (unter „Lage“) | Handlung mit Akte | Sicht „In der Lage“, Abschnitt 4 |
| Nachrichtenvordruck | Dokument | neu als Druck, Abschnitt 2 |
| Chat | Strom | Abschnitt 5 |
| Informationstelefon | Strom | Abschnitt 6 |
| Kommunikationsplan, Funkplan, Fernmeldeskizze | Tafel, Bestand, Zeichenfläche | eine Seite, drei Ordnungen, Abschnitt 7 |
| Erinnerungen (heute hier im Menü) | | „Termine“ unter Führung, Paket 01 |

Im Kopf unter „Kommunikation“: Meldungen, Chat, Informationstelefon, Fernmeldewesen. „In der Lage“ bleibt zusätzlich unter „Lage“ erreichbar. Alle Adressen und Parameter von heute landen am Ziel.

---

## 1. Meldungen

**Form:** Handlung, daneben die Akte der gewählten Meldung. **Aufgabe:** Jede eingegangene Meldung lesen, entscheiden, weitergeben. Wer am Funk sitzt oder die Lage führt, hundertfach je Einsatz.

**Was heute bricht**
- Die einzige Sofortmeldung, eine schwer verletzte Person, steht als letzte von 13 am Seitenende. „Neu“ steht als Gruppe vor „In Arbeit“, und sie ist schon gesichtet (fuekw/051).
- Je Meldung rund 165 px Höhe; bei 1440 × 900 sind 3,5 von 13 zu sehen, am Handy zwei (fuekw/051, handy/051).
- Jede Karte sagt „Normal“ und „Neu“, nennt die Zeit zweimal und trägt ein leeres Feld „Bearbeiter zuweisen“ (fuekw/051). Das Übliche steht so laut da wie das Besondere.
- Vier Kennzahlenkästen vor der ersten Meldung, zwei davon null.
- Auftrag, Lage, Patient und Erinnerung liegen im Menü ⋮ (`meldungen/MeldungKarte.tsx:242-404`), obwohl eine Meldung genau dafür da ist.
- Es gibt keine Suche auf der Seite (kein Suchfeld in `pages/MeldungenPage.tsx`).

**Neuer Entwurf, Rechner**
```
 Meldungen   [Offen 13]  Neu 12  Gelesen 1  In Arbeit 0  Erledigt 0  In der Lage 3   Von außen  [Suchen / ]   [Meldung eintragen]
 ─────────────────────────────────────────────────────────────┬──────────────────────────────────────────────────
 Zuerst                                                       │ Sofortmeldung 3                       2007
 ▲ 2007   3  Rettungsstaffel   Kellerabgang Mühlbachweg 34:   │ von Rettungsstaffel, an Einsatzleitung, Funk
             Sofort             eine schwer verletzte Person  │
             Empfang 2007       geborgen, Transport in die …  │ Kellerabgang Mühlbachweg 34: eine schwer
 Neu, älteste zuerst                                          │ verletzte Person geborgen, Transport in die
 ▌1741   1  Leitstelle         Mehrere Notrufe aus der …  Lage│ UHS Turnhalle.
 ▌1941   2  Leitstelle         Angehörige melden einen …  Lage│
 ▌2019   4  Logistiktrupp      Beleuchtungssatz an der …      │ Niemand bearbeitet diese Meldung.
 ▌2054   5  Leitstelle         Wetterdienst: Unwetterwa…  Lage│ [[ Ich übernehme das ]]   [ Erledigt ]
 ▌2109   6  RH-Trupp Fläche 2  Westufer bis zum Wehr abg…     │ [ Auftrag geben ] [ In die Lage ] [ Patient anlegen ]
 ▌2114   7  Erkundungstrupp    Logistik EA 3 übernommen, …    │ [ Erinnerung ] [ Weitergeben an … ]     [ Mehr ]
 ▌2114   8  Sanitätszug        Einsatzleitwagen am Markt…     │
 ▌2121   9  RH-Trupp Mantrail. Spur vom Wohnhaus bis zum …    │ Meldeweg
 ▌2124  10  Rettungsstaffel    RTW Musterstadt 83-2 mit …     │ 2007  eingegangen über Funk
 …                                                            │ 2007  Empfang bestätigt, Administrator
                                                              │  –    noch nicht übernommen
 ═══ Zeitlinie ═══ Schreibzeile (Paket 02) ═════════════════╧══════════════════════════════════════════════════
```

- **Reihenfolge:** „Zuerst“ trägt Sofortmeldungen und überfällige Bestätigungen, unabhängig vom Schritt, bis sie erledigt sind. Dann „Nicht geprüft“ (Abschnitt 3), „Neu“, „Gelesen, niemand dran“, „In Arbeit“ mit der Stelle, die dran ist. Heute steht Gelesenes unter „In Arbeit“ („gesichtet oder in Bearbeitung“, fuekw/051), obwohl niemand arbeitet; so bliebe Liegengebliebenes unsichtbar. Innerhalb der Gruppe kommen dringende zuerst, sonst die älteste. Heute gilt die neueste zuerst (`pages/MeldungenPage.tsx:125-136`); so bleibt aber Altes liegen, und Neues schiebt alles nach unten. Neues kommt jetzt unten an, nur „Zuerst“ wächst nach oben.
- **Die Zeile sagt nur Abweichungen:** Sofort, dringend, von außen, Lage, berichtigt, Auftrag 7. „Normal“, „Neu“ und „→ Einsatzleitung“ fallen weg; ein anderer Empfänger steht da („an S4“). Ungelesen heißt: fetter Absender und Balken am Rand, dazu die Gruppe. Kein Farbfeld.
- **Rot gefüllt** ist nur eine Sofortmeldung ohne bestätigten Empfang oder mit abgelaufener Frist. Bestätigt wird sie umrandet und behält das Zeichen, das Wort und den Platz oben. Dringend ist gelb.
- **Haupttaste ist der nächste Schritt der gewählten Meldung:**

| Stand | Haupttaste | Wirkung |
| --- | --- | --- |
| Bestätigung verlangt, offen | Empfang bestätigen | hält Person und Zeit fest, gilt als gelesen (`crates/lifeline-fachmodule/src/meldung/repo.rs:938`) |
| neu | Gelesen, nächste | setzt „gelesen“ und zeigt die nächste neue |
| gelesen | Ich übernehme das | „in Arbeit“ und Bearbeiter in einem Griff; wer zuerst drückt, hat sie, der Zweite liest „S2 hat 2204 übernommen“ (heute gewinnt der Letzte, `crates/lifeline-fachmodule/src/meldung/repo.rs:920-926`) |
| in Arbeit, bei mir | Erledigt | Zeile wandert nach „Erledigt“ |
| in Arbeit, bei anderen | keine helle Taste | „S2 bearbeitet das seit 2151“, [Von S2 übernehmen] |

- „Gelesen, nächste“ geht zwölf Meldungen in zwölf Griffen durch. Braucht eine nichts mehr, steht daneben „Erledigt“, das ebenso weiterführt; sonst bliebe Routine ewig offen. Nach jedem Druck zeigt der Platz der Taste kurz nur die Quittung (Regel aus Paket 13), damit ein doppelter Tipp mit Handschuh keine Meldung ungelesen abhakt. Eine Taste „Alle gelesen“ gibt es nicht. Öffnen allein ändert nichts.
- Jeder Schritt gilt sofort. „Rückgängig“ steht 6 Sekunden lang an der Zeile, danach im Meldeweg als „Zurück auf Neu“. Empfang bestätigen ist wie heute endgültig; die Taste sagt darunter „mit deinem Namen und Uhrzeit, nicht rücknehmbar“ und verlangt eine zweite Handlung an derselben Stelle.
- Bei einer Zeilenhöhe von 36 px stehen etwa 16 Meldungen im Bild (gerechnet, nicht gebaut).

**Handy und Handschuh**
```
 Meldungen  13 offen     [Suchen]      Tippen öffnet die Meldung als eigene Fläche.
 [Offen]  Neu 12  Mehr                 Dort stehen unten fest, nebeneinander:
 ▲ Sofort  2007            Nr. 3        [ Weiter mit … ]   [[ Gelesen, nächste ]]
 Rettungsstaffel, Empfang bestätigt    „Weiter mit“ zeigt Auftrag, Lage, Patient,
 Kellerabgang Mühlbachweg 34: eine      Erinnerung, Weitergeben als große Zeilen.
 schwer verletzte Person geborgen …     Wischen gibt es nicht als einzigen Weg.
 ▌1741  Leitstelle          Lage        Mit Handschuh 72 px je Taste, 16 px Abstand;
 Mehrere Notrufe aus der Unterstadt:    am Tablet bleibt die Liste 420 px breit neben
 Keller vollgelaufen, Anwohner …        der Akte stehen, darunter eine Spalte.
```
Heute endet am Handy jede Karte mit einer eigenen Tastenreihe. Künftig trägt nur die geöffnete Meldung Tasten.

**Tastatur:** Pfeile wandern und zeigen rechts mit. Eingabetaste springt in die Akte. `/` sucht. Die Buchstaben an den Tasten sind dieselben wie im Tagebuch: A Auftrag, E Erinnerung; neu L Lage, G Gelesen. Sie gelten nur mit Fokus auf einer Meldung.

**Filter und Suche:** Die Wörter oben tragen die Zahlen der heutigen Kennzahlen, eine Null steht leise. „Bestätigung überfällig 2“ erscheint nur, wenn es welche gibt. „Von außen“ ersetzt den Richtungsfilter (zweites Tippen: nur intern). Die Suche trifft Text, Absender, Nummer, dazu Art und Stelle, etwa „an S4“. Ein gesetzter Filter steht als Satz da: „3 von 13, aufheben“; das gilt auch für den Einstieg aus einem Alarm (`?nur=`).

**Zustände**
- *Leer:* „Noch keine Meldung. Was über Funk oder Telefon kommt, trägst du unten ein.“ Der Cursor steht in der Schreibzeile. Alles erledigt: „Nichts offen, zuletzt erledigt 2151“ mit Weg zu „Erledigt“.
- *Lädt:* Filterwörter und Schreibzeile stehen sofort. *Fehler:* Grund und „Erneut laden“, Geladenes bleibt.
- *Netz weg:* „Stand 2149, ohne Netz“. Neue Meldungen lassen sich eintragen und stehen unten als „vorgemerkt“. Schritte an bestehenden Meldungen sind gesperrt, der Grund steht statt der Taste da. Wer Empfang bestätigen will, liest: „Ohne Netz nicht möglich, bitte über Funk quittieren.“
- *Kein Recht:* Akte lesbar, statt der Tasten ein Satz. Mitarbeit darf erfassen und Eigenes berichtigen; genau das steht dort. An fremden Meldungen fehlt nichts stumm.
- *Beantragt an einer Stelle ohne Führung:* eigene Zeilen „beantragt, wartet auf ELW 1“ oben in „Neu“, wie heute über der Liste.
- *Viele:* „Erledigt“ lädt beim Rollen nach, „Ältere laden“ bleibt als Taste. Neues schiebt nichts weg; außerhalb des Bilds steht „3 neue Meldungen“ am unteren Rand und führt hin. Wird die gewählte Meldung anderswo erledigt, bleibt sie offen mit „Erledigt von S2, 2204“.

**Zeitlinie:** jede Meldung als Strich zur Zeit des Ereignisses, Sofortmeldungen hoch und mit Zeichen. Rechts vom Jetzt die Fristen offener Bestätigungen. Auswahl in Liste und Linie sind eins.

**Entfällt oder zieht um:** Kennzahlen (Filterwörter), Reiter Offen/Abgeschlossen (Filterwörter), Etiketten „Normal“ und „Neu“, Feld „Bearbeiter zuweisen“ je Karte und Menü ⋮ (Akte), Seitentaste „Meldung erfassen“ (führt in die Schreibzeile). Eingangston und Alarmzeile bleiben und gehören dem Rahmen.

## 2. Meldung geöffnet, Meldeweg und Vordruck

**Form:** Akte; der Ausdruck ist Dokument. **Aufgabe:** Eine Meldung ganz verstehen, die Folge auslösen und später belegen, wer sie wann hatte.

**Was heute bricht:** Wer eine Meldung hatte, ist über Karte, Quittungstext und Tagebuch verteilt. Einen Vierfach-Vordruck kennt die Anwendung nicht: „Nachrichtenvordruck“ steht nur in Kommentaren (`crates/lifeline-fachmodule/src/meldung/mod.rs:2,34`), einen Druck je Meldung gibt es nicht. Eine Meldung hat genau einen Empfänger. Die Rolle „Sichter“ im Stab wurde bewusst nicht nachgebaut (`docs/superpowers/specs/2026-09-12-lfh-46-stab-s1-s6-design.md:132,163,202`); das bleibt so.

**Neuer Entwurf:** Die Akte liest sich wie der Vordruck, von oben nach unten.
```
 Lagemeldung 2, von außen                     Tagebuch Nr. 142
 Ereignis 1941     Eingang 1943     über Telefon
 von  Leitstelle Musterstadt        an  Einsatzleitung
 ───────────────────────────────────────────────
 Angehörige melden einen älteren Anwohner aus dem Mühlbachweg als vermisst,
 zuletzt vor zwei Stunden am Ufer des Mühlbachs gesehen.
 Wortlaut wie eingegangen. [Berichtigen]
 ───────────────────────────────────────────────
 [[ Gelesen, nächste ]]
 [ Auftrag geben ] [ Lage bearbeiten ] [ Vermisst melden ] [ Erinnerung ] [ Weitergeben an … ]

 Meldeweg
 1943  eingegangen, erfasst von Fernmelder
 1943  in die Lage übernommen
  –    noch nicht gelesen
 Folgen    Auftrag 4, Personensuche   läuft        R-004   vermisst
```
(Zeit des Eingangs, Tagebuchnummer und Folgen sind Beispielwerte.)

- **Direkt bearbeitet:** Art, Dringlichkeit, innen/außen, Von-Einheit, Empfänger und Stelle, jeweils am Wort. Antippen, wählen, gilt sofort mit „Rückgängig“. Wortlaut, Absender, Weg und Zeit haben keine Unterkante. Sie ändert nur „Berichtigen“, das wie heute über das Tagebuch läuft; der alte Text bleibt lesbar darunter.
- **Folgen klappen unter der Taste auf**, die Meldung bleibt sichtbar: Lage-Text und Ort (mit Karte daneben statt darüber), Erinnerung mit 15, 30, 60 Minuten. „Auftrag geben“ öffnet den Bogen aus Paket 01, „Patient anlegen“ und „Vermisst melden“ den aus Paket 07, vorbelegt mit dem Text und verbunden mit der Meldung. „Vermisst melden“ ist an der Meldung neu.
- **Weitergeben an** setzt die Stelle: Einsatzleitung, S1 bis S6, S7. Neu ist nur, dass es als Schritt im Meldeweg steht.
- **Meldeweg** ist der Durchschlag am Schirm: wer hatte sie, seit wann. Eingang, Bestätigung, Bearbeiter und Folgen gibt es im Datensatz. Wer „gelesen“, „weitergegeben“ und „erledigt“ gedrückt hat, wird heute nicht festgehalten (keine Spalte gefunden in `crates/lifeline-fachmodule/src/meldung`, `migrations`); das braucht den Server.
- **Mehr** trägt den Rest: Mit Auftrag verknüpfen, Vom Auftrag lösen, Aus der Lage nehmen (Lagemeldungen nicht, wie heute), Bearbeiter zuweisen oder freigeben, Zurück auf Neu, Im Tagebuch zeigen, Als Vordruck drucken.
- **Unbekannte Einheit als Absender:** Zeile in der Akte „Diese Einheit ist nicht angemeldet. [Übernehmen] [Abweisen]“, wie heute.
- **Vordruck (neu):** „Als Vordruck drucken“ öffnet die Druckansicht: hell, A5, ein Kopf mit Weg, Zeiten, Von, An, Dringlichkeit, dann Wortlaut, dann Meldeweg mit Zeichen und Uhrzeit. Leere Angaben bleiben als leere Linie, nichts wird ergänzt. Ein Feld „Anzahl Ausfertigungen“ (1 bis 4) nennt je Blatt den Empfänger: Einsatzleitung, zuständige Stelle, Tagebuch, Nachweisung. Das ist die Papierlösung für den Ausfall und die Abgabe an andere, kein zweiter Datensatz.

**Haupttaste:** der nächste Schritt, siehe Tabelle in Abschnitt 1. **Zustände:** *Meldung nicht gefunden* (alter Verweis): „Meldung 40 gibt es in diesem Einsatz nicht“, die Liste bleibt. *Folge ohne Recht:* Taste gesperrt, darunter „Aufträge sind für dich nicht freigegeben“. *Gleichzeitige Änderung:* der andere Wert steht da, der eigene daneben zur Wahl. **Zeitlinie:** die gewählte Meldung und ihre Folgen sind hervorgehoben.

**Entfällt:** Dialog „Bearbeiten“, „In die Lage übernehmen“, „Mit Auftrag verknüpfen“ und die Rückfrage „Meldung auf Erledigt setzen?“ (`meldungen/MeldungKarte.tsx:620-630`); Erledigt ist umkehrbar und braucht keine Frage.

## 3. Meldung erfassen und ungeprüfte Eingänge

**Form:** Erfassung. **Aufgabe:** Mitschreiben, während jemand spricht.

**Was heute bricht:** Das Formular hat bis zu elf Felder, die Hälfte unter „Weitere Angaben“. „In Stammdaten übernehmen“ steht zweimal als graue Taste darin (Handbuch meldungen/meldung-erfassen). Daneben gibt es im Tagebuch einen zweiten Weg, der ebenfalls eine Meldung anlegt.

**Neuer Entwurf:** Es gibt einen Weg, die Schreibzeile aus Paket 02. Auf dieser Seite ist „Meldung“ gewählt und „Meldungseingang“ gesetzt. Für Meldungen braucht sie drei Dinge mehr:
```
 [2203 jetzt] [Meldung] …  von [Rettungsst|  ] an [Einsatzleitung] über [Funk]  [Sofort]  [✓ Meldungseingang] [Dazu]
 [ Text …                                                                                     ]  [Eintragen]
   Sofort: Empfang muss bis 2208 bestätigt werden  [ändern]
```
- **„Sofort“** ist ein Schalter, kein Menü. Er setzt Art, Dringlichkeit und Bestätigungspflicht mit der Frist des Einsatzes (Vorgabe 5 Minuten) und nennt die Uhrzeit.
- **„Dazu“** nimmt den Rest auf: Art der Meldung, dringend, von innen oder außen, Einheit oder Abschnitt des Absenders, Stelle des Empfängers, Bestätigung mit Frist, Ort. Gesetztes steht danach in der Zeile. Bei „Lagemeldung“ kommt der Ort von selbst dazu.
- „Lagemeldung an übergeordnete Stelle“ wird ein Baustein der Zeile (`/lage-oben`). „Speichern und nächste“ ist der Normalfall. „Werte behalten“ heißt „Von, An und Weg halten“.
- „In Stammdaten übernehmen“ steht am Ende der Vorschlagsliste, nur bei neuem Namen und nur mit Recht.

**Ungeprüfte Eingänge** (von einer Funkbrücke oder anderen Anbindung) sind die Gruppe „Nicht geprüft“ in derselben Liste. Ihre Zeile hat eine gestrichelte Kante und nennt die Quelle: „von Funkbrücke, nicht geprüft“. Rechts steht der Text zum Ergänzen; die Haupttaste heißt „Als Meldung übernehmen“, daneben „Verwerfen“. „Alle 14 dieser Anbindung verwerfen“ bleibt mit zweiter Handlung, ebenso der Verfall nach 12 Stunden; die Akte nennt die Uhrzeit dafür. In Zahlen und Alarme gehen sie nicht ein.

**Zustände:** wie Paket 02. Pflicht fehlt: das Feld sagt es, Text bleibt. Wer keine Lagemeldung anlegen darf, sieht sie gesperrt mit Grund. **Zeitlinie:** neuer Strich am Jetzt, sobald eingetragen. **Entfällt:** das eigene Formular samt beiden Schnellwahltasten.

## 4. Lagemeldungen: Sicht „In der Lage“

**Form:** Handlung mit Akte, dieselbe Seite wie Abschnitt 1. **Aufgabe:** Wer die Lagekarte oder den Lagevortrag führt, arbeitet ein, was dazugekommen ist.

**Was heute bricht**
- Jede Lagemeldung ist eine Meldung, steht aber in zwei Listen mit zwei unabhängigen „Neu“: 3 hier, 12 dort (fuekw/048, fuekw/051). Beide Zahlen sind richtig und niemand weiß, welche gilt.
- Die Seite liegt unter „Lage“, die Sache unter „Kommunikation“.
- Am Handy drücken zwei Tasten den Text auf rund 150 px Breite, „Meldung #5“ überlagert sich (handy/048).

**Neuer Entwurf:** Das Filterwort „In der Lage 3“ zeigt dieselben Zeilen, neueste unten, mit dem Lage-Text statt des Wortlauts und dem Ort.
```
 In der Lage   [Nicht eingearbeitet 3]  Alle 3    Zeitraum: seit letzter Lagebesprechung   Ort   Quelle   [Suchen]
 ▌1741   1  Leitstelle    Mehrere Notrufe aus der Unterstadt: Keller …     ohne Ort     │ Lage-Text  [bearbeiten]
 ▌1941   2  Leitstelle    Angehörige melden einen älteren Anwohner …       Mühlbachweg  │ Ort  Mühlbachweg [Karte]
 ▌2054   5  Leitstelle    Wetterdienst: Unwetterwarnung bis in die …       ohne Ort     │ [[ Eingearbeitet ]]
                                                    [ Bis hier eingearbeitet ]          │ Wortlaut 1741 …
```
- **„Gesehen“ heißt „eingearbeitet“**, denn es gilt einmal für alle: Die Meldung steht jetzt in Karte oder Vortrag. So stoßen „gelesen“ und „eingearbeitet“ nicht mehr aneinander. Die Akte zeigt beide mit Person und Uhrzeit, soweit gespeichert.
- „Alle als gesehen markieren“ heißt „Bis hier eingearbeitet“ und nimmt nur, was auf dem Schirm steht, wie der Server es schon kann (`src/routes/meldung.rs:924`). Einen Rückweg gibt es heute nicht, die erste Kenntnisnahme gilt (`src/routes/meldung.rs:878`); er braucht den Server. Bis dahin nennt die Taste die Zahl („3 eingearbeitet“) und verlangt eine zweite Handlung.
- **Direkt bearbeitet:** Lage-Text und Ort in der Akte. Der Ort lässt sich suchen oder auf der Karte setzen; ist die Lagekarte im zweiten Fenster offen, genügt ein Tippen dort.
- Zeitraum (letzte Stunde, 4 Stunden, seit letzter Lagebesprechung, heute, eigener), Ort- und Quellenfilter und der Hinweis „1 Nachtrag weiter oben“ bleiben.
- **Haupttaste:** „Eingearbeitet“. **Handy:** wie Abschnitt 1; der Text hat die volle Breite, Tasten nur in der geöffneten Meldung.

**Zustände:** *Leer:* „Noch keine Meldung in der Lage. In einer Meldung ‚In die Lage‘ wählen oder eine Lagemeldung eintragen.“ *Kein Recht:* Lesen hängt am Modul Lagemeldungen, Schreiben am Modul Meldungen. Wer nur Lagemeldungen darf, sieht nur diese Sicht; die übrigen Filterwörter sind gesperrt mit Grund. *Netz weg, lädt, viele:* wie Abschnitt 1. **Zeitlinie:** nur Lagemeldungen, dazu die Marke „eingearbeitet bis 1941“ und die letzte Lagebesprechung.

**Entfällt:** eigene Seite, eigener Zähler im Menü (die Zahl steht am Filterwort und im Überblick unter Lage), Taste „Lagemeldung erfassen“ (Schreibzeile). `/lagemeldungen` öffnet diese Sicht.

## 5. Chat

**Form:** Strom. **Aufgabe:** Kurze Absprachen zwischen den Stellen, die kein Tagebuch brauchen. Alle im Stab, nebenbei.

**Was heute bricht**
- Eine ungesendete Nachricht geht beim Neuladen verloren (Handbuch, Kapitel Chat; `chat/NachrichtEingabe.tsx:86-108` hält sie nur im Speicher der Seite).
- „Zu ETB heraufstufen“ ist ein Fremdwort hinter einem Menü und öffnet ein Fenster über dem Gespräch, um das es geht (Handbuch chat/zu-etb-heraufstufen).
- Es gibt keine Suche. Der leere Kanal sagt nur „Noch keine Nachrichten“ (fuekw/049).
- Die neue Schreibzeile des Tagebuchs läge direkt am Chatfeld. Eine Zeile zu tief getippt, und eine Absprache stünde für immer im Beweismittel.

**Neuer Entwurf, Rechner**
```
 Allgemein  2 neu     │ 2131  Müller, S4
 Logistik             │       Stromerzeuger 2 reicht bis etwa 0100, dann Diesel.
 S2 und S3            │ 2133  Schmidt, S3
 + Kanal              │       Fahrt 83-2 ist zurück, wer übernimmt die Patientin aus dem Keller?
                      │       Bezug: R-007
 [Suchen]             │       [ Ins Tagebuch ]  [ Auftrag geben ]  [ Bezug ]  [ Bearbeiten ]  [ Löschen ]
                      │ ──────────── neu seit 2140 ────────────
                      │ 2146  Weber, Führungsassistenz
                      │       @S2 Pegel bitte noch einmal prüfen.
                      │
                      │ An Allgemein, nicht ins Tagebuch
                      │ [ Nachricht, @ für Personen und Stellen                      ] [Datei] [[ Senden ]]
 ═══ Zeitlinie ════════════════════════════════════════════════════════════ [ Ins Tagebuch eintragen ] ═══
```
(Namen und Texte sind Beispiele.)

- **Das Chatfeld ersetzt hier die Schreibzeile.** Das Tagebuch erreicht man über die Taste an der Linie, die eine Fläche öffnet. Über dem Feld steht immer, wohin der Text geht.
- **Der Strom bleibt links bündig**, ohne Sprechblasen; mehrere Nachrichten derselben Person in 5 Minuten teilen eine Kopfzeile. Eigene tragen „du“. Eine Erwähnung der eigenen Stelle steht fett und mit Zeichen.
- **Eine gewählte Nachricht klappt auf.** Die Tasten stehen offen darunter, auch per Rechtsklick. „Bearbeiten“ macht den Text an Ort und Stelle zum Feld, „Löschen“ fragt in derselben Zeile. Beides nur an eigenen.
- **„Ins Tagebuch“** klappt unter der Nachricht auf: Art (Meldung, Anordnung, Entscheidung, Lage), „auch in den Meldungseingang“, Text zum Kürzen, Dateien zum Abwählen (höchstens 10). Darunter steht: „Bleibt unveränderlich, mit Zeit 2133 und Absender Schmidt.“ Danach trägt die Nachricht „Tagebuch Nr. 199“. „Auftrag geben“ öffnet den Bogen aus Paket 01.
- **Bezug** auf Schaden, UHS, Person, Lagebericht, Meldung oder Auftrag: setzen und lösen in derselben Fläche; tippt jemand „R-007“ oder „Meldung 3“, wird der Bezug angeboten, nie still gesetzt.
- **Text und Erwähnungen überleben** Neuladen, Kanalwechsel und abgelaufene Sitzung, je Kanal und Person. Bei Dateien steht nach dem Neuladen „2 Dateien bitte neu wählen“.
- **Kanal anlegen** direkt in der Spalte: Name tippen, Eingabetaste.

**Handy und Handschuh:** Kanäle als Reihe oben, die mit Neuem zuerst. Feld unten über der Tastatur, bis vier Zeilen hoch. Die Eingabetaste macht einen Umbruch, gesendet wird nur über „Senden“. Am Rechner sendet die Eingabetaste. Die Tasten der aufgeklappten Nachricht stehen untereinander, 48 oder 72 px.

**Haupttaste:** „Senden“, hell erst mit Text. **Suche** (neu, braucht Server): Treffer über alle Kanäle, die man lesen darf, Tippen springt zur Stelle.

**Zustände:** *Leer:* „Noch nichts geschrieben. Absprachen hier, Meldungen ins Tagebuch.“ *Lädt, Fehler:* Feld bleibt benutzbar, Grund über dem Strom. *Netz weg:* lesbar, was geladen ist; „Senden geht erst mit Netz“, der Text bleibt liegen und wird nicht von selbst nachgereicht (so entschieden in `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md:81`). *Kein Recht:* statt des Feldes ein Satz. *Viele:* Ältere und Neuere laden nach, „4 neue Nachrichten“ am unteren Rand springt hin.

**Zeitlinie:** nur Nachrichten, die Tagebuch oder Auftrag geworden sind. Ein Strich je Chatnachricht wäre Rauschen.

**Entfällt:** Kanalpaneel mit eigenem Knopf, Menü ⋮, vier Dialoge (Ins Tagebuch, Bezug, Bearbeiten, Kanal). Keine Funktion fällt weg.

## 6. Informationstelefon

**Form:** Strom mit einem Handlungskopf. **Aufgabe:** Anrufe von Bürgern festhalten, solange sie sprechen, und niemanden vergessen, der einen Rückruf erwartet. Eine Person am Telefon, oft ungeübt.

**Was heute bricht**
- Zwei Kennzahlen und die Tabelle „Nach Anliegen“ belegen rund 250 px vor dem ersten Anruf (Handbuch infotelefon/infotelefon).
- Der offene Rückruf ist eine kleine Zustandswahl am rechten Rand. Die Nummer ist Text und lässt sich nicht wählen (`pages/InfotelefonPage.tsx:144-146`); anderswo kann die Anwendung das (`components/FunkUndTelefon.tsx:15`).
- „Vermisste ›“ führt weg und legt niemanden an. Ein Hinweis zur Lage bleibt im Protokoll liegen und erreicht niemanden.
- Leer: eine große Fläche, die Erfassung hängt mitten im Bild (fuekw/054). Keine Suche.

**Neuer Entwurf, Rechner**
```
 Informationstelefon     [Alle 18]  Vermisstensuche 5  Auskunft 7  Hinweis 2  Hilfeangebot 3  Presse 1     [Suchen]
 Rückrufe offen: 2
   seit 48 min   Auskunft zur Lage, Frau Beispiel      0170 0000102   [ Anrufen ]   [ Rückruf erledigt ]
   seit 12 min   Vermisstensuche, Herr Muster          0170 0000103   [ Anrufen ]   [ Rückruf erledigt ]
 ───────────────────────────────────────────────────────────────────────────────────────────────────
 2141   Hilfeangebot       bietet zwei Notstromgeräte an, Abholung möglich
 2149   Hinweis zur Lage   Baum liegt quer über der Bachstraße           [ Als Meldung weitergeben ]
 2151   Vermisstensuche    sucht Vater, 78, Mühlbachweg                  [ Vermisst melden ]
 ───────────────────────────────────────────────────────────────────────────────────────────────────
 Neuer Anruf 2203   [Auskunft] [Vermisst] [Hinweis] [Hilfeangebot] [Beschwerde] [Presse] [Sonstiges]
 [ Worum geht es?                                        ]   Name [          ]  Nummer [            ]
 [ ] möchte zurückgerufen werden                                                    [[ Anruf festhalten ]]
 ═══ Zeitlinie ═══════════════════════════════════════════════════ [ Ins Tagebuch eintragen ] ═══
```
(Alle Anrufe sind Beispiele.)

- **Rückrufe zuerst**, älteste oben, mit Wartezeit. Kein Rot: Bürger warten, niemand ist in Gefahr. Ohne offenen Rückruf fehlt der Block ganz.
- **Alle sieben Anliegen als Tasten**, in der Reihenfolge der Häufigkeit; so sieht auch eine ungeübte Kraft, was es gibt. Ohne Wahl gilt „Sonstiges“ nicht von selbst, die Taste „Anruf festhalten“ fragt danach. Ziffern 1 bis 7 wählen, solange der Cursor nicht in einem Feld steht.
- Name und Nummer stehen offen, nicht hinter „Anrufer und Uhrzeit“. Wer eine Nummer einträgt, bekommt den Rückruf vorgeschlagen, nicht gesetzt. Die Uhrzeit lässt sich am „2203“ ändern.
- **Der nächste Schritt hängt am Anliegen:** Vermisstensuche führt in „Vermisst melden“ (Paket 07), Hinweis zur Lage in die Schreibzeile, beides vorbelegt mit der Notiz. Name und Nummer gehen nur in „Vermisst melden“ mit, mit einem Haken, der erst leer ist, nie in eine Meldung: Die steht unlöschbar im Tagebuch, der Anruf wird nach der Frist geschwärzt. Steht in der Notiz ein Name, muss er vor dem Eintragen heraus; die Zeile erinnert daran. Danach steht am Anruf „Meldung 14“. Diese Verbindung gibt es am Server noch nicht.
- **Direkt bearbeitet:** Anruf antippen, er klappt auf und wird an Ort und Stelle zum Formular, mit „Speichern“. Frühere Fassungen stehen darunter, mit Person und Uhrzeit. Hat jemand anderes inzwischen gespeichert, stehen beide Texte da.
- „Rückruf erledigt“ gilt sofort, „wieder öffnen“ steht am erledigten Anruf.
- Es entsteht weiter kein Tagebucheintrag von selbst und kein Zähler im Menü (`infotelefon/AGENTS.md`).

**Handy und Handschuh:** oben offene Rückrufe, darunter das Protokoll, unten fest „Neuer Anruf“. Die Taste öffnet eine Fläche: Anliegen als zwei Spalten großer Tasten, Notiz, Nummer mit Ziffernfeld, Name. „Anrufen“ wählt am Handy direkt; am Rechner kopiert die Taste die Nummer, wenn nichts zum Wählen da ist.

**Haupttaste:** „Anruf festhalten“. **Zustände:** *Leer:* „Noch kein Anruf“ in einer Zeile, die Erfassung ist offen und hat den Cursor. *Netz weg:* Anrufe lassen sich festhalten und stehen als „nicht gesendet, 2“ über dem Protokoll; das Protokoll selbst liegt aus Datenschutz nicht auf dem Gerät, das steht so da. *Kein Recht:* Protokoll lesbar, Erfassung weg, Grund genannt. *Beantragt:* wie Meldungen. *Viele:* älteste oben, Einstieg unten beim jüngsten, Ältere laden nach. *Geschwärzt:* „Angaben entfernt“ statt leerer Zeile.

**Zeitlinie:** Dichte der Anrufe je Viertelstunde, dazu Rückrufe. Keine Namen. Eine Häufung ist selbst eine Lageinformation.

**Entfällt:** Kennzahlen und „Nach Anliegen“ (Zahlen an den Filterwörtern), Umschalter alle/offene Rückrufe (Block oben; `?sicht=offen` öffnet nur ihn), Link „Vermisste ›“ (jetzt „Vermisst melden“ mit Weg zur Liste), Bearbeitungsdialog.

## 7. Fernmeldewesen

**Form:** drei, weil es drei Fragen sind: Tafel (nach Abschnitt), Bestand (nach Sprechgruppe), Zeichenfläche (Skizze). Ein Datensatz, ein Kopf, eine Akte. **Aufgabe:** Jede Einsatzkraft will wissen, wie sie jemanden erreicht. S6 oder Fernmelder halten den Plan vollständig und geben ihn aus.

**Was heute bricht**
- „Wie erreiche ich EA 4?“ hat keine Antwortstelle: kein Suchfeld auf Kommunikationsplan und Funkplan (`pages/KommunikationsplanPage.tsx`, `pages/FunkplanPage.tsx`).
- 39 Lücken sind 39 gelbe Stellen, je Einheit drei gestrichelte Tasten, dazu gelb hinterlegte Zeilen (fuekw/052, fuekw/053). Gelb heißt „beachten“; wenn alles gelb ist, beachtet niemand mehr etwas. Am Handy steht je Abschnitt eine gelbe Zahl (Handbuch funkplan/kommunikationsplan-handy).
- Je Stelle öffnet sich ein Fenster mit fünf Feldern, das die Tabelle verdeckt (Handbuch funkplan/eingabe-am-ort). Für die 39 Lücken sind das 16 Stellen und die Leitstelle, also 17 Fenster.
- Der Kopf hat bis zu sechs Tasten in zwei Reihen und keine Haupttaste; 47 von 60 Zielen sind zu klein (`shots/fuekw-nacht/29-drawer-funkplan.txt`).
- Am Handy ist der Funkplan 2812 px lang, der Rufname bricht mitten im Kennzeichen um (handy/053).
- Der Kommunikationsplan zeichnet denselben Baum wie die Führungsorganisation.

**Kopf für alle drei Ordnungen**
```
 Fernmeldewesen    Wen erreichen?  [ 1/40                         ]
 [Nach Abschnitt]  Nach Sprechgruppe  Skizze            Fassung 2 gilt seit 2130, seitdem 3 Änderungen   [[ Fassung 3 ausgeben ]]
 39 Angaben fehlen: 16 Sprechgruppen, 11 Rufnamen, 11 Telefone, Leitstelle    [ Der Reihe nach eintragen ]       [ Mehr ]
```
**Antwort auf die Suche**, für alle im Einsatz und auch über die Suche im Kopf der Anwendung:
```
 EA 4 Personensuche
 Rotkreuz Musterstadt 1/40-1            (28 px, zum Vorlesen)
 Sprechgruppe  fehlt                     Telefon  fehlt        Leitung  steht im Abschnitt
 Darunter: Rettungshundegruppe, RH-Trupp Fläche 1, RH-Trupp Fläche 2, RH-Trupp Mantrailing
```
Die Suche nimmt Namen, Rufnamen, Sprechgruppe und Nummer. Bei Treffern mit Nummer steht „Anrufen“. Was fehlt, steht als „fehlt“ da und nicht leer.

**Nach Abschnitt** (bisher Kommunikationsplan), **Haupttaste** in allen Ordnungen „Fassung ausgeben“
```
 Führungsstelle                    Leitstelle  fehlt  [Leitstelle eintragen]
 ├ EA 1 Sanitätsdienst     1/10-1      Sprechgruppe fehlt    0170 0000101      │ EA 1 Sanitätsdienst
 │  ├ EA 1.1 UHS Turnhalle 1/11-1      Sprechgruppe fehlt    –                 │ Rufname      Rotkreuz Musterstadt 1/10-1
 │  ├ Sanitätszug          fehlt       fehlt                 fehlt             │ Sprechgruppe fehlt
 │  └ Rettungsstaffel      fehlt       fehlt                 fehlt             │ Telefon      0170 0000101
 ├ EA 2 Betreuung          1/20-1      Sprechgruppe fehlt    –                 │ Leitung, Kräfte: Führungsorganisation
```
- Derselbe hängende Baum und dieselbe Akte wie in der Führungsorganisation (Paket 03). Dort steht, wer wen führt, hier, wer wen wie erreicht. Als Organigramm nach Vorschrift erscheint er im Druck und in „Vollbild“; am Schirm sind Zeilen lesbarer als Kästen.
- **Direkt bearbeitet:** Rufname, Sprechgruppe, Festnetz, Mobil, E-Mail am Wort, ohne Fenster. Umhängen mit „Umhängen“ und Ziel antippen; Ziehen geht zusätzlich.
- **Stelle hinzufügen** am Ende jeder Ebene: Abschnitt, Einheit, Leitstelle, Behörde, Verbindungsperson, sonstige Stelle, Führungsfunktion.

**Der Reihe nach eintragen** (neu): eine schmale Tabelle, nur mit dem, was fehlt.
```
 Noch 39                          Rufname           Sprechgruppe              Telefon
 EA 1 Sanitätsdienst              1/10-1            [ TMO 311_F_EL        ]   0170 0000101
      Für alle 4 Einheiten in EA 1 übernehmen?   [ Übernehmen ]   einzeln weiter mit Eingabe
 Sanitätszug Musterstadt          [            ]    [                    ]   [            ]
 Rettungsstaffel                  [            ]    [ hat keine          ]   [            ]
```
- Die Eingabetaste übernimmt und geht zur nächsten Lücke, die Zahl sinkt mit. Tab geht nur weiter; Getipptes bleibt als „nicht übernommen“ stehen. Beim bloßen Verlassen wird nicht gespeichert, denn eine Sprechgruppe schreibt ins Tagebuch (`src/routes/einsatz_einheit.rs:1076`), und ein Tippfehler bliebe dort. Esc verlässt den Modus, nichts geht verloren.
- „Hat keine“ schließt eine Lücke bewusst; dafür fehlt am Server ein Merkmal. Bis dahin zählt sie weiter.
- Übernehmen für einen ganzen Abschnitt schreibt je Einheit einen Eintrag ins Tagebuch, wie jede Zuordnung heute. Die Taste sagt vorher „4 Einträge im Tagebuch“.
- Fehlendes ist grau, mit dem Wort „fehlt“ und gestrichelter Unterkante. Gelb wird es nur, wo es jetzt schadet: ein Abschnitt ohne jeden Weg, oder nur ein Teilnehmer in einer Sprechgruppe.

**Nach Sprechgruppe** (bisher Funkplan)
```
 TMO 311_F_EL       3 Teilnehmer     Führungskreis                                     [Bearbeiten]
   a  Führungsstelle          Leitung       0171 …
   b  EA 1 Sanitätsdienst     1/10-1        0170 0000101
 DMO 505            1 Teilnehmer     ▲ nur einer im Netz
 Ohne Sprechgruppe  16                                                    [ Der Reihe nach eintragen ]
```
Rufname, Rolle, Telefon und Bemerkung bleiben Spalten; bei wenig Platz wandern Telefon und Bemerkung in die Akte, nie verschwinden sie. Die Kennbuchstaben a, b, c bleiben und gelten auch in Skizze und Druck. Eine Sprechgruppe entsteht im Auswahlfeld selbst: tippen, „DMO 507 nur für diesen Einsatz anlegen“. Zuordnen, lösen, umbenennen und entfernen in der Zeile der Gruppe. Entfernen mit Teilnehmern nennt sie und verlangt eine zweite Handlung.

**Skizze** (bisher Fernmeldeskizze): die Fläche füllt die Seite, links eine schmale Werkzeugleiste, rechts dieselbe Akte. Verbinden, Teile und Bereiche anlegen, Ebenen, Schriftfeld, Rückgängig und Wiederholen, Neu anordnen, Zoom, A3 und A4 quer bleiben. Dazu „Auf Lesbares zoomen“, weil die Schrift in der Übersicht kaum zu lesen ist (Handbuch funkplan/skizze). Ein Tippen in der Liste führt zum Zeichen und umgekehrt. Am Handy nur ansehen und wählen; zeichnen am Rechner oder Tablet, das steht so da. Zeichen und Farben folgen der Vorschrift und werden nicht umgefärbt.

**Fassungen**
- **Der Satz im Kopf** ersetzt die Paneele: „Fassung 2 gilt seit 2130, seitdem 3 Änderungen“. Tippen auf „3 Änderungen“ hebt sie im Plan hervor, Tippen auf „Fassung 2“ öffnet die Liste.
- **Ausgeben** klappt unter der Taste auf: welche Pläne, welcher Abschnitt, gültig ab, Änderungen seit der letzten, was noch fehlt, dazu „danach drucken“, „in den Lagebericht“, „in den Befehl“. Darunter: „Wird eingefroren und ins Tagebuch eingetragen.“ Fehlende Angaben sperren nicht, sie werden genannt. Die letzte Taste heißt „Fassung 3 ausgeben“.
- **Eine alte Fassung ansehen:** Rahmen um die ganze Fläche, oben „Fassung 1 von 1940, überholt“, keine Unterkanten, eine Taste „Zum aktuellen Plan“.
- **Mehr:** Drucken, In Lagebericht, In Befehl, Frühere Fassungen, Nur einen Abschnitt zeigen, Vollbild.

**Handy und Handschuh**
```
 Fernmeldewesen                          Startet mit der Suche, darunter die eigene
 [ Wen erreichen?                 ]      Einheit und ihre Sprechgruppen, dann alle
 Deine Einheit                           Abschnitte zum Aufklappen.
 Rettungsstaffel                         Rufnamen brechen nur am Leerzeichen um.
 Rufname fehlt                           „39 fehlen“ steht klein unter Mehr.
 Übergeordnet                            Eintragen geht einzeln in der geöffneten
 EA 1  Rotkreuz Musterstadt 1/10-1       Stelle, mit 48 oder 72 px hohen Feldern.
       0170 0000101        [Anrufen]
```

**Zustände**
- *Leer:* drei Wege als Zeilen: „Abschnitte anlegen“, „Leitstelle eintragen“, „Sprechgruppen aus den Stammdaten holen“.
- *Lädt:* Suche und Baum stehen, Angaben kommen nach; unbekannt ist „–“, erst geladen und leer ist „fehlt“.
- *Netz weg:* alles Geladene und die Fassungen bleiben lesbar und durchsuchbar, das ist der Notfallnutzen. „Stand 2149“, Eintragen gesperrt mit Grund.
- *Kein Recht:* je Quelle ein Satz, etwa „Kräfte sind für dich nicht freigegeben, Einheiten fehlen hier“. Private Nummern des Personals stehen nie im Plan.
- *Gleichzeitig:* „wird von S6 bearbeitet“ am Feld; Fremdes überschreibt nichts still.
- *Viele:* Abschnitte lassen sich zuklappen, die Suche öffnet den Zweig.

**Zeitlinie:** Ausgabe jeder Fassung als Marke, „gültig ab“ rechts vom Jetzt, neue Zuordnungen von Sprechgruppen. Tippen auf eine Marke öffnet die Fassung.

**Entfällt oder zieht um:** Reiter mit eigenen Köpfen, Lückenpfeile ‹ › und „Nur Lücken“ (Eintragen der Reihe nach), Eingabefenster je Angabe, „+ Leitstelle“ im Kopf (Baum), Marken Funkplan und Fernmeldeskizze im Menü (Ordnungen der Seite). `/fernmeldewesen/funkplan`, `?ansicht=skizze`, `?luecken=1`, `?fassung=`, `?ausschnitt=` und die alten Stab-Adressen landen an der richtigen Stelle. Die Stammdaten der Sprechgruppen bleiben Einrichtung in der Verwaltung; aus dem Auswahlfeld führt ein Weg dorthin.

## 8. Wohin die Fenster gehen

| Heute | Neu |
| --- | --- |
| Meldung erfassen | Schreibzeile |
| Meldung bearbeiten | am Wort in der Akte |
| Empfang bestätigen, Aus der Lage nehmen, Vom Auftrag lösen (Rückfrage) | zweite Handlung an derselben Stelle |
| Erledigt (Rückfrage) | entfällt, „Rückgängig“ |
| In die Lage übernehmen, Lagemeldung bearbeiten | klappt in der Akte auf |
| Mit Auftrag verknüpfen, Erinnerung | klappt in der Akte auf |
| Auftrag, Patient, Vermisst | Bogen aus Paket 01 und 07, rechts neben der Liste |
| Vorschlag übernehmen | Akte |
| Chat: ins Tagebuch, Bezug, Bearbeiten, Kanal | unter der Nachricht, in der Kanalspalte |
| Anruf bearbeiten, frühere Fassungen | aufgeklappter Anruf |
| Funkplan: Angabe, Sprechgruppe, Stelle, Verbindung, Umgliedern | am Wort, im Auswahlfeld, in der Akte |
| Fassung ausgeben, Fassungen | klappt im Kopf auf |

## 9. Was andere dafür brauchen

- **Paket 02:** in der Schreibzeile „Sofort“ mit Frist und die Angaben unter „Dazu“; auf Chat und Informationstelefon nur die Taste.
- **Paket 03:** ein Baum und eine Akte für Führungsorganisation und Fernmeldewesen.
- **Paket 01:** Die Sofortmeldung 2007 ist bestätigt und wartet auf jemanden, der sie übernimmt; beide Pakete sagen das jetzt gleich. Eine Meldung wird „bestätigt“, ein Auftrag oder Befehl „quittiert“.
- **Server, neu:** wer gelesen, weitergegeben und erledigt hat; Übernehmen als ein Schritt statt zweier Aufrufe, der einen schnelleren nicht überschreibt; Rückweg für „eingearbeitet“; Suche in Meldungen, Chat und Anrufen; Verbindung vom Anruf zu Meldung und Person; „hat keine“ für Angaben im Fernmeldeplan. Ohne diese Teile funktionieren die Seiten, nur steht dort weniger.

## 10. Wo Richtung und Seitenformen nicht tragen

1. **Meldungen sind kein Strom.** Nach Zeit steht das Wichtigste irgendwo. Es braucht Handlung und Akte nebeneinander, dafür fehlt eine benannte Form.
2. **Fernmeldewesen hat drei Formen.** Die Regel sollte „eine Form je Ordnung, ein Kopf und eine Akte je Seite“ heißen. Für die Skizze fehlt eine Form „Zeichenfläche“; Karte passt nicht, weil es keinen Ort gibt.
3. **Schnellerfassung auf jeder Seite schadet, wo es schon ein Schreibfeld gibt.** Zwei Felder übereinander bringen Chat ins Beweismittel.
4. **„Gelb heißt beachten“ verträgt keine Lücken.** Unvollständig ist der Normalzustand eines wachsenden Einsatzes und braucht ein eigenes, farbloses Aussehen.
5. **„Gefüllt und umrandet“ gilt nur für den bestätigten Empfang.** „Gelesen“ und „eingearbeitet“ dürfen nicht so aussehen, sonst verliert die Füllung ihre Bedeutung.

## 11. Fragen an den Inhaber

1. Braucht ihr den gedruckten Vierfach-Vordruck, und nach welchem Formular? Ohne Antwort baut man den schlichten A5-Ausdruck aus Abschnitt 2.
2. Darf „Lagemeldungen“ als eigener Menüpunkt mit eigenem Zähler wegfallen? Empfehlung: ja.

## 12. Nicht geprüft

- Keine Handschuhbilder dieser Seiten; Chat und Informationstelefon im Rundgang leer, gefüllt nur aus dem Handbuch bekannt.
- Bilder nicht angesehen: Anruf bearbeiten, frühere Fassungen von Anrufen, Verbindung erfassen und Zuordnen im Funkplan, berichtigte Meldung, Stammdaten der Sprechgruppen.
- Das amtliche Formular des Vierfach-Vordrucks und die Bezeichnung seiner Durchschläge.
- Alle neuen Höhen und Zeilenzahlen sind gerechnet, Kontraste nicht gemessen. Buchstabenkürzel nicht auf Kollision mit Browser und Bildschirmleser geprüft.
- Meldungen, Aufträge und Lage auf gekoppelten Geräten gehören dem Paket Geräte.

## Gegenprüfung

Geprüft an fuekw/048, 051, 052 und handy/048, 051 (049, 053, 054 nur als Seitentext), Handbuchbildern zu Infotelefon und Funkplan und 13 Codebelegen.
- Schwer: Name und Nummer eines Anrufers hätten über „Als Meldung weitergeben“ ins unlöschbare Tagebuch gelangen können. Gesperrt.
- Schwer: „Der Reihe nach eintragen“ speicherte beim Verlassen des Felds, je Sprechgruppe mit Tagebucheintrag. Jetzt übernimmt die Eingabetaste.
- Falsch waren „39 Fenster“ (17) und der heutige Rückweg nach „eingearbeitet“ (es gibt keinen).
- Gelesenes ohne Bearbeiter hatte keinen Platz und keinen Abschluss; dazu fehlten gleichzeitiges Übernehmen und der Schutz vor doppeltem Tipp.
- Modern ja bei Meldungen, Chat und Rückrufen. Die Skizze des Funkplans bleibt im Kern die alte.
- Offen: Die Suche „Wen erreichen?“ hilft erst, wenn die Angaben gepflegt sind; im Demo-Einsatz fehlt sie für alle Einheiten.
