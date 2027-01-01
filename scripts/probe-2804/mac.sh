#!/usr/bin/env bash
# Wegwerf-Probe LLH-2804: welcher CFBundleDisplayName zeigt „Lageline“ am alten und neuen Dateinamen?
set -uo pipefail
mkdir -p aus; exec > >(tee aus/protokoll.txt) 2>&1
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
gh release download v1.0.0-beta.3 -R rubenvitt/lifeline-hub -p '*macos-arm64.app.tar.gz' -D /tmp/dl
mkdir -p /tmp/q; tar xzf /tmp/dl/*.tar.gz -C /tmp/q; QUELLE="$(ls -d /tmp/q/*.app)"
cat > /tmp/n.swift <<'S'
import AppKit
for p in CommandLine.arguments.dropFirst() {
  let v = try? URL(fileURLWithPath: p).resourceValues(forKeys: [.localizedNameKey])
  print("   FileManager:", FileManager.default.displayName(atPath: p), "| URL:", v?.localizedName ?? "-")
}
S
swiftc -o /tmp/n /tmp/n.swift
for dn in "Lifeline Hub" "Lageline"; do for datei in "Lifeline Hub" "Lageline"; do
  A="/Applications/$datei.app"; rm -rf "$A"; cp -R "$QUELLE" "$A"; P="$A/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c "Set :CFBundleName Lageline" -c "Set :CFBundleDisplayName $dn" -c "Add :LSHasLocalizedDisplayName bool true" "$P"
  for s in de en; do mkdir -p "$A/Contents/Resources/$s.lproj"; cp "src-tauri/macos/$s.lproj/InfoPlist.strings" "$A/Contents/Resources/$s.lproj/"; done
  plutil -lint "$A"/Contents/Resources/*.lproj/InfoPlist.strings
  codesign --force --deep -s - "$A"; "$LSREG" -f "$A"; sleep 2
  echo "== DisplayName=$dn Datei=$datei.app"; /tmp/n "$A"
  echo "   deutsch:"; /tmp/n "$A" -AppleLanguages '(de)' | head -1
  osascript -e "tell application \"Finder\" to get displayed name of (POSIX file \"$A\" as alias)"
  mdimport "$A"; sleep 1; mdls -name kMDItemDisplayName "$A"
  rm -rf "$A"
done; done
