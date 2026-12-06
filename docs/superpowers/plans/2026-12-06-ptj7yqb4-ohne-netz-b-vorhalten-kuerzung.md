# Ohne Netz B: Vorhalten mit Kürzung — Implementierungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/ptj7yqb44v0j2zt6wah5hyfv (LLH-2492, Unteraufgabe von LLH-2315)

**Goal:** Meldungseingang, eigene Führungsstelle, Mitglieder, Tiere (als Marker), PAT-Nummer und
die Seite eines Bereitstellungsraums überstehen ein Neuladen ohne Netz, jeweils gekürzt auf das,
was der freigegebene Entwurf erlaubt.

**Architecture:** Alles läuft über die bestehende Registry `LAGEBILD_OFFLINE`
(`frontend/src/api/queryKeys.ts`) und die Kürzung an der Grenze zur Platte
(`frontend/src/offline/lagebildKuerzung.ts`). Die Kürzung lernt neben Listen auch Einzelobjekte
(Führungsstelle) und wird für Führungsstelle und Mitglieder mit eigenen Positivlisten erweitert.
Für die Tiere kommt eine schmale Backend-Route nach dem Muster der Schadenmarker dazu, aus der die
Lagekarte ihre Tierebene liest.

**Tech Stack:** Rust/axum/sqlx (Backend), React + TanStack Query + Vitest (Frontend), Markdown-Doku.

**Spec:** `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, Abschnitt
„Paket B“ und Tabelle. Regeln: `frontend/src/offline/AGENTS.md`, `src/AGENTS.md`,
`docs/anwender/AGENTS.md`.

## Global Constraints

- Positivlisten statt Negativlisten: ein neues Feld der Antwort bricht den Typcheck
  (`satisfies Record<keyof T, 'behalten' | 'auslassen'>`), bis es eingeordnet ist.
- Der Live-Cache bleibt voll; gekürzt wird nur beim Speichern und vor dem `hydrate`.
- Ein gekürzter Datensatz trägt `nicht_geladen` (Liste der ausgelassenen Felder); jede Anzeige
  eines ausgelassenen Felds fragt `nichtGeladen(…)` und zeigt „nicht geladen“, nie leer oder offen.
- Eigene Führungsstelle ohne `verbindungen` und `standort_adresse` (LFH-849: personenbezogen bzw.
  geschwärzt). Mitglieder ohne `benutzername`.
- Tier-Marker ohne Halter, Kennzeichnung, Notiz **und ohne Ortstext**; dasselbe Gate wie die
  Tierliste (`EinsatzLesezugriff<Tiere>`).
- `brVerlauf`, `brErwartet`, `brStammTreffer` bleiben draußen; von den Meldungen bleiben die Seiten
  der abgeschlossenen, `einzeln` und die Vollliste draußen und liegen nur `ETB_FREI_GC_MS` (5 min)
  im Speicher.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`). Prosa deutsch.
- Nach jeder Response-DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien
  mitcommitten.

## Entscheidungen im Plan (über den Entwurf hinaus)

- **Route `GET /api/incidents/{id}/animals/marker`** (Singular wie `/damages/marker`; `marker`
  steht im Glossar `scripts/api-routen-woerter.tsv`, `markers` nicht).
- **Führungsstelle behält außer Bezeichnung, Rufname, Art und Koordinate auch `sprechgruppen`,
  `fahrzeug_ids` und `einsatzleiter`.** Sprechgruppen und Fahrzeug-IDs tragen keinen
  Personenbezug und halten Funkplan und Skizze vollständig; der Einsatzleiter liegt mit dem
  Einsatzkopf (`einsatz`, `EinsatzAnzeige.einsatzleiter`) schon auf der Platte. Ausgelassen:
  `verbindungen`, `standort_adresse`, `vermerke` (Namen der Bearbeiter).
- **Das Paneel „Ausgewählt“ der Lagekarte zeigt beim Tier keinen Fundort mehr** (auch online),
  weil die Ebene aus der Marker-Route liest. Der Fundort steht auf der Detailseite des Tiers.
- **Meldungseingang über `einsatzUnterKeys`** statt einer eigenen Prüffunktion: `offen`,
  `kennzahlen`, `bestaetigung-ueberfaellig` neben `rueckmeldungen`. Die Richtung an Stelle 3 kommt
  nur aus der festen Menge `RICHTUNG_ERLAUBT` der Adresszeile, also keine freie Eingabe.

## Review Focus

1. Eine Führungsstelle aus der Platte mit `verbindungen: []` darf nirgends „keine Verbindung“ oder
   eine Lücke „Telefon fehlt“ melden — Funkplan, Lagekarten-Paneel, Einsatzdaten-Paneel zeigen
   „nicht geladen“ (Task 3).
2. Kommt mit Netz eine volle Führungsstelle, verschwindet „nicht geladen“ ohne Neuladen (Marke
   hängt am Datensatz, der Abruf ersetzt ihn) (Task 3).
3. Ein storniertes oder abgeschlossenes Tier und ein Tier eines fremden Einsatzes erscheinen nie in
   der Marker-Route; ohne Modulrecht `tiere` antwortet sie 403 (Task 1).
4. Ein Tier, das auf der Karte verschoben oder entortet wird, aktualisiert die Marker-Ebene sofort
   (Fächer `tierMarker` in `useKartenInteraktion`, Live-Fan-out `tier`) (Task 2).
5. Die Seite eines Bereitstellungsraums ohne Netz zeigt beim Verlauf den Ohne-Netz-Zustand, nicht
   „Kein Verlauf“ (Task 5).

---

### Task 1: Backend — Route `GET /api/incidents/{id}/animals/marker`

**Files:**
- Modify: `src/tier/mod.rs` (neuer Typ `TierMarker`), `src/tier/repo.rs` (neue Funktion `marker`)
- Modify: `src/routes/einsatz_tier.rs` (Handler `marker`), `src/app.rs` (Route vor
  `/animals/{tid}`), `src/api_doc.rs` (Schema neben `SchadenMarker`)
- Modify: `frontend/src/api/types.generated.ts` + zweite generierte Datei (per Codegen)
- Test: `tests/einsatz_tier.rs`

**Interfaces:**
- Produces: `pub struct TierMarker { id: i64, registrier_nr: i64, status: TierStatus, spezies: Spezies, rufname: Option<String>, antreff_lat: Option<f64>, antreff_lon: Option<f64> }`
  (`Serialize, sqlx::FromRow, ToSchema`; Koordinaten `skip_serializing_if = "Option::is_none"` wie
  `TierKarte`), `pub async fn marker(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<TierMarker>, AppError>`,
  Wire `GET /api/incidents/{id}/animals/marker` → `TierMarker[]`, TS-Typ `S['TierMarker']`.

- [x] **Step 1: Failing tests in `tests/einsatz_tier.rs`** (Muster der Schadenmarker-Tests in
  `tests/einsatz_schaden.rs` übernehmen):
  - `marker_liefert_nur_kartenfelder_offener_und_vermisster_tiere`: ein aktives Tier mit Halter,
    Kennzeichnung, Notiz, Fundort-Text und Koordinate, ein vermisstes ohne Koordinate, ein
    abgeschlossenes, ein storniertes → Antwort enthält genau die zwei ersten; Schlüssel des ersten
    Objekts genau `{id, registrier_nr, status, spezies, rufname, antreff_lat, antreff_lon}`;
    keine Schlüssel `antreff_ort`, `halter_kontakt`, `kennzeichnung`, `notiz`.
  - `marker_ohne_modulrecht_tiere_ist_403` und `marker_fremder_einsatz_ist_404` (wie die Liste).
- [x] **Step 2:** `cargo test --test einsatz_tier marker` → FAIL (404 auf die Route).
- [x] **Step 3:** Typ, Repo-Funktion (WHERE wie `karte_liste`: nicht storniert, Status `aktiv`
  oder `vermisst`, `ORDER BY registrier_nr DESC`), Handler mit `EinsatzLesezugriff<Tiere>`, Route,
  Schema in `api_doc.rs`. Doc-Kommentar am Typ: LLH-2492, Lagebild ohne Netz, warum kein Ortstext.
- [x] **Step 4:** `cargo test --test einsatz_tier` → PASS; `scripts/check-api-routen.sh` → grün;
  `scripts/check-typ-codegen.sh` ausführen, generierte Dateien prüfen.
- [x] **Step 5: Commit** `feat(tiere): schmale Marker-Route für die Lagekarte (LLH-2492)`

### Task 2: Frontend — Tierebene liest die Marker, Marker auf die Platte

**Files:**
- Modify: `frontend/src/api/einsatzTier.ts` (`listeTierMarker`), `frontend/src/api/types.ts`
  (`export type TierMarker = S['TierMarker']`), `frontend/src/api/queryKeys.ts`
  (`EINSATZ_KEYS.tierMarker = 'einsatz-tier-marker'`, `einsatzKeys.tierMarker(einsatzId)`, Live-Fan-out
  `tier: [..., EINSATZ_KEYS.tierMarker]`, `LAGEBILD_OFFLINE.einsatz`), `frontend/src/api/lagebildOffline.guard.test.ts`
- Modify: `frontend/src/pages/lagekarte/useLagekarteDaten.ts` (Query `tierQuery` auf
  `einsatzKeys.tierMarker` / `listeTierMarker`, Kommentar „liegen nicht im Lagebild“ ersetzen),
  `frontend/src/pages/lagekarte/tierMarker.ts` (`TierKartenEintrag` ohne `antreff_ort`),
  `frontend/src/pages/lagekarte/leistenDaten.ts` (Fall `tier`: Zeile „Fundort“ entfällt),
  `frontend/src/pages/lagekarte/useKartenInteraktion.ts` (jede Stelle mit `einsatzKeys.tiere(` in
  Fächern und Invalidierungen nimmt `einsatzKeys.tierMarker(einsatzId)` dazu)
- Test: `leistenDaten.test.ts`, `useLagekarteDaten`-/Lagekarten-Test, der heute `listeTiere` mockt
  (per `grep -rln listeTiere frontend/src/pages/lagekarte`), Guard

**Interfaces:**
- Consumes: Wire aus Task 1.
- Produces: `listeTierMarker(einsatzId: number): Promise<TierMarker[]>`,
  `einsatzKeys.tierMarker(einsatzId: number)`.

- [x] **Step 1: Failing tests:** Guard — `'einsatz-tier-marker'` in `ERWARTET_EINSATZ` (Kommentar
  LLH-2492: Art, Status, Koordinate; Liste `einsatz-tiere` bleibt draußen) und
  `expect(istLagebildOfflineKey(einsatzKeys.tierMarker(7))).toBe(true)`,
  `expect(istLagebildOfflineKey(einsatzKeys.tiere(7))).toBe(false)`; Lagekarten-Test: die Ebene
  „Tiere“ zeigt ein Tier aus `listeTierMarker` (gemockt), `listeTiere` wird nicht gerufen;
  `leistenDaten.test.ts`: Paneel eines Tiers hat die Zeilen Status, Tierart, Rufname und keine
  Zeile „Fundort“; Live-Test (falls `queryKeys.guard.test.ts` den Fan-out prüft): `tier`
  invalidiert `tierMarker`.
- [x] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/api/lagebildOffline.guard.test.ts src/pages/lagekarte`
  → FAIL.
- [x] **Step 3:** Umsetzen wie unter Files. Die Ebene im Historien-Modus liest weiter
  `snap.tiere` (`TierKarte`, trägt `antreff_ort` zusätzlich — passt zum schmaleren Typ).
- [x] **Step 4:** dieselben Tests → PASS; `mise exec -- pnpm -C frontend exec tsc -b --noEmit`
  (bzw. das Typcheck-Skript des Frontends) grün.
- [x] **Step 5: Commit** `feat(lagekarte): Tierebene aus der Marker-Route, ohne Netz lesbar (LLH-2492)`

### Task 3: Kürzung für Einzelobjekte, Führungsstelle und Mitglieder; PAT-Nummer behalten

**Files:**
- Modify: `frontend/src/offline/lagebildKuerzung.ts`, `frontend/src/api/queryKeys.ts`
  (`LAGEBILD_OFFLINE.einsatz` + `fuehrungsstelle`, `mitglieder`; Doc-Kommentar „Bewusst draußen“
  ohne Führungsstelle), `frontend/src/api/lagebildOffline.guard.test.ts`
- Modify (Anzeigen der ausgelassenen Felder): `frontend/src/einsatz/fuehrungsstelle.ts`
  (`fuehrungsstelleErfasst`), `frontend/src/fernmeldewesen/funkplan.ts` (Telefon der
  Führungsstelle), `frontend/src/pages/lagekarte/leistenDaten.ts` (Fall `fuehrungsstelle`,
  Adresse), `frontend/src/pages/EinsatzdatenPage.tsx` (Paneel Führungsstelle: Adresse und
  Verbindungen), jede weitere Stelle, die über `FuehrungsstelleQuelle`/`einsatzKeys.fuehrungsstelle`
  `verbindungen` oder `standort_adresse` anzeigt (`grep -rn "fuehrungsstelle" frontend/src/fernmeldewesen`),
  `frontend/src/chat/erwaehnung.ts` (`benutzername`)
- Test: `frontend/src/offline/lagebildKuerzung.test.ts`, Tests der genannten Anzeigen, Guard,
  Test der Sprungpalette, der heute festhält, dass die PAT-Nummer nach einem Start ohne Netz nicht
  findet (`grep -rn "pat" frontend/src/command-palette/*.test.*`)

**Interfaces:**
- Produces:
  - `export const FUEHRUNGSSTELLE_AUF_DER_PLATTE = {…} as const satisfies Record<keyof Fuehrungsstelle, 'behalten' | 'auslassen'>`
    — behalten: `art`, `bezeichnung`, `rufname`, `standort_lat`, `standort_lon`, `sprechgruppen`,
    `fahrzeug_ids`, `einsatzleiter`; auslassen: `standort_adresse`, `verbindungen`, `vermerke`.
    Der gekürzte Datensatz setzt `verbindungen: []` (Pflichtfeld, damit nichts bricht) und
    `nicht_geladen: ['standort_adresse', 'verbindungen', 'vermerke']`.
  - `export const MITGLIED_AUF_DER_PLATTE = {…} satisfies Record<keyof MitgliedAnzeige, …>` —
    auslassen nur `benutzername`, mit Marke.
  - `PERSON_AUF_DER_PLATTE.pat_nummer` und `PERSONENAUSWAHL_AUF_DER_PLATTE.pat_nummer` →
    `'behalten'`; Kommentar: Entscheidung Ruben 05.12.2026 (LLH-2315): Pseudonym, Suche über die
    Patiententasche nach einem Neustart; ersetzt D9 aus `y18v58dt-pat-kern`. Fachrichtung bleibt
    ausgelassen.
  - `nichtGeladen<T extends object>(datensatz: T, feld: keyof T & string): boolean` (bisher nur
    `PersonFeld`; bestehende Aufrufe bleiben gültig).
  - `lagebildKuerzen` wendet eine Projektion bei Array-Daten je Element an, bei einem Prefix aus
    der Einzel-Menge (`fuehrungsstelle`) auf das Objekt selbst; `null`/`undefined` unverändert.

- [x] **Step 1: Failing tests in `lagebildKuerzung.test.ts`:**
  - `kürzt die Führungsstelle auf die Positivliste`: Eingang mit allen Feldern gefüllt
    (Adresse „Hauptstr. 1“, eine Verbindung, Vermerke) unter `einsatzKeys.fuehrungsstelle(7)` →
    `standort_adresse` und `vermerke` fehlen, `verbindungen` ist `[]`, `bezeichnung`, `rufname`,
    `art`, Koordinate, `sprechgruppen`, `fahrzeug_ids`, `einsatzleiter` unverändert,
    `nichtGeladen(fs, 'verbindungen') === true`, `nichtGeladen(fs, 'rufname') === false`.
  - `lässt eine Führungsstelle null unverändert`.
  - `kürzt Mitglieder um den Benutzernamen` (Array, jedes Element ohne `benutzername`, Marke gesetzt).
  - `behält die PAT-Nummer in Person und Personenauswahl` (Liste der Ausgelassenen ohne
    `pat_nummer`; die Liste in Zeile ~68 anpassen).
  - Wiederholt angewandt gleich (für Führungsstelle und Mitglieder).
- [x] **Step 2:** `vitest run src/offline/lagebildKuerzung.test.ts` → FAIL.
- [x] **Step 3:** Kürzung umsetzen.
- [x] **Step 4:** Guard: `'einsatz-fuehrungsstelle'` und `'einsatz-mitglieder'` in `ERWARTET_EINSATZ`
  (Kommentar je Zeile mit LLH-2315/LLH-2492 und Grund), Registry ergänzen; Guard → PASS.
- [x] **Step 5: Failing Anzeigetests** (je ein Fall mit gekürzter Führungsstelle aus der Kürzung,
  nicht von Hand gebaut):
  - Funkplan-Zeile der Führungsstelle: Telefon zeigt „nicht geladen“, nicht leer und nicht als
    Lücke gezählt.
  - Lagekarte, Paneel der Führungsstelle: Zeile „Adresse“ hat den Wert „nicht geladen“.
  - Einsatzdaten, Paneel Führungsstelle: Adresse und Verbindungen zeigen „nicht geladen“.
  - `fuehrungsstelleErfasst`: gekürzt mit Rufname → `true`; gekürzt ohne jeden behaltenen Wert →
    `false` (dokumentierte Grenze: eine Stelle nur mit Telefon gilt ohne Netz als nicht erfasst).
  - `erwaehnung.ts`: zwei Mitglieder gleichen Namens ohne `benutzername` (gekürzt) → Vorschläge
    ohne „(undefined)“; Unterscheidung über `#<benutzer_id>`.
  - Sprungpalette: nach `hydrate` eines gekürzten Stands findet die Suche „PAT 123“ die Person
    (bestehenden D9-Test umdrehen).
- [x] **Step 6:** Tests → FAIL, dann Anzeigen anpassen (`nichtGeladen(fs, …)` → Text „nicht
  geladen“ wie bei den Personen), Tests → PASS.
- [x] **Step 7:** `vitest run src/offline src/api src/fernmeldewesen src/pages/lagekarte src/chat src/command-palette src/einsatz`
  und Typcheck → grün.
- [x] **Step 8: Commit** `feat(offline): Führungsstelle und Mitglieder gekürzt vorhalten, PAT-Nummer auf die Platte (LLH-2492)`

### Task 4: Meldungseingang in festen Ansichten

**Files:**
- Modify: `frontend/src/api/queryKeys.ts` (`einsatzUnterKeys` + `[meldungen, 'offen']`,
  `[meldungen, 'kennzahlen']`, `[meldungen, 'bestaetigung-ueberfaellig']`; Kommentar),
  `frontend/src/api/queryClient.ts` (kurzes `gcTime` auch für Meldungs-Keys außerhalb der Liste)
- Test: `frontend/src/api/lagebildOffline.guard.test.ts`, Test von `queryClient.ts`, der heute
  `ETB_FREI_GC_MS` prüft

**Interfaces:**
- Consumes: `einsatzKeys.meldungenPhase`, `meldungKennzahlen`, `meldungenBestaetigungUeberfaellig`,
  `meldungEinzeln`, `meldungen` (bestehend).

- [x] **Step 1: Failing tests:** im Guard den Fall „nimmt von den Meldungen nur die
  Rückmeldungen“ ersetzen durch „nimmt von den Meldungen die festen Ansichten (LLH-2492)“:
  `meldungenPhase(7,'offen','alle')`, `meldungenPhase(7,'offen','eingang')` (ein Wert aus
  `RICHTUNG_ERLAUBT`), `meldungKennzahlen(7,'alle')`, `meldungenBestaetigungUeberfaellig(7,'alle')`,
  `meldungenRueckmeldungen(7)` → `true`; `meldungenPhase(7,'abgeschlossen','alle')`,
  `meldungEinzeln(7,3)`, `meldungen(7)`, `['einsatz-meldungen',7,'andere']` → `false`.
  Im queryClient-Test: `defaultQueryOptions({ queryKey: einsatzKeys.meldungEinzeln(7,3) }).gcTime === ETB_FREI_GC_MS`,
  ebenso `meldungenPhase(7,'abgeschlossen','alle')` und `meldungen(7)`; `meldungenPhase(7,'offen','alle')`
  behält die lange Liegezeit; ein eigenes `gcTime` des Aufrufers gewinnt.
- [x] **Step 2:** `vitest run src/api` → FAIL.
- [x] **Step 3:** Registry ergänzen; in `lagebildLiegezeitSetzen` die Bedingung auf
  „Prefix `etb` oder `meldungen` und `!istLagebildOfflineKey(key)`“ erweitern; Doc-Kommentar der
  Konstante nennt beide.
- [x] **Step 4:** Tests → PASS.
- [x] **Step 5: Commit** `feat(meldungen): Meldungseingang ohne Netz in festen Ansichten (LLH-2492)`

### Task 5: Seite eines Bereitstellungsraums vorhalten

**Files:**
- Modify: `frontend/src/api/queryKeys.ts` (`LAGEBILD_OFFLINE.einsatz` + `brDetail`, Kommentar
  „lockert LLH-1318“), Guard
- Modify, falls der Test es verlangt: `frontend/src/pages/bereitstellungsraum/BrVerlauf.tsx`
- Test: Guard, `frontend/src/pages/bereitstellungsraum/BrDetailPage.test.tsx` (bestehend oder neu)

- [x] **Step 1: Failing tests:** Guard — Fall „nimmt von den Bereitstellungsräumen nur die Liste“
  wird „Liste und Seite eines Raums (LLH-1318, gelockert LLH-2492)“: `brDetail(7,3)` → `true`,
  `brVerlauf`, `brErwartet`, `brStammTreffer` → `false`; `'einsatz-br-detail'` in `ERWARTET_EINSATZ`.
  Seitentest: `BrDetailPage` mit vorbelegtem `brDetail` und ohne Netz (`setzeOnline(false)`,
  Abrufe scheitern mit `NetzFehler`) zeigt Bezeichnung und Belegung des Raums und den Knopf
  „Eintreffen“; der Verlauf zeigt seinen Ohne-Netz-Zustand, nicht „Kein Verlauf“.
- [x] **Step 2:** → FAIL; **Step 3:** Registry ergänzen, Verlauf ggf. anpassen; **Step 4:** → PASS.
- [x] **Step 5: Commit** `feat(bereitstellungsraum): Seite eines Raums ohne Netz lesbar (LLH-2492)`

### Task 6: Regeln und Doku nachziehen

**Files:**
- Modify: `frontend/src/offline/AGENTS.md` (Absätze Personenauswahl/PAT, Bereitstellungsräume,
  Meldungsseite, neue Absätze Führungsstelle/Mitglieder und Tier-Marker — jeweils Entscheidung
  Ruben 05.12.2026, Herleitung Design-Doc LLH-2315), Doc-Kommentar über `LAGEBILD_OFFLINE`
- Modify: `docs/anwender/kapitel/ohne-netz.md` (Tabellenzeilen Betroffene, Bereitstellungsräume,
  Lagekarte, Tiere, Meldungen, Kommunikationsplan, „Fernmeldeskizze, Mitglieder“ → Mitglieder
  heraus und als eigene Zeile „ja, ohne Benutzername“), Fachkapitel mit Ohne-Netz-Sätzen zu diesen
  Modulen (`betroffene`, `bereitstellungsraeume`, `meldungen`, `tiere`, `lagekarte`,
  `einsatzdaten`, `kommunikationsplan`/`funkplan`; per `grep -ln "ohne Netz" docs/anwender/kapitel`)
- Modify: `docs/betrieb/endgeraete.md` (Inhalte auf dem Gerät: PAT-Nummer, Führungsstelle ohne
  Verbindungen und Adresse, Mitglieder ohne Benutzername, Tier-Marker, Meldungseingang, Seite
  eines Bereitstellungsraums)
- Regeln der Anwenderdoku (`docs/anwender/AGENTS.md`) befolgen: Kapitelform, Wächter.

- [x] **Step 1:** Texte ändern; nur Ist-Stand, keine Paketbuchstaben.
- [x] **Step 2:** Wächter der Anwenderdoku und Prettier: `./scripts/check-all.sh --nur schnell`
  (bzw. die Schritte, die `scripts/AGENTS.md` für Doku nennt) → grün.
- [x] **Step 3: Commit** `docs(ohne-netz): Paket B im Kapitel und in den Regeln (LLH-2492)`

### Task 7: Gesamtprüfung und Bilder

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (Ergebnis für den PR
  unter „Geprüft“ festhalten).
- [x] **Step 2:** Skill `verify` / Bildlauf: Lagekarte mit Tiermarker und Führungsstelle,
  Meldungseingang, Seite eines Bereitstellungsraums, jeweils nach Neuladen ohne Netz; Funkplan
  mit „nicht geladen“ beim Telefon der Führungsstelle.
- [x] **Step 3:** Review nach Ermessen (Anlass: Backend und Frontend mit neuer Schnittstelle;
  Datenarten auf dem Gerät) — ein Agent mit `references/review-pruefliste.md`.
