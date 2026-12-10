-- LLH-2307: Ortstext der Verortung einer Lagemeldung (Adresse oder Freitext aus dem Ortsfeld),
-- neben `lat`/`lon`. NULL = kein Text, die Koordinate allein gilt. Gehört zu den Lage-Angaben:
-- wer die Meldung aus der Lage nimmt, leert ihn mit (`meldung/korrektur.rs`).
ALTER TABLE meldung ADD COLUMN lage_ort TEXT;
