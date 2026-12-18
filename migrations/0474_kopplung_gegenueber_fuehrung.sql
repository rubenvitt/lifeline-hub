-- Schalterstand der Führung je Einsatz beim Gegenüber (Zunder LLH-2487, Entwurf
-- docs/superpowers/specs/2026-12-18-aovki7q6-fuehrung-schalter-gegenueber-design.md).
--
-- - instanz_kopplung.gegenueber_fuehrung_an: `LIFELINE_FUEHRUNG` der Gegenstelle aus ihrer letzten
--   Meldung bzw. Meldeantwort (beide Seiten). NULL = unbekannt: eine ältere Gegenstelle nennt ihn
--   nicht, oder seit dem Update kam noch keine Meldung.

ALTER TABLE instanz_kopplung ADD COLUMN gegenueber_fuehrung_an INTEGER
    CHECK (gegenueber_fuehrung_an IN (0, 1));
