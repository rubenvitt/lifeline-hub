#!/usr/bin/env bash
# Einmaliges Setup nach dem Erstellen des Dev Containers.
set -euo pipefail

echo "==> System-OpenSSL-Dev-Header (Build-Voraussetzung von openssl-sys)"
# webauthn-rs zieht `openssl`/`openssl-sys` unconditional herein — nicht per Feature
# abwählbar (Cargo.toml:73-82, docs/betrieb/packaging.md:33-69). Ohne die Dev-Header
# bricht der erste `cargo build`. pkg-config bringt das Rust-Image mit, libssl-dev nicht
# zuverlässig; apt-get ist idempotent, ein bereits installiertes Paket kostet nichts.
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends pkg-config libssl-dev

echo "==> mise, Node und pnpm (Versionen und Prüfsummen aus dem Repo)"
# Wie in der CI (LLH-2355): mise in fester Version mit geprüfter SHA-256, dann Node und pnpm
# gesperrt aus mise.lock. Weicht ein Download ab oder fehlt ein Eintrag, bricht das Setup ab.
# Die Shims liegen über `remoteEnv` in devcontainer.json im PATH.
bash scripts/mise-installieren.sh "$HOME/.local/bin"
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"
mise trust mise.toml
MISE_LOCKED=1 mise install

echo "==> Rust-Toolchain aus rust-toolchain.toml"
# Das Rust des Abbilds zählt nicht (LLH-2212): rustup installiert die Version und die
# Komponenten aus rust-toolchain.toml; jeder cargo-Aufruf unten nutzt sie.
rustup toolchain install

echo "==> bacon installieren (Backend-Auto-Reload, vgl. bacon.toml)"
# Vorgebautes Binary statt langem cargo-install-Build, mit Fallback. Beide Werkzeuge in fester
# Version (LLH-2212; scripts/check-toolversionen.sh prüft das): ohne lädt cargo die neueste.
# Heben von Hand, frühestens 14 Tage nach dem Erscheinen (scripts/AGENTS.md, „Werkzeugversionen“).
CARGO_BINSTALL_VERSION=1.27.0
BACON_VERSION=3.26.0
cargo install cargo-binstall --locked --version "$CARGO_BINSTALL_VERSION" 2>/dev/null || true
cargo binstall -y "bacon@$BACON_VERSION" 2>/dev/null || cargo install bacon --locked --version "$BACON_VERSION"

echo "==> Frontend-Abhängigkeiten installieren"
mise exec -- pnpm --dir frontend install --frozen-lockfile

echo "==> Frontend bauen (rust-embed erwartet frontend/dist)"
# Sorgt dafür, dass der erste 'cargo build' im Repo-Root sofort kompiliert.
mise exec -- pnpm --dir frontend run build

echo "==> Rust-Build vorwärmen"
cargo fetch

cat <<'EOF'

Setup fertig. Loslegen:

  Backend (Auto-Reload):   bacon            # oder: cargo run --features dev-seeds
  Frontend (HMR):          pnpm --dir frontend dev

  Tests Backend:           cargo test
  Tests Frontend:          pnpm --dir frontend test
  E2E (einmalig Browser):  pnpm --dir frontend exec playwright install --with-deps

EOF
