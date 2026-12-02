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

- MUST: `Migrationsnummern` und `ADR-Nummern` sind Check-Runs der Prüf-App aus
  `pflichtnummern.yml` (`pull_request_target`) und `migrationen-kanal.yml` (nach einem Push).
  Nach der Umstellung verlangt das Ruleset von `alpha` sie als Quelle (`integration_id`,
  `scripts/ruleset-pruefen.sh` mit `PRUEF_APP_ID`).
- MUST NOT: `pflichtnummern.yml` checkt den Kopf des PRs aus oder führt eine Datei aus ihm aus;
  die Prüfskripte kommen vom Ziel-Branch und lesen den Kopf als Revision, NUL-getrennt.
- MUST: Dort liest der Job `pruefen` (ohne Environment) den PR; `setzen` (`environment:
  pruefung`, `needs: pruefen`, kein Abruf aus dem PR) prüft dessen Outputs nach und setzt nur.
- MUST: Die Basis geht als Commit aus `refs/remotes/origin/<branch>` an die Skripte, nie als
  Kurzname (ein Tag `origin/<branch>` ginge vor). Steht ein Kopf in offenen PRs gegen mehrere
  Kanal-Branches, wird gegen jeden geprüft; grün nur, wenn alle grün sind.
- MUST: Ein Token der Prüf-App entsteht erst nach der Prüfung (im Kanal-Lauf nach dem
  Umnummerieren) und steht nur im Schritt, der damit schreibt; Check-Runs mit eigenem Token nur
  mit `checks: write`. Skriptausgaben stehen im Log nur zwischen `::stop-commands::`.
- MUST: Der Schlüssel liegt nur im Environment `pruefung` (Deployment-Branches `alpha`, `beta`,
  `main`); jeder Job, der ihr Token erzeugt, trägt `environment: pruefung`.
- MUST NOT: `pull_request_target` in einem anderen Workflow; die Prüf-App in einer Bypass-Liste;
  ein Prüf-App-Check an einem Fork-PR (auch nicht aus dem Kanal-Lauf).
- SHOULD: Bis zur Umstellung (`docs/betrieb/pruef-app.md`) setzt `migrationen.yml` die alten
  Status nur, solange `PRUEF_APP_CLIENT_ID` leer ist; danach entfallen sie samt `statuses: write`.

## Prüfung

```sh
verlange '^  pull_request_target:' .github/workflows/pflichtnummern.yml
verlange 'ref: \$\{\{ github\.event\.pull_request\.base\.ref \}\}' .github/workflows/pflichtnummern.yml
verlange '^    needs: pruefen' .github/workflows/pflichtnummern.yml
for f in pflichtnummern migrationen-kanal; do
  verlange '^    environment: pruefung' ".github/workflows/$f.yml"
  verlange 'refs/remotes/origin/\$b\^\{commit\}' ".github/workflows/$f.yml"
  verbiete '^[^#]*"origin/\$BASIS"' ".github/workflows/$f.yml"
done
verbiete '^[^#]*/statuses/' .github/workflows/pflichtnummern.yml
for f in .github/workflows/*.yml; do
  [ "$f" = .github/workflows/pflichtnummern.yml ] && continue
  if grep -q '^[^#]*pull_request_target' "$f"; then echo "pull_request_target in $f"; exit 1; fi
done
verlange '"(Migrationsnummern|ADR-Nummern)\|pflichtnummer"' scripts/ruleset-pruefen.sh
for s in check-migrationen check-adr-nummern; do verlange 'ls-tree -z' "scripts/$s.sh"; done
# Jobs, Token je Schritt, Fork-if, stop-commands und Gegenproben: scripts/ci-stufen.test.sh.
```

## Kontext

Beide Pflichtnummern waren Commit-Status ohne Quelle (ADR-0048). Bei `pull_request` kommen die
Workflow-Dateien aus dem PR: Wer einen Branch pushen darf, auch eine umgelenkte Agentensitzung,
setzt sie mit einem eigenen Workflow auf grün (CI-04). Die Quelle „GitHub Actions“ trägt jeder
Workflow; bei Commit-Status griff eine Quellbindung am 14.11.2026 nicht.

## Konsequenzen

Nach der Umstellung setzt ein PR die Pflichtnummern nicht mehr selbst: `pull_request_target`
läuft in der Fassung von `alpha`, und das Ruleset nimmt nur die Prüf-App an. **Weder fälschen
noch beeinflussen** kann er sie erst, wenn auch `RELEASE_APP_PRIVATE_KEY` nur in einem
Environment liegt und Tags geschützt sind (LLH-2211); bis dahin Rest-Risiko R59. Der Release-Key
wird für den Autofix nicht mehr gebraucht. Grenzen (Check-Run am Commit bei Basiswechsel,
übersprungene ADR-Prüfung, Schlüssel neben dem Autofix im Kanal-Lauf, `Schnellprüfungen` und
`Server-Binary` bleiben fälschbar): `docs/betrieb/pruef-app.md`, „Grenzen“. Präzisiert ADR-0048,
ergänzt ADR-0049 (Nachtrag dort).
