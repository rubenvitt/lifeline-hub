# Anbindungen: sichtbar machen, was heute wirkt — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In der Verwaltung ist kein Recht und keine Adapter-Art wählbar, ohne dass erkennbar ist, ob sie heute etwas bewirkt.

**Architecture:** Teil 1 ist nur Frontend: eine vollständige Tabelle `SCOPE_WIRKT` sperrt Rechte ohne Weg in `RechteAuswahl` und markiert sie in `RechteText`. Teil 2 liest die vorhandene Ablage `veranstaltung_extern` über eine neue Admin-Route und zeigt sie als Paneel in `AdapterAnsicht`.

**Tech Stack:** Rust/axum/sqlx/utoipa (Backend), React/TanStack Query/antd/msw/vitest (Frontend).

**Spec:** `docs/superpowers/specs/2026-12-05-qsnklrvv-anbindungen-wirkung-sichtbar-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/qsnklrvvba2jtq6ojfims873

## Global Constraints

- Wirksam: `lage:read`, `einsaetze:read`, `events:read`, `rechner:use`, `meldungen:write`. Ohne Weg: `alarmmeldungen:write`, `positionen:write`.
- Keine Serverprüfung für Rechte ohne Weg; das Enum `Scope` bleibt unverändert.
- Route `GET /api/admin/adapter/{id}/planned-events`; Glossarzeile `planned-events	Veranstaltungen`.
- Neuer Typ `VeranstaltungAnzeige`, Wire-Felder englisch: `id`, `name`, `kind`, `status`, `location`, `organizer`, `remark`, `starts_at`, `ends_at`, `changed_at`; `kind`/`status` behalten die deutschen Wire-Werte.
- Lesen dürfen System-Admin und Führungskraft (`darf_admin_bereich`), Org-fremd → 404.
- Paneel „Abgerufene Veranstaltungen“, Kopfzeile „Letzter Stand jeder Veranstaltung aus der liefernden Anwendung. Ein Einsatz entsteht daraus nicht.“, leer „Noch keine Veranstaltung abgerufen.“; keine Aktion je Zeile.
- Prosa, Testnamen, Kommentare deutsch; Bezeichner nach AGENTS.md „Bezeichner-Sprache“.
- Zeitpunkte nur über `frontend/src/anzeige/` in der Anzeigezone (ADR-0012).

## Review Focus

- Bestehende Anbindung mit `alarmmeldungen:write` wird in der Ansicht bearbeitet und nur umbenannt: das Recht bleibt angehakt und geht unverändert mit (Task 1, Test „behält ein vorhandenes Recht ohne Weg“).
- Gekoppelter ELW und Recht ohne Weg zugleich: beide Hinweise erscheinen, keiner verdrängt den anderen (Task 1).
- Unbekannter Scope vom neueren Server in `RechteText`: bleibt Wire-Wert ohne „(ohne Wirkung)“ (Task 1).
- Veranstaltung mit leerer Bemerkung, leerem Ort oder Veranstalter: keine leeren Zeilen oder hängenden Trenner (Task 3).
- Adapter eines anderen Typs oder einer fremden Org: leere Liste bzw. 404, kein 500 (Task 2).

---

### Task 1: Rechte ohne Weg sperren und markieren

**Files:**
- Modify: `frontend/src/api/anbindungen.ts` (neben `SCOPE_TEXT`)
- Modify: `frontend/src/pages/einstellungen/AnbindungDialoge.tsx` (`RechteText`, `RechteAuswahl`)
- Test: `frontend/src/pages/einstellungen/Anbindungen.test.tsx`

**Interfaces:**
- Produces: `SCOPE_WIRKT: Record<Scope, boolean>`, `scopeWirkt(scope: string): boolean | null` (`null` für unbekannte Wire-Werte), `SCOPES_OHNE_WEG: Scope[]`.

- [x] **Step 1: Failing tests in `Anbindungen.test.tsx`**
  - „sperrt beim Anlegen Rechte ohne Weg und nennt den Einwurf-Zugang“: Dialog öffnen; Checkboxen `/Alarmmeldungen einliefern/` und `/Positionen einliefern/` sind `disabled`, `/Lage lesen/` nicht; Text unter `[data-lfh="anbindung-rechte-ohne-weg"]` enthält „Alarmmeldungen einliefern“, „Positionen einliefern“ und „Einwurf-Zugang“.
  - „markiert ein vorhandenes Recht ohne Weg in Liste und Ansicht“: Zugang mit `scopes: ['alarmmeldungen:write','lage:read']`; in der Zeile steht „(ohne Wirkung)“ genau einmal (hinter Alarmmeldungen).
  - „behält ein vorhandenes Recht ohne Weg in der Ansicht und lässt es abwählen“: Ansicht des Zugangs, Rechte bearbeiten; Checkbox `/Alarmmeldungen einliefern/` angehakt und nicht `disabled`, `/Positionen einliefern/` `disabled`.
  - „nennt am ELW beide Sperrgründe“: `stelleBereit([], HUB)`; im Dialog `[data-lfh="anbindung-rechte-am-hub"]` und `[data-lfh="anbindung-rechte-ohne-weg"]` beide da.
  - „zeigt einen unbekannten Scope ohne Markierung“: Zugang mit `scopes: ['neu:read']`; Text `neu:read` da, kein „(ohne Wirkung)“.

- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/pages/einstellungen/Anbindungen.test.tsx` → die neuen Tests FAIL.

- [x] **Step 3: Implement**
  - `SCOPE_WIRKT` vollständig, Werte wie in Global Constraints; `SCOPES_OHNE_WEG = SCOPES.filter((s) => !SCOPE_WIRKT[s])`; `scopeWirkt` wie `scopeText` mit `hasOwnProperty`.
  - `RechteAuswahl`: `gesperrt(s)` = nicht in `behalten` und (`!SCOPE_WIRKT[s]` oder am Hub und `s !== AM_HUB_SCOPE`). Hinweiszeile (`Typography.Text type="secondary"`, `data-lfh="anbindung-rechte-ohne-weg"`) sobald ein Scope aus `SCOPES_OHNE_WEG` nicht in `behalten` steht; Namen aus `SCOPE_TEXT` in „…“ mit „und“ verbunden, dann „ öffnen bei einer Anbindung noch nichts. Alarme und Positionen liefert ein Fremdsystem heute über einen Einwurf-Zugang (weiter unten auf dieser Seite).“ Kommentar am Bauteil um LLH-2335 ergänzen.
  - `RechteText`: hinter dem Wire-Wert ` (ohne Wirkung)` in `rollen.schwach`, nur wenn `scopeWirkt(s) === false`.

- [x] **Step 4:** Testlauf wie Step 2 → PASS; `mise exec -- pnpm -C frontend exec tsc -b` grün.

- [x] **Step 5: Commit** `feat(anbindungen): Rechte ohne Weg gesperrt und als „ohne Wirkung“ markiert` mit Zunder-Zeile.

### Task 2: Route der abgerufenen Veranstaltungen

**Files:**
- Modify: `src/veranstaltung_extern/vertrag.rs` (`ToSchema` an `VeranstaltungsArt`, `VeranstaltungsStatus`)
- Modify: `src/routes/adapter.rs` (`VeranstaltungAnzeige`, `list_veranstaltungen`)
- Modify: `src/app.rs` (Route neben `/api/admin/adapter/{id}/attempts`)
- Modify: `src/api_doc.rs` (Schema neben `AdapterVersuchAnzeige`)
- Modify: `scripts/api-routen-woerter.tsv` (alphabetisch: `planned-events	Veranstaltungen`)
- Regenerate: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`
- Test: `tests/adapter_admin.rs`

**Interfaces:**
- Produces: `GET /api/admin/adapter/{id}/planned-events` → `Vec<VeranstaltungAnzeige>`, sortiert nach `starts_at`, dann `id`; TS-Typ `VeranstaltungAnzeige`, `VeranstaltungsArt`, `VeranstaltungsStatus` in `types.generated.ts`.

- [x] **Step 1: Failing tests in `tests/adapter_admin.rs`**
  - Helfer `veranstaltung(pool, adapter_id, extern_id, beginn, status)` schreibt per SQL eine Zeile in `veranstaltung_extern` (org 1, alle Pflichtspalten, `fingerabdruck` beliebig).
  - `abgerufene_veranstaltungen_lesen_admin_und_fuehrungskraft_nach_beginn`: zwei Zeilen (spätere zuerst eingefügt, eine `abgesagt`); Admin und Führungskraft bekommen 200, Reihenfolge nach Beginn, Felder `id`, `kind` = `"sanitaetsdienst"`, `status` = `"abgesagt"`, `starts_at` im Format `YYYY-MM-DD HH:MM:SS`; kein Feld `org_id`, `adapter_id`, `fingerabdruck`.
  - `ohne_veranstaltungen_ist_die_liste_leer`: Test-Adapter ohne Zeilen → 200 `[]`.
  - In `fremde_org_sieht_und_trifft_nichts` die Zeile `("GET", format!("{LISTE}/{id}/planned-events"), None)` ergänzen (→ 404).

- [x] **Step 2:** `cargo test --test <crate der tests/> adapter_admin` (Name aus `Cargo.toml`/`tests/`-Einstieg ablesen) → FAIL (404 der unbekannten Route).

- [x] **Step 3: Implement**
  - `VeranstaltungAnzeige` (`Serialize`, `ToSchema`) mit den Feldern aus Global Constraints, `kind: VeranstaltungsArt`, `status: VeranstaltungsStatus`, Rest `String`; `impl From<VeranstaltungExtern>`.
  - `list_veranstaltungen` gebaut wie `list_versuche` (Doc-Kommentar `/// GET /api/admin/adapter/{id}/planned-events — …`), Daten aus `veranstaltung_extern::repo::load_for_adapter`. Keine Prüfung der Art.
  - Route und Glossarzeile eintragen.

- [x] **Step 4:** Testlauf wie Step 2 → PASS; `scripts/check-api-routen.sh` grün; `scripts/check-typ-codegen.sh` laufen lassen, beide generierten Dateien übernehmen; `cargo fmt`.

- [x] **Step 5: Commit** `feat(adapter): abgerufene Veranstaltungen lesen` samt generierten Dateien.

### Task 3: Paneel „Abgerufene Veranstaltungen“

**Files:**
- Modify: `frontend/src/api/adapter.ts` (`loadAdapterVeranstaltungen`, `VERANSTALTUNG_ART_TEXT`, `VERANSTALTUNG_STATUS_TEXT`)
- Modify: `frontend/src/api/types.ts` (Re-Export der generierten Typen, wie bei den übrigen Adapter-Typen)
- Modify: `frontend/src/api/queryKeys.ts` (`adapterVeranstaltungen`, Eintrag in `NICHT_LIVE_GLOBAL_KEYS` und in der Erklärliste neben `adapterVersuche`)
- Create: `frontend/src/pages/einstellungen/AdapterVeranstaltungen.tsx` (Paneel, eine Datei je Verantwortung; `AdapterAnsicht.tsx` hat schon 763 Zeilen)
- Modify: `frontend/src/pages/einstellungen/AdapterAnsicht.tsx` (Paneel über dem Verlauf für Art `veranstaltungen_abruf`)
- Test: `frontend/src/pages/einstellungen/AdapterAnsicht.test.tsx`

**Interfaces:**
- Consumes: Route und Typen aus Task 2.
- Produces: `loadAdapterVeranstaltungen(id: string): Promise<VeranstaltungAnzeige[]>`; `globalKeys.adapterVeranstaltungen(adapterId: string)`; Default-Export `AdapterVeranstaltungen({ adapterId }: { adapterId: string })`.

- [x] **Step 1: Failing tests in `AdapterAnsicht.test.tsx`** (Adapter-Literal mit `art: 'veranstaltungen_abruf'`, msw für `/api/admin/adapter/a1/planned-events`)
  - „zeigt die abgerufenen Veranstaltungen nach Beginn mit Art und Status“: Titel enthält „Abgerufene Veranstaltungen“ und „2“; Kopfzeile wörtlich wie Global Constraints; Name, „Sanitätsdienst“, „zugesagt“, Ort, Veranstalter, Bemerkung sichtbar; Reihenfolge der Namen wie geliefert.
  - „setzt abgesagte Veranstaltungen ab“: Zeile mit `status: 'abgesagt'` trägt den Status-Text „abgesagt“ und `data-status="abgesagt"`.
  - „lässt leere Felder weg“: `location: ''`, `organizer: ''`, `remark: ''` → keine leere Bemerkungszeile (`[data-lfh="veranstaltung-bemerkung"]` fehlt), kein „ · “ am Zeilenende.
  - „nennt eine leere Liste“: `[]` → „Noch keine Veranstaltung abgerufen.“
  - „zeigt das Paneel nur bei Veranstaltungs-Adaptern“: Standard-Adapter (`art: 'test'`) → kein Text „Abgerufene Veranstaltungen“, keine Anfrage an `planned-events`.
  - Keine Schaltfläche im Paneel (`within(paneel).queryAllByRole('button')` leer).

- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/pages/einstellungen/AdapterAnsicht.test.tsx` → FAIL.

- [x] **Step 3: Implement**
  - Query mit `refetchInterval: ANBINDUNGEN_ABRUF_MS` wie der Verlauf; Fehler wie im Verlauf (`SeitenFehler`/Muster aus `Verlauf`).
  - `Paneel` mit `PaneelZeile` je Veranstaltung (`data-lfh="adapter-veranstaltung"`, `data-status`): Zeitraum über die Anzeige-Helfer aus `frontend/src/anzeige/` (wie `zeit` in `AdapterAnsicht`), Name, Art- und Statustext, Ort und Veranstalter mit „ · “ nur zwischen nicht leeren Teilen; Bemerkung als zweite Zeile in `rollen.schwach`, nur wenn nicht leer. Bei `abgesagt`/`entfernt` Name in `rollen.schwach`.
  - Art-Texte: Sanitätsdienst, Betreuung, Übung, Sonstiges. Status-Texte: angefragt, zugesagt, abgesagt, entfernt (aus der Lieferung verschwunden).
  - Konstante `VERANSTALTUNGEN_ABRUF = 'veranstaltungen_abruf'` neben `STAMMDATEN_ABRUF`.

- [x] **Step 4:** Testlauf wie Step 2 → PASS; `vitest run src/api/queryKeys` grün; `tsc -b` und `pnpm -C frontend lint` grün.

- [x] **Step 5: Commit** `feat(adapter): Paneel „Abgerufene Veranstaltungen“`.

### Task 4: Kapitel „Anbindungen“

**Files:**
- Modify: `docs/anwender/kapitel/anbindungen.md` (Abschnitte „Rechte“, „Abgerufene Veranstaltungen“)

- [x] **Step 1:** „Rechte“: „Heute öffnen fünf Rechte etwas“ bleibt; den Absatz „Mit den übrigen Rechten prüft …“ ersetzen: „Alarmmeldungen einliefern“ und „Positionen einliefern“ öffnen bei einer Anbindung noch nichts und sind in „Anbindung anlegen“ gesperrt; Alarme und Positionen liefert ein Fremdsystem über einen Einwurf-Zugang (unten). Eine Anbindung, die eines davon schon trägt, behält es und kann es abwählen; ihre Rechte nennen es „(ohne Wirkung)“. Satz zu technischen Namen und „legt nie selbst einen Einsatz an“ bleibt.
- [x] **Step 2:** „Abgerufene Veranstaltungen“: letzten Satz ersetzen durch das Paneel in der Ansicht des Adapters (wer es sieht: System-Admin und Führungskraft; was es zeigt; „entfernt“ = aus der Lieferung verschwunden; abgesagte gedämpft; daraus entsteht noch kein Einsatz). Kein Bild (das Kapitel zeigt nur Adapter-Liste, Prüfung, Geheimnis; die fotografierten Ansichten ändern sich nicht).
- [x] **Step 3:** `scripts/check-all.sh --nur <Bündel des Doku-Wächters>` bzw. den Wächter aus `docs/anwender/AGENTS.md`, „Wächter“, laufen lassen → grün.
- [x] **Step 4: Commit** `docs(anbindungen): Rechte ohne Weg und Liste der Veranstaltungen`.

### Task 5: Gesamtprüfung

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (Ergebnis in den PR unter „Geprüft“).
- [ ] Bilder der Änderung (Wegwerf-Spec, nicht committet): Dialog „Anbindung anlegen“ mit gesperrten Rechten und Hinweis; Paneel „Abgerufene Veranstaltungen“ mit Daten.
