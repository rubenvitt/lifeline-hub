# Anruf am Informationstelefon ohne Netz vormerken (LLH-2494) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/jb65ufpkuyzt4grhoasvw9yy

**Goal:** Ein Anruf am Informationstelefon lässt sich ohne Netz erfassen; er geht in die
Warteschlange und wird mit `client_id` gesendet, sobald Netz da ist. Die Zahlen des Moduls bleiben
nach einem Neuladen ohne Netz lesbar.

**Architecture:** Muster „Eintreffen“ (LLH-1075): Spalte `client_id` mit eindeutigem Index, Replay
vor dem Aktiv-Gate, Eintrag in `BEANTRAGBAR`, Queue-Art `anruf`, `erfasseAnrufOfflineFaehig`,
Abgleich in `useOfflineSync`, Ablehnungskarte. `eingang_at` der vorgemerkten Kopie ist die
Erfassungszeit nach der Serveruhr. Der Zähler kommt als Unter-Key in `LAGEBILD_OFFLINE`; die
Liste bleibt draußen.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + TanStack Query, IndexedDB (`idb`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, Abschnitt
„Paket D“ (Anruf) und Tabellenzeile „Informationstelefon“.

## Global Constraints

- Queue-Art heißt `anruf` (Wire-Wert in IndexedDB und in `BEANTRAGBAR`/`ERFASSUNGSZEIT`).
- `eingang_at` = Zeitpunkt der Erfassung; online wie heute (fehlt → Server setzt jetzt), die
  vorgemerkte Kopie trägt `alsBackendZeit(serverJetzt())`, außer die Person hat eine Uhrzeit
  eingetragen. Keine neue Zukunftskappung am Server: „Trotzdem erfassen“ (LLH-2468) bleibt gültig.
- Der Rückrufstatus (`…/{aid}/status`) bleibt online.
- Name und Rückrufnummer liegen nur in der Warteschlange; abgelehnt höchstens 30 Tage (LFH-1093),
  Abmelden und Kopplungsende räumen sie nicht. Keine Ausnahme für Bürgerdaten.
- Vom Infotelefon geht nur `['einsatz-infotelefon', id, 'zaehler']` auf die Platte; Liste und
  Einzelabruf nie.
- Migration: nächste freie Nummer auf `origin/alpha` (heute `0429`), nur anhängen.
- Prosa deutsch, Technikbezeichner englisch (Wurzel-`AGENTS.md`, „Bezeichner-Sprache“).

## Review Focus

1. Zwei Tabs senden dieselbe `client_id` gleichzeitig → genau ein Anruf (Unique-Index, danach
   den Gewinner lesen). Test in Task 1.
2. Replay nach Einsatzabschluss → 201 mit dem gespeicherten Anruf, nicht 409. Test in Task 1.
3. Dieselbe `client_id` in einem anderen Einsatz → neuer Anruf dort (Index je Einsatz). Test in
   Task 1.
4. Vorgemerkter Anruf mit eingetragener Uhrzeit → die Uhrzeit bleibt, nicht die Erfassungszeit.
   Test in Task 3.
5. Neuladen ohne Netz → Kennzahlen aus dem Zähler stehen, die Erfassung nimmt an, die Liste zeigt
   „Anrufe konnten nicht geladen werden“. Test in Task 4.

---

### Task 1: Server — `client_id` und Replay beim Anlegen

**Files:**
- Create: `migrations/0429_infotelefon_anruf_client_id.sql`
- Modify: `src/infotelefon/repo.rs` (`AnrufEingabe`, `anlegen_tx`, neu `nach_client_id`)
- Modify: `src/routes/infotelefon.rs` (`AnrufAnlegen`, `anlegen`)
- Test: `src/infotelefon/repo/tests.rs`, `tests/stab_infotelefon.rs`

**Interfaces:**
- Produces: `POST /api/incidents/{id}/staff/info-line` nimmt `client_id` (≤ 64, getrimmt, leer =
  keiner) und antwortet bei einem Replay 201 mit dem gespeicherten Anruf.
- Produces: `repo::nach_client_id(executor, einsatz_id, client_id: &str) -> Result<Option<InfotelefonAnrufAnzeige>, AppError>`;
  `AnrufEingabe.client_id: Option<String>`.

- [ ] **Step 1: Migration** — `ALTER TABLE infotelefon_anruf ADD COLUMN client_id TEXT;` und
  `CREATE UNIQUE INDEX idx_infotelefon_anruf_client_id ON infotelefon_anruf(einsatz_id, client_id) WHERE client_id IS NOT NULL;`
  mit Kopfkommentar (LLH-2494, Muster 0274).
- [ ] **Step 2: Failing tests (Integration)** in `tests/stab_infotelefon.rs`:
  - `replay_derselben_client_id_liefert_denselben_anruf`: zweimal POST mit `"client_id":"c-1"` →
    beide 201, gleiche `id`, Liste hat 1 Anruf.
  - `replay_nach_einsatzabschluss_liefert_den_anruf`: POST mit `client_id`, Einsatz schließen,
    derselbe POST → 201 mit gleicher `id`; ein POST mit neuer `client_id` → 409.
  - `client_id_gilt_je_einsatz`: dieselbe `client_id` in zwei Einsätzen → zwei Anrufe.
  - `zu_lange_client_id_ist_400`: 65 Zeichen → 400.
  - `vorgemerkter_anruf_behaelt_eingang_at`: `eingang_at` = `2026-01-02T03:04:05Z` → Antwort trägt
    diesen Eingang.
- [ ] **Step 3: Failing repo test** `gleichzeitiger_replay_legt_einen_anruf_an` in
  `src/infotelefon/repo/tests.rs`: zweimal `anlegen_tx` mit derselben `client_id` → das zweite
  scheitert am Unique-Index; `nach_client_id` liefert den ersten.
- [ ] **Step 4: Run** `cargo test --test mod stab_infotelefon` bzw. den Testnamen; Expected: FAIL.
- [ ] **Step 5: Implement.** Route auf `EinsatzSchreibfreigabe<Infotelefon>` + `HeaderMap`; Reihenfolge
  wie `einsatz_bereitstellungsraum::eintreffen`: `support::parse_client_id` → Anliegen/Eingang
  parsen → `support::fordere_offline_queue_benutzer` → Replay-Lookup (bei Gerät und fremdem
  `angelegt_von_id` 409 „client_id bereits vergeben“; sonst `sse` und 201) → `ctx.fordere_aktiv()`
  → Insert; scheitert er und gibt es nun einen Anruf zur `client_id`, diesen liefern. Doc-Kommentar
  der Route nennt LLH-2494 und die Begründung für `EinsatzSchreibfreigabe`.
- [ ] **Step 6: Run** dieselben Tests; Expected: PASS. Dazu `cargo test --lib instanz::spiegel::schema` (Spalte `client_id` ist ausgenommen).
- [ ] **Step 7: Commit** `feat(infotelefon): Anruf mit client_id idempotent anlegen (LLH-2494)`.

### Task 2: Server — Anruf ist am Spiegel beantragbar

**Files:**
- Modify: `src/instanz/spiegel/antrag.rs` (`ERFASSUNGSZEIT`, `BEANTRAGBAR`)
- Test: Wächter in derselben Datei (bestehend)

**Interfaces:**
- Consumes: Queue-Art `anruf` aus Task 3 (der Wächter `jede_vormerkbare_art_ist_eingeordnet` liest
  `queue.ts`).
- Produces: `b("anruf", "/api/incidents/{id}/staff/info-line", &[], &[], "infotelefon_anruf", "id")`,
  `("anruf", Some("eingang_at"))`.

- [ ] **Step 1:** Nach Task 3 Step 3 (Art steht in `queue.ts`) `cargo test --lib instanz::spiegel::antrag`
  laufen lassen; Expected: FAIL in `jede_vormerkbare_art_ist_eingeordnet`.
- [ ] **Step 2:** Einträge ergänzen; Expected: alle Wächter der Datei PASS
  (Router-Vorlage, Erfassungszeit, `client_id`, Recht `Schreiben`).
- [ ] **Step 3:** Test `anruf_wird_am_spiegel_beantragt` nach dem Muster der bestehenden
  Spiegel-Antragstests (`tests/` mit `spiegel` im Namen): POST am Spiegel → 202 mit `antrag`.
- [ ] **Step 4: Commit** `feat(spiegel): Anruf des Informationstelefons beantragbar (LLH-2494)`.

### Task 3: Client — Queue-Art, Vormerken, Abgleich, Ablehnungskarte

**Files:**
- Modify: `frontend/src/api/infotelefon.ts` (`AnrufEingabe.client_id`, `erfasseAnruf(einsatzId, body, optionen?)`)
- Modify: `frontend/src/offline/queue.ts` (Variante `{ art: 'anruf'; daten: AnrufEingabe }`)
- Modify: `frontend/src/offline/schreiben.ts` (`erfasseAnrufOfflineFaehig`; `vormerkbar`/
  `mitErfassungszeitOfflineFaehig` bekommen den Namen des Zeitfelds)
- Modify: `frontend/src/offline/useOfflineSync.ts` (Zweig `anruf`)
- Modify: exhaustive Stellen: `offline/NichtGesendetListe.tsx` (`aktionWort`),
  `offline/OfflineRecoveryDrawer.tsx` (`aktionsTitel`), `offline/antragAlsVormerkung.ts`
  (`aktionAus`), `einsatz/spiegel/spiegelText.ts` (`ART_WORT`, Kurztext, `antragErfassungsort`)
- Test: `offline/schreiben.test.ts`, `offline/useOfflineSync.test.ts*`, `offline/antragAlsVormerkung.test.ts`, `einsatz/spiegel/spiegelText.test.ts`

**Interfaces:**
- Produces: `erfasseAnrufOfflineFaehig(benutzerId: number, einsatzId: number, eingabe: AnrufEingabe): Promise<OfflineSchreibErgebnis<InfotelefonAnruf>>`.
- Produces: Wortlaute `aktionWort` → `Anruf: <Anliegen>`, `aktionsTitel` → `Abgelehnter Anruf: <Anliegen>`
  (Label aus `infotelefon/labels.ts`), `ART_WORT.anruf = 'Anruf'`, Erfassungsort `infotelefonPfad(einsatzId, { neu: true })` falls vorhanden, sonst `infotelefonPfad(einsatzId)`.

- [ ] **Step 1: Failing tests** in `offline/schreiben.test.ts`:
  - offline → `zustand: 'vorgemerkt'`, Queue-Zeile `art: 'anruf'` mit `client_id` und
    `eingang_at` = Serverzeit (Muster der Eintreffen-Tests, `test/vorgehendeUhr.ts`);
  - mit eingetragener Uhrzeit bleibt `eingang_at` die eingetragene;
  - online → gesendet mit `client_id`, Kopf `X-Offline-Queue-Benutzer-Id`;
  - Netzfehler nach dem Senden → vorgemerkt mit derselben `client_id`.
- [ ] **Step 2:** Run `mise exec -- pnpm -C frontend exec vitest run src/offline/schreiben.test.ts`; Expected: FAIL.
- [ ] **Step 3: Implement** Typen, `erfasseAnrufOfflineFaehig` (über `mitErfassungszeitOfflineFaehig` mit Zeitfeld `eingang_at`), Abgleichszweig (`erfasseAnruf(…, optionen)`; bei Antrag nur entfernen; sonst `await invalidateQueries(einsatzKeys.infotelefon(id))`, dann entfernen), exhaustive Stellen.
- [ ] **Step 4: Failing → passing Tests** für Abgleich (gesendet → Zeile weg, 422 → abgelehnt mit Grund), `aktionsTitel`, `aktionAus` (`anruf` aus Antrag), `ART_WORT`.
- [ ] **Step 5:** Run `mise exec -- pnpm -C frontend exec vitest run src/offline src/einsatz/spiegel` und `mise exec -- pnpm -C frontend exec tsc -b --noEmit`; Expected: PASS.
- [ ] **Step 6: Commit** `feat(offline): Anruf des Informationstelefons vormerken (LLH-2494)`.

### Task 4: Client — Seite und Lagebild

**Files:**
- Modify: `frontend/src/pages/InfotelefonPage.tsx` (Mutation über `erfasseAnrufOfflineFaehig`, `networkMode: 'always'`; Rückmeldung `vorgemerktText`; „Nicht gesendet“ über `BeantragtListe` mit `useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'anruf')`)
- Modify: `frontend/src/infotelefon/AnrufErfassung.tsx` (`onErfassen` liefert `'erfasst' | 'vorgemerkt'`; Hinweis „n erfasst · m nicht gesendet“)
- Modify: `frontend/src/api/queryKeys.ts` (`einsatzUnterKeys`: `[EINSATZ_KEYS.infotelefon, 'zaehler']`)
- Test: `frontend/src/api/lagebildOffline.guard.test.ts`, `frontend/src/pages/InfotelefonPage.test.tsx` (anlegen oder erweitern), `infotelefon/AnrufErfassung.test.tsx`

**Interfaces:**
- Consumes: `erfasseAnrufOfflineFaehig` (Task 3), `useVorgemerkteSchreibaktionen`, `vorgemerktText`, `BeantragtListe`.

- [ ] **Step 1: Failing tests:**
  - Guard: `istLagebildOfflineKey(einsatzKeys.infotelefonZaehler(7))` true; `infotelefonListe(7,'alle')`, `infotelefonAnruf(7,1)`, `['einsatz-infotelefon', 7]` false.
  - Seite: geladen online, `setzeOnline(false)`, Anruf erfassen → Felder leer, „Offline vorgemerkt“, Zeile unter „Nicht gesendet“ mit Anliegen und Notiz; Kennzahlen unverändert.
  - Seite: Liste scheitert (Neuladen ohne Netz), Zähler aus dem Cache → Kennzahlen stehen, Erfassung da.
  - `AnrufErfassung`: `onErfassen` → `'vorgemerkt'` zählt als „1 nicht gesendet“, nicht als „erfasst“.
- [ ] **Step 2:** Run vitest für die drei Dateien; Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run vitest der Dateien und `src/api/queryKeys.guard.test.ts`; Expected: PASS.
- [ ] **Step 5: Commit** `feat(infotelefon): Anrufe ohne Netz erfassen, Zahlen vorgehalten (LLH-2494)`.

### Task 5: Regeln und Doku

**Files:**
- Modify: `frontend/src/infotelefon/AGENTS.md` („Nicht offline“ → Zähler vorgehalten, Anruf vormerkbar, Liste draußen)
- Modify: `frontend/src/offline/AGENTS.md` (Liste des Vorgehaltenen: Zähler des Infotelefons; „Schreiben ohne Netz“: Anruf mit Grund der Liste)
- Modify: `docs/anwender/kapitel/infotelefon.md` (Abschnitt „Ohne Netz“, `quellen` um `frontend/src/offline/schreiben.ts`)
- Modify: `docs/anwender/kapitel/ohne-netz.md` (Zeile „Informationstelefon“: lesbar „nur die Zahlen“, vormerkbar „Anrufe erfassen“, Grund: Name und Rückrufnummer bis zum Senden nur in der Warteschlange, die Liste nie)
- Modify: `docs/betrieb/endgeraete.md` (Warteschlange kann Name/Rückrufnummer von Anrufern enthalten; Regeln wie jede Zeile)

- [ ] **Step 1:** Texte schreiben (Ist-Stand, unpersönlich, Bedienelemente in „…“ wie die App).
- [ ] **Step 2:** Run `mise exec -- pnpm -C frontend exec prettier --check src/infotelefon/AGENTS.md src/offline/AGENTS.md` und den Doku-Wächter des Hilfe-Bundles (`mise exec -- pnpm -C frontend exec vitest run src/hilfe`); Expected: PASS.
- [ ] **Step 3: Commit** `docs(infotelefon): Anrufe ohne Netz vormerken (LLH-2494)`.

### Task 6: Abschluss

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] Bilder: Seite offline mit vorgemerktem Anruf, Ablehnungskarte.
