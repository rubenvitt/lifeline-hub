---
id: ADR-0120
titel: Die Passkey-Pflicht gilt nur mit aktivem Passkey-Weg, und Wege ohne Konto zählen getrennt
status: akzeptiert
ersetzt: ADR-0016
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/**
  - src/routes/auth.rs
  - crates/lifeline-fachmodule/src/instanz/stammdaten/geheimnis.rs
  - crates/lifeline-fachmodule/src/instanz/stammdaten/liefern.rs
  - src/routes/geraet.rs
  - src/routes/helfer.rs
  - src/routes/instanz.rs
  - crates/lifeline-fachmodule/src/lagebild_extern/mod.rs
herleitung:
  - docs/superpowers/specs/2026-07-14-auth-provider-system-design.md
  - openspec/changes/archive/2026-11-09-ca8v0psv-stammdaten-verteilung/design.md
  - docs/superpowers/specs/2026-11-30-q14jog70-anmeldung-kleinbefunde-design.md
---

# ADR-0120: Die Passkey-Pflicht gilt nur mit aktivem Passkey-Weg, und Wege ohne Konto zählen getrennt

## Regeln

- MUST: Jeder Anmeldeweg (Passwort, Dev, OIDC, WebAuthn) ist ein Provider mit stabiler ID in
  `src/auth/provider/` und wird über die Registry (`src/auth/provider/registry.rs`) serverweit
  an- oder abgeschaltet. Keine Provider sind die Übergabe an die macOS-Hülle (`systembrowser`,
  `src/auth/huelle/`) und die Gerätekopplung (`geraetecode`, `src/geraet/`).
- MUST: Jeder erfolgreiche Weg endet in `session::anlegen` (Gerätekopplung:
  `session::anlegen_geraet`) in `src/auth/session.rs`; dort allein entsteht eine Sitzung.
- MUST NOT: kein Handler schreibt selbst in die Tabelle `session`.
- MUST: Nur der Passwort-Provider ist admin-tauglich (`ProviderId::ist_admin_tauglich`); der
  letzte admin-taugliche Weg lässt sich nicht abschalten.
- MUST: Ein System-Admin mit Anmelde-Passkey meldet sich an einer Instanz, die die Geheimnisse
  seiner Org verteilt, nicht per Passwort an: `routes::auth::login` ruft nach der Passwortprüfung
  `instanz::stammdaten::geheimnis::check_passkey_pflicht` (403, kein Fehlversuch). Ob die Pflicht
  gilt, sagt allein `geheimnis::is_passkey_pflichtig`; sie bleibt nach einem Widerruf, solange ein
  an einen ELW gelieferter Hash dort gilt, und wirkt nur bei konfiguriertem und aktivem `webauthn`
  (`registry::is_aktiviert`), das die Registry dann nicht abschalten lässt (409).
- MUST: Ein Admin-Hash geht nur hinaus, wenn der Admin einen Anmelde-Passkey hat und der
  Passkey-Weg aktiv ist (`liefern::load_geheimnis`, `registry::is_passkey_weg_aktiv`); sonst
  behält er am Hub den Passwortweg.
- MUST: Unter der Pflicht entfernt ein Einmalpasswort (`routes::benutzer::einmalpasswort`) die
  Anmelde-Passkeys des Ziels. Für den letzten Admin gibt es den Startbefehl
  `admin-zugang-zuruecksetzen` (`src/auth/notfall.rs`), nie eine HTTP-Route.
- MUST: Die Anmeldesperre (`auth::rate_limit`) gehört den Anmeldewegen von Menschen. Wege ohne
  Konto (Gerät und Instanz koppeln, Helfer-Einladung, App-Code, Lagebild-Link) zählen je Weg in
  `rate_limit::code` und prüfen nur ihren Zähler, nie die Anmeldesperre.
- MUST: `bootstrap_admin` legt das Konto des ersten Starts unter Änderungszwang an; ein
  vorgegebenes Startpasswort hat 8–128 Zeichen.
- MUST: Lokale Wege funktionieren ohne externen Identitätsanbieter; OIDC ist zusätzlich.
- SHOULD: TOTP ist ein zweiter Faktor am Passwortweg (`src/auth/totp/`), kein eigener Provider.

## Prüfung

```sh
verlange '^pub async fn anlegen\(' crates/lifeline-fachmodule/src/auth/session.rs
verbiete 'INSERT INTO session' 'src/routes/**'
verlange 'matches!\(self, ProviderId::Passwort\)' crates/lifeline-fachmodule/src/auth/provider/registry.rs
verlange '^pub const ID_(PASSWORT|OIDC|WEBAUTHN): &str' crates/lifeline-fachmodule/src/auth/provider/mod.rs
verlange 'check_passkey_pflicht\(&state\.pool, &benutzer\)' src/routes/auth.rs
verlange 'hat_passkey && crate::auth::provider::registry::is_passkey_weg_aktiv\(conn\)' crates/lifeline-fachmodule/src/instanz/stammdaten/liefern.rs
verlange 'is_passkey_pflichtig\(&state\.pool, &ziel\)' src/routes/benutzer.rs
verlange 'DELETE FROM webauthn_credential WHERE benutzer_id' crates/lifeline-fachmodule/src/auth/notfall.rs
verlange 'registry::is_aktiviert\(pool, crate::auth::provider::ID_WEBAUTHN\)' crates/lifeline-fachmodule/src/instanz/stammdaten/geheimnis.rs
verlange 'has_passkey_pflichtigen_admin\(pool\)' crates/lifeline-fachmodule/src/auth/provider/registry.rs
verbiete 'rate_limit::(ist_gesperrt|fehlversuch)\(' src/routes/geraet.rs src/routes/helfer.rs src/routes/instanz.rs crates/lifeline-fachmodule/src/lagebild_extern/mod.rs
verlange 'system_rolle, passwort_wechsel_pflicht\)' crates/lifeline-fachmodule/src/auth/bootstrap.rs
```

## Kontext

ADR-0016 machte Admins einer verteilenden Instanz zu Passkey-Nutzern. Das Security-Review vom
29.11.2026 (LLH-2165) fand Lücken an dieser Pflicht, der Anmeldesperre und dem Startpasswort.

## Konsequenzen

Ein abgeschalteter Passkey-Weg sperrt niemanden aus; dann geht kein Admin-Hash hinaus. Je Code-Weg
gelten zehn Versuche je fünf Minuten. Der erste Login nach der Installation legt ein Passwort fest.
