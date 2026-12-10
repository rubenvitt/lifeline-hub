# Threema-Empfangsbestätigungen über den Callback — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Threema-Callback des Gateways setzt einen Versand auf `zugestellt` und merkt „gelesen“.

**Architecture:** Öffentliche Route je Anbindung prüft die MAC mit dem API-Secret, entschlüsselt
mit dem privaten Schlüssel der Anbindung und dem gemerkten Schlüssel des Absenders, liest eine
Zustellbestätigung (`0x80`) und schreibt die passenden Versände fort. Unbekannt → 404, das Gateway
wiederholt.

**Tech Stack:** Rust/axum/sqlx (SQLite), `crypto_box`, `hmac`/`sha2`; React/TS im Frontend.

**Spec:** `docs/superpowers/specs/2026-12-10-mitzg8hv-threema-empfangsbestaetigung-design.md`
(freigegeben 10.12.2026, alle acht Entscheidungen ohne Anmerkung)

## Global Constraints

- Route `POST /api/integrations/{adapter_id}/threema-callback`; Body-Limit 32 KiB; ohne Sitzung.
- MAC: `HMAC-SHA256(from‖to‖messageId‖date‖nonce‖box, secret)` über die Formularwerte wie gesendet;
  Vergleich in konstanter Zeit (`Mac::verify_slice`); vor jedem Parsen/Entschlüsseln.
- Antworten: 404 Anbindung fehlt/keine Threema; 400 Felder/Hex/Entschlüsseln; 401 MAC oder `to`;
  404 Absender ohne gemerkten Schlüssel; 404 keine Nachrichten-ID passt; sonst 200.
- Zustellbestätigung: Typ `0x80`, Status `0x01` empfangen, `0x02` gelesen, danach n × 8 Byte IDs
  (Länge ≥ 9, `(len−1) % 8 == 0`); IDs als Hex klein. Padding: letztes Byte = Länge.
- Nie `from`, `box`, `nickname`, Secret oder Schlüssel in Log, Fehlertext oder Antwort.
- Keine Netzabfrage im Callback. Kein ETB-Eintrag. Nach Commit `live.publiziere_einsatz(…, LiveEvent::Ausgang)`.
- Wire neu: `read_at` am Versand (Typ-Codegen + beide generierten Dateien).
- Texte deutsch nach `frontend/AGENTS.md`; Bezeichner nach Wurzel-`AGENTS.md`.

## Review Focus

- Bestätigung kommt, bevor der Lauf `ausgang_teil` schreibt → 404, nichts geändert (Test Task 3).
- Bestätigung von ID A für Nachricht an ID B → keine Änderung, 404 (Test Task 2/3).
- Anbindung einer anderen Org mit gleicher Gateway-ID → MAC mit falschem Secret → 401 (Test Task 3).
- Doppelte Bestätigung / erst „gelesen“, dann „empfangen“ → kein Rückschritt, `zugestellt_at` bleibt (Test Task 2).
- Altbestand: Nachrichten-IDs in `ausgang_teil` großgeschrieben → Zuordnung trotzdem (Task 1 normalisiert neue, Task 2 vergleicht klein).

---

### Task 1: Krypto und Callback-Parsing; Bestätigungen nicht mehr abbestellen

**Files:**
- Create: `src/adapter/threema/callback.rs` (Modul in `src/adapter/threema.rs` eintragen)
- Modify: `src/adapter/threema/krypto.rs` (neu `entschluesseln`)
- Modify: `src/adapter/threema.rs` (`send_e2e`: Feld `noDeliveryReceipts` raus, Kommentar weg; ID getrimmt und `to_ascii_lowercase`)

**Interfaces — Produces:**
- `krypto::entschluesseln(nonce: &[u8; 24], box_: &[u8], von: &[u8; 32], an: &PrivaterSchluessel) -> Result<(u8, Vec<u8>), KryptoFehler>` — Typ und Nutzlast ohne Padding; leer/Padding 0/zu lang → `KryptoFehler::Verschluesseln`.
- `callback::Felder { from, to, message_id, date, nonce: [u8;24], box_: Vec<u8> }` und `callback::parse_formular(&HashMap<String,String>) -> Result<(Felder, roh: String /*MAC-Eingabe*/, mac: [u8;32]), ()>` — `from`/`to` 8 Zeichen, `messageId` 16 Hex, `date` Ziffern, `nonce` 48 Hex, `box` Hex ≤ 15624, `mac` 64 Hex.
- `callback::pruefe_mac(secret: &str, roh: &str, mac: &[u8; 32]) -> bool`.
- `callback::Bestaetigung { status: Status, ids: Vec<String> }`, `enum Status { Empfangen, Gelesen }`; `callback::parse_bestaetigung(typ: u8, nutzlast: &[u8]) -> Option<Bestaetigung>` — `None` für andere Typen, Status 3/4, falsche Länge.

- [ ] **Step 1: Tests (in `callback.rs`/`krypto.rs`)**: `rundreise_entschluesselt_was_verschluesseln_erzeugt` (Text „Hallo“ → `(0x01, b"Hallo")`); `kaputtes_padding_ist_fehler` (Padding 0, Padding > Länge); `mac_gilt_nur_mit_richtigem_secret` (selbst gerechnete HMAC über `"ECHOECHO*TESTGW1" + id + date + nonce + box`); `bestaetigung_mit_zwei_ids` (`[0x80]`, Nutzlast `[0x02, 1..=8, 9..=16]` → `Gelesen`, `["0102030405060708","090a0b0c0d0e0f10"]`); `bestaetigung_mit_falscher_laenge_ist_none` (Länge 0, 1, 10); `zustimmung_ist_none` (Status 3); `formular_mit_kaputtem_hex_ist_fehler`; `send_e2e_bestellt_bestaetigungen_nicht_mehr_ab` (bestehender Test `send_e2e_schickt_formular_ohne_klartext` prüft: kein `noDeliveryReceipts` im Body).
- [ ] **Step 2:** `cargo test --lib adapter::threema` → FAIL (fehlende Funktionen).
- [ ] **Step 3:** Implementieren wie unter Interfaces.
- [ ] **Step 4:** `cargo test --lib adapter::threema` → PASS.
- [ ] **Step 5:** Commit `feat(threema): Callback entschlüsseln und Zustellbestätigung lesen (LLH-2159)`.

### Task 2: Migration, Fortschreiben, Wire `read_at`

**Files:**
- Create: `migrations/0453_ausgang_gelesen.sql` (nächste freie Nummer, vorher `git fetch origin alpha` + `scripts/check-migrationen.sh`)
- Modify: `src/ausgang/repo.rs` (ZEILE/Spalten um `gelesen_at`; „Erneut senden“ leert `gelesen_at` neben `zugestellt_at`; neue Funktion), `src/ausgang/mod.rs` (`read_at`), `src/ausgang/zustand.rs` (Kommentar `Zugestellt`: Fax oder Threema per Callback)
- Generated: `frontend/src/api/types.generated.ts`, `frontend/src/api/openapi.json` (`scripts/check-typ-codegen.sh`)

Migration: `ALTER TABLE ausgang ADD COLUMN gelesen_at TEXT;` und
`CREATE INDEX idx_ausgang_teil_event_id ON ausgang_teil(event_id);`

**Interfaces — Produces:**
- `repo::save_bestaetigung_tx(conn: &mut SqliteConnection, org_id: i64, absender: &str, ids: &[String], gelesen: bool, at: DateTime<Utc>) -> Result<Vec<i64 /*einsatz_id je getroffenem Versand*/>, AppError>`; leer = keine ID passt. Treffer: `ausgang_teil.event_id IN (…)` (Vergleich `lower(event_id)`), `ausgang.org_id = org_id`, `kanal = 'threema'`, `adresse = absender`. Schreibt: `zustand='zugestellt', zugestellt_at=at` nur wo `zustand='uebergeben'`; bei `gelesen` zusätzlich `gelesen_at = COALESCE(gelesen_at, at)` wo `zustand IN ('uebergeben','zugestellt')` (nach dem Zustandswechsel). Getroffen zählt jeder passende Versand, auch ohne Änderung (idempotent → 200).

- [ ] **Step 1: Tests (`src/ausgang/tests.rs`)**: `bestaetigung_setzt_uebergeben_auf_zugestellt`; `gelesen_setzt_gelesen_at_und_zugestellt`; `empfangen_nach_gelesen_aendert_nichts` (`zugestellt_at`, `gelesen_at` bleiben); `fremder_absender_trifft_nichts` (leer); `fremde_org_trifft_nichts`; `wartet_und_fehlgeschlagen_bleiben` (Treffer, aber Zustand unverändert); `grossgeschriebene_event_id_wird_gefunden`; `erneut_senden_leert_gelesen_at`.
- [ ] **Step 2:** `cargo test --lib ausgang::tests` → FAIL.
- [ ] **Step 3:** Migration, Repo-Funktion, `read_at` (`delivered_at`-Kommentar um Threema ergänzen).
- [ ] **Step 4:** `cargo test --lib ausgang::tests` → PASS; `scripts/check-typ-codegen.sh` → generierte Dateien aktualisiert.
- [ ] **Step 5:** Commit `feat(ausgang): Threema-Bestätigung schreibt zugestellt und gelesen (LLH-2159)`.

### Task 3: Zugang für den Callback und die Route

**Files:**
- Modify: `src/adapter/lauf.rs` (neu `zugang_fuer_callback`), `src/adapter/repo.rs` (falls nötig `load_by_id`)
- Create: `src/routes/threema_callback.rs`; Modify: `src/routes/mod.rs`, `src/app.rs` (Route mit `DefaultBodyLimit::max(THREEMA_CALLBACK_BODY_MAX = 32 * 1024)`, neben `client-errors`; Zulassung wie dort, ggf. `zulassung::OHNE_ZULASSUNGSGRENZE` nach `tests/zulassung_guard.rs`)
- Modify: `scripts/api-routen-woerter.tsv` (`threema-callback	-`)
- Test: `tests/ausgang_threema_callback.rs` (in der Test-`main` eintragen wie `adapter_threema`)

**Interfaces:**
- Consumes: Task 1 `callback::*`, `krypto::entschluesseln`, `krypto::parse_privater_schluessel`; Task 2 `repo::save_bestaetigung_tx`; `repo::load_threema_schluessel`.
- Produces: `adapter::lauf::zugang_fuer_callback(pool: &SqlitePool, rahmen: &Rahmen, adapter_id: &str) -> Result<Option<(i64 /*org_id*/, Versandzugang)>, AppError>` — `None`, wenn es die Anbindung nicht gibt, ihre Art nicht `threema` ist oder `prepare` scheitert. Angehalten zählt nicht (Bestätigungen kommen trotzdem an).
- Handler `routes::threema_callback::receive(State, Path(adapter_id), Form<HashMap<String,String>>) -> StatusCode` mit dem Ablauf aus der Spec, Abschnitt 1; Schreiben über `write_retry!` in einer Transaktion; nach Commit je Einsatz `live.publiziere_einsatz(einsatz_id, LiveEvent::Ausgang)`. Abgelehnte Anfragen loggen nur gedrosselt ohne Werte (`log_drossel`).

- [ ] **Step 1: Tests (`tests/ausgang_threema_callback.rs`)** mit einem Testhelfer, der wie das Gateway ein Formular baut (Empfänger-Schlüssel gemerkt, Versand `uebergeben` mit `ausgang_teil.event_id`): `gueltige_bestaetigung_setzt_zugestellt` (200, Versandliste `state = zugestellt`); `lesebestaetigung_setzt_read_at`; `falsche_mac_ist_401_und_aendert_nichts`; `fremde_gateway_id_in_to_ist_401`; `anbindung_einer_anderen_org_ist_401` (zweite Org mit eigenem Secret, Callback an deren ID mit MAC des ersten); `unbekannte_anbindung_ist_404`; `absender_ohne_gemerkten_schluessel_ist_404`; `unbekannte_nachrichten_id_ist_404`; `textnachricht_ist_200_ohne_wirkung`; `fehlendes_feld_ist_400`; `zweimal_dieselbe_bestaetigung_ist_200`; `ohne_anmeldung_und_ohne_origin_erreichbar` (kein Cookie, kein Origin → nicht 403).
- [ ] **Step 2:** `cargo test --test <suite> threema_callback` → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests PASS; `scripts/check-api-routen.sh` grün; `cargo test --test <suite> zulassung` grün.
- [ ] **Step 5:** Commit `feat(threema): Callback des Gateways annehmen (LLH-2159)`.

### Task 4: Oberfläche

**Files:**
- Modify: `frontend/src/ausgang/Versandliste.tsx` (+ `.test.tsx`), `frontend/src/pages/einstellungen/AdapterAnsicht.tsx` (+ Test, falls vorhanden)

- Versandliste: bei `state === 'zugestellt'` und `read_at` → `zugestellt 14:34 · gelesen 14:36` (Uhrzeit über die vorhandene `uhrzeit`). Test: `zeigt gelesen mit Uhrzeit`.
- AdapterAnsicht, Art `threema`: Abschnitt „Callback-URL“ mit `${window.location.origin}/api/integrations/${adapter.id}/threema-callback`, Kopierknopf nach vorhandenem Muster im Paneel (sonst `navigator.clipboard.writeText`), Hinweis aus der Spec, Abschnitt 4; `data-lfh="adapter-threema-callback"`. Test: URL enthält die Adapter-ID.
- [ ] **Step 1:** Tests schreiben, `mise exec -- pnpm -C frontend vitest run src/ausgang src/pages/einstellungen` → FAIL.
- [ ] **Step 2:** Implementieren → PASS; Lint/Prettier.
- [ ] **Step 3:** Commit `feat(frontend): Threema gelesen und Callback-URL anzeigen (LLH-2159)`.

### Task 5: Regeln und Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0176-…md` (nächste freie Nummer prüfen, `status: vorgeschlagen`, präzisiert ADR-0112, `herleitung` = Spec)
- Modify: `src/AGENTS.md` („Ausgang an Menschen“: Ausnahme Geheimnis für `zugang_fuer_callback`; „Zugestellt erst nach Rückfrage“ um Threema per Callback; Fehlercode-/Status-Hinweis), `docs/architektur/06-laufzeitsicht.md`, `08-querschnittliche-konzepte.md`, `05-bausteinsicht.md` (Route/Modul), `docs/anwender/kapitel/anbindungen.md` (Callback eintragen), `docs/anwender/kapitel/lageberichte.md` (zugestellt/gelesen; ohne Callback bleibt übergeben)
- Altes Design-Doc LLH-2096 bleibt unverändert (Archiv).

- [ ] **Step 1:** Schreiben; `scripts/adr-fuer.sh src/routes/threema_callback.rs` nennt die neue ADR.
- [ ] **Step 2:** Doku-Wächter laut `docs/anwender/AGENTS.md` und `docs/architektur/AGENTS.md` grün.
- [ ] **Step 3:** Commit `docs: Threema-Bestätigungen in ADR, Regeln und Doku (LLH-2159)`.

### Task 6: Gate

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün (Abweichungen mit Grund im PR).
- [ ] Bilder: `verify` für Versandliste und Anbindung Threema.
