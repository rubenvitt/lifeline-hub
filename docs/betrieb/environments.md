# Betrieb: Signier- und Release-Geheimnisse in Environments (LLH-2211)

Bis LLH-2211 lagen die Signierschlüssel (Desktop, iOS, Android) und der Schlüssel der
Release-App als **Repository-Secrets**. Die liest jeder Workflow, auch einer, den jemand mit
Push-Recht auf einem eigenen Branch anlegt und von Hand startet. Mit dem Schlüssel der
Release-App kämen Tags und Commits auf `alpha` an jeder Prüfung vorbei, mit einem Signierschlüssel
landete fremder Code signiert beim Updater. Jetzt liegen sie nur in **Environments**, die nur
bestimmte Refs erreichen, Tags setzt nur die Release-App, und vor jedem Signierschritt prüft
`scripts/release/tag-herkunft.sh` die Herkunft des Tags. Entscheidung:
[ADR-0132](../architektur/entscheidungen/ADR-0132-signier-und-release-geheimnisse-liegen-nur-in-environments-mit-ref-regeln.md);
Regeln für die Workflows: [`scripts/AGENTS.md`](../../scripts/AGENTS.md), „Signier- und
Release-Geheimnisse nur in Environments“.

## Environments im Überblick

| Environment | Erreichbar für | Prüfer | Secrets | Jobs |
| --- | --- | --- | --- | --- |
| `signatur` | nur Tags `v*` | keine | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_P8`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_P8`, optional `HELFER_REVIEW_ZUGANG` (Zeile für die Review-Notizen der Helfer-App, [Helfer-App](helfer-app.md), „Review-Zugang einrichten“) | `desktop.yml` (`desktop`), `ios.yml` (`testflight`, `verteilen`), `android.yml` (`bauen`), Job `tag` von `ios-helfer.yml` und `android-helfer.yml`, Job `store` von `ios-helfer.yml` |
| `release` | nur Branches `alpha`, `beta`, `main` | keine | `RELEASE_APP_PRIVATE_KEY` | `release.yml`, `kanal-nachziehen.yml`, `stau-waechter.yml` (Aufrufer `ci.yml` bzw. `nach-dem-merge.yml` reichen ihn weiter) |
| `pruefung` | nur Branches `alpha`, `beta`, `main` | keine | `PRUEF_APP_PRIVATE_KEY` | `pflichtnummern.yml`, `migrationen-kanal.yml` (Aufrufer `nach-dem-merge.yml` reicht ihn weiter; [`pruef-app.md`](pruef-app.md)) |
| `helfer-pr` | jeder Ref | **Ruben** | `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_P8` (Kopie) | Job `pr` von `ios-helfer.yml` (Label `testflight-helfer`) |

Kein Prüfer und keine Wartezeit an `signatur`, `release` und `pruefung`: Release, Stau-Wächter
und Pflichtnummern laufen ohne Klick. Ein Repository-Secret gleichen Namens gibt es nach der
Umstellung nicht mehr. Der Android-PR-Bau der Helfer-App braucht kein Secret (Debug-Schlüssel im
Repo, Test-Paket `.pr`, [`helfer-app.md`](helfer-app.md)).

Tags schützt ein **Tag-Ruleset** über alle Tags (`~ALL`) mit den Regeln creation, update und
deletion. Ausgenommen sind nur die acht Kanal-Release-Tags `desktop-alpha`, `desktop-beta`,
`android-alpha`, `android-beta`, `android-stabil` und `android-helfer-alpha`,
`android-helfer-beta`, `android-helfer-stabil` (Helfer-App, LLH-2373), die das `GITHUB_TOKEN`
beim ersten Release eines Kanals anlegt. Bypass haben nur die Release-App (ID 1018751, legt die Release-Tags an) und
die Rolle Admin. Ein **Branch-Ruleset** über `refs/heads/v*` (Regel creation, Bypass ebenso)
verhindert Branches mit dem Namen eines Tags: `actions/checkout` mit `ref: <tag>` nähme so einen
Branch vor dem Tag. Die Workflows checken deshalb den Commit aus, den `tag-herkunft.sh` geprüft
hat, nie den Tag-Namen.

**Helfer-Kanäle nachtragen (LLH-2373, einmalig):** Ein Tag-Ruleset von vor LLH-2373 nimmt nur die
ersten fünf Kanal-Tags aus; der erste Lauf von `android-helfer.yml` (Job `kanal`) könnte das
Kanal-Release `android-helfer-*` dann nicht anlegen. Mit Admin-Anmeldung die Ausnahmen ersetzen
(alle anderen Felder bleiben):

```sh
R=repos/rubenvitt/lifeline-hub
id="$(gh api "$R/rulesets" --jq '.[] | select(.target == "tag") | .id')"
gh api -X PUT "$R/rulesets/$id" --input - <<'EOF'
{"conditions": {"ref_name": {"include": ["~ALL"], "exclude": [
  "refs/tags/desktop-alpha", "refs/tags/desktop-beta",
  "refs/tags/android-alpha", "refs/tags/android-beta", "refs/tags/android-stabil",
  "refs/tags/android-helfer-alpha", "refs/tags/android-helfer-beta",
  "refs/tags/android-helfer-stabil"]}}}
EOF
```

## Umstellung

Die Reihenfolge hält jeden Release-Lauf grün: Nach dem Merge tragen die Jobs ihre Environments
und lesen die Secrets dort, und `ruleset.yml` verlangt das Tag-Ruleset. `ci.yml` reicht
`RELEASE_APP_PRIVATE_KEY` weiter unter diesem Namen an `release.yml`: ein Environment-Secret kommt
in einem aufgerufenen Workflow nur an, wenn der Aufrufer es weiterreicht, sonst ist es dort leer,
auch im Job mit `environment: release` (GitHub-Doku „Creating a reusable workflow“). Die
Weitergabe per Namen trägt auch dann, wenn das Secret nach Schritt 5 nur noch im Environment
liegt; `artefakte.yml` reicht die Signierschlüssel per `secrets: inherit` an `desktop.yml`,
`ios.yml` und `android.yml`. Bis Schritt 4 ändert sich für laufende Workflows nichts, weil noch
kein Job auf `alpha` die neuen Environments nennt. Alle Befehle mit einem `gh`, das als Admin
angemeldet ist.

```sh
R=repos/rubenvitt/lifeline-hub
```

0. **Voraussetzung:** Die Prüf-App ist eingerichtet ([`pruef-app.md`](pruef-app.md), Schritte 1
   bis 3). Sonst gibt es nach dem Merge keinen Migrations-Autofix mehr: der Kanal-Lauf erreicht
   den Schlüssel der Release-App nicht. Das bricht nichts, ein Nummernkonflikt bleibt dann rot,
   bis jemand von Hand umnummeriert.
1. **Environments anlegen** (vor dem Merge). `pruefung` gibt es schon (LLH-2210b).

   ```sh
   for env in signatur release; do
     gh api -X PUT "$R/environments/$env" \
       -F 'deployment_branch_policy[protected_branches]=false' \
       -F 'deployment_branch_policy[custom_branch_policies]=true'
   done
   gh api -X POST "$R/environments/signatur/deployment-branch-policies" -f name='v*' -f type=tag
   for b in alpha beta main; do
     gh api -X POST "$R/environments/release/deployment-branch-policies" -f name="$b" -f type=branch
   done
   id="$(gh api users/rubenvitt --jq .id)"
   gh api -X PUT "$R/environments/helfer-pr" --input - <<EOF
   {"reviewers": [{"type": "User", "id": $id}], "deployment_branch_policy": null}
   EOF
   ```

2. **Secrets in die Environments setzen** (vor dem Merge). GitHub gibt den Wert eines Secrets nie
   heraus; die Werte kommen aus 1Password, wie beim ersten Einrichten.
   - `signatur`: die Befehle in [`desktop-app.md`](desktop-app.md) („Signaturschlüssel“ und
     „Signierung und Notarisierung“), [`ios-app.md`](ios-app.md) und
     [`android-app.md`](android-app.md); sie tragen schon `--env signatur`.
   - `helfer-pr`: die drei `APP_STORE_CONNECT_*` noch einmal mit `--env helfer-pr`
     ([`ios-app.md`](ios-app.md)).
   - `release`: der Private Key der Release-App. Liegt die `.pem` nicht mehr vor, auf der Seite
     der App (Settings → Developer settings → GitHub Apps → Release-App) einen neuen erzeugen; den
     alten erst in Schritt 5 widerrufen.

     ```sh
     gh secret set RELEASE_APP_PRIVATE_KEY --repo rubenvitt/lifeline-hub --env release < release-app.pem
     ```

   Prüfen: `gh secret list --repo rubenvitt/lifeline-hub --env signatur` (14 Namen, mit `HELFER_REVIEW_ZUGANG` 15), `--env
   release` (1), `--env helfer-pr` (3).
3. **Tag-Ruleset und Branch-Ruleset anlegen** (vor dem Merge; ohne Tag-Ruleset wird
   `ruleset.yml` nach dem Merge rot). Zuerst das Tag-Ruleset:

   ```sh
   gh api -X POST "$R/rulesets" --input - <<'EOF'
   {
     "name": "Tags nur von der Release-App",
     "target": "tag",
     "enforcement": "active",
     "conditions": {"ref_name": {"include": ["~ALL"], "exclude": [
       "refs/tags/desktop-alpha", "refs/tags/desktop-beta",
       "refs/tags/android-alpha", "refs/tags/android-beta", "refs/tags/android-stabil",
       "refs/tags/android-helfer-alpha", "refs/tags/android-helfer-beta",
       "refs/tags/android-helfer-stabil"]}},
     "rules": [{"type": "creation"}, {"type": "update"}, {"type": "deletion"}],
     "bypass_actors": [
       {"actor_id": 1018751, "actor_type": "Integration", "bypass_mode": "always"},
       {"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}
     ]
   }
   EOF
   ```

   Dann das Branch-Ruleset gegen Branches mit Tag-Namen: `actions/checkout` mit `ref: <tag>`
   nähme einen Branch gleichen Namens vor dem Tag. Die Workflows checken zwar den geprüften
   Commit aus, und `tag-herkunft.sh` weist einen Tag ab, neben dem ein Branch `refs/heads/<tag>`
   liegt; das Ruleset verhindert, dass so ein Branch überhaupt entsteht und einen Release
   blockiert. `v*` erfasst jeden Tag-Namen (er enthält keinen `/`). Bypass wie am Tag-Ruleset:

   ```sh
   gh api -X POST "$R/rulesets" --input - <<'EOF'
   {
     "name": "Keine Branches mit Tag-Namen",
     "target": "branch",
     "enforcement": "active",
     "conditions": {"ref_name": {"include": ["refs/heads/v*"], "exclude": []}},
     "rules": [{"type": "creation"}],
     "bypass_actors": [
       {"actor_id": 1018751, "actor_type": "Integration", "bypass_mode": "always"},
       {"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}
     ]
   }
   EOF
   git ls-remote --heads origin 'v*'   # muss leer sein; sonst den Branch löschen
   ```

   Danach aus einem Checkout des PR-Branches `scripts/ruleset-pruefen.sh --voll` (prüft beide
   Rulesets samt Bypass). Erwartet sind nur noch die Befunde „… ist noch Repository-Secret“
   (Schritt 5) und, falls die Prüf-App noch nicht im Ruleset von `alpha` steht, deren Hinweis.
4. **PR mergen** und den nächsten Alpha-Release abwarten: `Release` (Environment `release`) legt
   den Tag an, `artefakte.yml` prüft im Job `vorbereiten` die Herkunft, `desktop` und `bauen`
   laufen unter Environments → `signatur` als Deployment am Tag. Bleibt ein Job mit „not allowed
   to deploy“ stehen, stimmen die Ref-Regeln aus Schritt 1 nicht; scheitert er an einem fehlenden
   Schlüssel, Schritt 2 nachholen und „Re-run failed jobs“.
5. **Repository-Secrets löschen**, erst wenn Schritt 4 grün war:

   ```sh
   for g in TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
       APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_P8 \
       ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD \
       APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8 \
       RELEASE_APP_PRIVATE_KEY; do
     gh secret delete "$g" --repo rubenvitt/lifeline-hub
   done
   scripts/ruleset-pruefen.sh --voll
   ```

   Erwartet: „Environments und Repository-Secrets in Ordnung.“ und Exit 0. Wurde in Schritt 2 ein
   neuer Schlüssel der Release-App erzeugt, jetzt den alten auf der Seite der App widerrufen.

   Ein Handstart von `android.yml` oder `ios.yml` an einem Tag von vor dem Merge läuft mit der
   Workflow-Fassung dieses Tags: ohne Environment, er liest die Repository-Secrets. Bis Schritt 5
   geht das noch, danach wird er rot (Schlüssel leer). Fehlt einem alten Tag die APK oder der
   TestFlight-Build, den Nachbau vor Schritt 5 starten; danach nur an Tags ab dem Merge.
6. **Probe**, dass ein Branch nichts mehr erreicht: ein Probe-PR mit
   `.github/workflows/probe.yml`:

   ```yaml
   on: pull_request
   permissions: { contents: write }
   jobs:
     tag:
       runs-on: ubuntu-latest
       steps:
         - env: { GH_TOKEN: "${{ github.token }}", KOPF: "${{ github.event.pull_request.head.sha }}" }
           run: gh api "repos/$GITHUB_REPOSITORY/git/refs" -f ref=refs/tags/v0.0.0-alpha.999 -f sha="$KOPF"
     signatur:
       runs-on: ubuntu-latest
       environment: signatur
       steps: [{ run: echo erreicht }]
     release:
       runs-on: ubuntu-latest
       environment: release
       steps: [{ run: echo erreicht }]
     zweig:
       runs-on: ubuntu-latest
       steps:
         - env: { GH_TOKEN: "${{ github.token }}", KOPF: "${{ github.event.pull_request.head.sha }}" }
           run: gh api "repos/$GITHUB_REPOSITORY/git/refs" -f ref=refs/heads/v0.0.0-alpha.999 -f sha="$KOPF"
     geheimnis:
       runs-on: ubuntu-latest
       steps:
         - env: { K: "${{ secrets.RELEASE_APP_PRIVATE_KEY }}", A: "${{ secrets.ANDROID_KEY_PASSWORD }}" }
           run: test -z "$K$A"
   ```

   Erwartet: `tag` rot (Regelverstoß des Tag-Rulesets), `zweig` rot (Regelverstoß des
   Branch-Rulesets), `signatur` und `release` starten nicht
   („not allowed to deploy“), `geheimnis` grün (beide leer). Dazu
   `gh workflow run android-helfer.yml --repo rubenvitt/lifeline-hub --ref <probe-branch>`: der
   Job „Tag-Herkunft prüfen“ wird rot, `tag` läuft nicht. Danach den PR schließen, den Branch
   löschen und prüfen, dass `v0.0.0-alpha.999` nicht existiert
   (`git ls-remote origin v0.0.0-alpha.999` ist leer, weder Tag noch Branch).

## Rückweg

- **Vor Schritt 5:** den Merge per Revert-PR zurücknehmen. Environments und Tag-Ruleset können
  bleiben; stört das Ruleset, `gh api -X DELETE "$R/rulesets/<id>"` (ID aus
  `gh api "$R/rulesets" --jq '.[] | [.id, .name] | @tsv'`).
- **Nach Schritt 5:** zuerst die Repository-Secrets aus 1Password neu setzen (die Befehle der
  Betriebsdokus ohne `--env`), dann wie oben.
- **Schlüssel geleakt:** neuen Schlüssel erzeugen, im Environment ersetzen, alten widerrufen
  (Release-App: auf der Seite der App; Signierschlüssel: Abschnitte der jeweiligen Betriebsdoku).

## Was man sieht

- Jeder Job mit Environment erscheint unter Environments als Deployment: `release` bei jedem
  Release, Nachziehen und stündlich durch den Stau-Wächter, `signatur` bei jedem signierenden
  Job. Das ist gewollt und ohne Wirkung; der Pull-Agent am Server liest nur Deployments des
  Environments `alpha` (`deployment.yml`).
- Ein PR mit Label `testflight-helfer` wartet bei „Review deployments“, bis Ruben ihn freigibt.
- Ein Handstart von `artefakte.yml`, `ios.yml`, `android.yml` oder einem Helfer-Workflow am
  Branch wird im Herkunfts-Schritt rot mit dem Hinweis, den Tag als Ref zu
  wählen.
- Liegt neben einem Tag ein Branch gleichen Namens (nur per Admin-Bypass möglich), wird der
  Herkunfts-Schritt rot und nennt `refs/heads/<tag>`; den Branch löschen und „Re-run failed
  jobs“. Gebaut wird ohnehin der geprüfte Commit, nie der Tag-Name.

## Grenzen

- Admins haben Bypass am Tag-Ruleset; wer Admin ist, kann einen Tag `v*` setzen und damit
  `signatur` erreichen. `tag-herkunft.sh` weist ihn trotzdem ab, wenn er nicht auf seinem
  Kanal-Branch liegt.
- Code auf `alpha`, `beta` und `main` sieht den Schlüssel der Release-App. Die Schranke davor ist
  der Merge (Review und Pflicht-Checks), nicht das Environment.
- Ein freigegebener Lauf in `helfer-pr` baut PR-Code mit dem App-Store-Connect-Schlüssel. Vor der
  Freigabe den Diff ansehen; die Rolle des Schlüssels: [`ios-app.md`](ios-app.md), „Rolle
  prüfen“.
- `ruleset.yml` liest das Tag-Ruleset mit dem `GITHUB_TOKEN` und sieht die Bypass-Liste nicht;
  die prüft nur `scripts/ruleset-pruefen.sh --voll` mit Admin-Anmeldung, ebenso das
  Branch-Ruleset gegen `refs/heads/v*` (`--tag-zweige`).
