---
id: ADR-0129
titel: Die Apps geben Kamera, Standort und Mitteilungen je Server frei
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - src-tauri/faelle/freigaben.json
  - ios/LifelineKern/Sources/LifelineKern/Freigaben.swift
  - ios/LifelineKern/Sources/LifelineKern/Serverliste.swift
  - ios/LifelineKern/Sources/LifelineKern/Brueckenbefehl.swift
  - ios/App/AppModell.swift
  - android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/Freigaben.kt
  - android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/Serverliste.kt
  - android/app/src/main/kotlin/dev/rubeen/lifeline/android/web/HuellenChromeClient.kt
herleitung:
  - docs/superpowers/specs/2026-12-02-lokkyd3f-freigaben-je-server-design.md
  - https://zunder.rubeen.dev/#/aufgabe/lokkyd3f4sbkvjmcmxacuhnt
---

# ADR-0129: Die Apps geben Kamera, Standort und Mitteilungen je Server frei

## Regeln

Die Abläufe stehen in `ios/AGENTS.md` und `android/AGENTS.md`, jeweils „Freigaben je Server“;
hier nur die Entscheidung:

- MUST: Kamera (Android), Standort (iOS und Android) und die Push-Anmeldung (iOS,
  `push_register`) bekommt eine Seite des aktiven Servers erst, wenn dieser Server für das
  Recht freigegeben ist; erst danach fragt die Hülle wie bisher nach dem Systemrecht der App.
- MUST: Die Regel steht im Kern beider Hüllen (`Serverfreigabe.freigabe`) und wird gegen die
  gemeinsamen Fälle `src-tauri/faelle/freigaben.json` geprüft.
- MUST: Hat die Serverliste genau einen Eintrag, gilt er ohne Rückfrage als freigegeben, und
  die Hülle hält die Freigabe an ihm fest; jeder weitere Server fragt einmal je Recht.
- MUST: Die Entscheidung liegt am Serverlisten-Eintrag, gilt bis „Freigaben zurücksetzen“ in der
  Serverliste und verschwindet mit dem Eintrag. Eine Antwort, die erst nach einem Serverwechsel
  eintrifft, gilt für keinen Server.
- MUST NOT: Der Dialog trägt einen Erklärsatz; Titel ist der Name des Servers, Frage und Knöpfe
  stehen in `Recht.frage` und `Serverfreigabe` der Kerne.
- MUST: Eine iOS-Hülle zählt nach dem Update einen Server mit vorhandener Push-Kennung als für
  Mitteilungen freigegeben.

## Prüfung

```sh
verlange '"anzahl_server"' 'src-tauri/faelle/freigaben.json'
verlange 'freigaben\.json' 'ios/LifelineKern/Tests/**' 'android/kern/src/test/**'
verlange 'isServerErlaubt\(\.standort' 'ios/LifelineKern/Sources/LifelineKern/Brueckenbefehl.swift'
verlange 'isServerErlaubt\(\.mitteilungen' 'ios/LifelineKern/Sources/LifelineKern/Brueckenbefehl.swift'
verlange 'serverfreigabe\(Recht\.KAMERA' 'android/app/src/main/kotlin/dev/rubeen/lifeline/android/web/HuellenChromeClient.kt'
verlange 'serverfreigabe\(Recht\.STANDORT' 'android/app/src/main/kotlin/dev/rubeen/lifeline/android/web/HuellenChromeClient.kt'
verlange 'applyPushAnmeldungen' 'ios/App/AppModell.swift'
```

## Kontext

Die Hüllen gaben Seitenrechte je App: Android reichte Kamera und Standort jeder Seite des aktiven
Servers durch, sobald die App das Systemrecht hatte, iOS den Standort und mit `push_register`
Token und Schlüssel. Ein später hinzugefügter Server las so still mit, wo der Browser je Origin
fragt (Security-Review LLH-2165, Befund HUEL-03). ADR-0093 bleibt gültig: nur die Origin des
aktiven Servers bekommt den Standort; diese Entscheidung legt die Freigabe je Server davor.

## Konsequenzen

Mit mehreren Servern stehen die Apps wieder dem Browser gleich; im Normalfall mit einem Server
erscheint kein zusätzlicher Dialog. Die Serverliste trägt ein neues Feld, das eine ältere
Android-App nicht liest (`android/AGENTS.md`, „Serverliste nur vorwärts“). Die iOS-Kamera fragt
weiter WebKit je Origin, Android-Push bleibt ohne Freigabe je Server, weil es dort keinen
Brückenbefehl gibt, der Schlüssel herausgibt.
