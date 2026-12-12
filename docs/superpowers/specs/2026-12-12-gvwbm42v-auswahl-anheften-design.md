# Zeichen setzen 3: danach beschreiben in „Auswahl“ und Anheften (LLH-2577)

Zunder: https://zunder.rubeen.dev/#/aufgabe/gvwbm42vtk8zkd7a8n7f7e6t
Grundlage: `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md` (LLH-2304,
Abschnitt „Danach beschreiben (A3)“, Bild `docs/design/2026-12-10-zeichen-setzen/bilder/A3-Eigenschaften.png`).
Parallel: LLH-2576 (Schnellwahl am Punkt) und LLH-2578 (Baukasten) fassen dieselben Dateien an;
Abgrenzung unten.

**Freigegeben 12.12.2026** (Ruben, Zunder): Frage 1 vier häufige + „Weitere …“, Frage 2 in der
Auswahl aufgeklappt, Frage 3 ältestes fällt heraus mit „Rückgängig“; alle Entscheidungen bestätigt.

## Absicht

Der Stempel setzt Zeichen ohne Bezeichnung. Danach beschreibt man sie: ein Tipp auf das Zeichen,
Bezeichnung tippen, Organisation antippen, fertig. Heute steckt beides im vollen Zeichen-Picker
(Grundzeichen-Raster, Symbol-Raster, Klappe „Details“), die Organisation hinter „Details“.

## Auswahl eines freien Zeichens (`FreiesZeichenInspector`, schreibend)

Von oben nach unten, im Paneel „Auswahl“ der Kartenleiste:

1. **Kopf:** das Zeichen groß (56 px statt der 38-px-Kachel), Titel = Bezeichnung, sonst der Name
   aus dem Wortkatalog („Rettungswagen“), sonst „Taktisches Zeichen“. Unterzeile: Name des
   Zeichens · „gesetzt 14:31“ (aus `erstellt_at`, Zeitschreibweise des Geräts).
2. **Bezeichnung:** offenes Textfeld, Platzhalter = Kürzel („RTW“). Geschrieben wird entprellt wie
   heute (600 ms, eigener Merker) und beim Verlassen; Enter verlässt das Feld.
3. **Organisation:** Segmentreihe, offen, ein Tipp schreibt sofort. Nur Werte, die das Zeichen
   zeichnet (`vocabulary(…, 'organization')`), dazu „keine“. Erlaubt das Zeichen keine
   Organisation (Bereitstellungsraum, freistehende Symbole), entfällt die Reihe. Nachtrag
   Umsetzung: Brand und Gefahr tragen laut Bibliothek eine Organisation, die Reihe steht dort
   also. Umfang: vier häufige offen, Rest unter „Weitere …“ (Frage 1).
4. **Zeichen:** „Zeichen tauschen …“ und „Anheften“ / „Lösen“ (Umschalter, `aria-pressed`).
5. **Ansicht:** `AnsichtZuordnung` wie heute.
6. **Löschen** unten, mit Rückfrage wie heute.

Fachaufgabe, Einheit, Farbe, Zustand stehen nicht mehr direkt in der Auswahl; sie gehen über
„Zeichen tauschen …“ → „Eigenes Zeichen zusammensetzen …“ mit dem Zeichen als Vorlage. Lesend
(ohne Schreibrecht) bleibt die Auflistung der Zeichenteile wie heute.

## Zeichen tauschen

„Zeichen tauschen …“ öffnet die Schnellwahl im Modus „tauschen“: Kopf „Zeichen tauschen“, eine
Wahl ersetzt das Zeichen (`zeichen_spec`) des gewählten Zeichens, Bezeichnung und Ansicht bleiben,
kein Stempel. „Eigenes Zeichen zusammensetzen …“ öffnet den Picker-Dialog mit dem Zeichen als
Vorlage und dem Knopf „Übernehmen“; ab LLH-2578 tritt dort der Baukasten
(`EigenesZeichenDialog`, `zweck: 'tauschen'`) an seine Stelle. Wo die Schnellwahl dafür erscheint:
Frage 2.

## Anheften

- Ablage `pages/lagekarte/angeheftet.ts`, gebaut wie `zuletztVerwendet.ts`: `localStorage`
  (`lfh:lagekarte:zeichen-angeheftet-v1`), je Gerät persönlich, Einträge `{ spec }` kanonisch,
  höchstens 4, Reihenfolge des Anheftens. Gemerkt wird nur das Zeichen (mit Organisation, weil sie
  Teil des Zeichens ist), nie Bezeichnung, Ansicht oder Ort.
- Exporte (abgestimmt mit LLH-2578, der das Häkchen „in der Schnellwahl anheften“ im Baukasten
  damit bedient): `loadAngeheftet`, `heftAn`, `loeseAngeheftet`, `isAngeheftet`,
  `subscribeAngeheftet`.
- **Schnellwahl:** ohne Begriff unter „Zuletzt“ eine Reihe „Angeheftet“ (bis 4 Kacheln, Ziffern
  5–8). Ein angeheftetes Zeichen steht nicht zusätzlich unter „Zuletzt“, damit die vier Plätze
  dort anderen Zeichen bleiben. Ohne angeheftete Zeichen entfällt die Reihe.
- Quittung „RTW angeheftet“ bzw. „RTW gelöst“. Fünftes Zeichen bei vollen vier: Frage 3.

## Abgrenzung zu den parallelen Aufgaben

- **LLH-2576** gibt der Schnellwahl `ort` (Tür am Punkt), lässt „Zuletzt“ und die Tastenlogik in
  ihrer Form; „Angeheftet“ kommt daneben. Wer zweit merged, zieht nach.
- **LLH-2578** baut `EigenesZeichenDialog` (`vorlage`, `zweck: 'setzen' | 'tauschen'`,
  `onFertig(zeichenSpec, { anheften })`) und ersetzt damit `ZeichenWahlDialog` und den Picker.
  Bis dahin bekommt `ZeichenWahlDialog` die Props `vorlage` und `zweck`.

## Prüfung

- Vitest: Inspector (Bezeichnung entprellt, Organisation schreibt sofort, Reihe entfällt bei
  freistehenden Zeichen, Tauschen ersetzt nur `zeichen_spec`, Anheften/Lösen), `angeheftet.ts`
  (Grenze 4, Kanonisierung, kaputtes JSON), Schnellwahl (Reihe „Angeheftet“, Ziffern 5–8, keine
  Doppelung mit „Zuletzt“).
- e2e: Zeichen stempeln, in der Auswahl Bezeichnung und Organisation setzen, anheften, neu laden,
  angeheftetes Zeichen in der Schnellwahl.
- Kapitel `lagekarte` (Abschnitt taktische Zeichen) und Bild `taktisches-zeichen` nachziehen.
