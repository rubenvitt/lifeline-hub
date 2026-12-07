# ETB wahlweise nach Ereigniszeit ordnen — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die ETB-Zeitachse lässt sich am Gerät zwischen „nach Nr.“ und „nach Zeit“ umschalten; der Server ordnet und blättert in beiden Ordnungen lückenlos, der Druck bleibt nach Nummer.

**Architecture:** Der Server bekommt einen Listenparameter `ordnung` und in der Zeit-Ordnung einen Keyset-Cursor auf `(ereigniszeit, lfd_nr)`, adressiert über die Kennung des Randeintrags. Der Client hält die Wahl in einem Gerätespeicher, gibt sie in Query-Key und Abfrage, und die Zeitachse passt Lesemarke, Bildlauf und einen Hinweis auf fremde Nachträge an.

**Tech Stack:** Rust (axum, sqlx/SQLite), React/TypeScript (TanStack Query, antd), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-vx4o4v8t-etb-ordnung-ereigniszeit-design.md` (freigegeben 07.12.2026, O1: Hinweis unten)

Zunder: https://zunder.rubeen.dev/#/aufgabe/vx4o4v8t6dthgsiapwg90s4l (LLH-2289)

## Global Constraints

- Vorgabe ohne gespeicherte Wahl: `nr`. Ohne Wahl ändert sich am heutigen Verhalten nichts (auch kein Query-Key).
- Wire-Felder der Liste deutsch wie der bestehende Typ: `ordnung` (`nr` | `zeit`), Cursor `before_eintrag`, `bis_eintrag`, `after_eintrag`, `ab_eintrag` (Kennungen).
- Unbekannter Wert von `ordnung` → 400 (`AppError::Validation`); Cursor der falschen Ordnung, mehr als ein Cursor oder unbekannte bzw. fremde Cursor-Kennung → 422.
- `ordnung` ist kein Filtermerkmal: `filter_merkmale`, `filter_bedingung`, `anzahl`, `zaehle` und alle Zähler sehen es nicht.
- Jede Seite kommt „neueste zuerst“ (in der Zeit-Ordnung: späteste Ereigniszeit, bei Gleichstand höhere Nr. zuerst).
- Gerätespeicher-Schlüssel `lifeline.etb.ordnung`, Zugriff nur über `lib/sichererSpeicher`.
- Druck (`EtbDruckPage`, `ladeEtbVollstaendig`) und Archiv-Akte lesen die Wahl nie.
- Texte: Umschalter-Name „Ordnung der Zeitachse“, Werte „Nr.“ / „Zeit“, Beschreibungen „nach laufender Nummer“ / „nach Ereigniszeit“; Kopfmerkmal „nach Zeit“; Hinweis „1 Nachtrag weiter oben“ / „n Nachträge weiter oben“, Aktion „zeigen“; Marke „Neu“ (bestehende `Status`-Marke wie in `LagemeldungenPage`).
- Bezeichner nach `AGENTS.md`, „Bezeichner-Sprache“ (Fachwort deutsch, Technik englisch); Prosa deutsch.
- Gerätestore nach Muster `anzeige/zeitDarstellungStore.ts`.

## Review Focus

1. **Gleichstand der Ereigniszeit über eine Seitengrenze** — zwei Einträge mit derselben Sekunde auf zwei Seiten: keiner fehlt, keiner doppelt. Test in Task 1 (`zeit_ordnung_gleichstand_ueber_seitengrenze`).
2. **Cursor-Kennung aus einem anderen Einsatz** — darf weder fremde Lage verraten noch eine Seite liefern: 422. Test in Task 1 (`zeit_cursor_aus_fremdem_einsatz_ist_422`).
3. **Speicher gesperrt (gehärteter Rechner)** — Umschalten wirkt bis zum Neuladen, nichts wirft im Render. Test in Task 2 (`ordnungStore` „versagender Speicher“).
4. **Live-Ereignis während Zeit-Ordnung und Fenster ohne Kopf** — ein fremder Nachtrag wird nicht still verschluckt: Hinweis unten nur, wenn er über gezeigten Zeilen landet. Test in Task 4 (`nachtraegeOberhalb`).
5. **Wechsel der Ordnung mit offenem `?eintrag=`** — Sprung landet in der neuen Ordnung am Ziel, nicht am Kopf. Test in Task 3 (Seitenlogik `sprungAnker`).

---

### Task 1: Server — Ordnung und Zeit-Cursor in der Liste

**Files:**
- Modify: `src/etb/repo.rs` (`EtbFilter` ~743, `abfrage` ~883; neues `pub enum EtbOrdnung`)
- Modify: `src/routes/etb.rs` (`EtbAbfrageParams` ~435, `liste` ~460)
- Create: `tests/etb_ordnung.rs`
- Modify: `tests/buendel_kommunikation/main.rs` (Modul eintragen wie `etb_zaehler`)
- Ggf. Create: `migrations/NNNN_etb_ereigniszeit_lfd_index.sql` (nur nach Messung, Step 6)

**Interfaces:**
- Produces (Wire): `GET /api/incidents/{id}/etb?ordnung=zeit&{before_eintrag|bis_eintrag|after_eintrag|ab_eintrag}=<id>&limit=n`. `before_eintrag`: `<`, absteigend; `bis_eintrag`: `<=`, absteigend; `after_eintrag`: `>`, aufsteigend gelesen, umgedreht; `ab_eintrag`: `>=`, aufsteigend gelesen, umgedreht. Vergleich jeweils auf dem Paar `(ereigniszeit, lfd_nr)` des Cursor-Eintrags im selben Einsatz.
- Produces (Rust): `pub enum EtbOrdnung { Nr, Zeit }` mit `parse(&str) -> Option<Self>`; `EtbFilter` bekommt `ordnung: EtbOrdnung` und `zeit_cursor: Option<ZeitCursor>` mit `pub enum ZeitCursor { Before(i64), Bis(i64), After(i64), Ab(i64) }`.

- [x] **Step 1: Zeitformat prüfen.** Alle Schreibwege von `etb_eintrag.ereigniszeit` finden (`grep -rn "ereigniszeit" src --include=*.rs | grep -i "insert\|bind"`) und belegen, dass jeder `YYYY-MM-DD HH:MM:SS` (UTC, über `normalisiere_zeit` o. ä.) schreibt: Erfassung, Puffer-Nachlauf, Systemeinträge, Instanz-Spiegel, Demo-Import. Weicht einer ab: **anhalten**, Befund als Kommentar an die Zunder-Aufgabe, Status `feedback`.

- [x] **Step 2: Failing tests schreiben** in `tests/etb_ordnung.rs` (Helfer wie in `tests/etb_zaehler.rs`: `aufbau`, `erfassen`, `anfrage`; Einträge mit expliziter `ereigniszeit`, ein Nachtrag = späte Erfassung mit früher Zeit):
  - `zeit_ordnung_liefert_spaeteste_ereigniszeit_zuerst` — Nr. 1 (08:00), Nr. 2 (09:00), Nr. 3 (07:30, Nachtrag): `?ordnung=zeit` → `lfd_nr` `[2, 1, 3]`; ohne `ordnung` → `[3, 2, 1]`.
  - `zeit_ordnung_gleichstand_ueber_seitengrenze` — drei Einträge mit derselben Sekunde und einer davor; `limit=2` blättern mit `before_eintrag=<id der letzten>` bis leer; Vereinigung = volle Abfrage, ohne Doppelte, Gleichstand in absteigender Nr.
  - `zeit_ordnung_blaettert_lueckenlos_in_beide_richtungen` — sechs Einträge mit gemischten Zeiten; alle Seiten nach unten (`before_eintrag`) und von der ältesten nach oben (`after_eintrag`) ergeben dieselbe Folge wie `limit=100`.
  - `bis_und_ab_eintrag_schliessen_den_cursor_ein` — `bis_eintrag=k` beginnt mit `k`; `ab_eintrag=k` endet (letztes Element) mit `k`.
  - `zeit_ordnung_mit_filtern` — `typ=meldung`, `ohne_system=true`, `von`/`bis` kombiniert mit `ordnung=zeit`: dieselbe Menge wie ohne `ordnung`, nur anders geordnet.
  - `ordnung_aendert_zaehler_nicht` — `/etb/count` und `/etb/counts` mit und ohne `ordnung=zeit` gleich.
  - `unbekannte_ordnung_ist_400` — `ordnung=typ` → 400.
  - `cursor_kombinationen_sind_422` — `ordnung=zeit&before_lfd_nr=3`, `before_eintrag=1` ohne `ordnung`, `ordnung=zeit&before_eintrag=1&after_eintrag=2` → je 422.
  - `zeit_cursor_aus_fremdem_einsatz_ist_422` — Kennung eines Eintrags aus Einsatz B als `before_eintrag` in Einsatz A → 422; ebenso eine nicht vorhandene Kennung.

- [x] **Step 3: Tests laufen lassen, Fehlschlag sehen.**
  Run: `cargo test --test buendel_kommunikation etb_ordnung`
  Expected: FAIL (Parameter unbekannt bzw. Reihenfolge nach Nr.)

- [x] **Step 4: Implementieren.** `EtbAbfrageParams` um `ordnung: Option<String>`, `before_eintrag`, `bis_eintrag`, `after_eintrag`, `ab_eintrag: Option<i64>` erweitern; in `liste` zuerst `ordnung` parsen (`parse_enum_opt`, 400), dann die Kombination prüfen (422, Text nennt die Felder). `repo::abfrage`: in `EtbOrdnung::Zeit` den Cursor als Row-Value-Vergleich gegen `(SELECT ereigniszeit, lfd_nr FROM etb_eintrag WHERE id = ? AND einsatz_id = ?)` und `ORDER BY e.ereigniszeit {DESC|ASC}, e.lfd_nr {DESC|ASC}`; aufsteigende Lesungen umdrehen wie heute bei `after_lfd_nr`. Fehlt der Cursor-Eintrag im Einsatz, vor der Abfrage 422 (`AppError::UnprocessableEntity`) — eine eigene `SELECT 1`-Prüfung, damit eine leere Seite kein Listenende vortäuscht. Doc-Kommentare an `abfrage` und `liste` auf beide Ordnungen umschreiben (der alte Satz „Anzeige-Sortierung … clientseitig“ entfällt). Falls `EtbAbfrageParams` utoipa-Parameter dokumentiert: die neuen Felder mitdokumentieren.

- [x] **Step 5: Tests grün.**
  Run: `cargo test --test buendel_kommunikation etb_ordnung` und `cargo test --test buendel_kommunikation etb_zaehler`
  Expected: PASS

- [x] **Step 6: Indexwahl messen.** `EXPLAIN QUERY PLAN` der beiden Zeit-Abfragen (mit und ohne Cursor, DESC und ASC) auf einer Test-DB. Steht dort `USE TEMP B-TREE FOR ORDER BY`, Migration `CREATE INDEX idx_etb_einsatz_ereigniszeit_lfd ON etb_eintrag(einsatz_id, ereigniszeit, lfd_nr)` nach `migrations/AGENTS.md` (Nummernvergabe) anlegen und erneut messen. Ergebnis als Satz in den Commit-Body.

- [x] **Step 7: Commit**
```bash
git add src/etb/repo.rs src/routes/etb.rs tests/etb_ordnung.rs tests/buendel_kommunikation/main.rs migrations/
git commit -m "feat(etb): Liste wahlweise nach Ereigniszeit mit Keyset-Cursor (LLH-2289)"
```

### Task 2: Client-Daten — API, Cursor, Gerätewahl, Offline-Positivliste

**Files:**
- Modify: `frontend/src/api/etb.ts` (`EtbAbfrage`, `listeEtb`)
- Modify: `frontend/src/etb/seitenfenster.ts` (+ Test daneben)
- Create: `frontend/src/etb/ordnungStore.ts`, `frontend/src/etb/ordnungStore.test.ts`
- Modify: `frontend/src/components/listenFenster.ts` (`zuAnker`), Test daneben
- Modify: `frontend/src/api/queryKeys.ts` (`ETB_FESTE_FILTERFELDER`), `queryKeys.test.ts`
- Modify: `frontend/src/offline/geraetRaeumung.ts` (`GERAETESPEICHER`)
- Test: Druck liest die Wahl nicht — `frontend/src/pages/EtbDruckPage.test.tsx` (bestehend erweitern oder anlegen)

**Interfaces:**
- Consumes: Wire aus Task 1.
- Produces:
  - `export type EtbOrdnung = 'nr' | 'zeit'` (in `api/etb.ts`); `EtbAbfrage` + `ordnung?: EtbOrdnung; before_eintrag?: number; bis_eintrag?: number; after_eintrag?: number; ab_eintrag?: number`. `listeEtb` schreibt `ordnung` nur bei `'zeit'`. `zaehleEtb` und `filterParameter` nehmen `ordnung` nie auf.
  - `export interface EtbZeitCursor { id: number; einschliessend: boolean }`; `export const ETB_CURSOR_ZEIT: CursorAdapter<{ id: number }, EtbZeitCursor>` (`cursor: e => ({ id: e.id, einschliessend: false })`, beide `einschliessend*` setzen `einschliessend: true`).
  - `export function etbSeitenAbfrageZeit(param: FensterParam<EtbZeitCursor>): Pick<EtbAbfrage, 'before_eintrag' | 'bis_eintrag' | 'after_eintrag' | 'ab_eintrag' | 'limit'>` — `aelter` → `before_eintrag` bzw. `bis_eintrag` (einschließend), `neuer` → `after_eintrag` bzw. `ab_eintrag`; `limit` über `seitenLimit`.
  - `export function etbListenFilter(filter: EtbFilterWerte, ordnung: EtbOrdnung): EtbFilterWerte & { ordnung?: 'zeit' }` — hängt `ordnung: 'zeit'` nur in der Zeit-Ordnung an (Key der Vorgabe unverändert).
  - `ordnungStore.ts`: `export function useEtbOrdnung(): EtbOrdnung`, `export function setzeEtbOrdnung(o: EtbOrdnung): void`, `export function leseEtbOrdnung(): EtbOrdnung`.
  - `listenFenster.ts`: `export async function zuAnker<T, C>(qc: QueryClient, schluessel: QueryKey, ladeSeite: () => Promise<T[]>, param: FensterParam<C>): Promise<boolean>`; `zumKopf` ruft `zuAnker(…, undefined)` (Verhalten unverändert).

- [x] **Step 1: Failing tests schreiben**
  - `ordnungStore.test.ts`: ohne Eintrag → `'nr'`; `setzeEtbOrdnung('zeit')` → `leseEtbOrdnung() === 'zeit'` und Speicher `lifeline.etb.ordnung = 'zeit'`; ungültiger Speicherwert → `'nr'`; **versagender Speicher** (`sicherSchreiben` wirft/liefert false, Muster aus `zeitDarstellungStore`-Test) → Wahl gilt trotzdem im Modul.
  - `seitenfenster.test.ts`: `etbSeitenAbfrageZeit(undefined)` → `{ limit: SEITENGROESSE }`; `{ aelter: { id: 7, einschliessend: false } }` → `{ before_eintrag: 7, limit }`; einschließend → `{ bis_eintrag: 7 }`; `{ neuer: … }` → `after_eintrag`/`ab_eintrag` mit `limit: SEITENGROESSE + 1`. `etbListenFilter({ typ: 'meldung' }, 'nr')` ist `{ typ: 'meldung' }` (gleiches Objekt-Shape, kein `ordnung`-Schlüssel); mit `'zeit'` `{ typ: 'meldung', ordnung: 'zeit' }`.
  - `queryKeys.test.ts`: `istFesteEtbAnsicht(['etb', 1, { ordnung: 'zeit', limit: 50 }])` → `true`.
  - `listenFenster`-Test: `zuAnker` setzt `pages: [seite], pageParams: [param]`; `zumKopf` weiter `pageParams: [undefined]`.
  - Druck: `EtbDruckPage` ruft `ladeEtbVollstaendig` ohne `ordnung`, auch wenn `setzeEtbOrdnung('zeit')` gesetzt ist.

- [x] **Step 2: Fehlschlag sehen.**
  Run: `mise exec -- pnpm -C frontend exec vitest run src/etb/ordnungStore.test.ts src/etb/seitenfenster.test.ts src/api/queryKeys.test.ts src/components/listenFenster.test.ts src/pages/EtbDruckPage.test.tsx`
  Expected: FAIL

- [x] **Step 3: Implementieren** nach den Interfaces; `GERAETESPEICHER` um `{ ort: 'localStorage lifeline.etb.ordnung', datei: 'etb/ordnungStore.ts', … }` im Format der Nachbarn ergänzen; `ETB_FESTE_FILTERFELDER` um `'ordnung'`.

- [x] **Step 4: Tests grün** (Kommando aus Step 2), dazu `mise exec -- pnpm -C frontend exec vitest run src/offline` → PASS.

- [x] **Step 5: Commit**
```bash
git commit -am "feat(etb): Gerätewahl der Ordnung, Zeit-Cursor und Anker im Fenster (LLH-2289)"
```

### Task 3: Seite — Abfrage, Umschalten, Sprung, eigener Eintrag

**Files:**
- Modify: `frontend/src/pages/EtbPage.tsx` (Query ~285, Sprung ~598, `zumKopf`/`erfassenUndZeigen`/`pruefeAusserhalb` ~765–800)
- Create: `frontend/src/etb/ordnungSprung.ts` + Test (reine Entscheidungen der Seite)

**Interfaces:**
- Consumes: `useEtbOrdnung`, `etbListenFilter`, `ETB_CURSOR`/`ETB_CURSOR_ZEIT`, `etbSeitenAbfrage`/`etbSeitenAbfrageZeit`, `zuAnker` (Task 2).
- Produces:
  - `export function sprungAnker(ordnung: EtbOrdnung, richtung: 'da' | 'aelter' | 'neuer' | 'fehlt', zielId: number): FensterParam<EtbZeitCursor> | null` — in `'zeit'` und nicht `'da'` → `{ aelter: { id: zielId, einschliessend: true } }`, sonst `null` (Nummer-Ordnung blättert wie heute).
  - `export function eigeneZeileZiel(zeilenInLesefolge: readonly { schluessel: string }[], eigenerSchluessel: string): 'ende' | 'zeile'` — `'ende'`, wenn der eigene Eintrag die letzte gesendete Zeile ist, sonst `'zeile'`.

- [x] **Step 1: Failing tests** in `ordnungSprung.test.ts`: `sprungAnker('nr', 'aelter', 5)` → `null`; `sprungAnker('zeit', 'da', 5)` → `null`; `sprungAnker('zeit', 'aelter', 5)` und `('zeit', 'fehlt', 5)` → `{ aelter: { id: 5, einschliessend: true } }`. `eigeneZeileZiel([a, b, eigen], 'eigen')` → `'ende'`; `([a, eigen, b], 'eigen')` → `'zeile'`.

- [x] **Step 2: Fehlschlag sehen.** Run: `mise exec -- pnpm -C frontend exec vitest run src/etb/ordnungSprung.test.ts` → FAIL

- [x] **Step 3: Implementieren.**
  - `ordnung = useEtbOrdnung()`; Listenschlüssel `einsatzKeys.etbListe(einsatzId, etbListenFilter(filter, ordnung))`; `queryFn` und `fensterOptionen` je Ordnung (`ETB_CURSOR` + `etbSeitenAbfrage` bzw. `ETB_CURSOR_ZEIT` + `etbSeitenAbfrageZeit`), `ordnung` in `listeEtb` mitgeben. Zähler-Abfragen unverändert.
  - Sprung: in der Zeit-Ordnung statt `sprungRichtung`-Blättern `zuAnker(qc, schluessel, () => listeEtb(…, { bis_eintrag: zielId }), sprungAnker(…))`, danach Hervorhebung wie heute; Ausweg „Systemeinträge einblenden“ unverändert, wenn der Anker-Abruf 422 liefert und `ohne_system` gilt (Eintrag kann ausgeblendet sein), sonst Param räumen.
  - `erfassenUndZeigen`: nach `erfassen` und ggf. `zumKopf` in der Zeit-Ordnung `eigeneZeileZiel` prüfen; `'zeile'` → `setHervorhebung` auf den eigenen Eintrag statt `zumEnde()`; liegt er nicht im Fenster, den Anker-Weg des Sprungs nehmen.
  - `pruefeAusserhalb` in der Zeit-Ordnung: Abruf ohne Cache `listeEtb(einsatzId, { ...filter, limit: 1, before_lfd_nr: angenommen.lfd_nr + 1 })` (Nummer-Ordnung) und prüfen, ob die erste Zeile der eigene Eintrag ist; Nummer-Ordnung unverändert.
  - Umschalten der Ordnung räumt Hervorhebung und offenes Bündel (neuer Schlüssel lädt vom Kopf).

- [x] **Step 4: Tests grün** (Step 2), dazu `mise exec -- pnpm -C frontend exec vitest run src/pages/EtbPage` → PASS.

- [x] **Step 5: Commit**
```bash
git commit -am "feat(etb): Seite lädt, springt und zeigt den eigenen Eintrag in beiden Ordnungen (LLH-2289)"
```

### Task 4: Zeitachse — Marke „Neu“, Bündel, Hinweis auf fremde Nachträge, „anzeigen“

**Files:**
- Modify: `frontend/src/etb/lesemarkeModell.ts` (+ Test)
- Modify: `frontend/src/etb/zeitachseModell.ts` (+ Test)
- Modify: `frontend/src/etb/EtbZeitachse.tsx` (Props, Bündel ~435, Sammelbanner ~895, Zeilen-Meta ~1132)
- Modify: `frontend/src/pages/EtbPage.tsx` (`lesemarkeImFenster` ~717: in `'zeit'` keine Linie; Props an die Zeitachse)

**Interfaces:**
- Consumes: `EtbOrdnung` (Task 2).
- Produces:
  - `export function istUngelesen(e: EtbEintragAnzeige, marke: EtbLesemarke | undefined, opt: { eigeneBenutzerId: number | null | undefined; ohneSystem: boolean }): boolean` — `true` genau, wenn `marke?.gesichtet_lfd_nr != null && e.lfd_nr > marke.gesichtet_lfd_nr && e.erfasser_id !== opt.eigeneBenutzerId && !(opt.ohneSystem && e.typ === 'system')` (spiegelt `src/etb/lesemarke.rs:laden`).
  - `export function nachtraegeOberhalb(zeilen: readonly EtbZeile[], gezeigt: ReadonlySet<string>, eigeneClientIds: ReadonlySet<string>, eigeneBenutzerId?: number | null): EtbEintragAnzeige[]` — `zeilen` in Lesefolge (älteste zuerst); liefert neue fremde Einträge (Schlüssel nicht in `gezeigt`, nicht `hierGeschrieben`), nach denen mindestens eine Zeile aus `gezeigt` folgt; in Lesefolge.
  - `export function nachtragHinweisText(n: number): string` — `'1 Nachtrag weiter oben'` / `` `${n} Nachträge weiter oben` ``.
  - `EtbZeitachse`-Props: `ordnung: EtbOrdnung`, `ungelesen?: (e: EtbEintragAnzeige) => boolean`.

- [x] **Step 1: Failing tests**
  - `lesemarkeModell.test.ts`, `istUngelesen`: Marke 10, fremder Eintrag Nr. 11 → `true`; eigener Nr. 11 → `false`; Nr. 10 → `false`; ohne Marke → `false`; Systemeintrag Nr. 12 mit `ohneSystem: true` → `false`, mit `false` → `true`.
  - `zeitachseModell.test.ts`, `nachtraegeOberhalb`: gezeigt `{a, b}`, Zeilen `[a, n1, b]` (n1 fremd) → `[n1]`; `[a, b, n2]` → `[]` (unten, das Mitlaufen zeigt ihn); `[a, eigen, b]` → `[]`; `[n1, a, n3, b]` → `[n1, n3]`. `nachtragHinweisText(1)`/`(3)` wie oben.
  - `EtbZeitachse.render.test.tsx` (bestehend erweitern): in `ordnung='zeit'` mit `ungelesen` trägt die Zeile „Neu“, und keine Lesemarken-Linie wird gerendert; ein „Neu“-Systemeintrag bricht ein Bündel (drei schlichte Systemeinträge, der mittlere ungelesen → kein Bündel über ihn hinweg); in `'nr'` ändert sich nichts (keine „Neu“-Marke).

- [x] **Step 2: Fehlschlag sehen.** Run: `mise exec -- pnpm -C frontend exec vitest run src/etb/lesemarkeModell.test.ts src/etb/zeitachseModell.test.ts src/etb/EtbZeitachse.render.test.tsx` → FAIL

- [x] **Step 3: Implementieren.**
  - Seite: in `'zeit'` `markeInAchse = false`; `ungelesen` aus `istUngelesen` mit `lesemarkeQuery.data`, eigener Benutzer-ID und `filter.ohne_system` (dieselbe Lesemarke, die die Seite schon lädt).
  - Zeitachse: Zeilen-Meta setzt vorn `<Status groesse="klein" ton="bedien" wort="Neu" />` (wie `LagemeldungenPage`), wenn `ordnung === 'zeit' && ungelesen?.(e)`; `brichtNach` bricht zusätzlich nach einer solchen Zeile.
  - Hinweis O1: nur in `'zeit'`, nur am Ende und nicht eingefroren. Die Zeitachse merkt die Schlüssel der zuletzt gezeigten gesendeten Zeilen (Ref, nach dem Render fortgeschrieben, solange am Ende). `nachtraegeOberhalb` über die sichtbaren Zeilen; ist die Liste nicht leer, steht an der Stelle des `Sammelbanner` (gleiche Komponente, gleiche Fläche, nie gleichzeitig mit dem Zufluss-Banner; der Zufluss gewinnt) `nachtragHinweisText(n)` mit Aktion „zeigen“: rollt zur obersten Zeile der Liste (`scrolleZurZeile(`eintrag-${id}`)`, Hervorhebung) und nimmt die Einträge in `gezeigt` auf. Gesichtete (nicht mehr `ungelesen`) fallen heraus.
  - „Zur Marke springen“ (Lesemarken-Banner) in `'zeit'`: zur ersten Zeile in Lesefolge, für die `ungelesen` gilt; gibt es im Fenster keine, wie heute zum Eintrag der Marke. Test im Render-Test: Banner-Aktion rollt zur ersten ungelesenen Zeile.
  - „anzeigen“ am Sammelbanner in `'zeit'`: liegt die jüngste freigegebene Zeile nicht am Ende (`eigeneZeileZiel` aus Task 3 auf ihren Schlüssel), zu ihr rollen und hervorheben statt `onZumEnde`.

- [x] **Step 4: Tests grün** (Step 2) und `mise exec -- pnpm -C frontend exec vitest run src/etb` → PASS.

- [x] **Step 5: Commit**
```bash
git commit -am "feat(etb): Marke „Neu“ und Hinweis auf Nachträge in der Zeit-Ordnung (LLH-2289)"
```

### Task 5: Bedienung — Umschalter, Menü, Spaltenkopf, Kopfmerkmal, e2e

**Files:**
- Modify: `frontend/src/etb/EtbFilterleiste.tsx` (Prop `hinten?: ReactNode` nach dem Volltext) oder Segmentleiste über `mitte`/eigene Gruppe — Builder wählt, Ergebnis: ab `md` am Ende der Leiste
- Create: `frontend/src/etb/EtbOrdnungWahl.tsx` (Segmentleiste)
- Modify: `frontend/src/pages/EtbPage.tsx` (Filterleiste, Menü „Weitere“ ~1060, Kopf-Meta ~1123)
- Modify: `frontend/src/etb/EtbSpaltenzeile.tsx` (`EtbSpaltenkopf` Prop `ordnung`)
- Create: `frontend/e2e/etb-ordnung.spec.ts`

**Interfaces:**
- Consumes: `useEtbOrdnung`, `setzeEtbOrdnung` (Task 2).
- Produces: `export default function EtbOrdnungWahl(): JSX.Element` (liest und setzt den Store selbst); `EtbSpaltenkopf({ klebt, ordnung }: { klebt: boolean; ordnung: EtbOrdnung })`.

- [x] **Step 1: Failing tests**
  - `EtbOrdnungWahl.test.tsx`: Segmentleiste mit Name „Ordnung der Zeitachse“, Optionen „Nr.“ (Beschreibung „nach laufender Nummer“) und „Zeit“ („nach Ereigniszeit“), Klick auf „Zeit“ → `leseEtbOrdnung() === 'zeit'`.
  - `EtbSpaltenzeile.test.tsx`: `ordnung='zeit'` → Pfeil an der Zeit-Spalte, nicht an „Nr.“; `'nr'` umgekehrt (Kopf bleibt `aria-hidden`).
  - `EtbPage`-Test (bestehend erweitern): in `'zeit'` steht „nach Zeit“ im Kopf **auch während die Zählung lädt**; in `'nr'` nicht. Unter `md` enthält das Menü „Weitere“ die Einträge „Nach Nr. ordnen“ / „Nach Zeit ordnen“ (der aktive markiert).
  - `e2e/etb-ordnung.spec.ts` (Regeln `frontend/e2e/AGENTS.md`, Systemeinträge über `etbMitSystem` nur falls nötig): Demo-Einsatz, einen Nachtrag mit früher Zeit erfassen; nach Nr. steht er unten; „Zeit“ wählen → er steht an seiner Zeit, Kopf „nach Zeit“; Neuladen → Wahl bleibt; Druckansicht (`etbDruckPfad`) listet nach Nummer.

- [x] **Step 2: Fehlschlag sehen.** Run: `mise exec -- pnpm -C frontend exec vitest run src/etb/EtbOrdnungWahl.test.tsx src/etb/EtbSpaltenzeile.test.tsx src/pages/EtbPage` → FAIL

- [x] **Step 3: Implementieren.** Kopfmerkmal als eigenes Element neben `kopfZahl` (nicht in `kopfMeta`), `Status groesse="klein"` mit Wort „nach Zeit“; Menüeinträge über `MenueEintrag` mit dem aktiven als markiert (Muster vorhandener Auswahl-Menüs im Repo); Pfeil als kleines `aria-hidden`-Zeichen ▲ hinter dem Spaltennamen.

- [x] **Step 4: Tests grün** (Step 2) und e2e: `mise exec -- pnpm -C frontend exec playwright test e2e/etb-ordnung.spec.ts --trace off` → PASS (Backend vorher `cargo build`).

- [x] **Step 5: Commit**
```bash
git commit -am "feat(etb): Umschalter der Ordnung, Kopfmerkmal und Pfeil im Spaltenkopf (LLH-2289)"
```

### Task 6: Regeln und Anwenderdoku

**Files:**
- Modify: `frontend/src/etb/AGENTS.md` (erster Punkt, „Funkprotokoll-Ordnung“, „Seitenfenster“, Lesemarke)
- Modify: `frontend/src/offline/AGENTS.md` („Das ETB nur in festen Ansichten“: `ordnung`)
- Modify: `frontend/src/etb/EtbZeitachse.tsx` (Kommentar „WARUM KEINE `Datensicht`“)
- Modify: `docs/anwender/kapitel/einsatztagebuch.md` (+ `quellen` im Kopf um `etb/ordnungStore.ts`, `etb/EtbOrdnungWahl.tsx`)
- Ggf.: Bild nach `docs/anwender/AGENTS.md`

- [x] **Step 1:** `scripts/adr-fuer.sh frontend/src/etb/EtbZeitachse.tsx src/etb/repo.rs src/routes/etb.rs frontend/src/api/etb.ts` laufen lassen; gelistete ADR-Regeln prüfen; ob eine neue ADR nötig ist, nach `docs/architektur/AGENTS.md` entscheiden und im Commit-Body begründen.
- [x] **Step 2:** `frontend/src/etb/AGENTS.md` umschreiben, wie im Spec-Abschnitt „Regeln und Doku“ festgelegt (Verweis auf das Design-Doc; Regeln: Gerätewahl, Server ordnet, Druck und Archiv nach Nr., Marke „Neu“ statt Linie in der Zeit-Ordnung, Hinweis auf Nachträge, Cursor je Ordnung, Sprung per Anker). Codeverweise, die auf die alte Formulierung zeigen, greppen (`grep -rn "Keine Sortierung" frontend/src`).
- [x] **Step 3:** Kapitel `einsatztagebuch.md`: im Abschnitt zur Zeitachse (bei Punkt 1–2, „liest sich wie ein Funkprotokoll“) die Wahl „Nr.“/„Zeit“, ihre Wirkung auf Nachträge und Berichtigungen, Marke „Neu“, Hinweis „… weiter oben · zeigen“, Druck nach Nummer; Form nach `docs/anwender/AGENTS.md`. Bild nur, wenn der Bildlauf (`docs/anwender/AGENTS.md`, „Bilder und Bildlauf“) es verlangt.
- [x] **Step 4:** Wächter der Doku und Prettier: `./scripts/check-all.sh --nur schnell` (oder die dort genannten Doku-Schritte) → grün.
- [x] **Step 5: Commit**
```bash
git commit -am "docs(etb): Ordnung nach Zeit in Regeln und Anwenderkapitel (LLH-2289)"
```

### Task 7: Abschluss — Gates, Bilder, Plan abhaken

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf, ggf. `run_in_background`) → grün; Ergebnis für „Geprüft“ notieren.
- [x] **Step 2:** Skill `verify` für `/einsaetze/<demo>/etb` in beiden Ordnungen; Bilder der Änderung (vorher/nachher mit Nachtrag, Umschalter, Kopfmerkmal, Hinweis „1 Nachtrag weiter oben“, schmal mit Menü) per Wegwerf-Spec `frontend/e2e/doku-bilder/zz-vx4o4v8t.bilder.ts` nach `dev-zunder-ausfuehren`, „Bilder der Änderung“.
- [x] **Step 3:** Alle Kästchen dieses Plans abgehakt; Commit des Plans.
