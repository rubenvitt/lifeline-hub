# Baukasten „Eigenes Zeichen“ in Wörtern (LLH-2578)

Zunder: https://zunder.rubeen.dev/#/aufgabe/t2c1osq9udvbwa5rw5922dh2
Übergeordnet: `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, Abschnitt
„Baukasten“, Bild `docs/design/2026-12-10-zeichen-setzen/bilder/K1-Baukasten.png`.

## Absicht

Der seltene Weg für ein Zeichen ohne Katalogwort. Heute fragt der `FreiesZeichenPicker` in
DV-102-Geometrie (29 Grundzeichen, ~90 Symbole, „Details“ zugeklappt). Der Baukasten fragt in der
Reihenfolge, in der eine Führungskraft denkt, mit Wörtern statt Formen, und startet bei einer
Vorlage.

**Erfolg:** ein Wasserrettungstrupp der HiOrg in vier Griffen (Einheit · Wasserrettung · HiOrg ·
Trupp), ohne zu wissen, dass das eine „taktische Formation mit randbündiger Körpermarke“ ist. Kein
angebotener Wert ergibt ein Zeichen, das nicht zeichnet.

## Form

Ein Dialog „Eigenes Zeichen“ (antd `Modal`, Fußleiste wie die übrigen Erfassungsdialoge).

- **Kopf:** „Eigenes Zeichen“, rechts gedämpft „Vorlage: <Name> (<Kürzel>)“, wenn er bei einem
  Katalogeintrag begann.
- **Links die Vorschau** (96 px auf der Zeichenplatte) mit dem Namen darunter (`zeichenName`, z. B.
  „Taktische Formation · Hilfsorganisation · Wasserrettung · Trupp“ in Alltagswörtern). Sie zeichnet
  bei jedem Griff neu. Unter `md` steht sie oben und klebt beim Rollen (eine Zeile: Bild 56 px +
  Name), die Schritte rollen darunter.
- **Rechts die Schritte**, nummeriert, je Schritt eine Reihe Wortknöpfe (Segmentform der App,
  einfach wählbar, ein zweiter Tipp auf den gewählten hebt ihn auf):
  1. **Was ist es?** Einheit · Fahrzeug · Stelle · Person · Führung · Gefahr · Ereignis ·
     Maßnahme · Gebäude · nur Symbol
  2. **Aufgabe** (bei „Führung“: **Funktion**, bei „nur Symbol“: **Symbol**) – Suchfeld plus die
     häufigen als Knöpfe
  3. **Organisation**
  4. **Stärke** (nur, wo das Zeichen eine trägt: Einheit, Person)
  - **„Mehr: Zustand, Farbe, freies Symbol, Grundform“** eingeklappt.
- **Fuß:** links Häkchen „in der Schnellwahl anheften“ (vorgewählt), rechts „Abbrechen“ und der
  Hauptknopf je Zweck (unten).

Ein Schritt, der für das gewählte „Was“ nichts anbieten kann, fehlt ganz (keine leere Reihe). Was
nicht zeichnet, fehlt als Knopf; es gibt keine gesperrten Knöpfe.

## Abbildung der Wörter

Alles in einer reinen Datei `pages/lagekarte/baukasten.ts` (ohne React), neben `zeichenWahl.ts`,
dessen Bausteine (Vokabular, Merker, Aufwärmen, Namen) sie nutzt. Der Entwurf ist immer eine
`AnySpec`; die Schritte lesen ihren Stand aus ihr, nie aus eigenem Zustand. So liest der Baukasten
jede Vorlage (Katalog, gespeichertes Zeichen, Altzeichen über `leseEntwurf`) zurück.

### 1 Was ist es? → Grundzeichen

| Wort | Spec | Zurücklesen |
| --- | --- | --- |
| Einheit | `formation` | `formation` ohne Funktionsrolle |
| Fahrzeug | `vehicle-land` + `kfz-kategorie-1`; darunter eine zweite Reihe **Kfz · Boot · Hubschrauber · Anhänger · Krad** (`vehicle-land`, `vehicle-water`, `vehicle-air`, `trailer`, `motorized-two-wheeler`) | jede dieser Arten |
| Stelle | `circle-12` (wie `stelle` der Fachobjekte: UHS, Betreuungsstelle) | `circle-12` |
| Person | `person` | `person` ohne Funktionsrolle |
| Führung | Führungsstelle oder Führungskraft, über die Funktion in Schritt 2 (siehe dort); Organisation „Führung und Leitung“ | `formation`/`person` mit `functionRole` |
| Gefahr | `hazard` | `hazard` |
| Ereignis | `event` | `event` |
| Maßnahme | `measure` | `measure` |
| Gebäude | `building` | `building` |
| nur Symbol | freistehend (Zustand, Piktogramm, Tierzustand) | jede freistehende Spec |

Ein Wechsel übernimmt, was die neue Art zeichnet (`mitGrundzeichen`, wie heute). Die übrigen
19 Grundformen (Wechsellader, Abrollbehälter, Behälter, Fläche, Punkt, Funktionsstelle,
Spontanhelfende …) stehen unter „Mehr → Grundform“ als Auswahl mit den Namen aus
`GRUNDZEICHEN_NAMEN`; ist eine davon gewählt, zeigt Schritt 1 keinen Knopf als gewählt. Damit
bleibt der exakte DV-102-Baukasten erreichbar, wie es der übergeordnete Entwurf verlangt.

### 2 Aufgabe → Fähigkeit

- Die Aufgabe ist die **Fachaufgabe als randbündige Körpermarke** (`bodyMarks`), wie bei den
  Fachobjekten und damit bei jedem Katalogeintrag. Zeichnet die Art sie randbündig nicht, nimmt der
  Baukasten die Box (`capabilities`), dieselbe Kaskade wie `fachobjektZeichen`. Angeboten wird eine
  Aufgabe, wenn eine der beiden Fassungen zeichnet.
- **Häufige als Knöpfe** (Hub-Wörter, Reihenfolge fest): Sanität (`medical-service`) · Arzt
  (`physician`) · Betreuung (`care`) · Brandbekämpfung (`fire-fighting`) · Technische Hilfe
  (`technical-assistance`) · Bergung (`recovery`) · Wasserrettung (`water-rescue`) · ABC
  (`cbrn-protection`) · Pumpen (`pumping`) · Logistik (Fußband, `bodyVariant: foot-band`).
  „Führung“ aus K1 entfällt hier: es gibt keine Fähigkeit „Führung“ (Kommentar `FAEHIGKEIT` in
  `fachobjektZeichen.ts`), Führung ist Schritt 1 oder Organisation.
- **Suche** über alle Fähigkeiten, die das Vokabular an der Art erlaubt (rund 90), mit den Titeln
  der Bibliothek, den Hub-Wörtern und den Zusätzen P/G der Dekontamination. Treffer erscheinen als
  Knöpfe unter dem Feld; ein gewählter Treffer bleibt als Knopf stehen, auch wenn er nicht zu den
  häufigen gehört.
- Eine Aufgabe zur Zeit. Wer zwei Fähigkeiten braucht (Einsatzeinheit), nimmt den Katalog oder
  „Mehr → freies Symbol“.

**Bei „Führung“ heißt Schritt 2 „Funktion“:** als Führungsstelle Einsatzleitung · Abschnitt ·
Unterabschnitt (`formation` in „Führung und Leitung“: `functionRole` `incident-command`, ohne
Rolle wie der Katalogeintrag „EA“, `incident-subsection-command` mit „UEAL“), als Person
Einsatzleiter · Abschnittsleiter · LNA · OrgL · Führungskraft (`person` mit `incident-commander`
„EL“, `incident-section-commander` „EAL“, `lead-emergency-physician`,
`organizational-incident-commander`, `leader`). Nicht angeboten: `incident-section-command-north`
(die Bibliothek schreibt „Nord“ fest hinein) und `technical-incident-commander` (trägt zusätzlich
„AW“). Namen als Hub-Tabelle; was nicht zeichnet, fällt weg.

**Bei „nur Symbol“ heißt Schritt 2 „Symbol“:** Suche über den freistehenden Vorrat
(`symbolOptionen(null)`, rund 330), Treffer als Kacheln mit Bild und Namen wie heute; ohne Begriff
die zuletzt im Baukasten gewählten freistehenden Symbole, sonst ein Hinweis „Symbol suchen“.
Schritte 3, 4 und „Mehr“ entfallen.

### 3 Organisation

Feuerwehr · HiOrg · THW · Polizei · Bundeswehr · Führung · Gefahrenabwehr · Zivil · keine
(`organization`; Kurzwörter als Hub-Tabelle, voller Name aus `ORGANIZATION_LABELS` als
`aria-label`). „keine“ entfernt das Feld. Bei „Führung“ in Schritt 1 ist „Führung“ vorgewählt.

### 4 Stärke

Trupp · Staffel · Gruppe · Zug · Verband I · Verband II · Verband III (`strength` bzw.
`unitGrouping`, Namen aus `STRENGTH_LABELS`/`UNIT_GROUPING_LABELS`). Nur, wo das Vokabular an der
Art eine erlaubt (heute `formation` und `person`).

### Mehr

- **Zustand:** Auswahl mit Suche über die Zustände, die das Vokabular erlaubt (`states`).
- **Farbe:** wie heute, nur Palette und nur, wo das Zeichen eine Füllung trägt.
- **Freies Symbol:** Fähigkeit als Box im Zeichen (`capabilities`), Auswahl mit Suche.
- **Grundform:** siehe Schritt 1.

Jede Auswahl fragt das Vokabular am Entwurf ohne ihren eigenen Wert (wie `detailOptionen`); die
Ergebnisse sind je Entwurf gemerkt und laufen über das vorhandene Aufwärmen.

## Zweck und Ausgang

Ein Dialog, drei Zwecke (Prop `zweck`):

| Zweck | Tür | Hauptknopf | Ergebnis |
| --- | --- | --- | --- |
| `setzen` | Schnellwahl am Kartenknopf „Zeichen“ (Tür A), „Eigenes Zeichen zusammensetzen …“ | **Stempeln** | startet den Stempel mit dem Zeichen (heute `onPlatzieren` des `ZeichenWahlDialog`) |
| `hier` | Schnellwahl am Punkt (Tür B, LLH-2576) | **Setzen** | legt das Zeichen am Punkt an |
| `tauschen` | „Zeichen tauschen …“ in der Auswahl (LLH-2577) | **Übernehmen** | ersetzt das Zeichen, Bezeichnung und Ort bleiben |

- **Vorlage:** bei `setzen`/`hier` der in der Schnellwahl hervorgehobene Treffer, wenn ein Begriff
  getippt war, sonst leer (keine Art gewählt, Vorschau „Was ist es?“). Bei `tauschen` das Zeichen
  selbst.
- **Anheften:** vorgewählt; beim Hauptknopf `heftAn(zeichenSpec)` aus `angeheftet.ts` (LLH-2577).
  Beim Tauschen ebenfalls angeboten, aber nicht vorgewählt (wer tauscht, korrigiert meist ein
  Einzelstück).
- **Enter** im Dialog drückt den Hauptknopf, solange ein Zeichen steht; Esc und „Abbrechen“
  verwerfen. Ohne Zeichen (noch keine Art) ist der Hauptknopf gesperrt.
- Der Name des Stempels und der Quittung ist der Katalogname, wenn das Ergebnis einem
  Katalogeintrag gleicht (`stempelName`), sonst `zeichenName`.

## Was entfällt

- `FreiesZeichenPicker.tsx` und `ZeichenWahlDialog.tsx` samt Tests. Was die Schnellwahl daraus
  nutzt (`ZeichenAufPlatte`, `kachelStil`, `kachelFarben`, `KACHEL_BILD`), zieht in eine eigene
  Datei `zeichenKachel.tsx`.
- `zeichenWahl.ts` bleibt (Vokabular, Namen, Aufwärmen); was nur der Picker brauchte
  (`mitSymbol` für Box-Symbole, `KEINE_DETAILS`), wird nach Verwendung entschieden.

## Abgrenzung zu den Nachbaraufgaben (laufen parallel)

- **LLH-2576** (Tür B) ersetzt `ZeichenHierDialog` und hängt „Eigenes Zeichen …“ am Punkt
  vorerst an den `ZeichenWahlDialog`; wer zuletzt merged, tauscht ihn gegen diesen Dialog mit
  `zweck: 'hier'`.
- **LLH-2577** (Auswahl, Anheften) baut den Inspector um und liefert `angeheftet.ts`
  (`heftAn`, `isAngeheftet`, …); „Zeichen tauschen …“ öffnet vorerst den `ZeichenWahlDialog` mit
  `vorlage`/`zweck`, danach diesen.
- Gemeinsame Schnittstelle: `{ offen, vorlage: string | null, zweck: 'setzen' | 'hier' |
  'tauschen', quelle: 'maus' | 'touch', onFertig(zeichenSpec, { anheften }), onAbbrechen }`.

## Prüfung

- **Wächter „kein angebotener Wert zeichnet nicht“** (`baukasten.test.ts`): für jede Art aus
  Schritt 1 und jede Kombination der angebotenen Knöpfe eines Schritts mit dem Startentwurf der Art
  zeichnet die Spec (`drawAnySpec` wirft nicht, `freiesZeichen(…).vereinfacht` ist falsch); dazu
  jede Vorlage des Wortkatalogs: jeder Knopf, der an ihr angeboten wird, zeichnet.
- **Akzeptanz Wasserrettungstrupp** (Komponententest): Einheit · Wasserrettung · HiOrg · Trupp →
  Spec `formation` + `hilfsorganisation` + `trupp` + Körpermarke `water-rescue`; Stempeln
  übergibt sie.
- **Zurücklesen:** jeder Katalogeintrag als Vorlage zeigt in Schritt 1–4 die erwarteten Knöpfe
  gewählt (RTW: Fahrzeug/Kfz · Sanität · HiOrg).
- Bestehende e2e mit dem Picker (`ZeichenWahlDialog`, Inspector) ziehen nach; Handy 390 px und
  Handschuh-Dichte: Knöpfe in `controlHeight`, Dialog ohne waagerechtes Rollen.
- Kapitel `lagekarte` und Bild `taktisches-zeichen` ziehen mit (Mitänderungsregel).

## Offen

- Katalog-Feinabstimmung bleibt bei LLH-2575/2579; der Baukasten erfindet keine Katalogwörter.
- Ob Tauschen auch über die Schnellwahl laufen soll (Katalogwort statt Baukasten), entscheidet
  LLH-2577.
