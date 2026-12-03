#!/usr/bin/env bash
# Selbsttest für scripts/stau-waechter.sh (LLH-1660). Der Wächter pusht mit einem Token, das auf
# `alpha` Bypass-Rechte hat, und schreibt Kommentare an jeden offenen PR. Irrt er, schreibt er
# auf fremde oder Ziel-Branches oder überschwemmt PRs mit Hinweisen; irrt er zur anderen Seite,
# bleibt der Stau so still wie vorher.
#
# Gefahren gegen echte Repositories im Temp-Verzeichnis mit einem Bare-Repo als `origin` (die
# Aussagen hängen an Merge und Push) und einer Attrappe für `gh` (STAU_GH), die Check-Runs,
# Status und Kommentare aus Dateien liefert und jeden Schreibzugriff mitschreibt.
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/stau-waechter.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0
TRAILER="Stau-Waechter: LLH-1660"
export GITHUB_REPOSITORY=test/repo

# ── Attrappe für gh ──────────────────────────────────────────────────────────────────
# Zustand unter $STAU_FAKE: checks/<sha>.json, status/<sha>, kommentare.json (PR #7, die übrigen
# PRs kommentare-<nr>.json), pulls.json, laeufe.json (CI-Läufe auf alpha),
# jobs/<lauf-id>.json, log.
cat > "$ARBEIT/gh" <<'ATTRAPPE'
#!/usr/bin/env bash
set -euo pipefail
[ "$1" = api ] || { echo "Attrappe kennt nur 'api'" >&2; exit 1; }
shift
methode=GET pfad="" body=""
while [ $# -gt 0 ]; do
  case "$1" in
    -X) methode="$2"; shift 2 ;;
    --paginate) shift ;;
    -f) case "$2" in body=*) body="${2#body=}" ;; esac; shift 2 ;;
    *) pfad="$1"; shift ;;
  esac
done
F="$STAU_FAKE"
[ -f "$F/kommentare.json" ] || echo '[]' > "$F/kommentare.json"
art() {
  printf '%s' "$1" | sed -n -E -e '1s/^<!-- stau-waechter:([a-z0-9-]+):.*/\1/p' \
    -e '1s/^<!-- stau-waechter-alpha:([a-z0-9-]+):.*/alpha-\1/p'
}
# Kommentare je PR: #7 in kommentare.json (die Einzel-PR-Fälle), jeder andere in einer eigenen Datei.
kdatei() { if [ "$1" = 7 ]; then echo "$F/kommentare.json"; else echo "$F/kommentare-$1.json"; fi; }
# Die Datei, die den Kommentar <id> enthält (Kommentar-IDs sind über alle PRs eindeutig).
kdatei_von() {
  local d
  for d in "$F"/kommentare*.json; do
    if jq -e --argjson id "$1" 'any(.[]; .id == $id)' "$d" > /dev/null; then echo "$d"; return; fi
  done
  echo "$F/kommentare.json"
}
naechste_id() { cat "$F"/kommentare*.json | jq -s '[.[][].id] | max // 100 | . + 1'; }
case "$methode $pfad" in
  "GET repos/test/repo/commits/"*"/check-runs"*)
    [ ! -e "$F/checks-kaputt" ] || { echo "HTTP 502" >&2; exit 1; }
    sha="${pfad#repos/test/repo/commits/}"; sha="${sha%%/*}"
    if [ -f "$F/checks/$sha.json" ]; then cat "$F/checks/$sha.json"; else echo '{"check_runs":[]}'; fi ;;
  "GET repos/test/repo/commits/"*"/status")
    sha="${pfad#repos/test/repo/commits/}"; sha="${sha%%/*}"
    printf '{"state":"%s"}\n' "$(cat "$F/status/$sha" 2> /dev/null || echo success)" ;;
  "GET repos/test/repo/issues/"*"/comments"*)
    [ ! -e "$F/kommentare-kaputt" ] || { echo "HTTP 502" >&2; exit 1; }
    nr="${pfad#repos/test/repo/issues/}"; nr="${nr%%/*}"
    [ ! -e "$F/kommentare-kaputt-$nr" ] || { echo "HTTP 502" >&2; exit 1; }
    d="$(kdatei "$nr")"; [ -f "$d" ] || echo '[]' > "$d"
    cat "$d" ;;
  "GET repos/test/repo/pulls"*) cat "$F/pulls.json" ;;
  "GET repos/test/repo/rules/branches/"*)
    # Ohne regeln.json nicht lesbar: der Hinweis bleibt dann wie vor LLH-1895.
    echo "RULES ${pfad##*/}" >> "$F/abfragen"
    [ -f "$F/regeln.json" ] || { echo "HTTP 404" >&2; exit 1; }
    cat "$F/regeln.json" ;;
  "GET repos/test/repo/actions/workflows/ci.yml/runs"*)
    [ ! -e "$F/laeufe-kaputt" ] || { echo "HTTP 502" >&2; exit 1; }
    if [ -f "$F/laeufe.json" ]; then cat "$F/laeufe.json"; else echo '{"workflow_runs":[]}'; fi ;;
  "GET repos/test/repo/labels/"*)
    [ -e "$F/label-${pfad##*/}" ] || { echo "HTTP 404" >&2; exit 1; }
    echo '{}' ;;
  "POST repos/test/repo/labels")
    touch "$F/label-alpha-rot"; echo "LABEL alpha-rot" >> "$F/log"; echo '{}' ;;
  "GET repos/test/repo/actions/runs/"*"/jobs"*)
    [ ! -e "$F/jobs-kaputt" ] || { echo "HTTP 502" >&2; exit 1; }
    id="${pfad#repos/test/repo/actions/runs/}"; id="${id%%/*}"
    if [ -f "$F/jobs/$id.json" ]; then cat "$F/jobs/$id.json"; else echo '{"jobs":[]}'; fi ;;
  "POST repos/test/repo/issues/"*"/comments")
    nr="${pfad#repos/test/repo/issues/}"; nr="${nr%%/*}"
    d="$(kdatei "$nr")"; [ -f "$d" ] || echo '[]' > "$d"
    id="$(naechste_id)"
    jq --argjson id "$id" --arg body "$body" --argjson jetzt "${STAU_JETZT:-0}" \
      '. + [{id: $id, body: $body, user: {login: "github-actions[bot]"}, created_at: ($jetzt | todate)}]' "$d" > "$F/k.neu"
    mv "$F/k.neu" "$d"
    # PR #7 schreibt wie bisher ohne Nummer ins Protokoll, damit die Einzel-PR-Fälle gleich bleiben.
    if [ "$nr" = 7 ]; then echo "POST $(art "$body")" >> "$F/log"; else echo "POST#$nr $(art "$body")" >> "$F/log"; fi
    echo '{}' ;;
  "PATCH repos/test/repo/issues/comments/"*)
    id="${pfad##*/}"; d="$(kdatei_von "$id")"
    jq --argjson id "$id" --arg body "$body" 'map(if .id == $id then .body = $body else . end)' \
      "$d" > "$F/k.neu"
    mv "$F/k.neu" "$d"
    nr="${d##*/kommentare}"; nr="${nr#-}"; nr="${nr%.json}"
    if [ -z "$nr" ]; then echo "PATCH $(art "$body")" >> "$F/log"; else echo "PATCH#$nr $(art "$body")" >> "$F/log"; fi
    echo '{}' ;;
  "DELETE repos/test/repo/issues/comments/"*)
    id="${pfad##*/}"; d="$(kdatei_von "$id")"
    jq --argjson id "$id" 'map(select(.id != $id))' "$d" > "$F/k.neu"
    mv "$F/k.neu" "$d"
    nr="${d##*/kommentare}"; nr="${nr#-}"; nr="${nr%.json}"
    if [ -z "$nr" ]; then echo "DELETE" >> "$F/log"; else echo "DELETE#$nr" >> "$F/log"; fi ;;
  *) echo "Attrappe: unbekannter Aufruf '$methode $pfad'" >&2; exit 1 ;;
esac
ATTRAPPE
chmod +x "$ARBEIT/gh"
export STAU_GH="$ARBEIT/gh"

# ── Repositories ─────────────────────────────────────────────────────────────────────
einrichten() {
  git -C "$1" config user.email test@example.invalid
  git -C "$1" config user.name Test
  git -C "$1" config commit.gpgsign false
}

# Ein Remote (bare) mit `alpha` und `feature` und ein Klon davon, wie ihn der Workflow hat.
repo_neu() {
  local quelle="$ARBEIT/$1-quelle" klon="$ARBEIT/$1"
  mkdir -p "$quelle"
  git -C "$quelle" init -q -b alpha
  einrichten "$quelle"
  printf 'eins\nzwei\ndrei\n' > "$quelle/a.txt"
  printf 'eins\nzwei\ndrei\n' > "$quelle/b.txt"
  git -C "$quelle" add -A
  git -C "$quelle" commit -q -m basis
  git -C "$quelle" branch feature
  git clone -q --bare "$quelle" "$ARBEIT/$1.git"
  git clone -q "$ARBEIT/$1.git" "$klon"
  einrichten "$klon"
  mkdir -p "$ARBEIT/$1-fake/checks" "$ARBEIT/$1-fake/status"
  : > "$ARBEIT/$1-fake/log"
  printf '%s\n' "$klon"
}

# Schreibt <inhalt> nach <pfad> auf <branch>, committet und pusht.
aendere() { # <klon> <branch> <pfad> <inhalt>
  git -C "$1" checkout -q -B "$2" "origin/$2"
  printf '%s\n' "$4" > "$1/$3"
  git -C "$1" add -A
  git -C "$1" commit -q -m "$3 auf $2"
  git -C "$1" push -q origin "$2"
  git -C "$1" checkout -q --detach
  git -C "$1" fetch -q origin
}

kopf() { git -C "$1" rev-parse "origin/${2:-feature}"; }
fake() { printf '%s-fake\n' "$1"; }

# Check-Runs für den Kopf von `feature`: Zeilen "<name>|<status>|<conclusion>|<start>|<ende>".
checks() { # <klon>  (Zeilen auf stdin)
  local ziel
  ziel="$(fake "$1")/checks/$(kopf "$1").json"
  jq -R -s '{check_runs: [split("\n")[] | select(length > 0) | split("|")
      | {name: .[0], status: .[1], conclusion: (if .[2] == "" then null else .[2] end),
         started_at: .[3], completed_at: (if .[4] == "" then null else .[4] end)}]}' > "$ziel"
}
# Ein vollständiger grüner Lauf, begonnen 10:00, fertig 11:00 (UTC, 12.11.2026).
ci_gruen() {
  printf '%s\n' \
    'Schnellprüfungen|completed|success|2026-11-12T10:00:00Z|2026-11-12T10:07:00Z' \
    'Rust-Suite|completed|success|2026-11-12T10:00:05Z|2026-11-12T10:30:00Z' \
    'e2e 1/4|completed|success|2026-11-12T10:03:00Z|2026-11-12T11:00:00Z' \
    'Release|completed|skipped|2026-11-12T11:00:00Z|2026-11-12T11:00:00Z' | checks "$1"
}
UM_1005=1794477900 # 2026-11-12T10:05:00Z
UM_1200=1794484800 # 2026-11-12T12:00:00Z

# Bewertet PR #7 (`feature` → `alpha`). Weitere Argumente: entwurf, fork, auto-merge, branch.
# `updated_at` des PRs ist das Commit-Datum des Kopfes, außer GEAENDERT ist gesetzt.
lauf() { # <klon> [entwurf] [fork] [auto-merge] [kopf-branch] [vorab-option]
  local klon="$1" branch="${5:-feature}" code=0
  ( cd "$klon" && STAU_FAKE="$(fake "$klon")" "$SKRIPT_UNTER_TEST" ${6:+"$6"} bewerte 7 "$branch" \
      "$(kopf "$klon" "$branch")" "${BASIS:-alpha}" "${2:-false}" "${3:-false}" "${4:-false}" \
      "${GEAENDERT:-$(git -C "$klon" log -1 --format=%ct "origin/$branch")}" ) \
    > "$ARBEIT/ausgabe" 2>&1 || code=$?
  [ "$code" = 0 ] || { echo "  FEHL Lauf endete mit Exit $code:" >&2; sed 's/^/       /' "$ARBEIT/ausgabe" >&2; fehler=$((fehler + 1)); }
}

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    sed 's/^/         /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  fi
}
log() { tr '\n' ' ' < "$(fake "$1")/log" | sed 's/ $//'; }
kommentar() { jq -r 'last | .body // ""' "$(fake "$1")/kommentare.json" 2> /dev/null || true; }
kommentare() { jq 'length' "$(fake "$1")/kommentare.json" 2> /dev/null || echo 0; }
kommentar_enthaelt() { # <name> <klon> <text>
  if kommentar "$2" | grep -qF -- "$3"; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — '$3' fehlt im Kommentar:" >&2
    kommentar "$2" | sed 's/^/         /' >&2
    fehler=$((fehler + 1))
  fi
}

echo "==> Stau-Wächter-Selbsttest"
export STAU_JETZT="$UM_1005"

# 1 — Konfliktfrei, CI läuft: kein Befund, kein Schreibzugriff.
r="$(repo_neu ruhig)"
aendere "$r" feature b.txt "feature"
aendere "$r" alpha a.txt "alpha"
ci_gruen "$r"
lauf "$r"
pruefe "1 ohne Befund kein Schreibzugriff" "" "$(log "$r")"

# 2 — Konflikt in einer Datei: ein Hinweis, der sie nennt.
r="$(repo_neu konflikt)"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
lauf "$r"
pruefe "2 Konflikt legt einen Hinweis an" "POST konflikt" "$(log "$r")"
kommentar_enthaelt "2 Hinweis nennt die Datei" "$r" '- `a.txt`'
kommentar_enthaelt "2 Hinweis nennt den Handgriff" "$r" 'git fetch origin alpha && git merge origin/alpha'

# 3 — Derselbe Befund noch einmal, auch wenn alpha sich weiterbewegt: kein zweiter Kommentar.
aendere "$r" alpha c.txt "neu auf alpha"
lauf "$r"
pruefe "3 gleicher Befund schreibt nichts" "POST konflikt" "$(log "$r")"

# 4 — Der Befund ändert sich (eine weitere Datei kollidiert): alter Hinweis weg, neuer da.
aendere "$r" feature b.txt "feature"
aendere "$r" alpha b.txt "alpha"
lauf "$r"
pruefe "4 geänderter Befund löscht und legt neu an" "POST konflikt DELETE POST konflikt" "$(log "$r")"
pruefe "4 es bleibt bei einem Hinweis" 1 "$(kommentare "$r")"
kommentar_enthaelt "4 neuer Hinweis nennt beide Dateien" "$r" '- `b.txt`'

# 5 — Konflikt behoben (alpha hineingemergt), CI läuft: der Hinweis zeigt es.
git -C "$r" checkout -q -B feature origin/feature
git -C "$r" merge -q -X ours --no-edit origin/alpha > /dev/null
git -C "$r" push -q origin feature
git -C "$r" checkout -q --detach && git -C "$r" fetch -q origin
ci_gruen "$r"
lauf "$r"
pruefe "5 behobener Befund ändert den Hinweis" "POST konflikt DELETE POST konflikt PATCH behoben" "$(log "$r")"
lauf "$r"
pruefe "5 behoben bleibt stehen" "POST konflikt DELETE POST konflikt PATCH behoben" "$(log "$r")"

# 6 — Der Konflikt kommt wieder: neuer Kommentar, der alte (behobene) ist weg.
aendere "$r" alpha a.txt "alpha zum zweiten"
aendere "$r" feature a.txt "feature zum zweiten"
lauf "$r"
pruefe "6 wiederkehrender Konflikt kommt als neuer Kommentar" 1 "$(kommentare "$r")"
kommentar_enthaelt "6 und ist wieder ein Konflikt-Hinweis" "$r" 'Konflikt mit `alpha`'

# 7 — Entwurf: weder Hinweis noch Commit.
r="$(repo_neu entwurf)"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
lauf "$r" true
pruefe "7 Entwurf schreibt nichts" "" "$(log "$r")"

# 8 — --nur-zeigen: Befund in der Ausgabe, kein Schreibzugriff.
lauf "$r" false false false feature --nur-zeigen
pruefe "8 nur-zeigen schreibt nichts" "" "$(log "$r")"
pruefe "8 nur-zeigen nennt den Befund" 1 "$(grep -c 'Befund: Konflikt' "$ARBEIT/ausgabe")"

echo "==> Stau-Wächter: fehlender CI-Lauf"

# Ein konfliktfreier PR ohne jeden Check-Run; `alpha` hat Neues. Uhr: <minuten> nach dem Commit.
ohne_ci() { # <name> <minuten>
  local r
  r="$(repo_neu "$1")"
  aendere "$r" feature b.txt "feature"
  aendere "$r" alpha a.txt "alpha"
  STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + $2 * 60 ))
  export STAU_JETZT
  printf '%s\n' "$r"
}

# 9 — CI nie angelaufen, alt genug, App eingerichtet: alpha wird hineingemergt und gepusht.
r="$(ohne_ci anstoss 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
vorher="$(kopf "$r")"
STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "9 der Branch trägt einen neuen Commit" "$vorher" "$(git -C "$r" rev-parse origin/feature^1)"
pruefe "9 zweiter Elternteil ist alpha" "$(kopf "$r" alpha)" "$(git -C "$r" rev-parse origin/feature^2)"
pruefe "9 der Commit trägt den Trailer" "LLH-1660" \
  "$(git -C "$r" log -1 --format='%(trailers:key=Stau-Waechter,valueonly)' origin/feature | tr -d '\n')"
pruefe "9 ein Hinweis nennt den Anstoß" "POST angestossen" "$(log "$r")"

# 10 — Schleifenbremse: der Wächter-Merge trägt weiter keinen CI-Lauf.
STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
aendere "$r" alpha d.txt "noch mehr auf alpha"
vorher="$(kopf "$r")"
STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "10 kein zweiter Wächter-Merge" "$vorher" "$(kopf "$r")"
kommentar_enthaelt "10 Hinweis sagt, dass schon gemergt wurde" "$r" 'schon hineingemergt'

# 11 — Der Anstoß-Hinweis bleibt stehen, wenn danach alles in Ordnung ist.
r="$(ohne_ci anstossbleibt 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
ci_gruen "$r"
STAU_JETZT="$UM_1005" lauf "$r"
pruefe "11 Anstoß-Hinweis wird nicht zu behoben" "POST angestossen" "$(log "$r")"

# 12 — Kopf zu jung: abwarten.
r="$(ohne_ci jung 5)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 300 ))
vorher="$(kopf "$r")"
STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "12 junger Kopf: kein Push" "$vorher" "$(kopf "$r")"
pruefe "12 junger Kopf: kein Hinweis" "" "$(log "$r")"

# 13 — Fremde Checks (Vorschau-Build) sind da, der CI-Lauf fehlt: das Alter zählt ab dem
# frühesten Check, nicht ab dem Commit-Datum.
r="$(ohne_ci fremdchecks 600)"
printf '%s\n' 'Cloudflare Pages|completed|success|2026-11-12T10:00:00Z|2026-11-12T10:00:30Z' | checks "$r"
vorher="$(kopf "$r")"
STAU_JETZT="$UM_1005" STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "13 fünf Minuten nach dem ersten Check: abwarten" "$vorher" "$(kopf "$r")"
STAU_JETZT="$UM_1200" STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "13 zwei Stunden danach: angestoßen" "$vorher" "$(git -C "$r" rev-parse origin/feature^1)"

# 14 — Nichts zu mergen (alpha steckt schon im Branch): Hinweis statt Push.
r="$(repo_neu nichtszumergen)"
aendere "$r" feature b.txt "feature"
STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
vorher="$(kopf "$r")"
STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "14 nichts zu mergen: kein Push" "$vorher" "$(kopf "$r")"
pruefe "14 nichts zu mergen: Hinweis" "POST ohne-ci" "$(log "$r")"
kommentar_enthaelt "14 Hinweis nennt den Grund" "$r" 'nichts hineinzumergen'

# 15 — Fork: Hinweis statt Push.
r="$(ohne_ci fork 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
vorher="$(kopf "$r")"
STAU_SCHREIBEN=1 lauf "$r" false true
git -C "$r" fetch -q origin
pruefe "15 Fork: kein Push" "$vorher" "$(kopf "$r")"
kommentar_enthaelt "15 Fork: Hinweis nennt den Grund" "$r" 'in einem Fork'

# 16 — Ohne Release-App: Hinweis statt Push.
r="$(ohne_ci ohneapp 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
vorher="$(kopf "$r")"
lauf "$r"
git -C "$r" fetch -q origin
pruefe "16 ohne App: kein Push" "$vorher" "$(kopf "$r")"
kommentar_enthaelt "16 ohne App: Hinweis nennt den Grund" "$r" 'Release-App ist nicht eingerichtet'

# 17 — Kopf-Branch heißt wie ein Ziel-Branch: nie ein Push.
r="$(repo_neu zielbranch)"
git -C "$r" checkout -q -b beta origin/alpha
printf 'beta\n' > "$r/b.txt"; git -C "$r" add -A; git -C "$r" commit -q -m beta
git -C "$r" push -q origin beta
git -C "$r" checkout -q --detach
aendere "$r" alpha a.txt "alpha"
STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/beta) + 2700 ))
vorher="$(kopf "$r" beta)"
STAU_SCHREIBEN=1 lauf "$r" false false false beta
git -C "$r" fetch -q origin
pruefe "17 Ziel-Branch als Kopf: kein Push" "$vorher" "$(kopf "$r" beta)"
kommentar_enthaelt "17 Hinweis nennt den Grund" "$r" 'heißt wie ein Ziel-Branch'

# 18 — Der Branch bewegt sich zwischen Bewertung und Push: abgewiesen, nichts überschrieben.
r="$(ohne_ci bewegt 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
alt="$(kopf "$r")"
# Ein zweiter Klon pusht einen Commit, den der erste noch nicht kennt.
git clone -q "$ARBEIT/bewegt.git" "$ARBEIT/bewegt-zweiter"
einrichten "$ARBEIT/bewegt-zweiter"
git -C "$ARBEIT/bewegt-zweiter" checkout -q feature
echo "fremd" > "$ARBEIT/bewegt-zweiter/fremd.txt"
git -C "$ARBEIT/bewegt-zweiter" add -A
git -C "$ARBEIT/bewegt-zweiter" commit -q -m fremd
git -C "$ARBEIT/bewegt-zweiter" push -q origin feature
fremd="$(git -C "$ARBEIT/bewegt-zweiter" rev-parse HEAD)"
code=0
( cd "$r" && STAU_FAKE="$(fake "$r")" STAU_SCHREIBEN=1 "$SKRIPT_UNTER_TEST" bewerte 7 feature "$alt" alpha false false false \
    "$(git -C "$r" log -1 --format=%ct "$alt")" ) \
  > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "18 bewegter Branch: Lauf bleibt grün" 0 "$code"
pruefe "18 bewegter Branch: fremder Commit bleibt Kopf" "$fremd" \
  "$(git -C "$ARBEIT/bewegt.git" rev-parse refs/heads/feature)"
pruefe "18 bewegter Branch: kein Hinweis" "" "$(log "$r")"

# 18a — Der Branch wurde inzwischen gelöscht (PR gemergt): er entsteht nicht neu.
r="$(ohne_ci geloescht 45)"; STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
alt="$(kopf "$r")"
git -C "$ARBEIT/geloescht.git" update-ref -d refs/heads/feature
code=0
( cd "$r" && STAU_FAKE="$(fake "$r")" STAU_SCHREIBEN=1 "$SKRIPT_UNTER_TEST" bewerte 7 feature "$alt" alpha false false false \
    "$(git -C "$r" log -1 --format=%ct "$alt")" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "18a gelöschter Branch: Lauf bleibt grün" 0 "$code"
pruefe "18a gelöschter Branch entsteht nicht neu" "" \
  "$(git -C "$ARBEIT/geloescht.git" rev-parse --verify --quiet refs/heads/feature || true)"
pruefe "18a gelöschter Branch: kein Hinweis" "" "$(log "$r")"

# 18b — Der Branch wurde per Force auf einen Vorfahren zurückgesetzt: die entfernten Commits
# kommen nicht zurück (ein einfacher Push wäre hier ein Fast-Forward).
r="$(ohne_ci zurueck 45)"
aendere "$r" feature e.txt "zweiter Commit auf feature"
STAU_JETZT=$(( $(git -C "$r" log -1 --format=%ct origin/feature) + 2700 ))
alt="$(kopf "$r")"
vorfahr="$(git -C "$r" rev-parse "$alt^")"
git -C "$ARBEIT/zurueck.git" update-ref refs/heads/feature "$vorfahr"
code=0
( cd "$r" && STAU_FAKE="$(fake "$r")" STAU_SCHREIBEN=1 "$SKRIPT_UNTER_TEST" bewerte 7 feature "$alt" alpha false false false \
    "$(git -C "$r" log -1 --format=%ct "$alt")" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "18b zurückgesetzter Branch: Lauf bleibt grün" 0 "$code"
pruefe "18b zurückgesetzter Branch bleibt, wo er ist" "$vorfahr" \
  "$(git -C "$ARBEIT/zurueck.git" rev-parse refs/heads/feature)"

# 18c — Alter Commit, eben erst gepusht (PR gerade geändert), noch kein Check: abwarten. Das
# Commit-Datum allein hätte hier sofort gemergt.
r="$(ohne_ci altercommit 600)"
vorher="$(kopf "$r")"
GEAENDERT=$((STAU_JETZT - 120)) STAU_SCHREIBEN=1 lauf "$r"
git -C "$r" fetch -q origin
pruefe "18c alter Commit, frischer PR-Stand: kein Push" "$vorher" "$(kopf "$r")"
pruefe "18c alter Commit, frischer PR-Stand: kein Hinweis" "" "$(log "$r")"

echo "==> Stau-Wächter: Hinweise und Liste"
export STAU_JETZT="$UM_1005"

# 24 — Kommentare nicht lesbar: kein zweiter Hinweis neben dem bestehenden.
r="$(repo_neu lesefehler)"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
lauf "$r"
touch "$(fake "$r")/kommentare-kaputt"
aendere "$r" feature b.txt "feature"
aendere "$r" alpha b.txt "alpha"
lauf "$r"
pruefe "24 Lesefehler schreibt nichts" "POST konflikt" "$(log "$r")"
rm "$(fake "$r")/kommentare-kaputt"

# 25 — Ein fremder Kommentar, der wie ein Hinweis beginnt, wird nicht angefasst.
r="$(repo_neu fremd)"
jq -n '[{id: 55, body: "<!-- stau-waechter:konflikt:abc123 -->\nvon Hand", user: {login: "jemand"}}]' \
  > "$(fake "$r")/kommentare.json"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
lauf "$r"
pruefe "25 fremder Kommentar bleibt, eigener kommt dazu" "POST konflikt" "$(log "$r")"
pruefe "25 beide Kommentare stehen" 2 "$(kommentare "$r")"

# 26 — Eine von Hand veränderte Marke im eigenen Hinweis: er wird ersetzt, nicht verdoppelt.
r="$(repo_neu marke)"
jq -n '[{id: 55, body: "<!-- stau-waechter:KAPUTT -->\nalt", user: {login: "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare.json"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
lauf "$r"
pruefe "26 kaputte Marke wird ersetzt" "DELETE POST konflikt" "$(log "$r")"
pruefe "26 es bleibt bei einem Hinweis" 1 "$(kommentare "$r")"

# 27 — Ziel ist kein Kanal-Branch: übersprungen.
r="$(repo_neu fremdziel)"
aendere "$r" feature a.txt "feature"
aendere "$r" alpha a.txt "alpha"
BASIS=irgendwas lauf "$r"
pruefe "27 fremdes Ziel schreibt nichts" "" "$(log "$r")"

# 28 — `alle`: liest die PR-Liste, holt die Köpfe und leitet Entwurf, Fork und Auto-Merge aus
# der Antwort ab. Drei PRs mit demselben Konflikt: einer aus dem Repo, ein Entwurf, ein Fork
# ohne CI-Lauf (der bekäme einen Push, wäre er nicht als Fork erkannt).
r="$(repo_neu liste)"
aendere "$r" feature a.txt "feature"
git -C "$r" push -q origin origin/feature:refs/heads/entwurf origin/feature:refs/heads/ausfork
aendere "$r" ausfork z.txt "konfliktfrei im fork"
aendere "$r" feature b.txt "noch ein Commit"
aendere "$r" alpha a.txt "alpha"
for paar in 7:feature 8:entwurf 9:ausfork; do
  git -C "$ARBEIT/liste.git" update-ref "refs/pull/${paar%%:*}/head" "refs/heads/${paar#*:}"
done
git -C "$ARBEIT/liste.git" update-ref refs/pull/9/head "$(git -C "$r" rev-parse origin/alpha~1)"
jq -n --arg k7 "$(kopf "$r" feature)" --arg k8 "$(kopf "$r" entwurf)" \
  --arg k9 "$(git -C "$r" rev-parse origin/alpha~1)" '[
  {number: 7, draft: false, auto_merge: null, updated_at: "2026-11-12T08:00:00Z",
   head: {ref: "feature", sha: $k7, repo: {full_name: "test/repo"}}, base: {ref: "alpha"}},
  {number: 8, draft: true, auto_merge: null, updated_at: "2026-11-12T08:00:00Z",
   head: {ref: "entwurf", sha: $k8, repo: {full_name: "test/repo"}}, base: {ref: "alpha"}},
  {number: 9, draft: false, auto_merge: {merge_method: "merge"}, updated_at: "2026-11-12T08:00:00Z",
   head: {ref: "ausfork", sha: $k9, repo: {full_name: "jemand/repo"}}, base: {ref: "alpha"}}
]' > "$(fake "$r")/pulls.json"
vorher_fork="$(git -C "$ARBEIT/liste.git" rev-parse refs/heads/ausfork)"
code=0
( cd "$r" && STAU_FAKE="$(fake "$r")" STAU_SCHREIBEN=1 "$SKRIPT_UNTER_TEST" alle ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "28 alle: Lauf grün" 0 "$code"
pruefe "28 alle: drei PRs gesehen" 3 "$(grep -c '^==> PR #' "$ARBEIT/ausgabe")"
pruefe "28 alle: Konflikt an #7 erkannt" 1 "$(grep -c 'Befund: Konflikt' "$ARBEIT/ausgabe")"
pruefe "28 alle: Entwurf übersprungen" 1 "$(grep -c 'Entwurf, übersprungen' "$ARBEIT/ausgabe")"
pruefe "28 alle: Fork bekommt keinen Push" "$vorher_fork" "$(git -C "$ARBEIT/liste.git" rev-parse refs/heads/ausfork)"
pruefe "28 alle: Fork als Grund genannt" 1 "$(jq '[.[] | select(.body | contains("in einem Fork"))] | length' "$(fake "$r")/kommentare-9.json")"

echo "==> Stau-Wächter: grün, aber nicht gemergt"
export STAU_JETZT="$UM_1200"

# 19 — Alles grün seit einer Stunde, Auto-Merge an: Hinweis.
r="$(repo_neu haengt)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
lauf "$r" false false true
pruefe "19 grün und Auto-Merge: Hinweis" "POST haengt" "$(log "$r")"

# 19b — Grün, nicht gemergt, und im Ruleset trägt `Migrationsnummern` eine falsche Quelle (wie am
# 14.11.2026, LLH-1895; seit LLH-2368 ist nur die Prüf-App richtig): der Hinweis nennt sie als
# wahrscheinliche Ursache. Die Prüf-App-ID reicht der Workflow aus der Repo-Variable durch.
export PRUEF_APP_ID=4242424
regeln() { # <klon> <integration_id von Migrationsnummern oder leer = die Prüf-App>
  jq -n --arg m "$2" --argjson app "$PRUEF_APP_ID" '[{type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: false,
      required_status_checks: [{context: "Schnellprüfungen", integration_id: 15368},
        {context: "Server-Binary", integration_id: 15368},
        {context: "Migrationsnummern", integration_id: (if $m == "" then $app else ($m | tonumber) end)},
        {context: "ADR-Nummern", integration_id: $app}]}}]' > "$(fake "$1")/regeln.json"
}
r="$(repo_neu haengtpin)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
regeln "$r" 15368
lauf "$r" false false true
pruefe "19b grün, Pin im Ruleset: Hinweis" "POST haengt" "$(log "$r")"
kommentar_enthaelt "19b Hinweis nennt die Ursache" "$r" "Wahrscheinliche Ursache"
kommentar_enthaelt "19b Hinweis nennt den Status" "$r" '`Migrationsnummern`'
kommentar_enthaelt "19b Hinweis nennt die Abhilfe" "$r" "Quelle auf die Prüf-App stellen"
pruefe "19b Regeln von alpha gelesen" "RULES alpha" "$(cat "$(fake "$r")/abfragen" 2> /dev/null)"
# Derselbe Lauf noch einmal: nichts Neues.
lauf "$r" false false true
pruefe "19b gleicher Befund mit gleicher Ursache schreibt nichts" "POST haengt" "$(log "$r")"
# Ein Aussetzer der API (Regeln kurz nicht lesbar) lässt den Hinweis mit Ursache stehen: sonst
# bekäme jeder hängende PR zwei neue Kommentare (Review des Fix-Commits).
mv "$(fake "$r")/regeln.json" "$(fake "$r")/regeln.weg"
lauf "$r" false false true
pruefe "19g Ruleset kurz nicht lesbar: Hinweis mit Ursache bleibt" "POST haengt" "$(log "$r")"
kommentar_enthaelt "19g Ursache steht weiter" "$r" "Wahrscheinliche Ursache"
mv "$(fake "$r")/regeln.weg" "$(fake "$r")/regeln.json"
lauf "$r" false false true
pruefe "19g wieder lesbar: nichts Neues" "POST haengt" "$(log "$r")"
# Ruleset inzwischen repariert, der PR mergt trotzdem nicht: der Hinweis nennt die alte Ursache
# nicht mehr (Review LLH-1894: eine veraltete Ursache führte auf die falsche Spur).
regeln "$r" ""
lauf "$r" false false true
pruefe "19b Ruleset repariert: Hinweis neu, ohne Ursache" "POST haengt DELETE POST haengt" "$(log "$r")"
pruefe "19b ohne Ursache" 0 "$(kommentar "$r" | grep -c 'Wahrscheinliche Ursache' || true)"

# 19f — Ein Hinweis ohne Ursache steht schon (alter Wächter oder Ruleset nicht lesbar), dann wird
# die Abweichung lesbar: der Hinweis wird mit Ursache neu geschrieben (Review LLH-1894).
r="$(repo_neu haengtspaet)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
lauf "$r" false false true
pruefe "19f Hinweis ohne Ursache" "POST haengt" "$(log "$r")"
lauf "$r" false false true
pruefe "19f Ruleset weiter nicht lesbar: nichts Neues" "POST haengt" "$(log "$r")"
regeln "$r" 15368
lauf "$r" false false true
pruefe "19f Ursache wird lesbar: Hinweis neu" "POST haengt DELETE POST haengt" "$(log "$r")"
kommentar_enthaelt "19f jetzt mit Ursache" "$r" "Wahrscheinliche Ursache"

# 19c — Ruleset in Ordnung: der Hinweis wie bisher, ohne Ursache.
r="$(repo_neu haengtgut)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
regeln "$r" ""
lauf "$r" false false true
pruefe "19c grün, Ruleset in Ordnung: Hinweis" "POST haengt" "$(log "$r")"
pruefe "19c ohne Ursache" 0 "$(kommentar "$r" | grep -c 'Wahrscheinliche Ursache' || true)"

# 19d — Ruleset nicht lesbar (Fall 19 hat keine Regeln): Hinweis ohne Ursache, kein Abbruch.
pruefe "19d nicht lesbar: ohne Ursache" 0 "$(kommentar "$(ls -d "$ARBEIT"/haengt | head -1)" | grep -c 'Wahrscheinliche Ursache' || true)"

# 19e — Kein Befund: das Ruleset wird gar nicht erst gelesen.
pruefe "19e ohne Befund keine Abfrage des Rulesets" "" "$(cat "$(fake "$ARBEIT/ruhig")/abfragen" 2> /dev/null)"

# 20 — Ohne Auto-Merge wartet der PR auf den Menschen: kein Befund.
r="$(repo_neu wartet)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
lauf "$r" false false false
pruefe "20 grün ohne Auto-Merge: nichts" "" "$(log "$r")"

# 21 — Ein Commit-Status steht noch aus (Migrationsnummern): kein Befund.
r="$(repo_neu statusoffen)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
echo pending > "$(fake "$r")/status/$(kopf "$r")"
lauf "$r" false false true
pruefe "21 offener Status: nichts" "" "$(log "$r")"

# 22 — Ein Check läuft noch: kein Befund.
r="$(repo_neu laeuft)"
aendere "$r" feature b.txt "feature"
printf '%s\n' \
  'Schnellprüfungen|completed|success|2026-11-12T10:00:00Z|2026-11-12T10:07:00Z' \
  'e2e 1/4|in_progress||2026-11-12T10:03:00Z|' | checks "$r"
lauf "$r" false false true
pruefe "22 laufender Check: nichts" "" "$(log "$r")"

# 23 — Gerade erst grün geworden: abwarten.
r="$(repo_neu frischgruen)"
aendere "$r" feature b.txt "feature"
ci_gruen "$r"
STAU_JETZT=$((UM_1005 + 3600)) lauf "$r" false false true # 11:05, fünf Minuten nach dem Ende
pruefe "23 frisch grün: nichts" "" "$(log "$r")"

# 37 — Je Name zählt der jüngste Check-Run (wie bei den Required Checks): ein abgebrochener
# erster Lauf auf demselben Kopf (ein neuer Lauf brach ihn ab) hält „grün, nicht gemergt“ nicht
# für immer zurück.
r="$(repo_neu neuerlauf)"
aendere "$r" feature b.txt "feature"
printf '%s\n' \
  'Schnellprüfungen|completed|success|2026-11-12T10:00:00Z|2026-11-12T10:07:00Z' \
  'e2e-Binary|completed|cancelled|2026-11-12T10:02:00Z|2026-11-12T10:10:00Z' \
  'e2e 1/4|completed|cancelled|2026-11-12T10:03:00Z|2026-11-12T10:10:00Z' \
  'e2e-Binary|completed|success|2026-11-12T10:12:00Z|2026-11-12T10:20:00Z' \
  'e2e 1/4|completed|success|2026-11-12T10:21:00Z|2026-11-12T11:00:00Z' | checks "$r"
lauf "$r" false false true
pruefe "37 abgebrochen, dann grün: grün, nicht gemergt" "POST haengt" "$(log "$r")"

# 37b — Ein Check rechnet neu (etwa ein neu gestarteter Lauf): ein jüngerer Check auf „läuft“
# neben dem älteren Grün. Der PR wartet zu Recht, kein „grün, nicht gemergt“. Und ein älterer,
# noch offener Check (überholter Lauf) neben einem jüngeren Grün hält ihn nicht auf.
r="$(repo_neu zielbaulaeuft)"
aendere "$r" feature b.txt "feature"
printf '%s\n' \
  'e2e 1/4|completed|success|2026-11-12T10:03:00Z|2026-11-12T11:00:00Z' \
  'Schnellprüfungen|completed|success|2026-11-12T10:05:00Z|2026-11-12T10:15:00Z' \
  'Schnellprüfungen|in_progress||2026-11-12T11:30:00Z|' | checks "$r"
lauf "$r" false false true
pruefe "37b Check rechnet neu: kein Befund" "" "$(log "$r")"
r="$(repo_neu zielbaualtoffen)"
aendere "$r" feature b.txt "feature"
printf '%s\n' \
  'e2e 1/4|completed|success|2026-11-12T10:03:00Z|2026-11-12T11:00:00Z' \
  'Schnellprüfungen|in_progress||2026-11-12T10:05:00Z|' \
  'Schnellprüfungen|completed|success|2026-11-12T10:20:00Z|2026-11-12T10:30:00Z' | checks "$r"
lauf "$r" false false true
pruefe "37b älterer offener neben jüngerem Grün: grün, nicht gemergt" "POST haengt" "$(log "$r")"

# 64 — Ein Hinweis der früheren Art `ohne-e2e` (die zweite Stufe gibt es nicht mehr, LLH-1889)
# steht noch am PR. Ohne Befund wird er wie jeder andere auf „behoben“ gesetzt.
r="$(repo_neu altesohnee2e)"
aendere "$r" feature b.txt "feature"
printf '%s\n' \
  'Schnellprüfungen|completed|success|2026-11-12T10:00:00Z|2026-11-12T10:07:00Z' \
  'Rust-Suite|completed|success|2026-11-12T10:00:05Z|2026-11-12T10:30:00Z' | checks "$r"
echo pending > "$(fake "$r")/status/$(kopf "$r")"
echo '[{"id": 400, "body": "<!-- stau-waechter:ohne-e2e:abc -->\ne2e-Stufe fehlt", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare.json"
GEAENDERT=$((UM_1200 - 7200)) lauf "$r" false false true
pruefe "64 alter Hinweis ohne-e2e wird behoben" "PATCH behoben" "$(log "$r")"
pruefe "64 es bleibt bei einem Hinweis" 1 "$(kommentare "$r")"

echo "==> Stau-Wächter: alpha rot (LLH-1849)"

# Ein Commit auf alpha mit dem Betreff eines PR-Merges (wie GitHub ihn schreibt).
alpha_merge() { # <klon> <nr> [datei] [inhalt]
  git -C "$1" checkout -q -B alpha origin/alpha
  printf '%s\n' "${4:-$2}" > "$1/${3:-m$2.txt}"
  git -C "$1" add -A
  git -C "$1" commit -q -m "Merge pull request #$2 from test/zweig$2"
  git -C "$1" push -q origin alpha
  git -C "$1" checkout -q --detach
  git -C "$1" fetch -q origin
}
# Ein PR-Branch, abgezweigt vom aktuellen alpha, mit einer eigenen Datei.
zweig() { # <klon> <branch> [datei] [inhalt]
  git -C "$1" push -q origin "origin/alpha:refs/heads/$2"
  git -C "$1" fetch -q origin
  aendere "$1" "$2" "${3:-$2.txt}" "${4:-$2}"
}
# CI-Läufe auf alpha, neuester zuerst: Zeilen "<id>|<sha>|<status>|<conclusion>|<ende>[|<versuch>]".
laeufe() { # <klon>
  jq -R -s '{workflow_runs: [split("\n")[] | select(length > 0) | split("|")
      | {id: (.[0] | tonumber), head_sha: .[1], status: .[2],
         conclusion: (if .[3] == "" then null else .[3] end), updated_at: .[4],
         run_attempt: ((.[5] // "1") | tonumber),
         html_url: ("https://github.com/test/repo/actions/runs/" + .[0])}]}' \
    > "$(fake "$1")/laeufe.json"
}
# Jobs eines Laufs: Zeilen "<name>|<conclusion>".
jobs_von() { # <klon> <lauf-id>
  mkdir -p "$(fake "$1")/jobs"
  jq -R -s '{jobs: [split("\n")[] | select(length > 0) | split("|")
      | {name: .[0], status: "completed", conclusion: .[1]}]}' > "$(fake "$1")/jobs/$2.json"
}
# Offene PRs: Zeilen "<nr>|<branch>|<entwurf>|<fork>|<login>|<labels, kommagetrennt>".
prs() { # <klon>
  local nr br entwurf fork login labels repo json='[]'
  while IFS='|' read -r nr br entwurf fork login labels; do
    repo=test/repo; [ "$fork" = true ] && repo=jemand/repo
    json="$(jq --argjson nr "$nr" --arg br "$br" --arg sha "$(kopf "$1" "$br")" \
      --argjson entwurf "$entwurf" --arg repo "$repo" --arg login "$login" --arg labels "$labels" \
      '. + [{number: $nr, draft: $entwurf, auto_merge: null, updated_at: "2026-11-12T08:00:00Z",
             user: {login: $login}, labels: ($labels | split(",") | map(select(length > 0) | {name: .})),
             head: {ref: $br, sha: $sha, repo: {full_name: $repo}}, base: {ref: "alpha"}}]' <<< "$json")"
  done
  printf '%s\n' "$json" > "$(fake "$1")/pulls.json"
}
alpha_lauf() { # <klon>
  local code=0
  ( cd "$1" && STAU_FAKE="$(fake "$1")" STAU_SCHREIBEN="${SCHREIBEN:-1}" "$SKRIPT_UNTER_TEST" alpha ) \
    > "$ARBEIT/ausgabe" 2>&1 || code=$?
  [ "$code" = 0 ] || { echo "  FEHL alpha-Lauf endete mit Exit $code:" >&2; sed 's/^/       /' "$ARBEIT/ausgabe" >&2; fehler=$((fehler + 1)); }
}
zaehle() { grep -cxF -- "$2" "$(fake "$1")/log" || true; } # <klon> <log-zeile>
kommentar_von() { jq -r 'last | .body // ""' "$(fake "$1")/kommentare-$2.json" 2> /dev/null || true; }
pr_kommentar_enthaelt() { # <name> <klon> <nr> <text>
  if kommentar_von "$2" "$3" | grep -qF -- "$4"; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — '$4' fehlt im Kommentar an #$3:" >&2
    kommentar_von "$2" "$3" | sed 's/^/         /' >&2
    fehler=$((fehler + 1))
  fi
}
# Checks eines beliebigen Branch-Kopfes (wie `checks`, aber für <branch>).
checks_von() { # <klon> <branch>  (Zeilen auf stdin)
  jq -R -s '{check_runs: [split("\n")[] | select(length > 0) | split("|")
      | {name: .[0], status: .[1], conclusion: (if .[2] == "" then null else .[2] end),
         started_at: .[3], completed_at: (if .[4] == "" then null else .[4] end)}]}' \
    > "$(fake "$1")/checks/$(kopf "$1" "$2").json"
}
UM_1035=1794479700 # 2026-11-12T10:35:00Z
UM_1131=1794483060 # 2026-11-12T11:31:00Z
UM_1136=1794483360 # 2026-11-12T11:36:00Z
UM_1155=1794484500 # 2026-11-12T11:55:00Z

# Lage wie am 12.11.: alpha grün (G), dann #1319 und #1315 gemergt, der Lauf darauf ist rot.
r="$(repo_neu alpharot)"
G="$(kopf "$r" alpha)"
zweig "$r" f11; zweig "$r" f12; zweig "$r" f13; zweig "$r" f14 a.txt "f14 ändert a"
zweig "$r" dep; zweig "$r" ausfork; zweig "$r" entwurf; zweig "$r" f05
alpha_merge "$r" 1319
alpha_merge "$r" 1315
F="$(kopf "$r" alpha)"
printf '%s\n' "1002|$F|completed|failure|2026-11-12T10:30:00Z" \
  "1001|$G|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' 'Schnellprüfungen|success' 'Rust-Suite|failure' 'Frontend-Suite 1/4|success' \
  'Release|skipped' | jobs_von "$r" 1002
printf '%s\n' '8|ausfork|false|true|jemand|' '9|dep|false|false|dependabot[bot]|' \
  '10|entwurf|true|false|ruben|' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' \
  '13|f13|false|false|ruben|' | prs "$r"
# #12 trägt schon einen Konflikt-Hinweis des Wächters.
echo '[{"id": 500, "body": "<!-- stau-waechter:konflikt:abc -->\nKonflikt", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare-12.json"
export STAU_JETZT="$UM_1035"

# 41 — alpha rot: der älteste Kandidat ist zuständig, alle übrigen warten.
alpha_lauf "$r"
pruefe "41 #11 bekommt den Auftrag" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"
pruefe "41 #12 wartet" 1 "$(zaehle "$r" 'POST#12 alpha-wartet')"
pruefe "41 #13 wartet" 1 "$(zaehle "$r" 'POST#13 alpha-wartet')"
pruefe "41 Fork ist nicht zuständig, wartet" 1 "$(zaehle "$r" 'POST#8 alpha-wartet')"
pruefe "41 Dependabot ist nicht zuständig, wartet" 1 "$(zaehle "$r" 'POST#9 alpha-wartet')"
pruefe "41 Entwurf bekommt nichts" 0 "$(grep -c '#10' "$(fake "$r")/log" || true)"
pr_kommentar_enthaelt "41 Auftrag nennt die Ursache #1319" "$r" 11 '#1319'
pr_kommentar_enthaelt "41 Auftrag nennt die Ursache #1315" "$r" 11 '#1315'
pr_kommentar_enthaelt "41 Auftrag nennt den roten Job" "$r" 11 'Rust-Suite'
pr_kommentar_enthaelt "41 Auftrag nennt das Label" "$r" 11 'alpha-rot'
pr_kommentar_enthaelt "41 Wartende sollen nicht reparieren" "$r" 12 'nicht selbst'
pruefe "41 Konflikt-Hinweis an #12 bleibt" 1 \
  "$(jq '[.[] | select(.body | startswith("<!-- stau-waechter:konflikt:"))] | length' "$(fake "$r")/kommentare-12.json")"
pruefe "41 #12 trägt beide Hinweise" 2 "$(jq length "$(fake "$r")/kommentare-12.json")"
pruefe "41 das fehlende Label alpha-rot wird angelegt" 1 "$(zaehle "$r" 'LABEL alpha-rot')"

# 42 — Gleicher Befund noch einmal: kein Schreibzugriff.
vorher="$(wc -l < "$(fake "$r")/log")"
alpha_lauf "$r"
pruefe "42 gleicher Befund schreibt nichts" "$vorher" "$(wc -l < "$(fake "$r")/log")"

# 53 — Mitten in der Stunde kommt ein PR mit kleinerer Nummer dazu: der Auftrag haftet an #11.
export STAU_JETZT=$((UM_1035 + 900))
printf '%s\n' '5|f05|false|false|ruben|' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' \
  '13|f13|false|false|ruben|' | prs "$r"
alpha_lauf "$r"
pruefe "53 #11 behält den Auftrag" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"
pruefe "53 der neue #5 wartet" 1 "$(zaehle "$r" 'POST#5 alpha-wartet')"
pruefe "53 #11 bekommt keinen neuen Kommentar" 0 "$(zaehle "$r" 'DELETE#11')"

# 43 — Nach einer vollen Stunde ohne Fix-PR geht der Auftrag an den nächsten nach #11; Wartende
# bekommen nichts Neues. (Vor Ablauf der Stunde, um 11:31, bleibt er bei #11.)
export STAU_JETZT="$UM_1131"
alpha_lauf "$r"
pruefe "43 vor Ablauf der Stunde: #11 behält den Auftrag" 0 "$(zaehle "$r" 'DELETE#11')"
export STAU_JETZT="$UM_1136"
alpha_lauf "$r"
pruefe "43 #12 bekommt den Auftrag" 1 "$(zaehle "$r" 'POST#12 alpha-zustaendig')"
pruefe "43 #11 wartet jetzt" 1 "$(zaehle "$r" 'POST#11 alpha-wartet')"
pruefe "43 #13 bekommt keinen neuen Kommentar" 1 "$(zaehle "$r" 'POST#13 alpha-wartet')"

# 44 — Ein Fix-PR mit Label alpha-rot: er ist zuständig, die übrigen erfahren, wer es ist.
printf '%s\n' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' \
  '13|f13|false|false|ruben|alpha-rot' | prs "$r"
alpha_lauf "$r"
pruefe "44 Fix-PR #13 bekommt die Bestätigung" 1 "$(zaehle "$r" 'POST#13 alpha-fix')"
pruefe "44 #12 verliert den Auftrag (zweites Warten nach 41)" 2 "$(zaehle "$r" 'POST#12 alpha-wartet')"
pr_kommentar_enthaelt "44 Wartende erfahren den Fix-PR" "$r" 11 '#13'

# 45 — Zwei Fix-PRs: der ältere zählt, der jüngere ist doppelt.
printf '%s\n' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' \
  '13|f13|false|false|ruben|alpha-rot' '14|f14|false|false|ruben|alpha-rot,e2e' | prs "$r"
alpha_lauf "$r"
pruefe "45 #14 ist doppelt" 1 "$(zaehle "$r" 'POST#14 alpha-doppelt')"
pruefe "45 #13 bleibt Fix ohne neuen Kommentar" 1 "$(zaehle "$r" 'POST#13 alpha-fix')"
pr_kommentar_enthaelt "45 doppelt nennt den älteren Fix" "$r" 14 '#13'

# 46 — Nach dem Fix: alpha grün. Roter PR bekommt alpha hineingemergt, grüner nur „behoben“,
# einer mit Konflikt nichts.
alpha_merge "$r" 13 a.txt "fix ändert a"
H="$(kopf "$r" alpha)"
printf '%s\n' "1003|$H|completed|success|2026-11-12T11:50:00Z" \
  "1002|$F|completed|failure|2026-11-12T10:30:00Z" \
  "1001|$G|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' \
  '14|f14|false|false|ruben|alpha-rot,e2e' | prs "$r"
printf '%s\n' 'Schnellprüfungen|completed|success|2026-11-12T10:40:00Z|2026-11-12T10:45:00Z' \
  'Rust-Suite|completed|failure|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f12
printf '%s\n' 'Schnellprüfungen|completed|success|2026-11-12T10:40:00Z|2026-11-12T10:45:00Z' \
  'Rust-Suite|completed|success|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f11
printf '%s\n' 'Rust-Suite|completed|failure|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f14
vorher11="$(kopf "$r" f11)"; vorher12="$(kopf "$r" f12)"; vorher14="$(kopf "$r" f14)"
export STAU_JETZT="$UM_1155"
alpha_lauf "$r"
git -C "$r" fetch -q origin
pruefe "46 roter #12 bekommt einen neuen Commit" 1 \
  "$( [ "$(kopf "$r" f12)" != "$vorher12" ] && echo 1 || echo 0)"
pruefe "46 der Commit enthält das grüne alpha" 0 \
  "$(git -C "$r" merge-base --is-ancestor "$H" "$(kopf "$r" f12)"; echo $?)"
pruefe "46 der Commit trägt den Trailer" "$TRAILER" \
  "$(git -C "$r" log -1 --format='%(trailers:key=Stau-Waechter)' "$(kopf "$r" f12)" | sed '/^$/d')"
pruefe "46 #12 Hinweis angestoßen" 1 "$(zaehle "$r" 'POST#12 alpha-angestossen')"
pruefe "46 grüner #11 bleibt unberührt" "$vorher11" "$(kopf "$r" f11)"
pruefe "46 #11 Hinweis behoben" 1 "$(zaehle "$r" 'PATCH#11 alpha-behoben')"
pruefe "46 #14 mit Konflikt bleibt unberührt" "$vorher14" "$(kopf "$r" f14)"
pruefe "46 #14 Hinweis behoben" 1 "$(zaehle "$r" 'PATCH#14 alpha-behoben')"

# 47 — Noch einmal: nichts mehr zu tun.
vorher="$(wc -l < "$(fake "$r")/log")"
alpha_lauf "$r"
pruefe "47 nach dem Fix schreibt ein zweiter Lauf nichts" "$vorher" "$(wc -l < "$(fake "$r")/log")"

# 51 — Schleifenbremse: der PR enthält das grüne alpha schon (selbst gemergt), seine CI ist
# trotzdem rot. Der Wächter mergt nicht noch einmal, der Hinweis wird „behoben“.
r="$(repo_neu bremse)"
zweig "$r" f11
alpha_merge "$r" 20
GRUEN="$(kopf "$r" alpha)"
git -C "$r" checkout -q -B f11 origin/f11
git -C "$r" merge -q --no-edit origin/alpha
git -C "$r" push -q origin f11
git -C "$r" checkout -q --detach
git -C "$r" fetch -q origin
printf '%s\n' "4002|$GRUEN|completed|success|2026-11-12T11:50:00Z" | laeufe "$r"
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
printf '%s\n' 'Rust-Suite|completed|failure|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f11
echo '[{"id": 600, "body": "<!-- stau-waechter-alpha:wartet:abc -->\nalpha ist rot", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare-11.json"
vorher11="$(kopf "$r" f11)"
export STAU_JETZT="$UM_1155"
alpha_lauf "$r"
git -C "$r" fetch -q origin
pruefe "51 grüner Stand schon im PR: kein Push" "$vorher11" "$(kopf "$r" f11)"
pruefe "51 Hinweis behoben" "PATCH#11 alpha-behoben" "$(log "$r")"

# 52 — Der Workflow ruft nur `alle`: auch dort kommt der Befund „alpha rot“ an.
r="$(repo_neu alleweg)"
zweig "$r" f11
alpha_merge "$r" 30
printf '%s\n' "5002|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" \
  "5001|$(git -C "$r" rev-parse origin/alpha~1)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 5002
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
ci_gruen "$r"
export STAU_JETZT="$UM_1035"
code=0
( cd "$r" && STAU_FAKE="$(fake "$r")" "$SKRIPT_UNTER_TEST" alle ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "52 alle: Lauf grün" 0 "$code"
pruefe "52 alle: #11 bekommt den Auftrag" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"

# 54 — Der rote Lauf wird neu gestartet (gleiche ID, Versuch 2, läuft noch): der Zustand ist
# unklar, nicht grün. Kein Hinweis wird „behoben“, nichts wird gemergt.
r="$(repo_neu rerun)"
zweig "$r" f11
alpha_merge "$r" 40
printf '%s\n' "6002|$(kopf "$r" alpha)|in_progress||2026-11-12T11:00:00Z|2" \
  "6001|$(git -C "$r" rev-parse origin/alpha~1)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
printf '%s\n' 'Rust-Suite|completed|failure|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f11
echo '[{"id": 700, "body": "<!-- stau-waechter-alpha:zustaendig:abc -->\nalpha ist rot", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare-11.json"
vorher11="$(kopf "$r" f11)"
export STAU_JETZT="$UM_1155"
alpha_lauf "$r"
pruefe "54 Re-run läuft: kein Schreibzugriff" "" "$(log "$r")"
pruefe "54 Re-run läuft: kein Merge" "$vorher11" "$(kopf "$r" f11)"

# 55 — Die Jobs des roten Laufs sind nicht lesbar: unklar, nicht grün.
printf '%s\n' "6002|$(kopf "$r" alpha)|completed|failure|2026-11-12T11:30:00Z|2" \
  "6001|$(git -C "$r" rev-parse origin/alpha~1)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
touch "$(fake "$r")/jobs-kaputt"
alpha_lauf "$r"
pruefe "55 Jobs nicht lesbar: kein Schreibzugriff" "" "$(log "$r")"
rm -f "$(fake "$r")/jobs-kaputt"

# 56 — alpha wieder grün, aber die Checks des PRs sind nicht lesbar: der Hinweis bleibt offen,
# beim nächsten lesbaren Lauf wird gemergt.
alpha_merge "$r" 41
printf '%s\n' "6003|$(kopf "$r" alpha)|completed|success|2026-11-12T11:50:00Z" | laeufe "$r"
touch "$(fake "$r")/checks-kaputt"
alpha_lauf "$r"
pruefe "56 Checks nicht lesbar: Hinweis bleibt" "" "$(log "$r")"
rm -f "$(fake "$r")/checks-kaputt"
# 57 — Die CI des PRs läuft noch: abwarten, Hinweis bleibt.
printf '%s\n' 'Rust-Suite|in_progress||2026-11-12T11:40:00Z|' | checks_von "$r" f11
alpha_lauf "$r"
pruefe "57 PR-CI läuft noch: Hinweis bleibt" "" "$(log "$r")"
printf '%s\n' 'Rust-Suite|completed|failure|2026-11-12T10:40:00Z|2026-11-12T11:00:00Z' | checks_von "$r" f11
alpha_lauf "$r"
git -C "$r" fetch -q origin
pruefe "57 danach lesbar und rot: alpha wird hineingemergt" 1 "$(zaehle "$r" 'POST#11 alpha-angestossen')"

# 58 — Ein Entwurf mit Auftrag: bei rotem alpha wird der Auftrag zu „wartet“, bei grünem „behoben“.
r="$(repo_neu entwurfauftrag)"
zweig "$r" f11; zweig "$r" f12
alpha_merge "$r" 50
printf '%s\n' "7002|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" \
  "7001|$(git -C "$r" rev-parse origin/alpha~1)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 7002
printf '%s\n' '11|f11|true|false|ruben|' '12|f12|false|false|ruben|' | prs "$r"
echo '[{"id": 800, "body": "<!-- stau-waechter-alpha:zustaendig:abc -->\nalpha ist rot", "user": {"login": "github-actions[bot]"}, "created_at": "2026-11-12T10:31:00Z"}]' \
  > "$(fake "$r")/kommentare-11.json"
touch "$(fake "$r")/label-alpha-rot"
export STAU_JETZT="$UM_1035"
alpha_lauf "$r"
pruefe "58 Entwurf verliert den Auftrag" 1 "$(zaehle "$r" 'POST#11 alpha-wartet')"
pruefe "58 #12 übernimmt" 1 "$(zaehle "$r" 'POST#12 alpha-zustaendig')"
printf '%s\n' "7003|$(kopf "$r" alpha)|completed|success|2026-11-12T11:00:00Z" | laeufe "$r"
alpha_lauf "$r"
pruefe "58 grün: auch der Entwurf zeigt behoben" 1 "$(zaehle "$r" 'PATCH#11 alpha-behoben')"

# 59 — Kein Kandidat (nur Dependabot): niemand ist zuständig, und der Hinweis sagt das.
r="$(repo_neu niemand)"
zweig "$r" dep
alpha_merge "$r" 60
printf '%s\n' "8002|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 8002
printf '%s\n' '9|dep|false|false|dependabot[bot]|' | prs "$r"
alpha_lauf "$r"
pr_kommentar_enthaelt "59 ohne Kandidaten: Hinweis sagt, dass niemand beauftragt ist" "$r" 9 'Kein offener PR'

# 60 — Zwei Fix-PRs als Entwurf (so empfiehlt es der Auftrag): der zweite ist doppelt.
r="$(repo_neu entwurffixe)"
zweig "$r" f11; zweig "$r" f13; zweig "$r" f14
alpha_merge "$r" 70
printf '%s\n' "9002|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 9002
printf '%s\n' '11|f11|false|false|ruben|' '13|f13|true|false|ruben|alpha-rot' '14|f14|true|false|ruben|alpha-rot' | prs "$r"
touch "$(fake "$r")/label-alpha-rot"
export STAU_JETZT="$UM_1035"
alpha_lauf "$r"
pruefe "60 Entwurf #13 ist der Fix" 1 "$(zaehle "$r" 'POST#13 alpha-fix')"
pruefe "60 Entwurf #14 ist doppelt" 1 "$(zaehle "$r" 'POST#14 alpha-doppelt')"

# 61 — Der Halter ist kurz nicht lesbar: der Auftrag springt nicht, die Runde schreibt nichts.
r="$(repo_neu halterkaputt)"
zweig "$r" f11; zweig "$r" f12
alpha_merge "$r" 80
printf '%s\n' "9102|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 9102
printf '%s\n' '11|f11|false|false|ruben|' '12|f12|false|false|ruben|' | prs "$r"
touch "$(fake "$r")/label-alpha-rot"
echo '[{"id": 900, "body": "<!-- stau-waechter-alpha:zustaendig:abc -->\nAuftrag", "user": {"login": "github-actions[bot]"}, "created_at": "2026-11-12T10:30:00Z"}]' \
  > "$(fake "$r")/kommentare-12.json"
touch "$(fake "$r")/kommentare-kaputt-12"
alpha_lauf "$r"
pruefe "61 Halter nicht lesbar: kein Schreibzugriff" "" "$(log "$r")"

# 62 — Neue rote Jobs (ein weiterer roter Lauf) erneuern den Auftrag nicht: er haftet ab seiner
# Erteilung, sonst behielte ein untätiger Halter ihn bei wechselnden Fehlern für immer.
rm -f "$(fake "$r")/kommentare-kaputt-12"
alpha_lauf "$r"
vorher="$(wc -l < "$(fake "$r")/log")"
printf '%s\n' "9103|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:50:00Z" \
  "9102|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' 'Frontend-Suite 1/4|failure' | jobs_von "$r" 9103
export STAU_JETZT=$((UM_1035 + 600))
alpha_lauf "$r"
pruefe "62 andere rote Jobs: Auftrag an #12 bleibt unverändert" 0 "$(tail -n +"$((vorher + 1))" "$(fake "$r")/log" | grep -c '#12' || true)"
export STAU_JETZT="$UM_1136"
alpha_lauf "$r"
pruefe "62 nach der Stunde ab Erteilung geht der Auftrag weiter" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"

# 63 — alpha wieder grün, der PR trägt nur grüne und abgebrochene Checks: nichts läuft, der
# Hinweis wird behoben (nicht „läuft noch“ für immer).
r="$(repo_neu abgebrochen)"
zweig "$r" f11
printf '%s\n' "9202|$(kopf "$r" alpha)|completed|success|2026-11-12T11:50:00Z" | laeufe "$r"
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
printf '%s\n' 'Schnellprüfungen|completed|success|2026-11-12T10:40:00Z|2026-11-12T10:45:00Z' \
  'e2e-Binary|completed|cancelled|2026-11-12T10:40:00Z|2026-11-12T10:50:00Z' | checks_von "$r" f11
echo '[{"id": 950, "body": "<!-- stau-waechter-alpha:wartet:abc -->\nalpha ist rot", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare-11.json"
export STAU_JETZT="$UM_1155"
alpha_lauf "$r"
pruefe "63 abgebrochener Check: Hinweis behoben" "PATCH#11 alpha-behoben" "$(log "$r")"

# 48 — Nur der Release scheitert: alpha gilt nicht als rot.
r="$(repo_neu nurrelease)"
zweig "$r" f11
printf '%s\n' "2002|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
# Der Release ist ein wiederverwendbarer Workflow: sein Job heißt „Release / release“ (ci.yml).
printf '%s\n' 'Schnellprüfungen|success' 'Rust-Suite|success' 'Release / release|failure' | jobs_von "$r" 2002
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
export STAU_JETZT="$UM_1035"
alpha_lauf "$r"
pruefe "48 nur Release rot: kein Hinweis" "" "$(log "$r")"

# 48b — Seit LLH-1896 stehen die Suiten in `suiten.yml`: ihre Jobs heißen „Suiten / …“, und der
# Release-Aufruf meldet bei roter Suite „Release“ übersprungen. Rot bleibt rot, der Job wird genannt.
r="$(repo_neu suitenrot)"
zweig "$r" f11
printf '%s
' "2102|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s
' 'Schnellprüfungen|success' 'Suiten / Rust-Suite|failure' 'Suiten / e2e / e2e 1/4|success' \
  'Suiten / Testberichte zusammenführen|success' 'Release|skipped' | jobs_von "$r" 2102
printf '%s
' '11|f11|false|false|ruben|' | prs "$r"
export STAU_JETZT="$UM_1035"
alpha_lauf "$r"
pruefe "48b rote Suite in suiten.yml: alpha rot" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"
pr_kommentar_enthaelt "48b nennt den roten Job mit Präfix" "$r" 11 'Suiten / Rust-Suite'

# 48c — Nur der Release scheitert, die Suiten aus `suiten.yml` sind grün: alpha gilt nicht als rot.
r="$(repo_neu suitengruen)"
zweig "$r" f11
printf '%s
' "2202|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" | laeufe "$r"
printf '%s
' 'Schnellprüfungen|success' 'Suiten / Rust-Suite|success' 'Release / release|failure' | jobs_von "$r" 2202
printf '%s
' '11|f11|false|false|ruben|' | prs "$r"
alpha_lauf "$r"
pruefe "48c Suiten grün, nur Release rot: kein Hinweis" "" "$(log "$r")"

# 49 — Der jüngste Lauf läuft noch, der davor war grün: alpha gilt nicht als rot.
r="$(repo_neu laeuftnoch)"
zweig "$r" f11
printf '%s\n' "3002|$(kopf "$r" alpha)|in_progress||2026-11-12T10:30:00Z" \
  "3001|$(kopf "$r" alpha)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
alpha_lauf "$r"
pruefe "49 Lauf läuft noch: kein Hinweis" "" "$(log "$r")"

# 50 — Läufe nicht lesbar: nichts schreiben, aber auch nicht scheitern.
touch "$(fake "$r")/laeufe-kaputt"
alpha_lauf "$r"
pruefe "50 Läufe nicht lesbar: kein Schreibzugriff" "" "$(log "$r")"

# 65 — Der jüngste abgeschlossene Lauf ist abgebrochen (ein neuer Push brach seine Tests ab), der
# davor grün: alpha gilt nicht als rot, sondern als grün. Ein alter Hinweis wird „behoben“.
r="$(repo_neu abbruchalpha)"
zweig "$r" f11
printf '%s\n' "9302|$(kopf "$r" alpha)|completed|cancelled|2026-11-12T10:40:00Z" \
  "9301|$(kopf "$r" alpha)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|cancelled' | jobs_von "$r" 9302
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
printf '%s\n' 'Schnellprüfungen|completed|success|2026-11-12T10:40:00Z|2026-11-12T10:45:00Z' | checks_von "$r" f11
echo '[{"id": 960, "body": "<!-- stau-waechter-alpha:wartet:abc -->\nalpha ist rot", "user": {"login": "github-actions[bot]"}}]' \
  > "$(fake "$r")/kommentare-11.json"
export STAU_JETZT="$UM_1035"
alpha_lauf "$r"
pruefe "65 abgebrochener jüngster Lauf, davor grün: alpha nicht rot" "PATCH#11 alpha-behoben" "$(log "$r")"

# 65b — Abgebrochen, davor rot: es zählt der Lauf davor, alpha ist rot.
r="$(repo_neu abbruchrot)"
zweig "$r" f11
alpha_merge "$r" 90
printf '%s\n' "9403|$(kopf "$r" alpha)|completed|cancelled|2026-11-12T10:40:00Z" \
  "9402|$(kopf "$r" alpha)|completed|failure|2026-11-12T10:30:00Z" \
  "9401|$(git -C "$r" rev-parse origin/alpha~1)|completed|success|2026-11-12T10:00:00Z" | laeufe "$r"
printf '%s\n' 'Rust-Suite|failure' | jobs_von "$r" 9402
printf '%s\n' '11|f11|false|false|ruben|' | prs "$r"
touch "$(fake "$r")/label-alpha-rot"
alpha_lauf "$r"
pruefe "65b abgebrochen, davor rot: Auftrag an #11" 1 "$(zaehle "$r" 'POST#11 alpha-zustaendig')"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Stau-Wächter-Selbsttest." >&2
  exit 1
fi
echo "==> OK: Stau-Wächter-Selbsttest."
