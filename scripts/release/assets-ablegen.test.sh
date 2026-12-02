#!/usr/bin/env bash
# Selbsttest für scripts/release/assets-ablegen.sh (LLH-2214, ADR-0133).
#
# Ein Fehler fiele erst an einem echten Release auf: ersetzte ein Nachbau eine Datei an einem
# veröffentlichten Release, zeigte die `.sha256` daneben auf andere Bytes als die, die Betreiber
# schon geladen und geprüft haben, und niemand sähe es. Bräche dagegen „Re-run failed jobs“ an
# einem noch nicht veröffentlichten Entwurf, bliebe das Release liegen. Gefahren gegen eine
# Attrappe von `gh`, die Releases als Verzeichnisse hält, ohne Netz.
set -euo pipefail

QUELLE="$(cd "$(dirname "$0")/../.." && pwd)"
SKRIPT="$QUELLE/scripts/release/assets-ablegen.sh"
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

# `gh`-Attrappe: ein Release ist ein Verzeichnis unter $GH_RELEASES, ein Entwurf trägt die Datei
# `.entwurf`. `upload` ohne `--clobber` scheitert an einer vorhandenen Datei wie das echte `gh`,
# `download --pattern` liest das Muster als Glob (mit `\` als Maskierung). Jeder Aufruf steht im Log.
mkdir -p "$ARBEIT/bin"
cat > "$ARBEIT/bin/gh" << 'ATTRAPPE'
#!/usr/bin/env bash
printf 'gh' >> "$GH_LOG"; printf ' %q' "$@" >> "$GH_LOG"; echo >> "$GH_LOG"
[ "$1" = release ] || exit 2
befehl="$2" tag="$3"
shift 3
rel="$GH_RELEASES/$tag"
[ "${GH_NETZ_WEG:-0}" = 1 ] && { echo "error connecting to api.github.com" >&2; exit 1; }
[ -d "$rel" ] || { echo "release not found" >&2; exit 1; }
case "$befehl" in
  view)
    [ "$*" = "--json isDraft,assets --jq .isDraft, .assets[].name" ] || { echo "unerwartet: view $*" >&2; exit 2; }
    if [ -e "$rel/.entwurf" ]; then echo true; else echo false; fi
    ls -1 "$rel"
    ;;
  download)
    [ "$1" = --pattern ] && [ "$3" = --dir ] || { echo "unerwartet: download $*" >&2; exit 2; }
    muster="$2" ziel="$4" treffer=0
    mkdir -p "$ziel"
    for f in "$rel"/*; do
      n="${f##*/}"
      # shellcheck disable=SC2053
      if [[ "$n" == $muster ]]; then cp "$f" "$ziel/$n"; treffer=$((treffer + 1)); fi
    done
    [ "$treffer" -gt 0 ] || { echo "no assets match the file pattern" >&2; exit 1; }
    ;;
  upload)
    clobber=0
    for a in "$@"; do [ "$a" = --clobber ] && clobber=1; done
    for a in "$@"; do
      [ "$a" = --clobber ] && continue
      n="${a##*/}"
      if [ -e "$rel/$n" ] && [ "$clobber" = 0 ]; then
        echo "HTTP 422: Validation Failed (asset $n already exists)" >&2
        exit 1
      fi
    done
    for a in "$@"; do [ "$a" = --clobber ] || cp "$a" "$rel/${a##*/}"; done
    ;;
  *) exit 2 ;;
esac
ATTRAPPE
chmod +x "$ARBEIT/bin/gh"

TAG=v1.4.0-alpha.7
BIN=lifeline-hub-1.4.0-alpha.7-x86_64-unknown-linux-gnu
LEER="Hinweis mit Leerzeichen.txt"
KLAMMER="liste[1]*.txt"

# Ein Versandverzeichnis mit drei Dateien; <inhalt> unterscheidet zwei Bauten.
versand_mit() { # <inhalt> → Pfad
  local v="$ARBEIT/versand-$1"
  rm -rf "$v" && mkdir -p "$v"
  printf 'binary %s' "$1" > "$v/$BIN"
  printf 'hinweis %s' "$1" > "$v/$LEER"
  printf 'liste %s' "$1" > "$v/$KLAMMER"
  printf '%s\n' "$v"
}
# Ein Release mit den Dateien aus <versand> (leer: ohne Assets); <art> entwurf oder veroeffentlicht.
release_mit() { # <art> [<versand> [<datei>…]]
  local art="$1" v="${2:-}" f
  shift; [ $# -gt 0 ] && shift
  rm -rf "$ARBEIT/releases" && mkdir -p "$ARBEIT/releases/$TAG"
  [ "$art" = entwurf ] && : > "$ARBEIT/releases/$TAG/.entwurf"
  [ -n "$v" ] || return 0
  if [ $# -eq 0 ]; then set -- "$BIN" "$LEER" "$KLAMMER"; fi
  for f in "$@"; do cp "$v/$f" "$ARBEIT/releases/$TAG/"; done
}
laufe() { # <argument>… → Exit-Code; Ausgabe in $ARBEIT/aus, Zusammenfassung in $ARBEIT/summary
  local rc=0
  : > "$ARBEIT/gh-log"
  : > "$ARBEIT/summary"
  PATH="$ARBEIT/bin:$PATH" GH_LOG="$ARBEIT/gh-log" GH_RELEASES="$ARBEIT/releases" \
    GITHUB_STEP_SUMMARY="$ARBEIT/summary" "$SKRIPT" "$@" > "$ARBEIT/aus" 2>&1 || rc=$?
  printf '%s\n' "$rc"
}
am_release() { cat "$ARBEIT/releases/$TAG/$1"; }
uploads() { grep '^gh release upload' "$ARBEIT/gh-log" || true; }

ERSTER="$(versand_mit eins)"
ZWEITER="$(versand_mit zwei)"
# Ohne `mapfile`: der Test läuft auch unter Bash 3.2 (macOS).
ERSTE=("$ERSTER/$BIN" "$ERSTER/$LEER" "$ERSTER/$KLAMMER")
ZWEITE=("$ZWEITER/$BIN" "$ZWEITER/$LEER" "$ZWEITER/$KLAMMER")

echo "==> assets-ablegen: Entwurf (Re-run vor der Freigabe)"
release_mit entwurf
pruefe "leerer Entwurf: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "alle drei am Release" "binary eins|hinweis eins|liste eins" \
  "$(am_release "$BIN")|$(am_release "$LEER")|$(am_release "$KLAMMER")"
release_mit entwurf "$ERSTER"
pruefe "Entwurf mit anderem Bau: grün, auch streng" 0 "$(laufe --streng "$TAG" "${ZWEITE[@]}")"
pruefe "… der neue Bau ersetzt den alten" "binary zwei|hinweis zwei" "$(am_release "$BIN")|$(am_release "$LEER")"
pruefe "… mit --clobber" ja "$(ja_nein grep -q -- '--clobber' "$ARBEIT/gh-log")"
pruefe "… ohne etwas herunterzuladen" "" "$(grep '^gh release download' "$ARBEIT/gh-log" || true)"

echo "==> assets-ablegen: veröffentlicht, Dateien fehlen"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "fehlende Dateien: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "… liegen danach am Release (Leerzeichen und Klammern im Namen)" "hinweis eins|liste eins" \
  "$(am_release "$LEER")|$(am_release "$KLAMMER")"
pruefe "… nie mit --clobber" nein "$(ja_nein grep -q -- '--clobber' "$ARBEIT/gh-log")"
pruefe "… nur die fehlenden hochgeladen" 1 "$(uploads | wc -l | tr -d ' ')"
pruefe "… die vorhandene gleiche übergangen" ja "$(ja_nein grep -q "^::notice::$BIN liegt schon am Release $TAG" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, alles gleich"
release_mit veroeffentlicht "$ERSTER"
pruefe "derselbe Satz noch einmal: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
pruefe "… Namen mit Leerzeichen und Klammern gefunden" 2 \
  "$(grep -cE "^::notice::($LEER|liste\[1\]\*\.txt) liegt schon am Release" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, abweichend, streng (Server-Binaries)"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "abweichende Datei: rot" 1 "$(laufe --streng "$TAG" "${ZWEITE[@]}")"
pruefe "… die Datei am Release bleibt" "binary eins" "$(am_release "$BIN")"
pruefe "… und auch die fehlenden gehen nicht hoch" "" "$(uploads)"
pruefe "… Meldung nennt die Datei" ja "$(ja_nein grep -q "::error::$BIN weicht" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, abweichend, ohne --streng (Desktop, Android)"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "abweichende Datei ohne --streng: grün" 0 "$(laufe "$TAG" "${ZWEITE[@]}")"
pruefe "… die Datei am Release bleibt" "binary eins" "$(am_release "$BIN")"
pruefe "… Warnung im Lauf" ja "$(ja_nein grep -q "^::warning::$BIN weicht" "$ARBEIT/aus")"
pruefe "… Zeile in der Zusammenfassung" ja "$(ja_nein grep -q "$BIN" "$ARBEIT/summary")"
pruefe "… die fehlenden gehen hoch" "hinweis zwei|liste zwei" "$(am_release "$LEER")|$(am_release "$KLAMMER")"
pruefe "… nie mit --clobber" nein "$(ja_nein grep -q -- '--clobber' "$ARBEIT/gh-log")"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "ohne GITHUB_STEP_SUMMARY: auch grün" 0 \
  "$(PATH="$ARBEIT/bin:$PATH" GH_LOG="$ARBEIT/gh-log" GH_RELEASES="$ARBEIT/releases" \
    env -u GITHUB_STEP_SUMMARY "$SKRIPT" "$TAG" "${ZWEITE[@]}" > /dev/null 2>&1; echo $?)"

echo "==> assets-ablegen: rot"
release_mit entwurf
pruefe "Netzfehler beim Lesen des Release: rot, nicht „leer“" 1 "$(GH_NETZ_WEG=1 laufe "$TAG" "${ERSTE[@]}")"
pruefe "… und nichts hochgeladen" "" "$(uploads)"
rm -rf "$ARBEIT/releases"
pruefe "Release fehlt: rot" 1 "$(laufe "$TAG" "${ERSTE[@]}")"
release_mit entwurf
pruefe "Tag ohne v: rot" 1 "$(laufe "${TAG#v}" "${ERSTE[@]}")"
pruefe "ohne Dateien: rot" 1 "$(laufe "$TAG")"
pruefe "Datei fehlt: rot" 1 "$(laufe "$TAG" "$ERSTER/gibt-es-nicht")"
pruefe "… und nichts hochgeladen" "" "$(uploads)"
pruefe "zwei Dateien mit demselben Namen: rot" 1 "$(laufe "$TAG" "$ERSTER/$BIN" "$ZWEITER/$BIN")"
pruefe "unbekannte Option: rot" 1 "$(laufe --clobber "$TAG" "${ERSTE[@]}")"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest release/assets-ablegen." >&2
  exit 1
fi
echo "==> OK: Selbsttest release/assets-ablegen."
