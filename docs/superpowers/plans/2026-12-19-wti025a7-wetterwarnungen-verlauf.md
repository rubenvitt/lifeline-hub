# LLH-2509 · Plan: Verlauf der amtlichen Wetterwarnungen je Einsatz

Entwurf: `docs/superpowers/specs/2026-12-19-wti025a7-wetterwarnungen-verlauf-design.md`
Zunder: https://zunder.rubeen.dev/#/aufgabe/wti025a75woy4vauyjh1ssd0

- [x] **Migration** `einsatz_wetterwarnung` mit Spiegel-Triggern (`spiegel::art::trigger_sql`),
      Test in `db::tests`.
- [x] **Registry und Spiegel**: Tabelle in `schwaerzung_registry::TABELLEN` (alles retain) und in
      `spiegel::art::GESPIEGELT` (Lage).
- [x] **Quelle**: `alert_id` als `kennung` aus `parse_alerts` (auf dem Draht optional, das
      Frontend dedupliziert damit).
- [x] **Verlauf** (`src/wetter/verlauf.rs`): `festhalten` (neu, aufgehoben, wieder da) und
      `abgelaufene` (Ende verstrichen oder aufgehoben, ohne Ersetzte, sortiert); Unit-Tests.
- [x] **Abruf/Route**: `anzeige` gibt den Warnstand mit; Route hält fest (läuft, kein Spiegel)
      und setzt `warnungen.abgelaufen`; OpenAPI und Typen neu.
- [x] **Frontend**: `teileWarnungen` nimmt die Serverliste dazu (dedupliziert), `WarnungEintrag`
      zeigt „aufgehoben um …“ und abweichende Warnzelle, Gruppe auch bei „Stand unbekannt“;
      Vitest.
- [x] **Doku**: `frontend/AGENTS.md` „Wetter & Pegel“, Modulkommentar `src/wetter/mod.rs`.
- [x] **Gates und Bilder**: Rust-Tests Wetter/Spiegel/Registry, Vitest Wetter, check-all-Teile,
      Bilder über `verify`.
