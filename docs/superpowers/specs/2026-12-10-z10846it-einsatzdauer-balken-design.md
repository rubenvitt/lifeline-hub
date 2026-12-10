# Ablösung: Dienstzeit je Kraft als Balken gegen den Höchstdienst (LLH-2362)

Zunder: https://zunder.rubeen.dev/#/aufgabe/z10846itubaip9ctyys1bljw
Lösungsweg abgestimmt mit Ruben am 10.12.2026 (Zunder-Rückfrage): Platz Ablösung › Laufend unter
der Liste, Balken = Dienststrecke wie `stufeEin`, Einheiten **und** Personen.
Grundlage: Diagramm-Baukasten (LLH-2359, ADR-0139), Einstufung LLH-730, Skizze E aus LLH-2252.

## Frage, die das Bild beantwortet

„Wer muss als Nächstes raus?“ Die Einstufung „zu lang“ / „Ruhe zu kurz“ gibt es schon als Wort an
Zeilen (Kräfteübersicht „Im Einsatz“, Personal „Einsatzdauer“). Es fehlt der Vergleich aller
Kräfte gegen die eine Grenze: wer liegt knapp darunter, wer schon darüber, wie weit.

## Bild

```
Dienstzeit                                   [ Einheiten | Personen ]
                0 h      4 h      8 h        ¦12 h Höchstdienst
ELW 1           ██████████████████████████████¦███   13 h 10  zu lang
RTW 2           ███████████████████████████   ¦      10 h 45
KTW 4           ██████████████                ¦       5 h 20  Ruhe zu kurz
GW-San          ████████                      ¦       3 h 05
                                    alle 14 zeigen
```

- Je Kraft eine Zeile: links der Name, in der Mitte der Balken ab 0, rechts die Dauer in Mono
  und daneben das Wort der Einstufung (`EINSTUFUNG_WORT`, Rolle Achtung) – über der Grenze ist ohne
  Farbe erkennbar.
- Der Höchstdienst als gestrichelte senkrechte Linie über alle Zeilen, oben beschriftet
  („Höchstdienst 12 h“). Achse ab 0 bis zur vollen Stunde über dem größeren Wert aus Höchstdienst
  und längster Strecke (`wertskala` mit Bezugsgröße), Ticks als Stunden.
- Balken in neutralem Ton; der Teil jenseits der Grenze im Achtung-Ton. Die Bedeutung trägt das
  Wort, die Farbe ist zweiter Kanal.
- Sortiert nach Strecke, längste oben; bei Gleichstand nach Name.
- Ablesung je Zeile (Zeiger, Finger, Pfeil hoch/runter), ein Tab-Stopp: Name, Strecke, „im Dienst
  seit 06:10“, „Höchstwert 12 h“, „noch 1 h 20“ bzw. „1 h 10 drüber“; bei kurzer Ruhe zusätzlich
  „Ruhe davor 2 h, Mindestruhe 8 h“ (Wortlaut aus `einstufungText`).
- Aussage des Bilds für Vorleser: „Dienstzeit von 14 Einheiten gegen Höchstdienst 12 h: 1 zu lang,
  1 Ruhe zu kurz, längste ELW 1 mit 13 h 10.“

## Welche Zahl der Balken zeigt

Die **Dienststrecke**, wie `stufeEin` sie gegen `max_dienst_minuten` vergleicht: vom Beginn der
ersten Periode der laufenden Strecke bis jetzt; eine Lücke trennt nur, wenn sie größer als null und
mindestens die Mindestruhe ist (Trennregel wie `dienststrecken` in
`src/abloesung/schichtplan/pruefung.rs`). Dazu ziehe ich die Streckenrechnung als reine Funktion
`dienststrecke(perioden, grenzwerte, jetztMs)` aus `stufeEin` heraus; `stufeEin` ruft sie auf und
bleibt im Verhalten gleich (bestehende Tests in `zeitachse.test.ts` bleiben unverändert grün).
Neuer Test: zwei Perioden mit kurzer Lücke, bei denen laufende Periode < Grenze < Strecke – der
Balken reicht über die Grenze, das Wort ist „zu lang“.

## Platz

Ablösung, Ansicht „Laufend“, als Paneel **unter** der Liste der laufenden Schichten, auf breitem
und schmalem Schirm. Darüber stünde es vor der dringlichsten Karte und schöbe sie mit jeder Kraft
weg (LFH-647/660); in der Segmentzeile ist bei 390 px kein Platz für eine eigene Ansicht.

## Einheiten und Personen

- Umschalter „Einheiten | Personen“ im Kopf des Paneels (`Segmentleiste`), Wahl in der Adresse
  (`?dienstzeit=personen`, Vorgabe Einheiten, `useAdressWert`; Regel „Ansicht und Filter gehören in
  die Adresse“).
- **Einheiten:** Perioden `…/units/timeline` (der Abruf der Seite), Grenzwerte
  `…/units/timeline/limits`, Namen aus der Einheitenliste der Seite. Aufgelöste Einheiten fehlen
  wie in `buildEinstufungen`.
- **Personen:** Perioden `…/personnel/timeline`, Grenzwerte `…/personnel/timeline/limits`, Namen aus
  `listeEinsatzPersonal`; nur abgerufen, wenn „Personen“ gewählt ist.
- Eine Zeile bekommt nur, wer eine offene Periode hat (im Dienst ist). Wer entlassen oder abgelöst
  ist, fehlt.
- Ohne Freigabe des Moduls steht sein Segment gesperrt mit Grund (Muster „Ohne Schicht“); ohne
  beide Module fehlt das Paneel.
- Zustände: lädt / Quelle nicht lesbar mit Grund (`PaneelZustand`), keine Kraft im Dienst
  („Keine Einheit im Dienst“ bzw. „Keine Person im Dienst“). Nie eine erfundene 0.

## Länge

Die ersten **10** Zeilen (die längsten), darunter „alle 14 zeigen“ bzw. „weniger zeigen“. Der
Aufklappzustand bleibt lokal (Ausnahme der Adress-Regel). Bei vielen Personen bliebe das Bild sonst
mehrere Bildschirme lang, und die Frage betrifft die oberen Zeilen.

## Umsetzung

- `kraefte/zeitachse.ts`: `dienststrecke()` herausziehen, `stufeEin` darauf.
- `abloesung/dienstzeitKern.ts` (rein, Vitest): Zeilen aus Perioden, Namen und Grenzwerten
  (Strecke, Einstufung, Rest bzw. Überschreitung), Sortierung, Kürzung, Aussage, Ablesung.
- `abloesung/DienstzeitPaneel.tsx`: Paneel mit Umschalter, darin `Diagramm` mit
  `richtung="senkrecht"`, `zeileAn`, `Ablesungsband`, `Grundlinie`; die senkrechte Grenzlinie
  lokal (der Baukasten hat nur die waagerechte `Bezugslinie`; sie wandert in den Baukasten, sobald
  ein zweites Diagramm sie braucht). Layout der Spalten wie `Wasserfall` (Name | Bild | Dauer).
- `pages/AbloesungPage.tsx`: Paneel unter der Liste in „Laufend“, Grenzwerte und Personen-Abrufe
  mit denselben Query-Keys wie Kräfteübersicht und Personal (`kraefteZeitachseGrenzwerte`,
  `kraefteZeitachsePersonal`), damit die Live-Ereignisse sie mit auffrischen. Die Uhr der Seite
  (`useUhr`, 30 s) lässt die Balken ohne Abruf mitlaufen.
- Regeln: `frontend/src/kraefte/AGENTS.md`, Absatz „Einstufung“ (neuer Anzeigeort; Strecke über
  `dienststrecke`) und Absatz „Ablösung“ (das Paneel).
- Doku: Kapitel Ablösung um einen Absatz und ein Bild ergänzen.
- Kein Server-Code, keine Migration, kein neuer Endpunkt.

## Bewusst nicht

- Keine Einstufung in Modulzähler, Alarmzeile oder Toast (Alarmbudget wie bisher).
- Kein Sprung je Zeile in dieser Aufgabe (Name bleibt Text); die Schicht-Karte steht darüber.
- Keine Personen in Einheiten zusammengefasst; jede Ansicht für sich.
