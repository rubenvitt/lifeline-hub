---
id: ADR-0135
titel: Instanzweite Routen verlangen den Betreiber, den die Startoption nennt; ohne Angabe ist es an einer Ein-Org-Instanz jeder Admin
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-einsatz/src/auth/betreiber.rs
  - crates/lifeline-einsatz/src/auth/session.rs
  - src/routes/backup.rs
  - src/routes/system.rs
  - src/routes/karte.rs
  - src/routes/auth.rs
  - crates/lifeline-fachmodule/src/config.rs
  - frontend/src/einsatz/schreibrecht.ts
herleitung:
  - docs/superpowers/specs/2026-12-02-qtniitej-betreiberrolle-design.md
  - docs/architektur/entscheidungen/ADR-0116-instanzweite-admin-routen-legen-ihr-verhalten-bei-mehreren-orgs-fest.md
---

# ADR-0135: Instanzweite Routen verlangen den Betreiber, den die Startoption nennt; ohne Angabe ist es an einer Ein-Org-Instanz jeder Admin

## Regeln

- MUST: Eine Route, die für den ganzen Server wirkt (Sicherung, Datenträger, Anmeldewege,
  Karten-Registry, jede künftige nach ADR-0116), zieht `BetreiberUser`
  (`src/auth/session.rs`), nicht `AdminUser`.
- MUST: Wer Betreiber ist, entscheidet nur `Betreiber::ist_betreiber` (`src/auth/betreiber.rs`):
  aktiver System-Admin und, mit `--betreiber`, in dieser Liste, sonst Instanz mit genau einer
  Org. Extractor, `GET /api/auth/me` und die Maskierung der Karten-URLs fragen diese eine Stelle.
- MUST NOT: Die Betreiberrolle wird nicht in der Datenbank gespeichert und nicht über die
  Benutzerverwaltung, die Stammdaten-Übernahme oder einen Spiegel vergeben.
- MUST: Geheimnisse in instanzweiten Einstellungen (Upstream-URL einer Proxy-Quelle, Quell-URL
  einer Offline-Karte) sieht im Klartext nur der Betreiber.
- SHOULD: Die Oberfläche blendet instanzweite Bedienung über `istBetreiber`
  (`frontend/src/einsatz/schreibrecht.ts`) aus, nicht über `system_rolle`.

## Prüfung

```sh
verbiete 'AdminUser' 'src/routes/backup.rs' 'src/routes/system.rs' 'src/routes/karte.rs'
verbiete 'ist_admin\(\)' 'src/routes/karte.rs'
verlange 'BetreiberUser' 'src/routes/backup.rs'
verlange 'BetreiberUser' 'src/routes/system.rs'
verlange 'session::BetreiberUser\(admin\)' 'src/routes/auth.rs'
verlange 'env = "LIFELINE_BETREIBER"' 'crates/lifeline-fachmodule/src/config.rs'
verlange 'Betreiber::from_ref\(state\)' 'crates/lifeline-einsatz/src/auth/session.rs'
verlange '\.ist_betreiber\(&mut conn, &benutzer\)' 'crates/lifeline-einsatz/src/auth/session.rs'
```

## Kontext

ADR-0116 hielt fest, dass 19 `AdminUser`-Routen für alle Orgs wirken, die System-Rolle `admin`
aber in der Benutzerverwaltung einer Org vergeben wird. Mit einer zweiten Org verwaltete der Admin
jeder Org den Server für alle. Betreiber ist, wer den Server startet; deshalb nennt ihn die
Startoption `--betreiber` (`LIFELINE_BETREIBER`). Ohne Angabe bleibt eine Ein-Org-Instanz wie
bisher, eine Mehr-Org-Instanz hat dann keinen Betreiber.

## Konsequenzen

Das SHOULD aus ADR-0116 ist erfüllt; dessen Regeln zur Sicherung gelten weiter, auch für den
Betreiber. Vergabe und Entzug brauchen einen Neustart, dafür gibt es keinen Weg aus einer Org
heraus und keine Migration. Wer eine neue instanzweite Route baut, nimmt `BetreiberUser`.
