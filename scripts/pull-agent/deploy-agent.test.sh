#!/usr/bin/env bash
# Selbsttest für scripts/pull-agent/deploy-agent.sh (LLH-2354).
#
# Der Agent entscheidet am Server, was ausgerollt wird, und niemand sieht ihm dabei zu: ein
# ungeprüftes Abbild, ein fremder Name im Payload oder ein Rücksprung ohne die alten Digests fiele
# erst auf, wenn es zu spät ist. Gefahren gegen Attrappen von gh, docker und curl, ohne Netz und
# ohne Docker. Die docker-Attrappe startet „Container“ mit genau dem Abbild, das die .env nennt.
set -euo pipefail

QUELLE="$(cd "$(dirname "$0")" && pwd)"
AGENT="$QUELLE/deploy-agent.sh"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
fehler=0

pruefe() { # <name> <erwartet> <gemessen>
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FEHL $1 — erwartet '$2', gemessen '$3'" >&2
    fehler=$((fehler + 1))
  fi
}
enthaelt() { if grep -qF -- "$2" "$1" 2>/dev/null; then echo ja; else echo nein; fi; }

ALT=1.0.0-alpha.209
NEU=1.0.0-alpha.210
D_HUB="ghcr.io/rubenvitt/lifeline-hub@sha256:$(printf 'a%.0s' {1..64})"
D_KARTEN="ghcr.io/rubenvitt/lifeline-hub-karten-service@sha256:$(printf 'b%.0s' {1..64})"
D_RELAIS="ghcr.io/rubenvitt/lifeline-hub-push-relais@sha256:$(printf 'c%.0s' {1..64})"
D_HUB_ALT="ghcr.io/rubenvitt/lifeline-hub@sha256:$(printf 'd%.0s' {1..64})"
ABBILDER="{\"hub\":\"$D_HUB\",\"karten\":\"$D_KARTEN\",\"relais\":\"$D_RELAIS\"}"

# ── Attrappen ────────────────────────────────────────────────────────────────────────────────
mkdir -p "$ARBEIT/bin"
cat > "$ARBEIT/bin/gh" << 'ATTRAPPE'
#!/usr/bin/env bash
echo "gh $*" >> "$STUB/gh.log"
case "$1" in
  api)
    pfad="$2"; shift 2; jqexpr="" felder=()
    while [ $# -gt 0 ]; do
      case "$1" in
        --jq) jqexpr="$2"; shift 2 ;;
        -f) felder+=("$2"); shift 2 ;;
        -H) shift 2 ;;
        *) echo "unerwartet: $1" >&2; exit 2 ;;
      esac
    done
    if [ ${#felder[@]} -gt 0 ]; then
      (IFS='|'; echo "${felder[*]}") >> "$STUB/gemeldet.log"; exit 0
    fi
    case "$pfad" in
      repos/rubenvitt/lifeline-hub/deployments\?*) datei="$STUB/deployments.json" ;;
      repos/rubenvitt/lifeline-hub/deployments/*/statuses\?*) datei="$STUB/statuses.json" ;;
      repos/rubenvitt/lifeline-hub/releases/tags/*)
        [ -f "$STUB/release.fehler" ] && { cat "$STUB/release.fehler" >&2; exit 1; }
        [ -f "$STUB/release.json" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
        datei="$STUB/release.json" ;;
      *) echo "unerwarteter Pfad $pfad" >&2; exit 2 ;;
    esac
    if [ -n "$jqexpr" ]; then jq -r "$jqexpr" "$datei"; else cat "$datei"; fi ;;
  release)
    [ "$2" = download ] && [ -f "$STUB/abbilder.json" ] || exit 1
    cat "$STUB/abbilder.json" ;;
  attestation)
    if [ "${3:-}" = --help ]; then
      [ -f "$STUB/gh-alt" ] && { echo "unknown command \"attestation\"" >&2; exit 1; }
      echo "      --source-ref string   Enforce that the git ref ..."; exit 0
    fi
    ref="${3#oci://}"
    if grep -qxF "$ref" "$STUB/attestation-falsch" 2>/dev/null; then echo "verification failed" >&2; exit 1; fi ;;
  *) echo "unerwartet: gh $*" >&2; exit 2 ;;
esac
ATTRAPPE

cat > "$ARBEIT/bin/docker" << 'ATTRAPPE'
#!/usr/bin/env bash
echo "docker $*" >> "$STUB/docker.log"
case "$1" in
  compose)
    shift; dir=""
    while [ "$1" = --project-directory ] || [ "$1" = -f ]; do
      [ "$1" = --project-directory ] && dir="$2"; shift 2
    done
    befehl="$1"; shift
    case "$befehl" in
      pull) [ -f "$STUB/pull-kaputt" ] && exit 1; exit 0 ;;
      up)
        # Wie compose: das Abbild ergibt sich aus der .env (${X_ABBILD:-name:${VERSION}}).
        wert() { sed -n "s/^$1=//p" "$dir/.env" | tail -1; }
        if [ "${dir##*/}" = relais ]; then
          r="$(wert RELAIS_ABBILD)"; echo "${r:-ghcr.io/rubenvitt/lifeline-hub-push-relais:$(wert RELAIS_VERSION)}" > "$STUB/laeuft/push-relais"
        else
          v="$(wert LIFELINE_VERSION)"
          r="$(wert LIFELINE_ABBILD)"; echo "${r:-ghcr.io/rubenvitt/lifeline-hub:$v}" > "$STUB/laeuft/lifeline-hub"
          r="$(wert KARTEN_ABBILD)"; echo "${r:-ghcr.io/rubenvitt/lifeline-hub-karten-service:$v}" > "$STUB/laeuft/karten-service"
          echo "$v" > "$STUB/laeuft/version"
        fi ;;
      ps) echo "cid-$2" ;;
      exec) echo ok ;;
      *) exit 2 ;;
    esac ;;
  image) echo "id:$5" ;;
  inspect)
    d="${4#cid-}"
    if [ -f "$STUB/fremd-$d" ]; then echo "id:fremd"; else echo "id:$(cat "$STUB/laeuft/$d")"; fi ;;
  manifest) grep -qxF "$3" "$STUB/manifest-fehlt" 2>/dev/null && exit 1; exit 0 ;;
  *) exit 2 ;;
esac
ATTRAPPE

cat > "$ARBEIT/bin/curl" << 'ATTRAPPE'
#!/usr/bin/env bash
url="${*: -1}"
case "$url" in
  */api/health)
    v="$(cat "$STUB/laeuft/version")"
    [ -f "$STUB/health-kaputt-$v" ] && exit 22
    printf '{"status":"ok","version":"%s"}' "$v" ;;
  */v1/status) echo '{"version":"0.1.0"}' ;;
  *) exit 6 ;;
esac
ATTRAPPE
cat > "$ARBEIT/bin/melder" << 'ATTRAPPE'
#!/usr/bin/env bash
echo "$1" >> "$STUB/meldungen.log"
ATTRAPPE
chmod +x "$ARBEIT/bin/"*

# ── Fall vorbereiten ─────────────────────────────────────────────────────────────────────────
# neu <payload-json-oder-leer>: Server läuft mit $ALT (Hub per Digest D_HUB_ALT), jüngstes
# Deployment ist $NEU im Zustand queued.
neu() {
  STUB="$ARBEIT/fall-$RANDOM$RANDOM"
  export STUB
  mkdir -p "$STUB/hub" "$STUB/relais" "$STUB/laeuft"
  printf 'GEHEIM=x\nLIFELINE_VERSION=%s\nLIFELINE_ABBILD=%s\n' "$ALT" "$D_HUB_ALT" > "$STUB/hub/.env"
  printf 'RELAIS_VERSION=%s\n' "$ALT" > "$STUB/relais/.env"
  : > "$STUB/hub/docker-compose.yml"; : > "$STUB/relais/docker-compose.yml"
  local payload="{\"version\":\"$NEU\"${1:+,\"abbilder\":$1}}"
  echo "[{\"id\":7,\"ref\":\"v$NEU\",\"payload\":$payload}]" > "$STUB/deployments.json"
  echo '[{"state":"queued"}]' > "$STUB/statuses.json"
  echo '{"assets":[{"name":"lifeline-hub-linux-x86_64"}]}' > "$STUB/release.json"
  : > "$STUB/gemeldet.log"; : > "$STUB/gh.log"; : > "$STUB/docker.log"; : > "$STUB/meldungen.log"
  cat > "$STUB/conf" << KONF
# Testkonfiguration
REPO=rubenvitt/lifeline-hub
UMGEBUNG=alpha
STACK_DIR=$STUB/hub
HEALTH_URL=https://lifeline.test/api/health
HEALTH_RESOLVE=lifeline.test:443:127.0.0.1
OEFFENTLICHE_URL=https://lifeline.test
HEALTH_WARTEN_SEK=0
RELAIS_DIR=$STUB/relais
RELAIS_STATUS_URL=https://push.test/v1/status
MELDER=$ARBEIT/bin/melder
LOCK_DATEI=$STUB/lock
KONF
  # Laufender Stand wie nach dem letzten Ausrollen.
  PATH="$ARBEIT/bin:$PATH" docker compose --project-directory "$STUB/hub" up > /dev/null
  PATH="$ARBEIT/bin:$PATH" docker compose --project-directory "$STUB/relais" up > /dev/null
  : > "$STUB/docker.log"
}
lauf() { PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf" > "$STUB/agent.log" 2>&1; }
letzter_status() { tail -1 "$STUB/gemeldet.log" | cut -d'|' -f1; }
env_von() { sed -n "s/^$2=//p" "$STUB/$1/.env" | tail -1; }
pulls() { grep -c ' pull$' "$STUB/docker.log" || true; }

# ── Fälle ────────────────────────────────────────────────────────────────────────────────────
echo "1. payload.abbilder: per Digest, jedes Abbild geprüft"
neu "$ABBILDER"; lauf
pruefe "Status success" "state=success" "$(letzter_status)"
pruefe "Status nennt den Weg" ja "$(enthaelt "$STUB/gemeldet.log" "per Digest, Herkunft geprüft")"
pruefe "Umgebungs-URL" ja "$(enthaelt "$STUB/gemeldet.log" "environment_url=https://lifeline.test")"
pruefe "LIFELINE_VERSION" "$NEU" "$(env_von hub LIFELINE_VERSION)"
pruefe "LIFELINE_ABBILD" "$D_HUB" "$(env_von hub LIFELINE_ABBILD)"
pruefe "KARTEN_ABBILD" "$D_KARTEN" "$(env_von hub KARTEN_ABBILD)"
pruefe "RELAIS_ABBILD" "$D_RELAIS" "$(env_von relais RELAIS_ABBILD)"
pruefe "RELAIS_VERSION" "$NEU" "$(env_von relais RELAIS_VERSION)"
pruefe "andere .env-Werte bleiben" x "$(env_von hub GEHEIM)"
pruefe "drei Herkunftsprüfungen" 3 "$(grep -c '^gh attestation verify oci://' "$STUB/gh.log")"
pruefe "Prüfung bindet Workflow und Tag" ja "$(enthaelt "$STUB/gh.log" "gh attestation verify oci://$D_HUB --repo rubenvitt/lifeline-hub --signer-workflow rubenvitt/lifeline-hub/.github/workflows/artefakte.yml --source-ref refs/tags/v$NEU --deny-self-hosted-runners")"
pruefe "Relais vor dem Hub gezogen" "relais" "$(grep ' pull$' "$STUB/docker.log" | head -1 | sed 's#.*/\(relais\|hub\) .*#\1#')"
pruefe "keine Sicherung bleibt liegen" nein "$( [ -e "$STUB/hub/.env.vorher" ] && echo ja || echo nein)"
pruefe "Meldung" ja "$(enthaelt "$STUB/meldungen.log" "✅ lifeline-hub $NEU ausgerollt")"

echo "2. ohne payload.abbilder, aber abbilder.json am Release: trotzdem geprüft"
neu ""
echo '{"assets":[{"name":"abbilder.json"}]}' > "$STUB/release.json"
echo "$ABBILDER" > "$STUB/abbilder.json"
lauf
pruefe "Status success" "state=success" "$(letzter_status)"
pruefe "per Digest" "$D_HUB" "$(env_von hub LIFELINE_ABBILD)"
pruefe "drei Herkunftsprüfungen" 3 "$(grep -c '^gh attestation verify oci://' "$STUB/gh.log")"

echo "3. altes Release ohne Abbilder: abgelehnt, nichts angefasst"
neu ""; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "Grund" ja "$(enthaelt "$STUB/gemeldet.log" "ohne abbilder.json")"
pruefe "nichts gezogen" 0 "$(pulls)"
pruefe "Hub-.env unverändert" "$ALT" "$(env_von hub LIFELINE_VERSION)"
pruefe "Relais-.env unverändert" "$ALT" "$(env_von relais RELAIS_VERSION)"

echo "3b. Release gibt es nicht (404): abgelehnt"
neu ""; rm "$STUB/release.json"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"

echo "3c. nur ein Teil der Abbilder: abgelehnt"
neu "{\"hub\":\"$D_HUB\",\"karten\":\"$D_KARTEN\"}"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"

echo "4. Herkunft des Relais nicht bestätigt: nichts angefasst"
neu "$ABBILDER"; echo "$D_RELAIS" > "$STUB/attestation-falsch"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "Grund" ja "$(enthaelt "$STUB/gemeldet.log" "Herkunft von relais nicht bestätigt")"
pruefe "Hub-.env unverändert" "$ALT" "$(env_von hub LIFELINE_VERSION)"
pruefe "Relais-.env unverändert" "$ALT" "$(env_von relais RELAIS_VERSION)"
pruefe "nichts gezogen" 0 "$(pulls)"
pruefe "Meldung" ja "$(enthaelt "$STUB/meldungen.log" "nicht ausgerollt")"

echo "5. fremdes Abbild im Payload: abgelehnt, ohne zu prüfen oder zu ziehen"
neu "{\"hub\":\"ghcr.io/boese/lifeline-hub@sha256:$(printf 'e%.0s' {1..64})\"}"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "keine Prüfung" 0 "$(grep -c '^gh attestation verify oci://' "$STUB/gh.log" || true)"
pruefe "nichts gezogen" 0 "$(pulls)"

echo "6. Abbild unter falschem Schlüssel (Karten-Abbild als hub): abgelehnt"
neu "{\"hub\":\"$D_KARTEN\"}"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"

echo "7. Tag statt Digest und unbekannter Schlüssel: abgelehnt"
neu "{\"hub\":\"ghcr.io/rubenvitt/lifeline-hub:$NEU\"}"; lauf
pruefe "Tag abgelehnt" "state=failure" "$(letzter_status)"
neu "{\"hub\":\"$D_HUB\",\"garage\":\"$D_HUB\"}"; lauf
pruefe "unbekannter Schlüssel abgelehnt" "state=failure" "$(letzter_status)"
neu "{\"karten\":\"$D_KARTEN\"}"; lauf
pruefe "ohne hub abgelehnt" "state=failure" "$(letzter_status)"

echo "8. gh ohne attestation: error, nichts angefasst"
neu "$ABBILDER"; touch "$STUB/gh-alt"; lauf
pruefe "Status error" "state=error" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"
pruefe "Hub-.env unverändert" "$ALT" "$(env_von hub LIFELINE_VERSION)"

echo "9. Release nicht abrufbar (kein 404): nicht ungeprüft ausrollen"
neu ""; echo "HTTP 502: Bad Gateway" > "$STUB/release.fehler"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"

echo "10. neue Version nicht gesund: zurück samt alten Digests"
neu "$ABBILDER"; touch "$STUB/health-kaputt-$NEU"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "Grund" ja "$(enthaelt "$STUB/gemeldet.log" "$NEU nicht gesund, zurück auf $ALT")"
pruefe "alte Version zurück" "$ALT" "$(env_von hub LIFELINE_VERSION)"
pruefe "alter Digest zurück" "$D_HUB_ALT" "$(env_von hub LIFELINE_ABBILD)"
pruefe "Hub läuft wieder alt" "$D_HUB_ALT" "$(cat "$STUB/laeuft/lifeline-hub")"
pruefe "Relais zurück" "$ALT" "$(env_von relais RELAIS_VERSION)"
pruefe "Relais ohne neuen Digest" "" "$(env_von relais RELAIS_ABBILD)"

echo "11. auch der Rücksprung nicht gesund: error"
neu "$ABBILDER"; touch "$STUB/health-kaputt-$NEU" "$STUB/health-kaputt-$ALT"; lauf
pruefe "Status error" "state=error" "$(letzter_status)"

echo "12. Container läuft mit anderem Abbild als erwartet: zurück"
neu "$ABBILDER"; touch "$STUB/fremd-karten-service"; lauf
pruefe "Status error (auch alt nicht passend)" "state=error" "$(letzter_status)"
pruefe "alte Version zurück" "$ALT" "$(env_von hub LIFELINE_VERSION)"

neu "$ABBILDER"; touch "$STUB/fremd-lifeline-hub"; lauf
pruefe "Hub mit fremdem Abbild: kein success" "state=error" "$(letzter_status)"
pruefe "Hub: alte Version zurück" "$ALT" "$(env_von hub LIFELINE_VERSION)"

echo "13. Pull scheitert: zurück"
neu "$ABBILDER"; touch "$STUB/pull-kaputt"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe "alte Version zurück" "$ALT" "$(env_von hub LIFELINE_VERSION)"

echo "14. Zustände: in_progress wird failure, success bleibt still"
neu "$ABBILDER"; echo '[{"state":"in_progress"}]' > "$STUB/statuses.json"; lauf
pruefe "in_progress → failure" "state=failure" "$(letzter_status)"
pruefe "nichts gezogen" 0 "$(pulls)"
neu "$ABBILDER"; echo '[{"state":"success"}]' > "$STUB/statuses.json"; lauf
pruefe "success: kein Status" "" "$(cat "$STUB/gemeldet.log")"

echo "15. unzulässige Version: abgelehnt"
neu ""
echo '[{"id":7,"ref":"v1;rm","payload":{"version":"1.0.0;rm -rf /"}}]' > "$STUB/deployments.json"; lauf
pruefe "Status failure" "state=failure" "$(letzter_status)"
pruefe ".env unverändert" "$ALT" "$(env_von hub LIFELINE_VERSION)"

echo "16. Konfiguration: unbekannter Schlüssel, nichts ausgeführt"
neu ""
echo 'STACK_DIR=$(touch '"$STUB"'/ausgefuehrt)' >> "$STUB/conf"
lauf || true
pruefe "kein Befehl aus der Konfiguration" nein "$( [ -e "$STUB/ausgefuehrt" ] && echo ja || echo nein)"
echo 'FREMD=1' > "$STUB/conf2"
code=0; PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf2" > /dev/null 2>&1 || code=$?
pruefe "unbekannter Schlüssel: Exit 78" 78 "$code"

echo "17. TOKEN_DATEI: unlesbar oder leer bricht ab, kein Rückfall auf den gh-Login"
neu "$ABBILDER"
echo "TOKEN_DATEI=$STUB/gibts-nicht" >> "$STUB/conf"
code=0; PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf" > /dev/null 2>&1 || code=$?
pruefe "fehlende Datei: Exit 78" 78 "$code"
pruefe "fehlende Datei: nichts gemeldet" "" "$(cat "$STUB/gemeldet.log")"
neu "$ABBILDER"
printf '  \n' > "$STUB/token-leer"
echo "TOKEN_DATEI=$STUB/token-leer" >> "$STUB/conf"
code=0; PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf" > /dev/null 2>&1 || code=$?
pruefe "leere Datei: Exit 78" 78 "$code"
neu "$ABBILDER"
echo "geheim" > "$STUB/token"
echo "TOKEN_DATEI=$STUB/token" >> "$STUB/conf"
pruefe "--pruefen nennt Quelle" "Token: aus TOKEN_DATEI" \
  "$(PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf" --pruefen 2>/dev/null | grep '^Token:')"
neu "$ABBILDER"
pruefe "--pruefen ohne Datei: gh-Login" "Token: gh-Login" \
  "$(PATH="$ARBEIT/bin:$PATH" "$AGENT" --conf "$STUB/conf" --pruefen 2>/dev/null | grep '^Token:')"

if [ "$fehler" -gt 0 ]; then
  echo "deploy-agent.test.sh: $fehler Prüfung(en) rot" >&2
  exit 1
fi
echo "deploy-agent.test.sh: alles grün"
