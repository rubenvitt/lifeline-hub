# LLH-2426 Uhrzeit knapp voraus bleibt heute — Design

Stand 04.12.2026, Route `entwurf` (E1: Entscheidung zwischen drei Deutungen, E2: Regeländerung in
`frontend/AGENTS.md`, „Zeiteingabe ist ein Textfeld“). Nachzug aus LLH-2276 („Drei Sorten
Grenze“). Freigegeben von Ruben am 04.12.2026 (Weg A, Fenster 60 min und die vier eigenen
Entscheidungen). Zunder: https://zunder.rubeen.dev/#/aufgabe/mh8rtuqlyibivxelqz3xb12i

## Ausgangslage

Ein Ereignisfeld (`art="ereignis"`, rund 25 Stellen, dazu `/zeit` im ETB) legt eine Uhrzeit ohne
Tag, die mehr als 5 min voraus liegt, auf gestern und nennt grau „gestern“
(`anzeige/zeitParser.ts:ausUhrzeit`). „2350“ um 00:20 ist damit richtig der Vorabend. „1830“ um
18:20 wird aber zu gestern 18:30, fast einen Tag zu früh, obwohl fast immer heute gemeint ist: ein
Tippfehler oder etwas Angekündigtes.

Was die Bestandsaufnahme dazu zeigt:

- **Im ETB** ist das Verschieben nicht ganz still: Die Fußzeile nennt „Nachtrag · Ereignis vor
  23 h 50 min“ in Achtung, der Knopf heißt „Erfassen als 03.12. 18:30“. Eine Rückfrage gibt es
  nicht. In allen anderen Formularen steht nur das graue „gestern“.
- **Die Zukunfts-Rückfrage aus LLH-2276 löst mit einer bloßen Uhrzeit nie aus**, weil die Uhrzeit
  vorher auf gestern fällt. Der Test dort tippt deshalb ein volles Datum
  (`Schnellerfassung.test.tsx`, „Mit vollem Tag“).
- **Tag mit Uhrzeit trifft es härter:** „041830“ am 4. um 18:20 fällt auf den 4. des **Vormonats**
  (`ausTeilDatum`), „041830dez“ sogar auf den 4.12. des **Vorjahrs**, beide ohne jeden Hinweis,
  weil „gestern“ nur den Vortag nennt (am Parser nachgemessen, 04.12.2026).
- **Ein Feld mit harter Grenze** (`keineZukunftstage`) sperrt nur Tage nach heute: „1830“ um 18:20
  fällt auch dort auf gestern, „+30“ nimmt es an.

## Ziel

Eine Uhrzeit, die nur knapp voraus liegt, wird nicht mehr still um einen Tag (oder Monat)
zurückverlegt. Sie gilt heute, und die App behandelt sie als das, was sie ist: eine Zeit in der
Zukunft. Im ETB greift dafür die vorhandene Rückfrage, an den übrigen Ereignisfeldern ein Hinweis
in Achtung, an Feldern mit harter Grenze der Grund am Feld.

**Nicht Teil:** Fristfelder („1810“ um 18:20 fällt weiter auf morgen), die Rückfrage mit „Trotzdem
speichern“ in den übrigen Formularen, der Kalender als Eingabeweg, die Grenzen des Servers.

**Darf nicht passieren:** „2350“ kurz nach Mitternacht und „2215“ am Morgen danach fallen nicht
mehr auf gestern; ein Feld mit harter Grenze nimmt eine Zukunftszeit an.

## Ansätze

| Weg | Was geschieht mit „1830“ um 18:20 | Bewertung |
| --- | --- | --- |
| **A — heute, mit Zukunfts-Rückfrage** (gewählt, Ruben 04.12.2026) | Wert ist heute 18:30; das ETB fragt wie bei jeder Zukunftszeit einmal nach. Gestern nur noch mit Tag („031830“). | Der Wert trifft, was fast immer gemeint ist. Die Rückfrage gibt es schon; sie wird erst dadurch mit einer bloßen Uhrzeit erreichbar. |
| B — gestern, aber mit Rückfrage | Wert bleibt gestern 18:30; Hinweis „gestern · vor 23 h 50 min“ in Achtung, einmal bestätigen. | Fragt nach dem unwahrscheinlichen Wert. Wer heute meint, muss den Tag tippen und bekommt danach noch die Zukunfts-Rückfrage: zwei Hürden. Braucht eine zweite Sorte Rückfrage neben der für die Zukunft. |
| C — so lassen | Wie heute. | Einfachste Regel, im ETB warnt der Nachtrag-Hinweis. In allen anderen Formularen bleibt der Fehler fast unsichtbar und beträgt einen Tag. |

Verworfen ohne Vorlage: die Eingabe im Fenster als mehrdeutig ablehnen („Tag angeben“). Das wäre
ein Verbot, wo die Regel „einmal nachfragen, nie verbieten“ gilt.

## Regel

Neu in `frontend/AGENTS.md`, „Zeiteingabe ist ein Textfeld“; das Szenario der eingefrorenen Spec
`zeiteingabe`, „Richtung nach Feldart“ („MUST im Ereignisfeld auf den Vortag fallen, wenn sie heute
noch bevorsteht“), ist damit für das Fenster überholt und wird dort so vermerkt.

1. **Fenster 60 min.** Eine Uhrzeit ohne Tag, die in einem Ereignisfeld mehr als 5 min und
   höchstens 60 min nach jetzt (Serveruhr) liegt, gilt **heute**. Liegt sie weiter voraus, fällt
   sie wie bisher auf gestern, und das Feld nennt „gestern“. Bis 5 min voraus bleibt es wie heute.
2. **Dasselbe Fenster für eine Angabe mit Tag** ohne Monat oder Jahr („041830“, „041830dez“,
   „4.12. 1830“): liegt sie höchstens 60 min voraus, gilt sie wie getippt und fällt nicht in den
   Vormonat bzw. das Vorjahr.
3. **Die Zukunft steht am Feld.** Liegt die Deutung oder der geltende Wert eines Ereignisfelds mehr
   als 60 s nach jetzt (`zukunftGrund`), nennt das Feld das in Achtung, neben der Eingabe in der
   Kurzform der Dauern: beim Tippen „= 041830dez26 · in 10 min“, danach „in 10 min“. Das gilt für
   jeden Weg, auf dem der Wert entstand („1830“, „+10“, volles Datum, Kalender). Nennt der
   Aufrufer die Zukunft am geltenden Wert schon selbst (ETB-Fußzeile, Einsatzleiter „seit“), nennt
   das Feld sie dort nicht noch einmal.
4. **Felder mit harter Grenze** (`keineZukunftstage`: Kräfte-Zeitachse, Übergabe, Maßnahme
   „Durchgeführt“, Betreuung) übernehmen eine getippte Zeit, die mehr als 5 min voraus liegt,
   nicht: Grund „liegt in der Zukunft“ am Feld, wie bei jedem Tag nach heute. Das ist die Sorte
   Sperre; der Server lehnt dort ohnehin ab oder kappt.
5. **Fristfelder bleiben**, wie sie sind.

### Was die Person sieht

```
18:20 · ETB, Feld Zeit: 1830 ⏎
vorher:  Zeit = 031830dez26 · gestern                (grau)
         Nachtrag · Ereignis vor 23 h 50 min         → [Erfassen als 03.12. 18:30]
neu:     Zeit = 041830dez26 · in 10 min              (Achtung)
         Zeit liegt 10 min in der Zukunft            → [Erfassen als 18:30] → [Trotzdem erfassen als 18:30]

18:20 · Meldung, Feld Eingang: 1830
vorher:  [1830    ] = 031830dez26 · gestern          (grau)
neu:     [1830    ] = 041830dez26 · in 10 min        (Achtung); nach der Übernahme „in 10 min“

18:20 · Kräfte-Zeitachse, Feld Zeitpunkt: 1830
vorher:  = 031830dez26 · gestern                     (grau), wird gespeichert
neu:     liegt in der Zukunft                        (rot), wird nicht übernommen

00:20 · jedes Ereignisfeld: 2350  →  unverändert gestern 23:50, „gestern“
18:20 · jedes Ereignisfeld: 1930  →  unverändert gestern 19:30 (70 min voraus), „gestern“
```

## Umsetzung

- **`anzeige/zeitParser.ts`**: ein Fenster `FENSTER_MIN = 60` neben `TOLERANZ_MIN`. `ausUhrzeit`
  und `ausTeilDatum` lassen einen Kandidaten stehen, der in einem Ereignisfeld falsch herum, aber
  höchstens 60 min voraus liegt. `falschHerum` selbst bleibt bei 5 min: die Wahl in der doppelten
  Stunde (`zeitpunktAm`, LLH-1471) und die Lücke der Vorstellung (LLH-1472) hängen daran und
  ändern sich nicht. `deuteZeit` lehnt mit `keineZukunftstage` jede Deutung ab, die mehr als
  `TOLERANZ_MIN` nach jetzt liegt (`GRUND.zukunft`).
- **`anzeige/ZeitpunktEingabe.tsx`**: der Hinweis kennt die Zukunft als eigene Sorte (Achtung,
  `data-ungewoehnlich`), beim Tippen an der Deutung, sonst am geltenden Wert; er geht dem Wort
  „morgen“ vor. Über `onHinweis` reist die Sorte mit, damit der Aufrufer sie in Achtung zeigt.
- **ETB**: kein neuer Ablauf. `/zeit 1830` und das Feld Zeit liefern jetzt heute 18:30, die
  vorhandene Rückfrage (`useUngewoehnlich`, `zukunftsVerstoss`) greift. Die Fußzeile zeigt die
  Deutung beim Tippen in Achtung, wenn sie in der Zukunft liegt.
- **Einsatzleiter „seit“** (`InlineAngabe ungewoehnlich`): behält seinen Hinweis; das Feld nennt
  die Zukunft am geltenden Wert dort nicht doppelt.
- **„vermisst seit“** (`personen/Personendaten.tsx`, `personen/LagedatenFelder.tsx`; in der
  Umsetzung gefunden): Ereignisfeld ohne `keineZukunftstage`, aber mit eigener Sperre ab 5 min
  („liegt in der Zukunft“, der Server lehnt ab). „1830“ um 18:20 fiel dort bisher still auf gestern
  und ging durch; jetzt trifft es die Sperre. Das Feld nennt die Zukunft am geltenden Wert dort
  ebenfalls nicht doppelt (`ohneZukunftHinweis`).
- **Design System** neu erzeugen (`pnpm -C frontend design-system`): `ZeitpunktEingabe` ist ein
  vorgestellter Baustein, und der Regelabschnitt ändert sich. Nach dem Merge neu veröffentlichen.

## Doku

- `docs/anwender/kapitel/einsatz-oberflaeche.md`, „Wie Zeitfelder Zeiten lesen“: das Fenster, der
  Hinweis „in 10 min“ und der Weg für gestern („031830“). (Die Aufgabe nennt „Zeiten und Kürzel“;
  die Leseregeln der Zeitfelder stehen in diesem Kapitel.)
- `docs/anwender/kapitel/einsatztagebuch.md`: die Zukunfts-Rückfrage greift auch bei einer bloßen
  Uhrzeit knapp voraus.
- Kapitel mit einem Feld harter Grenze nur, wo sie das Verschieben auf gestern beschreiben.

## Tests

- `zeitParser.test.ts`: „1830“ um 18:20 ist heute, ohne Hinweis „gestern“; Grenzen bei 5, 60 und
  61 min; „2350“ um 00:20 bleibt gestern; „041830“ am 4. um 18:20 ist heute, nicht der Vormonat;
  mit `keineZukunftstage` Grund „liegt in der Zukunft“ für „1830“ und „+30“; Fristfeld unverändert;
  doppelte Stunde und Lücke unverändert (Bestand bleibt grün).
- `ZeitpunktEingabe.test.tsx`: Hinweis „in 10 min“ in Achtung beim Tippen und am geltenden Wert,
  `onHinweis` meldet die Sorte, kein Hinweis für Fristfelder und Felder ohne Art.
- `Schnellerfassung.test.tsx` / `schnellerfassungModell.test.ts`: `/zeit 1830` um 18:20 und die
  Eingabe im Feld Zeit führen zur Rückfrage („Zeit liegt 10 min in der Zukunft“, zweites
  „Erfassen“ sendet). Der bestehende Test mit vollem Datum bleibt: 18:30 liegt dort mehr als
  60 min voraus.
- Bilder: ETB-Fußzeile, ein Formularfeld (Meldung Eingang), Kräfte-Zeitachse mit Grund; je vorher
  und nachher.

## Eigene Entscheidungen (abgenickt 04.12.2026)

1. Das Fenster gilt auch für Tag mit Uhrzeit ohne Monat oder Jahr (Regel 2); sonst fiele „041830“
   weiter still in den Vormonat.
2. Felder mit harter Grenze lehnen jede getippte Zeit ab, die mehr als 5 min voraus liegt, nicht
   nur die bloße Uhrzeit im Fenster (Regel 4). Sonst nähme das Feld „+30“ an, zeigte „in 30 min“,
   und erst der Server lehnte ab.
3. Am Feld steht die Kurzform „in 10 min“ statt „liegt 10 min in der Zukunft“: der Hinweis steht
   neben der Eingabe, und der lange Satz verdrängte in schmalen Feldern den getippten Text. Der
   volle Satz bleibt, wo Platz ist (ETB-Fußzeile, `UngewoehnlichHinweis`).
4. Genau 60 min voraus zählt noch als knapp; die 5 min Uhrentoleranz darunter bleiben.

## Folgeaufgaben (angelegt 04.12.2026)

- LLH-2468: Rückfrage „Trotzdem speichern“ für eine Ereigniszeit in der Zukunft in den übrigen Formularen
  (Meldung, Auftrag, Alarmzeit, Lagebericht, Infotelefon, Lagebesprechung, Verpflegung, Ablösung,
  Skizze): je Formular `useUngewoehnlich`, wie in LLH-2276 an drei Stellen.
- LLH-2469: Spiegelfall im Fristfeld prüfen: „1810“ um 18:20 fällt still auf morgen.
