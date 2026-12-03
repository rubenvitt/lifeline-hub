#!/usr/bin/env bash
# LFH-1014: kollidierende Migrationsnummern eines PRs per Bot-Commit auf dem PR-Branch umlegen.
#
#   scripts/migrationen-autofix.sh [--nur-vorbereiten|--nur-pushen] <basis> <kopf-branch> <kopf-sha>
#     <basis>        Ziel-Branch, gegen den umnummeriert wird (z. B. origin/alpha)
#     <kopf-branch>  Branch des PRs im Remote, auf den gepusht wird
#     <kopf-sha>     der geprüfte Kopf-Commit; gepusht wird nur, solange der Branch dort steht
#     ohne Option        umnummerieren, committen und pushen
#     --nur-vorbereiten  umnummerieren und committen, ohne Netz: der Commit liegt danach unter
#                        refs/autofix/<kopf-branch>, der Bericht ist geschrieben
#     --nur-pushen       den vorbereiteten Commit pushen; liest nur Git-Objekte
#   Exit 0 = Autofix gepusht (--nur-vorbereiten: Commit liegt bereit) · 1 = nicht behebbar
#        (Bestandsmigration verletzt) · 2 = Aufruf- oder Umgebungsfehler · 3 = verweigert
#        (Ziel-Branch, Schleifenbremse) · 4 = Push abgewiesen, weil der Branch sich bewegt hat
#        oder gelöscht ist · 5 = nichts umzunummerieren
#   Umgebung: AUTOFIX_REMOTE  (Vorgabe origin)
#             AUTOFIX_BERICHT Datei für den PR-Kommentar (Markdown), nur nach Exit 0 geschrieben
#             AUTOFIX_PRUEFER Prüfskript (Vorgabe: check-migrationen.sh neben diesem Skript)
#
# WER PUSHT (LLH-2210): nur der Kanal-Lauf `migrationen-kanal.yml` nach einem Push auf einen
# Ziel-Branch, mit einem App-Token (ein Push mit `GITHUB_TOKEN` löste keine CI aus): dem der
# Prüf-App ohne Bypass (ADR-0131; bis LLH-2211 im Übergang dem der Release-App).
# Der PR-Lauf `migrationen.yml` repariert seit LLH-2210 nicht mehr, er zeigt nur das Ergebnis. Der
# Kanal-Lauf trennt die beiden Hälften: `--nur-vorbereiten` rechnet mit dem Inhalt des PRs in
# einem Schritt ohne Token, `--nur-pushen` bekommt das Token und fasst nur noch Git-Objekte an.
#
# DIE GRENZEN (Begründung: openspec/changes/archive/2026-10-03-lfh-1014-migrationsnummern-autofix/design.md):
#   1. Nie auf `alpha`, `beta`, `main` oder die Basis selbst. Das Token der Release-App hat auf
#      `alpha` Bypass-Rechte; diese Sperre ist die erste von zwei und gilt in jeder Hälfte.
#   2. Nur Fast-Forward auf GENAU den geprüften Kopf (`--force-with-lease` als Bedingung, der
#      Commit sitzt direkt auf <kopf-sha>). Hat jemand inzwischen gepusht, wurde der Branch
#      zurückgesetzt oder gelöscht, weist das Remote den Push ab; ein neuer Stand bekommt einen
#      eigenen Lauf. Das ist auch die zweite Sperre gegen einen Ziel-Branch.
#   3. Schleifenbremse: tragen die letzten drei Commits den Autofix-Trailer, setzt er aus.
#
# Gearbeitet wird in einem eigenen, losgelösten Arbeitsbaum; der des Aufrufers bleibt, wie er
# ist. PR-Code wird nie ausgeführt: umbenannt und Text ersetzt wird durch das Prüfskript, das
# Dateinamen aus dem PR nur als Daten weiterreicht (CI-02, `check-migrationen.test.sh` Fall 20).
set -euo pipefail

TRAILER_SCHLUESSEL="Migrationsnummern-Autofix"
TRAILER_WERT="LFH-1014"
SCHLEIFE_MAX=3

VORBEREITEN=1
PUSHEN=1
case "${1:-}" in
  --nur-vorbereiten) PUSHEN=0; shift ;;
  --nur-pushen) VORBEREITEN=0; shift ;;
esac
[ $# -eq 3 ] || { sed -n '2,19p' "$0" >&2; exit 2; }
BASIS="$1"
KOPF_BRANCH="$2"
KOPF_SHA="$3"
REMOTE="${AUTOFIX_REMOTE:-origin}"
PRUEFER="${AUTOFIX_PRUEFER:-$(cd "$(dirname "$0")" && pwd)/check-migrationen.sh}"
git() { command git -c core.quotePath=false "$@"; }

git rev-parse --verify --quiet "$BASIS^{commit}" > /dev/null || {
  echo "FEHLER: Basis '$BASIS' ist kein Commit (fehlt ein 'git fetch'?)." >&2; exit 2; }
K="$(git rev-parse --verify --quiet "$KOPF_SHA^{commit}")" || {
  echo "FEHLER: Kopf '$KOPF_SHA' ist kein Commit (fehlt ein 'git fetch'?)." >&2; exit 2; }
git check-ref-format --branch "$KOPF_BRANCH" > /dev/null 2>&1 || {
  echo "FEHLER: '$KOPF_BRANCH' ist kein gültiger Branch-Name." >&2; exit 2; }
if [ "$VORBEREITEN" = 1 ]; then
  [ -x "$PRUEFER" ] || { echo "FEHLER: Prüfskript '$PRUEFER' fehlt." >&2; exit 2; }
fi

basis_kurz="${BASIS#refs/remotes/}"
basis_kurz="${basis_kurz#"$REMOTE"/}"
case "$KOPF_BRANCH" in
  alpha|beta|main|"$basis_kurz")
    echo "VERWEIGERT: '$KOPF_BRANCH' ist ein Ziel-Branch; der Autofix schreibt nur auf PR-Branches." >&2
    exit 3 ;;
esac

# Der vorbereitete Commit, zwischen den beiden Hälften.
BEREIT="refs/autofix/$KOPF_BRANCH"
TMP="$(mktemp -d)"
aufraeumen() {
  [ -z "${WT:-}" ] || git worktree remove --force "$WT" > /dev/null 2>&1 || true
  # Nach dem Push (oder dem Versuch) braucht ihn niemand mehr.
  [ "$PUSHEN" = 0 ] || git update-ref -d "$BEREIT" > /dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap aufraeumen EXIT

vorbereiten() {
  local autofixe=0 wert code=0 zeile u
  while IFS= read -r wert; do
    [ -n "$wert" ] && autofixe=$((autofixe + 1))
  done < <(git log -"$SCHLEIFE_MAX" --first-parent \
    --format="%(trailers:key=$TRAILER_SCHLUESSEL,valueonly,separator=%x2C)" "$K")
  if [ "$autofixe" -ge "$SCHLEIFE_MAX" ]; then
    echo "VERWEIGERT: die letzten $SCHLEIFE_MAX Commits auf '$KOPF_BRANCH' sind schon Autofixes." >&2
    echo "    Die Kollision löst sich so offenbar nicht; bitte von Hand umnummerieren." >&2
    exit 3
  fi

  WT="$TMP/arbeitsbaum"
  git worktree add -q --detach "$WT" "$K"

  ( cd "$WT" && "$PRUEFER" --umnummerieren "$BASIS" ) > "$TMP/ausgabe" 2>&1 || code=$?
  # Die Ausgabe nennt Dateinamen aus dem PR; als Daten durchreichen, nie als Workflow-Befehl
  # (`::set-output` u. ä.) deuten lassen.
  halt="stop-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  echo "::stop-commands::$halt"
  cat "$TMP/ausgabe"
  echo "::$halt::"
  case "$code" in
    0) ;;
    1) echo "==> Nicht behebbar: der Verstoß lässt sich nicht wegnummerieren." >&2; exit 1 ;;
    *) echo "FEHLER: Prüfskript endete mit Exit $code." >&2; exit 2 ;;
  esac
  if [ -z "$(git -C "$WT" status --porcelain)" ]; then
    echo "==> Nichts umzunummerieren."
    exit 5
  fi

  # Umbenennungen aus der Ausgabe des Prüfskripts: „    migrations/alt  ->  migrations/neu".
  local umbenennungen=()
  while IFS= read -r zeile; do
    umbenennungen+=("$zeile")
  done < <(sed -n -E 's#^    migrations/([^ ]+)  ->  migrations/([^ ]+)$#\1|\2#p' "$TMP/ausgabe")
  # Restfundstellen der alten Nummer: alles nach dem Hinweis des Prüfskripts.
  sed -n '/kann noch in Bezeichnern stehen/,$p' "$TMP/ausgabe" | tail -n +2 > "$TMP/hinweise"

  {
    printf 'fix(migrationen): Nummern über %s legen (LFH-1014)\n\n' "$basis_kurz"
    printf 'Auf %s ist inzwischen eine Migration mit derselben oder einer höheren\n' "$basis_kurz"
    printf 'Nummer gemergt. Automatisch umgelegt von migrationen-kanal.yml:\n\n'
    for u in ${umbenennungen[@]+"${umbenennungen[@]}"}; do printf -- '- %s -> %s\n' "${u%%|*}" "${u#*|}"; done
    printf '\n%s: %s\n' "$TRAILER_SCHLUESSEL" "$TRAILER_WERT"
  } > "$TMP/nachricht"
  git -C "$WT" add -A
  git -C "$WT" commit -q -F "$TMP/nachricht"
  neu="$(git -C "$WT" rev-parse HEAD)"
  git update-ref "$BEREIT" "$neu"

  {
    printf '**Migrationsnummern automatisch umgelegt** (LFH-1014)\n\n'
    printf 'Auf `%s` ist inzwischen eine Migration mit derselben oder einer höheren Nummer gemergt. ' "$basis_kurz"
    printf 'Commit %s legt die neuen Migrationen dieses PRs dahinter:\n\n' "${neu:0:12}"
    for u in ${umbenennungen[@]+"${umbenennungen[@]}"}; do
      printf -- '- `%s` → `%s`\n' "${u%%|*}" "${u#*|}"
    done
    if [ -s "$TMP/hinweise" ]; then
      # Zaun länger als jede Backtick-Folge im Inhalt, sonst schlösse der PR-Text den Block.
      zaun="$(awk '{ while (match($0, /`+/)) { if (RLENGTH > n) n = RLENGTH; $0 = substr($0, RSTART + RLENGTH) } }
        END { n = (n < 3 ? 3 : n + 1); s = ""; for (i = 0; i < n; i++) s = s "`"; print s }' "$TMP/hinweise")"
      printf '\nDie alte Nummer steht noch in Bezeichnern (nicht ersetzt, bitte prüfen):\n\n%s\n' "$zaun"
      cat "$TMP/hinweise"
      printf '%s\n' "$zaun"
    fi
    printf '\nWer lokal auf diesem Branch weiterarbeitet: vor dem nächsten Push `git pull` '
    printf '(ein Merge genügt, die Umbenennung kollidiert nicht).\n'
  } > "$TMP/bericht"
  echo "==> Autofix vorbereitet: $KOPF_BRANCH ${K:0:12} -> ${neu:0:12} ($BEREIT)"
}

pushen() {
  local jetzt
  neu="$(git rev-parse --verify --quiet "$BEREIT^{commit}")" || {
    echo "FEHLER: unter $BEREIT liegt kein vorbereiteter Commit (erst --nur-vorbereiten)." >&2
    exit 2; }
  # Grenze 2 auch für einen Commit, den eine andere Hälfte gelegt hat: genau ein Commit direkt
  # auf dem geprüften Kopf.
  if [ "$(git rev-list --parents -n 1 "$neu")" != "$neu $K" ]; then
    echo "FEHLER: $BEREIT sitzt nicht als einzelner Commit auf ${K:0:12}; nichts gepusht." >&2
    exit 2
  fi

  # Nur ein Fast-Forward von GENAU <kopf-sha> wird angenommen (Grenze 2, LLH-1667). Der Lease
  # bindet den Push an den geprüften Kopf; der Commit sitzt direkt darauf, es bleibt ein
  # Fast-Forward. Ein einfacher Push prüfte nur gegen das, was gerade im Remote steht: ein
  # inzwischen gelöschter Branch (PR gemergt) entstünde neu, ein per Force auf einen Vorfahren
  # zurückgesetzter bekäme die entfernten Commits zurück.
  if ! git push -q --force-with-lease="refs/heads/$KOPF_BRANCH:$K" "$REMOTE" \
    "$neu:refs/heads/$KOPF_BRANCH"; then
    # Bewegt oder verweigert? Nur ein bewegter oder gelöschter Branch ist der erwartete Fall; ein
    # Push, der bei stehendem Branch scheitert (Rechte, falscher Token), ist ein Fehler und muss
    # so heißen. Ist auch der Blick ins Remote nicht möglich, lässt sich das nicht entscheiden.
    if jetzt="$(git ls-remote "$REMOTE" "refs/heads/$KOPF_BRANCH" | cut -f1)"; then
      if [ -z "$jetzt" ]; then
        echo "==> Push abgewiesen: '$KOPF_BRANCH' gibt es nicht mehr (PR gemergt oder Branch" >&2
        echo "    gelöscht). Der Autofix legt ihn nicht neu an." >&2
        exit 4
      fi
      if [ "$jetzt" != "$K" ]; then
        echo "==> Push abgewiesen: '$KOPF_BRANCH' steht nicht mehr auf ${K:0:12}. Der neue Stand wird" >&2
        echo "    von seinem eigenen Lauf bewertet." >&2
        exit 4
      fi
      echo "FEHLER: Push fehlgeschlagen, obwohl '$KOPF_BRANCH' noch auf ${K:0:12} steht" >&2
      echo "    (Rechte des Tokens? Ausgabe von git push oben)." >&2
      exit 2
    fi
    echo "FEHLER: Push fehlgeschlagen, und der Stand von '$KOPF_BRANCH' im Remote ist nicht" >&2
    echo "    lesbar (Netz, Rechte des Tokens? Ausgaben oben)." >&2
    exit 2
  fi
  echo "==> Autofix gepusht: $KOPF_BRANCH ${K:0:12} -> ${neu:0:12}"
}

# Als eigene Befehle, nie in einer Bedingung: `||` schaltete errexit im ganzen Körper ab.
if [ "$VORBEREITEN" = 1 ]; then vorbereiten; fi
if [ "$PUSHEN" = 1 ]; then pushen; fi
# Der Bericht kommt erst nach dem Push (ohne Option) bzw. mit dem bereitliegenden Commit
# (--nur-vorbereiten; der Aufrufer veröffentlicht ihn erst nach einem gelungenen Push).
if [ "$VORBEREITEN" = 1 ] && [ -n "${AUTOFIX_BERICHT:-}" ]; then
  cp "$TMP/bericht" "$AUTOFIX_BERICHT"
fi
