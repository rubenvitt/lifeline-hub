# Rückmeldung per E-Mail — Umsetzungsplan (LLH-2285)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** „Rückmeldung geben“ in der Hilfe führt per E-Mail statt über das GitHub-Formular, auch auf gekoppelten Geräten.

**Architecture:** `frontend/src/rueckmeldung/adresse.ts` erzeugt statt der Formular-URL einen Angaben-Text und einen `mailto:`-Link; `HilfePage.tsx` zeigt Adresse, Mail-Knopf und Angaben. Kapitel und Anleitungen ziehen nach. Formular, Workflow und `SECURITY.md` bleiben.

**Tech Stack:** React, antd, Vitest/Testing Library, Playwright-Bildlauf.

**Spec:** `docs/superpowers/specs/2026-12-07-et63zahb-rueckmeldung-email-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/et63zahb4zuakqepotv57ko3

## Global Constraints

- Adresse genau `rueckmeldung@lifeline-hub.de`; Betreff genau `Rückmeldung`.
- Im Link und im Text nur das Routenmuster, nie Kennungen, Namen oder Serveradresse.
- Kein Satz, der die Bedienung erklärt (`frontend/AGENTS.md`, Bedien-Leitlinie).
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`); Prosa deutsch.
- Node/pnpm nur über `mise exec --`.

## Review Focus

1. Rechner ohne Mailprogramm: Adresse und Angaben stehen trotzdem als Text da (Test in Task 2).
2. Pfad mit Kennung (`/einsatz/42/etb`) darf weder im `mailto:` noch im Angaben-Text auftauchen (Tests in Task 1 und 2).
3. Umlaute und Zeilenumbrüche im `mailto:` korrekt kodiert (`%C3%BC`, `%0A`; kein `+` für Leerzeichen) (Test in Task 1).
4. Gekoppeltes Gerät: Abschnitt sichtbar, Oberfläche beginnt mit „Gekoppeltes Gerät“ (Test in Task 2).
5. Ohne Zwischenablage (kein Secure Context) fehlen nur die Kopierknöpfe — trägt `KopierbarerText` schon, kein neuer Test.

---

### Task 1: Angaben und Mail-Link in `adresse.ts`

**Files:**
- Modify: `frontend/src/rueckmeldung/adresse.ts`
- Test: `frontend/src/rueckmeldung/adresse.test.ts`

**Interfaces:**
- Produces:
  - `export const RUECKMELDUNG_EMAIL = 'rueckmeldung@lifeline-hub.de'`
  - `export function rueckmeldungsAngaben(args: { version: string; pfad: string; routen?: RouteObject[] | null; huelle?: boolean; platform?: string | null; geraet?: boolean }): string` — Zeilen `Version: <v>`, `Oberfläche: <o>`, `Bereich der App: <muster>` (letzte Zeile fehlt ohne Muster), mit `\n` verbunden. Mit `geraet: true` lautet die Oberfläche `Gekoppeltes Gerät · <o>`.
  - `export function rueckmeldungsMailto(angaben: string): string` — `mailto:rueckmeldung@lifeline-hub.de?subject=…&body=…`, beide per `encodeURIComponent`; der Body ist `angaben` + `\n\n`.
  - Entfällt: `RUECKMELDUNG_FORMULAR`, `rueckmeldungsAdresse`. Bleiben: `routenMuster`, `merkeRouten`, `gemerktesRoutenMuster`.

- [ ] **Step 1: Tests umschreiben** — `describe('rueckmeldungsAngaben (LLH-2285)')`: Version `1.0.0-beta.1`, Pfad `/einsatz/7f3a/etb`, `huelle: true` → genau `'Version: 1.0.0-beta.1\nOberfläche: Desktop-App\nBereich der App: /einsatz/:id/etb'`, enthält nicht `7f3a`; ohne Routen genau zwei Zeilen; `geraet: true, huelle: false` → `Oberfläche: Gekoppeltes Gerät · Browser`. `describe('rueckmeldungsMailto (LLH-2285)')`: beginnt mit `mailto:rueckmeldung@lifeline-hub.de?`, `subject=R%C3%BCckmeldung`, Body enthält `%0A`, kein `+`; `decodeURIComponent` des Bodys beginnt mit den Angaben. Die Hüllen-Tests lesen die Oberfläche aus `rueckmeldungsAngaben` (Zeile `Oberfläche: …`).
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/rueckmeldung/adresse.test.ts` → FAIL (Exporte fehlen).
- [ ] **Step 3:** In `adresse.ts` umsetzen, Kopfkommentar auf E-Mail (LLH-2285) umschreiben; Hinweis auf Formular-Feld-`id`s entfällt.
- [ ] **Step 4:** Test erneut → PASS.
- [ ] **Step 5:** Commit `feat(rueckmeldung): Angaben und Mail-Link statt Formular-Adresse (LLH-2285)` (zusammen mit Task 2, weil `HilfePage.tsx` sonst nicht baut).

### Task 2: Abschnitt in der Hilfe

**Files:**
- Modify: `frontend/src/hilfe/HilfePage.tsx` (Abschnitt `rueckmeldungAbschnitt`, `openRueckmeldung`, `isRueckmeldungSichtbar`)
- Modify: `frontend/src/hilfe/Hilfe.css` (`.hilfe-rueckmeldung__*`, Abstände nur aus `var(--lfh-luft-*)`, wenn neu)
- Test: `frontend/src/hilfe/HilfePage.test.tsx` (Block „Rückmeldung und Lizenzen“)

**Interfaces:**
- Consumes: `RUECKMELDUNG_EMAIL`, `rueckmeldungsAngaben`, `rueckmeldungsMailto` aus Task 1; `KopierbarerText` (`components/KopierbarerText.tsx`, Props `text`, `bezeichnung`).

- [ ] **Step 1: Tests umschreiben** — Knopf ist jetzt ein Link `E-Mail schreiben` mit `href` `mailto:…`; `window.open`-Spy entfällt, `seiteVonAdresse` liest `Bereich der App:` aus dem dekodierten Body. Fälle: Übersicht trägt Link, Adresse `rueckmeldung@lifeline-hub.de` als Text und Lizenzen; Herkunft `/einsatz/42/etb` → `Bereich der App: /einsatz/:id/etb`, `href` enthält nicht `42`; Wechsel der Lesergruppe; `von` aus der Adresse; fremder `von` → `/hilfe`; ohne Suchtreffer erreichbar; **gekoppeltes Gerät: Link da, Angaben enthalten `Oberfläche: Gekoppeltes Gerät`** (ersetzt „fehlt“); **widerrufene Kopplung: Link da** (ersetzt „fehlt“); Angaben-Text steht sichtbar im Abschnitt (Review Focus 1).
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/hilfe/HilfePage.test.tsx` → FAIL.
- [ ] **Step 3:** Abschnitt: Frage „Fehler gefunden oder eine Idee?“, `KopierbarerText` mit Adresse (Bezeichnung „Adresse“), antd `Button` mit `href={rueckmeldungsMailto(angaben)}` und Text „E-Mail schreiben“, `KopierbarerText` mit Angaben (Bezeichnung „Angaben“, Darstellung mit erhaltenen Zeilenumbrüchen). Erklärsatz zum Formular entfällt. Sichtbar bei `!laedt`; `geraet: geraet != null` an `rueckmeldungsAngaben`. Kommentare auf LLH-2285.
- [ ] **Step 4:** Test erneut → PASS; `mise exec -- pnpm -C frontend exec tsc -b --noEmit` ohne Fehler (bzw. `pnpm typecheck`).
- [ ] **Step 5:** Commit mit Task 1.

### Task 3: Kapitel, Bild und Anleitungen

**Files:**
- Modify: `docs/anwender/kapitel/rueckmeldung.md`
- Modify: `frontend/e2e/doku-bilder/rueckmeldung.bilder.ts` (Locator auf Link „E-Mail schreiben“, Kopf)
- Regenerate: `docs/anwender/bilder/rueckmeldung/hilfe-rueckmeldung*.png`
- Modify: `scripts/AGENTS.md` („Rückmeldungen“), `scripts/rueckmeldung/einwurf.mjs` (Kopf „DER WEG“)

- [ ] **Step 1:** Kapitel: Überblick, Abläufe „Rückmeldung per E-Mail“ (Hilfe öffnen → „E-Mail schreiben“ oder Adresse und Angaben kopieren), „Sicherheitslücke melden“ nur per E-Mail mit Betreff „Sicherheit:“; Hintergrund: nicht öffentlich, trotzdem keine Namen/Einsatzinhalte; Mitgegebenes (Version, Oberfläche inkl. gekoppeltes Gerät, Bereich als Muster); Übernahme in die Aufgabenliste von Hand; ohne Netz notieren; gekoppelte Geräte haben den Weg; `quellen:` ohne `.github/ISSUE_TEMPLATE/` und `scripts/rueckmeldung/`.
- [ ] **Step 2:** Bilder neu: `cargo build`, dann in `frontend/` `mise exec -- pnpm doku:bilder --grep rueckmeldung`.
- [ ] **Step 3:** `scripts/AGENTS.md` und `einwurf.mjs`: App und Kapitel nennen E-Mail (LLH-2285); Formular bleibt für GitHub-Nutzer, unverlinkt; Satz über `adresse.ts` entfällt.
- [ ] **Step 4:** Doku-Wächter: `./scripts/check-all.sh --geaendert --ohne-e2e` (enthält Doku- und Prettier-Prüfung).
- [ ] **Step 5:** Commit `docs(rueckmeldung): Kapitel und Anleitungen auf E-Mail (LLH-2285)`.

### Task 4: Nachzüge am Board

- [ ] Aufgabe „Mail-Routing für lifeline-hub.de einrichten“ (vor dem Merge) und „Rückmelde-Mails automatisch in den Eingang“ anlegen (`zunder-task-anlegen`).
- [ ] Kommentar an LLH-1544 (Kriterium 6) und LLH-2317 (Punkt 10).
