# Jeder Hinweis nennt, wo und wie er sich auflösen lässt (LLH-2274)

Zunder: https://zunder.rubeen.dev/#/aufgabe/n46a8sqrhw773zbndmarb8t9 · Paket LLH-2254
(Bedien-Grundsätze für die ganze App) · Route `entwurf` (E2: neue Regel in `frontend/AGENTS.md`)

## Warum

Ruben am Kapitel „Fahrzeuge“ (30.11.2026): Ein gelber oder roter Chip sagt, dass etwas nicht
stimmt, aber nicht, **wo und wie** man es löst. Beispiel „Keine Rückmeldung“: Im echten Einsatz ist
alles gut, trotzdem bleibt der Hinweis stehen, und niemand weiß, wo man das einträgt. Wunsch: ein
Hinweis, der die Handlung gleich anbietet („Inline-Hint“), statt Bedienerfehler zu erzeugen.

## Ziele

1. Eine Regel in der Bedien-Leitlinie, die für jeden neuen und umgebauten Hinweis gilt.
2. Eine Bestandsaufnahme aller Hinweise mit Verdikt; jede Lücke ist behoben oder eine Folgeaufgabe.
3. Das erste Beispiel gebaut: „Rückmeldung überfällig“ und „Keine Rückmeldung“ bieten die
   Rückmeldung der Einheit direkt an.

**Keine Ziele:** neue Hinweise erfinden (das ist LLH-2277), die Fristlogik der Rückmeldung ändern,
Hinweise abschaffen. **Anti-Ziel:** Erklärsätze am Hinweis („Hier klicken, um …“). Die Regel
„Texte: zeigen statt erklären“ gilt weiter: der Ausweg ist ein Knopf oder Sprung, kein Satz.

## Die Regel (Text für `frontend/AGENTS.md`, Bedien-Leitlinie, Abschnitt „Rückwege und Fehler“)

> **Ein Hinweis trägt seinen Ausweg** (LLH-2274): Ein Hinweis, der Handlungsbedarf meldet (gelbes
> oder rotes Etikett, Eintrag der Alarmzeile, der Alarmzone oder unter „Braucht Aufmerksamkeit“,
> Lücke, Zählerplakette), bietet die Handlung, die ihn auflöst, an Ort und Stelle an (Knopf mit dem
> Verb, etwa „Rückmeldung erfassen“) oder führt mit **einem** Klick genau an die Stelle, an der sie
> geschieht: das vorbelegte Formular, das Detail mit hervorgehobenem Feld, die auf die Betroffenen
> eingegrenzte Liste, deren Einträge selbst der Regel folgen. Ein Sprung auf eine ganze Modulseite
> oder auf einen Datensatz, an dem die Handlung erst gesucht werden muss, genügt nicht. Darf die
> Person die Handlung nicht, steht sie gesperrt mit Kurzgrund da (M16), nicht weggelassen. Ohne
> Ausweg bleibt nur ein reiner Zustand ohne Handlung in der App (Stand unvollständig, Sprechwunsch
> am Funk); er trägt dann weder Gelb noch Rot, außer er ist ein Alarm im Sinne der Statusrollen.
> Vorbilder: „Schicht beginnen“ an der Karte „ohne Schicht“, „Nachfordern“ mit Vorbelegung an der
> Fehlmenge der Verpflegung, die Startliste „Einsatz starten“. Bestandsaufnahme und Folgeaufgaben:
> `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`.

Prüfliste Einsatztauglichkeit: kein neues Kriterium; die Regel wird bei „Rückwege und Fehler“
mitgeprüft. Einen Wächter gibt es nicht: ob ein Text Handlungsbedarf meldet, erkennt kein Grep
zuverlässig (verworfen, siehe Ansätze).

## Erstes Beispiel: Rückmeldung erfassen

**Heute:** Als Rückmeldung zählt jede Meldung mit `einheit_id`. Erfassen geht nur über
Meldungen → „Meldung erfassen“ → „Weitere Angaben“ → „Von Einheit / Abschnitt“. Kein Hinweis führt
dorthin, und kein Link kann die Einheit vorbelegen.

**Neu (empfohlene Variante A):** Ein Dialog „Rückmeldung <Einheit>“ an Ort und Stelle, das
vorhandene `MeldungFormular` im Dialogmodus (wie „Vorschlag als Meldung übernehmen“), vorbelegt:

| Feld | Vorbelegung |
|---|---|
| Von Einheit / Abschnitt | die Einheit |
| Absender | Funkrufname der Einheit, sonst ihr Name |
| Meldungsart | Rückmeldung |
| Meldeweg | Funk |
| Inhalt | „Lage unverändert“ (überschreibbar) |
| Zeitpunkt | jetzt (Standard des Formulars) |

Speichern geht über denselben Weg wie die Meldungen-Seite (`erfasseMeldungOfflineFaehig`, ohne Netz
vorgemerkt), schreibt also auch ins ETB wie jede Meldung. Danach verschwindet der Hinweis von
selbst, weil die Rückmeldungen neu geladen werden. Recht: dasselbe wie „Meldung erfassen“; ohne
Recht steht der Knopf gesperrt mit Kurzgrund.

**Wo der Knopf steht** (alle Stellen, an denen heute eine Einheit mit Rückmeldungshinweis steht):

| Stelle | Heute | Neu |
|---|---|---|
| Kräfteübersicht, Seitenblick, Feld „Rückmeldung“ | Text, kein Weg | Knopf „Rückmeldung erfassen“ neben dem Wert, immer (nicht nur bei überfällig) |
| Seitenblick, Abschnitt „Hinweise“, Eintrag Rückmeldung | Text, kein Weg | derselbe Knopf am Eintrag |
| Einheitenliste, Spalte „Rückmeldung“ („überfällig 40 min“, „Keine Rückmeldung“) | Text, kein Weg | Wert wird Knopf ohne Knopfoptik, öffnet den Dialog |
| „Braucht Aufmerksamkeit“, Eintrag Rückmeldung | öffnet Seitenblick | bleibt so: ein Klick auf die Stelle mit dem Knopf |
| Alarmzeile („Rückmeldung überfällig: X · längste …“) | eine Einheit: Seitenblick; mehrere: Sicht „Aufmerksamkeit“ | bleibt so: beide Ziele tragen jetzt den Knopf |
| Alarmzone, Eingang „Rückmeldung überfällig“, „Öffnen“ | Einheit-Detailseite, dort kein Weg | Sprung in den Seitenblick der Kräfteübersicht (`?einheit=`), eigener Bezugstyp am Server |
| Überblick, Abschnittskarte („n Einh. ohne Rückm.“) | ganze Zeile → Abschnitt | Folgeaufgabe F3 |

## Ansätze

- **A: Dialog an Ort und Stelle (empfohlen).** Zwei Klicks bis gespeichert (Knopf, Speichern), der
  Blick bleibt in der Kräfteübersicht. Nutzt Formular, Offline-Weg und Rechte der Meldungen; neu
  sind nur Vorbelegung und Einstieg.
- **B: Ein Klick „Lage unverändert“ ohne Dialog**, mit Rückgängig im Toast (Rücknahme der
  Meldung). Am schnellsten, aber ein Fehlklick schreibt eine Meldung samt ETB-Eintrag, und wer
  etwas anderes zu melden hat, braucht doch das Formular. Verworfen als Standard; denkbar als
  zweiter Knopf im Dialog später.
- **C: Sprung auf die Meldungen-Seite mit vorbelegtem Formular** (`meldungenPfad({ von })`). Folgt
  der Regel (ein Klick, vorbelegt), verlässt aber die Kräfteübersicht; Ruben wünscht ausdrücklich
  den Inline-Weg. Bleibt als Baustein: die Vorbelegung über die Adresse kommt ohnehin für die
  Alarmzone ohne Kräftefreigabe in Frage (offen, siehe Hinweise).

Für die Regel selbst verworfen: ein Wächter-Test über alle `StatusTag`/`Tag color` (zu viele reine
Zustände, Fehlalarme) und eine Komponente „Hinweis mit Ausweg“ als Pflicht (die Hinweise sind
zu verschieden: Zeile, Chip, Plakette, Alarmzeile).

## Bestandsaufnahme

Gelesen aus dem Code am Stand `80a1f5ea` (alpha), nicht im Browser geprüft. Erreichbarkeit:
**a** Handlung am Hinweis · **b** ein Klick genau an die Stelle · **c** klickbar, aber nur ungefähr ·
**d** kein Weg.

| # | Hinweis | Ort | Heute | Verdikt |
|---|---|---|---|---|
| 1 | „n Sofortmeldung(en) · älteste x min“ | Alarmzeile (Überblick, Lagebild, Großbild) | c: Meldungen-Liste | erfüllt (LLH-2428): b, auf die Betroffenen eingegrenzte Liste (`?nur=`, ADR-0161) |
| 2 | „n Bestätigung(en) überfällig“ | Alarmzeile | c: Meldungen-Liste | erfüllt (LLH-2428): b, auf die Betroffenen eingegrenzte Liste (`?nur=`, ADR-0161) |
| 3 | „n dringend“ | Alarmzeile | c: Meldungen-Liste | erfüllt (LLH-2428): b, auf die Betroffenen eingegrenzte Liste (`?nur=`, ADR-0161) |
| 4 | „n vermisst“ | Alarmzeile | b: Personen, Filter vermisst | erfüllt |
| 5 | „kritisch: A, B +n“ | Alarmzeile | b bei einem Abschnitt, sonst c | erfüllt (LLH-2428): b, auf die Betroffenen eingegrenzte Liste (`?nur=`, ADR-0161) |
| 6 | „Rückmeldung überfällig: X … · längste“ | Alarmzeile | c | **dieser PR** |
| 7 | „Ausfall: X, Y“ | Alarmzeile | b: Seitenblick, dort Status setzbar | erfüllt |
| 8 | „n Aufträge überfällig“ / „n Erinnerungen fällig“ / „n Nachforderungen überfällig“ | Alarmzeile | c: Modulliste ungefiltert | erfüllt (LLH-2428): b, auf die Betroffenen eingegrenzte Liste (`?nur=`, ADR-0161) |
| 9 | „Stand unvollständig: … nicht geladen“ | Alarmzeile | d | reiner Zustand, grau: erfüllt |
| 10 | Alarmzone-Eingänge („Rückmeldung überfällig“, „Auftrag überfällig“, „Ablösung fällig“ …) | Kopf | „Öffnen“ springt je Bezug; Rückmeldung → Einheit-Detail (c) | Rückmeldung **dieser PR**; übrige F2 |
| 11 | „Rückm. überfällig seit x“, „keine Rückm.“, „n Ausfall“ | Überblick, Abschnittskarte | c: Zeile → Abschnitt | F3 |
| 12 | „noch keine Rückmeldung“ | Überblick, Abschnittskarte | c | F3 |
| 13 | Einheitenhinweise („… nicht einsatzbereit“, „… ausgefallen“, „Rückmeldung überfällig, x min“, „Keine Rückmeldung“, „Material: …“) | „Braucht Aufmerksamkeit“, Spalte „Lage“, Seitenblick „Hinweise“ | Paneel b (Seitenblick, Mittel hervorgehoben); im Seitenblick Text | Rückmeldung **dieser PR**; Mittel erfüllt (Zeile darunter hervorgehoben) |
| 14 | Spalte „Rückmeldung“: „überfällig 40 min“, „Keine Rückmeldung“ | Einheitenliste, Seitenblick | d | **dieser PR** |
| 15 | Kennzahlen „n nicht einsatzbereit“, „n ohne Auftrag“; Zulauf „… überfällig“ | Kräfteübersicht | Zulauf c, Rest d | F4 |
| 16 | „· überfällig“ am Auftrag der Einheit | Einheitenliste | b | erfüllt |
| 17–21 | Offene Vorgänge: Bestätigung überfällig, Aufträge überfällig, Nachforderungen überfällig, Erinnerungen fällig, Ablösungen überfällig, „n ohne Schicht“ | Überblick | b: Zeile → Datensatz | erfüllt |
| 22 | Startliste „Einsatz starten“ | Überblick | b: in das Formular | erfüllt (Vorbild) |
| 23 | Ablösung „seit x min überfällig“, Planungswarnungen | Ablösung | a: „Ablösung vollziehen“ | erfüllt |
| 24 | „X ohne Schicht“, Band „n neue Einheiten ohne Schicht“ | Ablösung | a: „Schicht beginnen“ | erfüllt (Vorbild) |
| 25 | Schichtplan-Ampel („unbesetzt“, „Qualifikation fehlt“, „doppelt verplant“ …) | Schichtplan | b: Block öffnet Zuteilung | erfüllt |
| 26 | „Bestätigung überfällig (eskaliert)“ | Meldungskarte | a: „Bestätigen“ | erfüllt |
| 27 | Auftrag überfällig (Kante) | Auftragskarte | a: Vollzug, Quittieren | erfüllt |
| 28 | Nachforderung „überfällig“ | Nachforderungskarte | a: Status an der Karte | erfüllt |
| 29 | Lagebesprechung „jetzt fällig“ / „seit x min überfällig“ | Lagebesprechung | a: Schnellwahl Termin | erfüllt |
| 30 | Funkplan-Lücken (Abschnitte/Einheiten ohne Sprechgruppe, ohne Funkrufname, ohne Telefon, Verbindungen ohne gemeinsame Sprechgruppe, Sprechgruppen ohne Zuordnung, mit nur einem Teilnehmer) | Funkplan | Einheit/Abschnitt c (Datensatz, nicht Feld); Sprechgruppen d | F5 |
| 31 | „Leitstelle: keine Verbindung erfasst“, „Eigene Gegenstelle — nicht erfasst“ | Funkplan | b: Link im Hinweis | erfüllt (Vorbild) |
| 32 | Skizze: „keine Sprechgruppe“, „ohne Zuordnung“ … | Fernmeldeskizze | a/b: „Verbinden mit …“ | erfüllt |
| 33 | Abschnitt „ohne Leiter“ | Einsatzabschnitte | d | F4 |
| 34 | Verpflegung Fehlmenge | Verpflegung | a: „Nachfordern“ vorbelegt | erfüllt (Vorbild) |
| 35 | Material „Desinfektion nötig“ | Material, Seitenblick | d am Etikett | F4 |
| 36 | „Besatzung nicht erfasst“ | Kräftebaum | d | F4 |
| 37 | Bänder: „n Helfer warten auf Bestätigung“ (b), Führungsübernahme (a), „Modulfreigaben nicht geladen“ (a), iOS-Push am Hub gesperrt (d) | Einsatz | iOS-Push d | F6 |
| 38 | Zählerplaketten der Leiste („davon n überfällig“) | Leiste | c: Modul ungefiltert | F6 |

Ausgelassen, weil kein Handlungsbedarf im Sinne der Regel: Prüftexte an Feldern („… fehlt“),
Ladezustände, Verwaltungsbänder (Datenträger, Storno, Live-Verbindung), Druck.

## Folgeaufgaben (in Zunder unter LLH-2254, angelegt 03.12.2026)

- **F1 (LLH-2428) Alarmzeile: Ziele schärfen.** Sofortmeldung, Bestätigung, dringend, kritisch (mehrere),
  überfällige Aufträge/Erinnerungen/Nachforderungen springen auf die gefilterte Liste bzw. bei
  einem Treffer auf den Datensatz.
- **F2 (LLH-2429) Alarmzone: Sprungziele je Eingang prüfen.** Jeder Eingang „Öffnen“ landet dort, wo die
  Handlung geschieht (Server `benachrichtigung/text.rs`, `pfad`). Umgesetzt, Tabelle Art → Ziel in
  `2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md`; Regeln in ADR-0157, ersetzt durch ADR-0175.
- **F3 (LLH-2430) Überblick, Abschnittskarte:** Gründe („keine Rückm.“, „Ausfall“) führen in die Kräfteübersicht,
  eingegrenzt auf den Abschnitt und die Sicht „Aufmerksamkeit“.
- **F4 (LLH-2431) Etiketten an Stammdaten** ohne Weg: Abschnitt „ohne Leiter“, Material „Desinfektion
  nötig“, „Besatzung nicht erfasst“, Kennzahlen „nicht einsatzbereit“/„ohne Auftrag“.
- **F5 (LLH-2432) Funkplan-Lücken:** Sprung auf das Feld statt den Datensatz, Sprechgruppen-Lücken mit Ziel.
- **F6 (LLH-2433) Bänder und Plaketten:** iOS-Push-Band mit Weg, Zählerplaketten auf die gefilterte Sicht.

## Umfang dieses PRs

- Regel in `frontend/AGENTS.md`, Verweis in `docs/leitlinien/bedien-leitlinie-herleitungen.md`
  nicht nötig (Herleitung steht hier).
- Frontend: Dialog „Rückmeldung <Einheit>“ (neue kleine Komponente im Meldebild, nutzt
  `MeldungFormular`), Einstiege Seitenblick (Feld und Hinweis) und Spalte „Rückmeldung“.
- Server: Der Eingang „Rückmeldung überfällig“ bekommt einen eigenen Bezugstyp
  `einheit_rueckmeldung` (Kennung bleibt die Einheit; Muster `lage_uebernahme`: das Ereignis steckt
  im Bezug, `bezug_typ` hat keinen CHECK, also keine Migration). `pfad` führt ihn auf
  `kraefteuebersicht?einheit=<id>`, das öffnet den Seitenblick. Empfängerregel und Leserecht wie beim
  Bezug `einheit`. Ältere Eingänge mit Bezug `einheit` springen weiter auf die Detailseite.
- Kapitel `meldebild` (Abschnitt „Rückmeldung und Frist“ und Seitenblick) beschreibt den Knopf;
  Bild des Seitenblicks im Doku-Bildlauf erneuern.
- Tests: Vitest für Vorbelegung und Einstiege, Rust-Test für das Sprungziel, ein e2e-Fall
  „Rückmeldung erfassen löst ‚Keine Rückmeldung‘“.

## Dem Bauenden überlassen

Name und Ort der Dialogkomponente, wie der Dialog die Rückmeldungen neu lädt (vorhandener
Query-Key), Wortlaut des Kurzgrunds ohne Recht (aus `components/nurAnsicht.ts`).
