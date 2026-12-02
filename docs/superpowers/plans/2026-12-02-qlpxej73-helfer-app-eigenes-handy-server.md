# Helfer-App eigenes Handy: ADR-0153 und Server an der Heimat — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Helfergerät lässt sich einmal freischalten, sieht die laufenden Einsätze seiner Organisation und meldet sich selbst an. Die Anmeldung trägt ein Profil, Ortung wird ein Häkchen, die Leitung nimmt beim Bestätigen als Kraft auf, und „Ich bin raus“ entlässt.

**Architecture:**
- Neues Modul `src/helfer/geraet.rs` für Helfergerät und Org-Einladung, mit eigenem Bearer-Extraktor `HelferGeraetZugriff` (Muster `LagebildZugriff`). Sein Schlüssel öffnet nur die Routen unter `/api/helper-devices/me`.
- `join` nutzt dieselbe Transaktion wie `einloesen`; deren Bausteine werden dafür in eine gemeinsame Funktion `anmeldung::anlegen_tx` gezogen.
- Bestätigen und Abmelden werden erweitert. Einen neuen Zustand gibt es nicht.

**Tech Stack:** Rust, axum, sqlx/SQLite, Tests in `tests/` (Bündel `buendel_kraefte`).

**Spec:** `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md` (freigegeben 02.12.2026). Zunder: LLH-2390 (ADR), LLH-2391 (Server), Eltern LLH-2313.

## Global Constraints

- ADR-Nummer **0153** (0141–0152 sind in offenen PRs vergeben). Vorher `scripts/check-adr-nummern.sh`.
- Migration: nächste freie Nummer über `alpha` (heute 0414). Prüfen mit `scripts/check-migrationen.sh`; keine bestehende Migration anfassen.
- Routenwörter nur aus `scripts/api-routen-woerter.tsv`. Neu einzutragen: `helper-devices	Helfergeräte`, `join	-`, `leave	-`, `enrollment	-`, `admit	-` (Sortierung der Datei beachten).
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“); Wire-Felder englisch.
- Texte an Mensch und ETB auf Deutsch.
- Zeichenregel aus LLH-2193 für `anzeigename`, `qualifikationen` und `telefon`: keine Steuer- und keine unsichtbaren Formatzeichen, kein Zeilenumbruch. Steht die Funktion aus LLH-2193 auf `alpha`, wird sie benutzt, sonst hier angelegt und mit LLH-2193 zusammengeführt.
- Grenzen der Felder:
  - Name: 60 Zeichen (`ANZEIGENAME_MAX`).
  - Qualifikationen: höchstens 10 Labels zu je 60 Zeichen, gespeichert kommagetrennt (Label ohne Komma).
  - Telefon: höchstens 30 Zeichen, nur `0-9`, Leerzeichen, `+`, `/`, `-`.
- Geräteschlüssel:
  - Präfix `llh_hg_` plus 32 Byte zufällig (hex).
  - Server speichert nur `hash_token`-SHA-256. Header `Authorization: Bearer <schlüssel>`, höchstens 128 Zeichen.
- Org-Einladungscode: Crockford-Base32, 8 Zeichen wie `helfer_einladung`, nur als Hash. Der QR trägt `https://<server>/helfer-org#CODE`.
- Fehlercodes (Feld `reason` wie `GRUND_PERSON_NICHT_GEWUENSCHT`):

  | Status | `reason` | Wann |
  | --- | --- | --- |
  | 409 | `enrollment_closed` | Selbstanmeldung am Einsatz aus |
  | 409 | `relay_unsupported` | Einsatz ist Spiegel (bis LLH-2392) |
  | 422 | `tracking_not_allowed` | `track`/`track_person` gegen Org-Schalter |
  | 403 | `tracking_not_requested` | Position ohne `track` |
  | 422 | `person_tracking_needs_tracking` | `track_person` ohne `track` |
  | 401 | (keiner) | Schlüssel unbekannt, gesperrt oder entfernt |

- Gates vor dem Push: `./scripts/check-all.sh --geaendert --ohne-e2e`. Lange Läufe nach Projektregel auf Rubens Mac, sonst r-server, sonst Cloud.

## Review Focus

1. **Gesperrtes Gerät mit laufender Kopplung:** Sperren nimmt Liste und `join`, beendet aber eine bestehende Helfer-Kopplung nicht (die führt die Leitung). Test in Task 3.
2. **Doppeltes „Ich bin dabei“ vom selben Gerät:** Die alte offene Kopplung endet (`abgemeldet`; unbestätigt ohne ETB), die neue gilt. Test in Task 5.
3. **Einsatz fremder Organisation oder beendet:** `join` und `targets` antworten 404 und verraten nichts. Test in Task 4.
4. **Schlüssel an fremder Route:** `Authorization: Bearer llh_hg_…` an `/api/devices/me` oder `/api/incidents` ist 401 (kein Cookie). Ein Kopplungs-Cookie an `/api/helper-devices/me/incidents` ist ebenfalls 401. Test in Task 3.
5. **„Ich bin raus“, nachdem die Leitung die Kraft schon entlassen hat:** 204, Kopplung endet, kein zweites Entlassen, ein ETB-Eintrag. Test in Task 7.

---

### Task 1: ADR-0153 und Regeln

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0153-ein-freigeschaltetes-helfergeraet-sieht-die-laufenden-einsaetze-seiner-organisation-und-meldet-sich-an-seiner-heimat-an.md`
- Modify: `src/AGENTS.md` (Abschnitt Helfer/Geräte: Helfergerät, Schlüsselroutenliste), `ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md` (Heimat bleibt gespeichert; Geräteschlüssel im Schlüsselbund/Keystore; Profil nur lokal)

**Interfaces:**
- Produces: die Regel „Routenliste `HELFERGERAET_ROUTEN` in `src/helfer/geraet.rs`“, die Task 3 anlegt.

- [ ] **Step 1: ADR nach `VORLAGE.md` schreiben.**
  - Status `vorgeschlagen`, `gilt_fuer`: `src/helfer/**`, `src/routes/helfer*.rs`, `migrations/*helfer_geraet*.sql`; `herleitung`: die Spec.
  - Regeln: die sechs MUST/MUST NOT aus Spec-Abschnitt „ADR-0153“ wörtlich. Die Vermittlungsregeln gelten ab LLH-2392 und stehen trotzdem schon drin.
  - Prüfung:
    ```sh
    verlange '^(pub )?const HELFERGERAET_ROUTEN' 'src/helfer/geraet.rs'
    verbiete '(telefon|qualifikation)' 'migrations/*helfer_geraet*.sql'
    ```
- [ ] **Step 2:** `scripts/check-architektur.sh` und `scripts/check-adr-nummern.sh` laufen lassen. Erwartet: die `verlange`-Zeile ist rot, bis Task 3 steht; sonst grün.
- [ ] **Step 3: Commit** `docs(adr): ADR-0153 Helfergerät und Heimat (LLH-2390)` mit `Zunder:`-Zeile.

### Task 2: Migration

**Files:**
- Create: `migrations/0414_helfer_geraet.sql` (Nummer nach `check-migrationen.sh`)
- Modify: `src/einsatz/schwaerzung_registry.rs` (Regel `geraet_kopplung`), `src/instanz/stammdaten/art.rs` bzw. der Guard für Org-Tabellen, falls er neue Tabellen verlangt (beide Tabellen sind **instanzlokal**, nicht verteilt)

**Interfaces:**
- Produces:
  - Tabellen `helfer_org_einladung(id, org_id, code_hash UNIQUE, erstellt_von, erstellt_at, widerrufen_at, einloesungen INTEGER NOT NULL DEFAULT 0)`.
  - Tabelle `helfer_geraet(id, org_id, schluessel_hash UNIQUE, name_bei_antrag TEXT NOT NULL, geraetename TEXT NOT NULL, geteilt INTEGER NOT NULL CHECK IN (0,1), zustand TEXT NOT NULL CHECK IN ('beantragt','freigeschaltet','gesperrt'), beantragt_at, geschaltet_von, geschaltet_at, zuletzt_gesehen_at)`.
  - `einsatz.helfer_selbstanmeldung INTEGER NOT NULL DEFAULT 1 CHECK IN (0,1)`, wird gespiegelt.
  - Neue Spalten an `geraet_kopplung`: `qualifikationen TEXT`, `telefon TEXT`, `helfer_geraet_id INTEGER REFERENCES helfer_geraet(id) ON DELETE SET NULL`, `ortung_gewuenscht INTEGER NOT NULL DEFAULT 1 CHECK IN (0,1)` (Bestand: 1, wie bisher immer geortet).

- [ ] **Step 1:** `ALTER TABLE … ADD COLUMN` für `einsatz` und `geraet_kopplung` (kein Umbau nötig), `CREATE TABLE` für beide neuen Tabellen, Index `helfer_geraet(org_id, zustand)`.
- [ ] **Step 2:** Schwärzung ergänzen.
  - `scrub("qualifikationen", Strategie::NullSetzen, Z_EINSATZ)`
  - `scrub("telefon", Strategie::NullSetzen, Z_EINSATZ)`
  - `retain("helfer_geraet_id", G_FK)`
  - `retain("ortung_gewuenscht", G_KONFIG)`
  - Die Spalte `einsatz.helfer_selbstanmeldung` gehört in die Regel `einsatz` (`retain`, `G_KONFIG`).
- [ ] **Step 3:** Laufen lassen und reparieren, was die Guards verlangen:
  - `cargo test --lib schwaerzung`
  - `cargo test --test buendel_plattform` (Guards `jede_id_spalte_ist_eingeordnet`, Spiegel-Schema)
  - Erwartet: grün.
- [ ] **Step 4: Commit** `feat(helfer): Migration Helfergerät, Profil an der Kopplung (LLH-2391)`.

### Task 3: Helfergerät — Org-Einladung, Antrag, Freischalten, Schlüssel

**Files:**
- Create: `src/helfer/geraet.rs`, `src/routes/helfer_geraet.rs`, `tests/helfer_geraet.rs` (in `tests/buendel_kraefte/main.rs` als `#[path = "../helfer_geraet.rs"] mod helfer_geraet;`)
- Modify: `src/helfer/mod.rs`, `src/routes/mod.rs`, `src/app.rs`, `src/auth/rate_limit.rs` (`Weg::HelferGeraet`, Array-Größe +1), `scripts/api-routen-woerter.tsv`

**Interfaces:**
- Produces:
  - `pub const HELFERGERAET_ROUTEN: &[(&str, &str)]` mit allen `GET`/`POST` unter `/api/helper-devices/me…` aus Task 4.
  - `pub struct HelferGeraetZugriff { pub geraet_id: i64, pub org_id: i64, pub geteilt: bool, pub geschaltet_von: i64 }` mit `impl FromRequestParts<AppState>`:
    - prüft Bearer und `zustand='freigeschaltet'`;
    - setzt `zuletzt_gesehen_at` (höchstens einmal je Minute schreiben);
    - lehnt Pfade außerhalb `HELFERGERAET_ROUTEN` mit 401 ab (Abgleich über `MatchedPath`).
  - `pub async fn antrag_anlegen(conn, code: &str, name: &str, geraetename: &str, geteilt: bool) -> Result<(i64 /*geraet_id*/, String /*schluessel*/), AppError>`
  - `pub enum GeraetZustand { Beantragt, Freigeschaltet, Gesperrt }`; Wire als `pending | approved | blocked`.
- Routen:

  | Wer | Methode und Pfad | Body / Antwort |
  | --- | --- | --- |
  | öffentlich, gedrosselt, `AUTH_CODE_BODY_MAX` | `POST /api/helper-devices/enroll` | `{code, name, device_name, shared}` → 201 `{key, state:"pending"}` |
  | `AdminUser`, Org aus dem Benutzer | `GET /api/helper-devices` | Liste `{id, name, device_name, shared, state, requested_at, switched_at, last_seen_at}` |
  | `AdminUser` | `POST /api/helper-devices/invitations` | → 201 `{code, url:null}`, ersetzt die alte |
  | `AdminUser` | `POST /api/helper-devices/invitations/revoke` | — |
  | `AdminUser` | `POST /api/helper-devices/{id}/confirm` | — |
  | `AdminUser` | `POST /api/helper-devices/{id}/reject` | löscht den Antrag |
  | `AdminUser` | `POST /api/helper-devices/{id}/deactivate` | sperren |
  | `AdminUser` | `POST /api/helper-devices/{id}/reactivate` | — |
  | `AdminUser` | `DELETE /api/helper-devices/{id}` | — |
  | Schlüssel, auch `beantragt`/`gesperrt` lesbar | `GET /api/helper-devices/me` | `{state, org_name, shared}` |

  `GET /api/helper-devices/me` ist die einzige Schlüsselroute, die nicht `freigeschaltet` verlangt.

- [ ] **Step 1: Failing tests** in `tests/helfer_geraet.rs`, Helfer `async fn org_qr(app, admin) -> String`, `async fn beantragen(app, code, name) -> (StatusCode, Value)`, `async fn mit_schluessel(app, methode, uri, key, body) -> (StatusCode, Value)`:
  - `antrag_wartet_bis_zur_freischaltung`:
    - Antrag gibt 201 mit `key` (Präfix `llh_hg_`).
    - `GET /me` liefert `state=="pending"`, nach `confirm` `state=="approved"`.
    - Den Zugriff auf `/me/incidents` vor und nach der Freischaltung prüft Task 4 (`liste_erst_nach_freischaltung`).
  - `abgelehnter_antrag_ist_weg`: `reject` → Zeile gelöscht, `GET /me` 401.
  - `falscher_org_code_ist_401_und_zaehlt`: 10 Fehlversuche → 429 (wie `Weg::HelferEinladung`).
  - `neuer_org_qr_ersetzt_alten`: alter Code 401, neuer 201.
  - `gesperrt_nimmt_liste_nicht_laufende_kopplung` (Review Focus 1):
    - Gerät angemeldet (Task 4 `join`), dann `deactivate`.
    - `/me/incidents` gibt 401, `GET /api/devices/me` mit dem Kopplungs-Cookie bleibt 200.
    - Diesen Test erst in Task 4 aktivieren.
  - `schluessel_oeffnet_keine_fremde_route` (Review Focus 4):
    - Bearer an `GET /api/devices/me` → 401.
    - Bearer an `GET /api/incidents` → 401.
    - Den Kopplungs-Cookie an `/api/helper-devices/me/incidents` prüft Task 4.
  - `nur_admin_schaltet_frei`: Führungskraft ohne Admin → 403.
- [ ] **Step 2:** `cargo test --test buendel_kraefte helfer_geraet::` → FAIL (Routen fehlen).
- [ ] **Step 3:** Umsetzen nach Interfaces.
  - Code-Erzeugung und -Prüfung wie `helfer::einladung`.
  - Schlüssel wie `auth::session::neuer_token` mit Präfix.
  - Jede Admin-Aktion schreibt ins Admin-Audit, falls es eins für Org-Einstellungen gibt (Muster `org_einstellungen::setzen`).
- [ ] **Step 4:** Tests grün; `cargo test --test buendel_plattform geraet_routen_guard::` grün (öffentliche Route nicht in `HELFER`).
- [ ] **Step 5: Commit** `feat(helfer): Helfergerät freischalten, Org-QR, Geräteschlüssel (LLH-2391)`.

### Task 4: Liste, Katalog, Ziele, Einsatz-Schalter

**Files:**
- Modify: `src/helfer/geraet.rs`, `src/routes/helfer_geraet.rs`, `src/routes/helfer.rs` (Schalter), `src/app.rs`, `tests/helfer_geraet.rs`

**Interfaces:**
- Consumes: `HelferGeraetZugriff`, `anmeldung::zielliste`, `qualifikation_repo::liste`.
- Produces:
  - `GET /api/helper-devices/me/incidents` → `[{id, keyword, location, started_at, led_by, relayed:false, reachable:true}]`.
    - Nur `status='aktiv'`, `org_id = geraet.org_id`, `helfer_selbstanmeldung=1`.
    - Spiegel-Einsätze erscheinen mit `relayed:true`, `led_by` = Name der Gegenstelle, `reachable` = `instanz_kopplung.zuletzt_gesehen_at` jünger als 180 s.
  - `GET /api/helper-devices/me/qualifications` → `[{id, label}]` sortiert nach `sortier, id`.
  - `GET /api/helper-devices/me/incidents/{id}/targets` → wie `POST /api/devices/helpers/targets` plus `tracking_allowed`.
  - `PUT /api/incidents/{id}/helpers/enrollment {open: bool}` (`EinsatzLeitungszugriff`).
    - Schreibt ETB „Selbstanmeldung aus der App geöffnet/geschlossen“.
    - `GET /api/incidents/{id}/helpers` liefert neu `enrollment_open`.

- [ ] **Step 1: Failing tests**
  - `liste_erst_nach_freischaltung`: beantragtes Gerät 401, freigeschaltetes 200, Kopplungs-Cookie statt Schlüssel 401 (Review Focus 4).
  - `gesperrt_nimmt_liste_nicht_laufende_kopplung` aus Task 3 hier aktivieren.
  - `liste_zeigt_nur_offene_einsaetze_der_eigenen_org`: eigener aktiver Einsatz, Einsatz mit `open:false`, beendeter Einsatz, Einsatz einer zweiten Org. Erwartet: genau der erste, mit `keyword` und `relayed:false`.
  - `liste_zeigt_spiegel_als_vermittelt`: `einsatz.spiegel=1` per SQL plus `einsatz_spiegel`/`instanz_kopplung`-Zeile. Erwartet: `relayed:true`, `reachable` richtig je `zuletzt_gesehen_at`.
  - `ziele_fremder_einsatz_ist_404` (Review Focus 3): fremde Org und beendet → 404.
  - `katalog_der_org`: zwei Qualifikationen in Sortierung.
  - `schalter_selbstanmeldung_schreibt_etb`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen.
  - Felder für `keyword`/`location` aus den vorhandenen Spalten des Einsatzkopfs: Stichwort bzw. Einsatzname und Ortstext. Welche Spalte, entscheidet der Implementierer nach `src/einsatz/`.
  - Nichts sonst aus dem Kopf ausliefern.
- [ ] **Step 4:** grün.
- [ ] **Step 5: Commit** `feat(helfer): Einsatzliste und Selbstanmeldung je Einsatz (LLH-2391)`.

### Task 5: Beitreten mit Profil; Profil auch beim Einlösen

**Files:**
- Modify: `src/helfer/anmeldung.rs`, `src/geraet/repo.rs` (`NeueHelferKopplung`), `src/routes/helfer.rs` (`einloesen`), `src/routes/helfer_geraet.rs`, `src/helfer/mod.rs` (`HelferAnzeige`), `tests/helfer.rs`, `tests/helfer_geraet.rs`

**Interfaces:**
- Produces:
  - `pub struct ProfilEingabe { pub name: String, #[serde(default)] pub qualifications: Vec<String>, #[serde(default)] pub phone: Option<String> }`
  - `pub fn pruefe_profil(p: ProfilEingabe) -> Result<Profil, AppError>`
  - `pub struct Profil { pub name: String, pub qualifikationen: Option<String>, pub telefon: Option<String> }`
  - `NeueHelferKopplung` bekommt `qualifikationen: Option<&'a str>`, `telefon: Option<&'a str>`, `helfer_geraet_id: Option<i64>`, `ortung_gewuenscht: bool`; `einladung_id` wird `Option<i64>` (beim `join` gibt es keine Einladung, die Spalte ist schon nullbar). `einladung_von` heißt neu `erstellt_von` und bleibt `i64`, weil `geraet_kopplung.erstellt_von` NOT NULL ist: beim Einlösen der Ersteller der Einladung, beim `join` der Admin, der das Gerät freigeschaltet hat (`HelferGeraetZugriff.geschaltet_von`).
  - `pub async fn anlegen_tx(conn, neu: NeueHelferKopplung<'_>, peer_ip: Option<&str>) -> Result<(HelferAngelegt, String /*token*/), AppError>` in `anmeldung.rs`. Das sind Kopplung plus Sitzung, von `einloesen` und `join` gemeinsam benutzt.
  - `POST /api/helper-devices/me/incidents/{id}/join`:
    - Body `{profile: ProfilEingabe, target: Option<ZielEingabe>, track: bool, track_person: bool}`.
    - Antwort 201 + `Set-Cookie lifeline_sid` + `HelferZustand`.
    - Fehler: 409 `enrollment_closed`, 409 `relay_unsupported` (Spiegel, bis LLH-2392).
  - `EinloesenBody` bekommt optional `profile: Option<ProfilEingabe>` (dann ersetzt `profile.name` `display_name`) und `track: Option<bool>` (Vorgabe `true`, alte Apps).
  - `HelferAnzeige` (Leitung) bekommt `qualifications: Vec<String>`, `phone: Option<String>`, `via_device: bool`, `wants_tracking: bool`.
  - `target` ist beim `join` optional: `NeueHelferKopplung.ziel` wird `Option<HelferZielSpalte>`, ohne Ziel bleiben `einheit_id`/`fahrzeug_id` NULL (der CHECK `<= 1` erlaubt das). `ziel_aendern` und Bestätigen setzen es später. Neu `pruefe_ziel_optional(conn, einsatz_id, Option<ZielEingabe>) -> Result<Option<HelferZielSpalte>>`; Stellen, die heute ein Ziel voraussetzen (Anzeige, Bestätigen), liefern bzw. verlangen es als `Option`.

- [ ] **Step 1: Failing tests**
  - `join_legt_unbestaetigte_kopplung_mit_profil_an`: `qualifications:["Sanitäter","Gruppenführer"]`, `phone:"+49 151 123-45"`. Erwartet: 201; `GET /api/incidents/{id}/helpers` zeigt beides und `via_device:true`; ohne Ziel `target:null`.
  - `join_bei_geschlossener_selbstanmeldung_409`.
  - `join_am_spiegel_409_relay_unsupported`.
  - `zweites_join_beendet_das_erste` (Review Focus 2): erstes `join`, zweites `join`. Erwartet: erste Kopplung `widerrufen_at` gesetzt, kein ETB-Eintrag, erstes Cookie 401.
  - `profil_mit_zeilenumbruch_oder_buchstaben_im_telefon_400`: `name:"A\nB"`, `phone:"0151 abc"`, 11 Qualifikationen, Label mit Komma → je 400.
  - In `tests/helfer.rs`: `einloesen_nimmt_profil_an` (alter Body ohne `profile` bleibt gültig, Test vorhanden; neuer mit `profile` speichert Qualifikationen).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Umsetzen. `einloesen` auf `anlegen_tx` umstellen, ohne Verhalten zu ändern (bestehende `helfer::`-Tests bleiben grün).
- [ ] **Step 4:** `cargo test --test buendel_kraefte helfer` → grün.
- [ ] **Step 5: Commit** `feat(helfer): Selbstanmeldung mit Profil (LLH-2391)`.

### Task 6: Ortung als Häkchen

**Files:**
- Modify: `src/routes/helfer.rs` (`fordere_ortung` entfernen an Einladung und Einlösen), `src/helfer/position.rs`, `src/helfer/anmeldung.rs`, `tests/helfer.rs`

**Interfaces:**
- Produces:
  - Einladung anlegen, `targets` und `redeem` gehen ohne `ortung_im_einsatz`.
  - `track`/`track_person` = true bei ausgeschaltetem Schalter → 422 `tracking_not_allowed` (statt still auf false).
  - `PUT /api/devices/me/position` bei `ortung_gewuenscht=0` → 403 `tracking_not_requested`, vor jeder anderen Prüfung außer der Sitzung.
  - `targets` liefert `tracking_allowed` (Org-Schalter) neben `person_tracking_allowed`.

- [ ] **Step 1: Failing tests**
  - `einladung_ohne_ortungsschalter_geht`: Org ohne Ortung → Einladung 201, `redeem` mit `track:false` 201.
  - `track_gegen_org_schalter_422`.
  - `position_ohne_track_403_tracking_not_requested`.
  - Bestehende Tests, die 403 ohne Ortung erwarten, auf das neue Verhalten umschreiben (Liste im Commit nennen).
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen. **Step 4:** grün.
- [ ] **Step 5: Commit** `feat(helfer): Ortung wird ein Häkchen der Anmeldung (LLH-2391)`.

### Task 7: Bestätigen mit Aufnahme als Kraft; „Ich bin raus“

**Files:**
- Modify: `src/helfer/bestaetigung.rs`, `src/routes/helfer.rs`, `src/personal/disposition_repo.rs` (nur Aufrufe), `src/geraet/mod.rs` (`HELFER` += `("POST", "/api/devices/me/leave")`), `src/app.rs`, Guard-Tests `src/geraet/mod.rs:761`, `tests/geraet_routen_guard.rs`, `tests/geraet_kopplung.rs`, `tests/helfer.rs`

**Interfaces:**
- Consumes: `disponieren_adhoc_tx`, `start_zeitachse_tx`, `entlassen_tx`, `StaerkePosition`.
- Produces:
  - `BestaetigenBody` += `#[serde(default)] admit: Option<AufnahmeEingabe>` und `#[serde(default)] personal_id: Option<i64>`. Höchstens eines von `admit`/`person_id`/`personal_id`, sonst 400.
  - `pub struct AufnahmeEingabe { #[serde(default)] pub strength_position: Option<String>, #[serde(default)] pub function: Option<String> }`
  - Aufnahme:
    - Ad-hoc-Kraft mit Name aus `anzeigename`.
    - `funktion` = `function` oder die erste Qualifikation des Profils in Katalogreihenfolge, sonst die erste.
    - Einheit = Ziel, wenn es eine Einheit ist.
    - `person_id` wird gesetzt, ETB „Helfer „<Name>“ bestätigt und als Kraft aufgenommen“.
  - `Bestaetigung.person_id` ist zulässig ohne `person_gewuenscht`; `person_gewuenscht` regelt nur, ob die Position an die Person geht (`position.rs`). `PersonNichtGewuenscht` entfällt, die Konstante und die 422 werden entfernt (Test anpassen).
  - `POST /api/devices/me/leave` (HelferSitzung):
    - Beendet die Kopplung mit Grund `abgemeldet`.
    - Ist `person_id` gesetzt und die Kraft aktiv: in derselben Transaktion `entlassen_tx` (Akteur = Gerätekonto), ETB „Helfer „<Name>“ hat sich abgemeldet und wurde entlassen“.
    - Unbestätigt: kein ETB.
    - Antwort 204; die Sitzung ist danach ungültig.

- [ ] **Step 1: Failing tests**
  - `bestaetigen_mit_admit_legt_kraft_an`:
    - Profil mit `qualifications:["Sanitäter"]`, `admit:{strength_position:"mannschaft"}`.
    - Erwartet: `GET /api/incidents/{id}/personnel` enthält „Max M.“ mit `funktion=="Sanitäter"`, `ist_adhoc`, Einheit = Ziel.
    - Die Kopplung trägt `person_id`.
  - `bestaetigen_mit_personal_id_disponiert_stammsatz`.
  - `person_zuordnen_ohne_personenortung_geht`: `track_person:false`, `person_id` → 200; `PUT …/position` schreibt nicht an die Person.
  - `admit_und_person_id_zugleich_400`.
  - `ich_bin_raus_entlaesst_kraft`: aktiv, aufgenommen, `leave` → 204; Kraft entlassen; ETB-Text; Cookie 401.
  - `ich_bin_raus_unbestaetigt_ohne_etb`.
  - `ich_bin_raus_nach_entlassung_durch_leitung` (Review Focus 5): Leitung entlässt erst, dann `leave` → 204, kein Fehler, kein zweiter Entlassungseintrag.
  - Guard-Tests um `("POST","/api/devices/me/leave")` ergänzen.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen. **Step 4:** `cargo test --test buendel_kraefte helfer`, `cargo test --test buendel_plattform geraet_routen_guard::`, `cargo test --test buendel_lage geraet_kopplung::`, `cargo test --lib geraet::` → grün.
- [ ] **Step 5: Commit** `feat(helfer): Aufnahme als Kraft und „Ich bin raus“ (LLH-2391)`.

### Task 8: Typen, Gate, PR

**Files:**
- Modify: `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts` (erzeugt), Frontend-Stellen, die `person_not_requested` oder den 403 ohne Ortung behandeln (`pages/einstellungen/EinsatzHelfer.tsx`), nur so weit, dass `pnpm typecheck` und Vitest grün sind (die neue Oberfläche ist LLH-2393).

- [ ] **Step 1:** `scripts/check-typ-codegen.sh` → erzeugte Dateien committen.
- [ ] **Step 2:** Frontend anpassen, das auf entfernte Werte prüft: der Knopf „Helfer einladen“ ist ohne Ortung nicht mehr gesperrt, der Zweig 422 `person_not_requested` entfällt. Vitest der berührten Dateien grün.
- [ ] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün; umgebungsbedingte Rotstellen nach Memory `cloud-sitzung-gate-umgebungsrot` gegen `alpha` gegenprüfen.
- [ ] **Step 4:** ADR-Prüfung `scripts/check-architektur.sh` grün (jetzt auch `verlange`).
- [ ] **Step 5:** Plan abhaken, Push, PR gegen `alpha`:
  - Zunder-Zeilen LLH-2390 und LLH-2391.
  - Bilder: keine sichtbare Änderung; stattdessen den Ablauf als Testausgabe (Testnamen) im PR. Die Oberfläche folgt in LLH-2393.
