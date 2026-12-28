#!/usr/bin/env bash
# mise in gepinnter Version mit Prüfsumme installieren (LLH-2355). Für den Devcontainer
# (.devcontainer/post-create.sh); die Workflows holen mise über `jdx/mise-action` mit `version:`.
# Beide Zahlen gleich hält scripts/check-toolversionen.sh. Danach installiert mise Node und pnpm
# gesperrt aus mise.lock (`MISE_LOCKED=1 mise install`), also ebenfalls mit Prüfsumme.
#
#   scripts/mise-installieren.sh [<ziel-verzeichnis>]
#   scripts/mise-installieren.sh --version      (nur die gepinnte Version ausgeben)
#
# Lädt das Release-Archiv für Linux (x64 oder arm64, nach `uname -m`), prüft seine SHA-256 VOR
# dem Entpacken und legt das Binary nach <ziel>/mise (Vorgabe: ~/.local/bin). Ausgegeben wird
# der Pfad des Binaries. Eine neue Version: Version und beide Prüfsummen hier gemeinsam ändern
# (Zeilen aus SHASUMS256.txt des Releases), dieselbe Zahl in jedem `jdx/mise-action`-Aufruf.
# `MISE_URL` ersetzt nur für den Selbsttest die Quelle (mise-installieren.test.sh); die
# Prüfsumme gilt immer.
set -euo pipefail

MISE_VERSION="2026.12.14"
MISE_SHA256_LINUX_X64="96d3df4db1da424866732d9b0c1b7341b9ecc7b8e683268b301369e7bd8321a3"
MISE_SHA256_LINUX_ARM64="c89d1af453f34a5042d274ea84bba4a4ac31f26ef129f1c7ce0a0d86dbb1e648"

if [ "${1:-}" = --version ]; then
  echo "$MISE_VERSION"
  exit 0
fi

case "$(uname -m)" in
  x86_64 | amd64) arch=x64 soll="$MISE_SHA256_LINUX_X64" ;;
  aarch64 | arm64) arch=arm64 soll="$MISE_SHA256_LINUX_ARM64" ;;
  *)
    echo "FEHLER: keine mise-Prüfsumme für Architektur $(uname -m)." >&2
    exit 1
    ;;
esac

ZIEL="${1:-$HOME/.local/bin}"
URL="${MISE_URL:-https://github.com/jdx/mise/releases/download/v$MISE_VERSION/mise-v$MISE_VERSION-linux-$arch.tar.gz}"

sha256() {
  if command -v shasum > /dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | awk '{ print $1 }'
}

arbeit="$(mktemp -d)"
trap 'rm -rf "$arbeit"' EXIT
# Frist je Versuch und Wiederholung (scripts/AGENTS.md, Netz-Schritte in Workflows).
curl --fail --silent --show-error --location --retry 3 --retry-all-errors --max-time 120 \
  --output "$arbeit/mise.tar.gz" "$URL"
ist="$(sha256 "$arbeit/mise.tar.gz")"
if [ "$ist" != "$soll" ]; then
  echo "FEHLER: Prüfsumme von mise $MISE_VERSION (linux-$arch) weicht ab (ist $ist, soll $soll)." >&2
  exit 1
fi

tar -C "$arbeit" -xzf "$arbeit/mise.tar.gz"
[ -f "$arbeit/mise/bin/mise" ] || { echo "FEHLER: mise/bin/mise fehlt im Archiv." >&2; exit 1; }
mkdir -p "$ZIEL"
install -m 0755 "$arbeit/mise/bin/mise" "$ZIEL/mise"
"$ZIEL/mise" --version > /dev/null || { echo "FEHLER: $ZIEL/mise startet nicht." >&2; exit 1; }
echo "$ZIEL/mise"
