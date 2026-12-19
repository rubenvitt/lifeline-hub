# Einsatzakte: Kapitel „Amtliche Wetterwarnungen“ – Implementierungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Einsatzakte druckt alle festgehaltenen Fassungen der amtlichen Warnungen des Einsatzes als eigenes Kapitel am Ende.

**Architecture:** Neue Leseroute `GET /api/incidents/{id}/weather/warnings` über `wetter::verlauf::alle_fassungen` (nur Tabelle, keine Quelle). Das Frontend holt sie in `ladeEinsatzakte` als siebtes Kapitel; `wetter-pegel` kommt in `AKTE_MODULE` (Rust + TS).

**Tech Stack:** Rust/axum/sqlx, utoipa → openapi.json → types.generated.ts, React/antd, Vitest/msw.

**Spec:** `docs/superpowers/specs/2026-12-19-sdtbxe4q-akte-wetterwarnungen-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/sdtbxe4qno7pqjo48z5t9tr7

## Global Constraints

- Die Route ruft nie Bright Sky ab.
- Alle Fassungen, auch ersetzte. Wortlaut = Überschrift + Beschreibung, keine Handlungsempfehlung im Druck.
- Kapitel am Ende nach „Lageberichte“, Titel „Amtliche Wetterwarnungen“, Modul `wetter-pegel`.
- Leer: „keine Einträge“; ausgeblendet: „nicht genutzt“.
- Kopf: „Umfang: n Fassungen“, „Hinweis: Nur während des Einsatzes abgerufene Warnungen“.
- Ende-Art-Texte: „abgelaufen“, „aufgehoben <zeit>“, „ersetzt <zeit>“, „gilt noch“, „galt bei Abschluss noch“; ohne Beginn „ab Ausgabe“, ohne Ende „ohne Ende“.

## Review Focus

- Einsatz wieder eröffnet nach Abschluss: Bezugszeit folgt dem Status (laufend → jetzt), nicht einem alten `abgeschlossen_at`. Test in Task 1.
- Warnung ohne Ende am abgeschlossenen Einsatz: „galt bei Abschluss noch“. Test in Task 1.
- Aufgehobene Fassung, deren Ende inzwischen verstrichen ist: bleibt „aufgehoben“. Test in Task 1.
- Fassung in anderer Warnzelle als der jüngsten: Druck nennt die Warnzelle. Test in Task 3.
- Rolle ohne Leserecht `wetter-pegel`: Akte gesperrt (Sackgasse), ZIP 403. Abgedeckt über `AKTE_MODULE`-Test + Vitest-Sackgasse.

---

### Task 1: `verlauf::alle_fassungen` + Typen

**Files:** Modify `src/wetter/verlauf.rs`, `src/wetter/mod.rs`, `src/api_doc.rs`

**Interfaces – Produces:**
- `pub enum WetterEndeArt { Abgelaufen, Aufgehoben, Ersetzt, GiltNoch, GaltBeiAbschluss }` (serde snake_case, ToSchema)
- `pub struct WetterVerlaufEintrag { #[serde(flatten)] warnung: WetterWarnung, ende_art: WetterEndeArt, beendet_at: Option<String> }` – falls utoipa flatten zickt: Felder ausschreiben.
- `pub struct WetterWarnungsverlauf { warnzelle_einsatzort: Option<String>, eintraege: Vec<WetterVerlaufEintrag> }`
- `pub async fn alle_fassungen(pool, einsatz_id, bezug: DateTime<Utc>, laufend: bool) -> Result<WetterWarnungsverlauf, sqlx::Error>`

- [x] Tests in `verlauf::tests`: `alle_fassungen_mit_ersetzter` (a1 ersetzt mit Zeitpunkt, a2 gilt noch, b aufgehoben), `abgelaufen_nach_ende`, `galt_bei_abschluss_ohne_ende` (laufend=false), `aufgehobene_bleibt_aufgehoben_nach_ende`, Reihenfolge nach Beginn, `warnzelle_einsatzort` = jüngste.
- [x] Implementieren (Reihenfolge der Ende-Art laut Spec, `ersetzt()` wiederverwenden, Zeiten über `draht`).
- [x] `cargo test --lib wetter::verlauf` grün, Commit.

### Task 2: Route + Gate

**Files:** Modify `src/routes/wetter.rs`, `src/app.rs`; Test `tests/wetter.rs`

- [x] Tests: `warnungsverlauf_liefert_alle_fassungen_ohne_abruf` (Attrappe-Zähler 0, Zeilen direkt in die Tabelle), `warnungsverlauf_modul_ausgeblendet_403`.
- [x] `pub async fn warnungsverlauf(State, EinsatzLesezugriff<WetterPegel>) -> Json<WetterWarnungsverlauf>`; laufend = `status != Abgeschlossen`; Bezug = laufend ? now : `abgeschlossen_at` (sonst now). Route `/api/incidents/{id}/weather/warnings`.
- [x] `AKTE_MODULE` (Rust) um `"wetter-pegel"` am Ende ergänzen.
- [x] Tests + `openapi_spec_aktuell` (schreibt openapi.json), `gen:types`, Commit.

### Task 3: Kapitel im Druck

**Files:** Modify `frontend/src/druck/einsatzakte/quellen.ts`, `abruf.ts`, `frontend/src/api/wetter.ts`, `frontend/src/pages/EinsatzakteDruckPage.tsx`; Create `frontend/src/druck/einsatzakte/WetterwarnungsListe.tsx`; Test `EinsatzakteDruckPage.test.tsx`

- [x] `ladeWarnungsverlauf(einsatzId)` in `api/wetter.ts`; `AKTE_MODULE` + `KAPITEL` (`'wetterwarnungen'`) ergänzen; `AkteRoh.wetterwarnungen`.
- [x] Tests: sieben Kapitel; Kapitel zeigt Stufe-Label, Ereignis, „ersetzt …“, Wortlaut, Warnzelle nur bei Abweichung, keine Handlungsempfehlung; leer „keine Einträge“; ausgeblendet „nicht genutzt“.
- [x] `WetterwarnungsListe` bauen (Stufe über `dwdWarnstufe[...].label`, Zeiten über `zeitpunkt`).
- [x] Vitest `src/pages/EinsatzakteDruckPage.test.tsx src/druck/einsatzakte` grün, Commit.

### Task 4: Doku + Bilder

- [x] `einsatzabschluss.md` (sieben Kapitel, Sperre), `drucken-export.md`, `wetter-pegel.md`.
- [x] Bilder für PR über Wegwerf-Spec (`pnpm -C frontend verify`), Commit.
