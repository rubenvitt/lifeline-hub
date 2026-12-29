# Plan LLH-2670 Fahrzeugstatus aus Divera 24/7

Entwurf: `docs/superpowers/specs/2026-12-29-tb1cme4p-divera-fahrzeugstatus-design.md`, freigegeben
29.12.2026. Ein PR gegen `alpha`.

1. Migration 0504: `adapter.konto_id`, Tabelle `divera_fahrzeug`.
2. `fahrzeug::divera` (lifeline-fachmodule): Antwort lesen, Liste in der Transaktion des Laufs
   speichern, Status nach dem Commit setzen (`status_setzen_mit`, Pool + Live-Hub), Anbindungskonto,
   Zuordnung laden/speichern. Unit-Tests in `fahrzeug/divera/tests.rs`.
3. `status_setzen_intern` delegiert an `status_setzen_mit`; `wieder_verfuegbar_melden_mit`.
4. Adapterart `divera_fms` (`adapter/arten/divera_fms.rs`) im `Verzeichnis::produktiv`.
5. `geraet::repo::OHNE_GERAETEKONTEN` kennt `adapter.konto_id`.
6. Routen `GET`/`PUT /api/admin/adapter/{id}/vehicles`, Spur `adapter_geaendert`; Integrationstest.
7. Typen (`openapi.json`, `types.generated.ts`), Paneel „Fahrzeuge“ in `AdapterAnsicht` mit Vitest.
8. Doku: Kapitel „Anbindungen“ und Datenschutz, Bilder hell/dunkel über das e2e-Doppel.
9. Gates, PR, Auto-Merge.
