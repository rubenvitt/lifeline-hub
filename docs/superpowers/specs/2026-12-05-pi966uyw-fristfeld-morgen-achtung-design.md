# Fristfeld: knapp vergangene Uhrzeit bleibt morgen, aber in Achtung (LLH-2469)

Zunder: https://zunder.rubeen.dev/#/aufgabe/pi966uyw6krbmakl8cuzt3wd · Spiegelfall zu LLH-2426
(`2026-12-04-mh8rtuql-zeiteingabe-gestern-pruefen-design.md`, „Folgeaufgaben“).

## Absicht

Ein Fristfeld (`art="frist"`: Wiedervorlage, Erinnerung, Termin, Frist, Ende einer Gültigkeit)
legt eine Uhrzeit ohne Tag, die heute schon vorbei ist, auf morgen: „1810“ um 18:20 wird morgen
18:10, und das Feld sagt nur leise „morgen“. Wer sich um ein paar Minuten vertippt oder die Uhr
falsch im Kopf hat, setzt die Frist fast 24 Stunden zu spät, und eine Wiedervorlage kommt einen
Tag zu spät. Das soll nicht still geschehen.

## Ziele, Nicht-Ziele, Anti-Ziele

- **Ziel:** Im Fenster von LLH-2426 (Uhrzeit heute höchstens 60 min vorbei) nennt das Feld den
  Abstand der Frist in Achtung, damit der Sprung auf morgen auffällt.
- **Nicht-Ziel:** die Deutung ändern. „Morgen“ bleibt richtig, wer morgen meint, tut nichts.
- **Nicht-Ziel:** Rückfrage im Formular (`useUngewoehnlich`), Sperre, Hinweis für ein volles Datum
  in der Vergangenheit, für relative Eingaben, Kalender, Schnellwahl oder das Ende eines Zeitraums
  (`bezug`).
- **Anti-Ziel:** eine Frist in der Vergangenheit erzeugen. Der Server lehnt sie bei Gerätekopplung
  (`src/geraet/repo.rs`) und Anbindungen (`src/routes/anbindungen.rs`, `gueltig_bis`) ab;
  Wiedervorlage und Erinnerung wären sofort fällig, ein Lagebesprechungstermin sofort überfällig,
  eine Verwahrungsfrist sperrte den Einsatz sofort.

## Ansätze

- **A — Spiegel zu LLH-2426:** bis 60 min zurück bleibt heute, das Feld nennt „vor 10 min“ in
  Achtung. Verworfen: erzeugt genau die Fristen, die Server und Fachlogik danach ablehnen oder
  sofort auslösen.
- **B — nichts ändern**, Aufgabe mit Begründung schließen. Verworfen: das Risiko „einen Tag zu
  spät“ bleibt, „morgen“ steht in derselben Farbe wie jede harmlose Deutung.
- **C — morgen, aber in Achtung (gewählt am 05.12.2026):** Deutung unverändert, im 60-min-Fenster
  wird der Hinweis zur Achtung mit Abstand.

## Entwurf

1. **Parser** (`anzeige/zeitParser.ts`): Eine Fristdeutung trägt `knappVorbei: true`, wenn der
   Kandidat, wie getippt (heute, im laufenden Monat bzw. im laufenden Jahr), falsch herum lag,
   aber höchstens `FENSTER_MIN` (60) min vor jetzt, und der Parser ihn deshalb nach vorn gelegt
   hat. Gegenstück zu `knappVoraus`, dasselbe Fenster, dieselbe Uhrentoleranz (bis 5 min zurück
   bleibt wie bisher heute, ohne Hinweis). Gilt für Uhrzeit allein („1810“), Tag und Uhrzeit ohne
   Monat („051810“ am 5. → nächster Monat) und Datum-Zeit-Gruppe ohne Jahr. Nicht mit `bezug`.
2. **Feld** (`anzeige/ZeitpunktEingabe.tsx`): Beim Tippen steht
   „= 061810dez26 · morgen · in 23 h 50 min“ (Abstand über `relativ(…, 'in')`, mit Tagen ab 24 h)
   in Achtung, `ungewoehnlich: true` am `ZeitHinweis`. Nach der Übernahme bleibt am geltenden Wert
   „morgen · in 23 h 50 min“ in Achtung, solange er der aus dieser Eingabe ist; ein anderer Wert
   (getippt, Kalender, von außen) oder ein neues Einhängen nimmt den Hinweis weg, dann gilt wieder
   der leise Tag. Über `onHinweis` reist `ungewoehnlich` wie bei LLH-2426 mit.
3. **Regel** in `frontend/AGENTS.md`, Punkt „Knapp voraus bleibt heute“: der Satz „Fristfelder und
   Felder ohne Art deuten wie bisher“ wird durch die Fristregel ersetzt.
4. **Anwenderkapitel** „Wie Zeitfelder Zeiten lesen“ (`docs/anwender/kapitel/einsatz-oberflaeche.md`):
   ein Absatz zum Fristfeld.
5. **Tests:** `zeitParser.test.ts` (Fenster, Grenze 60/61 min, Toleranz 5 min, Tag ohne Monat,
   Ereignis- und artlose Felder unberührt, `bezug` unberührt), `ZeitpunktEingabe.test.tsx`
   (Achtung beim Tippen und am geltenden Wert, verschwindet bei anderem Wert).

## Dem Bauenden überlassen

Name und Form des Merkers im Feld (Zustand mit dem Zeitpunkt der Übernahme o. Ä.), genaue
Testfälle.
