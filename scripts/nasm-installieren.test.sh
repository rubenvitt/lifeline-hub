#!/usr/bin/env bash
# Selbsttest für scripts/nasm-installieren.sh (LLH-2212). Ohne Netz: geprüft wird, dass die
# Pinnung lesbar ist und ein Archiv mit falscher Prüfsumme nie gebaut wird. Ob die gepinnte
# Prüfsumme zum echten Release passt, zeigt der macOS-Lauf von `artefakte.yml` (und von Hand:
# `scripts/nasm-installieren.sh "$(mktemp -d)"`).
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/nasm-installieren.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0
unset GITHUB_PATH

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    fehler=$((fehler + 1))
  fi
}
ja_nein() { if "$@"; then echo ja; else echo nein; fi; }

echo "==> nasm-installieren.sh"
version="$("$SKRIPT_UNTER_TEST" --version)"
pruefe "--version ist MAJOR.MINOR (oder MAJOR.MINOR.PATCH)" ja \
  "$(ja_nein grep -qxE '[0-9]+\.[0-9]+(\.[0-9]+)?' <<< "$version")"
pruefe "Prüfsumme hat 64 Hex-Zeichen" ja \
  "$(ja_nein grep -qxE 'NASM_SHA256="[0-9a-f]{64}"' "$SKRIPT_UNTER_TEST")"
pruefe "die Version steht genau einmal (eine Stelle)" 1 \
  "$(grep -cE '^NASM_VERSION=' "$SKRIPT_UNTER_TEST")"

# Ein Archiv mit der Form des echten Releases, aber anderem Inhalt: die Prüfsumme muss es
# abweisen, bevor `configure` läuft (das wäre fremder Code).
mkdir -p "$ARBEIT/quelle/nasm-$version"
printf '#!/bin/sh\ntouch "%s/configure-lief"\n' "$ARBEIT" > "$ARBEIT/quelle/nasm-$version/configure"
chmod +x "$ARBEIT/quelle/nasm-$version/configure"
tar -C "$ARBEIT/quelle" -cJf "$ARBEIT/fremd.tar.xz" "nasm-$version"
rc=0
NASM_URL="file://$ARBEIT/fremd.tar.xz" GITHUB_PATH="$ARBEIT/pfad" \
  "$SKRIPT_UNTER_TEST" "$ARBEIT/ziel" > "$ARBEIT/log" 2>&1 || rc=$?
pruefe "fremdes Archiv: Exit ≠ 0" ja "$([ "$rc" != 0 ] && echo ja || echo nein)"
pruefe "fremdes Archiv: Meldung zur Prüfsumme" ja "$(ja_nein grep -q 'Prüfsumme' "$ARBEIT/log")"
pruefe "fremdes Archiv: configure lief nicht" nein "$([ -e "$ARBEIT/configure-lief" ] && echo ja || echo nein)"
pruefe "fremdes Archiv: nichts installiert" nein "$([ -e "$ARBEIT/ziel" ] && echo ja || echo nein)"
pruefe "fremdes Archiv: nichts im PATH" nein "$([ -e "$ARBEIT/pfad" ] && echo ja || echo nein)"

rc=0
NASM_URL="file://$ARBEIT/gibt-es-nicht.tar.xz" "$SKRIPT_UNTER_TEST" "$ARBEIT/ziel2" > "$ARBEIT/log" 2>&1 || rc=$?
pruefe "Quelle fehlt: Exit ≠ 0" ja "$([ "$rc" != 0 ] && echo ja || echo nein)"
pruefe "Quelle fehlt: nichts installiert" nein "$([ -e "$ARBEIT/ziel2" ] && echo ja || echo nein)"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest nasm-installieren." >&2
  exit 1
fi
echo "==> OK: Selbsttest nasm-installieren."
