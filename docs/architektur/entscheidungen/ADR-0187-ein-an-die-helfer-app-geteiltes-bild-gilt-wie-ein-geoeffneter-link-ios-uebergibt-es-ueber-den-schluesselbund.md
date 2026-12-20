---
id: ADR-0187
titel: Ein an die Helfer-App geteiltes Bild gilt wie ein geöffneter Link, iOS übergibt es über den Schlüsselbund
status: akzeptiert
datum: 2026-12-19
gilt_fuer:
  - android/helfer/src/main/AndroidManifest.xml
  - android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/MainActivity.kt
  - android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Einrichtung.kt
  - ios/HelferKern/Sources/HelferKern/Einrichtung.swift
  - ios/Helfer/Teilen/**
  - ios/Helfer/Gemeinsam/Geteiltablage.swift
  - ios/Helfer/App/Modell/HelferModell.swift
  - ios/project.yml
  - src-tauri/faelle/helfer-einrichtung.json
herleitung:
  - docs/superpowers/specs/2026-12-19-c2pn89ln-teilen-bild-helfer-design.md
  - Zunder LLH-2531 (Entwurf freigegeben 19.12.2026, Variante b, Projektdatei LLH-2531/entwurf.md)
---

# ADR-0187: Ein an die Helfer-App geteiltes Bild gilt wie ein geöffneter Link, iOS übergibt es über den Schlüsselbund

## Regeln

- MUST: Ein geteiltes Bild nimmt genau ein Bild an (Android `ACTION_SEND` `image/*`, iOS Share
  Extension mit höchstens einem Bild). Die QR-Codes liest das Handy selbst; das Bild verlässt das
  Gerät nicht und wird nicht gespeichert.
- MUST: Was das Bild tut, entscheidet `geteiltesBild` im Kern (gemeinsame Fälle `geteilt`): ein
  Org-QR oder eine Einladung gilt wie ein von außen geöffneter Link (`oeffne`), mit denselben
  Rückfragen; sonst „Im Bild ist kein QR-Code.“ oder „keine Einladung“.
- MUST: Android liest ein geteiltes Bild einmal je Intent; ein Neuaufbau der Activity liest es
  nicht erneut.
- MUST: Die iOS-Erweiterung übergibt nur den QR-Text, als Eintrag der Schlüsselbundgruppe der App
  Group (`Geteiltablage`, nach dem ersten Entsperren, nur dieses Gerät), `geteiltFrist` (10 min)
  lang. Die App holt ihn beim Aktivwerden oder mit `lifeline-helfer://geteilt` genau einmal ab
  und löscht ihn dabei immer, auch abgelaufen.
- MUST NOT: `lifeline-helfer://geteilt` trägt nie selbst einen Link; ohne Übergabe tut er nichts
  und meldet nichts.
- SHOULD: Die Erweiterung öffnet die App über die Responder-Kette (inoffiziell). Scheitert das,
  bleibt die Übergabe, und die Erweiterung meldet „Lifeline Helfer konnte nicht geöffnet werden.“

## Prüfung

```sh
verlange 'android.intent.action.SEND' 'android/helfer/src/main/AndroidManifest.xml'
verlange 'fun geteiltesBild' 'android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Einrichtung.kt'
verlange 'func geteiltesBild' 'ios/HelferKern/Sources/HelferKern/Einrichtung.swift'
verlange 'kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly' 'ios/Helfer/Gemeinsam/Geteiltablage.swift'
verlange 'com.apple.share-services' 'ios/project.yml'
verlange 'istGeteiltLink' 'ios/Helfer/App/Modell/HelferModell.swift'
```

## Kontext

Ein QR-Code kommt oft als Bildschirmfoto oder Foto an (Messenger, Mail). Seit LLH-2530 gibt es
„Bild wählen“ in der App; der kürzere Weg ist „Teilen → Lifeline Helfer“ aus Fotos oder der
Vorschau eines Bildschirmfotos. Android kann das mit einem Intent-Filter. Eine iOS-Erweiterung
darf ihre App offiziell nicht öffnen; der Weg über die Responder-Kette ist inoffiziell und brach
mit Xcode 26.0 kurzzeitig.

## Konsequenzen

Teilen geht auf beiden Plattformen ohne Rechte auf die Fotos. Auf iOS kommt eine dritte
Erweiterung (`dev.rubeen.lifeline.helfer.teilen`) mit eigener App-ID dazu; ihr Öffnen der App
kann eine Prüfung im App Store oder ein künftiges iOS verbieten. Dann bleibt die Übergabe: die
Person öffnet die App selbst innerhalb von zehn Minuten.
