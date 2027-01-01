#!/usr/bin/env bash
# Wegwerf LLH-2804: Was macht ein echter Dock-Pin nach dem Tausch, so wie der Updater ihn macht?
set -uo pipefail
mkdir -p aus srv; exec > >(tee aus/dock.txt) 2>&1
ALT="/Applications/Lifeline Hub.app"; ID=dev.rubeen.lifeline.desktop
mkdir -p q-alt q-neu; tar xzf pakete/alt/*.app.tar.gz -C q-alt; tar xzf pakete/neu/*.app.tar.gz -C q-neu
liste() { osascript -e 'tell application "System Events" to tell process "Dock" to get name of every UI element of list 1'; }
laeuft() { ps -axo args | grep '[M]acOS/lifeline-desktop'; }
beende() { osascript -e "tell application id \"$ID\" to quit" 2>/dev/null; sleep 3; pkill -f MacOS/lifeline-desktop; sleep 2; }
fall() { # $1 Name, $2 neues Bündel, $3 umbenennen|tauschen
  echo; echo "######## $1"; beende; rm -rf "$ALT" /Applications/.probe; cp -R "q-alt/Lifeline Hub.app" "$ALT"
  defaults write com.apple.dock persistent-apps -array; defaults write com.apple.dock recent-apps -array; killall Dock; sleep 3
  open "$ALT"; sleep 6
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
  sleep 2; echo "angeheftet:      $(liste)"
  mkdir -p /Applications/.probe; cp -R "$2" /Applications/.probe/neu
  if [ "$3" = umbenennen ]; then mv "$ALT" /Applications/.probe/alt; mv /Applications/.probe/neu "$ALT"
  else python3 -c 'import ctypes,sys;print("swap",ctypes.CDLL(None).renamex_np(sys.argv[1].encode(),sys.argv[2].encode(),2))' "$ALT" /Applications/.probe/neu; fi
  rm -rf /Applications/.probe; touch "$ALT"; open -n -g "$ALT"; pkill -o -f MacOS/lifeline-desktop; sleep 8
  echo "nach Neustart:   $(liste)"; laeuft; screencapture -x "aus/dock-$4-1.png"
  beende; echo "beendet:         $(liste)"
  osascript -e 'tell application "System Events" to tell process "Dock" to perform action "AXPress" of UI element 2 of list 1' >/dev/null; sleep 8
  echo "Pin angeklickt:  $(liste)"; laeuft || echo "  (nichts läuft)"; screencapture -x "aus/dock-$4-2.png"
  beende; killall Dock; sleep 4; echo "Dock neu:        $(liste)"
  osascript -e 'tell application "System Events" to tell process "Dock" to perform action "AXPress" of UI element 2 of list 1' >/dev/null; sleep 8
  echo "Pin angeklickt:  $(liste)"; laeuft || echo "  (nichts läuft)"; screencapture -x "aus/dock-$4-3.png"
}
fall "Kontrolle: alter Name auf alten Namen, umbenennen" "q-alt/Lifeline Hub.app" umbenennen kontrolle
fall "neuer Name, umbenennen (wie der Updater)" q-neu/Lageline.app umbenennen neu-umbenennen
fall "Kontrolle: alter Name auf alten Namen, tauschen" "q-alt/Lifeline Hub.app" tauschen kontrolle-tausch
fall "neuer Name, tauschen" q-neu/Lageline.app tauschen neu-tausch
