# Desktop-App heißt Lageline: Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Die Desktop-App heißt Lageline, und ein Update von Beta 3 hinterlässt genau eine App.

**Architecture:** `productName` wechselt. Windows räumt über Installer-Hooks auf, macOS zeigt über
lokalisierte `InfoPlist.strings` den neuen Namen auch am alten Dateinamen und legt eine daneben
liegende alte App beim Start in den Papierkorb.

**Spec:** `docs/superpowers/specs/2027-01-01-w37fuagi-desktop-lageline-design.md`

## Global Constraints

- Unverändert: `dev.rubeen.lifeline.desktop`, `lifeline://`, Release-Dateinamen, Programmdatei
  `lifeline-desktop`, alle Adressen auf lifeline-hub.de.
- Nicht anfassen: `src-tauri/faelle/`, `frontend/`, `docs/anwender/`, `docs/betrieb/`.
- Daten unter der Bundle-ID rührt kein Schritt an.

## Review Focus

- Eigene Verknüpfungen (umbenannt, Autostart-Ordner, Taskleiste) zeigen weiter auf die App.
- Alte App läuft noch, während der neue Installer startet.
- Lageline wurde von Hand in den alten Ordner installiert: nichts Neues wird gelöscht.
- Fremde Dateien im alten Ordner bleiben liegen.
- Mac ohne Schreibrecht in „Programme“: Lageline startet trotzdem.

## Aufgaben

### 1: Name in Hülle und Manifest

Dateien: `src-tauri/tauri.conf.json`, `Info.plist`, `ui/*`, `src/menue.rs`, `src/main.rs`,
`src/update.rs`, `scripts/release/desktop-manifest.mjs` samt Test.

- [x] Test `der_name_ist_ueberall_lageline`: `productName` ist `Lageline`, Bundle-ID und Schema
      sind unverändert, keine Oberflächendatei und keine Rust-Quelle mit sichtbaren Texten nennt den
      alten Namen. Test für `notes` im Manifest.
- [x] Rot sehen, umstellen, grün sehen, Commit.

### 2: macOS

Dateien: `src-tauri/tauri.macos.conf.json`, `src-tauri/macos/{de,en}.lproj/InfoPlist.strings`,
`src-tauri/src/alter_name.rs`, `Info.plist`.

- [x] Auf dem Runner messen, welcher `CFBundleDisplayName` am alten und am neuen Dateinamen
      „Lageline“ zeigt.
- [x] Tests für `daneben(programm: &Path) -> Option<PathBuf>`: `…/Lageline.app` liefert
      `…/Lifeline Hub.app`; am alten Dateinamen und außerhalb eines Bündels `None`.
- [x] `aufraeumen(kennung: &str)`, Aufruf in `setup`, Commit.

### 3: Windows

Datei: `src-tauri/nsis/umbenennung.nsh`, eingetragen in `tauri.conf.json`.

- [x] `NSIS_HOOK_PREINSTALL` (alten Ordner merken, alte App beenden) und `NSIS_HOOK_POSTINSTALL`
      (Verknüpfungen umziehen, alte Programmdatei, Deinstaller, Ordner und Schlüssel entfernen).

### 4: Prüfung auf Runnern (Wegwerf)

- [x] Windows: veröffentlichte Beta 3 mit den Argumenten des Updaters, still von Hand, Testbau mit
      echtem Updater. macOS: Tausch, Disk-Image, Testbau mit echtem Updater.
- [x] Wegwerf-Dateien entfernen, Regel in `src-tauri/AGENTS.md`, `check-all.sh --geaendert --ohne-e2e`.
