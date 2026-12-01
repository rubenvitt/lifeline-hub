# Zeitpunkte und Zahlen gespiegelter Zeilen prüfen (LLH-2339) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Spiegel-Übernahme lässt keinen ungültigen Zeitpunkt und keine Zahl außerhalb der API-Grenzen in gespiegelte Tabellen.

**Architecture:** `schema::lies_schema` markiert Zeitspalten nach Namensregel plus Listen (`spiegel::werte`). Eine Prüffunktion in `spiegel::werte` bearbeitet die abgebildeten Werte jeder Zeile (Kopf und übrige) vor dem Schreiben. Eine neue Zeile mit ungültiger Pflichtspalte ohne Vorgabe wird ausgelassen, mit haftendem Hinweis wie „zu groß“.

**Tech Stack:** Rust, sqlx/SQLite, chrono, tokio-Tests.

**Spec:** `docs/superpowers/specs/2026-12-01-pujt97kp-spiegel-zeitspalten-pruefen-design.md`

Zunder: https://zunder.rubeen.dev/#/aufgabe/pujt97kp3v5hrn7b4a1re83x

## Global Constraints

- Gültiger Zeitpunkt: `zeit::parse_streng(s)` ist `Some` und das Jahr liegt in `0..=9999`.
- `''` ist gültig nur in einer Spalte mit Vorgabe `''` (heute `einsatz.angelegt_at`); `NULL` ist immer gültig.
- Ungültig + nullbar → `NULL`; ungültig + `NOT NULL` → Spalte aus den Werten entfernen; neue Zeile + `NOT NULL` ohne Vorgabe ungültig → Zeile nicht schreiben, nicht nachholen, haftender Hinweis.
- Zahlen: `einsatz_einstellungen.retention_dauer_tage` (`einsatz::einstellungen::ist_gueltige_retention_dauer`, 1–3650), `schichtplan_max_dienst_min` (`abloesung::schichtplan::MAX_DIENST_BEREICH`, 60–1440), `schichtplan_min_ruhe_min` (`MIN_RUHE_BEREICH`, 0–1440). Ungültig (keine ganze Zahl oder außerhalb) → Spalte aus den Werten entfernen. `NULL` gültig.
- Hinweise je Lieferung, Tabelle und Spalte zusammengefasst; `tracing::warn` mit Kennung, Tabelle, Spalte, Wert auf 40 Zeichen gekürzt.
- Bezeichner nach `AGENTS.md` „Bezeichner-Sprache“ (Fachbegriffe deutsch, Technik englisch); Prosa, Testnamen und Commits deutsch.
- Jeder Commit-Body trägt `Zunder: https://zunder.rubeen.dev/#/aufgabe/pujt97kp3v5hrn7b4a1re83x`.
- Tests laufen mit `cargo test --lib <filter>` im Repo-Wurzelverzeichnis.

## Review Focus

1. Ein vorhandener Spiegel, dessen gültiger `retention_bis` ungültig nachgeliefert wird, darf ihn nicht behalten: erwartet `NULL` (Task 4, Test `ungueltige_frist_ersetzt_eine_gueltige_durch_leer`).
2. Ein abgelehnter neuer ETB-Eintrag darf den Stand nicht festhalten und nicht in jedem Takt wiederkommen; der Hinweis bleibt über die nächste Übernahme stehen (Task 4, Test `neuer_etb_eintrag_mit_ungueltiger_ereigniszeit_fehlt_mit_haftendem_hinweis`).
3. Kommt dieselbe Zeile später gültig, verschwindet der haftende Hinweis (Task 4, gleicher Test, zweiter Teil).
4. `''` in `einsatz.angelegt_at` eines alten Einsatzes erzeugt keinen Hinweis (Task 3, Test `leerer_text_nur_bei_vorgabe_leer`).
5. Ein Zeitpunkt als JSON-Zahl oder Bool statt Text ist ungültig (Task 3, Test `kein_text_ist_ungueltig`).

---

### Task 1: Gespeicherter Zeitpunkt in `zeit`

**Files:**
- Modify: `src/zeit.rs`

**Interfaces:**
- Produces: `pub const JAHRE_GESPEICHERT: std::ops::RangeInclusive<i32> = 0..=9999;` und `pub fn ist_gespeicherter_zeitpunkt(s: &str) -> bool`.

- [x] **Step 1: Test schreiben** in `zeit::tests`: `gespeicherter_zeitpunkt_verlangt_format_und_vierstelliges_jahr` mit
  `assert!(ist_gespeicherter_zeitpunkt("2026-12-01 10:00:00"))`, `assert!(ist_gespeicherter_zeitpunkt("1995-05-23 08:00:00"))`, `assert!(ist_gespeicherter_zeitpunkt("9999-12-31 23:59:59"))`, und `!` für `"+262142-12-31 00:00:00"`, `"10000-01-01 00:00:00"`, `"-0001-01-01 00:00:00"`, `"2026-11-01T00:00:00"`, `"2026-9-3 1:02:03"`, `"2026-12-01"`, `""`.
- [x] **Step 2:** `cargo test --lib zeit::tests::gespeicherter` → FAIL (nicht definiert).
- [x] **Step 3:** Implementieren: `parse_streng(s).is_some_and(|t| JAHRE_GESPEICHERT.contains(&t.year()))`; Doc-Kommentar: Rundreise allein lässt `+262142` durch (chrono formatiert es mit Vorzeichen).
- [x] **Step 4:** Test → PASS.
- [x] **Step 5:** Commit `feat(zeit): gespeicherten Zeitpunkt prüfen (LLH-2339)`.

### Task 2: Zeitspalten erkennen, Listen und Schema-Wächter

**Files:**
- Create: `src/instanz/spiegel/werte.rs` (Modul in `src/instanz/spiegel/mod.rs` eintragen)
- Modify: `src/instanz/spiegel/schema.rs` (`Spalte`, `lies_schema`)

**Interfaces:**
- Produces in `werte.rs`:
  - `pub const ZEITPUNKTE_OHNE_ENDUNG: &[(&str, &str)]` – mindestens `etb_eintrag.ereigniszeit`, `meldung.ereigniszeit`, `einsatz_pegel.prognose_zeit`, `lagebericht.zeitstand`, `befehl.zeitstand`, `einsatz_plan_wechsel.zeitpunkt`, `einsatz_planschicht.von`, `einsatz_planschicht.bis`, `fernmeldeskizze_schriftfeld.gueltig_ab`; vollständig macht sie Wächter 1 (Tabellenzugehörigkeit gegen die Referenz-DB prüfen; `pressemitteilung.zeitstand` nur, wenn gespiegelt).
  - `pub const KEINE_ZEITPUNKTE: &[(&str, &str, &str)]` (Tabelle, Spalte, Grund): `karte_fremdebene.quelle_last_modified` („HTTP-Kopf Last-Modified, Text der Quelle“), `karte_fremdebene.quelle_etag`, `einsatz_person.geburtsdatum` („nur Datum“), `einsatz_schichtmodell.wechselzeiten` („JSON mit Uhrzeiten HH:MM“), `einsatz_einstellungen.zeitdarstellung` („Aufzählung“), `etb_eintrag.von` („Absender, Freitext“), `auftrag.zeit` („Freitext Zeit/Wann“), dazu was Wächter 1 sonst findet.
  - `pub fn ist_zeitspalte(tabelle: &str, spalte: &str, typ: &str) -> bool`: `typ` TEXT (ohne Groß/Klein) und (Endung `_at`/`_seit`/`_bis` oder in `ZEITPUNKTE_OHNE_ENDUNG`) und nicht in `KEINE_ZEITPUNKTE`.
- Produces in `schema.rs`: `Spalte { …, pub zeitpunkt: bool, pub nullbar: bool, pub vorgabe_leer: bool }` (`nullbar = notnull == 0`, `vorgabe_leer = dflt_value == Some("''")`).

- [x] **Step 1: Wächter-Tests schreiben** in `werte::tests` (Referenzschema über `schema::schema()` bzw. `pragma_table_info` auf `crate::db::test_pool()`):
  - `jede_spalte_die_nach_zeit_klingt_ist_eingeordnet`: jede TEXT-Spalte jeder Tabelle aus `art::GESPIEGELT`, deren Name `zeit|datum|seit|bis|von|frist|termin|uhr` enthält oder auf `_ab`/`_at` endet, ist `ist_zeitspalte` oder steht in `KEINE_ZEITPUNKTE`; die Meldung nennt alle fehlenden `tabelle.spalte`.
  - `jede_spalte_mit_jetzt_vorgabe_ist_zeitspalte`: `dflt_value` enthält `'now'` → `Spalte::zeitpunkt`.
  - `jeder_listeneintrag_nennt_eine_gespiegelte_spalte`: alle Einträge aus `ZEITPUNKTE_OHNE_ENDUNG` und `KEINE_ZEITPUNKTE` existieren im Schema.
  - `einsatz_hat_die_erwarteten_zeitspalten`: `einsatz.abgeschlossen_at`, `retention_bis`, `geloescht_at`, `geschwaerzt_at`, `nachbereitung_bis` sind `zeitpunkt && nullbar`; `angelegt_at` ist `zeitpunkt && vorgabe_leer`.
- [x] **Step 2:** `cargo test --lib instanz::spiegel::werte` → FAIL (Kompilierfehler).
- [x] **Step 3:** Felder in `Spalte` und `lies_schema` ergänzen, `werte.rs` mit Listen und `ist_zeitspalte` anlegen; Listen vervollständigen, bis Wächter 1 grün ist (jede neue Ausnahme mit Grund).
- [x] **Step 4:** `cargo test --lib instanz::spiegel` → PASS (auch `schema::tests`).
- [x] **Step 5:** Commit `feat(spiegel): Zeitspalten gespiegelter Tabellen erkennen (LLH-2339)`.

### Task 3: Prüffunktion für abgebildete Werte

**Files:**
- Modify: `src/instanz/spiegel/werte.rs`

**Interfaces:**
- Consumes: `zeit::ist_gespeicherter_zeitpunkt`, `schema::Tabelle`, `Spalte::{zeitpunkt, nullbar, pflicht, vorgabe_leer}`.
- Produces:
  - `pub const ZAHLEN: &[(&str, &str, fn(i64) -> bool)]` mit den drei Spalten aus den Global Constraints.
  - `pub enum Umgang { Leer, NichtGeliefert }`
  - `pub struct Abweichung { pub spalte: String, pub umgang: Umgang, pub wert: String /* gekürzt auf 40 Zeichen */ }`
  - `pub struct Geprueft { pub abweichungen: Vec<Abweichung>, pub pflicht_ohne_vorgabe: Option<String> /* Spaltenname */ }`
  - `pub fn pruefe(t: &Tabelle, werte: &mut Vec<(String, Value)>) -> Geprueft`. `pflicht_ohne_vorgabe` ist gesetzt, wenn eine entfernte Spalte `pflicht` ist (NOT NULL ohne Vorgabe).

- [x] **Step 1: Tests schreiben** (synthetische `Tabelle` mit Spalten oder aus `schema::schema()`):
  - `ungueltiger_zeitpunkt_in_nullbarer_spalte_wird_leer`: `einsatz` mit `abgeschlossen_at = "+262142-12-31 00:00:00"` → Wert `Value::Null`, eine `Abweichung { umgang: Leer }`, `pflicht_ohne_vorgabe == None`.
  - `iso_mit_t_ist_ungueltig`: `retention_bis = "2026-11-01T00:00:00"` → `Null`.
  - `ungueltiger_zeitpunkt_in_pflichtspalte_mit_vorgabe_faellt_weg`: `einsatz.begonnen_at` ungültig → Spalte nicht mehr in `werte`, `NichtGeliefert`, `pflicht_ohne_vorgabe == None`.
  - `pflichtspalte_ohne_vorgabe_wird_gemeldet`: `etb_eintrag.ereigniszeit = "x"` → Spalte entfernt, `pflicht_ohne_vorgabe == Some("ereigniszeit")`.
  - `leerer_text_nur_bei_vorgabe_leer`: `einsatz.angelegt_at = ""` → keine Abweichung; `einsatz.abgeschlossen_at = ""` → `Leer`.
  - `kein_text_ist_ungueltig`: `abgeschlossen_at = 20261201` (Zahl) und `true` → `Leer`.
  - `gueltige_werte_bleiben_unveraendert`: gültiger Zeitpunkt, `NULL`, Nicht-Zeitspalte (`bezeichnung = "+262142"`) → `werte` gleich, keine Abweichung.
  - `zahlen_ausserhalb_der_api_grenzen_fallen_weg`: `einsatz_einstellungen` mit `retention_dauer_tage = 1_000_000_000`, `schichtplan_min_ruhe_min = i64::MAX`, `schichtplan_max_dienst_min = 59` → alle drei entfernt, `NichtGeliefert`; `retention_dauer_tage = 3650`, `schichtplan_min_ruhe_min = 0`, `NULL` bleiben; `retention_dauer_tage = 1.5` → entfernt.
- [x] **Step 2:** `cargo test --lib instanz::spiegel::werte` → FAIL.
- [x] **Step 3:** `pruefe` implementieren.
- [x] **Step 4:** Tests → PASS.
- [x] **Step 5:** Commit `feat(spiegel): Zeitpunkte und Zahlen der Gegenstelle prüfen (LLH-2339)`.

### Task 4: In der Übernahme anwenden, Hinweise

**Files:**
- Modify: `src/instanz/spiegel/uebernehmen.rs` (`kopf_uebernehmen`, `uebernehme_zeilen`, neue Hinweis-Helfer neben `zu_gross_anfang`)
- Modify: `src/instanz/spiegel/abgleich.rs` (`build_hinweis`, `hinweise_fortschreiben`)
- Test: `src/instanz/spiegel/tests.rs`, `src/instanz/spiegel/abgleich.rs` (Unit)

**Interfaces:**
- Consumes: `werte::pruefe`, `Geprueft`, `Umgang`.
- Produces: `pub(super) fn ungueltig_anfang(art: &str, schluessel: &str) -> String` = `"Zeile {art} {schluessel} hat einen ungültigen Zeitpunkt"`; Hinweis dazu `"{anfang} ({spalte}) und liegt nur an der führenden Instanz."`. Zusammengefasster Hinweis: `"Wert der Gegenstelle ungültig: {art}.{spalte} in {n} Zeile(n), {leer übernommen|nicht übernommen}."`.

- [x] **Step 1: Tests schreiben** in `tests.rs` (Muster: `zwei_seiten`, `exec` am Führer, `abgleichen_mit_hinweisen`, Wert per `UPDATE` am Führer setzen):
  - `ein_einsatz_mit_abschluss_am_rand_kommt_mit_leerem_zeitpunkt_an`: Führer-Einsatz mit `abgeschlossen_at = '+262142-12-31 00:00:00'` und `retention_bis = '2026-11-01T00:00:00'` → am Spiegel beide `NULL`, Hinweise nennen `einsatz.abgeschlossen_at` und `einsatz.retention_bis`.
  - `ungueltige_frist_ersetzt_eine_gueltige_durch_leer`: erst `retention_bis = '2027-01-01 00:00:00'` abgleichen (Spiegel hat ihn), dann `'+262142-12-31 00:00:00'` → Spiegel `NULL`.
  - `neuer_etb_eintrag_mit_ungueltiger_ereigniszeit_fehlt_mit_haftendem_hinweis`: drei ETB-Einträge, der zweite mit `ereigniszeit = '2026-11-01T08:00:00'` → Spiegel hat 2 Einträge, Stand = Stand des Führers (nicht davor), Hinweis beginnt mit `ungueltig_anfang("etb_eintrag", <schluessel>)`; zweiter Abgleich ohne Änderung liefert 0 Zeilen und `einsatz_spiegel.hinweis` enthält ihn weiter; dann am Führer `ereigniszeit` gültig setzen → nächster Abgleich bringt den Eintrag, der Hinweis ist weg.
  - `vorhandener_etb_eintrag_behaelt_seine_ereigniszeit`: Eintrag erst gültig abgleichen, dann ungültig ändern (und `inhalt` ändern) → Spiegel hat neuen `inhalt`, alte `ereigniszeit`.
  - `einstellungen_mit_zahlen_ausserhalb_der_grenzen_kommen_ohne_sie_an`: Führer `einsatz_einstellungen` mit `retention_dauer_tage = 1000000000` → Spiegel-Spalte `NULL`, Hinweis vorhanden.
  - In `abgleich.rs` Unit: `ungueltiger_zeitpunkt_haftet_bis_die_zeile_erledigt_ist` (analog zum bestehenden „zu groß“-Test mit `build_hinweis`).
- [x] **Step 2:** `cargo test --lib instanz::spiegel` → FAIL.
- [x] **Step 3:** Umsetzen:
  - `kopf_uebernehmen`: nach `abbilden`, vor `limit_gelieferte_nummer`, `werte::pruefe`; `pflicht_ohne_vorgabe` kann am Kopf nicht vorkommen (`einsatz` hat keine solche Spalte; Wächter-Assertion im Test aus Task 2 genügt, hier `debug_assert!`).
  - `uebernehme_zeilen`: im Zweig `Abgebildet::Fertig(mut werte, spaeter)` vor `keep_mitarbeit` prüfen. Ist `pflicht_ohne_vorgabe` gesetzt und `abbildung::einsatz_lokal(conn, einsatz_id, &z.art, &z.schluessel)` `None`: haftenden Hinweis pushen, Zeile weder schreiben noch in `naechste` legen, nicht in `erledigt`. Sonst normal schreiben.
  - Abweichungen je `(art, spalte, umgang)` zählen (Hilfs-`BTreeMap` in `uebernehme_zeilen` bzw. für den Kopf), am Ende als zusammengefasste Hinweise in `ergebnis.hinweise`; je Abweichung `tracing::warn!(kennung, art, spalte, wert, "Spiegel: Wert der Gegenstelle verworfen")`.
  - `abgleich::build_hinweis`: `geliefert` auch um `ungueltig_anfang(art, schluessel)` ergänzen; `hinweise_fortschreiben::is_haftend` erkennt `starts_with("Zeile ") && contains(" hat einen ungültigen Zeitpunkt")`.
- [x] **Step 4:** `cargo test --lib instanz::spiegel` → PASS (alle bisherigen Spiegel-Tests grün).
- [x] **Step 5:** Commit `fix(spiegel): ungültige Zeitpunkte und Zahlen der Gegenstelle nicht übernehmen (LLH-2339)`.

### Task 5: Wächter Demo-Daten

**Files:**
- Modify: `src/instanz/spiegel/werte.rs` (Test)

**Interfaces:**
- Consumes: `crate::demo::import::importieren_tx`, `DemoLage` (alle Varianten), Test-Helfer wie in `src/demo/import_tests.rs` (`org_mit_admin`-Muster; bei Bedarf `pub(crate)` machen), `schema::schema()`, `werte::pruefe`.

- [x] **Step 1: Test schreiben** `demo_daten_aller_lagen_bestehen_die_pruefung`: frischer `db::test_pool()`, Org mit Admin und Katalogen, jede `DemoLage` importieren (`jetzt` = feste Zeit 2026-06-01 10:00:00), dann für jede Tabelle in `schema().tabellen` jede Zeitspalte und jede `ZAHLEN`-Spalte lesen (`SELECT <spalte> FROM <tabelle>`, Wert als `Value`) und `pruefe` auf einer Ein-Spalten-Werteliste aufrufen → keine Abweichung; Meldung nennt `tabelle.spalte = wert`.
- [x] **Step 2:** `cargo test --lib instanz::spiegel::werte::tests::demo` → PASS erwartet. Schlägt er fehl, ist die Spalte falsch eingeordnet (Liste korrigieren) oder der Demo-Import schreibt ein falsches Format (dann anhalten und dem Main-Loop melden).
- [x] **Step 3:** Commit `test(spiegel): Demo-Daten bestehen die Prüfung der Zeitspalten (LLH-2339)`.

### Task 6: Geprüfte Zeitrechnungen

**Files:**
- Modify: `src/lagebesprechung/ics.rs:35`, `src/abloesung/schichtplan/wechselpunkte.rs:170`, `src/abloesung/schichtplan/pruefung.rs:200` und `:235`

**Interfaces:** keine neuen.

- [x] **Step 1: Tests schreiben** (je in den bestehenden `tests`-Modulen der Dateien):
  - `ics_am_rand_des_datumsbereichs_geraet_nicht_in_panik`: `build_ics` mit `termin = DateTime::<Utc>::MAX_UTC` → kein Panic; `DTEND` = `DTSTART` (Ende am Rand gekappt).
  - `folgeblock_am_rand_geraet_nicht_in_panik` (wechselpunkte): Block mit `bis = DateTime::<Utc>::MAX_UTC` → kein Panic.
  - `pruefung_am_rand_geraet_nicht_in_panik`: Block mit `von` nahe `MAX_UTC` und Grenzwert `min_ruhe_minuten = i64::MAX` → kein Panic.
- [x] **Step 2:** Tests → FAIL (Panik).
- [x] **Step 3:** `checked_add_signed` / `TimeDelta::try_minutes`; Fallback: bei `ics` und `block.von + schwelle` der Ausgangswert bzw. `DateTime::<Utc>::MAX_UTC`; bei `ende + toleranz` `MAX_UTC`; bei `ruhe` `TimeDelta::MAX`.
- [x] **Step 4:** Tests → PASS; `cargo test --lib abloesung lagebesprechung` grün.
- [x] **Step 5:** Commit `fix: Zeitrechnungen auf gespeicherten Zeitpunkten geprüft (LLH-2339)`.

### Task 7: Regel, Gates

**Files:**
- Modify: `src/AGENTS.md` (Abschnitt „Spiegel und Anträge“, nach dem Punkt „Ein Hintergrundlauf der Instanzkopplung trennt die Kopplungen“)

- [x] **Step 1:** Regel aus dem Design-Doc („Regel (neu in `src/AGENTS.md`…)“) eintragen, mit den echten Namen aus Task 2–4; `scripts/adr-fuer.sh` für die geänderten Dateien laufen lassen und Konflikte prüfen.
- [x] **Step 2:** `cargo fmt` und `./scripts/check-all.sh --geaendert --ohne-e2e` → grün (Ergebnis für den PR notieren).
- [x] **Step 3:** Commit `docs(agents): Regel Werte der Gegenstelle prüfen (LLH-2339)`.
