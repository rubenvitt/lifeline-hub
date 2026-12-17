#!/usr/bin/env bash
# Prüft die Pflicht-Checks im Ruleset von `alpha` (LLH-1895, Regel: `scripts/AGENTS.md`,
# „Leichte PR-Prüfung“).
#
#   gh api repos/<repo>/rules/branches/alpha | PRUEF_APP_ID=<id> scripts/ruleset-pruefen.sh
#   scripts/ruleset-pruefen.sh --liste      die Pflichtliste, je Zeile <name>\t<art>
#   <rulesets als JSON-Liste> | scripts/ruleset-pruefen.sh --tags [--bypass]
#                                           Tag-Ruleset (LLH-2211, ADR-0132; unten)
#   <rulesets als JSON-Liste> | scripts/ruleset-pruefen.sh --tag-zweige [--bypass]
#                                           Branch-Ruleset gegen refs/heads/v* (unten)
#   <actions/policies> | scripts/ruleset-pruefen.sh --policies
#                                           Actions-Policy für pull_request_target (LLH-2368, unten)
#   <runs von pflichtnummern.yml> | scripts/ruleset-pruefen.sh --pflichtlauf
#                                           der letzte Lauf hat starten können (LLH-2368, unten)
#   scripts/ruleset-pruefen.sh --voll       alles mit Rubens gh-Anmeldung: Pflicht-Checks, Tag-
#                                           und Branch-Ruleset samt Bypass, Environments,
#                                           Repository-Secrets, Actions-Policy
#
# Exit 0: in Ordnung. Exit 1: Abweichung, je Zeile eine. Exit 2: Antwort (oder PRUEF_APP_ID) nicht
# lesbar.
#
# Umgebung: PRUEF_APP_ID, die App-ID der Prüf-App (LLH-2210b, ADR-0131; Repo-Variable gleichen
# Namens, `ruleset.yml` und `stau-waechter.yml` reichen sie durch). Pflicht seit LLH-2368: Fehlt
# sie, ist die Antwort „nicht lesbar“ (Exit 2), der Wächter also rot. `Migrationsnummern` und
# `ADR-Nummern` müssen im Ruleset genau diese Quelle tragen: dann zählt nur ein Check-Run der
# Prüf-App aus `pflichtnummern.yml`, kein Status und kein Check-Run, den ein PR mit eigenem
# Workflow setzt (CI-04). Den alten Maßstab ohne Quelle (Übergang bis zur Umstellung) gibt es nicht
# mehr (`docs/betrieb/pruef-app.md`).
#
# WARUM: Am 14.11.2026 bekam `Migrationsnummern` beim Bearbeiten des Rulesets die Quelle „GitHub
# Actions“. Ein Commit-Status, den die CI über die Status-API setzt, zählt dann nicht mehr; alle
# grünen PRs standen über Nacht auf `blocked`, ohne dass ein Check rot war.
#
# Die Antwort kommt über stdin, nicht aus einem eigenen API-Aufruf: so reicht der Stau-Wächter
# seine Attrappe durch, und der Selbsttest (`ruleset-pruefen.test.sh`) läuft ohne Netz.
set -euo pipefail

# ── DIE PFLICHTLISTE, die einzige Stelle im Repository ───────────────────────────────────────
# <name>|<art>. Art `pflichtnummer` (LLH-2210b): Check-Run der Prüf-App (`pflichtnummern.yml`),
# MUSS im Ruleset genau die Quelle PRUEF_APP_ID tragen. Art `check`: Check-Run eines
# Jobs (Token von GitHub Actions); MUSS genau die Quelle GitHub Actions tragen (LLH-2402): ohne
# Quelle zählte ein Status oder Check-Run jeder Quelle. Ein Schutz vor PR-Code ist das NICHT: ein
# Commit-Status, den ein Workflow mit dem GITHUB_TOKEN setzt, zählt als von GitHub Actions
# (gemessen am 04.12.2026, `docs/betrieb/pruef-app.md`, „Grenzen“). Diese laufen bewusst mit
# PR-Code und sind ein Qualitätsriegel, kein Schutz (ADR-0131). `Baut mit Ziel-Branch` ist seit
# LLH-1899 abgeschafft. `Server-Binary` (LLH-2033): das Binary ohne Dev-Abhängigkeiten, Job
# `binaer` in `pr.yml`.
PFLICHT=(
  "Schnellprüfungen|check"
  "Server-Binary|check"
  "Migrationsnummern|pflichtnummer"
  "ADR-Nummern|pflichtnummer"
)
# App-ID von GitHub Actions: die Quelle, die ein Check-Run mit `GITHUB_TOKEN` trägt.
GITHUB_ACTIONS_APP=15368

if [ "${1:-}" = --liste ]; then
  for p in "${PFLICHT[@]}"; do printf '%s\t%s\n' "${p%%|*}" "${p##*|}"; done
  exit 0
fi

# ── TAG-RULESET (LLH-2211, ADR-0132) ─────────────────────────────────────────────────────────
# `--tags [--bypass]` liest über stdin eine Liste von Rulesets in voller Form (je eins aus
# `GET repos/{repo}/rulesets/{id}`; `ruleset.yml` holt sie mit dem GITHUB_TOKEN). Verlangt ist ein
# aktives Ruleset für Tags über alle Tags (`~ALL`) mit den Regeln creation, update und deletion;
# ausgenommen höchstens die Kanal-Releases, die `GITHUB_TOKEN` beim ersten Release eines Kanals
# anlegt (`KANAL_TAGS`). `--bypass` (nur mit Admin-Anmeldung lesbar, `--voll`): Bypass nur die
# Release-App (sie legt die Release-Tags an) und die Rolle Admin, beide „always“.
# Die Helfer-App hat eigene Kanäle (`android-helfer-*`, LLH-2373, ADR-0150).
KANAL_TAGS=(refs/tags/desktop-alpha refs/tags/desktop-beta refs/tags/android-alpha refs/tags/android-beta refs/tags/android-stabil
  refs/tags/android-helfer-alpha refs/tags/android-helfer-beta refs/tags/android-helfer-stabil)
RELEASE_APP=1018751
# Rolle „Admin“ in `bypass_actors` (actor_type RepositoryRole).
ADMIN_ROLLE=5
if [ "${1:-}" = --tags ]; then
  bypass=false
  [ "${2:-}" != --bypass ] || bypass=true
  antwort="$(cat)"
  [ -n "$antwort" ] || { echo "Die Rulesets sind nicht lesbar: leere Antwort"; exit 2; }
  # Je Zeile ein Befund; „OK“ allein heißt in Ordnung. Eine unerwartete Form ist „nicht lesbar“.
  if ! befunde="$(jq -r --argjson kanaele "$(printf '%s\n' "${KANAL_TAGS[@]}" | jq -R . | jq -cs .)" \
      --argjson app "$RELEASE_APP" --argjson admin "$ADMIN_ROLLE" --argjson bypass "$bypass" '
    def liste: if type == "array" then . else error("keine Liste") end;
    liste
    | [.[] | if type != "object" then error("kein Ruleset") else . end | select(.target == "tag")]
    | map(. as $r
        | ($r.conditions.ref_name | if type != "object" then error("keine Bedingung") else . end) as $bed
        | ($bed.include // [] | liste) as $inc
        | ($bed.exclude // [] | liste) as $exc
        | ([$r.rules // [] | liste | .[] | .type]) as $typen
        | {name: ($r.name // "?"), aktiv: ($r.enforcement == "active"), r: $r,
           fehler: (
             (if ($inc | any(.[]; . == "~ALL")) | not then ["„\($r.name)“ erfasst nicht alle Tags (Bedingung ~ALL fehlt, steht: \($inc | join(", ")))."] else [] end)
             + [$exc[] | select(. as $e | $kanaele | any(.[]; . == $e) | not) | "„\($r.name)“ nimmt \(.) aus; erlaubt sind nur die Kanal-Tags (\($kanaele | join(", ")))."]
             + [("creation", "update", "deletion") | select(. as $t | $typen | any(.[]; . == $t) | not) | "„\($r.name)“ hat keine Regel \(.) (Restrict creations/updates/deletions)."])})
    | (map(select(.aktiv))) as $aktiv
    | ($aktiv | map(select(.fehler == []))) as $gut
    | if length == 0 then
        ["Kein Tag-Ruleset: jeder mit Push-Recht kann Tags anlegen, umsetzen und löschen. Anlegen nach docs/betrieb/environments.md (alle Tags, ~ALL)."]
      elif ($aktiv | length) == 0 then
        ["Das Tag-Ruleset ist nicht durchgesetzt (enforcement muss active sein): \(map(.name + " = " + (.r.enforcement // "?")) | join(", "))."]
      elif ($gut | length) == 0 then
        [$aktiv[] | .fehler[]]
      elif $bypass then
        [$gut[] | .r as $r | .name as $n
          | if ($r | has("bypass_actors") | not) then error("Bypass-Liste nicht lesbar")
            else
              ([$r.bypass_actors[] | select(((.actor_type == "Integration" and .actor_id == $app) or (.actor_type == "RepositoryRole" and .actor_id == $admin)) | not)
                | "„\($n)“: Bypass für \(.actor_type) \(.actor_id // "-"); erlaubt nur die Release-App \($app) und die Rolle Admin."]
              + [$r.bypass_actors[] | select(.bypass_mode != "always") | "„\($n)“: Bypass von \(.actor_type) \(.actor_id // "-") nur \(.bypass_mode); erwartet always."]
              + (if ([$r.bypass_actors[] | select(.actor_type == "Integration" and .actor_id == $app)] | length) == 0
                 then ["„\($n)“: die Release-App \($app) fehlt in der Bypass-Liste; semantic-release könnte keinen Tag mehr anlegen."] else [] end))
            end] | flatten
        | if length == 0 then ["OK"] else . end
      else ["OK"] end
    | .[]' <<< "$antwort" 2> /dev/null)"; then
    echo "Die Rulesets sind nicht lesbar (unerwartete Form oder Bypass-Liste ohne Admin-Anmeldung): ${antwort:0:200}"
    exit 2
  fi
  if [ "$befunde" = OK ]; then
    echo "Tag-Ruleset: alle Tags geschützt."
    [ "$bypass" = false ] || echo "Tag-Ruleset: Bypass nur Release-App und Admin."
    exit 0
  fi
  printf '%s\n' "$befunde"
  exit 1
fi

# ── KEIN BRANCH MIT TAG-NAMEN (Review R2 von LLH-2211, ADR-0132) ─────────────────────────────
# `--tag-zweige [--bypass]` liest dieselbe Liste wie `--tags`. Verlangt ist ein aktives Ruleset
# für Branches über `refs/heads/v*` (oder `~ALL`) ohne Ausnahmen mit der Regel creation:
# `actions/checkout` mit `ref: <tag>` nähme einen Branch gleichen Namens vor dem Tag, und
# `tag-herkunft.sh` weist einen Tag mit so einem Branch ab. `--bypass` (`--voll`): Bypass nur
# Release-App und Admin, beide „always“ (wie am Tag-Ruleset; die App muss hier nicht stehen).
if [ "${1:-}" = --tag-zweige ]; then
  bypass=false
  [ "${2:-}" != --bypass ] || bypass=true
  antwort="$(cat)"
  [ -n "$antwort" ] || { echo "Die Rulesets sind nicht lesbar: leere Antwort"; exit 2; }
  if ! befunde="$(jq -r --argjson app "$RELEASE_APP" --argjson admin "$ADMIN_ROLLE" --argjson bypass "$bypass" '
    def liste: if type == "array" then . else error("keine Liste") end;
    liste
    | [.[] | if type != "object" then error("kein Ruleset") else . end | select(.target == "branch")]
    | map(. as $r
        | ($r.conditions.ref_name | if type != "object" then error("keine Bedingung") else . end) as $bed
        | select(($bed.include // [] | liste) | any(.[]; . == "refs/heads/v*" or . == "~ALL"))
        | ($bed.exclude // [] | liste) as $exc
        | ([$r.rules // [] | liste | .[] | .type]) as $typen
        | {name: ($r.name // "?"), aktiv: ($r.enforcement == "active"), r: $r,
           fehler: (
             [$exc[] | "„\($r.name)“ nimmt \(.) aus; ein Branch mit Tag-Namen bliebe möglich."]
             + (if ($typen | any(.[]; . == "creation")) then [] else ["„\($r.name)“ hat keine Regel creation (Restrict creations)."] end))})
    | (map(select(.aktiv))) as $aktiv
    | ($aktiv | map(select(.fehler == []))) as $gut
    | if length == 0 then
        ["Kein Branch-Ruleset über refs/heads/v*: jeder mit Push-Recht kann einen Branch mit dem Namen eines Tags anlegen, den ein Checkout vor dem Tag nähme. Anlegen nach docs/betrieb/environments.md."]
      elif ($aktiv | length) == 0 then
        ["Das Branch-Ruleset über refs/heads/v* ist nicht durchgesetzt (enforcement muss active sein): \(map(.name + " = " + (.r.enforcement // "?")) | join(", "))."]
      elif ($gut | length) == 0 then
        [$aktiv[] | .fehler[]]
      elif $bypass then
        [$gut[] | .r as $r | .name as $n
          | if ($r | has("bypass_actors") | not) then error("Bypass-Liste nicht lesbar")
            else
              [$r.bypass_actors[] | select(((.actor_type == "Integration" and .actor_id == $app) or (.actor_type == "RepositoryRole" and .actor_id == $admin)) | not)
                | "„\($n)“: Bypass für \(.actor_type) \(.actor_id // "-"); erlaubt nur die Release-App \($app) und die Rolle Admin."]
              + [$r.bypass_actors[] | select(.bypass_mode != "always") | "„\($n)“: Bypass von \(.actor_type) \(.actor_id // "-") nur \(.bypass_mode); erwartet always."]
            end] | flatten
        | if length == 0 then ["OK"] else . end
      else ["OK"] end
    | .[]' <<< "$antwort" 2> /dev/null)"; then
    echo "Die Rulesets sind nicht lesbar (unerwartete Form oder Bypass-Liste ohne Admin-Anmeldung): ${antwort:0:200}"
    exit 2
  fi
  if [ "$befunde" = OK ]; then
    echo "Branch-Ruleset: kein Branch refs/heads/v* anlegbar."
    [ "$bypass" = false ] || echo "Branch-Ruleset: Bypass nur Release-App und Admin."
    exit 0
  fi
  printf '%s\n' "$befunde"
  exit 1
fi

# ── ACTIONS-POLICY FÜR pull_request_target (LLH-2368) ────────────────────────────────────────
# Seit 02.12.2026 sperrt GitHub `pull_request_target` in öffentlichen Repositories standardmäßig;
# jeder Lauf von `pflichtnummern.yml` endete dann mit `startup_failure`, und kein PR bekam die
# Pflichtnummern. Erlaubt wird es über eine Actions-Policy (Settings → Actions → Policies) mit der
# Regel „Restrict events“ für genau diese Datei. `--policies` liest über stdin die Policies in der
# Form von `GET repos/{repo}/actions/policies` (`{total_count, policies: […]}`), jede aber als
# Detailantwort `GET …/actions/policies/{id}`: Die Liste liefert `conditions` und `rules` nicht mit
# (beide null), daraus folgte am 04.12.2026 „Keine aktive Actions-Policy …“, obwohl Policy 20433
# stand (LLH-2452). `--voll` holt deshalb je Policy die Detailantwort; eine aktive Policy ohne
# `rules` ist „nicht lesbar“ (Exit 2), nicht „fehlt“. Verlangt wird:
#   - eine aktive Policy mit Regel `restrict_action_events`, deren `allowed_events`
#     `pull_request_target` enthält und deren `conditions.workflow_path.include` genau
#     `PFLICHT_WORKFLOW` ist (ohne `~ALL`); fehlt jede Policy, die die Datei deckt, startet sie nicht;
#   - keine andere aktive Policy, die `pull_request_target` erlaubt: sonst liefe ein zweiter
#     Workflow mit Code vom Default-Branch neben Geheimnissen im Kontext eines PRs. Eine Policy
#     ohne `workflow_path` gilt für alle Workflows.
# Eine Policy im Modus `evaluate` zählt nicht (sie protokolliert nur). Die API lesen darf nur ein
# Admin; deshalb läuft das in `--voll`, `ruleset.yml` sieht nur die Folge (`--pflichtlauf`).
PFLICHT_WORKFLOW=.github/workflows/pflichtnummern.yml
if [ "${1:-}" = --policies ]; then
  antwort="$(cat)"
  [ -n "$antwort" ] || { echo "Die Actions-Policies sind nicht lesbar: leere Antwort"; exit 2; }
  if [ "$(jq -r 'try ([.policies[]? | select(type == "object" and .enforcement == "active" and .rules == null)] | length > 0) catch false' <<< "$antwort" 2> /dev/null)" = true ]; then
    echo "Die Actions-Policies sind nicht lesbar: aktive Policy ohne rules, das ist die Listenantwort. Je Policy die Detailantwort GET repos/{repo}/actions/policies/{id} geben (LLH-2452)."
    exit 2
  fi
  if ! befunde="$(jq -r --arg datei "$PFLICHT_WORKFLOW" '
    def liste: if type == "array" then . else error("keine Liste") end;
    (.policies | liste)
    | map(select(type == "object" and .enforcement == "active"))
    | map(. as $p
        | select([$p.rules // [] | liste | .[] | select(.type == "restrict_action_events")
            | .parameters.allowed_events // [] | liste | .[] | select(. == "pull_request_target")] | length > 0)
        | {name: ($p.name // "?"), id: ($p.id // "?"),
           include: ((($p.conditions // {}).workflow_path // {}).include // ["~ALL"] | liste)})
    | (map(select(.include | any(.[]; . == $datei or . == "~ALL")))) as $deckt
    | (map(select(.include != [$datei]))) as $fremd
    | [ (if ($deckt | length) == 0 then
          "Keine aktive Actions-Policy erlaubt pull_request_target für \($datei): jeder Lauf endet mit startup_failure, kein PR bekommt die Pflichtnummern. Anlegen nach docs/betrieb/pruef-app.md („Actions-Policy für pull_request_target“)."
        else empty end),
        ($fremd[] | "Actions-Policy „\(.name)“ (\(.id)) erlaubt pull_request_target für \(.include | join(", ")); erlaubt nur für \($datei) (ADR-0131).") ]
    | if length == 0 then "OK" else .[] end' <<< "$antwort" 2> /dev/null)"; then
    echo "Die Actions-Policies sind nicht lesbar (unerwartete Form oder ohne Admin-Anmeldung): ${antwort:0:200}"
    exit 2
  fi
  if [ "$befunde" = OK ]; then
    echo "Actions-Policy: pull_request_target nur für $PFLICHT_WORKFLOW erlaubt."
    exit 0
  fi
  printf '%s\n' "$befunde"
  exit 1
fi

# ── DER LETZTE LAUF VON pflichtnummern.yml HAT STARTEN KÖNNEN (LLH-2368) ─────────────────────
# Die Policy selbst liest nur ein Admin. Ihre Folge sieht jeder: fehlt sie (oder ist die
# Workflow-Datei ungültig), endet jeder Lauf mit `startup_failure`, ohne einen Job. `--pflichtlauf`
# liest über stdin die Antwort von `GET repos/{repo}/actions/workflows/pflichtnummern.yml/runs`
# (`ruleset.yml`, Recht `actions: read`) und ist rot, wenn der jüngste abgeschlossene Lauf so
# endete. Keine Läufe: in Ordnung (etwa ein frisches Repository).
if [ "${1:-}" = --pflichtlauf ]; then
  antwort="$(cat)"
  [ -n "$antwort" ] || { echo "Die Läufe von pflichtnummern.yml sind nicht lesbar: leere Antwort"; exit 2; }
  if ! letzter="$(jq -r '.workflow_runs | if type != "array" then error("keine Liste") else . end
      | map(select(.status == "completed")) | sort_by(.created_at) | last // empty
      | [(.conclusion // "-"), (.created_at // "?"), (.html_url // "-")] | @tsv' <<< "$antwort" 2> /dev/null)"; then
    echo "Die Läufe von pflichtnummern.yml sind nicht lesbar: ${antwort:0:200}"
    exit 2
  fi
  if [ -z "$letzter" ]; then
    echo "pflichtnummern.yml: noch kein abgeschlossener Lauf."
    exit 0
  fi
  IFS=$'\t' read -r ergebnis zeit lauf <<< "$letzter"
  if [ "$ergebnis" = startup_failure ]; then
    echo "pflichtnummern.yml konnte zuletzt nicht starten (startup_failure, $zeit, $lauf): meist fehlt die Actions-Policy für pull_request_target, sonst ist die Workflow-Datei ungültig. Kein PR bekommt die Pflichtnummern (docs/betrieb/pruef-app.md)."
    exit 1
  fi
  echo "pflichtnummern.yml: letzter Lauf gestartet ($ergebnis, $zeit)."
  exit 0
fi

# ── --voll (LLH-2211): alles, was nur ein Admin lesen kann ───────────────────────────────────
# Mit Rubens `gh`-Anmeldung im Repository (`gh api` setzt {owner}/{repo} aus dem Remote ein):
# Pflicht-Checks von alpha (wie ruleset.yml, PRUEF_APP_ID aus der Repo-Variable), Tag-Ruleset und
# Branch-Ruleset gegen refs/heads/v* samt Bypass, die vier Environments samt Ref-Regeln, Prüfern
# und Secret-Namen, dass keins der Signier- und Release-Geheimnisse mehr Repository-Secret ist, und
# die Actions-Policy für pull_request_target (LLH-2368).
# Runbook: docs/betrieb/environments.md.
if [ "${1:-}" = --voll ]; then
  selbst="$0"
  repo='repos/{owner}/{repo}'
  holen() { # <pfad> → Antwort; bei Fehler „nicht lesbar“ und Exit 2
    local a
    a="$(gh api "$repo/$1" 2> /dev/null)" || { echo "Nicht lesbar: gh api $repo/$1 (angemeldet als Admin? gh auth status)" >&2; exit 2; }
    printf '%s' "$a"
  }
  rc=0
  befunde=()
  # Signier- und Release-Geheimnisse je Environment (Tabelle in docs/betrieb/environments.md).
  SIGNATUR="TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_P8 ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8"
  ASC="APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8"
  ALLE_GEHEIMNISSE="$SIGNATUR RELEASE_APP_PRIVATE_KEY PRUEF_APP_PRIVATE_KEY"
  erwartete_geheimnisse() { # <env>
    case "$1" in
      signatur) echo "$SIGNATUR" ;;
      release) echo RELEASE_APP_PRIVATE_KEY ;;
      pruefung) echo PRUEF_APP_PRIVATE_KEY ;;
      helfer-pr) echo "$ASC" ;;
    esac
  }

  # 1. Pflicht-Checks von alpha.
  pruef_app="${PRUEF_APP_ID-}"
  if [ -z "${PRUEF_APP_ID+x}" ]; then
    pruef_app="$(gh api "$repo/actions/variables/PRUEF_APP_ID" --jq .value 2> /dev/null || true)"
  fi
  code=0
  ausgabe="$(holen rules/branches/alpha | PRUEF_APP_ID="$pruef_app" "$selbst")" || code=$?
  echo "$ausgabe"
  [ "$code" -le "$rc" ] || rc="$code"

  # 2. Tag-Ruleset mit Bypass.
  ids="$(holen rulesets | jq -r '.[] | .id' 2> /dev/null)" || { echo "Die Rulesets sind nicht lesbar."; exit 2; }
  liste="[]"
  for id in $ids; do
    [[ "$id" =~ ^[0-9]+$ ]] || { echo "Ruleset-ID nicht lesbar: ${id:0:40}"; exit 2; }
    liste="$(jq -c --argjson r "$(holen "rulesets/$id")" '. + [$r]' <<< "$liste")"
  done
  code=0
  ausgabe="$(printf '%s' "$liste" | "$selbst" --tags --bypass)" || code=$?
  echo "$ausgabe"
  [ "$code" -le "$rc" ] || rc="$code"
  # 2b. Kein Branch mit Tag-Namen (Branch-Ruleset über refs/heads/v*) samt Bypass.
  code=0
  ausgabe="$(printf '%s' "$liste" | "$selbst" --tag-zweige --bypass)" || code=$?
  echo "$ausgabe"
  [ "$code" -le "$rc" ] || rc="$code"

  # 2c. Actions-Policy für pull_request_target (LLH-2368). Die Liste trägt weder `conditions`
  # noch `rules`; je Policy die Detailantwort holen (LLH-2452), wie bei den Rulesets oben.
  ids="$(holen "actions/policies?per_page=100" | jq -r '.policies[] | .id' 2> /dev/null)" \
    || { echo "Die Actions-Policies sind nicht lesbar (unerwartete Form oder ohne Admin-Anmeldung)."; exit 2; }
  policies="[]"
  for id in $ids; do
    [[ "$id" =~ ^[0-9]+$ ]] || { echo "Policy-ID nicht lesbar: ${id:0:40}"; exit 2; }
    policies="$(jq -c --argjson p "$(holen "actions/policies/$id")" '. + [$p]' <<< "$policies")"
  done
  code=0
  ausgabe="$(jq -c '{total_count: length, policies: .}' <<< "$policies" | "$selbst" --policies)" || code=$?
  echo "$ausgabe"
  [ "$code" -le "$rc" ] || rc="$code"

  # 3. Environments: Ref-Regeln, keine Prüfer außer an helfer-pr, Secret-Namen.
  umgebungen="$(holen environments)" || exit 2
  for env in signatur release pruefung helfer-pr; do
    e="$(jq -c --arg n "$env" '[.environments[]? | select(.name == $n)] | first // empty' <<< "$umgebungen" 2> /dev/null)" \
      || { echo "Environments nicht lesbar."; exit 2; }
    if [ -z "$e" ]; then
      befunde+=("Environment $env fehlt (docs/betrieb/environments.md).")
      continue
    fi
    pruefer="$(jq -r '[.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[]?] | length' <<< "$e")"
    warten="$(jq -r '[.protection_rules[]? | select(.type == "wait_timer" and (.wait_timer // 0) > 0)] | length' <<< "$e")"
    eigene="$(jq -r '(.deployment_branch_policy // {}) | .custom_branch_policies == true' <<< "$e")"
    case "$env" in
      helfer-pr)
        [ "$pruefer" -gt 0 ] || befunde+=("Environment helfer-pr hat keinen Pflichtprüfer: jeder PR mit Label testflight-helfer bekäme den API-Schlüssel ohne Freigabe.")
        [ "$(jq -r '.deployment_branch_policy == null' <<< "$e")" = true ] \
          || befunde+=("Environment helfer-pr ist auf Branches beschränkt: PR-Läufe (refs/pull/…) erreichten es nicht. Deployment branches and tags: No restriction.")
        ;;
      *)
        [ "$pruefer" = 0 ] || befunde+=("Environment $env hat Pflichtprüfer: Release, Stau-Wächter und Pflichtnummern warteten auf eine Freigabe. Entfernen.")
        [ "$warten" = 0 ] || befunde+=("Environment $env hat eine Wartezeit. Entfernen.")
        if [ "$eigene" != true ]; then
          befunde+=("Environment $env ohne eigene Ref-Regeln (Deployment branches and tags: Selected): jeder Branch erreichte es.")
        else
          ist="$(holen "environments/$env/deployment-branch-policies" | jq -r '[.branch_policies[]? | "\(.type // "branch"):\(.name)"] | sort | join(" ")')"
          if [ "$env" = signatur ]; then soll="tag:v*"; else soll="branch:alpha branch:beta branch:main"; fi
          [ "$ist" = "$soll" ] || befunde+=("Environment $env: Ref-Regeln „$ist“, erwartet „$soll“.")
        fi
        ;;
    esac
    namen=" $(holen "environments/$env/secrets?per_page=100" | jq -r '[.secrets[]?.name] | join(" ")') "
    for g in $(erwartete_geheimnisse "$env"); do
      case "$namen" in *" $g "*) ;; *) befunde+=("Environment $env: Secret $g fehlt.") ;; esac
    done
    for g in $ALLE_GEHEIMNISSE; do
      case " $(erwartete_geheimnisse "$env") " in *" $g "*) continue ;; esac
      case "$namen" in *" $g "*) befunde+=("Environment $env hält $g; das gehört nicht dorthin (Tabelle in docs/betrieb/environments.md).") ;; esac
    done
  done

  # 4. Kein Signier- oder Release-Geheimnis mehr als Repository-Secret.
  namen=" $(holen "actions/secrets?per_page=100" | jq -r '[.secrets[]?.name] | join(" ")') "
  for g in $ALLE_GEHEIMNISSE; do
    case "$namen" in *" $g "*) befunde+=("$g ist noch Repository-Secret: jeder Workflow auf jedem Branch liest es. Löschen (gh secret delete $g), es liegt im Environment.") ;; esac
  done

  if [ "${#befunde[@]}" -gt 0 ]; then
    printf '%s\n' "${befunde[@]}"
    [ "$rc" -ge 1 ] || rc=1
  else
    echo "Environments und Repository-Secrets in Ordnung."
  fi
  exit "$rc"
fi

PRUEF_APP="${PRUEF_APP_ID:-}"
if [ -z "$PRUEF_APP" ]; then
  echo "PRUEF_APP_ID fehlt: ohne die App-ID der Prüf-App lässt sich die Quelle der Pflichtnummern nicht prüfen. Die Repo-Variable PRUEF_APP_ID setzen (docs/betrieb/pruef-app.md)."
  exit 2
fi
if ! [[ "$PRUEF_APP" =~ ^[1-9][0-9]*$ ]]; then
  echo "PRUEF_APP_ID ist keine App-ID: '${PRUEF_APP:0:40}'. Die Repo-Variable auf die numerische ID der Prüf-App setzen (docs/betrieb/pruef-app.md)."
  exit 2
fi

antwort="$(cat)"
[ -n "$antwort" ] || { echo "Die Regeln von alpha sind nicht lesbar: leere Antwort"; exit 2; }
# Alle Regeln `required_status_checks` (mehrere Rulesets können für alpha gelten).
if ! regeln="$(jq -c 'if type != "array" then error("keine Liste") else . end
    | [.[] | select(.type == "required_status_checks")]' <<< "$antwort" 2> /dev/null)"; then
  echo "Die Regeln von alpha sind nicht lesbar: ${antwort:0:200}"
  exit 2
fi
# Je Pflicht-Check im Ruleset eine Zeile <context>\t<integration_id oder ->. Eine Regel in
# unerwarteter Form ist „nicht lesbar“ (Exit 2), nie ein Abbruch mit dem Exit von jq.
if ! eintraege="$(jq -r '.[] | .parameters.required_status_checks // []
    | if type != "array" then error("keine Liste") else .[] end
    | if type != "object" or (.context | type) != "string" then error("kein Eintrag") else . end
    | [.context, (.integration_id // "-" | tostring)] | @tsv' <<< "$regeln" 2> /dev/null)" \
  || ! strict="$(jq -r 'any(.[]; .parameters.strict_required_status_checks_policy == true)' <<< "$regeln" 2> /dev/null)"; then
  echo "Die Regeln von alpha sind nicht lesbar (unerwartete Form): ${antwort:0:200}"
  exit 2
fi

art_von() { # <name> → pflichtnummer | check | leer
  local p
  for p in "${PFLICHT[@]}"; do
    [ "${p%%|*}" = "$1" ] && { printf '%s' "${p##*|}"; return 0; }
  done
  return 0
}

befunde=()
gesehen=$'\n'
[ "$strict" != true ] \
  || befunde+=("„Require branches to be up to date before merging“ ist an: jeder PR müsste vor dem Merge auf dem Stand des Ziel-Branches sein, also nach jedem Merge neu prüfen (Kopf von migrationen.yml). Im Ruleset ausschalten.")
while IFS=$'\t' read -r name quelle; do
  [ -n "$name" ] || continue
  [ "$quelle" != - ] || quelle=""
  gesehen+="$name"$'\n'
  art="$(art_von "$name")"
  # Für die Meldung: „App <id>“ oder, ohne Quelle, der Name aus der Oberfläche.
  quelle_text="${quelle:+App $quelle}"
  quelle_text="${quelle_text:-„Any source“}"
  case "$art" in
    "")
      befunde+=("\`$name\` ist im Ruleset Pflicht, aber nicht vereinbart (läuft er im PR überhaupt?). Austragen oder in die Liste in scripts/ruleset-pruefen.sh aufnehmen.") ;;
    pflichtnummer)
      [ "$quelle" = "$PRUEF_APP" ] \
        || befunde+=("\`$name\` trägt im Ruleset die Quelle $quelle_text statt der Prüf-App $PRUEF_APP. Dann zählt auch ein Status oder Check-Run, den ein PR selbst setzt (ADR-0131), oder der Check der Prüf-App zählt nicht. Quelle auf die Prüf-App stellen.") ;;
    check)
      [ "$quelle" = "$GITHUB_ACTIONS_APP" ] \
        || befunde+=("\`$name\` trägt im Ruleset die Quelle $quelle_text statt GitHub Actions (App $GITHUB_ACTIONS_APP). Ohne Quelle zählt ein Status oder Check-Run jeder Quelle; mit einer fremden App zählt der Check-Run des Jobs nicht, und jeder PR hängt. Quelle auf „GitHub Actions“ stellen.") ;;
  esac
done <<< "$eintraege"

for p in "${PFLICHT[@]}"; do
  name="${p%%|*}"
  case "$gesehen" in
    *$'\n'"$name"$'\n'*) ;;
    *) befunde+=("\`$name\` fehlt im Ruleset als Pflicht-Check.") ;;
  esac
done

if [ "${#befunde[@]}" -eq 0 ]; then
  echo "Ruleset von alpha: Pflicht-Checks in Ordnung."
  exit 0
fi
printf '%s\n' "${befunde[@]}"
exit 1
