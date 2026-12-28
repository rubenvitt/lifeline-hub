---
id: ADR-0176
titel: Die Helfer-App empfängt Aufträge für eine bestätigte Kopplung und Alarme für ein freigeschaltetes Gerät, nur von einem Menschen ausgelöst
status: akzeptiert
datum: 2026-12-10
ersetzt: ADR-0111
gilt_fuer:
  - ios/Helfer/**
  - ios/HelferKern/**
  - android/helfer/**
  - android/helferkern/**
  - crates/lifeline-fuehrung/src/helfer/**
  - crates/lifeline-fachmodule/src/helfer/**
  - src/routes/helfer*.rs
  - push-relais/src/**
herleitung:
  - docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-alarmierung-design.md
  - https://zunder.rubeen.dev/#/aufgabe/hasqg60g44qxp0aq09jrnhvq
---

# ADR-0176: Die Helfer-App empfängt Aufträge für eine bestätigte Kopplung und Alarme für ein freigeschaltetes Gerät, nur von einem Menschen ausgelöst

## Regeln

- MUST: Der Server stellt Aufträge nur an bestätigte, nicht beendete Helfer-Kopplungen eines
  aktiven Einsatzes zu und prüft das bei jeder Zustellung frisch (`src/helfer/pager.rs`).
- MUST: Eine Push-Anmeldung gehört entweder einer Kopplung (Aufträge, `helfer_push_anmeldung`)
  oder einem freigeschalteten Gerät (Alarme, `helfer_geraet_push`). Die erste endet mit der
  Kopplung, die zweite mit Sperre oder Entfernen des Geräts.
- MUST: Unter iOS geht ein Auftrag oder Alarm nur über das Push-Relais an APNs, die Nutzlast ist
  Ende-zu-Ende verschlüsselt wie in ADR-0090; das Relais sieht keinen Inhalt.
- MUST: Unter Android empfängt die App nur über eine Verbindung zum Server ihrer Kopplung
  (Aufträge) oder zu ihrer Heimat (Alarme), immer im sichtbaren Vordergrund-Dienst
  (`remoteMessaging`). Kein FCM und kein anderer Pushdienst.
- MUST: Der Dienst startet aus dem Vordergrund. Nach Neustart oder App-Update darf er von selbst
  starten (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`), aber nur bei eingeschalteter Alarmierung
  („Alarmierung empfangen“, Vorgabe aus).
- MUST: Ein Alarm geht nur an freigeschaltete Geräte der gewählten Gruppen der Organisation,
  deren Einsatz die Instanz selbst führt, und nicht an Geräte mit nicht beendeter Kopplung am
  Einsatz (`src/helfer/alarm.rs`).
- MUST: Ein Alarm wird nur von einem Menschen über eine Sitzung ausgelöst (Recht
  `incident:helpers`), nie durch einen Einwurf, einen Webhook oder einen Lauf.
- MUST: Die Quittung eines Auftrags läuft über die Empfängerzeile (`auftrag_empfaenger`), die
  Antwort auf einen Alarm über seine eigene Empfängerzeile; keiner hat einen zweiten Speicher.
- MUST: Der Mitteilungsdienst der iOS-Helfer-App macht genau einen Netzaufruf, die Zustellmeldung
  eines Alarms an die Heimat (`…/alarms/{id}/delivered`); er blockiert die Mitteilung nicht.
- MUST NOT: Aufträge oder Alarme auf dem Gerät auf die Platte schreiben.
- MUST NOT: Alarmtext, Token oder Schlüssel in ein Log schreiben.
- Ergänzt ADR-0101: „sendet nur an den Server ihrer Kopplung“ gilt weiter für alles, was die App
  sendet, mit der Heimat für Alarme; APNs ist unter iOS der einzige zusätzliche Weg, nur hinein.
- Ergänzt ADR-0003 und ADR-0064 (zwei Ströme: Einsatz und Org): `GET /api/helper-devices/me/live`
  ist ein dritter Strom je Gerät, nur mit `helfer_alarm` und `helfer_alarm_ende`, kein `LiveEvent`.

## Prüfung

```sh
# Kein Google-Push in der Android-Helfer-App.
verbiete 'firebase' 'android/helfer/**/*.kts' 'android/helfer/**/*.kt' 'android/helfer/**/*.xml'
# iOS empfängt über APNs, Android über einen Dienst vom Typ remoteMessaging neben location.
verlange 'aps-environment' 'ios/Helfer/App/LifelineHelfer.entitlements'
verlange 'foregroundServiceType="location[|]remoteMessaging"' 'android/helfer/src/main/AndroidManifest.xml'
# Alarm: eigener Weg im Helfer-Modul, kein Kanal des Ausgangskorbs, nie geloggt.
verlange 'helfer_alarm' 'crates/lifeline-fuehrung/src/helfer/alarm.rs'
verbiete 'einwurf|webhook' 'crates/lifeline-fuehrung/src/helfer/alarm.rs'
verbiete 'tracing::[a-z]+!\(.*(text|token|schluessel)' 'crates/lifeline-fuehrung/src/helfer/alarm.rs' 'src/routes/helfer_alarm.rs'
```

## Kontext

ADR-0111 trug Aufträge an bestätigte Kopplungen. Die Alarmierung ruft Geräte in einen Einsatz,
an dem sie noch keine Kopplung haben, und muss auch nach Neustart des Geräts ankommen. Das ändert
Push-Anmeldung, Android-Verbindung, Selbststart des Dienstes und den Netzweg des iOS-Mitteilungsdienstes.

## Konsequenzen

Geräte werden über Gruppen alarmiert, ohne Profildaten am Hub; die Leitung sieht Zustellung und
Antwort je Gerät. Unter Android hängt der Empfang an einem dauerhaften Dienst, der sich von selbst
erneuert, solange die helfende Person ihn eingeschaltet hat. Unter iOS braucht der
Mitteilungsdienst den Geräteschlüssel in einer geteilten Keychain-Gruppe. Der Gerätestrom ist ein
dritter SSE-Strom neben Einsatz und Org.
