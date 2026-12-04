# Betrieb: Prüf-App für die Pflichtnummern (LLH-2210)

Die Pflicht-Checks `Migrationsnummern` und `ADR-Nummern` setzt eine eigene GitHub-App, die
**Prüf-App** („Lifeline Prüfung“), als Check-Run. Bis dahin waren es Commit-Status ohne Quelle:
Wer einen Branch pushen darf, konnte sie mit einem eigenen Workflow im PR selbst auf grün setzen
(CI-04). Seit der Umstellung am 03.12.2026 nimmt das Ruleset nur noch Check-Runs dieser App an,
und ihr Schlüssel liegt in einem Environment, das kein PR-Lauf erreicht. Den Übergang mit
Commit-Status hat LLH-2368 entfernt. Entscheidung:
[ADR-0131](../architektur/entscheidungen/ADR-0131-die-pflichtnummern-setzt-nur-die-pruef-app-aus-einem-lauf-mit-code-vom-ziel-branch.md);
Regeln für die Workflows: [`scripts/AGENTS.md`](../../scripts/AGENTS.md), „Pflichtnummern nur von
der Prüf-App“.

| Wer setzt | Wann | Workflow |
| --- | --- | --- |
| Prüf-App, am PR | PR geöffnet, neuer Commit, Ziel-Branch gewechselt | `.github/workflows/pflichtnummern.yml` (`pull_request_target`) |
| Prüf-App, nach einem Merge | Push auf `alpha`, `beta`, `main`: alle offenen PRs neu, dazu Autofix | `.github/workflows/migrationen-kanal.yml` (aufgerufen aus `nach-dem-merge.yml`) |
| niemand, nur Anzeige | am PR, wie oben | `migrationen.yml` (Ergebnis im Job, Gate-Dateien, API-Routen; kein Status) |

## Einstellungen im Überblick

| Was | Wo | Wert |
| --- | --- | --- |
| GitHub-App „Lifeline Prüfung“ | Konto `rubenvitt`, installiert nur auf `rubenvitt/lifeline-hub` | Rechte: Checks Read and write, Contents Read and write (nur Umnummerieren auf PR-Branches), Pull requests Read and write (Autofix-Kommentar), Metadata Read-only. Keine weiteren, kein Webhook. |
| Environment `pruefung` | Repository → Settings → Environments | Deployment-Branches nur `alpha`, `beta`, `main`; kein Pflichtprüfer |
| Secret `PRUEF_APP_PRIVATE_KEY` | **nur** im Environment `pruefung`, nie als Repository-Secret | Inhalt der `.pem`-Datei der App |
| Variable `PRUEF_APP_CLIENT_ID` | Repository-Variable | Client ID der App (`Iv23…`); Pflicht, ohne sie sind `pflichtnummern.yml` und der Kanal-Lauf rot |
| Variable `PRUEF_APP_ID` | Repository-Variable | numerische App ID (6025990); Pflicht, ohne sie ist `ruleset.yml` rot |
| Actions-Policy „pull_request_target nur für Pflichtnummern“ | Repository → Settings → Actions → Policies | Regel „Restrict events“, erlaubt `pull_request_target`, nur für `.github/workflows/pflichtnummern.yml`, aktiv (ID 20433, unten) |

Die App steht in **keiner** Bypass-Liste („Kanal-Branches (alpha/beta/main)“, „beta“): Sie pusht
nur auf PR-Branches (`scripts/migrationen-autofix.sh` verweigert `alpha`, `beta`, `main`).

## Umstellung (abgeschlossen am 03.12.2026)

So lief sie, noch mit dem Übergang über die Variable (Code vor LLH-2368). Die Reihenfolge verhindert eine Wiederholung des 14.11.2026 (Quelle im Ruleset umgestellt, bevor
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
     `Schnellprüfungen` und `Server-Binary` tragen „GitHub Actions“ (LLH-2402, s. „Grenzen“).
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

Danach hat LLH-2368 den Übergang entfernt: `migrationen.yml` setzt keine Status mehr und hat kein
`statuses: write`, der Kanal-Lauf setzt nur Check-Runs, `scripts/ruleset-pruefen.sh` kennt nur die
Prüf-App als Quelle. In einer Neueinrichtung gilt deshalb: Schritte 1, 3 und 4 ohne Pause
hintereinander, denn zwischen Merge und Schritt 4 setzt niemand einen Status, der ohne Quelle
zählte. `scripts/ci-stufen.test.sh` verbietet `statuses: write` in jedem Workflow im PR-Kontext;
einzige Ausnahme ist der Status „Rust-Suite Wächter“ (`suiten.yml`, Grenzen).

Steht an einem älteren PR-Branch noch ein Status `Migrationsnummern` aus der alten Fassung von
`migrationen.yml` neben dem Check der Prüf-App, zählt nur der Check.

## Actions-Policy für `pull_request_target`

GitHub sperrt `pull_request_target` in öffentlichen Repositories seit 02.12.2026 standardmäßig.
Ohne Policy endet jeder Lauf von `pflichtnummern.yml` mit `startup_failure` (ohne Job und ohne
Log), kein PR bekommt die Pflichtnummern, und alle hängen. So geschehen vom 02.12., 00:47, bis
03.12., 07:20; seitdem erlaubt Policy 20433 das Ereignis für genau diese Datei.

**Einrichtung** (Admin): Settings → Actions → Policies → New policy: Name „pull_request_target nur
für Pflichtnummern“, Enforcement „Active“, Ziel nur die Datei
`.github/workflows/pflichtnummern.yml`, Regel „Restrict events“ mit nur `pull_request_target`.
Über die API (Form laut REST-Doku „Actions policies“, Version 2026-03-10):

```sh
gh api -X POST repos/rubenvitt/lifeline-hub/actions/policies \
  -H 'X-GitHub-Api-Version: 2026-03-10' --input - << 'JSON'
{"name": "pull_request_target nur für Pflichtnummern", "enforcement": "active",
 "conditions": {"workflow_path": {"include": [".github/workflows/pflichtnummern.yml"], "exclude": []}},
 "rules": [{"type": "restrict_action_events", "parameters": {"allowed_events": ["pull_request_target"]}}]}
JSON
```

Danach an einem offenen PR einen Commit pushen: der Lauf „Pflichtnummern“ muss Jobs haben.
Unter Settings → Actions → Policies → Policy insights steht, welche Läufe eine Policy gesperrt hat.

**Erlaubt nur für diese Datei.** Eine Policy, die `pull_request_target` für weitere Dateien oder
alle Workflows erlaubt, ließe einen zweiten Workflow mit Code vom Default-Branch und Geheimnissen
im Kontext eines PRs zu (ADR-0131, „MUST NOT: `pull_request_target` in einem anderen Workflow“).

**Prüfung:** `scripts/ruleset-pruefen.sh --voll` liest die Policies (nur mit Admin-Anmeldung) und
verlangt genau diese. `ruleset.yml` sieht die Policy nicht, wohl aber ihre Folge: endete der
jüngste Lauf von `pflichtnummern.yml` mit `startup_failure`, ist der Lauf rot
(`ruleset-pruefen.sh --pflichtlauf`, alle sechs Stunden und nach jedem Push auf `alpha`). Nach
einer Reparatur bleibt er rot, bis ein neuer Lauf an einem PR gestartet ist.

**Rückweg:** Die Policy abzuschalten oder zu löschen sperrt `pflichtnummern.yml` sofort; das geht
nur zusammen mit Rückweg B unten, sonst hängen alle PRs.

## Rückweg

Einen Schalter per Variable gibt es seit LLH-2368 nicht mehr: ohne `PRUEF_APP_CLIENT_ID` sind
`pflichtnummern.yml` und der Kanal-Lauf rot und setzen nichts.

- **B, Prüf-App fällt aus** (Schlüssel, Environment, Policy): Wer nur kurz überbrücken will,
  mergt mit dem Admin-Bypass des Rulesets und prüft die Nummern lokal
  (`scripts/check-migrationen.sh origin/alpha HEAD`, `scripts/check-adr-nummern.sh origin/alpha HEAD`).
  Dauerhaft: zuerst im Ruleset bei beiden Checks die Quelle auf „Any source“ stellen und
  `gh variable delete PRUEF_APP_ID --repo rubenvitt/lifeline-hub`, **dann** den PR von LLH-2368
  zurücknehmen (Revert): danach setzen `migrationen.yml` und der Kanal-Lauf wieder Commit-Status
  mit dem `GITHUB_TOKEN`, ohne Autofix (die Release-App erreicht der Kanal-Lauf seit LLH-2211
  nicht). Damit zählt aber wieder ein Status, den ein PR selbst setzt (CI-04).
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
  Prüf-App.
- Der Lauf „Migrationsnummern“ (`migrationen.yml`) am PR zeigt dasselbe Ergebnis früher im Job,
  ist aber kein Pflicht-Check und setzt nichts.
- Ein Fork-PR bekommt keinen der beiden Checks, auch nicht nach einem Push auf den Ziel-Branch,
  und bleibt unmergebar.

## Grenzen

- `Schnellprüfungen` und `Server-Binary` laufen weiter mit dem Code des PRs und sind fälschbar:
  ein Qualitätsriegel, kein Schutz (ADR-0131). Im Ruleset tragen beide die Quelle „GitHub
  Actions“ (`Schnellprüfungen` seit 04.12.2026, LLH-2402; `scripts/ruleset-pruefen.sh` verlangt
  sie). Das sperrt den Weg über einen Commit-Status **nicht**: ein Status, den ein Workflow mit
  dem `GITHUB_TOKEN` setzt, zählt als von GitHub Actions. Gemessen am 04.12.2026 am Probe-PR
  #1988, ohne Check-Run namens `Schnellprüfungen`: mit einem solchen Status mergebar, vor wie
  nach dem Pin; ohne ihn gesperrt. Den Status setzt jeder PR mit einem eigenen Workflow samt
  `statuses: write`, ebenso genügt ein eigener Job gleichen Namens. In den Workflows des
  Repositorys hat `statuses: write` im PR-Kontext nur der Status „Rust-Suite Wächter“
  (`suiten.yml`, Job `rust`, Label `voll`; R59). Ganz ohne Einfluss eines PRs sind die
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
