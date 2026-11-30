# Abgleich robust gegen eine Gegenstelle — Umsetzungsplan (LLH-2184)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine fehlerhafte oder böswillige Gegenstelle hält weder die übrigen Kopplungen an noch füllt sie den Datenträger.

**Architecture:** Meldelauf und Spiegel-Takt führen jede Kopplung in einem eigenen `tokio::spawn` aus und werten Fehler und Panik als Fehlversuch dieser Kopplung; die Schleifen in `start` spawnen jeden Durchlauf. Ein neues Modul `instanz::spiegel::kontingent` hält die Grenzen (Startoptionen) und die Zählungen; `spiegel::uebernehmen` legt über der Grenze keinen Spiegel an, `spiegel::anhang` holt über der Grenze keinen neuen Inhalt, `repo::load_spiegel_stand` zeigt den Hinweis.

**Tech Stack:** Rust, tokio, sqlx (SQLite), clap.

**Spec:** `docs/superpowers/specs/2026-11-30-bpadlblp-abgleich-robust-gegenstelle-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/bpadlblpe22z5v97fxv0temc

## Global Constraints

- Vorgaben: 2000 Spiegel-Einsätze je Kopplung, 20 GiB Inhalte je Kopplung; Startoptionen `--instanz-spiegel-einsaetze-max` (`LIFELINE_INSTANZ_SPIEGEL_EINSAETZE_MAX`, 1..=1_000_000) und `--instanz-spiegel-inhalt-gib-max` (`LIFELINE_INSTANZ_SPIEGEL_INHALT_GIB_MAX`, 1..=100_000).
- Keine Migration, kein Protokollwechsel, keine Frontend-Änderung, keine Änderung an Response-DTOs (Typ-Codegen bleibt unberührt; `InstanzSpiegelStand.hinweis` gibt es schon).
- Panik-Text am Fehlversuch: „Meldung abgebrochen (interner Fehler)“.
- Wortlaut `anhang::KONTINGENT`: „Das Kontingent der Kopplung für Anhänge ist erschöpft; der Anhang liegt nur an der führenden Instanz.“
- Hinweise: „Kontingent erreicht: {n} gespiegelte Einsätze von {name} (Grenze {m}); weitere werden nicht übernommen.“ und „Kontingent für Anhänge erreicht: {x} GiB von {name} (Grenze {y} GiB); weitere Inhalte werden nicht geholt.“ (GiB mit einer Nachkommastelle bei `x`).
- Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“: Fachbegriffe deutsch, Abläufe englisch (`count_…`, `load_…`, `save_…`).
- Der Meldeversuch bleibt Teil der Meldetransaktion (LLH-1674); der neue Fehlerweg schreibt nur nach dem Zurückrollen.

## Review Focus

- Kopplung, deren Meldung panikt: muss wie ein Fehler einen Fehlversuch bekommen, sonst steht sie jeden Tick vorn (Task 1, Test mit Panik).
- Spiegel, der wieder angebunden wird (Neuzuordnung, `beendet_at`): darf nicht am Kontingent scheitern, weil er schon zählt (Task 5, Test „bestehender Spiegel gleicht über der Grenze weiter ab“).
- Ein schon begonnener Inhalt über der Grenze muss zu Ende laufen (Task 6, Test mit `empfangen > 0`).
- Inhalte eines neuen Führers vom alten (`e.spiegel = 0`) dürfen nicht unter das Kontingent fallen (Task 6, Test).
- Vergifteter `PLAN`-Mutex nach einer Panik: Plan liest weiter (Task 2).

---

### Task 1: Meldelauf je Kopplung, Panikschutz

**Files:**
- Modify: `src/instanz/melden.rs` (`run_durchlauf`, `start`, Fehlerzweig in `melden_einmal_mit` um Zeile 900–918, Tests am Dateiende)

**Interfaces:**
- Produces: `async fn save_fehlschlag(pool: &SqlitePool, kopplung: &KopplungZeile, fehler: &str) -> Result<(), AppError>` (Abstand `next_abstand(abstand_s(), fehlversuche + 1)`, `repo::save_meldeversuch`); `async fn run_durchlauf_mit<F, Fut>(pool: &SqlitePool, melde: F) -> Result<(), AppError> where F: Fn(SqlitePool, KopplungZeile) -> Fut, Fut: Future<Output = Result<(), AppError>> + Send + 'static`; `pub(crate) const MELDUNG_ABGEBROCHEN: &str = "Meldung abgebrochen (interner Fehler)"`.

- [ ] **Step 1: Failing tests** in `melden.rs` `mod tests`:
  - `eine_gescheiterte_kopplung_haelt_die_naechste_nicht_an`: zwei Kopplungen (`meldet_sich`, `aktiv`, IDs 1 und 2) in `crate::db::test_pool()`; `run_durchlauf_mit` mit einer Attrappe, die für 1 `Err(AppError::Internal("kaputt"))` liefert und für 2 die ID in ein `Arc<Mutex<Vec<i64>>>` schreibt. Erwartet: Attrappe für 2 gerufen; Kopplung 1 hat `letzter_fehler` mit „kaputt“, `fehlversuche = 1`, `naechste_meldung_at > jetzt`.
  - `eine_panik_in_einer_kopplung_haelt_die_naechste_nicht_an`: wie oben, Attrappe panikt für 1. Erwartet: 2 gerufen; 1 hat `letzter_fehler = MELDUNG_ABGEBROCHEN`, `fehlversuche = 1`.
- [ ] **Step 2:** `cargo test --lib instanz::melden::tests::eine_` → FAIL (Funktion fehlt).
- [ ] **Step 3:** `save_fehlschlag` bauen und im Fehlerzweig von `melden_einmal_mit` nutzen (ersetzt Abstand + `save_meldeversuch` dort). `run_durchlauf_mit`: je Kopplung `tokio::spawn(melde(pool.clone(), k.clone())).await`; `Ok(Err(e))` → `warn!` + `save_fehlschlag(e.to_string())`, `Err(j)` → `error!` + `save_fehlschlag(MELDUNG_ABGEBROCHEN)`; scheitert `save_fehlschlag`, nur `warn!`. `run_durchlauf` ruft `run_durchlauf_mit` mit `melden_einmal`. `start`: je Tick `tokio::spawn` eines Durchlaufs, `Err` und `JoinError` loggen.
- [ ] **Step 4:** Tests von Step 1 und `cargo test --lib instanz::melden` → PASS.
- [ ] **Step 5: Commit** `fix(instanz): Meldelauf je Kopplung getrennt und gegen Panik geschützt (LLH-2184)`.

### Task 2: Spiegel-Takt je Kopplung, Panikschutz

**Files:**
- Modify: `src/instanz/spiegel/takt.rs`

**Interfaces:**
- Produces: `async fn durchlauf_mit<F, Fut>(pool: &SqlitePool, router: Option<&axum::Router>, immer: bool, gleiche_ab: F) -> Result<(), AppError> where F: Fn(SqlitePool, Option<axum::Router>, KopplungZeile) -> Fut, Fut: Future<Output = Result<(), SendError>> + Send + 'static`; `fn plan_lock() -> MutexGuard<'static, Option<HashMap<i64, Plan>>>` (vergiftet → `into_inner`).

- [ ] **Step 1: Failing test** `eine_panik_im_abgleich_zaehlt_als_fehlversuch_und_die_naechste_kopplung_laeuft`: Kopplungen 7101, 7102 (`meldet_sich`, `aktiv`, `gegenueber_protokoll = PROTOKOLL_SPIEGEL`), `durchlauf_mit(.., None, true, attrappe)`, Attrappe panikt für 7101 und merkt 7102. Erwartet: 7102 gerufen; `PLAN[7101].fehlversuche == 1`.
- [ ] **Step 2:** `cargo test --lib instanz::spiegel::takt` → FAIL.
- [ ] **Step 3:** Schleife in `durchlauf_mit` spawnt je Kopplung `gleiche_ab(pool.clone(), router.cloned(), k.clone())`; `Err(JoinError)` wie `Err(f)` (Fehlversuch, `error!`). `durchlauf` ruft `durchlauf_mit` mit `abgleich::abgleich_einmal`. Alle `PLAN.lock()` über `plan_lock()`. `start`: Durchlauf in eigenem Spawn, `Err`/`JoinError` loggen.
- [ ] **Step 4:** `cargo test --lib instanz::spiegel::takt` → PASS.
- [ ] **Step 5: Commit** `fix(instanz): Spiegel-Takt je Kopplung gegen Panik geschützt (LLH-2184)`.

### Task 3: Bekannte Auslöser aus Daten der Gegenstelle

**Files:**
- Modify: `src/instanz/melden.rs` (`check_antwort`, Test), `src/instanz/spiegel/uebernehmen.rs:438`, `src/instanz/spiegel/anhang.rs:273`

- [ ] **Step 1: Failing test** `stammdaten_ohne_objekt_lehnt_die_antwort_ab` (melden.rs): `antwort(1, 0)` mit einer Stammdaten-Lieferung `daten: Some(json!(5))` → `check_antwort` ist `Err`; mit `Some(json!({}))` und `None` → `Ok`.
- [ ] **Step 2:** Test → FAIL.
- [ ] **Step 3:** `check_antwort`: Err „Stammdaten-Zeile ohne Objekt“, wenn ein `daten` `Some` und kein Objekt ist. `uebernehmen.rs`: `n.saturating_sub(1)`; `anhang.rs`: `a.ab.saturating_add(1)`.
- [ ] **Step 4:** `cargo test --lib instanz::melden instanz::spiegel` → PASS.
- [ ] **Step 5: Commit** `fix(instanz): Stammdaten ohne Objekt und Überläufe aus Daten der Gegenstelle abfangen (LLH-2184)`.

### Task 4: Modul Kontingent und Startoptionen

**Files:**
- Create: `src/instanz/spiegel/kontingent.rs`; Modify: `src/instanz/spiegel/mod.rs` (`pub mod kontingent;`), `src/config.rs` (zwei Felder nach `instanz_spiegel_sekunden`, Test), `src/main.rs:320` (setzen)

**Interfaces:**
- Produces:
  - `#[derive(Debug, Clone, Copy, PartialEq, Eq)] pub struct Kontingent { pub einsaetze: i64, pub bytes: i64 }`, `impl Default` = Vorgaben; `pub const EINSAETZE_VORGABE: u64 = 2000; pub const GIB_VORGABE: u64 = 20; const GIB: i64 = 1 << 30;`
  - `pub fn set(einsaetze: u64, gib: u64)` (OnceLock), `pub fn aktuell() -> Kontingent`
  - `pub async fn count_einsaetze(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<i64, AppError>` — Zeilen `einsatz_spiegel` über `instanz_kopplung_org.kopplung_id`
  - `pub async fn load_bytes_belegt(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<i64, AppError>` — `SUM(groesse)` aus `spiegel_anhang` der Spiegel der Kopplung mit `fertig_at IS NOT NULL OR empfangen > 0`
  - `pub fn build_hinweis(einsaetze: i64, bytes: i64, k: Kontingent, gegenueber: &str) -> Option<String>` — Texte aus Global Constraints, beide mit Leerzeichen verbunden

- [ ] **Step 1: Failing tests**: `config.rs` `instanz_spiegel_kontingent_vorgabe_und_grenzen` (Vorgaben 2000/20; `0` ist Fehler; Env-Werte werden genommen). `kontingent.rs`: `zaehlt_nur_spiegel_dieser_kopplung` (zwei Kopplungen mit je Spiegeln → 2 und 1), `belegt_zaehlt_fertige_und_begonnene` (Zeilen fertig 10, begonnen 5 mit `empfangen>0`, offen 100 → 15; Inhalt eines eigenen Einsatzes zählt nicht), `hinweis_nur_bei_erschoepftem_kontingent` (unter Grenze `None`; Einsätze an der Grenze → Text mit „Grenze 2“; Bytes an der Grenze → „GiB“).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Modul und Felder bauen; `main.rs` ruft `kontingent::set(config.instanz_spiegel_einsaetze_max, config.instanz_spiegel_inhalt_gib_max)`.
- [ ] **Step 4:** `cargo test --lib config instanz::spiegel::kontingent` → PASS.
- [ ] **Step 5: Commit** `feat(instanz): Kontingent je Kopplung mit Startoptionen (LLH-2184)`.

### Task 5: Kontingent Spiegel-Einsätze und Hinweis

**Files:**
- Modify: `src/instanz/spiegel/uebernehmen.rs` (`Empfaenger` + Prüfung), `src/instanz/spiegel/abgleich.rs:282` (Feld aus `kontingent::aktuell()`), alle `Empfaenger { … }` in `src/instanz/spiegel/tests.rs` (`kontingent: Kontingent::default()`), `src/instanz/repo.rs` (`load_spiegel_stand`), Tests in `src/instanz/spiegel/tests.rs`

**Interfaces:**
- Consumes: Task 4 (`Kontingent`, `count_einsaetze`, `load_bytes_belegt`, `build_hinweis`).
- Produces: `Empfaenger.kontingent: Kontingent`.

- [ ] **Step 1: Failing tests** (spiegel/tests.rs, mit `zwei_seiten` und einer Variante von `abgleichen_mit_hinweisen`, die ein `Kontingent` nimmt):
  - `ueber_dem_kontingent_entsteht_kein_neuer_spiegel`: Führer hat zwei aktive Einsätze, `Kontingent { einsaetze: 1, .. }` → genau eine Zeile in `einsatz_spiegel`; die zweite Lieferung meldet Stand 0.
  - `ein_bestehender_spiegel_gleicht_ueber_der_grenze_weiter_ab`: ein Spiegel da, Grenze 1, neuer ETB-Eintrag am Führer → kommt am Spiegel an.
  - `der_hinweis_steht_an_der_kopplung` (repo-Ebene): `load_spiegel_stand` mit erschöpftem Kontingent liefert `hinweis` mit „Kontingent erreicht“. Dazu `load_spiegel_stand` eine innere Variante mit `Kontingent`-Parameter geben.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** In `uebernehmen`, Zweig `vorhanden.is_none()`, nach der Kopf-Prüfung: `count_einsaetze >= e.kontingent.einsaetze` → `debug!`, `ergebnis.stand = 0`, `return Ok(ergebnis)`. `load_spiegel_stand`: Hinweis aus `build_hinweis` an den bestehenden hängen (mit Leerzeichen).
- [ ] **Step 4:** `cargo test --lib instanz::spiegel instanz::repo` → PASS.
- [ ] **Step 5: Commit** `feat(instanz): kein neuer Spiegel über dem Kontingent der Kopplung (LLH-2184)`.

### Task 6: Kontingent Inhaltsbytes

**Files:**
- Modify: `src/instanz/spiegel/anhang.rs` (`offene_abrufe`, `uebernehme_teile`, `pruefe_vorhanden`, neue Konstante), `src/instanz/spiegel/abgleich.rs:520,575,708,840` (Grenze übergeben)

**Interfaces:**
- Consumes: Task 4.
- Produces: `offene_abrufe(conn, kopplung_id, bytes_max: i64)`, `uebernehme_teile(conn, kopplung_id, teile, bytes_max: i64)`, `pub async fn pruefe_vorhanden_mit(pool, art, lokaler_schluessel, bytes_max: i64)` (`pruefe_vorhanden` ruft es mit `kontingent::aktuell().bytes`), `pub const KONTINGENT: &str`.

- [ ] **Step 1: Failing tests** (anhang.rs `mod tests`, Spiegel und `spiegel_anhang`-Zeilen per SQL):
  - `ueber_dem_kontingent_wird_kein_neuer_inhalt_abgerufen`: fertig 90, angefordert offen 20, Grenze 100 → kein Abruf; Grenze 110 → ein Abruf.
  - `ein_begonnener_inhalt_laeuft_zu_ende`: belegt über der Grenze, Zeile mit `empfangen > 0` → wird abgerufen.
  - `der_inhalt_eines_eigenen_einsatzes_zaehlt_nicht` (Führerwechsel, `e.spiegel = 0`): wird abgerufen, auch wenn Spiegel-Inhalte die Grenze füllen.
  - `das_erste_stueck_ueber_dem_kontingent_wird_verworfen` (`uebernehme_teile`, `ab = 0`) → `empfangen` bleibt 0.
  - `anfordern_ueber_dem_kontingent_gibt_409`: `pruefe_vorhanden_mit` → `AppError::Conflict(KONTINGENT)`, `angefordert_at` bleibt NULL.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Je Spiegel-Inhalt ohne Beginn prüfen: `belegt + groesse <= bytes_max`; in `offene_abrufe` zählt ein aufgenommener für die folgenden mit (Kopplung des Inhalts über `einsatz_spiegel` → `instanz_kopplung_org`). Aufrufer in `abgleich.rs` übergeben `kontingent::aktuell().bytes`.
- [ ] **Step 4:** `cargo test --lib instanz::spiegel` → PASS.
- [ ] **Step 5: Commit** `feat(instanz): keine neuen Inhalte über dem Kontingent der Kopplung (LLH-2184)`.

### Task 7: Regel, Gates

**Files:**
- Modify: `src/AGENTS.md` (Instanzkopplung, Spiegel und Anträge, nach „Paket- und Inhaltsgrenzen“)

- [ ] **Step 1:** Punkt „Kontingent je Kopplung (LLH-2184)“ (was zählt, wo geprüft, Startoptionen, Hinweis zur Lesezeit) und Punkt „Ein Hintergrundlauf der Instanzkopplung trennt Kopplungen per Spawn …“ mit Verweis auf das Design-Doc.
- [ ] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün.
- [ ] **Step 3: Commit** `docs(agents): Kontingent und Trennung je Kopplung (LLH-2184)`.
