#!/usr/bin/env bash
# Messlauf LLH-2754 (Wegwerf): baut die Integrationstests wie `RUST_TEIL=integration` und
# wiederholt dann nur die Linkphase (die Wurzeldateien der Testziele anfassen), bis ZEIT_SEK um ist.
set -euo pipefail
namen="$(cargo metadata --format-version 1 --no-deps)"
ziele=()
while read -r z; do ziele+=(--test "$z"); done < <(jq -r '.packages[] | select(.name != "lifeline-desktop") | .targets[] | select(.kind | index("test")) | .name' <<< "$namen" | sort -u)
mapfile -t dateien < <(jq -r '.packages[] | select(.name != "lifeline-desktop") | .targets[] | select(.kind | index("test")) | .src_path' <<< "$namen")
echo "${#dateien[@]} Testziele"
start=$SECONDS
i=0
while :; do
  i=$((i + 1))
  echo "$i" > /dev/shm/zyklus
  t=$SECONDS
  cargo test --workspace --exclude lifeline-desktop "${ziele[@]}" --no-run > /dev/null 2> "$RUNNER_TEMP/bau.log" || { tail -50 "$RUNNER_TEMP/bau.log"; exit 1; }
  echo "Zyklus $i: $((SECONDS - t)) s, $(df -BG --output=avail / | tail -1) frei"
  [ "$i" -eq 1 ] && start=$SECONDS
  [ $((SECONDS - start)) -lt "$ZEIT_SEK" ] || break
  find target/debug/deps -maxdepth 1 -type f -perm -u+x ! -name '*.*' -delete 2> /dev/null || true
  for d in target/debug/build/*/*/out/*-*; do
    h="${d%/out/*}"; h="${h##*/}"
    if [ -f "$d" ] && [ -x "$d" ]; then case "$d" in *-"$h") rm -f "$d" ;; esac; fi
  done
  touch "${dateien[@]}"
done
echo "$i Zyklen überlebt"
