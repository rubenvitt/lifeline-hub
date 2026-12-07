# Ohne Netz A: Vorhalten ohne Personenbezug — Implementierungsplan (LLH-2491)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/grvqyg2imqoczprgvpkwf34m

**Goal:** Gefahrenmatrix, Pegel, Wetter, Ablösung samt Schichtplan, Verpflegung, Fernmeldeskizze,
Sprechgruppen, Lagebesprechung und die offenen Erinnerungen überstehen ein Neuladen ohne Netz.

**Architecture:** Nur die Registry `LAGEBILD_OFFLINE` in `frontend/src/api/queryKeys.ts` wächst;
Persister, Filter, Liegezeit (`api/queryClient.ts`) und Räumwege lesen sie schon. Ganze Prefixe
kommen nach `einsatz`, Teile eines Prefix (Skizze, offene Erinnerungen, Kennzahlen) nach
`einsatzUnterKeys` (Positivliste je Unter-Key). Pegel und Wetter tragen „veraltet“, Mess- bzw.
Abrufzeit und das Herausfallen abgelaufener Warnungen schon (`pegel/pegelKennzahl.ts`,
`wetter/wetterStand.ts`, gegen `useUhr` = Serveruhr); hier wird das für einen hydrierten Stand
festgehalten, nicht neu gebaut.

**Tech Stack:** React 19, TanStack Query (dehydrate/hydrate), Vitest, Playwright (Prod-Bundle mit
Service Worker).

**Spec:** `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, Abschnitt
„Paket A“; Regeln `frontend/src/offline/AGENTS.md`.

## Global Constraints

- Jede neue Zeile in `LAGEBILD_OFFLINE` und im Guard trägt einen Kommentar mit `LLH-2315` und dem Grund.
- Von `einsatz-erinnerungen` nur die Unter-Keys `offen` und `kennzahlen`; `abgeschlossen` und die Vollliste bleiben draußen.
- Vom Fernmeldewesen zusätzlich nur der Unter-Key `skizze`.
- `schichtplanDruck` (eigener Prefix) bleibt draußen; das Informationstelefon (auch `zaehler`) bleibt draußen, es gehört zu LLH-2494.
- Frist unverändert: höchstens 24 h ab der letzten Serverbestätigung (`HOECHSTLIEGEZEIT_MS`).
- Kapiteltabelle in `ohne-netz.md` ohne Paketbuchstaben, im Wortlaut der Anwenderdoku.
- Kein IndexedDB-Versionssprung, keine neue Datenbank.

## Abstimmung (Ruben, 06.12.2026, Rückfragen an LLH-2491)

- Abgelaufene Warnungen werden als „abgelaufen“ gekennzeichnet, nicht ausgeblendet (Task 2); der
  Verlauf je Einsatz auf dem Server, damit auch online abgelaufene Warnungen stehen bleiben, ist LLH-2509.
- Schriftfeld der Fernmeldeskizze (`gez_name`) und Besatzungsnamen der Ablösung bleiben ungekürzt:
  Einsatzkräfte, deren Namen über `personal` schon auf der Platte liegen.
- Bedienung wie heute: eine Schreibaktion ohne Netz scheitert sofort mit Grund (LLH-1950), keine neue Sperre.

## Review Focus

1. Ein Unter-Key mit weiterem Element (`['einsatz-erinnerungen', 7, 'offen', 'x']`) — er darf nur hinein, wenn Stelle 2 passt; das ist heute so gewollt (Muster Rückmeldungen), der Guard hält es fest.
2. Ein Stand von vor 2 h im Cache, ohne Netz: Pegel zeigt „veraltet“ mit Messzeit, eine seither abgelaufene Warnung steht unter „Abgelaufen“ und zählt nicht mehr; keine sieht frisch aus.
3. Eine Seite, deren Nebenabfrage nicht vorgehalten ist (Schichtmodelle der Org, Verpflegungsvorlagen, Mitglieder in der Skizze), darf ohne Netz nicht als Ganzes auf Fehler fallen.
4. Rechteentzug (403 auf `einsatz-abloesungen`) räumt den neuen Prefix wie jeden anderen (Sperrmarke) — Bestandsmechanik, der Guard deckt die Registry.
5. Schreibaktionen auf den jetzt lesbaren Seiten scheitern ohne Netz sichtbar mit Grund (LLH-1950), nie still.

---

### Task 1: Registry und Guard

**Files:**
- Modify: `frontend/src/api/queryKeys.ts` (`LAGEBILD_OFFLINE`, Kommentar „Bewusst draußen“ davor, Doc-Kommentar von `fernmeldewesenSkizze` und `EINSATZ_KEYS.infotelefon` bleibt)
- Test: `frontend/src/api/lagebildOffline.guard.test.ts`

**Interfaces:**
- Produces: `LAGEBILD_OFFLINE.einsatz` enthält zusätzlich `EINSATZ_KEYS.gefahrenmatrix`, `.pegel`, `.wetter`, `.abloesungen`, `.verpflegung`, `.sprechgruppen`, `.lagebesprechung`; `LAGEBILD_OFFLINE.einsatzUnterKeys` zusätzlich `[EINSATZ_KEYS.fernmeldewesen, 'skizze']`, `[EINSATZ_KEYS.erinnerungen, 'offen']`, `[EINSATZ_KEYS.erinnerungen, 'kennzahlen']`.

- [ ] **Step 1: Guard-Erwartung und Einzeltests ändern (rot)**

`ERWARTET_EINSATZ` um die Literale `'gefahrenmatrix'`, `'einsatz-pegel'`, `'einsatz-wetter'`,
`'einsatz-abloesungen'`, `'einsatz-verpflegung'`, `'einsatz-sprechgruppen'`,
`'einsatz-lagebesprechung'` ergänzen (je Kommentar LLH-2315 + Grund aus der Tabelle des Entwurfs).
Neue bzw. geänderte Tests in `describe('istLagebildOfflineKey')`:

```ts
it('nimmt vom Fernmeldewesen Kommunikationsplan und Skizze (LFH-848, LLH-2315)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenKommunikationsplan(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenSkizze(7))).toBe(true);
  expect(istLagebildOfflineKey(['einsatz-fernmeldewesen', 7])).toBe(false);
  expect(istLagebildOfflineKey(['einsatz-fernmeldewesen', 7, 'neu'])).toBe(false);
});
it('nimmt von den Erinnerungen nur die offenen und die Kennzahlen (LLH-2315)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.erinnerungenPhase(7, 'offen'))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.erinnerungKennzahlen(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.erinnerungenPhase(7, 'abgeschlossen'))).toBe(false);
  expect(istLagebildOfflineKey(einsatzKeys.erinnerungen(7))).toBe(false);
});
it('nimmt die Lagebesprechung samt Verlauf offline (LLH-2315, löst LLH-1111 ab)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.lagebesprechung(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.lagebesprechungen(7))).toBe(true);
});
it('nimmt Ablösung und Schichtplan, nicht die Druckansicht (LLH-2315)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.abloesungListe(7, 'offen'))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.schichtplan(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.schichtplanWechsel(7, 3))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.schichtplanDruck(7))).toBe(false);
});
it('nimmt Pegel samt Vorhersage und Verlauf, Wetter und Gefahrenmatrix (LLH-2315)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.pegelVorhersage(7, 2))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.pegelVerlauf(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.wetter(7))).toBe(true);
  expect(istLagebildOfflineKey(einsatzKeys.gefahrenmatrix(7, 4))).toBe(true);
});
it('nimmt das Informationstelefon weiter nicht offline (LLH-2494)', () => {
  expect(istLagebildOfflineKey(einsatzKeys.infotelefonZaehler(7))).toBe(false);
});
```

Der alte Test „nimmt die Lagebesprechung nicht offline (LLH-1111)“ und die Skizzen-Zeile im
Fernmeldewesen-Test entfallen bzw. kehren sich wie oben um. Im Guard „schreibt aus einem Cache
mit JEDEM verwalteten Prefix“ zusätzlich die Unter-Keys setzen und erwarten:

```ts
qc.setQueryData(['einsatz-erinnerungen', 7, 'offen'], { x: 1 });
qc.setQueryData(['einsatz-erinnerungen', 7, 'abgeschlossen'], { x: 1 });
qc.setQueryData(['einsatz-erinnerungen', 7, 'kennzahlen'], { x: 1 });
qc.setQueryData(['einsatz-fernmeldewesen', 7, 'skizze'], { x: 1 });
// …
expect(geschrieben.filter((k) => k[0] === 'einsatz-erinnerungen').map((k) => k[2]).sort())
  .toEqual(['kennzahlen', 'offen']);
expect(geschrieben.filter((k) => k[0] === 'einsatz-fernmeldewesen')).toEqual([
  ['einsatz-fernmeldewesen', 7, 'skizze'],
]);
```

Neuer Block „übersteht ein hydrate ohne Server (LLH-2315)“: `it.each` über je einen Key jedes
Moduls (`gefahrenmatrix(7, 4)`, `pegel(7)`, `pegelVerlauf(7)`, `wetter(7)`, `abloesungListe(7,
'offen')`, `schichtplan(7)`, `verpflegung(7)`, `fernmeldewesenSkizze(7)`, `sprechgruppen(7)`,
`lagebesprechung(7)`, `lagebesprechungen(7)`, `erinnerungenPhase(7, 'offen')`,
`erinnerungKennzahlen(7)`): Daten setzen, `dehydrate(qc, lagebildDehydrierOptionen(qc))`, in einen
frischen `QueryClient` `hydrate`n, `getQueryData(key)` gleich den gesetzten Daten.

- [ ] **Step 2: Rot prüfen**

Run (in `frontend/`): `mise exec -- pnpm exec vitest run src/api/lagebildOffline.guard.test.ts`
Expected: FAIL (Allowlist-Vergleich und die neuen `true`-Erwartungen).

- [ ] **Step 3: Registry ergänzen**

Prefixe in `LAGEBILD_OFFLINE.einsatz` unter einem neuen Block „Ohne Personenbezug (LLH-2315)“,
je eine Kommentarzeile mit Grund; Unter-Keys in `einsatzUnterKeys`. Im Kommentar „Bewusst
draußen“ Pegel, Wetter, die Fernmeldeskizze und den Satz zur Lagebesprechung (falls vorhanden)
streichen; „Schichtmodelle“ bleibt. Doc-Kommentar von `fernmeldewesenSkizze` auf „ohne Netz
lesbar (LLH-2315), bearbeitet nur mit Server“ ändern, ebenso den Satz „Als einziger Key des
Moduls“ am Kommunikationsplan.

- [ ] **Step 4: Grün prüfen**

Run: `mise exec -- pnpm exec vitest run src/api/ src/offline/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api/queryKeys.ts frontend/src/api/lagebildOffline.guard.test.ts
git commit  # feat(offline): Paket A – Module ohne Personenbezug vorhalten (LLH-2491)
```

### Task 2: Abgelaufene Warnungen als „Abgelaufen“, Pegel und Wetter aus einem hydrierten Stand

Entscheidung Ruben 06.12.2026 (Rückfrage an LLH-2491): eine abgelaufene Warnung wird gekennzeichnet,
nicht ausgeblendet. Paket A leistet das für alles, was die App schon hat (Speicher oder Platte);
den Verlauf je Einsatz auf dem Server trägt LLH-2509.

**Files:**
- Modify: `frontend/src/wetter/wetterStand.ts` (`teileWarnungen`)
- Modify: `frontend/src/wetter/WetterPaneele.tsx` (`WarnungenPaneel`, `WarnGruppe`, `WarnungEintrag`)
- Test: `frontend/src/wetter/wetterStand.test.ts`, `frontend/src/pages/WetterPegelPage.test.tsx`
- Modify: `frontend/AGENTS.md`, Abschnitt „Wetter & Pegel (LLH-2421)“ (neuer Punkt, s. Step 5)

**Interfaces:**
- Produces: `teileWarnungen<W>(warnungen, jetzt): { giltJetzt: W[]; angekuendigt: W[]; abgelaufen: W[] }` — `abgelaufen` = `ende ≤ jetzt`, sortiert nach `ende` absteigend (zuletzt abgelaufene zuerst). Die übrigen Aufrufer (`kopfWarnung.ts`, `unwetter.ts`, `aktiveWarnung.ts`, `schadenlageUebernahme.ts`, Kopf-Meta der Seite) lesen nur `giltJetzt`/`angekuendigt` und bleiben unverändert.

- [ ] **Step 1: Failing tests**

`wetterStand.test.ts`:

```ts
it('legt abgelaufene Warnungen in eine eigene Liste, die jüngste zuerst (LLH-2491)', () => {
  const jetzt = Date.parse('2026-12-06T12:00:00Z');
  const w = (ende: string | null, beginn = '2026-12-06T08:00:00Z') => ({ beginn, ende });
  const { giltJetzt, angekuendigt, abgelaufen } = teileWarnungen(
    [w('2026-12-06T10:00:00Z'), w('2026-12-06T11:30:00Z'), w('2026-12-06T12:00:00Z'),
     w('2026-12-06T14:00:00Z'), w(null, '2026-12-06T13:00:00Z')],
    jetzt,
  );
  expect(abgelaufen.map((x) => x.ende)).toEqual([
    '2026-12-06T12:00:00Z', '2026-12-06T11:30:00Z', '2026-12-06T10:00:00Z',
  ]);
  expect(giltJetzt).toHaveLength(1);
  expect(angekuendigt).toHaveLength(1);
});
```

`WetterPegelPage.test.tsx`, neuer `describe('ohne Netz aus dem vorgehaltenen Stand (LLH-2491)')`:
Cache vorbelegt wie nach einem `hydrate`, Abrufe scheitern (`setzeOnline(false)`), Uhr fest.
Pegel `messung.zeitpunkt` = jetzt − 2 h; Wetter `warnungen.abgerufen_at` = jetzt − 2 h mit einer
Warnung `ende` = jetzt − 30 min und einer `ende` = jetzt + 2 h.
- `it('Pegel und Warnungen zeigen „veraltet“ mit ihrer Zeit')`: Pegel-Paneel enthält „veraltet“
  und die Messzeit; Warnungs-Paneel enthält „veraltet“.
- `it('eine seither abgelaufene Warnung steht unter „Abgelaufen“, nicht unter „Gilt jetzt“')`:
  `getByRole('region', { name: 'Gilt jetzt' })` enthält genau eine `[data-lfh="wetter-warnung"]`;
  `getByRole('region', { name: 'Abgelaufen' })` enthält genau eine, mit `data-abgelaufen="true"` und
  dem Text „abgelaufen um <Uhrzeit des Endes>“; das Kopf-Meta der Seite sagt „1 Warnung“.
- `it('nur abgelaufene: „Keine gültigen Warnungen“ und darunter „Abgelaufen“')`.

- [ ] **Step 2: Rot prüfen**

Run (in `frontend/`): `mise exec -- pnpm exec vitest run src/wetter/wetterStand.test.ts src/pages/WetterPegelPage.test.tsx`
Expected: FAIL (`abgelaufen` undefined, keine Region „Abgelaufen“).

- [ ] **Step 3: Umsetzen**

`teileWarnungen` sammelt statt `continue` in `abgelaufen`. `WarnungenPaneel` rendert nach
„Angekündigt“ `<WarnGruppe titel="Abgelaufen" … abgelaufen />`, auch wenn `anzahl === 0` (dann unter
„Keine gültigen Warnungen“). `WarnungEintrag` mit `abgelaufen`: `data-abgelaufen="true"`, Status
mit Ton `neutral` und Wort „abgelaufen“ statt der Stufenfarbe (die Stufe bleibt als Text in der
Zeile: „Unwetterwarnung · Sturmböen“), Zeitraum „abgelaufen um HH:MM“ (`standZeit(ende, jetzt,
konv)`), Wortlaut-Umschalter wie gehabt. `WarnGruppe` trägt `aria-label={titel}` schon. Zählung
(`anzahl`, Kopf-Meta) unverändert nur geltende und angekündigte.

- [ ] **Step 4: Grün prüfen**

Run: `mise exec -- pnpm exec vitest run src/wetter/ src/pages/WetterPegelPage.test.tsx src/einsatz/ src/lageberichte/`
Expected: PASS (die Aufrufer ohne `abgelaufen` bleiben grün).

- [ ] **Step 5: Regel nachtragen und committen**

Neuer Punkt in `frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“: „**Abgelaufene Warnungen stehen
unter „Abgelaufen“** (LLH-2491): was die App schon hat und dessen Ende verstrichen ist, fällt nicht
heraus, sondern steht als dritte Gruppe, ohne Stufenfarbe, mit „abgelaufen um …“; gezählt, im
Seitenkopf, im Alarm und im Lagebericht nur geltende und angekündigte. Der Server liefert keine
abgelaufenen (`wetter::quelle::gueltige`); ein Verlauf je Einsatz ist LLH-2509.“

```bash
git add frontend/src/wetter/ frontend/src/pages/WetterPegelPage.test.tsx frontend/AGENTS.md
git commit  # feat(wetter): abgelaufene Warnungen unter „Abgelaufen“ statt ausgeblendet (LLH-2491)
```

### Task 3: e2e — Verpflegung und Ablösung nach Neuladen ohne Netz

**Files:**
- Create: `frontend/e2e/lagebild-offline-module.spec.ts` (Muster: `frontend/e2e/kommunikationsplan-offline.spec.ts`, dessen Helfer `serviceWorkerZustaendig` und `vorgehalteneKeys` übernehmen)

- [ ] **Step 1: Spec schreiben**

Ablauf je Test: anmelden (`anmeldenPerApi`), per API im Demo-Einsatz ein Zeitfenster der
Verpflegung bzw. eine Ablösung anlegen (Bezeichnung als Konstante), Seite
`/einsaetze/<id>/verpflegung` bzw. `/einsaetze/<id>/abloesung` öffnen, Service Worker zuständig,
**Vorbedingung:** `vorgehalteneKeys(page)` enthält `einsatz-verpflegung/<id>` bzw. einen Key mit
Anfang `einsatz-abloesungen/<id>`; dann `context.setOffline(true)`, `/api/health` scheitert,
`page.reload()`. Erwartet: die Bezeichnung des Zeitfensters bzw. der Name der abgelösten Einheit
sichtbar, kein „konnte nicht geladen werden“ für die Hauptliste. Testnamen als Satz
(„Verpflegung: Zeitfenster stehen nach einem Neuladen ohne Netz da“).

- [ ] **Step 2: Laufen lassen**

Run (in `frontend/`): `mise exec -- pnpm build && mise exec -- pnpm exec playwright test e2e/lagebild-offline-module.spec.ts --trace off`
Expected: PASS. Mutationsprobe: `EINSATZ_KEYS.verpflegung` aus `LAGEBILD_OFFLINE` nehmen, neu bauen → Vorbedingung rot.
Fällt eine Seite wegen einer nicht vorgehaltenen Nebenabfrage auf einen Fehler (Review Focus 3),
gehört das Abfangen in diese Aufgabe (Nebenabfrage zeigt „nicht geladen“, die Hauptliste bleibt).

- [ ] **Step 3: Commit**

```bash
git add frontend/e2e/lagebild-offline-module.spec.ts
git commit  # test(e2e): Verpflegung und Ablösung ohne Netz nach Neuladen (LLH-2491)
```

### Task 4: Regeln und Doku nachziehen

**Files:**
- Modify: `frontend/src/offline/AGENTS.md` (Absatz „Was ohne Netz lesbar bleibt“: neue Module, Erinnerungen nur offen/Kennzahlen, Skizze)
- Modify: `frontend/src/fernmeldewesen/AGENTS.md:157` („einziger Unter-Key“ → Kommunikationsplan und Skizze; Besetzung bleibt „nicht geladen“)
- Modify: `docs/betrieb/endgeraete.md:15` (Liste des Lagebilds um Gefahrenmatrix, Pegel, Wetter, Ablösung, Verpflegung, Fernmeldeskizze, Sprechgruppen, Lagebesprechung, offene Erinnerungen)
- Modify: `docs/anwender/kapitel/ohne-netz.md` (Absatz Lagebesprechung Z. 89–91 streichen; Tabellenzeilen Verpflegung, Ablösung, Gefahrenmatrix/Pegel/Wetter, Lagebesprechung, Erinnerungen, Fernmeldeskizze)
- Modify: Abschnitt „ohne Netz“ in `docs/anwender/kapitel/{abloesung,erinnerungen,funkplan,gefahren,lagebesprechung,verpflegung,wetter-pegel}.md`; in `wetter-pegel.md` zusätzlich die Gruppe „Abgelaufen“ (Schritte 21 und 54, Abschnitt zum Zeitraum)

- [ ] **Step 1: Texte ändern**

Tabellenzeilen (Wortlaut):

| Modul | Lesbar ohne Netz | Vormerkbar | Grund |
| --- | --- | --- | --- |
| Verpflegung | ja | Ausgaben | — |
| Ablösung, Schichtplan | ja; die Druckansicht nicht | nein | Ein Vollzug verschiebt Kräfte |
| Gefahrenmatrix | ja | nein | Eine Bewertung ändert Bestehendes |
| Pegel, Wetter | ja, mit Mess- bzw. Abrufzeit; nach 60 min (Pegel) bzw. 30 min (Warnungen) „veraltet“; eine inzwischen abgelaufene Warnung steht unter „Abgelaufen“ | nein | — |
| Lagebesprechung | ja, Stand und Verlauf | nein | (Grund bleibt) |
| Erinnerungen | die offenen und die Zahlen; abgeschlossene nicht | nein | — |
| Fernmeldeskizze, Sprechgruppen | ja; die Besetzung nicht | nein | Bearbeitet wird gemeinsam und mit Versionsprüfung |
| Mitglieder samt Führungsfunktionen | nein | nein | — (eigene Zeile, bleibt bis Paket B) |

Fachkapitel: Satz „wird ohne Netz nicht vorgehalten“ durch den Ist-Stand ersetzen, mit Verweis auf
`ohne-netz.md`; Verpflegung Z. 422 („Zeitfenster nicht geladen“) gilt nur noch für das
gekoppelte Gerät (Paket C), für die Person nicht mehr.

- [ ] **Step 2: Wächter**

Run (Wurzel): `./scripts/check-all.sh --geaendert --ohne-e2e`
Expected: grün (Prettier, Doku-Wächter, Hilfe-Build, Frontend-Suite).

- [ ] **Step 3: Commit**

```bash
git add frontend/src/offline/AGENTS.md frontend/src/fernmeldewesen/AGENTS.md docs/betrieb/endgeraete.md docs/anwender/kapitel/
git commit  # docs(ohne-netz): Paket A im Kapitel, in den Fachkapiteln und in endgeraete.md (LLH-2491)
```
