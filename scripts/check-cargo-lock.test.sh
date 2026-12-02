#!/usr/bin/env bash
# Selbsttest für scripts/check-cargo-lock.sh (LLH-2213, Schritt 22 von check-all.sh). Der Wächter
# irrt in beide Richtungen still: lässt er eine nicht nachgezogene Cargo.lock durch, bricht erst der
# Release-Bau mit `--locked`; schlägt er grundlos an, wird er abgeschaltet.
#
# Hermetisch wie scripts/bauziel.test.sh: Wegwerf-Crates ohne Abhängigkeiten (Sekunden), ohne Netz
# (`CARGO_NET_OFFLINE`), echtes `cargo`, das Skript als Kopie unter `<crate>/scripts/`, damit es
# die Wegwerf-Crate als Wurzel nimmt.
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/check-cargo-lock.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

# Die Umgebung des Aufrufers darf das Ergebnis nicht färben.
unset CARGO_TARGET_DIR CARGO_BUILD_TARGET_DIR
export CARGO_NET_OFFLINE=true

if ! command -v cargo > /dev/null 2>&1; then
  echo "FEHLER: cargo fehlt im PATH; ohne cargo prüft dieser Test nichts." >&2
  exit 1
fi

if command -v shasum > /dev/null 2>&1; then
  hashe() { shasum -a 256 < "$1" | cut -c1-16; }
else
  hashe() { sha256sum < "$1" | cut -c1-16; }
fi

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    [ -f "$ARBEIT/aus" ] && sed 's/^/     | /' "$ARBEIT/aus" >&2
    fehler=$((fehler + 1))
  fi
}

ausgabe_hat() { # <text> -> ja|nein
  if grep -qF -- "$1" "$ARBEIT/aus" 2>/dev/null; then echo ja; else echo nein; fi
}

# Eine Wegwerf-Crate mit nachgezogener Cargo.lock und dem Skript unter Test.
crate_neu() { # <name> -> pfad
  local d="$ARBEIT/$1"
  mkdir -p "$d/src" "$d/scripts"
  printf '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n' > "$d/Cargo.toml"
  printf 'fn main() {}\n' > "$d/src/main.rs"
  (cd "$d" && cargo generate-lockfile --quiet)
  cp "$SKRIPT_UNTER_TEST" "$d/scripts/check-cargo-lock.sh"
  printf '%s\n' "$d"
}

lauf() { # <crate> -> Exit-Code; Ausgabe nach $ARBEIT/aus
  local rc=0
  "$1/scripts/check-cargo-lock.sh" > "$ARBEIT/aus" 2>&1 || rc=$?
  printf '%s\n' "$rc"
}

echo "==> Selbsttest check-cargo-lock.sh"

# 1 — Cargo.lock passt zu Cargo.toml: grün.
c="$(crate_neu gruen)"
pruefe "nachgezogene Cargo.lock → grün" 0 "$(lauf "$c")"

# 2 — Cargo.toml geändert, Cargo.lock nicht (wie ein Versionssprung ohne Lock): rot, mit dem
# Grund in der Meldung, und die Lock bleibt unberührt — der Wächter repariert nicht still.
c="$(crate_neu drift)"
vorher="$(hashe "$c/Cargo.lock")"
sed -i.bak 's/^version = "0.1.0"/version = "0.2.0"/' "$c/Cargo.toml" && rm -f "$c/Cargo.toml.bak"
pruefe "Cargo.toml geändert ohne Lock → rot" 1 "$(lauf "$c")"
pruefe "Drift: die Meldung nennt den Grund" ja "$(ausgabe_hat 'Cargo.lock nicht nachgezogen')"
pruefe "Drift: Cargo.lock bleibt unverändert" "$vorher" "$(hashe "$c/Cargo.lock")"

# 3 — Dieselbe Änderung mit nachgezogener Lock: wieder grün.
(cd "$c" && cargo generate-lockfile --quiet)
pruefe "Cargo.toml geändert mit Lock → grün" 0 "$(lauf "$c")"

# 4 — Ohne Cargo.lock: rot, und es entsteht keine (sonst wäre der nächste Lauf grün über einen
# Stand, den niemand committet hat).
c="$(crate_neu ohne_lock)"
rm "$c/Cargo.lock"
pruefe "fehlende Cargo.lock → rot" 1 "$(lauf "$c")"
pruefe "fehlende Cargo.lock: es entsteht keine" nein "$([ -e "$c/Cargo.lock" ] && echo ja || echo nein)"

# 5 — Ein anderer Fehler (kaputtes Manifest) bleibt rot, wird aber nicht als Lock-Drift gemeldet:
# die Meldung schickte sonst auf die falsche Spur.
c="$(crate_neu kaputt)"
printf '[package\n' >> "$c/Cargo.toml"
pruefe "kaputtes Cargo.toml → rot" 1 "$(lauf "$c")"
pruefe "kaputtes Cargo.toml: nicht als Lock-Drift gemeldet" nein "$(ausgabe_hat 'Cargo.lock nicht nachgezogen')"

echo
if [ "$fehler" -gt 0 ]; then
  echo "==> $fehler Fehler im Selbsttest von check-cargo-lock.sh." >&2
  exit 1
fi
echo "==> OK: check-cargo-lock.sh erkennt eine nicht nachgezogene Cargo.lock."
