# Einsatz-Berechtigung: Ränder schließen — Umsetzungsplan (LLH-2198)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Letzte aktive Einsatzleitung atomar schützen (samt Deaktivieren und Admin-Rückweg), UHS-Detail und Platz-/Belegungswege nach Modulrecht, Wächter um Methode/Gate und Erfassungsliste schärfen, `befehl`/`lagebericht` auf Extraktoren.

**Architecture:** Server-Prüfungen wandern in `write_retry!`-Transaktionen und in Gate-Typen (ADR-0005); Antwortfelder ohne Modulrecht fallen per `skip_serializing_if` weg; der Strukturwächter liest Methode und Gate-Typ aus dem Quelltext. Frontend folgt den neuen optionalen Feldern und zeigt zwei neue Abläufe (Rückfrage beim Deaktivieren, „Einsatzleitung bestimmen“).

**Tech Stack:** Rust (axum, sqlx/SQLite), React/TypeScript (antd, TanStack Query, vitest).

**Spec:** `docs/superpowers/specs/2026-11-30-z2h8qp4r-einsatz-berechtigung-raender-design.md` (freigegeben 30.11.2026)

Zunder: https://zunder.rubeen.dev/#/aufgabe/z2h8qp4r5yjo0kfp26mgwcjy

## Global Constraints

- Statuscodes nach `src/AGENTS.md`, „Statuscode-Konvention“: Zustand/Nebenläufigkeit 409, Recht 403, fremd 404.
- Neue Request-/Response-Typen englische Wire-Felder; ein neues Feld in bestehendem Typ folgt dessen Sprache (`MitgliedAnzeige.aktiv`). Prosa, Kommentare, Testnamen deutsch.
- Neues Routensegment `appoint-lead` ins Glossar `scripts/api-routen-woerter.tsv`.
- Nach jeder Response-DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien committen.
- Neue Testdateien in `tests/<name>.rs` mit `#[path = "../<name>.rs"] mod <name>;` in `tests/buendel_einsatz/main.rs` (bzw. `buendel_zugang` für Benutzer), `use crate::common;`.
- Node/pnpm nur über `mise exec -- …`.
- Bodies nur über `crate::extract::JsonBody`, IDs über `PfadParam`.
- Kein Weg öffnet sich: bestehende Tests der berührten Module bleiben unverändert grün.

## Review Focus

1. Admin einer **fremden** Org ruft `appoint-lead` → darf nichts erfahren (404/403 nach Org-Floor), nie 200. Test in Task 5.
2. Gerät (UHS-Laptop) ruft UHS-Detail → `material` und `kraefte` wie heute vorhanden, `person_id` vorhanden. Test in Task 6.
3. Reservierung **lösen** (Verfügbarkeit `frei`) ohne `personen` → weiter 200. Test in Task 6.
4. Deaktivieren eines Kontos, das Einsatzleitung nur in **abgeschlossenen** oder gespiegelten Einsätzen ist → kein 409. Test in Task 4.
5. Mitarbeit/Beobachter an Befehl/Lagebericht schreiben → weiterhin 403 nach der Umstellung. Test in Task 2.

---

### Task 1: Wächter schärfen und `darf_erfassen` positiv

**Files:**
- Modify: `src/einsatz/mod.rs` (`darf_erfassen`)
- Modify: `tests/einsatz_kontext_guard.rs`
- Modify: `docs/architektur/entscheidungen/ADR-0072-*.md`, `docs/architektur/entscheidungen/ADR-0005-*.md` (Regel + `verlange`-Zeile; Form nach `docs/architektur/AGENTS.md`)

**Interfaces:**
- Produces: `const LESE_GATE_SCHREIBT: &[(&str, &str, &str)]` (modul, handler, begründung) und `const ERFASSUNGS_HANDLER: &[(&str, &str)]` in `tests/einsatz_kontext_guard.rs`; `gate_analyse` liefert zusätzlich den Gate-Typnamen; `handler_refs` liefert `(methode, modul, handler)`.

- [x] **Step 1: Unit-Test `darf_erfassen`** in `src/einsatz/mod.rs` (bestehendes Testmodul oder neu): `darf_erfassen_nur_fuer_leitung_fuehrung_und_mitarbeit` — über alle Varianten: Einsatzleitung, Fuehrungspersonal, Mitarbeit `true`; Beobachter `false`.
- [x] **Step 2:** `darf_erfassen` als `matches!(self, Einsatzleitung | Fuehrungspersonal | Mitarbeit)`; Test läuft grün (er ist ein Absicherungstest, kein Rot-Schritt nötig).
- [x] **Step 3: Wächter-Tests rot schreiben** (neue `#[test]`s):
  - `jede_schreibende_einsatz_route_mit_lese_gate_steht_in_der_ausnahmeliste` — scannt `src/app.rs`; Nicht-GET + `EinsatzLesezugriff` ohne Eintrag → Verstoß; Eintrag ohne passenden Handler (Route weg oder anderes Gate) → Verstoß.
  - `erfassungs_gates_nur_an_der_positivliste` — scannt alle `src/routes/**/*.rs`, Handler-Signaturen mit `EinsatzErfassungszugriff`/`EinsatzErfassungsfreigabe`; Menge muss exakt `ERFASSUNGS_HANDLER` sein (beide Richtungen).
  - Selbsttest an konstruierten Schnipseln für die Methodenerkennung: `methode_aus_routensegment` erkennt `post(routes::a::b).get(routes::a::c)` als `[("POST","a","b"),("GET","a","c")]`.
  Startbestand `LESE_GATE_SCHREIBT` (8, Begründung aus dem Handler-Kommentar je Zeile): `benachrichtigung::gelesen`, `etb::lesemarke_setzen`, `chat::kanal_gelesen_markieren`, `einsatz_anbindungen::freigeben`, `einsatz_anbindungen::freigabe_beenden`, `lagebild_extern::anlegen`, `lagebild_extern::widerrufen`, `instanz::antrag_verwerfen`. Startbestand `ERFASSUNGS_HANDLER` (9): `meldung::anlegen`, `meldung_korrektur::korrigieren`, `chat::nachricht_erfassen`, `chat::nachricht_bearbeiten`, `chat::nachricht_loeschen`, `etb::erfassen`, `etb::anhang_hochladen`, `anhang::hochladen`, `anhang::loeschen`.
- [x] **Step 4: Mutationsprobe:** einen Eintrag aus jeder Liste testweise entfernen → Test rot; zurück → grün. Run: `cargo test --test buendel_einsatz einsatz_kontext_guard`.
- [x] **Step 5:** ADR-0072 Regel 1 auf `ERFASSUNGS_HANDLER` verweisen, Prüfung `verlange 'ERFASSUNGS_HANDLER' tests/einsatz_kontext_guard.rs`; ADR-0005 neue MUST-Regel „Eine Nicht-GET-Route mit `EinsatzLesezugriff` steht begründet in `LESE_GATE_SCHREIBT`“ und Prüfzeile. Run: `scripts/check-adr.sh` (oder der ADR-Prüfschritt aus `scripts/check-all.sh`; Name im Skriptkopf).
- [x] **Step 6: Commit** `test: Wächter prüft Methode, Gate und Erfassungsliste (LLH-2198)`.

### Task 2: `befehl` und `lagebericht` auf Extraktoren

**Files:**
- Modify: `src/einsatz/modul.rs` (Marker `Lageberichte => "lageberichte"`, `PFAD_KEY` für `/api/incidents/{id}/orders` → `auftraege`, `/api/incidents/{id}/situation-reports` → `lageberichte`, falls fehlend)
- Modify: `src/routes/vorlagendokument.rs`, `src/routes/befehl.rs`, `src/routes/lagebericht.rs`
- Modify: `tests/einsatz_kontext_guard.rs` (`DEFERRED_MODULE = &[]`, Kommentar bleibt)
- Test: `tests/befehl.rs`, `tests/lagebericht.rs`

**Interfaces:**
- Produces: Kern-Funktionen in `vorlagendokument` nehmen `&EinsatzKontext` statt `(&Benutzer, einsatz_id)`; `fordere_lesen`/`fordere_schreiben` entfallen aus den Handlerwegen (`fordere_schreiben` nur, falls außerhalb noch Aufrufer — `grep`).

- [x] **Step 1: Absicherungstests** in `tests/befehl.rs` und `tests/lagebericht.rs` (falls nicht vorhanden): `beobachter_kann_keinen_befehl_anlegen` (403), `mitarbeit_kann_keinen_befehl_anlegen` (403), `befehl_anlegen_am_abgeschlossenen_einsatz_ist_409`, `fremde_org_bekommt_404_auf_befehlsliste`; dasselbe Quartett für Lagebericht. Vor dem Umbau laufen lassen: grün (dokumentiert den Ist-Stand).
- [x] **Step 2:** Handler umstellen: Lesen (`liste`, `detail`, `anlagen`, `anlage_datei`) → `EinsatzLesezugriff<M>`; Schreiben (`anlegen`, `aktualisieren`, `freigeben`, `fortschreiben`, `anlage_ablegen`, `anlage_entfernen`, `create_deliveries`) → `EinsatzSchreibzugriff<M>`, mit `M = Auftraege` bzw. `Lageberichte`. `create_deliveries` nimmt die Org aus `ctx.einsatz`.
- [x] **Step 3:** `DEFERRED_MODULE` leeren. Run: `cargo test --test buendel_kommunikation befehl lagebericht` und `cargo test --test buendel_einsatz einsatz_kontext_guard` → alles grün, keine Testerwartung geändert.
- [x] **Step 4: Commit** `refactor: Befehle und Lageberichte über Gate-Extraktoren (LLH-2198)`.

### Task 3: Letzte aktive Einsatzleitung atomar; `MitgliedAnzeige.aktiv`

**Files:**
- Modify: `src/einsatz/repo.rs` (Zählung, `setze_mitgliedschaft`, `entferne`, `mitglieder`), `src/einsatz/mod.rs` (`MitgliedAnzeige.aktiv: bool`), `src/routes/einsatz.rs` (`mitglied_setzen`, `mitglied_entfernen`), `src/einsatz/repo/tests.rs`
- Create: `tests/einsatz_leitung_schutz.rs` (+ Eintrag in `tests/buendel_einsatz/main.rs`)

**Interfaces:**
- Produces: `pub async fn zaehle_aktive_einsatzleitung_tx(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<i64, AppError>` (JOIN `benutzer`, `aktiv = 1`); `pub enum LeitungSchutz { Keiner, Herabstufen }` o. ä. als Parameter von `setze_mitgliedschaft` (Builder-Wahl laut Spec); `pub async fn entferne(pool, einsatz_id, benutzer_id) -> Result<(), AppError>` liefert 404 ohne Mitgliedschaft und 409 bei letzter aktiver Leitung. `zaehle_einsatzleitung(pool, …)` entfällt; der Repo-Test `zaehle_einsatzleitung_zaehlt_nur_leitungen` wird auf die neue Funktion umgestellt und um „deaktiviert zählt nicht“ ergänzt.
- Konstante Meldungen unverändert: „Die letzte Einsatzleitung kann nicht herabgestuft werden“, „… nicht entfernt werden“.

- [x] **Step 1: Rote Tests** in `tests/einsatz_leitung_schutz.rs`:
  - `aktive_leitung_neben_deaktivierter_kann_nicht_herabgestuft_werden` — admin + erika beide Einsatzleitung, erika per `POST /api/users/{id}/deactivate` (mit `{"confirmed":true}` erst nach Task 4 nötig; hier vorher deaktivieren, solange admin noch zweite aktive Leitung ist → kein 409) — dann admin stuft sich herab → 409.
  - `aktive_leitung_neben_deaktivierter_kann_nicht_entfernt_werden` → DELETE admin → 409.
  - `deaktivierte_leitung_kann_entfernt_werden` → DELETE erika → 200.
  - `zwei_gleichzeitige_herabstufungen_lassen_eine_leitung_uebrig` — admin + erika Leitung; `tokio::join!` beider Selbst-Herabstufungen (je eigenes Cookie); genau ein 200 und ein 409; danach `GET …/members` zählt genau eine `einsatzleitung` mit `aktiv: true`.
  - `mitgliederliste_traegt_aktiv` — `aktiv` ist `true` für admin, `false` für deaktivierte erika (Presence per `contains_key`).
- [x] **Step 2:** Run `cargo test --test buendel_einsatz einsatz_leitung_schutz` → FAIL (erste beiden 200 statt 409; `aktiv` fehlt).
- [x] **Step 3:** Zählung + Prüfung in den `write_retry!`-Block; Handler rufen nur noch Repo; `MitgliedAnzeige.aktiv` aus `b.aktiv`.
- [x] **Step 4:** Run Bündel-Test + `cargo test --lib einsatz::repo` → PASS; `scripts/check-typ-codegen.sh` und generierte Dateien (`frontend/src/api/openapi.json`, `types.generated.ts`) mitnehmen.
- [x] **Step 5: Commit** `fix: letzte aktive Einsatzleitung atomar schützen (LLH-2198)`.

### Task 4: Deaktivieren mit Rückfrage (Server)

**Files:**
- Modify: `src/error.rs` (Variante + `GRUND_LETZTE_EINSATZLEITUNG = "letzte_einsatzleitung"`), `src/routes/benutzer.rs` (`deaktivieren`, `bearbeiten`), `src/einsatz/repo.rs` (Abfrage)
- Test: `tests/benutzer.rs` (Bündel `buendel_zugang`)

**Interfaces:**
- Produces: `AppError::LetzteEinsatzleitung { einsaetze: Vec<EinsatzKurz> }` → 409 `{error, grund: "letzte_einsatzleitung", incidents: [{id, bezeichnung}]}`; `pub async fn einsaetze_mit_letzter_aktiver_leitung_tx(conn, benutzer_id) -> Result<Vec<EinsatzKurz>, AppError>` (Status aktiv, nicht in `einsatz_spiegel`, Ziel aktive Leitung und einzige aktive); Request `DeactivateBody { confirmed: bool }` (optional, leerer Body = `false`).
- Meldung: „Das Konto ist die letzte aktive Einsatzleitung laufender Einsätze“.

- [x] **Step 1: Rote Tests** in `tests/benutzer.rs`:
  - `deaktivieren_der_letzten_einsatzleitung_ist_409_mit_einsaetzen` — erika legt Einsatz „Hochwasser“ an (ist einzige Leitung), admin deaktiviert erika ohne Body → 409, `grund == "letzte_einsatzleitung"`, `incidents[0].bezeichnung == "Hochwasser"`; erika weiter aktiv.
  - `deaktivieren_mit_bestaetigung_geht_durch` — gleicher Aufbau, Body `{"confirmed":true}` → 200, erika inaktiv.
  - `deaktivieren_ohne_laufenden_einsatz_braucht_keine_bestaetigung` — erikas Einsatz abgeschlossen → ohne Body 200.
  - `deaktivieren_neben_zweiter_aktiver_leitung_braucht_keine_bestaetigung` → 200.
  - `patch_aktiv_false_an_letzter_einsatzleitung_ist_409` — `PATCH /api/users/{id}` `{"aktiv":false}` → 409 mit gleichem `grund`.
  - Gespiegelter Einsatz: Test dort, wo Spiegel-Hilfen liegen (`tests/instanz_spiegel*.rs`), nur falls die Hilfen einen Spiegel mit lokaler Leitung ohne Aufwand bauen; sonst Repo-Test mit direktem INSERT in `einsatz_spiegel` in `src/einsatz/repo/tests.rs`: `spiegel_einsatz_zaehlt_nicht_als_laufend_fuer_deaktivieren`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Prüfung in beiden Handlern, in `write_retry!` vor dem UPDATE; Admin-Audit nennt bei bestätigtem Deaktivieren die Einsätze (bestehendes Audit-Feld/Text erweitern).
- [x] **Step 4:** Run `cargo test --test buendel_zugang benutzer` → PASS; `tests/fehler_vertrag.rs` grün.
- [x] **Step 5: Commit** `feat: Deaktivieren der letzten Einsatzleitung fragt nach (LLH-2198)`.

### Task 5: Rückweg „Einsatzleitung bestimmen“ (Server)

**Files:**
- Modify: `src/einsatz/kontext.rs` (`EinsatzAdminzugriff`), `src/routes/einsatz.rs` (`einsatzleitung_bestimmen`), `src/einsatz/repo.rs`, `src/app.rs` (Route), `src/einsatz/modul.rs` (`PFAD_KEY`, falls die Mitglieder-Routen dort stehen), `scripts/api-routen-woerter.tsv`, `tests/einsatz_kontext_guard.rs` (`SANKTIONIERTE_GATES` += `EinsatzAdminzugriff`)
- Test: `tests/einsatz_leitung_schutz.rs`

**Interfaces:**
- Consumes: `zaehle_aktive_einsatzleitung_tx` (Task 3).
- Produces: `pub struct EinsatzAdminzugriff(pub EinsatzKontext)` mit `check(&EinsatzKontext)` nach Muster `EinsatzWiedereroeffnungszugriff` (kein Gerät 403 → `ist_admin()` && Org gleich, sonst 403 → `fordere_aktiv`); Route `POST /api/incidents/{id}/members/{benutzer_id}/appoint-lead` → `Json<Vec<MitgliedAnzeige>>`; `pub async fn bestimme_einsatzleitung(pool, einsatz_id, benutzer_id) -> Result<bool /*neu aufgenommen*/, AppError>` (409 „Der Einsatz hat eine aktive Einsatzleitung“).
- ETB-Systemtext: „Einsatzleitung durch Administration bestimmt: <Anzeigename>“.

- [x] **Step 1: Rote Tests:**
  - `admin_bestimmt_leitung_wenn_keine_aktive_da_ist` — erika einzige Leitung, bestätigt deaktiviert; admin (nicht Mitglied: Einsatz von erika angelegt) ruft `appoint-lead` für sich → 200, Liste enthält admin als `einsatzleitung`; ETB enthält den Systemtext.
  - `bestimmen_bei_aktiver_leitung_ist_409`.
  - `einsatzleitung_ohne_adminrolle_bekommt_403`.
  - `admin_fremder_org_kommt_nicht_durch` — `fremde_org_anlegen`, deren Admin → Status ≠ 200 (404 nach Org-Floor).
  - `bestimmen_am_abgeschlossenen_einsatz_ist_409`.
  - `bestimmen_eines_deaktivierten_kontos_ist_409`.
  - Gate-Unit-Test `EinsatzAdminzugriff::check` mit Gerät → 403 (Muster `ein_geraet_bekommt_403`).
- [x] **Step 2:** Run → FAIL (404 Route fehlt).
- [x] **Step 3:** Gate, Repo, Handler, Route, Glossar, Wächterliste; Folgen wie `mitglied_setzen` plus ETB + Admin-Audit (`AdminAktion`-Variante neu, falls Audit Aktionen typisiert: dann `enum_wire_kontrakt` mitziehen).
- [x] **Step 4:** Run Bündel + `scripts/check-api-routen.sh` + Wächter → PASS.
- [x] **Step 5: Commit** `feat: Admin bestimmt Einsatzleitung, wenn keine aktive da ist (LLH-2198)`.

### Task 6: UHS nach Modulrecht (Server)

**Files:**
- Modify: `src/einsatz/kontext.rs` (`darf_modul`), `src/routes/einsatz_uhs.rs` (`detail`, `platz_anlegen`, `platz_aktualisieren`, `platz_verfuegbarkeit`, `belegung`, `belegung_zuruecknehmen`), `src/uhs/mod.rs` (`BelegungAnzeige.person_id: Option<i64>` + skip, `notiz` skip; `PlatzAnzeige.reserviert_fuer_person_id` skip), `src/routes/betreuung.rs` (auf `darf_modul` umstellen, Verhalten gleich)
- Create: `tests/uhs_modulrecht.rs` (+ `buendel_einsatz/main.rs`)

**Interfaces:**
- Produces: `impl EinsatzKontext { pub async fn darf_modul(&self, pool: &SqlitePool, key: &str) -> Result<bool, AppError> }` — Gerät: `ansicht.lese_module().contains(key)` UND Freigabe; Person: Freigabe; 403-artige Fehler → `false`, sonst Fehler. `UhsDetail.material: Option<Vec<EinsatzMaterialAnzeige>>` mit `skip_serializing_if`. Helfer `fn ohne_personenbezug_platz(p: &mut PlatzAnzeige)` / `fn ohne_personenbezug_belegung(b: &mut BelegungAnzeige)`.

- [x] **Step 1: Rote Tests** (Override `PUT …/module-overrides/personen` bzw. `/material` mit `{"sichtbar":false,"benoetigte_rolle":null}`, Nutzer frieda Führungspersonal):
  - `uhs_detail_ohne_personenrecht_ohne_person_id_und_notiz` — Belegung mit Notiz vorhanden; frieda: `belegungen[0]` ohne Schlüssel `person_id`, `notiz`; `platz_id`, `zeitpunkt_at` vorhanden; Platz mit Reservierung ohne `reserviert_fuer_person_id`.
  - `uhs_detail_ohne_materialrecht_ohne_material` — Schlüssel `material` fehlt; `kraefte` vorhanden.
  - `uhs_detail_mit_allen_rechten_unveraendert` — Schlüssel alle da.
  - `belegung_ohne_personenrecht_ist_403`, `belegung_zuruecknehmen_ohne_personenrecht_ist_403`.
  - `reservierung_mit_person_ohne_personenrecht_ist_403`, `verfuegbarkeit_frei_ohne_personenrecht_geht` (Review Focus 3).
  - `platz_antwort_ohne_personenrecht_ohne_reservierte_person`.
  - Gerät (Review Focus 2): bestehende Geräte-Tests für UHS-Laptop/Tablet (`grep -rl UhsLaptop tests/`) bleiben grün; zusätzlich `uhs_laptop_sieht_material_kraefte_und_person`, falls dort Hilfen zum Koppeln liegen (sonst Assertion in den bestehenden Laptop-Test ergänzen).
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Umsetzung; Belegungsroute `ctx.fordere_zielmodul::<Personen>(&pool)` vor `person_repo::laden`; Reservierung nur bei gesetzter Person.
- [x] **Step 4:** Run `cargo test --test buendel_einsatz uhs` + `betreuung` + `scripts/check-typ-codegen.sh` → PASS, generierte Dateien mitnehmen.
- [x] **Step 5: Commit** `fix: UHS-Detail und Platzwege nach Modulrecht (LLH-2198)`.

### Task 7: Frontend UHS mit optionalen Feldern

**Files:**
- Modify: `frontend/src/pages/uhs/BewegungenTab.tsx`, `UhsDetailPage.tsx`, `MaterialTab.tsx`, `frontend/src/geraet/GeraetStellePage.tsx`, `frontend/src/pages/uhs/uhsLage.ts`, `dringlichkeit.ts` (nur falls Typfehler)
- Test: `BewegungenTab.test.tsx`, `UhsDetailPage.test.tsx`, `MaterialTab.test.tsx`

**Interfaces:**
- Consumes: generierte Typen aus Task 3/6 (`person_id?: number`, `material?: EinsatzMaterialAnzeige[]`).

- [x] **Step 1: Rote Tests:** `BewegungenTab` — Belegung ohne `person_id` zeigt „—“ in der Spalte Person, nie `#undefined`; `UhsDetailPage` — Detail ohne `material` rendert ohne Fehler, kein Material-Bereich/-Zahl.
- [x] **Step 2:** Run `mise exec -- pnpm -C frontend exec vitest run src/pages/uhs` → FAIL.
- [x] **Step 3:** Stellen absichern (`?? []`, Material-Bereich nur bei vorhandenem Feld); `tsc` sauber.
- [x] **Step 4:** Run vitest + `mise exec -- pnpm -C frontend exec tsc --noEmit` → PASS.
- [x] **Step 5: Commit** `fix(frontend): UHS-Seiten ohne Personen- und Materialfelder (LLH-2198)`.

### Task 8: Frontend Mitglieder und Benutzerverwaltung

**Files:**
- Modify: `frontend/src/pages/MitgliederAbschnitt.tsx`, `frontend/src/pages/einstellungen/EinsatzZugriff.tsx`, `frontend/src/api/einsaetze.ts` (`bestimmeEinsatzleitung`), `frontend/src/pages/BenutzerPage.tsx`, `frontend/src/api/benutzer.ts` (`deaktiviereBenutzer(id, confirmed?)`), `frontend/src/api/client.ts` (Konstante `GRUND_LETZTE_EINSATZLEITUNG`), Texte nach Ort der bestehenden Rechte-Texte (`stammdaten/rechteText.ts`)
- Test: `MitgliederAbschnitt.test.tsx`, `EinsatzZugriff.test.tsx`, `BenutzerPage.test.tsx`

**Interfaces:**
- Consumes: Route aus Task 5, 409-Umschlag aus Task 4 (`ApiError.grund`, `details.incidents`).
- Produces: `bestimmeEinsatzleitung(einsatzId: number, benutzerId: number): Promise<MitgliedAnzeige[]>`.
- Texte: Etikett „inaktiv“; Hinweis „Dieser Einsatz hat keine aktive Einsatzleitung“; Aktion „Einsatzleitung bestimmen“; Rückfrage „<Name> ist die letzte aktive Einsatzleitung von: <Einsätze>. Danach hat dieser Einsatz keine Leitung mehr; ein Admin kann dort eine neue Einsatzleitung bestimmen.“, Knöpfe „Trotzdem deaktivieren“ / „Abbrechen“.

- [x] **Step 1: Rote Tests:**
  - `MitgliederAbschnitt`: inaktives Mitglied trägt „inaktiv“; letzte **aktive** Leitung gesperrt, obwohl eine inaktive Leitung daneben steht.
  - `EinsatzZugriff`: Admin (nicht Leitung), aktiver Einsatz, keine aktive Leitung → Hinweis + Aktion; Auswahl + Bestätigen ruft `bestimmeEinsatzleitung`; mit aktiver Leitung → nur `RechteHinweis` wie heute; Spiegel → kein Hinweis.
  - `BenutzerPage`: Deaktivieren → 409 `letzte_einsatzleitung` → Modal mit Einsatznamen; „Trotzdem deaktivieren“ sendet mit `confirmed: true`.
- [x] **Step 2:** Run vitest der drei Dateien → FAIL.
- [x] **Step 3:** Umsetzung nach Muster `EinsatzHelfer.tsx` (`istTrackerTaken`, Erneut-Senden).
- [x] **Step 4:** Run vitest + tsc + `mise exec -- pnpm -C frontend lint` → PASS.
- [x] **Step 5: Commit** `feat(frontend): Rückfrage beim Deaktivieren, Einsatzleitung bestimmen (LLH-2198)`.

### Task 9: Gates, Bilder, Abschluss

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf → grün (Ergebnis in den PR unter „Geprüft“).
- [x] **Step 2:** Bilder per Wegwerf-Spec `frontend/e2e/doku-bilder/zz-z2h8qp4r.bilder.ts` (nach `cargo build`): Mitglieder mit „inaktiv“ und Hinweis „Einsatzleitung bestimmen“; Rückfrage beim Deaktivieren; UHS-Bewegungen ohne Personenrecht. Spec danach löschen.
- [x] **Step 3:** Plan-Kästchen abhaken, Commit `docs: Plan LLH-2198 abgehakt`.
