# Notweg zur Einsatzleitung — Umsetzungsplan (LLH-2283)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein System-Admin oder eine Führungskraft der Einsatz-Org gibt einem laufenden, nicht
gespiegelten Einsatz mit Pflicht-Grund eine weitere Einsatzleitung; ETB, Admin-Spur und ein
Eingang an die bisherige Leitung halten es fest.

**Architecture:** Der Rückweg von LLH-2198 (`POST …/members/{id}/appoint-lead`) wird zum Notweg:
umbenanntes Gate `EinsatzNotwegzugriff`, Pflicht-Body `reason`, ohne 409 bei aktiver Leitung. Neue
Org-Benachrichtigungsart `einsatzleitung_notweg`, neue Leseroute `…/members/lead-candidates`.
Frontend: Grund-Feld im Warnkasten, Dialog „Weitere Einsatzleitung bestimmen …“.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + antd + TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-hnjmf5cr-notweg-einsatzleitung-design.md`
(freigegeben 07.12.2026, Grund im ETB: Variante a).

Zunder: https://zunder.rubeen.dev/#/aufgabe/hnjmf5crdtgguq6tmigzzjqd

## Global Constraints

- Wire: neues Request-Feld `reason` (englisch, Rust-Feld = Wire-Feld); bestehende Wire-Werte
  (`einsatzleitung_bestimmt`, `einsatz_rolle`) bleiben.
- Grund: Pflicht, getrimmt nicht leer, höchstens **500** Zeichen (`GRUND_MAX`), sonst **400**.
- Statuscodes: Gerät/kein Recht/fremde Org → 403 (Org-Floor kann 404 liefern); Spiegel → 409;
  abgeschlossen → 409; Ziel schon aktive Einsatzleitung → 409; deaktiviertes Ziel → 409.
- Spiegel-Text: „Dieser Einsatz ist ein Spiegel; eine Einsatzleitung bestimmt nur die führende Instanz.“
- ETB-Texte: „Einsatzleitung im Notweg bestimmt: <Name>. Bisherige Einsatzleitung: <Name, Name>. Grund: <Grund>“
  bzw. „Einsatzleitung im Notweg bestimmt: <Name>. Bisher keine aktive Einsatzleitung. Grund: <Grund>“.
  Namen der bisherigen Leitung nach Anzeigename sortiert, getrennt durch „, “.
- Benachrichtigung: Art `einsatzleitung_notweg`, Stufe `hinweis`, Org-Art, Titel
  „Weitere Einsatzleitung im Notweg bestimmt“, Bezug Einsatz, kein Grund und kein Name im
  gespeicherten Datensatz; Empfänger = bisherige aktive Leitungen ohne Akteur und Ziel.
- Hinweis am Grund-Feld (Frontend): „Steht im Einsatztagebuch und ist für alle Mitglieder
  sichtbar. Keine Angaben zur Gesundheit, etwa ‚nicht erreichbar seit 14:20‘.“
- Prosa, Kommentare, Testnamen deutsch; neue Bezeichner nach Wurzel-`AGENTS.md`
  „Bezeichner-Sprache“ (`darf_notweg_einsatzleitung`, `lead_candidates` als Handler-Name nicht:
  Handler `einsatzleitung_kandidaten`).
- Node/pnpm nur über `mise exec --`; nach DTO-/Enum-Änderung `scripts/check-typ-codegen.sh` und
  beide generierten Dateien committen.
- Neue Migration: nächste freie Nummer über `origin/alpha` (heute **0433**), vorher
  `git fetch origin alpha` und `scripts/check-migrationen.sh`.

## Review Focus

1. **Doppelklick/zwei Admins gleichzeitig** auf dieselbe Person: genau ein 200, der zweite 409
   „bereits Einsatzleitung“, genau ein ETB-Eintrag → Test in Task 2.
2. **Führungskraft, die selbst Mitglied mit Rolle Beobachter ist**, bestimmt sich selbst: wird
   Einsatzleitung (UPDATE, Führungsstelle bleibt) → Test in Task 2.
3. **Grund nur aus Leerzeichen** oder genau 500/501 Zeichen (Umlaute zählen als ein Zeichen) →
   Test in Task 2.
4. **Bisherige Leitung ist zugleich die handelnde Person** (EL + Führungskraft geht den Notweg für
   eine zweite Person): keine Benachrichtigung an sich selbst → Test in Task 3.
5. **Spiegel**: GET `lead-candidates` und POST antworten 409, nichts geschrieben → Tests in
   Task 2 und Task 4.

---

### Task 1: Gate umbenennen (`refactor`)

**Files:**
- Modify: `src/einsatz/kontext.rs` (`EinsatzAdminzugriff` → `EinsatzNotwegzugriff`, Doc-Kommentar unverändert bis Task 2)
- Modify: `src/routes/einsatz.rs` (Import, Signatur von `einsatzleitung_bestimmen`)
- Modify: `tests/einsatz_kontext_guard.rs` (`SANKTIONIERTE_GATES`)
- Modify: alle weiteren Fundstellen von `grep -rn EinsatzAdminzugriff src tests frontend/src`
  (Kommentare in `frontend/src/einsatz/schreibrecht.ts`)

- [ ] **Step 1:** Umbenennen, keine Verhaltensänderung.
- [ ] **Step 2:** `cargo test --test einsatz_kontext_guard` und `cargo test einsatz_leitung_schutz` → PASS.
- [ ] **Step 3:** Commit `refactor: EinsatzAdminzugriff heißt EinsatzNotwegzugriff (LLH-2283)`.

### Task 2: Notweg im Backend (Gate, Body, Repo, ETB, Admin-Spur)

**Files:**
- Modify: `src/auth/mod.rs` (neue Methode neben `darf_einsatz_anlegen`)
- Modify: `src/einsatz/kontext.rs` (`EinsatzNotwegzugriff::check`)
- Modify: `src/routes/einsatz.rs` (`einsatzleitung_bestimmen`, neuer Body-Typ)
- Modify: `src/einsatz/repo.rs` (`bestimme_einsatzleitung`)
- Modify: `src/auth/admin_audit.rs` (nur Doc-Kommentar an `ZugangsAngaben`: `einsatzleitung_bestimmt` trägt `grund` und `einsaetze`)
- Test: `tests/einsatz_leitung_schutz.rs`

**Interfaces:**
- Produces: `Benutzer::darf_notweg_einsatzleitung(&self) -> bool` (= `ist_admin() || org_rolle == OrgRolle::Fuehrungskraft`)
- Produces: `EinsatzNotwegzugriff::check(ctx: &EinsatzKontext) -> Result<(), AppError>`: Gerät → 403;
  nicht (`darf_notweg_einsatzleitung` && gleiche Org) → 403; `ctx.einsatz.fuehrung.fuehrung_fremd || ctx.einsatz.spiegel.spiegel_ist` → 409 (Spiegel-Text); `fordere_aktiv`.
- Produces: `pub struct EinsatzleitungBestimmen { #[serde(default)] pub reason: Option<String> }` in `src/routes/einsatz.rs`; `pub const GRUND_MAX: usize = 500;`
- Produces: `pub struct NotwegErgebnis { pub aufgenommen: bool, pub etb_id: i64, pub bisherige: Vec<(i64, String)> }` und
  `repo::bestimme_einsatzleitung(pool, einsatz_id, benutzer_id, von_benutzer_id, grund: &str) -> Result<NotwegErgebnis, AppError>` — baut den ETB-Text selbst (Name des Ziels und der bisherigen in der Transaktion gelesen).

- [ ] **Step 1: Tests anpassen und ergänzen** (Helfer `bestimmen` bekommt `grund: Option<&str>` und sendet `{"reason": …}`; ohne `Some` kein Body).
  - Bestehende Tests: `admin_bestimmt_leitung_wenn_keine_aktive_da_ist` erwartet ETB-Präfix „Einsatzleitung im Notweg bestimmt:“ und „Bisher keine aktive Einsatzleitung. Grund: Konto deaktiviert“; `bestimmen_bei_aktiver_leitung_ist_409` wird zu `admin_bestimmt_weitere_leitung_bei_aktiver_leitung` (200, erika bleibt `einsatzleitung`, Admin wird `einsatzleitung`, ETB „… Bisherige Einsatzleitung: erika. Grund: nicht erreichbar“ — Anzeigename aus `benutzer_anlegen` prüfen); `einsatzleitung_ohne_adminrolle_bekommt_403` nutzt eine Einsatzleitung mit Org-Rolle `keine` (vom Admin per `rolle_setzen` gesetzt) → 403.
  - Neu: `fuehrungskraft_bestimmt_sich_selbst` (Führungskraft ohne Mitgliedschaft, Einsatz von admin → 200, Rolle `einsatzleitung`); `fuehrungskraft_als_beobachter_wird_leitung_und_behaelt_stelle` (Review Focus 2); `ohne_grund_ist_400`, `leerer_grund_ist_400` (`"   "`), `grund_mit_500_zeichen_geht_501_nicht` (`"ä".repeat(500)` → 200, 501 → 400); `ziel_schon_leitung_ist_409_ohne_etb` (ETB-Anzahl unverändert); `zweimal_gleichzeitig_ergibt_200_und_409` (`tokio::join!`, ein ETB-Eintrag); `notweg_am_spiegel_ist_409` (Spiegel per `spiegel_uebernahme`-Muster aus `tests/speicher_belegung.rs:397`); `mitglied_ohne_orgrolle_bekommt_403` (Führungspersonal/Mitarbeit/Beobachter ohne Org-Rolle); `fuehrungskraft_fremder_org_kommt_nicht_durch` (wie der Admin-Test, Org-Rolle `fuehrungskraft`).
  - Admin-Spur: `bestimmen_schreibt_einen_eintrag_der_admin_spur` prüft zusätzlich `detail` als JSON mit `grund` = gesendetem Grund und `einsaetze[0].id == e`.
- [ ] **Step 2:** `cargo test --test <Testbinary> einsatz_leitung_schutz` → neue/angepasste Tests FAIL.
- [ ] **Step 3: Umsetzen.** `darf_notweg_einsatzleitung`; `check` wie oben; Handler: `support::pflicht_max(req.reason…, "Grund", GRUND_MAX)` (prüfen, dass `pflicht_max` Zeichen zählt, nicht Bytes; sonst `chars().count()`), dann Repo, dann `admin_audit::schreibe` mit `angaben: Some(ZugangsAngaben { grund: Some(grund), einsaetze: Some(vec![BetroffenerEinsatz { id, name }]), ..Default::default() })`. Repo: in `write_retry!` Reihenfolge D3 (aktiv → Ziel → „bereits Einsatzleitung“ 409 → bisherige lesen `ORDER BY b.anzeigename` → schreiben → ETB). Den 409 „hat eine aktive Einsatzleitung“ entfernen; Doc-Kommentare von Route, Gate und Repo auf den Notweg umschreiben (LLH-2283, Design-Doc-Pfad).
- [ ] **Step 4:** Tests → PASS; `cargo test --test einsatz_kontext_guard` → PASS.
- [ ] **Step 5:** Commit `feat: Notweg zur Einsatzleitung mit Pflicht-Grund (LLH-2283)`.

### Task 3: Benachrichtigungsart `einsatzleitung_notweg`

**Files:**
- Create: `migrations/0433_benachrichtigung_einsatzleitung_notweg.sql` (Kopie des Neubaus aus `0419_aufbewahrung_ohne_frist.sql`, CHECK-Liste um `'einsatzleitung_notweg'` ergänzt, Kopfkommentar LLH-2283)
- Modify: `src/benachrichtigung/mod.rs` (Variante `EinsatzleitungNotweg => "einsatzleitung_notweg"` mit Doc-Kommentar, `stufe()` → `Hinweis`, `ist_org()` → true, Verweis auf jüngste Migration im Enum-Kommentar auf 0433)
- Modify: `src/benachrichtigung/text.rs` (Titel)
- Modify: `src/benachrichtigung/tests.rs` (Org-Art-Liste Z. ~56), `tests/enum_wire_kontrakt.rs`
- Modify: `src/routes/einsatz.rs` (`einsatzleitung_bestimmen`: `benachrichtigung::melden` je Empfänger)
- Test: `tests/einsatz_leitung_schutz.rs`

**Interfaces:**
- Consumes: `NotwegErgebnis.bisherige` aus Task 2.
- Produces: `BenachrichtigungArt::EinsatzleitungNotweg`.

- [ ] **Step 1: Tests.** `notweg_benachrichtigt_die_bisherige_leitung` (eine Zeile `art='einsatzleitung_notweg'` für erika, `stufe='hinweis'`, `bezug_typ='einsatz'`, `bezug_id=e`, `ausloeser_id=ADMIN_ID`); `notweg_ohne_aktive_leitung_benachrichtigt_niemanden`; `notweg_benachrichtigt_nicht_den_akteur` (Review Focus 4: Admin ist selbst EL, bestimmt erika → keine Zeile für den Admin); Unit-Test in `text.rs`-Tests: Titel „Weitere Einsatzleitung im Notweg bestimmt“.
- [ ] **Step 2:** Tests → FAIL (Variante fehlt / CHECK lehnt ab).
- [ ] **Step 3:** Migration, Enum, Stufe, Org-Liste, Titel, Kontrakt; im Handler nach dem Commit `Anlass::neu(id, EinsatzleitungNotweg, Bezug::neu(Einsatz, id)).von(akteur)` an jeden `bisherige`-Eintrag außer Akteur und Ziel (`Adressat::Nutzer`). `scripts/check-migrationen.sh` grün.
- [ ] **Step 4:** `cargo test benachrichtigung` (Lib), `cargo test --test enum_wire_kontrakt`, Leitungs-Tests → PASS.
- [ ] **Step 5:** Commit `feat: Eingang an die bisherige Einsatzleitung beim Notweg (LLH-2283)`.

### Task 4: Kandidatenliste `GET …/members/lead-candidates`

**Files:**
- Modify: `src/einsatz/repo.rs` (neue Funktion neben `mitglied_auswahl`, nutzt `auswahl_sql`)
- Modify: `src/routes/einsatz.rs` (Handler `einsatzleitung_kandidaten(State, EinsatzNotwegzugriff) -> Json<Vec<MitgliedAuswahl>>`)
- Modify: `src/app.rs` (Route **vor** `/members/{benutzer_id}`, Kommentar wie bei `selection`)
- Modify: `scripts/api-routen-woerter.tsv` (`lead-candidates	Kandidaten für die Einsatzleitung`, alphabetisch)
- Test: `tests/einsatz_leitung_schutz.rs`

**Interfaces:**
- Produces: `repo::einsatzleitung_kandidaten(pool, einsatz_id) -> Result<Vec<MitgliedAuswahl>, AppError>`: `auswahl_sql("JOIN einsatz e ON e.id = ?", "b.org_id = e.org_id AND NOT EXISTS (aktive Einsatzleitung b im Einsatz)")`.

- [ ] **Step 1: Tests.** `kandidaten_ohne_aktive_leitung_mit_akteur` (Führungskraft sieht sich selbst und einen Beobachter, nicht erika als aktive EL, keinen Nutzer der fremden Org); `kandidaten_nur_fuer_admin_und_fuehrungskraft` (EL ohne Org-Rolle → 403); `kandidaten_am_spiegel_ist_409` (Review Focus 5).
- [ ] **Step 2:** FAIL (404 Route fehlt).
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** Tests PASS; `scripts/check-api-routen.sh` PASS; `cargo test --test einsatz_kontext_guard` PASS; Gerät: prüfen, dass `geraet::darf_route` die Route nicht führt (`grep lead-candidates src/geraet`) — kein Eintrag nötig.
- [ ] **Step 5:** Commit `feat: Kandidaten für den Notweg zur Einsatzleitung (LLH-2283)`.

### Task 5: Codegen, Client-API, Rechte-Spiegel, Zugangsprotokoll, Katalog

**Files:**
- Run: `scripts/check-typ-codegen.sh` → `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts`
- Modify: `frontend/src/api/einsaetze.ts` (`bestimmeEinsatzleitung(id, benutzerId, grund: string)` sendet `{ reason: grund }`; `ladeEinsatzleitungKandidaten(id): Promise<MitgliedAuswahl[]>`)
- Modify: `frontend/src/api/queryKeys.ts` (`einsatzKeys.einsatzleitungKandidaten(id)` nach den Regeln in `frontend/AGENTS.md`, Query-Keys)
- Modify: `frontend/src/einsatz/schreibrecht.ts` (`BenutzerOrgKontext` + `'org_rolle'`; `darfEinsatzleitungBestimmen`: Admin **oder** `org_rolle === 'fuehrungskraft'`, gleiche Org, aktiv, kein Spiegel)
- Modify: `frontend/src/zugangsprotokoll/zugangsprotokollText.ts` (`einsatzleitungText(a, aktion)`: bei `einsatzleitung_bestimmt` „Einsatz: #<id> <name>“, sonst wie bisher; Aufrufer `aenderungText` reicht die Aktion durch)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.ts` (`einsatzleitung_notweg: { name: 'Weitere Einsatzleitung im Notweg', stufe: 'hinweis', org: true, einstellbar: true }`, Org-Arten-Liste), Kopfkommentar `frontend/src/alarm/OrgBenachrichtigungen.tsx`
- Test: `frontend/src/einsatz/schreibrecht.test.ts`, `frontend/src/zugangsprotokoll/zugangsprotokollText.test.ts`, `frontend/src/alarm/benachrichtigungKatalog.test.ts`

- [ ] **Step 1: Tests.** `darfEinsatzleitungBestimmen`: Führungskraft gleiche Org → true; Führungskraft fremde Org → false; `org_rolle: 'keine'`, `system_rolle` nicht Admin → false; Spiegel → false; abgeschlossen → false. Zugangsprotokoll: `einsatzleitung_bestimmt` mit `{grund:'nicht erreichbar', einsaetze:[{id:12,name:'Hochwasser'}]}` → enthält „Einsatz: #12 Hochwasser“ und „Grund: nicht erreichbar“; `benutzer_deaktiviert` weiter „Letzte Einsatzleitung in: …“. Katalog: Art vorhanden und Org-Art.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run <Dateien>` → FAIL.
- [ ] **Step 3:** Umsetzen; Aufrufer von `darfEinsatzleitungBestimmen` reichen `BenutzerAnzeige` (trägt `org_rolle`) — Typfehler zeigen sie.
- [ ] **Step 4:** vitest PASS; `mise exec -- pnpm -C frontend exec tsc --noEmit` PASS.
- [ ] **Step 5:** Commit `feat: Client kennt den Notweg zur Einsatzleitung (LLH-2283)`.

### Task 6: Oberfläche im Reiter „Zugriff“

**Files:**
- Modify: `frontend/src/pages/einstellungen/EinsatzleitungBestimmen.tsx` (Prop `variante: 'ohne-leitung' | 'notweg'`; Auswahl aus `ladeEinsatzleitungKandidaten`; Pflichtfeld „Grund“ (TextArea, `maxLength` 500 mit Zähler, Hinweis aus Global Constraints); Knopf „Einsatzleitung bestimmen“ gesperrt ohne Person oder ohne getrimmten Grund)
- Modify: `frontend/src/pages/einstellungen/EinsatzZugriff.tsx` (ohne aktive Leitung: Warnkasten wie heute, Text ohne „Ein Admin der Organisation“ → „Ein Admin oder eine Führungskraft der Organisation bestimmt eine neue“; mit aktiver Leitung, `darfEinsatzleitungBestimmen` und `!darfVerwalten`: Knopf „Weitere Einsatzleitung bestimmen …“ unter dem `RechteHinweis`, öffnet Modal mit Titel „Weitere Einsatzleitung bestimmen“, Satz „Nur für den Notfall, wenn die Einsatzleitung nicht erreichbar ist.“, Zeile „Bisherige Einsatzleitung: <Namen> (bleibt Einsatzleitung und wird benachrichtigt)“, Formular aus `EinsatzleitungBestimmen`, Satz „Einsatztagebuch und Zugangsprotokoll halten Person und Grund fest.“; Erfolg schließt das Modal)
- Test: `frontend/src/pages/einstellungen/EinsatzZugriff.test.tsx`

- [ ] **Step 1: Tests.** Führungskraft, aktive Leitung vorhanden → Knopf sichtbar, Modal zeigt bisherige Leitung; Senden erst nach Person + Grund, Body `{ reason: 'nicht erreichbar' }` an `/appoint-lead`; Einsatzleitung → kein Knopf; ohne aktive Leitung → Warnkasten mit Grund-Feld, Knopf gesperrt ohne Grund; Spiegel → weder Knopf noch Warnkasten. Bestehende Tests auf den neuen Body und die Kandidaten-Route umstellen.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** Umsetzen nach `frontend/AGENTS.md` (Dialog, Felder, Feld-Wächter, Bedien-Leitlinie); Online-Aktion: prüfen, wie `frontend/src/offline/AGENTS.md` Online-Aktionen ohne Netz sperrt, und dasselbe Muster nutzen.
- [ ] **Step 4:** vitest PASS; `mise exec -- pnpm -C frontend lint` PASS.
- [ ] **Step 5:** Commit `feat: Notweg-Dialog im Reiter Zugriff (LLH-2283)`.

### Task 7: Regel und Anwenderdoku

**Files:**
- Modify: `src/AGENTS.md`, Abschnitt „Backend — Admin-Schreibwege am Einsatz“: neuer Punkt nach D10 des Design-Docs
- Modify: `docs/anwender/kapitel/rechte-im-einsatz.md` (Abschnitt „Im Notfall eine weitere Einsatzleitung bestimmen“, Hintergrund, „Ohne Rolle im Einsatz“, `quellen:`), Kapitel mit der Liste der Benachrichtigungsarten (`grep -rln "einsatz_aufnahme\|Aufnahme in einen Einsatz" docs/anwender/kapitel`)
- Modify: Bildlauf-Spec unter `frontend/e2e/doku-bilder/` für `rechte-im-einsatz` (Bild `einsatzleitung-bestimmen.png` mit Grund-Feld, neues Bild `notweg-dialog.png`) nach `docs/anwender/AGENTS.md`

- [ ] **Step 1:** Texte schreiben (Ablauf als nummerierte Schritte für System-Admins und Führungskräfte; beide Fälle; Grund sichtbar im ETB mit Hinweis; Zugangsprotokoll; Eingang an die bisherige Leitung; Spiegel → Notübernahme, Link `instanzkopplung.md`).
- [ ] **Step 2:** Wächter der Anwenderdoku laufen lassen (aus `docs/anwender/AGENTS.md`) → PASS; Bilder per Bildlauf neu aufnehmen.
- [ ] **Step 3:** Commit `docs: Notweg zur Einsatzleitung im Kapitel Rechte im Einsatz (LLH-2283)`.

### Task 8: Gates

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (Ergebnis für „Geprüft“ im PR notieren).
- [ ] **Step 2:** Plan-Kästchen abhaken, Commit.
