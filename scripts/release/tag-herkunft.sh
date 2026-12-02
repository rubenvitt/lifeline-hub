#!/usr/bin/env bash
# Tag-Herkunft vor jedem Signierschritt (LLH-2211, ADR-0132): signiert wird nur ein Release-Tag,
# den die Release-App auf seinem Kanal angelegt hat. Das Skript prüft, dass
#
#   - der Tag die Form eines semantic-release-Tags hat (`vX.Y.Z`, `vX.Y.Z-alpha.N`, `vX.Y.Z-beta.N`),
#   - er auf `origin` existiert (ein nur lokal angelegter oder umgesetzter Tag zählt nicht: der
#     Tag wird vom Remote geholt und überschreibt den lokalen),
#   - sein Commit Vorfahre des Kanal-Branches ist, den der Tag nennt: `-alpha.` → `alpha`,
#     `-beta.` → `beta`, sonst `main`. Ein Commit, der nur auf `alpha` liegt, wird nie stabil.
#   - es auf `origin` keinen Branch gleichen Namens gibt (`refs/heads/<tag>`): `actions/checkout`
#     nähme ihn mit `ref: <tag>` vor dem Tag. Die Workflows checken deshalb nie den Tag-Namen aus,
#     sondern den ausgegebenen `commit=` (Review R2 von LLH-2211).
#
# Verglichen wird immer mit `refs/remotes/origin/<kanal>`, frisch geholt, nie mit dem Kurznamen:
# ein Tag `origin/alpha` ginge in Git dem Remote-Branch vor (Review B2 von LLH-2210b).
#
#   scripts/release/tag-herkunft.sh [--ref <github.ref>] [--stand alpha|beta|main] <tag>
#
#   --ref    Der Ref des Laufs (`$GITHUB_REF`); muss `refs/tags/<tag>` sein. Das Environment
#            `signatur` lässt nur Tags `v*` zu; so sagt der Lauf vorher klar, was zu tun ist,
#            und signiert genau den Tag, auf dem er läuft.
#   --stand  Nur `ios.yml` (Vorab-Build): statt des Tags den Kopf dieses Kanal-Branches bauen. Er
#            muss Vorfahre des Kanals des Tags sein; ausgegeben wird dann sein Commit.
#
# Ausgabe (stdout und, falls gesetzt, `$GITHUB_OUTPUT`): `commit=<sha>` (der zu bauende Commit)
# und `kanal=<alpha|beta|main>`. Exit 0: in Ordnung. Exit 1: falsche Herkunft. Exit 2: Eingabe
# unzulässig, Tag fehlt, nicht abrufbar oder flacher Klon (`actions/checkout` mit
# `fetch-depth: 0`). Selbsttest: `scripts/release/tag-herkunft.test.sh` (Schritt 8).
set -euo pipefail

fehler() { # <exit> <text>
  echo "FEHLER: $2" >&2
  exit "$1"
}

ref_gesetzt=0 ref="" stand="" tag="" anzahl=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --ref)
      [ "$#" -ge 2 ] || fehler 2 "--ref ohne Wert."
      ref_gesetzt=1 ref="$2"; shift 2 ;;
    --stand)
      [ "$#" -ge 2 ] || fehler 2 "--stand ohne Wert."
      stand="$2"; shift 2 ;;
    *)
      tag="$1" anzahl=$((anzahl + 1)); shift ;;
  esac
done
[ "$anzahl" = 1 ] || fehler 2 "genau ein Tag erwartet (Aufruf: tag-herkunft.sh [--ref <ref>] [--stand <branch>] <tag>)."

# Zuerst der Ref des Laufs: ein Handstart an einem Branch bekommt diese Meldung, nicht „kein Tag“.
if [ "$ref_gesetzt" = 1 ] && [ "$ref" != "refs/tags/$tag" ]; then
  fehler 2 "Der Lauf läuft auf '${ref:0:80}', nicht auf refs/tags/${tag:0:80}. Signiert wird nur am Tag selbst: den Workflow mit dem Tag als Ref starten (Run workflow → Use workflow from → Tags → <tag>, oder gh workflow run … --ref <tag>). Ein Branch erreicht das Environment signatur nicht."
fi
# Dann die Form: danach geht der Tag in Refspecs und Meldungen.
if ! [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta)\.[0-9]+)?$ ]]; then
  fehler 2 "'${tag:0:80}' ist kein Release-Tag (erwartet vX.Y.Z, vX.Y.Z-alpha.N oder vX.Y.Z-beta.N)."
fi
case "$tag" in
  *-alpha.*) kanal=alpha ;;
  *-beta.*) kanal=beta ;;
  *) kanal=main ;;
esac

case "$stand" in
  "" | alpha | beta | main) ;;
  *) fehler 2 "Stand '${stand:0:80}' ist unzulässig: nur alpha, beta oder main (oder leer für den Tag selbst)." ;;
esac

[ "$(git rev-parse --is-shallow-repository 2> /dev/null || echo fehlt)" = false ] \
  || fehler 2 "kein vollständiger Git-Klon (flach oder kein Repository); die Herkunft ist nicht prüfbar. Im Workflow mit fetch-depth: 0 auschecken."

# Kanal (und Stand) frisch vom Remote, dann der Tag selbst; `+` überschreibt einen lokalen Tag.
holen=("+refs/heads/$kanal:refs/remotes/origin/$kanal")
[ -z "$stand" ] || holen+=("+refs/heads/$stand:refs/remotes/origin/$stand")
git fetch --quiet --no-tags origin "${holen[@]}" \
  || fehler 2 "Branch $kanal${stand:+ bzw. $stand} nicht von origin abrufbar."
git fetch --quiet --no-tags origin "+refs/tags/$tag:refs/tags/$tag" 2> /dev/null \
  || fehler 2 "Tag $tag existiert auf origin nicht (oder ist nicht abrufbar)."
commit="$(git rev-parse --verify -q "refs/tags/$tag^{commit}")" \
  || fehler 2 "Tag $tag zeigt auf keinen Commit."
kopf="$(git rev-parse --verify -q "refs/remotes/origin/$kanal^{commit}")" \
  || fehler 2 "refs/remotes/origin/$kanal fehlt nach dem Abruf."

# Ein Branch gleichen Namens: `actions/checkout` mit `ref: <tag>` nähme ihn vor dem Tag, gebaut
# würde dann der Branch statt des geprüften Commits (Review R2 von LLH-2211). Genauer Vergleich,
# denn ls-remote vergleicht Muster nur am Ende (`probe/<tag>` träfe sonst mit).
heads="$(git ls-remote --heads origin "refs/heads/$tag")" \
  || fehler 2 "Branches von origin nicht abrufbar (git ls-remote)."
if awk -v r="refs/heads/$tag" '$2 == r { gefunden = 1 } END { exit !gefunden }' <<< "$heads"; then
  fehler 1 "Auf origin gibt es einen Branch refs/heads/$tag mit dem Namen des Tags. Ein Checkout mit diesem Namen nähme den Branch statt des Tags; signiert wird nichts, bis der Branch gelöscht ist (das Branch-Ruleset gegen refs/heads/v* verhindert ihn, docs/betrieb/environments.md)."
fi

if ! git merge-base --is-ancestor "$commit" "$kopf"; then
  fehler 1 "Tag $tag (Commit $commit) liegt nicht auf $kanal. Signiert wird nur ein Tag, den die Release-App auf seinem Kanal angelegt hat (ADR-0132); ein von Hand gesetzter oder fremder Tag wird nicht gebaut."
fi

bauen="$commit"
if [ -n "$stand" ]; then
  bauen="$(git rev-parse --verify -q "refs/remotes/origin/$stand^{commit}")" \
    || fehler 2 "refs/remotes/origin/$stand fehlt nach dem Abruf."
  git merge-base --is-ancestor "$bauen" "$kopf" \
    || fehler 1 "Stand $stand (Commit $bauen) liegt nicht auf $kanal, dem Kanal von $tag."
fi

printf 'commit=%s\nkanal=%s\n' "$bauen" "$kanal"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'commit=%s\nkanal=%s\n' "$bauen" "$kanal" >> "$GITHUB_OUTPUT"
fi
echo "Herkunft in Ordnung: $tag liegt auf $kanal${stand:+, gebaut wird der Stand $stand ($bauen)}." >&2
