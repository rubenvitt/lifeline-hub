# Lesen je Modul abwählbar — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/ssymsi7fxgusuut7yq6o3uyd
Zunder: https://zunder.rubeen.dev/#/aufgabe/dsj3wncl8j7kgm9cs1bpsrf2

**Goal:** `module:<m>:read` wird ein Recht, das eine eigene Rolle je Modul abwählen kann. Wer ein
Modul nicht liest, sieht es nirgends (Navigation, Suche, Zähler, Live, Druck). Mitgelieferte
Rollen bleiben unverändert.

**Spec:** `docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md` (freigegeben
08.12.2026). Abschnittsnummern („Spec §2“) verweisen dorthin.

**Basis:** Branch von LLH-2282 (`claude/bold-dijkstra-9xblq7`), weil der Rechtekatalog dort
entsteht.

## Aufgaben

### 1. Recht und Katalog (Spec §1, §4)

- [x] `Recht::ModulLesen`, `read` ⊂ `record` ⊂ `write` in `Rechte::vervollstaendigt`
- [x] `darf_lesen`, `liest_alle_module`, `mit_lesen_aller_module`; mitgelieferte Rollen lesen alles
- [x] `KATALOG_STAND = 2`, damit bestehende eigene Rollen „Neue Rechte“ zeigen
- [x] Migration 0443: Lesen aller Module in Rollen, Abzügen und Spiegelzeilen ergänzen
- [x] Zusammenfassung „liest kein Modul“ / „liest N von 32 Modulen“, 422 bei fehlendem Lesen

### 2. Modulfreigabe (Spec §2, §3)

- [x] `ModulPerson { fuehrung, lesen }`, Schritt 5 in `modul_freigabe`
- [x] `EinsatzKontext::modul_person()` und `liest_modul()`, Org-Achse gewinnt
- [x] Routen, Benachrichtigungsauflösung, Nachforderungsarten, Übernahme auf `modul_person()`
- [x] Einsatzakte: nicht gelesenes Modul 403, Modulzähler ohne das Modul
- [x] Live: `LiveHub::melde_rechte_geaendert`, Stream der betroffenen Person schließt

### 3. Kopplung mit älterem Gegenüber (Spec §5, LLH-2527)

- [x] Fähigkeit `rollen_lesen` im Melden, Spalte `gegenueber_rollen_lesen` (Migration 0444)
- [x] Liefern: Mitgliedschaft einer Rolle, die nicht alle Module liest, als Löschung
- [x] Empfang von älterem Gegenüber: Lesen aller Module ergänzen
- [x] Führungswechsel gesperrt (`LESEN_GESPERRT`), Bestätigen vermerkt `LESEN_FEHLT`

### 4. Oberfläche (Spec §6)

- [x] Spalte „Lesen“ in der Rechtematrix, Abhängigkeiten beim Umschalten
- [x] Neue Rolle beginnt mit Lesen in allen Modulen
- [x] `liestModul` für Druck der Einsatzakte, Offline-Cache je Modul (`LISTEN` mit Wächter)

### 5. Tests und Doku (Spec §7)

- [x] Unit-Tests `berechtigung`, `recht`, Migrationstests 0443/0444, `melden`
- [x] Integrationstests: Gates, Rollen-API, Äquivalenz, Spiegel, Führung
- [x] Vitest: `rechteMenge`, `EinsatzrollenTab`, `gesperrteListen`, `quellen`, `rechte`
- [x] Anwenderdoku `einsatzrollen.md`, `rechte-im-einsatz.md`, `instanzkopplung.md`
- [x] `src/AGENTS.md`, ADR-0172
