# Ohne Netz D2: Schaden anlegen und Erinnerung erledigt/erübrigt vormerken — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/qycptac14crr8rc3lhmkbe5l (LLH-2495)

**Goal:** Ein Schaden lässt sich ohne Netz anlegen, und eine Erinnerung lässt sich ohne Netz erledigen oder erübrigen. Beides geht in die Warteschlange und wird nachgereicht.

**Architecture:** Der Schaden folgt dem Muster Eintreffen (LLH-1075): `client_id` mit eindeutigem Index, Replay vor dem Aktiv-Gate, Erfassungszeit `zeitpunkt_at`, ein Eintrag in `BEANTRAGBAR`, die Queue-Art `schaden` und eine Ablehnungskarte. Die Erinnerung bekommt keine `client_id`. Ihr Abschluss ist ein Zustandswechsel, den der Server mit Erfassungszeit annimmt. Steht sie schon im Ziel, gilt das als Erfolg; ein anderer Abschluss oder eine Wiederöffnung nach der Erfassung werden abgelehnt (neue ADR, ergänzt ADR-0008).

**Tech Stack:** Rust/axum/sqlx (SQLite), React/TanStack Query/antd, IndexedDB (`idb`), vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md`, Abschnitt „Paket D“. Abgestimmt mit Ruben am 06.12.2026 (Zunder LLH-2495):
- Ein anderer Abschluss wird mit Grund abgelehnt.
- Der Schaden ist am Spiegel beantragbar.
- Ein vorgemerkter Schaden erscheint nur auf der Schadenseite, nicht auf der Karte.

## Global Constraints

- Neue Migrationen bekommen die nächste freie Nummer über `origin/alpha` (Stand jetzt: `0429`, `0430`); bei Konflikt `scripts/check-migrationen.sh --umnummerieren`.
- Neue ADR: nächste freie Nummer (Stand jetzt `ADR-0166`), Regeln nach `docs/architektur/AGENTS.md` (unter 80 Zeilen, `## Prüfung` als `sh`-Block).
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, Bezeichner-Sprache). Neue Funktionen also `erfasseSchadenOfflineFaehig` (Muster der Erfassungen) und `saveErinnerungAbschlussOfflineCapable` (Muster `save…OfflineCapable`). Wire-Felder folgen dem bestehenden Typ (`client_id`, `zeitpunkt_at`).
- Statuscodes nach `src/AGENTS.md`, Statuscode-Konvention: Zustandsverletzung 422, Konflikt um eine `client_id` 409.
- Erfassungszeit: `support::meldezeitpunkt` (Zukunftstoleranz, Kappung auf jetzt); im Client `serverJetzt()` über `vormerkbar`/`alsBackendZeit`.
- Ohne `zeitpunkt_at` bleibt der Online-Weg der Erinnerung unverändert: aus einem abgeschlossenen Zustand → 422 „Die Erinnerung ist nicht mehr offen“.
- Wortlaut der Rückmeldungen: `vorgemerktText(grund, was)` aus `offline/vorgemerktText.ts`.
- UI-Texte: „Erledigt vorgemerkt“, „Erübrigt vorgemerkt“. Ablehnungsgründe des Servers:
  - „Die Erinnerung wurde inzwischen erledigt“ bzw. „… erübrigt“
  - „Die Erinnerung wurde nach der Erfassung wieder geöffnet“

## Review Focus

1. **Abgerissene Antwort beim Online-Senden eines Schadens:** Der Server hat schon gespeichert, der Client merkt mit derselben `client_id` vor. Das Replay liefert denselben Schaden und legt keinen zweiten an (Task 1, Test `replay_liefert_denselben_schaden`).
2. **Einsatz zwischen Erfassen und Senden abgeschlossen:** Das Replay eines schon gespeicherten Schadens antwortet trotzdem 201. Ein neuer Schaden wird abgelehnt wie heute (Task 1, Test `replay_nach_einsatzende`).
3. **Erinnerung von zwei Geräten erledigt:** Das zweite (vorgemerkt) erhält 200, ohne `erledigt_at` zu verschieben (Task 2, Test `vorgemerkt_ziel_erreicht_ist_erfolg`).
4. **Erinnerung erledigt, dann von jemandem wieder geöffnet, dann reicht das Gerät nach:** 422, nicht still wieder geschlossen (Task 2, Test `wiedergeoeffnet_nach_erfassung_lehnt_ab`). Gilt auch für die Auto-Frist-Rücknahme (`oeffne_letzte_auto_tx`).
5. **Gerätekonto reicht die `client_id` eines anderen Benutzers ein:** 409 wie beim Eintreffen (Task 1, Test `replay_fremder_benutzer_am_geraet`).

---

### Task 1: Schaden anlegen — Server (Migration, Replay, Erfassungszeit, Antrag am Spiegel)

**Files:**
- Create: `migrations/0431_schaden_client_id.sql`
- Modify: `src/schaden/repo.rs` (`NeueDaten`, `anlegen_tx`, neue `mit_client_id`)
- Modify: `src/routes/einsatz_schaden.rs` (`AnlegenBody`, `anlegen`)
- Modify: `src/demo/import/module.rs:229` (neue Felder `None`)
- Modify: `src/instanz/spiegel/antrag.rs` (`BEANTRAGBAR`, `ERFASSUNGSZEIT`)
- Test: `tests/einsatz_schaden.rs`, `src/instanz/spiegel/antrag.rs` (bestehende Wächter)

**Interfaces:**
- Produces: Wire `POST /api/incidents/{id}/damages` nimmt zusätzlich `client_id: string | null` und `zeitpunkt_at: string | null`; Antwort unverändert `SchadenAnzeige` (201, bei Replay ebenfalls 201). Art `schaden` in `BEANTRAGBAR`.

- [ ] **Step 1: Migration schreiben.** `ALTER TABLE einsatz_schaden ADD COLUMN client_id TEXT;` und `CREATE UNIQUE INDEX idx_einsatz_schaden_client_id ON einsatz_schaden(einsatz_id, client_id) WHERE client_id IS NOT NULL;`, Kopfkommentar nach Muster `0274_nachforderung_client_id.sql` (LLH-2495).
- [ ] **Step 2: Failing tests in `tests/einsatz_schaden.rs`:**
  - `replay_liefert_denselben_schaden`: zweimal POST mit `client_id: "c-1"` → beide 201, gleiche `id` und `registrier_nr`, `SELECT COUNT(*) FROM einsatz_schaden` = 1, genau ein ETB-Systemeintrag „angelegt“.
  - `erfassungszeit_wird_erfasst_at`: POST mit `zeitpunkt_at: "2026-06-11 09:00:00"` (jetzt später) → `erfasst_at == "2026-06-11 09:00:00"`; ETB-Systemeintrag trägt `ereigniszeit` 09:00:00.
  - `zeitpunkt_in_der_zukunft_ist_400`: `zeitpunkt_at` = jetzt + 10 min → 400.
  - `replay_nach_einsatzende`: anlegen mit `c-1`, Einsatz abschließen, erneut `c-1` → 201 derselbe Schaden; neue `c-2` → wie heute abgelehnt (Status des bestehenden Aktiv-Gates).
  - `replay_fremder_benutzer_am_geraet`: Gerätekonto legt mit `c-1` an, eine zweite Gerätesitzung (anderer Benutzer) sendet `c-1` → 409.
- [ ] **Step 3: Tests laufen lassen.** `cargo test --test einsatz_schaden` → die neuen fünf FAIL.
- [ ] **Step 4: Implementieren.**
  - `NeueDaten` bekommt `client_id: Option<&'a str>` und `erfasst_at: Option<&'a str>` (None = Default der Spalte).
  - `anlegen_tx` schreibt beide; `erfasst_at` über `COALESCE(?, datetime('now'))`.
  - `pub async fn mit_client_id(pool: &SqlitePool, einsatz_id: i64, client_id: &str) -> Result<Option<SchadenAnzeige>, AppError>`.
  - Route `anlegen` wechselt auf `EinsatzSchreibfreigabe<Schaeden>` und nimmt `HeaderMap`. Ablauf wie `routes::einsatz_bereitstellungsraum::eintreffen`:
    1. `parse_client_id` und `meldezeitpunkt`, dann die bestehenden Feldprüfungen.
    2. `fordere_offline_queue_benutzer`.
    3. Replay; bei `ctx.geraet.is_some()` und fremdem `erfasst_von` → `AppError::Conflict("client_id bereits vergeben")`.
    4. `ctx.fordere_aktiv()?`, dann die Prüfungen der Geschädigt-Quellen.
    5. `write_retry!` mit `system_audit_zu_tx(…, &zeitpunkt)` statt `system_audit_tx`.
    6. Bei einem Fehler des Unique-Index den Gewinner lesen und als Replay antworten.

    Ohne `zeitpunkt_at` gilt jetzt, wie bisher.
- [ ] **Step 5: Spiegel einordnen.**
  - `ERFASSUNGSZEIT` bekommt `("schaden", Some("zeitpunkt_at"))`.
  - `BEANTRAGBAR` bekommt `b("schaden", "/api/incidents/{id}/damages", &[], &[e("geschaedigt_person_id", "einsatz_person"), e("geschaedigt_personal_id", "einsatz_personal")], "einsatz_schaden", "id")`. Die Tabellennamen gleichen sich mit den Einträgen `person`/`sichtung` ab; `geschaedigt_organisation_id` setzt der Server selbst.

  Die Wächter `jede_vormerkbare_art_ist_eingeordnet` und `jede_beantragbare_art_nennt_ihre_erfassungszeit` werden erst mit Task 3 (Queue-Art) wieder deckungsgleich: Task 3 folgt direkt.
- [ ] **Step 6: Tests laufen lassen.**
  - `cargo test --test einsatz_schaden` → PASS
  - `cargo test --test instanz_spiegel` → PASS
  - `cargo test --lib schaden` → PASS
- [ ] **Step 7: Commit** `feat(schaden): Anlegen mit client_id und Erfassungszeit, am Spiegel beantragbar (LLH-2495)`.

### Task 2: Erinnerung abschließen mit Erfassungszeit — Server und ADR

**Files:**
- Create: `migrations/0432_erinnerung_wieder_geoeffnet.sql`
- Create: `docs/architektur/entscheidungen/ADR-0166-ein-zustandswechsel-aus-offen-darf-vorgemerkt-werden.md`
- Modify: `src/erinnerung/repo.rs` (`abschliessen_tx`, `wieder_oeffnen_tx`, `oeffne_letzte_auto_tx`)
- Modify: `src/routes/erinnerung.rs` (`erledigen`, `quittieren`, `abschliessen`)
- Modify: `src/instanz/spiegel/antrag.rs` (`NICHT_BEANTRAGBAR`)
- Test: `tests/erinnerung.rs`, Unit-Tests in `src/erinnerung/repo.rs`

**Interfaces:**
- Produces: `POST …/reminders/{eid}/complete` und `…/acknowledge` nehmen optional den Body `{ "zeitpunkt_at": string | null }`. Ein fehlender Body bleibt erlaubt: `Option<JsonBody<AbschlussBody>>` oder ein leerer Body als `Default`, je nachdem, was `extract::JsonBody` trägt.
- Produces: `abschliessen_tx(conn, org_id, einsatz_id, id, neuer_status, von_id, jetzt: &str, erfasst_at: Option<&str>) -> Result<AbschlussErgebnis, AppError>` mit `enum AbschlussErgebnis { Geschlossen, SchonImZiel }`.

- [ ] **Step 1: Migration.** `ALTER TABLE erinnerung ADD COLUMN wieder_geoeffnet_at TEXT;` mit Kommentar: Zeitpunkt der letzten Wiederöffnung (Rücknahme oder Auto-Frist). Er dient dazu, einen vorgemerkten Abschluss abzulehnen, der älter ist (LLH-2495, ADR-0166).
- [ ] **Step 2: Failing tests in `tests/erinnerung.rs`:**
  - `vorgemerkt_schliesst_mit_erfassungszeit`: offen, POST complete mit `zeitpunkt_at` 09:00 (jetzt später) → 200, `erledigt_at == "… 09:00:00"`, `vollzogen_at` ebenso. Dasselbe für acknowledge → `quittiert_at` 09:00.
  - `vorgemerkt_ziel_erreicht_ist_erfolg`: complete online, dann complete mit `zeitpunkt_at` → 200, `erledigt_at` unverändert.
  - `vorgemerkt_anderer_abschluss_lehnt_ab`: acknowledge online, dann complete mit `zeitpunkt_at` → 422, Text „Die Erinnerung wurde inzwischen erübrigt“; umgekehrt „… erledigt“.
  - `wiedergeoeffnet_nach_erfassung_lehnt_ab`: complete, reopen (`wieder_geoeffnet_at` = jetzt), complete mit `zeitpunkt_at` vor dem Reopen → 422 „Die Erinnerung wurde nach der Erfassung wieder geöffnet“. Mit `zeitpunkt_at` nach dem Reopen → 200 geschlossen.
  - `ohne_zeitpunkt_bleibt_422`: complete, complete ohne Body → 422 „Die Erinnerung ist nicht mehr offen“ (Bestand).
- [ ] **Step 3: Unit-Test in `src/erinnerung/repo.rs`:** `auto_frist_ruecknahme_setzt_wieder_geoeffnet_at`: `oeffne_letzte_auto_tx` setzt die Spalte auf den übergebenen Zeitpunkt. Dafür bekommt die Funktion den Parameter `jetzt: &str`, und die Aufrufer werden mitgezogen (`grep -rn oeffne_letzte_auto_tx src`).
- [ ] **Step 4: Tests laufen lassen.** `cargo test --test erinnerung` und `cargo test --lib erinnerung` → FAIL.
- [ ] **Step 5: Implementieren.**
  - **`abschliessen_tx`** mit `erfasst_at`:
    - `None`: wie heute.
    - `Some(t)`: liest `status`, `wieder_geoeffnet_at` in derselben Transaktion.
      - Status == Ziel → `SchonImZiel`.
      - Anderer Abschluss → 422 mit Grund nach Status.
      - Offen und `wieder_geoeffnet_at > t` → 422.
      - Sonst das bestehende `UPDATE … WHERE status = 'offen'` mit `erledigt_at = t`; Vollzug bzw. Quittung ebenfalls mit `t`.
  - `wieder_oeffnen_tx` und `oeffne_letzte_auto_tx` setzen `wieder_geoeffnet_at = jetzt`.
  - **Route:** `zeitpunkt` über `support::meldezeitpunkt` nur, wenn `zeitpunkt_at` gesetzt ist. Bei `SchonImZiel` kein SSE, sonst wie heute.
- [ ] **Step 6: `NICHT_BEANTRAGBAR` ergänzen:** `("erinnerung_abschluss", "Zustandswechsel an einer bestehenden Erinnerung, kein neuer Datensatz; am Spiegel bleibt Erledigen gesperrt")`.
- [ ] **Step 7: ADR-0166 schreiben** (Vorlage `docs/architektur/entscheidungen/VORLAGE.md`). Kopf: `status: akzeptiert`, `gilt_fuer`: `frontend/src/offline/**`, `src/routes/erinnerung.rs`, `src/erinnerung/repo.rs`; `herleitung`: Design-Doc LLH-2315 und dieser Plan. Regeln:
  - MUST: Ein Zustandswechsel aus `offen` darf vorgemerkt werden, wenn die Route eine Erfassungszeit annimmt und sie als Zeitpunkt des Wechsels schreibt.
  - MUST: Steht das Objekt schon im Ziel, antwortet der Server mit Erfolg und ändert nichts.
  - MUST: Ein anderer Abschluss und eine Wiederöffnung nach der Erfassungszeit werden mit 422 und Grund abgelehnt; dafür führt das Objekt den Zeitpunkt seiner letzten Wiederöffnung.
  - MUST NOT: kein anderer Wechsel bestehender Daten vormerken; ADR-0008 gilt im Übrigen unverändert.

  Prüfung:
  `verlange 'wieder_geoeffnet_at' src/erinnerung/repo.rs`
  `verlange "art: 'erinnerung_abschluss'" frontend/src/offline/queue.ts`

  Die zweite Zeile wird mit Task 3 grün.
- [ ] **Step 8: Tests laufen lassen.**
  - `cargo test --test erinnerung` → PASS
  - `cargo test --lib erinnerung` → PASS
  - `bash scripts/check-architektur.sh` → grün, nachdem Task 3 committet ist
- [ ] **Step 9: Commit** `feat(erinnerung): Abschluss mit Erfassungszeit, Ziel erreicht = Erfolg, Wiederöffnung lehnt ab (LLH-2495, ADR-0166)`.

### Task 3: Warteschlange, Senden und Abgleich (Frontend-Kern)

**Files:**
- Modify: `frontend/src/api/einsatzSchaden.ts` (`SchadenEingabe` + `client_id?`, `zeitpunkt_at?`; `legeSchadenAn(einsatzId, daten, optionen?)` wie `bucheEintreffen`)
- Modify: `frontend/src/api/erinnerungen.ts` (`erledigeErinnerung`/`quittiereErinnerung` bekommen optional `zeitpunkt_at` und `optionen`)
- Modify: `frontend/src/offline/queue.ts` (zwei Arten)
- Modify: `frontend/src/offline/schreiben.ts` (zwei Funktionen)
- Modify: `frontend/src/offline/useOfflineSync.ts` (zwei Zweige)
- Modify: `frontend/src/offline/OfflineRecoveryDrawer.tsx` (`aktionsTitel`), `frontend/src/offline/NichtGesendetListe.tsx` (`aktionWort`), `frontend/src/offline/antragAlsVormerkung.ts` (`VERWEISFELDER.schaden`, `aktionAus` case `schaden`)
- Test: `frontend/src/offline/schreiben.test.ts`, `frontend/src/offline/useOfflineSync.test.tsx`, `frontend/src/offline/OfflineRecoveryDrawer.test.tsx`

**Interfaces:**
- Consumes: Wire aus Task 1 und 2.
- Produces:
  - Queue-Art `{ art: 'schaden'; bezeichnung: string; daten: SchadenEingabe }`. `bezeichnung` = „<Typ-Label> · <Ort>“, nur für die Anzeige.
  - Queue-Art `{ art: 'erinnerung_abschluss'; erinnerung_id: number; bezeichnung: string; daten: { ziel: 'erledigt' | 'quittiert'; zeitpunkt_at: string } }`. `bezeichnung` = Titel der Erinnerung.
  - `erfasseSchadenOfflineFaehig(benutzerId: number, einsatzId: number, bezeichnung: string, eingabe: SchadenEingabe): Promise<OfflineSchreibErgebnis<Schaden>>` über `mitErfassungszeitOfflineFaehig`.
  - `saveErinnerungAbschlussOfflineCapable(benutzerId: number, einsatzId: number, erinnerung: { id: number; titel: string }, ziel: 'erledigt' | 'quittiert'): Promise<{ zustand: 'gesendet'; daten: Erinnerung } | { zustand: 'vorgemerkt'; grund: VormerkGrund }>`. Online ohne `zeitpunkt_at`; die vorgemerkte Kopie trägt `alsBackendZeit(serverJetzt())` vom Zeitpunkt des Klicks. Ein nicht transienter Fehler wird geworfen wie bei `saveBenachrichtigungQuittiertOfflineCapable`.

- [ ] **Step 1: Failing tests:**
  - `schreiben.test.ts`, „Schaden ohne Netz wird mit client_id und Erfassungszeit vorgemerkt“: offline → `zustand: 'vorgemerkt'`, Queue-Zeile `art: 'schaden'` mit `daten.client_id` und `daten.zeitpunkt_at`.
  - `schreiben.test.ts`, „Abbruch nach dem Senden merkt dieselbe client_id vor“: Netzfehler → Zeile mit derselben `client_id` wie der Sendeversuch.
  - `schreiben.test.ts`, „Erinnerung erledigt ohne Netz“: Zeile `art: 'erinnerung_abschluss'`, `ziel: 'erledigt'`, `zeitpunkt_at` gesetzt; online kein Body-`zeitpunkt_at`.
  - `useOfflineSync.test.tsx`, „sendet vorgemerkten Schaden und lädt die Schäden neu, bevor die Zeile verschwindet“.
  - `useOfflineSync.test.tsx`, „sendet vorgemerkten Abschluss mit zeitpunkt_at; 422 geht mit Grund in den Wiederherstellungsbereich“.
  - `OfflineRecoveryDrawer.test.tsx`, Titel:
    - „Abgelehnter Schaden: Gebäude · Hauptstr. 3“
    - „Abgelehnt: Erinnerung erledigt: Lagemeldung S2“ bzw. „… erübrigt: …“
- [ ] **Step 2: Laufen lassen.** `mise exec -- pnpm -C frontend exec vitest run src/offline` → FAIL.
- [ ] **Step 3: Implementieren** nach den Interfaces.
  - **Sync-Zweig Schaden:** `await qc.invalidateQueries({ queryKey: einsatzKeys.schaeden(id) })` vor `schreibaktionEntfernen`, dann `schadenMarker` und `etb` ungewartet.
  - **Sync-Zweig Erinnerung:** Erinnerungs-Keys invalidieren (Prefix aus `api/queryKeys.ts`, wie `ErinnerungenPage.invalidiere`), vor dem Entfernen.
  - `aktionWort`:
    - „Schaden: <bezeichnung>“
    - „Erinnerung erledigt: <bezeichnung>“ bzw. „Erinnerung erübrigt: <bezeichnung>“
  - `VERWEISFELDER.schaden = ['geschaedigt_person_id', 'geschaedigt_personal_id', 'geschaedigt_organisation_id']`; `aktionAus` liefert für `schaden` `{ art, bezeichnung: '', daten }`.
- [ ] **Step 4: Laufen lassen.** Vitest wie oben → PASS.
- [ ] **Step 5: Gegenprüfung Backend-Wächter.**
  - `cargo test --lib spiegel::antrag` → PASS: `jede_vormerkbare_art_ist_eingeordnet` sieht `schaden` und `erinnerung_abschluss`.
  - `bash scripts/check-architektur.sh` → grün.
- [ ] **Step 6: Commit** `feat(offline): Schaden und Erinnerungsabschluss vormerken und nachreichen (LLH-2495)`.

### Task 4: Schadenseite — Erfassen ohne Netz und am Spiegel, Vorgemerktes zeigen

**Files:**
- Modify: `frontend/src/pages/schaeden/SchadenErfassenModal.tsx` (Mutation ruft `erfasseSchadenOfflineFaehig`, `networkMode: 'always'`; `onErfassen` gibt das Ergebnis an die Erfassungshülle zurück)
- Modify: `frontend/src/pages/SchaedenPage.tsx`:
  - Erfassen-Knopf und `?neu=` fragen `darfBeantragen(einsatz)` statt `darfImEinsatzSchreiben`.
  - Bearbeiten und Löschen bleiben bei `darfImEinsatzSchreiben`.
  - Über der Liste steht ein Block „Nicht gesendet“ aus `useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'schaden')`, Muster `LagemeldungenPage.tsx:197`; Anträge heißen „beantragt“.
- Test: `frontend/src/pages/SchaedenPage.test.tsx`, `frontend/src/pages/schaeden/SchadenErfassenModal.test.tsx` (anlegen, falls nicht vorhanden)

**Interfaces:**
- Consumes: `erfasseSchadenOfflineFaehig`, Queue-Art `schaden` (Task 3); `darfBeantragen` aus `einsatz/schreibrecht.ts`.

- [ ] **Step 1: Failing tests:**
  - **Modal, „ohne Netz vorgemerkt“:** Nach `setzeOnline(false)` (aus `test/utils.tsx`) speichern. Die Hülle zeigt „nicht gesendet: 1“, kein Server-Aufruf, die Queue hat eine Zeile `schaden`.
  - **Seite, „zeigt vorgemerkten Schaden unter Nicht gesendet, nicht in den Kennzahlen und nicht als Marker“:**
    - Der Block nennt „Gebäude · Hauptstr. 3“.
    - Die Kennzahl bleibt beim Serverwert.
    - `schadenMarker` aus dem Cache ändert sich nicht.
  - **Seite, „Spiegel: Erfassen sichtbar, Bearbeiten nicht“:** Einsatz mit `spiegel` gesetzt.
  - **Modal, „Geschädigt bietet keine vorgemerkte Person an“:** `personenAuswahl` ohne die vorgemerkte R-Nummer, Queue mit einer `person`-Zeile. Die Auswahl hat keine Option mit deren Namen.
- [ ] **Step 2: Laufen lassen.** `mise exec -- pnpm -C frontend exec vitest run src/pages/SchaedenPage src/pages/schaeden` → FAIL.
- [ ] **Step 3: Implementieren.**
  - `bezeichnung` aus `TYP_LABEL[daten.typ]` und dem Ortstext.
  - Bei `vorgemerkt` die Rückmeldung `vorgemerktText(grund, 'Schaden')`, bei `beantragt` „Beantragt: Schaden“; Muster der Eintreffen-Erfassung.
- [ ] **Step 4: Laufen lassen** → PASS.
- [ ] **Step 5: Commit** `feat(schaden): Erfassen ohne Netz und am Spiegel, Vorgemerktes auf der Schadenseite (LLH-2495)`.

### Task 5: Erinnerungsseite — Erledigt/Erübrigt ohne Netz

**Files:**
- Modify: `frontend/src/pages/ErinnerungenPage.tsx` (Mutationen `erledigenMutation`/`quittierenMutation` über `saveErinnerungAbschlussOfflineCapable`, `networkMode: 'always'`)
- Modify: `frontend/src/erinnerung/ErinnerungKarte.tsx` (Prop `vorgemerkt?: 'erledigt' | 'quittiert'`)
- Test: `frontend/src/pages/ErinnerungenPage.test.tsx` (oder die bestehende Datei zu Erledigen), `frontend/src/erinnerung/ErinnerungListe.test.tsx`

**Interfaces:**
- Consumes: `saveErinnerungAbschlussOfflineCapable`, Queue-Art `erinnerung_abschluss` (Task 3).

- [ ] **Step 1: Failing tests:**
  - **„Erledigt ohne Netz merkt vor“:**
    - Die Karte bleibt unter „Offen“ und trägt „Erledigt vorgemerkt“.
    - Beide Knöpfe sind gesperrt.
    - Kein Rückgängig-Toast; die Meldung lautet „Offline vorgemerkt: Erinnerung erledigt“.
    - Die Offen-Zahl ist unverändert.
  - **„Erübrigt ohne Netz“:** analog „Erübrigt vorgemerkt“.
  - **„Online wie bisher“:** Erledigt sendet ohne `zeitpunkt_at`, der Rückgängig-Toast erscheint (Bestandstest bleibt grün).
- [ ] **Step 2: Laufen lassen.** `mise exec -- pnpm -C frontend exec vitest run src/pages/ErinnerungenPage src/erinnerung` → FAIL.
- [ ] **Step 3: Implementieren.**
  - Die Seite liest `useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'erinnerung_abschluss')` als `Map<erinnerung_id, ziel>` und reicht `vorgemerkt` an die Karte.
  - `onSuccess` unterscheidet `gesendet` (wie heute, mit Toast) und `vorgemerkt` (`message.info(vorgemerktText(grund, 'Erinnerung erledigt'), vorgemerktDauer(grund))`, kein Toast).
- [ ] **Step 4: Laufen lassen** → PASS.
- [ ] **Step 5: Commit** `feat(erinnerung): Erledigt und Erübrigt ohne Netz vormerken (LLH-2495)`.

### Task 6: Regeln und Doku nachziehen

**Files:**
- Modify: `frontend/src/offline/AGENTS.md`, Abschnitt „Schreiben ohne Netz“: Je ein Absatz für Schaden (Muster Eintreffen, `bezeichnung`, Geschädigt nur aus der Serverliste, Anhänge online, nicht auf der Karte) und Erinnerungsabschluss (ADR-0166, ohne `client_id`, Überlagerung an der Karte, kein Rückgängig). Den Abschnitt „Anträge am Spiegel“ um den Schaden ergänzen.
- Modify: `docs/anwender/kapitel/ohne-netz.md`, Tabellenzeilen 158 und 166:
  - Schäden: „ja | Anlegen ja“
  - Erinnerungen: „nein (bis Paket A) | Erledigt und Erübrigt ja“, im Wortlaut der Anwenderdoku. Hat Paket A (LLH-2491) die Zeile schon geändert, nur die Spalte „vormerkbar“.
- Modify: `docs/anwender/kapitel/schaeden.md` (Abschnitt „Ohne Netz“), `docs/anwender/kapitel/erinnerungen.md` (Abschnitt „Ohne Netz“)
- Modify: `docs/betrieb/endgeraete.md`: Schaden-Freitexte (Ort, Beschreibung, Geschädigt-Kontakt) liegen bis zum Senden in der Warteschlange. Abgelehnt bleiben sie höchstens 30 Tage, wie bei vorgemerkten Personen und Anrufen.

- [ ] **Step 1: Regeln lesen.** `docs/anwender/AGENTS.md` (Kapitelform, Wächter) und `scripts/adr-fuer.sh` über die geänderten Pfade.
- [ ] **Step 2: Texte schreiben.** Bedienweg statt Dateinamen; Kapitel beschreiben nur, was gilt.
- [ ] **Step 3: Wächter.** `./scripts/check-all.sh --nur schnell` → grün (Prettier über `frontend/`, Doku- und Architektur-Wächter).
- [ ] **Step 4: Commit** `docs: Schaden und Erinnerungsabschluss ohne Netz (LLH-2495)`.

### Abschluss (nicht als eigene Aufgabe gezählt)

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün; Ergebnis kommt in den PR unter „Geprüft“.
- [ ] Review nach Ermessen: Anlass „Schreiben ohne Netz“ trifft zu. Ein Agent mit `references/review-pruefliste.md` prüft, die Befunde werden abgearbeitet.
- [ ] Bilder der Änderung: Schadenseite mit Block „Nicht gesendet“, Erinnerungskarte „Erledigt vorgemerkt“, Ablehnungskarte.
