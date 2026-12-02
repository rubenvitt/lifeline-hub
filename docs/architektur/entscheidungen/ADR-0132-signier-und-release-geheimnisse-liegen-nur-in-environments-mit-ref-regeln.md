---
id: ADR-0132
titel: Signier- und Release-Geheimnisse liegen nur in Environments mit Ref-Regeln
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - .github/workflows/desktop.yml
  - .github/workflows/ios.yml
  - .github/workflows/android.yml
  - .github/workflows/ios-helfer.yml
  - .github/workflows/android-helfer.yml
  - .github/workflows/artefakte.yml
  - .github/workflows/release.yml
  - .github/workflows/ci.yml
  - .github/workflows/kanal-nachziehen.yml
  - .github/workflows/stau-waechter.yml
  - .github/workflows/ruleset.yml
  - scripts/release/tag-herkunft.sh
  - scripts/ruleset-pruefen.sh
  - android/helfer/build.gradle.kts
herleitung:
  - Zunder LLH-2211 (Entwurf „Environments und Tag-Schutz“, Review von LLH-2210b, 02.12.2026)
  - docs/betrieb/environments.md
---

# ADR-0132: Signier- und Release-Geheimnisse liegen nur in Environments mit Ref-Regeln

## Regeln

- MUST: Signierschlüssel (`TAURI_SIGNING_*`, `APPLE_*`, `APP_STORE_CONNECT_*`, `ANDROID_KEY*`)
  liegen nur im Environment `signatur` (nur Tags `v*`), `RELEASE_APP_PRIVATE_KEY` nur in
  `release` (nur `alpha`, `beta`, `main`); keins davon ist Repository-Secret.
- MUST: Jeder Job, der einen davon liest, trägt das Environment selbst. Aufrufer reichen ihn per
  `secrets: inherit` oder unter eigenem Namen weiter, sonst ist er leer (`ci.yml` → `release.yml`).
- MUST: Vor jedem signierenden Job läuft `scripts/release/tag-herkunft.sh --ref "$GITHUB_REF"`
  (Job `herkunft`, `needs`): Ref ist `refs/tags/<tag>`, der Commit des Tags vom Remote ist
  Vorfahre von `refs/remotes/origin/<kanal>`, und kein Branch `refs/heads/<tag>` existiert.
  `artefakte.yml` prüft das zuerst. Ausgecheckt wird der ausgegebene Commit, nie der Tag-Name.
- MUST: Tags setzt nur die Release-App: Tag-Ruleset über `~ALL` (außer den Kanal-Release-Tags)
  mit creation, update, deletion, Branch-Ruleset `refs/heads/v*` mit creation; Bypass App, Admin.
- MUST NOT: Ein PR-Lauf liest einen Signierschlüssel. Ausnahme: der iOS-Helfer-Bau im
  Environment `helfer-pr` mit Pflichtprüfer; die Android-PR-APK signiert ein eingecheckter
  Debug-Schlüssel als eigenes Paket `.pr`.
- SHOULD: `scripts/ruleset-pruefen.sh --voll` nach jeder Änderung an Environments oder Secrets.

## Prüfung

```sh
for f in desktop ios android ios-helfer android-helfer artefakte; do
  [ "$f" = artefakte ] || verlange '^    environment: signatur$' ".github/workflows/$f.yml"
  verlange 'scripts/release/tag-herkunft\.sh --ref "\$GITHUB_REF"' ".github/workflows/$f.yml"
  verbiete '^[^#]*ref: \$\{\{ (inputs|needs\.vorbereiten\.outputs)\.tag \}\}' ".github/workflows/$f.yml"
done
for f in release kanal-nachziehen stau-waechter; do
  verlange '^    environment: release$' ".github/workflows/$f.yml"
done
verbiete '^[^#]*: \$\{\{ secrets\.(ANDROID_KEY|APP_STORE_CONNECT|TAURI_SIGNING|APPLE_)[A-Z0-9_]* \}\}$' .github/workflows/ci.yml
verlange '^      RELEASE_APP_PRIVATE_KEY: \$\{\{ secrets\.RELEASE_APP_PRIVATE_KEY \}\}$' .github/workflows/ci.yml
for m in 'ls-remote --heads' 'merge-base --is-ancestor' 'refs/remotes/origin/\$kanal'; do
  verlange "$m" scripts/release/tag-herkunft.sh
done
verlange 'ruleset-pruefen\.sh --tags' .github/workflows/ruleset.yml
verlange 'applicationIdSuffix = "\.pr"' android/helfer/build.gradle.kts
# Environment je Job, PR-Kontext ohne Schlüssel, Gegenproben: scripts/ci-stufen.test.sh.
```

## Kontext

Repository-Secrets liest jeder Workflow auf jedem Branch. Wer pushen darf, auch eine umgelenkte
Agentensitzung, konnte so mit einem eigenen Workflow den Schlüssel der Release-App (Bypass auf
`alpha`) oder einen Signierschlüssel lesen und einen Tag setzen, den die Updater als Release
nehmen. ADR-0131 ließ das als Rest-Risiko R59 offen.

## Konsequenzen

Ein Branch erreicht keinen der Schlüssel mehr; signiert wird nur ein Tag der Release-App auf
seinem Kanal. Handstarts der signierenden Workflows brauchen den Tag als Ref, der iOS-Helfer-Bau
am PR eine Freigabe, jeder Job mit Environment legt ein Deployment an. Admins umgehen die
Rulesets; Code auf `alpha` sieht den Release-Schlüssel (Schranke ist der Merge). Ergänzt ADR-0131,
-0101, -0084 (Nachträge dort). Umstellung: `docs/betrieb/environments.md`.
