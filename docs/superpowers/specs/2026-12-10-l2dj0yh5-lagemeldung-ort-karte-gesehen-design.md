# Lagemeldungen: Ortsfeld, Sprung zur Karte, Zeichen und „gesehen“ (LLH-2307)

Zunder: https://zunder.rubeen.dev/#/aufgabe/l2dj0yh5zdwfxlt52lmyjd6n

## Absicht

Ruben am Kapitel „Lagemeldungen“ (01.12.2026): Eine Lagemeldung lässt sich nur per Koordinate
verorten, sonst überall per Adresse; von der Liste führt kein Weg auf die Karte; unklar, welches
Zeichen sie dort trägt und wozu „Als gesehen markieren“ dient, wenn eine Person es für alle setzt.

Ziel: Eine Lagemeldung wird verortet wie jede andere Sache im Einsatz, die Liste springt auf die
Karte, und das Kapitel sagt in einem Satz, was „gesehen“ bedeutet.

## Ist-Stand

- Erfassen (`meldungen/MeldungFormular.tsx`, Feld `koord`, nur bei Art Lagemeldung) und Bearbeiten
  der Lage-Angaben (`meldungen/LageAngabenBearbeiten.tsx`) nutzen `KoordinatenFeld`. Gespeichert
  werden nur `meldung.lat`/`lon`, ein Ortstext existiert nicht.
- Rund zwanzig Masken nutzen `EinsatzOrtsfeld` (Adresssuche im Einsatz, Koordinate, Nadel auf der
  Karte) mit `ortFelder`/`ortEingabe`/`ortsfeldAusGespeichert` (`anzeige/ortsfeldFormular.ts`);
  dort steht neben der Koordinate immer der Text.
- `LagemeldungenPage.tsx` zeigt die Koordinate als Text. Der Sprung zur Karte existiert nur an der
  Meldungskarte im Eingang: `lagekartePfad(einsatzId, { zentrum })` mit Suchnadel.
- Die Lagekarte zeigt verortete Lagemeldungen schon als eigene Ebene „Lagemeldungen“: bernsteinfarbener
  Kreis ohne taktisches Zeichen (`buildLageMeldungMarker`, `markerLayer.ts`).
- „Gesehen“ (LLH-1206, Spec `lagemeldung-kenntnisnahme`): ein Stand für alle, erste Markierung
  gewinnt, speist Marke „Neu“ und Modulzähler. Schreibrecht im Modul Lagemeldungen; Erfassen und
  Bearbeiten brauchen Schreibrecht in Meldungen und das freigegebene Modul Meldungen.

## Entscheidungen

### D1 Ortsfeld mit gespeichertem Ortstext (empfohlen: A)

- **A (empfohlen):** Neue Spalte `meldung.lage_ort TEXT` (Migration). `EinsatzOrtsfeld` ersetzt
  `KoordinatenFeld` beim Erfassen und Bearbeiten; gesendet wird über `ortFelder`/`ortEingabe`
  als `lage_ort`, `lat`, `lon` (neues Feld in einem bestehenden Typ folgt dessen Sprache).
  `LageMeldung` liefert `lage_ort`; die Liste zeigt den Ort, sonst wie bisher die Koordinate.
  Grund: Wer eine Adresse wählt, will sie in der Liste und beim Bearbeiten wiedersehen, wie bei
  Schäden, UHS, Tieren.
- **B:** Nur das Feld tauschen, Text verwerfen; gespeichert bleibt die Koordinate. Kein Backend,
  aber die gewählte Adresse ist nach dem Speichern weg, das Feld zeigt beim Bearbeiten nur den
  Kartenpunkt. Weicht vom Verhalten der anderen Masken ab.

Ein geänderter Ort lässt die Lagemeldung gesehen (wie heute die Koordinate).

### D2 Sprung zur Karte

An der Ortsangabe der Zeile ein Link „Auf Karte“ → `lagekartePfad(einsatzId, { zentrum })`, wie im
Meldungseingang (Suchnadel an der Stelle). Kein neuer Deeplink, der den Marker auswählt; das wäre
ein eigener Auftrag für alle Ebenen.

### D3 Kein taktisches Zeichen

DV 102 kennt kein Zeichen für eine Meldung: Sie ist eine Information, keine Einheit, kein Schaden,
keine Einrichtung. Der Kreis in eigener Farbe der Ebene „Lagemeldungen“ bleibt; ein selbst
gebautes Zeichen würde wie ein amtliches aussehen. Wer eine Gefahr oder einen Schaden aus der
Meldung zeichnen will, setzt dafür das passende Zeichen (Schaden, freies Zeichen).

### D4 „Gesehen“ bleibt, ein Stand für alle

„Gesehen“ heißt: Wer die Lage führt (Sachgebiet S2 / Lagedarstellung), hat die Meldung zur
Kenntnis genommen und in die Lage eingearbeitet. Es ist kein Lesebeleg je Person; darum gilt es
für alle und darf nur, wer in Lagemeldungen schreiben darf. Es bleibt, weil Marke „Neu“ und
Modulzähler daran hängen.

Verworfen: je Person (neue Tabelle, Zähler je Benutzer, ändert Spec und Live-Verteilung; löst
„haben es alle gesehen“ nur scheinbar, weil Lesen nicht Einarbeiten ist) und Wegfall (Modulzähler
verliert seine Bedeutung).

Rechte: Die Bedingungen bleiben im Code, wie sie sind, denn sie folgen den zwei Rollen (Meldung
schreiben = Meldungen, Lage einarbeiten = Lagemeldungen). Das Kapitel nennt sie in zwei Sätzen.
Ein Umbau der Rechte wäre eine Änderung am Rollenmodell, nicht Teil dieses Auftrags.

### D5 Doku

Kapitel `docs/anwender/kapitel/lagemeldungen.md`: Verorten per Ortsfeld, Sprung „Auf Karte“, der
Satz zu „gesehen“ (D4), die Rechte in zwei Sätzen, Zeichen auf der Karte (Kreis, kein DV-102-Zeichen).
Bilder des Kapitels neu, wo sich Maske oder Zeile ändert.

## Nicht-Ziele

- Lagemeldung per Ziehen auf der Karte verorten.
- Deeplink, der einen Marker auf der Karte auswählt.
- Lesebestätigung je Person.

## Umfang (bei A)

Backend: Migration, `NeueMeldung`, Korrektur-Patch, `LageMeldung`-Antwort, Typ-Codegen, Tests.
Frontend: `MeldungFormular`, `LageAngabenBearbeiten`, `meldungKorrekturKern` (Lage-Änderung mit
Ortstext), Offline-Erfassen, Zeile der `LagemeldungenPage` (Ort + Link), Tests. Doku: Kapitel.
