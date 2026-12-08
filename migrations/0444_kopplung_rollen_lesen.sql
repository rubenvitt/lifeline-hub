-- LLH-2526 / LLH-2527 (Entwurf docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md,
-- §5): Kennt das Gegenüber abwählbares Lesen je Modul (Fähigkeit `rollen_lesen`)? Beide Seiten
-- nennen es beim Melden wie `rollen_rechte` (0440). Vorgabe 0: ein älteres Gegenüber nennt es
-- nicht. Dann geht ihm eine Mitgliedschaft, die nicht alle Module liest (weniger als
-- „Beobachter“), als Löschung zu; was von ihm kommt, liest alle Module; ein Führungswechsel zu
-- ihm ist gesperrt, solange im Einsatz eine solche Mitgliedschaft besteht
-- (`instanz::spiegel::liefern`, `uebernehmen`, `instanz::fuehrung::dienst`).
ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_rollen_lesen INTEGER NOT NULL DEFAULT 0
    CHECK (gegenueber_rollen_lesen IN (0, 1));
