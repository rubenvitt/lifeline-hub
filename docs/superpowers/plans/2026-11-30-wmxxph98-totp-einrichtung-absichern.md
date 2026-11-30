# TOTP-Einrichtung absichern — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** `enroll/finish` begrenzt Fehlversuche und Frist einer offenen TOTP-Einrichtung, und
Aktivierung wie abgewiesene Einrichtung stehen im Zugangsprotokoll.

**Architecture:** Der Fehlversuchszähler aus `auth::totp::schutz` zählt auch in `enroll/finish`;
beim Erreichen der Schwelle und nach 15 Minuten wird das Secret gelöscht. Eine Migration bringt
die Spalte `benutzer.totp_einrichtung_seit` und zwei neue `auth_audit`-Ereignisse. Die
Profilseite bekommt „Neu beginnen“.

**Tech Stack:** Rust (axum, sqlx/SQLite), React (antd), Vitest, Playwright (Bildlauf).

**Spec:** `docs/superpowers/specs/2026-11-30-wmxxph98-totp-einrichtung-absichern-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/wmxxph98zv0uy3ekpk5lzd2r

## Global Constraints

- Frist der Einrichtung: `15 * 60` Sekunden; Schwelle: `schutz::MAX_FEHLVERSUCHE` (5).
- Wire-Werte: `zweitfaktor_aktiviert`, `zweitfaktor_einrichtung_abgewiesen`.
- Meldungen wortgleich: „Code ungültig“ und „Keine offene Einrichtung. Bitte neu beginnen.“
- Anmeldeweg im Audit: `passwort` (falsches Passwort in `enroll/start`), `totp`
  (`auth::totp::PROVIDER`, alles in `enroll/finish`).
- `totp_einrichtung_seit` ist UTC-Text im Format `zeit::FORMAT` (ADR-0012).
- Statuscodes nach `src/AGENTS.md`: Zustand 422; 400/403/429 schreiben kein Audit.
- Migration: nächste freie Nummer (Stand jetzt `0400`, nach Kollision mit LLH-2187 `0401`), Blatt-Umbau ohne `-- no-transaction`,
  `org_id` und `idx_auth_audit_org` aus 0191 mitnehmen.
- Nach der Enum-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien committen.
- Prosa, Kommentare, Testnamen deutsch; neue Bezeichner nach „Bezeichner-Sprache“.

## Review Focus

- **Gleichzeitige Fehlcodes:** 40 parallele falsche Codes dürfen nicht mehr als 5 Prüfungen
  bekommen, danach ist das Secret weg (Test in Task 3).
- **Richtiger Code nach Ablauf, Secret noch gespeichert:** muss scheitern, auch wenn der Zähler
  leer ist (Test in Task 3).
- **Neustart nach Verwerfen:** der Eigentümer darf nicht 15 Minuten gesperrt bleiben (Test in
  Task 2/3).
- **Bestandskonto mit offenem Secret, aber `totp_einrichtung_seit` NULL** (vor der Migration
  begonnen): gilt als abgelaufen (Test in Task 3).
- **Aktive TOTP-Anmeldung unberührt:** `enroll/start` darf bei aktivem TOTP Zähler und Sperre
  nicht räumen (Test in Task 2).

---

### Task 1: Migration und Ereignisse

**Files:**
- Create: `migrations/0401_totp_einrichtung.sql`
- Modify: `src/auth/audit.rs` (Enum `Ereignis`, Doku-Kommentar mit Migrationsliste)
- Modify: `src/db/tests.rs` (Migrationstest)
- Modify: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts` (generiert)
- Modify: `frontend/src/zugangsprotokoll/zugangsprotokollText.ts` (`EREIGNIS_TEXT`)
- Modify: `tests/enum_wire_kontrakt.rs` (falls die Liste dort Werte aufzählt)

**Interfaces:**
- Produces: `Ereignis::ZweitfaktorAktiviert` („zweitfaktor_aktiviert“),
  `Ereignis::ZweitfaktorEinrichtungAbgewiesen` („zweitfaktor_einrichtung_abgewiesen“); Spalte
  `benutzer.totp_einrichtung_seit TEXT NULL`.

- [x] **Step 1: Failing test** `migration_0401_auth_audit_rebuild_erhaelt_zeilen_sequenz_und_schema`
  in `src/db/tests.rs`: Minimal-Pool, 0091 + 0143 + 0169, dann der `auth_audit`-Teil von 0191
  von Hand (`ADD COLUMN org_id`, `idx_auth_audit_org`), Zeilen mit `org_id` einfügen, eine
  löschen. Nach 0401: Zeilen samt `org_id` gleich, `schema_von` gleich, nächste id = gelöschte
  id + 1, CHECK nimmt beide neuen Werte und lehnt `'foo'` ab, keine Reste von `auth_audit_neu`,
  `benutzer` hat Spalte `totp_einrichtung_seit`; Datei beginnt **nicht** mit `-- no-transaction`.
- [x] **Step 2:** `cargo test --lib migration_0401` → FAIL (Datei fehlt).
- [x] **Step 3:** Migration schreiben (Muster 0169, Schema aus 0169 + `org_id INTEGER`, alle drei
  Indizes), Enum-Varianten mit Doku-Kommentar, `EREIGNIS_TEXT`: „Zweitfaktor aktiviert“,
  „Zweitfaktor-Einrichtung abgewiesen“; Codegen.
- [x] **Step 4:** `cargo test --lib migration_0401 jede_variante_passiert_den_db_check` und
  `cargo test --test enum_wire_kontrakt`, `scripts/check-typ-codegen.sh`,
  `scripts/check-migrationen.sh` → grün.
- [x] **Step 5:** Commit `feat(auth): Ereignisse für die TOTP-Einrichtung im Zugangsprotokoll`.

### Task 2: `enroll/start` — Zeitstempel, Zähler räumen, Audit

**Files:**
- Modify: `src/auth/totp/schutz.rs` (Konstante, Hilfsfunktionen, Modulkommentar)
- Modify: `src/routes/auth.rs` (`totp_enroll_start` samt Doku-Kommentar)
- Test: `tests/totp_einrichtung.rs`

**Interfaces:**
- Produces in `auth::totp::schutz`:
  - `pub const EINRICHTUNG_FRIST_SEKUNDEN: i64 = 15 * 60;`
  - `pub async fn einrichtung_verwerfen(pool: &SqlitePool, benutzer_id: i64) -> Result<(), AppError>`
    — `totp_secret = NULL, totp_einrichtung_seit = NULL` nur bei `totp_aktiviert = 0`.
- Testhelfer in `tests/totp_einrichtung.rs`: `async fn audit_ereignisse(pool, benutzername) -> Vec<(String, String)>`
  (ereignis, provider; nach id).

- [x] **Step 1: Failing tests:**
  - `start_setzt_den_zeitstempel_der_einrichtung` — nach 200 ist `totp_einrichtung_seit` gesetzt
    und höchstens eine Minute alt.
  - `start_raeumt_zaehler_und_sperre` — `totp_fehlversuche = 3`, `totp_gesperrt_bis` in der
    Zukunft vorbelegen; nach Start beide 0/NULL.
  - `start_bei_aktivem_totp_laesst_zaehler_und_sperre_stehen` — aktiv + Sperre vorbelegt → 422,
    Werte unverändert.
  - `falsches_passwort_schreibt_einrichtung_abgewiesen` — Audit genau
    `[("zweitfaktor_einrichtung_abgewiesen", "passwort")]`.
  - `leeres_passwort_schreibt_kein_audit` — 400, keine Zeile.
- [x] **Step 2:** `cargo test --test totp_einrichtung` → die neuen FAIL.
- [x] **Step 3:** Umsetzen: Audit im `Falsch`-Zweig (Muster `passwort_aendern`), das bedingte
  `UPDATE` setzt `totp_einrichtung_seit = zeit::jetzt()`, `totp_fehlversuche = 0`,
  `totp_gesperrt_bis = NULL`.
- [x] **Step 4:** `cargo test --test totp_einrichtung` und `cargo test --lib totp::schutz` → grün.
- [x] **Step 5:** Commit `fix(auth): TOTP-Einrichtung beginnt mit Frist und leerem Zähler`.

### Task 3: `enroll/finish` — Fehlversuche, Frist, Audit

**Files:**
- Modify: `src/routes/auth.rs` (`totp_enroll_finish` samt Doku-Kommentar; braucht `PeerIp`)
- Modify: `src/auth/totp/schutz.rs` (falls eine zweite Hilfsfunktion nötig ist)
- Test: `tests/totp_einrichtung.rs`

**Interfaces:**
- Consumes: Task 2 (`EINRICHTUNG_FRIST_SEKUNDEN`, `einrichtung_verwerfen`), `schutz::versuch_beginnen`,
  `schutz::erfolg`, `auth::totp::generiere_code`.
- Testhelfer: `async fn einrichtung_beginnen(app, cookie) -> String` (Secret),
  `async fn bestaetigen(app, cookie, code) -> (StatusCode, serde_json::Value)`,
  `fn falscher_code(secret) -> String` (ein Code, der in keinem der drei Schritte gilt).

Ablauf im Handler (Spec, „enroll/finish“): Zustand lesen → aktiv 422 → kein Secret/abgelaufen/
Zeitstempel NULL: verwerfen, 422 „Keine offene Einrichtung …“ → `versuch_beginnen` false:
verwerfen, gleiche 422 → Code falsch: Audit, bei laufender Sperre (`totp_gesperrt_bis > jetzt`)
verwerfen und „Keine offene Einrichtung …“, sonst „Code ungültig“ → Code richtig: `write_retry!`
mit `UPDATE … WHERE id = ? AND totp_aktiviert = 0 AND totp_secret = ?`, `rows_affected != 1` → 422
„Keine offene Einrichtung …“; Codes speichern; danach `erfolg`, Audit `zweitfaktor_aktiviert`.

- [x] **Step 1: Failing tests:**
  - `fuenf_falsche_codes_verwerfen_die_einrichtung` — Antworten 1–4: 422 „Code ungültig“;
    5.: 422 „Keine offene Einrichtung. Bitte neu beginnen.“; Secret NULL; danach richtiger Code
    422, `totp_aktiviert = 0`.
  - `vier_falsche_codes_dann_der_richtige_aktivieren` — 200, zehn Recovery-Codes,
    `totp_fehlversuche = 0`, `totp_einrichtung_seit` NULL.
  - `abgelaufene_einrichtung_laesst_sich_nicht_aktivieren` — Zeitstempel per SQL auf
    `datetime('now', '-16 minutes')`; richtiger Code → 422 „Keine offene …“, Secret NULL.
  - `einrichtung_ohne_zeitstempel_gilt_als_abgelaufen` — Zeitstempel NULL setzen, richtiger
    Code → 422, Secret NULL.
  - `ohne_begonnene_einrichtung_meldet_neu_beginnen` — 422 „Keine offene …“, kein Audit.
  - `nach_dem_verwerfen_fuehrt_ein_neustart_zum_ziel` — 5 Fehlcodes, Start mit Passwort, neuer
    richtiger Code → 200.
  - `gleichzeitige_falsche_codes_pruefen_hoechstens_fuenf` — 40 parallele Fehlcodes; Zahl der
    Audit-Zeilen `zweitfaktor_einrichtung_abgewiesen` ≤ 5; Secret NULL.
  - `aktivierung_und_fehlcode_stehen_im_zugangsprotokoll` — ein Fehlcode, dann richtig:
    `[("zweitfaktor_einrichtung_abgewiesen","totp"), ("zweitfaktor_aktiviert","totp")]` mit
    `benutzer_id`.
- [x] **Step 2:** `cargo test --test totp_einrichtung` → die neuen FAIL.
- [x] **Step 3:** Handler umbauen (Ablauf oben). Bestehende Aufrufer, die „Kein
  TOTP-Enrollment gestartet“ erwarten, nachziehen (`rg "Kein TOTP-Enrollment"`).
- [x] **Step 4:** `cargo test --test totp_einrichtung --test anmelde_audit --test auth --test benutzer --test einmalpasswort` → grün.
- [x] **Step 5:** Commit `fix(auth): TOTP-Einrichtung zählt Fehlversuche und verfällt (AUTH-04)`.

### Task 4: Profilseite „Neu beginnen“

**Files:**
- Modify: `frontend/src/pages/ProfilPage.tsx`, `frontend/src/api/totp.ts` (Doku-Kommentar)
- Test: `frontend/src/pages/ProfilPage.test.tsx`

- [x] **Step 1: Failing test** `„Neu beginnen“ verlässt die QR-Ansicht und öffnet wieder die
  Passwortabfrage` — Einrichtung starten (`einrichtungMitPasswort`), `enroll/finish` antwortet
  422 „Keine offene Einrichtung. Bitte neu beginnen.“, Meldung sichtbar; Klick „Neu beginnen“ →
  kein QR-Code, keine Meldung, Dialog mit „Aktuelles Passwort“ offen.
- [x] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/pages/ProfilPage.test.tsx` → FAIL.
- [x] **Step 3:** Knopf neben „Bestätigen“ (`Button`, nicht primär); setzt `totpEnrollment`,
  `totpFehler` zurück, `totpForm.resetFields()`, `setTotpDialogOffen(true)`.
- [x] **Step 4:** Test grün, `mise exec -- pnpm -C frontend lint` und `typecheck` grün.
- [x] **Step 5:** Commit `feat(profil): Einrichtung des zweiten Faktors neu beginnen`.

### Task 5: Doku und Bilder

**Files:**
- Modify: `docs/betrieb/observability.md` (Tabelle Auth-Audit, Absatz zu dem, was nichts schreibt)
- Modify: `docs/anwender/kapitel/zugangsprotokoll.md` („Anmeldungen“)
- Modify: `docs/anwender/kapitel/profil-sicherheit.md` („Den zweiten Faktor einrichten“)
- Modify: `docs/anwender/bilder/profil-sicherheit/*.png` (neu erzeugt)

- [x] **Step 1:** Texte nach der Spec, Kapitelform nach `docs/anwender/AGENTS.md`.
- [x] **Step 2:** `cargo build`, dann in `frontend/`:
  `mise exec -- pnpm doku:bilder --grep profil-sicherheit`; Bilder ansehen.
- [x] **Step 3:** Doku-Wächter laut `docs/anwender/AGENTS.md` grün.
- [x] **Step 4:** Commit `docs: TOTP-Einrichtung mit Frist, Fehlversuchen und neuen Ereignissen`.

### Task 6: Abschluss

- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [x] Review nach Ermessen (Anlass: Anmeldung, Migration) mit `references/review-pruefliste.md`.
- [x] Bilder der Änderung für PR und Meldung.
