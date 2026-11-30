# Meldungsvorschläge deckeln — Umsetzungsplan (LLH-2180)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein einzelner Maschinenzugang kann den Meldungseingang eines Einsatzes nicht mehr fluten, und die Einsatzleitung räumt eine Flut mit einem Handgriff ab.

**Architecture:** Deckel und Verfall leben im Repo `src/meldung/vorschlag.rs` (ein SQL-Prädikat für „abgelaufen“, gezählt in derselben Transaktion wie das Einfügen). Die interne Liste wird ein Objekt mit Rest und Anzahl je Zugang; Sammelverwerfen ist eine Anweisung. Ein eigenes Live-Ereignis `meldung_vorschlag` mit Bündelung je Einsatz im `LiveHub` ersetzt `meldung` für Vorschläge.

**Tech Stack:** Rust (axum, sqlx/SQLite, tokio), React + TanStack Query + antd, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-r6jk3jwn-meldungsvorschlaege-deckeln-design.md`

## Global Constraints

- `OFFENE_JE_ZUGANG = 200`, `NEUE_JE_TAG = 1_000`, `LISTE_MAX = 200`, Bündelfenster 5 s.
- 429 mit Code `rate_limited`; `Retry-After` 300 (offene) bzw. 3600 (Tagesgrenze). Kein neuer Fehlercode.
- Wiederholung (`external_id` am Zugang bekannt) → immer 200 mit Bestand, auch am Deckel.
- Keine Migration; „abgelaufen“ bleibt beim Lesen bestimmt.
- Neue Wire-Felder englisch (`items`, `more`, `by_access`, `access`, `access_id`, `discarded`); Route `/api/incidents/{id}/report-suggestions/discard`.
- Prosa, Tests als Sätze, UI-Texte deutsch. Neue Bezeichner: Fachwort deutsch, Technik englisch (Wurzel-`AGENTS.md`).
- ADR-0003: neue `LiveEvent`-Variante in `tests/enum_wire_kontrakt.rs`, `LiveEvent::ALLE` und `EINSATZ_STREAM_EVENTS`.
- Nach DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Gate vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

1. Bestehende Tests legen Zugang und Vorschlag **ohne Freigabe** an — nach Task 1 gälten sie als abgelaufen. Hilfen in `src/meldung/vorschlag.rs` (Tests) und `tests/meldung_vorschlag.rs` müssen eine Freigabe mitlegen (Task 1).
2. Ein Vorschlag am Deckel mit bekannter `external_id` muss 200 liefern, nicht 429 (Test in Task 2).
3. Abgelaufene Vorschläge dürfen den Deckel nicht belegen: nach 12 h bzw. Ende der Freigabe geht der nächste wieder durch (Test in Task 2).
4. Sammelverwerfen darf nichts eines anderen Zugangs oder Einsatzes berühren und nichts Abgelaufenes umschreiben (Test in Task 4).
5. Bündelung darf den letzten Vorschlag nicht verschlucken (nachlaufendes Ereignis, Test in Task 3).

---

### Task 1: Verfall ohne Freigabe oder mit widerrufenem Zugang

**Files:**
- Modify: `src/meldung/vorschlag.rs` (`ist_abgelaufen_sql!`, Modulkopf, Test-Hilfe `grundlage`)
- Modify: `tests/meldung_vorschlag.rs` (`zugang_anlegen` legt Freigabe an)
- Test: `src/meldung/vorschlag.rs` (mod tests), `tests/meldung_vorschlag.rs`

**Interfaces:**
- Produces: `ist_abgelaufen_sql!` deckt zusätzlich „keine Freigabezeile `(v.zugang_id, v.einsatz_id)`“ und „Zugang widerrufen oder `gueltig_bis <= ?1`“ ab. Alle Lesewege erben das.

- [ ] **Step 1: Test-Hilfen anpassen.** `grundlage` legt nach dem Zugang `INSERT INTO maschinenzugang_freigabe (zugang_id, einsatz_id) VALUES (?, ?)` an; `gleiche_external_id_zweier_zugaenge_sind_zwei_vorschlaege` und `am_abgeschlossenen_einsatz_und_am_spiegel_abgelaufen` bekommen für ihren zweiten Zugang bzw. zweiten Einsatz ebenfalls eine Freigabe (der eindeutige Index auf `zugang_id` erlaubt je Zugang eine; für den Spiegel-Einsatz die Freigabe umsetzen). `tests/meldung_vorschlag.rs::zugang_anlegen` legt die Freigabe für `einsatz` mit an.
- [ ] **Step 2: Failing tests schreiben** (mod tests in `vorschlag.rs`):
  - `ohne_freigabe_ist_ein_offener_vorschlag_abgelaufen`: Vorschlag anlegen, `DELETE FROM maschinenzugang_freigabe`, dann `offene(..)` leer, `zaehle_offene` = 0, `laden_offen_tx` → `Conflict`.
  - `nach_umstellen_der_freigabe_ist_er_am_alten_einsatz_abgelaufen`: Freigabe auf zweiten Einsatz umsetzen → am ersten leer.
  - `mit_widerrufenem_oder_abgelaufenem_zugang_ist_er_abgelaufen`: Freigabe bleibt, `UPDATE maschinenzugang SET zustand='widerrufen'` → leer; zweiter Fall `gueltig_bis = JETZT` → leer, `gueltig_bis` eine Minute später → noch offen.
  - Integrationstest in `tests/meldung_vorschlag.rs`: `nach_widerruf_des_zugangs_sind_seine_vorschlaege_verfallen` — Widerruf über die Admin-Route (die `freigabe_entziehen_tx` ruft, `src/routes/anbindungen.rs`), danach `liste` leer und `uebernehmen` → 409.
- [ ] **Step 3: Tests laufen lassen, Fehlschlag sehen.** `cargo test --lib meldung::vorschlag` und `cargo test --test buendel_kommunikation meldung_vorschlag`. Erwartet: die neuen Tests FAIL, alte grün.
- [ ] **Step 4: Prädikat erweitern** (beide Bedingungen wie im Design-Doc, Abschnitt 4), Modulkopf-Kommentar und Kommentar am Makro nennen die neuen Gründe.
- [ ] **Step 5: Tests grün.** Dieselben Kommandos, alle PASS; zusätzlich `cargo test --test buendel_plattform public_api_meldung_vorschlag` (die v1-Tests legen ihre Freigabe schon an).
- [ ] **Step 6: Commit** `fix: Vorschläge verfallen ohne Freigabe oder mit widerrufenem Zugang (LLH-2180)`.

### Task 2: Deckel beim Einreichen

**Files:**
- Modify: `src/meldung/vorschlag.rs` (Konstanten, `Einreichung`, `einreichen_tx`)
- Modify: `src/public_api/meldung_vorschlag.rs` (Handler, OpenAPI-Text der 429)
- Modify: `tests/meldung_vorschlag.rs::vorschlag` (neuer Rückgabetyp)
- Test: `src/meldung/vorschlag.rs`, `tests/public_api_meldung_vorschlag.rs`

**Interfaces:**
- Produces:
  - `pub const OFFENE_JE_ZUGANG: i64 = 200; pub const NEUE_JE_TAG: i64 = 1_000;`
  - `pub enum Einreichung { Neu(Vorschlag), Wiederholung(Vorschlag), Tagesgrenze, ZuVieleOffene }`
  - `pub async fn einreichen_tx(conn, neu: &NeuerVorschlag<'_>, jetzt: &str) -> Result<Einreichung, AppError>`

- [ ] **Step 1: Failing Repo-Tests:**
  - `der_zweihundertunderste_offene_vorschlag_ist_zu_viel`: 200 einreichen (`Neu`), der 201. → `ZuVieleOffene`; nach `verwerfen_tx` eines → nächster `Neu`.
  - `abgelaufene_belegen_den_deckel_nicht`: 200 mit `empfangen_at` 13 h vor `jetzt` → der nächste `Neu`.
  - `der_tausendunderste_am_tag_ist_zu_viel`: 1 000 Zeilen per `INSERT` mit `status='verworfen'` und `empfangen_at` innerhalb 24 h → `Tagesgrenze`; mit `empfangen_at` 25 h zurück → `Neu`.
  - `eine_wiederholung_am_deckel_bleibt_eine_wiederholung`: am Deckel dieselbe `external_id` → `Wiederholung`.
  - `einreichen_legt_an_und_meldet_die_dopplung` auf das Enum umstellen.
- [ ] **Step 2: Failing Integrationstest** `der_201_offene_vorschlag_bekommt_429_mit_retry_after` in `tests/public_api_meldung_vorschlag.rs`: 200 offene per SQL für den Zugang am freigegebenen Einsatz anlegen (nicht per HTTP: die Drossel lässt nur 60 am Stück), dann `einreichen` → 429, `code` = `rate_limited`, Kopf `Retry-After` = `300`; dieselbe `external_id` wie eine der 200 → 200.
- [ ] **Step 3: Fehlschlag sehen** (Kommandos wie Task 1).
- [ ] **Step 4: `einreichen_tx` umbauen:** Reihenfolge Bestand → Tagesgrenze (`COUNT(*) WHERE zugang_id = ? AND empfangen_at > datetime(?1, '-24 hours')`) → offene (`zugang_id`, `einsatz_id`, `status='offen' AND NOT ist_abgelaufen_sql!()`) → `INSERT … ON CONFLICT DO NOTHING` → laden. Handler: `Tagesgrenze` → `ApiError::rate_limited(3600)`, `ZuVieleOffene` → `rate_limited(300)`, je mit eigener Sammelzeile (`SammelzeileJe` wie `src/public_api/einwurf/routen.rs`) und eigenem Text. 429-Beschreibung in `#[utoipa::path]` nennt beide Grenzen und dass Wiederholungen nicht betroffen sind. `tests/meldung_vorschlag.rs::vorschlag` auf `Einreichung::Neu` umstellen.
- [ ] **Step 5: Tests grün**, plus `cargo test --test buendel_plattform public_api_lage` und `cargo test --test buendel_zugang maschinenzugang` (nutzen die Route; Bündel per `grep -n maschinenzugang tests/buendel_*/main.rs` bestätigen).
- [ ] **Step 6: Commit** `fix: Vorschläge je Zugang deckeln (200 offen, 1 000 je Tag) (LLH-2180)`.

### Task 3: Live-Ereignis `meldung_vorschlag` mit Bündelung

**Files:**
- Modify: `src/live/mod.rs` (Variante, `modul_keys`, `ALLE`, `LiveHub`-Feld, `publiziere_meldung_vorschlag`)
- Modify: `tests/enum_wire_kontrakt.rs`, `frontend/src/api/queryKeys.ts`
- Modify: `src/public_api/meldung_vorschlag.rs`, `src/routes/meldung_vorschlag.rs`, `src/routes/einsatz_anbindungen.rs`, `src/routes/anbindungen.rs`
- Test: `src/live/mod.rs` (mod tests)

**Interfaces:**
- Produces:
  - `LiveEvent::MeldungVorschlag => "meldung_vorschlag"`, `modul_keys` = `&["meldungen"]`.
  - `pub const VORSCHLAG_BUENDEL: Duration = Duration::from_secs(5);`
  - `pub fn publiziere_meldung_vorschlag(&self, einsatz_id: i64)` — gebündelt, nur für neue Vorschläge aus der v1-Route.
  - Eine prüfbare Kernfunktion mit eingespeister Zeit, etwa `fn buendel_entscheid(&mut self, einsatz_id, jetzt: Instant) -> Buendel { Sofort, Nachlauf(Duration), Nichts }` (Name dem Builder).

- [ ] **Step 1: Failing Tests** in `src/live/mod.rs`: `erster_vorschlag_sendet_sofort`, `weitere_im_fenster_planen_genau_einen_nachlauf` (zweiter Aufruf → `Nachlauf(rest)`, dritter → `Nichts`), `nach_dem_fenster_wieder_sofort`; dazu ein `#[tokio::test(start_paused = true)]`, der mit abonniertem Kanal drei Aufrufe macht, `tokio::time::advance(5 s)` und genau zwei `meldung_vorschlag`-Nachrichten sieht. Kontrakt: Eintrag in `tests/enum_wire_kontrakt.rs`.
- [ ] **Step 2: Fehlschlag sehen:** `cargo test --lib live::`.
- [ ] **Step 3: Implementieren.** Zustand je Einsatz `{ zuletzt: Instant, nachlauf_geplant: bool }` hinter `Arc<std::sync::Mutex<HashMap<i64, …>>>` (wie `helfer_drossel`), Nachlauf per `tokio::spawn` + `tokio::time::sleep`, der beim Senden `zuletzt` setzt und `nachlauf_geplant` zurücknimmt; Einträge älter als das Fenster ohne Nachlauf werden beim Zugriff aufgeräumt. Frontend: `EINSATZ_STREAM_EVENTS.meldung_vorschlag = [EINSATZ_KEYS.meldungVorschlaege, EINSATZ_KEYS.modulZaehler]`; `meldungVorschlaege` aus `meldung` entfernen.
- [ ] **Step 4: Aufrufer umstellen:** v1-Einreichen → `publiziere_meldung_vorschlag`; `discard` → `publiziere_einsatz(.., MeldungVorschlag)` statt `Meldung`; `accept` → zusätzlich `MeldungVorschlag`; `freigabe_setzen` (bei `Abgeloest { vorher }` für `vorher`), `freigabe_beenden` (wenn beendet) und die drei Aufrufer von `freigabe_entziehen_tx` (wenn `Some((einsatz_id, _))`) → `publiziere_einsatz(einsatz_id, MeldungVorschlag)` nach dem Commit.
- [ ] **Step 5: Grün:** `cargo test --lib live::`, `cargo test --test buendel_plattform enum_wire_kontrakt`, `cargo test --test buendel_kommunikation meldung_vorschlag`, im Frontend `mise exec -- pnpm -C frontend exec vitest run src/api/liveEvent.contract.test.ts`.
- [ ] **Step 6: Commit** `fix: eigenes, gebündeltes Live-Ereignis für Meldungsvorschläge (LLH-2180)`.

### Task 4: Liste mit Deckel und Sammelverwerfen (Backend)

**Files:**
- Modify: `src/meldung/vorschlag.rs` (`Vorschlag.zugang`, `offene` mit Limit, `offene_je_zugang`, `verwerfen_je_zugang_tx`)
- Modify: `src/routes/meldung_vorschlag.rs` (Typen, `liste`, `discard_je_zugang`), `src/app.rs` (Route), `src/api_doc.rs` (Schemas)
- Generated: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`
- Test: `src/meldung/vorschlag.rs`, `tests/meldung_vorschlag.rs`

**Interfaces:**
- Consumes: Prädikat aus Task 1, `LiveEvent::MeldungVorschlag` aus Task 3.
- Produces:
  - `pub const LISTE_MAX: i64 = 200;`
  - `Vorschlag` bekommt `zugang: Option<Zugangskopf>` mit `pub struct Zugangskopf { pub id: String, pub name: String }` (per `LEFT JOIN maschinenzugang`).
  - `pub async fn offene(pool, einsatz_id, jetzt) -> Result<Vec<Vorschlag>, AppError>` liefert höchstens `LISTE_MAX`.
  - `pub async fn offene_je_zugang(pool, einsatz_id, jetzt) -> Result<Vec<(Zugangskopf, i64)>, AppError>` absteigend nach Anzahl.
  - `pub async fn verwerfen_je_zugang_tx(conn, einsatz_id, zugang_id: &str, benutzer_id, jetzt) -> Result<u64, AppError>`
  - Wire: `ReportSuggestionList { items: Vec<ReportSuggestion>, more: i64, by_access: Vec<ReportSuggestionAccessCount> }`, `ReportSuggestion.access: Option<ReportSuggestionAccess { id, name }>`, `ReportSuggestionAccessCount { id, name, count }`, Request `DiscardReportSuggestions { access_id: String }`, Response `DiscardedReportSuggestions { discarded: u64 }`.
  - Route `POST /api/incidents/{id}/report-suggestions/discard` → `routes::meldung_vorschlag::discard_je_zugang`.

- [ ] **Step 1: Failing Tests:**
  - Repo: `die_liste_endet_bei_liste_max` (205 offene → 200, älteste zuerst), `offene_je_zugang_zaehlt_absteigend`, `verwerfen_je_zugang_trifft_nur_offene_dieses_zugangs_und_einsatzes` (zweiter Zugang, zweiter Einsatz, ein schon angenommener und ein abgelaufener bleiben unberührt; Rückgabe = Zahl).
  - Integration (`tests/meldung_vorschlag.rs`): `liste_nennt_rest_und_anzahl_je_zugang` (`items.len()==200`, `more==5`, `by_access[0].count==205`, `items[0].access.name`), `sammelverwerfen_verwirft_die_offenen_eines_zugangs` (200, `discarded`), dazu Gerät 403, Spiegel 409, Mitarbeit 403, unbekannter Zugang → `discarded: 0`. Bestehende Aufrufe von `liste(..)` auf `["items"]` umstellen.
- [ ] **Step 2: Fehlschlag sehen.**
- [ ] **Step 3: Implementieren.** `more` = `zaehle_offene − items.len()`. Handler `discard_je_zugang` mit `EinsatzSchreibzugriff<Meldungen>`, `kein_geraet`, `kein_spiegel`, `write_retry!`, danach `publiziere_einsatz(.., MeldungVorschlag)` wenn `n > 0`. Route und `routen-woerter` prüfen (`scripts/check-api-routen.sh`).
- [ ] **Step 4: Codegen:** `scripts/check-typ-codegen.sh` (schreibt bzw. prüft die beiden generierten Dateien).
- [ ] **Step 5: Grün:** Repo- und Integrationstests, `cargo test --test buendel_einsatz einsatz_kontext_guard`, `scripts/check-api-routen.sh`.
- [ ] **Step 6: Commit** `fix: Vorschlagsliste gedeckelt, Sammelverwerfen je Zugang (LLH-2180)`.

### Task 5: Frontend — Liste, Rest und Sammelknopf

**Files:**
- Modify: `frontend/src/api/meldungen.ts` (`listeMeldungVorschlaege` → `ReportSuggestionList`, neu `verwirfMeldungVorschlaegeVonZugang(einsatzId, accessId)`), `frontend/src/api/types.ts` (Re-Export, falls dort üblich)
- Modify: `frontend/src/meldungen/MeldungVorschlaege.tsx`
- Test: `frontend/src/meldungen/MeldungVorschlaege.test.tsx`

**Interfaces:**
- Consumes: Wire-Typen aus Task 4.

- [ ] **Step 1: Failing Tests** (Muster der bestehenden Datei): `zeigt_die_gesamtzahl_im_titel` (`items` 2, `more` 3 → „Vorschläge · unverifiziert (5)“), `nennt_die_weiteren_unter_der_liste` („und 3 weitere — ältere zuerst bearbeiten oder verwerfen“), `sammelknopf_fragt_nach_und_verwirft` (Knopf „Alle 5 von „Mesh-Brücke ELW“ verwerfen“, Rückfrage, Aufruf mit `access_id`, Meldung „5 Vorschläge verworfen“), `ohne_schreibrecht_kein_sammelknopf`. Bestehende Tests auf das Objekt umstellen.
- [ ] **Step 2: Fehlschlag sehen:** `mise exec -- pnpm -C frontend exec vitest run src/meldungen/MeldungVorschlaege.test.tsx`.
- [ ] **Step 3: Umsetzen.** Daten aus `query.data.items`; Sammelknöpfe als `Knopfreihe` über den Zeilen (danger, `Popconfirm` mit Titel „Alle N Vorschläge von „<Name>“ verwerfen?“, Beschreibung „Sie lassen sich danach nicht mehr übernehmen.“, ok „Vorschläge verwerfen“); nach Erfolg `meldungVorschlaege` und `modulZaehler` neu abfragen; Restzeile mit `Textstufe` gedämpft.
- [ ] **Step 4: Grün:** Vitest-Datei, `mise exec -- pnpm -C frontend exec tsc -b --noEmit` (bzw. das Typecheck-Skript aus `frontend/package.json`), Lint/Prettier über das Gate.
- [ ] **Step 5: Commit** `fix: Vorschlagsliste zeigt Rest und verwirft je Zugang (LLH-2180)`.

### Task 6: Doku und Abschluss

**Files:**
- Modify: `docs/anwender/kapitel/meldungen.md` (Abschnitte „Einen Vorschlag … übernehmen oder verwerfen“ und „Vorschläge aus dem Maschinen-Eingang“: Sammelverwerfen, „und N weitere“, Verfall bei Widerruf/Ende/Umstellen der Freigabe, Deckel je Zugang), Regeln aus `docs/anwender/AGENTS.md`
- Modify: `docs/architektur/06-laufzeitsicht.md` (6.6f1: Deckel, 429, Live `meldung_vorschlag` gebündelt, Verfall), Stand-Zeile; Mitänderungsregel aus `docs/architektur/AGENTS.md`

- [ ] **Step 1: Texte anpassen** (deutsch, Kapitelform der jeweiligen `AGENTS.md`).
- [ ] **Step 2: Gate:** `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] **Step 3: Commit** `docs: Deckel und Sammelverwerfen der Meldungsvorschläge (LLH-2180)`.
