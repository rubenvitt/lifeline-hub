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
  defaults write com.apple.dock persistent-apps -array
  defaults write com.apple.dock recent-apps -array
  neustart_dock
  open "$ALT"; sleep 7
  # Echter Pin: das Dock legt ihn selbst an („Im Dock behalten“), samt Lesezeichen-Daten.
  osascript <<'A'
tell application "System Events" to tell process "Dock"
  set e to first UI element of list 1 whose name is "Lifeline Hub"
  perform action "AXShowMenu" of e
  delay 1
  set m to menu 1 of e
  click menu item "Options" of m
  delay 1
  click menu item "Keep in Dock" of menu 1 of menu item "Options" of m
end tell
A
  sleep 2; echo "Pin-Felder:"; defaults read com.apple.dock persistent-apps | grep -o '^ *"\?[a-zA-Z_-]* *"\? = .\{0,70\}'
}
for V in M1 M2; do
  echo "######## $V mit echtem Pin"
  aufbau; namen "$V Beta 3 angeheftet"; bild "$V-1"
  baue_neu "/tmp/neu-$V.app" $V; pkill -f lifeline-desktop; sleep 1
  tausche "$ALT" "/tmp/neu-$V.app"; open -n -g "$ALT"; sleep 5
  if [ $V = M1 ]; then mv "$ALT" "$NEU"; pkill -f lifeline-desktop; sleep 1; open -n "$NEU"; sleep 5; fi
  namen "$V nach Update"; bild "$V-2"
  neustart_dock; namen "$V nach Dock-Neustart"; bild "$V-3"
done
