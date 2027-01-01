#!/usr/bin/env bash
# Wegwerf-Probe LLH-2804 (macOS).
set -uo pipefail
mkdir -p aus
exec > >(tee aus/protokoll.txt) 2>&1
ALT="/Applications/Lifeline Hub.app"; NEU="/Applications/Lageline.app"
ID=dev.rubeen.lifeline.desktop
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
sw_vers
bild() { screencapture -x "aus/$1.png" || echo "kein Bild $1"; }
namen() {
  echo "--- $1"
  ls -d /Applications/L*.app
  cat > /tmp/n.swift <<'S'
import Foundation
for p in CommandLine.arguments.dropFirst() where FileManager.default.fileExists(atPath: p) {
  print(p, "=> Anzeigename:", FileManager.default.displayName(atPath: p))
}
S
  [ -x /tmp/n ] || swiftc -o /tmp/n /tmp/n.swift
  /tmp/n "$ALT" "$NEU"
  echo "laufend:"; ps -axo pid,args | grep '[l]ifeline-desktop' || echo "  nichts"
  lsappinfo list 2>/dev/null | grep -A3 -i 'lifeline\|lageline' | head -12
  echo "Dock:"; osascript -e 'tell application "System Events" to tell process "Dock" to get name of every UI element of list 1' 2>&1
  defaults read com.apple.dock persistent-apps 2>/dev/null | grep '_CFURLString"\|file-label' 
}
neustart_dock() { killall Dock; sleep 4; }
tausche() { # wie tauri-plugin-updater 2.14.1: renamex_np(RENAME_SWAP) am alten Pfad
python3 - "$1" "$2" <<'P'
import ctypes,sys,os
l=ctypes.CDLL(None,use_errno=True)
r=l.renamex_np(sys.argv[1].encode(),sys.argv[2].encode(),2)
print("swap",r,os.strerror(ctypes.get_errno()) if r else "ok")
P
}
baue_neu() { # $1 Ziel, $2 Variante: M1 (Name) oder M2 (nur Anzeigename)
  rm -rf "$1"; cp -R "$QUELLE" "$1"
  local P="$1/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c "Set :CFBundleName Lageline" "$P"
  if [ "$2" = M1 ]; then
    /usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Lageline" "$P"
  else
    /usr/libexec/PlistBuddy -c "Add :LSHasLocalizedDisplayName bool true" "$P"
    for s in de en Base; do mkdir -p "$1/Contents/Resources/$s.lproj"
      printf '"CFBundleDisplayName" = "Lageline";\n"CFBundleName" = "Lageline";\n' > "$1/Contents/Resources/$s.lproj/InfoPlist.strings"; done
  fi
  codesign --force --deep -s - "$1" 2>&1 | tail -1
}
gh release download v1.0.0-beta.3 -R rubenvitt/lifeline-hub -p '*macos-arm64.app.tar.gz' -D /tmp/dl
mkdir -p /tmp/q; tar xzf /tmp/dl/*.tar.gz -C /tmp/q; QUELLE="$(ls -d /tmp/q/*.app)"; echo "Quelle: $QUELLE"
/usr/libexec/PlistBuddy -c Print "$QUELLE/Contents/Info.plist" | grep -i 'name\|exec\|ident'

aufbau() {
  pkill -f lifeline-desktop; sleep 1; rm -rf "$ALT" "$NEU"
  cp -R "$QUELLE" "$ALT"; "$LSREG" -f "$ALT"
  defaults write com.apple.dock persistent-apps -array "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file:///Applications/Lifeline%20Hub.app/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict><key>tile-type</key><string>file-tile</string></dict>"
  neustart_dock
  open "$ALT"; sleep 8
}
echo "######## 1 Beta 3 installiert und angeheftet"
aufbau; namen "Beta 3 läuft"; bild 1-beta3
ls -la ~/Library/Application\ Support/$ID ~/Library/WebKit/$ID 2>&1 | head -20

echo "######## 2 Update (Tausch am alten Pfad), Neustart wie der Updater"
baue_neu /tmp/neu.app M1; pkill -f lifeline-desktop; sleep 1
tausche "$ALT" /tmp/neu.app; open -n -g "$ALT"; sleep 6
namen "nach Update ohne Vorkehrung"; bild 2-nach-update

echo "######## 3 M1: laufende App benennt ihr Bündel um und startet neu"
mv "$ALT" "$NEU"; echo "mv $?"; pkill -f lifeline-desktop; sleep 1; open -n "$NEU"; sleep 6
namen "nach Umbenennen"; bild 3-umbenannt
neustart_dock; namen "nach Dock-Neustart"; bild 3b-dock-neu
echo "Schema lifeline://"; open 'lifeline://verbinden?server=https%3A%2F%2Fprobe.invalid'; sleep 4; echo "open $?"; bild 3c-link
ps -axo pid,args | grep '[l]ifeline-desktop'
codesign --verify --deep --strict "$NEU" && echo "Signatur ok"

echo "######## 4 M2: nur Anzeigename, Datei bleibt"
aufbau; baue_neu /tmp/neu2.app M2; pkill -f lifeline-desktop; sleep 1
tausche "$ALT" /tmp/neu2.app; "$LSREG" -f "$ALT"; open -n -g "$ALT"; sleep 6
namen "M2 nach Update"; neustart_dock; namen "M2 nach Dock-Neustart"; bild 4-m2
open /Applications; sleep 3; bild 4b-finder
