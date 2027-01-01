#!/usr/bin/env bash
# Selbsttest für die Form der leichten PR-Prüfung (LLH-1889, LLH-1896; ADR „Ein Workflow je
# Ereignis“): was ein PR prüft, was nur auf einem Kanal-Branch läuft, wann ein Kanal-Lauf abbricht
# und dass der Release dabei nie abbricht, entscheidet allein die Form der Workflows. Ein Fehler
# fiele erst am ersten ungeprüft gemergten PR oder am ersten Tag ohne Release auf. Regeln:
# `scripts/AGENTS.md`, „Leichte PR-Prüfung“.
#
#   scripts/ci-stufen.test.sh [<workflow-ordner>]   (Vorgabe: .github/workflows des Repositories)
#
# Gelesen wird ohne YAML-Parser (keiner ist überall da, wo das Gate läuft): ein Job ist der Block
# ab `  <id>:` unter `jobs:` bis zum nächsten Job, sein `if` die Zeile `    if:` samt tiefer
# eingerückten Folgezeilen.

set -euo pipefail

SKRIPTE="$(cd "$(dirname "$0")" && pwd)"
WF="${1:-$SKRIPTE/../.github/workflows}"
CI="$WF/ci.yml"
PR="$WF/pr.yml"
SUITEN="$WF/suiten.yml"
E2E="$WF/e2e.yml"
MIG="$WF/migrationen.yml"
MIGK="$WF/migrationen-kanal.yml"
NACH="$WF/nach-dem-merge.yml"
COV="$WF/coverage.yml"
PFLICHT="$WF/pflichtnummern.yml"
STAU="$WF/stau-waechter.yml"
RULESET="$WF/ruleset.yml"
IOS="$WF/ios-pruefung.yml"
IOSREL="$WF/ios.yml"
IOSHELFER="$WF/ios-helfer.yml"
ANDROIDHELFER="$WF/android-helfer.yml"
ANDROID="$WF/android-pruefung.yml"
ANDROIDALPHA="$WF/android-pruefung-alpha.yml"
ANDROIDREL="$WF/android.yml"
ART="$WF/artefakte.yml"
DESKTOPREL="$WF/desktop.yml"
DEPLOY="$WF/deployment.yml"
fehler=0

ok() { echo "  ok   $1"; }
fehl() { echo "  FEHL $1" >&2; fehler=$((fehler + 1)); }
pruefe() { # <name> <bedingung …>
  local name="$1"; shift
  if "$@"; then ok "$name"; else fehl "$name"; fi
}

for datei in "$CI" "$PR" "$SUITEN" "$E2E" "$MIG" "$MIGK" "$NACH" "$COV" "$PFLICHT" "$STAU" "$RULESET" "$IOS" "$IOSREL" "$IOSHELFER" "$ANDROID" "$ANDROIDALPHA" "$ANDROIDREL" "$ART" "$DESKTOPREL" "$DEPLOY"; do
  [ -f "$datei" ] || { echo "FEHLER: $datei fehlt." >&2; fehler=$((fehler + 1)); }
done
[ "$fehler" = 0 ] || { echo "==> FEHLER: $fehler Datei(en) fehlen im Selbsttest ci-stufen." >&2; exit 1; }

# Block eines Jobs (ohne die Kopfzeile `  <id>:`), leer, wenn es ihn nicht gibt.
job() { # <datei> <id>
  awk -v id="$2" '
    /^jobs:/ { in_jobs = 1; next }
    in_jobs && /^[^ #]/ { in_jobs = 0 }
    in_jobs && /^  [A-Za-z0-9_-]+:[ ]*$/ { aktiv = ($0 == "  " id ":"); next }
    in_jobs && aktiv { print }
  ' "$1"
}
# Die Ids aller Jobs einer Datei, je Zeile eine.
job_ids() { # <datei>
  awk '
    /^jobs:/ { in_jobs = 1; next }
    in_jobs && /^[^ #]/ { in_jobs = 0 }
    in_jobs && /^  [A-Za-z0-9_-]+:[ ]*$/ { sub(/^  /, ""); sub(/:[ ]*$/, ""); print }
  ' "$1"
}
# Das Job-`if` als eine Zeile, leer ohne. awk liest bis zum Ende statt mit `exit` abzubrechen:
# sonst bekäme `job` vor der Pipe SIGPIPE, und unter `pipefail` endete der Test mit Exit 141
# (so geschehen auf dem Runner, lokal nicht).
job_if() { # <datei> <id>
  job "$1" "$2" | awk '
    fertig { next }
    /^    if:/ { im_if = 1; sub(/^    if:[ ]*(>-)?/, ""); printf "%s ", $0; next }
    im_if && /^      / { sub(/^ +/, ""); printf "%s ", $0; next }
    im_if { fertig = 1 }
  '
}
# Kopf bis `jobs:` (Auslöser, Rechte, Nebenläufigkeit), ohne Kommentarzeilen: ein gleichlautender
# Kommentar darf keinen Schlüssel vortäuschen.
kopf_code() { awk '/^jobs:/ { exit } { print }' "$1" | grep -Ev '^[[:space:]]*#'; }
# Die Auslöser unter `on:`, je Zeile einer (`push`, `pull_request` …).
ausloeser() { # <datei>
  awk '/^on:/ { im = 1; next } im && /^[^ #]/ { exit } im && /^  [a-z_]+:/ { sub(/^  /, ""); sub(/:.*/, ""); print }' "$1"
}
code_ohne_kommentar() { grep -Ev '^[[:space:]]*#' "$1"; }

enthaelt() { grep -qF -- "$2" <<< "$1"; }
fehlt() { ! grep -qF -- "$2" <<< "$1"; }
ohne_leerraum() { tr -d ' \n\t'; }
gleich() { [ "$(ohne_leerraum <<< "$1")" = "$(ohne_leerraum <<< "$2")" ]; }
nur_ausloeser() { [ "$(ausloeser "$1" | tr '\n' ' ')" = "$2" ]; }
# Die Concurrency eines Jobs: Gruppe und Abbruch als „<gruppe>|<abbruch>“, leer ohne.
job_gruppe() { # <datei> <id>
  job "$1" "$2" | awk '
    /^    concurrency:/ { im = 1; next }
    im && /^      group:/ { sub(/^      group:[ ]*/, ""); g = $0; next }
    im && /^      cancel-in-progress:/ { sub(/^      cancel-in-progress:[ ]*/, ""); c = $0; next }
    im && !/^      / { im = 0 }
    END { if (g != "" || c != "") print g "|" c }
  '
}
# Auf einem Kanal-Branch eine Gruppe je Branch, im PR je Lauf. Im aufgerufenen `suiten.yml` ist
# `github.event_name` der des Aufrufers.
JE_BRANCH="\${{ github.event_name == 'push' && github.ref || github.run_id }}"

echo "==> ci-stufen: ein Workflow je Ereignis"
# Ein Job mit falschem `if` erscheint am PR als übersprungener Eintrag: Was nur bei Push läuft,
# steht in einem Workflow, den ein PR gar nicht startet (LLH-1896).
pruefe "ci.yml hört nur auf push" nur_ausloeser "$CI" "push "
pruefe "pr.yml hört nur auf pull_request" nur_ausloeser "$PR" "pull_request "
pruefe "suiten.yml startet nur als Aufruf" nur_ausloeser "$SUITEN" "workflow_call "
pruefe "e2e.yml startet nur als Aufruf" nur_ausloeser "$E2E" "workflow_call "
pruefe "migrationen.yml hört nur auf pull_request" nur_ausloeser "$MIG" "pull_request "
# Die Push-Seite nach einem Merge läuft in einem Workflow (LLH-2427): `nach-dem-merge.yml` ruft
# Migrationsnummern (Kanal), Ruleset und Stau-Wächter auf.
pruefe "migrationen-kanal.yml startet nur als Aufruf" nur_ausloeser "$MIGK" "workflow_call "
pruefe "nach-dem-merge.yml hört nur auf push" nur_ausloeser "$NACH" "push "
pruefe "nach-dem-merge.yml: Jobs migrationen, ruleset, stau" \
  gleich "$(job_ids "$NACH" | tr '\n' ' ')" "migrationen ruleset stau"
for paar in migrationen:migrationen-kanal.yml ruleset:ruleset.yml stau:stau-waechter.yml; do
  pruefe "nach-dem-merge.yml: ${paar%%:*} ruft ${paar#*:}" \
    enthaelt "$(job "$NACH" "${paar%%:*}")" "uses: ./.github/workflows/${paar#*:}"
done
pruefe "nach-dem-merge.yml: kein Job wartet auf einen anderen" fehlt "$(code_ohne_kommentar "$NACH")" "needs:"
pruefe "nach-dem-merge.yml: kein secrets: inherit" fehlt "$(code_ohne_kommentar "$NACH")" "secrets: inherit"
pruefe "nach-dem-merge.yml: Ruleset nur nach einem Push auf alpha" \
  test "$(job_if "$NACH" ruleset | sed 's/[[:space:]]*$//')" = "github.ref == 'refs/heads/alpha'"
pruefe "nach-dem-merge.yml: migrationen reicht nur PRUEF_APP_PRIVATE_KEY weiter" \
  test "$(job "$NACH" migrationen | grep -oE 'secrets\.[A-Z_]+' | sort -u | tr '\n' ' ')" = "secrets.PRUEF_APP_PRIVATE_KEY "
pruefe "nach-dem-merge.yml: stau reicht nur RELEASE_APP_PRIVATE_KEY weiter" \
  test "$(job "$NACH" stau | grep -oE 'secrets\.[A-Z_]+' | sort -u | tr '\n' ' ')" = "secrets.RELEASE_APP_PRIVATE_KEY "
pruefe "nach-dem-merge.yml: ruleset ohne Geheimnis" fehlt "$(job "$NACH" ruleset)" "secrets"
pruefe "stau-waechter.yml: kein Push-Auslöser mehr (Aufruf aus nach-dem-merge.yml)" \
  nur_ausloeser "$STAU" "workflow_call workflow_run schedule workflow_dispatch "
# `workflow_run` nennt den Workflow beim Namen, nicht bei der Datei: ein umbenannter CI-Workflow
# ließe den Wächter nach CI still verstummen.
ci_name="$(sed -nE 's/^name:[[:space:]]*//p' "$CI" | head -1)"
pruefe "stau-waechter.yml: workflow_run hört auf den Namen von ci.yml ($ci_name)" \
  enthaelt "$(kopf_code "$STAU")" "workflows: [\"$ci_name\"]"
pruefe "stau-waechter.yml: nach abgebrochenem CI-Lauf kein Job" \
  test "$(job_if "$STAU" waechter | sed 's/[[:space:]]*$//')" \
  = "github.event_name != 'workflow_run' || github.event.workflow_run.conclusion != 'cancelled'"
pruefe "stau-waechter.yml: eine Gruppe ohne Abbruch am Job" test "$(job_gruppe "$STAU" waechter)" = "stau-waechter|false"
pruefe "ruleset.yml: Gruppe am Job" test "$(job_gruppe "$RULESET" pruefen)" = "ruleset|true"
pruefe "migrationen-kanal.yml: Gruppe je Branch am Job" \
  test "$(job_gruppe "$MIGK" offene-prs)" = "migrationen-kanal-\${{ github.ref }}|true"
# Coverage läuft nachts und von Hand, nie im Push-Lauf (LLH-2484, ADR-0160): sie hielte das
# Ergebnis jedes Merges offen und färbte ihn bei Zeitüberschreitung „abgebrochen“.
pruefe "coverage.yml: Zeitplan und Handstart, kein Push, kein Aufruf" nur_ausloeser "$COV" "schedule workflow_dispatch "
pruefe "ci.yml ruft coverage.yml nicht auf" fehlt "$(cat "$CI")" "uses: ./.github/workflows/coverage.yml"
pruefe "coverage.yml: ein Lauf je Branch läuft zu Ende" \
  enthaelt "$(kopf_code "$COV" | tr -d '\n')" "concurrency:  group: coverage-\${{ github.ref }}  cancel-in-progress: false"
# Drei Wochen ohne Zahl fielen nicht auf, weil jeder Lauf grün aussah (LLH-2771).
pruefe "coverage.yml: ein gescheiterter Job färbt den Lauf rot" fehlt "$(code_ohne_kommentar "$COV")" "continue-on-error"
pruefe "coverage.yml: ein gescheitertes Hochladen auch" enthaelt "$(job "$COV" hochladen)" "fail_ci_if_error: true"
pruefe "coverage.yml: hochgeladen wird nur die ganze Messung" \
  test "$(job "$COV" hochladen | grep -E '^    (needs|if):')" = "    needs: [rust, frontend]"
# Ältere Versionen instrumentieren auch die Fremdpakete und reißen damit Fristen in den Tests; ohne
# `--workspace` fehlen die Crates unter `crates/` im Bericht.
pruefe "coverage.yml: cargo-llvm-cov ab 0.7.0" \
  test -z "$(grep -oE 'cargo-llvm-cov( --locked --version |-)0\.[0-6]\.[0-9]+' <<< "$(code_ohne_kommentar "$COV")" || true)"
pruefe "coverage.yml: Rust-Messung über den ganzen Workspace" enthaelt "$(job "$COV" rust)" "run: cargo llvm-cov --workspace --exclude lifeline-desktop "
# Helfer-App: an PRs nur, wenn der PR die App berührt (LLH-2427).
for datei in "$IOSHELFER" "$ANDROIDHELFER"; do
  pruefe "$(basename "$datei"): pull_request mit paths" \
    test -n "$(kopf_code "$datei" | awk '/^  pull_request:/ { im = 1; next } im && /^  [a-z]/ { im = 0 } im && /^    paths:/')"
done
# Laufnamen (LLH-2427): jeder Workflow mit eigenem Auslöser trägt `run-name`; nur aufgerufene nicht.
for datei in "$WF"/*.yml; do
  [ "$(ausloeser "$datei" | tr '\n' ' ')" = "workflow_call " ] && continue
  pruefe "$(basename "$datei"): run-name" grep -qE '^run-name: ' "$datei"
done
# Ein `if` auf `push` hieße: der Job erwartet ein Ereignis, das dieser Workflow nicht hat.
for datei in "$PR" "$MIG"; do
  for id in $(job_ids "$datei"); do
    pruefe "$(basename "$datei"): Job $id fragt nicht nach push" fehlt "$(job_if "$datei" "$id")" "'push'"
  done
done
# LLH-1899: „Baut mit Ziel-Branch“ ist abgeschafft; nach einem Merge startet keine Kette von
# Kompilierläufen mehr.
pruefe "ziel-branch-build.yml gibt es nicht mehr" test ! -e "$WF/ziel-branch-build.yml"
pruefe "ziel-branch-verteilen.yml gibt es nicht mehr" test ! -e "$WF/ziel-branch-verteilen.yml"
pruefe "kein Workflow erzeugt den Check „Baut mit Ziel-Branch“" \
  test -z "$(grep -lE '^[^#]*Baut mit Ziel-Branch|ziel-branch-build\.sh' "$WF"/*.yml 2> /dev/null || true)"
pruefe "offene-prs steht nur in migrationen-kanal.yml" test -z "$(job "$MIG" offene-prs)"
pruefe "offene-prs läuft in migrationen-kanal.yml" test -n "$(job "$MIGK" offene-prs)"

echo "==> ci-stufen: pr.yml"
k="$(kopf_code "$PR")"
pruefe "PR-Lauf hört auf labeled (Label voll)" enthaelt "$k" "types: [opened, synchronize, reopened, labeled]"
pruefe "kein Start auf Auto-Merge" fehlt "$k" "auto_merge"
# Ein fremdes Label an einem PR OHNE `voll` läuft in einer eigenen Gruppe: es bricht keinen
# laufenden Lauf ab und startet nur die Schnellprüfungen (Dependabot setzt mehrere Labels). An
# einem PR mit `voll` startet es in der Ref-Gruppe alles neu: ein übersprungener gleichnamiger
# Check wäre sonst der jüngste und verdeckte eine rote Suite (Review LLH-1889).
pruefe "Workflow-Gruppe: je Ref, fremdes Label ohne voll je Lauf" \
  enthaelt "$k" "group: pr-\${{ !(github.event.action == 'labeled' && github.event.label.name != 'voll' && !contains(github.event.pull_request.labels.*.name, 'voll')) && github.ref || github.run_id }}"
pruefe "PR-Lauf bricht den älteren ab" enthaelt "$k" "cancel-in-progress: true"
pruefe "pr.yml: nur die Jobs schnell, binaer und suiten" gleich "$(job_ids "$PR" | tr '\n' ' ')" "schnell binaer suiten"
pruefe "schnell läuft immer (kein if: ein übersprungener jüngster Check zählte grün)" \
  test -z "$(job_if "$PR" schnell)"
pruefe "schnell heißt Schnellprüfungen (Pflicht-Check)" enthaelt "$(job "$PR" schnell)" "    name: Schnellprüfungen"
# Server-Binary ohne Dev-Abhängigkeiten (LLH-2033): Pflicht-Check neben `schnell`, nicht darin.
pruefe "binaer läuft immer (Pflicht-Check)" test -z "$(job_if "$PR" binaer)"
pruefe "binaer heißt Server-Binary (Pflicht-Check)" enthaelt "$(job "$PR" binaer)" "    name: Server-Binary"
pruefe "binaer über check-all.sh" enthaelt "$(job "$PR" binaer)" "run: ./scripts/check-all.sh --nur binaer"
pruefe "binaer wartet nicht auf schnell" fehlt "$(job "$PR" binaer)" "needs:"
pruefe "binaer läuft auf GitHub" enthaelt "$(job "$PR" binaer)" "    runs-on: ubuntu-latest"
pruefe "Suiten nur mit Label voll" \
  gleich "$(job_if "$PR" suiten)" "\${{ contains(github.event.pull_request.labels.*.name, 'voll') }}"
pruefe "pr.yml ruft suiten.yml" enthaelt "$(job "$PR" suiten)" "uses: ./.github/workflows/suiten.yml"
pruefe "pr.yml hat keinen Release" test -z "$(job "$PR" release)"

echo "==> ci-stufen: ci.yml"
k="$(kopf_code "$CI")"
pruefe "Workflow-Gruppe je Lauf ohne Abbruch (der Release hängt am Lauf)" enthaelt "$k" "group: ci-\${{ github.run_id }}"
pruefe "kein Workflow-Abbruch" enthaelt "$k" "cancel-in-progress: false"
pruefe "ci.yml: Jobs schnell, suiten, release" gleich "$(job_ids "$CI" | tr '\n' ' ')" "schnell suiten release"
pruefe "schnell läuft immer" test -z "$(job_if "$CI" schnell)"
pruefe "suiten läuft immer" test -z "$(job_if "$CI" suiten)"
pruefe "ci.yml ruft suiten.yml" enthaelt "$(job "$CI" suiten)" "uses: ./.github/workflows/suiten.yml"
# Wortgleich, weil der Pflicht-Check im PR als `Schnellprüfungen` ohne Präfix erscheinen muss und
# deshalb nicht in einem aufgerufenen Workflow stehen kann (design.md, D2).
# Kommentare auf Job-Ebene (`  # …`) gehören zum NÄCHSTEN Job und zählen nicht mit.
job_rumpf() { job "$1" "$2" | grep -v '^  #' | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}'; }
pruefe "schnell in ci.yml und pr.yml wortgleich" test "$(job_rumpf "$CI" schnell)" = "$(job_rumpf "$PR" schnell)"
# Gegenprobe: der Vergleich sieht eine Abweichung (sonst wäre er wertlos).
pruefe "Gegenprobe: eine geänderte Zeile fällt auf" \
  test "$(job_rumpf "$CI" schnell)" != "$(job_rumpf "$PR" schnell | sed 's/timeout-minutes: 30/timeout-minutes: 31/')"
pruefe "env in ci.yml und pr.yml gleich" \
  test "$(awk '/^env:/ { im = 1; print; next } im && /^[^ ]/ { exit } im { print }' "$CI")" \
  = "$(awk '/^env:/ { im = 1; print; next } im && /^[^ ]/ { exit } im { print }' "$PR")"
pruefe "keine Auswahl nach Bereichen in der CI" fehlt "$(cat "$CI" "$PR" "$SUITEN" "$E2E")" "ci-auswahl.sh"

echo "==> ci-stufen: suiten.yml"
pruefe "suiten.yml: Jobs rust, frontend, e2e, ios, android, berichte" \
  gleich "$(job_ids "$SUITEN" | tr '\n' ' ')" "rust frontend e2e ios android berichte"
for id in runner rust frontend e2e ios android; do
  pruefe "$id: kein if (der Aufrufer entscheidet)" test -z "$(job_if "$SUITEN" "$id")"
done
pruefe "berichte nur ohne Abbruch" gleich "$(job_if "$SUITEN" berichte)" "\${{ !cancelled() }}"
# Der Release wartet auf den ganzen Aufruf, also auch auf die Berichte; ein gescheiterter Bericht
# darf ihn nicht verhindern (design.md, D2).
pruefe "berichte scheitert, ohne den Aufruf rot zu machen (Job-Ebene, nicht nur ein Schritt)" \
  grep -qx '    continue-on-error: true' <<< "$(job "$SUITEN" berichte)"
pruefe "rust: Gruppe je Anteil und Branch ohne Abbruch (läuft zu Ende)" \
  gleich "$(job_gruppe "$SUITEN" rust)" "ci-rust-\${{ matrix.teil }}\${{ matrix.anteil }}-$JE_BRANCH|false"
# Die Rust-Suite in Anteilen (LLH-2484, ADR-0160): Teil und Anteil gehen als Umgebung an
# check-all.sh; nur `rest` fährt das ganze Bündel und pflegt den Cache.
r_job="$(job "$SUITEN" rust)"
pruefe "rust: Teil und Anteil aus der Matrix" enthaelt "$r_job" "RUST_TEIL: \${{ matrix.teil }}"
pruefe "rust: Anteil aus der Matrix" enthaelt "$r_job" "RUST_ANTEIL: \${{ matrix.anteil }}"
pruefe "rust: Unit- und Integrationstests in Anteilen, dazu rest" test \
  "$(grep -oE '\{ teil: [a-z]+, anteil: [^ ]+ \}' <<< "$r_job" | sed 's/{ teil: //; s/, anteil: / /; s/ }//' | tr '\n' ',')" \
  = 'bibliothek 1/3,bibliothek 2/3,bibliothek 3/3,integration 1/3,integration 2/3,integration 3/3,rest "",seeds "",'
# rust-cache nimmt jede `RUST…`-Variable der Umgebung in den Schlüssel; am Job gesetzt, fände kein
# Anteil den Cache von `rest`. Bis zum Cache-Schritt darf keine stehen.
pruefe "rust: Teil und Anteil nicht im Cache-Schlüssel (erst am Schritt gesetzt)" \
  fehlt "$(sed '/Swatinem\/rust-cache/q' <<< "$r_job")" "RUST_"
pruefe "rust: nur rest schreibt den Cache" enthaelt "$r_job" "save-if: \${{ matrix.teil == 'rest' }}"
pruefe "rust: Wächter je Anteil" enthaelt "$r_job" "WAECHTER_KONTEXT: Rust-Suite Wächter \${{ matrix.teil }}"
pruefe "frontend: Gruppe je Anteil und Branch ohne Abbruch (läuft zu Ende)" \
  gleich "$(job_gruppe "$SUITEN" frontend)" "ci-frontend-\${{ matrix.shard }}-$JE_BRANCH|false"
pruefe "e2e: Gruppe je Branch ohne Abbruch (läuft zu Ende)" gleich "$(job_gruppe "$SUITEN" e2e)" "ci-e2e-$JE_BRANCH|false"
pruefe "berichte: Gruppe je Branch ohne Abbruch (läuft zu Ende)" gleich "$(job_gruppe "$SUITEN" berichte)" "ci-berichte-$JE_BRANCH|false"
pruefe "ios: Gruppe je Branch ohne Abbruch (läuft zu Ende)" gleich "$(job_gruppe "$SUITEN" ios)" "ci-ios-$JE_BRANCH|false"
# Der Swift-Kern der iOS-Hülle (LLH-1978): in der CI ist eine fehlende Toolchain rot, nie eine
# Lücke, und die Swift-Version ist dieselbe wie lokal.
pruefe "ios: Swift-Kern über check-all.sh" enthaelt "$(job "$SUITEN" ios)" "run: ./scripts/check-all.sh --nur ios"
pruefe "ios: Toolchain Pflicht" enthaelt "$(job "$SUITEN" ios)" 'IOS_SWIFT_PFLICHT: "1"'
pruefe "ios: Swift gepinnt (Image per Digest)" enthaelt "$(job "$SUITEN" ios)" 'image: swift@sha256:'
pruefe "ios: keine Fremd-Action für Swift" fehlt "$(job "$SUITEN" ios)" 'setup-swift'
# Der Kotlin-Kern der Android-Hülle (LLH-1989): wie der Swift-Kern, ein fehlendes JDK ist rot.
pruefe "android: Gruppe je Branch ohne Abbruch (läuft zu Ende)" gleich "$(job_gruppe "$SUITEN" android)" "ci-android-$JE_BRANCH|false"
pruefe "android: Kotlin-Kern über check-all.sh" enthaelt "$(job "$SUITEN" android)" "run: ./scripts/check-all.sh --nur android"
pruefe "android: JDK Pflicht" enthaelt "$(job "$SUITEN" android)" 'ANDROID_KERN_PFLICHT: "1"'
pruefe "android: vorinstalliertes JDK über jdk-waehlen.sh" enthaelt "$(job "$SUITEN" android)" "run: ./scripts/android/jdk-waehlen.sh"
pruefe "e2e ruft e2e.yml" enthaelt "$(job "$SUITEN" e2e)" "uses: ./.github/workflows/e2e.yml"
# Nur GitHub (ADR-0078): jeder Job der Suiten läuft auf `ubuntu-latest`, keine Runner-Wahl.
for id in rust frontend ios android berichte; do
  pruefe "$id: läuft auf GitHub" enthaelt "$(job "$SUITEN" "$id")" "    runs-on: ubuntu-latest"
done
pruefe "keine Runner-Wahl mehr" test -z "$(job "$SUITEN" runner)"
pruefe "suiten.yml: kein eigener Runner" fehlt "$(code_ohne_kommentar "$SUITEN")" "runner.environment"
pruefe "suiten.yml kennt das Label voll nicht (der Aufrufer entscheidet)" fehlt "$(code_ohne_kommentar "$SUITEN")" "'voll'"
for datei in "$CI" "$PR"; do
  pruefe "$(basename "$datei"): Aufruf der Suiten darf checks lesen (e2e.yml)" enthaelt "$(job "$datei" suiten)" "checks: read"
done

echo "==> ci-stufen: Auslagerung"
# GitHubs Runner laufen teils auf AWS. Dort friert der Kernel ein, sobald er in eine mit `fallocate`
# angelegte Auslagerungsdatei schreibt: nach ~45 Minuten „lost communication“, das Log ist weg
# (LLH-2754, actions/runner-images#15576). Es gilt die Auslagerung des Images. Funde je Datei:
# `mkswap` oder `swapon` mit Ziel, also jede selbst angelegte Auslagerung.
eigene_auslagerung() { # <ordner>
  local f
  for f in "$1"/*.yml; do
    if grep -qE '(^|[[:space:];&|])(mkswap|swapon[[:space:]]+[^-[:space:]])' <<< "$(code_ohne_kommentar "$f")"; then
      basename "$f"
    fi
  done
}
befund="$(eigene_auslagerung "$WF" | tr '\n' ' ')"
pruefe "kein Workflow legt eine eigene Auslagerung an${befund:+ (Funde: $befund)}" test -z "$befund"
probe_ausl="$(mktemp -d)"
printf '      - run: |\n          sudo fallocate -l 12G "$ort"\n          sudo mkswap "$ort" > /dev/null\n' > "$probe_ausl/mkswap.yml"
printf '      - run: sudo swapon /swapfile\n' > "$probe_ausl/swapon.yml"
printf '      # sudo mkswap /swapfile\n      - run: swapon --show\n' > "$probe_ausl/gut.yml"
pruefe "Negativprobe: eigene Auslagerung wird gefunden, Anzeige und Kommentar nicht" \
  test "$(eigene_auslagerung "$probe_ausl" | tr '\n' ' ')" = "mkswap.yml swapon.yml "
rm -rf "$probe_ausl"
pruefe "rust: der Wächter-Status nennt die Wolke (AWS oder Azure)" enthaelt "$r_job" 'melden "$(date -u +%H:%M)Z ${wolke} P'

echo "==> ci-stufen: Release"
r="$(job "$CI" release)"
for n in schnell suiten; do
  pruefe "release wartet auf $n" grep -qE "^    needs: \[.*\b$n\b.*\]" <<< "$r"
done
pruefe "release nur bei Push" gleich "$(job_if "$CI" release)" "github.event_name == 'push'"
# Nie abbrechen: ein Abbruch zwischen Versions-Commit und GitHub-Release hinterließe ein Tag ohne
# Release (Kopf von ci.yml).
pruefe "release: eigene Gruppe je Branch ohne Abbruch" \
  gleich "$(job_gruppe "$CI" release)" "release-\${{ github.ref }}|false"

echo "==> ci-stufen: e2e.yml"
pruefe "e2e.yml hat keine eigene Nebenläufigkeit, auch an keinem Job (die steuert der Aufrufer)" \
  fehlt "$(code_ohne_kommentar "$E2E")" "concurrency:"
pruefe "e2e.yml kennt das Label e2e nicht mehr" fehlt "$(code_ohne_kommentar "$E2E")" "'e2e'"
pruefe "Binary heißt e2e-Binary" enthaelt "$(job "$E2E" binaer)" "name: e2e-Binary"
# Die Zahl der Anteile steht an vier Stellen (LLH-2484): Matrix, Name, PW_SHARD und E2E_ANTEILE.
E2E_N="$(sed -n 's/^  E2E_ANTEILE: "\([0-9]*\)"$/\1/p' "$E2E")"
pruefe "e2e.yml nennt die Zahl der Anteile (E2E_ANTEILE)" test -n "$E2E_N"
pruefe "Anteile heißen e2e k/n" enthaelt "$(job "$E2E" e2e)" "name: e2e \${{ matrix.shard }}/$E2E_N"
pruefe "PW_SHARD nennt dieselbe Zahl" enthaelt "$(job "$E2E" e2e)" "PW_SHARD: \${{ matrix.shard }}/$E2E_N"
pruefe "die Matrix hat so viele Anteile" enthaelt "$(job "$E2E" e2e)" \
  "shard: [$(seq -s ', ' 1 "${E2E_N:-0}")]"
pruefe "Anteile nur nach grünem Binary" enthaelt "$(job_if "$E2E" e2e)" "needs.binaer.result == 'success'"
for id in binaer e2e; do
  pruefe "e2e.yml: $id läuft auf GitHub" enthaelt "$(job "$E2E" "$id")" "    runs-on: ubuntu-latest"
done
pruefe "e2e.yml: kein eigener Runner" fehlt "$(code_ohne_kommentar "$E2E")" "runner.environment"

echo "==> ci-stufen: ios-pruefung.yml"
# Der macOS-Lauf der iOS-Hülle (LLH-1978): nur am PR, nur bei Änderungen an der Hülle oder den
# gemeinsamen Fällen, und nie Pflicht (Spec `ios-auslieferung`).
pruefe "ios-pruefung.yml hört nur auf pull_request" nur_ausloeser "$IOS" "pull_request "
for pfad in '"ios/**"' '"src-tauri/faelle/**"' '"scripts/ios/**"' '".github/workflows/ios-pruefung.yml"'; do
  pruefe "ios-pruefung.yml: Pfadfilter $pfad" enthaelt "$(kopf_code "$IOS")" "      - $pfad"
done
pruefe "ios-pruefung.yml liest nur" test "$(code_ohne_kommentar "$IOS" | grep -cE ': write')" = 0
pruefe "ios-pruefung.yml fährt scripts/ios/simulator-pruefung.sh" \
  enthaelt "$(job "$IOS" simulator)" "run: ./scripts/ios/simulator-pruefung.sh"
pruefe "ios-pruefung.yml installiert XcodeGen nur über das Skript" \
  fehlt "$(code_ohne_kommentar "$IOS")" "brew install"
pruefe "simulator-pruefung.sh testet die Simulatoren nacheinander" \
  enthaelt "$(code_ohne_kommentar "$SKRIPTE/ios/simulator-pruefung.sh")" "-disable-concurrent-destination-testing"
pruefe "iOS-Simulator ist kein Pflicht-Check" fehlt "$(cat "$SKRIPTE/ruleset-pruefen.sh")" "iOS-Simulator"

echo "==> ci-stufen: ios.yml (TestFlight)"
# Der Upload der iOS-App (LLH-1978, Spec `ios-auslieferung`, „TestFlight erhält Beta- und stabile
# Stände“): aus artefakte.yml nach der Freigabe, nur für beta und main, oder per Handstart; ein
# roter Upload hält das Release nicht auf. Ein Fehler fiele erst am nächsten Beta-Tag auf.
pruefe "ios.yml: Aufruf und Handstart" nur_ausloeser "$IOSREL" "workflow_call workflow_dispatch "
pruefe "ios.yml: Eingabe tag bei beiden Auslösern" test \
  "$(kopf_code "$IOSREL" | grep -cE '^      tag:')" = 2
pruefe "ios.yml liest nur" test "$(code_ohne_kommentar "$IOSREL" | grep -cE ': write')" = 0
pruefe "ios.yml fährt scripts/ios/testflight.sh" \
  enthaelt "$(job "$IOSREL" testflight)" "./scripts/ios/testflight.sh --tag"
pruefe "ios.yml installiert XcodeGen nur über das Skript" \
  enthaelt "$(job "$IOSREL" testflight)" "run: ./scripts/ios/xcodegen-installieren.sh"
pruefe "ios.yml: kein brew install" fehlt "$(code_ohne_kommentar "$IOSREL")" "brew install"
for geheim in APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8; do
  pruefe "ios.yml reicht $geheim an das Skript" \
    enthaelt "$(job "$IOSREL" testflight)" "$geheim: \${{ secrets.$geheim }}"
done
# Das Linux-Binary läuft im Abbild auf cc-debian13 (glibc 2.41): gebaut wird es auf 24.04
# (glibc 2.39). ubuntu-latest ist 26.04 (glibc 2.43) und bräche den Starttest des Abbilds.
for ziel in linux-x86_64 linux-arm64; do
  pruefe "artefakte.yml: $ziel baut auf Ubuntu 24.04 (glibc des Abbilds)" \
    grep -qzP "name: $ziel\n\s+runs-on: ubuntu-24\.04(-arm)?\n" <<< "$(job "$ART" bauen)"
done
pruefe "artefakte.yml: Runner im Rust-Cache-Schlüssel" \
  enthaelt "$(job "$ART" bauen)" 'key: artefakt-${{ matrix.target }}-${{ matrix.runs-on }}'
# nasm auf dem macOS-Runner in fester Version mit Prüfsumme (LLH-2212): Homebrew läge die jeweils
# neueste Formel hin. Die Version steht nur im Skript.
pruefe "artefakte.yml installiert nasm (macOS) nur über das Skript" \
  enthaelt "$(job "$ART" bauen)" "run: ./scripts/nasm-installieren.sh"
pruefe "artefakte.yml: kein brew install" fehlt "$(code_ohne_kommentar "$ART")" "brew install"
# Helfer-App mit jedem Release (ADR-0101): per Handstart, damit die Build-Nummer der
# Helfer-Workflows weiterzählt; nach der Freigabe, ohne sie aufzuhalten.
h="$(job "$ART" helfer)"
pruefe "artefakte.yml: helfer nach freigeben" enthaelt "$h" "needs: [vorbereiten, freigeben]"
pruefe "artefakte.yml: helfer nur bei erfolgreicher Freigabe" enthaelt "$h" "needs.freigeben.result == 'success'"
for wf in ios-helfer.yml android-helfer.yml; do
  pruefe "artefakte.yml: helfer startet $wf am Tag" grep -q "for workflow in ios-helfer.yml android-helfer.yml" <<< "$h"
done
pruefe "artefakte.yml: helfer per Handstart, nicht per uses" fehlt "$h" "uses: ./.github/workflows/ios-helfer.yml"
pruefe "artefakte.yml: helfer darf Workflows starten" enthaelt "$h" "actions: write"
pruefe "artefakte.yml: freigeben wartet nicht auf helfer" fehlt "$(job "$ART" freigeben)" "helfer"
pruefe "artefakte.yml: Job ios ruft ios.yml" enthaelt "$(job "$ART" ios)" "uses: ./.github/workflows/ios.yml"
pruefe "artefakte.yml: ios erbt die Secrets" enthaelt "$(job "$ART" ios)" "secrets: inherit"
pruefe "artefakte.yml: ios nach freigeben" enthaelt "$(job "$ART" ios)" "needs: [vorbereiten, freigeben]"
ios_if="$(job_if "$ART" ios)"
for teil in "!cancelled()" "inputs.freigeben" "needs.freigeben.result == 'success'"; do
  pruefe "artefakte.yml: ios nur wenn $teil" enthaelt "$ios_if" "$teil"
done
# Seit LLH-1988 (ADR-0080) jeder Kanal: welche Gruppe ein Kanal bekommt, entscheidet erst
# testflight-verteilen.mjs, nicht die Bedingung des Jobs.
pruefe "artefakte.yml: ios für jeden Kanal" fehlt "$ios_if" "needs.vorbereiten.outputs.vorab"
pruefe "ios.yml: verteilen nach dem Upload" enthaelt "$(job "$IOSREL" verteilen)" "needs: [herkunft, testflight]"
pruefe "ios.yml: verteilen auf Ubuntu" enthaelt "$(job "$IOSREL" verteilen)" "runs-on: ubuntu-latest"
pruefe "ios.yml: verteilen fährt testflight-verteilen.mjs" \
  enthaelt "$(job "$IOSREL" verteilen)" "node scripts/ios/testflight-verteilen.mjs"
pruefe "ios.yml: verteilen bekommt die Build-Nummer" \
  enthaelt "$(job "$IOSREL" verteilen)" "needs.testflight.outputs.build"
pruefe "ios.yml: verteilen löscht den Schlüssel immer" \
  enthaelt "$(job "$IOSREL" verteilen)" "if: \${{ always() }}"
pruefe "artefakte.yml: freigeben wartet nicht auf ios" \
  fehlt "$(job "$ART" freigeben | grep -E '^    needs:')" "ios"

echo "==> ci-stufen: ios-helfer.yml (TestFlight der Helfer-App)"
# Der Upload der Helfer-App (ADR-0101): nur mit dem Label `testflight-helfer` am PR oder per
# Handstart am Tag. Ein Upload bei jedem PR kostete macOS-Minuten und füllte TestFlight. Seit
# LLH-2211 (ADR-0132) zwei Jobs: `pr` nur mit Freigabe (Environment `helfer-pr`), `tag` nur am
# geprüften Tag (Environment `signatur`, nach `herkunft`). Seit LLH-2373 (ADR-0150) verteilt
# `verteilen` Beta- und stabile Tags an „Extern“ mit öffentlichem Link, nie einen Alpha-Tag (das
# Skript lässt ihn aus).
pruefe "ios-helfer.yml: PR und Handstart" nur_ausloeser "$IOSHELFER" "pull_request workflow_dispatch "
pruefe "ios-helfer.yml: PR nur bei labeled und synchronize" \
  enthaelt "$(kopf_code "$IOSHELFER")" "types: [labeled, synchronize]"
pruefe "ios-helfer.yml: Jobs pr, herkunft, tag, verteilen, store" \
  test "$(job_ids "$IOSHELFER" | tr '\n' ' ')" = "pr herkunft tag verteilen store "
hv="$(job "$IOSHELFER" verteilen)"
pruefe "ios-helfer.yml: verteilen nach herkunft und tag" enthaelt "$hv" "needs: [herkunft, tag]"
# Den Alpha-Tag lässt das Skript aus (testflight-verteilen.test.mjs, „CLI: Helfer-App am Alpha-Tag“).
pruefe "ios-helfer.yml: verteilen nur beim Handstart" gleich "$(job_if "$IOSHELFER" verteilen)" \
  "github.event_name == 'workflow_dispatch'"
pruefe "ios-helfer.yml: verteilen im Environment signatur" enthaelt "$hv" "environment: signatur"
pruefe "ios-helfer.yml: verteilen fährt testflight-verteilen.mjs --app helfer" \
  enthaelt "$hv" "node scripts/ios/testflight-verteilen.mjs --app helfer"
pruefe "ios-helfer.yml: verteilen nimmt die Build-Nummer des Uploads" \
  enthaelt "$hv" "BUILD_NUMMER: \${{ needs.tag.outputs.build }}"
pruefe "ios-helfer.yml: tag gibt die Build-Nummer weiter" \
  enthaelt "$(job "$IOSHELFER" tag)" "build: \${{ steps.hochladen.outputs.build }}"
# Seit LLH-2384 (ADR-0154) bereitet `store` die App-Store-Version vor; welche Stände, entscheidet
# das Skript (stabil immer, Beta nur mit dem Schalter `store`, Alpha nie;
# appstore-vorbereiten.test.mjs, „CLI: Alpha nie …“). Eingereicht wird von Hand.
hs="$(job "$IOSHELFER" store)"
pruefe "ios-helfer.yml: store nach herkunft und tag" enthaelt "$hs" "needs: [herkunft, tag]"
pruefe "ios-helfer.yml: store nur beim Handstart" gleich "$(job_if "$IOSHELFER" store)" \
  "github.event_name == 'workflow_dispatch'"
pruefe "ios-helfer.yml: store im Environment signatur" enthaelt "$hs" "environment: signatur"
pruefe "ios-helfer.yml: store fährt appstore-vorbereiten.mjs" \
  enthaelt "$hs" "node scripts/ios/appstore-vorbereiten.mjs"
pruefe "ios-helfer.yml: store nimmt die Build-Nummer des Uploads" \
  enthaelt "$hs" "BUILD_NUMMER: \${{ needs.tag.outputs.build }}"
pruefe "ios-helfer.yml: store reicht den Schalter weiter" enthaelt "$hs" "STORE: \${{ inputs.store }}"
pruefe "ios-helfer.yml: Schalter store ist aus, wenn nichts gesetzt ist" \
  enthaelt "$(kopf_code "$IOSHELFER")" "default: false"
pruefe "ios-helfer.yml: store reicht nie selbst zur Prüfung ein" fehlt "$hs" "reviewSubmissions"
helfer_if="$(job_if "$IOSHELFER" pr)"
for teil in "github.event.label.name == 'testflight-helfer'" \
  "contains(github.event.pull_request.labels.*.name, 'testflight-helfer')"; do
  pruefe "ios-helfer.yml: Job pr nur mit $teil" enthaelt "$helfer_if" "$teil"
done
pruefe "ios-helfer.yml: Job pr nie beim Handstart" fehlt "$helfer_if" "workflow_dispatch"
pruefe "ios-helfer.yml: Job tag nur beim Handstart" gleich "$(job_if "$IOSHELFER" tag)" "github.event_name == 'workflow_dispatch'"
pruefe "ios-helfer.yml liest nur" test "$(code_ohne_kommentar "$IOSHELFER" | grep -cE ': write')" = 0
for id in pr tag; do
  pruefe "ios-helfer.yml ($id) fährt scripts/ios/testflight.sh --app helfer" \
    enthaelt "$(job "$IOSHELFER" "$id")" "./scripts/ios/testflight.sh --app helfer --build"
  pruefe "ios-helfer.yml ($id): Build-Nummer aus der Laufnummer plus 1000" \
    enthaelt "$(job "$IOSHELFER" "$id")" "LAUFNUMMER + 1000"
  pruefe "ios-helfer.yml ($id) installiert XcodeGen nur über das Skript" \
    enthaelt "$(job "$IOSHELFER" "$id")" "run: ./scripts/ios/xcodegen-installieren.sh"
  for geheim in APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8; do
    pruefe "ios-helfer.yml ($id) reicht $geheim an das Skript" \
      enthaelt "$(job "$IOSHELFER" "$id")" "$geheim: \${{ secrets.$geheim }}"
  done
done
pruefe "ios-helfer.yml: kein pull_request_target" fehlt "$(code_ohne_kommentar "$IOSHELFER")" "pull_request_target"
pruefe "simulator-pruefung.sh testet auch die Helfer-App" \
  enthaelt "$(code_ohne_kommentar "$SKRIPTE/ios/simulator-pruefung.sh")" "-scheme LifelineHelfer"

echo "==> ci-stufen: android-helfer.yml (APK der Helfer-App)"
# Die APK der Helfer-App (ADR-0101): nur mit dem Label `apk-helfer` am PR oder per Handstart am
# Tag. Seit LLH-2211 (ADR-0132): am PR das Test-Paket mit dem eingecheckten Debug-Schlüssel und
# ohne jedes Geheimnis, am Tag derselbe Schlüssel wie die Lifeline-App (Environment `signatur`,
# nach `herkunft`). Seit LLH-2373 (ADR-0150): danach ans Release und in die Kanäle
# `android-helfer-*`, nur in den Jobs `ablegen` und `kanal` mit Schreibrecht, ohne Environment.
pruefe "android-helfer.yml: PR und Handstart" nur_ausloeser "$ANDROIDHELFER" "pull_request workflow_dispatch "
pruefe "android-helfer.yml: PR nur bei labeled und synchronize" \
  enthaelt "$(kopf_code "$ANDROIDHELFER")" "types: [labeled, synchronize]"
pruefe "android-helfer.yml: Jobs pr, herkunft, tag, ablegen, kanal" \
  test "$(job_ids "$ANDROIDHELFER" | tr '\n' ' ')" = "pr herkunft tag ablegen kanal "
apk_helfer_if="$(job_if "$ANDROIDHELFER" pr)"
for teil in "github.event.label.name == 'apk-helfer'" \
  "contains(github.event.pull_request.labels.*.name, 'apk-helfer')"; do
  pruefe "android-helfer.yml: Job pr nur mit $teil" enthaelt "$apk_helfer_if" "$teil"
done
pruefe "android-helfer.yml: Job pr nie beim Handstart" fehlt "$apk_helfer_if" "workflow_dispatch"
pruefe "android-helfer.yml: Job tag nur beim Handstart" gleich "$(job_if "$ANDROIDHELFER" tag)" "github.event_name == 'workflow_dispatch'"
pruefe "android-helfer.yml: Kopf liest nur" test "$(kopf_code "$ANDROIDHELFER" | grep -cE ': write')" = 0
for id in pr herkunft tag; do
  pruefe "android-helfer.yml ($id) ohne Schreibrecht" \
    test "$(job "$ANDROIDHELFER" "$id" | grep -Ev '^[[:space:]]*#' | grep -cE ': write')" = 0
done
for id in ablegen kanal; do
  aw="$(job "$ANDROIDHELFER" "$id" | grep -Ev '^[[:space:]]*#')"
  pruefe "android-helfer.yml ($id): nur contents: write" \
    test "$(grep -E ': write' <<< "$aw" | tr -d ' ')" = "contents:write"
  pruefe "android-helfer.yml ($id): nur beim Handstart, nach herkunft" \
    test "$(enthaelt "$aw" "github.event_name == 'workflow_dispatch'" && enthaelt "$aw" "needs: [herkunft, tag" && echo ja)" = ja
  pruefe "android-helfer.yml ($id): ohne Environment und ohne Signier-Geheimnis" \
    test -z "$(grep -E '^    environment:|secrets\.ANDROID' <<< "$aw" || true)"
done
pruefe "android-helfer.yml (ablegen) legt nur über apk-ablegen.sh --datei ab" \
  enthaelt "$(job "$ANDROIDHELFER" ablegen)" './scripts/android/apk-ablegen.sh --tag "$TAG" --versand versand --datei "$DATEI"'
# Der Name der APK läuft nie über eine Job-Ausgabe von `tag` (LLH-2442): GitHub verwirft eine
# Ausgabe, deren Wert ein Geheimnis des Jobs enthält („Skip output … since it may contain
# secret“), und der Key-Alias aus `signatur` steht im Dateinamen. `datei` kam leer an, und
# `ablegen` suchte die Lifeline-APK (v1.0.0-alpha.212). `ablegen` und `kanal` fragen den Namen
# deshalb aus Version und Code bei android-kanal.mjs ab, das auch die Adresse in helfer.json
# schreibt; der Bau in `tag` und `pr` benennt die Datei nach demselben Muster.
# Die Ausgaben eines Jobs (Schlüssel unter `    outputs:`), je Zeile einer.
job_ausgaben() { # <datei> <id>
  job "$1" "$2" | awk '
    /^    outputs:/ { im = 1; next }
    im && /^      [A-Za-z0-9_-]+:/ { sub(/^      /, ""); sub(/:.*/, ""); print; next }
    im && !/^      / { im = 0 }
  '
}
pruefe "android-helfer.yml (tag): Ausgaben ohne Dateinamen (version, version_code, release, sha256)" \
  test "$(job_ausgaben "$ANDROIDHELFER" tag | tr '\n' ' ')" = "version version_code release sha256 "
pruefe "android-helfer.yml: kein Job liest eine Ausgabe datei" fehlt "$(code_ohne_kommentar "$ANDROIDHELFER")" "outputs.datei"
pruefe "android-helfer.yml (tag): schreibt keinen Dateinamen nach GITHUB_OUTPUT" \
  fehlt "$(job "$ANDROIDHELFER" tag | grep -Ev '^[[:space:]]*#')" 'echo "datei='
apk_name='android-kanal.mjs --app helfer --apk-name --version "$VERSION" --version-code "$VERSION_CODE"'
for id in ablegen kanal; do
  pruefe "android-helfer.yml ($id): Name der APK aus android-kanal.mjs --apk-name" \
    enthaelt "$(job "$ANDROIDHELFER" "$id" | grep -Ev '^[[:space:]]*#')" "DATEI=\"\$(mise exec -- node scripts/release/$apk_name)\""
  for wert in version version_code; do
    pruefe "android-helfer.yml ($id): $wert aus dem Job tag" \
      enthaelt "$(job "$ANDROIDHELFER" "$id")" "\${{ needs.tag.outputs.$wert }}"
  done
done
for id in pr tag; do
  pruefe "android-helfer.yml ($id): Bau benennt die APK wie android-kanal.mjs" \
    enthaelt "$(job "$ANDROIDHELFER" "$id")" 'name="lifeline-helfer-android-$version-$HELFER_VERSION_CODE.apk"'
done
pruefe "android-kanal.mjs: derselbe Name (lifeline-helfer-android-<version>-<code>.apk)" \
  enthaelt "$(cat "$SKRIPTE/release/android-kanal.mjs")" 'return `lifeline-helfer-android-${version}-${versionCode}.apk`;'
# Eine verworfene Ausgabe endet in `ablegen` mit dem Grund, nicht mit einer fehlenden Datei.
aa="$(job "$ANDROIDHELFER" ablegen | grep -Ev '^[[:space:]]*#')"
pruefe "android-helfer.yml (ablegen): prüft alle vier Ausgaben von tag auf leer" \
  enthaelt "$aa" 'for name in VERSION VERSION_CODE RELEASE SHA256; do'
pruefe "android-helfer.yml (ablegen): … und nennt den Grund (Geheimnis im Wert)" \
  enthaelt "$aa" 'since it may contain secret'
# Gegenprobe: job_ausgaben liest den Block (sonst wäre der Vergleich oben wertlos).
pruefe "Gegenprobe: job_ausgaben liest die Ausgaben von herkunft" \
  test "$(job_ausgaben "$ANDROIDHELFER" herkunft | tr '\n' ' ')" = "commit "
pruefe "android-helfer.yml (kanal) entscheidet über android-kanal.mjs --app helfer" \
  enthaelt "$(job "$ANDROIDHELFER" kanal)" 'android-kanal.mjs --app helfer --kanal "$KANAL"'
pruefe "android-helfer.yml (tag): Kanal der App aus dem Tag" enthaelt "$(job "$ANDROIDHELFER" tag)" 'export HELFER_RELEASE="${TAG#v}"'
ap="$(job "$ANDROIDHELFER" pr | grep -Ev '^[[:space:]]*#')"
pruefe "android-helfer.yml (pr) baut :helfer:assemblePr" enthaelt "$ap" ":helfer:assemblePr"
pruefe "android-helfer.yml (pr) ohne jedes Geheimnis und ohne Environment" \
  test -z "$(grep -E 'secrets\.|^    environment:' <<< "$ap" || true)"
pruefe "android-helfer.yml (pr) prüft das Debug-Zertifikat" \
  enthaelt "$ap" 'grep -qx "Signer #1 certificate SHA-256 digest: $PR_ZERTIFIKAT"'
pruefe "android-helfer.yml (pr) prüft das Paket .pr" enthaelt "$ap" "name='dev.rubeen.lifeline.helfer.pr'"
pruefe "android-helfer.yml (pr) lädt ein eigenes Artefakt" enthaelt "$ap" "name: android-helfer-pr-apk"
# Der Fingerabdruck im Workflow gehört zum eingecheckten Schlüssel (sonst prüfte der Lauf gegen
# einen anderen). Ohne keytool (Java) eine Lücke, kein Rot.
if command -v keytool > /dev/null 2>&1; then
  fp="$(keytool -exportcert -keystore "$SKRIPTE/../android/helfer/pr-debug.keystore" -storepass android \
    -alias androiddebugkey 2> /dev/null | sha256sum | cut -d' ' -f1 || true)"
  pruefe "android-helfer.yml (pr): Fingerabdruck passt zu android/helfer/pr-debug.keystore" \
    enthaelt "$ap" "PR_ZERTIFIKAT: ${fp:-keiner}"
else
  echo "  --   android-helfer.yml (pr): Fingerabdruck ungeprüft (kein keytool)"
fi
pruefe "build.gradle.kts: Build-Typ pr mit Suffix .pr und Debug-Schlüssel" \
  enthaelt "$(tr -d ' \n' < "$SKRIPTE/../android/helfer/build.gradle.kts")" \
  'create("pr"){initWith(getByName("release"))applicationIdSuffix=".pr"versionNameSuffix="-pr"signingConfig=signingConfigs.getByName("prTest")'
at="$(job "$ANDROIDHELFER" tag)"
pruefe "android-helfer.yml (tag) baut :helfer:assembleRelease" enthaelt "$at" ":helfer:assembleRelease"
for geheim in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  pruefe "android-helfer.yml (tag): derselbe Schlüssel ($geheim)" \
    enthaelt "$at" "$geheim: \${{ secrets.$geheim }}"
done
for id in pr tag; do
  pruefe "android-helfer.yml ($id) prüft die Signatur" enthaelt "$(job "$ANDROIDHELFER" "$id")" "apksigner\" verify"
  pruefe "android-helfer.yml ($id): versionCode aus der Laufnummer plus 1000" \
    enthaelt "$(job "$ANDROIDHELFER" "$id")" "LAUFNUMMER + 1000"
done
pruefe "android-helfer.yml (tag) lädt die APK als Artefakt" enthaelt "$at" "name: android-helfer-apk"
pruefe "android-helfer.yml: kein pull_request_target" fehlt "$(code_ohne_kommentar "$ANDROIDHELFER")" "pull_request_target"

echo "==> ci-stufen: android-pruefung.yml"
# Der App-Lauf der Android-Hülle (LLH-1989, Entwurf D10): am PR und nach dem Merge auf `alpha`, nur
# bei Änderungen an der Hülle, ihren Skripten oder den gemeinsamen Fällen, nie Pflicht, nie
# signiert. Den Push fängt ein eigener Workflow (ADR-0048) und ruft dieselben Jobs; kein Job fragt
# nach dem Ereignis.
pruefe "android-pruefung.yml: pull_request und Aufruf" nur_ausloeser "$ANDROID" "pull_request workflow_call "
pruefe "android-pruefung-alpha.yml hört nur auf push" nur_ausloeser "$ANDROIDALPHA" "push "
pruefe "android-pruefung-alpha.yml: nur auf alpha" enthaelt "$(kopf_code "$ANDROIDALPHA")" "branches: [alpha]"
pruefe "android-pruefung-alpha.yml ruft android-pruefung.yml" \
  enthaelt "$(job "$ANDROIDALPHA" pruefung)" "uses: ./.github/workflows/android-pruefung.yml"
pruefe "android-pruefung-alpha.yml: Aufruf ohne if" test -z "$(job_if "$ANDROIDALPHA" pruefung)"
pruefe "android-pruefung-alpha.yml liest nur" test "$(code_ohne_kommentar "$ANDROIDALPHA" | grep -cE ': write')" = 0
for pfad in '"android/**"' '"src-tauri/faelle/**"' '"scripts/android/**"' '".github/workflows/android-pruefung.yml"'; do
  for datei in "$ANDROID" "$ANDROIDALPHA"; do
    pruefe "$(basename "$datei"): Pfadfilter $pfad" enthaelt "$(kopf_code "$datei")" "      - $pfad"
  done
done
pruefe "android-pruefung-alpha.yml: Pfadfilter für sich selbst" \
  enthaelt "$(kopf_code "$ANDROIDALPHA")" '      - ".github/workflows/android-pruefung-alpha.yml"'
pruefe "android-pruefung.yml: Gruppe je Ref mit Abbruch (Job-Ebene, auch im Aufruf)" \
  gleich "$(job_gruppe "$ANDROID" app)" "android-pruefung-\${{ github.ref }}|true"
for id in $(job_ids "$ANDROID"); do
  pruefe "android-pruefung.yml: Job $id ohne if" test -z "$(job_if "$ANDROID" "$id")"
  pruefe "android-pruefung.yml: Job $id läuft auf GitHub" enthaelt "$(job "$ANDROID" "$id")" "    runs-on: ubuntu-latest"
done
pruefe "android-pruefung.yml liest nur" test "$(code_ohne_kommentar "$ANDROID" | grep -cE ': write')" = 0
pruefe "android-pruefung.yml bekommt keine Geheimnisse" fehlt "$(code_ohne_kommentar "$ANDROID")" "secrets."
pruefe "android-pruefung.yml: App-Tests und Release-APK" \
  enthaelt "$(job "$ANDROID" app)" ":app:testDebugUnitTest :app:assembleRelease"
pruefe "android-pruefung.yml: Kotlin-Kern" enthaelt "$(job "$ANDROID" app)" "-p android/kern test"
pruefe "android-pruefung.yml: Helfer-App-Tests und Release-APK" \
  enthaelt "$(job "$ANDROID" app)" ":helfer:testDebugUnitTest :helfer:assembleRelease"
pruefe "android-pruefung.yml: Kern der Helfer-App" enthaelt "$(job "$ANDROID" app)" "-p android/helferkern test"
pruefe "android-pruefung.yml: Bilder der Helfer-App" enthaelt "$(job "$ANDROID" app)" "name: android-helfer-bilder"
pruefe "android-pruefung.yml: Bilder als android-bilder" enthaelt "$(job "$ANDROID" app)" "name: android-bilder"
pruefe "android-pruefung.yml: SDK über das Skript" enthaelt "$(job "$ANDROID" app)" "run: ./scripts/android/sdk-installieren.sh"
pruefe "Android-App ist kein Pflicht-Check" fehlt "$(cat "$SKRIPTE/ruleset-pruefen.sh")" "Android-App"

echo "==> ci-stufen: android.yml (APK)"
# Bau, Signatur und Ablage der APK (LLH-1989, Entwurf D9): aus artefakte.yml nach der Freigabe
# jedes Tags oder per Handstart; ein roter Bau hält das Release nicht auf. Ein Fehler fiele erst
# am nächsten Release oder an der ersten App auf, die kein Update bekommt.
pruefe "android.yml: Aufruf und Handstart" nur_ausloeser "$ANDROIDREL" "workflow_call workflow_dispatch "
pruefe "android.yml: Eingabe tag bei beiden Auslösern" test \
  "$(kopf_code "$ANDROIDREL" | grep -cE '^      tag:')" = 2
pruefe "android.yml: oben nur lesen" enthaelt "$(kopf_code "$ANDROIDREL")" "  contents: read"
pruefe "android.yml baut mit scripts/android/release-apk.sh" \
  enthaelt "$(job "$ANDROIDREL" bauen)" "./scripts/android/release-apk.sh --tag"
for geheim in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  pruefe "android.yml reicht $geheim an das Skript" \
    enthaelt "$(job "$ANDROIDREL" bauen)" "$geheim: \${{ secrets.$geheim }}"
  pruefe "android.yml: $geheim nur im Bau" \
    test "$(code_ohne_kommentar "$ANDROIDREL" | grep -c "secrets.$geheim")" = 1
done
pruefe "android.yml: Bau ohne Schreibrecht" fehlt "$(job "$ANDROIDREL" bauen)" "contents: write"
pruefe "android.yml: Release-Bau ohne Cache" fehlt "$(code_ohne_kommentar "$ANDROIDREL")" "cache: gradle"
pruefe "android.yml: ablegen nach dem Bau" enthaelt "$(job "$ANDROIDREL" ablegen)" "needs: [herkunft, bauen]"
pruefe "android.yml: Manifest aus android-kanal.mjs" \
  enthaelt "$(job "$ANDROIDREL" ablegen)" "node scripts/release/android-kanal.mjs --manifest"
pruefe "android.yml: Kanäle aus android-kanal.mjs" \
  enthaelt "$(job "$ANDROIDREL" ablegen)" "node scripts/release/android-kanal.mjs --kanaele-fuer"
k="$(job "$ANDROIDREL" kanal)"
pruefe "android.yml: kanal je Kanal eine Gruppe ohne Abbruch" \
  gleich "$(job_gruppe "$ANDROIDREL" kanal)" "android-kanal-\${{ matrix.kanal }}|false"
pruefe "android.yml: feste APK nach android-kanal.mjs, nur vorwärts (gegen den Kanal-Stand)" \
  enthaelt "$k" 'android-kanal.mjs --apk-ersetzen "$KANAL" --neu neu/android.json --alt alt/android.json'
pruefe "android.yml: Manifest im Kanal nach android-kanal.mjs" enthaelt "$k" "android-kanal.mjs --kanal"
pruefe "android.yml: Kanal-Release nie latest" enthaelt "$k" "--prerelease --latest=false"
# Ein zweiter Bau desselben Tags überschreibt die versionierte APK nie (andere sha256 als in den
# Kanälen); liegt sie schon da, schreibt der Lauf auch die Kanäle nicht fort.
a="$(job "$ANDROIDREL" ablegen)"
pruefe "android.yml: APK über apk-ablegen.sh" enthaelt "$a" "./scripts/android/apk-ablegen.sh --tag"
pruefe "android.yml: ablegen überschreibt nichts" fehlt "$(grep -Ev '^[[:space:]]*#' <<< "$a")" "--clobber"
pruefe "android.yml: Kanäle nur, wenn abgelegt" enthaelt "$a" 'ABGELEGT: ${{ steps.apk.outputs.abgelegt }}'
pruefe "android.yml: ohne Ablage keine Kanäle" enthaelt "$a" 'if [ "$ABGELEGT" != ja ]; then'
# Stabil hat ein eigenes Kanal-Release; `releases/latest/download/` stünde nach der Freigabe bis
# zum fertigen Bau leer.
pruefe "android.yml: kein Manifest unter latest" fehlt "$(code_ohne_kommentar "$ANDROIDREL")" "latest/download"
pruefe "android.yml: Kanal-Release android-stabil" enthaelt "$k" 'android-stabil) titel="Stabil"'
# Ein Tag außerhalb der drei Kanäle (`-rc.1`) wird übersprungen, nicht rot.
pruefe "android.yml: fremde Vorabtags übersprungen" enthaelt "$(job "$ANDROIDREL" bauen)" 'echo "bauen=nein" >> "$GITHUB_OUTPUT"'
pruefe "android.yml: ablegen nur nach einem Bau" enthaelt "$a" "if: \${{ needs.bauen.outputs.bauen == 'ja' }}"
pruefe "artefakte.yml: Job android ruft android.yml" enthaelt "$(job "$ART" android)" "uses: ./.github/workflows/android.yml"
pruefe "artefakte.yml: android erbt die Secrets" enthaelt "$(job "$ART" android)" "secrets: inherit"
pruefe "artefakte.yml: android nach freigeben" enthaelt "$(job "$ART" android)" "needs: [vorbereiten, freigeben]"
pruefe "artefakte.yml: android darf ans Release schreiben" enthaelt "$(job "$ART" android)" "contents: write"
android_if="$(job_if "$ART" android)"
for teil in "!cancelled()" "inputs.freigeben" "needs.freigeben.result == 'success'"; do
  pruefe "artefakte.yml: android nur wenn $teil" enthaelt "$android_if" "$teil"
done
pruefe "artefakte.yml: android für jeden Kanal" fehlt "$android_if" "needs.vorbereiten.outputs.vorab"
pruefe "artefakte.yml: freigeben wartet nicht auf android" \
  fehlt "$(job "$ART" freigeben | grep -E '^    needs:')" "android"

# Keine Action fürs JDK: eine Action außerhalb der Freigabeliste ließe `ci.yml` (über suiten.yml)
# und `artefakte.yml` (über android.yml) gar nicht starten (startup_failure an PR #1483).
for datei in "$SUITEN" "$ANDROID" "$ANDROIDREL"; do
  pruefe "$(basename "$datei"): keine Action fürs JDK" fehlt "$(code_ohne_kommentar "$datei")" "setup-java"
done
for datei in "$ANDROID" "$ANDROIDREL"; do
  pruefe "$(basename "$datei"): JDK über jdk-waehlen.sh" enthaelt "$(code_ohne_kommentar "$datei")" "run: ./scripts/android/jdk-waehlen.sh"
done

echo "==> ci-stufen: kein PR-Code neben Zugangsdaten (LLH-2210)"
# Ein Lauf am PR führt den Code des PRs aus (Bau, Tests, Skripte aus dem Arbeitsbaum). Was dort an
# Zugangsdaten liegt, kann der PR lesen: das Token der Release-App (Bypass auf `alpha`) darf es in
# keinem solchen Lauf geben, und kein Checkout lässt das `GITHUB_TOKEN` in `.git/config` liegen.
# Repariert wird nur im Kanal-Lauf (`migrationen-kanal.yml`), der den PR als Daten liest.

# Workflows im Kontext eines PRs: Auslöser `pull_request`/`pull_request_target` und alles, was sie
# über `uses: ./.github/workflows/…` aufrufen, auch mittelbar (`pr.yml` → `suiten.yml` → `e2e.yml`).
pr_workflows() { # <ordner>
  local ordner="$1" f ziel neu=1
  local -a menge=()
  for f in "$ordner"/*.yml; do
    if ausloeser "$f" | grep -qxE 'pull_request(_target)?' || grep -qE '^on:.*pull_request' "$f"; then
      menge+=("$f")
    fi
  done
  while [ "$neu" = 1 ]; do
    neu=0
    for f in ${menge[@]+"${menge[@]}"}; do
      while IFS= read -r ziel; do
        ziel="$ordner/$ziel"
        [ -f "$ziel" ] || continue
        if ! printf '%s\n' "${menge[@]}" | grep -qxF -- "$ziel"; then menge+=("$ziel"); neu=1; fi
      done < <(code_ohne_kommentar "$f" | sed -nE 's#^[[:space:]-]*uses:[[:space:]]*\./\.github/workflows/([^[:space:]@]+).*#\1#p')
    done
  done
  for f in ${menge[@]+"${menge[@]}"}; do basename "$f"; done | sort
}
# (a) Workflows im PR-Kontext, die ein App-Token erzeugen oder den Schlüssel der App lesen.
# Einzige Ausnahme (LLH-2210b, ADR-0131): `pflichtnummern.yml` erzeugt das Token der Prüf-App; was
# dort gilt, prüft der Abschnitt „Pflichtnummern nur von der Prüf-App“ (Umgebung, Reihenfolge,
# kein PR-Code). Die Release-App bleibt auch dort verboten.
PRUEF_WORKFLOW=pflichtnummern.yml
app_token_im_pr() { # <ordner>
  local f muster
  for f in $(pr_workflows "$1"); do
    muster='create-github-app-token|RELEASE_APP_|toJSON\([[:space:]]*secrets[[:space:]]*\)|secrets\['
    [ "$f" != "$PRUEF_WORKFLOW" ] || muster='RELEASE_APP_|toJSON\([[:space:]]*secrets[[:space:]]*\)|secrets\['
    if code_ohne_kommentar "$1/$f" | grep -qE "$muster"; then
      echo "$f"
    fi
  done
}
# (c) Je Checkout im PR-Kontext ohne `persist-credentials: false` eine Zeile „<datei>:<zeile>“. Ein
# Schritt ist ein Listeneintrag samt tiefer eingerückter Zeilen; Kommentare zählen nicht.
checkout_mit_zugang() { # <ordner>
  local f
  for f in $(pr_workflows "$1"); do
    awk -v datei="$f" '
      function schluss() { if (offen && checkout && !ohne) print datei ":" zeile; offen = 0 }
      /^[[:space:]]*(#.*)?$/ { next }
      {
        match($0, /^ */); einzug = RLENGTH
        if (offen && einzug <= strich) schluss()
        if (!offen && $0 ~ /^ *- /) { offen = 1; strich = einzug; checkout = 0; ohne = 0; zeile = NR }
        if (offen && $0 ~ /uses:[[:space:]]*actions\/checkout@/) checkout = 1
        if (offen && $0 ~ /^[[:space:]]*persist-credentials:[[:space:]]*false([[:space:]]|$)/) ohne = 1
      }
      END { schluss() }
    ' "$1/$f"
  done
}
# (b) `perl -…i` (an Ort und Stelle) ohne `--`: ein Dateiname wie `-e;BEGIN{…}` liefe als Programm
# (CI-02). Geprüft wird der perl-Aufruf bis zum nächsten `|`, `;` oder `&`, mit `-i` an beliebiger
# Stelle; `-M…`/`-m…`/`-I…` (Modul, Suchpfad) zählen nicht als Schalter. Je Fund
# „<datei>:<zeile>:<text>“; Kommentarzeilen zählen nicht.
perl_ohne_ende() { # <pfad>…
  grep -rnE --include='*.sh' --include='*.bash' --include='*.yml' \
    '(^|[^[:alnum:]_])perl[[:space:]]' "$@" 2> /dev/null \
    | grep -Ev '^[^:]+:[0-9]+:[[:space:]]*#' \
    | awk '{
        text = $0; sub(/^[^:]+:[0-9]+:/, "", text)
        if (!match(text, /(^|[^[:alnum:]_])perl[[:space:]][^|;&]*/)) next
        aufruf = substr(text, RSTART, RLENGTH) " "
        if (aufruf ~ /[[:space:]]-[0-9a-ln-zA-HJ-LN-Z]*i/ && aufruf !~ /[[:space:]]--[[:space:]]/) print
      }' || true
}
# (d) Workflows im PR-Kontext mit `statuses: write` (oder `write-all`), je Fund „<datei>:<job>“,
# im Kopf „<datei>:(kopf)“ (LLH-2368). Ein Status aus einem Lauf mit PR-Code ist fälschbar: der Code
# liest das Token aus dem Runner (gleicher Benutzer, `sudo`), auch wenn es nur ein anderer Schritt in
# der Umgebung hat. Die Pflichtnummern nimmt das Ruleset nur noch von der Prüf-App an; ohne dieses
# Recht kann ein PR auch keinen Status für einen Check ohne Quelle setzen.
STATUS_RECHT='^[[:space:]]*(statuses:[[:space:]]*write|permissions:[[:space:]]*write-all)([[:space:]]|$)'
# Einzige Ausnahme: der Status „Rust-Suite Wächter“ (LLH-2153), damit der Stand einen sterbenden
# Runner überlebt; `pr.yml` reicht das Recht an `suiten.yml` weiter (Label `voll`). Rest-Risiko R59.
STATUS_AUSNAHMEN=" pr.yml:suiten suiten.yml:rust "
statuses_im_pr() { # <ordner>
  local f id text
  for f in $(pr_workflows "$1"); do
    # Erst ganz lesen, dann suchen: ein `grep -q` am Ende einer Kette brächte den Erzeuger unter
    # `pipefail` per SIGPIPE zu Fall (wie bei `gq` weiter unten).
    text="$(kopf_code "$1/$f")"
    if grep -qE "$STATUS_RECHT" <<< "$text"; then echo "$f:(kopf)"; fi
    for id in $(job_ids "$1/$f"); do
      text="$(job "$1/$f" "$id" | grep -Ev '^[[:space:]]*#' || true)"
      if grep -qE "$STATUS_RECHT" <<< "$text"; then echo "$f:$id"; fi
    done
  done
}
ohne_ausnahme() { # liest Funde, gibt die ohne Ausnahme aus
  local z
  while IFS= read -r z; do
    [ -n "$z" ] || continue
    case "$STATUS_AUSNAHMEN" in *" $z "*) ;; *) echo "$z" ;; esac
  done
}

pruefe "PR-Kontext umfasst pr.yml, suiten.yml, e2e.yml und migrationen.yml" \
  test -n "$(pr_workflows "$WF" | tr '\n' ' ' | grep -E 'e2e\.yml.*migrationen\.yml.*pr\.yml.*suiten\.yml')"
pruefe "migrationen-kanal.yml gehört nicht zum PR-Kontext" fehlt "$(pr_workflows "$WF")" "migrationen-kanal.yml"
pruefe "(a) kein App-Token in einem Workflow im PR-Kontext" test -z "$(app_token_im_pr "$WF")"
pruefe "(a) der Kanal-Lauf erzeugt das App-Token weiter" enthaelt "$(code_ohne_kommentar "$MIGK")" "create-github-app-token"
pruefe "(b) kein perl -i ohne -- in scripts/ und den Workflows" test -z "$(perl_ohne_ende "$SKRIPTE" "$WF")"
pruefe "(c) jeder Checkout im PR-Kontext ohne Zugangsdaten" test -z "$(checkout_mit_zugang "$WF")"
befund="$(statuses_im_pr "$WF" | ohne_ausnahme | tr '\n' ' ')"
pruefe "(d) kein Workflow im PR-Kontext mit statuses: write${befund:+ (Funde: $befund)}" test -z "$befund"
pruefe "Gegenprobe (d): die Ausnahme wird gefunden (die Suche liest die echten Dateien)" \
  test "$(statuses_im_pr "$WF" | tr '\n' ' ')" = "pr.yml:suiten suiten.yml:rust "
# Die Ausnahme setzt nur ihren eigenen Status, keinen, der im Ruleset steht.
kontexte="$(code_ohne_kommentar "$SUITEN" | grep -oE 'context=("[^"]*"|[^[:space:]]+)' | sort -u | tr '\n' '|')"
pruefe "(d) suiten.yml setzt nur den Status „Rust-Suite Wächter …“" test "$kontexte" = 'context="$WAECHTER_KONTEXT"|'

# Negativproben: jede Regel schlägt an einem kleinen Gegenbeispiel an, sonst wäre sie wertlos.
probe="$(mktemp -d)"
cat > "$probe/pr-boese.yml" << 'EOF'
on:
  pull_request:
jobs:
  bauen:
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          fetch-depth: 0
          # persist-credentials: false
      - uses: actions/create-github-app-token@0000000000000000000000000000000000000000 # v3
      - run: ./scripts/check-all.sh
  aufruf:
    uses: ./.github/workflows/aufgerufen.yml
EOF
cat > "$probe/aufgerufen.yml" << 'EOF'
on:
  workflow_call:
jobs:
  innen:
    steps:
      - name: Checkout
        uses: actions/checkout@0000000000000000000000000000000000000000 # v7
EOF
cat > "$probe/pr-gut.yml" << 'EOF'
on:
  pull_request:
jobs:
  bauen:
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          persist-credentials: false
      - run: echo ok
EOF
cat > "$probe/kanal.yml" << 'EOF'
on:
  push:
jobs:
  pushen:
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
      - uses: actions/create-github-app-token@0000000000000000000000000000000000000000 # v3
EOF
pruefe "Gegenprobe: PR-Kontext folgt dem Aufruf, ohne Push-Workflow" \
  test "$(pr_workflows "$probe" | tr '\n' ' ')" = "aufgerufen.yml pr-boese.yml pr-gut.yml "
pruefe "Gegenprobe (a): App-Token im PR-Workflow fällt auf, im Push-Workflow nicht" \
  test "$(app_token_im_pr "$probe" | tr '\n' ' ')" = "pr-boese.yml "
for z in 'ALLE: ${{ toJSON(secrets) }}' 'S: ${{ secrets[format('"'"'{0}_KEY'"'"', '"'"'X'"'"')] }}'; do
  printf 'on:\n  pull_request:\njobs:\n  j:\n    env:\n      %s\n' "$z" > "$probe/pr-geheim.yml"
  pruefe "Gegenprobe (a): Geheimnisse über ${z%%:*} fallen auf" enthaelt "$(app_token_im_pr "$probe")" "pr-geheim.yml"
done
rm -f "$probe/pr-geheim.yml"
pruefe "Gegenprobe (c): Checkout mit Zugangsdaten fällt auf, auch im aufgerufenen und mit Kommentar" \
  test "$(checkout_mit_zugang "$probe" | tr '\n' ' ')" = "aufgerufen.yml:6 pr-boese.yml:6 "
p=perl
printf '%s -pi -e %s "$f"\n' "$p" "'s/a/b/'" > "$probe/boese.sh"
printf 'X=1 %s -0 -i.bak -pe %s "$f"\n' "$p" "'s/a/b/'" >> "$probe/boese.sh"
printf '%s -pi -e %s -- "$f"\n' "$p" "'s/a/b/'" > "$probe/gut.sh"
printf '# %s -pi -e %s "$f"\n' "$p" "'s/a/b/'" >> "$probe/gut.sh"
printf '%s -ne %s "$f"\n' "$p" "'print'" >> "$probe/gut.sh"
printf '%s -ne %s "$f" | grep -i x\n' "$p" "'print'" >> "$probe/gut.sh"
printf '%s -Ilib -MList::Util -e 1\n' "$p" >> "$probe/gut.sh"
printf '%s -pe %s -i "$f"\n' "$p" "'s/a/b/'" >> "$probe/boese.sh"
pruefe "Gegenprobe (b): perl -i ohne -- fällt auf, auch hinter dem Programm; mit -- oder im Kommentar nicht" \
  test "$(perl_ohne_ende "$probe" | cut -d: -f1,2 | sed "s#^$probe/##" | tr '\n' ' ')" = "boese.sh:1 boese.sh:2 boese.sh:3 "
printf 'on:\n  pull_request:\npermissions: write-all\njobs:\n  a:\n    steps: []\n' > "$probe/pr-alles.yml"
printf 'on: [pull_request]\njobs:\n  a:\n    permissions:\n      # statuses: write\n      contents: read\n  b:\n    permissions:\n      statuses:   write\n' > "$probe/pr-status.yml"
printf 'on:\n  push:\njobs:\n  a:\n    permissions:\n      statuses: write\n' > "$probe/kanal-status.yml"
printf 'on:\n  pull_request:\njobs:\n  suiten:\n    permissions:\n      statuses: write\n' > "$probe/pr.yml"
pruefe "Gegenprobe (d): statuses: write und write-all im PR-Kontext fallen auf, im Push und im Kommentar nicht" \
  test "$(statuses_im_pr "$probe" | tr '\n' ' ')" = "pr-alles.yml:(kopf) pr-status.yml:b pr.yml:suiten "
pruefe "Gegenprobe (d): nur die vereinbarte Ausnahme fällt heraus" \
  test "$(statuses_im_pr "$probe" | ohne_ausnahme | tr '\n' ' ')" = "pr-alles.yml:(kopf) pr-status.yml:b "
rm -rf "$probe"

# Die einzelnen Stellen (LLH-2210): der PR-Lauf meldet nur Status und führt nichts aus dem PR aus.
m="$(code_ohne_kommentar "$MIG")"
pruefe "migrationen.yml: kein Rückfall auf die Skripte des PRs" fehlt "$m" 'elif [ -f scripts/'
pruefe "migrationen.yml: kein Skript aus dem Arbeitsbaum kopiert" fehlt "$m" 'cp scripts/'
pruefe "migrationen.yml: API-Routen mit dem Skript des Ziel-Branches auf dem PR-Baum" \
  enthaelt "$m" '"$skript" "$GITHUB_WORKSPACE" --basis "origin/$BASIS"'
pruefe "migrationen.yml: Bausteine der Skripte (lib/) ebenfalls vom Ziel-Branch" \
  enthaelt "$m" 'git show "origin/$BASIS:scripts/lib/$baustein" > "$pruefung/lib/$baustein"'
pruefe "migrationen.yml: kein Autofix mehr" fehlt "$m" "migrationen-autofix.sh"
pruefe "migrationen.yml: schreibt keine Kommentare (pull-requests: write)" fehlt "$m" "pull-requests: write"
# Ein Schritt eines Jobs nach Namen (ohne die Zeile davor), leer, wenn es ihn nicht gibt.
schritt() { # <datei> <job> <name>
  job "$1" "$2" | awk -v name="$3" '
    /^ *- / { match($0, /^ */); e = RLENGTH; an = 0 }
    /^ *- name: / { z = $0; sub(/^ *- name: */, "", z); an = (z == name) }
    /^ *[^ -]/ { match($0, /^ */); if (RLENGTH <= e) an = 0 }
    an { print }
  '
}
u="$(schritt "$MIGK" offene-prs "Rote PRs umnummerieren (ohne Token)")"
pruefe "migrationen-kanal.yml: umnummeriert wird ohne Push" enthaelt "$u" "migrationen-autofix.sh --nur-vorbereiten"
pruefe "migrationen-kanal.yml: Umnummerieren ohne jedes Token" fehlt "$u" "TOKEN"
pu="$(schritt "$MIGK" offene-prs "Umnummerierte PRs pushen")"
pruefe "migrationen-kanal.yml: der Push-Schritt bekommt das Token der Prüf-App" \
  enthaelt "$pu" 'APP_TOKEN: ${{ steps.pruef-token.outputs.token }}'
pruefe "migrationen-kanal.yml: der Push-Schritt pusht nur" enthaelt "$pu" "migrationen-autofix.sh --nur-pushen"
# Seit LLH-2211 (ADR-0132) liegt der Schlüssel der Release-App nur im Environment `release`; der
# Kanal-Lauf (Environment `pruefung`) nennt ihn nicht mehr, auch nicht im Übergang.
pruefe "migrationen-kanal.yml: keine Release-App mehr" fehlt "$(code_ohne_kommentar "$MIGK")" "RELEASE_APP_"
r="$(schritt "$SUITEN" rust "Rust-Suite")"
pruefe "suiten.yml: Rust-Suite über check-all.sh" enthaelt "$r" './scripts/check-all.sh --nur "$buendel"'
# Zusammen fahren die Teile das ganze Bündel `rust` (4 15 19): rest, seeds, Anteile (LLH-2484).
pruefe "suiten.yml: rest fährt rust-rest" enthaelt "$r" 'rest) buendel=rust-rest ;;'
pruefe "suiten.yml: seeds fährt dev-seeds" enthaelt "$r" 'seeds) buendel=dev-seeds ;;'
pruefe "suiten.yml: die Anteile fahren rust-tests" enthaelt "$r" '*) buendel=rust-tests ;;'
pruefe "suiten.yml: Rust-Suite ohne GH_TOKEN (der Melder hält es)" fehlt "$r" "GH_TOKEN"
pruefe "Gegenprobe: der Melder-Schritt hat das Token (schritt liest den richtigen Block)" \
  enthaelt "$(schritt "$SUITEN" rust "Wächter-Melder starten")" "GH_TOKEN: \${{ github.token }}"

echo "==> ci-stufen: Pflichtnummern nur von der Prüf-App (LLH-2210b, ADR-0131)"
# Die Pflicht-Checks `Migrationsnummern` und `ADR-Nummern` setzt die Prüf-App aus einem
# `pull_request_target`-Lauf mit Code vom Ziel-Branch. Was ihn sicher macht, steht nur in der Form
# des Workflows; jede Lockerung wäre still: ein PR setzte sich die Pflicht-Checks wieder selbst.

# Die Schritte eines Jobs, deren Block <text> enthält (und, falls angegeben, auch <text2>), je
# Zeile ihr Name (ohne Namen: `uses:` bzw. `id:` des Schritts). Kommentare zählen nicht.
schritte_mit() { # <datei> <job> <text> [<text2>]
  job "$1" "$2" | grep -Ev '^[[:space:]]*#' | awk -v text="$3" -v text2="${4:-}" '
    function schluss() {
      if (offen && (text == "" || index(block, text)) && (text2 == "" || index(block, text2)))
        print (name != "" ? name : alt)
      offen = 0
    }
    /^      - / { schluss(); offen = 1; block = ""; name = ""; alt = "" }
    offen && /^      [- ] *name: / && name == "" { z = $0; sub(/^ *-? *name: */, "", z); name = z }
    offen && /^      [- ] *(uses|id): / && alt == "" { z = $0; sub(/^ *-? */, "", z); alt = z }
    offen { block = block "\n" $0 }
    END { schluss() }
  '
}
# Name des letzten Schritts eines Jobs (ohne Namen: `uses:` bzw. `id:`).
letzter_schritt() { # <datei> <job>
  schritte_mit "$1" "$2" "" | tail -1
}
# Der Inhalt aller `run:`-Blöcke einer Datei, Zeile für Zeile. Kommentare im Skript bleiben drin:
# GitHub ersetzt `${{ … }}` auch dort, bevor die Shell sie sieht.
# grep -q, das erst die ganze Eingabe liest: Ein grep -q am Ende einer Kette beendet sich beim
# ersten Treffer, der Erzeuger davor schreibt dann in eine geschlossene Pipe und endet unter
# `pipefail` mit SIGPIPE (in CI beobachtet: Gegenprobe kippte zufällig).
gq() { local eingabe; eingabe="$(cat)"; grep -q "$@" <<< "$eingabe"; }

run_bloecke() { # <datei>
  awk '
    function einzug(z) { match(z, /^ */); return RLENGTH }
    im && $0 !~ /^[[:space:]]*$/ && einzug($0) <= tiefe { im = 0 }
    im { print; next }
    /^[[:space:]]*(- )?run:/ {
      z = $0; tiefe = einzug(z)
      sub(/^[[:space:]]*(- )?run:[[:space:]]*/, "", z)
      if (z ~ /^[|>][-+]?[[:space:]]*$/) im = 1; else print z
    }
  ' "$1"
}
# Workflows mit Auslöser `pull_request_target`, je Zeile einer.
mit_pr_target() { # <ordner>
  local f
  for f in "$1"/*.yml; do
    if ausloeser "$f" | gq -x pull_request_target || grep -qE '^on:.*pull_request_target' "$f"; then
      basename "$f"
    fi
  done
}
# Jobs, die ein Token der Prüf-App erzeugen (ihr Schlüssel oder ihre Client-ID an `client-id:`),
# ohne `environment: pruefung`; je Zeile „<datei>:<job>“. Im Kopf statt in einem Job:
# „<datei>:(kopf)“. Die Variable allein abzufragen (`vars.PRUEF_APP_CLIENT_ID == ''`) zählt nicht.
PRUEF_APP_ZUGANG='secrets\.PRUEF_APP_|client-id:[^#]*PRUEF_APP_CLIENT_ID'
# Ausnahme (LLH-2427): ein Aufrufer (`uses: ./.github/workflows/<ziel>`), der genau
# `PRUEF_APP_PRIVATE_KEY: ${{ secrets.PRUEF_APP_PRIVATE_KEY }}` weiterreicht und sonst nichts von
# der Prüf-App nennt, an einen Workflow, dessen Jobs mit dem Schlüssel `environment: pruefung`
# tragen (das prüft dieselbe Regel dort). Ein Aufrufer kann selbst kein Environment tragen.
pruef_app_weitergabe() { # <datei> <job>
  local j ziel
  j="$(job "$1" "$2" | grep -Ev '^[[:space:]]*#')"
  ziel="$(sed -nE 's#^    uses:[[:space:]]*\./\.github/workflows/([^[:space:]@]+).*#\1#p' <<< "$j" | head -1)"
  [ -n "$ziel" ] && [ -f "$(dirname "$1")/$ziel" ] || return 1
  grep -E "$PRUEF_APP_ZUGANG" <<< "$j" \
    | gq -vxE '      PRUEF_APP_PRIVATE_KEY: \$\{\{ secrets\.PRUEF_APP_PRIVATE_KEY \}\}[[:space:]]*' && return 1
  for j in $(job_ids "$(dirname "$1")/$ziel"); do
    job "$(dirname "$1")/$ziel" "$j" | grep -Ev '^[[:space:]]*#' | gq -E 'secrets\.PRUEF_APP_PRIVATE_KEY' \
      && job "$(dirname "$1")/$ziel" "$j" | gq -xE '    environment: pruefung[[:space:]]*' && return 0
  done
  return 1
}
pruef_app_ohne_umgebung() { # <ordner>
  local f id
  for f in "$1"/*.yml; do
    if kopf_code "$f" | gq -E "$PRUEF_APP_ZUGANG"; then echo "$(basename "$f"):(kopf)"; fi
    for id in $(job_ids "$f"); do
      if job "$f" "$id" | grep -Ev '^[[:space:]]*#' | gq -E "$PRUEF_APP_ZUGANG" \
        && ! job "$f" "$id" | gq -xE '    environment: pruefung[[:space:]]*' \
        && ! pruef_app_weitergabe "$f" "$id"; then
        echo "$(basename "$f"):$id"
      fi
    done
  done
}
# Das Job-`if` schließt Forks aus, und zwar so, dass nichts die Bedingung aufweicht: kein `||`,
# keine Klammern, kein `${{`, und die Bedingung steht wörtlich als ein Glied einer `&&`-Kette.
FORK_BEDINGUNG='github.event.pull_request.head.repo.full_name == github.repository'
fork_if_exakt() { # <job-if>
  local teil
  case "$1" in *'||'* | *'('* | *')'* | *'${{'*) return 1 ;; esac
  while IFS= read -r teil; do
    teil="$(sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//' <<< "$teil")"
    [ "$teil" = "$FORK_BEDINGUNG" ] && return 0
  done < <(sed 's/&&/\n/g' <<< "$1")
  return 1
}
# Aufrufe der Prüfskripte (und das Ausgeben ihrer Ausgabe) außerhalb einer `stop-commands`-Klammer
# mit Zufallstoken desselben Schritts, je Fund „<zeile>: <text>“. Die Ausgabe nennt Dateinamen aus
# dem PR; ohne Klammer würde eine Zeile wie `::add-mask::…` darin ein Workflow-Befehl (B7).
# Ein Aufruf steht am Anfang eines Befehls; als Argument oder in `[ -f … ]` zählt der Pfad nicht.
SKRIPT_AUFRUF='(^[[:space:]]*|[;&|][[:space:]]*|(then|else|do)[[:space:]]+)(bash "\$skript"|scripts/(check-migrationen|check-adr-nummern|migrationen-autofix)\.sh|cat "\$roh")([[:space:]]|$)'
ohne_sperre() { # <datei>
  AUFRUF="$SKRIPT_AUFRUF" awk '
    /^      - / { sperre = 0; an = 0 }
    /^[[:space:]]*#/ { next }
    /^[[:space:]]*sperre="\$\(od -An -N16 -tx1 \/dev\/urandom \| tr -d / { sperre = 1; next }
    sperre && /^[[:space:]]*echo "::stop-commands::\$sperre"[[:space:]]*$/ { an = 1; next }
    /^[[:space:]]*echo "::\$sperre::"[[:space:]]*$/ { an = 0; next }
    $0 ~ ENVIRON["AUFRUF"] && $0 !~ /^[[:space:]]*echo / && !an { print NR ": " $0 }
  ' "$1"
}
# Aufrufe der Prüfskripte mit einem Kurznamen als Basis (`origin/<branch>`): ein Tag gleichen
# Namens ginge in Git dem Remote-Branch vor (B2). Je Fund die Zeile.
basis_kurzname() { # <datei>
  code_ohne_kommentar "$1" | grep -E "$SKRIPT_AUFRUF" | grep -vE '^[[:space:]]*echo ' \
    | grep -E '(^|[^/[:alnum:]_])origin/' || true
}
BASIS_EINDEUTIG='rev-parse --verify[^|]*"refs/remotes/origin/\$[a-z_]+\^\{commit\}"'
# Schritte, die ein App-Token in der Umgebung haben und es über `$GITHUB_ENV`/`$GITHUB_PATH` an
# spätere Schritte weiterreichen könnten; je Fund „<job>:<schritt>“.
token_in_umgebungsdatei() { # <datei>
  local id s
  for id in $(job_ids "$1"); do
    for s in GITHUB_ENV GITHUB_PATH; do
      schritte_mit "$1" "$id" "-token.outputs.token" "$s" | sed "s/^/$id:/"
    done
  done
}
# Ausführung von etwas anderem als dem Prüfskript des Ziel-Branches: Auschecken, Arbeitsbaum,
# Werkzeuge, die Code laden, Inhalte aus Git als Text (`git show`, `cat-file -p`), `eval`,
# Punkt-Einbinden, Shell-Aufrufe außer `bash "$skript"`.
AUSFUEHRUNG='(^|[^[:alnum:]_-])(git[[:space:]]+(checkout|switch|worktree|restore|reset|read-tree|checkout-index|archive|stash|show)|cat-file[[:space:]]+-p|eval|pnpm|npm|npx|yarn|cargo|node|python3?|make|source|uses:[[:space:]]*\./)([^[:alnum:]_-]|$)|\|[[:space:]]*(ba|da|z|k)?sh([^[:alnum:]_-]|$)|chmod|(^[[:space:]]*|[;&|][[:space:]]*)\.[[:space:]]+[^[:space:]]'
shell_aufrufe() { # <code>
  grep -oE '(^|[^[:alnum:]_.-])(ba|da|z|k)?sh[[:space:]]+[^[:space:]]+' <<< "$1" \
    | sed -E 's/^[^[:alpha:]]//' | grep -vxF 'bash "$skript"' || true
}

# Befunde gegen die Form von `pflichtnummern.yml`, je Zeile ein Stichwort; leer = in Ordnung.
pflicht_befunde() { # <datei>
  local f="$1" code id p s
  code="$(code_ohne_kommentar "$f")"
  [ "$(ausloeser "$f" | tr '\n' ' ')" = "pull_request_target " ] || echo ausloeser
  enthaelt "$(kopf_code "$f")" "types: [opened, synchronize, reopened, edited]" || echo ereignisse
  enthaelt "$(kopf_code "$f")" 'group: pflichtnummern-${{ github.event.pull_request.number }}' || echo gruppe
  enthaelt "$(kopf_code "$f")" "cancel-in-progress: true" || echo abbruch
  # Jeder Checkout holt den Ziel-Branch; nie den Kopf oder den Merge-Ref des PRs.
  if grep -E '^[[:space:]]*ref:' <<< "$code" \
    | gq -vxE '[[:space:]]*ref: \$\{\{ github\.event\.pull_request\.base\.ref \}\}[[:space:]]*'; then
    echo checkout-ref
  fi
  enthaelt "$code" 'ref: ${{ github.event.pull_request.base.ref }}' || echo checkout-ref
  # Nichts aus dem Baum des PRs: kein Auschecken, kein Arbeitsbaum, kein Werkzeug, das Code lädt.
  grep -qE "$AUSFUEHRUNG" <<< "$code" && echo ausfuehrung
  [ -z "$(shell_aufrufe "$code")" ] || echo shell-aufruf
  # Ausdrücke nur über `env:`; in einem `run:` würde ein Titel oder Branch-Name zu Shell-Code.
  run_bloecke "$f" | gq -F '${{' && echo ausdruck-in-run
  # Schreibrechte nur über das App-Token (`permission-…`), nie für das GITHUB_TOKEN.
  if grep -E '^[[:space:]]+[a-z-]+:[[:space:]]*write' <<< "$code" | gq -vE '^[[:space:]]+permission-'; then
    echo schreibrecht
  fi
  [ -z "$(ohne_sperre "$f")" ] || echo sperre
  [ -z "$(basis_kurzname "$f")" ] || echo basis-kurzname
  grep -qE "$BASIS_EINDEUTIG" <<< "$code" || echo basis-kurzname
  [ "$(job_ids "$f" | tr '\n' ' ')" = "pruefen setzen " ] || echo jobs
  for id in $(job_ids "$f"); do
    fork_if_exakt "$(job_if "$f" "$id")" || echo "fork:$id"
  done
  [ -z "$(token_in_umgebungsdatei "$f")" ] || echo token-umgebung
  # `pruefen` liest den PR und sieht den Schlüssel nie (B4).
  p="$(job "$f" pruefen | grep -Ev '^[[:space:]]*#')"
  grep -qE '^    environment:' <<< "$p" && echo umgebung:pruefen
  grep -qE 'secrets\.|create-github-app-token' <<< "$p" && echo schluessel:pruefen
  # Gleicher Kopf in PRs gegen mehrere Ziel-Branches: gegen jeden prüfen (B3a).
  enthaelt "$p" '/pulls?state=open' || echo basen
  # `setzen` hält den Schlüssel, holt nichts aus dem PR und setzt nur.
  s="$(job "$f" setzen | grep -Ev '^[[:space:]]*#')"
  grep -qxE '    environment: pruefung[[:space:]]*' <<< "$s" || echo umgebung:setzen
  grep -qxE '    needs: pruefen[[:space:]]*' <<< "$s" || echo needs:setzen
  grep -qE 'actions/checkout|git[[:space:]]+fetch|refs/pull/|refs/pr/' <<< "$s" && echo kopf:setzen
  [ "$(schritte_mit "$f" setzen '${{ steps.pruef-token.outputs.token' | tr '\n' '|')" = "Checks setzen|" ] \
    || echo token-schritt
  [ "$(letzter_schritt "$f" setzen)" = "Checks setzen" ] || echo letzter-schritt
  enthaelt "$s" "permission-checks: write" || echo token-recht
  enthaelt "$s" 'success | failure) ;;' || echo ergebnis-ungeprueft
  return 0
}

pruefe "pull_request_target nur in pflichtnummern.yml" test "$(mit_pr_target "$WF" | tr '\n' ' ')" = "pflichtnummern.yml "
pruefe "Schlüssel der Prüf-App nur in Jobs mit environment: pruefung" test -z "$(pruef_app_ohne_umgebung "$WF")"
befunde="$(pflicht_befunde "$PFLICHT")"
pruefe "pflichtnummern.yml: Form in Ordnung${befunde:+ (Befunde: $(tr '\n' ' ' <<< "$befunde"))}" test -z "$befunde"
pruefe "pflichtnummern.yml: nur PRs gegen die drei Kanal-Branches" enthaelt "$(kopf_code "$PFLICHT")" "branches: [main, beta, alpha]"
pruefe "pflichtnummern.yml: der Kopf kommt nur als Objekte" enthaelt "$(code_ohne_kommentar "$PFLICHT")" '+refs/pull/$NR/head:refs/pr/kopf'
pruefe "pflichtnummern.yml: Checks als Check-Run (keine Status-API)" fehlt "$(code_ohne_kommentar "$PFLICHT")" "/statuses/"
cs="$(schritt "$PFLICHT" setzen "Checks setzen")"
pruefe "pflichtnummern.yml: Checks setzen schreibt Check-Runs" enthaelt "$cs" '/check-runs"'
pruefe "pflichtnummern.yml: Check-Run Migrationsnummern" enthaelt "$cs" "setzen Migrationsnummern"
pruefe "pflichtnummern.yml: Check-Run ADR-Nummern" enthaelt "$cs" "setzen ADR-Nummern"
pruefe "pflichtnummern.yml: der Bericht ist gekappt" enthaelt "$cs" ':0:60000}'
pp="$(schritt "$PFLICHT" pruefen "Pflichtnummern prüfen (ohne Token)")"
pruefe "pflichtnummern.yml: Steuerzeichen im Bericht ersetzt (B6)" enthaelt "$pp" "LC_ALL=C sed 's/[[:cntrl:]]/?/g'"
pruefe "pflichtnummern.yml: Bericht vor dem Einrücken und danach gekappt (B6)" \
  test "$(grep -cE 'head -c [0-9]+' <<< "$pp")" -ge 2
# Kein Übergang mehr (LLH-2368, docs/betrieb/pruef-app.md): ohne Variable ist der Lauf rot, nie
# still grün und nie mit einem Rückfall auf Commit-Status, die das Ruleset nicht mehr annimmt.
pruefe "pflichtnummern.yml: setzen hängt nicht an der Variable" \
  fehlt "$(job_if "$PFLICHT" setzen)" "PRUEF_APP_CLIENT_ID"
pruefe "pflichtnummern.yml: ohne Variable rot mit Hinweis" \
  enthaelt "$(schritt "$PFLICHT" setzen "Prüf-App eingerichtet")" '[ -n "$CLIENT_ID" ] || { echo "::error::'
pruefe "migrationen.yml: setzt keinen Status" fehlt "$(code_ohne_kommentar "$MIG")" "/statuses/"
pruefe "migrationen.yml: kein statuses: write" fehlt "$(code_ohne_kommentar "$MIG")" "statuses:"
for datei in "$MIG" "$MIGK" "$PFLICHT"; do
  pruefe "$(basename "$datei"): kein Übergangszweig ohne Prüf-App" \
    test -z "$(code_ohne_kommentar "$datei" | grep -E "vars\.PRUEF_APP_CLIENT_ID[[:space:]]*[!=]=" || true)"
done

# Kanal-Lauf: der Schlüssel liegt hier im selben Job wie der Arbeitsbaum des Autofix (Rest-Risiko
# R59). Begrenzt wird, was ein Token kann und wann es entsteht (B4), was die Ausgabe darf (B7),
# gegen welche Basis geprüft wird (B2, B3a) und wer einen Check bekommt (B5).
mk="$(job "$MIGK" offene-prs)"
mkc="$(grep -Ev '^[[:space:]]*#' <<< "$mk")"
pruefe "migrationen-kanal.yml: Job im Environment pruefung" test -n "$(grep -xE '    environment: pruefung[[:space:]]*' <<< "$mk" || true)"
pruefe "migrationen-kanal.yml: Push-Token der Prüf-App nur mit Inhalts- und PR-Recht" \
  enthaelt "$(tr -d ' \n' <<< "$mkc")" "id:pruef-tokenif:steps.umnummerieren.outputs.bereit!=''&&steps.umnummerieren.outputs.bereit!='0'with:client-id:\${{vars.PRUEF_APP_CLIENT_ID}}private-key:\${{secrets.PRUEF_APP_PRIVATE_KEY}}permission-contents:writepermission-pull-requests:write-"
pruefe "migrationen-kanal.yml: Check-Token der Prüf-App nur mit checks: write" \
  enthaelt "$(tr -d ' \n' <<< "$mkc")" "with:client-id:\${{vars.PRUEF_APP_CLIENT_ID}}private-key:\${{secrets.PRUEF_APP_PRIVATE_KEY}}permission-checks:write-name:Ergebnissesetzen"
pruefe "migrationen-kanal.yml: ohne Prüf-App sofort rot" \
  test "$(schritte_mit "$MIGK" offene-prs "" | head -1)" = "Prüf-App eingerichtet" -a \
  -n "$(schritt "$MIGK" offene-prs "Prüf-App eingerichtet" | grep -F '[ -n "$CLIENT_ID" ] || { echo "::error::' || true)"
pruefe "migrationen-kanal.yml: das Push-Token nur im Push" \
  test "$(schritte_mit "$MIGK" offene-prs '${{ steps.pruef-token.outputs.token' | tr '\n' '|')" = "Umnummerierte PRs pushen|"
pruefe "migrationen-kanal.yml: das Check-Token nur beim Setzen" \
  test "$(schritte_mit "$MIGK" offene-prs 'steps.pruef-checks-token.outputs.token' | tr '\n' '|')" = "Ergebnisse setzen|"
# Jedes Token entsteht erst nach dem Umnummerieren; die Bot-Identität braucht keins.
n_um="$(grep -nF -- '- name: Rote PRs umnummerieren (ohne Token)' <<< "$mk" | cut -d: -f1)"
n_tok="$(grep -nE '^[^#]*create-github-app-token' <<< "$mk" | head -1 | cut -d: -f1)"
pruefe "migrationen-kanal.yml: kein Token vor dem Umnummerieren (B4)" \
  test -n "$n_um" -a -n "$n_tok" -a "${n_tok:-0}" -gt "${n_um:-0}"
pruefe "migrationen-kanal.yml: Bot-Identität ohne Token" fehlt "$(schritt "$MIGK" offene-prs "Bot-Identität")" "token"
pruefe "migrationen-kanal.yml: kein Token über GITHUB_ENV/GITHUB_PATH" test -z "$(token_in_umgebungsdatei "$MIGK")"
pr_runde="$(schritt "$MIGK" offene-prs "Jeden offenen PR gegen diesen Branch prüfen")"
pruefe "migrationen-kanal.yml: die Prüfrunde setzt keinen Status" fehlt "$pr_runde" "/statuses/"
pruefe "migrationen-kanal.yml: die Prüfrunde setzt keinen Check" fehlt "$pr_runde" "/check-runs"
pruefe "Gegenprobe: die Prüfrunde ist gelesen" enthaelt "$pr_runde" "scripts/check-adr-nummern.sh"
pruefe "migrationen-kanal.yml: Basis eindeutig aufgelöst (B2)" \
  test -n "$(grep -E "$BASIS_EINDEUTIG" <<< "$mkc" || true)" -a -z "$(basis_kurzname "$MIGK")"
pruefe "migrationen-kanal.yml: Skriptausgabe in stop-commands (B7)" test -z "$(ohne_sperre "$MIGK")"
pruefe "migrationen-kanal.yml: Kopf in PRs gegen mehrere Ziel-Branches (B3a)" enthaelt "$pr_runde" '/pulls?state=open'
# Ein Fork-PR bekommt keinen Pflicht-Check, auch nicht nach einem Push (B5): übersprungen wird,
# bevor sein Kopf geholt wird.
kanal_fork_befund() { # <datei>
  local r n_fork n_holen
  r="$(schritt "$1" offene-prs "Jeden offenen PR gegen diesen Branch prüfen" | grep -Ev '^[[:space:]]*#')"
  n_fork="$(grep -nF 'if [ "$repo" != "$GITHUB_REPOSITORY" ]; then' <<< "$r" | head -1 | cut -d: -f1)"
  n_holen="$(grep -nF '"+refs/pull/$nr/head:' <<< "$r" | head -1 | cut -d: -f1)"
  if [ -z "$n_fork" ] || [ -z "$n_holen" ] || [ "$n_fork" -gt "$n_holen" ]; then echo fork; return 0; fi
  sed -n "$((n_fork + 1)),$((n_fork + 2))p" <<< "$r" | gq 'continue' || echo fork-weiter
}
pruefe "migrationen-kanal.yml: Fork-PRs übersprungen (B5)" test -z "$(kanal_fork_befund "$MIGK")"
es="$(schritt "$MIGK" offene-prs "Ergebnisse setzen")"
pruefe "migrationen-kanal.yml: mit Prüf-App Check-Runs" enthaelt "$es" '/check-runs"'
pruefe "migrationen-kanal.yml: kein Status mehr (LLH-2368)" fehlt "$(code_ohne_kommentar "$MIGK")" "/statuses/"
pruefe "migrationen-kanal.yml: kein statuses: write" fehlt "$(code_ohne_kommentar "$MIGK")" "statuses:"
for datei in "$RULESET" "$STAU"; do
  pruefe "$(basename "$datei"): reicht PRUEF_APP_ID an ruleset-pruefen.sh" \
    enthaelt "$(code_ohne_kommentar "$datei")" 'PRUEF_APP_ID: ${{ vars.PRUEF_APP_ID }}'
done

# Gegenproben: jede Regel schlägt an einem kleinen Gegenbeispiel an.
probe="$(mktemp -d)"
cat > "$probe/pflichtnummern.yml" << 'PROBE'
on:
  pull_request_target:
    types: [opened, synchronize]
permissions:
  contents: write
jobs:
  pruefen:
    if: github.event.pull_request.head.repo.full_name == github.repository || true
    runs-on: ubuntu-latest
    environment: pruefung
    steps:
      - uses: actions/create-github-app-token@0000000000000000000000000000000000000000 # v3
        id: pruef-token
        with:
          client-id: ${{ vars.PRUEF_APP_CLIENT_ID }}
          private-key: ${{ secrets.PRUEF_APP_PRIVATE_KEY }}
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          persist-credentials: false
      - name: Prüfen
        run: |
          echo "${{ github.event.pull_request.title }}"
          git show refs/pr/kopf:x.sh > /tmp/x; bash /tmp/x
          eval "$(cat /tmp/x)"
          skript=scripts/check-migrationen.sh
          bash "$skript" "origin/$BASIS" HEAD
  setzen:
    if: (github.event.pull_request.head.repo.full_name == github.repository)
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: ${{ github.event.pull_request.base.ref }}
      - name: Checks setzen
        env:
          GH_TOKEN: ${{ steps.pruef-token.outputs.token }}
        run: |
          echo "GH_TOKEN=$GH_TOKEN" >> "$GITHUB_ENV"
          gh api repos/x/check-runs
      - name: Danach
        env:
          T: ${{ steps.pruef-token.outputs.token }}
        run: echo nach
  drittens:
    runs-on: ubuntu-latest
PROBE
cat > "$probe/anderer.yml" << 'PROBE'
on: [pull_request_target]
jobs:
  j:
    steps:
      - uses: actions/create-github-app-token@0000000000000000000000000000000000000000 # v3
        with:
          client-id: ${{ vars.PRUEF_APP_CLIENT_ID }}
          private-key: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
PROBE
pruefe "Gegenprobe: pull_request_target außerhalb von pflichtnummern.yml fällt auf" \
  test "$(mit_pr_target "$probe" | tr '\n' ' ')" = "anderer.yml pflichtnummern.yml "
pruefe "Gegenprobe: Prüf-App ohne environment fällt auf" \
  test "$(pruef_app_ohne_umgebung "$probe" | tr '\n' ' ')" = "anderer.yml:j "
pruefe "Gegenprobe (a): Release-App fällt auch in pflichtnummern.yml auf, die Prüf-App dort nicht" \
  test "$(app_token_im_pr "$probe" | tr '\n' ' ')" = "anderer.yml "
pruefe "Gegenprobe: jede Formregel von pflichtnummern.yml schlägt an" \
  test "$(pflicht_befunde "$probe/pflichtnummern.yml" | tr '\n' ' ')" \
  = "ereignisse gruppe abbruch checkout-ref ausfuehrung shell-aufruf ausdruck-in-run schreibrecht sperre basis-kurzname basis-kurzname jobs fork:pruefen fork:setzen fork:drittens token-umgebung umgebung:pruefen schluessel:pruefen basen umgebung:setzen needs:setzen kopf:setzen token-schritt letzter-schritt token-recht ergebnis-ungeprueft "
pruefe "Gegenprobe: schritte_mit nennt Schritte mit und ohne Namen" \
  test "$(schritte_mit "$probe/pflichtnummern.yml" pruefen 'secrets.PRUEF_APP' | tr '\n' '|')" \
  = "uses: actions/create-github-app-token@0000000000000000000000000000000000000000 # v3|"
pruefe "Gegenprobe: run_bloecke liest ein- und mehrzeilige run:" \
  test "$(run_bloecke "$probe/pflichtnummern.yml" | sed -n '1p;$p' | tr '\n' '|')" \
  = '          echo "${{ github.event.pull_request.title }}"|echo nach|'
for b in "$FORK_BEDINGUNG" "$FORK_BEDINGUNG && vars.X != ''" "vars.X != '' && $FORK_BEDINGUNG"; do
  pruefe "Gegenprobe: Fork-if „$b“ gilt als exakt" fork_if_exakt "$b"
done
for b in "$FORK_BEDINGUNG || true" "$FORK_BEDINGUNG == false" "!$FORK_BEDINGUNG" "\${{ $FORK_BEDINGUNG }}" \
  "always() && $FORK_BEDINGUNG" "vars.X != ''"; do
  pruefe "Gegenprobe: Fork-if „$b“ fällt auf" test -n "$(fork_if_exakt "$b" || echo fehl)"
done
# Kanal-Lauf: Mutanten der echten Datei.
sed '/if \[ "\$repo" != "\$GITHUB_REPOSITORY" \]; then/d' "$MIGK" > "$probe/kanal-fork.yml"
pruefe "Gegenprobe: Kanal-Lauf ohne Fork-Ausschluss fällt auf (B5)" test -n "$(kanal_fork_befund "$probe/kanal-fork.yml")"
sed '/echo "::stop-commands::\$sperre"/d' "$MIGK" > "$probe/kanal-sperre.yml"
pruefe "Gegenprobe: Kanal-Lauf ohne stop-commands fällt auf (B7)" test -n "$(ohne_sperre "$probe/kanal-sperre.yml")"
sed 's/^\([^#]*\)"\$basis_sha"/\1"origin\/$BASIS"/' "$MIGK" > "$probe/kanal-basis.yml"
pruefe "Gegenprobe: Kanal-Lauf mit Kurznamen als Basis fällt auf (B2)" test -n "$(basis_kurzname "$probe/kanal-basis.yml")"
sed 's/^\(          [^#]*\)echo "::endgroup::"$/\1echo "T=$APP_TOKEN" >> "$GITHUB_ENV"/' "$MIGK" > "$probe/kanal-env.yml"
pruefe "Gegenprobe: Token über GITHUB_ENV fällt auf" \
  enthaelt "$(token_in_umgebungsdatei "$probe/kanal-env.yml")" "offene-prs:Umnummerierte PRs pushen"
# pflichtnummern.yml: Mutanten der echten Datei (die Lockerungen aus dem Review, B8). Je Zeile ein
# sed-Programm und das Stichwort, das danach in den Befunden stehen muss.
while IFS='%' read -r programm erwartet; do
  sed "$programm" "$PFLICHT" > "$probe/pflicht-mutant.yml"
  pruefe "Gegenprobe pflichtnummern.yml: $erwartet nach „$programm“" \
    enthaelt " $(pflicht_befunde "$probe/pflicht-mutant.yml" | tr '\n' ' ')" " $erwartet "
done << 'MUTANTEN'
/^ *sperre="\$(od/a\          echo "${{ github.event.pull_request.title }}"%ausdruck-in-run
/^ *sperre="\$(od/a\          git show refs/pr/kopf:x.sh > /tmp/x; bash /tmp/x%ausfuehrung
/^ *sperre="\$(od/a\          bash /tmp/x%shell-aufruf
/^ *sperre="\$(od/a\          eval "$(cat /tmp/x)"%ausfuehrung
/echo "::stop-commands::\$sperre"/d%sperre
s/bash "\$skript" "\$sha"/bash "$skript" "origin\/$BASIS"/%basis-kurzname
s/^\(    if: github.event.pull_request.head.repo.full_name == github.repository\)$/\1 || true/%fork:pruefen
s/^\(    if: github.event.pull_request.head.repo.full_name == github.repository\) &&/\1 || true \&\&/%fork:setzen
/^    environment: pruefung/d%umgebung:setzen
/^    timeout-minutes: 5/a\    environment: pruefung%umgebung:pruefen
/^  setzen:/a\    steps:\n      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7\n        with:\n          ref: ${{ github.event.pull_request.base.ref }}\n          persist-credentials: false%kopf:setzen
$a\      - name: Danach\n        run: echo nach%letzter-schritt
/echo "\$1: \$ergebnis"/a\            echo "T=$GH_TOKEN" >> "$GITHUB_ENV"%token-umgebung
/pulls?state=open/d%basen
s/success | failure) ;;/success | failure | *) ;;/%ergebnis-ungeprueft
MUTANTEN
rm -rf "$probe"

echo "==> ci-stufen: Herkunftsnachweis (LLH-2214, ADR-0133)"
# CI-09: Wer ein Token mit `contents: write` erlangt, tauschte Binary und `.sha256` am Release
# unbemerkt. Jede Datei, die `veroeffentlichen` ans Release hängt, und jedes eigene Abbild trägt
# deshalb eine Attestation (Sigstore über GitHub), prüfbar mit `gh attestation verify`
# (`docs/betrieb/packaging.md`, „Herkunft prüfen“). Das OIDC-Token, mit dem sie signiert wird,
# bekommt nur ein Job, der attestiert.
ATTEST_RE='uses: actions/attest-build-provenance@[0-9a-f]{40} # v[0-9]'
attestiert() { grep -Ev '^[[:space:]]*#' <<< "$1" | gq -E -- "$ATTEST_RE"; }
# Steht <erstes> im Text vor <zweites> (beide vorhanden)?
vor() { # <text> <erstes> <zweites>
  local a b
  a="$(grep -nF -- "$2" <<< "$1" | head -1 | cut -d: -f1)"
  b="$(grep -nF -- "$3" <<< "$1" | head -1 | cut -d: -f1)"
  [ -n "$a" ] && [ -n "$b" ] && [ "$a" -lt "$b" ]
}
# Jobs mit OIDC- oder Attestations-Recht, die nicht attestieren; `kopf`, wenn der Workflow-Kopf
# eines der Rechte allen Jobs gibt.
rechte_ohne_nachweis() { # <datei>
  local id rumpf
  if kopf_code "$1" | grep -qE '^[[:space:]]+(id-token|attestations):[[:space:]]*write'; then echo kopf; fi
  for id in $(job_ids "$1"); do
    rumpf="$(job "$1" "$id")"
    if grep -Ev '^[[:space:]]*#' <<< "$rumpf" | grep -qE '^[[:space:]]+(id-token|attestations):[[:space:]]*write' \
      && ! attestiert "$rumpf"; then
      echo "$id"
    fi
  done
}
v="$(job "$ART" veroeffentlichen)"
pruefe "artefakte.yml: veroeffentlichen attestiert (Action per SHA gepinnt)" attestiert "$v"
pruefe "artefakte.yml: veroeffentlichen attestiert jede Datei in versand/" enthaelt "$v" "            versand/*"
pruefe "artefakte.yml: … außer den Prüfsummen" enthaelt "$v" "            !versand/*.sha256"
pruefe "artefakte.yml: veroeffentlichen attestiert vor dem Hochladen" \
  vor "$v" "uses: actions/attest-build-provenance@" "- name: Hochladen"
for id in veroeffentlichen docker docker-karten docker-relais; do
  for recht in "id-token: write" "attestations: write"; do
    pruefe "artefakte.yml: $id hat $recht" enthaelt "$(job "$ART" "$id")" "      $recht"
  done
done
for id in docker docker-karten docker-relais; do
  d="$(job "$ART" "$id")"
  pruefe "artefakte.yml: $id attestiert (Action per SHA gepinnt)" attestiert "$d"
  # Genau der Index-Digest, den build-push-action gepusht hat (Vertrag mit LLH-2354: der Digest im
  # Deployment ist der `subject-digest` der Attestation).
  pruefe "artefakte.yml: $id baut mit der id abbild" \
    enthaelt "$(grep -A1 -- '- id: abbild' <<< "$d")" "uses: docker/build-push-action@"
  pruefe "artefakte.yml: $id attestiert den Digest der build-push-action" \
    enthaelt "$d" 'subject-digest: ${{ steps.abbild.outputs.digest }}'
  pruefe "artefakte.yml: $id nennt das Abbild aus dem Tag-Schritt" \
    enthaelt "$d" 'subject-name: ${{ steps.tags.outputs.name }}'
  pruefe "artefakte.yml: $id legt den Nachweis auch in die Registry" enthaelt "$d" "push-to-registry: true"
  pruefe "artefakte.yml: $id attestiert nach dem Starttest" \
    vor "$d" "- name: Starttest" "uses: actions/attest-build-provenance@"
done
pruefe "artefakte.yml: OIDC- und Attestations-Recht nur an Jobs, die attestieren" \
  test -z "$(rechte_ohne_nachweis "$ART")"
for datei in "$WF"/*.yml; do
  [ "$datei" = "$ART" ] && continue
  pruefe "$(basename "$datei"): kein Attestations-Recht" fehlt "$(code_ohne_kommentar "$datei")" "attestations: write"
done
probe="$(mktemp -d)"
cat > "$probe/nachweis.yml" << 'EOF'
permissions:
  id-token: write
jobs:
  ohne:
    permissions:
      id-token: write
    steps:
      # - uses: actions/attest-build-provenance@0000000000000000000000000000000000000000 # v4
      - run: echo ohne
  mit:
    permissions:
      attestations: write
    steps:
      - uses: actions/attest-build-provenance@0000000000000000000000000000000000000000 # v4.2.2
  ungepinnt:
    permissions:
      attestations: write
    steps:
      - uses: actions/attest-build-provenance@v4
  lesend:
    permissions:
      contents: read
EOF
pruefe "Gegenprobe: Recht im Kopf, ohne Attestation und mit ungepinnter Action fällt auf" \
  test "$(rechte_ohne_nachweis "$probe/nachweis.yml" | tr '\n' ' ')" = "kopf ohne ungepinnt "
rm -rf "$probe"

echo "==> ci-stufen: ein veröffentlichtes Release ändert sich nicht (LLH-2214, ADR-0133)"
# Assets eines versionierten Release gehen nur über scripts/release/assets-ablegen.sh hoch: am
# Entwurf ersetzend, am veröffentlichten Release nie. `--clobber` steht nur noch an den gleitenden
# Kanal-Releases (`desktop-alpha`/`desktop-beta`, `android-*`, `android-helfer-*`), die gewollt ersetzen, und dort mit
# der Marke auf derselben Zeile.
KANAL_MARKE='# kanal-asset: ersetzt gewollt'
# Je `--clobber` in einem Workflow ohne die Marke „<datei>:<zeile>“; Kommentarzeilen zählen nicht.
clobber_ohne_marke() { # <ordner>
  grep -HnE -- '--clobber' "$1"/*.yml 2> /dev/null \
    | grep -Ev '^[^:]+:[0-9]+:[[:space:]]*#' \
    | grep -vF -- "$KANAL_MARKE" \
    | sed -E 's#^.*/([^/:]+):([0-9]+):.*#\1:\2#' || true
}
pruefe "kein --clobber in den Workflows außer an markierten Kanal-Assets" test -z "$(clobber_ohne_marke "$WF")"
markiert="$(grep -hF -- "$KANAL_MARKE" "$WF"/*.yml || true)"
pruefe "die Marke steht an genau fünf Stellen (desktop-kanal, je zweimal Job kanal in android.yml und android-helfer.yml)" \
  test "$(grep -c . <<< "$markiert")" = 5
pruefe "… und jede lädt in ein Kanal-Release" \
  test -z "$(grep -vE 'gh release upload "\$(KANAL|kanal)" ' <<< "$markiert" || true)"
probe="$(mktemp -d)"
printf '%s\n' 'gh release upload "$TAG" a --clobber' '# gh release upload "$TAG" b --clobber' \
  "gh release upload \"\$kanal\" c --clobber $KANAL_MARKE" > "$probe/a.yml"
pruefe "Gegenprobe: ein unmarkiertes --clobber fällt auf, ein Kommentar und eine Marke nicht" \
  test "$(clobber_ohne_marke "$probe")" = "a.yml:1"
rm -rf "$probe"
w="$(schritt "$ART" veroeffentlichen "Ablage-Skript (Stand dieses Workflows)")"
pruefe "artefakte.yml: veroeffentlichen holt das Ablage-Skript vom Stand des Workflows" enthaelt "$w" "path: werkzeug"
pruefe "artefakte.yml: … ohne ref (nicht vom Tag) und ohne Zugangsdaten" \
  test "$(fehlt "$w" "ref:" && enthaelt "$w" "persist-credentials: false" && echo ja)" = ja
pruefe "artefakte.yml: veroeffentlichen legt streng ab" \
  enthaelt "$v" 'werkzeug/scripts/release/assets-ablegen.sh --streng "$TAG" versand/*'
# Ein Nachbau eines veröffentlichten Tags bekommt keinen Herkunftsnachweis für Bytes, die nie ans
# Release gehen: erst der Prüflauf (lädt nichts hoch), dann die Attestation, dann der Upload.
p="$(schritt "$ART" veroeffentlichen "Prüflauf vor dem Herkunftsnachweis")"
pruefe "artefakte.yml: veroeffentlichen prüft vor dem Nachweis streng, ohne hochzuladen" \
  enthaelt "$p" 'werkzeug/scripts/release/assets-ablegen.sh --streng --nur-pruefen "$TAG" versand/*'
pruefe "artefakte.yml: … mit Token und Repo für gh" \
  test "$(enthaelt "$p" 'GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}' && enthaelt "$p" 'GH_REPO: ${{ github.repository }}' && echo ja)" = ja
pruefe "artefakte.yml: Ablage-Skript vor dem Prüflauf" \
  vor "$v" "- name: Ablage-Skript (Stand dieses Workflows)" "- name: Prüflauf vor dem Herkunftsnachweis"
pruefe "artefakte.yml: Prüflauf vor der Attestation" \
  vor "$v" "- name: Prüflauf vor dem Herkunftsnachweis" "uses: actions/attest-build-provenance@"
dv="$(job "$DESKTOPREL" desktop-veroeffentlichen)"
pruefe "desktop.yml: Pakete über assets-ablegen.sh, ohne --streng (lädt auch nach der Freigabe)" \
  enthaelt "$dv" 'werkzeug/scripts/release/assets-ablegen.sh "$TAG" versand/*'
# LLH-2656 (ADR-0191): ein SLH-DSA-Secret geht nie an tauri-cli; updater-signatur signiert nach dem
# Bau und prüft gegen den Schlüssel der Hülle.
b="$(schritt "$DESKTOPREL" desktop "Bauen")"
pruefe "desktop.yml: SLH-DSA-Secret gibt tauri-cli nur einen Wegwerf-Schlüssel" \
  vor "$b" 'export TAURI_SIGNING_PRIVATE_KEY="$wegwerf"' 'cargo tauri build --ci'
pruefe "desktop.yml: updater-signatur signiert nach dem Bau gegen updater-schluessel.pub" \
  test "$(vor "$b" 'cargo tauri build --ci' 'updater-signatur -- signiere' && enthaelt "$b" '--oeffentlich updater-schluessel.pub' && echo ja)" = ja
w="$(schritt "$DESKTOPREL" desktop-veroeffentlichen "Ablage-Skript (Stand dieses Workflows)")"
pruefe "desktop.yml: Ablage-Skript vom Stand des Workflows, ohne Zugangsdaten" \
  test "$(enthaelt "$w" "path: werkzeug" && fehlt "$w" "ref:" && enthaelt "$w" "persist-credentials: false" && echo ja)" = ja
for id in docker docker-karten docker-relais; do
  d="$(job "$ART" "$id")"
  n="$(schritt "$ART" "$id" "Veröffentlichte Version nicht neu pushen")"
  pruefe "artefakte.yml: $id prüft vor dem Push, ob die Version veröffentlicht ist" \
    vor "$d" "- name: Veröffentlichte Version nicht neu pushen" "- id: abbild"
  pruefe "artefakte.yml: $id liest nur veröffentlichte Releases" enthaelt "$n" 'select(.draft == false)'
  pruefe "artefakte.yml: $id fragt die Registry nach dem Versions-Tag" \
    enthaelt "$n" 'docker buildx imagetools inspect "$BILD"'
  pruefe "artefakte.yml: $id pusht nur bei „not found“, sonst rot" enthaelt "$n" "grep -qi 'not found'"
  # Der Job steht im Checkout des Tags; ein Tag von vor v1.0.0-alpha.199 hat kein
  # scripts/wiederholen.sh, der Wächter endete dort mit „not found“ statt mit seiner Meldung.
  pruefe "artefakte.yml: $id ruft wiederholen.sh nicht aus dem Tag-Checkout" fehlt "$d" "./scripts/wiederholen.sh"
  pruefe "artefakte.yml: $id ruft wiederholen.sh aus werkzeug/" enthaelt "$n" "werkzeug/scripts/wiederholen.sh 3 120 --"
  w="$(schritt "$ART" "$id" "Wiederholungs-Skript (Stand dieses Workflows)")"
  pruefe "artefakte.yml: $id holt nur wiederholen.sh vom Stand des Workflows, ohne ref und Zugangsdaten" \
    test "$(enthaelt "$w" "path: werkzeug" && enthaelt "$w" "sparse-checkout: scripts/wiederholen.sh" \
      && enthaelt "$w" "sparse-checkout-cone-mode: false" && fehlt "$w" "ref:" \
      && enthaelt "$w" "persist-credentials: false" && echo ja)" = ja
  pruefe "artefakte.yml: $id holt es vor dem Wächter" \
    vor "$d" "- name: Wiederholungs-Skript (Stand dieses Workflows)" "- name: Veröffentlichte Version nicht neu pushen"
done

echo "==> ci-stufen: das Deployment nennt die Abbilder per Digest (LLH-2214, ADR-0133)"
# Vertrag mit dem Pull-Agenten (LLH-2354): `payload.abbilder` ist ein Objekt mit `hub` (Pflicht),
# `karten`, `relais`; jeder Wert `<abbild>@sha256:<64 hex>` mit genau dem Digest, den
# build-push-action gepusht und den die Attestation unterschrieben hat. Dasselbe liegt als
# `abbilder.json` am Release, vor der Freigabe.
for id in docker docker-karten docker-relais; do
  d="$(job "$ART" "$id")"
  pruefe "artefakte.yml: $id gibt <abbild>@<digest> als Output abbild aus" \
    enthaelt "$d" "      abbild: \${{ format('{0}@{1}', steps.tags.outputs.name, steps.abbild.outputs.digest) }}"
  pruefe "artefakte.yml: $id startet im Starttest genau diesen Digest" \
    enthaelt "$(schritt "$ART" "$id" "Starttest (amd64)")" "BILD: \${{ steps.tags.outputs.name }}@\${{ steps.abbild.outputs.digest }}"
done
a="$(job "$ART" abbilder)"
pruefe "artefakte.yml: abbilder wartet auf die drei Docker-Jobs" \
  enthaelt "$a" "    needs: [vorbereiten, docker, docker-karten, docker-relais]"
for paar in "HUB: \${{ needs.docker.outputs.abbild }}" "KARTEN: \${{ needs.docker-karten.outputs.abbild }}" \
  "RELAIS: \${{ needs.docker-relais.outputs.abbild }}"; do
  pruefe "artefakte.yml: abbilder liest ${paar%%:*}" enthaelt "$a" "$paar"
done
pruefe "artefakte.yml: abbilder.json als Objekt hub, karten, relais" \
  enthaelt "$a" "'{hub: \$hub, karten: \$karten, relais: \$relais}'"
pruefe "artefakte.yml: abbilder.json streng ans Release" \
  enthaelt "$a" 'werkzeug/scripts/release/assets-ablegen.sh --streng "$TAG" ablage/abbilder.json'
f="$(job "$ART" freigeben)"
pruefe "artefakte.yml: freigeben wartet auf abbilder" enthaelt "$(grep -E '^    needs:' <<< "$f")" " abbilder"
pruefe "artefakte.yml: freigeben nur mit abbilder.json" enthaelt "$(job_if "$ART" freigeben)" "needs.abbilder.result == 'success'"
dp="$(job "$ART" deployment)"
pruefe "artefakte.yml: deployment bekommt die Abbilder aus dem Job abbilder" \
  enthaelt "$dp" "abbilder: \${{ needs.abbilder.outputs.json }}"
pruefe "artefakte.yml: deployment darf das Release lesen" enthaelt "$dp" "      contents: read"
pruefe "deployment.yml: Eingabe abbilder bei Aufruf und Handstart" \
  test "$(kopf_code "$DEPLOY" | grep -cE '^      abbilder:')" = 2
an="$(job "$DEPLOY" anlegen)"
pruefe "deployment.yml: anlegen darf das Release lesen (abbilder.json)" enthaelt "$an" "      contents: read"
pruefe "deployment.yml: abbilder als Objekt, nicht als Zeichenkette (--argjson)" enthaelt "$an" '--argjson abbilder'
pruefe "deployment.yml: abbilder.json vom Release, wenn die Eingabe fehlt" enthaelt "$an" '--pattern abbilder.json'
pruefe "deployment.yml: abbilder geprüft, bevor das Deployment entsteht" \
  vor "$an" 'jq -e' 'gh api "repos/$GH_REPO/deployments" --input -'
# Die Prüfung selbst, gegen Proben gefahren: der jq-Filter zwischen `jq -e -s … '` und `<<<`.
# `$` trifft in jq (Oniguruma) auch vor einem Zeilenumbruch am Ende, ein Digest mit angehängtem
# `\n` ginge mit `^…$` durch; ohne `-s` prüfte `jq -e` bei zwei Werten nur den letzten.
filter="$(awk '/jq -e -s --arg basis/ { an = 1 } an && /<<< "\$abbilder"/ { exit } an { print }' <<< "$an" \
  | sed -e "1s/^[^']*'//" -e "\$s/'[^']*\$//")"
pruefe "deployment.yml: abbilder mit jq -e -s geprüft (genau ein JSON-Wert)" test -n "$filter"
abbilder_gueltig() { jq -e -s --arg basis "ghcr.io/rubenvitt/lifeline-hub" "$filter" <<< "$1" > /dev/null 2>&1; }
H="ghcr.io/rubenvitt/lifeline-hub"
X="$(printf '%064d' 0 | tr 0 a)"
pruefe "deployment.yml-Probe: hub, karten, relais gültig" \
  abbilder_gueltig "{\"hub\":\"$H@sha256:$X\",\"karten\":\"$H-karten-service@sha256:$X\",\"relais\":\"$H-push-relais@sha256:$X\"}"
pruefe "deployment.yml-Probe: nur hub gültig" abbilder_gueltig "{\"hub\":\"$H@sha256:$X\"}"
for probe in \
  "{\"hub\":\"$H@sha256:$X\\n\"}" \
  "{\"hub\":\"$H@sha256:$X\\nboese\"}" \
  "{\"hub\":\"$H@sha256:$X\"} {\"hub\":\"$H@sha256:$X\"}" \
  "{\"hub\":\"$H@sha256:$(tr a-f A-F <<< "$X")\"}" \
  "{\"hub\":\"$H@sha256:${X:1}\"}" \
  "{\"karten\":\"$H-karten-service@sha256:$X\"}" \
  "{\"hub\":\"$H@sha256:$X\",\"anderes\":\"$H@sha256:$X\"}" \
  "{\"hub\":\"$H-push-relais@sha256:$X\"}" \
  "[{\"hub\":\"$H@sha256:$X\"}]" \
  "\"$H@sha256:$X\""; do
  pruefe "deployment.yml-Probe: abgewiesen: $(cut -c1-60 <<< "${probe//$X/<hex>}")" test "$(abbilder_gueltig "$probe" && echo ja || echo nein)" = nein
done

echo "==> ci-stufen: Signier- und Release-Geheimnisse nur in Environments (LLH-2211, ADR-0132)"
# Ein Repository-Secret liest jeder Workflow auf jedem Branch. Die Signier- und Release-Schlüssel
# liegen deshalb nur in Environments mit Ref-Regeln (`docs/betrieb/environments.md`): `signatur`
# (nur Tags `v*`), `release` und `pruefung` (nur `alpha`, `beta`, `main`), `helfer-pr` (mit
# Pflichtprüfer, nur die Kopie des App-Store-Connect-Schlüssels). Ein Job, der so ein Geheimnis
# nennt, ohne sein Environment, läse nach dem Löschen der Repo-Secrets nur Leere; vorher läse er
# das Repo-Secret, und genau das soll kein neuer Workflow mehr können.
SIGNATUR_GEHEIMNISSE=" TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_P8 ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8 "
UMGEBUNGEN=" signatur release helfer-pr pruefung "
# Zulässige Environments für ein Geheimnis, leer für eines außerhalb der Tabelle.
umgebungen_fuer() { # <name>
  case "$1" in
    RELEASE_APP_PRIVATE_KEY) echo " release " ;;
    PRUEF_APP_PRIVATE_KEY) echo " pruefung " ;;
    APP_STORE_CONNECT_*) echo " signatur helfer-pr " ;;
    *) case "$SIGNATUR_GEHEIMNISSE" in *" $1 "*) echo " signatur " ;; esac ;;
  esac
}
job_umgebung() { # <datei> <id>
  job "$1" "$2" | sed -nE 's/^    environment:[[:space:]]*([^[:space:]#]+).*/\1/p' | head -1
}
# Je Verstoß „<datei>:<job>:<geheimnis>“: ein Geheimnis der Tabelle in einem Job ohne passendes
# Environment, im Kopf (`(kopf)`) oder über einen dynamischen Zugriff (`secrets[…]`, `toJSON`).
geheimnis_ohne_umgebung() { # <ordner>
  local f d id name erlaubt umg
  for f in "$1"/*.yml; do
    d="$(basename "$f")"
    for name in $(kopf_code "$f" | grep -oE 'secrets\.[A-Za-z0-9_]+' | sed 's/^secrets\.//' | sort -u); do
      [ -z "$(umgebungen_fuer "$name")" ] || echo "$d:(kopf):$name"
    done
    if code_ohne_kommentar "$f" | grep -qE 'secrets\[|toJSON\([[:space:]]*secrets[[:space:]]*\)'; then
      echo "$d:(dynamisch):secrets"
    fi
    for id in $(job_ids "$f"); do
      umg="$(job_umgebung "$f" "$id")"
      ziel="$(job "$f" "$id" | grep -Ev '^[[:space:]]*#' | sed -nE 's#^    uses:[[:space:]]*\./\.github/workflows/([^[:space:]@]+).*#\1#p' | head -1)"
      for name in $(job "$f" "$id" | grep -Ev '^[[:space:]]*#' | grep -oE 'secrets\.[A-Za-z0-9_]+' | sed 's/^secrets\.//' | sort -u); do
        erlaubt="$(umgebungen_fuer "$name")"
        [ -n "$erlaubt" ] || continue
        if [ -n "$ziel" ]; then
          weitergabe_ok "$f" "$id" "$1/$ziel" "$name" "$erlaubt" || echo "$d:$id:$name"
          continue
        fi
        case "$erlaubt" in *" ${umg:-ohne} "*) ;; *) echo "$d:$id:$name" ;; esac
      done
    done
  done
}
# Ein Aufrufer (`uses: ./.github/workflows/<ziel>`) trägt kein Environment. Ein Environment-Secret
# kommt im aufgerufenen Workflow nur an, wenn der Aufrufer es weiterreicht (sonst leer, GitHub-Doku
# „Creating a reusable workflow“; Review R1 von LLH-2211): per `secrets: inherit` oder unter
# seinem eigenen Namen (`NAME: ${{ secrets.NAME }}`, keine andere Nennung im Job), und nur an einen
# Workflow, dessen Job es in seinem Environment liest. Dort prüft die Regel oben den Job.
weitergabe_ok() { # <datei> <job> <ziel-datei> <name> <erlaubte environments>
  local j umg
  job "$1" "$2" | grep -Ev '^[[:space:]]*#' | grep -E "secrets\.$4([^A-Za-z0-9_]|\$)" \
    | gq -vxE "      $4: \\\$\{\{ secrets\.$4 \}\}[[:space:]]*" && return 1
  [ -f "$3" ] || return 1
  for j in $(job_ids "$3"); do
    umg="$(job_umgebung "$3" "$j")"
    case "$5" in *" ${umg:-ohne} "*) ;; *) continue ;; esac
    job "$3" "$j" | grep -Ev '^[[:space:]]*#' | gq -E "secrets\.$4([^A-Za-z0-9_]|\$)" && return 0
  done
  return 1
}
# Je Job-Environment außerhalb der vier „<datei>:<job>:<name>“.
fremde_umgebung() { # <ordner>
  local f id umg
  for f in "$1"/*.yml; do
    for id in $(job_ids "$f"); do
      umg="$(job_umgebung "$f" "$id")"
      [ -z "$umg" ] && continue
      case "$UMGEBUNGEN" in *" $umg "*) ;; *) echo "$(basename "$f"):$id:$umg" ;; esac
    done
  done
}
# Signiert wird nur nach der Tag-Herkunft: jeder Job mit `signatur` wartet auf den Job `herkunft`
# derselben Datei, der ohne Environment und ohne Geheimnis `tag-herkunft.sh --ref "$GITHUB_REF"`
# mit voller Geschichte fährt. In einem Workflow mit PR-Auslöser läuft ein Job mit `signatur` oder
# `release` nur beim Handstart. Je Befund „<datei>:<job>:<stichwort>“.
signatur_befunde() { # <ordner>
  local f d id umg h
  for f in "$1"/*.yml; do
    d="$(basename "$f")"
    for id in $(job_ids "$f"); do
      umg="$(job_umgebung "$f" "$id")"
      if [ "$umg" = signatur ]; then
        job "$f" "$id" | gq -E '^    needs: (herkunft|\[(.*, )?herkunft(, .*)?\])[[:space:]]*$' || echo "$d:$id:needs-herkunft"
        h="$(job "$f" herkunft | grep -Ev '^[[:space:]]*#')"
        if [ -z "$h" ]; then
          echo "$d:$id:kein-herkunft-job"
        else
          gq -E '^    environment:' <<< "$h" && echo "$d:herkunft:umgebung"
          gq -E 'secrets\.' <<< "$h" && echo "$d:herkunft:geheimnis"
          gq -F 'scripts/release/tag-herkunft.sh --ref "$GITHUB_REF"' <<< "$h" || echo "$d:herkunft:skript"
          gq -E '^          fetch-depth: 0[[:space:]]*$' <<< "$h" || echo "$d:herkunft:geschichte"
        fi
      fi
      if [ "$umg" = signatur ] || [ "$umg" = release ]; then
        if ausloeser "$f" | gq -E '^pull_request'; then
          [ "$(job_if "$f" "$id" | sed 's/[[:space:]]*$//')" = "github.event_name == 'workflow_dispatch'" ] \
            || echo "$d:$id:pr-ausloeser"
        fi
      fi
    done
  done
  return 0
}

v="$(geheimnis_ohne_umgebung "$WF")"
pruefe "jedes Signier- und Release-Geheimnis nur in einem Job mit seinem Environment${v:+ (Verstöße: $(tr '\n' ' ' <<< "$v"))}" test -z "$v"
v="$(fremde_umgebung "$WF")"
pruefe "nur die Environments signatur, release, helfer-pr, pruefung${v:+ (fremd: $(tr '\n' ' ' <<< "$v"))}" test -z "$v"
v="$(signatur_befunde "$WF")"
pruefe "signatur nur nach der Tag-Herkunft, nie am PR${v:+ (Befunde: $(tr '\n' ' ' <<< "$v"))}" test -z "$v"
# Wo die Schlüssel tatsächlich gebraucht werden: an genau diesen Jobs, nicht weniger (ein
# fehlendes Environment fiele sonst erst am Release auf, wenn die Repo-Secrets gelöscht sind).
for erwartet in desktop.yml:desktop:signatur android.yml:bauen:signatur ios.yml:testflight:signatur \
  ios.yml:verteilen:signatur android-helfer.yml:tag:signatur ios-helfer.yml:tag:signatur \
  ios-helfer.yml:verteilen:signatur ios-helfer.yml:store:signatur \
  ios-helfer.yml:pr:helfer-pr release.yml:release:release kanal-nachziehen.yml:nachziehen:release \
  stau-waechter.yml:waechter:release pflichtnummern.yml:setzen:pruefung migrationen-kanal.yml:offene-prs:pruefung; do
  IFS=: read -r d id umg <<< "$erwartet"
  pruefe "$d: Job $id im Environment $umg" test "$(job_umgebung "$WF/$d" "$id")" = "$umg"
done
pruefe "android-helfer.yml: der PR-Bau ohne Environment" test -z "$(job_umgebung "$ANDROIDHELFER" pr)"
for d in "$PR" "$SUITEN" "$E2E" "$MIG"; do
  pruefe "$(basename "$d"): kein Job mit Environment" test -z "$(grep -E '^    environment:' "$d" || true)"
done
# Kein PR-Lauf erreicht den Schlüssel der Release-App (Bypass auf `alpha`), auch nicht über einen
# aufgerufenen Workflow.
v=""
for d in $(pr_workflows "$WF"); do
  code_ohne_kommentar "$WF/$d" | gq -F 'RELEASE_APP_PRIVATE_KEY' && v+="$d "
done
pruefe "RELEASE_APP_PRIVATE_KEY in keinem Workflow im PR-Kontext${v:+ ($v)}" test -z "$v"
# Ein Environment-Secret kommt in einem aufgerufenen Workflow nur an, wenn der Aufrufer es
# weiterreicht (Review R1 von LLH-2211): ci.yml reicht genau RELEASE_APP_PRIVATE_KEY unter seinem
# Namen an release.yml, nichts sonst und kein `secrets: inherit`; der Job dort trägt `release`. Der
# Aufruf läuft nur bei Push (ci.yml hat keinen PR-Auslöser), also nie mit PR-Code.
pruefe "ci.yml: release reicht genau RELEASE_APP_PRIVATE_KEY weiter" \
  test "$(job "$CI" release | grep -Ev '^[[:space:]]*#' | awk '/^    secrets:/ { im = 1; print; next } im && /^      / { print; next } { im = 0 }' | sed 's/[[:space:]]*$//')" \
  = "$(printf '    secrets:\n      RELEASE_APP_PRIVATE_KEY: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}')"
pruefe "ci.yml: kein secrets: inherit" fehlt "$(code_ohne_kommentar "$CI")" "secrets: inherit"
pruefe "ci.yml: release nur bei Push" test "$(job_if "$CI" release | sed 's/[[:space:]]*$//')" = "github.event_name == 'push'"
pruefe "ci.yml: ohne PR-Auslöser" nur_ausloeser "$CI" "push "
pruefe "release.yml: workflow_call nimmt RELEASE_APP_PRIVATE_KEY an, nicht Pflicht" \
  test "$(kopf_code "$WF/release.yml" | awk '/^  workflow_call:/ { im = 1; next } im && /^([^ ]|  ?[^ ])/ { im = 0 } im' | tr -d ' \n')" \
  = "secrets:RELEASE_APP_PRIVATE_KEY:required:false"
# Herkunft vor allem anderen in artefakte.yml; ios.yml baut in beiden Jobs den geprüften Commit.
pruefe "artefakte.yml: vorbereiten prüft zuerst die Tag-Herkunft" \
  test "$(schritte_mit "$ART" vorbereiten "" | sed -n '2p')" = "Tag und Herkunft prüfen"
pruefe "artefakte.yml: Herkunft mit dem Ref des Laufs" \
  enthaelt "$(job "$ART" vorbereiten)" 'scripts/release/tag-herkunft.sh --ref "$GITHUB_REF" "$ROH_TAG"'
pruefe "artefakte.yml: helfer startet am Tag" enthaelt "$(job "$ART" helfer)" '--ref "$TAG"'
pruefe "ios.yml: Stand nur über die Herkunft" enthaelt "$(job "$IOSREL" herkunft)" '${STAND:+--stand "$STAND"}'
for id in testflight verteilen; do
  pruefe "ios.yml: $id checkt den geprüften Commit aus" \
    enthaelt "$(job "$IOSREL" "$id")" 'ref: ${{ needs.herkunft.outputs.commit }}'
done
pruefe "ios.yml: kein Checkout von inputs.stand" fehlt "$(code_ohne_kommentar "$IOSREL")" "ref: \${{ inputs.stand"
# Ein Branch gleichen Namens wie der Tag ginge bei `ref: <tag>` vor (Review R2 von LLH-2211): wo am
# Tag gebaut oder signiert wird, checkt jeder Job den Commit aus, den die Herkunft ausgibt.
for d in "$DESKTOPREL" "$ANDROIDREL"; do
  pruefe "$(basename "$d"): herkunft gibt den Commit aus" \
    enthaelt "$(job "$d" herkunft)" 'commit: ${{ steps.herkunft.outputs.commit }}'
done
pruefe "artefakte.yml: vorbereiten gibt den Commit der Herkunft aus" \
  enthaelt "$(job "$ART" vorbereiten)" 'commit: ${{ steps.herkunft.outputs.commit }}'
for d in "$DESKTOPREL" "$ANDROIDREL"; do
  n="$(code_ohne_kommentar "$d" | grep -cE '^[[:space:]]+ref:' || true)"
  pruefe "$(basename "$d"): alle $n Checkouts am Commit der Herkunft" \
    test "$(code_ohne_kommentar "$d" | grep -cxE '[[:space:]]+ref: \$\{\{ needs\.herkunft\.outputs\.commit \}\}' || true)" = "$n"
done
n="$(code_ohne_kommentar "$ART" | grep -cE '^[[:space:]]+ref:' || true)"
pruefe "artefakte.yml: alle $n Checkouts am Commit aus vorbereiten" \
  test "$(code_ohne_kommentar "$ART" | grep -cxE '[[:space:]]+ref: \$\{\{ needs\.vorbereiten\.outputs\.commit \}\}' || true)" = "$n"
# Je Checkout-Ref in einem Workflow, der am Tag baut oder signiert (artefakte, desktop, android,
# ios, jeder mit einem Job in `signatur` oder `release`), der keinen geprüften Commit nennt:
# „<datei>:<ref>“. Erlaubt: `needs.<job>.outputs.commit`, `refs/tags/…` (voll qualifiziert) und
# der Kopf eines PRs (PR-Jobs der Helfer-Workflows).
tag_ref_befunde() { # <ordner>
  local f d
  for f in "$1"/*.yml; do
    d="$(basename "$f")"
    case " artefakte.yml desktop.yml android.yml ios.yml " in
      *" $d "*) ;;
      *) code_ohne_kommentar "$f" | gq -E '^    environment:[[:space:]]*(signatur|release)([[:space:]#]|$)' || continue ;;
    esac
    code_ohne_kommentar "$f" | sed -nE 's/^[[:space:]]+(- )?ref:[[:space:]]*(.*[^[:space:]])[[:space:]]*$/\2/p' \
      | grep -vxE '\$\{\{ needs\.[A-Za-z0-9_-]+\.outputs\.commit \}\}|refs/tags/.+|\$\{\{ github\.event\.pull_request\.head\.sha \}\}' \
      | sed "s|^|$d:|" || true
  done
}
v="$(tag_ref_befunde "$WF")"
pruefe "kein Checkout am unqualifizierten Tag-Namen${v:+ (Befunde: $(tr '\n' ' ' <<< "$v"))}" test -z "$v"

# Gegenproben: jede Regel schlägt an einem kleinen Gegenbeispiel an.
probe="$(mktemp -d)"
cat > "$probe/boese.yml" << 'PROBE'
on:
  pull_request:
  workflow_dispatch:
env:
  K: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
jobs:
  ohne:
    runs-on: ubuntu-latest
    steps:
      - env:
          A: ${{ secrets.ANDROID_KEY_ALIAS }}
          # B: ${{ secrets.APPLE_API_KEY }}
          C: ${{ secrets.CODECOV_TOKEN }}
        run: echo
  falsch:
    runs-on: ubuntu-latest
    environment: helfer-pr
    steps:
      - env:
          A: ${{ secrets.APPLE_API_KEY_P8 }}
          R: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
          S: ${{ secrets.APP_STORE_CONNECT_KEY_P8 }}
        run: echo
  signiert:
    if: github.event_name == 'workflow_dispatch' || true
    runs-on: ubuntu-latest
    environment: signatur
    steps:
      - env:
          A: ${{ secrets.ANDROID_KEY_ALIAS }}
        run: echo
  fremd:
    runs-on: ubuntu-latest
    environment: produktion
    steps:
      - run: echo
  dynamisch:
    runs-on: ubuntu-latest
    steps:
      - env:
          ALLE: ${{ toJSON(secrets) }}
        run: echo
PROBE
cat > "$probe/gut.yml" << 'PROBE'
on:
  workflow_dispatch:
jobs:
  herkunft:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          fetch-depth: 0
      - run: scripts/release/tag-herkunft.sh --ref "$GITHUB_REF" "$TAG"
  bauen:
    needs: [herkunft, anderes]
    runs-on: ubuntu-latest
    environment: signatur
    steps:
      - env:
          A: ${{ secrets.ANDROID_KEY_ALIAS }}
          C: ${{ secrets.CODECOV_TOKEN }}
        run: echo
PROBE
sed -e 's/fetch-depth: 0/fetch-depth: 1/' -e 's/^  herkunft:/  herkunft:\n    environment: release/' \
  -e 's/--ref "$GITHUB_REF" //' -e 's/needs: \[herkunft, anderes\]/needs: anderes/' \
  "$probe/gut.yml" > "$probe/mutant.yml"
printf '      - env:\n          R: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}\n        run: echo\n' >> "$probe/mutant.yml"
pruefe "Gegenprobe: Geheimnisse ohne passendes Environment fallen auf (Kopf, Job, falsches Environment, dynamisch)" \
  test "$(geheimnis_ohne_umgebung "$probe" | tr '\n' ' ')" \
  = "boese.yml:(kopf):TAURI_SIGNING_PRIVATE_KEY boese.yml:(dynamisch):secrets boese.yml:ohne:ANDROID_KEY_ALIAS boese.yml:falsch:APPLE_API_KEY_P8 boese.yml:falsch:RELEASE_APP_PRIVATE_KEY mutant.yml:bauen:RELEASE_APP_PRIVATE_KEY "
pruefe "Gegenprobe: fremdes Environment fällt auf" test "$(fremde_umgebung "$probe" | tr '\n' ' ')" = "boese.yml:fremd:produktion "
pruefe "Gegenprobe: signatur ohne Herkunft, mit gelockerter Herkunft und am PR fällt auf" \
  test "$(signatur_befunde "$probe" | tr '\n' ' ')" \
  = "boese.yml:signiert:needs-herkunft boese.yml:signiert:kein-herkunft-job boese.yml:signiert:pr-ausloeser mutant.yml:bauen:needs-herkunft mutant.yml:herkunft:umgebung mutant.yml:herkunft:skript mutant.yml:herkunft:geschichte "
cat > "$probe/aufruf.yml" << 'PROBE'
on:
  push:
jobs:
  durchgereicht:
    uses: ./.github/workflows/gut.yml
    secrets:
      ANDROID_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
  umbenannt:
    uses: ./.github/workflows/gut.yml
    secrets:
      SCHLUESSEL: ${{ secrets.ANDROID_KEY_ALIAS }}
  doppelt:
    uses: ./.github/workflows/gut.yml
    with:
      x: ${{ secrets.ANDROID_KEY_ALIAS }}
    secrets:
      ANDROID_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
  falsches-ziel:
    uses: ./.github/workflows/gut.yml
    secrets:
      RELEASE_APP_PRIVATE_KEY: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
  ins-leere:
    uses: ./.github/workflows/fehlt.yml
    secrets:
      ANDROID_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
  erbt:
    uses: ./.github/workflows/gut.yml
    secrets: inherit
PROBE
pruefe "Gegenprobe: Weitergabe an einen aufgerufenen Workflow nur unter eigenem Namen an einen Job mit Environment" \
  test "$(geheimnis_ohne_umgebung "$probe" | grep '^aufruf\.yml:' | tr '\n' ' ')" \
  = "aufruf.yml:umbenannt:ANDROID_KEY_ALIAS aufruf.yml:doppelt:ANDROID_KEY_ALIAS aufruf.yml:falsches-ziel:RELEASE_APP_PRIVATE_KEY aufruf.yml:ins-leere:ANDROID_KEY_ALIAS "
rm -rf "$probe"
probe="$(mktemp -d)"
cat > "$probe/signiert.yml" << 'PROBE'
on:
  workflow_dispatch:
jobs:
  bauen:
    environment: signatur
    steps:
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: ${{ inputs.tag }}
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: ${{ needs.vorbereiten.outputs.tag }}
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: v1.2.3
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: ${{ needs.herkunft.outputs.commit }}
          # ref: ${{ inputs.tag }}
      - uses: actions/checkout@0000000000000000000000000000000000000000 # v7
        with:
          ref: refs/tags/${{ inputs.tag }}
PROBE
printf 'on:\n  workflow_dispatch:\njobs:\n  a:\n    steps:\n      - with:\n          ref: ${{ github.ref_name }}\n' > "$probe/artefakte.yml"
printf 'on:\n  workflow_dispatch:\njobs:\n  a:\n    steps:\n      - with:\n          ref: ${{ inputs.tag }}\n' > "$probe/anderes.yml"
pruefe "Gegenprobe: Checkout am Tag-Namen fällt auf (nur wo am Tag gebaut wird)" \
  test "$(tag_ref_befunde "$probe" | tr '\n' ' ')" \
  = 'artefakte.yml:${{ github.ref_name }} signiert.yml:${{ inputs.tag }} signiert.yml:${{ needs.vorbereiten.outputs.tag }} signiert.yml:v1.2.3 '
rm -rf "$probe"

echo "==> ci-stufen: ruleset.yml"
pruefe "ruleset.yml: Aufruf (nach dem Merge), Zeitplan, Anstoß" nur_ausloeser "$RULESET" "workflow_call schedule workflow_dispatch "
pruefe "ruleset.yml liest nur" test "$(code_ohne_kommentar "$RULESET" | grep -cE ': write')" = 0
pruefe "ruleset.yml prüft mit ruleset-pruefen.sh" enthaelt "$(job "$RULESET" pruefen)" "scripts/ruleset-pruefen.sh"
pruefe "ruleset.yml liest die Regeln von alpha" enthaelt "$(job "$RULESET" pruefen)" "rules/branches/alpha"
pruefe "ruleset.yml prüft das Tag-Ruleset (LLH-2211)" enthaelt "$(job "$RULESET" pruefen)" "scripts/ruleset-pruefen.sh --tags < rulesets.json"
pruefe "ruleset.yml prüft, dass pflichtnummern.yml starten kann (LLH-2368)" \
  enthaelt "$(job "$RULESET" pruefen)" "scripts/ruleset-pruefen.sh --pflichtlauf < laeufe.json"
pruefe "ruleset.yml: Rechte nur contents und actions lesen" \
  test "$(job "$RULESET" pruefen | sed -n '/^    permissions:/,/^    [a-z]/p' | grep -E '^      [a-z-]+:' | sed 's/^ *//' | tr '\n' ' ')" = "contents: read actions: read "

echo "==> ci-stufen: Basis-Abbilder per Digest"
# CI-08 (LLH-2214): `artefakte.yml` baut die Abbilder aus diesen Dockerfiles. Ein Tag allein
# (`debian:13-slim`) zeigt morgen auf andere Bytes; zwei Bauten desselben Commits lieferten dann
# verschiedene Abbilder, und ein umgehängter Tag wirkte unbemerkt. Jede FROM-Zeile mit fremdem
# Abbild trägt deshalb Tag UND Index-Digest (`<abbild>:<tag>@sha256:<64 hex>`); den Tag liest
# Dependabot (`docker` in `.github/dependabot.yml`), der beide zusammen hebt. Ausgenommen sind
# `scratch` und eine frühere Stufe derselben Datei (`FROM <stufe>`). Hier statt in einem eigenen
# Skript, weil dieser Test schon den Digest-Pin des Swift-Abbilds in `suiten.yml` hält und in jedem
# PR läuft (Schritt 11, Bündel `schnell`).
#
# Gibt die ungepinnten FROM-Zeilen als `<datei>:<zeile>: <text>` aus, nichts, wenn alle gepinnt sind.
ungepinnte_from() { # <dockerfile> …
  awk '
    FNR == 1 { split("", stufen) }
    {
      z = $0
      sub(/^[[:space:]]+/, "", z)
      n = split(z, t, /[[:space:]]+/)
      if (n < 2 || toupper(t[1]) != "FROM") next
      i = 2
      while (i < n && t[i] ~ /^--/) i++
      abbild = t[i]
      # Digest mit 64 Hex-Zeichen und davor ein Tag im letzten Pfadteil (`gcr.io/a/b:tag@…`).
      name = abbild
      sub(/@.*/, "", name)
      sub(/.*\//, "", name)
      gepinnt = match(abbild, /@sha256:[0-9a-f]+$/) && RLENGTH == 72 && name ~ /:./
      if (!(gepinnt || tolower(abbild) == "scratch" || (tolower(abbild) in stufen)))
        print FILENAME ":" FNR ": " $0
      if (i + 2 <= n && toupper(t[i + 1]) == "AS") stufen[tolower(t[i + 2])] = 1
    }
  ' "$@"
}
REPO="$(cd "$SKRIPTE/.." && pwd)"
# Versioniert oder neu und nicht ignoriert: Kopien in `.claude/worktrees/` und `node_modules`
# zählen nicht. Ohne `mapfile` und mit `${a[@]+…}`, damit es auch unter Bash 3.2 (macOS) läuft.
DOCKERFILES=()
while IFS= read -r datei; do DOCKERFILES+=("$REPO/$datei"); done < <(
  git -C "$REPO" ls-files --cached --others --exclude-standard -- \
    '*Dockerfile' '*Dockerfile.*' '*.Dockerfile' '*.dockerfile'
)
for erwartet in Dockerfile push-relais/Dockerfile karten-service/Dockerfile; do
  pruefe "$erwartet wird geprüft" \
    enthaelt "$(printf '%s\n' ${DOCKERFILES[@]+"${DOCKERFILES[@]}"})" "$REPO/$erwartet"
done
# Ohne Datei läse awk die Standardeingabe; das Fehlen melden schon die Fälle darüber.
ungepinnt="$([ "${#DOCKERFILES[@]}" = 0 ] || ungepinnte_from "${DOCKERFILES[@]}")"
if [ -z "$ungepinnt" ]; then
  ok "jede FROM-Zeile mit fremdem Abbild trägt Tag und @sha256-Digest"
else
  fehl "FROM ohne Tag und Digest (Index-Digest per \`docker buildx imagetools inspect <abbild>:<tag>\` lesen, als <abbild>:<tag>@sha256:… eintragen):"
  sed "s|^$REPO/||; s|^|         |" <<< "$ungepinnt" >&2
fi
# Gegenprobe: die Prüfung sieht jede Form eines ungepinnten Abbilds, lässt Stufen und `scratch`
# durch und nimmt weder einen gekürzten Digest noch einen Digest ohne Tag als Pin.
PROBE="$(mktemp)"
trap 'rm -f "$PROBE"' EXIT
D="sha256:$(printf '0%.0s' $(seq 64))"
cat > "$PROBE" << EOF
FROM busybox:1.37.0-uclibc@$D AS vorbereitung
FROM debian:13-slim
from --platform=\$BUILDPLATFORM docker:28-cli AS cli
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:29ee7076
  FROM alpine:3 as Werkzeug
FROM Vorbereitung
FROM werkzeug
FROM scratch
FROM --platform=linux/amd64 debian:13-slim@$D
FROM localhost:5000/werkzeug@$D
FROM gcr.io/distroless/cc-debian13:nonroot@$D
EOF
pruefe "Gegenprobe: genau die fünf ungepinnten Zeilen fallen auf (2, 3, 4, 5, 10)" \
  gleich "$(ungepinnte_from "$PROBE" | sed "s|^$PROBE:||; s|:.*||" | tr '\n' ' ')" "2 3 4 5 10"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest ci-stufen." >&2
  exit 1
fi
echo "==> OK: Selbsttest ci-stufen."
