# Funkplan: Lücken springen auf das Feld, Sprechgruppen-Lücken mit Dialog — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jede Zeile des Paneels „Lücken“ im Funkplan führt mit einem Klick an die Stelle, an der
man sie schließt: Abschnitt und Einheit per Feldmarke auf das Feld, Sprechgruppen per Dialog
„zuordnen“.

**Architecture:** Die Feldmarke `?feld=<name>` ist ein Link-Auftrag (anwenden, dann räumen) mit
einem Hook, der das Feld über `data-feldmarke` findet, rollt, im Bild hält, hervorhebt und den
Fokus setzt. Der Dialog ist eine Komponente unter `fernmeldewesen/` mit reinem Kern; er schreibt
nur über `SkizzenAktionen.ordneZu`. Die Funkplan-Seite verdrahtet beides in `LueckenZeile`.

**Tech Stack:** React, TypeScript, antd, React Router, TanStack Query, Vitest + Testing Library,
Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md`
(freigegeben am 04.12.2026). Zunder: https://zunder.rubeen.dev/#/aufgabe/w3usu7610pzps3k7pqazy9zj

## Global Constraints

- Nur Frontend, Doku und Regeln; kein Backend, keine Migration, kein neuer Endpunkt.
- Adressen nur über `routing/deeplinks.ts`; kein von Hand gebauter Query-String.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“). Prosa
  (Kommentare, Testbeschreibungen, Commits, UI) deutsch.
- Farben nur über Rollen; Farbliterale in CSS nur in `theme/rollen.css`. Kein `!important`.
- Texte zeigen statt erklären: kein Erklärsatz am Hinweis, keine Eingabe öffnet sich von selbst.
- Fehlendes Recht steht gesperrt mit Kurzgrund da, nie weggelassen und nie nur im Tooltip (M16).
- Zuordnen aus dem Paneel nur über `SkizzenAktionen.ordneZu`; `countLuecken`, `luecken.ts`,
  `NetzStelle.ziel` und die Titel-Links der Tabelle bleiben unverändert.
- Jede Aufgabe per `superpowers:test-driven-development`; vor jeder Datei alle `AGENTS.md` auf
  ihrem Pfad lesen und `scripts/adr-fuer.sh <pfad>…` laufen lassen.
- Kommandos: `mise exec -- pnpm -C frontend …`; Gate vor dem PR
  `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf, ohne `| tail`.
- Commits tragen im Body `Zunder: https://zunder.rubeen.dev/#/aufgabe/w3usu7610pzps3k7pqazy9zj`.

## Review Focus

1. **Link mit Feldmarke auf einen gelöschten Abschnitt:** `DeeplinkHinweis` wie heute, `feld`
   verschwindet still, nichts ist hervorgehoben (Aufgabe 4).
2. **Zurück auf eine Seite, die per Feldmarke betreten wurde:** die Marke ist geräumt, die
   Rollwiederherstellung arbeitet normal, der Sprung läuft kein zweites Mal (Aufgabe 2).
3. **Person rollt selbst, während die Paneele darüber noch laden:** das Halten gibt sofort auf
   und reißt die Seite nicht zurück (Aufgabe 2).
4. **Dialog offen, die Sprechgruppe wird von anderen gelöscht oder schon zugeordnet (Live):** der
   Dialog schließt sich bzw. die Stelle fällt aus der Auswahl; kein Absturz, kein Phantomtreffer
   (Aufgabe 6).
5. **Stelle der Auswahl verliert ihr Schreibrecht nicht, aber der Server lehnt die zweite von
   drei ab:** erste steht unter „Teilnehmer“, zweite und dritte bleiben gewählt, Grund im Dialog,
   erneutes „Zuordnen“ schickt nur noch die zwei (Aufgabe 6).

## Dateien

| Datei | Verantwortung |
|---|---|
| `frontend/src/routing/deeplinks.ts` | Feldnamen je Seite, `feld` in den beiden Pfaden |
| `frontend/src/routing/rollGedaechtnis.ts` | `feld` in `ZIEL_PARAMETER`, `EIGENE_EINGABE` als gemeinsamer Export |
| `frontend/src/routing/useFeldmarke.ts` (neu) | Auftrag anwenden: finden, rollen, halten, Fokus, räumen |
| `frontend/src/components/FeldmarkeZiel.tsx` (neu) | Hülle für ein Ziel, das kein `Datenfeld` ist |
| `frontend/src/components/instrument/Datenraster.tsx`, `datenrasterStil.ts` | `Datenfeld` mit `feldmarke` und `hervorgehoben` |
| `frontend/src/index.css` | Klasse `.feld-hervorgehoben` |
| `frontend/src/pages/EinheitDetailPage.tsx`, `pages/einheit/EinheitKopf.tsx`, `pages/einheit/EinheitFunk.tsx` | drei Ziele der Einheit |
| `frontend/src/pages/EinsatzabschnittePage.tsx`, `pages/einsatzabschnitte/AbschnittDetail.tsx` | Ziel des Abschnitts |
| `frontend/src/fernmeldewesen/sprechgruppeZuordnen.ts` (neu) | reiner Kern des Dialogs |
| `frontend/src/fernmeldewesen/SprechgruppeZuordnenDialog.tsx` (neu) | der Dialog |
| `frontend/src/pages/FunkplanPage.tsx` | Ziele der Lücken, Auslöser, Sperrgrund |
| `frontend/AGENTS.md`, `frontend/src/fernmeldewesen/AGENTS.md`, `docs/architektur/entscheidungen/ADR-<n>-…md` | Regeln |
| `docs/anwender/kapitel/funkplan.md`, `frontend/e2e/…` | Anwenderdoku, e2e |

---

### Task 1: Adressen der Feldmarke

**Files:**
- Modify: `frontend/src/routing/deeplinks.ts` (`einheitDetailPfad` ~Zeile 1009, `einsatzabschnittePfad` ~Zeile 1064)
- Modify: `frontend/src/routing/rollGedaechtnis.ts`, `frontend/src/components/RollWiederherstellung.tsx`
- Test: `frontend/src/routing/deeplinks.test.ts`, `frontend/src/routing/rollGedaechtnis.test.ts`

**Interfaces:**
- Produces:
  - `type EinheitFeld = 'sprechgruppen' | 'funkrufname' | 'telefon'`, `parseEinheitFeld(raw: string | null): EinheitFeld | null`
  - `type AbschnittFeld = 'sprechgruppen'`, `parseAbschnittFeld(raw: string | null): AbschnittFeld | null`
  - `einheitDetailPfad(einsatzId: number, einheitId: number, opts?: { feld?: EinheitFeld }): string`
  - `einsatzabschnittePfad(einsatzId, opts?: { abschnitt?; neu?; ansicht?; feld?: AbschnittFeld }): string`
  - `EIGENE_EINGABE` (`['wheel','touchstart','keydown','pointerdown'] as const`) aus `routing/rollGedaechtnis.ts`

- [x] **Step 1: Tests schreiben** (`deeplinks.test.ts`, `rollGedaechtnis.test.ts`)

```ts
it('die Feldmarke hängt an Einheit und Abschnitt und kommt zurück', () => {
  expect(einheitDetailPfad(1, 10)).toBe('/einsaetze/1/einheiten/10');
  expect(einheitDetailPfad(1, 10, { feld: 'funkrufname' })).toBe(
    '/einsaetze/1/einheiten/10?feld=funkrufname',
  );
  expect(einsatzabschnittePfad(1, { abschnitt: 2, feld: 'sprechgruppen' })).toBe(
    '/einsaetze/1/einsatzabschnitte?abschnitt=2&feld=sprechgruppen',
  );
  expect(parseEinheitFeld('telefon')).toBe('telefon');
  expect(parseAbschnittFeld('sprechgruppen')).toBe('sprechgruppen');
});
it('ein unbekanntes Feld ist keins, auch nicht das einer anderen Seite', () => {
  expect(parseEinheitFeld('leiter')).toBeNull();
  expect(parseEinheitFeld(null)).toBeNull();
  expect(parseAbschnittFeld('funkrufname')).toBeNull();
});
// rollGedaechtnis.test.ts
it('eine Feldmarke ist ein Ziel: die Rollwiederherstellung lässt ihr den Vortritt', () => {
  expect(traegtZiel('?feld=funkrufname')).toBe(true);
});
```

Die genaue Form der vorhandenen Pfade (Basis `/einsaetze/1/…`) vorher an einem Nachbartest
ablesen und die erwarteten Zeichenketten daran angleichen; die Reihenfolge der Parameter folgt
`mitQuery` (erst `abschnitt`, dann `feld`).

- [x] **Step 2: Laufen lassen, rot sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/routing/deeplinks.test.ts src/routing/rollGedaechtnis.test.ts`
Expected: FAIL (`parseEinheitFeld` fehlt, `feld` nicht in der Adresse)

- [x] **Step 3: Umsetzen.** Feldnamen als erschöpfender `Record<…, true>` mit `parse…` wie
  `FUNKPLAN_ANSICHT_ERLAUBT`/`parseFunkplanAnsicht`; `feld` über `mitQuery`. `'feld'` an
  `ZIEL_PARAMETER` anhängen. `EIGENE_EINGABE` aus `RollWiederherstellung.tsx` nach
  `rollGedaechtnis.ts` verschieben und dort importieren (kein Verhalten ändert sich).

- [x] **Step 4: Grün sehen**, dazu `src/routing/rollGedaechtnis.guard.test.ts` und
  `src/components/RollWiederherstellung.test.tsx` (kein Filter heißt `feld`).

- [x] **Step 5: Commit** `feat(routing): Feldmarke ?feld= an Einheit und Abschnitt (LLH-2432)`

---

### Task 2: Baustein Feldmarke

**Files:**
- Create: `frontend/src/routing/useFeldmarke.ts`, `frontend/src/components/FeldmarkeZiel.tsx`
- Modify: `frontend/src/components/instrument/Datenraster.tsx`, `datenrasterStil.ts`, `frontend/src/index.css`
- Test: `frontend/src/routing/useFeldmarke.test.tsx`, `frontend/src/components/instrument/Datenraster.test.tsx`

**Interfaces:**
- Consumes: `useLinkAuftrag` (`routing/useLinkAuftrag.ts`), `ROLL_FRIST_MS`, `EIGENE_EINGABE` (Task 1)
- Produces:
  - `type FeldmarkeLage = 'warten' | 'bereit' | 'verwerfen'`
  - `useFeldmarke<F extends string>(parse: (raw: string | null) => F | null, lage: FeldmarkeLage, traeger?: string | number | null): F | null`
    — liefert das hervorgehobene Feld, solange `traeger` derselbe ist wie bei der Ankunft.
  - `Datenfeld`-Props `feldmarke?: string` (setzt `data-feldmarke`, `tabIndex={-1}`, Umriss aus wie
    `Sprungziel`) und `hervorgehoben?: boolean` (Klasse `feld-hervorgehoben`, kein Inline-Grund)
  - `FeldmarkeZiel({ name: string; hervorgehoben: boolean; children })` — `div` mit denselben
    Attributen und derselben Klasse, für Ziele ohne `Datenfeld`
  - CSS-Klasse `feld-hervorgehoben`

**Verhalten des Hooks** (ein `useEffect`, Abhängigkeiten `lage`, Parameterwert, `traeger`):

1. Parameter `feld` fehlt → nichts. Wert unbekannt (`parse` gibt `null`) **oder** `lage ===
   'verwerfen'` → `auftrag.raeume('feld')`, nichts weiter.
2. `lage === 'warten'` oder `auftrag.verbraucht()` → nichts.
3. `lage === 'bereit'`: Ziel = `document.querySelector('[data-feldmarke="<name>"]')`. Fehlt es →
   `raeume('feld')`. Sonst: Feld und `traeger` in den Zustand, `ziel.scrollIntoView({ block:
   'start' })` (wie `usePaneelSprung`; `scroll-padding-block-start` des Dokuments hält den Rahmen
   frei), Fokus mit `preventScroll` auf `ziel.querySelector('[data-lfh="angabe-anker"]
   button:not([disabled])')`, sonst auf `ziel` selbst, dann `raeume('feld')`.
4. Halten: `ResizeObserver` auf `document.documentElement` und `document.body` ruft
   `scrollIntoView` erneut, bis ein Ereignis aus `EIGENE_EINGABE` am `window` kommt oder
   `ROLL_FRIST_MS` um ist. Aufräumen beim Aushängen. Das Halten überlebt das Räumen des
   Parameters (eigener Ref, nicht an den Parameterwert gebunden).

- [x] **Step 1: Tests schreiben** (`useFeldmarke.test.tsx`; Probe-Komponente mit
  `<div data-feldmarke="funkrufname"><span data-lfh="angabe-anker"><button>Funkrufname
  eintragen</button></span></div>` in einem `MemoryRouter`, `scrollIntoView` als `vi.fn()` am
  Prototyp, `ResizeObserver` als Doppel, das seinen Callback herausgibt, `vi.useFakeTimers()`):

  - „rollt zum Feld, hebt es hervor, setzt den Fokus auf den Auslöser und räumt die Marke“:
    `scrollIntoView` einmal mit `{ block: 'start' }`, Rückgabe `'funkrufname'`,
    `document.activeElement` ist der Knopf, `location.search === ''`.
  - „ohne Auslöser bekommt das Feld selbst den Fokus“ (kein Knopf im Ziel).
  - „bleibt im Bild, wenn darüber Inhalt nachwächst“: Callback des Beobachters auslösen →
    `scrollIntoView` zweimal.
  - „gibt auf, sobald die Person selbst rollt“: `window.dispatchEvent(new Event('wheel'))`, dann
    Callback → weiter einmal.
  - „gibt nach der Frist auf“: `vi.advanceTimersByTime(ROLL_FRIST_MS)`, dann Callback → einmal.
  - „wartet, bis die Seite bereit ist“: `lage='warten'` → nichts, Marke steht noch; Wechsel auf
    `'bereit'` → Sprung.
  - „ein unbekannter Wert wird still geräumt“ (`?feld=quatsch`): kein Rollen, Adresse leer.
  - „verwirft die Marke, wenn die Seite ihr Ziel nicht hat“ (`lage='verwerfen'`).
  - „wirkt einmal je Verlaufseintrag“: nach dem Sprung neu rendern mit neuer Abhängigkeit → kein
    zweites Rollen aus dem Auftrag.
  - „die Hervorhebung endet mit dem Träger“: `traeger` 1 → 2 ⇒ Rückgabe `null`.
  - `Datenraster.test.tsx`: „ein hervorgehobenes Datenfeld trägt die Klasse und keinen eigenen
    Grund“ (`toHaveClass('feld-hervorgehoben')`, `style.background === ''`, `data-feldmarke`,
    `tabindex="-1"`); „ohne Marke bleibt alles wie bisher“ (kein `tabindex`, Grund inline).

- [x] **Step 2: Rot sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/routing/useFeldmarke.test.tsx src/components/instrument/Datenraster.test.tsx`

- [x] **Step 3: Umsetzen.** `datenfeldStil` bekommt einen vierten Parameter `hervorgehoben:
  boolean` und lässt dann `background` weg. Klasse in `index.css` direkt unter der Regel für
  `.zeile-hervorgehoben`, mit denselben Werten:

```css
.feld-hervorgehoben {
  background-color: var(--lfh-bedien-flaeche);
  box-shadow:
    inset 0 2px 0 var(--lfh-bedien),
    inset 0 -2px 0 var(--lfh-bedien);
}
```

- [x] **Step 4: Grün sehen**, dazu `mise exec -- pnpm -C frontend tsc --noEmit` (alle Aufrufer
  von `datenfeldStil` angepasst).

- [x] **Step 5: Commit** `feat(frontend): Baustein Feldmarke, Datenfeld hervorhebbar (LLH-2432)`

---

### Task 3: Ziele auf der Seite der Einheit

**Files:**
- Modify: `frontend/src/pages/EinheitDetailPage.tsx`, `frontend/src/pages/einheit/EinheitKopf.tsx` (~Zeile 293), `frontend/src/pages/einheit/EinheitFunk.tsx`
- Test: `frontend/src/pages/EinheitDetailPage.test.tsx`, `frontend/src/pages/einheit/EinheitFunk.test.tsx`, `frontend/src/pages/einheit/EinheitKopf.test.tsx`

**Interfaces:**
- Consumes: `useFeldmarke`, `parseEinheitFeld`, `EinheitFeld`, `Datenfeld`-Props, `FeldmarkeZiel`
- Produces: Prop `feldmarke?: EinheitFeld | null` an `EinheitKopf` und `EinheitFunk`

- [x] **Step 1: Tests schreiben**
  - `EinheitFunk.test.tsx`: „das Feld Sprechgruppen ist Ziel der Feldmarke und hervorgehoben,
    wenn sie es nennt“ (`[data-feldmarke="sprechgruppen"]` mit Klasse bei
    `feldmarke="sprechgruppen"`, ohne Klasse sonst); dasselbe für `telefon` (die Hülle um
    `VerbindungenAngabe`).
  - `EinheitKopf.test.tsx`: dasselbe für `funkrufname`.
  - `EinheitDetailPage.test.tsx` (Route mit `?feld=funkrufname`, echte Komponenten):
    „`?feld=funkrufname` hebt das Feld hervor, setzt den Fokus auf ‚Funkrufname eintragen‘ und
    räumt die Marke“ (Einheit im Test ohne Funkrufname; `screen.getByRole('button', { name:
    'Funkrufname eintragen' })` hat den Fokus; kein Eingabefeld ist offen); „ohne Schreibrecht
    bekommt das Feld selbst den Fokus“; „`?feld=telefon` setzt den Fokus auf den Auslöser im
    Paneel ‚Telefon und weitere Verbindungen‘“.

  Die zugänglichen Namen der Auslöser vorher an `InlineAngabe.tsx` (Zeilen ~971, ~1005) und
  `components/VerbindungenFeld.tsx` ablesen. Trägt der Auslöser der Verbindungen kein
  `data-lfh="angabe-anker"` um sich, bekommt er es dort (eine Zeile), nicht einen zweiten Selektor
  im Hook.

- [x] **Step 2: Rot sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/pages/EinheitDetailPage.test.tsx src/pages/einheit/EinheitFunk.test.tsx src/pages/einheit/EinheitKopf.test.tsx`

- [x] **Step 3: Umsetzen.** Seite: `const feldmarke = useFeldmarke(parseEinheitFeld, einheit ?
  'bereit' : 'warten', einheitId)`; an Kopf und Funk durchreichen. Scheitert das Laden der
  Einheit (Fehlerzustand der Seite), `'verwerfen'`. Kopf und Funk: `feldmarke="…"` und
  `hervorgehoben={feldmarke === '…'}` am `Datenfeld`; das Telefon-Paneel bekommt `FeldmarkeZiel`
  um die Angabe.

- [x] **Step 4: Grün sehen** (die drei Dateien, dazu `src/pages/einheit`).

- [x] **Step 5: Commit** `feat(einheiten): Feldmarke auf Sprechgruppen, Funkrufname und Telefon (LLH-2432)`

---

### Task 4: Ziel am Abschnitt

**Files:**
- Modify: `frontend/src/pages/EinsatzabschnittePage.tsx` (~Zeilen 273, 1057), `frontend/src/pages/einsatzabschnitte/AbschnittDetail.tsx` (~Zeile 237)
- Test: `frontend/src/pages/EinsatzabschnittePage.test.tsx`, `frontend/src/pages/einsatzabschnitte/AbschnittDetail.test.tsx`

**Interfaces:**
- Consumes: `useFeldmarke`, `parseAbschnittFeld`, `AbschnittFeld`
- Produces: Prop `feldmarke?: AbschnittFeld | null` an `AbschnittDetail`

**Lage der Feldmarke auf der Seite:** `'warten'`, solange die Abschnitte laden oder der Parameter
`abschnitt` noch in der Adresse steht (sein Auftrag läuft zuerst); `'bereit'`, sobald ein
Abschnitt gewählt ist und die Ansicht „Gliederung“ sein Detail zeichnet; sonst `'verwerfen'`
(Abschnitt gibt es nicht, oder der Link trug nur `feld`). `traeger` ist die ID des gewählten
Abschnitts.

- [x] **Step 1: Tests schreiben** (`EinsatzabschnittePage.test.tsx`)
  - „`?abschnitt=2&feld=sprechgruppen` wählt den Abschnitt, hebt das Feld Sprechgruppen hervor
    und räumt beide Parameter“ (`location.search === ''`, Klasse am
    `[data-feldmarke="sprechgruppen"]`, Fokus auf „Sprechgruppen eintragen“).
  - „ein Abschnitt, den es nicht gibt: der Hinweis steht wie bisher, die Feldmarke ist weg und
    nichts ist hervorgehoben“ (`?abschnitt=999&feld=sprechgruppen`).
  - „wer danach einen anderen Abschnitt wählt, sieht dort keine Hervorhebung“.
  - „`?feld=sprechgruppen` allein wird still geräumt“.
  - `AbschnittDetail.test.tsx`: Feld trägt `data-feldmarke`, Klasse nur mit `feldmarke`.

- [x] **Step 2: Rot sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/pages/EinsatzabschnittePage.test.tsx src/pages/einsatzabschnitte/AbschnittDetail.test.tsx`

- [x] **Step 3: Umsetzen** wie beschrieben; `useQueryParamSelektion('abschnitt', …)` bleibt
  unverändert.

- [x] **Step 4: Grün sehen.**

- [x] **Step 5: Commit** `feat(abschnitte): Feldmarke auf das Feld Sprechgruppen (LLH-2432)`

---

### Task 5: Ziele der Lücken im Funkplan

**Files:**
- Modify: `frontend/src/pages/FunkplanPage.tsx` (~Zeilen 867–878, 976–1024, 1101)
- Test: `frontend/src/pages/FunkplanPage.test.tsx` (Block „Lücken und Rechteweiche“)

**Interfaces:**
- Consumes: `einheitDetailPfad(…, { feld })`, `einsatzabschnittePfad(…, { abschnitt, feld })`,
  `einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' })`

- [x] **Step 1: Test schreiben**

```tsx
it('jede Lücke an Abschnitt oder Einheit führt auf das Feld, an dem die Angabe fehlt', async () => {
  setup();
  const ziel = async (titel: string, name: string) =>
    (await within(lueckenZeile(titel)).findByRole('link', { name })).getAttribute('href');
  expect(await ziel('Abschnitte ohne Sprechgruppe', 'Abschnitt Süd')).toBe(
    '/einsaetze/1/einsatzabschnitte?abschnitt=2&feld=sprechgruppen',
  );
  expect(await ziel('Einheiten ohne Sprechgruppe', '1. Zug')).toBe(
    '/einsaetze/1/einheiten/10?feld=sprechgruppen',
  );
});
```

  Dazu je ein Fall mit angepasstem Bestand: „ohne Funkrufname“ → `?feld=funkrufname`, „ohne
  Telefon“ → `?feld=telefon`, „Verbindungen ohne gemeinsame Sprechgruppe“ → untere Stelle mit
  `feld=sprechgruppen` (einmal Einheit, einmal Abschnitt), „Eigene Gegenstelle“ → Link „auf
  Einsatzdaten erfassen“ mit `?paneel=fuehrungsstelle`. Und die Gegenprobe: „die Titel der
  Tabelle führen weiter auf den Datensatz, ohne Feldmarke“ (vorhandener Test „führt jede Zeile
  per Link zu ihrem Pflegeort“ bleibt grün und unverändert).

- [x] **Step 2: Rot sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/pages/FunkplanPage.test.tsx -t "Lücken"`

- [x] **Step 3: Umsetzen.** Eigene Zielbauer nur für die Lücken (`lueckeAbschnittZiel`,
  `lueckeEinheitZiel(id, feld)`); `abschnittZiel` und `funkplanKarte.titel.ziel` bleiben.

- [x] **Step 4: Grün sehen** (ganze Datei).

- [x] **Step 5: Commit** `feat(funkplan): Lücken an Abschnitt und Einheit springen auf das Feld (LLH-2432)`

---

### Task 6: Dialog „Sprechgruppe zuordnen“

**Files:**
- Create: `frontend/src/fernmeldewesen/sprechgruppeZuordnen.ts`, `frontend/src/fernmeldewesen/SprechgruppeZuordnenDialog.tsx`
- Modify: `frontend/src/pages/FunkplanPage.tsx` (`LueckenTreffer`, `LueckenZeile`, die beiden Sprechgruppen-Zeilen)
- Test: `frontend/src/fernmeldewesen/sprechgruppeZuordnen.test.ts`, `frontend/src/fernmeldewesen/SprechgruppeZuordnenDialog.test.tsx`, `frontend/src/pages/FunkplanPage.test.tsx`

**Interfaces:**
- Consumes: `Fernmeldenetz`, `NetzStelle`, `NetzSchiene` (`fernmeldewesen/fernmeldeskizze.ts`),
  `SkizzenAktionen.ordneZu(stelle: string, sprechgruppeId: number)`, `rechtGrund`
  (`fernmeldewesen/skizze/bedienung.ts`), `flaechenGrund`-Wortlaut „Kein Schreibrecht im
  Einsatz“, `OHNE_VERBINDUNG_NICHT_AENDERBAR` (`offline/verbindung.ts`), `SpeicherFehler`
  (`components/SpeicherHinweis.tsx`), Pfade aus Task 1
- Produces:
  - `interface WaehlbareStelle { key: string; bezeichnung: string; rufname: string | null; gesperrt: string | null }`
  - `interface StellenGruppe { titel: string; stellen: WaehlbareStelle[] }`
  - `zuordnenLage(netz: Fernmeldenetz, sprechgruppeId: number): { zeichen: string; teilnehmer: NetzStelle[]; gruppen: StellenGruppe[] } | null` — `null`, wenn es die Sprechgruppe nicht (mehr) gibt
  - `teilnehmerZiel(einsatzId: number, stelle: NetzStelle): string | null`
  - `ordneStellenZu(p: { stellen: string[]; sprechgruppeId: number; ordneZu: SkizzenAktionen['ordneZu']; onSchritt?: (key: string) => void }): Promise<{ angekommen: string[]; fehler: unknown }>` — `fehler` ist `null`, wenn alles ankam
  - `SprechgruppeZuordnenDialog({ einsatzId, netz, sprechgruppeId, aktionen, onSchliessen }: { einsatzId: number; netz: Fernmeldenetz; sprechgruppeId: number | null; aktionen: SkizzenAktionen; onSchliessen: () => void })` — offen, solange `sprechgruppeId != null`
  - `LueckenTreffer.zuordnen?: number` (ID der Sprechgruppe), `LueckenTreffer.zeichen?: string`;
    `LueckenZeile`-Props `onZuordnen?: (sprechgruppeId: number) => void`, `zuordnenGrund?: string | null`

**Festlegungen:**
- Gruppen in der Folge Führungsstelle, Abschnitte, Einheiten, externe Stellen, Komponenten;
  Überschriften „Führungsstelle“, „Abschnitte“, „Einheiten“, „Externe Stellen“, „Komponenten“;
  leere Gruppen fehlen. Leertext der Auswahl, wenn keine Stelle übrig ist: „Alle Stellen
  zugeordnet“.
- `gesperrt` ist `rechtGrund(stelle.recht)`, wenn `!stelle.schreibbar`, sonst `null`.
- `zeichen` kommt von der Schiene (`netz.schienen`), sonst aus derselben Funktion, mit der
  `fernmeldeskizze.ts` es für eine Schiene bildet (dort nachlesen, nicht nachbauen).
- `teilnehmerZiel`: Abschnitt → `einsatzabschnittePfad(…, { abschnitt, feld: 'sprechgruppen' })`,
  Einheit → `einheitDetailPfad(…, { feld: 'sprechgruppen' })`, Führungsstelle →
  `einsatzdatenPfad(…, { paneel: 'fuehrungsstelle' })`, externe Stelle →
  `kommunikationsplanPfad(…)`, Komponente → `null`.
- `ordneZu` ohne dritten Parameter: der Vorgabestatus ist „bestehend“ (in
  `api/`-Aufruf `ordneSprechgruppeZu` nachlesen; ist die Vorgabe eine andere, `'bestehend'`
  ausdrücklich übergeben und den Test anpassen).
- Dialog: antd-`Modal` nach dem Muster der vorhandenen kurzen Modale (`components/Erfassung.tsx`
  als Vorbild für Knopfreihe und Fokus), Titel „<Zeichen> zuordnen“, Zeile „Teilnehmer“ (Links
  bzw. Text, ohne Teilnehmer „keine“), Feld „Stellen“ als `Select mode="multiple"` mit
  `showSearch`, Optionen gruppiert, zweite Zeile der Rufname, gesperrte Option `disabled` mit
  ihrem Kurzgrund im Optionstext. Knöpfe „Abbrechen“ und „Zuordnen“ (gesperrt ohne Auswahl).
- Speichern: `ordneStellenZu` mit der Auswahl in ihrer Reihenfolge. Jeder angekommene Schlüssel
  fällt aus der Auswahl. Alles angekommen → Dialog schließt. Ablehnung → `SpeicherFehler` im
  Dialog, Dialog bleibt offen, Rest bleibt gewählt. Kein Toast.
- Live: gibt `zuordnenLage` `null` zurück, schließt der Dialog (`onSchliessen`); ein gewählter
  Schlüssel, der nicht mehr unter den wählbaren steht, fällt aus der Auswahl.
- Auslöser in `LueckenZeile`, Rangfolge je Treffer: Skizze (`onWahl && element`) → `WahlKnopf`
  wie bisher; sonst `zuordnen != null` → Knopf in derselben Optik mit `aria-label="<zeichen>
  zuordnen"`, gesperrt ohne `onZuordnen`; sonst Link bzw. Text wie bisher. Steht mindestens ein
  gesperrter Zuordnen-Treffer in der Zeile, nennt die Kopfzeile der Lücke `zuordnenGrund` einmal
  in `rollen.gedaempft`. Im Druck (`druckt`) bleiben die Treffer Text.
- `zuordnenGrund` auf der Seite: ohne Verbindung `OHNE_VERBINDUNG_NICHT_AENDERBAR`, sonst ohne
  Schreibrecht „Kein Schreibrecht im Einsatz“ (die Konstante aus `skizze/bedienung.ts`
  exportieren und nutzen, nicht kopieren), mit Aktionen `null`.

- [x] **Step 1: Kern-Tests schreiben** (`sprechgruppeZuordnen.test.ts`, Netz über
  `baueFernmeldenetz` mit kleinem Bestand wie in `fernmeldeskizze.test.ts`)
  - „bietet alle Stellen an, die die Sprechgruppe noch nicht tragen, in der Folge der
    Kanalbelegung“ (Teilnehmer fehlt unter `gruppen`, Titel und Reihenfolge wie oben).
  - „eine Stelle ohne Schreibrecht steht gesperrt da, mit Kurzgrund“ (`gesperrt === 'Einheiten:
    kein Schreibrecht'`).
  - „kennt die Sprechgruppe nicht mehr: keine Lage“ (`null`).
  - „Ziele der Teilnehmer“: je Art die Adresse oben, Komponente `null`.
  - „ordnet eine Stelle nach der anderen zu, in der Folge der Auswahl“:
    `ordneZu` als `vi.fn().mockResolvedValue(undefined)`; Aufrufe `[['ab-2', 9], ['eh-10', 9]]`,
    der zweite beginnt erst nach dem ersten; Ergebnis `{ angekommen: ['ab-2','eh-10'], fehler: null }`.
  - „hält bei der ersten Ablehnung an“: zweiter Aufruf wirft `new ApiError(403, …)`; dritter wird
    nie gerufen; Ergebnis `angekommen: ['ab-2']`, `fehler` ist der Fehler.

- [x] **Step 2: Rot sehen**, **Step 3: Kern umsetzen**, **Step 4: Grün sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/fernmeldewesen/sprechgruppeZuordnen.test.ts`

- [x] **Step 5: Commit** `feat(fernmeldewesen): Kern für „Sprechgruppe zuordnen“ (LLH-2432)`

- [x] **Step 6: Dialog-Tests schreiben** (`SprechgruppeZuordnenDialog.test.tsx`)
  - „nennt die Sprechgruppe im Titel und ihre Teilnehmer mit Link“ (Dialog mit Namen „DMO 505
    zuordnen“; Link „Abschnitt Nord“ → `…?abschnitt=1&feld=sprechgruppen`).
  - „ohne Teilnehmer steht ‚keine‘“.
  - „‚Zuordnen‘ ist gesperrt, bis eine Stelle gewählt ist“.
  - „ordnet die gewählten Stellen zu und schließt“ (`ordneZu` mit `('ab-2', 9)` und `('eh-10',
    9)` in dieser Folge, `onSchliessen` einmal).
  - „lehnt der Server eine Stelle ab, bleibt der Dialog offen: der Grund steht da, der Rest
    bleibt gewählt“ (`role="alert"` mit „Nicht gespeichert“; erneutes „Zuordnen“ ruft `ordneZu`
    nur noch für den Rest).
  - „eine Stelle ohne Schreibrecht ist nicht wählbar und nennt ihren Grund“.
  - „verschwindet die Sprechgruppe, schließt der Dialog“ (neu rendern mit Netz ohne sie).

- [x] **Step 7: Rot sehen**, **Step 8: Dialog umsetzen**, **Step 9: Grün sehen**

Run: `mise exec -- pnpm -C frontend vitest run src/fernmeldewesen/SprechgruppeZuordnenDialog.test.tsx`

- [x] **Step 10: Seiten-Tests schreiben** (`FunkplanPage.test.tsx`; die Schreibaufrufe der Seite
  über `vi.mock('../fernmeldewesen/useSkizzenAktionen')` mit einem Doppel, das `ordneZu` als
  `vi.fn()` liefert bzw. `null`; `skizzenRechte` bleibt echt über `importOriginal`)
  - „eine einsatzlokale Sprechgruppe ohne Zuordnung öffnet am Treffer den Dialog“ (Knopf „DMO 999
    zuordnen“ in der Zeile „Einsatzlokale Sprechgruppen ohne Zuordnung“ → Dialog „DMO 999
    zuordnen“).
  - „eine Sprechgruppe mit nur einem Teilnehmer ebenso, auch in der Darstellung Sprechgruppen“.
  - „ohne Schreibrecht stehen die Treffer gesperrt da und die Zeile nennt den Grund einmal“
    (`meine_rolle` lesend: Knopf `toBeDisabled()`, Text „Kein Schreibrecht im Einsatz“ genau
    einmal in der Zeile).
  - „in der Skizze wählt der Treffer weiter sein Element“ (vorhandener Test bleibt grün).
  - „im Druck stehen die Treffer als Text“ (kein Knopf „… zuordnen“ in der Druckfassung, falls
    die Seite eine eigene Druckfassung der Lücken rendert; sonst entfällt der Fall und die
    Druck-CSS regelt es wie für `WahlKnopf`).

- [x] **Step 11: Rot sehen**, **Step 12: Seite verdrahten** (Zustand `zuordnenId: number |
  null`, Dialog nur mit `aktionen`), **Step 13: Grün sehen** (ganze Datei, dazu
  `mise exec -- pnpm -C frontend tsc --noEmit`)

- [x] **Step 14: Commit** `feat(funkplan): Sprechgruppen-Lücken mit Dialog „zuordnen“ (LLH-2432)`

---

### Task 7: Regeln und ADR

**Files:**
- Modify: `frontend/AGENTS.md` („Deeplink-Muster“ ~Zeile 1983, „Deeplink-Hervorhebung“ ~Zeile 789), `frontend/src/fernmeldewesen/AGENTS.md` (Funkplan)
- Create: `docs/architektur/entscheidungen/ADR-<n>-ein-hinweis-auf-eine-fehlende-angabe-springt-mit-der-feldmarke-auf-das-feld-und-oeffnet-nichts.md`

- [x] **Step 1: Nummer bestimmen.** `git fetch origin alpha`, höchste Nummer unter
  `docs/architektur/entscheidungen/` auf `origin/alpha` und in offenen PRs
  (`gh api 'repos/rubenvitt/lifeline-hub/pulls?state=open&per_page=100'`, Dateien mit `ADR-`)
  ansehen; die nächste freie nehmen (Stand beim Schreiben: ADR-0156 ist die letzte).

- [x] **Step 2: ADR schreiben** nach `VORLAGE.md`, unter 80 Zeilen. Kopf: `status: angenommen`,
  `datum: 2026-12-04`, `gilt_fuer`: `frontend/src/routing/deeplinks.ts`,
  `frontend/src/routing/rollGedaechtnis.ts`, `frontend/src/routing/useFeldmarke.ts`,
  `frontend/src/pages/EinheitDetailPage.tsx`, `frontend/src/pages/EinsatzabschnittePage.tsx`;
  `herleitung`: das Design-Doc. Regeln: MUST Feldmarke `?feld=<name>` für einen Hinweis auf eine
  fehlende Angabe an einem Feld; MUST Namen je Seite erschöpfend in `routing/deeplinks.ts`; MUST
  NOT bei der Ankunft eine Eingabe öffnen; MUST `feld` in `ZIEL_PARAMETER`; SHOULD ein neuer
  Hinweis die Feldmarke nehmen statt eines eigenen Parameters. Prüfung:

```sh
verlange "'feld'" 'frontend/src/routing/rollGedaechtnis.ts'
verlange 'feld\?: EinheitFeld' 'frontend/src/routing/deeplinks.ts'
verlange 'feld\?: AbschnittFeld' 'frontend/src/routing/deeplinks.ts'
```

- [x] **Step 3: Regelzeilen schreiben.** „Deeplink-Muster“: ein Spiegelstrich **Feldmarke**
  (Auftrag an Item-Route oder Auswahl, Namen erschöpfend, Verhalten in vier Stichworten: rollt
  und bleibt im Bild, hebt hervor, Fokus auf den Auslöser, öffnet nichts; Baustein
  `routing/useFeldmarke.ts`, Ziel über `Datenfeld feldmarke` oder `FeldmarkeZiel`; Verweis auf
  die ADR). „Deeplink-Hervorhebung“: Ergänzung „auch am Feld (`.feld-hervorgehoben`), dieselben
  Rollen“. `fernmeldewesen/AGENTS.md`, Funkplan: „Jede Zeile des Paneels ‚Lücken‘ trägt ihren
  Ausweg (Feldmarke oder Dialog ‚zuordnen‘); zugeordnet wird aus dem Paneel nur über
  `SkizzenAktionen.ordneZu`.“ Keine Regel doppelt; Begründungen bleiben im Design-Doc.

- [x] **Step 4: Prüfen**

Run: `./scripts/check-all.sh --nur schnell` (bzw. das Bündel, das ADR-Prüfung und Prettier der
`AGENTS.md` trägt; Name im Skriptkopf nachlesen)
Expected: grün, die ADR-Prüfung nennt die neue ADR als erfüllt

- [x] **Step 5: Commit** `docs(regeln): Feldmarke als Deeplink-Muster, ADR (LLH-2432)`

---

### Task 8: e2e

**Files:**
- Modify: `frontend/e2e/funkplan.spec.ts`, `frontend/e2e/deeplink-hervorhebung-kontrast.spec.ts` (Kern `funkplan-kern.ts` bei Bedarf)

Vorher `frontend/e2e/AGENTS.md` lesen.

- [ ] **Step 1: Fälle schreiben**
  - `funkplan.spec.ts`: „Lücke ‚Einheiten ohne Funkrufname‘ führt auf das Feld: im Bild,
    hervorgehoben, Fokus auf dem Auslöser“ — Einheit ohne Funkrufname seeden, im Paneel „Lücken“
    auf ihren Namen klicken; erwarten: Adresse ohne `feld`, `[data-feldmarke="funkrufname"]` hat
    die Klasse `feld-hervorgehoben` und liegt im Viewport (`toBeInViewport()`), der Knopf
    „Funkrufname eintragen“ hat den Fokus, kein Eingabefeld ist offen.
  - `funkplan.spec.ts`: „Sprechgruppe mit nur einem Teilnehmer: eine weitere Stelle zuordnen
    nimmt sie aus der Zeile, und die Zahl im Kopf sinkt um eins“ — Zahl im Kopf des Paneels
    vorher lesen, Dialog über den Treffer öffnen, eine Stelle wählen, „Zuordnen“; der Treffer
    fehlt in der Zeile, die Zahl ist um eins kleiner.
  - `deeplink-hervorhebung-kontrast.spec.ts`: je Modus (Tag, Nacht) „Feld per Feldmarke —
    Etikett und Wert auf der Hervorhebung“ mit den Kontrasthelfern der Datei und derselben
    Schwelle wie die Tabellenzeile.

- [ ] **Step 2: Laufen lassen**

Run: `mise exec -- pnpm -C frontend exec playwright test e2e/funkplan.spec.ts e2e/deeplink-hervorhebung-kontrast.spec.ts --trace off`
Expected: PASS (neue und alte Fälle). Der genaue Startbefehl samt Backend steht in
`frontend/e2e/AGENTS.md`; ihm folgen.

- [ ] **Step 3: Commit** `test(e2e): Feldsprung und Zuordnen aus den Funkplan-Lücken (LLH-2432)`

---

### Task 9: Anwenderdoku, Design System, Abschluss

**Files:**
- Modify: `docs/anwender/kapitel/funkplan.md` (Abschnitte „Den Funkplan lesen und Lücken schließen“ ~Zeilen 21–30, „Lücken“ ~Zeilen 192–198), ggf. Bild `funkplan/tabelle.png`
- Regenerate: Design System

Vorher `docs/anwender/AGENTS.md` lesen.

- [ ] **Step 1: Kapitel anpassen.** Schritt 3 sagt statt „führt zum Datensatz“: der Name führt
  auf das Feld, an dem die Angabe fehlt; bei einer Sprechgruppe öffnet er „zuordnen“. Abschnitt
  „Lücken“: je Zeile, wohin der Treffer führt; der Dialog in zwei Sätzen (mehrere Stellen in
  einem Zug, eine Stelle ohne Schreibrecht steht gesperrt da). Kapitelform und Wächter der
  Anwenderdoku einhalten.
- [ ] **Step 2: Bilder.** `mise exec -- pnpm -C frontend doku:bilder --grep funkplan`; geänderte
  Bilder mitcommitten, unveränderte nicht.
- [ ] **Step 3: Design System** neu erzeugen: `mise exec -- pnpm -C frontend design-system`;
  das Ergebnis mitcommitten (veröffentlicht wird nach dem Merge, `frontend/AGENTS.md`).
- [ ] **Step 4: Gate**

Run: `./scripts/check-all.sh --geaendert --ohne-e2e`
Expected: alle Schritte grün

- [ ] **Step 5: Commit** `docs(anwender): Funkplan-Lücken führen auf das Feld bzw. öffnen „zuordnen“ (LLH-2432)`
- [ ] **Step 6: Bilder der Änderung** nach `dev-zunder-ausfuehren`, „Bilder der Änderung“
  (Wegwerf-Spec `frontend/e2e/doku-bilder/zz-w3usu761.bilder.ts`, Bilder unter
  `pr-bilder/w3usu761/`, im nächsten Commit wieder entfernt): Lücken-Paneel, Einheit nach dem
  Sprung auf „Funkrufname“, Abschnitt nach dem Sprung, Dialog „zuordnen“, gesperrte Treffer ohne
  Schreibrecht.
- [ ] **Step 7: Plan abhaken, PR gegen `alpha`** (Entwurf, Plan und Umsetzung zusammen), Zunder
  auf `review` mit `pr_url`.

## Selbstprüfung gegen den Entwurf

- Ziele 1–3, Tabelle der Lücken-Ziele, Verhalten bei der Ankunft (vier Punkte), zwei Aufträge am
  Abschnitt, `ZIEL_PARAMETER`: Aufgaben 1–5.
- Dialog mit allen Spiegelstrichen (Auslöser, Titel, Teilnehmer, Feld „Stellen“, Speichern,
  Fehler, ohne Aktionen, schmaler Bildschirm, Druck, Live): Aufgabe 6. „Schmaler Bildschirm“
  heißt hier: der Dialog hängt nicht an `flaechenGrund`; ein eigener Test entfällt, das Bild auf
  390 px gehört zu den Bildern der Änderung.
- Regeln und ADR: Aufgabe 7. Tests des Entwurfs: Aufgaben 1–6 (Vitest), 8 (e2e).
- „Dem Bauenden überlassen“ ist hier entschieden: Hook `useFeldmarke` + `data-feldmarke`,
  Hülle `FeldmarkeZiel`, Dialog `fernmeldewesen/SprechgruppeZuordnenDialog.tsx`,
  Gruppenüberschriften und Leertext, Sperrgrund in der Kopfzeile der Lücke.
