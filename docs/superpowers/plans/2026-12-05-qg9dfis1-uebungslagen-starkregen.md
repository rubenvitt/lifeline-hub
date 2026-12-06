# Übungslagen erweitern, Teil 1: ADR und Starkregen-Daten — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Lage Starkregen bringt Nachforderungen, Verpflegung, Tiere, Schäden, eine Einheit
mit Handstatus, Ablösungsschichten und einen Einsatzort mit; eine ADR löst die Regeln der
eingefrorenen Demo-Spec ab, die das bisher verboten.

**Architecture:** Jede neue Datenart ist eine Variante von `Vorgang` (`src/demo/szenario.rs`),
ein Zweig in `Ablauf::schritt` (`src/demo/import.rs`) und Schritte im `DREHBUCH`. Der Zweig ruft
dieselben `…_tx`-Funktionen wie die Route; wo es nur einen Pool-Weg gibt, wird er mechanisch
geteilt (Muster LFH-690 D5: `pub async fn x(pool, …)` = `write_retry!` um `pub(crate) async fn
x_tx(conn, …)`), ohne Verhaltensänderung für die Route.

**Tech Stack:** Rust, sqlx/SQLite, tokio-Tests.

**Spec:** `docs/superpowers/specs/2026-12-05-qg9dfis1-uebungslagen-erweitern-design.md`
(Abschnitte „Die ADR“, „Starkregen“, „Zeit und Alarm“, „Prüfungen, die sich ändern“).

## Global Constraints

- Import bleibt **eine** Transaktion, nur `…_tx(conn)`-Funktionen, kein rohes SQL außer der
  Szenariouhr (`src/AGENTS.md`, „Backend — Demo-Daten zur Laufzeit“).
- Fachliche Zeiten relativ zum Import (`vor_min`, negativ = Zukunft); die Ablösungsfälligkeit
  **fest relativ zum Import**, nie aus den Wechselzeiten 06:00/18:00 berechnet.
- Erster Scheduler-Takt zum Importzeitpunkt löst nichts aus; Takte bis Import + 29 min erzeugen
  nichts der Stufe `BenachrichtigungStufe::Alarm`.
- Kein Pegel, keine neuen Stammdaten, Einsatzart bleibt `uebung`; alles hängt am Demo-Einsatz und
  fällt beim Entfernen über die Kaskade.
- Namen erkennbar fiktiv, an Musterstadt gebunden; keine realen Adressen, Kennzeichen,
  Telefonnummern.
- Bezeichner: Fachbegriffe deutsch, Technik englisch; eine Refaktorierung ändert keinen
  ETB-Wortlaut und keine Antwort einer Route.
- Kommentaranker nennen Namen, keine Zeilen.

## Review Focus

1. **Koordinatenreihenfolge:** `szenario::Punkt` ist `(Länge, Breite)`, `NeuerEinsatzort.koordinate`
   ist `(lat, lon)`. Ein vertauschter Einsatzort liegt im Indischen Ozean und das Wetter kommt von
   dort. → Test in Task 5 prüft `einsatzort_lat` ≈ 51.x, `einsatzort_lon` ≈ 9.x / 10.x.
2. **Import zu einer Uhrzeit nahe 06:00/18:00:** die Fälligkeit darf nicht an den Wechselzeiten
   hängen. → Test in Task 4 importiert mit `jetzt` = 17:50 und prüft `faellig_at` = Import + 90 min.
3. **Planungshinweis beim Import fällig:** ohne eingeplanten Ablöser wäre der Planungshinweis
   (T−120) einer in 90 min fälligen Schicht sofort fällig. → Test in Task 4 prüft, dass die bald
   fällige Schicht Ablöser hat und keine offene `abloesung_planung`-Erinnerung mit Fälligkeit ≤
   Import trägt.
4. **Vermisster Hund als Alarm:** `Vermisstenmeldung` ist Stufe Alarm. → Der 30-Minuten-Test
   (Task 6) deckt das ab; der Tier-Zweig schreibt nur den ETB-Eintrag wie die Route.
5. **Refaktorierung ändert die Route:** eine Teilung, die den ETB-Text oder die SSE-Reihenfolge
   ändert, bricht still. → Jede Teilung lässt die vorhandenen Routen-Tests unverändert grün
   (Task 2 Schritt „bestehende Tests“).

---

### Task 1: ADR-0164 und Regeln in `src/AGENTS.md`

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0164-uebungslagen-duerfen-konten-und-laufende-fristen-tragen.md`
- Modify: `src/AGENTS.md`, Abschnitt „Backend — Demo-Daten zur Laufzeit (LFH-690)“

**Interfaces:**
- Produces: Testname `keine_alarmstufe_in_den_ersten_30_minuten` (Task 6 legt ihn an; die
  Prüfung der ADR verlangt ihn).

- [ ] **Step 1:** Nummer prüfen: `git fetch origin alpha && ls docs/architektur/entscheidungen | tail -3`
  und `scripts/adr-fuer.sh --alle | tail -3`. Ist 0163 vergeben, die nächste freie nehmen.
- [ ] **Step 2:** ADR nach `VORLAGE.md` schreiben, `status: akzeptiert` (von Ruben am 05.12.2026
  freigegeben), `gilt_fuer: [src/demo/**, src/routes/demo_daten.rs]`, `herleitung:` Design-Doc
  und Zunder-Link. Regeln (Wortlaut frei, Inhalt fest, < 80 Zeilen):
  - MUST NOT ohne Häkchen „Übungskonten“ ein Konto oder eine weitere Mitgliedschaft anlegen; mit
    Häkchen genau zwei Konten je Lage, demo-markiert, nie mit Personal verknüpft.
  - MUST NOT demo-markierte Konten an gekoppelte Instanzen verteilen.
  - MUST beim ersten Scheduler-Takt nach dem Import nichts auslösen; MUST NOT in den ersten 30
    Minuten nach dem Import etwas der Stufe Alarm erzeugen.
  - MAY Fristen und Enden in die Zukunft legen; Fälligkeiten setzt das Drehbuch relativ zum Import.
  - MUST NOT einen maßgeblichen Pegel festlegen; Einsatzart bleibt `uebung`.
  - Kontext: löst die Szenarien „Kein Benutzerkonto“, „Einzige Mitgliedschaft“, „Kein Alarm nach
    dem Import“ und die Zukunftsregel aus `openspec/specs/demo-daten/spec.md` ab.
- [ ] **Step 3:** Prüfung:
  ```sh
  verlange 'fn keine_alarmstufe_in_den_ersten_30_minuten' 'src/demo/import_tests.rs'
  verlange 'fn scheduler_takt_nach_import_loest_nichts_aus' 'src/demo/import_tests.rs'
  verbiete 'crate::pegel' 'src/demo/**'
  ```
- [ ] **Step 4:** In `src/AGENTS.md` unter „Demo-Daten zur Laufzeit“ einen Punkt „Was eine Lage
  tragen darf“ mit Verweis auf die ADR (nicht den Wortlaut wiederholen) und den Satz zur
  Fälligkeit („Fristen fest relativ zum Import, nie aus Wechselzeiten“).
- [ ] **Step 5:** Die ADR zunächst mit `status: vorgeschlagen` committen (der Wächter führt die
  Prüfung dann nicht aus; der verlangte Test entsteht erst in Task 6). `scripts/check-architektur.sh`
  → grün. Task 6 stellt auf `akzeptiert`.
  ```bash
  git add docs/architektur/entscheidungen/ADR-0164-* src/AGENTS.md
  git commit -m "docs(demo): ADR-0164 Übungslagen dürfen Konten und laufende Fristen tragen"
  ```

### Task 2: Pool-Wege in `…_tx` teilen

**Files:**
- Modify: `src/nachforderung/repo.rs` (`sage_zu`, `update_status`)
- Modify: `src/abloesung/repo/vollzug.rs` (`vollziehen`), `src/abloesung/repo/beginn.rs` (`aendern`)
- Create: `src/einheit/handstatus.rs` (+ `pub mod handstatus;` in `src/einheit/mod.rs`)
- Modify: `src/routes/einsatz_einheit.rs` (`handstatus_setzen` nutzt die neue Funktion)
- Modify: `src/tier/mod.rs`, `src/routes/einsatz_tier.rs` (ETB-Text)
- Modify: `src/schaden/mod.rs`, `src/routes/einsatz_schaden.rs` (`anlege_text`, Übergabe-Text)

**Interfaces (Produces):**
- `pub(crate) async fn sage_zu_tx(conn: &mut SqliteConnection, einsatz_id: i64, id: i64, erfasser_id: i64, daten: &ZusageDaten<'_>, jetzt: &str) -> Result<ZusageErgebnis, AppError>`
- `pub(crate) async fn update_status_tx(conn: &mut SqliteConnection, id: i64, erfasser_id: i64, neuer_status: &str, erwartet: &str, jetzt: &str) -> Result<Option<i64>, AppError>`
- `pub(crate) async fn vollziehen_tx(conn: &mut SqliteConnection, einsatz_id: i64, id: i64, benutzer_id: i64, startwert: i64, eingabe: &VollzugEingabe) -> Result<(Vec<i64>, i64, VollzugWirkung), AppError>` (Rückgabe = was heute aus `write_retry!` kommt: `folge_ids`, `etb_id`, `wirkung`; `jetzt` hineinreichen, falls der Körper es braucht)
- `pub(crate) async fn aendern_tx(conn: &mut SqliteConnection, einsatz_id: i64, id: i64, benutzer_id: i64, startwert: i64, eingabe: &AenderungEingabe, jetzt: &str) -> Result<Option<i64>, AppError>`
- `einheit::handstatus::setzen_tx(conn, einsatz_id: i64, eid: i64, status_id: Option<i64>, benutzer_id: i64, startwert: i64, jetzt: &str) -> Result<HandstatusGeschrieben, AppError>` mit `pub struct HandstatusGeschrieben { pub beruehrt: zeitachse::repo::Beruehrt, pub wieder_verfuegbar: bool, pub etb_id: Option<i64>, pub beleg: Option<HandStatusRuecknahmeBeleg> }` — der Körper von `write_retry!` in `handstatus_setzen`; Live-Meldungen bleiben in der Route. `HandStatusRuecknahmeBeleg` wandert mit, falls er heute in der Route liegt (Re-Export dort).
- `pub fn tier::etb_text_erfasst(registrier_nr: i64, spezies: Spezies, vermisst: bool) -> String`
- `pub fn schaden::etb_text_angelegt(registrier_nr: i64, typ: SchadenTyp, ausmass: Ausmass, gefahrenart: Option<Gefahrentyp>, schadensgrad: Option<Schadensgrad>) -> String` und `pub fn schaden::etb_text_uebergeben(registrier_nr: i64) -> String`

- [ ] **Step 1: Textfunktionen zuerst testen** (`src/tier/mod.rs`, `src/schaden/mod.rs`, je ein
  `#[test]` mit dem heutigen Wortlaut aus der Route, z. B.
  `assert_eq!(etb_text_erfasst(7, Spezies::Hund, true), "Tier 007 (Hund) als vermisst gemeldet")`
  — Formatierung der Nummer aus `registrier_anzeige` übernehmen, Spezies-Label aus `etb_label()`).
- [ ] **Step 2:** `cargo test etb_text_` → FAIL (nicht definiert).
- [ ] **Step 3:** Textfunktionen anlegen, Routen darauf umstellen.
- [ ] **Step 4:** Die vier Pool-Funktionen und `handstatus_setzen` teilen; der Pool-Weg ruft
  `write_retry!(pool, |conn| x_tx(conn, …).await)`.
- [ ] **Step 5: bestehende Tests:** `cargo test nachforderung abloesung einheit tier schaden` und
  `cargo test --test '*' -- nachforderung abloesung schaden tier einheit` → alle grün, keine
  Testdatei geändert (außer den neuen Text-Tests).
- [ ] **Step 6:** `cargo clippy --all-targets -- -D warnings` grün; Commit
  `refactor: Nachforderung, Ablösung, Handstatus, Tier- und Schadenstext für den Demo-Import teilen`.

### Task 3: Nachforderungen, Verpflegung, Tiere, Schäden im Drehbuch

**Files:**
- Modify: `src/demo/szenario.rs` (Varianten, Vorlagen-Structs, `katalog_bedarf_einsatz`, `DREHBUCH`)
- Modify: `src/demo/import.rs` (Zweige, Maps im `Ablauf`)
- Test: `src/demo/import_tests.rs` (neue Tests, `erwartete_etb`), `src/demo/szenario.rs` (Tests)

**Interfaces:**
- Consumes: Task 2 (`sage_zu_tx`, `update_status_tx`, `etb_text_erfasst`, `etb_text_angelegt`, `etb_text_uebergeben`).
- Produces — neue `Vorgang`-Varianten (alle im `match` von `katalog_bedarf_einsatz` → `None`):
  - `Nachforderung(NachforderungVorlage)` mit `schluessel, art, anzahl: Option<i64>, adressat_kategorie, adressat_bezeichnung, prioritaet` → `nachforderung::repo::create_tx`; Map `nachforderungen: BTreeMap<&str, i64>`.
  - `NachforderungZusage { nachforderung, rufnamen: &[&str], eintreffen_in_min: i64 }` → `sage_zu_tx` mit `eintreffen_erwartet_at` = Import − (−eintreffen) als Szenariozeit.
  - `NachforderungStufe { nachforderung, status: &str }` → `update_status_tx(…, erwartet = vorheriger Status)`; Vorstufen „unterwegs“ und „eingetroffen“.
  - `Verpflegungsstelle(VerpflegungsstelleVorlage)` → `verpflegung::repo::create_stelle_tx`, dann `update_stelle_status_tx(…, VerpflegungsstelleStatus::InBetrieb)`; Map `verpflegungsstellen`.
  - `Zeitfenster(ZeitfensterVorlage { schluessel, bezeichnung, beginn_vor_min, ende_vor_min, stellen: &[&str] })` → `create_zeitfenster_tx` (Zeitstil wie die Route für absolute Zeiten); Map `zeitfenster`.
  - `Ausgabe { zeitfenster, anzahl }` → `ausgabe_erfassen_tx`.
  - `Tier(TierVorlage { schluessel, status: "aufgenommen" | "vermisst", spezies, rufname, halter: Option<&str /* Person-Schlüssel */> })` → `tier::repo::anlegen_tx` + `system_etb(etb_text_erfasst(..))`.
  - `Schaden(SchadenVorlage { schluessel, typ, ausmass, gefahrenart: Option<&str>, ort, punkt: Option<Punkt> })` → `schaden::repo::anlegen_tx` + `etb_text_angelegt`; Map `schaeden`.
  - `SchadenUebergabe { schaden, an: &str }` → `uebergebe_tx` + `etb_text_uebergeben`.

Daten (Spec „Starkregen“): „RTW“ ×2 angefordert; „Betreuungsgruppe“ zugesagt, Eintreffen in
45 min; „Tauchpumpe“ ×3 bis „eingetroffen“, nicht übernommen. Stelle „Feldküche Gesamtschule“ in
Betrieb; „Frühstück“ abgeschlossen (z. B. 300 → 240 min vor), laufendes Fenster 30 min vor bis
90 min nach dem Import, beide an der Stelle; eine Ausgabe am laufenden. Katze aufgenommen mit
Halter = vorhandene Demo-Person; Hund vermisst. „Keller unter Wasser, Heizöl“ offen, verortet, mit
Gefahr; „Straße unterspült“ übergeben an Freitext (z. B. „Bauhof Musterstadt“). Domänen-
Zeitstempel, die ein Repo mit `datetime('now')` schreibt, bleiben Importzeit (D9); ETB-Zeiten
über die Szenariouhr.

- [ ] **Step 1: Failing test** in `import_tests.rs`:
  ```rust
  #[tokio::test]
  async fn starkregen_traegt_nachforderung_verpflegung_tiere_schaeden() {
      // importieren(&pool, &o, jetzt()) wie die Nachbartests, dann je Tabelle zählen:
      // nachforderung: 3, davon status angefordert 1, zugesagt 1 (eintreffen_erwartet_at = jetzt+45min), eingetroffen 1 (uebernommen_at IS NULL)
      // verpflegungsstelle: 1 in_betrieb; zeitfenster: 2, davon eines mit beginn <= jetzt < ende; ausgabe: 1
      // einsatz_tier: 2 (aufgenommen mit halter_person_id NOT NULL, vermisst)
      // einsatz_schaden: 2 (offen mit lat/lon und gefahrenart, uebergeben mit uebergeben_an)
  }
  ```
  Spalten- und Statuswerte aus den Migrationen übernehmen.
- [ ] **Step 2:** `cargo test starkregen_traegt_nachforderung` → FAIL.
- [ ] **Step 3:** Varianten, Vorlagen, Zweige und DREHBUCH-Schritte anlegen (chronologisch
  einsortieren, ETB-Chronologie hält). Rückgabewerte, die eine ETB-ID liefern und `now` tragen,
  per `auf_schrittzeit` auf die Schrittzeit setzen.
- [ ] **Step 4:** `cargo test starkregen_traegt_nachforderung` → PASS.
- [ ] **Step 5:** `erwartete_etb()` um die neuen System-Einträge ergänzen; `cargo test demo::` →
  alle grün (ETB-Chronologie, „etb_folgt_dem_drehbuch…“, `module_nach_dem_drehbuch`).
- [ ] **Step 6:** Commit `feat(demo): Starkregen mit Nachforderungen, Verpflegung, Tieren und Schäden`.

### Task 4: Erkundungstrupp mit Handstatus und Ablösung

**Files:** wie Task 3.

**Interfaces:**
- Consumes: `einheit::handstatus::setzen_tx`, `abloesung::repo::beginn::start_schicht_tx` + `Start`, `aendern_tx`, `vollziehen_tx`.
- Produces — Varianten:
  - `Handstatus { einheit: &str, fms: u8 }` → `Katalogbedarf FahrzeugstatusFms(fms)`; Zweig wie `handstatus_setzen` ohne Live.
  - `Schicht { einheit, rhythmus_min: i64 }` → `start_schicht_tx` mit `beginn_at` = Schrittzeit, `rhythmus_minuten: Some(rhythmus_min)`, `beginn_quelle: BeginnQuelle::Hand`, `wie: "begonnen"`; Map `schichten: BTreeMap<&str /* Einheit */, i64>`.
  - `SchichtAbloeser { einheit, abloeser: &[&str] }` → `aendern_tx` mit `abloeser: Some(ids)`.
  - `SchichtVollzug { einheit, abloeser: &[&str], folge_rhythmus_min: i64 }` → `vollziehen_tx` (`art: Einheit`, `vollzogen_at` = Schrittzeit, `abschnitt_uebergeben: true`), danach die Folgeschicht per `aendern_tx` mit `rhythmus_minuten: Some(Some(folge_rhythmus_min))`, damit ihre Fälligkeit nicht aus den Wechselzeiten kommt.

Daten: Einheit „Erkundungstrupp Mühlbach“ (Typ „Trupp“, kein Fahrzeug) aus zwei Demo-Kräften
(vorhandene `Einheit`/`PersonalZuEinheit`-Vorgänge), Handstatus FMS 3 → 4. Ablösung: Schicht A
(Beginn 300 min vor, Rhythmus 240) vollzogen 60 min vor durch Einheit B (Folgeschicht Rhythmus
480 → fällig in 420 min); Schicht C (Beginn 150 min vor, Rhythmus 240 → fällig in 90 min) mit
eingeplantem Ablöser. Welche Einheiten A, B, C und der Ablöser sind, wählt der Bau aus den fünf
vorhandenen, solange Spec-Bild „Zeitachse zeigt Ablöser und Abgelöste“ hält.

- [ ] **Step 1: Failing tests:**
  ```rust
  #[tokio::test]
  async fn starkregen_hat_laufende_und_vollzogene_ablosung() {
      // jetzt = 17:50 (Review Focus 2), importieren
      // einsatz_abloesung: status laufend 2, abgeloest 1
      // die bald fällige: faellig_at == jetzt + 90 min, hat >= 1 Ablöser
      // die andere: faellig_at == jetzt + 420 min
      // keine offene erinnerung bezug_typ abloesung_planung mit faellig_at <= jetzt
  }
  #[tokio::test]
  async fn erkundungstrupp_ohne_fahrzeug_traegt_handstatus() {
      // Einheit „Erkundungstrupp Mühlbach“: kein Fahrzeug, hand_status_id = FMS 4 der Org
  }
  ```
- [ ] **Step 2:** `cargo test starkregen_hat_laufende erkundungstrupp` → FAIL.
- [ ] **Step 3:** Varianten, Zweige, DREHBUCH; `katalog_bedarf_einsatz` um `Handstatus` ergänzen;
  in `szenario.rs` den Katalogbedarf-Test nachziehen (Zahl bleibt 10, wenn FMS 3/4 schon drin sind).
- [ ] **Step 4:** Tests → PASS; `erwartete_etb()` ergänzen; `cargo test demo::` grün.
- [ ] **Step 5:** Commit `feat(demo): Starkregen mit Erkundungstrupp und Ablösungsschichten`.

### Task 5: Einsatzort

**Files:** `src/demo/szenario.rs` (`Szenario.einsatzort: Option<EinsatzortVorlage>`; Stadtfest
`None`), `src/demo/import.rs` (`NeuerEinsatzort` statt `Default::default()`), `src/demo/stadtfest.rs`
(bzw. wo `STADTFEST` steht).

**Interfaces:** `pub struct EinsatzortVorlage { pub adresse: &'static str, pub punkt: Punkt }` —
`punkt` in GeoJSON-Reihenfolge wie alle Szenario-Punkte; der Import dreht nach `(lat, lon)`.

- [ ] **Step 1: Failing test** `starkregen_hat_einsatzort_in_der_lagekarte`: `einsatz.einsatzort_lat`
  zwischen den Breiten der Gefahrengebiet-Ringe ±0.05, `einsatzort_lon` ebenso; Stadtfest ohne Ort.
- [ ] **Step 2:** FAIL → Feld und Import → PASS. Adresse fiktiv („Mühlbachweg, Musterstadt“),
  Punkt in der Unterstadt nahe den Gefahrengebieten.
- [ ] **Step 3:** `tests/demo_daten.rs`: `GET /api/incidents/{id}` trägt den Ort; Commit
  `feat(demo): Einsatzort für Starkregen`.

### Task 6: Zeitregel, Zählungen, ADR akzeptieren

**Files:** `src/demo/import_tests.rs`, `tests/demo_daten.rs`, ADR aus Task 1.

- [ ] **Step 1:** `scheduler_takt_nach_import_loest_nichts_aus` anpassen: der Riegel
  „keine Ablösungsfrist im Szenario“ entfällt (Doc-Kommentar auf ADR-0164 umschreiben), die Gegenprobe
  „zweiter Takt“ zählt dann ≥ 1 statt genau 1 (der Bau prüft die tatsächliche Zahl und schreibt
  sie fest).
- [ ] **Step 2: neuer Test** `keine_alarmstufe_in_den_ersten_30_minuten`: Import mit Uhrzeit nahe
  `Utc::now()`; Takte bei +0, +5, …, +29 min über `erinnerung::scheduler::tick_einmal` (dazu die
  übrigen Takt-Funktionen, die Benachrichtigungen erzeugen — Nachforderung überfällig, Ablösung —
  wenn sie nicht im selben Takt laufen); danach `SELECT art FROM benachrichtigung WHERE einsatz_id = ?`
  und `assert!` jede `BenachrichtigungArt::try_from(art).stufe() != Alarm`. Gegenprobe im Test:
  mindestens eine Benachrichtigung entstand (sonst trifft der Test nichts).
- [ ] **Step 3:** `tests/demo_daten.rs::import_ist_je_modul_ueber_die_lese_endpunkte_sichtbar` um die
  Listen `animals` 2, `damages` 2, Nachforderungen 3, `reliefs` 3, Verpflegung 1 Stelle/2 Fenster
  ergänzen (Pfade und Antwortformen aus den Routen); `/units` wird 6.
- [ ] **Step 4:** `rundlauf_import_entfernen_import` und „DB wie vorher“ in `tests/demo_daten.rs`
  laufen unverändert grün — das belegt, dass die neuen Zeilen mit dem Einsatz fallen; zählt einer
  der Tests Tabellen einzeln, die neuen Tabellen dort ergänzen.
- [ ] **Step 5:** ADR auf `status: akzeptiert`; `scripts/check-architektur.sh` grün.
- [ ] **Step 6:** `cargo test` (gesamt) grün; Commit `test(demo): 30-Minuten-Regel und Zählungen der Starkregen-Lage`.

### Task 7: Abschluss

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` → grün; Ergebnis für „Geprüft“ notieren.
- [ ] Review-Agent (frisch) über den Diff: Import-Atomarität, Entfernen-Kaskade (fällt alles mit
  dem Einsatz?), unveränderte Routen nach den Teilungen.
- [ ] Bilder: keine, Teil 1 ändert keine Oberfläche (die Bilder kommen mit Teil 4); im PR so
  begründen.
