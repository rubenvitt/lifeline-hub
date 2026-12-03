# Herkunftsprüfung für Browseranfragen (LLH-2190) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Server lehnt schreibende Browseranfragen fremder oder benachbarter Seiten und eingebettete Abrufe von GET-Routen mit Wirkung mit 403 ab, ohne einen heutigen Client zu brechen.

**Architecture:** Eine Tower-Schicht `origin_check` in `src/app.rs` prüft schreibende Methoden (Fetch Metadata, Rückfall `Origin` gegen `Host`). GET-Routen mit Wirkung ziehen den vorhandenen Extractor `SameOriginRequest` (`src/extract.rs`), der zusätzlich `Sec-Fetch-Dest` prüft; Personen-/UHS-Anhänge prüfen bei bereinigter Fassung nur die Site.

**Tech Stack:** Rust, axum, tower, sqlx/SQLite; Integrationstests in Bündeln unter `tests/`.

**Spec:** `docs/superpowers/specs/2026-11-30-d5bnd6rj-herkunftspruefung-design.md` (freigegeben 02.12.2026)

## Global Constraints

- Schicht-Meldung wörtlich: „Anfrage einer fremden Seite abgelehnt.“ über `AppError::ForbiddenMit`.
- `SameOriginRequest` behält seine heutige Meldung.
- Durch: `Sec-Fetch-Site` ∈ {`same-origin`, `none`}; `Sec-Fetch-Dest` ∈ {`empty`, `document`}; Anfrage ohne `Sec-Fetch-Site` und ohne `Origin`.
- `Origin`-Rückfall vergleicht nur Host und Port mit dem `Host`-Kopf, nie das Schema; `Origin: null` und unlesbar → 403.
- Sichere Methoden (GET, HEAD, OPTIONS) prüft die Schicht nicht.
- Logzeile nur als Sammelzeile (`src/log_drossel.rs`), WARN nur bei fälliger Zeile, ohne Wert aus der Anfrage.
- ADR-0141 (Nummer vom Koordinator zugeteilt, vor dem Push gegen alpha prüfen).
- Integrationstests nur als Modul eines vorhandenen Bündels (`src/AGENTS.md`, „Integrationstests in Bündeln“), kein neues `[[test]]`.
- Keine Änderung an Frontend, Hüllen, Helfer-Apps.

## Review Focus

1. Vite-Proxy (`changeOrigin: true`): Browser schickt `Sec-Fetch-Site: same-origin` und ein `Origin`, das nicht zu `Host` passt → muss durchlaufen (Site hat Vorrang vor Origin). Test in Task 1.
2. Spiegel-Antragsschicht: Eine abgelehnte Fremdanfrage darf keinen Antrag verbuchen → Schicht liegt außerhalb von `spiegel::antrag::schicht`. Test in Task 1 (Antrag-Tabelle bleibt leer) nur, wenn ein Test-Setup mit Spiegel billig ist; sonst Prüfung über den Platz im Stapel im Review.
3. Helfer-Apps senden Cookie ohne Browser-Köpfe → `POST /api/auth/logout` mit Cookie, ohne Köpfe läuft. Test in Task 1.
4. `<a download>` der eigenen Oberfläche (Einsatzakte-ZIP, `fassung=original`) kommt mit `Dest: empty` oder `document` → läuft. Test in Task 3.
5. Großschreibung/Leerzeichen in Kopfwerten (`Same-Origin`): Browser senden klein; alles andere ist 403. Keine Normalisierung, Test nicht nötig.

---

### Task 1: Schicht für schreibende Methoden

**Files:**
- Create: `src/origin_check.rs`
- Modify: `src/lib.rs` (Modul anmelden), `src/app.rs` (Schicht zwischen `api_no_store` und `TraceLayer`, um Z. 3238–3247)
- Create: `tests/herkunft.rs`, eingehängt in `tests/buendel_plattform/main.rs` (`#[path = "../herkunft.rs"] mod herkunft;`)

**Interfaces:**
- Produces: `pub fn schreibanfrage_erlaubt(headers: &HeaderMap) -> bool` und `pub async fn origin_check(req: Request, next: Next) -> Response` (für `axum::middleware::from_fn`) in `src/origin_check.rs`; `pub fn origin_passt(origin: &HeaderValue, host: &HeaderValue) -> bool`.

- [x] **Step 1: Unit-Tests für `schreibanfrage_erlaubt`** in `src/origin_check.rs`: `same-origin`, `none` → true; `same-site`, `cross-site`, `irgendwas` → false; nur `Origin: http://hub.local:8080` mit `Host: hub.local:8080` → true; `Origin: https://hub.local:8080` mit gleichem Host → true (Schema egal); `Origin: http://hub.local:8081` → false; `Origin: null` → false; `Origin: %%%` → false; keiner der Köpfe → true; `Sec-Fetch-Site: same-origin` mit fremdem `Origin` → true.
- [x] **Step 2: Integrationstests** `tests/herkunft.rs` über `common::test_state`/`build_router` und `common::login_cookie`:
  - `schreibend_same_site_ergibt_403_und_wirkt_nicht`: Admin-Cookie, `POST /api/users/{id}/deactivate` mit `Sec-Fetch-Site: same-site` → 403, Body `{"error":"Anfrage einer fremden Seite abgelehnt."}`, Konto bleibt aktiv. Dasselbe mit `cross-site`.
  - `schreibend_fremder_origin_und_null_ergeben_403`.
  - `schreibend_same_origin_none_passender_origin_und_ohne_koepfe_laufen` (je eine harmlose POST-Route, Status ≠ 403).
  - `login_csrf_same_site_ergibt_403`: `POST /api/auth/login` mit `same-site` → 403.
  - `helfer_logout_ohne_koepfe_laeuft`, `ios_push_unregister_ohne_koepfe_laeuft`, `csp_report_same_origin_laeuft`, `oidc_callback_cross_site_nicht_betroffen` (Status ≠ 403 durch die Schicht; Meldung nicht die der Schicht).
  - `vite_proxy_same_origin_mit_fremdem_origin_laeuft`.
- [x] **Step 3: Tests rot sehen:** `cargo test --lib origin_check` und `cargo test --test buendel_plattform herkunft::` → FAIL (Modul/Verhalten fehlt).
- [x] **Step 4: Umsetzen.** Schicht mit `axum::middleware::from_fn(origin_check)`, nur für `Method::POST|PUT|PATCH|DELETE`; bei Ablehnung `AppError::ForbiddenMit("Anfrage einer fremden Seite abgelehnt.".into()).into_response()`. Logzeile: Die Schicht läuft vor dem Routing, ein `MatchedPath` fehlt dort; deshalb eine einfache `static ABGELEHNT: Sammelzeile = Sammelzeile::neu();` (kein Pfad aus der Anfrage als Schlüssel; weicht damit bewusst von „je Routenmuster“ im Spec ab), `tracing::warn!(anzahl, seit_s, "Schreibanfragen fremder Seiten abgelehnt")` nur bei `Some(Faellig)`, sonst `tracing::debug!`.
- [x] **Step 5: Tests grün:** dieselben Befehle → PASS. Danach `cargo test --test buendel_plattform` (ganzes Bündel, weil die Schicht alle Routen trifft) und `cargo test --test buendel_zugang` → PASS.
- [x] **Step 6: Commit** `feat(sicherheit): Schreibanfragen fremder Seiten vor dem Routing abweisen (LLH-2190)`.

### Task 2: `SameOriginRequest` prüft `Sec-Fetch-Dest`, Variante nur Site

**Files:**
- Modify: `src/extract.rs:51-79` und Unit-Tests ab ~Z. 555

**Interfaces:**
- Consumes: nichts aus Task 1.
- Produces: `SameOriginRequest` (prüft Site **und** Dest); `pub fn pruefe_herkunft(headers: &HeaderMap, ziel_pruefen: bool) -> Result<(), AppError>` in `src/extract.rs`, die der Extractor mit `true` aufruft und Task 3 für die Variante „nur Site“ mit `false`.

- [x] **Step 1: Unit-Tests** neben `anfrage_ohne_sec_fetch_site_geht_durch`: `Dest: image` → Err; `Dest: script` → Err; `Dest: empty` und `document` → Ok; nur Dest ohne Site, Dest `empty` → Ok; `pruefe_herkunft(.., false)` mit `Site: same-origin, Dest: image` → Ok, mit `Site: same-site` → Err.
- [x] **Step 2:** `cargo test --lib extract::tests` → neue Tests FAIL.
- [x] **Step 3: Umsetzen**, Doc-Kommentar anpassen (Verweis „LLH-2190 übernimmt“ statt „kann übernehmen“).
- [x] **Step 4:** `cargo test --lib extract::tests` und `cargo test --test buendel_plattform backup::` → PASS.
- [x] **Step 5: Commit** `feat(sicherheit): SameOriginRequest prüft auch Sec-Fetch-Dest (LLH-2190)`.

### Task 3: GET-Routen mit Wirkung markieren

**Files (Handler, Zeilen Stand alpha cde18aae):**
- `src/routes/einsatz_person.rs:2187` (export), `:2232` (print), `:1241` (detail), `:1255` (Einzeldruck)
- `src/routes/betreuung_registrierung.rs:285` (Registrierliste)
- `src/routes/einsatzakte.rs:50` (attachments.zip)
- `src/routes/aufbewahrung.rs:345` (Archiv)
- `src/routes/{anhang.rs:99,dokument.rs:167,etb.rs:348,tier_anhang.rs:85,schaden_anhang.rs:83}` (nur bei `original`)
- `src/routes/{person_anhang.rs:88,uhs_anhang.rs:95}` (bei `original` Site+Dest, sonst nur Site)
- Tests: neue Fälle in `tests/einsatz_person.rs`, `tests/person_anhang.rs`, `tests/anhang.rs` (bestehende Bündel)

**Interfaces:**
- Consumes: `SameOriginRequest` und `pruefe_herkunft(&HeaderMap, bool)` aus Task 2.

- [x] **Step 1: Tests:**
  - `personen_export_als_bild_ergibt_403_ohne_audit` (`Dest: image` → 403, Zugriffsprotokoll unverändert gezählt).
  - `personen_export_aus_oberflaeche_und_ohne_koepfe_laeuft` (`Dest: empty, Site: same-origin` → 200; keine Köpfe → 200).
  - `anhang_original_als_bild_ergibt_403_bereinigt_als_bild_laeuft` (kein ETB-Vermerk bei 403).
  - `anhang_original_per_download_laeuft` (`Dest: document`, `Site: same-origin` → 200).
  - `personen_anhang_bereinigt_same_site_ergibt_403_ohne_audit`, `personen_anhang_bereinigt_als_bild_same_origin_laeuft`.
- [x] **Step 2:** gezielt laufen lassen (`cargo test --test <bündel> <modul>::<test>`) → FAIL.
- [x] **Step 3: Umsetzen:** `_herkunft: SameOriginRequest` als Extractor an den Routen ohne Fassung; bei Fassungs-Routen nach dem Lesen der Fassung `pruefe_herkunft(&headers, fassung_ist_original)?` vor jedem Schreiben (für `anhang`, `dokument`, `etb`, `tier`, `schaden` nur wenn `original`). Die Prüfung steht vor `original_freigeben` und vor `audit_repo`.
- [x] **Step 4:** Tests PASS; danach die berührten Bündel ganz (`buendel_personen`, `buendel_einsatz`, `buendel_kommunikation`, `buendel_plattform`).
- [x] **Step 5: Commit** `feat(sicherheit): GET-Routen mit Wirkung nur aus der eigenen Oberfläche (LLH-2190)`.

### Task 4: Regel, ADR, Architektur

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0141-schreibende-browseranfragen-fremder-seiten-und-eingebettete-abrufe-mit-wirkung-enden-mit-403.md` (Aufbau wie ADR-0116: Frontmatter, Regeln MUST, Prüfung, Kontext, Konsequenzen; `herleitung` = Spec)
- Modify: ADR-0116 (Satz „sichert LLH-2190 …“ → Verweis auf ADR-0141), `src/AGENTS.md` (neuer Abschnitt „Backend — Herkunftsprüfung (LLH-2190)“ nach „Backend — Schutzköpfe“), `docs/architektur/05-bausteinsicht.md` (Modul `origin_check`), `06-laufzeitsicht.md` (Anmeldeablauf ein Satz), `08-querschnittliche-konzepte.md` (8.16 Verweis), `11-risiken-und-technische-schulden.md` (AUTH-03, falls geführt)

- [x] **Step 1:** ADR-Prüfung: `verlange 'origin_check' 'src/app.rs'` und je Handler-Datei aus Task 3 `verlange 'SameOriginRequest\|pruefe_herkunft' '<datei>'`.
- [x] **Step 2:** ADR- und Doku-Wächter laufen lassen: `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ADR-Prüfungen, Spec-/AGENTS-Wächter, `cargo fmt`, `clippy`).
- [x] **Step 3: Commit** `docs: ADR-0141 Herkunftsprüfung, Regel in src/AGENTS.md (LLH-2190)`.

### Task 5: Probelauf und Nachweis

- [ ] **Step 1:** Skill `verify` (Backend mit Demodaten + Vite): Anmelden, einen ETB-Eintrag schreiben, Einsatzakte-ZIP oder Personen-Export laden, eine Anhang-Vorschau sehen; keine Konsolenfehler, kein 403.
- [ ] **Step 2:** Nachweisbild: Terminal-/Seitenaufnahme mit `curl -X POST … -H 'Sec-Fetch-Site: same-site'` → 403 und der weiter schreibenden Oberfläche; ablegen unter `/mnt/project-files/LLH-2190/`.
