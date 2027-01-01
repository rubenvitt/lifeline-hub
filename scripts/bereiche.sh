#!/usr/bin/env bash
# Bereichs-Erkennung (LFH-1115): Welche der schweren Suiten und Prüfungen braucht eine Änderung?
#
# Liest geänderte Pfade (relativ zur Repo-Wurzel, einer je Zeile) von stdin und schreibt
#   rust=true|false
#   frontend=true|false
#   e2e=true|false
#   ios=true|false     (Swift-Kern der iOS-Hülle, LLH-1978)
#   android=true|false (Kotlin-Kern der Android-Hülle, LLH-1989)
# im Format von $GITHUB_OUTPUT. Die Schnellprüfungen laufen immer und stehen hier nicht.
# `check-all.sh --geaendert` fragt dieses Skript (vor dem PR lokal, LLH-1889; die CI wählt seither
# nicht mehr nach Bereichen); die Zuordnung steht nur hier.
#
# IM ZWEIFEL ALLES: Ein Pfad, den keine Regel kennt, fordert alle Suiten, ebenso eine leere
# Liste. Gespart wird nur, wo eine Regel ausdrücklich sagt, dass eine Suite die Datei nicht sieht.
#
# QUERBEZÜGE stehen vor den Bereichsregeln: Rust-Tests lesen einzelne Frontend-Dateien
# (`include_bytes!`, `read_to_string`), Vitest liest Backend- und Hüllen-Dateien. Der Selbsttest
# `scripts/bereiche.test.sh` (Schritt 11) sucht solche Verweise im Quelltext und wird rot, wenn
# einer hier fehlt: ein vergessener Querbezug ließe eine Suite still aus, die rot geworden wäre.
set -euo pipefail

# Die Suiten, die eine einzelne Datei braucht (Wörter rust, frontend, e2e, ios, android; leer = keine).
bereiche_von() {
  case "$1" in
    # ── Querbezüge ────────────────────────────────────────────────────────────────────
    # Rust liest: openapi.json und eingabegrenzen.ts (Drift-Tests), die HEIC-Fixtures
    # (tests/anhang_vorschau.rs), die Modul-Registry (tests/modul_override.rs), die
    # Schichtplan-Beispieldateien (tests/schichtplan_import.rs, LLH-1556).
    frontend/src/api/* | frontend/src/heic/__fixtures__/* | frontend/src/einsatz/modulRegistry.ts \
      | frontend/public/beispiele/*)
      echo "rust frontend e2e" ;;
    # Rust prüft Stammdaten-Eingang samt Dialog und Vertrag auf Herstellernamen
    # (tests/stammdaten_eingang.rs, LLH-1633). Der Vertrag steht vor der Doku-Regel.
    frontend/src/stammdaten/*)
      echo "rust frontend e2e" ;;
    docs/schnittstellen/stammdaten-datei.md)
      echo "rust" ;;
    # Rust liest das Beispiel des Vertrags „Stammdaten-Abruf“ (`include_str!` in
    # crates/lifeline-fachmodule/src/stammdaten_eingang/json.rs, LLH-1194).
    docs/schnittstellen/beispiele/stammdaten-abruf.json)
      echo "rust" ;;
    # Rust liest die gemeinsamen Fälle der Dauerform (`include_str!` in crates/lifeline-einsatz/src/zeitdarstellung.rs,
    # LLH-1750); der Kern im Frontend liest sie ebenso.
    frontend/src/anzeige/dauer.faelle.json)
      echo "rust frontend e2e" ;;
    # Rust liest die gemeinsamen Fälle der Helferstunden (`include_str!` in
    # crates/lifeline-einsatz/src/helferstunden/tests.rs, LLH-2115); Vitest liest sie ebenso.
    frontend/src/kraefte/helferstunden.faelle.json)
      echo "rust frontend e2e" ;;
    # Rust vergleicht die Module der Einsatzakte mit dem Client (`include_str!` in
    # src/routes/einsatzakte.rs, Test `akte_module_wie_im_client`, LLH-1835).
    frontend/src/druck/einsatzakte/quellen.ts)
      echo "rust frontend e2e" ;;
    # Testvektoren des Maschinenzugangs (LLH-1652): Server- und Client-Tests (Rust) und der
    # Vitest des TypeScript-Clients lesen sie; die e2e-Suite nutzt den Client selbst.
    # Vor `docs/api/*`: die erste passende Regel gilt.
    docs/api/machine-auth-testvektoren.json)
      echo "rust frontend" ;;
    docs/api/clients/typescript/*)
      echo "frontend e2e" ;;
    # Rust liest: das öffentliche Dokument (Drift-Test tests/public_api_spec_aktuell.rs) und
    # dessen Beschreibung (`include_str!` in crates/lifeline-fachmodule/src/public_api, LLH-1653). Steht vor der
    # Doku-Regel, die `docs/` und Markdown sonst ausnimmt.
    docs/api/* | crates/lifeline-fachmodule/src/public_api/*.md)
      echo "rust" ;;
    # Vitest liest: die Fachebenen-Quellen (fachebenen.test.ts), das gemeinsame Fixture der
    # Zählregeln (verdichtungFixture.test.ts) und die Werteliste der Zeichenbeschreibung
    # (zeichenWerte.guard.test.ts, LFH-836), dazu Fallsammlung und Basis-Richtwerte des
    # Unterkunftsrechners (rechnerFixture.test.ts, richtwerte.ts, LLH-1520), dazu die Fälle der
    # Deckungsregel für Qualifikationen (qualiDeckung.test.ts, LLH-1553), dazu die Frist des
    # Wiederöffnens (`NACHLAUF_STUNDEN`, schreibrecht.test.ts, LLH-1814), dazu TTL und
    # Wire-Wörter der Copernicus-Ebene (fachebenen.test.ts, LLH-1200), dazu der Abruftakt der
    # Drohnenquelle (`intervall_vorschlag_s`, fachebenen.test.ts, LLH-2106), dazu der
    # Mindest-Zoom der Copernicus-Bilder (`MIN_ZOOM_BACKEND`, fachebenen.test.ts, LLH-2021), dazu
    # Rechtekatalog und Modulschlüssel des Backends (`recht.rs` in schreibrecht.test.ts, `modul.rs`
    # in modulRegistry.test.ts, LLH-2282), dazu der Text der 409 zu einer verbrauchten Kennung
    # (`repo.rs` des ETB in kennungKonflikt.test.ts).
    crates/lifeline-fachmodule/src/karte/quellen.rs | crates/lifeline-fachmodule/src/karte/copernicus.rs | crates/lifeline-fachmodule/src/drohne/art.rs | crates/lifeline-fachmodule/src/karte/cog.rs | tests/fixtures/verdichtung/* | crates/lifeline-fuehrung/src/freies_zeichen/zeichen_werte.json \
      | tests/fixtures/unterkunft/* | crates/lifeline-fachmodule/src/unterkunft/richtwerte_basis.json \
      | tests/fixtures/quali_deckung_faelle.json | crates/lifeline-einsatz/src/einsatz/berechtigung.rs \
      | crates/lifeline-einsatz/src/einsatz/recht.rs | crates/lifeline-einsatz/src/einsatz/modul.rs \
      | crates/lifeline-einsatz/src/etb/repo.rs)
      echo "rust frontend e2e" ;;
    # Das Frontend bindet die CHANGELOG.md als Neuigkeiten ein (vite.config.ts, neuigkeiten/);
    # e2e liest sie für den Versionshinweis (e2e/neuigkeiten.spec.ts). Steht vor `*.md` unten.
    CHANGELOG.md)
      echo "frontend e2e" ;;
    # Das Frontend bündelt die Anwenderdokumentation als Hilfe (vite.config.ts, hilfe/kapitel.ts);
    # Vitest und e2e lesen die Kapitel. Steht vor der Doku-Regel, die Markdown sonst ausnimmt.
    docs/anwender/*)
      echo "frontend e2e" ;;
    # Die Helfer-Apps erzeugen ihre Tokens aus tokens.json (`scripts/design/tokens-nativ.mjs`, Schritt
    # 21 im Bündel `schnell`); Swift- und Kotlin-Kern übersetzen die erzeugten Dateien. Vor der
    # Regel für das ganze Design System unten.
    docs/design/design-system/project/tokens.json)
      echo "frontend ios android" ;;
    # Der Erzeuger und sein Wächter: die Ausgabe ist Quelltext beider Helfer-Kerne.
    scripts/design/tokens-nativ.mjs | scripts/check-design-tokens-nativ.sh)
      echo "ios android" ;;
    # Die Verfahren der geführten Vorsichtung (LLH-2449): der Server bindet sie ein
    # (crates/lifeline-einsatz/src/helfer/vorsichtung.rs), das Frontend liest sie (personen/vorsichtung.ts), der Swift-Kern
    # prüft sie in seinen Tests, beide Kerne übersetzen die daraus erzeugten Dateien (Schritt 21).
    crates/lifeline-einsatz/src/helfer/vorsichtung.json)
      echo "rust frontend ios android" ;;
    # Ihr Erzeuger und Wächter: die Ausgabe ist Quelltext beider Helfer-Kerne.
    scripts/vorsichtung-nativ.mjs | scripts/check-vorsichtung-nativ.sh)
      echo "ios android" ;;
    # Vitest erzeugt das Design System aus dem Code und vergleicht es mit der Ausgabe im Repo
    # (designSystem.guard.test.ts); die README schneidet es aus den Frontend-Regeln.
    docs/design/design-system/project/* | frontend/AGENTS.md)
      echo "frontend" ;;
    # Vitest liest die Modulliste der Website und vergleicht sie mit der Registry
    # (websiteModule.guard.test.ts, LLH-1378), ebenso die Bezugswege der Helfer-App
    # (helferBezug.guard.test.ts, LLH-2385). Steht vor der Website-Regel unten.
    website/src/daten/module.json | website/src/daten/helfer-app.json)
      echo "frontend" ;;
    # Gemeinsame Fälle der Helfer-App: nur ihre beiden Kerne lesen sie (ios/HelferKern,
    # android/helferkern); die Desktop-Hülle hat keine Helfer-App (ADR-0101). Vor der Regel unten.
    src-tauri/faelle/helfer.json)
      echo "ios android" ;;
    # Freigaben je Server (LLH-2207): nur die Kerne der mobilen Hüllen lesen sie (ios/LifelineKern,
    # android/kern); die Desktop-Hülle gibt Rechte nicht je Server frei. Vor der Regel unten.
    src-tauri/faelle/freigaben.json)
      echo "ios android" ;;
    # Gemeinsame Fälle der Hüllen (LLH-1978, `src-tauri/AGENTS.md`, „Gemeinsame Fälle“): die
    # Rust-Tests der Desktop-Hülle, der Swift-Kern der iOS-Hülle und der Kotlin-Kern der
    # Android-Hülle (LLH-1989) lesen sie. Vor `src-tauri/*`.
    src-tauri/faelle/*)
      echo "rust ios android" ;;
    # Vitest führt das Init-Skript der Android-Hülle aus wie das der iOS-Hülle (LLH-1989).
    android/app/src/main/assets/huelle.js)
      echo "frontend android" ;;
    # Der Marken-Wächter (marke.guard.test.ts) prüft App-Symbol, Farbe Kopf-Schwarz und Thema der
    # Android-App in ihren Ressourcen (LLH-1989), dazu das gleiche Symbol der Helfer-App (ADR-0101).
    android/app/src/main/res/* | android/helfer/src/main/res/*)
      echo "frontend android" ;;
    # Vitest führt das Init-Skript der iOS-Hülle aus wie die Tauri-Skripte (src/test/huelle.ts)
    # und prüft App-Symbol und Startfarbe der iOS-App mit der Bildmarke (marke.guard.test.ts).
    ios/App/Huelle/* | ios/App/Assets.xcassets/*)
      echo "frontend ios" ;;
    # Der Marken-Wächter hält die Bildmarke der Helfer-App auf der Geometrie der Oberfläche und
    # verbietet Kreuze als Markenzeichen (marke.guard.test.ts, „Bildmarke — Helfer-App“).
    ios/HelferKern/Sources/HelferKern/Bildmarke.swift | ios/Helfer/*)
      echo "frontend ios" ;;
    android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Bildmarke.kt | \
      android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/seiten/Bausteine.kt)
      echo "frontend android" ;;
    # ── Keine schwere Suite ───────────────────────────────────────────────────────────
    # Marketing-Seite (eigener Build, LFH-1111), Doku, Pläne, Agenten-Werkzeug. Markdown
    # liest keine Suite; Prettier über `frontend/` und `website/` läuft in den Schnellprüfungen.
    website/* | docs/* | openspec/* | .claude/* | *.md)
      echo "" ;;
    # ── Bereiche ─────────────────────────────────────────────────────────────────────
    # Vitest liest auch `frontend/e2e/` (Dateinamen- und Kopfzeilen-Guards): kein eigener Fall.
    frontend/*)
      echo "frontend e2e" ;;
    # Die Hülle testet `cargo test -p lifeline-desktop`; Vitest lädt ihr Init-Skript
    # (src/test/huelle.ts) und prüft ihre Symbole (marke.guard.test.ts). e2e fährt den Server.
    src-tauri/*)
      echo "rust frontend" ;;
    src/* | tests/* | migrations/* | crates/* | .cargo/* | Cargo.toml | Cargo.lock | build.rs | quellwurzeln.txt)
      echo "rust e2e" ;;
    # Eigene Rust-Dienste neben dem Hub (LLH-2789): der Kartendienst samt seinem Makefile
    # (karten-service/tests/makefile.rs führt es aus) und das Push-Relais. e2e fährt nur den Hub; was
    # beide teilen (Manifest, Bau-Aufträge), liegt in `crates/karten-katalog`.
    karten-service/* | karten-build/* | push-relais/*)
      echo "rust" ;;
    # Die iOS-Hülle (LLH-1978): `swift test` des Kerns (Schritt `ios` von check-all.sh); das
    # App-Target baut nur der macOS-Lauf `ios-pruefung.yml`.
    ios/*)
      echo "ios" ;;
    # Die Android-Hülle (LLH-1989): `gradlew -p android/kern test` (Schritt `android` von
    # check-all.sh); die App baut nur der eigene Android-Lauf.
    android/*)
      echo "android" ;;
    # Gate-Skripte, Workflows, Werkzeugversionen, Wurzel-Konfiguration und alles Neue.
    *)
      echo "rust frontend e2e ios android" ;;
  esac
}

# Liest Pfade von stdin, schreibt je Suite eine Zeile.
bereiche_ausgeben() {
  local rust=false frontend=false e2e=false ios=false android=false pfad wort gelesen=0
  while IFS= read -r pfad || [ -n "$pfad" ]; do
    [ -n "$pfad" ] || continue
    gelesen=1
    for wort in $(bereiche_von "$pfad"); do
      case "$wort" in
        rust) rust=true ;;
        frontend) frontend=true ;;
        e2e) e2e=true ;;
        ios) ios=true ;;
        android) android=true ;;
      esac
    done
  done
  if [ "$gelesen" -eq 0 ]; then
    rust=true frontend=true e2e=true ios=true android=true
  fi
  printf 'rust=%s\nfrontend=%s\ne2e=%s\nios=%s\nandroid=%s\n' "$rust" "$frontend" "$e2e" "$ios" "$android"
}

# Als Bibliothek eingebunden (`. scripts/bereiche.sh`) nur die Funktionen, sonst der Filter.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  case "${1:-}" in
    "") bereiche_ausgeben ;;
    -h | --help) sed -n '2,12p' "$0" ;;
    *) echo "FEHLER: bereiche.sh nimmt keine Argumente, die Pfade kommen über stdin." >&2; exit 2 ;;
  esac
fi
