---
id: ADR-0197
titel: Die Android-App empfängt Meldungen bei geschlossener App über einen Dauerdienst mit einer Verbindung je Server
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - android/app/src/main/kotlin/dev/rubeen/lifeline/android/meldungen/**
  - android/app/src/main/AndroidManifest.xml
  - android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/Hintergrundempfang.kt
  - crates/lifeline-fachmodule/src/android_push/**
  - src/routes/android_push.rs
  - frontend/src/alarm/androidPush.ts
herleitung:
  - https://zunder.rubeen.dev/#/aufgabe/d12gmnt7z4m9zv491mgjjacx
  - docs/architektur/entscheidungen/ADR-0176-die-helfer-app-empfaengt-auftraege-fuer-eine-kopplung-und-alarme-fuer-ein-freigeschaltetes-geraet.md
---

# ADR-0197: Die Android-App empfängt Meldungen bei geschlossener App über einen Dauerdienst mit einer Verbindung je Server

## Regeln

- MUST: Die Android-App empfängt Benachrichtigungen bei geschlossener App nur über eine eigene
  Verbindung zu jedem Server, an dem die Person den Schalter „Auch bei geschlossener App“ an hat
  (`GET /api/android-push/live`), im sichtbaren Vordergrund-Dienst `remoteMessaging`.
  Kein FCM und kein anderer Pushdienst, kein Relais.
- MUST: Ein Gerät meldet sich je Server mit eigener Kennung und eigenem Geheimnis an
  (`android_push_anmeldung`, wie iOS-Push nach ADR-0090); die Anmeldung endet mit Logout,
  Sitzungsende, Deaktivieren des Kontos und dem Schalter. Der Strom prüft sie laufend.
- MUST: Der Dienst startet aus dem Vordergrund. Nach Neustart oder App-Update darf er von selbst
  starten (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`), aber nur mit eingeschaltetem Schalter.
- MUST: Der Server reicht genau die Ereignisse weiter, die `benachrichtigung::zustellen` an die
  Live-Ströme gibt: Stilles nie, eine stumme Art nie, ein Alarm immer, ein Quittieren als
  `quittiert`. Text wie `GET /api/notifications/{id}`, Wortlaut nur mit „Mit Absender und Wortlaut“.
- MUST NOT: Geheimnis oder Meldungstext in ein Log, ins Backup oder in den Browserspeicher.
- Ergänzt ADR-0003 (zwei Ströme: Einsatz und Org): `GET /api/android-push/live` ist ein Strom je
  Gerät mit eigener Ereignisfamilie `AndroidPushEreignis`, kein `LiveEvent`; er trägt Text wie die
  iOS-Nutzlast, weil das Gerät bei geschlossener App nichts nachladen kann.

## Prüfung

```sh
# Kein Google-Push in der Android-App.
verbiete 'firebase' 'android/app/**/*.kts' 'android/app/**/*.kt' 'android/app/**/*.xml'
verlange 'foregroundServiceType="remoteMessaging"' 'android/app/src/main/AndroidManifest.xml'
verlange 'live\.android_push\(\)\.verteilen' 'crates/lifeline-fachmodule/src/benachrichtigung/mod.rs'
verlange '"android_push_anmeldung"' 'crates/lifeline-fachmodule/src/backup/mod.rs'
verbiete 'tracing::[a-z]+!\(.*(geheimnis|wortlaut|klartext)' 'src/routes/android_push.rs' 'crates/lifeline-fachmodule/src/android_push/**'
```

## Kontext

Web Push gibt es im Android-WebView nicht, FCM ist bewusst nicht gebaut (R51). Die Helfer-App
löst dasselbe Problem seit ADR-0176 mit einem Dauerdienst. Die Haupt-App kann an mehreren Servern
angemeldet sein; jeder meldet selbst, ohne Hub-Weg.

## Konsequenzen

Meldungen kommen bei geschlossener App an, ohne Google-Dienste und ohne Relais. Dafür hält das
Gerät eine Verbindung je Server offen, zeigt eine ruhige Daueranzeige und hängt an der
Akku-Optimierung des Herstellers; der Schalter zeigt den Weg in die Einstellung. Wer am Hub und am
ELW angemeldet ist, kann eine Meldung doppelt sehen.
