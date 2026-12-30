-- Schalter „Neue Oberfläche in Übungen“ je Benutzer (Lebenslinie, Etappen 1 und 2,
-- docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md). Er gehört dieser
-- Instanz: Stammdaten-Verteilung (`instanz/stammdaten/art.rs`) und Änderungslog (Trigger aus 0306)
-- nennen ihre Spalten einzeln und führen ihn nicht.
ALTER TABLE benutzer ADD COLUMN neue_oberflaeche INTEGER NOT NULL DEFAULT 0
    CHECK (neue_oberflaeche IN (0, 1));
