# LLH-2424 Schicht länger als 24 h: ungewöhnlich statt gesperrt — Design

Stand 04.12.2026, Route `entwurf` (E3: Backend und Frontend; E1: Obergrenze, Ziehen im Raster).
Lösungsweg abgestimmt mit Ruben am 04.12.2026 (vier Punkte, alle wie empfohlen).
Zunder: https://zunder.rubeen.dev/#/aufgabe/pyuu1mz0oo3sjjdmotts6ng5

## Ausgangslage

Nachzug aus LLH-2276 (Regel „Drei Sorten Grenze“, `frontend/AGENTS.md`, Bedien-Leitlinie). Der
Schichtplan lehnt einen Block über 24 h ab: 400 „Eine Schicht dauert höchstens 24 Stunden“ beim
Anlegen, 422 beim Ändern, Fehlerzeile beim Einlesen, „Zwischen 10 min und 24 h“ an der Länge je
Schicht und an der Schichtlänge eines Postens der Vorplanung, 422 „Das Schichtmodell ergibt
Schichten über 24 Stunden“ beim Erzeugen.

## Befund: Plausibilität, keine Daten- oder Zustandsgrenze

| Stelle | Was sie über die Länge annimmt |
| --- | --- |
| Tabelle `einsatz_planschicht` (0277) und die der Vorplanung | nur `bis > von`; die 24 h prüft allein Rust |
| `kopplung.rs` (Fälligkeit laut Plan) | nächster Wechselpunkt nach dem Anker, beliebig weit; die Ablösung erlaubt selbst Schichten bis 7 Tage (`abloesung::RHYTHMUS_MAX_MINUTEN`) |
| `wechselpunkte.rs`, `hinweis.rs` | Beginn und Ende als Zeitpunkte, Vorschau 24 h, Rückschau 12 h; die Länge des Blocks spielt keine Rolle |
| `pruefung.rs` | Dienststrecken beliebiger Länge; ein Block über 24 h mit Personen bekommt den Befund „Dienst“ (Höchstdienst ≤ 24 h), der nie sperrt |
| Servertexte, Excel-Mappe | `Zeitstil::zeitraum` nennt das Ende mit Tag, sobald es auf einem anderen Ortstag liegt |
| Raster im Client (`raster.ts`) | eine durchgehende Zeitachse („Eine Spanne darf mehrere Tage umfassen“); Lage, Breite, Sortierung, „jetzt/als Nächstes“ und Stundensummen stimmen bei jeder Länge |

**Einzige echte Schwäche ist die Anzeige:** Kachel, Tooltip, `aria-label`, Schatten beim Ziehen,
Handy-Liste im Einsatz und der Druck zeigen nur Uhrzeiten. Ein Block von genau 24 h steht schon
heute als „0600–0600“ da; 30 h stünden als „0600–1200“ und läsen sich wie 6 h.

**Entscheidung:** Die Grenze ist Sorte „ungewöhnlich“. Der Server nimmt an, die Oberfläche fragt
einmal nach, und die Anzeige nennt bei langen Blöcken den Tag des Endes.

## Ziele, Nicht-Ziele

- **Ziel:** Ein Block über 24 h lässt sich auf jedem Weg anlegen und ändern; wer ihn aus Versehen
  eingibt, merkt es vor dem Speichern; wer ihn sieht oder druckt, liest ihn richtig.
- **Nicht-Ziel:** das Schichtmodell (bis 7 Tage, eigener Dialog), die Grenzwerte Höchstdienst und
  Mindestruhe (bleiben 60 bis 1440 bzw. 0 bis 1440), die 14 Tage der Vorplanung (eigener Kandidat
  aus LLH-2276), ein Spurenlayout für die Pause-Zeile.
- **Darf nicht passieren:** dass ein langer Block angelegt wird und danach wie ein kurzer aussieht.

## Ansätze

1. **Sperre lassen und begründen.** Entfällt: nichts im Code braucht die Grenze, und ein
   Bereitschaftsblock über ein Wochenende ist fachlich möglich.
2. **Server nimmt an, Oberfläche fragt einmal nach, Anzeige nennt den Tag** (gewählt). Entspricht
   der Regel aus LLH-2276; die Schwelle bleibt die heutige Grenze.
3. **Server fragt selbst** (409 mit Grund, zweiter Versuch mit Flag). Entfällt: Die Dauer kennt die
   Oberfläche selbst; der „bestätigte zweite Versuch“ ist für Wissen da, das nur der Server hat
   (`src/AGENTS.md`, Statuscode-Konvention).

Von Ruben am 04.12.2026 gewählt: keine neue harte Obergrenze für einen Block (statt 7 Tage);
Rückfrage-Band am Raster (statt ohne Rückfrage zu senden); alle Stellen in einem PR, auch „Blöcke
erzeugen“ und die Schichtlänge des Postens (statt Folgeaufgabe); Ende mit Tag ab 24 h (statt bei
jedem Tageswechsel).

## Entwurf

### Schwelle

`BLOCK_MAX_MINUTEN` wird zu `BLOCK_UEBLICH_MAX_MINUTEN = 1440` („darüber ungewöhnlich“), mit
Spiegel `SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN` in `frontend/src/api/eingabegrenzen.ts` und Zeile in
`tests/eingabegrenzen_spiegel.rs`. **Mehr als** 24 h fragt nach; genau 24 h nicht.

### Server

- `zerlegung::pruefe_zeitraum`: Raster und Mindestlänge bleiben (400, beim Ändern 422 wie bisher);
  die Höchstlänge entfällt. Gilt für Anlegen und Ändern im Einsatz und in der Vorplanung (geteilte
  Helfer in `routes/abloesung_schichtplan.rs`, `plan_repo.rs`).
- **Einlesen** (`uebernahme/datei.rs`): Eine Zeile über 24 h ist in der Vorschau ein **Hinweis**
  („Die Schicht dauert 30 h“) statt eines Fehlers. Die Vorschau mit „Übernehmen“ ist die
  Rückfrage.
- **„Blöcke erzeugen“** (`zerlegung::zerlege`): Die 422 „Das Schichtmodell ergibt Schichten über
  24 Stunden“ entfällt; das Modell wurde in seinem eigenen Dialog bewusst gesetzt.
- **Länge je Schicht und Schichtlänge eines Postens** (`zerlegung::pruefe_laenge`,
  `routes/planung.rs`): 10 min bis **7 Tage** (`abloesung::RHYTHMUS_MAX_MINUTEN`) im
  5-Minuten-Raster. Das ist dieselbe Grenze wie der Rhythmus des Schichtmodells, der in dieselbe
  Zerlegung läuft, und hält die Rechnung im darstellbaren Bereich. Ein einzelner Block bleibt ohne
  Obergrenze (Jahresbereich 2000 bis 2100 der Zeitpunkte).
- Kein neues Wire-Feld. Kommentare und OpenAPI-Texte „10 min bis 24 h“ nachziehen, Typ-Codegen
  laufen lassen.
- **Nachtrag aus der Umsetzung (04.12.2026):** „Keine Migration“ stimmte nicht. Die Schichtlänge
  eines Postens der Planung trägt in der Datenbank ein CHECK bis 1440 min (Migration 0296); der
  Server hätte 48 h angenommen und die Datenbank abgelehnt. Migration 0425 hebt die Regel auf
  10 080 min, als Spaltentausch ohne Tabellenumbau. Die Blöcke selbst hatten nie eine Obergrenze in
  der Datenbank.

### Oberfläche: nachfragen

Baustein ist `components/ungewoehnlich.tsx`. Der Grund nennt die Dauer in der Form von
`anzeige/dauer` ohne Tage („dauert 30 h“, „dauert 54 h“).

- **Block-Dialog** (`SchichtplanBlockDialog.tsx`, im Einsatz und in der Vorplanung):
  `useUngewoehnlich` auf dem Zeitraum (Vergleich über `valueOf` beider Enden);
  `UngewoehnlichHinweis` am Feld „Zeit“; der erste Druck sendet nicht und setzt den Fokus auf das
  Feld, der Knopf heißt dann „Trotzdem anlegen“ bzw. „Trotzdem speichern“. Beim Ändern fragt der
  Dialog nur, wenn sich die **Dauer** ändert: wer an einem schon langen Block nur Personen oder
  Notiz ändert, wird nicht erneut gefragt.
- **„Blöcke erzeugen“** (`SchichtenErzeugenDialog.tsx`): dieselbe Rückfrage an „Länge je Schicht“,
  wenn die **eingegebene** Länge über 24 h liegt („Trotzdem erzeugen“). Kommt die Länge aus dem
  Schichtmodell oder vom Posten, fragt der Dialog nicht: der Wert wurde dort gesetzt, wo er
  herkommt. Feldgrenze 10 min bis 7 d.
- **Schichtlänge des Postens** (`PlanungPostenDialog.tsx`, `planungRegeln.ts`): dieselbe Rückfrage
  am Feld („Trotzdem speichern“), Feldgrenze 10 min bis 7 d; nur wenn sich der Wert ändert.
- **Ziehen im Raster** (`SchichtplanEditor.tsx`): Ergibt ein Zug (neu aufziehen, Kante ziehen)
  eine Dauer über 24 h, die der Block vorher nicht hatte, wird nicht gesendet. Über dem Raster, an
  der Stelle des Zug-Fehlers, steht `UngewoehnlichRueckfrage`: „Block ‚RTW 1‘ dauert 30 h.“ mit
  „Trotzdem ändern“ bzw. „Trotzdem anlegen“ und „Verwerfen“. Bis zur Antwort bleibt der Block, wo
  er war. Ein weiterer Zug, ein Dialog oder ein Wechsel der Ansicht verwirft die Rückfrage.
  Verschieben ohne Längenänderung, Strg/Alt-Kopie und „Als nächsten Block kopieren“ fragen nicht:
  die Dauer ist schon bestätigt.

### Oberfläche: Anzeige

Ein Formatierer für den Zeitraum eines Blocks an einer Stelle (bei den Rasterhelfern): unter 24 h
wie heute „0600–1400“; **ab 24 h** das Ende mit Tag über `tagUndUhrzeit` („0600–051200“ bzw.
„06:00–05.12. 12:00“). Er ersetzt die getrennte Uhrzeit von Beginn und Ende in Kachel, Tooltip,
`aria-label`, Schatten beim Ziehen, Name des Kontextmenüs, Handy-Liste im Einsatz und in der Spalte
„Zeit“ des Drucks (`ausgabe/SchichtplanBlaetter.tsx`). Die Handy-Liste der Vorplanung zeigt schon
Tag und Uhrzeit und bleibt.

### Regeln und Doku

- `frontend/src/kraefte/AGENTS.md`, Absatz „Schichtplan“: ein Satz zur Sorte (über 24 h
  ungewöhnlich, Schwelle aus dem Spiegel, Zeitraum eines Blocks nur über den gemeinsamen
  Formatierer). Die Anforderung „höchstens 24 Stunden“ der eingefrorenen Spec `kraefte-schichtplan`
  ist damit überholt.
- Anwenderdoku: `docs/anwender/kapitel/abloesung.md` (Block anlegen, Ziehen, „Blöcke erzeugen“,
  Einlesen) und `vorplanung.md` (Schichtlänge), nach der Mitänderungsregel in
  `docs/anwender/AGENTS.md`.

## Tests

- Rust: `zerlegung` (über 24 h ist gültig, Länge bis 7 d, Modell mit 48 h ergibt Blöcke),
  `tests/schichtplan.rs` (Anlegen und Ändern über 24 h), `tests/schichtplan_import.rs` (Hinweis
  statt Fehler, Übernehmen geht), `tests/planung.rs` (Schichtlänge über 24 h), Spiegel.
- Vitest: Block-Dialog (Hinweis, erster Druck sendet nicht, zweiter sendet; kein Fragen bei
  unveränderter Dauer), Erzeugen-Dialog, Posten-Dialog, Editor (Band bei Zug über 24 h,
  „Verwerfen“ sendet nichts, Verschieben fragt nicht), Formatierer (unter, genau, über 24 h; beide
  Darstellungen), Druckblatt.
- Bilder: Block-Dialog mit Rückfrage, Band am Raster, Kachel und Druck eines 30-h-Blocks.

## Dem Bauenden überlassen

Name und Ort des Formatierers, die Form des wartenden Zugs im Editor-Zustand, der genaue Wortlaut
der Hinweise innerhalb der Form „dauert <Dauer>“.
