# Schutzköpfe (LLH-2191) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jede Antwort trägt Rahmenschutz und Referrer-Policy, `/api/` ohne eigenen Cache-Kopf trägt `no-store`, HSTS kommt per `--hsts`, das eingebettete Frontend trägt eine scharfe Mindest-CSP und die volle App-CSP als Report-Only; `index.html` hat kein Inline-Skript mehr.

**Architecture:** Neue Konstanten und die `no-store`-Middleware in `src/schutzkoepfe.rs`; die Köpfe hängen als äußerste Schichten in `build_router_mit` (`if_not_present`), `no-store` außerhalb der `CompressionLayer`. `static_files` setzt die Frontend-CSP selbst. Ein Vite-Plugin gibt das Vorlauf-Skript gehasht unter `assets/` aus.

**Tech Stack:** Rust (axum, tower-http `SetResponseHeaderLayer`, clap), React/Vite 8 (Plugin-API), Vitest, Playwright (Wegwerf-Prüflauf).

**Spec:** `docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md`

## Global Constraints

- Kopfwerte wörtlich: `frame-ancestors 'none'` · `strict-origin-when-cross-origin` · `max-age=31536000` (ohne `includeSubDomains`, ohne `preload`) · `no-store`.
- Scharfe Frontend-CSP: `frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'`.
- Report-Only-Policy (eine Zeile, `; ` getrennt): `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' blob: https: ipc: http://ipc.localhost; font-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
- `ANHANG_CSP` = `default-src 'none'; sandbox; frame-ancestors 'none'`.
- HSTS nur bei `--hsts` (`LIFELINE_HSTS`, Vorgabe aus) **und** `--tls`.
- Route-eigene Köpfe bleiben (`if_not_present`), nie doppelt.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, LFH-1312); Prosa, Kommentare, Testnamen deutsch.
- Keine Wire-, Tabellen- oder Schlüsseländerung; `lifeline-hub.theme`/`lifeline-hub.helligkeit` bleiben.
- Node/pnpm nur über `mise exec -- …`; kein `| tail` um Gate-Kommandos.

## Review Focus

1. **Gepacktes JSON bleibt gepackt:** eine große JSON-Liste mit `Accept-Encoding: gzip` kommt gepackt *und* mit `no-store` (Task 2, Test `json_liste_bleibt_gepackt_und_traegt_no_store`).
2. **Route-eigener Cache-Kopf bleibt:** Logo (`private, no-cache`) und Kartenkacheln behalten ihren Wert genau einmal (Task 2, `eigener_cache_kopf_bleibt_genau_einmal`).
3. **Anhang-Download:** genau eine CSP, und die enthält `frame-ancestors 'none'` und `sandbox` (Task 1, `anhang_download_traegt_eine_csp_mit_rahmenschutz`).
4. **`--hsts` ohne `--tls`:** kein HSTS-Kopf, Warnzeile beim Start (Task 3, `hsts_aktiv_nur_mit_tls`).
5. **Start ohne Server/ohne Netz:** das Vorlauf-Skript liegt unter `assets/` und steht damit in `/api/shell` und im Service-Worker-Vorrat (Task 5, Build-Prüfung und Task 7).

---

### Task 1: Rahmenschutz und Referrer-Policy an jeder Antwort

**Files:**
- Create: `src/schutzkoepfe.rs`
- Modify: `src/lib.rs` (`pub mod schutzkoepfe;`), `src/app.rs` (Schichten neben `nosniff`, ~Z. 3170), `src/routes/support.rs:310` (`ANHANG_CSP`)
- Test: `tests/schutzkoepfe.rs`

**Interfaces:**
- Produces: in `lifeline_hub::schutzkoepfe`:
  `pub const FRAME_ANCESTORS_CSP: &str = "frame-ancestors 'none'";`
  `pub const REFERRER_POLICY: &str = "strict-origin-when-cross-origin";`

- [ ] **Step 1: Failing tests in `tests/schutzkoepfe.rs`**

Hilfsfunktionen `rahmenschutz_genau_einmal(&HeaderMap)` (genau ein `content-security-policy`, enthält `frame-ancestors 'none'`) und `referrer_genau_einmal(&HeaderMap)` (genau ein Wert `strict-origin-when-cross-origin`). In jeden bestehenden Test (`json_antwort_…`, `fehlerantwort_ohne_anmeldung_…`, `unbekannte_api_route_…`, `frontend_fallback_…`, `methode_nicht_erlaubt_…`) beide Aufrufe ergänzen; Testnamen auf „…_traegt_schutzkoepfe“ umbenennen. Neuer Test `anhang_download_traegt_eine_csp_mit_rahmenschutz`: wie `anhang_download_traegt_nosniff_genau_einmal`, dazu genau ein CSP-Wert, der `sandbox` und `frame-ancestors 'none'` enthält. Modulkommentar oben nachziehen.

- [ ] **Step 2: Rot sehen**

Run: `cargo test --test buendel_plattform schutzkoepfe`
Expected: FAIL (kein `content-security-policy`/`referrer-policy`).

- [ ] **Step 3: Implementieren**

`src/schutzkoepfe.rs` mit Modulkommentar (Verweis `src/AGENTS.md`, „Schutzköpfe“, ADR-0116) und den Konstanten. In `build_router_mit` direkt neben der `nosniff`-Schicht zwei weitere `SetResponseHeaderLayer::if_not_present` (`header::CONTENT_SECURITY_POLICY`, `header::REFERRER_POLICY`). `ANHANG_CSP` auf `"default-src 'none'; sandbox; frame-ancestors 'none'"`; Handler-Tests, die den alten Wert vergleichen, folgen der Konstante.

- [ ] **Step 4: Grün sehen**

Run: `cargo test --test buendel_plattform schutzkoepfe` und `cargo test --lib support` → PASS.

- [ ] **Step 5: Commit** `feat(backend): Rahmenschutz und Referrer-Policy an jeder Antwort (LLH-2191)`

### Task 2: `no-store` unter `/api/` außerhalb der Kompression

**Files:**
- Modify: `src/schutzkoepfe.rs`, `src/app.rs` (Schicht **nach** der `CompressionLayer` im `.layer()`-Stapel, also weiter außen; Kommentar mit Grund)
- Test: `tests/schutzkoepfe.rs`, `tests/antwortkompression.rs`

**Interfaces:**
- Produces: `pub async fn api_no_store(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response` — bei Pfad mit Präfix `/api/` und ohne `Cache-Control` in der Antwort fügt sie `Cache-Control: no-store` ein; sonst unverändert.

- [ ] **Step 1: Failing tests**

In `tests/schutzkoepfe.rs`:
- `api_json_ohne_eigenen_kopf_traegt_no_store`: `/api/auth/me` angemeldet → genau ein `cache-control: no-store`.
- `api_fehler_traegt_no_store`: 401 auf `/api/auth/me` und 404 auf `/api/gibt-es-nicht` → `no-store`.
- `csv_export_traegt_no_store`: Einsatz + Person anlegen (`common::person_anlegen`), `GET /api/incidents/{e}/persons/export` → 200, `no-store`.
- `eigener_cache_kopf_bleibt_genau_einmal`: `GET /api/organization/logo` (Logo vorher hochladen wie im bestehenden Logo-Test, oder ein anderer Route-Test mit eigenem Kopf: Anhang-Download `bereinigt` → `private, no-cache`) → genau dieser eine Wert.
- `frontend_fallback_ohne_no_store`: `/` → kein `no-store`.

In `tests/antwortkompression.rs`: `json_liste_kommt_mit_gzip_und_br_gepackt` umbenennen in `json_liste_bleibt_gepackt_und_traegt_no_store` und zusätzlich `cache-control == "no-store"` an der gzip-Antwort prüfen.

- [ ] **Step 2: Rot sehen** — `cargo test --test buendel_plattform -- schutzkoepfe antwortkompression` → FAIL.

- [ ] **Step 3: Implementieren** — `api_no_store` in `src/schutzkoepfe.rs`; in `app.rs` per `axum::middleware::from_fn(crate::schutzkoepfe::api_no_store)` außerhalb der Kompression (neben `contract_layer` ist ein passender Ort). Die Kommentare in `app.rs` an `nur_json_ab` (Satz „das tragen … nie eine Liste der API“) nachziehen: API-JSON bekommt `no-store` erst außerhalb.

- [ ] **Step 4: Kartenrouten prüfen (Design D2)** — für jede Route unter `/api/map/` (`src/app.rs` ~Z. 2939–3005, Handler in `src/routes/karte.rs`, `src/karte/tile_cache.rs`) feststellen, ob sie immer ein eigenes `Cache-Control` setzt. Eine Route, die Browser-Caching erwartet und keinen Kopf setzt, bekommt einen eigenen (bestehende Konstante der Nachbarroute). Kachel-Proxy ohne Upstream-Kopf bleibt bei `no-store` (Design D2). Ergebnis als Satz in den Commit-Body.

- [ ] **Step 5: Grün sehen** — `cargo test --test buendel_plattform` → PASS.

- [ ] **Step 6: Commit** `feat(backend): no-store für /api/ ohne eigenen Cache-Kopf (LLH-2191)`

### Task 3: HSTS-Schalter `--hsts`

**Files:**
- Modify: `src/config.rs` (Feld nach `tls`, Methode neben `cookies_secure`, Tests), `src/app.rs` (`RouterOptionen::hsts`, Schicht), `src/schutzkoepfe.rs`, `src/main.rs` (~Z. 634 Warnzeile, ~Z. 720 Optionen), alle Literale `RouterOptionen { … }` in `tests/` und `src/` (`hsts: false` ergänzen), `docs/betrieb/env-registry.md`
- Test: `src/config.rs` (Unit), `tests/schutzkoepfe.rs`

**Interfaces:**
- Produces: `pub const HSTS: &str = "max-age=31536000";` · `Config.hsts: bool` (`#[arg(long, env = "LIFELINE_HSTS", default_value_t = false)]`) · `impl Config { pub fn hsts_aktiv(&self) -> bool }` (= `self.tls && self.hsts`) · `RouterOptionen.hsts: bool`.

- [ ] **Step 1: Failing tests**
  - `src/config.rs`: `hsts_aktiv_nur_mit_tls` — `parse_hermetisch(["lifeline-hub"]).hsts_aktiv() == false`; `["lifeline-hub","--hsts"]` → false; `["lifeline-hub","--tls"]` → false; `["lifeline-hub","--tls","--hsts"]` → true.
  - `tests/schutzkoepfe.rs`: `ohne_hsts_kein_kopf` (`setup()`, `/api/auth/me` → kein `strict-transport-security`); `mit_hsts_genau_der_wert` (`setup_mit_optionen(RouterOptionen { hsts: true, ..Default::default() })`, JSON und Fallback → genau `max-age=31536000`).
- [ ] **Step 2: Rot sehen** — `cargo test --lib config::` und `cargo test --test buendel_plattform schutzkoepfe` → FAIL/kompiliert nicht.
- [ ] **Step 3: Implementieren** — Feld, Methode, Option; in `build_router_mit` die HSTS-Schicht nur einhängen, wenn `opt.hsts` (z. B. `option_layer`/`tower::util::Either`, oder `if_not_present` mit bedingtem Router-Zweig). `main.rs`: `hsts: config.hsts_aktiv()`; Warnzeile, wenn `config.hsts && !config.tls` („--hsts wirkt nur unter --tls“). `env-registry.md`: Zeile `LIFELINE_HSTS` | `--hsts` mit Wirkung, Vorgabe aus, Warnung zu mkcert/eigener CA, Verweis `docs/betrieb-tls.md`.
- [ ] **Step 4: Grün sehen** — dieselben Kommandos → PASS; `cargo build` ohne Warnung.
- [ ] **Step 5: Commit** `feat(backend): HSTS nur auf Wunsch per --hsts unter --tls (LLH-2191)`

### Task 4: Frontend-CSP in `static_files`

**Files:**
- Modify: `src/schutzkoepfe.rs`, `src/static_files.rs` (`baue_antwort` ~Z. 101, `libheif_antwort` ~Z. 151; Unit-Tests unten)

**Interfaces:**
- Consumes: Konstanten aus Task 1.
- Produces: `pub const FRONTEND_CSP: &str` (scharfe Mindest-CSP) und `pub const FRONTEND_CSP_REPORT_ONLY: &str` (Report-Only-Policy), Werte aus „Global Constraints“.

- [ ] **Step 1: Failing Unit-Tests in `src/static_files.rs`**
  - `baue_antwort_traegt_frontend_csp`: für `"index.html"` und `"assets/x.js"` je genau `FRONTEND_CSP` in `content-security-policy` und `FRONTEND_CSP_REPORT_ONLY` in `content-security-policy-report-only`.
  - `libheif_antwort_traegt_frontend_csp`: 200-Antwort und 304-Antwort tragen beide Köpfe.
  - `report_only_policy_ist_vollstaendig`: `FRONTEND_CSP_REPORT_ONLY` enthält je `script-src 'self' 'wasm-unsafe-eval'`, `img-src 'self' data: blob: https:`, `connect-src 'self' blob: https: ipc: http://ipc.localhost`, `worker-src 'self' blob:`, `media-src 'self' blob:`, `frame-ancestors 'none'` und **nicht** `'unsafe-eval'` ohne `wasm-`.
- [ ] **Step 2: Rot sehen** — `cargo test --lib static_files` → FAIL.
- [ ] **Step 3: Implementieren** — beide Köpfe in `baue_antwort` und `libheif_antwort` (auch 304).
- [ ] **Step 4: Grün sehen** — `cargo test --lib static_files` und `cargo test --test buendel_plattform schutzkoepfe` (Fallback-Test: im Test ist `dist` leer, also greift nur Task 1) → PASS.
- [ ] **Step 5: Commit** `feat(backend): App-CSP als Report-Only am eingebetteten Frontend (LLH-2191)`

### Task 5: Vorlauf-Skript aus `index.html` auslagern

**Files:**
- Create: `frontend/src/vorlauf/vorlauf.js` (beide IIFEs unverändert, mit ihren Kommentaren: FOUC, LFH-397, Spiegel-Hinweise), `frontend/src/vorlauf/vorlauf.guard.test.ts`
- Modify: `frontend/index.html` (beide `<script>`-Blöcke und ihre Kommentare raus; ein Kommentar, dass das Vorlauf-Skript per Plugin kommt), `frontend/vite.config.ts` (Plugin `vorlaufSkript()` in `plugins`), `frontend/src/theme/helligkeit.test.ts` (Spiegel liest `src/vorlauf/vorlauf.js`)

**Interfaces:**
- Produces: Vite-Plugin `vorlaufSkript(): Plugin` in `vite.config.ts`. Build: `this.emitFile({ type: 'asset', fileName: 'assets/vorlauf-<sha256 hex, 8 Zeichen>.js', source })`; `transformIndexHtml` fügt `{ tag: 'script', attrs: { src: '/assets/vorlauf-<hash>.js' }, injectTo: 'head' }` ein (klassisch, ohne `type`, `defer`, `async`). Dev (`configureServer`): liefert die Quelle unter `/assets/vorlauf.js` mit `text/javascript` und injiziert diesen Pfad.

- [ ] **Step 1: Failing Wächter `frontend/src/vorlauf/vorlauf.guard.test.ts`**
  - `index.html enthält kein Inline-Skript`: jedes `<script` in `index.html` hat ein `src`-Attribut.
  - `das Vorlauf-Skript setzt Theme und Helligkeit`: `vorlauf.js` enthält `localStorage.getItem('lifeline-hub.theme')` und `localStorage.getItem('lifeline-hub.helligkeit')`.
  - `vite.config bindet das Plugin ein`: `vite.config.ts` enthält `vorlaufSkript()`.
  In `helligkeit.test.ts` den `describe('Bootstrap-Spiegel …')` auf `src/vorlauf/vorlauf.js` umstellen (Titel „Bootstrap-Spiegel im Vorlauf-Skript“, Kommentar nachziehen).
- [ ] **Step 2: Rot sehen** — `mise exec -- pnpm -C frontend exec vitest run src/vorlauf src/theme/helligkeit.test.ts` → FAIL.
- [ ] **Step 3: Implementieren** — Datei anlegen, `index.html` leeren, Plugin schreiben. Kommentar `druck.test.ts:211` („`index.html` und ThemeModeProvider setzen …“) auf „das Vorlauf-Skript“ ändern. ESLint/Prettier für `vorlauf.js` (ES5, `var`) zufriedenstellen; nötige Ausnahme nur für diese Datei.
- [ ] **Step 4: Grün sehen** — dieselbe Vitest-Zeile → PASS; `mise exec -- pnpm -C frontend build` läuft durch; `grep -c '<script>' frontend/dist/index.html` → `0`; `grep -o 'src="/assets/vorlauf-[0-9a-f]\{8\}\.js"' frontend/dist/index.html` → ein Treffer; die Datei existiert in `frontend/dist/assets/`; `grep -c vorlauf frontend/dist/sw.js` → ≥ 1 (Vorrat).
- [ ] **Step 5: Commit** `refactor(frontend): Vorlauf-Skript aus index.html gehasht nach assets/ (LLH-2191)`

### Task 6: ADR, Regeln, Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0116-jede-antwort-traegt-rahmenschutz-und-referrer-policy-die-app-csp-gilt-zunaechst-nur-als-report-only.md`
- Modify: `src/AGENTS.md` („Backend — Schutzköpfe“ ~Z. 668; „Anhänge“ ~Z. 510), `docs/betrieb-tls.md`, `docs/architektur/05-bausteinsicht.md` (Zeile für `src/schutzkoepfe.rs`, wenn der Wächter sie verlangt)

- [ ] **Step 1: ADR nach `VORLAGE.md`** — `status: akzeptiert` (vom Menschen freigegeben 30.11.2026), `gilt_fuer`: `src/app.rs`, `src/schutzkoepfe.rs`, `src/static_files.rs`, `src/routes/support.rs`, `frontend/index.html`; `herleitung`: Design-Doc. Regeln (MUST) aus Design D6. Prüfung:
  ```sh
  verbiete '<script>' 'frontend/index.html'
  verlange "frame-ancestors 'none'" 'src/schutzkoepfe.rs'
  verlange "frame-ancestors 'none'" 'src/routes/support.rs'
  verlange 'strict-origin-when-cross-origin' 'src/schutzkoepfe.rs'
  ```
  Unter 80 Zeilen.
- [ ] **Step 2: `src/AGENTS.md`** — Schutzköpfe-Abschnitt nach Design D6 (neue Köpfe; `no-store`-Schicht außerhalb der Kompression; eigene Route-CSP enthält `frame-ancestors 'none'`; App-CSP Report-Only bis Folgeaufgabe; HSTS per `--hsts`); den Satz „Weitere Köpfe … eigene Entscheidung“ streichen; Anhänge-Satz „Eine künftige App-CSP muss …“ durch Verweis auf `FRONTEND_CSP_REPORT_ONLY` in `src/schutzkoepfe.rs` ersetzen.
- [ ] **Step 3: `docs/betrieb-tls.md`** — Abschnitt „HSTS (`--hsts`)“ nach Design D6.
- [ ] **Step 4: Prüfen** — `scripts/adr-fuer.sh src/schutzkoepfe.rs` zeigt ADR-0116; `./scripts/check-all.sh --nur schnell` → grün (enthält ADR-, Doku- und Bausteinwächter; falls `--nur schnell` anders heißt, Bündelnamen im Skriptkopf nachsehen).
- [ ] **Step 5: Commit** `docs: ADR-0116 Schutzköpfe, Regeln und Betriebsdoku (LLH-2191)`

### Task 7: Prüflauf gegen den eingebetteten Build, Gates, Folgeaufgabe

**Files:** keine dauerhaften (Wegwerf-Skript im Scratchpad).

- [ ] **Step 1: Bauen** — `mise exec -- pnpm -C frontend build`, dann `cargo build` (bettet `dist` ein).
- [ ] **Step 2: Starten** — Binary mit `--demo-daten --lizenz-akzeptiert --admin-password …` auf freiem Port.
- [ ] **Step 3: Wegwerf-Playwright-Skript** (Scratchpad, `require('playwright')`): direkt am Backend-Port anmelden; Seiten öffnen: Anmeldung, Einsatzübersicht, Demo-Einsatz Lagekarte (Offline-Karte), ETB, ein Druck, Einstellungen; Theme auf hell umstellen und neu laden (Vorlauf wirkt, kein Aufblitzen prüfen per `documentElement.dataset.theme` vor dem Mount). Konsole und `securitypolicyviolation`-Ereignisse sammeln. Erwartung: **keine** Verletzung der scharfen CSP; Report-Only-Verstöße auflisten.
- [ ] **Step 4: Köpfe am echten Server** — `curl -sI http://127.0.0.1:<port>/`, `/api/auth/me`, `/assets/<eine>.js`: Köpfe wie in „Global Constraints“.
- [ ] **Step 5: Gates** — `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf; bei Überlänge `run_in_background`) → grün.
- [ ] **Step 6: Folgeaufgabe** über `zunder-task-anlegen`: „App-CSP scharf schalten“ mit den Befunden aus Step 3 und Design D9.
- [ ] **Step 7: Plan abhaken, Commit** `docs(plan): Schutzköpfe abgehakt (LLH-2191)`.
