# Umgliedern auf der Kräfte-Tafel (PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Personen, Karten und Unterstellungen auf der Tafel der Seite „Kräfte“ umgliedern, per Maus-Ziehen und gleichwertig per Menü, mit optimistischer Anzeige, stehender Quittung und Rückgängig; dazu „Auflösen …“ im ⋮. „Entlassen …“ der ganzen Einheit folgt als PR 2 (eigener Plan).

**Architecture:** Ein neuer Server-Weg setzt Einheit und Fahrzeug einer Person in einer Transaktion mit Feld-CAS (`expected`). Abschnitt und Unterstellen gehen über den bestehenden `PATCH …/units/{eid}` mit `erwartet`. Im Client rechnet ein reiner Kern (`kraefte/tafel/umgliedernKern.ts`) Ziele, Texte und Gegenschritte; ein Hook (`useUmgliedern`) schreibt optimistisch in den Cache, fragt bei 409 über `useFeldKonflikt` und führt die Quittung. Die Tafel bekommt Bedienziele (Namen, ⋮-Untermenü) und ein `DndContext` mit `ZugPointerSensor`.

**Tech Stack:** Rust/axum/sqlx (SQLite), React 19 + antd 6 + TanStack Query, `@dnd-kit/core`, Vitest + msw, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md` (Ruben 09.12.: A + E1)

## Global Constraints

- Route englisch: `PUT /api/incidents/{id}/personnel/{ep_id}/placement`; Wire-Felder englisch (`unit_id`, `vehicle_id`, `expected`); `placement` ins Glossar `scripts/api-routen-woerter.tsv`.
- Recht: Schreibrecht Einheiten; ändert sich das Fahrzeug, zusätzlich Schreibrecht Fahrzeuge (sonst 403). Keine neue Berechtigung.
- 409 mit `grund: "veraltet"`, wenn Einheit oder Fahrzeug der Person nicht `expected` entsprechen (`src/AGENTS.md`, Statuscode-Konvention).
- Ein Fahrzeug muss zur Ziel-Einheit gehören (sonst 422 mit Grund). Ohne `vehicle_id`: die Person verlässt ihr Fahrzeug, wenn es nicht der Ziel-Einheit gehört; gehört es ihr, bleibt sie darauf. `unit_id: null` = aus der Einheit lösen und vom Fahrzeug.
- Eine ETB-Zeile je wirksamem Schritt, Text: `«<Name>» → «<Einheit>»` bzw. `«<Name>» → «<Einheit>» (<Fahrzeug>)`, `«<Name>» aus «<Einheit>» gelöst`; endende Führung wie bei `personal_zuordnen` anhängen. Unveränderter Stand schreibt und meldet nichts.
- UI-Wörter wörtlich: „In Einheit …“, „Aus Einheit lösen“, „Ansehen“, „Öffnen“, „Abschnitt“, „Ohne Abschnitt“, „Unterstellen unter …“, „Keiner Einheit unterstellt“, „Rückmeldung erfassen“, „Ablösung planen“, „Auflösen …“, „Rückgängig“, Quittung `<Was> → <Wohin>`.
- Ziehen nur mit `ZugPointerSensor` (`frontend/AGENTS.md`), nur Zeigertyp Maus; kein Ziehen Karte auf Karte.
- Farben nur aus Rollen; Blau = Bedienung/Ziel, Rot nur für „Auflösen …“.

## Review Focus

- Person zieht auf ihre eigene Karte/ihr eigenes Fahrzeug: nichts geschieht, keine Quittung, keine Anfrage.
- Zweiter Arbeitsplatz hat die Person inzwischen umgehängt, dann Rückgängig: 409, Grund in der Quittungszeile, nichts überschrieben.
- Zug endet außerhalb jedes Ziels oder mit Escape: nichts geschieht, Schleuse gibt danach frei.
- Ohne Schreibrecht Fahrzeuge: Fahrzeugzeilen sind kein Ziel, Auswahl „In Einheit …“ zeigt Fahrzeuge gesperrt mit Grund.
- „Unterstellen unter …“ bietet nie die Einheit selbst oder einen Nachfahren an (Zyklus).

---

### Task 1: Server-Weg „Person platzieren“

**Files:**
- Modify: `src/routes/einsatz_personal.rs` (Handler `platzieren`), `src/app.rs` (Route), `src/einheit/mitglied_repo.rs` (Repo-Funktion), `scripts/api-routen-woerter.tsv`, `tests/aufbewahrung_e2e.rs` (Ausnahme `snap_name` wie `personal_zuordnen`), weitere Wächter, die eine neue Route verlangen
- Test: `tests/einsatz_personal_platzieren.rs` (neu)

**Interfaces:**
- Produces: `PUT /api/incidents/{id}/personnel/{ep_id}/placement`, Body `{ unit_id: number|null, vehicle_id?: number|null, expected?: { unit_id: number|null, vehicle_id: number|null } }`, Antwort 204. SSE wie `personal_zuordnen` (neue, vorige Einheit, endende Führung, Person) plus `sse_fahrzeug` für altes und neues Fahrzeug.

- [x] **Step 1: Tests schreiben** (Namen als Satz): „platzieren setzt Einheit und Fahrzeug in einem Schritt“ (Person in A auf Fz von A → B + Fz von B: beide Spalten, eine ETB-Zeile); „platzieren ohne Fahrzeug nimmt die Person vom fremden Fahrzeug“; „platzieren ohne Fahrzeug lässt sie auf einem Fahrzeug der Ziel-Einheit“; „platzieren mit veraltetem expected ist 409 veraltet und ändert nichts“; „platzieren auf ein Fahrzeug einer anderen Einheit ist 422“; „platzieren mit unit_id null löst Einheit und Fahrzeug“; „gleicher Stand schreibt keine ETB-Zeile“; „ohne Schreibrecht Fahrzeuge ist ein Fahrzeugwechsel 403, ein reiner Einheitswechsel nicht“; „entlassene Person ist 409“.
- [x] **Step 2:** `cargo test --test einsatz_personal_platzieren` → FAIL (404).
- [x] **Step 3:** `mitglied_repo::platziere_personal_tx(conn, einsatz_id, ep_id, ziel: Platzierung, erwartet: Option<Platzierung>, von: Option<i64>) -> Result<PlatzierungErgebnis, AppError>` mit `Platzierung { einheit_id: Option<i64>, fahrzeug_id: Option<i64> }`; Führer-Bereinigung und Feldvermerk wie `zuordnen_personal_tx`. Handler mit `EinsatzSchreibzugriff<Einheiten>`, Fahrzeug-Recht im Handler prüfen, `write_retry!`, ETB in derselben Tx.
- [x] **Step 4:** Test grün, dazu `cargo test --test aufbewahrung_e2e`, `scripts/check-api-routen.sh`, `scripts/check-fmt.sh`.
- [x] **Step 5: Commit** `feat(kraefte): Person in einem Schritt in Einheit und Fahrzeug setzen (LLH-2541)`

### Task 2: Client-API und reiner Kern

**Files:**
- Modify: `frontend/src/api/einsatzPersonal.ts`
- Create: `frontend/src/kraefte/tafel/umgliedernKern.ts`, `…/umgliedernKern.test.ts`

**Interfaces:**
- Produces:
  - `platzierePerson(einsatzId: number, epId: number, ziel: Platzierung, erwartet?: Platzierung): Promise<void>`; `type Platzierung = { unit_id: number | null; vehicle_id: number | null }`.
  - `type Schritt = { art: 'person'; epId; name; von: Platzierung; nach: Platzierung } | { art: 'abschnitt'; eid; name; von: number|null; nach: number|null } | { art: 'unterstellen'; eid; name; von: number|null; nach: number|null }`.
  - `gegenschritt(s: Schritt): Schritt` (von/nach getauscht).
  - `quittungText(s: Schritt, namen: Namen): string` → „Tim Exempel → Betreuungsgruppe“, „Tim Exempel → Betreuungsgruppe (19-1)“, „Tim Exempel → Nicht eingeteilt“, „Betreuungsgruppe → Logistik“, „Betreuungsgruppe → Ohne Abschnitt“, „Betreuungsgruppe → unter Zug 1“, „Betreuungsgruppe → Keiner Einheit unterstellt“.
  - `istWirksam(s: Schritt): boolean` (von ≠ nach).
  - `personZiele(einheiten, fahrzeuge, abschnitte, ohne: number): ZielGruppe[]` (Einheiten nach Abschnitt in Tafel-Reihenfolge, je `ohne Fahrzeug` + Fahrzeuge der Einheit; ohne aufgelöste).
  - `unterstellZiele(einheiten, eid): Einheit[]` ohne `eid` und ohne Nachfahren.
  - `wendePersonAn(personal: EinsatzPersonal[], s): EinsatzPersonal[]`, `wendeEinheitAn(einheiten: Einheit[], s): Einheit[]` für die optimistische Anzeige.
  - `aufloesenFolge(karte: RasterZeile): string` → „3 Personen und 19-1 werden frei, 1 Untereinheit rückt eine Ebene hoch.“ (Einzahl/Mehrzahl, Fahrzeuge mit Funkrufkurz, Teile ohne Inhalt entfallen).

- [x] **Step 1:** Tests je Funktion mit den Werten oben, dazu `unterstellZiele` ohne Nachfahren (Zyklus), `istWirksam` false bei gleichem Stand.
- [x] **Step 2:** `pnpm exec vitest run src/kraefte/tafel/umgliedernKern.test.ts` → FAIL.
- [x] **Step 3:** Implementieren.
- [x] **Step 4:** grün.
- [x] **Step 5: Commit** `feat(kraefte): Kern fürs Umgliedern auf der Tafel (LLH-2541)`

### Task 3: Hook `useUmgliedern` mit Quittung

**Files:**
- Create: `frontend/src/kraefte/tafel/useUmgliedern.ts`, `…/useUmgliedern.test.tsx`, `frontend/src/kraefte/tafel/QuittungsZeile.tsx`

**Interfaces:**
- Consumes: Task 2.
- Produces: `useUmgliedern(einsatzId): { fuehreAus(s: Schritt): void; quittung: { text: string; fehler: string | null; laeuft: boolean } | null; rueckgaengig(): void; schliesse(): void; laeuft: boolean }`. `<QuittungsZeile quittung onRueckgaengig onSchliessen />` (`data-lfh="tafel-quittung"`).

- [x] **Step 1:** Tests (msw): optimistischer Cache vor der Antwort; Fehler setzt Cache zurück und zeigt Grund; 409 ruft Konfliktdialog; Quittung „Tim Exempel → Betreuungsgruppe“ nach Erfolg; Rückgängig schickt Gegenschritt mit `expected` = neuer Stand; 409 beim Rückgängig steht als Grund in der Zeile; Quittung verschwindet nach 10 min (Fake-Timer) und beim nächsten Schritt; unwirksamer Schritt sendet nichts.
- [x] **Step 2:** FAIL. **Step 3:** Implementieren (Invalidierung von `einsatzKeys.einheiten`, `.personal`, `.fahrzeuge`, `.etb`). **Step 4:** grün. **Step 5: Commit.**

### Task 4: Menüwege auf der Tafel

**Files:**
- Modify: `frontend/src/components/MenueAusloeser.tsx` (+Test: Untermenü `unter` und Haken `gewaehlt` je Eintrag), `frontend/src/kraefte/tafel/KraefteTafel.tsx`, `frontend/src/pages/KraefteuebersichtPage.tsx`
- Create: `frontend/src/kraefte/tafel/ZielWahl.tsx` (Dialog „In Einheit …“ / „Unterstellen unter …“ mit Suche), `frontend/src/kraefte/tafel/PersonMenue.tsx`, Tests

**Interfaces:**
- Consumes: Task 2/3.
- Produces: `TafelKontext.umgliedern?: { person: (p: RasterZeile, karte: RasterZeile | null) => readonly MenueEintrag[]; onPerson(key, p, karte) }` und Kartenmenü mit `abschnitt:<id>`/`abschnitt:ohne`, `unterstellen`, `aufloesen`.

- [x] **Step 1:** Tests: Name auf der Karte ist Knopf, Enter öffnet Menü mit „In Einheit …“, „Aus Einheit lösen“, „Ansehen“; „In Einheit …“ → Dialog → Ziel wählen ruft `fuehreAus` (drei Schritte); ⋮ zeigt „Abschnitt“ mit Untermenü, Haken am aktuellen, „Ohne Abschnitt“ zuletzt; „Auflösen …“ fragt mit Folgesatz und Knopf „Auflösen“; ohne Schreibrecht Einheiten sind die Einträge gesperrt.
- [x] **Step 2–4:** FAIL, bauen, grün. **Step 5: Commit.**

### Task 5: Ziehen

**Files:**
- Create: `frontend/src/kraefte/tafel/TafelZiehen.tsx` (DndContext, `useZiehbar`, `useZiel`, Ansagen), Test
- Modify: `KraefteTafel.tsx`

**Interfaces:**
- Produces: `ZiehDaten = { art: 'person'; epId; von: Platzierung; name } | { art: 'karte'; eid; von: number|null; name }`, `ZielDaten = { art: 'einheit'; eid } | { art: 'fahrzeug'; eid; efId } | { art: 'frei' } | { art: 'abschnitt'; abschnittId: number|null }`, `zugZuSchritt(z, ziel): Schritt | null`.

- [x] **Step 1:** Tests: `zugZuSchritt` für alle Paare (Person→Karte, →Fahrzeug, →frei; Karte→Spalte; Karte→Karte = null; Person→Spalte = null); Zug hält die Schleuse (`halten`); Fahrzeugziel ohne Recht fehlt.
- [x] **Step 2–4.** **Step 5: Commit.**

### Task 6: e2e, Regeln, Bilder

**Files:**
- Create: `frontend/e2e/kraefte-umgliedern.spec.ts`
- Modify: `frontend/src/kraefte/AGENTS.md` (Absatz „Umgliedern auf der Tafel“: Route, Gegenschritt, Quittung)

- [x] **Step 1:** e2e: Person per Menü in andere Einheit → Quittung → Rückgängig → zurück; Karte per Ziehen in andere Spalte; ETB enthält die Zeile.
- [x] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e`, e2e-Spec einzeln, alle `*.guard.test.ts`.
- [x] **Step 3:** Bilder mit Wegwerf-Spec (Menü, Untermenü Abschnitt, Ziehen, Quittung, Rückfrage Auflösen), hell und dunkel.
- [x] **Step 4: Commit**, PR gegen `alpha`.

Stand 09.12. (Umsetzung): Die ETB-Zeile belegen die Rust-Tests (`tests/einsatz_personal_platzieren.rs`),
die e2e prüft den Platz über die API. Statt `check-all --geaendert --ohne-e2e` (hängt in der
Cloud-Sitzung in der Frontend-Suite) liefen `check-all --nur schnell`, `cargo test --test
buendel_einsatz`, Vitest der berührten Bereiche samt aller Wächter und die e2e der Kräfteseite.
Abweichung vom Entwurf: `vehicle_id: null` nimmt die Person ausdrücklich vom Fahrzeug, ein fehlendes
Feld behält das Fahrzeug der Ziel-Einheit (sonst ginge Rückgängig in derselben Einheit ins Leere).
