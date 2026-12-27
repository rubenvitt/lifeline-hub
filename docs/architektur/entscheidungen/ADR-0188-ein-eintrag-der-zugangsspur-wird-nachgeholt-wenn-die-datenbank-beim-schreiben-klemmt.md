---
id: ADR-0188
titel: Ein Eintrag der Zugangsspur wird nachgeholt, wenn die Datenbank beim Schreiben klemmt
status: akzeptiert
datum: 2026-12-20
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/audit.rs
  - crates/lifeline-fachmodule/src/auth/admin_audit.rs
  - crates/lifeline-fachmodule/src/auth/spur_nachholen.rs
herleitung:
  - docs/superpowers/specs/2026-12-20-l5b6l8rd-zugangsspur-nachholen-design.md
---

# ADR-0188: Ein Eintrag der Zugangsspur wird nachgeholt, wenn die Datenbank beim Schreiben klemmt

## Regeln

- MUST: Anmelde- und Admin-Spur schreiben außerhalb einer Transaktion nur über
  `spur_nachholen::schreiben`; scheitert der Eintrag, holt der Server ihn nach.
- MUST: Der Zeitpunkt steht im Eintrag, bevor er geschrieben wird (der des Ereignisses).
- MUST: Ein Eintrag, der trotzdem verloren geht (Grenze, Frist, Serverende), hinterlässt je
  Eintrag eine `error!`-Zeile „Zugangsprotokoll-Eintrag verloren“ ohne Namen.
- MUST NOT: Die Aktion scheitert an ihrem Spur-Eintrag, außer bei den transaktionsgebundenen
  Varianten (`schreibe_tx`, `schreibe_ohne_akteur_tx…`).
- MUST NOT: Wartende Einträge werden außerhalb der Datenbank abgelegt (Datei, Cache).

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verbiete 'INSERT INTO (auth|admin)_audit' 'src/routes/**/*.rs'
verlange 'spur_nachholen::schreiben' 'crates/lifeline-fachmodule/src/auth/audit.rs'
verlange 'spur_nachholen::schreiben' 'crates/lifeline-fachmodule/src/auth/admin_audit.rs'
```

## Kontext

Die Zugangsspur schlägt bewusst nie nach außen durch: eine Anmeldung oder Kontosperre im Vorfall
soll nicht an einer klemmenden Tabelle scheitern. Bis LLH-2629 fehlte deshalb der Eintrag, wenn
sein einziger INSERT scheiterte, etwa weil ein fremder Schreiber die Datenbank länger als den
`busy_timeout` hielt. Für die Beta 1 stand das als bekannte Grenze in der Einweisung.

## Konsequenzen

Eine Sperre von Sekunden bis Stunden kostet keinen Eintrag mehr; er steht mit seinem echten
Zeitpunkt, aber nach Eingang sortiert, also unter Umständen über jüngeren. Ein Absturz des
Prozesses, während Einträge warten, verliert sie weiterhin, sichtbar nur an der Warnung „wird
nachgeholt“. Eine Ablagedatei hätte das abgefangen, wäre aber eine zweite Ablage mit Namen und IP
außerhalb von Sicherung und Löschfrist.
