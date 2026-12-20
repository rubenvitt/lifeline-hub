# LLH-2629 · Plan: Zugangsspur-Eintrag nachholen

Entwurf: [Design-Doc](../specs/2026-12-20-l5b6l8rd-zugangsspur-nachholen-design.md)
Zunder: https://zunder.rubeen.dev/#/aufgabe/l5b6l8rdtcgssjo6k6xvrggn

- [x] `src/auth/spur_nachholen.rs`: `Nachholer` mit Takt, Grenze, Ende-Signal und Wache.
- [x] `auth::audit::schreibe` baut `AnmeldeZeile` mit Zeitpunkt und schreibt über den Nachholer.
- [x] `auth::admin_audit::schreibe` und `schreibe_ohne_akteur` bauen `AdminZeile`;
      `einfuegen_ohne_akteur` (Transaktionsweg) nutzt dieselbe Zeile.
- [x] `main.rs` `herunterfahren`: `spur_nachholen::zum_ende` vor dem Schließen des Pools.
- [x] Tests: `src/auth/spur_nachholen/tests.rs`, `tests/auth_audit.rs` (gesperrte Datenbank).
- [x] Doku: Kapitel `zugangsprotokoll` „Lücken“, Beta-Einweisung Abschnitt 4,
      `docs/betrieb/observability.md`, Kapitel 8.15, `src/AGENTS.md`, ADR-0188.
