# LLH-2546 · Kräfteverlauf im Einsatzbericht, Entwurf

Stand 19.12.2026, zur Freigabe durch Ruben. Zunder: https://zunder.rubeen.dev/#/aufgabe/w115aoegw5u9js4ese072n5a

## Ziel

Der Einsatzbericht zeigt, wie viele Kräfte über den ganzen Einsatz im Einsatz waren (je Stunde ablesbar)
und wann jede Einheit kam und ging. Die Zahlen sind dieselben wie in der Darstellung „Verlauf“ der
Kräfteübersicht (LLH-2297) und der Kräfte-Zeitachse. Kein Backend, keine neue Quelle.

## Ansätze

- **Eigener Block „Kräfteverlauf“** direkt nach „Kräfte“, im Standardumfang, abwählbar, nicht im
  Kurzbericht (Empfehlung, Frage 1). Der Block ist lang (Bild und zwei Tabellen); als eigener Block bleibt
  „Kräfte“ die knappe Zusammenfassung und der Kurzbericht für den Auftraggeber kurz.
- Abschnitt „Verlauf“ im Block „Kräfte“: steht dann auch im Kurzbericht und lässt sich nicht abwählen.
- Anlage „Anlage Kräfteverlauf“ (nicht im Standardumfang): dann zeigt ein Standardbericht den Verlauf
  nicht, das Akzeptanzkriterium gälte nur mit Zuwahl.

## Vorschlag

### Inhalt des Blocks (Druckreihenfolge)

1. **Zeilen** wie in „Kräfte“: Zeitraum (erste Alarmierung bis Abschluss, beim laufenden Einsatz bis
   Stand), Höchststand mit Uhrzeit („58 um 13:30“), Einheiten insgesamt.
2. **Bild** (Frage 2): das Diagramm der Darstellung „Verlauf“, ohne Ablesung. Oben die Stärke als
   Stufenlinie, „vor Ort“ hell darunter, je Einheit eine Zeile mit Balken „alarmiert“/„vor Ort“ und dem
   Ende („abgelöst 13:30“, „entlassen 15:30“). Legende darunter. Ein SVG bricht auf Papier nicht um;
   deshalb teilt sich das Bild bei vielen Einheiten in Stücke zu höchstens 20 Zeilen, jedes mit eigener
   Stundenleiste; nur das erste trägt die Stärke.
3. **Tabelle „Stärke je Stunde“** (Frage 3): Spalten Zeit, Stärke, vor Ort, alarmiert, Einheiten. Zeilen:
   Beginn, jede volle Stunde, Ende, dieselben Stellen wie die Ablesung am Bildschirm.
4. **Tabelle „Kommen und Gehen der Einheiten“**: Zeit, Einheit, Ereignis als Hauptwort wie die
   Kräfte-Zeitachse (Alarmierung, Eintreffen, Ablösung, Entlassung), Personen (+/−), Stärke danach. Älteste oben (Papier liest chronologisch; der
   Bildschirm zeigt neueste oben). Aufgelöste Einheiten mit „(aufgelöst)“.

Lange Tabellen bekommen wie die anderen Blöcke den Deckel (LFH-1124); kurze wandern in Firefox ganz.

### Rechnung

Nur über den Kern `kraefte/verlauf/verlaufKern.ts` (`bildeVerlauf`, `staerkeAn`, `hoechststand`,
`einheitenAn`, `ablesestellen`, `verlaufFenster`). Ende des Fensters wie die Helferstunden: Abschluss,
höchstens Stand (`bisMs` der Verdichtung). Daraus folgt die Übereinstimmung mit „Verlauf“ und Zeitachse;
ein Test rechnet für dieselben Testdaten beide Wege und vergleicht.

Unterschied zum Bildschirm: Der Bericht kennt auch die aufgelösten Einheiten (Quelle
`einheitenAufgeloest`) und nennt sie mit Namen statt „Einheit 12“.

Keine Zeile „Einzelkräfte“: Personen ohne Einheit zählen in der Stärke, eine eigene Zeile lässt sich nach
der Entlassung nicht zurückrechnen (wie LLH-2297).

### Quellen und Rechte

Der Block schöpft aus `einheiten`, `einheitenAufgeloest`, `einheitenPerioden` (Modul Einheiten) und
`personalPerioden` (Modul Personal). Es gilt „vollständig oder gar nicht“ wie für jeden Block: fehlt das
Recht an einem der Module, steht der Block mit „– kein Zugriff: …“ in der Auswahlleiste und lässt sich
abwählen. Ist ein Modul im Einsatz ausgeblendet, steht „In diesem Einsatz nicht genutzt“; ohne Personal
steht das Bild ohne Stärke (wie am Bildschirm) und die Stundentabelle entfällt mit Vermerk.

### Sonderfälle

- Keine Periode erfasst: Vermerk „keine Zeitachse erfasst“, kein Bild, keine Tabellen.
- Laufender Einsatz: Fenster endet am Stand, Bild ohne Jetzt-Linie, Kopf trägt schon „Vorläufig“.
- Einsatzakte: übernimmt den Block automatisch (sie druckt den Bericht in vollem Umfang).

### Auf Papier

- Breite: das Bild misst seine Spalte; vor dem Druck auf die Seitenbreite (A4 hoch, ~680 px). Nachweis
  mit ausgelöstem `beforeprint` in Chromium, Firefox und WebKit (Spec in `DRUCK_SPECS`), dazu ein
  Chromium-PDF.
- Farben aus den Rollen wie die Bilanz im Block „Kräfte“; Schwarzweiß-Druck bleibt lesbar (Linie satt,
  „vor Ort“ als Fläche, „alarmiert“ als Kontur).

### Doku

Kapitel „Einsatz abschließen und Einsatzbericht“: Block „Kräfteverlauf“ in der Aufzählung, ein Absatz
dazu, Bild des Blocks; Hilfe und Website folgen über die Kapitelquelle.

## Nicht in diesem Schritt

- Kräfteverlauf als CSV-Export.
- Personen einzeln in der Ereignistabelle (Besatzungswechsel).

## Fragen

1. Platz: eigener Block „Kräfteverlauf“ im Standardumfang (Empfehlung), Abschnitt im Block „Kräfte“
   oder Anlage?
2. Bild auf Papier: Stärke und Zeile je Einheit wie am Bildschirm, in Stücken zu 20 Einheiten
   (Empfehlung), nur die Stärkelinie, oder kein Bild?
3. Stundentabelle: jede volle Stunde (Empfehlung) oder Stunden ohne Änderung zusammengefasst
   („02:00–06:00“)?

## Nachtrag Umsetzung (19.12.2026)

- Das Bild ist im Bericht auf die Papierbreite gedeckelt (`DRUCK_BILD_BREITE`, 680 px = A4 hoch bei
  15 mm Rand). Grund: Diagramme messen ihre Breite am Bildschirm, das Drucklayout misst nicht neu;
  ungedeckelt schnitt das Blatt die rechte Spalte („im Einsatz“) ab. Zusätzlich schrumpft
  `druck.css` jedes Diagramm in einer Druckwurzel auf die Blattbreite (`max-width: 100%`), statt
  es abzuschneiden.
- Das Bild zieht in einen eigenen Baustein `kraefte/verlauf/VerlaufBild.tsx` (mit Legende), den
  die Darstellung „Verlauf“ und der Bericht teilen.
