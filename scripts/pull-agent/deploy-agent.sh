#!/usr/bin/env bash
# deploy-agent.sh — Pull-Agent für den Alpha-Server: holt offene GitHub-Deployments ab und rollt
# sie aus (LLH-2354, Vorgänger LFH-602; Betrieb: docs/betrieb/pull-agent.md).
#
# Gegenstück zu .github/workflows/deployment.yml: GitHub legt das Deployment an und setzt es auf
# `queued`, dieser Agent übernimmt. Er läuft minütlich über die User-Units
# pull-agent.{service,timer} und wählt nur nach außen; der Server nimmt nichts an.
#
# Welche Abbilder:
#   - `payload.abbilder` im Deployment ({"hub": "ghcr.io/…@sha256:…", "karten": …, "relais": …});
#   - fehlt es, `abbilder.json` am Release des Tags (jedes Release ab LLH-2214 b);
#   - fehlt beides (älteres Release, typischer Rücksprung): per Tag `:<version>` wie früher. Status
#     und Meldung sagen dann „ohne Herkunftsprüfung“.
# Gibt es Abbilder, prüft der Agent jedes vor dem Ziehen mit `gh attestation verify` gegen
# Workflow `artefakte.yml` und Tag des Release. Scheitert eine Prüfung, zieht er nichts.
#
# Ablauf je Deployment: in_progress melden → Herkunft prüfen → Push-Relais auf dieselbe Version
# (falls vorhanden; laut docs/betrieb/push-relais.md **vor** dem Server) → Version und Abbilder in
# die .env → pull → up → Nachlauf-Hook → Health muss genau diese Version melden und jeder Container
# genau das erwartete Abbild nutzen → success. Schlägt etwas fehl: beide .env zurück, failure.
#
# Usage:
#   deploy-agent.sh [--conf <datei>]            ein Durchgang (das tut der Timer)
#   deploy-agent.sh [--conf <datei>] --status   Stand am Server und die jüngsten Deployments
#   deploy-agent.sh [--conf <datei>] --pruefen  Konfiguration und Werkzeuge prüfen, ohne GitHub zu ändern
#
# Konfiguration: KEY=WERT-Zeilen, Vorlage pull-agent.conf.beispiel. Standard-Ort
# ${XDG_CONFIG_HOME:-~/.config}/lifeline-pull-agent/pull-agent.conf. Die Datei wird gelesen,
# nicht ausgeführt.
set -euo pipefail

VERSION_MUSTER='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$'
DIGEST_MUSTER='@sha256:[0-9a-f]{64}$'
SCHLUESSEL=(REPO UMGEBUNG STACK_DIR HUB_DIENST KARTEN_DIENST HEALTH_URL HEALTH_RESOLVE
            OEFFENTLICHE_URL HEALTH_WARTEN_SEK RELAIS_DIR RELAIS_DIENST RELAIS_STATUS_URL
            RELAIS_RESOLVE NACHHER MELDER TOKEN_DATEI LOCK_DATEI)

# ── Konfiguration ────────────────────────────────────────────────────────────────────────────
KONF="${XDG_CONFIG_HOME:-$HOME/.config}/lifeline-pull-agent/pull-agent.conf"
MODUS=""
while [ $# -gt 0 ]; do
    case "$1" in
        --conf) KONF="${2:?--conf braucht eine Datei}"; shift 2 ;;
        --status|--pruefen) MODUS="$1"; shift ;;
        *) sed -n '2,29p' "$0"; exit 64 ;;
    esac
done

REPO="rubenvitt/lifeline-hub"
UMGEBUNG="alpha"
STACK_DIR=""
HUB_DIENST="lifeline-hub"
KARTEN_DIENST="karten-service"
HEALTH_URL=""
HEALTH_RESOLVE=""
OEFFENTLICHE_URL=""
HEALTH_WARTEN_SEK=120
RELAIS_DIR=""
RELAIS_DIENST="push-relais"
RELAIS_STATUS_URL=""
RELAIS_RESOLVE=""
NACHHER=""
MELDER=""
TOKEN_DATEI=""
LOCK_DATEI="${XDG_RUNTIME_DIR:-/tmp}/lifeline-pull-agent.lock"

konf_lesen() {
    [ -r "$KONF" ] || { echo "Konfiguration $KONF fehlt oder ist nicht lesbar" >&2; exit 78; }
    local zeile name wert bekannt s
    while IFS= read -r zeile || [ -n "$zeile" ]; do
        zeile="${zeile%$'\r'}"
        [[ "$zeile" =~ ^[[:space:]]*(#|$) ]] && continue
        if ! [[ "$zeile" =~ ^([A-Z_]+)=(.*)$ ]]; then
            echo "Konfiguration: unlesbare Zeile '$zeile'" >&2; exit 78
        fi
        name="${BASH_REMATCH[1]}" wert="${BASH_REMATCH[2]}"
        bekannt=0
        for s in "${SCHLUESSEL[@]}"; do [ "$s" = "$name" ] && bekannt=1; done
        [ "$bekannt" = 1 ] || { echo "Konfiguration: unbekannter Schlüssel $name" >&2; exit 78; }
        printf -v "$name" '%s' "$wert"
    done < "$KONF"
    [ -n "$STACK_DIR" ] || { echo "Konfiguration: STACK_DIR fehlt" >&2; exit 78; }
    [ -n "$HEALTH_URL" ] || { echo "Konfiguration: HEALTH_URL fehlt" >&2; exit 78; }
    [[ "$HEALTH_WARTEN_SEK" =~ ^[0-9]+$ ]] || { echo "Konfiguration: HEALTH_WARTEN_SEK ist keine Zahl" >&2; exit 78; }
    [[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "Konfiguration: REPO '$REPO' ist kein owner/name" >&2; exit 78; }
}
konf_lesen

ENV_DATEI="$STACK_DIR/.env"
RELAIS_ENV="${RELAIS_DIR:+$RELAIS_DIR/.env}"
# Erlaubte Abbilder je Schlüssel: nur die eigenen des Repos, nie ein fremder Name.
BASIS="ghcr.io/${REPO,,}"
declare -A ABBILD_NAME=([hub]="$BASIS" [karten]="$BASIS-karten-service" [relais]="$BASIS-push-relais")
SIGNER="$REPO/.github/workflows/artefakte.yml"

# Ist TOKEN_DATEI gesetzt, muss sie ein Token liefern. Kein stiller Rückfall auf den gh-Login.
TOKEN_QUELLE="gh-Login"
if [ -n "$TOKEN_DATEI" ]; then
    [ -r "$TOKEN_DATEI" ] || { echo "Konfiguration: TOKEN_DATEI $TOKEN_DATEI fehlt oder ist nicht lesbar" >&2; exit 78; }
    GH_TOKEN="$(tr -d '[:space:]' < "$TOKEN_DATEI")"
    [ -n "$GH_TOKEN" ] || { echo "Konfiguration: TOKEN_DATEI $TOKEN_DATEI ist leer" >&2; exit 78; }
    export GH_TOKEN
    TOKEN_QUELLE="aus TOKEN_DATEI"
fi

# ── Werkzeuge ────────────────────────────────────────────────────────────────────────────────
compose() { docker compose --project-directory "$STACK_DIR" -f "$STACK_DIR/docker-compose.yml" "$@"; }
relais_compose() { docker compose --project-directory "$RELAIS_DIR" -f "$RELAIS_DIR/docker-compose.yml" "$@"; }
log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
melden() { [ -n "$MELDER" ] && [ -x "$MELDER" ] && "$MELDER" "$1" > /dev/null 2>&1 || true; }

env_wert() { sed -n "s/^$1=//p" "${2:-$ENV_DATEI}" | tail -1; }
env_setzen() {  # name wert [datei]
    # Atomar ersetzen, damit ein Abbruch nie eine halbe .env hinterlässt.
    local datei="${3:-$ENV_DATEI}" tmp; tmp="$(mktemp "$datei.XXXXXX")"
    if grep -q "^$1=" "$datei"; then
        awk -v n="$1" -v w="$2" 'index($0, n "=") == 1 { print n "=" w; next } { print }' "$datei" > "$tmp"
    else
        cat "$datei" > "$tmp"; printf '%s=%s\n' "$1" "$2" >> "$tmp"
    fi
    chmod 600 "$tmp"; mv "$tmp" "$datei"
}
env_entfernen() {  # name [datei]
    local datei="${2:-$ENV_DATEI}" tmp
    grep -q "^$1=" "$datei" || return 0
    tmp="$(mktemp "$datei.XXXXXX")"
    grep -v "^$1=" "$datei" > "$tmp" || true
    chmod 600 "$tmp"; mv "$tmp" "$datei"
}

status_melden() {  # id state beschreibung [environment_url]
    local args=(-f "state=$2" -f "description=${3:0:140}")
    [ -n "${4:-}" ] && args+=(-f "environment_url=$4")
    gh api "repos/$REPO/deployments/$1/statuses" "${args[@]}" \
        -H 'Accept: application/vnd.github+json' > /dev/null
}

# ── Abbilder bestimmen und prüfen ────────────────────────────────────────────────────────────
# Setzt ABBILDER (kompaktes JSON-Objekt oder leer) und QUELLE (payload | release | "").
# Rückgabe 1 mit FEHLER, wenn sich das nicht sicher sagen lässt (dann wird nichts angefasst).
ABBILDER="" QUELLE="" FEHLER=""
abbilder_bestimmen() {  # roh_payload version
    local roh="$1" version="$2" antwort
    if [ -n "$roh" ]; then
        ABBILDER="$roh" QUELLE="payload"; return 0
    fi
    # Release ansehen: 404 heißt „kein Release zu diesem Tag“ und damit Weg per Tag; jeder andere
    # Fehler (Netz, Rate-Limit) darf nicht still zum ungeprüften Weg führen.
    if ! antwort="$(gh api "repos/$REPO/releases/tags/v$version" \
                      --jq '[.assets[].name] | index("abbilder.json") != null' 2>&1)"; then
        if grep -q 'HTTP 404' <<< "$antwort"; then return 0; fi
        FEHLER="Release v$version nicht abrufbar"; return 1
    fi
    [ "$antwort" = true ] || return 0
    if ! ABBILDER="$(gh release download "v$version" --repo "$REPO" --pattern abbilder.json --output - 2>/dev/null)"; then
        ABBILDER=""; FEHLER="abbilder.json von v$version nicht ladbar"; return 1
    fi
    QUELLE="release"
}

abbilder_gueltig() {  # json → 0 oder FEHLER
    local json="$1" schl wert
    if ! jq -e 'type == "object" and has("hub") and all(keys[]; IN("hub", "karten", "relais"))
                and all(.[]; type == "string")' <<< "$json" > /dev/null 2>&1; then
        FEHLER="Abbilder unlesbar oder unbekannter Schlüssel"; return 1
    fi
    while IFS=$'\t' read -r schl wert; do
        if ! [[ "$wert" =~ ^${ABBILD_NAME[$schl]//./\\.}$DIGEST_MUSTER ]]; then
            FEHLER="Abbild für $schl ist nicht ${ABBILD_NAME[$schl]}@sha256:…"; return 1
        fi
    done < <(jq -r 'to_entries[] | [.key, .value] | @tsv' <<< "$json")
}

abbild() { [ -n "$ABBILDER" ] && jq -r --arg k "$1" '.[$k] // empty' <<< "$ABBILDER" || true; }

attestation_moeglich() {
    # `gh attestation` gibt es ab gh 2.49, `--source-ref` erst später. Ein älteres gh darf nicht
    # dazu führen, dass ungeprüft ausgerollt wird.
    gh attestation verify --help 2>/dev/null | grep -q -- '--source-ref'
}

herkunft_pruefen() {  # version → 0 oder FEHLER
    local version="$1" schl ref
    attestation_moeglich || { FEHLER="gh kann keine Herkunft prüfen (gh attestation, --source-ref fehlt)"; return 2; }
    for schl in hub karten relais; do
        ref="$(abbild "$schl")"
        [ -n "$ref" ] || continue
        if ! gh attestation verify "oci://$ref" --repo "$REPO" --signer-workflow "$SIGNER" \
                --source-ref "refs/tags/v$version" --deny-self-hosted-runners > /dev/null 2>&1; then
            FEHLER="Herkunft von $schl nicht bestätigt"; return 1
        fi
    done
}

# ── Gesundheit ───────────────────────────────────────────────────────────────────────────────
app_gesund() {  # erwartete Version
    # -k nur, wenn der Name per HEALTH_RESOLVE lokal gebogen ist (über den eigenen Proxy); dann
    # prüft der Proxy das Zertifikat selbst.
    local ende=$((SECONDS + HEALTH_WARTEN_SEK)) antwort args=()
    [ -n "$HEALTH_RESOLVE" ] && args=(-k --resolve "$HEALTH_RESOLVE")
    while :; do
        antwort="$(curl -fsS --max-time 5 "${args[@]}" "$HEALTH_URL" 2>/dev/null || true)"
        if [ -n "$antwort" ] && [ "$(jq -r '.status + " " + .version' <<< "$antwort" 2>/dev/null)" = "ok $1" ]; then
            return 0
        fi
        [ $SECONDS -lt $ende ] || break
        sleep 3
    done
    antwort="$(tr -s '[:space:]' ' ' <<< "${antwort:-keine}")"
    log "Health nach ${HEALTH_WARTEN_SEK}s nicht ok für $1, letzte Antwort: ${antwort:0:160}"
    return 1
}

laeuft_mit() {  # compose-funktion dienst ref → 0, wenn der Container genau dieses Abbild nutzt
    local cid soll ist
    cid="$("$1" ps -q "$2" 2>/dev/null | head -1)"
    [ -n "$cid" ] || { log "$2: kein Container"; return 1; }
    soll="$(docker image inspect --format '{{.Id}}' "$3" 2>/dev/null)" || { log "$2: Abbild $3 fehlt lokal"; return 1; }
    ist="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null)"
    [ "$soll" = "$ist" ] || { log "$2: läuft mit $ist statt $3 ($soll)"; return 1; }
}

hub_ref() { local r; r="$(env_wert LIFELINE_ABBILD)"; echo "${r:-${ABBILD_NAME[hub]}:$(env_wert LIFELINE_VERSION)}"; }
karten_ref() { local r; r="$(env_wert KARTEN_ABBILD)"; echo "${r:-${ABBILD_NAME[karten]}:$(env_wert LIFELINE_VERSION)}"; }
relais_ref() {
    local r; r="$(env_wert RELAIS_ABBILD "$RELAIS_ENV")"
    echo "${r:-${ABBILD_NAME[relais]}:$(env_wert RELAIS_VERSION "$RELAIS_ENV")}"
}

stack_gesund() {  # version
    app_gesund "$1" || return 1
    laeuft_mit compose "$HUB_DIENST" "$(hub_ref)" || return 1
    if [ -n "$KARTEN_DIENST" ]; then laeuft_mit compose "$KARTEN_DIENST" "$(karten_ref)" || return 1; fi
}

karten_antwortet() {
    # Nur ein Hinweis: ein karten-service ohne Antwort hält das Ausrollen nicht auf.
    [ -n "$KARTEN_DIENST" ] || return 0
    compose exec -T "$KARTEN_DIENST" bash -c \
        'exec 3<>/dev/tcp/127.0.0.1/8088 && printf "GET /healthz HTTP/1.0\r\n\r\n" >&3 && cat <&3' \
        2>/dev/null | tail -1 | grep -qx ok
}

relais_gesund() {
    local ende=$((SECONDS + HEALTH_WARTEN_SEK)) args=()
    [ -n "$RELAIS_RESOLVE" ] && args=(-k --resolve "$RELAIS_RESOLVE")
    while :; do
        if laeuft_mit relais_compose "$RELAIS_DIENST" "$(relais_ref)" 2>/dev/null &&
           { [ -z "$RELAIS_STATUS_URL" ] ||
             curl -fsS --max-time 5 "${args[@]}" "$RELAIS_STATUS_URL" 2>/dev/null | jq -e .version > /dev/null 2>&1; }; then
            return 0
        fi
        [ $SECONDS -lt $ende ] || break
        sleep 2
    done
    log "Push-Relais nach ${HEALTH_WARTEN_SEK}s nicht gesund ($(relais_ref))"
    return 1
}

# ── Ausrollen ────────────────────────────────────────────────────────────────────────────────
relais_ausrollen() {  # version — 0 auch dann, wenn es für sie kein Relais-Abbild gibt
    local version="$1" ref
    [ -n "$RELAIS_ENV" ] && [ -f "$RELAIS_ENV" ] || return 0
    ref="$(abbild relais)"
    if [ -n "$ref" ]; then
        [ "$(env_wert RELAIS_ABBILD "$RELAIS_ENV")" = "$ref" ] && return 0
        env_setzen RELAIS_VERSION "$version" "$RELAIS_ENV"
        env_setzen RELAIS_ABBILD "$ref" "$RELAIS_ENV"
    else
        if [ "$(env_wert RELAIS_VERSION "$RELAIS_ENV")" = "$version" ] && [ -z "$(env_wert RELAIS_ABBILD "$RELAIS_ENV")" ]; then
            return 0
        fi
        if ! docker manifest inspect "${ABBILD_NAME[relais]}:$version" > /dev/null 2>&1; then
            log "kein ${ABBILD_NAME[relais]}:$version, Relais bleibt auf $(relais_ref)"
            return 0
        fi
        env_setzen RELAIS_VERSION "$version" "$RELAIS_ENV"
        env_entfernen RELAIS_ABBILD "$RELAIS_ENV"
    fi
    # Läuft im Bedingungsteil von `if ausrollen`: dort greift `set -e` nicht, also ausdrücklich.
    relais_compose pull || return 1
    relais_compose up -d --remove-orphans || return 1
    relais_gesund
}

relais_zurueck() {
    [ -n "$RELAIS_ENV" ] && [ -f "$RELAIS_ENV.vorher" ] || return 0
    if cmp -s "$RELAIS_ENV.vorher" "$RELAIS_ENV"; then rm -f "$RELAIS_ENV.vorher"; return 0; fi
    mv "$RELAIS_ENV.vorher" "$RELAIS_ENV"
    relais_compose up -d --remove-orphans || true
    relais_gesund || log "Push-Relais nach Rücksprung nicht gesund"
}

ausrollen() {  # version
    local version="$1" ref
    # Relais zuerst (siehe Kopf). Scheitert es, kommt die App gar nicht erst dran.
    relais_ausrollen "$version" || return 1
    env_setzen LIFELINE_VERSION "$version"
    ref="$(abbild hub)"
    if [ -n "$ref" ]; then env_setzen LIFELINE_ABBILD "$ref"; else env_entfernen LIFELINE_ABBILD; fi
    ref="$(abbild karten)"
    if [ -n "$ref" ]; then env_setzen KARTEN_ABBILD "$ref"; else env_entfernen KARTEN_ABBILD; fi
    compose pull || return 1
    compose up -d --remove-orphans || return 1
    if [ -n "$NACHHER" ]; then "$NACHHER" || log "Nachlauf $NACHHER meldet einen Fehler"; fi
    stack_gesund "$version"
}

aufraeumen() { rm -f "$ENV_DATEI.vorher"; [ -z "$RELAIS_ENV" ] || rm -f "$RELAIS_ENV.vorher"; }

durchgang() {
    local zeile id ref version roh zustand alt weg rc
    zeile="$(gh api "repos/$REPO/deployments?environment=$UMGEBUNG&per_page=1" \
             --jq '.[0] // empty | [.id, .ref, (.payload.version // ""), (.payload.abbilder // "" | if type == "string" then . else tojson end)] | @tsv')"
    [ -n "$zeile" ] || return 0
    IFS=$'\t' read -r id ref version roh <<< "$zeile"

    zustand="$(gh api "repos/$REPO/deployments/$id/statuses?per_page=1" --jq '.[0].state // "pending"')"
    case "$zustand" in
        queued|pending) ;;
        in_progress)
            # Wir halten das Lock, ein in_progress kann also nur von einem abgebrochenen
            # Durchgang stammen. Nicht blind wiederholen: melden und stehen lassen.
            status_melden "$id" failure "Agent wurde während des Ausrollens abgebrochen, Stand prüfen"
            melden "lifeline-hub: Deployment $ref hing in in_progress und ist jetzt failure. Stand prüfen: deploy-agent.sh --status"
            return 0 ;;
        *) return 0 ;;
    esac

    # Zweite Prüfung nach der in deployment.yml: der Wert landet in .env und im Abbild-Tag.
    [ -n "$version" ] || version="${ref#v}"
    if ! [[ "$version" =~ $VERSION_MUSTER ]]; then
        status_melden "$id" failure "unzulässige Version '${version:0:40}', abgelehnt"
        return 0
    fi

    alt="$(env_wert LIFELINE_VERSION)"
    status_melden "$id" in_progress "rollt $version aus (vorher $alt)"

    # Alles, was ablehnen kann, kommt vor die erste Änderung am Server.
    ABBILDER="" QUELLE="" FEHLER=""
    rc=0
    abbilder_bestimmen "$roh" "$version" || rc=$?
    if [ "$rc" = 0 ] && [ -n "$ABBILDER" ]; then abbilder_gueltig "$ABBILDER" || rc=$?; fi
    if [ "$rc" = 0 ] && [ -n "$ABBILDER" ]; then herkunft_pruefen "$version" || rc=$?; fi
    if [ "$rc" != 0 ]; then
        local zustand_neu=failure; [ "$rc" = 2 ] && zustand_neu=error
        status_melden "$id" "$zustand_neu" "$version abgelehnt: $FEHLER"
        log "Deployment $id: $version abgelehnt: $FEHLER"
        melden "⛔ lifeline-hub $version nicht ausgerollt: $FEHLER. $alt läuft weiter."
        return 0
    fi
    if [ -n "$ABBILDER" ]; then weg="per Digest, Herkunft geprüft"; else weg="per Tag, ohne Herkunftsprüfung"; fi

    cp -p "$ENV_DATEI" "$ENV_DATEI.vorher"
    [ -n "$RELAIS_ENV" ] && [ -f "$RELAIS_ENV" ] && cp -p "$RELAIS_ENV" "$RELAIS_ENV.vorher"
    log "Deployment $id: $alt → $version ($weg${QUELLE:+, Abbilder aus $QUELLE})"

    if ausrollen "$version"; then
        local hinweis=""
        karten_antwortet || hinweis=" (karten-service antwortet nicht)"
        if [ -n "$RELAIS_ENV" ] && [ -f "$RELAIS_ENV" ]; then
            hinweis+=" (Relais $(env_wert RELAIS_VERSION "$RELAIS_ENV"))"
        fi
        aufraeumen
        status_melden "$id" success "$version läuft, $weg$hinweis" "$OEFFENTLICHE_URL"
        log "Deployment $id: $version läuft, $weg$hinweis"
        melden "✅ lifeline-hub $version ausgerollt, $weg$hinweis"
    else
        log "Deployment $id: $version gescheitert, zurück auf $alt"
        # Die ganze .env zurück, nicht nur die Version: auch die Abbilder kehren wieder.
        mv "$ENV_DATEI.vorher" "$ENV_DATEI"
        relais_zurueck
        compose up -d --remove-orphans || true
        if stack_gesund "$alt"; then
            status_melden "$id" failure "$version nicht gesund, zurück auf $alt"
            melden "⚠️ lifeline-hub $version gescheitert, $alt läuft wieder. Log: journalctl --user -u pull-agent"
        else
            status_melden "$id" error "$version nicht gesund, Rücksprung auf $alt auch nicht"
            melden "🚨 lifeline-hub: $version UND Rücksprung auf $alt nicht gesund, Seite ist unten"
        fi
    fi
}

case "$MODUS" in
    --status)
        echo "Server:  LIFELINE_VERSION=$(env_wert LIFELINE_VERSION)  $(hub_ref)"
        if [ -n "$RELAIS_ENV" ] && [ -f "$RELAIS_ENV" ]; then
            echo "Relais:  RELAIS_VERSION=$(env_wert RELAIS_VERSION "$RELAIS_ENV")  $(relais_ref)"
        fi
        args=(); [ -n "$HEALTH_RESOLVE" ] && args=(-k --resolve "$HEALTH_RESOLVE")
        curl -fsS --max-time 5 "${args[@]}" "$HEALTH_URL" || echo "Health: keine Antwort"
        echo
        gh api "repos/$REPO/deployments?environment=$UMGEBUNG&per_page=3" --jq '.[] | "\(.id)\t\(.ref)\t\(.created_at)"' |
        while IFS=$'\t' read -r id ref am; do
            printf '%s  %-22s %s  %s\n' "$id" "$ref" "$am" \
                "$(gh api "repos/$REPO/deployments/$id/statuses?per_page=1" --jq '.[0] | "\(.state): \(.description)"')"
        done ;;
    --pruefen)
        ok=0
        for w in gh docker jq curl flock awk; do
            command -v "$w" > /dev/null 2>&1 || { echo "FEHLT: $w"; ok=1; }
        done
        echo "Token: $TOKEN_QUELLE"
        attestation_moeglich && echo "gh attestation: ok" || { echo "FEHLT: gh mit 'attestation verify --source-ref' (gh aktualisieren)"; ok=1; }
        [ -f "$STACK_DIR/docker-compose.yml" ] && [ -f "$ENV_DATEI" ] || { echo "FEHLT: $STACK_DIR/docker-compose.yml oder .env"; ok=1; }
        grep -q 'LIFELINE_ABBILD' "$STACK_DIR/docker-compose.yml" 2>/dev/null || { echo "FEHLT: \${LIFELINE_ABBILD:-…} in $STACK_DIR/docker-compose.yml"; ok=1; }
        if [ -n "$RELAIS_ENV" ]; then
            grep -q 'RELAIS_ABBILD' "$RELAIS_DIR/docker-compose.yml" 2>/dev/null || { echo "FEHLT: \${RELAIS_ABBILD:-…} in $RELAIS_DIR/docker-compose.yml"; ok=1; }
        fi
        gh api "repos/$REPO/deployments?environment=$UMGEBUNG&per_page=1" --jq length > /dev/null 2>&1 || { echo "FEHLT: Lesezugriff auf Deployments von $REPO"; ok=1; }
        [ "$ok" = 0 ] && echo "Konfiguration $KONF: ok"
        exit "$ok" ;;
    "")
        exec 9> "$LOCK_DATEI"
        flock -n 9 || exit 0
        durchgang ;;
esac
