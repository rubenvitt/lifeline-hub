# Uploads begrenzen (LLH-2188) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dateinamen begrenzen, Uploads je Konto und nach Mindestdurchsatz drosseln, Uploads unter
einem Mindestplatz abweisen und die Einsatzleitung bei viel Speicher je Einsatz hinweisen.

**Architecture:** Dateiname und Kartenhintergrund werden an ihren bestehenden Prüfstellen
begrenzt. Alles andere sitzt in der einen Upload-Middleware `transfer::upload_grenze`, die dafür
die `AppState` bekommt: Konto bestimmen, Platz prüfen, Platz je Konto, gemeinsamer Platz,
Durchsatz-Body, nach 2xx der Speicherhinweis. Platzquelle und Grenzen liegen in einem neuen Modul
`src/speicher.rs` und reisen als Feld in `AppState`.

**Tech Stack:** Rust (axum 0.8, tokio, sqlx/SQLite, `fs4`), React/TypeScript (antd), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-nuaecp0s-uploads-begrenzen-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/nuaecp0s3w3pfa03tar75qns

## Global Constraints

- Werte: `DATEINAME_MAX = 255` (Zeichen, nicht getrimmt), Kartenbild `NAME_MAX = 200`,
  `ECKEN_JSON_MAX = 2048` Bytes, `MAX_UPLOADS_JE_KONTO = 2`, `MAX_GLEICHZEITIGE_UPLOADS = 4`
  (unverändert), `DURCHSATZ_FENSTER = 60 s`, `MINDEST_BYTES_JE_FENSTER = 64 * 1024`,
  Mindestplatz-Vorgabe 1024 MiB, Hinweisgrenze-Vorgabe 2048 MiB.
- Statuscodes: Dateiname/Name/Ecken 400 (`AppError::Validation`), dritter Upload eines Kontos 429
  (`AppError::TooManyRequests`) mit `Retry-After: 5`, Durchsatz 408, Platz 503
  (`AppError::ServiceUnavailable`) **ohne** `Retry-After`.
- Meldungen wörtlich:
  - „Dateiname darf höchstens 255 Zeichen lang sein“
  - „Du lädst bereits zwei Dateien hoch – bitte warten, bis eine fertig ist.“
  - „Upload abgebrochen: die Verbindung lieferte zu wenig Daten (unter 64 KiB pro Minute).“
  - „Auf dem Server ist zu wenig Speicherplatz frei ({frei} MiB frei, mindestens {noetig} MiB
    nötig). Bitte die Verwaltung informieren.“
  - Hinweistitel „Viel Speicher belegt“.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“); Prosa,
  Kommentare, Commit-Nachrichten und Testnamen deutsch.
- Startoptionen: `--upload-mindestplatz-mib` (env `LIFELINE_UPLOAD_MINDESTPLATZ_MIB`, 1024) und
  `--einsatz-speicher-hinweis-mib` (env `LIFELINE_EINSATZ_SPEICHER_HINWEIS_MIB`, 2048).
- Kein prozessweiter `OnceLock`-Setzer (Tests laufen in Bündeln, `src/AGENTS.md`,
  „Integrationstests in Bündeln“); Grenzen reisen in `AppState` bzw. `RouterOptionen`.
- Neue Testdateien unter `tests/` brauchen eine `#[path]`-Zeile in `tests/buendel_lage/main.rs`.
- Commit-Body jeder Aufgabe trägt `Zunder: https://zunder.rubeen.dev/#/aufgabe/nuaecp0s3w3pfa03tar75qns`
  und die Attribution der Sitzung.
- Rust-Tests einzeln: `cargo test --test buendel_lage <datei>::` bzw. `cargo test --lib <pfad>`.
  Frontend: `mise exec -- pnpm -C frontend exec vitest run <datei>`.

## Review Focus

1. **Mehrfeld-Upload mit Virenscan zwischen den Feldern** (ETB, generisch): die Scanzeit darf nicht
   als langsamer Client zählen → Unit-Test „Pause des Lesers zählt nicht“ (Task 3).
2. **Upload ohne `Content-Length`** (chunked): die Platzschranke rechnet mit `UPLOAD_BODY_MAX` →
   Unit-Test für `speicher::benoetigt` (Task 5).
3. **Platz nicht messbar** (Pfad weg, kein Recht): Upload geht durch → Unit-Test mit
   `Platzquelle::Verzeichnis` auf nicht vorhandenen Pfad (Task 5).
4. **Abgebrochener Upload gibt den Konto-Platz zurück**: sonst ist das Konto nach zwei Abbrüchen
   dauerhaft gesperrt → Integrationstest bricht ab und lädt danach erfolgreich hoch (Task 4).
5. **Name mit Umlauten an der Grenze**: 255 Zeichen mit „ü“ (mehr als 255 Bytes) wird angenommen
   → Unit-Test in `anhang` und Spiegel im Frontend (Task 1).

---

### Task 1: Dateiname begrenzen

**Files:**
- Modify: `src/anhang/mod.rs` (Konstante, `ermittle_mime_aus`, Unit-Tests)
- Modify: `frontend/src/api/eingabegrenzen.ts`, `tests/eingabegrenzen_spiegel.rs`
- Modify: `frontend/src/components/DateiFeld.tsx`, `frontend/src/components/DateiFeld.test.tsx`
- Modify: `frontend/src/etb/Schnellerfassung.tsx` (Dateiwahl) und ihr Test
- Create: `tests/upload_grenzen.rs` (+ `#[path]`-Eintrag in `tests/buendel_lage/main.rs`)

**Interfaces:**
- Produces: `pub const anhang::DATEINAME_MAX: usize = 255`;
  `pub fn anhang::pruefe_dateiname(dateiname: &str) -> Result<(), AppError>`; TS
  `export const DATEINAME_MAX = 255;` in `eingabegrenzen.ts`; Testdatei `tests/upload_grenzen.rs`
  mit lokalem Helfer `multipart(dateiname, daten) -> Vec<u8>` (Muster `tests/transfer_grenzen.rs`).

- [x] **Step 1: Failing Tests schreiben**
  - Unit (`src/anhang/mod.rs`): `dateiname_mit_255_zeichen_ist_erlaubt` (`"ü".repeat(251) + ".jpg"`
    → `Ok`), `dateiname_mit_256_zeichen_ist_400` (`"a".repeat(252) + ".jpg"` → `Validation` mit
    genau der Meldung), `ermittle_mime_aus_prueft_den_namen_zuerst` (256 Zeichen mit `.exe` →
    Meldung zum Namen, nicht zum Typ).
  - Integration `tests/upload_grenzen.rs`: `zu_langer_dateiname_ist_400` am generischen
    `POST /api/incidents/{e}/attachments` und an `POST …/damages/{s}/attachments` (Body enthält
    die Meldung, keine `anhang`-Zeile); `dateiname_an_der_grenze_wird_angenommen` (255 → 201,
    `MINI_JPEG`).
  - Spiegel: `("DATEINAME_MAX", anhang::DATEINAME_MAX)` in `backend()`.
  - Frontend: `DateiFeld.test.tsx` „lehnt einen Dateinamen über 255 Zeichen vorab ab“ (Meldung
    sichtbar); Schnellerfassung-Test „weist eine Datei mit zu langem Namen bei der Wahl ab“.
- [x] **Step 2: Tests laufen lassen, alle rot.**
- [x] **Step 3: Umsetzen.** `pruefe_dateiname` zählt `chars().count()` ohne Trimmen; erster Aufruf
  in `ermittle_mime_aus`. Frontend zählt `[...name].length` (Unicode-Skalare wie der Server);
  `DateiFeld` bekommt eine zweite Regel mit der Server-Meldung, Schnellerfassung einen weiteren
  Grund „{gekürzter Name …}: Dateiname darf höchstens 255 Zeichen lang sein“ (den Namen in der
  Meldung auf 40 Zeichen + „…“ kürzen, sonst sprengt er die Zeile).
- [x] **Step 4: Tests grün** (`cargo test --lib anhang::`, `cargo test --test buendel_lage upload_grenzen::`,
  `cargo test --test buendel_personen eingabegrenzen_spiegel::`, Vitest beider Dateien).
- [x] **Step 5: Commit** `fix: Dateiname von Anhängen auf 255 Zeichen begrenzen (LLH-2188)`.

### Task 2: Kartenhintergrund: Name und Ecken

**Files:**
- Modify: `src/karte_hintergrundbild/mod.rs` (Konstanten, `pruefe_ecken` → `normalisiere_ecken`)
- Modify: `src/routes/karte_hintergrundbild.rs` (Upload und `PATCH`)
- Modify: `frontend/src/api/eingabegrenzen.ts`, `tests/eingabegrenzen_spiegel.rs`
- Modify: das Namensfeld des Kartenbilds im Frontend (`maxLength`), falls es eins gibt
  (`grep -rn "background-images\|hintergrundbild" frontend/src --include=*.tsx`)
- Test: `tests/upload_grenzen.rs`

**Interfaces:**
- Produces: `pub const karte_hintergrundbild::NAME_MAX: usize = 200`,
  `pub const karte_hintergrundbild::ECKEN_JSON_MAX: usize = 2048`,
  `pub fn karte_hintergrundbild::normalisiere_ecken(ecken_json: &str) -> Result<String, AppError>`;
  TS `KARTE_BILD_NAME_MAX = 200`.

- [x] **Step 1: Failing Tests**
  - Unit: `normalisiert_ecken_ohne_leerraum` (`" [ [1, 2],[3.5,4],[5,6] ,[7,8]] "` →
    `"[[1.0,2.0],[3.5,4.0],[5.0,6.0],[7.0,8.0]]"`), `ecken_ueber_2048_bytes_sind_400`,
    `drei_ecken_sind_400` (bisheriges Verhalten).
  - Integration: `kartenbild_name_ueber_200_zeichen_ist_400` (Feld `name`); 
    `kartenbild_name_aus_dateiname_wird_gekuerzt` (kein Feld `name`, Dateiname 250 Zeichen + `.png`
    → 201, `name` in der Antwort hat 200 Zeichen); `ecken_werden_normalisiert_gespeichert` (Upload
    mit Leerraum → `ecken_json` aus der Liste in Normalform); dasselbe für `PATCH` mit Name 201 → 400
    und Ecken mit Leerraum → Normalform.
  - Spiegel: `("KARTE_BILD_NAME_MAX", karte_hintergrundbild::NAME_MAX)`.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.** Getippter `name` über `routes::support::optional_max`/`hoechstens`
  (getrimmt, 400, Feldname „Name“); Name aus `file_name()` mit `chars().take(NAME_MAX)` wie
  `routes::karte_fremdebene`. `normalisiere_ecken`: Längenprüfung auf Bytes vor dem Parsen, dann
  `Vec<[f64; 2]>`, genau vier, jede Zahl `is_finite`, Rückgabe `serde_json::to_string`. Beide
  Schreibwege speichern den Rückgabewert statt des Rohtexts.
- [x] **Step 4: grün.**
- [x] **Step 5: Commit** `fix: Name und Ecken des Kartenhintergrunds begrenzen (LLH-2188)`.

### Task 3: Mindestdurchsatz statt Leerlauf-Frist für Uploads

**Files:**
- Modify: `src/transfer.rs` (`LeerlaufBody` → `DurchsatzBody`, Konstanten, Unit-Tests,
  `UploadGrenze`)
- Modify: `src/app.rs` (`RouterOptionen`, Bau der `UploadGrenze`)
- Modify: `src/zulassung.rs` (Rustdoc-Verweis), `frontend/src/api/archivEinspielen.ts` (Kommentar)
- Test: `tests/upload_grenzen.rs`

**Interfaces:**
- Produces: `pub const transfer::DURCHSATZ_FENSTER: Duration` (60 s),
  `pub const transfer::MINDEST_BYTES_JE_FENSTER: usize` (64 KiB);
  `UploadGrenze::neu(max_gleichzeitig: usize, fenster: Duration, mindest_bytes: usize) -> Self`;
  `RouterOptionen::upload_durchsatz: Option<(Duration, usize)>` (Test-Hebel, `None` = Vorgabe).
  `LEERLAUF_FRIST` bleibt nur für `DownloadGrenze`.

- [x] **Step 1: Failing Unit-Tests** (pausierte Tokio-Uhr, Muster der bestehenden Leerlauf-Tests in
  `src/transfer.rs`): `ohne_daten_bricht_nach_dem_fenster_ab`,
  `troepfeln_unter_dem_mindestdurchsatz_bricht_ab` (1 Byte alle 59 s),
  `genug_daten_je_fenster_laeuft_weiter` (64 KiB je 50 s über 5 Fenster),
  `pause_des_lesers_zaehlt_nicht` (Leser liest ein Stück, pausiert 5 min ohne zu pollen, Client
  liefert danach 64 KiB innerhalb von 60 s → kein Fehler).
  Integration `upload_unter_mindestdurchsatz_ist_408`: Router mit
  `upload_durchsatz: Some((300 ms, 1024))`, Body liefert 10 Bytes und hängt dann → 408 mit der
  Meldung; `gedrosselter_upload_ueber_dem_mindestdurchsatz_geht_durch` mit derselben Option.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.** `DurchsatzBody` hält `fenster_start: Instant`, `bytes_im_fenster: usize`,
  `zuletzt_ready: Option<Instant>` und den Wecker auf `fenster_start + fenster`. Regeln:
  - Beim Eintritt in `poll_frame`: Wenn `zuletzt_ready` gesetzt ist, die Zeit seitdem auf
    `fenster_start` aufschlagen, Wecker neu stellen, `zuletzt_ready = None`.
  - Bei `Ready(Some(Ok(frame)))`: Datenlänge addieren. Ist das Fenster abgelaufen und sind genug
    Bytes da, neues Fenster ab jetzt. `zuletzt_ready = Some(now)`.
  - Bei `Ready(None)` oder Fehler: durchreichen.
  - Bei `Pending` und abgelaufenem Wecker: genug Bytes → neues Fenster, neu stellen, `Pending`;
    sonst `abgelaufen` setzen und den Fehler liefern (wie heute).
  Meldung der Middleware wird die neue 408-Meldung. `build_router_mit` baut die `UploadGrenze` aus
  `opt.upload_durchsatz.unwrap_or((DURCHSATZ_FENSTER, MINDEST_BYTES_JE_FENSTER))`.
  Verweise: `zulassung.rs` nennt `DURCHSATZ_FENSTER`, `archivEinspielen.ts` den Mindestdurchsatz.
- [x] **Step 4: grün** (`cargo test --lib transfer::`, `cargo test --test buendel_lage upload_grenzen:: transfer_grenzen::`).
- [x] **Step 5: Commit** `fix: Uploads brauchen 64 KiB je Minute statt nur Lebenszeichen (LLH-2188)`.

### Task 4: Höchstens zwei Uploads je Konto

**Files:**
- Modify: `src/transfer.rs` (Zustand `UploadWaechter`, Zähler je Konto, Middleware-Ablauf)
- Modify: `src/app.rs` (`from_fn_with_state(UploadWaechter { app: state.clone(), grenze })`)
- Modify: `tests/transfer_grenzen.rs` (`eine_upload_grenze_ueber_alle_upload_routen` mit zwei Konten)
- Test: `tests/upload_grenzen.rs`

**Interfaces:**
- Consumes: `UploadGrenze::neu` aus Task 3 (bekommt `max_je_konto: usize` als zweiten Parameter:
  `neu(max_gleichzeitig, max_je_konto, fenster, mindest_bytes)`).
- Produces: `pub const transfer::MAX_UPLOADS_JE_KONTO: usize = 2`;
  `#[derive(Clone)] pub struct transfer::UploadWaechter { pub app: AppState, pub grenze: UploadGrenze }`;
  `pub async fn transfer::upload_grenze(State(w): State<UploadWaechter>, req: Request, next: Next) -> Response`.

- [x] **Step 1: Failing Tests**
  - `fuenf_langsame_uploads_eines_kontos_sperren_andere_nicht` (Akzeptanz): Konto `zweite`
    (`common::benutzer_anlegen`, in den Einsatz mit `common::rolle_setzen(…, "mitarbeit")`)
    startet fünf hängende Uploads (Helfer `haengend` wie in `tests/transfer_grenzen.rs`); genau
    zwei hängen, drei antworten 429 mit `Retry-After: 5` und der Meldung. Währenddessen lädt
    `admin` eine Datei hoch → 201.
  - `abgebrochene_uploads_geben_den_kontoplatz_zurueck`: zwei hängende Uploads von `admin`
    abbrechen, danach dritter Upload von `admin` → 201 (Wiederholschleife mit Frist wie im
    bestehenden Test).
  - `ohne_sitzung_401_ohne_platz`: Upload ohne Cookie → 401.
  - Bestehenden Test auf zwei Konten umstellen (je zwei Routen), Erwartung 503 bleibt.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.** Middleware: `req.into_parts()`, `CurrentUser::from_request_parts(&mut
  parts, &w.app)` (Fehler direkt als Antwort), Konto-Platz (Zähler in
  `Arc<Mutex<HashMap<i64, usize>>>`, Wächterobjekt mit `Drop` zählt herunter und entfernt bei 0),
  dann gemeinsamer Platz, dann `Request::from_parts` mit `DurchsatzBody`. Beide Wächter leben bis
  nach `next.run`. Task 5 schiebt die Platzprüfung zwischen Konto bestimmen und Konto-Platz.
- [x] **Step 4: grün** (beide Testdateien, `cargo test --test buendel_… zulassung_guard::` laut
  `tests/buendel_*/main.rs`).
- [x] **Step 5: Commit** `fix: höchstens zwei gleichzeitige Uploads je Konto (LLH-2188)`.

### Task 5: Mindestplatz als harte Schranke

**Files:**
- Create: `src/speicher.rs` (`pub mod speicher;` in `src/lib.rs`)
- Modify: `src/app.rs` (`AppState::speicher`), `src/main.rs` (Bau aus der Config),
  `src/config.rs` (zwei Optionen), jede Inline-Konstruktion von `AppState`
  (`grep -rn "AppState {" src tests`, 16 Stellen, `speicher: Default::default()`),
  `tests/common/mod.rs::test_state`
- Modify: `src/transfer.rs` (Prüfung in der Middleware)
- Test: `tests/upload_grenzen.rs`, Unit-Tests in `src/speicher.rs`

**Interfaces:**
- Produces:
  - `pub enum speicher::Platzquelle { Verzeichnis(PathBuf), Fest(u64) }` mit
    `pub fn frei(&self) -> std::io::Result<u64>`.
  - `#[derive(Clone, Debug)] pub struct speicher::Speichergrenzen { pub platz: Platzquelle,
    pub mindestplatz: u64, pub einsatz_hinweis_ab: u64 }`, `Default` = `Fest(u64::MAX)`,
    Mindestplatz 0, Hinweis `2048 MiB`.
  - `pub fn speicher::Speichergrenzen::aus_config(db_path: &str, mindestplatz_mib: u64, hinweis_mib: u64) -> Self`
    (Verzeichnis = Elternverzeichnis von `db_path`, leer → `.`).
  - `pub fn speicher::benoetigt(headers: &HeaderMap) -> u64` (`Content-Length`, sonst
    `UPLOAD_BODY_MAX`).
  - `pub fn speicher::pruefe_platz(grenzen: &Speichergrenzen, benoetigt: u64) -> Result<(), AppError>`.
  - `AppState { …, pub speicher: speicher::Speichergrenzen }`.

- [x] **Step 1: Failing Tests**
  - Unit: `benoetigt_nimmt_content_length`, `benoetigt_ohne_angabe_ist_upload_body_max`,
    `zu_wenig_platz_ist_503_mit_zahlen` (Fest(100 MiB), Mindest 1024 MiB → Meldung mit „100 MiB
    frei“ und „mindestens 1024 MiB“), `genug_platz_ist_ok`,
    `nicht_messbarer_platz_laesst_durch` (Verzeichnis auf nicht vorhandenen Pfad → `Ok`),
    `aus_config_nimmt_das_db_verzeichnis` (`"/var/lib/x/lifeline.db"` → `/var/lib/x`,
    `"lifeline.db"` → `.`).
  - Integration `unter_mindestplatz_wird_nichts_gespeichert` (Akzeptanz, `common::setup_mit_state`
    mit `Fest(100 MiB)`/1024 MiB): 503, Meldung mit beiden Zahlen, kein `Retry-After`,
    `SELECT COUNT(*) FROM anhang` bleibt 0.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.** Platzprüfung in der Middleware direkt nach dem Konto, vor dem
  Konto-Platz. Messfehler: `tracing::warn!` und durchlassen. Config-Felder
  `upload_mindestplatz_mib: u64` (1024) und `einsatz_speicher_hinweis_mib: u64` (2048) mit
  deutschem Doc-Kommentar wie die ClamAV-Optionen.
- [x] **Step 4: grün** (`cargo test --lib speicher::`, `upload_grenzen::`, `cargo build`).
- [x] **Step 5: Commit** `fix: Uploads unter dem Mindestplatz abweisen (LLH-2188)`.

### Task 6: Speicherhinweis an die Einsatzleitung

**Files:**
- Modify: `src/benachrichtigung/mod.rs` (Art, Stufe), `src/benachrichtigung/text.rs` (Titel),
  weitere Stellen, die der Compiler oder `check_listen_entsprechen_dem_katalog` verlangt
  (etwa `src/instanz/spiegel/schema.rs`)
- Create: `migrations/0402_benachrichtigung_speicher_kontingent.sql` (Neubau nach Muster 0398, Art
  `speicher_kontingent` in der CHECK-Liste; Nummer vor dem Commit mit `scripts/check-migrationen.sh`
  gegen `origin/alpha` prüfen)
- Modify: `src/speicher.rs` (Summe und Hinweis), `src/transfer.rs` (Aufruf nach 2xx)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.ts`, generierte Typen
  (`scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten)
- Test: `tests/upload_grenzen.rs`

**Interfaces:**
- Consumes: `Speichergrenzen::einsatz_hinweis_ab` (Task 5), `UploadWaechter.app` (Task 4).
- Produces: `BenachrichtigungArt::SpeicherKontingent` => `"speicher_kontingent"` (Stufe `Hinweis`,
  keine Org-Art); `pub async fn speicher::einsatz_belegt(pool: &SqlitePool, einsatz_id: i64) ->
  Result<i64, sqlx::Error>`; `pub async fn speicher::hinweis_pruefen(state: &AppState, einsatz_id: i64)`
  (loggt Fehler, gibt nichts zurück).

- [x] **Step 1: Failing Tests**
  - `einsatz_belegt_zaehlt_alle_datei_tabellen`: je eine Zeile in `anhang`, `karte_hintergrundbild`,
    `uhs_plan`, `karte_fremdebene_daten` und `karte_fremdebene_stand` des Einsatzes plus eine Datei
    eines **anderen** Einsatzes → Summe nur der eigenen.
  - `speicherhinweis_einmal_an_die_einsatzleitung` (`setup_mit_state`, `einsatz_hinweis_ab = 1`):
    `admin` (Einsatzleitung, lädt selbst hoch) lädt zwei Dateien → genau eine Zeile
    `benachrichtigung` mit `art = 'speicher_kontingent'` für `admin`; Konto `zweite` als
    `mitarbeit` → keine Zeile.
  - `unter_der_hinweisgrenze_kein_hinweis` (Vorgabe 2 GiB) → keine Zeile.
  - `ein_fehlgeschlagener_upload_prueft_nicht` (400 wegen Dateiname, Grenze 1) → keine Zeile.
- [x] **Step 2: rot.**
- [x] **Step 3: Umsetzen.**
  - Art nach `src/AGENTS.md`, „Benachrichtigungen“: Variante, Stufe `Hinweis`, Titel „Viel Speicher
    belegt“, Migration, Frontend-Katalog `{ name: 'Viel Speicher belegt', stufe: 'hinweis',
    org: false, einstellbar: true }`, Codegen.
  - `einsatz_belegt`: eine Abfrage mit Summe über die fünf Quellen (`anhang.groesse`,
    `karte_hintergrundbild.groesse`, `uhs_plan.groesse`, `length(karte_fremdebene_daten.geojson)`
    und die GeoJSON-Spalte von `karte_fremdebene_stand` über `karte_fremdebene.einsatz_id`).
  - `hinweis_pruefen`: `einsatz_belegt >= einsatz_hinweis_ab` und keine Zeile
    `benachrichtigung` mit `einsatz_id` und `art = 'speicher_kontingent'` → `benachrichtigung::melden`
    mit `Anlass::neu(einsatz_id, SpeicherKontingent, Bezug::neu(BezugTyp::Einsatz, einsatz_id))
    .an(Adressat::Einsatzleitung)`, ohne `von`.
  - Middleware: nach `next.run`, wenn Status 2xx und der Pfadparameter `id` einer
    `/api/incidents/{id}/…`-Route als `i64` lesbar ist (aus `parts` vor dem Weiterreichen
    gelesen), `hinweis_pruefen` abwarten (nicht `spawn`, damit Tests deterministisch sind).
- [x] **Step 4: grün** (`upload_grenzen::`, `cargo test --lib benachrichtigung::`,
  `cargo test --lib db::` für die CHECK-Liste, `scripts/check-typ-codegen.sh`, Vitest des Katalogs).
- [x] **Step 5: Commit** `feat: Speicherhinweis an die Einsatzleitung je Einsatz (LLH-2188)`.

### Task 7: Regeln und Doku

**Files:**
- Modify: `src/AGENTS.md` (neuer Abschnitt „Backend — Upload-Grenzen (LLH-2188)“ nach
  „Eingabegrenzen“), Tabelle der Wurzel-`AGENTS.md` bleibt (kein neuer Bereich)
- Modify: `docs/architektur/05-bausteinsicht.md` (Zeile `src/transfer.rs`, neue Zeile `src/speicher.rs`)
- Prüfen: `docs/architektur/AGENTS.md` (Mitänderungsregel), `docs/anwender/AGENTS.md` (zählt ein
  Kapitel Hinweisarten oder Upload-Fehler auf? `grep -rn "Auftrag abgelehnt\|zu groß" docs/anwender`)

- [x] **Step 1: Abschnitt in `src/AGENTS.md`** mit genau diesen Regeln: Dateiname nur über
  `anhang::ermittle_mime_aus`; Plätze, Durchsatz, Platzschranke und Speicherhinweis einer neuen
  Upload-Route allein über `transfer::upload_grenze` (Routen mit Body-Grenze über 4 MiB, Wächter
  `tests/zulassung_guard.rs`; Logo und kleine Importe bewusst ohne); eine neue Tabelle mit
  Datei-Bytes eines Einsatzes kommt in `speicher::einsatz_belegt`; Grenzwerte als Konstanten in
  `transfer` bzw. Startoptionen in `speicher`; Verweis auf das Design-Doc.
- [x] **Step 2: Bausteinsicht** nachziehen; Anwenderdoku nur, wenn Step-Prüfung einen Treffer hat.
- [x] **Step 3: Prettier/Format** für berührte Frontend-Dateien (`scripts/check-fmt.sh`).
- [x] **Step 4: Commit** `docs: Upload-Grenzen in Regeln und Bausteinsicht (LLH-2188)`.

### Task 8: Gates

- [x] **Step 1:** `./scripts/check-all.sh --geaendert --ohne-e2e` (ein Aufruf, ohne `| tail`),
  Ergebnis festhalten.
- [x] **Step 2:** Rote Gates nach „Drei Runden, dann der Mensch“ beheben, je Fix ein Commit.
- [x] **Step 3:** Plan vollständig abhaken.
