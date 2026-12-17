#!/usr/bin/env bash
# Bilder der Helfer-App für die Anwenderdoku (LLH-2273, `docs/anwender/AGENTS.md`, „Bilder der
# Helfer-App“): fährt `DokuBilderTest` der Android-Helfer-App (Robolectric und Roborazzi, ohne
# Gerät) und schreibt hell und dunkel nach `docs/anwender/bilder/<kapitel>/` der Kapitel
# helfer-anmelden, sichtung-helfer-app (LLH-2448) und helfer-alarmieren (LLH-2570).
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
ZIEL="$WURZEL/docs/anwender/bilder"
# Wie `DokuBilderTest.Bild` (Kapitel/Seite); je Bild hell und dunkel.
SEITEN=(
  helfer-anmelden/profil helfer-anmelden/zuhause helfer-anmelden/anmelden helfer-anmelden/raus
  helfer-anmelden/dabei-geteilt helfer-anmelden/auftrag-offen helfer-anmelden/frei-gemeldet
  sichtung-helfer-app/sichten-kategorie sichtung-helfer-app/sichtung-uebersicht
  sichtung-helfer-app/sichtung-senden sichtung-helfer-app/sichtung-verbunden
  sichtung-helfer-app/sichtung-beim-elw
  sichtung-helfer-app/sichten-vorschlag sichtung-helfer-app/sichtung-vorsichtung
  sichtung-helfer-app/sichtung-hubstand sichtung-helfer-app/sichtung-storniert
  helfer-alarmieren/alarmierung helfer-alarmieren/alarm
)
BILDER=()
for seite in "${SEITEN[@]}"; do BILDER+=("$seite" "$seite.dunkel"); done
for seite in "${SEITEN[@]}"; do mkdir -p "$ZIEL/$(dirname "$seite")"; done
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
