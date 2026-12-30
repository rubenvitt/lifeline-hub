#!/usr/bin/env bash
# Sammel-Gate — die eine Durchsetzungsinstanz vor dem Merge (LFH-235). Die CI ruft dieses
# Skript unverändert auf; wer einen Schritt ergänzt, ergänzt ihn hier.
#
# Reihenfolge ist Absicht: erst die billigen, schnell scheiternden Prüfungen, dann die teuren
# Suiten. Ein roter Schritt hält die folgenden NICHT auf: jeder Schritt läuft, am Ende steht
# der Gesamtstatus je Schritt und EIN Exit-Code (Schrittläufer: lib/schritte.sh, LFH-386).
#
# Bewusst NICHT enthalten: `cargo clippy -D warnings` — der Bestand hat noch Warnungen, und
# ein rot geborenes Gate wird abgeschaltet statt befolgt.
#
# Schritt 7 (`pnpm e2e`, startet Backend und Vite selbst) läuft nur, wenn das Debug-Binary
# daliegt — dort, wo Cargo es hinlegt (lib/backend-binaer.sh) —, sonst laut übersprungen: die
# Suite kann es nicht selbst bauen. Im vollen Lauf baut
# Schritt 4 es ohnehin mit; der Guard schützt verkürzte Läufe und Einzelaufrufe. Schritt 7
# stellt außerdem `frontend/dist` bereit — den Service Worker für
# `e2e/lagekarte-offline-precache.spec.ts` gibt es nur im Prod-Bundle.
#
# Schritt 3, 4, 7 und 15 prüfen vorab, dass das Cargo-Build-Ziel diesem Checkout gehört
# (`.cargo/config.toml`, lib/bauziel.sh, LFH-520): In einem mit anderen Worktrees geteilten Ziel
# liefen Tests und Backend still gegen einen fremden Stand.
set -euo pipefail

# Bündel-Auswahl für die parallele CI. OHNE Argument läuft alles — der Weg vor dem Merge.
#   --nur schnell    rustfmt, Lint, Typ-Drift, Advisories und Karenzzeit,
#                    Selbsttests der Gate-Skripte,
#                    Migrationsnummern gegen origin/alpha,
#                    Werkzeugversionen aus mise.toml,
#                    OpenSpec bleibt eingefrorenes Archiv,
#                    Schreibweisen der Dateinamen, API-Routen englisch,
#                    Architekturdoku und ihre Entscheidungen,
#                    native Design-Tokens der Helfer-Apps,
#                    Cargo.lock nachgezogen (Sekunden bis ~1:30)
#   --nur rust       cargo test (Workspace, Hülle getrennt),
#                    Dev-Seed mit Feature dev-seeds          (~19 min)
#   --nur rust-tests nur Schritt 4 (cargo test), für die Anteile der CI: mit RUST_TEIL=bibliothek
#                    oder integration und RUST_ANTEIL=k/n fährt er jeden n-ten Test (LLH-2484);
#                    RUST_TEIL=rest mit `--nur rust-rest` den Rest (Binaries, Beispiele,
#                    Doku-Tests, Hülle) samt Schritt 19; `--nur dev-seeds` Schritt 15 auf
#                    eigenem Runner. Ausschnitte aus `rust`, zählen nicht mit.
#   --nur frontend   Vitest                                  (~16 min, shardbar)
#   --nur e2e        Playwright                              (~18 min, shardbar)
#   --nur binaer     nur das Server-Binary wie im Release, ohne Dev-Abhängigkeiten (LLH-2033),
#                    dazu der karten-service ebenso (LLH-2038); im PR der Pflicht-Check
#                    `Server-Binary`, parallel zu `schnell`; im vollen Lauf und auf alpha Teil
#                    von `rust`)
#   --nur ios        Swift-Kern der iOS-Hülle (`swift test`, LLH-1978); ohne Swift eine Lücke,
#                    mit IOS_SWIFT_PFLICHT=1 (CI) rot
#   --nur android    Kotlin-Kern der Android-Hülle (`gradlew -p android/kern test` und `-p android/helferkern test`, LLH-1989);
#                    ohne Java 17+ eine Lücke, mit ANDROID_KERN_PFLICHT=1 (CI) rot
#   --nur baut       nur kompilieren: Backend mit allen Zielen und Feature dev-seeds,
#                    Frontend-Typprüfung (schneller lokaler Test, ob ein Stand übersetzt;
#                    gehört nicht zum vollen Lauf, Schritt 3, 4, 15 bauen dasselbe mit Tests)
# Nach Bereichen statt nach Bündel (LFH-1115), wie die CI im PR:
#   --geaendert[=REF]  die Schnellprüfungen und nur die Suiten, die die Änderungen seit dem
#                      Abzweig von REF (Vorgabe origin/alpha) brauchen — Commits, Index,
#                      Arbeitsbaum und neue Dateien. Zuordnung: scripts/bereiche.sh.
#   --auswahl          nur anzeigen, welche Schritte liefen, nichts fahren
#   --ohne-e2e         die e2e-Suite (Schritt 7) aus jeder Auswahl nehmen. So fahren Agenten vor
#                      dem PR: `--geaendert --ohne-e2e` (LLH-1889; e2e läuft auf alpha oder im
#                      PR mit Label `voll`, scripts/AGENTS.md „Leichte PR-Prüfung“)
# Unabhängig vom Bündel:
#   --abbrechen      nach dem ersten roten Schritt keinen weiteren starten (Vorgabe:
#                    alle fahren und am Ende einmal rot melden)
# Geteilt wird über die Umgebung, nicht über weitere Flags:
#   VITEST_SHARD=1/3   PW_SHARD=2/4 (e2e nach gemessener Laufzeit, LFH-1117)
# Gleichzeitige Testdateien in Vitest (Vorgabe 1; die CI setzt mehr, LLH-1664):
#   VITEST_WORKERS=2
# Playwright-Projekte (Vorgabe: alle, so auch die CI; Firefox/WebKit fahren nur die Druck-Specs):
#   PW_PROJEKTE=chromium   PW_PROJEKTE=firefox,webkit
NUR="alle"
ABBRECHEN=0
GEAENDERT=""
AUSWAHL=0
OHNE_E2E=0
while [ $# -gt 0 ]; do
  case "$1" in
    --geaendert) GEAENDERT="origin/alpha"; shift ;;
    --geaendert=*)
      GEAENDERT="${1#--geaendert=}"
      [ -n "$GEAENDERT" ] || { echo "FEHLER: --geaendert= braucht einen Ref." >&2; exit 2; }
      shift
      ;;
    --auswahl) AUSWAHL=1; shift ;;
    --ohne-e2e) OHNE_E2E=1; shift ;;
    --nur)
      NUR="${2:-}"
      [ -n "$NUR" ] || { echo "FEHLER: --nur braucht ein Bündel." >&2; exit 2; }
      shift 2
      ;;
    --nur=*) NUR="${1#--nur=}"; shift ;;
    --abbrechen) ABBRECHEN=1; shift ;;
    -h|--help) sed -n '/^# Bündel-Auswahl/,/^#   PW_PROJEKTE/p' "$0"; exit 0 ;;
    *) echo "FEHLER: unbekanntes Argument '$1'." >&2; exit 2 ;;
  esac
done
if [ -n "$GEAENDERT" ] && [ "$NUR" != alle ]; then
  echo "FEHLER: --geaendert und --nur schließen sich aus." >&2
  exit 2
fi
VITEST_SHARD="${VITEST_SHARD:-}"
VITEST_WORKERS="${VITEST_WORKERS:-1}"
case "$VITEST_WORKERS" in
  '' | *[!0-9]* | 0) echo "FEHLER: VITEST_WORKERS muss eine Zahl ab 1 sein, nicht '$VITEST_WORKERS'." >&2; exit 2 ;;
esac
PW_SHARD="${PW_SHARD:-}"
PW_PROJEKTE="${PW_PROJEKTE:-}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=lib/dev-env.sh
. "$ROOT/scripts/lib/dev-env.sh"
# shellcheck source=lib/schritte.sh
. "$ROOT/scripts/lib/schritte.sh"
# shellcheck source=lib/backend-binaer.sh
. "$ROOT/scripts/lib/backend-binaer.sh"
# shellcheck source=lib/bauziel.sh
. "$ROOT/scripts/lib/bauziel.sh"

FE="$ROOT/frontend"
# Node und pnpm kommen aus `[tools]` in mise.toml (LFH-773) — dort steht auch, warum die
# Nachbarn der gepinnten Node-Version ausfallen. Hier steht bewusst KEINE Zahl.
PNPM="mise exec -- pnpm"
SCHRITTE=22

# ZEITZONE FESTNAGELN: ohne sie hängt das Ergebnis der Suite an der Zone des Rechners
# (`EtbFilterleiste` prüft einen UTC-Wire-String als Ortszeit mit festem Wert). Europe/Berlin
# ist die Zielumgebung, die Anzeigezone ist Ortszeit (anzeige/zeitEingabe.ts). Vitest legt die
# Zone auch allein fest und liest dafür `TZ_ERZWUNGEN` (`frontend/src/test/suitenZone.ts`,
# LLH-1433); ein alleinstehendes `pnpm e2e` läuft nicht durch diesen Wrapper.
export TZ="${TZ_ERZWUNGEN:-Europe/Berlin}"
echo "==> Zeitzone für den Lauf: $TZ"

geraeumt="$(dev_env_liste | tr '\n' ' ')"
if [ -n "${geraeumt// /}" ]; then
  echo "==> Dev-Variablen werden für die Testläufe geräumt: $geraeumt"
fi

# ── Die zweiundzwanzig Schritte, je als Funktion ──────────────────────────────────────────
# Funktionen, damit die CI sie auf mehreren Runnern einzeln ansprechen kann. Die Nummer in
# der Ausgabe ist die Position im GESAMTgate, nicht im laufenden Teilstück.

schritt_1() {
  echo "==> [1/$SCHRITTE] rustfmt-Baseline"
  "$ROOT/scripts/check-fmt.sh"
}

schritt_2() {
  echo "==> [2/$SCHRITTE] Frontend-Lint (oxlint, jede Warnung bricht)"
  $PNPM -C "$FE" lint
}

schritt_3() {
  echo "==> [3/$SCHRITTE] Typ-Drift Backend↔Frontend (enthält den Frontend-Typecheck)"
  # Baut und startet `openapi_spec_aktuell`, das seinen Pfad per CARGO_MANIFEST_DIR einkompiliert:
  # ein fremdes Testbinary prüfte die openapi.json des anderen Worktrees.
  bauziel_pruefen "$ROOT"
  "$ROOT/scripts/check-typ-codegen.sh"
  # Python-Beispiel des Maschinenzugangs gegen die Testvektoren (LLH-1652); ohne `cryptography`
  # laut übersprungen.
  "$ROOT/scripts/check-api-clients.sh"
}

schritt_4() {
  echo "==> [4/$SCHRITTE] Rust-Suite (Workspace, Desktop-Hülle getrennt)"
  # Getrennt, nicht `--workspace` in einem Zug: Cargo vereinigte sonst die Features von Server
  # und Hülle (LFH-721) — der Server würde mit einem Feature-Satz getestet, den sein Binary nie
  # hat (u. a. zwei rustls-Provider, woran `tls::tests::rcgen_pem_ist_per_rustls_ladbar` als
  # Stolperdraht absichtlich bricht). Jedes Produkt läuft mit seinem eigenen Feature-Satz.
  bauziel_pruefen "$ROOT"
  case "${RUST_TEIL:-}" in
    bibliothek | integration)
      rust_tests_anteil
      return
      ;;
    rest) rust_tests_rest ;;
    "")
      if [ -n "${GITHUB_ACTIONS:-}" ]; then
        rust_tests_in_teilen
      else
        ohne_dev_env cargo test --workspace --exclude lifeline-desktop
      fi
      ;;
    *)
      echo "FEHLER: RUST_TEIL='$RUST_TEIL' (erlaubt: bibliothek, integration, rest)." >&2
      return 1
      ;;
  esac
  ohne_dev_env cargo test -p lifeline-desktop
}

# Die Integrationstests des Workspace (ohne Hülle), als Namen der Testziele aus `cargo metadata`.
integrationstest_namen() {
  cargo metadata --format-version 1 --no-deps \
    | jq -r '.packages[] | select(.name != "lifeline-desktop") | .targets[]
      | select(.kind | index("test")) | .name' | sort -u
}

# CI-Anteile der Rust-Suite (LLH-2484, ADR-0160): Bis dahin lief Schritt 4 als EIN Job von gut
# 95 Minuten. Jetzt fährt jeder Anteil einen Teil (RUST_TEIL) zu einem Bruchteil (RUST_ANTEIL=k/n):
# `bibliothek` die Unit-Tests der Bibliotheken, `integration` die Integrationstests. Gebaut wird
# nur, was der Teil braucht. Verteilt wird nach Testnamen: alle Namen der Testprogramme sortiert,
# jeder n-te ab dem k-ten. Benachbarte Tests eines Moduls (oft gleich teuer, etwa die
# Migrationstests) landen so in verschiedenen Anteilen. Gefahren wird über `cargo test … --
# --exact <Namen>`, damit Arbeitsverzeichnis und Umgebung dieselben sind wie im ganzen Lauf; ein
# Testprogramm ohne Treffer startet nur kurz.
rust_tests_anteil() {
  local -a ws=(--workspace --exclude lifeline-desktop) ziele=() programme=() namen=() auswahl=()
  local k n i ziel
  if ! [[ "${RUST_ANTEIL:-}" =~ ^([0-9]+)/([0-9]+)$ ]] || [ "${BASH_REMATCH[1]}" -lt 1 ] \
    || [ "${BASH_REMATCH[1]}" -gt "${BASH_REMATCH[2]}" ]; then
    echo "FEHLER: RUST_ANTEIL='${RUST_ANTEIL:-}' (erwartet k/n mit 1 ≤ k ≤ n)." >&2
    return 1
  fi
  k="${BASH_REMATCH[1]}"
  n="${BASH_REMATCH[2]}"
  if [ "$RUST_TEIL" = bibliothek ]; then
    ziele=(--lib)
  else
    while read -r ziel; do ziele+=(--test "$ziel"); done < <(integrationstest_namen)
    [ "${#ziele[@]}" -gt 0 ] || { echo "FEHLER: keine Integrationstests gefunden (cargo metadata)." >&2; return 1; }
  fi
  # Erst in eine Datei: in einer Pipe ginge ein Baufehler unter, und der Anteil liefe mit den
  # Programmen, die bis dahin fertig waren.
  local bau
  bau="$(mktemp)"
  ohne_dev_env cargo test "${ws[@]}" "${ziele[@]}" --no-run \
    --message-format=json-render-diagnostics > "$bau" || { rm -f "$bau"; return 1; }
  mapfile -t programme < <(jq -r \
    'select(.reason == "compiler-artifact" and .profile.test and .executable != null) | .executable' "$bau")
  rm -f "$bau"
  [ "${#programme[@]}" -gt 0 ] || { echo "FEHLER: keine Testprogramme gebaut." >&2; return 1; }
  mapfile -t namen < <(for p in "${programme[@]}"; do
    "$p" --list --format terse | sed -n 's/: test$//p'
  done | LC_ALL=C sort -u)
  for ((i = k - 1; i < ${#namen[@]}; i += n)); do auswahl+=("${namen[i]}"); done
  echo "==> Rust-Anteil $RUST_TEIL $k/$n: ${#auswahl[@]} von ${#namen[@]} Tests aus ${#programme[@]} Testprogrammen"
  [ "${#auswahl[@]}" -gt 0 ] || return 0
  ohne_dev_env cargo test "${ws[@]}" "${ziele[@]}" -- --exact "${auswahl[@]}"
}

# Was die Anteile nicht fahren: Unit-Tests der Binaries und Beispiele, die Doku-Tests (die Hülle
# fährt Schritt 4 danach selbst).
rust_tests_rest() {
  local -a ws=(--workspace --exclude lifeline-desktop)
  ohne_dev_env cargo test "${ws[@]}" --bins --examples
  testprogramme_loeschen
  ohne_dev_env cargo test "${ws[@]}" --doc
}

# Nur in GitHub Actions: Bis LLH-2150 war jede Datei in `tests/` ein eigenes Testprogramm mit
# der ganzen Bibliothek, rund 300 zusammen gut 95 GB. Am 26.11. lief der Runner damit voll, am
# 27.11. starb er zweimal mitten im Linken („lost communication“). Seitdem sind es 42
# (Bündel, `src/AGENTS.md`); das Teilen bleibt als Reserve. In Teilen: erst Bibliothek, Binaries
# und Beispiele, dann Doku-Tests, dann die Integrationstests in RUST_TEST_TEILE Gruppen (Vorgabe
# 4); nach jedem Teil gehen dessen Testprogramme weg. Dieselbe Auswahl wie `cargo test
# --workspace --exclude lifeline-desktop`, mit derselben Feature-Vereinigung (immer
# `--workspace`). Lokal bleibt der eine Aufruf, ein erneutes `cargo test` linkte sonst neu.
rust_tests_in_teilen() {
  local -a ws=(--workspace --exclude lifeline-desktop) namen teil
  local anzahl groesse i n teile="${RUST_TEST_TEILE:-4}"
  # Bibliothek erst allein: Ihr Bau (bis 7 GB) und ihr Unit-Test-Bau (bis 11 GB) liefen sonst
  # gleichzeitig, auf 15 GB Speicher mit Auslagerung bis 5 GB (Stand-Log 29.11., LLH-2164).
  # Vorab baut `cargo test --no-run` sie, NICHT `cargo build --lib`: Nur ein Test-Bau schaltet
  # die Dev-Abhängigkeiten zu (Resolver 2), die die Features von tokio, matrix-sdk, ruma u. a.
  # erweitern. Ein `cargo build` legte deshalb eine zweite Bibliothek an, und der Test-Bau
  # übersetzte sie danach erneut, wieder parallel zum Unit-Test-Bau. So findet der zweite Aufruf
  # die Bibliothek fertig vor und baut nur noch die Unit-Tests.
  ohne_dev_env cargo test "${ws[@]}" --no-run --bins --examples
  ohne_dev_env cargo test "${ws[@]}" --lib --bins --examples
  testprogramme_loeschen
  ohne_dev_env cargo test "${ws[@]}" --doc
  mapfile -t namen < <(integrationstest_namen)
  anzahl="${#namen[@]}"
  [ "$anzahl" -gt 0 ] || { echo "FEHLER: keine Integrationstests gefunden (cargo metadata)." >&2; return 1; }
  groesse=$(((anzahl + teile - 1) / teile))
  for ((i = 0; i < anzahl; i += groesse)); do
    teil=()
    for n in "${namen[@]:i:groesse}"; do teil+=(--test "$n"); done
    echo "==> Integrationstests $((i + 1))–$((i + ${#teil[@]} / 2)) von $anzahl"
    ohne_dev_env cargo test "${ws[@]}" "${teil[@]}"
    testprogramme_loeschen
  done
}

# Ein Testprogramm heißt `<name>-<hash>`: im alten Ablageschema unter `debug/deps/`, im neuen
# (Cargo mit build-dir) unter `debug/build/<paket>/<hash>/out/`, dort mit demselben Hash wie sein
# Ordner. Nur solche Dateien gehen; Build-Skripte und ihre Ausgaben bleiben.
testprogramme_loeschen() {
  local ziel="${CARGO_TARGET_DIR:-$ROOT/target}/debug" datei hash
  find "$ziel/deps" -maxdepth 1 -type f -perm -u+x ! -name '*.*' -delete 2> /dev/null || true
  for datei in "$ziel"/build/*/*/out/*-*; do
    [ -f "$datei" ] && [ -x "$datei" ] || continue
    hash="${datei%/out/*}"
    hash="${hash##*/}"
    case "$datei" in *-"$hash") rm -f "$datei" ;; esac
  done
  echo "Testprogramme gelöscht: $(df -h / | tail -1)"
}

schritt_5() {
  echo "==> [5/$SCHRITTE] Frontend-Suite${VITEST_SHARD:+ (Anteil $VITEST_SHARD)}"
  # Nebenläufigkeit IMMER ausdrücklich, auch im Shard-Betrieb: Sharding verteilt Dateien über
  # Maschinen, die Worker-Zahl steuert die Nebenläufigkeit innerhalb eines Prozesses. Ohne
  # Vorgabe startete jeder Shard so viele Worker wie der Runner Kerne hat — die Kontention,
  # die als Flakiness auftrat. Vorgabe ist eine Datei zur Zeit (--no-file-parallelism); die CI
  # hebt mit VITEST_WORKERS an, gemessen an den Kernen ihres Runners (LLH-1664, Kopf von
  # .github/workflows/ci.yml).
  local parallel=(--no-file-parallelism)
  if [ "$VITEST_WORKERS" -gt 1 ]; then
    parallel=(--maxWorkers="$VITEST_WORKERS")
  fi
  local bericht=()
  if [ -n "${VITEST_SHARD:-}" ]; then
    # Im Shard-Betrieb zusätzlich ein Blob-Bericht, damit die Teilläufe zu EINEM Ergebnis
    # zusammengeführt werden können (`vitest run --merge-reports`). Ablage unter
    # `frontend/.vitest/blob/`.
    bericht=(--reporter=default --reporter=blob)
  fi
  $PNPM -C "$FE" exec vitest run "${parallel[@]}" "${bericht[@]}" ${VITEST_SHARD:+--shard="$VITEST_SHARD"}
}

schritt_6() {
  echo "==> [6/$SCHRITTE] Abhängigkeiten: Schwachstellen und Karenzzeit"
  # Beide Prüfungen laufen, auch wenn die erste rot ist: sonst käme ein Karenz-Verstoß neben
  # einem Advisory erst im nächsten Lauf ans Licht.
  local rc=0
  "$ROOT/scripts/check-deps.sh" || rc=$?
  # Kein Lockfile führt ein Paket, das jünger als die Karenzzeit ist (LLH-1884): Cloudflare baut
  # die Website mit dieser Regel, die PR-CI installiert sie aber nicht. Netzabhängig wie der
  # Advisory-Scan davor; ein Verstoß heilt mit der Zeit, der Lauf wird dann neu gestartet.
  "$ROOT/scripts/check-karenzzeit.sh" || rc=$?
  return "$rc"
}

# Stellt frontend/dist bereit — den Prod-Bundle für e2e/lagekarte-offline-precache.spec.ts
# (Service Worker und Precache-Manifest gibt es nur im Build). Ausgeliefert wird er vom
# e2e-Backend selbst (rust-embed liest `frontend/dist` im Debug-Build vom Dateisystem).
#
# Gebaut wird nur bei Bedarf, bewusst grob-konservativ: irgendeine Quelle neuer als sw.js →
# neu bauen. Lieber einmal zu oft bauen als eine gebrochene Precache-Konfiguration übersehen.
# In der CI baut jeder e2e-Shard (welcher den Spec fährt, steht vorher nicht fest); ein
# dist-Artefakt zwischen den Jobs wäre ein Schritt, den nur die CI kennt.
prod_bundle_bereitstellen() {
  local sw="$FE/dist/sw.js" grund="" neuer
  if [ ! -f "$sw" ]; then
    grund="fehlt"
  else
    # Kein `-quit`/`head` (Portabilität bzw. SIGPIPE unter pipefail): die Liste wird ganz
    # gelesen und nur auf „leer oder nicht" geprüft. Fehlende Pfade sind unschädlich, die
    # Liste darf vorauseilend vollständig sein.
    neuer="$(find "$FE/src" "$FE/public" "$FE/index.html" "$FE/vite.config.ts" \
      "$FE/tsconfig.json" "$FE/tsconfig.node.json" "$FE/package.json" "$FE/pnpm-lock.yaml" \
      -newer "$sw" 2>/dev/null || true)"
    [ -z "$neuer" ] || grund="älter als die Quellen"
  fi
  if [ -z "$grund" ]; then
    echo "    Prod-Bundle aktuell — kein Neubau (Offline-Precache-Nachweis, LFH-356)."
    return 0
  fi
  echo "    Prod-Bundle $grund → 'pnpm run build' (für den Offline-Precache-Nachweis, LFH-356)"
  # `run build` ausgeschrieben: `pnpm build` hinge daran, dass pnpm keinen eigenen
  # Unterbefehl dieses Namens hat.
  $PNPM -C "$FE" run build
}

# Sind die Browser der gewählten Playwright-Projekte installiert? Ohne diese Prüfung scheiterte
# JEDER Fall eines fehlenden Browsers einzeln an „Executable doesn't exist" — eine Wand roter
# Tests, die nach kaputtem Frontend aussieht. Lieber vorher laut und mit der Anweisung abbrechen.
# Fehlende Browser werden NICHT still übersprungen: dann gäbe das Gate je Maschine eine andere
# Antwort (LFH-729, design.md D2). Projektname = Browsername (`frontend/playwright.config.ts`).
pw_browser_pruefen() {
  local projekte="${PW_PROJEKTE:-chromium,firefox,webkit}" fehlend
  fehlend="$(PW_PRUEF_PROJEKTE="$projekte" $PNPM -C "$FE" exec node --input-type=module -e "
    import * as pw from '@playwright/test';
    import { existsSync } from 'node:fs';
    import { pathToFileURL } from 'node:url';
    // Das Ersatz-Chromium der Cloud-Sitzung zählt wie in der Config (LLH-1439, e2e/lauf-kern.ts).
    const { fallbackChromiumPath } = await import(pathToFileURL('e2e/lauf-kern.ts').href);
    const fehlt = [];
    for (const name of process.env.PW_PRUEF_PROJEKTE.split(',')) {
      if (!['chromium', 'firefox', 'webkit'].includes(name)) {
        console.error('Unbekanntes Playwright-Projekt in PW_PROJEKTE: ' + name);
        process.exit(2);
      }
      if (name === 'chromium' && fallbackChromiumPath()) continue;
      if (!existsSync(pw[name].executablePath())) fehlt.push(name);
    }
    console.log(fehlt.join(' '));
  ")"
  if [ -n "$fehlend" ]; then
    echo "FEHLER: Playwright-Browser fehlen: $fehlend" >&2
    echo "        Installieren: mise exec -- pnpm -C frontend exec playwright install $fehlend" >&2
    echo "        Oder eine Teilmenge prüfen, z. B. PW_PROJEKTE=chromium (die CI fährt alle)." >&2
    return 1
  fi
}

schritt_7() {
  echo "==> [7/$SCHRITTE] e2e-Suite (Playwright, LFH-309)${PW_SHARD:+ (Anteil $PW_SHARD)}${PW_PROJEKTE:+ (Projekte $PW_PROJEKTE)}"
  # Pfad und Bereitschaft des Binarys: lib/backend-binaer.sh (LFH-518). Cargo baut nicht
  # zwingend nach ./target (CARGO_TARGET_DIR, build.target-dir), deshalb wird Cargo gefragt;
  # PW_BINAER übersteuert (ein e2e-Shard der CI lädt das Binary als Artefakt). Der Präfix `PW_`
  # ist Absicht — `LIFELINE_`/`KS_`/`AWS_` räumt lib/dev-env.sh als Dev-Variablen weg.
  local binaer
  # Ein vorgegebenes Binary (PW_BINAER, CI-Shard ohne Cargo) hat kein Build-Ziel zu prüfen.
  if [ -z "${PW_BINAER:-}" ]; then
    bauziel_pruefen "$ROOT"
    # Mit --geaendert ohne Rust-Suite baut Schritt 4 das Binary nicht mit; ein liegengebliebenes
    # von einem älteren Stand prüfte das Frontend gegen ein fremdes Backend. Wie der CI-Job
    # `e2e-Binary`, nur dieses Binary.
    if [ "${BINAER_BAUEN:-0}" = 1 ]; then
      ohne_dev_env cargo build --bin lifeline-hub
    fi
  fi
  binaer="$(backend_binaer_pfad "$ROOT")"
  # Fehlt es ungefragt, meldet der Schritt „übersprungen" (Gesamtstatus „OK mit Lücke"), nie
  # grün; fehlt es trotz PW_BINAER oder ohne Ausführbar-Bit, ist er rot.
  backend_binaer_pruefen "$binaer"
  echo "    Backend-Binary: $binaer"
  # Die Suite startet Backend und Vite selbst auf freien Ports (auch je Shard); ein laufender
  # Dev-Stack stört nicht. Die Env-Hygiene macht die Playwright-Config selbst, damit `pnpm e2e`
  # auch ohne diesen Wrapper sauber läuft. Der Prod-Bundle wird erst hier gebaut: ohne Binary
  # liefe keine Suite.
  pw_browser_pruefen
  prod_bundle_bereitstellen
  local projekt_args=() projekte=() projekt
  if [ -n "$PW_PROJEKTE" ]; then
    IFS=',' read -ra projekte <<< "$PW_PROJEKTE"
    for projekt in "${projekte[@]}"; do projekt_args+=("--project=$projekt"); done
  fi
  # Ein Anteil (`PW_SHARD=k/n`, CI) fährt die Tests, die `scripts/e2e-anteile.mjs` ihm nach
  # gemessener Laufzeit zuteilt, je TEST statt je Datei (LFH-1117, LLH-2484): erst alle Tests
  # nennen lassen, dann die Testliste des Anteils schreiben, dann `--test-list`. Nicht `--shard`:
  # das schnitte nach Testzahl und ließe jede Datei ganz.
  local liste_args=() liste_dir
  if [ -n "${PW_SHARD:-}" ]; then
    liste_dir="$(mktemp -d)"
    PW_BINAER="$binaer" PW_SHARD="$PW_SHARD" PLAYWRIGHT_JSON_OUTPUT_FILE="$liste_dir/tests.json" \
      $PNPM -C "$FE" exec playwright test --list --reporter=json \
      ${projekt_args[@]+"${projekt_args[@]}"} > /dev/null
    $PNPM -C "$FE" exec node "$ROOT/scripts/e2e-anteile.mjs" liste --aus "$liste_dir/tests.json" \
      --laufzeiten "$FE/e2e/laufzeiten.json" --anteil "$PW_SHARD" --nach "$liste_dir/anteil.txt"
    liste_args=(--test-list "$liste_dir/anteil.txt")
  fi
  # Den ermittelten Pfad weitergeben: die Suite nimmt genau das Binary, das hier geprüft wurde,
  # statt Cargo ein zweites Mal (unter `mise exec`, womöglich mit anderer Umgebung) zu fragen.
  # `PW_SHARD` benennt in der Config den Bericht des Anteils.
  # `${a[@]+…}`: ein leeres Array unter `set -u` bricht in Bash 3.2 (macOS) sonst ab.
  PW_BINAER="$binaer" PW_SHARD="$PW_SHARD" $PNPM -C "$FE" exec playwright test \
    ${projekt_args[@]+"${projekt_args[@]}"} ${liste_args[@]+"${liste_args[@]}"}
}

schritt_8() {
  echo "==> [8/$SCHRITTE] Release-Werkzeug: Ruhefenster, KI-Notizen, Desktop-Manifest und -Kanäle, Kanal-Nachzug, Beta-Vorspann, Tag-Herkunft, Abbild-Tags, PR-Kommentare, Drittanbieter-Quellen, Rückmeldung, iOS-Version, XcodeGen, nasm, TestFlight-Verteilung, Bildablage, Android-Version, -Werkzeuge, -APK, -Ablage und -Kanäle, Pull-Agent (Selbsttests)"
  # Im `schnell`-Bündel: prüft nicht das Release, sondern die Entscheidung, ob ein Lauf
  # releasen darf — die ist in beide Richtungen still.
  "$ROOT/scripts/release-ruhefenster.test.sh"
  # Dasselbe Werkzeug für die Release-Notizen: ein Fehlschlag fällt auf die konventionellen
  # Notizen zurück, CHANGELOG und GitHub-Release tragen denselben Text. Braucht nur Node.
  mise exec -- node --test "$ROOT/scripts/release/ki-notizen.test.mjs"
  # Das Update-Manifest der Desktop-Hülle (LFH-721): ein falscher Eintrag lässt jede installierte
  # Hülle ins Leere laden oder bietet ein Update an, das keins ist — beides still.
  mise exec -- node --test "$ROOT/scripts/release/desktop-manifest.test.mjs"
  # Die Vorabkanäle der Hülle (LLH-1280, LLH-1545): nur vorwärts, nur vollständig, jeder Kanal
  # nur seine eigenen — ein Rückschritt, eine fehlende Plattform oder eine Beta im Alpha-Kanal
  # bliebe an jeder Vorab-Hülle still hängen.
  mise exec -- node --test "$ROOT/scripts/release/desktop-kanal.test.mjs"
  # Die Update-Kanäle der Android-App (LLH-1989): dieselben Regeln wie die Desktop-Kanäle, dazu
  # die feste APK, die nur der eigene Kanal ersetzt — ein Fehler bliebe an jeder App still hängen
  # oder legte unter den Alpha-QR-Code eine stabile App.
  mise exec -- node --test "$ROOT/scripts/release/android-kanal.test.mjs"
  # Das Nachziehen eines Alpha-Tags nach `beta` (LLH-1545): ein still aufgelöster Konflikt oder
  # eine Alpha-Version auf `beta` fiele erst beim nächsten Beta-Release auf. Ohne Netz.
  "$ROOT/scripts/release/kanal-nachziehen.test.sh"
  # Der Vorspann einer Beta im Release-Text (LLH-1551) samt Release-Vorlage: eine Vorlage, die
  # nicht übersetzt, bräche das Release nach dem Tag ab. Ohne Netz.
  mise exec -- node --test "$ROOT/scripts/release/beta-vorspann.test.mjs"
  # Die Tag-Herkunft vor jedem Signierschritt (LLH-2211, ADR-0132): ließe sie einen fremden oder
  # von Hand gesetzten Tag durch, käme fremder Code signiert zum Updater — still. Ohne Netz.
  "$ROOT/scripts/release/tag-herkunft.test.sh"
  # Die gleitenden Abbild-Tags `:latest`, `:alpha`, `:beta` (LLH-1545): nur vorwärts — ein
  # nachgeholter älterer Lauf drehte sonst still zurück, was `docker pull …:beta` liefert.
  mise exec -- node --test "$ROOT/scripts/release/abbild-kanal.test.mjs"
  # Die PR-Kommentare nach der Freigabe (LFH-1054): ab welchem Release gerechnet wird und dass
  # kein PR zweimal kommentiert wird — beides fiele erst an echten PRs auf.
  mise exec -- node --test "$ROOT/scripts/release/pr-kommentare.test.mjs"
  # Rückmeldungen aus GitHub-Issues nach Zunder (LLH-1549): ein falsch gelesenes Formular oder
  # ein `type` an das Eingangsprojekt fiele erst an der ersten echten Tester-Meldung auf.
  mise exec -- node --test "$ROOT/scripts/rueckmeldung/einwurf.test.mjs"
  # Rückmelde-Mails nach Zunder (LLH-2517): ein falscher Titel, eine zweite Aufgabe je Antwort im
  # Faden oder eine verlorene Weiterleitung fiele erst an echter Post auf. Ohne Netz und ohne
  # postal-mime (die Tests reichen zerlegte Mails herein).
  mise exec -- node --test "$ROOT/scripts/rueckmeldung/mail/einwurf-mail.test.mjs" \
    "$ROOT/scripts/rueckmeldung/mail/handler.test.mjs"
  # Hinweis und Quelltext der LGPL-Bibliotheken (LFH-1000): fehlt die Quelle am Release, ist die
  # Weitergabe des Binarys nicht mehr lizenzgerecht — und niemand merkt es. Ohne Netz.
  "$ROOT/scripts/release/drittanbieter-quellen.test.sh"
  # Assets eines veröffentlichten Release (LLH-2214, ADR-0133): ein Nachbau ersetzte sonst eine
  # Datei, die Betreiber schon geladen und geprüft haben, und ein Re-run am Entwurf bräche.
  # `gh`-Attrappe, ohne Netz.
  "$ROOT/scripts/release/assets-ablegen.test.sh"
  # Die Version der iOS-App aus [workspace.package] (LLH-1978): ein Vorab-Suffix in der
  # Marketing-Version oder eine nicht steigende Build-Nummer lehnt erst Apple beim Upload ab.
  "$ROOT/scripts/ios/version.test.sh"
  # Die gepinnte XcodeGen-Version (LLH-1978): ein Zip mit falscher Prüfsumme darf nie ins Projekt
  # der App gelangen. Ohne Netz.
  "$ROOT/scripts/ios/xcodegen-installieren.test.sh"
  # Das gepinnte nasm des macOS-Bauschritts (LLH-2212): ein Archiv mit falscher Prüfsumme darf nie
  # gebaut werden, sonst liefe fremder Code im Release-Bau. Ohne Netz.
  "$ROOT/scripts/nasm-installieren.test.sh"
  # Das gepinnte mise des Devcontainers (LLH-2355): ein Archiv mit falscher Prüfsumme darf nie
  # installiert werden; danach installiert dieses mise Node und pnpm. Ohne Netz.
  "$ROOT/scripts/mise-installieren.test.sh"
  # Upload zu TestFlight (LLH-1978): ein Alpha-Build in TestFlight, ein Build mit fremder Version
  # oder ein API-Schlüssel im Log fiele erst am Release auf. Attrappen statt Xcode, ohne Netz.
  "$ROOT/scripts/ios/testflight.test.sh"
  # Verteilung an die TestFlight-Gruppen (LLH-1988, ADR-0080): ein Alpha-Build bei externen
  # Testern oder eine doppelte Beta-Prüfung fiele erst am Release auf. Nachgebaute API, ohne Netz.
  mise exec -- node --test "$ROOT/scripts/ios/testflight-verteilen.test.mjs"
  # App-Store-Vorbereitung der Helfer-App (LLH-2384, ADR-0154): ein Alpha-Stand im Store, „Neuerungen“
  # an der ersten Version oder überschriebene Review-Notizen fielen erst am stabilen Release auf.
  mise exec -- node --test "$ROOT/scripts/ios/appstore-vorbereiten.test.mjs"
  # Aufräumen der Entwicklungszertifikate (LLH-2149): ein widerrufenes Verteilungszertifikat oder
  # das Zertifikat eines parallelen Laufs fiele erst am nächsten TestFlight-Lauf auf. Ohne Netz.
  mise exec -- node --test "$ROOT/scripts/ios/entwicklungszertifikate.test.mjs"
  # Bildschirmbilder des Simulator-Laufs (LLH-1978): ein Name mit " oder : lässt
  # `actions/upload-artifact` das ganze Artefakt abweisen, und eine Debug-Beschreibung ist kein
  # Bild — beides fiele erst auf dem macOS-Runner auf. Ohne Xcode.
  "$ROOT/scripts/ios/bilder-ablegen.test.sh"
  # Gründe roter Simulator-Tests (LLH-1978): mit iPhone und iPad hängen die Meldungen eine Ebene
  # tiefer, das Protokoll nannte dann nur die Namen. Ohne Xcode.
  "$ROOT/scripts/ios/fehlgruende.test.sh"
  # Die Version der Android-App aus [workspace.package] (LLH-1989): ein `versionCode`, der nicht
  # steigt, installiert Android nicht über die vorhandene App — das fiele erst am Gerät auf.
  "$ROOT/scripts/android/version.test.sh"
  # Die SDK-Plattform der CI passt zu compileSdk der App (LLH-1989): sonst scheitert der App-Bau erst
  # auf dem Runner. Ohne SDK.
  "$ROOT/scripts/android/sdk-version.test.sh"
  # Die signierte Release-APK (LLH-1989): eine unsignierte APK am Release, eine fremde Version in
  # der APK oder ein liegengebliebener Keystore fiele erst am Release auf. Attrappen, ohne SDK.
  "$ROOT/scripts/android/release-apk.test.sh"
  # Die versionierte APK am Release (LLH-1989): ein zweiter Bau desselben Tags überschriebe sie mit
  # anderer sha256, und jede App verwürfe das Update, weil die Kanäle die alte nennen. `gh`-Attrappe.
  "$ROOT/scripts/android/apk-ablegen.test.sh"
  # Der Pull-Agent am Alpha-Server (LLH-2354): ein ungeprüftes Abbild, ein fremder Name im
  # Payload oder ein Rücksprung ohne die alten Digests fiele erst am Server auf, wo niemand
  # zusieht. Attrappen für gh, docker und curl, ohne Netz.
  "$ROOT/scripts/pull-agent/deploy-agent.test.sh"
}

schritt_9() {
  echo "==> [9/$SCHRITTE] Advisory-Gate und Karenz-Prüfung lesen das Lockfile (Selbsttests, LFH-316, LLH-1884)"
  # Schritt 6 fragt die Advisory-Datenbank (netzabhängig); dieser Selbsttest fragt ohne Netz,
  # WORAUF Schritt 6 schaut — ein Gate, das eine Teilmenge prüft, meldet „OK" wie eines, das
  # alles geprüft hat.
  "$ROOT/scripts/check-deps.test.sh"
  # Dasselbe für die Karenz-Prüfung in Schritt 6 (LLH-1884): ließe sie ein Paket aus oder
  # verschluckte sie das Urteil von pnpm, fiele ein zu junges Paket wieder erst bei Cloudflare auf.
  "$ROOT/scripts/check-karenzzeit.test.sh"
}

schritt_10() {
  echo "==> [10/$SCHRITTE] Migrationsnummern gegen den Ziel-Branch, Autofix, Stau-Wächter (LFH-658/1014, LLH-1660)"
  # Erst der Selbsttest: das Prüfskript bemerkt als einzige Stelle eine eingeschobene Nummer
  # (sqlx spielt sie still nach) und irrt in beide Richtungen still.
  "$ROOT/scripts/check-migrationen.test.sh"
  # Der Autofix (LFH-1014) pusht mit einem Token, das auf `alpha` Bypass-Rechte hat; seine
  # Grenzen (nie Ziel-Branch, nur Fast-Forward, Schleifenbremse) stehen nur in diesem Test.
  "$ROOT/scripts/migrationen-autofix.test.sh"
  # Der Stau-Wächter entscheidet über offene PRs, ohne dass ein Mensch zusieht (LLH-1660): er
  # kommentiert und pusht auf PR-Branches. Er irrt still, seine Grenzen stehen nur im Test.
  "$ROOT/scripts/stau-waechter.test.sh"
  # Dann die Prüfung gegen `origin/alpha`, so frisch wie der letzte `fetch` — eine
  # Frühwarnung; durchgesetzt wird über den Workflow `migrationen.yml`. Ohne den Ref (flacher
  # PR-Checkout) laut übersprungen.
  if git -C "$ROOT" rev-parse --verify --quiet 'origin/alpha^{commit}' > /dev/null; then
    "$ROOT/scripts/check-migrationen.sh" origin/alpha
  else
    echo "    ÜBERSPRUNGEN: origin/alpha fehlt in diesem Checkout." >&2
    echo "    Im PR prüft das der Workflow 'Migrationsnummern'; lokal hilft 'git fetch origin alpha'." >&2
  fi
}

schritt_11() {
  echo "==> [11/$SCHRITTE] Selbsttests des Sammel-Gates: Schrittläufer, Binary-Suche, Build-Ziel, Netz-Wiederholung, Bereichs-Erkennung, Form der PR-Prüfung, Ruleset-Pflicht-Checks, e2e-Anteile, Lauf-Verzeichnis (LFH-386/518/520/1101/1115/1117, LLH-1662, LLH-1666, LLH-1849, LLH-1895)"
  # Der Läufer entscheidet, ob ein roter Schritt die folgenden mitnimmt und ob ein Schritt, dessen
  # erstes Kommando scheitert, grün meldet — beides wäre still.
  "$ROOT/scripts/check-all.test.sh"
  # Die Binary-Suche entscheidet, ob Schritt 7 die Browsertests fährt oder überspringt — sucht
  # sie am falschen Ort, meldet das Gate OK mit Lücke, wo es hätte prüfen können.
  "$ROOT/scripts/backend-binaer.test.sh"
  # Die Vorbedingung von Schritt 3, 4, 7 und 15: das Build-Ziel je Checkout (LFH-520). Sie irrt
  # ebenfalls still — ein geteiltes Ziel färbt kein Ergebnis rot, nur das falsche grün.
  "$ROOT/scripts/bauziel.test.sh"
  # Frist und Wiederholung der Netz-Schritte in den Workflows (LFH-1101): bricht die Frist einen
  # hängenden Versuch nicht ab, steht der Job wieder bis zu seinem Timeout.
  "$ROOT/scripts/wiederholen.test.sh"
  # Die Bereichs-Erkennung (LFH-1115) entscheidet bei `--geaendert`, welche Suiten ein Agent vor
  # dem PR lokal fährt: ein vergessener Querbezug ließe eine Suite still aus, deren Rot erst auf
  # `alpha` auffiele.
  "$ROOT/scripts/bereiche.test.sh"
  # Was ein PR prüft, was nur auf einem Kanal-Branch läuft, wann ein Kanal-Lauf abbricht und dass
  # der Release nie abbricht, entscheidet die Form der Workflows (LLH-1889/LLH-1896): ein Fehler
  # fiele erst am ersten ungeprüft gemergten PR oder am ersten Tag ohne Release auf.
  "$ROOT/scripts/ci-stufen.test.sh"
  # Die Pflicht-Checks im Ruleset (LLH-1895): übersieht die Prüfung eine Quelle an einem Status,
  # hängen wieder alle PRs über Nacht; meldet sie Unsinn, mailt jeder Lauf grundlos.
  "$ROOT/scripts/ruleset-pruefen.test.sh"
  # Die Messung der PR-CI vor und nach der Zweiteilung: zählt sie falsch, belegt der Vergleich
  # das Gegenteil dessen, was passiert ist.
  "$ROOT/scripts/ci-messung.test.sh"
  # Die Verteilung der e2e-Anteile nach Laufzeit (LFH-1117): eine Datei, die in keinem Anteil
  # landet, fährt nie, und keiner der vier Pflicht-Checks wird rot.
  mise exec -- node --test "$ROOT/scripts/e2e-anteile.test.mjs"
  # Der Wackler-Bericht (LLH-2090): übersieht er einen Test, der erst im Wiederholversuch grün
  # wurde, wäscht `retries` ihn weiter still.
  mise exec -- node --test "$ROOT/scripts/e2e-wackler.test.mjs"
  # Die Gate-Dateien im Diff (LLH-2090): übersieht das Skript eine, ändert ein PR seine eigene
  # Prüfung unbemerkt; meldet es jede Datei, liest niemand mehr hin.
  "$ROOT/scripts/gate-dateien.test.sh"
  # Das Lauf-Verzeichnis der Playwright-Läufe (LLH-1666): ein vergessenes füllt jeden dauerhaften
  # Rechner, ein zu eifrig gelöschtes zöge einem parallelen Lauf die Datenbank weg.
  mise exec -- node --test "$ROOT/scripts/e2e-run-dir.test.mjs"
}

schritt_12() {
  echo "==> [12/$SCHRITTE] Werkzeugversionen aus einer Quelle: mise.toml [tools], rust-toolchain.toml (LFH-773, LLH-2212)"
  # Erst der Selbsttest, dann die Prüfung: der Guard irrt in beide Richtungen still.
  "$ROOT/scripts/check-toolversionen.test.sh"
  "$ROOT/scripts/check-toolversionen.sh"
}

schritt_13() {
  echo "==> [13/$SCHRITTE] OpenSpec bleibt eingefrorenes Archiv (LLH-1967), Plugins per sha gepinnt (LLH-2212)"
  # Erst der Selbsttest, dann die Prüfung: der Wächter irrt in beide Richtungen still (ließe er
  # eine neue Change durch, wüchse ein zweiter Planungsort neben docs/superpowers/; schlüge er auf
  # das Archiv an, würde er abgeschaltet).
  "$ROOT/scripts/check-openspec-eingefroren.test.sh"
  "$ROOT/scripts/check-openspec-eingefroren.sh"
  # Jedes aktivierte Plugin in .claude/settings.json kommt von einem festen Commit (ADR-0069):
  # ungepinnt zöge jede Sitzung den neuesten Plugin-Code samt Hooks.
  mise exec -- node --test "$ROOT/scripts/check-plugin-pins.test.mjs"
  mise exec -- node "$ROOT/scripts/check-plugin-pins.mjs" "$ROOT/.claude/settings.json"
}

schritt_14() {
  echo "==> [14/$SCHRITTE] Keine Namen, die sich nur in der Groß-/Kleinschreibung unterscheiden (LFH-1053), API-Routen englisch (LLH-1979)"
  # Die Linux-CI unterscheidet die Schreibung und sah die Kollision aus LFH-1050 nicht; erst der
  # macOS-Build nach dem Release brach ab. Erst der Selbsttest, dann die Prüfung: der Wächter
  # irrt in beide Richtungen still.
  "$ROOT/scripts/check-schreibweisen.test.sh"
  "$ROOT/scripts/check-schreibweisen.sh"
  # API-Routen englisch nach Glossar, deutscher Bestand schrumpft nur (LLH-1979, ADR-0097). Wie
  # oben: erst der Selbsttest, dann die Prüfung; ohne origin/alpha fällt nur der Vergleich des
  # Bestands laut aus.
  "$ROOT/scripts/check-api-routen.test.sh"
  "$ROOT/scripts/check-api-routen.sh"
}

schritt_15() {
  echo "==> [15/$SCHRITTE] Dev-Seed mit Feature dev-seeds: bauen und testen (LFH-912)"
  # Schritt 4 baut ohne Features; `src/dev/`, `/api/dev/users`, `tests/dev_present.rs` und der
  # Seed-Aufruf in `src/main.rs` existieren nur mit `dev-seeds` und brächen sonst erst beim
  # nächsten `cargo run --features dev-seeds`. Kein zweiter voller Lauf: gebaut wird alles, was
  # das Feature berührt, gefahren nur die Tests hinter ihm.
  #
  # Paketzuschnitt wie Schritt 4, NICHT `-p lifeline-hub`: Cargo vereinigt die Features der
  # Abhängigkeiten über die gewählten Pakete; ohne die übrigen Mitglieder baute es rund 120
  # Abhängigkeiten ein zweites Mal. So baut es nur das eigene Crate neu.
  # Das Feature lebt nur im Hub (LLH-2701): Fach A liest den Dev-Provider über einen Schalter,
  # den `app::build_router_mit` setzt. Neu gebaut wird also nur der Hub, nicht die Fach-Crates.
  # Gebaut werden nur Bibliothek, Binary und `dev_present`, nicht die Unit-Tests der Bibliothek:
  # Deren Bau stieg vor dem Crate-Schnitt in der CI bis 14,9 GB (LLH-2692); heute wäre er ein
  # zweiter Hub-Test-Bau (6,2 GB) ohne einen Test mehr. Die Seed-Tests stehen deshalb in
  # `tests/dev_present.rs` (Modul `seed`), und `src/dev/` hat keine Unit-Tests: Schritt 4 baut
  # ohne Feature und sähe sie nie.
  bauziel_pruefen "$ROOT"
  # Der Bau für `dev_present` legt das Backend-Binary MIT Feature nach `target/debug/lifeline-hub`,
  # wo Schritt 7 und ein alleinstehendes `pnpm e2e` es suchen. Dieses Binary seedet beim Start
  # und setzt das Admin-Passwort auf „dev“ — jeder Admin-Login der e2e-Suite schlüge fehl.
  # Deshalb legt der Schritt beim Verlassen, auch rot, das Binary ohne Feature zurück: Cargo
  # findet es aus Schritt 4 fertig vor und verlinkt es nur neu (unter einer Sekunde). Die
  # Falle gilt der Subshell, in der lib/schritte.sh jeden Schritt fährt.
  trap 'ohne_dev_env cargo test --workspace --exclude lifeline-desktop --test dev_absent --no-run' EXIT
  local auswahl=(--workspace --exclude lifeline-desktop --features lifeline-hub/dev-seeds)
  local unit_tests
  unit_tests="$(grep -rlE '#\[(cfg\(test\)|test\]|tokio::test)' "$ROOT/src/dev" 2> /dev/null || true)"
  if [ -n "$unit_tests" ]; then
    echo "FEHLER: Unit-Tests unter src/dev/ laufen nie (Schritt 4 baut ohne dev-seeds, Schritt 15" >&2
    echo "        baut keine Unit-Tests). Bitte nach tests/dev_present.rs verschieben:" >&2
    sed 's/^/        /' <<< "$unit_tests" >&2
    return 1
  fi
  ohne_dev_env cargo test "${auswahl[@]}" --test dev_present --bin lifeline-hub --no-run
  # Läuft `dev_present` mit null Tests (Feature umbenannt, `#![cfg]` falsch), meldete er grün.
  # Deshalb vorher die Seed-Tests zählen.
  local anzahl
  anzahl="$(ohne_dev_env cargo test "${auswahl[@]}" --test dev_present -- --list 2> /dev/null | grep -c '^seed::.*: test$' || true)"
  if [ "$anzahl" -lt 1 ]; then
    echo "FEHLER: tests/dev_present.rs enthält mit dev-seeds keinen Test im Modul seed." >&2
    return 1
  fi
  ohne_dev_env cargo test "${auswahl[@]}" --test dev_present --bin lifeline-hub
}

schritt_16() {
  echo "==> [16/$SCHRITTE] Architekturdoku vollständig, Entscheidungen gelten (LLH-1435)"
  # Kapitel 5 nennt jedes Modul, jede akzeptierte ADR besteht ihre Prüfung (docs/architektur/
  # AGENTS.md). Erst der Selbsttest, dann die Prüfung: der Wächter irrt in beide Richtungen still
  # (ließe er ein neues Modul durch, veraltete die Bausteinsicht unbemerkt; schlüge er auf eine
  # gültige Doku an, würde er abgeschaltet).
  "$ROOT/scripts/check-architektur.test.sh"
  "$ROOT/scripts/check-architektur.sh"
  # ADR-Nummern gegen den Ziel-Branch (LLH-1660): Kapitel 9 führt keine Tabelle mehr, zwei PRs
  # mit derselben Nummer kollidieren also nicht in Git. Wie Schritt 10: erst der Selbsttest,
  # dann die Frühwarnung gegen `origin/alpha`; durchgesetzt über `migrationen.yml`.
  "$ROOT/scripts/check-adr-nummern.test.sh"
  if git -C "$ROOT" rev-parse --verify --quiet 'origin/alpha^{commit}' > /dev/null; then
    "$ROOT/scripts/check-adr-nummern.sh" origin/alpha
  else
    echo "    ÜBERSPRUNGEN: origin/alpha fehlt in diesem Checkout (ADR-Nummern)." >&2
  fi
}

schritt_17() {
  echo "==> [17/$SCHRITTE] Kompiliert: Backend mit allen Zielen, Frontend-Typprüfung (LLH-1849)"
  # Nur übersetzt, ohne Tests: ein schneller lokaler Test, ob ein Stand kompiliert, etwa nach
  # einem Merge von `alpha` in den Branch. Früher der Kompilierlauf des abgeschafften Checks
  # „Baut mit Ziel-Branch“ (LLH-1849, abgeschafft mit LLH-1899). Paketzuschnitt wie Schritt 4 und
  # 15, damit Cargo die Features von Server und Hülle nicht vereinigt. Nicht im vollen Lauf:
  # Schritt 3, 4 und 15 übersetzen dasselbe und testen es.
  bauziel_pruefen "$ROOT"
  # Ohne `--locked` wie Schritt 4 und 15: eine nicht nachgezogene Cargo.lock meldet Schritt 22
  # (`cargo metadata --locked`, Bündel `schnell`) früh und mit eigenem Grund; hier bräche sie nur
  # mit einer Meldung, die einen fremden Merge verdächtigt. Release und Bau übersetzen mit
  # `--locked` (scripts/build-release.sh, artefakte.yml, desktop.yml, e2e.yml).
  ohne_dev_env cargo check --workspace --exclude lifeline-desktop --all-targets
  ohne_dev_env cargo check -p lifeline-desktop --all-targets
  ohne_dev_env cargo check --workspace --exclude lifeline-desktop --all-targets \
    --features lifeline-hub/dev-seeds
  $PNPM -C "$FE" typecheck
}

schritt_18() {
  echo "==> [18/$SCHRITTE] Swift-Kerne der iOS-Hülle und der Helfer-App gegen die gemeinsamen Fälle (LLH-1978, ADR-0101)"
  # `swift test` im Paket ios/LifelineKern: Adressprüfung, Deeplink und Linkregeln gegen
  # src-tauri/faelle/ (dieselben Fälle prüft die Desktop-Hülle in Schritt 4), dazu Serverliste,
  # Vertragsprüfung, Onboarding und Haptik. Danach im Paket ios/HelferKern: QR und Deeplink,
  # Antwortcodes und Takt gegen src-tauri/faelle/helfer.json, Anmeldung und Puffer. Explizites
  # `|| return`, damit ein rotes erstes Paket nicht vom zweiten überdeckt wird, auch wo `set -e`
  # nicht greift. Läuft unter Linux; die App-Targets baut nur der macOS-Lauf `ios-pruefung.yml`.
  # Ohne Toolchain lokal eine Lücke, nie grün; die CI setzt
  # IOS_SWIFT_PFLICHT=1, dort ist das Fehlen rot.
  if ! command -v swift > /dev/null 2>&1; then
    if [ "${IOS_SWIFT_PFLICHT:-0}" = 1 ]; then
      echo "FEHLER: swift fehlt im PATH, IOS_SWIFT_PFLICHT=1 verlangt die Toolchain." >&2
      return 1
    fi
    echo "    ÜBERSPRUNGEN: swift fehlt im PATH (Swift 6.1, https://www.swift.org/install/)." >&2
    echo "    Die CI prüft den Swift-Kern mit IOS_SWIFT_PFLICHT=1." >&2
    return "$UEBERSPRUNGEN_RC"
  fi
  (cd "$ROOT/ios/LifelineKern" && swift test) || return 1
  (cd "$ROOT/ios/HelferKern" && swift test) || return 1
}

schritt_19() {
  echo "==> [19/$SCHRITTE] Server-Binary und karten-service wie im Release: ohne Dev-Abhängigkeiten übersetzt (LLH-2033, LLH-2038)"
  # Jeder andere Rust-Schritt übersetzt mit den Dev-Abhängigkeiten, auch `--nur baut`
  # (`--all-targets`): Cargo vereinigt dann deren Features mit denen der Bibliothek
  # (`webauthn-rs/danger-credential-internals`, `tokio/test-util`, `socket2/all`). Code, der ein
  # Feature nur über eine Dev-Abhängigkeit hat, übersetzt so grün und bricht erst im Release und
  # im e2e-Binary — so am 22.11.2026 (#1561, behoben mit #1563). Deshalb hier ohne Testziele, mit
  # dem Feature-Satz von `scripts/build-release.sh` und `e2e.yml`. Im PR ein eigener Pflicht-Check
  # neben den Schnellprüfungen (`pr.yml`, Job `binaer`), damit er sie nicht verlängert.
  bauziel_pruefen "$ROOT"
  ohne_dev_env cargo build --bin lifeline-hub
  # Der karten-service hat `tokio/test-util` und `tower/util` nur über Dev-Abhängigkeiten und wird
  # ohne Testziele sonst erst im Release gebaut (`artefakte.yml`, LLH-2038). Eigener Aufruf: in
  # einem gemeinsamen vereinigte Cargo die Features beider Pakete. `check` genügt, sein Binary
  # braucht hier niemand.
  ohne_dev_env cargo check -p karten-service
}

schritt_20() {
  echo "==> [20/$SCHRITTE] Kotlin-Kern der Android-Hülle gegen die gemeinsamen Fälle (LLH-1989)"
  # `gradlew -p android/kern test`: Adressprüfung gegen src-tauri/faelle/ (dieselben Fälle prüfen
  # Desktop-Hülle in Schritt 4 und Swift-Kern in Schritt 18). Der Kern ist reines Kotlin/JVM und
  # braucht nur ein JDK ab 17, kein Android-SDK. Ohne Java lokal eine Lücke, nie grün; die CI
  # setzt ANDROID_KERN_PFLICHT=1, dort ist das Fehlen rot.
  # Gefragt wird das JDK, das der Gradle-Wrapper nimmt: `JAVA_HOME`, sonst `java` im PATH. Ein
  # `java`, das nicht läuft, zählt wie keins: macOS legt `/usr/bin/java` als Platzhalter an, der
  # ohne JDK mit 1 endet; in einer Pipe hätte `pipefail` den Schritt dann ohne Meldung beendet.
  # Deshalb die Ausgabe in einer Bedingung holen und ohne Pipe lesen.
  local java="java" ausgabe="" version=""
  [ -z "${JAVA_HOME:-}" ] || java="$JAVA_HOME/bin/java"
  if command -v "$java" > /dev/null 2>&1 && ausgabe="$("$java" -version 2>&1)"; then
    if [[ "$ausgabe" =~ version\ \"([0-9]+) ]]; then version="${BASH_REMATCH[1]}"; fi
  fi
  if [ -z "$version" ] || [ "$version" -lt 17 ]; then
    if [ "${ANDROID_KERN_PFLICHT:-0}" = 1 ]; then
      echo "FEHLER: Java 17 oder neuer fehlt ($java), ANDROID_KERN_PFLICHT=1 verlangt es." >&2
      return 1
    fi
    echo "    ÜBERSPRUNGEN: Java 17 oder neuer fehlt ($java; JAVA_HOME oder PATH, JDK 17+)." >&2
    echo "    Die CI prüft den Kotlin-Kern mit ANDROID_KERN_PFLICHT=1." >&2
    return "$UEBERSPRUNGEN_RC"
  fi
  # Der Kotlin-Compiler legt Klassen mit Umlauten im Namen an (Testnamen als Satz); unter der
  # Locale C scheitert das mit `InvalidPathException`. Deshalb immer mit UTF-8.
  LC_ALL=C.UTF-8 "$ROOT/android/gradlew" -p "$ROOT/android/kern" test --console=plain
  # Kern der Helfer-App (ADR-0101): eigener Build, gleiche Voraussetzungen, gemeinsame Fälle
  # `src-tauri/faelle/helfer.json`.
  LC_ALL=C.UTF-8 "$ROOT/android/gradlew" -p "$ROOT/android/helferkern" test --console=plain
}

schritt_21() {
  echo "==> [21/$SCHRITTE] Native Design-Tokens und Vorsichtungsverfahren der Helfer-Apps aus ihrer Quelle (Helfer-App, LLH-2449)"
  # Erzeugt beide Dateien neu und vergleicht sie mit dem Repo (scripts/design/tokens-nativ.mjs):
  # ein geänderter Token der Oberfläche, dessen native Ausgabe niemand nachzieht, wird rot.
  "$ROOT/scripts/check-design-tokens-nativ.sh"
  # Die Verfahren der geführten Vorsichtung (LLH-2449) aus crates/lifeline-einsatz/src/helfer/vorsichtung.json, gleiches Muster.
  "$ROOT/scripts/check-vorsichtung-nativ.sh"
}

schritt_22() {
  echo "==> [22/$SCHRITTE] Cargo.lock nachgezogen: cargo metadata --locked (LLH-2213)"
  # Release und Bau übersetzen mit `--locked`, die Testschritte ohne (Schritt 17). Eine Cargo.lock,
  # die nach einer Änderung an einem Cargo.toml nicht nachgezogen wurde, bräche sonst erst nach dem
  # Merge im Release; hier wird sie an jedem PR in Sekunden rot, ohne zu bauen. Erst der Selbsttest
  # (Wegwerf-Crates, ohne Netz), dann die Prüfung: der Wächter irrt in beide Richtungen still.
  "$ROOT/scripts/check-cargo-lock.test.sh"
  "$ROOT/scripts/check-cargo-lock.sh"
}

# ── Bündel für die parallele CI ─────────────────────────────────────────────────────
# `schnell` trägt alles, was in Sekunden bis gut einer Minute fertig ist, und scheitert
# deshalb früh; die drei teuren Suiten bekommen je einen eigenen Runner. Schritt 15 fährt
# im Bündel `rust` mit: er nutzt die Abhängigkeiten, die Schritt 4 gerade gebaut hat. Schritt 19
# auch: so fährt ihn `--geaendert` bei jeder Rust-Änderung und alpha in der Rust-Suite.
BUENDEL_schnell="1 2 3 6 8 9 10 11 12 13 14 16 21 22"
BUENDEL_rust="4 15 19"
BUENDEL_frontend="5"
BUENDEL_e2e="7"
# `baut` steht außerhalb von `alle` (Kopf, Bündel-Auswahl): Schritt 17 übersetzt nur, was 3, 4 und
# 15 ohnehin übersetzen und testen.
BUENDEL_baut="17"
BUENDEL_ios="18"
BUENDEL_android="20"
# `binaer` ist ein Ausschnitt aus `rust` für den Pflicht-Check im PR und zählt unten nicht mit,
# ebenso `rust-tests`, `rust-rest` und `dev-seeds` für die Teile der Rust-Suite in der CI
# (LLH-2484): Schritt 15 läuft dort neben `rest`, nicht danach. Schritt 19 bleibt in `rest`, weil
# dessen Cache die Abhängigkeiten ohne Dev-Features für alle Binary-Jobs mitbringen muss.
BUENDEL_binaer="19"
BUENDEL_rusttests="4"
BUENDEL_rustrest="4 19"
BUENDEL_devseeds="15"
BUENDEL_alle="1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 18 19 20 21 22"

# SELBSTPRÜFUNG: die sechs Bündel ergeben zusammen genau die einundzwanzig Schritte von `alle`, jeden
# einmal (`baut` und `binaer` zählen nicht mit) —
# sonst fiele beim Umsortieren still ein Schritt aus der CI.
_summe="$(printf '%s\n' $BUENDEL_schnell $BUENDEL_rust $BUENDEL_frontend $BUENDEL_e2e $BUENDEL_ios $BUENDEL_android | sort -n | tr '\n' ' ')"
_soll="$(printf '%s\n' $BUENDEL_alle | sort -n | tr '\n' ' ')"
if [ "$_summe" != "$_soll" ]; then
  echo "FEHLER: die Bündel decken nicht genau die Schritte von 'alle' ab." >&2
  echo "        gebündelt: $_summe" >&2
  echo "        erwartet:  $_soll" >&2
  exit 2
fi

# Die Suiten, die die Änderungen seit dem Abzweig von $GEAENDERT brauchen (scripts/bereiche.sh).
# Gezählt wird gegen die Merge-Basis wie im PR, nicht gegen die Spitze des Refs: was dort seit
# dem Abzweig hinzukam, ist nicht die eigene Änderung.
geaendert_auswahl() {
  local basis bereiche
  if ! git -C "$ROOT" rev-parse --verify --quiet "$GEAENDERT^{commit}" > /dev/null; then
    echo "FEHLER: '$GEAENDERT' fehlt in diesem Checkout (vorher 'git fetch origin alpha')." >&2
    exit 2
  fi
  basis="$(git -C "$ROOT" merge-base HEAD "$GEAENDERT")"
  bereiche="$(
    {
      git -C "$ROOT" diff --name-only "$basis"
      git -C "$ROOT" ls-files --others --exclude-standard
    } | "$ROOT/scripts/bereiche.sh"
  )"
  echo "==> Geändert seit $GEAENDERT (Basis ${basis:0:10}): $(echo "$bereiche" | tr '\n' ' ')" >&2
  lauf="$BUENDEL_schnell"
  case "$bereiche" in *rust=true*) lauf="$lauf $BUENDEL_rust" ;; esac
  case "$bereiche" in *frontend=true*) lauf="$lauf $BUENDEL_frontend" ;; esac
  case "$bereiche" in *ios=true*) lauf="$lauf $BUENDEL_ios" ;; esac
  case "$bereiche" in *android=true*) lauf="$lauf $BUENDEL_android" ;; esac
  case "$bereiche" in
    *e2e=true*)
      lauf="$lauf $BUENDEL_e2e"
      case "$bereiche" in *rust=true*) ;; *) export BINAER_BAUEN=1 ;; esac
      ;;
  esac
  # shellcheck disable=SC2086 # Wortzerlegung: eine Schrittnummer je Zeile.
  lauf="$(printf '%s\n' $lauf | sort -n | tr '\n' ' ')"
  lauf="${lauf% }"
}

case "$NUR" in
  alle)
    if [ -n "$GEAENDERT" ]; then
      geaendert_auswahl
    else
      lauf="$BUENDEL_alle"
    fi
    ;;
  schnell)  lauf="$BUENDEL_schnell" ;;
  rust)     lauf="$BUENDEL_rust" ;;
  frontend) lauf="$BUENDEL_frontend" ;;
  e2e)      lauf="$BUENDEL_e2e" ;;
  baut)     lauf="$BUENDEL_baut" ;;
  binaer)   lauf="$BUENDEL_binaer" ;;
  rust-tests) lauf="$BUENDEL_rusttests" ;;
  rust-rest) lauf="$BUENDEL_rustrest" ;;
  dev-seeds) lauf="$BUENDEL_devseeds" ;;
  ios)      lauf="$BUENDEL_ios" ;;
  android)  lauf="$BUENDEL_android" ;;
  *)
    echo "FEHLER: unbekanntes Bündel '$NUR'." >&2
    echo "        Erlaubt: alle (Vorgabe), schnell, rust, rust-tests, rust-rest, dev-seeds, frontend, e2e, ios, android, baut, binaer" >&2
    exit 2
    ;;
esac

if [ "$OHNE_E2E" = 1 ]; then
  if [ "$NUR" = e2e ]; then
    echo "FEHLER: --nur e2e und --ohne-e2e schließen sich aus." >&2
    exit 2
  fi
  # shellcheck disable=SC2086 # Wortzerlegung: eine Schrittnummer je Zeile.
  lauf="$(printf '%s\n' $lauf | grep -vx "$BUENDEL_e2e" | tr '\n' ' ')"
  lauf="${lauf% }"
  unset BINAER_BAUEN
fi

if [ "$AUSWAHL" = 1 ]; then
  echo "Schritte: $lauf"
  [ "$OHNE_E2E" = 1 ] && echo "Ohne e2e: Schritt 7 ausgelassen (läuft auf alpha oder im PR mit Label voll)."
  exit 0
fi

# $lauf unquotiert: die Schrittnummern sollen als einzelne Argumente ankommen. Nicht in einer
# Bedingung aufrufen (s. lib/schritte.sh).
# shellcheck disable=SC2086
schritte_fahren "$ABBRECHEN" $lauf
gesamt=0
schritte_bericht || gesamt=$?
if [ "$NUR" != alle ]; then
  echo "    Bündel '$NUR' (Schritte: $lauf von $SCHRITTE) ist ein TEILSTÜCK."
  echo "    Der volle Lauf ist der ohne --nur; vor dem PR genügt --geaendert --ohne-e2e."
elif [ -n "$GEAENDERT" ]; then
  echo "    Nach Bereichen seit $GEAENDERT (Schritte: $lauf von $SCHRITTE)."
fi
# Ein Lauf ohne e2e ist nie der volle, auch ohne --geaendert (Review LLH-1889).
if [ "$OHNE_E2E" = 1 ]; then
  echo "    Ohne e2e: Schritt 7 ausgelassen. Kein voller Lauf; e2e läuft auf alpha oder im PR mit Label 'voll'."
fi
exit "$gesamt"
