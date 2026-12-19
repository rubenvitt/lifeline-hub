#!/usr/bin/env bash
# Node und pnpm aus EINER Quelle (LFH-773): `[tools]` in mise.toml. Skripte rufen
# `mise exec -- …`, die Workflows `jdx/mise-action` ohne `install_args` — beide lesen den Block
# selbst. Was die Zahl trotzdem tragen muss, weil ein anderes Werkzeug sie liest, prüft dieses
# Skript gegen den Block:
#
#   - `packageManager` in package.json, frontend/package.json, website/package.json und
#     scripts/rueckmeldung/mail/package.json (corepack, pnpm)
#   - `engines.node` in denselben package.json (pnpm prüft die Node-Version)
#   - website/.node-version: Cloudflare Pages baut die Website mit der Node-Version aus dieser
#     Datei und liest `engines` nicht (LLH-1884; ohne Datei nahm es seine Vorgabe 22.x)
#   - der Devcontainer holt Node/pnpm über mise (kein Node-Feature, kein corepack; LLH-2355)
#
# Dazu die Prüfsummen (LLH-2355): mise.lock nennt Node und pnpm in genau dieser Version, mit
# sha256 und https-URL für jede Plattform aus `lockfile_platforms`; jeder Workflow mit
# `jdx/mise-action` setzt `MISE_LOCKED: 1` und eine mise-Version, die die Lockdatei versteht.
#
# Und es bricht an jeder harten `node@<zahl>`/`pnpm@<zahl>` sowie an `actions/setup-node` in
# scripts/, .github/, README.md und .claude/skills/: dort entstand die Drift, die das Ticket
# vorfand (30 Kopien derselben Zahl, eine davon ohne Node-Pin).
#
# Die übrigen Werkzeuge der CI (LLH-2212, CI-10), je mit einer Quelle:
#
#   - jdx/mise-action: jeder Aufruf unter .github/ nennt `version:` im `with:`, alle dieselbe
#     Zahl (ohne lädt die Action das jeweils neueste mise)
#   - Rust: die Version steht nur in rust-toolchain.toml, als exakte MAJOR.MINOR.PATCH; rustup
#     liest die Datei selbst. Kein Kanal und keine Zahl als Toolchain-Argument in den Suchorten
#     oder im Devcontainer (`rustup toolchain install|default|run …`, `cargo +…`, fremde
#     Toolchain-Actions, RUSTUP_TOOLCHAIN)
#   - Rust-Hebung: .github/dependabot.yml hat einen Eintrag `rust-toolchain` mit derselben
#     Karenzzeit (`cooldown: default-days`) wie `cargo` (LLH-2356); ohne ihn veraltete der Pin still
#   - das Devcontainer-Abbild per Digest (`…@sha256:<64 hex>`)
#   - jedes `cargo install`/`cargo binstall` in .github/ und .devcontainer/ mit Version
#     (`--version …` oder `name@<version>`)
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

# Der Mail-Worker (LLH-2517) nur, wenn es ihn gibt; dass sein Paket fehlt, melden Audit und
# Karenzzeit (scripts/check-deps.sh, scripts/check-karenzzeit.sh).
pakete=(package.json frontend/package.json website/package.json)
[ -f "$ROOT/scripts/rueckmeldung/mail/package.json" ] && pakete+=(scripts/rueckmeldung/mail/package.json)
for paket in "${pakete[@]}"; do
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
# Der Devcontainer holt Node und pnpm wie die CI über mise aus mise.lock (LLH-2355), nicht über das
# Node-Feature oder corepack: beide lüden ohne Prüfsumme aus dem Repo.
if [ -n "$(json_wert "$ROOT/.devcontainer/devcontainer.json" $'features\x1fghcr.io/devcontainers/features/node:1')" ]; then
  melde ".devcontainer/devcontainer.json nutzt das Node-Feature; Node kommt dort über mise (post-create.sh)."
fi
post_create="$ROOT/.devcontainer/post-create.sh"
if [ ! -f "$post_create" ]; then
  melde ".devcontainer/post-create.sh fehlt."
else
  grep -vE '^[[:space:]]*#' "$post_create" | grep -q 'corepack' &&
    melde ".devcontainer/post-create.sh ruft corepack; pnpm kommt dort über mise."
  if grep -vE '^[[:space:]]*#' "$post_create" | grep -q 'scripts/mise-installieren.sh' &&
    grep -vE '^[[:space:]]*#' "$post_create" | grep -qE '^[[:space:]]*MISE_LOCKED=1 mise install([[:space:]]|$)'; then
    echo "    ok   .devcontainer: mise aus scripts/mise-installieren.sh, MISE_LOCKED=1 mise install"
  else
    melde ".devcontainer/post-create.sh holt mise nicht über scripts/mise-installieren.sh oder installiert nicht mit \`MISE_LOCKED=1 mise install\`."
  fi
fi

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
# wiederverwendete Workflows erben das env des Aufrufers nicht). Die mise-Version prüft der
# Abschnitt zu jdx/mise-action unten.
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
  done
fi

# Harte Zahlen. Der Guard und sein Selbsttest nennen die Muster selbst und sind ausgenommen,
# ebenso Lockfiles und installierte Pakete eines Pakets unter scripts/ (Mail-Worker, LLH-2517):
# pnpm schreibt dort `pnpm@<zahl>` aus `packageManager` selbst; dessen package.json prüft die
# Schleife oben gegen mise.toml.
suchorte=()
for ort in scripts .github README.md .claude/skills; do
  [ -e "$ROOT/$ort" ] && suchorte+=("$ROOT/$ort")
done
# Ohne Suchort kein grep: ein `grep -r` ohne Pfad durchsuchte still das aktuelle Verzeichnis.
treffer=""
[ ${#suchorte[@]} -gt 0 ] && treffer="$(grep -rnE '(^|[^[:alnum:]_/-])(node|pnpm)@[0-9]|actions/setup-node' "${suchorte[@]}" \
  --exclude=check-toolversionen.sh --exclude=check-toolversionen.test.sh \
  --exclude=pnpm-lock.yaml --exclude-dir=node_modules 2>/dev/null \
  | grep -v "^$ROOT/scripts/rueckmeldung/mail/package.json:" || true)"
if [ -n "$treffer" ]; then
  melde "harte Node-/pnpm-Version außerhalb von mise.toml — stattdessen \`mise exec -- …\` bzw."
  echo "        \`jdx/mise-action\` ohne \`install_args\`:" >&2
  printf '%s\n' "$treffer" | sed "s|^$ROOT/|        - |" >&2
fi

# ── jdx/mise-action: Version je Aufruf (LLH-2212) ───────────────────────────────────
# Ohne `version:` lädt die Action das jeweils neueste mise; so lief `rueckmeldung.yml`, das jeder
# per Issue auslösen kann und das ein Geheimnis hält. Gelesen ohne YAML-Parser: ein Aufruf reicht
# von seiner `uses:`-Zeile bis zur nächsten Zeile, die weniger tief eingerückt ist als `uses:`
# (der nächste Schritt); `version:` zählt nur unter `with:`. Ein `with:` VOR `uses:` gilt als
# fehlend, also rot statt still grün. Ausgabe je Aufruf: „<datei>:<zeile> <version|->“.
mise_action_aufrufe() { # <datei>…
  awk '
    function schliessen() { if (k) print ort " " (v == "" ? "-" : v); k = 0; v = ""; im_with = 0 }
    FNR == 1 { schliessen() }
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    k {
      match($0, /^ */)
      if (RLENGTH < k) {
        schliessen()
      } else if (RLENGTH == k) {
        im_with = ($0 ~ /^[[:space:]]*with:[[:space:]]*(#.*)?$/)
      } else if (im_with && $0 ~ /^[[:space:]]*version:/) {
        z = $0
        sub(/^[[:space:]]*version:[[:space:]]*/, "", z)
        sub(/[[:space:]]+#.*$/, "", z)
        gsub(/["\047]/, "", z)
        sub(/[[:space:]]+$/, "", z)
        v = z
      }
    }
    /uses:[[:space:]]*jdx\/mise-action@/ {
      schliessen()
      ort = FILENAME ":" FNR
      k = index($0, "uses:") - 1
    }
    END { schliessen() }
  ' "$@"
}
workflow_dateien=()
if [ -d "$ROOT/.github" ]; then
  while IFS= read -r datei; do workflow_dateien+=("$datei"); done \
    < <(find "$ROOT/.github" -type f \( -name '*.yml' -o -name '*.yaml' \) | sort)
fi
mise_aufrufe=""
[ ${#workflow_dateien[@]} -gt 0 ] && mise_aufrufe="$(mise_action_aufrufe "${workflow_dateien[@]}")"
if [ -n "$mise_aufrufe" ]; then
  ohne_version="$(awk '$2 == "-" { print $1 }' <<< "$mise_aufrufe")"
  zahlen="$(awk '$2 != "-" { print $2 }' <<< "$mise_aufrufe" | sort -u)"
  if [ -n "$ohne_version" ]; then
    melde "jdx/mise-action ohne \`version:\` im \`with:\` (lädt sonst das neueste mise):"
    printf '%s\n' "$ohne_version" | sed "s|^$ROOT/|        - |" >&2
  fi
  if [ "$(printf '%s\n' "$zahlen" | grep -c .)" -gt 1 ]; then
    melde "jdx/mise-action mit verschiedenen Versionen ($(printf '%s' "$zahlen" | tr '\n' ' ')):"
    printf '%s\n' "$mise_aufrufe" | sed "s|^$ROOT/|        - |" >&2
  elif [ -z "$ohne_version" ]; then
    echo "    ok   jdx/mise-action: $(printf '%s\n' "$mise_aufrufe" | grep -c .) Aufrufe, alle version $zahlen"
  fi
fi

# mise.lock (LLH-2355) versteht erst mise ab $MISE_MINDEST; der Devcontainer nimmt dieselbe Zahl
# wie die Workflows aus scripts/mise-installieren.sh.
if [ -n "$mise_aufrufe" ] && [ "$(printf '%s\n' "$zahlen" | grep -c .)" -eq 1 ]; then
  if [ "$(printf '%s\n%s\n' "$MISE_MINDEST" "$zahlen" | sort -V | head -n 1)" != "$MISE_MINDEST" ]; then
    melde "jdx/mise-action mit mise $zahlen; mise.lock braucht mise ≥ $MISE_MINDEST."
  fi
  mise_skript="$ROOT/scripts/mise-installieren.sh"
  mise_devcontainer=""
  [ -f "$mise_skript" ] &&
    mise_devcontainer="$(sed -nE 's/^MISE_VERSION="?([^"]*)"?[[:space:]]*$/\1/p' "$mise_skript" | head -n 1)"
  if [ "$mise_devcontainer" = "$zahlen" ]; then
    echo "    ok   scripts/mise-installieren.sh (Devcontainer) = mise $zahlen"
  else
    melde "scripts/mise-installieren.sh (Devcontainer) nennt mise '${mise_devcontainer:-<fehlt>}', jdx/mise-action '$zahlen'."
  fi
fi

# ── Rust: eine Quelle, exakt (LLH-2212) ─────────────────────────────────────────────
# rustup liest rust-toolchain.toml in jedem Verzeichnis darunter selbst, auch in der CI
# (`rustup toolchain install` ohne Argument). Ein Kanal wie `stable` hieße: jeder Lauf baut mit
# dem Compiler des Tages, und ein neuer Lint bräche einen Stand, der gestern grün war.
rust_kanal=""
if [ -f "$ROOT/rust-toolchain.toml" ]; then
  rust_kanal="$(awk '
    /^\[/ { drin = ($0 ~ /^\[toolchain\][[:space:]]*$/); next }
    drin && /^[[:space:]]*channel[[:space:]]*=/ {
      z = $0
      sub(/^[^=]*=[[:space:]]*"/, "", z)
      sub(/".*$/, "", z)
      print z
      exit
    }
  ' "$ROOT/rust-toolchain.toml")"
fi
if [ -z "$rust_kanal" ]; then
  melde "rust-toolchain.toml fehlt oder nennt unter [toolchain] keinen \`channel = \"…\"\`."
elif ! [[ "$rust_kanal" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  melde "rust-toolchain.toml: channel ist '$rust_kanal', erwartet eine exakte Version MAJOR.MINOR.PATCH."
else
  echo "    ok   rust-toolchain.toml channel = $rust_kanal"
fi
rust_orte=("${suchorte[@]+"${suchorte[@]}"}")
[ -e "$ROOT/.devcontainer" ] && rust_orte+=("$ROOT/.devcontainer")
rust_treffer=""
# Ein Wort nach dem Unterbefehl, das mit Buchstabe, Ziffer oder `$` beginnt (eine Toolchain; ein
# Schalter oder ein Backtick in Prosa nicht), oder ein Kanalname irgendwo in einem
# rustup-Aufruf; dazu `cargo +…` und Wege an rustup vorbei.
[ ${#rust_orte[@]} -gt 0 ] && rust_treffer="$(grep -rnE \
  -e 'rustup[[:space:]]+(toolchain[[:space:]]+install|install|default|update|run|override[[:space:]]+set)[[:space:]]+[[:alnum:]$]' \
  -e 'rustup[[:space:]].*[[:space:]](stable|beta|nightly)([[:space:]-]|$)' \
  -e '(^|[[:space:]])cargo[[:space:]]+\+' \
  -e 'dtolnay/rust-toolchain|setup-rust-toolchain|RUSTUP_TOOLCHAIN' \
  "${rust_orte[@]}" --exclude=check-toolversionen.sh --exclude=check-toolversionen.test.sh 2>/dev/null || true)"
if [ -n "$rust_treffer" ]; then
  melde "Rust-Toolchain außerhalb von rust-toolchain.toml gewählt — stattdessen \`rustup toolchain install\`"
  echo "        ohne Argument (liest die Datei):" >&2
  printf '%s\n' "$rust_treffer" | sed "s|^$ROOT/|        - |" >&2
fi

# ── Rust-Hebung über Dependabot (LLH-2356) ──────────────────────────────────────────
# Dependabot hebt nur rust-toolchain.toml; fehlt der Eintrag, bleibt der exakte Pin still stehen.
# Die Karenzzeit ist die von cargo: wer eine der beiden ändert, zieht die andere mit. Ein Baum
# ohne .github hat keine CI und kein Dependabot (Selbsttest „ohne Suchorte“).
# Liest `default-days` aus dem Eintrag `package-ecosystem: <name>`; "-" heißt: Eintrag fehlt.
dependabot_frist() { # <ökosystem>
  awk -v oek="$1" '
    /^[[:space:]]*-[[:space:]]*package-ecosystem:/ {
      z = $0; sub(/^[^:]*:[[:space:]]*/, "", z); sub(/[[:space:]#].*$/, "", z); gsub(/["\047]/, "", z)
      drin = (z == oek)
      if (drin) gefunden = 1
      next
    }
    drin && /^[[:space:]]*default-days:/ {
      z = $0; sub(/^[^:]*:[[:space:]]*/, "", z); sub(/[[:space:]#].*$/, "", z)
      tage = z
    }
    END { if (!gefunden) print "-"; else print tage }
  ' "$ROOT/.github/dependabot.yml"
}
if [ -d "$ROOT/.github" ]; then
  if [ ! -f "$ROOT/.github/dependabot.yml" ]; then
    melde ".github/dependabot.yml fehlt; ohne Eintrag \`rust-toolchain\` hebt niemand die Rust-Version."
  else
    frist_rust="$(dependabot_frist rust-toolchain)"
    frist_cargo="$(dependabot_frist cargo)"
    if [ "$frist_rust" = "-" ]; then
      melde ".github/dependabot.yml: kein Eintrag \`package-ecosystem: rust-toolchain\`; der Pin in rust-toolchain.toml veraltete still."
    elif [ -z "$frist_rust" ] || [ "$frist_rust" != "$frist_cargo" ]; then
      melde ".github/dependabot.yml: rust-toolchain wartet '${frist_rust:-<ohne cooldown>}' Tage, cargo '${frist_cargo:-<ohne cooldown>}'; beide brauchen dieselbe Karenzzeit (cooldown: default-days)."
    else
      echo "    ok   dependabot rust-toolchain, cooldown $frist_rust Tage wie cargo"
    fi
  fi
fi

# ── Devcontainer-Abbild und cargo-Werkzeuge (LLH-2212) ──────────────────────────────
abbild="$(json_wert "$ROOT/.devcontainer/devcontainer.json" image)"
if [[ "$abbild" =~ @sha256:[0-9a-f]{64}$ ]]; then
  echo "    ok   .devcontainer image per Digest"
else
  melde ".devcontainer/devcontainer.json: image '${abbild:-<fehlt>}' ist nicht per Digest gepinnt (…@sha256:<64 hex>)."
fi
# Je Befehl einer Zeile (getrennt an ||, &&, ;): ein `cargo install`/`cargo binstall` ohne
# `--version`, ohne `name@<version>` und ohne `--path` installierte die jeweils neueste Fassung.
cargo_orte=()
for ort in .github .devcontainer; do
  [ -e "$ROOT/$ort" ] && cargo_orte+=("$ROOT/$ort")
done
cargo_treffer=""
if [ ${#cargo_orte[@]} -gt 0 ]; then
  while IFS= read -r datei; do
    cargo_treffer+="$(awk '
      /^[[:space:]]*#/ { next }
      {
        n = split($0, teile, /\|\||&&|;/)
        for (i = 1; i <= n; i++) {
          if (teile[i] ~ /cargo[[:space:]]+b?install([[:space:]]|$)/ \
              && teile[i] !~ /--version|--path|@[0-9$"{]/) {
            print FILENAME ":" FNR ": " $0
            break
          }
        }
      }
    ' "$datei")"$'\n'
  done < <(grep -rlE 'cargo[[:space:]]+b?install' "${cargo_orte[@]}" 2>/dev/null || true)
fi
cargo_treffer="$(printf '%s' "$cargo_treffer" | sed '/^$/d')"
if [ -n "$cargo_treffer" ]; then
  melde "cargo install/binstall ohne Version (\`--version <x.y.z>\` oder \`name@<x.y.z>\`):"
  printf '%s\n' "$cargo_treffer" | sed "s|^$ROOT/|        - |" >&2
fi

if [ "$fehler" -gt 0 ]; then
  echo "==> $fehler Abweichung(en) von den Werkzeugquellen (mise.toml, rust-toolchain.toml)." >&2
  exit 1
fi
echo "==> OK: Werkzeugversionen kommen überall aus ihrer Quelle (mise.toml, rust-toolchain.toml)."
