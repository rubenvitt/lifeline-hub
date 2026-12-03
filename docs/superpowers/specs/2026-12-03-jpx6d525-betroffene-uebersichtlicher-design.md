# LLH-2420 · Betroffene übersichtlicher — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/jpx6d52522vzor2loqbfq3p2 (Epic LLH-2254, aus LLH-2280)

Mockups vorher/nachher: `docs/design/2026-12-03-betroffene/entwurf.html`
(veröffentlicht: https://claude.ai/artifact/7FkENwByLepkZUpJGdoL1d). Bilder „vorher“ aus
`/mnt/project-files/LLH-2280/bilder/` (Präfix `btr-`).

## Freigabe

Ruben hat den Entwurf am 03.12.2026 in Zunder freigegeben, alle sechs Entscheidungen bestätigt,
dazu: **Raster A „Bahnen“**, **Kurzeingabe entfällt am Handy und in den Touch-Stufen**.

## Ziel

Die Betroffenen sollen am Fükw, am Tablet und am Handy schneller lesbar sein: weniger Kopf vor der
ersten Person, ein lesbares Sichtungsraster, die wichtigen Spalten ohne Querrollen, eine ruhige
Personenseite und ein Erfassungsweg je Kontext. Keine neue Fachlichkeit, keine Backend-Änderung,
keine neue Farbe.

## Die Stellen und ihre Auflösung

### B1 · Viel Kopf vor der ersten Person

Heute: sieben Knöpfe in zwei Zeilen, darunter das Band der Kurzeingabe, dann Statusfilter, Suche,
„Spalten“. Erste Person bei ~420 px, am Fükw neun Zeilen im Bild.

Entwurf:

- **Kopf in einer Zeile:** Titel und Meta, Ansicht (Zeilen · Sichtungsraster · Karte), rechts
  „Betroffene erfassen“ (primär), „Vermisst melden“ und ⋮. Hinter ⋮: Versorgt und entlassen,
  Druckansicht, CSV exportieren, PASS-Liste, Listenzugriffe.
- Dafür bekommt `EinsatzSeite` an `weitere` einen Schalter `gebuendelt` (immer hinter ⋮, auch in
  `kompakt` ab `md`). Die allgemeine Regel (ab `md` in `kompakt` je Nebenweg ein Knopf) bleibt für
  die übrigen Seiten; die Betroffenen haben mit fünf Nebenwegen den vollsten Kopf.
- **Werkzeugzeile:** Statusreiter mit Zahl je Reiter, Suche, „Spalten“ in einer Zeile (wie heute ab
  `md`), darüber kein eigenes Band mehr (Kurzeingabe siehe B5).
- Ergebnis am Fükw: erste Person bei ~250 px, 14 statt 9 Zeilen im Bild.

### B2 · Sichtungsraster unlesbar

Heute: sieben Spalten zu ~140 px, darin Sichtungswahl, Kennung und Name nebeneinander („R-“/„009“,
„Mu…“).

Entwurf, zwei Varianten (Mockup zeigt beide):

- **A · Bahnen (empfohlen):** eine waagrechte Bahn je Kategorie in der Folge
  `SICHTUNGSBILD_REIHE`, links der Bahnkopf in der Sichtungsfläche (Kürzel, Wort, Zahl), rechts die
  Karten mit fester Mindestbreite 232 px, die in der Bahn umbrechen. Leere Kategorien bleiben als
  schmale Zeile stehen (Folge vollständig, Spec `sichtungsboard`). Dieselbe Form an jeder Breite: am
  Fükw vier Karten je Zeile, am Tablet drei, am Handy eine; das Einklappen unter `lg` entfällt
  oder bleibt nur für leere Bahnen.
- **B · Spalten bleiben:** Board wie heute, aber im Raster ohne Seitenleiste (die Spaltenköpfe
  zählen schon) und leere Spalten als senkrechter Streifen von 40 px. Karte wie bei A. Bei fünf
  belegten Kategorien ~220 px je Spalte am Fükw, ~190 px am Tablet; wird mit jeder belegten
  Kategorie schmaler.
- **Karte (beide):** oben Kennung (Mono, Link) und rechts die Sichtungsmarke als Auslöser der
  Nachsichtung (`ZeilenSichtung`), darunter der Name ganz (zwei Zeilen erlaubt) mit Alter und
  Geschlecht, dann „Zustand / Verdacht“ einzeilig, dann „gesichtet vor …“ und Aufenthalt bzw.
  „Verbleib offen“, Transportpriorität und Kontamination wie heute als Marke. Kennung und Name
  bleiben das Klickziel zur Detailseite.

### B3 · Wichtige Spalten außer Sicht

Heute: Nr., Person, Sichtung, Zustand, Status im Bild; Fundort, Verbleib, Transport, Zeit nur mit
Querrollen. Gelber Zeilengrund für „Verbleib offen“ ohne Erklärung.

Entwurf:

- **Spaltenvorgabe je Reiter** (über „Spalten“ je Reiter änderbar und gemerkt):
  - Alle, Betroffen: Nr. · Person · Sichtung · Zustand / Verdacht · Verbleib · Zeit
  - Erfasst: Nr. · Person · Sichtung („Sichten“) · Fundort · Zeit
  - Vermisst: Nr. · Person · Fundort · Vermerk · Zeit
  - Verstorben: Nr. · Person · Fundort · Verbleib · Zeit
- **Spalte „Status“** ist nicht mehr in der Vorgabe. Ein Status ungleich „betroffen“ (erfasst,
  vermisst, verstorben) steht als neutrale Marke am Namen; der Filter bleibt.
- **Zustand** einzeilig mit Auslassung (ganz in Seitenblick und Titel). **Verbleib** nennt die
  Stelle; leer steht die Marke „offen“ (Rolle `achtung`), ein Tipp auf die Zelle erfasst den
  Verbleib wie heute (LLH-1130).
- **Gelber Zeilengrund entfällt**, ebenso „Verbleib offen“ unter dem Namen: die Spalte sagt es,
  die Seitenleiste zählt es („Verbleib offen 4“, „Nur Lücken zeigen“). Unter `md` (Karten) bleibt
  „Verbleib offen“ als Zeile der Karte.

### B4 · Personenseite: drei Aktionsstile, viel Leere

Heute: blaue Wortverweise („Anlass festlegen“), graue Rahmenknöpfe („Maßnahme erfassen“), roter
„Austragen“ nebeneinander; rechts hohe Kästen mit „keine“.

Entwurf:

- **Ein Aktionsstil im Patientenkopf:** jede Handlung ist ein Textknopf in Bedienfarbe (nach
  LLH-2401). Neu mit „+“, Ändern mit Stift am Wert (wie heute `StandAngabe`), die Handlungen am
  Aufenthalt („Verlegen“, „Verbleib erfassen“, „Austragen“) als Textknöpfe in einer Reihe.
  „Austragen“ ist nicht mehr rot: es ist umkehrbar (LLH-1924), Rot bleibt für Storno.
  „Rettungsmittel anfordern ›“ bleibt Sprung.
- **Leere Angaben in EINER Zeile** am Fuß des Kopfes, wie „Ohne Angabe“ bei den Personendaten:
  „Ohne Angabe: + Anlass · + Versorgt von · + Transport · + Maßnahme · + Verletzung · + PAT-Nummer
  · + Kontamination“. Ein Tipp öffnet das Paneel wie heute, an der Stelle der Zeile. Mit Inhalt
  steht die Angabe an ihrem festen Platz (links Sichtung, Anlass, Zustand, Versorgt von, Transport;
  rechts Aufenthalt, Maßnahmen, Verletzungen, letzte Notiz). Sichtung, Zustand und Aufenthalt
  stehen immer.
- **Rechte Spalte** nur mit Inhalt; die Zellen strecken sich nicht mehr auf die Höhe der linken
  (kein „keine“-Kasten). Ein offenes Feld bleibt beim Bearbeiten an seinem Ort (Regel aus
  `Personendaten`, hier übernommen).
- PAT-Nummer und Kontamination wandern aus der Zeile über dem Kopf in diese Zeile bzw. in die
  Kopfzeile (gesetzt: Marke wie heute).
- Ergebnis bei Erika (Sichtung, Zustand, Aufenthalt): Kopf ~300 px statt ~540 px. Nachweis
  „1280 × 800 und 1440 × 900 ohne Bildlauf“ (`e2e/personen-detail.spec.ts`) bleibt.

### B5 · Drei Wege zum Erfassen

Heute: Maske „Betroffene erfassen“, Kurzeingabe `/person`, Aufnahmeseite, „Vermisst melden“; am
Handy die Kurzeingabe (drei Zeilen samt „Kürzel anzeigen“) vor der Liste.

Entwurf: **ein Weg je Kontext.**

- **Maus und Tastatur** (Stufe `kompakt`, ab `md`): die Kurzeingabe ist die erste Zeile der Liste
  (im Rahmen der Tabelle, eine Zeile hoch, Kürzelhilfe als „?“ statt eigener Zeile). Sie ist der
  Schnellweg; „Maske“ in ihr öffnet die Maske und nimmt das Getippte mit (Parser aus
  `personBefehl.ts`). Der Kopfknopf „Betroffene erfassen“ öffnet die Maske leer. Im Raster und in
  der Karte steht die Zeile über der Ansicht.
- **Touch** (unter `md` oder Stufe 48/72): nur die Maske. Die Kurzeingabe steht dort nicht
  (freigegeben 03.12.2026).
- „Vermisst melden“ bleibt ein eigener Kopfknopf (am Handy hinter ⋮), „Versorgt und entlassen“
  hinter ⋮.
- Die Aufnahmeseite `/personen/aufnahme` bleibt nur Adresse (Palette, Wiederherstellen nach dem
  Neuladen), dieselbe Maske, kein eigener Einstieg.
- Handy: Kopf „Betroffene“ mit Filter, „Erfassen“, ⋮; Sichtungszeile in einer Zeile; Suche voll
  breit. Erste Person bei ~230 px statt ~450 px.

## Ansätze

- **Gewählt:** Umbau in den vorhandenen Bausteinen (`EinsatzSeite`, `Datensicht`,
  `Sichtungsboard`, `Patientenkopf`, `BetroffeneZeile`), keine neue Farbe, kein neues Bauteil im
  Design System außer der Bahn des Rasters (A).
- **Verworfen:** eigene „Lageansicht“ als vierte Ansicht neben Zeilen/Raster/Karte (mehr Wege statt
  weniger); Kurzeingabe ganz streichen (kostet die Einsatzleitung am Fükw den schnellsten Weg).

## Umsetzung (nach Freigabe, Plan unter `docs/superpowers/plans/`)

1. `EinsatzSeite`: `weitere.gebuendelt`; Betroffene: Kopf wie oben, Leichter Fall in ⋮.
2. `BetroffeneZeile` als Listenkopfzeile (`Datensicht` bekommt einen Platz zwischen Werkzeugzeile
   und Tabelle), Sichtbarkeit nach Breite und Stufe, „Maske“ mit Vorbelegung.
3. `personenSpalten`/Seite: Vorgabe je Reiter, Status als Marke am Namen, Zustand einzeilig,
   Verbleib-Marke „offen“, Zeilengrund weg.
4. `Sichtungsboard`: Bahnen (A) bzw. Streifen (B), neue Karte.
5. `Patientenkopf`: Zeile „Ohne Angabe“, ein Aktionsstil, rechte Spalte nur mit Inhalt.
6. Regeln in `frontend/src/personen/AGENTS.md` (Sichtungsboard, Personen-Detail, Kopf),
   Anwenderdoku Kapitel `betroffene` samt Bildern, Design System neu erzeugen (Bahn-Karte).
7. Tests: Vitest der geänderten Bausteine, e2e `betroffene-handy`, `personen-detail`,
   Prüfliste Einsatztauglichkeit (Trefferflächen, Kontrast beider Modi).
