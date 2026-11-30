# Anmeldung: vier Kleinbefunde (LLH-2178) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AUTH-06, AUTH-08, AUTH-09 und AUTH-12 aus dem Security-Review vom 29.11.2026 schließen.

**Architecture:** Vier unabhängige, kleine Backend-Änderungen in `src/auth/`, `src/routes/` und
`src/instanz/stammdaten/`, dazu die Anpassung des e2e-/Doku-Harness an den Änderungszwang des
Start-Admins und eine neue ADR-0116, die ADR-0016 ersetzt.

**Tech Stack:** Rust (axum, sqlx/SQLite, tokio-Tests), Playwright (TypeScript) für das Harness.

**Spec:** `docs/superpowers/specs/2026-11-30-q14jog70-anmeldung-kleinbefunde-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/q14jog701obfl4nei7dcjl05

## Global Constraints

- Grenzwerte bleiben: `PASSWORT_MIN_LEN = 8`, `PASSWORT_MAX_LEN = 128` (Zeichen),
  `MAX_FEHLVERSUCHE = 10`, `FENSTER = 300 s`.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`, „Bezeichner-Sprache“);
  Kommentare, Testnamen, Commits deutsch.
- Statuscodes nach `src/AGENTS.md`, „Statuscode-Konvention“ (409 = `AppError::Conflict`).
- Eine Datei, die `set_webauthn_konfiguriert` ruft, ist eigenständiges Test-Binary
  (`tests/testprogramme_guard.rs`); `tests/instanz_stammdaten.rs` ist es schon.
- Commit-Body trägt `Zunder: https://zunder.rubeen.dev/#/aufgabe/q14jog701obfl4nei7dcjl05`.
- Kein `| tail` um Gate-Kommandos.

## Review Focus

- Code-Wege hinter einer NAT-Adresse: zehn falsche Kopplungscodes, danach meldet sich ein Mensch
  derselben Quelle per Passwort an → erwartet 200 (Task 2, Integrationstest).
- Ein Code-Weg sperrt nicht die anderen: zehn falsche Helfer-Codes, danach Gerät koppeln aus
  derselben Quelle → nicht 429 (Task 2, Einheitstest über alle `Weg`).
- Pflicht-Admin bei abgeschaltetem `webauthn` meldet sich per Passwort an → erwartet Erfolg, und
  der Admin ohne Pflicht darf `webauthn` weiter abschalten (Task 3).
- Erster Start mit `LIFELINE_ADMIN_PASSWORD="kurz"` → Start bricht mit verständlicher Meldung ab
  statt einen Admin mit unbrauchbarem Passwort anzulegen (Task 4).
- e2e-Lauf nach dem Zwang: jede Spec meldet sich weiter mit `ADMIN_PW` an (Task 5, Lauf einer
  Spec plus Bildlauf-Vorbereitung).

---

### Task 1: AUTH-08 — Mindestlänge in Zeichen

**Files:**
- Modify: `src/routes/benutzer.rs` (`pruefe_passwort_laenge`, Testmodul der Datei)

**Interfaces:**
- Produces: `pruefe_passwort_laenge(&str) -> Result<(), AppError>` unverändert in der Signatur
  (Task 4 ruft sie).

- [ ] **Step 1: Failing test** `mindestlaenge_zaehlt_zeichen_nicht_bytes` im Testmodul von
  `src/routes/benutzer.rs`: `"Müller1"` und `"ääää"` → `Err(AppError::Validation(_))`,
  `"Müllerin"` → `Ok(())`.
- [ ] **Step 2:** `cargo test --lib routes::benutzer::tests::mindestlaenge_zaehlt_zeichen_nicht_bytes` → FAIL.
- [ ] **Step 3:** Untergrenze mit `passwort.chars().count()`; Doc-Kommentar „Zeichen“.
- [ ] **Step 4:** Test → PASS.
- [ ] **Step 5:** Commit `fix: Mindestlänge des Passworts zählt Zeichen statt Bytes (AUTH-08)`.

### Task 2: AUTH-12 — eigener Zähler je Code-Weg

**Files:**
- Modify: `src/auth/rate_limit.rs` (neues Modul `code`, Modulkopf, Tests)
- Modify: `src/routes/geraet.rs` (`koppeln`), `src/routes/helfer.rs` (`fordere_nicht_gesperrt`,
  `fehlversuch`), `src/routes/instanz.rs` (`koppeln`), `src/routes/auth.rs` (App-Code einlösen,
  ~Z. 2203/2230), `src/lagebild_extern/mod.rs` (Extractor, ~Z. 368/388)
- Test: `tests/geraet_kopplung.rs` (neuer Integrationstest)
- Doku: `docs/architektur/08-querschnittliche-konzepte.md` (Abschnitt um Z. 242–258),
  `docs/architektur/11-risiken-und-technische-schulden.md` (R23), `src/AGENTS.md` (Z. ~187,
  falls die Begründung der eigenständigen Kopplungsdateien sich auf die Anmeldesperre stützt)

**Interfaces:**
- Produces (in `rate_limit::code`):
  - `pub enum Weg { GeraetKoppeln, HelferEinladung, InstanzKoppeln, AppCode, LagebildLink }`
    (intern, kein Wire-Wert, also kein `wire_enum!`)
  - `pub fn ist_gesperrt(weg: Weg, ip: IpAddr) -> bool`
  - `pub fn fehlversuch(weg: Weg, ip: IpAddr)`
  - je Weg eine `Tabelle::default()` hinter eigenem `LazyLock<Mutex<…>>` (Muster `maschine`)

- [ ] **Step 1: Failing unit test** `code_wege_und_anmeldesperre_sind_getrennt` in
  `rate_limit::tests` (eigene Adresse `198.51.100.73`): 10× `code::fehlversuch(Weg::GeraetKoppeln, a)`
  → `code::ist_gesperrt(Weg::GeraetKoppeln, a)`; `!ist_gesperrt(a)`; für jeden anderen `Weg`
  `!code::ist_gesperrt(w, a)`; Gegenrichtung mit `198.51.100.74`: 10× `fehlversuch(b, Some("max"))`
  → alle `code::ist_gesperrt(w, b)` false.
- [ ] **Step 2: Failing integration test** `falsche_kopplungscodes_sperren_die_passwort_anmeldung_nicht`
  in `tests/geraet_kopplung.rs`: Peer `203.0.113.94:40000`, 10× `koppeln(&app, "ZZZZZZZZ", Some(peer))`
  → 401; danach `POST /api/auth/login` (admin/`startpw12`) mit `ConnectInfo(peer)` → 200
  (heute 429). Ein Test-lokaler Login-Helfer mit `ConnectInfo` wie in `tests/login_sperre_proxy.rs`.
- [ ] **Step 3:** beide Tests → FAIL (Kompilierfehler bzw. 429).
- [ ] **Step 4:** Modul `code` anlegen; die fünf Aufrufstellen prüfen und zählen nur noch ihren
  `Weg` (keine Prüfung der Anmeldesperre mehr). 429-Texte bleiben. Die bestehenden Tests
  `zu_viele_fehlversuche_sperren_die_adresse`, `durchprobieren_sperrt_die_quelle`,
  `gesperrte_adresse_bekommt_429_nach_fehlversuchen` (App-Code) bleiben grün; Tests, die die
  Sperre über `rate_limit::fehlversuch` vorbefüllen und dann einen Code-Weg erwarten, auf
  `code::fehlversuch` umstellen.
- [ ] **Step 5:** `cargo test --lib auth::rate_limit` und `cargo test --test geraet_kopplung`
  (bzw. das Bündel, das die Datei trägt) → PASS; `grep -rn "rate_limit::ist_gesperrt\|rate_limit::fehlversuch" src`
  zeigt nur noch Passwort-Login, Passwortprüfung in der Sitzung, Passkey und TOTP.
- [ ] **Step 6:** Modulkopf (neuer Absatz „Wege ohne Konto“), Kapitel 08, R23 und ggf.
  `src/AGENTS.md` nachziehen.
- [ ] **Step 7:** Commit `fix: Codes und Links zählen Fehlversuche je Weg, nicht in der Anmeldesperre (AUTH-12)`.

### Task 3: AUTH-06 — Passkey-Pflicht nur mit lebendem Passkey-Weg

**Files:**
- Modify: `src/auth/provider/registry.rs` (neue Abfrage, `darf_deaktivieren`, Meldung in `schalten`)
- Modify: `src/instanz/stammdaten/geheimnis.rs` (`check_passkey_pflicht`)
- Test: `tests/instanz_stammdaten.rs`

**Interfaces:**
- Produces: `registry::is_aktiviert(pool: &SqlitePool, id: ProviderId) -> Result<bool, AppError>`
  — true, wenn `id` in `liste()` steht (also konfiguriert) und `aktiviert` ist.
- Consumes: `geheimnis::is_passkey_pflichtig(pool, &Benutzer)`.

- [ ] **Step 1: Failing tests** in `tests/instanz_stammdaten.rs`; Helfer, der
  `registry::set_webauthn_konfiguriert(true)` ruft, in jedem Pflicht-Test (auch dem bestehenden
  `passkey_pflicht_bleibt_nach_dem_widerruf_wenn_der_hash_geliefert_wurde` und den übrigen
  403-Erwartungen der Datei):
  - `passkey_pflicht_greift_nicht_bei_abgeschaltetem_webauthn`: `gekoppelt_mit_platte(true)`,
    Credential für Benutzer 1, `melden`, `INSERT INTO auth_provider (id, aktiviert) VALUES ('webauthn', 0)`,
    `login(&hub, "admin", "startpw12")` → 200.
  - `webauthn_laesst_sich_unter_passkey_pflicht_nicht_abschalten`: gleicher Aufbau ohne Override,
    Admin-Anfrage an `/api/auth/providers/webauthn` (Methode und Body wie die Route in
    `src/app.rs` ~Z. 175 sie nimmt) mit `aktiviert: false` → 409.
  - `webauthn_laesst_sich_ohne_pflichtigen_admin_abschalten`: Hub ohne Kopplung/Credential →
    Erfolg.
- [ ] **Step 2:** `cargo test --test instanz_stammdaten passkey webauthn` → die zwei neuen
  Pflicht-Tests FAIL (403 bzw. Erfolg statt 409).
- [ ] **Step 3:** `check_passkey_pflicht` weist nur ab, wenn zusätzlich
  `registry::is_aktiviert(pool, ProviderId::Webauthn)`. `darf_deaktivieren`: für `webauthn`
  `false`, sobald ein aktiver System-Admin mit Zeile in `webauthn_credential` existiert, für den
  `is_passkey_pflichtig` gilt; `schalten` meldet dann
  `"Passkeys können nicht abgeschaltet werden, solange sich ein Admin hier nur per Passkey anmelden darf"`.
  Die bestehende Meldung für den letzten admin-tauglichen Weg bleibt.
- [ ] **Step 4:** Tests → PASS; `cargo test --lib auth::provider::registry` → PASS.
- [ ] **Step 5:** Commit `fix: Passkey-Pflicht nur bei aktivem Passkey-Weg, Abschalten gesperrt (AUTH-06)`.

Der Fall „nicht konfiguriert“ läuft über denselben Zweig (`liste()` führt den Provider dann
nicht); ein eigener Test ist in keinem Binary verlässlich, weil `WEBAUTHN_KONFIGURIERT` ein
prozessweiter `OnceLock` ist, den die Lib-Tests auf `true` setzen.

### Task 4: AUTH-09 — Start-Admin unter Änderungszwang (Backend)

**Files:**
- Modify: `src/auth/bootstrap.rs` (`bootstrap_admin`, Tests der Datei)
- Modify: `src/main.rs` (WARN-Text ~Z. 190), `src/config.rs` (Hilfetext `admin_password`)
- Modify: `src/dev/seed.rs` (`benutzer_seeden`: Upsert setzt `passwort_wechsel_pflicht = 0`;
  Tests mit `Some("pw")` auf ein gültiges Passwort)
- Modify: `tests/common/mod.rs` (alle `bootstrap_admin`-Aufrufe über einen Helfer
  `start_admin(pool)`, der danach den Zwang aufhebt)
- Modify: weitere Aufrufer (`src/**` Testmodule, `tests/*.rs`, Liste per
  `grep -rn bootstrap_admin`), nur wo die Suite rot wird
- Test: `tests/auth.rs` oder Testmodul in `src/auth/bootstrap.rs`
- Doku: `docs/betrieb/packaging.md` (Tabelle Z. 140 und Kasten 143–147),
  `docs/architektur/06-laufzeitsicht.md` Z. ~52

**Interfaces:**
- Consumes: `crate::routes::benutzer::pruefe_passwort_laenge` (Task 1).
- Produces: `bootstrap_admin` unveränderte Signatur; legt den Admin mit
  `passwort_wechsel_pflicht = 1` an; `Some(p)` mit ungültiger Länge → `AppError::Validation`.

- [ ] **Step 1: Failing tests:**
  - `start_admin_steht_unter_aenderungszwang` (Testmodul `bootstrap.rs`): nach
    `bootstrap_admin(&pool, "Org", "admin", None)` liefert
    `SELECT passwort_wechsel_pflicht FROM benutzer WHERE benutzername = 'admin'` → 1; dasselbe
    mit `Some("startpw12")`.
  - `vorgegebenes_startpasswort_braucht_die_mindestlaenge`: `Some("kurz")` → `Err(AppError::Validation(_))`,
    kein Benutzer angelegt.
  - `erster_login_des_start_admins_fuehrt_ueber_festlegen` (in `tests/auth.rs`, auf einem Pool
    mit `bootstrap_admin` **ohne** Helfer): `POST /api/auth/login` admin/`startpw12` →
    `{"passwort_wechsel_erforderlich": true}`, kein Session-Cookie; `POST /api/auth/password/set`
    mit dem Wechsel-Cookie und `neues_passwort: "neuespw123"` → 200 mit Session-Cookie.
- [ ] **Step 2:** die drei Tests → FAIL.
- [ ] **Step 3:** `bootstrap_admin` prüft `Some(p)` mit `pruefe_passwort_laenge` vor dem Hashen
  und schreibt `passwort_wechsel_pflicht = 1`. WARN-Zeile: „Initiales Admin-Passwort (gilt nur
  für die erste Anmeldung, danach ein eigenes festlegen): {pw}“. Hilfetext `--admin-password`:
  „Startpasswort des initialen Admin-Kontos (8–128 Zeichen); bei der ersten Anmeldung wird ein
  eigenes festgelegt.“ `dev_seed` hebt den Zwang im Upsert auf.
- [ ] **Step 4:** `tests/common/mod.rs`: Helfer `start_admin` (bootstrap + `UPDATE benutzer SET passwort_wechsel_pflicht = 0`)
  mit Doc-Kommentar (Tests melden den Admin direkt an; den Zwang prüft
  `erster_login_des_start_admins_fuehrt_ueber_festlegen`). Danach die drei neuen Tests → PASS.
- [ ] **Step 5:** `cargo test` (ganz, Lib und Integration, mit Rücksicht auf das Plattenkontingent
  in Portionen in einem Aufruf) und `cargo test --features dev-seeds --lib dev::seed`; jeden roten
  Aufrufer von `bootstrap_admin` auf den Helfer bzw. ein `UPDATE … = 0` umstellen, bis grün.
- [ ] **Step 6:** Doku `packaging.md` und `06-laufzeitsicht.md`.
- [ ] **Step 7:** Commit `fix: Start-Admin legt sein Passwort bei der ersten Anmeldung fest (AUTH-09)`.

### Task 5: AUTH-09 — e2e- und Doku-Harness

**Files:**
- Modify: `frontend/e2e/rollen-kern.ts` (`ADMIN_START_PW`, Helfer)
- Modify: `frontend/playwright.config.ts` Z. 219, `frontend/playwright.doku.config.ts` Z. 116
- Modify: `frontend/e2e/globale-vorbereitung.ts`, `frontend/e2e/doku-bilder/vorbereitung.ts`
- Vorher lesen: `frontend/AGENTS.md`, `frontend/e2e/AGENTS.md`

**Interfaces:**
- Produces in `rollen-kern.ts`:
  - `export const ADMIN_START_PW = \`${ADMIN_PW}-start\``
  - `export async function startAdminAnmelden(api: APIRequestContext): Promise<void>` — Login mit
    `ADMIN_START_PW`, erwartet `{ passwort_wechsel_erforderlich: true }`, dann
    `POST /api/auth/password/set` mit `neues_passwort: ADMIN_PW`, erwartet ok; der Kontext ist
    danach angemeldet.

- [ ] **Step 1:** Backend-Kommandos starten mit `--admin-password ${ADMIN_START_PW}`; beide
  Vorbereitungen rufen `startAdminAnmelden(api)` statt des Logins.
- [ ] **Step 2:** `cargo build` (Wurzel), dann in `frontend/`:
  `mise exec -- pnpm exec playwright test e2e/neuigkeiten.spec.ts --project chromium --trace off`
  → PASS (Spec meldet sich mit `ADMIN_PW` an); und
  `VERIFY_PFADE='/admin' mise exec -- pnpm verify` → grün (Bildlauf-Vorbereitung).
- [ ] **Step 3:** `mise exec -- pnpm -C frontend exec prettier --check e2e playwright*.ts` und
  `pnpm lint` für die Dateien → sauber.
- [ ] **Step 4:** Commit `test: e2e und Bildlauf legen das Passwort des Start-Admins fest (AUTH-09)`.

### Task 6: ADR-0116 ersetzt ADR-0016

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0116-<slug>.md` (Vorlage `VORLAGE.md`)
- Modify: `docs/architektur/entscheidungen/ADR-0016-…md` (Kopf: `status: ersetzt`,
  `ersetzt_durch: ADR-0116`)
- Modify: Verweise auf ADR-0016 im Code (`grep -rn "ADR-0016" src docs --include=*`) auf ADR-0116,
  wo sie die Regel meinen

**Interfaces:**
- Kopf: `ersetzt: ADR-0016`, `status: akzeptiert`, `datum: 2026-11-30`, `gilt_fuer` wie ADR-0016,
  `herleitung` mit beiden bisherigen Einträgen plus dem Design-Doc dieses Plans.
- Regeln: alle von ADR-0016 wörtlich, die Pflicht-Regel ergänzt um „solange `webauthn`
  konfiguriert und aktiviert ist (`registry::is_aktiviert`); das Abschalten von `webauthn`
  verweigert `registry::darf_deaktivieren`, solange ein aktiver Admin mit Anmelde-Passkey unter
  der Pflicht steht“; neu: MUST Wege ohne Konto zählen in `rate_limit::code` je Weg, nie in der
  Anmeldesperre, und prüfen nur ihren Zähler; MUST `bootstrap_admin` legt das Konto unter
  Änderungszwang an.
- Prüfung: alle Zeilen von ADR-0016, dazu
  `verlange 'is_aktiviert\(pool, ProviderId::Webauthn\)' src/instanz/stammdaten/geheimnis.rs`,
  `verbiete 'rate_limit::(ist_gesperrt|fehlversuch)\(' src/routes/geraet.rs src/routes/helfer.rs src/routes/instanz.rs src/lagebild_extern/mod.rs`,
  `verlange 'passwort_wechsel_pflicht' src/auth/bootstrap.rs`.
- Unter 80 Zeilen.

- [ ] **Step 1:** Nummer prüfen: `git fetch origin alpha`, `scripts/adr-fuer.sh --alle`, offene PRs.
- [ ] **Step 2:** ADR schreiben, ADR-0016 umstellen, Verweise nachziehen.
- [ ] **Step 3:** `./scripts/check-all.sh --nur <ADR-Schritt>` bzw. der ADR-Wächter aus dem
  Skriptkopf → grün.
- [ ] **Step 4:** Commit `docs: ADR-0116 ersetzt ADR-0016 (LLH-2178)`.

### Task 7: Abschluss

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün.
- [ ] **Step 2:** Review (ein Agent, `references/review-pruefliste.md`, Anlass: Anmeldung);
  bestätigte Befunde beheben.
- [ ] **Step 3:** Plan abgehakt, Push, PR gegen `alpha`.
