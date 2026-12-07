# Rechtestufe „Einsatzverwaltung“ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die oberste Rechtestufe im Einsatz heißt in Oberfläche, Servermeldungen und Doku
„Einsatzverwaltung“; „Einsatzleitung“/„Einsatzleiter“ meinen nur noch Person und Funktion.

**Architecture:** Nur Texte ändern sich. Der Name kommt im Frontend aus
`einsatz/rollenVokabular.ts`; feste Literale werden daraus zusammengesetzt. Ein erweiterter
Wächter hält Frontend und Anwenderdoku sauber. Wire-Werte, Spalten, Bezeichner bleiben.

**Tech Stack:** React/TypeScript (Vitest, Playwright), Rust (axum, utoipa), Markdown-Doku.

**Spec:** `docs/superpowers/specs/2026-12-07-yk7v2v81-rechtestufe-einsatzverwaltung-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/yk7v2v818j8onxhvn5h6idu8

## Global Constraints

- Neuer Name genau: `Einsatzverwaltung`; Darf-Zeile bleibt `schreibt überall, verwaltet Zugriff und Geräte`.
- Wire-Wert `einsatzleitung`, `einsatzleitung_bestimmt`, `letzte_einsatzleitung`, Spalten, Schema-Namen, ADRs: unverändert.
- Code-Bezeichner bleiben (Entscheidung 4), außer dem Bildnamen `einsatzleitung-bestimmen*.png` → `einsatzverwaltung-bestimmen*.png`.
- Helfer- und Gerätetexte behalten „Einsatzleitung“ (Entscheidung 3): `geraet/GeraeteKopf.tsx`, `geraet/KoppelnPage.tsx`, `geraet/KopplungBeendetPage.tsx`, `geraet/HelferWeichePage.tsx`, `src/routes/live.rs`, `src/routes/helfer.rs`, `src/helfer/einladung.rs`, `ios/`, `android/`, `website/`.
- Funktion/Person bleibt: Führungsfunktion EL, ETB „Einsatzleitung übernommen“, Einsatzleiter-Angabe, Organigramm, Fernmeldeskizze-Kasten, Funk-/Kommunikationsplan, Einsatzbericht, Meldungsempfänger, Rufnamen, Demo-Daten.
- Zweifelsfall-Regel aus dem Spec („Nennt der Satz, wer in der App etwas darf?“) entscheidet jede Doku- und Serverzeile einzeln; kein Suchen-und-Ersetzen.
- Anrede-Regel: kein Du/Sie in neuen oder geänderten Texten (`frontend/AGENTS.md`).
- Node/pnpm nur über `mise exec --`; kein `| tail` um Gate-Kommandos.

## Review Focus

- Ein Satz meint die Funktion EL, wird aber umbenannt (etwa „Meldung an die Einsatzleitung“, ETB „Einsatzleitung übernommen“) → bleibt „Einsatzleitung“. Getragen von der Allowlist des Wächters (Task 3) und dem Review der Doku-Diffs (Task 6).
- Ein Recht haben mehrere Stufen, der Text nennt aber nur „Einsatzverwaltung“ (z. B. Maschinen-Vorschläge übernehmen) → Stufen am Extractor prüfen (Task 4, Task 6).
- Kopf eines Mitglieds mit Stufe ohne Funktion zeigt weiter „Einsatzleitung“ (Entscheidung 2) → `tests/einsatz_funktion.rs` bleibt unverändert grün (Task 4, Schritt „Rust-Tests“).
- Bilder zeigen nach dem Umbau noch „nur Einsatzleitung“ → Task 8 erzeugt jedes Kapitel neu, dessen Bilder-Spec eine betroffene Ansicht fotografiert.
- Bereits geschriebene ETB-Einträge „Einsatzleitung durch Administration bestimmt: …“ bleiben lesbar; nichts im Frontend parst den Text (geprüft: kein Treffer außer `src/routes/einsatz.rs`).

---

### Task 1: Vokabular

**Files:**
- Modify: `frontend/src/einsatz/rollenVokabular.ts`
- Test: `frontend/src/einsatz/rollenVokabular.test.ts`

**Interfaces:**
- Produces: `EINSATZ_ROLLE.einsatzleitung.name === 'Einsatzverwaltung'`; `MODUL_STUFE.einsatzfuehrung.darf` aus `EINSATZ_ROLLE.einsatzleitung.name`, `EINSATZ_ROLLE.fuehrungspersonal.name`, `ORG_ROLLE.fuehrungskraft.name`, `SYSTEM_ROLLE.admin.name` zusammengesetzt (Wortlaut sonst gleich).

- [ ] **Step 1:** In `rollenVokabular.test.ts` die Erwartung des Namens auf `'Einsatzverwaltung'` setzen und einen Fall ergänzen: `expect(MODUL_STUFE.einsatzfuehrung.darf).toBe('Einsatzverwaltung, Führungspersonal, Führungskraft der Organisation, System-Admin')`.
- [ ] **Step 2:** `mise exec -- pnpm exec vitest run src/einsatz/rollenVokabular.test.ts` (in `frontend/`) → FAIL.
- [ ] **Step 3:** Name ändern, `darf` zusammensetzen; Kopfkommentar „Einsatzleitung zuerst“ → „Einsatzverwaltung zuerst“.
- [ ] **Step 4:** Test erneut → PASS. Commit gemeinsam mit Task 2 (die übrigen Unit-Tests brechen sonst dazwischen).

### Task 2: Frontend-Texte

**Files (Modify, je nur Stellen mit Bedeutung „Stufe“):**
`stammdaten/rechteText.ts`, `zugangsprotokoll/zugangsprotokollText.ts`,
`pages/einstellungen/EinsatzleitungBestimmen.tsx`, `pages/einstellungen/EinsatzGeraete.tsx`,
`pages/einstellungen/EinsatzHelfer.tsx` (Z. ~588, ~727), `pages/MitgliederKlappteil.tsx`,
`pages/EinsaetzePage.tsx`, `pages/BenutzerPage.tsx`, `einsatz/ModulGesperrt.tsx`,
`einsatz/sackgasse.ts`, `fernmeldewesen/skizze/bedienung.ts` (`RECHT_WORT.verwaltung` →
`'Einsatzdaten'`); dazu die Kommentare an `darfEinsatzVerwalten` (`einsatz/schreibrecht.ts`) und
`RECHT_WORT`, die den Unterschied nennen (Recht an den Einsatzdaten ≠ Stufe Einsatzverwaltung).
Tests: die ~51 Unit-Tests aus dem Scan (Liste im Scan-Kommentar an LLH-2281).

**Interfaces:**
- Consumes: `EINSATZ_ROLLE.einsatzleitung.name` (Task 1).
- Produces: Texte nennen die Stufe nur über das Vokabular (Template-Literal), nie als Literal „Einsatzverwaltung“ außerhalb von `rollenVokabular.ts`.

- [ ] **Step 1:** `mise exec -- pnpm exec vitest run` (in `frontend/`) → Liste der roten Tests notieren (Folge von Task 1).
- [ ] **Step 2:** In jeder Datei oben die Stufen-Literale ersetzen, aus `EINSATZ_ROLLE.einsatzleitung.name` gesetzt. Wortlaute: „Gesperrt: letzte Einsatzverwaltung“, „Einsatzverwaltung bestimmt“ (Zugangsprotokoll-Ereignis), „Letzte Einsatzverwaltung in: …“, „Dieser Einsatz hat keine aktive Einsatzverwaltung“, „Neue Einsatzverwaltung“, Knopf „Einsatzverwaltung bestimmen“, „Einsatzverwaltung nicht bestimmt“, „Nur die Einsatzverwaltung koppelt Geräte“, „Zugriff vergibt die Einsatzverwaltung dieses Einsatzes.“, „Freigabe erteilt die Einsatzverwaltung: …“, „In einen Einsatz aufnehmen kann nur dessen Einsatzverwaltung.“, „Eigene Rolle: Einsatzverwaltung“ (aus `EINSATZ_ROLLE_LABELS`), „Einsatzdaten: kein Schreibrecht“.
- [ ] **Step 3:** Unit-Tests auf die neuen Wortlaute ziehen; nur Erwartungen, die die Stufe meinen (B-Fälle wie Organigramm, Fernmeldeskizze, „Führungsfunktion „Einsatzleitung““ bleiben). `it()`-Titel, die die Stufe nennen, mitziehen.
- [ ] **Step 4:** `mise exec -- pnpm exec vitest run` → PASS (ganze Unit-Suite).
- [ ] **Step 5:** Commit `feat(frontend): Rechtestufe heißt „Einsatzverwaltung“ (LLH-2281)`.

### Task 3: Wächter

**Files:**
- Modify: `frontend/src/einsatz/rollenVokabular.guard.test.ts`

**Interfaces:**
- Produces: exportierte `fundeIn(pfad, quelltext)` (bestehend) prüft zusätzlich die Stufe; neue exportierte `fundeInDoku(pfad, markdown): string[]` für Task 6.

Regeln (aus dem Spec, „Wächter“):
- `EINSATZLEITUNG_WORT = /(?<![A-Za-zÄÖÜäöüß_])Einsatzleitung(?![A-Za-zäöüß_])/g` im sichtbaren Code nur in `FUNKTIONSQUELLEN` (Record Pfad → Grund): `fuehrung/funktionsOptionenKern.ts`, `druck/einsatzbericht/verdichtung.ts`, `fernmeldewesen/fernmeldeskizze.ts`, `fernmeldewesen/kommunikationsplan.ts`, `pages/EinsatzdatenPage.tsx`, `pages/einsatzabschnitte/Organigramm.tsx`, `pages/einsatzabschnitte/fuehrungsorganisation.ts`, `geraet/GeraetMeldungen.tsx`, `pages/bereitstellungsraum/EintreffenDialog.tsx`, `geraet/GeraeteKopf.tsx`, `geraet/KoppelnPage.tsx`, `geraet/KopplungBeendetPage.tsx`, `geraet/HelferWeichePage.tsx` (je Grund ein Halbsatz). Liste nach Lauf auf echte Funde abgleichen; keine Datei ohne Fund in der Liste.
- `/Einsatzverwaltung/` nur in `QUELLE`.
- `ROLLENWENDUNGEN` überall (auch Funktionsquellen, auch Doku): `/[Nn]ur (die )?Einsatzleitung/`, `/[Ll]etzte(n)? (aktive(n)? )?Einsatzleitung/`, `/Einsatzleitung(,| und| oder) (Führungspersonal|System-Admin|Mitarbeit)/`, `/Rolle:? „?Einsatzleitung/`.

- [ ] **Step 1: Selbstbeweise schreiben** (vor der Regel):
  `fundeIn('/x.ts', "const g = 'nur Einsatzleitung und Führungspersonal';")` → Länge ≥ 1;
  `fundeIn('/x.tsx', '<p>Freigabe erteilt die Einsatzleitung.</p>')` → 1;
  `fundeIn('/x.ts', "const n = 'Einsatzverwaltung';")` → 1;
  `fundeIn('/src/pages/einsatzabschnitte/Organigramm.tsx', '<div>Einsatzleitung</div>')` → `[]`;
  `fundeIn('/x.ts', "import E from './EinsatzleitungBestimmen'; bestimmeEinsatzleitung(); x === 'einsatzleitung'")` → `[]`;
  `fundeIn('/src/geraet/KoppelnPage.tsx', "'nur Einsatzleitung'")` → 1 (Rollenwendung schlägt Liste);
  `fundeInDoku('/k.md', 'Grund „nur Einsatzleitung“')` → 1; `fundeInDoku('/k.md', 'Meldung an die Einsatzleitung')` → `[]`.
- [ ] **Step 2:** Lauf → FAIL (Funktionen kennen die Regeln noch nicht).
- [ ] **Step 3:** Regeln einbauen; Kopfkommentar um „Warum“ (LLH-2281) und „Was er nicht sieht“ (Servermeldungen, Bilder, zusammengesetzte Texte) ergänzen.
- [ ] **Step 4:** `mise exec -- pnpm exec vitest run src/einsatz/rollenVokabular.guard.test.ts` → PASS; der Bestands-Fall (`kein sichtbarer Text …`) muss grün sein, sonst fehlt ein Literal aus Task 2.
- [ ] **Step 5:** Commit `test(frontend): Wächter hält „Einsatzleitung“ der Funktion vor (LLH-2281)`.

### Task 4: Server und öffentliche API

**Files (Modify):** `src/error.rs:243`, `src/einsatz/repo.rs` (3 Meldungen), `src/routes/einsatz.rs`
(Hinweis beim Anlegen, ETB-Text bei Z. ~1359), `src/geraet/repo.rs:498`, `src/routes/support.rs`
(`UNBEREINIGBAR_MELDUNG`), `src/routes/anbindungen.rs` (ETB), `src/helfer/review_zugang.rs` (ETB),
`src/public_api/{rechner,lage,einsaetze,meldung_vorschlag}.rs` (Beschreibungen; 429-Text in
`meldung_vorschlag.rs`), `src/public_api/description.md`, `docs/api/public-v1.json` (vom Test
erzeugt), `docs/api/maschinenzugang.md`; Tests `tests/einsatz_leitung_schutz.rs:189`,
`tests/anhang_metadaten.rs:379`; ggf. `frontend/src/api/openapi.json` und
`types.generated.ts`, falls Beschreibungen dort landen.

**Interfaces:**
- Produces: ETB-Text `"Einsatzverwaltung durch Administration bestimmt: {name}"`.

- [ ] **Step 1:** Tests anpassen: `einsatz_leitung_schutz.rs` erwartet `starts_with("Einsatzverwaltung durch Administration bestimmt:")`; `anhang_metadaten.rs` erwartet `contains("Einsatzverwaltung")`.
- [ ] **Step 2:** `cargo test --test einsatz_leitung_schutz --test anhang_metadaten` → FAIL.
- [ ] **Step 3:** Texte ändern. Für Sätze, deren Recht mehrere Stufen haben (Maschinen-Vorschläge übernehmen/verwerfen, Zugang freigeben): Extractor der Route nachsehen und die Stufen genau nennen oder „die Führung im Einsatz“. Kommentare an diesen Stellen nicht anfassen.
- [ ] **Step 4:** `cargo test --test einsatz_leitung_schutz --test anhang_metadaten --test einsatz_funktion` → PASS; `cargo test --test public_api_spec_aktuell` zweimal (erster Lauf schreibt `docs/api/public-v1.json`, zweiter PASS); `scripts/check-typ-codegen.sh` → grün, erzeugte Dateien mitcommitten, falls geändert.
- [ ] **Step 5:** `docs/api/maschinenzugang.md` nach der Zweifelsfall-Regel nachziehen.
- [ ] **Step 6:** Commit `feat(server): Meldungen nennen die Rechtestufe „Einsatzverwaltung“ (LLH-2281)`.

### Task 5: e2e

**Files (Modify):** die A-Stellen aus dem Scan: `e2e/ueberblick-vorgaenge-cls.spec.ts`,
`lagebild-cls-schmal.spec.ts`, `rahmen-cls-dichte.spec.ts`, `betroffene-handy.spec.ts`,
`trefflaeche-kern.ts`, `gate1-ueberlauf.spec.ts`, `trefflaeche-pruefflaechen.spec.ts`,
`einsatzkopf-live.spec.ts`, `chat-layout.spec.ts`, `einstellungen-schmal.spec.ts`,
`rechte-sperren.spec.ts`, `doku-bilder/rechte-im-einsatz.bilder.ts`,
`doku-bilder/einsatz-oberflaeche.bilder.ts`; `e2e/laufzeiten.json` für geänderte Titel.

- [ ] **Step 1:** Erwartungen auf die neuen Wortlaute ziehen (Gründe „nur Einsatzverwaltung und Führungspersonal“ usw.); B-Stellen (Einsatzleiter-, Fernmeldeskizze-, Organigramm-Specs) bleiben. Bild `einsatzleitung-bestimmen` in der Bilder-Spec → `einsatzverwaltung-bestimmen`.
- [ ] **Step 2:** `mise exec -- pnpm exec tsc -p tsconfig.e2e.json --noEmit` oder der Typcheck, den `check-all.sh` für e2e fährt → grün. Die e2e-Suite selbst läuft auf `alpha` (LLH-1889); lokal nur `rechte-sperren.spec.ts` und `einstellungen-schmal.spec.ts` als Stichprobe, wenn das Backend gebaut ist.
- [ ] **Step 3:** Commit `test(e2e): Wortlaute der Rechtestufe nachgezogen (LLH-2281)`.

### Task 6: Anwenderdoku

**Files:** `docs/anwender/kapitel/*.md` (Scan: ~450 A-Zeilen), `docs/anwender/README.md`
(Rollentabelle), `docs/anwender/AGENTS.md` (Beispielsätze Z. ~46, ~54); Wächter-Teil Doku in
`rollenVokabular.guard.test.ts`.

**Interfaces:**
- Consumes: `fundeInDoku` (Task 3).

- [ ] **Step 1:** Test `keine Rollenwendung in der Anwenderdoku` ergänzen: liest `docs/anwender/kapitel/*.md`, `fundeInDoku` je Datei, erwartet `[]`. Lauf → FAIL (Bestand).
- [ ] **Step 2:** Kapitel einzeln nach der Zweifelsfall-Regel umstellen. Arbeitsteilung: parallele Agenten auf disjunkten Kapitelgruppen, jeder mit Spec-Abschnitten „Entscheidungen“, „Grenze“, „Regel für Zweifelsfälle“ und den Pflichtpunkten aus `dev-zunder-ausfuehren` („Agenten nach Bedarf“); sie ändern nur ihre Kapitel, committen nicht. Alt-Texte von Bildern mitziehen, die nach Task 8 den neuen Text zeigen. `rechte-im-einsatz.md`: Abschnitt „Was die Rollen dürfen“ + neuer Absatz zur Abgrenzung (Einsatzverwaltung = Recht, Einsatzleiter/EL = Funktion; Stufe ohne Funktion gilt bis auf Weiteres als EL); Bildpfad `einsatzverwaltung-bestimmen.png`.
- [ ] **Step 3:** Diffs selbst lesen: jede verbliebene „Einsatzleitung“ meint Funktion/Person oder fällt unter Entscheidung 3.
- [ ] **Step 4:** `mise exec -- pnpm exec vitest run src/einsatz/rollenVokabular.guard.test.ts src/hilfe/anwenderdoku.guard.test.ts` → PASS (der zweite erst nach Task 8, wenn die Bilddatei umbenannt ist; bis dahin Bildpfad und Datei im selben Commit wie Task 8 umstellen).
- [ ] **Step 5:** `mise exec -- pnpm exec prettier --check ../docs/anwender` nur falls Prettier die Doku prüft (laut Wurzel-`AGENTS.md` nur `frontend/` und `website/`: entfällt). Commit `docs(anwender): Rechtestufe „Einsatzverwaltung“ (LLH-2281)`.

### Task 7: Weitere Doku und Regel

**Files:** `docs/architektur/{01,03,04,05,06,08,11,12}-*.md` (Glossar: Eintrag „Einsatzverwaltung“
mit Abgrenzung zu „Einsatzleiter“ und „EL“), `docs/datenschutz/**`, `docs/betrieb/**`,
`docs/betrieb-oidc.md`, `docs/konzepte/**`, Bereichs-`AGENTS.md` (nur Zitate sichtbarer Texte),
`frontend/AGENTS.md` „Begriffe“ → „Rollen-Vokabular“.

- [ ] **Step 1:** Zweifelsfall-Regel je Stelle anwenden.
- [ ] **Step 2:** `frontend/AGENTS.md`, Punkt „Rollen-Vokabular“, ergänzen: „‚Einsatzleitung‘ und ‚Einsatzleiter‘ meinen nur Person und Funktion, die Stufe heißt ‚Einsatzverwaltung‘ (LLH-2281, Entwurf `docs/superpowers/specs/2026-12-07-yk7v2v81-rechtestufe-einsatzverwaltung-design.md`); der Wächter lässt ‚Einsatzleitung‘ nur in benannten Funktionsquellen zu.“
- [ ] **Step 3:** `mise exec -- pnpm exec prettier --check AGENTS.md` (in `frontend/`) → grün; `scripts/check-all.sh --nur <architektur-bündel>` falls die arc42-Wächter einen eigenen Schritt haben (Skriptkopf lesen).
- [ ] **Step 4:** Commit `docs: Rechtestufe in Architektur-, Betriebs- und Datenschutzdoku (LLH-2281)`.

### Task 8: Skizzen und Bilder

**Files:** `docs/anwender/skizzen/{externe-lagemonitore,instanzkopplung,lagebild-extern}/*.svg`
(nur Stufen-Beschriftungen), `docs/anwender/bilder/<kapitel>/*.png` (neu erzeugt),
`bilder/rechte-im-einsatz/einsatzleitung-bestimmen*.png` → `einsatzverwaltung-bestimmen*.png`.

- [ ] **Step 1:** Betroffene Kapitel bestimmen: Bilder-Specs (`e2e/doku-bilder/*.bilder.ts`), deren Ansichten einen geänderten Text zeigen (Grund „Nur Ansicht · …“, „Eigene Rolle“, Zugriff-Reiter, Modulsperre, Geräte-Reiter, Skizzen aus Step 2).
- [ ] **Step 2:** SVG-Beschriftungen ändern, wo die Stufe gemeint ist.
- [ ] **Step 3:** `cargo build` (Wurzel), dann in `frontend/`: `mise exec -- pnpm doku:bilder e2e/doku-bilder/<kapitel>.bilder.ts` je Kapitel; alte Bilddatei `einsatzleitung-bestimmen*` per `git rm`.
- [ ] **Step 4:** `mise exec -- pnpm exec vitest run src/hilfe/anwenderdoku.guard.test.ts` → PASS.
- [ ] **Step 5:** Commit `docs(anwender): Bilder mit „Einsatzverwaltung“ neu erzeugt (LLH-2281)`.

### Task 9: Gates, Review, PR

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ein Aufruf, ggf. im Hintergrund).
- [ ] **Step 2:** Review nach Ermessen prüfen: kein Rechte-, Daten- oder Schnittstellenanlass, nur Texte → voraussichtlich nicht nötig; Begründung im PR unter „Geprüft“.
- [ ] **Step 3:** Bilder der Änderung (vorher/nachher: Reiter „Zugriff“, Grund „Nur Ansicht“, Modulsperre) in `pr-bilder/yk7v2v81/` committen, im PR einbinden, im nächsten Commit entfernen.
- [ ] **Step 4:** Plan abhaken, PR gegen `alpha`, Zunder `review` + `pr_url`, `release_task`, Hinweis an LLH-2282 und LLH-2283 als Kommentar.
