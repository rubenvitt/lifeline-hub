#!/usr/bin/env bash
# Abhängigkeiten gegen Advisory-Datenbanken prüfen (RUSTSEC, GHSA). Die committeten Lockfiles
# frieren verwundbare Versionen ein; ohne diesen Scan landete ein neues Advisory still im
# ausgelieferten Binary. Ein `cargo audit` im Root deckt alle Workspace-Crates ab, nicht aber
# Pfad-Crates ohne Quelle unter `vendor/` (scripts/AGENTS.md, „Karenzzeit für Crates und Actions“).
#
# Netzabhängig: ein neues Advisory macht den Schritt über Nacht rot — gewollt, und der Grund,
# warum er nicht im Release-Pfad (build-release.sh) hängt. Nicht-deterministisch heißt „über
# die Zeit", nicht „über die Maschine": für denselben Commit gibt das Gate überall dieselbe
# Antwort (Selbsttest: scripts/check-deps.test.sh).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# Node und pnpm aus `[tools]` in mise.toml (LFH-773). Der Audit läuft mit `-C` im
# Wegwerf-Verzeichnis, mise selbst aber hier im Repo — sonst fände es die mise.toml nicht.
PNPM="mise exec -- pnpm"

# Die npm-Pakete mit eigenem Lockfile, relativ zur Wurzel („." ist das Wurzelpaket mit
# semantic-release, `scripts/rueckmeldung/mail` der Mail-Worker aus LLH-2517). Dieselbe Liste
# wie in scripts/check-karenzzeit.sh (LLH-2213; der Selbsttest vergleicht beide Zeilen): bis
# dahin sah der Audit nur `frontend/`, und ein Fund im Release-Werkzeug oder in der Website
# blieb still.
PAKETE=(website frontend . scripts/rueckmeldung/mail)
DATEIEN=(package.json pnpm-lock.yaml pnpm-workspace.yaml)

anzeige() { # <paket> <datei> -> Pfad relativ zur Wurzel
  if [ "$1" = . ]; then printf '%s\n' "$2"; else printf '%s/%s\n' "$1" "$2"; fi
}

fehlend=()

echo "==> [1/2] Rust-Abhängigkeiten (cargo audit, RUSTSEC)"
if command -v cargo-audit >/dev/null 2>&1 || cargo audit --version >/dev/null 2>&1; then
  cargo audit
else
  fehlend+=("cargo-audit  →  cargo install cargo-audit")
  echo "    ÜBERSPRUNGEN: cargo-audit ist nicht installiert."
fi

echo "==> [2/2] npm-Abhängigkeiten (pnpm audit, GHSA): ${PAKETE[*]}"
# GEPRÜFT WIRD DAS LOCKFILE, NICHT DER INSTALLIERTE BAUM: zwei Arbeitsbäume desselben Commits
# gaben sonst verschiedene Antworten, und ein falsch-grünes Sicherheits-Gate ist schlechter als
# keines. `pnpm audit` liest heute zwar die *wanted lockfile*, aber nichts pinnt das (pnpm
# läuft als `latest`, die Hilfe spricht von „installed packages"). Deshalb strukturell: der
# Audit läuft je Paket in einem Wegwerf-Verzeichnis AUSSERHALB des Arbeitsbaums, das nur die
# committeten Manifest-Dateien enthält.

# Vorab für ALLE Pakete, bevor ein Audit läuft: fehlt eine Datei oder führt ein Lockfile fremde
# Importer, prüfte der Schritt eine Teilmenge und meldete für den Rest trotzdem „OK".
# pnpm-workspace.yaml MUSS mit: dort stehen die Overrides. Ohne sie liefe das Gate falsch
# ROT — und ein grundlos rotes Gate wird abgeschaltet.
vorab=0
for paket in "${PAKETE[@]}"; do
  for datei in "${DATEIEN[@]}"; do
    if [ ! -f "$ROOT/$paket/$datei" ]; then
      echo "FEHLER: $(anzeige "$paket" "$datei") fehlt — der Audit kann nicht hermetisch laufen." >&2
      echo "        (Lieber laut abbrechen als eine Teilmenge prüfen und OK melden.)" >&2
      vorab=1
    fi
  done
  lockfile="$ROOT/$paket/pnpm-lock.yaml"
  [ -f "$lockfile" ] || continue

  # SELBSTPRÜFUNG DER KOPIERLISTE: bekommt ein Paket echte Workspace-Pakete (Importer neben
  # „."), fehlten deren package.json, und der Audit wäre still unvollständig. Dann die Liste
  # erweitern, nicht diesen Riegel entfernen.
  fremde_importer="$(awk '
    /^importers:/ { drin = 1; next }
    drin && /^[^[:space:]]/ { drin = 0 }
    drin && /^  [^[:space:]]/ {
      zeile = $0
      sub(/^  /, "", zeile)
      sub(/:[[:space:]]*$/, "", zeile)
      if (zeile != ".") print zeile
    }
  ' "$lockfile")"
  if [ -n "$fremde_importer" ]; then
    echo "FEHLER: $(anzeige "$paket" pnpm-lock.yaml) führt Importer neben '.':" >&2
    printf '%s\n' "$fremde_importer" | sed 's/^/        - /' >&2
    echo "        Deren package.json werden nicht mitkopiert, der Audit-Baum wäre" >&2
    echo "        unvollständig. Kopierliste in scripts/check-deps.sh erweitern." >&2
    vorab=1
  fi
done
if [ "$vorab" -ne 0 ]; then
  exit 1
fi

AUDIT_DIR="$(mktemp -d)"
trap 'rm -rf "$AUDIT_DIR"' EXIT

# Jedes Paket wird geprüft, auch wenn ein früheres rot ist: sonst käme ein zweiter Fund erst im
# nächsten Lauf ans Licht.
# --audit-level=high bricht; moderate/low werden gemeldet, brechen aber nicht — sonst wäre
# das Gate durch Dev-Tooling-Rauschen dauerrot und würde abgeschaltet.
funde=()
for paket in "${PAKETE[@]}"; do
  lockfile="$(anzeige "$paket" pnpm-lock.yaml)"
  echo "    → $lockfile"
  kopie="$AUDIT_DIR/$(printf '%s' "$paket" | tr './' '_-')"
  mkdir -p "$kopie"
  for datei in "${DATEIEN[@]}"; do
    cp "$ROOT/$paket/$datei" "$kopie/$datei"
  done
  rc=0
  $PNPM -C "$kopie" audit --audit-level=high || rc=$?
  if [ "$rc" -ne 0 ]; then
    funde+=("$lockfile (Exit $rc)")
  fi
done

if [ ${#funde[@]} -gt 0 ]; then
  echo >&2
  echo "FEHLER: pnpm audit meldet Funde ab 'high' (oder scheiterte) in:" >&2
  for f in "${funde[@]}"; do echo "        - $f" >&2; done
  echo "        Abhilfe: das Paket heben oder einen Override mit Bereich und Zielversion in die" >&2
  echo "        pnpm-workspace.yaml dieses Pakets (scripts/AGENTS.md, „Advisories“)." >&2
  exit 1
fi

if [ ${#fehlend[@]} -gt 0 ]; then
  echo
  echo "WARNUNG: Dieser Scan lief UNVOLLSTÄNDIG — folgende Werkzeuge fehlen:" >&2
  for w in "${fehlend[@]}"; do echo "  - $w" >&2; done
  echo "         Das Gate meldet deshalb keinen Fund, hat aber auch nicht vollständig gesucht." >&2
  echo "         (Bewusst kein harter Fehler: sonst wäre check-all.sh auf jeder Maschine rot," >&2
  echo "          auf der das Werkzeug fehlt — und ein rotes Gate wird abgeschaltet.)" >&2
  exit 0
fi

echo "==> OK: keine bekannten Schwachstellen in den gepinnten Abhängigkeiten."
