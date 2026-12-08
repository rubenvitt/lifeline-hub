-- LLH-2282 (Entwurf docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md,
-- §7): Kennt das Gegenüber eigene Einsatzrollen (Fähigkeit `rollen_rechte`)? Beide Seiten nennen
-- es beim Melden wie `rolle_mitarbeit` (0359); jede Seite hält hier fest, was das Gegenüber
-- gemeldet hat. Vorgabe 0: ein älteres Gegenüber nennt es nicht. Dann geht eine Mitgliedschaft
-- ohne `rolle_id`, `rolle_name` und `rechte` hinaus (es gilt die Grundstufe in `einsatz_rolle`),
-- was von ihm kommt, gilt ohne diese Spalten, und ein Führungswechsel zu ihm oder von ihm ist
-- gesperrt, solange im Einsatz eine eigene Rolle vergeben ist (`instanz::spiegel::liefern`,
-- `uebernehmen`, `instanz::fuehrung::dienst`).
ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_rollen_rechte INTEGER NOT NULL DEFAULT 0
    CHECK (gegenueber_rollen_rechte IN (0, 1));
