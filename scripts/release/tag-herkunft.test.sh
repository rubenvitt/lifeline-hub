#!/usr/bin/env bash
# Selbsttest für scripts/release/tag-herkunft.sh (LLH-2211, ADR-0132).
#
# Das Skript ist die letzte Prüfung vor jedem Signierschritt: ein Tag, den nicht die Release-App
# auf `alpha`, `beta` oder `main` gesetzt hat, darf nie signiert und veröffentlicht werden. Es irrt
# still: lässt es einen fremden Tag durch, landet fremder Code signiert beim stabilen Updater;
# weist es einen echten ab, fehlt die App eines Releases. Gefahren gegen ein Wegwerf-Repository
# (bare Remote mit `alpha`, `beta`, `main`, `fremd`) und einen Klon davon, ohne Netz.
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/tag-herkunft.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

[ -x "$SKRIPT_UNTER_TEST" ] || { echo "FEHLER: $SKRIPT_UNTER_TEST fehlt oder ist nicht ausführbar." >&2; exit 1; }

# Unabhängig von der Git-Konfiguration des Rechners (Signatur, Push-Aushandlung).
export GIT_CONFIG_COUNT=3
export GIT_CONFIG_KEY_0=commit.gpgsign GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_KEY_1=tag.gpgsign GIT_CONFIG_VALUE_1=false
export GIT_CONFIG_KEY_2=push.negotiate GIT_CONFIG_VALUE_2=false
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.invalid
unset GITHUB_OUTPUT

REMOTE="$ARBEIT/remote.git"
BAU="$ARBEIT/bau"
KLON="$ARBEIT/klon"
git init -q --bare -b alpha "$REMOTE"
git init -q -b alpha "$BAU"
git -C "$BAU" remote add origin "$REMOTE"
commit() { # <nachricht> → SHA
  git -C "$BAU" commit -q --allow-empty -m "$1"
  git -C "$BAU" rev-parse HEAD
}

# Geschichte: basis → stabil (main) → beta-stand (beta) → alpha-stand (alpha); fremd zweigt von
# basis ab. `main` ⊂ `beta` ⊂ `alpha`, wie nach dem Nachziehen.
BASIS="$(commit basis)"
STABIL="$(commit stabil)"
git -C "$BAU" branch main
BETA_STAND="$(commit beta-stand)"
git -C "$BAU" branch beta
ALPHA_STAND="$(commit alpha-stand)"
git -C "$BAU" switch -q -c fremd "$BASIS"
FREMD="$(commit fremd-stand)"
git -C "$BAU" switch -q alpha
git -C "$BAU" push -q origin alpha beta main fremd

# Tags wie semantic-release (leichtgewichtig) und einer annotiert; dazu Tags auf falschen Commits.
tag() { # <name> <commit> [annotiert]
  if [ "${3:-}" = annotiert ]; then
    git -C "$BAU" tag -a -m "$1" "$1" "$2"
  else
    git -C "$BAU" tag "$1" "$2"
  fi
  git -C "$BAU" push -q origin "refs/tags/$1"
}
tag v1.2.3-alpha.4 "$ALPHA_STAND"
tag v1.2.3-alpha.5 "$ALPHA_STAND" annotiert
tag v1.2.3-beta.1 "$BETA_STAND"
tag v1.2.3 "$STABIL"
tag v9.9.9-alpha.1 "$FREMD"
tag v9.9.9 "$ALPHA_STAND"
tag v9.9.8-beta.1 "$ALPHA_STAND"
tag v9.9.7-alpha.1 "$BASIS"

# Der Klon, in dem das Skript läuft: voller Klon wie `actions/checkout` mit `fetch-depth: 0`.
git clone -q "$REMOTE" "$KLON"

lauf() { # <argumente…>
  code=0
  (cd "$KLON" && "$SKRIPT_UNTER_TEST" "$@") > "$ARBEIT/aus" 2> "$ARBEIT/err" || code=$?
}
pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    sed 's/^/         /' "$ARBEIT/aus" "$ARBEIT/err" >&2
    fehler=$((fehler + 1))
  fi
}
meldet() { # <name> <text>
  if grep -qF -- "$2" "$ARBEIT/err"; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — '$2' fehlt in der Meldung:" >&2
    sed 's/^/         /' "$ARBEIT/err" >&2
    fehler=$((fehler + 1))
  fi
}

echo "==> tag-herkunft: echte Tags auf ihrem Kanal"
lauf v1.2.3-alpha.4
pruefe "Alpha-Tag auf alpha" 0 "$code"
pruefe "nennt den Commit des Tags" "commit=$ALPHA_STAND" "$(grep '^commit=' "$ARBEIT/aus")"
pruefe "nennt den Kanal" "kanal=alpha" "$(grep '^kanal=' "$ARBEIT/aus")"
lauf v1.2.3-alpha.5
pruefe "annotierter Alpha-Tag auf alpha" 0 "$code"
pruefe "annotiert: der Commit, nicht das Tag-Objekt" "commit=$ALPHA_STAND" "$(grep '^commit=' "$ARBEIT/aus")"
lauf v1.2.3-beta.1
pruefe "Beta-Tag auf beta" 0 "$code"
lauf v1.2.3
pruefe "stabiler Tag auf main" 0 "$code"
pruefe "stabil: Kanal main" "kanal=main" "$(grep '^kanal=' "$ARBEIT/aus")"
lauf v9.9.7-alpha.1
pruefe "Alpha-Tag auf einem älteren Commit von alpha" 0 "$code"

echo "==> tag-herkunft: fremde Herkunft"
lauf v9.9.9-alpha.1
pruefe "Tag auf einem fremden Branch ist rot" 1 "$code"
meldet "nennt Tag und Kanal" "v9.9.9-alpha.1"
pruefe "kein commit= bei Rot" "" "$(grep '^commit=' "$ARBEIT/aus" || true)"
lauf v9.9.9
pruefe "stabiler Tag auf einem Commit nur von alpha ist rot" 1 "$code"
meldet "nennt main als Kanal" "main"
lauf v9.9.8-beta.1
pruefe "Beta-Tag auf einem Commit nur von alpha ist rot" 1 "$code"

echo "==> tag-herkunft: Tag fehlt oder Name unzulässig"
lauf v7.7.7-alpha.1
pruefe "Tag fehlt" 2 "$code"
for name in 'v1.2.3 -alpha.4' 'v1..2.3' 'v1.2.3-rc.1' 'v1.2.3-alpha' 'origin/alpha' '-v1.2.3' 'v1.2.3-alpha.4^{tree}' ''; do
  lauf "$name"
  pruefe "Name '$name' ist unzulässig" 2 "$code"
done
lauf
pruefe "ohne Tag" 2 "$code"
lauf v1.2.3 v1.2.3-alpha.4
pruefe "zwei Tags" 2 "$code"

echo "==> tag-herkunft: Ref des Laufs (Handstart nur am Tag)"
lauf --ref refs/tags/v1.2.3-alpha.4 v1.2.3-alpha.4
pruefe "Ref ist der Tag" 0 "$code"
lauf --ref refs/heads/alpha v1.2.3-alpha.4
pruefe "Ref ist ein Branch" 2 "$code"
meldet "sagt, dass der Tag als Ref zu wählen ist" "Tag als Ref"
lauf --ref refs/tags/v1.2.3 v1.2.3-alpha.4
pruefe "Ref ist ein anderer Tag" 2 "$code"
lauf --ref '' v1.2.3-alpha.4
pruefe "Ref leer" 2 "$code"
# Handstart der Helfer-Workflows an einem Branch: dort ist der „Tag“ der Branch-Name.
lauf --ref refs/heads/alpha alpha
pruefe "Handstart am Branch alpha" 2 "$code"
meldet "Handstart am Branch: Meldung nennt den Tag als Ref" "Tag als Ref"

echo "==> tag-herkunft: der Remote entscheidet, nicht der Klon"
# Ein Tag, den es nur im Klon gibt (von Hand angelegt), zählt nicht.
git -C "$KLON" tag v8.8.8-alpha.1 "$ALPHA_STAND"
lauf v8.8.8-alpha.1
pruefe "Tag nur im Klon" 2 "$code"
# Ein im Klon umgesetzter Tag wird vom Remote überschrieben.
git -C "$KLON" tag -f v9.9.9-alpha.1 "$ALPHA_STAND" > /dev/null
lauf v9.9.9-alpha.1
pruefe "im Klon umgesetzter fremder Tag bleibt rot" 1 "$code"
# Ein Tag `origin/alpha` lenkt die Basis nicht um (Review B2 von LLH-2210b).
git -C "$KLON" tag origin/alpha "$FREMD"
git -C "$KLON" tag origin/main "$FREMD"
git -C "$KLON" update-ref refs/remotes/origin/alpha "$FREMD"
lauf v9.9.9-alpha.1
pruefe "Tag origin/alpha und verstellter Remote-Ref lenken nicht um" 1 "$code"
lauf v1.2.3-alpha.4
pruefe "echter Tag bleibt grün trotz verstelltem Remote-Ref" 0 "$code"

echo "==> tag-herkunft: Stand statt Tag (ios.yml, Vorab-Build)"
lauf --stand alpha v1.2.3-alpha.4
pruefe "Stand alpha zu einem Alpha-Tag" 0 "$code"
pruefe "Stand: Commit ist der Kopf von alpha" "commit=$ALPHA_STAND" "$(grep '^commit=' "$ARBEIT/aus")"
lauf --stand main v1.2.3-alpha.4
pruefe "Stand main liegt auf alpha" 0 "$code"
pruefe "Stand main: Commit ist der Kopf von main" "commit=$STABIL" "$(grep '^commit=' "$ARBEIT/aus")"
lauf --stand alpha v1.2.3
pruefe "Stand alpha zu einem stabilen Tag ist rot" 1 "$code"
for stand in fremd 'alpha ' "$ALPHA_STAND" 'refs/heads/alpha' 'alpha;id'; do
  lauf --stand "$stand" v1.2.3-alpha.4
  pruefe "Stand '$stand' ist unzulässig" 2 "$code"
done
lauf --stand alpha v9.9.9-alpha.1
pruefe "Stand hilft keinem fremden Tag" 1 "$code"

echo "==> tag-herkunft: Branch gleichen Namens auf origin"
# `actions/checkout` mit `ref: <tag>` nähme einen Branch gleichen Namens vor dem Tag: gebaut und
# signiert würde der Branch, geprüft der Tag. Das Skript weist den Tag dann ab, auch wenn der Tag
# selbst richtig liegt.
tag v1.2.4-alpha.1 "$ALPHA_STAND"
git -C "$BAU" push -q origin "$FREMD:refs/heads/v1.2.4-alpha.1"
lauf v1.2.4-alpha.1
pruefe "Branch gleichen Namens wie der Tag ist rot" 1 "$code"
meldet "nennt den Branch" "refs/heads/v1.2.4-alpha.1"
pruefe "kein commit= bei Branch gleichen Namens" "" "$(grep '^commit=' "$ARBEIT/aus" || true)"
lauf --ref refs/tags/v1.2.4-alpha.1 v1.2.4-alpha.1
pruefe "Branch gleichen Namens auch mit dem Tag als Ref rot" 1 "$code"
lauf --stand alpha v1.2.4-alpha.1
pruefe "Branch gleichen Namens auch mit Stand rot" 1 "$code"
# Gegenprobe: ein Branch, dessen Name nur auf den Tag endet, stört nicht.
git -C "$BAU" push -q origin "$FREMD:refs/heads/probe/v1.2.3-alpha.4"
lauf v1.2.3-alpha.4
pruefe "Branch probe/<tag> stört nicht" 0 "$code"
pruefe "Branch probe/<tag>: Commit des Tags" "commit=$ALPHA_STAND" "$(grep '^commit=' "$ARBEIT/aus")"

echo "==> tag-herkunft: GITHUB_OUTPUT"
: > "$ARBEIT/ausgabe"
code=0
(cd "$KLON" && GITHUB_OUTPUT="$ARBEIT/ausgabe" "$SKRIPT_UNTER_TEST" v1.2.3-beta.1) > /dev/null 2>&1 || code=$?
pruefe "mit GITHUB_OUTPUT grün" 0 "$code"
pruefe "commit und kanal stehen in GITHUB_OUTPUT" "commit=$BETA_STAND kanal=beta" "$(tr '\n' ' ' < "$ARBEIT/ausgabe" | sed 's/ $//')"

echo "==> tag-herkunft: flacher Klon"
git clone -q --depth 1 "file://$REMOTE" "$ARBEIT/flach" 2> /dev/null
code=0
(cd "$ARBEIT/flach" && "$SKRIPT_UNTER_TEST" v1.2.3-alpha.4) > "$ARBEIT/aus" 2> "$ARBEIT/err" || code=$?
pruefe "flacher Klon ist nicht prüfbar" 2 "$code"
meldet "nennt fetch-depth" "fetch-depth: 0"

if [ "$fehler" -gt 0 ]; then
  echo "==> FEHLER: $fehler Fall/Fälle im Selbsttest tag-herkunft." >&2
  exit 1
fi
echo "==> OK: Selbsttest tag-herkunft."
