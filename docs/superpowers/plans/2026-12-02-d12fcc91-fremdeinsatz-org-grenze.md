# Plan: System-Admin liest nur Einsätze der eigenen Org (LLH-2353)

Design: `docs/superpowers/specs/2026-12-02-d12fcc91-fremdeinsatz-org-grenze-design.md` ·
Zunder: https://zunder.rubeen.dev/#/aufgabe/d12fcc91nczv534yr42b054n

- [x] Rote Tests: `tests/cross_org.rs` (fremder Admin: Detail, Modulroute, Liste; Gegenprobe
      eigene Org), `auth::tests::admin_liest_ohne_mitgliedschaft_nur_die_eigene_org`,
      `berechtigung::tests::admin_fremder_org_umgeht_keine_modulsperre` samt Gleichlauf mit
      `alte_entscheidung`, `live::org::tests::einsatzliste_erreicht_nur_die_leser_des_einsatzes`.
- [x] `FremdeinsatzLesezugriff::Serverweit` streichen (`src/auth/mod.rs`, `src/einsatz/repo.rs`).
- [x] `modul_freigabe`: Admin-Freifahrt nur in der Einsatz-Org.
- [x] `OrgAbonnent`: Feld `ist_admin` streichen.
- [x] ADR-0136; `src/AGENTS.md` (Admin-Schreibwege), Glossar „Org-Floor“, Kopf von
      `tests/cross_org.rs`, Doc-Kommentare in `berechtigung.rs`/`auth/mod.rs`/`live/org.rs`.
- [x] Anwenderdoku: `rechte-im-einsatz.md`, `benutzer.md`.
- [x] Gates: Rust-Tests (lib, Plattform-Bündel), clippy, `check-all.sh` ohne Frontend.
