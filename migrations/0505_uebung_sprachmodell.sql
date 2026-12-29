-- Sprachmodell formuliert gespielte Stellen, Trainingsmodus 9/11 (Zunder LLH-2723, ADR-0207).
--
-- `uebung.sprachmodell`: Schalter der Regie je Übung. An (Vorgabe) lässt das Sprachmodell der Org,
-- wenn sie eine Anbindung hat, den Wortlaut der gespielten Stellen formulieren; aus bleibt es bei
-- den Textbausteinen. Was passiert, entscheidet in beiden Fällen das Ablaufmodell.
--
-- Die Spalte liegt in einer schon gespiegelten Tabelle; ihre Trigger nennen keine Spalten.
--
-- Abgesichert von db::tests::migration_0505_uebung_sprachmodell.
ALTER TABLE uebung ADD COLUMN sprachmodell INTEGER NOT NULL DEFAULT 1 CHECK (sprachmodell IN (0, 1));
