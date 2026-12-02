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
| Übergang ohne Prüf-App | solange `PRUEF_APP_CLIENT_ID` fehlt | `migrationen.yml` (Status), Kanal-Lauf (Status, **kein Autofix**, LLH-2211) |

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
4. **Ruleset umstellen und Wächter mitnehmen.** Vorher braucht **jeder** offene PR einen Check
   der Prüf-App an seinem Kopf: nach dem Umstellen zählt nur noch er, und ein PR, dessen Kopf seit
   Schritt 3 keinen Lauf hatte (vor allem gegen `beta`/`main`), hinge sonst. Die Schleife stößt
   jeden PR ohne Check an, indem sie seine Beschreibung um einen unsichtbaren Kommentar ergänzt
   (Ereignis `edited`, das `pflichtnummern.yml` startet). Fork-PRs bekommen nie einen Check.

   ```sh
   app_id='<App ID>'
   gh api --paginate 'repos/rubenvitt/lifeline-hub/pulls?state=open&per_page=100' \
     --jq '.[] | select(.head.repo.full_name == "rubenvitt/lifeline-hub") | "\(.number) \(.head.sha)"' \
     | while read -r nr kopf; do
         n="$(gh api "repos/rubenvitt/lifeline-hub/commits/$kopf/check-runs?app_id=$app_id&check_name=Migrationsnummern" --jq .total_count)"
         [ "$n" -gt 0 ] && continue
         echo "PR #$nr: kein Check der Prüf-App am Kopf, angestoßen"
         text="$(mktemp)"
         gh pr view "$nr" --repo rubenvitt/lifeline-hub --json body --jq .body > "$text"
         printf '\n<!-- Pflichtnummern angestoßen -->\n' >> "$text"
         gh pr edit "$nr" --repo rubenvitt/lifeline-hub --body-file "$text"
         rm -f "$text"
       done
   ```

   Nach zwei Minuten die Schleife noch einmal: sie darf nichts mehr ausgeben. Dann beides
   zusammen (sonst wird `ruleset.yml` rot):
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
`migrationen.yml`, den Status-Zweig und `statuses: write` in `migrationen-kanal.yml` (den
Release-App-Zweig hat LLH-2211 schon entfernt), den alten Maßstab in
`scripts/ruleset-pruefen.sh`; `scripts/ci-stufen.test.sh` verbietet dann
`statuses: write` in jedem Workflow im PR-Kontext.

Steht an einem älteren PR-Branch noch ein Status `Migrationsnummern` aus der alten Fassung von
`migrationen.yml` neben dem Check der Prüf-App, zählt nach Schritt 4 nur der Check. Vor Schritt 4
liefern beide dasselbe Ergebnis (dieselben Skripte); im Zweifel `alpha` in den Branch mergen.

## Rückweg

- **A, vor Schritt 4:** `gh variable delete PRUEF_APP_CLIENT_ID --repo rubenvitt/lifeline-hub`.
  Ab dem nächsten Lauf setzen `migrationen.yml` und der Kanal-Lauf wieder die Status; einen
  Autofix gibt es dann nicht (seit LLH-2211 erreicht der Kanal-Lauf den Schlüssel der
  Release-App nicht mehr), ein Nummernkonflikt wird von Hand umnummeriert.
- **B, nach Schritt 4:** zuerst im Ruleset bei beiden Checks die Quelle wieder auf „Any source“
  stellen und `gh variable delete PRUEF_APP_ID --repo rubenvitt/lifeline-hub`, **dann** Rückweg A.
  Andersherum hingen alle PRs, weil die alten Status nicht mehr zählten.
- **Schlüssel verloren oder geleakt:** auf der Seite der App den Private Key widerrufen, einen
  neuen erzeugen und `PRUEF_APP_PRIVATE_KEY` im Environment ersetzen. Bis dahin Rückweg B.

## Was man sieht

- Je PR ein Lauf „Pflichtnummern“ mit zwei Jobs: „Pflichtnummern prüfen“ liest den PR ohne
  Schlüssel, „Pflichtnummern setzen“ hält den Schlüssel und setzt nur. Nur der zweite erscheint
  unter Environments → `pruefung` als Deployment, ebenso jeder Lauf „Migrationsnummern (Kanal)“
  nach einem Push auf einen Kanal-Branch. Das ist gewollt und ohne Wirkung.
- Steht derselbe Kopf in PRs gegen mehrere Kanal-Branches, nennen Titel und Bericht alle
  („gegen alpha, main“); grün ist er nur, wenn er gegen jeden passt. Einen solchen Kopf
  nummeriert der Kanal-Lauf nicht automatisch um.
- Der Autofix-Commit des Kanal-Laufs trägt `github-actions[bot]` als Autor; gepusht hat ihn die
  Prüf-App. Im Übergang ohne Prüf-App gibt es keinen Autofix, der Lauf warnt nur.
- Ein Fork-PR bekommt keinen der beiden Checks, auch nicht nach einem Push auf den Ziel-Branch,
  und bleibt unmergebar.

## Grenzen

- `Schnellprüfungen` und `Server-Binary` laufen weiter mit dem Code des PRs und sind fälschbar:
  ein Qualitätsriegel, kein Schutz (ADR-0131). Ganz ohne Einfluss eines PRs sind die
  Pflichtnummern seit LLH-2211, sobald dessen Umstellung durch ist: der Release-Key liegt nur
  noch im Environment `release`, Tags setzt nur die Release-App
  ([Environments](environments.md), ADR-0132; R59).
- Ein Check-Run hängt am Commit, nicht am PR. Wechselt ein PR die Basis, steht bis zum Ende des
  neuen Laufs (etwa eine Minute) noch das Ergebnis gegen die alte am Kopf.
- Trägt der Ziel-Branch des Ereignisses `check-adr-nummern.sh` nicht, setzt der Lauf keinen
  Check `ADR-Nummern`; ein älterer am selben Commit bleibt stehen. Harmlos, solange
  `Migrationsnummern` gegen einen solchen Branch rot ist.
- Weitere Ziel-Branches desselben Kopfs prüft das Skript des Ziel-Branches des Ereignisses (im
  Kanal-Lauf das des gepushten Branches).
- Im Kanal-Lauf liegen Schlüssel und Arbeitsbaum des Autofix im selben Job: der Push braucht den
  vorbereiteten Commit. Die Tokens entstehen erst nach dem Umnummerieren (für Push und Kommentar
  eines, für die Checks ein eigenes nur mit `checks: write`); der Schlüssel bleibt Rest-Risiko
  (R59), wie vorher der der Release-App.
