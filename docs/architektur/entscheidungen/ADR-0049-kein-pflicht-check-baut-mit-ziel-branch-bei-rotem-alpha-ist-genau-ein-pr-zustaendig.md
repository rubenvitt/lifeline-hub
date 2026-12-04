---
id: ADR-0049
titel: Kein Pflicht-Check „Baut mit Ziel-Branch“; bei rotem alpha ist genau ein PR zuständig
status: akzeptiert
datum: 2026-11-15
ersetzt: ADR-0030
gilt_fuer:
  - .github/workflows/*.yml
  - scripts/stau-waechter.sh
  - scripts/ruleset-pruefen.sh
herleitung:
  - openspec/changes/archive/2026-11-15-ihwpo4ik-baut-mit-ziel-branch-entfernen/design.md
  - openspec/changes/archive/2026-11-12-g10eo9co-alpha-rot-schutz/design.md
  - Zunder LLH-1899 (Entscheidung Ruben, 15.11.2026)
---

# ADR-0049: Kein Pflicht-Check „Baut mit Ziel-Branch“; bei rotem alpha ist genau ein PR zuständig

## Regeln

- MUST NOT: Ein Workflow kompiliert nach einem Push auf einen Kanal-Branch die offenen PRs neu
  (kein Kompilierlauf je offenem PR). Pflicht-Checks: Liste in `scripts/ruleset-pruefen.sh`.
- MUST NOT: Code aus einem PR läuft in einem Lauf, dessen Ref ein Kanal-Branch ist.
- MUST: Aus ADR-0048 entfallen „Fertig heißt Auto-Merge an“ und die Zählung mit `Kompilieren`/
  `Melden`; Auto-Merge liest nur noch der Stau-Wächter („Grün, aber nicht gemergt“).
- MUST: Bruchstellen zweier einzeln grüner PRs, beim Kompilieren wie im Test, fängt der Befund
  „alpha rot“ des Stau-Wächters (`scripts/AGENTS.md`, „Stau-Wächter“).
- MUST: Bei rotem `alpha` bekommt höchstens ein offener PR den Auftrag zum Fix; er haftet eine
  Stunde an ihm, die übrigen warten.

## Prüfung

```sh
verbiete '"Baut mit Ziel-Branch[|]' scripts/ruleset-pruefen.sh
verbiete '^[^#]*Baut mit Ziel-Branch' '.github/workflows/*.yml'
test ! -e .github/workflows/ziel-branch-build.yml
test ! -e .github/workflows/ziel-branch-verteilen.yml
# Name des CI-Workflows seit ADR-0155 „Kanal · CI“ (Nachzug wie ein Pfad, LLH-2427).
verlange 'workflows: \["Kanal · CI"\]' .github/workflows/stau-waechter.yml
verlange '^MARKE_ALPHA="stau-waechter-alpha"' scripts/stau-waechter.sh
```

## Kontext

ADR-0030 machte `Baut mit Ziel-Branch` zur Pflicht: Nach jedem Merge rechnete jeder fertige PR
rund 9 Minuten gegen den neuen Stand. Bei sieben PRs war das eine Stunde Kette, und vom 14. bis
15.11.2026 mergte kein PR, dessen grüner Check aus diesem Neuberechnen kam. Seit ADR-0048 landen
Testbrüche ohnehin auf `alpha`.

## Konsequenzen

Ein PR mergt, sobald Schnellprüfungen, Migrations- und ADR-Nummern grün sind. Kompilieren zwei
einzeln grüne PRs zusammen nicht, wird `alpha` rot, und genau ein Zuständiger baut den Fix. Lokal
prüft `check-all.sh --nur baut` nach einem Merge von `alpha` schnell, ob ein Stand übersetzt.

## Nachtrag

02.12.2026, LLH-2210: Der PR-Autofix entfällt (Entscheidung Ruben). `migrationen.yml` meldet nur
noch Status, führt nur Skripte des Ziel-Branches aus und erzeugt kein Token der Release-App;
umnummeriert wird allein im Kanal-Lauf (`migrationen-kanal.yml`) beim nächsten Push auf den
Ziel-Branch, und dort sieht nur der Push-Schritt das Token. Regeln: `scripts/AGENTS.md`, „Kein
PR-Code neben Zugangsdaten“; Wächter: `scripts/ci-stufen.test.sh`.

02.12.2026, LLH-2210b: Gefälschte Pflichtnummern (CI-04) verhindert
[ADR-0131](ADR-0131-die-pflichtnummern-setzt-nur-die-pruef-app-aus-einem-lauf-mit-code-vom-ziel-branch.md):
Beide setzt die Prüf-App aus `pflichtnummern.yml` (`pull_request_target`, Ref `alpha`, kein
PR-Code) und aus dem Kanal-Lauf; der Kanal-Lauf pusht den Autofix dann mit der Prüf-App statt der
Release-App. Damit gilt die Regel von ADR-0048 „Ein Commit-Status steht dort ohne Quelle“ für die
beiden nur bis zur Umstellung (`docs/betrieb/pruef-app.md`); danach tragen sie im Ruleset die
Prüf-App als Quelle (ADR-0048 steht an der Grenze von 80 Zeilen, daher dieser Nachtrag hier).
