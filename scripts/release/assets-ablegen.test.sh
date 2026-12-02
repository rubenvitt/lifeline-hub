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
# `.entwurf`, die Release-ID steht in `.id`. `api` liefert je Asset Name und `digest` wie die
# REST-API (mit GH_OHNE_DIGEST=1 leer, wie `null` bei älteren Assets; GH_API_WEG=1 ist ein
# Netzfehler). `upload` ohne `--clobber` scheitert an einer vorhandenen Datei wie das echte `gh`,
# `download --pattern` liest das Muster als Glob (mit `\` als Maskierung). Jeder Aufruf steht im
# Log.
mkdir -p "$ARBEIT/bin"
cat > "$ARBEIT/bin/gh" << 'ATTRAPPE'
#!/usr/bin/env bash
printf 'gh' >> "$GH_LOG"; printf ' %q' "$@" >> "$GH_LOG"; echo >> "$GH_LOG"
[ "${GH_NETZ_WEG:-0}" = 1 ] && { echo "error connecting to api.github.com" >&2; exit 1; }
if [ "$1" = api ]; then
  [ "${GH_API_WEG:-0}" = 1 ] && { echo "HTTP 502: Bad Gateway" >&2; exit 1; }
  [ "$3 $4" = "--jq .assets[] | [.name, (.digest // \"\")] | @tsv" ] || { echo "unerwartet: api $*" >&2; exit 2; }
  id="${2#repos/\{owner\}/\{repo\}/releases/}"
  for rel in "$GH_RELEASES"/*; do
    [ "$(cat "$rel/.id" 2> /dev/null)" = "$id" ] || continue
    for f in "$rel"/*; do
      [ -e "$f" ] || continue
      if [ "${GH_OHNE_DIGEST:-0}" = 1 ]; then d=""; else d="sha256:$(sha256sum "$f" | cut -d' ' -f1)"; fi
      printf '%s\t%s\n' "${f##*/}" "$d"
    done
    exit 0
  done
  echo "HTTP 404: Not Found" >&2
  exit 1
fi
[ "$1" = release ] || exit 2
befehl="$2" tag="$3"
shift 3
rel="$GH_RELEASES/$tag"
[ -d "$rel" ] || { echo "release not found" >&2; exit 1; }
case "$befehl" in
  view)
    [ "$*" = "--json isDraft,databaseId --jq .isDraft, .databaseId" ] || { echo "unerwartet: view $*" >&2; exit 2; }
    if [ -e "$rel/.entwurf" ]; then echo true; else echo false; fi
    cat "$rel/.id"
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
# Die Attrappe rechnet mit `sha256sum`; auf macOS fehlt es.
if ! command -v sha256sum > /dev/null 2>&1; then
  printf '#!/bin/sh\nexec shasum -a 256 "$@"\n' > "$ARBEIT/bin/sha256sum"
  chmod +x "$ARBEIT/bin/sha256sum"
fi

TAG=v1.4.0-alpha.7
BIN=lifeline-hub-1.4.0-alpha.7-x86_64-unknown-linux-gnu
LIZENZ=lifeline-hub-1.4.0-alpha.7-LIZENZ.txt
SUMME=lifeline-hub-1.4.0-alpha.7-x86_64-unknown-linux-gnu.sha256

# Ein Versandverzeichnis mit drei Dateien; <inhalt> unterscheidet zwei Bauten.
versand_mit() { # <inhalt> → Pfad
  local v="$ARBEIT/versand-$1"
  rm -rf "$v" && mkdir -p "$v"
  printf 'binary %s' "$1" > "$v/$BIN"
  printf 'lizenz %s' "$1" > "$v/$LIZENZ"
  printf 'summe %s' "$1" > "$v/$SUMME"
  printf '%s\n' "$v"
}
# Ein Release mit den Dateien aus <versand> (leer: ohne Assets); <art> entwurf oder veroeffentlicht.
release_mit() { # <art> [<versand> [<datei>…]]
  local art="$1" v="${2:-}" f
  shift; [ $# -gt 0 ] && shift
  rm -rf "$ARBEIT/releases" && mkdir -p "$ARBEIT/releases/$TAG"
  echo 4711 > "$ARBEIT/releases/$TAG/.id"
  [ "$art" = entwurf ] && : > "$ARBEIT/releases/$TAG/.entwurf"
  [ -n "$v" ] || return 0
  if [ $# -eq 0 ]; then set -- "$BIN" "$LIZENZ" "$SUMME"; fi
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
downloads() { grep '^gh release download' "$ARBEIT/gh-log" || true; }

ERSTER="$(versand_mit eins)"
ZWEITER="$(versand_mit zwei)"
# Ohne `mapfile`: der Test läuft auch unter Bash 3.2 (macOS).
ERSTE=("$ERSTER/$BIN" "$ERSTER/$LIZENZ" "$ERSTER/$SUMME")
ZWEITE=("$ZWEITER/$BIN" "$ZWEITER/$LIZENZ" "$ZWEITER/$SUMME")

echo "==> assets-ablegen: Entwurf (Re-run vor der Freigabe)"
release_mit entwurf
pruefe "leerer Entwurf: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "alle drei am Release" "binary eins|lizenz eins|summe eins" \
  "$(am_release "$BIN")|$(am_release "$LIZENZ")|$(am_release "$SUMME")"
release_mit entwurf "$ERSTER"
pruefe "Entwurf mit anderem Bau: grün, auch streng" 0 "$(laufe --streng "$TAG" "${ZWEITE[@]}")"
pruefe "… der neue Bau ersetzt den alten" "binary zwei|lizenz zwei" "$(am_release "$BIN")|$(am_release "$LIZENZ")"
pruefe "… mit --clobber" ja "$(ja_nein grep -q -- '--clobber' "$ARBEIT/gh-log")"
pruefe "… ohne etwas herunterzuladen" "" "$(downloads)"

echo "==> assets-ablegen: veröffentlicht, Dateien fehlen"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "fehlende Dateien: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "… liegen danach am Release" "lizenz eins|summe eins" "$(am_release "$LIZENZ")|$(am_release "$SUMME")"
pruefe "… nie mit --clobber" nein "$(ja_nein grep -q -- '--clobber' "$ARBEIT/gh-log")"
pruefe "… nur die fehlenden hochgeladen" 1 "$(uploads | wc -l | tr -d ' ')"
pruefe "… die vorhandene gleiche übergangen" ja "$(ja_nein grep -q "^::notice::$BIN liegt schon am Release $TAG" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, alles gleich"
release_mit veroeffentlicht "$ERSTER"
pruefe "derselbe Satz noch einmal: grün" 0 "$(laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
pruefe "… alle drei als gleich erkannt" 3 "$(grep -c "liegt schon am Release" "$ARBEIT/aus")"
pruefe "… verglichen über digest, nichts heruntergeladen" "" "$(downloads)"
pruefe "… Release per ID über die REST-API gelesen" ja \
  "$(ja_nein grep -qF 'gh api repos/\{owner\}/\{repo\}/releases/4711' "$ARBEIT/gh-log")"
pruefe "ohne digest (ältere Assets): auch grün" 0 "$(GH_OHNE_DIGEST=1 laufe --streng "$TAG" "${ERSTE[@]}")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
pruefe "… je Datei heruntergeladen und selbst gerechnet" 3 "$(downloads | wc -l | tr -d ' ')"
pruefe "… alle drei als gleich erkannt" 3 "$(grep -c "liegt schon am Release" "$ARBEIT/aus")"
pruefe "ohne digest, abweichend: rot" 1 "$(GH_OHNE_DIGEST=1 laufe --streng "$TAG" "${ZWEITE[@]}")"
pruefe "… Meldung nennt die SHA-256 am Release" ja \
  "$(ja_nein grep -q "am Release $(printf 'binary eins' | sha256sum | cut -d' ' -f1)" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, abweichend, streng (Server-Binaries)"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "abweichende Datei: rot" 1 "$(laufe --streng "$TAG" "${ZWEITE[@]}")"
pruefe "… die Datei am Release bleibt" "binary eins" "$(am_release "$BIN")"
pruefe "… und auch die fehlenden gehen nicht hoch" "" "$(uploads)"
pruefe "… Meldung nennt die Datei" ja "$(ja_nein grep -q "::error::$BIN weicht" "$ARBEIT/aus")"

echo "==> assets-ablegen: veröffentlicht, abweichend, ohne --streng (Desktop)"
release_mit veroeffentlicht "$ERSTER"
pruefe "abweichende Dateien ohne --streng: grün" 0 "$(laufe "$TAG" "${ZWEITE[@]}")"
pruefe "… die Dateien am Release bleiben" "binary eins|lizenz eins" "$(am_release "$BIN")|$(am_release "$LIZENZ")"
pruefe "… Warnung im Lauf" ja "$(ja_nein grep -q "^::warning::$BIN weicht" "$ARBEIT/aus")"
pruefe "… Zeile in der Zusammenfassung" ja "$(ja_nein grep -q "$BIN" "$ARBEIT/summary")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
release_mit veroeffentlicht "$ERSTER"
pruefe "ohne GITHUB_STEP_SUMMARY: auch grün" 0 \
  "$(PATH="$ARBEIT/bin:$PATH" GH_LOG="$ARBEIT/gh-log" GH_RELEASES="$ARBEIT/releases" \
    env -u GITHUB_STEP_SUMMARY "$SKRIPT" "$TAG" "${ZWEITE[@]}" > /dev/null 2>&1; echo $?)"

echo "==> assets-ablegen: veröffentlicht, gemischter Satz (fehlend und abweichend)"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "fehlend und abweichend ohne --streng: rot" 1 "$(laufe "$TAG" "${ZWEITE[@]}")"
pruefe "… Meldung sagt „gemischter Satz“" ja "$(ja_nein grep -q "gemischter Satz: 2 Datei(en) fehlen" "$ARBEIT/aus")"
pruefe "… nichts hochgeladen, auch die fehlenden nicht" "" "$(uploads)"
pruefe "… die Datei am Release bleibt" "binary eins" "$(am_release "$BIN")"

echo "==> assets-ablegen: latest.json am veröffentlichten Release (Desktop, ohne --streng)"
# Ein Manifest mit Plattformen <name>=<signatur>, URLs am Tag.
manifest() { # <datei> <pub_date> <plattform>=<signatur>…
  local datei="$1" datum="$2" p json='{}'
  shift 2
  for p in "$@"; do
    json="$(jq -c --arg k "${p%%=*}" --arg s "${p#*=}" \
      '.[$k] = {signature: $s, url: ("https://example.invalid/" + $k + ".tar.gz")}' <<< "$json")"
  done
  jq -n --arg d "$datum" --argjson p "$json" '{version: "1.4.0-alpha.7", pub_date: $d, platforms: $p}' > "$datei"
}
D="$ARBEIT/desktop"
mkdir -p "$D/alt" "$D/neu"
PAKET=lifeline-hub-desktop-1.4.0-alpha.7-windows-x64-setup.exe
printf 'win' > "$D/neu/$PAKET"
manifest "$D/alt/latest.json" 2026-12-01 darwin-aarch64=SIG-MAC
manifest "$D/neu/latest.json" 2026-12-02 darwin-aarch64=SIG-MAC windows-x86_64=SIG-WIN
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "neues Manifest enthält das alte: grün" 0 "$(laufe "$TAG" "$D/neu/$PAKET" "$D/neu/latest.json")"
pruefe "… latest.json ersetzt" windows-x86_64 \
  "$(jq -r '.platforms | keys[] | select(. == "windows-x86_64")' "$ARBEIT/releases/$TAG/latest.json")"
pruefe "… das fehlende Paket liegt am Release" win "$(am_release "$PAKET")"
pruefe "… erst das Paket ohne --clobber, dann latest.json mit" \
  "$(printf 'gh release upload %s %q\ngh release upload %s %q --clobber' "$TAG" "$D/neu/$PAKET" "$TAG" "$D/neu/latest.json")" \
  "$(uploads)"
pruefe "… keine Warnung" nein "$(ja_nein grep -q '::warning::' "$ARBEIT/aus")"
manifest "$D/neu/latest.json" 2026-12-02 darwin-aarch64=SIG-MAC-NEU windows-x86_64=SIG-WIN
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "geänderte Signatur einer alten Plattform: grün, aber nicht ersetzt" 0 "$(laufe "$TAG" "$D/neu/latest.json")"
pruefe "… latest.json am Release bleibt" SIG-MAC "$(jq -r '.platforms["darwin-aarch64"].signature' "$ARBEIT/releases/$TAG/latest.json")"
pruefe "… Warnung im Lauf" ja "$(ja_nein grep -q "^::warning::latest.json weicht" "$ARBEIT/aus")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "geänderte Signatur und fehlendes Paket: rot (gemischter Satz)" 1 "$(laufe "$TAG" "$D/neu/$PAKET" "$D/neu/latest.json")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
manifest "$D/neu/latest.json" 2026-12-02 windows-x86_64=SIG-WIN
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "alte Plattform fehlt im neuen Manifest: nicht ersetzt" 0 "$(laufe "$TAG" "$D/neu/latest.json")"
pruefe "… latest.json am Release bleibt" SIG-MAC "$(jq -r '.platforms["darwin-aarch64"].signature' "$ARBEIT/releases/$TAG/latest.json")"
manifest "$D/neu/latest.json" 2026-12-02 darwin-aarch64=SIG-MAC windows-x86_64=SIG-WIN
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "mit --streng: auch ein Manifest, das das alte enthält, ist rot" 1 "$(laufe --streng "$TAG" "$D/neu/latest.json")"
pruefe "… nichts hochgeladen" "" "$(uploads)"

echo "==> assets-ablegen: --nur-pruefen (Prüflauf vor der Attestation)"
release_mit entwurf "$ERSTER"
pruefe "Entwurf: grün" 0 "$(laufe --streng --nur-pruefen "$TAG" "${ZWEITE[@]}")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
pruefe "… der Entwurf bleibt, wie er ist" "binary eins" "$(am_release "$BIN")"
release_mit veroeffentlicht "$ERSTER"
pruefe "veröffentlicht, alles gleich: grün" 0 "$(laufe --streng --nur-pruefen "$TAG" "${ERSTE[@]}")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "veröffentlicht, Dateien fehlen: grün" 0 "$(laufe --streng --nur-pruefen "$TAG" "${ERSTE[@]}")"
pruefe "… und sie gehen nicht hoch" "" "$(uploads)"
pruefe "… fehlen weiter" nein "$(ja_nein test -e "$ARBEIT/releases/$TAG/$LIZENZ")"
pruefe "veröffentlicht, abweichend, streng: rot" 1 "$(laufe --streng --nur-pruefen "$TAG" "$ZWEITER/$BIN")"
pruefe "… nichts hochgeladen" "" "$(uploads)"
pruefe "… Meldung nennt die Datei" ja "$(ja_nein grep -q "::error::$BIN weicht" "$ARBEIT/aus")"
release_mit veroeffentlicht "$ERSTER" "$BIN"
pruefe "veröffentlicht, gemischter Satz: rot" 1 "$(laufe --nur-pruefen "$TAG" "${ZWEITE[@]}")"
release_mit veroeffentlicht "$D/alt" latest.json
pruefe "veröffentlicht, latest.json enthält das alte: grün" 0 "$(laufe --nur-pruefen "$TAG" "$D/neu/latest.json")"
pruefe "… und wird nicht ersetzt" darwin-aarch64 "$(jq -r '.platforms | keys | join(",")' "$ARBEIT/releases/$TAG/latest.json")"
pruefe "… nichts hochgeladen" "" "$(uploads)"

echo "==> assets-ablegen: unzulässige Dateinamen (Exit 2, vor jedem Zugriff)"
mkdir -p "$ARBEIT/namen"
for n in "Hinweis mit Leerzeichen.txt" "liste[1].txt" "paket(1).zip" "stern*.txt" "umlaut-ä.txt"; do
  printf 'x' > "$ARBEIT/namen/$n"
  release_mit entwurf
  pruefe "'$n': abgewiesen" 2 "$(laufe "$TAG" "$ERSTER/$BIN" "$ARBEIT/namen/$n")"
  pruefe "… gh nie gefragt" "" "$(cat "$ARBEIT/gh-log")"
  pruefe "… Meldung nennt den Namen" ja "$(ja_nein grep -qF "Dateiname '$n'" "$ARBEIT/aus")"
done
release_mit entwurf
pruefe "zulässig: A-Z a-z 0-9 . _ + -" 0 "$(printf 'x' > "$ARBEIT/namen/A_b-1.2+c.txt"; laufe "$TAG" "$ARBEIT/namen/A_b-1.2+c.txt")"

echo "==> assets-ablegen: rot"
release_mit entwurf
pruefe "Netzfehler beim Lesen des Release: rot, nicht „leer“" 1 "$(GH_NETZ_WEG=1 laufe "$TAG" "${ERSTE[@]}")"
pruefe "… und nichts hochgeladen" "" "$(uploads)"
release_mit veroeffentlicht "$ERSTER"
pruefe "Netzfehler bei den Assets: rot" 1 "$(GH_API_WEG=1 laufe "$TAG" "${ZWEITE[@]}")"
pruefe "… und nichts hochgeladen" "" "$(uploads)"
pruefe "… die Datei am Release bleibt" "binary eins" "$(am_release "$BIN")"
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
