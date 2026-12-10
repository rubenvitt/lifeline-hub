# Lagemeldungen: Ortsfeld, Sprung zur Karte, „gesehen“ — Umsetzungsplan (LLH-2307)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lagemeldungen per Ortsfeld (Adresse, Koordinate, Nadel) verorten, den Ortstext speichern, von der Liste auf die Karte springen und „gesehen“ im Kapitel erklären.

**Architecture:** Neue Spalte `meldung.lage_ort` neben `lat`/`lon`. Sie gehört zu den Lage-Angaben und folgt deren Regeln in allen drei Schreibwegen (Erfassen, Übernehmen, Korrektur). Im Frontend ersetzt `EinsatzOrtsfeld` das `KoordinatenFeld` in den drei Masken; gesendet wird über `ortFelder`/`ortEingabe`.

**Tech Stack:** Rust/axum/sqlx (SQLite), React/antd, Vitest, Typ-Codegen.

**Spec:** `docs/superpowers/specs/2026-12-10-l2dj0yh5-lagemeldung-ort-karte-gesehen-design.md` (freigegeben 10.12.2026)

## Global Constraints

- Ortstext höchstens 500 Zeichen: `meldung::LAGE_ORT_MAX = 500`, Spiegel `MELDUNG_LAGE_ORT_MAX` in `frontend/src/api/eingabegrenzen.ts` und `tests/eingabegrenzen_spiegel.rs`.
- Wire-Namen folgen dem Typ: `lage_ort` in `NeueMeldung`-Request und Korrektur-Patch (neben `lage_text`), `ort` in `LagerelevantReq` und `LageMeldungAnzeige` (neben `text`).
- Ein geänderter Ort (Text oder Koordinate) lässt eine Lagemeldung gesehen; nur ein geänderter Lage-Text macht sie neu (unverändert).
- Migration: nächste freie Nummer nach `origin/alpha` (`scripts/check-migrationen.sh`).
- Nach DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.

## Review Focus

- Meldung aus der Lage genommen → `lage_ort` wird wie `lat`/`lon` geleert (Korrektur-Test).
- Übernahme einer Lagemeldung, die schon einen Ort hat → bestehender Ortstext bleibt (`COALESCE`).
- Ortstext ohne Treffer (nur Text, keine Koordinate) → gespeichert, Zeile zeigt Text ohne „Auf Karte“.
- Ortstext an einer anderen Art als Lagemeldung beim Erfassen → 422 wie bei `lat`/`lon`.
- Alte Lage-Stände (Snapshots) ohne `ort` → Frontend behandelt `ort` als optional.

---

### Task 1: Backend — Spalte, drei Schreibwege, Antwort

**Files:**
- Create: `migrations/0455_meldung_lage_ort.sql` (`ALTER TABLE meldung ADD COLUMN lage_ort TEXT;`)
- Modify: `src/meldung/mod.rs` (`LAGE_ORT_MAX`, `LageMeldungAnzeige.ort: Option<String>`)
- Modify: `src/routes/meldung.rs` (`NeueMeldung.lage_ort`, `LagerelevantReq.ort`), `src/meldung/repo.rs` (Insert, `als_lagerelevant`, Lage-Abfrage)
- Modify: `src/routes/meldung_korrektur.rs` (`MeldungAenderung.lage_ort` tri-state), `src/meldung/korrektur.rs` (`Aenderung.lage_ort`, `Stand.lage_ort`, `Ziel.lage_ort`, ETB-Teile, UPDATE)
- Modify: `tests/eingabegrenzen_spiegel.rs`

**Interfaces:**
- Produces: Wire `POST …/reports` `lage_ort?: string`; `POST …/situation-relevant` `ort?: string`; `PATCH …/reports/{mid}` `lage_ort?: string | null`; `LageMeldung.ort?: string | null`.

- [ ] **Step 1: Failing tests** (Rust, als Sätze):
  - `korrektur.rs`: `ort_text_wird_gesetzt_und_als_verortung_vermerkt` (ziel: `lage_ort == Some("Hauptstr. 5")`; etb_teile enthält „Verortung gesetzt“), `aus_der_lage_genommen_leert_den_ortstext` (`lage_ort == None`), `nur_der_ortstext_geaendert_heisst_verortung_geaendert`.
  - `repo.rs`: Lagemeldung mit `lage_ort` erfasst → `lage_liste` liefert `ort == Some(..)`; `uebernahme_behaelt_einen_vorhandenen_ortstext`.
  - `routes/meldung_korrektur.rs`: `{"lage_ort": null}` → `Some(None)`; zu langer Ortstext → 400.
- [ ] **Step 2:** `cargo test meldung` → FAIL.
- [ ] **Step 3:** Umsetzen. Regeln in `ziel()`: wie `geo` (außerhalb der Lage `None` bzw. Gerätefall `alt.lage_ort`; in der Lage `a.lage_ort.unwrap_or(vorher)`); Guard „nur in der Lage“ zählt `lage_ort` mit. ETB-Teil „Verortung …“ vergleicht das Paar `(lage_ort, geo)`. `als_lagerelevant`: `lage_ort = COALESCE(lage_ort, ?)`. Erfassen: `lage_ort` nur bei Art Lagemeldung, sonst 422 (Text wie bei `lat`). Längen per `support::optional_max`/`optional_max_tri`.
- [ ] **Step 4:** `cargo test meldung` → PASS; `scripts/check-typ-codegen.sh` → generierte Dateien aktualisiert.
- [ ] **Step 5:** Commit `feat(meldungen): Ortstext einer Lagemeldung speichern (LLH-2307)`.

### Task 2: Frontend — Ortsfeld in den drei Masken

**Files:**
- Modify: `frontend/src/meldungen/MeldungFormular.tsx` (Feld `ort?: OrtsfeldWert` statt `koord`, `EinsatzOrtsfeld` mit `ortRegeln(MELDUNG_LAGE_ORT_MAX, 'Ort')`; Senden über `ortEingabe` → `lage_ort`, `lat`, `lon`)
- Modify: `frontend/src/meldungen/LagerelevantModal.tsx` (dito, `onUebergeben({ text, ort, lat, lon })`, Aufrufer und `api/meldungen.ts` reichen `ort` durch)
- Modify: `frontend/src/meldungen/LageAngabenBearbeiten.tsx` (Startwert `ortsfeldAusGespeichert(lage.ort, lage.lat, lage.lon)`)
- Modify: `frontend/src/meldungen/meldungKorrekturKern.ts` (`LageWerte.ort: OrtFelder`, `lageAenderung` setzt `lage_ort` bei geändertem Text, `lat`/`lon` wie bisher)
- Modify: `frontend/src/api/eingabegrenzen.ts`
- Test: `meldungKorrekturKern.test.ts`, `MeldungFormular.test.tsx`, `LagerelevantModal.test.tsx`

- [ ] **Step 1: Failing tests:** `lageAenderung` mit neuem Ortstext → `{ lage_ort: 'Hauptstr. 5' }`; nur Koordinate geändert → kein `lage_ort`; Ort geleert → `{ lage_ort: null, lat: null, lon: null }`. Formular: Lagemeldung mit gewählter Adresse sendet `lage_ort`, `lat`, `lon`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/meldungen` → FAIL.
- [ ] **Step 3:** Umsetzen; `KoordinatenFeld`-Import fällt in den drei Dateien.
- [ ] **Step 4:** Tests PASS, `tsc` und Lint grün.
- [ ] **Step 5:** Commit `feat(lagemeldungen): Ortsfeld beim Erfassen, Übernehmen und Bearbeiten (LLH-2307)`.

### Task 3: Frontend — Ort und „Auf Karte“ in der Zeile

**Files:**
- Modify: `frontend/src/pages/LagemeldungenPage.tsx` (Ortsangabe: `l.ort` als Text, sonst `KoordinatenAnzeige`; mit Koordinate ein Link „Auf Karte“ → `lagekartePfad(einsatzId, { zentrum: { lat, lon } })`)
- Test: `frontend/src/pages/LagemeldungenPage.test.tsx`

- [ ] **Step 1: Failing test:** verortete Zeile mit `ort: 'Hauptstr. 5'` zeigt den Text und einen Link „Auf Karte“ mit `href` auf `/…/lagekarte?zentrum=51.4,10.4`; Zeile ohne Koordinate hat keinen Link.
- [ ] **Step 2–4:** FAIL → umsetzen → PASS.
- [ ] **Step 5:** Commit `feat(lagemeldungen): Sprung zur Lagekarte aus der Zeile (LLH-2307)`.

### Task 4: Doku und Abschluss

**Files:** `docs/anwender/kapitel/lagemeldungen.md` (Regeln: `docs/anwender/AGENTS.md`), Bilder des Kapitels über den Bildlauf.

- [ ] Kapitel: Verorten per Ortsfeld, „Auf Karte“, der Satz zu „gesehen“ („Gesehen heißt: Wer die Lage führt, hat die Meldung zur Kenntnis genommen und in die Lage eingearbeitet; es gilt für alle und ist keine Lesebestätigung je Person.“), Rechte in zwei Sätzen, Zeichen auf der Karte (Kreis, kein DV-102-Zeichen).
- [ ] Bilder neu erzeugen, wo Maske oder Zeile sich ändern.
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] Commit `docs(lagemeldungen): Ortsfeld, Sprung zur Karte und „gesehen“ im Kapitel (LLH-2307)`.
