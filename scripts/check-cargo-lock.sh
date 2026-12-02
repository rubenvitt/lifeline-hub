#!/usr/bin/env bash
# Cargo.lock passt zu den Manifesten (LLH-2213, Schritt 22 von check-all.sh, Bündel `schnell`).
#
# Release und Bau übersetzen mit `--locked` (scripts/build-release.sh, artefakte.yml, desktop.yml,
# e2e.yml): eine Cargo.lock, die nach einer Änderung an einem Cargo.toml nicht nachgezogen wurde,
# bräche dort erst nach dem Merge. Die Testschritte übersetzen bewusst ohne `--locked` (Kommentar
# an Schritt 17); diese Prüfung macht die Drift stattdessen an jedem PR in Sekunden rot.
# `cargo metadata --locked` löst den Abhängigkeitsgraphen auf, ohne zu bauen, und bricht, wenn er
# die Lock ändern müsste; er schreibt sie dabei nicht.
#
# Selbsttest ohne Netz: scripts/check-cargo-lock.test.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ausgabe="$(mktemp)"
trap 'rm -f "$ausgabe"' EXIT

rc=0
cargo metadata --locked --format-version 1 > /dev/null 2> "$ausgabe" || rc=$?
if [ "$rc" -eq 0 ]; then
  echo "==> OK: Cargo.lock passt zu den Cargo.toml des Workspace."
  exit 0
fi

sed 's/^/    | /' "$ausgabe" >&2
# Die Meldung von Cargo bei Drift oder fehlender Lock: „the lock file … needs to be updated but
# --locked was passed to prevent this“. Jeder andere Fehler (Manifest kaputt, Netz) bleibt rot,
# wird aber nicht als Drift gemeldet: die Abhilfe wäre eine andere.
if grep -q -- '--locked was passed' "$ausgabe"; then
  echo "FEHLER: Cargo.lock nicht nachgezogen — ein Cargo.toml wurde geändert, die Lock nicht." >&2
  echo "        Abhilfe: 'cargo metadata --format-version 1 > /dev/null' (oder 'cargo check')" >&2
  echo "        im Repo laufen lassen und die geänderte Cargo.lock mitcommitten." >&2
  echo "        Release und Bau übersetzen mit --locked und brächen sonst nach dem Merge." >&2
else
  echo "FEHLER: 'cargo metadata --locked' scheiterte (Exit $rc), Ausgabe oben." >&2
fi
exit 1
