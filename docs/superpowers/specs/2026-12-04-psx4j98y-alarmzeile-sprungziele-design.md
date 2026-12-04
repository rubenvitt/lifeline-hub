# Die Alarmzeile springt auf die eingegrenzte Liste (LLH-2428)

Zunder: https://zunder.rubeen.dev/#/aufgabe/psx4j98yejpkvtzmeauzmb2d · Folgeaufgabe F1 aus LLH-2274
(Paket LLH-2254) · Route `entwurf` (E1: mehrere vertretbare Wege; E3: Frontend und ein
Listenparameter am Server)

## Warum

Die Bedien-Leitlinie verlangt seit LLH-2274: **Ein Hinweis trägt seinen Ausweg**
(`frontend/AGENTS.md`, „Rückwege und Fehler“). Ein Eintrag der Alarmzeile führt mit einem Klick
genau an die Stelle, an der die auflösende Handlung geschieht, oder auf die auf die Betroffenen
eingegrenzte Liste. Sieben Einträge springen heute nur auf die ganze Modulseite (Bestandsaufnahme
`docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`, Zeilen 1–3, 5, 8). Wer
unter Zeitdruck auf „2 Sofortmeldungen“ klickt, muss die zwei in der ganzen Liste erst suchen.

## Ziele

1. Jeder Eintrag der Alarmzeile erreicht die auflösende Handlung mit einem Klick: Er landet auf
   genau den Datensätzen, die er zählt; ist es einer, ist dieser hervorgehoben.
2. Zahl der Alarmzeile und eingegrenzte Liste zeigen dieselbe Menge.
3. Die Eingrenzung ist sichtbar und mit einem Klick lösbar; ein vergessener Filter versteckt nichts.
4. Ein Test je Eintrag hält den Ziel-Pfad fest.

**Keine Ziele:** „alle ›“ im Paneel „Offene Vorgänge“ und die Zählerplaketten der Leiste (F6,
LLH-2433; sie können dieselbe Eingrenzung später nutzen), Alarmzone (F2), Abschnittskarte (F3).
Großbild und Lagemonitor bleiben ohne Sprünge. Die Einträge vermisst, Rückmeldung überfällig,
Ausfall, zu lang und Ruhe zu kurz bleiben, wie sie sind (erfüllt). Keine Änderung an Zählregeln,
Folge oder Wortlaut der Alarmzeile (ADR-0057).

**Anti-Ziele:** eine zweite Zählung im Browser neben dem Modulzähler („Eine Heimat je Zahl“); eine
Eingrenzung, die unsichtbar bleibt oder beim Neueinstieg über das Modulmenü noch gilt; Erklärsätze
am Hinweis.

## Was sich aus Bediensicht ändert

| Eintrag | heute | neu |
|---|---|---|
| „n Sofortmeldung(en) · älteste …“ | Meldungen, ungefiltert | Meldungen, nur offene unbestätigte Sofortmeldungen |
| „n Bestätigung(en) überfällig“ | Meldungen, ungefiltert | Meldungen, nur die mit überfälliger Bestätigung, auch erledigte |
| „n dringend“ | Meldungen, ungefiltert | Meldungen, nur offene unbestätigte dringende |
| „kritisch: A, B +n“ | ein Abschnitt: gewählt; mehrere: ganze Seite | ein Abschnitt: wie heute; mehrere: Gliederung auf die kritischen eingegrenzt, der erste gewählt |
| „n Aufträge überfällig“ | Aufträge, ungefiltert | Aufträge, nur überfällige |
| „n Erinnerungen fällig“ | Erinnerungen, ungefiltert | Erinnerungen, nur fällige (Menge des Zählers) |
| „n Nachforderungen überfällig“ | Board, ungefiltert | Board, nur überfällige Karten |

Über der eingegrenzten Liste steht das Band „Gefiltert · Sofortmeldungen · Filter zurücksetzen“
(Baustein `Filterhinweis`, wie „für Stelle“ bei den Nachforderungen). Ist es genau ein Treffer, ist
seine Karte hervorgehoben und einmal ins Bild gerollt; bei den Aufträgen ist er gewählt, sodass
Quittieren und „Vollzug melden“ rechts stehen. Die Handlung steht an der Karte schon heute
(Bestätigen, Erledigt, Status weiterschalten, Lagezustand setzen); die Karten selbst ändert diese
Aufgabe nicht (siehe „Entschieden: ‚n dringend‘“).

## Ansätze

- **A: Die Zielseite grenzt ein (gewählt, Abstimmung 04.12.2026).** Der Eintrag springt mit einem
  Adressparameter `?nur=<wert>`. Die Seite filtert ihren ohnehin ungeblättert geladenen offenen
  Bestand mit der Regel des Zählers und hebt einen einzelnen Treffer selbst hervor. Die Alarmzeile
  braucht keine Kennungen, der Zähler kein neues Feld; die Seite entscheidet mit frischen Daten,
  eine veraltete Zahl der Zeile führt also nie auf einen falschen Datensatz.
- **B: Der Modulzähler liefert die Kennung des einzigen Treffers.** Dann könnte die Zeile direkt
  `?meldung=<id>` setzen. Verworfen: neues Wire-Feld je Zahl, der Block `alarm` des Lagemonitors
  darf keine Kennungen tragen (ADR-0057), und die Kennung altert zwischen zwei Zählerabrufen
  (60 s). Für mehrere Treffer bräuchte es die Eingrenzung trotzdem.
- **C: Die Alarmzeile lädt die Listen selbst.** Verworfen: doppelte Abrufe im Lagebild, und die
  Zeile zählte dann aus Listen statt aus dem Zähler.

Für „Bestätigung überfällig“ (Frage 1 der Abstimmung): **Listenparameter am Server**, weil die Zahl
auch erledigte, unbestätigte Meldungen zählt und diese nur geblättert unter „Abgeschlossen“ liegen.
Verworfen: nur offene zeigen (der Alarm bliebe ohne Ausweg stehen).
Für Erinnerungen (Frage 2): **genau die Menge des Zählers**, also ohne automatische Fristen, die
ihr offener Bezug schon trägt. Verworfen: alle fälligen der Seite (Liste größer als die Zahl).

## Entwurf

### 1. Der Adressparameter `nur`

Eine Eingrenzung, die aus einem Hinweis kommt, heißt auf jeder Seite `nur`. Sie ist Zustand der
Adresse (`frontend/AGENTS.md`, „Ansicht und Filter gehören in die Adresse“): gelesen und
geschrieben über `routing/useAdressWert.ts` (`useAdressWahl`), mit `replace`, ein unbekannter Wert
gilt als nicht gesetzt, kein Sitzungsspeicher. `nur` steht nicht in `ZIEL_PARAMETER`.

| Seite | Werte | Menge (Prädikat je Datensatz) |
|---|---|---|
| Meldungen | `sofort` | `istSofort(m) && m.ist_offen && !m.ist_bestaetigt` |
| Meldungen | `dringend` | `m.prioritaet === 'dringend' && !istSofort(m) && m.ist_offen && !m.ist_bestaetigt` |
| Meldungen | `bestaetigung` | `istAlarmiert(m)`, quer zur Phase (siehe 3) |
| Aufträge (Reiter Aufträge) | `ueberfaellig` | `a.ist_ueberfaellig` (Feld vom Server), nicht die Tagesgruppe „Überfällig“ |
| Erinnerungen | `faellig` | `e.status === 'offen' && e.ist_faellig && !amBezugGetragen(e, traegt)` (siehe 4) |
| Nachforderungen | `ueberfaellig` | `istUeberfaellig(n, jetzt)` |
| Einsatzabschnitte | `kritisch` | `a.lagezustand === 'kritisch'` |

Die Prädikate sind reine Funktionen neben den vorhandenen (`meldungen/`, `nachforderungen/`,
`erinnerung/`) und decken sich mit der Zählregel am Server (`src/einsatz/zaehler.rs`). Für Sofort
und Dringend gibt es die Regel im Client bisher nur im Test
(`lage/verdichtungFixture.test.ts`, gegen `tests/fixtures/verdichtung/regeln.json`); die neuen
Funktionen werden dort gegen dasselbe Fixture geprüft, statt die Regel ein zweites Mal im Test zu
führen.

Gemeinsame Regeln für alle Seiten:

- **Die Eingrenzung gilt in der Vorgabe-Sicht** (Meldungen, Aufträge, Erinnerungen: „Offen“;
  Abschnitte: „Gliederung“; Aufträge: Reiter „Aufträge“). Wer Sicht, Ansicht oder Reiter wechselt,
  löst die Eingrenzung im selben Zug (`useAdressAenderung`), wie heute schon ein Einzel-Deeplink
  Richtung und Suche löst.
- **Andere Filter derselben Liste bleiben wirksam** (Richtung, Empfänger, Suche, „für Stelle“) und
  stehen im selben Band; „Filter zurücksetzen“ löst `nur` und die übrigen Merkmale des Bands.
- **Ein Einzel-Deeplink** (`?meldung=`, `?auftrag=`, `?erinnerung=`, `?nachforderung=`,
  `?abschnitt=`) löst `nur` beim Anwenden, damit der Datensatz sicher sichtbar ist.
- **Genau ein Treffer:** Die Seite hebt ihn hervor (`hervorgehoben` der Karte, Spec
  `deeplink-hervorhebung`) und rollt ihn einmal ins Bild. Abgeleitet aus der Menge, kein eigener
  Zustand: Eine ausdrückliche Hervorhebung aus einem Einzel-Deeplink geht vor. Bei den Aufträgen
  wählt die `ListeDetail` den Treffer.
- **Kein Treffer** (letzter aufgelöst, Zahl veraltet): Das Band bleibt, die Liste nennt die leere
  Menge („Keine offenen Sofortmeldungen“, „Keine offenen dringenden Meldungen“, „Keine Bestätigung
  überfällig“, „Keine überfälligen Aufträge“, „Keine fälligen Erinnerungen“, „Keine überfälligen
  Nachforderungen“, „Kein Abschnitt kritisch“). Kein stiller Rücksprung auf die ganze Liste.
- **Band:** `Filterhinweis` mit dem Merkmal der Eingrenzung („Sofortmeldungen“, „dringend“,
  „Bestätigung überfällig“, „überfällig“, „fällig“, „kritisch“), ohne Zahlen (der Baustein nimmt
  nur Serverzählungen).

### 2. Sprungziele (`lage/alarmZiel.ts`, `routing/deeplinks.ts`)

Die Pfadhelfer `meldungenPfad`, `auftraegePfad`, `erinnerungenPfad`, `nachforderungenPfad` und
`einsatzabschnittePfad` bekommen die Option `nur` mit ihren Werten (Typ je Seite, exhaustiver
`Record<…, true>` wie `OFFEN_ABGESCHLOSSEN_ERLAUBT`).

| Art | Ziel |
|---|---|
| `sofort` | `meldungenPfad(id, { nur: 'sofort' })` |
| `bestaetigung` | `meldungenPfad(id, { nur: 'bestaetigung' })` |
| `dringend` | `meldungenPfad(id, { nur: 'dringend' })` |
| `kritisch` | ein Abschnitt: `einsatzabschnittePfad(id, { abschnitt })` (unverändert); mehrere: `einsatzabschnittePfad(id, { nur: 'kritisch' })` |
| `auftrag` | `auftraegePfad(id, { nur: 'ueberfaellig' })` |
| `erinnerung` | `erinnerungenPfad(id, { nur: 'faellig' })` |
| `nachforderung` | `nachforderungenPfad(id, { nur: 'ueberfaellig' })` |

Gesperrte Ziele bleiben ohne Link (`istSprungGesperrt`). Die übrigen Arten ändern sich nicht.

### 3. Meldungen

- `nur=sofort` und `nur=dringend` filtern die offenen Meldungen; die Gruppen „Neu“ und „In Arbeit“
  bleiben, mit den Zahlen der eingegrenzten Menge.
- `nur=bestaetigung`: Die offenen Treffer kommen aus der offenen Liste (`istAlarmiert`, dieselbe
  Regel wie die rote Kante der Karte). Die erledigten kommen aus einem eigenen Abruf und stehen als
  dritte Gruppe „Erledigt, Bestätigung überfällig (n)“ unter den beiden anderen, mit dem Knopf
  „Bestätigen“ an der Karte wie überall. Der Abruf läuft nur bei aktiver Eingrenzung, folgt dem
  Richtungsfilter und wird wie die übrigen Meldungslisten von Live-Ereignissen und Mutationen neu
  geladen.
- **Server:** `GET /api/incidents/{id}/reports` bekommt den optionalen Parameter
  `bestaetigung_ueberfaellig` (`true`; deutsch wie `phase` und `richtung` desselben Typs). Er fügt
  der Bedingung die Regel des Zählers hinzu: Pflicht, unbestätigt, Frist abgelaufen oder eskaliert,
  als ein SQL-Baustein, den auch `meldung::repo::kennzahlen` nutzt (dort steht die Bedingung heute
  ausgeschrieben), nicht als zweite Formulierung. Er
  verbindet sich mit `phase`, `richtung` und der Geräte-Einschränkung wie jeder andere Filter. Das
  Frontend ruft ihn mit `phase=abgeschlossen` (erste Seite; mehr als eine Seite erledigter,
  unbestätigter Meldungen ist kein Fall, den die Liste tragen muss). Keine Migration, kein neues
  Antwortfeld, also kein Typ-Codegen.

### 4. Erinnerungen

`nur=faellig` zeigt die Gruppe „Fällig“ ohne die automatischen Fristen, die ihr Bezug schon trägt
(`src/AGENTS.md`, „Automatische Fristen stehen am Bezug“). Dafür braucht die Seite bei aktiver
Eingrenzung, was der Überblick schon hat: die Modulfreigaben, die offenen Meldungen und die offenen
Aufträge (dieselben Query-Keys wie die Modulseiten, nur wenn das Modul frei ist). `bezugTraeger`
zieht dafür aus `pages/fuehrung/offeneVorgaenge.ts` nach `erinnerung/amBezug.ts` um; der Überblick
importiert es von dort. Solange eine der Listen lädt, gilt eine Frist als getragen (wie im
Überblick), damit nichts kurz aufblitzt. Ohne Eingrenzung bleibt die Seite, wie sie ist: Dass ihre
Gruppe „Fällig“ auch getragene Fristen zeigt, ändert diese Aufgabe nicht.

### 5. Aufträge, Nachforderungen, Einsatzabschnitte

- **Aufträge:** `auftraege/AuftraegeListe.tsx` filtert die offenen über `ist_ueberfaellig`; die
  Gruppen nach Fälligkeit bleiben. Ein Wechsel auf den Reiter „Einsatzbefehle“ löst `nur`.
- **Nachforderungen:** Das Board zeigt nur überfällige Karten (Spalten „Zugesagt“ und „Unterwegs“,
  die übrigen leer), zusammen mit „für Stelle“. Am Handy fällt die Stufe wie heute auf die erste
  Stufe mit Karten. Die Zeile „n überfällig“ über dem Board bleibt.
- **Einsatzabschnitte:** Die Gliederung zeigt die kritischen Abschnitte samt ihren übergeordneten
  (sonst zerfiele der Baum), alle aufgeklappt. Ist der gewählte Abschnitt nicht kritisch, wählt die
  Seite den ersten kritischen in der Folge der Gliederung; rechts steht dann sein Lagezustand zum
  Setzen. Ein Wechsel auf „Organigramm“ löst `nur`.

### 6. Regeln und Doku

- `frontend/AGENTS.md`: im Absatz „Ansicht und Filter gehören in die Adresse“ ein Satz zu `nur`
  (Name, Sichtbarkeit als `Filterhinweis`, Sichtwechsel und Einzel-Deeplink lösen sie), im Absatz
  zur Alarmzeile der Verweis, dass jedes Ziel der Regel „Ein Hinweis trägt seinen Ausweg“ folgt.
- ADR (Mitänderungsregel `docs/architektur/AGENTS.md`: Route `entwurf`, E1): „Ein Hinweis grenzt
  über `?nur=` ein, die Zielseite entscheidet“; Nummer und Prüfungen nach
  `docs/architektur/AGENTS.md`.
- Anwenderdoku (Mitänderungsregel `docs/anwender/AGENTS.md`): `ueberblick.md` und `lagebild.md`
  sagen heute „Ein Eintrag führt in sein Modul“; neu: er führt auf die betroffenen Einträge. Die
  Kapitel der fünf Zielmodule bekommen dort, wo sie Liste und Filter beschreiben, einen Satz zum
  Band. Bilder nur neu, wenn die Bilder-Spec eines Kapitels eine geänderte Ansicht zeigt (die
  Vorgabe-Ansichten ändern sich nicht).
- Bestandsaufnahme im Design-Doc von LLH-2274: Zeilen 1–3, 5 und 8 auf „erfüllt (LLH-2428)“.

### 7. Tests

- `lage/alarmZiel.test.ts`: ein Fall je Art mit Ziel-Pfad (alle zwölf Arten, auch die
  unveränderten; `kritisch` mit einem und mit mehreren Abschnitten; ein gesperrtes Ziel).
- `routing/deeplinks.test.ts`: `nur` je Pfadhelfer, Round-Trip.
- Prädikate: gegen `tests/fixtures/verdichtung/regeln.json` (Sofort, Dringend, Bestätigung),
  Erinnerungen mit getragener und nicht getragener Frist.
- Je Seite (Vitest): Eingrenzung zeigt nur die Menge samt Band; ein Treffer ist hervorgehoben bzw.
  gewählt; leere Menge nennt ihren Text; „Filter zurücksetzen“, Sichtwechsel und Einzel-Deeplink
  lösen `nur`; ein unbekannter Wert gilt als nicht gesetzt.
- Rust: Listenroute mit `bestaetigung_ueberfaellig` (offen und erledigt, bestätigt fällt heraus,
  Richtung wirkt, Gerät sieht nur Eigenes) und ein Abgleich Liste gegen `zaehlen`.
- e2e, ein Fall: Überblick, Klick auf „1 Sofortmeldung“, Band und hervorgehobene Karte, „Bestätigen“,
  Liste nennt „Keine offenen Sofortmeldungen“.

## Entschieden: „n dringend“ und Sofortmeldungen ohne Bestätigungspflicht

Gefunden beim Gegenlesen, entschieden von Ruben am 04.12.2026: **a, die Karte bleibt.** „n dringend“ zählt offene, unbestätigte dringende Meldungen. „Bestätigen“
gibt es an der Karte nur bei Bestätigungspflicht, und die ist nur bei Sofortmeldungen vorbelegt
(dort abwählbar). Eine dringende Meldung verlässt die Zahl deshalb erst mit „erledigt“. Die Karte
zeigt als Knopf den nächsten Statusschritt: „Sichten“ (neu), „Bearbeitung beginnen“ (gesichtet),
„Als erledigt melden“ (in Bearbeitung); bei einer neuen oder gesichteten Meldung steht „Als erledigt
melden“ im ⋮. Nach der Regel genügt ein Datensatz nicht, an dem die Handlung erst gesucht werden
muss.

- **a (gewählt): Die Karte bleibt.** Der Knopf an der Karte ist der nächste Schritt der
  Bearbeitung, und das ist die Handlung, die eine dringende Meldung verlangt; „erledigt“ ist ihr
  Ende, nicht ihr erster Griff. Zeile 3 der Bestandsaufnahme gilt mit der eingegrenzten Liste als
  erfüllt. Ob „n dringend“ besser nur ungesichtete zählt (dann löste „Sichten“ den Eintrag), ist
  eine Frage an die Zählregel und wird eine Folgeaufgabe.
- **b (verworfen): Unter `nur=dringend` und `nur=sofort` steht „Als erledigt melden“ zusätzlich als Knopf.**
  Löst den Eintrag mit einem Klick, aber die Karte sähe je nach Eingrenzung anders aus und lüde
  dazu ein, eine dringende Meldung ungesichtet abzuhaken.

## Entscheidungen des Bauenden (mit dem Design-Doc am 04.12.2026 freigegeben)


1. Die Eingrenzung gilt nur in der Vorgabe-Sicht; ein Sicht-, Ansichts- oder Reiterwechsel löst sie.
2. Erledigte Meldungen mit überfälliger Bestätigung stehen als eigene Gruppe in der Sicht „Offen“,
   solange `nur=bestaetigung` gilt.
3. „Filter zurücksetzen“ löst alle Merkmale des Bands, nicht nur `nur`.
4. Der Serverparameter heißt `bestaetigung_ueberfaellig` und wirkt als Filter neben `phase`.
5. `bezugTraeger` zieht nach `erinnerung/amBezug.ts` um.
6. Eine neue ADR hält die Entscheidung fest.
7. Das Band steht nur bei gesetztem `nur`; die Wahl des ersten kritischen Abschnitts ist eine
   Vorwahl beim Ankommen, kein Zwang danach; am Handy öffnet ein einzelner Auftragstreffer nicht
   von selbst das Detail; „einmal ins Bild rollen“ gilt je Ankunft.

## Dem Bauenden überlassen

Namen der Prädikate und Typen; ob das Lesen von `nur`, das Band und der leere Text in einen kleinen
gemeinsamen Baustein gehören oder je Seite stehen; Query-Key des Abrufs der erledigten Meldungen
(er muss unter dem Präfix liegen, den Live-Ereignisse der Meldungen neu laden); wie die
Nachforderungsseite `nur` neben ihrem heutigen `setSearchParams` für `stelle` schreibt
(`useAdressAenderung`, damit nicht zwei Schreiber im selben Zug einander zurückstellen); Name und
Ort der e2e-Spec (`frontend/e2e/AGENTS.md`).
