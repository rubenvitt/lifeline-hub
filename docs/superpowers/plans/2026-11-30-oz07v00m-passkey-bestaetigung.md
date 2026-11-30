# Passkey nur nach Bestätigung — Implementation Plan (LLH-2174)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/oz07v00moxbq1qs2lqzqf97i

**Goal:** Passkeys entstehen nur nach frischer Bestätigung der Sitzung; jede Person und der
Admin sehen und entfernen Passkeys; „ELW verloren“ nimmt sie mit; AUTH-07 geschlossen.

**Architecture:** Ein Bestätigungsfenster (`session.bestaetigt_at`, 10 min) mit drei Wegen
(Passwort+Code, Passkey-Assertion, SSO mit `prompt=login`/`auth_time`). `register/start` prüft
nur das Fenster; der Zeremonie-Speicher hält je Person einen Eintrag. Neue Lese-/Löschrouten für
Passkeys, Audit in `auth_audit`/`admin_audit`, Oberfläche im Profil und in der
Benutzerverwaltung.

**Tech Stack:** Rust (axum, sqlx/SQLite, webauthn-rs 0.6, openidconnect 4), React/TypeScript
(antd, TanStack Query, `@simplewebauthn/browser`), vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-oz07v00m-passkey-bestaetigung-design.md`

## Global Constraints

- Fenster: **10 Minuten** (`FENSTER`); OIDC `auth_time` höchstens **5 Minuten** alt.
- Bezeichnung: getrimmt, höchstens **80 Zeichen**, leer → Vorgabe vom Client
  „Passkey vom <TT.MM.JJJJ>“ in der Anzeigezone.
- Neue Routen englisch (`scripts/api-routen-woerter.tsv`, Schritt 14), neue Response-/Request-
  Typen mit englischen Wire-Feldern; `BenutzerAnzeige.passkey_anzahl` folgt dem Typ (deutsch).
- Statuscodes nach `src/AGENTS.md`: fehlende Bestätigung **422 `grund: "bestaetigung_noetig"`**,
  fehlender Code **422 `grund: "code_noetig"`**, letzter Passkey unter Pflicht **422
  `grund: "letzter_passkey_unter_pflicht"`**, Passwort-Bestätigung unter Pflicht **403**
  (`check_passkey_pflicht`).
- Eine Migration, Nummer größer als jede auf `origin/alpha` (heute `0400`), geprüft mit
  `scripts/check-migrationen.sh`.
- Zeitpunkte UTC nach `zeit::FORMAT` (ADR-0012).
- Nach jeder Änderung an Response-DTOs/Enums `scripts/check-typ-codegen.sh`, beide generierten
  Dateien committen.
- Commits deutsch, je mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/oz07v00moxbq1qs2lqzqf97i`.
- Rust-Tests laufen über das Bündel `zugang` bzw. die Datei der Instanzkopplung:
  `cargo test --test buendel_zugang <filter>`; neue Testdateien in
  `tests/buendel_zugang/main.rs` eintragen (`src/AGENTS.md`, „Integrationstests in Bündeln“).

## Review Focus

1. **Sitzung aus App-Code-Einlösung** (`systembrowser`) gilt nicht als bestätigt, obwohl die
   ausstellende bestätigt war → Test in Task 2.
2. **Cookie einer fremden Registrierung**: `register/finish` mit dem Zeremonie-Cookie einer
   anderen Person scheitert (Zustand trägt `benutzer_id`) → Test in Task 4.
3. **Fenster läuft zwischen Bestätigung und Start ab** → `register/start` 422, die Oberfläche
   springt zurück auf Schritt 1 → Tests in Task 4 (Server) und Task 9 (Dialog).
4. **Admin entfernt Passkeys eines Kontos einer fremden Org** → 404 ohne Änderung → Test in
   Task 7.
5. **Zweiter Passkey unter Pflicht**: den ersten von zweien entfernen geht, den letzten nicht;
   „alle entfernen“ unter Pflicht scheitert ganz → Tests in Task 7.

---

### Task 1: Migration, Speicher und Audit-Werte

**Files:**
- Create: `migrations/0400_passkey_bestaetigung.sql`
- Modify: `src/auth/webauthn/storage.rs`, `src/auth/audit.rs`, `src/auth/admin_audit.rs`
- Test: Unit-Tests in `src/auth/webauthn/storage.rs`; vorhandene Wächter
  `jede_variante_passiert_den_db_check` (audit) und `jede_aktion_passiert_den_db_check`
  (admin_audit)

**Interfaces:**
- Produces:
  - Spalten `session.bestaetigt_at TEXT`, `webauthn_credential.zuletzt_benutzt_at TEXT`.
  - `Ereignis::{PasskeyRegistriert => "passkey_registriert", PasskeyEntfernt =>
    "passkey_entfernt", BestaetigungAbgewiesen => "bestaetigung_abgewiesen"}`.
  - `AdminAktion::PasskeysEntfernt => "passkeys_entfernt"`; `ZugangsAngaben.sitzungen_beendet:
    Option<i64>` (serde wie die Nachbarn).
  - `storage::PasskeyZeile { id: i64, label: Option<String>, erstellt_at: String,
    zuletzt_benutzt_at: Option<String> }`
  - `storage::speichere_passkey(pool, benutzer_id, passkey, label: &str)`
  - `storage::liste(pool, benutzer_id) -> Result<Vec<PasskeyZeile>, AppError>` (nach
    `erstellt_at`, dann `id`)
  - `storage::anzahl(executor, benutzer_id) -> Result<i64, AppError>`
  - `storage::entferne(conn, benutzer_id, passkey_id) -> Result<bool, AppError>` (false = keine
    Zeile dieses Kontos)
  - `storage::entferne_alle(conn, benutzer_id) -> Result<i64, AppError>`
  - `storage::aktualisiere_counter` setzt zusätzlich `zuletzt_benutzt_at = jetzt`.

- [x] **Step 1: Tests schreiben** in `storage.rs`:
  `liste_liefert_bezeichnung_und_zeitpunkte`, `entferne_trifft_nur_eigene_zeile` (fremde
  `benutzer_id` → `false`, Zeile bleibt), `entferne_alle_zaehlt`,
  `aktualisiere_counter_setzt_zuletzt_benutzt` (vorher `None`, nachher `Some`).
- [x] **Step 2:** `cargo test --lib auth::webauthn::storage` → FAIL (Funktionen fehlen).
- [x] **Step 3: Migration** schreiben: zwei `ALTER TABLE … ADD COLUMN`; `auth_audit`-Umbau mit
  erweitertem `ereignis`-CHECK nach Muster `0169_auth_audit_sitzung_beendet.sql`; `admin_audit`-
  Umbau nach Muster `0392_admin_audit_fristen.sql` (Liste aus 0392 übernehmen, um
  `'passkeys_entfernt'` ergänzen). Beide Blatt-Umbauten ohne `-- no-transaction`; Indizes und
  Trigger der Tabellen wie im Muster neu anlegen.
- [x] **Step 4:** Enum-Varianten und Speicherfunktionen umsetzen; `Ereignis`-/`AdminAktion`-Texte
  im Enum-Wire-Kontrakt (`tests/enum_wire_kontrakt.rs`) ergänzen.
- [x] **Step 5:** `cargo test --lib auth::` und `cargo test --test buendel_zugang auth_audit`
  → PASS; `scripts/check-migrationen.sh` → OK.
- [x] **Step 6:** Commit `feat(auth): Spalten, Speicher und Audit-Werte für Passkeys (LLH-2174)`.

### Task 2: Bestätigungsfenster an der Sitzung

**Files:**
- Create: `src/auth/bestaetigung.rs` (in `src/auth/mod.rs` einhängen)
- Modify: `src/auth/session.rs`, `src/auth/provider/mod.rs`
- Test: Unit-Tests in `src/auth/bestaetigung.rs`; `tests/app_anmeldung.rs` (ein neuer Test)

**Interfaces:**
- Produces:
  - `bestaetigung::FENSTER: chrono::Duration` (10 min)
  - `bestaetigung::bestaetigt_bis(pool, kennung: &str) -> Result<Option<String>, AppError>`
    (`bestaetigt_at + FENSTER`, `None` wenn nie bestätigt oder abgelaufen)
  - `bestaetigung::ist_bestaetigt(pool, kennung) -> Result<bool, AppError>`
  - `bestaetigung::bestaetigen(pool, kennung) -> Result<(), AppError>`
  - `Anmeldeweg::bestaetigt_beim_anlegen(&self) -> bool` (true für `Passwort`, `Totp`,
    `Webauthn`, `Dev`; sonst false)
  - `session::anlegen_mit(pool, benutzer_id, geraet, anmeldeweg, bestaetigt: bool)`;
    `session::anlegen` ruft es mit `anmeldeweg.bestaetigt_beim_anlegen()`.
    `anlegen_geraet` setzt nie.

- [x] **Step 1: Tests:** `passwort_sitzung_ist_bestaetigt`, `abgelaufenes_fenster_ist_nicht_
  bestaetigt` (`bestaetigt_at` per SQL auf jetzt − 11 min), `bestaetigen_setzt_nur_die_eine_
  sitzung`; in `tests/app_anmeldung.rs`: `eingeloeste_app_sitzung_ist_nicht_bestaetigt`
  (ausstellende Sitzung bestätigt, eingelöste hat `bestaetigt_at IS NULL`).
- [x] **Step 2:** Tests laufen lassen → FAIL.
- [x] **Step 3:** Modul und `anlegen_mit` umsetzen.
- [x] **Step 4:** `cargo test --lib auth::bestaetigung` und `cargo test --test buendel_zugang
  app_anmeldung` → PASS.
- [x] **Step 5:** Commit `feat(auth): Bestätigungsfenster an der Sitzung (LLH-2174)`.

### Task 3: Bestätigung per Passwort und Lesen des Fensters

**Files:**
- Create: `src/routes/bestaetigung.rs` (Handler), `tests/passkey_bestaetigung.rs` (in
  `tests/buendel_zugang/main.rs` eintragen)
- Modify: `src/app.rs` (Routen), `src/routes/mod.rs`, `src/routes/auth.rs`
  (`pruefe_eigenes_passwort` und `PasswortPruefung` auf `pub(crate)`)

**Interfaces:**
- Consumes: Task 1 (`Ereignis::BestaetigungAbgewiesen`), Task 2 (`bestaetigen`,
  `bestaetigt_bis`).
- Produces:
  - `POST /api/auth/confirm` Body `ConfirmRequest { password: String, code: Option<String> }`
    → 204.
  - `GET /api/auth/confirm` → `ConfirmStatus { confirmed_until: Option<String>, methods:
    Vec<ConfirmMethod>, code_required: bool }`; `ConfirmMethod` per `wire_enum!`:
    `Password => "password"`, `Passkey => "passkey"`, `Sso => "sso"`.
  - `routes::bestaetigung::methoden(pool, &Benutzer) -> Result<Vec<ConfirmMethod>, AppError>`
    (`password`: lokales Passwort nutzbar, Provider aktiv, keine Passkey-Pflicht mit Passkey;
    `passkey`: ≥ 1 Passkey und `webauthn` aktiv; `sso`: `oidc_subject` gesetzt und `oidc` aktiv).

- [x] **Step 1: Tests** in `tests/passkey_bestaetigung.rs`:
  `confirm_mit_richtigem_passwort_bestaetigt_die_sitzung` (Fenster vorher per SQL geleert, danach
  `confirmed_until` gesetzt), `confirm_mit_falschem_passwort_ist_422_und_steht_im_protokoll`
  (`bestaetigung_abgewiesen`), `confirm_ohne_code_bei_totp_ist_422_code_noetig`,
  `confirm_mit_falschem_code_ist_422`, `confirm_sso_only_konto_ist_422`,
  `status_nennt_password_fuer_passwortkonto`, `confirm_ohne_sitzung_ist_401`. In
  `tests/instanz_stammdaten.rs`: `admin_unter_pflicht_bestaetigt_nicht_per_passwort` (403;
  `methods` ohne `password`).
- [x] **Step 2:** → FAIL (404 für unbekannte Route).
- [x] **Step 3:** Handler umsetzen; Code über `totp::schutz::schritt_annehmen`; nach der
  Passwortprüfung `check_passkey_pflicht`.
- [x] **Step 4:** `cargo test --test buendel_zugang passkey_bestaetigung` und die
  Pflicht-Test-Datei → PASS; `scripts/check-api-routen.sh` → OK.
- [x] **Step 5:** Commit `feat(auth): Sitzung per Passwort bestätigen (LLH-2174)`.

### Task 4: Registrierung nur im Fenster, ein Eintrag je Person (AUTH-01, AUTH-07)

**Files:**
- Modify: `src/routes/auth.rs` (`webauthn_register_start`, `webauthn_register_finish`),
  `src/auth/webauthn/state.rs`
- Test: `tests/passkey_bestaetigung.rs`; `tests/auth.rs` (bestehende Start-Tests auf bestätigte
  Sitzung anpassen)

**Interfaces:**
- Consumes: Task 1 (`speichere_passkey(…, label)`, `Ereignis::PasskeyRegistriert`), Task 2
  (`ist_bestaetigt`).
- Produces:
  - `CeremonyZustand::Registrierung { reg: PasskeyRegistration, benutzer_id: i64, label:
    String }`
  - `state::speichere_je_person(benutzer_id: i64, key: String, zustand) -> Result<(), Voll>`
    über `einfuegen_ersetzend`.
  - `register/start` Body `RegisterStartRequest { label: Option<String> }` (fehlender Body =
    leer); ohne Fenster 422 `bestaetigung_noetig`; Bezeichnung > 80 Zeichen 400.

- [x] **Step 1: Tests:** `register_start_ohne_bestaetigung_ist_422_bestaetigung_noetig`
  (Fenster per SQL geleert), `register_start_nach_bestaetigung_liefert_ccr`,
  `register_finish_mit_cookie_einer_anderen_person_ist_400`,
  `viele_starts_einer_person_belegen_einen_platz` (`state::platz_fuer_tests(Some(1))`, drei
  Starts derselben Person → 200, danach `webauthn/discoverable/start` → 200; Test-Binary-Regel
  `NACHEINANDER` beachten), `zu_lange_bezeichnung_ist_400`.
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** Umsetzen; `finish` vergleicht `benutzer_id` des Zustands mit `CurrentUser`,
  schreibt `passkey_registriert`.
- [x] **Step 4:** `cargo test --test buendel_zugang passkey_bestaetigung auth` (Filter einzeln)
  → PASS.
- [x] **Step 5:** Commit `fix(auth): Passkey nur nach Bestätigung registrierbar (LLH-2174)`.

### Task 5: Bestätigung per Passkey; „zuletzt benutzt“

**Files:**
- Modify: `src/routes/bestaetigung.rs`, `src/auth/webauthn/state.rs`, `src/app.rs`,
  `src/routes/auth.rs` (discoverable- und auth-finish schreiben über `aktualisiere_counter`
  ohnehin `zuletzt_benutzt_at`)
- Test: `tests/passkey_bestaetigung.rs`; Unit-Test in `src/routes/bestaetigung.rs`

**Interfaces:**
- Produces:
  - `CeremonyZustand::Bestaetigung { auth: PasskeyAuthentication, benutzer_id: i64 }`
  - `POST /api/auth/confirm/passkey/start` → `RequestChallengeResponse`, Cookie
    `webauthn_confirm` (Pfad `/api/auth/confirm`); `POST /api/auth/confirm/passkey/finish` → 204.
  - `fn pruefe_besitz(erwartet: i64, gefunden: Option<i64>) -> Result<(), ()>` (rein, testbar).

- [x] **Step 1: Tests:** `passkey_start_ohne_passkeys_ist_422`, `passkey_finish_ohne_cookie_ist_
  422`, `passkey_finish_mit_fremdem_cookie_ist_422` (Zustand einer anderen Person), Unit
  `pruefe_besitz_weist_fremden_passkey_ab`.
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** Umsetzen; jede Abweisung nach einer laufenden Zeremonie schreibt
  `bestaetigung_abgewiesen`; Erfolg ruft `aktualisiere_counter` und `bestaetigen`.
- [x] **Step 4:** Tests → PASS.
- [x] **Step 5:** Commit `feat(auth): Sitzung per Passkey bestätigen (LLH-2174)`.

### Task 6: Bestätigung über SSO

**Files:**
- Modify: `src/auth/oidc/state.rs` (`StateEintrag.bestaetigung: Option<SsoBestaetigung>`),
  `src/routes/auth.rs` (`oidc_start` teilt den URL-Bau mit dem neuen Handler, Callback-Zweig),
  `src/app.rs`
- Test: Unit-Tests in `src/routes/auth.rs` (bzw. neues `src/auth/oidc/bestaetigung.rs`);
  `tests/auth.rs`

**Interfaces:**
- Produces:
  - `SsoBestaetigung { benutzer_id: i64, kennung: String }`
  - `GET /api/auth/oidc/confirm?von=<pfad>` (CurrentUser + AktuelleSitzung) → Redirect zum IdP
    mit `prompt=login`, `max_age=0`.
  - `fn auth_time_frisch(auth_time: Option<DateTime<Utc>>, jetzt: DateTime<Utc>) -> bool`
    (≤ 5 min, `None` → false)
  - `fn pruefe_sso_bestaetigung(erwartet: &SsoBestaetigung, gefunden: Option<i64>, auth_time,
    jetzt) -> Result<(), SsoAbweisung>`
  - Callback mit `bestaetigung`: Konto nur über `(issuer, subject)` suchen (keine
    Provisionierung), bei Erfolg `bestaetigen(kennung)` und Redirect `von?bestaetigt=1`, sonst
    `von?bestaetigung=fehlgeschlagen`. Gewöhnlicher Login: `session::anlegen_mit(…, Oidc,
    auth_time_frisch(…))`.

- [x] **Step 1: Tests:** Unit `auth_time_fehlt_ist_nicht_frisch`, `auth_time_sechs_minuten_ist_
  nicht_frisch`, `fremdes_konto_wird_abgewiesen`, `passendes_frisches_konto_wird_bestaetigt`;
  Integration `oidc_confirm_ohne_sitzung_ist_401`, `oidc_confirm_ohne_provider_ist_404`.
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** Umsetzen (`claims.auth_time()` aus openidconnect).
- [x] **Step 4:** Tests → PASS.
- [x] **Step 5:** Commit `feat(auth): Sitzung über SSO neu bestätigen (LLH-2174)`.

### Task 7: Passkeys listen und entfernen (Profil und Admin)

**Files:**
- Create: `src/routes/passkeys.rs`, `tests/passkeys.rs` (Bündel eintragen)
- Modify: `src/app.rs`, `src/auth/mod.rs` (`BenutzerAnzeige.passkey_anzahl`, `anzeige(…)`),
  `src/routes/benutzer.rs` (`ANZEIGE_SPALTEN` mit Unterabfrage), generierte Typen
- Test: `tests/passkeys.rs`, `tests/instanz_stammdaten.rs` (Pflicht)

**Interfaces:**
- Consumes: Task 1 (`liste`, `entferne`, `entferne_alle`, `anzahl`, Audit-Werte).
- Produces:
  - `PasskeyAnzeige { id: i64, label: Option<String>, created_at: String, last_used_at:
    Option<String> }`
  - `PasskeysEntfernt { passkeys_removed: i64, sessions_ended: i64 }`
  - `GET /api/auth/passkeys`, `DELETE /api/auth/passkeys/{passkey_id}?end_sessions=bool`
  - `GET /api/users/{id}/passkeys`, `DELETE /api/users/{id}/passkeys/{passkey_id}?end_sessions=
    bool`, `DELETE /api/users/{id}/passkeys?end_sessions=bool`
  - `fn pruefe_pflicht(conn, &Benutzer, verbleibend: i64) -> Result<(), AppError>` (422
    `letzter_passkey_unter_pflicht` mit dem Text je Weg aus dem Spec)
  - Pfadwörter `passkeys` (neu) in `scripts/api-routen-woerter.tsv`.

- [x] **Step 1: Tests** (`tests/passkeys.rs`, Passkeys per SQL wie in
  `tests/instanz_stammdaten.rs:643`): `liste_zeigt_eigene_passkeys`, `entfernen_nimmt_den_
  passkey_und_auth_start_scheitert` (`webauthn/auth/start` danach 401),
  `entfernen_fremder_id_ist_404`, `entfernen_mit_end_sessions_beendet_andere_sitzungen`
  (eigene bleibt), `entfernen_ohne_end_sessions_laesst_sitzungen`, `entfernen_steht_im_
  zugangsprotokoll`, `admin_entfernt_alle_und_admin_spur`, `admin_fremde_org_ist_404`,
  `benutzerliste_nennt_passkey_anzahl`. In `tests/instanz_stammdaten.rs`:
  `letzter_passkey_unter_pflicht_bleibt` (Profil und Admin, einzeln und alle → 422, Zeile
  bleibt), `unter_pflicht_geht_der_erste_von_zweien`.
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** Handler umsetzen; Pflichtprüfung und Löschen in einer Transaktion; Sitzungen:
  Profil `session::beenden(…, Auswahl::AlleAusser(aktuell))` (bzw. die Funktion hinter
  „Alle anderen beenden“), Admin `session::alle_loeschen`; danach
  `state.live.melde_sitzung_ende`.
- [x] **Step 4:** `scripts/check-typ-codegen.sh` (beide Dateien), Tests → PASS,
  `scripts/check-api-routen.sh` → OK.
- [x] **Step 5:** Commit `feat(auth): Passkeys im Profil und in der Benutzerverwaltung entfernen
  (LLH-2174)`.

### Task 8: „ELW verloren“ nimmt Passkeys

**Files:**
- Modify: `src/routes/instanz.rs` (`elw_verloren`)
- Test: `tests/instanz_stammdaten.rs`

**Interfaces:**
- Consumes: Task 1 (`entferne_alle`, `ZugangsAngaben.passkeys_entfernt`).

- [x] **Step 1: Test** `elw_verloren_entfernt_passkeys_ausser_dem_des_handelnden_admins`
  (zwei betroffene Konten mit Passkey, eines ist der handelnde Admin; danach nur seiner bleibt;
  Angaben `passkeys_entfernt` = 1).
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** In der Schleife `entferne_alle` für `id != admin.id`; Summe in die Angaben.
- [x] **Step 4:** `cargo test --test instanz_stammdaten elw_verloren` (bzw. das Bündel, das die
  Datei trägt) → PASS.
- [x] **Step 5:** Commit `fix(instanz): „ELW verloren“ entfernt Passkeys (LLH-2174)`.

### Task 9: Profil — Bestätigungsdialog und Passkey-Liste

**Files:**
- Create: `frontend/src/auth/PasskeyHinzufuegenDialog.tsx`, `frontend/src/auth/PasskeyListe.tsx`,
  `frontend/src/api/bestaetigung.ts`, `frontend/src/api/passkeys.ts`
- Modify: `frontend/src/api/webauthn.ts` (Start mit `{ label }`, Bestätigung per Passkey),
  `frontend/src/api/queryKeys.ts` (+ Einordnung live/nicht live, `LAGEBILD_OFFLINE`),
  `frontend/src/pages/ProfilPage.tsx`
- Test: `frontend/src/pages/ProfilPage.test.tsx`, `frontend/src/auth/PasskeyHinzufuegenDialog.test.tsx`

**Interfaces:**
- Consumes: Routen aus Task 3–7, generierte Typen `PasskeyAnzeige`, `ConfirmStatus`.
- Produces:
  - `PasskeyListe` Props: `{ queryKey, laden: () => Promise<PasskeyAnzeige[]>, entferne:
    (id: number, endSessions: boolean) => Promise<unknown>, entferneAlle?: (endSessions:
    boolean) => Promise<unknown> }` (für Profil und Admin).
  - `globalKeys.passkeys()` (Präfix), `globalKeys.passkeysEigene()`,
    `globalKeys.passkeysVon(id)`, `globalKeys.bestaetigung()`.

- [x] **Step 1: Tests:** Dialog zeigt Passwortfeld bei `methods: ['password']`, Code-Feld bei
  `code_required`; zeigt „Mit vorhandenem Passkey bestätigen“ bei `['passkey']`; bei gültigem
  `confirmed_until` direkt Schritt 2; `register/start` → 422 `bestaetigung_noetig` springt
  zurück auf Schritt 1; Liste zeigt „noch nie benutzt“; Entfernen fragt nach, Häkchen ist
  gesetzt und geht als `end_sessions=true` hinaus; 422 `letzter_passkey_unter_pflicht` bleibt im
  Dialog sichtbar. Bestehende Passkey-Tests in `ProfilPage.test.tsx` auf den neuen Ablauf
  anpassen.
- [x] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/pages/ProfilPage.test.tsx
  src/auth/PasskeyHinzufuegenDialog.test.tsx` → FAIL.
- [x] **Step 3:** Umsetzen nach Muster `TotpPasswortDialog`/`ErfassungsModal`, `SitzungsListe`,
  TOTP-Reset-Rückfrage. SSO: Weiterleitung `/api/auth/oidc/confirm?von=/profil?passkey=neu`;
  `/profil?passkey=neu&bestaetigt=1` öffnet Schritt 2, `bestaetigung=fehlgeschlagen` zeigt den
  Fehler in Schritt 1.
- [x] **Step 4:** vitest → PASS; `mise exec -- pnpm -C frontend lint` und `tsc` → sauber.
- [x] **Step 5:** Commit `feat(profil): Passkeys mit Bestätigung hinzufügen und entfernen
  (LLH-2174)`.

### Task 10: Benutzerverwaltung und Zugangsprotokoll

**Files:**
- Modify: `frontend/src/pages/BenutzerPage.tsx`, `frontend/src/api/benutzer.ts`,
  `frontend/src/zugangsprotokoll/zugangsprotokollText.ts` (bzw. die Datei mit `AKTION_TEXT` und
  den Ereignistexten)
- Test: `frontend/src/pages/BenutzerPage.test.tsx`, Test der Protokolltexte

**Interfaces:**
- Consumes: `PasskeyListe` (Task 9), `BenutzerAnzeige.passkey_anzahl`.

- [x] **Step 1: Tests:** Zeilenmenü „Passkeys …“ nur bei `passkey_anzahl > 0`; Modal listet und
  entfernt (einzeln, „Alle entfernen“) mit Häkchen; Namensspalte zeigt die Anzahl;
  Protokolltexte „Passkey registriert“, „Passkey entfernt“, „Bestätigung abgewiesen“, Admin-
  Aktion „Passkeys entfernt“ (mit Zahl und beendeten Sitzungen).
- [x] **Step 2:** → FAIL.
- [x] **Step 3:** Umsetzen.
- [x] **Step 4:** vitest → PASS.
- [x] **Step 5:** Commit `feat(benutzer): Passkeys eines Kontos sehen und entfernen (LLH-2174)`.

### Task 11: Regel, ADR und Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0116-heikle-selbstbedienung-verlangt-ein-
  bestaetigungsfenster-der-sitzung.md` (Nummer nach `docs/architektur/AGENTS.md` prüfen)
- Modify: `frontend/src/auth/AGENTS.md` (Abschnitt „Bestätigungsfenster“, Client und Server),
  ADR-0016 (Verweis auf die neue ADR, falls die Regeln dort es verlangen),
  `docs/betrieb-webauthn.md`, `docs/betrieb-oidc.md`,
  `docs/anwender/kapitel/profil-sicherheit.md`, `docs/anwender/kapitel/benutzer.md`,
  `docs/anwender/kapitel/zugangsprotokoll.md`, `docs/anwender/kapitel/instanzkopplung.md`,
  ggf. `frontend/e2e/doku-bilder/profil-sicherheit.bilder.ts` (Bildlauf nach
  `docs/anwender/AGENTS.md`)

- [x] **Step 1:** ADR nach `VORLAGE.md` mit MUST-Zeilen (Fenster 10 min, interaktive Wege,
  App-Code/Gerät nie beim Anlegen, Pflicht-Admins nicht per Passwort, letzter Passkey unter
  Pflicht bleibt, „ELW verloren“ nimmt Passkeys außer dem des Handelnden).
- [x] **Step 2:** Doku nachziehen; Wächter der Anwenderdoku und der ADR-Nummern laufen lassen
  (`./scripts/check-all.sh --nur schnell`).
- [x] **Step 3:** Commit `docs(auth): Bestätigungsfenster, Passkeys sehen und entfernen
  (LLH-2174)`.

### Task 12: Gates und Bilder

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ein Aufruf).
- [x] **Step 2:** Bilder der Änderung mit dem Skill `verify` bzw. Wegwerf-Spec
  `frontend/e2e/doku-bilder/zz-oz07v00m.bilder.ts`: Profil (Liste, Dialog Schritt 1 und 2),
  Benutzerverwaltung (Anzahl, Modal), Zugangsprotokoll. Spec danach löschen.
- [x] **Step 3:** Plan vollständig abgehakt, dann PR gegen `alpha`.
