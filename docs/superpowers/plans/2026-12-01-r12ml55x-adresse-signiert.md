# Adresse der Standardkopplung signiert binden — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Standardcode gilt nur für die Adresse, die die ausstellende Instanz beim Ausstellen nennt; die einlösende Seite koppelt nur, wenn die signierte Einlöse-Antwort genau die benutzte Adresse nennt.

**Architecture:** Neue Spalte `instanz_kopplungscode.adresse`; `POST /api/admin/instance/codes` verlangt sie für `standard`. `POST /api/instance/pair` weist eine abweichende Hinweis-Adresse der Anfrage vor dem Verbrauch mit 422 ab und nennt die gebundene Adresse in der signierten `KoppelnAntwort`. `send_einloesen_mit` vergleicht sie mit der benutzten. Oberfläche: Dialog mit vorbelegter Adresse vor dem Ausstellen.

**Tech Stack:** Rust (axum, sqlx/SQLite, reqwest), React/TypeScript (antd, TanStack Query), Vitest, Rust-Integrationstests.

**Spec:** `docs/superpowers/specs/2026-12-01-r12ml55x-adresse-signiert-design.md`

## Global Constraints

- Statuscodes nach `src/AGENTS.md`, „Statuscode-Konvention“: fehlende/leere/ungültige Adresse beim Ausstellen **400** (`AppError::Validation`); abweichende Adresse und Gegenstelle ohne Adresse **422** (`AppError::UnprocessableEntity`); Proxy-Fall (signierte Adresse ≠ benutzte) **502** über `nicht_vertrauenswuerdig`.
- Normalisieren immer mit `melden::normalize_adresse` (beide Seiten, auch die empfangene Adresse).
- Wire-Felder additiv, alle `adresse` (deutsch wie die Nachbarfelder), optional mit `#[serde(default, skip_serializing_if = "Option::is_none")]` auf `KoppelnAnfrage`/`KoppelnAntwort`. Kein `PROTOKOLL`-Sprung, nichts am Transkript.
- Art `vor_ort`: keine Adresse speichern, keine in der Antwort, keine Prüfung.
- Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“ (Fachbegriff deutsch, Technik englisch); Prosa, Kommentare, Testnamen deutsch.
- Nach der DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Vor jeder Datei die `AGENTS.md` auf dem Pfad lesen und `scripts/adr-fuer.sh <pfad>` aufrufen (ADR-0029, ADR-0034, ADR-0123 gelten).
- Commits deutsch, Body mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/r12ml55xyknflfp2vc9vmz9x`.

## Review Focus

1. Schreibweisen derselben Adresse (`https://Hub.Example.org:443/` gegen `https://hub.example.org`) müssen als gleich gelten → Test in Task 1 (Ausstellen normalisiert) und Task 2 (Vergleich normalisiert die empfangene Adresse).
2. Zweiter Versuch mit `nur_vor_ort` (Zertifikat passt nicht zur eingetippten IP) muss den Adresstext zeigen, nicht den Zertifikatstext → Test in Task 2 über `koppeln_roh` mit `nur_vor_ort: true`.
3. Unlesbare Hinweis-Adresse in der Anfrage → 422, Code bleibt offen → Test in Task 2.
4. Code „vor Ort“ mit mitgeschickter Adresse im Body → Adresse wird ignoriert, Kopplung vor Ort unverändert → Test in Task 1.
5. Eine 422 der Gegenstelle darf beim Einlösenden nicht als „nicht erreichbar“ (502) ankommen → Test in Task 2 (Text der Gegenstelle kommt an).

---

### Task 1: Code mit Adresse ausstellen

**Files:**
- Create: `migrations/0406_instanz_kopplungscode_adresse.sql` (Nummer: nächste freie über `origin/alpha`, `scripts/check-migrationen.sh`)
- Modify: `src/instanz/repo.rs` (`code_ausstellen`, `OffenerCode`, `find_offener_code`)
- Modify: `src/routes/instanz.rs` (`CodeAusstellenBody`, `KopplungscodeAntwort`, `code_ausstellen`)
- Modify: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts` (generiert)
- Modify (Testhelfer, Standardcodes bekommen die Einlöse-Adresse): `tests/instanz_hilfen/mod.rs`, `tests/instanz_kopplung.rs` (`code`, Zeilen ~209/223/327/456/522/2067), `tests/instanz_fuehrung.rs`, `tests/instanz_mitarbeit_nachtrag.rs`, `tests/instanz_spiegel.rs`, `tests/instanz_vor_ort.rs` (nur Standardcodes), `tests/ortung_spiegel.rs`
- Test: `tests/instanz_kopplung.rs`

**Interfaces:**
- Produces: `repo::code_ausstellen(pool, org_id, ableitung, von, laeuft_ab_at, art, adresse: Option<&str>)`; `OffenerCode.adresse: Option<String>`; `CodeAusstellenBody.adresse: Option<String>`; `KopplungscodeAntwort.adresse: Option<String>`; Testhelfer `code(hub: &Instanz, adresse: &str) -> String` in `tests/instanz_kopplung.rs`.

- [ ] **Step 1: Tests schreiben** in `tests/instanz_kopplung.rs`:
  - `standardcode_ohne_adresse_ist_400`: POST ohne Body → 400; Body `{"adresse": ""}` → 400.
  - `standardcode_mit_ungueltiger_adresse_ist_400`: `{"adresse": "ftp://x"}` → 400.
  - `standardcode_bindet_die_normalisierte_adresse`: `{"adresse": "https://Hub.Example.org:443/"}` → 201, `v["adresse"] == "https://hub.example.org"`; Spalte `adresse` in `instanz_kopplungscode` gleich.
  - `code_vor_ort_ignoriert_die_adresse` (in `tests/instanz_vor_ort.rs`): `{"art":"vor_ort","adresse":"https://x.example"}` → 201, `v["adresse"]` ist `null`/fehlt, Spalte NULL.
- [ ] **Step 2:** `cargo test --test instanz_kopplung standardcode_` → FAIL (heute 201 ohne Body).
- [ ] **Step 3:** Migration `ALTER TABLE instanz_kopplungscode ADD COLUMN adresse TEXT;` mit Kommentarzeile. `code_ausstellen` (Route): bei `standard` `body.adresse` Pflicht (fehlt/leer → `Validation("Bitte die Adresse angeben, unter der die andere Instanz diese erreicht.")`), sonst `melden::normalize_adresse`; bei `vor_ort` `None`. Repo speichert, `find_offener_code` liest sie. Antwort trägt sie.
- [ ] **Step 4:** Alle Testhelfer, die einen Standardcode ausstellen, schicken `{"adresse": <Adresse, über die der Test einlöst>}` — meist `hub.adresse`; bei `umgelenkt` bzw. Proxy `mitte` genau diese Adresse (Proxy vor dem Code anlegen). `cargo test --test instanz_kopplung --test instanz_vor_ort` grün; die übrigen Testdateien kompilieren (`cargo test --no-run`).
- [ ] **Step 5:** `scripts/check-typ-codegen.sh`, generierte Dateien übernehmen.
- [ ] **Step 6: Commit** `feat: Kopplungscode bindet die Adresse der ausstellenden Instanz (LLH-2233)`.

### Task 2: Adresse beim Einlösen prüfen und signiert nennen

**Files:**
- Modify: `src/routes/instanz.rs` (`KoppelnAnfrage`, `KoppelnAntwort`, `check_art`, `check_koppeln`, `send_einloesen_mit`)
- Test: `tests/instanz_kopplung.rs`, Einheitstests in `src/routes/instanz.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `OffenerCode.adresse` (Task 1), Helfer `code(hub, adresse)`.
- Produces: `KoppelnAnfrage.adresse: Option<String>`, `KoppelnAntwort.adresse: Option<String>`; `fn check_adresse_antwort(antwort: Option<&str>, benutzt: &str) -> Result<(), AdresseFehler>` (reine Funktion; `AdresseFehler` = `Fehlt` | `Abweichend(String)`), von `send_einloesen_mit` nur bei Art `standard` aufgerufen; Proxy-Helfer `mitte(ziel: String, eingriff: Eingriff) -> String` mit `enum Eingriff { AnfrageSchluessel, AntwortSchluessel, Durchreichen, AnfrageAdresse(String) }`.

- [ ] **Step 1: Tests schreiben:**
  - Einheit `adresse_der_antwort`: `check_adresse_antwort(Some("https://hub.example.org"), "https://hub.example.org")` → Ok; `Some("https://HUB.example.org/")` → Ok; `Some("https://mitte.example")` → `Abweichend("https://mitte.example")`; `None` → `Fehlt`.
  - `einloesen_ueber_fremde_adresse_ist_422_und_verbraucht_den_code_nicht`: Code an `hub.adresse`, Proxy `mitte(…, Durchreichen)`, einlösen über Proxy → 422, `error` enthält `hub.adresse`; danach über `hub.adresse` mit demselben Code → 201.
  - `proxy_der_den_hinweis_umschreibt_faellt_beim_einloesenden_auf`: Code an `hub.adresse`, `mitte(…, AnfrageAdresse(hub.adresse))`, einlösen über Proxy → 502, `error` enthält „nennt sich erreichbar unter“ und `hub.adresse`; ELW hat keine Kopplung.
  - `zweiter_versuch_nur_vor_ort_nennt_die_adresse` (Review Focus 2/3): `koppeln_roh` um optionale Felder `adresse`, `nur_vor_ort` erweitern; Standardcode an `hub.adresse`, roh mit `adresse: "https://andere.example"`, `nur_vor_ort: true` → 422; mit `adresse: "kein url"` → 422; danach Code noch offen (`eingeloest_at IS NULL`).
  - `angreifer_in_der_mitte_faellt_auf` auf `Eingriff` umstellen, Code an die Proxy-Adresse gebunden; Erwartungen unverändert (422 bzw. 502 „Prüfwert“).
  - Gegenstelle ohne `adresse` (älterer Stand): über die Einheit abgedeckt (`Fehlt` → in `send_einloesen_mit` 422 mit Text aus Spec); kein Netztest (Signatur deckt das Feld).
- [ ] **Step 2:** `cargo test --test instanz_kopplung` und `cargo test --lib routes::instanz` → FAIL.
- [ ] **Step 3:** Implementieren:
  - `KoppelnAnfrage.adresse` (einlösend: `Some(adresse)`), `KoppelnAntwort.adresse` (ausstellend: `code.adresse` bei `standard`, sonst `None`; über das Tupel aus `write_retry!` herausreichen).
  - In `check_art` nach Art- und Org-Platz-Prüfung, vor `nur_vor_ort`: `if let (Some(gebunden), Some(hinweis)) = (&code.adresse, &a.adresse)`, `normalize_adresse(hinweis).ok().as_deref() != Some(gebunden)` → `Ok(Some(AppError::UnprocessableEntity(format!("Dieser Code gilt für die Adresse {gebunden}, eingelöst wurde über {hinweis}. Bitte mit der Adresse aus dem Code-Dialog einlösen."))))`.
  - `send_einloesen_mit`: Status 422 → `AppError::UnprocessableEntity(meldung())` (vor dem `s =>`-Zweig). Im Zweig `Some(Standard) if !nur_vor_ort` `check_adresse_antwort(a.adresse.as_deref(), adresse)`; `Abweichend(x)` → `nicht_vertrauenswuerdig`-Muster mit eigenem Text: „Die andere Instanz nennt sich erreichbar unter {x}, eingelöst wurde über {adresse}. Steht zwischen den Instanzen etwas, das die Verbindung umleitet? Der Code ist verbraucht: einen neuen ausstellen und über {x} einlösen.“ (502, `tracing::warn!`); `Fehlt` → `UnprocessableEntity("Die andere Instanz bestätigt ihre Adresse nicht; vermutlich hat sie einen älteren Softwarestand. Der Code ist verbraucht: die andere Instanz aktualisieren und einen neuen Code ausstellen.")`.
- [ ] **Step 4:** `cargo test --test instanz_kopplung --test instanz_vor_ort --lib routes::instanz` → PASS; dann `cargo test --test instanz_fuehrung --test instanz_spiegel --test instanz_mitarbeit_nachtrag --test ortung_spiegel` → PASS.
- [ ] **Step 5: Commit** `feat: Einlösen prüft die signierte Adresse der Gegenstelle (LLH-2233)`.

### Task 3: Oberfläche — Adresse vor dem Ausstellen

**Files:**
- Modify: `frontend/src/api/instanz.ts` (`issueKopplungscode`)
- Modify: `frontend/src/instanz/InstanzkopplungSeite.tsx`
- Modify: `frontend/src/instanz/instanzText.ts` (Texte, falls die Seite sie dort hält)
- Test: `frontend/src/instanz/InstanzkopplungSeite.test.tsx`

**Interfaces:**
- Consumes: `KopplungscodeAntwort.adresse` (generiert, Task 1).
- Produces: `issueKopplungscode(eingabe: { art: 'standard'; adresse: string } | { art: 'vor_ort' }): Promise<KopplungscodeAntwort>` — Body `{ adresse }` bzw. `{ art: 'vor_ort' }`.

- [ ] **Step 1: Tests anpassen/schreiben:**
  - „Code ausstellen zeigt den Code einmal“: Klick öffnet Dialog „Kopplungscode ausstellen“, Feld „Adresse dieser Instanz“ hat Wert `window.location.origin`; Absenden → Request-Body `{ adresse: window.location.origin }`; Code-Dialog zeigt `adresse` aus der Antwort (Testantwort mit `https://hub.example.org`, Text sichtbar).
  - „Code vor Ort“ schickt `{ art: 'vor_ort' }` ohne Dialog (bestehender Test bei Zeile ~435 prüfen/anpassen).
  - Leeres Feld → Pflichtfehler, kein Request.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/instanz/InstanzkopplungSeite.test.tsx` → FAIL.
- [ ] **Step 3:** Implementieren: Mutation-Variablen = Eingabe-Objekt (Ladezustände über `variables?.art`); Knopf „Code ausstellen“ öffnet `ErfassungsModal<{ adresse: string }>` (Titel „Kopplungscode ausstellen“, `Feld` „Adresse dieser Instanz“, `pflicht`, Hilfetext „Unter dieser Adresse löst die andere Instanz den Code ein. Ein Einlösen über eine andere Adresse scheitert.“, Startwert `window.location.origin`, Fehler mit `SpeicherFehler`); Erfolg schließt ihn und öffnet den Code-Dialog. Code-Dialog zeigt `neuerCode.adresse ?? window.location.origin`. Muster wie der Dialog „Code einlösen“ derselben Seite.
- [ ] **Step 4:** Vitest-Datei grün; `mise exec -- pnpm -C frontend exec tsc --noEmit -p .` grün; Lint und Prettier der Datei.
- [ ] **Step 5: Commit** `feat: Adresse im Dialog vor dem Ausstellen eines Kopplungscodes (LLH-2233)`.

### Task 4: ADR, Regeln, Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0125-eine-standardkopplung-entsteht-nur-ueber-die-adresse-die-die-gegenstelle-signiert-nennt.md` (Nummer prüfen: `git fetch origin alpha`, `scripts/check-adr-nummern.sh`)
- Modify: `docs/architektur/entscheidungen/ADR-0123-…md` (nur der Verweis „offen (LLH-2233)“ → neue ADR; Konsequenzen-Text, nicht Regeln/Prüfung)
- Modify: `src/AGENTS.md`, „Instanzkopplung“ (eine Zeile mit Verweis auf die ADR)
- Modify: `docs/anwender/kapitel/instanzkopplung.md` (Ausstellen mit Adresse, neue Fehlertexte); Bild nach `docs/anwender/AGENTS.md`, falls der Code-Dialog abgebildet ist
- Modify: `docs/architektur/06-laufzeitsicht.md`, falls dort das Einlösen beschrieben ist

- [ ] **Step 1:** ADR nach `VORLAGE.md`, `status: akzeptiert`, `gilt_fuer` die Dateien aus Task 1–3, `herleitung` Spec; Regeln aus Spec „Regeln und Doku“; Prüfung z. B. `verlange 'fn check_adresse_antwort' src/routes/instanz.rs`, `verlange 'Dieser Code gilt für die Adresse' src/routes/instanz.rs`, `verlange 'ADD COLUMN adresse' 'migrations/*.sql'`, `verbiete 'issueKopplungscode\(false\)' 'frontend/src/**/*.tsx'`. Unter 80 Zeilen.
- [ ] **Step 2:** `scripts/check-adrs.sh` bzw. der ADR-Schritt aus `scripts/check-all.sh` grün (Name im Skriptkopf); Doku-Wächter für `docs/anwender` grün.
- [ ] **Step 3: Commit** `docs: ADR-0125 und Doku zur signierten Adresse der Standardkopplung (LLH-2233)`.

### Task 5: Prüfen

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün (ein Aufruf; Ergebnis in den PR unter „Geprüft“).
- [ ] **Step 2:** Skill `verify` für `/admin/instanzkopplung` (Dialog sichtbar, Code-Dialog mit Adresse) und Bilder der Änderung.
