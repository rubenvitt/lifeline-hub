#!/usr/bin/env bash
# nasm in gepinnter Version aus dem Quelltext bauen (LLH-2212, CI-10). EINZIGE Stelle der
# nasm-Version für macOS: der Job `bauen` in `artefakte.yml` ruft dieses Skript auf dem
# macOS-Runner, niemand installiert nasm dort anders (kein `brew install nasm`: Homebrew läge die
# jeweils neueste Formel hin, ohne Version und Prüfsumme im Repository). Unter Linux kommt nasm
# weiter aus apt (`scripts/apt-pakete.sh`), in der Version der Distribution.
#
#   scripts/nasm-installieren.sh [<ziel-verzeichnis>]
#   scripts/nasm-installieren.sh --version      (nur die gepinnte Version ausgeben)
#
# Quelltext statt fertigem Binary: das macOS-Archiv von nasm.us enthält nur i386 und x86_64, der
# Runner `macos-latest` ist arm64 und bräuchte Rosetta. Lädt das Release-Archiv von nasm.us, prüft
# seine SHA-256 VOR dem Entpacken, baut mit `configure` und `make` nur `nasm` (~1 min) und legt
# es nach <ziel>/bin (Vorgabe: `${RUNNER_TEMP:-${TMPDIR:-/tmp}}/nasm-<version>`). In der CI kommt
# `bin/` nach `$GITHUB_PATH`; ausgegeben wird der Pfad des Binaries. Eine neue Version: Version
# und Prüfsumme hier gemeinsam ändern (`shasum -a 256 nasm-<version>.tar.xz`; dieselbe Zahl steht
# in der Homebrew-Formel `nasm`, ein zweiter Beleg). `NASM_URL` ersetzt nur für den Selbsttest die
# Quelle (nasm-installieren.test.sh); die Prüfsumme gilt immer.
set -euo pipefail

NASM_VERSION="3.02"
NASM_SHA256="87336eba53b4acfe917424ab5d500d2b0054d9f5148d35c2273ccf2cfb712f0d"

if [ "${1:-}" = --version ]; then
  echo "$NASM_VERSION"
  exit 0
fi

ZIEL="${1:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/nasm-$NASM_VERSION}"
URL="${NASM_URL:-https://www.nasm.us/pub/nasm/releasebuilds/$NASM_VERSION/nasm-$NASM_VERSION.tar.xz}"

sha256() {
  if command -v shasum > /dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | awk '{ print $1 }'
}
kerne() {
  getconf _NPROCESSORS_ONLN 2> /dev/null || echo 2
}

arbeit="$(mktemp -d)"
trap 'rm -rf "$arbeit"' EXIT
# Frist je Versuch und Wiederholung (scripts/AGENTS.md, Netz-Schritte in Workflows).
curl --fail --silent --show-error --location --retry 3 --retry-all-errors --max-time 120 \
  --output "$arbeit/nasm.tar.xz" "$URL"
ist="$(sha256 "$arbeit/nasm.tar.xz")"
if [ "$ist" != "$NASM_SHA256" ]; then
  echo "FEHLER: Prüfsumme von nasm $NASM_VERSION weicht ab (ist $ist, soll $NASM_SHA256)." >&2
  exit 1
fi

tar -C "$arbeit" -xJf "$arbeit/nasm.tar.xz"
quelle="$arbeit/nasm-$NASM_VERSION"
[ -x "$quelle/configure" ] || { echo "FEHLER: $quelle/configure fehlt im Archiv." >&2; exit 1; }
(
  cd "$quelle"
  ./configure --prefix="$ZIEL" > "$arbeit/configure.log" 2>&1 \
    || { cat "$arbeit/configure.log" >&2; exit 1; }
  make -j"$(kerne)" nasm > "$arbeit/make.log" 2>&1 || { tail -n 50 "$arbeit/make.log" >&2; exit 1; }
)
rm -rf "$ZIEL"
mkdir -p "$ZIEL/bin"
cp "$quelle/nasm" "$ZIEL/bin/nasm"
bin="$ZIEL/bin"
"$bin/nasm" -v > /dev/null || { echo "FEHLER: $bin/nasm startet nicht." >&2; exit 1; }
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$bin" >> "$GITHUB_PATH"
fi
echo "$bin/nasm"
