#!/usr/bin/env bash
# Selbsttest für scripts/ruleset-pruefen.sh (LLH-1895). Am 14.11.2026 bekam `Migrationsnummern` im
# Ruleset von `alpha` die Quelle „GitHub Actions“; der Status zählte nicht mehr, und alle grünen PRs
# hingen über Nacht. Das Skript ist die eine Stelle, die so etwas bemerkt. Es irrt in beide
# Richtungen still: übersieht es eine Abweichung, hängen wieder alle PRs; meldet es eine, die keine
# ist, mailt jeder Lauf grundlos.
#
# Gelesen wird die Antwort von `GET repos/{repo}/rules/branches/alpha`, hier als Attrappe.
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/ruleset-pruefen.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

[ -x "$SKRIPT_UNTER_TEST" ] || { echo "FEHLER: $SKRIPT_UNTER_TEST fehlt oder ist nicht ausführbar." >&2; exit 1; }

# Ein Eintrag der Pflichtliste im Ruleset: <context> [<integration_id>]
eintrag() {
  if [ -n "${2:-}" ]; then
    jq -cn --arg c "$1" --argjson i "$2" '{context: $c, integration_id: $i}'
  else
    jq -cn --arg c "$1" '{context: $c}'
  fi
}
# Eine Regel `required_status_checks` aus Einträgen; strict als erstes Argument.
regel() { # <strict> <eintrag>…
  local strict="$1"; shift
  printf '%s\n' "$@" | jq -cs --argjson s "$strict" '{type: "required_status_checks",
    ruleset_source_type: "Repository", ruleset_id: 17017911,
    parameters: {strict_required_status_checks_policy: $s, do_not_enforce_on_create: false,
      required_status_checks: .}}'
}
# Die Antwort der API: Regeln als Array, dazu eine fremde Regel wie im echten Ruleset.
antwort() { printf '%s\n' "$@" '{"type":"non_fast_forward","ruleset_id":17017911}' | jq -cs '.'; }

# Die App-ID der Prüf-App (LLH-2210b, ADR-0131); seit LLH-2368 Pflicht.
APP=4242424
# Der Stand seit der Umstellung am 03.12.2026: in Ordnung.
GUT_SCHNELL="$(eintrag Schnellprüfungen 15368)"
# Seit LLH-2033: das Server-Binary ohne Dev-Abhängigkeiten, ein Check wie `Schnellprüfungen`.
GUT_BINAER="$(eintrag Server-Binary 15368)"
GUT_MIGR="$(eintrag Migrationsnummern "$APP")"
GUT_ADR="$(eintrag ADR-Nummern "$APP")"

unset PRUEF_APP_ID
lauf() { # <json> — mit der Prüf-App-ID wie in ruleset.yml
  code=0
  printf '%s' "$1" | PRUEF_APP_ID="$APP" "$SKRIPT_UNTER_TEST" > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
lauf_mit_app() { # <app-id> <json>
  code=0
  printf '%s' "$2" | PRUEF_APP_ID="$1" "$SKRIPT_UNTER_TEST" > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
pruefe_code() { # <name> <erwartet>
  if [ "$code" = "$2" ]; then
    echo "  ok   $1 (Exit $code)"
  else
    echo "  FEHL $1 — Exit erwartet $2, gemessen $code" >&2
    sed 's/^/         /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  fi
}
enthaelt() { # <name> <text>
  if grep -qF -- "$2" "$ARBEIT/ausgabe"; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — '$2' fehlt in der Ausgabe:" >&2
    sed 's/^/         /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  fi
}
fehlt_text() { # <name> <text>
  if grep -qF -- "$2" "$ARBEIT/ausgabe"; then
    echo "  FEHL $1 — '$2' steht unerwartet in der Ausgabe:" >&2
    sed 's/^/         /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  else
    echo "  ok   $1"
  fi
}

echo "==> ruleset-pruefen: in Ordnung"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "Stand seit der Umstellung auf die Prüf-App" 0

echo "==> ruleset-pruefen: Check ohne Quelle (LLH-2402)"
# Ohne Quelle („Any source“) zählt ein Status oder Check-Run jeder Quelle. Verlangt ist genau
# GitHub Actions, wie bei `Server-Binary`. Vor PR-Code schützt das nicht: ein Status mit dem
# GITHUB_TOKEN zählt als GitHub Actions (`docs/betrieb/pruef-app.md`, „Grenzen“).
lauf "$(antwort "$(regel false "$(eintrag Schnellprüfungen)" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "Schnellprüfungen ohne Quelle ist rot" 1
enthaelt "nennt den Check ohne Quelle" "Schnellprüfungen"
enthaelt "nennt den Stand" "Any source"
enthaelt "nennt die Abhilfe" "Quelle auf „GitHub Actions“ stellen"
fehlt_text "nennt den richtigen Check nicht" "Server-Binary"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$(eintrag Server-Binary)" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "Server-Binary ohne Quelle ist rot" 1
enthaelt "nennt das Server-Binary ohne Quelle" "Server-Binary"
fehlt_text "nennt die Schnellprüfungen nicht" "Schnellprüfungen"

echo "==> ruleset-pruefen: der Fall vom 14.11. (falsche Quelle an einer Pflichtnummer)"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$(eintrag Migrationsnummern 15368)" "$GUT_ADR")")"
pruefe_code "GitHub Actions an Migrationsnummern ist rot" 1
enthaelt "nennt den Check" "Migrationsnummern"
enthaelt "nennt die Abhilfe" "Quelle auf die Prüf-App stellen"
fehlt_text "nennt die übrigen nicht" "ADR-Nummern"

echo "==> ruleset-pruefen: fremde App an einem Check"
lauf "$(antwort "$(regel false "$(eintrag Schnellprüfungen 99999)" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "fremde App an Schnellprüfungen ist rot" 1
enthaelt "nennt den Check" "Schnellprüfungen"
enthaelt "nennt die App" "99999"
enthaelt "nennt die Abhilfe" "Quelle auf „GitHub Actions“ stellen"
fehlt_text "bietet „Any source“ nicht mehr an" "Any source"
enthaelt "nennt die App genau einmal" "Quelle App 99999 statt"

echo "==> ruleset-pruefen: Liste weicht ab"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR")")"
pruefe_code "fehlende Pflicht ist rot" 1
enthaelt "nennt die fehlende" "ADR-Nummern"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "fehlendes Server-Binary ist rot (LLH-2033)" 1
enthaelt "nennt das fehlende Server-Binary" "Server-Binary"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR" "$(eintrag 'e2e 1/4' 15368)")")"
pruefe_code "überzählige alte Suite ist rot" 1
enthaelt "nennt die überzählige" "e2e 1/4"
lauf "$(antwort '{"type":"deletion","ruleset_id":1}')"
pruefe_code "ohne jede Pflicht ist rot" 1
enthaelt "nennt die erste als fehlend" "Schnellprüfungen"
enthaelt "nennt auch die letzte als fehlend" "ADR-Nummern"

# Seit LLH-1899 ist `Baut mit Ziel-Branch` abgeschafft: steht er noch im Ruleset, hinge jeder PR.
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR" "$(eintrag 'Baut mit Ziel-Branch')")")"
pruefe_code "abgeschaffter Check noch Pflicht ist rot" 1
enthaelt "nennt den abgeschafften Check" "Baut mit Ziel-Branch"

echo "==> ruleset-pruefen: up to date"
lauf "$(antwort "$(regel true "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR")")"
pruefe_code "strict ist rot" 1
enthaelt "nennt die Einstellung" "up to date"

echo "==> ruleset-pruefen: zwei Rulesets"
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR")" "$(regel false "$GUT_ADR")")"
pruefe_code "Pflichten aus zwei Rulesets ergeben zusammen die Liste" 0
lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR" "$GUT_ADR")" "$(regel false "$(eintrag ADR-Nummern 15368)")")"
pruefe_code "Quelle in einem zweiten Ruleset ist rot" 1
enthaelt "nennt den Status aus dem zweiten" "ADR-Nummern"

lauf "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$GUT_MIGR")" "$(regel true "$GUT_ADR")")"
pruefe_code "strict nur im zweiten Ruleset ist rot" 1
enthaelt "nennt die Einstellung aus dem zweiten" "up to date"

echo "==> ruleset-pruefen: nicht lesbar"
lauf 'kein json'
pruefe_code "kaputtes JSON" 2
lauf '{"message":"Not Found"}'
pruefe_code "Fehlerantwort statt Regeln" 2
lauf ''
pruefe_code "leere Antwort" 2
lauf '[{"type":"required_status_checks","parameters":{"required_status_checks":["Schnellprüfungen"]}}]'
pruefe_code "Pflicht-Checks in falscher Form" 2
lauf '[{"type":"required_status_checks","parameters":"kaputt"}]'
pruefe_code "Parameter in falscher Form" 2

echo "==> ruleset-pruefen: Pflichtnummern nur von der Prüf-App (LLH-2210b, ADR-0131)"
# Nach der Umstellung verlangt das Ruleset für beide Pflichtnummern die Prüf-App als Quelle. Fehlt
# die Quelle, zählte wieder jeder Status, auch einer, den ein PR selbst setzt (CI-04); steht dort
# GitHub Actions, zählte jeder Check-Run eines Workflows, auch eines aus dem PR.
PRUEF_MIGR="$GUT_MIGR"
PRUEF_ADR="$GUT_ADR"
lauf_mit_app "$APP" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")")"
pruefe_code "beide mit Prüf-App ist grün" 0
lauf_mit_app "$APP" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$(eintrag Migrationsnummern)" "$PRUEF_ADR")")"
pruefe_code "Migrationsnummern ohne Quelle ist rot" 1
enthaelt "nennt den Check ohne Quelle" "Migrationsnummern"
enthaelt "nennt die Prüf-App als Abhilfe" "$APP"
fehlt_text "nennt den richtigen nicht" "ADR-Nummern"
lauf_mit_app "$APP" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$(eintrag ADR-Nummern 15368)")")"
pruefe_code "ADR-Nummern mit GitHub Actions ist rot" 1
enthaelt "nennt die falsche Quelle" "Quelle App 15368 statt"
lauf_mit_app "$APP" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$(eintrag ADR-Nummern 99999)")")"
pruefe_code "ADR-Nummern mit fremder App ist rot" 1
lauf_mit_app "$APP" "$(antwort "$(regel false "$(eintrag Schnellprüfungen "$APP")" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")")"
pruefe_code "die Prüf-App an Schnellprüfungen ist rot (dort GitHub Actions)" 1
lauf_mit_app "$APP" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR")" "$(regel false "$(eintrag ADR-Nummern)")")"
pruefe_code "ohne Quelle in einem zweiten Ruleset ist rot" 1
# Kein Übergang mehr (LLH-2368): ohne PRUEF_APP_ID ist nichts zu prüfen, der Wächter ist rot, auch
# wenn das Ruleset stimmt oder (alter Maßstab) ohne Quelle steht.
lauf_mit_app "" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")")"
pruefe_code "Variable leer ist nicht lesbar, auch bei richtigem Ruleset" 2
enthaelt "nennt die Variable" "PRUEF_APP_ID"
lauf_mit_app "" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$(eintrag Migrationsnummern)" "$(eintrag ADR-Nummern)")")"
pruefe_code "Variable leer, Ruleset ohne Quelle (alter Maßstab) ist nicht lesbar" 2
code=0
printf '%s' "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")")" \
  | "$SKRIPT_UNTER_TEST" > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe_code "Variable gar nicht gesetzt ist nicht lesbar" 2
lauf_mit_app "abc" "$(antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")")"
pruefe_code "PRUEF_APP_ID keine Zahl ist nicht lesbar" 2
enthaelt "nennt die kaputte Variable" "PRUEF_APP_ID"

echo "==> ruleset-pruefen: Liste"
code=0
"$SKRIPT_UNTER_TEST" --liste > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe_code "--liste" 0
enthaelt "Liste trägt Migrationsnummern als Pflichtnummer" "$(printf 'Migrationsnummern\tpflichtnummer')"
enthaelt "Liste trägt ADR-Nummern als Pflichtnummer" "$(printf 'ADR-Nummern\tpflichtnummer')"
enthaelt "Liste trägt Schnellprüfungen als Check" "$(printf 'Schnellprüfungen\tcheck')"
enthaelt "Liste trägt Server-Binary als Check" "$(printf 'Server-Binary\tcheck')"
[ "$(wc -l < "$ARBEIT/ausgabe" | tr -d ' ')" = 4 ] && echo "  ok   genau vier Pflicht-Checks" \
  || { echo "  FEHL Liste hat nicht genau vier Einträge" >&2; fehler=$((fehler + 1)); }

echo "==> ruleset-pruefen: Actions-Policy für pull_request_target (LLH-2368)"
# Seit 02.12.2026 sperrt GitHub `pull_request_target` in öffentlichen Repositories, solange keine
# Actions-Policy es erlaubt; `pflichtnummern.yml` endete dann mit `startup_failure`. Erlaubt sein
# darf es nur für diese eine Datei. Die Form folgt `GET repos/{repo}/actions/policies` (Policy 20433).
POLICIES_GUT='{"total_count":1,"policies":[{"id":20433,"name":"pull_request_target nur für Pflichtnummern","target":"actions","source_type":"Repository","enforcement":"active","conditions":{"workflow_path":{"include":[".github/workflows/pflichtnummern.yml"],"exclude":[]}},"rules":[{"type":"restrict_action_events","parameters":{"allowed_events":["pull_request_target"]}}]}]}'
lauf_policies() { # <json>
  code=0
  printf '%s' "$1" | "$SKRIPT_UNTER_TEST" --policies > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
policy() { jq -c "$1" <<< "$POLICIES_GUT"; }
lauf_policies "$POLICIES_GUT"
pruefe_code "Policy 20433 wie eingerichtet" 0
lauf_policies "$(policy '.policies[0].rules[0].parameters.allowed_events += ["push", "workflow_dispatch"]')"
pruefe_code "weitere Ereignisse für dieselbe Datei sind in Ordnung" 0
lauf_policies "$(policy '.policies += [{id: 7, name: "andere", enforcement: "active", rules: [{type: "restrict_action_events", parameters: {allowed_events: ["push"]}}]}]')"
pruefe_code "eine andere Policy ohne pull_request_target stört nicht" 0
lauf_policies '{"total_count":0,"policies":[]}'
pruefe_code "ohne Policy ist rot (der Fall vom 02.12.)" 1
enthaelt "nennt startup_failure" "startup_failure"
enthaelt "nennt das Runbook" "docs/betrieb/pruef-app.md"
lauf_policies "$(policy '.policies[0].enforcement = "evaluate"')"
pruefe_code "nur im Modus evaluate ist rot" 1
lauf_policies "$(policy '.policies[0].enforcement = "disabled"')"
pruefe_code "abgeschaltet ist rot" 1
lauf_policies "$(policy '.policies[0].rules[0].parameters.allowed_events = ["pull_request"]')"
pruefe_code "ohne pull_request_target ist rot" 1
lauf_policies "$(policy '.policies[0].rules[0].type = "restrict_actions_actors"')"
pruefe_code "nur eine Regel für Akteure ist rot" 1
lauf_policies "$(policy '.policies[0].conditions.workflow_path.include = ["~ALL"]')"
pruefe_code "für alle Workflows ist rot" 1
enthaelt "nennt ~ALL" "~ALL"
fehlt_text "meldet nicht zusätzlich die fehlende Policy" "Keine aktive"
lauf_policies "$(policy '.policies[0].conditions.workflow_path.include += [".github/workflows/pr.yml"]')"
pruefe_code "für eine zweite Datei ist rot" 1
enthaelt "nennt die zweite Datei" "pr.yml"
lauf_policies "$(policy 'del(.policies[0].conditions)')"
pruefe_code "ohne workflow_path (alle Workflows) ist rot" 1
lauf_policies "$(policy '.policies += [.policies[0] | .id = 8 | .name = "breit" | .conditions.workflow_path.include = [".github/workflows/*.yml"]]')"
pruefe_code "eine zweite, breite Policy neben der richtigen ist rot" 1
enthaelt "nennt die breite Policy" "breit"
lauf_policies 'kein json'
pruefe_code "kaputtes JSON" 2
lauf_policies '{"message":"Must have admin rights to Repository."}'
pruefe_code "Fehlerantwort ohne Admin-Recht" 2
lauf_policies ''
pruefe_code "leere Antwort" 2
# Die Liste `GET …/actions/policies` liefert `conditions` und `rules` als null (04.12.2026). Daraus
# darf weder „fehlt“ (Exit 1, der Fehlalarm aus LLH-2452) noch „in Ordnung“ werden.
POLICIES_LISTE="$(policy '.policies[0].conditions = null | .policies[0].rules = null')"
lauf_policies "$POLICIES_LISTE"
pruefe_code "Listenantwort ohne conditions/rules ist nicht lesbar, nicht „fehlt“ (LLH-2452)" 2
enthaelt "nennt die Detailantwort" "Detailantwort"
fehlt_text "meldet nicht die fehlende Policy" "Keine aktive"
lauf_policies "$(policy '.policies[0].rules = null | .policies[0].enforcement = "disabled"')"
pruefe_code "abgeschaltete Policy ohne rules stört nicht, die aktive fehlt" 1

echo "==> ruleset-pruefen: pflichtnummern.yml startet (LLH-2368)"
lauf_pflichtlauf() { # <json>
  code=0
  printf '%s' "$1" | "$SKRIPT_UNTER_TEST" --pflichtlauf > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
laeufe() { # <status>:<ergebnis>:<zeit> …
  printf '%s\n' "$@" | jq -R 'split(":") | {status: .[0], conclusion: (.[1] | if . == "" then null else . end),
    created_at: (.[2] + ":00:00Z"), html_url: "https://example.invalid/runs/1"}' | jq -cs '{total_count: length, workflow_runs: .}'
}
lauf_pflichtlauf "$(laeufe completed:success:2026-12-03T08 completed:startup_failure:2026-12-03T07)"
pruefe_code "jüngster Lauf grün" 0
lauf_pflichtlauf "$(laeufe completed:failure:2026-12-03T08)"
pruefe_code "jüngster Lauf rot (Nummer verletzt) ist kein Startfehler" 0
lauf_pflichtlauf "$(laeufe completed:startup_failure:2026-12-03T07 completed:success:2026-12-01T10)"
pruefe_code "jüngster Lauf startup_failure (der 02.12.) ist rot" 1
enthaelt "nennt die Policy als Ursache" "Actions-Policy"
lauf_pflichtlauf "$(laeufe completed:success:2026-12-01T10 completed:startup_failure:2026-12-03T07)"
pruefe_code "nach Zeit sortiert, nicht nach Reihenfolge der Antwort" 1
lauf_pflichtlauf "$(laeufe in_progress::2026-12-03T09 completed:startup_failure:2026-12-03T07)"
pruefe_code "ein laufender Lauf zählt nicht" 1
lauf_pflichtlauf '{"total_count":0,"workflow_runs":[]}'
pruefe_code "noch kein Lauf ist in Ordnung" 0
lauf_pflichtlauf '{"message":"Not Found"}'
pruefe_code "Fehlerantwort ist nicht lesbar" 2
lauf_pflichtlauf ''
pruefe_code "leere Antwort ist nicht lesbar" 2

echo "==> ruleset-pruefen: Tag-Ruleset (LLH-2211, ADR-0132)"
# Ein Tag ohne Schutz kann jeder mit Push-Recht anlegen, umsetzen oder löschen: ein `v*`-Tag würde
# signiert (die Tag-Herkunft prüft nur den Kanal), ein Tag `origin/alpha` lenkte Prüfbasen um. Das
# Ruleset erfasst alle Tags (`~ALL`), ausgenommen nur die Kanal-Releases, die `GITHUB_TOKEN` beim
# ersten Release eines Kanals anlegt.
APP_RELEASE=1018751
# Ein Ruleset wie aus GET repos/{repo}/rulesets/{id}:
# <ziel> <durchsetzung> <include-json> <exclude-json> <regeln> [<bypass-json>]
ruleset() {
  jq -cn --arg t "$1" --arg e "$2" --argjson inc "$3" --argjson exc "$4" --arg r "$5" --argjson b "${6:-null}" '
    {id: 4711, name: "Tags", target: $t, enforcement: $e,
     conditions: {ref_name: {include: $inc, exclude: $exc}},
     rules: ($r | split(" ") | map(select(. != "") | {type: .}))}
    + (if $b == null then {} else {bypass_actors: $b} end)'
}
KANAELE='["refs/tags/desktop-alpha","refs/tags/desktop-beta","refs/tags/android-alpha","refs/tags/android-beta","refs/tags/android-stabil","refs/tags/android-helfer-alpha","refs/tags/android-helfer-beta","refs/tags/android-helfer-stabil"]'
BYPASS_GUT="[{\"actor_id\":$APP_RELEASE,\"actor_type\":\"Integration\",\"bypass_mode\":\"always\"},{\"actor_id\":5,\"actor_type\":\"RepositoryRole\",\"bypass_mode\":\"always\"}]"
TAG_GUT="$(ruleset tag active '["~ALL"]' "$KANAELE" "creation update deletion")"
ZWEIG="$(ruleset branch active '["~DEFAULT_BRANCH"]' '[]' "deletion non_fast_forward")"
lauf_tags() { # <json>
  code=0
  printf '%s' "$1" | "$SKRIPT_UNTER_TEST" --tags > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
lauf_tags "[$ZWEIG,$TAG_GUT]"
pruefe_code "Tag-Ruleset für alle Tags, Kanäle ausgenommen" 0
lauf_tags "[$(ruleset tag active '["~ALL"]' '[]' "deletion creation update non_fast_forward")]"
pruefe_code "ohne Ausnahmen und mit weiterer Regel" 0
lauf_tags "[$ZWEIG]"
pruefe_code "kein Tag-Ruleset ist rot" 1
enthaelt "nennt das fehlende Tag-Ruleset" "Tag-Ruleset"
lauf_tags "[]"
pruefe_code "gar kein Ruleset ist rot" 1
lauf_tags "[$(ruleset tag disabled '["~ALL"]' '[]' "creation update deletion")]"
pruefe_code "abgeschaltetes Tag-Ruleset ist rot" 1
enthaelt "nennt die Durchsetzung" "active"
lauf_tags "[$(ruleset tag evaluate '["~ALL"]' '[]' "creation update deletion")]"
pruefe_code "nur ausgewertetes Tag-Ruleset ist rot" 1
lauf_tags "[$(ruleset tag active '["refs/tags/v*"]' '[]' "creation update deletion")]"
pruefe_code "nur v* (wie im Entwurf) ist rot: ein Tag origin/alpha bliebe frei" 1
enthaelt "nennt ~ALL" "~ALL"
lauf_tags "[$(ruleset tag active '["~ALL"]' '["refs/tags/origin/*"]' "creation update deletion")]"
pruefe_code "fremde Ausnahme ist rot" 1
enthaelt "nennt die fremde Ausnahme" "refs/tags/origin/*"
for fehlend in creation update deletion; do
  regeln="$(tr ' ' '\n' <<< "creation update deletion" | grep -vx "$fehlend" | tr '\n' ' ')"
  lauf_tags "[$(ruleset tag active '["~ALL"]' '[]' "$regeln")]"
  pruefe_code "ohne Regel $fehlend ist rot" 1
  enthaelt "nennt die fehlende Regel $fehlend" "$fehlend"
done
lauf_tags '{"message":"Not Found"}'
pruefe_code "Fehlerantwort statt Liste" 2
lauf_tags 'kein json'
pruefe_code "kaputtes JSON" 2
lauf_tags ''
pruefe_code "leere Antwort" 2
lauf_tags '[{"target":"tag","enforcement":"active","conditions":"kaputt","rules":[]}]'
pruefe_code "Bedingung in falscher Form" 2

echo "==> ruleset-pruefen: kein Branch mit Tag-Namen (Review R2 von LLH-2211)"
# `actions/checkout` mit `ref: <tag>` nähme einen Branch gleichen Namens vor dem Tag. Ein aktives
# Branch-Ruleset über `refs/heads/v*` mit der Regel creation verhindert so einen Branch.
ZWEIG_V="$(ruleset branch active '["refs/heads/v*"]' '[]' "creation" | jq -c '.id = 4712 | .name = "Keine Branches v*"')"
lauf_zweige() { # <json>
  code=0
  printf '%s' "$1" | "$SKRIPT_UNTER_TEST" --tag-zweige > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
lauf_zweige "[$ZWEIG,$TAG_GUT,$ZWEIG_V]"
pruefe_code "Branch-Ruleset über refs/heads/v* mit creation" 0
lauf_zweige "[$(ruleset branch active '["~ALL"]' '[]' "deletion creation")]"
pruefe_code "auch über alle Branches (~ALL) in Ordnung" 0
lauf_zweige "[$ZWEIG,$TAG_GUT]"
pruefe_code "ohne Branch-Ruleset für v* ist rot" 1
enthaelt "nennt refs/heads/v*" "refs/heads/v*"
lauf_zweige "[$(ruleset tag active '["refs/heads/v*"]' '[]' "creation")]"
pruefe_code "ein Tag-Ruleset zählt nicht als Branch-Ruleset" 1
lauf_zweige "[$(ruleset branch disabled '["refs/heads/v*"]' '[]' "creation")]"
pruefe_code "abgeschaltetes Branch-Ruleset ist rot" 1
enthaelt "nennt die Durchsetzung" "active"
lauf_zweige "[$(ruleset branch active '["refs/heads/v*"]' '[]' "deletion update")]"
pruefe_code "ohne Regel creation ist rot" 1
enthaelt "nennt creation" "creation"
lauf_zweige "[$(ruleset branch active '["refs/heads/v*"]' '["refs/heads/v1*"]' "creation")]"
pruefe_code "mit Ausnahme ist rot" 1
enthaelt "nennt die Ausnahme" "refs/heads/v1*"
lauf_zweige "[$(ruleset branch active '["refs/heads/v1*"]' '[]' "creation")]"
pruefe_code "nur ein Teil von v* ist rot" 1
lauf_zweige '{"message":"Not Found"}'
pruefe_code "Zweige: Fehlerantwort statt Liste" 2
lauf_zweige ''
pruefe_code "Zweige: leere Antwort" 2

echo "==> ruleset-pruefen: --voll (Rubens Anmeldung, Attrappe von gh)"
# Bypass-Liste, Environments und Secret-Namen liest nur ein Admin; `--voll` holt alles mit `gh api`.
# Die Attrappe beantwortet jeden Pfad aus einer Datei; fehlt sie, antwortet sie wie gh mit 404.
ATTRAPPE="$ARBEIT/gh-attrappe"
mkdir -p "$ATTRAPPE/bin"
cat > "$ATTRAPPE/bin/gh" << 'GH'
#!/usr/bin/env bash
[ "$1" = api ] || { echo "gh-Attrappe: nur api" >&2; exit 1; }
shift
pfad="" jq_ausdruck=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --jq) jq_ausdruck="$2"; shift 2 ;;
    --paginate) shift ;;
    *) pfad="$1"; shift ;;
  esac
done
datei="$GH_ANTWORTEN/$(printf '%s' "$pfad" | tr '/{}?&=' '______').json"
[ -f "$datei" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
if [ -n "$jq_ausdruck" ]; then jq -r "$jq_ausdruck" "$datei"; else cat "$datei"; fi
GH
chmod +x "$ATTRAPPE/bin/gh"
R='repos__owner___repo_'
A="$ARBEIT/antworten"
geheimnisse() { printf '%s\n' "$@" | jq -R . | jq -cs '{total_count: length, secrets: map({name: .})}'; }
antworten_gut() {
  mkdir -p "$A"
  find "$A" -type f -delete
  antwort "$(regel false "$GUT_SCHNELL" "$GUT_BINAER" "$PRUEF_MIGR" "$PRUEF_ADR")" > "$A/${R}_rules_branches_alpha.json"
  echo "{\"name\":\"PRUEF_APP_ID\",\"value\":\"$APP\"}" > "$A/${R}_actions_variables_PRUEF_APP_ID.json"
  echo '[{"id":17017911,"target":"branch"},{"id":4711,"target":"tag"},{"id":4712,"target":"branch"}]' > "$A/${R}_rulesets.json"
  echo "$ZWEIG" | jq -c '.id = 17017911' > "$A/${R}_rulesets_17017911.json"
  ruleset tag active '["~ALL"]' "$KANAELE" "creation update deletion" "$BYPASS_GUT" > "$A/${R}_rulesets_4711.json"
  echo "$ZWEIG_V" | jq -c --argjson b "$BYPASS_GUT" '.bypass_actors = $b' > "$A/${R}_rulesets_4712.json"
  jq -n '{environments: [
      {name: "signatur", protection_rules: [{type: "branch_policy"}], deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}},
      {name: "release", protection_rules: [{type: "branch_policy"}], deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}},
      {name: "pruefung", protection_rules: [{type: "branch_policy"}], deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}},
      {name: "helfer-pr", protection_rules: [{type: "required_reviewers", reviewers: [{type: "User", reviewer: {login: "rubenvitt"}}]}], deployment_branch_policy: null},
      {name: "alpha", protection_rules: [], deployment_branch_policy: null}]}' > "$A/${R}_environments.json"
  echo '{"branch_policies":[{"name":"v*","type":"tag"}]}' > "$A/${R}_environments_signatur_deployment-branch-policies.json"
  for e in release pruefung; do
    echo '{"branch_policies":[{"name":"main","type":"branch"},{"name":"alpha","type":"branch"},{"name":"beta","type":"branch"}]}' \
      > "$A/${R}_environments_${e}_deployment-branch-policies.json"
  done
  geheimnisse TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD \
    APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_P8 ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS \
    ANDROID_KEY_PASSWORD APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8 \
    > "$A/${R}_environments_signatur_secrets_per_page_100.json"
  geheimnisse RELEASE_APP_PRIVATE_KEY > "$A/${R}_environments_release_secrets_per_page_100.json"
  geheimnisse PRUEF_APP_PRIVATE_KEY > "$A/${R}_environments_pruefung_secrets_per_page_100.json"
  geheimnisse APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8 \
    > "$A/${R}_environments_helfer-pr_secrets_per_page_100.json"
  geheimnisse CODECOV_TOKEN ZUNDER_EINGANG_TOKEN > "$A/${R}_actions_secrets_per_page_100.json"
  # Wie GitHub: die Liste ohne conditions/rules, die Policy selbst nur in der Detailantwort.
  echo "$POLICIES_LISTE" > "$A/${R}_actions_policies_per_page_100.json"
  jq -c '.policies[0]' <<< "$POLICIES_GUT" > "$A/${R}_actions_policies_20433.json"
}
aendere() { # <datei ohne Präfix> <jq-Programm>
  jq -c "$2" "$A/${R}_$1.json" > "$A/neu.tmp"
  mv "$A/neu.tmp" "$A/${R}_$1.json"
}
lauf_voll() {
  code=0
  (unset PRUEF_APP_ID; PATH="$ATTRAPPE/bin:$PATH" GH_ANTWORTEN="$A" "$SKRIPT_UNTER_TEST" --voll < /dev/null) > "$ARBEIT/ausgabe" 2>&1 || code=$?
}
antworten_gut
lauf_voll
pruefe_code "--voll: alles wie im Runbook" 0
enthaelt "--voll: liest die Prüf-App-ID aus der Repo-Variable" "Pflicht-Checks in Ordnung"

# Je Zeile: Antwort (ohne Präfix) % jq-Programm % erwarteter Text in der Meldung.
while IFS='%' read -r datei programm text; do
  antworten_gut
  aendere "$datei" "$programm"
  lauf_voll
  pruefe_code "--voll: $text ($datei)" 1
  enthaelt "--voll nennt $text ($datei)" "$text"
done << 'FAELLE'
actions_secrets_per_page_100%.secrets += [{name: "ANDROID_KEY_PASSWORD"}]%ANDROID_KEY_PASSWORD
actions_secrets_per_page_100%.secrets += [{name: "RELEASE_APP_PRIVATE_KEY"}]%RELEASE_APP_PRIVATE_KEY
actions_secrets_per_page_100%.secrets += [{name: "PRUEF_APP_PRIVATE_KEY"}]%PRUEF_APP_PRIVATE_KEY
rulesets_4711%.bypass_actors += [{actor_id: 15368, actor_type: "Integration", bypass_mode: "always"}]%15368
rulesets_4711%.bypass_actors += [{actor_id: 1, actor_type: "DeployKey", bypass_mode: "always"}]%DeployKey
rulesets_4711%del(.bypass_actors[] | select(.actor_type == "Integration"))%1018751
rulesets_4711%.bypass_actors[0].bypass_mode = "pull_request"%pull_request
rulesets_4711%.conditions.ref_name.include = ["refs/tags/v*"]%~ALL
rulesets_4712%.rules = [{type: "deletion"}]%creation
rulesets_4712%.enforcement = "disabled"%refs/heads/v*
rulesets_4712%.bypass_actors += [{actor_id: 1, actor_type: "DeployKey", bypass_mode: "always"}]%DeployKey
rulesets_4712%.bypass_actors[1].bypass_mode = "pull_request"%pull_request
rulesets%map(select(.id != 4712))%refs/heads/v*
environments%.environments |= map(select(.name != "signatur"))%signatur
environments%.environments |= map(if .name == "signatur" then .deployment_branch_policy = null else . end)%signatur
environments%.environments |= map(if .name == "release" then .protection_rules += [{type: "required_reviewers", reviewers: [{}]}] else . end)%release
environments%.environments |= map(if .name == "pruefung" then .protection_rules += [{type: "wait_timer", wait_timer: 5}] else . end)%pruefung
environments%.environments |= map(if .name == "helfer-pr" then .protection_rules = [] else . end)%helfer-pr
environments%.environments |= map(if .name == "helfer-pr" then .deployment_branch_policy = {protected_branches: true, custom_branch_policies: false} else . end)%helfer-pr
environments_signatur_deployment-branch-policies%.branch_policies += [{name: "alpha", type: "branch"}]%signatur
environments_release_deployment-branch-policies%.branch_policies |= map(select(.name != "main"))%release
environments_pruefung_deployment-branch-policies%.branch_policies += [{name: "*", type: "branch"}]%pruefung
environments_signatur_secrets_per_page_100%.secrets |= map(select(.name != "APPLE_API_KEY_P8"))%APPLE_API_KEY_P8
environments_release_secrets_per_page_100%.secrets = []%RELEASE_APP_PRIVATE_KEY
environments_helfer-pr_secrets_per_page_100%.secrets += [{name: "ANDROID_KEYSTORE_BASE64"}]%ANDROID_KEYSTORE_BASE64
rules_branches_alpha%map(if .type == "required_status_checks" then .parameters.required_status_checks[2].integration_id = 15368 else . end)%Migrationsnummern
actions_policies_per_page_100%.policies = []%pull_request_target
actions_policies_20433%.conditions.workflow_path.include = ["~ALL"]%~ALL
actions_policies_20433%.rules[0].parameters.allowed_events = ["pull_request"]%Keine aktive
FAELLE

antworten_gut
find "$A" -name "${R}_environments.json" -delete
lauf_voll
pruefe_code "--voll: Environments nicht lesbar" 2
# Ohne Repo-Variable PRUEF_APP_ID ist die Quelle nicht prüfbar (seit LLH-2368 kein alter Maßstab).
antworten_gut
find "$A" -name "${R}_actions_variables_PRUEF_APP_ID.json" -delete
aendere rules_branches_alpha 'map(if .type == "required_status_checks" then .parameters.required_status_checks |= map(if .context == "Migrationsnummern" or .context == "ADR-Nummern" then del(.integration_id) else . end) else . end)'
lauf_voll
pruefe_code "--voll: ohne Variable PRUEF_APP_ID nicht lesbar" 2
enthaelt "--voll: nennt die fehlende Variable" "PRUEF_APP_ID fehlt"
# Die Policies liest nur ein Admin; ohne Anmeldung als Admin ist das „nicht lesbar“, nicht grün.
antworten_gut
find "$A" -name "${R}_actions_policies_per_page_100.json" -delete
lauf_voll
pruefe_code "--voll: Actions-Policies nicht lesbar" 2
# Die Liste ist lesbar, die Detailantwort einer Policy nicht: ebenfalls nicht lesbar, nicht grün.
antworten_gut
find "$A" -name "${R}_actions_policies_20433.json" -delete
lauf_voll
pruefe_code "--voll: Detailantwort einer Policy nicht lesbar" 2
fehlt_text "--voll: ohne Detailantwort kein „fehlt“" "Keine aktive"
# Eine zweite Policy, die pull_request_target für alle Workflows erlaubt, steht nur in ihrer
# Detailantwort; --voll muss sie dort finden.
antworten_gut
aendere actions_policies_per_page_100 '.policies += [{id: 8, name: "breit", enforcement: "active", conditions: null, rules: null}] | .total_count = 2'
jq -c '.policies[0] | .id = 8 | .name = "breit" | del(.conditions)' <<< "$POLICIES_GUT" > "$A/${R}_actions_policies_8.json"
lauf_voll
pruefe_code "--voll: zweite, breite Policy aus der Detailantwort ist rot" 1
enthaelt "--voll: nennt die breite Policy" "breit"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest ruleset-pruefen." >&2
  exit 1
fi
echo "==> OK: Selbsttest ruleset-pruefen."
