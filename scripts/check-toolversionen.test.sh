#!/usr/bin/env bash
# Selbsttest für scripts/check-toolversionen.sh (LFH-773, LLH-2212). Der Guard irrt in beide
# Richtungen still: ließe er eine harte Zahl durch, driftete eine Werkzeugversion wieder
# auseinander; schlüge er auf fremden Paketnamen an (`@types/node@…`) oder auf `rustup target
# add`, würde er abgeschaltet.
#
# Gefahren gegen einen Miniaturbaum im Temp-Verzeichnis, je Fall frisch aufgebaut.
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/check-toolversionen.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

baum_neu() { # <name> → Pfad eines grünen Baums
  local b="$ARBEIT/$1"
  mkdir -p "$b/frontend" "$b/website" "$b/.devcontainer" "$b/scripts" "$b/.github/workflows" "$b/.claude/skills/x"
  printf '[tools]\nnode = "26.7.0"\npnpm = "11.10.0"\n\n[tasks.clean]\nrun = "true"\n' > "$b/mise.toml"
  for p in "$b/package.json" "$b/frontend/package.json" "$b/website/package.json"; do
    printf '{\n  "packageManager": "pnpm@11.10.0",\n  "engines": {\n    "node": "26.7.0"\n  }\n}\n' > "$p"
  done
  # Cloudflare Pages liest Node nur aus dieser Datei, nicht aus `engines` (LLH-1884).
  printf '26.7.0\n' > "$b/website/.node-version"
  cat > "$b/.devcontainer/devcontainer.json" <<'JSON'
{
  // Kommentar mit "node:1" und // im Text
  "image": "mcr.microsoft.com/devcontainers/rust:2.1.7-1-bookworm@sha256:99196945fec17043ebd2d802b01c9700a68e51722a009612fbc3ab31c1cf325d",
  "features": {
    "ghcr.io/devcontainers/features/node:1": {
      "version": "26.7.0", // nachgestellter Kommentar
    },
  },
}
JSON
  # Grün trotz ähnlicher Muster: fremde Pakete mit `node@`/`pnpm@` im Namen.
  printf 'mise exec -- pnpm install\nnpm install -g @cyclonedx/cdxgen@11.11.0\nnpm view @types/node@26\n' > "$b/scripts/bau.sh"
  printf 'steps:\n  - uses: jdx/mise-action@abc # v4\n    with:\n      version: 2026.9.1\n' > "$b/.github/workflows/ci.yml"
  # Rust kommt aus rust-toolchain.toml; rustup ohne Toolchain-Argument ist erlaubt.
  printf '[toolchain]\nchannel = "1.100.1" # Kommentar\nprofile = "minimal"\ncomponents = ["rustfmt", "clippy"]\n' > "$b/rust-toolchain.toml"
  cat > "$b/.github/workflows/bau.yml" <<'YML'
jobs:
  bauen:
    steps:
      # jdx/mise-action@abc ohne version im Kommentar zählt nicht
      - name: Rust-Toolchain (rust-toolchain.toml)
        run: |
          rustup toolchain install --no-self-update
          rustup target add aarch64-apple-darwin
          rustup component add llvm-tools-preview
      - uses: jdx/mise-action@abc # v4
        with:
          version: "2026.9.1"
          cache: true
      - run: cargo install cargo-audit --locked --version 0.22.2
YML
  printf '#!/usr/bin/env bash\nBACON_VERSION=3.26.0\ncargo install cargo-binstall --locked --version 1.27.0\ncargo binstall -y "bacon@$BACON_VERSION" || cargo install bacon --locked --version "$BACON_VERSION"\n' > "$b/.devcontainer/post-create.sh"
  # Dependabot hebt rust-toolchain.toml mit derselben Karenzzeit wie cargo (LLH-2356).
  cat > "$b/.github/dependabot.yml" <<'YML'
version: 2
updates:
  - package-ecosystem: cargo
    directory: /
    cooldown:
      default-days: 14
  - package-ecosystem: "rust-toolchain" # Kommentar
    directory: /
    cooldown:
      default-days: 14
  - package-ecosystem: github-actions
    directory: /
    cooldown:
      default-days: 7
YML
  printf 'mise exec -- pnpm -C frontend dev\n' > "$b/README.md"
  printf 'Frontend: `mise exec -- pnpm dev`\n' > "$b/.claude/skills/x/SKILL.md"
  (cd "$b" && mise trust -q mise.toml >/dev/null 2>&1 || true)
  printf '%s\n' "$b"
}

fall() { # <name> <erwartet: gruen|rot> <befehl, der den Baum $B verändert>
  local B
  B="$(baum_neu "$(printf '%s' "$1" | tr -c '[:alnum:]' '_')")"
  (cd "$B" && eval "$3")
  local ist=gruen
  # Aus $ARBEIT heraus: dort liegt der Köder des Falls „ohne Suchorte".
  (cd "$ARBEIT" && "$SKRIPT_UNTER_TEST" "$B") > "$ARBEIT/ausgabe" 2>&1 || ist=rot
  if [ "$ist" = "$2" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet $2, gemessen $ist:" >&2
    sed 's/^/         /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  fi
}

echo "==> Selbsttest check-toolversionen.sh"
fall "grüner Baum (inkl. @types/node@, cdxgen@, JSONC)" gruen ":"
fall "harte Zahl in einem Skript" rot "echo 'mise exec node@26.7.0 -- node' >> scripts/bau.sh"
fall "harte pnpm-Zahl im README" rot "echo 'mise exec pnpm@11.10.0 -- pnpm dev' >> README.md"
fall "install_args mit Zahl im Workflow" rot "echo '      install_args: node@26.7.0 pnpm@11.10.0' >> .github/workflows/ci.yml"
fall "actions/setup-node im Workflow" rot "echo '  - uses: actions/setup-node@v5' >> .github/workflows/ci.yml"
fall "harte Zahl in einem Skill" rot "echo 'mise exec pnpm@11.10.0 -- pnpm dev' >> .claude/skills/x/SKILL.md"
fall "packageManager weicht ab" rot "sed -i.bak 's/pnpm@11.10.0/pnpm@11.9.0/' frontend/package.json"
fall "Website: packageManager weicht ab" rot "sed -i.bak 's/pnpm@11.10.0/pnpm@11.9.0/' website/package.json"
fall "Website: engines.node weicht ab" rot "sed -i.bak 's/\"26.7.0\"/\"26.6.0\"/' website/package.json"
fall "Website: .node-version weicht ab (Cloudflare baute mit anderem Node)" rot "printf '22.23.4\\n' > website/.node-version"
fall "Website: .node-version fehlt" rot "rm website/.node-version"
fall "Website: .node-version mit führendem v" rot "printf 'v26.7.0\\n' > website/.node-version"
fall "engines.node fehlt" rot "printf '{\"packageManager\": \"pnpm@11.10.0\"}\n' > package.json"
fall "Devcontainer gleitend auf 26" rot "sed -i.bak 's/\"26.7.0\"/\"26\"/' .devcontainer/devcontainer.json"
fall "mise.toml ohne [tools]" rot "printf '[tasks.clean]\nrun = \"true\"\n' > mise.toml"
fall "Node-Zahl in mise.toml gehoben, Rest nicht" rot "sed -i.bak 's/26.7.0/26.8.0/' mise.toml"
# jdx/mise-action (LLH-2212): jeder Aufruf mit `version:`, alle mit derselben Zahl.
fall "mise-action ohne version" rot \
  "printf '      - uses: jdx/mise-action@abc # v4\\n        with:\\n          cache: true\\n' >> .github/workflows/bau.yml"
fall "mise-action ohne with" rot \
  "printf '      - uses: jdx/mise-action@abc # v4\\n      - run: true\\n' >> .github/workflows/bau.yml"
fall "mise-action mit anderer Version" rot \
  "sed -i.bak 's/\"2026.9.1\"/2026.8.0/' .github/workflows/bau.yml"
fall "mise-action: version eines Nachbarschritts zählt nicht" rot \
  "printf '      - uses: jdx/mise-action@abc # v4\\n      - uses: x/y@abc\\n        with:\\n          version: 2026.9.1\\n' >> .github/workflows/bau.yml"
# Rust (LLH-2212): die Version steht nur in rust-toolchain.toml, und zwar exakt.
fall "rust-toolchain.toml fehlt" rot "rm rust-toolchain.toml"
fall "rust-toolchain.toml auf stable" rot "sed -i.bak 's/\"1.100.1\"/\"stable\"/' rust-toolchain.toml"
fall "rust-toolchain.toml nur MAJOR.MINOR" rot "sed -i.bak 's/\"1.100.1\"/\"1.100\"/' rust-toolchain.toml"
fall "rustup toolchain install stable im Workflow" rot \
  "sed -i.bak 's/rustup toolchain install --no-self-update/rustup toolchain install stable --profile minimal --no-self-update/' .github/workflows/bau.yml"
fall "rustup default stable im Workflow" rot "echo '        run: rustup default stable' >> .github/workflows/bau.yml"
fall "harte Rust-Zahl im Workflow" rot \
  "sed -i.bak 's/rustup toolchain install --no-self-update/rustup toolchain install 1.100.1/' .github/workflows/bau.yml"
fall "Toolchain aus einer Variablen im Workflow" rot \
  "sed -i.bak 's/rustup toolchain install --no-self-update/rustup toolchain install \$KANAL/' .github/workflows/bau.yml"
fall "Prosa mit \`rustup toolchain install\` ohne Argument" gruen \
  "echo 'Workflows rufen \`rustup toolchain install\` ohne Argument.' >> scripts/AGENTS.md"
fall "cargo +nightly in einem Skript" rot "echo 'cargo +nightly fmt' >> scripts/bau.sh"
fall "fremde Toolchain-Action im Workflow" rot "echo '      - uses: dtolnay/rust-toolchain@stable' >> .github/workflows/bau.yml"
# Rust-Hebung über Dependabot (LLH-2356): Eintrag da, Karenzzeit wie cargo.
fall "Dependabot ohne rust-toolchain" rot \
  "sed -i.bak '/rust-toolchain/,/default-days: 14/d' .github/dependabot.yml"
fall "Dependabot rust-toolchain ohne cooldown" rot \
  "sed -i.bak '/rust-toolchain/,/default-days: 14/{/cooldown/d;/default-days/d;}' .github/dependabot.yml"
fall "Dependabot rust-toolchain mit anderer Frist als cargo" rot \
  "sed -i.bak '/rust-toolchain/,/default-days/s/default-days: 14/default-days: 7/' .github/dependabot.yml"
fall "cargo-Frist gehoben, rust-toolchain nicht" rot \
  "sed -i.bak '/cargo/,/default-days/s/default-days: 14/default-days: 21/' .github/dependabot.yml"
fall "dependabot.yml fehlt" rot "rm .github/dependabot.yml"
# Devcontainer und cargo-Werkzeuge (LLH-2212): Abbild per Digest, jedes Werkzeug mit Version.
fall "Devcontainer-Abbild nur per Tag" rot "sed -i.bak 's/@sha256:[0-9a-f]*//' .devcontainer/devcontainer.json"
fall "cargo binstall ohne Version im Devcontainer" rot \
  "sed -i.bak 's/\"bacon@\\\$BACON_VERSION\"/bacon/' .devcontainer/post-create.sh"
fall "cargo install ohne Version im Devcontainer" rot \
  "sed -i.bak 's/ --version 1.27.0//' .devcontainer/post-create.sh"
fall "cargo install ohne Version im Workflow" rot \
  "sed -i.bak 's/ --version 0.22.2//' .github/workflows/bau.yml"
fall "ohne Suchorte kein grep im Arbeitsverzeichnis" gruen \
  "rm -rf scripts .github README.md .claude; echo 'mise exec node@26.7.0 -- node' > ../koeder.sh"

if [ "$fehler" -gt 0 ]; then
  echo "==> $fehler Fall/Fälle falsch." >&2
  exit 1
fi
echo "==> OK: der Guard trennt alle Fälle."
