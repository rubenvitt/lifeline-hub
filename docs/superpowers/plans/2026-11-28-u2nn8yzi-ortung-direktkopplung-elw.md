# Ortung über eine Direktkopplung zweier ELW: Umsetzungsplan (LLH-2144)

> **Für ausführende Agenten:** PFLICHT-SKILL: superpowers:executing-plans; Schritte als
> Checkboxen (`- [x]`).

**Ziel:** Am führenden ELW lässt sich ein Fahrzeug an eine Kennung eines direkt gekoppelten ELW
koppeln; die Position kommt im Takt des Abgleichs an, egal welche Seite ruft.

**Architektur:** Symmetrischer Weg im bestehenden Abgleich. Über `vor_ort` tragen beide
Paketrichtungen Anfragen und Antworten; die rufende Seite hält die Anfragen der letzten Antwort
höchstens 30 s im Speicher und beantwortet sie in Runde 0 des nächsten Abgleichs. Die Fern-Zeile
aus LLH-2119 bleibt, keine Migration.

**Spec:** `docs/superpowers/specs/2026-11-28-u2nn8yzi-ortung-direktkopplung-elw-design.md`
(freigegeben 28.11.2026). Bezug: ADR-0109, ADR-0103, ADR-0039.

## Globale Vorgaben

- Wire-Felder englisch und additiv, `PROTOKOLL_SPIEGEL` bleibt.
- Org-Kennung im Draht immer über `org_wire` (Kennung der erreichten Seite).
- Kein Logfeld mit Kennung, Schlüssel oder Koordinaten; Fehler zählen eine Sammelzeile.
- Geliefert wird nur aus `position_letzte`; geschrieben nur über `schreibe_position`.
- Nach DTO-Änderung `scripts/check-typ-codegen.sh`, Erzeugtes mitcommitten.
- Commit-Body: `Zunder: https://zunder.rubeen.dev/#/aufgabe/u2nn8yzi2gs9gl3bbq3e8azo`.

## Aufgaben

### Task 1: Benennung „Fern-Kopplung“ (refactor)

- [x] `KopplungZugang::Hub` → `Fern`, `create_hub_kopplung_tx` → `create_fern_kopplung_tx`,
      Kommentare in `kopplung.rs`, `routes/ortung.rs`, `disposition_repo.rs`.
- [x] `cargo check`, eigener `refactor`-Commit.

### Task 2: Anfragen und Antworten in beiden Richtungen (`fern.rs`, `abgleich.rs`)

- [x] `org_wire` aus `abgleich.rs` für `fern.rs` öffnen.
- [x] `answer_hub` → `answer_requests`: über `standard` nur als erreichte Seite, über `vor_ort`
      auf beiden Seiten; Org über `org_wire`.
- [x] `build_requests` und `apply_answer` nehmen `eigen` und bilden die Org über `org_wire`.
- [x] Anfragepuffer (`ANFRAGEN_DAUER` 30 s) je Kopplung: `remember_requests`, `pending_requests`.
- [x] `handle_abgleich` über `vor_ort`: nach dem Commit erst `apply_answer` mit dem Anfragepaket,
      dann Antworten, dann eigene Anfragen im Restplatz (gekürzt).
- [x] `abgleich_einmal`: nach der Antwort über `vor_ort` die Anfragen merken; in Runde 0 die
      gemerkten Anfragen im Restplatz beantworten.
- [x] Tests `tests/ortung_direktkopplung.rs`: beide Führungslagen, Kandidaten, keine Kette,
      Schalter, Puffer verfällt, Kürzen, Standard unverändert; `ortung_spiegel.rs` anpassen.

### Task 3: Kandidaten und Koppeln (`routes/ortung.rs`, `disposition_repo.rs`)

- [x] Quellen: eigene (Hub-Puffer oder Ablage) plus je aktive Direktkopplung der Org.
- [x] `TrackingCandidate.via`, `via_coupling_id`; `TrackingCandidates.pending_sources`;
      `tracking_enabled` nur der eigene Schalter, Schalter einer Fernquelle blendet nur sie aus.
- [x] `TrackingRequest.via_coupling_id`; gemeinsame Regel `fern_quelle_tx` für `PUT` und die
      Rücknahme nach Entlassen.
- [x] Tests: 422 bei fremder, nicht aktiver, nicht abgebildeter Kopplung und bei fehlender
      Kennung; 409 doppelt; Rücknahme über `vor_ort`.
- [x] `scripts/check-typ-codegen.sh`.

### Task 4: Koppeldialog (`OrtungKoppelnDialog.tsx`)

- [x] Zusatz „ · über <via>“, Auswahlwert mit `via_coupling_id`, `PUT` schickt ihn mit.
- [x] Ladezeile und Zeitüberschreitung je Quelle (`pending_sources`).
- [x] Vitest.

### Task 5: Doku

- [x] ADR-0115, Architektur Kapitel 6 und 8, Anwender `fahrzeuge.md`, `anbindungen.md`,
      Verweis in der Spec von LLH-2119.

### Task 6: Abschluss

- [x] Gates grün: `./scripts/check-all.sh --nur schnell`, Rust-Suite in Blöcken, Vitest direkt
  (in der Cloud-Sitzung statt `--geaendert --ohne-e2e`, das dort zu lange hängt).
- [x] Review (Anlass: Instanzkopplung, Org-Isolation).
- [x] Bilder des Dialogs, PR gegen `alpha`.
