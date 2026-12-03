# Helfer-App eigenes Handy: Vermittlung Hub → führendes ELW — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Helfergerät meldet sich an seiner Heimat (Hub) für einen Einsatz an, den ein gekoppeltes ELW führt. Der Hub reicht Anmeldung, Ziel, „Ich bin raus“, Pause, Quittungen und Positionen im Abgleich an das ELW weiter. Das ELW entscheidet wie bei jeder Helfer-Kopplung, und der Hub schreibt das Ergebnis auf seine Kopplung. Aufträge des ELW erreichen die App über den Hub.

**Architecture:**
- Neues Modul `src/helfer/vermittlung/` mit den Teilen `ausgang` (Warteschlange am Hub), `abbildung` (Schlüssel übersetzen), `hub` (Seite des Hubs), `fern` (Seite des ELW) und `positionen` (Positionspuffer im Speicher).
- Transport sind additive Felder im `SpiegelPaket`, Muster LLH-2119 und `spiegel::nachtrag`. Der Hub antwortet mit Meldungen, das ELW quittiert sie in der nächsten Runde. Das ELW schickt je ferner Kopplung ihren Stand, der Hub quittiert ihn.
- Am ELW laufen fremde Handlungen (Ziel, Raus, Pause, Quittung, Position) durch die echten Helfer-Routen. Der Router-Aufruf trägt die Extension `FerneHelferSitzung`, Muster `spiegel::antrag::AntragAkteur`. Drossel, Vorrang, ETB und `status_folgt` gelten dadurch unverändert.

**Tech Stack:** Rust, axum, sqlx/SQLite. Tests in `tests/instanz_helfer_vermittlung.rs` (zwei echte Instanzen) und `tests/helfer_geraet.rs` (Bündel `buendel_kraefte`).

**Spec:** `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, Abschnitt „Vermittlung Hub → führendes ELW (Entscheidung 3)“, dazu „Server“ und „Dem Bauenden überlassen“ (freigegeben 02.12.2026). Zunder: LLH-2392, Eltern LLH-2313. Vorgänger: `docs/superpowers/plans/2026-12-02-qlpxej73-helfer-app-eigenes-handy-server.md` (LLH-2391).

## Global Constraints

- Branch `llh-2392-lokal`, kein Branch-Wechsel. Push und PR nur auf ausdrückliche Anweisung.
- Bauen und Testen:
  - Integrationstests nur mit `CARGO_BUILD_JOBS=2 cargo test --test <buendel> <filter>`.
  - Lib-Tests nur mit `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=false CARGO_BUILD_JOBS=1 cargo test --lib -- <filter>`.
  - Nie die ganze Suite, nie zwei Cargo-Läufe gleichzeitig.
- Migration **0417** (`migrations/0417_helfer_geraet_vermittlung.sql`, der Name fällt unter ADR-0153). Keine bestehende Migration anfassen, Prüfung `scripts/check-migrationen.sh`. Die Wörter `telefon` und `qualifikation` dürfen in der Migration nicht vorkommen, auch nicht im Kommentar (ADR-0153 `verbiete`).
- Kein neues ADR: ADR-0153 bekommt einen Nachtrag (Task 9).
- Protokoll: `PROTOKOLL` bleibt 6. Alle neuen Paketfelder haben `#[serde(default)]` und werden wie `nachtraege` nur gesendet, wenn sie nicht leer sind.
- Vermittelt wird nur über eine Standardkopplung, in der der Hub die erreichte Seite ist (`InstanzKopplungRichtung::WirdGemeldet`) und das ELW die Fähigkeit `helfer_vermittlung` meldet. Direktkopplung heißt `relay_unsupported`.
- Bezeichner nach `src/AGENTS.md`: Fachbegriffe deutsch, technische Verben englisch (`load_`, `check_`, `is_`). Statuscodes: 400 für ein einzelnes falsches Feld, 422 für eine unzulässige Kombination.
- Wire-Namen:
  - Paketfelder deutsch wie in der Spec, auch die Inhalte (`kennung`, `einsatz`, `art`, `daten`, `seit`, `lat`, `lon`, `genauigkeit`, `zeitpunkt`). Das Paket ist Server-zu-Server, deshalb nicht englisch wie die App-Felder.
  - App- und Web-Felder englisch: `relay_supported`, `relayed`, `reachable`, `relayed_by`, `last_end_reason`, Grund `lead_changed`, Grund `relay_backlog`.
- **Datenschutz:**
  - Kein `tracing`-Aufruf und kein Fehlertext trägt Name, Telefon, Qualifikationen, Koordinaten oder `daten`. Erlaubt sind IDs, `art` und Anzahlen.
  - Positionen liegen am Hub nur im Speicher. Kein SQL-Schreiben in `positionen.rs`.
  - Profil und Positionen gehen nur über die Instanzkopplung, die in `vermittelt_an` steht.
- Grenzen (Konstanten in `src/helfer/vermittlung/mod.rs`):

  | Konstante | Wert | Wofür |
  | --- | --- | --- |
  | `HELFER_MELDUNGEN_MAX` | 200 | Meldungen je Antwort |
  | `HELFER_MELDUNGEN_BYTES_MAX` | 64 KiB | Meldungen je Antwort, älteste zuerst, Stopp an der ersten, die nicht passt |
  | `HELFER_DATEN_BYTES_MAX` | 16 KiB | `daten` einer Meldung oder eines Entscheids (JSON) |
  | `HELFER_ENTSCHEIDE_MAX` | 100 | Entscheide je Anfrage |
  | `HELFER_QUITTUNGEN_MAX` | 200 | Meldungs- bzw. Entscheid-Quittungen je Paket |
  | `HELFER_POSITIONEN_MAX` | 200 | gewünschte bzw. gelieferte Positionen je Paket |
  | `HELFER_ANFRAGE_BYTES_MAX` | 32 KiB | alle Helferfelder der ELW-Anfrage zusammen |
  | `HELFER_ANTWORT_BYTES_MAX` | 96 KiB | alle Helferfelder der Hub-Antwort zusammen |
  | `AUSGANG_JE_EINSATZ_MAX` | 500 | offene Meldungen je Einsatz am Hub |
  | `AUSGANG_ALTER_MAX` | 24 h | danach löscht der Takt die Meldung |
  | `POSITION_ALTER_MAX` | 120 s | danach verfällt eine gepufferte Position |
  | `KENNUNG_BYTES_MAX` | 36 | `ferne_kennung` (UUID v4, Bindestrich-Form) |

- Fehlercodes neu (Feld `reason` wie `GRUND_VERMITTLUNG_FEHLT`):

  | Status | `reason` | Wann |
  | --- | --- | --- |
  | 409 | `relay_unsupported` | bleibt: Spiegel ohne Fähigkeit oder nicht über Standardkopplung |
  | 503 | `relay_backlog` | `join`, Ziel, Pause oder Quittung, wenn `AUSGANG_JE_EINSATZ_MAX` erreicht ist |

  „Ich bin raus“ und Abmelden werden immer angenommen und eingereiht, auch über der Grenze.
- Die Oberfläche (Zusatz „über <Hub>“, Satz zur Erreichbarkeit, „Anmeldung nur vor Ort per QR“) ist LLH-2393. Hier nur die Felder, die sie braucht. Frontend nur so weit, wie `pnpm typecheck` nach der Codegen verlangt.

## Entscheidungen zu offenen Punkten

Diese Punkte lässt die Spec offen oder sie passen nicht zum Code. Mit ★ markierte Punkte weichen vom Wortlaut der freigegebenen Spec ab und gehen vor der Umsetzung an Ruben.

1. ★ **Ferne Kopplung mit Stellvertreter-Konto statt ohne `benutzer_id`.** `geraet_kopplung.benutzer_id` und `erstellt_von` sind `NOT NULL`. ETB, Entlassen und `status_folgt` brauchen einen Akteur, und viele Abfragen verbinden über `benutzer_id`. Das ELW legt deshalb je ferner Kopplung ein Gerätekonto über `geraetekonto_anlegen` an. Es bekommt nie eine Sitzung und nie einen Code. `erstellt_von` ist das Konto selbst. Einen Tabellenumbau gibt es nicht.
2. ★ **Keine Ausnahme in `widerrufe_am_spiegel`.** Die Spec nimmt an, dass jedes Übernehmen alle Kopplungen widerruft. Im Code geschieht das nur bei Abschluss, Wiedereröffnung und verpasstem Abschluss (`uebernehmen::beende_zugaenge`). Dort ist der Einsatz vorbei, also enden auch die vermittelten Kopplungen. Am Hub wird dafür keine Meldung eingereiht, weil das ELW seine fernen Kopplungen beim Abschluss selbst beendet.
3. ★ **Entscheide als Stand statt als Ereignis.** Das ELW schickt je ferner Kopplung ihren aktuellen Stand, sobald er sich vom zuletzt quittierten unterscheidet. `art` ist aus dem Unterschied abgeleitet und nur informativ. Der Hub quittiert im neuen Feld `helfer_entscheid_quittungen: [kennung]`, das die Spec nicht nennt. So braucht das ELW weder Warteschlange noch Auslöser in Bestätigen, Ablehnen, Entfernen und Verlängern.
4. ★ **Grenze der Warteschlange: 503 `relay_backlog`.** Je Einsatz stehen höchstens 500 Meldungen offen; sind es 500, nimmt der Hub `join`, Ziel, Pause und Quittung nicht an. Meldungen älter als 24 h löscht er ohne Zustellung, außer `raus` und `abgemeldet` (Fixwelle I3): Nur eine unbestätigte Kopplung hat ein ELW, das 24 h fehlt, über die 2‑h‑Frist ohnehin verloren; eine bestätigte läuft dort bis zu 72 h, und ohne die Meldung bliebe eine entlassene Kraft aktiv. Meldet das ELW eine am Hub beendete Kopplung als laufend und steht für sie nichts im Ausgang, reiht der Hub `abgemeldet` neu ein.
5. ★ **Grund „Führung gewechselt“ über die Geräteschlüssel-Route.** Nach dem Ende ist die Kopplungssitzung weg, `GET /api/devices/me` antwortet 401. Die App liest den Grund deshalb aus `GET /api/helper-devices/me` als `last_end_reason` (`lead_changed`, gespeichert in `geraet_kopplung.ende_grund`).
6. **Nur `join` wird vermittelt.** Einsatz-QR gibt es am Spiegel nicht (`helfer_einladung` wird nicht gespiegelt). Das bestätigt die Spec.
7. **Meldungen tragen eine `id`.** Die Spec nennt `helfer_meldung_quittungen: [ids]`, aber keine ID in der Meldung. Die Meldung trägt deshalb `id` = `helfer_vermittlung_ausgang.id`. Das ELW merkt sich je ferner Kopplung die höchste verarbeitete ID (`vermittlung_meldung_bis`) und verwirft Wiederholungen. Unbekannte Kennung oder `art` wird quittiert und verworfen.
8. **Führungswechsel am Hub.** Der Hub durchläuft nie `werde_spiegel`. Er beendet seine vermittelten Kopplungen in `fuehrung::richte_aus`, wenn er selbst Führer wird (`werde_fuehrer`) oder wenn der Spiegel sich an ein anderes ELW hängt. Am ELW beendet `werde_spiegel` die fernen Kopplungen über `beende_alle_im_einsatz`. Beide setzen `ende_grund = 'lead_changed'`.
9. **Aufträge an der Grenze zum Merker.** Am Spiegel setzt der Hub `helfer_gesendet` nicht. Die Spalte ist zwar lokal, aber der Schutz-Auslöser sperrt das UPDATE, und nur das Übernehmen darf den Merker setzen. Der Hub sendet deshalb nur an die vermittelten Kopplungen, deren Ziel eine neu eingefügte Empfängerzeile trifft. Neu eingefügt heißt: Diese Übernahme hat die Zeile erst angelegt. Doppelte Zustellung ist damit ausgeschlossen.
10. **Fremd ist fremd.** Das ELW legt keine ferne Kopplung an, wenn der Einsatz nicht von ihm geführt wird oder nicht `aktiv` ist. Die Meldung wird dann quittiert und verworfen, das Gerät läuft am Hub in die 2‑h‑Frist. Ist die Selbstanmeldung am ELW aus, legt das ELW die ferne Kopplung gleich als `abgelehnt` an. Der Stand meldet das dem Hub.

## Review Focus

1. **Ortung der Organisation am Hub abschalten, während ein Spiegel läuft:** `position::personen_der_org_loeschen` löscht heute auch im Spiegel, der Schutz-Auslöser antwortet 409, und der Schalter scheitert. Erwartet: Der Schalter wirkt, der Spiegel bleibt unberührt, der nächste Abgleich läuft. Test in Task 6.
2. **Ortungsgerät wechselt in einem Paket zwischen zwei Helfern desselben Ziels:** Die eindeutigen Indizes `ux_helfer_ortung_*` dürfen am Hub nicht verletzt werden. Erwartet: Beide Entscheide werden quittiert, B trägt die Ortung. Test in Task 5.
3. **Antwort des Abgleichs geht verloren, Meldung oder Entscheid kommt doppelt:** Erwartet: genau eine ferne Kopplung, eine Entlassung, ein ETB-Eintrag. Tests in Task 4 und Task 5.
4. **Verweis noch nicht übersetzbar** (Ziel oder Auftrag am Gegenüber noch nicht gespiegelt): Erwartet: keine Quittung, nichts geändert, beim nächsten Abgleich wirksam. Nie ein falsches Ziel. Tests in Task 5 und Task 7.
5. **ELW ohne Fähigkeit, älteres ELW oder ELW lange weg:** Ohne Fähigkeit antwortet `join` mit 409 `relay_unsupported`. Mit Fähigkeit, aber stumm: `reachable:false`, bei 500 offenen Meldungen 503 `relay_backlog`, „Ich bin raus“ geht immer. Test in Task 3.

## Dateien

- Create:
  - `migrations/0417_helfer_geraet_vermittlung.sql`
  - `src/helfer/vermittlung/mod.rs` (Wire-Typen, Konstanten, Test-Schalter)
  - `src/helfer/vermittlung/ausgang.rs`, `src/helfer/vermittlung/abbildung.rs`, `src/helfer/vermittlung/hub.rs`, `src/helfer/vermittlung/fern.rs`, `src/helfer/vermittlung/positionen.rs`
  - `tests/instanz_helfer_vermittlung.rs`, registriert in `Cargo.toml` als eigenes Programm:
    ```toml
    [[test]]
    name = "instanz_helfer_vermittlung"
    path = "tests/instanz_helfer_vermittlung.rs"
    ```
    Der Eintrag steht zwischen `instanz_fuehrung_live` und `instanz_hinweise`. Der Kopf ist `mod common; mod instanz_hilfen;`. Die Datei ist eigenständig, weil sie `instanz_hilfen` nutzt (`NUR_EIGENSTAENDIG`) und prozessweite Schalter setzt. Die Tests laufen nacheinander unter `static NACHEINANDER: tokio::sync::Mutex<()>`.
- Modify:
  - `src/instanz/melden.rs`, `src/instanz/repo.rs`
  - `src/instanz/spiegel/paket.rs`, `abgleich.rs`, `uebernehmen.rs`, `fuehrung.rs`, `art.rs`
  - `src/geraet/repo.rs`, `src/geraet/ablauf.rs`
  - `src/helfer/mod.rs`, `anmeldung.rs`, `ende.rs`, `geraet.rs`, `pager.rs`, `position.rs`
  - `src/routes/helfer.rs`, `src/routes/helfer_geraet.rs`
  - `src/einsatz/schwaerzung_registry.rs`
  - `tests/helfer_geraet.rs` (läuft im Bündel `buendel_kraefte`, schon registriert)
  - ADR-0153, `src/AGENTS.md`, erzeugte Typen

---

### Task 1: Schema und Fähigkeit `helfer_vermittlung`

**Files:**
- Create: `migrations/0417_helfer_geraet_vermittlung.sql`, `src/helfer/vermittlung/mod.rs` (nur Schalter und `pub mod`), `tests/instanz_helfer_vermittlung.rs` plus Cargo-Eintrag (oben)
- Modify: `src/helfer/mod.rs` (`pub mod vermittlung;`), `src/instanz/melden.rs`, `src/instanz/repo.rs` (`KopplungZeile`, `KOPPLUNG_SPALTEN`), `src/einsatz/schwaerzung_registry.rs`, `src/instanz/spiegel/art.rs` (`AUSGENOMMEN`)

**Interfaces:**
- Produces:
  - Migration 0417:
    - `instanz_kopplung.gegenueber_helfer_vermittlung INTEGER NOT NULL DEFAULT 0 CHECK (… IN (0,1))`
    - `geraet_kopplung` bekommt neue Spalten:
      - `vermittelt_an INTEGER REFERENCES instanz_kopplung(id) ON DELETE SET NULL` (am Hub)
      - `instanz_kopplung_id INTEGER REFERENCES instanz_kopplung(id) ON DELETE SET NULL` (am ELW, ferne Kopplung)
      - `ferne_kennung TEXT`
      - `vermittlung_meldung_bis INTEGER NOT NULL DEFAULT 0`
      - `vermittlung_quittiert TEXT` (JSON des zuletzt quittierten Stands)
      - `ende_grund TEXT CHECK (ende_grund IS NULL OR ende_grund IN ('lead_changed'))`
    - Indizes:
      - `UNIQUE INDEX ux_geraet_kopplung_ferne ON geraet_kopplung(instanz_kopplung_id, ferne_kennung) WHERE instanz_kopplung_id IS NOT NULL`
      - `UNIQUE INDEX ux_geraet_kopplung_vermittelt ON geraet_kopplung(ferne_kennung) WHERE vermittelt_an IS NOT NULL`
    - Neue Tabelle `helfer_vermittlung_ausgang`:
      - Spalten:
        - `id INTEGER PRIMARY KEY AUTOINCREMENT`
        - `instanz_kopplung_id INTEGER NOT NULL REFERENCES instanz_kopplung(id) ON DELETE CASCADE`
        - `einsatz_id INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE`
        - `kopplung_id INTEGER NOT NULL`
        - `ferne_kennung TEXT NOT NULL`
        - `art TEXT NOT NULL CHECK (art IN ('angemeldet','ziel_geaendert','abgemeldet','raus','pausiert','fortgesetzt','quittung'))`
        - `daten TEXT NOT NULL`
        - `erstellt_at TEXT NOT NULL DEFAULT (datetime('now'))`
      - Indizes `(instanz_kopplung_id, id)` und `(einsatz_id)`.
  - `MeldenAnfrage.helfer_vermittlung: bool` mit `#[serde(default)]`, gesetzt aus `helfer_vermittlung_melden()`.
  - `pub fn helfer_vermittlung_fuer_tests(an: bool)` in `src/helfer/vermittlung/mod.rs` (prozessweit, `AtomicBool`, Standard an) und `pub fn is_aktiv() -> bool`. Aus heißt: Das ELW verhält sich wie eine ältere Version. Es meldet die Fähigkeit nicht, verarbeitet keine Helferfelder und quittiert nichts.
  - `repo::save_helfer_vermittlung(conn, kopplung_id: i64, an: bool) -> Result<(), AppError>`, Muster `save_rolle_mitarbeit`. `KopplungZeile.gegenueber_helfer_vermittlung: bool`.
  - Registry:
    - `geraet_kopplung`: `vermittelt_an` und `instanz_kopplung_id` als `G_FK`; `ferne_kennung` behalten (Zufall, kein Personenbezug); `vermittlung_quittiert` mit `NullSetzen`; `vermittlung_meldung_bis` als `G_ZAEHLER`; `ende_grund` als `G_ENUM`.
    - `helfer_vermittlung_ausgang` scoped über `einsatz_id` (`Z_EINSATZ`); `daten` mit `Platzhalter` `'{}'`; `art` als `G_ENUM`; Zeiten als `G_ZEIT`.
    - In `art.rs` steht die Tabelle unter `AUSGENOMMEN` (nie gespiegelt).

- [ ] **Step 1: Failing test** `faehigkeit_kommt_am_hub_an` in `tests/instanz_helfer_vermittlung.rs`. Ablauf mit `gekoppelt()` und `melden(elw)`:
  - Am Hub gilt `SELECT gegenueber_helfer_vermittlung FROM instanz_kopplung` = 1.
  - Mit `helfer_vermittlung_fuer_tests(false)` und erneutem Melden ist der Wert 0.
  - Am Ende den Schalter wieder auf `true`.
- [ ] **Step 2:** `CARGO_BUILD_JOBS=2 cargo test --test instanz_helfer_vermittlung faehigkeit` → FAIL (Spalte fehlt).
- [ ] **Step 3:** Migration, Fähigkeit und Registry umsetzen. Gespeichert wird in `handle_melden` neben `save_rolle_mitarbeit`.
- [ ] **Step 4:** Grün:
  - der Test aus Step 1
  - `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=false CARGO_BUILD_JOBS=1 cargo test --lib -- schwaerzung_registry` (`jede_einsatz_scoped_spalte_ist_klassifiziert`, `entdeckte_tabellen_gleich_registry_tabellen`)
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_plattform testprogramme_guard`
  - `scripts/check-migrationen.sh`
- [ ] **Step 5: Commit** `feat(helfer): Schema und Fähigkeit der Vermittlung (LLH-2392)`.

### Task 2: Paketfelder, Ausgang mit Quittung, Verdrahtung im Abgleich

**Files:**
- Create: `src/helfer/vermittlung/ausgang.rs`
- Modify: `src/helfer/vermittlung/mod.rs`, `src/instanz/spiegel/paket.rs`, `src/instanz/spiegel/abgleich.rs` (beide vollständigen `SpiegelPaket`-Literale bekommen die neuen Felder), `src/geraet/ablauf.rs`, `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: Schema aus Task 1, `fern::passt` aus `src/ortung/fern.rs` (Byte-Budget).
- Produces:
  - In `vermittlung/mod.rs`:
    - `pub enum MeldungArt { Angemeldet, ZielGeaendert, Abgemeldet, Raus, Pausiert, Fortgesetzt, Quittung }`, serde `snake_case`.
    - `pub struct HelferMeldung { pub id: i64, pub kennung: String, pub einsatz: String /* einsatz.kennung */, pub art: MeldungArt, pub daten: serde_json::Value, pub seit: String }`.
    - `pub struct HelferEntscheid { pub kennung: String, pub art: String, pub daten: serde_json::Value }`.
    - `pub struct HelferPosition { pub kennung: String, pub lat: f64, pub lon: f64, pub genauigkeit: Option<f64>, pub zeitpunkt: String }`.
    - die Konstanten aus „Global Constraints“.
  - In `SpiegelPaket`, jeweils mit `#[serde(default, skip_serializing_if = "Vec::is_empty")]`:
    - von der Hub-Antwort genutzt: `helfer_meldungen: Vec<HelferMeldung>`, `helfer_entscheid_quittungen: Vec<String>`, `helfer_positionen: Vec<HelferPosition>`
    - von der ELW-Anfrage genutzt: `helfer_meldung_quittungen: Vec<i64>`, `helfer_entscheide: Vec<HelferEntscheid>`, `helfer_positionen_gewuenscht: Vec<String>`
  - `SpiegelPaket::check()` prüft Anzahlen, `KENNUNG_BYTES_MAX` und `HELFER_DATEN_BYTES_MAX`. Bei Positionen prüft es `lat` in −90…90, `lon` in −180…180 und dass `genauigkeit` endlich und ≥ 0 ist. Der Fehler hat die Form der bestehenden Feldprüfungen.
  - `ausgang.rs`:
    - `pub async fn einreihen(conn: &mut SqliteConnection, kopplung_id: i64, art: MeldungArt, daten: serde_json::Value) -> Result<(), AppError>`: liest `vermittelt_an`, `einsatz_id` und `ferne_kennung` der Kopplung; nichts tun, wenn `vermittelt_an` NULL ist.
    - `pub async fn check_platz(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<(), AppError>`: 503 `relay_backlog` ab `AUSGANG_JE_EINSATZ_MAX`.
    - `pub async fn list_offene(pool: &SqlitePool, instanz_kopplung_id: i64, rest: usize) -> Result<Vec<HelferMeldung>, AppError>`: aufsteigend nach `id`, höchstens `HELFER_MELDUNGEN_MAX`, Budget `min(rest, HELFER_MELDUNGEN_BYTES_MAX)`, Stopp an der ersten Meldung, die nicht passt.
    - `pub async fn delete_quittiert(pool: &SqlitePool, instanz_kopplung_id: i64, ids: &[i64]) -> Result<u64, AppError>`, nur Zeilen dieser Instanzkopplung.
    - `pub async fn delete_fuer_kopplung(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<(), AppError>`
    - `pub async fn delete_veraltet(pool: &SqlitePool) -> Result<u64, AppError>`: älter als `AUSGANG_ALTER_MAX`.
  - Verdrahtung:
    - **Hub** in `handle_abgleich`, nach dem Übernehmen: `delete_quittiert(anfrage.helfer_meldung_quittungen)`. Nach dem Commit füllt `list_offene` das Feld `helfer_meldungen` mit dem Rest `SPIEGEL_MAX.saturating_sub(belegt)`, wie die `tracking_*`-Felder. Nur wenn `kopplung.gegenueber_helfer_vermittlung` gesetzt ist.
    - **ELW** in `abgleich_einmal`: `fern::verarbeite_meldungen(pool, router, &kopplung, &antwort.helfer_meldungen) -> Result<Vec<i64>, AppError>` (Task 4 füllt die Funktion; hier quittiert sie jede Meldung und verwirft sie). Die Quittungen gehen in der nächsten Runde als `helfer_meldung_quittungen` mit. Gibt es welche, setzt das ELW `weiter = true`. Steht `is_aktiv()` auf aus, bleibt alles leer.
    - `geraet::ablauf::takt` ruft `ausgang::delete_veraltet` auf.

- [ ] **Step 1: Failing tests**
  - Lib, in `paket.rs`:
    - `helferfelder_haben_grenzen`: 201 Meldungen, Kennung mit 37 Byte, `daten` über 16 KiB und `lat` 91 sind jeweils ein Fehler aus `check()`.
    - `helferfelder_passen_in_die_reserve`: `NACHTRAEGE_BYTES_MAX + HINWEISE_BYTES_MAX + HELFER_ANTWORT_BYTES_MAX <= RESERVE * 7 / 8` und `NACHTRAEGE_BYTES_MAX + HINWEISE_BYTES_MAX + HELFER_ANFRAGE_BYTES_MAX <= RESERVE * 3 / 4`.
    - `altes_paket_ohne_helferfelder_liest_sich`: JSON ohne die Felder ergibt leere Vektoren. Ein leeres Feld wird nicht serialisiert.
  - Lib, in `ausgang.rs`: `liste_haelt_budget_und_reihenfolge` (drei Meldungen, Budget für zwei, die ersten zwei kommen), `quittung_loescht_nur_eigene_kopplung`, `platz_ist_bei_500_voll` (503, `reason == "relay_backlog"`).
  - Integration `meldung_wird_zugestellt_und_quittiert`:
    - am Hub per `exec` eine Ausgangszeile (`abgemeldet`, unbekannte Kennung) zur Kopplung des ELW an einem gespiegelten Einsatz anlegen;
    - `takt::durchlauf(&elw.pool, Some(&elw.app), true)`;
    - danach ist die Zeile am Hub weg.
  - Integration `aelteres_elw_quittiert_nicht`: Schalter aus, durchlaufen, die Zeile steht noch.
- [ ] **Step 2:** FAIL:
  - `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=false CARGO_BUILD_JOBS=1 cargo test --lib -- helferfelder ausgang::`
  - danach `CARGO_BUILD_JOBS=2 cargo test --test instanz_helfer_vermittlung meldung_ aelteres_`
- [ ] **Step 3:** Umsetzen nach Interfaces.
- [ ] **Step 4:** Dieselben Befehle grün. Dazu `CARGO_BUILD_JOBS=2 cargo test --test instanz_mitarbeit_nachtrag` (Paket-Nachbar).
- [ ] **Step 5: Commit** `feat(helfer): Paketfelder und Ausgang der Vermittlung (LLH-2392)`.

### Task 3: Vermittelte Kopplung am Hub

**Files:**
- Create: `src/helfer/vermittlung/abbildung.rs`, `src/helfer/vermittlung/hub.rs`
- Modify: `src/helfer/geraet.rs`, `src/routes/helfer_geraet.rs` (`beitreten`), `src/routes/helfer.rs` (`ziel_aendern`, `abmelden_kopplung_tx`, `raus`, Abmelden durch das Gerät), `src/helfer/anmeldung.rs` (`HelferZustand`, `zustand()`), `src/geraet/repo.rs`, `tests/helfer_geraet.rs`, `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `ausgang::einreihen`, `ausgang::check_platz`, `anmeldung::anlegen_tx`, `spiegel::abbildung::einsatz_lokal`.
- Produces:
  - In `abbildung.rs`, Muster `nachtrag::schluessel_lokal`:
    - `pub struct Verweis { pub tabelle: String, pub schluessel: String, #[serde(default)] pub gegen: Option<String> }`. `schluessel` ist der Schlüssel beim Absender, `gegen` der beim Empfänger, falls die Zeile von dort stammt (`spiegel_herkunft`).
    - `pub async fn nach_aussen(conn, einsatz_id: i64, tabelle: &str, id: i64) -> Result<Verweis, AppError>`
    - `pub async fn nach_innen(conn, einsatz_id: i64, v: &Verweis) -> Result<Option<i64>, AppError>`
    - Erlaubte Tabellen: `einheit`, `fahrzeug`, `person`, `auftrag`, `auftrag_empfaenger`. Alles andere ist ein Fehler 400 im Paket.
  - In `hub.rs`:
    - `pub async fn is_vermittelbar(conn, einsatz_id: i64) -> Result<Option<InstanzKopplungId>, AppError>`. Liefert die Kopplung, wenn alles zutrifft:
      - Der Einsatz ist ein Spiegel.
      - Seine `kopplung_org_id` gehört zu einer Standardkopplung mit Richtung `WirdGemeldet`.
      - `gegenueber_helfer_vermittlung = 1`.
    - `pub fn angemeldet_daten(…) -> serde_json::Value` mit `{name, qualifikationen, telefon, ziel: Option<Verweis>, ortung_gewuenscht, person_gewuenscht, laeuft_ab_at}`
  - `HelferGeraetEinsatz.relay_supported: bool`: bei einem lokalen Einsatz `true`, beim Spiegel aus `is_vermittelbar`. `relayed` und `reachable` bleiben wie in LLH-2391.
  - `HelferZustand` bekommt neue Felder:
    - `relayed: bool`
    - `reachable: bool`: `instanz_kopplung.zuletzt_gesehen_at` ist jünger als `ERREICHBAR_SEKUNDEN`; immer `true`, wenn nicht vermittelt.
  - `beitreten` am Spiegel:
    - Nicht vermittelbar heißt 409 `relay_unsupported` wie bisher.
    - Sonst `check_platz`, dann `anlegen_tx` mit `vermittelt_an` und `ferne_kennung = Uuid::new_v4()`, dann `einreihen(Angemeldet, angemeldet_daten)`, alles in einer Transaktion.
    - Ziel-IDs sind die des Spiegels.
  - Vermittelte Kopplung in den Routen:
    - `ziel_aendern`: `check_platz`, dann lokal ändern und `ZielGeaendert` mit `{ziel: Verweis}` einreihen.
    - `abmelden_kopplung_tx`:
      - kein ETB, kein Entlassen;
      - Kopplung lokal beenden wie bisher;
      - eingereiht wird `Raus`, wenn die Kopplung `aktiv` war, sonst `Abgemeldet`;
      - gilt auch für das Beenden einer alten Kopplung beim neuen `join`.

- [ ] **Step 1: Failing tests**
  - `tests/helfer_geraet.rs` (Bündel `buendel_kraefte`), Einzelinstanz mit Spiegel-Einsatz und `gegenueber_helfer_vermittlung` per `exec` (Spiegel-Aufbau wie im bestehenden `join_am_spiegel_409_relay_unsupported`):
    - `join_am_spiegel_mit_faehigkeit_legt_vermittelte_kopplung_an`:
      - 201;
      - `geraet_kopplung.vermittelt_an` gesetzt, `ferne_kennung` hat 36 Zeichen;
      - eine Ausgangszeile `angemeldet`, deren `daten` den Namen tragen;
      - `GET /api/devices/me` hat `relayed == true`.
    - `liste_nennt_relay_supported`: Mit Fähigkeit ist das Feld `true`, ohne `false`. Ein lokaler Einsatz hat `true`.
    - `vermittelt_raus_ohne_etb_mit_meldung`: Zustand `aktiv` per `exec` setzen, `leave` → 204, kein neuer ETB-Eintrag, Ausgang hat `raus`.
    - `vermittelt_abmelden_unbestaetigt_meldet_abgemeldet`
    - `ziel_aendern_vermittelt_meldet_ziel` (`daten.ziel.tabelle == "einheit"`)
    - `volle_warteschlange_503_raus_geht_immer` (Review Focus 5): 500 Ausgangszeilen per `exec`:
      - `join` gibt 503 mit `reason == "relay_backlog"`;
      - `leave` einer bestehenden Kopplung gibt 204 und reiht ein.
    - `stummes_elw_ist_nicht_erreichbar`: `zuletzt_gesehen_at` 4 min alt, `reachable == false` in Liste und Zustand.
    - Der bestehende `join_am_spiegel_409_relay_unsupported` bleibt unverändert grün (ohne Fähigkeit).
  - `tests/instanz_helfer_vermittlung.rs`, `join_am_hub_braucht_die_faehigkeit` mit zwei Instanzen:
    - Hilfsfunktion `async fn helfergeraet(hub: &Instanz) -> String`: Org-QR, Antrag, Freischalten, gibt den Schlüssel zurück.
    - Mit Schalter aus → 409. Mit Schalter an und erneutem Melden → 201.
- [ ] **Step 2:** `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer_geraet::` → FAIL.
- [ ] **Step 3:** Umsetzen nach Interfaces.
- [ ] **Step 4:** Grün:
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer`
  - `CARGO_BUILD_JOBS=2 cargo test --test instanz_helfer_vermittlung join_`
  - `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=false CARGO_BUILD_JOBS=1 cargo test --lib -- abbildung`
- [ ] **Step 5: Commit** `feat(helfer): vermittelte Helfer-Kopplung am Hub (LLH-2392)`.

### Task 4: Ferne Helfer-Kopplung am ELW

**Files:**
- Create: `src/helfer/vermittlung/fern.rs`
- Modify: `src/routes/helfer.rs` (`HelferSitzung` liest `FerneHelferSitzung`), `src/geraet/repo.rs`, `src/helfer/mod.rs` (`HelferAnzeige`, Liste), `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `HelferMeldung`, `Verweis`/`nach_innen`, `geraetekonto_anlegen`, `kontext_wenn_gueltig`, `abmelden_kopplung_tx`.
- Produces:
  - `#[derive(Clone)] pub struct FerneHelferSitzung { pub kopplung_id: i64 }`. Die Extension setzt nur Code im Prozess (wie `AntragAkteur`). `HelferSitzung` prüft sie vor `CurrentUser` und lädt den Kontext über `kontext_wenn_gueltig`.
  - `pub async fn anlegen_ferne(conn, n: NeueFerneKopplung) -> Result<i64, AppError>` in `geraet::repo`:
    - `NeueFerneKopplung { einsatz_id, instanz_kopplung_id, ferne_kennung, anzeigename, qualifikationen, telefon, ziel: Option<(HelferZielSpalte, i64)>, ortung_gewuenscht, person_gewuenscht, laeuft_ab_at, abgelehnt: bool }`
    - legt ein Stellvertreter-Gerätekonto an (Entscheidung 1);
    - keine Sitzung, kein Code; `erstellt_von` = das Konto selbst.
  - `pub async fn verarbeite_meldungen(pool: &SqlitePool, router: Option<&Router>, kopplung: &KopplungZeile, meldungen: &[HelferMeldung]) -> Result<Vec<i64>, AppError>`:
    - Wiederholung, also `id <= vermittlung_meldung_bis`: quittieren, sonst nichts.
    - `angemeldet`:
      - Einsatz über `einsatz.kennung`. Er muss von hier geführt werden und `aktiv` sein, sonst quittieren und verwerfen (Entscheidung 10).
      - Gibt es `(instanz_kopplung_id, ferne_kennung)` schon, nur quittieren.
      - Ist die Selbstanmeldung aus, mit `abgelehnt: true` anlegen.
    - `abgemeldet`: `abmelden_kopplung_tx` direkt, still (ohne ETB, wenn unbestätigt).
    - `ziel_geaendert`, `raus`, `pausiert`/`fortgesetzt`, `quittung`:
      - Router-Aufruf der Route aus `geraet::HELFER` mit `FerneHelferSitzung`;
      - bei `router == None` keine Quittung (später erneut);
      - die Bodies baut `fern.rs` nach den bestehenden Request-Typen.
      - Antwort 2xx oder 4xx: quittieren und `vermittlung_meldung_bis` setzen. Ein 4xx ist fachlich abgelehnt, ein erneuter Versuch hilft nicht; geloggt wird nur Status und `art`.
      - Antwort 5xx: keine Quittung.
    - Unbekannte Kennung: quittieren und verwerfen.
  - `HelferAnzeige.relayed_by: Option<String>` = `instanz_kopplung.gegenueber_name` bei fernen Kopplungen. `via_device` ist bei ihnen `true`.

- [ ] **Step 1: Failing tests** in `tests/instanz_helfer_vermittlung.rs`:
  - `anmeldung_am_hub_wartet_am_elw`:
    - `join` am Hub, dann zwei Durchläufe;
    - die Helferliste am ELW (Route von `routes::helfer::uebersicht`) zeigt einen Wartenden mit `relayed_by` = Name des Hubs, Name aus dem Profil und Ziel = Einheit des ELW;
    - der Ausgang am Hub ist leer.
  - `doppelte_meldung_legt_nicht_doppelt_an` (Review Focus 3): `fern::verarbeite_meldungen` zweimal mit denselben Meldungen aufrufen. Ergebnis: eine ferne Kopplung, beide Aufrufe quittieren die ID.
  - `ziel_am_hub_aendert_ziel_am_elw`
  - `abmelden_unbestaetigt_beendet_ferne_ohne_etb`
  - `geschlossene_selbstanmeldung_am_elw_legt_abgelehnt_an`
  - `fremder_einsatz_wird_verworfen`: Meldung mit unbekannter Einsatz-Kennung → quittiert, keine Kopplung.
  - `ferne_sitzung_kommt_nicht_von_aussen`: HTTP-Aufruf einer Helfer-Route ohne Cookie → 401. Die Extension lässt sich von außen nicht setzen.
- [ ] **Step 2:** `CARGO_BUILD_JOBS=2 cargo test --test instanz_helfer_vermittlung` mit den Filtern der neuen Tests → FAIL.
- [ ] **Step 3:** Umsetzen nach Interfaces.
- [ ] **Step 4:** Grün, dazu `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer` (Extraktor geändert).
- [ ] **Step 5: Commit** `feat(helfer): ferne Helfer-Kopplung am ELW (LLH-2392)`.

### Task 5: Entscheide des ELW an den Hub

**Files:**
- Modify: `src/helfer/vermittlung/fern.rs`, `src/helfer/vermittlung/hub.rs`, `src/instanz/spiegel/abgleich.rs`, `src/geraet/repo.rs`, `src/helfer/anmeldung.rs` (`HelferEndeGrund::LeadChanged`), `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `HelferEntscheid`, `Verweis`, `helfer_ziel_setzen`, `helfer_ablehnen`, `verlaengern`, `beenden`.
- Produces:
  - `pub struct EntscheidStand { pub zustand: String /* unbestaetigt|aktiv|abgelehnt|beendet */, pub grund: Option<String>, pub ziel: Option<Verweis>, pub person: bool, pub ortungsgeraet: bool, pub laeuft_ab_at: Option<String> }`, Serialize, Deserialize, PartialEq. Das ist `daten` eines Entscheids.
  - `fern::sammle_entscheide(pool, kopplung: &KopplungZeile) -> Result<Vec<HelferEntscheid>, AppError>`:
    - alle fernen Kopplungen dieser Instanzkopplung, auch beendete, deren Stand von `vermittlung_quittiert` abweicht;
    - höchstens `HELFER_ENTSCHEIDE_MAX` und Budget `HELFER_ANFRAGE_BYTES_MAX`.
    - `art` aus dem Unterschied:
      - `bestaetigt`: neu `aktiv`
      - `abgelehnt`
      - `beendet`
      - `ziel_gesetzt`: nur das Ziel anders
      - `verlaengert`: nur `laeuft_ab_at` anders
  - `fern::merke_quittiert(pool, gesendet: &[HelferEntscheid], quittungen: &[String]) -> Result<(), AppError>`. Gespeichert wird der gesendete Stand, nicht der aktuelle.
  - `hub::wende_entscheide_an(conn, kopplung: &KopplungZeile, e: &[HelferEntscheid]) -> Result<Vec<String>, AppError>`:
    - Läuft in `handle_abgleich` **nach** dem Übernehmen der Spiegeldaten, damit neue Ziele schon übersetzbar sind.
    - Unbekannte Kennung: quittieren.
    - Ziel nicht übersetzbar: keine Quittung, nichts ändern.
    - Erst alle `ortungsgeraet:false` anwenden, dann alle `true`.
    - `beendet` beendet lokal mit `beenden`, setzt `ende_grund` bei `grund == "lead_changed"` und ruft `ausgang::delete_fuer_kopplung`.
    - Jede Änderung benachrichtigt die App wie bisher (`pager::notify_changed` bzw. die Live-Meldung der Kopplung).
  - `HelferEndeGrund::LeadChanged` mit Wire-Wert `"lead_changed"`, aus `ende_grund` gelesen.
  - Draht:
    - Das ELW sendet `helfer_entscheide` in jeder Runde.
    - Der Hub antwortet mit `helfer_entscheid_quittungen`.
    - Das ELW hält die gesendeten Entscheide bis zur Antwort im Speicher von `abgleich_einmal`.

- [ ] **Step 1: Failing tests** in `tests/instanz_helfer_vermittlung.rs`, Ablauf immer: `join` am Hub, Durchlauf, Handlung am ELW, Durchlauf:
  - `bestaetigung_am_elw_macht_hub_aktiv`: `GET /api/devices/me` am Hub zeigt `aktiv`, Ziel ist die Spiegel-ID der Einheit am Hub.
  - `ablehnung_am_elw_kommt_an` (Grund `rejected`)
  - `entfernen_am_elw_beendet_am_hub` (Grund `revoked`)
  - `verlaengern_am_elw_verlaengert_am_hub`
  - `ich_bin_raus_am_hub_entlaesst_am_elw` (Review Focus 3):
    - bestätigt und als Kraft aufgenommen, dann `leave` am Hub;
    - Durchlauf, dann den Abgleich wiederholen;
    - genau ein Entlassungs-ETB am ELW, Kraft entlassen, Hub-Kopplung beendet.
  - `doppelter_entscheid_ist_harmlos` (Review Focus 3): `hub::wende_entscheide_an` zweimal mit demselben `bestaetigt` aufrufen. Ein Zustand, beide Aufrufe quittieren.
  - `unbekanntes_ziel_wartet` (Review Focus 4): Entscheid mit `Verweis` auf einen nicht vorhandenen Schlüssel. Ergebnis: keine Quittung, Kopplung unverändert. Mit gültigem Verweis wird quittiert.
  - `ortungsgeraet_wechselt_in_einem_paket` (Review Focus 2):
    - zwei vermittelte Helfer auf derselben Einheit, A mit Ortungsgerät;
    - am ELW auf B umstellen, dann ein Durchlauf;
    - beide Entscheide quittiert, am Hub trägt B die Ortung, kein Fehler im Abgleich.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen.
- [ ] **Step 4:** Grün:
  - `CARGO_BUILD_JOBS=2 cargo test --test instanz_helfer_vermittlung`, Tests einzeln oder mit gemeinsamem Präfix filtern
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer`
- [ ] **Step 5: Commit** `feat(helfer): Entscheide des ELW an die vermittelte Kopplung (LLH-2392)`.

### Task 6: Positionen und Pause

**Files:**
- Create: `src/helfer/vermittlung/positionen.rs`
- Modify: `src/routes/helfer.rs` (`position_senden`, Pause/Fortsetzen), `src/helfer/position.rs` (`pausieren`, `personen_der_org_loeschen`), `src/helfer/vermittlung/fern.rs`, `src/instanz/spiegel/abgleich.rs`, `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `HelferPosition`, `FerneHelferSitzung`, Muster `src/ortung/fern.rs` (Puffer je `(Pool-Zeiger, id)`).
- Produces:
  - `positionen.rs`, nur Speicher, kein SQL-Schreiben:
    - `pub fn merke(pool: &SqlitePool, kopplung_id: i64, p: HelferPosition)`: ersetzt den älteren Eintrag.
    - `pub fn vergiss(pool: &SqlitePool, kopplung_id: i64)`
    - `pub async fn beantworte(pool, kopplung: &KopplungZeile, gewuenscht: &[String]) -> Result<Vec<HelferPosition>, AppError>`:
      - nur `aktiv`e Kopplungen mit `vermittelt_an = kopplung.id`;
      - Eintrag jünger als `POSITION_ALTER_MAX`;
      - nimmt den Eintrag heraus (einmal liefern).
    - `#[doc(hidden)] pub fn altere_fuer_tests(pool, kopplung_id, sekunden: i64)`
  - Hub-Routen bei vermittelter Kopplung:
    - `position_senden` prüft wie bisher (Ortung erlaubt, gewünscht, nicht pausiert), ruft dann `merke` statt zu schreiben und antwortet wie bisher.
    - Pause:
      - setzt nur `pausiert_at`;
      - kein `ortung::loesche_position` am Spiegel;
      - `check_platz` und `einreihen(Pausiert|Fortgesetzt, {})`;
      - bei Pause zusätzlich `vergiss`.
  - `position::personen_der_org_loeschen` filtert Spiegel-Einsätze aus (`ende::nicht_gespiegelt`, Review Focus 1).
  - ELW:
    - `fern::positionen_gewuenscht(pool, kopplung) -> Result<Vec<String>, AppError>`: ferne Kopplungen, die `aktiv` sind, nicht pausiert, mit `ortung_gewuenscht` und mit `ortungsgeraet` oder Person plus `person_gewuenscht`.
    - `fern::schreibe_positionen(pool, router, kopplung, &[HelferPosition]) -> Result<(), AppError>`: Router-Aufruf der Positionsroute mit `FerneHelferSitzung`. Drossel, Vorrang und Ende gelten wie bei der App. Fehler zählen, nicht loggen.
  - Draht:
    - Anfrage `helfer_positionen_gewuenscht`;
    - Antwort `helfer_positionen`, im Budget `HELFER_ANTWORT_BYTES_MAX` nach den Meldungen.

- [ ] **Step 1: Failing tests**
  - `tests/instanz_helfer_vermittlung.rs`:
    - `position_am_hub_landet_am_elw_nicht_im_spiegel`:
      - bestätigt mit Ortungsgerät, App sendet am Hub eine Position;
      - Durchlauf;
      - am ELW steht die Position am Ziel;
      - am Hub gibt es keine neue Zeile in den Positionstabellen (Anzahl vorher gleich nachher).
    - `position_wird_nur_einmal_geliefert`: zweiter Durchlauf ohne neue Position → `helfer_positionen` leer, die Position am ELW ist unverändert.
    - `alte_position_verfaellt` (`altere_fuer_tests(…, 121)`)
    - `pause_am_hub_pausiert_am_elw`: Pause → 2xx, Ausgang `pausiert`, nach Durchlauf ist die ferne Kopplung pausiert und die Personenposition am ELW gelöscht.
    - `ortung_aus_am_hub_bei_laufendem_spiegel` (Review Focus 1):
      - am Hub den Org-Schalter für Personenortung abschalten (Route, die `personen_der_org_loeschen` ruft) → 2xx;
      - der folgende Durchlauf läuft ohne Fehler (`takt::durchlauf` liefert Ok, Spiegelstand wächst).
  - Lib in `positionen.rs`: `fremde_kopplung_bekommt_nichts` (Position von Kopplung X, gefragt über eine andere `instanz_kopplung` → leer).
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen.
- [ ] **Step 4:** Grün:
  - die Tests oben
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer`
  - `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=false CARGO_BUILD_JOBS=1 cargo test --lib -- vermittlung::positionen`
- [ ] **Step 5: Commit** `feat(helfer): Positionen und Pause über die Vermittlung (LLH-2392)`.

### Task 7: Aufträge beim Übernehmen, Quittung als Meldung

**Files:**
- Modify: `src/instanz/spiegel/uebernehmen.rs` (`Ergebnis`), `src/instanz/spiegel/abgleich.rs` (`Uebernommen`), `src/helfer/pager.rs`, `src/routes/helfer.rs` (`auftrag_quittieren`, `zeilenschritt`), `src/helfer/vermittlung/fern.rs`, `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `pager::resolve`, `LiveHub::melde_helfer_auftrag`, `Verweis`.
- Produces:
  - `Ergebnis.neue_empfaenger: Vec<(i64 /*einsatz_id*/, i64 /*auftrag_id*/, i64 /*auftrag_empfaenger.id*/)>`: Zeilen, die dieses Übernehmen in `auftrag_empfaenger` neu eingefügt hat. Wird nach `Uebernommen` durchgereicht.
  - `pager::deliver_mit(pool: &SqlitePool, live: &LiveHub, einsatz_id: i64, auftrag_id: i64)` als neuer Kern. `deliver(state, …)` ruft ihn auf und verhält sich unverändert.
  - `pager::deliver_vermittelt(pool: &SqlitePool, live: &LiveHub, einsatz_id: i64, auftrag_id: i64, neue_zeilen: &[i64])`:
    - nur Kopplungen mit `vermittelt_an IS NOT NULL` und `zustand='aktiv'`;
    - nur Ziele, deren aufgelöste Zeilen eine aus `neue_zeilen` enthalten;
    - Push und Live wie `deliver`;
    - **kein** UPDATE auf `helfer_gesendet` (Entscheidung 9).
  - In `handle_abgleich` nach dem Commit, je `(einsatz, auftrag)` gruppiert: `deliver_vermittelt` über die globale `instanz::stammdaten::live()`.
  - Quittung am Hub bei vermittelter Kopplung:
    - `check_platz`, dann `einreihen(Quittung, {auftrag: Verweis, empfaenger: Verweis, schritt})`;
    - `schritt` ist eines von `quittieren|annehmen|ablehnen|erledigen`;
    - Antwort 202 mit demselben Body wie heute bei Erfolg (aktueller Auftrag aus dem Spiegel);
    - keine Schreibung im Spiegel.
  - ELW: `quittung` übersetzt beide Verweise (`nach_innen`). Nicht übersetzbar heißt: keine Quittung. Sonst Router-Aufruf der passenden Route mit `FerneHelferSitzung`; `status_folgt` läuft dort wie bei der App.

- [ ] **Step 1: Failing tests** in `tests/instanz_helfer_vermittlung.rs`:
  - `auftrag_am_elw_erreicht_vermittelte_app`:
    - am Hub `live().abonniere_helfer_auftrag()` vor dem Durchlauf;
    - am ELW einen Auftrag an die Einheit des bestätigten Helfers anlegen;
    - Durchlauf;
    - genau ein Ereignis für die Hub-Kopplung.
  - `auftrag_kommt_nicht_doppelt`: weiterer Durchlauf ohne Änderung → kein Ereignis.
  - `quittung_am_hub_ist_202_und_kommt_an`:
    - `annehmen` am Hub → 202, Ausgang `quittung`;
    - Durchlauf;
    - am ELW ist der Empfänger angenommen;
    - nach dem nächsten Durchlauf zeigt der Spiegel am Hub denselben Zustand.
  - `quittung_fuer_ungespiegelten_auftrag_wartet` (Review Focus 4): `fern::verarbeite_meldungen` mit einem Verweis auf einen unbekannten Auftrag → leere Quittungsliste, nichts geändert.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen.
- [ ] **Step 4:** Grün:
  - die Tests oben
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer` (Pager-Umbau)
  - `CARGO_BUILD_JOBS=2 cargo test --test instanz_kopplung` (Übernehmen geändert)
- [ ] **Step 5: Commit** `feat(helfer): Aufträge und Quittungen über die Vermittlung (LLH-2392)`.

### Task 8: Führungswechsel, Verwaiste, Grund an der App

**Files:**
- Modify: `src/instanz/spiegel/fuehrung.rs` (`richte_aus`), `src/helfer/vermittlung/hub.rs`, `src/helfer/ende.rs`, `src/geraet/repo.rs` (`widerrufe_helfer_im_einsatz`), `src/geraet/ablauf.rs`, `src/helfer/geraet.rs`, `src/routes/helfer_geraet.rs`, `tests/instanz_helfer_vermittlung.rs`

**Interfaces:**
- Consumes: `HelferEndeGrund::LeadChanged`, `ausgang::delete_fuer_kopplung`.
- Produces:
  - `hub::beende_vermittelte_tx(conn, einsatz_id: i64) -> Result<u64, AppError>`:
    - beendet alle vermittelten Kopplungen des Einsatzes mit `ende_grund='lead_changed'`;
    - löscht ihre Ausgangszeilen.
    - Aufruf in `richte_aus` im Zweig `werde_fuehrer` und im Zweig „anderes Gegenüber führt“, wenn `neu != ko`.
  - `widerrufe_helfer_im_einsatz(conn, einsatz_id, ende_grund: Option<&str>)`. `ende::beende_alle_im_einsatz` übergibt aus `werde_spiegel` den Wert `Some("lead_changed")`. Das beendet am ELW lokale und ferne Kopplungen. Andere Aufrufer übergeben `None`.
  - `hub::beende_verwaiste(pool) -> Result<u64, AppError>`, im `geraet::ablauf::takt`. Beendet werden:
    - am Hub vermittelte Kopplungen, deren `vermittelt_an` NULL ist;
    - am Hub vermittelte Kopplungen, deren Einsatz kein Spiegel dieser Kopplung mehr ist;
    - am ELW ferne Kopplungen mit `instanz_kopplung_id` NULL.
  - `GET /api/helper-devices/me` bekommt `last_end_reason: Option<String>`: Grund der jüngsten beendeten Kopplung dieses Geräts aus den letzten 24 h, sonst `null`.

- [ ] **Step 1: Failing tests** in `tests/instanz_helfer_vermittlung.rs`. Den Führungswechsel auslösen wie in `tests/instanz_fuehrung.rs` (Übernahme der Führung durch den Hub):
  - `fuehrungswechsel_beendet_vermittelte_und_ferne`:
    - nach dem Wechsel ist die Hub-Kopplung beendet mit `ende_grund == "lead_changed"`;
    - `GET /api/helper-devices/me` hat `last_end_reason == "lead_changed"`;
    - die ferne Kopplung am ELW ist nach `richte_aus` beendet;
    - der Ausgang am Hub ist für den Einsatz leer.
  - `nach_wechsel_ein_tippen`: `join` am Hub nach dem Wechsel → 201, jetzt lokal (`vermittelt_an` NULL), weil der Hub führt.
  - `entkoppeln_beendet_verwaiste`: `instanz_kopplung` am Hub löschen, `geraet::ablauf` einmal ausführen, die vermittelte Kopplung ist beendet.
- [ ] **Step 2:** FAIL. **Step 3:** umsetzen.
- [ ] **Step 4:** Grün:
  - die Tests oben
  - `CARGO_BUILD_JOBS=2 cargo test --test instanz_fuehrung`
  - `CARGO_BUILD_JOBS=2 cargo test --test buendel_kraefte helfer`
- [ ] **Step 5: Commit** `feat(helfer): Führungswechsel beendet vermittelte Kopplungen (LLH-2392)`.

### Task 9: ADR-Nachtrag, Regeln, Typen, Gate

**Files:**
- Modify:
  - ADR-0153 (`docs/architektur/entscheidungen/ADR-0153-…md`)
  - `src/AGENTS.md` (Abschnitte „Helfergerät“ und „Instanzkopplung“)
  - `frontend/src/api/openapi.json`, `frontend/src/api/types.generated.ts` (erzeugt)

- [x] **Step 1:** ADR-0153 bekommt den Abschnitt „Nachtrag LLH-2392: Vermittlung“ mit Entscheidungen 1–10 in je einem Satz.
  - `gilt_fuer` ergänzt um `src/helfer/vermittlung/**`.
  - Prüfungen neu:
    - `verbiete 'tracing::[a-z]+!\(.*[%?( ](name|anzeigename|telefon|qualifikationen|lat|lon|daten|kennung)[ ,=)]' 'src/helfer/vermittlung/**'`
    - `verbiete 'INSERT INTO|UPDATE |CREATE TABLE' 'src/helfer/vermittlung/positionen.rs'`
    - `verlange 'helfer_vermittlung_ausgang' 'src/instanz/spiegel/art.rs'`
- [x] **Step 2:** `src/AGENTS.md`:
  - „Helfergerät“:
    - Vermittelte Kopplung (`vermittelt_an`) schreibt nie in den Spiegel.
    - Neue Handlungen einer Helfer-Route brauchen einen Zweig für vermittelte Kopplungen und eine Meldung.
    - Positionen nur im Speicher.
  - „Instanzkopplung“: Fähigkeit `helfer_vermittlung`, die sechs Paketfelder, Quittung über `id` bzw. Kennung.
- [x] **Step 3:** `scripts/check-typ-codegen.sh`, die erzeugten Dateien committen. Frontend nur ändern, wenn `pnpm typecheck` es verlangt.
- [x] **Step 4:** Grün:
  - `scripts/check-architektur.sh`
  - `scripts/check-migrationen.sh`
  - `./scripts/check-all.sh --geaendert --ohne-e2e`
  - Umgebungsbedingte Rotstellen gegen `alpha` gegenprüfen.
- [x] **Step 5: Commit** `docs(helfer): ADR-0153 Nachtrag Vermittlung, Regeln, Typen (LLH-2392)`. Plan abhaken. Push und PR nur auf Anweisung.
