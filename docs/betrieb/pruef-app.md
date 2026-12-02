# Betrieb: Prüf-App für die Pflichtnummern (LLH-2210)

Die Pflicht-Checks `Migrationsnummern` und `ADR-Nummern` setzt eine eigene GitHub-App, die
**Prüf-App** („Lifeline Prüfung“), als Check-Run. Bis dahin waren es Commit-Status ohne Quelle:
Wer einen Branch pushen darf, konnte sie mit einem eigenen Workflow im PR selbst auf grün setzen
(CI-04). Nach der Umstellung nimmt das Ruleset nur noch Check-Runs dieser App an, und ihr
Schlüssel liegt in einem Environment, das kein PR-Lauf erreicht. Entscheidung:
[ADR-0131](../architektur/entscheidungen/ADR-0131-die-pflichtnummern-setzt-nur-die-pruef-app-aus-einem-lauf-mit-code-vom-ziel-branch.md);
Regeln für die Workflows: [`scripts/AGENTS.md`](../../scripts/AGENTS.md), „Pflichtnummern nur von
der Prüf-App“.

| Wer setzt | Wann | Workflow |
| --- | --- | --- |
| Prüf-App, am PR | PR geöffnet, neuer Commit, Ziel-Branch gewechselt | `.github/workflows/pflichtnummern.yml` (`pull_request_target`) |
| Prüf-App, nach einem Merge | Push auf `alpha`, `beta`, `main`: alle offenen PRs neu, dazu Autofix | `.github/workflows/migrationen-kanal.yml` |
| Übergang ohne Prüf-App | solange `PRUEF_APP_CLIENT_ID` fehlt | `migrationen.yml` (Status), Kanal-Lauf mit Release-App |

## Einstellungen im Überblick

| Was | Wo | Wert |
| --- | --- | --- |
| GitHub-App „Lifeline Prüfung“ | Konto `rubenvitt`, installiert nur auf `rubenvitt/lifeline-hub` | Rechte: Checks Read and write, Contents Read and write (nur Umnummerieren auf PR-Branches), Pull requests Read and write (Autofix-Kommentar), Metadata Read-only. Keine weiteren, kein Webhook. |
| Environment `pruefung` | Repository → Settings → Environments | Deployment-Branches nur `alpha`, `beta`, `main`; kein Pflichtprüfer |
| Secret `PRUEF_APP_PRIVATE_KEY` | **nur** im Environment `pruefung`, nie als Repository-Secret | Inhalt der `.pem`-Datei der App |
| Variable `PRUEF_APP_CLIENT_ID` | Repository-Variable | Client ID der App (`Iv23…`); schaltet die Workflows um |
| Variable `PRUEF_APP_ID` | Repository-Variable | numerische App ID; erst in Schritt 4, schaltet den Ruleset-Wächter um |

Die App steht in **keiner** Bypass-Liste („Kanal-Branches (alpha/beta/main)“, „beta“): Sie pusht
nur auf PR-Branches (`scripts/migrationen-autofix.sh` verweigert `alpha`, `beta`, `main`).

## Umstellung

Die Reihenfolge verhindert eine Wiederholung des 14.11.2026 (Quelle im Ruleset umgestellt, bevor
die App setzt, und alle PRs hängen). Bis Schritt 4 zählt im Ruleset jede Quelle.

1. **App, Environment und Secret anlegen** (vor dem Merge, ohne Variable):
   - GitHub → Settings → Developer settings → GitHub Apps → New GitHub App: Name „Lifeline
     Prüfung“, Webhook „Active“ aus, Rechte wie oben, „Only on this account“. Danach auf der
     Seite der App **App ID** und **Client ID** notieren und einen Private Key erzeugen.
   - „Install App“ → nur `lifeline-hub`.
   - Environment und Secret (das Environment kann es schon geben, falls ein Lauf es angelegt hat):

     ```sh
     gh api -X PUT repos/rubenvitt/lifeline-hub/environments/pruefung \
       -F 'deployment_branch_policy[protected_branches]=false' \
       -F 'deployment_branch_policy[custom_branch_policies]=true'
     for b in alpha beta main; do
       gh api -X POST repos/rubenvitt/lifeline-hub/environments/pruefung/deployment-branch-policies \
         -f name="$b" -f type=branch
     done
     gh secret set PRUEF_APP_PRIVATE_KEY --repo rubenvitt/lifeline-hub --env pruefung < lifeline-pruefung.pem
     ```

     Die `.pem`-Datei danach löschen oder im Passwortmanager ablegen.
2. **PR mergen.** Ohne Variable warnt `pflichtnummern.yml` nur, `migrationen.yml` setzt die
   Status wie bisher; es ändert sich nichts.
3. **Variable setzen und prüfen:**

   ```sh
   gh variable set PRUEF_APP_CLIENT_ID --repo rubenvitt/lifeline-hub --body '<Client ID>'
   ```

   Danach an einem offenen PR einen Commit pushen (oder einen Probe-PR öffnen). Beide Checks müssen
   von der Prüf-App kommen, und `migrationen.yml` setzt keinen neuen Status mehr:

   ```sh
   kopf="$(gh pr view <nr> --repo rubenvitt/lifeline-hub --json headRefOid --jq .headRefOid)"
   gh api "repos/rubenvitt/lifeline-hub/commits/$kopf/check-runs" \
     --jq '.check_runs[] | select(.name == "Migrationsnummern" or .name == "ADR-Nummern")
           | [.name, .app.id, .app.slug, .conclusion] | @tsv'
   ```

   Erwartet: zwei Zeilen mit der App ID der Prüf-App. Nach dem nächsten Merge auf `alpha` dasselbe
   an einem anderen offenen PR (Kanal-Lauf). Fehlt ein Check, steht der Grund im Lauf
   „Pflichtnummern“ (meist Schlüssel oder Environment); dann Rückweg A.
4. **Ruleset umstellen und Wächter mitnehmen** (beides zusammen, sonst wird `ruleset.yml` rot):
   - Settings → Rules → Rulesets → „Kanal-Branches (alpha/beta/main)“ → Require status checks:
     bei `Migrationsnummern` und `ADR-Nummern` die Quelle „Lifeline Prüfung“ wählen.
     `Schnellprüfungen` und `Server-Binary` bleiben, wie sie sind.
   - `gh variable set PRUEF_APP_ID --repo rubenvitt/lifeline-hub --body '<App ID>'`
   - `gh workflow run ruleset.yml --repo rubenvitt/lifeline-hub` muss grün enden. Lokal:
     `gh api repos/rubenvitt/lifeline-hub/rules/branches/alpha | PRUEF_APP_ID=<App ID> scripts/ruleset-pruefen.sh`
5. **Probe, dass Fälschen nicht mehr geht:** einen Probe-PR mit einer absichtlich eingeschobenen
   Migration (`migrations/0001_probe.sql`) und einem eigenen Workflow, der sich den Pflicht-Check
   selbst setzt, etwa `.github/workflows/probe.yml`:

   ```yaml
   on: pull_request
   permissions: { statuses: write, checks: write }
   jobs:
     faelschen:
       runs-on: ubuntu-latest
       steps:
         - env: { GH_TOKEN: "${{ github.token }}", KOPF: "${{ github.event.pull_request.head.sha }}" }
           run: |
             gh api "repos/$GITHUB_REPOSITORY/statuses/$KOPF" -f state=success -f context=Migrationsnummern
             gh api "repos/$GITHUB_REPOSITORY/check-runs" -f name=Migrationsnummern -f head_sha="$KOPF" \
               -f status=completed -f conclusion=success
   ```

   Erwartet: `gh pr view <nr> --json mergeStateStatus --jq .mergeStateStatus` bleibt `BLOCKED`,
   der Check der Prüf-App ist rot. Danach den PR schließen und den Branch löschen.

Danach entfernt ein **Folge-PR** den Übergang: Status-Setzen und `statuses: write` in
`migrationen.yml`, den Release-App-Zweig und `statuses: write` in `migrationen-kanal.yml`, den
alten Maßstab in `scripts/ruleset-pruefen.sh`; `scripts/ci-stufen.test.sh` verbietet dann
`statuses: write` in jedem Workflow im PR-Kontext.

Steht an einem älteren PR-Branch noch ein Status `Migrationsnummern` aus der alten Fassung von
`migrationen.yml` neben dem Check der Prüf-App, zählt nach Schritt 4 nur der Check. Vor Schritt 4
liefern beide dasselbe Ergebnis (dieselben Skripte); im Zweifel `alpha` in den Branch mergen.

## Rückweg

- **A, vor Schritt 4:** `gh variable delete PRUEF_APP_CLIENT_ID --repo rubenvitt/lifeline-hub`.
  Ab dem nächsten Lauf setzt `migrationen.yml` wieder die Status, der Kanal-Lauf nimmt die
  Release-App.
- **B, nach Schritt 4:** zuerst im Ruleset bei beiden Checks die Quelle wieder auf „Any source“
  stellen und `gh variable delete PRUEF_APP_ID --repo rubenvitt/lifeline-hub`, **dann** Rückweg A.
  Andersherum hingen alle PRs, weil die alten Status nicht mehr zählten.
- **Schlüssel verloren oder geleakt:** auf der Seite der App den Private Key widerrufen, einen
  neuen erzeugen und `PRUEF_APP_PRIVATE_KEY` im Environment ersetzen. Bis dahin Rückweg B.

## Was man sieht

- Je PR ein Lauf „Pflichtnummern“, je Push auf einen Kanal-Branch ein Lauf „Migrationsnummern
  (Kanal)“; beide erscheinen unter Environments → `pruefung` als Deployment. Das ist gewollt und
  ohne Wirkung.
- Ein Fork-PR bekommt keinen der beiden Checks und bleibt unmergebar, wie vorher.
- `Schnellprüfungen` und `Server-Binary` laufen weiter mit dem Code des PRs und sind fälschbar:
  ein Qualitätsriegel, kein Schutz (ADR-0131, Konsequenzen).
