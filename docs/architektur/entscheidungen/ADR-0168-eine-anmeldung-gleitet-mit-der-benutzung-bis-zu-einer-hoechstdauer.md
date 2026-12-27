---
id: ADR-0168
titel: Eine Anmeldung gleitet mit der Benutzung bis zu einer Höchstdauer
status: akzeptiert
datum: 2026-12-07
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/session.rs
  - src/routes/auth.rs
  - migrations/0436_session_hoechstens_bis.sql
  - frontend/src/auth/anmeldungEndet.ts
  - frontend/src/auth/SitzungErneuernDialog.tsx
herleitung:
  - docs/superpowers/specs/2026-12-07-bcdpthse-anmeldung-gleitet-design.md
---

# ADR-0168: Eine Anmeldung gleitet mit der Benutzung bis zu einer Höchstdauer

## Regeln

- MUST Leerlauf und Höchstdauer einer Personensitzung nur über `LEERLAUF_TAGE` und
  `HOECHSTDAUER_TAGE` in `src/auth/session.rs` festlegen.
- MUST NOT `expires_at` einer Sitzung über ihr `hoechstens_bis` hinausschieben oder beim Gleiten
  verkürzen.
- MUST NOT eine gekoppelte Gerätesitzung (`kopplung_id` gesetzt) gleiten lassen; sie trägt kein
  `hoechstens_bis`.
- MUST eine Sitzung, die aus einer anderen hervorgeht (Anmeldung im Systembrowser), deren
  `hoechstens_bis` erben lassen.
- MUST das Cookie einer Personensitzung bis zur Höchstdauer halten; es wird beim Gleiten nicht
  erneuert.
- MUST bei jedem Abschluss einer Anmeldung die Sitzung im mitgeschickten Cookie beenden, wenn sie
  derselben Person gehört.
- SHOULD die Höchstdauer über `/me` (`sitzung_endet_spaetestens`) melden und den Client vorher
  warnen und erneuern lassen (`frontend/src/auth/AGENTS.md`, „Anmeldung endet“).

## Prüfung

```sh
verbiete 'SITZUNG_TAGE' 'src/**/*.rs'
verlange '^pub const LEERLAUF_TAGE' 'crates/lifeline-fachmodule/src/auth/session.rs'
verlange '^pub const HOECHSTDAUER_TAGE' 'crates/lifeline-fachmodule/src/auth/session.rs'
verlange 'hoechstens_bis' 'migrations/0436_session_hoechstens_bis.sql'
verbiete 'let jar = jar\.add\(session_cookie\(' 'src/routes/auth.rs'
```

## Kontext

Eine Anmeldung endete sieben Tage nach dem Login fest, auch mitten in einer laufenden Lage und
ohne Vorwarnung. Wer arbeitet, soll angemeldet bleiben; eine Sitzung soll trotzdem nicht ewig
leben, damit ein vergessenes Gerät irgendwann abgemeldet ist. Die App-Anmeldung im Systembrowser
durfte sich bisher keinen Nachfolger mit voller Laufzeit prägen (LLH-2176).

## Konsequenzen

Benutzung schiebt das Ende im Takt von `zuletzt_gesehen_at` um sieben Tage, höchstens bis 30 Tage
nach der Anmeldung; danach meldet sich die Person neu an, vorher gewarnt und ohne Seitenverlust.
Das Personen-Cookie lebt 30 Tage, eine früher beendete Sitzung läuft deshalb in eine 401 wie
bisher bei Widerruf. Eine Anmeldung derselben Person im selben Browser ersetzt die alte Sitzung,
statt eine zweite daneben zu stellen.
