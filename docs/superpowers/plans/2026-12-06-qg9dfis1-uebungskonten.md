# Übungskonten (LLH-2316, Teil 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Demo-Import legt auf Wunsch je Lage zwei Übungskonten („Übung Führung“, „Übung Mitarbeit“) an, mit Einmalpasswort nur in der Antwort; Entfernen deaktiviert sie, ein späterer Import nimmt sie wieder, und sie verlassen die Instanz nie.

**Architecture:** Konten werden eine neue Art in `demo_herkunft` (`konto`, Migration 0428) und im Bericht. Die Route hasht vor der Transaktion und reicht nur Hashes in `importieren_mit_konten_tx`; Anlegen, Mitgliedschaft und Deaktivieren laufen über neu geteilte `_tx`-Funktionen (Muster LFH-690 D5). Die Stammdaten-Verteilung filtert demo-markierte Konten wie Gerätekonten; die Benutzerliste liest `ist_demo` live aus `demo_herkunft`.

**Tech Stack:** Rust (axum, sqlx/SQLite, utoipa 6), React/TS (TanStack Query, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-qg9dfis1-uebungslagen-erweitern-design.md`, Abschnitte „Übungskonten“, „Prüfungen, die sich ändern“; ADR `docs/architektur/entscheidungen/ADR-0164-uebungslagen-duerfen-konten-und-laufende-fristen-tragen.md`.

## Global Constraints

- Ohne Häkchen ändert sich nichts: kein Konto, eine Mitgliedschaft (Admin), Benutzerzahl gleich (ADR-0164).
- Mit Häkchen genau zwei Konten je Lage, Org-Rolle `keine`, Systemrolle `keiner`, `passwort_wechsel_pflicht = 1`, demo-markiert, Mitglied des Demo-Einsatzes, nie mit Personal verknüpft.
- „Übung Führung“: Einsatzrolle `fuehrungspersonal`, Führungsfunktion `s2`. „Übung Mitarbeit“: Einsatzrolle `mitarbeit`.
- Passwort aus `auth::passwort_wechsel::erzeuge_einmalpasswort`, gehasht mit `hash_gedrosselt` **vor** `write_retry!`; Klartext nur in der Antwort von Import/Neu-Import (`Cache-Control: no-store`), nie im Bericht, in einer Spur, im Log oder im Query-Cache.
- Nur mit aktiver Passwort-Anmeldung (`routes::auth::passwort_provider_aktiv`), sonst 403.
- Entfernen deaktiviert (Sitzungen enden), löscht nicht, Marke bleibt. Wiederaufnahme eines demo-markierten Kontos gleichen Namens (auch wenn von Hand reaktiviert); ein **nicht** markiertes Konto gleichen Namens (Vergleich `COLLATE NOCASE`) → 409, Meldung nennt den Namen.
- Demo-markierte Konten nie an gekoppelte Instanzen (Bestand und Lieferung).
- Import nur über `…_tx(conn)`-Funktionen, kein rohes SQL im Demo-Modul (`src/AGENTS.md`, „Demo-Daten zur Laufzeit“).
- Build: `CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=1`, nie zwei cargo-Läufe gleichzeitig.

## Calls des Baus (Spec: „Dem Bau überlassen“)

- Benutzername `uebung-fuehrung-<lage>-<org_id>` / `uebung-mitarbeit-<lage>-<org_id>` (`<lage>` = Wire-Wert, z. B. `starkregen`); Anzeigename `Übung Führung (Starkregen)` / `Übung Mitarbeit (Stadtfest)`.
- Bericht: keine neue Spalte; die Zeile `konto` nutzt `angelegt`, `mitbenutzt` (= wieder genutzt) und `entfernt` (= deaktiviert), das Frontend benennt sie für Konten um. Alte gespeicherte Berichte bleiben lesbar.
- Audit ohne neue `AdminAktion` (keine CHECK-Migration): `BenutzerAngelegt`, `BenutzerReaktiviert` + `EinmalpasswortVergeben`, `BenutzerDeaktiviert`.
- Antwort von Import/Neu-Import: `DemoImportAntwort { #[serde(flatten)] status: DemoDatenStatus, uebungskonten: Vec<UebungskontoZugang> }` — für bestehende Aufrufer (e2e-Bildlauf, Integrationstests) gleiches JSON plus ein Feld. `DELETE` bleibt `DemoDatenStatus`.
- Body optional: `Option<JsonBody<DemoImportOptionen>>`, `#[serde(default)] uebungskonten: bool`; ohne Body wie heute.

## Review Focus

1. Neu-Import mit Häkchen, während die Konten aktiv sind und jemand angemeldet ist: Entfernen und Import laufen in einer Transaktion — die Konten müssen danach aktiv sein, neue Passwörter haben und die alten Sitzungen beendet sein.
2. Zweite Organisation importiert dieselbe Lage mit Häkchen: kein 409, eigene Konten (Name trägt die Org-ID).
3. Import scheitert nach dem Hashen (aktiver Kopf → 409): kein Konto, keine Marke, kein Audit.
4. Fremdes Konto mit anderer Schreibweise (`Uebung-Fuehrung-starkregen-1`) → 409 mit Namen, nichts angelegt.
5. Passwort-Anmeldung nach dem Import abgeschaltet: Entfernen deaktiviert trotzdem (403 nur beim Import mit Häkchen).

---

### Task 1: Marke `konto` in `demo_herkunft` und `DemoStammdatenArt`

**Files:**
- Create: `migrations/0428_demo_herkunft_konto.sql` (Blatt-Umbau wie 0296: `_neu`, Kopie, DROP, RENAME; CHECK um `'konto'`)
- Modify: `src/demo/mod.rs` (`DemoStammdatenArt::Konto => "konto"`, `ALLE`), `src/demo/entfernen.rs` (Konto aus `LOESCHWEGE` heraushalten, eigener Weg folgt in Task 4), alle erschöpfenden `match` auf `DemoStammdatenArt`
- Test: `src/db/tests.rs` `migration_0428_baut_demo_herkunft_mit_konto_neu` (Muster `migration_0212_…`: DDL enthält `'konto'`, `'foo'` abgelehnt, kein `_neu` übrig, Bestandszeile überlebt)

**Interfaces:**
- Produces: `DemoStammdatenArt::Konto`; Berichtszeile `konto` erscheint in jedem Bericht (alles 0 ohne Häkchen).

- [ ] Step 1: Migrationstest schreiben, laufen lassen → FAIL (Migration fehlt).
- [ ] Step 2: Migration und Enum-Wert; Tests, die `je_art.len()` oder die Artenliste prüfen, auf 7 Arten nachziehen.
- [ ] Step 3: `cargo test --lib -- db::tests::migration_0428 demo::` → PASS; `scripts/check-migrationen.sh` grün.
- [ ] Step 4: Commit `feat(demo): Art konto in der Demo-Marke`.

### Task 2: Geteilte `_tx`-Wege für Konto und Mitgliedschaft

**Files:**
- Create: `src/auth/konto.rs` (in `src/auth/mod.rs` registrieren)
- Modify: `src/routes/benutzer.rs` (`anlegen`, `deaktivieren` rufen die neuen Funktionen; Verhalten, Wächter und Audit unverändert), `src/einsatz/repo.rs` (`setze_mitgliedschaft` ruft `mitglied_aufnehmen_tx`)
- Test: bestehende Benutzer- und Mitgliedschaftstests bleiben grün; neu `src/auth/konto.rs` `#[cfg(test)]`: `anlegen_tx_meldet_vergebenen_namen_als_konflikt`, `deaktivieren_tx_beendet_sitzungen`

**Interfaces:**
- Produces:
  - `pub(crate) async fn anlegen_tx(conn: &mut SqliteConnection, neu: &NeuesKonto<'_>) -> Result<i64, AppError>`; `NeuesKonto { org_id, anzeigename: &str, benutzername: &str, passwort_hash: &str, system_rolle: SystemRolle, org_rolle: OrgRolle }`, setzt `passwort_wechsel_pflicht = 1`; Unique-Verletzung → `AppError::Conflict("Benutzername ist bereits vergeben")` wie heute.
  - `pub(crate) async fn deaktivieren_tx(conn, benutzer_id: i64, jetzt: &str) -> Result<KontoDeaktiviert, AppError>`; `KontoDeaktiviert { sitzungen: Vec<String>, widerrufene_schluessel: Vec<String> }` (UPDATE `aktiv = 0`, `session::konto_deaktiviert`, `unterschrift::repo::alle_des_benutzers_widerrufen`).
  - `pub async fn mitglied_aufnehmen_tx(conn, einsatz_id: i64, benutzer_id: i64, rolle: EinsatzRolle, funktion: Option<&Funktionsangabe>) -> Result<bool, AppError>` in `einsatz::repo` (das INSERT samt Org-Wächter aus `setze_mitgliedschaft`).

- [ ] Step 1: Die zwei neuen Tests schreiben → FAIL (Modul fehlt).
- [ ] Step 2: Funktionen extrahieren, Aufrufer umstellen.
- [ ] Step 3: `cargo test --lib -- auth::konto einsatz::` und `cargo test --test buendel_… ` für die Benutzer-Routen (Bündel per `grep -l "users" tests/*/main.rs`) → PASS.
- [ ] Step 4: Commit `refactor: Konto anlegen/deaktivieren und Mitgliedschaft als _tx teilen`.

### Task 3: Import legt Übungskonten an oder nimmt sie wieder

**Files:**
- Create: `src/demo/uebungskonten.rs`, `src/demo/uebungskonten_tests.rs`
- Modify: `src/demo/import.rs` (`importieren_mit_konten_tx`; `importieren_tx` delegiert mit `&[]`), `src/demo/mod.rs`

**Interfaces:**
- Consumes: Task 1 `DemoStammdatenArt::Konto`; Task 2 `anlegen_tx`, `mitglied_aufnehmen_tx`.
- Produces:
  - `pub enum UebungskontoRolle { Fuehrung, Mitarbeit }` (`wire_enum!`, `fuehrung`/`mitarbeit`, ToSchema).
  - `pub struct UebungskontoVorlage { pub rolle: UebungskontoRolle, pub passwort_hash: String }`.
  - `pub fn benutzername(rolle, lage: DemoLage, org_id: i64) -> String`, `pub fn anzeigename(rolle, lage) -> String` (Calls oben).
  - `pub async fn importieren_mit_konten_tx(conn, org_id, admin_id, lage, jetzt, konten: &[UebungskontoVorlage]) -> Result<ImportErgebnis, AppError>`.
  - `ImportErgebnis.konten: Vec<UebungskontoErgebnis>`; `UebungskontoErgebnis { benutzer_id, benutzername, anzeigename, rolle, wieder_genutzt: bool, beendete_sitzungen: Vec<String> }`.
- Ablauf je Vorlage nach dem Anlegen des Einsatzes: Konto per `benutzername = ? COLLATE NOCASE` suchen →
  nicht vorhanden: `anlegen_tx`; vorhanden + `demo_herkunft (konto)` + gleiche `org_id`: `aktiv = 1`, neuer Hash, `passwort_wechsel_pflicht = 1`, `session::alle_loeschen` — als `pub(crate) async fn reaktivieren_tx(conn, benutzer_id: i64, passwort_hash: &str) -> Result<Vec<String>, AppError>` in `auth::konto`; sonst `AppError::Conflict(format!("Benutzername „{name}“ ist vergeben und gehört nicht zur Übungslage"))`. Dann Marke per Upsert (`ON CONFLICT (tabelle, datensatz_id) DO UPDATE SET import_id`), dann `mitglied_aufnehmen_tx`. Berichtszeile `konto`: `angelegt` / `mitbenutzt`.

- [ ] Step 1: Tests schreiben (Pool wie `import_tests.rs`):
  - `ohne_konten_bleiben_benutzer_und_mitglieder_gleich` (Berichtszeile konto 0/0)
  - `mit_konten_entstehen_zwei_markierte_konten_mit_rollen` (Mitglieder `[(admin,"einsatzleitung"),(fuehrung,"fuehrungspersonal",Some("s2")),(mitarbeit,"mitarbeit",None)]`; beide `aktiv=1`, `passwort_wechsel_pflicht=1`, `system_rolle="keiner"`, `org_rolle="keine"`, kein `personal.benutzer_id` auf sie; Bericht konto `angelegt=2`; Bericht-JSON enthält keinen der Hashes)
  - `fremdes_konto_gleichen_namens_bricht_mit_konflikt` (vorher `Uebung-Fuehrung-starkregen-<org>` ohne Marke anlegen → `Conflict` mit dem Namen; danach keine Zeile in `demo_import`)
  - `zweite_org_bekommt_eigene_konten`
- [ ] Step 2: Laufen lassen → FAIL (Funktion fehlt).
- [ ] Step 3: Implementieren.
- [ ] Step 4: `cargo test --lib -- demo::` → PASS (bestehende Import-Tests unverändert grün).
- [ ] Step 5: Commit `feat(demo): Übungskonten beim Import anlegen oder wieder nehmen`.

### Task 4: Entfernen deaktiviert Übungskonten

**Files:**
- Modify: `src/demo/entfernen.rs` (`entfernen_tx` → `EntfernenErgebnis`), Aufrufer (`routes/demo_daten.rs`, Tests; `grep -rn "entfernen_tx(" src tests`)
- Test: `src/demo/uebungskonten_tests.rs`

**Interfaces:**
- Consumes: Task 2 `deaktivieren_tx`; Task 3.
- Produces: `pub struct EntfernenErgebnis { pub bericht: DemoBericht, pub deaktiviert: Vec<DeaktiviertesKonto> }`, `DeaktiviertesKonto { benutzer_id, benutzername, sitzungen: Vec<String>, widerrufene_schluessel: Vec<String> }`. Konto-Marken des Kopfes: aktive Konten `deaktivieren_tx`, Marke bleibt, Berichtszeile konto `entfernt` = Anzahl deaktivierter.

- [ ] Step 1: Tests:
  - `entfernen_deaktiviert_und_behaelt_die_marke` (Sitzung für Mitarbeit anlegen; nach Entfernen `aktiv=0`, keine Sitzung, Marke da, Bericht konto `entfernt=2`)
  - `neuer_import_nimmt_deaktivierte_konten_wieder` (Bericht konto `mitbenutzt=2`, `angelegt=0`, neue Hashes)
  - `neuer_import_nimmt_auch_von_hand_reaktivierte_konten` (nach Entfernen `aktiv=1` setzen → Import nimmt es, Sitzungen enden)
  - `neu_importieren_in_einer_transaktion_laesst_konten_aktiv` (Review Focus 1: entfernen_tx + importieren_mit_konten_tx in einer Transaktion)
- [ ] Step 2: → FAIL. Step 3: implementieren. Step 4: `cargo test --lib -- demo::` → PASS.
- [ ] Step 5: Commit `feat(demo): Entfernen deaktiviert Übungskonten`.

### Task 5: Route — Option, Hash vor der Transaktion, Antwort, Audit

**Files:**
- Modify: `src/routes/demo_daten.rs` (dort, nicht in `src/demo`: `DemoImportOptionen`, `DemoImportAntwort`, `UebungskontoZugang { benutzername, anzeigename, rolle, einmalpasswort }`, alle ToSchema — das Demo-Modul sieht nur Hashes, ADR-Prüfung in Task 9), `src/api_doc.rs`
- Test: `tests/demo_daten.rs`

**Interfaces:**
- Consumes: Tasks 3, 4.
- `importieren`/`neu_importieren`: `PeerIp`, `body: Option<JsonBody<DemoImportOptionen>>`. Mit `uebungskonten`: `passwort_provider_aktiv(&state.pool).await?`, je Rolle `erzeuge_einmalpasswort` + `hash_gedrosselt` vor `write_retry!`; Antwort `([(CACHE_CONTROL, "no-store")], Json<DemoImportAntwort>)` (Status 201 bzw. 200 wie heute). Nach dem Commit: `melde_sitzung_ende` für alle beendeten Sitzungen, Audit je Konto (`BenutzerAngelegt` bzw. `BenutzerReaktiviert` + `EinmalpasswortVergeben`), beim Neu-Import und `entfernen` `BenutzerDeaktiviert` je deaktiviertem Konto und der bestehende Spur-Helfer für widerrufene Schlüssel.

- [ ] Step 1: Tests:
  - `import_mit_uebungskonten_nennt_passwoerter_nur_in_der_antwort` (201, `cache-control: no-store`, zwei Zugänge; `GET /api/demo-data` und der gespeicherte Bericht enthalten keines der Passwörter; `/members` = 3; Anmeldung mit Einmalpasswort verlangt Passwortwechsel)
  - `import_ohne_body_bleibt_wie_bisher` (`uebungskonten` leer, `/members` = 1)
  - `uebungskonten_ohne_passwort_anmeldung_abgelehnt` (Provider aus → 403, keine Lage importiert)
  - `import_scheitert_nach_dem_hashen_ohne_spuren` (Review Focus 3)
  - `entfernen_geht_auch_ohne_passwort_anmeldung` (Review Focus 5)
  - `import_mit_konten_entfernen_laesst_nur_deaktivierte_konten` (D12: `db_bild` gleich bis auf die zwei markierten Konten in `benutzer`, ihre Marken in `demo_herkunft` und `admin_audit`)
- [ ] Step 2: → FAIL. Step 3: implementieren; `cargo test --test openapi_spec_aktuell` (schreibt die Spec, einmal rot) und `cd frontend && npm run gen:types`.
- [ ] Step 4: `cargo test --test buendel_einsatz -- demo_daten::` (Bündel nach `tests/*/main.rs` prüfen) → PASS; `scripts/check-typ-codegen.sh` grün.
- [ ] Step 5: Commit `feat(demo): Übungskonten per Häkchen beim Import`.

### Task 6: Nicht an gekoppelte Instanzen

**Files:**
- Modify: `src/instanz/stammdaten/bestand.rs` (Konto-Suffix: `AND NOT EXISTS (SELECT 1 FROM demo_herkunft dh WHERE dh.tabelle = 'konto' AND dh.datensatz_id = benutzer.id)` bzw. passender Alias), `src/instanz/stammdaten/liefern.rs` (`build_lieferung`: demo-markiertes Konto → `daten = None` wie Gerätekonto)
- Test: `src/instanz/stammdaten/bestand/tests.rs` (Fixture `pool_mit_bestand` importiert mit Konten), `tests/instanz_stammdaten.rs` `uebungskonto_bleibt_am_hub` (Muster `geraetekonto_bleibt_am_hub`)

- [ ] Step 1: Tests → FAIL (Konto erscheint im Bestand/in der Lieferung).
- [ ] Step 2: Filter in beiden Wegen (D4: Bestand und Lieferung gleich).
- [ ] Step 3: `cargo test --lib -- instanz::stammdaten` und `cargo test --test <bündel> -- instanz_stammdaten::` → PASS.
- [ ] Step 4: Commit `feat(instanz): Übungskonten nicht an gekoppelte Instanzen verteilen`.

### Task 7: Demo-Marke in der Benutzerliste (Backend)

**Files:**
- Modify: `src/routes/benutzer.rs` (`ANZEIGE_SPALTEN` + `EXISTS(SELECT 1 FROM demo_herkunft dh WHERE dh.tabelle = 'konto' AND dh.datensatz_id = b.id) AS ist_demo`), `src/auth/mod.rs` (`BenutzerAnzeige.ist_demo: bool`; `Benutzer::anzeige` setzt `false`, Kommentar: gefüllt nur aus `ANZEIGE_SPALTEN`)
- Test: Benutzer-Routen-Test `liste_zeigt_uebungskonten_als_demo`

- [ ] Step 1: Test → FAIL. Step 2: implementieren, Codegen wie Task 5. Step 3: PASS. Step 4: Commit `feat(benutzer): Übungskonten in der Liste markiert`.

### Task 8: Frontend — Häkchen, Passwort-Dialog, Marke

**Files:**
- Modify: `frontend/src/api/demoDaten.ts` (`importiereDemoDaten(lage, { uebungskonten })`, `importiereDemoDatenNeu(lage, { uebungskonten })` → `Promise<DemoImportAntwort>`), `frontend/src/admin/DemoDatenPage.tsx`, `frontend/src/components/DemoMarke.tsx` (optional `title`), `frontend/src/pages/BenutzerPage.tsx`, `frontend/src/api/types.ts` (Barrel)
- Create: `frontend/src/admin/UebungskontenDialog.tsx` (Zugänge mit `KopierbarerText`, Hinweis „Nur jetzt sichtbar; beim ersten Anmelden wird ein neues Passwort verlangt.“)
- Test: `DemoDatenPage.test.tsx`, `demoDaten.test.ts`, `BenutzerPage.test.tsx`

- Häkchen „Übungskonten anlegen“ je Paneel bei Importieren und Neu importieren; sichtbar nur, wenn `providerListe()` einen Eintrag `id === 'passwort'` enthält, sonst Text „Übungskonten brauchen die Anmeldung mit Passwort.“
- `onSuccess`: nur `status` in `globalKeys.demoDaten()`; Zugänge in lokalem State für den Dialog, beim Schließen verworfen.
- `ART_LABEL.konto = 'Übungskonten'`; Berichtszeile Konto: Import `n angelegt · m wieder genutzt`, Entfernen `n deaktiviert`.
- Benutzerliste: `{b.ist_demo && <DemoMarke title="Übungskonto aus dem Demo-Import" />}`.

- [ ] Step 1: Tests:
  - Häkchen sendet `{ uebungskonten: true }`, Dialog zeigt beide Passwörter, Query-Cache enthält kein Passwort (`JSON.stringify(qc.getQueryData(globalKeys.demoDaten()))` ohne Passwort)
  - ohne Passwort-Provider kein Häkchen, Hinweistext sichtbar
  - Berichtszeile Konto mit den Konto-Wörtern
  - Benutzerliste zeigt „Demo“ an einem Konto mit `ist_demo`
- [ ] Step 2: → FAIL. Step 3: implementieren. Step 4: `cd frontend && npx vitest run src/admin/DemoDatenPage.test.tsx src/api/demoDaten.test.ts src/pages/BenutzerPage.test.tsx`, `npx tsc --noEmit`, `npx oxlint`, `npx prettier --check` auf die Dateien → grün.
- [ ] Step 5: Commit `feat(verwaltung): Übungskonten beim Demo-Import wählen`.

### Task 9: ADR-Prüfungen, Regeln, Gesamtlauf

**Files:**
- Modify: `docs/architektur/entscheidungen/ADR-0164-…md` (Prüfungen: `verlange 'fn uebungskonto_bleibt_am_hub' 'tests/instanz_stammdaten.rs'`, `verlange 'fn import_mit_uebungskonten_nennt_passwoerter_nur_in_der_antwort' 'tests/demo_daten.rs'`, `verbiete 'einmalpasswort' 'src/demo/**'`), `src/AGENTS.md` („Demo-Daten zur Laufzeit“: Hash vor der Transaktion, Passwort nur in der Antwort, Entfernen deaktiviert, Filter in Bestand und Lieferung)

- [ ] Step 1: `scripts/check-architektur.sh` → grün mit den neuen Prüfungen.
- [ ] Step 2: volle Rust-Suite (`cargo test --workspace --exclude <desktop>` wie check-all Schritt 4), Frontend-Tests der berührten Dateien.
- [ ] Step 3: Commit `docs(demo): Regeln und Prüfungen für Übungskonten`.
