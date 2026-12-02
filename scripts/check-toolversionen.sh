#!/usr/bin/env bash
# Node und pnpm aus EINER Quelle (LFH-773): `[tools]` in mise.toml. Skripte rufen
# `mise exec -- …`, die Workflows `jdx/mise-action` ohne `install_args` — beide lesen den Block
# selbst. Was die Zahl trotzdem tragen muss, weil ein anderes Werkzeug sie liest, prüft dieses
# Skript gegen den Block:
#
#   - `packageManager` in package.json, frontend/package.json und website/package.json
#     (corepack, pnpm)
#   - `engines.node` in denselben drei package.json (pnpm prüft die Node-Version)
#   - website/.node-version: Cloudflare Pages baut die Website mit der Node-Version aus dieser
#     Datei und liest `engines` nicht (LLH-1884; ohne Datei nahm es seine Vorgabe 22.x)
#   - die Node-Version des Devcontainers (.devcontainer/devcontainer.json)
#
# Dazu die Prüfsummen (LLH-2355): mise.lock nennt Node und pnpm in genau dieser Version, mit
# sha256 und https-URL für jede Plattform aus `lockfile_platforms`; jeder Workflow mit
# `jdx/mise-action` setzt `MISE_LOCKED: 1` und eine mise-Version, die die Lockdatei versteht.
#
# Und es bricht an jeder harten `node@<zahl>`/`pnpm@<zahl>` sowie an `actions/setup-node` in
# scripts/, .github/, README.md und .claude/skills/: dort entstand die Drift, die das Ticket
# vorfand (30 Kopien derselben Zahl, eine davon ohne Node-Pin).
#
# Aufruf: scripts/check-toolversionen.sh [<repo-wurzel>]   (Selbsttest: *.test.sh daneben)
set -euo pipefail

EIGENE_WURZEL="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$EIGENE_WURZEL}"
fehler=0

melde() {
  echo "FEHLER: $1" >&2
  fehler=$((fehler + 1))
}

# Liest `<name> = "<wert>"` aus dem `[tools]`-Block von mise.toml — bewusst ohne mise, damit
# ein fehlender Block als solcher gemeldet wird.
tool_version() { # <name>
  awk -v name="$1" '
    /^\[/ { drin = ($0 == "[tools]"); next }
    drin {
      zeile = $0
      sub(/[[:space:]]*#.*/, "", zeile)
      if (zeile ~ "^[[:space:]]*" name "[[:space:]]*=") {
        sub(/^[^=]*=[[:space:]]*"/, "", zeile)
        sub(/".*$/, "", zeile)
        print zeile
        exit
      }
    }
  ' "$ROOT/mise.toml"
}

NODE="$(tool_version node)"
PNPM="$(tool_version pnpm)"
[ -n "$NODE" ] || melde "mise.toml: [tools] nennt keine Node-Version (node = \"…\")."
[ -n "$PNPM" ] || melde "mise.toml: [tools] nennt keine pnpm-Version (pnpm = \"…\")."
if [ "$fehler" -gt 0 ]; then
  exit 1
fi
echo "==> Quelle mise.toml [tools]: node $NODE, pnpm $PNPM"

# Liest einen Wert aus einer JSON-Datei (Pfadteile mit \x1f getrennt). Node über mise wie in
# den übrigen Skripten (jq ist keine Projektvoraussetzung) — und zwar das Node des Repos, in
# dem dieser Guard liegt, nicht das des geprüften Baums: dessen Zahl steht gerade in Frage.
json_wert() { # <datei> <pfad>
  mise -C "$EIGENE_WURZEL" exec -- node -e '
    const fs = require("node:fs");
    // devcontainer.json ist JSONC: Kommentare (nicht in Strings) und hängende Kommata raus.
    const text = fs.readFileSync(process.argv[1], "utf8")
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s ?? "")
      .replace(/,(\s*[}\]])/g, "$1");
    let wert = JSON.parse(text);
    for (const teil of process.argv[2].split("\x1f")) wert = wert?.[teil];
    console.log(wert ?? "");
  ' "$1" "$2"
}

pruefe_gleich() { # <beschreibung> <soll> <ist>
  if [ "$2" = "$3" ]; then
    echo "    ok   $1 = $3"
  else
    melde "$1 ist '${3:-<fehlt>}', mise.toml sagt '$2'."
  fi
}

for paket in package.json frontend/package.json website/package.json; do
  pruefe_gleich "$paket packageManager" "pnpm@$PNPM" "$(json_wert "$ROOT/$paket" packageManager)"
  pruefe_gleich "$paket engines.node" "$NODE" "$(json_wert "$ROOT/$paket" $'engines\x1fnode')"
done
# Erste Zeile, ohne Leerraum und Windows-Zeilenende; ein führendes `v` gilt als Abweichung,
# damit die Datei Zeichen für Zeichen der Zahl aus mise.toml folgt.
node_version_datei=""
if [ -f "$ROOT/website/.node-version" ]; then
  node_version_datei="$(head -n 1 "$ROOT/website/.node-version" | tr -d '[:space:]')"
fi
pruefe_gleich "website/.node-version (Cloudflare Pages)" "$NODE" "$node_version_datei"
pruefe_gleich ".devcontainer Node" "$NODE" \
  "$(json_wert "$ROOT/.devcontainer/devcontainer.json" $'features\x1fghcr.io/devcontainers/features/node:1\x1fversion')"

# ── mise.lock (LLH-2355) ─────────────────────────────────────────────────────────────
# Version und sha256 je Werkzeug und Plattform. CI installiert mit MISE_LOCKED=1, dann bricht
# `mise install` an einem fehlenden Eintrag ab; dieser Teil meldet dasselbe schon vor dem Push und
# auch für Plattformen, auf denen gerade kein Job läuft.
MISE_MINDEST="2026.11.10" # ab hier lässt mise eine gesperrte Lockdatei bei `install` in Ruhe

# Plattformen aus `lockfile_platforms` im `[settings]`-Block von mise.toml, eine je Zeile.
lock_plattformen() {
  awk '
    /^\[/ { drin = ($0 == "[settings]"); next }
    drin && /^[[:space:]]*lockfile_platforms[[:space:]]*=/ {
      zeile = $0
      sub(/^[^[]*\[/, "", zeile)
      sub(/\].*$/, "", zeile)
      n = split(zeile, teile, ",")
      for (i = 1; i <= n; i++) {
        p = teile[i]
        gsub(/[[:space:]"]/, "", p)
        if (p != "") print p
      }
    }
  ' "$ROOT/mise.toml"
}

# Liest mise.lock in Zeilen „version <werkzeug> <version>“ und
# „plattform <werkzeug> <plattform> <checksum> <url>“ (fehlende Felder als „-“).
lock_eintraege() {
  awk '
    function plattform_aus() {
      if (werkzeug != "" && plattform != "")
        print "plattform", werkzeug, plattform, (pruef == "" ? "-" : pruef), (url == "" ? "-" : url)
      plattform = ""; pruef = ""; url = ""
    }
    function wert(z) { sub(/^[^=]*=[[:space:]]*"/, "", z); sub(/".*$/, "", z); return z }
    /^\[\[tools\./ {
      plattform_aus()
      werkzeug = $0; sub(/^\[\[tools\./, "", werkzeug); sub(/\]\][[:space:]]*$/, "", werkzeug)
      next
    }
    /^\[tools\./ {
      plattform_aus()
      kopf = $0
      if (kopf ~ /"platforms\./) {
        werkzeug = kopf; sub(/^\[tools\./, "", werkzeug); sub(/\..*$/, "", werkzeug)
        plattform = kopf; sub(/^.*"platforms\./, "", plattform); sub(/".*$/, "", plattform)
      }
      next
    }
    /^\[/ { plattform_aus(); werkzeug = ""; next }
    plattform == "" && werkzeug != "" && /^version[[:space:]]*=/ { print "version", werkzeug, wert($0); next }
    plattform != "" && /^checksum[[:space:]]*=/ { pruef = wert($0); next }
    plattform != "" && /^url[[:space:]]*=/ { url = wert($0); next }
    END { plattform_aus() }
  ' "$ROOT/mise.lock"
}

if [ ! -f "$ROOT/mise.lock" ]; then
  melde "mise.lock fehlt. Erzeugen mit \`mise lock\` (mise ≥ $MISE_MINDEST) und committen."
else
  PLATTFORMEN="$(lock_plattformen)"
  [ -n "$PLATTFORMEN" ] ||
    melde "mise.toml: [settings] nennt keine lockfile_platforms, gegen die mise.lock zu prüfen wäre."
  EINTRAEGE="$(lock_eintraege)"
  for werkzeug in node pnpm; do
    case "$werkzeug" in node) soll="$NODE" ;; pnpm) soll="$PNPM" ;; esac
    ist="$(printf '%s\n' "$EINTRAEGE" | awk -v w="$werkzeug" '$1 == "version" && $2 == w { print $3 }' | sort -u | paste -sd ' ' -)"
    pruefe_gleich "mise.lock $werkzeug" "$soll" "$ist"
    for plattform in $PLATTFORMEN; do
      zeile="$(printf '%s\n' "$EINTRAEGE" | awk -v w="$werkzeug" -v p="$plattform" '$1 == "plattform" && $2 == w && $3 == p' | head -n 1)"
      pruef="$(printf '%s' "$zeile" | awk '{ print $4 }')"
      url="$(printf '%s' "$zeile" | awk '{ print $5 }')"
      if [ -z "$zeile" ]; then
        melde "mise.lock: $werkzeug hat keinen Eintrag für $plattform. \`mise lock\` ausführen."
      elif ! printf '%s' "$pruef" | grep -Eq '^sha256:[0-9a-f]{64}$'; then
        melde "mise.lock: $werkzeug für $plattform ohne sha256-Prüfsumme ('$pruef')."
      elif [ "${url#https://}" = "$url" ]; then
        melde "mise.lock: $werkzeug für $plattform ohne https-URL ('$url')."
      else
        echo "    ok   mise.lock $werkzeug $plattform ${pruef:0:19}…"
      fi
    done
  done
fi

# Jeder Workflow mit mise-action installiert gesperrt (MISE_LOCKED im obersten env-Block, denn
# wiederverwendete Workflows erben das env des Aufrufers nicht) und mit einer mise-Version, die die
# Lockdatei versteht.
if [ -d "$ROOT/.github/workflows" ]; then
  for wf in "$ROOT"/.github/workflows/*.yml "$ROOT"/.github/workflows/*.yaml; do
    [ -f "$wf" ] || continue
    grep -q 'jdx/mise-action' "$wf" || continue
    name="${wf#"$ROOT"/}"
    gesperrt="$(awk '
      /^[^[:space:]#]/ { oben = ($0 ~ /^env:[[:space:]]*$/); next }
      oben && /^[[:space:]]+MISE_LOCKED:/ {
        w = $0; sub(/^[^:]*:[[:space:]]*/, "", w); sub(/[[:space:]]*#.*$/, "", w); gsub(/["\047]/, "", w)
        print w; exit
      }
    ' "$wf")"
    case "$gesperrt" in
      1 | true) echo "    ok   $name MISE_LOCKED" ;;
      *) melde "$name nutzt jdx/mise-action ohne \`MISE_LOCKED: 1\` im obersten env-Block." ;;
    esac
    while IFS= read -r v; do
      if [ "$(printf '%s\n%s\n' "$MISE_MINDEST" "$v" | sort -V | head -n 1)" != "$MISE_MINDEST" ]; then
        melde "$name: mise-action mit version $v; mise.lock braucht mise ≥ $MISE_MINDEST."
      fi
    done < <(awk '
      /jdx\/mise-action/ { drin = 1; next }
      drin && /^[[:space:]]*-[[:space:]]/ { drin = 0 }
      drin && /^[[:space:]]+version:/ { w = $0; sub(/^[^:]*:[[:space:]]*/, "", w); sub(/[[:space:]]*#.*$/, "", w); gsub(/["\047]/, "", w); print w }
    ' "$wf")
  done
fi

# Harte Zahlen. Der Guard und sein Selbsttest nennen die Muster selbst und sind ausgenommen.
suchorte=()
for ort in scripts .github README.md .claude/skills; do
  [ -e "$ROOT/$ort" ] && suchorte+=("$ROOT/$ort")
done
# Ohne Suchort kein grep: ein `grep -r` ohne Pfad durchsuchte still das aktuelle Verzeichnis.
treffer=""
[ ${#suchorte[@]} -gt 0 ] && treffer="$(grep -rnE '(^|[^[:alnum:]_/-])(node|pnpm)@[0-9]|actions/setup-node' "${suchorte[@]}" \
  --exclude=check-toolversionen.sh --exclude=check-toolversionen.test.sh 2>/dev/null || true)"
if [ -n "$treffer" ]; then
  melde "harte Node-/pnpm-Version außerhalb von mise.toml — stattdessen \`mise exec -- …\` bzw."
  echo "        \`jdx/mise-action\` ohne \`install_args\`:" >&2
  printf '%s\n' "$treffer" | sed "s|^$ROOT/|        - |" >&2
fi

if [ "$fehler" -gt 0 ]; then
  echo "==> $fehler Abweichung(en) von mise.toml [tools]." >&2
  exit 1
fi
echo "==> OK: Node und pnpm kommen überall aus mise.toml."
