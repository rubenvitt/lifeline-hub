# Rechtematrix und eigene Einsatzrollen — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/ryz4tkb668ol8kli8kmtztpp

**Goal:** Einsatz-Gates prüfen Einzelrechte statt fester Rollen; der System-Admin legt eigene
Einsatzrollen mit einem Rechtebaum an, die Einsatzleitung weist sie zu, und der Server setzt genau
deren Rechte durch.

**Architecture:** Ein fester Rechtekatalog in `src/einsatz/recht.rs`; die vier heutigen Rollen
sind dort feste Rechtemengen. Eigene Rollen stehen in der Tabelle `einsatzrolle`, die
Mitgliedschaft trägt einen Abzug ihrer Rechte (`rechte`, `rolle_name`, `rolle_id`). `EinsatzKontext`
lädt eine `Rechte`-Menge, alle Gate-Extractoren und direkten Prüfstellen fragen sie. Die
Oberfläche spiegelt `meine_rechte` aus dem Einsatzkopf über `schreibrecht.ts`.

**Tech Stack:** Rust (axum, sqlx/SQLite, utoipa), React + TypeScript (Vite, TanStack Query,
vitest), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`
(freigegeben 07.12.2026). Abschnittsnummern unten („Spec §5“) verweisen dorthin.

## Global Constraints

- Rechte-Schlüssel (Wire, englisch): `module:<modul_key>:record`, `module:<modul_key>:write`,
  `incident:edit`, `incident:modules`, `incident:members`, `incident:devices`, `incident:helpers`,
  `incident:sharing`, `incident:close`, `incident:retention`, `incident:archive_read`,
  `incident:privacy`, `incident:leadership`, `incident:command`. Lesen ist **kein** Recht.
- `record` gibt es nur für die Module `meldungen`, `chat`, `etb`. Modulrechte für alle Schlüssel
  aus `MODUL_KEYS` außer `NICHT_AUSBLENDBAR`. `write` ⇒ `record` (wo es `record` gibt).
- Mitgelieferte Rollen (Spec §2): `einsatzleitung` = alles; `fuehrungspersonal` = alle
  `module:*:write` (+ `record`), `incident:edit`, `incident:leadership`; `mitarbeit` =
  `module:{meldungen,chat,etb}:record`; `beobachter` = nichts.
- Grenzwerte bleiben (Wurzel-`AGENTS.md`): `einsatz_rolle`, `meine_rolle`, `benoetigte_rolle`,
  `AppError::LetzteEinsatzleitung` behalten Namen und Werte. Neue Felder in bestehenden DTOs deutsch
  (`meine_rechte`, `meine_rolle_name`, `rolle_id`, `rolle_name`, `rechte`), neue DTOs englisch.
- Neue Route: `/api/incident-roles` (Glossar `scripts/api-routen-woerter.tsv` um
  `incident-roles<TAB>Einsatzrollen` ergänzen), Katalog unter `/api/incident-roles/catalog`.
- Bezeichner nach Wurzel-`AGENTS.md` (Fachbegriffe deutsch, Technik englisch).
- Jede DTO-Änderung: `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Migration: nächste freie Nummer auf `alpha` (`migrations/AGENTS.md`); Umbau von
  `einsatz_mitgliedschaft` mit `-- no-transaction`, Trigger der Spiegelung (0314, 0363) neu anlegen.
- ADR: nächste freie Nummer (`git fetch origin alpha`, `scripts/adr-fuer.sh --alle`), < 80 Zeilen,
  Form nach `docs/architektur/AGENTS.md`; ADR-0005 bleibt unverändert (unveränderlich).
- Gates vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`. Kein `| tail` um Gates.
- Kein Verhaltenswechsel für bestehende Einsätze (Spec Ziel 6); der Äquivalenztest aus Task 1 ist
  der Beweis und bleibt grün, bis die alten Prädikate in Task 4 verschwinden (dann gegen eine
  eingefrorene Tabelle der alten Antworten).

## Review Focus

1. **Rolle geändert, während die Person arbeitet:** die nächste Anfrage gilt mit den neuen Rechten
   (kein Cache in Sitzung oder Kontext). Test in Task 5: `rollenaenderung_wirkt_bei_der_naechsten_anfrage`.
2. **Bearbeiten nimmt mehreren Einsätzen die letzte verwaltende Person:** 409 nennt alle betroffenen
   Einsätze, nichts wird gespeichert. Test in Task 5:
   `rolle_ohne_zugriff_verwalten_scheitert_mit_allen_betroffenen_einsaetzen`.
3. **Eigene Rolle mit `incident:leadership`, Grundstufe `beobachter`, trägt eine Funktion:** am
   neuen Spiegel bleibt die Funktion, an einem älteren wird sie Freitext. Test in Task 7:
   `funktion_einer_eigenen_fuehrungsrolle_ueberlebt_die_spiegelung`.
4. **Unbekannter Rechte-Schlüssel** (manipulierte Anfrage, neueres Gegenüber): Speichern → 422;
   beim Empfang vom Gegenüber wird er verworfen, nie gewährt. Tests in Task 1
   (`unbekannter_schluessel_wird_abgelehnt`) und Task 7 (`unbekannte_rechte_vom_gegenueber_gewaehren_nichts`).
5. **Rolle nur noch in abgeschlossenen Einsätzen vergeben:** Löschen geht, der abgeschlossene
   Einsatz zeigt weiter den Namen aus dem Abzug. Test in Task 5:
   `rolle_nur_in_abgeschlossenen_einsaetzen_ist_loeschbar`.

---

### Task 1: Rechtekatalog, mitgelieferte Rollen, Äquivalenztest

**Files:**
- Create: `src/einsatz/recht.rs`
- Modify: `src/einsatz/mod.rs` (`pub mod recht;`)
- Test: `src/einsatz/recht.rs` (`#[cfg(test)]`), `tests/einsatz_rechte_aequivalenz.rs`

**Interfaces:**
- Produces:
  - `pub enum Recht { ModulErfassen(&'static str), ModulSchreiben(&'static str), Einsatz(EinsatzRecht) }`
    mit `fn key(&self) -> String` und `fn parse(s: &str) -> Option<Recht>` (nur gültige Modulschlüssel).
  - `pub enum EinsatzRecht { Edit, Modules, Members, Devices, Helpers, Sharing, Close, Retention, ArchiveRead, Privacy, Leadership, Command }` mit `as_str()` (Wire-Werte aus Global Constraints).
  - `pub struct Rechte(BTreeSet<Recht>)`: `fn hat(&self, r: &Recht) -> bool`, `fn darf_schreiben(&self, modul: &str) -> bool`, `fn darf_erfassen(&self, modul: &str) -> bool` (schreiben ⇒ erfassen), `fn darf_irgendwo_schreiben(&self) -> bool`, `fn darf_irgendwo_erfassen(&self) -> bool`, `fn hat_einsatzrecht(&self, r: EinsatzRecht) -> bool`, `fn keys(&self) -> Vec<String>`, `fn aus_keys(keys: &[String]) -> Result<Rechte, Vec<String>>` (Err = unbekannte/ungültige Schlüssel), `fn vervollstaendigt(self) -> Rechte` (ergänzt `record` zu `write`).
  - `pub fn mitgeliefert(rolle: EinsatzRolle) -> Rechte`
  - `pub fn grundstufe(rechte: &Rechte) -> EinsatzRolle` (höchste mitgelieferte Rolle ⊆ `rechte`, sonst `Beobachter`).
  - `pub const KATALOG_STAND: i64 = 1;`
  - `pub fn katalog() -> Vec<RechteGruppe>` mit `pub struct RechteGruppe { pub key: &'static str, pub rechte: Vec<KatalogRecht> }` (Gruppen `module`, `incident_admin`, `closing_privacy`, `leadership`; Reihenfolge nach Spec §1); `KatalogRecht { key: String, modul: Option<&'static str>, stufe: Option<&'static str> }`. Beschriftungen bleiben im Frontend.

- [ ] **Step 1: Tests in `recht.rs` schreiben:** `mitgelieferte_rollen_entsprechen_der_tabelle` (je Rolle die Menge aus Global Constraints, Anzahl: `einsatzleitung` = 32 `write` + 3 `record` + 12 Einsatzrechte), `schreiben_schliesst_erfassen_ein`, `record_gibt_es_nur_bei_meldungen_chat_etb` (`Recht::parse("module:lagekarte:record") == None`), `unbekannter_schluessel_wird_abgelehnt` (`aus_keys(&["module:gibtsnicht:write".into(), "incident:edit".into()])` → `Err(vec!["module:gibtsnicht:write"])`), `grundstufe_ist_die_hoechste_enthaltene_rolle` (FüPers-Menge + `incident:members` → `Fuehrungspersonal`; nur `module:etb:write` → `Beobachter`; Mitarbeit-Menge + `module:lagekarte:write` → `Mitarbeit`), `katalog_enthaelt_jedes_recht_genau_einmal` (Vereinigung der Katalog-Keys == `mitgeliefert(Einsatzleitung).keys()`).
- [ ] **Step 2: Äquivalenztest schreiben** `tests/einsatz_rechte_aequivalenz.rs`: `jede_mitgelieferte_rolle_entscheidet_wie_ihre_alten_praedikate` — für jede `EinsatzRolle` und jeden Modulschlüssel: `mitgeliefert(r).darf_schreiben(m) == r.darf_schreiben()`, `.darf_erfassen(m) == (r.darf_schreiben() || (r.darf_erfassen() && m ∈ {meldungen,chat,etb}))`, `hat_einsatzrecht(Members) == r.ist_einsatzleitung()`, `hat_einsatzrecht(Leadership) == r.gehoert_zur_fuehrung()`, `hat_einsatzrecht(Edit) == r.darf_schreiben()`. Zusätzlich eine eingefrorene Tabelle `ERWARTET: &[(&str /*rolle*/, &str /*recht*/, bool)]` mit allen Kombinationen, die nach Task 4 allein übrig bleibt.
- [ ] **Step 3: Tests laufen lassen, sie scheitern** — `cargo test --lib einsatz::recht` und `cargo test --test einsatz_rechte_aequivalenz` → Kompilierfehler (Modul fehlt).
- [ ] **Step 4: `recht.rs` umsetzen** nach Interfaces; Modulliste aus `modul::MODUL_KEYS` gefiltert mit `ist_ausblendbar`.
- [ ] **Step 5: Tests grün** — dieselben Kommandos → PASS.
- [ ] **Step 6: Commit** `feat(einsatz): Rechtekatalog und mitgelieferte Rollen (LLH-2282)`.

### Task 2: Datenbank — Einsatzrollen und Rechte an der Mitgliedschaft

**Files:**
- Create: `migrations/<nnnn>_einsatzrolle.sql` (`-- no-transaction`)
- Modify: `src/einsatz/repo.rs` (`mitgliedschaft_von`, `setze_mitgliedschaft`, Anlegen mit Mitgliedern `:327`/`routes/einsatz.rs:113`), `src/einsatz/mod.rs` (`MitgliedAnzeige`), neues `src/einsatzrolle/{mod.rs,repo.rs}`
- Test: `src/einsatzrolle/repo.rs` (`#[cfg(test)]`), `tests/migration_einsatzrolle.rs`

**Interfaces:**
- Consumes: Task 1 (`Rechte::keys/aus_keys`, `grundstufe`).
- Produces:
  - Tabelle `einsatzrolle(id INTEGER PK, org_id INTEGER NOT NULL REFERENCES organisation(id), name TEXT NOT NULL, beschreibung TEXT, rechte TEXT NOT NULL /*JSON-Array der Keys*/, katalog_stand INTEGER NOT NULL, angelegt_at, angelegt_von, geaendert_at, geaendert_von, UNIQUE(org_id, name))`.
  - `einsatz_mitgliedschaft` neu mit `rolle_id INTEGER` (kein FK, Spec §7), `rolle_name TEXT`, `rechte TEXT` (JSON-Array, NULL = mitgeliefert); CHECK `fuehrungsfunktion … IN (…)` entfällt, CHECK auf `einsatz_rolle` bleibt; alle Trigger der Tabelle (Spiegelschutz 0314/0363, Log) unverändert neu angelegt.
  - `einsatzrolle::repo`: `list(pool, org_id) -> Vec<Einsatzrolle>`, `load(pool, org_id, id) -> Option<Einsatzrolle>`, `create(tx, org_id, neu: &EinsatzrolleEingabe, von) -> i64`, `update(tx, org_id, id, eingabe, von)`, `delete(tx, org_id, id)`; `pub struct Einsatzrolle { id, org_id, name, beschreibung, rechte: Rechte, katalog_stand }`.
  - `repo::setze_mitgliedschaft(…, zuweisung: RollenZuweisung)` mit `pub enum RollenZuweisung { Mitgeliefert(EinsatzRolle), Eigene(Einsatzrolle) }` — schreibt `einsatz_rolle` = Grundstufe, `rolle_id`, `rolle_name`, `rechte`.

- [ ] **Step 1: Failing tests**: `tests/migration_einsatzrolle.rs` — `bestehende_mitgliedschaften_bleiben_mitgeliefert` (Zeile vor der Migration angelegt → danach `rechte IS NULL`, `rolle_id IS NULL`, Rolle gleich), `spiegelschutz_trigger_greift_nach_dem_umbau` (Schreiben auf eine Spiegel-Zeile → Fehler wie vorher), `funktion_bei_eigener_fuehrungsrolle_unter_grundstufe_erlaubt`; Repo — `eigene_rolle_zuweisen_schreibt_abzug_und_grundstufe`.
- [ ] **Step 2: Scheitern sehen** — `cargo test --test migration_einsatzrolle` → FAIL.
- [ ] **Step 3: Migration und Repo umsetzen** (Muster Tabellenumbau: `migrations/AGENTS.md`; Trigger-Text aus der letzten Migration der Tabelle übernehmen).
- [ ] **Step 4: Grün** — `cargo test --test migration_einsatzrolle` und `cargo test --lib einsatzrolle` → PASS; `./scripts/check-all.sh --nur migrationen` (bzw. das Bündel aus `scripts/AGENTS.md`) → grün.
- [ ] **Step 5: Commit** `feat(einsatz): Einsatzrollen und Rechte an der Mitgliedschaft speichern (LLH-2282)`.

### Task 3: EinsatzKontext trägt Rechte, Gates prüfen Rechte

**Files:**
- Modify: `src/einsatz/kontext.rs`, `src/einsatz/berechtigung.rs`, `src/einsatz/repo.rs:560` (`rolle_von`), `src/geraet/mod.rs:212` (`rolle()` → `rechte()`), alle Handler mit `EinsatzLeitungszugriff` (`src/routes/helfer.rs`, `routes/einsatz.rs`, `routes/geraet.rs`, `routes/drohne.rs`, `routes/einsatz_person.rs`), `tests/einsatz_kontext_guard.rs`
- Test: `tests/einsatz_rechte_gates.rs` (neu), bestehende Suiten

**Interfaces:**
- Consumes: Task 1 (`Rechte`, `EinsatzRecht`, `mitgeliefert`).
- Produces:
  - `EinsatzKontext { …, pub rechte: Rechte }` (bisheriges `rolle` bleibt). Mitglied: `repo::mitgliedschaft_von(pool, einsatz_id, benutzer_id) -> Result<Option<(EinsatzRolle, Rechte)>, AppError>` (ersetzt `rolle_von`; liest `rechte`, NULL → `mitgeliefert(einsatz_rolle)`). Gerät: `Funktionsansicht::rechte(self) -> Rechte` = `mitgeliefert(alte rolle())` ohne `Leadership`. Ohne Mitgliedschaft: leer.
  - `EinsatzKontext::fordere_recht(&self, r: EinsatzRecht) -> Result<(), AppError>`, `fordere_modul_schreiben(&self, modul: Option<&str>)`, `fordere_modul_erfassen(&self, modul: Option<&str>)` (`None` = „in irgendeinem Modul“, Spec §5 `OhneModul`).
  - `pub trait RechtMarker { const RECHT: EinsatzRecht; }` mit Markern `ZugriffVerwalten`, `GeraeteKoppeln`, `HelferVerwalten`, `FreigabenNachAussen`, `EinsatzAbschliessen`, `Datenschutz` in `src/einsatz/recht.rs`.
  - `EinsatzLeitungszugriff<R: RechtMarker, M: ModulMarker = OhneModul>`: Org-Floor → `fordere_recht(R::RECHT)` → Modul → aktiv. Name bleibt (ADR-0005 nennt ihn).
  - `berechtigung::lese_sperre(…, rechte: &Rechte, …)`: Nachlauf-Zweig fragt `hat_einsatzrecht(ArchiveRead)` statt `ist_einsatzleitung`; `modul_freigabe(…, fuehrung: bool)` statt `einsatz_rolle` (`einsatzfuehrung` ⇒ `fuehrung`), `fuehrung` = `modul_rolle().is_some() && rechte.hat_einsatzrecht(Leadership)` (Gerät: false).

- [ ] **Step 1: Failing test** `tests/einsatz_rechte_gates.rs` (Testhelfer wie in bestehenden `tests/*`): Mitgliedschaften mit eigener Rolle über `setze_mitgliedschaft(…, RollenZuweisung::Eigene(…))` aus Task 2 — `nur_lagekarte_schreiben` bekommt 200 auf einen Lagekarten-Schreibweg und 403 auf einen Kräfte-Schreibweg; `erfassen_ohne_schreiben_darf_nur_eigenes` (ETB-Eintrag erfassen 201, fremden berichtigen 403); `ohne_archive_read_nach_der_nachlauffrist_kein_lesen`; `leitungszugriff_fragt_das_einzelrecht` (`incident:devices` ohne `incident:members`: Gerät anlegen 201, Mitglied setzen 403).
- [ ] **Step 2: Scheitern sehen** — `cargo test --test einsatz_rechte_gates` → FAIL.
- [ ] **Step 3: Umsetzen** nach Interfaces; Gate-Tabelle Spec §5. Die 21 `EinsatzLeitungszugriff`-Handler bekommen ihren Marker nach Spec §1 (Tabelle „Was hinter den Einzelrechten steht“): `helfer.rs` → `HelferVerwalten`, Mitglied-Routen → `ZugriffVerwalten`, Abschließen/Abschlussprüfung → `EinsatzAbschliessen`, `geraet.rs` → `GeraeteKoppeln`, `drohne.rs` → `FreigabenNachAussen`, Personen-Abgleich → `Datenschutz`. `EinsatzVerwaltungszugriff` → `Edit` oder Admin; `EinsatzFuehrungszugriff` → `Command` oder Admin; `EinsatzWiedereroeffnungszugriff` → `Close` oder Admin.
- [ ] **Step 4: Wächter nachziehen** `tests/einsatz_kontext_guard.rs`: bei `EinsatzLeitungszugriff<A, B>` ist der Modul-Marker der **zweite** Typparameter (einer → `OhneModul`); der erste muss ein Name aus `RECHT_MARKER` sein (neue Konstante, gespiegelt aus `recht.rs`).
- [ ] **Step 5: Grün** — `cargo test --test einsatz_rechte_gates --test einsatz_kontext_guard --test einsatz_rechte_aequivalenz` und die volle Backend-Suite im Hintergrund in einem Aufruf (`cargo test`) → PASS.
- [ ] **Step 6: Commit** `refactor(einsatz): Gates prüfen Einzelrechte statt Rollen (LLH-2282)`.

### Task 4: Direkte Prüfstellen, Benachrichtigungen, alte Prädikate weg

**Files:**
- Modify: die Stellen aus Spec §1/§12 — `routes/lage_snapshot.rs:154`, `routes/einsatz_person.rs:2146,2161,2224,2270`, `routes/uhs_anhang.rs:145`, `routes/einsatz_anbindungen.rs:45,84,126,194`, `routes/geraet.rs:79`, `routes/lagebild_extern.rs:117,142,197`, `src/einsatz/leitung_freigabe.rs:17`, `routes/live.rs:116`, `routes/einsatz.rs:481,594,638,689,1140,1253`, `routes/support.rs:285`, `routes/einsatz_personal.rs:769`, `routes/karte_fremdebene.rs:46`, `planung/uebernahme.rs:372`, `instanz/spiegel/antrag.rs:540`, `einsatz/repo.rs:2357`, `routes/etb.rs:151-186`, `etb/mod.rs:152`, `meldung/mod.rs:570`, `routes/meldung_korrektur.rs:137`, `routes/anhang.rs:57`, `benachrichtigung/aufloesung.rs:133-149,225,260`, `auth/session.rs:814`, `src/einsatz/mod.rs:117-153`
- Test: bestehende Suiten (`tests/einsatzrolle_mitarbeit.rs`, `tests/benachrichtigung*.rs`, …), `tests/einsatz_rechte_gates.rs` erweitern

**Interfaces:**
- Consumes: Task 3 (`ctx.rechte`, `fordere_recht`), Task 2 (Spalte `rechte`).
- Produces: keine neuen Namen. `EinsatzRolle` behält nur `as_str`/`parse`; die Methoden `ist_einsatzleitung`, `gehoert_zur_fuehrung`, `darf_schreiben`, `darf_erfassen`, `ist_mitarbeit` werden gelöscht (der Äquivalenztest nutzt danach nur `ERWARTET`).

- [ ] **Step 1: Failing tests** in `tests/einsatz_rechte_gates.rs`: `eigene_rolle_ohne_privacy_sieht_kein_personen_audit` (403), `funktionshinweis_erreicht_traeger_mit_leadership_ohne_schreibrecht` (Mitgliedschaft mit nur `incident:leadership` und Funktion S2 bekommt die Benachrichtigung an S2), `modulschreiber_hinweis_folgt_dem_modulrecht`, `personal_stammdaten_liest_nur_wer_personal_schreibt` (`PersonalLeser`).
- [ ] **Step 2: Scheitern sehen** — `cargo test --test einsatz_rechte_gates` → FAIL.
- [ ] **Step 3: Umstellen**: jede Stelle auf das Recht nach Spec §1; `ist_mitarbeit()`-Zweige → `rechte.darf_erfassen(m) && !rechte.darf_schreiben(m)` mit dem Modul der Route; Benachrichtigungen nach Spec §9; `PersonalLeser` prüft `module:personal:write` aus `rechte` bzw. `mitgeliefert(einsatz_rolle)`. Danach die fünf Methoden löschen; `cargo build` zeigt jeden übrigen Aufrufer.
- [ ] **Step 4: Grün** — `cargo test` (ganze Suite, ein Hintergrundaufruf) → PASS; `git grep -n "ist_einsatzleitung\|gehoert_zur_fuehrung\|darf_erfassen()\|ist_mitarbeit()" src` → keine Treffer.
- [ ] **Step 5: Commit** `refactor(einsatz): direkte Rollenprüfungen fragen Rechte (LLH-2282)`.

### Task 5: Rollen-API, Zuweisen, Invariante „Zugriff verwalten“

**Files:**
- Create: `src/routes/einsatzrolle.rs`
- Modify: `src/app.rs` (Routen), `scripts/api-routen-woerter.tsv`, `src/routes/einsatz.rs:1179,1227` (`MitgliedRolle` um `rolle_id: Option<i64>`), `src/einsatz/repo.rs:2310,2460,2496,2568,2612`, `src/routes/benutzer.rs:311-336`, `src/admin/audit*` (Aktionen `einsatzrolle_angelegt|geaendert|geloescht`), ETB-Systemeintrag
- Test: `tests/einsatzrolle_api.rs`

**Interfaces:**
- Consumes: Task 2 (`einsatzrolle::repo`, `RollenZuweisung`), Task 3 (`ctx.rechte`), Task 1 (`katalog`, `KATALOG_STAND`, `aus_keys`).
- Produces:
  - `GET /api/incident-roles` → `Vec<IncidentRole>` (`{ id: Option<i64>, builtin: Option<String>, name, description, permissions: Vec<String>, catalog_outdated: bool, summary: String }`; mitgelieferte mit `id: None`, `builtin: Some(key)`). Lesen: System-Admin der Org und jedes Mitglied mit `incident:members` in einem laufenden Einsatz der Org (einfach: jede angemeldete Person der Org).
  - `GET /api/incident-roles/catalog` → `Vec<RechteGruppe>` + `version`.
  - `POST /api/incident-roles`, `PUT /api/incident-roles/{rolle_id}`, `DELETE /api/incident-roles/{rolle_id}` — `AdminUser`, 422 bei unbekannten Rechten (Liste) oder leerem Namen, 409 bei Namensdoppel.
  - `PUT /api/incidents/{id}/members/{benutzer_id}` nimmt `rolle_id` (hat Vorrang vor `einsatz_rolle`; fremde Org → 404).
  - `repo::fordere_zugriff_verwalten_bleibt_tx(conn, einsatz_ids: &[i64]) -> Result<(), AppError>` ersetzt `ist_letzte_aktive_einsatzleitung_tx`/`einsaetze_mit_letzter_aktiver_leitung_tx` (zählt aktive Konten mit `incident:members` aus `rechte` bzw. mitgeliefert).

- [ ] **Step 1: Failing tests** `tests/einsatzrolle_api.rs`: `admin_legt_rolle_an_und_einsatzleitung_weist_sie_zu` (Akzeptanzkriterium: danach 200 auf Lagekarte schreiben, 403 auf Kräfte schreiben), `nicht_admin_darf_keine_rolle_anlegen` (403), `unbekanntes_recht_ergibt_422`, `rollenaenderung_wirkt_bei_der_naechsten_anfrage`, `rollenaenderung_schreibt_etb_eintrag_in_jedem_laufenden_einsatz`, `rolle_ohne_zugriff_verwalten_scheitert_mit_allen_betroffenen_einsaetzen` (409, Body nennt beide Einsätze, Rolle unverändert), `vergebene_rolle_ist_nicht_loeschbar` (409), `rolle_nur_in_abgeschlossenen_einsaetzen_ist_loeschbar` (204; Mitgliederliste des abgeschlossenen Einsatzes zeigt `rolle_name`), `letzte_person_mit_zugriff_verwalten_bleibt_geschuetzt` (herabstufen/entfernen → 409), `deaktivieren_mit_bestaetigung_geht_weiter_durch`, `abgeschlossene_einsaetze_behalten_ihren_abzug`, `rolle_einer_fremden_org_ist_nicht_zuweisbar` (404).
- [ ] **Step 2: Scheitern sehen** — `cargo test --test einsatzrolle_api` → FAIL.
- [ ] **Step 3: Umsetzen**: Handler, Nachführen in derselben Transaktion (nur `spiegel = 0`, nur `status = 'aktiv'`), ETB-Systemeintrag „Rolle <Name> geändert“, Admin-Protokoll; Invariante an allen vier Stellen (Spec §6); `bestimme_einsatzleitung` vergibt `Mitgeliefert(Einsatzleitung)`.
- [ ] **Step 4: Grün** — `cargo test --test einsatzrolle_api` → PASS; `scripts/check-api-routen.sh` → grün.
- [ ] **Step 5: Commit** `feat(einsatz): eigene Einsatzrollen anlegen und zuweisen (LLH-2282)`.

### Task 6: Wire — Rechte im Einsatzkopf und in der Mitgliederliste

**Files:**
- Modify: `src/einsatz/mod.rs:316` (`EinsatzAnzeige`), `:494` (`MitgliedAnzeige`), die Lader dazu in `src/einsatz/repo.rs`, `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`
- Test: `tests/einsatz_rechte_gates.rs` (Antwort-Form)

**Interfaces:**
- Consumes: Task 3 (`ctx.rechte`), Task 2 (Spalten).
- Produces: `EinsatzAnzeige.meine_rechte: Vec<String>` (Gerät: seine Rechte; Fremdleser: leer), `EinsatzAnzeige.meine_rolle_name: Option<String>`, `MitgliedAnzeige.rolle_id: Option<i64>`, `.rolle_name: Option<String>`, `.rechte: Vec<String>` (wirksam, auch bei mitgelieferter Rolle befüllt). `meine_rolle` bleibt Grundstufe.

- [ ] **Step 1: Failing test** `einsatzkopf_nennt_die_wirksamen_rechte` (eigene Rolle → `meine_rechte` == gespeicherte Menge, `meine_rolle` == Grundstufe; mitgelieferte Mitarbeit → die drei `record`).
- [ ] **Step 2: Scheitern sehen**, **Step 3: umsetzen**, **Step 4:** `cargo test --test einsatz_rechte_gates` → PASS und `scripts/check-typ-codegen.sh` → grün mit neu erzeugten Dateien.
- [ ] **Step 5: Commit** `feat(einsatz): Rechte im Einsatzkopf und an Mitgliedern ausliefern (LLH-2282)`.

### Task 7: Instanzkopplung

**Files:**
- Modify: `src/instanz/melden.rs` (Fähigkeit `rollen_rechte` wie `rolle_mitarbeit`, Test-Hook `rollen_rechte_fuer_tests`), `src/instanz/repo.rs` (Spalte `gegenueber_rollen_rechte`, eigene Migration nach der aus Task 2), `src/instanz/spiegel/liefern.rs` (neben `herabstufen_fuer`), `src/instanz/spiegel/uebernehmen.rs:1030,1081`, `src/instanz/fuehrung*.rs` / `src/routes/fuehrung.rs` (Sperre)
- Test: bestehende Spiegel-Suiten (`tests/instanz_spiegel*.rs`), neue Fälle dort

**Interfaces:**
- Consumes: Task 1 (`Rechte::aus_keys`, `grundstufe`), Task 2 (Spalten).
- Produces: `fn ohne_rollen_rechte_fuer(a: &Absender, t: &Tabelle, daten: &mut Map<String, Value>)` (entfernt `rolle_id`, `rolle_name`, `rechte`, wenn das Gegenüber die Fähigkeit nicht hat); beim Empfang von einem Gegenüber ohne Fähigkeit werden die drei Spalten auf NULL gesetzt; unbekannte Rechte-Schlüssel beim Empfang verwerfen (`aus_keys` → nur die gültigen). `strip_funktion` fragt `incident:leadership` der empfangenen Menge (NULL → mitgeliefert der Rolle). Führungswechsel: `AppError::ForbiddenMit("Eigene Rollen vergeben; die andere Installation kennt sie nicht")` (bzw. die Konflikt-Variante, die die Führungsrouten heute nutzen) in Übergabe, Anfrage und Übernahme, wenn das Gegenüber `rollen_rechte = false` und eine Mitgliedschaft mit `rolle_id IS NOT NULL` existiert.

- [ ] **Step 1: Failing tests**: `eigene_rolle_reist_mit_rechten_zum_spiegel` (Spiegel prüft dort mit derselben Menge: Lagekarte ja, Kräfte nein), `aelteres_gegenueber_bekommt_die_grundstufe_ohne_rechtespalten`, `funktion_einer_eigenen_fuehrungsrolle_ueberlebt_die_spiegelung`, `unbekannte_rechte_vom_gegenueber_gewaehren_nichts`, `fuehrungswechsel_zu_aelterer_instanz_ist_gesperrt_solange_eigene_rollen_vergeben_sind` (und mit nur mitgelieferten Rollen erlaubt), `antrag_am_spiegel_prueft_der_fuehrer_mit_den_rechten`.
- [ ] **Step 2: Scheitern sehen** — die betroffenen Testdateien → FAIL.
- [ ] **Step 3: Umsetzen** nach Interfaces (Muster `rolle_mitarbeit`, ADR-0088).
- [ ] **Step 4: Grün** — die Spiegel-Suiten → PASS.
- [ ] **Step 5: Commit** `feat(instanz): Rechte eigener Einsatzrollen reisen mit der Mitgliedschaft (LLH-2282)`.

### Task 8: Oberfläche — Rechte statt Rollen in `schreibrecht.ts`

**Files:**
- Modify: `frontend/src/einsatz/schreibrecht.ts`, `frontend/src/einsatz/schreibrecht.guard.test.ts`, `frontend/src/einsatz/schreibrecht.test.ts`, alle Aufrufer (~97 Dateien; `rg -l "darfImEinsatzSchreiben|darfImEinsatzErfassen|darfBeantragen|darfErfassungBeantragen|istMitarbeit|istEinsatzLeitung|darfEinsatzLeiten" frontend/src`), `frontend/src/pages/MitgliederAbschnitt.tsx:44,55,293-296`, `frontend/src/components/nurAnsicht.ts`, `frontend/src/einsatz/sackgasse.ts`
- Test: `schreibrecht.test.ts`, Guard

**Interfaces:**
- Consumes: Task 6 (`meine_rechte` im Typ `EinsatzAnzeige`).
- Produces: `hatRecht(einsatz, recht: string): boolean`; `darfImEinsatzSchreiben(einsatz, modul: ModulKey | null)`, `darfImEinsatzErfassen(einsatz, modul: ModulKey | null)`, `darfBeantragen(einsatz, modul: ModulKey | null)`, `darfErfassungBeantragen(einsatz, modul: ModulKey | null)` — Modulparameter **Pflicht** (der Compiler findet jede Aufrufstelle), `null` = „in irgendeinem Modul“. `istMitarbeit(einsatz, modul)` → `nurErfassen(einsatz, modul)` (erfassen ∧ ¬schreiben). `darfEinsatzLeiten` → `darfZugriffVerwalten`; `istEinsatzLeitung` entfällt zugunsten des jeweiligen Rechts (Geräte → `incident:devices`, Helfer → `incident:helpers`, …). `ModulKey` aus der bestehenden Modul-Registry.

- [ ] **Step 1: Failing tests** in `schreibrecht.test.ts`: `eigene Rolle schreibt nur in ihren Modulen`, `nurErfassen gilt je Modul`, `Gerät mit Rechten seiner Ansicht`, `Spiegel sperrt weiter`; Guard: kein `meine_rolle`/`einsatz_rolle`-Vergleich außerhalb von `schreibrecht.ts` (auch `===`/`!==`/`switch`/`includes`).
- [ ] **Step 2: Scheitern sehen** — `mise exec -- pnpm -C frontend vitest run src/einsatz` → FAIL.
- [ ] **Step 3: Umsetzen** und alle Aufrufer mit ihrem Modulschlüssel versorgen (Seite → Modul aus ihrer Route; Kopfdaten/Anhänge → `null`). Gründe an „Nur Ansicht“ nennen das fehlende Recht (Texte über `rollenVokabular.ts`).
- [ ] **Step 4: Grün** — `mise exec -- pnpm -C frontend exec tsc -b` ohne Fehler, `mise exec -- pnpm -C frontend vitest run` → PASS.
- [ ] **Step 5: Commit** `refactor(frontend): Schreibrechte je Modul aus den Rechten des Einsatzkopfs (LLH-2282)`.

### Task 9: Oberfläche — Seite „Einsatzrollen“ und Rollenauswahl im Reiter „Zugriff“

**Files:**
- Create: `docs/design/2026-12-07-einsatzrollen/` (Design-System-Entwurf zuerst, `frontend/AGENTS.md`), `frontend/src/admin/einsatzrollen/{EinsatzrollenTab.tsx,RechteMatrix.tsx,RechteBaum.tsx,rechteBaum.ts,rechteBaum.test.ts,EinsatzrollenTab.test.tsx}`, `frontend/src/api/einsatzrollen.ts`
- Modify: `frontend/src/admin/adminNav.tsx` (Sektion `einsatzrollen` nach `fuehrungsfunktionen`), `frontend/src/api/queryKeys.ts`, `frontend/src/einsatz/rollenVokabular.ts` (Beschriftungen der Rechte und Gruppen), `frontend/src/pages/MitgliederAbschnitt.tsx` und `frontend/src/einsatz/rollenOption.tsx` (Rollenauswahl mit eigenen Rollen, Filter/Sortierung nach Rollenname), `frontend/src/admin/adminNav.test.tsx`
- Test: wie oben, dazu ein e2e-Fall `frontend/e2e/einsatzrollen.spec.ts`

**Interfaces:**
- Consumes: Task 5 (Routen, `IncidentRole`, Katalog), Task 8.
- Produces: `rechteBaum.ts`: `zustand(gruppe, menge): 'an' | 'aus' | 'teil'`, `umschalten(gruppe | recht, menge): Set<string>` (Schreiben setzt Erfassen; Erfassen abwählen nimmt Schreiben mit), `zusammenfassung(menge): string` (Zeile „darf …“, Fallback, falls `summary` fehlt).

- [ ] **Step 1: Entwurf** über das Design System (Matrix + Baum + Liste, Spec §10 Skizze), unter `docs/design/2026-12-07-einsatzrollen/` ablegen.
- [ ] **Step 2: Failing tests**: `rechteBaum.test.ts` (Gruppe an → alle; ein Recht ab → `teil`; Schreiben an → Erfassen an; Erfassen ab → Schreiben ab), `EinsatzrollenTab.test.tsx` (mitgelieferte gesperrt mit „Kopieren“, neue Rolle speichern ruft POST mit den Keys, 422 zeigt die unbekannten Rechte, Hinweis „Neue Rechte seit der letzten Bearbeitung“ bei `catalog_outdated`), `MitgliederAbschnitt.test.tsx` (eigene Rolle wählbar, PUT mit `rolle_id`).
- [ ] **Step 3: Scheitern sehen** — `mise exec -- pnpm -C frontend vitest run src/admin/einsatzrollen src/pages/MitgliederAbschnitt` → FAIL.
- [ ] **Step 4: Umsetzen.**
- [ ] **Step 5: e2e** `einsatzrollen.spec.ts`: Admin legt „S2 Lage“ an (nur Lagekarte schreiben), weist sie zu, Person sieht Lagekarte beschreibbar und Kräfte „Nur Ansicht“ — `mise exec -- pnpm -C frontend exec playwright test e2e/einsatzrollen.spec.ts --trace off` → PASS.
- [ ] **Step 6: Commit** `feat(frontend): Einsatzrollen mit Rechtematrix verwalten und zuweisen (LLH-2282)`.

### Task 10: Regeln und Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-<nnnn>-einsatz-gates-pruefen-einzelrechte-der-mitgliedschaft.md`
- Modify: `src/AGENTS.md` (Erfassungs-Gate LLH-1817: Erfassen = `record`; Admin-Schreibwege; Benachrichtigungen an Funktionen), `frontend/src/fuehrung/AGENTS.md` (Funktion tragen = `incident:leadership`), `docs/architektur/08-*` (Querschnitt Berechtigung), `docs/anwender/kapitel/rechte-im-einsatz.md`, `docs/anwender/kapitel/einsatz-einstellungen.md`, neues Kapitel `docs/anwender/kapitel/einsatzrollen.md` (Form nach `docs/anwender/AGENTS.md`, Bilder über den Bildlauf)
- Test: `scripts/check-all.sh` Bündel der Doku- und ADR-Wächter

- [ ] **Step 1:** ADR schreiben: Regeln — MUST Gates fragen `Rechte` der Mitgliedschaft, nie `EinsatzRolle`; MUST neuer Rechte-Schlüssel nur in `src/einsatz/recht.rs`; MUST NOT Rollen-Literal in einer Rechteentscheidung außerhalb `recht.rs` (Prüfung: `verbiete 'EinsatzRolle::(Einsatzleitung|Fuehrungspersonal|Mitarbeit)' src/routes`); SHOULD Oberfläche nur über `schreibrecht.ts`. `herleitung`: das Design-Doc. Präzisiert ADR-0005.
- [ ] **Step 2:** Regeln in den `AGENTS.md` nachziehen (je Regel genau eine Stelle), Anwenderkapitel schreiben, Bilder aufnehmen.
- [ ] **Step 3:** `scripts/adr-fuer.sh --alle` und die Doku-Wächter (`./scripts/check-all.sh --nur doku` bzw. das passende Bündel) → grün.
- [ ] **Step 4: Commit** `docs: Rechtematrix und Einsatzrollen in ADR, Regeln und Anwenderdoku (LLH-2282)`.

### Task 11: Abschluss

- [ ] `git fetch origin alpha && git merge origin/alpha` (LLH-2281 kann `rollenVokabular.ts` und Kapitel berührt haben), Konflikte lösen.
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ein Hintergrundaufruf).
- [ ] Review nach Ermessen: Anlass „Berechtigung“ und „Größe“ trifft → ein Review-Agent über `git diff origin/alpha...HEAD` mit Design-Doc und Plan; Befunde prüfen und beheben.
- [ ] Bilder der Änderung aufnehmen (Seite „Einsatzrollen“, Reiter „Zugriff“ mit eigener Rolle, „Nur Ansicht“ in einem nicht freigegebenen Modul).
- [ ] Folgeaufgabe „Lesen je Modul abwählbar“ auf dem Board anlegen (`zunder-task-anlegen`), mit den Punkten aus Spec „Risiken“.
- [ ] Plan vollständig abgehakt, PR gegen `alpha`.
