---
id: ADR-0124
titel: Ein dauerhafter Zugang entsteht nur im Bestätigungsfenster der Sitzung
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/**
  - src/routes/auth.rs
  - src/routes/bestaetigung.rs
  - src/routes/passkeys.rs
  - src/routes/instanz.rs
  - frontend/src/auth/**
herleitung:
  - docs/superpowers/specs/2026-11-30-oz07v00m-passkey-bestaetigung-design.md
---

# ADR-0124: Ein dauerhafter Zugang entsteht nur im Bestätigungsfenster der Sitzung

## Regeln

- MUST: Die Sitzung trägt `session.bestaetigt_at`; das Fenster gilt 10 Minuten
  (`auth::bestaetigung::FENSTER`). Ob eine Sitzung bestätigt ist, entscheidet allein
  `auth::bestaetigung::ist_bestaetigt`.
- MUST: Ein Weg, der einen dauerhaften Zugang an ein Konto bindet (heute: Passkey registrieren,
  `POST /api/auth/webauthn/register/start`), verlangt das Fenster und antwortet sonst 422 mit
  `grund: "bestaetigung_noetig"`.
- MUST: `session::anlegen` setzt das Fenster nur für die interaktiven Wege Passwort, Passwort mit
  Code, Passkey und Dev (`Anmeldeweg::bestaetigt_beim_anlegen`). OIDC setzt es nur, wenn der ID-Token
  ein `auth_time` nach dem Start des Flows trägt (60 s Uhrenabweichung).
- MUST NOT: Eine App-Code-Sitzung (`systembrowser`) und eine Gerätesitzung (`anlegen_geraet`) gelten
  beim Anlegen als bestätigt.
- MUST: Bestätigen geht per Passwort (mit Code bei aktivem zweitem Faktor), per vorhandenem
  Passkey oder per SSO-Neuanmeldung (`prompt=login`, `max_age=0`, `auth_time` nach dem Start,
  dasselbe Konto); ein Wiederherstellungscode zählt nicht.
- MUST NOT: Ein Admin unter Passkey-Pflicht (ADR-0016) bestätigt sich per Passwort.
- MUST: Der letzte Passkey eines Kontos unter Passkey-Pflicht mit nutzbarem lokalem Passwort lässt
  sich nicht entfernen, weder im Profil noch durch einen Admin (422 `letzter_passkey_unter_pflicht`).
- MUST: „ELW verloren“ entfernt die Passkeys der betroffenen Konten, außer dem des handelnden Admins.
- MUST: Registrieren und Entfernen eines Passkeys und jede abgewiesene Bestätigung stehen in
  `auth_audit` (`passkey_registriert`, `passkey_entfernt`, `bestaetigung_abgewiesen`), das Entfernen
  durch einen Admin in `admin_audit` (`passkeys_entfernt`).
- SHOULD: Wer eine weitere heikle Selbstbedienungs-Aktion einführt, die einen dauerhaften Zugang
  anlegt, nutzt dieses Fenster, statt einen eigenen Nachweis zu bauen. Die Regel für den Client
  steht in `frontend/src/auth/AGENTS.md`, „Bestätigungsfenster (LLH-2174)“.

## Prüfung

```sh
verlange 'pub const FENSTER: Duration = Duration::minutes\(10\)' crates/lifeline-fachmodule/src/auth/bestaetigung.rs
verlange 'ist_bestaetigt\(&state\.pool' src/routes/auth.rs
verlange 'GRUND_BESTAETIGUNG_NOETIG' src/routes/auth.rs
verlange 'Anmeldeweg::Passwort \| Anmeldeweg::Totp \| Anmeldeweg::Webauthn \| Anmeldeweg::Dev' crates/lifeline-fachmodule/src/auth/provider/mod.rs
verlange 'check_passkey_pflicht' src/routes/bestaetigung.rs
verlange 'GRUND_LETZTER_PASSKEY' src/routes/passkeys.rs
verlange 'entferne_alle\(conn' src/routes/instanz.rs
verbiete 'bestaetigt_at' 'src/routes/**'
```

## Kontext

`register/start` verlangte nur eine gültige Sitzung (Security-Review 29.11.2026, AUTH-01). Wer ein
Gerät kurz in der Hand hatte, legte so einen eigenen Passkey an, der Passwortwechsel, „alle Sitzungen
beenden“ und „ELW verloren“ überlebte; niemand sah ihn. Ein Nachweis im Request hätte für Konten
ohne Passwort je einen Sonderweg gebraucht, ein bloßes Sitzungsalter machte aus einem IdP mit
Gedächtnis eine stille Neuanmeldung.

## Konsequenzen

Ein Passkey entsteht nur nach einer frischen Eingabe, die der Mensch am liegengelassenen Gerät nicht
hat; Personen und Admins sehen und entfernen Passkeys, und das Protokoll nennt jeden Vorgang. Ein
SSO-Konto bestätigt sich nur, wenn der Identitätsanbieter `auth_time` liefert (`docs/betrieb-oidc.md`).
Der Mechanismus ist wiederverwendbar; umgestellt ist bisher nur die Passkey-Registrierung.
Das Entfernen der eigenen Passkeys bleibt ohne Bestätigung (Entscheidung 30.11.2026).
