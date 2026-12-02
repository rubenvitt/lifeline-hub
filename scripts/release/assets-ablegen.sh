#!/usr/bin/env bash
# Dateien an ein versioniertes Release hängen, ohne ein veröffentlichtes je zu ändern (LLH-2214,
# ADR-0133). Aufgerufen aus `.github/workflows/artefakte.yml` (Jobs `veroeffentlichen` und
# `abbilder`) und `.github/workflows/desktop.yml` (Job `desktop-veroeffentlichen`).
#
#   scripts/release/assets-ablegen.sh [--streng] <tag> <datei>…
#
# Erwartet `gh` mit GH_TOKEN und GH_REPO. Der Asset-Name ist der Dateiname ohne Verzeichnis.
#
# - Release ist ENTWURF: alle Dateien gehen mit `--clobber` hoch. Ein Entwurf hat noch niemand
#   geladen; so bleibt „Re-run failed jobs“ vor der Freigabe wiederholbar.
# - Release ist VERÖFFENTLICHT: Betreiber können die Dateien schon geladen und geprüft haben.
#   Fehlt eine Datei, geht sie ohne `--clobber` hoch. Liegt sie mit gleicher SHA-256 schon da,
#   wird sie übergangen. Liegt sie mit anderer SHA-256 da, wird sie NIE ersetzt:
#     --streng   rot, und es geht gar nichts hoch (Server-Binaries, Prüfsummen, `abbilder.json`:
#                sie liegen vor der Freigabe am Entwurf, ein späterer Lauf ist ein Nachbau);
#     sonst      `::warning::` und eine Zeile in GITHUB_STEP_SUMMARY, die fehlenden gehen hoch
#                (Desktop-Pakete laden gewollt erst nach der Freigabe hoch; ein signiertes Paket
#                ist nicht reproduzierbar, und ein Re-run nach halbem Upload wäre sonst eine
#                Sackgasse).
#
# Ob veröffentlicht, liest das Skript einmal vor dem Hochladen. Wird das Release dazwischen
# veröffentlicht, scheitert der Upload eines vorhandenen Namens ohne `--clobber` nur im
# veröffentlichten Zweig; im Entwurfszweig bleibt das Fenster offen (die Freigabe wartet auf
# die Jobs, die dieses Skript rufen). Eine kaputte Datei an einem veröffentlichten Release
# ersetzt nur, wer sie von Hand löscht. Selbsttest: assets-ablegen.test.sh.
set -euo pipefail

fehler() { echo "FEHLER: $*" >&2; exit 1; }

STRENG=0
while [ $# -gt 0 ]; do
  case "$1" in
    --streng) STRENG=1; shift ;;
    -h | --help) sed -n '2,29p' "$0"; exit 0 ;;
    --) shift; break ;;
    -*) fehler "unbekannte Option '$1' (erlaubt: --streng)." ;;
    *) break ;;
  esac
done
[ $# -ge 1 ] || fehler "Tag fehlt (Aufruf: assets-ablegen.sh [--streng] <tag> <datei>…)."
TAG="$1"
shift
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] \
  || fehler "'$TAG' ist kein zulässiger Release-Tag (erwartet: vX.Y.Z[-vorab])."
[ $# -ge 1 ] || fehler "keine Dateien angegeben."

namen=""
for datei in "$@"; do
  [ -f "$datei" ] || fehler "$datei fehlt oder ist keine Datei."
  name="${datei##*/}"
  if grep -qxF -- "$name" <<< "$namen"; then fehler "zwei Dateien heißen $name."; fi
  namen="$namen$name"$'\n'
done

# Auf macOS fehlt `sha256sum`; `shasum -a 256` rechnet dasselbe.
sha256_von() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum -- "$1"; else shasum -a 256 -- "$1"; fi | cut -d' ' -f1
}
# `gh release download --pattern` liest einen Glob; der Name soll nur sich selbst treffen.
als_muster() { printf '%s' "$1" | sed 's/[][\\*?]/\\&/g'; }

# Kein `|| true`: ein Netzfehler hieße sonst „noch nichts da“. Erste Zeile `isDraft`, danach je
# Zeile ein Asset-Name (auch mit Leerzeichen).
stand="$(gh release view "$TAG" --json isDraft,assets --jq '.isDraft, .assets[].name')"
entwurf="$(head -n 1 <<< "$stand")"
vorhanden="$(tail -n +2 <<< "$stand")"

case "$entwurf" in
  true)
    gh release upload "$TAG" "$@" --clobber
    echo "::notice::$# Datei(en) am Entwurf $TAG abgelegt (Entwurf: ersetzen erlaubt)."
    exit 0
    ;;
  false) ;;
  *) fehler "Zustand von $TAG unklar (isDraft: '$entwurf')." ;;
esac

alt="$(mktemp -d)"
trap 'rm -rf "$alt"' EXIT
fehlend=()
abweichend=0
for datei in "$@"; do
  name="${datei##*/}"
  if ! grep -qxF -- "$name" <<< "$vorhanden"; then
    fehlend+=("$datei")
    continue
  fi
  rm -rf "${alt:?}"/*
  gh release download "$TAG" --pattern "$(als_muster "$name")" --dir "$alt"
  [ -f "$alt/$name" ] || fehler "$name ließ sich von $TAG nicht laden."
  neu="$(sha256_von "$datei")"
  am_release="$(sha256_von "$alt/$name")"
  if [ "$neu" = "$am_release" ]; then
    echo "::notice::$name liegt schon am Release $TAG, gleiche SHA-256; übergangen."
    continue
  fi
  abweichend=$((abweichend + 1))
  meldung="$name weicht vom veröffentlichten Release $TAG ab (am Release $am_release, dieser Lauf $neu) und wird nie ersetzt."
  if [ "$STRENG" = 1 ]; then
    echo "::error::$meldung"
  else
    echo "::warning::$meldung"
    if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
      printf -- '- `%s` am veröffentlichten Release %s nicht ersetzt: dieser Lauf hat eine andere SHA-256.\n' \
        "$name" "$TAG" >> "$GITHUB_STEP_SUMMARY"
    fi
  fi
done

if [ "$STRENG" = 1 ] && [ "$abweichend" -gt 0 ]; then
  fehler "$abweichend Datei(en) weichen vom veröffentlichten Release $TAG ab; nichts hochgeladen. Ein Nachbau ersetzt ein veröffentlichtes Release nie (docs/betrieb/packaging.md, „Herkunft prüfen“)."
fi
if [ "${#fehlend[@]}" -gt 0 ]; then
  gh release upload "$TAG" "${fehlend[@]}"
  echo "::notice::${#fehlend[@]} fehlende Datei(en) an das veröffentlichte Release $TAG gehängt."
fi
