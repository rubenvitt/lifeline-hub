---
id: ADR-0159
titel: Eine Schicht über 24 Stunden ist ungewöhnlich, nicht gesperrt; der Server nimmt sie an, die Oberfläche fragt einmal nach
status: akzeptiert
datum: 2026-12-04
gilt_fuer:
  - crates/lifeline-fachmodule/src/abloesung/schichtplan/**
  - src/routes/abloesung_schichtplan.rs
  - src/routes/planung.rs
  - frontend/src/abloesung/schichtplan/**
  - frontend/src/planung/PlanungPostenDialog.tsx
  - migrations/0425_planung_posten_schichtlaenge_7_tage.sql
herleitung:
  - docs/superpowers/specs/2026-12-04-pyuu1mz0-schicht-ueber-24h-design.md
  - Zunder LLH-2424 (Entwurf, freigegeben 04.12.2026), Nachzug aus LLH-2276
---

# ADR-0159: Eine Schicht über 24 Stunden ist ungewöhnlich, nicht gesperrt; der Server nimmt sie an, die Oberfläche fragt einmal nach

## Regeln

- MUST NOT: Der Server lehnt einen Block des Schichtplans oder der Vorplanung wegen seiner Dauer
  ab. Sperren bleiben Mindestlänge 10 min, Raster 5 min und „Ende nach Beginn“.
- MUST: Die Schwelle „üblich“ steht genau einmal im Server
  (`schichtplan::BLOCK_UEBLICH_MAX_MINUTEN`) und gespiegelt im Client
  (`SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN`, `frontend/src/api/eingabegrenzen.ts`).
- MUST: Jeder Schreibweg der Oberfläche, der eine neue Dauer über der Schwelle erzeugt, fragt
  einmal nach (`frontend/AGENTS.md`, „Drei Sorten Grenze“); Grund und Zeitraum bildet nur
  `frontend/src/abloesung/schichtplan/blockZeit.ts`.
- MUST: Längenfelder („Länge je Schicht“, Schichtlänge eines Postens) enden bei
  `abloesung::RHYTHMUS_MAX_MINUTEN` (7 Tage), im Server und in der Datenbank.
- MUST: Ab 24 h nennt die Anzeige eines Blocks beim Ende den Tag.
- SHOULD: Das Einlesen nennt eine Schicht über der Schwelle als Hinweis, nie als Fehler.

## Prüfung

```sh
verbiete 'BLOCK_MAX_MINUTEN' 'src/**/*.rs' 'tests/**/*.rs'
verlange 'pub const BLOCK_UEBLICH_MAX_MINUTEN: i64 = 1_440' 'crates/lifeline-fachmodule/src/abloesung/schichtplan/mod.rs'
verlange 'SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN = 1_440' 'frontend/src/api/eingabegrenzen.ts'
verlange 'BETWEEN 10 AND 10080' 'migrations/0425_planung_posten_schichtlaenge_7_tage.sql'
```

## Kontext

Der Schichtplan lehnte Blöcke über 24 h mit 400 ab. Die Grenze war reine Plausibilität: Datenbank,
Zerlegung, Kopplung, Wechselpunkte und Befunde rechnen mit jeder Länge. Nach der Regel „Drei
Sorten Grenze“ (LLH-2276) gehört so ein Wert nicht gesperrt, sondern nachgefragt. Eine
Bereitschaft über ein Wochenende ist ein echter Fall.

## Konsequenzen

Lange Blöcke lassen sich anlegen, ziehen, erzeugen und einlesen. Ein Tippfehler im Datum wird nicht
mehr vom Server gefangen, nur noch von der Rückfrage. Ein einzelner Block hat keine Obergrenze
außer dem Jahresbereich der Zeitpunkte. Wer einen neuen Schreibweg für Blöcke baut, muss die
Rückfrage selbst anschließen.
