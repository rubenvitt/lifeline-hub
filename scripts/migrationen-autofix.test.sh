#!/usr/bin/env bash
# Selbsttest für scripts/migrationen-autofix.sh (LFH-1014). Der Autofix pusht mit einem Token,
# das auf `alpha` Bypass-Rechte hat. Irrt er, überschreibt er fremde Commits oder schreibt auf
# einen Ziel-Branch; irrt er in die andere Richtung, bleibt jeder kollidierende PR rot.
#
# Gefahren gegen echte Repositories im Temp-Verzeichnis, mit einem Bare-Repo als `origin`:
# die Aussagen hängen am Push (Fast-Forward oder nicht), dort liegen die Fallen (Fall 4).
set -euo pipefail

SKRIPT_UNTER_TEST="$(cd "$(dirname "$0")" && pwd)/migrationen-autofix.sh"
PRUEFER="$(cd "$(dirname "$0")" && pwd)/check-migrationen.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0
TRAILER="Migrationsnummern-Autofix: LFH-1014"

# Ein Remote (bare) mit `alpha` und `feature` und ein Klon davon, wie ihn der Workflow hat.
# Ausgabe: Pfad des Klons; das Remote liegt daneben unter <name>.git.
repo_neu() {
  local quelle="$ARBEIT/$1-quelle" klon="$ARBEIT/$1"
  mkdir -p "$quelle/migrations"
  git -C "$quelle" init -q -b alpha
  einrichten "$quelle"
  echo "CREATE TABLE a (id INTEGER);" > "$quelle/migrations/0001_a.sql"
  echo "CREATE TABLE b (id INTEGER);" > "$quelle/migrations/0002_b.sql"
  git -C "$quelle" add -A
  git -C "$quelle" commit -q -m basis
  git -C "$quelle" branch feature
  git clone -q --bare "$quelle" "$ARBEIT/$1.git"
  git clone -q "$ARBEIT/$1.git" "$klon"
  einrichten "$klon"
  git -C "$klon" checkout -q alpha
  printf '%s\n' "$klon"
}

einrichten() {
  git -C "$1" config user.email test@example.invalid
  git -C "$1" config user.name Test
  git -C "$1" config commit.gpgsign false
}

# Legt im Klon auf <branch> eine Datei an, committet und pusht den Branch ins Remote.
datei() { # <klon> <branch> <pfad> [<inhalt>]
  local klon="$1" branch="$2" pfad="$3" inhalt="${4:--- inhalt $RANDOM$RANDOM}"
  local vorher
  vorher="$(git -C "$klon" rev-parse --abbrev-ref HEAD)"
  git -C "$klon" checkout -q -B "$branch" "origin/$branch"
  mkdir -p "$(dirname "$klon/$pfad")"
  printf '%s\n' "$inhalt" >> "$klon/$pfad"
  git -C "$klon" add -A
  git -C "$klon" commit -q -m "$pfad"
  git -C "$klon" push -q origin "$branch"
  git -C "$klon" checkout -q "$vorher"
}

# Ein Commit auf <branch>, der wie ein früherer Autofix aussieht.
autofix_commit() { # <klon> <branch> <nr>
  local klon="$1" branch="$2"
  git -C "$klon" checkout -q -B "$branch" "origin/$branch"
  echo "-- $3" >> "$klon/notiz.txt"
  git -C "$klon" add -A
  git -C "$klon" commit -q -m "fix(migrationen): früher $3" -m "$TRAILER"
  git -C "$klon" push -q origin "$branch"
  git -C "$klon" checkout -q alpha
}

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    fehler=$((fehler + 1))
  fi
}

enthaelt() { # <name> <datei> <text>
  if grep -qF -- "$3" "$2" 2> /dev/null; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — '$3' fehlt in $2:" >&2
    sed 's/^/         /' "$2" >&2 2> /dev/null || true
    sed 's/^/   out   /' "$ARBEIT/ausgabe" >&2
    fehler=$((fehler + 1))
  fi
}

remote_kopf() { git -C "$ARBEIT/$1.git" rev-parse "refs/heads/$2"; }

# Ruft den Autofix wie der Workflow: frisch geholt, Basis `origin/alpha`, Kopf als SHA.
lauf() { # <klon> <kopf-branch> <kopf-sha>
  local code=0
  git -C "$1" fetch -q origin
  ( cd "$1" && AUTOFIX_BERICHT="$ARBEIT/bericht.md" \
      "$SKRIPT_UNTER_TEST" origin/alpha "$2" "$3" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
  printf '%s\n' "$code"
}

echo "==> Migrationsnummern-Autofix-Selbsttest"

# 1 — Der Normalfall: auf alpha ist inzwischen dieselbe Nummer gemergt. Der Autofix legt die
# eigene Migration dahinter, zieht den Verweis mit und pusht als Fast-Forward.
r="$(repo_neu kollision)"
datei "$r" feature migrations/0003_eigen.sql "CREATE TABLE eigen (id INTEGER);"
datei "$r" feature src/db.rs 'const M: &str = include_str!("../migrations/0003_eigen.sql");
fn migration_0003_eigen() {}'
datei "$r" alpha migrations/0003_fremd.sql
vorher="$(remote_kopf kollision feature)"
rm -f "$ARBEIT/bericht.md"
pruefe "Kollision wird behoben (Exit 0)" 0 "$(lauf "$r" feature "$vorher")"
nachher="$(remote_kopf kollision feature)"
pruefe "Autofix-Commit sitzt direkt auf dem geprüften Kopf" "$vorher" \
  "$(git -C "$ARBEIT/kollision.git" rev-parse "$nachher^" 2> /dev/null || echo keiner)"
pruefe "Autofix-Commit trägt den Trailer" "LFH-1014" \
  "$(git -C "$ARBEIT/kollision.git" log -1 --format='%(trailers:key=Migrationsnummern-Autofix,valueonly)' "$nachher" | tr -d '\n')"
pruefe "Migration liegt auf 0004, mit ihrem Inhalt" "CREATE TABLE eigen (id INTEGER);" \
  "$(git -C "$ARBEIT/kollision.git" show "$nachher:migrations/0004_eigen.sql" 2> /dev/null || echo fehlt)"
pruefe "Verweis ist nachgezogen" 'const M: &str = include_str!("../migrations/0004_eigen.sql");' \
  "$(git -C "$ARBEIT/kollision.git" show "$nachher:src/db.rs" | head -1)"
code=0
git -C "$r" fetch -q origin
( cd "$r" && "$PRUEFER" origin/alpha "$nachher" ) > /dev/null 2>&1 || code=$?
pruefe "Folgeprüfung auf dem neuen Kopf grün" 0 "$code"
enthaelt "Bericht nennt die Umbenennung" "$ARBEIT/bericht.md" "0003_eigen.sql\` → \`0004_eigen.sql"
enthaelt "Bericht nennt den Bezeichner mit alter Nummer" "$ARBEIT/bericht.md" "migration_0003_eigen"
enthaelt "Bericht erinnert ans Pullen" "$ARBEIT/bericht.md" "git pull"
pruefe "Arbeitsbaum des Aufrufers unberührt" "alpha sauber" \
  "$(git -C "$r" rev-parse --abbrev-ref HEAD) $([ -z "$(git -C "$r" status --porcelain)" ] && echo sauber || echo schmutzig)"
pruefe "kein Arbeitsbaum bleibt zurück" 1 "$(git -C "$r" worktree list | wc -l | tr -d ' ')"

# 2 — Nichts zu tun: die eigene Migration liegt schon hinter alpha.
r="$(repo_neu nichts)"
datei "$r" feature migrations/0003_eigen.sql
vorher="$(remote_kopf nichts feature)"
pruefe "ohne Kollision Exit 5" 5 "$(lauf "$r" feature "$vorher")"
pruefe "ohne Kollision kein Push" "$vorher" "$(remote_kopf nichts feature)"

# 3 — Eine geänderte Bestands-Migration lässt sich nicht wegnummerieren.
r="$(repo_neu bestand)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" feature migrations/0002_b.sql "-- geändert"
datei "$r" alpha migrations/0003_fremd.sql
vorher="$(remote_kopf bestand feature)"
pruefe "geänderte Bestands-Migration Exit 1" 1 "$(lauf "$r" feature "$vorher")"
pruefe "geänderte Bestands-Migration kein Push" "$vorher" "$(remote_kopf bestand feature)"

# 4 — Die FALLE: zwischen Prüfung und Push kommt ein fremder Commit auf den Branch. Der Autofix
# darf ihn nicht überschreiben; der neue Commit wird von seinem eigenen Lauf bewertet.
r="$(repo_neu bewegt)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
geprueft="$(remote_kopf bewegt feature)"
datei "$r" feature src/neu.rs
fremd="$(remote_kopf bewegt feature)"
pruefe "bewegter Branch Exit 4" 4 "$(lauf "$r" feature "$geprueft")"
pruefe "bewegter Branch bleibt auf dem fremden Commit" "$fremd" "$(remote_kopf bewegt feature)"

# 4a — Zwischen Prüfung und Push wurde der Branch gelöscht (PR gemergt, Branch automatisch
# entfernt). Ein einfacher Push legte ihn neu an; der Autofix darf das nicht (LLH-1667).
r="$(repo_neu geloescht)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
geprueft="$(remote_kopf geloescht feature)"
git -C "$r" fetch -q origin
git -C "$ARBEIT/geloescht.git" update-ref -d refs/heads/feature
code=0
( cd "$r" && "$SKRIPT_UNTER_TEST" origin/alpha feature "$geprueft" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "gelöschter Branch Exit 4" 4 "$code"
pruefe "gelöschter Branch entsteht nicht neu" "" \
  "$(git -C "$ARBEIT/geloescht.git" rev-parse --verify --quiet refs/heads/feature || true)"
enthaelt "gelöschter Branch wird als gelöscht gemeldet" "$ARBEIT/ausgabe" "gibt es nicht mehr"

# 4b — Der Branch wurde per Force auf einen Vorfahren zurückgesetzt. Ein einfacher Push wäre
# hier ein Fast-Forward und brächte die entfernten Commits zurück (LLH-1667).
r="$(repo_neu zurueck)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" feature src/zweiter.rs
datei "$r" alpha migrations/0003_fremd.sql
geprueft="$(remote_kopf zurueck feature)"
vorfahr="$(git -C "$ARBEIT/zurueck.git" rev-parse "$geprueft^")"
git -C "$r" fetch -q origin
git -C "$ARBEIT/zurueck.git" update-ref refs/heads/feature "$vorfahr"
code=0
( cd "$r" && "$SKRIPT_UNTER_TEST" origin/alpha feature "$geprueft" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "zurückgesetzter Branch Exit 4" 4 "$code"
pruefe "zurückgesetzter Branch bleibt, wo er ist" "$vorfahr" "$(remote_kopf zurueck feature)"

# 5 — Nie auf einen Ziel-Branch, gleich was der Aufrufer übergibt.
for ziel in alpha beta main; do
  r="$(repo_neu "ziel-$ziel")"
  datei "$r" feature migrations/0003_eigen.sql
  datei "$r" alpha migrations/0003_fremd.sql
  vorher="$(remote_kopf "ziel-$ziel" alpha)"
  pruefe "Kopf-Branch '$ziel' Exit 3" 3 "$(lauf "$r" "$ziel" "$(remote_kopf "ziel-$ziel" feature)")"
  pruefe "Kopf-Branch '$ziel': alpha unverändert" "$vorher" "$(remote_kopf "ziel-$ziel" alpha)"
done

# 6 — Schleifenbremse: drei Autofix-Commits in Folge an der Spitze, dann setzt er aus.
r="$(repo_neu schleife)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
autofix_commit "$r" feature 1
autofix_commit "$r" feature 2
autofix_commit "$r" feature 3
vorher="$(remote_kopf schleife feature)"
pruefe "drei Autofixes in Folge Exit 3" 3 "$(lauf "$r" feature "$vorher")"
pruefe "drei Autofixes in Folge kein Push" "$vorher" "$(remote_kopf schleife feature)"

# 7 — Die Grenze darunter: zwei Autofixes in Folge halten ihn nicht auf.
r="$(repo_neu zwei)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
autofix_commit "$r" feature 1
autofix_commit "$r" feature 2
pruefe "zwei Autofixes in Folge: dritter läuft (Exit 0)" 0 \
  "$(lauf "$r" feature "$(remote_kopf zwei feature)")"

# 8 — Das Remote lehnt ab, obwohl der Branch noch steht (etwa 403, weil der falsche Token
# pushte; so geschehen an der Probe #409). Das ist kein bewegter Branch, sondern ein Fehler,
# und die Meldung darf nicht auf „bewegt" lenken.
r="$(repo_neu verweigert)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
printf '#!/bin/sh\necho "Zugriff verweigert" >&2\nexit 1\n' > "$ARBEIT/verweigert.git/hooks/pre-receive"
chmod +x "$ARBEIT/verweigert.git/hooks/pre-receive"
vorher="$(remote_kopf verweigert feature)"
pruefe "abgelehnter Push bei stehendem Branch Exit 2" 2 "$(lauf "$r" feature "$vorher")"
pruefe "abgelehnter Push: Branch unverändert" "$vorher" "$(remote_kopf verweigert feature)"
enthaelt "abgelehnter Push wird als Fehler gemeldet" "$ARBEIT/ausgabe" "Push fehlgeschlagen"

# 10 — Die zwei Hälften des Kanal-Laufs (LLH-2210): `--nur-vorbereiten` rechnet ohne Netz und
# ohne Token (das Remote ist währenddessen weg), `--nur-pushen` pusht genau diesen Commit.
haelfte() { # <klon> <option> <kopf-branch> <kopf-sha>
  local code=0
  ( cd "$1" && AUTOFIX_BERICHT="$ARBEIT/bericht.md" \
      "$SKRIPT_UNTER_TEST" "$2" origin/alpha "$3" "$4" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
  printf '%s\n' "$code"
}
r="$(repo_neu haelften)"
datei "$r" feature migrations/0003_eigen.sql "CREATE TABLE eigen (id INTEGER);"
datei "$r" alpha migrations/0003_fremd.sql
git -C "$r" fetch -q origin
vorher="$(remote_kopf haelften feature)"
rm -f "$ARBEIT/bericht.md"
mv "$ARBEIT/haelften.git" "$ARBEIT/haelften.git.weg"
pruefe "vorbereiten ohne Remote (Exit 0)" 0 "$(haelfte "$r" --nur-vorbereiten feature "$vorher")"
mv "$ARBEIT/haelften.git.weg" "$ARBEIT/haelften.git"
bereit="$(git -C "$r" rev-parse --verify --quiet refs/autofix/feature || echo keiner)"
pruefe "vorbereiten pusht nicht" "$vorher" "$(remote_kopf haelften feature)"
pruefe "vorbereiteter Commit sitzt direkt auf dem Kopf" "$vorher" \
  "$(git -C "$r" rev-parse "$bereit^" 2> /dev/null || echo keiner)"
pruefe "vorbereiteter Commit trägt 0004" "CREATE TABLE eigen (id INTEGER);" \
  "$(git -C "$r" show "$bereit:migrations/0004_eigen.sql" 2> /dev/null || echo fehlt)"
enthaelt "vorbereiten schreibt den Bericht" "$ARBEIT/bericht.md" "0003_eigen.sql\` → \`0004_eigen.sql"
pruefe "vorbereiten lässt keinen Arbeitsbaum zurück" 1 "$(git -C "$r" worktree list | wc -l | tr -d ' ')"
pruefe "pushen (Exit 0)" 0 "$(haelfte "$r" --nur-pushen feature "$vorher")"
pruefe "pushen schiebt genau den vorbereiteten Commit" "$bereit" "$(remote_kopf haelften feature)"
pruefe "pushen räumt den Ref ab" "" \
  "$(git -C "$r" rev-parse --verify --quiet refs/autofix/feature || true)"

# 11 — Pushen ohne Vorbereitung ist ein Aufruffehler, kein Push.
r="$(repo_neu ohne_vorbereitung)"
datei "$r" feature migrations/0003_eigen.sql
git -C "$r" fetch -q origin
vorher="$(remote_kopf ohne_vorbereitung feature)"
pruefe "pushen ohne Vorbereitung Exit 2" 2 "$(haelfte "$r" --nur-pushen feature "$vorher")"
pruefe "pushen ohne Vorbereitung: Branch unverändert" "$vorher" "$(remote_kopf ohne_vorbereitung feature)"

# 12 — Grenze 1 gilt auch in der Push-Hälfte, gleich was unter refs/autofix liegt.
r="$(repo_neu push_ziel)"
datei "$r" feature migrations/0003_eigen.sql
git -C "$r" fetch -q origin
git -C "$r" update-ref refs/autofix/alpha "$(remote_kopf push_ziel feature)"
vorher="$(remote_kopf push_ziel alpha)"
pruefe "pushen auf alpha Exit 3" 3 "$(haelfte "$r" --nur-pushen alpha "$vorher")"
pruefe "pushen auf alpha: alpha unverändert" "$vorher" "$(remote_kopf push_ziel alpha)"

# 13 — Grenze 2 in der Push-Hälfte: ein vorbereiteter Commit, der nicht direkt auf dem
# genannten Kopf sitzt, wird nicht gepusht (hier zwei Commits darüber).
r="$(repo_neu push_nicht_direkt)"
datei "$r" feature migrations/0003_eigen.sql
datei "$r" alpha migrations/0003_fremd.sql
git -C "$r" fetch -q origin
vorher="$(remote_kopf push_nicht_direkt feature)"
pruefe "vorbereiten für Grenze 2 (Exit 0)" 0 "$(haelfte "$r" --nur-vorbereiten feature "$vorher")"
vorfahr="$(git -C "$r" rev-parse "$vorher^")"
git -C "$ARBEIT/push_nicht_direkt.git" update-ref refs/heads/feature "$vorfahr"
pruefe "pushen über zwei Commits Exit 2" 2 "$(haelfte "$r" --nur-pushen feature "$vorfahr")"
pruefe "pushen über zwei Commits: Branch unverändert" "$vorfahr" "$(remote_kopf push_nicht_direkt feature)"

# 14 — Die Basis als voller Ref-Name, wie im Kanal-Lauf (LLH-2210b, Review B2): ein Tag
# `origin/alpha` auf dem alten Stand lenkt sie nicht um, und Commit und Bericht nennen `alpha`.
r="$(repo_neu voller_ref)"
alt="$(git -C "$r" rev-parse alpha)"
datei "$r" feature migrations/0003_eigen.sql "CREATE TABLE eigen (id INTEGER);"
datei "$r" alpha migrations/0003_fremd.sql
git -C "$r" fetch -q origin
git -C "$r" tag origin/alpha "$alt"
vorher="$(remote_kopf voller_ref feature)"
rm -f "$ARBEIT/bericht.md"
code=0
( cd "$r" && AUTOFIX_BERICHT="$ARBEIT/bericht.md" "$SKRIPT_UNTER_TEST" --nur-vorbereiten \
    refs/remotes/origin/alpha feature "$vorher" ) > "$ARBEIT/ausgabe" 2>&1 || code=$?
pruefe "voller Ref-Name: vorbereitet (Exit 0)" 0 "$code"
bereit="$(git -C "$r" rev-parse --verify --quiet refs/autofix/feature || echo keiner)"
pruefe "voller Ref-Name: gegen das echte alpha umnummeriert (0004), nicht gegen den Tag" \
  "CREATE TABLE eigen (id INTEGER);" \
  "$(git -C "$r" show "$bereit:migrations/0004_eigen.sql" 2> /dev/null || echo fehlt)"
pruefe "voller Ref-Name: Commit nennt alpha" "fix(migrationen): Nummern über alpha legen (LFH-1014)" \
  "$(git -C "$r" log -1 --format=%s "$bereit" 2> /dev/null || echo keiner)"
enthaelt "voller Ref-Name: Bericht nennt alpha" "$ARBEIT/bericht.md" 'Auf `alpha` ist inzwischen'

# 9 — Ein Kopf-SHA, den es nicht gibt, ist ein Aufruffehler.
r="$(repo_neu aufruf)"
pruefe "unbekannter Kopf Exit 2" 2 "$(lauf "$r" feature 0123456789abcdef0123456789abcdef01234567)"

echo
if [ "$fehler" -eq 0 ]; then
  echo "==> OK: Migrationsnummern-Autofix grün."
else
  echo "==> FEHLER: $fehler Zusicherung(en) verletzt." >&2
  exit 1
fi
