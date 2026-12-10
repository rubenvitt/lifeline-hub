# Helfer-Alarm: Server — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Server kann freigeschaltete Helfergeräte nach Gruppen in einen selbst geführten
Einsatz alarmieren, stellt den Alarm über das Relais (iOS) und eine Live-Route am
Geräteschlüssel (Android) zu, nimmt Antworten und Zustellnachweise an und beendet Alarme mit
dem Einsatz oder beim Führungswechsel.

**Architecture:** Neues Modul `src/helfer/alarm.rs` (Repo und Logik) neben `pager.rs`, Routen in
`src/routes/helfer_alarm.rs`. Gruppen und Alarme sind instanzlokal (nicht gespiegelt). Die
Zustellung nutzt den vorhandenen Relais-Pfad (`IosPush`, `PagerKlartext`) und einen neuen
Broadcast-Kanal im `LiveHub`. Die Erinnerung läuft unter iOS wie beim Pager im Speicher.

**Tech Stack:** Rust, axum, sqlx (SQLite), utoipa; Integrationstests im Bündel `buendel_kraefte`.

**Spec:** `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-alarmierung-design.md`
Zunder: LLH-2566 (Teil von LLH-2379), https://zunder.rubeen.dev/#/aufgabe/hasqg60g44qxp0aq09jrnhvq

## Global Constraints

- Vor jeder Datei: `scripts/adr-fuer.sh <pfad>` und die `AGENTS.md` auf dem Weg lesen (`src/AGENTS.md`, `migrations/AGENTS.md`).
- Migration **0453** (vorher `git fetch origin alpha && scripts/check-migrationen.sh`; bei Konflikt `--umnummerieren`). Bestehende Migrationen nie ändern.
- ADR **0176** (vorher `scripts/check-adr-nummern.sh`).
- Routen englisch nach `scripts/api-routen-woerter.tsv` (neue Wörter `helper-alarms`, `helper-groups`, `test-alarm` dort eintragen), Wire-Felder englisch, Bezeichner nach AGENTS.md „Bezeichner-Sprache“.
- Geräterouten nur unter `/api/helper-devices/me/…` und nur über `HELFERGERAET_ROUTEN` (ADR-0153).
- Statuscodes nach `src/AGENTS.md`, „Statuscode-Konvention“; Eingabegrenzen nach „Eingabegrenzen“.
- Kein Alarmtext, Token, Schlüssel oder Profil im Log (ADR-0090, ADR-0153).
- Antworten: `coming`, `coming_in` mit `minutes ∈ {5,10,15,30}`, `not_coming`.
- Erinnerung nach `ERINNERUNG_NACH_S` = `[120, 300]` s, nur iOS, nur ohne Antwort.
- Erreichbar = iOS-Push am Gerät vorhanden **oder** `live_verbunden_at` jünger als 180 s.
- Nach jeder DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Commits mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/hasqg60g44qxp0aq09jrnhvq` im Body.
- Tests: `cargo test --test buendel_kraefte helfer_alarm::`.

## Review Focus

1. Ein Gerät einer **anderen Organisation** in einer gleichnamigen Gruppe darf nie Empfänger werden (Task 3).
2. Ein **gespiegelter** Einsatz (fremd geführt) darf nicht alarmieren: Ablehnung, keine Zeilen (Task 3).
3. Eine Antwort auf einen **beendeten** Alarm oder auf einen fremden Alarm wird abgelehnt (404/409) und ändert nichts (Task 5).
4. **Doppelte Antwort** `coming` → `coming` legt keine zweite Kopplung an; `join` mit `alarm_id` eines fremden Geräts wird ignoriert bzw. abgelehnt (Task 5).
5. Ein **gesperrtes** Gerät verliert seine Push-Anmeldung und bekommt keine Erinnerung mehr (Task 6).

---

### Task 1: ADR-0176 ersetzt ADR-0111

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0176-die-helfer-app-empfaengt-auftraege-fuer-eine-kopplung-und-alarme-fuer-ein-freigeschaltetes-geraet.md`
- Modify: `docs/architektur/entscheidungen/ADR-0111-…md` (Kopf: `status: ersetzt`, `ersetzt_durch: ADR-0176`; sonst nichts)
- Modify: `src/AGENTS.md`, `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md`: Verweise auf ADR-0111 → ADR-0176 (`git grep -n ADR-0111`)

- [ ] **Step 1:** ADR nach `VORLAGE.md` schreiben, `status: vorgeschlagen` (wird `akzeptiert` im letzten Task), `ersetzt: ADR-0111`, `gilt_fuer` = die von ADR-0111 plus `src/helfer/alarm.rs`, `src/routes/helfer_alarm.rs`. Regeln: alle MUST von ADR-0111 sinngemäß, dazu die vier Änderungen und die Alarm-Regeln aus dem Spec-Abschnitt „Architektur-Entscheidung“ und „Zustellnachweis“. Unter 80 Zeilen.
- [ ] **Step 2:** Prüfblock: die Prüfzeilen von ADR-0111 übernehmen, plus
  ```sh
  verlange 'helfer_alarm' 'src/helfer/alarm.rs'
  verbiete 'einwurf|webhook' 'src/helfer/alarm.rs'
  verbiete 'tracing::[a-z]+!\(.*(text|token|schluessel)' 'src/helfer/alarm.rs' 'src/routes/helfer_alarm.rs'
  ```
  (Die Zeilen greifen erst, wenn die Dateien existieren; deshalb bleibt die ADR bis Task 7 `vorgeschlagen`.)
- [ ] **Step 3:** `scripts/check-adr-nummern.sh` und der ADR-Wächter aus `check-all.sh` (Bündel `schnell`) grün.
- [ ] **Step 4:** Commit `docs(adr): ADR-0176 ersetzt ADR-0111 für die Helfer-Alarmierung (LLH-2566)`.

### Task 2: Migration und Gruppen

**Files:**
- Create: `migrations/0453_helfer_alarm.sql`
- Create: `src/helfer/gruppe.rs`; Modify: `src/helfer/mod.rs` (`pub mod gruppe; pub mod alarm;`)
- Modify: `src/routes/helfer_geraet.rs` (Admin-Routen), `src/app.rs`, `src/auth/admin_audit.rs`, `src/api_doc.rs`
- Test: `tests/helfer_alarm.rs` + Zeile in `tests/buendel_kraefte/main.rs`

**Interfaces:**
- Produces: Tabellen (alle `STRICT` wie Nachbartabellen, sonst wie `0414`):
  - `helfer_gruppe(id, org_id → organisation ON DELETE CASCADE, name TEXT NOT NULL, angelegt_at)`, `UNIQUE(org_id, name)`
  - `helfer_geraet_gruppe(geraet_id → helfer_geraet ON DELETE CASCADE, gruppe_id → helfer_gruppe ON DELETE CASCADE, PRIMARY KEY(geraet_id, gruppe_id))`
  - `helfer_alarm(id, einsatz_id → einsatz, org_id, text TEXT, ausgeloest_von → benutzer, ausgeloest_at, beendet_at, beendet_grund TEXT CHECK IN ('ended','incident_closed','lead_changed'))`
  - `helfer_alarm_gruppe(alarm_id, gruppe_id, PRIMARY KEY)` (Gruppenname zur Anzeige über Join; gelöschte Gruppe → Zeile fällt weg, Empfänger bleiben)
  - `helfer_alarm_empfaenger(alarm_id → helfer_alarm ON DELETE CASCADE, geraet_id → helfer_geraet ON DELETE CASCADE, erreichbar INTEGER, uebergeben_at, zugestellt_at, gesehen_at, antwort TEXT CHECK IN ('coming','coming_in','not_coming'), minuten INTEGER, antwort_at, kopplung_id → geraet_kopplung ON DELETE SET NULL, PRIMARY KEY(alarm_id, geraet_id))`
  - `helfer_geraet_push(geraet_id PRIMARY KEY → helfer_geraet ON DELETE CASCADE, kennung, token, umgebung CHECK IN ('sandbox','production'), schluessel BLOB, kritisch INTEGER NOT NULL DEFAULT 0, angelegt_at)`
  - `ALTER TABLE helfer_geraet ADD COLUMN live_verbunden_at TEXT;`
- Produces (Rust, `src/helfer/gruppe.rs`): `HelferGruppe { id: i64, name: String, device_count: i64 }` (Serialize, ToSchema); `liste(pool, org_id) -> Result<Vec<HelferGruppe>>`; `anlegen(conn, org_id, name) -> Result<i64>`; `umbenennen(conn, org_id, id, name)`; `loeschen(conn, org_id, id)`; `set_geraet_gruppen(conn, org_id, geraet_id, &[i64]) -> Result<()>` (ersetzt die Menge; fremde IDs → 404). `HelferGeraetAnzeige` bekommt `group_ids: Vec<i64>`.
- Routen (Admin, `AdminUser`, Org aus dem Benutzer): `GET/POST /api/helper-groups`, `PATCH/DELETE /api/helper-groups/{id}`, `PUT /api/helper-devices/{id}/groups` (Body `{ "group_ids": [..] }`). Admin-Spur: `AdminAktion::HelfergruppeAngelegt|Umbenannt|Geloescht`, `HelfergeraetGruppenGesetzt`.

- [ ] **Step 1: Failing tests** in `tests/helfer_alarm.rs`:
  - `gruppen_anlegen_und_geraet_zuordnen`: POST Gruppe „Sanität“ → 201; PUT groups des Geräts aus `freigeschaltet()` → 204; `GET /api/helper-groups` zeigt `device_count == 1`; `GET /api/helper-devices` zeigt `group_ids == [id]`.
  - `gruppenname_doppelt_ist_409`.
  - `gruppe_einer_fremden_org_ist_404` (zweite Org mit eigenem Admin; dessen Gruppen-ID am eigenen Gerät setzen → 404, Menge unverändert).
- [ ] **Step 2:** `cargo test --test buendel_kraefte helfer_alarm::` → FAIL (Routen fehlen).
- [ ] **Step 3:** Migration, `gruppe.rs`, Handler, Registrierung in `app.rs`, Admin-Spur, Schemas in `api_doc.rs`.
- [ ] **Step 4:** Tests PASS; `db::tests::migrationsnummern_sind_eindeutig` PASS; `scripts/check-api-routen.sh` grün.
- [ ] **Step 5:** `scripts/check-typ-codegen.sh`; Commit `feat(helfer): Gruppen für Helfergeräte (LLH-2566)`.

### Task 3: Alarm auslösen, Übersicht, beenden (Hub-Seite)

**Files:**
- Create: `src/helfer/alarm.rs`, `src/routes/helfer_alarm.rs`
- Modify: `src/app.rs`, `src/api_doc.rs`, `src/routes/mod.rs`
- Test: `tests/helfer_alarm.rs`

**Interfaces:**
- Produces (`src/helfer/alarm.rs`):
  - `pub enum AlarmAntwort { Coming, ComingIn, NotComing }` (serde snake_case, ToSchema)
  - `pub struct Erreichbarkeit { group_id: i64, name: String, devices: i64, reachable: i64 }`
  - `pub async fn erreichbarkeit(pool, org_id, einsatz_id) -> Result<Vec<Erreichbarkeit>>` — zählt nur freigeschaltete Geräte, ohne nicht beendete Kopplung am Einsatz, ohne offenen Alarm für den Einsatz.
  - `pub async fn empfaenger(conn, org_id, einsatz_id, gruppen: &[i64]) -> Result<Vec<(i64 /*geraet_id*/, bool /*erreichbar*/)>>` — dieselben Filter, distinct über Gruppen, Gruppen fremder Org → 404.
  - `pub async fn ausloesen_tx(conn, einsatz_id, org_id, von: i64, gruppen: &[i64], text: Option<&str>) -> Result<AlarmAusgeloest>` mit `AlarmAusgeloest { alarm_id, empfaenger: Vec<(i64, bool)>, etb_id }`; schreibt ETB per `etb::system_audit_tx` mit Text `Helfer alarmiert: Gruppen {namen}, {n} Geräte, davon {m} erreichbar`.
  - `pub struct HelferAlarmAnzeige { id, text: Option<String>, triggered_at, triggered_by: String, ended_at: Option<String>, groups: Vec<String>, recipients: Vec<AlarmEmpfaengerAnzeige> }`, `AlarmEmpfaengerAnzeige { device_id, name, reachable: bool, handed_over_at, delivered_at, seen_at, response: Option<AlarmAntwort>, minutes: Option<i64>, responded_at, confirmed_coupling: bool }` — `name` = `name_bei_antrag`.
  - `pub async fn liste(pool, einsatz_id) -> Result<Vec<HelferAlarmAnzeige>>`
  - `pub async fn beenden_tx(conn, alarm_id, einsatz_id, grund: &str, von: Option<i64>) -> Result<Option<i64 /*etb_id*/>>` — setzt `beendet_at`, ETB `Helfer-Alarm beendet: {komme} kommen, {nicht} kommen nicht, {offen} ohne Antwort` (nur bei `von.is_some()` bzw. Grund `ended`), gibt `None`, wenn schon beendet.
  - `pub async fn beende_alle_im_einsatz(conn, einsatz_id, grund: &str) -> Result<Vec<i64 /*alarm_ids*/>>`
- Routen (`EinsatzLeitungszugriff<HelferVerwalten>`): `GET /api/incidents/{id}/helper-alarms/reachability`, `GET /api/incidents/{id}/helper-alarms`, `POST /api/incidents/{id}/helper-alarms` (Body `{ "group_ids": [..], "text": "…"? }`, Text ≤ `pager::TEXT_MAX_ZEICHEN`, mind. eine Gruppe), `POST /api/incidents/{id}/helper-alarms/{alarm_id}/end`.
- Gespiegelter Einsatz (`ctx.einsatz.spiegel.spiegel_ist || ctx.einsatz.fuehrung.fuehrung_fremd`) → 409 mit eigenem Code `incident_not_led_here`.
- Nach Commit: `live.publiziere(einsatz_id, etb_id)`. Die Zustellung (`alarm::zustellen`) hängt erst Task 4 an diese Stelle.

- [ ] **Step 1: Failing tests:**
  - `alarm_geht_nur_an_freigeschaltete_geraete_der_gewaehlten_gruppen`: Geräte A (Gruppe 1), B (Gruppe 2), C (Gruppe 1, gesperrt), D (Gruppe 1, fremde Org mit gleichnamiger Gruppe) → Alarm an Gruppe 1 → `recipients` nur A.
  - `geraet_mit_kopplung_am_einsatz_wird_uebersprungen` (A tritt vorher bei).
  - `geraet_mit_offenem_alarm_bekommt_keinen_zweiten` (zwei Alarme an Gruppe 1 → A nur im ersten; Gruppe 1+2 im zweiten → nur B).
  - `alarm_schreibt_etb_beim_ausloesen_und_beenden` (ETB-Texte enthalten „Helfer alarmiert“ bzw. „Helfer-Alarm beendet“).
  - `ohne_recht_helfer_verwalten_ist_403`.
  - `gespiegelter_einsatz_kann_nicht_alarmieren` (Helfer `als_spiegel` aus `tests/helfer_geraet.rs`) → 409 `incident_not_led_here`, keine Zeile in `helfer_alarm`.
  - `ohne_gruppe_ist_422`, `beenden_zweimal_ist_idempotent` (zweites Mal 204 ohne zweiten ETB-Eintrag).
- [ ] **Step 2:** Tests FAIL.
- [ ] **Step 3:** `alarm.rs`, Routen, Registrierung, Schemas.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Typ-Codegen; Commit `feat(helfer): Alarm auslösen, anzeigen und beenden (LLH-2566)`.

### Task 4: Zustellung — Push am Gerät, Live-Route, Erinnerung

**Files:**
- Modify: `src/helfer/alarm.rs`, `src/helfer/push.rs`, `src/ios_push/helfer.rs`, `src/live/mod.rs`, `src/helfer/geraet.rs` (`HELFERGERAET_ROUTEN`), `src/routes/helfer_alarm.rs`, `src/app.rs`
- Create: `src-tauri/faelle/helfer-alarm.json` (Testvektor der Nutzlast, Form wie `helfer-auftrag.json`)
- Test: `tests/helfer_alarm.rs`

**Interfaces:**
- Consumes: `AlarmAusgeloest` (Task 3), `IosPush`, `PagerKlartext`, `erinnerung_abstaende`.
- Produces:
  - `push::save_device_registration(pool, &HelferGeraetPush)`, `push::delete_device_registration(conn, geraet_id)`, `push::load_device_registrations(pool, &[geraet_id]) -> Vec<HelferGeraetPush>`; `HelferGeraetPush { geraet_id, kennung, token, umgebung, schluessel, kritisch }`.
  - Route `PUT/DELETE /api/helper-devices/me/push` (`HelferGeraetZugriff`, Body wie `HelperPushBody`).
  - `LiveHub::melde_helfer_alarm(&self, geraet_ids: Vec<i64>, alarm_id: i64)` und `abonniere_helfer_alarm()` über einen eigenen `broadcast::Sender<(Vec<i64>, i64)>` wie `helfer_auftrag`; `LiveEvent::HelferAlarm => "helfer_alarm"`, dazu `HelferAlarmEnde => "helfer_alarm_ende"` für beendete Alarme.
  - Route `GET /api/helper-devices/me/live` (SSE, `HelferGeraetZugriff`): setzt `live_verbunden_at` beim Verbinden und je 60 s Keep-alive; liefert `helfer_alarm` und `helfer_alarm_ende` nur für das eigene `geraet_id`; endet, wenn das Gerät gesperrt wird (Prüfung beim Keep-alive).
  - `IosPush::versenden_helfer_alarm(&self, alarm_id, Vec<(HelferGeraetPush, PagerKlartext)>) -> JoinHandle` mit neuem Kollaps `kollaps_alarm(server_id, alarm_id)` (`":alarm:"`); Stufe `Kritisch` bei `kritisch`, sonst `Alarm`.
  - `PagerKlartext` mit `art = "alarm"`, `t = alarm_id`, `titel` = Einsatz-Stichwort, `text` = Ort + optionaler Text (gekürzt mit `pager::kuerzen`).
  - `pub async fn zustellen(state: &AppState, einsatz_id, alarm_id, empfaenger: &[(i64, bool)])` — SSE-Meldung an alle, iOS an die mit Push; setzt `uebergeben_at` für Geräte mit offener Live-Verbindung bzw. angenommenem Relais-Aufruf; startet `erinnern_alarm` (`tokio::spawn`), das nach `[120, 300]` s nur an iOS-Empfänger ohne Antwort bei offenem Alarm erneut sendet (`w = Some(stufe)`).

- [ ] **Step 1: Failing tests:**
  - `push_am_geraet_anmelden_und_abmelden` (PUT → Zeile in `helfer_geraet_push`; DELETE → weg).
  - `erreichbar_zaehlt_push_und_frische_live_verbindung` (Gerät mit Push → reachable; Gerät mit `live_verbunden_at` = jetzt − 200 s → nicht reachable).
  - `alarm_geht_ueber_das_relais_mit_kollaps_alarm` (mit `common::relais::relais_doppel()` wie in `helfer_pager.rs:604–613`: genau ein Aufruf je iOS-Empfänger, Stufe `alarm`, und `uebergeben_at` gesetzt).
  - `live_route_liefert_helfer_alarm_nur_dem_eigenen_geraet` (zwei Geräte, eins alarmiert; SSE des anderen bekommt nichts).
  - `live_route_ohne_geraeteschluessel_ist_401`.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen. **Step 4:** PASS (dazu `HELFERGERAET_ROUTEN`-Test in `geraet.rs` grün).
- [ ] **Step 5:** Typ-Codegen; Commit `feat(helfer): Alarm zustellen über Relais und Live-Route am Gerät (LLH-2566)`.

### Task 5: Geräteseite — abrufen, antworten, Zustellnachweis, Probealarm

**Files:**
- Modify: `src/helfer/alarm.rs`, `src/routes/helfer_alarm.rs`, `src/routes/helfer_geraet.rs` (`BeitretenBody`), `src/helfer/geraet.rs` (`HELFERGERAET_ROUTEN`), `src/app.rs`
- Test: `tests/helfer_alarm.rs`

**Interfaces:**
- Produces:
  - `GET /api/helper-devices/me/alarms` → `Vec<HelferGeraetAlarm { id, incident_id, keyword, location, text, triggered_at, response: Option<AlarmAntwort>, minutes: Option<i64> }>`; nur offene Alarme des eigenen Geräts; setzt `gesehen_at`, wenn leer.
  - `POST /api/helper-devices/me/alarms/{id}/response` Body `{ "response": "coming"|"coming_in"|"not_coming", "minutes": 5|10|15|30? }` → 204. `minutes` Pflicht genau bei `coming_in`. Wechsel auf `not_coming` beendet eine noch **unbestätigte** Kopplung aus diesem Alarm über `routes::helfer::abmelden_kopplung_tx` (Grund `signed_out`), danach `melde_abgemeldet`. Bestätigte bleibt.
  - `POST /api/helper-devices/me/alarms/{id}/delivered` → 204, setzt `zugestellt_at` einmal (idempotent).
  - `POST /api/helper-devices/me/test-alarm` → 202; Nutzlast `art = "probe"`, `t = 0`, nichts gespeichert, kein ETB; je Gerät höchstens 1 je 60 s (sonst 429).
  - `BeitretenBody.alarm_id: Option<i64>` (`#[serde(default)]`): gehört der Alarm dem Gerät und ist er offen, wird die neue `kopplung_id` an der Empfängerzeile gespeichert; sonst wird der Verweis ignoriert (die Anmeldung selbst bleibt gültig).
  - Fremder oder unbekannter Alarm → 404; beendeter Alarm → 409 `alarm_ended`.
- [ ] **Step 1: Failing tests:**
  - `antwort_coming_in_speichert_minuten`; `coming_in_ohne_minuten_ist_422`; `minuten_7_ist_422`.
  - `antwort_auf_beendeten_alarm_ist_409_und_aendert_nichts`.
  - `antwort_auf_fremden_alarm_ist_404`.
  - `join_mit_alarm_id_verknuepft_kopplung`; `join_mit_fremder_alarm_id_verknuepft_nichts`.
  - `wechsel_auf_not_coming_beendet_unbestaetigte_kopplung` und `…_laesst_bestaetigte_stehen` (bestätigen über `helfer_der_leitung`-Weg aus `tests/helfer_geraet.rs`).
  - `delivered_setzt_zugestellt_einmal`.
  - `probealarm_speichert_nichts_und_ist_gedrosselt` (zweiter Aufruf → 429; `helfer_alarm` leer).
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen. **Step 4:** PASS.
- [ ] **Step 5:** Typ-Codegen; Commit `feat(helfer): Antwort, Zustellnachweis und Probealarm am Gerät (LLH-2566)`.

### Task 6: Ende mit Einsatz, Führungswechsel und Sperre

**Files:**
- Modify: `src/einsatz/repo.rs` (`abschliessen`, ca. :1083), `src/instanz/spiegel/fuehrung.rs` (`werde_spiegel`, ca. :266), `src/helfer/geraet.rs` (`schalten`: Sperren löscht `helfer_geraet_push`), `src/helfer/alarm.rs`
- Test: `tests/helfer_alarm.rs`

**Interfaces:**
- Consumes: `alarm::beende_alle_im_einsatz(conn, einsatz_id, grund)` (Task 3).
- Nach Commit: `live.melde_helfer_alarm_ende(geraet_ids, alarm_id)` für jeden beendeten Alarm (wo der Aufrufer `LiveHub` hat; sonst erfährt das Gerät es beim nächsten Abruf, da `me/alarms` nur offene liefert). `erinnern_alarm` prüft vor jedem Versand frisch, ob der Alarm offen und das Gerät freigeschaltet ist.

- [ ] **Step 1: Failing tests:**
  - `einsatz_abschliessen_beendet_offene_alarme` (`beendet_grund = 'incident_closed'`; `me/alarms` leer).
  - `fuehrungswechsel_beendet_offene_alarme` (über den Weg aus `als_spiegel`; Grund `lead_changed`; Antworten bleiben in `GET …/helper-alarms` sichtbar).
  - `sperren_loescht_push_am_geraet`.
  - `alarm_ende_wird_auf_der_live_route_gemeldet`.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(helfer): Alarme enden mit Einsatz, Führungswechsel und Sperre (LLH-2566)`.

### Task 7: Doku, ADR scharf, Gate

**Files:**
- Modify: `src/AGENTS.md` (neuer Abschnitt „Helfer-Alarm (ADR-0176)“ neben „Helfergerät“, nur Regeln mit Dateien), Tabelle in `AGENTS.md` (Wurzel) Zeile `src/AGENTS.md` um „Helfer-Alarm“ ergänzen
- Modify: `docs/architektur/06-laufzeitsicht.md` (neuer Abschnitt 6.8d „Alarm an Helfergeräte“ mit Sequenz Hub → Server → Relais/SSE → App → Antwort; Stand-Zeile) und weitere Kapitel nach der Mitänderungsregel in `docs/architektur/AGENTS.md`
- Modify: ADR-0176 `status: akzeptiert`

- [ ] **Step 1:** Doku schreiben, ADR auf `akzeptiert`.
- [ ] **Step 2:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (kein `| tail`). Rotes, das auf `alpha` schon rot ist, im PR benennen.
- [ ] **Step 3:** Commit `docs: Helfer-Alarm in AGENTS und arc42, ADR-0176 akzeptiert (LLH-2566)`.
