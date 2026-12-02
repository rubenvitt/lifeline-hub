# Plan: Betreiberrolle (LLH-2222)

Entwurf: `docs/superpowers/specs/2026-12-02-qtniitej-betreiberrolle-design.md` (freigegeben
02.12.2026). Zunder: https://zunder.rubeen.dev/#/aufgabe/qtniitejobbk6i55g4qzsi4p

- [x] `src/auth/betreiber.rs`: `Betreiber` (Liste aus `--betreiber`), `ist_betreiber`,
      `mehrere_orgs`, Startmeldung; Unit-Tests.
- [x] `src/config.rs`: `--betreiber` / `LIFELINE_BETREIBER`, Komma-Liste; Test.
- [x] `AppState.betreiber`, Verdrahtung in `src/main.rs` (ungültiger Name bricht den Start ab).
- [x] `BetreiberUser` in `src/auth/session.rs`; ersetzt `AdminUser` auf den 19 Routen
      (`backup`, `system`, `auth::provider_schalten`, 16 Kartenrouten).
- [x] Maskierung der Karten-URLs (`online_liste`, `offline_liste`) am Betreiber statt am Admin.
- [x] `MeAntwort.betreiber`, OpenAPI und `types.generated.ts` neu erzeugt.
- [x] `tests/betreiber.rs` (Bündel `zugang`): alle 19 Routen in vier Lagen, `me`, Maskierung;
      Gegenprobe (jeder Admin Betreiber) macht vier der sechs Tests rot.
- [x] `tests/backup.rs`: Start-Admin als Betreiber für die Mehr-Org-Fälle.
- [x] Frontend: `istBetreiber`, `NUR_BETREIBER`, Karten-Sektionen, Datenträger-Warnung,
      Anmeldeverfahren; Vitest mit `betreiberFixture` und neuen Fällen „Admin ohne Betreiberrolle“.
- [x] ADR-0135, Glossar „Betreiber“, `docs/betrieb/env-registry.md`, `backup-restore.md`,
      Anwenderdoku (Karten, Verwaltung, Benutzer).
