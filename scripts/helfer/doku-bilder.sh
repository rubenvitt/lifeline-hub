#!/usr/bin/env bash
# Bilder der Helfer-App für die Anwenderdoku (LLH-2273, `docs/anwender/AGENTS.md`, „Bilder der
# Helfer-App“): fährt `DokuBilderTest` der Android-Helfer-App (Robolectric und Roborazzi, ohne
# Gerät) und schreibt hell und dunkel nach `docs/anwender/bilder/helfer-anmelden/`.
#
#   scripts/helfer/doku-bilder.sh
#
# Braucht das Android-SDK wie jeder Bau der Helfer-App (`ANDROID_HOME`, Versionen aus
# `scripts/android/sdk-version.sh`, fehlende Pakete: `scripts/android/sdk-installieren.sh`).
set -euo pipefail

case "${1:-}" in
  "") ;;
  -h | --help) sed -n '2,9p' "$0"; exit 0 ;;
  *) echo "FEHLER: unbekanntes Argument '$1'." >&2; exit 1 ;;
esac

WURZEL="$(cd "$(dirname "$0")/../.." && pwd)"
ZIEL="$WURZEL/docs/anwender/bilder/helfer-anmelden"
# Wie `DokuBilderTest.Bild`; je Bild hell und dunkel.
SEITEN=(profil zuhause anmelden raus dabei-geteilt auftrag-offen)
BILDER=()
for seite in "${SEITEN[@]}"; do BILDER+=("$seite" "$seite.dunkel"); done
mkdir -p "$ZIEL"
# Alte Bilder weg: ein übersprungener Test (Property nicht angekommen) liefe sonst still grün.
for bild in "${BILDER[@]}"; do rm -f "$ZIEL/$bild.png"; done

LC_ALL=C.UTF-8 "$WURZEL/android/gradlew" -p "$WURZEL/android" :helfer:testDebugUnitTest \
  --tests 'dev.rubeen.lifeline.helfer.DokuBilderTest' -PdokuBilder="$ZIEL" --console=plain

fehlt=0
for bild in "${BILDER[@]}"; do
  if [[ ! -s "$ZIEL/$bild.png" ]]; then
    echo "FEHLER: ${ZIEL#"$WURZEL"/}/$bild.png fehlt." >&2
    fehlt=1
  fi
done
[[ $fehlt -eq 0 ]] || exit 1

echo "Bilder unter ${ZIEL#"$WURZEL"/}:"
for bild in "${BILDER[@]}"; do echo "  $bild.png"; done
