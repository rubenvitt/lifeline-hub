---
id: ADR-0131
titel: Die Pflichtnummern setzt nur die Prüf-App aus einem Lauf mit Code vom Ziel-Branch
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - .github/workflows/pflichtnummern.yml
  - .github/workflows/migrationen.yml
  - .github/workflows/migrationen-kanal.yml
  - scripts/ruleset-pruefen.sh
  - scripts/check-migrationen.sh
  - scripts/check-adr-nummern.sh
herleitung:
  - Zunder LLH-2210 (Teil b; Ansatz „Prüf-App + pull_request_target“ gewählt von Ruben, 02.12.2026)
  - docs/betrieb/pruef-app.md
---

# ADR-0131: Die Pflichtnummern setzt nur die Prüf-App aus einem Lauf mit Code vom Ziel-Branch

## Regeln

- MUST: `Migrationsnummern` und `ADR-Nummern` sind Check-Runs der Prüf-App, gesetzt von
  `pflichtnummern.yml` (`pull_request_target`, am PR) und `migrationen-kanal.yml` (nach einem
  Push). Nach der Umstellung verlangt das Ruleset von `alpha` die Prüf-App als Quelle
  (`integration_id`); `scripts/ruleset-pruefen.sh` prüft das mit `PRUEF_APP_ID`.
- MUST NOT: `pflichtnummern.yml` checkt den Kopf des PRs aus oder führt eine Datei aus ihm aus.
  Die Prüfskripte kommen vom Ziel-Branch und lesen den Kopf nur als Revision, NUL-getrennt.
- MUST: Das Token der Prüf-App entsteht erst nach der Prüfung und steht nur in Schritten, die
  schreiben (Checks setzen, im Kanal-Lauf auch Push und Kommentar).
- MUST: Der Schlüssel der Prüf-App liegt nur im Environment `pruefung` (Deployment-Branches
  `alpha`, `beta`, `main`); jeder Job, der ihr Token erzeugt, trägt `environment: pruefung`.
- MUST NOT: `pull_request_target` steht in einem anderen Workflow als `pflichtnummern.yml`.
- MUST NOT: Die Prüf-App steht in der Bypass-Liste eines Rulesets; ein Fork-PR bekommt ihre Checks.
- SHOULD: Bis zur Umstellung (`docs/betrieb/pruef-app.md`) setzt `migrationen.yml` die alten
  Status nur, solange `PRUEF_APP_CLIENT_ID` leer ist; danach entfallen dort Status und
  `statuses: write`.

## Prüfung

```sh
verlange '^  pull_request_target:' .github/workflows/pflichtnummern.yml
verlange 'ref: \$\{\{ github\.event\.pull_request\.base\.ref \}\}' .github/workflows/pflichtnummern.yml
verlange '^    environment: pruefung' .github/workflows/pflichtnummern.yml
verlange '^    environment: pruefung' .github/workflows/migrationen-kanal.yml
verbiete '^[^#]*/statuses/' .github/workflows/pflichtnummern.yml
for f in .github/workflows/*.yml; do
  [ "$f" = .github/workflows/pflichtnummern.yml ] && continue
  if grep -q '^[^#]*pull_request_target' "$f"; then echo "pull_request_target in $f"; exit 1; fi
done
verlange '"(Migrationsnummern|ADR-Nummern)\|pflichtnummer"' scripts/ruleset-pruefen.sh
verlange 'ls-tree -z' scripts/check-migrationen.sh
verlange 'ls-tree -z' scripts/check-adr-nummern.sh
# Reihenfolge, Token je Schritt und Gegenproben: scripts/ci-stufen.test.sh.
```

## Kontext

Beide Pflichtnummern waren Commit-Status ohne Quelle (ADR-0048). Bei `pull_request` kommen die
Workflow-Dateien aus dem PR: Wer einen Branch pushen darf, auch eine umgelenkte Agentensitzung,
schreibt sich einen Workflow mit `statuses: write` und setzt beide selbst auf grün (CI-04).
Eine Quelle „GitHub Actions“ hälfe nicht, weil jeder Workflow, auch einer aus dem PR, diese
App-ID trägt. Bei Commit-Status zeigte der 14.11.2026 zudem, dass eine Quellbindung sie nicht erfasst.

## Konsequenzen

Ein PR kann die Pflichtnummern weder fälschen noch beeinflussen: `pull_request_target` läuft in
der Fassung von `alpha`, auch wenn der PR `pflichtnummern.yml` ändert, und das Ruleset nimmt nur
die Prüf-App an. Der Release-Key wird für den Autofix nicht mehr gebraucht. Grenze:
`Schnellprüfungen` und `Server-Binary` laufen bewusst mit PR-Code und bleiben ein Qualitätsriegel,
kein Schutz; wer sie fälscht, fälscht nur seinen eigenen Test. Jeder Lauf im Environment
erscheint dort als Deployment. Präzisiert ADR-0048 und ergänzt ADR-0049 (Nachtrag dort).
