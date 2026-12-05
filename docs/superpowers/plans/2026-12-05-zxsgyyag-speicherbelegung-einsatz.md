# Speicherbelegung des Einsatzes — Implementierungsplan (LLH-2459)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Sektion „Speicher“ der Einsatz-Einstellungen zeigt die Belegung des Einsatzes nach Ablage samt größten Dateien und führt dorthin, wo aufgeräumt wird; „Viel Speicher belegt“ springt auf sie.

**Architecture:** Ein neues Backend-Modul `speicher_belegung` teilt die Bytes aus `speicher::einsatz_belegt` lückenlos auf Ablagen auf und liefert die zehn größten Dateien; Namen und Sprung je Datei nur mit `darf_modul`. Die Route `GET /api/incidents/{id}/storage` liefert das an eine neue, rein lesende Einstellungs-Sektion. Das Sprungziel der Art `speicher_kontingent` zeigt in Server und Frontend-Rückfall auf die Sektion.

**Tech Stack:** Rust (axum, sqlx/SQLite, utoipa, `wire_enum!`), React/TypeScript (antd, TanStack Query, vitest).

**Spec:** `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/zxsgyyagb5jxm7mdcj4rmt2e

## Global Constraints

- Route `GET /api/incidents/{id}/storage`, Gate `EinsatzLesezugriff` ohne Modul (ADR-0005); Eintrag `("/api/incidents/{id}/storage", None)` in `PFAD_KEY`.
- Wire-Felder englisch (neuer Typ): `used_bytes`, `notice_threshold_bytes`, `mirror_of`, `areas`, `largest_files`, `area`, `bytes`, `files`, `name`, `created_at`, `owner_id`.
- `StorageArea` per `wire_enum!` mit genau: `documents, chat, etb, persons, damages, animals, uhs_files, uhs_plans, report_attachments, order_attachments, map_backgrounds, foreign_layers, layer_snapshots, removed, unassigned`; Eintrag im Enum-Wire-Kontrakt.
- `largest_files` höchstens 10; nie Ablagen `removed`, `unassigned`, `layer_snapshots`.
- Kein BLOB laden: Größen aus `groesse` bzw. `length(...)`.
- Zeitpunkte auf dem Wire im Format `zeit::FORMAT` (UTC, ADR-0012).
- Keine Löschlogik, keine Änderung an `einsatz_belegt`.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`load_belegung`, nicht `lade_belegung`); Prosa deutsch.
- Nach DTO-/Enum-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien committen.
- Gate vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

1. **Fremder Einsatz:** Dateien eines anderen Einsatzes erscheinen nie in Zahlen oder Liste → Task 1 testet das mit einem zweiten Einsatz.
2. **Weich entfernte Datei:** ein entferntes Dokument, eine Tombstone-Chat-Nachricht zählen in `removed`, nicht in ihrer Ablage, und die Summe bleibt `einsatz_belegt` → Task 1.
3. **Ohne Modulrecht:** wer `personen` nicht lesen darf, bekommt in `largest_files` für eine Personen-Datei `name = null`, `owner_id = null` → Task 2.
4. **Spiegel:** am Spiegel `mirror_of` gesetzt, `notice_threshold_bytes = null`; die Sektion zeigt den Hinweis statt Balken und Spalte „Entfernen“ → Tasks 2 und 5.
5. **Leerer Einsatz:** `used_bytes = 0`, `areas = []`, Sektion zeigt „Noch keine Dateien“ → Tasks 1 und 5.

---

### Task 1: Aufteilung der Belegung (`speicher_belegung`)

**Files:**
- Create: `src/speicher_belegung.rs`
- Modify: `src/lib.rs` (`pub mod speicher_belegung;` neben `pub mod speicher;`)
- Modify: `src/AGENTS.md`, Abschnitt „Upload-Grenzen“, Zeile „Eine neue Tabelle mit Datei-Bytes …“: ergänzen „… und bekommt eine Ablage in `speicher_belegung`; der Test `summe_der_ablagen_ist_die_belegung` hält beide gleich.“
- Create: `tests/speicher_belegung.rs`, eingetragen in `tests/buendel_lage/main.rs` (`#[path = "../speicher_belegung.rs"] mod speicher_belegung;`)
- Modify: `tests/enum_wire_kontrakt.rs` (Eintrag für `StorageArea`)

**Interfaces:**
- Produces:
  - `wire_enum! { pub enum StorageArea { Documents => "documents", … } }` mit `ALLE`, `#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]`
  - `pub fn StorageArea::modul_key(self) -> Option<&'static str>` — `documents→"dokumente"`, `etb→"etb"`, `persons→"personen"`, `damages→"schaeden"`, `animals→"tiere"`, `uhs_files|uhs_plans→"unfallhilfsstellen"`, `report_attachments→"lageberichte"`, `order_attachments→"auftraege"`, `map_backgrounds|foreign_layers|layer_snapshots→"lagekarte"`, `chat→"chat"`, `removed|unassigned→None`
  - `#[derive(Serialize, ToSchema)] pub struct StorageAreaUsage { pub area: StorageArea, pub bytes: i64, pub files: i64 }`
  - `pub struct FileRow { pub area: StorageArea, pub name: String, pub bytes: i64, pub created_at: Option<String>, pub owner_id: Option<i64>, pub is_storniert: bool }` (intern, kein Wire)
  - `pub async fn load_areas(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<StorageAreaUsage>, sqlx::Error>` — nur Ablagen mit `bytes > 0`, sortiert nach `bytes` absteigend
  - `pub async fn load_largest(pool: &SqlitePool, einsatz_id: i64, limit: i64) -> Result<Vec<FileRow>, sqlx::Error>` — ohne `removed`, `unassigned`, `layer_snapshots`; absteigend nach `bytes`

**Zuordnung einer `anhang`-Zeile** (genau eine Ablage, in dieser Reihenfolge):
1. zur Schwärzung vorgesehen (`schwaerzung_nachlauf::zur_entfernung_vorgesehen_sql("a")`, ggf. auf `pub(crate)` lassen und im Crate nutzen) → `removed`
2. lebender Modul-Linker: `einsatz_dokument` (`geloescht_at IS NULL`) → documents; `etb_eintrag_anhang` → etb; `einsatz_person_anhang`/`einsatz_schaden_anhang`/`einsatz_tier_anhang`/`uhs_anhang` (`geloescht_at IS NULL`) → persons/damages/animals/uhs_files; `lagebericht_anlage` → report_attachments; `befehl_anlage` → order_attachments
3. `chat_nachricht_anhang` an Nachricht mit `geloescht_at IS NULL` → chat
4. irgendein Linker (weich entfernt oder Tombstone) → removed
5. sonst → unassigned

Übrige Tabellen: `karte_hintergrundbild.groesse` → map_backgrounds; `length(karte_fremdebene_daten.geojson)` → foreign_layers; `length(karte_fremdebene_stand.geojson)` → layer_snapshots; `length(uhs_plan.daten)` → uhs_plans. `files` zählt Zeilen.

`load_largest`: `name` = `anhang.dateiname` (Anlagen: `titel`), `karte_hintergrundbild.name`, `karte_fremdebene.name`, UHS-Plan `'Plan: ' || uhs.bezeichnung`; `owner_id` = Dokument-id, ETB-Eintrag-id, Person-/Schaden-/Tier-/UHS-id, Lagebericht-/Befehl-id, Hintergrundbild-id, Ebenen-id, Chat: `None`; `is_storniert` aus `storniert_at IS NOT NULL` von Person/Tier/Schaden/UHS; `created_at` als `zeit::FORMAT` (Fremdebene speichert RFC 3339: über `crate::zeit` parsen und `formatiere_utc`).

- [ ] **Step 1: Failing tests schreiben** in `tests/speicher_belegung.rs` (Fixtures aus `tests/upload_grenzen.rs` übernehmen oder nach `common` heben: Upload über `/attachments`, `kartenbild_hochladen`, `uhs_mit_plan`, `fremdebene_anlegen`):
  - `summe_der_ablagen_ist_die_belegung` — Einsatz mit Anhang ohne Bindung, Kartenbild, UHS-Plan, Fremdebene; `sum(load_areas.bytes) == speicher::einsatz_belegt`; zweiter Einsatz mit Datei verändert nichts.
  - `ungebundener_upload_ist_unassigned` — nur `/attachments` → `areas == [{unassigned, MINI_JPEG.len(), 1}]`.
  - `entferntes_dokument_zaehlt_als_removed` — Dokument ablegen (`POST /api/incidents/{id}/documents`), entfernen (`DELETE`), dann `documents` fehlt, `removed.bytes == groesse`; Summe weiterhin gleich.
  - `leerer_einsatz_hat_keine_ablagen` — `load_areas == []`.
  - `groesste_dateien_absteigend_ohne_removed` — zwei Dateien unterschiedlicher Größe plus ein entferntes Dokument: `load_largest(…, 10)` liefert die beiden absteigend, kein `removed`.
- [ ] **Step 2: Tests laufen lassen, Fehlschlag sehen.** Run: `cargo test --test buendel_lage speicher_belegung` — Expected: FAIL (Modul fehlt).
- [ ] **Step 3: `StorageArea`, `StorageAreaUsage`, `FileRow`, `load_areas`, `load_largest` implementieren**; eine SQL-Abfrage je Teil ist recht (`UNION ALL` mit `CASE` für die Zuordnung oder je Ablage eine Abfrage).
- [ ] **Step 4: Enum-Wire-Kontrakt ergänzen** (`enum_wire!(lifeline_hub::speicher_belegung::StorageArea { … } in …::ALLE)`).
- [ ] **Step 5: Tests grün.** Run: `cargo test --test buendel_lage speicher_belegung` und `cargo test --test buendel_kern enum_wire` (Bündelname per `grep -l enum_wire_kontrakt tests/buendel_*/main.rs`) — Expected: PASS.
- [ ] **Step 6: Commit** `feat: Speicherbelegung je Ablage aufteilen (LLH-2459)` mit Zunder-Zeile.

### Task 2: Route `GET /api/incidents/{id}/storage`

**Files:**
- Modify: `src/speicher_belegung.rs` (Antworttyp, Handler-Kern)
- Create: `src/routes/speicher_belegung.rs`; Modify `src/routes/mod.rs`
- Modify: `src/app.rs` (Route neben `/api/incidents/{id}/retention-categories`), `src/einsatz/modul.rs` (`PFAD_KEY`), `src/api_doc.rs` (Pfad und Schemata)
- Modify: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts` (generiert)
- Test: `tests/speicher_belegung.rs`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `#[derive(Serialize, ToSchema)] pub struct IncidentStorage { pub used_bytes: i64, pub notice_threshold_bytes: Option<i64>, pub mirror_of: Option<String>, pub areas: Vec<StorageAreaUsage>, pub largest_files: Vec<StorageFile> }`
  - `#[derive(Serialize, ToSchema)] pub struct StorageFile { pub area: StorageArea, pub name: Option<String>, pub bytes: i64, pub created_at: Option<String>, pub owner_id: Option<i64> }`
  - `pub async fn load_speicher_belegung(State(state): State<AppState>, ctx: EinsatzLesezugriff) -> Result<Json<IncidentStorage>, AppError>` in `src/routes/speicher_belegung.rs`

Regeln: `used_bytes = speicher::einsatz_belegt`; `mirror_of = ctx.einsatz.spiegel.as_ref().map(|s| s.gegenstelle.clone())` (Feld `spiegel: Option<EinsatzSpiegelAnzeige>` am Einsatz; Stelle in `src/einsatz/mod.rs:412` prüfen); `notice_threshold_bytes = None` am Spiegel, sonst `state.speicher.einsatz_hinweis_ab as i64`. Je `FileRow`: `name`/`owner_id` nur, wenn `area.modul_key()` gesetzt, `area != Chat` und `ctx.darf_modul(pool, key)` → `true` (Ergebnis je Key einmal ermitteln); `is_storniert` → `owner_id = None`.

- [ ] **Step 1: Failing tests:**
  - `storage_liefert_belegung_und_grenze` — Admin-Einsatz mit Kartenbild: 200, `used_bytes == einsatz_belegt`, `notice_threshold_bytes == 2048 * 1024 * 1024` (Vorgabe), `mirror_of == null`, `largest_files[0].area == "map_backgrounds"`, `name` gesetzt.
  - `ohne_modulrecht_kein_name` — Person mit Anhang (Route `POST …/persons/{pid}/attachments`, vgl. `tests/` zu Personen-Anhängen); Mitglied mit Rolle, die `personen` nicht sieht (Modul-Override wie in den Tests zu `darf_modul`/LLH-2198): `name == null`, `owner_id == null`, `bytes` gesetzt.
  - `chat_datei_ohne_namen` — Chat-Nachricht mit Anhang: Eintrag `area == "chat"`, `name == null`.
  - `fremder_ohne_lesezugriff_403` — Konto ohne Mitgliedschaft: 403.
  - `am_spiegel_ohne_grenze_mit_fuehrender_instanz` — Spiegel-Einsatz per Zeile in `einsatz_spiegel` (Muster aus `tests/instanz_*`, ohne echte Instanz): `mirror_of` gesetzt, `notice_threshold_bytes == null`.
- [ ] **Step 2: Run** `cargo test --test buendel_lage speicher_belegung` — Expected: FAIL (404 bzw. Typ fehlt).
- [ ] **Step 3: Typen, Handler, Route, `PFAD_KEY`, `api_doc` umsetzen.**
- [ ] **Step 4: Run** Tests aus Step 1 und `cargo test --test einsatz_kontext_guard` (Gate-Wächter; Bündel per grep finden) — Expected: PASS.
- [ ] **Step 5: Run** `scripts/check-typ-codegen.sh` — Expected: generierte Dateien aktualisiert, Skript grün.
- [ ] **Step 6: Commit** `feat: Route für die Speicherbelegung des Einsatzes (LLH-2459)`.

### Task 3: Sprungziel am Server

**Files:**
- Modify: `src/benachrichtigung/text.rs` (Zweig neben `AufbewahrungOhneFrist`, ~Zeile 869)
- Modify: `src/benachrichtigung/tests.rs`
- Modify: `docs/superpowers/specs/2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md` (Zeile `speicher_kontingent`, Tabelle Art → Ziel, und Absatz „Viel Speicher belegt“ ~Zeile 226)

- [ ] **Step 1: Failing test** `speicherhinweis_springt_in_die_sektion_speicher`: `text::bilden(&pool, e, BenachrichtigungArt::SpeicherKontingent, Bezug::neu(BenachrichtigungBezugTyp::Einsatz, e))` → `t.pfad == format!("/einsaetze/{e}/einstellungen/speicher")`.
- [ ] **Step 2: Run** `cargo test --lib benachrichtigung::tests::speicherhinweis` — Expected: FAIL (Pfad `/einsaetze/{e}`).
- [ ] **Step 3: Zweig** `else if art == BenachrichtigungArt::SpeicherKontingent { format!("/einsaetze/{einsatz_id}/einstellungen/speicher") }` mit Kommentar (LLH-2459, wie `einsatzEinstellungenPfad`). Tabellenzeile: Ziel „Einstellungen › Speicher“, Spalte Lücke „geschlossen (LLH-2459)“.
- [ ] **Step 4: Run** wie Step 2 — Expected: PASS.
- [ ] **Step 5: Commit** `feat: „Viel Speicher belegt“ springt auf die Sektion Speicher (LLH-2459)`.

### Task 4: Sektion und Rückfall im Frontend-Routing

**Files:**
- Modify: `frontend/src/routing/deeplinks.ts` (`EinstellungenSektion` um `'speicher'`; `EINSTELLUNGEN_SEKTIONEN` Eintrag `{ key: 'speicher', label: 'Speicher' }` direkt vor `anzeige`, mit Kommentar LLH-2459)
- Modify: `frontend/src/routing/deeplinks.test.ts` (gepinnte Liste ~Zeile 1369)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.ts` (`ersatzPfad`, neben `aufbewahrung_ohne_frist`)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.test.ts`

- [ ] **Step 1: Failing tests:** gepinnte Sektionsliste enthält `'speicher'` vor `'anzeige'`; `ersatzPfad({ art: 'speicher_kontingent', bezug_typ: 'einsatz', bezug_id: 4, einsatz_id: 4 })` → `'/einsaetze/4/einstellungen/speicher'`.
- [ ] **Step 2: Run** `mise exec -- pnpm -C frontend exec vitest run src/routing/deeplinks.test.ts src/alarm/benachrichtigungKatalog.test.ts` — Expected: FAIL.
- [ ] **Step 3: Umsetzen** (Route-Eintrag folgt in Task 5; bis dahin ist der Tab ohne Route — Task 4 und 5 zusammen committen, falls ein Wächter „Tab ohne Route“ greift).
- [ ] **Step 4: Run** wie Step 2 — Expected: PASS.
- [ ] **Step 5: Commit** `feat: Sektion „Speicher“ und Rückfall des Speicherhinweises (LLH-2459)`.

### Task 5: Sektion `EinsatzSpeicher`

**Files:**
- Create: `frontend/src/api/speicherBelegung.ts` — `ladeSpeicherBelegung(einsatzId: number): Promise<IncidentStorage>` per `apiGet` auf `/api/incidents/${einsatzId}/storage`
- Modify: `frontend/src/api/queryKeys.ts` — `einsatzKeys.speicherBelegung(einsatzId)` = `[EINSATZ_KEYS.einstellungen, einsatzId, 'speicher-belegung']`
- Create: `frontend/src/pages/einstellungen/speicherAblagen.ts` — Tabelle je `StorageArea`: `label`, `entfernen` (Wortlaut), `ziel(einsatzId, ownerId?) => string | null`, `modul: string | null`
- Create: `frontend/src/pages/einstellungen/EinsatzSpeicher.tsx` und `EinsatzSpeicher.test.tsx`, `speicherAblagen.test.ts`
- Modify: `frontend/src/App.tsx` (Import, `<Route path="speicher" element={<EinsatzSpeicher />} />` in `EINSTELLUNGEN_ROUTEN`)

**Wortlaut** (fest, getestet in `speicherAblagen.test.ts`):

| Ablage | label | entfernen | Ziel ohne/mit owner |
| --- | --- | --- | --- |
| documents | Dokumente | bleibt gespeichert | `dokumentePfad` / `dokumentePfad(e,{dokument})` (Task 6) |
| chat | Chat | bleibt gespeichert | `chatPfad` / – |
| etb | ETB | nicht möglich | `etbPfad` / `etbPfad(e,{eintrag})` |
| persons | Personen | bleibt gespeichert | Modulpfad / `personDetailPfad` |
| damages | Schäden | bleibt gespeichert | Modulpfad / `schadenDetailPfad` |
| animals | Tiere | bleibt gespeichert | Modulpfad / `tiereDetailPfad` |
| uhs_files | UHS-Dateien | bleibt gespeichert | Modulpfad / `uhsDetailPfad(e,id,{bereich:'dateien'})` |
| uhs_plans | UHS-Pläne | gibt Platz frei, außer bei stornierten Einträgen | Modulpfad / `uhsDetailPfad(e,id)` |
| report_attachments | Anlagen von Lageberichten | gibt Platz frei, solange Entwurf | Modulpfad / `lageberichtDetailPfad` |
| order_attachments | Anlagen von Befehlen | gibt Platz frei, solange Entwurf | Modulpfad / `befehlDetailPfad` |
| map_backgrounds | Kartenhintergründe | gibt Platz frei | `lagekartePfad` |
| foreign_layers | Fremdebenen | gibt Platz frei | `lagekartePfad` |
| layer_snapshots | Lagestände der Fremdebenen | frei mit dem Löschen der Lage-Snapshots | `lagekartePfad` |
| removed | Entfernt, noch gespeichert | bleibt bis zur Schwärzung | – |
| unassigned | Noch nicht zugeordnet | wird nach 24 h verworfen | – |

„Modulpfad“ = die bestehende Listen-/Modulfunktion des Moduls in `deeplinks.ts`. Der Knopf „Öffnen“ je Ablage nur, wenn das Modul sichtbar ist (`useModulFreigaben` + `istModulSichtbar` aus `einsatz/modulRegistry`); je Datei nur mit `owner_id` bzw. bei Kartenablagen ohne `owner_id`, wenn das Modul sichtbar ist.

**Aufbau:** Kopf „Belegt X · Hinweis ab Y“ mit Balken (`Progress`, Status über der Grenze rot) und Satz „Entfernen gibt nur dort Platz frei, wo es dabeisteht.“; am Spiegel stattdessen `Alert` „Diesen Einsatz führt {mirror_of}. Die Speicherwarnung gilt für den Server dort; aufräumen lässt sich nur dort. Die Zahlen unten sind die Kopie auf diesem Server.“, ohne Balken und ohne Spalte „Entfernen“. Tabelle der Ablagen; Liste „Größte Dateien“ (Name oder „Datei in {label}“, Ablage, Größe, Zeit über `anzeige/ZeitAnzeige`). Größen über `karten/formatGroesse`. Leerzustand „Noch keine Dateien“. Seitenzustände über `SeitenFehler`/`SeitenSkeleton` wie `EinsatzAufbewahrung`.

- [ ] **Step 1: Failing tests** (`EinsatzSpeicher.test.tsx`, API gemockt wie in `EinsatzAufbewahrung.test.tsx`):
  - zeigt „Belegt“ mit beiden Größen und eine Zeile „Kartenhintergründe · gibt Platz frei“ mit Link auf die Lagekarte
  - zeigt am Spiegel den Hinweis mit Instanzname, keinen Balken (`queryByRole('progressbar')` null) und keine Spalte „Entfernen“
  - zeigt „Noch keine Dateien“ bei `areas: []`
  - Datei ohne `name` erscheint als „Datei in Personen“ ohne Link
  - `speicherAblagen.test.ts`: jede `StorageArea` aus dem generierten Typ hat einen Eintrag (Vollständigkeit), Wortlaut wie Tabelle
- [ ] **Step 2: Run** `mise exec -- pnpm -C frontend exec vitest run src/pages/einstellungen/EinsatzSpeicher.test.tsx src/pages/einstellungen/speicherAblagen.test.ts` — Expected: FAIL.
- [ ] **Step 3: Umsetzen.**
- [ ] **Step 4: Run** wie Step 2, dazu `mise exec -- pnpm -C frontend exec tsc --noEmit -p .` und `mise exec -- pnpm -C frontend lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: Sektion „Speicher“ in den Einsatz-Einstellungen (LLH-2459)`.

### Task 6: Einzelnes Dokument ansteuern

**Files:**
- Modify: `frontend/src/routing/deeplinks.ts` — `dokumentePfad(einsatzId, opts: { neu?: boolean; dokument?: number } = {})` setzt `?dokument=<id>`
- Modify: `frontend/src/pages/DokumentePage.tsx` — liest `dokument` über `useLinkAuftrag` und hebt die Zeile hervor, wie `?meldung=` in `MeldungenPage.tsx` (~Zeile 367)
- Test: `frontend/src/routing/deeplinks.test.ts`, `frontend/src/pages/DokumentePage.test.tsx`

- [ ] **Step 1: Failing tests:** `dokumentePfad(3, { dokument: 9 }) === '/einsaetze/3/dokumente?dokument=9'`; DokumentePage mit `?dokument=<id>` markiert die Zeile (dasselbe Merkmal, das MeldungenPage-Test für die Hervorhebung prüft).
- [ ] **Step 2: Run** vitest für beide Dateien — Expected: FAIL.
- [ ] **Step 3: Umsetzen.**
- [ ] **Step 4: Run** wie Step 2 — Expected: PASS.
- [ ] **Step 5: Commit** `feat: Deeplink auf ein einzelnes Dokument (LLH-2459)`.

### Task 7: Hilfe und Abschluss

**Files:**
- Modify: `docs/anwender/kapitel/einsatz-einstellungen.md` — Absatz „Speicher“ (was die Zahlen zeigen, dass Entfernen meist nicht Platz freigibt, Spiegel); Regeln in `docs/anwender/AGENTS.md` vorher lesen (Kapitelform, Wächter)

- [ ] **Step 1: Absatz schreiben**, Wächter der Anwenderdoku laufen lassen (aus `docs/anwender/AGENTS.md`).
- [ ] **Step 2: Gate** `./scripts/check-all.sh --geaendert --ohne-e2e` — Expected: grün.
- [ ] **Step 3: Bilder der Änderung** per Wegwerf-Spec `frontend/e2e/doku-bilder/zz-zxsgyyag.bilder.ts` (Sektion mit Daten, Spiegelzustand nur falls mit Demo-Daten erreichbar), nicht committen.
- [ ] **Step 4: Commit** `docs: Hilfe zur Sektion Speicher (LLH-2459)`.
