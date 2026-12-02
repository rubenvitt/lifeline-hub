#!/usr/bin/env bash
# Selbsttest für scripts/mise-installieren.sh (LLH-2355). Ohne Netz: geprüft wird, dass die
# Pinnung lesbar ist und ein Archiv mit falscher Prüfsumme nie entpackt oder installiert wird. Ob
# die gepinnten Prüfsummen zum echten Release passen, zeigt der Devcontainer-Bau (und von Hand:
# `scripts/mise-installieren.sh "$(mktemp -d)"`).
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/mise-installieren.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    fehler=$((fehler + 1))
  fi
}
ja_nein() { if "$@"; then echo ja; else echo nein; fi; }

echo "==> mise-installieren.sh"
version="$("$SKRIPT_UNTER_TEST" --version)"
pruefe "--version ist JJJJ.M.N" ja "$(ja_nein grep -qxE '20[0-9]{2}\.[0-9]{1,2}\.[0-9]+' <<< "$version")"
pruefe "Prüfsumme linux-x64 hat 64 Hex-Zeichen" ja \
  "$(ja_nein grep -qxE 'MISE_SHA256_LINUX_X64="[0-9a-f]{64}"' "$SKRIPT_UNTER_TEST")"
pruefe "Prüfsumme linux-arm64 hat 64 Hex-Zeichen" ja \
  "$(ja_nein grep -qxE 'MISE_SHA256_LINUX_ARM64="[0-9a-f]{64}"' "$SKRIPT_UNTER_TEST")"
pruefe "die Version steht genau einmal (eine Stelle)" 1 "$(grep -cE '^MISE_VERSION=' "$SKRIPT_UNTER_TEST")"

# Ein Archiv mit der Form des echten Releases, aber anderem Inhalt: die Prüfsumme muss es
# abweisen, bevor etwas installiert wird oder läuft (das wäre fremder Code).
mkdir -p "$ARBEIT/quelle/mise/bin"
printf '#!/bin/sh\ntouch "%s/mise-lief"\n' "$ARBEIT" > "$ARBEIT/quelle/mise/bin/mise"
chmod +x "$ARBEIT/quelle/mise/bin/mise"
tar -C "$ARBEIT/quelle" -czf "$ARBEIT/fremd.tar.gz" mise
rc=0
MISE_URL="file://$ARBEIT/fremd.tar.gz" "$SKRIPT_UNTER_TEST" "$ARBEIT/ziel" > "$ARBEIT/log" 2>&1 || rc=$?
pruefe "fremdes Archiv: Exit ≠ 0" ja "$([ "$rc" != 0 ] && echo ja || echo nein)"
pruefe "fremdes Archiv: Meldung zur Prüfsumme" ja "$(ja_nein grep -q 'Prüfsumme' "$ARBEIT/log")"
pruefe "fremdes Archiv: mise lief nicht" nein "$([ -e "$ARBEIT/mise-lief" ] && echo ja || echo nein)"
pruefe "fremdes Archiv: nichts installiert" nein "$([ -e "$ARBEIT/ziel" ] && echo ja || echo nein)"

rc=0
MISE_URL="file://$ARBEIT/gibt-es-nicht.tar.gz" "$SKRIPT_UNTER_TEST" "$ARBEIT/ziel2" > "$ARBEIT/log" 2>&1 || rc=$?
pruefe "Quelle fehlt: Exit ≠ 0" ja "$([ "$rc" != 0 ] && echo ja || echo nein)"
pruefe "Quelle fehlt: nichts installiert" nein "$([ -e "$ARBEIT/ziel2" ] && echo ja || echo nein)"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest mise-installieren." >&2
  exit 1
fi
echo "==> OK: Selbsttest mise-installieren."
