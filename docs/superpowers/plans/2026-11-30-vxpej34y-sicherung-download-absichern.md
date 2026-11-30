# Sicherungs-Download absichern — Umsetzungsplan (LLH-2187)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /api/backup` gibt ab zwei Orgs keinen Klartext mehr aus, lässt sich nicht von
fremder Seite auslösen und steht bei jedem Abruf fail-closed in der Admin-Spur.

**Architecture:** Neuer Extractor `SameOriginRequest` in `src/extract.rs` prüft
`Sec-Fetch-Site`; der Handler prüft danach Org-Zahl und Empfänger, erzeugt die Kopie und schreibt
den Spur-Eintrag per `admin_audit::schreibe_tx` vor dem Stream. Neue `AdminAktion` mit
Migration, Frontend-Beschriftung, ADR und Betriebsdoku.

**Tech Stack:** Rust (axum, sqlx/SQLite), TypeScript/React (Vitest), Markdown-ADR.

**Spec:** `docs/superpowers/specs/2026-11-30-vxpej34y-sicherung-download-absichern-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/vxpej34y7q8z9oldsiipxcd8

## Global Constraints

- Wire-Wert der Aktion: `sicherung_heruntergeladen`; Enum-Variante `SicherungHeruntergeladen`.
- `Sec-Fetch-Site` erlaubt: `same-origin`, `none`, Kopf fehlt. Alles andere: 403.
- Ab `SELECT COUNT(*) > 1 FROM organisation` ohne Empfänger: 403 (`AppError::ForbiddenMit`).
- Spur-Eintrag nach erfolgreicher Kopie, vor dem ersten Byte; scheitert er: 500, kein Body.
- Antwort trägt `Cache-Control: no-store`.
- Prosa deutsch, Bezeichner nach Wurzel-`AGENTS.md`, Bezeichner-Sprache (`SameOriginRequest`,
  `has_mehrere_orgs`).
- Migration hängt an (nächste freie Nummer, heute `0400`), Rebuild nach Muster 0392 ohne
  `-- no-transaction`.
- Nach Enum-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Commits tragen `Zunder: https://zunder.rubeen.dev/#/aufgabe/vxpej34y7q8z9oldsiipxcd8`.

## Review Focus

1. Herkunft abgelehnt → es darf **keine** Kopie neben der DB liegen und kein Spur-Eintrag
   entstehen (Reihenfolge: Prüfungen vor `belegen()`). Test in Task 3.
2. Zwei Orgs **mit** Empfänger → Download läuft weiter, verschlüsselt. Test in Task 3.
3. Spur nicht schreibbar → 500 und die Sperre ist danach wieder frei (nächster Abruf nicht 503).
   Test in Task 3.
4. `Sec-Fetch-Site` mit unbekanntem Wert oder Großschreibung (`Cross-Site`) → abgelehnt, nicht
   durchgelassen. Unit-Test in Task 2.
5. Ein-Org-Instanz ohne Empfänger, Browser-Navigation (`none`) → wie bisher 200. Test in Task 3.

---

### Task 1: Admin-Spur kennt `sicherung_heruntergeladen`

**Files:**
- Modify: `src/auth/admin_audit.rs` (Enum, `Ziel`, `schreibe`, `ziel_teile`, Doc-Kommentar mit
  Migrationsliste)
- Create: `migrations/0400_admin_audit_sicherung.sql`
- Modify: `tests/enum_wire_kontrakt.rs`
- Modify: `frontend/src/zugangsprotokoll/zugangsprotokollText.ts`,
  `frontend/src/zugangsprotokoll/zugangsprotokollText.test.ts`
- Regenerate: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`

**Interfaces:**
- Produces: `AdminAktion::SicherungHeruntergeladen`, `Ziel::Sicherung(&'a str)` (Name-Ziel ohne
  Benutzer, wie `Ziel::Archiv`).

- [x] **Step 1:** Variante `SicherungHeruntergeladen => "sicherung_heruntergeladen"` mit
  Doc-Kommentar (LLH-2187, Ziel ist der Dateiname, Endung zeigt Verschlüsselung) ans Ende von
  `AdminAktion`; `Ziel::Sicherung(&'a str)` in `Ziel`, in beiden `match`es von `schreibe` und
  `ziel_teile`. Eintrag in `tests/enum_wire_kontrakt.rs` neben `ArchivHeruntergeladen`.
- [x] **Step 2:** `cargo test --lib admin_audit::tests::jede_aktion_passiert_den_db_check`
  → FAIL (CHECK constraint).
- [x] **Step 3:** `migrations/0400_admin_audit_sicherung.sql`: Kopf-Kommentar (LLH-2187,
  Rebuild nach Muster 0392, Liste übernimmt alles bis 0392), Inhalt = 0392 mit
  `'sicherung_heruntergeladen'` am Ende der CHECK-Liste. Doc-Kommentar des Enums nennt
  „zuletzt neu gefasst in `0400_admin_audit_sicherung.sql`“.
- [x] **Step 4:** Step-2-Test und `cargo test --test enum_wire_kontrakt` → PASS.
- [x] **Step 5:** `scripts/check-typ-codegen.sh` laufen lassen, generierte Dateien übernehmen.
- [x] **Step 6:** Frontend-Test zuerst: in `zugangsprotokollText.test.ts`
  `expect(AKTION_TEXT.sicherung_heruntergeladen).toBe('Sicherung heruntergeladen')` und
  `expect(hasNamensziel('sicherung_heruntergeladen')).toBe(true)`; dann Eintrag in
  `AKTION_TEXT` und `hasNamensziel` (`aktion === 'sicherung_heruntergeladen'`, Doc-Kommentar um
  „Sicherung (LLH-2187, Dateiname)“ ergänzen). In `frontend/`:
  `mise exec -- pnpm exec vitest run src/zugangsprotokoll` → PASS.
- [x] **Step 7:** Commit `feat: Admin-Spur kennt den Sicherungs-Download (LLH-2187)`.

### Task 2: Extractor `SameOriginRequest`

**Files:**
- Modify: `src/extract.rs` (Struct, `FromRequestParts`, Unit-Tests im `tests`-Modul)

**Interfaces:**
- Produces: `pub struct SameOriginRequest;` mit `impl<S: Send + Sync> FromRequestParts<S>`,
  `Rejection = AppError`. Ablehnung (allgemein, LLH-2190 soll den Extractor übernehmen):
  `AppError::ForbiddenMit("Diese Adresse lässt sich nur aus Lifeline Hub selbst oder eingetippt
  abrufen, nicht über einen Link von einer anderen Seite.")`

- [x] **Step 1: Failing tests** (`#[tokio::test]` mit `Request::builder()…into_parts()`):
  `ohne_sec_fetch_site_durch`, `same_origin_durch`, `none_durch`, `cross_site_abgelehnt`,
  `same_site_abgelehnt`, `unbekannter_wert_abgelehnt` (`"Cross-Site"`, `"foo"`) — jeweils
  `is_ok()` bzw. `matches!(…, Err(AppError::ForbiddenMit(_)))`.
- [x] **Step 2:** `cargo test --lib extract::tests` → FAIL (Typ fehlt).
- [x] **Step 3:** Implementieren: Kopf fehlt → `Ok`; Wert (exakter Vergleich, keine
  Großschreibungs-Toleranz) ∈ {`same-origin`, `none`} → `Ok`; sonst Ablehnung. Doc-Kommentar:
  Zweck (Lax-Cookie bei Top-Level-Navigation), warum fehlender Kopf durchgeht (Skripte, keine
  Browser-Herkunft), Verweis auf LLH-2190 und ADR.
- [x] **Step 4:** Step-2-Test → PASS.
- [x] **Step 5:** Commit `feat: Extractor prüft die Herkunft von Browseranfragen (LLH-2187)`.

### Task 3: Download-Handler absichern

**Files:**
- Modify: `src/routes/backup.rs` (`download`)
- Modify: `tests/backup.rs`

**Interfaces:**
- Consumes: `SameOriginRequest` (Task 2), `AdminAktion::SicherungHeruntergeladen`,
  `Ziel::Sicherung` (Task 1), `admin_audit::schreibe_tx(conn, aktion, akteur, ziel, peer_ip)`,
  `crate::extract::PeerIp`.
- Produces: `async fn has_mehrere_orgs(pool: &SqlitePool) -> Result<bool, AppError>` (privat in
  `src/routes/backup.rs`).

- [x] **Step 1: Failing tests** in `tests/backup.rs` (Hilfe `backup_abrufen_mit(app, cookie,
  sec_fetch_site: Option<&str>)`; zweite Org per
  `INSERT INTO organisation (name, tz_organisation) VALUES ('Fremd', 'hilfsorganisation')`;
  Pool per `test_pool_datei` + `test_state` wie im Empfänger-Test):
  - `backup_mit_zweiter_org_ohne_empfaenger_ist_403`: Status 403, Body enthält
    „mehrere Organisationen“, kein Unterverzeichnis neben der DB, 0 Zeilen
    `sicherung_heruntergeladen`.
  - `backup_mit_zweiter_org_und_empfaenger_ist_verschluesselt`: 200, Body beginnt mit
    `age-encryption.org/v1\n`.
  - `backup_von_fremder_seite_erzeugt_keine_kopie`: für `cross-site` und `same-site` 403,
    keine Kopie, keine Spur-Zeile.
  - `backup_aus_der_eigenen_oberflaeche_geht`: `same-origin` und `none` → 200.
  - `backup_download_steht_in_der_admin_spur`: nach vollständigem Lesen genau eine Zeile mit
    `aktion = 'sicherung_heruntergeladen'`, `org_id` = Org des Admins, `akteur_name = 'admin'`,
    `ziel` beginnt mit `lifeline-backup-` und endet auf `.sqlite`.
  - `backup_ohne_spur_eintrag_liefert_nichts`: Trigger
    `CREATE TRIGGER spur_klemmt BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT, 'klemmt'); END`
    → 500; Trigger entfernen; nächster Abruf 200 (Sperre frei).
  - `backup_download_wird_nicht_zwischengespeichert`: `Cache-Control` = `no-store`.
- [x] **Step 2:** `cargo test --test backup` (bzw. das Integrations-Target, in dem
  `tests/backup.rs` hängt) → die neuen Tests FAIL.
- [x] **Step 3:** Handler: Extractor-Reihenfolge `State`, `SameOriginRequest`,
  `AdminUser(benutzer)`, `PeerIp(peer_ip)`. Vor `belegen()`: `has_mehrere_orgs` und
  `state.backup_empfaenger.ist_leer()` → `AppError::ForbiddenMit` mit dem Wortlaut aus dem
  Design-Doc. Dateiname einmal vor der Kopie bilden. Nach der Kopie:
  `let mut conn = state.pool.acquire().await?;` dann `schreibe_tx(&mut conn,
  SicherungHeruntergeladen, &benutzer, Ziel::Sicherung(&dateiname), peer_ip)` mit `?`
  (sqlx-Fehler → `AppError`); danach `tracing::info!(akteur_id, dateiname, verschluesselt,
  "Sicherung heruntergeladen")`. Header `CACHE_CONTROL: no-store`. Doc-Kommentar des Handlers
  um Herkunft, Mehr-Org-Regel, Spur ergänzen, ADR nennen.
- [x] **Step 4:** `cargo test --test …backup` und `cargo test --lib routes::backup` → PASS,
  bestehende Backup-Tests bleiben grün.
- [x] **Step 5:** Commit `fix: Sicherungs-Download prüft Herkunft und Org-Zahl und schreibt die Admin-Spur (LLH-2187)`.

### Task 4: ADR und Betriebsdoku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0116-instanzweite-admin-routen-legen-ihr-verhalten-bei-mehreren-orgs-fest.md`
  (Nummer vorher gegen `origin/alpha` prüfen)
- Modify: `docs/betrieb/backup-restore.md` (Variante A)
- Modify: Design-Doc: Folgeaufgaben mit Kennungen LLH-2222 bis LLH-2225 statt „Folgeaufgabe“

- [x] **Step 1:** ADR nach `docs/architektur/entscheidungen/VORLAGE.md`, `status: akzeptiert`,
  `gilt_fuer` und Regeln wie im Design-Doc (Betreiberrolle = LLH-2222), Kontext mit der
  Bestandsaufnahme (19 Routen, Gruppen), Prüfung:
  `verlange 'SameOriginRequest' 'src/routes/backup.rs'` und
  `verlange 'COUNT\(\*\) > 1 FROM organisation' 'src/routes/backup.rs'`. Unter 80 Zeilen.
- [x] **Step 2:** `backup-restore.md`: Hinweis auf nie gebauten Link entfernen; Absatz: ab
  zweiter Org nur verschlüsselt, Abruf nur eingetippt/aus der Oberfläche, jeder Abruf steht im
  Zugangsprotokoll unter „Sicherung heruntergeladen“.
- [x] **Step 3:** `scripts/check-architektur.sh` → grün.
- [x] **Step 4:** Commit `docs: ADR zu instanzweiten Admin-Routen, Betriebsdoku Sicherung (LLH-2187)`.

### Task 5: Gesamtprüfung

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf, ggf. im
  Hintergrund) → grün. *Erledigt 30.11.2026:* alle Schritte außer 4 grün; Schritt 4 im ersten
  Lauf mit SIGKILL (Speicher) abgebrochen, mit `CARGO_BUILD_JOBS=2 --nur rust` wiederholt:
  Server-Workspace grün (Lib 5261, alle Bündel), nur `cargo test -p lifeline-desktop` rot, weil
  dem Container die GTK-Bibliotheken fehlen (`gdk-sys`); die Hülle hängt nicht vom Server-Crate ab
  und ist vom Diff unberührt.
- [x] **Step 2:** Plan vollständig abhaken, committen, pushen, PR gegen `alpha`.
