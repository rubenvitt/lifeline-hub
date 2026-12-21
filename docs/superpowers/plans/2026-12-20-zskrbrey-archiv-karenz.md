# LLH-2635 Archiv mit Karenz — Plan

**Goal:** Ein Tester kann archivieren, ohne dass ein Fehler beim Schlüssel sofort zu Datenverlust
führt: Archivieren merkt vor, geschwärzt wird nach 30 Tagen Karenz.

**Spec:** `docs/superpowers/specs/2026-12-20-zskrbrey-archiv-karenz-design.md` (freigegeben
20.12.2026). Entscheidung: ADR-0189.

## Global Constraints

- Karenz ist `KARENZ_TAGE` (30), kein eigener Wert, kein Beta-Schalter.
- Keine zweite Schlüsselprobe; die Probe aus LLH-1494 bleibt.
- Migration 0477 nur für die CHECK-Liste der Benachrichtigungsarten.

### Task 1: Archivieren merkt vor

- [x] `repo::vormerken_nach_archiv_tx` ersetzt `schwaerze_nach_archiv_tx`; ETB nennt den Tag der Schwärzung.
- [x] Phase B schwärzt nach der Karenz, Audit „Karenz nach der Archivierung abgelaufen; das Archiv bleibt“.
- [x] Phase B wartet, solange ein Antrag am archivierten Einsatz offen ist (`ARCHIV_WARTET_AUF_ANTRAG`).
- [x] Test `archiv_mit_gestaffelten_bloecken_und_klartext_bis_nach_der_karenz`.

### Task 2: Wiederherstellen verwirft das Archiv

- [x] `repo::wiederherstellen` löscht die Blöcke und setzt `nachbereitung_bis = NULL`.
- [x] Test `wiederherstellen_verwirft_das_archiv_und_die_nachbereitung`.

### Task 3: Eingang „Einsatz archiviert“

- [x] Art `einsatz_archiviert` (Org, Hinweis, nur Admins der Org, liest die Archivakte trotz Sperre: `Leserecht::darf_art`).
- [x] Migration `0477_einsatz_archiviert.sql`, Pfad `/admin/aufbewahrung/{id}`.
- [x] Erledigt mit Download, Wiederherstellen, Schwärzung.
- [x] Test `hinweis_einsatz_archiviert_an_die_admins_bis_zum_download`, Vitest Katalog.

### Task 4: Löschersuchen in der Karenz

- [x] Einsatz-Antrag schwärzt und löscht die Blöcke (`antrag.rs`).
- [x] Person-Antrag: `archiv/karenz.rs` schwärzt im Klartext und baut die Blöcke neu; ohne geprüfte Schlüssel wird das Archiv verworfen.
- [x] Befehl `archiv loeschersuchen` nur an geschwärzten Einsätzen.
- [x] Tests in `archiv/karenz/tests.rs`, Fixture der Befehlstests schwärzt nach der Karenz.

### Task 5: Oberfläche

- [x] Paneel „Archiv“: „Schwärzung am“ in der Karenz.
- [x] Wiederherstellen-Dialog nennt Archiv und Nachbereitung.
- [x] Löschersuchen: „Einsatz schwärzen und Archiv löschen“ in der Karenz.

### Task 6: Doku

- [x] Kapitel `aufbewahrung` (Karenz, neuer Ablauf „Ein Archiv in der Karenz prüfen“).
- [x] `docs/betrieb/beta-einweisung.md` (Punkt, Grenzen, Bestätigungsmail).
- [x] ADR-0189, `src/AGENTS.md`.
