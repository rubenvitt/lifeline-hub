# Dokumenten-Eingang Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Eingang vor der Dokumentenablage, in den die Mitarbeit und Externe ohne Konto (über einen wechselnden QR-Code) Dateien legen und den die Führung sichtet.

**Architecture:** Neues Untermodul `src/dokument/eingang/` mit drei Tabellen (Eingang gespiegelt, Anzeige und Code instanzlokal). Interne Routen unter `/api/incidents/{id}/document-inbox`, externe unter `/api/external/v1/document-inbox` mit eigenem Extractor, eigener Upload-Schicht je Code und TLS-Pflicht. Frontend: Fläche und Dialoge auf der Dokumente-Seite, QR-Anzeige mit Takt am Client, öffentliche Seite `/eingang`.

**Tech Stack:** Rust (axum, sqlx/SQLite, utoipa), React + antd + TanStack Query, `qrcode.react` (vorhanden), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-m672hah8-dokumenten-eingang-design.md` (freigegeben 07.12.2026), ADR `docs/architektur/entscheidungen/ADR-0173-externe-laden-ueber-einen-wechselnden-qr-code-ohne-konto-in-den-dokumenten-eingang.md`.

Zunder: https://zunder.rubeen.dev/#/aufgabe/m672hah87xvrzk6kr7n9f33n

## Global Constraints

- Code: Präfix `llh_de_`, 32 Zufallsbytes base64url; nur SHA-256 in der DB; im QR `${origin}/eingang#<code>`.
- Ein Code gilt 15 Minuten ab Erzeugung; die Anzeige holt alle 10 Minuten einen neuen; höchstens 20 Dateien je Code; höchstens 2 gleichzeitige Uploads je Code.
- Absender: Name und Stelle Pflicht, je höchstens 80 Zeichen; Hinweis optional, höchstens 500 Zeichen.
- Dateien: `anhang::pruefe_vor_persist` mit `ERLAUBTE_MIME_DOKUMENT` (25 MiB, Virenscan).
- Extern nur über TLS (`extract::is_tls_nachgewiesen`), Ausnahme Schalter `--dokument-eingang-allow-http` / Env `LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP`.
- ETB-Texte wörtlich: „Dokument in den Eingang gelegt“, „Dokument von extern in den Eingang gelegt (QR-Anzeige ETB ‹n›)“, „QR-Eingang für Externe geöffnet“, „QR-Eingang für Externe geschlossen, letzter Code gilt bis ‹hh:mm›“ (Anzeigezone), „QR-Eingang für Externe gesperrt“, „Dokument abgelegt (‹Kategorie›) aus dem Eingang (ETB ‹n›)“, „Eingang verworfen (ETB ‹n›)“. Nie Dateiname, Titel, Name, Stelle, Hinweis.
- Wire englisch (Wurzel-`AGENTS.md`, Bezeichner-Sprache): neue DTO-Felder und Multipart-Felder englisch (`file`, `note`, `sender_name`, `sender_unit`, `title`, `category`, `reference_type`, `reference_id`); Tabellen und Spalten deutsch wie im Design-Doc. Kategorie-Werte bleiben die von `DokumentKategorie`.
- Statuscodes nach `src/AGENTS.md`, Statuscode-Konvention. Ein Code, der nicht annimmt (abgelaufen, gesperrt, voll, Einsatz zu, Spiegel), ist immer 401 ohne Grund.
- Neue Routenwörter in `scripts/api-routen-woerter.tsv`: `document-inbox`, `displays`, `close`, `lock` (soweit fehlend).
- Kein Browserspeicher auf `/eingang`; keine Vormerkung ohne Netz.
- Node/pnpm nur über `mise exec --`; Rust aus `rust-toolchain.toml`.

## Review Focus

1. **Upload kurz vor Ablauf:** Ein Upload, der vor `gueltig_bis` beginnt und danach endet, wird angenommen; einer, der danach beginnt, nicht (Task 5, Test `upload_vor_ablauf_wird_fertig_angenommen`).
2. **Zwei Führungskräfte übernehmen denselben Eingang gleichzeitig:** einer gewinnt, der andere bekommt 409, es entsteht genau ein Dokument (Task 2, Test `zweite_uebernahme_ist_409_und_legt_kein_zweites_dokument_an`).
3. **21. Datei über denselben Code:** 401, kein Eingang, der Zähler steigt nicht über 20; eine abgelehnte Datei (Typ, Virus) zählt nicht (Task 5, Test `zwanzig_dateien_je_code_und_abgelehnte_zaehlen_nicht`).
4. **Mitarbeit fragt die Datei eines fremden Eingangs per id ab:** 404 (Task 3, Test `mitarbeit_sieht_nur_eigene_eingaenge_und_dateien`).
5. **Einsatz wird abgeschlossen oder zum Spiegel, während die Anzeige offen ist:** Codes nehmen sofort nichts mehr an, die Anzeige zeigt „beendet“ (Task 4, Test `abschluss_und_spiegel_sperren_offene_anzeigen`; Task 9, Vitest `zeigt_beendet_wenn_code_nicht_mehr_kommt`).

---

### Task 1: Tabellen, Registrierungen und Typen

**Files:**
- Create: `migrations/<nächste Nummer>_dokument_eingang.sql` (Nummer nach `migrations/AGENTS.md`, aktuell höchste 0432)
- Create: `src/dokument/eingang/mod.rs`
- Modify: `src/dokument/mod.rs` (`pub mod eingang;`)
- Modify: `src/anhang/repo.rs` (`MODUL_LINKER`), `src/instanz/spiegel/art.rs` (gespiegelt bzw. `AUSGENOMMEN`), `src/einsatz/schwaerzung_registry.rs`, `src/speicher_belegung.rs` (`StorageArea::DocumentInbox => "document_inbox"`, Modul `dokumente`, Eintrag in `MODUL_ABLAGEN`, `true`)
- Test: bestehende Wächter (Spiegel-Art, Schwärzung, Anhang-Linker, Speicher) und neu `src/dokument/eingang/mod.rs` `#[cfg(test)]`

**Interfaces:**
- Produces (`src/dokument/eingang/mod.rs`):
  - Konstanten `CODE_PRAEFIX: &str = "llh_de_"`, `CODE_GUELTIG_MINUTEN: i64 = 15`, `CODE_TAKT_SEKUNDEN: i64 = 600`, `DATEIEN_JE_CODE: i64 = 20`, `UPLOADS_JE_CODE: usize = 2`, `ABSENDER_MAX: usize = 80`, `HINWEIS_MAX: usize = 500`.
  - `wire_enum! InboxOrigin { Staff => "staff", External => "external" }`, `wire_enum! InboxStatus { Open => "open", Accepted => "accepted", Discarded => "discarded" }`.
  - `pub fn neuer_code() -> String`, `pub fn hash(code: &str) -> String` (wie `lagebild_extern::neuer_schluessel`/`hash`).
  - `#[derive(Serialize, ToSchema)] pub struct DocumentInboxItem { id: i64, origin: InboxOrigin, filed_by_id: i64, filed_by_name: Option<String>, sender_name: Option<String>, sender_unit: Option<String>, note: Option<String>, file_name: Option<String>, mime: Option<String>, size: Option<i64>, received_at: String, status: InboxStatus, resolved_at: Option<String>, resolved_by_name: Option<String>, document_id: Option<i64> }`
  - `#[derive(Serialize, ToSchema)] pub struct DocumentInbox { items: Vec<DocumentInboxItem>, qr_ready: bool }`
  - `#[derive(Serialize, ToSchema)] pub struct InboxDisplayCode { display_id: i64, code: String, valid_until: String, renew_in_seconds: i64 }`

- [ ] **Step 1:** Unit-Test `codes_tragen_das_praefix_und_sind_verschieden` (Präfix, Länge `7 + 43`, zwei Codes verschieden, Hash 64 Zeichen) und `wire_werte_sind_englisch` (`InboxOrigin::External.as_str() == "external"`, `InboxStatus::parse("accepted")`).
- [ ] **Step 2:** `cargo test --lib dokument::eingang` → FAIL (Modul fehlt).
- [ ] **Step 3:** Migration: `dokument_eingang` (Spalten wie Design-Doc; `anhang_id INTEGER UNIQUE REFERENCES anhang(id) ON DELETE CASCADE` nullable; `dokument_id REFERENCES einsatz_dokument(id) ON DELETE SET NULL`; `status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','uebernommen','verworfen'))`; `herkunft CHECK IN ('mitarbeit','extern')`; CHECK: `herkunft = 'extern'` ⇔ `absender_name`, `absender_stelle` NOT NULL; CHECK: `status = 'offen'` ⇒ `anhang_id IS NOT NULL`), Spiegel-Log- und Schutz-Trigger nach dem Muster von `migrations/0385_karte_fremdebene_stand.sql`; `dokument_eingang_anzeige`, `dokument_eingang_code` (`hash TEXT NOT NULL UNIQUE`, `anzeige_id REFERENCES dokument_eingang_anzeige(id) ON DELETE CASCADE`) ohne Spiegel-Trigger. Index `dokument_eingang(einsatz_id, status)`. Modul-Datei mit Typen.
- [ ] **Step 4:** Registrierungen: `MODUL_LINKER` (`tabelle: "dokument_eingang"`, `loesch_meldung: "Anhang liegt im Dokumenten-Eingang und wird dort übernommen oder verworfen"`, `ort: "Dokumenten-Eingang"`); Spiegel: `dokument_eingang` gespiegelt in Kategorie `Anhaenge`, Anzeige und Code in `AUSGENOMMEN` mit Grund „QR-Zugang gilt an der Instanz, die ihn zeigt (LLH-2292, ADR-0173)“; Schwärzung: `dokument_eingang` alle Spalten `ZeileLoeschen`, `Z_ANHAENGE` (Muster `einsatz_dokument`), Anzeige und Code wie `lagebild_freigabe` (Hash retain, Zeiten retain); Anhang-Regel-Kommentar um den Linker ergänzen, falls der atomare Linker-Abbau eine Liste führt. Speicherbelegung wie oben.
- [ ] **Step 5:** `cargo test --lib dokument::eingang` → PASS; dann `cargo test --test buendel_einsatz` und die Wächter, die rot werden (Spiegel-Art, Schwärzung, `jeder_fremdschluessel_auf_anhang_ist_registriert`, Speicherbelegung), bis grün. Erwartet: alle PASS.
- [ ] **Step 6:** Commit `feat(dokument): Tabellen und Typen des Dokumenten-Eingangs (LLH-2292)`.

### Task 2: Repo — ablegen, auflisten, übernehmen, verwerfen

**Files:**
- Create: `src/dokument/eingang/repo.rs`
- Modify: `src/dokument/repo.rs` (Ablage auf bestehenden Anhang)
- Test: `tests/dokument_eingang.rs` (neu, in `tests/buendel_kommunikation/main.rs` eintragen); Tests auf Repo-Ebene dort als `#[tokio::test]` über `setup_mit_pool`

**Interfaces:**
- Consumes: Task 1 (Typen, Tabellen).
- Produces (`src/dokument/eingang/repo.rs`):
  - `pub struct NeuerEingang<'a> { pub herkunft: InboxOrigin, pub abgelegt_von: i64, pub absender: Option<(&'a str, &'a str)>, pub anzeige: Option<(i64, i64)> /* (anzeige_id, etb lfd_nr des Öffnens) */, pub hinweis: Option<&'a str>, pub dateiname: &'a str, pub mime: &'a str, pub daten: &'a [u8] }`
  - `pub async fn ablegen(pool: &SqlitePool, einsatz_id: i64, eingang: &NeuerEingang<'_>) -> Result<(i64, i64), AppError>` → `(eingang_id, etb_id)`; Anhang, Eingang, ETB in einem `write_retry!`.
  - `pub async fn liste(pool: &SqlitePool, einsatz_id: i64, nur_von: Option<i64>) -> Result<Vec<DocumentInboxItem>, AppError>` — offene zuerst (älteste oben), dann erledigte der letzten 24 h; `nur_von` filtert auf `abgelegt_von_id` und `herkunft = 'mitarbeit'`. Dateiangaben über `COALESCE(e.anhang_id, d.anhang_id)`.
  - `pub async fn anhang_id(pool: &SqlitePool, einsatz_id: i64, eingang_id: i64, nur_von: Option<i64>) -> Result<i64, AppError>` — nur offene/verworfene mit Anhang, sonst `NotFound`.
  - `pub async fn uebernehmen(pool: &SqlitePool, einsatz_id: i64, eingang_id: i64, benutzer_id: i64, ablage: &UebernahmeAblage<'_>) -> Result<(i64, i64), AppError>` → `(dokument_id, etb_id)`; `UebernahmeAblage { kategorie: DokumentKategorie, titel: &str, bezug: Option<Bezug> }`. In einer Transaktion: `UPDATE … SET anhang_id = NULL, status='uebernommen', … WHERE id=? AND einsatz_id=? AND status='offen' RETURNING anhang_id_alt` (alter Wert per vorherigem SELECT in derselben Tx), 0 Zeilen → `Conflict("Der Eingang ist schon erledigt")`; dann `dokument::repo::ablegen_auf_anhang_tx`.
  - `pub async fn verwerfen(pool: &SqlitePool, einsatz_id: i64, eingang_id: i64, benutzer_id: i64) -> Result<i64, AppError>` → `etb_id`; 409 wie oben.
- Produces (`src/dokument/repo.rs`): `pub(crate) async fn ablegen_auf_anhang_tx(conn: &mut SqliteConnection, einsatz_id: i64, benutzer_id: i64, anhang_id: i64, ablage: &UebernahmeAblage<'_>, etb_inhalt: &str) -> Result<(i64, i64), AppError>`; `ablegen` nutzt intern dieselbe Einfügung (eine Stelle für den INSERT).

- [ ] **Step 1:** Tests: `mitarbeit_legt_ab_und_das_etb_nennt_keinen_dateinamen` (ETB-Inhalt genau „Dokument in den Eingang gelegt“, Dokumentliste leer), `uebernahme_zieht_den_anhang_um` (danach `dokument_eingang.anhang_id IS NULL`, `einsatz_dokument.anhang_id` = alter Anhang, `SELECT COUNT(*) FROM anhang` unverändert, ETB „Dokument abgelegt (Foto) aus dem Eingang (ETB n)“), `zweite_uebernahme_ist_409_und_legt_kein_zweites_dokument_an` (zwei `uebernehmen` parallel per `tokio::join!` → genau ein `Ok`, ein `Conflict`, eine Dokumentzeile), `verwerfen_behaelt_die_datei` (Status `verworfen`, Anhang noch da, ETB „Eingang verworfen (ETB n)“).
- [ ] **Step 2:** `cargo test --test buendel_kommunikation dokument_eingang::` → FAIL.
- [ ] **Step 3:** Implementieren wie in Interfaces.
- [ ] **Step 4:** Test → PASS; zusätzlich `cargo test --test buendel_kommunikation dokument::` (Ablage unverändert) → PASS.
- [ ] **Step 5:** Commit `feat(dokument): Eingang ablegen, übernehmen, verwerfen (LLH-2292)`.

### Task 3: Interne Routen und Live

**Files:**
- Create: `src/routes/dokument_eingang.rs`
- Modify: `src/routes/mod.rs`, `src/app.rs` (Routen neben `/documents`; POST mit `DefaultBodyLimit::max(UPLOAD_BODY_MAX)` und `upload_grenze`, GET file mit `download_grenze()`), `src/live/mod.rs` (`LiveEvent::DokumentEingang => "dokument_eingang"`, Modul `["dokumente"]`), `tests/einsatz_kontext_guard.rs` (`ERFASSUNGS_HANDLER` + `("dokument_eingang","liste")`, `("dokument_eingang","ablegen")`, `("dokument_eingang","datei")`), `scripts/api-routen-woerter.tsv`
- Test: `tests/dokument_eingang.rs`

**Interfaces:**
- Consumes: Task 2.
- Produces: Handler `liste` (`EinsatzErfassungsfreigabe<Dokumente>`, Mitarbeit → `nur_von = Some(benutzer.id)`, `qr_ready` aus Task 4 `anzeige::qr_bereit(parts)`; bis Task 4 steht `false`), `ablegen` (`EinsatzErfassungszugriff<Dokumente>`, Multipart `file`, `note`), `datei` (`EinsatzErfassungsfreigabe<Dokumente>`, bereinigte Fassung, `Fassung::Original` → 403 für Mitarbeit, sonst wie Dokumente), `accept` (`EinsatzSchreibzugriff<Dokumente>`, `JsonBody<AcceptBody { title, category, reference_type: Option<String>, reference_id: Option<i64> }>`, 201 mit `DokumentAnzeige`), `discard` (`EinsatzSchreibzugriff<Dokumente>`, 204). Nach jedem Commit `live.publiziere(einsatz_id, etb_id)` und `publiziere_einsatz(LiveEvent::DokumentEingang)`; `accept` zusätzlich `LiveEvent::Dokument`.

- [ ] **Step 1:** HTTP-Tests: `beobachter_bekommt_403`, `mitarbeit_sieht_nur_eigene_eingaenge_und_dateien` (zweite Mitarbeit-Person: Liste ohne fremden Eintrag, `GET …/{fremd}/file` → 404), `mitarbeit_darf_nicht_uebernehmen_und_nicht_direkt_ablegen` (accept/discard 403, `POST /documents` 403), `fuehrung_uebernimmt_und_das_dokument_steht_in_der_liste`, `accept_validiert_wie_ablegen` (leerer Titel 400, unbekannte Kategorie 400, nur `reference_type` 422), `am_spiegel_ist_ablegen_409` (Muster aus bestehenden Spiegel-Tests), `liste_meldet_qr_ready_false_ohne_tls`.
- [ ] **Step 2:** `cargo test --test buendel_kommunikation dokument_eingang::` → neue Tests FAIL.
- [ ] **Step 3:** Implementieren; Validierung von Titel/Kategorie/Bezug aus `routes::dokument` wiederverwenden (dort `pub(super)` machen statt kopieren).
- [ ] **Step 4:** Tests PASS; `cargo test --test einsatz_kontext_guard` (bzw. dessen Bündel) PASS; `scripts/check-api-routen.sh` PASS.
- [ ] **Step 5:** Commit `feat(dokument): Routen des Eingangs für Mitarbeit und Führung (LLH-2292)`.

### Task 4: QR-Anzeigen und Codes (intern)

**Files:**
- Create: `src/dokument/eingang/anzeige.rs`
- Modify: `src/routes/dokument_eingang.rs`, `src/app.rs` (Routen `displays`, `displays/{aid}/codes|close|lock`), `src/config.rs` (`dokument_eingang_allow_http`, Muster `einwurf_allow_http`), `src/app.rs` `RouterOptionen` + `public_api::einwurf::Transport` um `dokument_eingang_allow_http: bool`, `src/einsatz/repo.rs:1253` und `src/instanz/spiegel/uebernehmen.rs:941` (neben `widerrufe_offene_tx` auch `anzeige::sperre_offene_tx`), Abschluss-Pfad des Einsatzes (dort, wo der Status `abgeschlossen` gesetzt wird)
- Test: `tests/dokument_eingang.rs`

**Interfaces:**
- Produces (`anzeige.rs`):
  - `pub fn qr_bereit(transport: Transport, parts_or_headers…) -> bool` — `is_tls_nachgewiesen(transport.tls, gegenstelle, headers, vertraute_proxys()) || transport.dokument_eingang_allow_http`. Genaue Parameter wie `einwurf::routen::check_einwurf`.
  - `pub async fn oeffnen(pool, einsatz_id, benutzer_id) -> Result<(InboxDisplayCode, i64 /*etb*/), AppError>`
  - `pub async fn code_erneuern(pool, einsatz_id, anzeige_id, benutzer_id) -> Result<InboxDisplayCode, AppError>` — 403, wenn nicht Öffnende; 409 „Die Anzeige ist beendet“, wenn beendet oder jüngster Code abgelaufen.
  - `pub async fn schliessen(pool, einsatz_id, anzeige_id, benutzer_id) -> Result<Option<i64>, AppError>` (ETB nur bei Wirkung)
  - `pub async fn sperren(pool, einsatz_id, anzeige_id, benutzer_id) -> Result<Option<i64>, AppError>`
  - `pub async fn sperre_offene_tx(conn, einsatz_id, von: Option<i64>) -> Result<(), AppError>` (ohne ETB; der Aufrufer schreibt seinen eigenen Abschluss-/Spiegel-Eintrag)
  - `renew_in_seconds = CODE_TAKT_SEKUNDEN`.

- [ ] **Step 1:** Tests: `anzeige_oeffnen_braucht_https_oder_schalter` (ohne → 422 „Dieser Server ist nicht über HTTPS erreichbar …“, mit `X-Forwarded-Proto: https` von vertrautem Proxy oder `RouterOptionen { dokument_eingang_allow_http: true }` → 201, ETB „QR-Eingang für Externe geöffnet“), `nur_die_oeffnende_person_erneuert` (zweite Führungskraft → 403), `mitarbeit_oeffnet_keine_anzeige` (403), `schliessen_laesst_den_code_auslaufen_sperren_nicht` (nach schließen: Code-Zeile unverändert gültig, erneuern 409, ETB mit „gilt bis“; nach sperren: Codes ungültig, ETB „gesperrt“), `abschluss_und_spiegel_sperren_offene_anzeigen`, `am_spiegel_keine_anzeige` (409).
- [ ] **Step 2:** Tests FAIL.
- [ ] **Step 3:** Implementieren; „Code gültig“ als eine SQL-Bedingung `GUELTIG` (Code nicht abgelaufen, `uploads < 20`, Anzeige nicht `gesperrt`, Einsatz aktiv und nicht gelöscht, kein `einsatz_spiegel`-Eintrag) — Task 5 nutzt sie.
- [ ] **Step 4:** Tests PASS; `qr_ready` in `liste` jetzt echt; Test `liste_meldet_qr_ready_false_ohne_tls` bleibt grün, neuer Fall `…_true_mit_schalter`.
- [ ] **Step 5:** Commit `feat(dokument): QR-Anzeige mit wechselnden Codes (LLH-2292)`.

### Task 5: Externer Zugang

**Files:**
- Create: `src/dokument/eingang/zugriff.rs` (Extractor), `src/routes/dokument_eingang_extern.rs`
- Modify: `src/auth/rate_limit.rs` (`Weg::DokumentEingang`, `ALLE` auf 7), `src/transfer.rs` (`upload_code` + `CodeWaechter`), `src/app.rs` (Routen `GET/POST /api/external/v1/document-inbox`, Stapel `upload_code_grenze` = `upload_code` außen + `upload_grenze` innen; `pfad_fuer_protokoll` unverändert, der Code steht nie im Pfad), `tests/zulassung_guard.rs` (erkennt `upload_code_grenze` als gleichwertigen Stapel), `docs/architektur/entscheidungen/ADR-0173-…md` (Prüfblock, `status: akzeptiert`)
- Test: `tests/dokument_eingang_extern.rs` — **eigenständig** (`[[test]]` in `Cargo.toml`, `mod common;`), weil er Fehlversuche je Quelle erzeugt (`src/AGENTS.md`, Integrationstests in Bündeln)

**Interfaces:**
- Produces: `pub struct EingangZugriff { pub code_id: i64, pub anzeige_id: i64, pub einsatz_id: i64, pub geoeffnet_von: i64, pub oeffnen_lfd_nr: i64 }` mit `FromRequestParts<AppState>`: Reihenfolge TLS (sonst 403 „Nur über HTTPS“) → `rate_limit::code::ist_gesperrt(Weg::DokumentEingang)` (429) → Bearer `llh_de_…` → `GUELTIG` aus Task 4 → sonst bekannt? (kein Fehlversuch) : Fehlversuch; immer 401 ohne Grund.
- `transfer::upload_code`: bestimmt den Code über `EingangZugriff` (ohne Plätze zu belegen bei 401), Mindestplatz wie `upload_konto`, `UPLOADS_JE_CODE` Plätze je `code_id` (429 + `Retry-After`).
- Handler `pruefen` (GET → 204) und `hochladen` (POST multipart `file`, `sender_name`, `sender_unit`, `note` → 204). `hochladen` zählt `uploads` in derselben Transaktion wie das Einfügen hoch (`UPDATE … SET uploads = uploads + 1 WHERE id = ? AND uploads < 20`, 0 Zeilen → 401) und ruft `repo::ablegen` mit `InboxOrigin::External`, `abgelegt_von = geoeffnet_von`. Alle Antworten `Cache-Control: no-store`; kein `tracing::` mit Code oder Hash.

- [ ] **Step 1:** Tests: `foto_landet_im_eingang_nicht_in_den_dokumenten` (Akzeptanzkriterium; danach Führung sieht Eintrag `origin: external`, `sender_unit` gesetzt, Dokumentliste leer, ETB „Dokument von extern in den Eingang gelegt (QR-Anzeige ETB n)“), `abgelaufener_code_nimmt_nichts_an` (Akzeptanzkriterium; `gueltig_bis` per SQL in die Vergangenheit setzen → GET 401, POST 401, kein Eintrag), `gesperrter_und_geschlossener_code` (gesperrt → 401; geschlossen → bis Ablauf 204), `upload_vor_ablauf_wird_fertig_angenommen` (Extractor-Prüfung passiert, dann `gueltig_bis` in die Vergangenheit, dann Body fertig → 204; über einen Body, der erst nach der Änderung endet), `zwanzig_dateien_je_code_und_abgelehnte_zaehlen_nicht`, `name_und_stelle_pflicht_und_grenzen` (fehlt → 400, 81 Zeichen → 400, Hinweis 501 → 400), `ohne_tls_403_mit_schalter_204`, `unbekannter_code_zaehlt_als_fehlversuch_bekannter_nicht` (10 erfundene → 429; Muster `tests/lagebild_extern.rs`, eigene Quelladresse), `code_oeffnet_nichts_anderes` (Bearer an `/api/incidents/{id}/documents` → 401), `drei_gleichzeitige_uploads_eines_codes_dritter_429`, `antwort_ohne_daten_und_no_store`.
- [ ] **Step 2:** `cargo test --test dokument_eingang_extern` → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests PASS; `cargo test --test zulassung_guard` PASS (bzw. dessen Bündel); `bash scripts/check-architektur.sh` mit Prüfblock in ADR-0173:
  ```sh
  verlange 'CODE_PRAEFIX: &str = "llh_de_"' src/dokument/eingang/mod.rs
  verlange 'transfer::upload_code' src/app.rs
  verlange 'Weg::DokumentEingang' src/dokument/eingang/zugriff.rs
  verlange 'is_tls_nachgewiesen' src/dokument/eingang/zugriff.rs
  verbiete 'tracing::[a-z]+!\(.*(code|hash)' src/dokument/eingang/zugriff.rs src/routes/dokument_eingang_extern.rs
  ```
  und `status: akzeptiert` → PASS.
- [ ] **Step 5:** Commit `feat(dokument): Upload ohne Konto über den QR-Code (LLH-2292, ADR-0173)`.

### Task 6: Typen und API im Frontend

**Files:**
- Run: `scripts/check-typ-codegen.sh` (beide generierten Dateien committen)
- Create: `frontend/src/api/dokumentEingang.ts`
- Modify: `frontend/src/api/queryKeys.ts` (`einsatzKeys.dokumentEingang(einsatzId)`, Stream-Event `dokument_eingang: [dokumentEingang, modulZaehler]`, `dokument` zusätzlich nichts), `frontend/src/routing/deeplinks.ts` (`EINGANG_PFAD = '/eingang'`, `dokumentEingangAdresse(code: string): string` = `${window.location.origin}${EINGANG_PFAD}#${code}`)
- Test: `frontend/src/api/dokumentEingang.test.ts`

**Interfaces:**
- Produces: `ladeDokumentEingang(einsatzId): Promise<DocumentInbox>`, `legeInDenEingang(einsatzId, { datei: File; hinweis?: string }, onFortschritt?)`, `uebernimmEingang(einsatzId, eingangId, { title, category, reference_type?, reference_id? }): Promise<Dokument>`, `verwirfEingang(einsatzId, eingangId): Promise<void>`, `eingangDateiPfad(einsatzId, eingangId): string`, `oeffneQrAnzeige(einsatzId): Promise<InboxDisplayCode>`, `erneuereQrCode(einsatzId, displayId)`, `schliesseQrAnzeige(einsatzId, displayId)`, `sperreQrAnzeige(einsatzId, displayId)`, `pruefeEingangCode(code): Promise<boolean>` (fetch mit `credentials:'omit'`, Bearer; 204 → true, 401 → false), `sendeAnEingang(code, { datei, senderName, senderUnit, note? }, onFortschritt?)` (gleicher Weg wie `ladeLagebildExtern`, ohne `apiSend`, weil ohne Sitzung).

- [ ] **Step 1:** Vitest: `sendeAnEingang setzt Bearer und lässt Cookies weg`, `pruefeEingangCode 401 ist false`, `dokumentEingangAdresse legt den Code ins Fragment`, Query-Key-Klassifikation (bestehender Klassifikations-Test wird rot, bis der Schlüssel eingetragen ist).
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/api/dokumentEingang.test.ts src/api/queryKeys` → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests PASS; `mise exec -- pnpm -C frontend tsc --noEmit` PASS.
- [ ] **Step 5:** Commit `feat(frontend): API des Dokumenten-Eingangs (LLH-2292)`.

### Task 7: UI-Entwurf

**Files:**
- Create: `docs/design/<datum>-dokumenten-eingang/` (Ergebnis von `/design` auf dem Design System „Lifeline Hub“, `frontend/AGENTS.md`, „Größere UI-Entwürfe“)

- [ ] **Step 1:** Mit `/design` vier Ansichten entwerfen: Fläche „Eingang (n)“ über der Dokumentliste (Führung), „In den Eingang legen“ + „Meine Eingänge“ (Mitarbeit), QR-Anzeige (groß, Takt, Liste der Eingänge, Sperren/Schließen, Zustand „beendet“), Seite `/eingang` am Handy (Formular, gesendet, abgelaufen). Inhalte genau wie Design-Doc, Abschnitt „Oberfläche“.
- [ ] **Step 2:** Ablegen unter `docs/design/<datum>-dokumenten-eingang/` mit README (welche Datei welche Ansicht).
- [ ] **Step 3:** Commit `docs(design): Entwurf Dokumenten-Eingang (LLH-2292)`.

### Task 8: Dokumente-Seite — Mitarbeit und Führung

**Files:**
- Create: `frontend/src/dokumente/EingangFlaeche.tsx`, `frontend/src/dokumente/InDenEingangModal.tsx`, `frontend/src/dokumente/MeineEingaenge.tsx`
- Modify: `frontend/src/pages/DokumentePage.tsx`, `frontend/src/dokumente/DokumentAblegenModal.tsx` (Vorbefüllung aus einem Eingang: Prop `ausEingang?: DocumentInboxItem`, sendet dann `uebernimmEingang`)
- Test: `frontend/src/dokumente/EingangFlaeche.test.tsx`, `frontend/src/dokumente/InDenEingangModal.test.tsx`, Anpassung `DokumentePage.test.tsx`

**Interfaces:**
- Consumes: Task 6; `darfImEinsatzErfassen`, `darfImEinsatzSchreiben`, `istMitarbeit` aus `einsatz/schreibrecht.ts`.
- Produces: `<EingangFlaeche einsatz={…} />` (nur bei `darfImEinsatzSchreiben`, nur bei offenen Einträgen sichtbar), `<MeineEingaenge einsatz={…} />` (nur Mitarbeit), Kopfzeilen-Knopf „QR-Code für Externe“ öffnet `QrAnzeige` aus Task 9 (gesperrt mit Grund, wenn `!qr_ready` oder Spiegel).

- [ ] **Step 1:** Tests: Mitarbeit sieht „In den Eingang legen“ statt gesperrtem „Dokument ablegen“; Führung sieht Fläche „Eingang (2)“ mit Herkunft „Extern: Max Polizist, PI Musterstadt“ und „Anna Muster“; „Übernehmen“ öffnet den Ablege-Dialog mit Titel aus dem Dateinamen (ohne Endung) und sendet an `…/accept`; „Verwerfen“ fragt nach; Fläche fehlt ohne offene Einträge; Beobachter sieht nichts vom Eingang; QR-Knopf gesperrt mit Text „Dieser Server ist nicht über HTTPS erreichbar; Externe könnten ihre Dateien unverschlüsselt senden.“
- [ ] **Step 2:** `mise exec -- pnpm -C frontend vitest run src/dokumente src/pages/DokumentePage` → FAIL.
- [ ] **Step 3:** Implementieren nach Task 7; Muster `meldungen/MeldungVorschlaege.tsx`; Datei öffnen über nativen Download-Anker wie die Dokumentliste (Dateisymbol statt Vorschaubild).
- [ ] **Step 4:** Tests PASS; `mise exec -- pnpm -C frontend lint` PASS.
- [ ] **Step 5:** Commit `feat(frontend): Eingang auf der Dokumente-Seite (LLH-2292)`.

### Task 9: QR-Anzeige

**Files:**
- Create: `frontend/src/dokumente/QrAnzeige.tsx`, `frontend/src/dokumente/qrTakt.ts`
- Test: `frontend/src/dokumente/qrTakt.test.ts`, `frontend/src/dokumente/QrAnzeige.test.tsx`

**Interfaces:**
- Produces: `useQrTakt(einsatzId: number, offen: boolean): { code?: InboxDisplayCode; zustand: 'laedt' | 'aktiv' | 'beendet' | 'fehler'; restSekunden: number; schliessen(): Promise<void>; sperren(): Promise<void>; neuOeffnen(): void }` — öffnet beim Mounten, erneuert nach `renew_in_seconds`, wechselt auf `beendet`, wenn Erneuern 409 liefert oder `valid_until` erreicht ist ohne neuen Code; schließt beim Unmount per `schliesseQrAnzeige` (Fehler still). `<QrAnzeige einsatz onClose />` als Vollbild-Modal: `QRCodeSVG` mit `dokumentEingangAdresse(code)`, Countdown `m:ss`, Liste der Eingänge seit `geoeffnet_at` mit `origin: external` aus `einsatzKeys.dokumentEingang` (Stelle, Zeit).

- [ ] **Step 1:** Vitest mit Fake-Timern: `erneuert_nach_renew_in_seconds`, `zeigt_beendet_wenn_code_nicht_mehr_kommt` (Erneuern → 409), `sperren_ruft_lock_und_schliesst`, `unmount_ruft_close`, Countdown-Format `7:12`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(frontend): QR-Anzeige mit wechselndem Code (LLH-2292)`.

### Task 10: Seite für Externe `/eingang`

**Files:**
- Create: `frontend/src/extern/DokumentEingangPage.tsx`
- Modify: `frontend/src/App.tsx` (Route `EINGANG_PFAD` neben `EXTERN_PFAD`, lazy), Wächter für öffentliche Routen, falls einer sie aufzählt
- Test: `frontend/src/extern/DokumentEingangPage.test.tsx`

**Interfaces:**
- Consumes: `pruefeEingangCode`, `sendeAnEingang`; Code aus `window.location.hash` (ohne `#`), neu lesen bei `hashchange`.

- [ ] **Step 1:** Tests: ungültiger Code → „Dieser Code gilt nicht mehr. Lassen Sie sich den aktuellen Code zeigen.“; „Senden“ gesperrt ohne Name/Stelle/Datei; zwei Dateien → zwei Anfragen, je Fortschritt; danach „Danke, angekommen. Weitere Datei senden?“ mit erhaltenen Name/Stelle im Zustand (nicht im Speicher); 401 beim Senden → Abgelaufen-Text; Datei-Eingabe trägt `accept` = `DOKUMENT_ACCEPT` und einen zweiten Knopf mit `capture="environment"`; kein Zugriff auf `localStorage`/`sessionStorage` (Spy).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implementieren nach Task 7, Rahmen wie `extern/LagebildExternPage.tsx`.
- [ ] **Step 4:** PASS; Lint PASS.
- [ ] **Step 5:** Commit `feat(frontend): Seite für Externe zum Hochladen (LLH-2292)`.

### Task 11: Doku und e2e

**Files:**
- Modify: `docs/anwender/kapitel/dokumente.md`, `docs/anwender/kapitel/rechte-im-einsatz.md`, `docs/anwender/README.md`; Create `docs/anwender/kapitel/dateien-von-externen.md` (Kapitelform nach `docs/anwender/AGENTS.md`)
- Modify: `docs/architektur/05-…`, `06-…`, `08-…`, `12-…` (Mitänderungsregel `docs/architektur/AGENTS.md`), Betriebsdoku des Schalters (wo `einwurf_allow_http` beschrieben ist)
- Create: `frontend/e2e/dokument-eingang.spec.ts` (Regeln `frontend/e2e/AGENTS.md`)

- [ ] **Step 1:** e2e: Führung öffnet QR-Anzeige (Server mit Schalter), Code aus der Anzeige lesen, zweiter Kontext ohne Sitzung öffnet `/eingang#code`, lädt ein JPEG hoch; Führung sieht es in „Eingang (1)“ und übernimmt; es steht in der Dokumentliste. Lauf: `mise exec -- pnpm -C frontend exec playwright test e2e/dokument-eingang.spec.ts --trace off` → PASS.
- [ ] **Step 2:** Kapitel schreiben; Bilder mit `pnpm doku:bilder`, wo fotografierte Ansichten sich ändern.
- [ ] **Step 3:** `bash scripts/check-architektur.sh` und Doku-Wächter (Schritte aus `check-all.sh` Bündel `schnell`) PASS.
- [ ] **Step 4:** Commit `docs: Dokumenten-Eingang in Anwender- und Architekturdoku (LLH-2292)`.

### Task 12: Gates, Bilder, PR

- [ ] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf, ggf. im Hintergrund) → grün.
- [ ] **Step 2:** Review nach Ermessen: Anlass „Eingaben von außen“ und „Berechtigung“ → ein Review-Agent mit `references/review-pruefliste.md`, Diff `origin/alpha...HEAD`, Design-Doc, Plan.
- [ ] **Step 3:** Bilder der Änderung (Skill `verify` bzw. Wegwerf-Spec im Bildlauf): Fläche „Eingang“, Mitarbeit-Dialog, QR-Anzeige, Seite `/eingang` am Handy (Formular, abgelaufen).
- [ ] **Step 4:** Plan vollständig abhaken, push, PR gegen `alpha` mit Bildern und „Geprüft“; Zunder `review` + `pr_url`.
