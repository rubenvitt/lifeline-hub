#!/usr/bin/env bash
# LFH-658: Migrationsnummern gegen den AKTUELLEN Ziel-Branch prüfen.
#
#   scripts/check-migrationen.sh [--umnummerieren] [<basis>] [<kopf>]
#     <basis>  Ziel-Branch, gegen den geprüft wird   (Vorgabe: origin/alpha)
#     <kopf>   geprüfter Stand                        (Vorgabe: HEAD)
#   Exit 0 = in Ordnung · 1 = Verstoß · 2 = Aufruf- oder Umgebungsfehler
#
# `db::tests::migrationsnummern_sind_eindeutig` sieht nur den eigenen Stand; zwei PRs, die je
# für sich eine freie Nummer nehmen, machen `alpha` zusammen rot. Dieses Skript sieht beide.
#
# DIE REGELN (Begründung in migrations/AGENTS.md, „Backend — Migrationsvergabe"):
#   1. Unveränderlich: eine Migration, die es an der ABZWEIGUNG (merge-base) schon gab, wird
#      weder geändert noch umbenannt noch gelöscht. Maßstab ist die Abzweigung, nicht die
#      Basis: was die Basis seitdem neu hat, fehlt dem Branch nur.
#   2. Anhängen, nicht einschieben: jede neue Migration trägt eine Nummer GRÖSSER als jede
#      auf der BASIS — sqlx 0.9 spielt eine kleinere, fehlende Version still nach.
#   3. Die neuen Nummern eines Branches sind untereinander verschieden und vierstellig.
#   Ausnahme zu 1 (Reparatur, LLH-2030-Fenster): trägt die Abzweigung eine Nummer doppelt,
#   darf der Branch Dateien dieser Nummer hinter die Basis legen, solange genau eine unter
#   der alten Nummer bleibt. Mit doppelter Nummer startet kein Server (UNIQUE auf
#   _sqlx_migrations.version); welche bleibt, entscheidet der Mensch (die zuerst gemergte).
#
# Geprüft wird, was COMMITTET ist (Diff Abzweigung..Kopf), nicht der Arbeitsbaum. Der Kopf darf
# ein Stand sein, der nur als Objekte vorliegt (`pflichtnummern.yml`, LLH-2210b): ohne
# `--umnummerieren` liest das Skript ihn nur über `git ls-tree`/`git diff`, NUL-getrennt, damit
# ein Pfad mit Steuerzeichen nicht gequotet aus der Prüfung fällt (Selbsttest Fall 21 und 22).
#
# --umnummerieren (nur mit Kopf = HEAD): legt die neuen Migrationen in ihrer Reihenfolge auf
# die nächsten freien Nummern über der Basis und ersetzt in allen versionierten Dateien jeden
# Verweis auf den alten Dateinamen. Committet wird nicht; Bestands-Migrationen fasst es nie an.
set -euo pipefail

UMNUMMERIEREN=0
POSITIONAL=()
while [ $# -gt 0 ]; do
  case "$1" in
    --umnummerieren) UMNUMMERIEREN=1; shift ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    -*) echo "FEHLER: unbekannte Option '$1'." >&2; exit 2 ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done
BASIS="${POSITIONAL[0]:-origin/alpha}"
KOPF="${POSITIONAL[1]:-HEAD}"
[ "${#POSITIONAL[@]}" -le 2 ] || { echo "FEHLER: höchstens <basis> und <kopf>." >&2; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
# Ohne das kämen Pfade mit Nicht-ASCII-Bytes gequotet zurück (`"migrations/0117_gr\303\266…"`),
# endeten auf `.sql"` und fielen still aus jeder Prüfung.
git() { command git -c core.quotePath=false "$@"; }

commit_von() { # <ref> <rolle>
  git rev-parse --verify --quiet "$1^{commit}" || {
    echo "FEHLER: $2 '$1' ist kein Commit (fehlt ein 'git fetch'?)." >&2
    exit 2
  }
}
B="$(commit_von "$BASIS" Basis)"
K="$(commit_von "$KOPF" Kopf)"
M="$(git merge-base "$K" "$B")" || {
  echo "FEHLER: '$KOPF' und '$BASIS' haben keine gemeinsame Abzweigung." >&2
  exit 2
}

if [ "$UMNUMMERIEREN" = 1 ] && [ "$K" != "$(git rev-parse HEAD)" ]; then
  echo "FEHLER: --umnummerieren arbeitet im Arbeitsbaum und braucht Kopf = HEAD." >&2
  exit 2
fi

# Nummer einer Migrationsdatei (Pfad oder Name); leer, wenn das Präfix nicht vierstellig ist.
nummer() {
  local name="${1##*/}"
  local praefix="${name%%_*}"
  if [[ "$praefix" =~ ^[0-9]{4}$ ]] && [ "$praefix" != "$name" ]; then
    printf '%d\n' "$((10#$praefix))"
  fi
}

# Höchste Nummer auf der Basis.
max_basis=0
while IFS= read -r -d '' pfad; do
  case "$pfad" in *.sql) ;; *) continue ;; esac
  n="$(nummer "$pfad")"
  [ -n "$n" ] && [ "$n" -gt "$max_basis" ] && max_basis="$n"
done < <(git ls-tree -z --name-only "$B" migrations/)

# Wie oft jede Nummer in einem Stand vorkommt, als Zeilen „<nummer> <anzahl>“.
anzahl_je_nummer() { # <commit>
  local pfad
  git ls-tree -z --name-only "$1" migrations/ | while IFS= read -r -d '' pfad; do
    case "$pfad" in *.sql) nummer "$pfad" ;; esac
  done | sort -n | uniq -c | awk '{ print $2, $1 }'
}
anzahl_in() { # <tabelle> <nummer>
  awk -v n="$2" '$1 == n { print $2; f = 1 } END { if (!f) print 0 }' <<< "$1"
}
anzahl_abzweigung="$(anzahl_je_nummer "$M")"
anzahl_kopf="$(anzahl_je_nummer "$K")"

verstoesse=()
neue=()
aufgeloest=()
# --no-renames: eine Umbenennung erscheint als D (alt) + A (neu) — das D ist der Verstoß.
while IFS= read -r -d '' status && IFS= read -r -d '' pfad; do
  case "$pfad" in *.sql) ;; *) continue ;; esac
  case "$status" in
    A) neue+=("$pfad") ;;
    D)
      n="$(nummer "$pfad")"
      if [ -n "$n" ] && [ "$(anzahl_in "$anzahl_abzweigung" "$n")" -gt 1 ] &&
        [ "$(anzahl_in "$anzahl_kopf" "$n")" -eq 1 ]; then
        aufgeloest+=("$pfad")
      else
        verstoesse+=("bestehende Migration gelöscht oder umbenannt: $pfad")
      fi ;;
    *) verstoesse+=("bestehende Migration geändert: $pfad") ;;
  esac
done < <(git diff -z --no-renames --name-status "$M" "$K" -- migrations/)

bestand_verletzt=${#verstoesse[@]}

# Neue Dateien in Nummernfolge (bei gleicher Nummer nach Name) — dieselbe Reihenfolge, in der
# `--umnummerieren` sie ablegt.
sortierte_neue=()
if [ "${#neue[@]}" -gt 0 ]; then
  while IFS= read -r -d '' pfad; do sortierte_neue+=("$pfad"); done \
    < <(printf '%s\0' "${neue[@]}" | sort -z)
fi

gesehen=" "
for pfad in ${sortierte_neue[@]+"${sortierte_neue[@]}"}; do
  n="$(nummer "$pfad")"
  if [ -z "$n" ]; then
    verstoesse+=("keine vierstellige Nummer vor dem ersten '_': $pfad")
    continue
  fi
  if [ "$n" -le "$max_basis" ]; then
    verstoesse+=("$(printf '%s: Nummer %04d liegt nicht über %04d, der höchsten auf %s' \
      "$pfad" "$n" "$max_basis" "$BASIS")")
  fi
  case "$gesehen" in
    *" $n "*) verstoesse+=("$(printf 'Nummer %04d mehrfach im Branch: %s' "$n" \
      "$(for p in "${sortierte_neue[@]}"; do
          [ "$(nummer "$p")" = "$n" ] && printf '%s ' "$p"; done)")") ;;
  esac
  gesehen="$gesehen$n "
done

for pfad in ${aufgeloest[@]+"${aufgeloest[@]}"}; do
  echo "==> Doppelte Nummer aufgelöst: $pfad verlässt seine Nummer, eine bleibt (Reparatur)."
done

if [ "${#verstoesse[@]}" -eq 0 ]; then
  if [ "$UMNUMMERIEREN" = 1 ]; then
    echo "==> Nichts umzunummerieren: die neuen Migrationen liegen schon über $BASIS."
  else
    printf '==> OK: %d neue Migration(en), alle über %04d (%s).\n' \
      "${#sortierte_neue[@]}" "$max_basis" "$BASIS"
  fi
  exit 0
fi

# Vorschlag: die neuen Dateien in ihrer Reihenfolge auf max+1, max+2, …
vorschlag=()
naechste=$((max_basis + 1))
for pfad in ${sortierte_neue[@]+"${sortierte_neue[@]}"}; do
  name="${pfad##*/}"
  beschreibung="${name#*_}"
  [ "$beschreibung" = "$name" ] && beschreibung="$name"
  vorschlag+=("$pfad|migrations/$(printf '%04d' "$naechste")_$beschreibung")
  naechste=$((naechste + 1))
done

if [ "$UMNUMMERIEREN" = 0 ] || [ "$bestand_verletzt" -gt 0 ]; then
  echo "==> FEHLER: Migrationsnummern gegen $BASIS verletzt:" >&2
  for v in "${verstoesse[@]}"; do echo "    - $v" >&2; done
  if [ "$bestand_verletzt" -gt 0 ]; then
    echo "    Eine eingespielte Migration wird nie geändert — die Änderung gehört in eine" >&2
    echo "    NEUE Migration. Das lässt sich nicht wegnummerieren." >&2
  fi
  if [ "${#vorschlag[@]}" -gt 0 ]; then
    echo "    Nächste freie Nummern für die neuen Migrationen:" >&2
    for v in "${vorschlag[@]}"; do echo "      ${v%%|*}  ->  ${v#*|}" >&2; done
    if [ "$bestand_verletzt" -eq 0 ]; then
      echo "    Umlegen samt Verweisen: scripts/check-migrationen.sh --umnummerieren $BASIS" >&2
    fi
  fi
  exit 1
fi

# ── Umnummerieren ────────────────────────────────────────────────────────────────────
# Zwei Phasen, für Dateien wie für Verweise: erst alles auf einen Zwischennamen, dann auf
# das Ziel. Sonst träfe `0003_x -> 0004_x` die Datei `0004_y`, die selbst noch umzieht.
ersetze_ueberall() { # <alt> <neu> — ersetzt den Text in allen versionierten Dateien
  local datei
  # `|| true`: ohne Fundstelle endet git grep mit 1, und pipefail beendete das Skript.
  # `--` vor dem Pfad (CI-02, LLH-2210): die Namen kommen aus dem PR, und perl läse einen Namen
  # wie `-e;BEGIN{…}` sonst als Programm. Selbsttest Fall 20.
  { git grep -l -F -z -e "$1" -- . || true; } | while IFS= read -r -d '' datei; do
    ALT="$1" NEU="$2" perl -pi -e 's/\Q$ENV{ALT}\E/$ENV{NEU}/g' -- "$datei"
  done
}

i=0
for v in "${vorschlag[@]}"; do
  alt="${v%%|*}"
  zwischen="migrations/.lfh658-umzug-$i.sql"
  git mv "$alt" "$zwischen"
  ersetze_ueberall "${alt##*/}" "${zwischen##*/}"
  i=$((i + 1))
done
i=0
for v in "${vorschlag[@]}"; do
  alt="${v%%|*}"
  neu="${v#*|}"
  zwischen="migrations/.lfh658-umzug-$i.sql"
  git mv "$zwischen" "$neu"
  ersetze_ueberall "${zwischen##*/}" "${neu##*/}"
  if [ "$alt" = "$neu" ]; then
    echo "    bleibt  $neu"
  else
    echo "    $alt  ->  $neu"
  fi
  i=$((i + 1))
done

echo "==> Umnummeriert (nicht committet). Dateinamen-Verweise sind ersetzt; die alte Nummer"
echo "    kann noch in Bezeichnern stehen (etwa Testnamen wie migration_0117_…):"
for v in "${vorschlag[@]}"; do
  alt="${v%%|*}"
  n="$(nummer "$alt")"
  [ -n "$n" ] || continue
  git grep -n -E "migration_$(printf '%04d' "$n")_" -- . || true
done
