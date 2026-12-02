#!/usr/bin/env bash
# Dateien an ein versioniertes Release hängen, ohne ein veröffentlichtes je zu ändern (LLH-2214,
# ADR-0133). Aufgerufen aus `.github/workflows/artefakte.yml` (Jobs `veroeffentlichen` und
# `abbilder`) und `.github/workflows/desktop.yml` (Job `desktop-veroeffentlichen`).
#
#   scripts/release/assets-ablegen.sh [--streng] [--nur-pruefen] <tag> <datei>…
#
# Erwartet `gh` mit GH_TOKEN und GH_REPO. Der Asset-Name ist der Dateiname ohne Verzeichnis; er
# besteht nur aus `A-Z a-z 0-9 . _ + -`, sonst Exit 2, bevor `gh` gefragt wird (GitHub schreibt
# andere Zeichen im Asset-Namen still um, der Vergleich unten träfe dann nie).
#
# - Release ist ENTWURF: alle Dateien gehen mit `--clobber` hoch. Ein Entwurf hat noch niemand
#   geladen; so bleibt „Re-run failed jobs“ vor der Freigabe wiederholbar.
# - Release ist VERÖFFENTLICHT: Betreiber können die Dateien schon geladen und geprüft haben.
#   Verglichen wird über das Feld `digest` der Release-API (`sha256:…`); fehlt es (ältere
#   Assets), lädt das Skript die Datei und rechnet selbst. Fehlt eine Datei, geht sie ohne
#   `--clobber` hoch. Liegt sie mit gleicher SHA-256 schon da, wird sie übergangen. Liegt sie mit
#   anderer SHA-256 da, wird sie NIE ersetzt:
#     --streng   rot, und es geht gar nichts hoch (Server-Binaries, Prüfsummen, `abbilder.json`:
#                sie liegen vor der Freigabe am Entwurf, ein späterer Lauf ist ein Nachbau);
#     sonst      `::warning::` und eine Zeile in GITHUB_STEP_SUMMARY (Desktop-Pakete laden
#                gewollt erst nach der Freigabe hoch; ein signiertes Paket ist nicht
#                reproduzierbar).
#   Ohne `--streng` zwei Ausnahmen:
#     latest.json  wird ersetzt, wenn das neue Manifest das alte enthält: jede Plattform aus dem
#                  alten `.platforms` steht im neuen mit gleicher `.signature` und `.url`. So kommt
#                  eine Plattform, deren Bau beim ersten Lauf scheiterte, per Re-run nach, ohne
#                  dass eine schon geladene Hülle ein anderes Paket gezeigt bekommt. Sonst gilt
#                  es als abweichend.
#     gemischt     fehlen Dateien UND weichen andere ab, stammt der Satz aus einem anderen Bau als
#                  das Release: rot, nichts hoch (ein halber neuer Satz neben einem halben alten
#                  passte nicht zusammen, etwa Paket und Signatur).
# - --nur-pruefen: dieselben Entscheidungen, aber nichts wird hochgeladen (Prüflauf vor der
#   Attestation in `veroeffentlichen`: ein Nachbau eines veröffentlichten Tags bekommt keinen
#   Herkunftsnachweis für Bytes, die nie ans Release gehen).
#
# Ob veröffentlicht, liest das Skript einmal vor dem Hochladen. Wird das Release dazwischen
# veröffentlicht, scheitert der Upload eines vorhandenen Namens ohne `--clobber` nur im
# veröffentlichten Zweig; im Entwurfszweig bleibt das Fenster offen (die Freigabe wartet auf
# die Jobs, die dieses Skript rufen). Eine kaputte Datei an einem veröffentlichten Release
# ersetzt nur, wer sie von Hand löscht. Exit: 0 gut, 1 Fehler oder Abweichung, 2 unzulässiger
# Dateiname. Selbsttest: assets-ablegen.test.sh.
set -euo pipefail

fehler() { echo "FEHLER: $*" >&2; exit 1; }

STRENG=0
NUR_PRUEFEN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --streng) STRENG=1; shift ;;
    --nur-pruefen) NUR_PRUEFEN=1; shift ;;
    -h | --help) sed -n '2,42p' "$0"; exit 0 ;;
    --) shift; break ;;
    -*) fehler "unbekannte Option '$1' (erlaubt: --streng, --nur-pruefen)." ;;
    *) break ;;
  esac
done
[ $# -ge 1 ] || fehler "Tag fehlt (Aufruf: assets-ablegen.sh [--streng] [--nur-pruefen] <tag> <datei>…)."
TAG="$1"
shift
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] \
  || fehler "'$TAG' ist kein zulässiger Release-Tag (erwartet: vX.Y.Z[-vorab])."
[ $# -ge 1 ] || fehler "keine Dateien angegeben."

# Zuerst die Namen, vor jedem Zugriff auf Datei oder Release.
for datei in "$@"; do
  name="${datei##*/}"
  if ! [[ "$name" =~ ^[A-Za-z0-9._+-]+$ ]]; then
    echo "FEHLER: Dateiname '$name' ist als Asset-Name unzulässig (erlaubt: A-Z a-z 0-9 . _ + -); nichts hochgeladen." >&2
    exit 2
  fi
done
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
# `gh release download --pattern` liest einen Glob; der Name soll nur sich selbst treffen (die
# Namensregel oben lässt keine Glob-Zeichen zu, die Maskierung bleibt als zweite Sicherung).
als_muster() { printf '%s' "$1" | sed 's/[][\\*?]/\\&/g'; }

# Kein `|| true`: ein Netzfehler hieße sonst „noch nichts da“. Erste Zeile `isDraft`, zweite die
# Release-ID (für die REST-API: `releases/tags/<tag>` findet keine Entwürfe).
stand="$(gh release view "$TAG" --json isDraft,databaseId --jq '.isDraft, .databaseId')"
entwurf="$(sed -n 1p <<< "$stand")"
release_id="$(sed -n 2p <<< "$stand")"

case "$entwurf" in
  true)
    if [ "$NUR_PRUEFEN" = 1 ]; then
      echo "::notice::$TAG ist ein Entwurf; der Upload ersetzt dort. Prüflauf ohne Befund."
      exit 0
    fi
    gh release upload "$TAG" "$@" --clobber
    echo "::notice::$# Datei(en) am Entwurf $TAG abgelegt (Entwurf: ersetzen erlaubt)."
    exit 0
    ;;
  false) ;;
  *) fehler "Zustand von $TAG unklar (isDraft: '$entwurf')." ;;
esac
[[ "$release_id" =~ ^[0-9]+$ ]] || fehler "Release-ID von $TAG unklar ('$release_id')."

# Je Zeile „<name><TAB><digest>“; `digest` ist `sha256:<hex>` oder leer (null bei Assets von
# vor der Einführung des Feldes).
vorhanden="$(gh api "repos/{owner}/{repo}/releases/$release_id" \
  --jq '.assets[] | [.name, (.digest // "")] | @tsv')"

alt="$(mktemp -d)"
trap 'rm -rf "$alt"' EXIT
# Lädt <name> vom Release nach $alt/<name>.
laden() {
  rm -rf "${alt:?}"/*
  gh release download "$TAG" --pattern "$(als_muster "$1")" --dir "$alt"
  [ -f "$alt/$1" ] || fehler "$1 ließ sich von $TAG nicht laden."
}
# Enthält das neue Manifest jede Plattform des alten mit gleicher Signatur und URL?
manifest_enthaelt() { # <alt> <neu>
  jq -e -n --slurpfile a "$1" --slurpfile n "$2" '
    ($a | length) == 1 and ($n | length) == 1
    and ($a[0].platforms | type) == "object" and ($n[0].platforms | type) == "object"
    and ($a[0].platforms | to_entries | all(. as $e | $n[0].platforms[$e.key] as $p
          | ($p | type) == "object"
            and $p.signature == $e.value.signature and $p.url == $e.value.url))' \
    > /dev/null 2>&1
}

fehlend=()
ersetzen=()
abweichend=0
for datei in "$@"; do
  name="${datei##*/}"
  zeile="$(awk -F '\t' -v n="$name" '$1 == n { print; exit }' <<< "$vorhanden")"
  if [ -z "$zeile" ]; then
    fehlend+=("$datei")
    continue
  fi
  neu="$(sha256_von "$datei")"
  digest="${zeile#*$'\t'}"
  geladen=0
  if [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    am_release="${digest#sha256:}"
  else
    laden "$name"
    geladen=1
    am_release="$(sha256_von "$alt/$name")"
  fi
  if [ "$neu" = "$am_release" ]; then
    echo "::notice::$name liegt schon am Release $TAG, gleiche SHA-256; übergangen."
    continue
  fi
  if [ "$STRENG" = 0 ] && [ "$name" = latest.json ]; then
    [ "$geladen" = 1 ] || laden "$name"
    if manifest_enthaelt "$alt/$name" "$datei"; then
      echo "::notice::latest.json am Release $TAG wird ersetzt: das neue Manifest enthält jede Plattform des alten mit gleicher Signatur und URL."
      ersetzen+=("$datei")
      continue
    fi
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
if [ "${#fehlend[@]}" -gt 0 ] && [ "$abweichend" -gt 0 ]; then
  fehler "gemischter Satz: ${#fehlend[@]} Datei(en) fehlen am veröffentlichten Release $TAG, $abweichend weichen ab. Dieser Lauf stammt aus einem anderen Bau als das Release; nichts hochgeladen (docs/betrieb/packaging.md, „Herkunft prüfen“)."
fi
if [ "$NUR_PRUEFEN" = 1 ]; then
  echo "::notice::Prüflauf $TAG: ${#fehlend[@]} fehlende Datei(en) gingen hoch, ${#ersetzen[@]} ersetzt, $abweichend abweichend übergangen; nichts hochgeladen."
  exit 0
fi
if [ "${#fehlend[@]}" -gt 0 ]; then
  gh release upload "$TAG" "${fehlend[@]}"
  echo "::notice::${#fehlend[@]} fehlende Datei(en) an das veröffentlichte Release $TAG gehängt."
fi
# Erst nach den fehlenden Paketen: das neue Manifest zeigt auf sie.
if [ "${#ersetzen[@]}" -gt 0 ]; then
  gh release upload "$TAG" "${ersetzen[@]}" --clobber
fi
