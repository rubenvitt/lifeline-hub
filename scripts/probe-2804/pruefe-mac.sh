#!/usr/bin/env bash
# Wegwerf LLH-2804: Update von Beta 3 auf einem echten Mac.
set -uo pipefail
mkdir -p aus srv; exec > >(tee aus/protokoll.txt) 2>&1
ALT="/Applications/Lifeline Hub.app"; NEU="/Applications/Lageline.app"; ID=dev.rubeen.lifeline.desktop
KONF="$HOME/Library/Application Support/$ID"; FEHLER=0
ok() { echo "  ok      $1"; }; nein() { echo "  FEHLER  $1"; FEHLER=$((FEHLER+1)); }
pruefe() { if eval "$2"; then ok "$1"; else nein "$1"; fi; }
bild() { screencapture -x "aus/$1.png"; }
swiftc -o /tmp/n - <<'S'
import Foundation
for p in CommandLine.arguments.dropFirst() { print(FileManager.default.displayName(atPath: p)) }
S
bash scripts/probe-2804/zertifikat.sh srv
sudo security authorizationdb write com.apple.trust-settings.admin allow
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain srv/ca.pem
ARCHIV="$(ls pakete/neu/*.app.tar.gz)"
node scripts/probe-2804/server.mjs srv "$ARCHIV" "$ARCHIV.sig" darwin-aarch64 & sleep 2
curl -sS https://localhost:8443/api/shell; echo
gh release download v1.0.0-beta.3 -R rubenvitt/lifeline-hub -p '*macos-arm64.app.tar.gz' -D dl
mkdir -p q-beta3 q-alt q-neu; tar xzf dl/*.tar.gz -C q-beta3; tar xzf pakete/alt/*.app.tar.gz -C q-alt; tar xzf "$ARCHIV" -C q-neu
ls -d q-*/*.app; /usr/libexec/PlistBuddy -c Print "q-neu/Lageline.app/Contents/Info.plist" | grep -i 'name\|ident\|version'
staende() { grep '"ls"' srv/server.log 2>/dev/null; }
beende() { osascript -e "tell application id \"$ID\" to quit" 2>/dev/null; sleep 4; pkill -f MacOS/lifeline-desktop; sleep 1; }
anfang() { # $1 Bündel der alten App
  beende; rm -rf "$ALT" "$NEU" ~/.Trash/Lifeline* "$KONF" ~/Library/WebKit/$ID ~/Library/HTTPStorages/$ID* ~/Library/Caches/$ID; rm -f srv/update-an srv/server.log
  cp -R "$1" "$ALT"; mkdir -p "$KONF"
  echo '{"server":"https://localhost:8443/","bekannt":["https://localhost:8443/"],"vertraege":{"https://localhost:8443":2}}' > "$KONF/verbindung.json"
  defaults write com.apple.dock persistent-apps -array; defaults write com.apple.dock recent-apps -array; killall Dock; sleep 3
  open "$ALT"; sleep 12
  osascript <<'A' >/dev/null
tell application "System Events" to tell process "Dock"
  set e to first UI element of list 1 whose name is "Lifeline Hub"
  perform action "AXShowMenu" of e
  delay 1
  click menu item "Options" of menu 1 of e
  delay 1
  click menu item "Keep in Dock" of menu 1 of menu item "Options" of menu 1 of e
end tell
A
  sleep 8; echo "vorher:"; staende; pruefe "Anmeldung vor dem Update gesetzt" '[ -n "$(staende)" ]'
  VORHER_S="$(staende | tail -1 | sed 's/.*"sitzung":"\([^"]*\).*/\1/')"; VORHER_L="$(staende | tail -1 | sed 's/.*"ls":"\([^"]*\).*/\1/')"
}
gleich() { # $1 erwarteter Pfad
  echo "nachher:"; staende; ls -d /Applications/L*.app; ps -axo args | grep '[M]acOS/lifeline-desktop'
  pruefe "genau eine App in Programme" '[ "$(ls -d /Applications/Lifeline* /Applications/Lageline* 2>/dev/null | wc -l | tr -d " ")" = 1 ]'
  pruefe "Name im Finder ist Lageline ($(/tmp/n "$1"))" '[ "$(/tmp/n "'"$1"'")" = Lageline ]'
  pruefe "läuft vom erwarteten Ort" 'ps -axo args | grep -q "^'"$1"'/Contents/MacOS/lifeline-desktop"'
  pruefe "ein Programm läuft" '[ "$(ps -axo args | grep -c "^/Applications/.*MacOS/lifeline-desktop")" = 1 ]'
  L="$(staende | tail -1)"
  pruefe "neue App hat geladen" '[ "$(staende | wc -l)" -ge 2 ]'
  pruefe "Anmeldung erhalten ($VORHER_S)" 'echo "$L" | grep -q "\"sitzung\":\"$VORHER_S\""'
  pruefe "lokale Einstellung erhalten ($VORHER_L)" 'echo "$L" | grep -q "\"ls\":\"$VORHER_L\",\"neu\":\"false\""'
  pruefe "Server gespeichert" 'grep -q localhost:8443 "$KONF/verbindung.json"'
  osascript -e 'tell application "System Events" to tell process "Dock" to get name of every UI element of list 1'
  osascript -e 'tell application "System Events" to get name of first application process whose frontmost is true'
}
version() { /usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$1/Contents/Info.plist"; }

echo; echo "######## A: echter Updater (Testbau auf dem Code von Beta 3)"
anfang "q-alt/Lifeline Hub.app"; bild A-1-vorher; beende; touch srv/update-an; open "$ALT"
for i in $(seq 1 20); do sleep 2; [ "$(version "$ALT")" = 1.0.0-beta.4 ] && break; done; sleep 12
grep '"update"' srv/server.log
pruefe "Version nach dem Update ist beta.4" '[ "$(version "$ALT")" = 1.0.0-beta.4 ]'
gleich "$ALT"; osascript -e "tell application id \"$ID\" to activate"; sleep 2; bild A-2-nachher
open /Applications; sleep 3; osascript -e 'tell application "Finder" to select (every item of folder "Applications" of startup disk whose name starts with "Lifeline Hub")'; sleep 2; bild A-3-finder; osascript -e 'tell application "Finder" to close every window'
open 'lifeline://verbinden?server=https%3A%2F%2Flocalhost%3A8443'; sleep 3; pruefe "lifeline:// öffnet Lageline" '[ "$(ps -axo args | grep -c "^/Applications/.*MacOS/lifeline-desktop")" = 1 ]'

echo; echo "######## B: veröffentlichte Beta 3, Tausch wie der Updater"
anfang "q-beta3/Lifeline Hub.app"; beende; cp -R q-neu/Lageline.app /tmp/tausch.app
python3 - "$ALT" /tmp/tausch.app <<'P'
import ctypes,sys
print("swap",ctypes.CDLL(None).renamex_np(sys.argv[1].encode(),sys.argv[2].encode(),2))
P
touch "$ALT"; open -n -g "$ALT"; sleep 15; gleich "$ALT"

echo; echo "######## C: veröffentlichte Beta 3, Lageline aus dem Disk-Image daneben gelegt"
anfang "q-beta3/Lifeline Hub.app"; beende
hdiutil attach -nobrowse -mountpoint /tmp/dmg pakete/neu/*.dmg >/dev/null; ls /tmp/dmg; cp -R /tmp/dmg/Lageline.app /Applications/; hdiutil detach /tmp/dmg >/dev/null
open "$NEU"; sleep 15; gleich "$NEU"; ls ~/.Trash 2>&1
bild C-2-nachher
echo; echo "######## D: aktualisiertes Bündel, nur anders geschrieben"
beende; rm -rf "$NEU" "$ALT" ~/.Trash/*; cp -R q-neu/Lageline.app "/Applications/Lifeline hub.app"; open "/Applications/Lifeline hub.app"; sleep 12
ls -d /Applications/L*.app; ls ~/.Trash; pruefe "App bleibt liegen und läuft" '[ -d "/Applications/Lifeline hub.app/Contents" ] && ps -axo args | grep -q "^/Applications/Lifeline hub.app/Contents/MacOS/lifeline-desktop"'
pruefe "Papierkorb leer" '[ -z "$(ls ~/.Trash)" ]'; beende; rm -rf "/Applications/Lifeline hub.app"
tail -5 ~/Library/Logs/$ID/*.log
echo; echo "Fehler: $FEHLER"; [ "$FEHLER" = 0 ]
