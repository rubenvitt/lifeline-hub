# Gegenstelle bestimmt zu viel — Implementierungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine gekoppelte Instanz kann beim Führer nur noch als Mitglied des Einsatzes beantragen,
`gegen_id` zählt nur von der meldenden Seite einer Standardkopplung, jeder ausgeführte Antrag hält
seine Herkunft fest, die Geocoder-URL gilt je Instanz, und verteilte Org-Einstellungen werden bei
der Übernahme feldweise geprüft.

**Architecture:** Antragsausführung in `src/instanz/spiegel/antrag.rs` bekommt eine engere
Kontoauflösung und schreibt eine Prüfspur in eine neue Tabelle. `geocoder_url` wandert nach dem
Muster von LLH-2131 in die lokalen Spalten von `org_einstellungen` mit eigenem Schreibweg. Die
Stammdaten-Übernahme bekommt für `OrgEinstellungen` eine feldweise Prüfung mit den Prüfern der API.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + Ant Design + TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-esaic10f-gegenstelle-bestimmt-zu-viel-design.md`

## Global Constraints

- Zunder-Zeile in jedem Commit-Body: `Zunder: https://zunder.rubeen.dev/#/aufgabe/esaic10fk1eju0qukw8t1jc9`
- Prosa, Kommentare, Testnamen deutsch; Ablauf-Bezeichner englisch (`load_`, `save_`, `is_`), Fachbegriffe deutsch (Wurzel-`AGENTS.md`, Bezeichner-Sprache).
- Neue Route: `PUT /api/org-settings/geocoder`, Wire-Feld `url`; `geocoder` ins Glossar `scripts/api-routen-woerter.tsv` (`geocoder\t-`).
- Migrationen: nächste freie Nummern nach `origin/alpha` (heute 0400, 0401), Prüfung `scripts/check-migrationen.sh`.
- Ablehnungsgrund wörtlich: `Konto ist am Führer nicht Mitglied des Einsatzes.`; unverändert: `Konto am Führer unbekannt.`
- Hinweis der Übernahme wörtlich: `Org-Einstellung „<feld>“ vom Hub nicht übernommen: ungültiger Wert.`
- Hilfetext Geocoder-Feld endet mit `Gilt nur für diese Instanz.`; `rechteText` bei `vomHub`: `außer Geocoder und Fremdebenen`.
- Nach Änderung eines Request-/Response-Typs `scripts/check-typ-codegen.sh`, generierte Dateien mitcommitten.
- Gate vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

1. Antrag über `vor_ort` **ohne** `gegen_id`, mit Ursprung eines Mitglieds → muss weiter ausgeführt werden (ehrlicher Weg; Test in Task 1).
2. Zweite Zustellung desselben Antrags → keine zweite Herkunftszeile (Test in Task 2).
3. ELW ohne lokale Zeile, Hub sendet Ortungs-Schalter nicht → Zeile entsteht mit 0 statt Abbruch (Test in Task 4).
4. Hub sendet noch `geocoder_url` (älterer Hub) → am ELW ignoriert (Test in Task 3).
5. Allgemeiner PUT mit `geocoder_url` im Body (älterer Client) → wird überlesen, Wert bleibt (Test in Task 3).

---

### Task 1: Kontoauflösung im Antrag (INST-09, Entscheidungen 1 und 2)

**Files:**
- Modify: `src/instanz/spiegel/abgleich.rs` (neben `uebersetzt`, Z. 248)
- Modify: `src/instanz/spiegel/antrag.rs` (`ausfuehren_innen`, Z. 1147–1184)
- Test: `tests/instanz_spiegel.rs`, `tests/instanz_vor_ort.rs`

**Interfaces:**
- Produces: `pub fn is_gegenueber_meldend(kopplung: &KopplungZeile) -> bool` in `abgleich.rs` (`richtung() == Some(WirdGemeldet) && art() == Standard`).
- Produces: `pub const NICHT_MITGLIED: &str = "Konto ist am Führer nicht Mitglied des Einsatzes.";` in `antrag.rs`.

- [ ] **Step 1: Failing tests.** Tests rufen `lifeline_hub::instanz::spiegel::antrag::ausfuehren(&pool, &app, &kopplung, meldend, &antrag)` direkt mit einem gebauten `paket::Antrag` (Art `etb_eintrag`, Vorlage/Methode aus `BEANTRAGBAR`, `client_id` gesetzt), `KopplungZeile` über `instanz::repo` geladen.
  - `tests/instanz_spiegel.rs::gegen_id_eines_nicht_mitglieds_wird_mit_eigenem_grund_abgelehnt`: Hub führt, ELW (meldend) schickt `gegen_id` = aktives Hub-Konto ohne Mitgliedschaft → Quittung `abgelehnt`, `grund == NICHT_MITGLIED`, kein ETB-Eintrag.
  - `tests/instanz_spiegel.rs::gegen_id_vom_nicht_meldenden_hub_zaehlt_nicht`: ELW führt, Antrag mit `gegen_id` = ELW-Konto (Mitglied, Einsatzleitung), `ursprung: None`, ausgeführt am ELW mit `meldend = true` → `grund == "Konto am Führer unbekannt."`.
  - `tests/instanz_vor_ort.rs::gegen_id_ueber_vor_ort_zaehlt_nicht`: Antrag mit `gegen_id` eines Mitglieds, ohne Ursprung → `"Konto am Führer unbekannt."`.
  - `tests/instanz_vor_ort.rs::ursprung_eines_nicht_mitglieds_wird_abgelehnt`: Ursprung eines aktiven Kontos ohne Mitgliedschaft → `NICHT_MITGLIED`.
  - `tests/instanz_vor_ort.rs::ursprung_eines_mitglieds_wird_ausgefuehrt` (Review Focus 1): → `uebernommen`.
- [ ] **Step 2:** `cargo test --test instanz_spiegel gegen_id_ && cargo test --test instanz_vor_ort -- gegen_id_ ursprung_eines_` → die vier neuen Ablehnungs-/Ignorier-Tests FAIL, der Mitglieds-Test PASS.
- [ ] **Step 3: Implementieren.** `a.konto.gegen_id` nur lesen, wenn `abgleich::is_gegenueber_meldend(kopplung)`. Die bestehende Kontoabfrage bleibt (→ „unbekannt“); danach `EXISTS (SELECT 1 FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?)`, sonst `abgelehnt(a.id, NICHT_MITGLIED)`.
- [ ] **Step 4:** dieselben Kommandos plus `cargo test --test instanz_spiegel --test instanz_vor_ort` → alles PASS (bestehende Antragstests bleiben grün).
- [ ] **Step 5: Commit** `fix(instanz): Antrag nur als Mitglied, gegen_id nur von meldender Seite`.

### Task 2: Herkunft eines Antrags (Entscheidung 3)

**Files:**
- Create: `migrations/0400_spiegel_antrag_herkunft.sql`
- Modify: `src/instanz/spiegel/antrag.rs` (`ausfuehren`, `write_retry!`-Block Z. 1053ff.)
- Modify: `src/instanz/spiegel/art.rs` (Liste nicht gespiegelter Tabellen), `src/einsatz/schwaerzung_registry.rs`, weitere Wächter, die rot werden
- Test: `tests/instanz_spiegel.rs`

**Interfaces:**
- Consumes: `ausfuehren` aus Task 1.
- Produces: Tabelle `spiegel_antrag_herkunft(id INTEGER PRIMARY KEY, einsatz_id INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE, art TEXT NOT NULL, ergebnis_art TEXT, ergebnis_schluessel TEXT, benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL, gegenueber_kennung TEXT NOT NULL, gegenueber_name TEXT NOT NULL, kopplung_art TEXT NOT NULL CHECK (kopplung_art IN ('standard','vor_ort')), fremde_antrag_id INTEGER NOT NULL, ausgefuehrt_at TEXT NOT NULL)`, Index auf `einsatz_id`.

- [ ] **Step 1: Failing test** `tests/instanz_spiegel.rs::ausgefuehrter_antrag_haelt_seine_herkunft_fest`: ELW meldend mit Erika (Mitglied) → ETB-Antrag am Hub-Spiegel, abgleichen → am ELW genau eine Zeile mit `gegenueber_kennung` = Kennung des Hubs, `kopplung_art = 'standard'`, `benutzer_id` = Erika am ELW, `ergebnis_schluessel` = ID des ETB-Eintrags. Danach `UPDATE spiegel_antrag SET zustand = 'ausstehend'` am Hub, erneut abgleichen → weiterhin genau eine Zeile (Review Focus 2). Abgelehnter Antrag schreibt keine Zeile.
- [ ] **Step 2:** `cargo test --test instanz_spiegel ausgefuehrter_antrag_haelt` → FAIL (Tabelle fehlt).
- [ ] **Step 3: Implementieren.** Migration anlegen; in `ausfuehren` nur bei `ergebnis == "uebernommen"` und nur, wenn der Eingang neu geschrieben wurde (nicht bei gespeicherter Quittung desselben Fingerabdrucks), in derselben Transaktion `INSERT` mit `kopplung.gegenueber_kennung`, `kopplung.gegenueber_name`, `kopplung.art`, `zeit::FORMAT`. Das ausführende Konto reicht `ausfuehren_innen` zurück (Rückgabetyp um `Option<i64>` erweitern oder Quittung + Konto als Tupel). Tabelle in `spiegel::art` als nicht gespiegelt („Herkunft eines ausgeführten Antrags; bleibt beim Führer“), in der Registry als behaltene Prüfspur.
- [ ] **Step 4:** `cargo test --test instanz_spiegel ausgefuehrter_antrag_haelt` PASS; `cargo test --lib schema:: schwaerzung db::` PASS (Wächter).
- [ ] **Step 5: Commit** `feat(instanz): Herkunft ausgeführter Anträge beim Führer festhalten`.

### Task 3: Geocoder-URL je Instanz (Entscheidung 4, Backend)

**Files:**
- Create: `migrations/0401_org_einstellungen_geocoder_lokal.sql` (Trigger `org_einstellungen_schutz_u` wie 0396 ohne die `geocoder_url`-Zeile)
- Modify: `src/instanz/stammdaten/art.rs` (Spalte von `OrgEinstellungen` nach `ORG_EINSTELLUNGEN_LOKAL`)
- Modify: `src/org/einstellungen.rs` (`speichern` ohne `geocoder_url`, `OrgEinstellungenDaten` ohne Feld; neu `save_geocoder`)
- Modify: `src/routes/org_einstellungen.rs` (Feld aus `OrgEinstellungenUpdate`; neuer Handler), `src/app.rs` (Route), `scripts/api-routen-woerter.tsv`
- Test: `tests/instanz_stammdaten.rs`, `tests/org_einstellungen.rs`

**Interfaces:**
- Produces: `pub async fn save_geocoder(pool: &SqlitePool, org_id: i64, erfasser_id: i64, url: Option<&str>) -> Result<OrgEinstellungen, AppError>` (UPSERT von `geocoder_url`, `geaendert_at`, `geaendert_von` in `BEGIN IMMEDIATE`, Endstand unter der Sperre lesen, wie `save_fremdebenen_lan`).
- Produces: `#[derive(Deserialize)] pub struct GeocoderUpdate { pub url: Option<String> }`, Handler `set_geocoder` → `Json<OrgEinstellungenAnzeige>`.

- [ ] **Step 1: Failing tests.**
  - `tests/instanz_stammdaten.rs::geocoder_url_vom_hub_aendert_den_elw_nicht`: Hub mit `geocoder_url = 'http://10.0.0.5:8080'` und Zeitzone, melden → ELW hat Zeitzone, `geocoder_url` NULL; ELW-Admin `PUT /api/org-settings/geocoder {"url":"http://192.168.1.2:8080"}` → 200; Hub ändert Zeitzone und Geocoder, melden → Zeitzone neu, Geocoder am ELW bleibt `http://192.168.1.2:8080`.
  - `tests/instanz_stammdaten.rs::aelterer_hub_mit_geocoder_url_wird_ignoriert` (Review Focus 4): `stammdaten::uebernehmen` direkt mit Lieferung `OrgEinstellungen`, deren `daten` `geocoder_url` tragen → lokaler Wert unverändert.
  - `tests/org_einstellungen.rs::geocoder_route_prueft_die_url`: `{"url":"ftp://x"}` → 400; `{"url":null}` → 200, Wert leer; Nicht-Admin → 403.
  - `tests/org_einstellungen.rs::allgemeiner_put_aendert_den_geocoder_nicht` (Review Focus 5): Geocoder per neuer Route setzen, allgemeiner PUT mit anderem `geocoder_url` → 200, Wert unverändert.
- [ ] **Step 2:** `cargo test --test instanz_stammdaten geocoder && cargo test --test instanz_stammdaten aelterer_hub && cargo test --test org_einstellungen geocoder` → FAIL.
- [ ] **Step 3: Implementieren** (Dateien oben). Bestehende Tests, die `geocoder_url` über den allgemeinen PUT setzen (`grep -rn geocoder_url tests/ src/`), auf die neue Route umstellen.
- [ ] **Step 4:** Kommandos aus Step 2 PASS; `cargo test --lib instanz::stammdaten::art` PASS (Wächter Spalten/Trigger); `scripts/check-api-routen.sh` und `scripts/check-typ-codegen.sh` grün, generierte Dateien mit.
- [ ] **Step 5: Commit** `fix(org): Geocoder-URL gilt je Instanz und kommt nicht mehr vom Hub`.

### Task 4: Feldweise Prüfung der Org-Einstellungen bei der Übernahme (Entscheidung 5)

**Files:**
- Modify: `src/org/einstellungen.rs` (Prüftabelle)
- Modify: `src/instanz/stammdaten/uebernehmen.rs` (vor `upsert`, neben den Konto-Sonderfällen Z. 690ff.)
- Test: `src/org/einstellungen.rs` (Unit), `src/instanz/stammdaten/uebernehmen/tests.rs`

**Interfaces:**
- Produces: `pub fn is_gueltiger_verteilter_wert(spalte: &str, wert: &serde_json::Value) -> bool` in `org::einstellungen` (Zuordnung Spalte → `ist_gueltige_*` aus `einsatz::einstellungen`; `null` gültig außer bei `ortung_im_einsatz`, `ortung_personen`; Bool-Spalten nur 0/1; `ortung_bestaetigt_at` nach `zeit::FORMAT` oder `null`; unbekannte Spalte → `false`).
- Produces: `async fn check_org_einstellungen(conn: &mut SqliteConnection, org_id: i64, daten: &mut Value) -> Result<Vec<String>, AppError>` in `uebernehmen.rs`: ersetzt ungültige und fehlende Werte durch den lokalen Wert, ohne Zeile durch den Spaltenstandard (0 für die Ortungs-Schalter, sonst `null`); `ortung_personen = 1` ohne `ortung_im_einsatz = 1` gilt als ungültig; Hinweis nur für ungültige, nicht für fehlende.

- [ ] **Step 1: Failing tests.**
  - Unit `jede_verteilte_spalte_hat_einen_pruefer`: für jede Spalte von `art::beschreibung(OrgEinstellungen).spalten` liefert `is_gueltiger_verteilter_wert` für einen gültigen Beispielwert `true` (Tabelle im Test) — Wächter gegen neue Spalten ohne Prüfer.
  - Unit `pruefer_wie_die_api`: `("retention_dauer_tage", 0) → false`, `("zeitzone", "Europe/Berlin") → true`, `("zeitzone", "Mars/Olymp") → false`, `("etb_nummer_praefix", "ABCDEFGHIJ") → false`, `("auto_etb_eintraege", 2) → false`.
  - `uebernehmen/tests.rs::ungueltiges_feld_behaelt_den_lokalen_wert`: lokale Zeile mit `retention_dauer_tage = 30`; Lieferung mit `retention_dauer_tage = 0`, `zeitzone = 'UTC'` → 30 bleibt, Zeitzone `UTC`, `ergebnis.hinweise` enthält `Org-Einstellung „retention_dauer_tage“ vom Hub nicht übernommen: ungültiger Wert.`
  - `uebernehmen/tests.rs::fehlende_ortungs_schalter_ohne_lokale_zeile` (Review Focus 3): keine lokale Zeile, Lieferung ohne `ortung_*` → Zeile entsteht, `ortung_im_einsatz = 0`, kein Hinweis.
- [ ] **Step 2:** `cargo test --lib org::einstellungen && cargo test --lib instanz::stammdaten::uebernehmen` → neue Tests FAIL.
- [ ] **Step 3: Implementieren.** `check_org_einstellungen` für `StammdatenArt::OrgEinstellungen` auf `uebersetzt` anwenden, Hinweise in `ergebnis.hinweise`.
- [ ] **Step 4:** Kommandos aus Step 2 PASS; `cargo test --test instanz_stammdaten` PASS.
- [ ] **Step 5: Commit** `fix(instanz): verteilte Org-Einstellungen feldweise prüfen`.

### Task 5: Oberfläche (Entscheidung 7)

**Files:**
- Modify: `frontend/src/api/orgEinstellungen.ts`, `frontend/src/pages/einstellungen/orgEinstellungenForm.ts`, `frontend/src/pages/einstellungen/AnzeigeEinstellungen.tsx`
- Test: `frontend/src/api/orgEinstellungen.test.ts`, `frontend/src/pages/einstellungen/AnzeigeEinstellungen.test.tsx`

**Interfaces:**
- Consumes: `PUT /api/org-settings/geocoder` aus Task 3.
- Produces: `export function setzeGeocoder(url: string | null): Promise<OrgEinstellungen>`.

- [ ] **Step 1: Failing tests.** API-Test: `setzeGeocoder('http://x.de')` ruft `PUT /api/org-settings/geocoder` mit `{ url: 'http://x.de' }`. Seitentest `geocoder_ist_unter_hub_einstellungen_bedienbar`: `vomHub`, Admin → Feld „Geocoder-URL“ aktiv, Zeitzone gesperrt; Wert ändern, Speichern → nur `setzeGeocoder` (`'http://neu.de'`), kein allgemeiner PUT; Text „außer Geocoder und Fremdebenen“ sichtbar. Ohne Hub: Speichern mit geänderter URL → allgemeiner PUT ohne `geocoder_url` plus `setzeGeocoder`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/api/orgEinstellungen.test.ts src/pages/einstellungen/AnzeigeEinstellungen.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren.** `zuUpdate`/`normalisiereAnzeige` ohne `geocoder_url`; Mutation analog `lan` um `geocoder` erweitern (geändert = getrimmter Formwert ≠ geladener Wert, leer → `null`); Feld `disabled={!istAdmin}`; `extra` um „ Gilt nur für diese Instanz.“ ergänzen; `rechteText` anpassen.
- [ ] **Step 4:** Kommando aus Step 2 PASS; `mise exec -- pnpm -C frontend exec tsc --noEmit` und Lint grün.
- [ ] **Step 5: Commit** `feat(einstellungen): Geocoder-URL am ELW selbst pflegen`.

### Task 6: Regeln, Doku, Gate

**Files:**
- Modify: `src/AGENTS.md` (Instanzkopplung bei `uebersetzt`; Stammdaten-Verteilung), `docs/security/codeql-triage.md` (#9), `docs/anwender/kapitel/verwaltung.md` (Ort-Vorschau)

- [ ] **Step 1:** Regeltexte aus Design-Doc, Entscheidung 6, einfügen; Triage #9 um Hub-Weg und Schließung (LLH-2183) ergänzen; Anwenderdoku: Geocoder gilt je Instanz, am ELW selbst einzutragen. Mitänderungsregeln aus `docs/anwender/AGENTS.md` beachten.
- [ ] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ein Aufruf, Ergebnis für den PR festhalten).
- [ ] **Step 3: Commit** `docs: Regeln und Triage zu LLH-2183`.
