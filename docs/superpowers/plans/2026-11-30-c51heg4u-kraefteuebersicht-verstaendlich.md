# Kräfteübersicht verständlich, PR 1 (Liste mit Seitenblick) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Kräfteübersicht zeigt Einheiten als Zeilen mit Lage in Worten, Fahrzeug-Chips, Kräften und Rückmeldung als Abstand, darüber Kennzahlen und „Braucht Aufmerksamkeit“, Details einer Einheit im Seitenblick; Druck und Lagebericht bleiben inhaltlich gleich.

**Architecture:** Drei Raster aus denselben Rohlisten: `rasterVoll` (ungefiltert, für Seitenblick und Rückmeldung), `rasterBasis` (nur Abschnitt und Träger, für Kennzahlen, Hinweise und Segmentzahlen) und `raster` (dazu Segment und Suche, für Liste, Druck und Lagebericht). Neue reine Funktionen und Bausteine liegen unter `frontend/src/kraefte/meldebild/`; die Seite setzt sie nur zusammen. Das bisherige Baum-Raster wandert unverändert in einen Druckbaustein, der nur auf Papier sichtbar ist.

**Tech Stack:** React 19, antd 6, TanStack Query, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-c51heg4u-kraefteuebersicht-verstaendlich-design.md` (freigegeben 30.11.2026). PR 2 (Sicht Abschnitte, D8) bekommt einen eigenen Plan nach dem Merge von PR 1.

## Global Constraints

- Kein Backend, keine Migration (Spec, Nicht-Ziele).
- UI-Texte erklären nie Bedienung (`frontend/AGENTS.md`, „Texte: zeigen statt erklären“); Wörter wie in der Spec: „Braucht Aufmerksamkeit“, „Alle“, „Aufmerksamkeit“, „Ohne Auftrag“, „Frei“, „kein Auftrag“, „ohne Status“, „überfällig 40 min“, „vor 12 min“, „Keine Rückmeldung“, „Ohne Fahrzeug“, „In Einheiten öffnen“, „mit Untereinheiten“.
- Unbekannt ist nie 0: gesperrt `—` mit Grund, laden `…`/Gerippe, Fehler mit Neuladen (LLH-1462, `freigabeVon`, `zustandNachFreigabe`, `modulSperre`).
- Design-System: Radius 0, Zahlen in `monoStil`, Abstände nur aus Tokens (keine px-Literale > 2 in padding/margin/gap), Dichte-Staffel 30/48/72, höchstens eine `Segmentleiste` je Ebene, Drawer nur zum Ansehen.
- Zeiten über `anzeige/zeitDarstellung.ts` bzw. `relativ` aus `anzeige/dauer.ts`, Stärke über `anzeige/staerke.ts` (`staerkeText`, `StaerkeSchreibweise`).
- Bezeichner englisch nur für Technik, Fachbegriffe deutsch wie im Bestand (`lagewort`, `hinweise`, `Seitenblick`).
- Vitest mit `TZ=Europe/Berlin`; vor dem Push alle `*.guard.test.ts`.
- Druck: `rendereMeldebildMarkdown` und das Meldeblatt unverändert (D9), `e2e/meldebild-druck.spec.ts` bleibt grün ohne Änderung seiner Zusicherungen.
- Commit-Fuß: `Zunder: https://zunder.rubeen.dev/#/aufgabe/c51heg4ubg6flxenndbol50b`.

## Review Focus

1. **Einsatzbeginn ohne Fahrzeuge, ohne Aufträge, ohne Meldungen:** Liste zeigt Einheiten mit „ohne Status“ / „kein Auftrag“ / „Keine Rückmeldung“; kein Segment zeigt eine erfundene 0, gesperrte Quellen sperren ihr Segment mit Grund. (Task 3, Task 7)
2. **Untereinheit mit Problem unter unauffälliger Obereinheit:** der Hinweis nennt die Untereinheit, die Liste klappt nicht zu, Segment „Aufmerksamkeit“ zeigt die Obereinheit nur als Rahmen. (Task 2, Task 3)
3. **Suche trifft eine Person auf einem Fahrzeug:** ihre Einheit steht in der Liste, der Seitenblick zeigt die ganze Einheit und hebt die Person hervor. (Task 6, Task 7)
4. **Deeplink `?einheit=<id>` aus der Alarmzeile auf eine Einheit, die das Segment ausblendet:** Seitenblick öffnet trotzdem (aus `rasterVoll`), unbekannte ID meldet `DeeplinkHinweis`. (Task 7)
5. **Fahrzeug „nicht verfügbar“ in einer sonst gebundenen Einheit:** Lagewort ohne das Fahrzeug, Chip in Alarmrolle, Hinweis mit Funkrufname. (Task 1, Task 2)

---

### Task 1: Lagewort einer Einheit (D7)

**Files:**
- Create: `frontend/src/kraefte/meldebild/lagewort.ts`
- Test: `frontend/src/kraefte/meldebild/lagewort.test.ts`

**Interfaces:**
- Produces: `export interface Lagewort { wort: string; zusatz: string | null; ton: StatusTon }` und `export function lagewort(s: EinheitStatus | null | undefined): Lagewort`

- [ ] **Step 1: Write the failing tests**

```ts
const sw = (id: number, label: string, kategorie: StatusKategorie, fms: number | null, sortier = id) =>
  ({ status_id: id, label, kategorie, fms_anker: fms, sortier });
it('fahrzeuge/hand: Statuswort ohne Zusatz', () => {
  expect(lagewort({ quelle: 'fahrzeuge', status: sw(4, '4 – Am Einsatzort', 'gebunden', 4), verteilung: [] }))
    .toMatchObject({ wort: 'Am Einsatzort', zusatz: null });
});
it('gemischt: häufigster Status, Rest gezählt', () => {
  expect(lagewort({ quelle: 'gemischt', kategorie: 'gebunden', verteilung: [
    { anzahl: 2, status: sw(4, 'Am Einsatzort', 'gebunden', 4) },
    { anzahl: 1, status: sw(3, 'Auf Anfahrt', 'gebunden', 3) } ] }))
    .toEqual({ wort: 'Am Einsatzort', zusatz: '1 Fz auf Anfahrt', ton: expect.any(String) });
});
it('gemischt Gleichstand: gebunden vor frei, dann höhere FMS-Ziffer', () => {
  // 1× S2 (verfügbar) + 1× S3 (gebunden) → „Auf Anfahrt“, zusatz „1 Fz frei auf Wache“
  // 1× S3 + 1× S4 → „Am Einsatzort“, zusatz „1 Fz auf Anfahrt“
});
it('gemischt: nicht verfügbare Fahrzeuge zählen nicht', () => {
  // 1× S4 + 1× S6 (nicht_verfuegbar) → { wort: 'Am Einsatzort', zusatz: null }
});
it('gemischt: Fahrzeuge ohne Status zählen als „ohne Status“ im Zusatz', () => {
  // 1× S4 + 1× status null → zusatz '1 Fz ohne Status'
});
it('ohne / null: „ohne Status“, neutral', () => {
  expect(lagewort(null)).toEqual({ wort: 'ohne Status', zusatz: null, ton: 'neutral' });
});
```

- [ ] **Step 2: Run, expect FAIL** — `cd frontend && TZ=Europe/Berlin mise exec -- pnpm exec vitest run src/kraefte/meldebild/lagewort.test.ts` → „Cannot find module“.

- [ ] **Step 3: Implement `lagewort`**

Wort über `fmsWort(label, fms_anker)`, Zusatzwort in Kleinschrift (erster Buchstabe klein: „auf Anfahrt“, „frei auf Wache“), mehrere übrige Status mit „, “ verbunden (häufigere zuerst: „2 Fz frei auf Wache, 1 Fz auf Anfahrt“). Ton des Worts: `einheitStatusAnzeige` für `fahrzeuge`/`hand`; bei `gemischt` der Ton des gewählten Status (aus `statusWertAnzeige`, dafür in `meldebildRaster.ts` exportieren). Sind alle Fahrzeuge „nicht verfügbar“, ist das Wort das des häufigsten nicht verfügbaren Status (der Hinweis nennt ihn zusätzlich). `einheitStatusAnzeige` bleibt unverändert (Sprungpalette `EinheitVorschau` liest es).

- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(kraefte): Lagewort einer Einheit statt „gemischt“ (LLH-2241)`

### Task 2: Hinweise je Einheit (D3)

**Files:**
- Modify: `frontend/src/kraefte/meldebildRaster.ts` (Feld `ausfall` an Mittelzeilen)
- Create: `frontend/src/kraefte/meldebild/hinweise.ts`
- Test: `frontend/src/kraefte/meldebild/hinweise.test.ts`, `frontend/src/kraefte/meldebildRaster.test.ts` (Feld)

**Interfaces:**
- Consumes: `RasterZeile`, `RueckmeldungAnzeige`, `einheitZeilen`
- Produces:
  - `RasterZeile.ausfall: boolean` — Fahrzeug/Person: Statuskategorie `nicht_verfuegbar`; Material: `isMaterialAusfall`; sonst `false`.
  - `export type HinweisArt = 'ausfall_fahrzeug' | 'ausfall_person' | 'rueckmeldung_ueberfaellig' | 'rueckmeldung_keine' | 'material'`
  - `export interface Hinweis { art: HinweisArt; rolle: 'alarm' | 'achtung'; text: string; mittelKey: string | null }`
  - `export interface HinweisEintrag extends Hinweis { einheitId: number; einheitKey: string; einheit: string }`
  - `export function hinweiseDerEinheit(z: RasterZeile, r: RueckmeldungAnzeige | null | undefined): Hinweis[]` — nur EIGENE Mittel (direkte Kinder, Fahrzeugbesatzung, „Ohne Fahrzeug“, Material und Beladung der eigenen Fahrzeuge), nicht die der Untereinheiten.
  - `export function alleHinweise(zeilen: readonly RasterZeile[], rJe: ReadonlyMap<string, RueckmeldungAnzeige>): HinweisEintrag[]` — rekursiv über `einheitZeilen`, „Ohne Einheit“ ohne Rückmeldung.

- [ ] **Step 1: Write the failing tests**

```ts
it('Fahrzeug nicht verfügbar: Typ und Funkrufname-Kurzform', () => {
  // Fahrzeugkind { bezeichnung: 'Rotkreuz Musterstadt 85-2', zusatz: 'KTW', ausfall: true }
  expect(hinweiseDerEinheit(einheit, null)[0]).toMatchObject({
    art: 'ausfall_fahrzeug', rolle: 'alarm', text: 'KTW 85-2 nicht einsatzbereit', mittelKey: '<key des Fahrzeugs>' });
});
it('Person ausgefallen: „<Name> ausgefallen“, alarm', () => {});
it('Material: „Material: <Bezeichnung>, <Zustandswort>“, achtung', () => {
  // Zustandswort = MittelStatus.wort ohne Mengenteil („Desinfektion nötig“)
});
it('Rückmeldung überfällig mit Dauer, alarm', () => {
  expect(texte(hinweiseDerEinheit(einheit, { zustand: 'ueberfaellig', letzte: null, seitMin: 40 })))
    .toContain('Rückmeldung überfällig, 40 min');
});
it('Rückmeldung nie: „Keine Rückmeldung“, alarm', () => {});
it('Reihenfolge: Ausfall vor Rückmeldung vor Material', () => {});
it('Untereinheit: ihre Hinweise stehen bei ihr, nicht bei der Obereinheit', () => {
  // alleHinweise([ober mit Kind-Einheit, die ausfall hat]) → einheit === Name der Untereinheit
});
it('keine Gründe: leere Liste', () => {});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** Feld `ausfall` in `LEER` (`false`) und beim Bau der Fahrzeug-, Personen- und Materialzeilen setzen; `hinweise.ts` liest nur Zeilen. Funkrufname-Kurzform über `funkrufKurz` aus Task 3 (hier schon anlegen und dort nur nutzen): letztes Leerzeichen-Wort des Funkrufnamens.
- [ ] **Step 4: Run, expect PASS** (auch `meldebildRaster.test.ts`).
- [ ] **Step 5: Commit** `feat(kraefte): Hinweise je Einheit mit auslösendem Mittel (LLH-2241)`

### Task 3: Listenmodell — Zeilen, Chips, Segmente (D4, D5)

**Files:**
- Create: `frontend/src/kraefte/meldebild/einheitenliste.ts`
- Test: `frontend/src/kraefte/meldebild/einheitenliste.test.ts`

**Interfaces:**
- Consumes: `RasterZeile`, `Hinweis*` aus Task 2, `offeneAuftraegeJeEinheit`
- Produces:
  - `export function funkrufKurz(name: string): string`
  - `export function listenZeilen(raster: readonly RasterZeile[]): RasterZeile[]` — nur Einheitenzeilen, `children` nur Untereinheiten (sonst `undefined`).
  - `export interface FahrzeugChip { key: string; kurz: string; name: string; code: string | null; wort: string; ton: StatusTon }`
  - `export function fahrzeugChips(z: RasterZeile): { chips: FahrzeugChip[]; mehr: number }` — direkte Fahrzeugkinder; ab 5 Fahrzeugen 4 Chips, `mehr` = Rest.
  - `export type MeldebildSicht = 'alle' | 'aufmerksamkeit' | 'ohne-auftrag' | 'frei'`
  - `export function istFrei(z: RasterZeile): boolean` — Einheitenstatus-Kategorie `verfuegbar` oder ein Fahrzeugkind mit Kategorie `verfuegbar` (Kategorie aus `einheitStatus` bzw. Fahrzeugzeile; dafür `MittelStatus` um `kategorie: StatusKategorie | null` erweitern, gesetzt in `fahrzeugStatus`).
  - `export interface SichtQuellen { hinweise: ReadonlyMap<number, readonly Hinweis[]> | null; ohneAuftrag: ReadonlySet<number> | null }` (`null` = Quelle nicht lesbar)
  - `export function sichtTreffer(zeilen: readonly RasterZeile[], sicht: MeldebildSicht, q: SichtQuellen): Set<number> | null` — `null` für `alle` oder unlesbare Quelle (filtert dann nicht).
  - `export function sichtZahlen(zeilen: readonly RasterZeile[], q: SichtQuellen): Record<MeldebildSicht, number | null>` — rekursiv gezählt, „Ohne Einheit“ nur in `alle`.

- [ ] **Step 1: Write the failing tests**

```ts
it('funkrufKurz', () => { expect(funkrufKurz('Rotkreuz Musterstadt 83-1')).toBe('83-1'); expect(funkrufKurz('ELW')).toBe('ELW'); });
it('listenZeilen behält Untereinheiten, wirft Mittel ab', () => {});
it('fahrzeugChips: 6 Fahrzeuge → 4 Chips, mehr 2; Code aus Status', () => {});
it('istFrei: Handstatus verfügbar; ein freies Fahrzeug in gemischter Einheit', () => {});
it('sichtTreffer aufmerksamkeit: Einheiten mit mindestens einem Hinweis, rekursiv', () => {});
it('sichtTreffer ohne lesbare Quelle → null', () => {});
it('sichtZahlen: alle zählt Einheiten ohne „Ohne Einheit“; unlesbar → null', () => {});
```

- [ ] **Step 2–4:** FAIL, implementieren, PASS.
- [ ] **Step 5: Commit** `feat(kraefte): Listenmodell der Kräfteübersicht (LLH-2241)`

### Task 4: Sicht in der Adresse statt Einheiten-Schalter (D4)

**Files:**
- Modify: `frontend/src/kraefte/useMeldebildFilter.ts`, `frontend/src/pages/KraefteuebersichtPage.tsx` (Typ `MeldebildFilter`, `LEERER_FILTER`, `aktiveFilterChips`), `frontend/src/routing/deeplinks.ts` (`kraefteuebersichtPfad`), `frontend/src/lage/alarmZiel.ts`
- Test: `useMeldebildFilter.test.ts(x)`, `alarmZiel.test.ts`, betroffene Fälle in `KraefteuebersichtPage.test.tsx`

**Interfaces:**
- Produces: `MeldebildFilter = FilterWerte & { sicht: MeldebildSicht }` (ersetzt `ohneAuftrag`, `rueckmeldungFehlt`); Adressparameter `sicht` (`aufmerksamkeit|ohne-auftrag|frei`, fehlt = `alle`). Alte Links lesen weiter: `ohne_auftrag=1` → `ohne-auftrag`, `rueckmeldung_fehlt=1` → `aufmerksamkeit`; geschrieben wird nur `sicht`. `kraefteuebersichtPfad(einsatzId, { einheit?, sicht? })`.
- Die Sicht ist keine Marke (die Segmentleiste zeigt sie); `kategorie` bleibt lesbar und als Marke entfernbar, bekommt aber kein Bedienelement mehr.

- [ ] **Step 1: Failing tests:** Adresse `?ohne_auftrag=1` liefert `sicht: 'ohne-auftrag'`; Setzen von `sicht: 'frei'` schreibt `sicht=frei` und löscht `ohne_auftrag`; `alarmZiel` für `rueckmeldung`/`ausfall` mit mehreren Bezügen liefert `…/kraefteuebersicht?sicht=aufmerksamkeit`, mit einem Bezug weiter `?einheit=<id>`.
- [ ] **Step 2–4:** FAIL, implementieren, PASS. `MELDEBILD_PARAMETER` um `sicht` ergänzen (Rollgedächtnis-Guard beachten).
- [ ] **Step 5: Commit** `feat(kraefte): Sicht der Kräfteübersicht in der Adresse (LLH-2241)`

### Task 5: Kennzahlen und „Braucht Aufmerksamkeit“ (D2, D3)

**Files:**
- Create: `frontend/src/kraefte/meldebild/KraefteKennzahlen.tsx`, `frontend/src/kraefte/meldebild/AufmerksamkeitPaneel.tsx`
- Test: je `.test.tsx`

**Interfaces:**
- `KraefteKennzahlen` Props: `{ einheiten: KennzahlWert<{ anzahl: number; frei: number | null; ohneAuftrag: number | null }>; kraefte: KennzahlWert<Staerke>; fahrzeuge: KennzahlWert<{ anzahl: number; gebunden: number; frei: number; ausfall: number }>; zulauf: ZulaufZelle | null; zulaufZiel: string; onNeuladen: () => void }` mit `type KennzahlWert<T> = { zustand: 'daten'; wert: T } | { zustand: 'laden' } | { zustand: 'fehler' } | { zustand: 'gesperrt'; grund: string }`. Ein gesperrtes Modul lässt die Kennzahl stehen, mit `—` und Grund.
- Notizen: Einheiten „2 frei · 1 ohne Auftrag“ (Teil mit `null` entfällt), Kräfte `staerkeText`, Fahrzeuge „5 gebunden · 2 frei · 1 nicht einsatzbereit“ (Teile mit 0 entfallen, „nicht einsatzbereit“ in Alarmton als Punkt), Zulauf wie bisher im `Statusband` (Einträge je Art mit Eintreffen, Ziel Nachforderungen). Ohne Zulauf entfällt die Kachel.
- Gesperrt/Laden/Fehler wie heute im `Statusband` (`Kennzahl zustand`, Neuladen-Knopf); Platz bleibt beim Laden gleich hoch (CLS).
- `AufmerksamkeitPaneel` Props: `{ eintraege: readonly HinweisEintrag[]; onWahl: (einheitId: number, mittelKey: string | null) => void; onAlle: () => void }`. Ohne Eintrag `null`. Ab 7 Einträgen 6 sichtbar plus Knopf „alle n zeigen“ (`onAlle`). Eintrag: „<Einheit>: <text>“, Fläche über `statusFlaeche(rollen, rolle)`, ein Knopf je Eintrag (Bedienziel nach Dichte-Staffel). Kein `AlarmZeile` (fester „Nichts brennt“-Zustand und feste `AlarmArt` passen nicht; Darstellung über dieselbe `statusFlaeche`).

- [ ] **Step 1: Failing tests:** Kennzahl Einheiten zeigt „5“ und „2 frei · 1 ohne Auftrag“; gesperrt zeigt `—` und den Grund, nie „0“; Laden zeigt keine Zahl; Paneel ohne Einträge rendert nichts; 8 Einträge → 6 Knöpfe plus „alle 8 zeigen“; Klick ruft `onWahl(id, key)`; Rollen: Ausfall `data-ton="alarm"`, Material `achtung`.
- [ ] **Step 2–4:** FAIL, implementieren, PASS.
- [ ] **Step 5: Commit** `feat(kraefte): Kennzahlen und „Braucht Aufmerksamkeit“ (LLH-2241)`

### Task 6: Spalten der Liste und Seitenblick (D5, D6)

**Files:**
- Create: `frontend/src/kraefte/meldebild/einheitenSpalten.tsx`, `frontend/src/kraefte/meldebild/EinheitSeitenblick.tsx`
- Test: `einheitenSpalten.test.tsx`, `EinheitSeitenblick.test.tsx`

**Interfaces:**
- `export function einheitenSpalten(ctx: { einsatzId: number; auftraege: AbrufZustand; rueckmeldung: { zustand: AbrufZustand; jeZeile: ReadonlyMap<string, RueckmeldungAnzeige> }; hinweise: ReadonlyMap<string, readonly Hinweis[]>; jetzt: Dayjs; sprungGesperrt: SprungGesperrt; personalBekannt: boolean })` über `spaltenFuer<RasterZeile>()` mit den Schlüsseln `einheit | lage | fahrzeuge | kraefte | rueckmeldung`.
  - Einheit: `EinheitZeichen`, Name als Link in Einheiten (Sperre wie `KraeftebaumZelle`), darunter „Typ · Abschnitt“, `NichtUebernommenMarke`, „unter <Obereinheit>“ bei `abgestelltAus`.
  - Lage: `lagewort` (Zusatz klein, gedämpft), darunter jüngster offener Auftrag als Link wie heute `AuftragZelle` (übernehmen), sonst „kein Auftrag“ (Aufträge gesperrt: `—` mit Grund); darunter der erste Hinweis der Einheit in seiner Rolle, weitere als „+n“.
  - Fahrzeuge: `Status` je Chip (`ton`, `code`, `wort` = `kurz`, `title`/zugänglicher Name „<Funkrufname>: <Statuswort>“), „+n“ als Text; ohne Fahrzeug leer.
  - Kräfte: Σ in Mono, darunter `staerkeText` klein; Obereinheit mit Kindern „mit Untereinheiten“; Personal unbekannt `—`.
  - Rückmeldung: aktuell „vor 12 min“ (`relativ(min, 'vor')`), überfällig „überfällig 40 min“ in Alarmrolle, nie „Keine Rückmeldung“ (Alarm); laden `…`, gesperrt `—`.
- `EinheitSeitenblick` Props: `{ einsatzId: number; zeile: RasterZeile | null; rueckmeldung: RueckmeldungAnzeige | null; imEinsatz: { dauer: LaufendeDauer; einstufung: Einstufung | null } | null; hinweise: readonly Hinweis[]; markiert: string | null; handStatus: ((z: RasterZeile) => ReactNode) | null; sprungGesperrt: SprungGesperrt; onEinheit: (einheitId: number) => void; onSchliessen: () => void }`.
  - antd `Drawer`, `size` wie `PersonDetailDrawer` (460), unter `md` Vollbild; Titel = Einheitsname; Kopfaktion „In Einheiten öffnen“ (gesperrt mit Grund).
  - Inhalt in Spec-Reihenfolge D6 1–8; Mittelzeilen über `KraeftebaumZelle` (Sprung und Sperre), Status je Fahrzeug/Person über `Status`, Besatzung über `besatzungText`, Rückmeldung „vor 12 min, 1957“ (Uhrzeit über `zeitKurz`) samt `MELDEWEG_WORT`; Handstatus über `handStatus(zeile)` nur bei `zeile.handStatus`.
  - Abweichung von D6.4, bewusst: Fahrzeugstatus im Seitenblick nur lesend (`Status`); Statuswahl bleibt in Fahrzeugen/FMS-Tableau. Folgeaufgabe in Zunder anlegen (Task 10).
  - `markiert` (Mittel-Schlüssel eines Suchtreffers oder Hinweises) bekommt `HERVORGEHOBEN` und wird in den Blick gerollt.

- [ ] **Step 1: Failing tests:** Spalten: gemischte Einheit zeigt „Am Einsatzort“ und „1 Fz auf Anfahrt“, nie „gemischt“; Chip `83-1` mit Code `S4` und Namen „Rotkreuz Musterstadt 83-1: Am Einsatzort“; Rückmeldung überfällig „überfällig 40 min“; Aufträge gesperrt `—`. Seitenblick: zeigt Fahrzeuge mit Besatzung, „Ohne Fahrzeug“, Material, Untereinheit-Link ruft `onEinheit`; `markiert` trägt die Hervorhebung; ohne `zeile` geschlossen.
- [ ] **Step 2–4:** FAIL, implementieren, PASS.
- [ ] **Step 5: Commit** `feat(kraefte): Spalten der Einheitenliste und Seitenblick (LLH-2241)`

### Task 7: Druckbaustein und neue Seite (D1, D4, D9, D10)

**Files:**
- Create: `frontend/src/kraefte/meldebild/MeldeblattDruck.tsx` (bisheriges `rasterSpalten` mit `StatusSpalte`, `AuftragZelle`, `RueckmeldungZelle`, `ImEinsatzZelle`, `StaerkeBesatzung`, `MittelVerteilungZellen` und die `Datensicht` mit `baum`, unverändert verschoben)
- Modify: `frontend/src/pages/KraefteuebersichtPage.tsx`, `frontend/src/pages/kraefteuebersichtPrint.css`
- Delete, wenn danach ohne Nutzer (per `grep` prüfen): `kraefte/Statusband.tsx` samt Test und `statusbandStil.ts`, `einheitBand`, `personalBand`, `keineRueckmeldungZelle`, Eintrag `meldebild` in `KlappBand`
- Test: `frontend/src/pages/KraefteuebersichtPage.test.tsx` (umschreiben)

**Interfaces:**
- `MeldeblattDruck` Props: `{ raster: RasterZeile[]; spaltenKontext: <bisherige Argumente von rasterSpalten>; leerText: ReactNode; ladend: boolean }`; immer voll aufgeklappt (`aufklappbareSchluessel`), Hülle `className="kraefte-nur-druck"`: am Schirm `display: none`, unter `@media print` sichtbar. Die bisherigen `.kraefte-print-root …`-Druckregeln gelten unverändert.
- Seite, von oben: `EinsatzSeite` (Kopfaktionen „+ Einheit“, Nebenwege Lagebericht und Drucken wie heute, keine `meta` mehr, Abschnitt-Auswahl wandert in die Werkzeugzeile) · `Druckkopf` · `KraefteKennzahlen` · `AufmerksamkeitPaneel` · `DeeplinkHinweis` · Werkzeugzeile (`Segmentleiste` Sicht mit Zahlen und `gesperrt`-Grund aus `schalterGrund`, Suche, Abschnitt-`Select`, Träger-`Select` nur bei mehr als einem Träger, Marken, „Filter zurücksetzen“, Sperrhinweis `mittelGesperrt`) · `SpeicherFehler` · `Datensicht form="auto"` mit `listenZeilen(raster)` (flach, Untereinheiten mit Einzug: im Baummodus schließt die `Datensicht` `onZeileKlick` aus, Abweichung bei der Umsetzung), `einheitenSpalten` (Spaltenliste in der Seite, Zellen in `einheitenSpalten.tsx`, wegen `datensicht.guard`), `onZeileKlick` öffnet Seitenblick, `zeilenKlasse` markiert gewählte Zeile und Problemkante (`kraefte-kante-alarm|achtung`, CSS: Kante links 3 px in `--lfh-alarm`/`--lfh-achtung` statt Flächentönung), `karte` mit Titel Einheit und sekundär Lage, Fahrzeuge, Kräfte, Rückmeldung · `MeldeblattDruck` · Entlassen-Blöcke wie heute · `EinheitSeitenblick`.
- Drei Raster wie unter Architecture. `useQueryParamSelektion('einheit', …)` öffnet den Seitenblick aus `rasterVoll`; unbekannt → `false`. Suche setzt `markiert` auf den ersten Mittel-Treffer der Einheit (Name enthält Suchtext, `COLLATOR`-unabhängig wie `filtereKraefte`).
- `useDruckNebenwege.vorbereiten` braucht kein Aufklappen mehr (`return true`).
- Lagebericht-Übernahme unverändert aus `gefiltertRoh` (jetzt mit Sicht-Treffern statt Einheiten-Schaltern).

- [ ] **Step 1: Seitentests umschreiben, rot:** Für jede bisherige Zusicherung zu Sperre (LLH-1462), Rückmeldung, Zulauf, Druckkopf, Lagebericht-Übernahme, Deeplink und Handstatus einen Test gegen die neue Oberfläche; Tests auf Statusband, Ausklappstufe, Spaltenschalter, Filter-Popover und „gemischt“ entfallen. Neu: Segment „Aufmerksamkeit“ zeigt nur Einheiten mit Hinweis; Klick auf Zeile öffnet Seitenblick; Deeplink auf ausgeblendete Einheit öffnet Seitenblick; Suche nach Person zeigt Einheit und markiert die Person im Seitenblick; Druckbaum ist im DOM, voll aufgeklappt, ohne Bildschirmanzeige.
- [ ] **Step 2: Run** `TZ=Europe/Berlin mise exec -- pnpm exec vitest run src/pages/KraefteuebersichtPage.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren** (Verschieben zuerst, dann Seite neu setzen; Datei danach deutlich unter 1.000 Zeilen).
- [ ] **Step 4: Run** Seitentest, `src/kraefte`, alle `*.guard.test.ts`, `pnpm exec tsc -b --noEmit`, `pnpm lint` → PASS.
- [ ] **Step 5: Commit** `feat(kraefte): Kräfteübersicht als Einheitenliste mit Seitenblick (LLH-2241)`

### Task 8: e2e nachziehen

**Files:** Modify die betroffenen Specs: `e2e/meldebild-kern.ts`, `meldebild-tabelle`, `meldebild-sammelbanner`, `meldebild-zeitdarstellung`, `kraefte-schmal`, `kraefte-kontrast`, `kraefte-sperre-fixture.ts`, `rahmen-cls-dichte`, `erstaufruf-cls`, `gate1-ueberlauf`, `gate3-trefflaeche`, `mono-ohne-worte`, `zeichen-kontrast`, `seitenkopf-werkzeuganteil`, `einheit-aus-vorlage`, `command-palette` (nur wo sie die Kräfteübersicht ansehen).

- [ ] **Step 1:** Specs mit Bezug auf die Seite laufen lassen (`mise exec -- pnpm exec playwright test <liste> --trace off`), Fehlschläge sammeln.
- [ ] **Step 2:** Je Spec die Zusicherung auf die neue Oberfläche übertragen, nie löschen, was Sperre, Rückmeldung, Zulauf, Druck oder CLS prüft; reine Baum-Zusicherungen (Ausklappstufe, Mittelzeilen am Schirm) auf den Seitenblick umlegen. `meldebild-druck.spec.ts` bleibt unverändert grün.
- [ ] **Step 3:** Erneut nur die roten laufen lassen bis grün; danach `rahmen-cls-dichte` und `erstaufruf-cls` einmal unter Last (`--repeat-each 3`).
- [ ] **Step 4: Commit** `test(e2e): Kräfteübersicht neu (LLH-2241)`

### Task 9: Anwenderdoku und Bilder

**Files:** Modify `docs/anwender/kapitel/meldebild.md`, `frontend/e2e/doku-bilder/meldebild.bilder.ts`; Bilder neu erzeugen.

- [ ] **Step 1:** Kapitel auf Kennzahlen, „Braucht Aufmerksamkeit“, Sichten, Liste, Seitenblick, Druck umschreiben (Erklärendes gehört hierher, nicht in die UI).
- [ ] **Step 2:** `cd frontend && mise exec -- pnpm doku:bilder --grep meldebild`; Bilder ansehen.
- [ ] **Step 3:** Website-Bau lokal, falls das Kapitel dort eingebunden ist.
- [ ] **Step 4: Commit** `docs(anwender): Kräfteübersicht neu (LLH-2241)`

### Task 10: Abschluss

- [ ] `frontend/e2e/doku-bilder/zz-kraefte-ist.verify.ts` löschen (nie committen).
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e`; Vitest ganz mit `TZ=Europe/Berlin`.
- [ ] Skill `verify`: `/einsaetze/<id>/kraefteuebersicht` bei 1366 und 390 px, Seitenblick offen, Segment Aufmerksamkeit; Bilder für Thread und PR (Technik [[pr-bilder-am-ende]]).
- [ ] Zunder-Folgeaufgabe „Fahrzeugstatus im Seitenblick der Kräfteübersicht setzen“ anlegen.
- [ ] PR gegen `alpha` (Vorlage, Attribution, Zunder-Zeile), Assignee rubenvitt, Review anfragen, PR-Aktivität abonnieren; Zunder `review`, `pr_url`.
