# Review-Zugang der Helfer-App — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Testserver mit dem Startschalter `LIFELINE_REVIEW_ZUGANG_CODE` hält selbst einen
Einsatz mit einer Helfer-Einladung ohne Ablauf und bestätigt Anmeldungen darüber ohne
Einsatzleitung, damit eine App-Store-Einreichung der Helfer-App keinen Handgriff während der
Review mehr braucht.

**Architecture:** Ein neues Modul `src/helfer/review_zugang.rs` trägt alles: den Schalter (nur der
Hash des Codes, im `AppState`), das Einrichten und Halten (`sichern`, beim Start und alle 60 s),
die Vorbestätigung nach dem Einlösen und den Beispielauftrag. Die Marke `review_zugang` an
`helfer_einladung` macht aus einer Einladung die Review-Einladung und aus ihrem Einsatz den
Review-Einsatz; ein gemeinsamer SQL-Baustein nimmt ihn überall aus, wo Demo-Einsätze die Instanz
nicht verlassen. Das Store-Skript trägt den Zugang aus einem Geheimnis in leere Review-Notizen ein.

**Tech Stack:** Rust (axum, sqlx/SQLite, tokio), React/TypeScript (antd, vitest), Node-Skript
(`node:test`), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md`

**Zunder:** https://zunder.rubeen.dev/#/aufgabe/wfgllaqqehhq98bm86sni1ov (LLH-2405)

## Global Constraints

- Schalter: `--review-zugang-code` / `LIFELINE_REVIEW_ZUGANG_CODE`, Typ `Option<GeheimesPasswort>`,
  Vorgabe leer; gesetzt heißt eingeschaltet. Gelesen nur in `src/config.rs`
  (`tests/env_config_guard.rs`).
- Der Code steht in keinem Log, keiner Fehlermeldung, keiner Zusammenfassung und nicht im Repo;
  der Server hält nach dem Start nur seinen SHA-256 (`geraet::code::hash`).
- Die Marke `helfer_einladung.review_zugang` setzt nur `src/helfer/review_zugang.rs`. Die
  Zeichenfolge `review_zugang = 1` kommt in keiner anderen Datei unter `src/` vor.
- `bestaetigung::bestaetigen` rufen nur `src/routes/helfer.rs` und `src/helfer/review_zugang.rs`.
- Die Marke allein bestätigt nie: jede automatische Bestätigung prüft in ihrer Transaktion
  „Schalter gesetzt“ und „Kopplung stammt aus einer nicht widerrufenen Einladung mit Marke am
  Einsatz der Kopplung“.
- Feste Werte: Bezeichnung des Einsatzes „App-Review (Testzugang)“, Einheit „Review-Team“,
  `laeuft_ab_at = '9999-12-31 23:59:59'`, Grabstein `review-widerrufen-<id>`, Takt 60 s,
  Bestätigung 2 s nach dem Einlösen, Beispielauftrag 30 s danach.
- Bezeichner: Fachbegriffe deutsch, Technik englisch; neues Wire-Feld `review_access`
  (`AGENTS.md`, „Bezeichner-Sprache“). Zeiten UTC `%Y-%m-%d %H:%M:%S` (ADR-0012).
- Migration nur anhängen: `migrations/0424_helfer_review_zugang.sql` (`migrations/AGENTS.md`).
- Jede Aufgabe test-first (`superpowers:test-driven-development`), Commit je Aufgabe, deutsch, mit
  der Zeile `Zunder: https://zunder.rubeen.dev/#/aufgabe/wfgllaqqehhq98bm86sni1ov`.
- Vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`, ohne `| tail`.

## Review Focus

1. **Wiederöffnen eines abgeschlossenen Review-Einsatzes:** `einladung::widerrufe_offene`
   widerruft die Review-Einladung ohne Grabstein. Erwartet: der nächste `sichern` richtet denselben
   Code wieder ein, ohne am `UNIQUE (code_hash)` zu scheitern (Test in Aufgabe 2).
2. **Die Leitung ist schneller als der Automat:** bestätigt oder lehnt sie in den 2 Sekunden ab,
   schreibt der Automat nichts (kein zweiter ETB-Eintrag, kein Auftrag nach einer Ablehnung)
   (Test in Aufgabe 3).
3. **Schalter leer oder nur Leerzeichen** (`LIFELINE_REVIEW_ZUGANG_CODE=`): aus, kein Abbruch.
   Ein Code mit Bindestrich und Kleinbuchstaben ergibt denselben Hash wie die Eingabe in der App
   (Test in Aufgabe 1).
4. **Abmelden oder Einsatzende vor dem Beispielauftrag:** kein Auftrag, kein Fehler im Log über
   WARN hinaus (Test in Aufgabe 3).
5. **Frische Instanz ohne System-Admin beim Start:** `sichern` warnt und richtet nichts ein, der
   Start läuft weiter, ein späterer Lauf richtet ein (Test in Aufgabe 2).

---

## Dateien

| Datei | Verantwortung |
| --- | --- |
| `migrations/0424_helfer_review_zugang.sql` (neu) | Spalte `review_zugang` |
| `src/helfer/review_zugang.rs` (neu) | Schalter, `sichern`, Vorbestätigung, Beispielauftrag, SQL-Baustein „Review-Einsatz“ |
| `src/helfer/mod.rs` | `pub mod review_zugang;` |
| `src/config.rs`, `src/main.rs`, `src/app.rs` | Schalter lesen, prüfen, in den `AppState`, Start und Takt |
| `src/helfer/einladung.rs` | `review_access` in der Anzeige |
| `src/helfer/bestaetigung.rs` | `ortungsgeraet_satz` für das Modul sichtbar |
| `src/routes/helfer.rs` | Haken nach dem Einlösen, 409 an den zwei Einladungsrouten |
| `src/einsatz/mod.rs` | SQL-Baustein `verlaesst_instanz_sql!` |
| `src/instanz/spiegel/{liefern,hinweis,lebensende}.rs`, `src/instanz/fuehrung/repo.rs`, `src/einsatz/repo.rs`, `src/einsatz/archiv.rs` | Baustein statt `demo_import`-Literal |
| `tests/helfer_review_zugang.rs` (neu), `tests/buendel_kraefte/main.rs` | Integrationstests |
| `frontend/src/pages/einstellungen/EinsatzHelfer.tsx` (+ Test), generierte Typen | Hinweis statt Knöpfen |
| `scripts/ios/appstore-vorbereiten.mjs` (+ Test), `.github/workflows/ios-helfer.yml`, `ios/Helfer/Store/de-DE/review-notizen.txt` | Zugang aus dem Geheimnis |
| `docs/architektur/entscheidungen/ADR-0158-…md` (neu), ADR-0154, `src/AGENTS.md`, `docs/betrieb/*` | Regeln und Betrieb |

---

### Task 1: Marke, Schalter und Weg in den `AppState`

**Files:**
- Create: `migrations/0424_helfer_review_zugang.sql`, `src/helfer/review_zugang.rs`
- Modify: `src/helfer/mod.rs`, `src/config.rs`, `src/app.rs` (Feld `review_zugang` in `AppState`,
  Test-State bei Zeile ~3685), `src/karte/auto_aktualisierung.rs:724`, `src/routes/karte.rs`
  (Test-State), `src/main.rs` (State bauen, Warnzeile), `tests/common/mod.rs` (`test_state`)
- Docs: `docs/betrieb/env-registry.md` (Tabelle „verschieben eine Vertrauensgrenze“)

**Interfaces:**
- Produces:
  ```rust
  // src/helfer/review_zugang.rs
  #[derive(Clone, Default)]
  pub struct Schalter(Option<Arc<Aktiv>>);          // Debug: „Schalter(an)“ / „Schalter(aus)“
  struct Aktiv { code_hash: String, bestaetigen_nach: Duration, auftrag_nach: Duration }
  impl Schalter {
      /// `None`, leer oder nur Leerzeichen → aus. Falsche Form → Err, Text ohne den Wert.
      pub fn aus_code(roh: Option<&str>) -> Result<Self, String>;
      /// Nur Tests: andere Fristen als 2 s und 30 s.
      pub fn mit_fristen(self, bestaetigen_nach: Duration, auftrag_nach: Duration) -> Self;
      pub fn is_an(&self) -> bool;
  }
  pub const BESTAETIGEN_NACH: Duration = Duration::from_secs(2);
  pub const AUFTRAG_NACH: Duration = Duration::from_secs(30);
  ```
  `AppState.review_zugang: crate::helfer::review_zugang::Schalter` (Vorgabe aus);
  `Config.review_zugang_code: Option<GeheimesPasswort>`.

- [x] **Step 1: Tests schreiben** (Modultests in `src/helfer/review_zugang.rs`)

  ```rust
  #[test] fn schalter_ohne_wert_ist_aus()            // None, Some(""), Some("  ") → !is_an()
  #[test] fn schalter_normalisiert_wie_die_app()     // "abcd-efgh" und "ABCDEFGH" → gleicher code_hash
  #[test] fn falsche_form_nennt_den_wert_nicht()     // aus_code(Some("geheim!")) → Err, !err.contains("geheim")
  #[test] fn debug_zeigt_keinen_hash()               // format!("{:?}", an) == "Schalter(an)"
  ```
  Die Fehlermeldung lautet: „LIFELINE_REVIEW_ZUGANG_CODE hat nicht die Form eines Einladungscodes
  (8 Zeichen aus dem Code-Alphabet).“

- [x] **Step 2:** `cargo test --lib helfer::review_zugang` → rot (Modul fehlt).
- [x] **Step 3: Umsetzen.** Migration:
  `ALTER TABLE helfer_einladung ADD COLUMN review_zugang INTEGER NOT NULL DEFAULT 0 CHECK (review_zugang IN (0, 1));`
  mit Kopfkommentar (LLH-2405, ADR-0158). `Schalter::aus_code` über `geraet::code::normalisiere`
  und `code::hash`. `Config`-Feld mit `#[arg(long, env = "LIFELINE_REVIEW_ZUGANG_CODE")]`. In
  `main.rs` beim Bau des State: `Schalter::aus_code(…)`, Fehler → `anyhow::bail!`; mit Schalter
  `tracing::warn!("Review-Zugang aktiv: --review-zugang-code (LIFELINE_REVIEW_ZUGANG_CODE) ist gesetzt — Anmeldungen über die Review-Einladung werden ohne Einsatzleitung bestätigt. Nur auf einem Testserver setzen.")`.
  Alle `AppState`-Konstruktionen bekommen `review_zugang: Default::default()`.
- [x] **Step 4:** `cargo test --lib helfer::review_zugang` → grün; `cargo test --test env_config_guard`
  (bzw. das Bündel, in dem der Wächter liegt) → grün; `scripts/check-migrationen.sh` → grün.
- [x] **Step 5:** `env-registry.md`: Zeile für `LIFELINE_REVIEW_ZUGANG_CODE` („**Bestätigt Helfer
  ohne Einsatzleitung.** …“, Verweis auf `docs/betrieb/helfer-app.md` und ADR-0158).
- [x] **Step 6: Commit** `feat(helfer): Startschalter und Marke des Review-Zugangs (LLH-2405)`

### Task 2: Einrichten und Halten (`sichern`), Start und Takt

**Files:**
- Modify: `src/helfer/review_zugang.rs`, `src/main.rs` (neben `starte_waechter`)
- Create: `tests/helfer_review_zugang.rs`; Modify: `tests/buendel_kraefte/main.rs`

**Interfaces:**
- Consumes: `Schalter` (Task 1); `einsatz::repo::anlegen_tx(conn, &NeuerEinsatzDaten, ersteller_id, jetzt) -> i64`;
  `einheit::repo::anlegen_tx(conn, einsatz_id, org_id, &EinheitDaten, angelegt_von) -> i64`;
  `etb::system_audit_tx(conn, einsatz_id, von, startwert, text)`;
  `einsatz::einstellungen::etb_startwert(executor, einsatz_id)`.
- Produces:
  ```rust
  pub const EINSATZ_BEZEICHNUNG: &str = "App-Review (Testzugang)";
  pub const EINHEIT_NAME: &str = "Review-Team";
  pub const OHNE_ABLAUF: &str = "9999-12-31 23:59:59";
  /// SQL-Bedingung „der Einsatz `e` ist ein Review-Einsatz“ (Literal, für `concat!`).
  macro_rules! review_einsatz_sql { () => { "EXISTS (SELECT 1 FROM helfer_einladung rz WHERE rz.einsatz_id = e.id AND rz.review_zugang = 1)" } }
  pub(crate) use review_einsatz_sql;
  /// Was ein Lauf vorgefunden oder getan hat (Tests und Log).
  #[derive(Debug, PartialEq, Eq)]
  pub enum Gesichert { Aus { widerrufen: u64 }, Eingerichtet { einsatz_id: i64, einladung_id: i64 }, KeinAdmin, CodeVergeben }
  /// Schritte 0–4 des Design-Docs in einer Transaktion; idempotent.
  pub async fn sichern(pool: &SqlitePool, schalter: &Schalter) -> Result<Gesichert, AppError>;
  /// Beim Start: ein Lauf (Fehler nur loggen), mit Schalter danach der Takt alle `TAKT`.
  pub async fn start(state: &AppState);
  pub const TAKT: Duration = Duration::from_secs(60);
  ```

- [x] **Step 1: Tests schreiben** (`tests/helfer_review_zugang.rs`, `use crate::common;`, Pool über
  `common::setup_mit_pool`, Schalter über `Schalter::aus_code(Some("REV1-EW23"))`):

  ```rust
  sichern_legt_einsatz_einheit_und_einladung_an
      // Eingerichtet; Einsatz: bezeichnung = EINSATZ_BEZEICHNUNG, helfer_selbstanmeldung = 0, status aktiv,
      // genau eine Einheit EINHEIT_NAME, ein ETB-Eintrag, der „Review-Zugang“ nennt;
      // Einladung: review_zugang = 1, laeuft_ab_at = OHNE_ABLAUF, code_hash = hash("REV1EW23"), widerrufen_at NULL;
      // einladung::einladung_pruefen(pool, "rev1-ew23") ist Ok mit diesem Einsatz.
  sichern_ist_idempotent                      // zweiter Lauf: dieselben IDs, je 1 Einsatz/Einladung
  codewechsel_widerruft_die_alte_und_gibt_ihren_code_frei
      // Code B: alte Zeile widerrufen_at gesetzt, code_hash = "review-widerrufen-<id>", selber Einsatz;
      // zurück zu Code A: neue Zeile mit hash(A), kein Fehler.
  ohne_schalter_widerruft_der_lauf_und_spaeter_derselbe_code_am_selben_einsatz
      // sichern(aus) → Aus { widerrufen: 1 }; sichern(an, selber Code) → derselbe einsatz_id.
  abgeschlossener_review_einsatz_bekommt_einen_nachfolger
      // UPDATE einsatz SET status = 'abgeschlossen' → neuer Einsatz, alte Einladung Grabstein.
  wiedergeoeffneter_review_einsatz_scheitert_nicht_am_code      // Review Focus 1
      // einladung::widerrufe_offene(conn, einsatz) (ohne Grabstein) → sichern richtet wieder ein.
  code_einer_gewoehnlichen_einladung_wird_abgelehnt
      // gewöhnliche Einladung, ihr code_hash per SQL auf hash("REV1EW23") → CodeVergeben, keine Marke irgendwo.
  ohne_system_admin_richtet_der_lauf_nichts_ein                 // Review Focus 5
      // UPDATE benutzer SET aktiv = 0 → KeinAdmin; wieder aktiv → Eingerichtet.
  zaehler_folgt_den_offenen_kopplungen
      // einloesungen per SQL auf 200 → nach sichern = Zahl offener Kopplungen (0), Einlösen geht wieder.
  ```
- [x] **Step 2:** `cargo test --test buendel_kraefte helfer_review_zugang` → rot.
- [x] **Step 3: `sichern` umsetzen**, in einem `write_retry!`:
  0. Grabstein nachziehen: jede Zeile mit Marke, `widerrufen_at IS NOT NULL` und einem `code_hash`,
     der nicht mit `review-widerrufen-` beginnt, bekommt `'review-widerrufen-' || id`.
  1. Ohne Schalter: jede nicht widerrufene Zeile mit Marke widerrufen samt Grabstein → `Aus`.
  2. Ersteller: `benutzer` der Organisation mit der kleinsten `id`, `system_rolle = ROLLE_ADMIN`,
     `aktiv = 1`, ohne Gerätekonten und Stellvertreter (`geraet::repo::OHNE_GERAETEKONTEN`,
     `instanz::spiegel::OHNE_STELLVERTRETER`), kleinste `id`; fehlt er → `KeinAdmin`.
  3. Trägt eine Zeile **ohne** Marke den Hash des Schalters → `CodeVergeben`.
  4. Review-Einsatz: jüngster (`ORDER BY id DESC`) der Organisation mit `review_einsatz_sql!()`,
     `status = 'aktiv'`, `geloescht_at IS NULL`, `spiegel = 0`; sonst anlegen (Bezeichnung und
     Stichwort `EINSATZ_BEZEICHNUNG`, Einsatzart `uebung`, `helfer_selbstanmeldung = 0`, Einheit,
     ETB: „Review-Zugang: Diesen Einsatz hält der Server für die Prüfung der Helfer-App durch die
     App-Stores. Anmeldungen über seine Einladung bestätigt der Server ohne Einsatzleitung.“).
  5. Review-Einladung: jede nicht widerrufene Zeile mit Marke, die nicht (dieser Einsatz, dieser
     Hash) ist, widerrufen samt Grabstein; fehlt die passende, einfügen (`erstellt_von` =
     Ersteller, `laeuft_ab_at = OHNE_ABLAUF`, `review_zugang = 1`).
  6. Zähler: `einloesungen` = Zahl der Kopplungen mit dieser `einladung_id`, `widerrufen_at IS NULL`
     und `laeuft_ab_at > datetime('now')`.
  `KeinAdmin` und `CodeVergeben` loggt `sichern` als WARN, höchstens einmal je Wechsel des
  Ergebnisses (kein WARN alle 60 s): `start` merkt sich das letzte Ergebnis.
- [x] **Step 4: `start` umsetzen und in `main.rs` rufen** (nach dem Bau des State, vor dem
  Lauschen): ein Lauf, dann mit Schalter `tokio::spawn` mit `tokio::time::interval(TAKT)`
  (`MissedTickBehavior::Delay`).
- [x] **Step 5:** `cargo test --test buendel_kraefte helfer_review_zugang` → grün.
- [x] **Step 6: Commit** `feat(helfer): Review-Einsatz und Review-Einladung hält der Server (LLH-2405)`

### Task 3: Vorbestätigung, Nachzügler und Beispielauftrag

**Files:**
- Modify: `src/helfer/review_zugang.rs`, `src/helfer/bestaetigung.rs` (`ortungsgeraet_satz` →
  `pub(super)`), `src/routes/helfer.rs` (`einloesen`, nach `publiziere_helfer`)
- Test: `tests/helfer_review_zugang.rs`

**Interfaces:**
- Consumes: `bestaetigung::{stand, bestaetigen, Bestaetigung, KraftWahl, Aufnahme, Bestaetigt}`;
  `personal::qualifikation_repo::liste(pool, org_id)`; `auftrag::repo::{anlegen_tx, AuftragDaten, EmpfaengerEingabe}`;
  `helfer::pager::deliver(state, einsatz_id, auftrag_id)`; die Live-Meldungen der Leitungsroute
  (`state.live.publiziere`, `publiziere_helfer`, `sse_personal`, `sse_einheit`, `sse_fahrzeug`).
- Produces:
  ```rust
  pub const AUFTRAG_TEXT: &str = "Beispielauftrag für die App-Prüfung: Bitte am Sammelpunkt melden. (Sample task for app review: please report to the assembly point.)";
  /// Die EINE Bedingung: Schalter gesetzt und `einladung_id` der Kopplung zeigt auf eine nicht
  /// widerrufene Einladung mit Marke am Einsatz der Kopplung. Liefert (einsatz_id, org_id, ersteller).
  pub async fn is_review_kopplung(conn: &mut SqliteConnection, schalter: &Schalter, kopplung_id: i64) -> Result<Option<ReviewKopplung>, AppError>;
  /// Bestätigt eine wartende Review-Kopplung. `true` nur, wenn dieser Aufruf sie bestätigt hat.
  pub async fn bestaetige(state: &AppState, kopplung_id: i64) -> Result<bool, AppError>;
  /// Legt den Beispielauftrag an die Person der Kopplung an und stellt ihn zu; `None`, wenn die
  /// Kopplung nicht mehr aktiv ist, keine Person hat oder der Einsatz nicht mehr aktiv ist.
  pub async fn beispielauftrag(state: &AppState, kopplung_id: i64) -> Result<Option<i64>, AppError>;
  /// Vom Einlösen gerufen: mit Schalter eine Hintergrundaufgabe (warten, `bestaetige`, warten,
  /// `beispielauftrag`); ohne Schalter nichts. Fehler nur als WARN.
  pub fn nach_einloesen(state: &AppState, kopplung_id: i64);
  /// Schritt 5 von `sichern`: Kopplungen der Review-Einladung, länger als `bestaetigen_nach`
  /// `unbestaetigt` (über `erstellt_at`), bestätigen und je bestätigter den Auftrag einplanen.
  pub async fn nachzuegler(state: &AppState) -> Result<u64, AppError>;
  ```
  `start` und der Takt rufen nach `sichern` → `nachzuegler`.

- [x] **Step 1: Tests schreiben.** Aufbau: `common::setup_mit_state(|s| s.review_zugang = Schalter::aus_code(Some("REV1EW23")).unwrap().mit_fristen(Duration::ZERO, Duration::ZERO))`,
  dann `sichern`; Einlösen über `POST /api/devices/helpers/redeem` mit Ziel „Review-Team“ (Muster
  `redeem`/`anmeldung` in `tests/helfer.rs`); warten heißt: bis zu 5 s in 20-ms-Schritten auf die
  Bedingung pollen (Hilfsfunktion `bis`).

  ```rust
  einloesen_antwortet_unbestaetigt_und_wird_dann_aktiv_mit_kraft_etb_und_auftrag
      // Antwort 201, state "unbestaetigt"; danach helfer_zustand = 'aktiv', person_id gesetzt,
      // einsatz_personal-Zeile an der Einheit, ETB enthält
      // „Helfer „Prüfer A“ automatisch bestätigt und aufgenommen (Review-Zugang).“,
      // genau ein Auftrag mit AUFTRAG_TEXT, empfaenger_typ 'person', person_id der Kopplung;
      // GET /api/devices/helpers/me/tasks (Cookie des Helfers) zeigt ihn.
  zweiter_helfer_sieht_den_auftrag_des_ersten_nicht
      // zwei Einlösungen: jeder sieht genau einen Auftrag, zwei Aufträge im Einsatz.
  mit_ortungswunsch_wird_der_helfer_ortungsgeraet_und_ersetzt_den_vorigen
      // Org-Ortung an, track: true → ortungsgeraet = 1; zweiter mit track: true übernimmt.
  gewoehnliche_einladung_bleibt_unbestaetigt_trotz_schalter          // Gegenprobe 1
      // normaler Einsatz, normale Einladung, selber State: nach 300 ms weiter 'unbestaetigt';
      // bestaetige(state, kopplung) → Ok(false).
  marke_allein_bestaetigt_nicht                                       // Gegenprobe 2
      // State ohne Schalter, Einladung per SQL mit review_zugang = 1: bleibt 'unbestaetigt',
      // bestaetige → Ok(false), nachzuegler → 0.
  leitung_war_schneller                                               // Review Focus 2
      // Fristen (10 s, 0): Leitung bestätigt über die Route; bestaetige → Ok(false),
      // ein ETB-Eintrag zur Bestätigung, kein Auftrag.  Abgelehnt: bestaetige → Ok(false).
  kein_auftrag_nach_abmelden_oder_einsatzende                         // Review Focus 4
      // bestaetige → true; Kopplung widerrufen → beispielauftrag → Ok(None); ebenso status 'abgeschlossen'.
  nachzuegler_bestaetigt_wartende_nach_einem_neustart
      // Kopplung der Review-Einladung per Einlösen mit State ohne Hintergrundaufgabe
      // (Fristen 1 h) anlegen, erstellt_at per SQL 10 s zurück; nachzuegler (Schalter-Frist ZERO) → 1, 'aktiv'.
  helfergeraet_und_vermittelte_kopplung_werden_nie_bestaetigt
      // Kopplung ohne einladung_id am Review-Einsatz → is_review_kopplung = None.
  ```
- [x] **Step 2:** `cargo test --test buendel_kraefte helfer_review_zugang` → rot.
- [x] **Step 3: Umsetzen.**
  - `bestaetige`: Katalog der Qualifikationen vorab über den Pool; dann `write_retry!`:
    `is_review_kopplung` (sonst `false`), `stand`, nur bei `ist_unbestaetigt()`; Eingabe
    `Bestaetigung { ziel: stand.ziel(), kraft: KraftWahl::Aufnahme(Aufnahme { staerke_position: None, funktion: None, katalog }), org_id, ortungsgeraet: stand.ortung_gewuenscht && ziel.is_some(), ersetzen: true, von: ersteller }`.
    `Bestaetigt::Ja` → ETB `format!("Helfer „{name}“ automatisch bestätigt und aufgenommen (Review-Zugang).")`
    plus `ortungsgeraet_satz`; jedes andere Ergebnis → WARN und `false`. Nach dem Commit die
    Live-Meldungen der Leitungsroute.
  - `beispielauftrag`: Startwerte und Einstellungen vorab; `write_retry!`: Kopplung noch
    Review-Kopplung, `helfer_zustand = 'aktiv'`, offen, `person_id` gesetzt, Einsatz aktiv →
    `anlegen_tx` mit `prioritaet: PRIO_NORMAL`, Richtung intern, `erteilt_at: zeit::jetzt()`,
    `auto_etb: true`, einem Empfänger `EMPF_PERSON`; danach `pager::deliver`.
  - `nach_einloesen`: `if !schalter.is_an() { return }`; `tokio::spawn`.
  - In `einloesen`: `crate::helfer::review_zugang::nach_einloesen(&state, neu.kopplung_id);` nach
    `publiziere_helfer`.
- [x] **Step 4:** `cargo test --test buendel_kraefte helfer_review_zugang` und
  `cargo test --test buendel_kraefte helfer::` → grün.
- [x] **Step 5: Commit** `feat(helfer): Review-Zugang bestätigt, nimmt auf und schickt einen Beispielauftrag (LLH-2405)`

### Task 4: Schutz der Einladungsrouten und `review_access`

**Files:**
- Modify: `src/routes/helfer.rs` (`einladung_anlegen`, `einladung_widerrufen`),
  `src/helfer/einladung.rs` (`HelferEinladungAnzeige`, `gueltige`, `anlegen`),
  `src/helfer/review_zugang.rs`
- Generiert: Ausgabe von `scripts/check-typ-codegen.sh` (beide Dateien mitcommitten)
- Test: `tests/helfer_review_zugang.rs`

**Interfaces:**
- Produces:
  ```rust
  pub const VERWALTET: &str = "Die Einladung dieses Einsatzes verwaltet der Server (Review-Zugang).";
  /// 409 mit [`VERWALTET`], wenn der Schalter gesetzt und der Einsatz ein Review-Einsatz ist.
  pub async fn fordere_nicht_verwaltet(conn: &mut SqliteConnection, schalter: &Schalter, einsatz_id: i64) -> Result<(), AppError>;
  ```
  `HelferEinladungAnzeige.review_access: bool` (immer serialisiert; `anlegen` liefert `false`).

- [x] **Step 1: Tests schreiben**
  ```rust
  neue_einladung_und_widerruf_am_review_einsatz_sind_409
      // Admin: POST …/helpers/invitations → 409, error == VERWALTET; POST …/invitations/{id}/revoke → 409;
      // die Review-Einladung ist danach unverändert gültig.
  uebersicht_nennt_review_access
      // GET /api/incidents/{review}/helpers → invitation.review_access == true;
      // an einem gewöhnlichen Einsatz mit Einladung == false.
  ohne_schalter_sind_die_routen_am_alten_review_einsatz_frei
      // sichern(an), dann State ohne Schalter + sichern(aus): POST invitations → 201, review_access false.
  ```
- [x] **Step 2:** Tests rot laufen lassen.
- [x] **Step 3: Umsetzen.** `fordere_nicht_verwaltet` als erste Anweisung in den beiden
  `write_retry!`-Blöcken. `gueltige` liest `review_zugang <> 0`.
- [x] **Step 4:** Tests grün; `scripts/check-typ-codegen.sh` → generierte Dateien aktualisiert.
- [x] **Step 5: Commit** `feat(helfer): Review-Einladung ist vor der Oberfläche geschützt, Anzeige nennt sie (LLH-2405)`

### Task 5: Der Review-Einsatz verlässt die Instanz nicht

**Files:**
- Modify: `src/einsatz/mod.rs` (Makro), `src/instanz/spiegel/liefern.rs:76`,
  `src/instanz/spiegel/hinweis.rs:198`, `src/instanz/spiegel/lebensende.rs:277`,
  `src/instanz/fuehrung/repo.rs:572`, `src/einsatz/repo.rs:485`, `src/einsatz/archiv.rs:46`
- Test: `tests/helfer_review_zugang.rs` (bzw. Modultests, wo eine Abfrage privat ist)

**Interfaces:**
- Consumes: `helfer::review_zugang::review_einsatz_sql!` (Task 2).
- Produces:
  ```rust
  // src/einsatz/mod.rs
  /// Bedingung „der Einsatz `e` darf die Instanz verlassen“: kein Demo-Einsatz, kein Review-Einsatz.
  macro_rules! verlaesst_instanz_sql { () => { concat!(
      "NOT EXISTS (SELECT 1 FROM demo_import d WHERE d.einsatz_id = e.id) AND NOT ",
      crate::helfer::review_zugang::review_einsatz_sql!()) } }
  pub(crate) use verlaesst_instanz_sql;
  ```
  Alle sechs Stellen ersetzen ihr `NOT EXISTS (… demo_import …)` durch den Baustein. Die zwei
  Stellen außerhalb des Spiegels gehören dazu: `einsatz/repo.rs` liest laut Kommentar in
  `hinweis.rs` dieselbe Grundmenge, und das Archiv schickt Einsätze an Empfänger außerhalb.

- [x] **Step 1: Tests schreiben**
  ```rust
  review_einsatz_steht_nicht_in_list_gefuehrt_auch_nicht_nach_widerruf
      // sichern(an) + gewöhnlicher Einsatz: list_gefuehrt(conn, org, &HashMap::new()) enthält nur den gewöhnlichen;
      // sichern(aus) (Einladung widerrufen): weiter nicht.
  review_einsatz_bekommt_keine_fuehrungsakte        // ensure_akten mit gekoppelter Org → keine Zeile in einsatz_fuehrung
  review_einsatz_hat_keine_hinweisziele             // hinweis::ziele(conn, review) leer, am gewöhnlichen nicht leer
  review_einsatz_wird_nicht_als_faellig_gemeldet    // Abfrage in lebensende.rs
  ```
  Die Kopplung dafür legen die Tests wie die bestehenden Instanz-Tests an (`tests/instanz_hilfen`
  oder direkt per SQL in `instanz_kopplung`/`instanz_kopplung_org`); jeder Test hat einen
  gewöhnlichen Einsatz als Gegenprobe, damit er nicht leer grün ist.
- [x] **Step 2:** Tests rot. **Step 3:** Baustein und die sechs Stellen. **Step 4:** Tests grün,
  dazu `cargo test --test buendel_instanz` (bzw. die Bündel der berührten Instanz-Tests).
- [x] **Step 5: Commit** `feat(instanz): ein Review-Einsatz bleibt lokal wie ein Demo-Einsatz (LLH-2405)`

### Task 6: Hinweis in der Oberfläche

**Files:**
- Modify: `frontend/src/pages/einstellungen/EinsatzHelfer.tsx` (Einladungszeile ~548–567,
  Hauptaktion „Helfer einladen“ ~505), `frontend/src/pages/einstellungen/EinsatzHelfer.test.tsx`
- Vorher lesen: `frontend/AGENTS.md` (Bausteinwahl für Hinweise, Textstufen, Abstände)

**Interfaces:**
- Consumes: `invitation.review_access` (Task 4, generierte Typen).

- [x] **Step 1: Test schreiben**
  ```ts
  it('zeigt am Review-Einsatz den Hinweis statt Gültigkeit und Knöpfen', …)
    // stelleBereit({ invitation: { id: 9, expires_at: '9999-12-31 23:59:59', review_access: true } })
    // sichtbar: „Review-Zugang“ und
    //   „Diese Einladung verwaltet der Server; sie läuft nicht ab, und wer sich darüber anmeldet,
    //    wird ohne Einsatzleitung bestätigt. Abschalten: den Schalter LIFELINE_REVIEW_ZUGANG_CODE
    //    entfernen und neu starten.“
    // nicht da: „Einladung gültig bis“, Knopf „Einladung widerrufen“, Knopf „Helfer einladen“.
  ```
  Bestehende Testdaten bekommen `review_access: false`.
- [x] **Step 2:** `mise exec -- pnpm --dir frontend vitest run src/pages/einstellungen/EinsatzHelfer.test.tsx` → rot.
- [x] **Step 3: Umsetzen** mit dem Hinweis-Baustein, den `frontend/AGENTS.md` für einen
  stehenden Hinweis in einem Paneel vorsieht; `LIFELINE_REVIEW_ZUGANG_CODE` als Kennung in Mono.
- [x] **Step 4:** Test grün, `pnpm --dir frontend lint` und `tsc` über die Datei grün.
- [x] **Step 5: Commit** `feat(helfer): Seite der Helfer nennt den Review-Zugang (LLH-2405)`

### Task 7: Store-Skript, Workflow und Notizen

**Files:**
- Modify: `scripts/ios/appstore-vorbereiten.mjs`, `scripts/ios/appstore-vorbereiten.test.mjs`,
  `.github/workflows/ios-helfer.yml` (Job `store`, Schritt „Vorbereiten“ und Kommentar davor),
  `ios/Helfer/Store/de-DE/review-notizen.txt`

**Interfaces:**
- Produces:
  ```js
  /** Setzt den Zugang in die Vorlage: ersetzt die Zeile `Zugang: <…>`. Ohne Zugang die Vorlage.
   *  Wirft ohne den Wert zu nennen: mehrzeilig, Platzhalterzeile fehlt, Ergebnis über 4000 Zeichen. */
  export function notizenMitZugang(vorlage, zugang)
  // zusammenfassung({ …, zugang: true|false })
  ```
  Einstieg: `texte.reviewNotizen = notizenMitZugang(texte.reviewNotizen, env.HELFER_REVIEW_ZUGANG)`.

- [x] **Step 1: Tests schreiben**
  ```js
  test('notizenMitZugang: ersetzt nur die Platzhalterzeile')
    // Ergebnis enthält /^Zugang: https:\/\/test\.example · Code ABCD-EFGH$/m, kein „<Serveradresse“;
    // übrige Zeilen byteweise gleich; '' / undefined / '  ' → Vorlage unverändert.
  test('notizenMitZugang: `$&` im Wert bleibt wörtlich')            // Ersetzen über Funktion
  test('notizenMitZugang: mehrzeiliger Wert bricht ab, ohne ihn zu nennen')
  test('mit Zugang: leere Notizen bekommen ihn, vorhandene bleiben')
    // lauf(a, { texte: { ...TEXTE, reviewNotizen: notizenMitZugang(TEXTE.reviewNotizen, 'X · Code Y') } })
    // detail 404 → POST notes enthält „Zugang: X · Code Y“; detail mit notes → kein Schreiben.
  test('zusammenfassung: mit Zugang kein Handschritt für die Einladung, Wert nie im Text')
    // zugang: true → kein „Helfer-Einladung erzeugen“, aber „Review-Notizen prüfen“;
    // zugang: false → Text wie bisher.
  test('review-notizen.txt: stehender Zugang')
    // /Access for review \(standing test access\)/, /^Zugang: </m, /within about 15 seconds/, /sample task/i
  ```
- [x] **Step 2:** `mise exec -- node --test scripts/ios/appstore-vorbereiten.test.mjs` → rot.
- [x] **Step 3: Umsetzen.** Workflow: `HELFER_REVIEW_ZUGANG: ${{ secrets.HELFER_REVIEW_ZUGANG }}`
  im `env` von „Vorbereiten“. Notizen: Überschrift „Access for review (standing test access):“,
  Schritt 4: „The test server confirms devices that sign in with this access by itself within about
  15 seconds ("Angemeldet"); no one has to act on our side. About half a minute later a sample task
  arrives. With "Mich orten lassen" the position is sent afterwards.“ Kopfkommentar des Skripts
  anpassen.
- [x] **Step 4:** Skripttest grün; `scripts/ci-stufen.test.sh` grün.
- [x] **Step 5: Commit** `feat(ios): Store-Skript trägt den Review-Zugang aus dem Geheimnis ein (LLH-2405)`

### Task 8: ADR, Regeln und Betriebsdoku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0158-ein-review-zugang-bestaetigt-helfer-nur-mit-startschalter-und-nur-an-der-review-einladung.md`
  (Form nach `VORLAGE.md` und `docs/architektur/AGENTS.md`; Nummer vorher gegen `origin/alpha` prüfen)
- Modify: ADR-0154 (Nachtrag), `src/AGENTS.md` (kurzer Abschnitt „Review-Zugang (ADR-0158)“ und
  Eintrag in der Tabelle der Wurzel-`AGENTS.md`, Zeile `src/AGENTS.md`), `docs/betrieb/helfer-app.md`,
  `docs/betrieb/environments.md`, arc42-Kapitel nach der Mitänderungsregel

- [x] **Step 1: ADR-0158** mit den fünf Regeln des Design-Docs und Prüfungen:
  `verbiete` `review_zugang = 1` unter `src/` außer `src/helfer/review_zugang.rs`;
  `verbiete` `bestaetigung::bestaetigen(` unter `src/` außer `src/routes/helfer.rs` und
  `src/helfer/review_zugang.rs`; `verbiete` `FROM demo_import d WHERE d.einsatz_id = e.id` unter
  `src/` außer `src/einsatz/mod.rs`; `verlange` `review_zugang::nach_einloesen` in
  `src/routes/helfer.rs`.
- [x] **Step 2:** Mutationsprobe der Prüfung: eine der verbotenen Zeichenfolgen testweise in eine
  andere Datei schreiben, Prüfung rot sehen, zurücknehmen.
- [x] **Step 3: Doku.** `helfer-app.md`: „Einreichen“ schrumpft auf prüfen und einreichen; neuer
  Absatz „Review-Zugang einrichten (einmalig)“ (Schalter setzen, Ortung der Organisation,
  `--ios-push`, Geheimnis `HELFER_REVIEW_ZUGANG` als eine Zeile `https://<testserver> · Code XXXX-XXXX`,
  alte Notizen einmal anpassen, Beta-App-Review); „Erste Einrichtung“, Schritt 3 nennt den festen
  Zugang. `environments.md`: Geheimnis in `signatur`.
- [x] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (ADR-Prüfungen,
  Doku-Wächter, Prettier, rustfmt).
- [x] **Step 5: Commit** `docs(adr): ADR-0158 Review-Zugang, Betrieb und Regeln (LLH-2405)`

### Task 9: Abschluss

- [x] `scripts/adr-fuer.sh` über alle geänderten Dateien: jede genannte Regel gegen den Diff lesen.
- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` in einem Aufruf, grün.
- [x] Review durch einen frischen Agenten über `git diff origin/alpha...HEAD` (Prüfliste
  `.claude/skills/dev-zunder-ausfuehren/references/review-pruefliste.md`, Design-Doc, dieser Plan);
  bestätigte Befunde in eigenen Commits.
- [x] Bilder der Änderung (Hinweis auf der Seite der Helfer, hell und dunkel) nach
  `dev-zunder-ausfuehren`, „Bilder der Änderung“.
- [x] Plan vollständig abgehakt, Push, PR gegen `alpha`, Zunder auf `review` mit `pr_url`.
