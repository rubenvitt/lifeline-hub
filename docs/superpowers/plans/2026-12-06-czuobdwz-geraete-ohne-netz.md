# Gekoppelte Geräte ohne Netz (Paket C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/czuobdwz9xz0drddlns9zibm (LLH-2493)

**Goal:** Ein gekoppeltes Gerät hält einen engen Stand seiner Ansicht auf der Platte und startet
ohne Netz in seiner Ansicht, statt auf „Keine Verbindung“ zu enden.

**Architecture:** Der Lagebild-Kopf trägt schon die ganze `/me`-Antwort samt `geraet`. Geräte
nutzen künftig dieselbe Offline-Identität wie Personen. Neu sind die Positivliste
`GERAET_OFFLINE[ansicht]` in `api/queryKeys.ts` und eine Bindung je QueryClient in
`offline/lagebildFilter.ts`, die `lagebildStandZulaessig` für Geräte auf diese Liste umlenkt. Dazu
kommt die Frist min(24 h, `laeuft_ab_at`) in `startEntscheidung`. Räumen läuft unverändert über
`abmeldenLokal` → `lagebildLoeschen`.

**Tech Stack:** React, TanStack Query v5, idb, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, Abschnitt „Paket
C“. Abgestimmt am 06.12.2026 (Zunder-Kommentar an LLH-2493): Positivliste am Code wie unten,
Personendetail bleibt draußen, Kontakte am Einheitengerät über die Bindung vormerkbar.

## Global Constraints

- Frist: das Frühere von 24 h ab `bestaetigtAt` (`HOECHSTLIEGEZEIT_MS`) und `laeuft_ab_at` der Kopplung.
- `laeuft_ab_at` ist Serverzeit: verglichen wird mit `serverJetztMs()` (`offline/serveruhr.ts`), nie mit `Date.now()` (`serveruhr.guard.test.ts`).
- Positivliste je Ansicht (exakt):
  - `uhs-tablet`, `uhs-laptop`: `einsatz`, `modulFreigaben`, `personen`, `uhsDetail` (nur `key[2] === stelle_id`), `personenBestaetiger`, `betreuung`, `personenTransportmittel`
  - `verpflegung`: `einsatz`, `modulFreigaben`, `verpflegung`
  - `betreuungsstelle`: `einsatz`, `modulFreigaben`, `betreuung`
  - `bereitstellungsraum`: `einsatz`, `modulFreigaben`, `brDetail` (nur `key[2] === stelle_id`)
  - `einsatzabschnitt`, `einheit`: `einsatz`, `modulFreigaben`
  - `lagemonitor`, `helfer`: nichts, und kein Kopf (Start ohne Netz wie heute)
- Jeder Geräte-Key gilt nur für `key[1] === geraet.einsatz_id`; globale Keys nie.
- Gekürzt wie bei Personen (`lagebildKuerzen`, unverändert).
- Kein IndexedDB-Versionssprung (`offline/AGENTS.md`, D9).
- `confirmGeraetKonto` nur bei serverbestätigter Sitzung, nie beim Start ohne Netz.
- Wortlaut Koppeln-Hinweis (UHS-Ansichten): „Bildschirmsperre am Gerät einschalten: es hält Patientendaten ohne Netz bis zu 24 h.“
- Prosa deutsch, Bezeichner nach Wurzel-`AGENTS.md` (Fachbegriffe deutsch, Technik englisch).

## Review Focus

- Gerät einer UHS startet ohne Netz: es darf keine Person einer anderen UHS zeigen; die Liste kommt gefiltert vom Server, der Test hält fest, dass nur `personen` des eigenen Einsatzes und `uhsDetail` der eigenen UHS auf die Platte gehen (Task 2).
- Kopplung läuft ab, während das Gerät ohne Netz liegt: Kaltstart nach `laeuft_ab_at` muss auf „Kopplung beendet“ landen, auch wenn `bestaetigtAt` jünger als 24 h ist (Task 3).
- Ein Browser war erst Gerät, dann meldet sich dort eine Person an (oder umgekehrt): der Stand des einen darf nie dem anderen erscheinen (Task 3, bestehende Identitätsprüfung, Test für Gerät → Person).
- Lagemonitor: auch nach diesem Change kein Kopf und kein Stand (Task 3).
- Offline gestartetes Gerät bekommt wieder Netz und der Server sagt 401: Platte geräumt, „Kopplung beendet“ (Task 4).

---

### Task 1: ADR-0165 ersetzt LFH-892 D8

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0165-gekoppelte-geraete-halten-einen-engen-stand-ihrer-ansicht.md`
- Modify: `docs/architektur/09-architekturentscheidungen.md` (Zeile zu `lfh-892`: Hinweis „D8 ersetzt durch ADR-0165“), ggf. Kapitel 6/8, wo „Geräte halten kein Lagebild“ steht

- [ ] **Step 1:** ADR nach `VORLAGE.md` schreiben. Kopf: `status: akzeptiert`, `datum: 2026-12-06`, `gilt_fuer: frontend/src/offline/**, frontend/src/api/queryKeys.ts, frontend/src/auth/AuthContext.tsx`, `herleitung:` Design-Doc LLH-2315. Regeln = die vier MUST/MUST NOT aus dem Design-Doc, Paket C. Prüfung: `verlange 'GERAET_OFFLINE' 'frontend/src/api/queryKeys.ts'` und `verlange 'laeuft_ab_at' 'frontend/src/offline/lagebildStart.ts'`. (Die Prüfung wird erst nach Task 2/3 grün; die ADR wird deshalb erst mit Task 3 committet.)
- [ ] **Step 2:** `grep -rn "kein Lagebild" docs/architektur` und jede Fundstelle angleichen.
- [ ] **Step 3:** `scripts/check-architektur.sh` → grün (nach Task 3).

### Task 2: Positivliste `GERAET_OFFLINE` und Bindung im Filter

**Files:**
- Modify: `frontend/src/api/queryKeys.ts` (neben `LAGEBILD_OFFLINE`)
- Modify: `frontend/src/offline/lagebildFilter.ts`
- Test: `frontend/src/api/geraetOffline.guard.test.ts` (neu), `frontend/src/offline/lagebildFilter.test.ts` (neu oder bestehend erweitern)

**Interfaces:**
- Produces:
  - `export const GERAET_OFFLINE: Record<Funktionsansicht, readonly EinsatzKey[]>`
  - `export interface GeraetOfflineBindung { ansicht: Funktionsansicht; einsatz_id: number; stelle_id?: number | null }`
  - `export function istGeraetOfflineKey(bindung: GeraetOfflineBindung, key: readonly unknown[]): boolean`
  - `export function haeltGeraetStand(ansicht: Funktionsansicht): boolean` (Liste nicht leer)
  - `lagebildFilter.ts`: `export function lagebildGeraetBinden(qc: QueryClient, bindung: GeraetOfflineBindung | null): void`; `lagebildStandZulaessig` nutzt bei gesetzter Bindung `istGeraetOfflineKey` statt `istLagebildOfflineKey`.

- [ ] **Step 1: Failing tests**
  - Guard (`geraetOffline.guard.test.ts`): je Ansicht die erwartete Menge als Literale (siehe Global Constraints) gegen `GERAET_OFFLINE`; Lagemonitor und Helfer leer.
  - `istGeraetOfflineKey({ansicht:'uhs-tablet', einsatz_id:5, stelle_id:3}, …)`: `['einsatz-personen',5]` true; `['einsatz-personen',6]` false; `['einsatz-uhs-detail',5,3]` true; `['einsatz-uhs-detail',5,4]` false; `['einsatz-person',5,9]` false; `['einsaetze']` false; `['etb',5]` false.
  - `bereitstellungsraum`: `['einsatz-br-detail',5,3]` true, `[…,5,4]` false, `['einsatz-einheiten',5]` false.
  - `einsatzabschnitt`: `['einsatz-abschnitte',5]` false, `['einsatz',5]` true.
  - `lagebildDehydrierOptionen` mit gebundenem QueryClient (UHS): dehydriert `personen` und `uhsDetail` der eigenen UHS, nicht `etb`, nicht `uhsDetail` einer fremden UHS, nicht `person`.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/api/geraetOffline.guard.test.ts src/offline/lagebildFilter.test.ts` → FAIL (nicht definiert).
- [ ] **Step 3:** Umsetzen. Stellengebundene Detail-Keys (`uhsDetail`, `brDetail`) prüfen `key[2] === bindung.stelle_id`; Bindung in einer `WeakMap<QueryClient, GeraetOfflineBindung>` in `lagebildFilter.ts`.
- [ ] **Step 4:** Tests → PASS; `api/lagebildOffline.guard.test.ts` bleibt grün.
- [ ] **Step 5:** Commit `feat(offline): Positivliste je Geräteansicht (LLH-2493)`.

### Task 3: Offline-Identität und Frist für Geräte

**Files:**
- Modify: `frontend/src/offline/lagebildStart.ts`, `frontend/src/offline/lagebildSitzung.ts`, `frontend/src/offline/lagebildSpeicher.ts` (Typ `LagebildBenutzer` um `geraet?: GeraetAnzeige | null`)
- Test: `frontend/src/offline/lagebildStart.test.ts`, `frontend/src/offline/lagebildSitzung.test.ts`

**Interfaces:**
- Consumes: `haeltGeraetStand`, `lagebildGeraetBinden`, `GeraetOfflineBindung` (Task 2).
- Produces: `startEntscheidung(me, satz, jetzt, buster, serverJetzt = jetzt)`: zusätzlicher Parameter `serverJetzt: number` (ms, Serveruhr) für den Vergleich mit `laeuft_ab_at`.

- [ ] **Step 1: Failing tests** (`lagebildStart.test.ts`)
  - Netzfehler, Satz eines Geräts (`benutzer.geraet.laeuft_ab_at` nach `serverJetzt`, `bestaetigtAt` frisch) → `{ benutzer: G, wiederherstellen: true, loeschen: false }`.
  - Netzfehler, `laeuft_ab_at` vor `serverJetzt`, `bestaetigtAt` frisch → `{ benutzer: null, wiederherstellen: false, loeschen: true }`.
  - ok mit Gerät G und Satz von G mit abgelaufenem `laeuft_ab_at` → `wiederherstellen: false, loeschen: true`.
- [ ] **Step 2: Failing tests** (`lagebildSitzung.test.ts`)
  - `lagebildStarten` mit `{art:'ok', benutzer: UHS-Gerät}` legt einen Datensatz an, dessen Kopf `benutzer.geraet` trägt; nach einer geladenen Query `personen` steht sie im gespeicherten Client, `etb` nicht.
  - `lagebildStarten` mit `{art:'netzfehler'}` und gespeichertem UHS-Gerätesatz liefert das Gerät und hydriert `personen`.
  - Lagemonitor-Gerät (`ok`): kein Datensatz auf der Platte; ein vorhandener Personensatz wird gelöscht.
  - `lagebildAnmelden` mit UHS-Gerät legt den Datensatz an (bisher: löschen).
  - Gerät → Person: Satz eines Geräts, `ok` mit Person (andere ID) → Satz gelöscht, nichts hydriert.
- [ ] **Step 3:** Tests laufen lassen → FAIL.
- [ ] **Step 4:** Umsetzen.
  - `startEntscheidung`: `gueltig` verlangt zusätzlich `!satz.benutzer.geraet || dayjs.utc(laeuft_ab_at).valueOf() > serverJetzt`.
  - `lagebildStarten`: den Geräte-Zweig nur noch für `!haeltGeraetStand(ansicht)` (Lagemonitor, Helfer) und für `warGeraet()` ohne Satz; `serverJetztMs()` als `serverJetzt` übergeben. Vor `wiederherstellen`/`zulaessigeEintraege`/`abonnieren` `lagebildGeraetBinden(qc, bindungAus(benutzer))`; ohne Gerät `null`.
  - `lagebildAnmelden`, `lagebildKennungNachtragen`: Gerät mit Stand wie Person; Lagemonitor löscht wie bisher.
  - `loeschen`/`beenden`: Bindung auf `null`.
- [ ] **Step 5:** Tests → PASS; ganze `src/offline` und `src/auth` grün.
- [ ] **Step 6:** ADR aus Task 1 dazulegen; `scripts/check-architektur.sh` grün.
- [ ] **Step 7:** Commit `feat(offline): Gerät startet ohne Netz mit eigenem Stand (LLH-2493)` (samt ADR).

### Task 4: AuthProvider: Start ohne Netz als Gerät

**Files:**
- Modify: `frontend/src/auth/AuthContext.tsx` (`uebernimm`, Start-Effekt)
- Test: `frontend/src/auth/AuthContext.pruefen.test.tsx` oder neuer `AuthContext.geraetOffline.test.tsx`

- [ ] **Step 1: Failing tests**
  - Start mit `/me` = Netzfehler und gültigem UHS-Gerätesatz: `useAuth().geraet` gesetzt, `laedt` false, `confirmGeraetKonto` nicht gerufen (Spy auf `offline/fruehereKopplung`).
  - Danach `/me` = 401 über `pruefe` (BENUTZER_PRUEFEN-Ereignis): Benutzer `null`, Platte leer (`lagebildLesen()` → `undefined`).
  - Serverbestätigter Gerätestart ruft `confirmGeraetKonto` weiterhin.
- [ ] **Step 2:** → FAIL (confirmGeraetKonto wird offline gerufen).
- [ ] **Step 3:** `uebernimm(b, bestaetigt = true)`; nur bei `bestaetigt` `confirmGeraetKonto`. Der Start-Effekt übergibt `bestaetigt` (Variable dort) an `setze`.
- [ ] **Step 4:** → PASS; `src/auth` grün.
- [ ] **Step 5:** Commit `feat(auth): Gerät ohne Netz übernimmt keine früheren Konten (LLH-2493)`.

### Task 5: Kontakte am Einheitengerät über die Bindung

**Files:**
- Modify: `frontend/src/geraet/GeraetKontaktePage.tsx` (`stelle`)
- Test: `frontend/src/geraet/GeraetKontakte.test.tsx`

- [ ] **Step 1: Failing test:** Einheitengerät, Einheitenliste nicht geladen (Abruf scheitert mit `NetzFehler`, `setzeOnline(false)`), Einsatz im Cache: „Kontakt erfassen“ ist bedienbar, und eine Erfassung landet als vorgemerkt in der Queue mit `versorgende_einheit_id = stelle_id`. Ist die Liste geladen und fehlt die Einheit darin (aufgelöst), bleibt Erfassen gesperrt.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** `stelle` fällt ohne geladene Liste auf die Bindung zurück: `{ id: geraet.stelle_id, name: geraet.stelle ?? geraet.bezeichnung }` (Muster `GeraetMeldenPage`, `stelleDa`).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(geraet): Kontakte ohne Einheitenliste über die Bindung (LLH-2493)`.

### Task 6: Hinweis Bildschirmsperre in der Kopplungsmaske

**Files:**
- Modify: `frontend/src/pages/einstellungen/geraeteKern.ts` (`ANSICHT_SPERRHINWEIS: Partial<Record<Funktionsansicht, string>>` für `uhs-tablet`, `uhs-laptop`), `frontend/src/pages/einstellungen/EinsatzGeraete.tsx` (`extra` des Felds „Ansicht“: Zweck, darunter der Hinweis)
- Test: `frontend/src/pages/einstellungen/EinsatzGeraete.test.tsx` (bestehend, sonst neu)

- [ ] **Step 1: Failing test:** Ansicht „UHS-Tablet“ gewählt → Text aus Global Constraints sichtbar; „Verpflegung“ → nicht.
- [ ] **Step 2–4:** umsetzen, PASS.
- [ ] **Step 5:** Commit `feat(geraete): Hinweis Bildschirmsperre beim Koppeln einer UHS-Ansicht (LLH-2493)`.

### Task 7: e2e: UHS-Tablet startet ohne Netz in seiner Ansicht

**Files:**
- Create: `frontend/e2e/geraet-uhs-tablet-offline.spec.ts` (Muster `lagebild-offline.spec.ts`, Prod-Bundle mit Service Worker; Kopplung wie `geraet-uhs-tablet.spec.ts`)

- [ ] **Step 1:** Spec: koppeln, Patientenliste laden (eine Person der eigenen UHS sichtbar), offline schalten, neu laden → Patientenliste mit derselben Person und „offline“; Aufnahme erfassen → „Offline vorgemerkt“; online → Eintrag gesendet. Zweiter Fall: Widerruf am Server, online neu laden → „Kopplung beendet“ und IndexedDB `lifeline-lagebild` ohne Kopf.
- [ ] **Step 2:** Lauf nach `frontend/e2e/AGENTS.md` (lokal, wenn das Binary baut); sonst im PR-Text als „nicht lokal gelaufen“ nennen.
- [ ] **Step 3:** Commit `test(e2e): Gerät ohne Netz (LLH-2493)`.

### Task 8: Regeln und Doku nachziehen

**Files:**
- Modify: `frontend/src/geraet/AGENTS.md` („Nichts auf der Platte“ → „Ein enger Stand auf der Platte“, Verweis ADR-0165, Kontakte-Rückfall)
- Modify: `frontend/src/offline/AGENTS.md` (Abschnitt Lagebild: Geräte über `GERAET_OFFLINE`; Offline-Identität auch für Geräte, Frist)
- Modify: `frontend/src/offline/geraetRaeumung.ts` (`GERAETESPEICHER`, Eintrag `lifeline-lagebild`: Grund nennt den Gerätestand, geht bei jedem Ausgang)
- Modify: `frontend/src/offline/lagebildSitzung.ts`, `geraet/KopplungBeendetPage.tsx`, `routes/RequireAuth.tsx`: Kommentare, die D8 zitieren
- Modify: `docs/betrieb/endgeraete.md` (Gerätestand, Pflicht Bildschirmsperre UHS-Tablet, Verlust)
- Modify: `docs/anwender/…/ohne-netz.md` (Tabellenzeilen Gerät), `geraet-uhs.md`, `geraet-verpflegung.md`, `geraet-verloren.md`, je nach Inhalt `geraet-betreuungsstelle.md`, `geraet-bereitstellungsraum.md`, `geraet-einsatzabschnitt.md`, `geraet-einheit.md` (Regeln: `docs/anwender/AGENTS.md`)

- [ ] **Step 1:** `grep -rn "D8\|kein Lagebild\|hält kein Lagebild\|halten kein Lagebild" frontend/src docs` und jede Fundstelle angleichen.
- [ ] **Step 2:** Wächter der Anwenderdoku und `scripts/check-architektur.sh` grün.
- [ ] **Step 3:** Commit `docs: Geräte ohne Netz in Regeln, Betrieb und Anwenderdoku (LLH-2493)`.

### Task 9: Gates

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün (Ergebnis in den PR unter „Geprüft“).
