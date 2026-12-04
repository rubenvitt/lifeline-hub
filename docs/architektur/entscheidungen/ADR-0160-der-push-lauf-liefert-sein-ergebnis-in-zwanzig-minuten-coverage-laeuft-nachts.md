---
id: ADR-0160
titel: Der Push-Lauf liefert sein Ergebnis in zwanzig Minuten, Coverage läuft nachts
status: akzeptiert
datum: 2026-12-04
ersetzt: ADR-0155
gilt_fuer:
  - .github/workflows/*.yml
  - scripts/ci-stufen.test.sh
herleitung:
  - Zunder LLH-2484 (Auftrag Ruben 04.12.2026, höchstens 20 Minuten, autonom umgesetzt)
  - ADR-0155
---

# ADR-0160: Der Push-Lauf liefert sein Ergebnis in zwanzig Minuten, Coverage läuft nachts

## Regeln

- MUST: Ein Workflow-Name trägt den Anlass als Präfix: `PR · …` (Auslöser am PR), `Kanal · …`
  (Push auf einen Kanal-Branch), `Release · …` (Release-Kette), `Wache · …` (Zeitplan),
  `Werkzeug · …` (Handstart, Issues). Workflows, die nur aufgerufen werden (`suiten.yml`,
  `e2e.yml`), sind davon frei.
- MUST: Jeder Workflow mit eigenem Auslöser trägt `run-name`, der zuerst den Workflow und dann den
  Gegenstand nennt (PR-Nummer und Titel, Branch, Tag). Die Commit-Nachricht steht nie darin.
- MUST: Nach einem Push auf einen Kanal-Branch laufen nur `ci.yml`, `codeql.yml` (nur `alpha`),
  `nach-dem-merge.yml` und Pfad-gefilterte Prüfungen. `nach-dem-merge.yml` ruft
  `migrationen-kanal.yml`, `ruleset.yml` (nur `alpha`) und `stau-waechter.yml` auf.
- MUST: Coverage (`coverage.yml`) läuft nur nach Zeitplan und von Hand, nie im Push-Lauf und nie
  als Job von `ci.yml`.
- MUST: `ci.yml` und `nach-dem-merge.yml` reichen ein Environment-Secret genau unter seinem Namen
  weiter, nie `secrets: inherit` (wie `ci.yml` → `release.yml`).
- MUST: `stau-waechter.yml` nennt in `workflow_run` den Namen von `ci.yml`; nach einem
  abgebrochenen CI-Lauf entfällt sein Job.
- MUST: Ein Workflow, der am PR nur mit einem Label baut (Helfer-App), filtert `pull_request` nach
  den Pfaden der App.
- SHOULD: Kein Job des Push-Laufs braucht länger als 20 Minuten; wer einen Job darüber hebt,
  teilt ihn oder macht ihn schneller, statt das Zeitlimit zu erhöhen.

## Prüfung

```sh
verlange '^run-name: ' .github/workflows/ci.yml .github/workflows/pr.yml .github/workflows/nach-dem-merge.yml .github/workflows/coverage.yml
verlange '^name: (PR|Kanal|Release|Wache|Werkzeug) · ' .github/workflows/ci.yml .github/workflows/pr.yml .github/workflows/stau-waechter.yml .github/workflows/coverage.yml
verlange 'uses: \./\.github/workflows/stau-waechter\.yml' .github/workflows/nach-dem-merge.yml
verbiete 'uses: \./\.github/workflows/coverage\.yml' '.github/workflows/*.yml'
verlange '^  schedule:' .github/workflows/coverage.yml
verbiete '^  (push|workflow_call):' .github/workflows/coverage.yml
verbiete '^  push:' .github/workflows/stau-waechter.yml .github/workflows/ruleset.yml .github/workflows/migrationen-kanal.yml
verbiete 'head_commit\.message' '.github/workflows/*.yml'
verbiete '^[^#]*secrets: inherit' .github/workflows/ci.yml .github/workflows/nach-dem-merge.yml
# Alles Weitere (Jobs, Weitergabe, Gruppen, Pfade, run-name je Datei): scripts/ci-stufen.test.sh.
```

## Kontext

Am 04.12.2026 brauchte ein Push-Lauf auf `alpha` gut zwei Stunden: Rust-Suite 112 Minuten,
Coverage 90 Minuten bis ins Zeitlimit. Die abgebrochene Coverage färbte den ganzen Lauf
„abgebrochen“, obwohl alle Suiten grün waren; `continue-on-error` deckt eine Zeitüberschreitung
nicht ab. Wer auf das Ergebnis eines Merges wartet, wartete damit auf eine Messung, an der nichts
hängt. Die übrigen Regeln von ADR-0155 gelten unverändert weiter und stehen deshalb hier.

## Konsequenzen

Der Push-Lauf endet, sobald die Suiten fertig sind, und Alpha steht nicht mehr wegen der Messung
auf „abgebrochen“. Die Coverage-Zahl ist höchstens einen Tag alt; `beta` und `main` misst nur ein
Handstart. Ein Testbruch, der nur unter Instrumentierung auftritt, fällt erst nachts auf.
