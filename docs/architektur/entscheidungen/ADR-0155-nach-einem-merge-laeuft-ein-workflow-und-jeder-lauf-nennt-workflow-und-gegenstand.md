---
id: ADR-0155
titel: Nach einem Merge läuft außer CI und CodeQL ein Workflow, und jeder Lauf nennt Workflow und Gegenstand
status: ersetzt
ersetzt_durch: ADR-0160
datum: 2026-12-03
gilt_fuer:
  - .github/workflows/*.yml
  - scripts/ci-stufen.test.sh
herleitung:
  - Zunder LLH-2427 (Variante C und Namensschema „nach Anlass“, freigegeben von Ruben am 03.12.2026)
  - ADR-0048
---

# ADR-0155: Nach einem Merge läuft außer CI und CodeQL ein Workflow, und jeder Lauf nennt Workflow und Gegenstand

## Regeln

- MUST: Ein Workflow-Name trägt den Anlass als Präfix: `PR · …` (Auslöser am PR), `Kanal · …`
  (Push auf einen Kanal-Branch), `Release · …` (Release-Kette), `Wache · …` (Zeitplan-Wächter),
  `Werkzeug · …` (Handstart, Issues). Workflows, die nur aufgerufen werden (`suiten.yml`,
  `e2e.yml`), sind davon frei.
- MUST: Jeder Workflow mit eigenem Auslöser trägt `run-name`, der zuerst den Workflow und dann den
  Gegenstand nennt (PR-Nummer und Titel, Branch, Tag). Die Commit-Nachricht steht nie darin: GitHub
  zeigt sie dort samt aller Zeilen.
- MUST: Nach einem Push auf einen Kanal-Branch laufen nur `ci.yml`, `codeql.yml` (nur `alpha`),
  `nach-dem-merge.yml` und Pfad-gefilterte Prüfungen. `nach-dem-merge.yml` ruft
  `migrationen-kanal.yml`, `ruleset.yml` (nur `alpha`) und `stau-waechter.yml` auf; Coverage ist
  ein Job von `ci.yml`, auf den der Release nicht wartet.
- MUST: `ci.yml` und `nach-dem-merge.yml` reichen ein Environment-Secret genau unter seinem Namen
  weiter, nie `secrets: inherit` (wie `ci.yml` → `release.yml`).
- MUST: `stau-waechter.yml` nennt in `workflow_run` den Namen von `ci.yml`; nach einem
  abgebrochenen CI-Lauf entfällt sein Job.
- MUST: Ein Workflow, der am PR nur mit einem Label baut (Helfer-App), filtert `pull_request` nach
  den Pfaden der App.

## Prüfung

```sh
verlange '^run-name: ' .github/workflows/ci.yml .github/workflows/pr.yml .github/workflows/nach-dem-merge.yml
verlange '^name: (PR|Kanal|Release|Wache|Werkzeug) · ' .github/workflows/ci.yml .github/workflows/pr.yml .github/workflows/stau-waechter.yml
verlange 'uses: \./\.github/workflows/stau-waechter\.yml' .github/workflows/nach-dem-merge.yml
verlange 'uses: \./\.github/workflows/coverage\.yml' .github/workflows/ci.yml
verbiete '^  push:' .github/workflows/stau-waechter.yml .github/workflows/ruleset.yml .github/workflows/coverage.yml .github/workflows/migrationen-kanal.yml
verbiete 'head_commit\.message' '.github/workflows/*.yml'
verbiete '^[^#]*secrets: inherit' .github/workflows/ci.yml .github/workflows/nach-dem-merge.yml
# Alles Weitere (Jobs, Weitergabe, Gruppen, Pfade, run-name je Datei): scripts/ci-stufen.test.sh.
```

## Kontext

Die Actions-Übersicht zeigte am 03.12.2026 nach jedem Merge sechs bis acht Zeilen mit demselben
Titel „Merge pull request #…“, je PR-Push fünf Läufe, davon zwei Leerläufe der Helfer-App von
1–2 s. Welcher Workflow eine Zeile ist, stand nur klein darunter, und die Seitenleiste sortierte
ohne Ordnung. ADR-0048 verlangt nur, dass kein Workflow auf PR und Push zugleich hört; mehrere
Push-Workflows nebeneinander verbietet sie nicht.

## Konsequenzen

Nach einem Merge stehen drei bis vier Zeilen da, jede mit Workflow und Branch im Titel; die
Seitenleiste gruppiert nach Anlass. Ruleset und Stau-Wächter bleiben eigene Dateien für Zeitplan
und Handstart. Ein roter Job in „Nach dem Merge“ färbt den ganzen Lauf, die Mail des Ruleset-Wächters
kommt also vom Lauf „Nach dem Merge“. Wer `ci.yml` umbenennt, muss `stau-waechter.yml` nachziehen
(Formtest). Ein Label `apk-helfer` oder `testflight-helfer` wirkt nur an PRs, die die App ändern.
