# Plan: Übernommene Org-Einstellungen in der Admin-Spur des Spiegels (LLH-2161)

Entwurf: `docs/superpowers/specs/2026-11-28-g6ewr0wc-abgleich-org-einstellungen-spur-design.md`

- [x] 1. `org::einstellungen::spur_wechsel` und `SpurWechsel`; Route `PUT /api/org-settings`
      darauf umstellen (Verhalten unverändert, `tests/org_einstellungen.rs`).
- [x] 2. `instanz::melden`: Vorher/Nachher je Quell-Zuordnung in der Transaktion, nach dem Commit
      `schreibe_ohne_akteur` mit Gegenstelle und Tagen.
- [x] 3. Integrationstests in `tests/instanz_stammdaten.rs` (Fristen, Ortung, entfernte Zeile,
      Abgleich ohne Wechsel).
- [x] 4. Frontend `aenderungText` mit Vitest; „Detail“ nutzt es.
- [x] 5. Anwenderdoku `zugangsprotokoll.md` und `instanzkopplung.md`.
- [ ] 6. Gates, Bild der Änderung, PR gegen `alpha` nach dem Merge von #1759.
