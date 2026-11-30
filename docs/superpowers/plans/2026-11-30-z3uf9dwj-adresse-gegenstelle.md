# Adresse der Gegenstelle — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Adresse einer Gegenstelle lässt sich weder per erneutem Einlösen noch per gefälschter
LAN-Ankündigung still umlenken; das Neuauflösen bleibt in den eigenen Netzen, gedeckelt und
außerhalb des Meldelaufs.

**Architecture:** Prüfung in `repo::create_or_renew_kopplung` (Transaktion des Einlösens), Spur in
`routes::instanz::einloesen`. `entdeckung` trennt Ankündigungen je Quelle, markiert `mehrfach`
und liefert über den `Sucher` die eigenen Netze; `melden` filtert damit und löst in einem eigenen
Job je Kopplung neu auf. Die Oberfläche zeigt je Adresse einen Knopf.

**Tech Stack:** Rust (axum, sqlx/SQLite, tokio, mdns-sd 0.22, if-addrs 0.15, ipnet 2), React/antd,
Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-z3uf9dwj-adresse-gegenstelle-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/z3uf9dwj6mvcsyeyxb49laz5

## Global Constraints

- Neue Bezeichner: Fachbegriffe deutsch, Technik englisch (`AGENTS.md`, „Bezeichner-Sprache“);
  ein neues Feld in `InstanzGefunden` folgt dessen Sprache: `mehrfach`.
- Nach der DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.
- Abhängigkeit exakt gepinnt wie `mdns-sd`: `if-addrs = "=0.15.0"`.
- Fehlertext 409 wörtlich: „Diese Instanz ist hier schon unter {alt} gekoppelt. Die Adresse
  ändert sich nur, solange keine andere Organisation die Kopplung nutzt.“
- Hinweis in der Liste wörtlich: „Mehrfach angekündigt – Adresse vor dem Übernehmen prüfen.“
- Gesamtdeckel des Neuauflösens: 10 s.
- Gate vor dem PR: `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Review Focus

1. Erneuern derselben Org mit gleicher Adresse (Normalfall „neuer Code nach Widerruf“) muss weiter
   gehen → Test in Task 1.
2. Widerrufene Zuordnung einer anderen Org zählt nicht als „nutzt die Kopplung“ → Test in Task 1.
3. Zwei Ankündigungen derselben Quelle (IPv4 und IPv6 getrennt aufgelöst) bleiben ein Eintrag ohne
   `mehrfach` → Test in Task 2.
4. Ein zweiter Netzfehler derselben Kopplung, während ihr Job noch läuft, startet keinen zweiten
   Job → Test in Task 4.
5. Eintrag ohne Adressen zeigt keinen Knopf (bisheriges Verhalten) → Test in Task 5.

---

### Task 1: Erneuern ändert die Adresse nur ohne fremde Org (INST-02)

**Files:**
- Modify: `src/instanz/repo.rs` (`create_or_renew_kopplung`)
- Modify: `src/routes/instanz.rs` (`koppeln` ~425, `einloesen` ~573), `src/instanz/melden.rs:2107`,
  `src/auth/unterschrift/repo/tests.rs:33` (Aufrufer)
- Test: `tests/instanz_kopplung.rs`

**Interfaces:**
- Produces: `pub struct Erneuert { pub id: i64, pub adresse_vorher: Option<String> }`;
  `create_or_renew_kopplung(conn, g, richtung, adresse, org_id: Option<i64>, zustand_neu, jetzt) -> Result<Erneuert, AppError>`
  (`adresse_vorher` = `None` bei neuer Kopplung).

- [ ] **Step 1: Failing tests** in `tests/instanz_kopplung.rs`, aufgebaut wie
  `zweite_org_erweitert_die_kopplung` (Hub-Adresse ist `http://127.0.0.1:<port>`, gleichwertig
  erreichbar als `http://localhost:<port>`):
  - `eine_zweite_org_lenkt_die_kopplung_nicht_um`: Org Süd am ELW löst mit
    `hub.adresse.replace("127.0.0.1", "localhost")` ein → 409, Text enthält „schon unter“;
    `SELECT gegenueber_adresse` am ELW == `hub.adresse`; keine `instanz_adresse_geaendert` am ELW.
  - `eine_zweite_org_mit_gleicher_adresse_erweitert_wie_bisher`: ist der bestehende Test; nur
    sicherstellen, dass er grün bleibt.
  - `allein_aendert_ein_neuer_code_die_adresse_mit_spur`: `gekoppelt()`, neuer Code, Org 1 löst
    unter `localhost` ein → 201; Adresse == `localhost`-Form; `aktionen(&elw.pool)` enthält
    `instanz_adresse_geaendert`.
  - `eine_widerrufene_fremde_org_haelt_die_adresse_nicht`: zweite Org koppeln, ihre Zuordnung am
    ELW per SQL `widerrufen_at` setzen, Org 1 löst unter `localhost` neu ein → 201.
- [ ] **Step 2:** `cargo test --test instanz_kopplung adresse -- --nocapture` → neue Tests FAIL
  (201 statt 409 bzw. Spur fehlt).
- [ ] **Step 3: Implementieren.** In `create_or_renew_kopplung` vor dem UPDATE: weicht `adresse`
  von `alt.gegenueber_adresse` ab und liefert `list_orgs_aktiv(conn, alt.id)` eine Zeile mit
  `org_id != org_id_param` (bei `None` zählt jede), dann `AppError::Conflict` mit dem Text aus den
  Global Constraints (`{alt}` = alte Adresse oder „ohne Adresse“). Rückgabe `Erneuert`. Aufrufer
  anpassen: `koppeln` (erreichte Seite) `None`, `einloesen` `Some(admin.org_id)`, Testaufrufer
  `None`/passend. In `einloesen` nach dem Commit: ist `adresse_vorher` `Some(v)` und `v != adresse`,
  für jede `list_orgs_aktiv`-Zeile `InstanzAdresseGeaendert` schreiben — eigene Org über
  `admin_audit::schreibe` mit Admin, fremde über `schreibe_ohne_akteur` (Angaben
  `build_angaben_gegenstelle`).
- [ ] **Step 4:** `cargo test --test instanz_kopplung` → PASS (ganze Datei).
- [ ] **Step 5: Commit** `fix: Erneuern lenkt die Adresse einer Kopplung nicht still um (LLH-2181)`.

### Task 2: LAN-Ankündigungen je Quelle, Merker `mehrfach` (INST-03)

**Files:**
- Modify: `src/instanz/entdeckung.rs` (`InstanzGefunden`, `zusammenfuehren`, `MdnsSucher::suche`)
- Modify: `tests/instanz_vor_ort.rs` (`gefunden()` setzt die neuen Felder)
- Modify: `frontend/src/api/types.generated.ts`, `frontend/src/api/types.ts` (Codegen)
- Test: `src/instanz/entdeckung.rs` (mod tests)

**Interfaces:**
- Produces: `InstanzGefunden { …, pub mehrfach: bool, #[serde(skip)] pub quelle: String }`
  (`#[schema(…)]` so, dass `quelle` nicht im OpenAPI-Schema steht).

- [ ] **Step 1: Failing tests** in `entdeckung.rs`:
  - `eine_faelschung_aus_anderer_quelle_ist_ein_eigener_eintrag`: `g("k-1","ECHT",q="echt", "https://10.0.0.2:8443")`,
    `g("k-1","ECHT",q="falsch","https://10.0.0.66:8443")` → `aus.len() == 2`, beide `mehrfach`, jede
    nur ihre Adresse.
  - `eine_quelle_bleibt_ein_eintrag_ohne_mehrfach`: zwei Rohtreffer gleicher Quelle mit
    `10.0.0.2` und `2001:db8::5` → ein Eintrag, `!mehrfach`, beide Adressen.
  - Bestehenden Test `zusammenfuehren_haelt_eine_faelschung_neben_der_echten_und_begrenzt` an das
    Hilfsfeld `quelle` anpassen (gleiche Quelle für die beiden ECHT-Zeilen); fremder Fingerabdruck
    setzt `mehrfach` nicht.
- [ ] **Step 2:** `cargo test --lib instanz::entdeckung` → FAIL (Feld fehlt).
- [ ] **Step 3: Implementieren.** Schlüssel des Vereinigens: `(kennung, fingerabdruck, quelle)`.
  Danach `mehrfach = true` für jeden Eintrag, dessen `(kennung, fingerabdruck)` in einem anderen
  vorkommt. `MdnsSucher` setzt `quelle = format!("{}|{}", s.fullname, s.host)`.
- [ ] **Step 4:** `cargo test --lib instanz::entdeckung` → PASS; `scripts/check-typ-codegen.sh`
  (erzeugt `mehrfach` in beiden Dateien, kein `quelle`).
- [ ] **Step 5: Commit** `fix: LAN-Ankündigungen je Quelle, Merker mehrfach (LLH-2181)`.

### Task 3: Erlaubte Netze für das Neuauflösen

**Files:**
- Modify: `Cargo.toml` (`if-addrs = "=0.15.0"`), `Cargo.lock`
- Modify: `src/instanz/entdeckung.rs` (Trait `Sucher`, `MdnsSucher`, neue Funktionen)
- Modify: `tests/instanz_vor_ort.rs` (`Attrappe` implementiert `eigene_netze`)
- Test: `src/instanz/entdeckung.rs`

**Interfaces:**
- Produces: `trait Sucher { fn suche(..); fn eigene_netze(&self) -> Vec<ipnet::IpNet>; }`;
  `pub fn ist_erlaubt(adresse: &str, netze: &[ipnet::IpNet]) -> bool`;
  `pub async fn suche_kennung(pool, kennung, fingerabdruck, dauer) -> Result<Vec<String>, AppError>`
  liefert nur erlaubte Adressen (Filter über die Netze desselben Suchers).

- [ ] **Step 1: Failing test** `nur_adressen_in_eigenen_netzen_sind_erlaubt` mit
  `netze = ["10.0.0.0/24", "2001:db8::/64", "169.254.0.0/16"]`: erlaubt `https://10.0.0.2:8443`,
  `https://[2001:db8::5]:1`; abgelehnt `https://10.0.1.2:8443`, `https://169.254.1.1:8443` (Netz
  enthält sie, Link-Local trotzdem nie), `https://[fe80::1]:8443`, `https://224.0.0.251:5353`,
  `https://0.0.0.0:1`, `https://elw.local:8443`, `kaputt`.
- [ ] **Step 2:** `cargo test --lib instanz::entdeckung::tests::nur_adressen` → FAIL.
- [ ] **Step 3: Implementieren.** `ist_erlaubt`: URL parsen, Host als `IpAddr` (sonst false),
  Link-Local/Multicast/unbestimmt → false, sonst `netze.iter().any(|n| n.contains(&ip))`.
  `MdnsSucher::eigene_netze`: `if_addrs::get_if_addrs()`, Schnittstellen mit `is_loopback()` und
  Link-Local-Adressen auslassen, `IpNet::with_netmask(ip, netmask)`. `suche_kennung` filtert mit den
  Netzen des registrierten Suchers. Test-`Attrappe`: `vec!["127.0.0.0/8".parse().unwrap()]`.
- [ ] **Step 4:** `cargo test --lib instanz::entdeckung` → PASS.
- [ ] **Step 5: Commit** `fix: Neuauflösen nur in eigenen Netzen (LLH-2181)`.

### Task 4: Neuauflösen als eigener Job mit Deckel

**Files:**
- Modify: `src/instanz/melden.rs` (`neu_aufloesen`, `melden_einmal_mit` ~897–908)
- Modify: `src/instanz/repo.rs` (neue `save_letzter_fehler`)
- Test: `tests/instanz_vor_ort.rs`

**Interfaces:**
- Consumes: `suche_kennung` aus Task 3.
- Produces: `const AUFLOESEN_MAX: Duration = 10 s`; `fn start_aufloesen(pool: &SqlitePool, identitaet: Identitaet, kopplung: KopplungZeile)`;
  `repo::save_letzter_fehler(conn, kopplung_id, fehler: &str)`.

- [ ] **Step 1: Failing tests / Anpassungen** in `tests/instanz_vor_ort.rs`:
  - Hilfe `async fn warte_auf<T>(frist: Duration, f: impl Fn() -> Future<Output = Option<T>>) -> T`
    (Abfrage alle 50 ms, panisch nach Frist 15 s).
  - `eine_direktkopplung_findet_ihre_gegenstelle_unter_neuer_adresse`,
    `unter_der_neuen_adresse_ohne_signierte_antwort_bleibt_die_alte`,
    `das_neuaufloesen_laeuft_je_meldung_hoechstens_einmal`: nach `melden` auf den erwarteten
    Zustand warten statt sofort prüfen (Adresse bzw. `letzter_fehler` beginnt mit „Antwort
    ungültig“).
  - Neu `eine_adresse_ausserhalb_der_netze_wird_nie_angefragt`: wie der Test „findet ihre
    Gegenstelle unter neuer Adresse“, aber die Attrappe nennt als eigene Netze nur `10.0.0.0/8`
    (Feld `netze` der Attrappe, Standard `127.0.0.0/8`). Nach `melden` und 2 s: Adresse bleibt
    `https://127.0.0.1:9`, kein `instanz_adresse_geaendert`. Ohne Filter fände der Job ELW 1.
  - Neu `der_meldelauf_wartet_nicht_auf_das_neuaufloesen`: Attrappe mit `suche` = 3 s Schlaf;
    `melden(&elw2)` kehrt in < 1 s zurück.
  - Neu `ein_laufendes_neuaufloesen_startet_keinen_zweiten_job`: Attrappe zählt `suche`-Aufrufe
    und schläft 1 s; zweimal `melden` direkt nacheinander → nach 2 s Zähler == 1.
- [ ] **Step 2:** `cargo test --test instanz_vor_ort aufloes` → neue Tests FAIL.
- [ ] **Step 3: Implementieren.** In `melden_einmal_mit` statt des Aufrufs `start_aufloesen(...)`
  und mit dem Netzfehler `f` weiter wie bisher (Fehlversuch speichern). `start_aufloesen`: static
  `Mutex<HashSet<(String, i64)>>` (eigene Kennung, Kopplungs-ID); belegt → nichts; sonst
  `tokio::spawn` mit Wächter, der den Eintrag beim Drop löst; darin
  `tokio::time::timeout(AUFLOESEN_MAX, neu_aufloesen(..))`: `Ok(Ok(Ok(neu)))` →
  `melden_einmal_mit(&pool, &neu, false)`; `Ok(Ok(Err(Some(e))))` → `save_letzter_fehler`;
  sonst nur `tracing::debug!`. `neu_aufloesen` bleibt für die Speicherung von Adresse, Pin und Spur
  zuständig.
- [ ] **Step 4:** `cargo test --test instanz_vor_ort` → PASS (ganze Datei).
- [ ] **Step 5: Commit** `fix: Neuauflösen als eigener Job mit 10-s-Deckel (LLH-2181)`.

### Task 5: Oberfläche — Knopf je Adresse, Hinweis „Mehrfach angekündigt“

**Files:**
- Modify: `frontend/src/instanz/InstanzkopplungSeite.tsx` (~936–980)
- Test: `frontend/src/instanz/InstanzkopplungSeite.test.tsx`

- [ ] **Step 1: Failing tests**:
  - Bestehenden Test „Im Netz suchen …“ auf zwei Adressen erweitern: zwei Knöpfe
    `getAllByRole('button', { name: /Übernehmen/ })`; Klick auf den zweiten trägt
    `https://10.0.1.2:8443` ein.
  - `zeigt bei mehrfach den Hinweis`: Eintrag mit `mehrfach: true` → Text „Mehrfach angekündigt –
    Adresse vor dem Übernehmen prüfen.“ sichtbar; ohne → nicht.
  - `ohne Adresse kein Knopf`: `adressen: []` → kein „Übernehmen“.
- [ ] **Step 2:** `mise exec -- pnpm -C frontend exec vitest run src/instanz/InstanzkopplungSeite.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren.** Je Adresse eine Zeile mit Adresse (Monospace wie bisher) und Knopf
  „Übernehmen“ (`aria-label` „{adresse} übernehmen“, `data-lfh="instanz-im-netz-waehlen"`); bei
  `mehrfach` ein `Alert type="warning"` klein im Eintrag. `rowKey` =
  `${kennung}-${fingerabdruck}-${adressen.join(',')}`.
- [ ] **Step 4:** Vitest-Datei PASS; `mise exec -- pnpm -C frontend exec tsc --noEmit -p .` und
  Prettier für die Datei grün.
- [ ] **Step 5: Commit** `fix: Liste im Netz mit Knopf je Adresse und Mehrfach-Hinweis (LLH-2181)`.

### Task 6: Doku und Abschluss

**Files:**
- Modify: `docs/anwender/kapitel/instanzkopplung.md` (Schritte 71–74, Absatz ~366–370, Abschnitt
  zum neuen Code ~272/411)
- Modify: `docs/architektur/11-risiken-und-technische-schulden.md` (R34: Mehrfach-Ankündigung,
  eigene Netze)
- Modify: `src/AGENTS.md`, „Backend — Instanzkopplung“: eine Regel „Die Adresse einer Kopplung
  ändert ein neuer Code nur, solange keine andere Org sie nutzt; jede Änderung in die Spur jeder
  aktiven Org (`repo::create_or_renew_kopplung`).“

- [ ] **Step 1:** Anwenderdoku: „Übernehmen“ steht je Adresse; Hinweis „Mehrfach angekündigt“
  erklären (andere Quelle, Adresse prüfen); Neuauflösen nur im eigenen Netz; ein neuer Code mit
  anderer Adresse wird abgelehnt, solange eine andere Organisation die Kopplung nutzt.
- [ ] **Step 2:** R34 und `src/AGENTS.md` ergänzen.
- [ ] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (Ergebnis für „Geprüft“
  im PR notieren).
- [ ] **Step 4: Commit** `docs: Adresse der Gegenstelle in Anwender- und Architekturdoku (LLH-2181)`.
- [ ] **Step 5:** Folgeaufgabe „Adresse der Standardkopplung an signierte Aussage binden“ in
  Zunder anlegen (`zunder-task-anlegen`), im PR verlinken.
