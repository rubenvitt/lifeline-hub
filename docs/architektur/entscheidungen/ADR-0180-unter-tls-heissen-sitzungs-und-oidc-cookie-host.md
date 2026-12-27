---
id: ADR-0180
titel: Unter TLS heißen Sitzungs- und OIDC-Cookie __Host-lifeline_sid und __Host-oidc_state
status: akzeptiert
datum: 2026-12-12
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/session.rs
  - crates/lifeline-fachmodule/src/auth/cookie_uebergang.rs
  - src/routes/auth.rs
  - migrations/0460_session_alter_cookie_name.sql
  - ios/Helfer/App/Dienste/Serververbindung.swift
  - android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Serververbindung.kt
herleitung:
  - https://zunder.rubeen.dev/#/aufgabe/hqtzp786iu6ij396spnmx98h
  - docs/superpowers/specs/2026-11-30-d5bnd6rj-herkunftspruefung-design.md
---

# ADR-0180: Unter TLS heißen Sitzungs- und OIDC-Cookie __Host-lifeline_sid und __Host-oidc_state

## Regeln

- MUST: Der Name folgt dem Transport der Anfrage (`SichererTransport`, wie `Secure`): unter TLS
  `__Host-lifeline_sid` und `__Host-oidc_state`, sonst `lifeline_sid` und `oidc_state`.
- MUST: Wer das Sitzungs-Cookie liest, setzt oder räumt, nimmt den Namen aus
  `session::session_cookie_name`, `session::sitzungs_token` oder `session::sitzungs_cookie_raeumen`.
  Unter TLS gilt ein Cookie ohne Präfix als keins.
- MUST: Ein `__Host-`-Cookie und sein Löschen tragen `Secure` und `Path=/` und kein `Domain`.
- MUST: Eine Sitzung von vor Migration 0460 nimmt `auth::cookie_uebergang` unter TLS unter dem
  alten Namen an, solange `session.alter_name_bis` läuft (höchstens 30 Tage nach dem Update), und
  gibt sie als `__Host-` zurück. Beim ersten Mal rückt die Frist auf `FENSTER_SEKUNDEN` heran.
- MUST NOT: Eine neue Sitzung setzt `alter_name_bis`.
- MUST: Die Helfer-Apps schicken an `https` die Sitzung unter beiden Namen und nehmen aus
  `Set-Cookie` `__Host-lifeline_sid` vor `lifeline_sid` an. Abgelegt wird nur der Wert.
- SHOULD: `mfa_pending`, `passwort_wechsel` und `webauthn_*` bleiben ohne Präfix: Sie liegen auf
  `Path=/api/auth`, wo `__Host-` nicht geht.

## Prüfung

```sh
verlange 'pub const SESSION_COOKIE_TLS: &str = "__Host-lifeline_sid";' 'crates/lifeline-fachmodule/src/auth/session.rs'
verlange 'OIDC_STATE_COOKIE_TLS: &str = "__Host-oidc_state";' 'src/routes/auth.rs'
verbiete 'jar\.get\(SESSION_COOKIE\)' 'src/routes/**/*.rs'
verbiete 'Cookie::build\(\(SESSION_COOKIE,' 'src/routes/**/*.rs'
verlange 'ADD COLUMN alter_name_bis' 'migrations/0460_session_alter_cookie_name.sql'
verlange "alter_name_bis = datetime\('now', '\+30 days'\)" 'migrations/0460_session_alter_cookie_name.sql'
verlange 'cookieNameTLS = "__Host-lifeline_sid"' 'ios/Helfer/App/Dienste/Serververbindung.swift'
verlange 'COOKIE_NAME_TLS = "__Host-lifeline_sid"' 'android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Serververbindung.kt'
```

## Kontext

Eine Nachbar-Subdomain derselben Organisation konnte `lifeline_sid` mit `Domain=` für den Hub
setzen (Cookie Tossing, Security-Review LLH-2165, AUTH-03). Dann arbeitet eine Person unbemerkt
im Konto eines anderen, oder ein Müllwert meldet sie ab. Ein `__Host-`-Cookie nimmt der Browser
nur ohne `Domain` an. Es wirkt nur unter TLS; im LAN ohne TLS bleibt der alte Name.

## Konsequenzen

Gegen Tossing schützt jetzt der Browser, ohne Prüfung am Server. Beim Update wird niemand
abgemeldet, auch kein gekoppeltes Tablet, sofern es in den 30 Tagen danach einmal über TLS
kommt; sonst meldet es sich neu an bzw. koppelt neu. Bis zur ersten Benutzung über TLS, längstens
30 Tage, lässt sich eine Bestandssitzung noch zuwerfen. Eine Helfer-App von vor LLH-2397 wird an einem aktualisierten
TLS-Server abgemeldet und koppelt erst nach dem App-Update neu.
