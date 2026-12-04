# Hinweis trägt seinen Ausweg — Implementation Plan (LLH-2274)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Regel „Ein Hinweis trägt seinen Ausweg“ in die Bedien-Leitlinie; „Rückmeldung überfällig“
und „Keine Rückmeldung“ bieten einen vorbelegten Dialog „Rückmeldung erfassen“ an; der Eingang
„Rückmeldung überfällig“ springt in den Seitenblick der Kräfteübersicht.

**Architecture:** Ein Dialog (`RueckmeldungDialog`) hängt das vorhandene `MeldungFormular` im
Dialogmodus ein, vorbelegt aus der Rasterzeile, und speichert über `erfasseMeldungOfflineFaehig`.
Die Kräfteübersicht hält, für welche Einheit der Dialog offen ist, und reicht einen Öffner an
Seitenblick und Spalte „Rückmeldung“. Der Server bildet den Sprung des Eingangs nach der Art.

**Tech Stack:** React 19, antd 6, TanStack Query, Vitest + msw, Playwright; Rust/axum/sqlx.

**Spec:** `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`

## Global Constraints

- Dialogtitel „Rückmeldung <Bezeichnung der Einheit>“; Knopf „Rückmeldung erfassen“.
- Vorbelegung: Von `einheit:<id>`, Absender Funkrufname sonst Bezeichnung, Meldungsart
  `rueckmeldung`, Meldeweg `funk`, Inhalt „Lage unverändert“ (überschreibbar), Zeitpunkt Standard.
- Recht: `darfErfassungBeantragen(einsatz)`; ohne Recht steht der Knopf im Seitenblick gesperrt mit
  Kurzgrund `einsatzRechteGrund(einsatz, NUR_LEITUNG_FUEHRUNG_MITARBEIT)`, die Spalte bleibt Text.
- Keine Erklärsätze (Wächter `erklaertext.guard`, `anredeText.guard`), kein `onError`-Toast
  (Grund im Dialog über `speicherung`).
- Abweichung vom Entwurf in der Mechanik, nicht in der Wirkung: Der Sprung des Eingangs entsteht
  nach der **Art** `rueckmeldung_ueberfaellig` in `text.rs` (Muster `FuehrungAngefragt`), ohne
  neuen Bezugstyp. Kein Codegen, kein Wire-Wechsel; alte und neue Eingänge springen gleich.

## Review Focus

1. Ohne Netz speichern: Dialog schließt, Toast „vorgemerkt“, Hinweis bleibt bis zum Abgleich.
2. Ablehnung des Servers (Einheit inzwischen aufgelöst): Grund steht im Dialog, Dialog bleibt offen.
3. Spiegel-Einsatz: Ergebnis `beantragt` → Toast „Beantragt: …“, Dialog schließt.
4. Kräfteübersicht im Einsatz ausgeblendet: Eingang springt wie bisher auf die Einheit.
5. Einheit ohne Funkrufname: Absender ist die Bezeichnung, nie leer.

---

### Task 1: Vorbelegung und Dialog

**Files:**
- Create: `frontend/src/kraefte/meldebild/RueckmeldungDialog.tsx`
- Test: `frontend/src/kraefte/meldebild/RueckmeldungDialog.test.tsx`

**Interfaces:**
- Produces: `export interface RueckmeldungEinheit { einheitId: number; bezeichnung: string; funkrufname: string | null }`
- Produces: `export function rueckmeldungVorbelegung(e: RueckmeldungEinheit): Partial<MeldungFormWerte>`
- Produces: `export default function RueckmeldungDialog(props: { einsatzId: number; einheit: RueckmeldungEinheit | null; onSchliessen: () => void })` — offen, solange `einheit != null`; `key` je Einheit, damit die Vorbelegung neu greift.

- [ ] **Step 1: Tests schreiben**
  - `rueckmeldungVorbelegung` liefert genau die Werte aus „Global Constraints“; ohne Funkrufname
    `absender === bezeichnung` (Review Focus 5).
  - Dialog: Titel „Rückmeldung 1. Zug“, Inhalt-Feld hat „Lage unverändert“; „Speichern“ schickt
    `POST /api/incidents/7/reports` mit `einheit_id`, `meldungsart: 'rueckmeldung'`,
    `meldeweg: 'funk'`; danach `onSchliessen` aufgerufen.
  - Server antwortet 422 mit Grund: Grund steht im Dialog, `onSchliessen` nicht aufgerufen
    (Review Focus 2).
- [ ] **Step 2: Laufen lassen, rot**
  `cd frontend && mise exec -- pnpm exec vitest run src/kraefte/meldebild/RueckmeldungDialog.test.tsx`
- [ ] **Step 3: Umsetzen.** Mutation wie `anlegenMutation` in `pages/MeldungenPage.tsx`
  (`networkMode: 'always'`, `erfasseMeldungOfflineFaehig`, Toasts für `vorgemerkt`/`beantragt`/
  erfasst), Invalidierung `einsatzKeys.meldungen(eid)` (trifft die Rückmeldungen mit).
  `MeldungFormular` mit `dialog`, `serie={false}`, `onFertig={onSchliessen}`,
  `ohneLagemeldungsart` nach Rolle (Mitarbeit), `speicherung`, `vorbelegung`.
- [ ] **Step 4: Laufen lassen, grün.** Commit `feat(kraefte): Dialog „Rückmeldung erfassen“ mit Vorbelegung`.

### Task 2: Einstiege in Seitenblick und Spalte, Verdrahtung der Seite

**Files:**
- Modify: `frontend/src/kraefte/meldebild/EinheitSeitenblick.tsx` (Feld „Rückmeldung“, Abschnitt „Hinweise“)
- Modify: `frontend/src/kraefte/meldebild/einheitenSpalten.tsx` (`EinheitenSpaltenKontext`, `RueckmeldungKurz`)
- Modify: `frontend/src/pages/KraefteuebersichtPage.tsx`
- Test: `EinheitSeitenblick.test.tsx`, `einheitenSpalten.test.tsx`, `pages/KraefteuebersichtPage.test.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: Seitenblick-Props `rueckmeldungErfassen?: { onOeffnen: () => void } | { gesperrt: string }`;
  Kontextfeld `onRueckmeldung?: (z: RasterZeile) => void`.

- [ ] **Step 1: Tests schreiben**
  - Seitenblick mit `onOeffnen`: Knopf „Rückmeldung erfassen“ im Feld „Rückmeldung“ auch bei
    Zustand `aktuell`; bei Hinweis `rueckmeldung_keine`/`_ueberfaellig` trägt der Eintrag unter
    „Hinweise“ denselben Knopf; Klick ruft `onOeffnen`. Mit `gesperrt: 'Einsatz abgeschlossen'`
    ist der Knopf gesperrt und der Grund sichtbar. Ohne Prop kein Knopf.
  - Spalte: mit `onRueckmeldung` ist „Keine Rückmeldung“ ein `button` (Name enthält Einheit und
    Wert), Klick ruft ihn mit der Zeile; ohne bleibt es Text.
  - Seite: Klick auf „Keine Rückmeldung“ der Demo-Einheit öffnet „Rückmeldung …“; Speichern
    postet mit `einheit_id`.
- [ ] **Step 2: rot.** Die drei Testdateien gezielt.
- [ ] **Step 3: Umsetzen.** Knopf ohne Knopfoptik in der Spalte über den vorhandenen
  Link-Knopf-Stil (`type="link"`, Polster 0, Farbe des Zustands); im Seitenblick `size="small"`.
  Seite: State `rueckmeldungFuer: RueckmeldungEinheit | null`, Öffner nur, wenn
  `darfErfassungBeantragen(einsatz)` und `rueckmeldungZustand === 'daten'`; sonst im Seitenblick
  `gesperrt` mit Grund (bei gesperrten Meldungen kein Knopf).
- [ ] **Step 4: grün, dazu `kraefte/**` und Guards** (`vitest run src/kraefte src/pages/Kraefte*
  $(git ls-files 'frontend/src/**/*.guard.test.ts')`). Commit `feat(kraefte): Rückmeldung am Hinweis erfassen`.

### Task 3: Sprung des Eingangs „Rückmeldung überfällig“

**Files:**
- Modify: `src/benachrichtigung/text.rs` (`bilden_mit_einheit`, Zweig wie `FuehrungAngefragt`)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.ts` (`ersatzPfad`)
- Test: `tests/benachrichtigung_rueckmeldung.rs`, `frontend/src/alarm/benachrichtigungKatalog.test.ts`

- [ ] **Step 1: Tests**
  - Rust: im bestehenden `ueberfaellige_rueckmeldung_meldet_einen_eingang` erwartet `pfad`
    `/einsaetze/{e}/kraefteuebersicht?einheit={zug1}`. Neuer Test
    `ist_die_kraefteuebersicht_ausgeblendet_springt_der_eingang_zur_einheit`: Modul-Override
    `kraefteuebersicht` ausgeblendet → `pfad` `/einsaetze/{e}/einheiten/{zug1}` (Review Focus 4).
  - Vitest: `ersatzPfad({ art: 'rueckmeldung_ueberfaellig', bezug_typ: 'einheit', bezug_id: 3, einsatz_id: 7 })`
    → `kraefteuebersichtPfad(7, { einheit: 3 })`.
- [ ] **Step 2: rot** (`cargo test --test benachrichtigung_rueckmeldung`, Vitest-Datei).
- [ ] **Step 3: Umsetzen.** In `text.rs`: Art `RueckmeldungUeberfaellig` und Bezug `Einheit` →
  `org_id` des Einsatzes, `berechtigung::load_ausgeblendete_module`; enthält es
  `kraefteuebersicht` nicht, der neue Pfad, sonst `pfad(einsatz_id, bezug)`. Im Frontend der Zweig
  in `ersatzPfad` vor `zielPfad`.
- [ ] **Step 4: grün.** Commit `feat(benachrichtigung): „Rückmeldung überfällig“ springt in den Seitenblick`.

### Task 4: Regel, Kapitel, Bild

**Files:**
- Modify: `frontend/AGENTS.md` (Bedien-Leitlinie, „Rückwege und Fehler“: Regeltext aus der Spec wörtlich)
- Modify: `docs/anwender/kapitel/meldebild.md` (Seitenblick-Schritte, „Rückmeldung und Frist“: Knopf, Vorbelegung, Spalte; Eingang springt in den Seitenblick)
- Bild: `docs/anwender/bilder/meldebild/meldebild-seitenblick.png` über `frontend/e2e/doku-bilder/meldebild.bilder.ts` neu

- [ ] **Step 1:** Texte schreiben; Kapitel-Wächter laufen lassen
  (`vitest run $(git ls-files 'frontend/src/**/*.guard.test.ts') src/hilfe`) und Prettier.
- [ ] **Step 2:** Bildlauf für `meldebild.bilder.ts` nach `cargo build`; Bild ansehen.
- [ ] **Step 3:** Commit `docs(bedienung): Regel „Hinweis trägt seinen Ausweg“, Kapitel Kräfteübersicht`.

### Task 5: e2e

**Files:**
- Create: `frontend/e2e/kraefte-rueckmeldung.spec.ts`

- [ ] **Step 1:** Test „Rückmeldung erfassen löst ‚Keine Rückmeldung‘“: Kräfteübersicht der
  Übungslage, Zeile einer Einheit mit „Keine Rückmeldung“ → Klick → Dialog → „Speichern“ →
  Spalte zeigt „vor 0 min“ (bzw. „vor …“), die Einheit fehlt in „Braucht Aufmerksamkeit“.
- [ ] **Step 2:** Einzeln laufen lassen; Commit `test(e2e): Rückmeldung am Hinweis erfassen`.

### Task 6: Folgeaufgaben und Abschluss

- [ ] F1–F6 aus der Spec mit `zunder-task-anlegen` unter LLH-2254 anlegen, Kennungen in die Spec
  (Abschnitt „Folgeaufgaben“) eintragen, Commit.
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] Bilder der Änderung (Seitenblick mit Knopf, Dialog vorbelegt, Spalte vorher/nachher) per
  Wegwerf-Spec, PR gegen `alpha` mit Bildern.
