# LLH-2413 Sprechgruppe als zweites Ende – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kanalbelegung und Fernmeldeskizze werden zum bedienbaren Ende der Sprechgruppe: Teilnehmer hinzufügen und lösen, einsatzlokale Sprechgruppe bearbeiten, entfernen und anlegen, live verteilt.

**Architecture:** Backend bekommt `PATCH`/`DELETE` für einsatzlokale Sprechgruppen und das Live-Ereignis `sprechgruppe`. Im Frontend laufen alle Schreibwege über `SkizzenAktionen` (`fernmeldewesen/skizzenAktionen.ts`, umgesetzt in `useSkizzenAktionen.ts`); zwei neue Dialoge (Bearbeiten, Entfernen) und der vorhandene Zuordnen-Dialog werden aus Kanalbelegung und Skizze geöffnet.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + TypeScript (antd, TanStack Query), Vitest, Rust-Integrationstests im Bündel `buendel_kraefte`.

**Spec:** `docs/superpowers/specs/2026-12-05-b9q30pps-funk-sprechgruppe-verknuepfung-design.md` (freigegeben 05.12.2026)

## Global Constraints

- Routen: `PATCH`/`DELETE /api/incidents/{id}/talk-groups/{sg}` (Parameternamen genau so; `src/einsatz/modul.rs` deckt den Pfad über das Präfix `/api/incidents/{id}/talk-groups` mit `None` ab, kein neuer Eintrag nötig).
- Zugriff `EinsatzSchreibzugriff` ohne Modul, aktiver Einsatz; nur einsatzlokale Sprechgruppe **dieses** Einsatzes, sonst 404.
- `PATCH`-Body: `bezeichnung`, `betriebsart`, `hinweis`, `netz`, `sicherheit` (Tri-State, deutsch wie der `POST`); Normalisierung wie `normalisiere_patch_katalog` (leer → 400, Betriebsart → 400, `BEDINGUNG_MAX` = 40).
- `PATCH`-409-Texte: gleicher Name im Einsatz → „Sprechgruppe „‹bezeichnung›“ (‹betriebsart›) gibt es in diesem Einsatz schon“; Katalogname → „Sprechgruppe „‹bezeichnung›“ (‹betriebsart›) steht schon im Katalog“ (wie Anlegen).
- `DELETE`-409-Text (ohne Zahl, ohne Namen): „Die Sprechgruppe ist noch Stellen zugeordnet. Erst die Zuordnungen lösen.“
- Live-Ereignis `sprechgruppe`, `modul_keys` = `&[]`; gesendet nur bei wirksamem Anlegen, Ändern, Entfernen.
- Kein ETB für Anlegen/Ändern/Entfernen der Sprechgruppe selbst.
- UI-Texte: „Teilnehmer hinzufügen …“, „Bearbeiten …“, „Entfernen“, „Aus ‹Zeichen› lösen“, „Lösen und entfernen“, „‹Zeichen› entfernen?“, „Die Sprechgruppe wird aus dem Einsatz entfernt.“, „‹Zeichen› ist ‹n› Stellen zugeordnet: ‹Namen›. Die Zuordnungen werden gelöst.“ (n = 1: „1 Stelle“), Sperrgrund unvollständig: „Teilnehmer nicht vollständig bekannt: ‹fehlendText›“. ‹Zeichen› = `bedingungszeichenText(betriebsart, bezeichnung)` („DMO 505“).
- Prosa, Kommentare, Testnamen deutsch; neue Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“.
- Gates: `./scripts/check-all.sh --geaendert --ohne-e2e` vor dem PR; Node/pnpm nur über `mise exec --`.

## Review Focus

1. **Gleichzeitiges Zuordnen während „Lösen und entfernen“** – ein anderer Arbeitsplatz ordnet zwischen Lösen und `DELETE` neu zu: erwartet 409 mit dem Text oben, Dialog bleibt offen und zeigt die neue Lage. Test in Task 5 (`entferneSprechgruppeFolge` mit 409 im letzten Schritt).
2. **Umbenennen auf einen vorhandenen Namen** (auch nur Groß/Klein gleich ist ein anderer Name, Unique-Index entscheidet): 409, keine stille Zusammenlegung. Test in Task 2 (`patch_auf_vorhandenen_namen_ist_409`).
3. **Katalog-ID oder Sprechgruppe eines anderen Einsatzes an `PATCH`/`DELETE`**: 404, nichts geändert. Tests in Task 2/3.
4. **Rückgängig nach „Anlegen › Sprechgruppe“ für einen schon vorhandenen Namen** darf nichts entfernen. Test in Task 9 (`anlegen_vorhandener_name_legt_keinen_rueckgaengig_eintrag`).
5. **Teilnehmer ohne Schreibrecht oder unvollständige Teilnehmerliste**: „Entfernen“ bzw. „lösen“ gesperrt mit Grund, kein Aufruf. Tests in Task 5 und Task 7.

---

### Task 1: Live-Ereignis `sprechgruppe`, Anlegen meldet Wirkung

**Files:**
- Modify: `src/live/mod.rs` (Variante, `modul_keys`, Test `ungegatet_sind_nur_…`)
- Modify: `src/sprechgruppe/repo.rs:297` (`anlegen_einsatz_lokal`)
- Modify: `src/routes/sprechgruppe.rs:310` (`anlegen_einsatz_lokal`)
- Modify: jede weitere Aufrufstelle von `sg_repo::anlegen_einsatz_lokal` (`grep -rn anlegen_einsatz_lokal src`)
- Create: `tests/sprechgruppe_einsatz_lokal.rs`; Modify: `tests/buendel_kraefte/main.rs` (Eintrag `#[path = "../sprechgruppe_einsatz_lokal.rs"] mod sprechgruppe_einsatz_lokal;` alphabetisch)
- Modify: `frontend/src/api/queryKeys.ts` (`EINSATZ_STREAM_EVENTS`, `NICHT_LIVE_KEYS`, Kommentar dazu)

**Interfaces:**
- Produces: `LiveEvent::Sprechgruppe` (Wire `"sprechgruppe"`); `sg_repo::anlegen_einsatz_lokal(...) -> Result<(Sprechgruppe, bool), AppError>` (`bool` = eingefügt); Testhelfer `lokale_sprechgruppe(app, cookie, einsatz, bezeichnung, betriebsart) -> i64` in der neuen Testdatei (Kopie aus `tests/sprechgruppe_einzelzuordnung.rs:21`), `aufbau()` mit `setup_mit_pool_und_live`.

- [ ] **Step 1: Failing test** `anlegen_sendet_sprechgruppe_nur_wenn_neu`: zwei `POST` mit demselben Namen → beide 201, gleiche `id`; im Live-Empfänger genau **ein** `LiveEvent::Sprechgruppe`.
- [ ] **Step 2:** `cargo test --test buendel_kraefte sprechgruppe_einsatz_lokal` → FAIL (Variante fehlt, kompiliert nicht).
- [ ] **Step 3:** Variante `Sprechgruppe => "sprechgruppe"` mit Doc-Kommentar; `modul_keys` → `&[]` mit Kommentar „Liste `GET …/talk-groups` gehört keinem Modul (`src/einsatz/modul.rs`)“; Test `ungegatet_sind_nur_…` um `"sprechgruppe"` ergänzen (sortiert) und umbenennen auf `ungegatet_sind_nur_lagged_einsatz_mitglieder_benachrichtigung_und_sprechgruppe`. Repo liefert `rows_affected() > 0` des `INSERT` mit; Route sendet `state.live.publiziere_einsatz(einsatz_id, LiveEvent::Sprechgruppe)` nur bei `true`. Weitere Aufrufer nehmen `.0`.
- [ ] **Step 4:** Test grün; `cargo test --lib live` grün.
- [ ] **Step 5: Client.** `EINSATZ_STREAM_EVENTS.sprechgruppe = [EINSATZ_KEYS.sprechgruppen, EINSATZ_KEYS.fernmeldewesen, EINSATZ_KEYS.einheiten, EINSATZ_KEYS.abschnitte, EINSATZ_KEYS.fuehrungsstelle]` mit Kommentar (LLH-2413: der Name steht in all diesen Listen); `sprechgruppen` aus `NICHT_LIVE_KEYS` und dem Kommentar darüber nehmen. `mise exec -- pnpm -C frontend exec vitest run src/api` → grün (Guards `queryKeys.guard.test.ts`, ggf. Abgleich der Event-Namen mit dem Server).
- [ ] **Step 6: Commit** `feat(fernmeldewesen): Live-Ereignis sprechgruppe beim Anlegen (LLH-2413)`.

### Task 2: `PATCH …/talk-groups/{sg}`

**Files:**
- Modify: `src/sprechgruppe/repo.rs` (neu `aendere_einsatz_lokal`)
- Modify: `src/routes/sprechgruppe.rs` (Body `PatchEinsatzLokal`, `normalisiere_patch_lokal`, Handler `aendern_einsatz_lokal`)
- Modify: `src/app.rs:2982-2988` (Route mit `.patch(...)`)
- Test: `tests/sprechgruppe_einsatz_lokal.rs`

**Interfaces:**
- Consumes: `KatalogPatch`-Muster, `katalog_gleichen_namens`, `sprechgruppe_conflict`.
- Produces: `pub struct LokalPatch<'a> { bezeichnung: Option<&'a str>, betriebsart: Option<&'a str>, hinweis/netz/sicherheit: Option<Option<&'a str>> }`; `pub async fn aendere_einsatz_lokal(pool, org_id, einsatz_id, id, patch: LokalPatch<'_>) -> Result<Sprechgruppe, AppError>`; Handler `pub async fn aendern_einsatz_lokal(State, EinsatzSchreibzugriff, PfadParam<(i64, i64)>, JsonBody<PatchEinsatzLokal>) -> Result<Json<SprechgruppeAnzeige>, AppError>`.

- [ ] **Step 1: Failing tests:**
  - `patch_benennt_um_und_behaelt_zuordnung`: lokale „311“ TMO einer Einheit zuordnen, `PATCH {"bezeichnung":"312"}` → 200, `bezeichnung == "312"`, Einheit trägt weiter dieselbe `id`; ein `LiveEvent::Sprechgruppe`; kein `LiveEvent::Etb`.
  - `patch_tri_state`: `{"hinweis":"Führung"}` setzt, `{}` lässt, `{"hinweis":null}` leert; `{"netz":"x".repeat(41)}` → 400; `{"bezeichnung":"  "}` → 400; `{"betriebsart":"XYZ"}` → 400.
  - `patch_auf_vorhandenen_namen_ist_409`: lokale 311 und 312 TMO, 312 → `{"bezeichnung":"311"}` → 409 mit „gibt es in diesem Einsatz schon“; 312 unverändert.
  - `patch_auf_katalognamen_ist_409`: Katalog „401“ TMO (Admin `POST /api/talk-groups`), lokale → `{"bezeichnung":"401"}` → 409 „steht schon im Katalog“.
  - `patch_katalog_oder_fremder_einsatz_ist_404`: Katalog-ID → 404; lokale SG aus Einsatz B über Einsatz A → 404.
- [ ] **Step 2:** `cargo test --test buendel_kraefte sprechgruppe_einsatz_lokal` → FAIL (405/404 der Route).
- [ ] **Step 3:** Implementieren. In `write_retry!`: Zeile laden mit `id = ? AND org_id = ? AND einsatz_id = ?` (sonst `NotFound`); Endname bilden; wenn Name sich ändert, `katalog_gleichen_namens` → Conflict; `UPDATE … SET bezeichnung = COALESCE(?, bezeichnung), …` nach Muster `patche_katalog`, Unique-Verstoß auf den Einsatz-Index → Conflict mit dem Text der Global Constraints (eigene Mapper-Funktion, nicht `sprechgruppe_conflict`, dessen Text vom Katalog spricht). Route sendet Live, wenn sich eine Spalte geändert hat (Vergleich vorher/nachher genügt).
- [ ] **Step 4:** Tests grün.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): einsatzlokale Sprechgruppe bearbeiten (LLH-2413)`.

### Task 3: `DELETE …/talk-groups/{sg}`

**Files:**
- Modify: `src/sprechgruppe/repo.rs` (neu `entferne_einsatz_lokal`), `src/routes/sprechgruppe.rs` (Handler `entfernen_einsatz_lokal`), `src/app.rs` (`.delete(...)`)
- Test: `tests/sprechgruppe_einsatz_lokal.rs`

**Interfaces:**
- Consumes: `crate::fernmeldewesen::fernmeldeskizze::{vergiss, Element}` (`Element::Sprechgruppe(id)`).
- Produces: `pub async fn entferne_einsatz_lokal(pool, org_id, einsatz_id, id) -> Result<(), AppError>`.

- [ ] **Step 1: Failing tests:**
  - `delete_ohne_teilnehmer_raeumt_lage`: lokale 505, Lage `PUT …/staff/comms-sketch/layout/sg-{id}` `{"x":0,"y":0,"version":null}`, `DELETE` → 204; `GET …/talk-groups` ohne 505; Skizze (`GET …/staff/comms-sketch`) ohne Lage `sg-{id}`; ein `LiveEvent::Sprechgruppe`.
  - `delete_mit_teilnehmer_ist_409_ohne_zahl`: je Zieltabelle eine Zuordnung (Einheit, Abschnitt, Führungsstelle, externe Stelle, Komponente; Wege wie in `tests/sprechgruppe_einzelzuordnung.rs` und `tests/stab_fernmeldeskizze.rs`) → jeweils 409, Body enthält den Text der Global Constraints und keine Ziffer; nach Lösen → 204.
  - `delete_katalog_fremd_oder_weg_ist_404`: Katalog-ID, fremder Einsatz, zweites `DELETE` → 404.
- [ ] **Step 2:** Test → FAIL.
- [ ] **Step 3:** In `write_retry!`: Zeile wie in Task 2 prüfen (404); `SELECT EXISTS` über die fünf Tabellen (Joins wie `nutzende_einsaetze`, aber je Sprechgruppe) → `AppError::Conflict(...)`; `vergiss(conn, einsatz_id, Element::Sprechgruppe(id))`; `DELETE FROM sprechgruppe WHERE id = ?`. Route: 204 + Live.
- [ ] **Step 4:** Tests grün; `cargo test --test buendel_kraefte sprechgruppe` (alle Sprechgruppen-Dateien) grün.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): einsatzlokale Sprechgruppe entfernen (LLH-2413)`.

### Task 4: Client-API und `SkizzenAktionen`

**Files:**
- Modify: `frontend/src/api/sprechgruppen.ts`, `frontend/src/fernmeldewesen/skizzenAktionen.ts`, `frontend/src/fernmeldewesen/useSkizzenAktionen.ts`
- Test: `frontend/src/fernmeldewesen/useSkizzenAktionen.test.tsx`

**Interfaces:**
- Produces:
  - `aendereEinsatzSprechgruppe(einsatzId: number, id: number, felder: SprechgruppeFelder): Promise<Sprechgruppe>` und `entferneEinsatzSprechgruppe(einsatzId: number, id: number): Promise<void>`; `export type SprechgruppeFelder = Partial<{ bezeichnung: string; betriebsart: Betriebsart; hinweis: string | null; netz: string | null; sicherheit: string | null }>`.
  - In `SkizzenAktionen`: `legeSprechgruppeAn(bezeichnung: string, betriebsart: Betriebsart): Promise<Sprechgruppe>`, `aendereSprechgruppe(id: number, felder: SprechgruppeFelder): Promise<Sprechgruppe>`, `entferneSprechgruppe(id: number): Promise<void>` (404 gilt als erledigt, wirft nicht).
  - Alle drei invalidieren `einsatzKeys.sprechgruppen(einsatzId)`; `entferneSprechgruppe` zusätzlich die Skizze.

- [ ] **Step 1: Failing tests** in `useSkizzenAktionen.test.tsx` (Muster der Datei, `fetch` gemockt): `entferneSprechgruppe schluckt 404`, `entferneSprechgruppe wirft 409 weiter`, `aendereSprechgruppe schickt nur gesendete Felder` (Body `{"bezeichnung":"312"}`), `legeSprechgruppeAn invalidiert die Sprechgruppenliste`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/fernmeldewesen/useSkizzenAktionen.test.tsx` → FAIL.
- [ ] **Step 3:** Implementieren (`legeSprechgruppeAn` über `legeEinsatzSprechgruppeAn`).
- [ ] **Step 4:** PASS; `mise exec -- pnpm -C frontend exec tsc --noEmit -p .` grün (alle Implementierungen von `SkizzenAktionen` in Tests ergänzen, `grep -rn "SkizzenAktionen = {" frontend/src`).
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Schreibwege der Sprechgruppe im Client (LLH-2413)`.

### Task 5: Entfernen-Kern und -Rückfrage

**Files:**
- Create: `frontend/src/fernmeldewesen/sprechgruppeEntfernen.ts`, `frontend/src/fernmeldewesen/SprechgruppeEntfernenDialog.tsx`
- Test: `frontend/src/fernmeldewesen/sprechgruppeEntfernen.test.ts`, `frontend/src/fernmeldewesen/SprechgruppeEntfernenDialog.test.tsx`

**Interfaces:**
- Consumes: `zuordnenLage` (Teilnehmer), `TeilnehmerAngabe`/`fehlendText` (Vollständigkeit), `rechtGrund`, `NetzStelle.schreibbar`, `SkizzenAktionen.loese`/`entferneSprechgruppe`.
- Produces:
  - `entfernenLage(netz: Fernmeldenetz, sprechgruppeId: number, angabe: TeilnehmerAngabe): { zeichen: string; teilnehmer: NetzStelle[]; gesperrt: string | null } | null` – `gesperrt` = Sperrgrund unvollständig (Text der Global Constraints) oder „‹Bezeichnung›: ‹rechtGrund›“ des ersten Teilnehmers ohne Schreibrecht.
  - `entferneSprechgruppeFolge(p: { teilnehmer: readonly string[]; sprechgruppeId: number; loese: SkizzenAktionen['loese']; entferne: SkizzenAktionen['entferneSprechgruppe'] }): Promise<{ geloest: string[]; fehler: unknown }>` – löst der Reihe nach, hält bei der ersten Ablehnung, dann `entferne`.
  - `export function entfernenSatz(zeichen: string, namen: readonly string[]): string`.
  - `SprechgruppeEntfernenDialog({ einsatzId, netz, sprechgruppeId, angabe, aktionen, gesperrtGrund, onSchliessen })` – Hülle wie `SprechgruppeZuordnenDialog` (`ErfassungsModal`, `speicherung`, Abbrechen gesperrt während der Folge), rot, Knopf „Entfernen“ bzw. „Lösen und entfernen“.

- [ ] **Step 1: Failing tests (Kern):**
  - `entfernenSatz('DMO 505', ['Abschnitt Nord','2. Zug'])` === „DMO 505 ist 2 Stellen zugeordnet: Abschnitt Nord, 2. Zug. Die Zuordnungen werden gelöst.“; mit einem Namen „1 Stelle“.
  - `entfernenLage` mit `angabe.art === 'unvollstaendig'` → `gesperrt` beginnt mit „Teilnehmer nicht vollständig bekannt:“; mit einem Teilnehmer `schreibbar: false` → `gesperrt` nennt seine Bezeichnung.
  - `entferneSprechgruppeFolge`: zwei Teilnehmer, alles ok → `loese` 2×, `entferne` 1×, `fehler === null`; zweites `loese` wirft → `geloest` = [erster], `entferne` nie gerufen; `entferne` wirft 409 → `fehler` ist der 409.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren. **Step 4:** PASS.
- [ ] **Step 5: Failing tests (Dialog):** ohne Teilnehmer Knopf „Entfernen“ und Satz „Die Sprechgruppe wird aus dem Einsatz entfernt.“; mit Teilnehmern Knopf „Lösen und entfernen“, Namen als Links; `gesperrt` → Knopf `disabled`, Grund sichtbar; nach Erfolg `onSchliessen`; bei 409 bleibt offen und zeigt den Servertext. → FAIL, implementieren, PASS.
- [ ] **Step 6: Commit** `feat(fernmeldewesen): Sprechgruppe entfernen mit Rückfrage (LLH-2413)`.

### Task 6: Bearbeiten-Dialog

**Files:**
- Create: `frontend/src/fernmeldewesen/SprechgruppeBearbeitenDialog.tsx`, Test `…/SprechgruppeBearbeitenDialog.test.tsx`
- Modify (falls herausgezogen): `frontend/src/stammdaten/SprechgruppeFormModal.tsx`

**Interfaces:**
- Produces: `SprechgruppeBearbeitenDialog({ sprechgruppe: Sprechgruppe, aktionen: SkizzenAktionen | null, gesperrtGrund?: string | null, onSchliessen: () => void })`; sendet über `aktionen.aendereSprechgruppe` nur geänderte Felder (leeres Textfeld → `null`).

- [ ] **Step 1: Failing tests:** vorbelegt mit den Werten; nur Bezeichnung geändert → Aufruf `aendereSprechgruppe(id, { bezeichnung: '312' })`; Netz geleert → `{ netz: null }`; 409 → Text über der Aktionszeile, Dialog offen; `aktionen === null` → „Speichern“ gesperrt, `gesperrtGrund` sichtbar.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren (`ErfassungsModal`; Felder wie im Stammdaten-Formular ohne Sortierung; Betriebsart als `Segmentleiste` TMO/DMO; Grenze `SPRECHGRUPPE_BEDINGUNG_MAX`). Ob die Felder als gemeinsamer Baustein mit `SprechgruppeFormModal` gezogen werden: nur wenn es ohne Verhaltensänderung dort geht (dessen Tests bleiben grün). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Sprechgruppe bearbeiten (LLH-2413)`.

### Task 7: Kanalbelegung bedienbar

**Files:**
- Modify: `frontend/src/pages/FunkplanPage.tsx` (`sprechgruppenSpalten`, `TeilnehmerZelle`, `SprechgruppenSicht`, Dialog-Zustände bei `zuordnenId`)
- Test: `frontend/src/pages/FunkplanPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 4–6, `SprechgruppeZuordnenDialog`, `components/useHoldGeloest.ts`, `components/MenueAusloeser.tsx`, `Datensicht` `aktion`/`weitere`.
- Produces: `sprechgruppenSpalten(bedienung: KanalBedienung | null)`, `interface KanalBedienung { aktionen: SkizzenAktionen | null; gesperrtGrund: string | null; netz: Fernmeldenetz; onZuordnen(id: number): void; onBearbeiten(id: number): void; onEntfernen(id: number): void }`; `null` im Druck und im Lagebericht.

- [ ] **Step 1: Failing tests** (Muster der Datei):
  - Zeile einsatzlokal: Knopf „Teilnehmer hinzufügen …“ öffnet den Dialog „TMO 311 zuordnen“; ⋮ enthält „Bearbeiten …“ und „Entfernen“.
  - Zeile Katalog: „Teilnehmer hinzufügen …“ ja, ⋮ ohne „Bearbeiten …“/„Entfernen“.
  - ⋮ am Teilnehmer „Aus TMO 311 lösen“ ruft `DELETE …/units/{eid}/talk-groups/{sg}`; danach „Gelöst“ und „Rückgängig“ an der Stelle; „Rückgängig“ ruft `PUT` desselben Pfads.
  - Ohne Verbindung: Knöpfe gesperrt, nicht ausgeblendet.
  - Druckmodus: keine Aktionen.
  - Teilnehmerliste `unvollstaendig`: „Entfernen“ im ⋮ gesperrt mit „Teilnehmer nicht vollständig bekannt: …“.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren; `aktionen`, `netz`, Sperrgrund (wie für den Lücken-Dialog) aus der Seite durchreichen; Dialoge wie `SprechgruppeZuordnenDialog` nur montiert, solange offen. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Kanalbelegung als Ende der Sprechgruppe (LLH-2413)`.

### Task 8: Skizze, Schienen-Paneel

**Files:**
- Modify: `frontend/src/fernmeldewesen/skizze/Eigenschaftspaneel.tsx` (Zweig `schiene`), `frontend/src/fernmeldewesen/FernmeldeskizzeBild.tsx` (Dialog-Zustände/Props), `frontend/src/fernmeldewesen/skizze/useSkizzenHandlungen.ts` (`aendereSprechgruppe` mit Rückgängig)
- Test: `frontend/src/fernmeldewesen/FernmeldeskizzeBild.test.tsx`

**Interfaces:**
- Produces: in `useSkizzenHandlungen`: `aendereSprechgruppe(key: string, id: number, felder: SprechgruppeFelder, vorher: SprechgruppeFelder): Promise<…>` (Befehl wie `aendereKomponente`); Props `onZuordnen(id)`, `onEntfernenSprechgruppe(id)` am Paneel.

- [ ] **Step 1: Failing tests:** Schiene gewählt → „Teilnehmer hinzufügen …“ öffnet Zuordnen-Dialog; einsatzlokal mit Schreibweg → Bezeichnung als Inline-Angabe, Ändern ruft `PATCH`, Strg+Z ruft `PATCH` mit dem alten Wert; „Entfernen“ öffnet die Rückfrage; Katalog-Schiene → Angaben lesend, kein „Entfernen“.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren (Inline-Angaben nach dem Muster der Verbindung im Paneel). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Sammelschiene bedient die Sprechgruppe (LLH-2413)`.

### Task 9: Skizze, Palette „Anlegen › Sprechgruppe“

**Files:**
- Modify: `frontend/src/fernmeldewesen/skizze/SkizzenPalette.tsx`, `frontend/src/fernmeldewesen/skizze/SkizzenDialoge.tsx` (`AnlegenArt` + `'sprechgruppe'`, `TITEL`, Felder Bezeichnung + Betriebsart), `frontend/src/fernmeldewesen/skizze/useSkizzenHandlungen.ts`
- Test: `frontend/src/fernmeldewesen/skizze/useSkizzenHandlungen.test.ts`, `frontend/src/fernmeldewesen/FernmeldeskizzeBild.test.tsx`

**Interfaces:**
- Produces: `legeSprechgruppeAn(bezeichnung: string, betriebsart: Betriebsart, vorhanden: boolean): Promise<number>` in `useSkizzenHandlungen` – mit `vorhanden === false` ein Befehl (`zuruecknehmen` = `entferneSprechgruppe(id)`), mit `true` ohne Befehl; danach Schiene auf die Fläche (Weg von `onAufFlaeche`) und wählen. `vorhanden` rechnet der Aufrufer: eine Sprechgruppe im Netz mit gleicher Betriebsart und Bezeichnung (getrimmt, exakt).

- [ ] **Step 1: Failing tests:** `anlegen_neuer_name_legt_rueckgaengig_eintrag` (Stapel 1, Rückgängig ruft `DELETE …/talk-groups/{id}`); `anlegen_vorhandener_name_legt_keinen_rueckgaengig_eintrag` (Stapel 0); Palette zeigt Knopf „Sprechgruppe“, Dialog „Sprechgruppe anlegen“ verlangt Bezeichnung und Betriebsart.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Sprechgruppe in der Skizze anlegen (LLH-2413)`.

### Task 10: „Verbinden mit …“ legt an

**Files:**
- Modify: `frontend/src/fernmeldewesen/skizze/SkizzenDialoge.tsx` (`VerbindenDialog`), `frontend/src/fernmeldewesen/skizze/bedienung.ts:189-230` (`VerbindenZiel`, `verbindenZiele`)
- Test: `frontend/src/fernmeldewesen/skizze/bedienung.test.ts`, `frontend/src/fernmeldewesen/FernmeldeskizzeBild.test.tsx`

**Interfaces:**
- Consumes: `anlegenEintrag` (`components/anlegenInAuswahl.tsx`).
- Produces: `VerbindenZiel` bekommt `art: 'anlegen'` mit `label` = „„505“ als Sprechgruppe anlegen“; Prop `onAnlegenUndZuordnen(bezeichnung: string, betriebsart: Betriebsart) => Promise<unknown>` am `VerbindenDialog` (Seite: `legeSprechgruppeAn` ohne Rückgängig-Eintrag, dann der vorhandene Zuordnen-Befehl, dessen Rückgängig nur löst).

- [ ] **Step 1: Failing tests:** `verbindenZiele(netz, quelle, '505')` ohne Treffer → letzter Eintrag `art: 'anlegen'`, Label wie oben; mit vorhandener „505“ (gleich bis auf Groß/Klein und Rand) kein Eintrag; Leersuche kein Eintrag. Dialog: Wahl → Schritt mit Knöpfen „TMO“/„DMO“ → `POST …/talk-groups` dann `PUT …/units/{eid}/talk-groups/{neu}`; Strg+Z danach ruft nur `DELETE …/units/{eid}/talk-groups/{neu}`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren (Betriebsart-Schritt nach dem Muster `ArtAuswahl`, Tastatur: Pfeile/Enter). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(fernmeldewesen): Sprechgruppe aus „Verbinden mit …“ anlegen (LLH-2413)`.

### Task 11: Regeln, Doku, Gates

**Files:**
- Modify: `frontend/src/fernmeldewesen/AGENTS.md`, `frontend/AGENTS.md` (Regel „Eine Verknüpfung steht an beiden Enden“, Punkt 3), `docs/anwender/kapitel/funkplan.md`, ggf. `src/AGENTS.md` (nur wenn Live-Ereignisse dort aufgezählt sind: `grep -n "fernmeldewesen" src/AGENTS.md`)

- [ ] **Step 1:** `scripts/adr-fuer.sh` über alle geänderten Pfade; geltende ADRs gegen den Diff prüfen, Abweichungen beheben.
- [ ] **Step 2:** Regeltexte nach Spec, Abschnitt „Regeln und Doku“ (Funkplan-Tabelle schreibgeschützt; Kanalbelegung als Ansicht der Sprechgruppe mit LLH-2413; Skizze legt Sprechgruppen an; Live-Ereignis `sprechgruppe`). Verweise auf die verschobene Formulierung greppen (`schreibgeschützt` in `frontend/src/fernmeldewesen`, `pages/FunkplanPage.tsx`, Kommentar „Flach und schreibgeschützt“ in `SprechgruppenSicht`).
- [ ] **Step 3:** Anwenderkapitel `funkplan.md`: Abschnitt Sprechgruppen um Hinzufügen, Lösen, Bearbeiten, Entfernen; Skizze um „Anlegen › Sprechgruppe“. Zeigt das Kapitel ein Bild der Kanalbelegung, Bildlauf nach `docs/anwender/AGENTS.md`.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ein Aufruf; bei Laufzeit über dem Limit im Hintergrund).
- [ ] **Step 5: Commit** `docs(fernmeldewesen): Regeln und Kapitel zur Sprechgruppe als Ende (LLH-2413)`.
