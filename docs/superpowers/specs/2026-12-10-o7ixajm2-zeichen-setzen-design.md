# Taktische Zeichen setzen: Ablauf von Grund auf (LLH-2304)

Zunder: https://zunder.rubeen.dev/#/aufgabe/o7ixajm2iva4ofr07byza09n
Bilder: `docs/design/2026-12-10-zeichen-setzen/` (Canvas https://claude.ai/artifact/LMihRAnYDxM18v1WJJr3mf, Quelle `project/`, PNG `bilder/`).
Lösungsweg abgestimmt mit Ruben am 10.12.2026: alle drei Abläufe als Varianten zeigen, der Stempel
bleibt bis Esc/„Fertig“, Wortkatalog fest im Hub und später je Organisation ergänzbar.

## Absicht

Ruben, 01.12.2026: „Das Setzen von taktischen Zeichen funktioniert soo soo komisch … Das muss vor
allem für den Nutzer intuitiv sein.“ Wer an der Lagekarte steht, setzt meist wenige, wiederkehrende
Zeichen (RTW, LF, EL, BR, Brand, Gefahr), oft mehrere hintereinander, mit Maus am Fükw, mit Finger
oder Handschuh am Tablet. Er denkt in Dingen („ein RTW dorthin“), nicht in DV-102-Geometrie.

**Erfolg:** das häufigste Zeichen in höchstens drei Griffen, auch beim ersten Mal ohne Wissen über
Grundzeichen und Körpermarken; eine Serie gleicher Zeichen kostet je weiteres Zeichen einen Griff.

## Ist-Stand (aus dem Code)

- Werkzeugmenü „Zeichnen“ → „Zuletzt verwendet“ (startet direkt) oder „Weitere …“ →
  `ZeichenWahlDialog` mit `FreiesZeichenPicker`: Raster „Grundzeichen“ (20 Formen), Raster
  „Symbol“ (~40 Fähigkeiten), Klappe „Details“ (Organisation, Fachaufgabe, Einheit, Farbe,
  Bezeichnung), „Platzieren“, Tipp auf die Karte. Kontextmenü „Hier Zeichen setzen“ öffnet
  denselben Picker in `ZeichenHierDialog`.
- Ein RTW beim ersten Mal: **10 Griffe** (Zeichnen · Weitere · Landfahrzeug · Details ·
  Fachaufgabe ×2 · Organisation ×2 · Platzieren · Karte), und man muss wissen, dass ein RTW ein
  „Landfahrzeug mit Fachaufgabe Rettungswesen“ ist. Die Suche findet nur Grundzeichen- und
  Symbolnamen, nie „RTW“. Danach über „Zuletzt“: 3 Griffe, aber ein Zeichen je Wahl.
- Bausteine, die tragen: `fachobjektZeichen(tz)` (`zeichen/fachobjektZeichen.ts`) baut aus
  Hub-Begriffen (Grundzeichen, Fachaufgabe, Organisation, Einheit, Funktion) das DV-102-Zeichen
  samt Ausweichkaskade; `funktionsZeichen`, `bereitstellungsraumZeichen`; „Zuletzt verwendet“
  (`zuletztVerwendet.ts`, `localStorage`, 6 Einträge); Inspector für freie Zeichen.

Das Problem liegt am Formular im Hub, nicht an der Bibliothek: der Picker legt ihr Vokabular
ungefiltert offen. Die Bibliothek zeichnet jedes Katalogzeichen der Bilder richtig.

## Ziele, Nicht-Ziele, Anti-Ziele

- **Ziele:** Wort statt Form (Suche „rtw“, „brand“, „el“); erst setzen, dann beschreiben;
  Serien ohne Wiederwählen; ein Weg für Maus, Finger und Handschuh; der exakte DV-102-Baukasten
  bleibt erreichbar.
- **Nicht-Ziele:** Fachobjekte (Einheiten, UHS, BR mit Datensatz) setzen; sie verorten weiter
  über „Platzieren“ der Objektliste. Neue Zeichen in der Bibliothek. Linien und Flächen.
- **Anti-Ziele:** eine weitere Dauerfläche auf einer Karte, die Ruben schon „vollgestopft“ nennt
  (trifft Variante C); ein Dialog, der die Karte verdeckt, bevor der Ort gewählt ist; ein
  Katalog, der Zeichen anbietet, die nicht zeichnen.

## Ansätze

Alle drei teilen die **Schnellwahl** (Suchfeld über einem Wortkatalog, darunter „Zuletzt“ und
„Angeheftet“ als Kacheln), den **Stempel** und den **Baukasten** für den Rest. Sie unterscheiden
sich in der Tür.

| | A · Suchen und stempeln | B · Ort zuerst | C · Stempelleiste |
| --- | --- | --- | --- |
| Tür | Kartenknopf „Zeichen“ / Taste Z, Schnellwahl als Feld neben dem Knopf | langer Druck / Rechtsklick, Schnellwahl am Punkt (Handy: Blatt von unten) | feste Leiste mit 7 Kacheln am linken Kartenrand |
| RTW erstes Mal | 4 | 4 | 5 |
| RTW wieder | 3 | 2 | 2 |
| 5 RTW | 8 | 12 | 9 |
| Dauerfläche | nein | nein | ja, 96 px |
| Bilder | A1–A4 | B1, B2 | C1 |

**Empfehlung: A als Hauptweg, B als zweite Tür in dieselbe Schnellwahl.** A trägt Serien und
Tastatur, B ist am Tablet der kürzeste Weg und ersetzt den heutigen „Hier Zeichen setzen“-Dialog;
beide sind eine Komponente. C bringt am Tablet einen Griff weniger, kostet aber dauerhaft Fläche
und passt nicht aufs Handy; C bleibt Rückfallweg, wenn die Prüfung an der Übungslage zeigt, dass
der Kartenknopf zu weit weg ist. **Entschieden (Ruben, 10.12.2026): A + B.** C ist verworfen; der Entwurf C1 bleibt als Beleg.

## Entwurf

### Wortkatalog (Hub)

- Eine Tabelle im Hub, je Eintrag: Kürzel („RTW“), Name („Rettungswagen“), weitere Suchwörter,
  Kurzbeschreibung („Fahrzeug · Sanität · HiOrg“) und die Zeichenbeschreibung als `TzProps` für
  `fachobjektZeichen` (oder `funktionsZeichen`, oder eine `AnySpec` für freistehende Zeichen wie
  „Brand“ = Ereignis + entwickelter Brand).
- Erster Umfang, wie in den Bildern: RTW, KTW, NEF, RTH, SEG, UHS, LF, Löschzug, ELW, EL, BR,
  Brand, Gefahr, Betreuungsstelle, Bergungsgruppe THW, Rettungsboot, Person, Einsatzabschnitt.
  Den vollständigen Umfang legt die Umsetzungsaufgabe mit Ruben fest.
- Gesucht wird in Kürzel, Name, Suchwörtern und Beschreibung (Teilwort, Groß/klein egal, Umlaute
  wie Grundbuchstaben); Kürzel-Treffer zuerst. Ein Eintrag, der nicht zeichnet, fällt aus der
  Liste (Wächtertest über den ganzen Katalog).
- Später (eigene Aufgabe, Entscheidung „Fest + Org ergänzt“): eigene Einträge je Organisation in
  den Stammdaten, gleiche Form.

### Schnellwahl (A1, A4, B1, B2)

- Kopf „Zeichen setzen“ bzw. „Hier setzen“ (mit Koordinate), Suchfeld, darunter ohne Begriff
  „Zuletzt“ (bis 4) und „Angeheftet“ (bis 4) als Kacheln mit Zeichen und Kürzel; mit Begriff
  eine Trefferliste (Zeichen, Name, Kürzel, Beschreibung), der erste Treffer vorgewählt.
- Tastatur: Z öffnet, Fokus im Suchfeld (nur bei Maus/Tastatur; am Touchschirm erst beim Tipp ins
  Feld), Pfeile wählen, Enter nimmt, Ziffern 1–8 nehmen eine Kachel, Esc schließt.
- Fuß: „Eigenes Zeichen zusammensetzen …“ öffnet den Baukasten.
- Kachelgröße folgt der Dichte (kompakt 36, komfortabel 44–48, Handschuh 56 Zeichen in 72er
  Trefffläche).
- Tür A: Feld neben dem Kartenknopf „Zeichen“ (eigener Knopf neben „Zeichnen“, Wort darunter
  nach LLH-1751). „Zeichnen“ behält Flächen und Linien; der Eintrag „Taktisches Zeichen“ im
  Werkzeugmenü entfällt.
- Tür B: am Punkt (Fükw, Tablet) bzw. als Blatt von unten (Handy). Wahl setzt sofort am Punkt,
  ohne Stempel.

### Stempel (A2, C1)

- Nach der Wahl (Tür A, C) ist der Zeiger ein Stempel: das Zeichen halbdurchsichtig am Zeiger,
  jeder Tipp auf die Karte setzt eins. Modus-Band (ab `lg` in der Leiste, darunter im Fuß, wie
  `ModusBedienung`) zeigt „Stempel · Rettungswagen · n gesetzt“ und „Fertig“.
- Endet mit „Fertig“, Esc oder Wahl eines anderen Werkzeugs. Esc ist hier einstufig (keine Figur
  zu verwerfen).
- Jedes Setzen quittiert „RTW gesetzt · Rückgängig“; Rückgängig löscht das zuletzt gesetzte.
- Gesetzt wird ohne Bezeichnung; die Karte beschriftet mit dem Kürzel, bis eine Bezeichnung
  vergeben ist.

### Danach beschreiben (A3)

- Tipp auf ein freies Zeichen öffnet „Auswahl“: Zeichen groß, Bezeichnung, Organisation als
  Segmentreihe offen (nicht hinter „Details“), „Zeichen tauschen …“ (Schnellwahl/Baukasten mit
  diesem Zeichen als Vorlage), „Anheften“, „Löschen“.

### Baukasten „Eigenes Zeichen“ (K1)

- Für alles ohne Katalogwort. Startet bei einer Vorlage (dem gewählten Katalogeintrag oder
  leer). Links die Vorschau, die bei jedem Griff neu zeichnet; rechts Schritte in Wörtern:
  1 Was ist es? (Einheit, Fahrzeug, Stelle, Person, Führung, Gefahr, Ereignis, Maßnahme,
  Gebäude, nur Symbol) · 2 Aufgabe (Suche + häufige als Chips) · 3 Organisation · 4 Stärke (nur
  bei Einheit) · „Mehr“ (Zustand, Farbe, freies Symbol, eingeklappt).
- Angeboten wird nur, was zeichnet (wie heute, `vocabulary()`). „Stempeln“ führt in den Stempel;
  „in der Schnellwahl anheften“ ist vorgewählt.
- Ersetzt `FreiesZeichenPicker` im Werkzeugmenü-Dialog und im Inspector.

## Trennung Hub ↔ Bibliothek

**Hub:** Wortkatalog, Schnellwahl, Stempel, Auswahl, Baukasten in Wörtern, Anheften (persönlich,
wie „Zuletzt“). Alles davon geht ohne Bibliotheksänderung.

**Bibliothek (ESZ), als Aufgaben anzulegen:**

1. **Deutsche Alltagsnamen und Suchwörter je Grundzeichen und Fähigkeit** liefern (heute
   `GRUNDZEICHEN_NAMEN` im Hub, weil `symbolKindChoiceLabel` geometrisch ist: „12-mm-Kreis“).
2. **„Brand“ ohne Grundzeichen:** `{ kind: 'state', state: 'fire' }` wirft „Kein Piktogramm
   state.fire“; zeichnen lässt sich nur das Ereignis mit `developed-fire`. Prüfen, ob ein
   freistehendes Brandsymbol nach DV 102 fehlt oder nur anders heißt.
3. **Benannte Kompositionen (optional):** ob die Bibliothek DV-102-Beispielzeichen als Katalog
   mit Namen anbietet („Rettungswagen“ = Landfahrzeug + Sanität), damit Hub und andere Nutzer
   denselben Katalog teilen. Bis dahin liegt der Katalog im Hub.

## Offen für die Umsetzung

- Endgültiger Katalogumfang und Kürzel (mit Ruben an der Übungslage).
- Prüfung an der Übungslage Starkregen mit Ruben (Ticket): A gegen C am Tablet.
- Anwenderkapitel `lagekarte` und Bilder `taktisches-zeichen` ziehen mit (Mitänderungsregel).
- Schnitt der Umsetzung (freigegeben 10.12.2026, Aufgaben unten): 1 Wortkatalog + Schnellwahl (Tür A) + Stempel, 2 Tür B und
  Ersatz von `ZeichenHierDialog`, 3 Auswahl „danach beschreiben“ und Anheften, 4 Baukasten,
  5 Org-Ergänzung in Stammdaten.

## Aufgaben (angelegt 10.12.2026)

- Lifeline Hub: LLH-2575 Wortkatalog, Schnellwahl (Tür A) und Stempel · LLH-2576 Tür B, Ersatz
  von `ZeichenHierDialog` · LLH-2577 Auswahl danach und Anheften · LLH-2578 Baukasten · LLH-2579
  Org-Begriffe in den Stammdaten. 2–5 warten auf 1.
- Einsatzzeichen: ESZ-156 Alltagsnamen und Suchwörter · ESZ-157 „Brand“ freistehend · ESZ-158
  benannte Kompositionen prüfen.
