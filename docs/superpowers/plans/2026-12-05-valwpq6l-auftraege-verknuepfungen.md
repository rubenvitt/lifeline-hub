# LLH-2411 Verknüpfungen der Aufträge – Implementierungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Einheit und Abschnitt zeigen ihre offenen Aufträge, ein Auftrag nennt seine Meldung, und
eine Meldung lässt sich mit einem bestehenden Auftrag verknüpfen und (nur dann) wieder lösen.

**Architecture:** Backend: eine Migration (Spalte `meldung.auftrag_verknuepft_at`, Index auf
`meldung(auftrag_id)`), zwei neue Felder an `AuftragAnzeige`, ein Feld an `MeldungAnzeige`, PUT und
DELETE an `…/reports/{mid}/task`. Frontend: ein gemeinsamer Baustein „Aufträge des Empfängers“,
Link „Meldung #n“ im Auftragskopf, Menüeinträge und Modal an der Meldung.

**Tech Stack:** Rust (axum, sqlx/SQLite), React/TypeScript (antd, TanStack Query), vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-valwpq6l-auftraege-verknuepfungen-design.md`

## Global Constraints

- Statuscodes nach `src/AGENTS.md`: belegte Meldung oder belegter Auftrag **409**, aufgehobener
  Auftrag und Lösen eines erteilten/fehlenden **422**, fremder Einsatz **404**, fehlende Freigabe
  Aufträge **403** (vor 404).
- Neues Request-DTO mit englischem Wire-Feld `task_id`; neue Felder in bestehenden DTOs deutsch
  (`meldung_id`, `meldung_lfd_nr`, `is_auftrag_verknuepft`).
- Nach jeder DTO-Änderung `scripts/check-typ-codegen.sh`; `frontend/src/api/openapi.json` und
  `frontend/src/api/types.generated.ts` mitcommitten.
- Deeplinks nur über `routing/deeplinks.ts`, Query-Keys nur über `api/queryKeys.ts`.
- Lösen nach Tabelle „Beenden“ (`frontend/AGENTS.md`): Verb „Vom Auftrag lösen“, im ⋮, ohne
  Rückfrage, mit Rückgängig.
- In `pages/EinsatzabschnittePage.tsx` nur Import und eine Zeile (LLH-2410 arbeitet parallel).
- Commits deutsch, Body mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/valwpq6lgwikiop40l6qzl7y`.
- Rust-Testnamen als Satz; Integrationstests in `tests/…rs`, eingehängt in
  `tests/buendel_kommunikation/main.rs`.

## Review Focus

1. **Verknüpfen eines Auftrags aus einem anderen Einsatz** → 404, keine Änderung (Task 2 testet).
2. **Doppelklick auf „Verknüpfen“ / zwei Sitzungen gleichzeitig** → die zweite bekommt 409, nie
   zwei Meldungen am selben Auftrag (Prüfung in derselben `write_retry!`-Transaktion; Task 2
   testet nacheinander).
3. **Rückgängig, nachdem jemand anders inzwischen verknüpft hat** → 409 mit Grund im Hinweis, kein
   stilles Überschreiben (Task 2: PUT auf belegte Meldung; Task 5: Hinweis zeigt den Grund).
4. **Erteilen nach aufgehobenem verknüpftem Auftrag** → neue Verknüpfung gilt als erteilt
   (`is_auftrag_verknuepft` false), Lösen danach 422 (Task 2 testet).
5. **Einheit ohne Leserecht auf Aufträge** → Block zeigt den Grund, keine Abfrage (Task 3 testet).

---

### Task 1: Herkunft am Auftrag und Kennzeichen an der Meldung (Backend)

**Files:**
- Create: `migrations/0427_meldung_auftrag_verknuepfung.sql` (Nummer vorher mit
  `git fetch origin alpha && scripts/check-migrationen.sh` prüfen)
- Modify: `src/auftrag/mod.rs` (`AuftragAnzeige`), `src/auftrag/repo.rs` (`ANZEIGE_SELECT` und
  Zeilen-Mapping), `src/meldung/mod.rs` (`MeldungAnzeige`), `src/meldung/repo.rs` (SELECT der
  Meldung, `erteile_auftrag_tx`)
- Create: `tests/meldung_auftrag_verknuepfen.rs`; Modify: `tests/buendel_kommunikation/main.rs`
- Modify (generiert): `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`

**Interfaces:**
- Produces: `AuftragAnzeige.meldung_id: Option<i64>`, `AuftragAnzeige.meldung_lfd_nr: Option<i64>`
  (beide `skip_serializing_if = "Option::is_none"`); `MeldungAnzeige.is_auftrag_verknuepft: bool`;
  Spalte `meldung.auftrag_verknuepft_at TEXT` (UTC, `zeit::FORMAT`).

- [ ] **Step 1: Failing test** `auftrag_nennt_die_meldung_aus_der_er_erteilt_wurde`: Meldung
  anlegen, über `POST …/reports/{mid}/task` erteilen; `GET /api/incidents/{e}/tasks/{aid}` hat
  `meldung_id == mid`, `meldung_lfd_nr == 1`; `GET …/tasks` (Liste) ebenso; ein direkt über
  `POST …/tasks` angelegter Auftrag hat kein Feld `meldung_id`. Die Meldung hat
  `is_auftrag_verknuepft == false`.
- [ ] **Step 2:** `cargo test --test buendel_kommunikation meldung_auftrag_verknuepfen` → FAIL.
- [ ] **Step 3:** Migration:
  ```sql
  ALTER TABLE meldung ADD COLUMN auftrag_verknuepft_at TEXT;
  CREATE INDEX IF NOT EXISTS idx_meldung_auftrag_id ON meldung(auftrag_id);
  ```
  Felder an den DTOs, Subquery in `ANZEIGE_SELECT`
  (`(SELECT m.id FROM meldung m WHERE m.auftrag_id = a.id ORDER BY m.id LIMIT 1)` und dieselbe für
  `m.lfd_nr`), `is_auftrag_verknuepft` als `m.auftrag_verknuepft_at IS NOT NULL` im SELECT der
  Meldung. `erteile_auftrag_tx`: `UPDATE meldung SET auftrag_id = ?, auftrag_verknuepft_at = NULL`.
- [ ] **Step 4:** Test grün; `cargo test --test buendel_kommunikation meldung` und
  `… auftrag` grün (keine Regression an Bestandstests).
- [ ] **Step 5:** `scripts/check-typ-codegen.sh` (schreibt die generierten Dateien), dann Commit
  `feat(auftrag): Auftrag nennt seine Meldung (LLH-2411)`.

### Task 2: Meldung verknüpfen und lösen (Backend)

**Files:**
- Modify: `src/app.rs` (Route `…/reports/{mid}/task`: `.put(…)`, `.delete(…)` neben `post`),
  `src/routes/meldung.rs` (Handler `auftrag_verknuepfen`, `auftrag_loesen`),
  `src/meldung/repo.rs` (`verknuepfe_auftrag_tx`, `loese_auftrag_tx`), `src/meldung/mod.rs`
  (Request-DTO), `src/api_doc.rs` (Pfade registrieren, falls die Nachbarn dort stehen)
- Test: `tests/meldung_auftrag_verknuepfen.rs`

**Interfaces:**
- Consumes: Task 1 (Spalte, Felder).
- Produces: `PUT /api/incidents/{id}/reports/{mid}/task` Body `{"task_id": i64}` → 200
  `MeldungAnzeige`; `DELETE` dieselbe → 200 `MeldungAnzeige`.
  `pub struct AuftragVerknuepfung { pub task_id: i64 }` (`Deserialize`, `deny_unknown_fields`).
  `pub async fn verknuepfe_auftrag_tx(pool: &SqlitePool, einsatz_id: i64, meldung_id: i64, auftrag_id: i64) -> Result<(), AppError>`,
  `pub async fn loese_auftrag_tx(pool: &SqlitePool, meldung_id: i64) -> Result<(), AppError>`.

- [ ] **Step 1: Failing tests** (je ein `#[tokio::test]`, Helfer für Meldung und direkten Auftrag
  wie in `tests/meldung.rs`/`tests/auftrag_aufheben.rs`):
  - `verknuepfen_setzt_den_auftrag_und_der_auftrag_nennt_die_meldung`: PUT → 200,
    `auftrag_id == aid`, `is_auftrag_verknuepft == true`, Status der Meldung unverändert;
    `GET …/tasks/{aid}` → `meldung_id == mid`.
  - `verknuepfen_einer_meldung_mit_geltendem_auftrag_ist_409`
  - `verknuepfen_eines_auftrags_mit_meldung_ist_409` (zweite Meldung, derselbe Auftrag)
  - `verknuepfen_eines_aufgehobenen_auftrags_ist_422` (`POST …/tasks/{aid}/void` mit Grund)
  - `verknuepfen_mit_auftrag_aus_fremdem_einsatz_ist_404`, `…_mit_meldung_aus_fremdem_einsatz_ist_404`
  - `verknuepfen_ohne_freigabe_der_auftraege_ist_403` (Override-Helfer wie
    `tests/auftrag_erteilen_freigabe.rs`, Führungsperson)
  - `loesen_einer_verknuepften_meldung_raeumt_den_verweis_und_der_auftrag_bleibt`: DELETE → 200,
    `auftrag_id` fehlt/null, `is_auftrag_verknuepft == false`; Auftrag existiert, ohne `meldung_id`.
  - `loesen_eines_erteilten_auftrags_ist_422`, `loesen_ohne_auftrag_ist_422`
  - `verknuepfen_nach_aufgehobenem_erteiltem_auftrag_gelingt_und_der_alte_verliert_die_meldung`
  - `erteilen_nach_aufgehobenem_verknuepftem_auftrag_gilt_als_erteilt` (danach DELETE → 422)
  - `verknuepfen_und_loesen_melden_auftrag_und_meldung_live` (`setup_mit_pool_und_live`,
    `recv_until_tag` für `auftrag` und `meldung`)
- [ ] **Step 2:** Tests laufen → FAIL (405/404).
- [ ] **Step 3:** Repo-Funktionen in `write_retry!`, Prüfreihenfolge: Meldung existiert (404) →
  Auftrag im Einsatz (404) → Meldung hat geltenden Auftrag (409, Text wie beim Erteilen) → Auftrag
  aufgehoben (422) → Auftrag hat schon eine Meldung (409 „Auftrag ist schon mit Meldung #n
  verknüpft“) → UPDATE. Lösen: kein Auftrag (422) → `auftrag_verknuepft_at IS NULL` (422 „Ein aus
  der Meldung erteilter Auftrag bleibt mit ihr verbunden“) → UPDATE auf NULL. Handler wie
  `auftrag_erteilen`: `EinsatzSchreibzugriff<Meldungen>`, `fordere_zielmodul::<Auftraege>`,
  `gehoert_pruefen`; danach `publiziere_einsatz(LiveEvent::Auftrag)` und `crate::meldung::sse`.
- [ ] **Step 4:** Tests grün; `scripts/check-api-routen.sh` grün.
- [ ] **Step 5:** Commit `feat(meldung): Meldung mit bestehendem Auftrag verknüpfen und lösen (LLH-2411)`.

### Task 3: Block „Aufträge“ an Einheit und Abschnitt (Frontend)

**Files:**
- Modify: `frontend/src/routing/deeplinks.ts` (`auftraegePfad`), Test `routing/deeplinks.test.ts`
- Create: `frontend/src/auftraege/AuftraegeDesEmpfaengers.tsx`,
  `frontend/src/auftraege/AuftraegeDesEmpfaengers.test.tsx`
- Modify: `frontend/src/pages/EinheitDetailPage.tsx`, `frontend/src/pages/einheit/EinheitGliederung.tsx`,
  `frontend/src/pages/EinsatzabschnittePage.tsx` (Import + eine Zeile)

**Interfaces:**
- Produces: `auftraegePfad(e, { empf?: string })` → `…/auftraege?empf=einheit%3A7` (nur im Reiter
  Aufträge; bei `reiter: 'befehle'` oder `befehl` entfällt `empf`).
  `export function AuftraegeDesEmpfaengers(props: { einsatzId: number; empf: string; name: 'Einheit' | 'Abschnitt' })`
  — `name` wählt „dieser Einheit“/„dieses Abschnitts“.
  `export function offeneAuftraegeSortiert(liste: AuftragDetail[]): AuftragDetail[]`.

- [ ] **Step 1: Failing tests**
  - deeplinks: `auftraegePfad(3, { empf: 'einheit:7' })` enthält `empf=einheit%3A7`;
    mit `reiter: 'befehle'` kein `empf`.
  - `offeneAuftraegeSortiert`: filtert `vollzogen`/`abgenommen`/`aufgehoben` heraus; überfällige
    vor nicht überfälligen; sonst jüngstes `erteilt_at` zuerst; Gleichstand höhere `id` zuerst.
  - Komponente (Muster `betreuung/StelleBedarf.test.tsx`): zeigt „2 offen“, je Auftrag einen Link
    auf `?auftrag=<id>`, den Sprung „Alle Aufträge dieser Einheit ›“ auf `?empf=einheit:7`;
    leer „Keine offenen Aufträge.“; ohne Leserecht auf Aufträge der Grund und **kein** Abruf.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/auftraege/AuftraegeDesEmpfaengers.test.tsx src/routing/deeplinks.test.ts` → FAIL.
- [ ] **Step 3:** Umsetzen. Abfrage: `useQuery({ queryKey: einsatzKeys.auftraegePhase(e, 'offen', 'alle', empf, ''), queryFn: () => listeOffeneAuftraege(e, { abschnittId, einheitId, suche: '' }), enabled })`
  mit `parseEmpfaengerFilter`. Freigabe- und Rechteprüfung wie `StelleBedarf`. Einheit-Ansicht:
  `Sprungziel` mit Eintrag „Aufträge“ in der Gliederung direkt nach dem Kopf. Abschnitt: nach
  `{einheitenListe}` in Augenbraue-und-Liste-Form.
- [ ] **Step 4:** Tests grün; `mise exec -- pnpm -C frontend exec vitest run src/pages/EinheitDetailPage src/pages/EinsatzabschnittePage` grün (falls Tests existieren), `tsc` über `pnpm -C frontend typecheck` grün.
- [ ] **Step 5:** Commit `feat(auftraege): Einheit und Abschnitt zeigen ihre Aufträge (LLH-2411)`.

### Task 4: Auftrag nennt seine Meldung (Frontend)

**Files:**
- Modify: `frontend/src/auftraege/AuftragTeile.tsx` (`AuftragKopf`), `frontend/src/auftraege/AuftragDetail.tsx`,
  ggf. Druckansicht des Auftrags (nur Text, nur wenn sie die ETB-Herkunft nennt)
- Test: neben bestehenden Tests von `AuftragTeile`/`AuftragDetail` (sonst neue `*.test.tsx`)

**Interfaces:**
- Consumes: `AuftragAnzeige.meldung_id`, `meldung_lfd_nr` (Task 1, generierte Typen);
  `meldungenPfad(e, { meldung })`.

- [ ] **Step 1: Failing tests:** Kopf mit `meldung_id: 5, meldung_lfd_nr: 2` zeigt Link
  „Meldung #2“ auf `?meldung=5`; ohne Leserecht auf Meldungen Text „aus Meldung #2“ ohne Link;
  ohne `meldung_id` nichts. Detail zeigt einen `DetailSprung` „Meldung #2“.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen (gleiches Muster wie „› ETB-Eintrag“, abschaltbar wie
  `mitEtbSprung`). **Step 4:** grün.
- [ ] **Step 5:** Commit `feat(auftraege): Auftrag nennt die Meldung, aus der er stammt (LLH-2411)`.

### Task 5: Meldung verknüpfen und lösen (Frontend)

**Files:**
- Modify: `frontend/src/api/meldungen.ts`, `frontend/src/api/types.ts` (Request-Typ),
  `frontend/src/meldungen/MeldungKarte.tsx`, `frontend/src/pages/MeldungenPage.tsx`
- Create: `frontend/src/meldungen/AuftragVerknuepfenModal.tsx` (+ `.test.tsx`)

**Interfaces:**
- Consumes: Task 2 (Routen), Task 1 (`is_auftrag_verknuepft`, `meldung_id`).
- Produces: `verknuepfeAuftrag(einsatzId: number, meldungId: number, taskId: number): Promise<MeldungAnzeige>`,
  `loeseAuftrag(einsatzId: number, meldungId: number): Promise<MeldungAnzeige>`;
  `export function waehlbareAuftraege(liste: AuftragDetail[]): AuftragDetail[]` (nicht aufgehoben,
  ohne `meldung_id`, offene zuerst, dann jüngste).

- [ ] **Step 1: Failing tests:**
  - `waehlbareAuftraege` filtert aufgehobene und solche mit `meldung_id`, offene vor
    abgeschlossenen.
  - Modal: Auswahl zeigt „#lfd Text · Empfänger“, „Verknüpfen“ ruft `verknuepfeAuftrag` mit der
    gewählten Id; ein 409 steht als Grund im Modal, das Modal bleibt offen.
  - Karte: „Mit Auftrag verknüpfen …“ unter denselben Bedingungen wie „Auftrag erteilen“;
    „Vom Auftrag lösen“ nur bei `is_auftrag_verknuepft`; bei erteiltem Auftrag fehlt er.
  - Seite (oder Mutation-Hook): Lösen ruft `loeseAuftrag` ohne Rückfrage und zeigt einen Hinweis
    mit „Rückgängig“; Rückgängig ruft `verknuepfeAuftrag` mit derselben `task_id`; ein 409 dabei
    zeigt den Grund.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen; Invalidierung wie `auftragMutation`
  (Meldungen und `einsatzKeys.auftraege`). Rückgängig-Muster aus einer bestehenden Lösen-Stelle
  übernehmen (Hinweis mit Rückgängig). **Step 4:** grün, `typecheck` grün.
- [ ] **Step 5:** Commit `feat(meldungen): Meldung mit bestehendem Auftrag verknüpfen und lösen (LLH-2411)`.

### Task 6: Regel, Doku, Gates

**Files:**
- Modify: `frontend/AGENTS.md` (Regel „Eine Verknüpfung steht an beiden Enden“, Punkt 3)
- Modify (falls die Mitänderungsregel greift): Kapitel zu Aufträgen/Meldungen unter `docs/anwender/`

- [ ] **Step 1:** In Punkt 3 „(Empfänger nach der ersten Quittung, Herkunft eines Auftrags aus
  einer Meldung)“ ersetzen durch „(Empfänger nach der ersten Quittung, Herkunft eines aus einer
  Meldung erteilten Auftrags; eine nachträglich verknüpfte Meldung lässt sich an der Meldung lösen,
  LLH-2411)“. Prettier über `frontend/AGENTS.md`.
- [ ] **Step 2:** `docs/anwender/AGENTS.md` lesen; Kapitel zu Meldungen/Aufträgen/Einheit nach
  Mitänderungsregel ergänzen (Menüeintrag, Block „Aufträge“, Link „Meldung #n“).
- [ ] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün.
- [ ] **Step 4:** Commit `docs: Regel und Anwenderdoku zu Verknüpfungen der Aufträge (LLH-2411)`.
