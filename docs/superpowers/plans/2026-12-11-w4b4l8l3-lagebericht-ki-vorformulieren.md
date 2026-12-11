# Lagebericht: Abschnitte vorformulieren (KI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Knopf „Vorformulieren“ an den vier Abschnitten mit Quelle im Lagevortrag zur
Information lässt ein Sprachmodell aus dem Faktenblatt der Übernahme einen gekennzeichneten
Entwurf schreiben; ohne Anbindung „Sprachmodell“ ändert sich nichts.

**Architecture:** Neue Adapter-Art `sprachmodell` (OpenAI-kompatibel, Lauf prüft nur `GET
/models`); eine Route holt `live_kontext` und ruft über eine Naht `adapter::sprachmodell::Weg`
(im `Rahmen`, in Tests ersetzbar) `chat/completions`. Der Client schickt das Faktenblatt der
bestehenden `UebernahmeQuelle`, setzt den Text über das Formular und `vorformuliert_at` am
Abschnitt, wie `uebernommen_at`.

**Tech Stack:** Rust (axum, reqwest über `AbrufKontext`, sqlx), React/antd, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-w4b4l8l3-lagebericht-ki-vorformulieren-design.md`,
ADR-0178.

## Global Constraints

- Ins Modell nur: Abschnittsname, Faktenblatt (Body `facts`, ≤ 32 KiB nach Review, sonst 400), feste
  Anweisung aus `src/lagebericht/vorformulieren.rs`. Kein Log von `facts` oder Antwort.
- Zeitdeckel des Modellrufs der des Rahmens (20 s), Antwortdeckel 65536 Bytes (JSON), Text ≤ 4096 Zeichen.
- Nur Vorlage `lagebericht`, nur Schlüssel `gefahren_schadenlage`, `eigene_lage`,
  `lageentwicklung`, `fuehrungsprobleme`; nur Status `entwurf`; Schreibrecht `Lageberichte`.
- Route schreibt nichts. Routen englisch (`scripts/api-routen-woerter.tsv`).
- Höchstens eine Anbindung `sprachmodell` je Org (`meldung_schon_vorhanden`).
- UI-Wortlaut: Knopf „Vorformulieren“, Marke „Vorformuliert“ + DTG, Fußzeile „Vorformuliert mit
  Sprachmodell: <Abschnittsnamen, Komma>“.

## Review Focus

- Modell antwortet nicht / langsam → 30 s, dann Hinweis, Abschnitt unverändert (Task 3 Test
  `zeitueberschreitung_ist_504` mit Doppel).
- Modell liefert leeren Text oder kaputtes JSON → 502 mit Code, nichts ersetzt (Task 2
  `antwort_ohne_text_ist_ungueltig`).
- Abschnitt wird geleert → `vorformuliert_at` fällt weg, Client und Server (Task 1, Task 4).
- Org am Hub / Anbindung angehalten → Route 409, Verfügbarkeit `false` (Task 3).
- Faktenblatt zu groß → 400 vor jedem Netzruf (Task 3).

---

### Task 1: `vorformuliert_at` am Abschnitt und Fußzeile im Snapshot

**Files:**
- Modify: `src/lagebericht/mod.rs` (Struct `Abschnitt`, `normalisiere`, Tests)
- Modify: `src/vorlagendokument/mod.rs` (`Abschnittsart::vorformuliert`, `render_snapshot`)
- Regenerate: `frontend/src/api/types.generated.ts` + OpenAPI über `scripts/check-typ-codegen.sh`

**Interfaces:**
- Produces: `Abschnitt.vorformuliert_at: Option<String>` (serde default, skip if none);
  `Abschnittsart::vorformuliert(&self) -> bool` (Vorgabe `false`).

- [x] Test `leerer_abschnitt_traegt_keinen_stand_der_vorformulierung`, `vorformuliert_at_wird_utc_ohne_zone`, `snapshot_nennt_vorformulierte_abschnitte` (enthält `_Vorformuliert mit Sprachmodell: Eigene Lage_`), Abschnitt ohne Feld bleibt JSON wie bisher.
- [x] Rot sehen (`cargo test --lib lagebericht`), umsetzen, grün, Typ-Codegen, Commit.

### Task 2: Adapter-Art `sprachmodell` und Modellruf

**Files:**
- Create: `src/adapter/sprachmodell.rs` (Anfrage/Antwort, Trait `Formulierer`, `Weg`, echter Ruf)
- Create: `src/adapter/sprachmodell_art.rs` (Art: Felder `adresse` Url Pflicht, `modell` Text
  Pflicht max 200; Platz `schluessel` optional; `zweck` Versand; `http_im_lan` true; Lauf:
  `GET {adresse}/models`)
- Modify: `src/adapter/mod.rs` (Module, `Rahmen.sprachmodell: sprachmodell::Weg`),
  `src/adapter/art.rs` (`produktiv`), `src/adapter/live.rs` (`LiveKontext::request`),
  `src/routes/adapter.rs` (`meldung_schon_vorhanden`)

**Interfaces:**
- Produces: `pub struct Anfrage<'a> { pub abschnitt: &'a str, pub facts: &'a str }`;
  `pub fn build_body(modell: &str, anfrage: &Anfrage, anweisung: &str) -> serde_json::Value`;
  `pub fn parse_text(v: &serde_json::Value) -> Result<String, AdapterFehler>`;
  `pub trait Formulierer: Send + Sync { fn formuliere<'a>(&'a self, k: &'a LiveKontext, a: &'a Anfrage<'a>, anweisung: &'a str) -> BoxFuture<'a, Result<String, Fehlschlag>>; }`;
  `pub struct Weg(pub Arc<dyn Formulierer>)` mit `Default` = echt.
- [x] Unit-Tests: `body_traegt_modell_anweisung_und_fakten`, `antwort_liefert_ersten_text`,
  `antwort_ohne_text_ist_ungueltig`, Art im Verzeichnis, `url_basis_ohne_schraegstrich`.
- [x] Umsetzen, grün, Commit.

### Task 3: Routen

**Files:**
- Create: `src/lagebericht/vorformulieren.rs` (Anweisungen je Schlüssel, `QUELLEN_SCHLUESSEL`)
- Modify: `src/routes/lagebericht.rs`, `src/app.rs`, `scripts/api-routen-woerter.tsv`
- Test: `tests/lagebericht_vorformulieren.rs` (+ Eintrag im passenden Bündel `tests/buendel_lage`)

**Interfaces:**
- `GET /api/incidents/{id}/situation-reports/drafting` → `{ available: bool }` (Lesezugriff).
- `POST /api/incidents/{id}/situation-reports/{lid}/sections/{key}/draft` Body `{ facts }` →
  `{ text }`. Fehler: 404 ohne Anbindung, 409 verweigert, 422 falscher Status/Vorlage/Schlüssel,
  400 zu groß, 502 Modellfehler (Code im Text), 504 Zeit.
- [x] Tests mit Doppel-`Formulierer`: ohne Anbindung 404 + `available=false`; mit Anbindung
  Text zurück und Bericht unverändert; Fakten kommen beim Doppel an; Freigegeben → 422; Schlüssel
  `auftrag` → 422; Beobachter → 403; zu groß → 400; Doppel-Fehler → 502; angehalten → 409.
- [x] Umsetzen, grün, `scripts/check-api-routen.sh`, Commit.

### Task 4: Oberfläche

**Files:**
- Modify: `frontend/src/api/lageberichte.ts` (oder Datei der Lagebericht-Aufrufe): `ladeVorformulierenVerfuegbar`, `vorformuliereAbschnitt`
- Modify: `frontend/src/api/queryKeys.ts` (`einsatzKeys.vorformulierenVerfuegbar`)
- Modify: `frontend/src/lageberichte/standFeld.ts` (`VORFORMULIERT_FIELD`, `vorformuliertFeld`, Leeren räumt beide)
- Create: `frontend/src/lageberichte/AbschnittVorformulieren.tsx` (+ Test)
- Create: `frontend/src/lageberichte/VorformuliertMarke.tsx`
- Modify: `frontend/src/lageberichte/AbschnittUebernahme.tsx` (Freigabeprüfung wiederverwenden)
- Modify: `frontend/src/pages/LageberichtDetailPage.tsx` (werteAus/speichern, `aktion`)
- Modify: `frontend/src/lageberichte/LageberichtText.tsx` (Fußzeile)
- [x] Tests: Knopf fehlt ohne Verfügbarkeit; Klick schickt Faktenblatt und setzt Text +
  beide Stände; Rückfrage bei gefülltem Abschnitt; Fehler zeigt Hinweis, Text bleibt;
  Leeren räumt `vorformuliert_at`; Fußzeile nennt Abschnitte.
- [x] `pnpm test` der Dateien, Lint, Typecheck, Commit.

### Task 5: Doku, ADR akzeptiert, Gates, Bilder, PR

- [x] ADR-0178 `akzeptiert` mit `## Prüfung` (`verlange`/`verbiete`), `src/AGENTS.md` (Adapter: Art
  `sprachmodell`), `frontend/src/entwurf/AGENTS.md` (Vorformulieren), Anwenderdoku Kapitel
  `lageberichte` + Anbindungen, Architektur Kapitel 5/8.
- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [x] Bilder (Wegwerf-Spec, Route gemockt), PR gegen `alpha`, Zunder `review`.
