#!/usr/bin/env bash
# Wegwerf LLH-2804: Testbau „alt“ (Code von Beta 3, Testschlüssel, lokales Manifest, stimmt selbst zu)
# und „neu“ (dieser Branch als 1.0.0-beta.4, mit dem Testschlüssel signiert).
set -euo pipefail
ZIEL="$1"; BUNDLES="$2"; ROOT="$PWD"; mkdir -p pakete
export MSYS2_ENV_CONV_EXCL="TAURI_SIGNING_;UPDATER_SIGNATUR_" UPDATER_SIGNATUR_PASSWORT=probe
export CARGO_TARGET_DIR="$ROOT/target"; command -v cygpath >/dev/null && CARGO_TARGET_DIR="$(cygpath -m "$CARGO_TARGET_DIR")"
cargo run -q --locked -p updater-signatur -- schluessel-erzeugen | tr -d '\r' > "$RUNNER_TEMP/paar.txt"
UPDATER_SIGNATUR_SCHLUESSEL="$(sed -n 2p "$RUNNER_TEMP/paar.txt")"; export UPDATER_SIGNATUR_SCHLUESSEL
PK="$(sed -n 5p "$RUNNER_TEMP/paar.txt")"; echo "$PK" > "$RUNNER_TEMP/probe.pub"
TMPK="$RUNNER_TEMP/wegwerf.key"; command -v cygpath >/dev/null && TMPK="$(cygpath -m "$TMPK")"
TAURI="npx --yes @tauri-apps/cli@2.12.0"
$TAURI signer generate --ci -p probe -w "$TMPK" -f >/dev/null
export TAURI_SIGNING_PRIVATE_KEY="$TMPK" TAURI_SIGNING_PRIVATE_KEY_PASSWORD=probe
B="target/$ZIEL/release/bundle"
bau() { ( cd "$1/src-tauri" && $TAURI build --ci --target "$ZIEL" --bundles "$BUNDLES" ); }
sammle() { mkdir -p "pakete/$1"; for f in "$B"/macos/*.app.tar.gz "$B"/dmg/*.dmg "$B"/nsis/*-setup.exe; do [ -f "$f" ] && cp "$f" "pakete/$1/"; done; rm -rf "$B"; ls -la "pakete/$1"; }

git fetch -q --depth 1 origin refs/tags/v1.0.0-beta.3:refs/tags/v1.0.0-beta.3
git worktree add -f alt v1.0.0-beta.3
echo "$PK" > alt/src-tauri/updater-schluessel.pub
node - <<'N'
const fs = require('node:fs'); let p = 'alt/src-tauri/src/update.rs', s = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const ers = (a, b) => { if (!s.includes(a)) throw new Error('fehlt: ' + a); s = s.replace(a, () => b); };
ers('https://github.com/rubenvitt/lifeline-hub/releases/download/desktop-beta/latest.json', 'http://127.0.0.1:8099/latest.json');
ers('Ok(Some(update)) => anbieten(app, update, sperre),', `Ok(Some(update)) => { drop(sperre); match update.download(|_, _| {}, || {}).await {
  Ok(p) => match update.install(p) { Ok(()) => app.restart(), Err(e) => log::error!("install {e}") }, Err(e) => log::error!("download {e}") } }`);
fs.writeFileSync(p, '#![allow(dead_code)]\n' + s);
p = 'alt/src-tauri/tauri.conf.json'; const k = JSON.parse(fs.readFileSync(p)); k.plugins.updater.dangerousInsecureTransportProtocol = true; fs.writeFileSync(p, JSON.stringify(k));
p = 'Cargo.toml'; s = fs.readFileSync(p, 'utf8'); const t = s.replace(/(\[workspace\.package\]\r?\n(?:(?!\[).*\r?\n)*?version = ")[^"]+/, '$11.0.0-beta.4');
if (t === s) throw new Error('Version'); fs.writeFileSync(p, t);
N
bau alt; sammle alt
bau .; sammle neu
cargo run -q -p updater-signatur -- signiere --version 1.0.0-beta.4 --oeffentlich "$RUNNER_TEMP/probe.pub" "$(ls pakete/neu/*.app.tar.gz pakete/neu/*-setup.exe 2>/dev/null | head -1)"
ls -la pakete/*
