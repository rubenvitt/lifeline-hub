# LLH-2424 Schicht über 24 h: ungewöhnlich statt gesperrt — Umsetzungsplan

> **Für den Ausführenden:** Umsetzung mit `superpowers:executing-plans` im Main-Loop, jede Aufgabe
> per `superpowers:test-driven-development`. Schritte sind Kästchen (`- [x]`) zum Abhaken.

**Ziel:** Ein Block über 24 h lässt sich im Schichtplan und in der Vorplanung auf jedem Weg anlegen
und ändern; die Oberfläche fragt einmal nach, und die Anzeige nennt ab 24 h den Tag des Endes.

**Architektur:** Der Server streicht die Höchstlänge aus `pruefe_zeitraum` und behält die Schwelle
als benannte Konstante mit Spiegel. Die Oberfläche fragt über `components/ungewoehnlich.tsx` nach
(Dialoge mit `useUngewoehnlich`, Zug im Raster mit `UngewoehnlichRueckfrage`). Ein Formatierer
bildet den Zeitraum eines Blocks für Raster, Liste und Druck.

**Technik:** Rust (axum, sqlx, chrono), React mit Ant Design, Vitest, dayjs.

**Entwurf:** `docs/superpowers/specs/2026-12-04-pyuu1mz0-schicht-ueber-24h-design.md` (freigegeben
04.12.2026).

## Globale Vorgaben

- Schwelle: **mehr als** 1440 min fragt nach; **ab** 1440 min zeigt die Anzeige das Ende mit Tag.
- Längenfelder („Länge je Schicht“, Schichtlänge des Postens): 10 min bis 10 080 min
  (`abloesung::RHYTHMUS_MAX_MINUTEN`, Spiegel `ABLOESUNG_RHYTHMUS_MAX_MINUTEN`), Raster 5 min.
- Mindestlänge 10 min, Raster 5 min und „Ende nach Beginn“ bleiben Sperren mit ihren Statuscodes.
- Grund in Achtung, nie Rot; Wortlaut „dauert <Dauer>“ mit `dauer(minuten)` ohne Tage („dauert 30 h“).
- Kein neues Wire-Feld, kein neues Enum. Eine Migration kam in der Umsetzung dazu (0423, Nachtrag
  in Task 1): das CHECK der Schichtlänge eines Planungs-Postens.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`); Prosa deutsch.
- Statuscodes nach `src/AGENTS.md`, „Statuscode-Konvention“; Typ-Codegen nach jeder Änderung an
  OpenAPI-Texten (`scripts/check-typ-codegen.sh`).
- Commits tragen `Zunder: https://zunder.rubeen.dev/#/aufgabe/pyuu1mz0oo3sjjdmotts6ng5`.

## Prüfschwerpunkte

1. **Genau 24 h:** fragt nicht nach, zeigt aber das Ende mit Tag (Aufgabe 3, Aufgabe 4).
2. **Langer Block, Dauer unverändert:** Personen, Notiz, Posten ändern oder verschieben fragt nicht
   (Aufgabe 4, Aufgabe 6).
3. **Wartende Rückfrage am Raster, Block inzwischen weg oder anders:** das Band verschwindet, wenn
   der Block nicht mehr im Plan steht; ein veralteter Stand endet als Fehler über dem Raster, nicht
   still (Aufgabe 6).
4. **Einlesen mit langer Zeile und zugleich einer Fehlerzeile:** der Hinweis sperrt nicht, der
   Fehler sperrt weiter (Aufgabe 2).
5. **Länge über 7 d im Längenfeld:** Feldfehler mit den Grenzen, keine Rückfrage (Aufgabe 5).

---

### Task 1: Server nimmt Blöcke über 24 h an

**Dateien:**
- Ändern: `src/abloesung/schichtplan/mod.rs` (Konstante), `src/abloesung/schichtplan/zerlegung.rs`,
  `src/routes/abloesung_schichtplan.rs` (Kommentare), `src/routes/planung.rs:119-123` (Meldung),
  `frontend/src/api/eingabegrenzen.ts`, `tests/eingabegrenzen_spiegel.rs`
- Neu (Nachtrag aus der Umsetzung): `migrations/0423_planung_posten_schichtlaenge_7_tage.sql`
  hebt das CHECK der Schichtlänge eines Postens von 1440 auf 10 080 min; der Entwurf kannte die
  Regel in der Datenbank nicht. Test: `db::tests::migration_0423_planung_posten_schichtlaenge_bis_7_tage`.
- Tests: `src/abloesung/schichtplan/zerlegung.rs` (Modul `tests`), `tests/schichtplan.rs`,
  `tests/planung.rs`; angepasst, weil sie die alte Grenze festhielten:
  `routes::abloesung_schichtplan::tests::zeitraum_grenzen_sind_400` und die Feldprüfungen in
  `tests/schichtplan.rs`.

**Schnittstellen:**
- Liefert: `schichtplan::BLOCK_UEBLICH_MAX_MINUTEN: i64 = 1_440` (ersetzt `BLOCK_MAX_MINUTEN`);
  `SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN = 1_440` in `eingabegrenzen.ts`;
  `pruefe_laenge(minuten) -> Result<i64, AppError>` gültig für 10..=10 080 im Raster.

- [x] **Schritt 1: Tests zuerst.** In `zerlegung.rs`:
  `zeitraum_raster_und_laenge` — `pruefe_zeitraum(14:00, Folgetag 14:05)` und ein Zeitraum von 54 h
  sind `Ok`; `pruefe_laenge` nimmt 1445 und 10 080, lehnt 5, 12 und 10 085 ab.
  `rhythmus_und_grenzen` — Modell `Rhythmus { minuten: 2880 }` über 48 h ergibt **einen** Block
  statt 422. In `tests/schichtplan.rs` neuer Test
  `block_ueber_24_stunden_wird_angelegt_und_geaendert`: POST mit 30 h → 201; PATCH desselben Blocks
  auf 54 h → 200; PATCH auf 5 min → 422. In `schichten_erzeugen_aus_laenge_und_schichtmodell` die
  Schleife auf `[5, 10085, 62]`; zusätzlich Länge 1800 über 60 h → zwei Blöcke. In
  `tests/planung.rs` neuer Test `schichtlaenge_ueber_24_stunden_wird_gespeichert`: Posten mit
  `schichtlaenge_minuten: 2880` → angelegt; `10085` → 400. In `tests/eingabegrenzen_spiegel.rs` die
  Zeile `("SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN", BLOCK_UEBLICH_MAX_MINUTEN als usize)`.
- [x] **Schritt 2: Rot sehen.** `cargo test --lib zerlegung` und
  `cargo test --test schichtplan --test planung --test eingabegrenzen_spiegel`.
- [x] **Schritt 3: Umsetzen.** Konstante umbenennen (Kommentar: „Bis hierher üblich; darüber fragt
  die Oberfläche nach, LLH-2424“). `pruefe_zeitraum` ohne Höchstlänge. `pruefe_laenge` gegen
  `BLOCK_MIN_MINUTEN..=crate::abloesung::RHYTHMUS_MAX_MINUTEN`. In `zerlege` die 422 „Das
  Schichtmodell ergibt Schichten über 24 Stunden“ streichen. Meldung in `routes/planung.rs` mit der
  neuen Obergrenze. Kopfkommentare „10 min bis 24 h“ in `zerlegung.rs`, `routes/abloesung_schichtplan.rs`
  und der Tabellenkommentar bleibt (Migration ist Geschichte). Spiegelkonstante in
  `eingabegrenzen.ts` anlegen.
- [x] **Schritt 4: Grün sehen** (Kommandos aus Schritt 2), dann `scripts/check-typ-codegen.sh`.
- [x] **Schritt 5: Commit** `feat(schichtplan): Server nimmt Blöcke über 24 h an (LLH-2424)`.

### Task 2: Einlesen meldet einen Hinweis statt eines Fehlers

**Dateien:**
- Ändern: `src/abloesung/schichtplan/uebernahme/datei.rs:393`
- Tests: `src/abloesung/schichtplan/uebernahme/datei.rs` (Modul `tests`),
  `tests/schichtplan_import.rs`

**Schnittstellen:**
- Nutzt: `BLOCK_UEBLICH_MAX_MINUTEN`, `ImportMeldung::hinweis(Some(nr), text)`,
  `crate::zeitdarstellung::dauer_text(minuten)`.

- [x] **Schritt 1: Tests zuerst.** Einheitstest in `datei.rs`: eine Zeile mit 30 h ergibt den Block
  und genau einen Hinweis „Die Schicht dauert 30 h“; eine Zeile mit genau 24 h keinen. In
  `tests/schichtplan_import.rs` neuer Test `lange_schicht_ist_hinweis_und_wird_uebernommen`: Datei
  mit einer 30-h-Zeile → Vorschau ohne Fehler, Meldung der Stufe Hinweis, Übernehmen legt den Block
  an. In `fehler_sperren_das_uebernehmen_und_unlesbares_ist_400` eine 30-h-Zeile neben die
  Fehlerzeile legen: weiter gesperrt (Prüfschwerpunkt 4).
- [x] **Schritt 2: Rot sehen.** `cargo test --lib uebernahme::datei` und
  `cargo test --test schichtplan_import`.
- [x] **Schritt 3: Umsetzen.** Nach `pruefe_zeitraum` die Dauer gegen die Schwelle prüfen und den
  Hinweis anhängen.
- [x] **Schritt 4: Grün sehen.**
- [x] **Schritt 5: Commit** `feat(schichtplan): lange Schicht beim Einlesen als Hinweis (LLH-2424)`.

### Task 3: Zeitraum eines Blocks an einer Stelle bilden

**Dateien:**
- Neu: `frontend/src/abloesung/schichtplan/blockZeit.ts`, `blockZeit.test.ts`
- Ändern: `SchichtplanRaster.tsx` (Kachel 687, Tooltip und `aria-label` 704–705, Schatten 598,
  Menüname 383), `SchichtplanListe.tsx:76`, `SchichtplanEditor.tsx` (267, 482, 519),
  `ausgabe/SchichtplanBlaetter.tsx:68-69`
- Tests: `blockZeit.test.ts`, `SchichtplanRaster.test.tsx`, `ausgabe/SchichtplanBlaetter.test.tsx`

**Schnittstellen:**
- Liefert:
  `blockZeitraum(vonMs: number, bisMs: number, konv: AnzeigeKonventionen): string` — unter 1440 min
  `uhrzeit(von)–uhrzeit(bis)`, ab 1440 min `uhrzeit(von)–tagUndUhrzeit(bis)`;
  `langeDauerGrund(minuten: number): string | null` — über der Schwelle `dauert ${dauer(minuten)}`,
  sonst `null`;
  `dauerMinutenVon(vonMs: number, bisMs: number): number`.
  Raster und Liste bekommen die Prop `formatZeitraum: (von: number, bis: number) => string`;
  `formatZeit` bleibt für den Beginn eines kurzen Blocks.

- [x] **Schritt 1: Tests zuerst.** `blockZeit.test.ts`: 8 h → „0600–1400“; genau 24 h →
  „0600–050600“ (taktisch) und „06:00–05.12. 06:00“ (Datum); 30 h → „0600–051200“;
  `langeDauerGrund(1440)` ist `null`, `langeDauerGrund(1800)` ist „dauert 30 h“,
  `langeDauerGrund(1445)` ist „dauert 24 h 05 min“. `SchichtplanRaster.test.tsx`: ein 30-h-Block trägt den Zeitraum mit Tag in
  Kachel und `aria-label`. `SchichtplanBlaetter.test.tsx`: Spalte „Zeit“ eines 30-h-Blocks nennt
  den Tag des Endes.
- [x] **Schritt 2: Rot sehen.** `mise exec -- pnpm -C frontend vitest run src/abloesung/schichtplan`.
- [x] **Schritt 3: Umsetzen.** Der Editor baut `formatZeitraum` aus `blockZeitraum`; die Vorplanung
  behält in der Handy-Liste ihr `tagUndUhrzeit` für beide Enden (`adapter.liste.formatZeit` wird
  dort zu beiden Enden zusammengesetzt).
- [x] **Schritt 4: Grün sehen.**
- [x] **Schritt 5: Commit** `feat(schichtplan): Ende eines Blocks ab 24 h mit Tag (LLH-2424)`.

### Task 4: Block-Dialog fragt nach

**Dateien:**
- Ändern: `frontend/src/abloesung/schichtplan/SchichtplanBlockDialog.tsx`
- Tests: `SchichtplanBlockDialog.test.tsx`

**Schnittstellen:**
- Nutzt: `useUngewoehnlich`, `UngewoehnlichHinweis`, `trotzdemText`
  (`components/ungewoehnlich.tsx`), `langeDauerGrund`, `dauerMinutenVon` (Aufgabe 3).

- [x] **Schritt 1: Tests zuerst.** Neuer Block `describe('SchichtplanBlockDialog · lange Schicht
  (LLH-2424)')`: (a) Anlegen mit 30 h zeigt am Feld „Zeit“ „dauert 30 h“ (`data-ungewoehnlich`);
  der erste Druck auf „Anlegen“ ruft `onSpeichern` nicht und der Knopf heißt „Trotzdem anlegen“;
  der zweite ruft es mit `von`/`bis`. (b) Nach dem ersten Druck die Zeit auf 36 h ändern: Knopf
  heißt wieder „Anlegen“, der nächste Druck fragt erneut. (c) Genau 24 h: kein Hinweis, der erste
  Druck sendet. (d) Bestehender 30-h-Block, nur die Notiz geändert: kein Hinweis, „Speichern“
  sendet beim ersten Druck. (e) Bestehender 8-h-Block auf 30 h: „Trotzdem speichern“.
- [x] **Schritt 2: Rot sehen.**
  `mise exec -- pnpm -C frontend vitest run src/abloesung/schichtplan/SchichtplanBlockDialog.test.tsx`.
- [x] **Schritt 3: Umsetzen.** Hook auf dem beobachteten Zeitraum; `pruefe` liefert `null`, wenn
  der Zeitraum ungültig ist oder die Dauer der des gespeicherten Blocks gleicht; `gleich` über
  `valueOf` beider Enden. In `speichern` vor dem Senden `vorAbsenden(w.zeit)`; bei `false`
  `Promise.reject` (der Dialog bleibt offen) und Fokus auf das Feld „Zeit“. `erfassenText` über
  `trotzdemText`. Hinweis als `extra` des Feldes.
- [x] **Schritt 4: Grün sehen.**
- [x] **Schritt 5: Commit** `feat(schichtplan): Block-Dialog fragt bei über 24 h nach (LLH-2424)`.

### Task 5: „Blöcke erzeugen“ und Schichtlänge des Postens

**Dateien:**
- Ändern: `frontend/src/abloesung/schichtplan/SchichtenErzeugenDialog.tsx`,
  `frontend/src/planung/planungRegeln.ts:32-34`, `frontend/src/planung/PlanungPostenDialog.tsx`
- Tests: `SchichtenErzeugenDialog.test.tsx`, `frontend/src/planung/PlanungPostenDialog.test.tsx`
  (anlegen, falls es sie nicht gibt)

**Schnittstellen:**
- Nutzt: `ABLOESUNG_RHYTHMUS_MAX_MINUTEN`, `langeDauerGrund`, `useUngewoehnlich`.

- [x] **Schritt 1: Tests zuerst.** Erzeugen-Dialog: Länge „30 h“ zeigt „dauert 30 h“ am Feld, der
  erste Druck sendet nicht und der Knopf heißt „Trotzdem erzeugen“, der zweite sendet
  `laenge_minuten: 1800`; Länge „169 h“ ist Feldfehler „Zwischen 10 min und 168 h“ ohne Rückfrage
  (Tage kennt die Eingabe nicht);
  ohne eingegebene Länge (Schichtmodell oder Vorgabe des Postens) keine Rückfrage. Posten-Dialog:
  Schichtlänge „48 h“ fragt einmal („Trotzdem speichern“ bzw. „Trotzdem anlegen“); ein Posten, der
  schon 48 h trägt und nur die Bezeichnung ändert, fragt nicht.
- [x] **Schritt 2: Rot sehen.** `mise exec -- pnpm -C frontend vitest run
  src/abloesung/schichtplan/SchichtenErzeugenDialog.test.tsx src/planung`.
- [x] **Schritt 3: Umsetzen.** `LAENGE_MAX` und `schichtlaengeRegeln` auf
  `ABLOESUNG_RHYTHMUS_MAX_MINUTEN`; Kommentare „wie der Server“ auf `pruefe_laenge` richten. Hook
  auf den geparsten Minuten des Feldes, sonst wie Aufgabe 4.
- [x] **Schritt 4: Grün sehen.**
- [x] **Schritt 5: Commit** `feat(schichtplan): Längenfelder bis 7 d mit Rückfrage über 24 h (LLH-2424)`.

### Task 6: Zug im Raster fragt mit einem Band

**Dateien:**
- Ändern: `frontend/src/abloesung/schichtplan/SchichtplanEditor.tsx` (`onAnlegen`, `onAendern`,
  Stelle des `zugFehler`)
- Tests: `frontend/src/abloesung/schichtplan/planEditor.cases.tsx` (gemeinsamer Satz für Einsatz
  und Vorplanung)

**Schnittstellen:**
- Nutzt: `UngewoehnlichRueckfrage`, `langeDauerGrund`, `dauerMinutenVon`.
- Zustand im Editor: `zugFrage: { blockId: number | null; grund: string; bestaetigen: string;
  ausfuehren: () => void } | null`.

- [x] **Schritt 1: Tests zuerst** (neuer `describe('Zug über 24 h (LLH-2424)')`): (a) die Endkante
  von Block A so ziehen, dass er 30 h dauert: `update` wird nicht gerufen, über dem Raster steht
  die Rückfrage (`data-lfh="ungewoehnlich-rueckfrage"`) mit „dauert 30 h“ und dem Namen des
  Postens; „Trotzdem ändern“ ruft `update` mit Version und `bis`. (b) „Verwerfen“ ruft nichts und
  räumt das Band. (c) Ein zweiter Zug, der unter 24 h bleibt, räumt das Band und sendet.
  (d) Einen schon 30 h langen Block um eine Stunde verschieben: sendet sofort. (e) Verschwindet der
  Block aus dem Plan, während das Band steht, verschwindet das Band.
- [x] **Schritt 2: Rot sehen.** `mise exec -- pnpm -C frontend vitest run
  src/abloesung/schichtplan/SchichtplanAnsicht.test.tsx src/planung/PlanungSchichtplan.test.tsx`.
- [x] **Schritt 3: Umsetzen.** `onAnlegen` und `onAendern` prüfen die neue Dauer; über der
  Schwelle und anders als die bisherige Dauer wird `zugFrage` gesetzt statt gesendet. Das Band
  steht an der Stelle des Zug-Fehlers; ein neuer Zug, das Öffnen eines Dialogs und ein Wechsel des
  Plans räumen es. `onKopieren` und `kopiereStill` bleiben ohne Rückfrage.
- [x] **Schritt 4: Grün sehen.**
- [x] **Schritt 5: Commit** `feat(schichtplan): Zug über 24 h fragt am Raster nach (LLH-2424)`.

### Task 7: Regeln, Doku, Gates, Bilder

**Dateien:**
- Ändern: `frontend/src/kraefte/AGENTS.md` (Absatz „Schichtplan“),
  `docs/anwender/kapitel/abloesung.md` (Block anlegen und ziehen, „Blöcke erzeugen“, Einlesen
  Zeile 860), `docs/anwender/kapitel/vorplanung.md` (Schichtlänge)

- [x] **Schritt 1: Regel.** In `kraefte/AGENTS.md`: Ein Block über 24 h ist ungewöhnlich, nicht
  gesperrt (LLH-2424): Schwelle `SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN`, Grund und Zeitraum nur
  über `abloesung/schichtplan/blockZeit.ts`; Dialoge fragen mit `useUngewoehnlich`, der Zug mit
  `UngewoehnlichRueckfrage` im Editor; die Anforderung „höchstens 24 Stunden“ der eingefrorenen
  Spec `kraefte-schichtplan` ist überholt.
- [x] **Schritt 2: Anwenderdoku** nach `docs/anwender/AGENTS.md` (Kapitelform, Mitänderungsregel).
  Zeigt ein Bild des Kapitels eine geänderte Ansicht, die Bilder neu erzeugen
  (`pnpm doku:bilder --grep abloesung`) und nur committen, wenn sie sich ändern.
- [x] **Schritt 3: Gates.** `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf.
- [x] **Schritt 4: Ansehen und Bilder der Änderung** mit dem Skill `verify` bzw. einer
  Wegwerf-Spec: Block-Dialog mit Rückfrage, Band am Raster, Kachel und Druck eines 30-h-Blocks.
- [x] **Schritt 5: Commit** `docs(schichtplan): lange Schicht in Regeln und Anwenderdoku (LLH-2424)`,
  dann Entscheidung als Kommentar an die Aufgabe und PR gegen `alpha`.
