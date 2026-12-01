# App-CSP scharf schalten — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Das eingebettete Frontend trägt die volle App-CSP scharf. Dazu kommen ein Notausgang
`--csp-nur-bericht`, der auch installierte Service Worker erreicht, ein gedrosselter
Bericht-Endpunkt, https-Pflicht für direkte Kartenquellen, ein Link für http-Webcams und ein
e2e-Prüflauf gegen den Prod-Bundle.

**Architektur:** Die Werte stehen in `src/schutzkoepfe.rs`. Ein `CspMode` aus der Config
erreicht `static_files::serve` über den Fallback in `app.rs` und wählt dort die Köpfe; im Modus
Report-Only schreibt `serve` außerdem die Revision von `index.html` in `sw.js` um. Der Endpunkt
`POST /api/csp-reports` ist ein eigenes Routenmodul mit In-Prozess-Drossel und Sammelzeilen je
Schlüssel. Eine e2e-Spec läuft wie die Precache-Spec gegen den Backend-Origin.

**Tech Stack:** Rust/axum, React/antd, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-zkxw12xz-csp-scharf-design.md`

**Zunder:** https://zunder.rubeen.dev/#/aufgabe/zkxw12xzgdzveud0hx4f2at7

## Global Constraints

- Basis `alpha`. Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`,
  „Bezeichner-Sprache“). Route englisch: `/api/csp-reports`.
- Keine neue Abhängigkeit.
- Statuscodes nach `src/AGENTS.md`: „Form gültig, Lage verbietet“ ist 422
  (`AppError::UnprocessableEntity`).
- Ins Log kommen nur Direktive (höchstens 64 Zeichen), die Origin der blockierten Quelle,
  `disposition` und die Seitenart (`app`/`heic-decoder`). Nie Dokument-URL, Referrer,
  `script-sample`, Quelltextzeile, Kopfzeilen.
- Drossel: je Quelle (`auth::rate_limit::quelle`) 30 am Stück, eine je 2 s; höchstens 256
  Schlüssel; je Schlüssel höchstens eine Zeile je `log_drossel::SAMMEL_ABSTAND`. Körper
  höchstens 16 KiB.
- Kein `| tail` um Gate-Kommandos. Vor dem PR `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

1. **Müll am Bericht-Endpunkt** (leerer Körper, kaputtes JSON, falscher Typ, 17 KiB) gibt 204,
   415 oder 413 und nie 500, und nichts davon steht im Log. → Task 4, Tests
   `bericht_*_ergibt_*`.
2. **`blocked-uri` mit Zugangsdaten, Pfad oder Query**
   (`https://u:pw@karte.example:8443/a/b?einsatz=7`) erscheint nur als
   `https://karte.example:8443`. → Task 4, Test `origin_kuerzt_auf_schema_host_port`.
3. **Erweiterungen fluten mit wechselnden Schlüsseln**: Die Tabelle bleibt bei 256, der Rest
   zählt in einer Sammelzeile. → Task 4, Test `tabelle_bleibt_bei_256_schluesseln`.
4. **Anderes Manifest-Format nach einem Workbox-Update**: Steht `index.html` nicht mehr im
   Manifest, wird der Test rot. Im scharfen Modus bleibt `sw.js` byte-gleich. → Task 3, Test
   `sw_revision_steht_im_gebauten_manifest`.
5. **Altbestand einer `http://`-Direktquelle**: Ein PATCH nur auf `aktiv` oder den Namen geht
   durch. `proxy:false` zusammen mit einer http-URL gibt 422. `HTTPS://` in Großbuchstaben und
   Leerraum gehen durch. → Task 5, Tests `patch_*`.

---

### Task 1: Policy-Werte und Kopfwahl in `schutzkoepfe.rs`

**Files:**
- Modify: `src/schutzkoepfe.rs`

**Interfaces:**
- Produces:
  - `pub const FRONTEND_CSP: &str` (volle Policy aus Spec D1, mit `report-uri /api/csp-reports; report-to csp`; ersetzt `FRONTEND_CSP_REPORT_ONLY`)
  - `pub const FRONTEND_CSP_MINDEST: &str` (der bisherige Wert von `FRONTEND_CSP`)
  - `pub const CSP_REPORTS_PFAD: &str = "/api/csp-reports"`
  - `pub const REPORTING_ENDPOINTS: &str = "csp=\"/api/csp-reports\""`
  - `#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum CspMode { #[default] Enforce, ReportOnly }`
  - `pub fn set_frontend_csp(headers: &mut HeaderMap, mode: CspMode)` (setzt die Köpfe der Tabelle D2 und entfernt vorhandene)

- [ ] **Step 1: Tests schreiben** (`#[cfg(test)] mod tests` in `schutzkoepfe.rs`)
  - `enforce_setzt_volle_policy_scharf`: Es gibt genau einen `CONTENT_SECURITY_POLICY`, er ist gleich `FRONTEND_CSP`. Es gibt keinen `..._REPORT_ONLY`. `"reporting-endpoints"` ist gleich `REPORTING_ENDPOINTS`.
  - `report_only_setzt_mindest_scharf_und_volle_als_bericht`: `CSP` ist `FRONTEND_CSP_MINDEST`, `CSP_REPORT_ONLY` ist `FRONTEND_CSP`.
  - `volle_policy_ist_vollstaendig`: Wird aus `report_only_policy_ist_vollstaendig` in `static_files.rs` hierher verschoben und um `report-uri /api/csp-reports` und `report-to csp` ergänzt. Weiter gilt: kein `'unsafe-eval'` und `frame-ancestors 'none'` ist enthalten.
- [ ] **Step 2:** `cargo test --lib schutzkoepfe` → FAIL (Namen fehlen)
- [ ] **Step 3:** Konstanten, `CspMode`, `set_frontend_csp` umsetzen. Kommentar am Policy-Wert:
  Begründung je Quelle wie bisher, dazu `report-uri`/`report-to`.
- [ ] **Step 4:** `cargo test --lib schutzkoepfe` → PASS
- [ ] **Step 5:** Commit `feat(schutzkoepfe): volle App-CSP und Kopfwahl je Modus (LLH-2234)`

### Task 2: Schalter `--csp-nur-bericht` bis zu `static_files`

**Files:**
- Modify: `src/config.rs` (Feld neben `hsts`, Test neben `hsts_aktiv_nur_mit_tls`)
- Modify: `src/app.rs` (`RouterOptionen`, Fallback-Closure)
- Modify: `src/main.rs` (`RouterOptionen { … }` und WARN beim Start)
- Modify: `src/static_files.rs` (`serve`, `statische_antwort`, `baue_antwort`, `libheif_antwort`)
- Test: `src/static_files.rs` (Tests), `tests/schutzkoepfe.rs`

**Interfaces:**
- Consumes: `CspMode` und `set_frontend_csp` (Task 1)
- Produces:
  - `Config::csp_nur_bericht: bool` (`#[arg(long, env = "LIFELINE_CSP_NUR_BERICHT", default_value_t = false)]`)
  - `Config::csp_mode(&self) -> CspMode`
  - `RouterOptionen::csp_mode: CspMode`
  - `pub async fn serve(uri: Uri, kopf: HeaderMap, heic_decoder: Option<Arc<PathBuf>>, csp: CspMode) -> Response`

- [ ] **Step 1: Tests schreiben**
  - config: `csp_nur_bericht_vorgabe_aus`. Ohne Flag gilt `CspMode::Enforce`, mit `--csp-nur-bericht` gilt `ReportOnly`.
  - static_files: `hat_frontend_csp` wird zu `hat_frontend_csp(resp, mode)` und prüft je Modus die Tabelle D2. `baue_antwort_traegt_frontend_csp` und `libheif_antwort_traegt_frontend_csp` laufen für beide Modi, beim HEIC-Decoder auch für 304.
  - `tests/schutzkoepfe.rs`:
    - Neuer Test `frontend_traegt_volle_csp_scharf`: `GET /` am Router mit Vorgabe-Optionen trägt `content-security-policy` mit `script-src 'self' 'wasm-unsafe-eval'` und keinen Report-Only-Kopf.
    - Mit `csp_mode: ReportOnly` gilt das Umgekehrte.
    - Bestehende Prüfungen, die „genau eine CSP mit `frame-ancestors 'none'`“ verlangen, bleiben grün.
- [ ] **Step 2:** `cargo test --lib static_files config` und `cargo test --test schutzkoepfe` → FAIL
- [ ] **Step 3:** Umsetzen. Der Modus reist als Parameter durch `statische_antwort` → `baue_antwort`/`libheif_antwort`; die Köpfe setzt `set_frontend_csp`. `main.rs` schreibt mit `csp_nur_bericht` einmal `tracing::warn!` („App-CSP nur als Bericht (--csp-nur-bericht): Notausgang, nicht als Dauerzustand“). Die Hilfe an `--heic-decoder-verzeichnis` bekommt den Satz aus Spec D8a.
- [ ] **Step 4:** dieselben Kommandos → PASS
- [ ] **Step 5:** Commit `feat(schutzkoepfe): Notausgang --csp-nur-bericht (LLH-2234)`

### Task 3: Notausgang erreicht installierte Service Worker

**Files:**
- Modify: `src/static_files.rs`

**Interfaces:**
- Consumes: `CspMode` (Task 1), `serve(…, csp)` (Task 2)
- Produces: `fn sw_fuer_modus(daten: Vec<u8>, mode: CspMode) -> Vec<u8>`. Bei `Enforce` gibt sie die Daten unverändert zurück. Bei `ReportOnly` wird an die Revision von `index.html` (`{url:"index.html",revision:"<hex>"}`) die Endung `-csp-bericht` angehängt.

- [ ] **Step 1: Tests schreiben**
  - `sw_scharf_bleibt_bytegleich`: Mit einem Beispiel aus dem echten Format (`…precacheAndRoute([{url:"index.html",revision:"f5b19c0f399178fa1aad88a876fe77d6"},{url:"alarm-sw.js",revision:"1"}])…`) liefert `Enforce` dieselben Bytes zurück.
  - `sw_bericht_aendert_nur_index_revision`: `ReportOnly` liefert genau `revision:"f5b19c0f…6-csp-bericht"` für `index.html`. Die Revision von `alarm-sw.js` bleibt gleich.
  - `sw_revision_steht_im_gebauten_manifest`: Liegt `frontend/dist/sw.js` vor (`CARGO_MANIFEST_DIR`), muss `sw_fuer_modus(…, ReportOnly)` sie ändern. Fehlt die Datei, endet der Test mit `eprintln!` ohne Fehler, weil `dist` nicht in jedem Lauf da ist. Das Beispiel-Format aus den ersten beiden Tests hält den Vertrag fest.
  - `serve_liefert_sw_je_modus` (tokio): `serve("/sw.js", …, ReportOnly)` enthält `-csp-bericht`, sofern das Asset eingebettet ist. Fehlt es, wird der Test übersprungen wie oben.
- [ ] **Step 2:** `cargo test --lib static_files::tests::sw_` → FAIL
- [ ] **Step 3:** `sw_fuer_modus` per Byte-Suche nach `url:"index.html",revision:"` bis zum nächsten `"` umsetzen, ohne Regex-Crate. In `statische_antwort` nur für den Pfad `sw.js` anwenden.
- [ ] **Step 4:** → PASS
- [ ] **Step 5:** Commit `feat(static): Notausgang erneuert den Service Worker (LLH-2234)`

### Task 4: Bericht-Endpunkt `POST /api/csp-reports`

**Files:**
- Create: `src/routes/csp_reports.rs`
- Modify: `src/routes/mod.rs` (`pub mod csp_reports;`), `src/app.rs` (Route neben `/api/health`, Body-Grenze 16 KiB an der Route)
- Modify: `scripts/api-routen-woerter.tsv`: neue Zeile `csp-reports`, `CSP-Berichte`, falls `scripts/check-api-routen.sh` sie verlangt
- Test: Unit-Tests im Modul, `tests/csp_reports.rs` (Router mit `oneshot`)

**Interfaces:**
- Consumes: `extract::PeerIp`, `auth::rate_limit::quelle`, `log_drossel::SAMMEL_ABSTAND`, Bucket-Muster aus `public_api::drossel`
- Produces:
  - `pub async fn receive(PeerIp, HeaderMap, Bytes) -> StatusCode`
  - `fn parse_reports(content_type: &str, body: &[u8]) -> Result<Vec<Verstoss>, StatusCode>`, wobei `Verstoss { direktive: String, quelle: String, disposition: String, seite: Seite }`
  - `fn origin_of(blocked: &str) -> String`
  - `struct Zaehlwerk` mit `fn count(&self, key: &Verstoss, now: Instant) -> Option<u64>` (Some = Zeile fällig, mit Anzahl)

- [ ] **Step 1: Tests schreiben**
  - `parst_report_uri_format`: `application/csp-report` mit `{"csp-report":{"effective-directive":"img-src","blocked-uri":"http://x.invalid/a.png?q=1","disposition":"enforce","document-uri":"https://h/einsaetze/7"}}` ergibt einen Verstoß `img-src`/`http://x.invalid`/`enforce`. Die Dokument-URL steht nirgends im Ergebnis.
  - `parst_reports_json_liste`: `application/reports+json` mit zwei Einträgen. Einer hat `type:"csp-violation"` (`body.effectiveDirective`, `body.blockedURL`), der andere hat `type:"deprecation"` und wird ignoriert.
  - `origin_kuerzt_auf_schema_host_port`: `https://u:pw@karte.example:8443/a/b?einsatz=7` ergibt `https://karte.example:8443`. `inline`, `eval`, `data`, `blob` bleiben als Wort stehen. `data:image/png;base64,…` ergibt `data`. Leer ergibt `-`. Unbekanntes wird auf höchstens 64 Zeichen ohne Pfad gekürzt.
  - `seite_unterscheidet_app_und_heic`: Endet `document-uri`/`documentURL` auf `/bibliotheken/libheif/…`, ist die Seite `heic-decoder`, sonst `app`.
  - `zaehlwerk_erste_sofort_dann_gesammelt`: erste Zählung `Some(1)`. Zweite und dritte Zählung innerhalb von `SAMMEL_ABSTAND` ergeben `None`. Die vierte Zählung nach Ablauf ergibt `Some(3)`.
  - `tabelle_bleibt_bei_256_schluesseln`: 300 verschiedene Schlüssel → Tabellengröße 256, weitere zählen in der Sammelzeile „weitere“.
  - Router (`tests/csp_reports.rs`):
    - `bericht_ohne_anmeldung_ergibt_204`
    - `bericht_falscher_typ_ergibt_415` (`application/json`)
    - `bericht_zu_gross_ergibt_413` (16 KiB + 1)
    - `bericht_kaputtes_json_ergibt_204`
    - `bericht_gedrosselt_ergibt_weiter_204`: 40 Berichte derselben Quelle geben alle 204.
- [ ] **Step 2:** `cargo test --lib csp_reports` und `cargo test --test csp_reports` → FAIL
- [ ] **Step 3:** Umsetzen. Je Quelle `Mutex<HashMap<IpAddr, Bucket>>` (Kapazität 30, 0,5/s; alte Buckets beim Zugriff räumen, höchstens 4096 Quellen). Log: `tracing::warn!(target: "csp", direktive, quelle, disposition, seite, anzahl, "CSP-Verstoß")`. Kein CSRF-Schutz nötig, kein Zustand.
- [ ] **Step 4:** dieselben Kommandos → PASS. Dazu `scripts/check-api-routen.sh` → Exit 0.
- [ ] **Step 5:** Commit `feat(csp): Bericht-Endpunkt POST /api/csp-reports (LLH-2234)`

### Task 5: Direkte Kartenquellen nur mit `https://`

**Files:**
- Modify: `src/routes/karte.rs` (`validiere_online`, `validiere_online_patch`)
- Modify: `frontend/src/karten/OnlineQuellenVerwaltung.tsx` (Warn-Tag)
- Test: Tests in `src/routes/karte.rs` (oder bestehende `tests/karte*.rs`), Vitest `frontend/src/karten/OnlineQuellenVerwaltung.test.tsx` (vorhandene Datei ergänzen oder anlegen)

**Interfaces:**
- Produces: `fn is_https(url: &str) -> bool` in `karte.rs` (getrimmt, Präfix ohne Rücksicht auf Groß- und Kleinschreibung)

- [ ] **Step 1: Tests schreiben**
  - `anlegen_direkt_http_ergibt_422`: Das Anlegen mit `proxy:false` und `http://…` ergibt 422 mit der Meldung aus Spec D5.
  - `anlegen_direkt_https_grossgeschrieben_geht`: `" HTTPS://a.example/{z}/{x}/{y}.png "` geht durch.
  - `anlegen_proxy_http_geht`: Mit `proxy:true` geht `http://…` durch.
  - `patch_name_an_http_bestand_geht`, `patch_aktiv_an_http_bestand_geht`
  - `patch_proxy_false_mit_http_bestand_ergibt_422`, `patch_url_http_ohne_proxy_ergibt_422`
  - Vitest: Eine Quelle mit `proxy:false` und `url:"http://…"` zeigt das Tag „lädt nicht (http)“. Eine https-Quelle oder eine Proxy-Quelle zeigt es nicht.
- [ ] **Step 2:** `cargo test --lib karte` sowie `mise exec -- pnpm -C frontend vitest run src/karten/OnlineQuellenVerwaltung` → FAIL
- [ ] **Step 3:** Umsetzen. Im PATCH gegen den Zustand danach prüfen (`body.url` oder Bestand, `body.proxy` oder Bestand), und nur wenn `url` oder `proxy` im Körper stehen. Das Tag ist ein antd `Tag color="warning"`, der Tooltip trägt den Text aus Spec D5.
- [ ] **Step 4:** → PASS
- [ ] **Step 5:** Commit `feat(karte): direkte Kartenquellen nur mit https (LLH-2234)`

### Task 6: Webcam mit `http://` als Link

**Files:**
- Modify: `frontend/src/pages/lagekarte/FachebenenInspector.tsx` (`WebcamStandbild`; exportieren, falls der Test es braucht)
- Test: `frontend/src/pages/lagekarte/FachebenenInspector.test.tsx` (vorhandene ergänzen oder anlegen)

- [ ] **Step 1: Tests schreiben**
  - `http-Webcam zeigt Link statt Bild`: Bei `bild="http://cam.example/a.jpg"` gibt es kein `img`. Stattdessen steht ein Link „Bild öffnen“ mit `href` gleich der URL, `target="_blank"` und `rel="noopener noreferrer"`, und der Text „Standbild nur über http verfügbar“ ist zu sehen.
  - `https-Webcam zeigt Bild`: Das `img` mit dieser `src` ist vorhanden.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/pages/lagekarte/FachebenenInspector` → FAIL
- [ ] **Step 3:** In `WebcamStandbild` verzweigen, wenn `/^http:\/\//i` zutrifft. Für den Link die vorhandene Textstufe nutzen.
- [ ] **Step 4:** → PASS
- [ ] **Step 5:** Commit `feat(lagekarte): http-Webcam als Link statt Bild (LLH-2234)`

### Task 7: e2e-Prüflauf `csp-prod-bundle.spec.ts`

**Files:**
- Create: `frontend/e2e/csp-prod-bundle.spec.ts`
- Modify: `frontend/playwright.config.ts` (Spec in die Muster für `firefox` und `webkit`)

**Interfaces:**
- Consumes: `anmeldenPerApi` (`e2e/anmelde-kern`), die Helfer aus `e2e/drohne-kern.ts` und `e2e/lageplan-kern.ts`, `LIFELINE_E2E_LAUF` (Backend-Port) wie in `lagekarte-offline-precache.spec.ts`
- Produces: Die Spec selbst. Ihr Ergebnis entscheidet Task 8.

- [ ] **Step 1: Spec schreiben** nach Spec D4:
  - Fehlt `frontend/dist/index.html`, steht dort `throw new Error('frontend/dist fehlt …')`.
  - Der Listener kommt per `addInitScript` in `window.__cspVerstoesse`. Dazu kommt ein Konsolenfilter auf „Content Security Policy“.
  - Gegenprobe Kopf: `content-security-policy` an `/` enthält `script-src 'self'`, einen Report-Only-Kopf gibt es nicht. Gegenprobe Verstoß: genau ein `img-src`-Verstoß für `http://csp-gegenprobe.invalid/x.png`.
  - Die Schritte 1–7 aus D4 laufen je als `test.step`.
  - Die Kartenschritte stehen unter `test.skip(browserName === 'firefox', 'kein WebGL2 headless')`, der Drohnenschritt unter `test.skip(browserName === 'webkit', …)`, falls WebKit unter Linux kein MSE hat (erst messen).
  - Am Ende eine `fetch`-Probe an `/api/csp-reports` (204) und `expect(verstoesse).toEqual([])` je Schritt.
- [ ] **Step 2: Rot gegen alt belegen.** Vor Task 1–2 (per `git stash` oder auf `origin/alpha`) muss die Gegenprobe „Kopf scharf“ scheitern. So sieht die Spec den Unterschied.
- [ ] **Step 3: Lauf.** `cargo build` (Debug, Stand des Branches), `mise exec -- pnpm -C frontend build`, dann `mise exec -- pnpm -C frontend exec playwright test e2e/csp-prod-bundle.spec.ts --trace off` mit allen drei Projekten → PASS. Bei rotem Lauf gilt „Drei Runden, dann der Mensch“.
- [ ] **Step 4:** Commit `test(e2e): CSP-Prüflauf gegen den Prod-Bundle (LLH-2234)`

### Task 8: `worker-src` nach Befund

**Files:**
- Modify: `src/schutzkoepfe.rs`

- [ ] **Step 1:** Aus dem Lauf von Task 7 ablesen, ob ein Worker aus `blob:` kam. Dazu in Chromium kurz `worker-src 'self'` setzen und die Spec erneut fahren.
- [ ] **Step 2:** Ist sie grün, kommt `worker-src 'self'` in `FRONTEND_CSP`, und der Test `volle_policy_ist_vollstaendig` verlangt `worker-src 'self';` ohne `blob:`. Sonst bleibt `blob:`, und der Kommentar nennt den Grund (welcher Worker).
- [ ] **Step 3:** `cargo test --lib schutzkoepfe`, dann die e2e-Spec aus Task 7 → PASS
- [ ] **Step 4:** Commit `fix(schutzkoepfe): worker-src ohne blob (LLH-2234)` oder `docs(schutzkoepfe): …` (nur Kommentar)

### Task 9: ADR, Regeln und Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0127-die-app-csp-gilt-scharf-verstoesse-gehen-gedrosselt-ins-log-ein-schalter-stellt-auf-report-only-zurueck.md`. Die Nummer vorher gegen `origin/alpha` und offene PRs prüfen.
- Modify:
  - `docs/architektur/entscheidungen/ADR-0117-…` (`status: ersetzt`, `ersetzt_durch: ADR-0127`)
  - `src/AGENTS.md` („Backend — Schutzköpfe“ und der Absatz unter „Anhänge“)
  - `docs/architektur/05-bausteinsicht.md` (Zeilen `static_files.rs`/`schutzkoepfe.rs`, neues Modul `routes/csp_reports.rs`)
  - `docs/architektur/08-querschnittliche-konzepte.md` (Absatz CSP)
  - `docs/betrieb/env-registry.md` (neue Zeile `LIFELINE_CSP_NUR_BERICHT`)
  - `docs/anwender/kapitel/karten.md` („Online-Quellen“: Satz zu https bei direkten Quellen)
  - `frontend/src/heic/LIESMICH.md` (Bedingung aus D8a)
  - `docs/superpowers/specs/2026-11-30-mgys1p4b-schutzkoepfe-design.md` bleibt unverändert (Herleitung)

- [ ] **Step 1:** ADR-0127 nach `VORLAGE.md` schreiben (höchstens 80 Zeilen). `ersetzt: ADR-0117`, `gilt_fuer` wie ADR-0117 plus `src/routes/csp_reports.rs`, `src/routes/karte.rs` und `frontend/e2e/csp-prod-bundle.spec.ts`. Die Regeln aus Spec D8. `## Prüfung`:
  - `verlange 'pub const FRONTEND_CSP: &str' 'src/schutzkoepfe.rs'`
  - `verlange "report-uri /api/csp-reports" 'src/schutzkoepfe.rs'`
  - `verbiete 'FRONTEND_CSP_REPORT_ONLY' 'src/**/*.rs'`
  - `verlange 'csp_nur_bericht' 'src/config.rs'`
  - `verlange 'sw_fuer_modus' 'src/static_files.rs'`
  - `verbiete '<script>' 'frontend/index.html'`
  - die Rahmenschutz-, Referrer- und `no-store`-Zeilen aus ADR-0117
- [ ] **Step 2:** Die übrigen Dateien nachziehen. Mit `grep -rn "FRONTEND_CSP_REPORT_ONLY\|ADR-0117" --include=*.md --include=*.rs --include=*.ts .` (ohne `node_modules`, `target`) die Verweise finden. Was die gültige Regel nennt, zeigt danach auf ADR-0127; Herleitungen bleiben.
- [ ] **Step 3:** `./scripts/check-all.sh --nur schnell` → grün (Architekturdoku, ADR-Prüfungen, ADR-Nummern, API-Routen, Formatierung)
- [ ] **Step 4:** Commit `docs: ADR-0127 ersetzt ADR-0117, Regeln und Doku nachgezogen (LLH-2234)`

### Task 10: Abschluss

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün. Das Ergebnis kommt in den PR unter „Geprüft“.
- [ ] **Step 2:** Review nach Ermessen: Anlass ist eine Eingabe von außen (öffentlicher Endpunkt) und Backend und Frontend zugleich. Ein Agent mit `dev-zunder-ausfuehren/references/review-pruefliste.md`. Befunde prüfen und beheben.
- [ ] **Step 3:** Bilder der Änderung: das Warn-Tag in „Online-Quellen“ und der Webcam-Link (Wegwerf-Spec unter `frontend/e2e/doku-bilder/zz-zkxw12xz.bilder.ts`).
- [ ] **Step 4:** PR gegen `alpha` mit der Geräte-Prüfliste aus Spec D9.
