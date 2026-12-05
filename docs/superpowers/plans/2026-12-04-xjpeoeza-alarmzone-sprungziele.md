# Alarmzone: Sprungziele je Eingang — Umsetzungsplan (LLH-2429)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** „Öffnen“ an einem Eingang der Alarmzone landet an der Stelle der Handlung: sechs Sprünge
werden geschärft, der Rückfall im Frontend folgt dem Server.

**Architecture:** Den Pfad bildet weiter allein der Server beim Lesen (`src/benachrichtigung/text.rs`).
Zwei Seiten bekommen einen neuen Zielparameter nach dem Deeplink-Muster (`?kopplung=` an der
Geräteliste, `?meldung=` an den Lagemeldungen). `ersatzPfad` baut je Bezug denselben Pfad über die
Builder aus `routing/deeplinks.ts`.

**Tech Stack:** Rust (axum, sqlx/SQLite), React 19 + TypeScript, TanStack Query, Vitest, antd.

**Spec:** `docs/superpowers/specs/2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/xjpeoezaor2gu0ffrbbr5v6s

## Global Constraints

- Jede Aufgabe per `superpowers:test-driven-development`: erst der rote Test, dann der Code.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (`load_…`, `is…`); Prosa, Kommentare,
  Testnamen und Commits deutsch (`AGENTS.md`, „Bezeichner-Sprache“).
- Kein Template-Literal für Einsatz-Pfade im Frontend: nur Builder aus `routing/deeplinks.ts`.
- Die Formen `?auftrag=<id>` und `?kanal=<id>` im Server-Pfad bleiben unverändert
  (`alarm/hinweisInhalt.ts`, `zahlAusPfad`).
- Keine Migration, kein neuer Wire-Typ, keine neue API-Route, kein neuer Bezugstyp.
- Frontend-Kommandos über `mise exec -- pnpm …` in `frontend/`; kein `| tail` um Gate-Kommandos.
- Vor jeder Änderung an einer Datei die `AGENTS.md` auf ihrem Pfad lesen und
  `scripts/adr-fuer.sh <pfad>` aufrufen.
- Commit-Body trägt `Zunder: https://zunder.rubeen.dev/#/aufgabe/xjpeoezaor2gu0ffrbbr5v6s`.
- Der Sammel-Sprung des Eingangsbands (`BEZUG_ZIEL`, `zielPfad`, `zielVon`) bleibt unverändert
  (LLH-2462).

## Review Focus

1. **Alter Eingang, Bezug gelöscht** (Nachforderung, Kopplung, Meldung weg): der Pfad trägt die
   Kennung weiter, die Seite zeigt die Hinweisleiste statt eines leeren Sprungs. Tests: Aufgabe 4
   (unbekannte Kopplung), Aufgabe 5 (unbekannte Meldung); Nachforderung kann es schon.
2. **„Dienst zu lang“ an einer aufgelösten Einheit oder einer ohne laufende Schicht in der ganzen
   Kette:** kein Fehler, Stufe 2. Test: Aufgabe 2 („ohne Schicht“).
3. **Kopplung da, aber beendet, oder Person ohne Koppelrecht (Spiegel):** kein Dialog, der sofort
   am Server scheitert. Test: Aufgabe 4.
4. **`?kopplung=` zusammen mit `?einheit=` oder zweimal derselbe Link:** der Dialog öffnet einmal,
   der Parameter ist danach weg; der bestehende `?einheit=`-Auftrag bleibt. Test: Aufgabe 4
   (Parameter geräumt; die bestehenden Tests zu `?einheit=` bleiben grün).
5. **`ersatzPfad` ohne Einsatz oder für eine Org-Art:** nie `/einsaetze/null`, Org-Arten weiter in
   den Einsatz. Test: Aufgabe 3 (bestehende Fälle bleiben, die neue Tabelle deckt jeden Bezugstyp).

---

### Task 1: Server — einfache Pfade (Nachforderung, Lage-Übernahme, Kopplung, Führung)

**Files:**

- Modify: `src/benachrichtigung/text.rs` (`pfad`, Ende von `bilden_markiert`)
- Test: `src/benachrichtigung/tests.rs` (`pfade_folgen_den_deeplinks`,
  `nachforderung_titel_nennt_den_status_des_wechsels`)
- Test: `tests/benachrichtigung_nachforderung.rs`, `tests/benachrichtigung_meldung.rs`,
  `tests/benachrichtigung_stille_grenzen.rs`, `tests/instanz_vor_ort.rs`, `tests/instanz_fuehrung.rs`

**Interfaces:**

- Produces: `text::pfad(einsatz_id, bezug)` liefert
  `/einsaetze/{e}/nachforderungen?nachforderung={id}` für `Nachforderung` und die fünf
  Status-Bezüge, `/einsaetze/{e}/lagemeldungen?meldung={id}` für `LageUebernahme`,
  `/einsaetze/{e}/einstellungen/geraete?kopplung={id}` für `GeraetKopplung`. `bilden_markiert`
  liefert `/einsaetze/{e}/einsatzdaten?paneel=fuehrung` für die Arten `FuehrungAngefragt` und
  `FuehrungUngueltig`.

- [x] **Step 1: Rote Tests schreiben**

  `pfade_folgen_den_deeplinks` (Unit) nennt die neuen Formen ausdrücklich:

  ```rust
  assert_eq!(p(B::LageUebernahme, 3), "/einsaetze/7/lagemeldungen?meldung=3");
  for typ in [
      B::Nachforderung,
      B::NachforderungAngefordert,
      B::NachforderungZugesagt,
      B::NachforderungUnterwegs,
      B::NachforderungEingetroffen,
      B::NachforderungAbgelehnt,
  ] {
      assert_eq!(p(typ, 5), "/einsaetze/7/nachforderungen?nachforderung=5", "{}", typ.as_str());
  }
  assert_eq!(p(B::GeraetKopplung, 6), "/einsaetze/7/einstellungen/geraete?kopplung=6");
  ```

  Integration, je am gelesenen Eingang (`/api/notifications`):
  - `tests/benachrichtigung_nachforderung.rs`: die beiden bestehenden Pfad-Asserts (bei
    `nachforderung_eingetroffen_…` und `absetzen_meldet_s4`) erwarten
    `format!("/einsaetze/{e}/nachforderungen?nachforderung={nf}")`.
  - `src/benachrichtigung/tests.rs`, `nachforderung_titel_nennt_den_status_des_wechsels`: ebenso.
  - `tests/benachrichtigung_stille_grenzen.rs`, `nachforderung_ueberfaellig_je_erwarteter_zeit`:
    neuer Assert `w.eintrag("nachforderung_ueberfaellig").await["pfad"]` ==
    `format!("/einsaetze/{}/nachforderungen?nachforderung={nf}", w.einsatz)`.
  - `tests/benachrichtigung_stille_grenzen.rs`, `kopplung_laeuft_ab_einmal_je_ablaufzeit`:
    `format!("/einsaetze/{}/einstellungen/geraete?kopplung={kopplung}", w.einsatz)`.
  - `tests/benachrichtigung_meldung.rs`, `uebernahme_in_die_lage_erreicht_s2_und_einsatzleitung`:
    `…/lagemeldungen?meldung=<id der Meldung>`.
  - `tests/instanz_vor_ort.rs`, `eine_neue_anfrage_nach_der_ablehnung_…`:
    `…/einsatzdaten?paneel=fuehrung`.
  - `tests/instanz_fuehrung.rs`: an dem ersten Test, der `fuehrung_ungueltig` erwartet (Zeile
    ~1477), ein Assert auf den gelesenen Eintrag der Art: `pfad` ==
    `format!("/einsaetze/{e}/einsatzdaten?paneel=fuehrung")`. Gelesen wie in den Nachbartests der
    Datei (dieselbe Hilfe, die dort Titel prüft; gibt es keine, über `text::bilden` mit Art und
    Bezug der gespeicherten Zeile).

- [x] **Step 2: Rot bestätigen**

  Run: `cargo test --lib benachrichtigung::tests::pfade_folgen_den_deeplinks`
  Expected: FAIL (`/einsaetze/7/lagemeldungen` ≠ `…?meldung=3`).
  Run: `cargo test --test buendel_benachrichtigung -- benachrichtigung_nachforderung benachrichtigung_stille_grenzen::kopplung benachrichtigung_stille_grenzen::nachforderung benachrichtigung_meldung::uebernahme`
  Expected: FAIL an den Pfad-Asserts.

- [x] **Step 3: `text::pfad` und `bilden_markiert` ändern**

  In `pfad`: die drei Arme wie unter „Produces“; die Kommentare nennen den Builder
  (`nachforderungenPfad`, `lagemeldungenPfad`, `einsatzEinstellungenPfad`) und LLH-2429. In
  `bilden_markiert`: der Zweig für `FuehrungAngefragt` gilt auch für `FuehrungUngueltig` und
  liefert `…/einsatzdaten?paneel=fuehrung` (`einsatzdatenPfad`).

- [x] **Step 4: Grün bestätigen**

  Run: `cargo test --lib benachrichtigung::`
  Run: `cargo test --test buendel_benachrichtigung`
  Run: `cargo test --test instanz_vor_ort --test instanz_fuehrung`
  Expected: PASS. `tests/ios_push.rs` (im Bündel) vergleicht Push- und Anzeige-Pfad und bleibt grün.

- [x] **Step 5: Commit**

  `feat(benachrichtigung): Sprung zur Nachforderung, Lagemeldung, Kopplung und zum Paneel Führung (LLH-2429)`

### Task 2: Server — „Dienst zu lang“ zur laufenden Schicht, gemeinsamer Modul-Helfer

**Files:**

- Modify: `src/benachrichtigung/text.rs` (`rueckmeldung_pfad` geht im Helfer auf, neuer Zweig in
  `bilden_markiert`)
- Test: `src/benachrichtigung/tests.rs` (Retain-Wächter)
- Test: `tests/benachrichtigung_stille_grenzen.rs`

**Interfaces:**

- Consumes: `crate::abloesung::repo::load_wirksamen_traeger_tx(conn: &mut SqliteConnection,
einsatz_id: i64, einheit_id: i64) -> Result<Option<i64>, AppError>` (Einheit selbst oder nächster
  Vorfahr mit laufender Schicht); `crate::einsatz::berechtigung::load_ausgeblendete_module(pool,
einsatz_id, org_id) -> HashSet<&'static str>`.
- Produces (privat in `text.rs`, Namen frei, eine Stelle): ein Helfer, der die ausgeblendeten
  Module des Einsatzes einmal lädt (ohne Einsatzzeile: leere Menge wie heute der Rückfall), und
  `pub const LAUFENDE_SCHICHT_SQL: &str = "SELECT id FROM einsatz_abloesung WHERE einsatz_id = ? AND einheit_id = ? AND status = 'laufend'"`
  mit `pub const LAUFENDE_SCHICHT_SPALTEN: &[(&str, &str)]`: `einsatz_abloesung.{einsatz_id,
einheit_id, status}` und die Spalten, die `load_gliederung` liest: `einsatz_einheit.{einsatz_id,
ueber_einheit_id, name, aufgeloest_at}`.

- [x] **Step 1: Rote Tests schreiben**

  `tests/benachrichtigung_stille_grenzen.rs`, neue Tests neben `dienst_zu_lang_einmal_je_strecke`.
  Gemeinsamer Aufbau: Einheit bilden, `w.zeitachse(einheit, "eintreffen", "2026-12-03 06:00:00")`,
  `zu_lange_melden(&w.pool, &w.live, t("2026-12-03 18:01:00"))` == 1, dann
  `w.eintrag("dienst_zu_lang").await["pfad"]`. Eine laufende Schicht entsteht per

  ```rust
  "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
       rhythmus_quelle, faellig_at, angelegt_von_id) \
   VALUES (?, ?, '2026-12-03 06:00:00', 720, 'einheit', '2026-12-03 18:00:00', ?) RETURNING id"
  ```

  Ein Modul wird ausgeblendet wie in `tests/benachrichtigung_rueckmeldung.rs`
  (`INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar) VALUES (?, '<key>', 0)`).

  | Testname                                                                  | Aufbau                                                                                                              | erwarteter Pfad                                           |
  | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
  | `dienst_zu_lang_springt_zur_laufenden_schicht`                            | Schicht an der Einheit                                                                                              | `/einsaetze/{e}/abloesung?schicht={schicht}`              |
  | `dienst_zu_lang_einer_untereinheit_springt_zur_schicht_des_verbands`      | Verband mit Schicht, Trupp mit `ueber_einheit_id` = Verband (per `UPDATE einsatz_einheit`), Eintreffen nur am Trupp | `/einsaetze/{e}/abloesung?schicht={schicht des Verbands}` |
  | `dienst_zu_lang_ohne_schicht_oeffnet_den_seitenblick`                     | keine Schicht                                                                                                       | `/einsaetze/{e}/kraefteuebersicht?einheit={einheit}`      |
  | `dienst_zu_lang_bei_ausgeblendeter_abloesung_oeffnet_den_seitenblick`     | Schicht, `abloesung` ausgeblendet                                                                                   | `/einsaetze/{e}/kraefteuebersicht?einheit={einheit}`      |
  | `dienst_zu_lang_ohne_abloesung_und_kraefteuebersicht_springt_zur_einheit` | Schicht, beide ausgeblendet                                                                                         | `/einsaetze/{e}/einheiten/{einheit}`                      |

  Der Admin der Testwelt liest als System-Admin auch bei ausgeblendetem Modul (`w.eintrag`).

  `src/benachrichtigung/tests.rs`, neu
  `sprung_zur_laufenden_schicht_liest_nur_retain_spalten`: wie
  `sprung_zur_chat_nachricht_liest_nur_retain_spalten` über `text::LAUFENDE_SCHICHT_SPALTEN`, und
  `LAUFENDE_SCHICHT_SQL` läuft gegen die Testdatenbank (Muster `FAHRZEUG_DETAIL_SQL` in
  `detail_eines_fahrzeugs_liest_nur_retain_spalten`).

- [x] **Step 2: Rot bestätigen**

  Run: `cargo test --test buendel_benachrichtigung -- benachrichtigung_stille_grenzen::dienst_zu_lang`
  Expected: FAIL (Pfad `/einsaetze/{e}/einheiten/{id}`); die Wächter-Tests kompilieren erst mit
  den Konstanten.

- [x] **Step 3: Helfer und Zweig schreiben**

  In `bilden_markiert` neben dem Zweig der Rückmeldung:
  `art == DienstZuLang && bezug.typ == Einheit` → Reihenfolge aus der Spec, Änderung 3:
  1. Träger über `load_wirksamen_traeger_tx` (Verbindung aus dem Pool), dessen Schicht über
     `LAUFENDE_SCHICHT_SQL`; vorhanden und `abloesung` nicht ausgeblendet →
     `/einsaetze/{e}/abloesung?schicht={schicht}`;
  2. sonst `kraefteuebersicht` nicht ausgeblendet → `/einsaetze/{e}/kraefteuebersicht?einheit={id}`;
  3. sonst `pfad(einsatz_id, bezug)`.

  `rueckmeldung_pfad` nutzt denselben Helfer für die ausgeblendeten Module (Stufen 2 und 3).
  Kommentar am Zweig: „Ein Hinweis trägt seinen Ausweg“ (LLH-2274, LLH-2429), Verweis auf die ADR
  aus Aufgabe 6.

- [x] **Step 4: Grün bestätigen**

  Run: `cargo test --lib benachrichtigung::`
  Run: `cargo test --test buendel_benachrichtigung`
  Expected: PASS, auch die zwei Tests aus `benachrichtigung_rueckmeldung.rs`.

- [x] **Step 5: Commit**

  `feat(benachrichtigung): „Dienst zu lang“ springt zur laufenden Schicht (LLH-2429)`

### Task 3: Frontend — Builder und `ersatzPfad`

**Files:**

- Modify: `frontend/src/routing/deeplinks.ts` (`lagemeldungenPfad`, `einsatzEinstellungenPfad`)
- Modify: `frontend/src/alarm/benachrichtigungKatalog.ts` (`ersatzPfad`)
- Test: `frontend/src/routing/deeplinks.test.ts`, `frontend/src/alarm/benachrichtigungKatalog.test.ts`

**Interfaces:**

- Produces: `lagemeldungenPfad(einsatzId, opts: { von?; bis?; neu?; meldung?: number })` →
  `…/lagemeldungen?meldung=<id>`; `einsatzEinstellungenPfad(einsatzId, sektion, opts: { neu?;
einheit?; kopplung?: number })` → `…/einstellungen/geraete?kopplung=<id>`. Aufgaben 4 und 5
  lesen genau diese Parameter.

- [x] **Step 1: Rote Tests schreiben**

  `deeplinks.test.ts`:

  ```ts
  expect(lagemeldungenPfad(4, { meldung: 7 })).toBe(
    "/einsaetze/4/lagemeldungen?meldung=7",
  );
  expect(einsatzEinstellungenPfad(4, "geraete", { kopplung: 6 })).toBe(
    "/einsaetze/4/einstellungen/geraete?kopplung=6",
  );
  ```

  `benachrichtigungKatalog.test.ts`, neuer Fall „Ersatz ohne gelesenen Text folgt dem Server-Pfad
  (LLH-2429)“: eine erschöpfende Tabelle `const ERWARTET: Record<BenachrichtigungBezugTyp, string>`
  für `ersatzPfad({ art: 'meldung', bezug_typ, bezug_id: 9, einsatz_id: 4 })` (Art ohne
  Sonderfall), geprüft in einer Schleife über `Object.entries`. Werte, Basis `/einsaetze/4`:

  | Bezugstyp                               | Pfad                                            |
  | --------------------------------------- | ----------------------------------------------- |
  | `einsatz`                               | Basis                                           |
  | `meldung`                               | `/meldungen?meldung=9`                          |
  | `lage_uebernahme`                       | `/lagemeldungen?meldung=9`                      |
  | `auftrag`                               | `/auftraege?auftrag=9`                          |
  | `auftrag_empfaenger`                    | `/auftraege`                                    |
  | `befehl`                                | `/auftraege/befehle/9`                          |
  | `lagebericht`                           | `/lageberichte/9`                               |
  | `erinnerung`                            | `/erinnerungen?erinnerung=9`                    |
  | `abloesung`, alle `abloeser_*`          | `/abloesung?schicht=9`                          |
  | `schichtplan_wechsel`                   | `/abloesung?ansicht=plan&wechsel=9`             |
  | `lagebesprechung`                       | `/lagebesprechung`                              |
  | `nachforderung`, alle `nachforderung_*` | `/nachforderungen?nachforderung=9`              |
  | `gefahrengebiet`                        | `/lagekarte?gefahrengebiet=9`                   |
  | `person`                                | `/personen/9`                                   |
  | `einheit`                               | `/einheiten/9`                                  |
  | `fahrzeug`                              | `/fahrzeuge?fahrzeug=9`                         |
  | `chat_nachricht`                        | `/chat`                                         |
  | `geraet_kopplung`                       | `/einstellungen/geraete?kopplung=9`             |
  | `adapter`                               | `/admin/einstellungen/anbindungen` (ohne Basis) |

  Dazu die Art-Sonderfälle: `fuehrung_angefragt` und `fuehrung_ungueltig` (Bezug `einsatz`) →
  `/einsaetze/4/einsatzdaten?paneel=fuehrung`; `dienst_zu_lang` (Bezug `einheit`, id 3) →
  `/einsaetze/4/kraefteuebersicht?einheit=3`; `fuehrung_uebernommen` und `speicher_kontingent`
  bleiben `/einsaetze/4`. Im bestehenden Fall „Ersatz ohne gelesenen Text …“ werden die zwei
  Erwartungen angepasst: Lage-Übernahme → `…/lagemeldungen?meldung=7`, Auftrag →
  `…/auftraege?auftrag=3`.

- [x] **Step 2: Rot bestätigen**

  Run (in `frontend/`): `mise exec -- pnpm vitest run src/routing/deeplinks.test.ts src/alarm/benachrichtigungKatalog.test.ts`
  Expected: FAIL (Typfehler an `meldung`/`kopplung` bzw. alte Pfade).

- [x] **Step 3: Builder erweitern, `ersatzPfad` umbauen**

  `ersatzPfad` behält seine vier Vorab-Regeln (Adapter, kein Einsatz, Aufbewahrung, Org-Art) und
  entscheidet danach: erst die Art-Sonderfälle (Führung, Rückmeldung, Dienst zu lang), dann ein
  `switch` über `e.bezug_typ`, der je Bezug den Builder aus der Spec-Tabelle (Änderung 6) ruft;
  `default`: `zielPfad(zielVon(e), e.einsatz_id)`. `BEZUG_ZIEL`, `zielPfad`, `zielVon` bleiben
  unverändert. Der Doc-Kommentar von `ersatzPfad` nennt die drei bleibenden Abweichungen
  (`auftrag_empfaenger`, `chat_nachricht`, Schicht bei `dienst_zu_lang`) und die ADR.

- [x] **Step 4: Grün bestätigen**

  Run: `mise exec -- pnpm vitest run src/routing src/alarm`
  Run: `mise exec -- pnpm tsc -b --noEmit` (bzw. das Typprüf-Skript aus `frontend/package.json`)
  Expected: PASS.

- [x] **Step 5: Commit**

  `feat(alarm): Rückfall ohne gelesenen Text folgt dem Server-Pfad (LLH-2429)`

### Task 4: Frontend — Geräteliste `?kopplung=` öffnet „Verlängern“

**Files:**

- Modify: `frontend/src/pages/einstellungen/EinsatzGeraete.tsx`
- Modify: `frontend/src/routing/rollGedaechtnis.ts` (`ZIEL_PARAMETER` + `'kopplung'`)
- Modify: `frontend/src/index.css` (Hervorhebung auch für `[data-lfh='geraet-eintrag']`)
- Test: `frontend/src/pages/einstellungen/EinsatzGeraete.test.tsx`

**Interfaces:**

- Consumes: `useQueryParamSelektion('kopplung', stand, anwenden)` und `deeplinkStand([geraeteQ])`
  aus `routing/useQueryParamSelektion.ts`; `DeeplinkHinweis` (`lage`, `sache`); `HERVORGEHOBEN` aus
  `components/Datensicht.tsx`; `istBeendet(k)`, `darfKoppeln`, `setVerlaengernFuer`.

- [x] **Step 1: Rote Tests schreiben**

  Neuer `describe('Sprung auf eine Kopplung (LLH-2429)')` mit dem Gerüst der Datei
  (`stelleBereit`, `rendern(route)`); eine aktive Kopplung id 5 „UHS Nord · Tablet 1“ und eine
  beendete id 6 wie im Test „zeigt jede Kopplung …“:

  - `?kopplung=5` öffnet „Verlängern“ für das Gerät: `await screen.findByRole('dialog', { name:
'Verlängern — UHS Nord · Tablet 1' })`; die Zeile trägt die Klasse `zeile-hervorgehoben`
    (`closest('[data-lfh="geraet-eintrag"]')`).
  - `?kopplung=6` (beendet): Zeile hervorgehoben, `screen.queryByRole('dialog')` ist `null`.
  - am Spiegel (`stelleBereit({ spiegel: … })` wie im Test „koppelt am Spiegel nicht“) mit
    `?kopplung=5`: Zeile hervorgehoben, kein Dialog.
  - `?kopplung=99`: `await screen.findByText('Kopplung #99 gibt es nicht (mehr)')`, kein Dialog.
  - Parameter geräumt: nach dem Öffnen den Dialog schließen (Abbrechen); er öffnet nicht erneut,
    und ein in die Route gehängter Ort-Leser (`useLocation().search`, Muster der Nachbartests mit
    Adresse) zeigt kein `kopplung`.

- [x] **Step 2: Rot bestätigen**

  Run: `mise exec -- pnpm vitest run src/pages/einstellungen/EinsatzGeraete.test.tsx -t 'Sprung auf eine Kopplung'`
  Expected: FAIL (kein Dialog, kein Hinweis).

- [x] **Step 3: Auftrag einbauen**

  In `EinsatzGeraete` vor den frühen Rückgaben: `const [hervorgehobenId, setHervorgehobenId] =
useState<number | null>(null)` und

  ```ts
  const kopplungHinweis = useQueryParamSelektion(
    "kopplung",
    leitung ? deeplinkStand([geraeteQ]) : !daten.laedt,
    (kid) => {
      /* ohne Leitung: nichts; Kopplung suchen, sonst `return false`;
                  hervorheben; nicht beendet und darfKoppeln → setVerlaengernFuer(k) */
    },
  );
  ```

  Ohne Einsatzleitung wird der Parameter still geräumt (kein `false`). Die Hülle
  `data-lfh="geraet-eintrag"` bekommt `className={k.id === hervorgehobenId ? HERVORGEHOBEN :
undefined}` und rollt einmal ins Bild (`scrollIntoView?.({ block: 'center' })`, Muster
  `ErinnerungenPage`, „Einmal ins Bild rollen“). `<DeeplinkHinweis lage={kopplungHinweis}
sache="Kopplung" />` steht über der Liste im Paneel „Gekoppelte Geräte“. `index.css`: der
  Selektorliste der Regel `.zeile-hervorgehoben` einen dritten Selektor
  `[data-lfh='geraet-eintrag'].zeile-hervorgehoben` anfügen, Kommentar ergänzen. Der Kommentar im
  Dateikopf nennt `?kopplung=<id>` neben `?einheit=<id>`.

  **Nach dem Review geändert:** `index.css` bleibt unverändert (ein neuer Selektor hätte das
  erzeugte Design System veraltet). Die Hülle trägt stattdessen die vorhandene Marke
  `data-lfh="datensicht-karte"`, für die die Regel `.zeile-hervorgehoben` schon gilt.

- [x] **Step 4: Grün bestätigen**

  Run: `mise exec -- pnpm vitest run src/pages/einstellungen src/routing/rollGedaechtnis.guard.test.ts src/components/DeeplinkHinweis.guard.test.ts`
  Expected: PASS (der Wächter verlangt `kopplung` in `ZIEL_PARAMETER`).

- [x] **Step 5: Commit**

  `feat(geraete): „Kopplung läuft ab“ öffnet „Verlängern“ am Gerät (LLH-2429)`

### Task 5: Frontend — Lagemeldungen `?meldung=` hebt die Zeile hervor

**Files:**

- Modify: `frontend/src/pages/LagemeldungenPage.tsx`
- Test: `frontend/src/pages/LagemeldungenPage.test.tsx`

**Interfaces:**

- Consumes: `useQueryParamSelektion('meldung', deeplinkStand([lageQuery, einsatzQuery]), anwenden)`;
  `filtereLagemeldungen(eintraege, filter)` und `filterZuruecksetzen` der Seite; `HERVORGEHOBEN`;
  `DeeplinkHinweis`. `meldung` steht schon in `ZIEL_PARAMETER`.

- [x] **Step 1: Rote Tests schreiben**

  Neuer `describe('Sprung auf eine Lagemeldung (LLH-2429)')` mit `renderPage` der Datei und zwei
  Lagemeldungen (Zeile A: `meldung_id` 3, ohne Koordinaten; Zeile B: `meldung_id` 4, mit):

  - `?meldung=3`: die Zeile mit dem Text von A trägt `zeile-hervorgehoben`
    (`closest('li')`), B nicht; die Adresse trägt danach kein `meldung`.
  - `?meldung=3&ort=mit` (der Ortsfilter verbirgt A): A ist sichtbar und hervorgehoben, die Adresse
    trägt weder `meldung` noch `ort`.
  - `?meldung=4&ort=mit` (der Filter verbirgt B nicht): B hervorgehoben, `ort=mit` bleibt.
  - `?meldung=99`: `await screen.findByText('Lagemeldung #99 gibt es nicht (mehr)')`.

- [x] **Step 2: Rot bestätigen**

  Run: `mise exec -- pnpm vitest run src/pages/LagemeldungenPage.test.tsx -t 'Sprung auf eine Lagemeldung'`
  Expected: FAIL.

- [x] **Step 3: Sprung einbauen**

  Vor den frühen Rückgaben: Zustand `hervorgehobenMeldungId` und `scrollZiel`;
  `anwenden(mid)`: Zeile über `eintraege.find((l) => l.meldung_id === mid)` suchen, sonst `return
false`; verbirgt der aktuelle Filter sie (`!filtereLagemeldungen([zeile], filter).length`),
  `filterZuruecksetzen()`; hervorheben und Rollziel setzen. `Zeitachseneintrag` der Zeile bekommt
  `data-lfh="datensicht-karte"`, `data-meldung-id={l.meldung_id}` und `className={… ? HERVORGEHOBEN
: undefined}` (wie `etb/EtbZeitachse.tsx`), gerollt wird einmal, sobald die Zeile im DOM steht.
  `<DeeplinkHinweis lage={…} sache="Lagemeldung" />` über der Liste. Filterwechsel und
  Parameter-Räumung laufen im selben Zug über `useAdressAenderung`, wenn `filterZuruecksetzen` und
  die Räumung sich sonst überschreiben (`frontend/AGENTS.md`, „Ansicht und Filter gehören in die
  Adresse“: mehrere Schreiber im selben Zug).

- [x] **Step 4: Grün bestätigen**

  Run: `mise exec -- pnpm vitest run src/pages/LagemeldungenPage.test.tsx src/routing/rollGedaechtnis.guard.test.ts`
  Expected: PASS.

- [x] **Step 5: Commit**

  `feat(lagemeldungen): „In die Lage übernommen“ springt zur Zeile der Meldung (LLH-2429)`

### Task 6: ADR, Regeln und Doku

**Files:**

- Create: `docs/architektur/entscheidungen/ADR-<nächste freie Nummer>-das-sprungziel-eines-hinweises-bildet-der-server-beim-lesen.md`
- Modify: `src/AGENTS.md` („Benachrichtigungen“), `frontend/AGENTS.md` („Deeplink-Muster“)
- Modify: `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md` (Verweis an F2)
- Modify: `docs/anwender/kapitel/geraete-koppeln.md`, `nachforderung.md`, `meldungen.md`,
  `lagemeldungen.md`, `abloesung.md`, `meldebild.md`, `instanzkopplung.md`
- Modify: Kommentare in `src/benachrichtigung/text.rs` und
  `frontend/src/alarm/benachrichtigungKatalog.ts` (ADR-Nummer einsetzen)

- [x] **Step 1: ADR schreiben**

  Nummer nach `git fetch origin alpha` und `scripts/adr-fuer.sh --alle` (nächste freie; offene PRs
  beachten). Vorlage `VORLAGE.md`, unter 80 Zeilen, `status: akzeptiert` (Entscheidung 4 der
  Freigabe vom 04.12.2026), `datum: 2026-12-04`, `herleitung`: die Spec. `gilt_fuer`:
  `src/benachrichtigung/text.rs`, `src/benachrichtigung/adapter.rs`,
  `frontend/src/alarm/benachrichtigungKatalog.ts`. Regeln wörtlich aus der Spec, „Mitänderungen“
  (fünf Regeln). Prüfblock:

  ```sh
  verlange 'pub fn pfad\(einsatz_id: i64, bezug: Bezug\)' 'src/benachrichtigung/text.rs'
  verlange 'load_ausgeblendete_module' 'src/benachrichtigung/text.rs'
  verbiete '`/einsaetze/' 'frontend/src/alarm/benachrichtigungKatalog.ts'
  ```

- [x] **Step 2: Regeln und Doku nachziehen**

  - `src/AGENTS.md`, „Benachrichtigungen“: am Satz zum neuen Bezug („sein Modul und seinen Pfad“)
    ein Halbsatz mit Verweis auf die ADR und die Tabelle der Spec. Die Regel selbst steht nur in
    der ADR.
  - `frontend/AGENTS.md`, „Deeplink-Muster“: `?kopplung=` (Auftrag an der Geräteliste, öffnet
    „Verlängern“) und `?meldung=` an den Lagemeldungen (Zeilenmarke) in der Liste der Parameter.
  - LLH-2274-Spec, Zeile F2: „umgesetzt, Tabelle in
    `2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md`“.
  - Anwenderkapitel: je ein Satz an der Stelle, die den Eingang beschreibt (Fundstellen:
    `geraete-koppeln.md` „Kopplung läuft ab“, `nachforderung.md` „Nachforderung überfällig“,
    `meldungen.md` und `lagemeldungen.md` „In die Lage übernommen“, `abloesung.md` und
    `meldebild.md` „Dienst zu lang“, `instanzkopplung.md` „Ungültige Übernahme“ und „Führung
    angefragt“). Vorher `docs/anwender/AGENTS.md` lesen (Kapitelform, Wächter).

- [x] **Step 3: Wächter laufen lassen**

  Run: `scripts/check-adr-nummern.sh` und der ADR-Wächter aus `scripts/check-all.sh` (Bündel
  `schnell`: `./scripts/check-all.sh --nur schnell` bzw. der im Skriptkopf genannte Aufruf).
  Run (in `frontend/`): `mise exec -- pnpm prettier --check AGENTS.md`
  Expected: grün.

- [x] **Step 4: Commit**

  `docs(alarmzone): ADR und Doku zum Sprungziel je Eingang (LLH-2429)`

### Task 7: Sammel-Gate

- [x] **Step 1:** Run: `./scripts/check-all.sh --geaendert --ohne-e2e` — Expected: alle Schritte grün.
      **Ist (04.12.2026):** in Teilen gefahren, weil der ganze Lauf das Zeitlimit der
      Cloud-Sitzung (2 h) reißt. Grün: Schnellprüfungen (14 Schritte), Frontend-Suite (1529
      Dateien), Rust-Unit-Tests (5654) und die Integrationsziele bis `buendel_einsatz`, dazu
      `instanz_fuehrung` und `instanz_vor_ort`. Lokal nicht gelaufen: die übrigen
      Integrationsziele, Schritt 15 (dev-seeds) und Schritt 19 (Release-Binary).
- [x] **Step 2:** Rote Schritte beheben (Format: `scripts/check-fmt.sh`, Prettier), erneut laufen
      lassen, Fixes committen. Rot war nur der Design-System-Wächter (Befund I1 des Reviews).
