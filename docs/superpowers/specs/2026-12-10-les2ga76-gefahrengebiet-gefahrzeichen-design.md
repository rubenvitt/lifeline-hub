# Gefahrengebiete mit dem taktischen Zeichen der Gefahr (LLH-2306)

Zunder: https://zunder.rubeen.dev/#/aufgabe/les2ga76bff2j8khdunvzw3c
Lösungsweg freigegeben am 10.12.2026 (Phase-1-Checkpoint, alle vier Entscheidungen bestätigt,
Matrix bleibt ohne Zeichen).

## Absicht

Ruben am Kapitel „Gefahren“: Ein Gefahrengebiet soll zeigen, **welche** Gefahr dort herrscht,
mit dem taktischen Zeichen. Heute zeigt die Karte nur eine rote bzw. gelbe Fläche mit
„Warnstufe: hoch“. Wer die Karte liest, muss das Gebiet öffnen, um zu wissen, ob dort Explosion
oder Einsturz droht.

**Erfolg:** Auf der Lagekarte ist an einem Gefahrengebiet zu erkennen, um welche Gefahr es geht,
ohne es zu öffnen.

## Befund

- Ein Gefahrengebiet trägt keine eigene Art. Es trägt eine Matrix aus 13 Gefahrentypen × 5
  Schutzgütern mit Warnstufe je Zelle (`gefahr_bewertung`); `GefahrengebietAnzeige` liefert davon
  nur `hoechste_warnstufe` (`src/gefahr/mod.rs`, `src/gefahr/repo.rs::gebiete_liste`).
- Die 13 Typen sind dasselbe Vokabular wie `gefahrenart` am Schaden (LLH-1115, Migration 0223).
  `GEFAHRENHINWEIS` in `frontend/src/zeichen/fachobjektZeichen.ts` bildet daraus den Zustand am
  Träger „Gefahr“ (DV 102, 5.8.1). Nur 5 Typen haben einen Hinweis; die übrigen 8 bleiben das
  leere Dreieck „Gefahr“ (Spec `schaden-gefahr`, LLH-1341: keine eigenen Hinweise erfinden).

## Ziele

1. Das Backend nennt je Gebiet die bewerteten Gefahrentypen, geordnet nach Schwere.
2. Lagekarte: Zeichen der führenden Gefahr am Gebiet und die Gefahr in Worten in der Plakette.
3. Gebietsliste der Gefahrenseite, Zonen-Inspector der Lagekarte und Vorschau der Sprungpalette
   nennen die Gefahren mit Zeichen und Wort.
4. Kapitel `gefahren` und `lagekarte` nachgezogen.
5. Aufgabe im Projekt ESZ für die 8 fehlenden Hinweise.

## Nicht-Ziele

- Kein Zeichen je Zeile in der Gefahrenmatrix (entschieden 10.12.2026).
- Kein neues Erfassungsfeld „Art der Gefahr“, keine Migration.
- Keine eigenen Gefahrenhinweise außerhalb von DV 102.
- KML/GeoJSON-Export, Lagemonitor, Gerät-Abschnittskarte und externes Lagebild bleiben, wie sie
  sind (das Export-`beschriftung`-Feld baut eigenständig in `geoExport.ts`).

## Anti-Ziele

- Das Zeichen darf nicht der einzige Träger sein: Die Gefahr steht immer auch als Wort
  (WCAG 1.4.1, wie Warnstufe und Schaden). Das leere Dreieck allein sagt nur „Gefahr“.
- Ein Gebiet ohne bewertete Gefahr darf nicht anders aussehen als heute (keine Behauptung).

## Ansätze

| Ansatz | Abwägung | Wahl |
|---|---|---|
| **A: aus der Matrix ableiten** | eine Wahrheit, keine Migration, nur ein Lesefeld | **gewählt** |
| B: Art als eigenes Feld am Gebiet erfassen | doppelte Wahrheit neben der Matrix, kann ihr widersprechen, Migration und Erfassungs-UI | verworfen |
| C: alle Zeichen nebeneinander auf der Karte | bei 3+ Gefahren unlesbar, kollidiert mit anderen Plaketten | verworfen |

## Entwurf

### D1 Backend: `gefahrentypen` am Gebiet

`GefahrengebietAnzeige` bekommt `gefahrentypen: Vec<Gefahrentyp>`: jeder Typ mit mindestens
einer Zelle über `keine`, absteigend nach seiner höchsten Warnstufe; bei Gleichstand in der
Reihenfolge des Katalogs (Enum-Reihenfolge = Matrixzeilen). Leer, wenn nichts bewertet ist.

- Rein lesend in `gebiete_liste` (und `gebiet_laden`, falls es eigenständig baut), dieselbe
  Rang-Logik wie `hoechste_warnstufe` (`warnstufe_von_rang`, nicht lexikalisch).
- Immer serialisiert (auch leer), damit der Client nicht zwei Fälle kennt. Frisch erzeugte
  Snapshots tragen es automatisch (`src/lage_snapshot/repo.rs` übernimmt die Anzeige). Ältere
  Snapshots ohne Feld liest der Client als leer.
- Typ-Codegen (`scripts/check-typ-codegen.sh`) mit beiden generierten Dateien.
- Test in `src/gefahr/repo.rs`: Reihenfolge nach Schwere, Gleichstand nach Katalog, `keine`-Zellen
  zählen nicht, leeres Gebiet → `[]`.

### D2 Zeichen der Gefahr: eine Funktion

`gefahrZeichen(typ: Gefahrentyp): FachobjektZeichen | null` in `zeichen/fachobjektZeichen.ts`,
gebaut wie das Schadenszeichen ohne Ausmaß und Schadensgrad: `fachobjektZeichen({ grundzeichen:
'gefahr', gefahrenart: typ })`. Damit gilt dieselbe `GEFAHRENHINWEIS`-Tabelle für Schaden und
Gebiet, und ein Typ ohne Hinweis gibt das leere Dreieck. Ein Test hält fest: die 5 Typen mit
Hinweis tragen ihn, die 8 anderen nicht.

### D3 Lagekarte

- **Wort:** `zonenBeschriftung` bekommt die Gefahrentypen. Ist mindestens einer bewertet, steht
  hinter dem Namen die führende Gefahr in Worten (`GEFAHR_LABEL`, dieselben Wörter wie beim
  Schaden), bei mehreren mit „+n“: `HALLE 3 · EXPLOSION +2 · WARNSTUFE: HOCH`. Ohne bewertete
  Gefahr und bei „unbekannt“ unverändert.
- **Zeichen:** Das Zonen-Feature eines Gefahrengebiets bekommt die Property `zeichen` (Bildschlüssel
  der führenden Gefahr, `ez|…`, nachts mit dem dunklen Präfix wie bei Markern). Ein neuer
  Symbol-Layer `zonen-zeichen` auf der Quelle `zonen` zeichnet es am selben Ankerpunkt wie die
  Plakette, darüber (`icon-anchor: bottom`, kleiner Abstand), Größe wie ein Marker-Zeichen
  (`ZEICHEN_KARTEN_PX`). Die Zeichnung kommt in die Registry, die der Bild-Resolver liest
  (`baueZeichenRegistry` bzw. eine Ergänzung daneben), damit `kartenbildResolver` sie ohne neuen
  Weg anlegt.
- Der Layer ist **kein** Klickziel; die Fläche bleibt das Ziel (keine neue Rolle in
  `ordneKlickebene`). Muss er es doch werden, braucht er eine Rolle (Regel in
  `pages/lagekarte/AGENTS.md`).

### D4 Liste, Inspector, Vorschau

- **Gebietsliste** (`pages/gefahren/GefahrenPage.tsx`, Gebietszeile): kleines Zeichen der
  führenden Gefahr vor dem Zusatz; der Zusatz („3 Gefahren · hoch“) bleibt der Text.
- **Zonen-Inspector** (`pages/lagekarte/ZonenInspector.tsx`) und **Vorschau**
  (`pages/gefahren/GefahrengebietVorschau.tsx`): Feld „Gefahren“ mit allen bewerteten Typen, je
  Zeichen + Wort, in der Reihenfolge aus D1; ohne bewertete Gefahr „—“.
- Eine gemeinsame kleine Komponente (z. B. `GefahrZeichenListe`) rendert Zeichen + Wort als SVG
  wie die Inspector-Kachel (`KACHEL_SVG_OPTIONEN`-Muster, eigener `idPrefix`).

### D5 Doku und ESZ

- `docs/anwender/kapitel/gefahren.md` und `lagekarte.md`: was das Zeichen am Gebiet heißt, welche
  Gefahr führt, „+n“, warum manche Gefahren nur das leere Dreieck haben. Bilder nach
  `docs/anwender/AGENTS.md`.
- ESZ-Aufgabe: die 8 Typen ohne Hinweis prüfen (Atemgifte, Angstreaktion, Ausbreitung,
  Erkrankung/Verletzung, Einsturz, Absturz, Brand, Durchbruch).

## Dem Umsetzer überlassen

- Genauer Abstand zwischen Zeichen und Plakette, Kollisionseinstellungen des neuen Layers.
- Ob die Registry der Zonenzeichen in `baueZeichenRegistry` oder als zweite Registry neben ihr lebt.
- Name und Ort der gemeinsamen Komponente aus D4.
