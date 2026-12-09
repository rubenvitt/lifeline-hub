# Einheit entlassen (E1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine ganze Einheit samt Untereinheiten in einem Schritt aus dem Einsatz entlassen und
auflösen, mit 10 min Rückgängig über die Quittungszeile der Kräfte-Tafel (LLH-2541, Wahl E1).

**Architecture:** Drei Routen unter `…/units/{eid}/stand-down`: `GET` (Vorschau: wer geht,
fehlt ein Recht), `POST` (in einer Transaktion je Kraft wie die Einzelroute entlassen, dann jede
Einheit des Teilbaums weich auflösen, ein ETB-Eintrag, Vorzustand an der Einheit) und
`POST …/undo` (Einheiten reaktivieren, dann je Kraft die Rücknahme der Einzelroute, was nicht
geht, steht in `ausgelassen`). Die Tafel fragt mit der Vorschau nach und zeigt die Quittung mit
Rückgängig.

**Tech Stack:** Rust/axum/sqlx (SQLite), React/antd/TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`, Abschnitt
„Entlassen einer ganzen Einheit“ (E1) und „Rückfragen“.

## Global Constraints

- Frist und Person der Rücknahme wie LLH-1922/2325: `crate::entlassung::RUECKNAHME_FRIST_MINUTEN`
  (10), nur wer entlassen hat; sonst 409.
- Bewusste Ausnahme zu LLH-1079 („aufgelöste Einheit wird nicht reaktiviert“): nur die Rücknahme
  dieser Entlassung reaktiviert.
- Ein ETB-Eintrag je Entlassen und je Rücknahme (zusätzliche Einträge, die `aufloesen_tx` selbst
  schreibt, etwa widerrufene Geräte, bleiben).
- Recht: `EinsatzSchreibzugriff<Einheiten>`; dazu Schreibrecht Personal/Fahrzeuge/Material, wenn
  die Einheit solche Kräfte hat (sonst 403 mit Grund).
- Neue Migration `0448_einheit_entlassung_vorzustand.sql` (Nummer ggf. vom Bot verschoben).
- UI-Texte: keine Bedienerklärung (LFH-1078). Rückfrage: Titel „<Name> entlassen?“, Text
  „3 Personen, 19-1 und 2 Materialposten verlassen den Einsatz.“, Knopf „Entlassen“.
- Request-DTO-Namen enden auf `…Body` (Guard `apiResponseTypen.guard.test.ts`); neue Pfadwörter
  in `scripts/api-routen-woerter.tsv`.

## Entscheidungen im Bau (meine, im Entwurf offen)

- **Umfang = Einheit und alle Untereinheiten (ganzer Teilbaum)**, auch solche mit eigenem
  Abschnitt in einer anderen Spalte; alle werden danach aufgelöst. Die Rückfrage nennt sie mit
  Namen. Grund: eine leere Untereinheit ohne Über-Einheit bliebe sonst als Rest auf der Tafel.
- **Vorschau vom Server statt Zählen auf der Karte**: die Karte zeigt Untereinheiten in anderen
  Spalten nicht; die Zahlen der Rückfrage sind die, die der Server entlässt. Der `POST` bekommt
  die Kennungen der Vorschau als `expected`, weicht der Stand ab → 409 `veraltet`.
- **Immer weich auflösen** (nie löschen), sonst gäbe es nichts zu reaktivieren.
- **Nicht zurück kommen:** Bereitstellungsraum-Belegung, laufende Schicht, gekoppelte Geräte,
  Skizzenbezüge. Was davon betroffen war, steht in `ausgelassen` (Sprechgruppen kommen zurück).

## Review Focus

- Person führt die Einheit: nach Rücknahme ist sie wieder Führer (Einheit erst reaktivieren, dann
  Personen zurücknehmen).
- Person sitzt auf einem Fahrzeug der Einheit, Material liegt auf dem Fahrzeug: nach Rücknahme
  wieder dort (Reihenfolge Entlassen: Personal, Material, Fahrzeuge; Rücknahme umgekehrt).
- Eine Kraft ist inzwischen neu disponiert oder eine Untereinheit anders gebunden: Rücknahme
  gelingt für den Rest, die Kraft steht in `ausgelassen`, kein 500, keine halbe Kraft.
- Leere Einheit (keine Kräfte): Entlassen = Auflösen mit Rückgängig, Rückfrage ohne Zahlen.
- Doppelklick auf „Entlassen“ / zweite Rücknahme: 409, nichts doppelt.

---

### Task 1: Server — Vorschau und Entlassen

**Files:**
- Create: `migrations/0448_einheit_entlassung_vorzustand.sql` (`ALTER TABLE einsatz_einheit ADD COLUMN entlassung_vorzustand TEXT;`)
- Create: `src/einheit/entlassung.rs` (Sammeln, Entlassen-Tx, Rücknahme-Tx, Vorzustand-Typ)
- Modify: `src/einheit/mod.rs` (Modul, ETB-Texte), `src/entlassung.rs` (`VorzustandTabelle::Einheit`, `gemerkter_vorzustand_tx`), `src/einheit/repo.rs` (`Aufloesung::Entlassen`: wie `Aufloesen`, aber nie löschen), `src/routes/einsatz_einheit.rs` (Handler), `src/app.rs`, `src/einsatz/modul.rs` (PFAD_KEY → `einheiten`), `scripts/api-routen-woerter.tsv`, OpenAPI-Registrierung wie die Nachbarn
- Test: `tests/einheit_entlassen.rs` (+ Eintrag in `tests/buendel_einsatz/main.rs`, wie `einsatz_personal_platzieren`)

**Interfaces (Produces):**
- `GET /api/incidents/{id}/units/{eid}/stand-down` → `EinheitEntlassungVorschau { einheiten: Vec<EinheitKurz{id,name}> /* Teilbaum, Wurzel zuerst */, personal: Vec<i64>, fahrzeuge: Vec<FahrzeugKurz{id,funkrufname}>, material: Vec<i64>, gesperrt: Option<String> /* fehlendes Modulrecht in Worten */ }`; aufgelöst → 409.
- `POST /api/incidents/{id}/units/{eid}/stand-down` Body `EinheitEntlassungBody { expected: Option<EinheitEntlassungErwartet { personal: Vec<i64>, vehicles: Vec<i64>, material: Vec<i64>, units: Vec<i64> }> }` → 200 `EinheitEntlassungAntwort { ruecknahme_bis: String }`; abweichende Mengen (sortiert verglichen) → 409 `veraltet`.
- Vorzustand (JSON an der Wurzel-Einheit): `entlassen_at`, `entlassen_von`, je Einheit `{id, ueber_einheit_id, sprechgruppen: Vec<i64>}`, Kennungen personal/fahrzeuge/material, Flags `br`, `schicht`, `geraete` für `ausgelassen`.

- [x] Tests zuerst: Vorschau zählt Teilbaum; Entlassen setzt alle Kräfte auf entlassen (je mit gemerktem Vorzustand), alle Einheiten aufgelöst (nicht gelöscht), genau ein neuer ETB-Eintrag „Einheit «X» entlassen: 3 Personen, 19-1, 2 Materialposten.“ (Untereinheiten: „, mit «Trupp 2»“), verknüpft mit der Einheit; 409 bei abweichendem `expected`; 403 ohne Fahrzeugrecht bei Einheit mit Fahrzeug; leere Einheit wird weich aufgelöst.
- [x] Umsetzen: Reihenfolge Personal → Material → Fahrzeuge → Einheiten von unten nach oben (`aufloesen_tx(.., Aufloesung::Entlassen)`); je Kraft dieselben `_tx`-Funktionen und `merke_vorzustand_tx` wie die Einzelrouten, ohne deren ETB; Live nach dem Commit wie die Einzelrouten (Einheit, Kinder, Personal, Fahrzeug, Material, BR, Ablösung, Geräte).
- [x] `cargo test --test buendel_einsatz einheit_entlassen` grün, Commit.

### Task 2: Server — Rücknahme

**Files:** wie Task 1 (`src/einheit/entlassung.rs`, Handler, Route), Test `tests/einheit_entlassen.rs`

**Interfaces (Produces):** `POST /api/incidents/{id}/units/{eid}/stand-down/undo` (kein Body) → 200 `EinheitEntlassungRuecknahmeAntwort { ausgelassen: Vec<RuecknahmeAusgelassen> }`.

- [x] Tests zuerst: Rücknahme stellt Einheiten (aktiv, Über-Einheit, Sprechgruppen), Personen (Einheit, Fahrzeug, Führung), Fahrzeuge und Material her; ein ETB „Entlassung der Einheit «X» zurückgenommen[, ohne …].“; andere Person → 409; nach Frist → 409; zweite Rücknahme → 409; eine inzwischen neu disponierte Person steht in `ausgelassen`, der Rest kommt zurück; BR/Schicht/Gerät stehen in `ausgelassen`, wenn betroffen.
- [x] Umsetzen: Riegel (gemerkter Vorzustand, Person, Frist), Einheiten oben nach unten reaktivieren (`aufgeloest_at/aufgeloest_von = NULL`, `besetzung_festgehalten = 0`, Über-Einheit, Sprechgruppen, Entlassung der Zeitachse streichen mit `GRUND_RUECKNAHME`), dann Fahrzeuge → Material → Personal je über die Rücknahme der Einzelroute in einem Savepoint; ein Fehler der Kraft (409/422/403) wird Rollback des Savepoints und `ausgelassen`. Vorzustand leeren.
- [x] Tests grün, Commit.

### Task 3: Client — API und Tafel

**Files:**
- Modify: `frontend/src/api/einheiten.ts` (`ladeEinheitEntlassung(einsatzId, eid): Promise<EinheitEntlassungVorschau>`, `entlasseEinheit(einsatzId, eid, erwartet): Promise<{ruecknahme_bis: string}>`, `nimmEinheitEntlassungZurueck(einsatzId, eid): Promise<{ausgelassen: RuecknahmeAusgelassen[]}>`), `frontend/src/api/types.ts`
- Modify: `frontend/src/kraefte/tafel/useTafelUmgliedern.tsx` (⋮ „Entlassen …“ vor „Auflösen …“, gefahr; Rückfrage-Modal mit Vorschau), `umgliedernKern.ts` (`entlassenFolge(v: EinheitEntlassungVorschau): string`), `useUmgliedern.ts` (Quittung für Entlassung: `zeigeEntlassung(eid, name)`; Rückgängig ruft `nimmEinheitEntlassungZurueck`; mit `ausgelassen` bleibt die Zeile ohne Rückgängig mit „wieder im Einsatz, ohne …“), `QuittungsZeile.tsx` (`endgueltig`)
- Test: `umgliedernKern.test.ts` (`entlassenFolge`), `KraefteuebersichtPage.test.tsx` (Menü → Rückfrage mit Vorschau → `entlasseEinheit` mit expected → Quittung → Rückgängig), `frontend/e2e/kraefte-umgliedern.spec.ts` (Entlassen + Rückgängig gegen den echten Server)

- [x] Tests zuerst, dann umsetzen; Rückfrage: Laden zeigt Spinner, `gesperrt` sperrt den Knopf mit Grund, 409 zeigt „Zwischenzeitlich geändert“ und lädt die Vorschau neu.
- [x] tsc, oxlint, prettier, Vitest der Tafel + Guards, e2e-Spec grün; Commit.

### Task 4: Doku, Bilder, PR

- [x] `docs/anwender/kapitel/meldebild.md`: Absatz „Einheit entlassen“ (Rückfrage, Rückgängig 10 min, was nicht zurückkommt); `frontend/src/kraefte/AGENTS.md` Satz zu E1.
- [x] Bilder (Rückfrage, Quittung) hell/dunkel nach `/mnt/project-files/llh-2541/bilder/`.
- [x] Gates, Push, PR gegen alpha, Thread LLH-2542 benachrichtigen.

**Stand 09.12.:** Umgesetzt. Abweichungen im Bau: Material auf einem Fahrzeug des Teilbaums geht mit; „Entlassen …“ steht nicht rot (umkehrbar, Menüfarbe-Wächter LLH-1722); Fernmeldeskizze steht bei Betroffenheit in `ausgelassen`; der Arbeitsplatz reicht die Quittung über den Navigationszustand `TafelRueckkehr` an die Tafel.
