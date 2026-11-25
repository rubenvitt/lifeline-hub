# LAN-Freigabe für Fremdebenen je Instanz — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Org-Schalter `fremdebenen_lan_erlaubt` ist auf jeder Instanz lokal setzbar, auch wenn der Hub die Org-Einstellungen liefert, und wird nie verteilt.

**Architecture:** Die Spalte bleibt in `org_einstellungen`. Ein neuer Schutz-Trigger bricht nur bei Änderung verteilter Spalten ab; ein eigener Schreibweg `PUT /api/org-settings/foreign-layers/lan` setzt nur den Schalter samt Admin-Spur. Das Frontend bekommt dafür ein eigenes Formular.

**Tech Stack:** Rust/axum/sqlx (SQLite), React/antd, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-25-tp87hv3e-fremdebenen-lan-elw-design.md`

## Global Constraints

- Route `PUT /api/org-settings/foreign-layers/lan`, Body `{ "allowed": bool }`, nur `AdminUser`; Antwort wie `GET /api/org-settings`.
- Neue Migration `migrations/0385_org_einstellungen_schutz_lokal.sql` (größer als jede auf `origin/alpha`; vor dem PR `scripts/check-migrationen.sh`).
- Admin-Spur: `AdminAktion::FremdebenenLanErlaubt` / `FremdebenenLanEntzogen`, `Ziel::Org("fremdebenen_lan")`, nur bei echtem Wechsel.
- Lokale Spalten von `org_einstellungen`: `fremdebenen_lan_erlaubt`, `ortung_bestaetigt_von`, `geaendert_at`, `geaendert_von`.
- Hilfetext ergänzt um „Gilt nur für diese Instanz.“
- Prosa deutsch, Bezeichner nach `AGENTS.md` „Bezeichner-Sprache“.

## Review Focus

1. ELW ohne Zeile `org_einstellungen` (Hub hat nie gespeichert): neue Route legt die Zeile an, spätere Übernahme vom Hub überschreibt den Schalter nicht → Test in Task 3.
2. Allgemeiner PUT auf dem ELW mit unveränderten verteilten Werten läuft jetzt durch statt 409 — gewollt; mit geänderten Werten weiter 409 → Test in Task 3.
3. Zwei Admins schalten gleichzeitig: Spur folgt dem echten Wechsel (`BEGIN IMMEDIATE`) → bestehender Ansatz, Test „gleicher Wert schreibt keine Spur“ in Task 2.
4. Älterer Client sendet `fremdebenen_lan_erlaubt` im allgemeinen PUT: wird ignoriert, Wert bleibt → Test in Task 2.
5. Neue Spalte an `org_einstellungen` ohne Einordnung → Wächter in Task 1.

---

### Task 1: Schutz-Trigger lässt lokale Spalten durch, Wächter

**Files:**
- Create: `migrations/0385_org_einstellungen_schutz_lokal.sql`
- Modify: `src/instanz/stammdaten/art.rs` (Konstante + Test)

**Interfaces:**
- Produces: `pub const ORG_EINSTELLUNGEN_LOKAL: &[&str]` in `art.rs`.

- [x] **Step 1: Tests schreiben** in `art.rs` `mod tests`:
  - `jede_spalte_der_org_einstellungen_ist_verteilt_oder_lokal`: `pragma_table_info('org_einstellungen')` ohne `org_id` = Vereinigung von `beschreibung(OrgEinstellungen).spalten` und `ORG_EINSTELLUNGEN_LOKAL`, disjunkt.
  - `schutz_der_org_einstellungen_vergleicht_jede_verteilte_spalte`: SQL aus `sqlite_master` für `org_einstellungen_schutz_u` enthält für jede verteilte Spalte `OLD.<s> IS NOT NEW.<s>` und für keine lokale.
  - `lokale_spalte_ist_auch_vom_hub_schreibbar`: Pool, Zeile org 1, Herkunft-Zeile (`instanz_kopplung_org` + `stammdaten_herkunft` art `org_einstellungen`, Schlüssel `''`), `UPDATE … SET fremdebenen_lan_erlaubt = 1` gelingt, `UPDATE … SET zeitzone = 'UTC'` scheitert mit `stammdaten_vom_hub`.
- [x] **Step 2:** `cargo test --lib instanz::stammdaten::art` → FAIL (Konstante fehlt). Abweichung: der erste (kalte) Build lief erst nach Anlage der Migration fertig, rot wurde stattdessen per Mutationsprobe belegt (Trigger ohne Spaltenbedingung → `lan_schalter_fuer_fremdebenen_gilt_nur_am_elw` FAILED).
- [x] **Step 3:** Konstante anlegen; Migration: `DROP TRIGGER org_einstellungen_schutz_u;` und neu mit bisheriger `WHEN`-Bedingung `AND (OLD.zeitzone IS NOT NEW.zeitzone OR …)` über alle 19 verteilten Spalten aus `art.rs`.
- [x] **Step 4:** Tests → PASS.
- [x] **Step 5:** Commit `feat(instanz): lokale Spalten der Org-Einstellungen am Schutz vorbei (LLH-2131)`.

### Task 2: Eigener Schreibweg für den Schalter

**Files:**
- Modify: `src/org/einstellungen.rs` (`speichern` ohne LAN, neue `save_fremdebenen_lan`), `src/routes/org_einstellungen.rs` (Feld raus, neuer Handler), `src/app.rs` (Route), Typ-Codegen-Dateien
- Test: `tests/org_einstellungen.rs`, Unit-Tests in `src/org/einstellungen.rs`

**Interfaces:**
- Produces: `pub async fn save_fremdebenen_lan(pool, org_id, erfasser_id, erlaubt: bool) -> Result<(OrgEinstellungen, bool /*vorher*/), AppError>`; Handler `routes::org_einstellungen::set_fremdebenen_lan`; Request `FremdebenenLanUpdate { allowed: bool }`.
- Entfällt: `OrgEinstellungenDaten::fremdebenen_lan_erlaubt`, `Gespeichert::lan_vorher`, Request-Feld im allgemeinen PUT.

- [x] **Step 1:** Bestehende LAN-Tests in `tests/org_einstellungen.rs` auf neue Route umstellen (`put_lan(app, cookie, allowed)`), plus `allgemeiner_put_aendert_den_lan_schalter_nicht` (PUT mit `fremdebenen_lan_erlaubt: true` → Wert bleibt false, Spur leer) und Führungskraft → 403 an der neuen Route. Unit-Tests in `einstellungen.rs` an die neue Funktion anpassen.
- [x] **Step 2:** `cargo test --test org_einstellungen fremdebenen` → FAIL (404).
- [x] **Step 3:** Implementieren: UPSERT nur `fremdebenen_lan_erlaubt`, `geaendert_at`, `geaendert_von` in `BEGIN IMMEDIATE` mit Lesen des alten Werts; Handler schreibt Spur bei Wechsel und gibt `anzeige(kategorien)` zurück; aus `speichern` Spalte und Feld entfernen.
- [x] **Step 4:** Tests → PASS; `scripts/check-typ-codegen.sh` und generierte Dateien mitnehmen.
- [x] **Step 5:** Commit `feat(org): eigener Schreibweg für Fremdebenen im eigenen Netz (LLH-2131)`.

### Task 3: ELW setzt den Schalter selbst

**Files:**
- Test: `tests/instanz_stammdaten.rs`

- [x] **Step 1: Test** `lan_schalter_fuer_fremdebenen_gilt_nur_am_elw`: Hub `INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (1,'UTC')`, `melden(&elw)`; am ELW allgemeiner PUT mit `zeitzone: "Europe/Berlin"` → 409; `PUT /api/org-settings/foreign-layers/lan {allowed:true}` → 200, Spur `fremdebenen_lan_erlaubt`; Hub ändert `zeitzone`, `melden` → ELW-Zeitzone übernommen, Schalter weiter 1; Hub-Schalter bleibt 0. Zweiter Fall: ELW ohne Zeile vom Hub setzt Schalter, danach liefert Hub eine Zeile → Schalter bleibt 1.
- [x] **Step 2:** `cargo test --test instanz_stammdaten lan_schalter` → PASS (Task 1+2 tragen es); falls FAIL, Ursache in Task 1/2 beheben.
- [x] **Step 3:** Commit `test(instanz): LAN-Schalter für Fremdebenen bleibt am ELW (LLH-2131)`.

### Task 4: Oberfläche

**Files:**
- Modify: `frontend/src/api/orgEinstellungen.ts` (`setzeFremdebenenLan(allowed: boolean): Promise<OrgEinstellungen>`), `frontend/src/pages/einstellungen/orgEinstellungenForm.ts` (Feld aus Update und Werten des Hauptformulars), `frontend/src/pages/einstellungen/AnzeigeEinstellungen.tsx` (eigenes Formular „Fremdebenen“, `darfLan = istAdmin`, eigener `SpeicherKnopf`)
- Test: `AnzeigeEinstellungen.test.tsx`, `orgEinstellungenForm.test.ts`, `orgEinstellungen.test.ts`

- [x] **Step 1: Tests:** Hauptformular sendet kein `fremdebenen_lan_erlaubt`; bei `vomHub` ist der LAN-Schalter für Admins bedienbar und Speichern ruft `PUT /api/org-settings/foreign-layers/lan` mit `{allowed:true}`; Hauptformular bleibt gesperrt; Führungskraft sieht ihn gesperrt.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/pages/einstellungen src/api/orgEinstellungen` → FAIL.
- [x] **Step 3:** Umsetzen; Hilfetext `… Steht im Zugangsprotokoll. Gilt nur für diese Instanz.`; Query-Cache `globalKeys.orgEinstellungen()` mit Antwort setzen.
- [x] **Step 4:** Tests → PASS; `pnpm lint`/Prettier für geänderte Dateien.
- [x] **Step 5:** Commit `feat(einstellungen): Fremdebenen-Schalter mit eigenem Speichern, auch am ELW (LLH-2131)`.

### Task 5: Regel und Doku

**Files:**
- Modify: ADR-0102 (Regel ergänzt), `docs/anwender/kapitel/verwaltung.md` („Fremdebenen im eigenen Netz“, letzter Satz ersetzt), `docs/architektur/05-bausteinsicht.md`/`06-laufzeitsicht.md` falls die Route genannt wird.

- [x] **Step 1:** ADR-0102: `- MUST: Ziele im LAN sind nur mit dem Org-Schalter erreichbar, den Admins setzen; er gilt je Instanz und wird nie verteilt.` Prüfzeile `verbiete '"fremdebenen_lan_erlaubt",' src/instanz/stammdaten/art.rs` nur wenn sie mit der Lokal-Konstante verträglich ist (sonst trägt der Test aus Task 1). Umgesetzt als neue ADR-0105 (ADR-0102 ist `akzeptiert` und unveränderlich, `docs/architektur/AGENTS.md`).
- [x] **Step 2:** Anwenderdoku: Satz zur Sperre auf dem Hub durch „Der Schalter gilt nur für diese Installation; auf einer Instanz, deren Organisations-Einstellungen ein Hub liefert, bleibt er bedienbar und wird nicht übertragen.“ ersetzen.
- [x] **Step 3:** `scripts/check-adr.sh` bzw. Doku-Wächter aus `check-all.sh --geaendert` grün.
- [x] **Step 4:** Commit `docs: LAN-Schalter für Fremdebenen gilt je Instanz (LLH-2131)`.

### Abschluss

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] Review nach Ermessen (Anlass: Instanzkopplung, Schreibschutz) als ein Agent.
- [ ] Bilder: Einstellungsseite auf dem ELW mit bedienbarem Fremdebenen-Block.
