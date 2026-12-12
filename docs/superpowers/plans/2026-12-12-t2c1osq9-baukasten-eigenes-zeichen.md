# Plan: Baukasten „Eigenes Zeichen“ (LLH-2578)

Entwurf: `docs/superpowers/specs/2026-12-12-t2c1osq9-baukasten-eigenes-zeichen-design.md`
(freigegeben 12.12.2026). Ausführung: `executing-plans` im Main-Loop (eine Oberfläche, Aufgaben
bauen aufeinander auf). Jede Aufgabe per TDD.

- [x] **1 Abbildung** `pages/lagekarte/baukasten.ts` + `baukasten.test.ts`: Arten (Schritt 1,
  Fahrzeugreihe, Rücklesen), Aufgabe (häufige, Suche, randbündig vor Box, Logistik als Fußband),
  Funktion bei Führung, Organisation, Stärke, Mehr (Zustand, Farbe, freies Symbol, Grundform),
  Symbol bei „nur Symbol“. Wächter: jede Art × jeder angebotene Wert zeichnet; jede
  Katalogvorlage × jeder angebotene Wert zeichnet; Wasserrettungstrupp; RTW zurückgelesen.
- [x] **2 Kachel-Bausteine** `zeichenKachel.tsx` (`ZeichenAufPlatte`, `kachelStil`,
  `kachelFarben`, `KACHEL_BILD`) aus `FreiesZeichenPicker.tsx` herauslösen; Schnellwahl und
  Inspector importieren von dort.
- [x] **3 Dialog** `EigenesZeichenDialog.tsx` + Test: Vorschau, Schritte als `Segmentleiste`
  (zweiter Tipp hebt auf), Suche der Aufgabe, „Mehr“, Fuß mit „anheften“, Hauptknopf je Zweck,
  Enter, gesperrt ohne Zeichen. Akzeptanztest Wasserrettungstrupp.
- [x] **4 Anbindung Tür A**: Schnellwahl reicht den hervorgehobenen Treffer als Vorlage durch;
  `LagekartePage` öffnet den Dialog mit `zweck: 'setzen'`, „Stempeln“ startet den Stempel,
  Anheften über `angeheftet.ts` (LLH-2577; liegt es noch nicht auf alpha, entfällt das Häkchen bis
  dahin).
- [x] **5 Inspector**: Picker raus, Bezeichnung als Feld, „Zeichen tauschen …“ öffnet den Dialog
  mit `zweck: 'tauschen'`.
- [x] **6 Entfernen**: `FreiesZeichenPicker`, `ZeichenWahlDialog` samt Tests; e2e und Bildlauf
  nachziehen; Verweise greppen.
- [x] **7 Regeln und Doku**: `pages/lagekarte/AGENTS.md` (Schnellwahl-Regel), Kapitel
  `lagekarte` (Abschnitt eigenes Zeichen), Bild.
- [ ] **8 Prüfen**: `./scripts/check-all.sh --geaendert --ohne-e2e`, betroffene e2e einzeln,
  Bilder per Wegwerf-Spec.

## Abweichungen beim Umsetzen

- **Anheften:** `angeheftet.ts` (LLH-2577) liegt noch nicht auf alpha. Der Dialog trägt das
  Häkchen hinter der Prop `anheftbar`; LLH-2577 schaltet es an der Seite an und ruft `heftAn`.
- **FreiesZeichenPicker bleibt vorerst:** Einziger Nutzer ist `ZeichenHierDialog` (Tür B,
  LLH-2576, löscht ihn). Wer von beiden zuletzt merged, löscht den Picker samt Tests.
- **Fremdebene:** Punkte bekommen ihr Zeichen ebenfalls aus dem Baukasten (`zweck: 'hier'`), weil
  der `ZeichenWahlDialog` entfällt.
- **Aufgabe:** Jede Fachaufgabe zeichnet an jeder Art randbündig (Probe), die Box als Rückfall
  des Entwurfs entfällt; „Stärke“ steht nur bei Einheit und Person, obwohl die Bibliothek einen
  Verband auch an Fahrzeug und Gefahr erlaubt.
- **„nur Symbol“:** Ohne Suchbegriff steht das ganze Raster (wie bisher im Picker), nicht die
  zuletzt gewählten Symbole.
- **Organisation bei „Führung“:** Der Schritt fehlt; die Funktion legt „Führung und Leitung“ fest,
  eine andere Organisation machte aus dem Abschnitt eine Einheit (Review).
- **Funktion „Einheitsführer“:** Das allgemeine Führungszeichen (`leader`) heißt im Baukasten
  „Einheitsführer“, weil „Führungskraft“ allein der Name einer Rolle ist (Rollen-Wächter LLH-1818).
- **Tastatur:** Wortknöpfe wählen erst mit Enter oder Leertaste, Pfeile wandern nur; Enter in der
  Aufgabensuche nimmt den ersten Treffer (Review).
