---
id: ADR-0150
titel: Helfende bekommen die Helfer-App über einen öffentlichen TestFlight-Link und APK-Kanäle mit Selbst-Updater
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - .github/workflows/android-helfer.yml
  - .github/workflows/ios-helfer.yml
  - scripts/ios/testflight-verteilen.mjs
  - frontend/src/geraet/helferBezug.ts
  - scripts/release/android-kanal.mjs
  - android/aktualisierung/**
  - android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/HelferApp.kt
  - android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Helferupdate.kt
herleitung:
  - Zunder LLH-2373 (Entwurf 02.12.2026, freigegeben)
  - docs/architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md
---

# ADR-0150: Helfende bekommen die Helfer-App über einen öffentlichen TestFlight-Link und APK-Kanäle mit Selbst-Updater

## Regeln

- MUST: Die Android-Helfer-App kommt aus den Kanal-Releases `android-helfer-alpha`,
  `android-helfer-beta`, `android-helfer-stabil` (`helfer.json`, feste `lifeline-helfer.apk`);
  nur `android-helfer.yml` schreibt sie, nach den Regeln von
  `scripts/release/android-kanal.mjs --app helfer` (Kopf dort, „HELFER-APP“).
- MUST: Prüfen, Laden und Installieren beider Android-Apps stehen nur im Modul
  `android/aktualisierung`; jede App gibt ihm ein `Updateprofil` (`android/AGENTS.md`, „Ein
  Updater für beide Apps“).
- MUST: Der Kanal der Helfer-App kommt aus dem Release-Tag des Baus (`HELFER_RELEASE`); ein Bau
  ohne Tag sucht keine Updates.
- MUST: Ein Stand der Helfer-App ist neuer nur nach `Updateentscheidung.isNeuerNachCode`.
- MUST NOT: Solange eine Kopplung besteht, installiert der Updater der Helfer-App nicht von selbst
  (`inArbeit`, `android/helfer/AGENTS.md`, „Updates“).
- MUST: Außer zu ihren Servern (Kopplung, Heimat und Einsatz-QR nach ADR-0101 und ADR-0153)
  verbindet sich die Helfer-App nur über den Updater, nur mit `Updateentscheidung.ERLAUBTE_HOSTS`;
  er sendet keine Sitzung, keinen Geräteschlüssel und keine Daten der Kopplung oder des Profils.
- MUST: Auf dem iPhone verteilt die externe TestFlight-Gruppe „Extern“ der Helfer-App mit
  öffentlichem Link nur Beta- und stabile Stände, nur über den Job `verteilen` in
  `ios-helfer.yml` (`testflight-verteilen.mjs --app helfer`); „Intern“ verteilt App Store Connect
  selbst an alle Stände, das Skript fasst sie nicht an.
- MUST: Die Seite hinter dem QR der Einladung nimmt die Bezugswege nur aus
  `frontend/src/geraet/helferBezug.ts`: den festen TestFlight-Link und die feste APK des Kanals,
  der zur Version des Servers gehört.

## Prüfung

```sh
verlange 'android-kanal\.mjs --app helfer --kanal' '.github/workflows/android-helfer.yml'
verlange 'export HELFER_RELEASE=' '.github/workflows/android-helfer.yml'
verlange 'isNeuerNachCode' 'android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Helferupdate.kt'
verlange 'inArbeit = \{ Sitzungsablage\.isGekoppelt' 'android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/HelferApp.kt'
verbiete 'PackageInstaller' 'android/app/src/main/**/*.kt' 'android/helfer/src/main/**/*.kt'
verlange "helfer: \{" 'scripts/ios/testflight-verteilen.mjs'
verlange "HELFER_KANAL_GRUPPEN = \{ alpha: \[\], beta: \['Extern'\], main: \['Extern'\] \}" 'scripts/ios/testflight-verteilen.mjs'
verlange 'testflight-verteilen\.mjs --app helfer' '.github/workflows/ios-helfer.yml'
verlange 'releases/download' 'frontend/src/geraet/helferBezug.ts'
```

## Kontext

Helfende haben weder ein Konto in App Store Connect noch eines bei GitHub; TestFlight „Intern“
und das Workflow-Artefakt erreichten sie nicht. Die Lifeline-App hatte schon APK-Kanäle und einen
Updater, beides fest auf sie verdrahtet. Die Version der Helfer-App steigt selten, die Regel
„Version größer“ gäbe ihr nie ein Update. Ein Update beendet den Prozess und damit Ortung und
Auftragsempfang.

## Konsequenzen

Eine Organisation gibt Helfenden zwei feste Links (TestFlight, APK des Kanals), auch als QR-Code;
die Android-App hält sich danach selbst aktuell. Beide Android-Apps teilen einen Updater, eine
Änderung dort trifft beide. Gekoppelte Helfende aktualisieren nur selbst über den Hinweis. Der
iPhone-Weg bleibt TestFlight mit 90 Tagen Ablauf und Beta-App-Review; den App Store für stabile
Server regelt
[ADR-0154](ADR-0154-die-iphone-helfer-app-kommt-nicht-gelistet-aus-dem-app-store-testflight-bleibt-fuer-beta.md).
