# Leckprüfung neuer Passwörter — Umsetzungsplan (LLH-2284)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Selbst gewählte neue Passwörter werden abgelehnt, wenn sie in einer eingebetteten Liste häufiger Passwörter stehen oder (mit Startschalter) der Leckdienst sie kennt.

**Architecture:** Neues Modul `src/auth/passwort_pruefung.rs` mit einer synchronen Stufe (Länge + Liste) und einer asynchronen Online-Stufe (k-Anonymität gegen `api.pwnedpasswords.com`). Der Online-Client sitzt als `Leckpruefung` im `AppState`, Vorgabe aus; die beiden Handler in `src/routes/auth.rs` rufen beide Stufen.

**Tech Stack:** Rust (axum, reqwest über `ausgehend::client_builder`, `sha1` 0.11 — schon im Lockfile), Integrationstests im Bündel `buendel_zugang`.

**Spec:** `docs/superpowers/specs/2026-12-07-gyuovtmw-passwort-leckpruefung-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/gyuovtmwfcjsijiy04d30ch1

## Global Constraints

- Meldung bei Treffer, wörtlich: `Dieses Passwort ist aus bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.` — Status 422 (`AppError::UnprocessableEntity`), gleich für Liste und Dienst.
- Abfrage: `GET https://api.pwnedpasswords.com/range/<5 Zeichen Hex, groß>` mit Kopf `Add-Padding: true`; Zeitlimit 3 s für den ganzen Abruf; keine Redirects; Deckel `DECKEL_LECKPRUEFUNG = 256 * 1024`.
- Jeder Fehler der Online-Stufe nimmt an; Warnzeile ohne Passwort, Hash, Präfix oder Suffix, gedrosselt.
- Schalter `--passwort-leckpruefung` / `LIFELINE_PASSWORT_LECKPRUEFUNG`, Vorgabe aus, Env nur `true`/`false`.
- Nur `POST /api/auth/password` und `POST /api/auth/password/set` prüfen gegen Liste und Dienst; Admin-Anlage und Bootstrap bleiben bei `pruefe_passwort_laenge`.
- Liste: SecLists `Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt` (MIT, die frühere `10-million-password-list-top-10000.txt`), 8–128 Zeichen, kleingeschrieben, sortiert, ohne Doppelte (3.309 Einträge, 30 KB am 07.12.2026). Vergleich: `passwort.to_lowercase()`.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`); Prosa deutsch.

## Review Focus

- Passwort mit Großbuchstaben, das kleingeschrieben in der Liste steht (`Password123!`-artig) → abgelehnt. Test in Task 1.
- Dienst antwortet langsamer als 3 s (Port nimmt an, antwortet nie) → Wechsel gelingt nach höchstens ~3 s. Test in Task 3.
- Antwort mit `\r\n`, Suffix in Kleinbuchstaben, Füllzeile `:0` für genau den gesuchten Suffix → nur echte Anzahl > 0 trifft. Test in Task 2.
- Festlegen-Schritt nach Treffer: Schlüssel bleibt, zweiter Versuch mit gutem Passwort gelingt ohne neuen Login. Test in Task 3.
- Kein Log enthält Präfix oder Suffix bei Fehler des Dienstes. Abgedeckt durch Code-Review (nur feste Texte und Fehlerart im `warn!`); kein eigener Test.

---

### Task 1: Eingebettete Liste und synchrone Prüfung

**Files:**
- Create: `src/auth/haeufige_passwoerter.txt` (gefilterte Liste, eine Zeile je Eintrag; kein Kopf, damit jede Zeile ein Eintrag ist)
- Create: `src/auth/passwort_pruefung.rs`
- Modify: `src/auth/mod.rs` (`pub mod passwort_pruefung;`)
- Test: Unit-Tests in `src/auth/passwort_pruefung.rs`

**Interfaces:**
- Produces: `pub(crate) const MELDUNG_LECK: &str` (wörtlich aus den Constraints); `pub(crate) fn pruefe_sofort(passwort: &str) -> Result<(), AppError>` — ruft `crate::routes::benutzer::pruefe_passwort_laenge`, dann Liste; Treffer → `AppError::UnprocessableEntity(MELDUNG_LECK.into())`.

- [ ] **Step 1: Liste erzeugen**

```bash
curl -sS https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt \
  | LC_ALL=C awk '{sub(/\r$/,"")} length($0)>=8 && length($0)<=128' | tr 'A-Z' 'a-z' | LC_ALL=C sort -u > src/auth/haeufige_passwoerter.txt
```

Erwartet: 3309 Zeilen, nur ASCII. Herkunft, Lizenz (MIT, Copyright (c) 2018 Daniel Miessler), Abrufdatum und das Kommando stehen im Modulkommentar von `passwort_pruefung.rs`.

- [ ] **Step 2: Failing Tests schreiben**

```rust
#[test]
fn haeufiges_passwort_ist_422_auch_in_grossbuchstaben() {
    for pw in ["password", "PassWord", "12345678", "QWERTYUIOP"] {
        match pruefe_sofort(pw) { Err(AppError::UnprocessableEntity(m)) => assert_eq!(m, MELDUNG_LECK), x => panic!("{pw}: {x:?}") }
    }
}
#[test]
fn seltenes_passwort_ist_ok() { assert!(pruefe_sofort("Kaffeekanne-Lagekarte-7").is_ok()); }
#[test]
fn laenge_geht_vor_liste() { assert!(matches!(pruefe_sofort("1234567"), Err(AppError::Validation(_)))); }
#[test]
fn liste_ist_sortiert_klein_und_8_bis_128_zeichen() {
    // jede Zeile: nicht leer, == to_lowercase, 8..=128 chars; Zeilen streng aufsteigend; Anzahl > 3000
}
```

- [ ] **Step 3: Tests laufen, schlagen fehl** — `cargo test --lib auth::passwort_pruefung` → Kompilierfehler (`pruefe_sofort` fehlt).
- [ ] **Step 4: Umsetzen** — `include_str!("haeufige_passwoerter.txt")`, `LazyLock<HashSet<&'static str>>` über `.lines()`.
- [ ] **Step 5: Tests grün** — derselbe Befehl, PASS.
- [ ] **Step 6: Commit** `feat: eingebettete Liste häufiger Passwörter (LLH-2284)`.

### Task 2: Online-Stufe (k-Anonymität)

**Files:**
- Modify: `Cargo.toml` (`sha1 = "0.11"` neben `sha2`)
- Modify: `src/ausgehend.rs` (Variante `Zweck::Leckpruefung`, Name `"Leckpruefung"`, Doc „Abgleich neuer Passwörter mit bekannten Datenlecks (LLH-2284)“, in die Liste des Tests `jede_kennung_ist_ein_gueltiger_header`; Modulkommentar-Aufzählung ergänzen)
- Modify: `src/http_begrenzt.rs` (`pub const DECKEL_LECKPRUEFUNG: usize = 256 * 1024;` mit Doc)
- Modify: `src/auth/passwort_pruefung.rs`

**Interfaces:**
- Consumes: `MELDUNG_LECK` (Task 1).
- Produces:
  - `#[derive(Clone, Default)] pub struct Leckpruefung` — `Default` = aus (kein Client).
  - `impl Leckpruefung { pub fn an() -> Self; #[doc(hidden)] pub fn mit_basis(basis: &str) -> Self; pub fn is_an(&self) -> bool; pub(crate) async fn pruefe(&self, passwort: &str) -> Result<(), AppError> }` — `an()` = `mit_basis("https://api.pwnedpasswords.com")`; `mit_basis` nur für Tests (Doc sagt das).
  - privat: `fn zerlege(passwort: &str) -> (String, String)` (Präfix 5, Suffix 35, Hex groß), `fn ist_treffer(antwort: &str, suffix: &str) -> bool`.

- [ ] **Step 1: Failing Tests schreiben**

```rust
#[test]
fn zerlegung_nach_bekanntem_vektor() {
    // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    assert_eq!(zerlege("password"), ("5BAA6".into(), "1E4C9B93F3F0682250B6CF8331B7EE68FD8".into()));
}
#[test]
fn antwort_auswerten() {
    let s = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";
    assert!(ist_treffer(&format!("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n{s}:3730471\r\n"), s));
    assert!(ist_treffer(&format!("{}:2\n", s.to_lowercase()), s));
    assert!(!ist_treffer(&format!("{s}:0\r\n"), s));          // Füllzeile
    assert!(!ist_treffer("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n", s));
    assert!(!ist_treffer(&format!("{s}:kaputt\r\n"), s));
}
#[tokio::test]
async fn aus_nimmt_alles_an() { assert!(Leckpruefung::default().pruefe("password").await.is_ok()); }
```

- [ ] **Step 2: Tests laufen, schlagen fehl** — `cargo test --lib auth::passwort_pruefung`.
- [ ] **Step 3: Umsetzen.** Client in `mit_basis`: `ausgehend::client_builder(Zweck::Leckpruefung).redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(3)).build()`; schlägt der Bau fehl, `warn!` und aus. `pruefe`: aus → `Ok`; sonst GET `{basis}/range/{praefix}` mit `Add-Padding: true`, Status 200 nötig, Rumpf über `http_begrenzt::lies_begrenzt(resp, DECKEL_LECKPRUEFUNG)` und `String::from_utf8_lossy`; Treffer → 422 mit `MELDUNG_LECK`; jeder Fehler → `Ok(())` und eine gedrosselte Warnzeile über `crate::log_drossel` (vorhandenes Muster dort nutzen) mit fester Nachricht „Leckprüfung nicht erreichbar, Passwort angenommen“ und nur der Fehlerart (Zeitlimit / Status / zu groß / Netz), ohne URL (`reqwest::Error::without_url`).
- [ ] **Step 4: Tests grün**; dazu `cargo test --lib ausgehend`.
- [ ] **Step 5: Commit** `feat: Leckprüfung gegen den Leckdienst per k-Anonymität (LLH-2284)`.

### Task 3: Schalter, AppState, Handler, Integrationstests

**Files:**
- Modify: `src/config.rs` (Feld `passwort_leckpruefung: bool`, `#[arg(long, env = "LIFELINE_PASSWORT_LECKPRUEFUNG")]` wie `ios_push`; Doc-Kommentar = `--help`-Text; Test `passwort_leckpruefung_vorgabe_aus` nach Vorbild `web_push_vorgabe_aus…`: aus ohne Angabe, an mit Env `true`)
- Modify: `src/app.rs` (Feld `pub passwort_leckpruefung: crate::auth::passwort_pruefung::Leckpruefung` mit Doc; Test-State `Default::default()`)
- Modify: `src/main.rs` (`Leckpruefung::an()` wenn Schalter, sonst `Default`; beim Start bei aktivem Schalter eine `info!`-Zeile „Leckprüfung neuer Passwörter an (api.pwnedpasswords.com)“)
- Modify: übrige `AppState { … }`-Stellen: `src/karte/auto_aktualisierung.rs`, `src/routes/karte.rs`, `tests/common/mod.rs` (`Default::default()`)
- Modify: `src/routes/auth.rs` (beide Handler)
- Create: `tests/passwort_leckpruefung.rs`; Modify: `tests/buendel_zugang/main.rs` (Eintrag)

**Interfaces:**
- Consumes: `pruefe_sofort`, `Leckpruefung::{mit_basis, pruefe}` (Tasks 1–2); `common::setup_mit_state`, `common::test_state`.

- [ ] **Step 1: Failing Integrationstests schreiben** (`tests/passwort_leckpruefung.rs`, Hilfen wie in `tests/passwort_aendern.rs` und `tests/einmalpasswort.rs` nachbauen bzw. per `use crate::common;`). Stub-Dienst: axum-Router auf `TcpListener::bind("127.0.0.1:0")`, Route `/range/{praefix}`, antwortet für den Präfix von `"Lagekarte-geleakt-1"` mit dessen Suffix `:42` plus einer Füllzeile, sonst nur Füllzeilen; zweiter Stub mit Status 500; dritter Port, der annimmt und nie antwortet.

```rust
#[tokio::test] async fn wechsel_mit_haeufigem_passwort_ist_422_und_aendert_nichts()      // ohne Schalter, "password123" → 422, Meldung, alter Login geht
#[tokio::test] async fn festlegen_mit_haeufigem_passwort_ist_422_und_zweiter_versuch_gelingt() // Schlüssel bleibt
#[tokio::test] async fn wechsel_mit_geleaktem_passwort_ist_422_wenn_pruefung_an()     // Stub-Treffer
#[tokio::test] async fn wechsel_ohne_treffer_gelingt_wenn_pruefung_an()               // 204
#[tokio::test] async fn wechsel_gelingt_wenn_dienst_500_liefert()                     // 204
#[tokio::test] async fn wechsel_gelingt_wenn_dienst_schweigt_nach_hoechstens_vier_sekunden() // 204, Instant < 4 s
#[tokio::test] async fn falsches_altes_passwort_fragt_den_dienst_nicht()               // Stub zählt Aufrufe: 0
#[tokio::test] async fn festlegen_mit_geleaktem_passwort_ist_422_und_zweiter_versuch_gelingt() // Stub-Treffer, Schlüssel bleibt
```

- [ ] **Step 2: Tests laufen, schlagen fehl** — `cargo test --test buendel_zugang passwort_leckpruefung::`.
- [ ] **Step 3: Handler umstellen.** `passwort_aendern`: `pruefe_passwort_laenge` → `passwort_pruefung::pruefe_sofort`; nach dem `match pruefe_eigenes_passwort` und vor `hash_gedrosselt`: `state.passwort_leckpruefung.pruefe(&req.neues_passwort).await?`. `passwort_festlegen`: ebenso `pruefe_sofort` am Anfang; `festlegen_pruefen` bekommt `leck: &Leckpruefung` und ruft `leck.pruefe(neues_passwort)` nach dem Gleichheits-Check, vor `hash_gedrosselt` (dann greift das vorhandene Wiedereinlegen des Schlüssels bei 422). Doc-Kommentare beider Handler um die 422 ergänzen; Kommentar an `pruefe_passwort_laenge` (`src/routes/benutzer.rs`) nennt, dass selbst gewählte Passwörter zusätzlich durch `passwort_pruefung` gehen.
- [ ] **Step 4: Tests grün** — derselbe Befehl, dazu `cargo test --test buendel_zugang passwort_aendern:: einmalpasswort::` und `cargo test --lib config`.
- [ ] **Step 5: Commit** `feat: neue Passwörter gegen Liste und Leckdienst prüfen (LLH-2284)`.

### Task 4: Regel, Betriebs- und Anwenderdoku, Frontend-Kommentar

**Files:**
- Modify: `src/AGENTS.md` — im Abschnitt „Backend — Benutzername und KDF“ (bei der 128-Zeichen-Regel) ein Punkt: Jedes selbst gewählte neue Passwort geht durch `auth::passwort_pruefung` (`pruefe_sofort` am Anfang, `Leckpruefung::pruefe` nach der Prüfung der Person, vor dem Hash); Admin-Anlage und Bootstrap nur `pruefe_passwort_laenge`; die Online-Stufe nimmt bei jedem Fehler an.
- Modify: `docs/betrieb/env-registry.md` — Zeile in „Sicherheitsrelevante Schalter“ nach `LIFELINE_IOS_PUSH`: **Öffnet Verbindungen ins Internet.** … der Dienst erfährt Zeitpunkt, Quell-IP und die ersten 5 Zeichen eines SHA-1-Hashes, nicht das Passwort; nicht erreichbar → angenommen; Vorgabe aus; Env nur `true`/`false`; die eingebettete Liste gilt immer.
- Modify: `docs/anwender/kapitel/anmelden-abmelden.md`, `docs/anwender/kapitel/profil-sicherheit.md` — je ein Satz an der Stelle, die das neue Passwort beschreibt (vorher `docs/anwender/AGENTS.md` lesen: Kapitelform, Wächter).
- Modify: `docs/architektur/03-kontextabgrenzung.md` — Leckdienst als ausgehende Verbindung, falls dort die übrigen (Web Push, Push-Relais) gelistet sind; vorher `docs/architektur/AGENTS.md`, Mitänderungsregel.
- Modify: `frontend/src/api/auth.ts` — Doc von `passwortAendern` nennt die 422 für ein Passwort aus bekannten Datenlecks.

- [ ] **Step 1: Ändern** wie oben.
- [ ] **Step 2: Prüfen** — `./scripts/check-all.sh --geaendert --ohne-e2e` grün (enthält Doku-Wächter, Prettier, rustfmt).
- [ ] **Step 3: Commit** `docs: Leckprüfung in Regel, Betrieb und Anwenderkapiteln (LLH-2284)`.
