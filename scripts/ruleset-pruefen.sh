#!/usr/bin/env bash
# Prüft die Pflicht-Checks im Ruleset von `alpha` (LLH-1895, Regel: `scripts/AGENTS.md`,
# „Leichte PR-Prüfung“).
#
#   gh api repos/<repo>/rules/branches/alpha | PRUEF_APP_ID=<id> scripts/ruleset-pruefen.sh
#   scripts/ruleset-pruefen.sh --liste      die Pflichtliste, je Zeile <name>\t<art>
#
# Exit 0: in Ordnung. Exit 1: Abweichung, je Zeile eine. Exit 2: Antwort (oder PRUEF_APP_ID) nicht
# lesbar.
#
# Umgebung: PRUEF_APP_ID, die App-ID der Prüf-App (LLH-2210b, ADR-0131; Repo-Variable gleichen
# Namens, `ruleset.yml` und `stau-waechter.yml` reichen sie durch). Gesetzt, müssen
# `Migrationsnummern` und `ADR-Nummern` im Ruleset genau diese Quelle tragen: dann zählt nur ein
# Check-Run der Prüf-App aus `pflichtnummern.yml`, kein Status und kein Check-Run, den ein PR mit
# eigenem Workflow setzt (CI-04). Leer gilt der alte Maßstab (ohne Quelle), bis zur Umstellung
# (`docs/betrieb/pruef-app.md`); die Variable wird mit der Quelle im Ruleset zusammen gesetzt.
#
# WARUM: Am 14.11.2026 bekam `Migrationsnummern` beim Bearbeiten des Rulesets die Quelle „GitHub
# Actions“. Ein Commit-Status, den die CI über die Status-API setzt, zählt dann nicht mehr; alle
# grünen PRs standen über Nacht auf `blocked`, ohne dass ein Check rot war.
#
# Die Antwort kommt über stdin, nicht aus einem eigenen API-Aufruf: so reicht der Stau-Wächter
# seine Attrappe durch, und der Selbsttest (`ruleset-pruefen.test.sh`) läuft ohne Netz.
set -euo pipefail

# ── DIE PFLICHTLISTE, die einzige Stelle im Repository ───────────────────────────────────────
# <name>|<art>. Art `pflichtnummer` (LLH-2210b): mit PRUEF_APP_ID Check-Run der Prüf-App
# (`pflichtnummern.yml`), MUSS im Ruleset genau diese Quelle tragen; ohne (Übergang) Commit-Status
# über die Status-API (`migrationen.yml`), MUSS ohne Quelle stehen. Art `check`: Check-Run eines
# Jobs (Token von GitHub Actions); ohne Quelle oder mit GitHub Actions. Diese laufen bewusst mit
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

PRUEF_APP="${PRUEF_APP_ID:-}"
if [ -n "$PRUEF_APP" ] && ! [[ "$PRUEF_APP" =~ ^[1-9][0-9]*$ ]]; then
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

art_von() { # <name> → status | check | leer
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
  case "$art" in
    "")
      befunde+=("\`$name\` ist im Ruleset Pflicht, aber nicht vereinbart (läuft er im PR überhaupt?). Austragen oder in die Liste in scripts/ruleset-pruefen.sh aufnehmen.") ;;
    pflichtnummer)
      if [ -n "$PRUEF_APP" ]; then
        [ "$quelle" = "$PRUEF_APP" ] \
          || befunde+=("\`$name\` trägt im Ruleset die Quelle ${quelle:+App $quelle}${quelle:-„Any source“} statt der Prüf-App $PRUEF_APP. Dann zählt auch ein Status oder Check-Run, den ein PR selbst setzt (ADR-0131). Quelle auf die Prüf-App stellen.")
      else
        [ -z "$quelle" ] || befunde+=("\`$name\` trägt im Ruleset die Quelle App $quelle. Der Commit-Status zählt dann nicht, und kein PR mergt. Quelle auf „Any source“ stellen. Ist das Ruleset schon auf die Prüf-App umgestellt, fehlt die Repo-Variable PRUEF_APP_ID (docs/betrieb/pruef-app.md).")
      fi ;;
    check)
      [ -z "$quelle" ] || [ "$quelle" = "$GITHUB_ACTIONS_APP" ] \
        || befunde+=("\`$name\` trägt im Ruleset die Quelle App $quelle statt GitHub Actions. Quelle auf „Any source“ oder „GitHub Actions“ stellen.") ;;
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
