# Alarmzeile: Sprungziele schärfen (LLH-2428) — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jeder Eintrag der Alarmzeile führt mit einem Klick auf die Liste der Betroffenen, bei
genau einem Treffer auf den hervorgehobenen Datensatz.

**Architecture:** Die Alarmzeile hängt an den Modulpfad den Adressparameter `?nur=<wert>`. Die
Zielseite liest ihn mit `useAdressWahl`, grenzt ihren vollständig geladenen offenen Bestand mit
der Regel des Zählers ein, zeigt das Band `Filterhinweis` und hebt einen einzelnen Treffer selbst
hervor. Nur „Bestätigung überfällig“ braucht den Server: die Meldungsliste bekommt den
Parameter `bestaetigung_ueberfaellig`, damit auch erledigte Treffer erreichbar sind.

**Tech Stack:** React, TypeScript, TanStack Query, react-router, Vitest, Playwright; Rust, axum,
sqlx (SQLite).

**Spec:** `docs/superpowers/specs/2026-12-04-psx4j98y-alarmzeile-sprungziele-design.md`

## Global Constraints

- Der Parameter heißt auf jeder Zielseite `nur`, wird mit `useAdressWahl('nur', <ERLAUBT>)`
  gelesen und geschrieben (`replace`, Vorgabe fehlt, unbekannter Wert = nicht gesetzt) und steht
  **nicht** in `ZIEL_PARAMETER` (`routing/rollGedaechtnis.ts`).
- Die Eingrenzung wirkt nur in der Vorgabe-Ansicht (Sicht „Offen“, Ansicht „Gliederung“, Reiter
  „Aufträge“). Wer Sicht, Ansicht oder Reiter wechselt, löscht `nur` im selben Zug. Ein
  Einzel-Deeplink (`?meldung=` usw.) löscht `nur`.
- Andere Filter der Seite bleiben wirksam und stehen im selben Band; „Filter zurücksetzen“ löscht
  alle Merkmale des Bands.
- Genau ein Treffer: abgeleitete Hervorhebung, einmal je Ankunft in den Blick gerollt; eine
  ausdrückliche Deeplink-Hervorhebung gewinnt. Kein Treffer: das Band bleibt, die Liste nennt die
  leere Menge mit dem Text aus der Spec.
- Band-Merkmale wörtlich: „Sofortmeldungen“, „dringend“, „Bestätigung überfällig“, „überfällig“,
  „fällig“, „kritisch“. Das Band trägt keine Zahlen (`treffer`/`gesamt` bleiben weg).
- Leertexte wörtlich: „Keine offenen Sofortmeldungen“, „Keine offenen dringenden Meldungen“,
  „Keine Bestätigung überfällig“, „Keine überfälligen Aufträge“, „Keine fälligen Erinnerungen“,
  „Keine überfälligen Nachforderungen“, „Kein Abschnitt kritisch“.
- Karten und Aktionen der Zielseiten bleiben, wie sie sind (`MeldungKarte` wird nicht geändert).
- Kein neues Response-Feld, keine Migration, kein Typ-Codegen.
- Bezeichner: Fachwort deutsch, Technik englisch (`istSofortOffen`, `MELDUNGEN_NUR_ERLAUBT`);
  Prosa, Commit-Nachrichten und Testnamen deutsch. Jeder Commit trägt
  `Zunder: https://zunder.rubeen.dev/#/aufgabe/psx4j98yejpkvtzmeauzmb2d`.
- Kommandos im Frontend: `cd frontend && mise exec -- pnpm vitest run <datei>`; Rust:
  `cargo test --test <name>`.

## Review Focus

1. **`?nur=` neben einer anderen Sicht von Hand** (`?nur=sofort&sicht=abgeschlossen`,
   `?nur=kritisch&ansicht=organigramm`, `?nur=ueberfaellig&reiter=befehle`): die Seite zeigt die
   gewählte Sicht ohne Eingrenzung und ohne Band. → Test in Task 4, 5 und 8.
2. **`?nur=` und Einzel-Deeplink zusammen** (`?nur=sofort&meldung=5`): der Deeplink gewinnt, `nur`
   ist danach aus der Adresse. → Test in Task 4 bis 8.
3. **Treffer löst sich, während die Seite offen ist** (Live-Ereignis oder eigene Handlung): aus
   zwei wird einer → Hervorhebung ohne erneuten Sprung; aus einem keiner → Leertext, Band bleibt.
   → Test in Task 4.
4. **Richtungsfilter neben `nur`** auf Meldungen und Aufträgen: beide Merkmale im Band,
   Zurücksetzen löscht beide; der Fetch der erledigten Bestätigungen folgt der Richtung.
   → Test in Task 4 und 5.
5. **Erinnerungen ohne freies Bezugsmodul oder mit ladender Liste**: Modul nicht frei → die Frist
   gilt nicht als getragen und erscheint; Liste lädt → sie gilt als getragen und erscheint erst
   danach. → Test in Task 6.

---

### Task 1: Sprungziele mit `nur`

**Files:**
- Modify: `frontend/src/routing/deeplinks.ts` (Helfer `meldungenPfad`, `auftraegePfad`,
  `erinnerungenPfad`, `nachforderungenPfad`, `einsatzabschnittePfad`)
- Modify: `frontend/src/lage/alarmZiel.ts`
- Test: `frontend/src/routing/deeplinks.test.ts`, `frontend/src/lage/alarmZiel.test.ts`

**Interfaces:**
- Produces (alle aus `routing/deeplinks.ts`):
  - `type MeldungenNur = 'sofort' | 'dringend' | 'bestaetigung'`,
    `MELDUNGEN_NUR_ERLAUBT: Record<MeldungenNur, true>`
  - `type AuftraegeNur = 'ueberfaellig'`, `AUFTRAEGE_NUR_ERLAUBT`
  - `type ErinnerungenNur = 'faellig'`, `ERINNERUNGEN_NUR_ERLAUBT`
  - `type NachforderungenNur = 'ueberfaellig'`, `NACHFORDERUNGEN_NUR_ERLAUBT`
  - `type AbschnitteNur = 'kritisch'`, `ABSCHNITTE_NUR_ERLAUBT`
  - jeder der fünf Pfad-Helfer nimmt in `opts` zusätzlich `nur?: <Typ>`.

- [x] **Step 1: Tests in `deeplinks.test.ts`** – je Helfer ein Fall:
  `meldungenPfad(5, { nur: 'sofort' })` → `'/einsaetze/5/meldungen?nur=sofort'`,
  `auftraegePfad(5, { nur: 'ueberfaellig' })` → `…/auftraege?nur=ueberfaellig`,
  `erinnerungenPfad(5, { nur: 'faellig' })`, `nachforderungenPfad(5, { nur: 'ueberfaellig' })`,
  `einsatzabschnittePfad(5, { nur: 'kritisch' })`; die genauen Modulsegmente aus den
  Nachbartests übernehmen.
- [x] **Step 2: Tests in `alarmZiel.test.ts`** – `it.each` über alle zwölf Arten aus
  `ALARM_FOLGE` mit erwartetem Pfad: `sofort` → `?nur=sofort`, `bestaetigung` →
  `?nur=bestaetigung`, `dringend` → `?nur=dringend`, `kritisch` mit `bezug: [3]` →
  `?abschnitt=3`, mit `bezug: [3, 4]` → `?nur=kritisch`, `auftrag` → `?nur=ueberfaellig`,
  `erinnerung` → `?nur=faellig`, `nachforderung` → `?nur=ueberfaellig`; `vermisst` und die vier
  Kräfte-Arten unverändert. Dazu ein Fall mit gesperrtem Zielmodul (Freigaben ohne Meldungen)
  → `undefined`. Der Fall muss scheitern, wenn eine neue Art in `ALARM_FOLGE` ohne Erwartung
  bleibt (Erwartungen als `Record<AlarmArt, …>`).
- [x] **Step 3: Tests laufen lassen**, erwartet rot (Typfehler bzw. alter Pfad).
- [x] **Step 4: Typen, Records und `nur` in den fünf Helfern; `alarmZiel` umstellen.**
- [x] **Step 5: Tests grün**, dazu `routing/rollGedaechtnis.guard.test.ts`.
- [x] **Step 6: Commit** `feat(lage): Alarmzeile springt mit ?nur= auf die Betroffenen (LLH-2428)`

### Task 2: Prädikate der Meldungen aus einer Stelle

**Files:**
- Modify: `frontend/src/meldungen/meldungKennzahlen.ts`
- Modify: `frontend/src/lage/verdichtungFixture.test.ts` (Block Meldungen, ~218–245)
- Test: `frontend/src/meldungen/meldungKennzahlen.test.ts` (anlegen, falls es fehlt)

**Interfaces:**
- Produces: `istSofortOffen(m: Meldung): boolean` = `istSofort(m) && m.ist_offen &&
  !m.ist_bestaetigt`; `istDringendOffen(m: Meldung): boolean` = `m.prioritaet === 'dringend' &&
  !istSofort(m) && m.ist_offen && !m.ist_bestaetigt`. `istAlarmiert` bleibt.

- [x] **Step 1: Fixture-Test umstellen** – die im Test inline gebauten `sofortOffen` und
  `dringendOffen` durch die neuen Exporte ersetzen; die Erwartung gegen
  `tests/fixtures/verdichtung/regeln.json` bleibt dieselbe.
- [x] **Step 2: rot** (Export fehlt).
- [x] **Step 3: Beide Prädikate schreiben.**
- [x] **Step 4: grün.**
- [x] **Step 5: Commit** `refactor(meldungen): Regeln für offene Sofort- und dringende Meldungen an einer Stelle (LLH-2428)`

### Task 3: Server – Liste mit `bestaetigung_ueberfaellig`

**Files:**
- Modify: `src/meldung/repo.rs` (`MeldungFilter`, `filter_bedingung`, `liste`, `kennzahlen`)
- Modify: `src/routes/meldung.rs` (`ListeParams`, `liste`)
- Test: `tests/meldung_blaettern.rs`

**Interfaces:**
- Produces: `GET /api/incidents/{einsatz_id}/reports?bestaetigung_ueberfaellig=true`, mit `phase`,
  `richtung`, Blättern und der Geräte-Einschränkung kombinierbar. `MeldungFilter` bekommt
  `bestaetigung_ueberfaellig: bool`. Die Bedingung (Pflicht ∧ unbestätigt ∧ (Frist abgelaufen ∨
  eskaliert)) steht als **ein** SQL-Baustein `bestaetigung_ueberfaellig_sql!()` und wird auch von
  `kennzahlen` benutzt (dort heute ausgeschrieben, ~808–812).

- [ ] **Step 1: Tests** in `tests/meldung_blaettern.rs`:
  - `bestaetigung_ueberfaellig_liefert_offene_und_erledigte_treffer`: eine offene und eine
    erledigte Meldung mit Pflicht und abgelaufener Frist, eine bestätigte, eine ohne Pflicht;
    `?bestaetigung_ueberfaellig=true` liefert genau die beiden ersten, mit
    `&phase=abgeschlossen` nur die erledigte, mit `&phase=offen` nur die offene.
  - `bestaetigung_ueberfaellig_achtet_die_richtung`.
  - `bestaetigung_ueberfaellig_stimmt_mit_dem_zaehler`: Anzahl der Liste ohne `phase` = Wert
    `bestaetigung_ueberfaellig` der Kennzahlen desselben Einsatzes.
  - `ein_geraet_sieht_nur_seine_eigenen_ueberfaelligen` (wie die bestehenden Gerätefälle der
    Meldungsliste; den Helfer dafür aus `tests/meldung.rs` übernehmen).
- [ ] **Step 2: rot** (`cargo test --test meldung_blaettern bestaetigung`).
- [ ] **Step 3: Baustein, Filterfeld und Query-Parameter.** Auf die Bind-Reihenfolge achten: der
  Baustein braucht `jetzt`; `liste` bindet `jetzt` zuerst. Benannte bzw. nummerierte Platzhalter
  so verwenden, wie `ist_ueberfaellig_sql!` es heute tut.
- [ ] **Step 4: grün**, dazu `cargo test --test meldung` und die Kennzahlen-Tests.
- [ ] **Step 5: Commit** `feat(meldung): Liste grenzt auf überfällige Bestätigungen ein (LLH-2428)`

### Task 4: Meldungen – Eingrenzung, Band, Einzeltreffer

**Files:**
- Modify: `frontend/src/api/meldungen.ts`, `frontend/src/pages/MeldungenPage.tsx`
- Modify bei Bedarf: `frontend/src/meldungen/MeldungListe.tsx` (Leertext als Prop `leerTitel?:
  string`, Vorgabe „Keine Meldungen“)
- Test: `frontend/src/pages/MeldungenPage.test.tsx`

**Interfaces:**
- Consumes: `MELDUNGEN_NUR_ERLAUBT`, `MeldungenNur` (Task 1); `istSofortOffen`,
  `istDringendOffen`, `istAlarmiert` (Task 2); Server-Parameter (Task 3).
- Produces: `listeErledigteBestaetigungUeberfaellig(einsatzId: number, richtung?: Richtung):
  Promise<Meldung[]>` (ruft die Liste mit `phase=abgeschlossen`,
  `bestaetigung_ueberfaellig=true`, erste Seite). Query-Key unter dem Präfix, das die
  Live-Ereignisse der Meldungen neu laden (in `queryKeys` nachlesen und dort als eigener
  Schlüssel `meldungenBestaetigungUeberfaellig(einsatzId, richtung)` anlegen).

- [x] **Step 1: Tests** (Muster der Deeplink-Tests der Datei, Route mit `?nur=…`):
  - `nur=sofort`: nur die offenen unbestätigten Sofortmeldungen in „Neu“/„In Arbeit“, Band mit
    „Sofortmeldungen“; eine dringende und eine bestätigte Sofortmeldung fehlen.
  - `nur=dringend`: entsprechend, Band „dringend“.
  - `nur=bestaetigung`: offene Treffer in ihren Gruppen, erledigte in der dritten Gruppe
    „Erledigt, Bestätigung überfällig (1)“; der Fetch läuft nur mit diesem `nur`.
  - genau ein Treffer → Karte trägt die Hervorhebung, `scrollIntoView` einmal.
  - kein Treffer → je Wert der Leertext der Spec, Band bleibt.
  - „Filter zurücksetzen“ → Adresse ohne `nur` und ohne `richtung`, volle Liste.
  - Wechsel auf Sicht „Abgeschlossen“ → `nur` aus der Adresse.
  - `?nur=sofort&meldung=<id>` → Deeplink-Hervorhebung, `nur` aus der Adresse.
  - `?nur=quatsch` → volle Liste, kein Band. `?nur=sofort&sicht=abgeschlossen` → abgeschlossene
    Liste, kein Band.
  - Review Focus 3: nach einem Refetch mit einem statt zwei Treffern Hervorhebung ohne zweiten
    `scrollIntoView`; mit keinem Treffer Leertext.
  - Review Focus 4: `?nur=bestaetigung&richtung=eingehend` → Band nennt beide Merkmale, der
    Erledigt-Fetch trägt `richtung=eingehend`.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.** `const [nur, setNur] = useAdressWahl('nur', MELDUNGEN_NUR_ERLAUBT)`;
  `eingrenzung = sicht === 'offen' ? nur : undefined`; `offene` nach Prädikat filtern;
  Setter der Sicht und der Deeplink-Callback rufen `setNur(undefined)`; `einzelTreffer` aus der
  Gesamtzahl offener plus erledigter Treffer; `highlightId = highlightMeldungId ??
  einzelTreffer`; Rollen einmal je `location.key`. Band: `<Filterhinweis merkmale={[…]}
  onZuruecksetzen={…} dinge="Meldungen" />` (Prop-Namen an der Komponente nachlesen); der
  Richtungsfilter erscheint nur im Band, wenn `nur` gesetzt ist (ohne `nur` bleibt die Seite,
  wie sie ist).
- [x] **Step 4: grün**, ganze Datei plus `MeldungenPage.blaettern.test.tsx`.
- [x] **Step 5: Commit** `feat(meldungen): Liste grenzt über ?nur= ein und hebt den einzigen Treffer hervor (LLH-2428)`

### Task 5: Aufträge – `nur=ueberfaellig`

**Files:**
- Modify: `frontend/src/auftraege/AuftraegeListe.tsx`, `frontend/src/pages/AuftraegePage.tsx`
- Test: `frontend/src/pages/AuftraegePage.test.tsx`

**Interfaces:**
- Consumes: `AUFTRAEGE_NUR_ERLAUBT` (Task 1).

- [x] **Step 1: Tests:** `?nur=ueberfaellig` zeigt nur offene Aufträge mit
  `ist_ueberfaellig: true` (ein heute fälliger, nicht überfälliger fehlt), Band „überfällig“;
  genau ein Treffer → in `ListeDetail` gewählt (Detail zeigt ihn); kein Treffer → „Keine
  überfälligen Aufträge“; Zurücksetzen löscht `nur`, `richtung`, `empf` und `q`; Sicht
  „Abgeschlossen“ und Reiter „Einsatzbefehle“ löschen `nur`; `?nur=ueberfaellig&auftrag=<id>`
  → Deeplink gewinnt, `nur` weg; `?nur=ueberfaellig&reiter=befehle` → Befehle ohne Band;
  Richtung neben `nur` im Band.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen** wie Task 4. Der Einzeltreffer geht als `vorauswahl` in `ListeDetail`
  (auf schmalem Schirm öffnet er das Detail nicht von selbst). Der Reiterwechsel in
  `AuftraegePage.tsx` löscht `nur` in derselben `useAdressAenderung`.
- [x] **Step 4: grün**, dazu `AuftraegePage.reiter.test.tsx` und `AuftraegeListe.test.tsx`.
- [x] **Step 5: Commit** `feat(auftraege): Liste grenzt über ?nur=ueberfaellig ein (LLH-2428)`

### Task 6: Erinnerungen – `nur=faellig` genau wie der Zähler

**Files:**
- Modify: `frontend/src/erinnerung/amBezug.ts` (nimmt `bezugTraeger` auf),
  `frontend/src/pages/fuehrung/offeneVorgaenge.ts`,
  `frontend/src/pages/fuehrung/OffeneVorgaengePaneel.tsx`,
  `frontend/src/pages/fuehrung/offeneVorgaenge.test.ts`
- Modify: `frontend/src/pages/ErinnerungenPage.tsx`
- Test: `frontend/src/erinnerung/amBezug.test.ts`, `frontend/src/pages/ErinnerungenPage.test.tsx`

**Interfaces:**
- Consumes: `ERINNERUNGEN_NUR_ERLAUBT` (Task 1).
- Produces: `bezugTraeger` als Export von `erinnerung/amBezug.ts`, Signatur unverändert.

- [x] **Step 1: Verschieben** – `bezugTraeger` samt seinen Testfällen nach `erinnerung/`,
  Importe im Überblick anpassen; Tests grün. **Commit**
  `refactor(erinnerung): bezugTraeger liegt bei amBezug (LLH-2428)`
- [x] **Step 2: Tests der Seite:** `?nur=faellig` zeigt nur offene fällige Erinnerungen, die
  nicht am offenen Bezug getragen sind (eine Auto-Frist an einer offenen Meldung fehlt, dieselbe
  an einer erledigten erscheint), Band „fällig“; ohne `nur` lädt die Seite weder Meldungen noch
  Aufträge noch Freigaben zusätzlich; genau ein Treffer hervorgehoben; kein Treffer → „Keine
  fälligen Erinnerungen“; Zurücksetzen, Sicht „Erledigt“ und `?erinnerung=<id>` löschen `nur`;
  Review Focus 5: Modul Meldungen nicht frei → Frist erscheint; Meldungsliste lädt noch → Frist
  erscheint erst nach dem Laden.
- [x] **Step 3: rot.**
- [x] **Step 4: Umsetzen.** Drei Abfragen mit `enabled: nur === 'faellig' && <Modul frei>` und
  denselben Query-Keys und Ladefunktionen wie die Modulseiten; `traegt = bezugTraeger({…})`;
  Filter `e.status === 'offen' && e.ist_faellig && !amBezugGetragen(e, traegt)`.
- [x] **Step 5: grün.**
- [x] **Step 6: Commit** `feat(erinnerungen): Liste grenzt über ?nur=faellig ein (LLH-2428)`

### Task 7: Nachforderungen – `nur=ueberfaellig`

**Files:**
- Modify: `frontend/src/pages/NachforderungenPage.tsx`
- Test: `frontend/src/pages/NachforderungenPage.test.tsx`

**Interfaces:**
- Consumes: `NACHFORDERUNGEN_NUR_ERLAUBT` (Task 1); `istUeberfaellig(n, jetzt)` aus
  `nachforderungen/nachforderungStufen.ts`.

- [ ] **Step 1: Tests:** `?nur=ueberfaellig` → das Brett zeigt nur überfällige Karten, Band
  „überfällig“; zusammen mit `?stelle=<id>` nennt das Band beide Merkmale und Zurücksetzen löscht
  beide in einem Zug (Adresse danach ohne beide); genau ein Treffer hervorgehoben und gerollt;
  kein Treffer → „Keine überfälligen Nachforderungen“; `?nachforderung=<id>` löscht `nur`;
  auf schmalem Schirm steht die Stufenwahl auf der ersten Stufe mit Karten.
- [ ] **Step 2: rot.**
- [ ] **Step 3: Umsetzen.** Filter in `gefiltert` (vor `useBoardStand`). Das Zurücksetzen
  schreibt `stelle` und `nur` in **einer** `useAdressAenderung`, nicht über zwei
  `setSearchParams`.
- [ ] **Step 4: grün**, dazu `NachforderungenPage.gemerkt.test.tsx`.
- [ ] **Step 5: Commit** `feat(nachforderungen): Brett grenzt über ?nur=ueberfaellig ein (LLH-2428)`

### Task 8: Einsatzabschnitte – `nur=kritisch`

**Files:**
- Modify: `frontend/src/pages/EinsatzabschnittePage.tsx`
- Test: `frontend/src/pages/EinsatzabschnittePage.test.tsx`

**Interfaces:**
- Consumes: `ABSCHNITTE_NUR_ERLAUBT` (Task 1).

- [ ] **Step 1: Tests:** `?nur=kritisch` → die Gliederung zeigt die kritischen Abschnitte und
  ihre Vorfahren, alle aufgeklappt, Geschwister ohne kritischen Nachfahren fehlen, Band
  „kritisch“; gewählt ist der erste kritische in Gliederungsfolge, wenn die bisherige Wahl nicht
  kritisch ist; kein kritischer → „Kein Abschnitt kritisch“; Zurücksetzen und Ansicht
  „Organigramm“ löschen `nur`; `?abschnitt=<id>` löscht `nur`;
  `?nur=kritisch&ansicht=organigramm` → Organigramm ohne Band.
- [ ] **Step 2: rot.**
- [ ] **Step 3: Umsetzen.** Eingrenzung auf dem Baum nach `removeEntfallenes` (reine Funktion
  `nurKritische(knoten)` in `pages/einsatzabschnitte/`, eigener kleiner Test); die Vorwahl ist
  eine Vorgabe bei der Ankunft, kein Zwang danach.
- [ ] **Step 4: grün.**
- [ ] **Step 5: Commit** `feat(einsatzabschnitte): Gliederung grenzt über ?nur=kritisch ein (LLH-2428)`

### Task 9: Durchstich im Browser

**Files:**
- Create: `frontend/e2e/alarmzeile-sprungziel.spec.ts`

- [ ] **Step 1: Spec:** Einsatz und eine Sofortmeldung mit Bestätigungspflicht per API
  (`anmeldenPerApi`, `einsatzPerApi`); Überblick öffnen → Klick auf „1 Sofortmeldung“ in der
  Alarmzeile → Adresse endet auf `/meldungen?nur=sofort`, Band `[data-lfh="filterhinweis"]` mit
  „Sofortmeldungen“, genau eine Karte mit Hervorhebung → „Bestätigen“ → „Keine offenen
  Sofortmeldungen“, Band steht noch. Kein `waitForTimeout`, kein `networkidle`.
- [ ] **Step 2: Laufen lassen** (`mise exec -- pnpm e2e alarmzeile-sprungziel --trace off`), grün.
- [ ] **Step 3: Commit** `test(e2e): Alarmzeile führt auf die eingegrenzte Meldungsliste (LLH-2428)`

### Task 10: Regeln und Doku

**Files:**
- Modify: `frontend/AGENTS.md` (Absatz Alarmzeile ~361–364; „Ansicht und Filter gehören in die
  Adresse“ ~2026–2046)
- Create: `docs/architektur/entscheidungen/ADR-0157-ein-hinweis-grenzt-ueber-nur-ein-die-zielseite-entscheidet.md`
  (Nummer nach `git fetch origin alpha` und Blick in offene PRs prüfen)
- Modify: `docs/anwender/kapitel/ueberblick.md:29`, `lagebild.md:27`, dazu je ein Satz zum Band
  in `meldungen.md`, `auftraege-befehle.md`, `erinnerungen.md`, `nachforderung.md`,
  `einsatzabschnitte.md`
- Modify: `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`
  (Bestandsaufnahme Zeilen 1–3, 5, 8 → „erfüllt (LLH-2428)“)

- [ ] **Step 1: `frontend/AGENTS.md`** – ein Satz bei den Adressfiltern (`nur` grenzt auf die
  Betroffenen eines Hinweises ein; die Zielseite wendet die Regel des Zählers an; gilt nur in der
  Vorgabe-Ansicht; kein Deeplink-Ziel) und im Alarmzeilen-Absatz der Verweis darauf.
- [ ] **Step 2: ADR-0157** nach `VORLAGE.md`: Regeln (MUST: Sprung über `?nur=`, Zielseite
  filtert mit der Zählerregel, Einzeltreffer hebt die Zielseite hervor; MUST NOT: die Alarmzeile
  lädt Listen, der Zähler liefert Kennungen, `nur` in `ZIEL_PARAMETER`), Prüfung als `sh`-Block
  (`verlange`/`verbiete` auf `lage/alarmZiel.ts` und `routing/rollGedaechtnis.ts`), `gilt_fuer`
  auf versionierte Dateien, unter 80 Zeilen. Mit `scripts/adr-fuer.sh frontend/src/lage/alarmZiel.ts`
  gegenprüfen.
- [ ] **Step 3: Anwenderdoku** nach `docs/anwender/AGENTS.md` (Kapitelform); Bilder nur neu, wenn
  eine gezeigte Ansicht sich ändert.
- [ ] **Step 4: Bestandsaufnahme** im Design-Doc von LLH-2274 nachführen.
- [ ] **Step 5: Wächter** – `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf.
- [ ] **Step 6: Commit** `docs: Regel, ADR und Handbuch für ?nur= der Alarmzeile (LLH-2428)`
